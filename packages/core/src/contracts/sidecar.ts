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
  | 'GENERIC_MODBUS_TCP'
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
  | 'mx86_sidecar_required'
  | 'plcsim_adv_missing'
  | 'nettoplcsim_required'
  | 'nettoplcsim_non_local_host'
  | 'plc_cpu_stopped'
  | 'plc_not_reachable'
  | 'connection_failed'
  | 'driver_not_supported_on_arch'
  | 'transport_disconnected'
  | 'watchdog_timeout_frozen'
  | 'connection_cancelled'
  | 'invalid_io_mapping'
  | 'live_plc_hardware_forbidden_in_test_mode'

export type SidecarConnectionStage =
  | 'idle'
  | 'sidecar_start'
  | 'bridge_check'
  | 'plc_handshake'
  | 'cpu_status_poll'
  | 'io_cycle_sync'
  | 'hmi_sync'
  | 'transport'

export type PlcFreezeCause =
  | 'none'
  | 'transport_disconnect'
  | 'consecutive_missed_cycles'
  | 'wall_clock_watchdog'
  | 'driver_error'
  | 'manual_disconnect'
  | 'worker_restart'

export type Port102OwnerKind = 'none' | 'nettoplcsim' | 's7dos' | 'other' | 'unknown'

export interface Port102ListenerInfo {
  readonly localAddress: string
  readonly localPort: number
  readonly pid: number
  readonly processName?: string | null
  readonly kind: Port102OwnerKind
  readonly serviceHint?: string | null
}

export interface Port102ProbeSummary {
  readonly listening: boolean
  readonly ownerKind: Port102OwnerKind
  readonly ownerProcessName?: string | null
  readonly ownerPid?: number | null
  readonly serviceHint?: string | null
  readonly netToPlcSimRunning?: boolean
  readonly plcSimProcessRunning?: boolean
  readonly listeners?: readonly Port102ListenerInfo[]
}

export interface SidecarFirstErrorRecord {
  readonly stage: SidecarConnectionStage
  readonly code: SidecarDiagnosticCode
  readonly rawError: string
  readonly detail?: string
  readonly timestampIso: string
  readonly elapsedMs?: number
}

export function formatSidecarConnectionStage(stage?: SidecarConnectionStage): string {
  switch (stage) {
    case 'sidecar_start':
      return '本机通讯服务启动'
    case 'bridge_check':
      return 'NetToPLCSim / 桥接入口检查'
    case 'plc_handshake':
      return 'PLC 协议握手'
    case 'cpu_status_poll':
      return 'CPU 运行状态读取'
    case 'io_cycle_sync':
      return '周期 I/O 读写'
    case 'hmi_sync':
      return 'HMI 寄存器同步'
    case 'transport':
      return '本地通讯传输链路'
    default:
      return '未启动'
  }
}

export interface SidecarIoMappingRule {
  readonly portId: string
  readonly kind: 'DI' | 'DO' | 'AI' | 'AO'
  readonly upiChannel: number
  readonly plcAddress: string
  readonly frameSlot?: number
}

export interface SidecarHmiBindingRule {
  readonly regIndex: number
  readonly plcAddress: string
}

export interface SidecarHandshakeConfig {
  readonly driver: PlcDriverKind
  readonly sessionEpoch: number
  readonly host?: string
  readonly port?: number
  readonly rack?: number
  readonly slot?: number
  readonly siemensCpuModel?: 'S7_1200' | 'S7_1500' | 'S7_200_SMART' | 'S7_300' | 'S7_400'
  readonly logicalStationNumber?: number
  readonly cycleIntervalMs: number
  readonly cpuRunning?: boolean
  readonly plcsimVariant?: 'S7_1500_ADV' | 'S7_1200_G1_NETTOPLCSIM'
  readonly mcProtocol?: 'MC_3E' | 'MODBUS_TCP'
  readonly modbusUnitId?: number
  readonly modbusZeroBased?: boolean
  readonly modbusRunCoilAddress?: string
  readonly ioMappings?: readonly SidecarIoMappingRule[]
  readonly hmiBindings?: readonly SidecarHmiBindingRule[]
}

