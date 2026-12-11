import {
  areWireTopologiesEquivalent,
  decryptFaultBundle,
  isWireFullyTightened,
  resolveDriverIoProfile,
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
  type CabinetComponentLike,
  type CabinetWireEndpointLike,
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
  type SidecarHmiBindingRule,
  type WireInstance,
  type WiringMode,
  type WorkbenchElectricalTool,
} from '@plc-sim/core'
import {
  buildStandardElectricalLabNetlist,
  CircuitSimulationEngine,
  gradeTroubleshootingTicket,
  listDeviceTerminalIds,
  type CircuitDeviceSpec,
  type CircuitEngineInit,
  type CircuitRecoveryState,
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

export type ExamSessionMode =
  | 'none'
  | 'locked_encrypted_pack'
  | 'active_teacher_exam'
  | 'practice'

export interface TroubleshootingAuditSummary {
  readonly hasActiveAssessment: boolean
  readonly totalFaultCount: number
  readonly remainingFaultCount: number
  readonly allFaultsCleared: boolean
  readonly hasEffectiveRepair: boolean
  readonly hasPostRepairMeasurement: boolean
  readonly liveSafetyViolationCount: number
  readonly multimeterFuseBlown: boolean
  readonly hasPostEditMeasurement: boolean
  readonly examMode: ExamSessionMode
  readonly examLocked: boolean
  readonly canSubmitTicket: boolean
  readonly canInjectPracticeFault: boolean
}

export interface RepairTargetResult {
  readonly repairedCount: number
  readonly misreplacedHealthy: boolean
}

export interface SimKernelTroubleshootingRecoveryState {
  readonly examMode: ExamSessionMode
  /** True when exported during an active encrypted teacher exam so plaintext fault targets/kinds are scrubbed. */
  readonly redactedForExam?: boolean
  /** Opaque IDs of exam faults already cleared prior to Worker crash (never contains targetId or kind). */
  readonly clearedFaultIds?: readonly string[]
  readonly assessmentFaults: readonly FaultDecorator[]
  readonly assessmentDevices: readonly CircuitDeviceSpec[]
  readonly assessmentReferenceWires: readonly WireInstance[]
  readonly liveWiringViolationCount: number
  readonly removedHealthyComponentIds: readonly string[]
  readonly measuredCircuitRevision: number | null
  readonly hasValidRepairAction: boolean
  readonly measuredPostRepairRevision: number | null
  readonly circuitState: CircuitRecoveryState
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
  private assessmentReferenceWires: WireInstance[] = []
  private liveWiringViolationCount = 0
  private removedHealthyComponentIds: string[] = []
  private measuredCircuitRevision: number | null = null
  private hasValidRepairAction = false
  private measuredPostRepairRevision: number | null = null
  private examMode: ExamSessionMode = 'none'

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
        // Hard guard: once frozen, late responses must never re-energize outputs or flip back to RUN.
        if (this.connectionState === 'DisconnectedFrozen' || this.automation.isEmergencyFrozen) {
          return
        }
        this.automation.applyExternalPlcOutputs(doBytes, aoValues)
        this.recordExternalSyncSuccess(plcRunning, rttUs)
      },
      drainOutgoingHmiDeltas: () => this.automation.drainDirtyHmiDeltas(),
      applyIncomingHmiDeltas: (entries) => {
        if (this.connectionState === 'DisconnectedFrozen' || this.automation.isEmergencyFrozen) {
          return
        }
        this.automation.applyExternalHmiDeltas(entries)
      },
      onFreezeOutputs: () => {
        this.connectionState = 'DisconnectedFrozen'
        this.automation.setEmergencyFrozen(true)
        this.freezeOutputs()
      },
      onStateChange: (snap) => {
        this.connectionState = snap.state
        if (snap.state === 'DisconnectedFrozen') {
          this.automation.setEmergencyFrozen(true)
        }
      },
    })
  }

  configureDriver(driver: PlcDriverKind, state: PlcConnectionState): void {
    this.driver = driver
    this.connectionState = state
    this.missedExternalCycles = 0
    if (state === 'DisconnectedFrozen') {
      this.automation.setEmergencyFrozen(true)
      this.freezeOutputs()
    } else {
      this.automation.setEmergencyFrozen(false)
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

  loadElectricalCircuit(
    init: CircuitEngineInit,
    options?: { readonly encryptedExamLocked?: boolean },
  ): CircuitSimulationEngine {
    // Switching to an electrical lab MUST stop any lingering external PLC gateway session.
    if (this.driver !== 'BUILTIN_IEC' || this.plcBridge.isExternalActive) {
      this.plcBridge.abortAndResetToBuiltin()
      this.driver = 'BUILTIN_IEC'
      this.connectionState = 'Configured'
      this.missedExternalCycles = 0
      this.automation.setEmergencyFrozen(false)
    }
    this.circuitEngine = new CircuitSimulationEngine(init)
    this.lastCircuitSnapshot = null
    this.assessmentFaults = options?.encryptedExamLocked
      ? []
      : (init.faults ?? []).map((fault) => ({ ...fault }))
    this.assessmentDevices = init.devices.map((device) => ({ ...device }))
    this.assessmentReferenceWires = init.wires.map((wire) => ({
      ...wire,
      waypoints: wire.waypoints.map((pt) => [pt[0], pt[1], pt[2]]),
    }))
    this.liveWiringViolationCount = 0
    this.removedHealthyComponentIds = []
    this.measuredCircuitRevision = null
    this.hasValidRepairAction = false
    this.measuredPostRepairRevision = null
    this.examMode = options?.encryptedExamLocked
      ? 'locked_encrypted_pack'
      : this.assessmentFaults.length > 0
        ? 'practice'
        : 'none'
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

  setBenchSupplyOn(on: boolean): void {
    this.circuitEngine?.setBenchSupplyOn(on)
  }

  setFaults(faults: readonly FaultDecorator[]): void {
    if (!this.circuitEngine) return
    const prevCount = this.circuitEngine.getFaults().length
    this.circuitEngine.setFaults(faults)
    if (this.assessmentFaults.length > 0 && faults.length < prevCount) {
      this.hasValidRepairAction = true
    }
    this.measuredPostRepairRevision = null
  }

  private validateWireEndpointsExist(wire: WireInstance): ElectricalRuleResult<void> {
    if (!this.circuitEngine) return { ok: true, value: undefined }
    const devices = this.circuitEngine.getDevices()
    const fromDev = devices.find((d) => d.id === wire.fromComponentId)
    const toDev = devices.find((d) => d.id === wire.toComponentId)
    if (!fromDev || !toDev) {
      return {
        ok: false,
        code: 'component_not_found',
        message: '接线端点对应的元器件尚未安装到当前控制柜中，请先装配元器件再接线。',
      }
    }
    const fromTerms = listDeviceTerminalIds(fromDev)
    const toTerms = listDeviceTerminalIds(toDev)
    if (!fromTerms.includes(wire.fromTerminalId) || !toTerms.includes(wire.toTerminalId)) {
      return {
        ok: false,
        code: 'component_not_found',
        message: `元器件端子 ${wire.fromComponentId}:${wire.fromTerminalId} 或 ${wire.toComponentId}:${wire.toTerminalId} 不存在。`,
      }
    }
    return { ok: true, value: undefined }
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
    if (!res.ok) {
      return this.auditElectricalRule(res)
    }
    const endpointCheck = this.validateWireEndpointsExist(res.value)
    if (!endpointCheck.ok) {
      return endpointCheck
    }
    if (this.circuitEngine.isWireEnergized(res.value)) {
      return this.auditElectricalRule({
        ok: false,
        code: 'live_wiring_forbidden',
        message:
          '实训台总电源未断开，QF1 上游进线端仍带电 (220/380 V)，严禁带电接线，请先切断「实训台总电源」。',
      })
    }
    this.circuitEngine.setWires([...this.circuitEngine.getWires(), res.value])
    this.measuredPostRepairRevision = null
    return this.auditElectricalRule(res)
  }

  removeWire(
    wireId: string,
    activeTool: WorkbenchElectricalTool,
  ): ElectricalRuleResult<WireInstance[]> {
    if (!this.circuitEngine) {
      return { ok: true, value: [] }
    }
    const targetWire = this.circuitEngine.getWires().find((w) => w.id === wireId)
    if (
      targetWire &&
      !this.circuitEngine.isMainPowerEnergized() &&
      this.circuitEngine.isWireEnergized(targetWire)
    ) {
      return this.auditElectricalRule({
        ok: false,
        code: 'live_wiring_forbidden',
        message:
          '该导线位于 QF1 上游进线侧且实训台总电源未断开，当前带电 220/380 V，严禁带电拆除，请先切断「实训台总电源」。',
      })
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
      this.measuredPostRepairRevision = null
    }
    return this.auditElectricalRule(res)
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
  ): ElectricalRuleResult<WireInstance> {
    if (!this.circuitEngine) {
      return { ok: false, code: 'component_not_found', message: '尚未加载电路。' }
    }
    if (this.circuitEngine.isMainPowerEnergized()) {
      return this.auditElectricalRule({
        ok: false,
        code: 'live_wiring_forbidden',
        message: '主断路器 QF 合闸带电期间禁止修改或改接导线，请先拉闸断电。',
      })
    }
    const existing = this.circuitEngine.getWires()
    const idx = existing.findIndex((w) => w.id === wireId)
    if (idx < 0) {
      return { ok: false, code: 'component_not_found', message: '未找到待修改的导线。' }
    }
    const prev = existing[idx]!
    if (this.circuitEngine.isWireEnergized(prev)) {
      return this.auditElectricalRule({
        ok: false,
        code: 'live_wiring_forbidden',
        message:
          '该导线位于带电进线侧且实训台总电源未断开，严禁带电改接或调整，请先切断「实训台总电源」。',
      })
    }
    const tightnessPatched =
      patch.screwTightened !== undefined ||
      patch.fromScrewTightened !== undefined ||
      patch.toScrewTightened !== undefined
    const nextFromTight =
      patch.fromScrewTightened ??
      (patch.screwTightened !== undefined
        ? patch.screwTightened
        : (prev.fromScrewTightened ?? prev.screwTightened))
    const nextToTight =
      patch.toScrewTightened ??
      (patch.screwTightened !== undefined
        ? patch.screwTightened
        : (prev.toScrewTightened ?? prev.screwTightened))

    const candidate: WireInstance = {
      ...prev,
      ...patch,
      id: prev.id,
      ...(tightnessPatched
        ? {
            fromScrewTightened: nextFromTight,
            toScrewTightened: nextToTight,
            screwTightened: Boolean(nextFromTight && nextToTight),
          }
        : {}),
    }
    const endpointsChanged =
      candidate.fromComponentId !== prev.fromComponentId ||
      candidate.fromTerminalId !== prev.fromTerminalId ||
      candidate.toComponentId !== prev.toComponentId ||
      candidate.toTerminalId !== prev.toTerminalId
    if (endpointsChanged) {
      const endpointCheck = this.validateWireEndpointsExist(candidate)
      if (!endpointCheck.ok) {
        return endpointCheck
      }
      if (this.circuitEngine.isWireEnergized(candidate)) {
        return this.auditElectricalRule({
          ok: false,
          code: 'live_wiring_forbidden',
          message:
            '目标端子处于上游进线带电状态 (220/380 V)，严禁带电改接导线，请先切断「实训台总电源」。',
        })
      }
      const others = existing.filter((w) => w.id !== wireId)
      const checked = validateAndPrepareWireAddition({
        wire: candidate,
        existingWires: others,
        circuitEnergized: false,
        constructionMode: this.circuitEngine.getConstructionMode(),
      })
      if (!checked.ok) {
        return this.auditElectricalRule(checked)
      }
      const finalFromTight = patch.fromScrewTightened ?? patch.screwTightened ?? checked.value.fromScrewTightened ?? checked.value.screwTightened
      const finalToTight = patch.toScrewTightened ?? patch.screwTightened ?? checked.value.toScrewTightened ?? checked.value.screwTightened
      const nextWire: WireInstance = {
        ...checked.value,
        fromScrewTightened: finalFromTight,
        toScrewTightened: finalToTight,
        screwTightened: Boolean(finalFromTight && finalToTight),
        bendOffset: patch.bendOffset,
      }
      const nextWires = existing.map((w, i) => (i === idx ? nextWire : w))
      this.circuitEngine.setWires(nextWires)
      this.measuredPostRepairRevision = null
      return { ok: true, value: nextWire }
    }
    const nextWires = existing.map((w, i) => (i === idx ? candidate : w))
    this.circuitEngine.setWires(nextWires)
    this.measuredPostRepairRevision = null
    return { ok: true, value: candidate }
  }

  syncEditableTopology(params: {
    readonly devices: readonly CircuitDeviceSpec[]
    readonly wires: readonly WireInstance[]
  }): ElectricalRuleResult<{
    readonly devices: readonly CircuitDeviceSpec[]
    readonly wires: readonly WireInstance[]
  }> {
    if (!this.circuitEngine) {
      return { ok: false, code: 'component_not_found', message: '尚未加载电路。' }
    }
    const res = this.auditElectricalRule(
      this.circuitEngine.replaceEditableTopology(params.devices, params.wires),
    )
    if (res.ok) {
      this.measuredPostRepairRevision = null
    }
    return res
  }

  setMotorBridge(motorId: string, bridge: MotorBridgeMode): ElectricalRuleResult<MotorBridgeMode> {
    if (!this.circuitEngine) {
      return { ok: false, code: 'component_not_found', message: '尚未加载电路。' }
    }
    const res = this.auditElectricalRule(this.circuitEngine.setMotorBridge(motorId, bridge))
    if (res.ok) {
      this.measuredPostRepairRevision = null
    }
    return res
  }

  addComponent(spec: CircuitDeviceSpec): ElectricalRuleResult<CircuitDeviceSpec> {
    if (!this.circuitEngine) {
      return { ok: false, code: 'component_not_found', message: '尚未加载电路。' }
    }
    const res = this.auditElectricalRule(this.circuitEngine.addDevice(spec))
    if (res.ok) {
      this.measuredPostRepairRevision = null
    }
    return res
  }

  removeComponent(componentId: string): ElectricalRuleResult<CircuitDeviceSpec[]> {
    if (!this.circuitEngine) {
      return { ok: false, code: 'component_not_found', message: '尚未加载电路。' }
    }
    const result = this.circuitEngine.removeDevice(componentId)
    if (result.ok) {
      this.measuredPostRepairRevision = null
    }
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
    const targetWireForRepair = this.circuitEngine.getWires().find((w) => w.id === targetId)
    const targetDeviceId = targetId.includes(':') ? targetId.split(':')[0]! : targetId
    const targetTermId = targetId.includes(':') ? targetId.split(':')[1] : undefined
    const targetLive = targetWireForRepair
      ? this.circuitEngine.isWireEnergized(targetWireForRepair)
      : targetTermId
        ? this.circuitEngine.isTerminalEnergized(targetDeviceId, targetTermId)
        : this.circuitEngine.isDeviceEnergized(targetDeviceId)
    if (targetLive) {
      return this.auditElectricalRule({
        ok: false,
        code: 'live_wiring_forbidden',
        message:
          '目标处于上游进线带电侧 (220/380 V)，严禁带电拆修，请先切断「实训台总电源」。',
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
      this.hasValidRepairAction = true
      this.measuredPostRepairRevision = null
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
    if (this.examMode === 'active_teacher_exam') {
      return {
        ok: false,
        message: '当前加密考核已解锁进行中，禁止重复解锁以防清零安全违章与误换审计记录。',
      }
    }
    try {
      const decrypted = await decryptFaultBundle(bundle, passphrase)
      if (decrypted.length === 0) {
        return { ok: false, message: '加密考核包不包含有效考核故障项。' }
      }
      this.loadElectricalCircuit({ ...init, faults: decrypted })
      this.examMode = 'active_teacher_exam'
      return { ok: true, faultCount: decrypted.length }
    } catch {
      return { ok: false, message: '考核口令错误或加密故障包已损坏，无法解锁。' }
    }
  }

  injectPracticeFaults(
    faults: readonly FaultDecorator[],
  ): { readonly faultCount: number; readonly blockedByExamLock?: boolean; readonly hint?: string } {
    if (!this.circuitEngine) {
      return { faultCount: 0 }
    }
    if (this.examMode === 'locked_encrypted_pack' || this.examMode === 'active_teacher_exam') {
      return {
        faultCount: this.assessmentFaults.length,
        blockedByExamLock: true,
        hint: '当前为教师加密考核会话，禁止注入练习故障覆盖考题或清空安全违章记录。',
      }
    }
    this.assessmentFaults = faults.map((f) => ({ ...f }))
    this.assessmentDevices = this.circuitEngine.getDevices().map((d) => ({ ...d }))
    this.assessmentReferenceWires = this.circuitEngine.getWires().map((wire) => ({
      ...wire,
      waypoints: wire.waypoints.map((pt) => [pt[0], pt[1], pt[2]]),
    }))
    this.liveWiringViolationCount = 0
    this.removedHealthyComponentIds = []
    this.measuredCircuitRevision = null
    this.hasValidRepairAction = false
    this.measuredPostRepairRevision = null
    this.examMode = this.assessmentFaults.length > 0 ? 'practice' : 'none'
    this.circuitEngine.setFaults(this.assessmentFaults)
    return { faultCount: this.assessmentFaults.length }
  }

  injectRandomPracticeFault(
    seed?: number,
  ): { readonly faultCount: number; readonly hint: string; readonly blockedByExamLock?: boolean } {
    if (!this.circuitEngine) {
      return { faultCount: 0, hint: '尚未加载电路。' }
    }
    if (this.examMode === 'locked_encrypted_pack' || this.examMode === 'active_teacher_exam') {
      return {
        faultCount: this.assessmentFaults.length,
        blockedByExamLock: true,
        hint: '当前为教师加密考核会话，禁止注入练习故障覆盖教师考题或清空安全违章记录。',
      }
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

  /**
   * Exports troubleshooting faults, unlocked exam mode, safety violations, misdisassembly
   * records, and post-repair verification evidence strictly for Worker crash recovery.
   */
  exportTroubleshootingRecoveryState(): SimKernelTroubleshootingRecoveryState | null {
    if (!this.circuitEngine) {
      return null
    }
    // Never emit any troubleshooting recovery payload across the Worker boundary while an encrypted exam is locked.
    if (this.examMode === 'locked_encrypted_pack') {
      return null
    }
    const rawCircuitState = this.circuitEngine.exportRecoveryState()
    // During an active encrypted teacher exam, strictly scrub plaintext fault answers (`assessmentFaults`
    // and `circuitState.faults`) so the renderer thread cannot inspect exam answers from snapshot messages.
    if (this.examMode === 'active_teacher_exam') {
      const activeIds = new Set(this.circuitEngine.getFaults().map((f) => f.id))
      const clearedFaultIds = this.assessmentFaults
        .filter((f) => !activeIds.has(f.id))
        .map((f) => f.id)
      return {
        examMode: this.examMode,
        redactedForExam: true,
        clearedFaultIds,
        assessmentFaults: [],
        assessmentDevices: this.assessmentDevices.map((d) => ({ ...d })),
        assessmentReferenceWires: this.assessmentReferenceWires.map((w) => ({
          ...w,
          waypoints: w.waypoints.map((pt) => [pt[0], pt[1], pt[2]]),
        })),
        liveWiringViolationCount: this.liveWiringViolationCount,
        removedHealthyComponentIds: [...this.removedHealthyComponentIds],
        measuredCircuitRevision: this.measuredCircuitRevision,
        hasValidRepairAction: this.hasValidRepairAction,
        measuredPostRepairRevision: this.measuredPostRepairRevision,
        circuitState: {
          ...rawCircuitState,
          faults: [],
        },
      }
    }
    return {
      examMode: this.examMode,
      assessmentFaults: this.assessmentFaults.map((f) => ({ ...f })),
      assessmentDevices: this.assessmentDevices.map((d) => ({ ...d })),
      assessmentReferenceWires: this.assessmentReferenceWires.map((w) => ({
        ...w,
        waypoints: w.waypoints.map((pt) => [pt[0], pt[1], pt[2]]),
      })),
      liveWiringViolationCount: this.liveWiringViolationCount,
      removedHealthyComponentIds: [...this.removedHealthyComponentIds],
      measuredCircuitRevision: this.measuredCircuitRevision,
      hasValidRepairAction: this.hasValidRepairAction,
      measuredPostRepairRevision: this.measuredPostRepairRevision,
      circuitState: rawCircuitState,
    }
  }

  /**
   * Restores troubleshooting assessment state and audit evidence into the active circuit
   * engine after a Worker rebuild.
   */
  restoreTroubleshootingRecoveryState(state: SimKernelTroubleshootingRecoveryState): boolean {
    if (!this.circuitEngine) {
      return false
    }
    if (state.redactedForExam) {
      // Exam faults were already re-decrypted inside the Worker via `loadEncryptedExamBundle`;
      // only restore non-secret audit evidence, cleared fault IDs, and circuit states.
      this.liveWiringViolationCount = Math.max(0, Math.floor(state.liveWiringViolationCount))
      this.removedHealthyComponentIds = [...state.removedHealthyComponentIds]
      this.measuredCircuitRevision = state.measuredCircuitRevision
      this.hasValidRepairAction = Boolean(state.hasValidRepairAction)
      this.measuredPostRepairRevision = state.measuredPostRepairRevision
      this.circuitEngine.restoreRecoveryState(state.circuitState, {
        preserveExistingFaults: true,
        clearedFaultIds: state.clearedFaultIds,
      })
      this.lastCircuitSnapshot = null
      return true
    }
    this.examMode = state.examMode
    this.assessmentFaults = state.assessmentFaults.map((f) => ({ ...f }))
    this.assessmentDevices = state.assessmentDevices.map((d) => ({ ...d }))
    this.assessmentReferenceWires = state.assessmentReferenceWires.map((w) => ({
      ...w,
      waypoints: w.waypoints.map((pt) => [pt[0], pt[1], pt[2]]),
    }))
    this.liveWiringViolationCount = Math.max(0, Math.floor(state.liveWiringViolationCount))
    this.removedHealthyComponentIds = [...state.removedHealthyComponentIds]
    this.measuredCircuitRevision = state.measuredCircuitRevision
    this.hasValidRepairAction = Boolean(state.hasValidRepairAction)
    this.measuredPostRepairRevision = state.measuredPostRepairRevision
    this.circuitEngine.restoreRecoveryState(state.circuitState)
    this.lastCircuitSnapshot = null
    return true
  }

  getTroubleshootingAuditSummary(): TroubleshootingAuditSummary {
    const engine = this.circuitEngine
    const examLocked = this.examMode === 'locked_encrypted_pack'
    const hasActiveAssessment = !examLocked && this.assessmentFaults.length > 0
    const totalFaultCount = examLocked ? 0 : this.assessmentFaults.length
    const remainingFaultCount = hasActiveAssessment && engine ? engine.getFaults().length : 0
    const allFaultsCleared = hasActiveAssessment && engine !== null && remainingFaultCount === 0
    const hasEffectiveRepair =
      hasActiveAssessment &&
      (this.hasValidRepairAction || allFaultsCleared || remainingFaultCount < totalFaultCount)
    const hasPostRepairMeasurement =
      allFaultsCleared &&
      engine !== null &&
      this.measuredPostRepairRevision === engine.getCircuitRevision()
    const hasPostEditMeasurement = hasActiveAssessment
      ? hasPostRepairMeasurement
      : engine !== null && this.measuredCircuitRevision === engine.getCircuitRevision()
    return {
      hasActiveAssessment,
      totalFaultCount,
      remainingFaultCount,
      allFaultsCleared,
      hasEffectiveRepair,
      hasPostRepairMeasurement,
      liveSafetyViolationCount:
        this.liveWiringViolationCount + (engine?.getLiveResistanceViolationCount() ?? 0),
      multimeterFuseBlown: engine?.isMultimeterFuseBlown() ?? false,
      hasPostEditMeasurement,
      examMode: this.examMode,
      examLocked,
      canSubmitTicket: hasActiveAssessment,
      canInjectPracticeFault:
        this.examMode !== 'locked_encrypted_pack' && this.examMode !== 'active_teacher_exam',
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
    if (
      !this.circuitEngine.isMainPowerEnergized() &&
      this.circuitEngine.isTerminalEnergized(componentId, terminalId)
    ) {
      return this.auditElectricalRule({
        ok: false,
        code: 'live_wiring_forbidden',
        message:
          '该端子位于 QF1 上游进线侧且实训台总电源未断开，当前带电 220/380 V，严禁带电紧固螺钉，请先切断「实训台总电源」。',
      })
    }
    const res = tightenWiresAtTerminal({
      componentId,
      terminalId,
      existingWires: this.circuitEngine.getWires(),
      activeTool,
      circuitEnergized: this.circuitEngine.isMainPowerEnergized(),
    })
    if (res.ok) {
      this.circuitEngine.setWires(res.value.wires)
      this.measuredPostRepairRevision = null
    }
    return this.auditElectricalRule(res)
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
      const rev = this.circuitEngine.getCircuitRevision()
      this.measuredCircuitRevision = rev
      const examLocked = this.examMode === 'locked_encrypted_pack'
      const hasActiveAssessment = !examLocked && this.assessmentFaults.length > 0
      if (
        hasActiveAssessment &&
        this.circuitEngine.getFaults().length === 0 &&
        this.circuitEngine.isMainPowerEnergized()
      ) {
        this.measuredPostRepairRevision = rev
      }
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
    const examLocked = this.examMode === 'locked_encrypted_pack'
    const hasActiveAssessment = !examLocked && this.assessmentFaults.length > 0
    const requiredRevision = hasActiveAssessment
      ? this.measuredPostRepairRevision
      : this.measuredCircuitRevision

    if (!engine || !snapshot || engine.getFaults().length > 0 ||
      requiredRevision !== engine.getCircuitRevision() ||
      snapshot.energizedNodeIds.length === 0 || hasLiveElectricalAnomaly(snapshot) ||
      (engine.getConstructionMode() === 'strict' &&
        engine.getWires().some((wire) => !isWireFullyTightened(wire))) ||
      [...snapshot.breakers.values()].some((breaker) => !breaker.closed)) return false

    const devices = engine.getDevices()
    if (devices.length !== this.assessmentDevices.length || !this.assessmentDevices.every((expected) =>
      devices.some((device) => device.id === expected.id && device.kind === expected.kind) &&
      (expected.kind !== 'MOTOR_3P' || snapshot.motors.get(expected.id)?.bridge === (expected.motorBridge ?? 'Y')),
    )) return false

    return areWireTopologiesEquivalent(
      this.assessmentReferenceWires,
      engine.getWires(),
      { devices: this.assessmentDevices },
    )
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
      readonly cabinetWires?: readonly CabinetWireEndpointLike[]
      readonly cabinetComponents?: readonly CabinetComponentLike[]
      readonly hmiBindings?: readonly SidecarHmiBindingRule[]
      readonly autoStartBuiltinDemo?: boolean
      readonly modbusZeroBased?: boolean
    } = {},
  ): BenchmarkSceneDefinition {
    const hadExternalSession = this.plcBridge.isExternalActive
    this.circuitEngine = null
    this.lastCircuitSnapshot = null
    this.examMode = 'none'
    const def = this.automation.loadScene(sceneId, options)
    this.lastAutomationSnapshot = this.automation.getStatus()?.sceneSnapshot ?? null
    if (hadExternalSession) {
      // Switching automation scenes while connected MUST re-handshake the active Sidecar
      // with the newly bumped sessionEpoch and the new scene's I/O & HMI tables.
      void this.reconfigureExternalPlcSession(options.hmiBindings)
    } else {
      this.plcBridge.bumpEpoch()
    }
    return def
  }

  unloadAutomationScene(): void {
    if (this.driver !== 'BUILTIN_IEC' || this.plcBridge.isExternalActive) {
      this.plcBridge.abortAndResetToBuiltin()
      this.driver = 'BUILTIN_IEC'
      this.connectionState = 'Configured'
      this.missedExternalCycles = 0
    }
    this.automation.unload()
    this.lastAutomationSnapshot = null
  }

  syncCabinetWiringTopology(
    wires: readonly CabinetWireEndpointLike[],
    components: readonly CabinetComponentLike[],
  ): readonly IoMappingEntry[] {
    return this.automation.syncCabinetWiringTopology(wires, components)
  }

  /**
   * Re-handshakes an already-connected external PLC Sidecar with the current active I/O
   * mappings (carrying exact resolved `frameSlot`) and optional updated HMI bindings.
   */
  async reconfigureExternalPlcSession(
    hmiBindings?: readonly SidecarHmiBindingRule[],
  ): Promise<SidecarConnectionEvent | null> {
    if (!this.plcBridge.isExternalActive) return null
    const ioMappings = this.automation.buildSidecarIoMappingRules()
    const patch: Partial<Omit<SidecarHandshakeConfig, 'sessionEpoch'>> = {
      ioMappings,
      ...(hmiBindings !== undefined ? { hmiBindings } : {}),
    }
    const evt = await this.plcBridge.reconfigureActiveSession(patch)
    if (evt) {
      this.connectionState = evt.state
      this.automation.setEmergencyFrozen(evt.state === 'DisconnectedFrozen')
      this.upi.writeFrame((w) => {
        w.setSimSpeedPermille(this.getEffectiveSpeed() * 1000)
        w.setStatusFlags(this.statusFlags())
      })
    }
    return evt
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
    options?: {
      readonly autoStartLoop?: boolean
      readonly regenerateTemplate?: boolean
      readonly watchdogTimeoutMs?: number
      readonly initialSyncWatchdogMs?: number
    },
  ): Promise<SidecarConnectionEvent> {
    this.driver = config.driver
    this.missedExternalCycles = 0
    this.automation.setEmergencyFrozen(false)
    if (isExternalPlcDriver(config.driver)) {
      this.automation.setBuiltinPlcRunning(false)
      this.automation.resetHmiRegistersForNewExternalSession()
      const prof = resolveDriverIoProfile(config.driver)
      this.automation.setBrandAndProfile(
        prof.brand,
        prof.targetProfile,
        options?.regenerateTemplate,
        undefined,
        undefined,
        config.modbusZeroBased,
      )
    }
    const resolvedConfig: Omit<SidecarHandshakeConfig, 'sessionEpoch'> = {
      ...config,
      ioMappings: config.ioMappings ?? this.automation.buildSidecarIoMappingRules(),
    }
    const evt = await this.plcBridge.connect(adapter, resolvedConfig, {
      autoStartLoop: options?.autoStartLoop,
      watchdogTimeoutMs: options?.watchdogTimeoutMs,
      initialSyncWatchdogMs: options?.initialSyncWatchdogMs,
    })
    this.connectionState = evt.state
    this.automation.setEmergencyFrozen(evt.state === 'DisconnectedFrozen')
    this.upi.writeFrame((w) => {
      w.setSimSpeedPermille(this.getEffectiveSpeed() * 1000)
      w.setStatusFlags(this.statusFlags())
    })
    return evt
  }

  /**
   * Cleanly disconnects an external PLC session while keeping the user's selected driver,
   * IP/port/slot config, and I/O mapping intact so they can tweak parameters and reconnect.
   * Immediately clears pending outgoing HMI commands and releases DO/AO output Force overrides.
   */
  async disconnectExternalPlcKeepConfig(
    code: 'ok' | 'connection_cancelled' = 'ok',
    detail?: string,
  ): Promise<void> {
    await this.plcBridge.disconnectKeepConfig(code, detail)
    this.connectionState = 'Configured'
    this.missedExternalCycles = 0
    this.automation.setEmergencyFrozen(false)
    this.automation.clearPendingExternalHmiDeltas()
    this.automation.clearAllOutputForces()
    this.automation.releaseLatchedStartControls()
    this.freezeOutputs()
    this.upi.writeFrame((w) => {
      w.setSimSpeedPermille(this.getEffectiveSpeed() * 1000)
      w.setStatusFlags(this.statusFlags())
    })
  }

  /**
   * Reports an unexpected Sidecar process termination without misclassifying it as `manual_disconnect`.
   */
  reportExternalTransportDrop(reason: string): void {
    this.plcBridge.handleTransportDisconnect(reason)
    this.connectionState = this.plcBridge.currentState
    if (this.connectionState === 'DisconnectedFrozen') {
      this.automation.setEmergencyFrozen(true)
      this.automation.clearPendingExternalHmiDeltas()
      this.automation.clearAllOutputForces()
      this.automation.releaseLatchedStartControls()
      this.freezeOutputs()
    }
    this.upi.writeFrame((w) => {
      w.setSimSpeedPermille(this.getEffectiveSpeed() * 1000)
      w.setStatusFlags(this.statusFlags())
    })
  }

  async disconnectExternalPlc(switchToBuiltin = false): Promise<void> {
    await this.plcBridge.disconnect(switchToBuiltin)
    this.automation.clearPendingExternalHmiDeltas()
    if (switchToBuiltin) {
      this.driver = 'BUILTIN_IEC'
      this.connectionState = 'Configured'
      this.missedExternalCycles = 0
      this.automation.setEmergencyFrozen(false)
    } else {
      this.connectionState = 'DisconnectedFrozen'
      this.automation.setEmergencyFrozen(true)
      this.automation.clearAllOutputForces()
      this.automation.releaseLatchedStartControls()
      this.freezeOutputs()
    }
    this.upi.writeFrame((w) => {
      w.setSimSpeedPermille(this.getEffectiveSpeed() * 1000)
      w.setStatusFlags(this.statusFlags())
    })
  }

  /**
   * Forces the kernel into external-PLC `DisconnectedFrozen` state (DO/AO zeroed, 1.0x locked,
   * built-in soft PLC halted) after a Worker restart while an external session was active.
   */
  enterExternalDisconnectedFrozen(
    driver: PlcDriverKind,
    reason = 'sim_worker_restarted_external_sync_lost',
  ): PlcBridgeSessionSnapshot {
    if (!isExternalPlcDriver(driver)) {
      return this.getPlcBridgeSnapshot()
    }
    this.driver = driver
    this.missedExternalCycles = 0
    this.automation.setBuiltinPlcRunning(false)
    this.plcBridge.enterDisconnectedFrozen(driver, reason)
    this.connectionState = 'DisconnectedFrozen'
    this.automation.setEmergencyFrozen(true)
    this.automation.clearPendingExternalHmiDeltas()
    this.automation.clearAllOutputForces()
    this.automation.releaseLatchedStartControls()
    this.freezeOutputs()
    this.upi.writeFrame((w) => {
      w.setSimSpeedPermille(this.getEffectiveSpeed() * 1000)
      w.setStatusFlags(this.statusFlags())
    })
    return this.getPlcBridgeSnapshot()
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
      this.automation.setEmergencyFrozen(true)
      this.freezeOutputs()
    }
    return this.connectionState
  }

  recordExternalSyncSuccess(plcRunning: boolean, rttUs: number): void {
    if (this.connectionState === 'DisconnectedFrozen') {
      return
    }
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
      const externalOutputsSuppressed = externalActive && this.connectionState !== 'PlcRunSynced'
      this.lastAutomationSnapshot = this.automation.step(
        SIM_FIXED_DT_S,
        this.tick,
        externalActive,
        externalOutputsSuppressed,
      )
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
export * from './automation/demo-ladder-programs'
export * from './automation/demo-st-templates'
export * from './automation/ladder-self-check'
export * from './plc-bridge-session'
