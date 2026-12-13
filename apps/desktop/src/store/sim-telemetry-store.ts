import { create } from 'zustand'
import {
  terminalKey,
  type MotorBridgeMode,
  type PlcConnectionState,
  type PlcDriverKind,
  type WireInstance,
} from '@plc-sim/core'
import type { MultimeterMode, MultimeterReading } from '@plc-sim/circuit-solver'
import {
  computeWireMeshSignature,
  type TrainingRoomViewportHandle,
  type ViewportDeviceVisualState,
} from '@plc-sim/scene-3d'
import type { TroubleshootingAuditSummary } from '@plc-sim/sim-worker'
import {
  advanceVerificationMilestones,
  createInitialVerificationMilestones,
  type VerificationMilestonesState,
} from '../guidance/verification-milestones'
import type { SerializedCircuitSnapshot } from '../worker/sim-protocol'

export const UI_SNAPSHOT_MIN_INTERVAL_MS = 100

export interface Qf1DiscreteState {
  readonly id: string
  readonly closed: boolean
  readonly tripped: boolean
}

export interface PlcBridgeDiscreteSummary {
  readonly driver: PlcDriverKind
  readonly state: PlcConnectionState
  readonly sessionEpoch: number
  readonly diagnosticCode: string
  readonly diagnosticMessage: string
  readonly speedLocked1x: boolean
}

export interface AutomationGuidanceSummary {
  readonly sceneId: string
  readonly builtinPlcRunning: boolean
  readonly anyMotionOrActive: boolean
  /** Completed full process cycles reported by the automation scene (`>= 1` verifies real loop). */
  readonly completedCycles?: number
  readonly alarmCount: number
  readonly firstAlarmMessage: string | null
}

export interface SimTelemetryStoreState {
  readonly hasTopology: boolean
  readonly topologyWires: readonly WireInstance[]
  readonly topologySignature: string
  readonly mainPowerEnergized: boolean
  readonly benchSupplyOn: boolean
  readonly upstreamSupplyLive: boolean
  readonly shortCircuitDetected: boolean
  readonly anyBreakerTripped: boolean
  readonly qf1State: Qf1DiscreteState | null
  readonly multimeterFuseBlown: boolean
  readonly audit: TroubleshootingAuditSummary | null
  readonly plcBridgeSummary: PlcBridgeDiscreteSummary | null
  readonly hasAutomation: boolean
  readonly builtinPlcRunning: boolean
  readonly builtinPlcProgramSource: 'demo' | 'student'
  readonly automationGuidance: AutomationGuidanceSummary | null
  readonly motorBridges: Readonly<Record<string, MotorBridgeMode>>
  readonly motorBridgeSignature: string
  readonly verificationMilestones: VerificationMilestonesState
  readonly sceneId: string
  readonly entryMode: string
  readonly uiSnapshot: SerializedCircuitSnapshot | null

  ingestSnapshot(snap: SerializedCircuitSnapshot, nowMs?: number): void
  setSceneContext(sceneId: string, entryMode?: string): void
  resetVerificationMilestones(sceneId?: string): void
  reset(sceneId?: string, entryMode?: string): void
  getLatestRawSnapshot(): SerializedCircuitSnapshot | null
}

export function computeWireTopologySignature(wires: readonly WireInstance[]): string {
  return computeWireMeshSignature(wires)
}

/**
 * Direct 30 Hz viewport bridge: pushes kinematics, indicators, wire emissives,
 * and automation stage state straight into Three.js without going through React root state.
 */
