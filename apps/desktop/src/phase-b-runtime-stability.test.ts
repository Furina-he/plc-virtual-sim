import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clampSampledWirePoints,
  DEFAULT_CABINET_DUCT_LAYOUT,
  DEFAULT_WIRE_CLAMP_BOUNDS,
  pointInsideObstacleBox,
  routeBenchWireThroughDucts,
  routeWireThroughDucts,
  type DeviceObstacleBox,
  type Vec3,
} from '@plc-sim/core'
import {
  isTerminalOccludedByRayHits,
  pickBestVisibleTerminalCandidate,
  TERMINAL_HOVER_HYSTERESIS_PX,
  type TerminalCandidate,
} from '@plc-sim/scene-3d'
import {
  BlockedNetworkLogBuffer,
  isOfflineAllowedRequestUrl,
} from '../electron/network-policy'
import { createFixedStepScheduler } from './worker/sim.worker'
import {
  SimWorkerClient,
  type SimWorkerLifecycleEvent,
  type SimWorkerLike,
} from './worker/sim-client'
import type { SimRpcRequest, SimWorkerOutbound } from './worker/sim-protocol'

class FakeControllableWorker implements SimWorkerLike {
  readonly sent: SimRpcRequest[] = []
  terminated = false
  private readonly handlers = new Map<string, Set<(evt: unknown) => void>>()

  constructor(private readonly autoRespond = true) {}

  addEventListener(type: string, listener: (evt: unknown) => void): void {
    let set = this.handlers.get(type)
    if (!set) {
      set = new Set()
      this.handlers.set(type, set)
    }
    set.add(listener)
  }

  removeEventListener(type: string, listener: (evt: unknown) => void): void {
    this.handlers.get(type)?.delete(listener)
  }

  postMessage(message: unknown): void {
    const req = message as SimRpcRequest
    this.sent.push(req)
    if (this.autoRespond && typeof req?.requestId === 'number') {
      queueMicrotask(() => {
        if (this.terminated) return
        const reply: SimWorkerOutbound = {
          type: 'rpc_result',
          requestId: req.requestId,
          ok: true,
          data: req.method === 'setPaused' ? req.paused : undefined,
        }
        this.emit('message', { data: reply })
      })
    }
  }

  emit(type: string, evt: unknown): void {
    for (const h of this.handlers.get(type) ?? []) {
      h(evt)
    }
  }

  crash(message = 'simulated_wasm_trap'): void {
    this.emit('error', { message })
  }

  triggerMessageError(): void {
    this.emit('messageerror', {})
  }

  terminate(): void {
    this.terminated = true
  }
}

