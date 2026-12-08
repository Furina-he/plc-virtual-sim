import type { FaultDecorator, FaultDecoratorKind, WireInstance } from '@plc-sim/core'
import type { CircuitDeviceSpec } from '@plc-sim/circuit-solver'

export interface ParamMisconfigOption {
  readonly key: string
  readonly label: string
  readonly unit?: string
  readonly defaultFaultyValue: number
  readonly presets: readonly { readonly label: string; readonly value: number }[]
  readonly min: number
  readonly max: number
  readonly step: number
}

const PARAM_OPTIONS_BY_DEVICE_KIND: Readonly<
  Partial<Record<CircuitDeviceSpec['kind'], readonly ParamMisconfigOption[]>>
> = {
  THERMAL_RELAY: [
    {
      key: 'ratedCurrentAmps',
      label: '热继整定电流 (A)',
      unit: 'A',
      defaultFaultyValue: 0.5,
      presets: [
        { label: '0.5 A（过小 · 启动即误脱扣）', value: 0.5 },
        { label: '25.0 A（过大 · 过载拒动）', value: 25 },
      ],
      min: 0.2,
      max: 60,
      step: 0.5,
    },
  ],
  TIMER_RELAY: [
    {
      key: 'delaySeconds',
      label: '时间继电器整定延时 (s)',
      unit: 's',
      defaultFaultyValue: 45,
      presets: [
        { label: '0.1 s（过短 · 瞬时误切换）', value: 0.1 },
        { label: '45.0 s（过长 · 迟迟不切换）', value: 45 },
      ],
      min: 0.1,
      max: 120,
      step: 0.5,
    },
  ],
  VFD: [
    {
      key: 'P79',
      label: '变频器运行模式 P79',
      defaultFaultyValue: 1,
      presets: [
        { label: 'P79=1（仅面板模式 · 外部 STF 无效）', value: 1 },
        { label: 'P79=2（仅外部模式 · 面板启动无效）', value: 2 },
      ],
      min: 0,
      max: 3,
      step: 1,
    },
    {
      key: 'P1',
      label: '变频器上限频率 P1 (Hz)',
      unit: 'Hz',
      defaultFaultyValue: 5,
      presets: [
        { label: '5 Hz（限频过低）', value: 5 },
        { label: '15 Hz（最高转速受限）', value: 15 },
      ],
      min: 0,
      max: 120,
      step: 1,
    },
    {
      key: 'P7',
      label: '变频器加速时间 P7 (s)',
      unit: 's',
      defaultFaultyValue: 35,
      presets: [
        { label: '35 s（加速极慢）', value: 35 },
        { label: '0.1 s（过短冲击）', value: 0.1 },
      ],
      min: 0.1,
      max: 60,
      step: 0.5,
    },
  ],
}

/**
 * Returns the physically legal fault categories for a given teacher exam target
 * (wire ID, device ID, or `deviceId:terminalOrContact` sub-target).
 */
