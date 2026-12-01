import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CURRENT_PLCPROJ_SCHEMA_VERSION, type PlcProject } from '@plc-sim/core'
import {
  createStarterPlcProject,
  loadPlcProjectFile,
  savePlcProjectFile,
} from './project-storage'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('.plcproj atomic persistence & AC-5 lossless round-trip', () => {
  it('saves and reloads a full project (components, wires, motorBridge, encryptedFaults) losslessly', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plc-proj-test-'))
    tempDirs.push(dir)
    const targetPath = join(dir, 'lab-e07.plcproj')

    const project: PlcProject = {
      schemaVersion: CURRENT_PLCPROJ_SCHEMA_VERSION,
      projectId: 'proj-e07-roundtrip',
      name: 'E-07 Y-△ 降压启动实训',
      sceneId: 'E-07',
      wiringMode: 'FULL_CABINET_WIRING',
      driver: 'BUILTIN_IEC',
      components: [
        {
          id: 'qf1',
          catalogId: 'mcb-3p',
          designator: 'QF1',
          position: [-0.2, 1.44, -2.04],
          rotationY: 0,
          parameters: { ratedCurrentA: 16 },
        },
        {
          id: 'm1',
          catalogId: 'motor-3ph',
          designator: 'M1',
          position: [0.45, 0.9, -1.9],
          rotationY: 0,
          motorBridge: 'NONE',
          parameters: { ratedPowerKw: 2.2 },
        },
      ],
      wires: [
        {
          id: 'w-l1',
          fromComponentId: 'qf1',
          fromTerminalId: 'T1',
          toComponentId: 'km1',
          toTerminalId: 'L1',
          color: 'L1_YELLOW',
          crossSectionMm2: 1.5,
          ferrule: 'PIN',
          screwTightened: true,
          labelTube: 'U11',
          waypoints: [
            [-0.2, 1.38, -2.02],
            [-0.1, 1.38, -2.02],
          ],
        },
      ],
      ioMappings: [{ portId: 'start_btn', plcAddress: 'I0.0' }],
      faults: [
        {
          id: 'f1',
          targetId: 'km1_no',
          kind: 'HIGH_RESISTANCE_CONTACT',
          overrideResistanceOhm: 850,
        },
      ],
      encryptedFaults: {
        kdf: 'PBKDF2-SHA256',
        iterations: 210_000,
        cipher: 'AES-256-GCM',
        saltBase64: 'c2FsdDEyMzQ=',
        ivBase64: 'aXYxMjM0NTY3ODkw',
        ciphertextBase64: 'Y2lwaGVydGV4dA==',
      },
    }

    savePlcProjectFile(targetPath, project)
    const reloaded = loadPlcProjectFile(targetPath)
    expect(reloaded).toEqual(project)

    // Ensure atomic temp file was renamed cleanly with zero `.tmp` leftovers
    expect(readdirSync(dir)).toEqual(['lab-e07.plcproj'])
  })

  it('creates valid starter projects and rejects corrupt JSON or unsupported future versions', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plc-proj-err-'))
    tempDirs.push(dir)

    const starter = createStarterPlcProject('A-06', '四节传送带控制实训')
    expect(starter.schemaVersion).toBe(1)
    expect(starter.wiringMode).toBe('SOFT_IO_MAPPING')

    const badJsonPath = join(dir, 'corrupt.plcproj')
    writeFileSync(badJsonPath, '{not valid json', 'utf-8')
    expect(() => loadPlcProjectFile(badJsonPath)).toThrow('plcproj_invalid_json')

    const futurePath = join(dir, 'future.plcproj')
    writeFileSync(futurePath, JSON.stringify({ schemaVersion: 99 }), 'utf-8')
    expect(() => loadPlcProjectFile(futurePath)).toThrow(
      'plcproj_unsupported_future_schema_version:99',
    )
  })
})
