import {
  decodeHmiRegDeltaFrame,
  decodeIoCycleFrame,
  encodeHmiRegDeltaFrame,
  encodeIoCycleFrame,
  formatSidecarDiagnostic,
  UPI_AI_COUNT,
  UPI_AO_COUNT,
  UPI_DI_BYTES,
  UPI_DO_BYTES,
  UPI_HMI_COUNT,
  type HmiRegisterEntry,
  type IPlcBridgeAdapter,
  type PlcConnectionState,
  type PlcDriverKind,
  type PlcFreezeCause,
  type Port102ProbeSummary,
  type SidecarConnectionEvent,
  type SidecarConnectionStage,
  type SidecarDiagnosticCode,
  type SidecarFirstErrorRecord,
  type SidecarHandshakeConfig,
} from '@plc-sim/core'

export interface PlcBridgeSessionSnapshot {
  readonly driver: PlcDriverKind
  readonly state: PlcConnectionState
  readonly sessionEpoch: number
  readonly diagnosticCode: SidecarDiagnosticCode
  readonly diagnosticDetail?: string
  readonly diagnosticMessage: string
  readonly requiresAdminForPortRelease: boolean
  readonly missedCycles: number
  readonly lastRttUs: number
  readonly p95RttUs: number
  readonly lastExchangeTick: number
  readonly syncedCycleCount: number
  readonly syncedRunCycleCount?: number
  readonly currentStage?: SidecarConnectionStage
  readonly failureStage?: SidecarConnectionStage
  readonly freezeCause?: PlcFreezeCause
  readonly firstError?: SidecarFirstErrorRecord
  readonly handshakeDurationMs?: number
  readonly port102Probe?: Port102ProbeSummary
  readonly cycleIntervalMs?: number
  readonly watchdogTimeoutMs?: number
  readonly freezeElapsedMs?: number
}

export interface PlcBridgeSessionHooks {
  readonly readOutgoingIo: () => { readonly diBytes: Uint8Array; readonly aiValues: Int16Array; readonly tick: number }
  readonly applyIncomingIo: (doBytes: Uint8Array, aoValues: Int16Array, rttUs: number, plcRunning: boolean) => void
  readonly drainOutgoingHmiDeltas: () => readonly HmiRegisterEntry[]
  readonly applyIncomingHmiDeltas: (entries: readonly HmiRegisterEntry[]) => void
  readonly onFreezeOutputs: (reason: SidecarDiagnosticCode) => void
  readonly onStateChange?: (snap: PlcBridgeSessionSnapshot) => void
}

/**
 * Manages a single epoch-fenced external PLC communication session (`PlcBridgeSession`)
 * inside `SimWorker`. Enforces:
 *  - Honest 3-state semantics: Configured / BridgeReady (CPU STOP) / PlcRunSynced (RUN)
 *  - Monotonic `sessionEpoch` fencing (stale packets silently dropped)
 *  - 3 consecutive missed 20ms cycles (60ms) or socket drop -> immediate `DisconnectedFrozen`
 *    with all DO/AO zeroed
 *  - Bidirectional 0x01 IO_CYCLE_FRAME & 0x02 HMI_REG_DELTA_FRAME exchange with p95 RTT tracking
 */
export class PlcBridgeSession {
  private readonly hooks: PlcBridgeSessionHooks
  private adapter: IPlcBridgeAdapter | null = null
  private driver: PlcDriverKind = 'BUILTIN_IEC'
  private state: PlcConnectionState = 'Configured'
  private sessionEpoch = 0
  private diagnosticCode: SidecarDiagnosticCode = 'ok'
  private diagnosticDetail?: string
  private requiresAdminForPortRelease = false
  private missedCycles = 0
  private lastRttUs = 0
  private lastExchangeTick = 0
  private syncedCycleCount = 0
  private syncedRunCycleCount = 0
  private currentStage: SidecarConnectionStage = 'idle'
  private failureStage?: SidecarConnectionStage
  private freezeCause: PlcFreezeCause = 'none'
  private firstError?: SidecarFirstErrorRecord
  private handshakeDurationMs?: number
  private port102Probe?: Port102ProbeSummary
  private freezeElapsedMs?: number
  private connectStartedAtMs = 0
  private readonly rttSamplesUs: number[] = []
  private inFlightEpoch: number | null = null
  private inFlightStartedAtMs = 0
  private cycleTimer: ReturnType<typeof setInterval> | null = null
  private lastSyncTimeMs = 0
  private lastHandshakeConfig: Omit<SidecarHandshakeConfig, 'sessionEpoch'> | null = null
  private lastAutoStartLoop = true
  private cycleIntervalMs = 20
  private watchdogTimeoutMs = 60
  private initialSyncWatchdogMs = 60
  private hasHmiBindings = true
  private hmiPollDividerCount = 0