export interface PlcAutoProbeCandidate {
  readonly driver: PlcDriverKind
  readonly label: string
  readonly port: number
  readonly reachable: boolean
  readonly recommended: boolean
  readonly confidence: 'high' | 'medium' | 'fallback' | 'none'
  readonly detectedModel?: string | null
  readonly detail: string
  readonly siemensCpuModel?: 'S7_1200' | 'S7_1500' | 'S7_200_SMART' | 'S7_300' | 'S7_400' | null
  readonly rack?: number | null
  readonly slot?: number | null
  readonly modbusUnitId?: number | null
  readonly rttMs?: number | null
}

export interface PlcAutoProbeReport {
  readonly host: string
  readonly timestampIso: string
  readonly recommendedDriver?: PlcDriverKind | null
  readonly fallbackToGenericModbus: boolean
  readonly summary: string
  readonly candidates: readonly PlcAutoProbeCandidate[]
}

export type ParsePlcProbeTargetResult =
  | {
      readonly ok: true
      readonly host: string
      readonly port: number | null
      readonly normalized: string
    }
  | {
      readonly ok: false
      readonly message: string
    }

/**
 * Enforces the product offline LAN-only network boundary (`PRODUCT.md` §3):
 * allows only loopback (`localhost`, `127.0.0.0/8`, `::1`), RFC 1918 private LANs
 * (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), RFC 3927/4193/4291 link-local / ULA
 * (`169.254.0.0/16`, `fc00::/7`, `fe80::/10`), and single-label or `.local`/`.lan`/`.internal`/`.home.arpa`
 * intranet hostnames. Rejects public IPv4/IPv6 addresses and public internet domains.
 */
export function isAllowedLanPlcHost(rawHost: string): boolean {
  const trimmed = rawHost.trim().toLowerCase()
  if (!trimmed) return false
  const host = trimmed.startsWith('[') && trimmed.endsWith(']')
    ? trimmed.slice(1, -1)
    : trimmed
  const zoneStripped = host.includes('%') ? host.slice(0, host.indexOf('%')) : host
  if (!zoneStripped) return false

  if (zoneStripped === 'localhost') return true

  // Strict IPv4 check
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(zoneStripped)
  if (ipv4Match) {
    const a = Number.parseInt(ipv4Match[1]!, 10)
    const b = Number.parseInt(ipv4Match[2]!, 10)
    const c = Number.parseInt(ipv4Match[3]!, 10)
    const d = Number.parseInt(ipv4Match[4]!, 10)
    if (a > 255 || b > 255 || c > 255 || d > 255) return false
    if (a === 127) return true
    if (a === 10) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 169 && b === 254) return true
    return false
  }

  // IPv6 check
  if (zoneStripped.includes(':')) {
    if (!/^[0-9a-f:.]+$/.test(zoneStripped)) return false
    if (zoneStripped === '::1' || zoneStripped === '0:0:0:0:0:0:0:1') return true
    if (/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.test(zoneStripped)) {
      return isAllowedLanPlcHost(zoneStripped.slice(7))
    }
    if (/^(fc|fd)[0-9a-f]{2}:/.test(zoneStripped)) return true
    if (/^fe[89ab][0-9a-f]:/.test(zoneStripped)) return true
    return false
  }

  // Reject purely numeric / malformed dotted literals
  if (/^\d+(?:\.\d+)*$/.test(zoneStripped)) return false

  // Local intranet hostnames: single-label NetBIOS/mDNS host or explicit LAN suffix
  if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(zoneStripped)) return true
  if (
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.(local|lan|internal|home\.arpa)$/.test(
      zoneStripped,
    )
  ) {
    return true
  }
  return false
}

function rejectIfPublicHost(host: string): ParsePlcProbeTargetResult | null {
  if (isAllowedLanPlcHost(host)) return null
  return {
    ok: false,
    message: `出于纯离线实训机房安全边界，仅允许探测本机环回（127.0.0.1 / localhost）或局域网私有地址（10.x / 172.16-31.x / 192.168.x / 169.254.x），禁止探测公网地址 "${host}"。`,
  }
}

