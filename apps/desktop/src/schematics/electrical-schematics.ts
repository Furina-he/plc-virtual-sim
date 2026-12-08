import { terminalKey, type WireColor, type WireInstance } from '@plc-sim/core'
import {
  buildStandardElectricalLabNetlist,
  buildVfdTestBench,
  type StandardElectricalLabId,
} from '@plc-sim/circuit-solver'
import type { CrossRefInfo } from './gb-symbols'

export type SchematicLabId = StandardElectricalLabId | 'VFD-BENCH'

export type SchematicSymbolKind =
  | 'MCB_3P'
  | 'FUSE_3P'
  | 'FUSE_1P'
  | 'CONTACTOR_MAIN_3P'
  | 'THERMAL_HEATER_3P'
  | 'CONTACT_NO'
  | 'CONTACT_NC'
  | 'COIL'
  | 'LAMP'
  | 'MOTOR_3P'
  | 'TRANSFORMER'
  | 'BRIDGE_RECTIFIER'
  | 'RESISTOR'
  | 'VFD'

export interface SchematicTerminalAnchor {
  readonly componentId: string
  readonly terminalId: string
  readonly key: string
  readonly x: number
  readonly y: number
  readonly label?: string
  readonly labelDx?: number
  readonly labelDy?: number
}

export interface SchematicSymbolPlacement {
  readonly id: string
  readonly componentId: string
  readonly designator: string
  readonly kind: SchematicSymbolKind
  readonly x: number
  readonly y: number
  readonly poleSpacing?: number
  readonly variant?: 'aux' | 'push' | 'thermal' | 'timer_on_nc' | 'timer_on_no'
  readonly orientation?: 'horizontal' | 'vertical'
  readonly labelSide?: 'left' | 'right'
  readonly sixTerminal?: boolean
  readonly isTimer?: boolean
  readonly colorTone?: 'green' | 'amber'
  readonly crossRef?: CrossRefInfo
}

export interface SchematicWirePath {
  readonly refWireId: string
  readonly fromComponentId: string
  readonly fromTerminalId: string
  readonly toComponentId: string
  readonly toTerminalId: string
  readonly fromKey: string
  readonly toKey: string
  readonly circuitGroup: 'power' | 'control'
  readonly color: WireColor
  readonly wireNumber?: string
  readonly points: readonly (readonly [number, number])[]
}

export interface SchematicAnnotationLink {
  readonly x1: number
  readonly y1: number
  readonly x2: number
  readonly y2: number
  readonly label?: string
}

export interface ElectricalSchematicDocument {
  readonly labId: SchematicLabId
  readonly title: string
  readonly subtitle: string
  readonly drawingCode: string
  readonly viewBox: readonly [number, number, number, number]
  readonly dividerX: number
  readonly columns: readonly { readonly col: number; readonly x: number; readonly width: number }[]
  readonly busbarY: readonly [number, number, number]
  readonly controlTopY: number
  readonly neutralRailY: number
  readonly symbols: readonly SchematicSymbolPlacement[]
  readonly anchors: readonly SchematicTerminalAnchor[]
  readonly wires: readonly SchematicWirePath[]
  readonly mechanicalLinks: readonly SchematicAnnotationLink[]
}

function makeColumns(count = 10): readonly { readonly col: number; readonly x: number; readonly width: number }[] {
  const startX = 24
  const totalW = 912
  const w = totalW / count
  return Array.from({ length: count }, (_, idx) => ({
    col: idx + 1,
    x: Math.round(startX + idx * w),
    width: Math.round(w),
  }))
}

interface BuilderState {
  symbols: SchematicSymbolPlacement[]
  anchors: Map<string, SchematicTerminalAnchor>
  wires: SchematicWirePath[]
  mechanicalLinks: SchematicAnnotationLink[]
}

function createBuilder(): BuilderState {
  return {
    symbols: [],
    anchors: new Map(),
    wires: [],
    mechanicalLinks: [],
  }
}

function addAnchor(
  b: BuilderState,
  componentId: string,
  terminalId: string,
  x: number,
  y: number,
  label?: string,
  labelDx = 8,
  labelDy = -4,
): void {
  const key = terminalKey(componentId, terminalId)
  b.anchors.set(key, {
    componentId,
    terminalId,
    key,
    x,
    y,
    label: label ?? terminalId,
    labelDx,
    labelDy,
  })
}

function addMcb3P(b: BuilderState, compId: string, designator: string, x: number, y: number, sp = 24) {
  b.symbols.push({ id: `${compId}_main`, componentId: compId, designator, kind: 'MCB_3P', x, y, poleSpacing: sp })
  addAnchor(b, compId, 'L1', x - sp, y - 24, 'L1', -7, -6)
  addAnchor(b, compId, 'L2', x, y - 24, 'L2', -7, -6)
  addAnchor(b, compId, 'L3', x + sp, y - 24, 'L3', -7, -6)
  addAnchor(b, compId, 'T1', x - sp, y + 24, 'T1', -7, 11)
  addAnchor(b, compId, 'T2', x, y + 24, 'T2', -7, 11)
  addAnchor(b, compId, 'T3', x + sp, y + 24, 'T3', -7, 11)
}

function addFuse3P(b: BuilderState, compId: string, designator: string, x: number, y: number, sp = 24) {
  b.symbols.push({ id: `${compId}_3p`, componentId: compId, designator, kind: 'FUSE_3P', x, y, poleSpacing: sp })
  addAnchor(b, compId, 'L1', x - sp, y - 22, 'L1', -7, -5)
  addAnchor(b, compId, 'L2', x, y - 22, 'L2', -7, -5)
  addAnchor(b, compId, 'L3', x + sp, y - 22, 'L3', -7, -5)
  addAnchor(b, compId, 'T1', x - sp, y + 22, 'T1', -7, 11)
  addAnchor(b, compId, 'T2', x, y + 22, 'T2', -7, 11)
  addAnchor(b, compId, 'T3', x + sp, y + 22, 'T3', -7, 11)
}

function addFuse1P(
  b: BuilderState,
  compId: string,
  designator: string,
  x: number,
  y: number,
  orientation: 'horizontal' | 'vertical' = 'horizontal',
) {
  b.symbols.push({ id: `${compId}_1p`, componentId: compId, designator, kind: 'FUSE_1P', x, y, orientation })
  if (orientation === 'horizontal') {
    addAnchor(b, compId, '1', x - 20, y, '1', -4, -8)
    addAnchor(b, compId, '2', x + 20, y, '2', 4, -8)
  } else {
    addAnchor(b, compId, '1', x, y - 20, '1', 8, -2)
    addAnchor(b, compId, '2', x, y + 20, '2', 8, 8)
  }
}

