import { create } from 'zustand'
import { temporal } from 'zundo'
import { upsertScenePlcProgram, type PlcProgramMode, type PlcProject } from '@plc-sim/core'

/**
 * Isolated `zundo` undo/redo history store for the built-in Ladder Editor (`feature-plc-editor.md` §6.2).
 * Completely separate from `useTopologyHistoryStore` (3D wiring/component edits) so
 * `Ctrl+Z / Ctrl+Y` inside the `ladder` scope never rolls back 3D cabinet wiring and vice versa.
 */
interface LadderHistorySnapshot {
  readonly source: string
}

interface LadderHistoryState extends LadderHistorySnapshot {
  readonly sessionKey: string
  setSource(nextSource: string): void
  resetSession(sessionKey: string, initialSource: string): void
}

export const useLadderHistoryStore = create<LadderHistoryState>()(
  temporal(
    (set) => ({
      sessionKey: '',
      source: '',
      setSource: (source) => set({ source }),
      resetSession: (sessionKey, source) => set({ sessionKey, source }),
    }),
    {
      limit: 80,
      partialize: (state): LadderHistorySnapshot => ({ source: state.source }),
      equality: (past, current) => past.source === current.source,
    },
  ),
)

export interface LadderSessionDraft {
  readonly source: string
  readonly dirty: boolean
}

const sessionDrafts = new Map<string, LadderSessionDraft>()
const passedSelfCheckSourceBySession = new Map<string, string>()

export function normalizeLadderSourceForCompare(source: string): string {
  return source.replace(/\r\n/g, '\n').trim()
}

export function getLadderSelfCheckPassedSource(sessionKey: string): string | null {
  return passedSelfCheckSourceBySession.get(sessionKey) ?? null
}

export function setLadderSelfCheckPassedSource(
  sessionKey: string,
  source: string | null,
): void {
  if (!source) {
    passedSelfCheckSourceBySession.delete(sessionKey)
  } else {
    passedSelfCheckSourceBySession.set(sessionKey, normalizeLadderSourceForCompare(source))
  }
}

export function getLadderSessionDraft(sessionKey: string): LadderSessionDraft | undefined {
  return sessionDrafts.get(sessionKey)
}

export function setLadderSessionDraft(sessionKey: string, draft: LadderSessionDraft): void {
  sessionDrafts.set(sessionKey, draft)
}

export function clearLadderSessionDraft(sessionKey: string): void {
  sessionDrafts.delete(sessionKey)
}

export function clearLadderSessionDraftsForScope(scopePrefix: string): void {
  const prefix = `${scopePrefix}::`
  for (const key of Array.from(sessionDrafts.keys())) {
    if (key.startsWith(prefix)) {
      sessionDrafts.delete(key)
    }
  }
  for (const key of Array.from(passedSelfCheckSourceBySession.keys())) {
    if (key.startsWith(prefix)) {
      passedSelfCheckSourceBySession.delete(key)
    }
  }
}

export function clearAllLadderSessionDrafts(): void {
  sessionDrafts.clear()
  passedSelfCheckSourceBySession.clear()
}

export interface ScopedLadderDraftEntry {
  readonly sessionKey: string
  readonly sceneId: string
  readonly mode: PlcProgramMode
  readonly source: string
  readonly dirty: boolean
}

export function listLadderSessionDraftsForScope(scopePrefix: string): ScopedLadderDraftEntry[] {
  const prefix = `${scopePrefix}::`
  const out: ScopedLadderDraftEntry[] = []
  for (const [sessionKey, draft] of sessionDrafts.entries()) {
    if (!sessionKey.startsWith(prefix)) continue
    const rest = sessionKey.slice(prefix.length)
    const sepIdx = rest.lastIndexOf(':')
    if (sepIdx <= 0) continue
    const sceneId = rest.slice(0, sepIdx)
    const rawMode = rest.slice(sepIdx + 1)
    if (rawMode !== 'guided' && rawMode !== 'autonomous') continue
    out.push({
      sessionKey,
      sceneId,
      mode: rawMode,
      source: draft.source,
      dirty: draft.dirty,
    })
  }
  return out
}

/**
 * Merges any in-memory ladder editor drafts for the active project session into
 * `project.plcPrograms` so topbar Save / Save As and scene switches never lose
 * freshly edited or compiled ladder programs even before an explicit "暂存" click.
 */
export function mergeActiveLadderDraftsIntoProject(
  project: PlcProject,
  scopePrefix: string,
  nowIso = new Date().toISOString(),
): { readonly project: PlcProject; readonly mergedCount: number } {
  const drafts = listLadderSessionDraftsForScope(scopePrefix)
  if (drafts.length === 0) {
    return { project, mergedCount: 0 }
  }
  let nextPrograms = project.plcPrograms
  let mergedCount = 0
  for (const d of drafts) {
    if (!d.source.trim()) continue
    nextPrograms = upsertScenePlcProgram(nextPrograms, d.sceneId, d.mode, d.source, nowIso)
    mergedCount += 1
  }
  if (mergedCount === 0) {
    return { project, mergedCount: 0 }
  }
  return {
    project: {
      ...project,
      plcPrograms: nextPrograms,
    },
    mergedCount,
  }
}

export function resetLadderHistory(sessionKey: string, initialSource: string): void {
  const temporalApi = useLadderHistoryStore.temporal.getState()
  temporalApi.pause()
  useLadderHistoryStore.getState().resetSession(sessionKey, initialSource)
  temporalApi.clear()
  temporalApi.resume()
}

/**
 * Preserves existing undo/redo stacks when `LadderEditorView` remounts for the exact same
 * session & source (e.g. after collapsing and re-expanding the bottom dock).
 */
export function ensureLadderHistorySession(sessionKey: string, currentSource: string): void {
  const cur = useLadderHistoryStore.getState()
  if (cur.sessionKey === sessionKey && cur.source === currentSource) {
    return
  }
  resetLadderHistory(sessionKey, currentSource)
}

export function pushLadderHistorySource(nextSource: string): void {
  useLadderHistoryStore.getState().setSource(nextSource)
}

export function undoLadderHistory(): string | null {
  const temporalApi = useLadderHistoryStore.temporal.getState()
  if (temporalApi.pastStates.length === 0) return null
  temporalApi.undo(1)
  return useLadderHistoryStore.getState().source
}

export function redoLadderHistory(): string | null {
  const temporalApi = useLadderHistoryStore.temporal.getState()
  if (temporalApi.futureStates.length === 0) return null
  temporalApi.redo(1)
  return useLadderHistoryStore.getState().source
}

export function getLadderHistoryCounts(): { readonly undoCount: number; readonly redoCount: number } {
  const { pastStates, futureStates } = useLadderHistoryStore.temporal.getState()
  return { undoCount: pastStates.length, redoCount: futureStates.length }
}
