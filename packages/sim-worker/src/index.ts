import {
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
  type FaultDecorator,
  type PlcConnectionState,
  type PlcDriverKind,
  type WireInstance,
  type WorkbenchElectricalTool,
} from '@plc-sim/core'
import {
  buildStandardElectricalLabNetlist,
  CircuitSimulationEngine,
  type CircuitEngineInit,
  type CircuitStepSnapshot,
  type MultimeterMode,
  type MultimeterReading,
  type StandardElectricalLabId,
} from '@plc-sim/circuit-solver'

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

  constructor(buffer?: SharedArrayBuffer) {
    this.upi = new UpiSeqLockBuffer(buffer)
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
    return res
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
    return res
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
    return this.circuitEngine.measureMultimeter(mode, redProbeTerminalKey, blackProbeTerminalKey)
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
      w.setStatusFlags(isExternalPlcDriver(this.driver) ? UPI_STATUS_EXTERNAL_PLC_LOCKED_1X : 0)
    })
  }

  stepOnce(solverTimeUs?: number): number {
    this.tick += 1
    let effectiveSolverUs = solverTimeUs ?? 0
    let liveFaultActive = false

    if (this.circuitEngine) {
      const snap = this.circuitEngine.step(SIM_FIXED_DT_S)
      this.lastCircuitSnapshot = snap
      if (solverTimeUs === undefined) {
        effectiveSolverUs = snap.solverTimeUs
      }
      liveFaultActive =
        snap.shortCircuitDetected ||
        this.circuitEngine.getFaults().length > 0 ||
        snap.events.some((e) => e.severity === 'error' || e.severity === 'warn')
    }

    const speedPermille = this.getEffectiveSpeed() * 1000
    let flags = 0
    if (isExternalPlcDriver(this.driver)) flags |= UPI_STATUS_EXTERNAL_PLC_LOCKED_1X
    if (this.connectionState === 'DisconnectedFrozen') flags |= UPI_STATUS_DISCONNECTED_FROZEN
    if (liveFaultActive) flags |= UPI_STATUS_LIVE_FAULT_ACTIVE

    this.upi.writeFrame((w) => {
      w.setTick(this.tick)
      w.setSolverTimeUs(effectiveSolverUs)
      w.setSimSpeedPermille(speedPermille)
      w.setStatusFlags(flags)
    })
    return this.tick
  }

  private freezeOutputs(): void {
    const zeroDo = new Uint8Array(UPI_DO_BYTES)
    const zeroAo = new Int16Array(UPI_AO_COUNT)
    const flags =
      UPI_STATUS_DISCONNECTED_FROZEN |
      (isExternalPlcDriver(this.driver) ? UPI_STATUS_EXTERNAL_PLC_LOCKED_1X : 0)
    this.upi.writeFrame((w) => {
      w.writeDoBytes(zeroDo)
      w.writeAoValues(zeroAo)
      w.setSimSpeedPermille(this.getEffectiveSpeed() * 1000)
      w.setStatusFlags(flags)
    })
  }
}

export { UPI_AI_COUNT, UPI_AO_COUNT, UPI_DI_BYTES, UPI_DO_BYTES }