function addContactorMain(
  b: BuilderState,
  compId: string,
  designator: string,
  x: number,
  y: number,
  sp = 24,
  labelSide: 'left' | 'right' = 'left',
) {
  b.symbols.push({
    id: `${compId}_main`,
    componentId: compId,
    designator,
    kind: 'CONTACTOR_MAIN_3P',
    x,
    y,
    poleSpacing: sp,
    labelSide,
  })
  addAnchor(b, compId, '1', x - sp, y - 22, '1', -6, -5)
  addAnchor(b, compId, '3', x, y - 22, '3', -6, -5)
  addAnchor(b, compId, '5', x + sp, y - 22, '5', -6, -5)
  addAnchor(b, compId, '2', x - sp, y + 22, '2', -6, 11)
  addAnchor(b, compId, '4', x, y + 22, '4', -6, 11)
  addAnchor(b, compId, '6', x + sp, y + 22, '6', -6, 11)
}

function addThermalHeater(b: BuilderState, compId: string, designator: string, x: number, y: number, sp = 24) {
  b.symbols.push({
    id: `${compId}_heater`,
    componentId: compId,
    designator,
    kind: 'THERMAL_HEATER_3P',
    x,
    y,
    poleSpacing: sp,
  })
  addAnchor(b, compId, '1', x - sp, y - 22, '1', -6, -5)
  addAnchor(b, compId, '3', x, y - 22, '3', -6, -5)
  addAnchor(b, compId, '5', x + sp, y - 22, '5', -6, -5)
  addAnchor(b, compId, '2', x - sp, y + 22, '2', -6, 11)
  addAnchor(b, compId, '4', x, y + 22, '4', -6, 11)
  addAnchor(b, compId, '6', x + sp, y + 22, '6', -6, 11)
}

function addMotor(
  b: BuilderState,
  compId: string,
  designator: string,
  x: number,
  y: number,
  sixTerminal = false,
  sp = 24,
) {
  b.symbols.push({
    id: `${compId}_motor`,
    componentId: compId,
    designator,
    kind: 'MOTOR_3P',
    x,
    y,
    sixTerminal,
    poleSpacing: sp,
  })
  addAnchor(b, compId, 'U1', x - sp, y - 34, 'U1', -10, -5)
  addAnchor(b, compId, 'V1', x, y - 34, 'V1', -8, -5)
  addAnchor(b, compId, 'W1', x + sp, y - 34, 'W1', -6, -5)
  if (sixTerminal) {
    addAnchor(b, compId, 'U2', x - sp, y + 34, 'U2', -10, 11)
    addAnchor(b, compId, 'V2', x, y + 34, 'V2', -8, 11)
    addAnchor(b, compId, 'W2', x + sp, y + 34, 'W2', -6, 11)
  }
}

function addContact(
  b: BuilderState,
  idSuffix: string,
  compId: string,
  designator: string,
  contactType: 'NO' | 'NC',
  topTerm: string,
  botTerm: string,
  x: number,
  y: number,
  variant: 'aux' | 'push' | 'thermal' | 'timer_on_nc' | 'timer_on_no' = 'aux',
  labelSide: 'left' | 'right' = 'left',
) {
  b.symbols.push({
    id: `${compId}_${idSuffix}`,
    componentId: compId,
    designator,
    kind: contactType === 'NO' ? 'CONTACT_NO' : 'CONTACT_NC',
    x,
    y,
    variant,
    labelSide,
  })
  const dx = labelSide === 'right' ? -10 : 8
  addAnchor(b, compId, topTerm, x, y - 18, topTerm, dx, -3)
  addAnchor(b, compId, botTerm, x, y + 18, botTerm, dx, 10)
}

function addCoil(
  b: BuilderState,
  compId: string,
  designator: string,
  x: number,
  y: number,
  crossRef?: CrossRefInfo,
  isTimer = false,
) {
  b.symbols.push({
    id: `${compId}_coil`,
    componentId: compId,
    designator,
    kind: 'COIL',
    x,
    y,
    isTimer,
    crossRef,
  })
  addAnchor(b, compId, 'A1', x, y - 18, 'A1', 8, -3)
  addAnchor(b, compId, 'A2', x, y + 18, 'A2', 8, 10)
}

function addLamp(
  b: BuilderState,
  compId: string,
  designator: string,
  x: number,
  y: number,
  colorTone: 'green' | 'amber' = 'green',
) {
  b.symbols.push({
    id: `${compId}_lamp`,
    componentId: compId,
    designator,
    kind: 'LAMP',
    x,
    y,
    colorTone,
  })
  addAnchor(b, compId, 'X1', x, y - 18, 'X1', 8, -3)
  addAnchor(b, compId, 'X2', x, y + 18, 'X2', 8, 10)
}

function isPowerGroup(w: WireInstance): boolean {
  return (
    w.color === 'L1_YELLOW' ||
    w.color === 'L2_GREEN' ||
    w.color === 'L3_RED' ||
    w.color === 'PE_YELLOW_GREEN' ||
    w.crossSectionMm2 >= 1.5
  )
}

/**
 * Generates clean Manhattan orthogonal routes from reference netlist wires,
 * accepting optional explicit waypoints for complex cross-overs (e.g. phase swap, Y-Δ, DC brake).
 */
function routeNetlistWires(
  b: BuilderState,
  netlistWires: readonly WireInstance[],
  customWaypoints: Record<string, readonly (readonly [number, number])[]> = {},
  wireNumbers: Record<string, string> = {},
): void {
  for (const w of netlistWires) {
    const fromKey = terminalKey(w.fromComponentId, w.fromTerminalId)
    const toKey = terminalKey(w.toComponentId, w.toTerminalId)
    const a = b.anchors.get(fromKey)
    const z = b.anchors.get(toKey)
    if (!a || !z) {
      throw new Error(`Schematic anchor missing for wire ${w.id}: ${fromKey} -> ${toKey}`)
    }
    const via = customWaypoints[w.id]
    let points: (readonly [number, number])[]
    if (via && via.length > 0) {
      points = [[a.x, a.y], ...via, [z.x, z.y]]
    } else if (Math.abs(a.x - z.x) < 1 || Math.abs(a.y - z.y) < 1) {
      points = [
        [a.x, a.y],
        [z.x, z.y],
      ]
    } else {
      // Orthogonal dogleg: prefer horizontal-first on top/bottom buses, vertical-first otherwise
      const midY = Math.round((a.y + z.y) / 2)
      if (Math.abs(a.y - z.y) <= 18) {
        points = [
          [a.x, a.y],
          [z.x, a.y],
          [z.x, z.y],
        ]
      } else {
        points = [
          [a.x, a.y],
          [a.x, midY],
          [z.x, midY],
          [z.x, z.y],
        ]
      }
    }
    b.wires.push({
      refWireId: w.id,
      fromComponentId: w.fromComponentId,
      fromTerminalId: w.fromTerminalId,
      toComponentId: w.toComponentId,
      toTerminalId: w.toTerminalId,
      fromKey,
      toKey,
      circuitGroup: isPowerGroup(w) ? 'power' : 'control',
      color: w.color,
      wireNumber: wireNumbers[w.id],
      points,
    })
  }
}

