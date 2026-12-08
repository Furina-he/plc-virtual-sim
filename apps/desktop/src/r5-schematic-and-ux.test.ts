import { describe, expect, it } from 'vitest'
import { isWireFullyTightened, terminalKey, type PlcProject, type WireInstance } from '@plc-sim/core'
import {
  buildStandardElectricalLabNetlist,
  buildVfdTestBench,
  type StandardElectricalLabId,
} from '@plc-sim/circuit-solver'
import { AUTOMATION_SCENES, DEVICE_PEDIA_FAMILIES } from '@plc-sim/training-packs'
import { evaluateWorkbenchGuidance } from './guidance/guidance-engine'
import { buildProjectFromStandardLab, syncComponentBridgeAndParams } from './labs/lab-layouts'
import {
  ALL_SCHEMATIC_LAB_IDS,
  getElectricalSchematicDocument,
  hasAuthoredSchematic,
} from './schematics/electrical-schematics'
import { PEDIA_CUTAWAY_SPECS } from './schematics/pedia-family-cutaways'
import { PLC_PID_SPECS } from './schematics/plc-pid-diagrams'
import {
  executeTopologyUndoRedo,
  getTopologyHistoryCounts,
  recordTopologyCheckpoint,
  resetTopologyHistory,
} from './store/topology-history'
import { resolveInitialBootParams, useWorkbenchStore } from './store/workbench-store'
import { SimWorkerClient } from './worker/sim-client'

function edgeKey(a: string, b: string): string {
  return a < b ? `${a}<->${b}` : `${b}<->${a}`
}

