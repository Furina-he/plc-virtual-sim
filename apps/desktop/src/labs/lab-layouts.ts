import {
  CURRENT_PLCPROJ_SCHEMA_VERSION,
  DEFAULT_CABINET_DIN35_RAILS,
  generateDefaultIoTemplate,
  generateDefaultModbusHmiAddress,
  getCabinetDin35Rails,
  parsePlcAddress,
  snapXToDin35Grid,
  type CabinetBoardPreset,
  type HmiProjectData,
  type ModbusBrandPreset,
  type MountedComponent,
  type MotorBridgeMode,
  type PlcBrand,
  type PlcProject,
  type Vec3,
  type WireInstance,
} from '@plc-sim/core'
import {
  buildStandardElectricalLabNetlist,
  buildVfdTestBench,
  type CircuitComponentKind,
  type CircuitDeviceSpec,
  type CircuitEngineInit,
  type StandardElectricalLabId,
  type VfdParameters,
} from '@plc-sim/circuit-solver'
import { createDefaultHmiProjectForScene } from '@plc-sim/hmi-studio'
import type { WorkbenchMountedVisual } from '@plc-sim/scene-3d'
import {
  getBenchmarkSceneDefinition,
  isBenchmarkAutomationSceneId,
  type BenchmarkAutomationSceneId,
} from '@plc-sim/sim-worker'
import {
  ELECTRICAL_LABS,
  resolveCabinetGlbPathForEngineKind,
} from '@plc-sim/training-packs'

export const STANDARD_LAB_IDS: readonly StandardElectricalLabId[] = [
  'E-01',
  'E-02',
  'E-03',
  'E-04',
  'E-05',
  'E-06',
  'E-07',
  'E-08',
]

export function isStandardElectricalLabId(id: string): id is StandardElectricalLabId {
  return (STANDARD_LAB_IDS as readonly string[]).includes(id)
}

/**
 * Selects the physical cabinet backplane & DIN35 rail preset (`ADR-011` / P10b):
 * - Basic electrical training labs `E-01..E-08` use the compact mounting hang-board
 *   (`~0.96×0.76 m`, twin `0.76 m` rails, `0.24 m` vertical pitch) for dense, legible framing.
 * - `FREE-CABINET`, `VFD-BENCH`, and automation scenes (`FULL_CABINET_WIRING` / `SOFT_IO_MAPPING`)
 *   retain the wide dual-rail industrial cabinet board (`1.52×1.10 m`).
 */
function legacyRailFor(component: MountedComponent) {
  return DEFAULT_CABINET_DIN35_RAILS.find((rail) =>
    Math.abs(component.position[1] - rail.y) < 0.0001 && Math.abs(component.position[2] - rail.z) < 0.0001)
}

export function resolveCabinetBoardPreset(sceneId: string, components: readonly MountedComponent[] = []): CabinetBoardPreset {
  if (!isStandardElectricalLabId(sceneId)) return 'wide'
  return components.some(legacyRailFor) ? 'wide' : 'compact'
}

export interface MountableCatalogDevice {
  readonly catalogId: string
  readonly name: string
  readonly designatorPrefix: string
  readonly engineKind: CircuitComponentKind
  readonly widthM: number
  readonly fusePoles?: 1 | 3
  readonly mountSurface?: 'din35' | 'bench'
}

export interface BenchMeterCatalogItem {
  readonly meterId: 'dmm' | 'clamp' | 'tacho'
  readonly name: string
  readonly shortLabel: string
  readonly glbUrl: string
  readonly description: string
}

export const BENCH_METER_CATALOG: readonly BenchMeterCatalogItem[] = [
  {
    meterId: 'dmm',
    name: '台式数字万用表',
    shortLabel: '万用表',
    glbUrl: '/assets/cabinet/meter-dmm.glb',
    description: 'V~/V⎓/Ω/通断 3D 旋钮拨档、插孔校验与柔性红黑表笔',
  },
  {
    meterId: 'clamp',
    name: '钳形电流表',
    shortLabel: '钳形表',
    glbUrl: '/assets/cabinet/meter-clamp.glb',
    description: '拖近 3D 导线张开钳口卡测实时交流 RMS 电流 (A)',
  },
  {
    meterId: 'tacho',
    name: '激光光电转速表',
    shortLabel: '转速表',
    glbUrl: '/assets/cabinet/meter-tachometer.glb',
    description: '激光束对准 M1/M2 电机轴端实时直测转速 (rpm)',
  },
]

