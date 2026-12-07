import { create } from 'zustand'
import { temporal } from 'zundo'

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

export function resetLadderHistory(sessionKey: string, initialSource: string): void {
  const temporalApi = useLadderHistoryStore.temporal.getState()
  temporalApi.pause()
  useLadderHistoryStore.getState().resetSession(sessionKey, initialSource)
  temporalApi.clear()
  temporalApi.resume()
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
