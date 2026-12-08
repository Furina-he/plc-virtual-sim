export interface IoTagLayoutInput {
  readonly key: string
  readonly anchorX: number
  readonly anchorY: number
  readonly address: string
  readonly label: string
  readonly analogText?: string
  readonly forced: boolean
}

export interface LayoutExclusionRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface IoTagLayoutViewport {
  readonly width: number
  readonly height: number
  readonly exclusions?: readonly LayoutExclusionRect[]
  /** Override automatic compact threshold (`height <= 280`). */
  readonly forceCompact?: boolean
}

export interface IoTagPlacedItem {
  readonly key: string
  readonly anchorX: number
  readonly anchorY: number
  /** Chip center X in viewport px */
  readonly x: number
  /** Chip center Y in viewport px */
  readonly y: number
  readonly width: number
  readonly height: number
  readonly compact: boolean
  /** Concise label shown in compact mode (full label remains in Tooltip). */
  readonly shortLabel: string
  /** True when displaced far enough from 3D anchor to draw a crisp hairline leader. */
  readonly showLeader: boolean
  readonly leaderEndX: number
  readonly leaderEndY: number
}

const COMPACT_HEIGHT_THRESHOLD_PX = 280
const TAG_GAP_PX = 5

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

function measureDisplayWidthPx(text: string, isMono: boolean): number {
  let w = 0
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    if (code > 0x2e7f) {
      w += 12.2
    } else {
      w += isMono ? 7.4 : 6.8
    }
  }
  return w
}

/**
 * Extracts a compact, scannable hardware suffix for low-height viewports (e.g. `plc_coding`):
 * - `"启动按钮 SB1"` -> `"SB1"`
 * - `"水塔高液位探头 S1"` -> `"S1"`
 * - `"抽水泵接触器 KM1"` -> `"KM1"`
 * - `"数码管段 a"` -> `"段a"`
 * - `"传送带电机"` -> `"传送带"`
 */
export function extractCompactIoTagSuffix(label: string, address: string): string {
  const trimmed = label.trim()
  if (!trimmed || trimmed === address) return ''
  // Match trailing hardware designator token like SB1, KM1, S1, HL2, SQ3, YV1, M1
  const desigMatch = trimmed.match(/(?:^|[\s·(（-])([A-Za-z]{1,4}\d{1,3}[A-Za-z]?)\)?$/)
  if (desigMatch?.[1]) return desigMatch[1]
  // Match 7-segment style label ("数码管段 a" -> "段a")
  const segMatch = trimmed.match(/段\s*([a-gA-G]|dp)/)
  if (segMatch?.[1]) return `段${segMatch[1]}`
  // Short Chinese label <= 4 chars keeps full clarity
  if (trimmed.length <= 4) return trimmed
  return trimmed.slice(0, 3)
}

interface BoxRect {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

function centerToRect(cx: number, cy: number, w: number, h: number): BoxRect {
  return {
    left: cx - w / 2,
    top: cy - h / 2,
    right: cx + w / 2,
    bottom: cy + h / 2,
  }
}

function overlapArea(a: BoxRect, b: BoxRect, gap: number): number {
  const ox = Math.min(a.right + gap, b.right) - Math.max(a.left - gap, b.left)
  if (ox <= 0) return 0
  const oy = Math.min(a.bottom + gap, b.bottom) - Math.max(a.top - gap, b.top)
  if (oy <= 0) return 0
  return ox * oy
}

function clipSegmentToBoxBorder(
  ax: number,
  ay: number,
  cx: number,
  cy: number,
  w: number,
  h: number,
): { readonly x: number; readonly y: number } {
  const dx = ax - cx
  const dy = ay - cy
  if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) {
    return { x: cx, y: cy }
  }
  const hw = w / 2
  const hh = h / 2
  const sx = Math.abs(dx) > 1e-3 ? hw / Math.abs(dx) : Infinity
  const sy = Math.abs(dy) > 1e-3 ? hh / Math.abs(dy) : Infinity
  const t = Math.min(1, Math.min(sx, sy))
  return {
    x: Math.round(cx + dx * t),
    y: Math.round(cy + dy * t),
  }
}

/**
 * Deterministic 2D anti-collision layout for 3D projected I/O floating tags.
 * - Automatically switches to compact address+designator chips when viewport height <= 280px (`plc_coding`).
 * - Fans colliding clusters outward from the cluster centroid so the 3D mechanism stays unobstructed.
 * - Respects viewport edges and top-left exclusion regions (e.g. mini step capsule).
 */
