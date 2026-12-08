import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer/decoder'

export interface SemanticAnchorIndex {
  readonly terminals: ReadonlyMap<string, THREE.Object3D>
  readonly mounts: ReadonlyMap<string, THREE.Object3D>
  readonly pivots: ReadonlyMap<string, THREE.Object3D>
  readonly parts: ReadonlyMap<string, THREE.Object3D>
  readonly emitters: ReadonlyMap<string, THREE.Object3D>
}

export interface LoadedGlbAsset {
  readonly url: string
  readonly root: THREE.Group
  readonly anchors: SemanticAnchorIndex
  readonly triangleCount: number
  readonly byteLength: number
  readonly loadDurationMs: number
  dispose(): void
}

export class AssetCorruptedError extends Error {
  readonly code = 'asset_corrupted' as const
  readonly assetPath: string
  readonly detail: string

  constructor(assetPath: string, detail: string) {
    super(`asset_corrupted: ${assetPath} (${detail})`)
    this.name = 'AssetCorruptedError'
    this.assetPath = assetPath
    this.detail = detail
  }
}

export interface LoadGlbOptions {
  readonly signal?: AbortSignal
  readonly onProgress?: (loadedBytes: number, totalBytes: number) => void
  readonly bypassCache?: boolean
}

export function extractSemanticAnchors(root: THREE.Object3D): SemanticAnchorIndex {
  const terminals = new Map<string, THREE.Object3D>()
  const mounts = new Map<string, THREE.Object3D>()
  const pivots = new Map<string, THREE.Object3D>()
  const parts = new Map<string, THREE.Object3D>()
  const emitters = new Map<string, THREE.Object3D>()

  root.traverse((obj) => {
    const name = obj.name.trim()
    if (!name) return
    if (name.startsWith('TERM__')) {
      terminals.set(name, obj)
    } else if (name.startsWith('MOUNT__DIN35')) {
      mounts.set(name, obj)
    } else if (name.startsWith('PIVOT__')) {
      pivots.set(name, obj)
    } else if (name.startsWith('PART__')) {
      parts.set(name, obj)
    } else if (name.startsWith('EMIT__')) {
      emitters.set(name, obj)
    }
  })

  return { terminals, mounts, pivots, parts, emitters }
}

export function countObjectTriangles(root: THREE.Object3D): number {
  let total = 0
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return
    const geo = obj.geometry
    if (!geo) return
    const index = geo.getIndex()
    const pos = geo.getAttribute('position')
    const verts = index ? index.count : pos ? pos.count : 0
    total += Math.floor(verts / 3)
  })
  return total
}

/**
 * Clones a loaded Object3D subtree with independent materials (so X-ray opacity,
 * emissive highlights and animations never leak across cached instances) while
 * preserving intra-asset material sharing (preventing 40x redundant shader/uniform
 * state switches on multi-part CAD assemblies) and sharing immutable BufferGeometries.
 */
function cloneWithIndependentMaterials(source: THREE.Group): THREE.Group {
  const clone = source.clone(true)
  const clonedMaterials = new Map<THREE.Material, THREE.Material>()
  const cloneMat = (m: THREE.Material): THREE.Material => {
    let copy = clonedMaterials.get(m)
    if (!copy) {
      copy = m.clone()
      clonedMaterials.set(m, copy)
    }
    return copy
  }
  clone.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material) {
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map(cloneMat)
      } else {
        obj.material = cloneMat(obj.material)
      }
    }
  })
  return clone
}

/**
 * Releases GPU resources owned by a scene subtree.
 * When `disposeGeometries` is false (default for cached template clones), only
 * per-instance cloned materials are disposed while shared template geometries stay valid.
 */
export function disposeObject3DResources(
  root: THREE.Object3D,
  options: { readonly disposeGeometries?: boolean; readonly disposeTextures?: boolean } = {},
): void {
  const disposeGeos = options.disposeGeometries ?? false
  const disposeTex = options.disposeTextures ?? false
  const visitedGeos = new Set<THREE.BufferGeometry>()
  const visitedMats = new Set<THREE.Material>()

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return
    if (disposeGeos && obj.geometry && !visitedGeos.has(obj.geometry)) {
      visitedGeos.add(obj.geometry)
      obj.geometry.dispose()
    }
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
    for (const mat of mats) {
      if (visitedMats.has(mat)) continue
      visitedMats.add(mat)
      if (disposeTex) {
        for (const value of Object.values(mat)) {
          if (value instanceof THREE.Texture) {
            value.dispose()
          }
        }
      }
      mat.dispose()
    }
  })
}

