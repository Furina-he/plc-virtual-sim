import { describe, expect, it } from 'vitest'
import {
  runSidecarEnvProbe,
  SidecarSupervisor,
  type SidecarUnexpectedExitEvent,
} from './sidecar-supervisor'

describe('SidecarSupervisor isolation & lifecycle guard', () => {
  it('blocks spawning real sidecar processes when testMode is enabled', async () => {
    const supervisor = new SidecarSupervisor({ testMode: true })
    await expect(supervisor.start('plc-bridge-x64.exe', 'x64')).rejects.toThrow(
      'live_sidecar_forbidden_in_test_mode',
    )
    expect(supervisor.getStatus()).toEqual({ running: false, port: null, arch: 'mock' })
  })

  it('rejects cleanly without unhandled error event when executable does not exist', async () => {
    const supervisor = new SidecarSupervisor({ testMode: false, handshakeTimeoutMs: 500 })
    await expect(
      supervisor.start('non-existent-plc-sidecar-binary-xyz.exe', 'x64'),
    ).rejects.toThrow(/sidecar_spawn_failed/)
    expect(supervisor.getStatus().running).toBe(false)
    expect(supervisor.getStatus().port).toBeNull()
  })

  it('reaps child process and clears running state on handshake timeout', async () => {
    const supervisor = new SidecarSupervisor({ testMode: false, handshakeTimeoutMs: 150 })
    // Spawn node itself with no args (waits on stdin without printing ready JSON) -> triggers timeout
    await expect(supervisor.start(process.execPath, 'x64')).rejects.toThrow(
      'sidecar_handshake_timeout',
    )
    expect(supervisor.getStatus().running).toBe(false)
    expect(supervisor.getStatus().port).toBeNull()
  })

  it('R8b-1: drains high-throughput stdout/stderr into a bounded ring buffer without pipe deadlock and emits unexpected exit', async () => {
    const supervisor = new SidecarSupervisor({
      testMode: false,
      handshakeTimeoutMs: 3000,
      maxLogLines: 40,
      maxLogBytes: 4096,
    })

    const exits: SidecarUnexpectedExitEvent[] = []
    const unsub = supervisor.onUnexpectedExit((evt) => {
      exits.push(evt)
    })

    // Fake sidecar script: reads session token, prints ready JSON, blasts >128KB across stdout+stderr, then exits unexpectedly with code 7
    const script = [
      'process.stdin.once("data", () => {',
      '  process.stdout.write(JSON.stringify({ port: 45123 }) + "\\n");',
      '  setTimeout(() => {',
      '    const payload = "X".repeat(90);',
      '    for (let i = 0; i < 800; i++) {',
      '      process.stdout.write("OUT_" + i + "_" + payload + "\\n");',
      '      process.stderr.write("ERR_" + i + "_" + payload + "\\n");',
      '    }',
      '    process.stderr.write("", () => {',
      '      setTimeout(() => {',
      '        process.stdout.write("FINAL_SENTINEL_LINE\\n", () => setTimeout(() => process.exit(7), 20));',
      '      }, 20);',
      '    });',
      '  }, 20);',
      '});',
    ].join('')

    const endpoint = await supervisor.start(process.execPath, 'x64', ['-e', script])
    expect(endpoint.port).toBe(45123)
    expect(endpoint.arch).toBe('x64')

    // Wait up to 4s for the high-throughput child to finish writing >160KB, drain stdio, and exit without deadlocking
    const start = Date.now()
    while (
      (exits.length === 0 || !supervisor.getRecentLogs().some((e) => e.line.includes('FINAL_SENTINEL_LINE'))) &&
      Date.now() - start < 4000
    ) {
      await new Promise((r) => setTimeout(r, 25))
    }

    expect(exits).toHaveLength(1)
    expect(exits[0]!.code).toBe(7)
    expect(exits[0]!.port).toBe(45123)
    expect(exits[0]!.arch).toBe('x64')
    expect(supervisor.getStatus().running).toBe(false)

    const stats = supervisor.getLogBufferStats()
    expect(stats.lineCount).toBeLessThanOrEqual(40)
    expect(stats.byteCount).toBeLessThanOrEqual(4096)
    expect(stats.droppedLines).toBeGreaterThan(500)
    expect(supervisor.getRecentLogs().some((e) => e.line.includes('FINAL_SENTINEL_LINE'))).toBe(true)

    unsub()
  })

  it('R8b-1: does not emit unexpected exit when stopped intentionally via stopAll()', async () => {
    const supervisor = new SidecarSupervisor({ testMode: false, handshakeTimeoutMs: 3000 })
    const exits: SidecarUnexpectedExitEvent[] = []
    supervisor.onUnexpectedExit((evt) => exits.push(evt))

    const script = [
      'process.stdin.once("data", () => {',
      '  process.stdout.write(JSON.stringify({ port: 45124 }) + "\\n");',
      '});',
      'setInterval(() => {}, 1000);',
    ].join('')

    const ep = await supervisor.start(process.execPath, 'mx86', ['-e', script])
    expect(ep.port).toBe(45124)
    expect(supervisor.getStatus().running).toBe(true)

    await supervisor.stopAll()
    await new Promise((r) => setTimeout(r, 80))

    expect(supervisor.getStatus().running).toBe(false)
    expect(exits).toHaveLength(0)
  })

  it('P5: blocks runSidecarEnvProbe in testMode', async () => {
    await expect(
      runSidecarEnvProbe('plc-bridge-x64.exe', { testMode: true }),
    ).rejects.toThrow('live_sidecar_forbidden_in_test_mode')
  })
})
