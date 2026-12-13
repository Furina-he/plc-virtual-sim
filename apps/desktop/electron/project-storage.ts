import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import {
  CURRENT_PLCPROJ_SCHEMA_VERSION,
  migratePlcProject,
  PlcProjectSchema,
  resolveSavedLadderSourceForMode,
  withoutLadderDraftMode,
  type PlcProject,
  type WiringMode,
} from '@plc-sim/core'

/**
 * Atomic `.plcproj` persistence backed by `@plc-sim/core` Zod schema validation
 * and forward migration chain (`schemaVersion`), plus atomic `.autosave.json`
 * session draft storage under Electron `userData`.
 */

export const AUTOSAVE_FILENAME = '.autosave.json'
export const AUTOSAVE_DRAFTS_DIRNAME = '.autosave-drafts'
export const CURRENT_AUTOSAVE_SCHEMA_VERSION = 1

export type AutosaveEntryMode = 'guided' | 'autonomous' | 'demo' | 'troubleshoot'
export type AutosavePlcProgramMode = 'demo' | 'guided' | 'autonomous'

export interface AutosaveDraftRecord {
  readonly schemaVersion: number
  readonly sceneId: string
  readonly title: string
  readonly wiringMode: WiringMode
  readonly entryMode: AutosaveEntryMode
  readonly plcProgramMode?: AutosavePlcProgramMode
  readonly wireCount: number
  readonly targetWireCount?: number
  readonly completedSteps: number
  readonly totalSteps: number
  readonly updatedAtIso: string
  readonly filePath?: string | null
  readonly hasSavedLadderProgram?: boolean
  readonly hasCustomParameters?: boolean
  readonly projectSnapshot: PlcProject
}

export type AutosaveDraftSummary = Omit<AutosaveDraftRecord, 'projectSnapshot' | 'schemaVersion'> & {
  readonly modeKey: string
}

export interface AutosaveLoadResult {
  readonly draft: AutosaveDraftRecord | null
  readonly corrupted?: boolean
  readonly reason?: string
}

export function createStarterPlcProject(
  sceneId: string,
  name: string,
  wiringMode: WiringMode = 'SOFT_IO_MAPPING',
): PlcProject {
  return PlcProjectSchema.parse({
    schemaVersion: CURRENT_PLCPROJ_SCHEMA_VERSION,
    projectId: randomUUID(),
    name,
    sceneId,
    wiringMode,
    driver: 'BUILTIN_IEC',
    components: [],
    wires: [],
    ioMappings: [],
    faults: [],
  })
}

function writeJsonAtomic(filePath: string, payload: string): void {
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true })
  const tmpPath = `${filePath}.${randomUUID()}.tmp`
  try {
    writeFileSync(tmpPath, payload, 'utf-8')
    renameSync(tmpPath, filePath)
  } catch (err) {
    try {
      unlinkSync(tmpPath)
    } catch {
      // ignore cleanup error
    }
    throw err
  }
}

export function savePlcProjectFile(filePath: string, project: PlcProject): PlcProject {
  const validated = PlcProjectSchema.parse(project)
  const payload = `${JSON.stringify(validated, null, 2)}\n`
  writeJsonAtomic(filePath, payload)
  return validated
}

export function loadPlcProjectFile(filePath: string): PlcProject {
  const rawText = readFileSync(filePath, 'utf-8')
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    throw new Error('plcproj_invalid_json')
  }
  return migratePlcProject(parsed)
}

export function resolveAutosaveFilePath(userDataDir: string): string {
  return join(userDataDir, AUTOSAVE_FILENAME)
}

export function resolveAutosaveDraftsDir(userDataDir: string): string {
  return join(userDataDir, AUTOSAVE_DRAFTS_DIRNAME)
}

function sanitizeDraftSlotToken(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'default'
}

