import { describe, expect, it } from 'vitest'
import {
  decodeIoCycleFrame,
  encodeIoCycleFrame,
  formatSidecarDiagnostic,
  UPI_AO_COUNT,
  UPI_DO_BYTES,
  WebSocketPlcBridgeAdapter,
  type IPlcBridgeAdapter,
  type PlcConnectionConfig,
  type SidecarConnectionEvent,
  type SidecarHandshakeConfig,
  type SidecarWebSocketLike,
} from '@plc-sim/core'
import { PlcBridgeSession } from '@plc-sim/sim-worker'
import {
  buildPlcConnectionStepDiagnostics,
  isLikelyLocalAddress,
  resolveFirstErrorDisplay,
} from './lib/plc-gateway-diagnostics'
import { resolveLiveSidecarTimingBudget } from './worker/sim-dispatch'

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

  it('reproduces the 2026-12-11 A-03 S7-1200 G1 NetToPLCSim incident: slow first cycle (>60ms) at 20ms interval syncs cleanly instead of freezing on previous_cycle_still_in_flight', async () => {
    const { session, freezeReasons } = createSessionHooks()
    let exchangeCount = 0
    const slowNetToPlcSimAdapter: IPlcBridgeAdapter = {
      state: 'PlcRunSynced',
      sessionEpoch: 0,
      async connect(config: SidecarHandshakeConfig): Promise<SidecarConnectionEvent> {
        return {
          sessionEpoch: config.sessionEpoch,
          state: 'PlcRunSynced',
          code: 'ok',
          handshakeDurationMs: 178.4,
        }
      },
      async exchangeIoCycle(frameBytes: Uint8Array) {
        exchangeCount += 1
        const req = decodeIoCycleFrame(frameBytes)
        // Cycle #1 simulates NetToPLCSim S7-1200 G1 cold-start (110ms > old 60ms bug);
        // subsequent steady cycles simulate ~35ms RTT (> 20ms interval).
        const delayMs = exchangeCount === 1 ? 110 : 35
        await new Promise((r) => setTimeout(r, delayMs))
        return encodeIoCycleFrame({
          sessionEpoch: req.sessionEpoch,
          tick: req.tick,
          bitPayload: new Uint8Array(UPI_DO_BYTES),
          analogPayload: new Int16Array(UPI_AO_COUNT),
        })
      },
      async syncHmiRegisters() {
        return null
      },
      async disconnect() {},
    }

    const timing = resolveLiveSidecarTimingBudget({
      driver: 'SIEMENS_PLCSIM',
      cycleIntervalMs: 20,
    })
    expect(timing.requestTimeoutMs).toBe(800)
    expect(timing.watchdogTimeoutMs).toBe(800)
    expect(timing.initialSyncWatchdogMs).toBe(2000)

    try {
      await session.connect(
        slowNetToPlcSimAdapter,
        {
          driver: 'SIEMENS_PLCSIM',
          host: '127.0.0.1',
          port: 102,
          rack: 0,
          slot: 1,
          plcsimVariant: 'S7_1200_G1_NETTOPLCSIM',
          cycleIntervalMs: 20,
          hmiBindings: [],
        },
        {
          autoStartLoop: true,
          watchdogTimeoutMs: timing.watchdogTimeoutMs,
          initialSyncWatchdogMs: timing.initialSyncWatchdogMs,
        },
      )

      // Wait until at least 3 cycles complete (~110ms + 35ms + 35ms + timer spacing)
      const deadline = performance.now() + 900
      while (session.getSnapshot().syncedCycleCount < 3 && performance.now() < deadline) {
        await new Promise((r) => setTimeout(r, 15))
      }

      const snap = session.getSnapshot()
      expect(snap.state).toBe('PlcRunSynced')
      expect(snap.diagnosticCode).toBe('ok')
      expect(snap.syncedCycleCount).toBeGreaterThanOrEqual(3)
      expect(snap.syncedRunCycleCount).toBeGreaterThanOrEqual(3)
      expect(snap.missedCycles).toBe(0)
      expect(snap.firstError).toBeUndefined()
      expect(snap.lastRttUs).toBeGreaterThan(20_000)
      expect(freezeReasons).toHaveLength(0)
    } finally {
      await session.disconnect(true)
    }
  })

  it('P1-2 & Diag-1: wall-clock watchdog freezes hung session, immediately sends session_freeze + closes WebSocket, and reports truthful copy', async () => {
    const { session, freezeReasons } = createSessionHooks()
    const sentTextMessages: string[] = []
    let closeCount = 0

    const createHungWs = (): SidecarWebSocketLike => {
      const ws: SidecarWebSocketLike = {
        readyState: 0,
        binaryType: 'arraybuffer',
        onopen: null,
        onmessage: null,
        onerror: null,
        onclose: null,
        send(data) {
          if (typeof data === 'string') {
            sentTextMessages.push(data)
            const parsed = JSON.parse(data) as { type?: string; sessionEpoch?: number }
            if (!parsed.type) {
              queueMicrotask(() => {
                ws.onmessage?.({
                  data: JSON.stringify({
                    sessionEpoch: parsed.sessionEpoch,
                    state: 'PlcRunSynced',
                    code: 'ok',
                  }),
                })
              })
            }
          }
          // Binary IO_CYCLE intentionally receives no reply (silent black-hole)
        },
        close() {
          closeCount += 1
          ;(ws as { readyState: number }).readyState = 3
        },
      }
      queueMicrotask(() => {
        ;(ws as { readyState: number }).readyState = 1
        ws.onopen?.({})
      })
      return ws
    }

    const wsAdapter = new WebSocketPlcBridgeAdapter({
      port: 62558,
      sessionTokenHex: 'b'.repeat(64),
      requestTimeoutMs: 120,
      createWebSocket: createHungWs,
      onConnectionEvent: (e) => session.applyConnectionEvent(e),
      onDisconnect: (reason) => session.handleTransportDisconnect(reason),
    })

    try {
      await session.connect(
        wsAdapter,
        { driver: 'SIEMENS_PLCSIM', host: '127.0.0.1', port: 102, cycleIntervalMs: 20, hmiBindings: [] },
        { autoStartLoop: true, watchdogTimeoutMs: 120, initialSyncWatchdogMs: 120 },
      )

      const deadline = performance.now() + 500
      while (session.getSnapshot().state !== 'DisconnectedFrozen' && performance.now() < deadline) {
        await new Promise((r) => setTimeout(r, 15))
      }

      const snap = session.getSnapshot()
      expect(snap.state).toBe('DisconnectedFrozen')
      expect(snap.diagnosticCode).toBe('watchdog_timeout_frozen')
      expect(snap.freezeCause).toBe('wall_clock_watchdog')
      expect(snap.watchdogTimeoutMs).toBe(120)
      expect(snap.diagnosticMessage).toContain('已超过 120 ms 看门狗上限未完成同步')
      expect(snap.diagnosticMessage).not.toContain('60 ms')
      expect(snap.diagnosticMessage).not.toContain('单轮周期')
      expect(freezeReasons).toEqual(['watchdog_timeout_frozen'])

      // P1-2: Freeze MUST immediately transmit session_freeze and close the WebSocket so Sidecar aborts writes
      expect(sentTextMessages.some((m) => m.includes('"type":"session_freeze"'))).toBe(true)
      expect(closeCount).toBeGreaterThanOrEqual(1)

      const steps = buildPlcConnectionStepDiagnostics({
        driver: 'SIEMENS_PLCSIM',
        plcConfig: { host: '127.0.0.1', port: 102, cycleIntervalMs: 20 },
        sidecarLaunch: { status: 'ready', port: 62558, arch: 'x64' },
        bridge: snap,
      })
      const cycleStep = steps.find((s) => s.id === 'cycle')
      expect(cycleStep?.summary).toContain('120 ms')
      expect(cycleStep?.summary).not.toContain('单周期超')
    } finally {
      await session.disconnect(true)
    }
  })

  it('P2-1 & P2-2: real WebSocketPlcBridgeAdapter honors initialSyncWatchdogMs past steady timeout even after STOP (BridgeReady) heartbeats', async () => {
    const { session, freezeReasons } = createSessionHooks()
    let cpuRunning = false
    let runIoCount = 0

    const createStopThenSlowRunWs = (): SidecarWebSocketLike => {
      const ws: SidecarWebSocketLike = {
        readyState: 0,
        binaryType: 'arraybuffer',
        onopen: null,
        onmessage: null,
        onerror: null,
        onclose: null,
        send(data) {
          if (typeof data === 'string') {
            const parsed = JSON.parse(data) as { type?: string; sessionEpoch?: number }
            if (!parsed.type) {
              queueMicrotask(() => {
                ws.onmessage?.({
                  data: JSON.stringify({
                    sessionEpoch: parsed.sessionEpoch,
                    state: 'BridgeReady',
                    code: 'plc_cpu_stopped',
                  }),
                })
              })
            }
            return
          }
          const reqBytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data)
          const req = decodeIoCycleFrame(reqBytes)
          if (!cpuRunning) {
            // Fast STOP heartbeat (~5ms)
            setTimeout(() => {
              if (ws.readyState !== 1) return
              ws.onmessage?.({
                data: encodeIoCycleFrame({
                  sessionEpoch: req.sessionEpoch,
                  tick: req.tick,
                  bitPayload: new Uint8Array(UPI_DO_BYTES),
                  analogPayload: new Int16Array(UPI_AO_COUNT),
                }),
              })
            }, 5)
            return
          }
          runIoCount += 1
          // First RUN cycle takes 180ms (> steady watchdog/requestTimeout 80ms, < initialSyncWatchdogMs 450ms)!
          const delayMs = runIoCount === 1 ? 180 : 20
          setTimeout(() => {
            if (ws.readyState !== 1) return
            if (runIoCount === 1) {
              ws.onmessage?.({
                data: JSON.stringify({
                  sessionEpoch: req.sessionEpoch,
                  state: 'PlcRunSynced',
                  code: 'ok',
                }),
              })
            }
            ws.onmessage?.({
              data: encodeIoCycleFrame({
                sessionEpoch: req.sessionEpoch,
                tick: req.tick,
                bitPayload: new Uint8Array(UPI_DO_BYTES),
                analogPayload: new Int16Array(UPI_AO_COUNT),
              }),
            })
          }, delayMs)
        },
        close() {
          ;(ws as { readyState: number }).readyState = 3
        },
      }
      queueMicrotask(() => {
        ;(ws as { readyState: number }).readyState = 1
        ws.onopen?.({})
      })
      return ws
    }

    const wsAdapter = new WebSocketPlcBridgeAdapter({
      port: 62559,
      sessionTokenHex: 'c'.repeat(64),
      requestTimeoutMs: 80,
      createWebSocket: createStopThenSlowRunWs,
      onConnectionEvent: (e) => session.applyConnectionEvent(e),
      onDisconnect: (reason) => session.handleTransportDisconnect(reason),
    })

    try {
      await session.connect(
        wsAdapter,
        { driver: 'SIEMENS_PLCSIM', host: '127.0.0.1', port: 102, cycleIntervalMs: 20, hmiBindings: [] },
        { autoStartLoop: true, watchdogTimeoutMs: 80, initialSyncWatchdogMs: 450 },
      )

      // 1. Complete several STOP (BridgeReady) heartbeats first
      const stopDeadline = performance.now() + 300
      while (session.getSnapshot().syncedCycleCount < 4 && performance.now() < stopDeadline) {
        await new Promise((r) => setTimeout(r, 15))
      }
      expect(session.getSnapshot().state).toBe('BridgeReady')
      expect(session.getSnapshot().syncedCycleCount).toBeGreaterThanOrEqual(4)
      expect(session.getSnapshot().syncedRunCycleCount).toBe(0)
      expect(session.getSnapshot().watchdogTimeoutMs).toBe(450) // Initial RUN warm-up still intact!

      // 2. Flip PLC to RUN -> first RUN cycle takes 180ms (> 80ms steady timeout) and MUST succeed!
      cpuRunning = true
      const runDeadline = performance.now() + 900
      while ((session.getSnapshot().syncedRunCycleCount ?? 0) < 2 && performance.now() < runDeadline) {
        await new Promise((r) => setTimeout(r, 15))
      }

      const snap = session.getSnapshot()
      expect(snap.state).toBe('PlcRunSynced')
      expect(snap.syncedRunCycleCount).toBeGreaterThanOrEqual(2)
      expect(snap.watchdogTimeoutMs).toBe(80) // Tightened to steady watchdog after first RUN sync!
      expect(snap.missedCycles).toBe(0)
      expect(freezeReasons).toHaveLength(0)
    } finally {
      await session.disconnect(true)
    }
  })

  it('P2-4: WebSocketPlcBridgeAdapter discards stale late IO_CYCLE replies even when kernel tick is frozen by setPaused(true)', async () => {
    const sentFrames: Uint8Array[] = []
    let fakeWsRef: SidecarWebSocketLike | null = null

    const createFakeWs = (): SidecarWebSocketLike => {
      const ws: SidecarWebSocketLike = {
        readyState: 0,
        binaryType: 'arraybuffer',
        onopen: null,
        onmessage: null,
        onerror: null,
        onclose: null,
        send(data) {
          if (typeof data === 'string') {
            const cfg = JSON.parse(data) as { type?: string; sessionEpoch?: number }
            if (!cfg.type) {
              queueMicrotask(() => {
                ws.onmessage?.({
                  data: JSON.stringify({
                    sessionEpoch: cfg.sessionEpoch,
                    state: 'PlcRunSynced',
                    code: 'ok',
                  }),
                })
              })
            }
            return
          }
          sentFrames.push(data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data))
        },
        close() {
          ;(ws as { readyState: number }).readyState = 3
        },
      }
      fakeWsRef = ws
      queueMicrotask(() => {
        ;(ws as { readyState: number }).readyState = 1
        ws.onopen?.({})
      })
      return ws
    }

    const adapter = new WebSocketPlcBridgeAdapter({
      port: 12345,
      sessionTokenHex: 'a'.repeat(64),
      requestTimeoutMs: 35,
      createWebSocket: createFakeWs,
    })

    const evt = await adapter.connect({
      driver: 'SIEMENS_PLCSIM',
      sessionEpoch: 2,
      cycleIntervalMs: 20,
    })
    expect(evt.state).toBe('PlcRunSynced')

    // 1. Send req #1 with tick=42 (kernel paused!) and allow it to time out
    const req1 = encodeIoCycleFrame({
      sessionEpoch: 2,
      tick: 42,
      bitPayload: new Uint8Array(UPI_DO_BYTES),
      analogPayload: new Int16Array(UPI_AO_COUNT),
    })
    await expect(adapter.exchangeIoCycle(req1)).rejects.toThrow('sidecar_io_cycle_timeout(35ms)')

    // 2. Send req #2 with the EXACT SAME frozen tick=42 (setPaused(true)!)
    const req2 = encodeIoCycleFrame({
      sessionEpoch: 2,
      tick: 42,
      bitPayload: new Uint8Array(UPI_DO_BYTES),
      analogPayload: new Int16Array(UPI_AO_COUNT),
    })
    const pending2 = adapter.exchangeIoCycle(req2)

    expect(sentFrames).toHaveLength(2)
    const wireSeq1 = decodeIoCycleFrame(sentFrames[0]!).tick
    const wireSeq2 = decodeIoCycleFrame(sentFrames[1]!).tick
    expect(wireSeq2).not.toBe(wireSeq1)

    const staleDo = new Uint8Array(UPI_DO_BYTES)
    staleDo[0] = 0x01
    const freshDo = new Uint8Array(UPI_DO_BYTES)
    freshDo[0] = 0x02

    // Sidecar echoes req #1's wireSeq late, followed by req #2's wireSeq
    fakeWsRef!.onmessage?.({
      data: encodeIoCycleFrame({
        sessionEpoch: 2,
        tick: wireSeq1,
        bitPayload: staleDo,
        analogPayload: new Int16Array(UPI_AO_COUNT),
      }),
    })
    fakeWsRef!.onmessage?.({
      data: encodeIoCycleFrame({
        sessionEpoch: 2,
        tick: wireSeq2,
        bitPayload: freshDo,
        analogPayload: new Int16Array(UPI_AO_COUNT),
      }),
    })

    const replyBytes = await pending2
    expect(replyBytes).not.toBeNull()
    const decoded = decodeIoCycleFrame(replyBytes!)
    // Restores caller's original kernel tick (42) while rejecting stale DO=0x01!
    expect(decoded.tick).toBe(42)
    expect(decoded.bitPayload[0]).toBe(0x02)

    await adapter.disconnect()
  })

  it('Diag-1 & Diag-2: preserves firstError after transient cycle recovery and formats actual cumulative freeze duration', async () => {
    const { session } = createSessionHooks()
    let calls = 0
    const transientAdapter: IPlcBridgeAdapter = {
      state: 'PlcRunSynced',
      sessionEpoch: 0,
      async connect(config: SidecarHandshakeConfig): Promise<SidecarConnectionEvent> {
        return { sessionEpoch: config.sessionEpoch, state: 'PlcRunSynced', code: 'ok' }
      },
      async exchangeIoCycle(frameBytes: Uint8Array) {
        calls += 1
        if (calls === 1) {
          throw new Error('sidecar_io_cycle_timeout(500ms)')
        }
        const req = decodeIoCycleFrame(frameBytes)
        return encodeIoCycleFrame({
          sessionEpoch: req.sessionEpoch,
          tick: req.tick,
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
      transientAdapter,
      { driver: 'SIEMENS_S7_TCP', host: '192.168.0.1', port: 102, cycleIntervalMs: 20, hmiBindings: [] },
      { autoStartLoop: false },
    )

    expect(await session.exchangeCycleOnce(false)).toBe(false)
    expect(session.getSnapshot().missedCycles).toBe(1)
    expect(session.getSnapshot().firstError?.rawError).toBe('sidecar_io_cycle_timeout(500ms)')

    // Next cycle recovers cleanly -> missedCycles resets, but firstError MUST stay preserved per pitfalls.md
    expect(await session.exchangeCycleOnce(false)).toBe(true)
    const recovered = session.getSnapshot()
    expect(recovered.state).toBe('PlcRunSynced')
    expect(recovered.missedCycles).toBe(0)
    expect(recovered.firstError?.rawError).toBe('sidecar_io_cycle_timeout(500ms)')

    // Consecutive-miss freeze diagnostic formats actual elapsed ms instead of misleading 3 * 20ms = 60ms
    const msg = formatSidecarDiagnostic({
      code: 'watchdog_timeout_frozen',
      freezeCause: 'consecutive_missed_cycles',
      missedCycles: 3,
      cycleIntervalMs: 20,
      watchdogTimeoutMs: 500,
      freezeElapsedMs: 1820,
      rawError: 'sidecar_io_cycle_timeout(600ms)',
    })
    expect(msg).toContain('1820 ms')
    expect(msg).not.toContain('60 ms')
  })

  it('resolveLiveSidecarTimingBudget enforces confirmed steady-state and initial-RUN budgets', () => {
    const lan20 = resolveLiveSidecarTimingBudget({ driver: 'SIEMENS_S7_TCP', cycleIntervalMs: 20 })
    expect(lan20.watchdogTimeoutMs).toBe(500)
    expect(lan20.requestTimeoutMs).toBe(500)
    expect(lan20.initialSyncWatchdogMs).toBe(1500)

    const lan100 = resolveLiveSidecarTimingBudget({ driver: 'SIEMENS_S7_TCP', cycleIntervalMs: 100 })
    expect(lan100.watchdogTimeoutMs).toBe(600)
    expect(lan100.requestTimeoutMs).toBe(600)
    expect(lan100.initialSyncWatchdogMs).toBe(1500)

    const sim20 = resolveLiveSidecarTimingBudget({ driver: 'SIEMENS_PLCSIM', cycleIntervalMs: 20 })
    expect(sim20.watchdogTimeoutMs).toBe(800)
    expect(sim20.requestTimeoutMs).toBe(800)
    expect(sim20.initialSyncWatchdogMs).toBe(2000)

    const sim50 = resolveLiveSidecarTimingBudget({ driver: 'MITSUBISHI_GX_SIM2', cycleIntervalMs: 50 })
    expect(sim50.watchdogTimeoutMs).toBe(800)
    expect(sim50.requestTimeoutMs).toBe(800)
    expect(sim50.initialSyncWatchdogMs).toBe(2000)
  })
})
