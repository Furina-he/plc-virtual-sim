import { UPI_AI_COUNT, UPI_DI_BYTES, UPI_HMI_COUNT } from '../upi/layout'

/**
 * TypeScript <-> .NET 10 Sidecar binary protocol & loopback mock adapter.
 * Aligned byte-for-byte with services/plc-sidecar-dotnet/PlcSidecar.Protocol/.
 *
 * Binary Frames (Little-Endian):
 *   0x01 IO_CYCLE_FRAME (169 bytes):
 *     [0]       uint8    frameType = 0x01
 *     [1..4]    uint32LE sessionEpoch
 *     [5..8]    uint32LE tick
 *     [9..40]   32B      bitPayload (DI from SimWorker->Sidecar, DO from Sidecar->SimWorker)
 *     [41..168] 128B     analogPayload (64 x int16LE: AI->Sidecar, AO->SimWorker)
 *
 *   0x02 HMI_REG_DELTA_FRAME (7 + 4*N bytes):
 *     [0]       uint8    frameType = 0x02
 *     [1..4]    uint32LE sessionEpoch
 *     [5..6]    uint16LE entryCount (N)
 *     [7..]     N x (uint16LE regIndex + int16LE value)
 */

export const SIDECAR_FRAME_IO_CYCLE = 0x01 as const
export const SIDECAR_FRAME_HMI_REG_DELTA = 0x02 as const

export const SIDECAR_SESSION_TOKEN_BYTES = 32
export const IO_CYCLE_FRAME_BYTES = 1 + 4 + 4 + UPI_DI_BYTES + UPI_AI_COUNT * 2 // 169
export const HMI_REG_DELTA_HEADER_BYTES = 1 + 4 + 2 // 7
export const HMI_REG_DELTA_ENTRY_BYTES = 4

export type PlcDriverKind =
  | 'SIEMENS_PLCSIM'
  | 'SIEMENS_S7_TCP'
  | 'MITSUBISHI_GX_SIM2'
  | 'MITSUBISHI_MC_TCP'
  | 'BUILTIN_IEC'

export type PlcConnectionState =
  | 'Configured'
  | 'BridgeReady'
  | 'PlcRunSynced'
  | 'DisconnectedFrozen'

export type SidecarDiagnosticCode =
  | 'ok'
  | 'unauthorized_token'
  | 'port_102_occupied'
  | 'mx_component_missing'
  | 'plc_cpu_stopped'
  | 'watchdog_timeout_frozen'
  | 'live_plc_hardware_forbidden_in_test_mode'

export interface SidecarHandshakeConfig {
  readonly driver: PlcDriverKind
  readonly sessionEpoch: number
  readonly host?: string
  readonly port?: number
  readonly rack?: number
  readonly slot?: number
  readonly logicalStationNumber?: number
  readonly cycleIntervalMs: number
}

export interface SidecarConnectionEvent {
  readonly sessionEpoch: number
  readonly state: PlcConnectionState
  readonly code: SidecarDiagnosticCode
  readonly detail?: string
  readonly requiresAdminForPortRelease?: boolean
}

export interface IoCycleFrame {
  readonly frameType: typeof SIDECAR_FRAME_IO_CYCLE
  readonly sessionEpoch: number
  readonly tick: number
  readonly bitPayload: Uint8Array // 32 bytes
  readonly analogPayload: Int16Array // 64 int16s
}

export interface HmiRegisterEntry {
  readonly regIndex: number
  readonly value: number
}

export interface HmiRegDeltaFrame {
  readonly frameType: typeof SIDECAR_FRAME_HMI_REG_DELTA
  readonly sessionEpoch: number
  readonly entries: readonly HmiRegisterEntry[]
}

export function encodeIoCycleFrame(frame: Omit<IoCycleFrame, 'frameType'>): Uint8Array {
  if (frame.bitPayload.byteLength !== UPI_DI_BYTES) {
    throw new RangeError(`bitPayload must be ${UPI_DI_BYTES} bytes, got ${frame.bitPayload.byteLength}`)
  }
  if (frame.analogPayload.length !== UPI_AI_COUNT) {
    throw new RangeError(
      `analogPayload must contain ${UPI_AI_COUNT} Int16 entries, got ${frame.analogPayload.length}`,
    )
  }

  const out = new Uint8Array(IO_CYCLE_FRAME_BYTES)
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
  view.setUint8(0, SIDECAR_FRAME_IO_CYCLE)
  view.setUint32(1, frame.sessionEpoch >>> 0, true)
  view.setUint32(5, frame.tick >>> 0, true)
  out.set(frame.bitPayload, 9)
  for (let i = 0; i < UPI_AI_COUNT; i++) {
    view.setInt16(41 + i * 2, frame.analogPayload[i] ?? 0, true)
  }
  return out
}

