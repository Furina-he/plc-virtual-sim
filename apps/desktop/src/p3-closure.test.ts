import { describe, expect, it } from 'vitest'
import {
  deriveCabinetIoMappings,
  migratePlcProject,
  type WireInstance,
} from '@plc-sim/core'
import {
  BENCHMARK_AUTOMATION_SCENE_IDS,
  getBenchmarkSceneDefinition,
} from '@plc-sim/sim-worker'
import {
  buildEffectiveSidecarHmiBindings,
  buildProjectFromAutomationScene,
  mountedComponentsToViewportVisuals,
} from './labs/lab-layouts'
import { SimWorkerClient } from './worker/sim-client'

describe('P3 Desktop Workbench Automation, Free I/O, HMI & Mock External Gateway E2E', () => {
  it('builds all 20 automation scene projects with ready-made CAD visuals and lossless .plcproj roundtrip', () => {
    expect(BENCHMARK_AUTOMATION_SCENE_IDS).toHaveLength(20)
    for (const sceneId of BENCHMARK_AUTOMATION_SCENE_IDS) {
      const project = buildProjectFromAutomationScene(sceneId)
      expect(project.wiringMode).toBe('SOFT_IO_MAPPING')
      expect(project.ioMappings.length).toBeGreaterThan(0)
      expect(project.hmiProject).toBeDefined()

      const visuals = mountedComponentsToViewportVisuals(project.components)
      expect(visuals.length).toBe(project.components.length)
      expect(visuals.every((v) => v.glbUrl.startsWith('/assets/cabinet/'))).toBe(true)

      if (sceneId === 'A-09' || sceneId === 'A-10') {
        expect(visuals.some((v) => v.catalogId === 'vfd-general')).toBe(true)
        expect(visuals.some((v) => v.catalogId === 'motor-3ph')).toBe(true)
      }

      const restored = migratePlcProject(JSON.parse(JSON.stringify(project)))
      expect(restored.sceneId).toBe(sceneId)
      expect(restored.hmiProject?.screens.length).toBe(project.hmiProject?.screens.length)
      expect(restored.ioMappings).toEqual(project.ioMappings)
    }
  })

  it('drives A-09 through SimWorkerClient Mock External PLC lifecycle (BridgeReady -> PlcRunSynced -> DisconnectedFrozen)', async () => {
    const client = new SimWorkerClient()
    try {
      const project = buildProjectFromAutomationScene('A-09')
      await client.loadAutomationScene({
        sceneId: 'A-09',
        wiringMode: 'SOFT_IO_MAPPING',
        ioMappings: project.ioMappings,
        autoStartBuiltinDemo: false,
      })

      // Connect Mock external Sidecar in CPU STOP (BridgeReady)
      const stopEvt = await client.connectExternalPlcMock({
        driver: 'SIEMENS_PLCSIM',
        cpuRunning: false,
        mockPreset: 'vfd_drive',
      })
      expect(stopEvt.state).toBe('BridgeReady')
      expect(await client.setSimSpeed(5)).toBe(1) // Locked to 1.0x

      // Switch Mock CPU to RUN -> PlcRunSynced
      const runEvt = await client.setMockPlcCpuRunning(true)
      expect(runEvt?.state).toBe('PlcRunSynced')

      // Write HMI FWD=1 and target freq=30.0Hz (300)
      await client.setHmiRegister(0, 1)
      await client.setHmiRegister(3, 300)

      // Simulate sudden Sidecar crash -> immediately DisconnectedFrozen (classified as transport disconnect, not fabricated 3 missed cycles)
      const frozen = await client.simulateMockPlcCrash()
      expect(frozen.state).toBe('DisconnectedFrozen')
      expect(frozen.diagnosticCode).toBe('transport_disconnected')
      expect(frozen.freezeCause).toBe('transport_disconnect')
      expect(frozen.missedCycles).toBe(0)
      expect(frozen.firstError?.stage).toBe('transport')
      expect(frozen.firstError?.rawError).toBe('mock_sidecar_process_killed')

      // Disconnect back to Built-in Soft PLC -> restores 5x speed unlock
      await client.disconnectExternalPlc(true)
      expect(await client.setSimSpeed(5)).toBe(5)
    } finally {
      client.dispose()
    }
  })

  it('derives read-only 2D I/O view reactively when 3D cabinet PLC wires are added or removed in FULL_CABINET_WIRING', () => {
    const components = [
      { id: 'plc1', catalogId: 'plc-s7-1200', designator: 'PLC1' },
      { id: 'sb1', catalogId: 'push-button-sb', designator: 'SB1' },
      { id: 'km1', catalogId: 'contactor-ac', designator: 'KM1' },
    ]
    const w1: WireInstance = {
      id: 'w_di0',
      fromComponentId: 'sb1',
      fromTerminalId: '3',
      toComponentId: 'plc1',
      toTerminalId: 'I0.0',
      color: 'DC24_BROWN',
      crossSectionMm2: 0.75,
      ferrule: 'PIN',
      screwTightened: true,
      waypoints: [],
    }
    const w2: WireInstance = {
      id: 'w_do0',
      fromComponentId: 'plc1',
      fromTerminalId: 'Q0.0',
      toComponentId: 'km1',
      toTerminalId: 'A1',
      color: 'CTRL_RED',
      crossSectionMm2: 1.0,
      ferrule: 'PIN',
      screwTightened: true,
      waypoints: [],
    }

    const before = deriveCabinetIoMappings({ wires: [w1], components, brand: 'SIEMENS' })
    expect(before).toHaveLength(1)
    expect(before[0]?.plcAddress).toBe('I0.0')

    const afterAdd = deriveCabinetIoMappings({ wires: [w1, w2], components, brand: 'SIEMENS' })
    expect(afterAdd).toHaveLength(2)
    expect(afterAdd.map((r) => r.plcAddress)).toEqual(['I0.0', 'Q0.0'])

    const afterRemove = deriveCabinetIoMappings({ wires: [w2], components, brand: 'SIEMENS' })
    expect(afterRemove).toHaveLength(1)
    expect(afterRemove[0]?.plcAddress).toBe('Q0.0')
  })

  it('Review A7: propagates user-edited HMI addresses (MW26 -> MW60) into Sidecar handshake and live reconfigure', async () => {
    const project = buildProjectFromAutomationScene('A-09')
    const sceneDef = getBenchmarkSceneDefinition('A-09')!
    const editedHmi = {
      ...project.hmiProject!,
      screens: project.hmiProject!.screens.map((sc) => ({
        ...sc,
        widgets: sc.widgets.map((w) =>
          w.targetPlcAddress === 'MW26' ? { ...w, targetPlcAddress: 'MW60' } : w,
        ),
      })),
    }

    const effective = buildEffectiveSidecarHmiBindings(editedHmi, sceneDef, 'SIEMENS')
    const freqBinding = effective.find((b) => b.regIndex === 3)
    expect(freqBinding?.plcAddress).toBe('MW60')

    const client = new SimWorkerClient()
    try {
      await client.loadAutomationScene({
        sceneId: 'A-09',
        wiringMode: 'SOFT_IO_MAPPING',
        ioMappings: project.ioMappings,
        hmiBindings: effective,
        autoStartBuiltinDemo: false,
      })
      const evt1 = await client.connectExternalPlcMock({
        driver: 'SIEMENS_PLCSIM',
        cpuRunning: true,
        mockPreset: 'vfd_drive',
      })
      expect(evt1.state).toBe('PlcRunSynced')

      // Live rebind after connection MUST re-handshake with bumped epoch
      const updatedBindings = effective.map((b) =>
        b.regIndex === 3 ? { ...b, plcAddress: 'MW64' } : b,
      )
      const evt2 = await client.reconfigureExternalPlcSession(updatedBindings)
      expect(evt2?.state).toBe('PlcRunSynced')
      expect((evt2?.sessionEpoch ?? 0)).toBeGreaterThan(evt1.sessionEpoch)
    } finally {
      client.dispose()
    }
  })
})
