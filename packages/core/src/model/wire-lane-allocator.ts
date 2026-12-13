import type { Vec3, WireColor, WireInstance } from './index'
import {
  computeInterDeviceRiserXs,
  DEFAULT_CABINET_DUCT_LAYOUT,
  DEFAULT_WIRE_CLAMP_BOUNDS,
  getWireRadiusMeters,
  routeBenchWireThroughDucts,
  routeWireThroughDucts,
  terminalKey,
  type DeviceObstacleBox,
  type WireClampBounds,
  type WireDuctLayout,
} from './electrical-rules'

/**
 * Dynamic interval-graph wire lane allocator, dual-row terminal exit clearance,
 * recessed PVC duct cavity layering, and orthogonal Z-hop crossing resolver (P10a / ADR-011).
 *
 * Guarantees zero exact overlaps (`d = 0.00 mm`) and enforces center-to-center spacing
 * `>= r1 + r2 + 1.5 mm` for every pair of wires sharing a horizontal duct or vertical corridor.
 */

export const MIN_WIRE_CLEARANCE_GAP_M = 0.0015 // 1.5 mm minimum air gap between adjacent wire jackets
export const ORTHOGONAL_ZHOP_M = 0.0035 // +3.5 mm crossing micro-arch
export const DUAL_ROW_SIDE_OFFSET_M = 0.0042 // ±4.2 mm lateral clearance for inner-row terminals

/** Recessed Z layers inside the slotted PVC wire-duct cavity (`-2.053..-2.020 m`). */
export const DUCT_CAVITY_Z_LAYERS: readonly number[] = [
  -2.047,
  -2.040,
  -2.033,
  -2.026,
  -2.019,
  -2.012,
]

export interface DualRowExitInfo {
  readonly key: string
  readonly isInnerRow: boolean
  readonly sideOffsetX: number
  readonly clearY: number
  readonly liftZ: number
}

export interface AllocatedWireRoute {
  readonly wire: WireInstance
  readonly radiusM: number
  readonly waypoints: readonly Vec3[]
}

export interface WireClearanceAuditReport {
  readonly checkedSegmentPairs: number
  readonly exactOverlapPairs: number
  readonly clearanceViolationPairs: number
  readonly minCenterGapMm: number
  readonly violations: readonly {
    readonly wireA: string
    readonly wireB: string
    readonly axis: 'horizontal' | 'vertical'
    readonly centerDistMm: number
    readonly requiredDistMm: number
  }[]
}

interface HorizontalSegmentRef {
  readonly wireIdx: number
  readonly segIdx: number
  readonly ductYIdx: number
  readonly ductY: number
  readonly xMin: number
  readonly xMax: number
  readonly radiusM: number
  readonly color: WireColor
  readonly isPower: boolean
}

interface VerticalSegmentRef {
  readonly wireIdx: number
  readonly segIdx: number
  readonly riserBucket: number
  readonly baseX: number
  readonly yMin: number
  readonly yMax: number
  readonly radiusM: number
  readonly color: WireColor
  readonly isPower: boolean
  readonly minSafeX: number
  readonly maxSafeX: number
}

interface OccupiedLane {
  readonly start: number
  readonly end: number
  readonly lateralOffset: number
  readonly zPos: number
  readonly radiusM: number
}

function isPowerWire(wire: WireInstance): boolean {
  return (
    wire.color === 'L1_YELLOW' ||
    wire.color === 'L2_GREEN' ||
    wire.color === 'L3_RED' ||
    wire.crossSectionMm2 >= 2.0
  )
}

function phasePriority(color: WireColor): number {
  if (color === 'L1_YELLOW') return 0
  if (color === 'L2_GREEN') return 1
  if (color === 'L3_RED') return 2
  if (color === 'N_LIGHT_BLUE') return 3
  if (color === 'PE_YELLOW_GREEN') return 4
  return 5
}

/**
 * Identifies inner-row terminals on dual-row devices (such as AC contactors `KM1/KM2`
 * where `21/31/43/A1` sit directly behind/below outer-row `1/3/5/13` at the same X)
 * so inner leads step forward in Z and deflect ±4.2 mm laterally without occluding
 * outer-row screws and terminal markings.
 */