function addCommonSupply(
  b: BuilderState,
  qfX: number,
  sp = 24,
  fu2X = 505,
  fu2Y = 122,
  neutralX = 630,
  neutralY = 428,
) {
  // Three-phase busbar tap points for PWR (src)
  addAnchor(b, 'src', 'L1', qfX - sp, 78, 'L1', -18, 3)
  addAnchor(b, 'src', 'L2', qfX, 94, 'L2', -18, 3)
  addAnchor(b, 'src', 'L3', qfX + sp, 110, 'L3', -18, 3)
  addAnchor(b, 'src', 'N', neutralX, neutralY, 'N', 8, 4)

  addMcb3P(b, 'qf1', 'QF1', qfX, 160, sp)
  addFuse3P(b, 'fu1', 'FU1', qfX, 232, sp)
  addFuse1P(b, 'fu2', 'FU2', fu2X, fu2Y, 'horizontal')
}

function buildE01Doc(): ElectricalSchematicDocument {
  const tpl = buildStandardElectricalLabNetlist('E-01')
  const b = createBuilder()
  const qfX = 186
  addCommonSupply(b, qfX, 24, 520, 128, 636, 434)
  addContactorMain(b, 'km1', 'KM1', qfX, 306, 24)
  addThermalHeater(b, 'fr1', 'FR1', qfX, 378, 24)
  addMotor(b, 'm1', 'M1', qfX, 456, false, 24)

  // Control circuit right of divider (x = 468)
  addContact(b, 'nc', 'fr1', 'FR1', 'NC', '95', '96', 636, 168, 'thermal')
  addContact(b, 'nc', 'sb1', 'SB1 停', 'NC', '1', '2', 636, 224, 'push')
  addContact(b, 'no', 'sb2', 'SB2 启', 'NO', '3', '4', 636, 294, 'push')
  addContact(b, 'no13', 'km1', 'KM1', 'NO', '13', '14', 738, 294, 'aux', 'right')
  addCoil(b, 'km1', 'KM1', 636, 386, { mainCols: '2', noCols: '8', ncCols: '—' })

  routeNetlistWires(
    b,
    tpl.wires,
    {
      w_qf_fu2: [
        [qfX - 24, 198],
        [488, 198],
        [488, 128],
      ],
      w_e01_c1: [[636, 128]],
      w_e01_self_hold_in: [
        [636, 258],
        [738, 258],
      ],
      w_e01_self_hold: [
        [738, 344],
        [636, 344],
      ],
    },
    {
      w_qf_fu2: '1',
      w_e01_c1: '2',
      w_e01_c2: '3',
      w_e01_c3: '4',
      w_e01_c4: '5',
      w_e01_cn: 'N',
    },
  )

  return {
    labId: 'E-01',
    title: 'E-01 三相异步电动机自锁控制原理图',
    subtitle: '主回路 380V~ 50Hz · 控制回路 220V~ · 含 KM1(13-14) 失压自锁',
    drawingCode: 'GB/T 4728 · E-01',
    viewBox: [0, 0, 960, 560],
    dividerX: 468,
    columns: makeColumns(10),
    busbarY: [78, 94, 110],
    controlTopY: 128,
    neutralRailY: 434,
    symbols: b.symbols,
    anchors: Array.from(b.anchors.values()),
    wires: b.wires,
    mechanicalLinks: b.mechanicalLinks,
  }
}

function buildE02Doc(): ElectricalSchematicDocument {
  const tpl = buildStandardElectricalLabNetlist('E-02')
  const b = createBuilder()
  const qfX = 186
  addCommonSupply(b, qfX, 24, 520, 128, 668, 434)
  addContactorMain(b, 'km1', 'KM1', qfX, 314, 24)
  addMotor(b, 'm1', 'M1', qfX, 444, false, 24)

  // Control circuit (Jog without self-hold)
  addContact(b, 'no', 'sb1', 'SB1 点动', 'NO', '3', '4', 668, 252, 'push')
  addCoil(b, 'km1', 'KM1', 668, 376, { mainCols: '2', noCols: '—', ncCols: '—' })

  routeNetlistWires(
    b,
    tpl.wires,
    {
      w_qf_fu2: [
        [qfX - 24, 198],
        [488, 198],
        [488, 128],
      ],
      w_e02_c1: [[668, 128]],
    },
    {
      w_qf_fu2: '1',
      w_e02_c1: '2',
      w_e02_c2: '3',
      w_e02_cn: 'N',
    },
  )

  return {
    labId: 'E-02',
    title: 'E-02 三相异步电动机点动控制原理图',
    subtitle: '主回路 380V~ 50Hz · 控制回路 220V~ · 按下 SB1 吸合、松手即释放',
    drawingCode: 'GB/T 4728 · E-02',
    viewBox: [0, 0, 960, 560],
    dividerX: 468,
    columns: makeColumns(10),
    busbarY: [78, 94, 110],
    controlTopY: 128,
    neutralRailY: 434,
    symbols: b.symbols,
    anchors: Array.from(b.anchors.values()),
    wires: b.wires,
    mechanicalLinks: b.mechanicalLinks,
  }
}

