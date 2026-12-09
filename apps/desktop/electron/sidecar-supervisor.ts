import { randomBytes } from 'node:crypto'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { parsePlcProbeTarget, type PlcDriverKind } from '@plc-sim/core'

export type SidecarArch = 'x64' | 'mx86'

export const DEFAULT_SIDECAR_MAX_LOG_LINES = 200
export const DEFAULT_SIDECAR_MAX_LOG_BYTES = 32 * 1024

export function selectSidecarArchForDriver(
  driver: PlcDriverKind,
  preferMx86 = false,
): SidecarArch {
  if (driver === 'MITSUBISHI_GX_SIM2' && preferMx86) {
    return 'mx86'
  }
  return 'x64'
}

export function resolveSidecarExecutablePath(
  arch: SidecarArch,
  searchRoots: readonly string[] = [],
): string | null {
  const exeName = arch === 'mx86' ? 'plc-bridge-mx86.exe' : 'plc-bridge-x64.exe'
  const projName = arch === 'mx86' ? 'PlcSidecar.Host.Mx86' : 'PlcSidecar.Host.x64'
  const candidates: string[] = []
  for (const root of searchRoots) {
    candidates.push(
      resolve(root, 'sidecar', exeName),
      resolve(root, 'resources', 'sidecar', exeName),
      resolve(root, 'services', 'plc-sidecar-dotnet', projName, 'bin', 'Release', 'net10.0', exeName),
      resolve(root, 'services', 'plc-sidecar-dotnet', projName, 'bin', 'Debug', 'net10.0', exeName),
    )
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

export async function runSidecarEnvProbe(
  executablePath: string,
  options: { readonly testMode?: boolean; readonly timeoutMs?: number } = {},
): Promise<Record<string, unknown>> {
  if (options.testMode) {
    throw new Error('live_sidecar_forbidden_in_test_mode')
  }
  const timeoutMs = options.timeoutMs ?? 4000
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      executablePath,
      ['--probe-env'],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 64 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          const detail = stderr?.trim() || err.message
          rejectPromise(new Error(`sidecar_probe_failed:${detail}`))
          return
        }
        const firstLine = stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find((l) => l.startsWith('{'))
        if (!firstLine) {
          rejectPromise(new Error('sidecar_probe_empty_output'))
          return
        }
        try {
          resolvePromise(JSON.parse(firstLine) as Record<string, unknown>)
        } catch {
          rejectPromise(new Error('sidecar_probe_invalid_json'))
        }
      },
    )
  })
}

export async function runSidecarPlcProbe(
  executablePath: string,
  host: string,
  options: { readonly testMode?: boolean; readonly timeoutMs?: number } = {},
): Promise<Record<string, unknown>> {
  if (options.testMode) {
    throw new Error('live_plc_hardware_forbidden_in_test_mode')
  }
  const parsed = parsePlcProbeTarget(host)
  if (!parsed.ok) {
    throw new Error(`sidecar_plc_probe_invalid_target:${parsed.message}`)
  }
  const cleanHost = parsed.normalized
  const timeoutMs = options.timeoutMs ?? 6000
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      executablePath,
      ['--probe-plc', cleanHost],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 64 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          const detail = stderr?.trim() || err.message
          rejectPromise(new Error(`sidecar_plc_probe_failed:${detail}`))
          return
        }
        const firstLine = stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find((l) => l.startsWith('{'))
        if (!firstLine) {
          rejectPromise(new Error('sidecar_plc_probe_empty_output'))
          return
        }
        try {
          resolvePromise(JSON.parse(firstLine) as Record<string, unknown>)
        } catch {
          rejectPromise(new Error('sidecar_plc_probe_invalid_json'))
        }
      },
    )
  })
}

export interface SidecarSupervisorOptions {
  testMode?: boolean
  handshakeTimeoutMs?: number
  maxLogLines?: number
  maxLogBytes?: number
}

export interface SidecarReadyEndpoint {
  port: number
  sessionTokenHex: string
  arch: SidecarArch | 'mock'
}

export interface SidecarStatus {
  running: boolean
  port: number | null
  arch: SidecarArch | 'mock'
}

export interface SidecarLogEntry {
  readonly timestampIso: string
  readonly stream: 'stdout' | 'stderr'
  readonly line: string
}

