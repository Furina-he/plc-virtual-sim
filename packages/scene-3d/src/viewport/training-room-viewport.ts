import * as THREE from 'three'
import {
  DEFAULT_CABINET_DIN35_RAILS,
  DEFAULT_CABINET_DUCT_LAYOUT,
  routeWireThroughDucts,
  terminalKey,
  tryPlaceOnDin35Rail,
  type Din35MountedSpan,
  type MotorBridgeMode,
  type Vec3,
  type WireColor,
  type WireInstance,
} from '@plc-sim/core'
import {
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
  AutomationStageController,
  type ViewportAutomationSnapshot,
} from './automation-stage'

export type ViewportTheme = 'light' | 'dark'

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
  readonly onWireClick?: (wireId: string) => void
  readonly onComponentClick?: (componentId: string) => void
  readonly onDinRailPlace?: (evt: DinRailPlaceEvent) => void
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
  focusAnchorById(id: string): void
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
  setKeyboardInteractionMode(mode: KeyboardInteractionMode): void
  setTheme(theme: ViewportTheme): void
  dispose(): void
}

interface RoomLightingPalette {
  readonly background: string
  readonly ambientColor: string
  readonly ambientIntensity: number
  readonly hemiSky: string
  readonly hemiGround: string
  readonly hemiIntensity: number
  readonly keyColor: string
  readonly keyIntensity: number
  readonly fillColor: string
  readonly fillIntensity: number
  readonly floorColor: string
  readonly wallColor: string
  readonly backplaneColor: string
  readonly frameColor: string
  readonly standColor: string
  readonly benchTopColor: string
  readonly shadowOpacity: number
}

const LIGHT_ROOM_PALETTE: RoomLightingPalette = {
  background: '#edf2f6',
  ambientColor: '#ffffff',
  ambientIntensity: 0.95,
  hemiSky: '#ffffff',
  hemiGround: '#d8e3ec',
  hemiIntensity: 1.05,
  keyColor: '#ffffff',
  keyIntensity: 0.95,
  fillColor: '#f3f8fc',
  fillIntensity: 0.52,
  floorColor: '#dde5ec',
  wallColor: '#eef3f7',
  backplaneColor: '#fafcfd',
  frameColor: '#8d9fae',
  standColor: '#506475',
  benchTopColor: '#cbd6df',
  shadowOpacity: 0.16,
}

const DARK_ROOM_PALETTE: RoomLightingPalette = {
  background: '#0f1821',
  ambientColor: '#a8c3d8',
  ambientIntensity: 0.5,
  hemiSky: '#d4e6f4',
  hemiGround: '#1e3040',
  hemiIntensity: 0.9,
  keyColor: '#f4f9fc',
  keyIntensity: 1.15,
  fillColor: '#86aec9',
  fillIntensity: 0.48,
  floorColor: '#15212d',
  wallColor: '#121e29',
  backplaneColor: '#2c3f52',
  frameColor: '#56728a',
  standColor: '#243647',
  benchTopColor: '#364b5f',
  shadowOpacity: 0.34,
}

const WIRE_HEX_BY_COLOR: Readonly<Record<WireColor, string>> = {
  L1_YELLOW: '#d9a404',
  L2_GREEN: '#1d8f4e',
  L3_RED: '#c82828',
  N_LIGHT_BLUE: '#2d8bd8',
  PE_YELLOW_GREEN: '#c6d61b',
  CTRL_BLACK: '#25313c',
  CTRL_RED: '#b91c1c',
  DC24_BROWN: '#7c4a21',
  DC0_BLUE: '#1d4ed8',
  DC_WHITE: '#e2eaf0',
}

