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

export interface TrainingRoomViewportOptions {
  readonly container: HTMLElement
  readonly sampleAssetUrl?: string
  readonly reducedMotion?: boolean
  readonly onCameraChange?: (state: CameraFrameState) => void
  readonly onKeyboardFocusChange?: (
    active: KeyboardFocusItem | null,
    pendingStart: KeyboardFocusItem | null,
  ) => void
  readonly onKeyboardConfirm?: (result: KeyboardConfirmResult) => void
  readonly onAssetStatus?: (status: { loaded: boolean; terminalCount: number; error?: string }) => void
}

export interface TrainingRoomViewportHandle {
  readonly webglAvailable: boolean
  readonly camera: DualCameraController
  readonly focusRing: KeyboardFocusRing
  enterWorkstationFocus(target?: WorkstationFocusTarget): void
  exitWorkstationFocus(): void
  dispose(): void
}

/**
 * Mounts the calibrated industrial training room 3D viewport with FPS/Focus dual camera,
 * keyboard accessibility focus ring, and real `.glb` asset loading.
 * Gracefully degrades without throwing when WebGL is unavailable in headless environments.
 */
export function mountTrainingRoomViewport(
  options: TrainingRoomViewportOptions,
): TrainingRoomViewportHandle {
  const { container } = options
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
  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#0f151d')
  scene.fog = new THREE.Fog('#0f151d', 9, 18)

  const threeCamera = new THREE.PerspectiveCamera(
    52,
    Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
    0.05,
    40,
  )

  // Calibrated industrial training lab lighting
  const hemi = new THREE.HemisphereLight('#d8e4f2', '#263142', 0.95)
  scene.add(hemi)
  const keyLight = new THREE.DirectionalLight('#f4f7fb', 1.15)
  keyLight.position.set(2.4, 3.8, 2.2)
  scene.add(keyLight)

  // Architectural room shell: floor grid + rear wall + DIN35 workstation reference plane
  const floorGrid = new THREE.GridHelper(10, 20, '#33465e', '#1d2734')
  scene.add(floorGrid)

  const floorPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 8),
    new THREE.MeshStandardMaterial({ color: '#141b24', roughness: 0.9, metalness: 0.05 }),
  )
  floorPlane.rotation.x = -Math.PI / 2
  floorPlane.position.y = -0.002
  scene.add(floorPlane)

  // Control cabinet backplane & 35mm DIN rail mounting frame (architectural workstation frame)
  const workstationGroup = new THREE.Group()
  workstationGroup.name = 'Workstation_CabinetMain'

  const backplane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.4, 1.1),
    new THREE.MeshStandardMaterial({ color: '#1e2733', roughness: 0.65, metalness: 0.35 }),
  )
  backplane.position.set(0, 1.42, -2.06)
  workstationGroup.add(backplane)

  const dinRail = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 0.035, 0.008),
    new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.3, metalness: 0.85 }),
  )
  dinRail.position.set(0, 1.44, -2.05)
  workstationGroup.add(dinRail)

  // Interactive focus hit plane on the cabinet backplane
  const focusHitTarget = backplane
  scene.add(workstationGroup)

  // Highlight ring for keyboard-focused TERM__* anchor
  const focusMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.008, 0.014, 24),
    new THREE.MeshBasicMaterial({ color: '#f59e0b', side: THREE.DoubleSide }),
  )
  focusMarker.visible = false
  scene.add(focusMarker)

  // Load real `.glb` asset when URL is supplied (strictly adhering to ready-made .glb pipeline)
  if (options.sampleAssetUrl) {
    void loadGlbAssetWithAnchors(options.sampleAssetUrl)
      .then((asset) => {
        if (disposed) return
        asset.root.position.set(-0.027, 1.4, -2.04)
        workstationGroup.add(asset.root)

        const focusItems: KeyboardFocusItem[] = []
        const worldPos = new THREE.Vector3()
        let idx = 0
        for (const [anchorName, obj] of asset.anchors.terminals.entries()) {
          obj.getWorldPosition(worldPos)
          // Spread terminal marker visually if sample fixture nodes sit at origin
          const offsetX = -0.02 + idx * 0.012
          focusItems.push({
            id: `qf1:${anchorName}`,
            kind: 'terminal',
            componentId: 'qf1',
            terminalId: anchorName.replace(/^TERM__/, ''),
            label: `QF1 · ${anchorName.replace(/^TERM__/, '')}`,
            worldPosition: [worldPos.x + offsetX, worldPos.y + 0.04, worldPos.z + 0.04],
          })
          idx += 1
        }
        focusRing.setItems(focusItems)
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
      renderer.dispose()
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement)
      }
    },
  }
}
