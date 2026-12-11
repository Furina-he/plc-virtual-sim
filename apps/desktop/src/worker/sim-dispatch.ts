import {
  LoopbackMockPlcAdapter,
  MITSUBISHI_ANALOG_FULL_SCALE,
  MODBUS_ANALOG_FULL_SCALE,
  SIEMENS_ANALOG_FULL_SCALE,
  UPI_AO_COUNT,
  UPI_DO_BYTES,
  WebSocketPlcBridgeAdapter,
  type PlcBrand,
  type PlcDriverKind,
  type SidecarIoMappingRule,
} from '@plc-sim/core'
import {
  SimKernel,
  compileAndDiagnoseLadder,
  runLadderSelfCheck,
} from '@plc-sim/sim-worker'
import type { SimRpcPayload } from './sim-protocol'

const mockAdapters = new WeakMap<SimKernel, LoopbackMockPlcAdapter>()

export interface LiveSidecarTimingBudget {
  readonly cycleIntervalMs: number
  readonly handshakeTimeoutMs: number
  readonly requestTimeoutMs: number
  readonly watchdogTimeoutMs: number
  readonly initialSyncWatchdogMs: number
}

/**
 * Computes confirmed request and watchdog budgets for live external Sidecar sessions:
 * - Steady-state silent-stall cutoff: direct LAN PLC `500 ms` (`max(500, 6×cycle)`),
 *   simulator bridges (`SIEMENS_PLCSIM` / `MITSUBISHI_GX_SIM2`) `800 ms` (`max(800, 8×cycle)`).
 * - First RUN-cycle cold-start warm-up (while DO/AO are still zeroed): `1500 ms` (LAN) / `2000 ms` (simulator).
 * - Per-request timeout aligns with the active watchdog window so slow initial cycles never time out
 *   prematurely and duplicate frames are never pipelined into Sidecar before freeze.
 * - TCP disconnects and Sidecar process exits remain event-driven `< 60 ms` immediate freezes.
 */
export function resolveLiveSidecarTimingBudget(config: {
  readonly driver: PlcDriverKind
  readonly cycleIntervalMs?: number
}): LiveSidecarTimingBudget {
  const cycleIntervalMs = Math.max(10, config.cycleIntervalMs || 20)
  const isSimulatorBridge =
    config.driver === 'SIEMENS_PLCSIM' || config.driver === 'MITSUBISHI_GX_SIM2'
  const watchdogTimeoutMs = isSimulatorBridge
    ? Math.max(800, cycleIntervalMs * 8)
    : Math.max(500, cycleIntervalMs * 6)
  const initialSyncWatchdogMs = Math.max(
    watchdogTimeoutMs,
    isSimulatorBridge ? 2000 : 1500,
  )
  return {
    cycleIntervalMs,
    handshakeTimeoutMs: 8000,
    requestTimeoutMs: watchdogTimeoutMs,
    watchdogTimeoutMs,
    initialSyncWatchdogMs,
  }
}

function readSlotBit(bytes: Uint8Array, slot: number): boolean {
  if (slot < 0 || slot >= bytes.length * 8) return false
  return ((bytes[slot >> 3] ?? 0) & (1 << (slot & 7))) !== 0
}

function writeSlotBit(bytes: Uint8Array, slot: number, value: boolean): void {
  if (slot < 0 || slot >= bytes.length * 8) return
  const byteIdx = slot >> 3
  const mask = 1 << (slot & 7)
  if (value) {
    bytes[byteIdx] = (bytes[byteIdx] ?? 0) | mask
  } else {
    bytes[byteIdx] = (bytes[byteIdx] ?? 0) & ~mask
  }
}

function resolvePortSlot(
  rules: readonly SidecarIoMappingRule[],
  portId: string,
  fallbackSlot: number,
): number {
  const matched = rules.find((r) => r.portId === portId)
  if (matched && typeof matched.frameSlot === 'number' && matched.frameSlot >= 0) {
    return matched.frameSlot
  }
  return fallbackSlot
}

