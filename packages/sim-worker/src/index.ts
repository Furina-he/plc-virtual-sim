import {
  decryptFaultBundle,
  resolveDriverIoProfile,
  terminalKey,
  tightenWiresAtTerminal,
  UPI_AI_COUNT,
  UPI_AO_COUNT,
  UPI_DI_BYTES,
  UPI_DO_BYTES,
  UPI_STATUS_DISCONNECTED_FROZEN,
  UPI_STATUS_EXTERNAL_PLC_LOCKED_1X,
  UPI_STATUS_LIVE_FAULT_ACTIVE,
  UpiSeqLockBuffer,
  validateAndPrepareWireAddition,
  validateWireRemoval,
  type ConstructionMode,
  type ElectricalRuleResult,
  type EncryptedFaultBundle,
  type FaultDecorator,
  type IoMappingEntry,
  type IPlcBridgeAdapter,
  type MotorBridgeMode,
  type PlcBrand,
  type PlcConnectionState,
  type PlcDriverKind,
  type PlcTargetProfile,
  type SidecarConnectionEvent,
  type SidecarHandshakeConfig,
  type WireInstance,
  type WiringMode,
  type WorkbenchElectricalTool,
} from '@plc-sim/core'
import {
  buildStandardElectricalLabNetlist,
  CircuitSimulationEngine,
  gradeTroubleshootingTicket,
  type CircuitDeviceSpec,
  type CircuitEngineInit,
  type CircuitStepSnapshot,
  type MultimeterMode,
  type MultimeterReading,
  type StandardElectricalLabId,
  type TroubleshootingDiagnosisItem,
  type TroubleshootingScoreReport,
} from '@plc-sim/circuit-solver'
import {
  AutomationSceneCoordinator,
  type AutomationRuntimeStatus,
} from './automation/automation-runner'
import {
  type AutomationSceneSnapshot,
  type BenchmarkAutomationSceneId,
  type BenchmarkSceneDefinition,
} from './automation/benchmark-scenes'
import {
  PlcBridgeSession,
  type PlcBridgeSessionSnapshot,
} from './plc-bridge-session'

export const SIM_FIXED_HZ = 100
export const SIM_FIXED_DT_MS = 10
export const SIM_FIXED_DT_S = 0.01
export const EXTERNAL_PLC_WATCHDOG_TIMEOUT_MS = 60

export type SimSpeedMultiplier = 1 | 2 | 5

export function isExternalPlcDriver(driver: PlcDriverKind): boolean {
  return driver !== 'BUILTIN_IEC'
}

/**
 * Enforces the domain invariant: external simulators or physical PLCs
 * MUST lock simulation speed to 1.0x to prevent external timer drift.
 */
export function resolveEffectiveSimSpeed(
  driver: PlcDriverKind,
  requestedSpeed: SimSpeedMultiplier,
): SimSpeedMultiplier {
  return isExternalPlcDriver(driver) ? 1 : requestedSpeed
}

export interface SimWatchdogState {
  readonly driver: PlcDriverKind
  readonly connectionState: PlcConnectionState
  readonly missedCycles: number
  readonly speedMultiplier: SimSpeedMultiplier
}

export interface TroubleshootingAuditSummary {
  readonly hasActiveAssessment: boolean
  readonly totalFaultCount: number
  readonly liveSafetyViolationCount: number
  readonly multimeterFuseBlown: boolean
  readonly hasPostEditMeasurement: boolean
}

export interface RepairTargetResult {
  readonly repairedCount: number
  readonly misreplacedHealthy: boolean
}

function wireConnection(wire: WireInstance): string {
  return JSON.stringify([
    terminalKey(wire.fromComponentId, wire.fromTerminalId),
    terminalKey(wire.toComponentId, wire.toTerminalId),
  ].sort())
}

function hasLiveElectricalAnomaly(snapshot: CircuitStepSnapshot): boolean {
  return snapshot.shortCircuitDetected ||
    [...snapshot.breakers.values()].some((b) => b.tripped) ||
    [...snapshot.thermalRelays.values()].some((fr) => fr.tripped) ||
    [...snapshot.motors.values()].some((motor) => motor.phaseLossDetected) ||
    [...snapshot.wires.values()].some((wire) => wire.overcurrent) ||
    snapshot.events.some((event) => event.severity === 'warn' || event.severity === 'error')
}

