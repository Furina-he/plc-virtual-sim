/**
 * Unified Process Image (UPI) 1024-byte SharedArrayBuffer layout with SeqLock.
 * Single source of truth aligned with docs/specs/domain-and-contracts.md §3.1.
 *
 * Byte offsets (Little-Endian, Int32 aligned for Atomics):
 *   0x000..0x01F (32B)  DI_Image          (256 bits / 8 x Int32)
 *   0x020..0x03F (32B)  DO_Image          (256 bits / 8 x Int32)
 *   0x040..0x07F (64B)  Force_Masks_Vals  (128 bits x 4 / 16 x Int32: DI_Mask, DI_Val, DO_Mask, DO_Val)
 *   0x080..0x0FF (128B) AI_Image          (64 x Int16)
 *   0x100..0x17F (128B) AO_Image          (64 x Int16)
 *   0x180..0x3BF (576B) HMI_Registers     (288 x Int16)
 *   0x3C0..0x3FF (64B)  Telemetry_Header  (16 x Int32 fixed-point)
 */

export const UPI_BYTE_LENGTH = 1024

export const UPI_DI_OFFSET = 0x000
export const UPI_DI_BYTES = 32
export const UPI_DI_BITS = 256

export const UPI_DO_OFFSET = 0x020
export const UPI_DO_BYTES = 32
export const UPI_DO_BITS = 256

export const UPI_FORCE_OFFSET = 0x040
export const UPI_FORCE_BYTES = 64
export const UPI_FORCE_SEGMENT_BYTES = 16
export const UPI_FORCE_BITS = 128
export const UPI_FORCE_DI_MASK_OFFSET = 0x040
export const UPI_FORCE_DI_VAL_OFFSET = 0x050
export const UPI_FORCE_DO_MASK_OFFSET = 0x060
export const UPI_FORCE_DO_VAL_OFFSET = 0x070

export const UPI_AI_OFFSET = 0x080
export const UPI_AI_BYTES = 128
export const UPI_AI_COUNT = 64

export const UPI_AO_OFFSET = 0x100
export const UPI_AO_BYTES = 128
export const UPI_AO_COUNT = 64

export const UPI_HMI_OFFSET = 0x180
export const UPI_HMI_BYTES = 576
export const UPI_HMI_COUNT = 288

export const UPI_TELEMETRY_OFFSET = 0x3c0
export const UPI_TELEMETRY_BYTES = 64
export const UPI_TELEMETRY_INT32_COUNT = 16

export const UPI_TELEMETRY_SEQ_INDEX = 0
export const UPI_TELEMETRY_TICK_INDEX = 1
export const UPI_TELEMETRY_SOLVER_US_INDEX = 2
export const UPI_TELEMETRY_SIDECAR_RTT_US_INDEX = 3
export const UPI_TELEMETRY_SPEED_PERMILLE_INDEX = 4
export const UPI_TELEMETRY_STATUS_FLAGS_INDEX = 5

export const UPI_STATUS_DISCONNECTED_FROZEN = 1 << 0
export const UPI_STATUS_EXTERNAL_PLC_LOCKED_1X = 1 << 1
export const UPI_STATUS_LIVE_FAULT_ACTIVE = 1 << 2

export const SIEMENS_ANALOG_FULL_SCALE = 27_648
export const MITSUBISHI_ANALOG_FULL_SCALE = 4_000
export const MODBUS_ANALOG_FULL_SCALE = 10_000

export function scaleNormalizedToSiemensRaw(normalized: number): number {
  const clamped = Math.max(0, Math.min(1, normalized))
  return Math.round(clamped * SIEMENS_ANALOG_FULL_SCALE)
}

export function scaleSiemensRawToNormalized(raw: number): number {
  return Math.max(0, Math.min(1, raw / SIEMENS_ANALOG_FULL_SCALE))
}

export function scaleNormalizedToMitsubishiRaw(normalized: number): number {
  const clamped = Math.max(0, Math.min(1, normalized))
  return Math.round(clamped * MITSUBISHI_ANALOG_FULL_SCALE)
}

