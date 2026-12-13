import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CURRENT_PLCPROJ_SCHEMA_VERSION,
  generateDefaultIoTemplate,
  migratePlcProject,
  type PlcProject,
} from '@plc-sim/core'
import {
  addRung,
  declareInstance,
  insertItem,
  newItem,
  readLadder,
  updateLeaf,
  writeLadder,
} from '@plc-sim/plc-runtime'
import {
  BENCHMARK_AUTOMATION_SCENE_IDS,
  DEMO_LADDER_PROGRAMS,
  deriveGuidedLadderSource,
  extractDeclaredVarTypes,
  getBenchmarkSceneDefinition,
} from '@plc-sim/sim-worker'
import {
  GUIDED_LADDER_TEMPLATES,
  PLC_EDITOR_OPEN_SCENE_IDS,
  PLC_EDITOR_PHASE2_SCENE_IDS,
  PLC_EDITOR_UNAVAILABLE_REASON,
  buildAutonomousStarterSourceFromPorts,
  findGuidedBlankSpec,
  isPlcEditorOpenScene,
} from '@plc-sim/training-packs'
import { loadPlcProjectFile, savePlcProjectFile } from '../electron/project-storage'
import {
  buildLadderVariableTable,
  closeParallelBranchOnSelection,
  declareLocalVariableWithComment,
  evaluateLadderPowerFlow,
  openParallelBranchOnSelection,
  parseDeclaredVariables,
  splitRungComment,
  validateBrandAddressInput,
} from './components/workbench/ladder/ladder-model'
import {
  getLadderHistoryCounts,
  pushLadderHistorySource,
  redoLadderHistory,
  resetLadderHistory,
  undoLadderHistory,
} from './store/ladder-history'
import { createSimTelemetryStore } from './store/sim-telemetry-store'
import {
  getTopologyHistoryCounts,
  resetTopologyHistory,
} from './store/topology-history'
import { resolveInitialBootParams, useWorkbenchStore } from './store/workbench-store'
import { SimWorkerClient } from './worker/sim-client'
import { restoreGuidedSource } from './labs/guided-migration'
import { buildProjectFromStandardLab, migrateElectricalRails } from './labs/lab-layouts'

const activeClients: SimWorkerClient[] = []
function createHeadlessClient(): SimWorkerClient {
  const c = new SimWorkerClient({ workerFactory: undefined })
  activeClients.push(c)
  return c
}

afterEach(() => {
  while (activeClients.length > 0) {
    activeClients.pop()?.dispose()
  }
})

