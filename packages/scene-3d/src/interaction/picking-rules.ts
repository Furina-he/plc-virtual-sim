/**
 * Pure tool-aware 3D picking, dense-terminal auto-zoom, nearby terminal badge selection,
 * 2D screen-space polyline wire picking, and semantic cursor resolution (ADR-009 / R9a).
 *
 * Strictly headless (zero DOM/WebGL imports) so every rule is exhaustively unit-testable.
 */

export type ViewportToolKind =
  | 'select'
  | 'wire'
  | 'screwdriver'
  | 'cutter'
  | 'probe'
  | 'meter'

export type SemanticViewportCursor =
  | 'default'
  | 'pointer'
  | 'grab'
  | 'grabbing'
  | 'zoom-in'
  | 'crosshair'

/** Minimum adjacent terminal screen spacing (px) required before allowing direct terminal picks. */
export const MIN_TERMINAL_PICK_SPACING_PX = 14
/** Cursor proximity radius (px) for surfacing nearby terminal badges. */
export const NEARBY_TERMINAL_RADIUS_PX = 64
/** Minimum terminal spacing (px) required before displaying nearby terminal badges cleanly. */
export const NEARBY_TERMINAL_MIN_SPACING_PX = 28
/** Maximum number of nearby terminal badges displayed simultaneously. */
export const MAX_NEARBY_TERMINAL_BADGES = 4
/** Screen-space perpendicular tolerance (px) for 2D polyline wire picking (cutter / clamp / select). */
export const WIRE_SCREEN_PICK_TOLERANCE_PX = 8

export interface ProjectedTerminalPoint {
  readonly componentId: string
  readonly terminalId: string
  readonly key: string
  readonly designator: string
  readonly screenX: number
  readonly screenY: number
  readonly cameraDistM: number
  readonly occluded?: boolean
  readonly wireCount?: number
  readonly hasUnfastenedWire?: boolean
}

export interface NearbyTerminalBadge {
  readonly componentId: string
  readonly terminalId: string
  readonly key: string
  readonly designator: string
  readonly screenX: number
  readonly screenY: number
  readonly distPx: number
  readonly hasUnfastenedWire: boolean
}

export interface ProjectedWirePolyline {
  readonly wireId: string
  readonly points: readonly (readonly [number, number])[]
}

export interface WireScreenPickHit {
  readonly wireId: string
  readonly distPx: number
  readonly segmentIndex: number
}

/**
 * Computes the minimum pairwise screen-space spacing (px) among all projected terminals
 * belonging to `componentId`. Returns `Infinity` for 0 or 1 terminals.
 */
export function computeMinDeviceTerminalSpacingPx(
  componentId: string,
  projectedTerminals: readonly ProjectedTerminalPoint[],
): number {
  const pts: ProjectedTerminalPoint[] = []
  for (const t of projectedTerminals) {
    if (t.componentId === componentId) pts.push(t)
  }
  if (pts.length < 2) return Infinity
  let minDist = Infinity
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!
    for (let j = i + 1; j < pts.length; j++) {
      const b = pts[j]!
      const d = Math.hypot(a.screenX - b.screenX, a.screenY - b.screenY)
      if (d < minDist) minDist = d
    }
  }
  return minDist
}

/**
 * Selects up to `maxCount` (default 4) unoccluded terminals within `radiusPx` (default 64px)
 * of the cursor whose parent device terminal spacing is >= `minSpacingPx` (default 28px),
 * guaranteeing non-overlapping nearby terminal badges without cluttering zoomed-out views.
 */