/**
 * Headless 100Hz simulation kernel coordinator (`SimWorker`).
 * Owns the UPI writer side, runs the dual-channel AC/DC MNA circuit engine,
 * enforces live-wiring / tool safety rules (`F-203` / `AC-4`), external-PLC
 * 1.0x speed lock, and safe zeroing (`DisconnectedFrozen`) after 3 missed cycles (60ms).
 */
export class SimKernel {
  readonly upi: UpiSeqLockBuffer
  private tick = 0
  private driver: PlcDriverKind = 'BUILTIN_IEC'
  private connectionState: PlcConnectionState = 'Configured'
  private requestedSpeed: SimSpeedMultiplier = 1
  private missedExternalCycles = 0

  private circuitEngine: CircuitSimulationEngine | null = null
  private lastCircuitSnapshot: CircuitStepSnapshot | null = null
  private assessmentFaults: FaultDecorator[] = []
  private assessmentDevices: CircuitDeviceSpec[] = []
  private assessmentConnections: string[] = []
  private liveWiringViolationCount = 0
  private removedHealthyComponentIds: string[] = []
  private measuredCircuitRevision: number | null = null

  readonly automation: AutomationSceneCoordinator
  readonly plcBridge: PlcBridgeSession
  private lastAutomationSnapshot: AutomationSceneSnapshot | null = null

  constructor(buffer?: SharedArrayBuffer) {
    this.upi = new UpiSeqLockBuffer(buffer)
    this.automation = new AutomationSceneCoordinator(this.upi)
    this.plcBridge = new PlcBridgeSession({
      readOutgoingIo: () => {
        const io = this.automation.readOutgoingPlcInputs()
        return { diBytes: io.diBytes, aiValues: io.aiValues, tick: this.tick }
      },
      applyIncomingIo: (doBytes, aoValues, rttUs, plcRunning) => {
        this.automation.applyExternalPlcOutputs(doBytes, aoValues)
        this.recordExternalSyncSuccess(plcRunning, rttUs)
      },
      drainOutgoingHmiDeltas: () => this.automation.drainDirtyHmiDeltas(),
      applyIncomingHmiDeltas: (entries) => this.automation.applyExternalHmiDeltas(entries),
      onFreezeOutputs: () => {
        this.connectionState = 'DisconnectedFrozen'
        this.automation.zeroAllOutputs()
        this.freezeOutputs()
      },
    })
  }

  configureDriver(driver: PlcDriverKind, state: PlcConnectionState): void {
    this.driver = driver
    this.connectionState = state
    this.missedExternalCycles = 0
    if (state === 'DisconnectedFrozen') {
      this.freezeOutputs()
    }
  }

  setRequestedSpeed(speed: SimSpeedMultiplier): SimSpeedMultiplier {
    this.requestedSpeed = speed
    return this.getEffectiveSpeed()
  }

  getEffectiveSpeed(): SimSpeedMultiplier {
    return resolveEffectiveSimSpeed(this.driver, this.requestedSpeed)
  }