export function pushSnapshotToViewport(
  vp: TrainingRoomViewportHandle | null,
  snap: SerializedCircuitSnapshot | null,
  motorBoxOpenIds: ReadonlySet<string>,
): void {
  if (!vp || !snap) return

  const deviceVisuals: Record<string, ViewportDeviceVisualState> = {}
  for (const [id, b] of Object.entries(snap.breakers)) {
    deviceVisuals[id] = { closed: b.closed, tripped: b.tripped, energized: b.closed && !b.tripped }
  }
  for (const [id, km] of Object.entries(snap.contactors)) {
    deviceVisuals[id] = { armaturePos: km.armaturePos, energized: km.energized }
  }
  for (const [id, kt] of Object.entries(snap.timers)) {
    deviceVisuals[id] = { energized: kt.energized, lampLit: kt.upIndicatorOn }
  }
  for (const [id, fr] of Object.entries(snap.thermalRelays)) {
    deviceVisuals[id] = { tripped: fr.tripped, energized: fr.heatRatio > 0.25 }
  }
  for (const [id, m] of Object.entries(snap.motors)) {
    deviceVisuals[id] = {
      motorRpm: m.rpm,
      motorDirection: m.direction,
      terminalBoxOpen: motorBoxOpenIds.has(id),
      tripped: m.phaseLossDetected,
    }
  }
  for (const [id, hl] of Object.entries(snap.lamps)) {
    deviceVisuals[id] = { lampLit: hl.lit, energized: hl.lit }
  }
  for (const [id, vfd] of Object.entries(snap.vfds)) {
    deviceVisuals[id] = { energized: vfd.powered, lampLit: vfd.outputFreqHz > 0.2 }
  }
  for (const [id, pm] of Object.entries(snap.powerMeters ?? {})) {
    deviceVisuals[id] = {
      energized: pm.powered,
      powerMeterVoltages: {
        uabV: pm.uabV,
        ubcV: pm.ubcV,
        ucaV: pm.ucaV,
        powered: pm.powered,
      },
    }
  }
  for (const [id, pressed] of Object.entries(snap.switchesPressed)) {
    deviceVisuals[id] = { ...(deviceVisuals[id] ?? {}), pressed }
  }

  const overcurrentWireIds = Object.values(snap.wires)
    .filter((w) => w.overcurrent)
    .map((w) => w.id)

  const energizedNodeSet = new Set(snap.energizedNodeIds)
  const energizedWireIds = snap.wireInstances
    .filter((w) => {
      const tel = snap.wires[w.id]
      if (tel && Math.abs(tel.currentRmsA) > 0.015) return true
      if (!snap.mainPowerEnergized) return false
      const fromK = terminalKey(w.fromComponentId, w.fromTerminalId)
      const toK = terminalKey(w.toComponentId, w.toTerminalId)
      return energizedNodeSet.has(fromK) && energizedNodeSet.has(toK)
    })
    .map((w) => w.id)

  if (snap.automation) {
    const autoSnap = snap.automation.sceneSnapshot
    const m = autoSnap.metrics
    if (m.motorRpm !== undefined) {
      deviceVisuals.m1 = {
        motorRpm: m.motorRpm,
        motorDirection: m.motorDirection ?? 0,
        terminalBoxOpen: motorBoxOpenIds.has('m1'),
        tripped: autoSnap.safety.activeAlarms.length > 0,
      }
    }
    if (m.vfdOutputFreqHz !== undefined) {
      deviceVisuals.vfd1 = { energized: true, lampLit: m.vfdOutputFreqHz > 0.2 }
    }
    if (autoSnap.sceneId === 'A-09' || autoSnap.sceneId === 'A-10') {
      const estopOn = Boolean(autoSnap.operatorControls?.btn_estop)
      deviceVisuals.sb0 = { pressed: estopOn, energized: estopOn }
    }
    deviceVisuals.hl1 = {
      lampLit:
        Boolean(snap.automation.doPortValues.lamp_run) ||
        Boolean(snap.automation.doPortValues.lamp_running) ||
        snap.automation.builtinPlcRunning,
    }

    vp.applyAutomationSnapshot({
      sceneId: autoSnap.sceneId,
      emitters: autoSnap.emitters,
      tanks: autoSnap.tanks,
      conveyors: autoSnap.conveyors,
      actuators: autoSnap.actuators,
      sensors: autoSnap.sensors,
      safetyAlarmCount: autoSnap.safety.activeAlarms.length,
      vehicles: m.vehicles,
      operatorControls: autoSnap.operatorControls,
      metrics: {
        quizWinnerSeat: m.quizWinnerSeat,
        armXNorm: m.armXNorm,
        armZNorm: m.armZNorm,
        armClamped: m.armClamped,
        armHolding: m.armHolding,
        armExchange: m.armExchange,
        mailSortedCounts: m.mailSortedCounts,
        mailTransfer: m.mailTransfer,
        productFall: m.productFall,
        platingTankIndex: m.platingTankIndex,
        cartStation: m.cartStation,
        packedBoxCount: m.packedBoxCount,
        itemsInCurrentBox: m.itemsInCurrentBox,
        mixColorHex: m.mixColorHex,
        fountainJets: m.fountainJets,
        reactorTempC: m.reactorTempC,
        reactorPressureMpa: m.reactorPressureMpa,
        reactorHeaterPct: m.reactorHeaterPct,
        pipePressureMpa: m.pipePressureMpa,
        activePumpCount: m.activePumpCount,
        grinderChuckActive: m.grinderChuckActive,
        grinderWheelRunning: m.grinderWheelRunning,
        grinderTableNorm: m.grinderTableNorm,
        elevatorFloor: m.elevatorFloor,
        elevatorDoorOpen01: m.elevatorDoorOpen01,
      },
    })
  } else {
    vp.applyAutomationSnapshot(null)
  }

  const firstPowerMeter = Object.values(snap.powerMeters ?? {})[0]
  const mainSupplyVoltages = firstPowerMeter
    ? {
        uabV: firstPowerMeter.uabV,
        ubcV: firstPowerMeter.ubcV,
        ucaV: firstPowerMeter.ucaV,
        powered: firstPowerMeter.powered,
      }
    : snap.mainSupplyVoltages ?? {
        uabV: 0,
        ubcV: 0,
        ucaV: 0,
        powered: false,
      }

  vp.applySimulationSnapshot({
    devices: deviceVisuals,
    overcurrentWireIds,
    energizedWireIds,
    mainSupplyVoltages,
  })
}