export function resolveDraftModeKey(draft: {
  readonly sceneId: string
  readonly entryMode: AutosaveEntryMode
  readonly plcProgramMode?: AutosavePlcProgramMode
  readonly projectSnapshot?: PlcProject
}): string {
  if (draft.sceneId.startsWith('A-')) {
    if (draft.plcProgramMode) {
      return draft.plcProgramMode
    }
    // Legacy `.autosave.json` migration: older versions recorded `entryMode: 'guided'` even
    // after the student switched to autonomous coding inside the editor. Infer the real
    // mode from `projectSnapshot.plcPrograms[sceneId]` before falling back to `entryMode`.
    const prog = draft.projectSnapshot?.plcPrograms?.[draft.sceneId]
    if (prog) {
      const hasAuto = Boolean(resolveSavedLadderSourceForMode(prog, 'autonomous'))
      const hasGuided = Boolean(resolveSavedLadderSourceForMode(prog, 'guided'))
      if (prog.mode === 'autonomous' || (hasAuto && !hasGuided)) {
        return 'autonomous'
      }
      if (prog.mode === 'guided' || hasGuided) {
        return 'guided'
      }
    }
  }
  return draft.entryMode
}

export function resolveScopedAutosaveFilePath(
  userDataDir: string,
  sceneId: string,
  modeKey: string,
): string {
  const safeScene = sanitizeDraftSlotToken(sceneId)
  const safeMode = sanitizeDraftSlotToken(modeKey)
  return join(resolveAutosaveDraftsDir(userDataDir), `${safeScene}__${safeMode}.json`)
}

function normalizeAutosaveEntryMode(raw: unknown): AutosaveEntryMode {
  return raw === 'autonomous' || raw === 'demo' || raw === 'troubleshoot' ? raw : 'guided'
}

function normalizeAutosavePlcProgramMode(raw: unknown): AutosavePlcProgramMode | undefined {
  return raw === 'demo' || raw === 'guided' || raw === 'autonomous' ? raw : undefined
}

export function detectHasSavedLadderProgram(
  project: PlcProject,
  sceneId: string,
  modeKey: string,
): boolean {
  if (!sceneId.startsWith('A-')) return false
  if (modeKey !== 'guided' && modeKey !== 'autonomous') return false
  return Boolean(resolveSavedLadderSourceForMode(project.plcPrograms?.[sceneId], modeKey))
}

function preserveLegacyPrograms(userDataDir: string, draft: AutosaveDraftRecord, skipMode?: string): void {
  const { sceneId, projectSnapshot } = draft
  if (!sceneId.startsWith('A-') || !projectSnapshot.plcPrograms?.[sceneId]) return
  for (const mode of ['guided', 'autonomous'] as const) {
    if (mode === skipMode || !detectHasSavedLadderProgram(projectSnapshot, sceneId, mode)) continue
    const path = resolveScopedAutosaveFilePath(userDataDir, sceneId, mode)
    if (existsSync(path)) continue
    const scoped = {
      ...draft,
      entryMode: mode,
      plcProgramMode: mode,
      completedSteps: resolveDraftModeKey(draft) === mode ? draft.completedSteps : 0,
      hasSavedLadderProgram: true,
      projectSnapshot: { ...projectSnapshot, entryMode: mode },
    }
    writeJsonAtomic(path, `${JSON.stringify(scoped, null, 2)}\n`)
  }
}

