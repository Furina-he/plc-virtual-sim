import type {
  ConstructionMode,
  FaultDecorator,
  FaultDecoratorKind,
  MotorBridgeMode,
  WireInstance,
} from '@plc-sim/core'
import type { Complex } from './linear-solver'

/**
 * Numerical stability axioms from ADR-000 R-04 / ADR-003:
 * - G_min = 1e-12 S leakage conductance to ground prevents singular matrices on floating nodes.
 * - Norton source internal impedance prevents singular ideal voltage loops.
 * - Closed contact conductance = 1e3 S; open branches are 0 S (isolation, not cross-gap leakage).
 */
export const G_MIN_LEAKAGE_S = 1e-12
export const DEFAULT_SOURCE_IMPEDANCE_OHM: Complex = { re: 0.02, im: 0.01 }
export const CONTACT_CLOSED_CONDUCTANCE_S = 1e3
export const CONTACT_OPEN_CONDUCTANCE_S = 0
export const WIRE_CLOSED_CONDUCTANCE_S = 200 // 5 mOhm nominal copper jumper
export const LOOSE_TERMINAL_DEFAULT_OHM = 1500
export const MAX_NONLINEAR_ITERATIONS = 8
export const LIVE_RESISTANCE_TRIP_VOLTS = 30

export type CircuitComponentKind =
  | 'THREE_PHASE_SOURCE'
  | 'DC_POWER_SUPPLY'
  | 'MCB_3P'
  | 'FUSE'
  | 'CONTACTOR'
  | 'RELAY'
  | 'TIMER_RELAY'
  | 'THERMAL_RELAY'
  | 'PUSH_BUTTON'
  | 'SELECTOR_SWITCH'
  | 'LIMIT_SWITCH'
  | 'INDICATOR_LAMP'
  | 'TRANSFORMER'
  | 'BRIDGE_RECTIFIER'
  | 'RESISTOR'
  | 'TERMINAL_BLOCK'
  | 'MOTOR_3P'
  | 'VFD'
  | 'POWER_METER_3P'

export interface ContactDefinition {
  readonly id: string // e.g. '1-2', '13-14', '21-22', '55-56', '67-68'
  readonly fromTerminal: string
  readonly toTerminal: string
  readonly normalState: 'NO' | 'NC'
  readonly delayed?: boolean // for KT timer delayed contacts
}

export interface VfdParameters {
  P1: number // Upper frequency limit Hz (0..120)
  P2: number // Lower frequency limit Hz (0..120)
  P4: number // High speed (RH) Hz
  P5: number // Medium speed (RM) Hz
  P6: number // Low speed (RL) Hz
  P7: number // Acceleration time s (0.1..60, 0 -> 50Hz)
  P8: number // Deceleration time s (0.1..60, 50Hz -> 0)
  P79: 0 | 1 | 2 | 3 // 0: PU/EXT, 1: PU only, 2: EXT only, 3: Comm/Combined
}

export const DEFAULT_VFD_PARAMETERS: Readonly<VfdParameters> = {
  P1: 50,
  P2: 0,
  P4: 50,
  P5: 25,
  P6: 10,
  P7: 5.0,
  P8: 5.0,
  P79: 2,
}

export interface CircuitDeviceSpec {
  readonly id: string
  readonly designator: string
  readonly kind: CircuitComponentKind
  readonly ratedVoltageV?: number // e.g. 220, 380, 24
  readonly ratedCurrentAmps?: number // e.g. 16 for QF, 5.0 for FR/Motor
  readonly coilVoltageType?: 'AC' | 'DC'
  readonly armatureTravelMs?: number // 15..20ms per ADR-003
  readonly timerMode?: 'ON_DELAY' | 'OFF_DELAY'
  readonly timerDelaySeconds?: number
  readonly thermalResetMode?: 'H' | 'A'
  readonly thermalTimeConstantS?: number
  readonly transformerRatio?: number // V_sec / V_pri
  readonly resistanceOhm?: number // for RESISTOR
  readonly motorBridge?: MotorBridgeMode
  readonly motorRatedPowerKw?: number
  readonly motorInertiaKgM2?: number
  readonly motorRatedRpm?: number
  readonly vfdParams?: Partial<VfdParameters>
  readonly contacts?: readonly ContactDefinition[]
  readonly fusePoles?: 1 | 3
  readonly initialClosed?: boolean // for QF / SA
}

export interface CircuitDiagnosticEvent {
  readonly tick: number
  readonly severity: 'error' | 'warn' | 'info'
  readonly code:
    | 'short_circuit_trip'
    | 'thermal_overload_trip'
    | 'phase_loss_stall'
    | 'loose_terminal_unfastened'
    | 'loose_terminal_voltage_drop'
    | 'wire_overcurrent_overheat'
    | 'oscillation_chatter'
    | 'live_resistance_measure'
  readonly targetId: string
  readonly message: string
}

export interface ContactorStateSnapshot {
  readonly id: string
  readonly coilVoltageV: number
  readonly armaturePos: number // 0..1
  readonly energized: boolean
  readonly chatterEvents: number
}

export interface TimerStateSnapshot {
  readonly id: string
  readonly coilVoltageV: number
  readonly energized: boolean
  readonly mode: 'ON_DELAY' | 'OFF_DELAY'
  readonly delaySeconds: number
  readonly elapsedSeconds: number
  readonly timedOut: boolean
  readonly upIndicatorOn: boolean
}

