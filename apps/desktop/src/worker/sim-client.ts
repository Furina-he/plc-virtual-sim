import {
  UPI_BYTE_LENGTH,
  UpiSeqLockBuffer,
  type ConstructionMode,
  type ElectricalRuleResult,
  type EncryptedFaultBundle,
  type FaultDecorator,
  type MotorBridgeMode,
  type WireInstance,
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
import { SIM_FIXED_DT_MS, SimKernel, type RepairTargetResult } from '@plc-sim/sim-worker'
import {
  serializeCircuitState,
  type SerializedCircuitSnapshot,
  type SimRpcPayload,
  type SimRpcRequest,
  type SimWorkerOutbound,
} from './sim-protocol'
import { dispatchSimKernelCommand } from './sim-dispatch'

type SnapshotListener = (snapshot: SerializedCircuitSnapshot) => void

interface PendingRpc {
  readonly resolve: (value: unknown) => void
  readonly reject: (err: Error) => void
}

/**
 * Typed main-thread client communicating with the 100Hz `sim.worker.ts` Web Worker.
 * Automatically attaches a 1024-byte `SharedArrayBuffer` UPI SeqLock ring when
 * `crossOriginIsolated` is true, and degrades cleanly to in-memory `SimKernel` in
 * Node/Vitest headless test runners where `Worker` is unavailable.
 */
export class SimWorkerClient {
  private worker: Worker | null = null
  private fallbackKernel: SimKernel | null = null
  private fallbackTimer: ReturnType<typeof setInterval> | null = null
  private fallbackPaused = false

  private readonly sharedSab: SharedArrayBuffer | null
  private readonly sharedUpi: UpiSeqLockBuffer | null
  private nextRequestId = 1
  private readonly pending = new Map<number, PendingRpc>()
  private readonly listeners = new Set<SnapshotListener>()
  private latestSnapshot: SerializedCircuitSnapshot | null = null
  private disposed = false

  constructor() {
    const canSab =
      typeof SharedArrayBuffer !== 'undefined' &&
      (typeof crossOriginIsolated === 'undefined' || crossOriginIsolated === true)
    this.sharedSab = canSab ? new SharedArrayBuffer(UPI_BYTE_LENGTH) : null
    this.sharedUpi = this.sharedSab ? new UpiSeqLockBuffer(this.sharedSab) : null

    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./sim.worker.ts', import.meta.url), {
          type: 'module',
        })
        this.worker.addEventListener('message', (evt: MessageEvent<SimWorkerOutbound>) => {
          const msg = evt.data
          if (!msg) return
          if (msg.type === 'snapshot') {
            this.latestSnapshot = msg.snapshot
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

  private emitFallbackSnapshot(): void {
    if (!this.fallbackKernel) return
    const engine = this.fallbackKernel.getCircuitEngine()
    const upiSnap = this.fallbackKernel.upi.readSnapshot()
    const snap = serializeCircuitState({
      snap: this.fallbackKernel.getLastCircuitSnapshot(),
      constructionMode: engine?.getConstructionMode() ?? 'fast',
      mainPowerEnergized: engine?.isMainPowerEnergized() ?? false,
      devices: engine?.getDevices() ?? [],
      wireInstances: engine?.getWires() ?? [],
      switchesPressed: engine?.getSwitchesPressedSnapshot() ?? {},
      audit: this.fallbackKernel.getTroubleshootingAuditSummary(),
      upiHeader: {
        tick: upiSnap.telemetry.tick,
        solverTimeUs: upiSnap.telemetry.solverTimeUs,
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

    if (this.worker) {
      const requestId = this.nextRequestId++
      const req: SimRpcRequest = { ...payload, requestId }
      return new Promise<T>((resolve, reject) => {
        this.pending.set(requestId, {
          resolve: (v) => resolve(v as T),
          reject,
        })
        this.worker!.postMessage(req)
      })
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
    return this.rpc({ method: 'loadLab', labId, constructionMode })
  }

  loadCircuit(init: CircuitEngineInit): Promise<void> {
    return this.rpc({ method: 'loadCircuit', init })
  }

  setConstructionMode(mode: ConstructionMode): Promise<ConstructionMode> {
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

  injectRandomPracticeFault(seed?: number): Promise<{ readonly faultCount: number; readonly hint: string }> {
    return this.rpc({ method: 'injectRandomPracticeFault', seed })
  }

  injectPracticeFaults(faults: readonly FaultDecorator[]): Promise<{ readonly faultCount: number }> {
    return this.rpc({ method: 'injectPracticeFaults', faults })
  }

  loadEncryptedExamBundle(
    init: Omit<CircuitEngineInit, 'faults'>,
    bundle: EncryptedFaultBundle,
    passphrase: string,
  ): Promise<{ readonly ok: true; readonly faultCount: number } | { readonly ok: false; readonly message: string }> {
    return this.rpc({ method: 'loadEncryptedExamBundle', init, bundle, passphrase })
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

  dispose(): void {
    this.disposed = true
    if (this.fallbackTimer) {
      clearInterval(this.fallbackTimer)
      this.fallbackTimer = null
    }
    if (this.worker) {
      this.worker.terminate()
      this.worker = null
    }
    for (const p of this.pending.values()) {
      p.reject(new Error('sim_client_disposed'))
    }
    this.pending.clear()
    this.listeners.clear()
  }
}