export interface SidecarUnexpectedExitEvent {
  readonly arch: SidecarArch
  readonly port: number | null
  readonly code: number | null
  readonly signal: NodeJS.Signals | null
  readonly timestampIso: string
  readonly recentLogs: readonly SidecarLogEntry[]
}

export type SidecarUnexpectedExitListener = (event: SidecarUnexpectedExitEvent) => void

/**
 * Single entry point managing local .NET 10 PLC Sidecar processes
 * (`plc-bridge-x64.exe` and 32-bit STA `plc-bridge-mx86.exe`).
 * Always launches with `windowsHide: true`, injects a 32-byte random session
 * token over stdin, continuously drains stdout/stderr into a bounded ring
 * buffer to prevent Windows pipe deadlocks, tracks unexpected exit events,
 * and reaps children on handshake timeout or parent shutdown.
 */
export class SidecarSupervisor {
  private readonly testMode: boolean
  private readonly handshakeTimeoutMs: number
  private readonly maxLogLines: number
  private readonly maxLogBytes: number
  private child: ChildProcess | null = null
  private alive = false
  private currentPort: number | null = null
  private currentArch: SidecarArch | 'mock' = 'mock'
  private readonly intentionalStops = new WeakSet<ChildProcess>()
  private readonly unexpectedExitListeners = new Set<SidecarUnexpectedExitListener>()

  private readonly logRing: SidecarLogEntry[] = []
  private logRingBytes = 0
  private droppedLogLines = 0

  constructor(options: SidecarSupervisorOptions = {}) {
    this.testMode = options.testMode ?? false
    this.handshakeTimeoutMs = options.handshakeTimeoutMs ?? 5000
    this.maxLogLines = Math.max(1, options.maxLogLines ?? DEFAULT_SIDECAR_MAX_LOG_LINES)
    this.maxLogBytes = Math.max(256, options.maxLogBytes ?? DEFAULT_SIDECAR_MAX_LOG_BYTES)
  }

  getStatus(): SidecarStatus {
    return {
      running: this.alive && this.child !== null,
      port: this.currentPort,
      arch: this.currentArch,
    }
  }

  getRecentLogs(): readonly SidecarLogEntry[] {
    return [...this.logRing]
  }

  getLogBufferStats(): {
    readonly lineCount: number
    readonly byteCount: number
    readonly droppedLines: number
  } {
    return {
      lineCount: this.logRing.length,
      byteCount: this.logRingBytes,
      droppedLines: this.droppedLogLines,
    }
  }

  onUnexpectedExit(listener: SidecarUnexpectedExitListener): () => void {
    this.unexpectedExitListeners.add(listener)
    return () => {
      this.unexpectedExitListeners.delete(listener)
    }
  }

  private pushLogLine(stream: 'stdout' | 'stderr', rawLine: string): void {
    const trimmed = rawLine.replace(/\r$/, '')
    if (trimmed.length === 0) return
    // Cap individual pathological lines so a single line cannot exceed the whole ring byte budget
    const maxSingleLineBytes = Math.max(128, Math.floor(this.maxLogBytes / 2))
    const line =
      Buffer.byteLength(trimmed, 'utf-8') > maxSingleLineBytes
        ? `${trimmed.slice(0, Math.max(32, Math.floor(maxSingleLineBytes / 2)))}…[truncated]`
        : trimmed
    const entry: SidecarLogEntry = {
      timestampIso: new Date().toISOString(),
      stream,
      line,
    }
    const bytes = Buffer.byteLength(line, 'utf-8')
    this.logRing.push(entry)
    this.logRingBytes += bytes

    while (
      this.logRing.length > this.maxLogLines ||
      (this.logRingBytes > this.maxLogBytes && this.logRing.length > 1)
    ) {
      const removed = this.logRing.shift()
      if (!removed) break
      this.logRingBytes -= Buffer.byteLength(removed.line, 'utf-8')
      this.droppedLogLines += 1
    }
  }

