import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CURRENT_PLCPROJ_SCHEMA_VERSION, resolveSavedLadderSourceForMode, type PlcProject } from '@plc-sim/core'
import {
  AUTOSAVE_DRAFTS_DIRNAME,
  AUTOSAVE_FILENAME,
  clearAutosaveDraft,
  clearScopedAutosaveDraft,
  createStarterPlcProject,
  listAutosaveDraftSummaries,
  loadAutosaveDraft,
  loadPlcProjectFile,
  loadScopedAutosaveDraft,
  resolveAutosaveFilePath,
  saveAutosaveDraft,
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
          kind: 'LOOSE_TERMINAL',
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
    expect(starter.schemaVersion).toBe(CURRENT_PLCPROJ_SCHEMA_VERSION)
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

describe('R8b-2: Atomic userData .autosave.json session draft storage', () => {
  it.each(['guided', 'autonomous'] as const)('restarts only %s when a legacy session contains both programs', (mode) => {
    const dir = mkdtempSync(join(tmpdir(), 'plc-sim-shared-draft-'))
    tempDirs.push(dir)
    const project = createStarterPlcProject('A-20', '自动装箱')
    const updatedAtIso = '2026-12-09T10:00:00.000Z'
    const byMode = { guided: '|btn_start| (?)', autonomous: '|btn_stop| (lamp_run)' }
    const record = {
      mode: 'guided', source: byMode.guided, byMode, updatedAtIso, guidedBackup: '旧引导原稿',
      progressByMode: { guided: { downloadedSource: byMode.guided }, autonomous: { downloadedSource: byMode.autonomous } },
    }
    writeFileSync(resolveAutosaveFilePath(dir), JSON.stringify({
      sceneId: project.sceneId, title: project.name, entryMode: 'guided', updatedAtIso,
      projectSnapshot: { ...project, plcPrograms: { 'A-20': record } },
    }))
    const other = mode === 'guided' ? 'autonomous' : 'guided'
    expect(clearScopedAutosaveDraft(dir, project.sceneId, mode)).toBe(true)
    expect(loadScopedAutosaveDraft(dir, project.sceneId, mode).draft).toBeNull()
    const retained = loadScopedAutosaveDraft(dir, project.sceneId, other).draft!
    const program = retained.projectSnapshot.plcPrograms?.[project.sceneId]
    expect(resolveSavedLadderSourceForMode(program, other)).toBe(byMode[other])
    expect(resolveSavedLadderSourceForMode(program, mode)).toBeNull()
    expect(program?.progressByMode).toEqual({ [other]: record.progressByMode[other] })
    expect(program?.guidedBackup).toBe(other === 'guided' ? record.guidedBackup : undefined)
    saveAutosaveDraft(dir, retained)
    expect(listAutosaveDraftSummaries(dir).map((draft) => draft.modeKey)).toEqual([other])
    expect(loadScopedAutosaveDraft(dir, project.sceneId, mode).draft).toBeNull()
  })

  it('keeps a legacy program across a course change without replacing an independent draft', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plc-sim-legacy-switch-'))
    tempDirs.push(dir)
    const project = createStarterPlcProject('A-13', '邮件分拣')
    const updatedAtIso = '2026-12-09T10:00:00.000Z'
    const draft = {
      sceneId: project.sceneId, title: project.name, wiringMode: project.wiringMode, wireCount: 0,
      entryMode: 'autonomous' as const, completedSteps: 2, totalSteps: 4, updatedAtIso,
    }
    const saved = saveAutosaveDraft(dir, {
      ...draft, plcProgramMode: 'autonomous',
      projectSnapshot: { ...project, plcPrograms: { 'A-13': { mode: 'autonomous', source: 'independent', updatedAtIso } } },
    })
    const record = { mode: 'guided', source: 'answers', byMode: { guided: 'answers', autonomous: 'old' }, updatedAtIso }
    writeFileSync(resolveAutosaveFilePath(dir), JSON.stringify({
      ...draft, entryMode: 'guided', updatedAtIso: '2026-12-09T12:00:00.000Z',
      projectSnapshot: { ...project, plcPrograms: { 'A-13': record } },
    }))
    const next = createStarterPlcProject('A-20', '自动装箱')
    saveAutosaveDraft(dir, { ...draft, sceneId: next.sceneId, title: next.name, projectSnapshot: next })
    expect(loadAutosaveDraft(dir).draft?.sceneId).toBe(next.sceneId)
    expect(loadScopedAutosaveDraft(dir, project.sceneId, 'autonomous').draft).toEqual(saved)
    expect(loadScopedAutosaveDraft(dir, project.sceneId, 'guided').draft?.projectSnapshot.plcPrograms?.['A-13']).toEqual(record)
  })

  it.each(['guided', 'autonomous'] as const)('preserves the saved %s ladder on blank entry until an explicit restart', (mode) => {
    const dir = mkdtempSync(join(tmpdir(), 'plc-sim-protected-ladder-'))
    tempDirs.push(dir)
    const base = createStarterPlcProject('A-20', '自动装箱')
    const updatedAtIso = '2026-12-09T10:00:00.000Z'
    const blank = {
      sceneId: base.sceneId, title: base.name, wiringMode: base.wiringMode, entryMode: mode,
      plcProgramMode: mode, wireCount: 0, completedSteps: 0, totalSteps: 4, updatedAtIso, filePath: null, projectSnapshot: base,
    }
    const source = 'PROGRAM Main\nVAR\nEND_VAR\nLADDER\n  |btn_start| (?);\nEND_LADDER\nEND_PROGRAM'
    const saved = saveAutosaveDraft(dir, {
      ...blank, completedSteps: 2,
      projectSnapshot: { ...base, plcPrograms: { 'A-20': { mode, source, updatedAtIso } } },
    })
    expect(saved?.hasSavedLadderProgram).toBe(true)
    expect(saveAutosaveDraft(dir, blank)).toBeNull()
    expect(loadScopedAutosaveDraft(dir, base.sceneId, mode).draft).toEqual(saved)
    expect(loadAutosaveDraft(dir).draft).toEqual(saved)
    expect(clearScopedAutosaveDraft(dir, base.sceneId, mode)).toBe(true)
    expect(saveAutosaveDraft(dir, blank)?.completedSteps).toBe(0)
    expect(loadScopedAutosaveDraft(dir, base.sceneId, mode).draft?.hasSavedLadderProgram).toBeUndefined()
  })

  it('writes atomically, reloads losslessly, quarantines corrupted drafts, and clears cleanly', () => {
    const userDataDir = mkdtempSync(join(tmpdir(), 'plc-autosave-test-'))
    tempDirs.push(userDataDir)

    expect(loadAutosaveDraft(userDataDir)).toEqual({ draft: null })

    const project = createStarterPlcProject('E-01', '三相异步电动机自锁控制实训', 'FULL_CABINET_WIRING')
    const saved = saveAutosaveDraft(userDataDir, {
      sceneId: 'E-01',
      title: '三相异步电动机自锁控制实训',
      wiringMode: 'FULL_CABINET_WIRING',
      entryMode: 'guided',
      wireCount: 3,
      completedSteps: 2,
      totalSteps: 5,
      updatedAtIso: '2026-12-06T12:00:00.000Z',
      filePath: null,
      projectSnapshot: project,
    })

    // Zero leftover `.tmp` files after atomic rename (both legacy `.autosave.json` and per-slot dir exist)
    expect(readdirSync(userDataDir).sort()).toEqual([AUTOSAVE_DRAFTS_DIRNAME, AUTOSAVE_FILENAME])

    const loaded = loadAutosaveDraft(userDataDir)
    expect(loaded.corrupted).toBeUndefined()
    expect(loaded.draft).toEqual(saved)

    // Corrupt JSON on disk -> falls back gracefully with corrupted=true and quarantines file
    writeFileSync(resolveAutosaveFilePath(userDataDir), '{"sceneId":"E-01", truncated', 'utf-8')
    const corruptJsonRes = loadAutosaveDraft(userDataDir)
    expect(corruptJsonRes.draft).toBeNull()
    expect(corruptJsonRes.corrupted).toBe(true)
    expect(corruptJsonRes.reason).toBe('autosave_invalid_json')
    expect(loadAutosaveDraft(userDataDir)).toEqual({ draft: null })

    // Corrupt project schema -> falls back gracefully
    writeFileSync(
      resolveAutosaveFilePath(userDataDir),
      JSON.stringify({
        sceneId: 'E-01',
        title: 'Bad Draft',
        projectSnapshot: { schemaVersion: 99 },
      }),
      'utf-8',
    )
    const badSchemaRes = loadAutosaveDraft(userDataDir)
    expect(badSchemaRes.draft).toBeNull()
    expect(badSchemaRes.corrupted).toBe(true)

    // Save again and verify clearAutosaveDraft removes it cleanly
    saveAutosaveDraft(userDataDir, {
      sceneId: 'E-01',
      title: '三相异步电动机自锁控制实训',
      wiringMode: 'FULL_CABINET_WIRING',
      entryMode: 'guided',
      wireCount: 0,
      completedSteps: 0,
      totalSteps: 5,
      updatedAtIso: '2026-12-06T12:05:00.000Z',
      projectSnapshot: project,
    })
    expect(clearAutosaveDraft(userDataDir)).toBe(true)
    expect(clearAutosaveDraft(userDataDir)).toBe(false)
    expect(loadAutosaveDraft(userDataDir)).toEqual({ draft: null })
  })

  it('persists independent per-(course, mode) drafts across scene switches and supports targeted clear', () => {
    const userDataDir = mkdtempSync(join(tmpdir(), 'plc-sim-scoped-autosave-'))
    const e02Proj = {
      ...createStarterPlcProject('E-02', '三相异步电动机点动控制实训', 'FULL_CABINET_WIRING'),
      wires: [
        {
          id: 'w1',
          fromComponentId: 'src',
          fromTerminalId: 'L1',
          toComponentId: 'qf1',
          toTerminalId: 'L1',
          color: 'L1_YELLOW' as const,
          crossSectionMm2: 2.5 as const,
          ferrule: 'PIN' as const,
          screwTightened: true,
          waypoints: [],
        },
      ],
    }
    const e03Proj = createStarterPlcProject('E-03', '三相异步电动机顺序启动控制实训', 'FULL_CABINET_WIRING')

    saveAutosaveDraft(userDataDir, {
      sceneId: 'E-02',
      title: e02Proj.name,
      wiringMode: 'FULL_CABINET_WIRING',
      entryMode: 'guided',
      wireCount: 1,
      targetWireCount: 16,
      completedSteps: 1,
      totalSteps: 5,
      updatedAtIso: '2026-12-09T01:00:00.000Z',
      projectSnapshot: e02Proj,
    })
    saveAutosaveDraft(userDataDir, {
      sceneId: 'E-03',
      title: e03Proj.name,
      wiringMode: 'FULL_CABINET_WIRING',
      entryMode: 'guided',
      wireCount: 0,
      targetWireCount: 40,
      completedSteps: 1,
      totalSteps: 5,
      updatedAtIso: '2026-12-09T01:05:00.000Z',
      projectSnapshot: e03Proj,
    })

    // Visiting E-03 must NOT destroy E-02's 1-wire guided draft
    const e02Restored = loadScopedAutosaveDraft(userDataDir, 'E-02', 'guided')
    expect(e02Restored.draft?.projectSnapshot.wires).toHaveLength(1)
    expect(e02Restored.draft?.targetWireCount).toBe(16)

    const summaries = listAutosaveDraftSummaries(userDataDir)
    expect(summaries.map((s) => `${s.sceneId}:${s.modeKey}`)).toEqual(['E-03:guided', 'E-02:guided'])

    // Clearing E-02 guided draft leaves E-03 untouched
    expect(clearScopedAutosaveDraft(userDataDir, 'E-02', 'guided')).toBe(true)
    expect(loadScopedAutosaveDraft(userDataDir, 'E-02', 'guided').draft).toBeNull()
    expect(loadScopedAutosaveDraft(userDataDir, 'E-03', 'guided').draft?.sceneId).toBe('E-03')
  })

  it('R2-P1-2 & R2-P1-3: migrates legacy .autosave.json with entryMode=guided storing an autonomous ladder program and tracks non-builtin driver customization', () => {
    const userDataDir = mkdtempSync(join(tmpdir(), 'plc-sim-legacy-migrate-'))
    tempDirs.push(userDataDir)

    const baseA04 = createStarterPlcProject('A-04', '液体混合装置控制实训', 'SOFT_IO_MAPPING')
    const savedAutonomousSource = `PROGRAM Main\nVAR\nEND_VAR\nLADDER\n  (* 自主混合逻辑 *)\n  LD I0.0\n  OUT Q0.0\nEND_LADDER\nEND_PROGRAM\n`
    const legacySnapshot: PlcProject = {
      ...baseA04,
      driver: 'SIEMENS_S7_TCP',
      plcPrograms: {
        'A-04': {
          mode: 'autonomous',
          source: savedAutonomousSource,
          updatedAtIso: '2026-12-08T10:00:00.000Z',
        },
      },
    }

    // Write a pure legacy `.autosave.json` (no autosave-drafts dir, entryMode='guided', no plcProgramMode)
    writeFileSync(
      resolveAutosaveFilePath(userDataDir),
      JSON.stringify({
        sceneId: 'A-04',
        title: legacySnapshot.name,
        wiringMode: 'SOFT_IO_MAPPING',
        entryMode: 'guided',
        wireCount: 0,
        completedSteps: 2,
        totalSteps: 4,
        updatedAtIso: '2026-12-08T10:00:00.000Z',
        filePath: null,
        projectSnapshot: legacySnapshot,
      }),
      'utf-8',
    )

    const summaries = listAutosaveDraftSummaries(userDataDir)
    const autoSummary = summaries.find((s) => s.sceneId === 'A-04' && s.modeKey === 'autonomous')
    expect(autoSummary).toBeDefined()
    expect(autoSummary?.hasSavedLadderProgram).toBe(true)
    expect(autoSummary?.hasCustomParameters).toBe(true)

    const restored = loadScopedAutosaveDraft(userDataDir, 'A-04', 'autonomous')
    expect(restored.draft?.plcProgramMode).toBe('autonomous')
    expect(restored.draft?.projectSnapshot.plcPrograms?.['A-04']?.source).toBe(savedAutonomousSource)
  })
})
