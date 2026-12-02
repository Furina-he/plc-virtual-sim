import type { ConstructionMode, Vec3, WireInstance } from './index'

/**
 * Pure headless electrical installation rules, DIN35 rail snap/collision engine,
 * and cabinet PVC wire-duct A* orthogonal waypoint router (F-202, F-203, F-301).
 */

export const MAX_WIRES_PER_TERMINAL = 2
export const DIN35_SNAP_STEP_M = 0.005 // 5mm modular pitch

export type WorkbenchElectricalTool =
  | 'select'
  | 'wire'
  | 'stripper'
  | 'crimper'
  | 'screwdriver'
  | 'cutter'
  | 'probe'

export type WireCrossSectionMm2 = 0.5 | 0.75 | 1.0 | 1.5 | 2.5 | 4.0

/**
 * Rated continuous ampacity (A) for copper PVC control/power cabinet wiring per GB/T guidance.
 */
export const WIRE_AMPACITY_TABLE_A: Readonly<Record<WireCrossSectionMm2, number>> = {
  0.5: 4,
  0.75: 6,
  1.0: 10,
  1.5: 16,
  2.5: 25,
  4.0: 32,
}

export function getWireAmpacityAmps(crossSectionMm2: number): number {
  if (crossSectionMm2 <= 0.5) return WIRE_AMPACITY_TABLE_A[0.5]
  if (crossSectionMm2 <= 0.75) return WIRE_AMPACITY_TABLE_A[0.75]
  if (crossSectionMm2 <= 1.0) return WIRE_AMPACITY_TABLE_A[1.0]
  if (crossSectionMm2 <= 1.5) return WIRE_AMPACITY_TABLE_A[1.5]
  if (crossSectionMm2 <= 2.5) return WIRE_AMPACITY_TABLE_A[2.5]
  return WIRE_AMPACITY_TABLE_A[4.0]
}

export function isWireOvercurrent(crossSectionMm2: number, currentRmsAmps: number): boolean {
  return currentRmsAmps > getWireAmpacityAmps(crossSectionMm2)
}

export function terminalKey(componentId: string, terminalId: string): string {
  return `${componentId}:${terminalId}`
}

export function countTerminalConnections(
  wires: readonly WireInstance[],
  componentId: string,
  terminalId: string,
): number {
  let count = 0
  for (const w of wires) {
    if (w.fromComponentId === componentId && w.fromTerminalId === terminalId) count += 1
    if (w.toComponentId === componentId && w.toTerminalId === terminalId) count += 1
  }
  return count
}

export type ElectricalRuleViolationCode =
  | 'live_wiring_forbidden'
  | 'terminal_wire_limit_exceeded'
  | 'self_terminal_loop'
  | 'duplicate_wire_endpoints'
  | 'component_has_active_wires'
  | 'component_not_found'
  | 'cutter_tool_required'
  | 'screwdriver_tool_required'
  | 'din_rail_collision'
  | 'din_rail_out_of_bounds'

export type ElectricalRuleResult<T = void> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false
      readonly code: ElectricalRuleViolationCode
      readonly message: string
    }

export interface AddWireRequest {
  readonly wire: WireInstance
  readonly existingWires: readonly WireInstance[]
  readonly circuitEnergized: boolean
  readonly constructionMode: ConstructionMode
}

/**
 * Enforces F-301 & F-203 wire installation constraints:
 * - Blocks wiring when main breaker QF is closed (`live_wiring_forbidden`).
 * - Blocks connecting a terminal to itself or duplicating an existing endpoint pair.
 * - Enforces max 2 wires per physical screw terminal (`terminal_wire_limit_exceeded`).
 * - In `strict` construction mode, newly terminated wires start with `screwTightened = false`;
 *   in `fast` mode, wires are automatically stripped, crimped, and tightened (`true`).
 */
export function isWireEndpointTightened(wire: WireInstance, end: 'from' | 'to'): boolean {
  const flag = end === 'from' ? wire.fromScrewTightened : wire.toScrewTightened
  return flag ?? wire.screwTightened
}

export function isWireFullyTightened(wire: WireInstance): boolean {
  return isWireEndpointTightened(wire, 'from') && isWireEndpointTightened(wire, 'to')
}

