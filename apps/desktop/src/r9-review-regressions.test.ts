import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CURRENT_PLCPROJ_SCHEMA_VERSION,
  evaluateElectricalTopologyEquivalence,
  isWireEndpointTightened,
  PlcProjectSchema,
  type WireInstance,
} from '@plc-sim/core'
import { buildStandardElectricalLabNetlist, CircuitSimulationEngine } from '@plc-sim/circuit-solver'
import {
  AUTOMATION_SCENE_FIELD_CONTROLS,
  dmmDialModeFromAngle,
  resolveBenchMeterCollisionPosition,
  VOLTAGE_PEN_GLB_URL,
} from '@plc-sim/scene-3d'
import {
  BENCHMARK_AUTOMATION_SCENE_IDS,
  getBenchmarkSceneDefinition,
} from '@plc-sim/sim-worker'
import { computeSchematicSvgDimensions } from './components/workbench/InteractiveSchematicView'
import { resolveSchematicTemplateWireBindings } from './components/workbench/schematic-wire-binding'
import {
  BENCH_METER_CATALOG,
  buildMountedComponentForCatalogPlacement,
  buildProjectFromAutomationScene,
  buildProjectFromStandardLab,
  MOUNTABLE_CABINET_CATALOG,
  reconcileAutomationSceneComponents,
} from './labs/lab-layouts'
import {
  recordTopologyCheckpoint,
  resetTopologyHistory,
  useTopologyHistoryStore,
} from './store/topology-history'
import {
  serializeBenchMetersToProject,
  useWorkbenchStore,
  validateDmmJacks,
} from './store/workbench-store'

