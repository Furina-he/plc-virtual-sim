import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { encryptFaultBundle, migratePlcProject, PlcProjectSchema } from '@plc-sim/core'
import { buildStandardElectricalLabNetlist } from '@plc-sim/circuit-solver'
import { SimKernel } from '@plc-sim/sim-worker'
import {
  A04_LEVEL_PROBE_SPECS,
  layoutExplodedPartCallouts,
  type ExplodedCalloutAnchor,
} from '@plc-sim/scene-3d'
import { DEVICE_PEDIA_CATALOG } from '@plc-sim/training-packs'
import {
  cleanupVerifyCoiUserDataDir,
  resolveMockPreviewUserDataDir,
  resolveVerifyCoiUserDataDir,
} from '../electron/verify-coi-isolation'
import { buildProjectFromStandardLab } from './labs/lab-layouts'
import { shouldDefaultShowPediaTerminals } from './pedia/pedia-helpers'
import { computeLadderWatchSignature } from './components/workbench/ladder/ladder-model'
import { useWorkbenchStore } from './store/workbench-store'

describe('Phase P9d — engineering recovery stability & UI/3D refinements (D1–D8)', () => {
  it('D1: persists entryMode in .plcproj schema and restores guided/autonomous mode when reopening wired projects', () => {
    const { project } = buildProjectFromStandardLab('E-01', { includeReferenceWires: true })
    expect(project.wires.length).toBeGreaterThan(0)

    const savedGuided = PlcProjectSchema.parse({ ...project, entryMode: 'guided' })
    expect(savedGuided.entryMode).toBe('guided')

    const migrated = migratePlcProject({ ...savedGuided })
    expect(migrated.entryMode).toBe('guided')

    // Reopening a wired project with persisted entryMode='guided' must NOT overwrite to 'demo'
    useWorkbenchStore.getState().loadProject(migrated, 'C:/student/e01-progress.plcproj')
    expect(useWorkbenchStore.getState().electricalEntryMode).toBe('guided')

    const savedAutonomous = PlcProjectSchema.parse({ ...project, entryMode: 'autonomous' })
    useWorkbenchStore.getState().loadProject(savedAutonomous, 'C:/student/e01-auto.plcproj')
    expect(useWorkbenchStore.getState().electricalEntryMode).toBe('autonomous')

    // Legacy files without entryMode keep backward-compatible fallback
    const legacyWired = { ...project }
    delete (legacyWired as { entryMode?: unknown }).entryMode
    useWorkbenchStore.getState().loadProject(legacyWired, 'C:/student/legacy.plcproj')
    expect(useWorkbenchStore.getState().electricalEntryMode).toBe('demo')

    // Verify 3D knob delta syncs KT/FR into activeProject and same-scene switch guards existing wires
    const shellSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/WorkbenchShell.tsx'),
      'utf-8',
    )
    expect(shellSrc).toContain("paramsPatch: { timerDelaySeconds: next }")
    expect(shellSrc).toContain("paramsPatch: { ratedCurrentAmps: next }")
    expect(shellSrc).toContain("kind: 'same_scene_mode_wires'")
    expect(shellSrc).toContain('preserveWires: true')
  })

  it('D2: isolates Electron userData into a dedicated temp directory when --verify-coi is active and cleans it up', () => {
    expect(resolveVerifyCoiUserDataDir(['electron', '.'])).toBeNull()

    const createdDir = resolveVerifyCoiUserDataDir(['electron', '.', '--verify-coi'])
    expect(createdDir).not.toBeNull()
    expect(createdDir!.startsWith(path.join(os.tmpdir(), 'plc-sim-verify-coi-'))).toBe(true)
    expect(fs.existsSync(createdDir!)).toBe(true)

    cleanupVerifyCoiUserDataDir(createdDir)
    expect(fs.existsSync(createdDir!)).toBe(false)

    const mainSrc = fs.readFileSync(path.resolve(__dirname, '../electron/main.ts'), 'utf-8')
    const setPathIdx = mainSrc.indexOf("app.setPath('userData', isolatedVerifyUserDataDir)")
    const whenReadyIdx = mainSrc.indexOf('app.whenReady().then')
    expect(setPathIdx).toBeGreaterThan(0)
    expect(whenReadyIdx).toBeGreaterThan(setPathIdx)
  })

  it('isolates mock desktop automation per process without replacing a chosen profile or the regular workbench', () => {
    const debug = ['electron', '.', '--remote-debugging-port=9467']
    expect(resolveMockPreviewUserDataDir(['electron', '.'], 'mock', false)).toBeNull()
    expect(resolveMockPreviewUserDataDir(debug, undefined, false)).toBeNull()
    expect(resolveMockPreviewUserDataDir(debug, 'mock', true)).toBeNull()
    expect(resolveMockPreviewUserDataDir([...debug, '--user-data-dir=chosen'], 'mock', false)).toBeNull()
    const first = resolveMockPreviewUserDataDir(debug, 'mock', false)
    const second = resolveMockPreviewUserDataDir(debug, 'mock', false)
    try {
      expect(first).not.toBeNull()
      expect(second).not.toBeNull()
      expect(first).not.toBe(second)
      expect(fs.readdirSync(first!)).toEqual([])
      expect(fs.readdirSync(second!)).toEqual([])
    } finally {
      cleanupVerifyCoiUserDataDir(first)
      cleanupVerifyCoiUserDataDir(second)
    }
  })

  it('D3: computes independent watch signature so online variable table updates even when unreferenced inputs change', () => {
    const baseWatch = { sb_start: false, sensor_unused: false, mw_temp: 25 }
    const changedUnusedBool = { sb_start: false, sensor_unused: true, mw_temp: 25 }
    const changedAnalog = { sb_start: false, sensor_unused: true, mw_temp: 26 }

    const s0 = computeLadderWatchSignature(baseWatch)
    const s1 = computeLadderWatchSignature(changedUnusedBool)
    const s2 = computeLadderWatchSignature(changedAnalog)

    expect(s0).not.toBe(s1)
    expect(s1).not.toBe(s2)
    expect(computeLadderWatchSignature(null)).toBe('null')
    expect(computeLadderWatchSignature({})).toBe('empty')

    // Key insertion order must not cause spurious re-renders
    const reordered = { mw_temp: 25, sensor_unused: false, sb_start: false }
    expect(computeLadderWatchSignature(reordered)).toBe(s0)

    const editorSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/workbench/ladder/LadderEditorView.tsx'),
      'utf-8',
    )
    expect(editorSrc).toContain('watchSig !== lastWatchSigRef.current')
  })

  it('D4: never exports plaintext exam fault targets or kinds in recoveryCheckpoint during locked or active teacher exams', async () => {
    const tpl = buildStandardElectricalLabNetlist('E-01')
    const bundle = await encryptFaultBundle(
      [{ id: 'secret_exam_f1', targetId: 'km1', kind: 'COIL_BURNED' }],
      'exam-secret-2026',
    )

    const kernel = new SimKernel()
    // 1. Locked encrypted pack: must emit null (zero fault info)
    kernel.loadElectricalCircuit(
      { devices: tpl.devices, wires: tpl.wires, constructionMode: 'strict', faults: [] },
      { encryptedExamLocked: true },
    )
    expect(kernel.exportTroubleshootingRecoveryState()).toBeNull()

    // 2. Active unlocked teacher exam: must scrub assessmentFaults and circuitState.faults
    const unlockRes = await kernel.loadEncryptedExamBundle(
      { devices: tpl.devices, wires: tpl.wires, constructionMode: 'strict' },
      bundle,
      'exam-secret-2026',
    )
    expect(unlockRes.ok).toBe(true)

    const recovery = kernel.exportTroubleshootingRecoveryState()
    expect(recovery).not.toBeNull()
    expect(recovery!.redactedForExam).toBe(true)
    expect(recovery!.assessmentFaults).toHaveLength(0)
    expect(recovery!.circuitState.faults).toHaveLength(0)
    // Verify serialized JSON contains neither targetId nor fault kind
    const serialized = JSON.stringify(recovery)
    expect(serialized).not.toContain('COIL_BURNED')
    expect(serialized).not.toContain('secret_exam_f1')

    // 3. Practice mode still exports full faults for seamless crash recovery
    kernel.loadElectricalCircuit(
      { devices: tpl.devices, wires: tpl.wires, constructionMode: 'strict', faults: [] },
      { encryptedExamLocked: false },
    )
    kernel.injectPracticeFaults([{ id: 'prac_f1', targetId: 'km1', kind: 'COIL_BURNED' }])
    const practiceRecovery = kernel.exportTroubleshootingRecoveryState()
    expect(practiceRecovery?.redactedForExam).toBeUndefined()
    expect(practiceRecovery?.assessmentFaults).toHaveLength(1)
  })

  it('D5: leaving PLC workbench to launcher does not dispatch redundant restoreAutomationDemoProgram before unmount', () => {
    const shellSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/WorkbenchShell.tsx'),
      'utf-8',
    )
    expect(shellSrc).not.toContain('restoreAutomationDemoProgram(false)')
  })

  it('D6: provides both tight cabinet wiring framing & bench overview preset, and derives live terminal wire count in tooltip', () => {
    const vpSrc = fs.readFileSync(
      path.resolve(__dirname, '../../../packages/scene-3d/src/viewport/training-room-viewport.ts'),
      'utf-8',
    )
    expect(vpSrc).toContain('const focusBenchOverview = (): void =>')
    expect(vpSrc).toContain("id: 'bench-overview-fit'")
    // syncWires updates hoveredTerminal counts immediately without mouse movement
    expect(vpSrc).toContain('counts.wireCount !== hoveredTerminal.wireCount')

    const overlaysSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/workbench/WorkbenchStageOverlays.tsx'),
      'utf-8',
    )
    expect(overlaysSrc).toContain('value="bench_overview"')
    expect(overlaysSrc).toContain('props.wireCountByTerminal.get(props.hoverTerm.key)')
    expect(overlaysSrc).toContain('已接 {liveWireCount}/2')
  })

  it('D7: partitions 3D pedia exploded part callouts cleanly into non-overlapping left/right columns and defaults dense terminals off', () => {
    const anchors: ExplodedCalloutAnchor[] = [
      { id: 'part:a', text: '灭弧罩', subtext: 'L1', anchorX: 310, anchorY: 200, visible: true },
      { id: 'part:b', text: '触头支架', subtext: 'L2', anchorX: 325, anchorY: 205, visible: true },
      { id: 'part:c', text: '电磁线圈', subtext: 'L3', anchorX: 390, anchorY: 210, visible: true },
      { id: 'part:d', text: '静铁心', subtext: 'L4', anchorX: 405, anchorY: 215, visible: true },
      { id: 'part:e', text: '安装底座', subtext: 'L5', anchorX: 350, anchorY: 220, visible: true },
    ]
    const layout = layoutExplodedPartCallouts(anchors, 720, 560)
    expect(layout).toHaveLength(5)

    const left = layout.filter((l) => l.align === 'left')
    const right = layout.filter((l) => l.align === 'right')
    expect(left.length).toBeGreaterThan(0)
    expect(right.length).toBeGreaterThan(0)

    // Strict non-overlapping vertical separation within each column
    for (const col of [left, right]) {
      for (let i = 1; i < col.length; i++) {
        expect(col[i]!.labelY - col[i - 1]!.labelY).toBeGreaterThanOrEqual(28)
      }
    }

    // Dense devices (contactor 16 terminals, VFD 13 terminals) default terminals hidden; simple <=6 pin devices default shown
    const contactor = DEVICE_PEDIA_CATALOG.find((e) => e.id === 'contactor-ac')!
    const vfd = DEVICE_PEDIA_CATALOG.find((e) => e.id === 'vfd-general')!
    const pushButton = DEVICE_PEDIA_CATALOG.find((e) => e.id === 'push-button-sb')!
    expect(shouldDefaultShowPediaTerminals(contactor)).toBe(false)
    expect(shouldDefaultShowPediaTerminals(vfd)).toBe(false)
    expect(shouldDefaultShowPediaTerminals(pushButton)).toBe(true)

    // Ensure camera pose uses live explodedCenterOffset directly without double-multiplying explosionRatio
    const pediaVpSrc = fs.readFileSync(
      path.resolve(__dirname, '../../../packages/scene-3d/src/viewport/device-pedia-viewport.ts'),
      'utf-8',
    )
    expect(pediaVpSrc).not.toContain('explodedCenterOffset.x * explosionRatio')
  })

  it('D8: anchors A-04 water tower & pool probes S1-S4 exactly to sight-tube threshold graduations', () => {
    expect(A04_LEVEL_PROBE_SPECS).toHaveLength(4)
    const byId = new Map(A04_LEVEL_PROBE_SPECS.map((s) => [s.sensorId, s]))

    const s1 = byId.get('sensor_s1_tower_high')!
    const s2 = byId.get('sensor_s2_tower_low')!
    const s3 = byId.get('sensor_s3_pool_high')!
    const s4 = byId.get('sensor_s4_pool_low')!

    // Tower sight glass spans [0.17, 0.41] (height 0.24): S1 @ 0.85, S2 @ 0.30
    expect(s1.thresholdLevel01).toBe(0.85)
    expect(s1.probeY).toBeCloseTo(0.17 + 0.24 * 0.85, 5)
    expect(s2.thresholdLevel01).toBe(0.3)
    expect(s2.probeY).toBeCloseTo(0.17 + 0.24 * 0.3, 5)
    expect(s1.tubeX).toBe(s2.tubeX)
    expect(s1.tubeZ).toBe(s2.tubeZ)

    // Reservoir sight glass spans [0.01, 0.21] (height 0.20): S3 @ 0.85, S4 @ 0.20
    expect(s3.thresholdLevel01).toBe(0.85)
    expect(s3.probeY).toBeCloseTo(0.01 + 0.2 * 0.85, 5)
    expect(s4.thresholdLevel01).toBe(0.2)
    expect(s4.probeY).toBeCloseTo(0.01 + 0.2 * 0.2, 5)
    expect(s3.tubeX).toBe(s4.tubeX)
    expect(s3.tubeZ).toBe(s4.tubeZ)
  })
})