export function detectDualRowInnerTerminals(
  terminalPositions: ReadonlyMap<string, Vec3>,
): Map<string, DualRowExitInfo> {
  const byComp = new Map<string, Array<{ key: string; pos: Vec3 }>>()
  for (const [key, pos] of terminalPositions.entries()) {
    const sep = key.indexOf(':')
    if (sep <= 0) continue
    const compId = key.slice(0, sep)
    let list = byComp.get(compId)
    if (!list) {
      list = []
      byComp.set(compId, list)
    }
    list.push({ key, pos })
  }

  const result = new Map<string, DualRowExitInfo>()
  for (const terms of byComp.values()) {
    if (terms.length < 4) continue
    let sumX = 0
    let sumY = 0
    for (const t of terms) {
      sumX += t.pos[0]
      sumY += t.pos[1]
    }
    const centerX = sumX / terms.length
    const centerY = sumY / terms.length

    for (const t1 of terms) {
      const topSide = t1.pos[1] > centerY + 0.002
      const bottomSide = t1.pos[1] < centerY - 0.002
      if (!topSide && !bottomSide) continue

      let outerBlocking: Vec3 | null = null
      for (const t2 of terms) {
        if (t2.key === t1.key) continue
        if (Math.abs(t2.pos[0] - t1.pos[0]) > 0.0045) continue
        if (topSide && t2.pos[1] > t1.pos[1] + 0.0025) {
          if (!outerBlocking || t2.pos[1] > outerBlocking[1]) outerBlocking = t2.pos
        } else if (bottomSide && t2.pos[1] < t1.pos[1] - 0.0025) {
          if (!outerBlocking || t2.pos[1] < outerBlocking[1]) outerBlocking = t2.pos
        }
      }

      if (outerBlocking) {
        const sideDir = t1.pos[0] < centerX - 0.002 ? -1 : 1
        const sideOffsetX = sideDir * DUAL_ROW_SIDE_OFFSET_M
        const clearY = topSide ? outerBlocking[1] + 0.009 : outerBlocking[1] - 0.009
        const liftZ = Math.max(t1.pos[2], outerBlocking[2]) + 0.0085
        result.set(t1.key, {
          key: t1.key,
          isInnerRow: true,
          sideOffsetX,
          clearY,
          liftZ,
        })
      }
    }
  }
  return result
}

function measureClearCorridorX(
  x: number,
  yLow: number,
  yHigh: number,
  obstacles: readonly DeviceObstacleBox[],
  ductZ: number,
  minBoundX: number,
  maxBoundX: number,
): { readonly minSafeX: number; readonly maxSafeX: number } {
  let leftWall = minBoundX
  let rightWall = maxBoundX
  for (const box of obstacles) {
    if (box.minZ > ductZ + 0.08) continue
    if (box.maxY <= yLow || box.minY >= yHigh) continue
    if (box.maxX <= x) {
      leftWall = Math.max(leftWall, box.maxX)
    } else if (box.minX >= x) {
      rightWall = Math.min(rightWall, box.minX)
    }
  }
  const pad = 0.006
  const minSafeX = leftWall + pad
  const maxSafeX = rightWall - pad
  if (minSafeX >= maxSafeX) {
    return { minSafeX: x - 0.008, maxSafeX: x + 0.008 }
  }
  return { minSafeX, maxSafeX }
}

function chooseIntervalGraphSlot(
  occupied: readonly OccupiedLane[],
  start: number,
  end: number,
  radiusM: number,
  candidates: readonly { readonly lateralOffset: number; readonly zPos: number }[],
): { readonly lateralOffset: number; readonly zPos: number } {
  // Pad intervals by 18 mm (> 14.4 mm max orthogonal lane half-width) so corner snapping
  // to shifted adjacent riser/duct lanes in Step 4 can never stretch two same-slot runs into overlap.
  const overlapPad = 0.018
  const safetyPad = 0.00035 // Extra 0.35 mm margin above 1.5 mm hard gate

  for (const cand of candidates) {
    let clash = false
    for (const occ of occupied) {
      if (Math.max(start, occ.start) > Math.min(end, occ.end) + overlapPad) continue
      const reqDist = radiusM + occ.radiusM + MIN_WIRE_CLEARANCE_GAP_M + safetyPad
      const dist = Math.hypot(cand.lateralOffset - occ.lateralOffset, cand.zPos - occ.zPos)
      if (dist < reqDist) {
        clash = true
        break
      }
    }
    if (!clash) return cand
  }

  // Fallback: stack cleanly in front of all occupied lanes with guaranteed clearance
  let maxZ = DUCT_CAVITY_Z_LAYERS[DUCT_CAVITY_Z_LAYERS.length - 1]!
  for (const occ of occupied) {
    if (Math.max(start, occ.start) <= Math.min(end, occ.end) + overlapPad) {
      maxZ = Math.max(maxZ, occ.zPos + occ.radiusM + radiusM + MIN_WIRE_CLEARANCE_GAP_M + 0.001)
    }
  }
  return { lateralOffset: candidates[0]?.lateralOffset ?? 0, zPos: maxZ }
}

