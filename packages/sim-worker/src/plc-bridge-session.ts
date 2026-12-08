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
  type SidecarConnectionEvent,
  type SidecarDiagnosticCode,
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
  private readonly rttSamplesUs: number[] = []
  private inFlightEpoch: number | null = null
  private cycleTimer: ReturnType<typeof setInterval> | null = null
  private lastSyncTimeMs = 0
  private lastHandshakeConfig: Omit<SidecarHandshakeConfig, 'sessionEpoch'> | null = null
  private lastAutoStartLoop = true

  constructor(hooks: PlcBridgeSessionHooks) {
    this.hooks = hooks
  }

  getSnapshot(): PlcBridgeSessionSnapshot {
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
      }),
      requiresAdminForPortRelease: this.requiresAdminForPortRelease,
      missedCycles: this.missedCycles,
      lastRttUs: this.lastRttUs,
      p95RttUs: this.computeP95RttUs(),
      lastExchangeTick: this.lastExchangeTick,
      syncedCycleCount: this.syncedCycleCount,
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
    options?: { readonly autoStartLoop?: boolean },
  ): Promise<SidecarConnectionEvent> {
    this.stopCycleLoop()
    if (this.adapter && this.adapter !== adapter) {
      await this.adapter.disconnect().catch(() => {})
    }

    const epoch = this.bumpEpoch()
    this.inFlightEpoch = null
    this.adapter = adapter
    this.driver = config.driver
    this.lastHandshakeConfig = { ...config }
    this.lastAutoStartLoop = options?.autoStartLoop !== false
    this.missedCycles = 0
    this.rttSamplesUs.length = 0
    this.lastRttUs = 0
    this.syncedCycleCount = 0

    const fullConfig: SidecarHandshakeConfig = {
      ...config,
      sessionEpoch: epoch,
    }

    try {
      const evt = await adapter.connect(fullConfig)
      if (evt.sessionEpoch !== this.sessionEpoch) {
        return evt
      }
      this.applyConnectionEvent(evt)
      if (this.lastAutoStartLoop && (this.state === 'BridgeReady' || this.state === 'PlcRunSynced')) {
        this.startCycleLoop(Math.max(10, config.cycleIntervalMs || 20))
      }
      return evt
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err)
      const failEvt: SidecarConnectionEvent = {
        sessionEpoch: epoch,
        state: 'Configured',
        code: detail === 'unauthorized_token' ? 'unauthorized_token' : 'connection_failed',
        detail,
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
    return this.connect(this.adapter, merged, { autoStartLoop: this.lastAutoStartLoop })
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
    const prev = this.adapter
    this.adapter = null
    this.lastHandshakeConfig = null
    this.driver = 'BUILTIN_IEC'
    this.state = 'Configured'
    this.diagnosticCode = 'ok'
    this.diagnosticDetail = undefined
    this.missedCycles = 0
    if (prev) {
      void prev.disconnect().catch(() => {})
    }
    this.notify()
  }

  applyConnectionEvent(evt: SidecarConnectionEvent): void {
    if (evt.sessionEpoch !== this.sessionEpoch) {
      return // Stale epoch event dropped
    }
    this.state = evt.state
    this.diagnosticCode = evt.code
    this.diagnosticDetail = evt.detail
    this.requiresAdminForPortRelease = Boolean(evt.requiresAdminForPortRelease)
    if (evt.state === 'DisconnectedFrozen') {
      this.enterEmergencyFreeze(evt.code, evt.detail)
      return
    }
    this.notify()
  }

  private enterEmergencyFreeze(code: SidecarDiagnosticCode, detail?: string): void {
    this.stopCycleLoop()
    // Bump epoch immediately so ANY in-flight or late-arriving IO/HMI promise is discarded
    // and can NEVER write stale DO/AO or revert DisconnectedFrozen back to PlcRunSynced.
    this.bumpEpoch()
    this.inFlightEpoch = null
    this.state = 'DisconnectedFrozen'
    this.diagnosticCode = code
    if (detail !== undefined) {
      this.diagnosticDetail = detail
    }
    this.hooks.onFreezeOutputs(code)
    this.notify()
  }

  /**
   * Called immediately when underlying WebSocket / Sidecar process terminates unexpectedly.
   * Transitions to DisconnectedFrozen and zeros all DO/AO within < 1ms (well under 60ms AC-4 gate).
   */
  handleTransportDisconnect(reason = 'watchdog_timeout_frozen'): void {
    if (this.driver === 'BUILTIN_IEC') return
    this.missedCycles = 3
    this.enterEmergencyFreeze('watchdog_timeout_frozen', reason)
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
    this.missedCycles = 3
    this.enterEmergencyFreeze('watchdog_timeout_frozen', detail)
  }

  private isEpochActiveAndNotFrozen(expectedEpoch: number): boolean {
    return this.sessionEpoch === expectedEpoch && this.state !== 'DisconnectedFrozen'
  }

  /**
   * Executes one 0x01 IO_CYCLE_FRAME + 0x02 HMI_REG_DELTA_FRAME roundtrip.
   * Enforces epoch fencing and 3-miss (60ms) watchdog safety freeze.
   */
  async exchangeCycleOnce(forceHmiPoll = true): Promise<boolean> {
    const adapter = this.adapter
    if (!adapter || this.driver === 'BUILTIN_IEC') return false
    if (this.state === 'DisconnectedFrozen' || this.state === 'Configured') return false
    if (this.inFlightEpoch === this.sessionEpoch) {
      // Previous cycle from the CURRENT epoch still stalled -> count as missed 20ms cycle
      this.recordMissedCycle('previous_cycle_still_in_flight')
      return false
    }

    const epoch = this.sessionEpoch
    this.inFlightEpoch = epoch
    const t0 = performance.now()

    try {
      const outgoing = this.hooks.readOutgoingIo()
      const ioReq = encodeIoCycleFrame({
        sessionEpoch: epoch,
        tick: outgoing.tick,
        bitPayload: outgoing.diBytes,
        analogPayload: outgoing.aiValues,
      })

      const ioRespBytes = await adapter.exchangeIoCycle(ioReq)
      if (!this.isEpochActiveAndNotFrozen(epoch)) {
        return false // Epoch invalidated or watchdog froze while awaiting -> discard late reply
      }
      if (!ioRespBytes) {
        this.recordMissedCycle('null_io_cycle_response')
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
      }

      const plcRunning = this.state === 'PlcRunSynced'
      const hmiDeltas = this.hooks.drainOutgoingHmiDeltas()
      if (hmiDeltas.length > 0 || forceHmiPoll) {
        const hmiReq = encodeHmiRegDeltaFrame({
          sessionEpoch: epoch,
          entries: hmiDeltas,
        })
        const hmiRespBytes = await adapter.syncHmiRegisters(hmiReq)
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
          this.recordMissedCycle(msg)
        }
      }
      return false
    } finally {
      if (this.inFlightEpoch === epoch) {
        this.inFlightEpoch = null
      }
    }
  }

  private recordMissedCycle(detail: string): void {
    this.missedCycles += 1
    this.diagnosticDetail = detail
    if (this.missedCycles >= 3) {
      this.enterEmergencyFreeze('watchdog_timeout_frozen', detail)
      return
    }
    this.notify()
  }

  startCycleLoop(intervalMs = 20): void {
    this.stopCycleLoop()
    this.lastSyncTimeMs = performance.now()
    this.cycleTimer = setInterval(() => {
      if (this.state === 'DisconnectedFrozen' || this.state === 'Configured') {
        this.stopCycleLoop()
        return
      }
      // Wall-clock safety net: if no successful response in >= 60ms, freeze immediately
      if (
        this.lastSyncTimeMs > 0 &&
        performance.now() - this.lastSyncTimeMs >= 60 &&
        this.inFlightEpoch === this.sessionEpoch
      ) {
        this.handleTransportDisconnect('wall_clock_60ms_watchdog_exceeded')
        return
      }
      void this.exchangeCycleOnce(true)
    }, Math.max(10, intervalMs))
  }

  stopCycleLoop(): void {
    if (this.cycleTimer !== null) {
      clearInterval(this.cycleTimer)
      this.cycleTimer = null
    }
  }

  async disconnect(switchToBuiltin = false): Promise<void> {
    this.stopCycleLoop()
    this.bumpEpoch()
    this.inFlightEpoch = null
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
    } else {
      this.state = 'DisconnectedFrozen'
      this.diagnosticCode = 'watchdog_timeout_frozen'
      this.hooks.onFreezeOutputs('watchdog_timeout_frozen')
    }
    this.notify()
  }
}

export { UPI_AI_COUNT, UPI_AO_COUNT, UPI_DI_BYTES, UPI_DO_BYTES }