describe('Phase R5 — GB/T 4728 Schematics, P&IDs, Safe Undo/Redo & Direct URL Boot', () => {
  it('guarantees 100% data-terminal anchor and wire edge parity for all 9 electrical schematics (E-01..E-08, VFD-BENCH)', () => {
    expect(ALL_SCHEMATIC_LAB_IDS).toHaveLength(9)

    for (const labId of ALL_SCHEMATIC_LAB_IDS) {
      const netlist =
        labId === 'VFD-BENCH'
          ? buildVfdTestBench()
          : buildStandardElectricalLabNetlist(labId as StandardElectricalLabId)
      const doc = getElectricalSchematicDocument(labId)

      const anchorMap = new Map(doc.anchors.map((a) => [a.key, a]))
      const wireEdges = new Set(doc.wires.map((w) => edgeKey(w.fromKey, w.toKey)))

      // 1. Every netlist wire endpoint has a matching schematic data-terminal anchor AND orthogonal wire segment
      for (const w of netlist.wires) {
        const fk = terminalKey(w.fromComponentId, w.fromTerminalId)
        const tk = terminalKey(w.toComponentId, w.toTerminalId)
        expect(anchorMap.has(fk), `${labId} missing schematic anchor ${fk}`).toBe(true)
        expect(anchorMap.has(tk), `${labId} missing schematic anchor ${tk}`).toBe(true)
        expect(wireEdges.has(edgeKey(fk, tk)), `${labId} missing schematic wire ${fk}<->${tk}`).toBe(
          true,
        )
      }

      // 2. Anchors lie cleanly inside the printable frame and never collide with each other
      for (let i = 0; i < doc.anchors.length; i++) {
        const a = doc.anchors[i]!
        expect(a.x).toBeGreaterThanOrEqual(24)
        expect(a.x).toBeLessThanOrEqual(936)
        expect(a.y).toBeGreaterThanOrEqual(40)
        expect(a.y).toBeLessThanOrEqual(514)
        for (let j = i + 1; j < doc.anchors.length; j++) {
          const b = doc.anchors[j]!
          const dist = Math.hypot(a.x - b.x, a.y - b.y)
          expect(
            dist,
            `${labId} anchors ${a.key} and ${b.key} overlap (${dist.toFixed(1)}px)`,
          ).toBeGreaterThanOrEqual(12)
        }
      }
    }
  })

  it('provides 20 genuinely differentiated P&ID diagrams for A-01..A-20 and 4 cutaway specs for Device Pedia families', () => {
    expect(AUTOMATION_SCENES).toHaveLength(20)
    const diagramKinds = new Set<string>()
    for (const sc of AUTOMATION_SCENES) {
      const spec = PLC_PID_SPECS[sc.id]
      expect(spec, `Missing P&ID spec for ${sc.id}`).toBeDefined()
      diagramKinds.add(spec!.diagramKind)
      expect(spec!.interlockNote).not.toMatch(/UPI|SeqLock/i)
      expect(spec!.processBadge.length).toBeGreaterThan(2)
    }
    expect(diagramKinds.size).toBe(20)

    expect(DEVICE_PEDIA_FAMILIES).toHaveLength(4)
    for (const fam of DEVICE_PEDIA_FAMILIES) {
      const cutaway = PEDIA_CUTAWAY_SPECS[fam.id]
      expect(cutaway, `Missing Pedia cutaway for ${fam.id}`).toBeDefined()
      expect(cutaway.layers).toHaveLength(4)
    }
  })

  it('enforces single SimWorker power-off and 2-wire-per-terminal rules for schematic 2-click wiring and wire updates', async () => {
    const built = buildProjectFromStandardLab('E-01', {
      includeReferenceWires: false,
      initialBreakerClosed: false,
    })
    const client = new SimWorkerClient()
    try {
      await client.loadCircuit(built.circuitInit)

      const mkWire = (id: string, fc: string, ft: string, tc: string, tt: string): WireInstance => ({
        id,
        fromComponentId: fc,
        fromTerminalId: ft,
        toComponentId: tc,
        toTerminalId: tt,
        color: 'CTRL_RED',
        crossSectionMm2: 1.0,
        ferrule: 'PIN',
        screwTightened: true,
        waypoints: [],
      })

      // Powered off: 2 wires on sb1:2 succeed, 3rd wire on sb1:2 is blocked by GB 2-wire limit
      const w1 = await client.addWire(mkWire('w1', 'sb1', '2', 'sb2', '3'))
      const w2 = await client.addWire(mkWire('w2', 'sb1', '2', 'km1', '13'))
      const w3 = await client.addWire(mkWire('w3', 'sb1', '2', 'fr1', '95'))
      expect(w1.ok).toBe(true)
      expect(w2.ok).toBe(true)
      expect(w3.ok).toBe(false)
      if (!w3.ok) expect(w3.code).toBe('terminal_wire_limit_exceeded')

      // Powered off: updateWire changes color & labelTube cleanly
      const updOff = await client.updateWire('w1', { color: 'L1_YELLOW', labelTube: 'L1-01' })
      expect(updOff.ok).toBe(true)
      if (updOff.ok) {
        expect(updOff.value.color).toBe('L1_YELLOW')
        expect(updOff.value.labelTube).toBe('L1-01')
      }

      // Energize Bench Supply + QF1 -> live wiring & wire updates must be blocked with live_wiring_forbidden
      await client.setBenchSupplyOn(true)
      await client.setBreakerClosed('qf1', true)
      expect(client.getLatestSnapshot()?.mainPowerEnergized).toBe(true)

      const liveAdd = await client.addWire(mkWire('w4', 'fu2', '2', 'fr1', '95'))
      expect(liveAdd.ok).toBe(false)
      if (!liveAdd.ok) expect(liveAdd.code).toBe('live_wiring_forbidden')

      const liveUpd = await client.updateWire('w1', { labelTube: 'BAD' })
      expect(liveUpd.ok).toBe(false)
      if (!liveUpd.ok) expect(liveUpd.code).toBe('live_wiring_forbidden')
      expect(client.getLatestSnapshot()?.audit.liveSafetyViolationCount).toBeGreaterThanOrEqual(2)
    } finally {
      client.dispose()
    }
  })

  it('losslessly undoes/redoes wires, components, I/O and HMI while powered off, blocks live undo, and preserves exam audit integrity', async () => {
    const built = buildProjectFromStandardLab('E-01', {
      includeReferenceWires: false,
      initialBreakerClosed: false,
    })
    const client = new SimWorkerClient()
    try {
      await client.loadCircuit(built.circuitInit)
      // Inject a practice fault to verify undo never clears faults or audit counters
      const injected = await client.injectRandomPracticeFault(42)
      expect(injected.faultCount).toBe(1)

      let currentProject: PlcProject = {
        ...built.project,
        wires: [],
        ioMappings: [{ portId: 'start', plcAddress: 'I0.0' }],
      }
      resetTopologyHistory('r5-test-e01', currentProject)

      // Add 1 wire offline and record checkpoint
      const wire1: WireInstance = {
        id: 'w_undo_1',
        fromComponentId: 'fu2',
        fromTerminalId: '2',
        toComponentId: 'fr1',
        toTerminalId: '95',
        color: 'CTRL_RED',
        crossSectionMm2: 1.0,
        ferrule: 'PIN',
        screwTightened: true,
        waypoints: [],
      }
      const addRes = await client.addWire(wire1)
      expect(addRes.ok).toBe(true)
      currentProject = {
        ...currentProject,
        wires: [wire1],
        ioMappings: [{ portId: 'start', plcAddress: 'I10.0' }],
      }
      recordTopologyCheckpoint(currentProject)
      expect(getTopologyHistoryCounts().undoCount).toBe(1)

      const applyProject = (restored: {
        readonly components: readonly PlcProject['components'][number][]
        readonly wires: readonly PlcProject['wires'][number][]
        readonly ioMappings: readonly PlcProject['ioMappings'][number][]
        readonly hmiProject?: PlcProject['hmiProject']
      }) => {
        currentProject = {
          ...currentProject,
          components: [...restored.components],
          wires: [...restored.wires],
          ioMappings: [...restored.ioMappings],
          hmiProject: restored.hmiProject ?? currentProject.hmiProject,
        }
      }

      // 1. Live power blocks undo with live_wiring_forbidden AND leaves stack & circuit unchanged
      await client.setBenchSupplyOn(true)
      await client.setBreakerClosed('qf1', true)
      const liveUndo = await executeTopologyUndoRedo({
        direction: 'undo',
        client,
        currentProject,
        onApplyProject: applyProject,
      })
      expect(liveUndo.ok).toBe(false)
      if (!liveUndo.ok) expect(liveUndo.reason).toBe('live_wiring_forbidden')
      expect(currentProject.wires).toHaveLength(1)
      expect(getTopologyHistoryCounts().undoCount).toBe(1)
      const violationsAfterLiveUndo =
        client.getLatestSnapshot()?.audit.liveSafetyViolationCount ?? 0
      expect(violationsAfterLiveUndo).toBeGreaterThanOrEqual(1)

      // 2. Power off -> undo succeeds cleanly, restoring wires & I/O mappings, WITHOUT wiping faults or violation count!
      await client.setBreakerClosed('qf1', false)
      const offUndo = await executeTopologyUndoRedo({
        direction: 'undo',
        client,
        currentProject,
        onApplyProject: applyProject,
      })
      expect(offUndo.ok).toBe(true)
      expect(currentProject.wires).toHaveLength(0)
      expect(currentProject.ioMappings[0]?.plcAddress).toBe('I0.0')
      expect(client.getLatestSnapshot()?.wireInstances).toHaveLength(0)
      expect(client.getLatestSnapshot()?.audit.totalFaultCount).toBe(1)
      expect(client.getLatestSnapshot()?.audit.liveSafetyViolationCount).toBe(
        violationsAfterLiveUndo,
      )

      // 3. Redo restores wire & I/O mapping losslessly
      const offRedo = await executeTopologyUndoRedo({
        direction: 'redo',
        client,
        currentProject,
        onApplyProject: applyProject,
      })
      expect(offRedo.ok).toBe(true)
      expect(currentProject.wires).toHaveLength(1)
      expect(currentProject.ioMappings[0]?.plcAddress).toBe('I10.0')
      expect(client.getLatestSnapshot()?.wireInstances).toHaveLength(1)
    } finally {
      client.dispose()
    }
  })

  it('boots directly into ?scene=A-06 automation workbench and ?view=schematic-popout', () => {
    const a06Boot = resolveInitialBootParams('?view=workbench&scene=A-06')
    expect(a06Boot.surface).toBe('workbench')
    expect(a06Boot.resolvedScene.sceneId).toBe('A-06')
    expect(a06Boot.resolvedScene.wiringMode).toBe('SOFT_IO_MAPPING')
    expect(a06Boot.drawerTab).toBe('plc')
    expect(a06Boot.resolvedScene.name).toContain('四节传送带')

    const popoutBoot = resolveInitialBootParams('?view=schematic-popout&scene=E-05')
    expect(popoutBoot.surface).toBe('schematic-popout')
    expect(popoutBoot.resolvedScene.sceneId).toBe('E-05')
  })

  it('evaluates Turn-by-Turn Hero Actions including wrong-wire detection and autonomous anti-spoiler mode', () => {
    const built = buildProjectFromStandardLab('E-01', {
      includeReferenceWires: false,
      initialBreakerClosed: false,
    })
    const wrongWire: WireInstance = {
      id: 'w_wrong_1',
      fromComponentId: 'sb1',
      fromTerminalId: '1',
      toComponentId: 'm1',
      toTerminalId: 'W1',
      color: 'CTRL_RED',
      crossSectionMm2: 1.0,
      ferrule: 'PIN',
      screwTightened: true,
      waypoints: [],
    }
    const projWithWrong: PlcProject = { ...built.project, wires: [wrongWire] }

    const guidedEval = evaluateWorkbenchGuidance({
      project: projWithWrong,
      simSnap: null,
      constructionMode: 'strict',
      electricalEntryMode: 'guided',
    })
    expect(guidedEval.heroAction.kind).toBe('wire_remove')
    expect(guidedEval.wrongWireIds).toContain('w_wrong_1')

    const autonomousEval = evaluateWorkbenchGuidance({
      project: built.project,
      simSnap: null,
      constructionMode: 'strict',
      electricalEntryMode: 'autonomous',
    })
    expect(autonomousEval.autonomousHidden).toBe(true)
    expect(autonomousEval.nextWireHint).toBeNull()
  })

  it('synchronizes both endpoint tightening flags on updateWire so strict-mode MNA clears loose contact', async () => {
    const built = buildProjectFromStandardLab('E-01', {
      includeReferenceWires: false,
      initialBreakerClosed: false,
    })
    const client = new SimWorkerClient()
    try {
      await client.loadCircuit({ ...built.circuitInit, constructionMode: 'strict' })
      const added = await client.addWire({
        id: 'w_strict_1',
        fromComponentId: 'src',
        fromTerminalId: 'L1',
        toComponentId: 'qf1',
        toTerminalId: 'L1',
        color: 'L1_YELLOW',
        crossSectionMm2: 2.5,
        ferrule: 'PIN',
        screwTightened: false,
        waypoints: [],
      })
      expect(added.ok).toBe(true)
      if (!added.ok) return
      expect(isWireFullyTightened(added.value)).toBe(false)
      expect(added.value.fromScrewTightened).toBe(false)
      expect(added.value.toScrewTightened).toBe(false)

      const tightened = await client.updateWire('w_strict_1', { screwTightened: true })
      expect(tightened.ok).toBe(true)
      if (!tightened.ok) return
      expect(tightened.value.screwTightened).toBe(true)
      expect(tightened.value.fromScrewTightened).toBe(true)
      expect(tightened.value.toScrewTightened).toBe(true)
      expect(isWireFullyTightened(tightened.value)).toBe(true)
    } finally {
      client.dispose()
    }
  })

  it('restores motor bridge (Y/DELTA) inside MNA solver when undoing/redoing component config', async () => {
    const built = buildProjectFromStandardLab('E-01', {
      includeReferenceWires: false,
      initialBreakerClosed: false,
    })
    const client = new SimWorkerClient()
    try {
      await client.loadCircuit(built.circuitInit)
      let currentProject: PlcProject = built.project
      resetTopologyHistory('r5-motor-bridge-undo', currentProject)
      expect(client.getLatestSnapshot()?.motors.m1?.bridge).toBe('Y')

      const res = await client.setMotorBridge('m1', 'DELTA')
      expect(res.ok).toBe(true)
      currentProject = {
        ...currentProject,
        components: syncComponentBridgeAndParams(currentProject.components, 'm1', {
          motorBridge: 'DELTA',
        }),
      }
      recordTopologyCheckpoint(currentProject)
      expect(client.getLatestSnapshot()?.motors.m1?.bridge).toBe('DELTA')

      const undoRes = await executeTopologyUndoRedo({
        direction: 'undo',
        client,
        currentProject,
        onApplyProject: (snap) => {
          currentProject = {
            ...currentProject,
            components: [...snap.components],
            wires: [...snap.wires],
            ioMappings: [...snap.ioMappings],
            hmiProject: snap.hmiProject,
          }
        },
      })
      expect(undoRes.ok).toBe(true)
      expect(currentProject.components.find((c) => c.id === 'm1')?.motorBridge).toBe('Y')
      expect(client.getLatestSnapshot()?.motors.m1?.bridge).toBe('Y')
    } finally {
      client.dispose()
    }
  })

  it('syncs external PLC HMI bindings and restores undefined hmiProject when undoing first HMI edit', async () => {
    const client = new SimWorkerClient()
    try {
      await client.loadAutomationScene({
        sceneId: 'A-06',
        brand: 'SIEMENS',
        targetProfile: 'SIMULATOR',
        wiringMode: 'SOFT_IO_MAPPING',
        ioMappings: [{ portId: 'btn_start', plcAddress: 'I0.0' }],
        cabinetWires: [],
        cabinetComponents: [],
      })
      let currentProject: PlcProject = {
        schemaVersion: 1,
        projectId: 'proj-a06-hmi-undo',
        name: '四节传送带',
        sceneId: 'A-06',
        wiringMode: 'SOFT_IO_MAPPING',
        driver: 'SIEMENS_PLCSIM',
        components: [],
        wires: [],
        ioMappings: [{ portId: 'btn_start', plcAddress: 'I0.0' }],
        faults: [],
        hmiProject: undefined,
      }
      resetTopologyHistory('r5-hmi-undo', currentProject)

      currentProject = {
        ...currentProject,
        hmiProject: {
          title: '自定义HMI',
          widthPx: 800,
          heightPx: 480,
          activeScreenId: 'main',
          screens: [{ id: 'main', name: '主屏', widgets: [] }],
        },
      }
      recordTopologyCheckpoint(currentProject)

      const syncedValues: (PlcProject['hmiProject'] | 'uncalled')[] = []
      const undoRes = await executeTopologyUndoRedo({
        direction: 'undo',
        client,
        currentProject,
        onSyncExternalHmiBindings: (hmi) => {
          syncedValues.push(hmi)
        },
        onApplyProject: (snap) => {
          currentProject = {
            ...currentProject,
            components: [...snap.components],
            wires: [...snap.wires],
            ioMappings: [...snap.ioMappings],
            hmiProject: snap.hmiProject,
          }
        },
      })
      expect(undoRes.ok).toBe(true)
      expect(currentProject.hmiProject).toBeUndefined()
      expect(syncedValues).toEqual([undefined])
    } finally {
      client.dispose()
    }
  })

  it('rejects wiring to unmounted devices in FREE-CABINET and flags FREE-CABINET as having no fixed schematic', async () => {
    expect(hasAuthoredSchematic('FREE-CABINET')).toBe(false)
    expect(hasAuthoredSchematic('E-01')).toBe(true)

    const built = buildProjectFromStandardLab('FREE-CABINET', {
      includeReferenceWires: false,
      initialBreakerClosed: false,
    })
    const client = new SimWorkerClient()
    try {
      await client.loadCircuit(built.circuitInit)
      const ghostWire = await client.addWire({
        id: 'w_ghost_1',
        fromComponentId: 'src',
        fromTerminalId: 'L1',
        toComponentId: 'qf1',
        toTerminalId: 'L1',
        color: 'L1_YELLOW',
        crossSectionMm2: 2.5,
        ferrule: 'PIN',
        screwTightened: true,
        waypoints: [],
      })
      expect(ghostWire.ok).toBe(false)
      if (!ghostWire.ok) expect(ghostWire.code).toBe('component_not_found')
      expect(client.getLatestSnapshot()?.wireInstances).toHaveLength(0)
    } finally {
      client.dispose()
    }
  })

  it('preserves explicit entryMode in loadProject and restores full custom project snapshot via resumeRecentSession', () => {
    const built = buildProjectFromStandardLab('E-01', {
      includeReferenceWires: false,
      initialBreakerClosed: false,
    })
    const customWire: WireInstance = {
      id: 'w_custom_resume',
      fromComponentId: 'pwr',
      fromTerminalId: 'L1',
      toComponentId: 'qf1',
      toTerminalId: 'L1',
      color: 'L1_YELLOW',
      crossSectionMm2: 2.5,
      ferrule: 'PIN',
      screwTightened: true,
      waypoints: [],
    }
    const customProj: PlcProject = {
      ...built.project,
      wires: [customWire],
    }

    const store = useWorkbenchStore.getState()
    store.loadProject(built.project, null, { entryMode: 'autonomous' })
    expect(useWorkbenchStore.getState().electricalEntryMode).toBe('autonomous')

    store.saveRecentSession({
      sceneId: customProj.sceneId,
      title: customProj.name,
      wiringMode: customProj.wiringMode,
      entryMode: 'autonomous',
      wireCount: 1,
      completedSteps: 2,
      totalSteps: 5,
      updatedAtIso: new Date().toISOString(),
      filePath: 'C:/labs/my-e01.plcproj',
      projectSnapshot: customProj,
    })
    store.returnToLauncher()
    useWorkbenchStore.getState().resumeRecentSession()

    const resumed = useWorkbenchStore.getState()
    expect(resumed.surface).toBe('workbench')
    expect(resumed.electricalEntryMode).toBe('autonomous')
    expect(resumed.activeFilePath).toBe('C:/labs/my-e01.plcproj')
    expect(resumed.activeProject.wires).toHaveLength(1)
    expect(resumed.activeProject.wires[0]?.id).toBe('w_custom_resume')
  })
})
