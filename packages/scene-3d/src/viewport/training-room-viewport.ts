import * as THREE from 'three'
import {
  buildObstacleClearedWirePolyline,
  DEFAULT_CABINET_DIN35_RAILS,
  DEFAULT_CABINET_DUCT_LAYOUT,
  routeBenchWireThroughDucts,
  routeWireThroughDucts,
  terminalKey,
  tryPlaceOnDin35Rail,
  type DeviceObstacleBox,
  type Din35MountedSpan,
  type MotorBridgeMode,
  type Vec3,
  type WireColor,
  type WireInstance,
} from '@plc-sim/core'
import {
  AUTOMATION_ISLAND_FOCUS_TARGET,
  DEFAULT_CABINET_FOCUS_TARGET,
  DualCameraController,
  TERMINAL_PICK_RADIUS_PX,
  type CameraFrameState,
  type WorkstationFocusTarget,
} from '../camera/dual-camera'
import {
  KeyboardFocusRing,
  type KeyboardConfirmResult,
  type KeyboardFocusItem,
  type KeyboardInteractionMode,
} from '../interaction/keyboard-focus'
import { createOfflinePmremEnvironment, type OfflinePmremHandle } from '../lighting/offline-pmrem'
import { loadGlbAssetWithAnchors, type LoadedGlbAsset } from '../loader/glb-loader'
import {
  attachSubtleCadEdges,
  createAluminumExtrusionTexture,
  createDeviceFaceplateMesh,
  createEpoxyFloorTexture,
  createEsdBenchMatTexture,
  createPerforatedBackplaneTexture,
  createRadialContactShadowTexture,
  createSafetyStripeTexture,
  createSharedTerminalPostAssets,
  createTerminalPostInstance,
  resolveSilkscreenAnisotropy,
  scheduleCanvasTextureFontRedraw,
  SILKSCREEN_MONO_FONT,
  updateCadEdgeTheme,
  type TerminalPostHandle,
} from '../visuals/industrial-polish'
import {
  AutomationStageController,
  type ProjectedAutomationTagAnchor,
  type ViewportAutomationSnapshot,
} from './automation-stage'

export type ViewportTheme = 'light' | 'dark'

/**
 * Computes a deterministic geometric/visual signature for a cabinet wire list.
 * Used by `syncWires` to avoid destroying and rebuilding 3D `TubeGeometry` meshes
 * when 30 Hz simulation snapshots deliver cloned wire arrays with unchanged topology.
 */
export function computeWireMeshSignature(wires: readonly WireInstance[]): string {
  if (wires.length === 0) return '0'
  const parts: string[] = new Array(wires.length)
  for (let i = 0; i < wires.length; i++) {
    const w = wires[i]!
    const wp =
      w.waypoints.length > 0
        ? w.waypoints.map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)},${p[2].toFixed(4)}`).join(';')
        : ''
    parts[i] =
      `${w.id}|${w.fromComponentId}:${w.fromTerminalId}|${w.toComponentId}:${w.toTerminalId}|` +
      `${w.color}|${w.crossSectionMm2}|${w.ferrule}|${w.screwTightened ? 1 : 0}|` +
      `${w.fromScrewTightened === undefined ? '' : w.fromScrewTightened ? 1 : 0}|` +
      `${w.toScrewTightened === undefined ? '' : w.toScrewTightened ? 1 : 0}|` +
      `${w.labelTube ?? ''}|${wp}`
  }
  return `${wires.length}#${parts.join('~')}`
}

export interface WireMeshSyncGuard {
  sync(wires: readonly WireInstance[]): boolean
  reset(): void
  getCurrentWires(): readonly WireInstance[]
  getLastSignature(): string | null
}

/**
 * Guards 3D wire mesh rebuilds using `computeWireMeshSignature`.
 * When the signature is unchanged, updates the latest wire array reference without rebuilding geometry.
 */
export function createWireMeshSyncGuard(
  onRebuild: (wires: readonly WireInstance[]) => void,
): WireMeshSyncGuard {
  let lastSignature: string | null = null
  let currentWires: readonly WireInstance[] = []
  return {
    sync(wires) {
      const nextSignature = computeWireMeshSignature(wires)
      currentWires = wires
      if (lastSignature !== null && nextSignature === lastSignature) {
        return false
      }
      lastSignature = nextSignature
      onRebuild(wires)
      return true
    },
    reset() {
      lastSignature = null
    },
    getCurrentWires() {
      return currentWires
    },
    getLastSignature() {
      return lastSignature
    },
  }
}

export function isSameTerminalHoverInfo(
  a: TerminalHoverInfo | null,
  b: TerminalHoverInfo | null,
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.key === b.key &&
    a.wireCount === b.wireCount &&
    a.hasUnfastenedWire === b.hasUnfastenedWire &&
    Math.round(a.screenX) === Math.round(b.screenX) &&
    Math.round(a.screenY) === Math.round(b.screenY)
  )
}

export function createTerminalHoverEmitter(
  onEmit?: (info: TerminalHoverInfo | null) => void,
): {
  emit(next: TerminalHoverInfo | null): boolean
  getLastEmitted(): TerminalHoverInfo | null
  reset(): void
} {
  let lastEmitted: TerminalHoverInfo | null = null
  return {
    emit(next) {
      if (isSameTerminalHoverInfo(lastEmitted, next)) return false
      lastEmitted = next
      onEmit?.(next)
      return true
    },
    getLastEmitted() {
      return lastEmitted
    },
    reset() {
      lastEmitted = null
    },
  }
}

export function areProjectedAutomationTagsEqual(
  a: readonly ProjectedAutomationTagAnchor[],
  b: readonly ProjectedAutomationTagAnchor[],
): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const ta = a[i]!
    const tb = b[i]!
    if (
      ta.key !== tb.key ||
      ta.visible !== tb.visible ||
      Math.round(ta.screenX) !== Math.round(tb.screenX) ||
      Math.round(ta.screenY) !== Math.round(tb.screenY)
    ) {
      return false
    }
  }
  return true
}

export function createAutomationTagsEmitter(
  onEmit?: (tags: readonly ProjectedAutomationTagAnchor[]) => void,
): {
  emit(tags: readonly ProjectedAutomationTagAnchor[]): boolean
  getLastEmitted(): readonly ProjectedAutomationTagAnchor[]
  reset(): void
} {
  let lastEmitted: readonly ProjectedAutomationTagAnchor[] = []
  return {
    emit(tags) {
      if (areProjectedAutomationTagsEqual(lastEmitted, tags)) return false
      lastEmitted = tags
      onEmit?.(tags)
      return true
    },
    getLastEmitted() {
      return lastEmitted
    },
    reset() {
      lastEmitted = []
    },
  }
}

export function createCameraTelemetryEmitter(
  onEmit?: (state: CameraFrameState) => void,
  minIntervalMs = 100,
): {
  emit(next: CameraFrameState, nowMs?: number, force?: boolean): boolean
  reset(): void
} {
  let lastEmitted: CameraFrameState | null = null
  let lastEmitMs = -Infinity
  return {
    emit(next, nowMs = performance.now(), force = false) {
      const prev = lastEmitted
      const discreteChanged =
        !prev ||
        prev.mode !== next.mode ||
        prev.focusedTargetId !== next.focusedTargetId ||
        prev.transitioning !== next.transitioning
      if (force || discreteChanged) {
        lastEmitted = next
        lastEmitMs = nowMs
        onEmit?.(next)
        return true
      }
      const continuousChanged =
        prev.position[0] !== next.position[0] ||
        prev.position[1] !== next.position[1] ||
        prev.position[2] !== next.position[2] ||
        prev.lookAt[0] !== next.lookAt[0] ||
        prev.lookAt[1] !== next.lookAt[1] ||
        prev.lookAt[2] !== next.lookAt[2] ||
        prev.yaw !== next.yaw ||
        prev.pitch !== next.pitch
      if (!continuousChanged || nowMs - lastEmitMs < minIntervalMs) {
        return false
      }
      lastEmitted = next
      lastEmitMs = nowMs
      onEmit?.(next)
      return true
    },
    reset() {
      lastEmitted = null
      lastEmitMs = -Infinity
    },
  }
}

export const TERMINAL_HOVER_HYSTERESIS_PX = 4

export interface TerminalCandidate {
  readonly componentId: string
  readonly terminalId: string
  readonly key: string
  readonly screenX: number
  readonly screenY: number
  readonly screenDistPx: number
  readonly cameraDistM: number
}

export interface TerminalOcclusionRayHit {
  readonly distance: number
  readonly componentId: string | null
}

/**
 * Pure occlusion predicate testing whether a camera->terminal ray is blocked by
 * an opaque device housing before reaching the terminal point.
 * Allows recessed bezel tolerance (`selfToleranceM`, default 28 mm) on the terminal's
 * own device while rejecting terminals behind another foreground device (`otherToleranceM`,
 * default 8 mm) or on the far back face of a thick housing.
 */
export function isTerminalOccludedByRayHits(
  candidateComponentId: string,
  terminalDistanceM: number,
  hits: readonly TerminalOcclusionRayHit[],
  options: { readonly selfToleranceM?: number; readonly otherToleranceM?: number } = {},
): boolean {
  const selfTol = options.selfToleranceM ?? 0.028
  const otherTol = options.otherToleranceM ?? 0.008
  for (const hit of hits) {
    if (!Number.isFinite(hit.distance) || hit.distance < 0) continue
    if (hit.componentId === candidateComponentId) {
      if (hit.distance < terminalDistanceM - selfTol) return true
    } else if (hit.distance < terminalDistanceM - otherTol) {
      return true
    }
  }
  return false
}

/**
 * Selects the best unoccluded terminal candidate sorted by depth-aware proximity,
 * applying optional `hysteresisPx` (default 4 px) so hover never flickers on the
 * midpoint boundary between two adjacent terminals.
 */
export function pickBestVisibleTerminalCandidate(
  candidates: readonly TerminalCandidate[],
  isOccluded: (candidate: TerminalCandidate) => boolean,
  options: { readonly previousHoveredKey?: string | null; readonly hysteresisPx?: number } = {},
): TerminalCandidate | null {
  if (candidates.length === 0) return null
  const hysteresisPx = options.hysteresisPx ?? TERMINAL_HOVER_HYSTERESIS_PX
  const prevKey = options.previousHoveredKey ?? null

  // Depth-aware ranking: when two candidates overlap within 3 px on screen, prefer nearer depth
  const ordered = [...candidates].sort((a, b) => {
    if (Math.abs(a.screenDistPx - b.screenDistPx) <= 3) {
      return a.cameraDistM - b.cameraDistM
    }
    return a.screenDistPx - b.screenDistPx
  })

  const visible: TerminalCandidate[] = []
  let prevVisible: TerminalCandidate | null = null
  for (const cand of ordered) {
    if (isOccluded(cand)) continue
    visible.push(cand)
    if (prevKey && cand.key === prevKey) {
      prevVisible = cand
    }
    // Once we have both the top visible candidate and resolved any previous hovered candidate, stop early
    if (!prevKey || prevVisible !== null) {
      if (visible.length >= 1 && (!prevKey || prevVisible !== null)) {
        break
      }
    }
  }

  const best = visible[0] ?? null
  if (!best) return null
  if (
    prevVisible &&
    prevVisible.key !== best.key &&
    best.screenDistPx + hysteresisPx >= prevVisible.screenDistPx
  ) {
    return prevVisible
  }
  return best
}

/**
 * Computes exact physical 3D rotor angular displacement (radians) for a motor over `dtSec`.
 * Handles both signed-RPM snapshots (e.g. MNA engine E-05 reverse: rpm < 0, dir = -1)
 * and unsigned-magnitude snapshots (e.g. A-09/A-10 VFD: rpm >= 0, dir = -1 | 0 | 1)
 * without double-negating reverse rotation or dividing angular speed by a dampening constant.
 */
export function computeMotorRotorDeltaRad(
  motorRpm: number,
  motorDirection: -1 | 0 | 1,
  dtSec: number,
): number {
  const speedRpm = Math.abs(motorRpm)
  const dir = motorDirection !== 0 ? Math.sign(motorDirection) : Math.sign(motorRpm)
  if (speedRpm <= 1 || dir === 0 || dtSec <= 0) {
    return 0
  }
  return ((speedRpm * 2 * Math.PI) / 60) * dtSec * dir
}

export interface WorkbenchMountedVisual {
  readonly id: string
  readonly designator: string
  readonly catalogId: string
  readonly engineKind: string
  readonly glbUrl: string
  readonly position: Vec3
  readonly rotationY?: number
  readonly widthM?: number
  readonly motorBridge?: MotorBridgeMode
}

export interface ViewportDeviceVisualState {
  readonly energized?: boolean
  readonly closed?: boolean
  readonly tripped?: boolean
  readonly pressed?: boolean
  readonly armaturePos?: number
  readonly motorRpm?: number
  readonly motorDirection?: -1 | 0 | 1
  readonly lampLit?: boolean
  readonly terminalBoxOpen?: boolean
}

export interface ViewportSimSnapshot {
  readonly devices: Readonly<Record<string, ViewportDeviceVisualState>>
  readonly overcurrentWireIds?: readonly string[]
  readonly energizedWireIds?: readonly string[]
}

export interface ProbeMarkerState {
  readonly redTerminalKey: string | null
  readonly blackTerminalKey: string | null
  readonly voltageProbeTerminalKey: string | null
  readonly voltageProbeLit: boolean
}

export interface DinPlacementPreviewSpec {
  readonly catalogId: string
  readonly label: string
  readonly widthM: number
}

export interface TerminalPickEvent {
  readonly componentId: string
  readonly terminalId: string
  readonly key: string
  readonly shiftKey?: boolean
  readonly altKey?: boolean
}

