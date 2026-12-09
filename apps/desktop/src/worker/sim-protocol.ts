import type {
  CabinetComponentLike,
  CabinetWireEndpointLike,
  ConstructionMode,
  ElectricalRuleResult,
  EncryptedFaultBundle,
  FaultDecorator,
  IoMappingEntry,
  ModbusBrandPreset,
  MotorBridgeMode,
  PlcBrand,
  PlcDriverKind,
  PlcTargetProfile,
  SidecarHandshakeConfig,
  SidecarHmiBindingRule,
  WireInstance,
  WiringMode,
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
  MainSupplyVoltagesSnapshot,
  MotorStateSnapshot,
  MultimeterMode,
  MultimeterReading,
  PowerMeter3pStateSnapshot,
  StandardElectricalLabId,
  ThermalRelayStateSnapshot,
  TimerStateSnapshot,
  TroubleshootingDiagnosisItem,
  TroubleshootingScoreReport,
  VfdParameters,
  VfdStateSnapshot,
  WireTelemetrySnapshot,
} from '@plc-sim/circuit-solver'
import type {
  AutomationRuntimeStatus,
  BenchmarkAutomationSceneId,
  PlcBridgeSessionSnapshot,
  RepairTargetResult,
  SimKernelTroubleshootingRecoveryState,
  SimSpeedMultiplier,
  TroubleshootingAuditSummary,
} from '@plc-sim/sim-worker'

export interface SerializedCircuitSnapshot {
  readonly tick: number
  readonly simTimeSeconds: number
  readonly solverTimeUs: number
  readonly shortCircuitDetected: boolean
  readonly mainPowerEnergized: boolean
  readonly benchSupplyOn?: boolean
  readonly upstreamSupplyLive?: boolean
  readonly constructionMode: ConstructionMode
  readonly energizedNodeIds: readonly string[]
  readonly breakers: Readonly<Record<string, BreakerStateSnapshot>>
  readonly contactors: Readonly<Record<string, ContactorStateSnapshot>>
  readonly timers: Readonly<Record<string, TimerStateSnapshot>>
  readonly thermalRelays: Readonly<Record<string, ThermalRelayStateSnapshot>>
  readonly motors: Readonly<Record<string, MotorStateSnapshot>>
  readonly vfds: Readonly<Record<string, VfdStateSnapshot>>
  readonly lamps: Readonly<Record<string, LampStateSnapshot>>
  readonly powerMeters?: Readonly<Record<string, PowerMeter3pStateSnapshot>>
  readonly mainSupplyVoltages?: MainSupplyVoltagesSnapshot
  readonly wires: Readonly<Record<string, WireTelemetrySnapshot>>
  readonly switchesPressed: Readonly<Record<string, boolean>>
  readonly events: readonly CircuitDiagnosticEvent[]
  readonly devices: readonly CircuitDeviceSpec[]
  readonly wireInstances: readonly WireInstance[]
  readonly audit: TroubleshootingAuditSummary
  readonly automation: AutomationRuntimeStatus | null
  readonly plcBridge: PlcBridgeSessionSnapshot
  readonly upiHeader: {
    readonly tick: number
    readonly solverTimeUs: number
    readonly sidecarRttUs: number
    readonly simSpeedPermille: number
    readonly statusFlags: number
  }
}

