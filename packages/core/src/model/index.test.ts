import { describe, expect, it } from 'vitest'
import {
  CURRENT_PLCPROJ_SCHEMA_VERSION,
  migratePlcProject,
  SceneSignalPortSchema,
} from './index'

describe('.plcproj schema & migration chain', () => {
  it('parses a valid v1 project with wiringMode and encrypted fault bundle', () => {
    const project = migratePlcProject({
      schemaVersion: CURRENT_PLCPROJ_SCHEMA_VERSION,
      projectId: 'proj-001',
      name: 'E-02 自锁控制实训',
      sceneId: 'E-02',
      wiringMode: 'FULL_CABINET_WIRING',
      driver: 'BUILTIN_IEC',
      components: [
        {
          id: 'qf1',
          catalogId: 'mcb-3p',
          designator: 'QF1',
          position: [0, 0.4, 0],
        },
      ],
      wires: [
        {
          id: 'w1',
          fromComponentId: 'qf1',
          fromTerminalId: 'T1',
          toComponentId: 'km1',
          toTerminalId: 'L1',
          color: 'L1_YELLOW',
          crossSectionMm2: 1.5,
          ferrule: 'PIN',
          screwTightened: true,
          waypoints: [
            [0, 0.35, 0],
            [0.1, 0.35, 0],
          ],
        },
      ],
      ioMappings: [],
      encryptedFaults: {
        kdf: 'PBKDF2-SHA256',
        iterations: 210_000,
        cipher: 'AES-256-GCM',
        saltBase64: 'c2FsdA==',
        ivBase64: 'aXYxMjM0NTY3ODkw',
        ciphertextBase64: 'Y2lwaGVydGV4dA==',
      },
    })

    expect(project.schemaVersion).toBe(1)
    expect(project.wiringMode).toBe('FULL_CABINET_WIRING')
    expect(project.encryptedFaults?.cipher).toBe('AES-256-GCM')
  })

  it('rejects missing or unsupported future schemaVersion', () => {
    expect(() => migratePlcProject({})).toThrow('plcproj_missing_integer_schema_version')
    expect(() => migratePlcProject({ schemaVersion: 99 })).toThrow(
      'plcproj_unsupported_future_schema_version:99',
    )
  })

  it('enforces UPI channel bounds (0..255 for DI/DO, 0..63 for AI/AO)', () => {
    expect(
      SceneSignalPortSchema.safeParse({
        portId: 's_max',
        direction: 'DI',
        upiChannel: 255,
        label: 'Max DI',
      }).success,
    ).toBe(true)

    expect(
      SceneSignalPortSchema.safeParse({
        portId: 'ai_max',
        direction: 'AI',
        upiChannel: 63,
        label: 'Max AI',
      }).success,
    ).toBe(true)

    expect(
      SceneSignalPortSchema.safeParse({
        portId: 'ai_overflow',
        direction: 'AI',
        upiChannel: 64,
        label: 'Overflow AI',
      }).success,
    ).toBe(false)

    expect(
      SceneSignalPortSchema.safeParse({
        portId: 'ao_overflow',
        direction: 'AO',
        upiChannel: 120,
        label: 'Overflow AO',
      }).success,
    ).toBe(false)
  })
})