/**
 * Parses a PLC auto-probe target accepting plain IP/hostname (`192.168.0.1`)
 * or `IP:Port` (`192.168.1.10:5020`, `[::1]:5020`, including fullwidth Chinese colon `：`).
 * Rejects whitespace, control characters, CLI flag prefixes (`-`), public internet hosts, or out-of-range ports.
 */
export function parsePlcProbeTarget(raw: string): ParsePlcProbeTargetResult {
  const normalized = raw.trim().replace(/：/g, ':')
  if (!normalized) {
    return {
      ok: false,
      message: '请先填写 PLC IP 或 IP:端口（如 192.168.0.1 或 192.168.1.10:5020）。',
    }
  }
  if (normalized.startsWith('-') || /[\s\x00-\x1f]/.test(normalized)) {
    return {
      ok: false,
      message: '目标地址格式无效：请勿包含空格、控制字符或非法前缀。',
    }
  }
  if (normalized.startsWith('[')) {
    const closeIdx = normalized.indexOf(']')
    if (closeIdx <= 1) {
      return { ok: false, message: 'IPv6 地址缺少闭合括号 `]`。' }
    }
    const ipv6Host = normalized.slice(1, closeIdx)
    const rest = normalized.slice(closeIdx + 1)
    if (!rest) {
      const lanErr = rejectIfPublicHost(ipv6Host)
      if (lanErr) return lanErr
      return { ok: true, host: ipv6Host, port: null, normalized: ipv6Host }
    }
    if (!rest.startsWith(':') || !/^\d+$/.test(rest.slice(1))) {
      return { ok: false, message: '自定义端口格式无效，请填写 `IP:端口`（1~65535）。' }
    }
    const port = Number.parseInt(rest.slice(1), 10)
    if (port < 1 || port > 65535) {
      return { ok: false, message: `端口号 ${port} 超出有效范围（1~65535）。` }
    }
    const lanErr = rejectIfPublicHost(ipv6Host)
    if (lanErr) return lanErr
    return { ok: true, host: ipv6Host, port, normalized: `[${ipv6Host}]:${port}` }
  }

  const firstColon = normalized.indexOf(':')
  const lastColon = normalized.lastIndexOf(':')
  if (firstColon >= 0 && firstColon === lastColon) {
    const hostPart = normalized.slice(0, firstColon)
    const portPart = normalized.slice(firstColon + 1)
    if (!hostPart) {
      return { ok: false, message: '缺少目标 IP 地址，请填写如 `192.168.1.10:5020`。' }
    }
    if (!/^\d+$/.test(portPart)) {
      return { ok: false, message: `端口 "${portPart}" 须为 1~65535 的数字。` }
    }
    const port = Number.parseInt(portPart, 10)
    if (port < 1 || port > 65535) {
      return { ok: false, message: `端口号 ${port} 超出有效范围（1~65535）。` }
    }
    const lanErr = rejectIfPublicHost(hostPart)
    if (lanErr) return lanErr
    return { ok: true, host: hostPart, port, normalized: `${hostPart}:${port}` }
  }

  const lanErr = rejectIfPublicHost(normalized)
  if (lanErr) return lanErr
  return { ok: true, host: normalized, port: null, normalized }
}

export interface SidecarConnectionEvent {
  readonly sessionEpoch: number
  readonly state: PlcConnectionState
  readonly code: SidecarDiagnosticCode
  readonly detail?: string
  readonly requiresAdminForPortRelease?: boolean
  readonly failureStage?: SidecarConnectionStage
  readonly rawError?: string
  readonly handshakeDurationMs?: number
  readonly port102Probe?: Port102ProbeSummary
}