function buildE03Doc(): ElectricalSchematicDocument {
  const tpl = buildStandardElectricalLabNetlist('E-03')
  const b = createBuilder()
  const qfX = 160
  const m2X = 334
  addCommonSupply(b, qfX, 22, 488, 128, 578, 434)

  // M1 main
  addContactorMain(b, 'km1', 'KM1', qfX, 306, 22)
  addThermalHeater(b, 'fr1', 'FR1', qfX, 378, 22)
  addMotor(b, 'm1', 'M1', qfX, 456, false, 22)

  // M2 main
  addContactorMain(b, 'km2', 'KM2', m2X, 306, 22)
  addThermalHeater(b, 'fr2', 'FR2', m2X, 378, 22)
  addMotor(b, 'm2', 'M2', m2X, 456, false, 22)

  // Control M1 (cols 6-7)
  addContact(b, 'nc', 'fr1', 'FR1', 'NC', '95', '96', 578, 168, 'thermal')
  addContact(b, 'nc', 'sb1', 'SB1 停1', 'NC', '1', '2', 578, 224, 'push')
  addContact(b, 'no', 'sb2', 'SB2 启1', 'NO', '3', '4', 578, 294, 'push')
  addContact(b, 'no13', 'km1', 'KM1', 'NO', '13', '14', 658, 294, 'aux', 'right')
  addCoil(b, 'km1', 'KM1', 578, 386, { mainCols: '2', noCols: '7,8', ncCols: '—' })

  // Control M2 (cols 8-9, gated by KM1 43-44)
  addContact(b, 'no43', 'km1', 'KM1', 'NO', '43', '44', 760, 152, 'aux')
  addContact(b, 'nc', 'fr2', 'FR2', 'NC', '95', '96', 760, 200, 'thermal')
  addContact(b, 'nc', 'sb3', 'SB3 停2', 'NC', '1', '2', 760, 248, 'push')
  addContact(b, 'no', 'sb4', 'SB4 启2', 'NO', '3', '4', 760, 308, 'push')
  addContact(b, 'no13', 'km2', 'KM2', 'NO', '13', '14', 844, 308, 'aux', 'right')
  addCoil(b, 'km2', 'KM2', 760, 386, { mainCols: '4', noCols: '9', ncCols: '—' })

  routeNetlistWires(
    b,
    tpl.wires,
    {
      w_qf_fu2: [
        [qfX - 22, 198],
        [456, 198],
        [456, 128],
      ],
      w_e03_m2_l1: [
        [qfX - 22, 268],
        [m2X - 22, 268],
      ],
      w_e03_m2_l2: [
        [qfX, 274],
        [m2X, 274],
      ],
      w_e03_m2_l3: [
        [qfX + 22, 280],
        [m2X + 22, 280],
      ],
      w_e03_c1: [[578, 128]],
      w_e03_c5: [
        [578, 258],
        [658, 258],
      ],
      w_e03_c6: [
        [658, 344],
        [578, 344],
      ],
      w_e03_c7: [[760, 128]],
      w_e03_c12: [
        [760, 276],
        [844, 276],
      ],
      w_e03_c13: [
        [844, 348],
        [760, 348],
      ],
      w_e03_cn2: [
        [760, 424],
        [578, 424],
      ],
    },
    {
      w_qf_fu2: '1',
      w_e03_c1: '2',
      w_e03_c3: '4',
      w_e03_c7: '2',
      w_e03_c8: '6',
    },
  )

  return {
    labId: 'E-03',
    title: 'E-03 双电机顺序启动控制原理图',
    subtitle: '主回路 M1 / M2 并列 · M2 支路串联 KM1(43-44) 常开触点实现先 M1 后 M2 顺序启停',
    drawingCode: 'GB/T 4728 · E-03',
    viewBox: [0, 0, 960, 560],
    dividerX: 440,
    columns: makeColumns(10),
    busbarY: [78, 94, 110],
    controlTopY: 128,
    neutralRailY: 434,
    symbols: b.symbols,
    anchors: Array.from(b.anchors.values()),
    wires: b.wires,
    mechanicalLinks: b.mechanicalLinks,
  }
}

function buildE04Doc(): ElectricalSchematicDocument {
  const tpl = buildStandardElectricalLabNetlist('E-04')
  const b = createBuilder()
  const qfX = 186
  addCommonSupply(b, qfX, 24, 512, 128, 608, 434)
  addContactorMain(b, 'km1', 'KM1', qfX, 306, 24)
  addThermalHeater(b, 'fr1', 'FR1', qfX, 378, 24)
  addMotor(b, 'm1', 'M1', qfX, 456, false, 24)

  // Control: FR1 -> SB11(NC) -> SB21(NC) -> (SB12 || SB22 || KM1 13-14) -> KM1 coil
  addContact(b, 'nc', 'fr1', 'FR1', 'NC', '95', '96', 608, 158, 'thermal')
  addContact(b, 'nc', 'sb11', 'SB11 甲停', 'NC', '1', '2', 608, 206, 'push')
  addContact(b, 'nc', 'sb21', 'SB21 乙停', 'NC', '1', '2', 608, 254, 'push')
  addContact(b, 'no', 'sb12', 'SB12 甲启', 'NO', '3', '4', 608, 316, 'push')
  addContact(b, 'no', 'sb22', 'SB22 乙启', 'NO', '3', '4', 716, 316, 'push')
  addContact(b, 'no13', 'km1', 'KM1', 'NO', '13', '14', 824, 316, 'aux', 'right')
  addCoil(b, 'km1', 'KM1', 608, 392, { mainCols: '2', noCols: '9', ncCols: '—' })

  routeNetlistWires(
    b,
    tpl.wires,
    {
      w_qf_fu2: [
        [qfX - 24, 198],
        [480, 198],
        [480, 128],
      ],
      w_e04_c1: [[608, 128]],
      w_e04_c5: [
        [608, 286],
        [716, 286],
      ],
      w_e04_c6: [
        [716, 286],
        [824, 286],
      ],
      w_e04_c7: [
        [608, 348],
        [716, 348],
      ],
      w_e04_c8: [
        [716, 348],
        [824, 348],
      ],
      w_e04_c9: [
        [824, 356],
        [608, 356],
      ],
    },
    {
      w_qf_fu2: '1',
      w_e04_c1: '2',
      w_e04_c3: '3',
      w_e04_c4: '4',
      w_e04_c9: '5',
    },
  )

  return {
    labId: 'E-04',
    title: 'E-04 两地与多地控制原理图',
    subtitle: '甲乙两地停止按钮 SB11 / SB21 常闭串联，启动按钮 SB12 / SB22 常开并联',
    drawingCode: 'GB/T 4728 · E-04',
    viewBox: [0, 0, 960, 560],
    dividerX: 468,
    columns: makeColumns(10),
    busbarY: [78, 94, 110],
    controlTopY: 128,
    neutralRailY: 434,
    symbols: b.symbols,
    anchors: Array.from(b.anchors.values()),
    wires: b.wires,
    mechanicalLinks: b.mechanicalLinks,
  }
}