export const MOUNTABLE_CABINET_CATALOG: readonly MountableCatalogDevice[] = [
  { catalogId: 'mcb-3p', name: '3P 断路器 QF', designatorPrefix: 'QF', engineKind: 'MCB_3P', widthM: 0.06, mountSurface: 'din35' },
  { catalogId: 'fuse-rt18', name: '3P 熔断器 FU', designatorPrefix: 'FU', engineKind: 'FUSE', widthM: 0.06, fusePoles: 3, mountSurface: 'din35' },
  { catalogId: 'fuse-rt18-1p', name: '1P 熔断器 FU', designatorPrefix: 'FU', engineKind: 'FUSE', widthM: 0.025, fusePoles: 1, mountSurface: 'din35' },
  { catalogId: 'contactor-ac', name: '交流接触器 KM', designatorPrefix: 'KM', engineKind: 'CONTACTOR', widthM: 0.055, mountSurface: 'din35' },
  { catalogId: 'relay-ka', name: '中间继电器 KA', designatorPrefix: 'KA', engineKind: 'RELAY', widthM: 0.035, mountSurface: 'din35' },
  { catalogId: 'timer-kt', name: '时间继电器 KT', designatorPrefix: 'KT', engineKind: 'TIMER_RELAY', widthM: 0.055, mountSurface: 'din35' },
  { catalogId: 'thermal-relay-fr', name: '热继电器 FR', designatorPrefix: 'FR', engineKind: 'THERMAL_RELAY', widthM: 0.055, mountSurface: 'din35' },
  { catalogId: 'push-button-sb', name: '控制按钮 SB', designatorPrefix: 'SB', engineKind: 'PUSH_BUTTON', widthM: 0.04, mountSurface: 'din35' },
  { catalogId: 'selector-switch-sa', name: '转换开关 SA', designatorPrefix: 'SA', engineKind: 'SELECTOR_SWITCH', widthM: 0.045, mountSurface: 'din35' },
  { catalogId: 'limit-switch-sq', name: '行程开关 SQ', designatorPrefix: 'SQ', engineKind: 'LIMIT_SWITCH', widthM: 0.042, mountSurface: 'din35' },
  { catalogId: 'indicator-lamp', name: '信号指示灯 HL', designatorPrefix: 'HL', engineKind: 'INDICATOR_LAMP', widthM: 0.035, mountSurface: 'din35' },
  { catalogId: 'transformer-tc', name: '控制变压器 TC', designatorPrefix: 'TC', engineKind: 'TRANSFORMER', widthM: 0.095, mountSurface: 'din35' },
  { catalogId: 'rectifier-vc', name: '桥式整流器 VC', designatorPrefix: 'VC', engineKind: 'BRIDGE_RECTIFIER', widthM: 0.07, mountSurface: 'din35' },
  { catalogId: 'psu-24v', name: '24V 开关电源 VC', designatorPrefix: 'VC', engineKind: 'DC_POWER_SUPPLY', widthM: 0.068, mountSurface: 'din35' },
  { catalogId: 'terminal-block-xt', name: '接线端子排 XT', designatorPrefix: 'XT', engineKind: 'TERMINAL_BLOCK', widthM: 0.03, mountSurface: 'din35' },
  { catalogId: 'resistor-r', name: '限流电阻 R', designatorPrefix: 'R', engineKind: 'RESISTOR', widthM: 0.05, mountSurface: 'din35' },
  { catalogId: 'meter-power-3p', name: '三相导轨电表 PV', designatorPrefix: 'PV', engineKind: 'POWER_METER_3P', widthM: 0.096, mountSurface: 'din35' },
  { catalogId: 'vfd-general', name: '通用变频器 VFD', designatorPrefix: 'VFD', engineKind: 'VFD', widthM: 0.11, mountSurface: 'din35' },
  { catalogId: 'motor-3ph', name: '三相异步电机 M', designatorPrefix: 'M', engineKind: 'MOTOR_3P', widthM: 0.28, mountSurface: 'bench' },
]

export function resolveGlbUrlForCatalogItem(item: MountableCatalogDevice): string | undefined {
  const relPath = resolveCabinetGlbPathForEngineKind(item.engineKind, item.fusePoles ?? 3)
  return relPath ? `/${relPath.replace(/^\/+/, '')}` : undefined
}

export function resolveCatalogIdForDevice(spec: CircuitDeviceSpec): string {
  switch (spec.kind) {
    case 'THREE_PHASE_SOURCE':
      return 'source-pwr'
    case 'MCB_3P':
      return 'mcb-3p'
    case 'FUSE':
      return (spec.fusePoles ?? 1) === 1 ? 'fuse-rt18-1p' : 'fuse-rt18'
    case 'CONTACTOR':
      return 'contactor-ac'
    case 'RELAY':
      return 'relay-ka'
    case 'TIMER_RELAY':
      return 'timer-kt'
    case 'THERMAL_RELAY':
      return 'thermal-relay-fr'
    case 'PUSH_BUTTON':
      return 'push-button-sb'
    case 'SELECTOR_SWITCH':
      return 'selector-switch-sa'
    case 'LIMIT_SWITCH':
      return 'limit-switch-sq'
    case 'INDICATOR_LAMP':
      return 'indicator-lamp'
    case 'TRANSFORMER':
      return 'transformer-tc'
    case 'BRIDGE_RECTIFIER':
      return 'rectifier-vc'
    case 'DC_POWER_SUPPLY':
      return 'psu-24v'
    case 'RESISTOR':
      return 'resistor-r'
    case 'TERMINAL_BLOCK':
      return 'terminal-block-xt'
    case 'VFD':
      return 'vfd-general'
    case 'POWER_METER_3P':
      return 'meter-power-3p'
    case 'MOTOR_3P':
      return 'motor-3ph'
  }
}

export function resolvePediaIdForCatalogId(catalogId: string): string | null {
  if (catalogId === 'fuse-rt18-1p') return 'fuse-rt18'
  if (
    catalogId === 'source-pwr' ||
    catalogId === 'rectifier-vc' ||
    catalogId === 'resistor-r' ||
    catalogId === 'indicator-lamp'
  ) {
    return null
  }
  return catalogId
}

export function estimateDeviceWidthM(kind: CircuitComponentKind, fusePoles?: 1 | 3): number {
  switch (kind) {
    case 'THREE_PHASE_SOURCE':
      return 0.095
    case 'MCB_3P':
      return 0.06
    case 'FUSE':
      return (fusePoles ?? 1) === 1 ? 0.028 : 0.06
    case 'CONTACTOR':
      return 0.055
    case 'RELAY':
      return 0.036
    case 'TIMER_RELAY':
      return 0.055
    case 'THERMAL_RELAY':
      return 0.055
    case 'PUSH_BUTTON':
    case 'SELECTOR_SWITCH':
    case 'LIMIT_SWITCH':
      return 0.042
    case 'INDICATOR_LAMP':
      return 0.036
    case 'TRANSFORMER':
      return 0.095
    case 'BRIDGE_RECTIFIER':
    case 'DC_POWER_SUPPLY':
      return 0.07
    case 'RESISTOR':
      return 0.055
    case 'TERMINAL_BLOCK':
      return 0.032
    case 'VFD':
      return 0.12
    case 'POWER_METER_3P':
      return 0.096
    case 'MOTOR_3P':
      return 0.28
  }
}

function encodeDeviceParams(spec: CircuitDeviceSpec): Record<string, number | string | boolean> {
  const params: Record<string, number | string | boolean> = {
    engineKind: spec.kind,
  }
  if (spec.ratedVoltageV !== undefined) params.ratedVoltageV = spec.ratedVoltageV
  if (spec.ratedCurrentAmps !== undefined) params.ratedCurrentAmps = spec.ratedCurrentAmps
  if (spec.coilVoltageType !== undefined) params.coilVoltageType = spec.coilVoltageType
  if (spec.armatureTravelMs !== undefined) params.armatureTravelMs = spec.armatureTravelMs
  if (spec.timerMode !== undefined) params.timerMode = spec.timerMode
  if (spec.timerDelaySeconds !== undefined) params.timerDelaySeconds = spec.timerDelaySeconds
  if (spec.thermalResetMode !== undefined) params.thermalResetMode = spec.thermalResetMode
  if (spec.thermalTimeConstantS !== undefined) params.thermalTimeConstantS = spec.thermalTimeConstantS
  if (spec.transformerRatio !== undefined) params.transformerRatio = spec.transformerRatio
  if (spec.resistanceOhm !== undefined) params.resistanceOhm = spec.resistanceOhm
  if (spec.fusePoles !== undefined) params.fusePoles = spec.fusePoles
  if (spec.initialClosed !== undefined) params.initialClosed = spec.initialClosed
  if (spec.motorRatedPowerKw !== undefined) params.motorRatedPowerKw = spec.motorRatedPowerKw
  if (spec.motorInertiaKgM2 !== undefined) params.motorInertiaKgM2 = spec.motorInertiaKgM2
  if (spec.motorRatedRpm !== undefined) params.motorRatedRpm = spec.motorRatedRpm
  if (spec.vfdParams) {
    for (const [k, v] of Object.entries(spec.vfdParams)) {
      if (typeof v === 'number') {
        params[`vfd_${k}`] = v
      }
    }
  }
  return params
}