export function areMultimeterReadingsEqual(
  a: MultimeterReading | null,
  b: MultimeterReading | null,
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.mode === b.mode &&
    a.numericValue === b.numericValue &&
    a.unit === b.unit &&
    a.displayText === b.displayText &&
    a.continuityBeep === b.continuityBeep &&
    a.fuseBlown === b.fuseBlown &&
    a.errorCode === b.errorCode
  )
}

export interface MultimeterPollLoopOptions {
  readonly mode: MultimeterMode
  readonly redProbeKey: string
  readonly blackProbeKey: string
  readonly measure: (
    mode: MultimeterMode,
    redProbeKey: string,
    blackProbeKey: string,
  ) => Promise<MultimeterReading>
  readonly onReading: (reading: MultimeterReading) => void
  readonly intervalMs?: number
}

/**
 * Rate-limited (`<= 10 Hz` / 100 ms) multimeter poll loop with immediate initial measurement,
 * `inFlight` RPC re-entrancy guard, reading equality deduplication, and instant stop on blown fuse.
 */
export function startMultimeterPollLoop(options: MultimeterPollLoopOptions): { stop(): void } {
  const intervalMs = options.intervalMs ?? 100
  const isResistanceRange = options.mode === 'OHM' || options.mode === 'CONT'

  let stopped = false
  let inFlight = false
  let lastReading: MultimeterReading | null = null
  let timer: ReturnType<typeof setInterval> | null = null

  const stop = (): void => {
    stopped = true
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
  }

  const pollOnce = (): void => {
    if (stopped || inFlight) return
    inFlight = true
    void options
      .measure(options.mode, options.redProbeKey, options.blackProbeKey)
      .then((reading) => {
        inFlight = false
        if (stopped) return
        if (!areMultimeterReadingsEqual(lastReading, reading)) {
          lastReading = reading
          options.onReading(reading)
        }
        if (isResistanceRange && reading.fuseBlown) {
          stop()
        }
      })
      .catch(() => {
        inFlight = false
      })
  }

  pollOnce()
  if (!stopped) {
    timer = setInterval(pollOnce, intervalMs)
  }

  return { stop }
}

function isSameAudit(
  a: TroubleshootingAuditSummary | null,
  b: TroubleshootingAuditSummary,
): boolean {
  if (!a) return false
  return (
    a.hasActiveAssessment === b.hasActiveAssessment &&
    a.totalFaultCount === b.totalFaultCount &&
    a.remainingFaultCount === b.remainingFaultCount &&
    a.allFaultsCleared === b.allFaultsCleared &&
    a.hasEffectiveRepair === b.hasEffectiveRepair &&
    a.hasPostRepairMeasurement === b.hasPostRepairMeasurement &&
    a.liveSafetyViolationCount === b.liveSafetyViolationCount &&
    a.multimeterFuseBlown === b.multimeterFuseBlown &&
    a.hasPostEditMeasurement === b.hasPostEditMeasurement &&
    a.examMode === b.examMode &&
    a.examLocked === b.examLocked &&
    a.canSubmitTicket === b.canSubmitTicket &&
    a.canInjectPracticeFault === b.canInjectPracticeFault
  )
}

