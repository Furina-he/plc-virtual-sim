import {
  UPI_BYTE_LENGTH,
  UpiSeqLockBuffer,
  type CabinetComponentLike,
  type CabinetWireEndpointLike,
  type ConstructionMode,
  type ElectricalRuleResult,
  type EncryptedFaultBundle,
  type FaultDecorator,
  type IoMappingEntry,
  type ModbusBrandPreset,
  type MotorBridgeMode,
  type PlcBrand,
  type PlcDriverKind,
  type PlcTargetProfile,
  type SidecarConnectionEvent,
  type SidecarHandshakeConfig,
  type SidecarHmiBindingRule,
  type WireInstance,
  type WiringMode,
  type WorkbenchElectricalTool,
} from '@plc-sim/core'
import type {
  CircuitDeviceSpec,
  CircuitEngineInit,
  MultimeterMode,
  MultimeterReading,
  StandardElectricalLabId,
  TroubleshootingDiagnosisItem,
  TroubleshootingScoreReport,
  VfdParameters,
} from '@plc-sim/circuit-solver'
import {
  SIM_FIXED_DT_MS,
  SimKernel,
  type BenchmarkAutomationSceneId,
  type LadderCompileResult,
  type LadderSelfCheckResult,
  type PlcBridgeSessionSnapshot,
  type RepairTargetResult,
  type SimKernelTroubleshootingRecoveryState,
  type SimSpeedMultiplier,
} from '@plc-sim/sim-worker'
import {
  serializeCircuitState,
  type SerializedCircuitSnapshot,
  type SimRpcPayload,
  type SimRpcRequest,
  type SimWorkerOutbound,
} from './sim-protocol'
import { dispatchSimKernelCommand } from './sim-dispatch'

type SnapshotListener = (snapshot: SerializedCircuitSnapshot) => void

export interface SimWorkerLifecycleEvent {
  readonly state: 'recovering' | 'recovered' | 'circuit_open'
  readonly attempt: number
  readonly maxAttempts: number
  readonly reason: string
  /** True when recovery replayed an automation session whose external PLC sync was lost and frozen. */
  readonly externalPlcFrozen?: boolean
}

export type SimWorkerLifecycleListener = (event: SimWorkerLifecycleEvent) => void

export interface SimWorkerLike {
  postMessage(message: unknown): void
  terminate(): void
  addEventListener(type: string, listener: (event: unknown) => void): void
  removeEventListener?(type: string, listener: (event: unknown) => void): void
}

export interface SimWorkerClientOptions {
  /** Optional custom worker factory (primarily for crash-recovery unit tests). */
  readonly workerFactory?: () => SimWorkerLike
  /** Maximum consecutive crash recoveries before opening the circuit breaker (default 3). */
  readonly maxRecoveryAttempts?: number
  /** Base exponential backoff delay in ms before spawning a replacement Worker (default 250). */
  readonly baseBackoffMs?: number
  /** Optional initial lifecycle listener. */
  readonly onLifecycle?: SimWorkerLifecycleListener
}

interface PendingRpc {
  readonly resolve: (value: unknown) => void
  readonly reject: (err: Error) => void
}

type RecordedSessionContext =
  | {
      readonly kind: 'circuit'
      readonly init: CircuitEngineInit
      readonly encryptedExamLocked?: boolean
    }
  | {
      readonly kind: 'lab'
      readonly labId: StandardElectricalLabId
      readonly constructionMode: ConstructionMode
    }
  | {
      readonly kind: 'automation'
      readonly params: {
        readonly sceneId: BenchmarkAutomationSceneId
        readonly brand?: PlcBrand
        readonly targetProfile?: PlcTargetProfile
        readonly wiringMode?: WiringMode
        readonly ioMappings?: readonly IoMappingEntry[]
        readonly cabinetWires?: readonly CabinetWireEndpointLike[]
        readonly cabinetComponents?: readonly CabinetComponentLike[]
        readonly hmiBindings?: readonly SidecarHmiBindingRule[]
        readonly autoStartBuiltinDemo?: boolean
      }
    }

/**
 * Typed main-thread client communicating with the 100Hz `sim.worker.ts` Web Worker.
 * Automatically attaches a 1024-byte `SharedArrayBuffer` UPI SeqLock ring when
 * `crossOriginIsolated` is true, handles `worker.onerror` / `onmessageerror`
 * with pending-RPC rejection + bounded backoff recovery + circuit breaker, and
 * degrades cleanly to in-memory `SimKernel` in Node/Vitest headless runners.
 */
export class SimWorkerClient {
  private worker: SimWorkerLike | null = null
  private fallbackKernel: SimKernel | null = null
  private fallbackTimer: ReturnType<typeof setInterval> | null = null
  private fallbackPaused = false

