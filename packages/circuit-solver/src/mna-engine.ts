import {
  isWireFullyTightened,
  isWireOvercurrent,
  terminalKey,
  validateComponentRemoval,
  validateMotorBridgeChange,
  type ConstructionMode,
  type ElectricalRuleResult,
  type FaultDecorator,
  type MotorBridgeMode,
  type WireInstance,
} from '@plc-sim/core'
import {
  COMPLEX_ZERO,
  ComplexLinearSystem,
  RealLinearSystem,
  complexAbs,
  complexAdd,
  complexInv,
  complexMul,
  complexPolar,
  complexSub,
  type Complex,
} from './linear-solver'
import {
  CONTACT_CLOSED_CONDUCTANCE_S,
  CONTACT_OPEN_CONDUCTANCE_S,
  DEFAULT_SOURCE_IMPEDANCE_OHM,
  DEFAULT_VFD_PARAMETERS,
  G_MIN_LEAKAGE_S,
  LIVE_RESISTANCE_TRIP_VOLTS,
  LOOSE_TERMINAL_DEFAULT_OHM,
  MAX_NONLINEAR_ITERATIONS,
  WIRE_CLOSED_CONDUCTANCE_S,
  type BreakerStateSnapshot,
  type CircuitDeviceSpec,
  type CircuitDiagnosticEvent,
  type CircuitStepSnapshot,
  type ContactDefinition,
  type ContactorStateSnapshot,
  type LampStateSnapshot,
  type MotorStateSnapshot,
  type MultimeterMode,
  type MultimeterReading,
  type PowerMeter3pStateSnapshot,
  type ThermalRelayStateSnapshot,
  type TimerStateSnapshot,
  type VfdParameters,
  type VfdStateSnapshot,
  type WireTelemetrySnapshot,
} from './types'

const PHASE_VOLT_RMS = 220
const V_L1 = complexPolar(PHASE_VOLT_RMS, 0)
const V_L2 = complexPolar(PHASE_VOLT_RMS, -120)
const V_L3 = complexPolar(PHASE_VOLT_RMS, 120)
const Y_SRC = complexInv(DEFAULT_SOURCE_IMPEDANCE_OHM)

// Symmetrical component operators: a = e^{+j120°}, a^2 = e^{-j120°}
const A_OP: Complex = { re: -0.5, im: Math.sqrt(3) / 2 }
const A2_OP: Complex = { re: -0.5, im: -Math.sqrt(3) / 2 }

const DC_SOURCE_CONDUCTANCE_S = 20 // 0.05 Ohm internal resistance
const RECTIFIER_DIODE_CONDUCTANCE_S = 5 // 0.2 Ohm forward bridge resistance
const RECTIFIER_DIODE_DROP_V = 1.4
const MOTOR_BRIDGE_CONDUCTANCE_S = 1000 // 1 mOhm solid copper bridge bar
const THERMAL_HEATER_CONDUCTANCE_S = 50 // 20 mOhm heater strip
const FUSE_CLOSED_CONDUCTANCE_S = 200 // 5 mOhm fuse link
const LAMP_RESISTANCE_OHM = 4800

function nowMs(): number {
  const perf = (globalThis as { performance?: { now(): number } }).performance
  return perf ? perf.now() : Date.now()
}

function defaultContactsForDevice(spec: CircuitDeviceSpec): readonly ContactDefinition[] {
  if (spec.contacts) return spec.contacts
  switch (spec.kind) {
    case 'CONTACTOR':
      return [
        { id: '1-2', fromTerminal: '1', toTerminal: '2', normalState: 'NO' },
        { id: '3-4', fromTerminal: '3', toTerminal: '4', normalState: 'NO' },
        { id: '5-6', fromTerminal: '5', toTerminal: '6', normalState: 'NO' },
        { id: '13-14', fromTerminal: '13', toTerminal: '14', normalState: 'NO' },
        { id: '21-22', fromTerminal: '21', toTerminal: '22', normalState: 'NC' },
        { id: '31-32', fromTerminal: '31', toTerminal: '32', normalState: 'NC' },
        { id: '43-44', fromTerminal: '43', toTerminal: '44', normalState: 'NO' },
      ]
    case 'RELAY':
      return [
        { id: '13-14', fromTerminal: '13', toTerminal: '14', normalState: 'NO' },
        { id: '21-22', fromTerminal: '21', toTerminal: '22', normalState: 'NC' },
        { id: '31-32', fromTerminal: '31', toTerminal: '32', normalState: 'NC' },
        { id: '43-44', fromTerminal: '43', toTerminal: '44', normalState: 'NO' },
      ]
    case 'TIMER_RELAY':
      return [
        { id: '13-14', fromTerminal: '13', toTerminal: '14', normalState: 'NO', delayed: false },
        { id: '21-22', fromTerminal: '21', toTerminal: '22', normalState: 'NC', delayed: false },
        { id: '55-56', fromTerminal: '55', toTerminal: '56', normalState: 'NC', delayed: true },
        { id: '67-68', fromTerminal: '67', toTerminal: '68', normalState: 'NO', delayed: true },
      ]
    case 'PUSH_BUTTON':
    case 'SELECTOR_SWITCH':
    case 'LIMIT_SWITCH':
      return [
        { id: '1-2', fromTerminal: '1', toTerminal: '2', normalState: 'NC' },
        { id: '3-4', fromTerminal: '3', toTerminal: '4', normalState: 'NO' },
      ]
    default:
      return []
  }
}

/** Terminal IDs shared by the electrical topology, pedia contract tests and asset anchors. */
export function listDeviceTerminalIds(dev: CircuitDeviceSpec): string[] {
  switch (dev.kind) {
    case 'THREE_PHASE_SOURCE':
      return ['L1', 'L2', 'L3', 'N', 'PE']
    case 'DC_POWER_SUPPLY':
      return ['L', 'N', 'DC_POS', 'DC_NEG']
    case 'MCB_3P':
      return ['L1', 'T1', 'L2', 'T2', 'L3', 'T3']
    case 'FUSE':
      return (dev.fusePoles ?? 1) === 3 ? ['L1', 'T1', 'L2', 'T2', 'L3', 'T3'] : ['1', '2']
    case 'CONTACTOR':
    case 'RELAY':
    case 'TIMER_RELAY': {
      const names = new Set<string>(['A1', 'A2'])
      for (const c of defaultContactsForDevice(dev)) {
        names.add(c.fromTerminal)
        names.add(c.toTerminal)
      }
      return [...names]
    }
    case 'THERMAL_RELAY':
      return ['1', '2', '3', '4', '5', '6', '95', '96', '97', '98']
    case 'PUSH_BUTTON':
    case 'SELECTOR_SWITCH':
    case 'LIMIT_SWITCH': {
      const names = new Set<string>()
      for (const c of defaultContactsForDevice(dev)) {
        names.add(c.fromTerminal)
        names.add(c.toTerminal)
      }
      return [...names]
    }
    case 'INDICATOR_LAMP':
      return ['X1', 'X2']
    case 'TRANSFORMER':
      return ['P1', 'P2', 'S1', 'S2']
    case 'BRIDGE_RECTIFIER':
      return ['AC1', 'AC2', 'DC_POS', 'DC_NEG']
    case 'RESISTOR':
    case 'TERMINAL_BLOCK':
      return ['1', '2']
    case 'MOTOR_3P':
      return ['U1', 'V1', 'W1', 'U2', 'V2', 'W2']
    case 'VFD':
      return ['R', 'S', 'T', 'U', 'V', 'W', 'STF', 'STR', 'RH', 'RM', 'RL', 'SD', 'AI_10V']
    case 'POWER_METER_3P':
      return ['UA', 'UB', 'UC', 'UN']
  }
}

interface InternalBreakerState {
  closed: boolean
  tripped: boolean
  ratedCurrentAmps: number
  poleCurrentsA: [number, number, number]
}

interface InternalContactorState {
  coilVoltageV: number
  armaturePos: number
  targetEnergized: boolean
  energized: boolean
  chatterEvents: number
  lastEnergizedToggleTick: number
}

interface InternalTimerState {
  coilVoltageV: number
  energized: boolean
  mode: 'ON_DELAY' | 'OFF_DELAY'
  delaySeconds: number
  elapsedSeconds: number
  timedOut: boolean
}

interface InternalThermalState {
  ratedCurrentAmps: number
  resetMode: 'H' | 'A'
  timeConstantS: number
  heatRatio: number
  maxPhaseCurrentA: number
  tripped: boolean
}

interface InternalMotorState {
  bridge: MotorBridgeMode
  omegaRadS: number
  torqueNm: number
  loadTorqueNm: number
  inertiaKgM2: number
  ratedRpm: number
  windingVoltagesV: [number, number, number]
  windingCurrentsA: [number, number, number]
  dcBrakeCurrentA: number
  phaseLossDetected: boolean
  stalled: boolean
  driveFrequencyHz: number
  vfdDriven: boolean
}

interface InternalVfdState {
  params: VfdParameters
  powered: boolean
  puRun: boolean
  puReverse: boolean
  puFreqHz: number
  extStf: boolean
  extStr: boolean
  extRh: boolean
  extRm: boolean
  extRl: boolean
  targetFreqHz: number
  outputFreqHz: number
  direction: -1 | 0 | 1
}

interface InternalRectifierState {
  acVoltageV: number
  dcVoltageV: number
  dcCurrentA: number
  acLoadConductanceS: number
}

interface InternalLampState {
  voltageV: number
  lit: boolean
}

export interface CircuitEngineInit {
  readonly devices: readonly CircuitDeviceSpec[]
  readonly wires: readonly WireInstance[]
  readonly faults?: readonly FaultDecorator[]
  readonly constructionMode?: ConstructionMode
  /** Upstream lab-bench main supply isolator feeding PWR (default true for headless MNA compatibility). */
  readonly benchSupplyOn?: boolean
}

export interface CircuitRecoveryState {
  readonly faults: readonly FaultDecorator[]
  readonly multimeterFuseBlown: boolean
  readonly liveResistanceViolationCount: number
  readonly circuitRevision: number
  readonly benchSupplyOn?: boolean
  readonly breakerClosedById: Readonly<Record<string, boolean>>
  readonly motorBridgeById: Readonly<Record<string, MotorBridgeMode>>
}

/**
 * Dual-channel 50Hz AC phasor + DC superposition MNA engine (ADR-003 / F-302..F-305).
 *
 * Key guarantees:
 * - Single linear solve per 10ms step for relay/contactor networks (armature travel
 *   15..20ms hysteresis eliminates zero-delay infinite oscillation loops).
 * - Bounded `<= 8` fixed-point coupling strictly for algebraic rectifier AC/DC reflection.
 * - Global G_min = 1e-12 S on all non-ground nodes + Norton source impedances prevent
 *   singular matrices and guarantee zero NaN / Infinity across 10,000+ continuous steps.
 */
export class CircuitSimulationEngine {
  private devices: CircuitDeviceSpec[] = []
  private deviceMap = new Map<string, CircuitDeviceSpec>()
  private deviceContacts = new Map<string, readonly ContactDefinition[]>()
  private wires: WireInstance[] = []
  private faults: FaultDecorator[] = []
  private constructionMode: ConstructionMode = 'fast'
  private benchSupplyOn = true

  // Node indexing (ordered by ascending static degree for fast sparse elimination)
  private terminalToNode = new Map<string, number>()
  private nodeToTerminal: string[] = []
  private nodeCount = 0

  // Reusable linear solvers
  private readonly acSolver = new ComplexLinearSystem()
  private readonly dcSolver = new RealLinearSystem()

  // Persistent latest solved voltages (indexed by nodeIndex 0..nodeCount-1)
  private lastAcRe = new Float64Array(0)
  private lastAcIm = new Float64Array(0)
  private lastDcV = new Float64Array(0)

  // Persistent physical device state
  private tick = 0
  private simTimeSeconds = 0
  private breakers = new Map<string, InternalBreakerState>()
  private contactors = new Map<string, InternalContactorState>()
  private timers = new Map<string, InternalTimerState>()
  private thermals = new Map<string, InternalThermalState>()
  private switchesPressed = new Map<string, boolean>()
  private motors = new Map<string, InternalMotorState>()
  private vfds = new Map<string, InternalVfdState>()
  private rectifiers = new Map<string, InternalRectifierState>()
  private lamps = new Map<string, InternalLampState>()
  private wireTelemetry = new Map<string, WireTelemetrySnapshot>()
  private vfdToMotorIds = new Map<string, string[]>()

  // Virtual multimeter fuse state (F-304 live resistance safety interlock)
  private multimeterFuseBlown = false
  private liveResistanceViolationCount = 0

  // Edits invalidate measurement evidence; physics ticks do not change the circuit revision.
  private circuitRevision = 0
  private lastSnapshot: CircuitStepSnapshot | null = null

  private invalidateSnapshot(): void {
    this.circuitRevision += 1
    this.lastSnapshot = null
  }