  private attachContinuousStreamDrain(
    stream: NodeJS.ReadableStream,
    label: 'stdout' | 'stderr',
  ): void {
    let carry = ''
    stream.on('data', (chunk: Buffer | string) => {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf-8')
      const combined = carry + text
      const parts = combined.split('\n')
      carry = parts.pop() ?? ''
      for (const part of parts) {
        this.pushLogLine(label, part)
      }
      if (carry.length > this.maxLogBytes) {
        this.pushLogLine(label, carry)
        carry = ''
      }
    })
    stream.once('end', () => {
      if (carry.length > 0) {
        this.pushLogLine(label, carry)
        carry = ''
      }
    })
    stream.on('error', () => {
      // ignore stream errors during shutdown
    })
    // Ensure flowing mode immediately (readline.close() pauses stdout on Node streams)
    if (typeof stream.resume === 'function') {
      stream.resume()
    }
  }

  async start(
    executablePath: string,
    arch: SidecarArch,
    extraArgs: readonly string[] = [],
  ): Promise<SidecarReadyEndpoint> {
    if (this.testMode) {
      throw new Error('live_sidecar_forbidden_in_test_mode')
    }

    await this.stopAll()

    this.logRing.length = 0
    this.logRingBytes = 0
    this.droppedLogLines = 0

    const sessionTokenHex = randomBytes(32).toString('hex')
    const proc = spawn(executablePath, [...extraArgs], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.child = proc
    this.alive = true
    this.currentArch = arch

    let handshakeCompleted = false
    let assignedPort: number | null = null

    const clearProcessState = (): void => {
      if (this.child === proc) {
        this.child = null
        this.alive = false
        this.currentPort = null
      }
    }

    // Drain stderr from process birth so startup diagnostics never fill the Windows pipe buffer
    this.attachContinuousStreamDrain(proc.stderr, 'stderr')

    proc.once('exit', (code, signal) => {
      clearProcessState()
      if (handshakeCompleted && !this.intentionalStops.has(proc)) {
        const evt: SidecarUnexpectedExitEvent = {
          arch,
          port: assignedPort,
          code,
          signal,
          timestampIso: new Date().toISOString(),
          recentLogs: this.getRecentLogs().slice(-20),
        }
        for (const listener of this.unexpectedExitListeners) {
          try {
            listener(evt)
          } catch {
            // keep supervisor resilient to listener exceptions
          }
        }
      }
    })

    proc.stdin.on('error', () => {
      // ignore EPIPE if process fails to spawn or exits before stdin drains
    })

    let port: number
    try {
      port = await new Promise<number>((resolve, reject) => {
        const rl = createInterface({ input: proc.stdout })
        let settled = false

        const finish = (fn: () => void): void => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          rl.close()
          fn()
        }

        const timer = setTimeout(() => {
          finish(() => reject(new Error('sidecar_handshake_timeout')))
        }, this.handshakeTimeoutMs)

        proc.once('error', (err) => {
          clearProcessState()
          finish(() => reject(new Error(`sidecar_spawn_failed:${err.message}`)))
        })

        proc.once('exit', (code) => {
          finish(() => reject(new Error(`sidecar_exited_early:${String(code)}`)))
        })

        rl.once('line', (line) => {
          try {
            const parsed = JSON.parse(line) as { port?: number }
            if (typeof parsed.port !== 'number' || parsed.port <= 0) {
              finish(() => reject(new Error('sidecar_invalid_ready_payload')))
              return
            }
            finish(() => resolve(parsed.port!))
          } catch {
            finish(() => reject(new Error('sidecar_invalid_ready_json')))
          }
        })

        proc.stdin.write(`${sessionTokenHex}\n`)
      })
    } catch (err) {
      await this.stopAll()
      throw err
    }

    // Handshake succeeded: immediately resume & drain stdout continuously so Windows pipes never deadlock
    handshakeCompleted = true
    assignedPort = port
    this.attachContinuousStreamDrain(proc.stdout, 'stdout')

    // Keep permanent error handler attached after handshake so post-start errors never crash main
    proc.on('error', clearProcessState)

    this.currentPort = port
    return { port, sessionTokenHex, arch }
  }

  async stopAll(): Promise<void> {
    const proc = this.child
    this.child = null
    this.alive = false
    this.currentPort = null
    if (!proc) return

    this.intentionalStops.add(proc)

    try {
      proc.stdin?.end()
    } catch {
      // ignore broken pipe on already-exited child
    }

    if (proc.exitCode === null && !proc.killed) {
      try {
        proc.kill()
      } catch {
        // ignore if already exited
      }
    }
  }
}