export function serializeCircuitState(params: {
  readonly snap: CircuitStepSnapshot | null
  readonly constructionMode: ConstructionMode
  readonly mainPowerEnergized: boolean
  readonly benchSupplyOn?: boolean
  readonly upstreamSupplyLive?: boolean
  readonly devices: readonly CircuitDeviceSpec[]
  readonly wireInstances: readonly WireInstance[]
  readonly switchesPressed: Readonly<Record<string, boolean>>
  readonly audit: TroubleshootingAuditSummary
  readonly automation: AutomationRuntimeStatus | null
  readonly plcBridge: PlcBridgeSessionSnapshot
  readonly upiHeader: SerializedCircuitSnapshot['upiHeader']
}): SerializedCircuitSnapshot {
  const { snap } = params
  return {
    tick: snap?.tick ?? params.upiHeader.tick,
    simTimeSeconds: snap?.simTimeSeconds ?? params.automation?.sceneSnapshot.simTimeSeconds ?? 0,
    solverTimeUs: snap?.solverTimeUs ?? params.upiHeader.solverTimeUs,
    shortCircuitDetected: snap?.shortCircuitDetected ?? false,
    mainPowerEnergized: params.mainPowerEnergized,
    benchSupplyOn: params.benchSupplyOn ?? snap?.benchSupplyOn ?? true,
    upstreamSupplyLive: params.upstreamSupplyLive ?? false,
    constructionMode: params.constructionMode,
    energizedNodeIds: snap?.energizedNodeIds ?? [],
    breakers: snap ? Object.fromEntries(snap.breakers.entries()) : {},
    contactors: snap ? Object.fromEntries(snap.contactors.entries()) : {},
    timers: snap ? Object.fromEntries(snap.timers.entries()) : {},
    thermalRelays: snap ? Object.fromEntries(snap.thermalRelays.entries()) : {},
    motors: snap ? Object.fromEntries(snap.motors.entries()) : {},
    vfds: snap ? Object.fromEntries(snap.vfds.entries()) : {},
    lamps: snap ? Object.fromEntries(snap.lamps.entries()) : {},
    powerMeters: snap?.powerMeters ? Object.fromEntries(snap.powerMeters.entries()) : {},
    mainSupplyVoltages: snap?.mainSupplyVoltages ?? {
      uabV: 0,
      ubcV: 0,
      ucaV: 0,
      powered: false,
    },
    wires: snap ? Object.fromEntries(snap.wires.entries()) : {},
    switchesPressed: params.switchesPressed,
    events: snap?.events ?? [],
    devices: params.devices,
    wireInstances: params.wireInstances,
    audit: params.audit,
    automation: params.automation,
    plcBridge: params.plcBridge,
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
  | {
      readonly method: 'loadCircuit'
      readonly init: CircuitEngineInit
      readonly encryptedExamLocked?: boolean
    }
  | { readonly method: 'setConstructionMode'; readonly mode: ConstructionMode }
  | { readonly method: 'addWire'; readonly wire: WireInstance }
  | {
      readonly method: 'removeWire'
      readonly wireId: string
      readonly activeTool: WorkbenchElectricalTool
    }
  | {
      readonly method: 'updateWire'
      readonly wireId: string
      readonly patch: Partial<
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
      >
    }
  | {
      readonly method: 'syncEditableTopology'
      readonly devices: readonly CircuitDeviceSpec[]
      readonly wires: readonly WireInstance[]
    }
  | {
      readonly method: 'tightenTerminal'
      readonly componentId: string
      readonly terminalId: string
      readonly activeTool: WorkbenchElectricalTool
    }
  | { readonly method: 'addComponent'; readonly spec: CircuitDeviceSpec }
  | { readonly method: 'removeComponent'; readonly componentId: string }
  | { readonly method: 'setBenchSupplyOn'; readonly on: boolean }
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
  | {
      readonly method: 'loadAutomationScene'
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
    }
  | { readonly method: 'unloadAutomationScene' }
  | {
      readonly method: 'syncCabinetWiringTopology'
      readonly wires: readonly CabinetWireEndpointLike[]
      readonly components: readonly CabinetComponentLike[]
    }
  | {
      readonly method: 'reconfigureExternalPlcSession'
      readonly hmiBindings?: readonly SidecarHmiBindingRule[]
    }
  | { readonly method: 'setAutomationWiringMode'; readonly wiringMode: WiringMode }
  | {
      readonly method: 'setAutomationBrandProfile'
      readonly brand: PlcBrand
      readonly targetProfile: PlcTargetProfile
      readonly regenerateTemplate?: boolean
      readonly mitsubishiPhysicalInputArea?: 'M' | 'X_EXT'
      readonly modbusPreset?: ModbusBrandPreset
      readonly modbusZeroBased?: boolean
    }
  | {
      readonly method: 'setAutomationIoMappings'
      readonly entries: readonly IoMappingEntry[]
      readonly forceSystemDerived?: boolean
    }
  | { readonly method: 'setBuiltinPlcRunning'; readonly running: boolean }
  | { readonly method: 'resetAutomationScene' }
  | { readonly method: 'loadCustomStSource'; readonly source: string }
  | { readonly method: 'compileLadderSource'; readonly source: string }
  | {
      readonly method: 'downloadLadderProgram'
      readonly source: string
      readonly autoRun?: boolean
    }
  | { readonly method: 'restoreAutomationDemoProgram'; readonly autoRun?: boolean }
  | {
      readonly method: 'runLadderSelfCheck'
      readonly sceneId: BenchmarkAutomationSceneId
      readonly source: string
      readonly brand?: PlcBrand
      readonly targetProfile?: PlcTargetProfile
      readonly wiringMode?: WiringMode
      readonly ioMappings?: readonly IoMappingEntry[]
      readonly cabinetWires?: readonly CabinetWireEndpointLike[]
      readonly cabinetComponents?: readonly CabinetComponentLike[]
    }
  | {
      readonly method: 'setAutomationOperatorControl'
      readonly controlId: string
      readonly value: number | boolean
    }
  | {
      readonly method: 'setPortForceDigital'
      readonly portId: string
      readonly enabled: boolean
      readonly value: boolean
    }
  | {
      readonly method: 'setPortForceAnalog'
      readonly portId: string
      readonly enabled: boolean
      readonly rawValue: number
    }
  | { readonly method: 'setHmiRegister'; readonly regIndex: number; readonly value: number }
  | { readonly method: 'setSimSpeed'; readonly speed: SimSpeedMultiplier }
  | {
      readonly method: 'connectExternalPlcMock'
      readonly driver: PlcDriverKind
      readonly cpuRunning: boolean
      readonly mockPreset?: 'echo' | 'vfd_drive' | 'multi_speed'
      readonly regenerateTemplate?: boolean
    }
  | { readonly method: 'setMockPlcCpuRunning'; readonly running: boolean }
  | { readonly method: 'simulateMockPlcCrash' }
  | {
      readonly method: 'connectExternalPlcSidecar'
      readonly port: number
      readonly sessionTokenHex: string
      readonly config: Omit<SidecarHandshakeConfig, 'sessionEpoch'>
      readonly regenerateTemplate?: boolean
    }
  | { readonly method: 'disconnectExternalPlc'; readonly switchToBuiltin?: boolean }
  | {
      readonly method: 'disconnectExternalPlcKeepConfig'
      readonly code?: 'ok' | 'connection_cancelled'
      readonly detail?: string
    }
  | { readonly method: 'reportExternalTransportDrop'; readonly reason: string }
  | {
      readonly method: 'enterExternalDisconnectedFrozen'
      readonly driver: PlcDriverKind
      readonly reason?: string
    }
  | {
      readonly method: 'restoreTroubleshootingRecoveryState'
      readonly state: SimKernelTroubleshootingRecoveryState
    }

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
      /**
       * Private kernel recovery checkpoint consumed exclusively inside `SimWorkerClient`
       * and never forwarded to renderer stores/UI (keeps hidden fault targets private).
       */
      readonly recoveryCheckpoint?: SimKernelTroubleshootingRecoveryState | null
    }

export type SimRuleResult<T> = ElectricalRuleResult<T>
export type {
  MultimeterReading,
  RepairTargetResult,
  TroubleshootingAuditSummary,
  TroubleshootingScoreReport,
}