export function formatSidecarDiagnostic(event: {
  readonly code: SidecarDiagnosticCode
  readonly detail?: string
  readonly requiresAdminForPortRelease?: boolean
  readonly failureStage?: SidecarConnectionStage
  readonly rawError?: string
  readonly freezeCause?: PlcFreezeCause
  readonly port102Probe?: Port102ProbeSummary
  readonly missedCycles?: number
  readonly watchdogTimeoutMs?: number
  readonly cycleIntervalMs?: number
  readonly freezeElapsedMs?: number
}): string {
  switch (event.code) {
    case 'ok':
      return 'PLC 桥接同步正常（RUN 态周期交换中）'
    case 'plc_cpu_stopped':
      if (event.rawError?.includes('s7_read_status_failed')) {
        return `S7 连接已建立，但读取 CPU 状态受限（常见原因：博途未勾选「允许 PUT/GET 通信访问」；底层异常：${event.rawError}）。`
      }
      return event.detail
        ? `桥接已就绪（${event.detail}），但外部 PLC CPU 处于 STOP 态——请在博途 / GX Works2 中将 CPU 拨至 RUN。`
        : '桥接已就绪，但外部 PLC CPU 处于 STOP 态——请在博途 / GX Works2 中将 CPU 拨至 RUN。'
    case 'port_102_occupied': {
      const ownerSummary = event.port102Probe?.ownerProcessName
        ? `${event.port102Probe.ownerProcessName}${event.port102Probe.ownerPid ? ` (PID ${event.port102Probe.ownerPid})` : ''}${event.port102Probe.serviceHint ? ` · ${event.port102Probe.serviceHint}` : ''}`
        : event.detail
      if (event.requiresAdminForPortRelease) {
        return `TCP 102 端口已被${ownerSummary ? ` ${ownerSummary} ` : '西门子 S7DOS 服务'}占用，非 NetToPLCSim 监听；当前为普通标准账户无权停服，请联系管理员启动 NetToPLCSim 桥接或改用内置教学软 PLC。`
      }
      return `TCP 102 端口正被${ownerSummary ? ` ${ownerSummary} ` : '其他服务（常见于 S7DOS）'}占用，非 NetToPLCSim 监听；请以管理员身份运行 NetToPLCSim 停止 S7DOS 服务并开启转发后重连。`
    }
    case 'mx_component_missing':
      return '未检测到宿主机安装三菱 MX Component（v4 32位 / v5 64位），请先安装官方驱动或切换内置教学软 PLC。'
    case 'mx86_sidecar_required':
      return '检测到宿主机仅安装 32 位 MX Component v4，系统将自动切换至独立 x86 STA 桥接进程（plc-bridge-mx86.exe）。'
    case 'plcsim_adv_missing':
      return '未检测到 PLCSIM Advanced 运行时 API；经典 S7-1200 (G1) 请切换「标准 S7-PLCSIM + NetToPLCSim」通道。'
    case 'nettoplcsim_non_local_host':
      return event.detail
        ? `G1 通道地址配置有误：${event.detail}。若需连接局域网其他主机或实体 PLC，请切换「西门子实体 PLC 以太网」通道。`
        : 'G1 通道须填写本机 NetToPLCSim 监听地址（通常为 127.0.0.1），仿真 CPU 内部 IP（如 192.168.0.1）应填在 NetToPLCSim 的 Plcsim IP 栏中。'
    case 'nettoplcsim_required':
      return event.detail
        ? `${event.detail}；请启动本机 NetToPLCSim 并将仿真器映射至本机 102 端口，同时确认博途板载 DI 的 Process image 已设为 None。`
        : '请先启动本地 NetToPLCSim 并将仿真器映射至 127.0.0.1:102，并确保博途硬件组态中板载 DI 的 Process image 设为 None。'
    case 'plc_not_reachable':
      return `无法连接到目标 PLC 地址${event.detail ? `（${event.detail}）` : ''}，请检查监听地址/网线、机架槽位、PUT/GET 权限与防火墙设置。`
    case 'transport_disconnected': {
      const causeText = event.rawError ?? event.detail
      return `外部 PLC 传输链路已中断${causeText ? `（${causeText}）` : ''}，已立即安全冻结并清零全部 DO/AO 输出（非连续丢帧超时）。`
    }
    case 'watchdog_timeout_frozen': {
      const stagePrefix = event.failureStage ? `[${formatSidecarConnectionStage(event.failureStage)}] ` : ''
      const causeDetail = event.rawError ?? event.detail
      const watchdogMs =
        event.watchdogTimeoutMs && event.watchdogTimeoutMs > 0
          ? Math.round(event.watchdogTimeoutMs)
          : 60
      if (event.freezeCause === 'wall_clock_watchdog') {
        return `${stagePrefix}已超过 ${watchdogMs} ms 看门狗上限未完成同步${causeDetail ? `（${causeDetail}）` : ''}，已自动安全冻结并清零全部 DO/AO 输出。`
      }
      const missCount = event.missedCycles && event.missedCycles > 0 ? event.missedCycles : 3
      const actualWindowMs =
        event.freezeElapsedMs && event.freezeElapsedMs > 0
          ? Math.round(event.freezeElapsedMs)
          : event.cycleIntervalMs && event.cycleIntervalMs > 0
            ? Math.round(missCount * event.cycleIntervalMs)
            : watchdogMs
      return `${stagePrefix}外部 PLC 运行中连续 ${missCount} 周期无响应（累计约 ${actualWindowMs} ms）${causeDetail ? `（${causeDetail}）` : ''}，已自动安全冻结并清零全部 DO/AO 输出。`
    }
    case 'unauthorized_token':
      return '本地 Sidecar 会话令牌校验失败（HTTP 403），请重启桥接会话。'
    case 'driver_not_supported_on_arch':
      return `当前 Sidecar 架构不支持所选驱动${event.detail ? `（${event.detail}）` : ''}。`
    case 'connection_cancelled':
      return '已手动取消本次 PLC 连接探测。'
    case 'invalid_io_mapping':
      return event.detail
        ? `I/O 映射校验未通过，已阻止下发到 PLC：${event.detail}`
        : 'I/O 映射表存在非法地址、方向冲突或重复点位，已阻止连接；请先在 I/O 映射表中修正标红项。'
    case 'live_plc_hardware_forbidden_in_test_mode':
      return '当前处于自动化测试 / Mock 隔离模式，禁止直连局域网实体 PLC 或宿主机 COM 组件。'
    case 'connection_failed': {
      const stagePrefix = event.failureStage ? `[${formatSidecarConnectionStage(event.failureStage)}] ` : ''
      const reason = event.detail ?? event.rawError
      return `${stagePrefix}PLC 桥接异常${reason ? `：${reason}` : ''}，请核对通讯参数与原始错误码后重试或切换内置软 PLC。`
    }
  }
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
  exchangeIoCycle(frameBytes: Uint8Array, timeoutMs?: number): Promise<Uint8Array | null>
  syncHmiRegisters(frameBytes: Uint8Array, timeoutMs?: number): Promise<Uint8Array | null>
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

export interface SidecarWebSocketLike {
  readonly readyState: number
  binaryType: string
  onopen: ((ev: unknown) => void) | null
  onmessage: ((ev: { data: unknown }) => void) | null
  onerror: ((ev: unknown) => void) | null
  onclose: ((ev: unknown) => void) | null
  send(data: string | Uint8Array | ArrayBuffer): void
  close(code?: number, reason?: string): void
}

export type SidecarWebSocketFactory = (url: string) => SidecarWebSocketLike

export interface WebSocketPlcBridgeOptions {
  readonly port: number
  readonly sessionTokenHex: string
  readonly host?: string
  readonly requestTimeoutMs?: number
  readonly handshakeTimeoutMs?: number
  readonly createWebSocket?: SidecarWebSocketFactory
  readonly onConnectionEvent?: (event: SidecarConnectionEvent) => void
  readonly onDisconnect?: (reason: string) => void
}

type TimerHandle = unknown

interface GlobalTimersLike {
  setTimeout(cb: () => void, ms: number): TimerHandle
  clearTimeout(handle: TimerHandle): void
}

function scheduleTimer(cb: () => void, ms: number): TimerHandle {
  const g = globalThis as unknown as GlobalTimersLike
  return g.setTimeout(cb, ms)
}

function cancelTimer(handle: TimerHandle): void {
  const g = globalThis as unknown as GlobalTimersLike
  g.clearTimeout(handle)
}

async function normalizeWsBinaryPayload(data: unknown): Promise<Uint8Array | null> {
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  }
  if (
    typeof data === 'object' &&
    data !== null &&
    typeof (data as { arrayBuffer?: unknown }).arrayBuffer === 'function'
  ) {
    const buf = await (data as { arrayBuffer(): Promise<ArrayBuffer> }).arrayBuffer()
    return new Uint8Array(buf)
  }
  return null
}