describe('Phase R8b-1 — Worker crash recovery, fixed-step scheduler & offline external network guard', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('rejects pending RPCs immediately on Worker crash, recovers with backoff, and replays recorded session context', async () => {
    vi.useFakeTimers()
    const workers: FakeControllableWorker[] = []
    const events: SimWorkerLifecycleEvent[] = []

    const client = new SimWorkerClient({
      workerFactory: () => {
        // First worker holds RPCs pending so we can crash mid-flight; recovered worker responds normally
        const w = new FakeControllableWorker(workers.length > 0)
        workers.push(w)
        return w
      },
      maxRecoveryAttempts: 3,
      baseBackoffMs: 100,
      onLifecycle: (e) => events.push(e),
    })

    expect(workers).toHaveLength(1)
    const pendingLoad = client.loadLab('E-01', 'strict')
    const pendingPause = client.setPaused(true)

    workers[0]!.crash('out_of_memory')
    await expect(pendingLoad).rejects.toThrow(/sim_worker_crashed:worker_error:out_of_memory/)
    await expect(pendingPause).rejects.toThrow(/sim_worker_crashed/)
    expect(workers[0]!.terminated).toBe(true)
    expect(events).toHaveLength(1)
    expect(events[0]!.state).toBe('recovering')
    expect(events[0]!.attempt).toBe(1)

    // Advance past 100 ms backoff -> spawns replacement worker, replays init + loadLab
    await vi.advanceTimersByTimeAsync(120)
    expect(workers).toHaveLength(2)
    expect(workers[1]!.sent.some((r) => r.method === 'init')).toBe(true)
    expect(workers[1]!.sent.some((r) => r.method === 'loadLab' && r.labId === 'E-01')).toBe(true)
    expect(events.some((e) => e.state === 'recovered')).toBe(true)
    expect(client.isCircuitOpen).toBe(false)

    // Post-recovery RPCs succeed normally
    await expect(client.setPaused(false)).resolves.toBe(false)
    client.dispose()
  })

  it('opens circuit breaker after maxRecoveryAttempts consecutive crashes and prevents infinite restart loops', async () => {
    vi.useFakeTimers()
    const workers: FakeControllableWorker[] = []
    const events: SimWorkerLifecycleEvent[] = []

    const client = new SimWorkerClient({
      workerFactory: () => {
        const w = new FakeControllableWorker(false)
        workers.push(w)
        return w
      },
      maxRecoveryAttempts: 3,
      baseBackoffMs: 50,
      onLifecycle: (e) => events.push(e),
    })

    // Crash #1 -> schedules attempt 1 (50ms)
    workers[0]!.crash('boom_1')
    await vi.advanceTimersByTimeAsync(60)
    expect(workers).toHaveLength(2)

    // Crash #2 (messageerror) -> schedules attempt 2 (100ms)
    workers[1]!.triggerMessageError()
    await vi.advanceTimersByTimeAsync(110)
    expect(workers).toHaveLength(3)

    // Crash #3 -> schedules attempt 3 (200ms)
    workers[2]!.crash('boom_3')
    await vi.advanceTimersByTimeAsync(210)
    expect(workers).toHaveLength(4)

    // Crash #4 -> maxRecoveryAttempts (3) exhausted -> circuit opens, NO 5th worker spawned!
    workers[3]!.crash('boom_4')
    await vi.advanceTimersByTimeAsync(5000)
    expect(workers).toHaveLength(4)
    expect(client.isCircuitOpen).toBe(true)
    expect(events[events.length - 1]?.state).toBe('circuit_open')
    await expect(client.setPaused(false)).rejects.toThrow('sim_worker_circuit_open')

    client.dispose()
  })

  it('resets fixed-step accumulator on unpause/reload and caps Windows 15.6 ms catch-up steps without spiral-of-death', () => {
    const sched = createFixedStepScheduler(1000, 10)
    let stepped = 0

    // Simulate Windows 15.6 ms timer cadence (1000 -> 1015.6 -> 1031.2 -> 1046.8)
    sched.advance(1015.6, 1, false, () => {
      stepped += 1
    })
    expect(stepped).toBe(1) // 5.6 ms carried over
    sched.advance(1031.2, 1, false, () => {
      stepped += 1
    })
    expect(stepped).toBe(3) // 15.6 + 5.6 = 21.2 -> 2 steps, 1.2 ms carried over

    // Pause for 10 seconds, then resume via reset -> zero backlog jump spike!
    sched.advance(11031.2, 1, true, () => {
      stepped += 1
    })
    expect(stepped).toBe(3)
    sched.reset(11031.2)
    expect(sched.getAccumulatorMs()).toBe(0)
    const resumeSteps = sched.advance(11041.2, 1, false, () => {
      stepped += 1
    })
    expect(resumeSteps).toBe(1)

    // Sudden 2000 ms frame stall at 5x speed is bounded (never spirals)
    const stallSteps = sched.advance(13041.2, 5, false, () => {
      stepped += 1
    })
    expect(stallSteps).toBeLessThanOrEqual(20)
    expect(sched.getAccumulatorMs()).toBeLessThanOrEqual(20)
  })

  it('enforces strict offline URL allowlist and logs blocked external requests in a bounded ring', () => {
    // Production offline mode (devRendererOrigin = null)
    expect(isOfflineAllowedRequestUrl('app://plc-sim/index.html').allowed).toBe(true)
    expect(isOfflineAllowedRequestUrl('app://plc-sim/assets/cabinet/mcb-3p.glb').allowed).toBe(true)
    expect(isOfflineAllowedRequestUrl('ws://127.0.0.1:45123/upi').allowed).toBe(true)
    expect(isOfflineAllowedRequestUrl('http://127.0.0.1:45123/health').allowed).toBe(true)
    expect(isOfflineAllowedRequestUrl('data:image/png;base64,AA==').allowed).toBe(true)
    expect(isOfflineAllowedRequestUrl('blob:app://plc-sim/1234-5678').allowed).toBe(true)
    expect(isOfflineAllowedRequestUrl('devtools://devtools/bundled/inspector.html').allowed).toBe(true)

    // Dev localhost denied in production, allowed only when matching devRendererOrigin
    expect(isOfflineAllowedRequestUrl('http://localhost:5173/src/main.tsx').allowed).toBe(false)
    expect(
      isOfflineAllowedRequestUrl('http://localhost:5173/src/main.tsx', {
        devRendererOrigin: 'http://localhost:5173',
      }).allowed,
    ).toBe(true)
    expect(
      isOfflineAllowedRequestUrl('ws://localhost:5173/', {
        devRendererOrigin: 'http://localhost:5173',
      }).allowed,
    ).toBe(true)

    // External internet / LAN / foreign hosts / invalid URLs are 100% blocked
    const blockedUrls = [
      'https://fonts.googleapis.com/css2?family=Inter',
      'https://cdn.jsdelivr.net/npm/three',
      'http://example.com/telemetry',
      'wss://telemetry.example.com/ws',
      'ws://192.168.1.10:102',
      'app://evil-host/index.html',
      'file:///C:/Windows/win.ini',
      'not-a-valid-url',
    ]
    const log = new BlockedNetworkLogBuffer(5)
    for (const url of blockedUrls) {
      const decision = isOfflineAllowedRequestUrl(url)
      expect(decision.allowed, url).toBe(false)
      log.record(url, 'xhr', decision.reason)
    }
    expect(log.getCount()).toBe(blockedUrls.length)
    expect(log.getEntries()).toHaveLength(5) // bounded ring
  })
})

