import * as THREE from 'three'
import {
  DEFAULT_CABINET_FOCUS_TARGET,
  DualCameraController,
  type CameraFrameState,
  type WorkstationFocusTarget,
} from '../camera/dual-camera'
import {
  KeyboardFocusRing,
  type KeyboardConfirmResult,
  type KeyboardFocusItem,
} from '../interaction/keyboard-focus'
import { loadGlbAssetWithAnchors } from '../loader/glb-loader'

export type ViewportTheme = 'light' | 'dark'

export interface TrainingRoomViewportOptions {
  readonly container: HTMLElement
  readonly sampleAssetUrl?: string
  readonly theme?: ViewportTheme
  readonly reducedMotion?: boolean
  readonly onCameraChange?: (state: CameraFrameState) => void
  readonly onKeyboardFocusChange?: (
    active: KeyboardFocusItem | null,
    pendingStart: KeyboardFocusItem | null,
  ) => void
  readonly onTerminalListChange?: (items: readonly KeyboardFocusItem[]) => void
  readonly onKeyboardConfirm?: (result: KeyboardConfirmResult) => void
  readonly onAssetStatus?: (status: { loaded: boolean; terminalCount: number; error?: string }) => void
}

export interface TrainingRoomViewportHandle {
  readonly webglAvailable: boolean
  readonly camera: DualCameraController
  readonly focusRing: KeyboardFocusRing
  enterWorkstationFocus(target?: WorkstationFocusTarget): void
  exitWorkstationFocus(): void
  focusAnchorById(id: string): void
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
  ambientIntensity: 1.05,
  hemiSky: '#ffffff',
  hemiGround: '#d8e3ec',
  hemiIntensity: 1.15,
  keyColor: '#ffffff',
  keyIntensity: 0.9,
  fillColor: '#f3f8fc',
  fillIntensity: 0.55,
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
  ambientIntensity: 0.55,
  hemiSky: '#d4e6f4',
  hemiGround: '#1e3040',
  hemiIntensity: 0.95,
  keyColor: '#f4f9fc',
  keyIntensity: 1.15,
  fillColor: '#86aec9',
  fillIntensity: 0.5,
  floorColor: '#15212d',
  wallColor: '#121e29',
  backplaneColor: '#2c3f52',
  frameColor: '#56728a',
  standColor: '#243647',
  benchTopColor: '#364b5f',
  shadowOpacity: 0.34,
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

