import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  A03_TRAFFIC_ROAD_GEOMETRY,
  resolveLadderProgressForMode,
  upsertScenePlcProgram,
  upsertScenePlcProgramProgress,
  type PlcProject,
} from '@plc-sim/core'
import { createDefaultHmiProjectForScene } from '@plc-sim/hmi-studio'
import { compileAndDiagnoseLadder } from '@plc-sim/sim-worker'
import { getDevicePediaById } from '@plc-sim/training-packs'
import {
  listAutosaveDraftSummaries,
  saveAutosaveDraft,
} from '../electron/project-storage'
import {
  buildProjectFromAutomationScene,
  buildProjectFromStandardLab,
  hasElectricalProjectCustomizations,
  syncComponentBridgeAndParams,
} from './labs/lab-layouts'
import {
  classifyTroubleshootingMeasurement,
  evaluateWorkbenchGuidance,
} from './guidance/guidance-engine'
import {
  appendManualDmmMeasurementLog,
  appendMeasurementLog,
} from './guidance/measurement-log'
import { computeInstrumentBargraph } from './components/workbench/BenchInstrumentOverlayCard'
import { layoutNonOverlappingIoTags } from './components/workbench/io-tag-layout'
import {
  clearAllLadderSessionDrafts,
  getLadderSelfCheckPassedSource,
  setLadderSelfCheckPassedSource,
} from './store/ladder-history'
import {
  isCachedRawGlbFresh,
  selectSourcesForReproduction,
  writeRawCacheStamp,
  type RegisteredAssetSource,
} from '../../../assets-pipeline/scripts/reproduce-assets'