export interface TerminalHoverInfo {
  readonly componentId: string
  readonly terminalId: string
  readonly key: string
  readonly designator: string
  readonly screenX: number
  readonly screenY: number
  readonly wireCount: number
  readonly hasUnfastenedWire: boolean
}

export interface WirePreviewConfig {
  readonly startKey: string | null
  readonly color: WireColor
}

export interface GuidedWireHintSpec {
  readonly fromKey: string
  readonly toKey: string
  readonly label?: string
}

export interface DinRailPlaceEvent {
  readonly railId: string
  readonly centerX: number
  readonly snappedPosition: Vec3
}

export interface TrainingRoomViewportOptions {
  readonly container: HTMLElement
  readonly sampleAssetUrl?: string
  readonly envHdrUrl?: string
  readonly theme?: ViewportTheme
  readonly reducedMotion?: boolean
  readonly onCameraChange?: (state: CameraFrameState) => void
  readonly onKeyboardFocusChange?: (
    active: KeyboardFocusItem | null,
    pendingStart: KeyboardFocusItem | null,
  ) => void
  readonly onTerminalListChange?: (items: readonly KeyboardFocusItem[]) => void
  readonly onKeyboardConfirm?: (result: KeyboardConfirmResult) => void
  readonly onTerminalPick?: (evt: TerminalPickEvent) => void
  readonly onTerminalHover?: (info: TerminalHoverInfo | null) => void
  readonly onContextualTighten?: (evt: TerminalPickEvent) => void
  readonly onWireClick?: (wireId: string) => void
  readonly onComponentClick?: (componentId: string) => void
  readonly onDinRailPlace?: (evt: DinRailPlaceEvent) => void
  readonly onAutomationTagsUpdate?: (tags: readonly ProjectedAutomationTagAnchor[]) => void
  readonly onAssetStatus?: (status: {
    loaded: boolean
    loadedCount?: number
    terminalCount: number
    error?: string
  }) => void
}

export interface TrainingRoomViewportHandle {
  readonly webglAvailable: boolean
  readonly camera: DualCameraController
  readonly focusRing: KeyboardFocusRing
  enterWorkstationFocus(target?: WorkstationFocusTarget): void
  exitWorkstationFocus(): void
  cancelPendingOrExitFocus?(): boolean
  focusAnchorById(id: string): void
  focusComponentById?(componentId: string): void
  syncSceneLayout(
    components: readonly WorkbenchMountedVisual[],
    wires: readonly WireInstance[],
  ): Promise<void>
  syncWires(wires: readonly WireInstance[]): void
  applySimulationSnapshot(snapshot: ViewportSimSnapshot): void
  applyAutomationSnapshot(snapshot: ViewportAutomationSnapshot | null): void
  setProbeMarkers(state: ProbeMarkerState): void
  setDinPlacementPreview(spec: DinPlacementPreviewSpec | null): void
  setHighlightedWire(wireId: string | null): void
  setSelectedWire?(wireId: string | null): void
  setWrongWireIds?(wireIds: readonly string[]): void
  setRubberBandTargetTerminal?(terminalKey: string | null): void
  focusAutomationStage?(): void
  setHighlightedComponent?(componentId: string | null): void
  setWirePreview?(config: WirePreviewConfig): void
  setGuidedWireHint?(hint: GuidedWireHintSpec | null): void
  setShowCurrentFlow?(enabled: boolean): void
  setKeyboardInteractionMode(mode: KeyboardInteractionMode): void
  setKeyboardEnabled?(enabled: boolean): void
  setTheme(theme: ViewportTheme): void
  dispose(): void
}

interface RoomLightingPalette {
  readonly background: string
  readonly exposure: number
  readonly envIntensity: number
  readonly ambientColor: string
  readonly ambientIntensity: number
  readonly hemiSky: string
  readonly hemiGround: string
  readonly hemiIntensity: number
  readonly keyColor: string
  readonly keyIntensity: number
  readonly fillColor: string
  readonly fillIntensity: number
  readonly wallColor: string
  readonly wainscotColor: string
  readonly cabinetOuterColor: string
  readonly cabinetBezelColor: string
  readonly shelfColor: string
  readonly islandDeckColor: string
  readonly shadowOpacity: number
}

const LIGHT_ROOM_PALETTE: RoomLightingPalette = {
  background: '#f1f3f5',
  exposure: 1.05,
  envIntensity: 0.72,
  ambientColor: '#ffffff',
  ambientIntensity: 0.28,
  hemiSky: '#fafafa',
  hemiGround: '#d4d4d8',
  hemiIntensity: 0.52,
  keyColor: '#fffdf8',
  keyIntensity: 1.65,
  fillColor: '#e4e9ee',
  fillIntensity: 0.54,
  wallColor: '#f4f4f5',
  wainscotColor: '#e4e4e7',
  cabinetOuterColor: '#667a8c',
  cabinetBezelColor: '#3f5263',
  shelfColor: '#52525b',
  islandDeckColor: '#3f3f46',
  shadowOpacity: 0.24,
}

const DARK_ROOM_PALETTE: RoomLightingPalette = {
  background: '#111114',
  exposure: 1.12,
  envIntensity: 0.92,
  ambientColor: '#d4d4d8',
  ambientIntensity: 0.22,
  hemiSky: '#e4e4e7',
  hemiGround: '#18181b',
  hemiIntensity: 0.48,
  keyColor: '#fafafa',
  keyIntensity: 1.75,
  fillColor: '#a1a1aa',
  fillIntensity: 0.50,
  wallColor: '#18181b',
  wainscotColor: '#27272a',
  cabinetOuterColor: '#3f4e5c',
  cabinetBezelColor: '#27272a',
  shelfColor: '#27272a',
  islandDeckColor: '#27272a',
  shadowOpacity: 0.42,
}

const WIRE_HEX_BY_COLOR: Readonly<Record<WireColor, string>> = {
  L1_YELLOW: '#eab308',
  L2_GREEN: '#16a34a',
  L3_RED: '#dc2626',
  N_LIGHT_BLUE: '#0284c7',
  PE_YELLOW_GREEN: '#c6d61b',
  CTRL_BLACK: '#25313c',
  CTRL_RED: '#b91c1c',
  DC24_BROWN: '#8c5327',
  DC0_BLUE: '#1d4ed8',
  DC_WHITE: '#e2eaf0',
}

