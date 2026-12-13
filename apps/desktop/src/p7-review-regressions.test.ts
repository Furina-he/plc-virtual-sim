import { afterEach, describe, expect, it } from 'vitest'
import {
  resolveSavedLadderSourceForMode,
  upsertScenePlcProgram,
  type MountedComponent,
} from '@plc-sim/core'
import { SoftPlc, readLadder } from '@plc-sim/plc-runtime'
import {
  DEMO_LADDER_PROGRAMS,
  compileAndDiagnoseLadder,
  getBenchmarkSceneDefinition,
  getOfflineTemplateStSource,
  runLadderSelfCheck,
} from '@plc-sim/sim-worker'
import {
  buildPlcOfflineTemplatePackage,
  getGuidedLadderBlanks,
  isInternalLadderDialect,
} from '@plc-sim/training-packs'
import { buildInitialSourceForMode } from './components/workbench/ladder/LadderEditorView'
import {
  evaluateLadderPowerFlow,
  isLadderSourceSyncedWithRunning,
} from './components/workbench/ladder/ladder-model'
import {
  publishLadderDownloadAck,
  requestPopoutDownloadAndRun,
} from './components/workbench/ladder/ladder-popout-bridge'
import {
  advanceIoWizardOnAddressBind,
  advanceIoWizardOnForceVerify,
  advanceIoWizardOnPortSelect,
  createInitialIoWizardState,
  markIoWizardPending3dVerify,
} from './components/workbench/IoMappingModal'
import {
  appendMeasurementLog,
  setMeasurementEntryVerdict,
} from './guidance/measurement-log'
import {
  clearAllLadderSessionDrafts,
  clearLadderSessionDraft,
  ensureLadderHistorySession,
  getLadderHistoryCounts,
  getLadderSessionDraft,
  pushLadderHistorySource,
  resetLadderHistory,
  setLadderSessionDraft,
} from './store/ladder-history'
import { buildProjectFromAutomationScene } from './labs/lab-layouts'
import { useWorkbenchStore } from './store/workbench-store'

afterEach(() => {
  clearAllLadderSessionDrafts()
})