export interface ThermalRelayStateSnapshot {
  readonly id: string
  readonly ratedCurrentAmps: number
  readonly resetMode: 'H' | 'A'
  readonly maxPhaseCurrentA: number
  readonly heatRatio: number // 0..1+
  readonly tripped: boolean
}

export interface BreakerStateSnapshot {
  readonly id: string
  readonly closed: boolean
  readonly tripped: boolean
  readonly ratedCurrentAmps: number
  readonly poleCurrentsA: readonly [number, number, number]
}

export interface MotorStateSnapshot {
  readonly id: string
  readonly bridge: MotorBridgeMode
  readonly rpm: number
  readonly direction: -1 | 0 | 1
  readonly torqueNm: number
  readonly loadTorqueNm: number
  readonly windingVoltagesV: readonly [number, number, number] // |V_U1-U2|, |V_V1-V2|, |V_W1-W2|
  readonly windingCurrentsA: readonly [number, number, number]
  readonly dcBrakeCurrentA: number
  readonly phaseLossDetected: boolean
  readonly stalled: boolean
}

export interface VfdStateSnapshot {
  readonly id: string
  readonly params: Readonly<VfdParameters>
  readonly powered: boolean
  readonly targetFreqHz: number
  readonly outputFreqHz: number
  readonly direction: -1 | 0 | 1
  readonly puRun?: boolean
  readonly puFreqHz?: number
}

export interface LampStateSnapshot {
  readonly id: string
  readonly voltageV: number
  readonly lit: boolean
}

export interface PowerMeter3pStateSnapshot {
  readonly id: string
  readonly uabV: number
  readonly ubcV: number
  readonly ucaV: number
  readonly uaV: number
  readonly ubV: number
  readonly ucV: number
  readonly powered: boolean
}

export interface WireTelemetrySnapshot {
  readonly id: string
  readonly currentRmsA: number
  readonly overcurrent: boolean
  readonly looseUnfastened: boolean
}

export interface MainSupplyVoltagesSnapshot {
  readonly uabV: number
  readonly ubcV: number
  readonly ucaV: number
  readonly powered: boolean
}

export interface CircuitStepSnapshot {
  readonly tick: number
  readonly simTimeSeconds: number
  readonly solverTimeUs: number
  readonly benchSupplyOn?: boolean
  readonly shortCircuitDetected: boolean
  readonly energizedNodeIds: readonly string[]
  readonly acNodeVoltages: ReadonlyMap<string, Complex>
  readonly dcNodeVoltages: ReadonlyMap<string, number>
  readonly breakers: ReadonlyMap<string, BreakerStateSnapshot>
  readonly contactors: ReadonlyMap<string, ContactorStateSnapshot>
  readonly timers: ReadonlyMap<string, TimerStateSnapshot>
  readonly thermalRelays: ReadonlyMap<string, ThermalRelayStateSnapshot>
  readonly motors: ReadonlyMap<string, MotorStateSnapshot>
  readonly vfds: ReadonlyMap<string, VfdStateSnapshot>
  readonly lamps: ReadonlyMap<string, LampStateSnapshot>
  readonly powerMeters?: ReadonlyMap<string, PowerMeter3pStateSnapshot>
  readonly mainSupplyVoltages?: MainSupplyVoltagesSnapshot
  readonly wires: ReadonlyMap<string, WireTelemetrySnapshot>
  readonly events: readonly CircuitDiagnosticEvent[]
}

export type MultimeterMode = 'OFF' | 'VAC' | 'VDC' | 'OHM' | 'CONT'

export interface MultimeterReading {
  readonly mode: MultimeterMode
  readonly numericValue: number | null
  readonly unit: string
  readonly displayText: string
  readonly continuityBeep: boolean
  readonly fuseBlown: boolean
  readonly errorCode?: 'live_resistance_measure' | 'probe_disconnected'
}

export interface TroubleshootingDiagnosisItem {
  readonly targetId: string
  readonly kind: FaultDecoratorKind
}

/** Trusted grading input assembled by SimKernel; never accept these evidence fields from the UI. */
export interface TroubleshootingSubmission {
  readonly diagnoses: readonly TroubleshootingDiagnosisItem[]
  readonly circuitVerifiedHealthy: boolean
  readonly misreplacedHealthyCount: number // Audited replacements not already covered by a wrong diagnosis
  readonly liveSafetyViolationCount: number
}

export interface TroubleshootingScoreReport {
  readonly score: number // 0..100
  readonly hitCount: number
  readonly totalFaults: number
  readonly hitRate: number // 0..1
  readonly misreplacedPenalty: number
  readonly safetyViolationPenalty: number
  readonly passed: boolean
}

export interface CircuitSolveInput {
  readonly wires: readonly WireInstance[]
  readonly faults: readonly FaultDecorator[]
  readonly mainBreakerClosed: boolean
  readonly dtSeconds: number
  readonly constructionMode?: ConstructionMode
}

export interface CircuitSolveOutput {
  readonly energizedNodeIds: readonly string[]
  readonly solverTimeUs: number
  readonly shortCircuitDetected: boolean
}

export interface ICircuitSolver {
  solve(input: CircuitSolveInput): CircuitSolveOutput
}