function upperProcessRank(kind: CircuitComponentKind): number {
  switch (kind) {
    case 'THREE_PHASE_SOURCE':
      return 0
    case 'MCB_3P':
      return 1
    case 'FUSE':
      return 2
    case 'CONTACTOR':
      return 3
    case 'TIMER_RELAY':
      return 4
    case 'RELAY':
      return 5
    case 'VFD':
      return 6
    case 'TRANSFORMER':
      return 7
    case 'BRIDGE_RECTIFIER':
      return 8
    case 'DC_POWER_SUPPLY':
      return 9
    default:
      return 10
  }
}

function lowerProcessRank(kind: CircuitComponentKind): number {
  switch (kind) {
    case 'THERMAL_RELAY':
      return 0
    case 'TERMINAL_BLOCK':
      return 1
    case 'TRANSFORMER':
      return 2
    case 'BRIDGE_RECTIFIER':
      return 3
    case 'RESISTOR':
      return 4
    case 'TIMER_RELAY':
      return 5
    case 'PUSH_BUTTON':
      return 6
    case 'SELECTOR_SWITCH':
      return 7
    case 'LIMIT_SWITCH':
      return 8
    case 'INDICATOR_LAMP':
      return 9
    default:
      return 10
  }
}

/**
 * Assigns clean, collision-free physical 3D cabinet/bench coordinates to any circuit netlist.
 *
 * When `preset === 'compact'` (default for `E-01..E-08` basic electrical labs per ADR-011 / P10b):
 * - Uses the `0.76 m` twin DIN35 rails (`Y = 1.53 / 1.29 m`) with generous `36–48 mm` spacing
 * - Upper rail groups incoming power / protection / main contactors & relays evenly across the rail
 * - Lower rail places thermal relays & transition terminal blocks on the left and push-buttons /
 *   indicator lamps grouped on the right, keeping `E-01` rail utilization in `60%–75%`.
 */
export function buildMountedComponentsForDevices(
  devices: readonly CircuitDeviceSpec[],
  options: { readonly preset?: CabinetBoardPreset } = {},
): MountedComponent[] {
  const preset: CabinetBoardPreset = options.preset ?? 'wide'
  const rails = getCabinetDin35Rails(preset)
  const upperRail = rails[0]!
  const lowerRail = rails[1]!
  const railSpanM = Math.max(0.5, upperRail.maxX - upperRail.minX)

  const upperKinds = new Set<CircuitComponentKind>([
    'THREE_PHASE_SOURCE',
    'MCB_3P',
    'FUSE',
    'CONTACTOR',
    'TIMER_RELAY',
    'RELAY',
    'VFD',
    'TRANSFORMER',
    'BRIDGE_RECTIFIER',
    'DC_POWER_SUPPLY',
  ])

  const upperDevs: CircuitDeviceSpec[] = []
  const lowerDevs: CircuitDeviceSpec[] = []
  const motorDevs: CircuitDeviceSpec[] = []

  for (const dev of devices) {
    if (dev.kind === 'MOTOR_3P') {
      motorDevs.push(dev)
    } else if (upperKinds.has(dev.kind)) {
      upperDevs.push(dev)
    } else {
      lowerDevs.push(dev)
    }
  }

  if (preset === 'compact') {
    upperDevs.sort((a, b) => upperProcessRank(a.kind) - upperProcessRank(b.kind))
  }

  const layoutRow = (
    list: readonly CircuitDeviceSpec[],
    railY: number,
    railZ: number,
    isLowerRow: boolean,
  ): { mounted: MountedComponent[]; overflow: CircuitDeviceSpec[] } => {
    const maxSpanM = preset === 'compact' ? railSpanM - 0.02 : 1.14
    const baseGap = preset === 'compact' ? 0.044 : 0.022
    const minCompactGap = 0.020

    // Determine adaptive gap in `[36 mm, 48 mm]` on compact board (falling back gently down to 20 mm for dense 8-device rows)
    const sumWidths = (arr: readonly CircuitDeviceSpec[]): number =>
      arr.reduce((s, d) => s + estimateDeviceWidthM(d.kind, d.fusePoles), 0)

    const kept: CircuitDeviceSpec[] = []
    const overflow: CircuitDeviceSpec[] = []
    for (const d of list) {
      const candidate = [...kept, d]
      const wSum = sumWidths(candidate)
      const neededMin = wSum + Math.max(0, candidate.length - 1) * (preset === 'compact' ? minCompactGap : baseGap)
      if (kept.length > 0 && neededMin > maxSpanM) {
        overflow.push(d)
      } else {
        kept.push(d)
      }
    }

    let gap = baseGap
    if (preset === 'compact' && kept.length >= 2) {
      const wSum = sumWidths(kept)
      const targetRowFill = isLowerRow ? railSpanM * 0.68 : railSpanM * 0.70
      const idealGap = (targetRowFill - wSum) / (kept.length - 1)
      const maxFitGap = (maxSpanM - wSum) / (kept.length - 1)
      gap = Math.max(minCompactGap, Math.min(maxFitGap, Math.max(0.036, Math.min(0.048, idealGap))))
    }

    // On compact rails, insert a subtle functional zone gap:
    // - Upper rail: separate incoming power/protection (PWR/QF/FU) from main contactors/relays (KM/KT/KA)
    // - Lower rail: separate thermal/terminal/power auxiliaries (FR/XT/TC) on left from controls (SB/SA/SQ/HL) on right
    let extraZoneGapAfterIdx = -1
    let extraZoneGapM = 0
    if (preset === 'compact' && kept.length >= 2) {
      const wSum = sumWidths(kept)
      const baseTotal = wSum + (kept.length - 1) * gap
      if (isLowerRow) {
        const isControlGroup = (k: CircuitComponentKind) =>
          k === 'PUSH_BUTTON' || k === 'SELECTOR_SWITCH' || k === 'LIMIT_SWITCH' || k === 'INDICATOR_LAMP'
        const firstCtrlIdx = kept.findIndex((d) => isControlGroup(d.kind))
        if (firstCtrlIdx > 0) {
          const desiredZone = Math.max(0.065, Math.min(0.24, railSpanM * 0.66 - baseTotal))
          if (baseTotal + desiredZone <= maxSpanM) {
            extraZoneGapAfterIdx = firstCtrlIdx - 1
            extraZoneGapM = desiredZone
          }
        }
      } else {
        const isSwitchingGroup = (k: CircuitComponentKind) =>
          k === 'CONTACTOR' || k === 'TIMER_RELAY' || k === 'RELAY' || k === 'VFD'
        const firstSwitchIdx = kept.findIndex((d) => isSwitchingGroup(d.kind))
        if (firstSwitchIdx > 0) {
          const desiredZone = Math.max(0.048, Math.min(0.095, railSpanM * 0.70 - baseTotal))
          if (baseTotal + desiredZone <= maxSpanM) {
            extraZoneGapAfterIdx = firstSwitchIdx - 1
            extraZoneGapM = desiredZone
          }
        }
      }
    }

    const totalW =
      sumWidths(kept) + Math.max(0, kept.length - 1) * gap + extraZoneGapM
    let cursorX = -totalW / 2
    const mounted: MountedComponent[] = []
    kept.forEach((d, idx) => {
      const w = estimateDeviceWidthM(d.kind, d.fusePoles)
      const rawCx = cursorX + w / 2
      const clampedCx = Math.max(
        upperRail.minX + w / 2,
        Math.min(upperRail.maxX - w / 2, snapXToDin35Grid(rawCx)),
      )
      cursorX += w + gap + (idx === extraZoneGapAfterIdx ? extraZoneGapM : 0)
      mounted.push({
        id: d.id,
        catalogId: resolveCatalogIdForDevice(d),
        designator: d.designator,
        position: [clampedCx, railY, railZ],
        rotationY: 0,
        motorBridge: d.motorBridge,
        parameters: encodeDeviceParams(d),
      })
    })
    return { mounted, overflow }
  }

  const upperRes = layoutRow(upperDevs, upperRail.y, upperRail.z, false)
  const lowerCombined = [...upperRes.overflow, ...lowerDevs]
  if (preset === 'compact') {
    lowerCombined.sort((a, b) => lowerProcessRank(a.kind) - lowerProcessRank(b.kind))
  }
  const lowerRes = layoutRow(lowerCombined, lowerRail.y, lowerRail.z, true)

  const motorMounted: MountedComponent[] = motorDevs.map((m, idx) => {
    const x =
      motorDevs.length === 1
        ? 0
        : -0.24 + (idx * 0.48) / Math.max(1, motorDevs.length - 1)
    return {
      id: m.id,
      catalogId: 'motor-3ph',
      designator: m.designator,
      position: [x, 0.85, -1.78],
      rotationY: Math.PI / 2,
      motorBridge: m.motorBridge ?? 'Y',
      parameters: encodeDeviceParams(m),
    }
  })

  return [...upperRes.mounted, ...lowerRes.mounted, ...motorMounted]
}

