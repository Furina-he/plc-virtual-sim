import {
  formatSidecarConnectionStage,
  type PlcAutoProbeReport,
  type PlcConnectionConfig,
  type PlcDriverKind,
  type Port102ProbeSummary,
  type SidecarConnectionStage,
  type SidecarFirstErrorRecord,
} from '@plc-sim/core'
import type { PlcBridgeSessionSnapshot } from '@plc-sim/sim-worker'
import type { SidecarEnvProbeIpcReport } from '../../electron/preload'

export type SidecarLaunchStatus =
  | 'idle'
  | 'starting'
  | 'handshaking'
  | 'ready'
  | 'mock_loopback'
  | 'failed'
  | 'exited'

export interface SidecarLaunchState {
  readonly status: SidecarLaunchStatus
  readonly port?: number | null
  readonly arch?: 'x64' | 'mx86' | 'mock'
  readonly errorCode?: string
  readonly errorMessage?: string
  readonly timestampIso?: string
}

export interface SidecarEnvProbeViewState {
  readonly status: 'idle' | 'loading' | 'ready' | 'unavailable'
  readonly report?: SidecarEnvProbeIpcReport | null
  readonly unavailableCode?: string
  readonly unavailableMessage?: string
  readonly updatedAtIso?: string
}

export interface PlcAutoProbeViewState {
  readonly status: 'idle' | 'probing' | 'ready' | 'error'
  readonly report?: PlcAutoProbeReport | null
  readonly errorMessage?: string
  readonly updatedAtIso?: string
}

export type PlcStepTone = 'ok' | 'warn' | 'err' | 'active' | 'idle'

export interface PlcConnectionStepItem {
  readonly id: 'sidecar' | 'bridge' | 'handshake' | 'cycle'
  readonly label: string
  readonly tone: PlcStepTone
  readonly summary: string
  readonly detail?: string
}

export interface PlcFirstErrorDisplay {
  readonly stage: SidecarConnectionStage
  readonly stageLabel: string
  readonly code: string
  readonly rawError: string
  readonly detail?: string
  readonly elapsedMs?: number
  readonly timestampIso?: string
}

export function isSiemensG1NetToPlcSim(
  driver: PlcDriverKind,
  plcConfig: PlcConnectionConfig,
): boolean {
  return (
    driver === 'SIEMENS_PLCSIM' &&
    (plcConfig.plcsimVariant ?? 'S7_1200_G1_NETTOPLCSIM') === 'S7_1200_G1_NETTOPLCSIM'
  )
}

export function isLikelyLocalAddress(
  host: string | undefined,
  localIpv4Addresses?: readonly string[] | null,
): boolean {
  const trimmed = host?.trim() ?? ''
  if (!trimmed) return true
  const lower = trimmed.toLowerCase()
  if (
    lower === '127.0.0.1' ||
    lower === 'localhost' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.startsWith('127.')
  ) {
    return true
  }
  if (localIpv4Addresses && localIpv4Addresses.length > 0) {
    return localIpv4Addresses.some((ip) => ip.trim().toLowerCase() === lower)
  }
  return false
}

export function resolveEffectivePort102Probe(
  bridge?: PlcBridgeSessionSnapshot | null,
  envReport?: SidecarEnvProbeIpcReport | null,
): Port102ProbeSummary | null {
  if (bridge?.port102Probe) {
    return bridge.port102Probe
  }
  if (!envReport) return null
  if (
    envReport.port102OwnerKind !== undefined &&
    envReport.port102OwnerKind !== null
  ) {
    return {
      listening: Boolean(envReport.localhostPort102Listening),
      ownerKind: envReport.port102OwnerKind,
      ownerProcessName: envReport.port102OwnerProcessName ?? null,
      ownerPid: envReport.port102OwnerPid ?? null,
      serviceHint: envReport.port102ServiceHint ?? null,
      netToPlcSimRunning: Boolean(envReport.netToPlcSimRunning),
      plcSimProcessRunning: Boolean(envReport.plcSimProcessRunning),
      listeners: envReport.port102Listeners ?? undefined,
    }
  }
  if (envReport.localhostPort102Listening !== undefined && envReport.localhostPort102Listening !== null) {
    return {
      listening: envReport.localhostPort102Listening,
      ownerKind: envReport.localhostPort102Listening ? 'unknown' : 'none',
    }
  }
  return null
}

