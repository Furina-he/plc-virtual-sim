import * as THREE from 'three'
import type { BenchMeterId, DmmBlackJack, DmmRedJack, Vec3 } from '@plc-sim/core'
import { loadGlbAssetWithAnchors, type LoadedGlbAsset } from '../loader/glb-loader'
import {
  resolveSilkscreenAnisotropy,
  scheduleCanvasTextureFontRedraw,
  SILKSCREEN_MONO_FONT,
} from '../visuals/industrial-polish'

export type { BenchMeterId, DmmBlackJack, DmmRedJack }
export type DmmDialMode = 'OFF' | 'VAC' | 'VDC' | 'OHM' | 'CONT'

export const BENCH_SURFACE_Y = 0.851

export const DEFAULT_BENCH_METER_POSITIONS: Readonly<Record<BenchMeterId, Vec3>> = {
  // Placed tightly in the unobstructed right ESD bench sightline (never covered by bottom-left WorkbenchBottomBar)
  dmm: [0.34, BENCH_SURFACE_Y, -1.65],
  clamp: [0.52, BENCH_SURFACE_Y, -1.60],
  tacho: [0.22, BENCH_SURFACE_Y, -1.60],
}

export const DUAL_MOTOR_METER_POSITIONS: Readonly<Record<BenchMeterId, Vec3>> = {
  dmm: [0.57, BENCH_SURFACE_Y, -1.58],
  clamp: [-0.57, BENCH_SURFACE_Y, -1.82],
  tacho: [-0.57, BENCH_SURFACE_Y, -1.60],
}

export const BENCH_METER_GLB_URLS: Readonly<Record<BenchMeterId, string>> = {
  dmm: '/assets/cabinet/meter-dmm.glb',
  clamp: '/assets/cabinet/meter-clamp.glb',
  tacho: '/assets/cabinet/meter-tachometer.glb',
}

export const VOLTAGE_PEN_GLB_URL = '/assets/cabinet/tool-voltage-pen.glb'

export const BENCH_METER_COLLISION_RADIUS_M: Readonly<Record<BenchMeterId, number>> = {
  dmm: 0.095,
  clamp: 0.075,
  tacho: 0.072,
}

export interface BenchObstacleCircle {
  readonly x: number
  readonly z: number
  readonly radius: number
}

/**
 * Resolves an ESD benchtop XZ coordinate for a bench instrument while clamping to
 * the physical desk bounds and pushing cleanly out of overlapping meters or motors.
 */
export function resolveBenchMeterCollisionPosition(
  meterId: BenchMeterId,
  candidate: readonly [number, number],
  obstacles: readonly BenchObstacleCircle[],
): Vec3 {
  const minX = -0.66
  const maxX = 0.66
  const minZ = -1.92
  const maxZ = -1.55
  const rSelf = BENCH_METER_COLLISION_RADIUS_M[meterId]
  let x = Math.max(minX, Math.min(maxX, candidate[0]))
  let z = Math.max(minZ, Math.min(maxZ, candidate[1]))

  for (let iter = 0; iter < 8; iter++) {
    let pushed = false
    for (const obs of obstacles) {
      const minDist = rSelf + obs.radius + 0.012
      const dx = x - obs.x
      const dz = z - obs.z
      const dist = Math.hypot(dx, dz)
      if (dist < minDist) {
        const push = minDist - dist
        if (dist > 1e-4) {
          x += (dx / dist) * push
          z += (dz / dist) * push
        } else {
          // Deterministic nudge toward unobstructed right bench side
          x += x >= 0 ? push : -push
        }
        x = Math.max(minX, Math.min(maxX, x))
        z = Math.max(minZ, Math.min(maxZ, z))
        pushed = true
      }
    }
    if (!pushed) break
  }

  return [
    Math.round(x * 100) / 100,
    BENCH_SURFACE_Y,
    Math.round(z * 100) / 100,
  ]
}

export const DMM_DIAL_MODES: readonly DmmDialMode[] = ['OFF', 'VAC', 'VDC', 'OHM', 'CONT']

export const DMM_DIAL_ANGLE_BY_MODE: Readonly<Record<DmmDialMode, number>> = {
  OFF: 1.12,
  VAC: 0.54,
  VDC: 0.0,
  OHM: -0.54,
  CONT: -1.12,
}

export function dmmDialModeFromAngle(angleRad: number): DmmDialMode {
  let best: DmmDialMode = 'VAC'
  let bestDist = Infinity
  for (const mode of DMM_DIAL_MODES) {
    const d = Math.abs(angleRad - DMM_DIAL_ANGLE_BY_MODE[mode])
    if (d < bestDist) {
      bestDist = d
      best = mode
    }
  }
  return best
}

export interface DmmBenchVisualState {
  readonly deployed: boolean
  readonly position: Vec3
  readonly mode: DmmDialMode
  readonly redJack: DmmRedJack
  readonly blackJack: DmmBlackJack
  readonly readingText: string
  readonly unitText: string
  readonly fuseBlown: boolean
  readonly jackError: string | null
  readonly continuityBeep: boolean
  readonly displayHold?: boolean
  readonly relActive?: boolean
  readonly relRefText?: string | null
  readonly redTerminalPos: Vec3 | null
  readonly blackTerminalPos: Vec3 | null
}

export interface ClampBenchVisualState {
  readonly deployed: boolean
  readonly position: Vec3
  readonly currentA: number | null
  readonly displayText?: string
  readonly displayHold?: boolean
  readonly relActive?: boolean
  readonly clampedWireId: string | null
  readonly clampedPoint: Vec3 | null
  readonly jawOpen01?: number
}

export interface TachoBenchVisualState {
  readonly deployed: boolean
  readonly position: Vec3
  readonly rpm: number | null
  readonly displayHold?: boolean
  /** Designator painted on the 3D LCD (stays on sampled motor while HOLD is active). */
  readonly displayMotorLabel?: string | null
  readonly targetMotorId: string | null
  readonly targetShaftPos: Vec3 | null
}

export interface BenchMetersVisualState {
  readonly activeMeterId: BenchMeterId | null
  readonly dmm: DmmBenchVisualState
  readonly clamp: ClampBenchVisualState
  readonly tacho: TachoBenchVisualState
}

const DSEG7_FONT = `'DSEG7 Classic', ${SILKSCREEN_MONO_FONT}`
const LCD_REDRAW_MIN_MS = 100 // <= 10 Hz dirty-flagged screen update budget

interface LiveScreenSurface {
  readonly mesh: THREE.Mesh
  readonly canvas: HTMLCanvasElement
  readonly ctx: CanvasRenderingContext2D
  readonly texture: THREE.CanvasTexture
  lastSignature: string
  lastPaintMs: number
}

function createLiveScreenSurface(
  widthPx: number,
  heightPx: number,
  planeWidthM: number,
  planeHeightM: number,
  maxAnisotropy: number,
): LiveScreenSurface | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = widthPx
  canvas.height = heightPx
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = resolveSilkscreenAnisotropy(maxAnisotropy)
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    toneMapped: false,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(planeWidthM, planeHeightM), mat)
  mesh.renderOrder = 3
  return {
    mesh,
    canvas,
    ctx,
    texture,
    lastSignature: '',
    lastPaintMs: -Infinity,
  }
}

function disposeLiveScreenSurface(screen: LiveScreenSurface | null): void {
  if (!screen) return
  screen.mesh.geometry.dispose()
  if (screen.mesh.material instanceof THREE.Material) {
    screen.mesh.material.dispose()
  }
  screen.texture.dispose()
}

function tagInteractiveSubtree(root: THREE.Object3D, meterId: BenchMeterId, meterPart: string): void {
  root.userData.meterId = meterId
  root.userData.meterPart = meterPart
  root.traverse((obj) => {
    obj.userData.meterId = meterId
    if (!obj.userData.meterPart) {
      obj.userData.meterPart = meterPart
    }
  })
}

/**
 * Creates a sculpted 3D DMM probe handle (insulated grip, finger guard, stainless tip)
 * that sits either in its ESD bench holster, follows drag cursor, or contacts a 3D terminal.
 */
function createDmmProbeAssembly(color: 'red' | 'black'): {
  readonly root: THREE.Group
  readonly tailAnchor: THREE.Object3D
} {
  const root = new THREE.Group()
  root.name = color === 'red' ? 'DmmProbe_Red' : 'DmmProbe_Black'
  const primaryHex = color === 'red' ? '#dc2626' : '#1e293b'
  const accentHex = color === 'red' ? '#991b1b' : '#334155'

  const bodyMat = new THREE.MeshStandardMaterial({
    color: primaryHex,
    roughness: 0.42,
    metalness: 0.08,
  })
  const guardMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    roughness: 0.48,
    metalness: 0.12,
  })
  const tipMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    roughness: 0.22,
    metalness: 0.92,
  })

  // Origin = needle contact tip pointing along -Z (handle extends toward +Z)
  const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.00075, 0.0014, 0.018, 10), tipMat)
  needle.rotation.x = Math.PI / 2
  needle.position.z = 0.009

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0046, 0.014, 12), guardMat)
  collar.rotation.x = Math.PI / 2
  collar.position.z = 0.025

  const fingerGuard = new THREE.Mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 0.004, 14), guardMat)
  fingerGuard.rotation.x = Math.PI / 2
  fingerGuard.position.z = 0.034

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0044, 0.068, 14), bodyMat)
  grip.rotation.x = Math.PI / 2
  grip.position.z = 0.070

  const strainRelief = new THREE.Mesh(new THREE.CylinderGeometry(0.0036, 0.0022, 0.016, 10), guardMat)
  strainRelief.rotation.x = Math.PI / 2
  strainRelief.position.z = 0.111

  const tailAnchor = new THREE.Object3D()
  tailAnchor.position.set(0, 0, 0.120)

  root.add(needle, collar, fingerGuard, grip, strainRelief, tailAnchor)
  tagInteractiveSubtree(root, 'dmm', color === 'red' ? 'probe:red' : 'probe:black')
  return { root, tailAnchor }
}

