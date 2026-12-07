import type {
  IoMappingEntry,
  PlcBrand,
  PlcProgramMode,
  PlcTargetProfile,
  SceneSignalPort,
} from '@plc-sim/core'
import type { TagValue } from '@plc-sim/plc-runtime'
import type {
  BenchmarkAutomationSceneId,
  LadderSelfCheckResult,
} from '@plc-sim/sim-worker'

export interface LadderPopoutSyncState {
  readonly sceneId: BenchmarkAutomationSceneId
  readonly theme: 'light' | 'dark'
  readonly mode: PlcProgramMode
  readonly brand: PlcBrand
  readonly targetProfile: PlcTargetProfile
  readonly ports: readonly SceneSignalPort[]
  readonly ioMappings: readonly IoMappingEntry[]
  readonly source: string
  readonly externalPlcActive: boolean
  readonly builtinPlcRunning: boolean
  readonly watch: Readonly<Record<string, TagValue>> | null
  readonly lastSelfCheck?: LadderSelfCheckResult | null
}

export type LadderPopoutAction =
  | { readonly type: 'request_state' }
  | { readonly type: 'change_mode'; readonly mode: PlcProgramMode }
  | { readonly type: 'save_program'; readonly mode: PlcProgramMode; readonly source: string }
  | { readonly type: 'download_and_run'; readonly source: string }
  | { readonly type: 'stop_builtin' }
  | { readonly type: 'reset_scene' }
  | { readonly type: 'restore_demo' }
  | { readonly type: 'run_self_check'; readonly source: string }
  | { readonly type: 'switch_to_builtin' }

const CHANNEL_NAME = 'plc-sim-ladder-sync'

export function publishLadderState(state: LadderPopoutSyncState): void {
  if (typeof window !== 'undefined' && window.plcDesktop?.ladder) {
    void window.plcDesktop.ladder.syncState(state)
    return
  }
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(CHANNEL_NAME)
    ch.postMessage({ kind: 'state', payload: state })
    ch.close()
  }
}

export function sendLadderPopoutAction(action: LadderPopoutAction): void {
  if (typeof window !== 'undefined' && window.plcDesktop?.ladder) {
    void window.plcDesktop.ladder.sendAction(action)
    return
  }
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(CHANNEL_NAME)
    ch.postMessage({ kind: 'action', payload: action })
    ch.close()
  }
}

export function subscribeLadderState(
  handler: (state: LadderPopoutSyncState) => void,
): () => void {
  if (typeof window !== 'undefined' && window.plcDesktop?.ladder) {
    return window.plcDesktop.ladder.onState((payload) => {
      handler(payload as LadderPopoutSyncState)
    })
  }
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(CHANNEL_NAME)
    ch.onmessage = (evt: MessageEvent) => {
      const msg = evt.data as { kind?: string; payload?: LadderPopoutSyncState } | null
      if (msg?.kind === 'state' && msg.payload) {
        handler(msg.payload)
      }
    }
    return () => ch.close()
  }
  return () => {}
}

export function subscribeLadderActions(
  handler: (action: LadderPopoutAction) => void,
): () => void {
  if (typeof window !== 'undefined' && window.plcDesktop?.ladder) {
    return window.plcDesktop.ladder.onAction((payload) => {
      handler(payload as LadderPopoutAction)
    })
  }
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(CHANNEL_NAME)
    ch.onmessage = (evt: MessageEvent) => {
      const msg = evt.data as { kind?: string; payload?: LadderPopoutAction } | null
      if (msg?.kind === 'action' && msg.payload) {
        handler(msg.payload)
      }
    }
    return () => ch.close()
  }
  return () => {}
}