function buildHorizontalCandidates(
  wireColor: WireColor,
  isPower: boolean,
): Array<{ readonly lateralOffset: number; readonly zPos: number }> {
  // 5 lateral slots spaced 7.2 mm apart inside the 36 mm PVC duct cavity
  const ySlots = [-0.0144, -0.0072, 0.0, 0.0072, 0.0144]
  let preferredYOrder: number[]
  let preferredZLayers: number[]

  if (isPower) {
    // Keep L1 / L2 / L3 grouped consecutively on the deep power layer first
    if (wireColor === 'L1_YELLOW') preferredYOrder = [0, 1, 2, 3, 4]
    else if (wireColor === 'L2_GREEN') preferredYOrder = [1, 2, 0, 3, 4]
    else if (wireColor === 'L3_RED') preferredYOrder = [2, 1, 3, 0, 4]
    else preferredYOrder = [0, 1, 2, 3, 4]
    preferredZLayers = [0, 1, 2, 3, 4, 5]
  } else {
    // Control circuits stratify on distinct front/mid Z layers and upper/lower control lanes
    preferredYOrder = [3, 4, 2, 1, 0]
    preferredZLayers = [1, 2, 0, 3, 4, 5]
  }

  const out: Array<{ readonly lateralOffset: number; readonly zPos: number }> = []
  for (const zIdx of preferredZLayers) {
    const zPos = DUCT_CAVITY_Z_LAYERS[zIdx]!
    for (const yIdx of preferredYOrder) {
      out.push({ lateralOffset: ySlots[yIdx]!, zPos })
    }
  }
  return out
}

function buildVerticalCandidates(
  baseX: number,
  minSafeX: number,
  maxSafeX: number,
  wireColor: WireColor,
  isPower: boolean,
): Array<{ readonly lateralOffset: number; readonly zPos: number }> {
  const halfSpan = Math.min(0.016, Math.max(0.004, Math.min(baseX - minSafeX, maxSafeX - baseX)))
  const rawOffsets = [-0.0144, -0.0072, 0.0, 0.0072, 0.0144].filter(
    (off) => Math.abs(off) <= halfSpan + 1e-4,
  )
  const xSlots = rawOffsets.length > 0 ? rawOffsets : [0]

  const zOrder = isPower ? [0, 1, 2, 3, 4, 5] : [1, 2, 0, 3, 4, 5]
  const orderedX =
    wireColor === 'L1_YELLOW'
      ? xSlots
      : wireColor === 'L3_RED'
        ? [...xSlots].reverse()
        : [
            ...xSlots.filter((o) => Math.abs(o) < 1e-4),
            ...xSlots.filter((o) => o < -1e-4).reverse(),
            ...xSlots.filter((o) => o > 1e-4),
          ]

  const out: Array<{ readonly lateralOffset: number; readonly zPos: number }> = []
  for (const zIdx of zOrder) {
    const zPos = DUCT_CAVITY_Z_LAYERS[zIdx]!
    for (const xOff of orderedX) {
      out.push({ lateralOffset: xOff, zPos })
    }
  }
  return out
}

function dedupeClosePoints(pts: readonly Vec3[], eps = 1e-4): Vec3[] {
  const out: Vec3[] = []
  for (const p of pts) {
    const prev = out[out.length - 1]
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]) > eps) {
      out.push([p[0], p[1], p[2]])
    }
  }
  return out
}

function findNearestDuctYIndex(y: number, ductYs: readonly number[]): number {
  let bestIdx = -1
  let bestDist = 0.025
  for (let i = 0; i < ductYs.length; i++) {
    const d = Math.abs(y - ductYs[i]!)
    if (d < bestDist) {
      bestDist = d
      bestIdx = i
    }
  }
  return bestIdx
}

/**
 * Computes collision-free, dynamically laned 3D wire routes for all cabinet & bench wires:
 * 1. Dual-row inner terminals step forward and deflect ±4.2 mm to keep outer screws unobstructed.
 * 2. Initial orthogonal A* duct routes use Z-filtered corridors and outer device-cluster flank risers.
 * 3. Shared horizontal duct runs & vertical corridor runs undergo interval-graph coloring so every
 *    overlapping wire pair achieves center distance `>= r1 + r2 + 1.5 mm` inside the recessed PVC cavity.
 * 4. Orthogonal crossings in the same Z plane receive a `+3.5 mm` micro-arch (Z-hop).
 */