let sharedLoader: GLTFLoader | null = null

async function getLoader(): Promise<GLTFLoader> {
  if (!sharedLoader) {
    await MeshoptDecoder.ready
    sharedLoader = new GLTFLoader()
    sharedLoader.setMeshoptDecoder(MeshoptDecoder)
  }
  return sharedLoader
}

interface CachedGlbTemplate {
  readonly scene: THREE.Group
  readonly triangleCount: number
  readonly byteLength: number
}

interface SharedInflightGlbLoad {
  readonly promise: Promise<CachedGlbTemplate>
  readonly listeners: Set<(loadedBytes: number, totalBytes: number) => void>
}

const MAX_CACHED_TEMPLATES = 72
const templateCache = new Map<string, CachedGlbTemplate>()
const inflightLoads = new Map<string, SharedInflightGlbLoad>()

// Interactive foreground priority gate so background `preloadGlbAssets` Meshopt
// decoding never contends with user-initiated device switches on low-end CPUs.
let activeInteractiveLoads = 0
let interactiveQuietUntilMs = 0
const interactiveIdleWaiters = new Set<() => void>()

function flushInteractiveIdleWaiters(): void {
  if (activeInteractiveLoads > 0) return
  for (const resolve of interactiveIdleWaiters) {
    resolve()
  }
  interactiveIdleWaiters.clear()
}

/**
 * Signals foreground interactive 3D browsing activity so background `preloadGlbAssets`
 * defers new main-thread Meshopt decodes until browsing pauses.
 */
export function notifyInteractiveGlbActivity(quietWindowMs = 320): void {
  interactiveQuietUntilMs = Math.max(interactiveQuietUntilMs, performance.now() + quietWindowMs)
}

async function waitForInteractiveQuiet(signal?: AbortSignal): Promise<boolean> {
  while (!signal?.aborted) {
    if (activeInteractiveLoads > 0) {
      await new Promise<void>((resolve) => {
        const onDone = (): void => {
          signal?.removeEventListener('abort', onAbort)
          resolve()
        }
        const onAbort = (): void => {
          interactiveIdleWaiters.delete(onDone)
          resolve()
        }
        interactiveIdleWaiters.add(onDone)
        signal?.addEventListener('abort', onAbort, { once: true })
      })
      continue
    }

    const remainingMs = interactiveQuietUntilMs - performance.now()
    if (remainingMs > 2) {
      await new Promise<void>((resolve) => {
        const onAbort = (): void => {
          clearTimeout(timer)
          resolve()
        }
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', onAbort)
          resolve()
        }, Math.min(remainingMs, 120))
        signal?.addEventListener('abort', onAbort, { once: true })
      })
      continue
    }

    return true
  }
  return false
}

function awaitWithCallerSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'))
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
}

function touchCacheEntry(url: string, entry: CachedGlbTemplate): void {
  templateCache.delete(url)
  templateCache.set(url, entry)
  if (templateCache.size > MAX_CACHED_TEMPLATES) {
    const oldestKey = templateCache.keys().next().value
    if (oldestKey !== undefined) {
      const oldest = templateCache.get(oldestKey)
      templateCache.delete(oldestKey)
      if (oldest) {
        disposeObject3DResources(oldest.scene, { disposeGeometries: true, disposeTextures: true })
      }
    }
  }
}

export function clearGlbAssetCache(): void {
  for (const entry of templateCache.values()) {
    disposeObject3DResources(entry.scene, { disposeGeometries: true, disposeTextures: true })
  }
  templateCache.clear()
  inflightLoads.clear()
  interactiveQuietUntilMs = 0
}

export function getGlbCacheStats(): { readonly cachedUrls: number } {
  return { cachedUrls: templateCache.size }
}

/**
 * Returns `true` when `url`'s decoded GLTF template is already resident in the in-memory LRU cache.
 */
export function isGlbAssetCached(url: string): boolean {
  return templateCache.has(url)
}

/**
 * Synchronously clones an already-cached GLTF template with independent per-instance materials
 * and shared immutable geometries, avoiding extra microtask ticks and loading-spinner flashes
 * on interactive catalog switches (`feature-device-pedia.md` AC-3).
 */
