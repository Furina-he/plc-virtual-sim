import type { WireInstance } from '@plc-sim/core'
import type { GuidedNextWireHint } from '../guidance/guidance-engine'
import type { SerializedCircuitSnapshot } from '../worker/sim-protocol'

export interface SchematicPopoutSyncState {
  readonly sceneId: string
  readonly theme: 'light' | 'dark'
  readonly showCurrentFlow: boolean
  readonly activeInteractionMode: 'wire' | 'probe' | 'fault' | 'inspect'
  readonly wires: readonly WireInstance[]
  readonly simSnap: SerializedCircuitSnapshot | null
  readonly highlightedComponentId: string | null
  readonly selectedWireId?: string | null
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
  | { readonly type: 'wire_click'; readonly wireId: string }
  | { readonly type: 'wire_remove'; readonly wireId: string }
  | { readonly type: 'wire_hover'; readonly wireId: string | null }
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

/**
 * Computes a semantic content signature for pop-out schematic sync payloads.
 * Deliberately excludes high-frequency clock fields (`tick`, `simTimeSeconds`, `solverTimeUs`,
 * `upiHeader`) so steady-state 30 Hz simulation frames emit zero redundant IPC traffic.
 */
export function computePopoutPayloadSignature(state: SchematicPopoutSyncState): string {
  const wiresSig = state.wires
    .map(
      (w) =>
        `${w.id}:${w.fromComponentId}:${w.fromTerminalId}-${w.toComponentId}:${w.toTerminalId}:${w.color}:${w.screwTightened ? 1 : 0}:${w.fromScrewTightened === false ? 0 : 1}:${w.toScrewTightened === false ? 0 : 1}:${w.labelTube ?? ''}`,
    )
    .join(',')

  let simSig = 'null'
  const snap = state.simSnap
  if (snap) {
    const breakers = Object.values(snap.breakers)
      .map((b) => `${b.id}:${b.closed ? 1 : 0}:${b.tripped ? 1 : 0}`)
      .join(',')
    const contactors = Object.values(snap.contactors)
      .map((c) => `${c.id}:${c.energized ? 1 : 0}`)
      .join(',')
    const timers = Object.values(snap.timers)
      .map((t) => `${t.id}:${t.energized ? 1 : 0}:${t.timedOut ? 1 : 0}`)
      .join(',')
    const thermals = Object.values(snap.thermalRelays)
      .map((fr) => `${fr.id}:${fr.tripped ? 1 : 0}`)
      .join(',')
    const lamps = Object.values(snap.lamps)
      .map((l) => `${l.id}:${l.lit ? 1 : 0}`)
      .join(',')
    const switches = Object.entries(snap.switchesPressed)
      .map(([id, pressed]) => `${id}:${pressed ? 1 : 0}`)
      .join(',')
    const motors = Object.values(snap.motors)
      .map((m) => `${m.id}:${Math.abs(m.rpm) > 20 ? Math.sign(m.rpm) : 0}:${Math.round(m.rpm / 25)}:${m.bridge}`)
      .join(',')
    const vfds = Object.values(snap.vfds)
      .map((v) => `${v.id}:${v.powered ? 1 : 0}:${Math.round(v.outputFreqHz * 2)}`)
      .join(',')
    const flowSig = state.showCurrentFlow
      ? `e=${snap.energizedNodeIds.join(',')}|i=${Object.values(snap.wires)
          .filter((w) => Math.abs(w.currentRmsA) > 0.015)
          .map((w) => w.id)
          .join(',')}`
      : ''
    simSig =
      `${snap.mainPowerEnergized ? 1 : 0}|${snap.shortCircuitDetected ? 1 : 0}|` +
      `${breakers}|${contactors}|${timers}|${thermals}|${lamps}|${switches}|${motors}|${vfds}|${flowSig}`
  }

  const hintSig = state.nextWireHint
    ? `${state.nextWireHint.wireId}:${state.nextWireHint.fromKey}:${state.nextWireHint.toKey}`
    : ''

  return [
    state.sceneId,
    state.theme,
    state.showCurrentFlow ? '1' : '0',
    state.activeInteractionMode,
    state.highlightedComponentId ?? '',
    state.selectedWireId ?? '',
    state.hoveredTerminalKey ?? '',
    state.wiringStartKey ?? '',
    state.dmmRedKey ?? '',
    state.dmmBlackKey ?? '',
    hintSig,
    state.antiSpoilerLocked ? '1' : '0',
    state.wrongWireIds.join(','),
    (state.mountedComponentIds ?? []).join(','),
    state.canUndo ? '1' : '0',
    state.canRedo ? '1' : '0',
    state.statusBanner ?? '',
    wiresSig,
    simSig,
  ].join('#')
}

export interface PopoutSyncControllerOptions {
  readonly minIntervalMs?: number
  readonly publish?: (state: SchematicPopoutSyncState) => void
  readonly now?: () => number
}

export interface PopoutSyncController {
  /** Deduplicated and throttled (`<= 10 Hz` by default) state sync with trailing flush. */
  sync(state: SchematicPopoutSyncState): boolean
  /** Immediately pushes state regardless of throttle or signature (used for `request_state`). */
  pushNow(state: SchematicPopoutSyncState): void
  reset(): void
  dispose(): void
}

export function createPopoutSyncController(
  options: PopoutSyncControllerOptions = {},
): PopoutSyncController {
  const minIntervalMs = options.minIntervalMs ?? 100
  const publish = options.publish ?? publishSchematicState
  const now = options.now ?? (() => Date.now())

  let lastPublishedSignature: string | null = null
  let lastPublishMs = -Infinity
  let pendingState: SchematicPopoutSyncState | null = null
  let pendingSignature: string | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const clearPendingTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  const flushNow = (state: SchematicPopoutSyncState, signature: string): void => {
    clearPendingTimer()
    pendingState = null
    pendingSignature = null
    lastPublishedSignature = signature
    lastPublishMs = now()
    publish(state)
  }

  return {
    sync(state) {
      const signature = computePopoutPayloadSignature(state)
      if (signature === lastPublishedSignature && pendingState === null) {
        return false
      }
      if (signature === pendingSignature) {
        return false
      }

      const elapsed = now() - lastPublishMs
      if (elapsed >= minIntervalMs) {
        flushNow(state, signature)
        return true
      }

      pendingState = state
      pendingSignature = signature
      if (timer === null) {
        const waitMs = Math.max(1, minIntervalMs - elapsed)
        timer = setTimeout(() => {
          timer = null
          const next = pendingState
          const nextSig = pendingSignature
          pendingState = null
          pendingSignature = null
          if (!next || nextSig === null || nextSig === lastPublishedSignature) return
          lastPublishedSignature = nextSig
          lastPublishMs = now()
          publish(next)
        }, waitMs)
      }
      return false
    },

    pushNow(state) {
      const signature = computePopoutPayloadSignature(state)
      flushNow(state, signature)
    },

    reset() {
      clearPendingTimer()
      lastPublishedSignature = null
      lastPublishMs = -Infinity
      pendingState = null
      pendingSignature = null
    },

    dispose() {
      clearPendingTimer()
      pendingState = null
      pendingSignature = null
    },
  }
}
