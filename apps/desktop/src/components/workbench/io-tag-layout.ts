export interface IoTagLayoutInput {
  readonly key: string
  readonly anchorX: number
  readonly anchorY: number
  readonly address: string
  readonly label: string
  readonly direction?: 'DI' | 'DO' | 'AI' | 'AO'
  readonly active?: boolean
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
  /** True when ultra-low-height mode collapses an inactive DI tag to status dot + address only. */
  readonly collapsedLabel: boolean
  /** Concise label shown in compact mode (full label remains in Tooltip). */
  readonly shortLabel: string
  /** True when displaced far enough from 3D anchor to draw a crisp hairline leader. */
  readonly showLeader: boolean
  readonly leaderEndX: number
  readonly leaderEndY: number
}

const COMPACT_HEIGHT_THRESHOLD_PX = 280
/** Below 220px (e.g. expanded ladder editor strip), fold inactive/unforced DI tag text to address + LED dot. */
const ULTRA_COMPACT_DI_FOLD_HEIGHT_PX = 220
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
  // Strip common trailing device nouns so compact tags preserve full Chinese semantics
  // (e.g. "全红应急开关" -> "全红应急", "夜间黄闪开关" -> "夜间黄闪")
  const stripped = trimmed.replace(/(?:开关|按钮|指示灯|传感器|继电器|接触器|电磁阀|电机)$/, '')
  const candidate = stripped.length >= 2 ? stripped : trimmed
  // Short Chinese label <= 4 chars keeps full clarity
  if (candidate.length <= 4) return candidate
  return candidate.slice(0, 4)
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
  const vh = Math.max(38, viewport.height)
  const compact = viewport.forceCompact ?? vh <= COMPACT_HEIGHT_THRESHOLD_PX
  const ultraCompactDiFold = vh < ULTRA_COMPACT_DI_FOLD_HEIGHT_PX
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
    const isEmergencyDi =
      item.direction === 'DI' && /(?:全红|急停|应急)/.test(item.label)
    const ultraShortLabel = isEmergencyDi
      ? item.label.includes('全红')
        ? '全红'
        : '急停'
      : ''
    const collapsedLabel =
      ultraCompactDiFold &&
      item.direction === 'DI' &&
      !isEmergencyDi &&
      !item.active &&
      !item.forced &&
      !item.analogText
    const computeLabelFor = (forcedState: boolean): string => {
      if (isEmergencyDi && ultraCompactDiFold) return ultraShortLabel
      if (ultraCompactDiFold && item.direction === 'DI' && !item.active && !forcedState && !item.analogText) {
        return ''
      }
      if (ultraCompactDiFold && forcedState && item.direction === 'DI') {
        const s = extractCompactIoTagSuffix(item.label, item.address)
        return s.length > 2 && /[\u4e00-\u9fff]/.test(s) ? s.slice(0, 2) : s
      }
      return compact ? extractCompactIoTagSuffix(item.label, item.address) : item.label
    }
    const calcWidth = (lbl: string, forcedState: boolean, isCollapsed: boolean): number => {
      const addrW = measureDisplayWidthPx(item.address, true)
      const labelW = lbl ? measureDisplayWidthPx(lbl, false) + 6 : 0
      const analogW = item.analogText ? measureDisplayWidthPx(item.analogText, true) + 6 : 0
      const forcedW = forcedState ? 24 : 0
      const rawW = Math.ceil(22 + addrW + labelW + analogW + forcedW)
      const minCompactW = isCollapsed ? 46 : 60
      return compact
        ? clamp(rawW, minCompactW, Math.min(138, vw - padX * 2))
        : clamp(rawW, 92, Math.min(228, vw - padX * 2))
    }
    const shortLabel = computeLabelFor(item.forced)
    const width = calcWidth(shortLabel, item.forced, collapsedLabel)
    const baseLabel = computeLabelFor(false)
    const baseCollapsed =
      ultraCompactDiFold &&
      item.direction === 'DI' &&
      !isEmergencyDi &&
      !item.active &&
      !item.analogText
    const baseWidth = calcWidth(baseLabel, false, baseCollapsed)
    return {
      item,
      idx,
      collapsedLabel,
      shortLabel,
      width,
      baseWidth,
      height: chipHeight,
    }
  })

  // Sort top-to-bottom then left-to-right for deterministic stable stacking
  const ordered = [...prepared].sort((a, b) => {
    const dy = a.item.anchorY - b.item.anchorY
    if (Math.abs(dy) > 4) return dy
    return a.item.anchorX - b.item.anchorX
  })

  // Pass 1: compute stable unforced baseline positions using `baseWidth` so clicking any tag
  // to force it never depends on a completely different collision ring.
  const baseRects: BoxRect[] = []
  const baseCenters = new Map<string, { cx: number; cy: number }>()
  for (const entry of ordered) {
    const { item, baseWidth: width, height } = entry
    const minCx = padX + width / 2
    const maxCx = Math.max(minCx, vw - padX - width / 2)
    const minCy = padY + height / 2
    const maxCy = Math.max(minCy, vh - padY - height / 2)

    const baseX = clamp(Math.round(item.anchorX), minCx, maxCx)
    const baseY = clamp(Math.round(item.anchorY), minCy, maxCy)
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
      const sideShift = Math.round(width / 2 + 26)
      pushCand(baseX + outDirX * sideShift, baseY)
      pushCand(baseX, baseY + outDirY * (height + 6))
      pushCand(baseX, baseY)
    } else {
      pushCand(baseX, baseY)
      pushCand(baseX, baseY - (height + TAG_GAP_PX))
      pushCand(baseX, baseY + (height + TAG_GAP_PX))
    }

    const stepY = height + TAG_GAP_PX
    for (const exclusion of exclusions) {
      if (exclusion.top > 0 || exclusion.bottom < vh) continue
      for (const direction of [-1, 1]) {
        const edge = direction < 0 ? exclusion.left : exclusion.right
        for (const row of [0, -1, 1, -2, 2]) {
          pushCand(edge + direction * (width / 2 + 9), baseY + row * stepY)
        }
      }
    }
    const stepX = Math.max(36, Math.round(width * 0.58))
    for (let ring = 1; ring <= 6; ring++) {
      const dx = ring * stepX
      const dy = ring * stepY
      pushCand(baseX + outDirX * dx, baseY)
      pushCand(baseX + outDirX * dx, baseY + outDirY * stepY)
      pushCand(baseX + outDirX * dx, baseY - outDirY * stepY)
      pushCand(baseX - outDirX * dx, baseY)
      pushCand(baseX, baseY + outDirY * dy)
      pushCand(baseX, baseY - outDirY * dy)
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
      for (const other of baseRects) {
        penalty += overlapArea(rect, other, TAG_GAP_PX) * 1000
      }
      for (const ex of exclusions) {
        penalty += overlapArea(rect, ex, 4) * 500
      }
      const distPenalty = Math.hypot((cand.cx - item.anchorX) * 0.85, (cand.cy - item.anchorY) * 1.15)
      const score = penalty + distPenalty
      if (score < bestScore) {
        bestScore = score
        bestCx = cand.cx
        bestCy = cand.cy
        if (penalty === 0 && distPenalty < 28) break
      }
    }
    baseRects.push(centerToRect(bestCx, bestCy, width, height))
    baseCenters.set(item.key, { cx: bestCx, cy: bestCy })
  }

  // Pass 2: finalize rects — place forced tags FIRST anchored right on their unforced click
  // position (expanding horizontally in-place so the original click coordinates stay inside
  // the forced button for effortless 2nd-click release!), then resolve any sibling collisions.
  const placedRects: BoxRect[] = []
  const placedMap = new Map<string, IoTagPlacedItem>()
  const anyForced = ordered.some((e) => e.item.forced)
  const finalOrder = anyForced
    ? [
        ...ordered.filter((e) => e.item.forced),
        ...ordered.filter((e) => !e.item.forced),
      ]
    : ordered

  for (const entry of finalOrder) {
    const { item, collapsedLabel, shortLabel, width, baseWidth, height } = entry
    const basePos = baseCenters.get(item.key)!
    const minCx = padX + width / 2
    const maxCx = Math.max(minCx, vw - padX - width / 2)
    const minCy = padY + height / 2
    const maxCy = Math.max(minCy, vh - padY - height / 2)

    let bestCx = clamp(basePos.cx, minCx, maxCx)
    let bestCy = clamp(basePos.cy, minCy, maxCy)

    if (anyForced) {
      const candidates: Array<{ cx: number; cy: number }> = []
      const pushCand = (cx: number, cy: number): void => {
        candidates.push({
          cx: clamp(Math.round(cx), minCx, maxCx),
          cy: clamp(Math.round(cy), minCy, maxCy),
        })
      }
      if (item.forced) {
        const halfGrowth = Math.max(0, Math.round((width - baseWidth) / 2))
        // Keep the original click center `(basePos.cx, basePos.cy)` strictly inside the expanded forced pill!
        pushCand(basePos.cx, basePos.cy)
        if (halfGrowth > 0) {
          pushCand(basePos.cx + halfGrowth, basePos.cy)
          pushCand(basePos.cx - halfGrowth, basePos.cy)
        }
        // Only slightly widen horizontal search while still covering basePos.cx
        const maxInPlaceShift = Math.max(halfGrowth, Math.floor(width / 2) - 8)
        for (let shift = 8; shift <= maxInPlaceShift; shift += 8) {
          pushCand(basePos.cx + shift, basePos.cy)
          pushCand(basePos.cx - shift, basePos.cy)
        }
      } else {
        // Non-forced siblings keep their baseline spot if clear, else gently nudge horizontally/vertically
        pushCand(basePos.cx, basePos.cy)
        const stepX = Math.max(24, Math.round(width * 0.45))
        const stepY = height + TAG_GAP_PX
        for (let r = 1; r <= 4; r++) {
          pushCand(basePos.cx - r * stepX, basePos.cy)
          pushCand(basePos.cx + r * stepX, basePos.cy)
          pushCand(basePos.cx, basePos.cy - r * stepY)
          pushCand(basePos.cx, basePos.cy + r * stepY)
          pushCand(basePos.cx - r * stepX, basePos.cy - stepY)
          pushCand(basePos.cx + r * stepX, basePos.cy - stepY)
          pushCand(basePos.cx - r * stepX, basePos.cy + stepY)
          pushCand(basePos.cx + r * stepX, basePos.cy + stepY)
        }
      }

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
        const shiftCost = Math.hypot(cand.cx - basePos.cx, (cand.cy - basePos.cy) * 2)
        const score = penalty + shiftCost
        if (score < bestScore) {
          bestScore = score
          bestCx = cand.cx
          bestCy = cand.cy
          if (penalty === 0 && shiftCost === 0) break
        }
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
      collapsedLabel,
      shortLabel,
      showLeader: displacedDist > 18,
      leaderEndX: borderPt.x,
      leaderEndY: borderPt.y,
    })
  }

  // Return in original item order for React key stability
  return items.map((it) => placedMap.get(it.key)!)
}