function formatPort102ProcessBadge(probe: Port102ProbeSummary): string {
  const name = probe.ownerProcessName?.trim() || '未知进程'
  const pid = probe.ownerPid ? `PID ${probe.ownerPid}` : ''
  const hint = probe.serviceHint?.trim() || ''
  return [name, pid, hint].filter(Boolean).join(' · ')
}

export function resolveFirstErrorDisplay(input: {
  readonly bridge?: PlcBridgeSessionSnapshot | null
  readonly sidecarLaunch?: SidecarLaunchState
}): PlcFirstErrorDisplay | null {
  const { bridge, sidecarLaunch } = input

  if (sidecarLaunch?.status === 'failed' || sidecarLaunch?.status === 'exited') {
    const raw =
      sidecarLaunch.errorMessage?.trim() ||
      sidecarLaunch.errorCode ||
      'local_sidecar_unavailable'
    return {
      stage: 'sidecar_start',
      stageLabel: formatSidecarConnectionStage('sidecar_start'),
      code: sidecarLaunch.errorCode ?? 'sidecar_start_failed',
      rawError: raw,
      timestampIso: sidecarLaunch.timestampIso,
    }
  }

  const firstErr: SidecarFirstErrorRecord | undefined = bridge?.firstError
  if (firstErr) {
    return {
      stage: firstErr.stage,
      stageLabel: formatSidecarConnectionStage(firstErr.stage),
      code: firstErr.code,
      rawError: firstErr.rawError,
      detail: firstErr.detail,
      elapsedMs: firstErr.elapsedMs,
      timestampIso: firstErr.timestampIso,
    }
  }

  if (bridge && bridge.diagnosticCode !== 'ok' && bridge.diagnosticCode !== 'plc_cpu_stopped') {
    const stage: SidecarConnectionStage = bridge.failureStage ?? bridge.currentStage ?? 'plc_handshake'
    return {
      stage,
      stageLabel: formatSidecarConnectionStage(stage),
      code: bridge.diagnosticCode,
      rawError: bridge.diagnosticDetail ?? bridge.diagnosticCode,
      detail: bridge.diagnosticDetail,
    }
  }

  return null
}