function createSlottedDuctTexture(theme: ViewportTheme): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 32
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const base = theme === 'dark' ? '#3d5469' : '#96a8b8'
  const tooth = theme === 'dark' ? '#56718a' : '#bccad6'
  const slot = theme === 'dark' ? '#1e2c3a' : '#65788a'

  ctx.fillStyle = base
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  for (let x = 0; x < canvas.width; x += 12) {
    ctx.fillStyle = tooth
    ctx.fillRect(x, 3, 7, canvas.height - 6)
    ctx.fillStyle = slot
    ctx.fillRect(x + 7, 5, 5, canvas.height - 10)
  }
  ctx.fillStyle = slot
  ctx.fillRect(0, 0, canvas.width, 3)
  ctx.fillRect(0, canvas.height - 3, canvas.width, 3)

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
  canvas.height = 32
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height)
  if (theme === 'dark') {
    grad.addColorStop(0, '#c0d0de')
    grad.addColorStop(0.22, '#7d93a6')
    grad.addColorStop(0.5, '#a8bac9')
    grad.addColorStop(0.78, '#6f8599')
    grad.addColorStop(1, '#52677a')
  } else {
    grad.addColorStop(0, '#f2f6fa')
    grad.addColorStop(0.2, '#b5c3cf')
    grad.addColorStop(0.5, '#dde6ee')
    grad.addColorStop(0.8, '#9eb0bf')
    grad.addColorStop(1, '#7c8f9f')
  }
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  ctx.fillStyle = theme === 'dark' ? '#36495a' : '#6e8192'
  for (let x = 10; x < canvas.width; x += 32) {
    ctx.fillRect(x, 12, 14, 8)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.repeat.set(4, 1)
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

function createDesignatorSprite(text: string): THREE.Sprite | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 160
  canvas.height = 48
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.fillStyle = 'rgba(15, 61, 76, 0.9)'
  ctx.fillRect(4, 4, 152, 40)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)'
  ctx.lineWidth = 2
  ctx.strokeRect(5, 5, 150, 38)
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 24px monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 80, 25)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true })
  const sprite = new THREE.Sprite(mat)
  sprite.scale.set(0.056, 0.017, 1)
  sprite.renderOrder = 5
  return sprite
}

