import type * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer/decoder'

export interface SemanticAnchorIndex {
  readonly terminals: ReadonlyMap<string, THREE.Object3D>
  readonly mounts: ReadonlyMap<string, THREE.Object3D>
  readonly pivots: ReadonlyMap<string, THREE.Object3D>
  readonly parts: ReadonlyMap<string, THREE.Object3D>
  readonly emitters: ReadonlyMap<string, THREE.Object3D>
}

export interface LoadedGlbAsset {
  readonly root: THREE.Group
  readonly anchors: SemanticAnchorIndex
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

let sharedLoader: GLTFLoader | null = null

async function getLoader(): Promise<GLTFLoader> {
  if (!sharedLoader) {
    await MeshoptDecoder.ready
    sharedLoader = new GLTFLoader()
    sharedLoader.setMeshoptDecoder(MeshoptDecoder)
  }
  return sharedLoader
}

/**
 * Loads a compressed `.glb` asset with Meshopt decoding and indexes its semantic
 * `TERM__*` / `MOUNT__DIN35` / `PIVOT__*` / `PART__*` / `EMIT__*` nodes.
 */
export async function loadGlbAssetWithAnchors(url: string): Promise<LoadedGlbAsset> {
  const loader = await getLoader()
  const gltf = await loader.loadAsync(url)
  const anchors = extractSemanticAnchors(gltf.scene)
  return {
    root: gltf.scene,
    anchors,
  }
}