describe('Phase R8b-2 — 3D wire obstacle avoidance, post-clamp, occluded terminal picking & 4 px hysteresis', () => {
  it('routes cabinet & bench wires around thick mounted device boxes and clamps spline overshoot', () => {
    const thickVfdObstacle: DeviceObstacleBox = {
      componentId: 'vfd1',
      minX: -0.08,
      maxX: 0.08,
      minY: 1.25,
      maxY: 1.55,
      minZ: -2.04,
      maxZ: -1.89,
    }

    // Wire crossing horizontally across the middle duct where the VFD sits
    const waypoints = routeWireThroughDucts(
      [-0.25, 1.44, -2.01],
      [0.25, 1.44, -2.01],
      DEFAULT_CABINET_DUCT_LAYOUT,
      { obstacles: [thickVfdObstacle] },
    )
    expect(waypoints.length).toBeGreaterThanOrEqual(4)
    for (let i = 1; i < waypoints.length - 1; i++) {
      expect(
        pointInsideObstacleBox(waypoints[i]!, thickVfdObstacle, DEFAULT_WIRE_CLAMP_BOUNDS.obstacleMarginM - 1e-4),
        `waypoint[${i}]=${JSON.stringify(waypoints[i])}`,
      ).toBe(false)
      expect(waypoints[i]![2]).toBeGreaterThanOrEqual(DEFAULT_WIRE_CLAMP_BOUNDS.backplaneMinZ)
    }

    // Bench route stays above ESD bench surface and avoids obstacle boxes
    const benchPts = routeBenchWireThroughDucts([-0.1, 1.22, -2.01], [0.2, 0.94, -1.78], 1, {
      obstacles: [thickVfdObstacle],
    })
    for (let i = 1; i < benchPts.length - 1; i++) {
      expect(benchPts[i]![1]).toBeGreaterThanOrEqual(DEFAULT_WIRE_CLAMP_BOUNDS.benchSurfaceMinY)
      expect(benchPts[i]![2]).toBeGreaterThanOrEqual(DEFAULT_WIRE_CLAMP_BOUNDS.backplaneMinZ)
    }

    // Post-sample hard clamp corrects Catmull-Rom overshoot behind backplane, below bench, and inside VFD
    const rawOvershoot: Vec3[] = [
      [-0.25, 1.44, -2.01], // start terminal (preserved)
      [0.0, 1.4, -1.95], // inside thick VFD box -> must push forward >= maxZ + margin
      [0.1, 1.3, -2.08], // behind steel backplane -> must clamp >= backplaneMinZ
      [0.15, 0.78, -1.85], // beneath ESD bench -> must clamp >= benchSurfaceMinY
      [0.25, 1.44, -2.01], // end terminal (preserved)
    ]
    const clamped = clampSampledWirePoints(rawOvershoot, [thickVfdObstacle])
    expect(clamped[0]).toEqual(rawOvershoot[0])
    expect(clamped[4]).toEqual(rawOvershoot[4])
    expect(clamped[1]![2]).toBeGreaterThanOrEqual(
      thickVfdObstacle.maxZ + DEFAULT_WIRE_CLAMP_BOUNDS.obstacleMarginM - 1e-6,
    )
    expect(clamped[2]![2]).toBeGreaterThanOrEqual(DEFAULT_WIRE_CLAMP_BOUNDS.backplaneMinZ)
    expect(clamped[3]![1]).toBeGreaterThanOrEqual(DEFAULT_WIRE_CLAMP_BOUNDS.benchSurfaceMinY)
  })

  it('rejects terminals occluded by foreground or rear housings while tolerating own recessed bezel, and enforces 4 px hover hysteresis', () => {
    // 1. Occlusion predicate: another device strictly in front -> occluded
    expect(
      isTerminalOccludedByRayHits('m1', 0.65, [{ distance: 0.42, componentId: 'km1' }]),
    ).toBe(true)
    // Own recessed screw bezel (14 mm < 28 mm tolerance) -> NOT occluded
    expect(
      isTerminalOccludedByRayHits('km1', 0.50, [{ distance: 0.486, componentId: 'km1' }]),
    ).toBe(false)
    // Back face of own thick housing (70 mm > 28 mm tolerance) -> OCCLUDED
    expect(
      isTerminalOccludedByRayHits('vfd1', 0.60, [{ distance: 0.53, componentId: 'vfd1' }]),
    ).toBe(true)

    // 2. Occluded closer-in-screen-space terminal is rejected in favor of visible front terminal
    const rearTerm: TerminalCandidate = {
      componentId: 'm1',
      terminalId: 'W2',
      key: 'm1:W2',
      screenX: 500,
      screenY: 360,
      screenDistPx: 2,
      cameraDistM: 0.72,
    }
    const frontTerm: TerminalCandidate = {
      componentId: 'km1',
      terminalId: '2',
      key: 'km1:2',
      screenX: 506,
      screenY: 362,
      screenDistPx: 6.3,
      cameraDistM: 0.48,
    }
    const pickedVisible = pickBestVisibleTerminalCandidate(
      [rearTerm, frontTerm],
      (c) => c.key === 'm1:W2',
    )
    expect(pickedVisible?.key).toBe('km1:2')

    // 3. 4 px hover hysteresis prevents flicker on adjacent terminal boundary
    expect(TERMINAL_HOVER_HYSTERESIS_PX).toBe(4)
    const termA: TerminalCandidate = {
      componentId: 'km1',
      terminalId: '1',
      key: 'km1:1',
      screenX: 400,
      screenY: 300,
      screenDistPx: 10.0,
      cameraDistM: 0.5,
    }
    const termBNearBoundary: TerminalCandidate = {
      componentId: 'km1',
      terminalId: '3',
      key: 'km1:3',
      screenX: 418,
      screenY: 300,
      screenDistPx: 7.0, // Only 3 px closer (< 4 px hysteresis) -> keep km1:1
      cameraDistM: 0.5,
    }
    const stayOnPrev = pickBestVisibleTerminalCandidate(
      [termA, termBNearBoundary],
      () => false,
      { previousHoveredKey: 'km1:1' },
    )
    expect(stayOnPrev?.key).toBe('km1:1')

    const termBClearlyCloser: TerminalCandidate = {
      ...termBNearBoundary,
      screenDistPx: 5.0, // 5 px closer (> 4 px hysteresis) -> switch to km1:3
    }
    const switched = pickBestVisibleTerminalCandidate(
      [termA, termBClearlyCloser],
      () => false,
      { previousHoveredKey: 'km1:1' },
    )
    expect(switched?.key).toBe('km1:3')
  })
})