export function validateAndPrepareWireAddition(
  req: AddWireRequest,
): ElectricalRuleResult<WireInstance> {
  if (req.circuitEnergized) {
    return {
      ok: false,
      code: 'live_wiring_forbidden',
      message: '主断路器 QF 处于合闸带电状态，严禁带电接线，请先拉闸断电。',
    }
  }

  const { wire, existingWires } = req
  const fromK = terminalKey(wire.fromComponentId, wire.fromTerminalId)
  const toK = terminalKey(wire.toComponentId, wire.toTerminalId)
  if (fromK === toK) {
    return {
      ok: false,
      code: 'self_terminal_loop',
      message: `禁止将同一端子 ${fromK} 首尾短接。`,
    }
  }

  for (const w of existingWires) {
    const a = terminalKey(w.fromComponentId, w.fromTerminalId)
    const b = terminalKey(w.toComponentId, w.toTerminalId)
    if ((a === fromK && b === toK) || (a === toK && b === fromK)) {
      return {
        ok: false,
        code: 'duplicate_wire_endpoints',
        message: `端子 ${fromK} 与 ${toK} 之间已存在导线连接。`,
      }
    }
  }

  const fromCount = countTerminalConnections(
    existingWires,
    wire.fromComponentId,
    wire.fromTerminalId,
  )
  if (fromCount >= MAX_WIRES_PER_TERMINAL) {
    return {
      ok: false,
      code: 'terminal_wire_limit_exceeded',
      message: `端子 ${fromK} 已压接 ${fromCount} 根导线，单个端子最多允许压接 ${MAX_WIRES_PER_TERMINAL} 根导线。`,
    }
  }

  const toCount = countTerminalConnections(existingWires, wire.toComponentId, wire.toTerminalId)
  if (toCount >= MAX_WIRES_PER_TERMINAL) {
    return {
      ok: false,
      code: 'terminal_wire_limit_exceeded',
      message: `端子 ${toK} 已压接 ${toCount} 根导线，单个端子最多允许压接 ${MAX_WIRES_PER_TERMINAL} 根导线。`,
    }
  }

  const autoTightened = req.constructionMode === 'fast'
  const prepared: WireInstance = {
    ...wire,
    screwTightened: autoTightened,
    fromScrewTightened: autoTightened,
    toScrewTightened: autoTightened,
  }
  return { ok: true, value: prepared }
}

export function validateWireRemoval(params: {
  readonly wireId: string
  readonly existingWires: readonly WireInstance[]
  readonly circuitEnergized: boolean
  readonly constructionMode: ConstructionMode
  readonly activeTool: WorkbenchElectricalTool
}): ElectricalRuleResult<WireInstance[]> {
  if (params.circuitEnergized) {
    return {
      ok: false,
      code: 'live_wiring_forbidden',
      message: '主断路器 QF 合闸带电期间禁止剪断或拆除导线，请先断电。',
    }
  }
  if (params.constructionMode === 'strict' && params.activeTool !== 'cutter') {
    return {
      ok: false,
      code: 'cutter_tool_required',
      message: '规范施工档下拆除导线须选用「斜口剪线钳」点击目标导线。',
    }
  }
  return {
    ok: true,
    value: params.existingWires.filter((w) => w.id !== params.wireId),
  }
}

export function tightenWiresAtTerminal(params: {
  readonly componentId: string
  readonly terminalId: string
  readonly existingWires: readonly WireInstance[]
  readonly activeTool: WorkbenchElectricalTool
  readonly circuitEnergized?: boolean
}): ElectricalRuleResult<{ readonly wires: WireInstance[]; readonly tightenedCount: number }> {
  if (params.circuitEnergized) {
    return {
      ok: false,
      code: 'live_wiring_forbidden',
      message: '主断路器 QF 合闸带电期间严禁带电紧固端子螺钉，请先拉闸断电。',
    }
  }
  if (params.activeTool !== 'screwdriver') {
    return {
      ok: false,
      code: 'screwdriver_tool_required',
      message: '紧固端子螺钉须选用「绝缘螺丝刀」点击目标端子。',
    }
  }
  let tightenedCount = 0
  const nextWires = params.existingWires.map((w) => {
    const matchesFrom = w.fromComponentId === params.componentId && w.fromTerminalId === params.terminalId
    const matchesTo = w.toComponentId === params.componentId && w.toTerminalId === params.terminalId
    if (!matchesFrom && !matchesTo) {
      return w
    }
    const prevFrom = isWireEndpointTightened(w, 'from')
    const prevTo = isWireEndpointTightened(w, 'to')
    const nextFrom = matchesFrom ? true : prevFrom
    const nextTo = matchesTo ? true : prevTo
    const nextBoth = nextFrom && nextTo
    if (nextFrom !== prevFrom || nextTo !== prevTo || nextBoth !== w.screwTightened) {
      if (nextFrom !== prevFrom) tightenedCount += 1
      if (nextTo !== prevTo) tightenedCount += 1
      return {
        ...w,
        fromScrewTightened: nextFrom,
        toScrewTightened: nextTo,
        screwTightened: nextBoth,
      }
    }
    return w
  })
  return { ok: true, value: { wires: nextWires, tightenedCount } }
}

