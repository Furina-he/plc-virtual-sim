import * as THREE from 'three'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

export interface OfflinePmremHandle {
  readonly texture: THREE.Texture
  readonly source: 'hdr' | 'room-fallback'
  dispose(): void
}

const cachedHdrBuffers = new Map<string, ArrayBuffer>()

/**
 * Generates an offline PMREM environment map for metallic DIN rails, copper terminals
 * and CAD housings without ever touching external networks.
 * Loads a bundled CC0 `.hdr` file (Poly Haven `studio_small_09_1k.hdr`) when available,
 * and falls back cleanly to Three.js procedural `RoomEnvironment` if unavailable.
 */
export async function createOfflinePmremEnvironment(
  renderer: THREE.WebGLRenderer,
  options: {
    readonly hdrUrl?: string
    readonly signal?: AbortSignal
  } = {},
): Promise<OfflinePmremHandle> {
  const pmrem = new THREE.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()

  const buildFallback = (): OfflinePmremHandle => {
    const envScene = new RoomEnvironment()
    const target = pmrem.fromScene(envScene, 0.04)
    envScene.dispose()
    pmrem.dispose()
    return {
      texture: target.texture,
      source: 'room-fallback',
      dispose: () => target.dispose(),
    }
  }

  if (!options.hdrUrl) {
    return buildFallback()
  }

  try {
    let hdrBuffer = cachedHdrBuffers.get(options.hdrUrl)
    if (!hdrBuffer) {
      const response = await fetch(options.hdrUrl, {
        signal: options.signal,
        cache: 'force-cache',
      })
      if (!response.ok) {
        throw new Error(`hdr_http_${response.status}`)
      }
      hdrBuffer = await response.arrayBuffer()
      cachedHdrBuffers.set(options.hdrUrl, hdrBuffer)
    }

    if (options.signal?.aborted) {
      pmrem.dispose()
      throw new DOMException('Aborted', 'AbortError')
    }

    const loader = new HDRLoader()
    const parsed = loader.parse(hdrBuffer.slice(0))
    const dataTex = new THREE.DataTexture(
      parsed.data,
      parsed.width,
      parsed.height,
      THREE.RGBAFormat,
      parsed.type,
    )
    dataTex.mapping = THREE.EquirectangularReflectionMapping
    dataTex.minFilter = THREE.LinearFilter
    dataTex.magFilter = THREE.LinearFilter
    dataTex.generateMipmaps = false
    dataTex.needsUpdate = true

    const target = pmrem.fromEquirectangular(dataTex)
    dataTex.dispose()
    pmrem.dispose()

    return {
      texture: target.texture,
      source: 'hdr',
      dispose: () => target.dispose(),
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      pmrem.dispose()
      throw err
    }
    return buildFallback()
  }
}