function inferEngineKindFromCatalogId(catalogId: string): CircuitComponentKind {
  switch (catalogId) {
    case 'source-pwr':
      return 'THREE_PHASE_SOURCE'
    case 'mcb-3p':
      return 'MCB_3P'
    case 'fuse-rt18':
    case 'fuse-rt18-1p':
      return 'FUSE'
    case 'contactor-ac':
      return 'CONTACTOR'
    case 'relay-ka':
      return 'RELAY'
    case 'timer-kt':
      return 'TIMER_RELAY'
    case 'thermal-relay-fr':
      return 'THERMAL_RELAY'
    case 'push-button-sb':
      return 'PUSH_BUTTON'
    case 'indicator-lamp':
      return 'INDICATOR_LAMP'
    case 'transformer-tc':
      return 'TRANSFORMER'
    case 'rectifier-vc':
      return 'BRIDGE_RECTIFIER'
    case 'resistor-r':
      return 'RESISTOR'
    case 'terminal-block-xt':
      return 'TERMINAL_BLOCK'
    case 'vfd-general':
      return 'VFD'
    case 'meter-power-3p':
      return 'POWER_METER_3P'
    case 'motor-3ph':
      return 'MOTOR_3P'
    default:
      return 'TERMINAL_BLOCK'
  }
}

/**
 * Losslessly reconstructs `CircuitDeviceSpec[]` from `.plcproj` `MountedComponent[]`
 * so saved assemblies, bridges, and device parameters roundtrip cleanly into `SimKernel`.
 */
