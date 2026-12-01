import { describe, expect, it } from 'vitest'
import { SidecarSupervisor } from './sidecar-supervisor'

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
})