export function selectNearbyTerminalBadges(
  cursorX: number,
  cursorY: number,
  projectedTerminals: readonly ProjectedTerminalPoint[],
  options: {
    readonly radiusPx?: number
    readonly minSpacingPx?: number
    readonly maxCount?: number
    readonly excludeKey?: string | null
  } = {},
): NearbyTerminalBadge[] {
  const radiusPx = options.radiusPx ?? NEARBY_TERMINAL_RADIUS_PX
  const minSpacingPx = options.minSpacingPx ?? NEARBY_TERMINAL_MIN_SPACING_PX
  const maxCount = options.maxCount ?? MAX_NEARBY_TERMINAL_BADGES
  const excludeKey = options.excludeKey ?? null

  const deviceSpacingCache = new Map<string, number>()
  const getSpacing = (compId: string): number => {
    let val = deviceSpacingCache.get(compId)
    if (val === undefined) {
      val = computeMinDeviceTerminalSpacingPx(compId, projectedTerminals)
      deviceSpacingCache.set(compId, val)
    }
    return val
  }

  const near: NearbyTerminalBadge[] = []
  for (const t of projectedTerminals) {
    if (t.occluded) continue
    if (excludeKey && t.key === excludeKey) continue
    const distPx = Math.hypot(t.screenX - cursorX, t.screenY - cursorY)
    if (distPx > radiusPx) continue
    if (getSpacing(t.componentId) < minSpacingPx) continue
    near.push({
      componentId: t.componentId,
      terminalId: t.terminalId,
      key: t.key,
      designator: t.designator,
      screenX: t.screenX,
      screenY: t.screenY,
      distPx,
      hasUnfastenedWire: Boolean(t.hasUnfastenedWire),
    })
  }

  near.sort((a, b) => a.distPx - b.distPx)

  // De-overlap final badges against each other by minSpacingPx * 0.7
  const accepted: NearbyTerminalBadge[] = []
  const badgeMinGap = minSpacingPx * 0.7
  for (const item of near) {
    if (accepted.length >= maxCount) break
    let overlaps = false
    for (const prev of accepted) {
      if (Math.hypot(item.screenX - prev.screenX, item.screenY - prev.screenY) < badgeMinGap) {
        overlaps = true
        break
      }
    }
    if (!overlaps) {
      accepted.push(item)
    }
  }
  return accepted
}

/**
 * Euclidean distance from 2D point `(px, py)` to line segment `(ax, ay) -> (bx, by)`.
 */
export function distancePointToSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const vx = bx - ax
  const vy = by - ay
  const lenSq = vx * vx + vy * vy
  if (lenSq <= 1e-8) {
    return Math.hypot(px - ax, py - ay)
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq))
  const cx = ax + vx * t
  const cy = ay + vy * t
  return Math.hypot(px - cx, py - cy)
}

/**
 * Picks the closest 3D wire whose projected 2D screen polyline passes within `tolerancePx` (default 8px)
 * of the pointer. Eliminates thin-tube raycast misses for the wire cutter & clamp meter.
 */
export function pickClosestWireByScreenPolyline(
  cursorX: number,
  cursorY: number,
  polylines: readonly ProjectedWirePolyline[],
  tolerancePx: number = WIRE_SCREEN_PICK_TOLERANCE_PX,
): WireScreenPickHit | null {
  let best: WireScreenPickHit | null = null
  for (const poly of polylines) {
    const pts = poly.points
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!
      const b = pts[i + 1]!
      const d = distancePointToSegment2D(cursorX, cursorY, a[0], a[1], b[0], b[1])
      if (d <= tolerancePx && (!best || d < best.distPx)) {
        best = { wireId: poly.wireId, distPx: d, segmentIndex: i }
      }
    }
  }
  return best
}

export type PrimaryClickActionIntent =
  | { readonly kind: 'none' }
  | { readonly kind: 'zoom_device'; readonly componentId: string }
  | { readonly kind: 'terminal'; readonly componentId: string; readonly terminalId: string; readonly key: string }
  | { readonly kind: 'wire'; readonly wireId: string }
  | { readonly kind: 'component'; readonly componentId: string }
  | { readonly kind: 'motor_bridge'; readonly componentId: string }
  | { readonly kind: 'meter_interact'; readonly meterId: string; readonly part: string }

export interface PrimaryClickProbeContext {
  readonly tool: ViewportToolKind
  readonly meterProbeActive: boolean
  readonly layoutArrangeMode: boolean
  readonly terminalHit: { readonly componentId: string; readonly terminalId: string; readonly key: string; readonly hasUnfastenedWire: boolean } | null
  readonly terminalDeviceMinSpacingPx: number
  readonly wireHitId: string | null
  readonly componentHitId: string | null
  readonly componentMinTerminalSpacingPx: number
  readonly motorBridgeHitComponentId: string | null
  readonly meterHit: { readonly meterId: string; readonly part: string } | null
}

/**
 * Tool-intent primary click routing (ADR-009 / R9a):
 * - `wire`: strictly picks terminals (or auto-zooms if device spacing < 14px); NEVER toggles QF1/device bodies.
 * - `screwdriver`: prioritizes unfastened/any terminals (or auto-zooms if dense); NEVER toggles QF1.
 * - `cutter`: strictly picks wires (8px screen-space polyline); NEVER hijacked by nearby terminals or QF1.
 * - `probe`: strictly picks terminals (or auto-zooms if dense); NEVER toggles QF1.
 * - `select` / `meter`: prioritizes 3D bench instruments > motor bridges > active meter probe terminal > wires > device body.
 */