export function mountedComponentsToDeviceSpecs(
  components: readonly MountedComponent[],
): CircuitDeviceSpec[] {
  return components.map((comp) => {
    const p = comp.parameters ?? {}
    const kind =
      typeof p.engineKind === 'string'
        ? (p.engineKind as CircuitComponentKind)
        : inferEngineKindFromCatalogId(comp.catalogId)

    const vfdPatch: Partial<VfdParameters> = {}
    if (typeof p.vfd_P1 === 'number') vfdPatch.P1 = p.vfd_P1
    if (typeof p.vfd_P2 === 'number') vfdPatch.P2 = p.vfd_P2
    if (typeof p.vfd_P4 === 'number') vfdPatch.P4 = p.vfd_P4
    if (typeof p.vfd_P5 === 'number') vfdPatch.P5 = p.vfd_P5
    if (typeof p.vfd_P6 === 'number') vfdPatch.P6 = p.vfd_P6
    if (typeof p.vfd_P7 === 'number') vfdPatch.P7 = p.vfd_P7
    if (typeof p.vfd_P8 === 'number') vfdPatch.P8 = p.vfd_P8
    if (typeof p.vfd_P79 === 'number') vfdPatch.P79 = p.vfd_P79 as 0 | 1 | 2 | 3

    return {
      id: comp.id,
      designator: comp.designator,
      kind,
      ratedVoltageV: typeof p.ratedVoltageV === 'number' ? p.ratedVoltageV : undefined,
      ratedCurrentAmps: typeof p.ratedCurrentAmps === 'number' ? p.ratedCurrentAmps : undefined,
      coilVoltageType:
        p.coilVoltageType === 'AC' || p.coilVoltageType === 'DC' ? p.coilVoltageType : undefined,
      armatureTravelMs: typeof p.armatureTravelMs === 'number' ? p.armatureTravelMs : undefined,
      timerMode:
        p.timerMode === 'ON_DELAY' || p.timerMode === 'OFF_DELAY' ? p.timerMode : undefined,
      timerDelaySeconds: typeof p.timerDelaySeconds === 'number' ? p.timerDelaySeconds : undefined,
      thermalResetMode:
        p.thermalResetMode === 'H' || p.thermalResetMode === 'A' ? p.thermalResetMode : undefined,
      thermalTimeConstantS:
        typeof p.thermalTimeConstantS === 'number' ? p.thermalTimeConstantS : undefined,
      transformerRatio: typeof p.transformerRatio === 'number' ? p.transformerRatio : undefined,
      resistanceOhm: typeof p.resistanceOhm === 'number' ? p.resistanceOhm : undefined,
      fusePoles:
        p.fusePoles === 1 || p.fusePoles === 3
          ? p.fusePoles
          : comp.catalogId === 'fuse-rt18'
            ? 3
            : comp.catalogId === 'fuse-rt18-1p'
              ? 1
              : undefined,
      initialClosed: typeof p.initialClosed === 'boolean' ? p.initialClosed : undefined,
      motorBridge: comp.motorBridge,
      motorRatedPowerKw: typeof p.motorRatedPowerKw === 'number' ? p.motorRatedPowerKw : undefined,
      motorInertiaKgM2: typeof p.motorInertiaKgM2 === 'number' ? p.motorInertiaKgM2 : undefined,
      motorRatedRpm: typeof p.motorRatedRpm === 'number' ? p.motorRatedRpm : undefined,
      vfdParams: Object.keys(vfdPatch).length > 0 ? vfdPatch : undefined,
    }
  })
}

export function mountedComponentsToViewportVisuals(
  components: readonly MountedComponent[],
): WorkbenchMountedVisual[] {
  const out: WorkbenchMountedVisual[] = []
  for (const comp of components) {
    const p = comp.parameters ?? {}
    const kind =
      typeof p.engineKind === 'string'
        ? (p.engineKind as CircuitComponentKind)
        : inferEngineKindFromCatalogId(comp.catalogId)
    const fusePoles =
      p.fusePoles === 1 || p.fusePoles === 3
        ? p.fusePoles
        : comp.catalogId === 'fuse-rt18'
          ? 3
          : 1
    const relPath = resolveCabinetGlbPathForEngineKind(kind, fusePoles)
    if (!relPath) continue
    out.push({
      id: comp.id,
      designator: comp.designator,
      catalogId: comp.catalogId,
      engineKind: kind,
      glbUrl: `/${relPath.replace(/^\/+/, '')}`,
      position: comp.position,
      rotationY: comp.rotationY ?? 0,
      widthM: estimateDeviceWidthM(kind, fusePoles),
      motorBridge: comp.motorBridge,
      ...(typeof p.automationControlId === 'string'
        ? { automationControlId: p.automationControlId }
        : {}),
      ...(typeof p.automationPortId === 'string' ? { automationPortId: p.automationPortId } : {}),
    })
  }
  return out
}

export function buildEffectiveSidecarHmiBindings(
  hmiProject: HmiProjectData | undefined,
  sceneDef: ReturnType<typeof getBenchmarkSceneDefinition>,
  brand: PlcBrand,
  modbusPreset: ModbusBrandPreset = 'STANDARD',
  modbusZeroBased = true,
): { readonly regIndex: number; readonly plcAddress: string }[] {
  const presetByReg = new Map<number, string>()
  const byReg = new Map<number, string>()
  const explicitOverrideRegs = new Set<number>()
  for (const preset of sceneDef?.hmiBindings ?? []) {
    const addr =
      brand === 'MITSUBISHI'
        ? preset.mitsubishiAddress
        : brand === 'MODBUS'
          ? generateDefaultModbusHmiAddress(preset.regIndex, modbusPreset, modbusZeroBased)
          : preset.siemensAddress
    if (addr.trim()) {
      const parsedPreset = parsePlcAddress(brand, addr.trim(), { modbusZeroBased })
      const canonical = parsedPreset.ok ? parsedPreset.address.canonical : addr.trim()
      presetByReg.set(preset.regIndex, canonical)
      byReg.set(preset.regIndex, canonical)
    }
  }
  if (hmiProject) {
    for (const screen of hmiProject.screens) {
      for (const w of screen.widgets) {
        if (
          typeof w.hmiRegisterIndex === 'number' &&
          w.hmiRegisterIndex >= 0 &&
          typeof w.targetPlcAddress === 'string' &&
          w.targetPlcAddress.trim().length > 0
        ) {
          const rawAddr = w.targetPlcAddress.trim()
          // Only apply widget targetPlcAddress when it is syntactically valid for the active brand;
          // prevents Siemens preset defaults (e.g. MW20) from overwriting Mitsubishi defaults (D100/D300).
          const parsed = parsePlcAddress(brand, rawAddr, { modbusZeroBased })
          if (!parsed.ok) continue
          const canonical = parsed.address.canonical
          const presetAddr = presetByReg.get(w.hmiRegisterIndex)
          const isExplicitOverride = presetAddr !== undefined && canonical !== presetAddr
          // Explicit user override on a register always beats untouched sibling widgets sharing the same regIndex
          if (isExplicitOverride || !explicitOverrideRegs.has(w.hmiRegisterIndex)) {
            byReg.set(w.hmiRegisterIndex, canonical)
            if (isExplicitOverride) {
              explicitOverrideRegs.add(w.hmiRegisterIndex)
            }
          }
        }
      }
    }
  }
  return Array.from(byReg.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([regIndex, plcAddress]) => ({ regIndex, plcAddress }))
}

