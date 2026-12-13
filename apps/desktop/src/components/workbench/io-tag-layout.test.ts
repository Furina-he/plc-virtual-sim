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
  it('keeps floor and door tags clear of the shaft in a 60px coding preview', () => {
    const placed = layoutNonOverlappingIoTags([
      { key: 'hl_floor_2', anchorX: 644, anchorY: 32, address: 'Q0.6', label: '2F 楼层显示灯', active: true, forced: false },
      { key: 'sq_door_open', anchorX: 630, anchorY: 29, address: 'I0.5', label: '门全开到位开关 SQ5', forced: false },
    ], { width: 1280, height: 60, exclusions: [{ x: 585, y: 0, width: 100, height: 60 }] })
    for (const tag of placed) {
      expect(tag.y + tag.height / 2).toBeLessThanOrEqual(60)
      expect(tag.x + tag.width / 2 < 585 || tag.x - tag.width / 2 > 685).toBe(true)
      expect(tag.showLeader).toBe(true)
    }
    expect(rectsOverlap(placed[0]!, placed[1]!)).toBe(false)
  })

  it('extracts concise hardware designators for low-height compact mode', () => {
    expect(extractCompactIoTagSuffix('启动按钮 SB1', 'I0.0')).toBe('SB1')
    expect(extractCompactIoTagSuffix('停止按钮 SB2', 'I0.1')).toBe('SB2')
    expect(extractCompactIoTagSuffix('清零复位 SB3', 'I0.2')).toBe('SB3')
    expect(extractCompactIoTagSuffix('数码管段 a', 'Q0.0')).toBe('段a')
    expect(extractCompactIoTagSuffix('抽水泵接触器 KM1', 'Q0.0')).toBe('KM1')
    expect(extractCompactIoTagSuffix('水塔高液位探头 S1', 'I0.2')).toBe('S1')
    expect(extractCompactIoTagSuffix('全红应急开关', 'I0.3')).toBe('全红应急')
    expect(extractCompactIoTagSuffix('夜间黄闪开关', 'I0.2')).toBe('夜间黄闪')
    expect(extractCompactIoTagSuffix('传送带电机', 'Q0.1')).toBe('传送带')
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

  it('folds inactive unforced DI tag labels to status dot + address below 220px while keeping active/forced DI & DO labels', () => {
    const items: IoTagLayoutInput[] = [
      { key: 'btn_start', anchorX: 520, anchorY: 138, address: 'I0.0', label: '系统启动 SB1', direction: 'DI', active: true, forced: false },
      { key: 'btn_stop', anchorX: 538, anchorY: 150, address: 'I0.1', label: '系统停止 SB2', direction: 'DI', active: false, forced: false },
      { key: 'btn_night', anchorX: 505, anchorY: 162, address: 'I0.2', label: '夜间黄闪开关', direction: 'DI', active: false, forced: false },
      { key: 'btn_emg', anchorX: 524, anchorY: 174, address: 'I0.3', label: '全红应急开关', direction: 'DI', active: false, forced: true },
      { key: 'ew_lamp', anchorX: 640, anchorY: 72, address: '东西绿', label: 'Q0.2', direction: 'DO', active: true, forced: false },
    ]
    const placed = layoutNonOverlappingIoTags(items, { width: 1280, height: 196 })
    const byKey = new Map(placed.map((p) => [p.key, p]))

    // Active DI keeps concise hardware suffix
    expect(byKey.get('btn_start')?.collapsedLabel).toBe(false)
    expect(byKey.get('btn_start')?.shortLabel).toBe('SB1')
    // Inactive unforced DIs collapse text to status dot + address only
    expect(byKey.get('btn_stop')?.collapsedLabel).toBe(true)
    expect(byKey.get('btn_stop')?.shortLabel).toBe('')
    expect(byKey.get('btn_night')?.collapsedLabel).toBe(true)
    expect(byKey.get('btn_night')?.shortLabel).toBe('')
    expect((byKey.get('btn_night')?.width ?? 999)).toBeLessThan(65)
    // Forced DI keeps ultra-concise label so operator sees what is forced without jumping
    expect(byKey.get('btn_emg')?.collapsedLabel).toBe(false)
    expect(byKey.get('btn_emg')?.shortLabel).toBe('全红')
    // DO keeps label
    expect(byKey.get('ew_lamp')?.collapsedLabel).toBe(false)
    expect(byKey.get('ew_lamp')?.shortLabel).toBe('Q0.2')

    // At >= 220px height, inactive DIs keep their compact labels
    const taller = layoutNonOverlappingIoTags(items, { width: 1280, height: 240 })
    expect(taller.every((p) => !p.collapsedLabel)).toBe(true)
  })

  it('keeps the original click point inside a low-height emergency DI buoy when toggled to forced', () => {
    const baseItems: IoTagLayoutInput[] = [
      { key: 'ew', anchorX: 590, anchorY: 42, address: '东西红', label: 'Q0.0', direction: 'DO', active: true, forced: false },
      { key: 'ns', anchorX: 690, anchorY: 54, address: '南北红', label: 'Q0.3', direction: 'DO', active: true, forced: false },
      { key: 'btn_start', anchorX: 545, anchorY: 146, address: 'I0.0', label: '系统启动 SB1', direction: 'DI', active: false, forced: false },
      { key: 'btn_stop', anchorX: 572, anchorY: 158, address: 'I0.1', label: '系统停止 SB2', direction: 'DI', active: false, forced: false },
      { key: 'btn_night', anchorX: 530, anchorY: 168, address: 'I0.2', label: '夜间黄闪开关', direction: 'DI', active: false, forced: false },
      { key: 'btn_emg', anchorX: 583, anchorY: 184, address: 'I0.3', label: '全红应急开关', direction: 'DI', active: false, forced: false },
    ]
    const viewport = { width: 1280, height: 196, exclusions: [{ x: 0, y: 0, width: 310, height: 42 }] }
    const before = layoutNonOverlappingIoTags(baseItems, viewport)
    const beforeEmg = before.find((p) => p.key === 'btn_emg')!

    const forcedItems = baseItems.map((it) => (it.key === 'btn_emg' ? { ...it, forced: true, active: true } : it))
    const after = layoutNonOverlappingIoTags(forcedItems, viewport)
    const afterEmg = after.find((p) => p.key === 'btn_emg')!

    // Original click center (beforeEmg.x, beforeEmg.y) must remain strictly inside the forced pill
    expect(Math.abs(afterEmg.x - beforeEmg.x)).toBeLessThanOrEqual(afterEmg.width / 2 - 4)
    expect(Math.abs(afterEmg.y - beforeEmg.y)).toBeLessThanOrEqual(afterEmg.height / 2 - 2)
    for (let i = 0; i < after.length; i++) {
      for (let j = i + 1; j < after.length; j++) {
        expect(rectsOverlap(after[i]!, after[j]!)).toBe(false)
      }
    }
  })
})