function createSlottedDuctTexture(theme: ViewportTheme): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 48
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const base = theme === 'dark' ? '#364b5e' : '#8598a8'
  const tooth = theme === 'dark' ? '#4f687f' : '#adbcc9'
  const slot = theme === 'dark' ? '#15202b' : '#4a5c6d'
  const lidRim = theme === 'dark' ? '#637f98' : '#c6d3de'

  ctx.fillStyle = base
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  for (let x = 0; x < canvas.width; x += 14) {
    ctx.fillStyle = tooth
    ctx.fillRect(x, 6, 8, canvas.height - 12)
    ctx.fillStyle = slot
    ctx.fillRect(x + 8, 8, 6, canvas.height - 16)
  }
  ctx.fillStyle = lidRim
  ctx.fillRect(0, 0, canvas.width, 5)
  ctx.fillRect(0, canvas.height - 5, canvas.width, 5)
  ctx.fillStyle = slot
  ctx.fillRect(0, 5, canvas.width, 2)
  ctx.fillRect(0, canvas.height - 7, canvas.width, 2)

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.repeat.set(4, 1)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createDinRailTexture(theme: ViewportTheme): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 48
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height)
  if (theme === 'dark') {
    grad.addColorStop(0, '#d0dee9')
    grad.addColorStop(0.18, '#7d93a6')
    grad.addColorStop(0.5, '#b6c8d6')
    grad.addColorStop(0.82, '#6f8599')
    grad.addColorStop(1, '#4b6073')
  } else {
    grad.addColorStop(0, '#f8fafc')
    grad.addColorStop(0.18, '#a6b6c4')
    grad.addColorStop(0.5, '#e2ebf2')
    grad.addColorStop(0.82, '#91a4b5')
    grad.addColorStop(1, '#687b8c')
  }
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  // Perforated oblong mounting slots down the center of the DIN35 rail
  ctx.fillStyle = theme === 'dark' ? '#1c2a37' : '#4f6273'
  for (let x = 10; x < canvas.width; x += 32) {
    ctx.beginPath()
    ctx.roundRect?.(x, 18, 16, 12, 4)
    if (!ctx.roundRect) ctx.rect(x, 18, 16, 12)
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.repeat.set(5, 1)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createPeStripeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.fillStyle = '#e3c618'
  ctx.fillRect(0, 0, 64, 64)
  ctx.fillStyle = '#1d8f4e'
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(32, 0)
  ctx.lineTo(0, 32)
  ctx.closePath()
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(64, 0)
  ctx.lineTo(64, 32)
  ctx.lineTo(32, 64)
  ctx.lineTo(0, 64)
  ctx.closePath()
  ctx.fill()

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(16, 1)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createDesignatorSprite(text: string, maxAnisotropy?: number): THREE.Sprite | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 88
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const paintLabel = (): void => {
    ctx.save()
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.clearRect(0, 0, 160, 44)
    ctx.fillStyle = 'rgba(15, 61, 76, 0.94)'
    ctx.fillRect(4, 4, 152, 36)
    ctx.strokeStyle = 'rgba(126, 227, 242, 0.85)'
    ctx.lineWidth = 2.5
    ctx.strokeRect(5, 5, 150, 34)
    ctx.fillStyle = '#ffffff'
    ctx.font = `700 20px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 80, 23)
    ctx.restore()
  }
  paintLabel()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = resolveSilkscreenAnisotropy(maxAnisotropy)
  scheduleCanvasTextureFontRedraw(tex, paintLabel)
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true })
  const sprite = new THREE.Sprite(mat)
  sprite.scale.set(0.052, 0.015, 1)
  sprite.renderOrder = 5
  return sprite
}

interface MountedDeviceRuntime {
  readonly spec: WorkbenchMountedVisual
  readonly container: THREE.Group
  readonly asset: LoadedGlbAsset
  readonly labelSprite: THREE.Sprite | null
  readonly faceplateMesh: THREE.Mesh | null
  readonly cadEdgeMaterials: THREE.LineBasicMaterial[]
  readonly terminalPosts: Map<string, TerminalPostHandle>
  readonly pivotRest: Map<string, { pos: THREE.Vector3; rot: THREE.Euler }>
  readonly emitterMeshes: THREE.Mesh[]
  bridgeGroup: THREE.Group | null
  rotorAngle: number
}

interface WireMeshRuntime {
  readonly wire: WireInstance
  readonly mesh: THREE.Mesh
  readonly looseRings: THREE.Mesh[]
}

/**
 * Mounts the Scheme-A dual-bay industrial training room 3D viewport:
 * - Left Bay: Recessed sheet-metal electrical/PLC cabinet, perforated backplane, hat-section DIN35 rails,
 *   copper PE busbar, LED work-light, industrial silkscreen faceplates & physical 3D terminal screws;
 * - Overhead Metallic Cable Tray Bridge linking cabinet to Right Bay;
 * - Right Bay: Spacious 1.96m x 1.16m aluminum-extrusion industrial process island for A-01..A-20;
 * - Khronos NeutralToneMapping + balanced 3-point studio lighting + 2048px soft shadows + contact shadows;
 * - Hover terminal tooltips, curved 3D rubber-band wire preview, guided hint arcs, and 3D I/O tag projection.
 */
/**
 * Builds an overshoot-free piecewise linear `CurvePath` from an obstacle-cleared wire
 * polyline so `TubeGeometry` centerline segments strictly stay on the verified path and
 * never bow back into mounted device bounding boxes (unlike re-fitting a second Catmull-Rom spline).
 */
export function buildSafeWireTubeCurve(
  rawWaypoints: readonly Vec3[],
  obstacles: readonly DeviceObstacleBox[] = [],
  options: { readonly ignoreComponentIds?: readonly string[] } = {},
): {
  readonly polyline: readonly Vec3[]
  readonly curve: THREE.CurvePath<THREE.Vector3>
  readonly tubularSegments: number
} {
  const polyline = buildObstacleClearedWirePolyline(rawWaypoints, obstacles, {
    ignoreComponentIds: options.ignoreComponentIds,
  })
  const curve = new THREE.CurvePath<THREE.Vector3>()
  let totalLen = 0
  for (let i = 0; i < polyline.length - 1; i++) {
    const a = polyline[i]!
    const b = polyline[i + 1]!
    const va = new THREE.Vector3(a[0], a[1], a[2])
    const vb = new THREE.Vector3(b[0], b[1], b[2])
    const segLen = va.distanceTo(vb)
    if (segLen > 1e-5) {
      curve.add(new THREE.LineCurve3(va, vb))
      totalLen += segLen
    }
  }
  const tubularSegments = Math.min(128, Math.max(24, Math.ceil(totalLen / 0.008)))
  return { polyline, curve, tubularSegments }
}

export function mountTrainingRoomViewport(
  options: TrainingRoomViewportOptions,
): TrainingRoomViewportHandle {
  const { container } = options
  let currentTheme: ViewportTheme = options.theme ?? 'light'
  const reducedMotion =
    options.reducedMotion ??
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  const cameraCtrl = new DualCameraController()
  const focusRing = new KeyboardFocusRing()
  let keyboardInteractionMode: KeyboardInteractionMode = 'wire'

  const cameraEmitter = createCameraTelemetryEmitter(options.onCameraChange, 100)
  const terminalHoverEmitter = createTerminalHoverEmitter(options.onTerminalHover)
  const automationTagsEmitter = createAutomationTagsEmitter(options.onAutomationTagsUpdate)

  const syncCameraTelemetry = (nowMs = performance.now(), force = false): void => {
    cameraEmitter.emit(cameraCtrl.getState(), nowMs, force)
  }
  const syncFocusTelemetry = (): void => {
    options.onKeyboardFocusChange?.(focusRing.getActiveItem(), focusRing.getPendingWireStart())
  }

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

  const keysHeld = new Set<string>()
  let dragMode: 'none' | 'right' | 'left-orbit' = 'none'
  let pointerDownButton = -1
  let pointerDownX = 0
  let pointerDownY = 0
  let pointerMovedPx = 0
  let lastPointerX = 0
  let lastPointerY = 0
  let hoveredTerminal: TerminalHoverInfo | null = null
  let rafId = 0
  let lastTimeMs = performance.now()
  let lastTagEmitMs = 0
  let disposed = false

  const enterWorkstationFocus = (
    target: WorkstationFocusTarget = DEFAULT_CABINET_FOCUS_TARGET,
  ): void => {
    cameraCtrl.enterFocus(target, { reducedMotion })
    syncCameraTelemetry()
    syncFocusTelemetry()
  }

  const exitWorkstationFocus = (): void => {
    cameraCtrl.exitFocus({ reducedMotion })
    hoveredTerminal = null
    terminalHoverEmitter.emit(null)
    syncCameraTelemetry()
    syncFocusTelemetry()
  }

  const focusAnchorById = (id: string): void => {
    const selected = focusRing.selectById(id)
    if (!selected) return
    if (cameraCtrl.getState().mode !== 'focus') {
      cameraCtrl.enterFocus(DEFAULT_CABINET_FOCUS_TARGET, { reducedMotion })
      syncCameraTelemetry()
    }
    syncFocusTelemetry()
  }

  let keyboardEnabled = true

  const onKeyDown = (evt: KeyboardEvent): void => {
    if (!keyboardEnabled || evt.defaultPrevented) return
    if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], [role="alertdialog"]')) {
      return
    }
    const tag = (evt.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

    const mode = cameraCtrl.getState().mode
    if (evt.key === 'Escape') {
      if (mode === 'focus') {
        evt.preventDefault()
        if (!focusRing.cancelPending()) {
          exitWorkstationFocus()
        } else {
          syncFocusTelemetry()
        }
      }
      return
    }

    // Contextual quick screwdriver tightening (`E`) on hovered or focused unfastened terminal
    if ((evt.key === 'e' || evt.key === 'E') && mode === 'focus') {
      const target = hoveredTerminal
      if (target) {
        evt.preventDefault()
        options.onContextualTighten?.({
          componentId: target.componentId,
          terminalId: target.terminalId,
          key: target.key,
        })
        return
      }
      const focused = focusRing.getActiveItem()
      if (focused?.terminalId) {
        evt.preventDefault()
        options.onContextualTighten?.({
          componentId: focused.componentId,
          terminalId: focused.terminalId,
          key: focused.id,
        })
        return
      }
    }

    if (mode === 'focus') {
      if (evt.key === 'Tab' || evt.key === 'ArrowRight' || evt.key === 'ArrowDown') {
        evt.preventDefault()
        if (evt.shiftKey && evt.key === 'Tab') {
          focusRing.movePrev()
        } else {
          focusRing.moveNext()
        }
        syncFocusTelemetry()
        return
      }
      if (evt.key === 'ArrowLeft' || evt.key === 'ArrowUp') {
        evt.preventDefault()
        focusRing.movePrev()
        syncFocusTelemetry()
        return
      }
      if (evt.key === 'Enter') {
        evt.preventDefault()
        const res = focusRing.confirmSelection(keyboardInteractionMode)
        syncFocusTelemetry()
        options.onKeyboardConfirm?.(res)
        return
      }
    }

    keysHeld.add(evt.code)
  }

  const onKeyUp = (evt: KeyboardEvent): void => {
    keysHeld.delete(evt.code)
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)

  if (!renderer) {
    syncCameraTelemetry()
    return {
      webglAvailable: false,
      camera: cameraCtrl,
      focusRing,
      enterWorkstationFocus,
      exitWorkstationFocus,
      focusAnchorById,
      focusComponentById: () => {},
      syncSceneLayout: async () => {},
      syncWires: () => {},
      applySimulationSnapshot: () => {},
      applyAutomationSnapshot: () => {},
      setProbeMarkers: () => {},
      setDinPlacementPreview: () => {},
      setHighlightedWire: () => {},
      setSelectedWire: () => {},
      setWrongWireIds: () => {},
      setRubberBandTargetTerminal: () => {},
      focusAutomationStage: () => {},
      setHighlightedComponent: () => {},
      setWirePreview: () => {},
      setGuidedWireHint: () => {},
      setShowCurrentFlow: () => {},
      setKeyboardInteractionMode: (nextMode) => {
        keyboardInteractionMode = nextMode
        if (nextMode !== 'wire') {
          focusRing.cancelPending()
          syncFocusTelemetry()
        }
      },
      setKeyboardEnabled: (enabled) => {
        keyboardEnabled = enabled
        if (!enabled) keysHeld.clear()
      },
      setTheme: () => {},
      dispose: () => {
        disposed = true
        window.removeEventListener('keydown', onKeyDown)
        window.removeEventListener('keyup', onKeyUp)
      },
    }
  }

  // Calibrated Khronos Neutral PBR renderer setup (ADR-005 / DESIGN.md)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
  renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = currentTheme === 'dark' ? 1.12 : 1.05
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const bgColor = new THREE.Color()
  const fog = new THREE.Fog('#e4ecf2', 14, 28)
  scene.background = bgColor
  scene.fog = fog

  const threeCamera = new THREE.PerspectiveCamera(
    48,
    Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
    0.04,
    45,
  )

  // Balanced three-point industrial workshop lighting
  const ambient = new THREE.AmbientLight('#ffffff', 0.28)
  scene.add(ambient)
  const hemi = new THREE.HemisphereLight('#f6fbff', '#c8d6e2', 0.52)
  scene.add(hemi)

  const keyLight = new THREE.DirectionalLight('#fffdf8', 1.65)
  keyLight.position.set(2.4, 4.4, 2.8)
  keyLight.target.position.set(1.1, 1.0, -1.7)
  scene.add(keyLight.target)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.width = 2048
  keyLight.shadow.mapSize.height = 2048
  keyLight.shadow.camera.near = 0.5
  keyLight.shadow.camera.far = 14
  keyLight.shadow.camera.left = -2.8
  keyLight.shadow.camera.right = 3.2
  keyLight.shadow.camera.top = 2.6
  keyLight.shadow.camera.bottom = -1.8
  keyLight.shadow.bias = -0.0004
  keyLight.shadow.normalBias = 0.008
  scene.add(keyLight)

  const fillLight = new THREE.DirectionalLight('#d6e9f8', 0.54)
  fillLight.position.set(-2.6, 2.5, 3.2)
  scene.add(fillLight)

  // Subtle cool rim/overhead strip wash on cabinet face
  const cabinetTaskLight = new THREE.PointLight('#eef8ff', 0.42, 2.2, 2)
  cabinetTaskLight.position.set(0, 1.94, -1.78)
  scene.add(cabinetTaskLight)

  // Offline PMREM environment map for crisp metallic DIN rails, copper & anodized aluminum
  let pmremHandle: OfflinePmremHandle | null = null
  const pmremAbort = new AbortController()
  void createOfflinePmremEnvironment(renderer, {
    hdrUrl: options.envHdrUrl,
    signal: pmremAbort.signal,
  })
    .then((env) => {
      if (disposed) {
        env.dispose()
        return
      }
      pmremHandle = env
      scene.environment = env.texture
    })
    .catch(() => {})

  // Shared industrial procedural textures
  const floorTexLight = createEpoxyFloorTexture('light')
  const floorTexDark = createEpoxyFloorTexture('dark')
  const backplaneTexLight = createPerforatedBackplaneTexture('light')
  const backplaneTexDark = createPerforatedBackplaneTexture('dark')
  const aluTexLight = createAluminumExtrusionTexture('light')
  const aluTexDark = createAluminumExtrusionTexture('dark')
  const esdTexLight = createEsdBenchMatTexture('light')
  const esdTexDark = createEsdBenchMatTexture('dark')
  const safetyStripeTex = createSafetyStripeTexture()
  const contactShadowTex = createRadialContactShadowTexture()
  const railTexLight = createDinRailTexture('light')
  const railTexDark = createDinRailTexture('dark')
  const ductTexLight = createSlottedDuctTexture('light')
  const ductTexDark = createSlottedDuctTexture('dark')
  const peStripeTex = createPeStripeTexture()
  const sharedTerminalAssets = createSharedTerminalPostAssets()

  // =========================================================================
  // 1. Industrial Training Workshop Architectural Shell
  // =========================================================================
  const floorMaterial = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: floorTexLight,
    roughness: 0.72,
    metalness: 0.04,
  })
  const floorPlane = new THREE.Mesh(new THREE.PlaneGeometry(14, 10), floorMaterial)
  floorPlane.rotation.x = -Math.PI / 2
  floorPlane.position.set(1.0, -0.002, 0.2)
  floorPlane.receiveShadow = true
  scene.add(floorPlane)

  const floorGridLight = new THREE.GridHelper(12, 24, '#9db1c2', '#c7d5e0')
  floorGridLight.position.set(1.0, 0.0005, 0.0)
  ;(floorGridLight.material as THREE.Material).transparent = true
  ;(floorGridLight.material as THREE.Material).opacity = 0.28
  const floorGridDark = new THREE.GridHelper(12, 24, '#2c4154', '#1b2a37')
  floorGridDark.position.set(1.0, 0.0005, 0.0)
  ;(floorGridDark.material as THREE.Material).transparent = true
  ;(floorGridDark.material as THREE.Material).opacity = 0.35
  scene.add(floorGridLight, floorGridDark)

  // Lit architectural workshop walls (receiving soft light and shadows)
  const wallMaterial = new THREE.MeshStandardMaterial({
    color: '#e8eff5',
    roughness: 0.92,
    metalness: 0.0,
  })
  const wainscotMaterial = new THREE.MeshStandardMaterial({
    color: '#cfdbe5',
    roughness: 0.82,
    metalness: 0.04,
  })
  const rearWall = new THREE.Mesh(new THREE.PlaneGeometry(14, 5.2), wallMaterial)
  rearWall.position.set(1.0, 2.55, -2.42)
  rearWall.receiveShadow = true
  scene.add(rearWall)

  const rearWainscot = new THREE.Mesh(new THREE.BoxGeometry(14, 1.08, 0.03), wainscotMaterial)
  rearWainscot.position.set(1.0, 0.54, -2.41)
  rearWainscot.receiveShadow = true
  scene.add(rearWainscot)

  // Safety yellow-black floor zone boundary around the dual-bay training island
  const safetyMat = new THREE.MeshStandardMaterial({
    map: safetyStripeTex,
    roughness: 0.55,
    metalness: 0.04,
  })
  const frontZoneStrip = new THREE.Mesh(new THREE.PlaneGeometry(4.65, 0.055), safetyMat)
  frontZoneStrip.rotation.x = -Math.PI / 2
  frontZoneStrip.position.set(1.22, 0.0015, -0.78)
  scene.add(frontZoneStrip)

  // =========================================================================
  // 2. Left Bay: Recessed Sheet-Metal Electrical / PLC Control Cabinet & ESD Bench
  // =========================================================================
  const workstationGroup = new THREE.Group()
  workstationGroup.name = 'Workstation_CabinetMain'

  const backplaneMaterial = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: backplaneTexLight,
    roughness: 0.62,
    metalness: 0.14,
  })
  const backplane = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 1.12), backplaneMaterial)
  backplane.position.set(0, 1.42, -2.06)
  backplane.receiveShadow = true
  workstationGroup.add(backplane)

  const cabinetOuterMat = new THREE.MeshStandardMaterial({
    color: '#667a8c',
    roughness: 0.44,
    metalness: 0.35,
  })
  const cabinetBezelMat = new THREE.MeshStandardMaterial({
    color: '#3f5263',
    roughness: 0.42,
    metalness: 0.42,
  })
  const aluMaterial = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: aluTexLight,
    roughness: 0.32,
    metalness: 0.72,
  })
  const esdBenchMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: esdTexLight,
    roughness: 0.64,
    metalness: 0.04,
  })
  const shelfMaterial = new THREE.MeshStandardMaterial({
    color: '#4c5f70',
    roughness: 0.52,
    metalness: 0.32,
  })

  // Recessed 22cm-deep sheet-metal enclosure cabinet shell
  const cabBackShell = new THREE.Mesh(new THREE.BoxGeometry(1.54, 1.22, 0.04), cabinetOuterMat)
  cabBackShell.position.set(0, 1.42, -2.10)
  cabBackShell.castShadow = true
  cabBackShell.receiveShadow = true

  const cabTopCanopy = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.045, 0.24), cabinetOuterMat)
  cabTopCanopy.position.set(0, 2.01, -1.99)
  cabTopCanopy.castShadow = true
  const cabBotSill = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.04, 0.22), cabinetOuterMat)
  cabBotSill.position.set(0, 0.855, -2.00)
  const cabLeftWall = new THREE.Mesh(new THREE.BoxGeometry(0.042, 1.18, 0.22), cabinetOuterMat)
  cabLeftWall.position.set(-0.749, 1.42, -2.00)
  cabLeftWall.castShadow = true
  const cabRightWall = new THREE.Mesh(new THREE.BoxGeometry(0.042, 1.18, 0.22), cabinetOuterMat)
  cabRightWall.position.set(0.749, 1.42, -2.00)
  cabRightWall.castShadow = true

  // Crisp inner chamfer bezel frame
  const bezelTop = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.024, 0.032), cabinetBezelMat)
  bezelTop.position.set(0, 1.985, -1.91)
  const bezelBot = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.024, 0.032), cabinetBezelMat)
  bezelBot.position.set(0, 0.865, -1.91)
  const bezelLeft = new THREE.Mesh(new THREE.BoxGeometry(0.024, 1.14, 0.032), cabinetBezelMat)
  bezelLeft.position.set(-0.732, 1.42, -1.91)
  const bezelRight = new THREE.Mesh(new THREE.BoxGeometry(0.024, 1.14, 0.032), cabinetBezelMat)
  bezelRight.position.set(0.732, 1.42, -1.91)

  // Overhead integrated LED cabinet work-light bar
  const ledBarFixture = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 0.018, 0.035),
    cabinetBezelMat,
  )
  ledBarFixture.position.set(0, 1.978, -1.96)
  const ledDiffuserMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: '#e0f4ff',
    emissiveIntensity: 1.4,
    roughness: 0.2,
  })
  const ledDiffuser = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.008, 0.022), ledDiffuserMat)
  ledDiffuser.position.set(0, 1.967, -1.96)

  workstationGroup.add(
    cabBackShell,
    cabTopCanopy,
    cabBotSill,
    cabLeftWall,
    cabRightWall,
    bezelTop,
    bezelBot,
    bezelLeft,
    bezelRight,
    ledBarFixture,
    ledDiffuser,
  )

  // ESD Anti-Static Bench Top + 40x40 T-slot aluminum extrusion legs & lower tool shelf
  const benchTop = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.042, 0.62), esdBenchMat)
  benchTop.position.set(0, 0.83, -1.82)
  benchTop.receiveShadow = true
  benchTop.castShadow = true

  const benchEdgeTrim = new THREE.Mesh(new THREE.BoxGeometry(1.63, 0.044, 0.018), cabinetBezelMat)
  benchEdgeTrim.position.set(0, 0.83, -1.505)

  // Rubber anti-vibration motor mounting pad on bench center
  const motorPadMat = new THREE.MeshStandardMaterial({
    color: '#1f2933',
    roughness: 0.88,
    metalness: 0.04,
  })
  const motorPad = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.006, 0.28), motorPadMat)
  motorPad.position.set(0, 0.854, -1.76)
  motorPad.receiveShadow = true

  const legPositions: readonly [number, number][] = [
    [-0.73, -2.06],
    [0.73, -2.06],
    [-0.73, -1.58],
    [0.73, -1.58],
  ]
  for (const [lx, lz] of legPositions) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.81, 0.046), aluMaterial)
    leg.position.set(lx, 0.405, lz)
    leg.castShadow = true
    leg.receiveShadow = true
    workstationGroup.add(leg)
  }
  const frontBeam = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.042, 0.042), aluMaterial)
  frontBeam.position.set(0, 0.22, -1.58)
  const rearBeam = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.042, 0.042), aluMaterial)
  rearBeam.position.set(0, 0.22, -2.06)
  const lowerShelf = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.02, 0.46), shelfMaterial)
  lowerShelf.position.set(0, 0.24, -1.82)
  lowerShelf.receiveShadow = true

  workstationGroup.add(benchTop, benchEdgeTrim, motorPad, frontBeam, rearBeam, lowerShelf)

  // Soft radial contact shadow under electrical workbench
  const benchShadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  })
  const benchShadow = new THREE.Mesh(new THREE.PlaneGeometry(2.05, 1.02), benchShadowMat)
  benchShadow.rotation.x = -Math.PI / 2
  benchShadow.position.set(0, 0.002, -1.82)
  workstationGroup.add(benchShadow)

  // Real profiled hat-section DIN35 zinc-plated steel rails
  const railMaterial = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: railTexLight,
    roughness: 0.28,
    metalness: 0.78,
  })
  const railFlangeMat = new THREE.MeshStandardMaterial({
    color: '#c5d1dc',
    roughness: 0.26,
    metalness: 0.84,
  })
  const addDin35Rail = (y: number): void => {
    const web = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.036, 0.014), railMaterial)
    web.position.set(0, y, -2.048)
    web.castShadow = true
    web.receiveShadow = true
    const topLip = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.005, 0.018), railFlangeMat)
    topLip.position.set(0, y + 0.0175, -2.046)
    const botLip = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.005, 0.018), railFlangeMat)
    botLip.position.set(0, y - 0.0175, -2.046)
    workstationGroup.add(web, topLip, botLip)
  }
  addDin35Rail(1.58)
  addDin35Rail(1.24)

  // 3D Slotted PVC wire ducts
  const ductMaterial = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: ductTexLight,
    roughness: 0.68,
    metalness: 0.02,
  })
  for (const yPos of DEFAULT_CABINET_DUCT_LAYOUT.horizontalDuctYs) {
    const duct = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.044, 0.036), ductMaterial)
    duct.position.set(0, yPos, -2.038)
    duct.castShadow = true
    duct.receiveShadow = true
    workstationGroup.add(duct)
  }
  for (const xPos of [-0.635, 0.635]) {
    const riser = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.86, 0.034), ductMaterial)
    riser.position.set(xPos, 1.42, -2.038)
    riser.castShadow = true
    workstationGroup.add(riser)
  }

  // Bottom brushed electrolytic copper PE grounding busbar
  const copperBusMat = new THREE.MeshStandardMaterial({
    color: '#d97706',
    roughness: 0.24,
    metalness: 0.90,
  })
  const peBusbar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.018, 0.012), copperBusMat)
  peBusbar.position.set(-0.22, 0.905, -2.042)
  peBusbar.castShadow = true
  const peInsulMat = new THREE.MeshStandardMaterial({ color: '#16a34a', roughness: 0.45 })
  for (const ix of [-0.52, 0.08]) {
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.026, 0.018), peInsulMat)
    stand.position.set(ix, 0.905, -2.046)
    workstationGroup.add(stand)
  }
  workstationGroup.add(peBusbar)

  // =========================================================================
  // 3. Scheme A: Overhead Metallic Cable Tray Bridge + Right Bay Industrial Process Island
  // =========================================================================
  const bridgeTrayGroup = new THREE.Group()
  bridgeTrayGroup.name = 'DualBayCableTrayBridge'

  const traySteelMat = new THREE.MeshStandardMaterial({
    color: '#8f9fae',
    roughness: 0.34,
    metalness: 0.76,
  })
  const cableBundleMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.72,
    metalness: 0.08,
  })

  // Overhead cable bridge connecting Control Cabinet (+0.76) -> Process Island (+1.45)
  const bridgeSpan = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.014, 0.14), traySteelMat)
  bridgeSpan.position.set(1.16, 1.88, -2.02)
  bridgeSpan.castShadow = true
  const bridgeRailFront = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.036, 0.01), traySteelMat)
  bridgeRailFront.position.set(1.16, 1.898, -1.95)
  const bridgeRailRear = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.036, 0.01), traySteelMat)
  bridgeRailRear.position.set(1.16, 1.898, -2.09)
  const bridgeCable = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.86, 10), cableBundleMat)
  bridgeCable.rotation.z = Math.PI / 2
  bridgeCable.position.set(1.16, 1.902, -2.02)
  const islandRiserPost = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.06, 0.09), traySteelMat)
  islandRiserPost.position.set(1.52, 1.38, -2.04)
  islandRiserPost.castShadow = true
  bridgeTrayGroup.add(bridgeSpan, bridgeRailFront, bridgeRailRear, bridgeCable, islandRiserPost)
  scene.add(bridgeTrayGroup)

  // Right Bay: Dedicated 1.96m x 1.16m Industrial Aluminum Process Island (X=+2.35, Y=0.86, Z=-1.55)
  const islandGroup = new THREE.Group()
  islandGroup.name = 'IndustrialProcessIsland'

  const islandDeckMat = new THREE.MeshStandardMaterial({
    color: '#3d4f5f',
    roughness: 0.56,
    metalness: 0.28,
  })
  const islandDeck = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.044, 1.16), islandDeckMat)
  islandDeck.position.set(2.35, 0.838, -1.55)
  islandDeck.receiveShadow = true
  islandDeck.castShadow = true
  islandGroup.add(islandDeck)

  // Safety hazard front bumper along island edge
  const islandFrontSafety = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.028, 0.014), safetyMat)
  islandFrontSafety.position.set(2.35, 0.838, -0.964)
  islandGroup.add(islandFrontSafety)

  // 40x40 T-slot aluminum extrusion legs & perimeter framing for Process Island
  const islandLegCoords: readonly [number, number][] = [
    [1.42, -2.08],
    [3.28, -2.08],
    [1.42, -1.02],
    [3.28, -1.02],
  ]
  for (const [lx, lz] of islandLegCoords) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.82, 0.05), aluMaterial)
    leg.position.set(lx, 0.41, lz)
    leg.castShadow = true
    leg.receiveShadow = true
    islandGroup.add(leg)
  }
  const islandFrontRail = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.042, 0.042), aluMaterial)
  islandFrontRail.position.set(2.35, 0.18, -1.02)
  const islandRearRail = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.042, 0.042), aluMaterial)
  islandRearRail.position.set(2.35, 0.18, -2.08)
  const islandLeftRail = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.042, 1.06), aluMaterial)
  islandLeftRail.position.set(1.42, 0.18, -1.55)
  const islandRightRail = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.042, 1.06), aluMaterial)
  islandRightRail.position.set(3.28, 0.18, -1.55)

  // Low rear & right industrial safety guardrail framing the process bay
  const rearGuardTop = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.026, 0.026), aluMaterial)
  rearGuardTop.position.set(2.35, 1.06, -2.11)
  for (const gx of [1.42, 2.35, 3.28]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.22, 0.028), aluMaterial)
    post.position.set(gx, 0.96, -2.11)
    islandGroup.add(post)
  }
  islandGroup.add(islandFrontRail, islandRearRail, islandLeftRail, islandRightRail, rearGuardTop)

  // Soft radial contact shadow under industrial process island
  const islandShadow = new THREE.Mesh(new THREE.PlaneGeometry(2.42, 1.56), benchShadowMat)
  islandShadow.rotation.x = -Math.PI / 2
  islandShadow.position.set(2.35, 0.002, -1.55)
  islandGroup.add(islandShadow)

  const automationStage = new AutomationStageController()
  islandGroup.add(automationStage.root)
  scene.add(islandGroup)

  // =========================================================================
  // 4. Mounted Devices, Wires, Interactive Markers & Guided Visual Helpers
  // =========================================================================
  const devicesGroup = new THREE.Group()
  devicesGroup.name = 'MountedDevicesGroup'
  const wiresGroup = new THREE.Group()
  wiresGroup.name = 'CabinetWiresGroup'
  const markersGroup = new THREE.Group()
  markersGroup.name = 'ProbeAndPlacementMarkers'
  workstationGroup.add(devicesGroup, wiresGroup, markersGroup)

  const focusHitTarget = backplane
  const islandHitTarget = islandDeck
  scene.add(workstationGroup)

  // Highlight rings: focused terminal (amber), pending start (cyan), hovered terminal (bright teal), guided hints
  const focusMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.0055, 0.010, 24),
    new THREE.MeshBasicMaterial({ color: '#d97706', side: THREE.DoubleSide }),
  )
  focusMarker.visible = false
  scene.add(focusMarker)

  const pendingStartMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.0065, 0.0115, 24),
    new THREE.MeshBasicMaterial({ color: '#0284c7', side: THREE.DoubleSide }),
  )
  pendingStartMarker.visible = false
  scene.add(pendingStartMarker)

  const hoverMarkerMat = new THREE.MeshBasicMaterial({
    color: '#06b6d4',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  })
  const hoverMarker = new THREE.Mesh(new THREE.RingGeometry(0.0052, 0.0096, 24), hoverMarkerMat)
  hoverMarker.visible = false
  scene.add(hoverMarker)

  // Guided next-wire hint dual rings + translucent guide arc
  const guideStartRing = new THREE.Mesh(
    new THREE.RingGeometry(0.0075, 0.013, 28),
    new THREE.MeshBasicMaterial({ color: '#00a8b5', side: THREE.DoubleSide, transparent: true, opacity: 0.95 }),
  )
  const guideEndRing = new THREE.Mesh(
    new THREE.RingGeometry(0.0075, 0.013, 28),
    new THREE.MeshBasicMaterial({ color: '#f59e0b', side: THREE.DoubleSide, transparent: true, opacity: 0.95 }),
  )
  guideStartRing.visible = false
  guideEndRing.visible = false
  scene.add(guideStartRing, guideEndRing)

  let guideArcMesh: THREE.Mesh | null = null
  let rubberBandMesh: THREE.Mesh | null = null

  // Probe & voltage tester markers
  const createProbeTipMesh = (colorHex: string): THREE.Mesh => {
    const geo = new THREE.ConeGeometry(0.0045, 0.036, 12)
    geo.rotateX(Math.PI / 2)
    geo.translate(0, 0, 0.018)
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.32,
      metalness: 0.35,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.visible = false
    return mesh
  }
  const redProbeMesh = createProbeTipMesh('#dc2626')
  const blackProbeMesh = createProbeTipMesh('#1e293b')
  const voltageProbeMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.0075, 16, 12),
    new THREE.MeshBasicMaterial({ color: '#f97316' }),
  )
  voltageProbeMesh.visible = false
  markersGroup.add(redProbeMesh, blackProbeMesh, voltageProbeMesh)

  // DIN35 placement ghost preview box
  const dinGhostMat = new THREE.MeshBasicMaterial({
    color: '#16a34a',
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  })
  const dinGhostBox = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.082, 0.068), dinGhostMat)
  dinGhostBox.visible = false
  markersGroup.add(dinGhostBox)

  // Runtime registries
  const mountedDevices = new Map<string, MountedDeviceRuntime>()
  const terminalWorldPos = new Map<string, THREE.Vector3>()
  const terminalMetaMap = new Map<string, { componentId: string; terminalId: string; designator: string }>()
  let wireRuntimes: WireMeshRuntime[] = []
  let currentWires: readonly WireInstance[] = []
  let latestSnapshot: ViewportSimSnapshot = { devices: {} }
  let probeState: ProbeMarkerState = {
    redTerminalKey: null,
    blackTerminalKey: null,
    voltageProbeTerminalKey: null,
    voltageProbeLit: false,
  }
  let dinPreviewSpec: DinPlacementPreviewSpec | null = null
  let lastValidDinPlacement: DinRailPlaceEvent | null = null
  let highlightedWireId: string | null = null
  let selectedWireId: string | null = null
  let wrongWireIdSet = new Set<string>()
  let highlightedComponentId: string | null = null
  let showCurrentFlow = false
  let wirePreviewCfg: WirePreviewConfig = { startKey: null, color: 'L1_YELLOW' }
  let activeGuideHint: GuidedWireHintSpec | null = null
  let layoutGeneration = 0
  let layoutAbort: AbortController | null = null

  const applyTheme = (theme: ViewportTheme): void => {
    currentTheme = theme
    const p = theme === 'dark' ? DARK_ROOM_PALETTE : LIGHT_ROOM_PALETTE
    renderer.toneMappingExposure = p.exposure
    scene.environmentIntensity = p.envIntensity
    bgColor.set(p.background)
    fog.color.set(p.background)
    ambient.color.set(p.ambientColor)
    ambient.intensity = p.ambientIntensity
    hemi.color.set(p.hemiSky)
    hemi.groundColor.set(p.hemiGround)
    hemi.intensity = p.hemiIntensity
    keyLight.color.set(p.keyColor)
    keyLight.intensity = p.keyIntensity
    fillLight.color.set(p.fillColor)
    fillLight.intensity = p.fillIntensity
    wallMaterial.color.set(p.wallColor)
    wainscotMaterial.color.set(p.wainscotColor)
    cabinetOuterMat.color.set(p.cabinetOuterColor)
    cabinetBezelMat.color.set(p.cabinetBezelColor)
    shelfMaterial.color.set(p.shelfColor)
    islandDeckMat.color.set(p.islandDeckColor)
    benchShadowMat.opacity = p.shadowOpacity
    floorMaterial.map = theme === 'dark' ? floorTexDark : floorTexLight
    floorMaterial.needsUpdate = true
    backplaneMaterial.map = theme === 'dark' ? backplaneTexDark : backplaneTexLight
    backplaneMaterial.needsUpdate = true
    aluMaterial.map = theme === 'dark' ? aluTexDark : aluTexLight
    aluMaterial.needsUpdate = true
    esdBenchMat.map = theme === 'dark' ? esdTexDark : esdTexLight
    esdBenchMat.needsUpdate = true
    railMaterial.map = theme === 'dark' ? railTexDark : railTexLight
    railMaterial.needsUpdate = true
    ductMaterial.map = theme === 'dark' ? ductTexDark : ductTexLight
    ductMaterial.needsUpdate = true
    floorGridLight.visible = theme === 'light'
    floorGridDark.visible = theme === 'dark'
    for (const rt of mountedDevices.values()) {
      updateCadEdgeTheme(rt.cadEdgeMaterials, theme)
    }
  }
  applyTheme(currentTheme)

  const disposeRubberBand = (): void => {
    if (rubberBandMesh) {
      markersGroup.remove(rubberBandMesh)
      rubberBandMesh.geometry.dispose()
      if (rubberBandMesh.material instanceof THREE.Material) rubberBandMesh.material.dispose()
      rubberBandMesh = null
    }
  }

  const updateRubberBandToPoint = (targetPoint: THREE.Vector3 | null, invalid = false): void => {
    disposeRubberBand()
    if (!wirePreviewCfg.startKey || !targetPoint) return
    const startPos = terminalWorldPos.get(wirePreviewCfg.startKey)
    if (!startPos) return
    const a = startPos.clone().add(new THREE.Vector3(0, 0, 0.008))
    const b = targetPoint.clone()
    if (a.distanceTo(b) < 0.004) return
    const mid = a.clone().lerp(b, 0.5)
    mid.z += Math.min(0.075, 0.025 + a.distanceTo(b) * 0.14)
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b)
    const geo = new THREE.TubeGeometry(curve, 20, 0.0022, 6, false)
    const mat = new THREE.MeshStandardMaterial({
      color: invalid ? '#ef4444' : WIRE_HEX_BY_COLOR[wirePreviewCfg.color] ?? '#0284c7',
      emissive: invalid ? '#dc2626' : '#0284c7',
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.82,
      roughness: 0.35,
    })
    rubberBandMesh = new THREE.Mesh(geo, mat)
    rubberBandMesh.raycast = () => {}
    markersGroup.add(rubberBandMesh)
  }

  const rebuildGuideHintVisuals = (): void => {
    if (guideArcMesh) {
      markersGroup.remove(guideArcMesh)
      guideArcMesh.geometry.dispose()
      if (guideArcMesh.material instanceof THREE.Material) guideArcMesh.material.dispose()
      guideArcMesh = null
    }
    if (!activeGuideHint) {
      guideStartRing.visible = false
      guideEndRing.visible = false
      return
    }
    const fromPos = terminalWorldPos.get(activeGuideHint.fromKey)
    const toPos = terminalWorldPos.get(activeGuideHint.toKey)
    if (!fromPos || !toPos) {
      guideStartRing.visible = false
      guideEndRing.visible = false
      return
    }
    const a = fromPos.clone().add(new THREE.Vector3(0, 0, 0.009))
    const b = toPos.clone().add(new THREE.Vector3(0, 0, 0.009))
    const mid = a.clone().lerp(b, 0.5)
    mid.z += Math.min(0.11, 0.035 + a.distanceTo(b) * 0.2)
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b)
    const geo = new THREE.TubeGeometry(curve, 28, 0.0026, 8, false)
    const mat = new THREE.MeshBasicMaterial({
      color: '#00a8b5',
      transparent: true,
      opacity: 0.65,
    })
    guideArcMesh = new THREE.Mesh(geo, mat)
    guideArcMesh.raycast = () => {}
    markersGroup.add(guideArcMesh)
  }

  const refreshTerminalScrewTightness = (): void => {
    const looseTerminals = new Set<string>()
    for (const w of currentWires) {
      if (!w.screwTightened) {
        looseTerminals.add(terminalKey(w.fromComponentId, w.fromTerminalId))
        looseTerminals.add(terminalKey(w.toComponentId, w.toTerminalId))
      }
    }
    for (const [compId, rt] of mountedDevices.entries()) {
      for (const [termId, post] of rt.terminalPosts.entries()) {
        post.setLoose(looseTerminals.has(terminalKey(compId, termId)))
      }
    }
  }

  // Pooled wire insulation materials & shared unfastened ring assets (avoids per-wire clones/shader churn)
  type WireEmissiveKind = 'base' | 'overcurrent' | 'wrong' | 'selected' | 'highlight' | 'live'
  const wireMaterialPool = new Map<string, THREE.MeshStandardMaterial>()
  const sharedLooseRingGeo = new THREE.RingGeometry(0.0048, 0.0085, 16)
  const sharedLooseRingMat = new THREE.MeshBasicMaterial({
    color: '#f59e0b',
    side: THREE.DoubleSide,
  })

  const getSharedWireMaterial = (
    color: WireColor,
    emissiveKind: WireEmissiveKind,
    dimmed: boolean,
  ): THREE.MeshStandardMaterial => {
    const poolKey = `${color}|${emissiveKind}|${dimmed ? 'dim' : 'full'}`
    const cached = wireMaterialPool.get(poolKey)
    if (cached) return cached

    const mat = new THREE.MeshStandardMaterial({
      color: WIRE_HEX_BY_COLOR[color] ?? '#25313c',
      map: color === 'PE_YELLOW_GREEN' ? peStripeTex : null,
      roughness: 0.38,
      metalness: 0.06,
      transparent: dimmed,
      opacity: dimmed ? 0.22 : 1.0,
      depthWrite: !dimmed,
    })
    if (emissiveKind === 'overcurrent') {
      mat.emissive.set('#dc2626')
      mat.emissiveIntensity = 0.85
    } else if (emissiveKind === 'wrong') {
      mat.emissive.set('#dc2626')
      mat.emissiveIntensity = 0.65
    } else if (emissiveKind === 'selected') {
      mat.emissive.set('#f59e0b')
      mat.emissiveIntensity = 0.65
    } else if (emissiveKind === 'highlight') {
      mat.emissive.set('#0284c7')
      mat.emissiveIntensity = 0.55
    } else if (emissiveKind === 'live') {
      mat.emissive.set('#22c55e')
      mat.emissiveIntensity = 0.36
    }
    wireMaterialPool.set(poolKey, mat)
    return mat
  }

  const clearWireMeshes = (): void => {
    for (const wr of wireRuntimes) {
      wiresGroup.remove(wr.mesh)
      wr.mesh.geometry.dispose()
      for (const ring of wr.looseRings) {
        wiresGroup.remove(ring)
      }
    }
    wireRuntimes = []
  }

  const rebuildMotorBridgeBars = (rt: MountedDeviceRuntime, mode: MotorBridgeMode | undefined): void => {
    if (rt.bridgeGroup) {
      rt.container.remove(rt.bridgeGroup)
      rt.bridgeGroup.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          if (o.material instanceof THREE.Material) o.material.dispose()
        }
      })
      rt.bridgeGroup = null
    }
    if (rt.spec.engineKind !== 'MOTOR_3P' || !mode || mode === 'NONE') return

    const u1 = rt.asset.anchors.terminals.get('TERM__U1')
    const v1 = rt.asset.anchors.terminals.get('TERM__V1')
    const w1 = rt.asset.anchors.terminals.get('TERM__W1')
    const u2 = rt.asset.anchors.terminals.get('TERM__U2')
    const v2 = rt.asset.anchors.terminals.get('TERM__V2')
    const w2 = rt.asset.anchors.terminals.get('TERM__W2')
    if (!u1 || !v1 || !w1 || !u2 || !v2 || !w2) return

    const group = new THREE.Group()
    group.name = 'MotorBridgeBars'
    const copperMat = new THREE.MeshStandardMaterial({
      color: '#d97706',
      roughness: 0.24,
      metalness: 0.90,
    })

    const addBar = (aObj: THREE.Object3D, bObj: THREE.Object3D): void => {
      const a = new THREE.Vector3()
      const b = new THREE.Vector3()
      aObj.getWorldPosition(a)
      bObj.getWorldPosition(b)
      rt.container.worldToLocal(a)
      rt.container.worldToLocal(b)
      const dir = b.clone().sub(a)
      const len = Math.max(0.008, dir.length())
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.0025, len + 0.004), copperMat.clone())
      bar.position.copy(a).add(b).multiplyScalar(0.5)
      bar.position.y += 0.003
      bar.lookAt(rt.container.localToWorld(b.clone()))
      group.add(bar)
    }

    if (mode === 'Y') {
      addBar(w2, u2)
      addBar(u2, v2)
    } else if (mode === 'DELTA') {
      addBar(u1, w2)
      addBar(v1, u2)
      addBar(w1, v2)
    }

    copperMat.dispose()
    rt.container.add(group)
    rt.bridgeGroup = group
  }

  const refreshTerminalIndexAndFocusRing = (): void => {
    workstationGroup.updateWorldMatrix(true, true)
    terminalWorldPos.clear()
    terminalMetaMap.clear()
    const focusItems: KeyboardFocusItem[] = []
    const worldPos = new THREE.Vector3()

    for (const [compId, rt] of mountedDevices.entries()) {
      for (const [anchorName, obj] of rt.asset.anchors.terminals.entries()) {
        obj.getWorldPosition(worldPos)
        const termId = anchorName.replace(/^TERM__/, '')
        const key = terminalKey(compId, termId)
        terminalWorldPos.set(key, worldPos.clone())
        terminalMetaMap.set(key, {
          componentId: compId,
          terminalId: termId,
          designator: rt.spec.designator,
        })
        focusItems.push({
          id: key,
          kind: 'terminal',
          componentId: compId,
          terminalId: termId,
          label: `${rt.spec.designator} · ${termId}`,
          worldPosition: [worldPos.x, worldPos.y, worldPos.z + 0.004],
        })
      }
    }

    focusRing.setItems(focusItems)
    options.onTerminalListChange?.(focusItems)
    syncFocusTelemetry()
    updateProbeMarkerMeshes()
    rebuildGuideHintVisuals()
  }

  const updateProbeMarkerMeshes = (): void => {
    const place = (mesh: THREE.Object3D, key: string | null, visible = true): void => {
      if (!key || !visible) {
        mesh.visible = false
        return
      }
      const pos = terminalWorldPos.get(key)
      if (!pos) {
        mesh.visible = false
        return
      }
      mesh.visible = true
      mesh.position.set(pos.x, pos.y, pos.z + 0.005)
    }
    place(redProbeMesh, probeState.redTerminalKey)
    place(blackProbeMesh, probeState.blackTerminalKey)
    place(voltageProbeMesh, probeState.voltageProbeTerminalKey, true)
    if (voltageProbeMesh.material instanceof THREE.MeshBasicMaterial) {
      voltageProbeMesh.material.color.set(probeState.voltageProbeLit ? '#f97316' : '#64748b')
    }
  }

  const applyWireEmissives = (): void => {
    const overSet = new Set(latestSnapshot.overcurrentWireIds ?? [])
    const energizedSet = new Set(latestSnapshot.energizedWireIds ?? [])
    const focusTermKey = hoveredTerminal?.key ?? null
    const focusActive = Boolean(selectedWireId || highlightedWireId || focusTermKey)

    for (const wr of wireRuntimes) {
      const isOver = overSet.has(wr.wire.id)
      const isWrong = wrongWireIdSet.has(wr.wire.id)
      const isSelected = selectedWireId === wr.wire.id
      const isHi = highlightedWireId === wr.wire.id
      const touchesHoveredTerm =
        focusTermKey !== null &&
        (terminalKey(wr.wire.fromComponentId, wr.wire.fromTerminalId) === focusTermKey ||
          terminalKey(wr.wire.toComponentId, wr.wire.toTerminalId) === focusTermKey)
      const isAssociated = isSelected || isHi || touchesHoveredTerm || isWrong || isOver
      const isLiveFlow = showCurrentFlow && energizedSet.has(wr.wire.id)

      const dimmed = focusActive && !isAssociated
      let emissiveKind: WireEmissiveKind = 'base'
      if (isOver) {
        emissiveKind = 'overcurrent'
      } else if (isWrong) {
        emissiveKind = 'wrong'
      } else if (isSelected) {
        emissiveKind = 'selected'
      } else if (isHi || touchesHoveredTerm) {
        emissiveKind = 'highlight'
      } else if (isLiveFlow) {
        emissiveKind = 'live'
      }

      const targetMat = getSharedWireMaterial(wr.wire.color, emissiveKind, dimmed)
      if (wr.mesh.material !== targetMat) {
        wr.mesh.material = targetMat
      }
    }
  }

  const applyComponentHighlight = (): void => {
    for (const [compId, rt] of mountedDevices.entries()) {
      const isTarget = highlightedComponentId === compId
      rt.asset.root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || obj.name.startsWith('Faceplate_')) return
        const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            m.emissive.set(isTarget ? '#00798c' : '#000000')
            m.emissiveIntensity = isTarget ? 0.32 : 0
          }
        }
      })
    }
  }

  const collectDeviceObstacleBoxes = (): DeviceObstacleBox[] => {
    workstationGroup.updateWorldMatrix(true, true)
    const boxes: DeviceObstacleBox[] = []
    const tempBox = new THREE.Box3()
    for (const [compId, rt] of mountedDevices.entries()) {
      tempBox.setFromObject(rt.asset.root)
      if (tempBox.isEmpty()) continue
      boxes.push({
        componentId: compId,
        minX: tempBox.min.x,
        maxX: tempBox.max.x,
        minY: tempBox.min.y,
        maxY: tempBox.max.y,
        minZ: tempBox.min.z,
        maxZ: tempBox.max.z,
      })
    }
    return boxes
  }

  const rebuildWireMeshes = (wires: readonly WireInstance[]): void => {
    currentWires = wires
    clearWireMeshes()

    const deviceObstacles = collectDeviceObstacleBoxes()

    wires.forEach((wire, idx) => {
      const fromKey = terminalKey(wire.fromComponentId, wire.fromTerminalId)
      const toKey = terminalKey(wire.toComponentId, wire.toTerminalId)
      const fromVec = terminalWorldPos.get(fromKey)
      const toVec = terminalWorldPos.get(toKey)
      if (!fromVec || !toVec) return

      const fromTuple: Vec3 = [fromVec.x, fromVec.y, fromVec.z + 0.0045]
      const toTuple: Vec3 = [toVec.x, toVec.y, toVec.z + 0.0045]
      const endpointIds = [wire.fromComponentId, wire.toComponentId]

      const isBenchRoute = fromTuple[1] < 1.05 || toTuple[1] < 1.05
      let waypoints: Vec3[]
      if (wire.waypoints.length >= 2) {
        waypoints = [fromTuple, ...wire.waypoints.slice(1, -1), toTuple]
      } else if (isBenchRoute) {
        // Route cabinet-to-motor wires cleanly through the lower horizontal PVC duct (y=1.02)
        // and out over the ESD bench surface while avoiding mounted device housings
        waypoints = routeBenchWireThroughDucts(fromTuple, toTuple, idx, {
          obstacles: deviceObstacles,
          ignoreComponentIds: endpointIds,
        })
      } else {
        const routed = routeWireThroughDucts(fromTuple, toTuple, DEFAULT_CABINET_DUCT_LAYOUT, {
          obstacles: deviceObstacles,
          ignoreComponentIds: endpointIds,
        })
        const zJitter = ((idx % 7) - 3) * 0.0018
        waypoints = routed.map((pt, pIdx) =>
          pIdx === 0 || pIdx === routed.length - 1 ? pt : [pt[0], pt[1], pt[2] + zJitter],
        )
      }

      if (waypoints.length < 2) return
      // Run BOTH archived-waypoint wires and freshly routed wires through segment-level obstacle
      // detouring + piecewise-linear CurvePath so TubeGeometry never penetrates device housings.
      const { curve: safeCurve, tubularSegments } = buildSafeWireTubeCurve(
        waypoints,
        deviceObstacles,
        { ignoreComponentIds: endpointIds },
      )
      if (safeCurve.curves.length === 0) return
      const radius = Math.min(0.0032, Math.max(0.0015, 0.0011 + Math.sqrt(wire.crossSectionMm2) * 0.0008))
      const geo = new THREE.TubeGeometry(safeCurve, tubularSegments, radius, 8, false)
      const mat = getSharedWireMaterial(wire.color, 'base', false)

      const mesh = new THREE.Mesh(geo, mat)
      mesh.userData.wireId = wire.id
      // Thin cabinet wires skip dynamic shadow-map rendering to save low-end iGPU draw budget
      mesh.castShadow = false
      mesh.receiveShadow = false
      wiresGroup.add(mesh)

      const looseRings: THREE.Mesh[] = []
      if (!wire.screwTightened) {
        for (const endPos of [fromTuple, toTuple]) {
          const ring = new THREE.Mesh(sharedLooseRingGeo, sharedLooseRingMat)
          ring.position.set(endPos[0], endPos[1], endPos[2] + 0.003)
          wiresGroup.add(ring)
          looseRings.push(ring)
        }
      }

      wireRuntimes.push({ wire, mesh, looseRings })
    })

    refreshTerminalScrewTightness()
    applyWireEmissives()
  }

  const wireSyncGuard = createWireMeshSyncGuard((wires) => {
    rebuildWireMeshes(wires)
  })

  const disposeMountedDevice = (rt: MountedDeviceRuntime): void => {
    devicesGroup.remove(rt.container)
    if (rt.labelSprite) {
      rt.labelSprite.material.map?.dispose()
      rt.labelSprite.material.dispose()
    }
    if (rt.faceplateMesh) {
      rt.faceplateMesh.geometry.dispose()
      if (rt.faceplateMesh.material instanceof THREE.MeshStandardMaterial) {
        rt.faceplateMesh.material.map?.dispose()
        rt.faceplateMesh.material.dispose()
      }
    }
    for (const edgeMat of rt.cadEdgeMaterials) {
      edgeMat.dispose()
    }
    rt.asset.root.traverse((o) => {
      if (o instanceof THREE.LineSegments) {
        o.geometry.dispose()
      }
    })
    for (const em of rt.emitterMeshes) {
      em.geometry.dispose()
      if (em.material instanceof THREE.Material) em.material.dispose()
    }
    if (rt.bridgeGroup) {
      rt.bridgeGroup.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          if (o.material instanceof THREE.Material) o.material.dispose()
        }
      })
    }
    rt.asset.dispose()
  }

  const syncSceneLayout = async (
    components: readonly WorkbenchMountedVisual[],
    wires: readonly WireInstance[],
  ): Promise<void> => {
    layoutGeneration += 1
    const myGen = layoutGeneration
    layoutAbort?.abort()
    const abortCtrl = new AbortController()
    layoutAbort = abortCtrl

    const wantedIds = new Set(components.map((c) => c.id))
    for (const [id, rt] of mountedDevices.entries()) {
      if (!wantedIds.has(id)) {
        disposeMountedDevice(rt)
        mountedDevices.delete(id)
      }
    }

    let firstError: string | undefined

    await Promise.all(
      components.map(async (spec) => {
        const existing = mountedDevices.get(spec.id)
        if (existing && existing.spec.glbUrl === spec.glbUrl) {
          existing.container.position.set(spec.position[0], spec.position[1], spec.position[2])
          existing.container.rotation.y = spec.rotationY ?? 0
          if (existing.spec.motorBridge !== spec.motorBridge) {
            rebuildMotorBridgeBars(existing, spec.motorBridge)
          }
          mountedDevices.set(spec.id, { ...existing, spec })
          return
        }
        if (existing) {
          disposeMountedDevice(existing)
          mountedDevices.delete(spec.id)
        }

        try {
          const asset = await loadGlbAssetWithAnchors(spec.glbUrl, {
            signal: abortCtrl.signal,
          })
          if (disposed || myGen !== layoutGeneration) {
            asset.dispose()
            return
          }

          asset.root.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.castShadow = true
              obj.receiveShadow = true
              obj.userData.componentId = spec.id
              const mats = Array.isArray(obj.material)
                ? obj.material
                : obj.material
                  ? [obj.material]
                  : []
              for (const m of mats) {
                // Calibrate washed-out untextured pale CAD shells on 3-phase motors to realistic cast-iron blue-gray
                if (
                  spec.engineKind === 'MOTOR_3P' &&
                  m instanceof THREE.MeshStandardMaterial &&
                  !m.map &&
                  m.color.r > 0.45 &&
                  m.color.g > 0.45 &&
                  m.color.b > 0.50
                ) {
                  m.color.set('#3b5164')
                  m.roughness = 0.48
                  m.metalness = 0.44
                  m.needsUpdate = true
                }
                if (m.transparent || m.opacity < 0.99) {
                  m.transparent = true
                  m.depthWrite = false
                  obj.renderOrder = 2
                  m.needsUpdate = true
                }
              }
            }
          })

          // Add subtle SolidWorks-grade CAD crease lines so light DIN enclosures pop crisply
          const cadEdgeMaterials = attachSubtleCadEdges(asset.root, currentTheme, {
            thresholdAngle: 36,
            maxMeshTris: 8_500,
          })

          const devContainer = new THREE.Group()
          devContainer.name = `Mounted_${spec.id}`
          devContainer.userData.componentId = spec.id
          devContainer.position.set(spec.position[0], spec.position[1], spec.position[2])
          devContainer.rotation.y = spec.rotationY ?? 0

          asset.root.updateMatrixWorld(true)
          const box = new THREE.Box3().setFromObject(asset.root)
          const size = box.getSize(new THREE.Vector3())
          const center = box.getCenter(new THREE.Vector3())
          if (spec.engineKind === 'MOTOR_3P') {
            asset.root.position.set(-center.x, -box.min.y, -center.z)
          } else {
            asset.root.position.set(-center.x, -center.y, -box.min.z)
          }
          devContainer.add(asset.root)

          // Mount crisp industrial faceplate silkscreen decal on rectangular DIN housings
          const gpuMaxAnisotropy = renderer.capabilities.getMaxAnisotropy()
          const faceplateMesh = createDeviceFaceplateMesh({
            designator: spec.designator,
            engineKind: spec.engineKind,
            catalogId: spec.catalogId,
            widthM: size.x,
            heightM: size.y,
            maxAnisotropy: gpuMaxAnisotropy,
          })
          if (faceplateMesh) {
            faceplateMesh.position.set(0, size.y * 0.14, size.z + 0.0014)
            faceplateMesh.userData.componentId = spec.id
            devContainer.add(faceplateMesh)
          }

          const labelSprite = createDesignatorSprite(spec.designator, gpuMaxAnisotropy)
          if (labelSprite) {
            const topY =
              spec.engineKind === 'MOTOR_3P'
                ? size.y + 0.025
                : size.y * 0.5 + 0.017
            labelSprite.position.set(0, topY, 0.045)
            devContainer.add(labelSprite)
          }

          // Mount physical 3D nickel-plated recessed screw-clamp terminal posts on every TERM__*
          const terminalPosts = new Map<string, TerminalPostHandle>()
          for (const [anchorName, termNode] of asset.anchors.terminals.entries()) {
            const termId = anchorName.replace(/^TERM__/, '')
            const post = createTerminalPostInstance(sharedTerminalAssets)
            termNode.add(post.group)
            terminalPosts.set(termId, post)
          }

          const pivotRest = new Map<string, { pos: THREE.Vector3; rot: THREE.Euler }>()
          for (const [pName, pNode] of asset.anchors.pivots.entries()) {
            pivotRest.set(pName, {
              pos: pNode.position.clone(),
              rot: pNode.rotation.clone(),
            })
          }

          const emitterMeshes: THREE.Mesh[] = []
          for (const [, emitNode] of asset.anchors.emitters.entries()) {
            const orb = new THREE.Mesh(
              new THREE.SphereGeometry(0.0048, 12, 10),
              new THREE.MeshBasicMaterial({ color: '#64748b' }),
            )
            emitNode.add(orb)
            emitterMeshes.push(orb)
          }

          devicesGroup.add(devContainer)
          const rt: MountedDeviceRuntime = {
            spec,
            container: devContainer,
            asset,
            labelSprite,
            faceplateMesh,
            cadEdgeMaterials,
            terminalPosts,
            pivotRest,
            emitterMeshes,
            bridgeGroup: null,
            rotorAngle: 0,
          }
          devContainer.updateWorldMatrix(true, true)
          rebuildMotorBridgeBars(rt, spec.motorBridge)
          mountedDevices.set(spec.id, rt)
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return
          firstError = err instanceof Error ? err.message : String(err)
        }
      }),
    )

    if (disposed || myGen !== layoutGeneration) return
    refreshTerminalIndexAndFocusRing()
    wireSyncGuard.reset()
    wireSyncGuard.sync(wires)
    applyComponentHighlight()
    options.onAssetStatus?.({
      loaded: mountedDevices.size > 0 && !firstError,
      loadedCount: mountedDevices.size,
      terminalCount: terminalWorldPos.size,
      error: firstError,
    })
  }

  if (options.sampleAssetUrl) {
    void syncSceneLayout(
      [
        {
          id: 'qf1',
          designator: 'QF1',
          catalogId: 'mcb-3p',
          engineKind: 'MCB_3P',
          glbUrl: options.sampleAssetUrl,
          position: [-0.027, 1.58, -2.04],
          widthM: 0.054,
        },
      ],
      [],
    )
  }

  const applySimulationSnapshot = (snapshot: ViewportSimSnapshot): void => {
    latestSnapshot = snapshot
    applyWireEmissives()
  }

  const stepDeviceKinematics = (dtSec: number): void => {
    for (const [compId, rt] of mountedDevices.entries()) {
      const st = latestSnapshot.devices[compId]
      for (const [pName, pNode] of rt.asset.anchors.pivots.entries()) {
        const rest = rt.pivotRest.get(pName)
        if (!rest) continue

        if (pName.includes('ROTOR')) {
          const rpm = st?.motorRpm ?? 0
          const dir = st?.motorDirection ?? 0
          rt.rotorAngle += computeMotorRotorDeltaRad(rpm, dir, dtSec)
          pNode.rotation.z = rest.rot.z + rt.rotorAngle
        } else if (pName.includes('HANDLE')) {
          const closed = st?.closed ?? false
          const tripped = st?.tripped ?? false
          const targetRot = tripped ? -0.45 : closed ? 0.35 : -0.28
          pNode.rotation.x = rest.rot.x + targetRot
        } else if (pName.includes('ARMATURE')) {
          const pull = st?.armaturePos ?? 0
          pNode.position.z = rest.pos.z - pull * 0.01
        } else if (pName.includes('CAP')) {
          pNode.position.z = rest.pos.z - (st?.pressed ? 0.007 : 0)
        } else if (pName.includes('BOX_COVER')) {
          const open = st?.terminalBoxOpen ?? false
          pNode.position.y = rest.pos.y + (open ? 0.045 : 0)
          pNode.rotation.x = rest.rot.x - (open ? 0.38 : 0)
        }
      }

      for (const em of rt.emitterMeshes) {
        if (!(em.material instanceof THREE.MeshBasicMaterial)) continue
        if (st?.tripped) {
          em.material.color.set('#ef4444')
        } else if (st?.lampLit || (st?.armaturePos ?? 0) > 0.5 || st?.energized) {
          em.material.color.set('#22c55e')
        } else {
          em.material.color.set('#475569')
        }
      }
    }
  }

  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const cabinetPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 2.04)
  const planeHit = new THREE.Vector3()

  const getExistingDinSpans = (): Din35MountedSpan[] => {
    const spans: Din35MountedSpan[] = []
    for (const rt of mountedDevices.values()) {
      for (const rail of DEFAULT_CABINET_DIN35_RAILS) {
        if (Math.abs(rt.spec.position[1] - rail.y) < 0.06) {
          spans.push({
            componentId: rt.spec.id,
            railId: rail.id,
            centerX: rt.spec.position[0],
            widthM: rt.spec.widthM ?? 0.065,
          })
          break
        }
      }
    }
    return spans
  }

  const countTerminalWires = (key: string): { wireCount: number; hasUnfastenedWire: boolean } => {
    let wireCount = 0
    let hasUnfastenedWire = false
    for (const w of currentWires) {
      const k1 = terminalKey(w.fromComponentId, w.fromTerminalId)
      const k2 = terminalKey(w.toComponentId, w.toTerminalId)
      if (k1 === key || k2 === key) {
        wireCount += 1
        if (!w.screwTightened) hasUnfastenedWire = true
      }
    }
    return { wireCount, hasUnfastenedWire }
  }

  const occlusionRaycaster = new THREE.Raycaster()
  const occlusionDir = new THREE.Vector3()

  const resolveObjectComponentId = (obj: THREE.Object3D | null): string | null => {
    let cur = obj
    while (cur) {
      if (typeof cur.userData?.componentId === 'string') {
        return cur.userData.componentId
      }
      cur = cur.parent
    }
    return null
  }

  const isTerminalWorldPosOccluded = (componentId: string, worldPos: THREE.Vector3): boolean => {
    occlusionDir.copy(worldPos).sub(threeCamera.position)
    const dist = occlusionDir.length()
    if (dist <= 0.02) return false
    occlusionDir.divideScalar(dist)
    occlusionRaycaster.set(threeCamera.position, occlusionDir)
    occlusionRaycaster.near = 0.01
    occlusionRaycaster.far = dist

    const rawHits = occlusionRaycaster.intersectObjects(devicesGroup.children, true)
    if (rawHits.length === 0) return false
    const filteredHits: TerminalOcclusionRayHit[] = []
    for (const hit of rawHits) {
      const obj = hit.object
      if (!(obj instanceof THREE.Mesh) || !obj.visible) continue
      if (obj.name.startsWith('Faceplate_') || obj.name.startsWith('TERM__') || obj.userData?.isTerminalPost) {
        continue
      }
      filteredHits.push({
        distance: hit.distance,
        componentId: resolveObjectComponentId(obj),
      })
    }
    return isTerminalOccludedByRayHits(componentId, dist, filteredHits)
  }

  const pickClosestTerminalWithinRadius = (
    clientX: number,
    clientY: number,
    radiusPx: number,
    previousHoveredKey: string | null = null,
  ): (TerminalPickEvent & { readonly screenX: number; readonly screenY: number }) | null => {
    const rect = renderer.domElement.getBoundingClientRect()
    const px = clientX - rect.left
    const py = clientY - rect.top
    const proj = new THREE.Vector3()
    const candidates: TerminalCandidate[] = []

    for (const [key, worldPos] of terminalWorldPos.entries()) {
      proj.copy(worldPos).project(threeCamera)
      if (proj.z < -1 || proj.z > 1) continue
      const sx = (proj.x * 0.5 + 0.5) * rect.width
      const sy = (-proj.y * 0.5 + 0.5) * rect.height
      const d = Math.hypot(sx - px, sy - py)
      if (d <= radiusPx) {
        const sep = key.indexOf(':')
        if (sep > 0) {
          candidates.push({
            componentId: key.slice(0, sep),
            terminalId: key.slice(sep + 1),
            key,
            screenX: sx,
            screenY: sy,
            screenDistPx: d,
            cameraDistM: threeCamera.position.distanceTo(worldPos),
          })
        }
      }
    }

    const picked = pickBestVisibleTerminalCandidate(
      candidates,
      (cand) => {
        const pos = terminalWorldPos.get(cand.key)
        return pos ? isTerminalWorldPosOccluded(cand.componentId, pos) : false
      },
      { previousHoveredKey, hysteresisPx: TERMINAL_HOVER_HYSTERESIS_PX },
    )
    if (!picked) return null
    return {
      componentId: picked.componentId,
      terminalId: picked.terminalId,
      key: picked.key,
      screenX: picked.screenX,
      screenY: picked.screenY,
    }
  }

  const onContextMenu = (evt: MouseEvent): void => evt.preventDefault()

  const onPointerDown = (evt: PointerEvent): void => {
    pointerDownButton = evt.button
    pointerDownX = evt.clientX
    pointerDownY = evt.clientY
    lastPointerX = evt.clientX
    lastPointerY = evt.clientY
    pointerMovedPx = 0

    if (evt.button === 2) {
      dragMode = 'right'
      return
    }
    if (evt.button === 0 && cameraCtrl.getState().mode === 'focus') {
      // Allow smooth left-drag orbit if the user drags >6px on non-terminal background
      const nearTerm = pickClosestTerminalWithinRadius(
        evt.clientX,
        evt.clientY,
        TERMINAL_PICK_RADIUS_PX + 6,
      )
      if (!nearTerm && !dinPreviewSpec) {
        dragMode = 'left-orbit'
      }
    }
  }

  const handlePrimaryClick = (evt: PointerEvent): void => {
    const rect = renderer.domElement.getBoundingClientRect()
    ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
    ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    raycaster.setFromCamera(ndc, threeCamera)

    if (cameraCtrl.getState().mode === 'fps') {
      if (
        raycaster.intersectObject(focusHitTarget, false).length > 0 ||
        raycaster.intersectObjects(devicesGroup.children, true).length > 0
      ) {
        enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
        return
      }
      if (
        raycaster.intersectObject(islandHitTarget, false).length > 0 ||
        raycaster.intersectObjects(automationStage.root.children, true).length > 0
      ) {
        enterWorkstationFocus(AUTOMATION_ISLAND_FOCUS_TARGET)
      }
      return
    }

    // Focus mode: DIN placement confirmation takes priority when active
    if (dinPreviewSpec && lastValidDinPlacement) {
      options.onDinRailPlace?.(lastValidDinPlacement)
      return
    }

    // 1. Magnetic screen-space TERM__* picking (F-201 / F-301)
    const termHit = pickClosestTerminalWithinRadius(
      evt.clientX,
      evt.clientY,
      TERMINAL_PICK_RADIUS_PX + 6,
    )
    if (termHit) {
      focusRing.selectById(termHit.key)
      syncFocusTelemetry()
      options.onTerminalPick?.({
        componentId: termHit.componentId,
        terminalId: termHit.terminalId,
        key: termHit.key,
        shiftKey: evt.shiftKey,
        altKey: evt.altKey,
      })
      return
    }

    // 2. Wire click picking (for cutter / clamp meter)
    const wireHits = raycaster.intersectObjects(wiresGroup.children, false)
    for (const hit of wireHits) {
      const wId = hit.object.userData?.wireId
      if (typeof wId === 'string') {
        options.onWireClick?.(wId)
        return
      }
    }

    // 3. Component body picking (QF1 breaker toggle, SB1/SB2 press, M1 terminal box)
    const compHits = raycaster.intersectObjects(devicesGroup.children, true)
    for (const hit of compHits) {
      let cur: THREE.Object3D | null = hit.object
      while (cur) {
        if (typeof cur.userData?.componentId === 'string') {
          options.onComponentClick?.(cur.userData.componentId)
          return
        }
        cur = cur.parent
      }
    }
  }

  const onPointerMove = (evt: PointerEvent): void => {
    const dx = evt.clientX - lastPointerX
    const dy = evt.clientY - lastPointerY
    lastPointerX = evt.clientX
    lastPointerY = evt.clientY

    if (pointerDownButton !== -1) {
      pointerMovedPx = Math.hypot(evt.clientX - pointerDownX, evt.clientY - pointerDownY)
    }

    if (dragMode === 'right' || (dragMode === 'left-orbit' && pointerMovedPx > 5)) {
      const mode = cameraCtrl.getState().mode
      if (mode === 'fps') {
        cameraCtrl.lookFps(-dx * 0.004, -dy * 0.004)
      } else {
        cameraCtrl.orbitFocus(-dx * 0.0055, dy * 0.0055, 0)
      }
      syncCameraTelemetry()
      return
    }

    if (cameraCtrl.getState().mode !== 'focus') {
      if (hoveredTerminal) {
        hoveredTerminal = null
        hoverMarker.visible = false
        terminalHoverEmitter.emit(null)
        applyWireEmissives()
      }
      disposeRubberBand()
      return
    }

    const rect = renderer.domElement.getBoundingClientRect()
    const inBounds =
      evt.clientX >= rect.left &&
      evt.clientX <= rect.right &&
      evt.clientY >= rect.top &&
      evt.clientY <= rect.bottom

    if (!inBounds) {
      if (hoveredTerminal) {
        hoveredTerminal = null
        hoverMarker.visible = false
        terminalHoverEmitter.emit(null)
        applyWireEmissives()
      }
      return
    }

    if (dinPreviewSpec) {
      ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
      ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
      raycaster.setFromCamera(ndc, threeCamera)
      if (raycaster.ray.intersectPlane(cabinetPlane, planeHit)) {
        const rail =
          Math.abs(planeHit.y - DEFAULT_CABINET_DIN35_RAILS[0]!.y) <=
          Math.abs(planeHit.y - DEFAULT_CABINET_DIN35_RAILS[1]!.y)
            ? DEFAULT_CABINET_DIN35_RAILS[0]!
            : DEFAULT_CABINET_DIN35_RAILS[1]!
        const res = tryPlaceOnDin35Rail({
          candidateX: planeHit.x,
          widthM: dinPreviewSpec.widthM,
          rail,
          existingSpans: getExistingDinSpans(),
        })
        dinGhostBox.visible = true
        dinGhostBox.scale.set(dinPreviewSpec.widthM / 0.054, 1, 1)
        if (res.ok) {
          dinGhostBox.position.set(
            res.value.snappedPosition[0],
            res.value.snappedPosition[1],
            res.value.snappedPosition[2] + 0.036,
          )
          dinGhostMat.color.set('#16a34a')
          lastValidDinPlacement = {
            railId: rail.id,
            centerX: res.value.centerX,
            snappedPosition: res.value.snappedPosition,
          }
        } else {
          dinGhostBox.position.set(planeHit.x, rail.y, rail.z + 0.036)
          dinGhostMat.color.set('#dc2626')
          lastValidDinPlacement = null
        }
      }
      return
    }

    // Hover magnetic terminal detection (with 4 px hysteresis & housing occlusion filter) + rubber-band wire preview
    const hitTerm = pickClosestTerminalWithinRadius(
      evt.clientX,
      evt.clientY,
      TERMINAL_PICK_RADIUS_PX + 7,
      hoveredTerminal?.key ?? null,
    )
    if (hitTerm) {
      const meta = terminalMetaMap.get(hitTerm.key)
      const counts = countTerminalWires(hitTerm.key)
      const nextInfo: TerminalHoverInfo = {
        componentId: hitTerm.componentId,
        terminalId: hitTerm.terminalId,
        key: hitTerm.key,
        designator: meta?.designator ?? hitTerm.componentId.toUpperCase(),
        screenX: hitTerm.screenX,
        screenY: hitTerm.screenY,
        wireCount: counts.wireCount,
        hasUnfastenedWire: counts.hasUnfastenedWire,
      }
      const prevKey = hoveredTerminal?.key ?? null
      hoveredTerminal = nextInfo
      terminalHoverEmitter.emit(nextInfo)
      if (prevKey !== nextInfo.key) {
        applyWireEmissives()
      }

      const pos = terminalWorldPos.get(hitTerm.key)
      if (pos) {
        hoverMarker.visible = true
        hoverMarker.position.set(pos.x, pos.y, pos.z + 0.0055)
        hoverMarker.lookAt(threeCamera.position)
        const invalidTarget =
          wirePreviewCfg.startKey !== null &&
          (hitTerm.key === wirePreviewCfg.startKey || counts.wireCount >= 2)
        hoverMarkerMat.color.set(
          invalidTarget ? '#ef4444' : counts.hasUnfastenedWire ? '#f59e0b' : '#06b6d4',
        )
        if (wirePreviewCfg.startKey) {
          updateRubberBandToPoint(pos.clone().add(new THREE.Vector3(0, 0, 0.008)), invalidTarget)
        }
      }
    } else {
      if (hoveredTerminal) {
        hoveredTerminal = null
        hoverMarker.visible = false
        terminalHoverEmitter.emit(null)
        applyWireEmissives()
      }
      if (wirePreviewCfg.startKey) {
        ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
        ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
        raycaster.setFromCamera(ndc, threeCamera)
        if (raycaster.ray.intersectPlane(cabinetPlane, planeHit)) {
          updateRubberBandToPoint(planeHit.clone().add(new THREE.Vector3(0, 0, 0.045)), false)
        }
      } else {
        disposeRubberBand()
      }
    }
  }

  const onPointerUp = (evt: PointerEvent): void => {
    const wasPrimaryClick = pointerDownButton === 0 && pointerMovedPx <= 6
    dragMode = 'none'
    pointerDownButton = -1
    if (wasPrimaryClick && evt.target === renderer.domElement) {
      handlePrimaryClick(evt)
    }
  }

  const onWheel = (evt: WheelEvent): void => {
    if (cameraCtrl.getState().mode !== 'focus') return
    evt.preventDefault()
    cameraCtrl.orbitFocus(0, 0, Math.sign(evt.deltaY) * 0.09)
    syncCameraTelemetry()
  }

  renderer.domElement.addEventListener('contextmenu', onContextMenu)
  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false })

  const resizeObserver = new ResizeObserver(() => {
    if (disposed || !renderer) return
    const w = Math.max(1, container.clientWidth)
    const h = Math.max(1, container.clientHeight)
    threeCamera.aspect = w / h
    threeCamera.updateProjectionMatrix()
    renderer.setSize(w, h)
    renderer.render(scene, threeCamera)
  })
  resizeObserver.observe(container)

  const animate = (nowMs: number): void => {
    if (disposed) return
    const dtMs = Math.min(50, Math.max(0, nowMs - lastTimeMs))
    lastTimeMs = nowMs

    const forward =
      (keysHeld.has('KeyW') || keysHeld.has('ArrowUp') ? 1 : 0) -
      (keysHeld.has('KeyS') || keysHeld.has('ArrowDown') ? 1 : 0)
    const right =
      (keysHeld.has('KeyD') || keysHeld.has('ArrowRight') ? 1 : 0) -
      (keysHeld.has('KeyA') || keysHeld.has('ArrowLeft') ? 1 : 0)

    const prev = cameraCtrl.getState()
    if (prev.mode === 'fps' && (forward !== 0 || right !== 0)) {
      cameraCtrl.moveFps({ forward, right }, dtMs / 1000)
    }
    const next = cameraCtrl.step(dtMs)

    if (
      next.position[0] !== prev.position[0] ||
      next.position[1] !== prev.position[1] ||
      next.position[2] !== prev.position[2] ||
      next.mode !== prev.mode ||
      next.transitioning !== prev.transitioning
    ) {
      syncCameraTelemetry(nowMs)
    }

    threeCamera.position.set(next.position[0], next.position[1], next.position[2])
    threeCamera.lookAt(next.lookAt[0], next.lookAt[1], next.lookAt[2])

    stepDeviceKinematics(dtMs / 1000)

    const focused = focusRing.getActiveItem()
    if (next.mode === 'focus' && focused) {
      focusMarker.visible = true
      focusMarker.position.set(
        focused.worldPosition[0],
        focused.worldPosition[1],
        focused.worldPosition[2],
      )
      focusMarker.lookAt(threeCamera.position)
    } else {
      focusMarker.visible = false
    }

    const pending = focusRing.getPendingWireStart()
    if (next.mode === 'focus' && pending) {
      pendingStartMarker.visible = true
      pendingStartMarker.position.set(
        pending.worldPosition[0],
        pending.worldPosition[1],
        pending.worldPosition[2] + 0.002,
      )
      pendingStartMarker.lookAt(threeCamera.position)
    } else {
      pendingStartMarker.visible = false
    }

    // Gentle scale pulse on guided next-wire hint rings (disabled if reducedMotion)
    if (activeGuideHint) {
      const fromPos = terminalWorldPos.get(activeGuideHint.fromKey)
      const toPos = terminalWorldPos.get(activeGuideHint.toKey)
      if (fromPos && toPos) {
        const pulse = reducedMotion ? 1.0 : 1.0 + 0.18 * Math.sin(nowMs * 0.006)
        guideStartRing.visible = true
        guideStartRing.position.set(fromPos.x, fromPos.y, fromPos.z + 0.007)
        guideStartRing.scale.setScalar(pulse)
        guideStartRing.lookAt(threeCamera.position)

        guideEndRing.visible = true
        guideEndRing.position.set(toPos.x, toPos.y, toPos.z + 0.007)
        guideEndRing.scale.setScalar(pulse)
        guideEndRing.lookAt(threeCamera.position)
      }
    }

    renderer.render(scene, threeCamera)

    // Project 3D I/O tag anchors for Factory I/O-style overlays at ~16Hz with safe viewport clamping & anti-overlap
    if (options.onAutomationTagsUpdate && nowMs - lastTagEmitMs >= 64) {
      lastTagEmitMs = nowMs
      const w = Math.max(1, container.clientWidth)
      const h = Math.max(1, container.clientHeight)
      const rawTags = automationStage.projectTagAnchors(threeCamera, w, h)
      const padX = Math.min(72, w * 0.14)
      const placed = rawTags.map((t) => ({
        ...t,
        screenX: Math.max(padX, Math.min(w - padX, t.screenX)),
        screenY: Math.max(36, Math.min(h - 84, t.screenY)),
      }))
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < placed.length; i++) {
          const a = placed[i]!
          if (!a.visible) continue
          for (let j = i + 1; j < placed.length; j++) {
            const b = placed[j]!
            if (!b.visible) continue
            const dx = Math.abs(a.screenX - b.screenX)
            const dy = a.screenY - b.screenY
            if (dx < 96 && Math.abs(dy) < 24) {
              const push = (24 - Math.abs(dy)) * 0.52
              const sign = dy >= 0 ? 1 : -1
              a.screenY = Math.max(36, Math.min(h - 84, a.screenY + sign * push))
              b.screenY = Math.max(36, Math.min(h - 84, b.screenY - sign * push))
            }
          }
        }
      }
      automationTagsEmitter.emit(placed)
    }

    rafId = requestAnimationFrame(animate)
  }

  syncCameraTelemetry()
  rafId = requestAnimationFrame(animate)

  return {
    webglAvailable: true,
    camera: cameraCtrl,
    focusRing,
    enterWorkstationFocus,
    exitWorkstationFocus,
    focusAnchorById,
    focusComponentById: (componentId) => {
      const rt = mountedDevices.get(componentId)
      if (!rt) return
      const wp = new THREE.Vector3()
      rt.container.getWorldPosition(wp)
      const isMotor = rt.spec.engineKind === 'MOTOR_3P'
      enterWorkstationFocus({
        id: `device-${componentId}`,
        label: `${rt.spec.designator} 近景`,
        cameraPosition: isMotor
          ? [wp.x + 0.16, wp.y + 0.28, wp.z + 0.56]
          : [wp.x, wp.y + 0.02, wp.z + 0.56],
        lookAt: [wp.x, wp.y + (isMotor ? 0.08 : 0), wp.z],
      })
    },
    syncSceneLayout,
    syncWires: (wires) => {
      currentWires = wires
      wireSyncGuard.sync(wires)
    },
    applySimulationSnapshot,
    applyAutomationSnapshot: (snap) => {
      automationStage.applySnapshot(snap)
    },
    setProbeMarkers: (state) => {
      probeState = state
      updateProbeMarkerMeshes()
    },
    setDinPlacementPreview: (spec) => {
      dinPreviewSpec = spec
      if (!spec) {
        dinGhostBox.visible = false
        lastValidDinPlacement = null
      }
    },
    setHighlightedWire: (wireId) => {
      highlightedWireId = wireId
      applyWireEmissives()
    },
    setSelectedWire: (wireId) => {
      selectedWireId = wireId
      applyWireEmissives()
    },
    setWrongWireIds: (wireIds) => {
      wrongWireIdSet = new Set(wireIds)
      applyWireEmissives()
    },
    setRubberBandTargetTerminal: (targetKey) => {
      if (!targetKey || !wirePreviewCfg.startKey) {
        if (!hoveredTerminal) disposeRubberBand()
        return
      }
      const pos = terminalWorldPos.get(targetKey)
      if (!pos) return
      const counts = countTerminalWires(targetKey)
      const invalid = targetKey === wirePreviewCfg.startKey || counts.wireCount >= 2
      updateRubberBandToPoint(pos.clone().add(new THREE.Vector3(0, 0, 0.008)), invalid)
    },
    focusAutomationStage: () => {
      automationStage.root.updateWorldMatrix(true, true)
      const box = new THREE.Box3().setFromObject(automationStage.root)
      if (box.isEmpty()) {
        enterWorkstationFocus(AUTOMATION_ISLAND_FOCUS_TARGET)
        return
      }
      const center = box.getCenter(new THREE.Vector3())
      const size = box.getSize(new THREE.Vector3())
      const radius = Math.max(0.55, Math.hypot(size.x, size.y, size.z) * 0.5)
      const fovRad = THREE.MathUtils.degToRad(threeCamera.fov)
      const aspect = Math.max(0.9, threeCamera.aspect)
      const distV = (radius / Math.sin(fovRad / 2)) * 1.12
      const distH = (radius / Math.sin(Math.atan(Math.tan(fovRad / 2) * aspect))) * 1.05
      const dist = Math.max(1.45, Math.min(2.65, Math.max(distV, distH)))
      enterWorkstationFocus({
        id: 'automation-stage-fit',
        label: '工艺岛台视角',
        cameraPosition: [center.x + dist * 0.14, center.y + dist * 0.44, center.z + dist * 0.88],
        lookAt: [center.x, center.y - 0.04, center.z],
      })
    },
    setHighlightedComponent: (componentId) => {
      highlightedComponentId = componentId
      applyComponentHighlight()
    },
    setWirePreview: (cfg) => {
      wirePreviewCfg = cfg
      if (!cfg.startKey) {
        disposeRubberBand()
      }
    },
    setGuidedWireHint: (hint) => {
      activeGuideHint = hint
      rebuildGuideHintVisuals()
    },
    setShowCurrentFlow: (enabled) => {
      showCurrentFlow = enabled
      applyWireEmissives()
    },
    setKeyboardInteractionMode: (nextMode) => {
      keyboardInteractionMode = nextMode
      if (nextMode !== 'wire') {
        focusRing.cancelPending()
        syncFocusTelemetry()
      }
    },
    setKeyboardEnabled: (enabled) => {
      keyboardEnabled = enabled
      if (!enabled) keysHeld.clear()
    },
    cancelPendingOrExitFocus: () => {
      if (cameraCtrl.getState().mode !== 'focus') return false
      if (focusRing.cancelPending()) {
        syncFocusTelemetry()
        return false
      }
      exitWorkstationFocus()
      return true
    },
    setTheme: applyTheme,
    dispose: () => {
      disposed = true
      pmremAbort.abort()
      layoutAbort?.abort()
      cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      renderer.domElement.removeEventListener('contextmenu', onContextMenu)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('wheel', onWheel)
      clearWireMeshes()
      for (const mat of wireMaterialPool.values()) {
        mat.dispose()
      }
      wireMaterialPool.clear()
      sharedLooseRingGeo.dispose()
      sharedLooseRingMat.dispose()
      disposeRubberBand()
      if (guideArcMesh) {
        guideArcMesh.geometry.dispose()
        if (guideArcMesh.material instanceof THREE.Material) guideArcMesh.material.dispose()
      }
      automationStage.dispose()
      for (const rt of mountedDevices.values()) {
        disposeMountedDevice(rt)
      }
      mountedDevices.clear()
      sharedTerminalAssets.dispose()
      pmremHandle?.dispose()
      floorTexLight?.dispose()
      floorTexDark?.dispose()
      backplaneTexLight?.dispose()
      backplaneTexDark?.dispose()
      aluTexLight?.dispose()
      aluTexDark?.dispose()
      esdTexLight?.dispose()
      esdTexDark?.dispose()
      safetyStripeTex?.dispose()
      contactShadowTex?.dispose()
      railTexLight?.dispose()
      railTexDark?.dispose()
      ductTexLight?.dispose()
      ductTexDark?.dispose()
      peStripeTex?.dispose()
      renderer.dispose()
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement)
      }
    },
  }
}
