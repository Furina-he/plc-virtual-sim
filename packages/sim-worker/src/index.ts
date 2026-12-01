import {
  UPI_AI_COUNT,
  UPI_AO_COUNT,
  UPI_DI_BYTES,
  UPI_DO_BYTES,
  UPI_STATUS_DISCONNECTED_FROZEN,
  UPI_STATUS_EXTERNAL_PLC_LOCKED_1X,
  UpiSeqLockBuffer,
  type PlcConnectionState,
  type PlcDriverKind,
} from '@plc-sim/core'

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
 * Headless 100Hz simulation kernel coordinator for P0.
 * Owns the UPI writer side, enforces external-PLC 1.0x speed lock, and triggers
 * safe zeroing (`DisconnectedFrozen`) after 3 consecutive missed 20ms cycles (60ms).
 */
export class SimKernel {
  readonly upi: UpiSeqLockBuffer
  private tick = 0
  private driver: PlcDriverKind = 'BUILTIN_IEC'
  private connectionState: PlcConnectionState = 'Configured'
  private requestedSpeed: SimSpeedMultiplier = 1
  private missedExternalCycles = 0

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

  stepOnce(solverTimeUs = 0): number {
    this.tick += 1
    const speedPermille = this.getEffectiveSpeed() * 1000
    let flags = 0
    if (isExternalPlcDriver(this.driver)) flags |= UPI_STATUS_EXTERNAL_PLC_LOCKED_1X
    if (this.connectionState === 'DisconnectedFrozen') flags |= UPI_STATUS_DISCONNECTED_FROZEN

    this.upi.writeFrame((w) => {
      w.setTick(this.tick)
      w.setSolverTimeUs(solverTimeUs)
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