export function saveAutosaveDraft(
  userDataDir: string,
  draft: Omit<AutosaveDraftRecord, 'schemaVersion'> & { readonly schemaVersion?: number },
): AutosaveDraftRecord | null {
  const validatedProject = PlcProjectSchema.parse(draft.projectSnapshot)
  const normalizedPlcMode = normalizeAutosavePlcProgramMode(draft.plcProgramMode)
  const normalizedTargetWires =
    typeof draft.targetWireCount === 'number' && Number.isFinite(draft.targetWireCount)
      ? Math.max(0, Math.round(draft.targetWireCount))
      : undefined
  const normalizedSceneId =
    typeof draft.sceneId === 'string' && draft.sceneId ? draft.sceneId : validatedProject.sceneId
  const normalizedEntryMode = normalizeAutosaveEntryMode(draft.entryMode)
  const modeKey = resolveDraftModeKey({
    sceneId: normalizedSceneId,
    entryMode: normalizedEntryMode,
    projectSnapshot: validatedProject,
    ...(normalizedPlcMode ? { plcProgramMode: normalizedPlcMode } : {}),
  })
  const hasSavedLadderProgram = detectHasSavedLadderProgram(
    validatedProject,
    normalizedSceneId,
    modeKey,
  )
  if (!hasSavedLadderProgram && normalizedSceneId.startsWith('A-') && (modeKey === 'guided' || modeKey === 'autonomous')) {
    const existing = loadScopedAutosaveDraft(userDataDir, normalizedSceneId, modeKey)
    if (existing.draft?.hasSavedLadderProgram) return null
    if (existing.corrupted) throw new Error(existing.reason ?? 'autosave_read_failed')
  }
  const normalized: AutosaveDraftRecord = {
    schemaVersion: CURRENT_AUTOSAVE_SCHEMA_VERSION,
    sceneId: normalizedSceneId,
    title: typeof draft.title === 'string' && draft.title ? draft.title : validatedProject.name,
    wiringMode: draft.wiringMode === 'SOFT_IO_MAPPING' ? 'SOFT_IO_MAPPING' : 'FULL_CABINET_WIRING',
    entryMode: normalizedEntryMode,
    ...(normalizedPlcMode ? { plcProgramMode: normalizedPlcMode } : {}),
    wireCount: Number.isFinite(draft.wireCount) ? Math.max(0, Math.round(draft.wireCount)) : validatedProject.wires.length,
    ...(normalizedTargetWires !== undefined ? { targetWireCount: normalizedTargetWires } : {}),
    completedSteps: Number.isFinite(draft.completedSteps) ? Math.max(0, Math.round(draft.completedSteps)) : 0,
    totalSteps: Number.isFinite(draft.totalSteps) ? Math.max(1, Math.round(draft.totalSteps)) : 5,
    updatedAtIso:
      typeof draft.updatedAtIso === 'string' && draft.updatedAtIso
        ? draft.updatedAtIso
        : new Date().toISOString(),
    filePath: typeof draft.filePath === 'string' ? draft.filePath : null,
    ...(hasSavedLadderProgram ? { hasSavedLadderProgram: true } : {}),
    ...(draft.hasCustomParameters === true ? { hasCustomParameters: true } : {}),
    projectSnapshot: validatedProject,
  }
  const serialized = `${JSON.stringify(normalized, null, 2)}\n`
  const previous = loadAutosaveDraft(userDataDir).draft
  if (previous) preserveLegacyPrograms(userDataDir, previous, previous.sceneId === normalizedSceneId ? modeKey : undefined)
  writeJsonAtomic(resolveAutosaveFilePath(userDataDir), serialized)
  writeJsonAtomic(resolveScopedAutosaveFilePath(userDataDir, normalized.sceneId, modeKey), serialized)
  return normalized
}