export function scaleMitsubishiRawToNormalized(raw: number): number {
  return Math.max(0, Math.min(1, raw / MITSUBISHI_ANALOG_FULL_SCALE))
}

export function scaleNormalizedToModbusRaw(normalized: number): number {
  const clamped = Math.max(0, Math.min(1, normalized))
  return Math.round(clamped * MODBUS_ANALOG_FULL_SCALE)
}

export function scaleModbusRawToNormalized(raw: number): number {
  return Math.max(0, Math.min(1, raw / MODBUS_ANALOG_FULL_SCALE))
}

export function getBit(bytes: Uint8Array, bitIndex: number): boolean {
  if (bitIndex < 0 || bitIndex >= bytes.length * 8) {
    throw new RangeError(`Bit index ${bitIndex} out of range [0, ${bytes.length * 8 - 1}]`)
  }
  const byteIndex = bitIndex >> 3
  const mask = 1 << (bitIndex & 7)
  return ((bytes[byteIndex] ?? 0) & mask) !== 0
}

export function setBit(bytes: Uint8Array, bitIndex: number, value: boolean): void {
  if (bitIndex < 0 || bitIndex >= bytes.length * 8) {
    throw new RangeError(`Bit index ${bitIndex} out of range [0, ${bytes.length * 8 - 1}]`)
  }
  const byteIndex = bitIndex >> 3
  const mask = 1 << (bitIndex & 7)
  const current = bytes[byteIndex] ?? 0
  bytes[byteIndex] = value ? current | mask : current & ~mask
}

/**
 * Applies 128-bit force overrides (`mask` + `val`) onto a 256-bit I/O byte slice.
 * Bits 0..127 obey `(raw & ~mask) | (val & mask)`; bits 128..255 pass through unchanged.
 */
export function applyForceMask(
  rawBytes: Uint8Array,
  forceMask: Uint8Array,
  forceVal: Uint8Array,
): Uint8Array {
  const out = new Uint8Array(rawBytes)
  const limit = Math.min(out.length, forceMask.length, forceVal.length)
  for (let i = 0; i < limit; i++) {
    const raw = out[i] ?? 0
    const mask = forceMask[i] ?? 0
    const val = forceVal[i] ?? 0
    out[i] = (raw & ~mask) | (val & mask)
  }
  return out
}

export interface UpiTelemetry {
  readonly seqGeneration: number
  readonly tick: number
  readonly solverTimeUs: number
  readonly sidecarRttUs: number
  readonly simSpeedPermille: number
  readonly statusAndFaultFlags: number
}

export interface UpiSnapshot {
  readonly di: Uint8Array
  readonly do: Uint8Array
  readonly forceDiMask: Uint8Array
  readonly forceDiVal: Uint8Array
  readonly forceDoMask: Uint8Array
  readonly forceDoVal: Uint8Array
  readonly ai: Int16Array
  readonly ao: Int16Array
  readonly hmi: Int16Array
  readonly telemetry: UpiTelemetry
}

export interface UpiFrameWriter {
  setDiBit(bitIndex: number, value: boolean): void
  setDoBit(bitIndex: number, value: boolean): void
  writeDiBytes(bytes: Uint8Array): void
  writeDoBytes(bytes: Uint8Array): void
  setForceDi(bitIndex: number, enabled: boolean, value: boolean): void
  setForceDo(bitIndex: number, enabled: boolean, value: boolean): void
  setAi(channel: number, rawInt16: number): void
  setAo(channel: number, rawInt16: number): void
  writeAiValues(values: Int16Array): void
  writeAoValues(values: Int16Array): void
  setHmiRegister(index: number, value: number): void
  setTick(tick: number): void
  setSolverTimeUs(us: number): void
  setSidecarRttUs(us: number): void
  setSimSpeedPermille(permille: number): void
  setStatusFlags(flags: number): void
}

const IS_LITTLE_ENDIAN = new Uint16Array(new Uint8Array([1, 0]).buffer)[0] === 1

/**
 * Lock-free single-writer / multi-reader UPI buffer protected by an odd/even
 * SeqLock generation counter stored in Telemetry_Header[0].
 * All backing views and the writer facade are pre-allocated once in the
 * constructor so zero heap allocations occur inside the SeqLock odd window.
 */
