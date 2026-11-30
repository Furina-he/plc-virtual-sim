import { randomBytes } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'

export type SidecarArch = 'x64' | 'mx86'

export interface SidecarSupervisorOptions {
  testMode?: boolean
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
 * token over stdin, and closes stdin on shutdown so the child releases handles.
 */
export class SidecarSupervisor {
  private readonly testMode: boolean
  private child: ChildProcess | null = null
  private currentPort: number | null = null
  private currentArch: SidecarArch | 'mock' = 'mock'

  constructor(options: SidecarSupervisorOptions = {}) {
    this.testMode = options.testMode ?? false
  }

  getStatus(): SidecarStatus {
    return {
      running: this.child !== null && !this.child.killed,
      port: this.currentPort,
      arch: this.currentArch,
    }
  }

  async start(executablePath: string, arch: SidecarArch): Promise<SidecarReadyEndpoint> {
    if (this.testMode) {
      throw new Error('live_sidecar_forbidden_in_test_mode')
    }

    await this.stopAll()

    const sessionTokenHex = randomBytes(32).toString('hex')
    const proc = spawn(executablePath, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.child = proc
    this.currentArch = arch

    proc.stdin.write(`${sessionTokenHex}\n`)

    const port = await new Promise<number>((resolve, reject) => {
      const rl = createInterface({ input: proc.stdout })
      const timer = setTimeout(() => {
        rl.close()
        reject(new Error('sidecar_handshake_timeout'))
      }, 5000)

      rl.once('line', (line) => {
        clearTimeout(timer)
        rl.close()
        try {
          const parsed = JSON.parse(line) as { port?: number }
          if (typeof parsed.port !== 'number' || parsed.port <= 0) {
            reject(new Error('sidecar_invalid_ready_payload'))
            return
          }
          resolve(parsed.port)
        } catch {
          reject(new Error('sidecar_invalid_ready_json'))
        }
      })

      proc.once('exit', (code) => {
        clearTimeout(timer)
        rl.close()
        reject(new Error(`sidecar_exited_early:${String(code)}`))
      })
    })

    this.currentPort = port
    return { port, sessionTokenHex, arch }
  }

  async stopAll(): Promise<void> {
    const proc = this.child
    this.child = null
    this.currentPort = null
    if (!proc) return

    try {
      proc.stdin?.end()
    } catch {
      // ignore broken pipe on already-exited child
    }

    if (!proc.killed) {
      proc.kill()
    }
  }
}