interface MountedDeviceRuntime {
  readonly spec: WorkbenchMountedVisual
  readonly container: THREE.Group
  readonly asset: LoadedGlbAsset
  readonly labelSprite: THREE.Sprite | null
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
 * Mounts the calibrated industrial training room 3D viewport with FPS/Focus dual camera,
 * keyboard accessibility focus ring, offline PMREM + soft shadows, multi-device ready-made `.glb`
 * mounting, DIN35 5mm placement preview, A* PVC duct 3D tubular wires, 8px `TERM__*` picking,
 * and SimWorker snapshot-driven device kinematics & probe markers.
 */
export function mountTrainingRoomViewport(
  options: TrainingRoomViewportOptions,
): TrainingRoomViewportHandle {
  const { container } = options
  const initialTheme: ViewportTheme = options.theme ?? 'light'
  const reducedMotion =
    options.reducedMotion ??
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  const cameraCtrl = new DualCameraController()
  const focusRing = new KeyboardFocusRing()
  let keyboardInteractionMode: KeyboardInteractionMode = 'wire'

  const syncCameraTelemetry = (): void => {
    options.onCameraChange?.(cameraCtrl.getState())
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
  let rightDragging = false
  let lastPointerX = 0
  let lastPointerY = 0
  let rafId = 0
  let lastTimeMs = performance.now()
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

  const onKeyDown = (evt: KeyboardEvent): void => {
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
      syncSceneLayout: async () => {},
      syncWires: () => {},
      applySimulationSnapshot: () => {},
      applyAutomationSnapshot: () => {},
      setProbeMarkers: () => {},
      setDinPlacementPreview: () => {},
      setHighlightedWire: () => {},
      setKeyboardInteractionMode: (nextMode) => {
        keyboardInteractionMode = nextMode
        if (nextMode !== 'wire') {
          focusRing.cancelPending()
          syncFocusTelemetry()
        }
      },
      setTheme: () => {},
      dispose: () => {
        disposed = true
        window.removeEventListener('keydown', onKeyDown)
        window.removeEventListener('keyup', onKeyUp)
      },
    }
  }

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
  const bgColor = new THREE.Color()
  const fog = new THREE.Fog('#edf2f6', 11, 22)
  scene.background = bgColor
  scene.fog = fog

  const threeCamera = new THREE.PerspectiveCamera(
    50,
    Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
    0.04,
    40,
  )

  const ambient = new THREE.AmbientLight('#ffffff', 0.95)
  scene.add(ambient)
  const hemi = new THREE.HemisphereLight('#ffffff', '#d8e3ec', 1.05)
  scene.add(hemi)
  const keyLight = new THREE.DirectionalLight('#ffffff', 0.95)
  keyLight.position.set(2.2, 3.6, 2.5)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.width = 1024
  keyLight.shadow.mapSize.height = 1024
  keyLight.shadow.camera.near = 0.5
  keyLight.shadow.camera.far = 12
  keyLight.shadow.camera.left = -2.2
  keyLight.shadow.camera.right = 2.2
  keyLight.shadow.camera.top = 2.2
  keyLight.shadow.camera.bottom = -1.6
  keyLight.shadow.bias = -0.0006
  scene.add(keyLight)
  const fillLight = new THREE.DirectionalLight('#f3f8fc', 0.52)
  fillLight.position.set(-2.2, 2.4, 3.0)
  scene.add(fillLight)

  // Offline PMREM environment map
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

  // Architectural room shell
  const floorGridLight = new THREE.GridHelper(10, 20, '#9db1c2', '#c7d5e0')
  const floorGridDark = new THREE.GridHelper(10, 20, '#2c4154', '#1b2a37')
  scene.add(floorGridLight, floorGridDark)

  const floorMaterial = new THREE.MeshStandardMaterial({
    color: '#dde5ec',
    roughness: 0.92,
    metalness: 0.0,
  })
  const floorPlane = new THREE.Mesh(new THREE.PlaneGeometry(10, 8), floorMaterial)
  floorPlane.rotation.x = -Math.PI / 2
  floorPlane.position.y = -0.002
  floorPlane.receiveShadow = true
  scene.add(floorPlane)

  const wallMaterial = new THREE.MeshBasicMaterial({ color: '#eef3f7' })
  const rearWall = new THREE.Mesh(new THREE.PlaneGeometry(12, 5), wallMaterial)
  rearWall.position.set(0, 2.4, -2.35)
  scene.add(rearWall)

  // Workstation cabinet frame, DIN35 rails, PVC wire ducts & motor bench
  const workstationGroup = new THREE.Group()
  workstationGroup.name = 'Workstation_CabinetMain'

  const backplaneMaterial = new THREE.MeshStandardMaterial({
    color: '#fafcfd',
    roughness: 0.72,
    metalness: 0.02,
  })
  const backplane = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 1.12), backplaneMaterial)
  backplane.position.set(0, 1.42, -2.06)
  backplane.receiveShadow = true
  workstationGroup.add(backplane)

  const frameMaterial = new THREE.MeshStandardMaterial({
    color: '#8d9fae',
    roughness: 0.5,
    metalness: 0.08,
  })
  const topFrame = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.03, 0.04), frameMaterial)
  topFrame.position.set(0, 1.98, -2.05)
  const bottomFrame = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.03, 0.04), frameMaterial)
  bottomFrame.position.set(0, 0.86, -2.05)
  const leftFrame = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.14, 0.04), frameMaterial)
  leftFrame.position.set(-0.73, 1.42, -2.05)
  const rightFrame = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.14, 0.04), frameMaterial)
  rightFrame.position.set(0.73, 1.42, -2.05)
  workstationGroup.add(topFrame, bottomFrame, leftFrame, rightFrame)

  const benchTopMaterial = new THREE.MeshStandardMaterial({
    color: '#cbd6df',
    roughness: 0.58,
    metalness: 0.05,
  })
  const standMaterial = new THREE.MeshStandardMaterial({
    color: '#506475',
    roughness: 0.6,
    metalness: 0.1,
  })
  const benchTop = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.04, 0.56), benchTopMaterial)
  benchTop.position.set(0, 0.83, -1.84)
  benchTop.receiveShadow = true
  benchTop.castShadow = true
  const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.82, 0.44), standMaterial)
  leftLeg.position.set(-0.69, 0.41, -1.85)
  const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.82, 0.44), standMaterial)
  rightLeg.position.set(0.69, 0.41, -1.85)
  const crossBar = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.04, 0.04), standMaterial)
  crossBar.position.set(0, 0.24, -1.96)
  workstationGroup.add(benchTop, leftLeg, rightLeg, crossBar)

  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: '#0f2735',
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  })
  const benchShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.66, 0.66), shadowMaterial)
  benchShadow.rotation.x = -Math.PI / 2
  benchShadow.position.set(0, 0.002, -1.85)
  workstationGroup.add(benchShadow)

  const railTexLight = createDinRailTexture('light')
  const railTexDark = createDinRailTexture('dark')
  const ductTexLight = createSlottedDuctTexture('light')
  const ductTexDark = createSlottedDuctTexture('dark')
  const peStripeTex = createPeStripeTexture()

  const railMaterial = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: railTexLight,
    roughness: 0.34,
    metalness: 0.18,
  })
  const upperDinRail = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.036, 0.014), railMaterial)
  upperDinRail.position.set(0, 1.58, -2.048)
  const lowerDinRail = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.036, 0.014), railMaterial)
  lowerDinRail.position.set(0, 1.24, -2.048)
  workstationGroup.add(upperDinRail, lowerDinRail)

  const ductMaterial = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: ductTexLight,
    roughness: 0.78,
    metalness: 0.0,
  })
  for (const yPos of DEFAULT_CABINET_DUCT_LAYOUT.horizontalDuctYs) {
    const duct = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.044, 0.03), ductMaterial)
    duct.position.set(0, yPos, -2.04)
    duct.receiveShadow = true
    workstationGroup.add(duct)
  }
  for (const xPos of [-0.62, 0.62]) {
    const riser = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.84, 0.028), ductMaterial)
    riser.position.set(xPos, 1.42, -2.04)
    workstationGroup.add(riser)
  }

  const devicesGroup = new THREE.Group()
  devicesGroup.name = 'MountedDevicesGroup'
  const wiresGroup = new THREE.Group()
  wiresGroup.name = 'CabinetWiresGroup'
  const markersGroup = new THREE.Group()
  markersGroup.name = 'ProbeAndPlacementMarkers'
  const automationStage = new AutomationStageController()
  workstationGroup.add(devicesGroup, wiresGroup, markersGroup, automationStage.root)

  const focusHitTarget = backplane
  scene.add(workstationGroup)

  const applyTheme = (theme: ViewportTheme): void => {
    const p = theme === 'dark' ? DARK_ROOM_PALETTE : LIGHT_ROOM_PALETTE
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
    floorMaterial.color.set(p.floorColor)
    wallMaterial.color.set(p.wallColor)
    backplaneMaterial.color.set(p.backplaneColor)
    frameMaterial.color.set(p.frameColor)
    benchTopMaterial.color.set(p.benchTopColor)
    standMaterial.color.set(p.standColor)
    shadowMaterial.opacity = p.shadowOpacity
    railMaterial.map = theme === 'dark' ? railTexDark : railTexLight
    railMaterial.needsUpdate = true
    ductMaterial.map = theme === 'dark' ? ductTexDark : ductTexLight
    ductMaterial.needsUpdate = true
    floorGridLight.visible = theme === 'light'
    floorGridDark.visible = theme === 'dark'
  }
  applyTheme(initialTheme)

  // Highlight ring for focused terminal & pending wire start
  const focusMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.005, 0.0095, 24),
    new THREE.MeshBasicMaterial({ color: '#d97706', side: THREE.DoubleSide }),
  )
  focusMarker.visible = false
  scene.add(focusMarker)

  const pendingStartMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.006, 0.011, 24),
    new THREE.MeshBasicMaterial({ color: '#0284c7', side: THREE.DoubleSide }),
  )
  pendingStartMarker.visible = false
  scene.add(pendingStartMarker)

  // Probe & voltage tester markers
  const createProbeTipMesh = (colorHex: string): THREE.Mesh => {
    const geo = new THREE.ConeGeometry(0.0045, 0.032, 12)
    geo.rotateX(Math.PI / 2)
    geo.translate(0, 0, 0.016)
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.35,
      metalness: 0.2,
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
  let layoutGeneration = 0
  let layoutAbort: AbortController | null = null

  const clearWireMeshes = (): void => {
    for (const wr of wireRuntimes) {
      wiresGroup.remove(wr.mesh)
      wr.mesh.geometry.dispose()
      if (wr.mesh.material instanceof THREE.Material) wr.mesh.material.dispose()
      for (const ring of wr.looseRings) {
        wiresGroup.remove(ring)
        ring.geometry.dispose()
        if (ring.material instanceof THREE.Material) ring.material.dispose()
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
      roughness: 0.28,
      metalness: 0.85,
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
    const focusItems: KeyboardFocusItem[] = []
    const worldPos = new THREE.Vector3()

    for (const [compId, rt] of mountedDevices.entries()) {
      for (const [anchorName, obj] of rt.asset.anchors.terminals.entries()) {
        obj.getWorldPosition(worldPos)
        const termId = anchorName.replace(/^TERM__/, '')
        const key = terminalKey(compId, termId)
        terminalWorldPos.set(key, worldPos.clone())
        focusItems.push({
          id: key,
          kind: 'terminal',
          componentId: compId,
          terminalId: termId,
          label: `${rt.spec.designator} · ${termId}`,
          worldPosition: [worldPos.x, worldPos.y, worldPos.z + 0.003],
        })
      }
    }

    focusRing.setItems(focusItems)
    options.onTerminalListChange?.(focusItems)
    syncFocusTelemetry()
    updateProbeMarkerMeshes()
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
      mesh.position.set(pos.x, pos.y, pos.z + 0.004)
    }
    place(redProbeMesh, probeState.redTerminalKey)
    place(blackProbeMesh, probeState.blackTerminalKey)
    place(voltageProbeMesh, probeState.voltageProbeTerminalKey, true)
    if (voltageProbeMesh.material instanceof THREE.MeshBasicMaterial) {
      voltageProbeMesh.material.color.set(probeState.voltageProbeLit ? '#f97316' : '#64748b')
    }
  }

  const rebuildWireMeshes = (wires: readonly WireInstance[]): void => {
    currentWires = wires
    clearWireMeshes()

    const overcurrentSet = new Set(latestSnapshot.overcurrentWireIds ?? [])

    wires.forEach((wire, idx) => {
      const fromKey = terminalKey(wire.fromComponentId, wire.fromTerminalId)
      const toKey = terminalKey(wire.toComponentId, wire.toTerminalId)
      const fromVec = terminalWorldPos.get(fromKey)
      const toVec = terminalWorldPos.get(toKey)
      if (!fromVec || !toVec) return

      const fromTuple: Vec3 = [fromVec.x, fromVec.y, fromVec.z + 0.004]
      const toTuple: Vec3 = [toVec.x, toVec.y, toVec.z + 0.004]

      // Route through PVC ducts (or direct curve if on bench motor)
      const isBenchRoute = fromTuple[1] < 1.05 || toTuple[1] < 1.05
      let waypoints: Vec3[]
      if (wire.waypoints.length >= 2) {
        waypoints = [fromTuple, ...wire.waypoints.slice(1, -1), toTuple]
      } else if (isBenchRoute) {
        const midX = (fromTuple[0] + toTuple[0]) * 0.5
        const midY = Math.min(fromTuple[1], toTuple[1]) + 0.14
        const zOff = -1.96 + (idx % 6) * 0.004
        waypoints = [
          fromTuple,
          [fromTuple[0], Math.max(fromTuple[1], 1.02), zOff],
          [midX, Math.max(midY, 0.96), zOff + 0.02],
          [toTuple[0], Math.max(toTuple[1], 0.95), zOff + 0.03],
          toTuple,
        ]
      } else {
        const routed = routeWireThroughDucts(fromTuple, toTuple, DEFAULT_CABINET_DUCT_LAYOUT)
        const zJitter = ((idx % 7) - 3) * 0.0018
        waypoints = routed.map((pt, pIdx) =>
          pIdx === 0 || pIdx === routed.length - 1 ? pt : [pt[0], pt[1], pt[2] + zJitter],
        )
      }

      const curvePoints = waypoints.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
      if (curvePoints.length < 2) return
      const curve = new THREE.CatmullRomCurve3(curvePoints, false, 'catmullrom', 0.18)
      const radius = Math.min(0.0032, Math.max(0.0014, 0.0011 + Math.sqrt(wire.crossSectionMm2) * 0.0008))
      const tubularSegments = Math.min(64, Math.max(16, curvePoints.length * 8))
      const geo = new THREE.TubeGeometry(curve, tubularSegments, radius, 7, false)

      const isOvercurrent = overcurrentSet.has(wire.id)
      const isHighlighted = highlightedWireId === wire.id
      const mat = new THREE.MeshStandardMaterial({
        color: WIRE_HEX_BY_COLOR[wire.color] ?? '#25313c',
        map: wire.color === 'PE_YELLOW_GREEN' ? peStripeTex : null,
        roughness: 0.46,
        metalness: 0.06,
        emissive: isOvercurrent ? '#dc2626' : isHighlighted ? '#0284c7' : '#000000',
        emissiveIntensity: isOvercurrent ? 0.65 : isHighlighted ? 0.45 : 0,
      })

      const mesh = new THREE.Mesh(geo, mat)
      mesh.userData.wireId = wire.id
      mesh.castShadow = true
      wiresGroup.add(mesh)

      const looseRings: THREE.Mesh[] = []
      if (!wire.screwTightened) {
        const ringGeo = new THREE.RingGeometry(0.0045, 0.008, 16)
        const ringMat = new THREE.MeshBasicMaterial({
          color: '#f59e0b',
          side: THREE.DoubleSide,
        })
        for (const endPos of [fromTuple, toTuple]) {
          const ring = new THREE.Mesh(ringGeo.clone(), ringMat.clone())
          ring.position.set(endPos[0], endPos[1], endPos[2] + 0.003)
          wiresGroup.add(ring)
          looseRings.push(ring)
        }
        ringGeo.dispose()
        ringMat.dispose()
      }

      wireRuntimes.push({ wire, mesh, looseRings })
    })
  }

  const disposeMountedDevice = (rt: MountedDeviceRuntime): void => {
    devicesGroup.remove(rt.container)
    if (rt.labelSprite) {
      rt.labelSprite.material.map?.dispose()
      rt.labelSprite.material.dispose()
    }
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
            }
          })

          const devContainer = new THREE.Group()
          devContainer.name = `Mounted_${spec.id}`
          devContainer.userData.componentId = spec.id
          devContainer.position.set(spec.position[0], spec.position[1], spec.position[2])
          devContainer.rotation.y = spec.rotationY ?? 0

          // Align asset nicely to mount point or bench floor
          asset.root.updateMatrixWorld(true)
          const box = new THREE.Box3().setFromObject(asset.root)
          const center = box.getCenter(new THREE.Vector3())
          if (spec.engineKind === 'MOTOR_3P') {
            // Sit feet flat on bench top
            asset.root.position.set(-center.x, -box.min.y, -center.z)
          } else {
            // Align back flush against DIN rail / backplane
            asset.root.position.set(-center.x, -center.y, -box.min.z)
          }
          devContainer.add(asset.root)

          const labelSprite = createDesignatorSprite(spec.designator)
          if (labelSprite) {
            const topY =
              spec.engineKind === 'MOTOR_3P'
                ? box.max.y - box.min.y + 0.025
                : (box.max.y - box.min.y) * 0.5 + 0.018
            labelSprite.position.set(0, topY, 0.045)
            devContainer.add(labelSprite)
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
              new THREE.SphereGeometry(0.005, 12, 10),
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
    rebuildWireMeshes(wires)
    options.onAssetStatus?.({
      loaded: mountedDevices.size > 0 && !firstError,
      loadedCount: mountedDevices.size,
      terminalCount: terminalWorldPos.size,
      error: firstError,
    })
  }

  // Backward-compatible single sample asset load (used when Workbench starts without explicit layout)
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
    // Update wire overcurrent emissives without recreating geometry
    const overSet = new Set(snapshot.overcurrentWireIds ?? [])
    for (const wr of wireRuntimes) {
      if (wr.mesh.material instanceof THREE.MeshStandardMaterial) {
        const isOver = overSet.has(wr.wire.id)
        const isHi = highlightedWireId === wr.wire.id
        wr.mesh.material.emissive.set(isOver ? '#dc2626' : isHi ? '#0284c7' : '#000000')
        wr.mesh.material.emissiveIntensity = isOver ? 0.7 : isHi ? 0.45 : 0
      }
    }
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

  const pickClosestTerminalWithinRadius = (
    clientX: number,
    clientY: number,
    radiusPx: number,
  ): TerminalPickEvent | null => {
    const rect = renderer.domElement.getBoundingClientRect()
    const px = clientX - rect.left
    const py = clientY - rect.top
    const proj = new THREE.Vector3()

    let best: { evt: TerminalPickEvent; dist: number } | null = null
    for (const [key, worldPos] of terminalWorldPos.entries()) {
      proj.copy(worldPos).project(threeCamera)
      if (proj.z < -1 || proj.z > 1) continue
      const sx = (proj.x * 0.5 + 0.5) * rect.width
      const sy = (-proj.y * 0.5 + 0.5) * rect.height
      const d = Math.hypot(sx - px, sy - py)
      if (d <= radiusPx && (!best || d < best.dist)) {
        const sep = key.indexOf(':')
        if (sep > 0) {
          best = {
            dist: d,
            evt: {
              componentId: key.slice(0, sep),
              terminalId: key.slice(sep + 1),
              key,
            },
          }
        }
      }
    }
    return best?.evt ?? null
  }

  const onContextMenu = (evt: MouseEvent): void => evt.preventDefault()

  const onPointerDown = (evt: PointerEvent): void => {
    if (evt.button === 2) {
      rightDragging = true
      lastPointerX = evt.clientX
      lastPointerY = evt.clientY
      return
    }
    if (evt.button !== 0) return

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
      }
      return
    }

    // Focus mode: DIN placement confirmation takes priority when active
    if (dinPreviewSpec && lastValidDinPlacement) {
      options.onDinRailPlace?.(lastValidDinPlacement)
      return
    }

    // 1. Precision 8px screen-space TERM__* picking (F-201 / F-301)
    const termHit = pickClosestTerminalWithinRadius(
      evt.clientX,
      evt.clientY,
      TERMINAL_PICK_RADIUS_PX + 2,
    )
    if (termHit) {
      focusRing.selectById(termHit.key)
      syncFocusTelemetry()
      options.onTerminalPick?.(termHit)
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
    if (rightDragging) {
      const dx = evt.clientX - lastPointerX
      const dy = evt.clientY - lastPointerY
      lastPointerX = evt.clientX
      lastPointerY = evt.clientY
      const mode = cameraCtrl.getState().mode
      if (mode === 'fps') {
        cameraCtrl.lookFps(-dx * 0.004, -dy * 0.004)
      } else {
        cameraCtrl.orbitFocus(-dx * 0.005, dy * 0.005, 0)
      }
      syncCameraTelemetry()
      return
    }

    if (dinPreviewSpec && cameraCtrl.getState().mode === 'focus') {
      const rect = renderer.domElement.getBoundingClientRect()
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
    }
  }

  const onPointerUp = (): void => {
    rightDragging = false
  }

  const onWheel = (evt: WheelEvent): void => {
    if (cameraCtrl.getState().mode !== 'focus') return
    evt.preventDefault()
    cameraCtrl.orbitFocus(0, 0, Math.sign(evt.deltaY) * 0.08)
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
      syncCameraTelemetry()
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

    renderer.render(scene, threeCamera)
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
    syncSceneLayout,
    syncWires: (wires) => {
      rebuildWireMeshes(wires)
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
      applySimulationSnapshot(latestSnapshot)
    },
    setKeyboardInteractionMode: (nextMode) => {
      keyboardInteractionMode = nextMode
      if (nextMode !== 'wire') {
        focusRing.cancelPending()
        syncFocusTelemetry()
      }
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
      automationStage.dispose()
      for (const rt of mountedDevices.values()) {
        disposeMountedDevice(rt)
      }
      mountedDevices.clear()
      pmremHandle?.dispose()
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