export function allocateCabinetWireRoutes(params: {
  readonly wires: readonly WireInstance[]
  readonly terminalPositions: ReadonlyMap<string, Vec3>
  readonly obstacles: readonly DeviceObstacleBox[]
  readonly layout?: WireDuctLayout
  readonly bounds?: Partial<WireClampBounds>
  readonly cableGlands?: ReadonlyMap<string, Vec3>
}): AllocatedWireRoute[] {
  const layout = params.layout ?? DEFAULT_CABINET_DUCT_LAYOUT
  const bounds: WireClampBounds = {
    backplaneMinZ: params.bounds?.backplaneMinZ ?? DEFAULT_WIRE_CLAMP_BOUNDS.backplaneMinZ,
    benchSurfaceMinY: params.bounds?.benchSurfaceMinY ?? DEFAULT_WIRE_CLAMP_BOUNDS.benchSurfaceMinY,
    obstacleMarginM: params.bounds?.obstacleMarginM ?? DEFAULT_WIRE_CLAMP_BOUNDS.obstacleMarginM,
  }
  const minRiserBound = Math.min(...layout.verticalRiserXs)
  const maxRiserBound = Math.max(...layout.verticalRiserXs)
  const dynamicRiserXs = computeInterDeviceRiserXs(params.obstacles, {
    ductZ: layout.ductZ,
    minRiserX: minRiserBound + 0.02,
    maxRiserX: maxRiserBound - 0.02,
  })
  const dualRowExits = detectDualRowInnerTerminals(params.terminalPositions)
  const motorLanes = new Map<string, { gland: Vec3; lane: number; pitch: number; postOffset: number }>()
  for (const [motorId, gland] of params.cableGlands ?? []) {
    const leads = params.wires.flatMap((wire) => {
      const terminal = wire.fromComponentId === motorId ? wire.fromTerminalId
        : wire.toComponentId === motorId ? wire.toTerminalId : null
      const post = terminal && params.terminalPositions.get(terminalKey(motorId, terminal))
      return post ? [{ wire, post }] : []
    })
    if (!leads.length) continue
    const pitch = Math.max(...leads.map(({ wire }) => 2 * getWireRadiusMeters(wire.crossSectionMm2))) + MIN_WIRE_CLEARANCE_GAP_M + 0.0007
    leads.sort((first, second) => first.post[2] - second.post[2] || Math.abs(first.post[0] - gland[0]) - Math.abs(second.post[0] - gland[0]))
    const rows = new Map<number, typeof leads>()
    for (const lead of leads) {
      const depth = Math.round(lead.post[2] * 1000)
      const row = rows.get(depth) ?? []
      row.push(lead)
      rows.set(depth, row)
    }
    for (const row of rows.values()) {
      const duplicates = new Map<number, number>()
      const posts = [...new Set(row.map(({ post }) => Math.round(post[0] * 1000)))]
      for (const { wire, post } of row) {
        const key = Math.round(post[0] * 1000)
        const index = duplicates.get(key) ?? 0
        duplicates.set(key, index + 1)
        const rear = post[2] < gland[2] - 0.013
        const lane = posts.indexOf(key) * 3 + (rear ? index : 2 - index)
        const pair = row.filter((entry) => Math.round(entry.post[0] * 1000) === key).length > 1
        motorLanes.set(wire.id, { gland, lane, pitch, postOffset: pair ? (0.5 - index) * pitch : 0 })
      }
    }
  }

  // Track multiple wires sharing the exact same terminal (up to 2 per terminal) to fan their exit stubs cleanly
  const terminalUseCount = new Map<string, number>()
  const nextTerminalStubOffsetX = (key: string): number => {
    const count = terminalUseCount.get(key) ?? 0
    terminalUseCount.set(key, count + 1)
    if (count === 0) return 0
    return (count % 2 === 1 ? 1 : -1) * 0.0028
  }

  interface WorkingWire {
    readonly wire: WireInstance
    readonly radiusM: number
    readonly isBench: boolean
    readonly isCustomWaypoints: boolean
    readonly fromPrefix: Vec3[]
    readonly toSuffix: Vec3[]
    pts: Vec3[]
  }

  const working: Array<WorkingWire | null> = params.wires.map((wire, idx) => {
    const fromKey = terminalKey(wire.fromComponentId, wire.fromTerminalId)
    const toKey = terminalKey(wire.toComponentId, wire.toTerminalId)
    const rawFrom = params.terminalPositions.get(fromKey)
    const rawTo = params.terminalPositions.get(toKey)
    if (!rawFrom || !rawTo) return null

    const radiusM = getWireRadiusMeters(wire.crossSectionMm2)
    const fromStubX = nextTerminalStubOffsetX(fromKey)
    const toStubX = nextTerminalStubOffsetX(toKey)
    const isBench = rawFrom[1] < 1.05 || rawTo[1] < 1.05

    const fromAnchor: Vec3 = [rawFrom[0], rawFrom[1], rawFrom[2] + (rawFrom[1] < 1.05 ? 0 : 0.0045)]
    const toAnchor: Vec3 = [rawTo[0], rawTo[1], rawTo[2] + (rawTo[1] < 1.05 ? 0 : 0.0045)]
    const endpointIds = [wire.fromComponentId, wire.toComponentId]

    if (wire.waypoints.length >= 2) {
      return {
        wire,
        radiusM,
        isBench,
        isCustomWaypoints: true,
        fromPrefix: [],
        toSuffix: [],
        pts: [fromAnchor, ...wire.waypoints.slice(1, -1), toAnchor],
      }
    }

    if (isBench) {
      const motor = motorLanes.get(wire.id)
      const benchPts = routeBenchWireThroughDucts(fromAnchor, toAnchor, motor?.lane ?? idx, {
        obstacles: params.obstacles,
        ignoreComponentIds: endpointIds,
        bounds,
        cableGlandPos: motor?.gland,
        cablePitchM: motor?.pitch,
        postOffsetM: motor?.postOffset,
        layout,
      })
      return {
        wire,
        radiusM,
        isBench: true,
        isCustomWaypoints: false,
        fromPrefix: [],
        toSuffix: [],
        pts: benchPts,
      }
    }

    // Apply dual-row inner-terminal clearance detour before entering the duct graph
    const fromDual = dualRowExits.get(fromKey)
    const toDual = dualRowExits.get(toKey)
    const fromPrefix: Vec3[] = [fromAnchor]
    let routeFrom: Vec3 = [fromAnchor[0] + fromStubX, fromAnchor[1], fromAnchor[2]]
    if (fromDual) {
      const stepX = fromAnchor[0] + fromDual.sideOffsetX + fromStubX * 0.5
      fromPrefix.push([stepX, fromAnchor[1], fromDual.liftZ])
      routeFrom = [stepX, fromDual.clearY, fromDual.liftZ]
      fromPrefix.push(routeFrom)
    } else if (Math.abs(fromStubX) > 1e-5) {
      fromPrefix.push(routeFrom)
    }

    const toSuffix: Vec3[] = [toAnchor]
    let routeTo: Vec3 = [toAnchor[0] + toStubX, toAnchor[1], toAnchor[2]]
    if (toDual) {
      const stepX = toAnchor[0] + toDual.sideOffsetX + toStubX * 0.5
      routeTo = [stepX, toDual.clearY, toDual.liftZ]
      toSuffix.unshift(routeTo, [stepX, toAnchor[1], toDual.liftZ])
    } else if (Math.abs(toStubX) > 1e-5) {
      toSuffix.unshift(routeTo)
    }

    const routed = routeWireThroughDucts(routeFrom, routeTo, layout, {
      obstacles: params.obstacles,
      ignoreComponentIds: endpointIds,
      dynamicRiserXs,
      bounds: { ...bounds, backplaneMinZ: Math.min(bounds.backplaneMinZ, DUCT_CAVITY_Z_LAYERS[0]! - 0.002) },
    })

    return {
      wire,
      radiusM,
      isBench: false,
      isCustomWaypoints: false,
      fromPrefix,
      toSuffix,
      pts: routed,
    }
  })

  // Step 1: Collect all horizontal backplane segments (including bench wires' duct/detour runs) & vertical riser segments
  const horizSegments: HorizontalSegmentRef[] = []
  const vertSegments: VerticalSegmentRef[] = []

  working.forEach((w, wireIdx) => {
    if (!w || w.isCustomWaypoints) return
    const pts = w.pts
    const power = isPowerWire(w.wire)
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!
      const b = pts[i + 1]!
      const nearBackplane = (a[2] + b[2]) * 0.5 <= layout.ductZ + 0.04 && Math.abs(a[2] - b[2]) < 0.008
      if (!nearBackplane) continue
      const dx = Math.abs(b[0] - a[0])
      const dy = Math.abs(b[1] - a[1])
      if (dx > 0.004 && dy < 0.004) {
        const midY = (a[1] + b[1]) * 0.5
        const ductYIdx = findNearestDuctYIndex(midY, layout.horizontalDuctYs)
        const anchorY = ductYIdx >= 0 ? layout.horizontalDuctYs[ductYIdx]! : midY
        horizSegments.push({
          wireIdx,
          segIdx: i,
          ductYIdx,
          ductY: anchorY,
          xMin: Math.min(a[0], b[0]),
          xMax: Math.max(a[0], b[0]),
          radiusM: w.radiusM,
          color: w.wire.color,
          isPower: power,
        })
      } else if (dy > 0.004 && dx < 0.004) {
        const baseX = (a[0] + b[0]) * 0.5
        const riserBucket = Math.round(baseX / 0.012)
        const yMin = Math.min(a[1], b[1])
        const yMax = Math.max(a[1], b[1])
        const corr = measureClearCorridorX(
          baseX,
          yMin,
          yMax,
          params.obstacles,
          layout.ductZ,
          minRiserBound - 0.02,
          maxRiserBound + 0.02,
        )
        vertSegments.push({
          wireIdx,
          segIdx: i,
          riserBucket,
          baseX,
          yMin,
          yMax,
          radiusM: w.radiusM,
          color: w.wire.color,
          isPower: power,
          minSafeX: corr.minSafeX,
          maxSafeX: corr.maxSafeX,
        })
      }
    }
  })

  // Step 2: Interval-graph color horizontal segments using absolute Y proximity clustering
  const horizAssignments = new Map<string, { readonly yPos: number; readonly zPos: number }>()
  const sortedHoriz = [...horizSegments].sort((a, b) => a.ductY - b.ductY)
  const horizClusters: HorizontalSegmentRef[][] = []
  for (const seg of sortedHoriz) {
    const last = horizClusters[horizClusters.length - 1]
    if (!last || seg.ductY - last[last.length - 1]!.ductY > 0.038) {
      horizClusters.push([seg])
    } else {
      last.push(seg)
    }
  }
  for (const segs of horizClusters) {
    // Power phases L1/L2/L3 first (grouped), then by interval start & descending length for compact coloring
    segs.sort((a, b) => {
      if (a.isPower !== b.isPower) return a.isPower ? -1 : 1
      const pDiff = phasePriority(a.color) - phasePriority(b.color)
      if (pDiff !== 0) return pDiff
      if (Math.abs(a.xMin - b.xMin) > 1e-4) return a.xMin - b.xMin
      return (b.xMax - b.xMin) - (a.xMax - a.xMin)
    })
    const occupied: OccupiedLane[] = []
    for (const seg of segs) {
      const relCands = buildHorizontalCandidates(seg.color, seg.isPower)
      const absCands = relCands.map((c) => ({
        lateralOffset: seg.ductY + c.lateralOffset,
        zPos: c.zPos,
      }))
      const slot = chooseIntervalGraphSlot(occupied, seg.xMin, seg.xMax, seg.radiusM, absCands)
      occupied.push({
        start: seg.xMin,
        end: seg.xMax,
        lateralOffset: slot.lateralOffset,
        zPos: slot.zPos,
        radiusM: seg.radiusM,
      })
      horizAssignments.set(`${seg.wireIdx}:${seg.segIdx}`, {
        yPos: slot.lateralOffset,
        zPos: slot.zPos,
      })
    }
  }

  // Step 3: Interval-graph color vertical corridor segments using absolute X proximity clustering
  // (merges any risers within 38 mm so neighboring vertical lanes never collide across bucket edges)
  const vertAssignments = new Map<string, { readonly xPos: number; readonly zPos: number }>()
  const sortedVerts = [...vertSegments].sort((a, b) => a.baseX - b.baseX)
  const vertClusters: VerticalSegmentRef[][] = []
  for (const seg of sortedVerts) {
    const last = vertClusters[vertClusters.length - 1]
    if (!last || seg.baseX - last[last.length - 1]!.baseX > 0.038) {
      vertClusters.push([seg])
    } else {
      last.push(seg)
    }
  }
  for (const segs of vertClusters) {
    segs.sort((a, b) => {
      if (a.isPower !== b.isPower) return a.isPower ? -1 : 1
      const pDiff = phasePriority(a.color) - phasePriority(b.color)
      if (pDiff !== 0) return pDiff
      if (Math.abs(a.yMin - b.yMin) > 1e-4) return a.yMin - b.yMin
      return (b.yMax - b.yMin) - (a.yMax - a.yMin)
    })
    const occupied: OccupiedLane[] = []
    for (const seg of segs) {
      const relCands = buildVerticalCandidates(
        seg.baseX,
        seg.minSafeX,
        seg.maxSafeX,
        seg.color,
        seg.isPower,
      )
      const absCands = relCands.map((c) => ({
        lateralOffset: seg.baseX + c.lateralOffset,
        zPos: c.zPos,
      }))
      const slot = chooseIntervalGraphSlot(occupied, seg.yMin, seg.yMax, seg.radiusM, absCands)
      occupied.push({
        start: seg.yMin,
        end: seg.yMax,
        lateralOffset: slot.lateralOffset,
        zPos: slot.zPos,
        radiusM: seg.radiusM,
      })
      vertAssignments.set(`${seg.wireIdx}:${seg.segIdx}`, {
        xPos: slot.lateralOffset,
        zPos: slot.zPos,
      })
    }
  }

  // Step 4: Rebuild each wire's orthogonal duct segments with assigned (Y/X, Z) lanes
  working.forEach((w, wireIdx) => {
    if (!w || w.isCustomWaypoints) return
    if (w.isBench) {
      // Update any backplane horizontal & vertical segments on bench-routed motor cables while keeping tabletop segments intact
      const pts = w.pts.map((p) => [p[0], p[1], p[2]] as Vec3)
      const rebuilt: Vec3[] = [pts[0]!]
      for (let i = 0; i < pts.length - 1; i++) {
        const hAssign = horizAssignments.get(`${wireIdx}:${i}`)
        const vAssign = vertAssignments.get(`${wireIdx}:${i}`)
        const a = pts[i]!
        const b = pts[i + 1]!
        if (hAssign) {
          rebuilt.push([a[0], hAssign.yPos, hAssign.zPos], [b[0], hAssign.yPos, hAssign.zPos])
        } else if (vAssign) {
          rebuilt.push([vAssign.xPos, a[1], vAssign.zPos], [vAssign.xPos, b[1], vAssign.zPos])
        } else {
          rebuilt.push(b)
        }
      }
      w.pts = dedupeClosePoints(rebuilt)
      return
    }
    const pts = w.pts.map((p) => [p[0], p[1], p[2]] as Vec3)
    const segCount = pts.length - 1
    // Adjust each segment's own coordinates while keeping corners cleanly orthogonal
    const rebuilt: Vec3[] = [pts[0]!]
    for (let i = 0; i < segCount; i++) {
      const hAssign = horizAssignments.get(`${wireIdx}:${i}`)
      const vAssign = vertAssignments.get(`${wireIdx}:${i}`)
      const a = pts[i]!
      const b = pts[i + 1]!
      if (hAssign) {
        const pStart: Vec3 = [a[0], hAssign.yPos, hAssign.zPos]
        const pEnd: Vec3 = [b[0], hAssign.yPos, hAssign.zPos]
        // If previous point ended at a vertical riser X, preserve that riser X cleanly
        const prev = rebuilt[rebuilt.length - 1]!
        if (i > 0 && vertAssignments.has(`${wireIdx}:${i - 1}`)) {
          pStart[0] = prev[0]
        }
        // If next segment is an assigned vertical riser, align pEnd.x to that riser X
        const nextV = vertAssignments.get(`${wireIdx}:${i + 1}`)
        if (nextV) {
          pEnd[0] = nextV.xPos
        }
        rebuilt.push(pStart, pEnd)
      } else if (vAssign) {
        const pStart: Vec3 = [vAssign.xPos, a[1], vAssign.zPos]
        const pEnd: Vec3 = [vAssign.xPos, b[1], vAssign.zPos]
        const prev = rebuilt[rebuilt.length - 1]!
        if (i > 0 && horizAssignments.has(`${wireIdx}:${i - 1}`)) {
          pStart[1] = prev[1]
        }
        const nextH = horizAssignments.get(`${wireIdx}:${i + 1}`)
        if (nextH) {
          pEnd[1] = nextH.yPos
        }
        rebuilt.push(pStart, pEnd)
      } else {
        // Entry / exit drop segment from terminal to first/last duct segment
        rebuilt.push([b[0], b[1], b[2]])
      }
    }

    const assembled = dedupeClosePoints([...w.fromPrefix, ...rebuilt.slice(1, -1), ...w.toSuffix])
    w.pts = assembled
  })

  // Step 5: Orthogonal crossing Z-hop (+3.5 mm micro-arch when vertical segment crosses horizontal segment on same Z plane)
  const settledHoriz: Array<{
    readonly wireIdx: number
    readonly y: number
    readonly xMin: number
    readonly xMax: number
    readonly z: number
    readonly radiusM: number
  }> = []

  working.forEach((w, wireIdx) => {
    if (!w || w.isCustomWaypoints) return
    for (let i = 0; i < w.pts.length - 1; i++) {
      const a = w.pts[i]!
      const b = w.pts[i + 1]!
      if (Math.abs(a[1] - b[1]) < 0.002 && Math.abs(a[2] - b[2]) < 0.002 && Math.abs(a[0] - b[0]) > 0.012) {
        settledHoriz.push({
          wireIdx,
          y: (a[1] + b[1]) * 0.5,
          xMin: Math.min(a[0], b[0]),
          xMax: Math.max(a[0], b[0]),
          z: (a[2] + b[2]) * 0.5,
          radiusM: w.radiusM,
        })
      }
    }
  })

  working.forEach((w, wireIdx) => {
    if (!w || w.isCustomWaypoints || w.isBench) return
    const nextPts: Vec3[] = [w.pts[0]!]
    for (let i = 0; i < w.pts.length - 1; i++) {
      const a = w.pts[i]!
      const b = w.pts[i + 1]!
      const isVertical =
        Math.abs(a[0] - b[0]) < 0.002 &&
        Math.abs(a[2] - b[2]) < 0.002 &&
        Math.abs(a[1] - b[1]) > 0.016
      if (!isVertical) {
        nextPts.push(b)
        continue
      }
      const xV = (a[0] + b[0]) * 0.5
      const zV = (a[2] + b[2]) * 0.5
      const goingUp = b[1] > a[1]
      const yLow = Math.min(a[1], b[1])
      const yHigh = Math.max(a[1], b[1])

      const crossings: Array<{ y: number; hopZ: number }> = []
      for (const h of settledHoriz) {
        if (h.wireIdx === wireIdx) continue
        if (xV <= h.xMin + 0.004 || xV >= h.xMax - 0.004) continue
        if (h.y <= yLow + 0.008 || h.y >= yHigh - 0.008) continue
        const minReq = w.radiusM + h.radiusM + 0.0012
        if (Math.abs(zV - h.z) < minReq) {
          crossings.push({
            y: h.y,
            hopZ: Math.max(zV, h.z) + Math.max(ORTHOGONAL_ZHOP_M, minReq + 0.0006),
          })
        }
      }

      if (crossings.length === 0) {
        nextPts.push(b)
        continue
      }

      crossings.sort((u, v) => (goingUp ? u.y - v.y : v.y - u.y))
      const dir = goingUp ? 1 : -1
      const halfArch = 0.0065
      for (const c of crossings) {
        const preY = c.y - dir * halfArch
        const postY = c.y + dir * halfArch
        if (preY > yLow + 0.001 && preY < yHigh - 0.001) {
          nextPts.push([xV, preY, zV])
        }
        nextPts.push([xV, c.y, c.hopZ])
        if (postY > yLow + 0.001 && postY < yHigh - 0.001) {
          nextPts.push([xV, postY, zV])
        }
      }
      nextPts.push(b)
    }
    w.pts = dedupeClosePoints(nextPts)
  })

  const out: AllocatedWireRoute[] = []
  for (const w of working) {
    if (!w) continue
    out.push({
      wire: w.wire,
      radiusM: w.radiusM,
      waypoints: w.pts,
    })
  }
  return out
}