  private getActiveWatchdogLimitMs(): number {
    const steadyLimit = Math.max(60, this.watchdogTimeoutMs, this.cycleIntervalMs * 3)
    // Keep the initial warm-up window active until the first REAL RUN-state I/O sync completes
    // (BridgeReady / CPU STOP zero-heartbeat cycles must NOT consume this protection).
    return this.syncedRunCycleCount === 0
      ? Math.max(steadyLimit, this.initialSyncWatchdogMs)
      : steadyLimit
  }

  constructor(hooks: PlcBridgeSessionHooks) {
    this.hooks = hooks
  }

  getSnapshot(): PlcBridgeSessionSnapshot {
    const effectiveWatchdogMs = this.getActiveWatchdogLimitMs()
    return {
      driver: this.driver,
      state: this.state,
      sessionEpoch: this.sessionEpoch,
      diagnosticCode: this.diagnosticCode,
      ...(this.diagnosticDetail ? { diagnosticDetail: this.diagnosticDetail } : {}),
      diagnosticMessage: formatSidecarDiagnostic({
        code: this.diagnosticCode,
        detail: this.diagnosticDetail,
        requiresAdminForPortRelease: this.requiresAdminForPortRelease,
        failureStage: this.failureStage,
        rawError: this.firstError?.rawError,
        freezeCause: this.freezeCause,
        port102Probe: this.port102Probe,
        missedCycles: this.missedCycles,
        watchdogTimeoutMs: effectiveWatchdogMs,
        cycleIntervalMs: this.cycleIntervalMs,
        freezeElapsedMs: this.freezeElapsedMs,
      }),
      requiresAdminForPortRelease: this.requiresAdminForPortRelease,
      missedCycles: this.missedCycles,
      lastRttUs: this.lastRttUs,
      p95RttUs: this.computeP95RttUs(),
      lastExchangeTick: this.lastExchangeTick,
      syncedCycleCount: this.syncedCycleCount,
      syncedRunCycleCount: this.syncedRunCycleCount,
      currentStage: this.currentStage,
      ...(this.failureStage ? { failureStage: this.failureStage } : {}),
      freezeCause: this.freezeCause,
      ...(this.firstError ? { firstError: this.firstError } : {}),
      ...(this.handshakeDurationMs !== undefined
        ? { handshakeDurationMs: this.handshakeDurationMs }
        : {}),
      ...(this.port102Probe ? { port102Probe: this.port102Probe } : {}),
      cycleIntervalMs: this.cycleIntervalMs,
      watchdogTimeoutMs: effectiveWatchdogMs,
      ...(this.freezeElapsedMs !== undefined ? { freezeElapsedMs: this.freezeElapsedMs } : {}),
    }
  }

  private recordFirstErrorIfUnset(
    stage: SidecarConnectionStage,
    code: SidecarDiagnosticCode,
    rawError: string,
    detail?: string,
    elapsedMs?: number,
  ): void {
    if (this.firstError !== undefined) return
    this.firstError = {
      stage,
      code,
      rawError,
      ...(detail ? { detail } : {}),
      timestampIso: new Date().toISOString(),
      ...(elapsedMs !== undefined ? { elapsedMs } : {}),
    }
  }