export function getLegalFaultKindsForTarget(
  targetId: string,
  devices: readonly CircuitDeviceSpec[],
  wires: readonly WireInstance[],
): readonly FaultDecoratorKind[] {
  if (!targetId) return []
  if (wires.some((w) => w.id === targetId)) {
    return ['OPEN_CIRCUIT', 'LOOSE_TERMINAL']
  }
  const colonIdx = targetId.indexOf(':')
  if (colonIdx > 0) {
    const devId = targetId.slice(0, colonIdx)
    const sub = targetId.slice(colonIdx + 1)
    const dev = devices.find((d) => d.id === devId)
    if (!dev) return ['OPEN_CIRCUIT', 'LOOSE_TERMINAL']
    if (sub.includes('-')) {
      return ['OPEN_CIRCUIT', 'CONTACT_WELDED']
    }
    return ['OPEN_CIRCUIT', 'LOOSE_TERMINAL']
  }

  const dev = devices.find((d) => d.id === targetId)
  if (!dev) return ['OPEN_CIRCUIT']

  switch (dev.kind) {
    case 'CONTACTOR':
    case 'RELAY':
      return ['COIL_BURNED', 'CONTACT_WELDED', 'LOOSE_TERMINAL']
    case 'TIMER_RELAY':
      return ['COIL_BURNED', 'CONTACT_WELDED', 'PARAM_MISCONFIG']
    case 'THERMAL_RELAY':
      return ['OPEN_CIRCUIT', 'CONTACT_WELDED', 'PARAM_MISCONFIG']
    case 'VFD':
      return ['PARAM_MISCONFIG', 'OPEN_CIRCUIT']
    case 'FUSE':
    case 'INDICATOR_LAMP':
    case 'RESISTOR':
    case 'BRIDGE_RECTIFIER':
    case 'TRANSFORMER':
    case 'MOTOR_3P':
      return ['OPEN_CIRCUIT', 'LOOSE_TERMINAL']
    case 'PUSH_BUTTON':
    case 'SELECTOR_SWITCH':
    case 'LIMIT_SWITCH':
      return ['OPEN_CIRCUIT', 'CONTACT_WELDED', 'LOOSE_TERMINAL']
    default:
      return ['OPEN_CIRCUIT', 'LOOSE_TERMINAL']
  }
}

export function getParamMisconfigOptionsForTarget(
  targetId: string,
  devices: readonly CircuitDeviceSpec[],
): readonly ParamMisconfigOption[] {
  if (!targetId || targetId.includes(':')) return []
  const dev = devices.find((d) => d.id === targetId)
  if (!dev) return []
  return PARAM_OPTIONS_BY_DEVICE_KIND[dev.kind] ?? []
}

export type TeacherFaultBuildResult =
  | { readonly ok: true; readonly fault: FaultDecorator }
  | { readonly ok: false; readonly message: string }

/**
 * Validates and constructs a teacher exam FaultDecorator so invalid combinations
 * (such as `PARAM_MISCONFIG` without `overrideParamKey`/`overrideParamValue` or on a wire/contactor)
 * can never be exported into an encrypted assessment package.
 */
export function validateAndBuildTeacherFault(params: {
  readonly id: string
  readonly targetId: string
  readonly kind: FaultDecoratorKind
  readonly devices: readonly CircuitDeviceSpec[]
  readonly wires: readonly WireInstance[]
  readonly overrideParamKey?: string
  readonly overrideParamValue?: number
}): TeacherFaultBuildResult {
  const legalKinds = getLegalFaultKindsForTarget(params.targetId, params.devices, params.wires)
  if (!legalKinds.includes(params.kind)) {
    return {
      ok: false,
      message: `所选目标不支持「${params.kind}」故障类型，请更换合法故障类型或目标器件。`,
    }
  }
  if (params.kind === 'PARAM_MISCONFIG') {
    const paramOpts = getParamMisconfigOptionsForTarget(params.targetId, params.devices)
    const matchedOpt = paramOpts.find((o) => o.key === params.overrideParamKey)
    if (!matchedOpt) {
      return {
        ok: false,
        message: '「参数整定不当」故障必须指定该器件支持的具体参数项（如热继整定电流、时间继电器延时或变频器 P1/P7/P79）。',
      }
    }
    const rawVal = params.overrideParamValue
    if (rawVal === undefined || !Number.isFinite(rawVal) || rawVal < matchedOpt.min || rawVal > matchedOpt.max) {
      return {
        ok: false,
        message: `参数 ${matchedOpt.label} 的整定值超出合法范围 [${matchedOpt.min}, ${matchedOpt.max}]。`,
      }
    }
    return {
      ok: true,
      fault: {
        id: params.id,
        targetId: params.targetId,
        kind: 'PARAM_MISCONFIG',
        overrideParamKey: matchedOpt.key,
        overrideParamValue: rawVal,
      },
    }
  }
  return {
    ok: true,
    fault: {
      id: params.id,
      targetId: params.targetId,
      kind: params.kind,
    },
  }
}
