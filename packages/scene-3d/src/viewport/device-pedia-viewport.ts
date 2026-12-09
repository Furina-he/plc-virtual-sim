import * as THREE from 'three'
import { clamp, type Vec3 } from '@plc-sim/core'
import {
  computeExponentialZoomDistance,
  computePerspectivePanScale,
  normalizeWheelDeltaYToPx,
} from '../camera/dual-camera'
import { createOfflinePmremEnvironment, type OfflinePmremHandle } from '../lighting/offline-pmrem'
import {
  AssetCorruptedError,
  cloneCachedGlbAssetSync,
  loadGlbAssetWithAnchors,
  notifyInteractiveGlbActivity,
  type LoadedGlbAsset,
} from '../loader/glb-loader'
import {
  attachSubtleCadEdges,
  createRadialContactShadowTexture,
  updateCadEdgeTheme,
} from '../visuals/industrial-polish'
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
  /** Horizontal alignment of the callout pill relative to `labelX` (`left` grows leftward ending at `labelX`; `right` grows rightward starting at `labelX`). */
  readonly align?: 'left' | 'right' | 'center'
  /** Optional horizontal elbow knee coordinate for crisp orthogonal CAD leader lines. */
  readonly kneeX?: number
  /** Safe outer-edge max width in pixels so long callouts never clip outside the viewport. */
  readonly maxWidthPx?: number
  readonly visible: boolean
}

export interface ExplodedCalloutAnchor {
  readonly id: string
  readonly text: string
  readonly subtext?: string
  readonly anchorX: number
  readonly anchorY: number
  readonly visible: boolean
}

/**
 * Pure left/right column callout layout for 3D Device Pedia exploded sub-parts.
 * Partitions visible anchors cleanly across left and right viewport margins, sorts
 * top-to-bottom per side, enforces strict vertical pitch separation to eliminate
 * overlaps, and computes orthogonal elbow knee coordinates so labels never occlude
 * the central exploded 3D geometry.
 */
export function layoutExplodedPartCallouts(
  anchors: readonly ExplodedCalloutAnchor[],
  width: number,
  height: number,
): ProjectedPediaLabel[] {
  const safeW = Math.max(320, width)
  const safeH = Math.max(200, height)
  const visible = anchors.filter((a) => a.visible)
  if (visible.length === 0) return []

  const midX = safeW * 0.5
  let leftItems = visible.filter((a) => a.anchorX < midX)
  let rightItems = visible.filter((a) => a.anchorX >= midX)

  // Rebalance if all anchors project to one side (e.g. rotated view) so labels still split cleanly left/right
  if (visible.length >= 2 && (leftItems.length === 0 || rightItems.length === 0)) {
    const byX = [...visible].sort((a, b) => a.anchorX - b.anchorX || a.anchorY - b.anchorY)
    const split = Math.ceil(byX.length / 2)
    leftItems = byX.slice(0, split)
    rightItems = byX.slice(split)
  }

  leftItems.sort((a, b) => a.anchorY - b.anchorY)
  rightItems.sort((a, b) => a.anchorY - b.anchorY)

  const colMargin = clamp(Math.round(safeW * 0.28), 152, 206)
  const safeOuterPad = 12
  const maxWidthPx = Math.max(120, colMargin - safeOuterPad)
  const leftLabelX = colMargin
  const rightLabelX = safeW - colMargin
  const topBound = 36
  const bottomBound = Math.max(topBound + 40, safeH - 64)

  const distributeColumn = (
    items: readonly ExplodedCalloutAnchor[],
    side: 'left' | 'right',
  ): ProjectedPediaLabel[] => {
    if (items.length === 0) return []
    const availH = Math.max(24, bottomBound - topBound)
    const minPitch = items.length > 1 ? Math.min(32, availH / (items.length - 1)) : 32
    const ys = items.map((it) => clamp(it.anchorY, topBound, bottomBound))

    // Forward pass: push overlapping neighbors downward
    for (let i = 1; i < ys.length; i++) {
      if (ys[i]! < ys[i - 1]! + minPitch) {
        ys[i] = ys[i - 1]! + minPitch
      }
    }
    // Backward pass: clamp to bottomBound and pull upward without violating pitch
    if (ys[ys.length - 1]! > bottomBound) {
      ys[ys.length - 1] = bottomBound
      for (let i = ys.length - 2; i >= 0; i--) {
        if (ys[i]! > ys[i + 1]! - minPitch) {
          ys[i] = ys[i + 1]! - minPitch
        }
      }
    }
    // Final safety clamp inside bounds
    for (let i = 0; i < ys.length; i++) {
      ys[i] = clamp(ys[i]!, topBound, bottomBound)
    }

    const labelX = side === 'left' ? leftLabelX : rightLabelX
    return items.map((it, idx) => {
      const ly = ys[idx]!
      const kneeX =
        side === 'left'
          ? clamp(Math.min(it.anchorX - 14, labelX + 20), labelX + 12, Math.max(labelX + 12, midX - 10))
          : clamp(Math.max(it.anchorX + 14, labelX - 20), Math.min(labelX - 12, midX + 10), labelX - 12)
      return {
        id: it.id,
        kind: 'part',
        text: it.text,
        subtext: it.subtext,
        anchorX: it.anchorX,
        anchorY: it.anchorY,
        labelX,
        labelY: ly,
        align: side,
        kneeX,
        maxWidthPx,
        visible: true,
      }
    })
  }

  return [...distributeColumn(leftItems, 'left'), ...distributeColumn(rightItems, 'right')]
}

export interface DevicePediaViewportOptions {
  readonly container: HTMLElement
  readonly envHdrUrl?: string
  readonly theme?: ViewportTheme
  readonly onLoadStatus?: (status: PediaLoadStatus) => void
  readonly onOverlayUpdate?: (labels: readonly ProjectedPediaLabel[]) => void
  /** Invoked when viewport-internal reset (double-click / R key / resetView) clears active XYZ clipping. */
  readonly onClippingChange?: (config: PediaClippingConfig) => void
  /** Optional renderer factory override (primarily for headless unit testing). */
  readonly createRenderer?: () => THREE.WebGLRenderer
}

export type PediaClippingAxis = 'x' | 'y' | 'z'

