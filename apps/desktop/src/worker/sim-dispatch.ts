import { SimKernel } from '@plc-sim/sim-worker'
import type { SimRpcPayload } from './sim-protocol'

/**
 * Pure RPC dispatcher shared by the 100Hz Web Worker (`sim.worker.ts`) and the
 * Node/Vitest headless fallback client (`sim-client.ts`). Side-effect free on import.
 */
export async function dispatchSimKernelCommand(
  k: SimKernel,
  cmd: SimRpcPayload,
  hooks?: {
    readonly onReplaceKernel?: (next: SimKernel) => void
    readonly onSetPaused?: (p: boolean) => void
  },
): Promise<{ readonly data: unknown; readonly mutated: boolean }> {
  switch (cmd.method) {
    case 'init': {
      if (cmd.sab) {
        const next = new SimKernel(cmd.sab)
        hooks?.onReplaceKernel?.(next)
      }
      return { data: { ready: true, sabAttached: Boolean(cmd.sab) }, mutated: true }
    }
    case 'loadLab': {
      k.loadStandardElectricalLab(cmd.labId, { constructionMode: cmd.constructionMode })
      k.stepOnce()
      return { data: { loaded: cmd.labId }, mutated: true }
    }
    case 'loadCircuit': {
      k.loadElectricalCircuit(cmd.init)
      k.stepOnce()
      return { data: { loaded: true }, mutated: true }
    }
    case 'setConstructionMode': {
      k.setConstructionMode(cmd.mode)
      k.stepOnce()
      return { data: cmd.mode, mutated: true }
    }
    case 'addWire': {
      const res = k.addWire(cmd.wire)
      k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'removeWire': {
      const res = k.removeWire(cmd.wireId, cmd.activeTool)
      k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'tightenTerminal': {
      const res = k.tightenTerminal(cmd.componentId, cmd.terminalId, cmd.activeTool)
      k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'addComponent': {
      const res = k.addComponent(cmd.spec)
      k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'removeComponent': {
      const res = k.removeComponent(cmd.componentId)
      k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'setBreakerClosed': {
      k.getCircuitEngine()?.setBreakerClosed(cmd.breakerId, cmd.closed)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'setSwitchPressed': {
      k.getCircuitEngine()?.setSwitchPressed(cmd.switchId, cmd.pressed)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'setMotorBridge': {
      const res = k.setMotorBridge(cmd.motorId, cmd.bridge)
      k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'setMotorLoadTorque': {
      k.getCircuitEngine()?.setMotorLoadTorque(cmd.motorId, cmd.torqueNm)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'setTimerConfig': {
      k.getCircuitEngine()?.setTimerConfig(cmd.timerId, cmd.patch)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'setThermalRelayConfig': {
      k.getCircuitEngine()?.setThermalRelayConfig(cmd.relayId, cmd.patch)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'triggerThermalRelayTest': {
      k.getCircuitEngine()?.triggerThermalRelayTest(cmd.relayId)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'resetThermalRelay': {
      k.getCircuitEngine()?.resetThermalRelay(cmd.relayId)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'setVfdParameters': {
      k.getCircuitEngine()?.setVfdParameters(cmd.vfdId, cmd.patch)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'setVfdExternalInputs': {
      k.getCircuitEngine()?.setVfdExternalInputs(cmd.vfdId, cmd.inputs)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'setVfdPuCommand': {
      k.getCircuitEngine()?.setVfdPuCommand(cmd.vfdId, cmd.cmd)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'measureMultimeter': {
      const reading = k.measureMultimeter(
        cmd.mode,
        cmd.redProbeTerminalKey,
        cmd.blackProbeTerminalKey,
      )
      return { data: reading, mutated: true }
    }
    case 'resetMultimeterFuse': {
      k.resetMultimeterFuse()
      return { data: true, mutated: true }
    }
    case 'measureClampCurrent': {
      return { data: k.measureClampCurrent(cmd.wireId), mutated: false }
    }
    case 'measureTachometerRpm': {
      return { data: k.measureTachometerRpm(cmd.motorId), mutated: false }
    }
    case 'testVoltageProbe': {
      return { data: k.testVoltageProbeNeonLit(cmd.targetTerminalKey), mutated: false }
    }
    case 'injectRandomPracticeFault': {
      const res = k.injectRandomPracticeFault(cmd.seed)
      k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'injectPracticeFaults': {
      const res = k.injectPracticeFaults(cmd.faults)
      k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'loadEncryptedExamBundle': {
      const res = await k.loadEncryptedExamBundle(cmd.init, cmd.bundle, cmd.passphrase)
      if (res.ok) k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'repairFaultTarget': {
      const res = k.repairFaultTarget(cmd.targetId)
      k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'submitTroubleshootingTicket': {
      const report = k.submitTroubleshootingTicket(cmd.diagnoses)
      return { data: report, mutated: false }
    }
    case 'setPaused': {
      hooks?.onSetPaused?.(cmd.paused)
      return { data: cmd.paused, mutated: false }
    }
  }
}
