import { describe, expect, it } from 'vitest'
import {
  extractCompactIoTagSuffix,
  layoutNonOverlappingIoTags,
  type IoTagLayoutInput,
} from './io-tag-layout'

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  const ox = Math.min(a.x + a.width / 2, b.x + b.width / 2) - Math.max(a.x - a.width / 2, b.x - b.width / 2)
  const oy = Math.min(a.y + a.height / 2, b.y + b.height / 2) - Math.max(a.y - a.height / 2, b.y - b.height / 2)
  return ox > 0 && oy > 0
}

describe('layoutNonOverlappingIoTags (plc_coding & standard 3D I/O tags)', () => {
  it('extracts concise hardware designators for low-height compact mode', () => {
    expect(extractCompactIoTagSuffix('启动按钮 SB1', 'I0.0')).toBe('SB1')
    expect(extractCompactIoTagSuffix('停止按钮 SB2', 'I0.1')).toBe('SB2')
    expect(extractCompactIoTagSuffix('清零复位 SB3', 'I0.2')).toBe('SB3')
    expect(extractCompactIoTagSuffix('数码管段 a', 'Q0.0')).toBe('段a')
    expect(extractCompactIoTagSuffix('抽水泵接触器 KM1', 'Q0.0')).toBe('KM1')
    expect(extractCompactIoTagSuffix('水塔高液位探头 S1', 'I0.2')).toBe('S1')
  })

  it('produces zero pairwise overlap in tight low-height plc_coding strip (1278x212) and clears top-left capsule', () => {
    // Reproduces A-01 tightly clustered button + 7-segment projected anchors in coding strip
    const items: IoTagLayoutInput[] = [
      { key: 'btn_start', anchorX: 548, anchorY: 132, address: 'I0.0', label: '启动按钮 SB1', forced: false },
      { key: 'btn_stop', anchorX: 562, anchorY: 124, address: 'I0.1', label: '停止按钮 SB2', forced: false },
      { key: 'btn_reset', anchorX: 576, anchorY: 118, address: 'I0.2', label: '清零复位 SB3', forced: false },
      { key: 'seg_a', anchorX: 642, anchorY: 66, address: 'Q0.0', label: '数码管段 a', forced: false },
    ]
    const exclusion = { x: 0, y: 0, width: 290, height: 42 }
    const placed = layoutNonOverlappingIoTags(items, {
      width: 1278,
      height: 212,
      exclusions: [exclusion],
    })

    expect(placed).toHaveLength(4)
    expect(placed.every((p) => p.compact)).toBe(true)

    for (let i = 0; i < placed.length; i++) {
      const a = placed[i]!
      expect(a.x - a.width / 2).toBeGreaterThanOrEqual(4)
      expect(a.x + a.width / 2).toBeLessThanOrEqual(1274)
      expect(a.y - a.height / 2).toBeGreaterThanOrEqual(4)
      expect(a.y + a.height / 2).toBeLessThanOrEqual(208)

      // Must not overlap top-left status capsule
      expect(
        rectsOverlap(a, {
          x: exclusion.x + exclusion.width / 2,
          y: exclusion.y + exclusion.height / 2,
          width: exclusion.width,
          height: exclusion.height,
        }),
      ).toBe(false)

      for (let j = i + 1; j < placed.length; j++) {
        expect(rectsOverlap(a, placed[j]!)).toBe(false)
      }
    }
  })

  it('keeps full Chinese labels in standard-height viewports (1018x581) without overlapping clustered tags', () => {
    const items: IoTagLayoutInput[] = [
      { key: 'sb1', anchorX: 190, anchorY: 360, address: 'I0.0', label: '自动启泵控制 SB1', forced: false },
      { key: 'sb2', anchorX: 205, anchorY: 375, address: 'I0.1', label: '系统停机 SB2', forced: false },
      { key: 's4', anchorX: 255, anchorY: 345, address: 'I0.5', label: '水池低液位探头 S4', forced: false },
      { key: 's3', anchorX: 245, anchorY: 280, address: 'I0.4', label: '水池高液位探头 S3', forced: false },
      { key: 'km1', anchorX: 400, anchorY: 310, address: 'Q0.0', label: '抽水泵接触器 KM1', forced: false },
    ]
    const placed = layoutNonOverlappingIoTags(items, { width: 1018, height: 581 })

    expect(placed.every((p) => !p.compact)).toBe(true)
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        expect(rectsOverlap(placed[i]!, placed[j]!)).toBe(false)
      }
    }
  })
})