export function resolvePrimaryClickIntent(ctx: PrimaryClickProbeContext): PrimaryClickActionIntent {
  // Layout arrangement mode targets devices directly (never toggles breaker or picks wires)
  if (ctx.layoutArrangeMode) {
    return ctx.componentHitId ? { kind: 'component', componentId: ctx.componentHitId } : { kind: 'none' }
  }

  // Direct interaction on benchtop 3D instruments (dial, jacks, probes, body)
  if (ctx.meterHit && (ctx.tool === 'select' || ctx.tool === 'meter')) {
    return { kind: 'meter_interact', meterId: ctx.meterHit.meterId, part: ctx.meterHit.part }
  }

  if (ctx.tool === 'cutter') {
    if (ctx.wireHitId) return { kind: 'wire', wireId: ctx.wireHitId }
    return { kind: 'none' }
  }

  if (ctx.tool === 'wire' || ctx.tool === 'screwdriver' || ctx.tool === 'probe') {
    if (ctx.terminalHit) {
      if (ctx.terminalDeviceMinSpacingPx < MIN_TERMINAL_PICK_SPACING_PX) {
        return { kind: 'zoom_device', componentId: ctx.terminalHit.componentId }
      }
      return {
        kind: 'terminal',
        componentId: ctx.terminalHit.componentId,
        terminalId: ctx.terminalHit.terminalId,
        key: ctx.terminalHit.key,
      }
    }
    if (
      ctx.componentHitId &&
      ctx.componentMinTerminalSpacingPx < MIN_TERMINAL_PICK_SPACING_PX
    ) {
      return { kind: 'zoom_device', componentId: ctx.componentHitId }
    }
    // Critical safety rule: wire / screwdriver / probe NEVER accidentally toggle QF1 or press SB buttons
    return { kind: 'none' }
  }

  // `select` or `meter` tool
  if (ctx.motorBridgeHitComponentId) {
    return { kind: 'motor_bridge', componentId: ctx.motorBridgeHitComponentId }
  }

  if (ctx.meterProbeActive && ctx.terminalHit) {
    if (ctx.terminalDeviceMinSpacingPx < MIN_TERMINAL_PICK_SPACING_PX) {
      return { kind: 'zoom_device', componentId: ctx.terminalHit.componentId }
    }
    return {
      kind: 'terminal',
      componentId: ctx.terminalHit.componentId,
      terminalId: ctx.terminalHit.terminalId,
      key: ctx.terminalHit.key,
    }
  }

  if (ctx.wireHitId) {
    return { kind: 'wire', wireId: ctx.wireHitId }
  }

  if (ctx.componentHitId) {
    return { kind: 'component', componentId: ctx.componentHitId }
  }

  if (ctx.terminalHit) {
    if (ctx.terminalDeviceMinSpacingPx < MIN_TERMINAL_PICK_SPACING_PX) {
      return { kind: 'zoom_device', componentId: ctx.terminalHit.componentId }
    }
    return {
      kind: 'terminal',
      componentId: ctx.terminalHit.componentId,
      terminalId: ctx.terminalHit.terminalId,
      key: ctx.terminalHit.key,
    }
  }

  return { kind: 'none' }
}

export function resolveSemanticViewportCursor(params: {
  readonly isDragging: boolean
  readonly isPanningOrOrbiting: boolean
  readonly tool: ViewportToolKind
  readonly meterProbeActive: boolean
  readonly layoutArrangeMode: boolean
  readonly overDenseTerminalDevice: boolean
  readonly overDraggableHandleOrDevice: boolean
  readonly overInteractiveTarget: boolean
}): SemanticViewportCursor {
  if (params.isDragging || params.isPanningOrOrbiting) return 'grabbing'
  if (params.overDenseTerminalDevice) return 'zoom-in'
  if (params.layoutArrangeMode && params.overDraggableHandleOrDevice) return 'grab'
  if (params.overDraggableHandleOrDevice) return 'grab'
  if (params.tool === 'wire' || params.tool === 'probe' || params.meterProbeActive) {
    return params.overInteractiveTarget ? 'crosshair' : 'grab'
  }
  if (params.overInteractiveTarget) return 'pointer'
  return 'grab'
}