  private computeP95RttUs(): number {
    if (this.rttSamplesUs.length === 0) return 0
    const sorted = [...this.rttSamplesUs].sort((a, b) => a - b)
    const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)
    return sorted[idx] ?? 0
  }

  private recordRtt(rttUs: number): void {
    this.lastRttUs = Math.max(0, Math.round(rttUs))
    this.rttSamplesUs.push(this.lastRttUs)
    if (this.rttSamplesUs.length > 200) {
      this.rttSamplesUs.shift()
    }
  }

  private notify(): void {
    this.hooks.onStateChange?.(this.getSnapshot())
  }

  get isExternalActive(): boolean {
    return (
      this.driver !== 'BUILTIN_IEC' &&
      this.adapter !== null &&
      (this.state === 'BridgeReady' || this.state === 'PlcRunSynced')
    )
  }

  get currentEpoch(): number {
    return this.sessionEpoch
  }

  get currentDriver(): PlcDriverKind {
    return this.driver
  }

  get currentState(): PlcConnectionState {
    return this.state
  }

  bumpEpoch(): number {
    this.sessionEpoch += 1
    return this.sessionEpoch
  }

  /**
   * Connects the session to an `IPlcBridgeAdapter` (LoopbackMockPlcAdapter or
   * WebSocketPlcBridgeAdapter) with a freshly incremented `sessionEpoch`.
   */
  async connect(
    adapter: IPlcBridgeAdapter,
    config: Omit<SidecarHandshakeConfig, 'sessionEpoch'>,
    options?: {
      readonly autoStartLoop?: boolean
      readonly watchdogTimeoutMs?: number
      readonly initialSyncWatchdogMs?: number
    },
  ): Promise<SidecarConnectionEvent> {
    this.stopCycleLoop()
    if (this.adapter && this.adapter !== adapter) {
      await this.adapter.disconnect().catch(() => {})
    }

    const epoch = this.bumpEpoch()
    this.inFlightEpoch = null
    this.inFlightStartedAtMs = 0
    this.adapter = adapter
    this.driver = config.driver
    this.lastHandshakeConfig = { ...config }
    this.lastAutoStartLoop = options?.autoStartLoop !== false
    const effectiveInterval = Math.max(10, config.cycleIntervalMs || 20)
    this.cycleIntervalMs = effectiveInterval
    this.watchdogTimeoutMs = Math.max(
      60,
      options?.watchdogTimeoutMs ?? effectiveInterval * 3,
    )
    this.initialSyncWatchdogMs = Math.max(
      this.watchdogTimeoutMs,
      options?.initialSyncWatchdogMs ?? this.watchdogTimeoutMs,
    )
    this.hasHmiBindings =
      config.hmiBindings === undefined ? true : config.hmiBindings.length > 0
    this.hmiPollDividerCount = 0
    this.missedCycles = 0
    this.rttSamplesUs.length = 0
    this.lastRttUs = 0
    this.syncedCycleCount = 0
    this.syncedRunCycleCount = 0
    this.currentStage = 'plc_handshake'
    this.failureStage = undefined
    this.freezeCause = 'none'
    this.firstError = undefined
    this.handshakeDurationMs = undefined
    this.port102Probe = undefined
    this.freezeElapsedMs = undefined
    this.connectStartedAtMs = performance.now()

    const fullConfig: SidecarHandshakeConfig = {
      ...config,
      sessionEpoch: epoch,
    }

    try {
      const evt = await adapter.connect(fullConfig)
      if (evt.sessionEpoch !== this.sessionEpoch) {
        return evt
      }
      const measuredMs =
        evt.handshakeDurationMs ??
        Math.round((performance.now() - this.connectStartedAtMs) * 10) / 10
      const enrichedEvt: SidecarConnectionEvent = {
        ...evt,
        handshakeDurationMs: measuredMs,
      }
      this.applyConnectionEvent(enrichedEvt)
      if (this.lastAutoStartLoop && (this.state === 'BridgeReady' || this.state === 'PlcRunSynced')) {
        this.currentStage = 'io_cycle_sync'
        this.startCycleLoop(effectiveInterval)
      }
      return enrichedEvt
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err)
      const measuredMs = Math.round((performance.now() - this.connectStartedAtMs) * 10) / 10
      const inferredStage: SidecarConnectionStage = detail.startsWith('sidecar_ws_')
        ? 'transport'
        : 'plc_handshake'
      const code: SidecarDiagnosticCode =
        detail === 'unauthorized_token'
          ? 'unauthorized_token'
          : detail === 'connection_cancelled'
            ? 'connection_cancelled'
            : 'connection_failed'
      const failEvt: SidecarConnectionEvent = {
        sessionEpoch: epoch,
        state: 'Configured',
        code,
        detail,
        failureStage: inferredStage,
        rawError: detail,
        handshakeDurationMs: measuredMs,
      }
      this.applyConnectionEvent(failEvt)
      return failEvt
    }
  }

  /**
   * Re-handshakes an active external PLC session in place (bumping `sessionEpoch` and sending
   * updated `ioMappings` / `hmiBindings`) so live I/O rebinds, HMI address changes, or
   * automation scene switches reach the Sidecar without stale-epoch rejection.
   */
  async reconfigureActiveSession(
    patch: Partial<Omit<SidecarHandshakeConfig, 'sessionEpoch'>>,
  ): Promise<SidecarConnectionEvent | null> {
    if (!this.adapter || !this.lastHandshakeConfig || this.driver === 'BUILTIN_IEC') {
      return null
    }
    if (this.state !== 'BridgeReady' && this.state !== 'PlcRunSynced') {
      return null
    }
    const merged: Omit<SidecarHandshakeConfig, 'sessionEpoch'> = {
      ...this.lastHandshakeConfig,
      ...patch,
    }
    return this.connect(this.adapter, merged, {
      autoStartLoop: this.lastAutoStartLoop,
      watchdogTimeoutMs: this.watchdogTimeoutMs,
      initialSyncWatchdogMs: this.initialSyncWatchdogMs,
    })
  }

  /**
   * Synchronously aborts any active cycle loop, invalidates in-flight responses by bumping
   * `sessionEpoch`, closes the attached adapter in the background, and resets to BUILTIN_IEC.
   * Used when leaving an automation scene for an electrical lab so stale frames stop immediately.
   */
  abortAndResetToBuiltin(): void {
    this.stopCycleLoop()
    this.bumpEpoch()
    this.inFlightEpoch = null
    this.inFlightStartedAtMs = 0
    const prev = this.adapter
    this.adapter = null
    this.lastHandshakeConfig = null
    this.driver = 'BUILTIN_IEC'
    this.state = 'Configured'
    this.diagnosticCode = 'ok'
    this.diagnosticDetail = undefined
    this.missedCycles = 0
    this.syncedCycleCount = 0
    this.syncedRunCycleCount = 0
    this.currentStage = 'idle'
    this.failureStage = undefined
    this.freezeCause = 'none'
    this.firstError = undefined
    this.handshakeDurationMs = undefined
    this.port102Probe = undefined
    this.freezeElapsedMs = undefined
    if (prev) {
      void prev.disconnect().catch(() => {})
    }
    this.notify()
  }

  applyConnectionEvent(evt: SidecarConnectionEvent): void {
    // Allow delayed raw driver exception from the immediately preceding frozen epoch to enrich
    // root-cause diagnostics without mutating state, epoch, or outputs.
    if (evt.sessionEpoch !== this.sessionEpoch) {
      if (
        this.state === 'DisconnectedFrozen' &&
        evt.sessionEpoch === this.sessionEpoch - 1 &&
        evt.rawError &&
        this.firstError &&
        !this.diagnosticDetail?.includes(evt.rawError)
      ) {
        this.diagnosticDetail = this.diagnosticDetail
          ? `${this.diagnosticDetail}；底层驱动回传：${evt.rawError}`
          : evt.rawError
        this.notify()
      }
      return // Stale epoch event dropped
    }
    if (evt.port102Probe) {
      this.port102Probe = evt.port102Probe
    }
    if (evt.handshakeDurationMs !== undefined) {
      this.handshakeDurationMs = evt.handshakeDurationMs
    }
    if (evt.state === 'DisconnectedFrozen') {
      const stage = evt.failureStage ?? 'io_cycle_sync'
      const raw = evt.rawError ?? evt.detail ?? evt.code
      const cause: PlcFreezeCause =
        evt.code === 'transport_disconnected'
          ? 'transport_disconnect'
          : evt.code === 'watchdog_timeout_frozen'
            ? 'consecutive_missed_cycles'
            : 'driver_error'
      this.enterEmergencyFreeze(evt.code, evt.detail ?? raw, {
        stage,
        freezeCause: cause,
        rawError: raw,
      })
      return
    }

    this.state = evt.state
    this.diagnosticCode = evt.code
    this.diagnosticDetail = evt.detail
    this.requiresAdminForPortRelease = Boolean(evt.requiresAdminForPortRelease)

    if (evt.state === 'PlcRunSynced') {
      this.currentStage = 'io_cycle_sync'
      this.failureStage = undefined
      this.freezeCause = 'none'
    } else if (evt.state === 'BridgeReady') {
      this.currentStage = 'cpu_status_poll'
      this.freezeCause = 'none'
      this.syncedRunCycleCount = 0
      if (evt.rawError) {
        const stage = evt.failureStage ?? 'cpu_status_poll'
        this.failureStage = stage
        this.recordFirstErrorIfUnset(
          stage,
          evt.code,
          evt.rawError,
          evt.detail,
          evt.handshakeDurationMs,
        )
      }
    } else if (evt.state === 'Configured' && evt.code !== 'ok') {
      const stage = evt.failureStage ?? 'plc_handshake'
      this.currentStage = stage
      this.failureStage = stage
      const raw = evt.rawError ?? evt.detail ?? evt.code
      this.recordFirstErrorIfUnset(stage, evt.code, raw, evt.detail, evt.handshakeDurationMs)
    }

    this.notify()
  }

  private enterEmergencyFreeze(
    code: SidecarDiagnosticCode,
    detail?: string,
    meta?: {
      readonly stage?: SidecarConnectionStage
      readonly freezeCause?: PlcFreezeCause
      readonly rawError?: string
    },
  ): void {
    this.stopCycleLoop()
    // Bump epoch immediately so ANY in-flight or late-arriving IO/HMI promise is discarded
    // and can NEVER write stale DO/AO or revert DisconnectedFrozen back to PlcRunSynced.
    this.bumpEpoch()
    this.inFlightEpoch = null
    this.inFlightStartedAtMs = 0
    // Immediately detach & close the active transport so Sidecar receives `session_freeze` + Close
    // and halts any queued/in-flight DI/AI writes to the external PLC right when the UI freezes.
    const activeAdapter = this.adapter
    this.adapter = null
    this.state = 'DisconnectedFrozen'
    this.diagnosticCode = code
    if (detail !== undefined) {
      this.diagnosticDetail = detail
    }
    const stage = meta?.stage ?? this.failureStage ?? 'io_cycle_sync'
    this.currentStage = stage
    this.failureStage = stage
    this.freezeCause = meta?.freezeCause ?? 'driver_error'
    if (code === 'watchdog_timeout_frozen' && this.lastSyncTimeMs > 0) {
      this.freezeElapsedMs = Math.max(0, Math.round(performance.now() - this.lastSyncTimeMs))
    }
    const raw = meta?.rawError ?? detail ?? code
    const elapsedMs =
      this.connectStartedAtMs > 0
        ? Math.round((performance.now() - this.connectStartedAtMs) * 10) / 10
        : undefined
    this.recordFirstErrorIfUnset(stage, code, raw, detail, elapsedMs)
    this.hooks.onFreezeOutputs(code)
    this.notify()
    if (activeAdapter) {
      void activeAdapter.disconnect().catch(() => {})
    }
  }

  /**
   * Called immediately when underlying WebSocket / Sidecar process terminates unexpectedly.
   * Transitions to DisconnectedFrozen and zeros all DO/AO within < 1ms (well under 60ms AC-4 gate),
   * while faithfully classifying the cause as `transport_disconnected` without fabricating
   * `missedCycles = 3` or overwriting an earlier root-cause driver exception.
   */
  handleTransportDisconnect(reason = 'sidecar_ws_closed'): void {
    if (this.driver === 'BUILTIN_IEC') return
    if (this.state === 'DisconnectedFrozen') {
      // Already frozen with an earlier root cause (e.g. S7 driver exception or watchdog timeout);
      // never clobber the first root-cause diagnostic with a cascading socket close.
      return
    }
    this.enterEmergencyFreeze('transport_disconnected', reason, {
      stage: 'transport',
      freezeCause: 'transport_disconnect',
      rawError: reason,
    })
  }

  /**
   * Restores a freshly rebuilt Worker into external-PLC `DisconnectedFrozen` state so an
   * active external session never silently falls back to running the built-in soft PLC.
   */
  enterDisconnectedFrozen(
    driver: PlcDriverKind,
    detail = 'sim_worker_restarted_external_sync_lost',
  ): void {
    if (driver === 'BUILTIN_IEC') return
    this.stopCycleLoop()
    this.adapter = null
    this.lastHandshakeConfig = null
    this.driver = driver
    this.missedCycles = 0
    this.enterEmergencyFreeze('transport_disconnected', detail, {
      stage: 'transport',
      freezeCause: 'worker_restart',
      rawError: detail,
    })
  }

  private isEpochActiveAndNotFrozen(expectedEpoch: number): boolean {
    return this.sessionEpoch === expectedEpoch && this.state !== 'DisconnectedFrozen'
  }

  private computeSmartHmiPoll(): boolean {
    if (!this.hasHmiBindings) return false
    const shouldPoll = this.hmiPollDividerCount === 0
    this.hmiPollDividerCount = (this.hmiPollDividerCount + 1) % 5
    return shouldPoll
  }

  /**
   * Executes one 0x01 IO_CYCLE_FRAME + 0x02 HMI_REG_DELTA_FRAME roundtrip.
   * Enforces epoch fencing and 3-miss (60ms) watchdog safety freeze.
   * When `forceHmiPoll` is omitted, uses smart HMI polling (skip when unbound; poll every 5 cycles or on dirty writes).
   */
  async exchangeCycleOnce(forceHmiPoll?: boolean): Promise<boolean> {
    const adapter = this.adapter
    if (!adapter || this.driver === 'BUILTIN_IEC') return false
    if (this.state === 'DisconnectedFrozen' || this.state === 'Configured') return false
    if (this.inFlightEpoch === this.sessionEpoch) {
      // Previous cycle from the CURRENT epoch still stalled -> count as missed 20ms cycle
      this.recordMissedCycle('previous_cycle_still_in_flight')
      return false
    }

    const epoch = this.sessionEpoch
    const t0 = performance.now()
    this.inFlightEpoch = epoch
    this.inFlightStartedAtMs = t0
    let currentOpStage: SidecarConnectionStage = 'io_cycle_sync'

    try {
      const outgoing = this.hooks.readOutgoingIo()
      const ioReq = encodeIoCycleFrame({
        sessionEpoch: epoch,
        tick: outgoing.tick,
        bitPayload: outgoing.diBytes,
        analogPayload: outgoing.aiValues,
      })

      const activeTimeoutMs = this.getActiveWatchdogLimitMs()
      const ioRespBytes = await adapter.exchangeIoCycle(ioReq, activeTimeoutMs)
      if (!this.isEpochActiveAndNotFrozen(epoch)) {
        return false // Epoch invalidated or watchdog froze while awaiting -> discard late reply
      }
      if (!ioRespBytes) {
        this.recordMissedCycle('null_io_cycle_response', 'io_cycle_sync')
        return false
      }

      const ioResp = decodeIoCycleFrame(ioRespBytes)
      if (ioResp.sessionEpoch !== this.sessionEpoch || !this.isEpochActiveAndNotFrozen(epoch)) {
        return false // Drop stale epoch or post-freeze frame
      }

      // Sync adapter state changes (e.g. CPU switched between STOP <-> RUN)
      if (adapter.state === 'BridgeReady' || adapter.state === 'PlcRunSynced') {
        this.state = adapter.state
        this.diagnosticCode = adapter.state === 'PlcRunSynced' ? 'ok' : 'plc_cpu_stopped'
        if (adapter.state === 'PlcRunSynced') {
          this.currentStage = 'io_cycle_sync'
          this.failureStage = undefined
        }
      }

      const plcRunning = this.state === 'PlcRunSynced'
      const hmiDeltas = this.hooks.drainOutgoingHmiDeltas()
      const shouldSyncHmi =
        hmiDeltas.length > 0 ||
        (forceHmiPoll !== undefined ? forceHmiPoll : this.computeSmartHmiPoll())
      if (shouldSyncHmi) {
        currentOpStage = 'hmi_sync'
        const hmiReq = encodeHmiRegDeltaFrame({
          sessionEpoch: epoch,
          entries: hmiDeltas,
        })
        const remainingTimeoutMs = Math.max(
          100,
          Math.round(activeTimeoutMs - (performance.now() - t0)),
        )
        const hmiRespBytes = await adapter.syncHmiRegisters(hmiReq, remainingTimeoutMs)
        if (!this.isEpochActiveAndNotFrozen(epoch)) {
          return false
        }
        if (hmiRespBytes) {
          const hmiResp = decodeHmiRegDeltaFrame(hmiRespBytes)
          if (
            hmiResp.sessionEpoch === this.sessionEpoch &&
            this.isEpochActiveAndNotFrozen(epoch) &&
            hmiResp.entries.length > 0
          ) {
            const validEntries = hmiResp.entries.filter(
              (e) => e.regIndex >= 0 && e.regIndex < UPI_HMI_COUNT,
            )
            if (validEntries.length > 0) {
              this.hooks.applyIncomingHmiDeltas(validEntries)
            }
          }
        }
      }

      // Final fence right before mutating UPI / kernel state
      if (!this.isEpochActiveAndNotFrozen(epoch)) {
        return false
      }

      const rttUs = (performance.now() - t0) * 1000
      this.recordRtt(rttUs)
      this.missedCycles = 0
      this.lastExchangeTick = outgoing.tick
      this.syncedCycleCount += 1
      if (plcRunning) {
        this.syncedRunCycleCount += 1
      } else {
        this.syncedRunCycleCount = 0
      }
      this.lastSyncTimeMs = performance.now()

      const safeDo = plcRunning ? ioResp.bitPayload : new Uint8Array(UPI_DO_BYTES)
      const safeAo = plcRunning ? ioResp.analogPayload : new Int16Array(UPI_AO_COUNT)
      this.hooks.applyIncomingIo(safeDo, safeAo, this.lastRttUs, plcRunning)
      this.notify()
      return true
    } catch (err) {
      if (this.isEpochActiveAndNotFrozen(epoch)) {
        const msg = err instanceof Error ? err.message : String(err)
        if (msg.includes('sidecar_ws_closed') || msg.includes('sidecar_ws_not_open')) {
          this.handleTransportDisconnect(msg)
        } else {
          this.recordMissedCycle(msg, currentOpStage)
        }
      }
      return false
    } finally {
      if (this.inFlightEpoch === epoch) {
        this.inFlightEpoch = null
        this.inFlightStartedAtMs = 0
      }
    }
  }

  private recordMissedCycle(detail: string, stage: SidecarConnectionStage = 'io_cycle_sync'): void {
    this.missedCycles += 1
    this.diagnosticDetail = detail
    const now = performance.now()
    const elapsedMs =
      this.connectStartedAtMs > 0
        ? Math.round((now - this.connectStartedAtMs) * 10) / 10
        : undefined
    this.recordFirstErrorIfUnset(stage, 'watchdog_timeout_frozen', detail, detail, elapsedMs)
    if (this.missedCycles >= 3) {
      this.enterEmergencyFreeze('watchdog_timeout_frozen', detail, {
        stage,
        freezeCause: 'consecutive_missed_cycles',
        rawError: detail,
      })
      return
    }
    // When running under the live cycle loop, if wall-clock stall has already reached the active
    // watchdog limit on this timeout, freeze immediately instead of queueing another retry frame.
    if (this.cycleTimer !== null && this.lastSyncTimeMs > 0) {
      const stallMs = now - this.lastSyncTimeMs
      const activeLimitMs = this.getActiveWatchdogLimitMs()
      if (stallMs >= activeLimitMs) {
        const wdDetail = `wall_clock_${Math.round(activeLimitMs)}ms_watchdog_exceeded(stall=${Math.round(stallMs)}ms,missed=${this.missedCycles},synced=${this.syncedCycleCount},cause=${detail})`
        this.enterEmergencyFreeze('watchdog_timeout_frozen', wdDetail, {
          stage,
          freezeCause: 'wall_clock_watchdog',
          rawError: detail,
        })
        return
      }
    }
    this.notify()
  }

  startCycleLoop(intervalMs = 20): void {
    this.stopCycleLoop()
    this.lastSyncTimeMs = performance.now()
    const effectiveInterval = Math.max(10, intervalMs)
    this.cycleIntervalMs = effectiveInterval
    this.cycleTimer = setInterval(() => {
      if (this.state === 'DisconnectedFrozen' || this.state === 'Configured') {
        this.stopCycleLoop()
        return
      }
      const now = performance.now()
      const activeLimitMs = this.getActiveWatchdogLimitMs()
      const stallMs = this.lastSyncTimeMs > 0 ? now - this.lastSyncTimeMs : 0
      if (this.inFlightEpoch === this.sessionEpoch) {
        const inFlightMs = this.inFlightStartedAtMs > 0 ? now - this.inFlightStartedAtMs : stallMs
        if (stallMs >= activeLimitMs || inFlightMs >= activeLimitMs) {
          const detail = `wall_clock_${Math.round(activeLimitMs)}ms_watchdog_exceeded(stall=${Math.round(stallMs)}ms,inFlight=${Math.round(inFlightMs)}ms,missed=${this.missedCycles},synced=${this.syncedCycleCount})`
          this.enterEmergencyFreeze('watchdog_timeout_frozen', detail, {
            stage: 'io_cycle_sync',
            freezeCause: 'wall_clock_watchdog',
            rawError: detail,
          })
          return
        }
        // Single-flight backpressure: previous cycle is still legitimately in flight within the
        // configured watchdog window — wait for completion instead of fabricating missed cycles.
        return
      }
      if (this.missedCycles > 0 && stallMs >= activeLimitMs) {
        const detail = `wall_clock_${Math.round(activeLimitMs)}ms_watchdog_exceeded(stall=${Math.round(stallMs)}ms,missed=${this.missedCycles},synced=${this.syncedCycleCount})`
        this.enterEmergencyFreeze('watchdog_timeout_frozen', detail, {
          stage: 'io_cycle_sync',
          freezeCause: 'wall_clock_watchdog',
          rawError: detail,
        })
        return
      }
      void this.exchangeCycleOnce(this.computeSmartHmiPoll())
    }, effectiveInterval)
  }

  stopCycleLoop(): void {
    if (this.cycleTimer !== null) {
      clearInterval(this.cycleTimer)
      this.cycleTimer = null
    }
  }

  /**
   * Cleanly disconnects an external session while preserving the selected driver and I/O
   * configuration (returning to `Configured` idle state with all DO/AO safely zeroed).
   */
  async disconnectKeepConfig(code: SidecarDiagnosticCode = 'ok', detail?: string): Promise<void> {
    this.stopCycleLoop()
    this.bumpEpoch()
    this.inFlightEpoch = null
    this.inFlightStartedAtMs = 0
    const prev = this.adapter
    this.adapter = null
    if (prev) {
      await prev.disconnect().catch(() => {})
    }
    this.state = 'Configured'
    this.diagnosticCode = code
    this.diagnosticDetail = detail
    this.missedCycles = 0
    this.syncedCycleCount = 0
    this.syncedRunCycleCount = 0
    this.currentStage = 'idle'
    this.failureStage = code === 'ok' ? undefined : 'plc_handshake'
    this.freezeCause = 'none'
    this.firstError = undefined
    this.handshakeDurationMs = undefined
    this.freezeElapsedMs = undefined
    this.hooks.onFreezeOutputs(code)
    this.notify()
  }

  async disconnect(switchToBuiltin = false): Promise<void> {
    this.stopCycleLoop()
    this.bumpEpoch()
    this.inFlightEpoch = null
    this.inFlightStartedAtMs = 0
    const prev = this.adapter
    this.adapter = null
    if (prev) {
      await prev.disconnect().catch(() => {})
    }
    if (switchToBuiltin) {
      this.driver = 'BUILTIN_IEC'
      this.state = 'Configured'
      this.diagnosticCode = 'ok'
      this.diagnosticDetail = undefined
      this.missedCycles = 0
      this.syncedCycleCount = 0
      this.syncedRunCycleCount = 0
      this.currentStage = 'idle'
      this.failureStage = undefined
      this.freezeCause = 'none'
      this.firstError = undefined
      this.handshakeDurationMs = undefined
      this.port102Probe = undefined
      this.freezeElapsedMs = undefined
    } else if (this.state !== 'DisconnectedFrozen') {
      this.state = 'DisconnectedFrozen'
      this.diagnosticCode = 'transport_disconnected'
      this.diagnosticDetail = 'manual_disconnect'
      this.currentStage = 'transport'
      this.failureStage = 'transport'
      this.freezeCause = 'manual_disconnect'
      this.recordFirstErrorIfUnset('transport', 'transport_disconnected', 'manual_disconnect')
      this.hooks.onFreezeOutputs('transport_disconnected')
    }
    this.notify()
  }
}

export { UPI_AI_COUNT, UPI_AO_COUNT, UPI_DI_BYTES, UPI_DO_BYTES }
