import * as THREE from 'three'
import { clamp, type Vec3 } from '@plc-sim/core'
import { createOfflinePmremEnvironment, type OfflinePmremHandle } from '../lighting/offline-pmrem'
import {
  AssetCorruptedError,
  loadGlbAssetWithAnchors,
  type LoadedGlbAsset,
} from '../loader/glb-loader'
import type { ViewportTheme } from './training-room-viewport'

export interface PediaExplosionPartSpec {
  readonly nodeName: string
  readonly depth: number
  readonly label: string
  readonly explodeOffset: Vec3
}

export interface PediaTerminalSpec {
  readonly anchorName: string
  readonly terminalId: string
  readonly label: string
}

export interface PediaLoadRequest {
  readonly deviceId: string
  readonly modelUrl: string
  readonly supportsExplosion: boolean
  readonly explosionParts: readonly PediaExplosionPartSpec[]
  readonly terminals: readonly PediaTerminalSpec[]
  readonly bypassCache?: boolean
}

export interface PediaLoadStatus {
  readonly state: 'idle' | 'loading' | 'ready' | 'corrupted'
  readonly deviceId: string | null
  readonly progress: number
  readonly triangleCount: number
  readonly loadDurationMs: number
  readonly actualExplosionPartCount: number
  readonly terminalAnchorCount: number
  readonly pivotCount: number
  readonly errorCode?: 'asset_corrupted'
  readonly errorDetail?: string
}

export interface ProjectedPediaLabel {
  readonly id: string
  readonly kind: 'part' | 'terminal'
  readonly text: string
  readonly subtext?: string
  readonly anchorX: number
  readonly anchorY: number
  readonly labelX: number
  readonly labelY: number
  readonly visible: boolean
}

export interface DevicePediaViewportOptions {
  readonly container: HTMLElement
  readonly envHdrUrl?: string
  readonly theme?: ViewportTheme
  readonly onLoadStatus?: (status: PediaLoadStatus) => void
  readonly onOverlayUpdate?: (labels: readonly ProjectedPediaLabel[]) => void
}

export interface DevicePediaViewportHandle {
  readonly webglAvailable: boolean
  loadDevice(req: PediaLoadRequest): Promise<void>
  clearDevice(): void
  setExplosion(ratio: number): void
  setXray(enabled: boolean): void
  setShowTerminals(enabled: boolean): void
  setActionPreview(active: boolean): void
  setTheme(theme: ViewportTheme): void
  resetView(): void
  dispose(): void
}

interface OriginalMaterialState {
  readonly transparent: boolean
  readonly opacity: number
  readonly depthWrite: boolean
}

interface PartRuntimeEntry {
  readonly spec: PediaExplosionPartSpec
  readonly node: THREE.Object3D
  readonly restPosition: THREE.Vector3
  readonly localCenter: THREE.Vector3
}

interface PivotRuntimeEntry {
  readonly name: string
  readonly node: THREE.Object3D
  readonly restPosition: THREE.Vector3
  readonly restRotation: THREE.Euler
}

interface PreparedPediaStageEntry {
  readonly cacheKey: string
  readonly asset: LoadedGlbAsset
  readonly wrapper: THREE.Group
  readonly halfH: number
  readonly partEntries: PartRuntimeEntry[]
  readonly pivotEntries: PivotRuntimeEntry[]
  readonly emitterOrbs: THREE.Mesh[]
  readonly materialOriginals: Map<THREE.Material, OriginalMaterialState>
  readonly outerLayerMaterials: Set<THREE.Material>
}

const MAX_PREPARED_STAGES = 24

const DEFAULT_AZIMUTH = 0.58
const DEFAULT_ELEVATION = 0.34
const DEFAULT_DISTANCE = 0.62
const MIN_DISTANCE = 0.24
const MAX_DISTANCE = 1.65
const NORMALIZED_TARGET_RADIUS = 0.165

