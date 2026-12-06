import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WireInstance } from '@plc-sim/core'
import type { MultimeterReading } from '@plc-sim/circuit-solver'
import {
  computeWireMeshSignature,
  createAutomationTagsEmitter,
  createCameraTelemetryEmitter,
  createTerminalHoverEmitter,
  createWireMeshSyncGuard,
  type CameraFrameState,
  type ProjectedAutomationTagAnchor,
  type TerminalHoverInfo,
} from '@plc-sim/scene-3d'
import {
  computePopoutPayloadSignature,
  createPopoutSyncController,
  type SchematicPopoutSyncState,
} from './schematics/popout-bridge'
import {
  createSimTelemetryStore,
  startMultimeterPollLoop,
} from './store/sim-telemetry-store'
import type { SerializedCircuitSnapshot } from './worker/sim-protocol'

function makeWire(id: string, overrides: Partial<WireInstance> = {}): WireInstance {
  return {
    id,
    fromComponentId: 'src',
    fromTerminalId: 'L1',
    toComponentId: 'qf1',
    toTerminalId: 'L1',
    color: 'L1_YELLOW',
    crossSectionMm2: 2.5,
    ferrule: 'PIN',
    screwTightened: true,
    waypoints: [],
    ...overrides,
  }
}

function makeClonedSnapshot(
  tick: number,
  wires: readonly WireInstance[],
  overrides: Partial<SerializedCircuitSnapshot> = {},
): SerializedCircuitSnapshot {
  return {
    tick,
    simTimeSeconds: tick * 0.033,
    solverTimeUs: 120 + (tick % 7),
    shortCircuitDetected: false,
    mainPowerEnergized: false,
    constructionMode: 'strict',
    energizedNodeIds: [],
    breakers: {
      qf1: { id: 'qf1', closed: false, tripped: false, ratedCurrentAmps: 16, poleCurrentsA: [0, 0, 0] },
    },
    contactors: {
      km1: { id: 'km1', coilVoltageV: 0, armaturePos: 0, energized: false, chatterEvents: 0 },
    },
    timers: {},
    thermalRelays: {},
    motors: {
      m1: {
        id: 'm1',
        bridge: 'Y',
        rpm: 0,
        direction: 0,
        torqueNm: 0,
        loadTorqueNm: 1.8,
        windingVoltagesV: [0, 0, 0],
        windingCurrentsA: [0, 0, 0],
        dcBrakeCurrentA: 0,
        phaseLossDetected: false,
        stalled: false,
      },
    },
    vfds: {},
    lamps: {},
    wires: {},
    switchesPressed: { sb1: false, sb2: false },
    events: [],
    devices: [],
    // Deliberately clone every wire object on every 30 Hz frame (mirroring Worker postMessage structuredClone)
    wireInstances: wires.map((w) => ({ ...w, waypoints: w.waypoints.map((p) => [...p] as [number, number, number]) })),
    audit: {
      hasActiveAssessment: false,
      totalFaultCount: 0,
      remainingFaultCount: 0,
      allFaultsCleared: false,
      hasEffectiveRepair: false,
      hasPostRepairMeasurement: false,
      liveSafetyViolationCount: 0,
      multimeterFuseBlown: false,
      hasPostEditMeasurement: false,
      examMode: 'none',
      examLocked: false,
      canSubmitTicket: false,
      canInjectPracticeFault: true,
    },
    automation: null,
    plcBridge: {
      driver: 'BUILTIN_IEC',
      state: 'Configured',
      sessionEpoch: 1,
      diagnosticCode: 'ok',
      diagnosticMessage: 'OK',
      requiresAdminForPortRelease: false,
      lastRttUs: 0,
      p95RttUs: 0,
      missedCycles: 0,
      lastExchangeTick: 0,
      syncedCycleCount: 0,
    },
    upiHeader: {
      tick,
      solverTimeUs: 120,
      sidecarRttUs: 0,
      simSpeedPermille: 1000,
      statusFlags: 0,
    },
    ...overrides,
  }
}

