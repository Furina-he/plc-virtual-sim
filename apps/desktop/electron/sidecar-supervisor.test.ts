import { describe, expect, it } from 'vitest'
import { SidecarSupervisor } from './sidecar-supervisor'

describe('SidecarSupervisor isolation guard', () => {
  it('blocks spawning real sidecar processes when testMode is enabled', async () => {
    const supervisor = new SidecarSupervisor({ testMode: true })
    await expect(supervisor.start('plc-bridge-x64.exe', 'x64')).rejects.toThrow(
      'live_sidecar_forbidden_in_test_mode',
    )
    expect(supervisor.getStatus()).toEqual({ running: false, port: null, arch: 'mock' })
  })
})