export class UpiSeqLockBuffer {
  readonly buffer: SharedArrayBuffer
  private readonly bytes: Uint8Array
  private readonly view: DataView
  private readonly diView: Uint8Array
  private readonly doView: Uint8Array
  private readonly forceDiMaskView: Uint8Array
  private readonly forceDiValView: Uint8Array
  private readonly forceDoMaskView: Uint8Array
  private readonly forceDoValView: Uint8Array
  private readonly aiView: Int16Array
  private readonly aoView: Int16Array
  private readonly hmiView: Int16Array
  private readonly telemetryI32: Int32Array
  private readonly writer: UpiFrameWriter

  constructor(buffer?: SharedArrayBuffer) {
    if (buffer) {
      if (buffer.byteLength !== UPI_BYTE_LENGTH) {
        throw new RangeError(
          `UPI SharedArrayBuffer must be exactly ${UPI_BYTE_LENGTH} bytes, got ${buffer.byteLength}`,
        )
      }
      this.buffer = buffer
    } else {
      this.buffer = new SharedArrayBuffer(UPI_BYTE_LENGTH)
    }

    this.bytes = new Uint8Array(this.buffer)
    this.view = new DataView(this.buffer)
    this.diView = this.bytes.subarray(UPI_DI_OFFSET, UPI_DI_OFFSET + UPI_DI_BYTES)
    this.doView = this.bytes.subarray(UPI_DO_OFFSET, UPI_DO_OFFSET + UPI_DO_BYTES)
    this.forceDiMaskView = this.bytes.subarray(
      UPI_FORCE_DI_MASK_OFFSET,
      UPI_FORCE_DI_MASK_OFFSET + UPI_FORCE_SEGMENT_BYTES,
    )
    this.forceDiValView = this.bytes.subarray(
      UPI_FORCE_DI_VAL_OFFSET,
      UPI_FORCE_DI_VAL_OFFSET + UPI_FORCE_SEGMENT_BYTES,
    )
    this.forceDoMaskView = this.bytes.subarray(
      UPI_FORCE_DO_MASK_OFFSET,
      UPI_FORCE_DO_MASK_OFFSET + UPI_FORCE_SEGMENT_BYTES,
    )
    this.forceDoValView = this.bytes.subarray(
      UPI_FORCE_DO_VAL_OFFSET,
      UPI_FORCE_DO_VAL_OFFSET + UPI_FORCE_SEGMENT_BYTES,
    )
    this.aiView = new Int16Array(this.buffer, UPI_AI_OFFSET, UPI_AI_COUNT)
    this.aoView = new Int16Array(this.buffer, UPI_AO_OFFSET, UPI_AO_COUNT)
    this.hmiView = new Int16Array(this.buffer, UPI_HMI_OFFSET, UPI_HMI_COUNT)
    this.telemetryI32 = new Int32Array(
      this.buffer,
      UPI_TELEMETRY_OFFSET,
      UPI_TELEMETRY_INT32_COUNT,
    )

    this.writer = {
      setDiBit: (bitIndex, value) => setBit(this.diView, bitIndex, value),
      setDoBit: (bitIndex, value) => setBit(this.doView, bitIndex, value),
      writeDiBytes: (src) => {
        if (src.byteLength !== UPI_DI_BYTES) {
          throw new RangeError(`DI bytes must be ${UPI_DI_BYTES} bytes`)
        }
        this.diView.set(src)
      },
      writeDoBytes: (src) => {
        if (src.byteLength !== UPI_DO_BYTES) {
          throw new RangeError(`DO bytes must be ${UPI_DO_BYTES} bytes`)
        }
        this.doView.set(src)
      },
      setForceDi: (bitIndex, enabled, value) => {
        setBit(this.forceDiMaskView, bitIndex, enabled)
        setBit(this.forceDiValView, bitIndex, value)
      },
      setForceDo: (bitIndex, enabled, value) => {
        setBit(this.forceDoMaskView, bitIndex, enabled)
        setBit(this.forceDoValView, bitIndex, value)
      },
      setAi: (channel, rawInt16) => {
        if (channel < 0 || channel >= UPI_AI_COUNT) {
          throw new RangeError(`AI channel ${channel} out of range [0, ${UPI_AI_COUNT - 1}]`)
        }
        if (IS_LITTLE_ENDIAN) {
          this.aiView[channel] = rawInt16
        } else {
          this.view.setInt16(UPI_AI_OFFSET + channel * 2, rawInt16, true)
        }
      },
      setAo: (channel, rawInt16) => {
        if (channel < 0 || channel >= UPI_AO_COUNT) {
          throw new RangeError(`AO channel ${channel} out of range [0, ${UPI_AO_COUNT - 1}]`)
        }
        if (IS_LITTLE_ENDIAN) {
          this.aoView[channel] = rawInt16
        } else {
          this.view.setInt16(UPI_AO_OFFSET + channel * 2, rawInt16, true)
        }
      },
      writeAiValues: (values) => {
        if (values.length !== UPI_AI_COUNT) {
          throw new RangeError(`AI array must have ${UPI_AI_COUNT} Int16 entries`)
        }
        if (IS_LITTLE_ENDIAN) {
          this.aiView.set(values)
        } else {
          for (let i = 0; i < UPI_AI_COUNT; i++) {
            this.view.setInt16(UPI_AI_OFFSET + i * 2, values[i] ?? 0, true)
          }
        }
      },
      writeAoValues: (values) => {
        if (values.length !== UPI_AO_COUNT) {
          throw new RangeError(`AO array must have ${UPI_AO_COUNT} Int16 entries`)
        }
        if (IS_LITTLE_ENDIAN) {
          this.aoView.set(values)
        } else {
          for (let i = 0; i < UPI_AO_COUNT; i++) {
            this.view.setInt16(UPI_AO_OFFSET + i * 2, values[i] ?? 0, true)
          }
        }
      },
      setHmiRegister: (index, value) => {
        if (index < 0 || index >= UPI_HMI_COUNT) {
          throw new RangeError(`HMI register ${index} out of range [0, ${UPI_HMI_COUNT - 1}]`)
        }
        if (IS_LITTLE_ENDIAN) {
          this.hmiView[index] = value
        } else {
          this.view.setInt16(UPI_HMI_OFFSET + index * 2, value, true)
        }
      },
      setTick: (tick) => {
        Atomics.store(this.telemetryI32, UPI_TELEMETRY_TICK_INDEX, tick | 0)
      },
      setSolverTimeUs: (us) => {
        Atomics.store(this.telemetryI32, UPI_TELEMETRY_SOLVER_US_INDEX, us | 0)
      },
      setSidecarRttUs: (us) => {
        Atomics.store(this.telemetryI32, UPI_TELEMETRY_SIDECAR_RTT_US_INDEX, us | 0)
      },
      setSimSpeedPermille: (permille) => {
        Atomics.store(this.telemetryI32, UPI_TELEMETRY_SPEED_PERMILLE_INDEX, permille | 0)
      },
      setStatusFlags: (flags) => {
        Atomics.store(this.telemetryI32, UPI_TELEMETRY_STATUS_FLAGS_INDEX, flags | 0)
      },
    }
  }