export function cloneCachedGlbAssetSync(url: string): LoadedGlbAsset | null {
  const cached = templateCache.get(url)
  if (!cached) return null
  const startMs = performance.now()
  notifyInteractiveGlbActivity(320)
  touchCacheEntry(url, cached)
  const root = cloneWithIndependentMaterials(cached.scene)
  const anchors = extractSemanticAnchors(root)
  return {
    url,
    root,
    anchors,
    triangleCount: cached.triangleCount,
    byteLength: cached.byteLength,
    loadDurationMs: performance.now() - startMs,
    dispose: () => disposeObject3DResources(root, { disposeGeometries: false }),
  }
}

async function fetchGlbBytes(
  url: string,
  options: LoadGlbOptions,
): Promise<ArrayBuffer> {
  let response: Response
  try {
    response = await fetch(url, {
      signal: options.signal,
      cache: options.bypassCache ? 'no-store' : 'force-cache',
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err
    }
    throw new AssetCorruptedError(url, err instanceof Error ? err.message : String(err))
  }

  if (!response.ok) {
    throw new AssetCorruptedError(url, `HTTP ${response.status}`)
  }

  const totalBytes = Number(response.headers.get('content-length') ?? 0)
  if (!response.body || !options.onProgress) {
    const buf = await response.arrayBuffer()
    options.onProgress?.(buf.byteLength, totalBytes || buf.byteLength)
    return buf
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (options.signal?.aborted) {
      await reader.cancel().catch(() => {})
      throw new DOMException('Aborted', 'AbortError')
    }
    if (value) {
      chunks.push(value)
      loaded += value.byteLength
      options.onProgress(loaded, totalBytes || loaded)
    }
  }

  const merged = new Uint8Array(loaded)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged.buffer
}

async function parseGlbBuffer(url: string, buffer: ArrayBuffer): Promise<GLTF> {
  // Validate GLB magic header ("glTF" = 0x46546C67)
  if (buffer.byteLength < 12) {
    throw new AssetCorruptedError(url, 'file truncated (< 12 bytes)')
  }
  const view = new DataView(buffer)
  if (view.getUint32(0, true) !== 0x46546c67) {
    throw new AssetCorruptedError(url, 'invalid GLB magic header')
  }

  const loader = await getLoader()
  return new Promise<GLTF>((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      (gltf) => resolve(gltf),
      (err) => {
        reject(new AssetCorruptedError(url, err instanceof Error ? err.message : String(err)))
      },
    )
  })
}

/**
 * Loads a compressed `.glb` asset with Meshopt decoding, request cancellation,
 * LRU template caching (enabling p95 <= 300ms offline switching), progress telemetry,
 * structured `asset_corrupted` error reporting, and semantic anchor indexing.
 */
export async function loadGlbAssetWithAnchors(
  url: string,
  options: LoadGlbOptions = {},
): Promise<LoadedGlbAsset> {
  const startMs = performance.now()
  if (options.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }

  if (!options.bypassCache) {
    const cached = templateCache.get(url)
    if (cached) {
      notifyInteractiveGlbActivity(320)
      touchCacheEntry(url, cached)
      options.onProgress?.(cached.byteLength, cached.byteLength)
      const root = cloneWithIndependentMaterials(cached.scene)
      const anchors = extractSemanticAnchors(root)
      return {
        url,
        root,
        anchors,
        triangleCount: cached.triangleCount,
        byteLength: cached.byteLength,
        loadDurationMs: performance.now() - startMs,
        dispose: () => disposeObject3DResources(root, { disposeGeometries: false }),
      }
    }
  }

  let template: CachedGlbTemplate
  activeInteractiveLoads += 1
  try {
    if (options.bypassCache) {
      const buffer = await fetchGlbBytes(url, options)
      if (options.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError')
      }
      const gltf = await parseGlbBuffer(url, buffer)
      if (options.signal?.aborted) {
        disposeObject3DResources(gltf.scene, { disposeGeometries: true, disposeTextures: true })
        throw new DOMException('Aborted', 'AbortError')
      }
      template = {
        scene: gltf.scene,
        triangleCount: countObjectTriangles(gltf.scene),
        byteLength: buffer.byteLength,
      }
    } else {
      let entry = inflightLoads.get(url)
      if (!entry) {
        const listeners = new Set<(loadedBytes: number, totalBytes: number) => void>()
        const sharedPromise = (async (): Promise<CachedGlbTemplate> => {
          // Shared cached fetch intentionally omits per-caller AbortSignal so a React StrictMode
          // cleanup or rapid double-mount on caller #1 never poisons caller #2 with AbortError.
          const buffer = await fetchGlbBytes(url, {
            bypassCache: false,
            onProgress: (loadedBytes, totalBytes) => {
              for (const listener of listeners) {
                listener(loadedBytes, totalBytes)
              }
            },
          })
          const gltf = await parseGlbBuffer(url, buffer)
          const cachedTemplate: CachedGlbTemplate = {
            scene: gltf.scene,
            triangleCount: countObjectTriangles(gltf.scene),
            byteLength: buffer.byteLength,
          }
          touchCacheEntry(url, cachedTemplate)
          return cachedTemplate
        })()

        entry = { promise: sharedPromise, listeners }
        inflightLoads.set(url, entry)
        void sharedPromise
          .finally(() => {
            if (inflightLoads.get(url) === entry) {
              inflightLoads.delete(url)
            }
            listeners.clear()
          })
          .catch(() => {
            // Prevent unhandled rejection when all callers aborted before settlement
          })
      }

      if (options.onProgress) {
        entry.listeners.add(options.onProgress)
      }
      try {
        template = await awaitWithCallerSignal(entry.promise, options.signal)
      } finally {
        if (options.onProgress) {
          entry.listeners.delete(options.onProgress)
        }
      }
    }
  } finally {
    activeInteractiveLoads = Math.max(0, activeInteractiveLoads - 1)
    flushInteractiveIdleWaiters()
  }

  if (options.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }

  const root = cloneWithIndependentMaterials(template.scene)
  const anchors = extractSemanticAnchors(root)
  return {
    url,
    root,
    anchors,
    triangleCount: template.triangleCount,
    byteLength: template.byteLength,
    loadDurationMs: performance.now() - startMs,
    dispose: () =>
      disposeObject3DResources(root, {
        disposeGeometries: options.bypassCache === true,
      }),
  }
}