function loadAutosaveRecordFromPath(filePath: string): AutosaveLoadResult {
  if (!existsSync(filePath)) {
    return { draft: null }
  }

  let rawText: string
  try {
    rawText = readFileSync(filePath, 'utf-8')
  } catch (err) {
    return {
      draft: null,
      corrupted: true,
      reason: err instanceof Error ? err.message : 'autosave_read_failed',
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    quarantineCorruptAutosave(filePath)
    return { draft: null, corrupted: true, reason: 'autosave_invalid_json' }
  }

  if (!parsed || typeof parsed !== 'object') {
    quarantineCorruptAutosave(filePath)
    return { draft: null, corrupted: true, reason: 'autosave_invalid_envelope' }
  }

  const obj = parsed as Record<string, unknown>
  if (typeof obj.sceneId !== 'string' || typeof obj.title !== 'string' || !obj.projectSnapshot) {
    quarantineCorruptAutosave(filePath)
    return { draft: null, corrupted: true, reason: 'autosave_missing_required_fields' }
  }

  try {
    const migratedProject = migratePlcProject(obj.projectSnapshot)
    const plcMode = normalizeAutosavePlcProgramMode(obj.plcProgramMode)
    const targetWireCount =
      typeof obj.targetWireCount === 'number' && Number.isFinite(obj.targetWireCount)
        ? Math.max(0, Math.round(obj.targetWireCount))
        : undefined
    const entryMode = normalizeAutosaveEntryMode(obj.entryMode)
    const modeKey = resolveDraftModeKey({
      sceneId: obj.sceneId,
      entryMode,
      ...(plcMode ? { plcProgramMode: plcMode } : {}),
      projectSnapshot: migratedProject,
    })
    const inferredPlcMode: AutosavePlcProgramMode | undefined =
      plcMode ??
      (obj.sceneId.startsWith('A-') &&
      (modeKey === 'demo' || modeKey === 'guided' || modeKey === 'autonomous')
        ? modeKey
        : undefined)
    const hasSavedLadderProgram = detectHasSavedLadderProgram(
      migratedProject,
      obj.sceneId,
      modeKey,
    )
    const hasCustomParameters =
      obj.hasCustomParameters === true ||
      (obj.sceneId.startsWith('A-') && migratedProject.driver !== 'BUILTIN_IEC')
    const draft: AutosaveDraftRecord = {
      schemaVersion: CURRENT_AUTOSAVE_SCHEMA_VERSION,
      sceneId: obj.sceneId,
      title: obj.title,
      wiringMode: obj.wiringMode === 'SOFT_IO_MAPPING' ? 'SOFT_IO_MAPPING' : 'FULL_CABINET_WIRING',
      entryMode:
        inferredPlcMode === 'autonomous' && !plcMode ? 'autonomous' : entryMode,
      ...(inferredPlcMode ? { plcProgramMode: inferredPlcMode } : {}),
      wireCount:
        typeof obj.wireCount === 'number' && Number.isFinite(obj.wireCount)
          ? Math.max(0, Math.round(obj.wireCount))
          : migratedProject.wires.length,
      ...(targetWireCount !== undefined ? { targetWireCount } : {}),
      completedSteps:
        typeof obj.completedSteps === 'number' && Number.isFinite(obj.completedSteps)
          ? Math.max(0, Math.round(obj.completedSteps))
          : 0,
      totalSteps:
        typeof obj.totalSteps === 'number' && Number.isFinite(obj.totalSteps)
          ? Math.max(1, Math.round(obj.totalSteps))
          : 5,
      updatedAtIso:
        typeof obj.updatedAtIso === 'string' && obj.updatedAtIso
          ? obj.updatedAtIso
          : new Date().toISOString(),
      filePath: typeof obj.filePath === 'string' ? obj.filePath : null,
      ...(hasSavedLadderProgram ? { hasSavedLadderProgram: true } : {}),
      ...(hasCustomParameters ? { hasCustomParameters: true } : {}),
      projectSnapshot: migratedProject,
    }
    return { draft }
  } catch (err) {
    quarantineCorruptAutosave(filePath)
    return {
      draft: null,
      corrupted: true,
      reason: err instanceof Error ? err.message : 'autosave_invalid_project',
    }
  }
}

export function loadAutosaveDraft(userDataDir: string): AutosaveLoadResult {
  return loadAutosaveRecordFromPath(resolveAutosaveFilePath(userDataDir))
}

export function loadScopedAutosaveDraft(
  userDataDir: string,
  sceneId: string,
  modeKey: string,
): AutosaveLoadResult {
  const direct = loadAutosaveRecordFromPath(
    resolveScopedAutosaveFilePath(userDataDir, sceneId, modeKey),
  )
  if (direct.draft) return direct
  // Back-compat fallback: if only legacy `.autosave.json` exists, match EITHER its resolved
  // modeKey OR any coding mode (`guided` / `autonomous`) whose actual program lives inside
  // `projectSnapshot.plcPrograms[sceneId]` so legacy autonomous drafts are never overwritten.
  const legacy = loadAutosaveDraft(userDataDir)
  if (legacy.draft && legacy.draft.sceneId === sceneId) {
    const resolvedLegacyMode = resolveDraftModeKey(legacy.draft)
    const matchesSavedCodingProgram =
      (modeKey === 'guided' || modeKey === 'autonomous') &&
      detectHasSavedLadderProgram(legacy.draft.projectSnapshot, sceneId, modeKey)
    if (resolvedLegacyMode === modeKey || matchesSavedCodingProgram) {
      if (modeKey === 'guided' || modeKey === 'autonomous') {
        return {
          draft: {
            ...legacy.draft,
            entryMode: modeKey,
            plcProgramMode: modeKey,
            ...(matchesSavedCodingProgram ? { hasSavedLadderProgram: true } : {}),
          },
        }
      }
      return legacy
    }
  }
  return direct
}

export function listAutosaveDraftSummaries(userDataDir: string): AutosaveDraftSummary[] {
  const dir = resolveAutosaveDraftsDir(userDataDir)
  const out = new Map<string, AutosaveDraftSummary>()
  const pushSummary = (draft: AutosaveDraftRecord, explicitModeKey?: string): void => {
    const modeKey = explicitModeKey ?? resolveDraftModeKey(draft)
    const mapKey = `${draft.sceneId}::${modeKey}`
    const prev = out.get(mapKey)
    if (prev && prev.updatedAtIso >= draft.updatedAtIso) return
    const { projectSnapshot: _snap, schemaVersion: _ver, ...rest } = draft
    const hasSavedLadder = detectHasSavedLadderProgram(draft.projectSnapshot, draft.sceneId, modeKey)
    out.set(mapKey, {
      ...rest,
      modeKey,
      ...(modeKey === 'demo' || modeKey === 'guided' || modeKey === 'autonomous'
        ? { plcProgramMode: modeKey }
        : {}),
      ...(hasSavedLadder ? { hasSavedLadderProgram: true } : {}),
    })
  }
  if (existsSync(dir)) {
    try {
      for (const name of readdirSync(dir)) {
        if (!name.endsWith('.json')) continue
        const res = loadAutosaveRecordFromPath(join(dir, name))
        if (res.draft) pushSummary(res.draft)
      }
    } catch {
      // ignore directory listing failure
    }
  }
  const latest = loadAutosaveDraft(userDataDir)
  if (latest.draft) {
    pushSummary(latest.draft)
    // Legacy `.autosave.json` migration: also expose any saved guided/autonomous mode present
    // inside `projectSnapshot.plcPrograms[sceneId]` when no newer scoped file exists for it.
    if (latest.draft.sceneId.startsWith('A-')) {
      for (const candidateMode of ['guided', 'autonomous'] as const) {
        if (!out.has(`${latest.draft.sceneId}::${candidateMode}`) &&
          detectHasSavedLadderProgram(latest.draft.projectSnapshot, latest.draft.sceneId, candidateMode)) {
          pushSummary(latest.draft, candidateMode)
        }
      }
    }
  }
  return Array.from(out.values()).sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso))
}

