import { createHash, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { describe, expect, it } from 'vitest'
import {
  encodeIoCycleFrame,
  getBit,
  LoopbackMockPlcAdapter,
  setBit,
  UPI_AO_COUNT,
  UPI_DO_BYTES,
  UPI_STATUS_DISCONNECTED_FROZEN,
  UPI_STATUS_EXTERNAL_PLC_LOCKED_1X,
  WebSocketPlcBridgeAdapter,
  type IPlcBridgeAdapter,
  type SidecarConnectionEvent,
  type SidecarHandshakeConfig,
} from '@plc-sim/core'
import {
  BENCHMARK_AUTOMATION_SCENE_IDS,
  SimKernel,
  type BenchmarkAutomationSceneId,
} from './index'

/**
 * Minimal zero-dependency RFC 6455 loopback mock WebSocket Sidecar server running strictly
 * on 127.0.0.1:0 with 32-byte token auth (HTTP 403 on mismatch) and binary 0x01/0x02 framing.
 * Used exclusively to verify AC-4 real socket latency p95 <= 25ms and sudden-crash <= 60ms freeze.
 */
function startLoopbackMockWsSidecar(tokenHex: string, adapter: LoopbackMockPlcAdapter): Promise<{
  readonly port: number
  readonly killClientsNow: () => void
  readonly closeHard: () => Promise<void>
}> {
  const sockets = new Set<Duplex>()

  const buildWsFrame = (opcode: number, payload: Buffer): Buffer => {
    const len = payload.length
    let header: Buffer
    if (len < 126) {
      header = Buffer.from([0x80 | opcode, len])
    } else if (len < 65536) {
      header = Buffer.alloc(4)
      header[0] = 0x80 | opcode
      header[1] = 126
      header.writeUInt16BE(len, 2)
    } else {
      header = Buffer.alloc(10)
      header[0] = 0x80 | opcode
      header[1] = 127
      header.writeBigUInt64BE(BigInt(len), 2)
    }
    return Buffer.concat([header, payload])
  }

  const server: Server = createServer((_req, res) => {
    res.statusCode = 400
    res.end('WebSocket required')
  })

  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const provided = (req.headers['x-session-token'] as string | undefined) ?? url.searchParams.get('token')
    if (provided?.toLowerCase() !== tokenHex.toLowerCase()) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      socket.destroy()
      return
    }

    const key = req.headers['sec-websocket-key']
    if (typeof key !== 'string') {
      socket.destroy()
      return
    }
    const accept = createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64')

    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    )
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))

    let buffer = Buffer.alloc(0)
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk])
      while (buffer.length >= 2) {
        const opcode = buffer[0]! & 0x0f
        const masked = (buffer[1]! & 0x80) !== 0
        let payloadLen = buffer[1]! & 0x7f
        let offset = 2
        if (payloadLen === 126) {
          if (buffer.length < 4) return
          payloadLen = buffer.readUInt16BE(2)
          offset = 4
        } else if (payloadLen === 127) {
          if (buffer.length < 10) return
          payloadLen = Number(buffer.readBigUInt64BE(2))
          offset = 10
        }
        const maskLen = masked ? 4 : 0
        if (buffer.length < offset + maskLen + payloadLen) return

        const maskKey = masked ? buffer.subarray(offset, offset + 4) : null
        offset += maskLen
        const payload = Buffer.from(buffer.subarray(offset, offset + payloadLen))
        buffer = buffer.subarray(offset + payloadLen)

        if (maskKey) {
          for (let i = 0; i < payload.length; i++) {
            payload[i] = payload[i]! ^ maskKey[i & 3]!
          }
        }

        if (opcode === 0x08) {
          socket.end()
          return
        }
        if (opcode === 0x01) {
          const cfg = JSON.parse(payload.toString('utf8')) as SidecarHandshakeConfig
          void adapter.connect(cfg).then((evt) => {
            if (!socket.destroyed) {
              socket.write(buildWsFrame(0x01, Buffer.from(JSON.stringify(evt), 'utf8')))
            }
          })
        } else if (opcode === 0x02) {
          const frameType = payload[0]
          const u8 = new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength)
          if (frameType === 0x01) {
            void adapter.exchangeIoCycle(u8).then((reply) => {
              if (reply && !socket.destroyed) {
                socket.write(buildWsFrame(0x02, Buffer.from(reply)))
              }
            })
          } else if (frameType === 0x02) {
            void adapter.syncHmiRegisters(u8).then((reply) => {
              if (reply && !socket.destroyed) {
                socket.write(buildWsFrame(0x02, Buffer.from(reply)))
              }
            })
          }
        }
      }
    })
  })

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      resolve({
        port,
        killClientsNow: () => {
          for (const s of sockets) {
            s.destroy()
          }
          sockets.clear()
        },
        closeHard: async () => {
          for (const s of sockets) {
            s.destroy()
          }
          sockets.clear()
          server.closeAllConnections?.()
          await new Promise<void>((done) => server.close(() => done()))
        },
      })
    })
  })
}