/**
 * Pre-warms a list of local `.glb` URLs in background idle time by overlapping
 * byte fetches with sequential Meshopt decoding so UI stays responsive while
 * ensuring instant offline switching across all 38 pedia models.
 */
export async function preloadGlbAssets(
  urls: readonly string[],
  signal?: AbortSignal,
): Promise<void> {
  const pending = urls.filter((url) => !templateCache.has(url) && !inflightLoads.has(url))
  if (pending.length === 0) return

  // Pipeline up to 4 concurrent byte fetches while decoding sequentially with cooperative
  // time-slicing (only yielding once a ~12ms budget is spent, avoiding Windows' 15.6ms
  // setTimeout(0) tax between every single tiny offline .glb).
  const PREFETCH_WINDOW = 4
  const prefetched = new Map<number, Promise<ArrayBuffer>>()
  const enqueueFetch = (idx: number): void => {
    if (idx >= pending.length || prefetched.has(idx) || signal?.aborted) return
    const targetUrl = pending[idx]!
    if (templateCache.has(targetUrl) || inflightLoads.has(targetUrl)) return
    prefetched.set(
      idx,
      fetchGlbBytes(targetUrl, { signal }).catch(() => new ArrayBuffer(0)),
    )
  }

  for (let k = 0; k < Math.min(PREFETCH_WINDOW, pending.length); k++) {
    enqueueFetch(k)
  }

  let sliceStartMs = performance.now()
  for (let i = 0; i < pending.length; i++) {
    const url = pending[i]!
    const currentFetch = prefetched.get(i)
    prefetched.delete(i)
    enqueueFetch(i + PREFETCH_WINDOW)

    if (!(await waitForInteractiveQuiet(signal))) return
    if (templateCache.has(url) || inflightLoads.has(url)) continue
    try {
      const buffer = await (
        currentFetch ?? fetchGlbBytes(url, { signal }).catch(() => new ArrayBuffer(0))
      )
      if (!buffer || buffer.byteLength === 0 || signal?.aborted) continue
      if (!(await waitForInteractiveQuiet(signal))) return
      if (templateCache.has(url) || inflightLoads.has(url)) continue
      const gltf = await parseGlbBuffer(url, buffer)
      if (signal?.aborted) return
      const triangleCount = countObjectTriangles(gltf.scene)
      touchCacheEntry(url, {
        scene: gltf.scene,
        triangleCount,
        byteLength: buffer.byteLength,
      })
    } catch {
      // Non-fatal warmup failure; interactive load will report asset_corrupted cleanly
    }
    if (signal?.aborted) return
    if (performance.now() - sliceStartMs >= 12) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      sliceStartMs = performance.now()
    }
  }
}