export interface PediaClippingAxisState {
  readonly enabled: boolean
  readonly positionPct: number
  readonly flipped: boolean
}

export interface PediaClippingConfig {
  readonly x: PediaClippingAxisState
  readonly y: PediaClippingAxisState
  readonly z: PediaClippingAxisState
}

export const DEFAULT_PEDIA_CLIPPING: PediaClippingConfig = {
  x: { enabled: false, positionPct: 0, flipped: false },
  y: { enabled: false, positionPct: 0, flipped: false },
  z: { enabled: false, positionPct: 0, flipped: false },
}

export function isAnyPediaClippingActive(config: PediaClippingConfig): boolean {
  return config.x.enabled || config.y.enabled || config.z.enabled
}

/**
 * Computes active Three.js world-space clipping planes from normalized [-100, 100]%
 * positions along X/Y/Z across the Pedia normalized stage half-extents.
 * Points P satisfying `dot(normal, P) + constant >= 0` are retained.
 */
export function computePediaClippingPlanes(
  config: PediaClippingConfig,
  halfExtents: readonly [number, number, number] = [0.18, 0.18, 0.18],
): THREE.Plane[] {
  const planes: THREE.Plane[] = []
  const axes: readonly {
    readonly key: PediaClippingAxis
    readonly idx: 0 | 1 | 2
    readonly normal: [number, number, number]
  }[] = [
    { key: 'x', idx: 0, normal: [-1, 0, 0] },
    { key: 'y', idx: 1, normal: [0, -1, 0] },
    { key: 'z', idx: 2, normal: [0, 0, -1] },
  ]
  for (const axis of axes) {
    const st = config[axis.key]
    if (!st.enabled) continue
    const half = Math.max(0.04, halfExtents[axis.idx] * 1.04)
    const cut = (clamp(st.positionPct, -100, 100) / 100) * half
    const sign = st.flipped ? -1 : 1
    const normal = new THREE.Vector3(
      axis.normal[0] * sign || 0,
      axis.normal[1] * sign || 0,
      axis.normal[2] * sign || 0,
    )
    const constant = (st.flipped ? -cut : cut) || 0
    planes.push(new THREE.Plane(normal, constant))
  }
  return planes
}

export interface DevicePediaViewportHandle {
  readonly webglAvailable: boolean
  loadDevice(req: PediaLoadRequest): Promise<void>
  clearDevice(): void
  setExplosion(ratio: number): void
  setXray(enabled: boolean): void
  setClipping(config: PediaClippingConfig): void
  setShowTerminals(enabled: boolean): void
  setActionPreview(active: boolean): void
  setHighlightedPart?(partNodeName: string | null): void
  focusExplosionPart?(partNodeName: string | null): void
  setTheme(theme: ViewportTheme): void
  resetView(): void
  dispose(): void
}

interface OriginalMaterialState {
  readonly transparent: boolean
  readonly opacity: number
  readonly depthWrite: boolean
  readonly side: THREE.Side
}

interface PartRuntimeEntry {
  readonly spec: PediaExplosionPartSpec
  readonly node: THREE.Object3D
  readonly restPosition: THREE.Vector3
  localCenter: THREE.Vector3 | null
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
  readonly halfExtents: readonly [number, number, number]
  readonly partEntries: PartRuntimeEntry[]
  readonly pivotEntries: PivotRuntimeEntry[]
  readonly emitterOrbs: THREE.Mesh[]
  readonly cadEdgeMaterials: THREE.LineBasicMaterial[]
  cadEdgesAttached: boolean
  clippingApplied: boolean
  xrayApplied: boolean
  disposed: boolean
  readonly materialOriginals: Map<THREE.Material, OriginalMaterialState>
  readonly outerLayerMaterials: Set<THREE.Material>
}

const MAX_PREPARED_STAGES = 38

const DEFAULT_AZIMUTH = 0.58
const DEFAULT_ELEVATION = 0.34
const DEFAULT_DISTANCE = 0.78
const MIN_DISTANCE = 0.24
const MAX_DISTANCE = 1.85
const NORMALIZED_TARGET_RADIUS = 0.165

