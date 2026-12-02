import { SIM_FIXED_DT_MS, SimKernel } from '@plc-sim/sim-worker'
import { dispatchSimKernelCommand } from './sim-dispatch'
import {
  serializeCircuitState,
  type SerializedCircuitSnapshot,
  type SimRpcRequest,
  type SimWorkerOutbound,
} from './sim-protocol'

/**
 * Dedicated 100Hz simulation Web Worker.
 * Runs MNA circuit solving, construction safety interlocks, UPI SeqLock publishing,
 * and trusted troubleshooting grading entirely off the React/Three.js main thread.
 */
let kernel = new SimKernel()
let paused = false
let lastEmitMs = 0

function buildSnapshot(): SerializedCircuitSnapshot {
  const engine = kernel.getCircuitEngine()
  const upiSnap = kernel.upi.readSnapshot()
  return serializeCircuitState({
    snap: kernel.getLastCircuitSnapshot(),
    constructionMode: engine?.getConstructionMode() ?? 'fast',
    mainPowerEnergized: engine?.isMainPowerEnergized() ?? false,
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

function emitSnapshot(force = false): void {
  const now = performance.now()
  if (!force && now - lastEmitMs < 33) return
  lastEmitMs = now
  const msg: SimWorkerOutbound = {
    type: 'snapshot',
    snapshot: buildSnapshot(),
  }
  self.postMessage(msg)
}

let lastTickMs = performance.now()
let accumulatorMs = 0

setInterval(() => {
  const now = performance.now()
  const elapsed = Math.min(50, Math.max(0, now - lastTickMs))
  lastTickMs = now

  if (paused) return
  const effectiveSpeed = kernel.getEffectiveSpeed()
  accumulatorMs += elapsed * effectiveSpeed
  const maxSubSteps = effectiveSpeed * 3
  let steps = 0
  while (accumulatorMs >= SIM_FIXED_DT_MS && steps < maxSubSteps) {
    kernel.stepOnce()
    accumulatorMs -= SIM_FIXED_DT_MS
    steps += 1
  }
  if (steps > 0) {
    emitSnapshot(false)
  }
}, SIM_FIXED_DT_MS)

self.addEventListener('message', (evt: MessageEvent<SimRpcRequest>) => {
  const req = evt.data
  if (!req || typeof req.requestId !== 'number') return
  void dispatchSimKernelCommand(kernel, req, {
    onReplaceKernel: (next) => {
      kernel = next
    },
    onSetPaused: (p) => {
      paused = p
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