/**
 * Builds a right-angle shrouded banana plug boot inserted into a DMM jack socket.
 */
function createBananaPlugBoot(color: 'red' | 'black'): {
  readonly group: THREE.Group
  readonly cordExit: THREE.Object3D
} {
  const group = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({
    color: color === 'red' ? '#dc2626' : '#18181b',
    roughness: 0.44,
    metalness: 0.08,
  })
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0052, 0.0052, 0.016, 12), mat)
  barrel.rotation.x = Math.PI / 2
  barrel.position.z = 0.008
  const elbow = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0028, 0.022, 10), mat)
  elbow.position.set(0, -0.011, 0.014)
  const cordExit = new THREE.Object3D()
  cordExit.position.set(0, -0.022, 0.014)
  group.add(barrel, elbow, cordExit)
  tagInteractiveSubtree(group, 'dmm', color === 'red' ? 'plug:red' : 'plug:black')
  return { group, cordExit }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.lineTo(x + w - rad, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad)
  ctx.lineTo(x + w, y + h - rad)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h)
  ctx.lineTo(x + rad, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad)
  ctx.lineTo(x, y + rad)
  ctx.quadraticCurveTo(x, y, x + rad, y)
  ctx.closePath()
}

function drawCanvasBargraph(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  segCount: number,
  ratio: number,
  litColor: string,
  trackColor: string,
): void {
  const clamped = Math.max(0, Math.min(1, ratio))
  const lit = Math.round(clamped * segCount)
  const gap = 3
  const segW = (w - gap * (segCount - 1)) / segCount
  for (let i = 0; i < segCount; i++) {
    const isMajor = i === 0 || i === segCount - 1 || i === Math.floor(segCount / 2) || i % 5 === 0
    const sh = isMajor ? h : Math.round(h * 0.68)
    const sy = y + (h - sh)
    ctx.fillStyle = i < lit ? litColor : trackColor
    ctx.fillRect(x + i * (segW + gap), sy, segW, sh)
  }
}

function createDialScaleDecal(maxAnisotropy: number): THREE.Mesh | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const paint = (): void => {
    ctx.clearRect(0, 0, 512, 512)
    const cx = 256
    const cy = 256

    // Outer recessed matte charcoal dial fascia
    ctx.beginPath()
    ctx.arc(cx, cy, 240, 0, Math.PI * 2)
    ctx.fillStyle = '#181d23'
    ctx.fill()
    ctx.lineWidth = 6
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)'
    ctx.stroke()

    // Subtle inner concentric machined ring for the rotating 3D pointer ridge
    ctx.beginPath()
    ctx.arc(cx, cy, 146, 0, Math.PI * 2)
    ctx.fillStyle = '#242b34'
    ctx.fill()
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)'
    ctx.stroke()

    // Color-coded industrial function sector arcs framing the pointer track
    const drawSectorArc = (a1: number, a2: number, color: string): void => {
      const r1 = -Math.PI / 2 - a1
      const r2 = -Math.PI / 2 - a2
      ctx.beginPath()
      ctx.arc(cx, cy, 160, Math.min(r1, r2), Math.max(r1, r2))
      ctx.strokeStyle = color
      ctx.lineWidth = 8
      ctx.lineCap = 'round'
      ctx.stroke()
    }
    drawSectorArc(0.84, 0.28, '#f59e0b') // V~
    drawSectorArc(0.20, -0.20, '#38bdf8') // V=
    drawSectorArc(-0.28, -0.82, '#10b981') // OHM
    drawSectorArc(-0.90, -1.32, '#f97316') // CONT

    // Fine minor graduation ticks around upper hemisphere
    for (let deg = -76; deg <= 76; deg += 4) {
      const rad = ((deg - 90) * Math.PI) / 180
      ctx.beginPath()
      ctx.moveTo(cx + Math.cos(rad) * 149, cy + Math.sin(rad) * 149)
      ctx.lineTo(cx + Math.cos(rad) * 155, cy + Math.sin(rad) * 155)
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)'
      ctx.lineWidth = 2
      ctx.stroke()
    }

    const ticks: readonly { label: string; angleRad: number; color: string }[] = [
      { label: 'OFF', angleRad: DMM_DIAL_ANGLE_BY_MODE.OFF, color: '#f8fafc' },
      { label: 'V~', angleRad: DMM_DIAL_ANGLE_BY_MODE.VAC, color: '#fbbf24' },
      { label: 'V=', angleRad: DMM_DIAL_ANGLE_BY_MODE.VDC, color: '#38bdf8' },
      { label: 'Ω', angleRad: DMM_DIAL_ANGLE_BY_MODE.OHM, color: '#34d399' },
      { label: ')))', angleRad: DMM_DIAL_ANGLE_BY_MODE.CONT, color: '#fb923c' },
    ]
    ctx.font = `700 42px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const t of ticks) {
      // Canvas Y is downward; Three.js Z rotation +angle moves top (+Y) left (-X)
      const rad = -Math.PI / 2 - t.angleRad
      const rx = cx + Math.cos(rad) * 204
      const ry = cy + Math.sin(rad) * 204
      ctx.fillStyle = t.color
      ctx.fillText(t.label, rx, ry)

      // Detent dot + major radial tick
      ctx.beginPath()
      ctx.moveTo(cx + Math.cos(rad) * 148, cy + Math.sin(rad) * 148)
      ctx.lineTo(cx + Math.cos(rad) * 172, cy + Math.sin(rad) * 172)
      ctx.strokeStyle = t.color
      ctx.lineWidth = 7
      ctx.lineCap = 'round'
      ctx.stroke()
    }

    // Bottom safety legend
    ctx.fillStyle = 'rgba(203, 213, 225, 0.85)'
    ctx.font = `700 22px ${SILKSCREEN_MONO_FONT}`
    ctx.fillText('TRUE RMS', cx, 424)
    ctx.font = `600 18px ${SILKSCREEN_MONO_FONT}`
    ctx.fillStyle = 'rgba(148, 163, 184, 0.72)'
    ctx.fillText('CAT III 600V', cx, 454)
  }
  paint()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = resolveSilkscreenAnisotropy(maxAnisotropy)
  scheduleCanvasTextureFontRedraw(tex, paint)
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  })
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(0.026, 48), mat)
  mesh.renderOrder = 2
  return mesh
}

function createJackLabelDecal(text: string, colorHex: string, maxAnisotropy: number): THREE.Mesh | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 192
  canvas.height = 72
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const paint = (): void => {
    ctx.clearRect(0, 0, 192, 72)
    drawRoundedRectPath(ctx, 4, 4, 184, 64, 12)
    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)'
    ctx.fill()
    ctx.strokeStyle = colorHex
    ctx.lineWidth = 4
    ctx.stroke()
    ctx.fillStyle = colorHex
    ctx.font = `700 34px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 96, 38)
  }
  paint()
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = resolveSilkscreenAnisotropy(maxAnisotropy)
  scheduleCanvasTextureFontRedraw(tex, paint)
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true })
  return new THREE.Mesh(new THREE.PlaneGeometry(0.021, 0.0085), mat)
}

/**
 * Loads the validated CC0 electrician voltage test pen asset (`/assets/cabinet/tool-voltage-pen.glb`,
 * derived from `driver-hand-screwdriver-61ecc731` via `assets-pipeline` with `TERM__TIP` & `EMIT__NEON`)
 * and drives live neon glow on its translucent amber handle when touching energized (>= 50 V) terminals.
 */
export interface NeonVoltagePencilHandle {
  readonly group: THREE.Group
  setLit(lit: boolean): void
  dispose(): void
}