export function validateMotorBridgeChange(params: {
  readonly circuitEnergized: boolean
}): ElectricalRuleResult {
  if (params.circuitEnergized) {
    return {
      ok: false,
      code: 'live_wiring_forbidden',
      message: '主断路器 QF 合闸带电期间禁止拆改电机连片，请先断电。',
    }
  }
  return { ok: true, value: undefined }
}

export function validateComponentRemoval<T extends { readonly id: string }>(params: {
  readonly componentId: string
  readonly existingComponents: readonly T[]
  readonly existingWires: readonly WireInstance[]
  readonly circuitEnergized: boolean
}): ElectricalRuleResult<T[]> {
  if (params.circuitEnergized) {
    return {
      ok: false,
      code: 'live_wiring_forbidden',
      message: '主断路器 QF 合闸带电期间禁止拆卸元器件，请先断电。',
    }
  }
  if (!params.existingComponents.some((c) => c.id === params.componentId)) {
    return { ok: false, code: 'component_not_found', message: '未找到待拆卸的元器件。' }
  }
  const hasWire = params.existingWires.some(
    (w) => w.fromComponentId === params.componentId || w.toComponentId === params.componentId,
  )
  if (hasWire) {
    return {
      ok: false,
      code: 'component_has_active_wires',
      message: '请先使用剪线钳拆除关联导线后再卸下元器件。',
    }
  }
  return {
    ok: true,
    value: params.existingComponents.filter((c) => c.id !== params.componentId),
  }
}

/* -------------------------------------------------------------------------- */
/* DIN35 5mm Snap & Non-Overlapping Rail Placement (F-202)                    */
/* -------------------------------------------------------------------------- */

export interface Din35RailSpec {
  readonly id: string
  readonly minX: number
  readonly maxX: number
  readonly y: number
  readonly z: number
}

export interface Din35MountedSpan {
  readonly componentId: string
  readonly railId: string
  readonly centerX: number
  readonly widthM: number
}

export const DEFAULT_CABINET_DIN35_RAILS: readonly Din35RailSpec[] = [
  { id: 'rail-upper', minX: -0.6, maxX: 0.6, y: 1.58, z: -2.04 },
  { id: 'rail-lower', minX: -0.6, maxX: 0.6, y: 1.24, z: -2.04 },
]

export function snapXToDin35Grid(x: number, stepM: number = DIN35_SNAP_STEP_M): number {
  return Math.round(x / stepM) * stepM
}

export function tryPlaceOnDin35Rail(params: {
  readonly candidateX: number
  readonly widthM: number
  readonly rail: Din35RailSpec
  readonly existingSpans: readonly Din35MountedSpan[]
  readonly ignoreComponentId?: string
  readonly clearanceM?: number
}): ElectricalRuleResult<{ readonly snappedPosition: Vec3; readonly centerX: number }> {
  const snappedX = snapXToDin35Grid(params.candidateX)
  const halfW = params.widthM / 2
  const clearance = params.clearanceM ?? 0.001

  if (snappedX - halfW < params.rail.minX - 1e-6 || snappedX + halfW > params.rail.maxX + 1e-6) {
    return {
      ok: false,
      code: 'din_rail_out_of_bounds',
      message: `元器件超出导轨 ${params.rail.id} 有效安装区间。`,
    }
  }

  for (const span of params.existingSpans) {
    if (span.railId !== params.rail.id) continue
    if (params.ignoreComponentId && span.componentId === params.ignoreComponentId) continue
    const minDist = halfW + span.widthM / 2 - clearance
    if (Math.abs(snappedX - span.centerX) < minDist) {
      return {
        ok: false,
        code: 'din_rail_collision',
        message: `与已安装元器件 ${span.componentId} 包围盒重叠，禁止落位。`,
      }
    }
  }

  return {
    ok: true,
    value: {
      centerX: snappedX,
      snappedPosition: [snappedX, params.rail.y, params.rail.z],
    },
  }
}

/* -------------------------------------------------------------------------- */
/* Backplane PVC Wire-Duct A* Orthogonal Router (F-301)                       */
/* -------------------------------------------------------------------------- */

export interface WireDuctLayout {
  readonly horizontalDuctYs: readonly number[]
  readonly verticalRiserXs: readonly number[]
  readonly ductZ: number
}

