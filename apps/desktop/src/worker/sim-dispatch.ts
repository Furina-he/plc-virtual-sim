import {
  LoopbackMockPlcAdapter,
  UPI_AO_COUNT,
  UPI_DO_BYTES,
  WebSocketPlcBridgeAdapter,
} from '@plc-sim/core'
import {
  SimKernel,
  compileAndDiagnoseLadder,
  runLadderSelfCheck,
} from '@plc-sim/sim-worker'
import type { SimRpcPayload } from './sim-protocol'

const mockAdapters = new WeakMap<SimKernel, LoopbackMockPlcAdapter>()

function buildMockVfdLogic(preset: 'echo' | 'vfd_drive' | 'multi_speed') {
  if (preset === 'vfd_drive') {
    return (
      di: Uint8Array,
      _ai: Int16Array,
      hmi: Int16Array,
    ): { doBits: Uint8Array; aoValues: Int16Array } => {
      const doBits = new Uint8Array(UPI_DO_BYTES)
      const aoValues = new Int16Array(UPI_AO_COUNT)
      const estop = ((di[0] ?? 0) & 0x01) !== 0
      const fwd = (hmi[0] ?? 0) !== 0 && !estop
      const rev = (hmi[1] ?? 0) !== 0 && !fwd && !estop
      const stop = (hmi[2] ?? 0) !== 0 || estop
      const f10 = Math.max(0, Math.min(500, hmi[3] ?? 0))
      if (!stop && (fwd || rev)) {
        if (fwd) doBits[0] = (doBits[0] ?? 0) | 0x01
        if (rev) doBits[0] = (doBits[0] ?? 0) | 0x02
        doBits[0] = (doBits[0] ?? 0) | 0x04
        aoValues[0] = Math.round((f10 / 500) * 27_648)
      }
      return { doBits, aoValues }
    }
  }
  if (preset === 'multi_speed') {
    return (
      di: Uint8Array,
      _ai: Int16Array,
      hmi: Int16Array,
    ): { doBits: Uint8Array; aoValues: Int16Array } => {
      const doBits = new Uint8Array(UPI_DO_BYTES)
      const aoValues = new Int16Array(UPI_AO_COUNT)
      const estop = ((di[0] ?? 0) & 0x01) !== 0
      const step = estop ? 0 : Math.max(0, Math.min(7, hmi[0] ?? 0))
      if (step > 0) {
        let mask = 0x01 | 0x10 // DO0=STF, DO4=lamp_run
        if ((step & 4) !== 0) mask |= 0x02 // DO1=RH
        if ((step & 2) !== 0) mask |= 0x04 // DO2=RM
        if ((step & 1) !== 0) mask |= 0x08 // DO3=RL
        doBits[0] = mask
      }
      return { doBits, aoValues }
    }
  }
  return undefined
}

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
      await k.disconnectExternalPlc(true)
      k.unloadAutomationScene()
      k.loadStandardElectricalLab(cmd.labId, { constructionMode: cmd.constructionMode })
      k.stepOnce()
      return { data: { loaded: cmd.labId }, mutated: true }
    }
    case 'loadCircuit': {
      await k.disconnectExternalPlc(true)
      k.unloadAutomationScene()
      k.loadElectricalCircuit(cmd.init, { encryptedExamLocked: cmd.encryptedExamLocked })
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
    case 'updateWire': {
      const res = k.updateWire(cmd.wireId, cmd.patch)
      k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'syncEditableTopology': {
      const res = k.syncEditableTopology({ devices: cmd.devices, wires: cmd.wires })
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
    case 'setBenchSupplyOn': {
      k.setBenchSupplyOn(cmd.on)
      k.stepOnce()
      return { data: cmd.on, mutated: true }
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
    case 'loadAutomationScene': {
      const def = k.loadAutomationScene(cmd.sceneId, {
        brand: cmd.brand,
        targetProfile: cmd.targetProfile,
        wiringMode: cmd.wiringMode,
        ioMappings: cmd.ioMappings,
        cabinetWires: cmd.cabinetWires,
        cabinetComponents: cmd.cabinetComponents,
        hmiBindings: cmd.hmiBindings,
        autoStartBuiltinDemo: cmd.autoStartBuiltinDemo,
      })
      if (k.plcBridge.isExternalActive) {
        await k.reconfigureExternalPlcSession(cmd.hmiBindings)
      }
      k.stepOnce()
      return { data: { sceneId: def.id, title: def.title }, mutated: true }
    }
    case 'unloadAutomationScene': {
      await k.disconnectExternalPlc(true)
      k.unloadAutomationScene()
      return { data: true, mutated: true }
    }
    case 'syncCabinetWiringTopology': {
      const derived = k.syncCabinetWiringTopology(cmd.wires, cmd.components)
      if (k.plcBridge.isExternalActive) {
        await k.reconfigureExternalPlcSession()
      }
      k.stepOnce()
      return { data: derived, mutated: true }
    }
    case 'reconfigureExternalPlcSession': {
      const evt = await k.reconfigureExternalPlcSession(cmd.hmiBindings)
      k.stepOnce()
      return { data: evt, mutated: true }
    }
    case 'setAutomationWiringMode': {
      k.automation.setWiringMode(cmd.wiringMode)
      if (k.plcBridge.isExternalActive) {
        await k.reconfigureExternalPlcSession()
      }
      k.stepOnce()
      return { data: cmd.wiringMode, mutated: true }
    }
    case 'setAutomationBrandProfile': {
      const mappings = k.automation.setBrandAndProfile(
        cmd.brand,
        cmd.targetProfile,
        cmd.regenerateTemplate,
        cmd.mitsubishiPhysicalInputArea,
        cmd.modbusPreset,
      )
      if (k.plcBridge.isExternalActive) {
        await k.reconfigureExternalPlcSession()
      }
      k.stepOnce()
      return { data: mappings, mutated: true }
    }
    case 'setAutomationIoMappings': {
      const res = k.automation.setIoMappings(cmd.entries, cmd.forceSystemDerived)
      if (res.ok && k.plcBridge.isExternalActive) {
        await k.reconfigureExternalPlcSession()
      }
      k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'setBuiltinPlcRunning': {
      k.automation.setBuiltinPlcRunning(cmd.running)
      k.stepOnce()
      return { data: cmd.running, mutated: true }
    }
    case 'resetAutomationScene': {
      k.automation.resetSceneAndBuiltinPlc()
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'loadCustomStSource': {
      const res = k.automation.loadCustomStSource(cmd.source)
      k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'compileLadderSource': {
      return { data: compileAndDiagnoseLadder(cmd.source), mutated: false }
    }
    case 'downloadLadderProgram': {
      const res = k.automation.downloadProgramAndReset(cmd.source, cmd.autoRun ?? true)
      k.stepOnce()
      return { data: res, mutated: true }
    }
    case 'restoreAutomationDemoProgram': {
      k.automation.restoreDemoProgram(cmd.autoRun ?? true)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'runLadderSelfCheck': {
      const ctx = k.automation.getSelfCheckContext()
      const liveAuto = ctx.sceneId === cmd.sceneId ? ctx : null
      const res = runLadderSelfCheck({
        sceneId: cmd.sceneId,
        source: cmd.source,
        brand: cmd.brand ?? liveAuto?.brand,
        targetProfile: cmd.targetProfile ?? liveAuto?.targetProfile,
        wiringMode: cmd.wiringMode ?? liveAuto?.wiringMode,
        ioMappings: cmd.ioMappings ?? liveAuto?.ioMappings,
        cabinetWires: cmd.cabinetWires ?? liveAuto?.cabinetWires,
        cabinetComponents: cmd.cabinetComponents ?? liveAuto?.cabinetComponents,
      })
      return { data: res, mutated: false }
    }
    case 'setAutomationOperatorControl': {
      k.automation.setOperatorControl(cmd.controlId, cmd.value)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'setPortForceDigital': {
      const ok = k.automation.setPortForceDigital(cmd.portId, cmd.enabled, cmd.value)
      k.stepOnce()
      return { data: ok, mutated: true }
    }
    case 'setPortForceAnalog': {
      k.automation.setPortForceAnalog(cmd.portId, cmd.enabled, cmd.rawValue)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'setHmiRegister': {
      k.automation.setHmiRegister(cmd.regIndex, cmd.value, true)
      k.stepOnce()
      return { data: true, mutated: true }
    }
    case 'setSimSpeed': {
      const effective = k.setRequestedSpeed(cmd.speed)
      k.stepOnce()
      return { data: effective, mutated: true }
    }
    case 'connectExternalPlcMock': {
      const preset = cmd.mockPreset ?? 'echo'
      const adapter = new LoopbackMockPlcAdapter(buildMockVfdLogic(preset))
      if (preset === 'vfd_drive') {
        // Keep PLC->HMI speed feedback registers synchronized on each cycle
        const baseLogic = buildMockVfdLogic('vfd_drive')!
        adapter.setLogic((di, ai, hmi) => {
          const out = baseLogic(di, ai, hmi)
          const stf = ((out.doBits[0] ?? 0) & 0x01) !== 0
          const str = ((out.doBits[0] ?? 0) & 0x02) !== 0
          const f10 = stf || str ? Math.max(0, Math.min(500, hmi[3] ?? 0)) : 0
          const rpm = Math.round((f10 / 10) * 29)
          adapter.writeHmiRegisterFromPlc(10, f10)
          adapter.writeHmiRegisterFromPlc(11, rpm)
          adapter.writeHmiRegisterFromPlc(12, stf ? 1 : str ? -1 : 0)
          return out
        })
      } else if (preset === 'multi_speed') {
        const speeds = [0, 10, 18, 25, 32, 38, 44, 50]
        const baseLogic = buildMockVfdLogic('multi_speed')!
        adapter.setLogic((di, ai, hmi) => {
          const out = baseLogic(di, ai, hmi)
          const stf = ((out.doBits[0] ?? 0) & 0x01) !== 0
          const step = stf ? Math.max(0, Math.min(7, hmi[0] ?? 0)) : 0
          const hz = speeds[step] ?? 0
          adapter.writeHmiRegisterFromPlc(10, hz * 10)
          adapter.writeHmiRegisterFromPlc(11, Math.round(hz * 29))
          adapter.writeHmiRegisterFromPlc(12, step)
          return out
        })
      }
      adapter.setCpuRunState(cmd.cpuRunning)
      mockAdapters.set(k, adapter)
      const evt = await k.connectExternalPlc(
        adapter,
        {
          driver: cmd.driver,
          cycleIntervalMs: 20,
          cpuRunning: cmd.cpuRunning,
        },
        { autoStartLoop: true, regenerateTemplate: cmd.regenerateTemplate },
      )
      await k.plcBridge.exchangeCycleOnce(true)
      k.stepOnce()
      return { data: evt, mutated: true }
    }
    case 'setMockPlcCpuRunning': {
      const adapter = mockAdapters.get(k)
      if (!adapter) {
        return { data: null, mutated: false }
      }
      const evt = adapter.setCpuRunState(cmd.running)
      k.plcBridge.applyConnectionEvent(evt)
      k.configureDriver(k.getState().driver, evt.state)
      await k.plcBridge.exchangeCycleOnce(true)
      k.stepOnce()
      return { data: evt, mutated: true }
    }
    case 'simulateMockPlcCrash': {
      k.plcBridge.handleTransportDisconnect('mock_sidecar_process_killed')
      k.stepOnce()
      return { data: k.getPlcBridgeSnapshot(), mutated: true }
    }
    case 'connectExternalPlcSidecar': {
      const cycleMs = Math.max(10, cmd.config.cycleIntervalMs || 20)
      const adapter = new WebSocketPlcBridgeAdapter({
        port: cmd.port,
        sessionTokenHex: cmd.sessionTokenHex,
        handshakeTimeoutMs: 8000,
        requestTimeoutMs: Math.max(180, cycleMs * 4),
        onConnectionEvent: (evt) => {
          k.plcBridge.applyConnectionEvent(evt)
        },
        onDisconnect: (reason) => {
          k.plcBridge.handleTransportDisconnect(reason)
        },
      })
      const evt = await k.connectExternalPlc(adapter, cmd.config, {
        autoStartLoop: true,
        regenerateTemplate: cmd.regenerateTemplate,
        watchdogTimeoutMs: Math.max(240, cycleMs * 6),
      })
      k.stepOnce()
      return { data: evt, mutated: true }
    }
    case 'disconnectExternalPlc': {
      await k.disconnectExternalPlc(Boolean(cmd.switchToBuiltin))
      k.stepOnce()
      return { data: k.getPlcBridgeSnapshot(), mutated: true }
    }
    case 'disconnectExternalPlcKeepConfig': {
      await k.disconnectExternalPlcKeepConfig(cmd.code ?? 'ok', cmd.detail)
      k.stepOnce()
      return { data: k.getPlcBridgeSnapshot(), mutated: true }
    }
    case 'reportExternalTransportDrop': {
      k.reportExternalTransportDrop(cmd.reason)
      k.stepOnce()
      return { data: k.getPlcBridgeSnapshot(), mutated: true }
    }
    case 'enterExternalDisconnectedFrozen': {
      const snap = k.enterExternalDisconnectedFrozen(cmd.driver, cmd.reason)
      k.stepOnce()
      return { data: snap, mutated: true }
    }
    case 'restoreTroubleshootingRecoveryState': {
      const restored = k.restoreTroubleshootingRecoveryState(cmd.state)
      if (restored) {
        k.stepOnce()
      }
      return { data: restored, mutated: restored }
    }
  }
}