/**
 * Quantitative geometry audit verifying that no two wires sharing a parallel horizontal duct
 * or vertical corridor overlap (`d = 0.00 mm`) or violate `centerDist >= r1 + r2 + 1.5 mm`.
 */
export function auditWireBundleClearance(
  routes: readonly AllocatedWireRoute[],
  layout: WireDuctLayout = DEFAULT_CABINET_DUCT_LAYOUT,
): WireClearanceAuditReport {
  interface Seg {
    readonly wireId: string
    readonly axis: 'horizontal' | 'vertical'
    readonly start: number
    readonly end: number
    readonly fixedCoord: number
    readonly z: number
    readonly radiusM: number
  }

  const segs: Seg[] = []
  for (const r of routes) {
    for (let i = 0; i < r.waypoints.length - 1; i++) {
      const a = r.waypoints[i]!
      const b = r.waypoints[i + 1]!
      const midZ = (a[2] + b[2]) * 0.5
      if (midZ > layout.ductZ + 0.04 && Math.max(a[1], b[1]) > 1.05) continue
      const dx = Math.abs(b[0] - a[0])
      const dy = Math.abs(b[1] - a[1])
      const dz = Math.abs(b[2] - a[2])
      if (dx > 0.01 && dy < 0.002 && dz < 0.002) {
        segs.push({
          wireId: r.wire.id,
          axis: 'horizontal',
          start: Math.min(a[0], b[0]),
          end: Math.max(a[0], b[0]),
          fixedCoord: (a[1] + b[1]) * 0.5,
          z: midZ,
          radiusM: r.radiusM,
        })
      } else if (dy > 0.01 && dx < 0.002 && dz < 0.002) {
        segs.push({
          wireId: r.wire.id,
          axis: 'vertical',
          start: Math.min(a[1], b[1]),
          end: Math.max(a[1], b[1]),
          fixedCoord: (a[0] + b[0]) * 0.5,
          z: midZ,
          radiusM: r.radiusM,
        })
      }
    }
  }

  let checkedSegmentPairs = 0
  let exactOverlapPairs = 0
  let clearanceViolationPairs = 0
  let minCenterGapMm = Infinity
  const violations: Array<{
    readonly wireA: string
    readonly wireB: string
    readonly axis: 'horizontal' | 'vertical'
    readonly centerDistMm: number
    readonly requiredDistMm: number
  }> = []

  for (let i = 0; i < segs.length; i++) {
    const sA = segs[i]!
    for (let j = i + 1; j < segs.length; j++) {
      const sB = segs[j]!
      if (sA.wireId === sB.wireId || sA.axis !== sB.axis) continue
      // Only check segments that overlap in their parallel span and lie in the same duct/riser zone (<= 40 mm apart)
      const overlapLen = Math.min(sA.end, sB.end) - Math.max(sA.start, sB.start)
      if (overlapLen <= 0.004) continue
      if (Math.abs(sA.fixedCoord - sB.fixedCoord) > 0.04) continue

      checkedSegmentPairs += 1
      const centerDistM = Math.hypot(sA.fixedCoord - sB.fixedCoord, sA.z - sB.z)
      const requiredM = sA.radiusM + sB.radiusM + MIN_WIRE_CLEARANCE_GAP_M
      const gapMm = (centerDistM - sA.radiusM - sB.radiusM) * 1000
      if (gapMm < minCenterGapMm) minCenterGapMm = gapMm
      if (centerDistM < 0.0005) {
        exactOverlapPairs += 1
      }
      if (centerDistM + 1e-5 < requiredM) {
        clearanceViolationPairs += 1
        violations.push({
          wireA: sA.wireId,
          wireB: sB.wireId,
          axis: sA.axis,
          centerDistMm: +(centerDistM * 1000).toFixed(2),
          requiredDistMm: +(requiredM * 1000).toFixed(2),
        })
      }
    }
  }

  return {
    checkedSegmentPairs,
    exactOverlapPairs,
    clearanceViolationPairs,
    minCenterGapMm: Number.isFinite(minCenterGapMm) ? +minCenterGapMm.toFixed(2) : 999,
    violations,
  }
}
