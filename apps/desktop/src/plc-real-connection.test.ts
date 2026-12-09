import { describe, expect, it } from 'vitest'
import {
  encodeHmiRegDeltaFrame,
  encodeIoCycleFrame,
  parsePlcAddress,
  parsePlcProbeTarget,
  UPI_AO_COUNT,
  UPI_DO_BYTES,
  type IPlcBridgeAdapter,
  type PlcConnectionConfig,
  type SidecarConnectionEvent,
  type SidecarHandshakeConfig,
} from '@plc-sim/core'
import { createDefaultHmiProjectForScene, rebaseHmiProjectForBrand } from '@plc-sim/hmi-studio'
import {
  getBenchmarkSceneDefinition,
  getOfflineTemplateStSource,
  PlcBridgeSession,
  SimKernel,
} from '@plc-sim/sim-worker'
import {
  buildPlcOfflineTemplatePackage,
  formatModbusModiconAddress,
  resolveModbusVendorSoftElement,
} from '@plc-sim/training-packs'
import { buildTerminalSlots } from './components/workbench/IoMappingModal'
import { buildEffectiveSidecarHmiBindings, buildProjectFromAutomationScene } from './labs/lab-layouts'
import { buildPlcConnectionStepDiagnostics } from './lib/plc-gateway-diagnostics'
import { resolvePlcConnectionPresentation } from './lib/plc-status-presentation'
import { dispatchSimKernelCommand } from './worker/sim-dispatch'

function createSession(hooks?: {
  hmiDeltas?: () => readonly { regIndex: number; value: number }[]
}) {
  const freezeReasons: string[] = []
  const session = new PlcBridgeSession({
    readOutgoingIo: () => ({
      tick: 1,
      diBytes: new Uint8Array(UPI_DO_BYTES),
      aiValues: new Int16Array(UPI_AO_COUNT),
    }),
    applyIncomingIo: () => {},
    drainOutgoingHmiDeltas: () => hooks?.hmiDeltas?.() ?? [],
    applyIncomingHmiDeltas: () => {},
    onFreezeOutputs: (reason) => freezeReasons.push(reason),
  })
  return { session, freezeReasons }
}

