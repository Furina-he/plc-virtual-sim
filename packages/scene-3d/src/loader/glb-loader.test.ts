import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearGlbAssetCache,
  getGlbCacheStats,
  loadGlbAssetWithAnchors,
  notifyInteractiveGlbActivity,
  preloadGlbAssets,
} from './glb-loader'

/** Builds a minimal valid binary glTF 2.0 (.glb) buffer containing one empty scene. */
function makeMinimalGlbBuffer(): ArrayBuffer {
  const jsonText = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'TERM__1' }],
  })
  const encoder = new TextEncoder()
  const rawJson = encoder.encode(jsonText)
  const paddedJsonLen = Math.ceil(rawJson.byteLength / 4) * 4
  const jsonBytes = new Uint8Array(paddedJsonLen)
  jsonBytes.fill(0x20)
  jsonBytes.set(rawJson)

  const totalLen = 12 + 8 + paddedJsonLen
  const buf = new ArrayBuffer(totalLen)
  const view = new DataView(buf)
  view.setUint32(0, 0x46546c67, true) // "glTF"
  view.setUint32(4, 2, true) // version 2
  view.setUint32(8, totalLen, true)
  view.setUint32(12, paddedJsonLen, true)
  view.setUint32(16, 0x4e4f534a, true) // "JSON"
  new Uint8Array(buf, 20).set(jsonBytes)
  return buf
}

describe('GLB loader shared inflight StrictMode resilience', () => {
  afterEach(() => {
    clearGlbAssetCache()
    vi.unstubAllGlobals()
  })

  it('aborting caller #1 does not poison shared inflight fetch for caller #2 (prevents dev 5% stall)', async () => {
    const glbBytes = makeMinimalGlbBuffer()
    let resolveFetch!: (res: Response) => void
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve
        }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const ctrl1 = new AbortController()
    const ctrl2 = new AbortController()

    const load1 = loadGlbAssetWithAnchors('/assets/models/test-breaker.glb', {
      signal: ctrl1.signal,
    })
    const load2 = loadGlbAssetWithAnchors('/assets/models/test-breaker.glb', {
      signal: ctrl2.signal,
    })

    // Simulate React StrictMode immediate unmount of mount #1 while mount #2 stays active
    ctrl1.abort()
    await expect(load1).rejects.toMatchObject({ name: 'AbortError' })

    // Shared fetch must still resolve cleanly for mount #2
    resolveFetch(
      new Response(glbBytes, {
        status: 200,
        headers: { 'content-length': String(glbBytes.byteLength) },
      }),
    )

    const asset2 = await load2
    expect(asset2.anchors.terminals.has('TERM__1')).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    asset2.dispose()
  })

  it('background preloadGlbAssets yields during interactive activity and resumes cleanly once quiet', async () => {
    const glbBytes = makeMinimalGlbBuffer()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () =>
        new Response(glbBytes, {
          status: 200,
          headers: { 'content-length': String(glbBytes.byteLength) },
        }),
      ),
    )

    notifyInteractiveGlbActivity(120)
    const preloadPromise = preloadGlbAssets([
      '/assets/models/bg-1.glb',
      '/assets/models/bg-2.glb',
    ])

    // During active interactive quiet window, background preload must not decode into cache yet
    await new Promise((r) => setTimeout(r, 35))
    expect(getGlbCacheStats().cachedUrls).toBe(0)

    // Once quiet window elapses, background preload completes cleanly
    await preloadPromise
    expect(getGlbCacheStats().cachedUrls).toBe(2)
  })
})