function buildE05Doc(): ElectricalSchematicDocument {
  const tpl = buildStandardElectricalLabNetlist('E-05')
  const b = createBuilder()
  const qfX = 160
  const km2X = 324
  addCommonSupply(b, qfX, 22, 488, 128, 594, 434)

  // Main power: KM1 forward + KM2 reverse with L1/L3 swap
  addContactorMain(b, 'km1', 'KM1 正', qfX, 304, 22)
  addContactorMain(b, 'km2', 'KM2 反', km2X, 304, 22, 'right')
  addThermalHeater(b, 'fr1', 'FR1', qfX, 376, 22)
  addMotor(b, 'm1', 'M1', qfX, 466, false, 22)

  // Control: FR1 -> SB1 -> Fwd branch (594 / 670) & Rev branch (776 / 852)
  addContact(b, 'nc', 'fr1', 'FR1', 'NC', '95', '96', 594, 148, 'thermal')
  addContact(b, 'nc', 'sb1', 'SB1 停', 'NC', '1', '2', 594, 198, 'push')

  // Forward branch
  addContact(b, 'no', 'sb2', 'SB2 正', 'NO', '3', '4', 594, 248, 'push')
  addContact(b, 'no13', 'km1', 'KM1', 'NO', '13', '14', 670, 248, 'aux', 'right')
  addContact(b, 'nc', 'sb3', 'SB3', 'NC', '1', '2', 594, 298, 'push')
  addContact(b, 'nc21', 'km2', 'KM2', 'NC', '21', '22', 594, 348, 'aux')
  addCoil(b, 'km1', 'KM1', 594, 398, { mainCols: '2', noCols: '7', ncCols: '8' })

  // Reverse branch
  addContact(b, 'no', 'sb3', 'SB3 反', 'NO', '3', '4', 776, 248, 'push')
  addContact(b, 'no13', 'km2', 'KM2', 'NO', '13', '14', 852, 248, 'aux', 'right')
  addContact(b, 'nc', 'sb2', 'SB2', 'NC', '1', '2', 776, 298, 'push')
  addContact(b, 'nc21', 'km1', 'KM1', 'NC', '21', '22', 776, 348, 'aux')
  addCoil(b, 'km2', 'KM2', 776, 398, { mainCols: '4', noCols: '9', ncCols: '6' })

  // Compound button mechanical linkage dashed lines
  b.mechanicalLinks.push(
    { x1: 594, y1: 248, x2: 776, y2: 298, label: '复合联动 SB2' },
    { x1: 776, y1: 248, x2: 594, y2: 298, label: '复合联动 SB3' },
  )

  routeNetlistWires(
    b,
    tpl.wires,
    {
      w_qf_fu2: [
        [qfX - 22, 198],
        [456, 198],
        [456, 128],
      ],
      // Phase swap L1->KM2:5, L2->KM2:3, L3->KM2:1
      w_e05_l1_km2: [
        [qfX - 22, 266],
        [km2X + 22, 266],
      ],
      w_e05_l2_km2: [
        [qfX, 272],
        [km2X, 272],
      ],
      w_e05_l3_km2: [
        [qfX + 22, 278],
        [km2X - 22, 278],
      ],
      // Bottom join KM2 -> KM1
      w_e05_km2_km1_2: [
        [km2X - 22, 338],
        [qfX - 22, 338],
      ],
      w_e05_km2_km1_4: [
        [km2X, 344],
        [qfX, 344],
      ],
      w_e05_km2_km1_6: [
        [km2X + 22, 350],
        [qfX + 22, 350],
      ],
      w_e05_c1: [[594, 128]],
      w_e05_cf2: [
        [594, 224],
        [670, 224],
      ],
      w_e05_cf3: [
        [670, 274],
        [594, 274],
      ],
      w_e05_cr1: [
        [594, 220],
        [776, 220],
      ],
      w_e05_cr2: [
        [776, 224],
        [852, 224],
      ],
      w_e05_cr3: [
        [852, 274],
        [776, 274],
      ],
      w_e05_cn2: [
        [776, 424],
        [594, 424],
      ],
    },
    {
      w_qf_fu2: '1',
      w_e05_c1: '2',
      w_e05_cf1: '4',
      w_e05_cf5: '6',
      w_e05_cr5: '8',
    },
  )

  return {
    labId: 'E-05',
    title: 'E-05 按钮与接触器双重联锁正反转原理图',
    subtitle: '主回路 KM2 对调 L1 / L3 换相 · 控制回路含复合按钮与 KM1 / KM2 常闭双重互锁',
    drawingCode: 'GB/T 4728 · E-05',
    viewBox: [0, 0, 960, 560],
    dividerX: 440,
    columns: makeColumns(10),
    busbarY: [78, 94, 110],
    controlTopY: 128,
    neutralRailY: 434,
    symbols: b.symbols,
    anchors: Array.from(b.anchors.values()),
    wires: b.wires,
    mechanicalLinks: b.mechanicalLinks,
  }
}

function buildE06Doc(): ElectricalSchematicDocument {
  const tpl = buildStandardElectricalLabNetlist('E-06')
  const b = createBuilder()
  const qfX = 186
  addCommonSupply(b, qfX, 24, 502, 128, 594, 434)
  addContactorMain(b, 'km1', 'KM1', qfX, 306, 24)
  addThermalHeater(b, 'fr1', 'FR1', qfX, 378, 24)
  addMotor(b, 'm1', 'M1', qfX, 456, false, 24)

  // Control core
  addContact(b, 'nc', 'fr1', 'FR1', 'NC', '95', '96', 594, 168, 'thermal')
  addContact(b, 'nc', 'sb1', 'SB1 停', 'NC', '1', '2', 594, 224, 'push')
  addContact(b, 'no', 'sb2', 'SB2 启', 'NO', '3', '4', 594, 294, 'push')
  addContact(b, 'no13', 'km1', 'KM1', 'NO', '13', '14', 674, 294, 'aux', 'right')
  addCoil(b, 'km1', 'KM1', 594, 386, { mainCols: '2', noCols: '7,8', ncCols: '—' })

  // HL1 running lamp via KM1(43-44)
  addContact(b, 'no43', 'km1', 'KM1', 'NO', '43', '44', 764, 250, 'aux')
  addLamp(b, 'hl1', 'HL1 运行', 764, 386, 'green')

  // HL2 overload lamp via FR1(97-98)
  addContact(b, 'no97', 'fr1', 'FR1', 'NO', '97', '98', 858, 250, 'thermal')
  addLamp(b, 'hl2', 'HL2 过载', 858, 386, 'amber')

  routeNetlistWires(
    b,
    tpl.wires,
    {
      w_qf_fu2: [
        [qfX - 24, 198],
        [472, 198],
        [472, 128],
      ],
      w_e06_hl1_in: [[764, 128]],
      w_e06_hl1_n: [
        [764, 424],
        [594, 424],
      ],
      w_e06_hl2_in: [
        [594, 142],
        [858, 142],
      ],
      w_e06_hl2_n: [
        [858, 424],
        [764, 424],
      ],
      w_e01_c1: [[594, 128]],
      w_e01_self_hold_in: [
        [594, 258],
        [674, 258],
      ],
      w_e01_self_hold: [
        [674, 344],
        [594, 344],
      ],
    },
    {
      w_qf_fu2: '1',
      w_e01_c1: '2',
      w_e06_hl1_out: '6',
      w_e06_hl2_out: '8',
    },
  )

  return {
    labId: 'E-06',
    title: 'E-06 过载保护自锁与状态指示原理图',
    subtitle: 'FR1 反时限脱扣断开 95-96 停机，并闭合 97-98 点亮过载报警灯 HL2',
    drawingCode: 'GB/T 4728 · E-06',
    viewBox: [0, 0, 960, 560],
    dividerX: 454,
    columns: makeColumns(10),
    busbarY: [78, 94, 110],
    controlTopY: 128,
    neutralRailY: 434,
    symbols: b.symbols,
    anchors: Array.from(b.anchors.values()),
    wires: b.wires,
    mechanicalLinks: b.mechanicalLinks,
  }
}