describe('P7a Built-in Visual Ladder Editor Acceptance Suite (AC-3..AC-9)', () => {
  it.each(['A-03', 'A-13'] as const)('moves the unanswered serial coil into the editable branch of %s', (sceneId) => {
    const legacy = DEMO_LADDER_PROGRAMS[sceneId]
      .replace('[(ew_green), (ew_ped_green)]', '(?) (ew_ped_green)')
      .replace('|sq_belt_end| MOVE(IN := 0, OUT => active_code)', '|btn_stop| MOVE(IN := 0, OUT => active_code)')
      .replace('[(km_main_belt), (lamp_sorting)]', '(?) (lamp_sorting)')
    const restored = restoreGuidedSource(sceneId, legacy)
    const blank = GUIDED_LADDER_TEMPLATES[sceneId].find((spec) => spec.id === (sceneId === 'A-03' ? 'a03-ew-green' : 'a13-belt'))!
    expect(restored.backup).toBeUndefined()
    expect(restored.source).toBe(deriveGuidedLadderSource(DEMO_LADDER_PROGRAMS[sceneId], [blank]))
  })

  it('restores legacy A-20 PV by id and never substitutes a demo answer for an old blank', () => {
    const legacy = DEMO_LADDER_PROGRAMS['A-20'].split('\nLADDER')[0]!.replace('step_feed_box    : BOOL;', 'step : INT; next_step : INT;') + `
LADDER
  [|btn_start|, |running|] |/btn_stop| |/btn_reset| (running);
  |btn_reset| MOVE(IN := 0, OUT => step);
  [|/running|, NE(IN1 := step, IN2 := 1, OUT)] (cnt_reset);
  |running| EQ(IN1 := step, IN2 := 1, OUT) |sq_product_drop| c_items(CU, R := cnt_reset, PV := 5);
  MOVE(IN := step, OUT => next_step);
  |running| EQ(IN1 := step, IN2 := 0, OUT) |sq_box_ready| MOVE(IN := 1, OUT => next_step);
  |running| EQ(IN1 := step, IN2 := 1, OUT) |c_items.Q| MOVE(IN := 2, OUT => next_step);
  |running| EQ(IN1 := step, IN2 := 2, OUT) |sq_box_exit| MOVE(IN := 0, OUT => next_step);
  MOVE(IN := next_step, OUT => step);
  |running| [EQ(IN1 := step, IN2 := 0, OUT), EQ(IN1 := step, IN2 := 2, OUT)] (km_box_belt);
  |running| EQ(IN1 := step, IN2 := 1, OUT) (?);
  |running| [EQ(IN1 := step, IN2 := 0, OUT), EQ(IN1 := step, IN2 := 1, OUT)] (yv_box_stopper);
  |running| EQ(IN1 := step, IN2 := 2, OUT) (lamp_box_full);
  |running| (lamp_run);
END_LADDER
END_PROGRAM`
    const result = restoreGuidedSource('A-20', legacy)
    expect(result.source).toContain('PV := 5')
    expect(result.source).toContain('|step_fill_count| (?)')
    expect(result.source.match(/\?/g)).toHaveLength(1)
    expect(restoreGuidedSource('A-20', result.source).source).toBe(result.source)
    const altered = legacy.replace('(lamp_run)', '(km_box_belt)')
    expect(restoreGuidedSource('A-20', altered).backup).toBe(altered)
    expect(restoreGuidedSource('A-20', 'unreadable').backup).toBe('unreadable')
    const unknown = result.source.replace('(lamp_run)', '(?)')
    expect(restoreGuidedSource('A-20', unknown).backup).toBe(unknown)
    expect(restoreGuidedSource('A-20', result.source, 99).backup).toBe(result.source)
  })

  it('snaps legacy E-04 rail heights only once and keeps custom positions, motors and wires', () => {
    const { project } = buildProjectFromStandardLab('E-04', { includeReferenceWires: true })
    const components = project.components.map((component) => {
      const [horizontal, height, depth] = component.position
      if (height !== 1.53 && height !== 1.29) return component
      return { ...component, position: [horizontal + 0.005, height === 1.53 ? 1.58 : 1.24, depth] as [number, number, number] }
    })
    const migrated = migrateElectricalRails({ ...project, components })
    expect(migrated.components.map((item) => item.position[1])).toEqual(project.components.map((item) => item.position[1]))
    expect(migrated.components.map((item) => item.position[0])).toEqual(components.map((item) => item.position[0]))
    expect(migrated.wires).toBe(project.wires)
    expect(migrateElectricalRails(migrated)).toBe(migrated)
    const wide = { ...project, components: components.map((component) => component.id === 'src'
      ? { ...component, position: [-0.52, 1.58, -2.04] as [number, number, number] }
      : component) }
    expect(migrateElectricalRails(wide)).toBe(wide)
  })

  it('ignores IEC keywords and pseudo declarations inside remarks, and reserves the whole DINT', () => {
    const source = `PROGRAM Main\nVAR\n  flag : BOOL; (* 标志位说明 END_VAR 后继续 *)\n  (* VAR\n bogus : INT;\n END_VAR *)\n  total : DINT; // END_VAR\n  target : INT;\nEND_VAR\nLADDER\nEND_LADDER\nEND_PROGRAM`
    expect(parseDeclaredVariables(source).map((entry) => entry.name)).toEqual(['flag', 'total', 'target'])
    for (const brand of ['SIEMENS', 'MITSUBISHI'] as const) {
      const rows = buildLadderVariableTable({ source, brand, targetProfile: 'SIMULATOR', ports: [], ioMappings: [],
        hmiBindings: [{ name: '占位', regIndex: 1, siemensAddress: 'MW22', mitsubishiAddress: 'D1', direction: 'HMI_TO_PLC' }],
      })
      expect(rows.map((row) => row.address)).toEqual(brand === 'SIEMENS' ? ['M10.0', 'MD24', 'MW28'] : ['M100', 'D2', 'D4'])
    }
  })

  it('AC-3: variable table aligns 1:1 with Siemens/Mitsubishi templates, tracks I/O rebinding as "已改绑", validates Mitsubishi octal, and allocates local addresses', () => {
    const a04 = getBenchmarkSceneDefinition('A-04')!
    const siemensTpl = generateDefaultIoTemplate(
      'SIEMENS',
      'SIMULATOR',
      a04.ports.map((p) => ({ portId: p.portId, kind: p.direction, upiChannel: p.upiChannel })),
    )
    const siemensMappings = siemensTpl.map((t) => ({
      portId: t.portId,
      plcAddress: t.plcAddress,
    }))

    const rowsDefault = buildLadderVariableTable({
      ports: a04.ports,
      ioMappings: siemensMappings,
      brand: 'SIEMENS',
      targetProfile: 'SIMULATOR',
      source: DEMO_LADDER_PROGRAMS['A-04'],
    })

    // Address, symbol, type, direction match factory template 1:1 with zero false rebound flags
    for (const tplRow of siemensTpl) {
      const found = rowsDefault.find((r) => r.symbol === tplRow.portId)
      expect(found, `missing row ${tplRow.portId}`).toBeTruthy()
      expect(found!.address).toBe(tplRow.plcAddress)
      expect(found!.rebound).toBe(false)
      expect(found!.direction).toBe(
        tplRow.kind === 'DI' || tplRow.kind === 'AI' ? 'INPUT' : 'OUTPUT',
      )
    }

    // Local variable gets Siemens M10.0 allocation + parsed IEC trailing Chinese comment
    const localAutoMode = rowsDefault.find((r) => r.symbol === 'auto_mode')
    expect(localAutoMode?.address).toBe('M10.0')
    expect(localAutoMode?.deviceLabel).toBe('自动水位控制运行自锁标志')
    expect(localAutoMode?.deviceLabel).not.toBe('软 PLC 内部分配')

    // Rebind sensor_s1_tower_high <-> sensor_s2_tower_low in I/O mapping -> device label syncs & marks rebound
    const s1Addr = siemensMappings.find((m) => m.portId === 'sensor_s1_tower_high')!.plcAddress
    const s2Addr = siemensMappings.find((m) => m.portId === 'sensor_s2_tower_low')!.plcAddress
    const reboundMappings = siemensMappings.map((m) =>
      m.portId === 'sensor_s1_tower_high'
        ? { ...m, plcAddress: s2Addr }
        : m.portId === 'sensor_s2_tower_low'
          ? { ...m, plcAddress: s1Addr }
          : m,
    )
    const rowsRebound = buildLadderVariableTable({
      ports: a04.ports,
      ioMappings: reboundMappings,
      brand: 'SIEMENS',
      targetProfile: 'SIMULATOR',
      source: DEMO_LADDER_PROGRAMS['A-04'],
    })
    const s1Slot = rowsRebound.find((r) => r.address === s1Addr)!
    expect(s1Slot.rebound).toBe(true)
    expect(s1Slot.deviceLabel).toBe(
      a04.ports.find((p) => p.portId === 'sensor_s2_tower_low')!.label,
    )

    // Mitsubishi template + octal guard + M100+ local allocation
    const mitsuTpl = generateDefaultIoTemplate(
      'MITSUBISHI',
      'SIMULATOR',
      a04.ports.map((p) => ({ portId: p.portId, kind: p.direction, upiChannel: p.upiChannel })),
    )
    const rowsMitsu = buildLadderVariableTable({
      ports: a04.ports,
      ioMappings: mitsuTpl.map((t) => ({ portId: t.portId, plcAddress: t.plcAddress })),
      brand: 'MITSUBISHI',
      targetProfile: 'SIMULATOR',
      source: DEMO_LADDER_PROGRAMS['A-04'],
    })
    expect(rowsMitsu.find((r) => r.symbol === 'btn_auto_start')?.address).toBe('X000')
    expect(rowsMitsu.find((r) => r.symbol === 'auto_mode')?.address).toBe('M100')
    expect(validateBrandAddressInput('MITSUBISHI', 'X007').ok).toBe(true)
    expect(validateBrandAddressInput('MITSUBISHI', 'X008').ok).toBe(false)
  })

  it('AC-4: 3-step autonomous build in A-01 (I0.0 NO -> Q0.0 coil), compile, download, force I0.0=1 lights seg_a', async () => {
    const client = createHeadlessClient()
    const a01 = getBenchmarkSceneDefinition('A-01')!
    await client.loadAutomationScene({
      sceneId: 'A-01',
      brand: 'SIEMENS',
      targetProfile: 'SIMULATOR',
      wiringMode: 'SOFT_IO_MAPPING',
      autoStartBuiltinDemo: false,
    })

    // Step 1: start from autonomous empty starter and insert NO contact (I0.0 -> btn_start) + normal coil (Q0.0 -> seg_a)
    let src = buildAutonomousStarterSourceFromPorts(a01.ports)
    let rungs = readLadder(src)[0]!.rungs
    expect(rungs).toHaveLength(0)

    let edit = addRung(rungs, -1)
    edit = insertItem(edit.rungs, edit.sel!, newItem({ kind: 'contact', mode: 'open' }))
    edit.rungs = updateLeaf(edit.rungs, edit.sel!, (leaf) => {
      if (leaf.type === 'contact') leaf.operand = 'btn_start'
    })
    edit = insertItem(edit.rungs, edit.sel!, newItem({ kind: 'coil', mode: 'normal' }))
    edit.rungs = updateLeaf(edit.rungs, edit.sel!, (leaf) => {
      if (leaf.type === 'coil') leaf.operand = 'seg_a'
    })
    src = writeLadder(src, 0, edit.rungs)

    // Step 2: compile off-thread via SimWorker RPC
    const compileRes = await client.compileLadderSource(src)
    expect(compileRes.ok, JSON.stringify(compileRes.diagnostics)).toBe(true)
    expect(compileRes.rungCount).toBe(1)

    // Step 3: download & run, then force I0.0=1 (btn_start) and verify Q0.0 (seg_a) illuminates
    const dl = await client.downloadLadderProgram(src, true)
    expect(dl.ok).toBe(true)

    await client.setPortForceDigital('btn_start', true, true)
    // Wait two simulation ticks so scan output propagates into scene emitter
    await client.setBuiltinPlcRunning(true)
    const snapOn = client.getLatestSnapshot()!
    expect(snapOn.automation?.doPortValues.seg_a).toBe(true)
    expect(snapOn.automation?.sceneSnapshot.emitters[0]?.channels.a).toBe(true)

    // Force I0.0=0 -> seg_a turns OFF
    await client.setPortForceDigital('btn_start', true, false)
    await client.setBuiltinPlcRunning(true)
    const snapOff = client.getLatestSnapshot()!
    expect(snapOff.automation?.doPortValues.seg_a).toBe(false)
  })

  it('publishes HMI values and the process label together without throttling discrete changes', async () => {
    const client = createHeadlessClient()
    await client.loadAutomationScene({
      sceneId: 'A-14', brand: 'SIEMENS', targetProfile: 'SIMULATOR', wiringMode: 'SOFT_IO_MAPPING', autoStartBuiltinDemo: true,
    })
    const telemetry = createSimTelemetryStore({ minIntervalMs: 100 })
    const initial = client.getLatestSnapshot()!
    const auto = initial.automation!
    const update = (temperature: number, cooling: boolean) => ({
      ...initial,
      automation: {
        ...auto,
        doPortValues: { ...auto.doPortValues, yv_cooling: cooling },
        builtinWatch: { ...auto.builtinWatch, temp10: temperature * 10 },
        sceneSnapshot: {
          ...auto.sceneSnapshot,
          metrics: { ...auto.sceneSnapshot.metrics, phaseLabel: `PID 升温保温 (${temperature}℃)` },
        },
      },
    })
    const first = update(71, false)
    const next = update(74, false)
    const cooling = update(75, true)
    telemetry.getState().ingestSnapshot(first, 0)
    telemetry.getState().ingestSnapshot(update(72, false), 30)
    expect(telemetry.getState().uiSnapshot).toBe(first)
    telemetry.getState().ingestSnapshot(next, 100)
    expect(telemetry.getState().uiSnapshot).toBe(next)
    telemetry.getState().ingestSnapshot(cooling, 110)
    expect(telemetry.getState().uiSnapshot).toBe(cooling)
    telemetry.getState().reset()
  })

  it('AC-5: A-04 RUN online power-flow reflects UPI state within <= 100ms with ZERO React root re-renders', async () => {
    const client = createHeadlessClient()
    await client.loadAutomationScene({
      sceneId: 'A-04',
      brand: 'SIEMENS',
      targetProfile: 'SIMULATOR',
      wiringMode: 'SOFT_IO_MAPPING',
      autoStartBuiltinDemo: true,
    })

    const telemetry = createSimTelemetryStore({ minIntervalMs: 100 })
    const initialSnap = client.getLatestSnapshot()!
    telemetry.getState().ingestSnapshot(initialSnap, 0)

    // Simulate WorkbenchShell's discrete subscriptions (root MUST NOT re-render on steady-state live watch ticks)
    let rootRenders = 0
    const unsubRoot = telemetry.subscribe((state, prev) => {
      if (
        state.hasTopology !== prev.hasTopology ||
        state.builtinPlcRunning !== prev.builtinPlcRunning ||
        state.plcBridgeSummary !== prev.plcBridgeSummary
      ) {
        rootRenders += 1
      }
    })

    const t0 = performance.now()
    const rungs = readLadder(DEMO_LADDER_PROGRAMS['A-04'])[0]!.rungs
    const varTypes = extractDeclaredVarTypes(DEMO_LADDER_PROGRAMS['A-04'])

    // Ingest 20 high-frequency frames with changing live watch telemetry
    for (let i = 1; i <= 20; i++) {
      const cloned = {
        ...initialSnap,
        tick: initialSnap.tick + i,
        simTimeSeconds: initialSnap.simTimeSeconds + i * 0.03,
        automation: initialSnap.automation
          ? {
              ...initialSnap.automation,
              builtinWatch: {
                ...initialSnap.automation.builtinWatch,
                'Main.auto_mode': true,
                'Main.pump_motor': true,
                'Main.sensor_s4_pool_low': true,
                'Main.sensor_s2_tower_low': false,
                'Main.sensor_s1_tower_high': false,
              },
            }
          : null,
      }
      telemetry.getState().ingestSnapshot(cloned, i * 30)
    }

    const rawLatest = telemetry.getState().getLatestRawSnapshot()!
    const flow = evaluateLadderPowerFlow({
      rungs,
      watch: rawLatest.automation?.builtinWatch,
      running: Boolean(rawLatest.automation?.builtinPlcRunning),
      varTypes,
    })
    const latencyMs = performance.now() - t0
    unsubRoot()

    expect(latencyMs).toBeLessThanOrEqual(100)
    expect(rootRenders).toBe(0)
    expect(flow.running).toBe(true)
    // Rung 2 trail [4] is `(pump_motor)` coil — must be energized in online power-flow
    expect(flow.byElementKey.get('2:4')?.energized).toBe(true)
  })

  it('AC-6: A-06 guided lock protects non-blank elements and SimWorker self-check passes when blanks completed, fails otherwise without leaking answer', async () => {
    const client = createHeadlessClient()
    const demo = DEMO_LADDER_PROGRAMS['A-06']
    const blanks = GUIDED_LADDER_TEMPLATES['A-06']

    // Locked element check: rung 0 trail [1] is `|/btn_stop|` (locked), trail [0,1,0] is blank
    expect(findGuidedBlankSpec('A-06', 0, [1])).toBeNull()
    expect(findGuidedBlankSpec('A-06', 0, [0, 1, 0])?.id).toBe('a06-latch')

    const guidedSource = deriveGuidedLadderSource(demo, blanks)
    const blankCheck = await client.runLadderSelfCheck({
      sceneId: 'A-06',
      source: guidedSource,
      brand: 'SIEMENS',
    })
    expect(blankCheck.passed).toBe(false)
    expect(blankCheck.summary).not.toContain('start_req')
    expect(blankCheck.summary).not.toContain('motor_m4')

    // Fill all 4 blanks cleanly via ladder AST update
    let rungs = readLadder(guidedSource)[0]!.rungs
    rungs = updateLeaf(rungs, { rung: 0, trail: [0, 1, 0] }, (l) => {
      if (l.type === 'contact') l.operand = 'start_req'
    })
    rungs = updateLeaf(rungs, { rung: 2, trail: [2] }, (l) => {
      if (l.type === 'box') {
        const pt = l.pins.find((p) => p.name === 'PT')
        if (pt) pt.value = 'T#200ms'
      }
    })
    rungs = updateLeaf(rungs, { rung: 10, trail: [2] }, (l) => {
      if (l.type === 'coil') l.operand = 'feeder_run'
    })
    rungs = updateLeaf(rungs, { rung: 14, trail: [1] }, (l) => {
      if (l.type === 'coil') l.operand = 'motor_m4'
    })
    const completedSource = writeLadder(guidedSource, 0, rungs)

    const passCheck = await client.runLadderSelfCheck({
      sceneId: 'A-06',
      source: completedSource,
      brand: 'SIEMENS',
    })
    expect(passCheck.passed).toBe(true)
    expect(passCheck.status).toBe('passed')
    expect(passCheck.completedCycles).toBeGreaterThanOrEqual(1)
  })

  it('AC-7: switching to SIEMENS_PLCSIM enters external read-only mode while preserving local draft after disconnect', async () => {
    const client = createHeadlessClient()
    await client.loadAutomationScene({
      sceneId: 'A-04',
      brand: 'SIEMENS',
      targetProfile: 'SIMULATOR',
      wiringMode: 'SOFT_IO_MAPPING',
      autoStartBuiltinDemo: false,
    })

    // Save a local autonomous draft on store
    const draftSource = DEMO_LADDER_PROGRAMS['A-04'].replace('自动水位模式启停自锁', '学员本地草稿注释')
    useWorkbenchStore.getState().updateActiveProject((prev) => ({
      ...prev,
      sceneId: 'A-04',
      plcPrograms: {
        'A-04': { mode: 'autonomous', source: draftSource, updatedAtIso: '2026-12-08T00:00:00.000Z' },
      },
    }))

    // Connect external SIEMENS_PLCSIM (in-memory mock only!)
    await client.connectExternalPlcMock({ driver: 'SIEMENS_PLCSIM', cpuRunning: true })
    expect(client.getLatestSnapshot()?.plcBridge.driver).toBe('SIEMENS_PLCSIM')

    // Verify LadderEditorView implements exact external read-only banner copy & switch button
    const editorSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/workbench/ladder/LadderEditorView.tsx'),
      'utf-8',
    )
    expect(editorSrc).toContain('程序运行在外部 PLC 中 · 此处为本地草稿（只读）')
    expect(editorSrc).toContain('切换至内置软 PLC')
    expect(editorSrc).toContain('const isReadOnly = externalPlcActive || effectiveMode === \'demo\'')

    // Disconnect back to BUILTIN_IEC -> local draft remains 100% intact
    await client.disconnectExternalPlc(true)
    expect(client.getLatestSnapshot()?.plcBridge.driver).toBe('BUILTIN_IEC')
    expect(useWorkbenchStore.getState().activeProject.plcPrograms?.['A-04']?.source).toBe(draftSource)
  })

  it('AC-8: A-04 autonomous program (parallel branch + comments + local var) survives .plcproj save/reload losslessly, migrates v1, and isolates zundo history', () => {
    const a04 = getBenchmarkSceneDefinition('A-04')!
    let src = buildAutonomousStarterSourceFromPorts(a04.ports)
    src = declareInstance(src, 0, 'my_latch', 'BOOL')

    // Build rung 0 with parallel branch + comment
    let edit = addRung([], -1)
    edit = insertItem(edit.rungs, edit.sel!, newItem({ kind: 'contact', mode: 'open' }))
    edit.rungs = updateLeaf(edit.rungs, edit.sel!, (l) => {
      if (l.type === 'contact') l.operand = 'btn_auto_start'
    })
    edit = openParallelBranchOnSelection(edit.rungs, edit.sel!)
    edit = insertItem(edit.rungs, edit.sel!, newItem({ kind: 'contact', mode: 'open' }))
    edit.rungs = updateLeaf(edit.rungs, edit.sel!, (l) => {
      if (l.type === 'contact') l.operand = 'my_latch'
    })
    // Also verify closeParallelBranch helper works without throwing
    const collapsed = closeParallelBranchOnSelection(edit.rungs, edit.sel!)
    expect(collapsed.rungs).toHaveLength(1)

    edit.rungs[0]!.comment = '水塔自动模式自锁回路'
    edit.rungs[0]!.elements.push({ type: 'coil', mode: 'normal', operand: 'my_latch' })
    const savedSource = writeLadder(src, 0, edit.rungs)

    // Save & reload through real atomic .plcproj storage
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plc-p7a-ac8-'))
    const filePath = path.join(tmpDir, 'a04-ladder.plcproj')
    try {
      const project: PlcProject = {
        schemaVersion: CURRENT_PLCPROJ_SCHEMA_VERSION,
        projectId: 'proj-a04-ac8',
        name: '水塔水位自主梯形图',
        sceneId: 'A-04',
        wiringMode: 'SOFT_IO_MAPPING',
        driver: 'BUILTIN_IEC',
        components: [],
        wires: [],
        ioMappings: [],
        faults: [],
        plcPrograms: {
          'A-04': {
            mode: 'autonomous',
            source: savedSource,
            updatedAtIso: '2026-12-08T02:00:00.000Z',
          },
        },
      }
      savePlcProjectFile(filePath, project)
      const reloaded = loadPlcProjectFile(filePath)
      expect(reloaded.schemaVersion).toBe(2)
      expect(reloaded.plcPrograms?.['A-04']?.mode).toBe('autonomous')
      expect(reloaded.plcPrograms?.['A-04']?.source).toBe(savedSource)

      const reloadedRungs = readLadder(reloaded.plcPrograms!['A-04']!.source)[0]!.rungs
      expect(reloadedRungs).toHaveLength(1)
      expect(reloadedRungs[0]!.comment).toBe('水塔自动模式自锁回路')
      expect(reloadedRungs[0]!.elements[0]!.type).toBe('branch')
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }

    // Legacy v1 .plcproj lossless migration
    const migrated = migratePlcProject({
      schemaVersion: 1,
      projectId: 'legacy-a04',
      name: '旧版工程',
      sceneId: 'A-04',
      wiringMode: 'SOFT_IO_MAPPING',
      driver: 'BUILTIN_IEC',
      components: [],
      wires: [],
      ioMappings: [],
      faults: [],
    })
    expect(migrated.schemaVersion).toBe(2)
    expect(migrated.plcPrograms).toBeUndefined()

    // Isolated zundo history stacks (ladder edits do NOT touch 3D topology undo count)
    resetTopologyHistory('topo-ac8', useWorkbenchStore.getState().activeProject)
    resetLadderHistory('ld-ac8', src)
    pushLadderHistorySource(savedSource)
    expect(getLadderHistoryCounts().undoCount).toBe(1)
    expect(getTopologyHistoryCounts().undoCount).toBe(0)
    expect(undoLadderHistory()).toBe(src)
    expect(redoLadderHistory()).toBe(savedSource)
  })

  it('AC-9: A-09/A-10/A-14/A-15 disable guided/autonomous entry with exact tooltip copy while supporting read-only demo monitoring', () => {
    expect(PLC_EDITOR_OPEN_SCENE_IDS).toHaveLength(16)
    expect(PLC_EDITOR_PHASE2_SCENE_IDS).toEqual(['A-09', 'A-10', 'A-14', 'A-15'])
    expect(PLC_EDITOR_UNAVAILABLE_REASON).toBe(
      '该场景涉及触摸屏变量与模拟量换算，当前支持标准示范与外部 PLC 联调',
    )

    for (const id of PLC_EDITOR_PHASE2_SCENE_IDS) {
      expect(isPlcEditorOpenScene(id)).toBe(false)
      const demo = DEMO_LADDER_PROGRAMS[id]
      const rungs = readLadder(demo)[0]!.rungs
      expect(rungs.length).toBeGreaterThanOrEqual(10)
      const flow = evaluateLadderPowerFlow({
        rungs,
        watch: { 'Main.running': true, 'Main.lamp_run': true },
        running: true,
        varTypes: extractDeclaredVarTypes(demo),
      })
      expect(flow.running).toBe(true)
    }

    // Boot preset `plc_coding` collapses side docks and opens bottom ladder dock cleanly
    const bootCoding = resolveInitialBootParams('?view=workbench&scene=A-04&preset=plc_coding&plcMode=guided')
    expect(bootCoding.layoutPreset).toBe('plc_coding')
    expect(bootCoding.leftDockOpen).toBe(false)
    expect(bootCoding.drawerOpen).toBe(false)
    expect(bootCoding.bottomDockOpen).toBe(true)
    expect(bootCoding.bottomDockTab).toBe('ladder')
    expect(bootCoding.plcProgramMode).toBe('guided')

    // LauncherHall disables guided/autonomous buttons with exact tooltip reason
    const launcherSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/LauncherHall.tsx'),
      'utf-8',
    )
    expect(launcherSrc).toContain('PLC_EDITOR_UNAVAILABLE_REASON')
    expect(launcherSrc).toContain('data-testid="plc-sheet-mode-demo"')
    expect(launcherSrc).toContain('data-testid="plc-sheet-mode-guided"')
    expect(launcherSrc).toContain('data-testid="plc-sheet-mode-autonomous"')
  })

  it('P10c: all 20 demos carry full two-part network comments, 100% local Chinese variable descriptions, zero series double-coils, and real HMI register addresses', () => {
    for (const sceneId of BENCHMARK_AUTOMATION_SCENE_IDS) {
      const def = getBenchmarkSceneDefinition(sceneId)!
      const src = DEMO_LADDER_PROGRAMS[sceneId]
      const routine = readLadder(src)[0]!
      expect(routine.unreadable).toEqual([])

      for (let i = 0; i < routine.rungs.length; i++) {
        const rung = routine.rungs[i]!
        const { title, description } = splitRungComment(rung.comment)
        expect(title.length, `${sceneId} rung ${i + 1} missing title`).toBeGreaterThan(0)
        expect(description.length, `${sceneId} rung ${i + 1} missing description`).toBeGreaterThan(0)
        // Zero horizontal series double-coils
        let seriesCoilCount = 0
        for (const el of rung.elements) {
          if (el.type === 'coil') seriesCoilCount += 1
        }
        expect(seriesCoilCount, `${sceneId} rung ${i + 1} has series double-coil`).toBeLessThanOrEqual(1)
      }

      const hmiSymbolRegs: Record<string, number> = {}
      for (const [sym, entry] of Object.entries(def.demoStInputMap ?? {})) {
        if (entry.kind === 'HMI') hmiSymbolRegs[sym] = entry.regIndex
      }
      for (const [sym, entry] of Object.entries(def.demoStOutputMap ?? {})) {
        if (entry.kind === 'HMI') hmiSymbolRegs[sym] = entry.regIndex
      }

      const rows = buildLadderVariableTable({
        ports: def.ports,
        ioMappings: [],
        brand: 'SIEMENS',
        targetProfile: 'SIMULATOR',
        source: src,
        hmiBindings: def.hmiBindings,
        hmiSymbolRegs,
      })
      for (const row of rows) {
        if (row.direction === 'LOCAL') {
          expect(row.deviceLabel, `${sceneId} local var ${row.symbol} missing Chinese comment`).not.toBe('内部中间变量')
          expect(row.deviceLabel).not.toBe('软 PLC 内部分配')
          expect(/[\u4e00-\u9fa5]/.test(row.deviceLabel), `${sceneId} local var ${row.symbol} not Chinese`).toBe(true)
        }
      }
    }

    // Verify A-09 / A-10 / A-14 / A-15 HMI symbols map to real Siemens MW20+ / Mitsubishi D100+ addresses + Chinese names
    for (const hmiSceneId of ['A-09', 'A-10', 'A-14', 'A-15'] as const) {
      const def = getBenchmarkSceneDefinition(hmiSceneId)!
      const hmiSymbolRegs: Record<string, number> = {}
      for (const [sym, entry] of Object.entries(def.demoStInputMap ?? {})) {
        if (entry.kind === 'HMI') hmiSymbolRegs[sym] = entry.regIndex
      }
      for (const [sym, entry] of Object.entries(def.demoStOutputMap ?? {})) {
        if (entry.kind === 'HMI') hmiSymbolRegs[sym] = entry.regIndex
      }
      const rowsS = buildLadderVariableTable({
        ports: def.ports,
        ioMappings: [],
        brand: 'SIEMENS',
        targetProfile: 'SIMULATOR',
        source: DEMO_LADDER_PROGRAMS[hmiSceneId],
        hmiBindings: def.hmiBindings,
        hmiSymbolRegs,
      })
      const rowsM = buildLadderVariableTable({
        ports: def.ports,
        ioMappings: [],
        brand: 'MITSUBISHI',
        targetProfile: 'SIMULATOR',
        source: DEMO_LADDER_PROGRAMS[hmiSceneId],
        hmiBindings: def.hmiBindings,
        hmiSymbolRegs,
      })
      const hmiRowsS = rowsS.filter((r) => r.isHmiRegister)
      for (const rows of [rowsS, rowsM]) {
        const occupied = new Set<number>()
        for (const row of rows) {
          const match = /^(MW|MD|D)(\d+)$/.exec(row.address)
          if (!match) continue
          const width = (row.dataType === 'DINT' ? 2 : 1) * (match[1] === 'D' ? 1 : 2)
          for (let offset = 0; offset < width; offset++) {
            const slot = Number(match[2]) + offset
            expect(occupied.has(slot), `${hmiSceneId} ${row.symbol} ${row.address}`).toBe(false)
            occupied.add(slot)
          }
        }
      }
      expect(hmiRowsS.length, `${hmiSceneId} Siemens HMI rows`).toBeGreaterThanOrEqual(1)
      expect(hmiRowsS.every((r) => /^MW\d+$/.test(r.address))).toBe(true)
      expect(hmiRowsS.every((r) => /[\u4e00-\u9fa5]/.test(r.deviceLabel))).toBe(true)
      const hmiRowsM = rowsM.filter((r) => r.isHmiRegister)
      expect(hmiRowsM.every((r) => /^D\d+$/.test(r.address))).toBe(true)
    }

    // Verify `declareLocalVariableWithComment` writes IEC trailing comment & `parseDeclaredVariables` reads both `(* *)` and `//`
    const withComment = declareLocalVariableWithComment(
      DEMO_LADDER_PROGRAMS['A-04'],
      0,
      'pump_seal',
      'BOOL',
      '自定义水泵保持位',
    )
    expect(withComment).toContain('pump_seal : BOOL; (* 自定义水泵保持位 *)')
    const parsed = parseDeclaredVariables(`${withComment}\nVAR\n  extra_cnt : INT; // 斜杠备注\nEND_VAR`)
    expect(parsed.find((v) => v.name === 'pump_seal')?.comment).toBe('自定义水泵保持位')
    expect(parsed.find((v) => v.name === 'extra_cnt')?.comment).toBe('斜杠备注')

    // Verify A-20 uses beginner-friendly SET/RESET step bits instead of step/next_step double buffering
    const a20Src = DEMO_LADDER_PROGRAMS['A-20']
    expect(a20Src).toContain('step_feed_box')
    expect(a20Src).toContain('step_fill_count')
    expect(a20Src).toContain('step_release_box')
    expect(a20Src).not.toContain('next_step')
  })
})