export function migrateElectricalRails(project: PlcProject): PlcProject {
  if (!isStandardElectricalLabId(project.sceneId)) return project
  const rails = getCabinetDin35Rails('compact')
  const fits = project.components.every((component) => {
    const oldRail = legacyRailFor(component)
    if (!oldRail) return true
    const rail = rails.find((candidate) => candidate.id === oldRail.id)
    if (!rail) return false
    const halfWidth = estimateDeviceWidthM(
      (component.parameters.engineKind as CircuitComponentKind) ?? 'TERMINAL_BLOCK',
      component.parameters.fusePoles === 3 ? 3 : 1,
    ) / 2
    return component.position[0] - halfWidth >= rail.minX && component.position[0] + halfWidth <= rail.maxX
  })
  if (!fits) return project
  let changed = false
  const components = project.components.map((component) => {
    const [horizontal] = component.position
    const oldRail = legacyRailFor(component)
    const rail = rails.find((candidate) => candidate.id === oldRail?.id)
    if (!rail) return component
    changed = true
    return { ...component, position: [horizontal, rail.y, rail.z] as Vec3 }
  })
  return changed ? { ...project, components } : project
}

export function buildProjectFromStandardLab(
  sceneId: string,
  options: {
    readonly includeReferenceWires?: boolean
    readonly initialBreakerClosed?: boolean
  } = {},
): { readonly project: PlcProject; readonly circuitInit: CircuitEngineInit } {
  // Genuine empty free cabinet: only three-phase power terminal block on DIN rail, zero pre-wired E-01 circuit.
  if (sceneId === 'FREE-CABINET') {
    const devices: CircuitDeviceSpec[] = [
      { id: 'src', designator: 'PWR', kind: 'THREE_PHASE_SOURCE' },
    ]
    const components = buildMountedComponentsForDevices(devices)
    const project: PlcProject = {
      schemaVersion: CURRENT_PLCPROJ_SCHEMA_VERSION,
      projectId: 'proj-free-cabinet',
      name: '自由配电柜装调',
      sceneId: 'FREE-CABINET',
      wiringMode: 'FULL_CABINET_WIRING',
      driver: 'BUILTIN_IEC',
      components,
      wires: [],
      ioMappings: [],
      faults: [],
    }
    return {
      project,
      circuitInit: {
        devices,
        wires: [],
        faults: [],
        benchSupplyOn: false,
      },
    }
  }

  const includeWires = options.includeReferenceWires ?? true
  const breakerClosed = options.initialBreakerClosed ?? (includeWires ? undefined : false)
  const tpl =
    sceneId === 'VFD-BENCH'
      ? buildVfdTestBench()
      : isStandardElectricalLabId(sceneId)
        ? buildStandardElectricalLabNetlist(sceneId)
        : buildStandardElectricalLabNetlist('E-01')

  const effectiveDevices: CircuitDeviceSpec[] =
    breakerClosed === undefined
      ? [...tpl.devices]
      : tpl.devices.map((d) => (d.kind === 'MCB_3P' ? { ...d, initialClosed: breakerClosed } : d))

  const labMeta = ELECTRICAL_LABS.find((l) => l.id === sceneId)
  const name =
    sceneId === 'VFD-BENCH'
      ? '通用变频器多段速与加减速调试台'
      : (labMeta?.title ?? `电气实训 ${sceneId}`)

  const components = buildMountedComponentsForDevices(effectiveDevices, {
    preset: resolveCabinetBoardPreset(sceneId),
  })
  const wires: WireInstance[] = includeWires ? tpl.wires.map((w) => ({ ...w })) : []

  const project: PlcProject = {
    schemaVersion: CURRENT_PLCPROJ_SCHEMA_VERSION,
    projectId: `proj-${sceneId.toLowerCase()}`,
    name,
    sceneId,
    wiringMode: 'FULL_CABINET_WIRING',
    driver: 'BUILTIN_IEC',
    components,
    wires,
    ioMappings: [],
    faults: [],
  }

  return {
    project,
    circuitInit: {
      devices: effectiveDevices,
      wires,
      faults: [],
      benchSupplyOn: includeWires,
    },
  }
}

export function buildProjectFromAutomationScene(sceneId: BenchmarkAutomationSceneId): PlcProject {
  const def = getBenchmarkSceneDefinition(sceneId)!
  const defaultMappings = generateDefaultIoTemplate(
    'SIEMENS',
    'SIMULATOR',
    def.ports.map((p) => ({ portId: p.portId, kind: p.direction, upiChannel: p.upiChannel })),
  ).map((m) => ({ portId: m.portId, plcAddress: m.plcAddress }))

  // Mount real ready-made CAD `.glb` cabinet hardware appropriate for each automation scene
  const upperRail = DEFAULT_CABINET_DIN35_RAILS[0]!
  const components: MountedComponent[] =
    sceneId === 'A-09' || sceneId === 'A-10'
      ? [
          {
            id: 'qf1',
            catalogId: 'mcb-3p',
            designator: 'QF1',
            position: [-0.28, upperRail.y, upperRail.z],
            rotationY: 0,
            parameters: { engineKind: 'MCB_3P' },
          },
          {
            id: 'vfd1',
            catalogId: 'vfd-general',
            designator: 'VFD1',
            position: [-0.08, upperRail.y, upperRail.z],
            rotationY: 0,
            parameters: { engineKind: 'VFD', automationPortId: 'vfd_fault_in' },
          },
          {
            id: 'hl1',
            catalogId: 'indicator-lamp',
            designator: 'HL1',
            position: [0.14, upperRail.y, upperRail.z],
            rotationY: 0,
            parameters: { engineKind: 'INDICATOR_LAMP', automationPortId: 'lamp_run' },
          },
          {
            id: 'sb0',
            catalogId: 'push-button-sb',
            designator: 'SB0',
            position: [0.24, upperRail.y, upperRail.z],
            rotationY: 0,
            parameters: {
              engineKind: 'PUSH_BUTTON',
              automationControlId: 'btn_estop',
              automationPortId: 'btn_estop',
            },
          },
          {
            id: 'm1',
            catalogId: 'motor-3ph',
            designator: 'M1',
            position: [0, 0.85, -1.78],
            rotationY: Math.PI / 2,
            motorBridge: 'Y',
            parameters: { engineKind: 'MOTOR_3P' },
          },
        ]
      : [
          {
            id: 'qf1',
            catalogId: 'mcb-3p',
            designator: 'QF1',
            position: [-0.46, upperRail.y, upperRail.z],
            rotationY: 0,
            parameters: { engineKind: 'MCB_3P' },
          },
          {
            id: 'vc1',
            catalogId: 'psu-24v',
            designator: 'VC1',
            position: [-0.34, upperRail.y, upperRail.z],
            rotationY: 0,
            parameters: { engineKind: 'DC_POWER_SUPPLY' },
          },
          ...(sceneId === 'A-15'
            ? [
                {
                  id: 'vfd1',
                  catalogId: 'vfd-general',
                  designator: 'VFD1',
                  position: [-0.18, upperRail.y, upperRail.z] as Vec3,
                  rotationY: 0,
                  parameters: { engineKind: 'VFD' },
                },
              ]
            : []),
          {
            id: 'sb1',
            catalogId: 'push-button-sb',
            designator: 'SB1',
            position: [0.34, upperRail.y, upperRail.z],
            rotationY: 0,
            parameters: { engineKind: 'PUSH_BUTTON' },
          },
          {
            id: 'hl1',
            catalogId: 'indicator-lamp',
            designator: 'HL1',
            position: [0.46, upperRail.y, upperRail.z],
            rotationY: 0,
            parameters: { engineKind: 'INDICATOR_LAMP' },
          },
        ]

  return {
    schemaVersion: CURRENT_PLCPROJ_SCHEMA_VERSION,
    projectId: `proj-${sceneId.toLowerCase()}`,
    name: def.title,
    sceneId,
    wiringMode: 'SOFT_IO_MAPPING',
    driver: 'BUILTIN_IEC',
    components,
    wires: [],
    ioMappings: defaultMappings,
    faults: [],
    hmiProject: createDefaultHmiProjectForScene(sceneId),
    plcConfig: {
      host: '127.0.0.1',
      port: 102,
      rack: 0,
      slot: 1,
      logicalStationNumber: 1,
      plcsimVariant: 'S7_1200_G1_NETTOPLCSIM',
      mcProtocol: 'MC_3E',
      cycleIntervalMs: 20,
    },
  }
}