function buildE07Doc(): ElectricalSchematicDocument {
  const tpl = buildStandardElectricalLabNetlist('E-07')
  const b = createBuilder()
  const qfX = 148
  const kmdX = 274
  const kmyX = 376
  addCommonSupply(b, qfX, 20, 480, 128, 558, 434)

  // Main power: KM -> FR1 -> M1(U1/V1/W1), plus KMD & KMY feeding M1(U2/V2/W2)
  addContactorMain(b, 'km', 'KM', qfX, 294, 20)
  addThermalHeater(b, 'fr1', 'FR1', qfX, 362, 20)
  addMotor(b, 'm1', 'M1 6T', qfX, 434, true, 20)

  addContactorMain(b, 'kmd', 'KM△', kmdX, 362, 18, 'left')
  addContactorMain(b, 'kmy', 'KMY', kmyX, 362, 18, 'right')

  // Control: Col 6 KM latch, Col 7 KT coil, Col 8 KMY branch, Col 9 KMD branch
  addContact(b, 'nc', 'fr1', 'FR1', 'NC', '95', '96', 558, 160, 'thermal')
  addContact(b, 'nc', 'sb1', 'SB1 停', 'NC', '1', '2', 558, 212, 'push')
  addContact(b, 'no', 'sb2', 'SB2 启', 'NO', '3', '4', 558, 274, 'push')
  addContact(b, 'no13', 'km', 'KM', 'NO', '13', '14', 628, 274, 'aux', 'right')
  addCoil(b, 'km', 'KM', 558, 386, { mainCols: '2', noCols: '7', ncCols: '—' })

  // Secondary bus fed by KM(43-44)
  addContact(b, 'no43', 'km', 'KM', 'NO', '43', '44', 706, 174, 'aux')
  addCoil(b, 'kt', 'KT', 706, 386, { mainCols: '—', noCols: '9', ncCols: '8' }, true)

  // KMY branch (KT 55-56 delayed NC -> KMD 21-22 NC -> KMY coil)
  addContact(b, 'nc55', 'kt', 'KT', 'NC', '55', '56', 790, 246, 'timer_on_nc')
  addContact(b, 'nc21', 'kmd', 'KM△', 'NC', '21', '22', 790, 314, 'aux')
  addCoil(b, 'kmy', 'KMY', 790, 386, { mainCols: '4', noCols: '—', ncCols: '9' })

  // KMD branch (KT 67-68 delayed NO -> KMY 21-22 NC -> KMD coil)
  addContact(b, 'no67', 'kt', 'KT', 'NO', '67', '68', 878, 246, 'timer_on_no')
  addContact(b, 'nc21', 'kmy', 'KMY', 'NC', '21', '22', 878, 314, 'aux')
  addCoil(b, 'kmd', 'KM△', 878, 386, { mainCols: '3', noCols: '—', ncCols: '8' })

  routeNetlistWires(
    b,
    tpl.wires,
    {
      w_qf_fu2: [
        [qfX - 20, 198],
        [446, 198],
        [446, 128],
      ],
      // KMY top star shorting bar
      w_e07_y_bar1: [
        [kmyX - 18, 326],
        [kmyX, 326],
      ],
      w_e07_y_bar2: [
        [kmyX, 326],
        [kmyX + 18, 326],
      ],
      // KM output tapped to KMD top
      w_e07_d_l1: [
        [qfX - 20, 324],
        [kmdX - 18, 324],
      ],
      w_e07_d_l2: [
        [qfX, 330],
        [kmdX, 330],
      ],
      w_e07_d_l3: [
        [qfX + 20, 336],
        [kmdX + 18, 336],
      ],
      // Bottom 6-terminal motor U2/V2/W2 buses
      w_e07_y_u2: [
        [kmyX - 18, 488],
        [qfX - 20, 488],
      ],
      w_e07_y_v2: [
        [kmyX, 496],
        [qfX, 496],
      ],
      w_e07_y_w2: [
        [kmyX + 18, 504],
        [qfX + 20, 504],
      ],
      w_e07_d_w2: [
        [kmdX - 18, 478],
        [qfX + 20, 478],
      ],
      w_e07_d_u2: [
        [kmdX, 470],
        [qfX - 20, 470],
      ],
      w_e07_d_v2: [
        [kmdX + 18, 484],
        [qfX, 484],
      ],
      // Control wires
      w_e07_c1: [[558, 128]],
      w_e07_c5: [
        [558, 240],
        [628, 240],
      ],
      w_e07_c6: [
        [628, 332],
        [558, 332],
      ],
      w_e07_c7: [[706, 128]],
      w_e07_c9: [
        [706, 206],
        [790, 206],
      ],
      w_e07_c10: [
        [790, 206],
        [878, 206],
      ],
      w_e07_cn_kt: [
        [706, 424],
        [558, 424],
      ],
      w_e07_cn_kmy: [
        [790, 424],
        [706, 424],
      ],
      w_e07_cn_kmd: [
        [878, 424],
        [790, 424],
      ],
    },
    {
      w_qf_fu2: '1',
      w_e07_c1: '2',
      w_e07_c8: '6',
      w_e07_cy1: '7',
      w_e07_cd1: '9',
    },
  )

  return {
    labId: 'E-07',
    title: 'E-07 三相异步电动机 Y-△ 降压启动原理图',
    subtitle: '六线引出拆除连片 · KM + KMY 星形降压启动，KT 延时后互锁切至 KM + KM△ 三角形全压运行',
    drawingCode: 'GB/T 4728 · E-07',
    viewBox: [0, 0, 960, 560],
    dividerX: 438,
    columns: makeColumns(10),
    busbarY: [78, 94, 110],
    controlTopY: 128,
    neutralRailY: 434,
    symbols: b.symbols,
    anchors: Array.from(b.anchors.values()),
    wires: b.wires,
    mechanicalLinks: b.mechanicalLinks,
  }
}

