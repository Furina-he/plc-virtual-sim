import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  computePediaClippingPlanes,
  DEFAULT_PEDIA_CLIPPING,
  isAnyPediaClippingActive,
  resolveSilkscreenAnisotropy,
  SILKSCREEN_MONO_FONT,
  SILKSCREEN_SANS_FONT,
} from '../index'

describe('R8c 3D Device Pedia XYZ clipping planes & offline silkscreen helpers', () => {
  it('returns zero clipping planes when all axes are disabled', () => {
    expect(isAnyPediaClippingActive(DEFAULT_PEDIA_CLIPPING)).toBe(false)
    expect(computePediaClippingPlanes(DEFAULT_PEDIA_CLIPPING)).toHaveLength(0)
  })

  it('builds exact world-space clipping planes for X, Y, Z with flip inversion', () => {
    const cfg = {
      x: { enabled: true, positionPct: 0, flipped: false },
      y: { enabled: true, positionPct: 50, flipped: true },
      z: { enabled: false, positionPct: -25, flipped: false },
    }
    expect(isAnyPediaClippingActive(cfg)).toBe(true)
    const planes = computePediaClippingPlanes(cfg, [0.1, 0.2, 0.15])
    expect(planes).toHaveLength(2)

    // X axis unflipped at 0%: keeps x <= 0
    const planeX = planes[0]!
    expect(planeX.normal.toArray()).toEqual([-1, 0, 0])
    expect(planeX.constant).toBeCloseTo(0, 6)
    expect(planeX.distanceToPoint(new THREE.Vector3(-0.05, 0, 0))).toBeGreaterThan(0)
    expect(planeX.distanceToPoint(new THREE.Vector3(0.05, 0, 0))).toBeLessThan(0)

    // Y axis flipped at +50%: keeps y >= 0.5 * (0.2 * 1.04) = 0.104
    const planeY = planes[1]!
    expect(planeY.normal.toArray()).toEqual([0, 1, 0])
    expect(planeY.constant).toBeCloseTo(-0.104, 5)
    expect(planeY.distanceToPoint(new THREE.Vector3(0, 0.15, 0))).toBeGreaterThan(0)
    expect(planeY.distanceToPoint(new THREE.Vector3(0, 0.05, 0))).toBeLessThan(0)
  })

  it('clamps silkscreen anisotropy safely into [1, 8] and references offline bundled fonts', () => {
    expect(resolveSilkscreenAnisotropy(undefined)).toBe(4)
    expect(resolveSilkscreenAnisotropy(Number.NaN)).toBe(4)
    expect(resolveSilkscreenAnisotropy(0)).toBe(1)
    expect(resolveSilkscreenAnisotropy(6)).toBe(6)
    expect(resolveSilkscreenAnisotropy(16)).toBe(8)
    expect(SILKSCREEN_MONO_FONT).toContain('JetBrains Mono Variable')
    expect(SILKSCREEN_SANS_FONT).toContain('Noto Sans SC Variable')
  })
})