  getCircuitRevision(): number {
    return this.circuitRevision
  }

  getLiveResistanceViolationCount(): number {
    return this.liveResistanceViolationCount
  }

  constructor(init: CircuitEngineInit) {
    this.loadCircuit(init)
  }

  loadCircuit(init: CircuitEngineInit): void {
    this.devices = [...init.devices]
    this.deviceMap.clear()
    this.deviceContacts.clear()
    this.wires = init.wires.map((w) => ({ ...w }))
    this.faults = (init.faults ?? []).map((f) => ({ ...f }))
    this.constructionMode = init.constructionMode ?? 'fast'
    this.benchSupplyOn = init.benchSupplyOn ?? true

    this.tick = 0
    this.simTimeSeconds = 0
    this.breakers.clear()
    this.contactors.clear()
    this.timers.clear()
    this.thermals.clear()
    this.switchesPressed.clear()
    this.motors.clear()
    this.vfds.clear()
    this.rectifiers.clear()
    this.lamps.clear()
    this.wireTelemetry.clear()
    this.multimeterFuseBlown = false
    this.liveResistanceViolationCount = 0

    for (const dev of this.devices) {
      this.deviceMap.set(dev.id, dev)
      this.deviceContacts.set(dev.id, defaultContactsForDevice(dev))
      this.initDeviceState(dev)
    }

    this.rebuildTopology()
    this.invalidateSnapshot()
  }

  private initDeviceState(dev: CircuitDeviceSpec): void {
    switch (dev.kind) {
      case 'MCB_3P':
        this.breakers.set(dev.id, {
          closed: dev.initialClosed ?? true,
          tripped: false,
          ratedCurrentAmps: dev.ratedCurrentAmps ?? 16,
          poleCurrentsA: [0, 0, 0],
        })
        break
      case 'CONTACTOR':
      case 'RELAY':
        this.contactors.set(dev.id, {
          coilVoltageV: 0,
          armaturePos: 0,
          targetEnergized: false,
          energized: false,
          chatterEvents: 0,
          lastEnergizedToggleTick: -100,
        })
        break
      case 'TIMER_RELAY':
        this.timers.set(dev.id, {
          coilVoltageV: 0,
          energized: false,
          mode: dev.timerMode ?? 'ON_DELAY',
          delaySeconds: dev.timerDelaySeconds ?? 3.0,
          elapsedSeconds: 0,
          timedOut: false,
        })
        break
      case 'THERMAL_RELAY':
        this.thermals.set(dev.id, {
          ratedCurrentAmps: dev.ratedCurrentAmps ?? 4.5,
          resetMode: dev.thermalResetMode ?? 'H',
          timeConstantS: dev.thermalTimeConstantS ?? 24.0,
          heatRatio: 0,
          maxPhaseCurrentA: 0,
          tripped: false,
        })
        break
      case 'PUSH_BUTTON':
      case 'SELECTOR_SWITCH':
      case 'LIMIT_SWITCH':
        this.switchesPressed.set(dev.id, dev.initialClosed ?? false)
        break
      case 'MOTOR_3P':
        this.motors.set(dev.id, {
          bridge: dev.motorBridge ?? 'Y',
          omegaRadS: 0,
          torqueNm: 0,
          loadTorqueNm: 1.8,
          inertiaKgM2: dev.motorInertiaKgM2 ?? 0.055,
          ratedRpm: dev.motorRatedRpm ?? 1440,
          windingVoltagesV: [0, 0, 0],
          windingCurrentsA: [0, 0, 0],
          dcBrakeCurrentA: 0,
          phaseLossDetected: false,
          stalled: false,
          driveFrequencyHz: 50,
          vfdDriven: false,
        })
        break
      case 'VFD':
        this.vfds.set(dev.id, {
          params: { ...DEFAULT_VFD_PARAMETERS, ...(dev.vfdParams ?? {}) },
          powered: false,
          puRun: false,
          puReverse: false,
          puFreqHz: 50,
          extStf: false,
          extStr: false,
          extRh: false,
          extRm: false,
          extRl: false,
          targetFreqHz: 0,
          outputFreqHz: 0,
          direction: 0,
        })
        break
      case 'BRIDGE_RECTIFIER':
        this.rectifiers.set(dev.id, {
          acVoltageV: 0,
          dcVoltageV: 0,
          dcCurrentA: 0,
          acLoadConductanceS: 0,
        })
        break
      case 'INDICATOR_LAMP':
        this.lamps.set(dev.id, { voltageV: 0, lit: false })
        break
      default:
        break
    }
  }