function resolveBrandAnalogFullScale(brand: PlcBrand): number {
  if (brand === 'MODBUS') return MODBUS_ANALOG_FULL_SCALE
  if (brand === 'MITSUBISHI') return MITSUBISHI_ANALOG_FULL_SCALE
  return SIEMENS_ANALOG_FULL_SCALE
}

function buildMockVfdLogic(
  preset: 'echo' | 'vfd_drive' | 'multi_speed',
  getRules: () => readonly SidecarIoMappingRule[],
  getBrand: () => PlcBrand,
) {
  if (preset === 'vfd_drive') {
    return (
      di: Uint8Array,
      _ai: Int16Array,
      hmi: Int16Array,
    ): { doBits: Uint8Array; aoValues: Int16Array } => {
      const rules = getRules()
      const fullScale = resolveBrandAnalogFullScale(getBrand())
      const doBits = new Uint8Array(UPI_DO_BYTES)
      const aoValues = new Int16Array(UPI_AO_COUNT)

      const estopSlot = resolvePortSlot(rules, 'btn_estop', 0)
      const faultSlot = resolvePortSlot(rules, 'vfd_fault_in', 1)
      const stfSlot = resolvePortSlot(rules, 'vfd_stf', 0)
      const strSlot = resolvePortSlot(rules, 'vfd_str', 1)
      const lampSlot = resolvePortSlot(rules, 'lamp_run', 2)
      const aoFreqSlot = resolvePortSlot(rules, 'ao_freq_ref', 0)

      const estop = readSlotBit(di, estopSlot) || readSlotBit(di, faultSlot)
      const fwd = (hmi[0] ?? 0) !== 0 && !estop
      const rev = (hmi[1] ?? 0) !== 0 && !fwd && !estop
      const stop = (hmi[2] ?? 0) !== 0 || estop
      const f10 = Math.max(0, Math.min(500, hmi[3] ?? 0))
      if (!stop && (fwd || rev)) {
        if (fwd) writeSlotBit(doBits, stfSlot, true)
        if (rev) writeSlotBit(doBits, strSlot, true)
        writeSlotBit(doBits, lampSlot, true)
        if (aoFreqSlot >= 0 && aoFreqSlot < aoValues.length) {
          aoValues[aoFreqSlot] = Math.round((f10 / 500) * fullScale)
        }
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
      const rules = getRules()
      const doBits = new Uint8Array(UPI_DO_BYTES)
      const aoValues = new Int16Array(UPI_AO_COUNT)

      const estopSlot = resolvePortSlot(rules, 'btn_estop', 0)
      const faultSlot = resolvePortSlot(rules, 'vfd_fault_in', 1)
      const stfSlot = resolvePortSlot(rules, 'vfd_stf', 0)
      const rhSlot = resolvePortSlot(rules, 'vfd_rh', 1)
      const rmSlot = resolvePortSlot(rules, 'vfd_rm', 2)
      const rlSlot = resolvePortSlot(rules, 'vfd_rl', 3)
      const lampSlot = resolvePortSlot(rules, 'lamp_run', 4)

      const estop = readSlotBit(di, estopSlot) || readSlotBit(di, faultSlot)
      const step = estop ? 0 : Math.max(0, Math.min(7, hmi[0] ?? 0))
      if (step > 0) {
        writeSlotBit(doBits, stfSlot, true)
        writeSlotBit(doBits, lampSlot, true)
        if ((step & 4) !== 0) writeSlotBit(doBits, rhSlot, true)
        if ((step & 2) !== 0) writeSlotBit(doBits, rmSlot, true)
        if ((step & 1) !== 0) writeSlotBit(doBits, rlSlot, true)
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
        modbusZeroBased: cmd.modbusZeroBased,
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
        cmd.modbusZeroBased,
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
      const kernelState = k.getState()
      const bridgeState = k.getPlcBridgeSnapshot().state
      // When an external PLC driver is selected but NOT actively PlcRunSynced,
      // reject offline HMI command writes so they cannot queue into the next connection.
      if (kernelState.driver !== 'BUILTIN_IEC' && bridgeState !== 'PlcRunSynced') {
        return { data: false, mutated: false }
      }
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
      const getRules = () => k.automation.buildSidecarIoMappingRules()
      const getBrand = (): PlcBrand => k.automation.getStatus()?.brand ?? 'SIEMENS'
      const adapter = new LoopbackMockPlcAdapter(buildMockVfdLogic(preset, getRules, getBrand))
      if (preset === 'vfd_drive') {
        // Keep PLC->HMI speed feedback registers synchronized strictly from actual mapped DO/AO outputs
        const baseLogic = buildMockVfdLogic('vfd_drive', getRules, getBrand)!
        adapter.setLogic((di, ai, hmi) => {
          const out = baseLogic(di, ai, hmi)
          const rules = getRules()
          const fullScale = resolveBrandAnalogFullScale(getBrand())
          const stfSlot = resolvePortSlot(rules, 'vfd_stf', 0)
          const strSlot = resolvePortSlot(rules, 'vfd_str', 1)
          const aoFreqSlot = resolvePortSlot(rules, 'ao_freq_ref', 0)
          const stf = readSlotBit(out.doBits, stfSlot)
          const str = readSlotBit(out.doBits, strSlot)
          const aoRaw = aoFreqSlot >= 0 && aoFreqSlot < out.aoValues.length ? (out.aoValues[aoFreqSlot] ?? 0) : 0
          const actualHz = stf || str ? Math.max(0, Math.min(50, (aoRaw / fullScale) * 50)) : 0
          const f10 = Math.round(actualHz * 10)
          const rpm = Math.round(actualHz * 29)
          adapter.writeHmiRegisterFromPlc(10, f10)
          adapter.writeHmiRegisterFromPlc(11, rpm)
          adapter.writeHmiRegisterFromPlc(12, stf ? 1 : str ? -1 : 0)
          return out
        })
      } else if (preset === 'multi_speed') {
        const speeds = [0, 10, 18, 25, 32, 38, 44, 50]
        const baseLogic = buildMockVfdLogic('multi_speed', getRules, getBrand)!
        adapter.setLogic((di, ai, hmi) => {
          const out = baseLogic(di, ai, hmi)
          const rules = getRules()
          const stfSlot = resolvePortSlot(rules, 'vfd_stf', 0)
          const rhSlot = resolvePortSlot(rules, 'vfd_rh', 1)
          const rmSlot = resolvePortSlot(rules, 'vfd_rm', 2)
          const rlSlot = resolvePortSlot(rules, 'vfd_rl', 3)
          const stf = readSlotBit(out.doBits, stfSlot)
          const decodedStep = stf
            ? (readSlotBit(out.doBits, rhSlot) ? 4 : 0) +
              (readSlotBit(out.doBits, rmSlot) ? 2 : 0) +
              (readSlotBit(out.doBits, rlSlot) ? 1 : 0)
            : 0
          const hz = speeds[decodedStep] ?? 0
          adapter.writeHmiRegisterFromPlc(10, hz * 10)
          adapter.writeHmiRegisterFromPlc(11, Math.round(hz * 29))
          adapter.writeHmiRegisterFromPlc(12, decodedStep)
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
      const timing = resolveLiveSidecarTimingBudget(cmd.config)
      const adapter = new WebSocketPlcBridgeAdapter({
        port: cmd.port,
        sessionTokenHex: cmd.sessionTokenHex,
        handshakeTimeoutMs: timing.handshakeTimeoutMs,
        requestTimeoutMs: timing.requestTimeoutMs,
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
        watchdogTimeoutMs: timing.watchdogTimeoutMs,
        initialSyncWatchdogMs: timing.initialSyncWatchdogMs,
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