describe('P3 Benchmark Automation Scenes, Free I/O, Built-in ST & External PLC Gateway', () => {
  it('AC-3 (batch 6/20): runs all 6 P3 benchmark scenes with built-in ST demos through >=1 full cycle with zero safety alarms', () => {
    const p3BatchSceneIds = ['A-01', 'A-03', 'A-04', 'A-06', 'A-09', 'A-10'] as const
    const stepBudgetByScene: Record<(typeof p3BatchSceneIds)[number], number> = {
      'A-01': 450, // 4.5s -> 0..9..0 complete digit cycle (300ms per digit)
      'A-03': 500, // 5.0s -> EW green/yellow/all-red + NS green/yellow/all-red -> cycle >= 1
      'A-04': 1000, // 10.0s -> genuine full fill-to-S1 + drain-below-S2 cycle
      'A-06': 700, // 7.0s -> reverse startup M4->M1 + feeder -> workpiece delivered off M4
      'A-09': 450, // 4.5s -> demo auto FWD -> stop -> REV complete cycle
      'A-10': 450, // 4.5s -> demo auto 1->3->5->7->0 ladder multi-speed cycle
    }

    for (const sceneId of p3BatchSceneIds) {
      const kernel = new SimKernel()
      kernel.loadAutomationScene(sceneId, {
        brand: 'SIEMENS',
        targetProfile: 'SIMULATOR',
        wiringMode: 'SOFT_IO_MAPPING',
        autoStartBuiltinDemo: true,
      })

      const steps = stepBudgetByScene[sceneId]
      for (let i = 0; i < steps; i++) {
        kernel.stepOnce()
      }

      const status = kernel.getAutomationStatus()
      expect(status, `${sceneId} status must exist`).not.toBeNull()
      expect(
        status!.sceneSnapshot.metrics.completedCycles,
        `${sceneId} must complete >= 1 full craft cycle within ${steps} ticks`,
      ).toBeGreaterThanOrEqual(1)
      expect(
        status!.sceneSnapshot.safety.activeAlarms,
        `${sceneId} must have zero active safety alarms`,
      ).toHaveLength(0)
      expect(
        status!.sceneSnapshot.safety.totalTriggeredCount,
        `${sceneId} must have zero triggered safety alarms throughout cycle`,
      ).toBe(0)
    }
  })

  it('AC-2: free rebinding A-06 motor M1 from Q0.0 to Q2.5 ignores Q0.0 and responds exclusively to Q2.5', () => {
    const kernel = new SimKernel()
    kernel.loadAutomationScene('A-06', {
      brand: 'SIEMENS',
      targetProfile: 'SIMULATOR',
      wiringMode: 'SOFT_IO_MAPPING',
      autoStartBuiltinDemo: false,
    })

    // Rebind motor_m1 from default Q0.0 -> Q2.5
    const current = kernel.automation.getIoMappings()
    const rebound = current.map((m) =>
      m.portId === 'motor_m1' ? { ...m, plcAddress: 'Q2.5' } : m,
    )
    expect(kernel.automation.setIoMappings(rebound).ok).toBe(true)

    // Case 1: PLC sets ONLY Q0.0 = 1 (bit 0 = 1, Q2.5 = 0) -> M1 MUST remain stopped
    const doOnlyQ00 = new Uint8Array(UPI_DO_BYTES)
    setBit(doOnlyQ00, 0, true) // Q0.0
    kernel.automation.applyExternalPlcOutputs(doOnlyQ00, new Int16Array(UPI_AO_COUNT))
    kernel.stepOnce()
    const snap1 = kernel.getAutomationStatus()!.sceneSnapshot
    expect(snap1.conveyors.find((c) => c.id === 'conveyor_m1')?.running).toBe(false)

    // Case 2: PLC sets Q2.5 = 1 (bit 2*8 + 5 = 21) -> M1 MUST start running
    const doQ25 = new Uint8Array(UPI_DO_BYTES)
    setBit(doQ25, 2 * 8 + 5, true) // Q2.5
    kernel.automation.applyExternalPlcOutputs(doQ25, new Int16Array(UPI_AO_COUNT))
    kernel.stepOnce()
    const snap2 = kernel.getAutomationStatus()!.sceneSnapshot
    expect(snap2.conveyors.find((c) => c.id === 'conveyor_m1')?.running).toBe(true)
  })

  it('AC-3 safety fault injections trigger accurate SafetyRuleMonitor alarms for A-03, A-04, A-06, A-09, A-10', () => {
    // 1. A-03: dual green collision
    const k3 = new SimKernel()
    k3.loadAutomationScene('A-03', { autoStartBuiltinDemo: false })
    const doA03 = new Uint8Array(UPI_DO_BYTES)
    setBit(doA03, 2, true) // ew_green = Q0.2
    setBit(doA03, 5, true) // ns_green = Q0.5
    k3.automation.applyExternalPlcOutputs(doA03, new Int16Array(UPI_AO_COUNT))
    k3.stepOnce()
    expect(
      k3.getAutomationStatus()!.sceneSnapshot.safety.activeAlarms.some(
        (a) => a.ruleId === 'traffic_dual_green_collision',
      ),
    ).toBe(true)

    // 2. A-04: pump dry-run overheat when pool < S4
    const k4 = new SimKernel()
    k4.loadAutomationScene('A-04', { autoStartBuiltinDemo: false })
    k4.automation.setOperatorControl('force_pool_dry', true)
    const doA04 = new Uint8Array(UPI_DO_BYTES)
    setBit(doA04, 0, true) // pump_motor = Q0.0
    k4.automation.applyExternalPlcOutputs(doA04, new Int16Array(UPI_AO_COUNT))
    k4.stepOnce()
    expect(
      k4.getAutomationStatus()!.sceneSnapshot.safety.activeAlarms.some(
        (a) => a.ruleId === 'pump_dry_run_overheat',
      ),
    ).toBe(true)

    // 3. A-06: upstream M1 running while downstream M2 stopped -> pileup/sequence alarm
    const k6 = new SimKernel()
    k6.loadAutomationScene('A-06', { autoStartBuiltinDemo: false })
    const doA06 = new Uint8Array(UPI_DO_BYTES)
    setBit(doA06, 0, true) // motor_m1 = Q0.0 ON, motor_m2 = Q0.1 OFF
    k6.automation.applyExternalPlcOutputs(doA06, new Int16Array(UPI_AO_COUNT))
    k6.stepOnce()
    expect(
      k6.getAutomationStatus()!.sceneSnapshot.safety.activeAlarms.some(
        (a) => a.ruleId === 'conveyor_pileup_overflow',
      ),
    ).toBe(true)

    // 4. A-09: STF & STR simultaneously high -> interlock conflict
    const k9 = new SimKernel()
    k9.loadAutomationScene('A-09', { autoStartBuiltinDemo: false })
    const doA09 = new Uint8Array(UPI_DO_BYTES)
    setBit(doA09, 0, true) // vfd_stf
    setBit(doA09, 1, true) // vfd_str
    k9.automation.applyExternalPlcOutputs(doA09, new Int16Array(UPI_AO_COUNT))
    k9.stepOnce()
    expect(
      k9.getAutomationStatus()!.sceneSnapshot.safety.activeAlarms.some(
        (a) => a.ruleId === 'vfd_fwd_rev_interlock_conflict',
      ),
    ).toBe(true)

    // 5. A-10: E-stop pressed while STF remains high -> estop violation
    const k10 = new SimKernel()
    k10.loadAutomationScene('A-10', { autoStartBuiltinDemo: false })
    k10.automation.setOperatorControl('btn_estop', true)
    const doA10 = new Uint8Array(UPI_DO_BYTES)
    setBit(doA10, 0, true) // vfd_stf
    k10.automation.applyExternalPlcOutputs(doA10, new Int16Array(UPI_AO_COUNT))
    k10.stepOnce()
    expect(
      k10.getAutomationStatus()!.sceneSnapshot.safety.activeAlarms.some(
        (a) => a.ruleId === 'estop_run_violation',
      ),
    ).toBe(true)
  })

  it('AC-6: enforces FULL_CABINET_WIRING read-only single source of truth against manual 2D I/O writes', () => {
    const kernel = new SimKernel()
    kernel.loadAutomationScene('A-06', { wiringMode: 'FULL_CABINET_WIRING' })
    const rejected = kernel.automation.setIoMappings([{ portId: 'motor_m1', plcAddress: 'Q2.5' }])
    expect(rejected.ok).toBe(false)
    expect(rejected.error).toContain('只读')
  })

  it('AC-4: enforces loopback WebSocket auth, 3-state STOP/RUN semantics, p95 <= 25ms, and <= 60ms crash safety freeze', async () => {
    const tokenHex = randomBytes(32).toString('hex')
    const mockAdapter = new LoopbackMockPlcAdapter((di, ai) => {
      const outDo = new Uint8Array(di)
      setBit(outDo, 0, true) // Drive DO0 while CPU RUN
      const outAo = new Int16Array(ai)
      outAo[0] = 15_000
      return { doBits: outDo, aoValues: outAo }
    })
    mockAdapter.setCpuRunState(false) // Start in CPU STOP (BridgeReady)

    const sidecar = await startLoopbackMockWsSidecar(tokenHex, mockAdapter)
    const kernel = new SimKernel()
    kernel.loadAutomationScene('A-09', { autoStartBuiltinDemo: false })

    try {
      // 1. Wrong token MUST fail cleanly with HTTP 403
      const badWs = new WebSocketPlcBridgeAdapter({
        port: sidecar.port,
        sessionTokenHex: 'f'.repeat(64),
      })
      const badEvt = await kernel.connectExternalPlc(
        badWs,
        { driver: 'SIEMENS_PLCSIM', cycleIntervalMs: 20, cpuRunning: false },
        { autoStartLoop: false },
      )
      expect(badEvt.state).toBe('Configured')

      // 2. Valid token connects in BridgeReady (CPU STOP) -> outputs stay zeroed
      const wsAdapter = new WebSocketPlcBridgeAdapter({
        port: sidecar.port,
        sessionTokenHex: tokenHex,
        onConnectionEvent: (e) => kernel.plcBridge.applyConnectionEvent(e),
        onDisconnect: (reason) => kernel.plcBridge.handleTransportDisconnect(reason),
      })
      const stopEvt = await kernel.connectExternalPlc(
        wsAdapter,
        { driver: 'SIEMENS_PLCSIM', cycleIntervalMs: 20, cpuRunning: false },
        { autoStartLoop: false },
      )
      expect(stopEvt.state).toBe('BridgeReady')
      expect(stopEvt.code).toBe('plc_cpu_stopped')

      await kernel.plcBridge.exchangeCycleOnce(true)
      expect(getBit(kernel.upi.readSnapshot().do, 0)).toBe(false)
      expect(kernel.upi.readSnapshot().ao[0]).toBe(0)

      // 3. Switch CPU to RUN -> PlcRunSynced & benchmark 50 cycles for p95 <= 25ms
      mockAdapter.setCpuRunState(true)
      const runEvt = await kernel.connectExternalPlc(
        wsAdapter,
        { driver: 'SIEMENS_PLCSIM', cycleIntervalMs: 20, cpuRunning: true },
        { autoStartLoop: false },
      )
      expect(runEvt.state).toBe('PlcRunSynced')

      for (let i = 0; i < 50; i++) {
        kernel.stepOnce()
        const ok = await kernel.plcBridge.exchangeCycleOnce(true)
        expect(ok).toBe(true)
      }

      const bridgeSnap = kernel.getPlcBridgeSnapshot()
      expect(bridgeSnap.state).toBe('PlcRunSynced')
      expect(bridgeSnap.p95RttUs).toBeLessThanOrEqual(25_000) // <= 25ms!
      expect(getBit(kernel.upi.readSnapshot().do, 0)).toBe(true)
      expect(kernel.upi.readSnapshot().ao[0]).toBe(15_000)

      // 4. Hard-kill mock sidecar mid-motion -> MUST enter DisconnectedFrozen & zero DO/AO in <= 60ms
      const tKill = performance.now()
      sidecar.killClientsNow()

      // Wait briefly for socket close propagation (event-driven, << 60ms)
      await new Promise<void>((resolve) => {
        const check = () => {
          if (kernel.getPlcBridgeSnapshot().state === 'DisconnectedFrozen' || performance.now() - tKill > 120) {
            resolve()
          } else {
            setTimeout(check, 2)
          }
        }
        check()
      })

      const elapsedMs = performance.now() - tKill
      expect(kernel.getPlcBridgeSnapshot().state).toBe('DisconnectedFrozen')
      expect(elapsedMs).toBeLessThanOrEqual(60)
      const frozenUpi = kernel.upi.readSnapshot()
      expect(getBit(frozenUpi.do, 0)).toBe(false)
      expect(frozenUpi.ao[0]).toBe(0)
      expect((frozenUpi.telemetry.statusAndFaultFlags & UPI_STATUS_DISCONNECTED_FROZEN) !== 0).toBe(true)
    } finally {
      await kernel.disconnectExternalPlc(true)
      await sidecar.closeHard()
    }
  })

  it('AC-5: syncs A-09 & A-10 HMI writes via 0x02 frames to external Mock Sidecar <= 25ms, matches rotor RPM, and locks 1.0x speed', async () => {
    // --- A-09: HMI FWD + 40.0 Hz target -> external Sidecar -> AO + RPM feedback matches motor ---
    const a09Adapter = new LoopbackMockPlcAdapter()
    a09Adapter.setLogic((_di, _ai, hmi) => {
      const doBits = new Uint8Array(UPI_DO_BYTES)
      const aoValues = new Int16Array(UPI_AO_COUNT)
      const fwd = (hmi[0] ?? 0) !== 0
      const f10 = Math.max(0, Math.min(500, hmi[3] ?? 0))
      if (fwd) {
        setBit(doBits, 0, true) // vfd_stf
        setBit(doBits, 2, true) // lamp_run
        aoValues[0] = Math.round((f10 / 500) * 27_648)
        a09Adapter.writeHmiRegisterFromPlc(10, f10)
        a09Adapter.writeHmiRegisterFromPlc(11, Math.round((f10 / 10) * 29))
        a09Adapter.writeHmiRegisterFromPlc(12, 1)
      }
      return { doBits, aoValues }
    })
    a09Adapter.setCpuRunState(true)

    const k9 = new SimKernel()
    k9.loadAutomationScene('A-09', { autoStartBuiltinDemo: false })
    await k9.connectExternalPlc(
      a09Adapter,
      { driver: 'SIEMENS_PLCSIM', cycleIntervalMs: 20, cpuRunning: true },
      { autoStartLoop: false },
    )

    // External session MUST force 1.0x speed even when 5x is requested
    expect(k9.setRequestedSpeed(5)).toBe(1)
    expect(k9.getEffectiveSpeed()).toBe(1)

    // HMI operator sets FWD=1 (reg 0) and target freq = 40.0 Hz (400 in reg 3)
    k9.automation.setHmiRegister(0, 1, true)
    k9.automation.setHmiRegister(3, 400, true)

    const t0 = performance.now()
    expect(await k9.plcBridge.exchangeCycleOnce(true)).toBe(true)
    const syncMs = performance.now() - t0
    expect(syncMs).toBeLessThanOrEqual(25)

    // Verify external Sidecar received HMI writes via 0x02 frame
    expect(a09Adapter.readHmiRegister(0)).toBe(1)
    expect(a09Adapter.readHmiRegister(3)).toBe(400)

    // Exchange another cycle to pull PLC->HMI feedback & ramp VFD motor to steady state
    expect(await k9.plcBridge.exchangeCycleOnce(true)).toBe(true)
    for (let i = 0; i < 80; i++) {
      k9.stepOnce()
    }
    const snap9 = k9.getAutomationStatus()!
    const expectedRpm = Math.round(40.0 * 29) // 1160 rpm
    expect(snap9.hmiRegisters[11]).toBe(expectedRpm)
    expect(snap9.sceneSnapshot.metrics.motorRpm).toBe(expectedRpm)
    expect(snap9.sceneSnapshot.metrics.motorDirection).toBe(1)

    const upi9 = k9.upi.readSnapshot()
    expect(upi9.telemetry.simSpeedPermille).toBe(1000)
    expect((upi9.telemetry.statusAndFaultFlags & UPI_STATUS_EXTERNAL_PLC_LOCKED_1X) !== 0).toBe(true)
    await k9.disconnectExternalPlc(true)

    // --- A-10: HMI selects speed step 5 (38 Hz) -> external Sidecar encodes RH+RL -> motor matches ---
    const a10Adapter = new LoopbackMockPlcAdapter()
    const stepHz = [0, 10, 18, 25, 32, 38, 44, 50]
    a10Adapter.setLogic((_di, _ai, hmi) => {
      const doBits = new Uint8Array(UPI_DO_BYTES)
      const aoValues = new Int16Array(UPI_AO_COUNT)
      const step = Math.max(0, Math.min(7, hmi[0] ?? 0))
      if (step > 0) {
        setBit(doBits, 0, true) // STF
        setBit(doBits, 1, (step & 4) !== 0) // RH
        setBit(doBits, 2, (step & 2) !== 0) // RM
        setBit(doBits, 3, (step & 1) !== 0) // RL
        setBit(doBits, 4, true) // lamp_run
        const hz = stepHz[step] ?? 0
        a10Adapter.writeHmiRegisterFromPlc(10, hz * 10)
        a10Adapter.writeHmiRegisterFromPlc(11, Math.round(hz * 29))
        a10Adapter.writeHmiRegisterFromPlc(12, step)
      }
      return { doBits, aoValues }
    })
    a10Adapter.setCpuRunState(true)

    const k10 = new SimKernel()
    k10.loadAutomationScene('A-10', { autoStartBuiltinDemo: false })
    await k10.connectExternalPlc(
      a10Adapter,
      { driver: 'MITSUBISHI_MC_TCP', cycleIntervalMs: 20, cpuRunning: true },
      { autoStartLoop: false },
    )
    expect(k10.setRequestedSpeed(2)).toBe(1)

    k10.automation.setHmiRegister(0, 5, true) // Select 5th speed (38 Hz -> 1102 rpm)
    expect(await k10.plcBridge.exchangeCycleOnce(true)).toBe(true)
    expect(a10Adapter.readHmiRegister(0)).toBe(5)
    expect(await k10.plcBridge.exchangeCycleOnce(true)).toBe(true)

    for (let i = 0; i < 60; i++) {
      k10.stepOnce()
    }
    const snap10 = k10.getAutomationStatus()!
    expect(snap10.hmiRegisters[11]).toBe(Math.round(38 * 29))
    expect(snap10.sceneSnapshot.metrics.motorRpm).toBe(Math.round(38 * 29))
    expect(snap10.sceneSnapshot.metrics.activeSpeedStep).toBe(5)
    await k10.disconnectExternalPlc(true)
  })

  it('Review A2: watchdog freeze invalidates late in-flight replies and suppresses DO/AO Force overlays', async () => {
    let resolveDelayedReply: ((bytes: Uint8Array) => void) | null = null
    let lastEpoch = 1
    let lastTick = 0

    const delayedAdapter: IPlcBridgeAdapter = {
      get state() {
        return 'PlcRunSynced' as const
      },
      get sessionEpoch() {
        return lastEpoch
      },
      connect: async (cfg) => {
        lastEpoch = cfg.sessionEpoch ?? 1
        return {
          type: 'connection_state',
          state: 'PlcRunSynced',
          sessionEpoch: lastEpoch,
          code: 'ok',
          detail: 'connected',
          timestampMs: Date.now(),
        } satisfies SidecarConnectionEvent
      },
      disconnect: async () => {},
      exchangeIoCycle: (frame) => {
        lastTick = new DataView(frame.buffer, frame.byteOffset, frame.byteLength).getUint32(4, true)
        return new Promise<Uint8Array>((resolve) => {
          resolveDelayedReply = resolve
        })
      },
      syncHmiRegisters: async () => null,
    }

    const kernel = new SimKernel()
    kernel.loadAutomationScene('A-06', { autoStartBuiltinDemo: false })
    await kernel.connectExternalPlc(
      delayedAdapter,
      { driver: 'SIEMENS_PLCSIM', cycleIntervalMs: 20, cpuRunning: true },
      { autoStartLoop: false },
    )

    // Apply a Force override on M1 BEFORE freeze
    kernel.automation.setPortForceDigital('motor_m1', true, true)
    kernel.stepOnce()
    expect(kernel.getAutomationStatus()!.sceneSnapshot.conveyors[0]?.running).toBe(true)

    // Start an in-flight cycle that stalls until after freeze
    const inFlight = kernel.plcBridge.exchangeCycleOnce(true)
    expect(resolveDelayedReply).not.toBeNull()

    // Trigger emergency freeze (watchdog / transport drop)
    kernel.plcBridge.handleTransportDisconnect('watchdog_timeout')
    expect(kernel.getPlcBridgeSnapshot().state).toBe('DisconnectedFrozen')

    // Even WITH prior Force override active, conveyor MUST stay stopped while frozen
    kernel.stepOnce()
    expect(kernel.getAutomationStatus()!.sceneSnapshot.conveyors[0]?.running).toBe(false)

    // Now resolve the stale late reply carrying DO0=1 & AO0=20000 for the old epoch
    const staleDo = new Uint8Array(UPI_DO_BYTES)
    setBit(staleDo, 0, true)
    const staleAo = new Int16Array(UPI_AO_COUNT)
    staleAo[0] = 20_000
    resolveDelayedReply!(
      encodeIoCycleFrame({
        sessionEpoch: lastEpoch,
        tick: lastTick,
        bitPayload: staleDo,
        analogPayload: staleAo,
      }),
    )
    const ok = await inFlight
    expect(ok).toBe(false)

    // State MUST stay DisconnectedFrozen and outputs MUST remain zeroed
    expect(kernel.getPlcBridgeSnapshot().state).toBe('DisconnectedFrozen')
    expect(getBit(kernel.upi.readSnapshot().do, 0)).toBe(false)
    expect(kernel.upi.readSnapshot().ao[0]).toBe(0)
    kernel.stepOnce()
    expect(kernel.getAutomationStatus()!.sceneSnapshot.conveyors[0]?.running).toBe(false)

    await kernel.disconnectExternalPlc(true)
  })

  it('Review A4: switching automation scenes re-handshakes Sidecar epoch and switching to electrical lab aborts gateway', async () => {
    const adapter = new LoopbackMockPlcAdapter()
    adapter.setCpuRunState(true)
    const kernel = new SimKernel()
    kernel.loadAutomationScene('A-06', { autoStartBuiltinDemo: false })

    await kernel.connectExternalPlc(
      adapter,
      { driver: 'SIEMENS_PLCSIM', cycleIntervalMs: 20, cpuRunning: true },
      { autoStartLoop: false },
    )
    const epoch1 = kernel.getPlcBridgeSnapshot().sessionEpoch
    expect(await kernel.plcBridge.exchangeCycleOnce(true)).toBe(true)

    // Switch directly to another automation scene and reconfigure active session
    kernel.loadAutomationScene('A-09', { autoStartBuiltinDemo: false })
    const reEvt = await kernel.reconfigureExternalPlcSession()
    expect(reEvt?.state).toBe('PlcRunSynced')
    expect(kernel.getPlcBridgeSnapshot().sessionEpoch).toBeGreaterThan(epoch1)
    // New-epoch frame MUST be accepted by Sidecar (not rejected as epoch mismatch)
    expect(await kernel.plcBridge.exchangeCycleOnce(true)).toBe(true)

    // Switch to electrical lab -> MUST abort external PLC session & release 1.0x speed lock
    kernel.loadStandardElectricalLab('E-01')
    expect(kernel.getPlcBridgeSnapshot().state).toBe('Configured')
    expect(kernel.plcBridge.isExternalActive).toBe(false)
    expect(kernel.setRequestedSpeed(5)).toBe(5)
  })

  it('Review A5: FULL_CABINET_WIRING actually rebuilds Worker routing from 3D cabinet wires', () => {
    const kernel = new SimKernel()
    kernel.loadAutomationScene('A-06', {
      brand: 'SIEMENS',
      wiringMode: 'SOFT_IO_MAPPING',
      autoStartBuiltinDemo: false,
    })

    // In SOFT_IO_MAPPING, Q0.0 drives M1
    const doQ00 = new Uint8Array(UPI_DO_BYTES)
    setBit(doQ00, 0, true)
    kernel.automation.applyExternalPlcOutputs(doQ00, new Int16Array(UPI_AO_COUNT))
    kernel.stepOnce()
    expect(kernel.getAutomationStatus()!.sceneSnapshot.conveyors[0]?.running).toBe(true)

    // Switch to FULL_CABINET_WIRING with ZERO 3D PLC wires -> Q0.0 MUST NOT drive M1!
    kernel.automation.setWiringMode('FULL_CABINET_WIRING')
    kernel.automation.syncCabinetWiringTopology([], [])
    kernel.automation.applyExternalPlcOutputs(doQ00, new Int16Array(UPI_AO_COUNT))
    kernel.stepOnce()
    expect(kernel.getAutomationStatus()!.sceneSnapshot.conveyors[0]?.running).toBe(false)

    // Add a real 3D wire from PLC1:Q0.0 -> motor_m1 -> Q0.0 MUST drive M1 again!
    kernel.automation.syncCabinetWiringTopology(
      [
        {
          id: 'w_plc_m1',
          fromComponentId: 'plc1',
          fromTerminalId: 'Q0.0',
          toComponentId: 'motor_m1',
          toTerminalId: 'A1',
          color: 'CTRL_RED',
          crossSectionMm2: 1.0,
          ferrule: 'PIN',
          screwTightened: true,
          waypoints: [],
        },
      ],
      [
        { id: 'plc1', catalogId: 'plc-s7-1214c', designator: 'PLC1' },
        { id: 'motor_m1', catalogId: 'contactor-ac', designator: 'M1' },
      ],
    )
    kernel.automation.applyExternalPlcOutputs(doQ00, new Int16Array(UPI_AO_COUNT))
    kernel.stepOnce()
    expect(kernel.getAutomationStatus()!.sceneSnapshot.conveyors[0]?.running).toBe(true)
  })

  it('Review A6: Siemens PHYSICAL_PLC template maps A-04 IW96 water level to analog slot 16 and advertises frameSlot=16 to Sidecar', () => {
    const kernel = new SimKernel()
    kernel.loadAutomationScene('A-04', {
      brand: 'SIEMENS',
      targetProfile: 'PHYSICAL_PLC',
      wiringMode: 'SOFT_IO_MAPPING',
      autoStartBuiltinDemo: false,
    })
    kernel.stepOnce()

    const rules = kernel.automation.buildSidecarIoMappingRules()
    const levelRule = rules.find((r) => r.portId === 'ai_tower_level')
    expect(levelRule?.plcAddress).toBe('IW96')
    expect(levelRule?.frameSlot).toBe(16)

    const upi = kernel.upi.readSnapshot()
    expect(upi.ai[16]).toBeGreaterThan(0)
    expect(upi.ai[0]).toBe(0)
  })

  it('Review A8: A-04 water tower counts completedCycles strictly on full fill-to-S1 + drain-below-S2 cycle', () => {
    const kernel = new SimKernel()
    kernel.loadAutomationScene('A-04', {
      brand: 'SIEMENS',
      autoStartBuiltinDemo: true,
    })

    let sawFirstHigh = false
    for (let i = 0; i < 950; i++) {
      kernel.stepOnce()
      const snap = kernel.getAutomationStatus()!.sceneSnapshot
      const tower = snap.tanks.find((t) => t.id === 'high_water_tower')!
      if (!sawFirstHigh && tower.level01 >= 0.85) {
        sawFirstHigh = true
        // Reaching S1 high for the first time is only half a cycle -> MUST still be 0!
        expect(snap.metrics.completedCycles).toBe(0)
      }
    }
    expect(sawFirstHigh).toBe(true)
    expect(kernel.getAutomationStatus()!.sceneSnapshot.metrics.completedCycles).toBeGreaterThanOrEqual(1)
  })

  it('Review C2-physics: A-06 downstream blockage physically piles up and spills crates instead of deleting them', () => {
    const kernel = new SimKernel()
    kernel.loadAutomationScene('A-06', { autoStartBuiltinDemo: false })

    // Run M1 (Q0.0) + Feeder (Q0.4) while downstream M2 (Q0.1) is stopped -> crates reach M1 exit & pile up / spill
    const doOnlyM1AndFeeder = new Uint8Array(UPI_DO_BYTES)
    setBit(doOnlyM1AndFeeder, 0, true) // motor_m1
    setBit(doOnlyM1AndFeeder, 4, true) // feeder_run
    kernel.automation.applyExternalPlcOutputs(doOnlyM1AndFeeder, new Int16Array(UPI_AO_COUNT))
    for (let i = 0; i < 650; i++) {
      kernel.stepOnce()
    }

    const m1 = kernel.getAutomationStatus()!.sceneSnapshot.conveyors[0]!
    expect(m1.overflowCount).toBeGreaterThan(0)
    expect(m1.piledCount).toBeGreaterThan(0)
    expect(m1.spilledItems.length).toBeGreaterThan(0)
  })

  it('restores SIMULATOR baseline I0.0+ mappings when returning to BUILTIN_IEC after applying Siemens PHYSICAL_PLC offset template', () => {
    const kernel = new SimKernel()
    kernel.loadAutomationScene('A-01', {
      brand: 'SIEMENS',
      targetProfile: 'SIMULATOR',
      autoStartBuiltinDemo: false,
    })

    // User switches to Siemens physical PLC and explicitly applies the anti-overwrite I10.0+ template
    const physMappings = kernel.automation.setBrandAndProfile('SIEMENS', 'PHYSICAL_PLC', true)
    expect(physMappings.find((m) => m.portId === 'btn_start')?.plcAddress).toBe('I10.0')

    // Even across a 2-hop return (PHYSICAL_PLC -> SIMULATOR without regenerateTemplate=true),
    // the physical offset must reset back to I0.0+ so the built-in soft PLC receives button inputs.
    const simMappings = kernel.automation.setBrandAndProfile('SIEMENS', 'SIMULATOR')
    expect(simMappings.find((m) => m.portId === 'btn_start')?.plcAddress).toBe('I0.0')

    kernel.automation.setBuiltinPlcRunning(true)
    kernel.automation.setOperatorControl('btn_start', true)
    for (let i = 0; i < 10; i++) kernel.stepOnce()
    expect(kernel.getAutomationStatus()!.doPortValues['seg_dp']).toBe(true)
  })

  it('P1-6: restores SIMULATOR I0.0+ mappings when switching to BUILTIN_IEC after reloading a saved project that had PHYSICAL_PLC offset mappings', () => {
    const kernel = new SimKernel()
    kernel.loadAutomationScene('A-01', {
      brand: 'SIEMENS',
      targetProfile: 'PHYSICAL_PLC',
      autoStartBuiltinDemo: false,
    })
    const savedPhysMappings = kernel.automation.getIoMappings().map((m) => ({ ...m }))
    expect(savedPhysMappings.find((m) => m.portId === 'btn_start')?.plcAddress).toBe('I10.0')

    // Simulate returning to Launcher Hall & resuming the saved project (passes non-empty ioMappings)
    const resumedKernel = new SimKernel()
    resumedKernel.loadAutomationScene('A-01', {
      brand: 'SIEMENS',
      targetProfile: 'PHYSICAL_PLC',
      ioMappings: savedPhysMappings,
      autoStartBuiltinDemo: false,
    })

    // Switching back to built-in soft PLC (SIEMENS / SIMULATOR) without regenerateTemplate=true
    const simMappings = resumedKernel.automation.setBrandAndProfile('SIEMENS', 'SIMULATOR')
    expect(simMappings.find((m) => m.portId === 'btn_start')?.plcAddress).toBe('I0.0')

    resumedKernel.automation.setBuiltinPlcRunning(true)
    resumedKernel.automation.setOperatorControl('btn_start', true)
    for (let i = 0; i < 10; i++) resumedKernel.stepOnce()
    expect(resumedKernel.getAutomationStatus()!.doPortValues['seg_dp']).toBe(true)
  })

  it('P1-7: starting/resuming already-loaded standard demo preserves student HMI setpoints on A-14 while explicit reset restores defaults', () => {
    const kernel = new SimKernel()
    kernel.loadAutomationScene('A-14', {
      brand: 'SIEMENS',
      targetProfile: 'SIMULATOR',
      autoStartBuiltinDemo: false,
    })

    // Student edits target temperature from 85.0 °C (850) to 100.0 °C (1000) in HMI while standby
    kernel.automation.setHmiRegister(0, 1000)
    expect(kernel.getAutomationStatus()!.hmiRegisters[0]).toBe(1000)

    // Clicking "运行标准示范" when demo is already loaded MUST preserve 100.0 °C
    kernel.automation.restoreDemoProgram(true)
    expect(kernel.getAutomationStatus()!.builtinPlcRunning).toBe(true)
    expect(kernel.getAutomationStatus()!.hmiRegisters[0]).toBe(1000)

    // Explicit Reset still restores factory default 85.0 °C (850)
    kernel.automation.resetSceneAndBuiltinPlc()
    expect(kernel.getAutomationStatus()!.hmiRegisters[0]).toBe(850)
  })

  it('3D-18: A-03 vehicles brake cleanly behind the painted white stop line instead of creeping onto crosswalk stripes', () => {
    const kernel = new SimKernel()
    kernel.loadAutomationScene('A-03', {
      brand: 'SIEMENS',
      targetProfile: 'SIMULATOR',
      autoStartBuiltinDemo: true,
    })
    // Trigger emergency all-red and run long enough for all approaching vehicles to reach the stop line
    kernel.automation.setOperatorControl('btn_emergency_red', true)
    for (let i = 0; i < 400; i++) kernel.stepOnce()

    const vehicles =
      (kernel.getAutomationStatus()!.sceneSnapshot.metrics.vehicles as
        | readonly { id: string; axis: 'EW' | 'NS'; pos: number; stopped: boolean }[]
        | undefined) ?? []
    expect(vehicles.length).toBe(4)
    for (const v of vehicles) {
      expect(v.stopped, v.id).toBe(true)
      // Vehicle center distance from intersection center must leave front bumper behind outer stop line (0.1405 m)
      const centerDistM = Math.abs(v.pos) * 0.29
      const frontBumperDistM = centerDistM - 0.105 / 2
      expect(frontBumperDistM, v.id).toBeGreaterThan(0.141)
    }
  })
})
