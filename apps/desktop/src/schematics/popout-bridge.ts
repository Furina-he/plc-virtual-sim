import type { WireInstance } from '@plc-sim/core'
import type { GuidedNextWireHint } from '../guidance/guidance-engine'
import type { SerializedCircuitSnapshot } from '../worker/sim-protocol'

export interface SchematicPopoutSyncState {
  readonly sceneId: string
  readonly theme: 'light' | 'dark'
  readonly fontScale: '1' | '1.25'
  readonly showCurrentFlow: boolean
  readonly activeInteractionMode: 'wire' | 'probe' | 'fault' | 'inspect'
  readonly wires: readonly WireInstance[]
  readonly simSnap: SerializedCircuitSnapshot | null
  readonly highlightedComponentId: string | null
  readonly hoveredTerminalKey: string | null
  readonly wiringStartKey: string | null
  readonly dmmRedKey: string | null
  readonly dmmBlackKey: string | null
  readonly nextWireHint: GuidedNextWireHint | null
  readonly antiSpoilerLocked: boolean
  readonly wrongWireIds: readonly string[]
  readonly mountedComponentIds?: readonly string[]
  readonly canUndo?: boolean
  readonly canRedo?: boolean
  readonly statusBanner?: string | null
}

export type SchematicPopoutAction =
  | {
      readonly type: 'terminal_click'
      readonly componentId: string
      readonly terminalId: string
      readonly shiftKey: boolean
    }
  | { readonly type: 'hover_device'; readonly componentId: string | null }
  | { readonly type: 'hover_terminal'; readonly terminalKey: string | null }
  | { readonly type: 'focus_device'; readonly componentId: string }
  | { readonly type: 'toggle_current_flow' }
  | { readonly type: 'undo' }
  | { readonly type: 'redo' }
  | { readonly type: 'request_state' }

const CHANNEL_NAME = 'plc-sim-schematic-sync'

/**
 * Publishes schematic state from the main workbench to the independent pop-out window.
 * Uses Electron IPC when available, and BroadcastChannel as browser/test fallback.
 */
export function publishSchematicState(state: SchematicPopoutSyncState): void {
  if (typeof window !== 'undefined' && window.plcDesktop?.schematic) {
    void window.plcDesktop.schematic.syncState(state)
    return
  }
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(CHANNEL_NAME)
    ch.postMessage({ kind: 'state', payload: state })
    ch.close()
  }
}

/**
 * Sends a user interaction action from the pop-out schematic window back to the main workbench,
 * so every wiring/probing action still executes strictly through the single SimWorker contract.
 */
export function sendSchematicPopoutAction(action: SchematicPopoutAction): void {
  if (typeof window !== 'undefined' && window.plcDesktop?.schematic) {
    void window.plcDesktop.schematic.sendAction(action)
    return
  }
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(CHANNEL_NAME)
    ch.postMessage({ kind: 'action', payload: action })
    ch.close()
  }
}

export function subscribeSchematicState(
  handler: (state: SchematicPopoutSyncState) => void,
): () => void {
  if (typeof window !== 'undefined' && window.plcDesktop?.schematic) {
    return window.plcDesktop.schematic.onState((payload) => {
      handler(payload as SchematicPopoutSyncState)
    })
  }
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(CHANNEL_NAME)
    ch.onmessage = (evt: MessageEvent) => {
      const msg = evt.data as { kind?: string; payload?: SchematicPopoutSyncState } | null
      if (msg?.kind === 'state' && msg.payload) {
        handler(msg.payload)
      }
    }
    return () => ch.close()
  }
  return () => {}
}

export function subscribeSchematicActions(
  handler: (action: SchematicPopoutAction) => void,
): () => void {
  if (typeof window !== 'undefined' && window.plcDesktop?.schematic) {
    return window.plcDesktop.schematic.onAction((payload) => {
      handler(payload as SchematicPopoutAction)
    })
  }
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(CHANNEL_NAME)
    ch.onmessage = (evt: MessageEvent) => {
      const msg = evt.data as { kind?: string; payload?: SchematicPopoutAction } | null
      if (msg?.kind === 'action' && msg.payload) {
        handler(msg.payload)
      }
    }
    return () => ch.close()
  }
  return () => {}
}