export function clearScopedAutosaveDraft(
  userDataDir: string,
  sceneId: string,
  modeKey: string,
): boolean {
  const filePath = resolveScopedAutosaveFilePath(userDataDir, sceneId, modeKey)
  let cleared = false
  const latest = loadAutosaveDraft(userDataDir).draft
  const current = latest?.sceneId === sceneId ? latest : null
  if (current) preserveLegacyPrograms(userDataDir, current, modeKey)
  if (sceneId.startsWith('A-') && (modeKey === 'guided' || modeKey === 'autonomous')) {
    const removeEmbeddedProgram = (path: string, draft: AutosaveDraftRecord) => {
      const projectSnapshot = withoutLadderDraftMode(draft.projectSnapshot, modeKey)
      if (projectSnapshot === draft.projectSnapshot) return
      writeJsonAtomic(path, `${JSON.stringify({ ...draft, projectSnapshot }, null, 2)}\n`)
      cleared = true
    }
    for (const other of ['demo', modeKey === 'guided' ? 'autonomous' : 'guided']) {
      const path = resolveScopedAutosaveFilePath(userDataDir, sceneId, other)
      const sibling = loadAutosaveRecordFromPath(path).draft
      if (sibling?.sceneId === sceneId) removeEmbeddedProgram(path, sibling)
    }
    if (current && resolveDraftModeKey(current) !== modeKey) {
      removeEmbeddedProgram(resolveAutosaveFilePath(userDataDir), current)
    }
  }
  if (existsSync(filePath)) {
    unlinkSync(filePath)
    cleared = true
  }
  if (current && resolveDraftModeKey(current) === modeKey) {
    unlinkSync(resolveAutosaveFilePath(userDataDir))
    cleared = true
  }
  return cleared
}

export function clearAutosaveDraft(userDataDir: string): boolean {
  const filePath = resolveAutosaveFilePath(userDataDir)
  if (!existsSync(filePath)) return false
  try {
    unlinkSync(filePath)
    return true
  } catch {
    return false
  }
}

function quarantineCorruptAutosave(filePath: string): void {
  try {
    const corruptPath = `${filePath}.corrupt`
    renameSync(filePath, corruptPath)
  } catch {
    try {
      unlinkSync(filePath)
    } catch {
      // ignore cleanup failure
    }
  }
}