/**
 * Reconciles legacy/draft automation `.plcproj` component lists against the canonical scene hardware:
 *   1. Backfills missing `automationControlId` / `automationPortId` metadata onto matching mounted IDs.
 *   2. Restores required 3D direct-click operator control devices (e.g. `SB0` E-stop on `A-09 / A-10`)
 *      when loading older drafts saved before those controls were added to the cabinet layout.
 */
export function reconcileAutomationSceneComponents(
  sceneId: BenchmarkAutomationSceneId,
  existing: readonly MountedComponent[],
): { readonly components: MountedComponent[]; readonly changed: boolean } {
  const canonical = buildProjectFromAutomationScene(sceneId).components
  if (existing.length === 0) {
    return { components: [...canonical], changed: canonical.length > 0 }
  }

  const canonicalById = new Map<string, MountedComponent>()
  for (const c of canonical) {
    canonicalById.set(c.id, c)
  }

  let changed = false
  const next: MountedComponent[] = existing.map((comp) => {
    const canon = canonicalById.get(comp.id)
    if (!canon?.parameters) return comp
    const curParams = comp.parameters ?? {}
    const canonCtrl = canon.parameters.automationControlId
    const canonPort = canon.parameters.automationPortId
    const needsCtrl =
      typeof canonCtrl === 'string' && typeof curParams.automationControlId !== 'string'
    const needsPort =
      typeof canonPort === 'string' && typeof curParams.automationPortId !== 'string'
    if (!needsCtrl && !needsPort) return comp
    changed = true
    return {
      ...comp,
      parameters: {
        ...curParams,
        ...(needsCtrl ? { automationControlId: canonCtrl } : {}),
        ...(needsPort ? { automationPortId: canonPort } : {}),
      },
    }
  })

  // Ensure every canonical 3D direct-click control device (e.g. A-09/A-10 SB0) is present
  for (const canon of canonical) {
    const reqCtrl = canon.parameters?.automationControlId
    if (typeof reqCtrl !== 'string') continue
    const alreadyPresent = next.some(
      (c) => c.id === canon.id || c.parameters?.automationControlId === reqCtrl,
    )
    if (alreadyPresent) continue
    changed = true
    const upperRail = DEFAULT_CABINET_DIN35_RAILS[0]!
    const occupiedX = next
      .filter((c) => Math.abs(c.position[1] - upperRail.y) < 0.08)
      .map((c) => c.position[0])
    let posX = canon.position[0]
    if (occupiedX.some((ox) => Math.abs(ox - posX) < 0.075)) {
      const candidates = [0.24, 0.34, 0.44, -0.44, 0.14, -0.34, 0.52]
      const free = candidates.find((cx) => occupiedX.every((ox) => Math.abs(ox - cx) >= 0.075))
      if (free !== undefined) posX = free
    }
    next.push({
      ...canon,
      position: [posX, canon.position[1], canon.position[2]],
    })
  }

  return { components: next, changed }
}

export { isBenchmarkAutomationSceneId }

export function buildMountedComponentForCatalogPlacement(params: {
  readonly item: MountableCatalogDevice
  readonly existing: readonly MountedComponent[]
  readonly position: Vec3
}): { readonly mounted: MountedComponent; readonly spec: CircuitDeviceSpec } {
  let num = 1
  const existingIds = new Set(params.existing.map((c) => c.id))
  const existingDes = new Set(params.existing.map((c) => c.designator.toUpperCase()))
  while (
    existingIds.has(`${params.item.designatorPrefix.toLowerCase()}${num}`) ||
    existingDes.has(`${params.item.designatorPrefix}${num}`.toUpperCase())
  ) {
    num += 1
  }
  const id = `${params.item.designatorPrefix.toLowerCase()}${num}`
  const designator = `${params.item.designatorPrefix}${num}`

  const spec: CircuitDeviceSpec = {
    id,
    designator,
    kind: params.item.engineKind,
    ratedVoltageV: params.item.engineKind === 'CONTACTOR' || params.item.engineKind === 'RELAY' ? 220 : 380,
    ratedCurrentAmps: params.item.engineKind === 'MCB_3P' ? 16 : params.item.engineKind === 'THERMAL_RELAY' ? 4.5 : undefined,
    fusePoles: params.item.fusePoles,
    initialClosed: params.item.engineKind === 'MCB_3P' ? false : undefined,
    timerMode: params.item.engineKind === 'TIMER_RELAY' ? 'ON_DELAY' : undefined,
    timerDelaySeconds: params.item.engineKind === 'TIMER_RELAY' ? 5 : undefined,
    thermalResetMode: params.item.engineKind === 'THERMAL_RELAY' ? 'H' : undefined,
    resistanceOhm: params.item.engineKind === 'RESISTOR' ? 100 : undefined,
    motorBridge: params.item.engineKind === 'MOTOR_3P' ? 'Y' : undefined,
  }

  const mounted: MountedComponent = {
    id,
    catalogId: params.item.catalogId,
    designator,
    position: params.position,
    rotationY: params.item.engineKind === 'MOTOR_3P' ? Math.PI / 2 : 0,
    motorBridge: params.item.engineKind === 'MOTOR_3P' ? 'Y' : undefined,
    parameters: encodeDeviceParams(spec),
  }

  return { mounted, spec }
}