  /**
   * Builds compact terminal-to-node indexing sorted by ascending static degree so
   * high-degree bus nodes (L1/L2/L3) are eliminated last, avoiding matrix fill-in.
   */
  private rebuildTopology(): void {
    this.terminalToNode.clear()
    const groundTerminals = new Set<string>()
    const degree = new Map<string, number>()

    const touch = (k: string): void => {
      if (!groundTerminals.has(k) && !degree.has(k)) {
        degree.set(k, 0)
      }
    }
    const addEdgeDegree = (a: string, b: string): void => {
      if (!groundTerminals.has(a)) degree.set(a, (degree.get(a) ?? 0) + 1)
      if (!groundTerminals.has(b)) degree.set(b, (degree.get(b) ?? 0) + 1)
    }

    // Mark reference ground terminals first
    for (const dev of this.devices) {
      if (dev.kind === 'THREE_PHASE_SOURCE') {
        groundTerminals.add(terminalKey(dev.id, 'N'))
        groundTerminals.add(terminalKey(dev.id, 'PE'))
      }
    }

    for (const dev of this.devices) {
      for (const t of listDeviceTerminalIds(dev)) {
        touch(terminalKey(dev.id, t))
      }
      for (const c of this.deviceContacts.get(dev.id) ?? []) {
        addEdgeDegree(terminalKey(dev.id, c.fromTerminal), terminalKey(dev.id, c.toTerminal))
      }
    }

    for (const w of this.wires) {
      const a = terminalKey(w.fromComponentId, w.fromTerminalId)
      const b = terminalKey(w.toComponentId, w.toTerminalId)
      touch(a)
      touch(b)
      addEdgeDegree(a, b)
    }

    for (const g of groundTerminals) {
      this.terminalToNode.set(g, -1)
    }

    // Ascending degree ordering keeps sparse elimination fill-in near linear O(N)
    const ordered = [...degree.entries()]
      .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
      .map(([k]) => k)

    this.nodeToTerminal = ordered
    this.nodeCount = ordered.length
    for (let i = 0; i < ordered.length; i++) {
      this.terminalToNode.set(ordered[i]!, i)
    }

    this.lastAcRe = new Float64Array(this.nodeCount)
    this.lastAcIm = new Float64Array(this.nodeCount)
    this.lastDcV = new Float64Array(this.nodeCount)

    // Detect which motors are connected downstream of a VFD output (U/V/W)
    this.vfdToMotorIds.clear()
    for (const dev of this.devices) {
      if (dev.kind !== 'VFD') continue
      const connectedMotors = new Set<string>()
      const vfdOutTerms = new Set([
        terminalKey(dev.id, 'U'),
        terminalKey(dev.id, 'V'),
        terminalKey(dev.id, 'W'),
      ])
      // BFS over wires from VFD output terminals to find motor stator terminals
      const visited = new Set<string>(vfdOutTerms)
      const queue = [...vfdOutTerms]
      while (queue.length > 0) {
        const cur = queue.shift()!
        for (const w of this.wires) {
          const a = terminalKey(w.fromComponentId, w.fromTerminalId)
          const b = terminalKey(w.toComponentId, w.toTerminalId)
          if (a === cur && !visited.has(b)) {
            visited.add(b)
            queue.push(b)
            const targetDev = this.deviceMap.get(w.toComponentId)
            if (targetDev?.kind === 'MOTOR_3P') connectedMotors.add(targetDev.id)
          } else if (b === cur && !visited.has(a)) {
            visited.add(a)
            queue.push(a)
            const targetDev = this.deviceMap.get(w.fromComponentId)
            if (targetDev?.kind === 'MOTOR_3P') connectedMotors.add(targetDev.id)
          }
        }
      }
      this.vfdToMotorIds.set(dev.id, [...connectedMotors])
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Runtime Control & Configuration Mutators                                 */
  /* ------------------------------------------------------------------------ */

  setConstructionMode(mode: ConstructionMode): void {
    if (this.constructionMode === mode) return
    this.constructionMode = mode
    this.invalidateSnapshot()
  }

  getConstructionMode(): ConstructionMode {
    return this.constructionMode
  }

  setWires(wires: readonly WireInstance[]): void {
    this.wires = wires.map((w) => ({ ...w }))
    this.rebuildTopology()
    this.invalidateSnapshot()
  }

  getWires(): readonly WireInstance[] {
    return this.wires
  }

  getDevices(): readonly CircuitDeviceSpec[] {
    return this.devices
  }

  addDevice(spec: CircuitDeviceSpec): ElectricalRuleResult<CircuitDeviceSpec> {
    if (this.isMainPowerEnergized()) {
      return {
        ok: false,
        code: 'live_wiring_forbidden',
        message: '主断路器 QF 合闸带电期间禁止安装元器件，请先断电。',
      }
    }
    if (this.deviceMap.has(spec.id)) {
      return {
        ok: false,
        code: 'din_rail_collision',
        message: `元器件 ${spec.id} 已存在于当前柜体中。`,
      }
    }
    this.devices = [...this.devices, spec]
    this.deviceMap.set(spec.id, spec)
    this.deviceContacts.set(spec.id, defaultContactsForDevice(spec))
    this.initDeviceState(spec)
    this.rebuildTopology()
    this.invalidateSnapshot()
    return { ok: true, value: spec }
  }

  removeDevice(deviceId: string): ElectricalRuleResult<CircuitDeviceSpec[]> {
    const result = validateComponentRemoval({
      componentId: deviceId,
      existingComponents: this.devices,
      existingWires: this.wires,
      circuitEnergized: this.isMainPowerEnergized() || this.isDeviceEnergized(deviceId),
    })
    if (!result.ok) return result
    this.devices = result.value
    this.deviceMap.delete(deviceId)
    this.deviceContacts.delete(deviceId)
    this.breakers.delete(deviceId)
    this.contactors.delete(deviceId)
    this.timers.delete(deviceId)
    this.thermals.delete(deviceId)
    this.switchesPressed.delete(deviceId)
    this.motors.delete(deviceId)
    this.vfds.delete(deviceId)
    this.rectifiers.delete(deviceId)
    this.lamps.delete(deviceId)
    this.rebuildTopology()
    this.invalidateSnapshot()
    return result
  }

  /**
   * Atomically replaces user-editable device and wire topology (used by Undo/Redo)
   * strictly while main power is off. Preserves kernel-owned faults, construction mode,
   * and multimeter fuse/violation audit state without side effects.
   */
  replaceEditableTopology(
    devices: readonly CircuitDeviceSpec[],
    wires: readonly WireInstance[],
  ): ElectricalRuleResult<{
    readonly devices: readonly CircuitDeviceSpec[]
    readonly wires: readonly WireInstance[]
  }> {
    if (this.isMainPowerEnergized()) {
      return {
        ok: false,
        code: 'live_wiring_forbidden',
        message: '主断路器 QF 合闸带电期间禁止撤销或变更电路接线与元器件，请先拉闸断电。',
      }
    }

    const nextIds = new Set(devices.map((d) => d.id))
    for (const prevDev of this.devices) {
      if (!nextIds.has(prevDev.id)) {
        this.breakers.delete(prevDev.id)
        this.contactors.delete(prevDev.id)
        this.timers.delete(prevDev.id)
        this.thermals.delete(prevDev.id)
        this.switchesPressed.delete(prevDev.id)
        this.motors.delete(prevDev.id)
        this.vfds.delete(prevDev.id)
        this.rectifiers.delete(prevDev.id)
        this.lamps.delete(prevDev.id)
      }
    }

    const prevIds = new Set(this.devices.map((d) => d.id))
    this.devices = devices.map((d) => ({ ...d }))
    this.deviceMap.clear()
    this.deviceContacts.clear()
    for (const dev of this.devices) {
      this.deviceMap.set(dev.id, dev)
      this.deviceContacts.set(dev.id, defaultContactsForDevice(dev))
      if (!prevIds.has(dev.id)) {
        this.initDeviceState(dev)
        if (dev.kind === 'MCB_3P') {
          const b = this.breakers.get(dev.id)
          if (b) b.closed = false
        }
      } else {
        // Synchronize editable configuration (motor bridge, timer/thermal/VFD settings) on existing devices
        if (dev.kind === 'MOTOR_3P') {
          const m = this.motors.get(dev.id)
          if (m) m.bridge = dev.motorBridge ?? 'Y'
        } else if (dev.kind === 'TIMER_RELAY') {
          const t = this.timers.get(dev.id)
          if (t) {
            if (dev.timerMode) t.mode = dev.timerMode
            if (dev.timerDelaySeconds !== undefined) {
              t.delaySeconds = Math.max(0.1, Math.min(600, dev.timerDelaySeconds))
            }
          }
        } else if (dev.kind === 'THERMAL_RELAY') {
          const fr = this.thermals.get(dev.id)
          if (fr) {
            if (dev.ratedCurrentAmps !== undefined) {
              fr.ratedCurrentAmps = Math.max(0.2, dev.ratedCurrentAmps)
            }
            if (dev.thermalResetMode) fr.resetMode = dev.thermalResetMode
          }
        } else if (dev.kind === 'VFD' && dev.vfdParams) {
          const v = this.vfds.get(dev.id)
          if (v) v.params = { ...DEFAULT_VFD_PARAMETERS, ...dev.vfdParams }
        }
      }
    }

    this.wires = wires.map((w) => ({ ...w }))
    this.rebuildTopology()
    this.invalidateSnapshot()
    return { ok: true, value: { devices: this.devices, wires: this.wires } }
  }

  setFaults(faults: readonly FaultDecorator[]): void {
    this.faults = faults.map((f) => ({ ...f }))
    this.invalidateSnapshot()
  }

  getFaults(): readonly FaultDecorator[] {
    return this.faults
  }

  setBenchSupplyOn(on: boolean): void {
    const next = Boolean(on)
    if (this.benchSupplyOn === next) return
    this.benchSupplyOn = next
    this.invalidateSnapshot()
  }

  isBenchSupplyOn(): boolean {
    return this.benchSupplyOn
  }

  hasThreePhaseSource(): boolean {
    return this.devices.some((d) => d.kind === 'THREE_PHASE_SOURCE')
  }

  /**
   * True when the lab bench main isolator is closed AND at least one cabinet breaker is closed.
   * Downstream cabinet circuits are energized at 380/220 V.
   */
  isMainPowerEnergized(): boolean {
    if (!this.benchSupplyOn) return false
    for (const b of this.breakers.values()) {
      if (b.closed) return true
    }
    return false
  }

  /**
   * True when the lab bench main supply is energized while all downstream cabinet breakers (e.g. QF1)
   * remain open — incoming feeder wires (PWR -> QF1 L1/L2/L3) still carry live 220/380 V!
   */
  isUpstreamSupplyLive(): boolean {
    return this.benchSupplyOn && !this.isMainPowerEnergized() && this.hasThreePhaseSource()
  }

  /**
   * Checks whether a specific physical terminal carries hazardous voltage (> 30 V AC/DC)
   * under the current bench supply and breaker state. Forces an immediate passive solve if needed.
   */
  isTerminalEnergized(componentId: string, terminalId: string): boolean {
    if (!this.benchSupplyOn) return false
    const dev = this.deviceMap.get(componentId)
    if (dev?.kind === 'THREE_PHASE_SOURCE' && (terminalId === 'L1' || terminalId === 'L2' || terminalId === 'L3')) {
      return true
    }
    const idx = this.terminalToNode.get(terminalKey(componentId, terminalId))
    if (idx === undefined || idx < 0) return false
    if (!this.lastSnapshot) {
      this.step(0.01)
    }
    const vAc = complexAbs(this.getAcVoltageAtNode(idx))
    const vDc = Math.abs(this.getDcVoltageAtNode(idx))
    return Math.hypot(vAc, vDc) > LIVE_RESISTANCE_TRIP_VOLTS
  }

  /**
   * Checks whether either endpoint of a wire is currently live (> 30 V), catching both
   * closed-breaker cabinet wires AND live upstream incoming feeders (PWR -> QF1) when QF1 is open.
   */
  isWireEnergized(
    wire: Pick<WireInstance, 'fromComponentId' | 'fromTerminalId' | 'toComponentId' | 'toTerminalId'>,
  ): boolean {
    return (
      this.isTerminalEnergized(wire.fromComponentId, wire.fromTerminalId) ||
      this.isTerminalEnergized(wire.toComponentId, wire.toTerminalId)
    )
  }

  /** Checks whether any terminal on the specified component carries live voltage (> 30 V). */
  isDeviceEnergized(deviceId: string): boolean {
    if (!this.benchSupplyOn) return false
    const dev = this.deviceMap.get(deviceId)
    if (!dev) return false
    for (const termId of listDeviceTerminalIds(dev)) {
      if (this.isTerminalEnergized(deviceId, termId)) {
        return true
      }
    }
    return false
  }

  setBreakerClosed(breakerId: string, closed: boolean): void {
    const b = this.breakers.get(breakerId)
    if (!b) return
    const changed = b.closed !== closed || (closed && b.tripped)
    b.closed = closed
    if (closed) {
      b.tripped = false
    }
    if (changed) this.invalidateSnapshot()
  }

  setSwitchPressed(switchId: string, pressed: boolean): void {
    if (this.switchesPressed.has(switchId) && this.switchesPressed.get(switchId) !== pressed) {
      this.switchesPressed.set(switchId, pressed)
      this.invalidateSnapshot()
    }
  }

  isSwitchPressed(switchId: string): boolean {
    return this.switchesPressed.get(switchId) ?? false
  }

  getSwitchesPressedSnapshot(): Readonly<Record<string, boolean>> {
    const out: Record<string, boolean> = {}
    for (const [k, v] of this.switchesPressed.entries()) {
      out[k] = v
    }
    return out
  }

  setMotorBridge(motorId: string, bridge: MotorBridgeMode): ElectricalRuleResult<MotorBridgeMode> {
    const guard = validateMotorBridgeChange({ circuitEnergized: this.isMainPowerEnergized() })
    if (!guard.ok) return guard
    const m = this.motors.get(motorId)
    if (!m) return { ok: false, code: 'component_not_found', message: '未找到待拆改连片的电动机。' }
    if (m.bridge !== bridge) {
      m.bridge = bridge
      this.invalidateSnapshot()
    }
    return { ok: true, value: bridge }
  }

  setMotorLoadTorque(motorId: string, torqueNm: number): void {
    const m = this.motors.get(motorId)
    if (m) {
      m.loadTorqueNm = Math.max(0, torqueNm)
      this.invalidateSnapshot()
    }
  }

  setTimerConfig(
    timerId: string,
    patch: Partial<{ mode: 'ON_DELAY' | 'OFF_DELAY'; delaySeconds: number }>,
  ): void {
    const t = this.timers.get(timerId)
    if (!t) return
    if (patch.mode !== undefined) t.mode = patch.mode
    if (patch.delaySeconds !== undefined) {
      t.delaySeconds = Math.max(0.1, Math.min(600, patch.delaySeconds))
    }
    this.invalidateSnapshot()
  }

  setThermalRelayConfig(
    relayId: string,
    patch: Partial<{ ratedCurrentAmps: number; resetMode: 'H' | 'A'; timeConstantS: number }>,
  ): void {
    const fr = this.thermals.get(relayId)
    if (!fr) return
    if (patch.ratedCurrentAmps !== undefined) {
      fr.ratedCurrentAmps = Math.max(0.2, patch.ratedCurrentAmps)
    }
    if (patch.resetMode !== undefined) fr.resetMode = patch.resetMode
    if (patch.timeConstantS !== undefined) fr.timeConstantS = Math.max(0.2, patch.timeConstantS)
    this.invalidateSnapshot()
  }

  triggerThermalRelayTest(relayId: string): void {
    const fr = this.thermals.get(relayId)
    if (fr) {
      fr.tripped = true
      fr.heatRatio = Math.max(fr.heatRatio, 1.0)
      this.invalidateSnapshot()
    }
  }

  resetThermalRelay(relayId: string): void {
    const fr = this.thermals.get(relayId)
    if (fr) {
      fr.tripped = false
      fr.heatRatio = 0
      this.invalidateSnapshot()
    }
  }

  setVfdParameters(vfdId: string, patch: Partial<VfdParameters>): void {
    const vfd = this.vfds.get(vfdId)
    if (!vfd) return
    if (patch.P1 !== undefined) vfd.params.P1 = Math.max(0, Math.min(120, patch.P1))
    if (patch.P2 !== undefined) vfd.params.P2 = Math.max(0, Math.min(120, patch.P2))
    if (patch.P4 !== undefined) vfd.params.P4 = Math.max(0, Math.min(120, patch.P4))
    if (patch.P5 !== undefined) vfd.params.P5 = Math.max(0, Math.min(120, patch.P5))
    if (patch.P6 !== undefined) vfd.params.P6 = Math.max(0, Math.min(120, patch.P6))
    if (patch.P7 !== undefined) vfd.params.P7 = Math.max(0.1, Math.min(60, patch.P7))
    if (patch.P8 !== undefined) vfd.params.P8 = Math.max(0.1, Math.min(60, patch.P8))
    if (patch.P79 !== undefined) vfd.params.P79 = patch.P79
    this.invalidateSnapshot()
  }

  setVfdExternalInputs(
    vfdId: string,
    inputs: Partial<{ stf: boolean; str: boolean; rh: boolean; rm: boolean; rl: boolean }>,
  ): void {
    const vfd = this.vfds.get(vfdId)
    if (!vfd) return
    if (inputs.stf !== undefined) vfd.extStf = inputs.stf
    if (inputs.str !== undefined) vfd.extStr = inputs.str
    if (inputs.rh !== undefined) vfd.extRh = inputs.rh
    if (inputs.rm !== undefined) vfd.extRm = inputs.rm
    if (inputs.rl !== undefined) vfd.extRl = inputs.rl
    this.invalidateSnapshot()
  }

  setVfdPuCommand(
    vfdId: string,
    cmd: Partial<{ run: boolean; reverse: boolean; freqHz: number }>,
  ): void {
    const vfd = this.vfds.get(vfdId)
    if (!vfd) return
    if (cmd.run !== undefined) vfd.puRun = cmd.run
    if (cmd.reverse !== undefined) vfd.puReverse = cmd.reverse
    if (cmd.freqHz !== undefined) vfd.puFreqHz = Math.max(0, Math.min(120, cmd.freqHz))
    this.invalidateSnapshot()
  }

  resetMultimeterFuse(): void {
    this.multimeterFuseBlown = false
  }

  isMultimeterFuseBlown(): boolean {
    return this.multimeterFuseBlown
  }

  /**
   * Captures fault decorators, safety-audit counters, breaker/motor states, and
   * circuit revision so a recovered Worker restores identical grading evidence.
   */
  exportRecoveryState(): CircuitRecoveryState {
    const breakerClosedById: Record<string, boolean> = {}
    for (const [id, br] of this.breakers.entries()) {
      breakerClosedById[id] = br.closed
    }
    const motorBridgeById: Record<string, MotorBridgeMode> = {}
    for (const [id, mot] of this.motors.entries()) {
      motorBridgeById[id] = mot.bridge
    }
    return {
      faults: this.faults.map((f) => ({ ...f })),
      multimeterFuseBlown: this.multimeterFuseBlown,
      liveResistanceViolationCount: this.liveResistanceViolationCount,
      circuitRevision: this.circuitRevision,
      benchSupplyOn: this.benchSupplyOn,
      breakerClosedById,
      motorBridgeById,
    }
  }

  /**
   * Restores captured fault decorators, audit counters, breaker/motor states, and
   * exact `circuitRevision` after a Worker rebuild without resetting measurement proofs.
   */
  restoreRecoveryState(
    state: CircuitRecoveryState,
    options?: {
      readonly preserveExistingFaults?: boolean
      readonly clearedFaultIds?: readonly string[]
    },
  ): void {
    if (options?.preserveExistingFaults) {
      if (options.clearedFaultIds && options.clearedFaultIds.length > 0) {
        const clearedSet = new Set(options.clearedFaultIds)
        this.faults = this.faults.filter((f) => !clearedSet.has(f.id))
      }
    } else {
      this.faults = state.faults.map((f) => ({ ...f }))
    }
    this.multimeterFuseBlown = Boolean(state.multimeterFuseBlown)
    this.liveResistanceViolationCount = Math.max(0, Math.floor(state.liveResistanceViolationCount))
    if (state.benchSupplyOn !== undefined) {
      this.benchSupplyOn = Boolean(state.benchSupplyOn)
    }
    for (const [id, closed] of Object.entries(state.breakerClosedById)) {
      const br = this.breakers.get(id)
      if (br) {
        br.closed = Boolean(closed)
        if (!br.closed) {
          br.tripped = false
        }
      }
    }
    for (const [id, bridge] of Object.entries(state.motorBridgeById)) {
      const mot = this.motors.get(id)
      if (mot) {
        mot.bridge = bridge
      }
      const devIdx = this.devices.findIndex((d) => d.id === id)
      if (devIdx >= 0) {
        const updated: CircuitDeviceSpec = { ...this.devices[devIdx]!, motorBridge: bridge }
        this.devices[devIdx] = updated
        this.deviceMap.set(id, updated)
      }
    }
    this.circuitRevision = state.circuitRevision
    this.lastSnapshot = null
  }

  /* ------------------------------------------------------------------------ */
  /* Fault Decorator Lookup Helpers                                           */
  /* ------------------------------------------------------------------------ */

  private findFault(targetId: string, kind?: FaultDecorator['kind']): FaultDecorator | undefined {
    for (const f of this.faults) {
      if (f.targetId === targetId && (!kind || f.kind === kind)) {
        return f
      }
    }
    return undefined
  }

  private getEffectiveParam<T extends number | string | boolean>(
    deviceId: string,
    paramKey: string,
    nominalValue: T,
  ): T {
    for (const f of this.faults) {
      if (
        f.kind === 'PARAM_MISCONFIG' &&
        f.targetId === deviceId &&
        f.overrideParamKey === paramKey &&
        f.overrideParamValue !== undefined
      ) {
        return f.overrideParamValue as T
      }
    }
    return nominalValue
  }

  private getNode(deviceId: string, terminalId: string): number {
    return this.terminalToNode.get(terminalKey(deviceId, terminalId)) ?? -1
  }

  private getAcVoltageAtNode(nodeIdx: number): Complex {
    if (nodeIdx < 0 || nodeIdx >= this.nodeCount) return COMPLEX_ZERO
    return { re: this.lastAcRe[nodeIdx] ?? 0, im: this.lastAcIm[nodeIdx] ?? 0 }
  }

  private getDcVoltageAtNode(nodeIdx: number): number {
    if (nodeIdx < 0 || nodeIdx >= this.nodeCount) return 0
    return this.lastDcV[nodeIdx] ?? 0
  }

  private isContactClosed(
    dev: CircuitDeviceSpec,
    contact: ContactDefinition,
    actuated: boolean,
  ): boolean {
    const specificTarget = `${dev.id}:${contact.id}`
    const welded =
      this.findFault(specificTarget, 'CONTACT_WELDED') ?? this.findFault(dev.id, 'CONTACT_WELDED')
    if (welded) {
      return welded.weldedClosed ?? true
    }
    const openFault = this.findFault(specificTarget, 'OPEN_CIRCUIT')
    if (openFault) {
      return false
    }
    return contact.normalState === 'NO' ? actuated : !actuated
  }

  private getWireConductance(wire: WireInstance): {
    conductanceS: number
    looseUnfastened: boolean
  } {
    const openFault =
      this.findFault(wire.id, 'OPEN_CIRCUIT') ??
      this.findFault(terminalKey(wire.fromComponentId, wire.fromTerminalId), 'OPEN_CIRCUIT') ??
      this.findFault(terminalKey(wire.toComponentId, wire.toTerminalId), 'OPEN_CIRCUIT')
    if (openFault) {
      // Truly severed conductor core (0 S); global G_min = 1e-12 S preserves matrix nonsingularity
      return { conductanceS: 0, looseUnfastened: false }
    }

    const looseFault =
      this.findFault(wire.id, 'LOOSE_TERMINAL') ??
      this.findFault(terminalKey(wire.fromComponentId, wire.fromTerminalId), 'LOOSE_TERMINAL') ??
      this.findFault(terminalKey(wire.toComponentId, wire.toTerminalId), 'LOOSE_TERMINAL')
    if (looseFault) {
      const r = Math.max(10, looseFault.overrideResistanceOhm ?? LOOSE_TERMINAL_DEFAULT_OHM)
      return { conductanceS: 1 / r, looseUnfastened: false }
    }

    if (this.constructionMode === 'strict' && !isWireFullyTightened(wire)) {
      return { conductanceS: 1 / LOOSE_TERMINAL_DEFAULT_OHM, looseUnfastened: true }
    }

    return { conductanceS: WIRE_CLOSED_CONDUCTANCE_S, looseUnfastened: false }
  }

  private computeMotorStatorImpedance(motor: InternalMotorState): Complex {
    const freqRatio = Math.max(0.08, motor.driveFrequencyHz / 50)
    const omegaSync = (2 * Math.PI * motor.driveFrequencyHz) / 2 // 4-pole: 1500 RPM at 50Hz
    const rawSlip = omegaSync > 1e-3 ? (omegaSync - Math.abs(motor.omegaRadS)) / omegaSync : 1
    // Passive positive-real impedance for MNA matrix stability (keeps Y passive even during regen)
    const s = Math.max(0.008, Math.min(2.0, Math.abs(rawSlip)))

    const r1 = 3.0
    const x1 = 5.0 * freqRatio
    const r2 = 2.4
    const x2 = 5.0 * freqRatio
    const xm = 95.0 * freqRatio

    // Parallel combination of j*Xm with (R2/s + j*X2)
    const zrRe = r2 / s
    const zrIm = x2
    const numRe = -zrIm * xm
    const numIm = zrRe * xm
    const denRe = zrRe
    const denIm = zrIm + xm
    const denMagSq = denRe * denRe + denIm * denIm
    const zpRe = (numRe * denRe + numIm * denIm) / denMagSq
    const zpIm = (numIm * denRe - numRe * denIm) / denMagSq

    return { re: r1 + zpRe, im: x1 + zpIm }
  }

  /* ------------------------------------------------------------------------ */
  /* Matrix Stamping (AC Phasor + DC Superposition)                           */
  /* ------------------------------------------------------------------------ */

  private stampPassiveNetwork(
    includeIndependentSources: boolean,
    stampDc: boolean,
  ): { hasActiveDcSource: boolean } {
    const n = this.nodeCount
    this.acSolver.reset(n)
    if (stampDc) this.dcSolver.reset(n)

    // Global numerical stability axiom: G_min = 1e-12 S leakage to ground on every non-ground node
    for (let i = 0; i < n; i++) {
      this.acSolver.addEntry(i, i, G_MIN_LEAKAGE_S, 0)
      if (stampDc) this.dcSolver.stampConductance(i, -1, G_MIN_LEAKAGE_S)
    }

    let hasActiveDcSource = false

    const stampResistorBoth = (n1: number, n2: number, g: number): void => {
      if (g === 0) return
      this.acSolver.stampAdmittance(n1, n2, g, 0)
      if (stampDc) this.dcSolver.stampConductance(n1, n2, g)
    }

    // 1. Stamp all wires
    for (const w of this.wires) {
      const n1 = this.getNode(w.fromComponentId, w.fromTerminalId)
      const n2 = this.getNode(w.toComponentId, w.toTerminalId)
      const { conductanceS } = this.getWireConductance(w)
      stampResistorBoth(n1, n2, conductanceS)
    }

    // 2. Stamp all devices
    for (const dev of this.devices) {
      switch (dev.kind) {
        case 'THREE_PHASE_SOURCE': {
          const l1 = this.getNode(dev.id, 'L1')
          const l2 = this.getNode(dev.id, 'L2')
          const l3 = this.getNode(dev.id, 'L3')
          if (includeIndependentSources && this.benchSupplyOn) {
            this.acSolver.stampNortonSource(l1, -1, V_L1.re, V_L1.im, Y_SRC.re, Y_SRC.im)
            this.acSolver.stampNortonSource(l2, -1, V_L2.re, V_L2.im, Y_SRC.re, Y_SRC.im)
            this.acSolver.stampNortonSource(l3, -1, V_L3.re, V_L3.im, Y_SRC.re, Y_SRC.im)
          } else {
            // De-energized source internal impedance for Thevenin resistance measurement or bench isolator OFF
            this.acSolver.stampAdmittance(l1, -1, Y_SRC.re, Y_SRC.im)
            this.acSolver.stampAdmittance(l2, -1, Y_SRC.re, Y_SRC.im)
            this.acSolver.stampAdmittance(l3, -1, Y_SRC.re, Y_SRC.im)
          }
          if (stampDc) {
            const gDcSrc = 1 / DEFAULT_SOURCE_IMPEDANCE_OHM.re
            this.dcSolver.stampConductance(l1, -1, gDcSrc)
            this.dcSolver.stampConductance(l2, -1, gDcSrc)
            this.dcSolver.stampConductance(l3, -1, gDcSrc)
          }
          break
        }

        case 'DC_POWER_SUPPLY': {
          const pos = this.getNode(dev.id, 'DC_POS')
          const neg = this.getNode(dev.id, 'DC_NEG')
          const lNode = this.getNode(dev.id, 'L')
          const nNode = this.getNode(dev.id, 'N')
          // Input AC impedance
          this.acSolver.stampAdmittance(lNode, nNode, 1 / 2000, 0)
          if (stampDc && !includeIndependentSources) {
            this.dcSolver.stampConductance(pos, neg, DC_SOURCE_CONDUCTANCE_S)
          }
          // Powered DC injection is stamped after this tick's AC solve, not from a stale input state.
          break
        }

        case 'MCB_3P': {
          const b = this.breakers.get(dev.id)!
          // Open breaker provides true air-gap isolation (0 S); global G_min keeps downstream nonsingular at 0V
          if (b.closed) {
            stampResistorBoth(this.getNode(dev.id, 'L1'), this.getNode(dev.id, 'T1'), CONTACT_CLOSED_CONDUCTANCE_S)
            stampResistorBoth(this.getNode(dev.id, 'L2'), this.getNode(dev.id, 'T2'), CONTACT_CLOSED_CONDUCTANCE_S)
            stampResistorBoth(this.getNode(dev.id, 'L3'), this.getNode(dev.id, 'T3'), CONTACT_CLOSED_CONDUCTANCE_S)
          }
          break
        }

        case 'FUSE': {
          const blown = Boolean(this.findFault(dev.id, 'OPEN_CIRCUIT'))
          const g = blown ? CONTACT_OPEN_CONDUCTANCE_S : FUSE_CLOSED_CONDUCTANCE_S
          if ((dev.fusePoles ?? 1) === 3) {
            stampResistorBoth(this.getNode(dev.id, 'L1'), this.getNode(dev.id, 'T1'), g)
            stampResistorBoth(this.getNode(dev.id, 'L2'), this.getNode(dev.id, 'T2'), g)
            stampResistorBoth(this.getNode(dev.id, 'L3'), this.getNode(dev.id, 'T3'), g)
          } else {
            stampResistorBoth(this.getNode(dev.id, '1'), this.getNode(dev.id, '2'), g)
          }
          break
        }

        case 'CONTACTOR':
        case 'RELAY': {
          const st = this.contactors.get(dev.id)!
          const a1 = this.getNode(dev.id, 'A1')
          const a2 = this.getNode(dev.id, 'A2')
          const coilBurned = Boolean(this.findFault(dev.id, 'COIL_BURNED'))
          if (coilBurned) {
            stampResistorBoth(a1, a2, CONTACT_OPEN_CONDUCTANCE_S)
          } else if (dev.coilVoltageType === 'DC') {
            stampResistorBoth(a1, a2, 1 / 600)
          } else {
            const yCoil = complexInv({ re: 800, im: 1000 })
            this.acSolver.stampAdmittance(a1, a2, yCoil.re, yCoil.im)
            if (stampDc) this.dcSolver.stampConductance(a1, a2, 1 / 800)
          }

          for (const c of this.deviceContacts.get(dev.id) ?? []) {
            // Realistic break-before-make armature thresholds
            const actuated =
              c.normalState === 'NC' ? st.armaturePos > 0.35 : st.armaturePos >= 0.85
            const closed = this.isContactClosed(dev, c, actuated)
            const g = closed ? CONTACT_CLOSED_CONDUCTANCE_S : CONTACT_OPEN_CONDUCTANCE_S
            stampResistorBoth(
              this.getNode(dev.id, c.fromTerminal),
              this.getNode(dev.id, c.toTerminal),
              g,
            )
          }
          break
        }

        case 'TIMER_RELAY': {
          const st = this.timers.get(dev.id)!
          const a1 = this.getNode(dev.id, 'A1')
          const a2 = this.getNode(dev.id, 'A2')
          const coilBurned = Boolean(this.findFault(dev.id, 'COIL_BURNED'))
          if (coilBurned) {
            stampResistorBoth(a1, a2, CONTACT_OPEN_CONDUCTANCE_S)
          } else {
            const yCoil = complexInv({ re: 1200, im: 1400 })
            this.acSolver.stampAdmittance(a1, a2, yCoil.re, yCoil.im)
            if (stampDc) this.dcSolver.stampConductance(a1, a2, 1 / 1200)
          }

          for (const c of this.deviceContacts.get(dev.id) ?? []) {
            const actuated = c.delayed ? st.timedOut : st.energized
            const closed = this.isContactClosed(dev, c, actuated)
            const g = closed ? CONTACT_CLOSED_CONDUCTANCE_S : CONTACT_OPEN_CONDUCTANCE_S
            stampResistorBoth(
              this.getNode(dev.id, c.fromTerminal),
              this.getNode(dev.id, c.toTerminal),
              g,
            )
          }
          break
        }

        case 'THERMAL_RELAY': {
          const fr = this.thermals.get(dev.id)!
          // 3 series heater strips
          stampResistorBoth(this.getNode(dev.id, '1'), this.getNode(dev.id, '2'), THERMAL_HEATER_CONDUCTANCE_S)
          stampResistorBoth(this.getNode(dev.id, '3'), this.getNode(dev.id, '4'), THERMAL_HEATER_CONDUCTANCE_S)
          stampResistorBoth(this.getNode(dev.id, '5'), this.getNode(dev.id, '6'), THERMAL_HEATER_CONDUCTANCE_S)
          // 95-96 NC trip contact, 97-98 NO alarm contact
          const ncClosed = this.isContactClosed(
            dev,
            { id: '95-96', fromTerminal: '95', toTerminal: '96', normalState: 'NC' },
            fr.tripped,
          )
          const noClosed = this.isContactClosed(
            dev,
            { id: '97-98', fromTerminal: '97', toTerminal: '98', normalState: 'NO' },
            fr.tripped,
          )
          stampResistorBoth(
            this.getNode(dev.id, '95'),
            this.getNode(dev.id, '96'),
            ncClosed ? CONTACT_CLOSED_CONDUCTANCE_S : CONTACT_OPEN_CONDUCTANCE_S,
          )
          stampResistorBoth(
            this.getNode(dev.id, '97'),
            this.getNode(dev.id, '98'),
            noClosed ? CONTACT_CLOSED_CONDUCTANCE_S : CONTACT_OPEN_CONDUCTANCE_S,
          )
          break
        }

        case 'PUSH_BUTTON':
        case 'SELECTOR_SWITCH':
        case 'LIMIT_SWITCH': {
          const pressed = this.switchesPressed.get(dev.id) ?? false
          for (const c of this.deviceContacts.get(dev.id) ?? []) {
            const closed = this.isContactClosed(dev, c, pressed)
            const g = closed ? CONTACT_CLOSED_CONDUCTANCE_S : CONTACT_OPEN_CONDUCTANCE_S
            stampResistorBoth(
              this.getNode(dev.id, c.fromTerminal),
              this.getNode(dev.id, c.toTerminal),
              g,
            )
          }
          break
        }

        case 'INDICATOR_LAMP': {
          const openFault = Boolean(this.findFault(dev.id, 'OPEN_CIRCUIT'))
          const g = openFault ? CONTACT_OPEN_CONDUCTANCE_S : 1 / LAMP_RESISTANCE_OHM
          stampResistorBoth(this.getNode(dev.id, 'X1'), this.getNode(dev.id, 'X2'), g)
          break
        }

        case 'TRANSFORMER': {
          const p1 = this.getNode(dev.id, 'P1')
          const p2 = this.getNode(dev.id, 'P2')
          const s1 = this.getNode(dev.id, 'S1')
          const s2 = this.getNode(dev.id, 'S2')
          const openFault = Boolean(this.findFault(dev.id, 'OPEN_CIRCUIT'))
          if (openFault) {
            stampResistorBoth(p1, p2, CONTACT_OPEN_CONDUCTANCE_S)
            stampResistorBoth(s1, s2, CONTACT_OPEN_CONDUCTANCE_S)
          } else {
            const ratio = dev.transformerRatio ?? 36 / 380
            const ySec = complexInv({ re: 0.08, im: 0.05 })
            const yMag = complexInv({ re: 500, im: 1500 })
            this.acSolver.stampIsolatedTransformer(
              p1,
              p2,
              s1,
              s2,
              ratio,
              ySec.re,
              ySec.im,
              yMag.re,
              yMag.im,
            )
            if (stampDc) {
              // DC winding resistance only (no DC transformer coupling)
              this.dcSolver.stampConductance(p1, p2, 1 / 12)
              this.dcSolver.stampConductance(s1, s2, 1 / 0.25)
            }
          }
          break
        }

        case 'BRIDGE_RECTIFIER': {
          const rec = this.rectifiers.get(dev.id)!
          const ac1 = this.getNode(dev.id, 'AC1')
          const ac2 = this.getNode(dev.id, 'AC2')
          const dcPos = this.getNode(dev.id, 'DC_POS')
          const dcNeg = this.getNode(dev.id, 'DC_NEG')
          const acG = Math.max(1e-6, rec.acLoadConductanceS)
          this.acSolver.stampAdmittance(ac1, ac2, acG, 0)
          if (stampDc) {
            const vDcOc = Math.max(0, 0.9 * rec.acVoltageV - RECTIFIER_DIODE_DROP_V)
            if (includeIndependentSources && vDcOc > 0.1) {
              this.dcSolver.stampNortonSource(dcPos, dcNeg, vDcOc, RECTIFIER_DIODE_CONDUCTANCE_S)
              hasActiveDcSource = true
            } else {
              this.dcSolver.stampConductance(dcPos, dcNeg, 1e-6)
            }
          }
          break
        }

        case 'RESISTOR': {
          const openFault = Boolean(this.findFault(dev.id, 'OPEN_CIRCUIT'))
          const r = Math.max(0.01, dev.resistanceOhm ?? 2.0)
          const g = openFault ? CONTACT_OPEN_CONDUCTANCE_S : 1 / r
          stampResistorBoth(this.getNode(dev.id, '1'), this.getNode(dev.id, '2'), g)
          break
        }

        case 'MOTOR_3P': {
          const motor = this.motors.get(dev.id)!
          const u1 = this.getNode(dev.id, 'U1')
          const v1 = this.getNode(dev.id, 'V1')
          const w1 = this.getNode(dev.id, 'W1')
          const u2 = this.getNode(dev.id, 'U2')
          const v2 = this.getNode(dev.id, 'V2')
          const w2 = this.getNode(dev.id, 'W2')

          const zW = this.computeMotorStatorImpedance(motor)
          const yW = complexInv(zW)
          this.acSolver.stampAdmittance(u1, u2, yW.re, yW.im)
          this.acSolver.stampAdmittance(v1, v2, yW.re, yW.im)
          this.acSolver.stampAdmittance(w1, w2, yW.re, yW.im)

          if (stampDc) {
            // Pure stator copper DC resistance (~3.0 Ohm/winding) for E-08 dynamic braking
            const gDcWinding = 1 / 3.0
            this.dcSolver.stampConductance(u1, u2, gDcWinding)
            this.dcSolver.stampConductance(v1, v2, gDcWinding)
            this.dcSolver.stampConductance(w1, w2, gDcWinding)
          }

          if (motor.bridge === 'Y') {
            stampResistorBoth(u2, v2, MOTOR_BRIDGE_CONDUCTANCE_S)
            stampResistorBoth(v2, w2, MOTOR_BRIDGE_CONDUCTANCE_S)
          } else if (motor.bridge === 'DELTA') {
            stampResistorBoth(u1, w2, MOTOR_BRIDGE_CONDUCTANCE_S)
            stampResistorBoth(v1, u2, MOTOR_BRIDGE_CONDUCTANCE_S)
            stampResistorBoth(w1, v2, MOTOR_BRIDGE_CONDUCTANCE_S)
          }
          break
        }

        case 'VFD': {
          const vfd = this.vfds.get(dev.id)!
          const rN = this.getNode(dev.id, 'R')
          const sN = this.getNode(dev.id, 'S')
          const tN = this.getNode(dev.id, 'T')
          const uN = this.getNode(dev.id, 'U')
          const vN = this.getNode(dev.id, 'V')
          const wN = this.getNode(dev.id, 'W')

          // High-impedance input rectifier load on R/S/T
          this.acSolver.stampAdmittance(rN, sN, 1 / 800, 0)
          this.acSolver.stampAdmittance(sN, tN, 1 / 800, 0)
          this.acSolver.stampAdmittance(tN, rN, 1 / 800, 0)

          if (includeIndependentSources && vfd.powered && vfd.outputFreqHz > 0.05 && vfd.direction !== 0) {
            const vScale = Math.min(1.0, Math.max(0.08, vfd.outputFreqHz / 50))
            const vMag = PHASE_VOLT_RMS * vScale
            const vU = complexPolar(vMag, 0)
            const vV = complexPolar(vMag, vfd.direction > 0 ? -120 : 120)
            const vW = complexPolar(vMag, vfd.direction > 0 ? 120 : -120)
            const yOut = complexInv({ re: 0.08, im: 0.04 })
            this.acSolver.stampNortonSource(uN, -1, vU.re, vU.im, yOut.re, yOut.im)
            this.acSolver.stampNortonSource(vN, -1, vV.re, vV.im, yOut.re, yOut.im)
            this.acSolver.stampNortonSource(wN, -1, vW.re, vW.im, yOut.re, yOut.im)
          } else {
            this.acSolver.stampAdmittance(uN, -1, 1e-6, 0)
            this.acSolver.stampAdmittance(vN, -1, 1e-6, 0)
            this.acSolver.stampAdmittance(wN, -1, 1e-6, 0)
          }
          break
        }

        case 'TERMINAL_BLOCK': {
          const openFault = Boolean(this.findFault(dev.id, 'OPEN_CIRCUIT'))
          stampResistorBoth(
            this.getNode(dev.id, '1'),
            this.getNode(dev.id, '2'),
            openFault ? CONTACT_OPEN_CONDUCTANCE_S : WIRE_CLOSED_CONDUCTANCE_S,
          )
          break
        }

        case 'POWER_METER_3P': {
          const gSense = 1e-6 // 1 MOhm high-impedance voltage sensing channels
          const un = this.getNode(dev.id, 'UN')
          stampResistorBoth(this.getNode(dev.id, 'UA'), un, gSense)
          stampResistorBoth(this.getNode(dev.id, 'UB'), un, gSense)
          stampResistorBoth(this.getNode(dev.id, 'UC'), un, gSense)
          break
        }
      }
    }

    return { hasActiveDcSource }
  }

  /* ------------------------------------------------------------------------ */
  /* Main 100Hz Fixed-Step Advance                                            */
  /* ------------------------------------------------------------------------ */

  step(dtSeconds = 0.01): CircuitStepSnapshot {
    const t0 = nowMs()
    this.tick += 1
    this.simTimeSeconds += dtSeconds

    const events: CircuitDiagnosticEvent[] = []
    const hasRectifiers = this.rectifiers.size > 0
    const hasDcDevices =
      hasRectifiers || this.devices.some((d) => d.kind === 'DC_POWER_SUPPLY')

    // 1. Solve AC phasor (+ DC superposition when active).
    // Contactors/relays NEVER flip inside this loop (ADR-003 strict mechanical delay);
    // bounded <= 8 loop applies ONLY to algebraic rectifier AC/DC reflection.
    const maxIters = hasRectifiers ? MAX_NONLINEAR_ITERATIONS : 1
    let acSol: { readonly re: Float64Array; readonly im: Float64Array } = {
      re: this.lastAcRe,
      im: this.lastAcIm,
    }
    let dcSol: Float64Array = this.lastDcV
    let solvedDc = false

    for (let iter = 0; iter < maxIters; iter++) {
      let { hasActiveDcSource } = this.stampPassiveNetwork(true, hasDcDevices)
      acSol = this.acSolver.solve()
      // A PSU is a converter, not an unconditional battery: qualify L/N from the current AC solution.
      for (const dev of this.devices) {
        if (dev.kind !== 'DC_POWER_SUPPLY') continue
        const l = this.getNode(dev.id, 'L')
        const n = this.getNode(dev.id, 'N')
        const inputVac = Math.hypot(
          (l >= 0 ? acSol.re[l]! : 0) - (n >= 0 ? acSol.re[n]! : 0),
          (l >= 0 ? acSol.im[l]! : 0) - (n >= 0 ? acSol.im[n]! : 0),
        )
        if (inputVac < 85) continue
        this.dcSolver.stampNortonSource(
          this.getNode(dev.id, 'DC_POS'),
          this.getNode(dev.id, 'DC_NEG'),
          dev.ratedVoltageV ?? 24,
          DC_SOURCE_CONDUCTANCE_S,
        )
        hasActiveDcSource = true
      }
      if (hasDcDevices && hasActiveDcSource) {
        dcSol = this.dcSolver.solve()
        solvedDc = true
      } else {
        solvedDc = false
      }

      if (!hasRectifiers) break

      // Update rectifier algebraic AC->DC coupling and check convergence
      let maxDelta = 0
      for (const [recId, rec] of this.rectifiers.entries()) {
        const ac1 = this.getNode(recId, 'AC1')
        const ac2 = this.getNode(recId, 'AC2')
        const vAc1: Complex =
          ac1 >= 0 ? { re: acSol.re[ac1]!, im: acSol.im[ac1]! } : COMPLEX_ZERO
        const vAc2: Complex =
          ac2 >= 0 ? { re: acSol.re[ac2]!, im: acSol.im[ac2]! } : COMPLEX_ZERO
        const nextVac = complexAbs(complexSub(vAc1, vAc2))
        maxDelta = Math.max(maxDelta, Math.abs(nextVac - rec.acVoltageV))
        rec.acVoltageV = nextVac

        const dcPos = this.getNode(recId, 'DC_POS')
        const dcNeg = this.getNode(recId, 'DC_NEG')
        const vDcPos = solvedDc && dcPos >= 0 ? dcSol[dcPos]! : 0
        const vDcNeg = solvedDc && dcNeg >= 0 ? dcSol[dcNeg]! : 0
        const vDc = vDcPos - vDcNeg
        const vDcOc = Math.max(0, 0.9 * nextVac - RECTIFIER_DIODE_DROP_V)
        const iDc = solvedDc && vDcOc > 0.1 ? Math.max(0, (vDcOc - vDc) * RECTIFIER_DIODE_CONDUCTANCE_S) : 0
        maxDelta = Math.max(maxDelta, Math.abs(vDc - rec.dcVoltageV))
        rec.dcVoltageV = vDc
        rec.dcCurrentA = iDc

        const pDc = Math.max(0, vDc * iDc)
        rec.acLoadConductanceS =
          nextVac > 2.0 && pDc > 0.05 ? Math.min(2.0, pDc / (nextVac * nextVac)) : 1e-6
      }

      if (iter > 0 && maxDelta < 0.05) {
        break
      }
    }

    // Persist finite node voltages
    for (let i = 0; i < this.nodeCount; i++) {
      const r = acSol.re[i] ?? 0
      const im = acSol.im[i] ?? 0
      this.lastAcRe[i] = Number.isFinite(r) ? r : 0
      this.lastAcIm[i] = Number.isFinite(im) ? im : 0
      const dc = solvedDc ? (dcSol[i] ?? 0) : 0
      this.lastDcV[i] = Number.isFinite(dc) ? dc : 0
    }

    // 2. Check Circuit Breaker (QF) electromagnetic instantaneous short-circuit trip (> 10 * In)
    let shortCircuitDetected = false
    for (const dev of this.devices) {
      if (dev.kind !== 'MCB_3P') continue
      const b = this.breakers.get(dev.id)!
      const g = b.closed ? CONTACT_CLOSED_CONDUCTANCE_S : 0
      const poles: readonly [string, string][] = [
        ['L1', 'T1'],
        ['L2', 'T2'],
        ['L3', 'T3'],
      ]
      let maxPoleA = 0
      for (let p = 0; p < 3; p++) {
        const [aT, bT] = poles[p]!
        const nA = this.getNode(dev.id, aT)
        const nB = this.getNode(dev.id, bT)
        const dAc = complexSub(this.getAcVoltageAtNode(nA), this.getAcVoltageAtNode(nB))
        const iAc = complexAbs(dAc) * g
        const iDc = Math.abs(this.getDcVoltageAtNode(nA) - this.getDcVoltageAtNode(nB)) * g
        const iRms = Math.hypot(iAc, iDc)
        b.poleCurrentsA[p] = iRms
        if (iRms > maxPoleA) maxPoleA = iRms
      }

      if (b.closed && maxPoleA > 10 * b.ratedCurrentAmps) {
        b.closed = false
        b.tripped = true
        shortCircuitDetected = true
        events.push({
          tick: this.tick,
          severity: 'error',
          code: 'short_circuit_trip',
          targetId: dev.id,
          message: `断路器 ${dev.designator} 检测到相间短路冲击电流 (${maxPoleA.toFixed(1)}A > ${(10 * b.ratedCurrentAmps).toFixed(0)}A)，瞬时电磁脱扣跳闸！`,
        })
      }
    }

    // 3. Advance Contactor / Relay mechanical armature state machines (15..20ms hysteresis, ADR-003)
    for (const dev of this.devices) {
      if (dev.kind !== 'CONTACTOR' && dev.kind !== 'RELAY') continue
      const st = this.contactors.get(dev.id)!
      const a1 = this.getNode(dev.id, 'A1')
      const a2 = this.getNode(dev.id, 'A2')
      const vCoil =
        dev.coilVoltageType === 'DC'
          ? Math.abs(this.getDcVoltageAtNode(a1) - this.getDcVoltageAtNode(a2))
          : complexAbs(complexSub(this.getAcVoltageAtNode(a1), this.getAcVoltageAtNode(a2)))
      st.coilVoltageV = vCoil

      const uRated = dev.ratedVoltageV ?? (dev.coilVoltageType === 'DC' ? 24 : 220)
      const coilBurned = Boolean(this.findFault(dev.id, 'COIL_BURNED'))
      const prevTarget = st.targetEnergized
      if (coilBurned) {
        st.targetEnergized = false
      } else if (vCoil >= 0.85 * uRated) {
        st.targetEnergized = true
      } else if (vCoil <= 0.35 * uRated) {
        st.targetEnergized = false
      }

      if (st.targetEnergized !== prevTarget) {
        if (this.tick - st.lastEnergizedToggleTick <= 6) {
          st.chatterEvents += 1
          if (st.chatterEvents === 3) {
            events.push({
              tick: this.tick,
              severity: 'warn',
              code: 'oscillation_chatter',
              targetId: dev.id,
              message: `${dev.designator} 检测到自身常闭串线圈引发的机械高频抖动蜂鸣。`,
            })
          }
        }
        st.lastEnergizedToggleTick = this.tick
      }

      const travelS = Math.max(0.015, (dev.armatureTravelMs ?? 18) / 1000)
      const deltaPos = dtSeconds / travelS
      if (st.targetEnergized) {
        st.armaturePos = Math.min(1, st.armaturePos + deltaPos)
      } else {
        st.armaturePos = Math.max(0, st.armaturePos - deltaPos)
      }

      st.energized = st.armaturePos >= 0.85
    }

    // 4. Advance Timer Relay (KT) state machines
    for (const dev of this.devices) {
      if (dev.kind !== 'TIMER_RELAY') continue
      const st = this.timers.get(dev.id)!
      const a1 = this.getNode(dev.id, 'A1')
      const a2 = this.getNode(dev.id, 'A2')
      const vCoil = complexAbs(complexSub(this.getAcVoltageAtNode(a1), this.getAcVoltageAtNode(a2)))
      st.coilVoltageV = vCoil

      const uRated = dev.ratedVoltageV ?? 220
      const effectiveDelay = Math.max(
        0.1,
        this.getEffectiveParam(dev.id, 'delaySeconds', st.delaySeconds),
      )

      const coilBurned = Boolean(this.findFault(dev.id, 'COIL_BURNED'))
      if (coilBurned) {
        st.energized = false
      } else if (vCoil >= 0.85 * uRated) {
        st.energized = true
      } else if (vCoil <= 0.35 * uRated) {
        st.energized = false
      }

      if (st.mode === 'ON_DELAY') {
        if (st.energized) {
          st.elapsedSeconds = Math.min(effectiveDelay, st.elapsedSeconds + dtSeconds)
          st.timedOut = st.elapsedSeconds >= effectiveDelay - 1e-9
        } else {
          st.elapsedSeconds = 0
          st.timedOut = false
        }
      } else {
        // OFF_DELAY
        if (st.energized) {
          st.elapsedSeconds = 0
          st.timedOut = true
        } else if (st.timedOut) {
          st.elapsedSeconds = Math.min(effectiveDelay, st.elapsedSeconds + dtSeconds)
          if (st.elapsedSeconds >= effectiveDelay - 1e-9) {
            st.timedOut = false
          }
        }
      }
    }

    // 5. Advance Thermal Overload Relay (FR) inverse-time thermal state machine
    for (const dev of this.devices) {
      if (dev.kind !== 'THERMAL_RELAY') continue
      const fr = this.thermals.get(dev.id)!
      const heaterPairs: readonly [string, string][] = [
        ['1', '2'],
        ['3', '4'],
        ['5', '6'],
      ]
      const phaseA = [0, 0, 0]
      for (let i = 0; i < 3; i++) {
        const [tA, tB] = heaterPairs[i]!
        const nA = this.getNode(dev.id, tA)
        const nB = this.getNode(dev.id, tB)
        const iAc =
          complexAbs(complexSub(this.getAcVoltageAtNode(nA), this.getAcVoltageAtNode(nB))) *
          THERMAL_HEATER_CONDUCTANCE_S
        const iDc =
          Math.abs(this.getDcVoltageAtNode(nA) - this.getDcVoltageAtNode(nB)) *
          THERMAL_HEATER_CONDUCTANCE_S
        phaseA[i] = Math.hypot(iAc, iDc)
      }
      const maxI = Math.max(phaseA[0]!, phaseA[1]!, phaseA[2]!)
      const minI = Math.min(phaseA[0]!, phaseA[1]!, phaseA[2]!)
      fr.maxPhaseCurrentA = maxI

      const effectiveISet = Math.max(
        0.2,
        this.getEffectiveParam(dev.id, 'ratedCurrentAmps', fr.ratedCurrentAmps),
      )

      // Differential phase-loss acceleration (mimics real bimetal differential mechanism)
      const phaseImbalanceBoost = maxI > 0.8 * effectiveISet && minI < 0.1 * maxI ? 1.5 : 1.0
      const ratio = (maxI * phaseImbalanceBoost) / effectiveISet

      if (ratio > 1.05) {
        // Inverse-time I^2*t accumulation calibrated to trip smoothly at >1.3*I_set
        const heatRate = (ratio * ratio - 1.0) / fr.timeConstantS
        fr.heatRatio = Math.min(2.0, fr.heatRatio + heatRate * dtSeconds)
      } else {
        const coolRate = 0.25 / fr.timeConstantS
        fr.heatRatio = Math.max(0, fr.heatRatio - coolRate * dtSeconds)
      }

      if (!fr.tripped && fr.heatRatio >= 1.0) {
        fr.tripped = true
        events.push({
          tick: this.tick,
          severity: 'warn',
          code: 'thermal_overload_trip',
          targetId: dev.id,
          message: `热过载继电器 ${dev.designator} 反时限过载脱扣（实测 ${maxI.toFixed(1)}A / 整定 ${effectiveISet.toFixed(1)}A）。`,
        })
      } else if (fr.tripped && fr.resetMode === 'A' && fr.heatRatio < 0.25) {
        fr.tripped = false
      }
    }

    // 6. Advance VFD (UF) frequency ramp & P79/P4/P5/P6/P7/P8 response
    for (const dev of this.devices) {
      if (dev.kind !== 'VFD') continue
      const vfd = this.vfds.get(dev.id)!
      const rV = this.getAcVoltageAtNode(this.getNode(dev.id, 'R'))
      const sV = this.getAcVoltageAtNode(this.getNode(dev.id, 'S'))
      const tV = this.getAcVoltageAtNode(this.getNode(dev.id, 'T'))
      const vRS = complexAbs(complexSub(rV, sV))
      const vST = complexAbs(complexSub(sV, tV))
      const vTR = complexAbs(complexSub(tV, rV))
      vfd.powered = vRS > 300 && vST > 300 && vTR > 300

      const p1 = this.getEffectiveParam(dev.id, 'P1', vfd.params.P1)
      const p2 = this.getEffectiveParam(dev.id, 'P2', vfd.params.P2)
      const p4 = this.getEffectiveParam(dev.id, 'P4', vfd.params.P4)
      const p5 = this.getEffectiveParam(dev.id, 'P5', vfd.params.P5)
      const p6 = this.getEffectiveParam(dev.id, 'P6', vfd.params.P6)
      const p7 = Math.max(0.1, this.getEffectiveParam(dev.id, 'P7', vfd.params.P7))
      const p8 = Math.max(0.1, this.getEffectiveParam(dev.id, 'P8', vfd.params.P8))
      const p79 = this.getEffectiveParam(dev.id, 'P79', vfd.params.P79)

      let cmdRun = false
      let cmdDir: -1 | 0 | 1 = 0
      let rawTargetHz = 0

      if (vfd.powered) {
        if (p79 === 1) {
          // PU panel mode strictly ignores external STF/STR/RH/RM/RL terminals!
          if (vfd.puRun) {
            cmdRun = true
            cmdDir = vfd.puReverse ? -1 : 1
            rawTargetHz = vfd.puFreqHz
          }
        } else {
          // EXT (2) or combined (0, 3)
          const extActive = vfd.extStf !== vfd.extStr
          if (extActive) {
            cmdRun = true
            cmdDir = vfd.extStf ? 1 : -1
            rawTargetHz = this.resolveVfdMultiSpeedHz(vfd, p4, p5, p6)
          } else if (p79 !== 2 && vfd.puRun) {
            cmdRun = true
            cmdDir = vfd.puReverse ? -1 : 1
            rawTargetHz = vfd.puFreqHz
          }
        }
      }

      vfd.targetFreqHz = cmdRun ? Math.max(p2, Math.min(p1, rawTargetHz)) : 0

      const baseFreqHz = 50
      const accelRateHzS = baseFreqHz / p7
      const decelRateHzS = baseFreqHz / p8

      if (!vfd.powered) {
        vfd.outputFreqHz = 0
        vfd.direction = 0
      } else if (cmdRun && vfd.direction !== 0 && cmdDir !== vfd.direction && vfd.outputFreqHz > 0) {
        // Decelerate to 0Hz before reversing direction
        vfd.outputFreqHz = Math.max(0, vfd.outputFreqHz - decelRateHzS * dtSeconds)
        if (vfd.outputFreqHz <= 1e-6) {
          vfd.direction = cmdDir
        }
      } else {
        if (cmdRun) {
          vfd.direction = cmdDir
        }
        if (vfd.outputFreqHz < vfd.targetFreqHz) {
          vfd.outputFreqHz = Math.min(vfd.targetFreqHz, vfd.outputFreqHz + accelRateHzS * dtSeconds)
        } else if (vfd.outputFreqHz > vfd.targetFreqHz) {
          vfd.outputFreqHz = Math.max(vfd.targetFreqHz, vfd.outputFreqHz - decelRateHzS * dtSeconds)
        }
        if (!cmdRun && vfd.outputFreqHz <= 1e-6) {
          vfd.direction = 0
        }
      }

      // Propagate active drive frequency to downstream motors
      for (const motorId of this.vfdToMotorIds.get(dev.id) ?? []) {
        const m = this.motors.get(motorId)
        if (m) {
          m.vfdDriven = true
          m.driveFrequencyHz = Math.max(0.5, vfd.outputFreqHz)
        }
      }
    }

    // 7. Advance Three-Phase Induction Motors (symmetrical components + DC braking)
    for (const dev of this.devices) {
      if (dev.kind !== 'MOTOR_3P') continue
      const m = this.motors.get(dev.id)!
      const u1 = this.getNode(dev.id, 'U1')
      const u2 = this.getNode(dev.id, 'U2')
      const v1 = this.getNode(dev.id, 'V1')
      const v2 = this.getNode(dev.id, 'V2')
      const w1 = this.getNode(dev.id, 'W1')
      const w2 = this.getNode(dev.id, 'W2')

      const vU = complexSub(this.getAcVoltageAtNode(u1), this.getAcVoltageAtNode(u2))
      const vV = complexSub(this.getAcVoltageAtNode(v1), this.getAcVoltageAtNode(v2))
      const vW = complexSub(this.getAcVoltageAtNode(w1), this.getAcVoltageAtNode(w2))

      const zW = this.computeMotorStatorImpedance(m)
      const yW = complexInv(zW)
      const iU = complexMul(vU, yW)
      const iV = complexMul(vV, yW)
      const iW = complexMul(vW, yW)

      m.windingVoltagesV = [complexAbs(vU), complexAbs(vV), complexAbs(vW)]
      const iAcMags: [number, number, number] = [complexAbs(iU), complexAbs(iV), complexAbs(iW)]

      // DC dynamic braking current through stator copper windings (3.0 Ohm each)
      const iDcU = (this.getDcVoltageAtNode(u1) - this.getDcVoltageAtNode(u2)) / 3.0
      const iDcV = (this.getDcVoltageAtNode(v1) - this.getDcVoltageAtNode(v2)) / 3.0
      const iDcW = (this.getDcVoltageAtNode(w1) - this.getDcVoltageAtNode(w2)) / 3.0
      const iBrake = Math.hypot(iDcU, iDcV, iDcW)
      m.dcBrakeCurrentA = iBrake

      m.windingCurrentsA = [
        Math.hypot(iAcMags[0], iDcU),
        Math.hypot(iAcMags[1], iDcV),
        Math.hypot(iAcMags[2], iDcW),
      ]

      // Symmetrical components: I1 = (Iu + a*Iv + a^2*Iw)/3, I2 = (Iu + a^2*Iv + a*Iw)/3
      const i1Sum = complexAdd(complexAdd(iU, complexMul(A_OP, iV)), complexMul(A2_OP, iW))
      const i2Sum = complexAdd(complexAdd(iU, complexMul(A2_OP, iV)), complexMul(A_OP, iW))
      const i1Mag = complexAbs(i1Sum) / 3
      const i2Mag = complexAbs(i2Sum) / 3

      // Check single-phase loss condition (energized but |I1| ~= |I2| > 1A)
      const maxAcI = Math.max(iAcMags[0], iAcMags[1], iAcMags[2])
      m.phaseLossDetected = maxAcI > 1.5 && Math.abs(i1Mag - i2Mag) < 0.15 * Math.max(i1Mag, i2Mag)

      // Compute electromagnetic torque from symmetrical sequence rotor currents
      const freqRatio = Math.max(0.08, m.driveFrequencyHz / 50)
      const omegaSync = (2 * Math.PI * m.driveFrequencyHz) / 2
      const r2 = 2.4
      const x2 = 5.0 * freqRatio
      const xm = 95.0 * freqRatio

      const seqTorque = (iSeqMag: number, slipRaw: number): number => {
        if (iSeqMag < 1e-4) return 0
        const s = Math.abs(slipRaw) < 1e-3 ? (slipRaw >= 0 ? 1e-3 : -1e-3) : slipRaw
        const denom = Math.hypot(r2 / s, xm + x2)
        const iRotor = (iSeqMag * xm) / denom
        const rawT = ((3 / Math.max(1, omegaSync)) * iRotor * iRotor * r2) / s
        // Clamp breakdown/regenerative torque to realistic induction motor envelope
        return Math.max(-45, Math.min(45, rawT))
      }

      const slipPos = (omegaSync - m.omegaRadS) / Math.max(1, omegaSync)
      const slipNeg = (omegaSync + m.omegaRadS) / Math.max(1, omegaSync)

      let tElec = seqTorque(i1Mag, slipPos) - seqTorque(i2Mag, slipNeg)

      // In VFD closed V/f control, provide crisp synchronous-slip tracking when drive is active
      if (m.vfdDriven && Math.max(i1Mag, i2Mag) > 0.3) {
        const signedSync = i1Mag >= i2Mag ? omegaSync : -omegaSync
        const vfdSlipTorque = 1.6 * (signedSync - m.omegaRadS)
        tElec = Math.max(-45, Math.min(45, tElec + vfdSlipTorque))
      }

      // DC dynamic braking damping torque (zero at rest, never reverses shaft)
      const tBrake =
        iBrake > 0.2 && Math.abs(m.omegaRadS) > 1e-3
          ? -1.65 * iBrake * iBrake * (m.omegaRadS / (Math.abs(m.omegaRadS) + 6.0))
          : 0

      // Mechanical load + viscous + static Coulomb friction
      const viscousB = 0.015
      const coulombFriction = 0.45
      const totalFrictionAndLoad =
        Math.abs(m.omegaRadS) > 0.05
          ? Math.sign(m.omegaRadS) * (coulombFriction + m.loadTorqueNm * Math.min(1, Math.abs(m.omegaRadS) / 25)) +
            viscousB * m.omegaRadS
          : 0

      let netTorque = tElec + tBrake - totalFrictionAndLoad
      // Static breakaway friction threshold at rest
      if (Math.abs(m.omegaRadS) <= 0.05 && Math.abs(tElec) <= coulombFriction) {
        m.omegaRadS = 0
        netTorque = 0
      } else {
        const nextOmega = m.omegaRadS + (netTorque / m.inertiaKgM2) * dtSeconds
        // Prevent friction/braking overshoot zero-crossing when electrical torque isn't driving it
        if (Math.abs(tElec) < 0.2 && Math.sign(nextOmega) !== Math.sign(m.omegaRadS)) {
          m.omegaRadS = 0
        } else {
          m.omegaRadS = nextOmega
        }
      }

      m.torqueNm = tElec
      m.stalled = m.phaseLossDetected && Math.abs(m.omegaRadS) < 1.0
      if (m.stalled) {
        events.push({
          tick: this.tick,
          severity: 'warn',
          code: 'phase_loss_stall',
          targetId: dev.id,
          message: `电动机 ${dev.designator} 检测到主回路缺相堵转（0 RPM）。`,
        })
      }
    }

    // 8. Update Indicator Lamps (HL) — requires both rated voltage AND non-zero conducted power (open fault never lights)
    for (const dev of this.devices) {
      if (dev.kind !== 'INDICATOR_LAMP') continue
      const lamp = this.lamps.get(dev.id)!
      const openFault = Boolean(this.findFault(dev.id, 'OPEN_CIRCUIT'))
      const x1 = this.getNode(dev.id, 'X1')
      const x2 = this.getNode(dev.id, 'X2')
      const vAc = complexAbs(complexSub(this.getAcVoltageAtNode(x1), this.getAcVoltageAtNode(x2)))
      const vDc = Math.abs(this.getDcVoltageAtNode(x1) - this.getDcVoltageAtNode(x2))
      const vEff = Math.hypot(vAc, vDc)
      const g = openFault ? 0 : 1 / LAMP_RESISTANCE_OHM
      const powerW = vEff * vEff * g
      lamp.voltageV = vEff
      const uRated = dev.ratedVoltageV ?? 220
      const minPowerW = Math.max(0.05, ((0.6 * uRated) ** 2 / LAMP_RESISTANCE_OHM) * 0.5)
      lamp.lit = !openFault && vEff >= 0.6 * uRated && powerW >= minPowerW
    }

    // 9. Update Wire Telemetry (current, ampacity overheat, electrically active high-resistance drop)
    this.wireTelemetry.clear()
    for (const w of this.wires) {
      const n1 = this.getNode(w.fromComponentId, w.fromTerminalId)
      const n2 = this.getNode(w.toComponentId, w.toTerminalId)
      const { conductanceS, looseUnfastened } = this.getWireConductance(w)
      const dVAc = complexAbs(complexSub(this.getAcVoltageAtNode(n1), this.getAcVoltageAtNode(n2)))
      const dVDc = Math.abs(this.getDcVoltageAtNode(n1) - this.getDcVoltageAtNode(n2))
      const dVEff = Math.hypot(dVAc, dVDc)
      const iRms = dVEff * conductanceS
      const overcurrent = isWireOvercurrent(w.crossSectionMm2, iRms)
      this.wireTelemetry.set(w.id, {
        id: w.id,
        currentRmsA: iRms,
        overcurrent,
        looseUnfastened,
      })
      if (conductanceS > 0 && conductanceS < WIRE_CLOSED_CONDUCTANCE_S && dVEff > 15) {
        events.push({
          tick: this.tick,
          severity: 'warn',
          code: looseUnfastened ? 'loose_terminal_unfastened' : 'loose_terminal_voltage_drop',
          targetId: w.id,
          message: looseUnfastened
            ? `导线 ${w.id} 端螺钉未紧固导致高阻虚接压降 (${dVEff.toFixed(1)}V)，请使用绝缘螺丝刀紧固。`
            : `导线 ${w.id} 发生异常压降 (${dVEff.toFixed(1)}V)，请使用万用表分段检测回路。`,
        })
      }
      if (overcurrent) {
        events.push({
          tick: this.tick,
          severity: 'warn',
          code: 'wire_overcurrent_overheat',
          targetId: w.id,
          message: `导线 ${w.id}（${w.crossSectionMm2}mm²）载流超限 (${iRms.toFixed(1)}A)，触发导线过热告警！`,
        })
      }
    }

    const elapsedUs = Math.max(1, Math.round((nowMs() - t0) * 1000))
    const snap = this.buildSnapshot(elapsedUs, shortCircuitDetected, events)
    this.lastSnapshot = snap
    return snap
  }

  private resolveVfdMultiSpeedHz(
    vfd: InternalVfdState,
    p4: number,
    p5: number,
    p6: number,
  ): number {
    // Standard 3-terminal RH/RM/RL 1..7 multi-speed table
    const code = (vfd.extRh ? 4 : 0) | (vfd.extRm ? 2 : 0) | (vfd.extRl ? 1 : 0)
    switch (code) {
      case 0:
        return p4 // default frequency when STF/STR asserted without speed select
      case 1:
        return p6 // RL low speed
      case 2:
        return p5 // RM medium speed
      case 3:
        return (p5 + p6) / 2 // RM + RL speed 4
      case 4:
        return p4 // RH high speed
      case 5:
        return (p4 + p6) / 2 // RH + RL speed 5
      case 6:
        return (p4 + p5) / 2 // RH + RM speed 6
      case 7:
        return Math.min(vfd.params.P1, p4 * 1.1) // RH + RM + RL speed 7
      default:
        return p4
    }
  }

  private buildSnapshot(
    solverTimeUs: number,
    shortCircuitDetected: boolean,
    events: readonly CircuitDiagnosticEvent[],
  ): CircuitStepSnapshot {
    const acNodeVoltages = new Map<string, Complex>()
    const dcNodeVoltages = new Map<string, number>()
    const energizedNodeIds: string[] = []

    for (const [termKey, idx] of this.terminalToNode.entries()) {
      const ac = this.getAcVoltageAtNode(idx)
      const dc = this.getDcVoltageAtNode(idx)
      acNodeVoltages.set(termKey, ac)
      dcNodeVoltages.set(termKey, dc)
      if (Math.hypot(complexAbs(ac), dc) > 12) {
        energizedNodeIds.push(termKey)
      }
    }

    const breakers = new Map<string, BreakerStateSnapshot>()
    for (const [id, b] of this.breakers.entries()) {
      breakers.set(id, {
        id,
        closed: b.closed,
        tripped: b.tripped,
        ratedCurrentAmps: b.ratedCurrentAmps,
        poleCurrentsA: [...b.poleCurrentsA] as [number, number, number],
      })
    }

    const contactors = new Map<string, ContactorStateSnapshot>()
    for (const [id, c] of this.contactors.entries()) {
      contactors.set(id, {
        id,
        coilVoltageV: c.coilVoltageV,
        armaturePos: c.armaturePos,
        energized: c.energized,
        chatterEvents: c.chatterEvents,
      })
    }

    const timers = new Map<string, TimerStateSnapshot>()
    for (const [id, t] of this.timers.entries()) {
      timers.set(id, {
        id,
        coilVoltageV: t.coilVoltageV,
        energized: t.energized,
        mode: t.mode,
        delaySeconds: t.delaySeconds,
        elapsedSeconds: t.elapsedSeconds,
        timedOut: t.timedOut,
        upIndicatorOn: t.timedOut,
      })
    }

    const thermalRelays = new Map<string, ThermalRelayStateSnapshot>()
    for (const [id, fr] of this.thermals.entries()) {
      thermalRelays.set(id, {
        id,
        ratedCurrentAmps: fr.ratedCurrentAmps,
        resetMode: fr.resetMode,
        maxPhaseCurrentA: fr.maxPhaseCurrentA,
        heatRatio: fr.heatRatio,
        tripped: fr.tripped,
      })
    }

    const motors = new Map<string, MotorStateSnapshot>()
    for (const [id, m] of this.motors.entries()) {
      const rpm = (m.omegaRadS * 60) / (2 * Math.PI)
      const direction: -1 | 0 | 1 = rpm > 5 ? 1 : rpm < -5 ? -1 : 0
      motors.set(id, {
        id,
        bridge: m.bridge,
        rpm,
        direction,
        torqueNm: m.torqueNm,
        loadTorqueNm: m.loadTorqueNm,
        windingVoltagesV: [...m.windingVoltagesV] as [number, number, number],
        windingCurrentsA: [...m.windingCurrentsA] as [number, number, number],
        dcBrakeCurrentA: m.dcBrakeCurrentA,
        phaseLossDetected: m.phaseLossDetected,
        stalled: m.stalled,
      })
    }

    const vfds = new Map<string, VfdStateSnapshot>()
    for (const [id, v] of this.vfds.entries()) {
      vfds.set(id, {
        id,
        params: { ...v.params },
        powered: v.powered,
        targetFreqHz: v.targetFreqHz,
        outputFreqHz: v.outputFreqHz,
        direction: v.direction,
        puRun: v.puRun,
        puFreqHz: v.puFreqHz,
      })
    }

    const lamps = new Map<string, LampStateSnapshot>()
    for (const [id, l] of this.lamps.entries()) {
      lamps.set(id, { id, voltageV: l.voltageV, lit: l.lit })
    }

    const measureLineToLine = (va: Complex, vb: Complex): number => {
      // Only report non-zero line voltage when both phase terminals carry real potential (> 30 V)
      // so an open/unwired floating phase reads 0.0 V instead of bleeding against numerical ground.
      if (complexAbs(va) <= 30 || complexAbs(vb) <= 30) return 0
      return complexAbs(complexSub(va, vb))
    }

    const powerMeters = new Map<string, PowerMeter3pStateSnapshot>()
    for (const dev of this.devices) {
      if (dev.kind !== 'POWER_METER_3P') continue
      const vUa = this.getAcVoltageAtNode(this.getNode(dev.id, 'UA'))
      const vUb = this.getAcVoltageAtNode(this.getNode(dev.id, 'UB'))
      const vUc = this.getAcVoltageAtNode(this.getNode(dev.id, 'UC'))
      const vUn = this.getAcVoltageAtNode(this.getNode(dev.id, 'UN'))
      const uabV = measureLineToLine(vUa, vUb)
      const ubcV = measureLineToLine(vUb, vUc)
      const ucaV = measureLineToLine(vUc, vUa)
      const uaV = complexAbs(vUa) > 30 ? complexAbs(complexSub(vUa, vUn)) : 0
      const ubV = complexAbs(vUb) > 30 ? complexAbs(complexSub(vUb, vUn)) : 0
      const ucV = complexAbs(vUc) > 30 ? complexAbs(complexSub(vUc, vUn)) : 0
      powerMeters.set(dev.id, {
        id: dev.id,
        uabV,
        ubcV,
        ucaV,
        uaV,
        ubV,
        ucV,
        powered: Math.max(uabV, ubcV, ucaV, uaV, ubV, ucV) > 40,
      })
    }

    // Real 3-phase cabinet overhead voltmeter readout from actual downstream QF1:T1/T2/T3 (or POWER_METER_3P / PWR)
    const firstMeter = powerMeters.values().next().value
    let mainSupplyVoltages: { uabV: number; ubcV: number; ucaV: number; powered: boolean }
    if (firstMeter) {
      mainSupplyVoltages = {
        uabV: firstMeter.uabV,
        ubcV: firstMeter.ubcV,
        ucaV: firstMeter.ucaV,
        powered: firstMeter.powered,
      }
    } else {
      const mainMcb = this.devices.find((d) => d.kind === 'MCB_3P')
      const mainSrc = this.devices.find((d) => d.kind === 'THREE_PHASE_SOURCE')
      if (mainMcb) {
        const v1 = this.getAcVoltageAtNode(this.getNode(mainMcb.id, 'T1'))
        const v2 = this.getAcVoltageAtNode(this.getNode(mainMcb.id, 'T2'))
        const v3 = this.getAcVoltageAtNode(this.getNode(mainMcb.id, 'T3'))
        const uabV = measureLineToLine(v1, v2)
        const ubcV = measureLineToLine(v2, v3)
        const ucaV = measureLineToLine(v3, v1)
        mainSupplyVoltages = {
          uabV,
          ubcV,
          ucaV,
          powered: Math.max(uabV, ubcV, ucaV) > 40,
        }
      } else if (mainSrc) {
        const v1 = this.getAcVoltageAtNode(this.getNode(mainSrc.id, 'L1'))
        const v2 = this.getAcVoltageAtNode(this.getNode(mainSrc.id, 'L2'))
        const v3 = this.getAcVoltageAtNode(this.getNode(mainSrc.id, 'L3'))
        const uabV = measureLineToLine(v1, v2)
        const ubcV = measureLineToLine(v2, v3)
        const ucaV = measureLineToLine(v3, v1)
        mainSupplyVoltages = {
          uabV,
          ubcV,
          ucaV,
          powered: Math.max(uabV, ubcV, ucaV) > 40,
        }
      } else {
        mainSupplyVoltages = { uabV: 0, ubcV: 0, ucaV: 0, powered: false }
      }
    }

    return {
      tick: this.tick,
      simTimeSeconds: this.simTimeSeconds,
      solverTimeUs,
      benchSupplyOn: this.benchSupplyOn,
      shortCircuitDetected,
      energizedNodeIds,
      acNodeVoltages,
      dcNodeVoltages,
      breakers,
      contactors,
      timers,
      thermalRelays,
      motors,
      vfds,
      lamps,
      powerMeters,
      mainSupplyVoltages,
      wires: new Map(this.wireTelemetry),
      events,
    }
  }

  getLastSnapshot(): CircuitStepSnapshot | null {
    return this.lastSnapshot
  }

  /* ------------------------------------------------------------------------ */
  /* F-304 Virtual Instruments: Multimeter, Clamp Meter, Tachometer, Probe    */
  /* ------------------------------------------------------------------------ */

  measureMultimeter(
    mode: MultimeterMode,
    redProbeTerminalKey: string | null,
    blackProbeTerminalKey: string | null,
  ): MultimeterReading {
    if (mode === 'OFF') {
      return {
        mode,
        numericValue: null,
        unit: '',
        displayText: 'OFF',
        continuityBeep: false,
        fuseBlown: this.multimeterFuseBlown,
      }
    }

    if (this.multimeterFuseBlown && (mode === 'OHM' || mode === 'CONT')) {
      return {
        mode,
        numericValue: null,
        unit: 'Ω',
        displayText: 'ERR: LIVE CIRCUIT',
        continuityBeep: false,
        fuseBlown: true,
        errorCode: 'live_resistance_measure',
      }
    }

    if (!redProbeTerminalKey || !blackProbeTerminalKey) {
      return {
        mode,
        numericValue: null,
        unit: mode === 'VAC' ? 'V~' : mode === 'VDC' ? 'V⎓' : 'Ω',
        displayText: '---.-',
        continuityBeep: false,
        fuseBlown: this.multimeterFuseBlown,
        errorCode: 'probe_disconnected',
      }
    }

    const nRed = this.terminalToNode.get(redProbeTerminalKey)
    const nBlack = this.terminalToNode.get(blackProbeTerminalKey)
    if (nRed === undefined || nBlack === undefined) {
      return {
        mode,
        numericValue: null,
        unit: mode === 'VAC' ? 'V~' : mode === 'VDC' ? 'V⎓' : 'Ω',
        displayText: '---.-',
        continuityBeep: false,
        fuseBlown: this.multimeterFuseBlown,
        errorCode: 'probe_disconnected',
      }
    }

    const vAcDiff = complexAbs(
      complexSub(this.getAcVoltageAtNode(nRed), this.getAcVoltageAtNode(nBlack)),
    )
    const vDcDiff = this.getDcVoltageAtNode(nRed) - this.getDcVoltageAtNode(nBlack)

    if (mode === 'VAC') {
      return {
        mode,
        numericValue: vAcDiff,
        unit: 'V~',
        displayText: `${vAcDiff.toFixed(1)} V~`,
        continuityBeep: false,
        fuseBlown: this.multimeterFuseBlown,
      }
    }

    if (mode === 'VDC') {
      return {
        mode,
        numericValue: vDcDiff,
        unit: 'V⎓',
        displayText: `${vDcDiff.toFixed(1)} V⎓`,
        continuityBeep: false,
        fuseBlown: this.multimeterFuseBlown,
      }
    }

    // OHM / CONT safety interlock: > 30V effective live differential blows meter fuse!
    const vEff = Math.hypot(vAcDiff, vDcDiff)
    if (vEff > LIVE_RESISTANCE_TRIP_VOLTS) {
      this.multimeterFuseBlown = true
      this.liveResistanceViolationCount += 1
      return {
        mode,
        numericValue: null,
        unit: 'Ω',
        displayText: 'ERR: LIVE CIRCUIT',
        continuityBeep: false,
        fuseBlown: true,
        errorCode: 'live_resistance_measure',
      }
    }

    // Exact Thevenin equivalent resistance via 1.0 A DC test injection on de-energized passive graph
    if (nRed === nBlack) {
      return {
        mode,
        numericValue: 0,
        unit: 'Ω',
        displayText: '0.0 Ω',
        continuityBeep: mode === 'CONT',
        fuseBlown: false,
      }
    }

    this.stampPassiveNetwork(false, true)
    this.dcSolver.stampCurrentSource(nRed, nBlack, 1.0)
    const testV = this.dcSolver.solve()
    const vR = nRed >= 0 ? (testV[nRed] ?? 0) : 0
    const vB = nBlack >= 0 ? (testV[nBlack] ?? 0) : 0
    const rEq = Math.max(0, vR - vB)

    if (!Number.isFinite(rEq) || rEq > 2e7) {
      return {
        mode,
        numericValue: Infinity,
        unit: 'Ω',
        displayText: 'OL',
        continuityBeep: false,
        fuseBlown: false,
      }
    }

    const beep = mode === 'CONT' && rEq < 50
    const displayText =
      rEq >= 1000 ? `${(rEq / 1000).toFixed(2)} kΩ` : `${rEq.toFixed(1)} Ω`
    return {
      mode,
      numericValue: rEq,
      unit: 'Ω',
      displayText,
      continuityBeep: beep,
      fuseBlown: false,
    }
  }

  measureClampCurrent(wireId: string): number {
    return this.wireTelemetry.get(wireId)?.currentRmsA ?? 0
  }

  measureTachometerRpm(motorId: string): number {
    const m = this.motors.get(motorId)
    if (!m) return 0
    return (m.omegaRadS * 60) / (2 * Math.PI)
  }

  /**
   * Low-voltage phase test pen (`验电笔`): neon lamp lights up when terminal
   * voltage to earth exceeds 60V AC.
   */
  testVoltageProbeNeonLit(targetTerminalKey: string): boolean {
    const idx = this.terminalToNode.get(targetTerminalKey)
    if (idx === undefined || idx < 0) return false
    return complexAbs(this.getAcVoltageAtNode(idx)) >= 60
  }
}