describe('Real-PLC Native & Generic Modbus TCP Experience Hardening', () => {
  it('disconnectKeepConfig resets external session cleanly without erasing driver config or labeling as crash', async () => {
    const { session, freezeReasons } = createSession()
    let disconnectedCount = 0
    const adapter: IPlcBridgeAdapter = {
      state: 'PlcRunSynced',
      sessionEpoch: 0,
      async connect(config: SidecarHandshakeConfig): Promise<SidecarConnectionEvent> {
        return { sessionEpoch: config.sessionEpoch, state: 'PlcRunSynced', code: 'ok' }
      },
      async exchangeIoCycle(frameBytes: Uint8Array) {
        const epoch = new DataView(frameBytes.buffer, frameBytes.byteOffset).getUint32(1, true)
        return encodeIoCycleFrame({
          sessionEpoch: epoch,
          tick: 1,
          bitPayload: new Uint8Array(UPI_DO_BYTES),
          analogPayload: new Int16Array(UPI_AO_COUNT),
        })
      },
      async syncHmiRegisters() {
        return null
      },
      async disconnect() {
        disconnectedCount += 1
      },
    }

    await session.connect(
      adapter,
      {
        driver: 'GENERIC_MODBUS_TCP',
        host: '192.168.1.10',
        port: 502,
        modbusUnitId: 1,
        cycleIntervalMs: 20,
      },
      { autoStartLoop: false },
    )
    expect(session.currentState).toBe('PlcRunSynced')

    await session.disconnectKeepConfig('ok')
    expect(disconnectedCount).toBe(1)
    const snap = session.getSnapshot()
    expect(snap.state).toBe('Configured')
    expect(snap.driver).toBe('GENERIC_MODBUS_TCP')
    expect(snap.diagnosticCode).toBe('ok')
    expect(session.isExternalActive).toBe(false)
    expect(freezeReasons).toContain('ok')

    // Cancel variant reports connection_cancelled cleanly
    await session.connect(
      adapter,
      { driver: 'SIEMENS_S7_TCP', host: '192.168.0.1', port: 102, cycleIntervalMs: 20 },
      { autoStartLoop: false },
    )
    await session.disconnectKeepConfig('connection_cancelled')
    expect(session.getSnapshot().state).toBe('Configured')
    expect(session.getSnapshot().diagnosticCode).toBe('connection_cancelled')
  })

  it('skips 0x02 HMI polling when hmiBindings is empty, and polls every 5th cycle or immediately on dirty HMI writes when bound', async () => {
    const outgoingQueue: { regIndex: number; value: number }[] = []
    const { session } = createSession({
      hmiDeltas: () => {
        const out = [...outgoingQueue]
        outgoingQueue.length = 0
        return out
      },
    })
    let hmiSyncCalls = 0
    const adapter: IPlcBridgeAdapter = {
      state: 'PlcRunSynced',
      sessionEpoch: 0,
      async connect(config: SidecarHandshakeConfig): Promise<SidecarConnectionEvent> {
        return { sessionEpoch: config.sessionEpoch, state: 'PlcRunSynced', code: 'ok' }
      },
      async exchangeIoCycle(frameBytes: Uint8Array) {
        const epoch = new DataView(frameBytes.buffer, frameBytes.byteOffset).getUint32(1, true)
        return encodeIoCycleFrame({
          sessionEpoch: epoch,
          tick: 1,
          bitPayload: new Uint8Array(UPI_DO_BYTES),
          analogPayload: new Int16Array(UPI_AO_COUNT),
        })
      },
      async syncHmiRegisters(frameBytes: Uint8Array) {
        hmiSyncCalls += 1
        const epoch = new DataView(frameBytes.buffer, frameBytes.byteOffset).getUint32(1, true)
        return encodeHmiRegDeltaFrame({ sessionEpoch: epoch, entries: [] })
      },
      async disconnect() {},
    }

    // 1. Scene with NO HMI bindings (e.g., A-01) -> zero 0x02 traffic across 10 cycles!
    await session.connect(
      adapter,
      { driver: 'SIEMENS_S7_TCP', host: '192.168.0.1', port: 102, cycleIntervalMs: 20, hmiBindings: [] },
      { autoStartLoop: false },
    )
    for (let i = 0; i < 10; i++) {
      expect(await session.exchangeCycleOnce()).toBe(true)
    }
    expect(hmiSyncCalls).toBe(0)

    // 2. Scene WITH HMI bindings (e.g., A-09) -> polls on cycle 1 and 6 (every 5 cycles), plus immediate flush on write
    await session.connect(
      adapter,
      {
        driver: 'SIEMENS_S7_TCP',
        host: '192.168.0.1',
        port: 102,
        cycleIntervalMs: 20,
        hmiBindings: [{ regIndex: 0, plcAddress: 'MW20' }],
      },
      { autoStartLoop: false },
    )
    expect(await session.exchangeCycleOnce()).toBe(true) // cycle 1 -> poll (#1)
    expect(hmiSyncCalls).toBe(1)
    expect(await session.exchangeCycleOnce()).toBe(true) // cycle 2 -> skip
    expect(hmiSyncCalls).toBe(1)
    outgoingQueue.push({ regIndex: 0, value: 1 })
    expect(await session.exchangeCycleOnce()).toBe(true) // cycle 3 dirty -> immediate flush (#2)!
    expect(hmiSyncCalls).toBe(2)
  })

  it('honestly presents Generic Modbus TCP online status (with & without RUN coil) and red handshake failures', () => {
    const mbOnline = resolvePlcConnectionPresentation({
      driver: 'GENERIC_MODBUS_TCP',
      bridgeState: 'PlcRunSynced',
      rttUs: 6500,
      modbusRunCoilConfigured: false,
    })
    expect(mbOnline.tone).toBe('ok')
    expect(mbOnline.label).toContain('Modbus 在线同步')
    expect(mbOnline.label).toContain('6.5 ms')

    const mbWithRunCoil = resolvePlcConnectionPresentation({
      driver: 'GENERIC_MODBUS_TCP',
      bridgeState: 'PlcRunSynced',
      rttUs: 4200,
      modbusRunCoilConfigured: true,
    })
    expect(mbWithRunCoil.label).toContain('已同步 RUN')

    // Handshake failure in Configured state must surface red error tone instead of neutral gray
    const failedHandshake = resolvePlcConnectionPresentation({
      driver: 'SIEMENS_S7_TCP',
      bridgeState: 'Configured',
      diagnosticCode: 'plc_not_reachable',
    })
    expect(failedHandshake.tone).toBe('err')
    expect(failedHandshake.label).toContain('连接失败')
    expect(failedHandshake.hasReasonAction).toBe(true)

    // User cancellation stays idle Configured (not error)
    const cancelled = resolvePlcConnectionPresentation({
      driver: 'SIEMENS_S7_TCP',
      bridgeState: 'Configured',
      diagnosticCode: 'connection_cancelled',
    })
    expect(cancelled.tone).toBe('idle')
  })

  it('produces clear step diagnostics for GENERIC_MODBUS_TCP and SIEMENS_S7_TCP CPU models', () => {
    const mbCfg: PlcConnectionConfig = {
      host: '192.168.1.25',
      port: 502,
      modbusUnitId: 3,
      modbusZeroBased: true,
      modbusPreset: 'INOVANCE',
      cycleIntervalMs: 50,
    }
    const mbSteps = buildPlcConnectionStepDiagnostics({
      driver: 'GENERIC_MODBUS_TCP',
      plcConfig: mbCfg,
      sidecarLaunch: { status: 'ready', port: 19001, arch: 'x64' },
      bridge: null,
    })
    expect(mbSteps.some((s) => s.summary.includes('Unit #3') && s.summary.includes('502'))).toBe(
      true,
    )

    const s7Cfg: PlcConnectionConfig = {
      host: '192.168.0.10',
      port: 102,
      rack: 0,
      slot: 0,
      siemensCpuModel: 'S7_200_SMART',
      cycleIntervalMs: 20,
    }
    const s7Steps = buildPlcConnectionStepDiagnostics({
      driver: 'SIEMENS_S7_TCP',
      plcConfig: s7Cfg,
      sidecarLaunch: { status: 'ready', port: 19002, arch: 'x64' },
      bridge: null,
    })
    expect(
      s7Steps.some(
        (s) =>
          s.summary.includes('S7-200 SMART') ||
          (s.detail ?? '').includes('Slot 0') ||
          (s.detail ?? '').includes('R0/S0'),
      ),
    ).toBe(true)
  })

  it('builds valid MODBUS HMI bindings per brand preset and preserves custom I/O mappings on offline template export', () => {
    const defA09 = getBenchmarkSceneDefinition('A-09')!
    const siemensHmi = createDefaultHmiProjectForScene('A-09', 'SIEMENS')
    const modbusBindings = buildEffectiveSidecarHmiBindings(siemensHmi, defA09, 'MODBUS', 'INOVANCE')
    expect(modbusBindings.length).toBeGreaterThan(0)
    for (const b of modbusBindings) {
      const parsed = parsePlcAddress('MODBUS', b.plcAddress)
      expect(parsed.ok, `Invalid MODBUS HMI binding ${b.plcAddress}`).toBe(true)
      expect(b.plcAddress.startsWith('HR')).toBe(true)
    }

    // Export package honors student custom I/O rebinds instead of overwriting with defaults
    const defA01 = getBenchmarkSceneDefinition('A-01')!
    const customIo = [
      { portId: defA01.ports[0]!.portId, plcAddress: 'M200.5' },
      { portId: defA01.ports[3]!.portId, plcAddress: 'Q4.2' },
    ]
    const siemensPkg = buildPlcOfflineTemplatePackage({
      sceneId: defA01.id,
      title: defA01.title,
      brand: 'SIEMENS',
      targetProfile: 'PHYSICAL_PLC',
      ports: defA01.ports,
      hmiBindings: defA01.hmiBindings,
      demoStSource: getOfflineTemplateStSource('A-01'),
      customIoMappings: customIo,
    })
    expect(siemensPkg.tagTableCsvFile.content).toContain('M200.5')
    expect(siemensPkg.tagTableCsvFile.content).toContain('Q4.2')

    // Generic Modbus TCP template packages export vendor-tailored CSVs (AutoShop / XDPPro / ISPSoft / Modicon)
    const inovancePkg = buildPlcOfflineTemplatePackage({
      sceneId: defA01.id,
      title: defA01.title,
      brand: 'MODBUS',
      targetProfile: 'PHYSICAL_PLC',
      modbusPreset: 'INOVANCE',
      ports: defA01.ports,
      hmiBindings: defA01.hmiBindings,
      demoStSource: getOfflineTemplateStSource('A-01'),
    })
    expect(inovancePkg.tagTableCsvFile.filename).toContain('inovance_autoshop')
    expect(inovancePkg.tagTableCsvFile.content).toContain(
      'VariableName,Address,DataType,ModbusAddress,ModiconAddress,Direction,Comment',
    )
    expect(inovancePkg.tagTableCsvFile.content).toContain('M0')
    expect(inovancePkg.tagTableCsvFile.content).toContain('M100')
    expect(inovancePkg.setupChecklistFile.content).toContain('AutoShop')
    expect(inovancePkg.programFile.content).toContain('AutoShop')

    const xinjePkg = buildPlcOfflineTemplatePackage({
      sceneId: defA01.id,
      title: defA01.title,
      brand: 'MODBUS',
      targetProfile: 'PHYSICAL_PLC',
      modbusPreset: 'XINJE',
      ports: defA01.ports,
      hmiBindings: defA01.hmiBindings,
      demoStSource: getOfflineTemplateStSource('A-01'),
    })
    expect(xinjePkg.tagTableCsvFile.filename).toContain('xinje_xdppro')
    expect(xinjePkg.tagTableCsvFile.content).toContain('Element,Alias,DataType,ModbusAddress')
    expect(xinjePkg.setupChecklistFile.content).toContain('XDPPro')

    const deltaPkg = buildPlcOfflineTemplatePackage({
      sceneId: defA09.id,
      title: defA09.title,
      brand: 'MODBUS',
      targetProfile: 'PHYSICAL_PLC',
      modbusPreset: 'DELTA',
      ports: defA09.ports,
      hmiBindings: defA09.hmiBindings,
      demoStSource: getOfflineTemplateStSource('A-09'),
    })
    expect(deltaPkg.tagTableCsvFile.filename).toContain('delta_ispsoft')
    expect(deltaPkg.tagTableCsvFile.content).toContain('Identifier,Address,Type,ModbusAddress')
    expect(deltaPkg.tagTableCsvFile.content).toContain('M0')
    expect(deltaPkg.tagTableCsvFile.content).toContain('Y0')
    expect(deltaPkg.tagTableCsvFile.content).toContain('D100')
    expect(deltaPkg.setupChecklistFile.content).toContain('ISPSoft')
    expect(deltaPkg.programFile.content).toContain('PROGRAM')

    // Soft-element & Modicon helpers
    expect(resolveModbusVendorSoftElement('DELTA', 'C2048')).toBe('M0')
    expect(resolveModbusVendorSoftElement('DELTA', 'C1288')).toBe('Y10') // octal Y
    expect(resolveModbusVendorSoftElement('DELTA', 'HR4096')).toBe('D0')
    expect(resolveModbusVendorSoftElement('MITSUBISHI_FX5U', 'C8192')).toBe('M0')
    expect(formatModbusModiconAddress('C0')).toBe('00001')
    expect(formatModbusModiconAddress('HR200')).toBe('40201')
  })

  it('parses IP and custom IP:Port auto-probe targets cleanly while rejecting malformed or unsafe strings', () => {
    const plain = parsePlcProbeTarget('192.168.0.1')
    expect(plain.ok).toBe(true)
    if (plain.ok) {
      expect(plain.host).toBe('192.168.0.1')
      expect(plain.port).toBeNull()
      expect(plain.normalized).toBe('192.168.0.1')
    }

    const custom = parsePlcProbeTarget('192.168.1.10:5020')
    expect(custom.ok).toBe(true)
    if (custom.ok) {
      expect(custom.host).toBe('192.168.1.10')
      expect(custom.port).toBe(5020)
      expect(custom.normalized).toBe('192.168.1.10:5020')
    }

    const chineseColon = parsePlcProbeTarget('192.168.1.10：1502')
    expect(chineseColon.ok).toBe(true)
    if (chineseColon.ok) {
      expect(chineseColon.host).toBe('192.168.1.10')
      expect(chineseColon.port).toBe(1502)
      expect(chineseColon.normalized).toBe('192.168.1.10:1502')
    }

    const ipv6 = parsePlcProbeTarget('[::1]:5020')
    expect(ipv6.ok && ipv6.host === '::1' && ipv6.port === 5020).toBe(true)

    for (const bad of [
      '',
      '   ',
      '--probe-env',
      '192.168.1.10:0',
      '192.168.1.10:70000',
      '192.168.1.10:abc',
      ':5020',
      '192.168.1.10 -x',
      '8.8.8.8',
      '1.1.1.1:502',
      'example.com',
      '[2001:4860:4860::8888]:502',
    ]) {
      expect(parsePlcProbeTarget(bad).ok, `Expected "${bad}" to be rejected`).toBe(false)
    }
  })

  it('audit remediation: clears offline HMI queue & output Force on disconnect, isolates DB1.DBX0.0 from Q0.0, closes A-09 Modbus loopback + ST 10000 scale, and fixes HMI/UI/UX edge cases', async () => {
    // 1. P1-2 & P1-6: A-09 Modbus loopback drives actual mapped slots (C100+/HR100) at 10000 full-scale,
    //    and offline HMI writes after disconnectKeepConfig NEVER replay into the next session!
    const k9 = new SimKernel()
    k9.loadAutomationScene('A-09', {
      brand: 'MODBUS',
      targetProfile: 'PHYSICAL_PLC',
      autoStartBuiltinDemo: false,
    })
    await dispatchSimKernelCommand(k9, {
      method: 'connectExternalPlcMock',
      driver: 'GENERIC_MODBUS_TCP',
      cpuRunning: true,
      mockPreset: 'vfd_drive',
    })
    // Send 25.0 Hz (250) + FWD (1) while connected
    await dispatchSimKernelCommand(k9, { method: 'setHmiRegister', regIndex: 3, value: 250 })
    await dispatchSimKernelCommand(k9, { method: 'setHmiRegister', regIndex: 0, value: 1 })
    // Cycle 1 delivers HMI command deltas (0x02); Cycle 2 runs PLC logic on them & returns DO/AO + HMI feedback
    await k9.plcBridge.exchangeCycleOnce(true)
    await k9.plcBridge.exchangeCycleOnce(true)
    for (let i = 0; i < 150; i++) k9.stepOnce()

    const connectedStatus = k9.getAutomationStatus()!
    expect(connectedStatus.doPortValues.vfd_stf).toBe(true)
    expect(connectedStatus.aoPortRaw.ao_freq_ref).toBe(5000) // 25Hz / 50Hz * 10000
    expect(connectedStatus.hmiRegisters[10]).toBe(250) // 25.0 Hz
    expect(connectedStatus.hmiRegisters[11]).toBe(725) // 25 * 29 rpm
    expect(connectedStatus.sceneSnapshot.metrics.vfdTargetFreqHz).toBeCloseTo(25, 1)
    expect(connectedStatus.sceneSnapshot.metrics.vfdOutputFreqHz ?? 0).toBeGreaterThan(10)
    expect(connectedStatus.sceneSnapshot.metrics.motorRpm ?? 0).toBeGreaterThan(250)

    // Disconnect keeping config -> plant stops, offline HMI writes are rejected and NEVER carry over!
    await dispatchSimKernelCommand(k9, { method: 'disconnectExternalPlcKeepConfig' })
    const offlineWriteRes = await dispatchSimKernelCommand(k9, {
      method: 'setHmiRegister',
      regIndex: 0,
      value: 1,
    })
    expect(offlineWriteRes.data).toBe(false)
    await dispatchSimKernelCommand(k9, { method: 'setHmiRegister', regIndex: 3, value: 250 })

    // Reconnect fresh loopback WITHOUT sending any new HMI commands -> must stay stopped (0 rpm)!
    await dispatchSimKernelCommand(k9, {
      method: 'connectExternalPlcMock',
      driver: 'GENERIC_MODBUS_TCP',
      cpuRunning: true,
      mockPreset: 'vfd_drive',
    })
    await k9.plcBridge.exchangeCycleOnce(true)
    for (let i = 0; i < 20; i++) k9.stepOnce()
    const freshStatus = k9.getAutomationStatus()!
    expect(freshStatus.doPortValues.vfd_stf).toBe(false)
    expect(freshStatus.hmiRegisters[11]).toBe(0)
    await k9.disconnectExternalPlc(true)

    // 2. P1-3: Forced DO M1 in A-06 MUST release & stop immediately after disconnectKeepConfig
    const k6 = new SimKernel()
    const projA06 = buildProjectFromAutomationScene('A-06')
    k6.loadAutomationScene('A-06', {
      brand: 'SIEMENS',
      targetProfile: 'SIMULATOR',
      ioMappings: projA06.ioMappings,
      autoStartBuiltinDemo: false,
    })
    await dispatchSimKernelCommand(k6, {
      method: 'connectExternalPlcMock',
      driver: 'SIEMENS_PLCSIM',
      cpuRunning: true,
      mockPreset: 'echo',
    })
    await dispatchSimKernelCommand(k6, {
      method: 'setPortForceDigital',
      portId: 'motor_m1',
      enabled: true,
      value: true,
    })
    k6.stepOnce()
    expect(k6.getAutomationStatus()!.doPortValues.motor_m1).toBe(true)

    await dispatchSimKernelCommand(k6, { method: 'disconnectExternalPlcKeepConfig' })
    for (let i = 0; i < 10; i++) k6.stepOnce()
    const afterDisconnect = k6.getAutomationStatus()!
    expect(afterDisconnect.forceDoPorts.motor_m1?.enabled).toBe(false)
    expect(afterDisconnect.doPortValues.motor_m1).toBe(false)
    // Latched start toggle (SB1) is safely released on external PLC disconnect (zero-voltage reset)
    expect(afterDisconnect.sceneSnapshot.operatorControls.btn_start).toBe(false)
    expect(afterDisconnect.diPortValues.btn_start).toBe(false)
    await k6.disconnectExternalPlc(true)

    // 3. P1-4: Rebinding A-06 motor_m1 from Q0.0 -> DB1.DBX0.0 while built-in SoftPlc runs MUST keep M1 OFF
    k6.automation.setBuiltinPlcRunning(true)
    k6.automation.setOperatorControl('btn_start', true)
    for (let i = 0; i < 250; i++) k6.stepOnce()
    expect(k6.getAutomationStatus()!.doPortValues.motor_m1).toBe(true)

    const reboundMappings = projA06.ioMappings.map((m) =>
      m.portId === 'motor_m1' ? { ...m, plcAddress: 'DB1.DBX0.0' } : m,
    )
    k6.automation.setIoMappings(reboundMappings)
    for (let i = 0; i < 10; i++) k6.stepOnce()
    expect(k6.getAutomationStatus()!.doPortValues.motor_m1).toBe(false)

    // 4. P1-6: Exported Modbus & Mitsubishi ST templates use 10000 & 4000 analog full-scale (NOT 27648)
    const defA09 = getBenchmarkSceneDefinition('A-09')!
    const mbPkg = buildPlcOfflineTemplatePackage({
      sceneId: 'A-09',
      title: defA09.title,
      brand: 'MODBUS',
      targetProfile: 'PHYSICAL_PLC',
      modbusPreset: 'STANDARD',
      ports: defA09.ports,
      hmiBindings: defA09.hmiBindings,
      demoStSource: getOfflineTemplateStSource('A-09'),
    })
    expect(mbPkg.programFile.content).toContain('DINT#10000')
    expect(mbPkg.programFile.content).not.toContain('27648')

    const mitsuPkg = buildPlcOfflineTemplatePackage({
      sceneId: 'A-09',
      title: defA09.title,
      brand: 'MITSUBISHI',
      targetProfile: 'PHYSICAL_PLC',
      ports: defA09.ports,
      hmiBindings: defA09.hmiBindings,
      demoStSource: getOfflineTemplateStSource('A-09'),
    })
    expect(mitsuPkg.programFile.content).toContain('DINT#4000')
    expect(mitsuPkg.programFile.content).not.toContain('27648')

    // 5. P2-1: 'handshaking' state reports Sidecar ready & handshake actively in-progress
    const hsSteps = buildPlcConnectionStepDiagnostics({
      driver: 'SIEMENS_S7_TCP',
      plcConfig: { host: '192.168.0.1', port: 102, cycleIntervalMs: 20 },
      sidecarLaunch: { status: 'handshaking', port: 19005, arch: 'x64' },
      bridge: null,
    })
    expect(hsSteps.find((s) => s.id === 'sidecar')?.tone).toBe('ok')
    expect(hsSteps.find((s) => s.id === 'handshake')?.tone).toBe('active')

    // 6. P2-3: Rebase factory Siemens A-09 HMI project to Modbus -> HR211 & valid addresses
    const siemensHmi = createDefaultHmiProjectForScene('A-09', 'SIEMENS')
    const rebasedModbusHmi = rebaseHmiProjectForBrand('A-09', siemensHmi, 'MODBUS', 'STANDARD', true)
    const trendScreen = rebasedModbusHmi.screens.find((s) => s.id === 'trend')!
    const rpmTrend = trendScreen.widgets.find((w) => w.id === 'w_a09_t_rpm')!
    expect(rpmTrend.targetPlcAddress).toBe('HR211')
    expect(rpmTrend.label).toContain('HR211')
    expect(rpmTrend.label).not.toContain('MW42')
    for (const sc of rebasedModbusHmi.screens) {
      for (const w of sc.widgets) {
        if (w.targetPlcAddress) {
          expect(parsePlcAddress('MODBUS', w.targetPlcAddress).ok).toBe(true)
        }
      }
    }

    // 7. P2-4: Rebound extended DO C8192 is placed in Output terminal bank, never Input bank
    const slots = buildTerminalSlots(
      'MODBUS',
      'PHYSICAL_PLC',
      [{ plcAddress: 'C8192', direction: 'DO' }],
      'STANDARD',
      true,
    )
    expect(slots.outputs).toContain('C8192')
    expect(slots.inputs).not.toContain('C8192')

    // 8. UX-1: Loopback presentation says 本地环回, Generic Modbus without RUN coil uses ONLINE LED
    const mbOnlineNoRun = resolvePlcConnectionPresentation({
      driver: 'GENERIC_MODBUS_TCP',
      bridgeState: 'PlcRunSynced',
      rttUs: 5000,
      modbusRunCoilConfigured: false,
      isMockLoopback: true,
    })
    expect(mbOnlineNoRun.shortLed).toBe('ONLINE')
    expect(mbOnlineNoRun.label).toContain('本地环回')

    const s7Loopback = resolvePlcConnectionPresentation({
      driver: 'SIEMENS_PLCSIM',
      bridgeState: 'PlcRunSynced',
      rttUs: 1000,
      isMockLoopback: true,
    })
    expect(s7Loopback.shortLed).toBe('RUN')
    expect(s7Loopback.label).toContain('本地环回')
  })
})