function buildE08Doc(): ElectricalSchematicDocument {
  const tpl = buildStandardElectricalLabNetlist('E-08')
  const b = createBuilder()
  const qfX = 148
  const dcX = 330
  addCommonSupply(b, qfX, 20, 492, 128, 574, 434)

  // Main AC run branch
  addContactorMain(b, 'km1', 'KM1 运行', qfX, 294, 20)
  addThermalHeater(b, 'fr1', 'FR1', qfX, 366, 20)
  addMotor(b, 'm1', 'M1', qfX, 444, false, 20)

  // Main DC dynamic braking branch: KM2(1-2, 3-4, 5-6), TC, VC, R1
  addContactorMain(b, 'km2', 'KM2 制动', dcX, 214, 22, 'right')
  b.symbols.push({ id: 'tc_main', componentId: 'tc', designator: 'TC', kind: 'TRANSFORMER', x: dcX - 24, y: 294 })
  addAnchor(b, 'tc', 'P1', dcX - 40, 270, 'P1', -12, -4)
  addAnchor(b, 'tc', 'P2', dcX - 8, 270, 'P2', 6, -4)
  addAnchor(b, 'tc', 'S1', dcX - 40, 318, 'S1', -12, 10)
  addAnchor(b, 'tc', 'S2', dcX - 8, 318, 'S2', 6, 10)

  b.symbols.push({ id: 'vc_main', componentId: 'vc', designator: 'VC', kind: 'BRIDGE_RECTIFIER', x: dcX - 24, y: 374 })
  addAnchor(b, 'vc', 'AC1', dcX - 40, 352, 'AC1', -16, -4)
  addAnchor(b, 'vc', 'AC2', dcX - 8, 352, 'AC2', 6, -4)
  addAnchor(b, 'vc', 'DC_POS', dcX - 40, 396, '+', -10, 10)
  addAnchor(b, 'vc', 'DC_NEG', dcX - 8, 396, '−', 6, 10)

  b.symbols.push({ id: 'r1_main', componentId: 'r1', designator: 'R', kind: 'RESISTOR', x: dcX - 40, y: 448 })
  addAnchor(b, 'r1', '1', dcX - 40, 428, '1', -10, -4)
  addAnchor(b, 'r1', '2', dcX - 40, 468, '2', -10, 10)

  // Control circuit: Run (574/646) + Brake (742/816/880)
  addContact(b, 'nc', 'fr1', 'FR1', 'NC', '95', '96', 574, 158, 'thermal')
  addContact(b, 'nc', 'sb1', 'SB1 停/制', 'NC', '1', '2', 574, 210, 'push')
  addContact(b, 'no', 'sb2', 'SB2 启', 'NO', '3', '4', 574, 272, 'push')
  addContact(b, 'no13', 'km1', 'KM1', 'NO', '13', '14', 648, 272, 'aux', 'right')
  addContact(b, 'nc21', 'km2', 'KM2', 'NC', '21', '22', 574, 330, 'aux')
  addCoil(b, 'km1', 'KM1', 574, 386, { mainCols: '2', noCols: '7', ncCols: '8' })

  // Brake control branch
  addContact(b, 'nc55', 'kt', 'KT', 'NC', '55', '56', 746, 176, 'timer_on_nc')
  addContact(b, 'no', 'sb1', 'SB1 制', 'NO', '3', '4', 746, 250, 'push')
  addContact(b, 'no13', 'km2', 'KM2', 'NO', '13', '14', 822, 250, 'aux', 'right')
  addContact(b, 'nc21', 'km1', 'KM1', 'NC', '21', '22', 746, 324, 'aux')
  addCoil(b, 'km2', 'KM2', 746, 386, { mainCols: '4', noCols: '9', ncCols: '6' })
  addCoil(b, 'kt', 'KT', 862, 386, { mainCols: '—', noCols: '—', ncCols: '8' }, true)

  b.mechanicalLinks.push({ x1: 574, y1: 210, x2: 746, y2: 250, label: '复合制动钮 SB1' })

  routeNetlistWires(
    b,
    tpl.wires,
    {
      w_qf_fu2: [
        [qfX - 20, 198],
        [454, 198],
        [454, 128],
      ],
      w_e08_tc_l1: [
        [qfX - 20, 258],
        [246, 258],
        [246, 176],
        [dcX - 22, 176],
      ],
      w_e08_tc_p1: [
        [dcX - 22, 248],
        [dcX - 40, 248],
      ],
      w_e08_tc_p2: [
        [qfX, 264],
        [dcX - 8, 264],
      ],
      w_e08_r1_km2: [
        [dcX - 40, 488],
        [258, 488],
        [258, 184],
        [dcX, 184],
      ],
      w_e08_km2_u1: [
        [dcX, 250],
        [394, 250],
        [394, 496],
        [212, 496],
        [212, 394],
        [qfX - 20, 394],
        [qfX - 20, 404],
      ],
      w_e08_vc_km2: [
        [dcX - 8, 412],
        [380, 412],
        [380, 184],
        [dcX + 22, 184],
      ],
      w_e08_km2_v1: [
        [dcX + 22, 242],
        [410, 242],
        [410, 504],
        [224, 504],
        [224, 400],
        [qfX, 400],
        [qfX, 404],
      ],
      w_e08_c1: [[574, 128]],
      w_e08_c4: [
        [574, 242],
        [648, 242],
      ],
      w_e08_c5: [
        [648, 298],
        [574, 298],
      ],
      w_e08_cb1: [[746, 128]],
      w_e08_cb3: [
        [746, 218],
        [822, 218],
      ],
      w_e08_cb4: [
        [822, 282],
        [746, 282],
      ],
      w_e08_cb7: [
        [746, 358],
        [862, 358],
      ],
      w_e08_cn2: [
        [746, 424],
        [574, 424],
      ],
      w_e08_cn3: [
        [862, 424],
        [746, 424],
      ],
    },
    {
      w_qf_fu2: '1',
      w_e08_c1: '2',
      w_e08_cb1: '2',
      w_e08_cb2: '6',
    },
  )

  return {
    labId: 'E-08',
    title: 'E-08 时间原则直流能耗制动原理图',
    subtitle: '按 SB1 断开 KM1 并吸合 KM2 经 TC + VC + R 注入直流制动，KT 延时自动切除直流',
    drawingCode: 'GB/T 4728 · E-08',
    viewBox: [0, 0, 960, 560],
    dividerX: 444,
    columns: makeColumns(10),
    busbarY: [78, 94, 110],
    controlTopY: 128,
    neutralRailY: 434,
    symbols: b.symbols,
    anchors: Array.from(b.anchors.values()),
    wires: b.wires,
    mechanicalLinks: b.mechanicalLinks,
  }
}

