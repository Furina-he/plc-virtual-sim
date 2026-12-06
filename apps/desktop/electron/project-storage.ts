import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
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
  type PlcProject,
  type WiringMode,
} from '@plc-sim/core'

/**
 * Atomic `.plcproj` persistence backed by `@plc-sim/core` Zod schema validation
 * and forward migration chain (`schemaVersion`), plus atomic `.autosave.json`
 * session draft storage under Electron `userData`.
 */

export const AUTOSAVE_FILENAME = '.autosave.json'
export const CURRENT_AUTOSAVE_SCHEMA_VERSION = 1

export type AutosaveEntryMode = 'guided' | 'autonomous' | 'demo' | 'troubleshoot'

export interface AutosaveDraftRecord {
  readonly schemaVersion: number
  readonly sceneId: string
  readonly title: string
  readonly wiringMode: WiringMode
  readonly entryMode: AutosaveEntryMode
  readonly wireCount: number
  readonly completedSteps: number
  readonly totalSteps: number
  readonly updatedAtIso: string
  readonly filePath?: string | null
  readonly projectSnapshot: PlcProject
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

function normalizeAutosaveEntryMode(raw: unknown): AutosaveEntryMode {
  return raw === 'autonomous' || raw === 'demo' || raw === 'troubleshoot' ? raw : 'guided'
}

export function saveAutosaveDraft(
  userDataDir: string,
  draft: Omit<AutosaveDraftRecord, 'schemaVersion'> & { readonly schemaVersion?: number },
): AutosaveDraftRecord {
  const validatedProject = PlcProjectSchema.parse(draft.projectSnapshot)
  const normalized: AutosaveDraftRecord = {
    schemaVersion: CURRENT_AUTOSAVE_SCHEMA_VERSION,
    sceneId: typeof draft.sceneId === 'string' && draft.sceneId ? draft.sceneId : validatedProject.sceneId,
    title: typeof draft.title === 'string' && draft.title ? draft.title : validatedProject.name,
    wiringMode: draft.wiringMode === 'SOFT_IO_MAPPING' ? 'SOFT_IO_MAPPING' : 'FULL_CABINET_WIRING',
    entryMode: normalizeAutosaveEntryMode(draft.entryMode),
    wireCount: Number.isFinite(draft.wireCount) ? Math.max(0, Math.round(draft.wireCount)) : validatedProject.wires.length,
    completedSteps: Number.isFinite(draft.completedSteps) ? Math.max(0, Math.round(draft.completedSteps)) : 0,
    totalSteps: Number.isFinite(draft.totalSteps) ? Math.max(1, Math.round(draft.totalSteps)) : 5,
    updatedAtIso:
      typeof draft.updatedAtIso === 'string' && draft.updatedAtIso
        ? draft.updatedAtIso
        : new Date().toISOString(),
    filePath: typeof draft.filePath === 'string' ? draft.filePath : null,
    projectSnapshot: validatedProject,
  }
  const filePath = resolveAutosaveFilePath(userDataDir)
  writeJsonAtomic(filePath, `${JSON.stringify(normalized, null, 2)}\n`)
  return normalized
}

export function loadAutosaveDraft(userDataDir: string): AutosaveLoadResult {
  const filePath = resolveAutosaveFilePath(userDataDir)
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
    const draft: AutosaveDraftRecord = {
      schemaVersion: CURRENT_AUTOSAVE_SCHEMA_VERSION,
      sceneId: obj.sceneId,
      title: obj.title,
      wiringMode: obj.wiringMode === 'SOFT_IO_MAPPING' ? 'SOFT_IO_MAPPING' : 'FULL_CABINET_WIRING',
      entryMode: normalizeAutosaveEntryMode(obj.entryMode),
      wireCount:
        typeof obj.wireCount === 'number' && Number.isFinite(obj.wireCount)
          ? Math.max(0, Math.round(obj.wireCount))
          : migratedProject.wires.length,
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