describe('Phase R9 acceptance & regression suite', () => {
  it('R9a: frameless AppTitleBar exposes continuous >=48px .app-drag-region and never blanket-wraps flex-1 wrappers in .app-no-drag', () => {
    const titleBarSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/AppTitleBar.tsx'),
      'utf-8',
    )
    const globalsCss = fs.readFileSync(path.resolve(__dirname, 'styles/globals.css'), 'utf-8')

    expect(titleBarSrc).toContain('data-testid="titlebar-drag-spacer"')
    expect(titleBarSrc).toContain('min-w-12 flex-1')
    expect(titleBarSrc).not.toContain('app-no-drag flex min-w-0 flex-1')
    expect(globalsCss).toContain('.app-drag-region button')
    expect(globalsCss).toContain('-webkit-app-region: no-drag')
  })

  it('R9a: InteractiveSchematicView in contain mode with no overflow does not falsely claim pannable grab cursor', () => {
    const viewportW = 1024
    const viewportH = 680
    const metrics = computeSchematicSvgDimensions({
      containerWidth: viewportW,
      containerHeight: viewportH,
      viewBoxWidth: 960,
      viewBoxHeight: 560,
      fitMode: 'contain',
      zoom: 1,
    })
    expect(metrics.renderedWidth).toBeLessThanOrEqual(viewportW)
    expect(metrics.renderedHeight).toBeLessThanOrEqual(viewportH)
    const canPan = metrics.renderedWidth > viewportW + 2 || metrics.renderedHeight > viewportH + 2
    expect(canPan).toBe(false)
  })

  it('R9a: single-end screw tightness independently distinguishes fromScrewTightened vs toScrewTightened', () => {
    const halfTight = {
      id: 'w1',
      fromComponentId: 'qf1',
      fromTerminalId: '2',
      toComponentId: 'km1',
      toTerminalId: '1',
      color: 'L1_YELLOW' as const,
      crossSectionMm2: 2.5 as const,
      ferrule: 'PIN' as const,
      screwTightened: false,
      fromScrewTightened: true,
      toScrewTightened: false,
      waypoints: [],
    }
    expect(isWireEndpointTightened(halfTight, 'from')).toBe(true)
    expect(isWireEndpointTightened(halfTight, 'to')).toBe(false)
  })

  it('R9b: expanded MOUNTABLE_CABINET_CATALOG & BENCH_METER_CATALOG include motor, transformer, rectifier, 3p meter, and 3 bench meters', () => {
    const ids = new Set(MOUNTABLE_CABINET_CATALOG.map((c) => c.catalogId))
    expect(ids.has('motor-3ph')).toBe(true)
    expect(ids.has('transformer-tc')).toBe(true)
    expect(ids.has('rectifier-vc')).toBe(true)
    expect(ids.has('meter-power-3p')).toBe(true)
    expect(BENCH_METER_CATALOG.map((m) => m.meterId)).toEqual(['dmm', 'clamp', 'tacho'])
  })

  it('R9b/R9c: PlcProjectSchema roundtrips wire bendOffset & benchMeters while staying backwards-compatible with legacy projects', () => {
    const base = buildProjectFromStandardLab('E-01', { includeReferenceWires: true }).project
    // 1. Legacy project (no bendOffset, no benchMeters) parses cleanly
    const parsedLegacy = PlcProjectSchema.parse(base)
    expect(parsedLegacy.schemaVersion).toBe(CURRENT_PLCPROJ_SCHEMA_VERSION)
    expect(parsedLegacy.benchMeters).toBeUndefined()

    // 2. Upgraded project with bendOffset & benchMeters roundtrips losslessly
    const upgraded = {
      ...base,
      wires: base.wires.map((w, idx) =>
        idx === 0 ? { ...w, bendOffset: [0.035, -0.015, 0.005] as [number, number, number] } : w,
      ),
      benchMeters: {
        dmm: {
          deployed: true,
          position: [-0.52, 0.851, -1.64] as [number, number, number],
          rotationY: 0,
          redJack: 'V_OHM' as const,
          blackJack: 'COM' as const,
        },
        clamp: {
          deployed: true,
          position: [0.54, 0.851, -1.66] as [number, number, number],
          rotationY: 0,
        },
      },
    }
    const parsedNew = PlcProjectSchema.parse(upgraded)
    expect(parsedNew.wires[0]?.bendOffset).toEqual([0.035, -0.015, 0.005])
    expect(parsedNew.benchMeters?.dmm?.redJack).toBe('V_OHM')
    expect(parsedNew.benchMeters?.clamp?.deployed).toBe(true)

    // 3. zundo topology history preserves & restores moved component position and wire bendOffset
    resetTopologyHistory('r9-undo', base, 'demo')
    const moved = {
      ...upgraded,
      components: upgraded.components.map((c) =>
        c.id === 'km1' ? { ...c, position: [0.22, c.position[1], c.position[2]] as [number, number, number] } : c,
      ),
    }
    recordTopologyCheckpoint(moved, 'demo')
    expect(useTopologyHistoryStore.getState().wires[0]?.bendOffset).toEqual([0.035, -0.015, 0.005])
    useTopologyHistoryStore.temporal.getState().undo(1)
    expect(useTopologyHistoryStore.getState().wires[0]?.bendOffset).toBeUndefined()
    useTopologyHistoryStore.temporal.getState().redo(1)
    expect(useTopologyHistoryStore.getState().wires[0]?.bendOffset).toEqual([0.035, -0.015, 0.005])
  })

  it('R9b/R9c: POWER_METER_3P senses real 380V line voltages & 220V phase voltages inside MNA CircuitSimulationEngine', () => {
    const engine = new CircuitSimulationEngine({
      devices: [
        { id: 'src', designator: 'PWR', kind: 'THREE_PHASE_SOURCE' },
        { id: 'pv1', designator: 'PV1', kind: 'POWER_METER_3P' },
      ],
      wires: [
        { id: 'wa', fromComponentId: 'src', fromTerminalId: 'L1', toComponentId: 'pv1', toTerminalId: 'UA', color: 'L1_YELLOW', crossSectionMm2: 1.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'wb', fromComponentId: 'src', fromTerminalId: 'L2', toComponentId: 'pv1', toTerminalId: 'UB', color: 'L2_GREEN', crossSectionMm2: 1.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'wc', fromComponentId: 'src', fromTerminalId: 'L3', toComponentId: 'pv1', toTerminalId: 'UC', color: 'L3_RED', crossSectionMm2: 1.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'wn', fromComponentId: 'src', fromTerminalId: 'N', toComponentId: 'pv1', toTerminalId: 'UN', color: 'N_LIGHT_BLUE', crossSectionMm2: 1.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      ],
      faults: [],
    })
    const snap = engine.step(0.01)
    const pm = snap.powerMeters?.get('pv1')
    expect(pm).toBeDefined()
    expect(pm?.powered).toBe(true)
    expect(pm?.uabV).toBeGreaterThan(365)
    expect(pm?.uabV).toBeLessThan(395)
    expect(pm?.uaV).toBeGreaterThan(210)
    expect(pm?.uaV).toBeLessThan(230)

    // Live resistance test blows fuse with single-edge violation count until reset
    const r1 = engine.measureMultimeter('OHM', 'src:L1', 'src:N')
    expect(r1.fuseBlown).toBe(true)
    const countAfterFirst = engine.getLiveResistanceViolationCount()
    expect(countAfterFirst).toBe(1)
    const r2 = engine.measureMultimeter('OHM', 'src:L1', 'src:N')
    expect(r2.fuseBlown).toBe(true)
    expect(engine.getLiveResistanceViolationCount()).toBe(1)
  })

  it('R9c: strict-mode DMM jack validation blocks unplugged / 10A misplug, while fast mode auto-readies', () => {
    expect(validateDmmJacks('strict', 'VAC', 'V_OHM', 'COM').ok).toBe(true)
    expect(validateDmmJacks('strict', 'VAC', 'UNPLUGGED', 'COM')).toMatchObject({
      ok: false,
      code: 'jack_unplugged',
    })
    expect(validateDmmJacks('strict', 'VAC', 'V_OHM', 'UNPLUGGED')).toMatchObject({
      ok: false,
      code: 'jack_unplugged',
    })
    expect(validateDmmJacks('strict', 'OHM', 'A10', 'COM')).toMatchObject({
      ok: false,
      code: 'jack_misplugged_10a',
    })
    // OFF range or fast mode never blocks
    expect(validateDmmJacks('strict', 'OFF', 'UNPLUGGED', 'UNPLUGGED').ok).toBe(true)
    expect(validateDmmJacks('fast', 'VAC', 'A10', 'UNPLUGGED').ok).toBe(true)
  })

  it('P1-1: stowing DMM marks deployed=false, clears activeBenchMeter, and guards WorkbenchShell poll/spark path', () => {
    const store = useWorkbenchStore.getState()
    const base = buildProjectFromStandardLab('E-01', { includeReferenceWires: false }).project
    store.loadProject(base, null)
    store.activateBenchMeter('dmm')
    expect(useWorkbenchStore.getState().benchMeters.dmm.deployed).toBe(true)
    expect(useWorkbenchStore.getState().activeBenchMeter).toBe('dmm')

    store.setBenchMeterDeployed('dmm', false)
    const afterStow = useWorkbenchStore.getState()
    expect(afterStow.benchMeters.dmm.deployed).toBe(false)
    expect(afterStow.activeBenchMeter).toBeNull()
    expect(afterStow.activeProject.benchMeters?.dmm?.deployed).toBe(false)

    // Verify WorkbenchShell multimeter poller explicitly gates on dmmDeployedOnBench
    const shellSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/WorkbenchShell.tsx'),
      'utf-8',
    )
    expect(shellSrc).toContain('if (!dmmDeployedOnBench)')
    expect(shellSrc).toContain('if (!fuseToastLatchedRef.current && dmmDeployedOnBench)')
  })

  it('P1-2: consecutive catalog placements of the same device type allocate unique km1 -> km2 -> km3 IDs', () => {
    const contactorItem = MOUNTABLE_CABINET_CATALOG.find((c) => c.catalogId === 'contactor-ac')!
    expect(contactorItem).toBeDefined()
    const first = buildMountedComponentForCatalogPlacement({
      item: contactorItem,
      existing: [],
      position: [-0.2, 1.38, -1.96],
    })
    const second = buildMountedComponentForCatalogPlacement({
      item: contactorItem,
      existing: [first.mounted],
      position: [-0.08, 1.38, -1.96],
    })
    const third = buildMountedComponentForCatalogPlacement({
      item: contactorItem,
      existing: [first.mounted, second.mounted],
      position: [0.04, 1.38, -1.96],
    })
    expect([first.mounted.id, second.mounted.id, third.mounted.id]).toEqual(['km1', 'km2', 'km3'])
    expect([first.mounted.designator, second.mounted.designator, third.mounted.designator]).toEqual([
      'KM1',
      'KM2',
      'KM3',
    ])
  })

  it('P1-3: VFD frequency tuning without run=true never starts a stopped motor in PU mode (P79=1)', () => {
    const engine = new CircuitSimulationEngine({
      devices: [
        { id: 'src', designator: 'PWR', kind: 'THREE_PHASE_SOURCE' },
        { id: 'vfd1', designator: 'VFD1', kind: 'VFD', vfdParams: { P79: 1, P7: 0.5, P8: 0.5 } },
        { id: 'm1', designator: 'M1', kind: 'MOTOR_3P', motorBridge: 'Y' },
      ],
      wires: [
        { id: 'w1', fromComponentId: 'src', fromTerminalId: 'L1', toComponentId: 'vfd1', toTerminalId: 'R', color: 'L1_YELLOW', crossSectionMm2: 2.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'w2', fromComponentId: 'src', fromTerminalId: 'L2', toComponentId: 'vfd1', toTerminalId: 'S', color: 'L2_GREEN', crossSectionMm2: 2.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'w3', fromComponentId: 'src', fromTerminalId: 'L3', toComponentId: 'vfd1', toTerminalId: 'T', color: 'L3_RED', crossSectionMm2: 2.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'w4', fromComponentId: 'vfd1', fromTerminalId: 'U', toComponentId: 'm1', toTerminalId: 'U1', color: 'L1_YELLOW', crossSectionMm2: 2.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'w5', fromComponentId: 'vfd1', fromTerminalId: 'V', toComponentId: 'm1', toTerminalId: 'V1', color: 'L2_GREEN', crossSectionMm2: 2.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'w6', fromComponentId: 'vfd1', fromTerminalId: 'W', toComponentId: 'm1', toTerminalId: 'W1', color: 'L3_RED', crossSectionMm2: 2.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      ],
      faults: [],
    })
    // Adjust PU frequency only while stopped
    engine.setVfdPuCommand('vfd1', { freqHz: 35 })
    let snap = engine.step(0.01)
    for (let i = 0; i < 40; i++) snap = engine.step(0.01)
    const stoppedVfd = snap.vfds.get('vfd1')!
    expect(stoppedVfd.powered).toBe(true)
    expect(stoppedVfd.puRun).toBe(false)
    expect(stoppedVfd.puFreqHz).toBe(35)
    expect(stoppedVfd.outputFreqHz).toBe(0)
    expect(snap.motors.get('m1')!.rpm).toBe(0)

    // Explicit run=true then accelerates toward preset 35Hz
    engine.setVfdPuCommand('vfd1', { run: true })
    for (let i = 0; i < 80; i++) snap = engine.step(0.01)
    expect(snap.vfds.get('vfd1')!.outputFreqHz).toBeGreaterThan(20)
    expect(snap.motors.get('m1')!.rpm).toBeGreaterThan(400)
  })

  it('P1-4: ALL 20 automation scenes (A-01..A-20) expose valid 3D direct-click control bindings including A-01 & A-09/A-10', () => {
    expect(BENCHMARK_AUTOMATION_SCENE_IDS.length).toBe(20)
    for (const sceneId of BENCHMARK_AUTOMATION_SCENE_IDS) {
      const def = getBenchmarkSceneDefinition(sceneId)
      const bindings = AUTOMATION_SCENE_FIELD_CONTROLS[sceneId]
      expect(bindings, `Missing 3D field control bindings for ${sceneId}`).toBeDefined()
      expect(bindings!.length).toBeGreaterThanOrEqual(2)
      const validControlIds = new Set(def.operatorControls.map((c) => c.id))
      for (const b of bindings!) {
        expect(validControlIds.has(b.controlId), `Invalid controlId ${b.controlId} in ${sceneId}`).toBe(
          true,
        )
      }
    }
    // Verify A-01 start/stop/reset & A-09/A-10 mounted SB0 estop direct-click mapping
    expect(AUTOMATION_SCENE_FIELD_CONTROLS['A-01']?.map((c) => c.controlId)).toEqual([
      'btn_start',
      'btn_stop',
      'btn_reset',
    ])
    for (const sid of ['A-09', 'A-10'] as const) {
      const proj = buildProjectFromAutomationScene(sid)
      const sb0 = proj.components.find((c) => c.id === 'sb0')
      expect(sb0?.parameters?.automationControlId).toBe('btn_estop')
    }
  })

  it('P2-2/P2-3: bench meter collision clamping, dial drag angle mapping, and real store->save->loadProject round-trip', () => {
    // 1. Bench collision pushes meter out of motor footprint cleanly within desk bounds
    const resolved = resolveBenchMeterCollisionPosition(
      'dmm',
      [0.02, -1.78],
      [{ x: 0, z: -1.78, radius: 0.19 }],
    )
    expect(Math.hypot(resolved[0] - 0, resolved[2] - -1.78)).toBeGreaterThanOrEqual(0.28)
    expect(resolved[0]).toBeGreaterThanOrEqual(-0.66)
    expect(resolved[0]).toBeLessThanOrEqual(0.66)

    // 2. Dial drag angle maps smoothly across all 5 detents
    expect(dmmDialModeFromAngle(1.1)).toBe('OFF')
    expect(dmmDialModeFromAngle(0.5)).toBe('VAC')
    expect(dmmDialModeFromAngle(0.0)).toBe('VDC')
    expect(dmmDialModeFromAngle(-0.55)).toBe('OHM')
    expect(dmmDialModeFromAngle(-1.1)).toBe('CONT')

    // 3. Real store actions -> activeProject.benchMeters -> schema parse -> loadProject round-trip
    const base = buildProjectFromStandardLab('E-01', { includeReferenceWires: false }).project
    useWorkbenchStore.getState().loadProject(base, null)
    useWorkbenchStore.getState().setMeterRange('OHM')
    useWorkbenchStore.getState().setDmmJacks({ redJack: 'A10', blackJack: 'UNPLUGGED' })
    useWorkbenchStore.getState().setBenchMeterPosition('dmm', [0.42, 0.851, -1.64])
    useWorkbenchStore.getState().activateBenchMeter('clamp')

    const st = useWorkbenchStore.getState()
    const savedPayload = {
      ...st.activeProject,
      benchMeters: serializeBenchMetersToProject(st.benchMeters, st.meterRange),
    }
    const parsed = PlcProjectSchema.parse(savedPayload)
    expect(parsed.benchMeters?.dmm?.range).toBe('OHM')
    expect(parsed.benchMeters?.dmm?.redJack).toBe('A10')
    expect(parsed.benchMeters?.dmm?.blackJack).toBe('UNPLUGGED')
    expect(parsed.benchMeters?.clamp?.deployed).toBe(true)

    // Reload fresh project, then load saved project and verify full hydration
    useWorkbenchStore.getState().loadProject(base, null)
    expect(useWorkbenchStore.getState().meterRange).toBe('VAC')
    useWorkbenchStore.getState().loadProject(parsed, null)
    const reloaded = useWorkbenchStore.getState()
    expect(reloaded.meterRange).toBe('OHM')
    expect(reloaded.benchMeters.dmm.redJack).toBe('A10')
    expect(reloaded.benchMeters.dmm.blackJack).toBe('UNPLUGGED')
    expect(reloaded.benchMeters.dmm.position).toEqual([0.42, 0.851, -1.64])
    expect(reloaded.benchMeters.clamp.deployed).toBe(true)
  })

  it('P2-6: 3D neon voltage test pen uses validated CC0 .glb asset registered in asset-manifest & THIRD_PARTY_NOTICES', () => {
    expect(VOLTAGE_PEN_GLB_URL).toBe('/assets/cabinet/tool-voltage-pen.glb')
    const repoRoot = path.resolve(__dirname, '../../..')
    expect(fs.existsSync(path.join(repoRoot, 'assets/cabinet/tool-voltage-pen.glb'))).toBe(true)
    const manifest = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'assets-pipeline/asset-manifest.json'), 'utf-8'),
    ) as { assets: Array<{ outputPath: string; license: string }> }
    const entry = manifest.assets.find((a) => a.outputPath === 'assets/cabinet/tool-voltage-pen.glb')
    expect(entry).toBeDefined()
    expect(entry?.license).toBe('CC0-1.0')
    const notices = fs.readFileSync(path.join(repoRoot, 'THIRD_PARTY_NOTICES.md'), 'utf-8')
    expect(notices).toContain('assets/cabinet/tool-voltage-pen.glb')
  })

  it('R9 follow-up P1-A: E-04 equivalent wiring binds SB12:3<->SB22:3 strictly to an on-path cut wire, never off-path SB21:2<->SB22:3', () => {
    const e04 = buildStandardElectricalLabNetlist('E-04')
    const templateEdges = e04.wires.map((w) => ({
      refWireId: w.id,
      fromKey: `${w.fromComponentId}:${w.fromTerminalId}`,
      toKey: `${w.toComponentId}:${w.toTerminalId}`,
    }))

    // Replace c4 (sb21:2<->sb12:3) & c5 (sb12:3<->sb22:3) with legal equivalent chain:
    //   sb21:2 —(w_eq_branch)— sb22:3 —(w_e04_c6)— km1:13 —(w_eq_path)— sb12:3
    // Note w_eq_branch (sb21:2<->sb22:3) is OFF the connecting path between sb12:3 and sb22:3!
    const userWires: WireInstance[] = e04.wires
      .filter((w) => w.id !== 'w_e04_c4' && w.id !== 'w_e04_c5')
      .map((w) => ({
        id: w.id,
        fromComponentId: w.fromComponentId,
        fromTerminalId: w.fromTerminalId,
        toComponentId: w.toComponentId,
        toTerminalId: w.toTerminalId,
        color: w.color,
        crossSectionMm2: w.crossSectionMm2,
        ferrule: 'PIN',
        screwTightened: true,
        fromScrewTightened: true,
        toScrewTightened: true,
        waypoints: [],
      }))
    userWires.push(
      {
        id: 'w_eq_branch',
        fromComponentId: 'sb21',
        fromTerminalId: '2',
        toComponentId: 'sb22',
        toTerminalId: '3',
        color: 'CTRL_RED',
        crossSectionMm2: 1.0,
        ferrule: 'PIN',
        screwTightened: true,
        fromScrewTightened: true,
        toScrewTightened: true,
        waypoints: [],
      },
      {
        id: 'w_eq_path',
        fromComponentId: 'sb12',
        fromTerminalId: '3',
        toComponentId: 'km1',
        toTerminalId: '13',
        color: 'CTRL_RED',
        crossSectionMm2: 1.0,
        ferrule: 'PIN',
        screwTightened: true,
        fromScrewTightened: true,
        toScrewTightened: true,
        waypoints: [],
      },
    )

    const evalBefore = evaluateElectricalTopologyEquivalence(e04.wires, userWires)
    expect(evalBefore.isEquivalent).toBe(true)

    const { resolvedTemplateWireMap } = resolveSchematicTemplateWireBindings(
      templateEdges,
      userWires,
      evalBefore,
    )
    const boundForSb12Sb22 = resolvedTemplateWireMap.get('w_e04_c5')
    expect(boundForSb12Sb22).toBeDefined()
    expect(boundForSb12Sb22?.id).toBe('w_eq_path')
    expect(boundForSb12Sb22?.id).not.toBe('w_eq_branch')

    // Removing the wire bound to SB12:3<->SB22:3 MUST disconnect sb12:3 from sb22:3
    // while keeping the unrelated sb21:2<->sb22:3 branch intact!
    const afterRemoval = userWires.filter((w) => w.id !== boundForSb12Sb22!.id)
    const evalAfter = evaluateElectricalTopologyEquivalence(e04.wires, afterRemoval)
    expect(evalAfter.areTerminalsConnected('sb12:3', 'sb22:3')).toBe(false)
    expect(evalAfter.areTerminalsConnected('sb21:2', 'sb22:3')).toBe(true)
  })

  it('R9 follow-up P1-B: legacy A-09/A-10 drafts missing SB0 reconcile cleanly and A-02/A-12/A-13 3D sensors bind real scene ports', () => {
    for (const sceneId of ['A-09', 'A-10'] as const) {
      const fresh = buildProjectFromAutomationScene(sceneId)
      // Simulate legacy draft saved before SB0 & automationPortId metadata existed
      const legacyComponents = fresh.components
        .filter((c) => c.id !== 'sb0')
        .map((c) => ({
          ...c,
          parameters: { engineKind: c.parameters?.engineKind },
        }))
      const { components: reconciled, changed } = reconcileAutomationSceneComponents(
        sceneId,
        legacyComponents,
      )
      expect(changed).toBe(true)
      const sb0 = reconciled.find((c) => c.id === 'sb0')
      expect(sb0?.parameters?.automationControlId).toBe('btn_estop')
      expect(reconciled.find((c) => c.id === 'vfd1')?.parameters?.automationPortId).toBe('vfd_fault_in')
      expect(reconciled.find((c) => c.id === 'hl1')?.parameters?.automationPortId).toBe('lamp_run')

      // Loading legacy draft via store immediately restores SB0
      useWorkbenchStore.getState().loadProject({ ...fresh, components: legacyComponents }, null)
      const loadedSb0 = useWorkbenchStore
        .getState()
        .activeProject.components.find((c) => c.id === 'sb0')
      expect(loadedSb0?.parameters?.automationControlId).toBe('btn_estop')
    }

    // Verify A-02 scanner, A-12 fountain/pump, and A-13 scanner bind exact verified port IDs
    const repoRoot = path.resolve(__dirname, '../../..')
    const stageSrc = fs.readFileSync(
      path.join(repoRoot, 'packages/scene-3d/src/viewport/automation-stage.ts'),
      'utf-8',
    )
    expect(stageSrc).toContain("portId: 'sq_exit_done', partId: 'optical_scanner'")
    expect(stageSrc).toContain("portId: 'sq_scan_gate', partId: 'mail_scanner'")
    expect(stageSrc).toContain("portId: 'km_pump_main',")
    expect(stageSrc).not.toContain("automationPortId = 'km_pump'")

    for (const sceneId of BENCHMARK_AUTOMATION_SCENE_IDS) {
      const def = getBenchmarkSceneDefinition(sceneId)
      const validPorts = new Set(def?.ports.map((p) => p.portId) ?? [])
      const validCtrls = new Set(def?.operatorControls.map((c) => c.id) ?? [])
      for (const ctrl of AUTOMATION_SCENE_FIELD_CONTROLS[sceneId] ?? []) {
        expect(
          validCtrls.has(ctrl.controlId) || validPorts.has(ctrl.controlId),
          `${sceneId} field control ${ctrl.controlId} must exist in scene definition`,
        ).toBe(true)
      }
    }
  })

  it('R9 follow-up P2-C: DndContext binds onDragCancel to clear placement ghost on Escape', () => {
    const shellSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/WorkbenchShell.tsx'),
      'utf-8',
    )
    expect(shellSrc).toContain('onDragCancel={handleDndDragCancel}')
  })
})