  // Mounting slot perforations along the DIN35 rail centerline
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

/**
 * Mounts the calibrated industrial training room 3D viewport with FPS/Focus dual camera,
 * keyboard accessibility focus ring, dynamic Light/Dark lab lighting, and real `.glb` loading.
 * Gracefully degrades without throwing when WebGL is unavailable in headless environments.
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
        const res = focusRing.confirmSelection('wire')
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
    52,
    Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
    0.05,
    40,
  )

  const ambient = new THREE.AmbientLight('#ffffff', 1.05)
  scene.add(ambient)
  const hemi = new THREE.HemisphereLight('#ffffff', '#d8e3ec', 1.15)
  scene.add(hemi)
  const keyLight = new THREE.DirectionalLight('#ffffff', 0.9)
  keyLight.position.set(2.4, 3.8, 2.8)
  scene.add(keyLight)
  const fillLight = new THREE.DirectionalLight('#f3f8fc', 0.55)
  fillLight.position.set(-2.2, 2.4, 3.0)
  scene.add(fillLight)

  // Architectural room shell: dual-theme floor grids + floor plane + rear wall + bench grounding
  const floorGridLight = new THREE.GridHelper(10, 20, '#9db1c2', '#c7d5e0')
  const floorGridDark = new THREE.GridHelper(10, 20, '#2c4154', '#1b2a37')
  scene.add(floorGridLight)
  scene.add(floorGridDark)

  const floorMaterial = new THREE.MeshStandardMaterial({
    color: '#dde5ec',
    roughness: 0.92,
    metalness: 0.0,
  })
  const floorPlane = new THREE.Mesh(new THREE.PlaneGeometry(10, 8), floorMaterial)
  floorPlane.rotation.x = -Math.PI / 2
  floorPlane.position.y = -0.002
  scene.add(floorPlane)

  const wallMaterial = new THREE.MeshBasicMaterial({ color: '#eef3f7' })
  const rearWall = new THREE.Mesh(new THREE.PlaneGeometry(12, 5), wallMaterial)
  rearWall.position.set(0, 2.4, -2.35)
  scene.add(rearWall)

  // Architectural control cabinet mounting plate, perimeter frame, bench stand, DIN35 rails & wire ducts
  const workstationGroup = new THREE.Group()
  workstationGroup.name = 'Workstation_CabinetMain'

  const backplaneMaterial = new THREE.MeshStandardMaterial({
    color: '#fafcfd',
    roughness: 0.72,
    metalness: 0.02,
  })
  const backplane = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 1.12), backplaneMaterial)
  backplane.position.set(0, 1.42, -2.06)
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
  const benchTop = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.04, 0.54), benchTopMaterial)
  benchTop.position.set(0, 0.83, -1.85)
  const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.82, 0.44), standMaterial)
  leftLeg.position.set(-0.69, 0.41, -1.85)
  const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.82, 0.44), standMaterial)
  rightLeg.position.set(0.69, 0.41, -1.85)
  const crossBar = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.04, 0.04), standMaterial)
  crossBar.position.set(0, 0.24, -1.96)
  workstationGroup.add(benchTop, leftLeg, rightLeg, crossBar)

  // Subtle floor contact shadow grounding beneath the training bench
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

  const railMaterial = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: railTexLight,
    roughness: 0.34,
    metalness: 0.14,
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
  for (const yPos of [1.82, 1.41, 1.02]) {
    const duct = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.044, 0.03), ductMaterial)
    duct.position.set(0, yPos, -2.04)
    workstationGroup.add(duct)
  }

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

  // Highlight ring sized to match real 18mm-pitch DIN breaker terminal screws
  const focusMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.0045, 0.0085, 24),
    new THREE.MeshBasicMaterial({ color: '#d97706', side: THREE.DoubleSide }),
  )
  focusMarker.visible = false
  scene.add(focusMarker)

  // Load real `.glb` asset when URL is supplied (strictly adhering to ready-made .glb pipeline)
  if (options.sampleAssetUrl) {
    void loadGlbAssetWithAnchors(options.sampleAssetUrl)
      .then((asset) => {
        if (disposed) return
        asset.root.position.set(-0.027, 1.54, -2.04)
        workstationGroup.add(asset.root)
        workstationGroup.updateWorldMatrix(true, true)

        const focusItems: KeyboardFocusItem[] = []
        const worldPos = new THREE.Vector3()
        for (const [anchorName, obj] of asset.anchors.terminals.entries()) {
          obj.getWorldPosition(worldPos)
          focusItems.push({
            id: `qf1:${anchorName}`,
            kind: 'terminal',
            componentId: 'qf1',
            terminalId: anchorName.replace(/^TERM__/, ''),
            label: `QF1 · ${anchorName.replace(/^TERM__/, '')}`,
            worldPosition: [worldPos.x, worldPos.y, worldPos.z + 0.003],
          })
        }
        focusRing.setItems(focusItems)
        options.onTerminalListChange?.(focusItems)
        syncFocusTelemetry()
        options.onAssetStatus?.({ loaded: true, terminalCount: asset.anchors.terminals.size })
      })
      .catch((err) => {
        if (disposed) return
        options.onAssetStatus?.({
          loaded: false,
          terminalCount: 0,
          error: err instanceof Error ? err.message : String(err),
        })
      })
  }

  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()

  const onContextMenu = (evt: MouseEvent): void => evt.preventDefault()

  const onPointerDown = (evt: PointerEvent): void => {
    if (evt.button === 2) {
      rightDragging = true
      lastPointerX = evt.clientX
      lastPointerY = evt.clientY
      return
    }
    if (evt.button === 0 && cameraCtrl.getState().mode === 'fps') {
      const rect = renderer.domElement.getBoundingClientRect()
      ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
      ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
      raycaster.setFromCamera(ndc, threeCamera)
      if (raycaster.intersectObject(focusHitTarget, false).length > 0) {
        enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
      }
    }
  }

  const onPointerMove = (evt: PointerEvent): void => {
    if (!rightDragging) return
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
    setTheme: applyTheme,
    dispose: () => {
      disposed = true
      cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      renderer.domElement.removeEventListener('contextmenu', onContextMenu)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('wheel', onWheel)
      railTexLight?.dispose()
      railTexDark?.dispose()
      ductTexLight?.dispose()
      ductTexDark?.dispose()
      renderer.dispose()
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement)
      }
    },
  }
}
