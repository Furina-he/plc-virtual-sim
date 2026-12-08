import { describe, expect, it } from 'vitest'
import {
  encodeIoCycleFrame,
  formatSidecarDiagnostic,
  UPI_AO_COUNT,
  UPI_DO_BYTES,
  type IPlcBridgeAdapter,
  type PlcConnectionConfig,
  type SidecarConnectionEvent,
  type SidecarHandshakeConfig,
} from '@plc-sim/core'
import { PlcBridgeSession } from '@plc-sim/sim-worker'
import {
  buildPlcConnectionStepDiagnostics,
  isLikelyLocalAddress,
  resolveFirstErrorDisplay,
} from './lib/plc-gateway-diagnostics'

function createSessionHooks() {
  const freezeReasons: string[] = []
  const session = new PlcBridgeSession({
    readOutgoingIo: () => ({
      tick: 1,
      diBytes: new Uint8Array(UPI_DO_BYTES),
      aiValues: new Int16Array(UPI_AO_COUNT),
    }),
    applyIncomingIo: () => {},
    drainOutgoingHmiDeltas: () => [],
    applyIncomingHmiDeltas: () => {},
    onFreezeOutputs: (reason) => freezeReasons.push(reason),
  })
  return { session, freezeReasons }
}

describe('S7-1214C G1 NetToPLCSim & Staged Connection Diagnostics', () => {
  it('distinguishes transport disconnect from consecutive missed cycles and never fabricates missedCycles=3', async () => {
    const { session, freezeReasons } = createSessionHooks()
    const adapter: IPlcBridgeAdapter = {
      state: 'PlcRunSynced',
      sessionEpoch: 0,
      async connect(config: SidecarHandshakeConfig): Promise<SidecarConnectionEvent> {
        return {
          sessionEpoch: config.sessionEpoch,
          state: 'PlcRunSynced',
          code: 'ok',
          handshakeDurationMs: 12.4,
        }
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
      async disconnect() {},
    }

    await session.connect(
      adapter,
      { driver: 'SIEMENS_PLCSIM', host: '127.0.0.1', port: 102, cycleIntervalMs: 20 },
      { autoStartLoop: false },
    )
    expect(await session.exchangeCycleOnce(false)).toBe(true)

    session.handleTransportDisconnect('sidecar_ws_closed(code=1006)')
    const snap = session.getSnapshot()
    expect(snap.state).toBe('DisconnectedFrozen')
    expect(snap.diagnosticCode).toBe('transport_disconnected')
    expect(snap.freezeCause).toBe('transport_disconnect')
    expect(snap.missedCycles).toBe(0)
    expect(snap.failureStage).toBe('transport')
    expect(snap.firstError?.stage).toBe('transport')
    expect(snap.firstError?.rawError).toBe('sidecar_ws_closed(code=1006)')
    expect(snap.diagnosticMessage).toContain('传输链路已中断')
    expect(snap.diagnosticMessage).toContain('sidecar_ws_closed(code=1006)')
    expect(snap.diagnosticMessage).not.toContain('连续 3 周期')
    expect(freezeReasons).toEqual(['transport_disconnected'])
  })

  it('tracks genuine consecutive missed cycles (1 -> 2 -> 3) and preserves the first underlying timeout error', async () => {
    const { session } = createSessionHooks()
    let callCount = 0
    const timeoutAdapter: IPlcBridgeAdapter = {
      state: 'PlcRunSynced',
      sessionEpoch: 0,
      async connect(config: SidecarHandshakeConfig): Promise<SidecarConnectionEvent> {
        return { sessionEpoch: config.sessionEpoch, state: 'PlcRunSynced', code: 'ok' }
      },
      async exchangeIoCycle() {
        callCount += 1
        throw new Error(`sidecar_io_cycle_timeout(45ms)#${callCount}`)
      },
      async syncHmiRegisters() {
        return null
      },
      async disconnect() {},
    }

    await session.connect(
      timeoutAdapter,
      { driver: 'SIEMENS_PLCSIM', host: '127.0.0.1', port: 102, cycleIntervalMs: 20 },
      { autoStartLoop: false },
    )

    expect(await session.exchangeCycleOnce(false)).toBe(false)
    expect(session.getSnapshot().missedCycles).toBe(1)
    expect(session.getSnapshot().state).toBe('PlcRunSynced')
    expect(session.getSnapshot().firstError?.rawError).toBe('sidecar_io_cycle_timeout(45ms)#1')

    expect(await session.exchangeCycleOnce(false)).toBe(false)
    expect(session.getSnapshot().missedCycles).toBe(2)

    expect(await session.exchangeCycleOnce(false)).toBe(false)
    const frozen = session.getSnapshot()
    expect(frozen.state).toBe('DisconnectedFrozen')
    expect(frozen.diagnosticCode).toBe('watchdog_timeout_frozen')
    expect(frozen.freezeCause).toBe('consecutive_missed_cycles')
    expect(frozen.missedCycles).toBe(3)
    expect(frozen.failureStage).toBe('io_cycle_sync')
    // Must keep the FIRST error (#1), not overwrite with #3
    expect(frozen.firstError?.rawError).toBe('sidecar_io_cycle_timeout(45ms)#1')
  })

  it('never overwrites an earlier driver exception when the WebSocket subsequently closes', async () => {
    const { session } = createSessionHooks()
    const adapter: IPlcBridgeAdapter = {
      state: 'PlcRunSynced',
      sessionEpoch: 0,
      async connect(config: SidecarHandshakeConfig): Promise<SidecarConnectionEvent> {
        return { sessionEpoch: config.sessionEpoch, state: 'PlcRunSynced', code: 'ok' }
      },
      async exchangeIoCycle() {
        return null
      },
      async syncHmiRegisters() {
        return null
      },
      async disconnect() {},
    }

    await session.connect(
      adapter,
      { driver: 'SIEMENS_PLCSIM', host: '127.0.0.1', port: 102, cycleIntervalMs: 20 },
      { autoStartLoop: false },
    )

    // Sidecar pushes real S7 driver exception first
    session.applyConnectionEvent({
      sessionEpoch: session.currentEpoch,
      state: 'DisconnectedFrozen',
      code: 'connection_failed',
      failureStage: 'io_cycle_sync',
      rawError: 'PlcException: S7 write rejected (check PUT/GET permission)',
      detail: 'PlcException: S7 write rejected (check PUT/GET permission)',
    })

    // Cascading socket close arrives right afterwards -> MUST NOT overwrite root cause
    session.handleTransportDisconnect('sidecar_ws_closed(code=1006)')

    const snap = session.getSnapshot()
    expect(snap.state).toBe('DisconnectedFrozen')
    expect(snap.diagnosticCode).toBe('connection_failed')
    expect(snap.freezeCause).toBe('driver_error')
    expect(snap.failureStage).toBe('io_cycle_sync')
    expect(snap.missedCycles).toBe(0)
    expect(snap.firstError?.rawError).toBe(
      'PlcException: S7 write rejected (check PUT/GET permission)',
    )
  })

  it('retains s7_read_status_failed diagnostics while honestly waiting in BridgeReady', async () => {
    const { session } = createSessionHooks()
    const adapter: IPlcBridgeAdapter = {
      state: 'BridgeReady',
      sessionEpoch: 0,
      async connect(config: SidecarHandshakeConfig): Promise<SidecarConnectionEvent> {
        return {
          sessionEpoch: config.sessionEpoch,
          state: 'BridgeReady',
          code: 'plc_cpu_stopped',
          failureStage: 'cpu_status_poll',
          rawError: 's7_read_status_failed: PlcException: WrongNumberOfBytes',
          detail: 'S7 握手已通，但读取 CPU 运行状态失败',
          handshakeDurationMs: 18.5,
        }
      },
      async exchangeIoCycle() {
        return null
      },
      async syncHmiRegisters() {
        return null
      },
      async disconnect() {},
    }

    await session.connect(
      adapter,
      { driver: 'SIEMENS_PLCSIM', host: '127.0.0.1', port: 102, cycleIntervalMs: 20 },
      { autoStartLoop: false },
    )

    const snap = session.getSnapshot()
    expect(snap.state).toBe('BridgeReady')
    expect(snap.diagnosticCode).toBe('plc_cpu_stopped')
    expect(snap.handshakeDurationMs).toBe(18.5)
    expect(snap.firstError?.stage).toBe('cpu_status_poll')
    expect(snap.firstError?.rawError).toContain('s7_read_status_failed')
    expect(snap.diagnosticMessage).toContain('PUT/GET')
  })

  it('reproduces the 2026-12-08 field scenario: flags non-local 192.168.0.1 and S7DOS on port 102 in staged UI diagnostics', () => {
    const plcConfig: PlcConnectionConfig = {
      host: '192.168.0.1',
      port: 102,
      rack: 0,
      slot: 1,
      plcsimVariant: 'S7_1200_G1_NETTOPLCSIM',
      cycleIntervalMs: 20,
    }

    expect(isLikelyLocalAddress('192.168.0.1', ['127.0.0.1', '192.168.0.3'])).toBe(false)
    expect(isLikelyLocalAddress('192.168.0.3', ['127.0.0.1', '192.168.0.3'])).toBe(true)
    expect(isLikelyLocalAddress('127.0.0.1', ['127.0.0.1', '192.168.0.3'])).toBe(true)

    const steps = buildPlcConnectionStepDiagnostics({
      driver: 'SIEMENS_PLCSIM',
      plcConfig,
      sidecarLaunch: { status: 'ready', port: 63539, arch: 'x64' },
      envProbe: {
        status: 'ready',
        report: {
          arch: 'x64',
          processArchitecture: 'X64',
          osDescription: 'Windows 11',
          dotnetVersion: '.NET 10.0',
          isElevated: false,
          isMockEnv: false,
          plcSimAdvancedApiFound: false,
          mxComponentV5X64Registered: false,
          mxComponentV4X86Registered: false,
          localhostPort102Listening: true,
          port102OwnerKind: 's7dos',
          port102OwnerProcessName: 's7oiehsx64',
          port102OwnerPid: 7080,
          port102ServiceHint: 'S7DOS Help Service',
          netToPlcSimRunning: false,
          plcSimProcessRunning: true,
          localIpv4Addresses: ['127.0.0.1', '192.168.0.3'],
          timestampIso: '2026-12-08T12:13:39.000Z',
        },
      },
      bridge: {
        driver: 'SIEMENS_PLCSIM',
        state: 'Configured',
        sessionEpoch: 2,
        diagnosticCode: 'nettoplcsim_non_local_host',
        diagnosticDetail: '当前填写的 192.168.0.1 不是本机监听地址',
        diagnosticMessage: formatSidecarDiagnostic({ code: 'nettoplcsim_non_local_host' }),
        requiresAdminForPortRelease: true,
        missedCycles: 0,
        lastRttUs: 0,
        p95RttUs: 0,
        lastExchangeTick: 0,
        syncedCycleCount: 0,
        currentStage: 'bridge_check',
        failureStage: 'bridge_check',
        freezeCause: 'none',
        firstError: {
          stage: 'bridge_check',
          code: 'nettoplcsim_non_local_host',
          rawError: 'non_local_g1_host:192.168.0.1',
          timestampIso: '2026-12-08T12:13:40.000Z',
        },
      },
    })

    expect(steps.map((s) => s.id)).toEqual(['sidecar', 'bridge', 'handshake', 'cycle'])
    expect(steps[0]?.tone).toBe('ok')
    expect(steps[0]?.summary).toContain('63539')
    expect(steps[1]?.label).toBe('NetToPLCSim')
    expect(steps[1]?.tone).toBe('err')
    expect(steps[1]?.summary).toContain('192.168.0.1 非本机监听地址')
    expect(steps[1]?.detail).toContain('s7oiehsx64')
    expect(steps[2]?.label).toBe('S7 握手')
    expect(steps[2]?.summary).toContain('未进入')
    expect(steps[3]?.summary).toBe('未启动')

    // Once user switches IP to 127.0.0.1, step 2 immediately exposes S7DOS occupation vs NetToPLCSim
    const stepsLocal = buildPlcConnectionStepDiagnostics({
      driver: 'SIEMENS_PLCSIM',
      plcConfig: { ...plcConfig, host: '127.0.0.1' },
      sidecarLaunch: { status: 'ready', port: 63539, arch: 'x64' },
      envProbe: {
        status: 'ready',
        report: {
          arch: 'x64',
          processArchitecture: 'X64',
          osDescription: 'Windows 11',
          dotnetVersion: '.NET 10.0',
          isElevated: false,
          isMockEnv: false,
          plcSimAdvancedApiFound: false,
          mxComponentV5X64Registered: false,
          mxComponentV4X86Registered: false,
          localhostPort102Listening: true,
          port102OwnerKind: 's7dos',
          port102OwnerProcessName: 's7oiehsx64',
          port102OwnerPid: 7080,
          port102ServiceHint: 'S7DOS Help Service',
          netToPlcSimRunning: false,
          plcSimProcessRunning: true,
          localIpv4Addresses: ['127.0.0.1', '192.168.0.3'],
          timestampIso: '2026-12-08T12:13:39.000Z',
        },
      },
    })
    expect(stepsLocal[1]?.tone).toBe('err')
    expect(stepsLocal[1]?.summary).toContain('S7DOS 占用')
    expect(stepsLocal[1]?.detail).toContain('s7oiehsx64')
    expect(stepsLocal[1]?.detail).toContain('PID 7080')
    expect(stepsLocal[1]?.detail).toContain('S7-PLCSIM')

    const firstErr = resolveFirstErrorDisplay({
      sidecarLaunch: {
        status: 'failed',
        errorCode: 'sidecar_binary_missing',
        errorMessage: '未找到本地 Sidecar 可执行文件',
      },
    })
    expect(firstErr?.stage).toBe('sidecar_start')
    expect(firstErr?.code).toBe('sidecar_binary_missing')
  })
})