export function buildPlcConnectionStepDiagnostics(input: {
  readonly driver: PlcDriverKind
  readonly plcConfig: PlcConnectionConfig
  readonly bridge?: PlcBridgeSessionSnapshot | null
  readonly sidecarLaunch?: SidecarLaunchState
  readonly envProbe?: SidecarEnvProbeViewState
}): readonly PlcConnectionStepItem[] {
  const { driver, plcConfig, bridge, sidecarLaunch, envProbe } = input
  const isG1 = isSiemensG1NetToPlcSim(driver, plcConfig)
  const isPlcSimAdv = driver === 'SIEMENS_PLCSIM' && !isG1
  const envReport = envProbe?.report ?? null
  const port102Probe = resolveEffectivePort102Probe(bridge, envReport)
  const effectiveHost =
    plcConfig.host?.trim() ||
    (driver === 'SIEMENS_PLCSIM'
      ? '127.0.0.1'
      : driver === 'MITSUBISHI_MC_TCP'
        ? '192.168.3.39'
        : driver === 'GENERIC_MODBUS_TCP'
          ? '192.168.1.10'
          : '192.168.0.1')
  const g1HostIsLocal = !isG1 || isLikelyLocalAddress(effectiveHost, envReport?.localIpv4Addresses)
  const isMockLoopback = sidecarLaunch?.status === 'mock_loopback'

  // 1. 本机通讯服务 (Sidecar)
  let sidecarStep: PlcConnectionStepItem
  if (isMockLoopback) {
    sidecarStep = {
      id: 'sidecar',
      label: '本机后台',
      tone: 'ok',
      summary: '本地环回模拟模式',
    }
  } else if (sidecarLaunch?.status === 'starting') {
    sidecarStep = {
      id: 'sidecar',
      label: '本机后台',
      tone: 'active',
      summary: '正在启动本地服务…',
    }
  } else if (sidecarLaunch?.status === 'failed') {
    sidecarStep = {
      id: 'sidecar',
      label: '本机后台',
      tone: 'err',
      summary: '启动失败',
      detail: sidecarLaunch.errorMessage ?? sidecarLaunch.errorCode,
    }
  } else if (sidecarLaunch?.status === 'exited') {
    sidecarStep = {
      id: 'sidecar',
      label: '本机后台',
      tone: 'err',
      summary: '服务已意外退出',
      detail: sidecarLaunch.errorMessage ?? sidecarLaunch.errorCode,
    }
  } else if (sidecarLaunch?.status === 'ready' || sidecarLaunch?.status === 'handshaking') {
    sidecarStep = {
      id: 'sidecar',
      label: '本机后台',
      tone: 'ok',
      summary: `已连通 127.0.0.1:${sidecarLaunch.port ?? '—'}`,
      detail: sidecarLaunch.arch ? `进程架构：${sidecarLaunch.arch}` : undefined,
    }
  } else if (bridge && (bridge.state === 'BridgeReady' || bridge.state === 'PlcRunSynced')) {
    sidecarStep = {
      id: 'sidecar',
      label: '本机后台',
      tone: 'ok',
      summary: '已连通本地服务',
    }
  } else {
    sidecarStep = {
      id: 'sidecar',
      label: '本机后台',
      tone: 'idle',
      summary: '未启动',
    }
  }

  // 2. 仿真桥接 / 驱动入口 (NetToPLCSim / PLCSIM Adv / MX / 以太网目标)
  let bridgeStep: PlcConnectionStepItem
  if (isMockLoopback) {
    bridgeStep = {
      id: 'bridge',
      label: isG1 ? 'NetToPLCSim' : '桥接入口',
      tone: 'ok',
      summary: '已由环回模拟接管',
    }
  } else if (isG1) {
    if (!g1HostIsLocal || bridge?.diagnosticCode === 'nettoplcsim_non_local_host') {
      const ownerNote =
        port102Probe?.ownerKind === 's7dos'
          ? `；本机 102 正被 ${formatPort102ProcessBadge(port102Probe)} 占用`
          : port102Probe?.ownerKind === 'nettoplcsim'
            ? `；检测到本机 NetToPLCSim 运行中`
            : ''
      bridgeStep = {
        id: 'bridge',
        label: 'NetToPLCSim',
        tone: 'err',
        summary: `${effectiveHost} 非本机监听地址`,
        detail: `仿真 CPU 内部 IP 应填在 NetToPLCSim 中，本软件请填 127.0.0.1${ownerNote}`,
      }
    } else if (envProbe?.status === 'loading' && !port102Probe) {
      bridgeStep = {
        id: 'bridge',
        label: 'NetToPLCSim',
        tone: 'active',
        summary: '正在检测 102 端口监听程序…',
      }
    } else if (port102Probe) {
      const plcsimHint = port102Probe.plcSimProcessRunning ? '已检出 S7-PLCSIM 进程' : ''
      if (port102Probe.ownerKind === 'nettoplcsim') {
        bridgeStep = {
          id: 'bridge',
          label: 'NetToPLCSim',
          tone: 'ok',
          summary: `NetToPLCSim 监听中${port102Probe.ownerPid ? ` (PID ${port102Probe.ownerPid})` : ''}`,
          detail: plcsimHint || `${effectiveHost}:102 转发就绪`,
        }
      } else if (port102Probe.ownerKind === 's7dos') {
        bridgeStep = {
          id: 'bridge',
          label: 'NetToPLCSim',
          tone: 'err',
          summary: '102 被 S7DOS 占用',
          detail: [
            `非 NetToPLCSim：${formatPort102ProcessBadge(port102Probe)}`,
            plcsimHint,
          ]
            .filter(Boolean)
            .join('；'),
        }
      } else if (port102Probe.ownerKind === 'other') {
        bridgeStep = {
          id: 'bridge',
          label: 'NetToPLCSim',
          tone: 'err',
          summary: `102 被其他程序占用`,
          detail: [formatPort102ProcessBadge(port102Probe), plcsimHint].filter(Boolean).join('；'),
        }
      } else if (!port102Probe.listening || port102Probe.ownerKind === 'none') {
        const activeOtherNetTo = port102Probe.listeners?.find((l) => l.kind === 'nettoplcsim')
        bridgeStep = {
          id: 'bridge',
          label: 'NetToPLCSim',
          tone: bridge?.diagnosticCode === 'nettoplcsim_required' ? 'err' : 'warn',
          summary: activeOtherNetTo
            ? `监听在 ${activeOtherNetTo.localAddress}:102`
            : port102Probe.netToPlcSimRunning
              ? '已运行但未开启 102 监听'
              : '102 未监听 · 未发现 NetToPLCSim',
          detail: activeOtherNetTo
            ? `当前填写 ${effectiveHost}，请改填 ${activeOtherNetTo.localAddress} 或在 NetToPLCSim 改绑 ${effectiveHost}`
            : [plcsimHint, '请启动 NetToPLCSim 并开启转发'].filter(Boolean).join('；'),
        }
      } else {
        bridgeStep = {
          id: 'bridge',
          label: 'NetToPLCSim',
          tone: 'warn',
          summary: '102 已监听（未能识别进程）',
          detail: plcsimHint || '请确认监听程序为 NetToPLCSim 而非 S7DOS',
        }
      }
    } else if (envProbe?.unavailableCode === 'live_plc_hardware_forbidden_in_test_mode') {
      bridgeStep = {
        id: 'bridge',
        label: 'NetToPLCSim',
        tone: 'idle',
        summary: 'Mock 隔离模式未探测本机端口',
      }
    } else {
      bridgeStep = {
        id: 'bridge',
        label: 'NetToPLCSim',
        tone: 'idle',
        summary: '待检测 102 端口监听程序',
      }
    }
  } else if (isPlcSimAdv) {
    const apiFound = envReport?.plcSimAdvancedApiFound
    bridgeStep = {
      id: 'bridge',
      label: 'PLCSIM Adv',
      tone:
        bridge?.diagnosticCode === 'plcsim_adv_missing'
          ? 'err'
          : apiFound === true
            ? 'ok'
            : apiFound === false
              ? 'warn'
              : 'idle',
      summary:
        apiFound === true
          ? '已检出官方 API'
          : apiFound === false || bridge?.diagnosticCode === 'plcsim_adv_missing'
            ? '未检出官方 API'
            : '待检测运行环境',
      detail: `${effectiveHost}:102`,
    }
  } else if (driver === 'MITSUBISHI_GX_SIM2') {
    const mx5 = envReport?.mxComponentV5X64Registered
    const mx4 = envReport?.mxComponentV4X86Registered
    bridgeStep = {
      id: 'bridge',
      label: 'MX Component',
      tone:
        bridge?.diagnosticCode === 'mx_component_missing'
          ? 'err'
          : mx5 || mx4
            ? 'ok'
            : envReport
              ? 'warn'
              : 'idle',
      summary: mx5
        ? '已检出 v5 (x64)'
        : mx4
          ? '已检出 v4 (x86 STA)'
          : envReport || bridge?.diagnosticCode === 'mx_component_missing'
            ? '未检出 MX Component'
            : '待检测本机驱动',
      detail: `逻辑站号 #${plcConfig.logicalStationNumber ?? 1}`,
    }
  } else if (driver === 'GENERIC_MODBUS_TCP') {
    const targetPort = plcConfig.port ?? 502
    const unitId = plcConfig.modbusUnitId ?? 1
    bridgeStep = {
      id: 'bridge',
      label: 'Modbus 目标',
      tone:
        bridge && (bridge.state === 'BridgeReady' || bridge.state === 'PlcRunSynced')
          ? 'ok'
          : 'idle',
      summary: `${effectiveHost}:${targetPort} · Unit #${unitId}`,
      detail: plcConfig.modbusRunCoilAddress?.trim()
        ? `RUN 状态位：${plcConfig.modbusRunCoilAddress.trim()}`
        : `${plcConfig.modbusZeroBased === false ? '1 起步' : '0 起步'} · 通用兜底模式`,
    }
  } else {
    const targetPort =
      driver === 'MITSUBISHI_MC_TCP'
        ? (plcConfig.port ?? (plcConfig.mcProtocol === 'MODBUS_TCP' ? 502 : 5000))
        : (plcConfig.port ?? 102)
    bridgeStep = {
      id: 'bridge',
      label: '以太网目标',
      tone: bridge && (bridge.state === 'BridgeReady' || bridge.state === 'PlcRunSynced') ? 'ok' : 'idle',
      summary: `${effectiveHost}:${targetPort}`,
      detail:
        driver === 'SIEMENS_S7_TCP'
          ? `${(plcConfig.siemensCpuModel ?? 'S7_1200').replace(/_/g, '-')} · Rack ${plcConfig.rack ?? 0} / Slot ${plcConfig.slot ?? 1}`
          : undefined,
    }
  }

  // 3. 协议握手 (S7 握手 / MC 握手 / MX 站号握手 / Modbus 握手)
  const handshakeLabel =
    driver === 'SIEMENS_PLCSIM' || driver === 'SIEMENS_S7_TCP'
      ? 'S7 握手'
      : driver === 'GENERIC_MODBUS_TCP'
        ? 'Modbus 握手'
        : driver === 'MITSUBISHI_MC_TCP'
          ? plcConfig.mcProtocol === 'MODBUS_TCP'
            ? 'Modbus 握手'
            : 'MC 3E 握手'
          : 'MX 站号握手'
  const handshakeMsText =
    bridge?.handshakeDurationMs !== undefined ? ` (${bridge.handshakeDurationMs.toFixed(0)} ms)` : ''
  const hasStatusReadErr = Boolean(bridge?.firstError?.rawError?.includes('s7_read_status_failed'))

  let handshakeStep: PlcConnectionStepItem
  if (sidecarLaunch?.status === 'starting') {
    handshakeStep = {
      id: 'handshake',
      label: handshakeLabel,
      tone: 'idle',
      summary: '等待本机后台就绪',
    }
  } else if (sidecarLaunch?.status === 'handshaking') {
    handshakeStep = {
      id: 'handshake',
      label: handshakeLabel,
      tone: 'active',
      summary: '正在与目标 PLC 握手…（可随时取消）',
    }
  } else if (
    bridge?.failureStage === 'bridge_check' &&
    bridge.state === 'Configured' &&
    bridge.diagnosticCode !== 'ok'
  ) {
    handshakeStep = {
      id: 'handshake',
      label: handshakeLabel,
      tone: 'idle',
      summary: '未进入（前置桥接检查未通过）',
    }
  } else if (bridge?.state === 'PlcRunSynced') {
    const isGenericModbusNoRunCoil =
      driver === 'GENERIC_MODBUS_TCP' && !plcConfig.modbusRunCoilAddress?.trim()
    handshakeStep = {
      id: 'handshake',
      label: handshakeLabel,
      tone: 'ok',
      summary: isGenericModbusNoRunCoil
        ? `已连通 · 在线同步${handshakeMsText}`
        : `已握手 · CPU RUN${handshakeMsText}`,
    }
  } else if (bridge?.state === 'BridgeReady') {
    handshakeStep = {
      id: 'handshake',
      label: handshakeLabel,
      tone: 'warn',
      summary: hasStatusReadErr
        ? `已连上 · 读 CPU 状态失败${handshakeMsText}`
        : `已握手 · CPU STOP${handshakeMsText}`,
      detail: hasStatusReadErr
        ? '请核查博途是否勾选允许 PUT/GET 通信访问'
        : '等待外部 PLC 拨至 RUN 态',
    }
  } else if (
    bridge?.state === 'Configured' &&
    bridge.diagnosticCode !== 'ok' &&
    bridge.diagnosticCode !== 'mx86_sidecar_required'
  ) {
    handshakeStep = {
      id: 'handshake',
      label: handshakeLabel,
      tone: 'err',
      summary: `握手失败${handshakeMsText}`,
      detail: bridge.firstError?.rawError ?? bridge.diagnosticDetail,
    }
  } else if (bridge?.state === 'DisconnectedFrozen') {
    const failedBeforeCycle =
      bridge.failureStage === 'plc_handshake' || bridge.failureStage === 'bridge_check'
    handshakeStep = {
      id: 'handshake',
      label: handshakeLabel,
      tone: failedBeforeCycle ? 'err' : 'ok',
      summary: failedBeforeCycle
        ? `握手阶段失败${handshakeMsText}`
        : `此前已握手${handshakeMsText}`,
    }
  } else {
    handshakeStep = {
      id: 'handshake',
      label: handshakeLabel,
      tone: 'idle',
      summary: '待连接',
    }
  }

  // 4. 周期读写 (20 ms)
  let cycleStep: PlcConnectionStepItem
  if (bridge?.state === 'PlcRunSynced') {
    const rttMs = (bridge.lastRttUs / 1000).toFixed(1)
    const p95Ms = (bridge.p95RttUs / 1000).toFixed(1)
    if (bridge.missedCycles > 0) {
      cycleStep = {
        id: 'cycle',
        label: '周期读写',
        tone: 'warn',
        summary: `已连续丢 ${bridge.missedCycles}/3 周期`,
        detail: `已同步 ${bridge.syncedCycleCount} 周期 · RTT ${rttMs} ms`,
      }
    } else {
      cycleStep = {
        id: 'cycle',
        label: '周期读写',
        tone: 'ok',
        summary: `同步中 · ${rttMs} ms`,
        detail: `已同步 ${bridge.syncedCycleCount} 周期 · p95 ${p95Ms} ms`,
      }
    }
  } else if (bridge?.state === 'BridgeReady') {
    cycleStep = {
      id: 'cycle',
      label: '周期读写',
      tone: 'warn',
      summary: '待命（输出安全清零）',
      detail: `心跳已同步 ${bridge.syncedCycleCount} 周期`,
    }
  } else if (bridge?.state === 'DisconnectedFrozen') {
    const cause = bridge.freezeCause
    if (cause === 'transport_disconnect') {
      cycleStep = {
        id: 'cycle',
        label: '周期读写',
        tone: 'err',
        summary: '传输链路断开 · 已冻结',
        detail: `非看门狗丢帧超时（实际丢帧 ${bridge.missedCycles} 次，此前同步 ${bridge.syncedCycleCount} 周期）`,
      }
    } else if (cause === 'consecutive_missed_cycles') {
      cycleStep = {
        id: 'cycle',
        label: '周期读写',
        tone: 'err',
        summary: `连续丢 ${bridge.missedCycles || 3} 周期 · 已冻结`,
        detail: `此前同步 ${bridge.syncedCycleCount} 周期`,
      }
    } else if (cause === 'wall_clock_watchdog') {
      const limitMs = Math.round(bridge.watchdogTimeoutMs ?? 60)
      cycleStep = {
        id: 'cycle',
        label: '周期读写',
        tone: 'err',
        summary: `同步超时（>${limitMs} ms）· 已冻结`,
        detail: `实际丢帧 ${bridge.missedCycles} 次 · 此前同步 ${bridge.syncedCycleCount} 周期`,
      }
    } else if (cause === 'driver_error') {
      cycleStep = {
        id: 'cycle',
        label: '周期读写',
        tone: 'err',
        summary: '底层读写异常 · 已冻结',
        detail: `此前同步 ${bridge.syncedCycleCount} 周期`,
      }
    } else if (cause === 'manual_disconnect') {
      cycleStep = {
        id: 'cycle',
        label: '周期读写',
        tone: 'idle',
        summary: '已手动断开 · 输出已清零',
      }
    } else {
      cycleStep = {
        id: 'cycle',
        label: '周期读写',
        tone: 'err',
        summary: '已冻结 · 输出已清零',
        detail: `丢帧 ${bridge.missedCycles} 次 · 此前同步 ${bridge.syncedCycleCount} 周期`,
      }
    }
  } else {
    cycleStep = {
      id: 'cycle',
      label: '周期读写',
      tone: 'idle',
      summary: '未启动',
    }
  }

  return [sidecarStep, bridgeStep, handshakeStep, cycleStep]
}
