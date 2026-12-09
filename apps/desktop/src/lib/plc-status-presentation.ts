import type { PlcDriverKind } from '@plc-sim/core'

export type PlcStatusTone = 'ok' | 'warn' | 'err' | 'idle'
export type PlcLedState = 'run' | 'stop' | 'fault'

export interface PlcConnectionPresentation {
  readonly label: string
  readonly shortLed: 'RUN' | 'ONLINE' | 'STOP' | 'FAULT'
  readonly ledState: PlcLedState
  readonly tone: PlcStatusTone
  readonly dotClass: string
  readonly isExternal: boolean
  readonly hasReasonAction: boolean
  readonly reasonText: string | null
}

/**
 * Single source of truth for PLC connection status copy across the entire desktop UI:
 * `WorkbenchStatusBar`, `PlcGatewayTab`, and `IoMappingModal` (`feature-plc-hmi-and-scenes.md` F-404).
 *
 * - Built-in Soft PLC (2 states): `内置软 PLC 运行中` / `内置软 PLC 待命`
 * - External PLC (4 states):
 *   1. `未连接外部 PLC`
 *   2. `已连接 · 等待 PLC 切至 RUN`
 *   3. `已同步 RUN · <RTT> ms`
 *   4. `已断线 · 机构已冻结` (exposes `[查看原因]` action)
 */
export function resolvePlcConnectionPresentation(input: {
  readonly driver: PlcDriverKind
  readonly bridgeState?: string | null
  readonly builtinPlcRunning?: boolean
  readonly builtinPlcProgramSource?: 'demo' | 'student'
  readonly rttUs?: number
  readonly diagnosticCode?: string | null
  readonly diagnosticMessage?: string | null
  readonly modbusRunCoilConfigured?: boolean
  readonly isMockLoopback?: boolean
}): PlcConnectionPresentation {
  if (input.driver === 'BUILTIN_IEC') {
    if (input.builtinPlcRunning) {
      const sourceSuffix =
        input.builtinPlcProgramSource === 'student'
          ? ' · 我的程序'
          : input.builtinPlcProgramSource === 'demo'
            ? ' · 标准示范'
            : ''
      return {
        label: `内置软 PLC 运行中${sourceSuffix}`,
        shortLed: 'RUN',
        ledState: 'run',
        tone: 'ok',
        dotClass: 'bg-[var(--signal-ok)]',
        isExternal: false,
        hasReasonAction: false,
        reasonText: null,
      }
    }
    return {
      label: '内置软 PLC 待命',
      shortLed: 'STOP',
      ledState: 'stop',
      tone: 'idle',
      dotClass: 'bg-muted-foreground/50',
      isExternal: false,
      hasReasonAction: false,
      reasonText: null,
    }
  }

  switch (input.bridgeState) {
    case 'PlcRunSynced': {
      const rttMs = ((input.rttUs ?? 0) / 1000).toFixed(1)
      const isGenericModbusNoRunCoil =
        input.driver === 'GENERIC_MODBUS_TCP' && !input.modbusRunCoilConfigured
      const label = input.isMockLoopback
        ? isGenericModbusNoRunCoil
          ? `本地环回 · Modbus 在线同步 · ${rttMs} ms`
          : `本地环回运行中 · ${rttMs} ms`
        : isGenericModbusNoRunCoil
          ? `Modbus 在线同步 · ${rttMs} ms`
          : `已同步 RUN · ${rttMs} ms`
      return {
        label,
        shortLed: isGenericModbusNoRunCoil ? 'ONLINE' : 'RUN',
        ledState: 'run',
        tone: 'ok',
        dotClass: 'bg-[var(--signal-ok)]',
        isExternal: true,
        hasReasonAction: false,
        reasonText: null,
      }
    }
    case 'BridgeReady':
      return {
        label: input.isMockLoopback ? '本地环回 · 等待 CPU 切至 RUN' : '已连接 · 等待 PLC 切至 RUN',
        shortLed: 'STOP',
        ledState: 'stop',
        tone: 'warn',
        dotClass: 'bg-[var(--signal-warn)]',
        isExternal: true,
        hasReasonAction: false,
        reasonText: null,
      }
    case 'DisconnectedFrozen':
      return {
        label: '已断线 · 机构已冻结',
        shortLed: 'FAULT',
        ledState: 'fault',
        tone: 'err',
        dotClass: 'bg-[var(--signal-err)]',
        isExternal: true,
        hasReasonAction: true,
        reasonText:
          input.diagnosticMessage?.trim() ||
          '外部 PLC 通讯超时或连接中断，全部输出已安全清零并冻结机构。请检查仿真器/网线后重连或切回内置软 PLC。',
      }
    case 'Error':
      return {
        label: '连接失败',
        shortLed: 'FAULT',
        ledState: 'fault',
        tone: 'err',
        dotClass: 'bg-[var(--signal-err)]',
        isExternal: true,
        hasReasonAction: Boolean(input.diagnosticMessage?.trim()),
        reasonText:
          input.diagnosticMessage?.trim() ||
          '外部 PLC 通讯连接失败，请确认本机通讯服务、目标 IP / 站号与驱动组件状态。',
      }
    default: {
      const hasHandshakeError =
        Boolean(input.diagnosticCode) &&
        input.diagnosticCode !== 'ok' &&
        input.diagnosticCode !== 'mx86_sidecar_required' &&
        input.diagnosticCode !== 'connection_cancelled'
      if (hasHandshakeError) {
        return {
          label: '连接失败 · 未连上 PLC',
          shortLed: 'FAULT',
          ledState: 'fault',
          tone: 'err',
          dotClass: 'bg-[var(--signal-err)]',
          isExternal: true,
          hasReasonAction: true,
          reasonText:
            input.diagnosticMessage?.trim() ||
            '外部 PLC 握手未通过，请打开联调面板核对诊断步骤与原始错误码。',
        }
      }
      return {
        label: '未连接外部 PLC',
        shortLed: 'STOP',
        ledState: 'stop',
        tone: 'idle',
        dotClass: 'bg-muted-foreground/50',
        isExternal: true,
        hasReasonAction: false,
        reasonText: null,
      }
    }
  }
}