export function layoutNonOverlappingIoTags(
  items: readonly IoTagLayoutInput[],
  viewport: IoTagLayoutViewport,
): readonly IoTagPlacedItem[] {
  if (items.length === 0) return []

  const vw = Math.max(240, viewport.width)
  const vh = Math.max(110, viewport.height)
  const compact = viewport.forceCompact ?? vh <= COMPACT_HEIGHT_THRESHOLD_PX
  const chipHeight = compact ? 22 : 24
  const padX = 8
  const padY = compact ? 8 : 12

  const exclusions: BoxRect[] = (viewport.exclusions ?? []).map((e) => ({
    left: e.x,
    top: e.y,
    right: e.x + e.width,
    bottom: e.y + e.height,
  }))

  // Compute cluster centroid for outward fan-out preference
  let sumX = 0
  let sumY = 0
  for (const item of items) {
    sumX += item.anchorX
    sumY += item.anchorY
  }
  const centroidX = sumX / items.length
  const centroidY = sumY / items.length

  const prepared = items.map((item, idx) => {
    const shortLabel = compact ? extractCompactIoTagSuffix(item.label, item.address) : item.label
    const addrW = measureDisplayWidthPx(item.address, true)
    const labelW = shortLabel ? measureDisplayWidthPx(shortLabel, false) + 6 : 0
    const analogW = item.analogText ? measureDisplayWidthPx(item.analogText, true) + 6 : 0
    const forcedW = item.forced ? 24 : 0
    const rawW = Math.ceil(22 + addrW + labelW + analogW + forcedW)
    const width = compact
      ? clamp(rawW, 60, Math.min(138, vw - padX * 2))
      : clamp(rawW, 92, Math.min(228, vw - padX * 2))
    return {
      item,
      idx,
      shortLabel,
      width,
      height: chipHeight,
    }
  })

  // Sort top-to-bottom then left-to-right for deterministic stable stacking
  const ordered = [...prepared].sort((a, b) => {
    const dy = a.item.anchorY - b.item.anchorY
    if (Math.abs(dy) > 4) return dy
    return a.item.anchorX - b.item.anchorX
  })

  const placedRects: BoxRect[] = []
  const placedMap = new Map<string, IoTagPlacedItem>()

  for (const entry of ordered) {
    const { item, shortLabel, width, height } = entry
    const minCx = padX + width / 2
    const maxCx = Math.max(minCx, vw - padX - width / 2)
    const minCy = padY + height / 2
    const maxCy = Math.max(minCy, vh - padY - height / 2)

    const baseX = clamp(Math.round(item.anchorX), minCx, maxCx)
    const baseY = clamp(Math.round(item.anchorY), minCy, maxCy)

    // Outward fan direction away from mechanism center so tags clear the 3D hero
    const outDirX = item.anchorX < centroidX - 6 ? -1 : item.anchorX > centroidX + 6 ? 1 : -1
    const outDirY = item.anchorY <= centroidY ? -1 : 1

    const candidates: Array<{ cx: number; cy: number }> = []
    const pushCand = (cx: number, cy: number): void => {
      candidates.push({
        cx: clamp(Math.round(cx), minCx, maxCx),
        cy: clamp(Math.round(cy), minCy, maxCy),
      })
    }

    if (compact) {
      // In low-height coding strips, nudge tags slightly outward horizontally so 3D buttons/displays stay visible
      const sideShift = Math.round(width / 2 + 26)
      pushCand(baseX + outDirX * sideShift, baseY)
      pushCand(baseX, baseY + outDirY * (height + 6))
      pushCand(baseX, baseY)
    } else {
      pushCand(baseX, baseY)
      pushCand(baseX, baseY - (height + TAG_GAP_PX))
      pushCand(baseX, baseY + (height + TAG_GAP_PX))
    }

    // Systematic outward-biased grid rings (fast, deterministic, covers full strip cleanly)
    const stepY = height + TAG_GAP_PX
    const stepX = Math.max(36, Math.round(width * 0.58))
    for (let ring = 1; ring <= 6; ring++) {
      const dx = ring * stepX
      const dy = ring * stepY
      // Horizontal outward fan first (ideal for wide low-height coding viewports!)
      pushCand(baseX + outDirX * dx, baseY)
      pushCand(baseX + outDirX * dx, baseY + outDirY * stepY)
      pushCand(baseX + outDirX * dx, baseY - outDirY * stepY)
      pushCand(baseX - outDirX * dx, baseY)
      // Vertical stacking
      pushCand(baseX, baseY + outDirY * dy)
      pushCand(baseX, baseY - outDirY * dy)
      // Diagonals
      pushCand(baseX + outDirX * dx, baseY + outDirY * dy)
      pushCand(baseX + outDirX * dx, baseY - outDirY * dy)
      pushCand(baseX - outDirX * dx, baseY + outDirY * stepY)
      pushCand(baseX - outDirX * dx, baseY - outDirY * stepY)
      pushCand(baseX - outDirX * dx, baseY + outDirY * dy)
      pushCand(baseX - outDirX * dx, baseY - outDirY * dy)
    }

    let bestCx = baseX
    let bestCy = baseY
    let bestScore = Infinity

    for (const cand of candidates) {
      const rect = centerToRect(cand.cx, cand.cy, width, height)
      let penalty = 0
      for (const other of placedRects) {
        penalty += overlapArea(rect, other, TAG_GAP_PX) * 1000
      }
      for (const ex of exclusions) {
        penalty += overlapArea(rect, ex, 4) * 500
      }
      // Prefer staying close to the anchor, gently favoring horizontal spread over vertical crowding
      const distPenalty = Math.hypot((cand.cx - item.anchorX) * 0.85, (cand.cy - item.anchorY) * 1.15)
      const score = penalty + distPenalty
      if (score < bestScore) {
        bestScore = score
        bestCx = cand.cx
        bestCy = cand.cy
        if (penalty === 0 && distPenalty < 28) break
      }
    }

    const finalRect = centerToRect(bestCx, bestCy, width, height)
    placedRects.push(finalRect)

    const displacedDist = Math.hypot(bestCx - item.anchorX, bestCy - item.anchorY)
    const clampedAnchorX = clamp(Math.round(item.anchorX), 4, vw - 4)
    const clampedAnchorY = clamp(Math.round(item.anchorY), 4, vh - 4)
    const borderPt = clipSegmentToBoxBorder(
      clampedAnchorX,
      clampedAnchorY,
      bestCx,
      bestCy,
      width,
      height,
    )

    placedMap.set(item.key, {
      key: item.key,
      anchorX: clampedAnchorX,
      anchorY: clampedAnchorY,
      x: bestCx,
      y: bestCy,
      width,
      height,
      compact,
      shortLabel,
      showLeader: displacedDist > 18,
      leaderEndX: borderPt.x,
      leaderEndY: borderPt.y,
    })
  }

  // Return in original item order for React key stability
  return items.map((it) => placedMap.get(it.key)!)
}
