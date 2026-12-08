import { SIM_FIXED_DT_MS, SimKernel } from '@plc-sim/sim-worker'
import { dispatchSimKernelCommand } from './sim-dispatch'
import {
  serializeCircuitState,
  type SerializedCircuitSnapshot,
  type SimRpcRequest,
  type SimWorkerOutbound,
} from './sim-protocol'

/**
 * Pure fixed-step accumulator helper compensating Windows 15.6 ms `setInterval`
 * granularity jitter while preventing pause/reload catch-up spikes and spiral-of-death.
 */
export interface FixedStepScheduler {
  advance(nowMs: number, effectiveSpeed: number, paused: boolean, onStep: () => void): number
  reset(nowMs: number): void
  getAccumulatorMs(): number
}

export function createFixedStepScheduler(
  initialNowMs: number,
  fixedDtMs = SIM_FIXED_DT_MS,
): FixedStepScheduler {
  let lastTickMs = initialNowMs
  let accumulatorMs = 0

  return {
    reset(nowMs: number) {
      lastTickMs = nowMs
      accumulatorMs = 0
    },
    getAccumulatorMs() {
      return accumulatorMs
    },
    advance(nowMs: number, effectiveSpeed: number, paused: boolean, onStep: () => void): number {
      const clampedElapsed = Math.min(45, Math.max(0, nowMs - lastTickMs))
      lastTickMs = nowMs
      if (paused) {
        return 0
      }

      const speed = Math.max(1, Math.min(5, Math.round(effectiveSpeed)))
      accumulatorMs += clampedElapsed * speed
      // Cap substeps per tick (compensates 15.6 ms Windows timer ticks at 1x–5x without spiral-of-death)
      const maxSubSteps = Math.max(2, Math.min(speed * 4, 20))
      let steps = 0
      while (accumulatorMs >= fixedDtMs && steps < maxSubSteps) {
        onStep()
        accumulatorMs -= fixedDtMs
        steps += 1
      }
      // Drop excessive lag residue if substeps hit the cap so future frames stay responsive
      if (steps >= maxSubSteps && accumulatorMs > fixedDtMs * 2) {
        accumulatorMs = fixedDtMs
      }
      return steps
    },
  }
}

/**
 * Dedicated 100Hz simulation Web Worker.
 * Runs MNA circuit solving, construction safety interlocks, UPI SeqLock publishing,
 * and trusted troubleshooting grading entirely off the React/Three.js main thread.
 */
const isWorkerRuntime = typeof self !== 'undefined' && typeof self.postMessage === 'function'

if (isWorkerRuntime) {
  let kernel = new SimKernel()
  let paused = false
  let lastEmitMs = 0
  const scheduler = createFixedStepScheduler(performance.now(), SIM_FIXED_DT_MS)

  const buildSnapshot = (): SerializedCircuitSnapshot => {
    const engine = kernel.getCircuitEngine()
    const upiSnap = kernel.upi.readSnapshot()
    return serializeCircuitState({
      snap: kernel.getLastCircuitSnapshot(),
      constructionMode: engine?.getConstructionMode() ?? 'fast',
      mainPowerEnergized: engine?.isMainPowerEnergized() ?? false,
      benchSupplyOn: engine?.isBenchSupplyOn() ?? true,
      upstreamSupplyLive: engine?.isUpstreamSupplyLive() ?? false,
      devices: engine?.getDevices() ?? [],
      wireInstances: engine?.getWires() ?? [],
      switchesPressed: engine?.getSwitchesPressedSnapshot() ?? {},
      audit: kernel.getTroubleshootingAuditSummary(),
      automation: kernel.getAutomationStatus(),
      plcBridge: kernel.getPlcBridgeSnapshot(),
      upiHeader: {
        tick: upiSnap.telemetry.tick,
        solverTimeUs: upiSnap.telemetry.solverTimeUs,
        sidecarRttUs: upiSnap.telemetry.sidecarRttUs,
        simSpeedPermille: upiSnap.telemetry.simSpeedPermille,
        statusFlags: upiSnap.telemetry.statusAndFaultFlags,
      },
    })
  }

  const emitSnapshot = (force = false): void => {
    const now = performance.now()
    if (!force && now - lastEmitMs < 33) return
    lastEmitMs = now
    const msg: SimWorkerOutbound = {
      type: 'snapshot',
      snapshot: buildSnapshot(),
      recoveryCheckpoint: kernel.exportTroubleshootingRecoveryState(),
    }
    self.postMessage(msg)
  }

  // Run loop at 8 ms nominal cadence to minimize Windows 15.6 ms quantization jitter
  setInterval(() => {
    const steps = scheduler.advance(
      performance.now(),
      kernel.getEffectiveSpeed(),
      paused,
      () => kernel.stepOnce(),
    )
    if (steps > 0) {
      emitSnapshot(false)
    }
  }, Math.max(4, Math.floor(SIM_FIXED_DT_MS * 0.8)))

  self.addEventListener('message', (evt: MessageEvent<SimRpcRequest>) => {
    const req = evt.data
    if (!req || typeof req.requestId !== 'number') return
    void dispatchSimKernelCommand(kernel, req, {
      onReplaceKernel: (next) => {
        kernel = next
        scheduler.reset(performance.now())
      },
      onSetPaused: (p) => {
        paused = p
        if (!p) {
          scheduler.reset(performance.now())
        }
      },
    })
      .then(({ data, mutated }) => {
        const reply: SimWorkerOutbound = {
          type: 'rpc_result',
          requestId: req.requestId,
          ok: true,
          data,
        }
        self.postMessage(reply)
        if (mutated) {
          emitSnapshot(true)
        }
      })
      .catch((err) => {
        const reply: SimWorkerOutbound = {
          type: 'rpc_result',
          requestId: req.requestId,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }
        self.postMessage(reply)
      })
  })
}
