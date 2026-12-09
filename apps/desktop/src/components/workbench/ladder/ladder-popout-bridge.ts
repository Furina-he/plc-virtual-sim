import type {
  CabinetComponentLike,
  CabinetWireEndpointLike,
  IoMappingEntry,
  PlcBrand,
  PlcProgramMode,
  PlcTargetProfile,
  SceneSignalPort,
  WiringMode,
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
  readonly wiringMode?: WiringMode
  readonly ports: readonly SceneSignalPort[]
  readonly ioMappings: readonly IoMappingEntry[]
  readonly cabinetWires?: readonly CabinetWireEndpointLike[]
  readonly cabinetComponents?: readonly CabinetComponentLike[]
  readonly source: string
  /** Exact source currently running inside SoftPlc so popout pauses power-flow on undownloaded edits. */
  readonly runningSource?: string
  /** Normalized source version explicitly downloaded & run by the student for the active mode. */
  readonly savedDownloadedSource?: string | null
  /** Normalized source version that passed automated self-check for the active mode. */
  readonly savedSelfCheckPassedSource?: string | null
  readonly externalPlcActive: boolean
  readonly builtinPlcRunning: boolean
  readonly watch: Readonly<Record<string, TagValue>> | null
  readonly lastSelfCheck?: LadderSelfCheckResult | null
}

export type LadderDownloadAckResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string }

export interface LadderPopoutActionAck {
  readonly __ladderAck: true
  readonly requestId: string
  readonly actionType: 'download_and_run'
  readonly result: LadderDownloadAckResult
}

export type LadderPopoutAction =
  | { readonly type: 'request_state' }
  | { readonly type: 'change_mode'; readonly mode: PlcProgramMode }
  | { readonly type: 'save_program'; readonly mode: PlcProgramMode; readonly source: string }
  | { readonly type: 'download_and_run'; readonly source: string; readonly requestId?: string }
  | { readonly type: 'stop_builtin' }
  | { readonly type: 'reset_scene' }
  | { readonly type: 'restore_demo' }
  | { readonly type: 'run_self_check'; readonly source: string }
  | {
      readonly type: 'report_self_check_result'
      readonly mode: PlcProgramMode
      readonly source: string
      readonly passed: boolean
    }
  | { readonly type: 'switch_to_builtin' }

const CHANNEL_NAME = 'plc-sim-ladder-sync'
let nextAckSeq = 1

function isActionAck(payload: unknown): payload is LadderPopoutActionAck {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    (payload as { __ladderAck?: unknown }).__ladderAck === true &&
    typeof (payload as { requestId?: unknown }).requestId === 'string'
  )
}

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

export function publishLadderDownloadAck(
  requestId: string,
  result: LadderDownloadAckResult,
): void {
  const ack: LadderPopoutActionAck = {
    __ladderAck: true,
    requestId,
    actionType: 'download_and_run',
    result,
  }
  if (typeof window !== 'undefined' && window.plcDesktop?.ladder) {
    void window.plcDesktop.ladder.syncState(ack)
    return
  }
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(CHANNEL_NAME)
    ch.postMessage({ kind: 'ack', payload: ack })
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

export function subscribeLadderActionAcks(
  handler: (ack: LadderPopoutActionAck) => void,
): () => void {
  if (typeof window !== 'undefined' && window.plcDesktop?.ladder) {
    return window.plcDesktop.ladder.onState((payload) => {
      if (isActionAck(payload)) {
        handler(payload)
      }
    })
  }
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(CHANNEL_NAME)
    ch.onmessage = (evt: MessageEvent) => {
      const msg = evt.data as { kind?: string; payload?: unknown } | null
      if ((msg?.kind === 'ack' || msg?.kind === 'state') && isActionAck(msg.payload)) {
        handler(msg.payload)
      }
    }
    return () => ch.close()
  }
  return () => {}
}

/**
 * Dispatches `download_and_run` to the main workbench window and waits for the real
 * `SimWorker` acknowledgement instead of optimistically returning `{ ok: true }`.
 */
export function requestPopoutDownloadAndRun(
  source: string,
  options: { readonly timeoutMs?: number } = {},
): Promise<LadderDownloadAckResult> {
  const timeoutMs = options.timeoutMs ?? 4000
  const requestId = `dl-${Date.now()}-${nextAckSeq++}`

  return new Promise<LadderDownloadAckResult>((resolve) => {
    let settled = false
    const finish = (res: LadderDownloadAckResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      unsub()
      resolve(res)
    }

    const unsub = subscribeLadderActionAcks((ack) => {
      if (ack.requestId === requestId && ack.actionType === 'download_and_run') {
        finish(ack.result)
      }
    })

    const timer = setTimeout(() => {
      finish({ ok: false, error: '主窗口未响应下载请求（可能已离开实训或关闭）' })
    }, timeoutMs)

    if (typeof window !== 'undefined' && window.plcDesktop?.ladder) {
      void window.plcDesktop.ladder
        .sendAction({ type: 'download_and_run', source, requestId })
        .then((sent) => {
          if (sent && typeof sent === 'object' && 'ok' in sent && sent.ok === false) {
            finish({ ok: false, error: '主窗口不可用，下载未执行' })
          }
        })
        .catch(() => {
          finish({ ok: false, error: '无法连接主窗口下载通道' })
        })
      return
    }

    if (typeof BroadcastChannel !== 'undefined') {
      sendLadderPopoutAction({ type: 'download_and_run', source, requestId })
      return
    }

    finish({ ok: false, error: '跨窗口通信通道不可用' })
  })
}

export function subscribeLadderState(
  handler: (state: LadderPopoutSyncState) => void,
): () => void {
  if (typeof window !== 'undefined' && window.plcDesktop?.ladder) {
    return window.plcDesktop.ladder.onState((payload) => {
      if (isActionAck(payload)) return
      handler(payload as LadderPopoutSyncState)
    })
  }
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(CHANNEL_NAME)
    ch.onmessage = (evt: MessageEvent) => {
      const msg = evt.data as { kind?: string; payload?: unknown } | null
      if (msg?.kind === 'state' && msg.payload && !isActionAck(msg.payload)) {
        handler(msg.payload as LadderPopoutSyncState)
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