function buildVfdBenchDoc(): ElectricalSchematicDocument {
  const tpl = buildVfdTestBench()
  const b = createBuilder()
  const qfX = 246
  addCommonSupply(b, qfX, 26, 560, 138, 720, 434)

  b.symbols.push({ id: 'vfd1_main', componentId: 'vfd1', designator: 'UF1', kind: 'VFD', x: qfX, y: 326 })
  addAnchor(b, 'vfd1', 'R', qfX - 26, 292, 'R', -9, -5)
  addAnchor(b, 'vfd1', 'S', qfX, 292, 'S', -9, -5)
  addAnchor(b, 'vfd1', 'T', qfX + 26, 292, 'T', -9, -5)
  addAnchor(b, 'vfd1', 'U', qfX - 26, 360, 'U', -9, 11)
  addAnchor(b, 'vfd1', 'V', qfX, 360, 'V', -9, 11)
  addAnchor(b, 'vfd1', 'W', qfX + 26, 360, 'W', -9, 11)

  addMotor(b, 'm1', 'M1', qfX, 444, false, 26)

  routeNetlistWires(
    b,
    tpl.wires,
    {
      w_qf_fu2: [
        [qfX - 26, 198],
        [520, 198],
        [520, 138],
      ],
    },
    {
      w_vfd_r: 'R',
      w_vfd_s: 'S',
      w_vfd_t: 'T',
      w_vfd_u: 'U',
      w_vfd_v: 'V',
      w_vfd_w: 'W',
    },
  )

  return {
    labId: 'VFD-BENCH',
    title: 'VFD-BENCH 通用变频器主回路与调速原理图',
    subtitle: '三相 380V~ 经 QF1 / FU1 送入 UF1(R/S/T)，输出可变频变压三相电至 M1(U1/V1/W1)',
    drawingCode: 'GB/T 4728 · VFD',
    viewBox: [0, 0, 960, 560],
    dividerX: 486,
    columns: makeColumns(10),
    busbarY: [78, 94, 110],
    controlTopY: 138,
    neutralRailY: 434,
    symbols: b.symbols,
    anchors: Array.from(b.anchors.values()),
    wires: b.wires,
    mechanicalLinks: b.mechanicalLinks,
  }
}

const SCHEMATIC_CACHE = new Map<SchematicLabId, ElectricalSchematicDocument>()

export const ALL_SCHEMATIC_LAB_IDS: readonly SchematicLabId[] = [
  'E-01',
  'E-02',
  'E-03',
  'E-04',
  'E-05',
  'E-06',
  'E-07',
  'E-08',
  'VFD-BENCH',
]

export function hasAuthoredSchematic(sceneId: string): boolean {
  return (ALL_SCHEMATIC_LAB_IDS as readonly string[]).includes(sceneId)
}

function resolveColumnIndexForX(
  columns: readonly { readonly col: number; readonly x: number; readonly width: number }[],
  x: number,
): number {
  for (const c of columns) {
    if (x >= c.x && x < c.x + c.width) return c.col
  }
  let bestCol = columns[0]?.col ?? 1
  let bestDist = Infinity
  for (const c of columns) {
    const dist = Math.abs(x - (c.x + c.width / 2))
    if (dist < bestDist) {
      bestDist = dist
      bestCol = c.col
    }
  }
  return bestCol
}

function applyComputedCoilCrossReferences(
  doc: ElectricalSchematicDocument,
): ElectricalSchematicDocument {
  const symbols = doc.symbols.map((sym) => {
    if (sym.kind !== 'COIL') return sym
    const mainSet = new Set<number>()
    const noSet = new Set<number>()
    const ncSet = new Set<number>()
    for (const other of doc.symbols) {
      if (other.componentId !== sym.componentId) continue
      const col = resolveColumnIndexForX(doc.columns, other.x)
      if (other.kind === 'CONTACTOR_MAIN_3P') mainSet.add(col)
      else if (other.kind === 'CONTACT_NO') noSet.add(col)
      else if (other.kind === 'CONTACT_NC') ncSet.add(col)
    }
    const fmt = (set: Set<number>): string =>
      set.size > 0 ? Array.from(set).sort((a, b) => a - b).join(',') : '—'
    return {
      ...sym,
      crossRef: {
        mainCols: fmt(mainSet),
        noCols: fmt(noSet),
        ncCols: fmt(ncSet),
      },
    }
  })
  return {
    ...doc,
    symbols,
  }
}

export function getElectricalSchematicDocument(sceneId: string): ElectricalSchematicDocument {
  const key: SchematicLabId =
    sceneId === 'VFD-BENCH' ||
    sceneId === 'E-01' ||
    sceneId === 'E-02' ||
    sceneId === 'E-03' ||
    sceneId === 'E-04' ||
    sceneId === 'E-05' ||
    sceneId === 'E-06' ||
    sceneId === 'E-07' ||
    sceneId === 'E-08'
      ? sceneId
      : 'E-01'
  const cached = SCHEMATIC_CACHE.get(key)
  if (cached) return cached
  let doc: ElectricalSchematicDocument
  switch (key) {
    case 'E-01':
      doc = buildE01Doc()
      break
    case 'E-02':
      doc = buildE02Doc()
      break
    case 'E-03':
      doc = buildE03Doc()
      break
    case 'E-04':
      doc = buildE04Doc()
      break
    case 'E-05':
      doc = buildE05Doc()
      break
    case 'E-06':
      doc = buildE06Doc()
      break
    case 'E-07':
      doc = buildE07Doc()
      break
    case 'E-08':
      doc = buildE08Doc()
      break
    case 'VFD-BENCH':
      doc = buildVfdBenchDoc()
      break
  }
  doc = applyComputedCoilCrossReferences(doc)
  SCHEMATIC_CACHE.set(key, doc)
  return doc
}