/**
 * Real loopback WebSocket adapter (`ws://127.0.0.1:<port>/ws?token=<hex>`) talking to
 * `.NET 10` `plc-bridge-x64.exe` / `plc-bridge-mx86.exe` (or a loopback mock WebSocket server).
 * Works in Browser, WebWorker, and Node >=22 without DOM-only imports.
 */
export class WebSocketPlcBridgeAdapter implements IPlcBridgeAdapter {
  private readonly url: string
  private readonly requestTimeoutMs: number
  private readonly handshakeTimeoutMs: number
  private readonly createWebSocket: SidecarWebSocketFactory
  private readonly onConnectionEvent?: (event: SidecarConnectionEvent) => void
  private readonly onDisconnect?: (reason: string) => void

  private ws: SidecarWebSocketLike | null = null
  private _state: PlcConnectionState = 'Configured'
  private _sessionEpoch = 0
  private nextIoWireSeq = 0
  private pendingHandshake: {
    resolve: (evt: SidecarConnectionEvent) => void
    reject: (err: Error) => void
    timer: TimerHandle
  } | null = null
  private pendingIo: {
    resolve: (bytes: Uint8Array | null) => void
    reject: (err: Error) => void
    timer: TimerHandle
    expectedEpoch: number
    expectedWireSeq: number
    originalTick: number
  } | null = null
  private pendingHmi: {
    resolve: (bytes: Uint8Array | null) => void
    reject: (err: Error) => void
    timer: TimerHandle
    expectedEpoch: number
  } | null = null

