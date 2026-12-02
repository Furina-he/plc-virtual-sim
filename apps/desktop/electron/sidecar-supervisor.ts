import { randomBytes } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import type { PlcDriverKind } from '@plc-sim/core'

export type SidecarArch = 'x64' | 'mx86'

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

export interface SidecarSupervisorOptions {
  testMode?: boolean
  handshakeTimeoutMs?: number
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

/**
 * Single entry point managing local .NET 10 PLC Sidecar processes
 * (`plc-bridge-x64.exe` and 32-bit STA `plc-bridge-mx86.exe`).
 * Always launches with `windowsHide: true`, injects a 32-byte random session
 * token over stdin, tracks real process exit/error lifecycle, and reaps
 * children on handshake timeout or parent shutdown.
 */
export class SidecarSupervisor {
  private readonly testMode: boolean
  private readonly handshakeTimeoutMs: number
  private child: ChildProcess | null = null
  private alive = false
  private currentPort: number | null = null
  private currentArch: SidecarArch | 'mock' = 'mock'

  constructor(options: SidecarSupervisorOptions = {}) {
    this.testMode = options.testMode ?? false
    this.handshakeTimeoutMs = options.handshakeTimeoutMs ?? 5000
  }

  getStatus(): SidecarStatus {
    return {
      running: this.alive && this.child !== null,
      port: this.currentPort,
      arch: this.currentArch,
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

    const sessionTokenHex = randomBytes(32).toString('hex')
    const proc = spawn(executablePath, [...extraArgs], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.child = proc
    this.alive = true
    this.currentArch = arch

    const clearProcessState = (): void => {
      if (this.child === proc) {
        this.child = null
        this.alive = false
        this.currentPort = null
      }
    }

    proc.once('exit', clearProcessState)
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