export function createNeonVoltagePencilHandle(): NeonVoltagePencilHandle {
  const group = new THREE.Group()
  group.name = 'NeonVoltageTestPencil'
  group.visible = false

  // Tip rests at local origin (0,0,0); shaft & translucent amber handle extend gently toward viewer (+Z)
  const pivot = new THREE.Group()
  pivot.rotation.x = -0.32
  pivot.rotation.y = 0.24
  group.add(pivot)

  const abortCtrl = new AbortController()
  let loadedAsset: LoadedGlbAsset | null = null
  const glowMats: THREE.MeshStandardMaterial[] = []
  let neonLight: THREE.PointLight | null = null
  let currentLit = false
  let disposed = false

  const applyLitMaterials = (lit: boolean): void => {
    currentLit = lit
    for (const mat of glowMats) {
      if (lit) {
        mat.emissive.set('#ff6a00')
        mat.emissiveIntensity = 2.4
      } else {
        mat.emissive.set('#000000')
        mat.emissiveIntensity = 0
      }
    }
    if (neonLight) {
      neonLight.intensity = lit ? 1.6 : 0
    }
  }

  void loadGlbAssetWithAnchors(VOLTAGE_PEN_GLB_URL, { signal: abortCtrl.signal })
    .then((asset) => {
      if (disposed || abortCtrl.signal.aborted) {
        asset.dispose()
        return
      }
      loadedAsset = asset
      asset.root.updateMatrixWorld(true)
      const tipAnchor = asset.anchors.terminals.get('TERM__TIP')
      const tipOffset = new THREE.Vector3()
      if (tipAnchor) {
        tipAnchor.getWorldPosition(tipOffset)
      } else {
        const box = new THREE.Box3().setFromObject(asset.root)
        box.getCenter(tipOffset)
        tipOffset.z = box.min.z
      }
      // Translate loaded GLB so TERM__TIP sits cleanly at pivot origin (0, 0, 0)
      asset.root.position.sub(tipOffset)
      asset.root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return
        obj.raycast = () => {}
        const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
        for (const m of mats) {
          if (!(m instanceof THREE.MeshStandardMaterial)) continue
          const mName = `${obj.name} ${m.name}`.toLowerCase()
          if (
            mName.includes('amber') ||
            mName.includes('orange') ||
            mName.includes('grip') ||
            mName.includes('polymer')
          ) {
            glowMats.push(m)
          }
        }
      })

      neonLight = new THREE.PointLight('#fb923c', 0, 0.22, 2)
      const emitAnchor = asset.anchors.emitters.get('EMIT__NEON')
      if (emitAnchor) {
        const ep = new THREE.Vector3()
        emitAnchor.getWorldPosition(ep)
        neonLight.position.copy(ep)
      } else {
        neonLight.position.set(0, 0, 0.088)
      }
      pivot.add(asset.root, neonLight)
      applyLitMaterials(currentLit)
    })
    .catch(() => {
      // Ignore abort / headless asset-less unit test env
    })

  return {
    group,
    setLit(lit) {
      applyLitMaterials(lit)
    },
    dispose() {
      disposed = true
      abortCtrl.abort()
      if (loadedAsset) {
        pivot.remove(loadedAsset.root)
        loadedAsset.dispose()
        loadedAsset = null
      }
      if (neonLight) {
        pivot.remove(neonLight)
        neonLight = null
      }
      glowMats.length = 0
    },
  }
}

/**
 * Live 3-line dark-red DSEG7 LED display attached to mounted DIN35 `POWER_METER_3P` (`meter-power-3p.glb`).
 */
export interface PowerMeter3pDisplayHandle {
  readonly mesh: THREE.Mesh
  update(uabV: number, ubcV: number, ucaV: number, powered: boolean, nowMs?: number): void
  dispose(): void
}

export function createPowerMeter3pDisplayHandle(maxAnisotropy: number): PowerMeter3pDisplayHandle | null {
  const surface = createLiveScreenSurface(512, 384, 0.056, 0.044, maxAnisotropy)
  if (!surface) return null

  const paint = (uab: number, ubc: number, uca: number, powered: boolean): void => {
    const { ctx, canvas } = surface
    const w = canvas.width
    const h = canvas.height
    ctx.fillStyle = '#090d12'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#334155'
    ctx.lineWidth = 6
    ctx.strokeRect(5, 5, w - 10, h - 10)
    // Subtle inner dark glass bevel
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)'
    ctx.lineWidth = 2
    ctx.strokeRect(14, 14, w - 28, h - 28)

    const rows: readonly { label: string; dot: string; val: number }[] = [
      { label: 'Uab', dot: '#facc15', val: uab },
      { label: 'Ubc', dot: '#22c55e', val: ubc },
      { label: 'Uca', dot: '#ef4444', val: uca },
    ]
    rows.forEach((row, idx) => {
      const y = 72 + idx * 96
      if (idx > 0) {
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.35)'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(24, y - 48)
        ctx.lineTo(w - 24, y - 48)
        ctx.stroke()
      }

      // Phase color dot
      ctx.beginPath()
      ctx.arc(36, y, 6.5, 0, Math.PI * 2)
      ctx.fillStyle = powered ? row.dot : '#334155'
      ctx.fill()

      ctx.fillStyle = '#94a3b8'
      ctx.font = `700 28px ${SILKSCREEN_MONO_FONT}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(row.label, 52, y)

      // Faint ghosted 888.8 LED segments
      ctx.fillStyle = 'rgba(239, 68, 68, 0.10)'
      ctx.font = `700 62px ${DSEG7_FONT}`
      ctx.textAlign = 'right'
      ctx.fillText('888.8', w - 68, y + 2)

      // Live DSEG7 red LED value
      ctx.fillStyle = powered ? '#f43f5e' : '#3f1d22'
      ctx.fillText(powered ? row.val.toFixed(1) : '---.-', w - 68, y + 2)

      ctx.fillStyle = powered ? '#fda4af' : '#475569'
      ctx.font = `700 26px ${SILKSCREEN_MONO_FONT}`
      ctx.textAlign = 'right'
      ctx.fillText('V', w - 26, y + 10)
    })

    // Bottom status strip (50.0 Hz + PWR LED)
    ctx.fillStyle = 'rgba(30, 41, 59, 0.65)'
    ctx.fillRect(16, h - 54, w - 32, 38)
    ctx.beginPath()
    ctx.arc(38, h - 35, 6, 0, Math.PI * 2)
    ctx.fillStyle = powered ? '#22c55e' : '#475569'
    ctx.fill()
    ctx.fillStyle = powered ? '#86efac' : '#64748b'
    ctx.font = `700 20px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(powered ? 'PWR ON · 50.0 Hz' : 'STANDBY', 54, h - 35)
    ctx.textAlign = 'right'
    ctx.fillStyle = '#94a3b8'
    ctx.fillText('3P4W RMS', w - 28, h - 35)

    surface.texture.needsUpdate = true
  }

  paint(0, 0, 0, false)
  scheduleCanvasTextureFontRedraw(surface.texture, () => {
    surface.lastSignature = ''
  })

  return {
    mesh: surface.mesh,
    update(uabV, ubcV, ucaV, powered, nowMs = performance.now()) {
      const sig = `${powered ? 1 : 0}|${uabV.toFixed(1)}|${ubcV.toFixed(1)}|${ucaV.toFixed(1)}`
      if (sig === surface.lastSignature) return
      if (nowMs - surface.lastPaintMs < LCD_REDRAW_MIN_MS && surface.lastSignature !== '') return
      surface.lastSignature = sig
      surface.lastPaintMs = nowMs
      paint(uabV, ubcV, ucaV, powered)
    },
    dispose() {
      disposeLiveScreenSurface(surface)
    },
  }
}

interface SparkParticle {
  readonly mesh: THREE.Mesh
  readonly velocity: THREE.Vector3
}

/**
 * Scheme B Diegetic 3D Benchtop Instruments Controller (ADR-009 / R9c):
 * Loads and manages real ready-made `.glb` models (`meter-dmm.glb`, `meter-clamp.glb`, `meter-tachometer.glb`)
 * directly on the ESD workbench with live <=10Hz CanvasTexture DSEG7 screens, recentered rotary dial,
 * 3 physical banana jacks, flexible catenary probe leads, clamp jaw animation, tachometer laser beam,
 * and transient live-resistance spark bursts.
 */
export class BenchInstrumentsController {
  readonly root: THREE.Group
  private readonly maxAnisotropy: number
  private readonly reducedMotion: boolean
  private disposed = false
  private abortCtrl = new AbortController()

  // DMM runtime
  private dmmContainer = new THREE.Group()
  private dmmAsset: LoadedGlbAsset | null = null
  private dmmScreen: LiveScreenSurface | null = null
  private dmmDialPivot: THREE.Object3D | null = null
  private dmmDialScaleDecal: THREE.Mesh | null = null
  private dmmJackAnchors = new Map<'A10' | 'COM' | 'V_OHM', THREE.Object3D>()
  private dmmJackDecals: THREE.Mesh[] = []
  private dmmRedPlug = createBananaPlugBoot('red')
  private dmmBlackPlug = createBananaPlugBoot('black')
  private dmmRedProbe = createDmmProbeAssembly('red')
  private dmmBlackProbe = createDmmProbeAssembly('black')
  private dmmRedLeadMesh: THREE.Mesh | null = null
  private dmmBlackLeadMesh: THREE.Mesh | null = null
  private dmmRedLeadSig = ''
  private dmmBlackLeadSig = ''
  private dmmRedDragWorldPos: THREE.Vector3 | null = null
  private dmmBlackDragWorldPos: THREE.Vector3 | null = null
  private dmmDialAngleOverride: number | null = null

  // Clamp runtime
  private clampContainer = new THREE.Group()
  private clampAsset: LoadedGlbAsset | null = null
  private clampScreen: LiveScreenSurface | null = null
  private clampJawPivot: THREE.Object3D | null = null
  private clampJawRestRotZ = 0
  private clampDragWorldPos: THREE.Vector3 | null = null
  private clampDragJawOpen: number | null = null

  // Tachometer runtime
  private tachoContainer = new THREE.Group()
  private tachoAsset: LoadedGlbAsset | null = null
  private tachoScreen: LiveScreenSurface | null = null
  private tachoLaserBeam: THREE.Mesh | null = null
  private tachoLaserDot: THREE.Mesh | null = null