export function mountDevicePediaViewport(
  options: DevicePediaViewportOptions,
): DevicePediaViewportHandle {
  const { container } = options
  let currentTheme: ViewportTheme = options.theme ?? 'light'

  let renderer: THREE.WebGLRenderer | null = null
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'default',
      preserveDrawingBuffer: false,
    })
  } catch {
    renderer = null
  }

  let disposed = false
  let loadGeneration = 0
  let activeAbort: AbortController | null = null
  let currentAsset: LoadedGlbAsset | null = null
  let currentReq: PediaLoadRequest | null = null
  let pmremHandle: OfflinePmremHandle | null = null

  let explosionRatio = 0
  let xrayEnabled = false
  let showTerminals = true
  let actionPreviewActive = false
  let actionPhase = 0

  let azimuth = DEFAULT_AZIMUTH
  let elevation = DEFAULT_ELEVATION
  let distance = DEFAULT_DISTANCE
  const panOffset = new THREE.Vector3(0, 0, 0)

  let partEntries: PartRuntimeEntry[] = []
  let pivotEntries: PivotRuntimeEntry[] = []
  let emitterOrbs: THREE.Mesh[] = []
  let materialOriginals = new Map<THREE.Material, OriginalMaterialState>()
  let outerLayerMaterials = new Set<THREE.Material>()

  const notifyStatus = (status: PediaLoadStatus): void => {
    if (!disposed) {
      options.onLoadStatus?.(status)
    }
  }

  if (!renderer) {
    return {
      webglAvailable: false,
      loadDevice: async (req) => {
        notifyStatus({
          state: 'loading',
          deviceId: req.deviceId,
          progress: 0,
          triangleCount: 0,
          loadDurationMs: 0,
          actualExplosionPartCount: 0,
          terminalAnchorCount: 0,
          pivotCount: 0,
        })
        try {
          const loaded = await loadGlbAssetWithAnchors(req.modelUrl, {
            bypassCache: req.bypassCache,
          })
          const actualParts = req.explosionParts.filter((p) => loaded.anchors.parts.has(p.nodeName))
          const terminalsCount = loaded.anchors.terminals.size
          const pivotCount = loaded.anchors.pivots.size
          const tri = loaded.triangleCount
          const dur = loaded.loadDurationMs
          loaded.dispose()
          notifyStatus({
            state: 'ready',
            deviceId: req.deviceId,
            progress: 1,
            triangleCount: tri,
            loadDurationMs: dur,
            actualExplosionPartCount: actualParts.length,
            terminalAnchorCount: terminalsCount,
            pivotCount,
          })
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err)
          notifyStatus({
            state: 'corrupted',
            deviceId: req.deviceId,
            progress: 0,
            triangleCount: 0,
            loadDurationMs: 0,
            actualExplosionPartCount: 0,
            terminalAnchorCount: 0,
            pivotCount: 0,
            errorCode: 'asset_corrupted',
            errorDetail: detail,
          })
        }
      },
      clearDevice: () => {
        notifyStatus({
          state: 'idle',
          deviceId: null,
          progress: 0,
          triangleCount: 0,
          loadDurationMs: 0,
          actualExplosionPartCount: 0,
          terminalAnchorCount: 0,
          pivotCount: 0,
        })
      },
      setExplosion: (ratio) => {
        explosionRatio = clamp(ratio, 0, 1)
      },
      setXray: (enabled) => {
        xrayEnabled = enabled
      },
      setShowTerminals: (enabled) => {
        showTerminals = enabled
      },
      setActionPreview: (active) => {
        actionPreviewActive = active
      },
      setTheme: (t) => {
        currentTheme = t
      },
      resetView: () => {},
      dispose: () => {
        disposed = true
      },
    }
  }

  // Calibrated renderer setup per DESIGN.md
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
  renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const bgColor = new THREE.Color('#eef3f7')
  scene.background = bgColor

  const camera = new THREE.PerspectiveCamera(
    36,
    Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
    0.01,
    25,
  )

  const ambient = new THREE.AmbientLight('#ffffff', 0.8)
  scene.add(ambient)
  const hemi = new THREE.HemisphereLight('#ffffff', '#d3e0eb', 0.95)
  scene.add(hemi)

  const keyLight = new THREE.DirectionalLight('#ffffff', 1.15)
  keyLight.position.set(1.2, 2.0, 1.5)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.width = 1024
  keyLight.shadow.mapSize.height = 1024
  keyLight.shadow.camera.near = 0.2
  keyLight.shadow.camera.far = 6
  keyLight.shadow.camera.left = -0.55
  keyLight.shadow.camera.right = 0.55
  keyLight.shadow.camera.top = 0.55
  keyLight.shadow.camera.bottom = -0.55
  keyLight.shadow.bias = -0.0005
  scene.add(keyLight)

  const rimLight = new THREE.DirectionalLight('#dbe9f5', 0.6)
  rimLight.position.set(-1.3, 1.1, -1.2)
  scene.add(rimLight)

  // Turntable inspection pedestal & subtle drafting grid
  const shadowFloorMat = new THREE.ShadowMaterial({ opacity: 0.16 })
  const shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), shadowFloorMat)
  shadowFloor.rotation.x = -Math.PI / 2
  shadowFloor.position.y = -0.175
  shadowFloor.receiveShadow = true
  scene.add(shadowFloor)

  const gridLight = new THREE.GridHelper(1.4, 14, '#adc0d0', '#d3dfe8')
  gridLight.position.y = -0.176
  const gridDark = new THREE.GridHelper(1.4, 14, '#2d4559', '#1c2e3e')
  gridDark.position.y = -0.176
  scene.add(gridLight, gridDark)

  const modelStageGroup = new THREE.Group()
  modelStageGroup.name = 'PediaModelStage'
  scene.add(modelStageGroup)

  const preparedCache = new Map<string, PreparedPediaStageEntry>()
  let activeStageEntry: PreparedPediaStageEntry | null = null
  let needsRender = true

  const envAbort = new AbortController()
  void createOfflinePmremEnvironment(renderer, {
    hdrUrl: options.envHdrUrl,
    signal: envAbort.signal,
  })
    .then((env) => {
      if (disposed) {
        env.dispose()
        return
      }
      pmremHandle = env
      scene.environment = env.texture
      needsRender = true
    })
    .catch(() => {})

  const applyTheme = (theme: ViewportTheme): void => {
    currentTheme = theme
    if (theme === 'dark') {
      bgColor.set('#0f1821')
      ambient.intensity = 0.52
      hemi.color.set('#d5e8f8')
      hemi.groundColor.set('#1b2b3a')
      hemi.intensity = 0.85
      keyLight.intensity = 1.25
      rimLight.color.set('#7fa8c9')
      rimLight.intensity = 0.55
      shadowFloorMat.opacity = 0.34
      gridLight.visible = false
      gridDark.visible = true
    } else {
      bgColor.set('#eef3f7')
      ambient.intensity = 0.85
      hemi.color.set('#ffffff')
      hemi.groundColor.set('#d4e1ec')
      hemi.intensity = 0.95
      keyLight.intensity = 1.05
      rimLight.color.set('#dcebf6')
      rimLight.intensity = 0.55
      shadowFloorMat.opacity = 0.16
      gridLight.visible = true
      gridDark.visible = false
    }
    needsRender = true
  }
  applyTheme(currentTheme)

  const disposePreparedEntry = (entry: PreparedPediaStageEntry): void => {
    for (const orb of entry.emitterOrbs) {
      orb.parent?.remove(orb)
      orb.geometry.dispose()
      if (orb.material instanceof THREE.Material) orb.material.dispose()
    }
    entry.wrapper.parent?.remove(entry.wrapper)
    entry.asset.dispose()
  }

  const clearCurrentModelFromScene = (): void => {
    if (activeStageEntry) {
      activeStageEntry.wrapper.visible = false
      if (!preparedCache.has(activeStageEntry.cacheKey)) {
        disposePreparedEntry(activeStageEntry)
      }
      activeStageEntry = null
    }
    emitterOrbs = []
    partEntries = []
    pivotEntries = []
    materialOriginals = new Map()
    outerLayerMaterials = new Set()
    currentAsset = null
    currentReq = null
    options.onOverlayUpdate?.([])
    needsRender = true
  }

  const disposeAllPreparedStages = (): void => {
    clearCurrentModelFromScene()
    for (const entry of preparedCache.values()) {
      disposePreparedEntry(entry)
    }
    preparedCache.clear()
  }

  const applyXrayMaterials = (): void => {
    for (const [mat, orig] of materialOriginals.entries()) {
      const isOuter = outerLayerMaterials.has(mat)
      if (xrayEnabled && isOuter) {
        mat.transparent = true
        mat.opacity = 0.24
        mat.depthWrite = false
      } else {
        mat.transparent = orig.transparent
        mat.opacity = orig.opacity
        mat.depthWrite = orig.depthWrite
      }
      mat.needsUpdate = true
    }
  }

  const applyExplosionTransforms = (): void => {
    for (const entry of partEntries) {
      entry.node.position.set(
        entry.restPosition.x + entry.spec.explodeOffset[0] * explosionRatio,
        entry.restPosition.y + entry.spec.explodeOffset[1] * explosionRatio,
        entry.restPosition.z + entry.spec.explodeOffset[2] * explosionRatio,
      )
    }
  }

  const applyActionKinematics = (dtSec: number): void => {
    if (actionPreviewActive) {
      actionPhase += dtSec
    } else {
      actionPhase = 0
    }

    const pulse = actionPreviewActive ? 0.5 - 0.5 * Math.cos(actionPhase * 3.2) : 0

    for (const pv of pivotEntries) {
      pv.node.position.copy(pv.restPosition)
      pv.node.rotation.copy(pv.restRotation)
      if (!actionPreviewActive) continue

      if (pv.name.includes('ROTOR')) {
        pv.node.rotation.z = pv.restRotation.z + actionPhase * 12.0
      } else if (pv.name.includes('HANDLE')) {
        pv.node.rotation.x = pv.restRotation.x + (pulse * 0.65 - 0.2)
      } else if (pv.name.includes('KNOB') || pv.name.includes('DIAL')) {
        pv.node.rotation.z = pv.restRotation.z + pulse * 1.15
      } else if (pv.name.includes('LEVER')) {
        pv.node.rotation.z = pv.restRotation.z + (pulse * 0.55 - 0.15)
      } else if (pv.name.includes('ARMATURE')) {
        pv.node.position.z = pv.restPosition.z - pulse * 0.012
      } else if (pv.name.includes('CAP') || pv.name.includes('SWITCH')) {
        pv.node.position.z = pv.restPosition.z - pulse * 0.008
      } else if (pv.name.includes('BOX_COVER') || pv.name.includes('DOOR')) {
        pv.node.position.y = pv.restPosition.y + pulse * 0.028
        pv.node.rotation.x = pv.restRotation.x - pulse * 0.38
      } else if (pv.name.includes('CARRIER')) {
        pv.node.rotation.x = pv.restRotation.x + pulse * 0.52
      } else if (pv.name.includes('KEYPAD')) {
        pv.node.position.z = pv.restPosition.z + pulse * 0.01
      } else if (pv.name.includes('PISTON')) {
        pv.node.position.z = pv.restPosition.z + pulse * 0.032
      } else if (pv.name.includes('SPOOL')) {
        pv.node.position.x = pv.restPosition.x + (pulse - 0.5) * 0.018
      } else if (pv.name.includes('PLUNGER') || pv.name.includes('FLOAT')) {
        pv.node.position.y = pv.restPosition.y + pulse * 0.024
      } else if (pv.name.includes('JAW')) {
        pv.node.rotation.z = pv.restRotation.z + pulse * 0.28
      } else {
        pv.node.position.z = pv.restPosition.z - pulse * 0.008
      }
    }

    for (const orb of emitterOrbs) {
      orb.visible = actionPreviewActive
      if (actionPreviewActive && orb.material instanceof THREE.MeshBasicMaterial) {
        const bright = 0.65 + 0.35 * Math.sin(actionPhase * 5.0)
        orb.material.opacity = bright
      }
    }
  }

  let overlayDirty = true
  let lastOverlayEmitMs = 0

  const emitProjectedOverlays = (nowMs: number): void => {
    if (!options.onOverlayUpdate) return
    if (!currentAsset || !currentReq) {
      if (overlayDirty) {
        options.onOverlayUpdate([])
        overlayDirty = false
      }
      return
    }
    if (!overlayDirty && nowMs - lastOverlayEmitMs < 80) return
    lastOverlayEmitMs = nowMs
    overlayDirty = false

    const width = Math.max(1, container.clientWidth)
    const height = Math.max(1, container.clientHeight)
    const labels: ProjectedPediaLabel[] = []
    const worldVec = new THREE.Vector3()
    const projVec = new THREE.Vector3()

    const project = (world: THREE.Vector3): { x: number; y: number; visible: boolean } => {
      projVec.copy(world).project(camera)
      const visible = projVec.z >= -1 && projVec.z <= 1
      return {
        x: (projVec.x * 0.5 + 0.5) * width,
        y: (-projVec.y * 0.5 + 0.5) * height,
        visible,
      }
    }

    // 1. Exploded sub-part callouts (visible when explosionRatio > 0.06)
    if (explosionRatio > 0.06 && partEntries.length > 0) {
      partEntries.forEach((entry, idx) => {
        worldVec.copy(entry.localCenter)
        entry.node.localToWorld(worldVec)
        const pt = project(worldVec)
        const side = idx % 2 === 0 ? 1 : -1
        const offsetX = side * 62
        const offsetY = (idx - (partEntries.length - 1) / 2) * 18 - 14
        labels.push({
          id: `part:${entry.spec.nodeName}`,
          kind: 'part',
          text: entry.spec.label,
          subtext: `L${entry.spec.depth}`,
          anchorX: pt.x,
          anchorY: pt.y,
          labelX: clamp(pt.x + offsetX, 68, width - 68),
          labelY: clamp(pt.y + offsetY, 24, height - 24),
          visible: pt.visible,
        })
      })
    }

    // 2. Terminal pin labels
    if (showTerminals) {
      const termMetaMap = new Map(currentReq.terminals.map((t) => [t.anchorName, t]))
      for (const [anchorName, obj] of currentAsset.anchors.terminals.entries()) {
        obj.getWorldPosition(worldVec)
        const pt = project(worldVec)
        const meta = termMetaMap.get(anchorName)
        const shortId = meta?.terminalId ?? anchorName.replace(/^TERM__/, '')
        labels.push({
          id: `term:${anchorName}`,
          kind: 'terminal',
          text: shortId,
          subtext: meta?.label,
          anchorX: pt.x,
          anchorY: pt.y,
          labelX: pt.x,
          labelY: pt.y,
          visible: pt.visible,
        })
      }
    }

    options.onOverlayUpdate(labels)
  }

  const updateCameraPose = (): void => {
    const cosE = Math.cos(elevation)
    camera.position.set(
      panOffset.x + Math.sin(azimuth) * cosE * distance,
      panOffset.y + Math.sin(elevation) * distance,
      panOffset.z + Math.cos(azimuth) * cosE * distance,
    )
    camera.lookAt(panOffset)
  }

  const renderImmediateFrame = (): void => {
    updateCameraPose()
    renderer.render(scene, camera)
    needsRender = false
    emitProjectedOverlays(performance.now())
  }

  const activatePreparedStage = (
    entry: PreparedPediaStageEntry,
    req: PediaLoadRequest,
    loadDurationMs: number,
  ): void => {
    if (activeStageEntry && activeStageEntry !== entry) {
      activeStageEntry.wrapper.visible = false
      if (!preparedCache.has(activeStageEntry.cacheKey)) {
        disposePreparedEntry(activeStageEntry)
      }
    }
    activeStageEntry = entry
    entry.wrapper.visible = true
    currentAsset = entry.asset
    currentReq = req
    partEntries = entry.partEntries
    pivotEntries = entry.pivotEntries
    emitterOrbs = entry.emitterOrbs
    materialOriginals = entry.materialOriginals
    outerLayerMaterials = entry.outerLayerMaterials

    shadowFloor.position.y = -entry.halfH - 0.008
    gridLight.position.y = -entry.halfH - 0.009
    gridDark.position.y = -entry.halfH - 0.009

    if (!req.supportsExplosion) {
      explosionRatio = 0
    }
    applyExplosionTransforms()
    applyXrayMaterials()
    applyActionKinematics(0)
    overlayDirty = true
    // Render the newly mounted model's first frame immediately before declaring ready so
    // click-to-first-frame metrics measure genuine mount + WebGL draw completion without
    // incurring a redundant second draw on the next idle animation frame.
    renderImmediateFrame()

    notifyStatus({
      state: 'ready',
      deviceId: req.deviceId,
      progress: 1,
      triangleCount: entry.asset.triangleCount,
      loadDurationMs,
      actualExplosionPartCount: entry.partEntries.length,
      terminalAnchorCount: entry.asset.anchors.terminals.size,
      pivotCount: entry.pivotEntries.length,
    })
  }

  const resetView = (): void => {
    azimuth = DEFAULT_AZIMUTH
    elevation = DEFAULT_ELEVATION
    distance = DEFAULT_DISTANCE
    panOffset.set(0, 0, 0)
    overlayDirty = true
    needsRender = true
  }

  const loadDevice = async (req: PediaLoadRequest): Promise<void> => {
    loadGeneration += 1
    const myGen = loadGeneration
    activeAbort?.abort()
    const abortCtrl = new AbortController()
    activeAbort = abortCtrl

    const cacheKey = `${req.deviceId}::${req.modelUrl}`
    if (req.bypassCache) {
      const stale = preparedCache.get(cacheKey)
      if (stale) {
        preparedCache.delete(cacheKey)
        if (activeStageEntry === stale) {
          activeStageEntry = null
        }
        disposePreparedEntry(stale)
      }
    } else {
      const cached = preparedCache.get(cacheKey)
      if (cached) {
        // Touch LRU order and activate mounted GPU stage synchronously
        preparedCache.delete(cacheKey)
        preparedCache.set(cacheKey, cached)
        const t0 = performance.now()
        activatePreparedStage(cached, req, performance.now() - t0)
        return
      }
    }

    notifyStatus({
      state: 'loading',
      deviceId: req.deviceId,
      progress: 0.05,
      triangleCount: 0,
      loadDurationMs: 0,
      actualExplosionPartCount: 0,
      terminalAnchorCount: 0,
      pivotCount: 0,
    })

    try {
      const loaded = await loadGlbAssetWithAnchors(req.modelUrl, {
        signal: abortCtrl.signal,
        bypassCache: req.bypassCache,
        onProgress: (loadedBytes, totalBytes) => {
          if (disposed || myGen !== loadGeneration) return
          const ratio = totalBytes > 0 ? clamp(loadedBytes / totalBytes, 0.05, 0.95) : 0.5
          notifyStatus({
            state: 'loading',
            deviceId: req.deviceId,
            progress: ratio,
            triangleCount: 0,
            loadDurationMs: 0,
            actualExplosionPartCount: 0,
            terminalAnchorCount: 0,
            pivotCount: 0,
          })
        },
      })

      if (disposed || myGen !== loadGeneration) {
        loaded.dispose()
        return
      }

      const entryMaterialOriginals = new Map<THREE.Material, OriginalMaterialState>()
      const entryOuterLayerMaterials = new Set<THREE.Material>()

      // Enable shadows & record original material settings
      const maxPartDepth = req.explosionParts.reduce((m, p) => Math.max(m, p.depth), 0)
      loaded.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true
          obj.receiveShadow = true
          const mats = Array.isArray(obj.material)
            ? obj.material
            : obj.material
              ? [obj.material]
              : []
          for (const mat of mats) {
            if (!entryMaterialOriginals.has(mat)) {
              entryMaterialOriginals.set(mat, {
                transparent: mat.transparent,
                opacity: mat.opacity,
                depthWrite: mat.depthWrite,
              })
            }
          }
        }
      })

      // Identify outer shell materials for X-ray transparency
      if (req.explosionParts.length > 0 && loaded.anchors.parts.size > 0) {
        const shellCutoff = Math.max(1, maxPartDepth - 1)
        for (const pSpec of req.explosionParts) {
          if (pSpec.depth < shellCutoff) continue
          const node = loaded.anchors.parts.get(pSpec.nodeName)
          if (!node) continue
          node.traverse((obj) => {
            if (!(obj instanceof THREE.Mesh)) return
            const mats = Array.isArray(obj.material)
              ? obj.material
              : obj.material
                ? [obj.material]
                : []
            for (const mat of mats) entryOuterLayerMaterials.add(mat)
          })
        }
      }
      if (entryOuterLayerMaterials.size === 0) {
        for (const mat of entryMaterialOriginals.keys()) {
          entryOuterLayerMaterials.add(mat)
        }
      }

      // Compute tight bounding sphere & wrap with uniform display normalization
      loaded.root.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(loaded.root)
      const size = box.getSize(new THREE.Vector3())
      const center = box.getCenter(new THREE.Vector3())
      const maxDim = Math.max(size.x, size.y, size.z, 0.02)
      const displayScale = (NORMALIZED_TARGET_RADIUS * 2) / maxDim

      const wrapper = new THREE.Group()
      wrapper.name = `PediaDisplayWrapper_${req.deviceId}`
      wrapper.scale.setScalar(displayScale)
      loaded.root.position.set(-center.x, -center.y, -center.z)
      wrapper.add(loaded.root)
      modelStageGroup.add(wrapper)

      const halfH = (size.y * displayScale) / 2

      // Index PART__L* explosion entries
      const entryPartEntries: PartRuntimeEntry[] = []
      for (const spec of req.explosionParts) {
        const node = loaded.anchors.parts.get(spec.nodeName)
        if (!node) continue
        const partBox = new THREE.Box3().setFromObject(node)
        const worldCenter = partBox.isEmpty()
          ? node.getWorldPosition(new THREE.Vector3())
          : partBox.getCenter(new THREE.Vector3())
        const localCenter = node.worldToLocal(worldCenter.clone())
        entryPartEntries.push({
          spec,
          node,
          restPosition: node.position.clone(),
          localCenter,
        })
      }

      // Index PIVOT__* entries
      const entryPivotEntries: PivotRuntimeEntry[] = []
      for (const [name, node] of loaded.anchors.pivots.entries()) {
        entryPivotEntries.push({
          name,
          node,
          restPosition: node.position.clone(),
          restRotation: node.rotation.clone(),
        })
      }

      // Attach visual emitter orbs on EMIT__* anchors for action preview
      const entryEmitterOrbs: THREE.Mesh[] = []
      for (const [, emitNode] of loaded.anchors.emitters.entries()) {
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.0055, 16, 12),
          new THREE.MeshBasicMaterial({
            color: '#22c55e',
            transparent: true,
            opacity: 0.9,
          }),
        )
        orb.visible = actionPreviewActive
        emitNode.add(orb)
        entryEmitterOrbs.push(orb)
      }

      const preparedEntry: PreparedPediaStageEntry = {
        cacheKey,
        asset: loaded,
        wrapper,
        halfH,
        partEntries: entryPartEntries,
        pivotEntries: entryPivotEntries,
        emitterOrbs: entryEmitterOrbs,
        materialOriginals: entryMaterialOriginals,
        outerLayerMaterials: entryOuterLayerMaterials,
      }

      if (!req.bypassCache) {
        preparedCache.set(cacheKey, preparedEntry)
        if (preparedCache.size > MAX_PREPARED_STAGES) {
          const oldestKey = preparedCache.keys().next().value
          if (oldestKey !== undefined && oldestKey !== cacheKey) {
            const oldest = preparedCache.get(oldestKey)
            preparedCache.delete(oldestKey)
            if (oldest && oldest !== activeStageEntry) {
              disposePreparedEntry(oldest)
            }
          }
        }
      }

      activatePreparedStage(preparedEntry, req, loaded.loadDurationMs)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return
      }
      if (disposed || myGen !== loadGeneration) return
      clearCurrentModelFromScene()
      const detail =
        err instanceof AssetCorruptedError
          ? err.detail
          : err instanceof Error
            ? err.message
            : String(err)
      notifyStatus({
        state: 'corrupted',
        deviceId: req.deviceId,
        progress: 0,
        triangleCount: 0,
        loadDurationMs: 0,
        actualExplosionPartCount: 0,
        terminalAnchorCount: 0,
        pivotCount: 0,
        errorCode: 'asset_corrupted',
        errorDetail: detail,
      })
    }
  }

  // Orbit / Pan / Zoom / Double-click / R-reset controls
  let draggingButton: number | null = null
  let lastX = 0
  let lastY = 0

  const onContextMenu = (evt: MouseEvent): void => evt.preventDefault()

  const onPointerDown = (evt: PointerEvent): void => {
    if (evt.button !== 0 && evt.button !== 2) return
    draggingButton = evt.button
    lastX = evt.clientX
    lastY = evt.clientY
    renderer.domElement.setPointerCapture?.(evt.pointerId)
  }

  const onPointerMove = (evt: PointerEvent): void => {
    if (draggingButton === null) return
    const dx = evt.clientX - lastX
    const dy = evt.clientY - lastY
    lastX = evt.clientX
    lastY = evt.clientY

    if (draggingButton === 0) {
      azimuth -= dx * 0.009
      elevation = clamp(elevation + dy * 0.008, -1.25, 1.25)
    } else if (draggingButton === 2) {
      const panScale = distance * 0.0014
      const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth))
      const up = new THREE.Vector3(0, 1, 0)
      panOffset.addScaledVector(right, -dx * panScale)
      panOffset.addScaledVector(up, dy * panScale)
      panOffset.clampLength(0, 0.35)
    }
    overlayDirty = true
    needsRender = true
  }

  const onPointerUp = (): void => {
    draggingButton = null
  }

  const onWheel = (evt: WheelEvent): void => {
    evt.preventDefault()
    distance = clamp(distance + Math.sign(evt.deltaY) * 0.055, MIN_DISTANCE, MAX_DISTANCE)
    overlayDirty = true
    needsRender = true
  }

  const onDoubleClick = (): void => {
    resetView()
  }

  const onKeyDown = (evt: KeyboardEvent): void => {
    const tag = (evt.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
    if (evt.key === 'r' || evt.key === 'R') {
      resetView()
    }
  }

  renderer.domElement.addEventListener('contextmenu', onContextMenu)
  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false })
  renderer.domElement.addEventListener('dblclick', onDoubleClick)
  window.addEventListener('keydown', onKeyDown)

  const resizeObserver = new ResizeObserver(() => {
    if (disposed || !renderer) return
    const w = Math.max(1, container.clientWidth)
    const h = Math.max(1, container.clientHeight)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
    overlayDirty = true
    needsRender = true
  })
  resizeObserver.observe(container)

  let rafId = 0
  let lastTimeMs = performance.now()
  const animate = (nowMs: number): void => {
    if (disposed) return
    const dtSec = Math.min(0.05, Math.max(0, (nowMs - lastTimeMs) / 1000))
    lastTimeMs = nowMs

    if (actionPreviewActive) {
      applyActionKinematics(dtSec)
      overlayDirty = true
      needsRender = true
    }

    if (needsRender) {
      updateCameraPose()
      renderer.render(scene, camera)
      needsRender = false
    }
    if (overlayDirty) {
      emitProjectedOverlays(nowMs)
    }
    rafId = requestAnimationFrame(animate)
  }

  rafId = requestAnimationFrame(animate)

  return {
    webglAvailable: true,
    loadDevice,
    clearDevice: () => {
      loadGeneration += 1
      activeAbort?.abort()
      clearCurrentModelFromScene()
      notifyStatus({
        state: 'idle',
        deviceId: null,
        progress: 0,
        triangleCount: 0,
        loadDurationMs: 0,
        actualExplosionPartCount: 0,
        terminalAnchorCount: 0,
        pivotCount: 0,
      })
    },
    setExplosion: (ratio) => {
      explosionRatio = clamp(ratio, 0, 1)
      applyExplosionTransforms()
      overlayDirty = true
      needsRender = true
    },
    setXray: (enabled) => {
      xrayEnabled = enabled
      applyXrayMaterials()
      needsRender = true
    },
    setShowTerminals: (enabled) => {
      showTerminals = enabled
      overlayDirty = true
    },
    setActionPreview: (active) => {
      actionPreviewActive = active
      if (!active) {
        applyActionKinematics(0)
      }
      overlayDirty = true
      needsRender = true
    },
    setTheme: applyTheme,
    resetView,
    dispose: () => {
      disposed = true
      envAbort.abort()
      activeAbort?.abort()
      cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('keydown', onKeyDown)
      renderer.domElement.removeEventListener('contextmenu', onContextMenu)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('wheel', onWheel)
      renderer.domElement.removeEventListener('dblclick', onDoubleClick)
      disposeAllPreparedStages()
      pmremHandle?.dispose()
      shadowFloor.geometry.dispose()
      shadowFloorMat.dispose()
      renderer.dispose()
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement)
      }
    },
  }
}