  constructor(options: WebSocketPlcBridgeOptions) {
    if (!isValidSessionTokenHex(options.sessionTokenHex)) {
      throw new Error('unauthorized_token')
    }
    const host = options.host ?? '127.0.0.1'
    this.url = `ws://${host}:${options.port}/ws?token=${options.sessionTokenHex}`
    this.requestTimeoutMs = options.requestTimeoutMs ?? 45
    this.handshakeTimeoutMs = options.handshakeTimeoutMs ?? 8000
    this.onConnectionEvent = options.onConnectionEvent
    this.onDisconnect = options.onDisconnect
    this.createWebSocket =
      options.createWebSocket ??
      ((url: string) => {
        const WsCtor = (globalThis as { WebSocket?: new (u: string) => SidecarWebSocketLike })
          .WebSocket
        if (!WsCtor) {
          throw new Error('websocket_unavailable_in_runtime')
        }
        return new WsCtor(url)
      })
  }

  get state(): PlcConnectionState {
    return this._state
  }

  get sessionEpoch(): number {
    return this._sessionEpoch
  }

  private rejectAllPending(reason: string): void {
    const err = new Error(reason)
    if (this.pendingHandshake) {
      cancelTimer(this.pendingHandshake.timer)
      const p = this.pendingHandshake
      this.pendingHandshake = null
      p.reject(err)
    }
    if (this.pendingIo) {
      cancelTimer(this.pendingIo.timer)
      const p = this.pendingIo
      this.pendingIo = null
      p.reject(err)
    }
    if (this.pendingHmi) {
      cancelTimer(this.pendingHmi.timer)
      const p = this.pendingHmi
      this.pendingHmi = null
      p.reject(err)
    }
  }