  private readonly workerFactory: (() => SimWorkerLike) | null
  private readonly maxRecoveryAttempts: number
  private readonly baseBackoffMs: number
  private readonly sharedSab: SharedArrayBuffer | null
  private readonly sharedUpi: UpiSeqLockBuffer | null
  private nextRequestId = 1
  private readonly pending = new Map<number, PendingRpc>()
  private readonly listeners = new Set<SnapshotListener>()
  private readonly lifecycleListeners = new Set<SimWorkerLifecycleListener>()
  private latestSnapshot: SerializedCircuitSnapshot | null = null
  private disposed = false

  // Session replay & crash-recovery circuit breaker state
  private lastSession: RecordedSessionContext | null = null
  private lastConstructionMode: ConstructionMode | null = null
  private lastAutomationRunning = false
  private lastExternalDriver: PlcDriverKind | null = null
  private lastTroubleshootingRecovery: SimKernelTroubleshootingRecoveryState | null = null
  private lastUnlockedExamArgs: {
    readonly init: Omit<CircuitEngineInit, 'faults'>
    readonly bundle: EncryptedFaultBundle
    readonly passphrase: string
  } | null = null
  private lastSimSpeed: SimSpeedMultiplier | null = null
  private recovering = false
  private recoveryAttempts = 0
  private circuitOpen = false
  private recoveryTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: SimWorkerClientOptions = {}) {
    this.maxRecoveryAttempts = Math.max(1, options.maxRecoveryAttempts ?? 3)
    this.baseBackoffMs = Math.max(0, options.baseBackoffMs ?? 250)
    if (options.onLifecycle) {
      this.lifecycleListeners.add(options.onLifecycle)
    }

    const canSab =
      typeof SharedArrayBuffer !== 'undefined' &&
      (typeof crossOriginIsolated === 'undefined' || crossOriginIsolated === true)
    this.sharedSab = canSab ? new SharedArrayBuffer(UPI_BYTE_LENGTH) : null
    this.sharedUpi = this.sharedSab ? new UpiSeqLockBuffer(this.sharedSab) : null

    this.workerFactory =
      options.workerFactory ??
      (typeof Worker !== 'undefined'
        ? () =>
            new Worker(new URL('./sim.worker.ts', import.meta.url), {
              type: 'module',
            })
        : null)

    if (this.workerFactory) {
      try {
        this.spawnAndBindWorker(this.workerFactory)
        void this.rpc({ method: 'init', sab: this.sharedSab ?? undefined }).catch(() => {})
        return
      } catch {
        this.worker = null
      }
    }

    // Headless fallback for environments without Web Worker support (e.g. Node Vitest)
    this.fallbackKernel = new SimKernel(this.sharedSab ?? undefined)
    this.fallbackTimer = setInterval(() => {
      if (this.disposed || this.fallbackPaused || !this.fallbackKernel) return
      this.fallbackKernel.stepOnce()
      this.emitFallbackSnapshot()
    }, SIM_FIXED_DT_MS * 3)
  }

  get isWorkerBacked(): boolean {
    return this.worker !== null
  }

  get isCircuitOpen(): boolean {
    return this.circuitOpen
  }

  get recoveryAttemptCount(): number {
    return this.recoveryAttempts
  }

  getSharedUpiBuffer(): UpiSeqLockBuffer | null {
    return this.sharedUpi
  }

  getLatestSnapshot(): SerializedCircuitSnapshot | null {
    return this.latestSnapshot
  }

  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener)
    if (this.latestSnapshot) {
      listener(this.latestSnapshot)
    }
    return () => {
      this.listeners.delete(listener)
    }
  }

  subscribeLifecycle(listener: SimWorkerLifecycleListener): () => void {
    this.lifecycleListeners.add(listener)
    return () => {
      this.lifecycleListeners.delete(listener)
    }
  }

  private emitLifecycle(event: SimWorkerLifecycleEvent): void {
    for (const listener of this.lifecycleListeners) {
      try {
        listener(event)
      } catch {
        // never let UI callback failures break recovery loop
      }
    }
  }

  private rejectAllPending(err: Error): void {
    for (const p of this.pending.values()) {
      p.reject(err)
    }
    this.pending.clear()
  }

  private spawnAndBindWorker(factory: () => SimWorkerLike): void {
    const w = factory()
    this.worker = w

    w.addEventListener('message', (rawEvt: unknown) => {
      if (this.worker !== w || this.disposed) return
      const evt = rawEvt as MessageEvent<SimWorkerOutbound>
      const msg = evt.data
      if (!msg) return
      if (msg.type === 'snapshot') {
        // Ignore empty pre-replay `init` snapshots emitted while Worker crash recovery is still replaying session state
        if (
          this.recovering &&
          this.lastSession !== null &&
          msg.snapshot.devices.length === 0 &&
          msg.snapshot.automation === null
        ) {
          return
        }
        this.latestSnapshot = msg.snapshot
        if (!this.recovering) {
          if (msg.recoveryCheckpoint !== undefined) {
            this.lastTroubleshootingRecovery = msg.recoveryCheckpoint
          }
          if (msg.snapshot.plcBridge.driver !== 'BUILTIN_IEC') {
            this.lastExternalDriver = msg.snapshot.plcBridge.driver
            this.lastAutomationRunning = false
          }
        }
        for (const listener of this.listeners) {
          listener(msg.snapshot)
        }
      } else if (msg.type === 'rpc_result') {
        const p = this.pending.get(msg.requestId)
        if (!p) return
        this.pending.delete(msg.requestId)
        if (msg.ok) {
          p.resolve(msg.data)
        } else {
          p.reject(new Error(msg.error ?? 'sim_worker_rpc_failed'))
        }
      }
    })

    w.addEventListener('error', (rawEvt: unknown) => {
      if (this.worker !== w || this.disposed) return
      const errEvt = rawEvt as { message?: string; error?: unknown }
      const detail =
        (typeof errEvt?.message === 'string' && errEvt.message) ||
        (errEvt?.error instanceof Error ? errEvt.error.message : 'worker_runtime_error')
      this.handleWorkerCrash(`worker_error:${detail}`)
    })

    w.addEventListener('messageerror', () => {
      if (this.worker !== w || this.disposed) return
      this.handleWorkerCrash('worker_message_deserialization_error')
    })
  }

  private handleWorkerCrash(reason: string): void {
    if (this.disposed) return

    const crashed = this.worker
    this.worker = null
    try {
      crashed?.terminate()
    } catch {
      // ignore termination failure on already dead worker
    }

    this.rejectAllPending(new Error(`sim_worker_crashed:${reason}`))

    if (this.recoveryTimer !== null) {
      clearTimeout(this.recoveryTimer)
      this.recoveryTimer = null
    }

    if (!this.workerFactory) {
      this.circuitOpen = true
      this.emitLifecycle({
        state: 'circuit_open',
        attempt: this.recoveryAttempts,
        maxAttempts: this.maxRecoveryAttempts,
        reason,
      })
      return
    }

    if (this.recoveryAttempts >= this.maxRecoveryAttempts) {
      this.circuitOpen = true
      this.emitLifecycle({
        state: 'circuit_open',
        attempt: this.recoveryAttempts,
        maxAttempts: this.maxRecoveryAttempts,
        reason,
      })
      return
    }

    const attempt = this.recoveryAttempts + 1
    this.recoveryAttempts = attempt
    const delayMs = this.baseBackoffMs * Math.pow(2, attempt - 1)

    this.emitLifecycle({
      state: 'recovering',
      attempt,
      maxAttempts: this.maxRecoveryAttempts,
      reason,
    })

    this.recoveryTimer = setTimeout(() => {
      this.recoveryTimer = null
      void this.performWorkerRecovery(attempt, reason)
    }, delayMs)
  }

  private async performWorkerRecovery(attempt: number, reason: string): Promise<void> {
    if (this.disposed || !this.workerFactory) return
    this.recovering = true
    try {
      this.spawnAndBindWorker(this.workerFactory)
      await this.rpc({ method: 'init', sab: this.sharedSab ?? undefined })
      const replayOutcome = await this.replayLastSessionContext()
      if (this.disposed || !this.worker) return
      this.circuitOpen = false
      this.recoveryAttempts = 0
      this.emitLifecycle({
        state: 'recovered',
        attempt,
        maxAttempts: this.maxRecoveryAttempts,
        reason,
        externalPlcFrozen: replayOutcome.externalPlcFrozen,
      })
    } catch (err) {
      if (this.disposed) return
      // If recovery itself fails and no crash handler already scheduled the next attempt, trigger crash flow
      if (this.worker !== null) {
        const msg = err instanceof Error ? err.message : String(err)
        this.handleWorkerCrash(`recovery_failed:${msg}`)
      }
    } finally {
      this.recovering = false
    }
  }

  private async replayLastSessionContext(): Promise<{ readonly externalPlcFrozen: boolean }> {
    const session = this.lastSession
    if (!session) return { externalPlcFrozen: false }

    if (session.kind === 'circuit') {
      const snap = this.latestSnapshot
      const hydratedInit: CircuitEngineInit = {
        ...session.init,
        devices: snap && snap.devices.length > 0 ? snap.devices : session.init.devices,
        wires: snap ? snap.wireInstances : session.init.wires,
        constructionMode: this.lastConstructionMode ?? session.init.constructionMode,
      }
      if (this.lastUnlockedExamArgs) {
        const { init: examInit, bundle, passphrase } = this.lastUnlockedExamArgs
        await this.rpc({
          method: 'loadEncryptedExamBundle',
          init: {
            ...examInit,
            devices: hydratedInit.devices,
            wires: hydratedInit.wires,
            constructionMode: hydratedInit.constructionMode,
          },
          bundle,
          passphrase,
        })
        if (this.lastTroubleshootingRecovery?.redactedForExam) {
          await this.rpc({
            method: 'restoreTroubleshootingRecoveryState',
            state: this.lastTroubleshootingRecovery,
          })
        }
      } else if (this.lastTroubleshootingRecovery && !this.lastTroubleshootingRecovery.redactedForExam) {
        await this.rpc({
          method: 'loadCircuit',
          init: { ...hydratedInit, faults: [] },
          encryptedExamLocked: false,
        })
        await this.rpc({
          method: 'restoreTroubleshootingRecoveryState',
          state: this.lastTroubleshootingRecovery,
        })
      } else {
        await this.rpc({
          method: 'loadCircuit',
          init: hydratedInit,
          encryptedExamLocked: session.encryptedExamLocked,
        })
      }
      return { externalPlcFrozen: false }
    }

    if (session.kind === 'lab') {
      await this.rpc({
        method: 'loadLab',
        labId: session.labId,
        constructionMode: this.lastConstructionMode ?? session.constructionMode,
      })
      if (this.latestSnapshot && this.latestSnapshot.devices.length > 0) {
        await this.rpc({
          method: 'syncEditableTopology',
          devices: this.latestSnapshot.devices,
          wires: this.latestSnapshot.wireInstances,
        })
      }
      if (this.lastTroubleshootingRecovery) {
        await this.rpc({
          method: 'restoreTroubleshootingRecoveryState',
          state: this.lastTroubleshootingRecovery,
        })
      }
      return { externalPlcFrozen: false }
    }

    if (session.kind === 'automation') {
      const snapAuto = this.latestSnapshot?.automation
      const externalDriver =
        this.lastExternalDriver ??
        (this.latestSnapshot?.plcBridge &&
        this.latestSnapshot.plcBridge.driver !== 'BUILTIN_IEC'
          ? this.latestSnapshot.plcBridge.driver
          : null)

      await this.rpc({
        method: 'loadAutomationScene',
        ...session.params,
        wiringMode: snapAuto?.wiringMode ?? session.params.wiringMode,
        ioMappings: snapAuto?.ioMappings ?? session.params.ioMappings,
        // External PLC disconnect MUST enter DisconnectedFrozen; never auto-start built-in soft PLC.
        autoStartBuiltinDemo: externalDriver ? false : this.lastAutomationRunning,
      })
      if (externalDriver) {
        this.lastAutomationRunning = false
        await this.rpc({
          method: 'enterExternalDisconnectedFrozen',
          driver: externalDriver,
          reason: 'sim_worker_restarted_external_sync_lost',
        })
        return { externalPlcFrozen: true }
      }
      if (this.lastSimSpeed !== null) {
        await this.rpc({ method: 'setSimSpeed', speed: this.lastSimSpeed })
      }
    }
    return { externalPlcFrozen: false }
  }

  /** Manual reset when the crash circuit breaker has opened. */
  async retryRecovery(): Promise<boolean> {
    if (this.disposed || !this.workerFactory) return false
    if (this.recoveryTimer !== null) {
      clearTimeout(this.recoveryTimer)
      this.recoveryTimer = null
    }
    this.circuitOpen = false
    this.recoveryAttempts = 0
    await this.performWorkerRecovery(1, 'manual_retry')
    return this.worker !== null && !this.circuitOpen
  }

  private emitFallbackSnapshot(): void {
    if (!this.fallbackKernel) return
    const engine = this.fallbackKernel.getCircuitEngine()
    const upiSnap = this.fallbackKernel.upi.readSnapshot()
    const snap = serializeCircuitState({
      snap: this.fallbackKernel.getLastCircuitSnapshot(),
      constructionMode: engine?.getConstructionMode() ?? 'fast',
      mainPowerEnergized: engine?.isMainPowerEnergized() ?? false,
      benchSupplyOn: engine?.isBenchSupplyOn() ?? true,
      upstreamSupplyLive: engine?.isUpstreamSupplyLive() ?? false,
      devices: engine?.getDevices() ?? [],
      wireInstances: engine?.getWires() ?? [],
      switchesPressed: engine?.getSwitchesPressedSnapshot() ?? {},
      audit: this.fallbackKernel.getTroubleshootingAuditSummary(),
      automation: this.fallbackKernel.getAutomationStatus(),
      plcBridge: this.fallbackKernel.getPlcBridgeSnapshot(),
      upiHeader: {
        tick: upiSnap.telemetry.tick,
        solverTimeUs: upiSnap.telemetry.solverTimeUs,
        sidecarRttUs: upiSnap.telemetry.sidecarRttUs,
        simSpeedPermille: upiSnap.telemetry.simSpeedPermille,
        statusFlags: upiSnap.telemetry.statusAndFaultFlags,
      },
    })
    this.latestSnapshot = snap
    for (const l of this.listeners) {
      l(snap)
    }
  }

  private async rpc<T>(payload: SimRpcPayload): Promise<T> {
    if (this.disposed) {
      throw new Error('sim_client_disposed')
    }
    if (this.circuitOpen) {
      throw new Error('sim_worker_circuit_open')
    }

    if (this.worker) {
      const requestId = this.nextRequestId++
      const req: SimRpcRequest = { ...payload, requestId }
      return new Promise<T>((resolve, reject) => {
        this.pending.set(requestId, {
          resolve: (v) => resolve(v as T),
          reject,
        })
        try {
          this.worker!.postMessage(req)
        } catch (err) {
          this.pending.delete(requestId)
          reject(err instanceof Error ? err : new Error(String(err)))
        }
      })
    }

    if (this.workerFactory && !this.fallbackKernel) {
      throw new Error('sim_worker_recovering')
    }

    if (!this.fallbackKernel) {
      throw new Error('sim_kernel_unavailable')
    }
    const { data, mutated } = await dispatchSimKernelCommand(this.fallbackKernel, payload, {
      onReplaceKernel: (next) => {
        this.fallbackKernel = next
      },
      onSetPaused: (p) => {
        this.fallbackPaused = p
      },
    })
    if (mutated) {
      this.emitFallbackSnapshot()
    }
    return data as T
  }

  loadLab(labId: StandardElectricalLabId, constructionMode: ConstructionMode): Promise<void> {
    this.lastSession = { kind: 'lab', labId, constructionMode }
    this.lastConstructionMode = constructionMode
    this.lastExternalDriver = null
    this.lastAutomationRunning = false
    this.lastTroubleshootingRecovery = null
    this.lastUnlockedExamArgs = null
    return this.rpc({ method: 'loadLab', labId, constructionMode })
  }

  loadCircuit(init: CircuitEngineInit, encryptedExamLocked?: boolean): Promise<void> {
    this.lastSession = { kind: 'circuit', init, encryptedExamLocked }
    if (init.constructionMode) {
      this.lastConstructionMode = init.constructionMode
    }
    this.lastExternalDriver = null
    this.lastAutomationRunning = false
    this.lastTroubleshootingRecovery = null
    this.lastUnlockedExamArgs = null
    return this.rpc({ method: 'loadCircuit', init, encryptedExamLocked })
  }

  setConstructionMode(mode: ConstructionMode): Promise<ConstructionMode> {
    this.lastConstructionMode = mode
    return this.rpc({ method: 'setConstructionMode', mode })
  }

  addWire(wire: WireInstance): Promise<ElectricalRuleResult<WireInstance>> {
    return this.rpc({ method: 'addWire', wire })
  }

  removeWire(
    wireId: string,
    activeTool: WorkbenchElectricalTool,
  ): Promise<ElectricalRuleResult<WireInstance[]>> {
    return this.rpc({ method: 'removeWire', wireId, activeTool })
  }

  updateWire(
    wireId: string,
    patch: Partial<
      Pick<
        WireInstance,
        | 'fromComponentId'
        | 'fromTerminalId'
        | 'toComponentId'
        | 'toTerminalId'
        | 'color'
        | 'crossSectionMm2'
        | 'ferrule'
        | 'labelTube'
        | 'screwTightened'
        | 'fromScrewTightened'
        | 'toScrewTightened'
        | 'bendOffset'
      >
    >,
  ): Promise<ElectricalRuleResult<WireInstance>> {
    return this.rpc({ method: 'updateWire', wireId, patch })
  }

  syncEditableTopology(params: {
    readonly devices: readonly CircuitDeviceSpec[]
    readonly wires: readonly WireInstance[]
  }): Promise<
    ElectricalRuleResult<{
      readonly devices: readonly CircuitDeviceSpec[]
      readonly wires: readonly WireInstance[]
    }>
  > {
    return this.rpc({
      method: 'syncEditableTopology',
      devices: params.devices,
      wires: params.wires,
    })
  }

  tightenTerminal(
    componentId: string,
    terminalId: string,
    activeTool: WorkbenchElectricalTool,
  ): Promise<ElectricalRuleResult<{ readonly wires: WireInstance[]; readonly tightenedCount: number }>> {
    return this.rpc({ method: 'tightenTerminal', componentId, terminalId, activeTool })
  }

  addComponent(spec: CircuitDeviceSpec): Promise<ElectricalRuleResult<CircuitDeviceSpec>> {
    return this.rpc({ method: 'addComponent', spec })
  }

  removeComponent(componentId: string): Promise<ElectricalRuleResult<CircuitDeviceSpec[]>> {
    return this.rpc({ method: 'removeComponent', componentId })
  }

  setBenchSupplyOn(on: boolean): Promise<boolean> {
    return this.rpc({ method: 'setBenchSupplyOn', on })
  }

  setBreakerClosed(breakerId: string, closed: boolean): Promise<boolean> {
    return this.rpc({ method: 'setBreakerClosed', breakerId, closed })
  }

  setSwitchPressed(switchId: string, pressed: boolean): Promise<boolean> {
    return this.rpc({ method: 'setSwitchPressed', switchId, pressed })
  }

  setMotorBridge(
    motorId: string,
    bridge: MotorBridgeMode,
  ): Promise<ElectricalRuleResult<MotorBridgeMode>> {
    return this.rpc({ method: 'setMotorBridge', motorId, bridge })
  }

  setMotorLoadTorque(motorId: string, torqueNm: number): Promise<boolean> {
    return this.rpc({ method: 'setMotorLoadTorque', motorId, torqueNm })
  }

  setTimerConfig(
    timerId: string,
    patch: Partial<{ mode: 'ON_DELAY' | 'OFF_DELAY'; delaySeconds: number }>,
  ): Promise<boolean> {
    return this.rpc({ method: 'setTimerConfig', timerId, patch })
  }

  setThermalRelayConfig(
    relayId: string,
    patch: Partial<{ ratedCurrentAmps: number; resetMode: 'H' | 'A'; timeConstantS: number }>,
  ): Promise<boolean> {
    return this.rpc({ method: 'setThermalRelayConfig', relayId, patch })
  }

  triggerThermalRelayTest(relayId: string): Promise<boolean> {
    return this.rpc({ method: 'triggerThermalRelayTest', relayId })
  }

  resetThermalRelay(relayId: string): Promise<boolean> {
    return this.rpc({ method: 'resetThermalRelay', relayId })
  }

  setVfdParameters(vfdId: string, patch: Partial<VfdParameters>): Promise<boolean> {
    return this.rpc({ method: 'setVfdParameters', vfdId, patch })
  }

  setVfdExternalInputs(
    vfdId: string,
    inputs: Partial<{ stf: boolean; str: boolean; rh: boolean; rm: boolean; rl: boolean }>,
  ): Promise<boolean> {
    return this.rpc({ method: 'setVfdExternalInputs', vfdId, inputs })
  }

  setVfdPuCommand(
    vfdId: string,
    cmd: Partial<{ run: boolean; reverse: boolean; freqHz: number }>,
  ): Promise<boolean> {
    return this.rpc({ method: 'setVfdPuCommand', vfdId, cmd })
  }

  measureMultimeter(
    mode: MultimeterMode,
    redProbeTerminalKey: string | null,
    blackProbeTerminalKey: string | null,
  ): Promise<MultimeterReading> {
    return this.rpc({
      method: 'measureMultimeter',
      mode,
      redProbeTerminalKey,
      blackProbeTerminalKey,
    })
  }

  resetMultimeterFuse(): Promise<boolean> {
    return this.rpc({ method: 'resetMultimeterFuse' })
  }

  measureClampCurrent(wireId: string): Promise<number> {
    return this.rpc({ method: 'measureClampCurrent', wireId })
  }

  measureTachometerRpm(motorId: string): Promise<number> {
    return this.rpc({ method: 'measureTachometerRpm', motorId })
  }

  testVoltageProbe(targetTerminalKey: string): Promise<boolean> {
    return this.rpc({ method: 'testVoltageProbe', targetTerminalKey })
  }

  injectRandomPracticeFault(
    seed?: number,
  ): Promise<{ readonly faultCount: number; readonly hint: string; readonly blockedByExamLock?: boolean }> {
    return this.rpc({ method: 'injectRandomPracticeFault', seed })
  }

  injectPracticeFaults(
    faults: readonly FaultDecorator[],
  ): Promise<{ readonly faultCount: number; readonly blockedByExamLock?: boolean; readonly hint?: string }> {
    return this.rpc({ method: 'injectPracticeFaults', faults })
  }

  async loadEncryptedExamBundle(
    init: Omit<CircuitEngineInit, 'faults'>,
    bundle: EncryptedFaultBundle,
    passphrase: string,
  ): Promise<{ readonly ok: true; readonly faultCount: number } | { readonly ok: false; readonly message: string }> {
    const res = await this.rpc<
      { readonly ok: true; readonly faultCount: number } | { readonly ok: false; readonly message: string }
    >({ method: 'loadEncryptedExamBundle', init, bundle, passphrase })
    if (res.ok) {
      this.lastSession = {
        kind: 'circuit',
        init: { ...init, faults: [] },
        encryptedExamLocked: false,
      }
      if (init.constructionMode) {
        this.lastConstructionMode = init.constructionMode
      }
      this.lastUnlockedExamArgs = { init, bundle, passphrase }
    }
    return res
  }

  repairFaultTarget(targetId: string): Promise<ElectricalRuleResult<RepairTargetResult>> {
    return this.rpc({ method: 'repairFaultTarget', targetId })
  }

  submitTroubleshootingTicket(
    diagnoses: readonly TroubleshootingDiagnosisItem[],
  ): Promise<TroubleshootingScoreReport> {
    return this.rpc({ method: 'submitTroubleshootingTicket', diagnoses })
  }

  setPaused(paused: boolean): Promise<boolean> {
    return this.rpc({ method: 'setPaused', paused })
  }

  loadAutomationScene(params: {
    readonly sceneId: BenchmarkAutomationSceneId
    readonly brand?: PlcBrand
    readonly targetProfile?: PlcTargetProfile
    readonly wiringMode?: WiringMode
    readonly ioMappings?: readonly IoMappingEntry[]
    readonly cabinetWires?: readonly CabinetWireEndpointLike[]
    readonly cabinetComponents?: readonly CabinetComponentLike[]
    readonly hmiBindings?: readonly SidecarHmiBindingRule[]
    readonly autoStartBuiltinDemo?: boolean
    readonly modbusZeroBased?: boolean
  }): Promise<{ readonly sceneId: BenchmarkAutomationSceneId; readonly title: string }> {
    this.lastSession = { kind: 'automation', params }
    this.lastTroubleshootingRecovery = null
    this.lastUnlockedExamArgs = null
    this.lastAutomationRunning = this.lastExternalDriver
      ? false
      : Boolean(params.autoStartBuiltinDemo)
    return this.rpc({ method: 'loadAutomationScene', ...params })
  }

  unloadAutomationScene(): Promise<boolean> {
    this.lastExternalDriver = null
    this.lastAutomationRunning = false
    return this.rpc({ method: 'unloadAutomationScene' })
  }

  syncCabinetWiringTopology(
    wires: readonly CabinetWireEndpointLike[],
    components: readonly CabinetComponentLike[],
  ): Promise<IoMappingEntry[]> {
    return this.rpc({ method: 'syncCabinetWiringTopology', wires, components })
  }

  reconfigureExternalPlcSession(
    hmiBindings?: readonly SidecarHmiBindingRule[],
  ): Promise<SidecarConnectionEvent | null> {
    return this.rpc({ method: 'reconfigureExternalPlcSession', hmiBindings })
  }

  setAutomationWiringMode(wiringMode: WiringMode): Promise<WiringMode> {
    return this.rpc({ method: 'setAutomationWiringMode', wiringMode })
  }

  setAutomationBrandProfile(params: {
    readonly brand: PlcBrand
    readonly targetProfile: PlcTargetProfile
    readonly regenerateTemplate?: boolean
    readonly mitsubishiPhysicalInputArea?: 'M' | 'X_EXT'
    readonly modbusPreset?: ModbusBrandPreset
    readonly modbusZeroBased?: boolean
  }): Promise<IoMappingEntry[]> {
    return this.rpc({ method: 'setAutomationBrandProfile', ...params })
  }

  setAutomationIoMappings(
    entries: readonly IoMappingEntry[],
    forceSystemDerived = false,
  ): Promise<{ readonly ok: boolean; readonly error?: string }> {
    return this.rpc({ method: 'setAutomationIoMappings', entries, forceSystemDerived })
  }

  setBuiltinPlcRunning(running: boolean): Promise<boolean> {
    if (this.lastExternalDriver === null) {
      this.lastAutomationRunning = running
    }
    return this.rpc({ method: 'setBuiltinPlcRunning', running })
  }

  resetAutomationScene(): Promise<boolean> {
    return this.rpc({ method: 'resetAutomationScene' })
  }

  loadCustomStSource(
    source: string,
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }> {
    return this.rpc({ method: 'loadCustomStSource', source })
  }

  compileLadderSource(source: string): Promise<LadderCompileResult> {
    return this.rpc({ method: 'compileLadderSource', source })
  }

  downloadLadderProgram(
    source: string,
    autoRun = true,
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }> {
    if (this.lastExternalDriver === null) {
      this.lastAutomationRunning = autoRun
    }
    return this.rpc({ method: 'downloadLadderProgram', source, autoRun })
  }

  restoreAutomationDemoProgram(autoRun = true): Promise<boolean> {
    if (this.lastExternalDriver === null) {
      this.lastAutomationRunning = autoRun
    }
    return this.rpc({ method: 'restoreAutomationDemoProgram', autoRun })
  }

  runLadderSelfCheck(params: {
    readonly sceneId: BenchmarkAutomationSceneId
    readonly source: string
    readonly brand?: PlcBrand
    readonly targetProfile?: PlcTargetProfile
    readonly wiringMode?: WiringMode
    readonly ioMappings?: readonly IoMappingEntry[]
    readonly cabinetWires?: readonly CabinetWireEndpointLike[]
    readonly cabinetComponents?: readonly CabinetComponentLike[]
  }): Promise<LadderSelfCheckResult> {
    return this.rpc({ method: 'runLadderSelfCheck', ...params })
  }

  setAutomationOperatorControl(controlId: string, value: number | boolean): Promise<boolean> {
    return this.rpc({ method: 'setAutomationOperatorControl', controlId, value })
  }

  setPortForceDigital(portId: string, enabled: boolean, value: boolean): Promise<boolean> {
    return this.rpc({ method: 'setPortForceDigital', portId, enabled, value })
  }

  setPortForceAnalog(portId: string, enabled: boolean, rawValue: number): Promise<boolean> {
    return this.rpc({ method: 'setPortForceAnalog', portId, enabled, rawValue })
  }

  setHmiRegister(regIndex: number, value: number): Promise<boolean> {
    return this.rpc({ method: 'setHmiRegister', regIndex, value })
  }

  setSimSpeed(speed: SimSpeedMultiplier): Promise<SimSpeedMultiplier> {
    this.lastSimSpeed = speed
    return this.rpc({ method: 'setSimSpeed', speed })
  }

  connectExternalPlcMock(params: {
    readonly driver: PlcDriverKind
    readonly cpuRunning: boolean
    readonly mockPreset?: 'echo' | 'vfd_drive' | 'multi_speed'
    readonly regenerateTemplate?: boolean
  }): Promise<SidecarConnectionEvent> {
    if (params.driver !== 'BUILTIN_IEC') {
      this.lastExternalDriver = params.driver
      this.lastAutomationRunning = false
    }
    return this.rpc({ method: 'connectExternalPlcMock', ...params })
  }

  setMockPlcCpuRunning(running: boolean): Promise<SidecarConnectionEvent | null> {
    return this.rpc({ method: 'setMockPlcCpuRunning', running })
  }

  simulateMockPlcCrash(): Promise<PlcBridgeSessionSnapshot> {
    return this.rpc({ method: 'simulateMockPlcCrash' })
  }

  connectExternalPlcSidecar(params: {
    readonly port: number
    readonly sessionTokenHex: string
    readonly config: Omit<SidecarHandshakeConfig, 'sessionEpoch'>
    readonly regenerateTemplate?: boolean
  }): Promise<SidecarConnectionEvent> {
    if (params.config.driver !== 'BUILTIN_IEC') {
      this.lastExternalDriver = params.config.driver
      this.lastAutomationRunning = false
    }
    return this.rpc({ method: 'connectExternalPlcSidecar', ...params })
  }

  disconnectExternalPlc(switchToBuiltin = false): Promise<PlcBridgeSessionSnapshot> {
    if (switchToBuiltin) {
      this.lastExternalDriver = null
      this.lastAutomationRunning = false
    } else {
      this.lastAutomationRunning = false
    }
    return this.rpc({ method: 'disconnectExternalPlc', switchToBuiltin })
  }

  disconnectExternalPlcKeepConfig(
    code: 'ok' | 'connection_cancelled' = 'ok',
    detail?: string,
  ): Promise<PlcBridgeSessionSnapshot> {
    this.lastAutomationRunning = false
    return this.rpc({ method: 'disconnectExternalPlcKeepConfig', code, detail })
  }

  reportExternalTransportDrop(reason: string): Promise<PlcBridgeSessionSnapshot> {
    this.lastAutomationRunning = false
    return this.rpc({ method: 'reportExternalTransportDrop', reason })
  }

  dispose(): void {
    this.disposed = true
    if (this.recoveryTimer !== null) {
      clearTimeout(this.recoveryTimer)
      this.recoveryTimer = null
    }
    if (this.fallbackTimer) {
      clearInterval(this.fallbackTimer)
      this.fallbackTimer = null
    }
    if (this.worker) {
      this.worker.terminate()
      this.worker = null
    }
    this.rejectAllPending(new Error('sim_client_disposed'))
    this.listeners.clear()
    this.lifecycleListeners.clear()
  }
}