describe('Phase R8a-1 — 30 Hz telemetry decoupling, wire guard, popout dedupe & meter throttling', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps topologyWires reference immutable and calls rebuildWireMeshes exactly once across 60 cloned 30 Hz snapshots', () => {
    vi.useFakeTimers()
    let nowMs = 1000
    const store = createSimTelemetryStore({ minIntervalMs: 100, now: () => nowMs })
    const baseWires = [
      makeWire('w1', { labelTube: 'L1-01' }),
      makeWire('w2', { fromComponentId: 'qf1', fromTerminalId: 'T1', toComponentId: 'fu1', toTerminalId: 'L1' }),
    ]

    const rebuildSpy = vi.fn()
    const wireSyncGuard = createWireMeshSyncGuard(rebuildSpy)

    let topologyChangeEvents = 0
    let uiSnapshotCommits = 0
    let prevTopologyRef = store.getState().topologyWires
    let prevUiSnap = store.getState().uiSnapshot

    const unsub = store.subscribe((state) => {
      if (state.topologyWires !== prevTopologyRef) {
        topologyChangeEvents += 1
        prevTopologyRef = state.topologyWires
      }
      if (state.uiSnapshot !== prevUiSnap) {
        uiSnapshotCommits += 1
        prevUiSnap = state.uiSnapshot
      }
    })

    try {
      // Simulate 60 frames at 30 Hz (~2 seconds) with cloned wire arrays on every tick
      for (let frame = 1; frame <= 60; frame++) {
        nowMs += 33
        const snap = makeClonedSnapshot(frame, baseWires)
        store.getState().ingestSnapshot(snap, nowMs)
        wireSyncGuard.sync(store.getState().topologyWires)
        // Also verify direct sync with raw cloned wires skips rebuild when signature matches
        wireSyncGuard.sync(snap.wireInstances)
        vi.advanceTimersByTime(33)
      }

      expect(topologyChangeEvents).toBe(1) // Only the initial hydration changed topologyWires!
      expect(rebuildSpy).toHaveBeenCalledTimes(1) // TubeGeometry built ONCE across 60 frames!
      // Throttled uiSnapshot stayed strictly <= 10 Hz over 2 seconds (<= 21 commits)
      expect(uiSnapshotCommits).toBeLessThanOrEqual(21)
      expect(uiSnapshotCommits).toBeGreaterThanOrEqual(10)

      // Now mutate a wire (tighten / edit tube) -> signature changes -> rebuild runs 2nd time
      const editedWires = [makeWire('w1', { labelTube: 'L1-99' }), baseWires[1]!]
      nowMs += 10
      store.getState().ingestSnapshot(makeClonedSnapshot(61, editedWires), nowMs)
      wireSyncGuard.sync(store.getState().topologyWires)
      expect(topologyChangeEvents).toBe(2)
      expect(rebuildSpy).toHaveBeenCalledTimes(2)
      expect(computeWireMeshSignature(baseWires)).not.toBe(computeWireMeshSignature(editedWires))

      // Discrete edge (QF1 closed) commits uiSnapshot immediately without waiting 100 ms
      const beforeDiscrete = uiSnapshotCommits
      nowMs += 5
      store.getState().ingestSnapshot(
        makeClonedSnapshot(62, editedWires, {
          mainPowerEnergized: true,
          breakers: {
            qf1: { id: 'qf1', closed: true, tripped: false, ratedCurrentAmps: 16, poleCurrentsA: [0, 0, 0] },
          },
        }),
        nowMs,
      )
      expect(uiSnapshotCommits).toBe(beforeDiscrete + 1)
      expect(store.getState().mainPowerEnergized).toBe(true)
    } finally {
      unsub()
      store.getState().reset()
    }
  })

  it('preserves user tubeEditDraft across 30 Hz cloned snapshots and guards onBlur against no-op commits', () => {
    const store = createSimTelemetryStore({ minIntervalMs: 100 })
    const initialWires = [makeWire('w_tube', { labelTube: 'U11' })]
    store.getState().ingestSnapshot(makeClonedSnapshot(1, initialWires), 1000)

    const initialCommittedTube =
      store.getState().topologyWires.find((w) => w.id === 'w_tube')?.labelTube ?? ''
    let draft = initialCommittedTube
    // User starts typing a new tube label while 30 Hz snapshots continue streaming
    draft = 'U11-MOD'

    let draftResetCount = 0
    let lastObservedCommitted = initialCommittedTube
    for (let tick = 2; tick <= 60; tick++) {
      store.getState().ingestSnapshot(makeClonedSnapshot(tick, initialWires), 1000 + tick * 33)
      const committed =
        store.getState().topologyWires.find((w) => w.id === 'w_tube')?.labelTube ?? ''
      if (committed !== lastObservedCommitted) {
        lastObservedCommitted = committed
        draft = committed
        draftResetCount += 1
      }
    }
    expect(draftResetCount).toBe(0)
    expect(draft).toBe('U11-MOD')

    // Static source check: WorkbenchShell separates selectedWireId/committedTube and registers popout actions once
    const shellSrc = readFileSync(resolve(__dirname, 'components/WorkbenchShell.tsx'), 'utf-8')
    expect(shellSrc).not.toContain('const [simSnap, setSimSnap]')
    expect(shellSrc).toContain('selectedWireCommittedTube')
    expect(shellSrc).toContain('popoutHandlersRef')
    expect(shellSrc).toContain('useWorkbenchStore((s) => s.cameraState.mode)')

    const overlaysSrc = readFileSync(
      resolve(__dirname, 'components/workbench/WorkbenchStageOverlays.tsx'),
      'utf-8',
    )
    expect(overlaysSrc).toContain('if (nextLabel !== committedLabel)')
    store.getState().reset()
  })

  it('deduplicates pop-out schematic sync payloads, throttles continuous changes <= 10 Hz, and flushes immediately on request_state', () => {
    vi.useFakeTimers()
    let nowMs = 5000
    const published: SchematicPopoutSyncState[] = []
    const ctrl = createPopoutSyncController({
      minIntervalMs: 100,
      now: () => nowMs,
      publish: (state) => published.push(state),
    })

    const baseWires = [makeWire('w1')]
    const buildPayload = (
      tick: number,
      rpm = 0,
      extra: Partial<SchematicPopoutSyncState> = {},
    ): SchematicPopoutSyncState => ({
      sceneId: 'E-01',
      theme: 'light',
      showCurrentFlow: true,
      activeInteractionMode: 'wire',
      wires: baseWires.map((w) => ({ ...w })),
      simSnap: makeClonedSnapshot(tick, baseWires, {
        motors: {
          m1: {
            id: 'm1',
            bridge: 'Y',
            rpm,
            direction: rpm > 0 ? 1 : 0,
            torqueNm: 0,
            loadTorqueNm: 1.8,
            windingVoltagesV: [0, 0, 0],
            windingCurrentsA: [0, 0, 0],
            dcBrakeCurrentA: 0,
            phaseLossDetected: false,
            stalled: false,
          },
        },
      }),
      highlightedComponentId: null,
      hoveredTerminalKey: null,
      wiringStartKey: null,
      dmmRedKey: null,
      dmmBlackKey: null,
      nextWireHint: null,
      antiSpoilerLocked: false,
      wrongWireIds: [],
      mountedComponentIds: ['src', 'qf1'],
      canUndo: false,
      canRedo: false,
      statusBanner: '已断电安全',
      ...extra,
    })

    // 1. 60 steady-state ticks with changing tick/solverTimeUs -> identical signature -> published ONCE!
    expect(computePopoutPayloadSignature(buildPayload(1))).toBe(
      computePopoutPayloadSignature(buildPayload(60)),
    )
    for (let tick = 1; tick <= 60; tick++) {
      nowMs += 33
      ctrl.sync(buildPayload(tick, 0))
      vi.advanceTimersByTime(33)
    }
    expect(published).toHaveLength(1)

    // 2. Rapidly changing RPM across 1 second (30 frames) -> strictly <= 10 Hz (<= 11 pushes)
    const countBeforeRamp = published.length
    for (let i = 1; i <= 30; i++) {
      nowMs += 33
      ctrl.sync(buildPayload(60 + i, i * 45))
      vi.advanceTimersByTime(33)
    }
    vi.advanceTimersByTime(150)
    const rampPushes = published.length - countBeforeRamp
    expect(rampPushes).toBeLessThanOrEqual(11)
    expect(rampPushes).toBeGreaterThanOrEqual(5)

    // 3. `request_state` (`pushNow`) delivers immediately even with identical signature inside throttle window
    const beforeRequest = published.length
    nowMs += 5
    ctrl.pushNow(buildPayload(90, 30 * 45))
    expect(published.length).toBe(beforeRequest + 1)

    ctrl.dispose()
  })

  it('throttles multimeter polling to <= 10 Hz with inFlight guard, equality dedupe, and instant stop on blown fuse', async () => {
    vi.useFakeTimers()
    let callCount = 0
    let resolveDelayed: ((r: MultimeterReading) => void) | null = null
    const receivedReadings: MultimeterReading[] = []

    const loop = startMultimeterPollLoop({
      mode: 'VAC',
      redProbeKey: 'fu2:2',
      blackProbeKey: 'src:N',
      intervalMs: 100,
      measure: async (mode) => {
        callCount += 1
        if (callCount === 2) {
          // Simulate slow RPC taking 250ms — inFlight guard must block overlapping polls!
          return new Promise<MultimeterReading>((resolve) => {
            resolveDelayed = resolve
          })
        }
        return {
          mode,
          numericValue: 220.0,
          unit: 'V~',
          displayText: '220.0 V~',
          continuityBeep: false,
          fuseBlown: false,
        }
      },
      onReading: (r) => receivedReadings.push(r),
    })

    // Initial immediate call resolves
    await vi.advanceTimersByTimeAsync(1)
    expect(callCount).toBe(1)
    expect(receivedReadings).toHaveLength(1)

    // Advance 350ms while call #2 is still inFlight -> must NOT launch call #3/#4
    await vi.advanceTimersByTimeAsync(350)
    expect(callCount).toBe(2)

    // Resolve call #2 with identical reading -> equality dedupe skips redundant onReading callback
    resolveDelayed!({
      mode: 'VAC',
      numericValue: 220.0,
      unit: 'V~',
      displayText: '220.0 V~',
      continuityBeep: false,
      fuseBlown: false,
    })
    await vi.advanceTimersByTimeAsync(1)
    expect(receivedReadings).toHaveLength(1)

    // Over next 500ms at 100ms interval -> at most 5 more calls (<= 10 Hz)
    await vi.advanceTimersByTimeAsync(500)
    expect(callCount).toBeLessThanOrEqual(7)
    loop.stop()

    // Now test OHM mode fuse blow -> MUST stop polling immediately!
    let ohmCalls = 0
    const ohmLoop = startMultimeterPollLoop({
      mode: 'OHM',
      redProbeKey: 'fu2:2',
      blackProbeKey: 'src:N',
      intervalMs: 100,
      measure: async () => {
        ohmCalls += 1
        return {
          mode: 'OHM',
          numericValue: null,
          unit: 'Ω',
          displayText: 'ERR: LIVE CIRCUIT',
          continuityBeep: false,
          fuseBlown: true,
          errorCode: 'live_resistance_measure',
        }
      },
      onReading: () => {},
    })
    await vi.advanceTimersByTimeAsync(1000)
    expect(ohmCalls).toBe(1)
    ohmLoop.stop()
  })

  it('guards viewport onTerminalHover, onAutomationTagsUpdate, and onCameraChange against redundant emissions', () => {
    // 1. onTerminalHover guard
    const hoverSpy = vi.fn()
    const hoverEmitter = createTerminalHoverEmitter(hoverSpy)
    const infoA: TerminalHoverInfo = {
      componentId: 'km1',
      terminalId: 'A1',
      key: 'km1:A1',
      designator: 'KM1',
      screenX: 412.2,
      screenY: 208.4,
      wireCount: 1,
      hasUnfastenedWire: false,
    }
    expect(hoverEmitter.emit(infoA)).toBe(true)
    // Sub-pixel jitter rounding to same integer coordinate -> blocked!
    expect(hoverEmitter.emit({ ...infoA, screenX: 412.4, screenY: 208.1 })).toBe(false)
    // Rounded pixel changed -> emitted
    expect(hoverEmitter.emit({ ...infoA, screenX: 414.2 })).toBe(true)
    // Unfastened state changed -> emitted
    expect(hoverEmitter.emit({ ...infoA, screenX: 414.2, hasUnfastenedWire: true })).toBe(true)
    // Clearing to null emits once; repeated null blocked
    expect(hoverEmitter.emit(null)).toBe(true)
    expect(hoverEmitter.emit(null)).toBe(false)
    expect(hoverSpy).toHaveBeenCalledTimes(4)

    // 2. onAutomationTagsUpdate guard (consecutive empty [] never emitted; static coords deduped)
    const tagSpy = vi.fn()
    const tagEmitter = createAutomationTagsEmitter(tagSpy)
    for (let i = 0; i < 30; i++) {
      expect(tagEmitter.emit([])).toBe(false)
    }
    expect(tagSpy).toHaveBeenCalledTimes(0)

    const tags1: ProjectedAutomationTagAnchor[] = [
      { key: 'btn_start', screenX: 520.2, screenY: 310.1, visible: true },
    ]
    expect(tagEmitter.emit(tags1)).toBe(true)
    expect(tagEmitter.emit([{ key: 'btn_start', screenX: 520.4, screenY: 310.3, visible: true }])).toBe(
      false,
    )
    expect(tagEmitter.emit([{ key: 'btn_start', screenX: 523.0, screenY: 310.3, visible: true }])).toBe(
      true,
    )
    expect(tagEmitter.emit([])).toBe(true) // Clears once
    expect(tagEmitter.emit([])).toBe(false) // Subsequent empty blocked
    expect(tagSpy).toHaveBeenCalledTimes(3)

    // 3. onCameraChange emitter: discrete mode changes immediate, continuous motion <= 10 Hz
    const camSpy = vi.fn()
    const camEmitter = createCameraTelemetryEmitter(camSpy, 100)
    const baseCam: CameraFrameState = {
      mode: 'focus',
      focusedTargetId: 'cabinet',
      position: [0, 1.4, -0.7],
      lookAt: [0, 1.4, -2.0],
      yaw: 0,
      pitch: 0,
      transitioning: false,
      transitionProgress: 1,
    }
    expect(camEmitter.emit(baseCam, 1000)).toBe(true)
    // 60 Hz continuous pan over 500 ms -> at most 5 emissions
    for (let i = 1; i <= 30; i++) {
      camEmitter.emit({ ...baseCam, position: [i * 0.01, 1.4, -0.7] }, 1000 + i * 16)
    }
    expect(camSpy.mock.calls.length).toBeLessThanOrEqual(6)
    // Discrete mode switch emits immediately even 5 ms after previous emit
    const countBeforeFlip = camSpy.mock.calls.length
    expect(camEmitter.emit({ ...baseCam, mode: 'fps' }, 1505)).toBe(true)
    expect(camSpy.mock.calls.length).toBe(countBeforeFlip + 1)
  })
})
