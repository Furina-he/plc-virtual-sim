import { describe, expect, it } from 'vitest'
import {
  assertHardwareConnectionAllowed,
  decodeHmiRegDeltaFrame,
  decodeIoCycleFrame,
  encodeHmiRegDeltaFrame,
  encodeIoCycleFrame,
  IO_CYCLE_FRAME_BYTES,
  isValidSessionTokenHex,
  LoopbackMockPlcAdapter,
  SIDECAR_FRAME_HMI_REG_DELTA,
  SIDECAR_FRAME_IO_CYCLE,
} from './sidecar'
import { UPI_AI_COUNT, UPI_DI_BYTES } from '../upi/layout'

describe('Sidecar binary protocol & LoopbackMockPlcAdapter', () => {
  it('encodes and decodes 0x01 IO_CYCLE_FRAME matching .NET 169B Little-Endian layout', () => {
    const bits = new Uint8Array(UPI_DI_BYTES)
    bits[0] = 0b1010_0101
    bits[31] = 0x7f
    const analogs = new Int16Array(UPI_AI_COUNT)
    analogs[0] = 27_648
    analogs[1] = -4_000
    analogs[63] = 12_345

    const bytes = encodeIoCycleFrame({
      sessionEpoch: 0x01020304,
      tick: 42,
      bitPayload: bits,
      analogPayload: analogs,
    })

    expect(bytes.byteLength).toBe(IO_CYCLE_FRAME_BYTES)
    expect(bytes[0]).toBe(SIDECAR_FRAME_IO_CYCLE)
    expect(Array.from(bytes.subarray(1, 5))).toEqual([0x04, 0x03, 0x02, 0x01])
    expect(bytes[5]).toBe(42)

    const decoded = decodeIoCycleFrame(bytes)
    expect(decoded.sessionEpoch).toBe(0x01020304)
    expect(decoded.tick).toBe(42)
    expect(decoded.bitPayload[0]).toBe(0b1010_0101)
    expect(decoded.bitPayload[31]).toBe(0x7f)
    expect(decoded.analogPayload[0]).toBe(27_648)
    expect(decoded.analogPayload[1]).toBe(-4_000)
    expect(decoded.analogPayload[63]).toBe(12_345)
  })

  it('encodes and decodes 0x02 HMI_REG_DELTA_FRAME and rejects out-of-range indices', () => {
    const encoded = encodeHmiRegDeltaFrame({
      sessionEpoch: 7,
      entries: [
        { regIndex: 0, value: 5000 },
        { regIndex: 20, value: -120 },
        { regIndex: 287, value: 32767 },
      ],
    })
    expect(encoded.byteLength).toBe(7 + 3 * 4)
    expect(encoded[0]).toBe(SIDECAR_FRAME_HMI_REG_DELTA)

    const decoded = decodeHmiRegDeltaFrame(encoded)
    expect(decoded.sessionEpoch).toBe(7)
    expect(decoded.entries).toEqual([
      { regIndex: 0, value: 5000 },
      { regIndex: 20, value: -120 },
      { regIndex: 287, value: 32767 },
    ])

    expect(() =>
      encodeHmiRegDeltaFrame({
        sessionEpoch: 7,
        entries: [{ regIndex: 288, value: 1 }],
      }),
    ).toThrow(RangeError)
  })

  it('validates 32-byte hex tokens and enforces live hardware isolation in test mode', () => {
    expect(isValidSessionTokenHex('a'.repeat(64))).toBe(true)
    expect(isValidSessionTokenHex('a'.repeat(63))).toBe(false)
    expect(isValidSessionTokenHex('z'.repeat(64))).toBe(false)

    expect(() => assertHardwareConnectionAllowed(true, 'SIEMENS_S7_TCP')).toThrow(
      'live_plc_hardware_forbidden_in_test_mode',
    )
    expect(() => assertHardwareConnectionAllowed(true, 'MITSUBISHI_MC_TCP')).toThrow(
      'live_plc_hardware_forbidden_in_test_mode',
    )
    expect(() => assertHardwareConnectionAllowed(true, 'MITSUBISHI_GX_SIM2')).toThrow(
      'live_plc_hardware_forbidden_in_test_mode',
    )
    expect(() => assertHardwareConnectionAllowed(true, 'BUILTIN_IEC')).not.toThrow()
  })

  it('runs LoopbackMockPlcAdapter 3-state transitions, epoch fencing, and IO/HMI roundtrip', async () => {
    const adapter = new LoopbackMockPlcAdapter()
    expect(adapter.state).toBe('Configured')

    const evt = await adapter.connect({
      driver: 'SIEMENS_PLCSIM',
      sessionEpoch: 5,
      cycleIntervalMs: 20,
    })
    expect(evt.state).toBe('BridgeReady')

    const di = new Uint8Array(UPI_DI_BYTES)
    di[0] = 0x0f
    const ai = new Int16Array(UPI_AI_COUNT)
    ai[0] = 2500

    // BridgeReady (CPU STOP) must keep outputs zeroed
    const stopOut = await adapter.exchangeIoCycle(
      encodeIoCycleFrame({ sessionEpoch: 5, tick: 1, bitPayload: di, analogPayload: ai }),
    )
    expect(stopOut).not.toBeNull()
    expect(decodeIoCycleFrame(stopOut!).bitPayload[0]).toBe(0)

    // Transition CPU to RUN -> PlcRunSynced
    expect(adapter.setCpuRunState(true).state).toBe('PlcRunSynced')

    // Stale epoch packet must be dropped (returns null)
    const stale = await adapter.exchangeIoCycle(
      encodeIoCycleFrame({ sessionEpoch: 4, tick: 2, bitPayload: di, analogPayload: ai }),
    )
    expect(stale).toBeNull()

    // Active epoch syncs DI->DO and AI->AO
    const runOut = await adapter.exchangeIoCycle(
      encodeIoCycleFrame({ sessionEpoch: 5, tick: 2, bitPayload: di, analogPayload: ai }),
    )
    expect(runOut).not.toBeNull()
    const parsedOut = decodeIoCycleFrame(runOut!)
    expect(parsedOut.bitPayload[0]).toBe(0x0f)
    expect(parsedOut.analogPayload[0]).toBe(2500)

    // Bidirectional HMI delta sync: HMI -> PLC AND PLC -> HMI feedback
    const hmiOut = await adapter.syncHmiRegisters(
      encodeHmiRegDeltaFrame({
        sessionEpoch: 5,
        entries: [{ regIndex: 15, value: 500 }],
      }),
    )
    expect(hmiOut).not.toBeNull()
    expect(adapter.readHmiRegister(15)).toBe(500)
    expect(decodeHmiRegDeltaFrame(hmiOut!).entries).toEqual([{ regIndex: 15, value: 500 }])

    // PLC updates a separate feedback register (e.g. VFD speed word at index 25) -> delivered back to HMI
    adapter.writeHmiRegisterFromPlc(25, 1450)
    const plcToHmiOut = await adapter.syncHmiRegisters(
      encodeHmiRegDeltaFrame({
        sessionEpoch: 5,
        entries: [],
      }),
    )
    expect(plcToHmiOut).not.toBeNull()
    expect(decodeHmiRegDeltaFrame(plcToHmiOut!).entries).toEqual([{ regIndex: 25, value: 1450 }])

    // Subsequent poll with no new writes drains cleanly
    const cleanOut = await adapter.syncHmiRegisters(
      encodeHmiRegDeltaFrame({ sessionEpoch: 5, entries: [] }),
    )
    expect(decodeHmiRegDeltaFrame(cleanOut!).entries).toEqual([])

    await adapter.disconnect()
    expect(adapter.state).toBe('DisconnectedFrozen')
  })
})