  private openSocket(): Promise<SidecarWebSocketLike> {
    if (this.ws && this.ws.readyState === 1) {
      return Promise.resolve(this.ws)
    }
    if (this.ws) {
      try {
        this.ws.close()
      } catch {
        // ignore stale close
      }
      this.ws = null
    }

    return new Promise<SidecarWebSocketLike>((resolve, reject) => {
      const ws = this.createWebSocket(this.url)
      ws.binaryType = 'arraybuffer'
      let opened = false

      const openTimer = scheduleTimer(() => {
        if (!opened) {
          try {
            ws.close()
          } catch {
            // ignore
          }
          reject(new Error('sidecar_ws_open_timeout'))
        }
      }, Math.max(2500, this.handshakeTimeoutMs))

      ws.onopen = () => {
        opened = true
        cancelTimer(openTimer)
        this.ws = ws
        resolve(ws)
      }

      ws.onerror = () => {
        if (!opened) {
          cancelTimer(openTimer)
          reject(new Error('sidecar_ws_connect_failed'))
        }
      }

      ws.onclose = (ev: unknown) => {
        cancelTimer(openTimer)
        const closeObj =
          typeof ev === 'object' && ev !== null
            ? (ev as { code?: number; reason?: string })
            : undefined
        const closeMeta =
          closeObj && typeof closeObj.code === 'number'
            ? `(code=${closeObj.code}${closeObj.reason ? `,reason=${closeObj.reason}` : ''})`
            : ''
        const closeReason = `sidecar_ws_closed${closeMeta}`
        const wasCurrent = this.ws === ws
        if (wasCurrent) {
          this.ws = null
          this._state = 'DisconnectedFrozen'
          this.rejectAllPending(closeReason)
          this.onDisconnect?.(closeReason)
        } else if (!opened) {
          reject(new Error(`sidecar_ws_closed_before_open${closeMeta}`))
        }
      }

      ws.onmessage = (evt) => {
        if (typeof evt.data === 'string') {
          try {
            const parsed = JSON.parse(evt.data) as SidecarConnectionEvent
            if (parsed && typeof parsed.state === 'string') {
              if (parsed.sessionEpoch === this._sessionEpoch || this.pendingHandshake) {
                this._state = parsed.state
                this.onConnectionEvent?.(parsed)
                if (this.pendingHandshake) {
                  cancelTimer(this.pendingHandshake.timer)
                  const p = this.pendingHandshake
                  this.pendingHandshake = null
                  p.resolve(parsed)
                }
              } else if (
                parsed.sessionEpoch === this._sessionEpoch - 1 &&
                (parsed.rawError || parsed.detail)
              ) {
                // Forward delayed raw driver exception from the immediately preceding frozen epoch
                // strictly for root-cause diagnostics (never mutating active state or UPI).
                this.onConnectionEvent?.(parsed)
              }
            }
          } catch {
            // ignore malformed JSON
          }
          return
        }

        void normalizeWsBinaryPayload(evt.data).then((bytes) => {
          if (!bytes || bytes.byteLength === 0) return
          const frameType = bytes[0]
          if (frameType === SIDECAR_FRAME_IO_CYCLE && this.pendingIo) {
            if (bytes.byteLength >= 9) {
              const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
              const replyEpoch = view.getUint32(1, true)
              const replyWireSeq = view.getUint32(5, true)
              if (
                replyEpoch !== this.pendingIo.expectedEpoch ||
                replyWireSeq !== this.pendingIo.expectedWireSeq
              ) {
                // Discard stale / delayed IO_CYCLE reply from an earlier timed-out request or epoch
                // even when simulation kernel stepping is paused and kernel `tick` stays frozen.
                return
              }
            }
            cancelTimer(this.pendingIo.timer)
            const p = this.pendingIo
            this.pendingIo = null
            if (bytes.byteLength >= 9) {
              const restored = new Uint8Array(bytes)
              new DataView(restored.buffer, restored.byteOffset, restored.byteLength).setUint32(
                5,
                p.originalTick >>> 0,
                true,
              )
              p.resolve(restored)
            } else {
              p.resolve(bytes)
            }
          } else if (frameType === SIDECAR_FRAME_HMI_REG_DELTA && this.pendingHmi) {
            if (bytes.byteLength >= 5) {
              const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
              const replyEpoch = view.getUint32(1, true)
              if (replyEpoch !== this.pendingHmi.expectedEpoch) {
                return
              }
            }
            cancelTimer(this.pendingHmi.timer)
            const p = this.pendingHmi
            this.pendingHmi = null
            p.resolve(bytes)
          }
        })
      }
    })
  }