export function syncComponentBridgeAndParams(
  components: readonly MountedComponent[],
  deviceId: string,
  patch: {
    readonly motorBridge?: MotorBridgeMode
    readonly paramsPatch?: Record<string, number | string | boolean>
  },
): MountedComponent[] {
  return components.map((c) => {
    if (c.id !== deviceId) return c
    return {
      ...c,
      motorBridge: patch.motorBridge !== undefined ? patch.motorBridge : c.motorBridge,
      parameters: patch.paramsPatch ? { ...c.parameters, ...patch.paramsPatch } : c.parameters,
    }
  })
}

const TUNABLE_PARAM_KEYS = new Set<string>([
  'ratedCurrentAmps',
  'thermalResetMode',
  'thermalTimeConstantS',
  'timerMode',
  'timerDelaySeconds',
  'transformerRatio',
  'resistanceOhm',
])

const BASELINE_ELECTRICAL_LAYOUT_CACHE = new Map<string, readonly MountedComponent[]>()

function getBaselineElectricalComponents(sceneId: string): readonly MountedComponent[] | null {
  if (BASELINE_ELECTRICAL_LAYOUT_CACHE.has(sceneId)) {
    return BASELINE_ELECTRICAL_LAYOUT_CACHE.get(sceneId)!
  }
  if (!isStandardElectricalLabId(sceneId) && sceneId !== 'VFD-BENCH') {
    return null
  }
  const built = buildProjectFromStandardLab(sceneId, {
    includeReferenceWires: false,
    initialBreakerClosed: false,
  })
  BASELINE_ELECTRICAL_LAYOUT_CACHE.set(sceneId, built.project.components)
  return built.project.components
}

const DEFAULT_METER_POSITIONS_CHECK: Readonly<Record<'dmm' | 'clamp' | 'tacho', readonly [number, number, number]>> = {
  dmm: [-0.46, 0.851, -1.62],
  clamp: [-0.22, 0.851, -1.60],
  tacho: [0.22, 0.851, -1.60],
}

function hasCustomBenchMeters(project: PlcProject): boolean {
  const meters = project.benchMeters
  if (!meters) return false
  const dmm = meters.dmm
  if (dmm) {
    if (dmm.range && dmm.range !== 'VAC') return true
    if (dmm.redJack && dmm.redJack !== 'V_OHM') return true
    if (dmm.blackJack && dmm.blackJack !== 'COM') return true
    if (dmm.deployed === false) return true
    const defPos = DEFAULT_METER_POSITIONS_CHECK.dmm
    if (
      Math.hypot(
        dmm.position[0] - defPos[0],
        dmm.position[1] - defPos[1],
        dmm.position[2] - defPos[2],
      ) > 5e-3
    ) {
      return true
    }
  }
  for (const id of ['clamp', 'tacho'] as const) {
    const m = meters[id]
    if (!m) continue
    if (m.deployed === true) return true
    const defPos = DEFAULT_METER_POSITIONS_CHECK[id]
    if (
      Math.hypot(
        m.position[0] - defPos[0],
        m.position[1] - defPos[1],
        m.position[2] - defPos[2],
      ) > 5e-3
    ) {
      return true
    }
  }
  return false
}

/**
 * Returns true when an electrical project's mounted components, cabinet positions,
 * benchtop meter settings (`range` / jacks / placement), or tunable parameters
 * (`FR1` rated current / reset mode, `KT1` delay / mode, `M1` bridge, `VFD` parameters)
 * diverge from the fresh factory baseline for its scene.
 */
export function hasElectricalProjectCustomizations(project: PlcProject): boolean {
  if (project.sceneId.startsWith('A-')) return false
  if (project.sceneId === 'FREE-CABINET') {
    return project.components.length > 0 || hasCustomBenchMeters(project)
  }
  if (hasCustomBenchMeters(project)) return true
  const defaultDevices = isStandardElectricalLabId(project.sceneId)
    ? buildStandardElectricalLabNetlist(project.sceneId).devices
    : project.sceneId === 'VFD-BENCH'
      ? buildVfdTestBench().devices
      : null
  if (!defaultDevices) return false
  if (project.components.length !== defaultDevices.length) return true

  const baselineComps = getBaselineElectricalComponents(project.sceneId)
  const baselineCompById = baselineComps
    ? new Map<string, MountedComponent>(baselineComps.map((c) => [c.id, c]))
    : null

  const defaultById = new Map<string, CircuitDeviceSpec>(defaultDevices.map((d) => [d.id, d]))
  for (const comp of project.components) {
    const def = defaultById.get(comp.id)
    if (!def) return true
    const baseComp = baselineCompById?.get(comp.id)
    if (baseComp) {
      const posDist = Math.hypot(
        comp.position[0] - baseComp.position[0],
        comp.position[1] - baseComp.position[1],
        comp.position[2] - baseComp.position[2],
      )
      if (posDist > 2e-3) return true
      if (Math.abs((comp.rotationY ?? 0) - (baseComp.rotationY ?? 0)) > 1e-3) return true
    }
    const defaultBridge = def.kind === 'MOTOR_3P' ? (def.motorBridge ?? 'Y') : def.motorBridge
    if (defaultBridge !== comp.motorBridge) return true
    const defaultParams = encodeDeviceParams(def)
    const allKeys = new Set<string>([
      ...Object.keys(defaultParams),
      ...Object.keys(comp.parameters ?? {}),
    ])
    for (const k of allKeys) {
      if (!TUNABLE_PARAM_KEYS.has(k) && !k.startsWith('vfd_')) continue
      const a = defaultParams[k]
      const b = comp.parameters?.[k]
      if (typeof a === 'number' && typeof b === 'number') {
        if (Math.abs(a - b) > 1e-6) return true
      } else if (a !== b) {
        return true
      }
    }
  }
  return false
}
