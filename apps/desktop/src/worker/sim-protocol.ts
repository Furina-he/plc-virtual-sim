import type {
  ConstructionMode,
  ElectricalRuleResult,
  EncryptedFaultBundle,
  FaultDecorator,
  MotorBridgeMode,
  WireInstance,
  WorkbenchElectricalTool,
} from '@plc-sim/core'
import type {
  BreakerStateSnapshot,
  CircuitDeviceSpec,
  CircuitDiagnosticEvent,
  CircuitEngineInit,
  CircuitStepSnapshot,
  ContactorStateSnapshot,
  LampStateSnapshot,
  MotorStateSnapshot,
  MultimeterMode,
  MultimeterReading,
  StandardElectricalLabId,
  ThermalRelayStateSnapshot,
  TimerStateSnapshot,
  TroubleshootingDiagnosisItem,
  TroubleshootingScoreReport,
  VfdParameters,
  VfdStateSnapshot,
  WireTelemetrySnapshot,
} from '@plc-sim/circuit-solver'
import type { RepairTargetResult, TroubleshootingAuditSummary } from '@plc-sim/sim-worker'

export interface SerializedCircuitSnapshot {
  readonly tick: number
  readonly simTimeSeconds: number
  readonly solverTimeUs: number
  readonly shortCircuitDetected: boolean
  readonly mainPowerEnergized: boolean
  readonly constructionMode: ConstructionMode
  readonly energizedNodeIds: readonly string[]
  readonly breakers: Readonly<Record<string, BreakerStateSnapshot>>
  readonly contactors: Readonly<Record<string, ContactorStateSnapshot>>
  readonly timers: Readonly<Record<string, TimerStateSnapshot>>
  readonly thermalRelays: Readonly<Record<string, ThermalRelayStateSnapshot>>
  readonly motors: Readonly<Record<string, MotorStateSnapshot>>
  readonly vfds: Readonly<Record<string, VfdStateSnapshot>>
  readonly lamps: Readonly<Record<string, LampStateSnapshot>>
  readonly wires: Readonly<Record<string, WireTelemetrySnapshot>>
  readonly switchesPressed: Readonly<Record<string, boolean>>
  readonly events: readonly CircuitDiagnosticEvent[]
  readonly devices: readonly CircuitDeviceSpec[]
  readonly wireInstances: readonly WireInstance[]
  readonly audit: TroubleshootingAuditSummary
  readonly upiHeader: {
    readonly tick: number
    readonly solverTimeUs: number
    readonly simSpeedPermille: number
    readonly statusFlags: number
  }
}

export function serializeCircuitState(params: {
  readonly snap: CircuitStepSnapshot | null
  readonly constructionMode: ConstructionMode
  readonly mainPowerEnergized: boolean
  readonly devices: readonly CircuitDeviceSpec[]
  readonly wireInstances: readonly WireInstance[]
  readonly switchesPressed: Readonly<Record<string, boolean>>
  readonly audit: TroubleshootingAuditSummary
  readonly upiHeader: SerializedCircuitSnapshot['upiHeader']
}): SerializedCircuitSnapshot {
  const { snap } = params
  return {
    tick: snap?.tick ?? params.upiHeader.tick,
    simTimeSeconds: snap?.simTimeSeconds ?? 0,
    solverTimeUs: snap?.solverTimeUs ?? params.upiHeader.solverTimeUs,
    shortCircuitDetected: snap?.shortCircuitDetected ?? false,
    mainPowerEnergized: params.mainPowerEnergized,
    constructionMode: params.constructionMode,
    energizedNodeIds: snap?.energizedNodeIds ?? [],
    breakers: snap ? Object.fromEntries(snap.breakers.entries()) : {},
    contactors: snap ? Object.fromEntries(snap.contactors.entries()) : {},
    timers: snap ? Object.fromEntries(snap.timers.entries()) : {},
    thermalRelays: snap ? Object.fromEntries(snap.thermalRelays.entries()) : {},
    motors: snap ? Object.fromEntries(snap.motors.entries()) : {},
    vfds: snap ? Object.fromEntries(snap.vfds.entries()) : {},
    lamps: snap ? Object.fromEntries(snap.lamps.entries()) : {},
    wires: snap ? Object.fromEntries(snap.wires.entries()) : {},
    switchesPressed: params.switchesPressed,
    events: snap?.events ?? [],
    devices: params.devices,
    wireInstances: params.wireInstances,
    audit: params.audit,
    upiHeader: params.upiHeader,
  }
}