  async connect(config: SidecarHandshakeConfig): Promise<SidecarConnectionEvent> {
    const ws = await this.openSocket()
    this._sessionEpoch = config.sessionEpoch

    return new Promise<SidecarConnectionEvent>((resolve, reject) => {
      if (this.pendingHandshake) {
        cancelTimer(this.pendingHandshake.timer)
      }
      const timer = scheduleTimer(() => {
        this.pendingHandshake = null
        reject(new Error(`sidecar_handshake_timeout(${this.handshakeTimeoutMs}ms)`))
      }, this.handshakeTimeoutMs)

      this.pendingHandshake = { resolve, reject, timer }
      ws.send(JSON.stringify(config))
    })
  }

  sendControlMessage(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(payload))
    }
  }

  async exchangeIoCycle(frameBytes: Uint8Array, timeoutMs?: number): Promise<Uint8Array | null> {
    const ws = this.ws
    if (!ws || ws.readyState !== 1) {
      throw new Error('sidecar_ws_not_open')
    }
    const effectiveTimeoutMs =
      timeoutMs !== undefined && Number.isFinite(timeoutMs)
        ? Math.max(10, Math.round(timeoutMs))
        : this.requestTimeoutMs
    const wireBytes = new Uint8Array(frameBytes)
    const headerView =
      wireBytes.byteLength >= 9
        ? new DataView(wireBytes.buffer, wireBytes.byteOffset, wireBytes.byteLength)
        : null
    const expectedEpoch = headerView ? headerView.getUint32(1, true) : this._sessionEpoch
    const originalTick = headerView ? headerView.getUint32(5, true) : 0
    this.nextIoWireSeq = ((this.nextIoWireSeq + 1) >>> 0) || 1
    const expectedWireSeq = this.nextIoWireSeq
    if (headerView) {
      headerView.setUint32(5, expectedWireSeq, true)
    }

    return new Promise<Uint8Array | null>((resolve, reject) => {
      if (this.pendingIo) {
        cancelTimer(this.pendingIo.timer)
        this.pendingIo.resolve(null)
      }
      const timer = scheduleTimer(() => {
        this.pendingIo = null
        reject(new Error(`sidecar_io_cycle_timeout(${effectiveTimeoutMs}ms)`))
      }, effectiveTimeoutMs)

      this.pendingIo = { resolve, reject, timer, expectedEpoch, expectedWireSeq, originalTick }
      ws.send(wireBytes)
    })
  }

  async syncHmiRegisters(frameBytes: Uint8Array, timeoutMs?: number): Promise<Uint8Array | null> {
    const ws = this.ws
    if (!ws || ws.readyState !== 1) {
      throw new Error('sidecar_ws_not_open')
    }
    const effectiveTimeoutMs =
      timeoutMs !== undefined && Number.isFinite(timeoutMs)
        ? Math.max(10, Math.round(timeoutMs))
        : this.requestTimeoutMs
    const expectedEpoch =
      frameBytes.byteLength >= 5
        ? new DataView(frameBytes.buffer, frameBytes.byteOffset, frameBytes.byteLength).getUint32(1, true)
        : this._sessionEpoch

    return new Promise<Uint8Array | null>((resolve, reject) => {
      if (this.pendingHmi) {
        cancelTimer(this.pendingHmi.timer)
        this.pendingHmi.resolve(null)
      }
      const timer = scheduleTimer(() => {
        this.pendingHmi = null
        reject(new Error(`sidecar_hmi_sync_timeout(${effectiveTimeoutMs}ms)`))
      }, effectiveTimeoutMs)

      this.pendingHmi = { resolve, reject, timer, expectedEpoch }
      ws.send(frameBytes)
    })
  }

  async disconnect(): Promise<void> {
    this._state = 'DisconnectedFrozen'
    this.rejectAllPending('sidecar_disconnected_by_client')
    const ws = this.ws
    this.ws = null
    if (ws) {
      ws.onclose = null
      ws.onmessage = null
      ws.onerror = null
      try {
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'session_freeze', sessionEpoch: this._sessionEpoch }))
        }
      } catch {
        // ignore send errors on half-closed socket
      }
      try {
        ws.close(1000, 'client_disconnect')
      } catch {
        // ignore
      }
    }
  }
}