  // Transient spark burst (live resistance fuse blow)
  private sparkGroup = new THREE.Group()
  private sparkParticles: SparkParticle[] = []
  private sparkLight: THREE.PointLight | null = null
  private sparkRemainingSec = 0

  private state: BenchMetersVisualState = {
    activeMeterId: null,
    dmm: {
      deployed: true,
      position: DEFAULT_BENCH_METER_POSITIONS.dmm,
      mode: 'VAC',
      redJack: 'V_OHM',
      blackJack: 'COM',
      readingText: '0.0',
      unitText: 'V AC',
      fuseBlown: false,
      jackError: null,
      continuityBeep: false,
      redTerminalPos: null,
      blackTerminalPos: null,
    },
    clamp: {
      deployed: false,
      position: DEFAULT_BENCH_METER_POSITIONS.clamp,
      currentA: null,
      clampedWireId: null,
      clampedPoint: null,
    },
    tacho: {
      deployed: false,
      position: DEFAULT_BENCH_METER_POSITIONS.tacho,
      rpm: null,
      targetMotorId: null,
      targetShaftPos: null,
    },
  }

  constructor(options: { readonly maxAnisotropy: number; readonly reducedMotion: boolean }) {
    this.maxAnisotropy = options.maxAnisotropy
    this.reducedMotion = options.reducedMotion
    this.root = new THREE.Group()
    this.root.name = 'BenchtopInstrumentsGroup'

    this.dmmContainer.name = 'BenchMeter_DMM'
    this.clampContainer.name = 'BenchMeter_Clamp'
    this.tachoContainer.name = 'BenchMeter_Tacho'
    this.sparkGroup.name = 'DmmSparkBurst'

    this.root.add(
      this.dmmContainer,
      this.dmmRedProbe.root,
      this.dmmBlackProbe.root,
      this.dmmRedPlug.group,
      this.dmmBlackPlug.group,
      this.clampContainer,
      this.tachoContainer,
      this.sparkGroup,
    )

    // Pre-build laser beam & dot for tachometer
    const laserMat = new THREE.MeshBasicMaterial({
      color: '#ff1e38',
      transparent: true,
      opacity: 0.78,
      toneMapped: false,
    })
    this.tachoLaserBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0009, 1, 8), laserMat)
    this.tachoLaserBeam.visible = false
    this.tachoLaserBeam.raycast = () => {}
    this.tachoLaserDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.0042, 10, 8),
      new THREE.MeshBasicMaterial({ color: '#ff3b5c', toneMapped: false }),
    )
    this.tachoLaserDot.visible = false
    this.tachoLaserDot.raycast = () => {}
    this.root.add(this.tachoLaserBeam, this.tachoLaserDot)

    this.applyContainerTransforms()
    void this.loadAssets()
  }

  private async loadAssets(): Promise<void> {
    await Promise.all([
      this.loadDmmAsset(),
      this.loadClampAsset(),
      this.loadTachoAsset(),
    ])
    if (!this.disposed) {
      this.syncState(this.state)
    }
  }

  private async loadDmmAsset(): Promise<void> {
    try {
      const asset = await loadGlbAssetWithAnchors(BENCH_METER_GLB_URLS.dmm, {
        signal: this.abortCtrl.signal,
      })
      if (this.disposed) {
        asset.dispose()
        return
      }
      this.dmmAsset = asset
      asset.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true
          obj.receiveShadow = true
          obj.userData.meterId = 'dmm'
          obj.userData.meterPart = 'body'
        }
      })

      // Tilt back comfortably (~26 deg) on ESD bench so LCD & dial face user clearly
      const tiltGroup = new THREE.Group()
      tiltGroup.name = 'DmmTiltPivot'
      tiltGroup.rotation.x = -0.45
      // Bottom of DMM mesh is y = -0.090, back is z = -0.0323 -> lift so bottom edge sits flush on y=0
      asset.root.position.set(0, 0.092, 0)
      tiltGroup.add(asset.root)
      this.dmmContainer.add(tiltGroup)

      // Recenter PIVOT__DIAL to the exact dial disc center (0, -0.0063, 0) without altering GLB file
      const rawDialPivot = asset.anchors.pivots.get('PIVOT__DIAL')
      if (rawDialPivot && rawDialPivot.parent) {
        const centeredPivot = new THREE.Group()
        centeredPivot.name = 'PIVOT__DIAL_CENTERED'
        centeredPivot.position.set(0, -0.0063, 0)
        rawDialPivot.parent.add(centeredPivot)
        rawDialPivot.position.set(0, 0.0063, 0)
        centeredPivot.add(rawDialPivot)
        this.dmmDialPivot = centeredPivot
        tagInteractiveSubtree(centeredPivot, 'dmm', 'dial')
      }

      // Tag the visible round rotary dial disc mesh in meter-dmm.glb as `dial` (not `body`)
      // because PIVOT__DIAL only wraps the pointer ridge while the dial disc sits as a sibling mesh.
      asset.root.updateMatrixWorld(true)
      const invRootMat = new THREE.Matrix4().copy(asset.root.matrixWorld).invert()
      const meshBox = new THREE.Box3()
      const meshCenter = new THREE.Vector3()
      const meshSize = new THREE.Vector3()
      asset.root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || obj.userData.meterPart === 'dial') return
        meshBox.setFromObject(obj)
        if (meshBox.isEmpty()) return
        meshBox.applyMatrix4(invRootMat)
        meshBox.getCenter(meshCenter)
        meshBox.getSize(meshSize)
        if (
          Math.abs(meshCenter.x) < 0.005 &&
          Math.abs(meshCenter.y - -0.0063) < 0.005 &&
          meshSize.x <= 0.062 &&
          meshSize.y <= 0.062 &&
          meshBox.max.z > 0.024
        ) {
          obj.userData.meterId = 'dmm'
          obj.userData.meterPart = 'dial'
        }
      })

      // Dial scale decal flush on the front dial face (Cylinder zMax=0.03108, pointer zMax=0.03223)
      const scaleDecal = createDialScaleDecal(this.maxAnisotropy)
      if (scaleDecal) {
        scaleDecal.position.set(0, -0.0063, 0.03128)
        scaleDecal.userData.meterId = 'dmm'
        scaleDecal.userData.meterPart = 'dial'
        asset.root.add(scaleDecal)
        this.dmmDialScaleDecal = scaleDecal
      }
      const dialHitCyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0295, 0.0295, 0.014, 24),
        new THREE.MeshBasicMaterial({ visible: false }),
      )
      dialHitCyl.rotation.x = Math.PI / 2
      dialHitCyl.position.set(0, -0.0063, 0.0315)
      dialHitCyl.userData.meterId = 'dmm'
      dialHitCyl.userData.meterPart = 'dial'
      asset.root.add(dialHitCyl)
      this.dmmJackDecals.push(dialHitCyl)

      // Live HiDPI DSEG7 LCD screen mounted squarely on the DMM glass window
      const screen = createLiveScreenSurface(512, 320, 0.055, 0.035, this.maxAnisotropy)
      if (screen) {
        screen.mesh.position.set(0, 0.0555, 0.0266)
        screen.mesh.userData.meterId = 'dmm'
        screen.mesh.userData.meterPart = 'screen'
        asset.root.add(screen.mesh)
        this.dmmScreen = screen
        scheduleCanvasTextureFontRedraw(screen.texture, () => {
          screen.lastSignature = ''
        })
      }

      // 3 interactive banana jack sockets at exact physical socket centers (y = -0.0628, z = +0.0227)
      const jackSpecs: readonly { id: 'A10' | 'COM' | 'V_OHM'; x: number; label: string; color: string }[] = [
        { id: 'A10', x: -0.0241, label: '10A', color: '#f59e0b' },
        { id: 'COM', x: 0.0, label: 'COM', color: '#cbd5e1' },
        { id: 'V_OHM', x: 0.0241, label: 'VΩ', color: '#f87171' },
      ]
      for (const spec of jackSpecs) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.0046, 0.0074, 20),
          new THREE.MeshBasicMaterial({ color: spec.color, side: THREE.DoubleSide }),
        )
        ring.position.set(spec.x, -0.0628, 0.0252)
        ring.userData.meterId = 'dmm'
        ring.userData.meterPart = `jack:${spec.id}`
        asset.root.add(ring)
        this.dmmJackDecals.push(ring)

        const hitCyl = new THREE.Mesh(
          new THREE.CylinderGeometry(0.0082, 0.0082, 0.008, 12),
          new THREE.MeshBasicMaterial({ visible: false }),
        )
        hitCyl.rotation.x = Math.PI / 2
        hitCyl.position.set(spec.x, -0.0628, 0.026)
        hitCyl.userData.meterId = 'dmm'
        hitCyl.userData.meterPart = `jack:${spec.id}`
        asset.root.add(hitCyl)
        this.dmmJackDecals.push(hitCyl)

        const labelDecal = createJackLabelDecal(spec.label, spec.color, this.maxAnisotropy)
        if (labelDecal) {
          labelDecal.position.set(spec.x, -0.0775, 0.0255)
          labelDecal.userData.meterId = 'dmm'
          labelDecal.userData.meterPart = `jack:${spec.id}`
          asset.root.add(labelDecal)
          this.dmmJackDecals.push(labelDecal)
        }

        const anchor = new THREE.Object3D()
        anchor.position.set(spec.x, -0.0628, 0.0255)
        asset.root.add(anchor)
        this.dmmJackAnchors.set(spec.id, anchor)
      }

      // Bench holsters resting right next to DMM body
      const holsterMat = new THREE.MeshStandardMaterial({
        color: '#27313d',
        roughness: 0.72,
        metalness: 0.15,
      })
      const holsterBase = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.010, 0.088), holsterMat)
      holsterBase.position.set(0.074, 0.005, 0.015)
      holsterBase.receiveShadow = true
      holsterBase.userData.meterId = 'dmm'
      holsterBase.userData.meterPart = 'holster'
      this.dmmContainer.add(holsterBase)
      this.dmmJackDecals.push(holsterBase)
    } catch {
      // Gracefully skip if aborted or asset unavailable in unit tests
    }
  }

  private async loadClampAsset(): Promise<void> {
    try {
      const asset = await loadGlbAssetWithAnchors(BENCH_METER_GLB_URLS.clamp, {
        signal: this.abortCtrl.signal,
      })
      if (this.disposed) {
        asset.dispose()
        return
      }
      this.clampAsset = asset
      asset.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true
          obj.receiveShadow = true
          obj.userData.meterId = 'clamp'
          obj.userData.meterPart = 'body'
        }
      })

      const bodyPivot = new THREE.Group()
      bodyPivot.name = 'ClampRestPivot'
      // Rest slightly inclined on bench top so LCD screen is readable from camera
      bodyPivot.rotation.x = -Math.PI / 2 + 0.22
      bodyPivot.position.set(0, 0.030, 0)
      bodyPivot.add(asset.root)
      this.clampContainer.add(bodyPivot)

      const jawPivot = asset.anchors.pivots.get('PIVOT__JAW')
      if (jawPivot) {
        this.clampJawPivot = jawPivot
        this.clampJawRestRotZ = jawPivot.rotation.z
        tagInteractiveSubtree(jawPivot, 'clamp', 'jaw')
      }

      const screen = createLiveScreenSurface(384, 384, 0.026, 0.033, this.maxAnisotropy)
      if (screen) {
        screen.mesh.position.set(0.0034, -0.0017, 0.0112)
        screen.mesh.userData.meterId = 'clamp'
        screen.mesh.userData.meterPart = 'screen'
        asset.root.add(screen.mesh)
        this.clampScreen = screen
        scheduleCanvasTextureFontRedraw(screen.texture, () => {
          screen.lastSignature = ''
        })
      }
    } catch {
      // Ignore abort
    }
  }

  private async loadTachoAsset(): Promise<void> {
    try {
      const asset = await loadGlbAssetWithAnchors(BENCH_METER_GLB_URLS.tacho, {
        signal: this.abortCtrl.signal,
      })
      if (this.disposed) {
        asset.dispose()
        return
      }
      this.tachoAsset = asset
      asset.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true
          obj.receiveShadow = true
          obj.userData.meterId = 'tacho'
          obj.userData.meterPart = 'body'
        }
      })

      // Tachometer height = 54.8 mm -> lift bottom to y=0 on bench surface
      asset.root.position.set(0, 0.0278, 0)
      this.tachoContainer.add(asset.root)

      const screen = createLiveScreenSurface(512, 224, 0.082, 0.029, this.maxAnisotropy)
      if (screen) {
        screen.mesh.position.set(0.0002, 0.0075, 0.0498)
        screen.mesh.userData.meterId = 'tacho'
        screen.mesh.userData.meterPart = 'screen'
        asset.root.add(screen.mesh)
        this.tachoScreen = screen
        scheduleCanvasTextureFontRedraw(screen.texture, () => {
          screen.lastSignature = ''
        })
      }
    } catch {
      // Ignore abort
    }
  }

  private applyContainerTransforms(): void {
    // 1. DMM position & visibility
    const dmm = this.state.dmm
    this.dmmContainer.visible = dmm.deployed
    this.dmmContainer.position.set(dmm.position[0], dmm.position[1], dmm.position[2])
    this.dmmContainer.rotation.set(0, dmm.position[0] >= 0 ? -0.22 : 0.24, 0)
    if (this.dmmDialPivot) {
      this.dmmDialPivot.rotation.z =
        this.dmmDialAngleOverride !== null
          ? this.dmmDialAngleOverride
          : (DMM_DIAL_ANGLE_BY_MODE[dmm.mode] ?? 0)
    }

    // 2. Clamp meter position (live drag following cursor, clamped to wire, or resting on bench)
    const clamp = this.state.clamp
    this.clampContainer.visible = clamp.deployed
    if (clamp.deployed && this.clampDragWorldPos) {
      this.clampContainer.position.set(
        this.clampDragWorldPos.x,
        this.clampDragWorldPos.y - 0.068,
        this.clampDragWorldPos.z + 0.028,
      )
      this.clampContainer.rotation.set(0.26, -0.15, 0)
    } else if (clamp.deployed && clamp.clampedPoint) {
      // Position clamp so TERM__JAW (approx +0.074m along body Y) encircles the wire cleanly
      this.clampContainer.position.set(
        clamp.clampedPoint[0],
        clamp.clampedPoint[1] - 0.068,
        clamp.clampedPoint[2] + 0.028,
      )
      this.clampContainer.rotation.set(0.28, -0.18, 0)
    } else {
      this.clampContainer.position.set(clamp.position[0], clamp.position[1], clamp.position[2])
      this.clampContainer.rotation.set(0, -0.22, 0)
    }
    if (this.clampJawPivot) {
      const open01 = this.clampDragJawOpen ?? clamp.jawOpen01 ?? 0
      this.clampJawPivot.rotation.z = this.clampJawRestRotZ - open01 * 0.28
    }

    // 3. Tachometer position & laser beam (keep crimson front LED panel readable toward student)
    const tacho = this.state.tacho
    this.tachoContainer.visible = tacho.deployed
    this.tachoContainer.position.set(tacho.position[0], tacho.position[1], tacho.position[2])
    this.tachoContainer.rotation.set(0, -0.18, 0)

    this.root.updateMatrixWorld(true)
    this.updateDmmPlugsProbesAndLeads()
    this.updateTachoLaser()
  }

  private updateDmmPlugsProbesAndLeads(): void {
    const dmm = this.state.dmm
    const visible = dmm.deployed
    this.dmmRedProbe.root.visible = visible
    this.dmmBlackProbe.root.visible = visible
    this.dmmRedPlug.group.visible = visible
    this.dmmBlackPlug.group.visible = visible
    if (!visible) {
      if (this.dmmRedLeadMesh) this.dmmRedLeadMesh.visible = false
      if (this.dmmBlackLeadMesh) this.dmmBlackLeadMesh.visible = false
      return
    }

    const dmmPos = new THREE.Vector3(dmm.position[0], dmm.position[1], dmm.position[2])
    const quat = new THREE.Quaternion()

    const placePlug = (
      plug: { readonly group: THREE.Group; readonly cordExit: THREE.Object3D },
      jackId: 'A10' | 'COM' | 'V_OHM' | 'UNPLUGGED',
      unpluggedOffset: THREE.Vector3,
    ): THREE.Vector3 => {
      const anchor = jackId !== 'UNPLUGGED' ? this.dmmJackAnchors.get(jackId) : undefined
      if (anchor) {
        anchor.getWorldPosition(plug.group.position)
        anchor.getWorldQuaternion(quat)
        plug.group.quaternion.copy(quat)
      } else {
        plug.group.position.copy(dmmPos).add(unpluggedOffset)
        plug.group.rotation.set(Math.PI / 2, 0.25, 0)
      }
      plug.group.updateMatrixWorld(true)
      const out = new THREE.Vector3()
      plug.cordExit.getWorldPosition(out)
      return out
    }

    const redOrigin = placePlug(this.dmmRedPlug, dmm.redJack, new THREE.Vector3(0.062, 0.008, 0.055))
    const blackOrigin = placePlug(this.dmmBlackPlug, dmm.blackJack, new THREE.Vector3(0.088, 0.008, 0.055))

    const placeProbe = (
      probe: { readonly root: THREE.Group; readonly tailAnchor: THREE.Object3D },
      dragPos: THREE.Vector3 | null,
      termPos: Vec3 | null,
      holsterOffset: THREE.Vector3,
      tiltYaw: number,
    ): THREE.Vector3 => {
      if (dragPos) {
        probe.root.position.copy(dragPos)
        probe.root.rotation.set(-0.28, tiltYaw, 0)
      } else if (termPos) {
        probe.root.position.set(termPos[0], termPos[1], termPos[2] + 0.004)
        probe.root.rotation.set(-0.26, tiltYaw, 0)
      } else {
        probe.root.position.copy(dmmPos).add(holsterOffset)
        probe.root.rotation.set(-Math.PI / 2 + 0.06, 0.24, 0)
      }
      probe.root.updateMatrixWorld(true)
      const tail = new THREE.Vector3()
      probe.tailAnchor.getWorldPosition(tail)
      return tail
    }

    const redTail = placeProbe(
      this.dmmRedProbe,
      this.dmmRedDragWorldPos,
      dmm.redTerminalPos,
      new THREE.Vector3(0.064, 0.016, -0.025),
      0.32,
    )
    const blackTail = placeProbe(
      this.dmmBlackProbe,
      this.dmmBlackDragWorldPos,
      dmm.blackTerminalPos,
      new THREE.Vector3(0.086, 0.016, -0.025),
      -0.32,
    )

    this.rebuildLeadTube('red', redOrigin, redTail)
    this.rebuildLeadTube('black', blackOrigin, blackTail)
  }

  private rebuildLeadTube(color: 'red' | 'black', a: THREE.Vector3, b: THREE.Vector3): void {
    const sig = `${a.x.toFixed(3)},${a.y.toFixed(3)},${a.z.toFixed(3)}|${b.x.toFixed(3)},${b.y.toFixed(3)},${b.z.toFixed(3)}`
    if (color === 'red' && sig === this.dmmRedLeadSig && this.dmmRedLeadMesh) {
      this.dmmRedLeadMesh.visible = true
      return
    }
    if (color === 'black' && sig === this.dmmBlackLeadSig && this.dmmBlackLeadMesh) {
      this.dmmBlackLeadMesh.visible = true
      return
    }

    const oldMesh = color === 'red' ? this.dmmRedLeadMesh : this.dmmBlackLeadMesh
    if (oldMesh) {
      this.root.remove(oldMesh)
      oldMesh.geometry.dispose()
      if (oldMesh.material instanceof THREE.Material) oldMesh.material.dispose()
    }

    const dist = a.distanceTo(b)
    const sag = Math.min(0.18, 0.045 + dist * 0.22)
    const m1 = a.clone().lerp(b, 0.33)
    const m2 = a.clone().lerp(b, 0.67)
    m1.y = Math.max(BENCH_SURFACE_Y + 0.008, m1.y - sag)
    m2.y = Math.max(BENCH_SURFACE_Y + 0.008, m2.y - sag * 0.72)
    m1.z += 0.032
    m2.z += 0.036

    const curve = new THREE.CatmullRomCurve3([a, m1, m2, b])
    const geo = new THREE.TubeGeometry(curve, 24, 0.0021, 6, false)
    const mat = new THREE.MeshStandardMaterial({
      color: color === 'red' ? '#dc2626' : '#1f2937',
      roughness: 0.45,
      metalness: 0.06,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.raycast = () => {}
    this.root.add(mesh)

    if (color === 'red') {
      this.dmmRedLeadMesh = mesh
      this.dmmRedLeadSig = sig
    } else {
      this.dmmBlackLeadMesh = mesh
      this.dmmBlackLeadSig = sig
    }
  }

  private updateTachoLaser(): void {
    const tacho = this.state.tacho
    if (!this.tachoLaserBeam || !this.tachoLaserDot) return
    if (!tacho.deployed || !tacho.targetShaftPos) {
      this.tachoLaserBeam.visible = false
      this.tachoLaserDot.visible = false
      return
    }

    const origin = new THREE.Vector3()
    const laserAnchor = this.tachoAsset?.anchors.terminals.get('TERM__LASER')
    if (laserAnchor) {
      laserAnchor.getWorldPosition(origin)
    } else {
      origin.set(tacho.position[0], tacho.position[1] + 0.045, tacho.position[2])
    }
    const target = new THREE.Vector3(
      tacho.targetShaftPos[0],
      tacho.targetShaftPos[1],
      tacho.targetShaftPos[2],
    )
    const delta = target.clone().sub(origin)
    const len = delta.length()
    if (len < 0.01) {
      this.tachoLaserBeam.visible = false
      this.tachoLaserDot.visible = false
      return
    }

    this.tachoLaserBeam.visible = true
    this.tachoLaserBeam.position.copy(origin).addScaledVector(delta, 0.5)
    this.tachoLaserBeam.scale.set(1, len, 1)
    this.tachoLaserBeam.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      delta.normalize(),
    )

    this.tachoLaserDot.visible = true
    this.tachoLaserDot.position.copy(target)
  }

  private paintDmmScreen(nowMs: number): void {
    const s = this.dmmScreen
    if (!s) return
    const dmm = this.state.dmm
    const sig = `${dmm.mode}|${dmm.readingText}|${dmm.unitText}|${dmm.fuseBlown ? 1 : 0}|${dmm.jackError ?? ''}|${dmm.continuityBeep ? 1 : 0}|${dmm.displayHold ? 1 : 0}|${dmm.relActive ? 1 : 0}|${dmm.relRefText ?? ''}|${dmm.redJack}|${dmm.blackJack}`
    if (sig === s.lastSignature) return
    if (nowMs - s.lastPaintMs < LCD_REDRAW_MIN_MS && s.lastSignature !== '') return
    s.lastSignature = sig
    s.lastPaintMs = nowMs

    const { ctx, canvas } = s
    const w = canvas.width
    const h = canvas.height

    if (dmm.mode === 'OFF') {
      ctx.fillStyle = '#4f5a4d'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#252f25'
      ctx.lineWidth = 6
      ctx.strokeRect(4, 4, w - 8, h - 8)
      // Faint unpowered 8888.8 LCD glass ghost
      ctx.fillStyle = 'rgba(20, 30, 20, 0.08)'
      ctx.font = `700 94px ${DSEG7_FONT}`
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      ctx.fillText('8888.8', w - 120, h * 0.50)
      ctx.fillStyle = 'rgba(20, 28, 20, 0.42)'
      ctx.font = `700 32px ${SILKSCREEN_MONO_FONT}`
      ctx.textAlign = 'center'
      ctx.fillText('POWER OFF', w / 2, h * 0.80)
      s.texture.needsUpdate = true
      return
    }

    if (dmm.fuseBlown) {
      ctx.fillStyle = '#6f181c'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#fca5a5'
      ctx.lineWidth = 8
      ctx.strokeRect(6, 6, w - 12, h - 12)
      ctx.fillStyle = '#fecaca'
      ctx.font = `700 26px ${SILKSCREEN_MONO_FONT}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.fillText('ALARM · 200mA FUSE', 22, 18)
      ctx.fillStyle = '#ffffff'
      ctx.font = `700 74px ${DSEG7_FONT}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('FUSE ERR', w / 2, h * 0.54)
      ctx.fillStyle = '#fde68a'
      ctx.font = `700 22px ${SILKSCREEN_MONO_FONT}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'bottom'
      ctx.fillText('严禁带电测电阻 · 请断电换熔丝', w / 2, h - 18)
      s.texture.needsUpdate = true
      return
    }

    // Authentic backlit industrial sage-green reflective LCD
    ctx.fillStyle = '#a8bda0'
    ctx.fillRect(0, 0, w, h)
    // Recessed inner glass shadow bevel
    ctx.strokeStyle = '#2d3c2d'
    ctx.lineWidth = 8
    ctx.strokeRect(4, 4, w - 8, h - 8)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = 2
    ctx.strokeRect(12, 12, w - 24, h - 24)

    // Top LCD annunciator strip
    const modeTitle =
      dmm.mode === 'VAC'
        ? 'AC TRUE RMS'
        : dmm.mode === 'VDC'
          ? 'DC VOLT'
          : dmm.mode === 'OHM'
            ? 'OHM Ω'
            : 'CONT )))'
    drawRoundedRectPath(ctx, 20, 18, 178, 34, 6)
    ctx.fillStyle = '#182419'
    ctx.fill()
    ctx.fillStyle = '#d8ead0'
    ctx.font = `700 21px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(modeTitle, 109, 36)

    let badgeX = 208
    if (dmm.displayHold && !dmm.jackError) {
      drawRoundedRectPath(ctx, badgeX, 18, 76, 34, 6)
      ctx.fillStyle = '#182419'
      ctx.fill()
      ctx.fillStyle = '#d8ead0'
      ctx.font = `700 20px ${SILKSCREEN_MONO_FONT}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('HOLD', badgeX + 38, 36)
      badgeX += 84
    }
    if (dmm.relActive && !dmm.jackError) {
      drawRoundedRectPath(ctx, badgeX, 18, 78, 34, 6)
      ctx.strokeStyle = '#182419'
      ctx.lineWidth = 3
      ctx.stroke()
      ctx.fillStyle = '#182419'
      ctx.font = `700 20px ${SILKSCREEN_MONO_FONT}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('REL Δ', badgeX + 39, 36)
    }

    ctx.textAlign = 'right'
    if (dmm.jackError) {
      ctx.fillStyle = '#991b1b'
      ctx.font = `700 24px ${SILKSCREEN_MONO_FONT}`
      ctx.fillText('CHK JACK', w - 22, 36)
    } else if (dmm.continuityBeep) {
      ctx.fillStyle = '#0f3d22'
      ctx.font = `700 24px ${SILKSCREEN_MONO_FONT}`
      ctx.fillText('BEEP )))', w - 22, 36)
    } else {
      ctx.fillStyle = '#263628'
      ctx.font = `700 22px ${SILKSCREEN_MONO_FONT}`
      ctx.fillText('AUTO', w - 22, 36)
    }

    // Ghosted 8888.8 7-segment underlay + live main DSEG7 reading
    const displayNum = dmm.jackError ? '----' : dmm.readingText || '0.0'
    ctx.font = `700 94px ${DSEG7_FONT}`
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = 'rgba(17, 26, 18, 0.09)'
    ctx.fillText('8888.8', w - 122, h * 0.48)
    ctx.fillStyle = '#101911'
    ctx.fillText(displayNum, w - 122, h * 0.48)

    // SI Unit
    ctx.font = `700 36px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'left'
    ctx.fillText(dmm.jackError ? '' : dmm.unitText, w - 110, h * 0.55)

    // Live 24-segment LCD analog bargraph (unified with 2D DMM_RANGES; hidden on FUSE ERR / jack mismatch)
    const parsedNum = Number.parseFloat(dmm.readingText)
    const suppressBargraph = dmm.fuseBlown || Boolean(dmm.jackError)
    if (suppressBargraph) {
      ctx.fillStyle = dmm.fuseBlown ? '#8c1d18' : '#243526'
      ctx.font = `700 18px ${SILKSCREEN_MONO_FONT}`
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.fillText(
        dmm.fuseBlown ? 'FUSE BLOWN · CUT POWER' : 'CHECK PROBE JACKS',
        w / 2,
        h - 78,
      )
    } else {
      let barRatio = 0
      let scaleLabels: readonly [string, string, string] = ['0', '250', '500V']
      if (dmm.mode === 'VAC') {
        barRatio = Number.isFinite(parsedNum) ? Math.abs(parsedNum) / 500 : 0
        scaleLabels = ['0', '250', '500V']
      } else if (dmm.mode === 'VDC') {
        barRatio = Number.isFinite(parsedNum) ? Math.abs(parsedNum) / 50 : 0
        scaleLabels = ['0', '25', '50V']
      } else if (dmm.mode === 'CONT') {
        barRatio = dmm.continuityBeep ? 1 : 0
        scaleLabels = ['OL', '50Ω', 'BEEP']
      } else if (dmm.mode === 'OHM') {
        const ohms = Number.isFinite(parsedNum)
          ? dmm.unitText.includes('k')
            ? parsedNum * 1000
            : parsedNum
          : NaN
        barRatio = Number.isFinite(ohms) ? Math.log10(Math.max(0, ohms) + 1) / 5 : 0
        scaleLabels = ['0', '1k', '100kΩ']
      }
      drawCanvasBargraph(ctx, 22, h - 98, w - 44, 24, 24, barRatio, '#152216', 'rgba(21, 34, 22, 0.14)')

      ctx.fillStyle = '#243526'
      ctx.font = `700 16px ${SILKSCREEN_MONO_FONT}`
      ctx.textBaseline = 'top'
      ctx.textAlign = 'left'
      ctx.fillText(scaleLabels[0], 22, h - 70)
      ctx.textAlign = 'center'
      ctx.fillText(scaleLabels[1], w / 2, h - 70)
      ctx.textAlign = 'right'
      ctx.fillText(scaleLabels[2], w - 22, h - 70)
    }

    // Bottom jack status strip with crisp filled/hollow socket circles
    ctx.strokeStyle = 'rgba(24, 36, 25, 0.28)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(20, h - 46)
    ctx.lineTo(w - 20, h - 46)
    ctx.stroke()

    const drawJackIndicator = (x: number, label: string, active: boolean): void => {
      ctx.beginPath()
      ctx.arc(x, h - 25, 7, 0, Math.PI * 2)
      ctx.lineWidth = 2.5
      ctx.strokeStyle = '#182419'
      ctx.stroke()
      if (active) {
        ctx.fillStyle = '#182419'
        ctx.fill()
      }
      ctx.fillStyle = '#182419'
      ctx.font = `700 18px ${SILKSCREEN_MONO_FONT}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, x + 13, h - 24)
    }
    drawJackIndicator(32, '10A', dmm.redJack === 'A10')
    drawJackIndicator(122, 'COM', dmm.blackJack === 'COM')
    drawJackIndicator(216, 'VΩ', dmm.redJack === 'V_OHM')

    ctx.fillStyle = '#293a2b'
    ctx.font = `700 16px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.fillText(
      dmm.relActive && dmm.relRefText ? `REF ${dmm.relRefText}` : 'CAT III 600V',
      w - 22,
      h - 24,
    )

    s.texture.needsUpdate = true
  }

  private paintClampScreen(nowMs: number): void {
    const s = this.clampScreen
    if (!s) return
    const clamp = this.state.clamp
    const amps = clamp.currentA !== null ? Math.abs(clamp.currentA) : 0
    const valStr = clamp.displayText ?? amps.toFixed(2)
    const sig = `${valStr}|${clamp.clampedWireId ?? ''}|${clamp.displayHold ? 1 : 0}|${clamp.relActive ? 1 : 0}`
    if (sig === s.lastSignature) return
    if (nowMs - s.lastPaintMs < LCD_REDRAW_MIN_MS && s.lastSignature !== '') return
    s.lastSignature = sig
    s.lastPaintMs = nowMs

    const { ctx, canvas } = s
    const w = canvas.width
    const h = canvas.height
    ctx.fillStyle = '#9db7a4'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#1e3528'
    ctx.lineWidth = 8
    ctx.strokeRect(4, 4, w - 8, h - 8)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = 2
    ctx.strokeRect(12, 12, w - 24, h - 24)

    // Top annunciators
    drawRoundedRectPath(ctx, 20, 20, 122, 36, 6)
    ctx.fillStyle = '#102418'
    ctx.fill()
    ctx.fillStyle = '#d3e8d9'
    ctx.font = `700 21px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('AC RMS', 81, 39)

    let cxBadge = 150
    if (clamp.displayHold) {
      drawRoundedRectPath(ctx, cxBadge, 20, 64, 36, 6)
      ctx.fillStyle = '#102418'
      ctx.fill()
      ctx.fillStyle = '#d3e8d9'
      ctx.font = `700 18px ${SILKSCREEN_MONO_FONT}`
      ctx.fillText('HOLD', cxBadge + 32, 39)
      cxBadge += 70
    }
    if (clamp.relActive) {
      drawRoundedRectPath(ctx, cxBadge, 20, 44, 36, 6)
      ctx.strokeStyle = '#102418'
      ctx.lineWidth = 3
      ctx.stroke()
      ctx.fillStyle = '#102418'
      ctx.font = `700 20px ${SILKSCREEN_MONO_FONT}`
      ctx.fillText('Δ', cxBadge + 22, 39)
    }

    ctx.fillStyle = clamp.clampedWireId ? '#0b3b20' : '#2a4234'
    ctx.font = `700 22px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'right'
    ctx.fillText(clamp.clampedWireId ? 'CLAMP' : 'IDLE', w - 22, 39)

    // Ghosted 88.88 + live DSEG7 current readout
    ctx.font = `700 90px ${DSEG7_FONT}`
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = 'rgba(16, 36, 24, 0.10)'
    ctx.fillText('88.88', w - 66, h * 0.48)
    ctx.fillStyle = '#0d1f14'
    ctx.fillText(valStr, w - 66, h * 0.48)

    ctx.font = `700 42px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'left'
    ctx.fillText('A', w - 54, h * 0.54)

    // Live 18-segment current bargraph (0..20 A)
    drawCanvasBargraph(ctx, 22, h - 114, w - 44, 28, 18, amps / 20, '#0f2418', 'rgba(15, 36, 24, 0.14)')
    ctx.fillStyle = '#1c3325'
    ctx.font = `700 18px ${SILKSCREEN_MONO_FONT}`
    ctx.textBaseline = 'top'
    ctx.textAlign = 'left'
    ctx.fillText('0', 22, h - 80)
    ctx.textAlign = 'center'
    ctx.fillText('10', w / 2, h - 80)
    ctx.textAlign = 'right'
    ctx.fillText('20A', w - 22, h - 80)

    ctx.strokeStyle = 'rgba(16, 36, 24, 0.25)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(20, h - 50)
    ctx.lineTo(w - 20, h - 50)
    ctx.stroke()

    ctx.fillStyle = '#1c3325'
    ctx.font = `700 18px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('50 Hz · CAT III 600V', w / 2, h - 26)
    s.texture.needsUpdate = true
  }

  private paintTachoScreen(nowMs: number): void {
    const s = this.tachoScreen
    if (!s) return
    const tacho = this.state.tacho
    const rpmVal = tacho.rpm !== null ? Math.round(Math.abs(tacho.rpm)) : 0
    const screenMotorLabel =
      tacho.displayMotorLabel ?? (tacho.targetMotorId ? tacho.targetMotorId.toUpperCase() : null)
    const sig = `${rpmVal}|${screenMotorLabel ?? ''}|${tacho.displayHold ? 1 : 0}`
    if (sig === s.lastSignature) return
    if (nowMs - s.lastPaintMs < LCD_REDRAW_MIN_MS && s.lastSignature !== '') return
    s.lastSignature = sig
    s.lastPaintMs = nowMs

    const { ctx, canvas } = s
    const w = canvas.width
    const h = canvas.height
    ctx.fillStyle = '#12090b'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#5a1f28'
    ctx.lineWidth = 6
    ctx.strokeRect(4, 4, w - 8, h - 8)
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.16)'
    ctx.lineWidth = 2
    ctx.strokeRect(12, 12, w - 24, h - 24)

    // Laser active indicator dot + target badge (freezes sampled motor label while HOLD is active)
    ctx.beginPath()
    ctx.arc(30, 32, 7, 0, Math.PI * 2)
    ctx.fillStyle = screenMotorLabel ? '#ff2d46' : '#475569'
    ctx.fill()
    ctx.fillStyle = screenMotorLabel ? '#fda4af' : '#64748b'
    ctx.font = `700 22px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(
      screenMotorLabel ? `LASER LOCK · ${screenMotorLabel}` : 'OPTICAL STANDBY',
      46,
      33,
    )
    if (tacho.displayHold) {
      drawRoundedRectPath(ctx, w - 196, 17, 74, 32, 6)
      ctx.fillStyle = '#ff304d'
      ctx.fill()
      ctx.fillStyle = '#12090b'
      ctx.font = `700 18px ${SILKSCREEN_MONO_FONT}`
      ctx.textAlign = 'center'
      ctx.fillText('HOLD', w - 159, 34)
    }
    ctx.textAlign = 'right'
    ctx.fillStyle = '#94a3b8'
    ctx.font = `700 18px ${SILKSCREEN_MONO_FONT}`
    ctx.fillText('SYNC 1500', w - 22, 33)

    // Ghosted 8888 + crisp crimson DSEG7 RPM digits
    ctx.font = `700 84px ${DSEG7_FONT}`
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = 'rgba(255, 45, 70, 0.11)'
    ctx.fillText('8888', w - 114, h * 0.54)
    ctx.fillStyle = screenMotorLabel ? '#ff304d' : '#5f1e26'
    ctx.fillText(String(rpmVal).padStart(4, '0'), w - 114, h * 0.54)

    ctx.fillStyle = '#fda4af'
    ctx.font = `700 28px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'left'
    ctx.fillText('rpm', w - 100, h * 0.61)

    // Live 20-segment crimson RPM bargraph (0..3000 rpm)
    drawCanvasBargraph(
      ctx,
      22,
      h - 42,
      w - 44,
      20,
      20,
      rpmVal / 3000,
      '#ff304d',
      'rgba(255, 45, 70, 0.14)',
    )
    s.texture.needsUpdate = true
  }

  syncState(next: BenchMetersVisualState): void {
    this.state = next
    if (!next.dmm.deployed) {
      this.dmmRedDragWorldPos = null
      this.dmmBlackDragWorldPos = null
      this.dmmDialAngleOverride = null
      this.clearSparks()
    }
    if (!next.clamp.deployed) {
      this.clampDragWorldPos = null
      this.clampDragJawOpen = null
    }
    this.applyContainerTransforms()
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    this.paintDmmScreen(nowMs)
    this.paintClampScreen(nowMs)
    this.paintTachoScreen(nowMs)
  }

  setProbeDragWorldPos(color: 'red' | 'black', pos: THREE.Vector3 | null): void {
    if (color === 'red') {
      this.dmmRedDragWorldPos = pos ? pos.clone() : null
    } else {
      this.dmmBlackDragWorldPos = pos ? pos.clone() : null
    }
    this.updateDmmPlugsProbesAndLeads()
  }

  setClampDragWorldPos(pos: THREE.Vector3 | null, jawOpen01?: number | null): void {
    this.clampDragWorldPos = pos ? pos.clone() : null
    this.clampDragJawOpen = jawOpen01 !== undefined ? jawOpen01 : null
    this.applyContainerTransforms()
  }

  setDmmDialAngleOverride(angleRad: number | null): void {
    this.dmmDialAngleOverride = angleRad
    if (this.dmmDialPivot) {
      this.dmmDialPivot.rotation.z =
        angleRad !== null ? angleRad : (DMM_DIAL_ANGLE_BY_MODE[this.state.dmm.mode] ?? 0)
    }
  }

  /** Transient live-resistance spark particle burst at the probed terminal (~450ms). */
  triggerSparkAt(worldPos: Vec3): void {
    this.clearSparks()
    if (this.reducedMotion) return
    const origin = new THREE.Vector3(worldPos[0], worldPos[1], worldPos[2] + 0.008)
    const count = 14
    const geo = new THREE.BoxGeometry(0.0022, 0.0022, 0.011)
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? '#fef08a' : '#f97316',
        transparent: true,
        opacity: 1,
        toneMapped: false,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.copy(origin)
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.35
      const speed = 0.25 + Math.random() * 0.38
      const vel = new THREE.Vector3(
        Math.cos(angle) * speed,
        Math.sin(angle) * speed + 0.14,
        0.16 + Math.random() * 0.26,
      )
      mesh.lookAt(origin.clone().add(vel))
      mesh.raycast = () => {}
      this.sparkGroup.add(mesh)
      this.sparkParticles.push({ mesh, velocity: vel })
    }
    this.sparkLight = new THREE.PointLight('#fb923c', 2.4, 0.45, 2)
    this.sparkLight.position.copy(origin)
    this.sparkGroup.add(this.sparkLight)
    this.sparkRemainingSec = 0.45
  }

  private clearSparks(): void {
    const seenGeos = new Set<THREE.BufferGeometry>()
    for (const p of this.sparkParticles) {
      this.sparkGroup.remove(p.mesh)
      seenGeos.add(p.mesh.geometry)
      if (p.mesh.material instanceof THREE.Material) p.mesh.material.dispose()
    }
    for (const g of seenGeos) g.dispose()
    this.sparkParticles = []
    if (this.sparkLight) {
      this.sparkGroup.remove(this.sparkLight)
      this.sparkLight = null
    }
    this.sparkRemainingSec = 0
  }

  step(dtSec: number): void {
    if (this.sparkRemainingSec > 0) {
      this.sparkRemainingSec = Math.max(0, this.sparkRemainingSec - dtSec)
      const alpha = this.sparkRemainingSec / 0.45
      for (const p of this.sparkParticles) {
        p.velocity.y -= 1.8 * dtSec
        p.mesh.position.addScaledVector(p.velocity, dtSec)
        if (p.mesh.material instanceof THREE.MeshBasicMaterial) {
          p.mesh.material.opacity = alpha
        }
      }
      if (this.sparkLight) {
        this.sparkLight.intensity = 2.4 * alpha
      }
      if (this.sparkRemainingSec <= 0) {
        this.clearSparks()
      }
    }
  }

  getMeterWorldCenter(meterId: BenchMeterId): THREE.Vector3 {
    const target =
      meterId === 'dmm'
        ? this.dmmContainer
        : meterId === 'clamp'
          ? this.clampContainer
          : this.tachoContainer
    const out = new THREE.Vector3()
    target.getWorldPosition(out)
    out.y += meterId === 'dmm' ? 0.08 : 0.03
    return out
  }

  getInteractiveRoots(): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    if (this.dmmContainer.visible) {
      out.push(
        this.dmmContainer,
        this.dmmRedProbe.root,
        this.dmmBlackProbe.root,
        this.dmmRedPlug.group,
        this.dmmBlackPlug.group,
      )
    }
    if (this.clampContainer.visible) out.push(this.clampContainer)
    if (this.tachoContainer.visible) out.push(this.tachoContainer)
    return out
  }

  dispose(): void {
    this.disposed = true
    this.abortCtrl.abort()
    this.clearSparks()
    disposeLiveScreenSurface(this.dmmScreen)
    disposeLiveScreenSurface(this.clampScreen)
    disposeLiveScreenSurface(this.tachoScreen)
    if (this.dmmDialScaleDecal) {
      this.dmmDialScaleDecal.geometry.dispose()
      if (this.dmmDialScaleDecal.material instanceof THREE.MeshBasicMaterial) {
        this.dmmDialScaleDecal.material.map?.dispose()
        this.dmmDialScaleDecal.material.dispose()
      }
    }
    for (const m of this.dmmJackDecals) {
      m.geometry.dispose()
      if (m.material instanceof THREE.MeshBasicMaterial) {
        m.material.map?.dispose()
        m.material.dispose()
      } else if (m.material instanceof THREE.Material) {
        m.material.dispose()
      }
    }
    this.dmmJackDecals = []
    if (this.dmmRedLeadMesh) {
      this.dmmRedLeadMesh.geometry.dispose()
      if (this.dmmRedLeadMesh.material instanceof THREE.Material) this.dmmRedLeadMesh.material.dispose()
    }
    if (this.dmmBlackLeadMesh) {
      this.dmmBlackLeadMesh.geometry.dispose()
      if (this.dmmBlackLeadMesh.material instanceof THREE.Material) this.dmmBlackLeadMesh.material.dispose()
    }
    const disposeGroup = (g: THREE.Object3D): void => {
      g.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          if (o.material instanceof THREE.Material) o.material.dispose()
        }
      })
    }
    disposeGroup(this.dmmRedProbe.root)
    disposeGroup(this.dmmBlackProbe.root)
    disposeGroup(this.dmmRedPlug.group)
    disposeGroup(this.dmmBlackPlug.group)
    if (this.tachoLaserBeam) {
      this.tachoLaserBeam.geometry.dispose()
      if (this.tachoLaserBeam.material instanceof THREE.Material) this.tachoLaserBeam.material.dispose()
    }
    if (this.tachoLaserDot) {
      this.tachoLaserDot.geometry.dispose()
      if (this.tachoLaserDot.material instanceof THREE.Material) this.tachoLaserDot.material.dispose()
    }
    this.dmmAsset?.dispose()
    this.clampAsset?.dispose()
    this.tachoAsset?.dispose()
  }
}