export const DEFAULT_CABINET_DUCT_LAYOUT: WireDuctLayout = {
  horizontalDuctYs: [1.82, 1.41, 1.02],
  verticalRiserXs: [-0.62, 0.0, 0.62],
  ductZ: -2.025,
}

interface DuctGraphNode {
  readonly id: number
  readonly pos: Vec3
  readonly neighbors: number[]
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

/**
 * Computes clean orthogonal PVC wire-duct 3D waypoints between two terminal positions
 * using A* shortest path over the cabinet horizontal ducts + vertical risers.
 */
export function routeWireThroughDucts(
  fromPos: Vec3,
  toPos: Vec3,
  layout: WireDuctLayout = DEFAULT_CABINET_DUCT_LAYOUT,
): Vec3[] {
  const ys = [...layout.horizontalDuctYs].sort((a, b) => a - b)
  const xs = [...new Set([...layout.verticalRiserXs, fromPos[0], toPos[0]])].sort((a, b) => a - b)

  const nodes: DuctGraphNode[] = []
  const gridIndex = new Map<string, number>()

  for (let yi = 0; yi < ys.length; yi++) {
    for (let xi = 0; xi < xs.length; xi++) {
      const id = nodes.length
      nodes.push({ id, pos: [xs[xi]!, ys[yi]!, layout.ductZ], neighbors: [] })
      gridIndex.set(`${xi},${yi}`, id)
    }
  }

  // Connect adjacent nodes along horizontal ducts
  for (let yi = 0; yi < ys.length; yi++) {
    for (let xi = 0; xi + 1 < xs.length; xi++) {
      const a = gridIndex.get(`${xi},${yi}`)!
      const b = gridIndex.get(`${xi + 1},${yi}`)!
      nodes[a]!.neighbors.push(b)
      nodes[b]!.neighbors.push(a)
    }
  }

  // Connect vertical risers only at actual vertical duct X columns
  const riserSet = new Set(layout.verticalRiserXs)
  for (let xi = 0; xi < xs.length; xi++) {
    if (!riserSet.has(xs[xi]!)) continue
    for (let yi = 0; yi + 1 < ys.length; yi++) {
      const a = gridIndex.get(`${xi},${yi}`)!
      const b = gridIndex.get(`${xi},${yi + 1}`)!
      nodes[a]!.neighbors.push(b)
      nodes[b]!.neighbors.push(a)
    }
  }

  const findNearestHorizontalEntry = (p: Vec3): number => {
    let bestYIdx = 0
    let bestDy = Infinity
    for (let yi = 0; yi < ys.length; yi++) {
      const dy = Math.abs(p[1] - ys[yi]!)
      if (dy < bestDy) {
        bestDy = dy
        bestYIdx = yi
      }
    }
    const xi = xs.indexOf(p[0])
    return gridIndex.get(`${xi},${bestYIdx}`)!
  }

  const startId = findNearestHorizontalEntry(fromPos)
  const goalId = findNearestHorizontalEntry(toPos)
  const goalPos = nodes[goalId]!.pos

  // A* search over compact duct graph
  const open = new Set<number>([startId])
  const cameFrom = new Map<number, number>()
  const gScore = new Float64Array(nodes.length).fill(Infinity)
  const fScore = new Float64Array(nodes.length).fill(Infinity)
  gScore[startId] = 0
  fScore[startId] = dist3(nodes[startId]!.pos, goalPos)

  while (open.size > 0) {
    let current = -1
    let bestF = Infinity
    for (const id of open) {
      if (fScore[id]! < bestF) {
        bestF = fScore[id]!
        current = id
      }
    }
    if (current === goalId) break
    open.delete(current)

    for (const nb of nodes[current]!.neighbors) {
      const tentativeG = gScore[current]! + dist3(nodes[current]!.pos, nodes[nb]!.pos)
      if (tentativeG < gScore[nb]!) {
        cameFrom.set(nb, current)
        gScore[nb] = tentativeG
        fScore[nb] = tentativeG + dist3(nodes[nb]!.pos, goalPos)
        open.add(nb)
      }
    }
  }

  const ductPath: Vec3[] = []
  let cur: number | undefined = goalId
  while (cur !== undefined) {
    ductPath.push(nodes[cur]!.pos)
    if (cur === startId) break
    cur = cameFrom.get(cur)
  }
  ductPath.reverse()

  const rawPoints: Vec3[] = [fromPos, ...ductPath, toPos]
  // Remove redundant consecutive identical points
  const deduped: Vec3[] = []
  for (const pt of rawPoints) {
    const prev = deduped[deduped.length - 1]
    if (!prev || dist3(prev, pt) > 1e-5) {
      deduped.push(pt)
    }
  }
  return deduped
}
