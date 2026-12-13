import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  computePediaClippingPlanes,
  DEFAULT_PEDIA_CLIPPING,
  isAnyPediaClippingActive,
  resolveSilkscreenAnisotropy,
  SILKSCREEN_MONO_FONT,
  SILKSCREEN_SANS_FONT,
  type PediaClippingConfig,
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

  it('R8 review P3-1: double-click / resetView clears active clipping planes and notifies onClippingChange', async () => {
    const { mountDevicePediaViewport } = await import('./device-pedia-viewport')
    const domListeners = new Map<string, Set<() => void>>()
    const fakeCanvas = {
      style: {},
      addEventListener: (type: string, fn: () => void) => {
        let s = domListeners.get(type)
        if (!s) {
          s = new Set()
          domListeners.set(type, s)
        }
        s.add(fn)
      },
      removeEventListener: (type: string, fn: () => void) => {
        domListeners.get(type)?.delete(fn)
      },
      setPointerCapture: () => {},
    } as unknown as HTMLCanvasElement

    const fakeRenderer = {
      domElement: fakeCanvas,
      localClippingEnabled: false,
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
      outputColorSpace: THREE.SRGBColorSpace,
      shadowMap: { enabled: false, type: THREE.BasicShadowMap },
      setPixelRatio: () => {},
      setSize: () => {},
      render: () => {},
      dispose: () => {},
    } as unknown as THREE.WebGLRenderer

    const prevRO = globalThis.ResizeObserver
    const prevWin = globalThis.window
    const prevRaf = globalThis.requestAnimationFrame
    const prevCancelRaf = globalThis.cancelAnimationFrame
    globalThis.ResizeObserver = class {
      observe() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    globalThis.window = {
      devicePixelRatio: 1,
      addEventListener: () => {},
      removeEventListener: () => {},
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    } as unknown as Window & typeof globalThis
    globalThis.requestAnimationFrame = () => 1
    globalThis.cancelAnimationFrame = () => {}

    try {
      const clippingUpdates: PediaClippingConfig[] = []
      const container = {
        clientWidth: 800,
        clientHeight: 600,
        innerHTML: '',
        appendChild: () => fakeCanvas,
      } as unknown as HTMLElement

      const vp = mountDevicePediaViewport({
        container,
        createRenderer: () => fakeRenderer,
        onClippingChange: (cfg) => clippingUpdates.push(cfg),
      })
      expect(vp.webglAvailable).toBe(true)
      expect(fakeRenderer.shadowMap.type).toBe(THREE.PCFShadowMap)

      vp.setClipping({
        x: { enabled: true, positionPct: 10, flipped: false },
        y: { enabled: false, positionPct: 0, flipped: false },
        z: { enabled: false, positionPct: 0, flipped: false },
      })

      // Fire double-click on canvas -> must clear clipping AND notify React toolbar callback
      for (const fn of domListeners.get('dblclick') ?? []) {
        fn()
      }

      expect(clippingUpdates).toHaveLength(1)
      expect(clippingUpdates[0]).toEqual(DEFAULT_PEDIA_CLIPPING)
      expect(isAnyPediaClippingActive(clippingUpdates[0]!)).toBe(false)
      vp.dispose()
    } finally {
      globalThis.ResizeObserver = prevRO
      globalThis.window = prevWin
      globalThis.requestAnimationFrame = prevRaf
      globalThis.cancelAnimationFrame = prevCancelRaf
    }
  })
})