export function mountDevicePediaViewport(
  options: DevicePediaViewportOptions,
): DevicePediaViewportHandle {
  const { container } = options
  let currentTheme: ViewportTheme = options.theme ?? 'light'

  let renderer: THREE.WebGLRenderer | null = null
  try {
    renderer = options.createRenderer
      ? options.createRenderer()
      : new THREE.WebGLRenderer({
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
  let clippingConfig: PediaClippingConfig = DEFAULT_PEDIA_CLIPPING
  let activeClippingPlanes: THREE.Plane[] = []
  let showTerminals = true
  let actionPreviewActive = false
  let actionPhase = 0

  let azimuth = DEFAULT_AZIMUTH
  let elevation = DEFAULT_ELEVATION
  let distance = DEFAULT_DISTANCE
  const panOffset = new THREE.Vector3(0, 0, 0)
  let targetAzimuth = DEFAULT_AZIMUTH
  let targetElevation = DEFAULT_ELEVATION
  let targetDistance = DEFAULT_DISTANCE
  const targetPanOffset = new THREE.Vector3(0, 0, 0)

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
      setClipping: (config) => {
        clippingConfig = config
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

  // Detect CPU software WebGL rasterizers (e.g. SwiftShader / llvmpipe / WARP / headless VMs) via
  // WEBGL_debug_renderer_info so Chromium's masked "WebKit WebGL" RENDERER string never bypasses
  // the software fast-path (keeps hardware GPUs untouched at full shadow quality).
  const glCtx = typeof renderer.getContext === 'function' ? renderer.getContext() : null
  const dbgRendererInfo =
    glCtx && typeof glCtx.getExtension === 'function'
      ? glCtx.getExtension('WEBGL_debug_renderer_info')
      : null
  const glRendererName =
    glCtx && typeof glCtx.getParameter === 'function'
      ? String(
          (dbgRendererInfo ? glCtx.getParameter(dbgRendererInfo.UNMASKED_RENDERER_WEBGL) : null) ??
            glCtx.getParameter(glCtx.RENDERER) ??
            '',
        )
      : ''
  const isSoftwareRasterizer =
    /swiftshader|llvmpipe|software|microsoft basic render|warp/i.test(glRendererName)

  // Calibrated industrial PBR renderer setup (ADR-005 / DESIGN.md)
  renderer.setPixelRatio(
    isSoftwareRasterizer ? 1 : Math.min(window.devicePixelRatio || 1, 1.5),
  )
  renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = currentTheme === 'dark' ? 1.14 : 1.06
  renderer.localClippingEnabled = true
  // On CPU-only software WebGL (SwiftShader/llvmpipe), the radial pedestal contactShadowDisc
  // provides crisp grounding without doubling every 22k-tri CAD switch via a software shadow pass.
  renderer.shadowMap.enabled = !isSoftwareRasterizer
  renderer.shadowMap.autoUpdate = !isSoftwareRasterizer
  renderer.shadowMap.type = THREE.PCFShadowMap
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

  // Three-point industrial studio lighting rig with crisp key/fill/rim separation
  const ambient = new THREE.AmbientLight('#ffffff', 0.28)
  scene.add(ambient)
  const hemi = new THREE.HemisphereLight('#f5faff', '#cddae6', 0.48)
  scene.add(hemi)

  const keyLight = new THREE.DirectionalLight('#fffdf8', 1.72)
  keyLight.position.set(1.25, 2.05, 1.55)
  keyLight.castShadow = !isSoftwareRasterizer
  // 1024x1024 on GPU (~1.0mm/texel); 512x512 on CPU software WebGL avoids 4x raster stall
  const shadowSize = isSoftwareRasterizer ? 512 : 1024
  keyLight.shadow.mapSize.width = shadowSize
  keyLight.shadow.mapSize.height = shadowSize
  keyLight.shadow.camera.near = 0.2
  keyLight.shadow.camera.far = 6
  keyLight.shadow.camera.left = -0.52
  keyLight.shadow.camera.right = 0.52
  keyLight.shadow.camera.top = 0.52
  keyLight.shadow.camera.bottom = -0.52
  keyLight.shadow.bias = -0.0004
  keyLight.shadow.normalBias = 0.004
  scene.add(keyLight)

  const fillLight = new THREE.DirectionalLight('#d8ebf8', 0.56)
  fillLight.position.set(-1.35, 0.95, 1.2)
  scene.add(fillLight)

  const rimLight = new THREE.DirectionalLight('#b9dcf2', 0.72)
  rimLight.position.set(-1.1, 1.35, -1.4)
  scene.add(rimLight)

  // Turntable inspection pedestal, soft radial contact shadow & calibrated drafting rings
  const shadowFloorMat = new THREE.ShadowMaterial({ opacity: 0.24 })
  const shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), shadowFloorMat)
  shadowFloor.visible = !isSoftwareRasterizer
  shadowFloor.rotation.x = -Math.PI / 2
  shadowFloor.position.y = -0.175
  shadowFloor.receiveShadow = true
  scene.add(shadowFloor)

  const contactShadowTex = createRadialContactShadowTexture()
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  })
  const contactShadowDisc = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), contactShadowMat)
  contactShadowDisc.rotation.x = -Math.PI / 2
  contactShadowDisc.position.y = -0.1745
  scene.add(contactShadowDisc)

  const pedestalRingMat = new THREE.MeshStandardMaterial({
    color: '#bccad6',
    roughness: 0.35,
    metalness: 0.65,
  })
  const pedestalRing = new THREE.Mesh(new THREE.RingGeometry(0.215, 0.224, 64), pedestalRingMat)
  pedestalRing.rotation.x = -Math.PI / 2
  pedestalRing.position.y = -0.174
  scene.add(pedestalRing)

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
    renderer.toneMappingExposure = theme === 'dark' ? 1.14 : 1.06
    scene.environmentIntensity = theme === 'dark' ? 0.95 : 0.76
    if (theme === 'dark') {
      bgColor.set('#141418')
      ambient.intensity = 0.24
      hemi.color.set('#e4e4e7')
      hemi.groundColor.set('#18181b')
      hemi.intensity = 0.45
      keyLight.color.set('#fafafa')
      keyLight.intensity = 1.85
      fillLight.color.set('#9ec5d8')
      fillLight.intensity = 0.52
      rimLight.color.set('#9ec5d8')
      rimLight.intensity = 0.78
      shadowFloorMat.opacity = 0.4
      contactShadowMat.opacity = 0.46
      pedestalRingMat.color.set('#3f3f46')
      gridLight.visible = false
      gridDark.visible = true
    } else {
      bgColor.set('#f4f4f5')
      ambient.intensity = 0.25
      hemi.color.set('#fafafa')
      hemi.groundColor.set('#d4d4d8')
      hemi.intensity = 0.46
      keyLight.color.set('#fffdf8')
      keyLight.intensity = 1.66
      fillLight.color.set('#e4e9ee')
      fillLight.intensity = 0.52
      rimLight.color.set('#c4dae6')
      rimLight.intensity = 0.78
      shadowFloorMat.opacity = 0.32
      contactShadowMat.opacity = 0.42
      pedestalRingMat.color.set('#a1a1aa')
      gridLight.visible = true
      gridDark.visible = false
    }
    if (activeStageEntry) {
      updateCadEdgeTheme(activeStageEntry.cadEdgeMaterials, theme)
    }
    for (const entry of preparedCache.values()) {
      updateCadEdgeTheme(entry.cadEdgeMaterials, theme)
    }
    needsRender = true
  }
  applyTheme(currentTheme)

  const pendingEdgeTimers = new Set<number>()

  const cancelPendingEdgeTimers = (): void => {
    for (const timer of pendingEdgeTimers) {
      window.clearTimeout(timer)
    }
    pendingEdgeTimers.clear()
  }

  const scheduleDeferredCadEdges = (entry: PreparedPediaStageEntry): void => {
    if (entry.cadEdgesAttached || entry.disposed || disposed) return
    const timer = window.setTimeout(() => {
      pendingEdgeTimers.delete(timer)
      // Only spend CPU hashing crease edges if the user is still inspecting this device,
      // avoiding wasted EdgesGeometry work during rapid catalog browsing.
      if (disposed || entry.disposed || entry.cadEdgesAttached || activeStageEntry !== entry) {
        return
      }
      entry.cadEdgesAttached = true
      const mats = attachSubtleCadEdges(entry.asset.root, currentTheme, {
        thresholdAngle: 36,
        maxMeshTris: 22_000,
      })
      if (mats.length > 0) {
        if (activeClippingPlanes.length > 0) {
          for (const em of mats) {
            em.clippingPlanes = activeClippingPlanes
          }
        }
        entry.cadEdgeMaterials.push(...mats)
        needsRender = true
      }
    }, 350)
    pendingEdgeTimers.add(timer)
  }

  const disposePreparedEntry = (entry: PreparedPediaStageEntry): void => {
    entry.disposed = true
    for (const orb of entry.emitterOrbs) {
      orb.parent?.remove(orb)
      orb.geometry.dispose()
      if (orb.material instanceof THREE.Material) orb.material.dispose()
    }
    for (const edgeMat of entry.cadEdgeMaterials) {
      edgeMat.dispose()
    }
    entry.wrapper.traverse((o) => {
      if (o instanceof THREE.LineSegments) {
        o.geometry.dispose()
      }
    })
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
    activeHighlightPartNode = null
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

  const applyClippingToEntry = (entry: PreparedPediaStageEntry | null): void => {
    if (!entry) return
    const active = isAnyPediaClippingActive(clippingConfig)
    if (!active && !entry.clippingApplied) {
      // Fast path: keep untouched materials & shaders intact for <300ms catalog switching
      return
    }
    const planes = active
      ? computePediaClippingPlanes(clippingConfig, entry.halfExtents)
      : []
    activeClippingPlanes = planes
    for (const [mat, orig] of entry.materialOriginals.entries()) {
      mat.clippingPlanes = active ? planes : null
      mat.clipShadows = active
      mat.side = active ? THREE.DoubleSide : orig.side
      mat.needsUpdate = true
    }
    for (const edgeMat of entry.cadEdgeMaterials) {
      edgeMat.clippingPlanes = active ? planes : null
      edgeMat.needsUpdate = true
    }
    entry.clippingApplied = active
  }

  let activeHighlightPartNode: string | null = null

  const syncPartHighlightAndOpacity = (entry: PreparedPediaStageEntry | null = activeStageEntry): void => {
    if (!entry) return
    const hasHighlight = activeHighlightPartNode !== null && entry.partEntries.length > 0
    for (const [mat, orig] of entry.materialOriginals.entries()) {
      const isOuter = entry.outerLayerMaterials.has(mat)
      let nextTransparent = xrayEnabled && isOuter ? true : orig.transparent
      let nextOpacity = xrayEnabled && isOuter ? 0.22 : orig.opacity
      let nextDepthWrite = xrayEnabled && isOuter ? false : orig.depthWrite
      if (hasHighlight) {
        // Dim non-selected parts/shell so internal components stand out clearly
        nextTransparent = true
        nextOpacity = Math.min(orig.opacity, 0.16)
        nextDepthWrite = false
      }
      if (
        mat.transparent !== nextTransparent ||
        mat.opacity !== nextOpacity ||
        mat.depthWrite !== nextDepthWrite
      ) {
        mat.transparent = nextTransparent
        mat.opacity = nextOpacity
        mat.depthWrite = nextDepthWrite
        mat.needsUpdate = true
      }
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.emissive.set('#000000')
        mat.emissiveIntensity = 0
      }
    }
    if (hasHighlight) {
      for (const pEntry of entry.partEntries) {
        if (pEntry.spec.nodeName !== activeHighlightPartNode) continue
        pEntry.node.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return
          const mats = Array.isArray(obj.material)
            ? obj.material
            : obj.material
              ? [obj.material]
              : []
          for (const mat of mats) {
            const orig = entry.materialOriginals.get(mat)
            if (orig) {
              if (
                mat.transparent !== orig.transparent ||
                mat.opacity !== orig.opacity ||
                mat.depthWrite !== orig.depthWrite
              ) {
                mat.transparent = orig.transparent
                mat.opacity = orig.opacity
                mat.depthWrite = orig.depthWrite
                mat.needsUpdate = true
              }
            }
            if (mat instanceof THREE.MeshStandardMaterial) {
              mat.emissive.set('#00798c')
              mat.emissiveIntensity = 0.42
            }
          }
        })
      }
    }
    entry.xrayApplied = xrayEnabled || hasHighlight
  }

  const applyXrayMaterials = (entry: PreparedPediaStageEntry | null = activeStageEntry): void => {
    if (!entry) return
    if (!xrayEnabled && activeHighlightPartNode === null && !entry.xrayApplied) {
      // Fast path: avoid triggering PBR shader recompilation when X-ray & part isolation are inactive
      return
    }
    syncPartHighlightAndOpacity(entry)
  }

  let explodedCenterOffset = new THREE.Vector3(0, 0, 0)
  let explodedFitRadius = NORMALIZED_TARGET_RADIUS

  const recomputeExplodedBounds = (): void => {
    if (!activeStageEntry || explosionRatio <= 0.001) {
      explodedCenterOffset.set(0, 0, 0)
      explodedFitRadius = NORMALIZED_TARGET_RADIUS
      return
    }
    activeStageEntry.wrapper.updateWorldMatrix(true, true)
    const box = new THREE.Box3().setFromObject(activeStageEntry.wrapper)
    if (box.isEmpty()) {
      explodedCenterOffset.set(0, 0, 0)
      explodedFitRadius = NORMALIZED_TARGET_RADIUS
      return
    }
    const center = box.getCenter(new THREE.Vector3())
    const sphere = box.getBoundingSphere(new THREE.Sphere())
    explodedCenterOffset.copy(center)
    explodedFitRadius = Math.max(NORMALIZED_TARGET_RADIUS, sphere.radius)
  }

  const applyExplosionTransforms = (): void => {
    for (const entry of partEntries) {
      entry.node.position.set(
        entry.restPosition.x + entry.spec.explodeOffset[0] * explosionRatio,
        entry.restPosition.y + entry.spec.explodeOffset[1] * explosionRatio,
        entry.restPosition.z + entry.spec.explodeOffset[2] * explosionRatio,
      )
    }
    recomputeExplodedBounds()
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
        pv.node.position.z = pv.restPosition.z + pulse * 0.068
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

    // 1. Exploded sub-part callouts (clean left/right margin columns with orthogonal elbows)
    const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩']
    if (explosionRatio > 0.06 && partEntries.length > 0) {
      if (actionPreviewActive && activeStageEntry) {
        activeStageEntry.wrapper.updateWorldMatrix(true, true)
      }
      const assignedWorldCenters: THREE.Vector3[] = []
      const partAnchors: ExplodedCalloutAnchor[] = partEntries.map((entry, idx) => {
        const hasAnimatedDescendantPivot =
          actionPreviewActive &&
          pivotEntries.some((pv) => {
            let cur: THREE.Object3D | null = pv.node
            while (cur) {
              if (cur === entry.node) return true
              cur = cur.parent
            }
            return false
          })

        if (hasAnimatedDescendantPivot) {
          // Track moving sub-parts (e.g. PIVOT__CARRIER under PART__L3_CERAMIC_FUSE_LINK) live
          const liveBox = new THREE.Box3().setFromObject(entry.node)
          if (!liveBox.isEmpty()) {
            liveBox.getCenter(worldVec)
          } else {
            entry.node.getWorldPosition(worldVec)
          }
        } else {
          if (!entry.localCenter) {
            const partBox = new THREE.Box3().setFromObject(entry.node)
            let wc = partBox.isEmpty()
              ? entry.node.getWorldPosition(new THREE.Vector3())
              : partBox.getCenter(new THREE.Vector3())
            const childBoxes: THREE.Box3[] = []
            entry.node.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                const mb = new THREE.Box3().setFromObject(obj)
                if (!mb.isEmpty()) childBoxes.push(mb)
              }
            })
            // If the bucket is symmetric/split (e.g. top + bottom clamps or screws) so its overall
            // bounding-box midpoint floats in empty space, snap the leader dot onto an actual mesh.
            if (childBoxes.length > 1 && !childBoxes.some((b) => b.containsPoint(wc))) {
              const candidates = childBoxes
                .map((b) => b.getCenter(new THREE.Vector3()))
                .sort((a, b) => b.y - a.y || a.x - b.x || b.z - a.z)
              const chosen =
                candidates.find((c) => assignedWorldCenters.every((prev) => prev.distanceTo(c) > 0.012)) ??
                candidates[0]
              if (chosen) wc = chosen
            }
            entry.localCenter = entry.node.worldToLocal(wc.clone())
          }
          worldVec.copy(entry.localCenter)
          entry.node.localToWorld(worldVec)
        }
        assignedWorldCenters.push(worldVec.clone())
        const pt = project(worldVec)
        const numGlyph = CIRCLED_NUMS[idx] ?? String(idx + 1)
        return {
          id: `part:${entry.spec.nodeName}`,
          text: entry.spec.label,
          subtext: `零件 ${numGlyph}`,
          anchorX: pt.x,
          anchorY: pt.y,
          visible: pt.visible,
        }
      })
      labels.push(...layoutExplodedPartCallouts(partAnchors, width, height))
    }

    // 2. Terminal pin labels (on-demand toggle with anti-overlap relaxation)
    const termLabels: Array<{
      id: string
      kind: 'terminal'
      text: string
      subtext?: string
      anchorX: number
      anchorY: number
      labelX: number
      labelY: number
      align: 'center'
      visible: boolean
    }> = []
    if (showTerminals) {
      const termMetaMap = new Map(currentReq.terminals.map((t) => [t.anchorName, t]))
      for (const [anchorName, obj] of currentAsset.anchors.terminals.entries()) {
        obj.getWorldPosition(worldVec)
        const pt = project(worldVec)
        const meta = termMetaMap.get(anchorName)
        const shortId = meta?.terminalId ?? anchorName.replace(/^TERM__/, '')
        termLabels.push({
          id: `term:${anchorName}`,
          kind: 'terminal',
          text: shortId,
          subtext: meta?.label,
          anchorX: pt.x,
          anchorY: pt.y,
          labelX: clamp(pt.x, 34, width - 34),
          labelY: clamp(pt.y, 34, height - 66),
          align: 'center',
          visible: pt.visible,
        })
      }
      // 2-pass 2D anti-overlap relaxation strictly for terminal labels (part callouts already have guaranteed column pitch)
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < termLabels.length; i++) {
          const a = termLabels[i]!
          if (!a.visible) continue
          for (let j = i + 1; j < termLabels.length; j++) {
            const b = termLabels[j]!
            if (!b.visible) continue
            const dx = Math.abs(a.labelX - b.labelX)
            const dy = a.labelY - b.labelY
            if (dx < 36 && Math.abs(dy) < 22) {
              const push = (22 - Math.abs(dy)) * 0.55
              const sign = dy >= 0 ? 1 : -1
              a.labelY = clamp(a.labelY + sign * push, 30, height - 66)
              b.labelY = clamp(b.labelY - sign * push, 30, height - 66)
            }
          }
        }
      }
    }

    options.onOverlayUpdate([...labels, ...termLabels])
  }

  const computeExplodedFitDist = (ratio: number): number => {
    const fovRad = THREE.MathUtils.degToRad(camera.fov)
    const aspect = Math.max(0.85, camera.aspect)
    const hFov = 2 * Math.atan(Math.tan(fovRad / 2) * aspect)
    // Smoothly reserve modest horizontal clearance for left/right callout columns without abrupt pullback
    const t = clamp(ratio / 0.35, 0, 1)
    const effectiveHFov = hFov * (1 - 0.14 * t)
    const limitingHalfFov = Math.min(fovRad, effectiveHFov) * 0.5
    return clamp(
      (explodedFitRadius / Math.max(0.24, Math.sin(limitingHalfFov))) * 1.12,
      DEFAULT_DISTANCE,
      1.32,
    )
  }

  const updateCameraPose = (): void => {
    const cosE = Math.cos(elevation)
    // Never lock distance >= explodedFitDist every frame so users can freely scroll-zoom closer when exploded
    const effectiveDist = clamp(distance, MIN_DISTANCE, MAX_DISTANCE)
    // `explodedCenterOffset` already comes from the live displaced Box3 center (do not multiply by `explosionRatio` twice)
    const targetX = panOffset.x + explodedCenterOffset.x
    const targetY = panOffset.y + explodedCenterOffset.y
    const targetZ = panOffset.z + explodedCenterOffset.z
    camera.position.set(
      targetX + Math.sin(azimuth) * cosE * effectiveDist,
      targetY + Math.sin(elevation) * effectiveDist,
      targetZ + Math.cos(azimuth) * cosE * effectiveDist,
    )
    camera.lookAt(targetX, targetY, targetZ)
  }

  const renderImmediateFrame = (): void => {
    updateCameraPose()
    renderer.render(scene, camera)
    needsRender = false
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
    contactShadowDisc.position.y = -entry.halfH - 0.0075
    pedestalRing.position.y = -entry.halfH - 0.007
    gridLight.position.y = -entry.halfH - 0.009
    gridDark.position.y = -entry.halfH - 0.009
    updateCadEdgeTheme(entry.cadEdgeMaterials, currentTheme)

    if (!req.supportsExplosion) {
      explosionRatio = 0
    }
    applyExplosionTransforms()
    applyXrayMaterials(entry)
    applyClippingToEntry(entry)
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

    if (!entry.cadEdgesAttached) {
      scheduleDeferredCadEdges(entry)
    }
  }

  const resetView = (): void => {
    const wasClipping = isAnyPediaClippingActive(clippingConfig)
    if (wasClipping) {
      clippingConfig = DEFAULT_PEDIA_CLIPPING
      applyClippingToEntry(activeStageEntry)
      options.onClippingChange?.(DEFAULT_PEDIA_CLIPPING)
    }
    const alreadyDefault =
      azimuth === DEFAULT_AZIMUTH &&
      elevation === DEFAULT_ELEVATION &&
      distance === DEFAULT_DISTANCE &&
      targetAzimuth === DEFAULT_AZIMUTH &&
      targetElevation === DEFAULT_ELEVATION &&
      targetDistance === DEFAULT_DISTANCE &&
      panOffset.lengthSq() === 0 &&
      targetPanOffset.lengthSq() === 0
    if (alreadyDefault) {
      if (wasClipping) {
        overlayDirty = true
        needsRender = true
      }
      return
    }
    azimuth = DEFAULT_AZIMUTH
    elevation = DEFAULT_ELEVATION
    distance = DEFAULT_DISTANCE
    panOffset.set(0, 0, 0)
    targetAzimuth = DEFAULT_AZIMUTH
    targetElevation = DEFAULT_ELEVATION
    targetDistance = DEFAULT_DISTANCE
    targetPanOffset.set(0, 0, 0)
    overlayDirty = true
    needsRender = true
  }

  const loadDevice = async (req: PediaLoadRequest): Promise<void> => {
    loadGeneration += 1
    const myGen = loadGeneration
    cancelPendingEdgeTimers()
    if (isAnyPediaClippingActive(clippingConfig)) {
      clippingConfig = DEFAULT_PEDIA_CLIPPING
      applyClippingToEntry(activeStageEntry)
    }
    if (loadGeneration > 1) {
      notifyInteractiveGlbActivity(650)
    }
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

    // Synchronous zero-flash fast path when the decoded GLB template is already resident
    const syncLoaded = req.bypassCache ? null : cloneCachedGlbAssetSync(req.modelUrl)

    let loadingNoticeTimer: number | null = null
    if (!syncLoaded) {
      // Delay the loading-spinner React update slightly so fast local app:// loads (< 80ms)
      // complete in a single React commit instead of causing double catalog re-renders.
      loadingNoticeTimer = window.setTimeout(() => {
        loadingNoticeTimer = null
        if (disposed || myGen !== loadGeneration) return
        notifyStatus({
          state: 'loading',
          deviceId: req.deviceId,
          progress: 0.15,
          triangleCount: 0,
          loadDurationMs: 0,
          actualExplosionPartCount: 0,
          terminalAnchorCount: 0,
          pivotCount: 0,
        })
      }, 80)
    }

    try {
      const loaded =
        syncLoaded ??
        (await loadGlbAssetWithAnchors(req.modelUrl, {
          signal: abortCtrl.signal,
          bypassCache: req.bypassCache,
        }))

      if (loadingNoticeTimer !== null) {
        window.clearTimeout(loadingNoticeTimer)
        loadingNoticeTimer = null
      }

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
          obj.castShadow = !isSoftwareRasterizer
          obj.receiveShadow = !isSoftwareRasterizer
          const mats = Array.isArray(obj.material)
            ? obj.material
            : obj.material
              ? [obj.material]
              : []
          for (const mat of mats) {
            // Calibrate washed-out untextured pale CAD housing on 3-phase motors
            if (
              req.deviceId === 'motor-3ph' &&
              mat instanceof THREE.MeshStandardMaterial &&
              !mat.map &&
              mat.color.r > 0.45 &&
              mat.color.g > 0.45 &&
              mat.color.b > 0.50
            ) {
              mat.color.set('#3b5164')
              mat.roughness = 0.48
              mat.metalness = 0.44
            }
            // Transparent industrial dust covers & optical lenses render after opaque interiors
            if (mat.transparent || mat.opacity < 0.99) {
              mat.transparent = true
              mat.depthWrite = false
              obj.renderOrder = 2
            }
            if (!entryMaterialOriginals.has(mat)) {
              entryMaterialOriginals.set(mat, {
                transparent: mat.transparent,
                opacity: mat.opacity,
                depthWrite: mat.depthWrite,
                side: mat.side,
              })
            }
          }
        }
      })

      // Clone materials shared across distinct `PART__L*` explosion buckets so per-part highlight & ghost fade
      // never bleed into screws/clips belonging to a sibling bucket.
      if (loaded.anchors.parts.size > 1) {
        const claimedMats = new Map<THREE.Material, string>()
        for (const [partName, pNode] of loaded.anchors.parts.entries()) {
          const clonedInBucket = new Map<THREE.Material, THREE.Material>()
          pNode.traverse((obj) => {
            if (!(obj instanceof THREE.Mesh) || !obj.material) return
            const cloneIfShared = (mat: THREE.Material): THREE.Material => {
              const owner = claimedMats.get(mat)
              if (!owner) {
                claimedMats.set(mat, partName)
                return mat
              }
              if (owner === partName) return mat
              const cached = clonedInBucket.get(mat)
              if (cached) return cached
              const copy = mat.clone()
              clonedInBucket.set(mat, copy)
              claimedMats.set(copy, partName)
              const orig = entryMaterialOriginals.get(mat)
              if (orig) entryMaterialOriginals.set(copy, { ...orig })
              return copy
            }
            if (Array.isArray(obj.material)) {
              obj.material = obj.material.map(cloneIfShared)
            } else {
              obj.material = cloneIfShared(obj.material)
            }
          })
        }
      }

      // Identify outer shell materials for X-ray transparency: include both largest-volume housing bucket
      // (catches monolithic bases like `fuse-rt18`) and outermost cover layer (`maxPartDepth` when multi-shell).
      if (req.explosionParts.length > 0 && loaded.anchors.parts.size > 0) {
        loaded.root.updateMatrixWorld(true)
        let largestVol = -1
        let largestPartNode: THREE.Object3D | null = null
        for (const pSpec of req.explosionParts) {
          const node = loaded.anchors.parts.get(pSpec.nodeName)
          if (!node) continue
          const pBox = new THREE.Box3().setFromObject(node)
          if (pBox.isEmpty()) continue
          const pSize = pBox.getSize(new THREE.Vector3())
          const vol = pSize.x * pSize.y * pSize.z
          if (vol > largestVol) {
            largestVol = vol
            largestPartNode = node
          }
        }
        const addBucketMats = (node: THREE.Object3D | null): void => {
          if (!node) return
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
        addBucketMats(largestPartNode)
        if (maxPartDepth >= 3) {
          for (const pSpec of req.explosionParts) {
            if (pSpec.depth >= maxPartDepth && !/FUSE_LINK|CERAMIC/i.test(pSpec.nodeName)) {
              addBucketMats(loaded.anchors.parts.get(pSpec.nodeName) ?? null)
            }
          }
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
      const halfExtents: readonly [number, number, number] = [
        (size.x * displayScale) / 2,
        halfH,
        (size.z * displayScale) / 2,
      ]

      // Index PART__L* explosion entries (defer Box3 localCenter until explosion > 0.06)
      const entryPartEntries: PartRuntimeEntry[] = []
      for (const spec of req.explosionParts) {
        const node = loaded.anchors.parts.get(spec.nodeName)
        if (!node) continue
        entryPartEntries.push({
          spec,
          node,
          restPosition: node.position.clone(),
          localCenter: null,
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
        halfExtents,
        partEntries: entryPartEntries,
        pivotEntries: entryPivotEntries,
        emitterOrbs: entryEmitterOrbs,
        cadEdgeMaterials: [],
        cadEdgesAttached: false,
        clippingApplied: false,
        xrayApplied: false,
        disposed: false,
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
      if (loadingNoticeTimer !== null) {
        window.clearTimeout(loadingNoticeTimer)
        loadingNoticeTimer = null
      }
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
      targetAzimuth -= dx * 0.009
      targetElevation = clamp(targetElevation + dy * 0.008, -1.25, 1.25)
    } else if (draggingButton === 2) {
      const panScale = computePerspectivePanScale(
        targetDistance,
        camera.fov,
        Math.max(1, container.clientHeight),
      )
      const right = new THREE.Vector3(Math.cos(targetAzimuth), 0, -Math.sin(targetAzimuth))
      const up = new THREE.Vector3(0, 1, 0)
      targetPanOffset.addScaledVector(right, -dx * panScale)
      targetPanOffset.addScaledVector(up, dy * panScale)
      targetPanOffset.clampLength(0, 0.35)
    }
    overlayDirty = true
    needsRender = true
  }

  const onPointerUp = (): void => {
    draggingButton = null
  }

  const onWheel = (evt: WheelEvent): void => {
    evt.preventDefault()
    const normDeltaY = normalizeWheelDeltaYToPx(
      evt.deltaY,
      evt.deltaMode,
      Math.max(1, container.clientHeight),
    )
    targetDistance = computeExponentialZoomDistance(
      targetDistance,
      normDeltaY,
      MIN_DISTANCE,
      MAX_DISTANCE,
    )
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
  window.addEventListener('pointercancel', onPointerUp)
  window.addEventListener('blur', onPointerUp)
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

    const damp = 1 - Math.exp(-15 * Math.max(dtSec, 1 / 120))
    const dAz = targetAzimuth - azimuth
    const dEl = targetElevation - elevation
    const dDist = targetDistance - distance
    const dPan = targetPanOffset.distanceTo(panOffset)
    if (
      Math.abs(dAz) > 1e-4 ||
      Math.abs(dEl) > 1e-4 ||
      Math.abs(dDist) > 1e-4 ||
      dPan > 1e-4
    ) {
      azimuth += dAz * damp
      elevation += dEl * damp
      distance += dDist * damp
      panOffset.lerp(targetPanOffset, damp)
      overlayDirty = true
      needsRender = true
    } else if (dAz !== 0 || dEl !== 0 || dDist !== 0 || dPan !== 0) {
      azimuth = targetAzimuth
      elevation = targetElevation
      distance = targetDistance
      panOffset.copy(targetPanOffset)
    }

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

  let focusedPartNodeName: string | null = null

  const computePartSweepWorldBox = (
    partNode: THREE.Object3D,
    includeActionSweep: boolean,
  ): THREE.Box3 => {
    if (!activeStageEntry) return new THREE.Box3()
    activeStageEntry.wrapper.updateWorldMatrix(true, true)
    const box = new THREE.Box3().setFromObject(partNode)
    if (!includeActionSweep) return box

    const ownedPivots = pivotEntries.filter((pv) => {
      let cur: THREE.Object3D | null = pv.node
      while (cur) {
        if (cur === partNode) return true
        cur = cur.parent
      }
      return false
    })
    if (ownedPivots.length === 0) return box

    const saved = ownedPivots.map((pv) => ({
      pv,
      pos: pv.node.position.clone(),
      rot: pv.node.rotation.clone(),
    }))
    try {
      for (const samplePulse of [0, 1] as const) {
        for (const pv of ownedPivots) {
          pv.node.position.copy(pv.restPosition)
          pv.node.rotation.copy(pv.restRotation)
          if (samplePulse > 0) {
            if (pv.name.includes('CARRIER')) pv.node.position.z = pv.restPosition.z + 0.068
            else if (pv.name.includes('PISTON')) pv.node.position.z = pv.restPosition.z + 0.032
            else if (pv.name.includes('BOX_COVER') || pv.name.includes('DOOR')) {
              pv.node.position.y = pv.restPosition.y + 0.028
              pv.node.rotation.x = pv.restRotation.x - 0.38
            } else if (pv.name.includes('PLUNGER') || pv.name.includes('FLOAT')) {
              pv.node.position.y = pv.restPosition.y + 0.024
            } else if (pv.name.includes('SPOOL')) {
              pv.node.position.x = pv.restPosition.x + 0.009
            } else if (pv.name.includes('ARMATURE')) {
              pv.node.position.z = pv.restPosition.z - 0.012
            } else if (pv.name.includes('KEYPAD')) {
              pv.node.position.z = pv.restPosition.z + 0.01
            } else if (pv.name.includes('CAP') || pv.name.includes('SWITCH')) {
              pv.node.position.z = pv.restPosition.z - 0.008
            }
          }
        }
        activeStageEntry.wrapper.updateWorldMatrix(true, true)
        box.union(new THREE.Box3().setFromObject(partNode))
      }
    } finally {
      for (const s of saved) {
        s.pv.node.position.copy(s.pos)
        s.pv.node.rotation.copy(s.rot)
      }
      activeStageEntry.wrapper.updateWorldMatrix(true, true)
    }
    return box
  }

  const applyFocusExplosionPart = (partNodeName: string | null): void => {
    focusedPartNodeName = partNodeName
    if (!partNodeName || !activeStageEntry) {
      targetPanOffset.set(0, 0, 0)
      targetDistance =
        explosionRatio > 0.02 ? computeExplodedFitDist(explosionRatio) : DEFAULT_DISTANCE
      overlayDirty = true
      needsRender = true
      return
    }
    const target = partEntries.find((e) => e.spec.nodeName === partNodeName)
    if (!target) return
    const pBox = computePartSweepWorldBox(target.node, actionPreviewActive)
    if (pBox.isEmpty()) return
    const pCenter = pBox.getCenter(new THREE.Vector3())
    const pSphere = pBox.getBoundingSphere(new THREE.Sphere())
    targetPanOffset.set(
      pCenter.x - explodedCenterOffset.x,
      pCenter.y - explodedCenterOffset.y,
      pCenter.z - explodedCenterOffset.z,
    )
    const fovRad = THREE.MathUtils.degToRad(camera.fov)
    const aspect = Math.max(0.85, camera.aspect)
    const hFov = 2 * Math.atan(Math.tan(fovRad * 0.5) * aspect)
    const limSin = Math.max(0.24, Math.min(Math.sin(fovRad * 0.5), Math.sin(hFov * 0.5)))
    const padFactor = actionPreviewActive ? 1.65 : 1.45
    const fitDist = (Math.max(0.06, pSphere.radius) / limSin) * padFactor
    targetDistance = clamp(fitDist, 0.36, actionPreviewActive ? 1.15 : 0.72)
    overlayDirty = true
    needsRender = true
  }

  return {
    webglAvailable: true,
    loadDevice: async (req) => {
      focusedPartNodeName = null
      return loadDevice(req)
    },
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
      const next = clamp(ratio, 0, 1)
      if (next === explosionRatio) return
      const prevFit = explosionRatio > 0.02 ? computeExplodedFitDist(explosionRatio) : DEFAULT_DISTANCE
      explosionRatio = next
      applyExplosionTransforms()
      if (next <= 0.02) {
        if (Math.abs(targetDistance - prevFit) < 0.08) {
          targetDistance = DEFAULT_DISTANCE
        }
      } else {
        const nextFit = computeExplodedFitDist(next)
        if (targetDistance < nextFit && Math.abs(targetDistance - prevFit) < 0.14) {
          targetDistance = nextFit
        } else if (next < 0.99 && Math.abs(targetDistance - prevFit) < 0.08) {
          targetDistance = nextFit
        }
      }
      overlayDirty = true
      needsRender = true
    },
    setXray: (enabled) => {
      if (enabled === xrayEnabled) return
      xrayEnabled = enabled
      applyXrayMaterials(activeStageEntry)
      needsRender = true
    },
    setClipping: (config) => {
      const prevActive = isAnyPediaClippingActive(clippingConfig)
      const nextActive = isAnyPediaClippingActive(config)
      if (!prevActive && !nextActive) {
        clippingConfig = config
        return
      }
      clippingConfig = config
      applyClippingToEntry(activeStageEntry)
      needsRender = true
    },
    setShowTerminals: (enabled) => {
      if (enabled === showTerminals) return
      showTerminals = enabled
      overlayDirty = true
    },
    setActionPreview: (active) => {
      if (active === actionPreviewActive) return
      actionPreviewActive = active
      if (!active) {
        applyActionKinematics(0)
      }
      // Reframe any focused part to comfortably cover its full mechanical travel envelope
      if (focusedPartNodeName) {
        applyFocusExplosionPart(focusedPartNodeName)
      }
      overlayDirty = true
      needsRender = true
    },
    setHighlightedPart: (partNodeName) => {
      if (activeHighlightPartNode === partNodeName) return
      activeHighlightPartNode = partNodeName
      syncPartHighlightAndOpacity(activeStageEntry)
      needsRender = true
    },
    focusExplosionPart: (partNodeName) => {
      applyFocusExplosionPart(partNodeName)
    },
    setTheme: applyTheme,
    resetView: () => {
      focusedPartNodeName = null
      resetView()
    },
    dispose: () => {
      disposed = true
      for (const t of pendingEdgeTimers) window.clearTimeout(t)
      pendingEdgeTimers.clear()
      envAbort.abort()
      activeAbort?.abort()
      cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
      window.removeEventListener('blur', onPointerUp)
      window.removeEventListener('keydown', onKeyDown)
      renderer.domElement.removeEventListener('contextmenu', onContextMenu)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('wheel', onWheel)
      renderer.domElement.removeEventListener('dblclick', onDoubleClick)
      disposeAllPreparedStages()
      pmremHandle?.dispose()
      shadowFloor.geometry.dispose()
      shadowFloorMat.dispose()
      contactShadowDisc.geometry.dispose()
      contactShadowMat.dispose()
      contactShadowTex?.dispose()
      pedestalRing.geometry.dispose()
      pedestalRingMat.dispose()
      renderer.dispose()
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement)
      }
    },
  }
}