  getSeqGeneration(): number {
    return Atomics.load(this.telemetryI32, UPI_TELEMETRY_SEQ_INDEX)
  }

  /**
   * Publishes an atomic whole-frame mutation.
   * Increments seqGeneration to odd before writing and increments to even after,
   * ensuring concurrent readers never observe torn cross-byte state.
   */
  writeFrame(mutator: (writer: UpiFrameWriter) => void): number {
    Atomics.add(this.telemetryI32, UPI_TELEMETRY_SEQ_INDEX, 1)
    try {
      mutator(this.writer)
    } finally {
      Atomics.add(this.telemetryI32, UPI_TELEMETRY_SEQ_INDEX, 1)
    }
    return this.getSeqGeneration()
  }

  /**
   * Reads a tear-free snapshot of the entire 1024B UPI region using a single
   * 1024B copy inside the SeqLock window; unpacking occurs outside the lock.
   */
  readSnapshot(maxRetries = 2_000_000): UpiSnapshot {
    const rawCopy = new Uint8Array(UPI_BYTE_LENGTH)

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const seqBefore = Atomics.load(this.telemetryI32, UPI_TELEMETRY_SEQ_INDEX)
      if ((seqBefore & 1) !== 0) continue

      rawCopy.set(this.bytes)

      const seqAfter = Atomics.load(this.telemetryI32, UPI_TELEMETRY_SEQ_INDEX)
      if (seqBefore === seqAfter && (seqAfter & 1) === 0) {
        const copyBuf = rawCopy.buffer
        const copyView = new DataView(copyBuf)

        const di = new Uint8Array(copyBuf, UPI_DI_OFFSET, UPI_DI_BYTES)
        const doBytes = new Uint8Array(copyBuf, UPI_DO_OFFSET, UPI_DO_BYTES)
        const forceDiMask = new Uint8Array(
          copyBuf,
          UPI_FORCE_DI_MASK_OFFSET,
          UPI_FORCE_SEGMENT_BYTES,
        )
        const forceDiVal = new Uint8Array(
          copyBuf,
          UPI_FORCE_DI_VAL_OFFSET,
          UPI_FORCE_SEGMENT_BYTES,
        )
        const forceDoMask = new Uint8Array(
          copyBuf,
          UPI_FORCE_DO_MASK_OFFSET,
          UPI_FORCE_SEGMENT_BYTES,
        )
        const forceDoVal = new Uint8Array(
          copyBuf,
          UPI_FORCE_DO_VAL_OFFSET,
          UPI_FORCE_SEGMENT_BYTES,
        )

        let ai: Int16Array
        let ao: Int16Array
        let hmi: Int16Array
        if (IS_LITTLE_ENDIAN) {
          ai = new Int16Array(copyBuf, UPI_AI_OFFSET, UPI_AI_COUNT)
          ao = new Int16Array(copyBuf, UPI_AO_OFFSET, UPI_AO_COUNT)
          hmi = new Int16Array(copyBuf, UPI_HMI_OFFSET, UPI_HMI_COUNT)
        } else {
          ai = new Int16Array(UPI_AI_COUNT)
          for (let i = 0; i < UPI_AI_COUNT; i++) {
            ai[i] = copyView.getInt16(UPI_AI_OFFSET + i * 2, true)
          }
          ao = new Int16Array(UPI_AO_COUNT)
          for (let i = 0; i < UPI_AO_COUNT; i++) {
            ao[i] = copyView.getInt16(UPI_AO_OFFSET + i * 2, true)
          }
          hmi = new Int16Array(UPI_HMI_COUNT)
          for (let i = 0; i < UPI_HMI_COUNT; i++) {
            hmi[i] = copyView.getInt16(UPI_HMI_OFFSET + i * 2, true)
          }
        }

        const tick = copyView.getInt32(UPI_TELEMETRY_OFFSET + UPI_TELEMETRY_TICK_INDEX * 4, true)
        const solverTimeUs = copyView.getInt32(
          UPI_TELEMETRY_OFFSET + UPI_TELEMETRY_SOLVER_US_INDEX * 4,
          true,
        )
        const sidecarRttUs = copyView.getInt32(
          UPI_TELEMETRY_OFFSET + UPI_TELEMETRY_SIDECAR_RTT_US_INDEX * 4,
          true,
        )
        const simSpeedPermille = copyView.getInt32(
          UPI_TELEMETRY_OFFSET + UPI_TELEMETRY_SPEED_PERMILLE_INDEX * 4,
          true,
        )
        const statusAndFaultFlags = copyView.getInt32(
          UPI_TELEMETRY_OFFSET + UPI_TELEMETRY_STATUS_FLAGS_INDEX * 4,
          true,
        )

        return {
          di,
          do: doBytes,
          forceDiMask,
          forceDiVal,
          forceDoMask,
          forceDoVal,
          ai,
          ao,
          hmi,
          telemetry: {
            seqGeneration: seqAfter,
            tick,
            solverTimeUs,
            sidecarRttUs,
            simSpeedPermille,
            statusAndFaultFlags,
          },
        }
      }
    }

    throw new Error('upi_seqlock_read_retry_exhausted')
  }
}
