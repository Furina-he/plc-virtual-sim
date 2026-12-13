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

export function getWireRadiusMeters(crossSectionMm2: number): number {
  return Math.min(0.0032, Math.max(0.0015, 0.0011 + Math.sqrt(Math.max(0.25, crossSectionMm2)) * 0.0008))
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

export type CabinetBoardPreset = 'compact' | 'wide'

export const DEFAULT_CABINET_DIN35_RAILS: readonly Din35RailSpec[] = [
  { id: 'rail-upper', minX: -0.6, maxX: 0.6, y: 1.58, z: -2.04 },
  { id: 'rail-lower', minX: -0.6, maxX: 0.6, y: 1.24, z: -2.04 },
]

/**
 * Compact electrical mounting board preset for `E-01..E-08` (`ADR-011` / P10b):
 * Effective backplane `0.96 × 0.76 m`, twin `DIN35` rails spanning `0.76 m` (`±0.38 m`)
 * with `0.24 m` vertical rail pitch (`Y = 1.53 m / 1.29 m`).
 */
export const COMPACT_ELECTRICAL_DIN35_RAILS: readonly Din35RailSpec[] = [
  { id: 'rail-upper', minX: -0.38, maxX: 0.38, y: 1.53, z: -2.04 },
  { id: 'rail-lower', minX: -0.38, maxX: 0.38, y: 1.29, z: -2.04 },
]

export function getCabinetDin35Rails(preset: CabinetBoardPreset = 'wide'): readonly Din35RailSpec[] {
  return preset === 'compact' ? COMPACT_ELECTRICAL_DIN35_RAILS : DEFAULT_CABINET_DIN35_RAILS
}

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
/* Backplane PVC Wire-Duct A* Orthogonal Router & 3D Obstacle Avoidance       */
/* -------------------------------------------------------------------------- */

export interface WireDuctLayout {
  readonly horizontalDuctYs: readonly number[]
  readonly verticalRiserXs: readonly number[]
  readonly ductZ: number
}

export interface DeviceObstacleBox {
  readonly componentId: string
  readonly minX: number
  readonly maxX: number
  readonly minY: number
  readonly maxY: number
  readonly minZ: number
  readonly maxZ: number
}

export interface WireClampBounds {
  /** Minimum Z keeping wires strictly in front of the cabinet steel backplane. */
  readonly backplaneMinZ: number
  /** Minimum Y keeping wires above the ESD bench tabletop surface. */
  readonly benchSurfaceMinY: number
  /** Clearance margin around mounted device bounding boxes (meters). */
  readonly obstacleMarginM: number
}

export const DEFAULT_WIRE_CLAMP_BOUNDS: WireClampBounds = {
  backplaneMinZ: -2.052,
  benchSurfaceMinY: 0.862,
  obstacleMarginM: 0.008,
}

export interface WireRouteOptions {
  readonly obstacles?: readonly DeviceObstacleBox[]
  readonly ignoreComponentIds?: readonly string[]
  readonly bounds?: Partial<WireClampBounds>
  /**
   * Optional extra vertical pass-through X columns (typically clear inter-device DIN-rail
   * gaps from `computeInterDeviceRiserXs`) so wires ascend between adjacent devices rather
   * than backtracking to the center riser behind a mounted component.
   */
  readonly dynamicRiserXs?: readonly number[]
  /**
   * Optional parallel Y-lane offset (meters, clamped to `[-0.014, 0.014]`) inside horizontal
   * PVC wire ducts so multi-phase bundles stay visually separable instead of overlapping.
   */
  readonly ductLaneOffsetM?: number
  /**
   * Optional parallel X-lane offset (meters, dynamically clamped inside each clear gap) on
   * vertical riser climbs so ascending 3-phase wires maintain crisp side-by-side spacing.
   */
  readonly riserLaneOffsetM?: number
  /** Optional cable gland entry anchor (`ANCHOR__CABLE_GLAND`) for motor/enclosure entry. */
  readonly cableGlandPos?: Vec3
  readonly cablePitchM?: number
  readonly postOffsetM?: number
  /** Active cabinet duct layout (compact electrical bench or wide PLC cabinet). */
  readonly layout?: WireDuctLayout
}

/**
 * Extracts clean vertical pass-through X midpoints from clear gaps between mounted
 * DIN-rail devices (ignoring bench-mounted motors/instruments well in front of the backplane)
 * plus tight outer flank risers (`minDeviceX - 0.045`, `maxDeviceX + 0.045`) so adjacent
 * lower-rail control wires never detour to the far outer wall.
 */
export function computeInterDeviceRiserXs(
  obstacles: readonly DeviceObstacleBox[],
  options: {
    readonly minGapM?: number
    readonly minRailY?: number
    readonly ductZ?: number
    readonly minRiserX?: number
    readonly maxRiserX?: number
  } = {},
): number[] {
  const minGapM = options.minGapM ?? 0.014
  const minRailY = options.minRailY ?? 1.05
  const ductZ = options.ductZ ?? DEFAULT_CABINET_DUCT_LAYOUT.ductZ
  const minRiserX = options.minRiserX ?? -0.58
  const maxRiserX = options.maxRiserX ?? 0.58
  const railBoxes = obstacles.filter(
    (b) => b.minY >= minRailY && b.minZ <= ductZ + 0.08 && b.maxX > b.minX,
  )
  if (railBoxes.length === 0) return []

  // Partition into horizontal rail bands (devices whose vertical spans overlap).
  const sortedByY = [...railBoxes].sort((a, b) => (a.minY + a.maxY) * 0.5 - (b.minY + b.maxY) * 0.5)
  const bands: DeviceObstacleBox[][] = []
  for (const box of sortedByY) {
    const last = bands[bands.length - 1]
    if (!last) {
      bands.push([box])
      continue
    }
    const bandMinY = Math.min(...last.map((b) => b.minY))
    const bandMaxY = Math.max(...last.map((b) => b.maxY))
    if (box.minY <= bandMaxY && box.maxY >= bandMinY) {
      last.push(box)
    } else {
      bands.push([box])
    }
  }

  const candidates: number[] = []
  const pushUnique = (x: number): void => {
    const rounded = Math.round(x * 10_000) / 10_000
    if (rounded < minRiserX || rounded > maxRiserX) return
    if (!candidates.some((prev) => Math.abs(prev - rounded) < 0.004)) {
      candidates.push(rounded)
    }
  }

  let globalMinDeviceX = Infinity
  let globalMaxDeviceX = -Infinity
  for (const band of bands) {
    const sorted = [...band].sort((a, b) => a.minX - b.minX)
    const bandMinX = sorted[0]!.minX
    let prevMaxX = sorted[0]!.maxX
    if (bandMinX < globalMinDeviceX) globalMinDeviceX = bandMinX
    for (let i = 1; i < sorted.length; i++) {
      const curr = sorted[i]!
      const gap = curr.minX - prevMaxX
      if (gap >= minGapM) {
        pushUnique((prevMaxX + curr.minX) * 0.5)
      }
      if (curr.maxX > prevMaxX) prevMaxX = curr.maxX
    }
    if (prevMaxX > globalMaxDeviceX) globalMaxDeviceX = prevMaxX
    // Tight band-outer flank risers keep short inter-rail runs close to their device cluster
    pushUnique(bandMinX - 0.045)
    pushUnique(prevMaxX + 0.045)
  }

  if (Number.isFinite(globalMinDeviceX)) pushUnique(globalMinDeviceX - 0.045)
  if (Number.isFinite(globalMaxDeviceX)) pushUnique(globalMaxDeviceX + 0.045)

  return candidates.sort((a, b) => a - b)
}

export const DEFAULT_CABINET_DUCT_LAYOUT: WireDuctLayout = {
  horizontalDuctYs: [1.82, 1.41, 1.02],
  verticalRiserXs: [-0.62, 0.0, 0.62],
  ductZ: -2.025,
}

export const COMPACT_ELECTRICAL_DUCT_LAYOUT: WireDuctLayout = {
  horizontalDuctYs: [1.71, 1.41, 1.11],
  verticalRiserXs: [-0.41, 0.0, 0.41],
  ductZ: -2.025,
}

export function getCabinetDuctLayout(preset: CabinetBoardPreset = 'wide'): WireDuctLayout {
  return preset === 'compact' ? COMPACT_ELECTRICAL_DUCT_LAYOUT : DEFAULT_CABINET_DUCT_LAYOUT
}

interface DuctGraphNode {
  readonly id: number
  readonly pos: Vec3
  readonly neighbors: number[]
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

function resolveClampBounds(partial?: Partial<WireClampBounds>): WireClampBounds {
  return {
    backplaneMinZ: partial?.backplaneMinZ ?? DEFAULT_WIRE_CLAMP_BOUNDS.backplaneMinZ,
    benchSurfaceMinY: partial?.benchSurfaceMinY ?? DEFAULT_WIRE_CLAMP_BOUNDS.benchSurfaceMinY,
    obstacleMarginM: partial?.obstacleMarginM ?? DEFAULT_WIRE_CLAMP_BOUNDS.obstacleMarginM,
  }
}

export function pointInsideObstacleBox(
  pt: Vec3,
  box: DeviceObstacleBox,
  marginM: number,
): boolean {
  return (
    pt[0] >= box.minX - marginM &&
    pt[0] <= box.maxX + marginM &&
    pt[1] >= box.minY - marginM &&
    pt[1] <= box.maxY + marginM &&
    pt[2] >= box.minZ - marginM &&
    pt[2] <= box.maxZ + marginM
  )
}

/** Slab test checking whether 3D segment a->b intersects an inflated axis-aligned obstacle box. */
export function segmentIntersectsObstacleBox(
  a: Vec3,
  b: Vec3,
  box: DeviceObstacleBox,
  marginM: number,
): boolean {
  const minB: Vec3 = [box.minX - marginM, box.minY - marginM, box.minZ - marginM]
  const maxB: Vec3 = [box.maxX + marginM, box.maxY + marginM, box.maxZ + marginM]
  let tMin = 0
  let tMax = 1
  for (let axis = 0; axis < 3; axis++) {
    const start = a[axis]!
    const dir = b[axis]! - start
    if (Math.abs(dir) < 1e-8) {
      if (start < minB[axis]! || start > maxB[axis]!) return false
    } else {
      let t1 = (minB[axis]! - start) / dir
      let t2 = (maxB[axis]! - start) / dir
      if (t1 > t2) {
        const tmp = t1
        t1 = t2
        t2 = tmp
      }
      tMin = Math.max(tMin, t1)
      tMax = Math.min(tMax, t2)
      if (tMin > tMax) return false
    }
  }
  return true
}

function liftPointClearOfObstacles(
  pt: Vec3,
  obstacles: readonly DeviceObstacleBox[],
  bounds: WireClampBounds,
): Vec3 {
  let x = pt[0]
  let y = Math.max(pt[1], bounds.benchSurfaceMinY)
  let z = Math.max(pt[2], bounds.backplaneMinZ)

  // Iterate twice in case pushing forward overlaps a second overlapping bounding box
  for (let pass = 0; pass < 2; pass++) {
    let adjusted = false
    for (const box of obstacles) {
      if (pointInsideObstacleBox([x, y, z], box, bounds.obstacleMarginM)) {
        z = Math.max(z, box.maxZ + bounds.obstacleMarginM)
        adjusted = true
      }
    }
    if (!adjusted) break
  }

  return [x, y, z]
}

/**
 * Post-sample hard clamp applied to `CatmullRomCurve3` sampled points (or raw waypoints)
 * so spline overshoot never penetrates mounted device housings, the cabinet steel backplane,
 * or drops beneath the ESD bench surface. Endpoints remain anchored on their terminals.
 */
export function clampSampledWirePoints(
  points: readonly Vec3[],
  obstacles: readonly DeviceObstacleBox[] = [],
  options: {
    readonly ignoreComponentIds?: readonly string[]
    readonly bounds?: Partial<WireClampBounds>
  } = {},
): Vec3[] {
  if (points.length === 0) return []
  const bounds = resolveClampBounds(options.bounds)
  const ignored = new Set(options.ignoreComponentIds ?? [])
  const activeObstacles =
    ignored.size > 0 ? obstacles.filter((o) => !ignored.has(o.componentId)) : obstacles

  return points.map((pt, idx) => {
    if (idx === 0 || idx === points.length - 1) {
      return [pt[0], pt[1], pt[2]]
    }
    return liftPointClearOfObstacles(pt, activeObstacles, bounds)
  })
}

function segmentIntersectsAnyObstacle(
  a: Vec3,
  b: Vec3,
  obstacles: readonly DeviceObstacleBox[],
  marginM: number,
): boolean {
  for (const box of obstacles) {
    if (segmentIntersectsObstacleBox(a, b, box, marginM)) {
      return true
    }
  }
  return false
}

function polylineLength(points: readonly Vec3[]): number {
  let len = 0
  for (let i = 0; i < points.length - 1; i++) {
    len += dist3(points[i]!, points[i + 1]!)
  }
  return len
}

function dedupePolyline(points: readonly Vec3[], minDist = 1e-4): Vec3[] {
  const out: Vec3[] = []
  for (const pt of points) {
    const prev = out[out.length - 1]
    if (!prev || dist3(prev, pt) > minDist) {
      out.push([pt[0], pt[1], pt[2]])
    }
  }
  if (out.length === 1 && points.length >= 2) {
    const last = points[points.length - 1]!
    out.push([last[0], last[1], last[2]])
  }
  return out
}

function findDetourBridgeForSegment(
  a: Vec3,
  b: Vec3,
  obstacles: readonly DeviceObstacleBox[],
  bounds: WireClampBounds,
): Vec3[] | null {
  const margin = bounds.obstacleMarginM
  const hitBoxes = obstacles.filter((box) => segmentIntersectsObstacleBox(a, b, box, margin))
  if (hitBoxes.length === 0) return null

  const clearPad = margin + 0.0025
  let uMinX = Infinity
  let uMaxX = -Infinity
  let uMinY = Infinity
  let uMaxY = -Infinity
  let uMaxZ = -Infinity
  for (const box of hitBoxes) {
    uMinX = Math.min(uMinX, box.minX - clearPad)
    uMaxX = Math.max(uMaxX, box.maxX + clearPad)
    uMinY = Math.min(uMinY, box.minY - clearPad)
    uMaxY = Math.max(uMaxY, box.maxY + clearPad)
    uMaxZ = Math.max(uMaxZ, box.maxZ + clearPad)
  }

  const safeYA = Math.max(a[1], bounds.benchSurfaceMinY)
  const safeYB = Math.max(b[1], bounds.benchSurfaceMinY)
  const safeZA = Math.max(a[2], bounds.backplaneMinZ)
  const safeZB = Math.max(b[2], bounds.backplaneMinZ)
  const clearZ = Math.max(uMaxZ, safeZA, safeZB)
  const clearYTop = Math.max(uMaxY, safeYA, safeYB)

  const candidates: Vec3[][] = [
    // 1. Front (+Z) bridge in front of the device housing
    [
      [a[0], safeYA, clearZ],
      [b[0], safeYB, clearZ],
    ],
    // 2. Top (+Y) bridge over the housing
    [
      [a[0], clearYTop, safeZA],
      [b[0], clearYTop, safeZB],
    ],
    // 3. Left (-X) bridge around the housing
    [
      [uMinX, safeYA, safeZA],
      [uMinX, safeYB, safeZB],
    ],
    // 4. Right (+X) bridge around the housing
    [
      [uMaxX, safeYA, safeZA],
      [uMaxX, safeYB, safeZB],
    ],
    // 5. 2-axis lateral + front escapes (for endpoints tucked directly behind an obstacle shadow)
    [
      [uMinX, safeYA, safeZA],
      [uMinX, safeYA, clearZ],
      [b[0], safeYB, clearZ],
    ],
    [
      [uMaxX, safeYA, safeZA],
      [uMaxX, safeYA, clearZ],
      [b[0], safeYB, clearZ],
    ],
    [
      [a[0], safeYA, clearZ],
      [uMinX, safeYB, clearZ],
      [uMinX, safeYB, safeZB],
    ],
    [
      [a[0], safeYA, clearZ],
      [uMaxX, safeYB, clearZ],
      [uMaxX, safeYB, safeZB],
    ],
  ]

  if (uMinY >= bounds.benchSurfaceMinY) {
    candidates.push([
      [a[0], uMinY, safeZA],
      [b[0], uMinY, safeZB],
    ])
  }

  let bestStrict: { path: Vec3[]; len: number } | null = null
  let bestSurface: { path: Vec3[]; len: number } | null = null

  for (const mid of candidates) {
    const full = dedupePolyline([a, ...mid, b], 1e-4)
    let surfaceClear = true
    let marginClear = true
    for (let i = 0; i < full.length - 1; i++) {
      const p = full[i]!
      const q = full[i + 1]!
      if (segmentIntersectsAnyObstacle(p, q, obstacles, 0)) {
        surfaceClear = false
        marginClear = false
        break
      }
      if (marginClear && segmentIntersectsAnyObstacle(p, q, obstacles, margin * 0.5)) {
        marginClear = false
      }
    }
    const len = polylineLength(full)
    if (marginClear && (!bestStrict || len < bestStrict.len)) {
      bestStrict = { path: full.slice(1, -1), len }
    } else if (surfaceClear && (!bestSurface || len < bestSurface.len)) {
      bestSurface = { path: full.slice(1, -1), len }
    }
  }

  return bestStrict?.path ?? bestSurface?.path ?? candidates[0]!
}

/**
 * Ensures consecutive waypoint segments clear obstacle boxes by inserting the shortest
 * collision-free detour bridge whenever an intermediate segment intersects a device housing.
 */
function detourWaypointsAroundObstacles(
  waypoints: readonly Vec3[],
  obstacles: readonly DeviceObstacleBox[],
  bounds: WireClampBounds,
): Vec3[] {
  if (waypoints.length < 2 || obstacles.length === 0) {
    return [...waypoints]
  }
  let current = dedupePolyline(waypoints, 1e-4)
  for (let pass = 0; pass < 3; pass++) {
    let anyDetour = false
    const next: Vec3[] = [current[0]!]
    for (let i = 0; i < current.length - 1; i++) {
      const a = next[next.length - 1]!
      const rawB = current[i + 1]!
      const isLast = i + 1 === current.length - 1
      const b = isLast ? rawB : liftPointClearOfObstacles(rawB, obstacles, bounds)

      const bridge = findDetourBridgeForSegment(a, b, obstacles, bounds)
      if (bridge && bridge.length > 0) {
        anyDetour = true
        for (const pt of bridge) {
          if (dist3(next[next.length - 1]!, pt) > 1e-4) {
            next.push(pt)
          }
        }
      }
      if (dist3(next[next.length - 1]!, b) > 1e-4) {
        next.push(b)
      }
    }
    current = next
    if (!anyDetour) break
  }
  return current
}

/**
 * Produces a collision-verified 3D wire polyline from either archived `wire.waypoints`
 * or newly duct-routed waypoints: clamps interior points clear of the backplane/bench,
 * detours every intersecting segment around mounted device obstacle boxes, and applies
 * gentle corner bevels strictly where the beveled chord also clears all obstacles.
 */
export function buildObstacleClearedWirePolyline(
  rawWaypoints: readonly Vec3[],
  obstacles: readonly DeviceObstacleBox[] = [],
  options: {
    readonly ignoreComponentIds?: readonly string[]
    readonly bounds?: Partial<WireClampBounds>
    readonly bevelRadiusM?: number
  } = {},
): Vec3[] {
  if (rawWaypoints.length < 2) {
    return rawWaypoints.map((p) => [p[0], p[1], p[2]])
  }
  const bounds = resolveClampBounds(options.bounds)
  const ignored = new Set(options.ignoreComponentIds ?? [])
  const activeObstacles =
    ignored.size > 0 ? obstacles.filter((o) => !ignored.has(o.componentId)) : obstacles

  const clamped = clampSampledWirePoints(rawWaypoints, activeObstacles, { bounds })
  const detoured = detourWaypointsAroundObstacles(clamped, activeObstacles, bounds)
  if (detoured.length <= 2) {
    return detoured
  }

  const maxBevel = Math.max(0, options.bevelRadiusM ?? 0.008)
  if (maxBevel < 1e-4) {
    return detoured
  }

  const beveled: Vec3[] = [detoured[0]!]
  for (let i = 1; i < detoured.length - 1; i++) {
    const prev = detoured[i - 1]!
    const curr = detoured[i]!
    const next = detoured[i + 1]!
    const dPrev = dist3(prev, curr)
    const dNext = dist3(curr, next)
    const r = Math.min(maxBevel, dPrev * 0.25, dNext * 0.25)
    if (r >= 0.0015) {
      const tPrev = r / dPrev
      const tNext = r / dNext
      const q1: Vec3 = [
        curr[0] + (prev[0] - curr[0]) * tPrev,
        curr[1] + (prev[1] - curr[1]) * tPrev,
        curr[2] + (prev[2] - curr[2]) * tPrev,
      ]
      const q2: Vec3 = [
        curr[0] + (next[0] - curr[0]) * tNext,
        curr[1] + (next[1] - curr[1]) * tNext,
        curr[2] + (next[2] - curr[2]) * tNext,
      ]
      const withinBounds =
        q1[2] >= bounds.backplaneMinZ - 1e-6 &&
        q2[2] >= bounds.backplaneMinZ - 1e-6 &&
        q1[1] >= bounds.benchSurfaceMinY - 1e-6 &&
        q2[1] >= bounds.benchSurfaceMinY - 1e-6
      const clear =
        withinBounds &&
        !segmentIntersectsAnyObstacle(q1, q2, activeObstacles, bounds.obstacleMarginM * 0.35)
      if (clear) {
        beveled.push(q1, q2)
        continue
      }
    }
    beveled.push(curr)
  }
  beveled.push(detoured[detoured.length - 1]!)
  return dedupePolyline(beveled, 1e-4)
}

/**
 * Routes cabinet-to-ESD-bench (motor/external) wires cleanly through the lower horizontal
 * duct, out over the ESD bench tabletop, and around any mounted obstacle boxes.
 */
export function routeBenchWireThroughDucts(
  fromPos: Vec3,
  toPos: Vec3,
  laneIndex = 0,
  options: WireRouteOptions = {},
): Vec3[] {
  const bounds = resolveClampBounds(options.bounds)
  const ignored = new Set(options.ignoreComponentIds ?? [])
  const obstacles = (options.obstacles ?? []).filter((o) => !ignored.has(o.componentId))
  const layout = options.layout ?? DEFAULT_CABINET_DUCT_LAYOUT
  const lowerDuctY = Math.min(...layout.horizontalDuctYs)

  const fromIsMotor = fromPos[1] < 1.05
  const cabPt = fromIsMotor ? toPos : fromPos
  const motPt = fromIsMotor ? fromPos : toPos
  // Guaranteed >= 7.2 mm separation across up to 12+ motor bench leads without modulo collision
  const col = laneIndex % 4
  const layer = Math.floor(laneIndex / 4)
  const laneY = (col - 1.5) * 0.0074
  const ductY = lowerDuctY + laneY
  const ductZ = Math.max(bounds.backplaneMinZ + 0.008, -2.044 + layer * 0.0074)
  const benchY = Math.max(bounds.benchSurfaceMinY + 0.014, 0.878 + layer * 0.0074)
  const maxExitX = Math.max(...layout.verticalRiserXs) - 0.04
  const minExitX = Math.min(...layout.verticalRiserXs) + 0.04

  if (options.cableGlandPos) {
    // Enter motor terminal box cleanly via its M25 cable gland (`ANCHOR__CABLE_GLAND`)
    // along the rear tabletop cable channel -> horizontal into gland -> fan inside box to terminal post
    const gland = options.cableGlandPos
    const pitch = options.cablePitchM ?? 0.006
    const column = Math.floor(laneIndex / 3)
    const row = laneIndex % 3
    const rear = motPt[2] < gland[2] - 0.013
    const outward = gland[0] >= motPt[0] ? 1 : -1
    const glandOutX = gland[0] + outward * (0.106 + laneIndex * (pitch + 0.002))
    const glandEntryZ = gland[2] + (row - 1) * pitch
    const glandEntryY = gland[1] + (column - 1) * pitch
    const postOffset = options.postOffsetM ?? 0
    const landingX = motPt[0] - outward * postOffset
    const landing: Vec3 = [landingX, motPt[1], motPt[2]]
    const turnX = gland[0] - outward * (0.035 + (row === 1 ? pitch + 0.001 : 0))
    const fanDepth = motPt[2] + (rear ? -0.010 : 0.014) + (rear ? -1 : 1) * (column + Number(postOffset > 0)) * pitch
    const exitX = Math.max(minExitX + (outward < 0 ? 8 - laneIndex : laneIndex) * pitch,
      Math.min(maxExitX - (outward < 0 ? laneIndex : 8 - laneIndex) * pitch, glandOutX))
    const forwardPts: Vec3[] = [
      cabPt,
      [cabPt[0], ductY, ductZ],
      [exitX, ductY, ductZ],
      [exitX, benchY, ductZ + 0.038],
      [glandOutX, benchY, glandEntryZ],
      [glandOutX, glandEntryY, glandEntryZ],
      [gland[0], glandEntryY, glandEntryZ],
      [turnX, glandEntryY, glandEntryZ],
      [turnX, glandEntryY, fanDepth],
      [landingX, glandEntryY, fanDepth],
      [landingX, glandEntryY, motPt[2] + (rear ? -0.010 : 0.010)],
      [landingX, motPt[1], motPt[2] + (rear ? -0.005 : 0.005)],
      landing,
    ]
    const ordered = fromIsMotor ? forwardPts.reverse() : forwardPts
    return detourWaypointsAroundObstacles(ordered, obstacles, bounds)
  }

  const exitX = Math.max(minExitX, Math.min(maxExitX, motPt[0] + (col - 1.5) * 0.0074))
  const forwardPts: Vec3[] = [
    cabPt,
    [cabPt[0], Math.max(ductY, Math.min(cabPt[1], lowerDuctY + 0.09)), ductZ],
    [cabPt[0], ductY, ductZ],
    [exitX, ductY, ductZ],
    [exitX, benchY, ductZ + 0.04],
    [exitX, benchY, Math.max(ductZ + 0.05, motPt[2] - 0.03)],
    motPt,
  ]
  const ordered = fromIsMotor ? forwardPts.reverse() : forwardPts
  return detourWaypointsAroundObstacles(ordered, obstacles, bounds)
}

/**
 * Computes clean orthogonal PVC wire-duct 3D waypoints between two terminal positions
 * using A* shortest path over the cabinet horizontal ducts + vertical risers,
 * penalizing edges obstructed by mounted device bounding boxes and lifting
 * intermediate points clear of housings, backplane, and ESD bench surface.
 */
export function routeWireThroughDucts(
  fromPos: Vec3,
  toPos: Vec3,
  layout: WireDuctLayout = DEFAULT_CABINET_DUCT_LAYOUT,
  options: WireRouteOptions = {},
): Vec3[] {
  const bounds = resolveClampBounds(options.bounds)
  const allObstacles = options.obstacles ?? []
  const ignored = new Set(options.ignoreComponentIds ?? [])
  const obstacles = allObstacles.filter((o) => !ignored.has(o.componentId))

  const extraRisers = options.dynamicRiserXs ?? []
  const combinedRiserXs = [...new Set([...layout.verticalRiserXs, ...extraRisers])]
  const ys = [...layout.horizontalDuctYs].sort((a, b) => a - b)
  const xs = [...new Set([...combinedRiserXs, fromPos[0], toPos[0]])].sort((a, b) => a - b)

  const nodes: DuctGraphNode[] = []
  const gridIndex = new Map<string, number>()

  for (let yi = 0; yi < ys.length; yi++) {
    for (let xi = 0; xi < xs.length; xi++) {
      const id = nodes.length
      nodes.push({
        id,
        pos: [xs[xi]!, ys[yi]!, Math.max(layout.ductZ, bounds.backplaneMinZ)],
        neighbors: [],
      })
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

  // Connect vertical risers at cabinet vertical ducts and clear inter-device gaps
  const riserSet = new Set(combinedRiserXs)
  for (let xi = 0; xi < xs.length; xi++) {
    if (!riserSet.has(xs[xi]!)) continue
    for (let yi = 0; yi + 1 < ys.length; yi++) {
      const a = gridIndex.get(`${xi},${yi}`)!
      const b = gridIndex.get(`${xi},${yi + 1}`)!
      nodes[a]!.neighbors.push(b)
      nodes[b]!.neighbors.push(a)
    }
  }

  const outerMinWall = Math.min(...layout.verticalRiserXs, -0.46) - 0.02
  const outerMaxWall = Math.max(...layout.verticalRiserXs, 0.46) + 0.02
  const measureVerticalCorridor = (
    x: number,
    yLow: number,
    yHigh: number,
  ): { readonly leftWall: number; readonly rightWall: number; readonly hitsOwnDevice: boolean; readonly hitsOtherDevice: boolean } => {
    let leftWall = outerMinWall
    let rightWall = outerMaxWall
    let hitsOwnDevice = false
    let hitsOtherDevice = false
    for (const box of allObstacles) {
      // Ignore benchtop equipment (motors, portable meters) located well in front of the cabinet backplane
      if (box.minZ > layout.ductZ + 0.08) continue
      if (box.maxY <= yLow || box.minY >= yHigh) continue
      const isOwn = ignored.has(box.componentId)
      if (x >= box.minX - bounds.obstacleMarginM && x <= box.maxX + bounds.obstacleMarginM) {
        if (isOwn) hitsOwnDevice = true
        else hitsOtherDevice = true
      }
      if (box.maxX <= x) {
        leftWall = Math.max(leftWall, box.maxX)
      } else if (box.minX >= x) {
        rightWall = Math.min(rightWall, box.minX)
      }
    }
    return { leftWall, rightWall, hitsOwnDevice, hitsOtherDevice }
  }

  const findNearestHorizontalEntry = (p: Vec3, ownerComponentId?: string): number => {
    let bestYIdx = 0
    let bestScore = Infinity
    const xi = xs.indexOf(p[0])
    const ownBox = ownerComponentId
      ? allObstacles.find((box) => box.componentId === ownerComponentId)
      : undefined
    const ownCenterY = ownBox ? (ownBox.minY + ownBox.maxY) * 0.5 : null
    const isOwnTopTerminal = ownCenterY !== null && p[1] > ownCenterY + 0.004
    const isOwnBottomTerminal = ownCenterY !== null && p[1] < ownCenterY - 0.004

    for (let yi = 0; yi < ys.length; yi++) {
      const ductY = ys[yi]!
      const dy = Math.abs(p[1] - ductY)
      const targetPos: Vec3 = [p[0], ductY, Math.max(layout.ductZ, bounds.backplaneMinZ)]
      let blockedPenalty = 0
      // Top terminals exit upward into the duct above their device; bottom terminals exit downward
      // so wires never route straight back through their own housing when upper rail sits near midpoint.
      if (isOwnTopTerminal && ductY < p[1]) {
        blockedPenalty += 0.85
      } else if (isOwnBottomTerminal && ductY > p[1]) {
        blockedPenalty += 0.85
      }
      for (const box of obstacles) {
        if (segmentIntersectsObstacleBox(p, targetPos, box, bounds.obstacleMarginM)) {
          blockedPenalty += 0.35
        }
      }
      const score = dy + blockedPenalty
      if (score < bestScore) {
        bestScore = score
        bestYIdx = yi
      }
    }
    return gridIndex.get(`${xi},${bestYIdx}`)!
  }

  const startId = findNearestHorizontalEntry(fromPos, options.ignoreComponentIds?.[0])
  const goalId = findNearestHorizontalEntry(toPos, options.ignoreComponentIds?.[1])
  const goalPos = nodes[goalId]!.pos

  // A* search over compact duct graph with obstacle detour penalties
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

    const curPos = nodes[current]!.pos
    for (const nb of nodes[current]!.neighbors) {
      const nbPos = nodes[nb]!.pos
      let obstaclePenalty = 0
      const isVerticalEdge = Math.abs(curPos[0] - nbPos[0]) < 1e-6 && Math.abs(curPos[1] - nbPos[1]) > 1e-5
      if (isVerticalEdge && allObstacles.length > 0) {
        const yLow = Math.min(curPos[1], nbPos[1])
        const yHigh = Math.max(curPos[1], nbPos[1])
        const corridor = measureVerticalCorridor(curPos[0], yLow, yHigh)
        if (corridor.hitsOtherDevice) {
          obstaclePenalty += 1.5
        } else if (corridor.hitsOwnDevice) {
          // Strongly discourage routing a vertical climb directly behind the endpoint's own body
          // when a clear inter-device gap exists on the rail.
          obstaclePenalty += 0.85
        } else if (extraRisers.length > 0) {
          // Gentle tie-breaker favoring wider inter-device gaps on equal-length Manhattan routes.
          const gapWidth = Math.max(0, corridor.rightWall - corridor.leftWall)
          obstaclePenalty += Math.max(0, 0.08 - gapWidth) * 0.15
        }
      } else if (obstacles.length > 0) {
        for (const box of obstacles) {
          if (segmentIntersectsObstacleBox(curPos, nbPos, box, bounds.obstacleMarginM)) {
            obstaclePenalty += 1.5
            break
          }
        }
      }
      const tentativeG = gScore[current]! + dist3(curPos, nbPos) + obstaclePenalty
      if (tentativeG < gScore[nb]!) {
        cameFrom.set(nb, current)
        gScore[nb] = tentativeG
        fScore[nb] = tentativeG + dist3(nbPos, goalPos)
        open.add(nb)
      }
    }
  }

  const ductPath: Vec3[] = []
  let cur: number | undefined = goalId
  while (cur !== undefined) {
    const p = nodes[cur]!.pos
    ductPath.push([p[0], p[1], p[2]])
    if (cur === startId) break
    cur = cameFrom.get(cur)
  }
  ductPath.reverse()

  // Apply optional parallel lane offsets inside horizontal ducts (Y) and vertical risers (X)
  // while keeping every shifted vertical column strictly clear of adjacent device obstacle margins.
  const rawLaneY = options.ductLaneOffsetM ?? 0
  const laneY = Math.max(-0.014, Math.min(0.014, rawLaneY))
  const laneX = options.riserLaneOffsetM ?? 0

  if (Math.abs(laneX) > 1e-5 && ductPath.length >= 2) {
    const xShifts = new Map<number, number>()
    for (let i = 0; i < ductPath.length - 1; i++) {
      const a = ductPath[i]!
      const b = ductPath[i + 1]!
      if (Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) > 1e-5) {
        const yLow = Math.min(a[1], b[1])
        const yHigh = Math.max(a[1], b[1])
        const corridor = measureVerticalCorridor(a[0], yLow, yHigh)
        let targetX = a[0] + laneX
        if (!corridor.hitsOtherDevice && !corridor.hitsOwnDevice) {
          const minSafe = corridor.leftWall + bounds.obstacleMarginM
          const maxSafe = corridor.rightWall - bounds.obstacleMarginM
          targetX = minSafe <= maxSafe ? Math.max(minSafe, Math.min(maxSafe, targetX)) : a[0]
        } else {
          targetX = a[0]
        }
        xShifts.set(i, targetX)
        xShifts.set(i + 1, targetX)
      }
    }
    for (const [idx, shiftedX] of xShifts.entries()) {
      const pt = ductPath[idx]!
      ductPath[idx] = [shiftedX, pt[1], pt[2]]
    }
  }

  if (Math.abs(laneY) > 1e-5) {
    for (let i = 0; i < ductPath.length; i++) {
      const pt = ductPath[i]!
      ductPath[i] = [pt[0], pt[1] + laneY, pt[2]]
    }
  }

  // Collapse collinear intermediate horizontal duct points so phase offsets produce crisp 90-degree bends
  const simplifiedDuct: Vec3[] = []
  for (const pt of ductPath) {
    const n = simplifiedDuct.length
    if (n >= 2) {
      const p0 = simplifiedDuct[n - 2]!
      const p1 = simplifiedDuct[n - 1]!
      const sameHorizontal =
        Math.abs(p0[1] - p1[1]) < 1e-6 &&
        Math.abs(p1[1] - pt[1]) < 1e-6 &&
        Math.abs(p0[2] - p1[2]) < 1e-6 &&
        Math.abs(p1[2] - pt[2]) < 1e-6
      const sameVertical =
        Math.abs(p0[0] - p1[0]) < 1e-6 &&
        Math.abs(p1[0] - pt[0]) < 1e-6 &&
        Math.abs(p0[2] - p1[2]) < 1e-6 &&
        Math.abs(p1[2] - pt[2]) < 1e-6
      if (sameHorizontal || sameVertical) {
        simplifiedDuct[n - 1] = pt
        continue
      }
    }
    simplifiedDuct.push(pt)
  }

  const rawPoints: Vec3[] = [fromPos, ...simplifiedDuct, toPos]
  // Remove redundant consecutive identical points
  const deduped: Vec3[] = []
  for (const pt of rawPoints) {
    const prev = deduped[deduped.length - 1]
    if (!prev || dist3(prev, pt) > 1e-5) {
      deduped.push(pt)
    }
  }
  if (obstacles.length === 0) {
    return deduped
  }
  return detourWaypointsAroundObstacles(deduped, obstacles, bounds)
}