  getState(): SimWatchdogState {
    return {
      driver: this.driver,
      connectionState: this.connectionState,
      missedCycles: this.missedExternalCycles,
      speedMultiplier: this.getEffectiveSpeed(),
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Electrical Circuit & Tool Safety Integration (P2a)                       */
  /* ------------------------------------------------------------------------ */

  loadElectricalCircuit(init: CircuitEngineInit): CircuitSimulationEngine {
    this.circuitEngine = new CircuitSimulationEngine(init)
    this.lastCircuitSnapshot = null
    this.assessmentFaults = (init.faults ?? []).map((fault) => ({ ...fault }))
    this.assessmentDevices = init.devices.map((device) => ({ ...device }))
    this.assessmentConnections = init.wires.map(wireConnection).sort()
    this.liveWiringViolationCount = 0
    this.removedHealthyComponentIds = []
    this.measuredCircuitRevision = null
    return this.circuitEngine
  }

  loadStandardElectricalLab(
    labId: StandardElectricalLabId,
    options: {
      readonly constructionMode?: ConstructionMode
      readonly faults?: readonly FaultDecorator[]
    } = {},
  ): CircuitSimulationEngine {
    const tpl = buildStandardElectricalLabNetlist(labId)
    return this.loadElectricalCircuit({
      devices: tpl.devices,
      wires: tpl.wires,
      constructionMode: options.constructionMode ?? 'fast',
      faults: options.faults ?? [],
    })
  }

  getCircuitEngine(): CircuitSimulationEngine | null {
    return this.circuitEngine
  }

  getLastCircuitSnapshot(): CircuitStepSnapshot | null {
    return this.lastCircuitSnapshot
  }

  setConstructionMode(mode: ConstructionMode): void {
    this.circuitEngine?.setConstructionMode(mode)
  }

  setFaults(faults: readonly FaultDecorator[]): void {
    this.circuitEngine?.setFaults(faults)
  }

  addWire(wire: WireInstance): ElectricalRuleResult<WireInstance> {
    if (!this.circuitEngine) {
      return { ok: true, value: wire }
    }
    const res = validateAndPrepareWireAddition({
      wire,
      existingWires: this.circuitEngine.getWires(),
      circuitEnergized: this.circuitEngine.isMainPowerEnergized(),
      constructionMode: this.circuitEngine.getConstructionMode(),
    })
    if (res.ok) {
      this.circuitEngine.setWires([...this.circuitEngine.getWires(), res.value])
    }
    return this.auditElectricalRule(res)
  }

  removeWire(
    wireId: string,
    activeTool: WorkbenchElectricalTool,
  ): ElectricalRuleResult<WireInstance[]> {
    if (!this.circuitEngine) {
      return { ok: true, value: [] }
    }
    const res = validateWireRemoval({
      wireId,
      existingWires: this.circuitEngine.getWires(),
      circuitEnergized: this.circuitEngine.isMainPowerEnergized(),
      constructionMode: this.circuitEngine.getConstructionMode(),
      activeTool,
    })
    if (res.ok) {
      this.circuitEngine.setWires(res.value)
    }
    return this.auditElectricalRule(res)
  }

  setMotorBridge(motorId: string, bridge: MotorBridgeMode): ElectricalRuleResult<MotorBridgeMode> {
    if (!this.circuitEngine) {
      return { ok: false, code: 'component_not_found', message: '尚未加载电路。' }
    }
    return this.auditElectricalRule(this.circuitEngine.setMotorBridge(motorId, bridge))
  }

  addComponent(spec: CircuitDeviceSpec): ElectricalRuleResult<CircuitDeviceSpec> {
    if (!this.circuitEngine) {
      return { ok: false, code: 'component_not_found', message: '尚未加载电路。' }
    }
    return this.auditElectricalRule(this.circuitEngine.addDevice(spec))
  }

  removeComponent(componentId: string): ElectricalRuleResult<CircuitDeviceSpec[]> {
    if (!this.circuitEngine) {
      return { ok: false, code: 'component_not_found', message: '尚未加载电路。' }
    }
    const result = this.circuitEngine.removeDevice(componentId)
    if (result.ok && !this.assessmentFaults.some(
      (fault) => fault.targetId === componentId || fault.targetId.startsWith(`${componentId}:`),
    )) {
      this.removedHealthyComponentIds.push(componentId)
    }
    return this.auditElectricalRule(result)
  }

  /**
   * Repairs/replaces a suspected faulty wire, terminal, contact, or device in-place
   * after power-off. Keeps `assessmentFaults` intact for ticket grading while clearing
   * matching live fault decorators from the active engine; repairing a healthy target
   * is audited in `removedHealthyComponentIds`.
   */
  repairFaultTarget(targetId: string): ElectricalRuleResult<RepairTargetResult> {
    if (!this.circuitEngine) {
      return { ok: false, code: 'component_not_found', message: '尚未加载电路。' }
    }
    if (this.circuitEngine.isMainPowerEnergized()) {
      return this.auditElectricalRule({
        ok: false,
        code: 'live_wiring_forbidden',
        message: '主断路器 QF 合闸带电期间禁止拆修更换元器件或导线，请先拉闸断电。',
      })
    }
    const active = this.circuitEngine.getFaults()
    const matchesTarget = (faultTarget: string): boolean => {
      if (faultTarget === targetId) return true
      if (!targetId.includes(':') && faultTarget.startsWith(`${targetId}:`)) return true
      return false
    }
    const remaining = active.filter((f) => !matchesTarget(f.targetId))
    const repairedCount = active.length - remaining.length
    if (repairedCount > 0) {
      this.circuitEngine.setFaults(remaining)
      return { ok: true, value: { repairedCount, misreplacedHealthy: false } }
    }

    const wasAssessmentFault = this.assessmentFaults.some((f) => matchesTarget(f.targetId))
    if (!wasAssessmentFault && !this.removedHealthyComponentIds.includes(targetId)) {
      this.removedHealthyComponentIds.push(targetId)
    }
    return {
      ok: true,
      value: { repairedCount: 0, misreplacedHealthy: !wasAssessmentFault },
    }
  }

  /**
   * Decrypts a teacher-exported PBKDF2 + AES-256-GCM fault bundle strictly inside
   * the simulation kernel so plaintext fault targets never enter renderer state.
   */
  async loadEncryptedExamBundle(
    init: Omit<CircuitEngineInit, 'faults'>,
    bundle: EncryptedFaultBundle,
    passphrase: string,
  ): Promise<{ readonly ok: true; readonly faultCount: number } | { readonly ok: false; readonly message: string }> {
    try {
      const decrypted = await decryptFaultBundle(bundle, passphrase)
      this.loadElectricalCircuit({ ...init, faults: decrypted })
      return { ok: true, faultCount: decrypted.length }
    } catch {
      return { ok: false, message: '考核口令错误或加密故障包已损坏，无法解锁。' }
    }
  }

  injectPracticeFaults(faults: readonly FaultDecorator[]): { readonly faultCount: number } {
    if (!this.circuitEngine) {
      return { faultCount: 0 }
    }
    this.assessmentFaults = faults.map((f) => ({ ...f }))
    this.assessmentDevices = this.circuitEngine.getDevices().map((d) => ({ ...d }))
    this.assessmentConnections = this.circuitEngine.getWires().map(wireConnection).sort()
    this.liveWiringViolationCount = 0
    this.removedHealthyComponentIds = []
    this.measuredCircuitRevision = null
    this.circuitEngine.setFaults(this.assessmentFaults)
    return { faultCount: this.assessmentFaults.length }
  }

  injectRandomPracticeFault(seed?: number): { readonly faultCount: number; readonly hint: string } {
    if (!this.circuitEngine) {
      return { faultCount: 0, hint: '尚未加载电路。' }
    }
    const candidates: FaultDecorator[] = []
    const wires = this.circuitEngine.getWires()
    const devices = this.circuitEngine.getDevices()

    // Prefer realistic control-circuit wires and contactor coils/contacts
    for (const w of wires) {
      if (w.color === 'CTRL_RED' || w.color === 'CTRL_BLACK' || w.color === 'N_LIGHT_BLUE') {
        candidates.push({
          id: `practice_open_${w.id}`,
          targetId: w.id,
          kind: 'OPEN_CIRCUIT',
        })
      }
    }
    for (const d of devices) {
      if (d.kind === 'CONTACTOR' || d.kind === 'RELAY') {
        candidates.push({
          id: `practice_loose_${d.id}_a1`,
          targetId: `${d.id}:A1`,
          kind: 'LOOSE_TERMINAL',
          overrideResistanceOhm: 1800,
        })
        candidates.push({
          id: `practice_coil_${d.id}`,
          targetId: d.id,
          kind: 'COIL_BURNED',
        })
      }
      if (d.kind === 'THERMAL_RELAY') {
        candidates.push({
          id: `practice_fr_${d.id}`,
          targetId: `${d.id}:95-96`,
          kind: 'OPEN_CIRCUIT',
        })
      }
    }

    if (candidates.length === 0) {
      return { faultCount: 0, hint: '当前电路暂无可注入的实训故障候选点。' }
    }

    const idx =
      seed !== undefined
        ? Math.abs(Math.floor(seed)) % candidates.length
        : Math.floor(Math.random() * candidates.length)
    const chosen = candidates[idx]!
    this.injectPracticeFaults([chosen])
    return {
      faultCount: 1,
      hint: '已随机注入 1 处隐藏故障（断线 / 虚接 / 线圈或触点异常），请合闸观察现象并使用万用表分段定位。',
    }
  }

  resetMultimeterFuse(): void {
    this.circuitEngine?.resetMultimeterFuse()
  }

  getTroubleshootingAuditSummary(): TroubleshootingAuditSummary {
    const engine = this.circuitEngine
    return {
      hasActiveAssessment: this.assessmentFaults.length > 0,
      totalFaultCount: this.assessmentFaults.length,
      liveSafetyViolationCount:
        this.liveWiringViolationCount + (engine?.getLiveResistanceViolationCount() ?? 0),
      multimeterFuseBlown: engine?.isMultimeterFuseBlown() ?? false,
      hasPostEditMeasurement:
        engine !== null && this.measuredCircuitRevision === engine.getCircuitRevision(),
    }
  }

  private auditElectricalRule<T>(result: ElectricalRuleResult<T>): ElectricalRuleResult<T> {
    if (!result.ok && result.code === 'live_wiring_forbidden') {
      this.liveWiringViolationCount += 1
    }
    return result
  }

  tightenTerminal(
    componentId: string,
    terminalId: string,
    activeTool: WorkbenchElectricalTool,
  ): ElectricalRuleResult<{ readonly wires: WireInstance[]; readonly tightenedCount: number }> {
    if (!this.circuitEngine) {
      return { ok: true, value: { wires: [], tightenedCount: 0 } }
    }
    const res = tightenWiresAtTerminal({
      componentId,
      terminalId,
      existingWires: this.circuitEngine.getWires(),
      activeTool,
    })
    if (res.ok) {
      this.circuitEngine.setWires(res.value.wires)
    }
    return res
  }

  measureMultimeter(
    mode: MultimeterMode,
    redProbeTerminalKey: string | null,
    blackProbeTerminalKey: string | null,
  ): MultimeterReading {
    if (!this.circuitEngine) {
      return {
        mode,
        numericValue: null,
        unit: mode === 'VAC' ? 'V~' : mode === 'VDC' ? 'V⎓' : 'Ω',
        displayText: mode === 'OFF' ? 'OFF' : '---.-',
        continuityBeep: false,
        fuseBlown: false,
        errorCode: 'probe_disconnected',
      }
    }
    const reading = this.circuitEngine.measureMultimeter(mode, redProbeTerminalKey, blackProbeTerminalKey)
    if ((mode === 'VAC' || mode === 'VDC') && reading.numericValue !== null &&
      !reading.errorCode && this.circuitEngine.getLastSnapshot()) {
      this.measuredCircuitRevision = this.circuitEngine.getCircuitRevision()
    }
    return reading
  }

  /** Answers and evidence stay in the kernel; students submit only diagnoses. */
  submitTroubleshootingTicket(diagnoses: readonly TroubleshootingDiagnosisItem[]): TroubleshootingScoreReport {
    const extraHealthyReplacements = this.removedHealthyComponentIds.filter((id) =>
      !diagnoses.some((diagnosis) =>
        (diagnosis.targetId === id || diagnosis.targetId.startsWith(`${id}:`)) &&
        !this.assessmentFaults.some((fault) => fault.targetId === diagnosis.targetId && fault.kind === diagnosis.kind),
      ),
    ).length
    return gradeTroubleshootingTicket(this.assessmentFaults, {
      diagnoses,
      circuitVerifiedHealthy: this.isCircuitVerifiedHealthy(),
      misreplacedHealthyCount: extraHealthyReplacements,
      liveSafetyViolationCount: this.liveWiringViolationCount +
        (this.circuitEngine?.getLiveResistanceViolationCount() ?? 0),
    })
  }

  private isCircuitVerifiedHealthy(): boolean {
    const engine = this.circuitEngine
    const snapshot = engine?.getLastSnapshot()
    if (!engine || !snapshot || engine.getFaults().length > 0 ||
      this.measuredCircuitRevision !== engine.getCircuitRevision() ||
      snapshot.energizedNodeIds.length === 0 || hasLiveElectricalAnomaly(snapshot) ||
      (engine.getConstructionMode() === 'strict' &&
        engine.getWires().some((wire) => !wire.screwTightened)) ||
      [...snapshot.breakers.values()].some((breaker) => !breaker.closed)) return false

    const devices = engine.getDevices()
    if (devices.length !== this.assessmentDevices.length || !this.assessmentDevices.every((expected) =>
      devices.some((device) => device.id === expected.id && device.kind === expected.kind) &&
      (expected.kind !== 'MOTOR_3P' || snapshot.motors.get(expected.id)?.bridge === (expected.motorBridge ?? 'Y')),
    )) return false

    const connections = engine.getWires().map(wireConnection).sort()
    return connections.length === this.assessmentConnections.length &&
      connections.every((connection, i) => connection === this.assessmentConnections[i])
  }

  measureClampCurrent(wireId: string): number {
    return this.circuitEngine?.measureClampCurrent(wireId) ?? 0
  }

  measureTachometerRpm(motorId: string): number {
    return this.circuitEngine?.measureTachometerRpm(motorId) ?? 0
  }

  testVoltageProbeNeonLit(targetTerminalKey: string): boolean {
    return this.circuitEngine?.testVoltageProbeNeonLit(targetTerminalKey) ?? false
  }

  /* ------------------------------------------------------------------------ */
  /* Automation Scenes, Free I/O, Built-in Soft PLC & External Bridge (P3)    */
  /* ------------------------------------------------------------------------ */

  loadAutomationScene(
    sceneId: BenchmarkAutomationSceneId,
    options: {
      readonly brand?: PlcBrand
      readonly targetProfile?: PlcTargetProfile
      readonly wiringMode?: WiringMode
      readonly ioMappings?: readonly IoMappingEntry[]
      readonly autoStartBuiltinDemo?: boolean
    } = {},
  ): BenchmarkSceneDefinition {
    this.plcBridge.bumpEpoch()
    this.circuitEngine = null
    this.lastCircuitSnapshot = null
    const def = this.automation.loadScene(sceneId, options)
    this.lastAutomationSnapshot = this.automation.getStatus()?.sceneSnapshot ?? null
    return def
  }

  unloadAutomationScene(): void {
    this.automation.unload()
    this.lastAutomationSnapshot = null
  }

  getAutomationStatus(): AutomationRuntimeStatus | null {
    return this.automation.getStatus()
  }

  getLastAutomationSnapshot(): AutomationSceneSnapshot | null {
    return this.lastAutomationSnapshot
  }

  async connectExternalPlc(
    adapter: IPlcBridgeAdapter,
    config: Omit<SidecarHandshakeConfig, 'sessionEpoch'>,
    options?: { readonly autoStartLoop?: boolean; readonly regenerateTemplate?: boolean },
  ): Promise<SidecarConnectionEvent> {
    this.driver = config.driver
    this.missedExternalCycles = 0
    if (isExternalPlcDriver(config.driver)) {
      this.automation.setBuiltinPlcRunning(false)
      const prof = resolveDriverIoProfile(config.driver)
      this.automation.setBrandAndProfile(
        prof.brand,
        prof.targetProfile,
        Boolean(options?.regenerateTemplate),
      )
    }
    const evt = await this.plcBridge.connect(adapter, config, {
      autoStartLoop: options?.autoStartLoop,
    })
    this.connectionState = evt.state
    this.upi.writeFrame((w) => {
      w.setSimSpeedPermille(this.getEffectiveSpeed() * 1000)
      w.setStatusFlags(this.statusFlags())
    })
    return evt
  }

  async disconnectExternalPlc(switchToBuiltin = false): Promise<void> {
    await this.plcBridge.disconnect(switchToBuiltin)
    if (switchToBuiltin) {
      this.driver = 'BUILTIN_IEC'
      this.connectionState = 'Configured'
      this.missedExternalCycles = 0
    } else {
      this.connectionState = 'DisconnectedFrozen'
      this.automation.zeroAllOutputs()
      this.freezeOutputs()
    }
    this.upi.writeFrame((w) => {
      w.setSimSpeedPermille(this.getEffectiveSpeed() * 1000)
      w.setStatusFlags(this.statusFlags())
    })
  }

  getPlcBridgeSnapshot(): PlcBridgeSessionSnapshot {
    const bridgeSnap = this.plcBridge.getSnapshot()
    return {
      ...bridgeSnap,
      driver: this.driver,
      state: this.connectionState,
      missedCycles: Math.max(bridgeSnap.missedCycles, this.missedExternalCycles),
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Watchdog & 100Hz Fixed-Step Advance                                      */
  /* ------------------------------------------------------------------------ */

  /**
   * Records a missed external PLC 20ms cycle. At 3 consecutive misses (60ms),
   * immediately transitions to `DisconnectedFrozen` and zeros all DO/AO outputs.
   */
  recordMissedExternalCycle(): PlcConnectionState {
    if (!isExternalPlcDriver(this.driver)) return this.connectionState
    this.missedExternalCycles += 1
    if (this.missedExternalCycles >= 3) {
      this.connectionState = 'DisconnectedFrozen'
      this.freezeOutputs()
    }
    return this.connectionState
  }

  recordExternalSyncSuccess(plcRunning: boolean, rttUs: number): void {
    this.missedExternalCycles = 0
    this.connectionState = plcRunning ? 'PlcRunSynced' : 'BridgeReady'
    this.upi.writeFrame((w) => {
      w.setTick(this.tick)
      w.setSidecarRttUs(rttUs)
      w.setSimSpeedPermille(this.getEffectiveSpeed() * 1000)
      w.setStatusFlags(this.statusFlags())
    })
  }

  stepOnce(solverTimeUs?: number): number {
    this.tick += 1
    let effectiveSolverUs = solverTimeUs ?? 0

    if (this.circuitEngine) {
      const snap = this.circuitEngine.step(SIM_FIXED_DT_S)
      this.lastCircuitSnapshot = snap
      if (solverTimeUs === undefined) {
        effectiveSolverUs = snap.solverTimeUs
      }
    }

    if (this.automation.isLoaded) {
      const t0 = performance.now()
      const externalActive = isExternalPlcDriver(this.driver)
      this.lastAutomationSnapshot = this.automation.step(SIM_FIXED_DT_S, this.tick, externalActive)
      if (solverTimeUs === undefined && !this.circuitEngine) {
        effectiveSolverUs = Math.round((performance.now() - t0) * 1000)
      }
    }

    const speedPermille = this.getEffectiveSpeed() * 1000
    const flags = this.statusFlags()

    this.upi.writeFrame((w) => {
      w.setTick(this.tick)
      w.setSolverTimeUs(effectiveSolverUs)
      w.setSimSpeedPermille(speedPermille)
      w.setStatusFlags(flags)
    })
    return this.tick
  }

  private statusFlags(): number {
    let flags = 0
    if (isExternalPlcDriver(this.driver)) flags |= UPI_STATUS_EXTERNAL_PLC_LOCKED_1X
    if (this.connectionState === 'DisconnectedFrozen') flags |= UPI_STATUS_DISCONNECTED_FROZEN
    const circuitAnomaly =
      this.lastCircuitSnapshot !== null && hasLiveElectricalAnomaly(this.lastCircuitSnapshot)
    const automationAlarm = (this.lastAutomationSnapshot?.safety.activeAlarms.length ?? 0) > 0
    if (circuitAnomaly || automationAlarm) {
      flags |= UPI_STATUS_LIVE_FAULT_ACTIVE
    }
    return flags
  }

  private freezeOutputs(): void {
    const zeroDo = new Uint8Array(UPI_DO_BYTES)
    const zeroAo = new Int16Array(UPI_AO_COUNT)
    const flags = this.statusFlags()
    this.automation.zeroAllOutputs()
    this.upi.writeFrame((w) => {
      w.writeDoBytes(zeroDo)
      w.writeAoValues(zeroAo)
      w.setSimSpeedPermille(this.getEffectiveSpeed() * 1000)
      w.setStatusFlags(flags)
    })
  }
}

export { UPI_AI_COUNT, UPI_AO_COUNT, UPI_DI_BYTES, UPI_DO_BYTES }
export * from './automation/behavior-traits'
export * from './automation/benchmark-scenes'
export * from './automation/automation-runner'
export * from './plc-bridge-session'