describe('P7 Review Regressions (P7a / P7b)', () => {
  it('keeps the saved program on blank entry and clears only the requested mode from cached snapshots', async () => {
    const store = useWorkbenchStore.getState()
    const project = buildProjectFromAutomationScene('A-13')
    const sceneId = project.sceneId
    const updatedAtIso = '2026-12-09T10:00:00.000Z'
    const guided = upsertScenePlcProgram(undefined, sceneId, 'guided', 'guided source', updatedAtIso)
    const both = upsertScenePlcProgram(guided, sceneId, 'autonomous', 'independent source', updatedAtIso)
    const session = {
      sceneId, title: project.name, wiringMode: project.wiringMode, wireCount: 0,
      completedSteps: 2, totalSteps: 4, updatedAtIso,
    }
    try {
      for (const mode of ['guided', 'autonomous'] as const) {
        expect(await store.saveRecentSession({
          ...session, entryMode: mode, plcProgramMode: mode, projectSnapshot: { ...project, plcPrograms: both },
        })).toBe(true)
      }
      expect(await store.saveRecentSession({
        ...session, entryMode: 'guided', plcProgramMode: 'guided', completedSteps: 0, projectSnapshot: project,
      })).toBe(false)
      expect(useWorkbenchStore.getState().recentSession?.plcProgramMode).toBe('autonomous')
      expect((await store.loadScopedDraftSnapshot(sceneId, 'guided'))?.plcPrograms?.[sceneId]?.byMode?.guided).toBe('guided source')
      await store.clearSceneDraft(sceneId, 'guided')
      const retained = await store.loadScopedDraftSnapshot(sceneId, 'autonomous')
      expect(retained?.plcPrograms?.[sceneId]?.byMode).toEqual({ autonomous: 'independent source' })
      expect(useWorkbenchStore.getState().recentSession?.projectSnapshot).toEqual(retained)
      expect(await store.loadScopedDraftSnapshot(sceneId, 'guided')).toBeNull()
    } finally {
      await store.clearSceneDraft(sceneId, 'guided')
      await store.clearSceneDraft(sceneId, 'autonomous')
    }
  })

  it('F1: preserves unsaved ladder draft & undo stack across dock unmount/remount and flushes saveRecentSession', async () => {
    const key = 'proj-1:1::A-01:autonomous'
    const baseSrc = 'PROGRAM Main\nVAR\n  x : BOOL;\nEND_VAR\nLADDER\nEND_LADDER\nEND_PROGRAM'
    const editedSrc = 'PROGRAM Main\nVAR\n  x : BOOL;\nEND_VAR\nLADDER\n  (* 新网络 *)\n  |x| (x);\nEND_LADDER\nEND_PROGRAM'

    resetLadderHistory(key, baseSrc)
    pushLadderHistorySource(editedSrc)
    setLadderSessionDraft(key, { source: editedSrc, dirty: true })

    // Simulate bottom-dock collapse (component unmount) and re-expand (remount on same sessionKey)
    const restored = getLadderSessionDraft(key)
    expect(restored?.source).toBe(editedSrc)
    expect(restored?.dirty).toBe(true)
    ensureLadderHistorySession(key, restored!.source)
    expect(getLadderHistoryCounts().undoCount).toBe(1)

    // Explicit save clears session draft & persists immediately into recentSession snapshot
    clearLadderSessionDraft(key)
    expect(getLadderSessionDraft(key)).toBeUndefined()

    const proj = buildProjectFromAutomationScene('A-01')
    const savedProj = {
      ...proj,
      plcPrograms: upsertScenePlcProgram(
        proj.plcPrograms,
        'A-01',
        'autonomous',
        editedSrc,
        '2026-12-08T10:00:00.000Z',
      ),
    }
    const ok = await useWorkbenchStore.getState().saveRecentSession({
      sceneId: savedProj.sceneId,
      title: savedProj.name,
      wiringMode: savedProj.wiringMode,
      entryMode: 'guided',
      wireCount: savedProj.wires.length,
      completedSteps: 0,
      totalSteps: 1,
      updatedAtIso: '2026-12-08T10:00:00.000Z',
      filePath: null,
      projectSnapshot: savedProj,
    })
    expect(ok).toBe(true)
    expect(
      resolveSavedLadderSourceForMode(
        useWorkbenchStore.getState().recentSession?.projectSnapshot?.plcPrograms?.['A-01'],
        'autonomous',
      ),
    ).toBe(editedSrc)
  })

  it('F2: never reuses an autonomous saved program as a guided blank template (eliminates false 3/3)', () => {
    const a01Def = getBenchmarkSceneDefinition('A-01')!
    const emptyAutonomous = [
      'PROGRAM Main',
      'VAR_INPUT',
      '  btn_start : BOOL;',
      'END_VAR',
      'LADDER',
      '  (* 空网络 *);',
      'END_LADDER',
      'END_PROGRAM',
    ].join('\n')

    const map1 = upsertScenePlcProgram(
      undefined,
      'A-01',
      'autonomous',
      emptyAutonomous,
      '2026-12-08T10:00:00.000Z',
    )
    expect(resolveSavedLadderSourceForMode(map1['A-01'], 'autonomous')).toBe(emptyAutonomous)
    expect(resolveSavedLadderSourceForMode(map1['A-01'], 'guided')).toBeNull()
    expect(resolveSavedLadderSourceForMode(map1['A-01'], 'demo')).toBeNull()

    // Even if a legacy v2 archive passes untagged autonomous source into guided init, structural check rejects it
    const guidedInit = buildInitialSourceForMode({
      sceneId: 'A-01',
      mode: 'guided',
      ports: a01Def.ports,
      savedProgramSource: emptyAutonomous,
    })
    const diag = compileAndDiagnoseLadder(guidedInit)
    const blankCount = diag.diagnostics.filter((d) => d.code === 'blank_operand').length
    expect(blankCount).toBe(getGuidedLadderBlanks('A-01').length)
    expect(blankCount).toBeGreaterThan(0)

    // Saving guided keeps autonomous intact in `byMode`
    const map2 = upsertScenePlcProgram(
      map1,
      'A-01',
      'guided',
      guidedInit,
      '2026-12-08T10:05:00.000Z',
    )
    expect(resolveSavedLadderSourceForMode(map2['A-01'], 'guided')).toBe(guidedInit)
    expect(resolveSavedLadderSourceForMode(map2['A-01'], 'autonomous')).toBe(emptyAutonomous)
  })

  it('F3: rejects internal LADDER dialect in offline template export and emits pure IEC ST/SCL', () => {
    const a01Def = getBenchmarkSceneDefinition('A-01')!
    expect(isInternalLadderDialect(DEMO_LADDER_PROGRAMS['A-01'])).toBe(true)
    expect(() =>
      buildPlcOfflineTemplatePackage({
        sceneId: 'A-01',
        title: a01Def.title,
        brand: 'MITSUBISHI',
        targetProfile: 'SIMULATOR',
        ports: a01Def.ports,
        demoStSource: DEMO_LADDER_PROGRAMS['A-01'],
      }),
    ).toThrow('internal_ladder_dialect_forbidden')

    for (const brand of ['SIEMENS', 'MITSUBISHI'] as const) {
      const pkg = buildPlcOfflineTemplatePackage({
        sceneId: 'A-01',
        title: a01Def.title,
        brand,
        targetProfile: 'SIMULATOR',
        ports: a01Def.ports,
        demoStSource: getOfflineTemplateStSource('A-01'),
      })
      expect(isInternalLadderDialect(pkg.programFile.content)).toBe(false)
      expect(pkg.programFile.content).not.toMatch(/\bEND_LADDER\b/)
      if (brand === 'SIEMENS') {
        expect(pkg.programFile.content).toContain('FUNCTION_BLOCK "FB_A_01"')
        expect(pkg.programFile.content).toContain('DATA_BLOCK "DB_A_01"')
        expect(pkg.programFile.content).toContain('ORGANIZATION_BLOCK "Main"')
      } else {
        expect(pkg.programFile.content).toContain('PROGRAM Main')
      }
      expect(pkg.programFile.content).toContain(':=')
    }
  })

  it('F4: pauses online power flow on undownloaded edits and evaluates P/N edge contacts as single-scan pulses', () => {
    const a13Src = DEMO_LADDER_PROGRAMS['A-13']
    const rungs = readLadder(a13Src)[0]!.rungs
    expect(isLadderSourceSyncedWithRunning(a13Src, `${a13Src}\r\n`)).toBe(true)
    expect(isLadderSourceSyncedWithRunning(`${a13Src}\n(* edited *)`, a13Src)).toBe(false)

    // 1. Undownloaded edit must pause power flow instead of lighting up fake energized contacts
    const paused = evaluateLadderPowerFlow({
      rungs,
      watch: { sq_scan_gate: true, LD_E1: true, scan_pulse: true },
      running: true,
      synced: false,
    })
    expect(paused.running).toBe(false)
    expect(paused.outOfSync).toBe(true)
    expect(paused.byElementKey.size).toBe(0)

    // 2. Real SoftPlc step on A-13 rung 2: |P sq_scan_gate| (scan_pulse);
    const plc = new SoftPlc(a13Src)
    const sLow = plc.step({ sq_scan_gate: false }, 0.01)
    const sRise = plc.step({ sq_scan_gate: true }, 0.01)
    const sHoldHigh = plc.step({ sq_scan_gate: true }, 0.01)

    const flowLow = evaluateLadderPowerFlow({ rungs, watch: sLow.watch, running: true, synced: true })
    const flowRise = evaluateLadderPowerFlow({ rungs, watch: sRise.watch, running: true, synced: true })
    const flowHold = evaluateLadderPowerFlow({ rungs, watch: sHoldHigh.watch, running: true, synced: true })

    expect(flowLow.byElementKey.get('2:0')?.closedContact).toBe(false)
    expect(flowRise.byElementKey.get('2:0')?.closedContact).toBe(true)
    expect(flowRise.byElementKey.get('2:0')?.outFlow).toBe(true)
    // Critical regression check: steady high input must NOT keep |P sq_scan_gate| closed!
    expect(flowHold.byElementKey.get('2:0')?.closedContact).toBe(false)
    expect(flowHold.byElementKey.get('2:0')?.outFlow).toBe(false)

    // 3. Even without LD_E* in a synthetic watch table, steady HIGH must never show as rising edge
    const edgeHist = new Map<string, boolean>()
    const synth1 = evaluateLadderPowerFlow({
      rungs,
      watch: { sq_scan_gate: true },
      running: true,
      synced: true,
      prevEdgeLevels: edgeHist,
    })
    const synth2 = evaluateLadderPowerFlow({
      rungs,
      watch: { sq_scan_gate: true },
      running: true,
      synced: true,
      prevEdgeLevels: edgeHist,
    })
    expect(synth1.byElementKey.get('2:0')?.closedContact).toBe(false)
    expect(synth2.byElementKey.get('2:0')?.closedContact).toBe(false)
  })

  it('F5: runLadderSelfCheck honors custom I/O mappings and FULL_CABINET_WIRING instead of silently forcing defaults', () => {
    const a01Src = DEMO_LADDER_PROGRAMS['A-01']
    const defaultRes = runLadderSelfCheck({ sceneId: 'A-01', source: a01Src, brand: 'SIEMENS' })
    expect(defaultRes.passed).toBe(true)

    // Explicit empty mapping means no scene port is connected -> must NOT falsely pass
    const unmappedRes = runLadderSelfCheck({
      sceneId: 'A-01',
      source: a01Src,
      brand: 'SIEMENS',
      wiringMode: 'SOFT_IO_MAPPING',
      ioMappings: [],
      maxSteps: 1200,
    })
    expect(unmappedRes.passed).toBe(false)

    // FULL_CABINET_WIRING with no physical wires -> must NOT falsely pass
    const unwiredCabinetRes = runLadderSelfCheck({
      sceneId: 'A-01',
      source: a01Src,
      brand: 'SIEMENS',
      wiringMode: 'FULL_CABINET_WIRING',
      cabinetWires: [],
      cabinetComponents: [],
      maxSteps: 1200,
    })
    expect(unwiredCabinetRes.passed).toBe(false)
  })

  it('F6: popout download request waits for real ACK and rejects on error or timeout', async () => {
    const origWindow = (globalThis as { window?: unknown }).window
    const stateListeners = new Set<(payload: unknown) => void>()
    const actionListeners = new Set<(payload: unknown) => void>()

    ;(globalThis as { window: unknown }).window = {
      plcDesktop: {
        ladder: {
          syncState: async (payload: unknown) => {
            for (const fn of stateListeners) fn(payload)
            return { ok: true }
          },
          sendAction: async (payload: unknown) => {
            for (const fn of actionListeners) fn(payload)
            return { ok: true }
          },
          onState: (fn: (payload: unknown) => void) => {
            stateListeners.add(fn)
            return () => stateListeners.delete(fn)
          },
          onAction: (fn: (payload: unknown) => void) => {
            actionListeners.add(fn)
            return () => actionListeners.delete(fn)
          },
        },
      },
    }

    try {
      // 1. Main window rejects download -> popout gets exact error (never fake { ok: true })
      const rejectHandler = (action: unknown) => {
        const a = action as { type?: string; requestId?: string }
        if (a.type === 'download_and_run' && a.requestId) {
          queueMicrotask(() => publishLadderDownloadAck(a.requestId!, { ok: false, error: 'syntax_rejected' }))
        }
      }
      actionListeners.add(rejectHandler)
      const failRes = await requestPopoutDownloadAndRun('BAD', { timeoutMs: 200 })
      expect(failRes).toEqual({ ok: false, error: 'syntax_rejected' })
      actionListeners.delete(rejectHandler)

      // 2. Main window unavailable / leaves workbench (no ACK) -> times out cleanly with ok: false
      const timeoutRes = await requestPopoutDownloadAndRun('PROGRAM Main', { timeoutMs: 60 })
      expect(timeoutRes.ok).toBe(false)

      // 3. Main window ACKs ok: true -> resolves ok: true
      const okHandler = (action: unknown) => {
        const a = action as { type?: string; requestId?: string }
        if (a.type === 'download_and_run' && a.requestId) {
          queueMicrotask(() => publishLadderDownloadAck(a.requestId!, { ok: true }))
        }
      }
      actionListeners.add(okHandler)
      const okRes = await requestPopoutDownloadAndRun('PROGRAM Main', { timeoutMs: 200 })
      expect(okRes).toEqual({ ok: true })
    } finally {
      if (origWindow === undefined) {
        delete (globalThis as { window?: unknown }).window
      } else {
        ;(globalThis as { window: unknown }).window = origWindow
      }
    }
  })

  it('F7: I/O task wizard keeps verified=false when jumping to 3D I/O buoys without forcing', () => {
    let wiz = createInitialIoWizardState(true)
    wiz = advanceIoWizardOnPortSelect(wiz, 'btn_start')
    wiz = advanceIoWizardOnAddressBind(wiz, 'btn_start', 'I0.0')
    expect(wiz.step).toBe(3)
    expect(wiz.verified).toBe(false)

    wiz = markIoWizardPending3dVerify(wiz)
    expect(wiz.pending3dVerify).toBe(true)
    expect(wiz.verified).toBe(false)

    wiz = advanceIoWizardOnForceVerify(wiz)
    expect(wiz.verified).toBe(true)
    expect(wiz.pending3dVerify).toBe(false)
  })

  it('F8: measurement log keeps pre-repair verdict intact and appends a fresh unmarked row on post-repair re-measure', () => {
    const components: MountedComponent[] = [
      { id: 'qf1', catalogId: 'mcb-3p', designator: 'QF1', position: [0, 0, 0], rotationY: 0, parameters: {} },
    ]
    const makeReading = (displayText: string) => ({
      mode: 'VAC' as const,
      numericValue: displayText.startsWith('0') ? 0 : 381.1,
      unit: 'V',
      displayText,
      continuityBeep: false,
      fuseBlown: false,
    })

    // Initial faulty measurement
    let log = appendMeasurementLog([], {
      redKey: 'qf1:L1',
      blackKey: 'qf1:L3',
      reading: makeReading('0.0 V'),
      topologySignature: 'topo-faulty|pwr:1|qf1:1',
      components,
      wires: [],
      nowIso: '2026-12-08T10:00:00.000Z',
    })
    expect(log).toHaveLength(1)

    // Identical 10Hz poll is deduplicated
    log = appendMeasurementLog(log, {
      redKey: 'qf1:L1',
      blackKey: 'qf1:L3',
      reading: makeReading('0.0 V'),
      topologySignature: 'topo-faulty|pwr:1|qf1:1',
      components,
      wires: [],
      nowIso: '2026-12-08T10:00:00.100Z',
    })
    expect(log).toHaveLength(1)

    // Student marks entry as abnormal
    log = setMeasurementEntryVerdict(log, log[0]!.id, 'abnormal')
    expect(log[0]!.verdict).toBe('abnormal')

    // Student repairs fault and re-measures exact same terminal pair -> MUST NOT overwrite or retain 'abnormal'!
    log = appendMeasurementLog(log, {
      redKey: 'qf1:L1',
      blackKey: 'qf1:L3',
      reading: makeReading('381.1 V'),
      topologySignature: 'topo-fixed|pwr:1|qf1:1',
      components,
      wires: [],
      nowIso: '2026-12-08T10:00:05.000Z',
    })
    expect(log).toHaveLength(2)
    expect(log[0]!.displayText).toBe('381.1 V')
    expect(log[0]!.verdict).toBe('unmarked')
    expect(log[1]!.displayText).toBe('0.0 V')
    expect(log[1]!.verdict).toBe('abnormal')
  })
})