export type SimRpcPayload =
  | { readonly method: 'init'; readonly sab?: SharedArrayBuffer }
  | {
      readonly method: 'loadLab'
      readonly labId: StandardElectricalLabId
      readonly constructionMode: ConstructionMode
    }
  | { readonly method: 'loadCircuit'; readonly init: CircuitEngineInit }
  | { readonly method: 'setConstructionMode'; readonly mode: ConstructionMode }
  | { readonly method: 'addWire'; readonly wire: WireInstance }
  | {
      readonly method: 'removeWire'
      readonly wireId: string
      readonly activeTool: WorkbenchElectricalTool
    }
  | {
      readonly method: 'tightenTerminal'
      readonly componentId: string
      readonly terminalId: string
      readonly activeTool: WorkbenchElectricalTool
    }
  | { readonly method: 'addComponent'; readonly spec: CircuitDeviceSpec }
  | { readonly method: 'removeComponent'; readonly componentId: string }
  | { readonly method: 'setBreakerClosed'; readonly breakerId: string; readonly closed: boolean }
  | { readonly method: 'setSwitchPressed'; readonly switchId: string; readonly pressed: boolean }
  | {
      readonly method: 'setMotorBridge'
      readonly motorId: string
      readonly bridge: MotorBridgeMode
    }
  | {
      readonly method: 'setMotorLoadTorque'
      readonly motorId: string
      readonly torqueNm: number
    }
  | {
      readonly method: 'setTimerConfig'
      readonly timerId: string
      readonly patch: Partial<{ mode: 'ON_DELAY' | 'OFF_DELAY'; delaySeconds: number }>
    }
  | {
      readonly method: 'setThermalRelayConfig'
      readonly relayId: string
      readonly patch: Partial<{
        ratedCurrentAmps: number
        resetMode: 'H' | 'A'
        timeConstantS: number
      }>
    }
  | { readonly method: 'triggerThermalRelayTest'; readonly relayId: string }
  | { readonly method: 'resetThermalRelay'; readonly relayId: string }
  | {
      readonly method: 'setVfdParameters'
      readonly vfdId: string
      readonly patch: Partial<VfdParameters>
    }
  | {
      readonly method: 'setVfdExternalInputs'
      readonly vfdId: string
      readonly inputs: Partial<{
        stf: boolean
        str: boolean
        rh: boolean
        rm: boolean
        rl: boolean
      }>
    }
  | {
      readonly method: 'setVfdPuCommand'
      readonly vfdId: string
      readonly cmd: Partial<{ run: boolean; reverse: boolean; freqHz: number }>
    }
  | {
      readonly method: 'measureMultimeter'
      readonly mode: MultimeterMode
      readonly redProbeTerminalKey: string | null
      readonly blackProbeTerminalKey: string | null
    }
  | { readonly method: 'resetMultimeterFuse' }
  | { readonly method: 'measureClampCurrent'; readonly wireId: string }
  | { readonly method: 'measureTachometerRpm'; readonly motorId: string }
  | { readonly method: 'testVoltageProbe'; readonly targetTerminalKey: string }
  | { readonly method: 'injectRandomPracticeFault'; readonly seed?: number }
  | { readonly method: 'injectPracticeFaults'; readonly faults: readonly FaultDecorator[] }
  | {
      readonly method: 'loadEncryptedExamBundle'
      readonly init: Omit<CircuitEngineInit, 'faults'>
      readonly bundle: EncryptedFaultBundle
      readonly passphrase: string
    }
  | { readonly method: 'repairFaultTarget'; readonly targetId: string }
  | {
      readonly method: 'submitTroubleshootingTicket'
      readonly diagnoses: readonly TroubleshootingDiagnosisItem[]
    }
  | { readonly method: 'setPaused'; readonly paused: boolean }

export type SimRpcRequest = SimRpcPayload & { readonly requestId: number }

export type SimWorkerOutbound =
  | {
      readonly type: 'rpc_result'
      readonly requestId: number
      readonly ok: boolean
      readonly data?: unknown
      readonly error?: string
    }
  | {
      readonly type: 'snapshot'
      readonly snapshot: SerializedCircuitSnapshot
    }

export type SimRuleResult<T> = ElectricalRuleResult<T>
export type {
  MultimeterReading,
  RepairTargetResult,
  TroubleshootingAuditSummary,
  TroubleshootingScoreReport,
}