export function decodeIoCycleFrame(bytes: Uint8Array): IoCycleFrame {
  if (bytes.byteLength !== IO_CYCLE_FRAME_BYTES) {
    throw new RangeError(
      `Invalid IO_CYCLE_FRAME length: expected ${IO_CYCLE_FRAME_BYTES}, got ${bytes.byteLength}`,
    )
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const frameType = view.getUint8(0)
  if (frameType !== SIDECAR_FRAME_IO_CYCLE) {
    throw new Error(`Unexpected frame type 0x${frameType.toString(16)}, expected 0x01`)
  }
  const sessionEpoch = view.getUint32(1, true)
  const tick = view.getUint32(5, true)
  const bitPayload = new Uint8Array(UPI_DI_BYTES)
  bitPayload.set(bytes.subarray(9, 9 + UPI_DI_BYTES))
  const analogPayload = new Int16Array(UPI_AI_COUNT)
  for (let i = 0; i < UPI_AI_COUNT; i++) {
    analogPayload[i] = view.getInt16(41 + i * 2, true)
  }
  return {
    frameType: SIDECAR_FRAME_IO_CYCLE,
    sessionEpoch,
    tick,
    bitPayload,
    analogPayload,
  }
}

export function encodeHmiRegDeltaFrame(frame: Omit<HmiRegDeltaFrame, 'frameType'>): Uint8Array {
  const count = frame.entries.length
  const out = new Uint8Array(HMI_REG_DELTA_HEADER_BYTES + count * HMI_REG_DELTA_ENTRY_BYTES)
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
  view.setUint8(0, SIDECAR_FRAME_HMI_REG_DELTA)
  view.setUint32(1, frame.sessionEpoch >>> 0, true)
  view.setUint16(5, count, true)
  for (let i = 0; i < count; i++) {
    const entry = frame.entries[i]!
    if (entry.regIndex < 0 || entry.regIndex >= UPI_HMI_COUNT) {
      throw new RangeError(
        `HMI register index ${entry.regIndex} out of range [0, ${UPI_HMI_COUNT - 1}]`,
      )
    }
    const base = HMI_REG_DELTA_HEADER_BYTES + i * HMI_REG_DELTA_ENTRY_BYTES
    view.setUint16(base, entry.regIndex, true)
    view.setInt16(base + 2, entry.value, true)
  }
  return out
}

export function decodeHmiRegDeltaFrame(bytes: Uint8Array): HmiRegDeltaFrame {
  if (bytes.byteLength < HMI_REG_DELTA_HEADER_BYTES) {
    throw new RangeError(`HMI_REG_DELTA_FRAME truncated: ${bytes.byteLength} bytes`)
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const frameType = view.getUint8(0)
  if (frameType !== SIDECAR_FRAME_HMI_REG_DELTA) {
    throw new Error(`Unexpected frame type 0x${frameType.toString(16)}, expected 0x02`)
  }
  const sessionEpoch = view.getUint32(1, true)
  const count = view.getUint16(5, true)
  const expectedLength = HMI_REG_DELTA_HEADER_BYTES + count * HMI_REG_DELTA_ENTRY_BYTES
  if (bytes.byteLength !== expectedLength) {
    throw new RangeError(
      `Invalid HMI_REG_DELTA_FRAME length: expected ${expectedLength}, got ${bytes.byteLength}`,
    )
  }
  const entries: HmiRegisterEntry[] = []
  for (let i = 0; i < count; i++) {
    const base = HMI_REG_DELTA_HEADER_BYTES + i * HMI_REG_DELTA_ENTRY_BYTES
    const regIndex = view.getUint16(base, true)
    if (regIndex >= UPI_HMI_COUNT) {
      throw new RangeError(`Decoded HMI register index ${regIndex} exceeds ${UPI_HMI_COUNT - 1}`)
    }
    const value = view.getInt16(base + 2, true)
    entries.push({ regIndex, value })
  }
  return {
    frameType: SIDECAR_FRAME_HMI_REG_DELTA,
    sessionEpoch,
    entries,
  }
}

export function isValidSessionTokenHex(tokenHex: string): boolean {
  return /^[0-9a-fA-F]{64}$/.test(tokenHex)
}

/**
 * Safety rail enforcing AGENTS.md: automated tests MUST NEVER open live TCP 102 / SLMP
 * sockets or activate host MX Component / S7ProSim COM drivers.
 */
export function assertHardwareConnectionAllowed(
  isTestEnvironment: boolean,
  driver: PlcDriverKind,
): void {
  if (isTestEnvironment && driver !== 'BUILTIN_IEC') {
    throw new Error('live_plc_hardware_forbidden_in_test_mode')
  }
}

export interface IPlcBridgeAdapter {
  readonly state: PlcConnectionState
  readonly sessionEpoch: number
  connect(config: SidecarHandshakeConfig): Promise<SidecarConnectionEvent>
  exchangeIoCycle(frameBytes: Uint8Array): Promise<Uint8Array | null>
  syncHmiRegisters(frameBytes: Uint8Array): Promise<Uint8Array | null>
  disconnect(): Promise<void>
}

export type LoopbackLogicFn = (
  diBits: Uint8Array,
  aiValues: Int16Array,
  hmiRegisters: Int16Array,
) => { doBits: Uint8Array; aoValues: Int16Array }

/**
 * In-memory deterministic PLC bridge adapter for unit/integration tests and mock mode.
 * Supports 3-state CPU RUN/STOP simulation, sessionEpoch fencing (stale packets dropped),
 * and bidirectional 0x01 / 0x02 binary frame roundtrip without any external sockets or COM.
 */
export class LoopbackMockPlcAdapter implements IPlcBridgeAdapter {
  private _state: PlcConnectionState = 'Configured'
  private _sessionEpoch = 0
  private cpuRunning = false
  private readonly hmiRegisters = new Int16Array(UPI_HMI_COUNT)
  private readonly dirtyPlcHmiIndices = new Set<number>()
  private logic: LoopbackLogicFn

  constructor(logic?: LoopbackLogicFn) {
    this.logic =
      logic ??
      ((diBits, aiValues) => ({
        doBits: new Uint8Array(diBits),
        aoValues: new Int16Array(aiValues),
      }))
  }

  get state(): PlcConnectionState {
    return this._state
  }

  get sessionEpoch(): number {
    return this._sessionEpoch
  }

  setCpuRunState(running: boolean): SidecarConnectionEvent {
    this.cpuRunning = running
    if (this._state === 'BridgeReady' || this._state === 'PlcRunSynced') {
      this._state = running ? 'PlcRunSynced' : 'BridgeReady'
    }
    return {
      sessionEpoch: this._sessionEpoch,
      state: this._state,
      code: running ? 'ok' : 'plc_cpu_stopped',
    }
  }

  setLogic(logic: LoopbackLogicFn): void {
    this.logic = logic
  }

  readHmiRegister(regIndex: number): number {
    return this.hmiRegisters[regIndex] ?? 0
  }

  writeHmiRegisterFromPlc(regIndex: number, value: number): void {
    if (regIndex < 0 || regIndex >= UPI_HMI_COUNT) {
      throw new RangeError(`HMI register index ${regIndex} out of range`)
    }
    this.hmiRegisters[regIndex] = value
    this.dirtyPlcHmiIndices.add(regIndex)
  }

  async connect(config: SidecarHandshakeConfig): Promise<SidecarConnectionEvent> {
    this._sessionEpoch = config.sessionEpoch
    this._state = this.cpuRunning ? 'PlcRunSynced' : 'BridgeReady'
    return {
      sessionEpoch: this._sessionEpoch,
      state: this._state,
      code: this.cpuRunning ? 'ok' : 'plc_cpu_stopped',
    }
  }

  async exchangeIoCycle(frameBytes: Uint8Array): Promise<Uint8Array | null> {
    const incoming = decodeIoCycleFrame(frameBytes)
    if (incoming.sessionEpoch !== this._sessionEpoch) {
      // Stale epoch packet must be dropped per domain invariant #3.
      return null
    }
    if (this._state !== 'PlcRunSynced') {
      return encodeIoCycleFrame({
        sessionEpoch: this._sessionEpoch,
        tick: incoming.tick,
        bitPayload: new Uint8Array(UPI_DI_BYTES),
        analogPayload: new Int16Array(UPI_AI_COUNT),
      })
    }

    const { doBits, aoValues } = this.logic(
      incoming.bitPayload,
      incoming.analogPayload,
      this.hmiRegisters,
    )
    return encodeIoCycleFrame({
      sessionEpoch: this._sessionEpoch,
      tick: incoming.tick,
      bitPayload: doBits,
      analogPayload: aoValues,
    })
  }

  async syncHmiRegisters(frameBytes: Uint8Array): Promise<Uint8Array | null> {
    const incoming = decodeHmiRegDeltaFrame(frameBytes)
    if (incoming.sessionEpoch !== this._sessionEpoch) {
      return null
    }
    const merged = new Map<number, number>()
    for (const entry of incoming.entries) {
      this.hmiRegisters[entry.regIndex] = entry.value
      merged.set(entry.regIndex, this.hmiRegisters[entry.regIndex] ?? 0)
    }
    for (const regIndex of this.dirtyPlcHmiIndices) {
      merged.set(regIndex, this.hmiRegisters[regIndex] ?? 0)
    }
    this.dirtyPlcHmiIndices.clear()

    const outbound: HmiRegisterEntry[] = Array.from(merged.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([regIndex, value]) => ({ regIndex, value }))

    return encodeHmiRegDeltaFrame({
      sessionEpoch: this._sessionEpoch,
      entries: outbound,
    })
  }

  async disconnect(): Promise<void> {
    this._state = 'DisconnectedFrozen'
  }
}