function isSameQf1(a: Qf1DiscreteState | null, b: Qf1DiscreteState | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.id === b.id && a.closed === b.closed && a.tripped === b.tripped
}

function isSamePlcBridgeSummary(
  a: PlcBridgeDiscreteSummary | null,
  b: PlcBridgeDiscreteSummary,
): boolean {
  if (!a) return false
  return (
    a.driver === b.driver &&
    a.state === b.state &&
    a.sessionEpoch === b.sessionEpoch &&
    a.diagnosticCode === b.diagnosticCode &&
    a.diagnosticMessage === b.diagnosticMessage &&
    a.speedLocked1x === b.speedLocked1x
  )
}

function isSameAutomationGuidance(
  a: AutomationGuidanceSummary | null,
  b: AutomationGuidanceSummary | null,
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.sceneId === b.sceneId &&
    a.builtinPlcRunning === b.builtinPlcRunning &&
    a.anyMotionOrActive === b.anyMotionOrActive &&
    (a.completedCycles ?? 0) > 0 === (b.completedCycles ?? 0) > 0 &&
    a.alarmCount === b.alarmCount &&
    a.firstAlarmMessage === b.firstAlarmMessage
  )
}

function extractMotorBridges(snap: SerializedCircuitSnapshot): {
  readonly bridges: Readonly<Record<string, MotorBridgeMode>>
  readonly signature: string
} {
  const entries = Object.entries(snap.motors)
  if (entries.length === 0) {
    return { bridges: {}, signature: '' }
  }
  const bridges: Record<string, MotorBridgeMode> = {}
  const parts: string[] = []
  for (const [id, m] of entries) {
    bridges[id] = m.bridge
    parts.push(`${id}:${m.bridge}`)
  }
  return { bridges, signature: parts.join('|') }
}

function computeDiscreteEdgeSignature(
  snap: SerializedCircuitSnapshot,
  topologySignature: string,
  motorBridgeSignature: string,
  milestoneAchievedCount: number,
): string {
  const breakers = Object.values(snap.breakers)
    .map((b) => `${b.id}:${b.closed ? 1 : 0}:${b.tripped ? 1 : 0}`)
    .join(',')
  const contactors = Object.values(snap.contactors)
    .map((c) => `${c.id}:${c.energized ? 1 : 0}`)
    .join(',')
  const timers = Object.values(snap.timers)
    .map((t) => `${t.id}:${t.energized ? 1 : 0}:${t.timedOut ? 1 : 0}:${t.upIndicatorOn ? 1 : 0}:${t.mode}:${t.delaySeconds}`)
    .join(',')
  const thermals = Object.values(snap.thermalRelays)
    .map((fr) => `${fr.id}:${fr.tripped ? 1 : 0}:${fr.ratedCurrentAmps}:${fr.resetMode}`)
    .join(',')
  const lamps = Object.values(snap.lamps)
    .map((l) => `${l.id}:${l.lit ? 1 : 0}`)
    .join(',')
  const switches = Object.entries(snap.switchesPressed)
    .map(([id, p]) => `${id}:${p ? 1 : 0}`)
    .join(',')
  const vfds = Object.values(snap.vfds)
    .map((v) => `${v.id}:${v.powered ? 1 : 0}:${v.params.P1}:${v.params.P4}:${v.params.P5}:${v.params.P6}:${v.params.P7}:${v.params.P8}:${v.params.P79}`)
    .join(',')
  const motorsPhase = Object.values(snap.motors)
    .map((m) => `${m.id}:${m.phaseLossDetected ? 1 : 0}:${m.loadTorqueNm}`)
    .join(',')
  const audit = snap.audit
  const auditSig =
    `${audit.hasActiveAssessment ? 1 : 0}:${audit.totalFaultCount}:${audit.remainingFaultCount}:` +
    `${audit.allFaultsCleared ? 1 : 0}:${audit.hasEffectiveRepair ? 1 : 0}:` +
    `${audit.hasPostRepairMeasurement ? 1 : 0}:${audit.liveSafetyViolationCount}:` +
    `${audit.multimeterFuseBlown ? 1 : 0}:${audit.examMode}:${audit.canSubmitTicket ? 1 : 0}`
  const bridgeSig = `${snap.plcBridge.driver}:${snap.plcBridge.state}:${snap.plcBridge.sessionEpoch}:${snap.plcBridge.diagnosticCode}`
  const auto = snap.automation
  const processState = auto?.hmiBindings.length
    ? JSON.stringify([auto.diPortValues, auto.doPortValues])
    : auto?.sceneSnapshot.metrics.phaseLabel
  const autoSig = auto
    ? `${auto.sceneSnapshot.sceneId}:${auto.builtinPlcRunning ? 1 : 0}:${auto.builtinPlcProgramSource ?? 'demo'}:${auto.sceneSnapshot.safety.activeAlarms.length}:` +
      `${processState}:${auto.sceneSnapshot.metrics.completedCycles}:` +
      `${auto.wiringMode}:${auto.ioMappings.length}:${JSON.stringify(auto.sceneSnapshot.operatorControls)}`
    : ''

  return [
    snap.mainPowerEnergized ? '1' : '0',
    snap.benchSupplyOn === false ? '0' : '1',
    snap.upstreamSupplyLive ? '1' : '0',
    snap.shortCircuitDetected ? '1' : '0',
    snap.constructionMode,
    topologySignature,
    motorBridgeSignature,
    String(milestoneAchievedCount),
    breakers,
    contactors,
    timers,
    thermals,
    lamps,
    switches,
    vfds,
    motorsPhase,
    auditSig,
    bridgeSig,
    autoSig,
  ].join('#')
}