const tempDirs: string[] = []
afterEach(() => {
  clearAllLadderSessionDrafts()
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('P9e review remediation regressions (all P1/P2/asset/UI/3D fixes)', () => {
  it('P1-1: BenchInstrumentOverlayCard shares upstreamSupplyLive status & enables power-off button when upstream is live', () => {
    const cardSrc = readFileSync(
      resolve(import.meta.dirname, 'components/workbench/BenchInstrumentOverlayCard.tsx'),
      'utf-8',
    )
    expect(cardSrc).toContain('simSnap?.upstreamSupplyLive')
    expect(cardSrc).toContain('上游进线带电 (QF1 分闸)')
    expect(cardSrc).toContain('disabled={!isAnyPowerLive}')
    expect(cardSrc).toContain('切断台面总电源')

    const shellSrc = readFileSync(
      resolve(import.meta.dirname, 'components/WorkbenchShell.tsx'),
      'utf-8',
    )
    expect(shellSrc).toContain('const powerOffAllSupply = useCallback')
    expect(shellSrc).toContain('onPowerOffAll={() => void powerOffAllSupply()}')
  })

  it('P1-2: disk draft summaries preserve hasSavedLadderProgram after reload and LauncherHall routes PLC entries through resumeSceneDraft', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plc-p9e-ladder-'))
    tempDirs.push(dir)

    const base = buildProjectFromAutomationScene('A-06')
    const savedSource = `PROGRAM Main\nVAR\n  x : BOOL;\nEND_VAR\nLADDER\n  (* 网络 1 备注 *)\n  --| |--( )\nEND_LADDER\nEND_PROGRAM\n`
    const withProgram: PlcProject = {
      ...base,
      plcPrograms: upsertScenePlcProgram(
        base.plcPrograms,
        'A-06',
        'autonomous',
        savedSource,
        '2026-12-09T04:00:00.000Z',
      ),
    }

    saveAutosaveDraft(dir, {
      sceneId: 'A-06',
      title: base.name,
      wiringMode: 'SOFT_IO_MAPPING',
      entryMode: 'autonomous',
      plcProgramMode: 'autonomous',
      wireCount: 0,
      completedSteps: 0,
      totalSteps: 4,
      updatedAtIso: '2026-12-09T04:00:00.000Z',
      filePath: null,
      projectSnapshot: withProgram,
    })

    const listed = listAutosaveDraftSummaries(dir)
    const a06Auto = listed.find((d) => d.sceneId === 'A-06' && d.modeKey === 'autonomous')
    expect(a06Auto).toBeDefined()
    expect(a06Auto?.hasSavedLadderProgram).toBe(true)

    const storeSrc = readFileSync(
      resolve(import.meta.dirname, 'store/workbench-store.ts'),
      'utf-8',
    )
    expect(storeSrc).toContain('item.hasSavedLadderProgram ? { hasSavedLadderProgram: true } : {}')

    const hallSrc = readFileSync(
      resolve(import.meta.dirname, 'components/LauncherHall.tsx'),
      'utf-8',
    )
    expect(hallSrc).toContain("launchPlc(previewTarget.scene, 'autonomous', { openLadderCoding: true })")
    expect(hallSrc).toContain("launchPlc(scene, 'autonomous', { openLadderCoding: true })")
  })

  it('P1-3: detects FR1 parameter tuning before first wire and preserves hasCustomParameters in disk draft summary', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plc-p9e-params-'))
    tempDirs.push(dir)

    const { project: freshE04 } = buildProjectFromStandardLab('E-04', {
      includeReferenceWires: false,
    })
    expect(hasElectricalProjectCustomizations(freshE04)).toBe(false)

    const tunedE04: PlcProject = {
      ...freshE04,
      components: syncComponentBridgeAndParams(freshE04.components, 'fr1', {
        paramsPatch: { ratedCurrentAmps: 7 },
      }),
    }
    expect(hasElectricalProjectCustomizations(tunedE04)).toBe(true)

    saveAutosaveDraft(dir, {
      sceneId: 'E-04',
      title: tunedE04.name,
      wiringMode: 'FULL_CABINET_WIRING',
      entryMode: 'guided',
      wireCount: 0,
      completedSteps: 1,
      totalSteps: 5,
      updatedAtIso: '2026-12-09T04:10:00.000Z',
      filePath: null,
      hasCustomParameters: true,
      projectSnapshot: tunedE04,
    })

    const listed = listAutosaveDraftSummaries(dir)
    const e04Summary = listed.find((d) => d.sceneId === 'E-04' && d.modeKey === 'guided')
    expect(e04Summary?.hasCustomParameters).toBe(true)
  })

  it('P1-4 & P1-5: separates commissioning vs coding scope, rejects empty rungs/comments, and decouples download from self-check', () => {
    const a03 = buildProjectFromAutomationScene('A-03')
    const externalSyncedEval = evaluateWorkbenchGuidance({
      project: a03,
      discreteState: {
        plcBridgeState: 'PlcRunSynced',
        automationSummary: {
          sceneId: 'A-03',
          builtinPlcRunning: false,
          anyMotionOrActive: true,
          alarmCount: 0,
          firstAlarmMessage: null,
        },
      },
      plcCodingStatus: {
        mode: 'guided',
        blanksFilled: 0,
        blanksTotal: 4,
        compileStatus: 'error',
        errorCount: 4,
        hasEffectiveInstructions: false,
        downloadedSynced: false,
        selfCheckPassed: false,
      },
      constructionMode: 'strict',
      show3dIoTags: true,
    })
    expect(externalSyncedEval.progressScope).toBe('commissioning')

    // A-06 autonomous: 2 empty rungs with comments only -> 0 effective instructions -> 0/4 steps
    const emptyRungSrc = `PROGRAM Main\nVAR\nEND_VAR\nLADDER\n  (* 网络 1 备注 *)\n  (* 网络 2 备注 *)\nEND_LADDER\nEND_PROGRAM\n`
    const emptyCompile = compileAndDiagnoseLadder(emptyRungSrc)
    expect(emptyCompile.instructionCount).toBe(0)

    const a06 = buildProjectFromAutomationScene('A-06')
    const emptyAutonomousEval = evaluateWorkbenchGuidance({
      project: a06,
      discreteState: { builtinPlcProgramSource: 'demo' },
      plcCodingStatus: {
        mode: 'autonomous',
        blanksFilled: 0,
        blanksTotal: 0,
        compileStatus: 'empty',
        errorCount: 0,
        hasEffectiveInstructions: false,
        downloadedSynced: false,
        selfCheckPassed: false,
      },
      constructionMode: 'strict',
    })
    expect(emptyAutonomousEval.progressScope).toBe('coding')
    expect(emptyAutonomousEval.completedCount).toBe(0)

    // A-01 guided: filled & self-check passed WITHOUT downloading -> 3/4 (download step stays pending!)
    const a01 = buildProjectFromAutomationScene('A-01')
    const selfCheckedOnlyEval = evaluateWorkbenchGuidance({
      project: a01,
      discreteState: {
        builtinPlcProgramSource: 'demo',
        automationSummary: {
          sceneId: 'A-01',
          builtinPlcRunning: false,
          anyMotionOrActive: false,
          alarmCount: 0,
          firstAlarmMessage: null,
        },
      },
      plcCodingStatus: {
        mode: 'guided',
        blanksFilled: 4,
        blanksTotal: 4,
        compileStatus: 'compiled',
        errorCount: 0,
        hasEffectiveInstructions: true,
        downloadedSynced: false,
        selfCheckPassed: true,
      },
      constructionMode: 'strict',
    })
    expect(selfCheckedOnlyEval.completedCount).toBe(3)
    const dlStep = selfCheckedOnlyEval.steps.find((s) => s.id === 'plc_code_download')
    expect(dlStep?.status).not.toBe('done')
    expect(dlStep?.progressText).toBe('待下载')
    expect(selfCheckedOnlyEval.heroAction.kind).not.toBe('complete')

    // Self-check pass persistence survives card dismissal/remount for the exact same source version
    setLadderSelfCheckPassedSource('scope::A-01:guided', 'PROGRAM Main\r\nEND_PROGRAM\r\n')
    expect(getLadderSelfCheckPassedSource('scope::A-01:guided')).toBe('PROGRAM Main\nEND_PROGRAM')
  })

  it('P2-8: troubleshooting measurement classifier rejects identical/zero-volt source probes and requires live supply voltage', () => {
    const { project: e01 } = buildProjectFromStandardLab('E-01', { includeReferenceWires: true })

    expect(
      classifyTroubleshootingMeasurement({
        redKey: 'src:N',
        blackKey: 'src:N',
        reading: { mode: 'VAC', numericValue: 0, displayText: '0.0 V' },
        components: e01.components,
      }),
    ).toBe('invalid')

    expect(
      classifyTroubleshootingMeasurement({
        redKey: 'src:N',
        blackKey: 'src:PE',
        reading: { mode: 'VAC', numericValue: 0, displayText: '0.0 V' },
        components: e01.components,
      }),
    ).toBe('invalid')

    expect(
      classifyTroubleshootingMeasurement({
        redKey: 'km1:A1',
        blackKey: 'km1:A1',
        reading: { mode: 'VAC', numericValue: 0, displayText: '0.0 V' },
        components: e01.components,
      }),
    ).toBe('invalid')

    expect(
      classifyTroubleshootingMeasurement({
        redKey: 'src:L1',
        blackKey: 'src:N',
        reading: { mode: 'VAC', numericValue: 220, displayText: '220.0 V' },
        components: e01.components,
      }),
    ).toBe('source_normal')

    expect(
      classifyTroubleshootingMeasurement({
        redKey: 'km1:A1',
        blackKey: 'src:N',
        reading: { mode: 'VAC', numericValue: 0, displayText: '0.0 V' },
        components: e01.components,
      }),
    ).toBe('suspect_branch')
  })

  it('P2-12: 3D I/O tags at 196px low-height stage stay strictly inside [0, 196] without clipping emergency switch buoy', () => {
    const placed = layoutNonOverlappingIoTags(
      [
        { key: 'ew', anchorX: 520, anchorY: 28, address: '东西红', label: 'Q0.0', forced: false },
        { key: 'ns', anchorX: 620, anchorY: 42, address: '南北红', label: 'Q0.3', forced: false },
        { key: 'i0', anchorX: 430, anchorY: 112, address: 'I0.0', label: '系统启动 SB1', forced: false },
        { key: 'i1', anchorX: 460, anchorY: 138, address: 'I0.1', label: '系统停止 SB2', forced: false },
        { key: 'i2', anchorX: 390, anchorY: 162, address: 'I0.2', label: '夜间黄闪开关', forced: false },
        { key: 'i3', anchorX: 455, anchorY: 188, address: 'I0.3', label: '全红应急开关', forced: false },
      ],
      {
        width: 1280,
        height: 196,
        exclusions: [{ x: 0, y: 0, width: 310, height: 42 }],
      },
    )
    expect(placed).toHaveLength(6)
    for (const item of placed) {
      expect(item.y - item.height / 2, item.key).toBeGreaterThanOrEqual(0)
      expect(item.y + item.height / 2, item.key).toBeLessThanOrEqual(196)
    }
  })

  it('Asset-14 & Asset-15: fuse-rt18 pedia covers 1P+3P variants, crisp label, companion deps & raw cache sha invalidation', () => {
    const fuse = getDevicePediaById('fuse-rt18')!
    expect(fuse.terminals.map((t) => t.terminalId).sort()).toEqual([
      '1',
      '2',
      'L1',
      'L2',
      'L3',
      'T1',
      'T2',
      'T3',
    ])
    expect(fuse.modelVariants?.map((v) => v.id)).toEqual(['3P', '1P'])
    expect(fuse.explosionParts.find((p) => p.nodeName === 'PART__L3_CERAMIC_FUSE_LINK')?.label).toBe(
      '陶瓷熔芯 ×3',
    )
    const fuse1p = fuse.modelVariants?.find((v) => v.id === '1P')
    expect(fuse1p?.modelGlbPath).toBe('assets/pedia/fuse-rt18-1p.pedia.glb')
    expect(fuse1p?.supportsExplosion).toBe(true)
    expect(fuse1p?.supportsActionPreview).toBe(true)
    expect(
      fuse1p?.explosionParts?.find((p) => p.nodeName === 'PART__L3_CERAMIC_FUSE_LINK')?.label,
    ).toBe('陶瓷熔芯 ×1')

    // Verify single-asset reproduce expansion pulls fuse-link-10x38 companion automatically for 3P and 1P
    const sourcesPath = resolve(import.meta.dirname, '../../../assets-pipeline/sources-manifest.json')
    const sources = JSON.parse(readFileSync(sourcesPath, 'utf-8')) as RegisteredAssetSource[]
    const selected = selectSourcesForReproduction(sources, new Set(['fuse-rt18-3p']))
    const keys = selected.map((s) => s.key)
    expect(keys).toContain('fuse-rt18-3p')
    expect(keys).toContain('fuse-link-10x38')
    const selected1p = selectSourcesForReproduction(sources, new Set(['fuse-rt18-1p']))
    expect(selected1p.map((s) => s.key)).toEqual(expect.arrayContaining(['fuse-rt18-1p', 'fuse-link-10x38']))

    // Verify raw cache stamp invalidates stale cached GLB when source sha256 changes
    const cacheDir = mkdtempSync(join(tmpdir(), 'plc-raw-cache-'))
    tempDirs.push(cacheDir)
    const rawFile = join(cacheDir, 'fuse-rt18-3p.raw.glb')
    writeFileSync(rawFile, 'dummy-glb')
    const fuseSrc = sources.find((s) => s.key === 'fuse-rt18-3p')!
    expect(isCachedRawGlbFresh(rawFile, fuseSrc)).toBe(false)
    writeRawCacheStamp(rawFile, fuseSrc)
    expect(isCachedRawGlbFresh(rawFile, fuseSrc)).toBe(true)
    expect(isCachedRawGlbFresh(rawFile, { ...fuseSrc, sha256: '0'.repeat(64) })).toBe(false)
  })

  it('UI-17 & 3D-18: A-14 HMI uses concise projection-safe titles and A-03 stop geometry aligns cleanly', () => {
    const a14 = createDefaultHmiProjectForScene('A-14')
    const main = a14.screens.find((s) => s.id === 'main')!
    expect(main.widgets.find((w) => w.id === 'w_a14_level')?.label).toBe('液位')
    expect(main.widgets.find((w) => w.id === 'w_a14_temp_trend')?.label).toBe('温度趋势')

    expect(A03_TRAFFIC_ROAD_GEOMETRY.vehicleStopCenterPos).toBeLessThan(-0.65)
    expect(
      Math.abs(A03_TRAFFIC_ROAD_GEOMETRY.vehicleStopCenterPos) *
        A03_TRAFFIC_ROAD_GEOMETRY.travelSpanM -
        A03_TRAFFIC_ROAD_GEOMETRY.vehicleLengthM / 2,
    ).toBeGreaterThan(A03_TRAFFIC_ROAD_GEOMETRY.stopLineOuterDistM)
  })

  it('R2-P1-1 & R2-P1-3: editor mode switch hydrates scoped draft and Hall primary/sidebar entries resume drafts', () => {
    const shellSrc = readFileSync(
      resolve(import.meta.dirname, 'components/WorkbenchShell.tsx'),
      'utf-8',
    )
    expect(shellSrc).toContain('const handleChangePlcProgramMode = useCallback')
    expect(shellSrc).toContain('loadScopedDraftSnapshot(sceneId, nextMode)')
    expect(shellSrc).toContain('switchingPlcModeRef.current = true')

    const hallSrc = readFileSync(
      resolve(import.meta.dirname, 'components/LauncherHall.tsx'),
      'utf-8',
    )
    expect(hallSrc).toContain("resumeSceneDraft('FREE-CABINET', 'autonomous'")
    expect(hallSrc).toContain("resumeSceneDraft('VFD-BENCH', 'guided'")
  })

  it('R2-P1-4: detects electrical component relocations (E-02 KM1 move) and bench meter range changes before first wire', () => {
    const { project: freshE02 } = buildProjectFromStandardLab('E-02', {
      includeReferenceWires: false,
    })
    expect(hasElectricalProjectCustomizations(freshE02)).toBe(false)

    // Relocating KM1 on the rail before wiring any conductor
    const movedKm1: PlcProject = {
      ...freshE02,
      components: freshE02.components.map((c) =>
        c.designator === 'KM1'
          ? { ...c, position: [0.36, c.position[1], c.position[2]] as [number, number, number] }
          : c,
      ),
    }
    expect(hasElectricalProjectCustomizations(movedKm1)).toBe(true)

    // Switching benchtop DMM from VAC to VDC before wiring
    const vdcMeter: PlcProject = {
      ...freshE02,
      benchMeters: {
        dmm: {
          range: 'VDC',
          redJack: 'V_OHM',
          blackJack: 'COM',
          deployed: true,
          position: [-0.46, 0.851, -1.62],
        },
      },
    }
    expect(hasElectricalProjectCustomizations(vdcMeter)).toBe(true)
  })

  it('R2-P1-5: persists per-mode downloaded & self-check stamps cleanly and preserves them across source edits', () => {
    const a01 = buildProjectFromAutomationScene('A-01')
    const srcV1 = 'PROGRAM Main\nVAR\nEND_VAR\nLADDER\n  LD I0.0\n  OUT Q0.0\nEND_LADDER\nEND_PROGRAM'
    const ts = '2026-12-09T07:00:00.000Z'
    let plcPrograms = upsertScenePlcProgram(a01.plcPrograms, 'A-01', 'guided', srcV1, ts)
    plcPrograms = upsertScenePlcProgramProgress(
      plcPrograms,
      'A-01',
      'guided',
      { selfCheckPassedSource: srcV1 },
      ts,
    )

    // Self-check only: downloadedSource stays undefined while selfCheckPassedSource matches srcV1
    const afterSelfCheck = resolveLadderProgressForMode(plcPrograms?.['A-01'], 'guided')
    expect(afterSelfCheck.downloadedSource).toBeUndefined()
    expect(afterSelfCheck.selfCheckPassedSource).toBe(srcV1)

    // Re-saving the source preserves progressByMode stamps
    plcPrograms = upsertScenePlcProgram(plcPrograms, 'A-01', 'guided', srcV1, ts)
    expect(resolveLadderProgressForMode(plcPrograms?.['A-01'], 'guided').selfCheckPassedSource).toBe(srcV1)

    // Downloading stamps downloadedSource alongside selfCheckPassedSource
    plcPrograms = upsertScenePlcProgramProgress(
      plcPrograms,
      'A-01',
      'guided',
      { downloadedSource: srcV1 },
      ts,
    )
    const afterBoth = resolveLadderProgressForMode(plcPrograms?.['A-01'], 'guided')
    expect(afterBoth.downloadedSource).toBe(srcV1)
    expect(afterBoth.selfCheckPassedSource).toBe(srcV1)
  })

  it('R2-P1-6 & R2-UX-9: blocks fuse replacement under live resistance probes and unifies DMM ranges & bargraph', () => {
    const cardSrc = readFileSync(
      resolve(import.meta.dirname, 'components/workbench/BenchInstrumentOverlayCard.tsx'),
      'utf-8',
    )
    expect(cardSrc).toContain('isLiveProbeConnectedOnResistance')
    expect(cardSrc).toContain('disabled={isLiveProbeConnectedOnResistance}')
    const shellSrc = readFileSync(
      resolve(import.meta.dirname, 'components/WorkbenchShell.tsx'),
      'utf-8',
    )
    expect(shellSrc).toContain('dmm-fuse-reset-blocked')

    // Unified bargraph ticks match dial labels (VAC 0-500V, VDC 0-50V) and suppress ticks when fuse is blown
    const vacBar = computeInstrumentBargraph({
      meterId: 'dmm',
      range: 'VAC',
      reading: { mode: 'VAC', numericValue: 220, displayText: '220.0 V', continuityBeep: false, overload: false },
      fuseBlown: false,
      jackOk: true,
      clampAmps: 0,
      tachoRpm: 0,
    })
    expect(vacBar.ticks).toEqual(['0', '250', '500 V'])
    expect(vacBar.hidden).toBeFalsy()

    const vdcBar = computeInstrumentBargraph({
      meterId: 'dmm',
      range: 'VDC',
      reading: { mode: 'VDC', numericValue: 24, displayText: '24.0 V', continuityBeep: false, overload: false },
      fuseBlown: false,
      jackOk: true,
      clampAmps: 0,
      tachoRpm: 0,
    })
    expect(vdcBar.ticks).toEqual(['0', '25', '50 V'])
    expect(vdcBar.ratio).toBeCloseTo(24 / 50, 3)

    const fuseBlownBar = computeInstrumentBargraph({
      meterId: 'dmm',
      range: 'OHM',
      reading: { mode: 'OHM', numericValue: null, displayText: 'FUSE ERR', continuityBeep: false, overload: true },
      fuseBlown: true,
      jackOk: true,
      clampAmps: 0,
      tachoRpm: 0,
    })
    expect(fuseBlownBar.hidden).toBe(true)
    expect(fuseBlownBar.ticks).toBeNull()
  })

  it('R2-UX-7: external PLC commissioning requires at least 1 completed cycle and 0 alarms before marking 4/4', () => {
    const a03 = buildProjectFromAutomationScene('A-03')
    const zeroCycles = evaluateWorkbenchGuidance({
      project: a03,
      discreteState: {
        plcBridgeState: 'PlcRunSynced',
        automationSummary: {
          sceneId: 'A-03',
          builtinPlcRunning: false,
          anyMotionOrActive: false,
          completedCycles: 0,
          alarmCount: 0,
          firstAlarmMessage: null,
        },
      },
      constructionMode: 'strict',
    })
    expect(zeroCycles.progressScope).toBe('commissioning')
    expect(zeroCycles.completedCount).toBe(3)
    expect(zeroCycles.steps.find((s) => s.id === 'plc_verify_process')?.status).not.toBe('done')
    expect(zeroCycles.heroAction.kind).not.toBe('complete')

    const oneCycle = evaluateWorkbenchGuidance({
      project: a03,
      discreteState: {
        plcBridgeState: 'PlcRunSynced',
        automationSummary: {
          sceneId: 'A-03',
          builtinPlcRunning: false,
          anyMotionOrActive: true,
          completedCycles: 1,
          alarmCount: 0,
          firstAlarmMessage: null,
        },
      },
      constructionMode: 'strict',
    })
    expect(oneCycle.completedCount).toBe(4)
    expect(oneCycle.steps.find((s) => s.id === 'plc_verify_process')?.status).toBe('done')
    expect(oneCycle.heroAction.kind).toBe('complete')
  })

  it('R2-UX-8, R2-UX-11 & R2-UX-12: 1P fuse variant description, HTML 12px HMI ticks + high-contrast ON pill, and same-point measurement dedup', () => {
    const fuse = getDevicePediaById('fuse-rt18')!
    const v1p = fuse.modelVariants?.find((v) => v.id === '1P')
    expect(v1p?.structureDesc).toContain('2 颗端子紧固螺钉')
    expect(v1p?.structureDesc).toContain('1 支')
    expect(v1p?.structureDesc).not.toContain('6 颗')
    expect(v1p?.structureDesc).not.toContain('3 支')

    const hmiSrc = readFileSync(
      resolve(import.meta.dirname, '../../../packages/hmi-studio/src/HmiWidgetRenderer.tsx'),
      'utf-8',
    )
    expect(hmiSrc).toContain('data-axis-tick="y"')
    expect(hmiSrc).toContain('data-threshold="alarm"')
    expect(hmiSrc).toContain("color: isOn ? 'var(--foreground, #09090b)'")

    const { project: e01 } = buildProjectFromStandardLab('E-01', { includeReferenceWires: true })
    const afterAuto = appendMeasurementLog([], {
      redKey: 'src:N',
      blackKey: 'src:N',
      reading: { mode: 'VAC', numericValue: 0, displayText: '0.0 V', continuityBeep: false, overload: false },
      components: e01.components,
      wires: e01.wires,
      topologySignature: 'topo-1',
      nowIso: '2026-12-09T07:00:00.000Z',
    })
    expect(afterAuto).toHaveLength(1)
    expect(afterAuto[0]?.isSamePoint).toBe(true)
    expect(afterAuto[0]?.suggestedTargetId).toBeNull()

    // Manual "记入排故" on identical probes (even with V~ glyph formatting) merges into the existing card
    const afterManual = appendManualDmmMeasurementLog(afterAuto, {
      redKey: 'src:N',
      blackKey: 'src:N',
      mode: 'VAC',
      displayText: '0.0 V~',
      components: e01.components,
      wires: e01.wires,
      topologySignature: 'topo-1',
      nowIso: '2026-12-09T07:00:05.000Z',
    })
    expect(afterManual).toHaveLength(1)
    expect(afterManual[0]?.isSamePoint).toBe(true)
    expect(afterManual[0]?.suggestedTargetId).toBeNull()
  })
})