export interface CreateSimTelemetryStoreOptions {
  readonly minIntervalMs?: number
  readonly now?: () => number
}

export function createSimTelemetryStore(options: CreateSimTelemetryStoreOptions = {}) {
  const minIntervalMs = options.minIntervalMs ?? UI_SNAPSHOT_MIN_INTERVAL_MS
  const getNow = options.now ?? (() => Date.now())

  let latestRawSnapshot: SerializedCircuitSnapshot | null = null
  let lastDiscreteEdgeSig = ''
  let lastUiCommitMs = -Infinity
  let pendingUiSnapshot: SerializedCircuitSnapshot | null = null
  let trailingTimer: ReturnType<typeof setTimeout> | null = null

  const clearTrailingTimer = (): void => {
    if (trailingTimer !== null) {
      clearTimeout(trailingTimer)
      trailingTimer = null
    }
  }

  return create<SimTelemetryStoreState>((set, get) => ({
    hasTopology: false,
    topologyWires: [],
    topologySignature: '',
    mainPowerEnergized: false,
    benchSupplyOn: true,
    upstreamSupplyLive: false,
    shortCircuitDetected: false,
    anyBreakerTripped: false,
    qf1State: null,
    multimeterFuseBlown: false,
    audit: null,
    plcBridgeSummary: null,
    hasAutomation: false,
    builtinPlcRunning: false,
    builtinPlcProgramSource: 'demo',
    automationGuidance: null,
    motorBridges: {},
    motorBridgeSignature: '',
    verificationMilestones: createInitialVerificationMilestones('E-01'),
    sceneId: 'E-01',
    entryMode: 'guided',
    uiSnapshot: null,

    getLatestRawSnapshot: () => latestRawSnapshot,

    setSceneContext: (sceneId, entryMode = 'guided') => {
      const prev = get()
      if (prev.sceneId === sceneId && prev.entryMode === entryMode) return
      set({
        sceneId,
        entryMode,
        verificationMilestones: createInitialVerificationMilestones(sceneId),
      })
    },

    resetVerificationMilestones: (sceneId) => {
      const targetScene = sceneId ?? get().sceneId
      set({
        verificationMilestones: createInitialVerificationMilestones(targetScene),
      })
    },

    reset: (sceneId, entryMode) => {
      clearTrailingTimer()
      latestRawSnapshot = null
      lastDiscreteEdgeSig = ''
      lastUiCommitMs = -Infinity
      pendingUiSnapshot = null
      const nextScene = sceneId ?? get().sceneId
      const nextMode = entryMode ?? get().entryMode
      set({
        hasTopology: false,
        topologyWires: [],
        topologySignature: '',
        mainPowerEnergized: false,
        benchSupplyOn: true,
        upstreamSupplyLive: false,
        shortCircuitDetected: false,
        anyBreakerTripped: false,
        qf1State: null,
        multimeterFuseBlown: false,
        audit: null,
        plcBridgeSummary: null,
        hasAutomation: false,
        builtinPlcRunning: false,
        builtinPlcProgramSource: 'demo',
        automationGuidance: null,
        motorBridges: {},
        motorBridgeSignature: '',
        verificationMilestones: createInitialVerificationMilestones(nextScene),
        sceneId: nextScene,
        entryMode: nextMode,
        uiSnapshot: null,
      })
    },

    ingestSnapshot: (snap, nowMsOverride) => {
      const now = nowMsOverride ?? getNow()
      latestRawSnapshot = snap
      const prev = get()

      const nextTopologySig = computeWireTopologySignature(snap.wireInstances)
      const topologyChanged = !prev.hasTopology || nextTopologySig !== prev.topologySignature

      const { bridges: nextMotorBridges, signature: nextMotorBridgeSig } = extractMotorBridges(snap)
      const motorBridgeChanged = prev.hasTopology && nextMotorBridgeSig !== prev.motorBridgeSignature

      const baseMilestones =
        prev.hasTopology && (topologyChanged || motorBridgeChanged)
          ? createInitialVerificationMilestones(prev.sceneId)
          : prev.verificationMilestones
      const nextMilestones = advanceVerificationMilestones(baseMilestones, snap)
      const milestonesChanged = nextMilestones !== prev.verificationMilestones

      const firstBreaker = Object.values(snap.breakers)[0] ?? null
      const nextQf1: Qf1DiscreteState | null = firstBreaker
        ? { id: firstBreaker.id, closed: firstBreaker.closed, tripped: firstBreaker.tripped }
        : null
      const nextAnyTripped = Object.values(snap.breakers).some((b) => b.tripped)

      const nextBridgeSummary: PlcBridgeDiscreteSummary = {
        driver: snap.plcBridge.driver,
        state: snap.plcBridge.state,
        sessionEpoch: snap.plcBridge.sessionEpoch,
        diagnosticCode: snap.plcBridge.diagnosticCode,
        diagnosticMessage: snap.plcBridge.diagnosticMessage,
        speedLocked1x:
          snap.plcBridge.driver !== 'BUILTIN_IEC' &&
          (snap.plcBridge.state === 'BridgeReady' || snap.plcBridge.state === 'PlcRunSynced'),
      }

      const auto = snap.automation
      const autoSnap = auto?.sceneSnapshot ?? null
      const nextAutoGuidance: AutomationGuidanceSummary | null = auto && autoSnap
        ? {
            sceneId: autoSnap.sceneId,
            builtinPlcRunning: auto.builtinPlcRunning,
            anyMotionOrActive:
              autoSnap.conveyors.some((c) => Math.abs(c.speedMps) > 0.01) ||
              autoSnap.emitters.some((e) => Object.values(e.channels).some(Boolean)) ||
              autoSnap.sensors.some((s) => s.triggered) ||
              autoSnap.metrics.completedCycles > 0,
            completedCycles: autoSnap.metrics.completedCycles,
            alarmCount: autoSnap.safety.activeAlarms.length,
            firstAlarmMessage: autoSnap.safety.activeAlarms[0]?.message ?? null,
          }
        : null

      const discreteSig = computeDiscreteEdgeSignature(
        snap,
        nextTopologySig,
        nextMotorBridgeSig,
        nextMilestones.achievedCount,
      )
      const discreteEdge = prev.uiSnapshot === null || discreteSig !== lastDiscreteEdgeSig
      if (discreteEdge) {
        lastDiscreteEdgeSig = discreteSig
      }

      const patch: Partial<SimTelemetryStoreState> = {}
      let hasLowFreqPatch = false

      if (!prev.hasTopology) {
        ;(patch as { hasTopology: boolean }).hasTopology = true
        hasLowFreqPatch = true
      }
      if (topologyChanged) {
        ;(patch as { topologyWires: readonly WireInstance[] }).topologyWires = snap.wireInstances
        ;(patch as { topologySignature: string }).topologySignature = nextTopologySig
        hasLowFreqPatch = true
      }
      if (prev.mainPowerEnergized !== snap.mainPowerEnergized) {
        ;(patch as { mainPowerEnergized: boolean }).mainPowerEnergized = snap.mainPowerEnergized
        hasLowFreqPatch = true
      }
      const nextBenchSupplyOn = snap.benchSupplyOn ?? true
      if (prev.benchSupplyOn !== nextBenchSupplyOn) {
        ;(patch as { benchSupplyOn: boolean }).benchSupplyOn = nextBenchSupplyOn
        hasLowFreqPatch = true
      }
      const nextUpstreamLive = Boolean(snap.upstreamSupplyLive)
      if (prev.upstreamSupplyLive !== nextUpstreamLive) {
        ;(patch as { upstreamSupplyLive: boolean }).upstreamSupplyLive = nextUpstreamLive
        hasLowFreqPatch = true
      }
      if (prev.shortCircuitDetected !== snap.shortCircuitDetected) {
        ;(patch as { shortCircuitDetected: boolean }).shortCircuitDetected = snap.shortCircuitDetected
        hasLowFreqPatch = true
      }
      if (prev.anyBreakerTripped !== nextAnyTripped) {
        ;(patch as { anyBreakerTripped: boolean }).anyBreakerTripped = nextAnyTripped
        hasLowFreqPatch = true
      }
      if (!isSameQf1(prev.qf1State, nextQf1)) {
        ;(patch as { qf1State: Qf1DiscreteState | null }).qf1State = nextQf1
        hasLowFreqPatch = true
      }
      if (prev.multimeterFuseBlown !== snap.audit.multimeterFuseBlown) {
        ;(patch as { multimeterFuseBlown: boolean }).multimeterFuseBlown =
          snap.audit.multimeterFuseBlown
        hasLowFreqPatch = true
      }
      if (!isSameAudit(prev.audit, snap.audit)) {
        ;(patch as { audit: TroubleshootingAuditSummary }).audit = snap.audit
        hasLowFreqPatch = true
      }
      if (!isSamePlcBridgeSummary(prev.plcBridgeSummary, nextBridgeSummary)) {
        ;(patch as { plcBridgeSummary: PlcBridgeDiscreteSummary }).plcBridgeSummary =
          nextBridgeSummary
        hasLowFreqPatch = true
      }
      const nextHasAuto = auto !== null
      if (prev.hasAutomation !== nextHasAuto) {
        ;(patch as { hasAutomation: boolean }).hasAutomation = nextHasAuto
        hasLowFreqPatch = true
      }
      const nextBuiltinRunning = Boolean(auto?.builtinPlcRunning)
      if (prev.builtinPlcRunning !== nextBuiltinRunning) {
        ;(patch as { builtinPlcRunning: boolean }).builtinPlcRunning = nextBuiltinRunning
        hasLowFreqPatch = true
      }
      const nextProgramSource: 'demo' | 'student' = auto?.builtinPlcProgramSource ?? 'demo'
      if (prev.builtinPlcProgramSource !== nextProgramSource) {
        ;(patch as { builtinPlcProgramSource: 'demo' | 'student' }).builtinPlcProgramSource =
          nextProgramSource
        hasLowFreqPatch = true
      }
      if (!isSameAutomationGuidance(prev.automationGuidance, nextAutoGuidance)) {
        ;(patch as { automationGuidance: AutomationGuidanceSummary | null }).automationGuidance =
          nextAutoGuidance
        hasLowFreqPatch = true
      }
      if (prev.motorBridgeSignature !== nextMotorBridgeSig) {
        ;(patch as { motorBridges: Readonly<Record<string, MotorBridgeMode>> }).motorBridges =
          nextMotorBridges
        ;(patch as { motorBridgeSignature: string }).motorBridgeSignature = nextMotorBridgeSig
        hasLowFreqPatch = true
      }
      if (milestonesChanged) {
        ;(patch as { verificationMilestones: VerificationMilestonesState }).verificationMilestones =
          nextMilestones
        hasLowFreqPatch = true
      }

      const elapsed = now - lastUiCommitMs
      if (discreteEdge || elapsed >= minIntervalMs) {
        clearTrailingTimer()
        pendingUiSnapshot = null
        lastUiCommitMs = now
        ;(patch as { uiSnapshot: SerializedCircuitSnapshot }).uiSnapshot = snap
        set(patch)
        return
      }

      // Intermediate continuous frame: update any low-freq slice if needed, queue trailing flush for `uiSnapshot`
      if (hasLowFreqPatch) {
        set(patch)
      }
      pendingUiSnapshot = snap
      if (trailingTimer === null) {
        const waitMs = Math.max(1, minIntervalMs - elapsed)
        trailingTimer = setTimeout(() => {
          trailingTimer = null
          const queued = pendingUiSnapshot
          pendingUiSnapshot = null
          if (!queued) return
          lastUiCommitMs = getNow()
          set({ uiSnapshot: queued })
        }, waitMs)
      }
    },
  }))
}

export const useSimTelemetryStore = createSimTelemetryStore()
