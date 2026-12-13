import { clamp } from '@plc-sim/core'

/**
 * Dual-mode training room camera controller (F-201 / AC-3):
 * - `fps`: First-person standing roaming (`2.2 m/s`, WASD/Arrows, right-drag look, room & bench AABB collision)
 * - `focus`: Smooth `250ms` (`0ms` with `prefers-reduced-motion`) transition to frontal/orbital workstation view,
 *   saving exact pre-focus FPS pose so `Escape` restores position & orientation within <= 0.01m.
 */

export const FPS_MOVE_SPEED_MPS = 2.2
export const FPS_EYE_HEIGHT_M = 1.62
export const FOCUS_TRANSITION_MS = 250
export const FOCUS_TRANSITION_REDUCED_MOTION_MS = 0
export const TERMINAL_PICK_RADIUS_PX = 8
export const MIN_ORBIT_DISTANCE_M = 0.16
export const MAX_ORBIT_DISTANCE_M = 4.2
export const ORBIT_INERTIA_TAU_MS = 120
export const ORBIT_INERTIA_MIN_DISTANCE_M = 0.6
export const ORBIT_INERTIA_STOP_VEL_RAD_PER_S = 0.08
export const ORBIT_INERTIA_MAX_DURATION_MS = 480
export const ORBIT_INERTIA_EDGE_DAMP_ZONE_RAD = 0.12
export const ORBIT_INERTIA_MAX_VELOCITY_RAD_PER_S = 8.0
export const WHEEL_ZOOM_COEFF = 0.0012
export const WHEEL_LINE_HEIGHT_PX = 16
export const DEFAULT_ONE_STEP_TARGET_SPACING_PX = 26

const MAX_PITCH_RAD = (80 * Math.PI) / 180

export type CameraMode = 'fps' | 'focus'
export type Vec3Tuple = readonly [number, number, number]
export type OrbitWorkstationKind = 'cabinet' | 'motor-bench' | 'island' | 'overview'

export interface OrbitAngleBounds {
  readonly minAzimuth: number
  readonly maxAzimuth: number
  readonly minElevation: number
  readonly maxElevation: number
  readonly minDistance: number
  readonly maxDistance: number
  readonly lookAtMin: Vec3Tuple
  readonly lookAtMax: Vec3Tuple
  /** Optional physical eye-height floor (e.g. above 0.86m tabletop) enforced across orbit, pan & dolly. */
  readonly minCameraY?: number
}

const DEFAULT_LOOKAT_MIN: Vec3Tuple = [-1.45, 0.45, -2.25]
const DEFAULT_LOOKAT_MAX: Vec3Tuple = [4.1, 2.25, 0.55]
/** ESD motor bench top sits at Y = 0.851m; clamp POI & eye height strictly above tabletop. */
const MOTOR_BENCH_LOOKAT_MIN: Vec3Tuple = [-1.45, 0.86, -2.25]
/** Automation process island deck top sits strictly at Y = 0.860m; clamp POI & eye height strictly above deck. */
const ISLAND_LOOKAT_MIN: Vec3Tuple = [-1.45, 0.88, -2.25]

/**
 * Unified physical workstation orbit bounds (P7d / AC-7):
 * - Cabinet: azimuth clamped to [-1.15, 1.15] rad (~±66°) to never clip behind steel backplane wall;
 *   elevation [-0.35, 1.1] rad allows looking slightly upward at lower terminal rows.
 * - Island & motor bench: full 360° azimuth orbit; elevation floor +0.06 rad (~+3.5°) prevents
 *   diving underneath table surfaces.
 * - Overview: bounded front hemisphere above tabletops.
 */
export const CABINET_ORBIT_BOUNDS: OrbitAngleBounds = {
  minAzimuth: -1.15,
  maxAzimuth: 1.15,
  minElevation: -0.35,
  maxElevation: 1.1,
  minDistance: MIN_ORBIT_DISTANCE_M,
  maxDistance: 3.8,
  lookAtMin: DEFAULT_LOOKAT_MIN,
  lookAtMax: DEFAULT_LOOKAT_MAX,
}

export const MOTOR_BENCH_ORBIT_BOUNDS: OrbitAngleBounds = {
  minAzimuth: -Infinity,
  maxAzimuth: Infinity,
  minElevation: 0.06,
  maxElevation: 1.35,
  minDistance: MIN_ORBIT_DISTANCE_M,
  maxDistance: 3.8,
  lookAtMin: MOTOR_BENCH_LOOKAT_MIN,
  lookAtMax: DEFAULT_LOOKAT_MAX,
  minCameraY: 0.90,
}

export const ISLAND_ORBIT_BOUNDS: OrbitAngleBounds = {
  minAzimuth: -Infinity,
  maxAzimuth: Infinity,
  minElevation: 0.06,
  maxElevation: 1.35,
  minDistance: MIN_ORBIT_DISTANCE_M,
  maxDistance: MAX_ORBIT_DISTANCE_M,
  lookAtMin: ISLAND_LOOKAT_MIN,
  lookAtMax: DEFAULT_LOOKAT_MAX,
  minCameraY: 0.92,
}

export const OVERVIEW_ORBIT_BOUNDS: OrbitAngleBounds = {
  minAzimuth: -1.35,
  maxAzimuth: 1.35,
  minElevation: 0.06,
  maxElevation: 1.3,
  minDistance: 0.4,
  maxDistance: 4.8,
  lookAtMin: DEFAULT_LOOKAT_MIN,
  lookAtMax: DEFAULT_LOOKAT_MAX,
}

export function getOrbitBoundsForKind(kind: OrbitWorkstationKind): OrbitAngleBounds {
  switch (kind) {
    case 'island':
      return ISLAND_ORBIT_BOUNDS
    case 'motor-bench':
      return MOTOR_BENCH_ORBIT_BOUNDS
    case 'overview':
      return OVERVIEW_ORBIT_BOUNDS
    case 'cabinet':
    default:
      return CABINET_ORBIT_BOUNDS
  }
}

export function resolveOrbitWorkstationKind(target: WorkstationFocusTarget): OrbitWorkstationKind {
  if (target.orbitKind) return target.orbitKind
  const id = target.id.toLowerCase()
  if (id.includes('automation') || id.includes('island')) return 'island'
  if (id.includes('motor') || id.includes('bench')) return 'motor-bench'
  if (id.includes('overview')) return 'overview'
  return 'cabinet'
}

function clampAzimuthWithBounds(azimuth: number, bounds: OrbitAngleBounds): number {
  if (Number.isFinite(bounds.minAzimuth) && Number.isFinite(bounds.maxAzimuth)) {
    return clamp(azimuth, bounds.minAzimuth, bounds.maxAzimuth)
  }
  return azimuth
}

/**
 * 1:1 perspective pixel-locked pan scale (meters per CSS pixel at `focusLookAt` depth).
 * Guarantees cursor-locked panning across 1280x720, 1440x900, and resized dock viewports.
 */
export function computePerspectivePanScale(
  orbitDistanceM: number,
  fovDeg: number,
  viewportHeightPx: number,
): number {
  const fovRad = (fovDeg * Math.PI) / 180
  return (2 * Math.max(0.01, orbitDistanceM) * Math.tan(fovRad / 2)) / Math.max(1, viewportHeightPx)
}

/**
 * Distance-adaptive orbit rotation sensitivity (rad/px):
 * `k = 0.0045 * clamp(orbitDistance / 1.2, 0.6, 1.2)`
 */
export function computeOrbitSensitivityRadPerPx(orbitDistanceM: number): number {
  return 0.0045 * clamp(orbitDistanceM / 1.2, 0.6, 1.2)
}

/**
 * Normalizes WheelEvent deltaY across pixel (`0`), line (`1`, * 16px), and page (`2`, * viewportH) modes.
 */
export function normalizeWheelDeltaYToPx(
  deltaY: number,
  deltaMode: number,
  viewportHeightPx: number,
): number {
  if (!Number.isFinite(deltaY)) return 0
  if (deltaMode === 1) return deltaY * WHEEL_LINE_HEIGHT_PX
  if (deltaMode === 2) return deltaY * Math.max(1, viewportHeightPx)
  return deltaY
}

/**
 * Exponential wheel zoom mapping: `orbitDistance *= exp(Δy * 0.0012)`.
 * Ensures consistent ~12% step per 100px mouse notch at any distance and exact additive parity for trackpads.
 */
export function computeExponentialZoomDistance(
  currentDistanceM: number,
  normalizedDeltaYPx: number,
  minDistanceM: number = MIN_ORBIT_DISTANCE_M,
  maxDistanceM: number = MAX_ORBIT_DISTANCE_M,
): number {
  const clampedPx = clamp(normalizedDeltaYPx, -1200, 1200)
  return clamp(currentDistanceM * Math.exp(clampedPx * WHEEL_ZOOM_COEFF), minDistanceM, maxDistanceM)
}

export function computeExponentialZoomDeltaDistance(
  currentDistanceM: number,
  normalizedDeltaYPx: number,
  minDistanceM: number = MIN_ORBIT_DISTANCE_M,
  maxDistanceM: number = MAX_ORBIT_DISTANCE_M,
): number {
  return (
    computeExponentialZoomDistance(currentDistanceM, normalizedDeltaYPx, minDistanceM, maxDistanceM) -
    currentDistanceM
  )
}

/**
 * Computes exact focus orbit distance so a device's minimum adjacent terminal spacing
 * projects to at least `targetSpacingPx` (default 26px, safely above the 22px P7d gate).
 */
export function computeMinSpacingFocusDistanceM(params: {
  readonly minWorldSpacingM: number
  readonly fovDeg: number
  readonly viewportHeightPx: number
  readonly targetSpacingPx?: number
  readonly termDepthOffsetM?: number
  readonly minDistanceM?: number
  readonly maxCloseUpDistanceM?: number
}): number {
  const minDist = params.minDistanceM ?? MIN_ORBIT_DISTANCE_M
  const maxCloseUp = params.maxCloseUpDistanceM ?? 0.56
  const targetPx = Math.max(1, params.targetSpacingPx ?? DEFAULT_ONE_STEP_TARGET_SPACING_PX)
  const depthOffset = Math.max(0, params.termDepthOffsetM ?? 0)
  if (!Number.isFinite(params.minWorldSpacingM) || params.minWorldSpacingM <= 0) {
    return clamp(0.42 + depthOffset, minDist, maxCloseUp)
  }
  const fovRad = (params.fovDeg * Math.PI) / 180
  const tanHalfFov = Math.max(1e-4, Math.tan(fovRad / 2))
  const requiredTermDist =
    (params.minWorldSpacingM * Math.max(1, params.viewportHeightPx)) / (2 * targetPx * tanHalfFov)
  return clamp(requiredTermDist + depthOffset, minDist, maxCloseUp)
}

export interface AabbColliderXZ {
  readonly id: string
  readonly minX: number
  readonly maxX: number
  readonly minZ: number
  readonly maxZ: number
}

export interface RoomBoundsXZ {
  readonly minX: number
  readonly maxX: number
  readonly minZ: number
  readonly maxZ: number
  readonly playerRadius: number
}

export interface FpsPose {
  readonly position: [number, number, number]
  readonly yaw: number
  readonly pitch: number
}

export interface WorkstationFocusTarget {
  readonly id: string
  readonly label: string
  readonly cameraPosition: Vec3Tuple
  readonly lookAt: Vec3Tuple
  readonly orbitKind?: OrbitWorkstationKind
}

export interface CameraFrameState {
  readonly mode: CameraMode
  readonly focusedTargetId: string | null
  readonly position: [number, number, number]
  readonly lookAt: [number, number, number]
  readonly yaw: number
  readonly pitch: number
  readonly transitioning: boolean
  readonly transitionProgress: number
}

export interface MoveInput {
  readonly forward: number // -1..+1 (W=+1, S=-1)
  readonly right: number // -1..+1 (D=+1, A=-1)
}

export interface DualCameraOptions {
  readonly initialPose?: FpsPose
  readonly roomBounds?: RoomBoundsXZ
  readonly colliders?: readonly AabbColliderXZ[]
}

export const DEFAULT_ROOM_BOUNDS: RoomBoundsXZ = {
  minX: -4.2,
  maxX: 5.4,
  minZ: -3.2,
  maxZ: 3.8,
  playerRadius: 0.35,
}

export const CABINET_BENCH_COLLIDER: AabbColliderXZ = {
  id: 'cabinet-bench',
  minX: -1.0,
  maxX: 1.0,
  minZ: -2.8,
  maxZ: -1.65,
}

export const AUTOMATION_ISLAND_COLLIDER: AabbColliderXZ = {
  id: 'automation-island',
  minX: 1.32,
  maxX: 3.38,
  minZ: -2.2,
  maxZ: -0.92,
}

export const DEFAULT_WORKSTATION_COLLIDERS: readonly AabbColliderXZ[] = [
  // Left bay: main electrical / PLC control cabinet bench along north wall
  CABINET_BENCH_COLLIDER,
  // Right bay (Scheme A): dedicated industrial automation process island
  AUTOMATION_ISLAND_COLLIDER,
]

export const DEFAULT_CABINET_FOCUS_TARGET: WorkstationFocusTarget = {
  id: 'cabinet-main',
  label: '主配电控制柜工位',
  cameraPosition: [0, 1.38, -0.46],
  lookAt: [0, 1.32, -2.05],
  orbitKind: 'cabinet',
}

/**
 * Tighter cabinet framing tailored for VFD scenes (A-09 / A-10) where QF1, VFD1, HL1, and SB0
 * are mounted across the upper DIN35 rail (`y = 1.58, z = -2.04`); minimizes empty lower
 * backplate while keeping the one-click `MOTOR_BENCH_FOCUS_TARGET` motor close-up intact.
 */
export const VFD_CABINET_FOCUS_TARGET: WorkstationFocusTarget = {
  id: 'cabinet-vfd',
  label: '变频控制柜主视',
  cameraPosition: [-0.01, 1.55, -1.12],
  lookAt: [-0.01, 1.53, -2.04],
  orbitKind: 'cabinet',
}

export const MOTOR_BENCH_FOCUS_TARGET: WorkstationFocusTarget = {
  id: 'motor-bench',
  label: '电机接线盒俯视特写',
  // ~49.5° steep overhead close-up eliminating front terminal-box rim occlusion over V1/W1/U2/V2 (P10b)
  cameraPosition: [0.04, 1.40, -1.46],
  lookAt: [0, 1.02, -1.78],
  orbitKind: 'motor-bench',
}

export const AUTOMATION_ISLAND_FOCUS_TARGET: WorkstationFocusTarget = {
  id: 'automation-island',
  label: '工业工艺岛台全景',
  cameraPosition: [2.35, 1.88, 0.14],
  lookAt: [2.35, 1.05, -1.55],
  orbitKind: 'island',
}

export const AUTOMATION_TOP_FOCUS_TARGET: WorkstationFocusTarget = {
  id: 'automation-top',
  label: '工艺岛台俯视监控',
  cameraPosition: [2.35, 2.58, -0.78],
  lookAt: [2.35, 0.94, -1.55],
  orbitKind: 'island',
}

export const DUAL_BAY_OVERVIEW_TARGET: WorkstationFocusTarget = {
  id: 'dual-bay-overview',
  label: '双工位实训岛总览',
  cameraPosition: [1.18, 2.08, 1.48],
  lookAt: [1.16, 1.16, -1.76],
  orbitKind: 'overview',
}

function easeOutCubic(t: number): number {
  const clamped = clamp(t, 0, 1)
  return 1 - (1 - clamped) ** 3
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function directionToYawPitch(from: Vec3Tuple, to: Vec3Tuple): { yaw: number; pitch: number } {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const dz = to[2] - from[2]
  const horiz = Math.hypot(dx, dz) || 1e-6
  // Convention: yaw = 0 faces -Z; positive yaw turns left (+CCW around +Y)
  const yaw = Math.atan2(-dx, -dz)
  const pitch = clamp(Math.atan2(dy, horiz), -MAX_PITCH_RAD, MAX_PITCH_RAD)
  return { yaw, pitch }
}

function poseToLookAt(pos: Vec3Tuple, yaw: number, pitch: number, distance = 1): [number, number, number] {
  const cosPitch = Math.cos(pitch)
  const dirX = -Math.sin(yaw) * cosPitch
  const dirY = Math.sin(pitch)
  const dirZ = -Math.cos(yaw) * cosPitch
  return [pos[0] + dirX * distance, pos[1] + dirY * distance, pos[2] + dirZ * distance]
}

function shortestAngleLerp(from: number, to: number, t: number): number {
  let diff = ((to - from + Math.PI) % (2 * Math.PI)) - Math.PI
  if (diff < -Math.PI) diff += 2 * Math.PI
  return from + diff * t
}

function isBlockedXZ(
  x: number,
  z: number,
  bounds: RoomBoundsXZ,
  colliders: readonly AabbColliderXZ[],
): boolean {
  const r = bounds.playerRadius
  if (x < bounds.minX + r || x > bounds.maxX - r || z < bounds.minZ + r || z > bounds.maxZ - r) {
    return true
  }
  for (const box of colliders) {
    if (x > box.minX - r && x < box.maxX + r && z > box.minZ - r && z < box.maxZ + r) {
      return true
    }
  }
  return false
}

interface TransitionState {
  readonly fromPos: [number, number, number]
  readonly toPos: [number, number, number]
  readonly fromLookAt: [number, number, number]
  readonly toLookAt: [number, number, number]
  readonly fromYaw: number
  readonly toYaw: number
  readonly fromPitch: number
  readonly toPitch: number
  readonly durationMs: number
  elapsedMs: number
}

interface OrbitInertiaState {
  velAzimuthRadPerS: number
  velElevationRadPerS: number
  elapsedMs: number
}

function edgeSoftScale(angle: number, vel: number, minBound: number, maxBound: number): number {
  if (vel > 0 && Number.isFinite(maxBound)) {
    const dist = maxBound - angle
    if (dist <= 0) return 0
    if (dist < ORBIT_INERTIA_EDGE_DAMP_ZONE_RAD) {
      return clamp(dist / ORBIT_INERTIA_EDGE_DAMP_ZONE_RAD, 0, 1)
    }
  } else if (vel < 0 && Number.isFinite(minBound)) {
    const dist = angle - minBound
    if (dist <= 0) return 0
    if (dist < ORBIT_INERTIA_EDGE_DAMP_ZONE_RAD) {
      return clamp(dist / ORBIT_INERTIA_EDGE_DAMP_ZONE_RAD, 0, 1)
    }
  }
  return 1
}

export class DualCameraController {
  private readonly roomBounds: RoomBoundsXZ
  private colliders: readonly AabbColliderXZ[]
  private mode: CameraMode = 'fps'
  private focusedTarget: WorkstationFocusTarget | null = null
  private orbitKind: OrbitWorkstationKind = 'cabinet'

  private position: [number, number, number]
  private lookAt: [number, number, number]
  private yaw: number
  private pitch: number

  private savedFpsPose: FpsPose | null = null
  private transition: TransitionState | null = null
  private inertia: OrbitInertiaState | null = null

  // Focus orbit state around mutable focusLookAt (POI)
  private focusLookAt: [number, number, number] = [0, 1.32, -2.05]
  private orbitAzimuth = 0
  private orbitElevation = 0
  private orbitDistance = 1.27

  constructor(options: DualCameraOptions = {}) {
    this.roomBounds = options.roomBounds ?? DEFAULT_ROOM_BOUNDS
    this.colliders = options.colliders ?? DEFAULT_WORKSTATION_COLLIDERS
    const init = options.initialPose ?? {
      position: [0, FPS_EYE_HEIGHT_M, 1.35],
      yaw: 0,
      pitch: -0.06,
    }
    this.position = [init.position[0], init.position[1], init.position[2]]
    this.yaw = init.yaw
    this.pitch = clamp(init.pitch, -MAX_PITCH_RAD, MAX_PITCH_RAD)
    this.lookAt = poseToLookAt(this.position, this.yaw, this.pitch)
  }

  /** Updates active FPS collision boxes (e.g. when switching single-bench vs dual-bay presentation). */
  setColliders(colliders: readonly AabbColliderXZ[]): void {
    this.colliders = colliders
  }

  /** Sets the default saved FPS return pose (used when switching stage bay modes so Escape lands cleanly). */
  setSavedFpsPose(pose: FpsPose): void {
    this.savedFpsPose = {
      position: [pose.position[0], pose.position[1], pose.position[2]],
      yaw: pose.yaw,
      pitch: clamp(pose.pitch, -MAX_PITCH_RAD, MAX_PITCH_RAD),
    }
  }

  getState(): CameraFrameState {
    return {
      mode: this.mode,
      focusedTargetId: this.focusedTarget?.id ?? null,
      position: [this.position[0], this.position[1], this.position[2]],
      lookAt: [this.lookAt[0], this.lookAt[1], this.lookAt[2]],
      yaw: this.yaw,
      pitch: this.pitch,
      transitioning: this.transition !== null,
      transitionProgress: this.transition
        ? clamp(this.transition.elapsedMs / Math.max(1, this.transition.durationMs), 0, 1)
        : 1,
    }
  }

  getSavedFpsPose(): FpsPose | null {
    if (!this.savedFpsPose) return null
    return {
      position: [
        this.savedFpsPose.position[0],
        this.savedFpsPose.position[1],
        this.savedFpsPose.position[2],
      ],
      yaw: this.savedFpsPose.yaw,
      pitch: this.savedFpsPose.pitch,
    }
  }

  getOrbitBounds(): OrbitAngleBounds {
    return getOrbitBoundsForKind(this.orbitKind)
  }

  getOrbitAngles(): {
    readonly azimuth: number
    readonly elevation: number
    readonly distance: number
    readonly orbitKind: OrbitWorkstationKind
  } {
    return {
      azimuth: this.orbitAzimuth,
      elevation: this.orbitElevation,
      distance: this.orbitDistance,
      orbitKind: this.orbitKind,
    }
  }

  isInertiaActive(): boolean {
    return this.inertia !== null
  }

  getOrbitInertiaVelocity(): { readonly azimuthRadPerS: number; readonly elevationRadPerS: number } {
    if (!this.inertia) return { azimuthRadPerS: 0, elevationRadPerS: 0 }
    const bounds = this.getOrbitBounds()
    const azScale = edgeSoftScale(
      this.orbitAzimuth,
      this.inertia.velAzimuthRadPerS,
      bounds.minAzimuth,
      bounds.maxAzimuth,
    )
    const elScale = edgeSoftScale(
      this.orbitElevation,
      this.inertia.velElevationRadPerS,
      bounds.minElevation,
      bounds.maxElevation,
    )
    return {
      azimuthRadPerS: this.inertia.velAzimuthRadPerS * azScale,
      elevationRadPerS: this.inertia.velElevationRadPerS * elScale,
    }
  }

  stopInertia(): void {
    this.inertia = null
  }

  /**
   * Releases orbital inertia after pointerup with instantaneous angular velocity (rad/s).
   * Disabled when `orbitDistance < 0.6m` (fine cabinet wiring) or `reducedMotion === true`.
   */
  releaseOrbitInertia(
    velAzimuthRadPerS: number,
    velElevationRadPerS: number,
    options: { readonly reducedMotion?: boolean } = {},
  ): boolean {
    if (
      this.mode !== 'focus' ||
      !this.focusedTarget ||
      this.transition !== null ||
      options.reducedMotion ||
      this.orbitDistance < ORBIT_INERTIA_MIN_DISTANCE_M
    ) {
      this.inertia = null
      return false
    }
    const clampedAz = clamp(
      Number.isFinite(velAzimuthRadPerS) ? velAzimuthRadPerS : 0,
      -ORBIT_INERTIA_MAX_VELOCITY_RAD_PER_S,
      ORBIT_INERTIA_MAX_VELOCITY_RAD_PER_S,
    )
    const clampedEl = clamp(
      Number.isFinite(velElevationRadPerS) ? velElevationRadPerS : 0,
      -ORBIT_INERTIA_MAX_VELOCITY_RAD_PER_S,
      ORBIT_INERTIA_MAX_VELOCITY_RAD_PER_S,
    )
    if (Math.hypot(clampedAz, clampedEl) < ORBIT_INERTIA_STOP_VEL_RAD_PER_S) {
      this.inertia = null
      return false
    }
    this.inertia = {
      velAzimuthRadPerS: clampedAz,
      velElevationRadPerS: clampedEl,
      elapsedMs: 0,
    }
    return true
  }

  /**
   * Moves player horizontally in FPS roaming mode at 2.2 m/s with independent-axis
   * wall and bench AABB collision resolution (never clips through obstacles).
   */
  moveFps(input: MoveInput, dtSeconds: number): CameraFrameState {
    if (this.mode !== 'fps' || this.transition !== null || dtSeconds <= 0) {
      return this.getState()
    }

    const mag = Math.hypot(input.forward, input.right)
    if (mag < 1e-6) return this.getState()

    const nf = input.forward / Math.max(1, mag)
    const nr = input.right / Math.max(1, mag)

    // Forward vector on XZ for yaw (yaw=0 -> -Z), Right vector = (+cos(yaw), -sin(yaw))
    const fwdX = -Math.sin(this.yaw)
    const fwdZ = -Math.cos(this.yaw)
    const rightX = Math.cos(this.yaw)
    const rightZ = -Math.sin(this.yaw)

    const dist = FPS_MOVE_SPEED_MPS * dtSeconds
    const dx = (fwdX * nf + rightX * nr) * dist
    const dz = (fwdZ * nf + rightZ * nr) * dist

    const candX = this.position[0] + dx
    if (!isBlockedXZ(candX, this.position[2], this.roomBounds, this.colliders)) {
      this.position[0] = candX
    }

    const candZ = this.position[2] + dz
    if (!isBlockedXZ(this.position[0], candZ, this.roomBounds, this.colliders)) {
      this.position[2] = candZ
    }

    this.lookAt = poseToLookAt(this.position, this.yaw, this.pitch)
    return this.getState()
  }

  lookFps(deltaYawRad: number, deltaPitchRad: number): CameraFrameState {
    if (this.mode !== 'fps' || this.transition !== null) {
      return this.getState()
    }
    this.yaw += deltaYawRad
    this.pitch = clamp(this.pitch + deltaPitchRad, -MAX_PITCH_RAD, MAX_PITCH_RAD)
    this.lookAt = poseToLookAt(this.position, this.yaw, this.pitch)
    return this.getState()
  }

  /**
   * Transitions from FPS roaming to frontal/orbital workstation focus view.
   * Duration is 250ms by default or 0ms when `reducedMotion` is enabled.
   * Initializes spherical orbit coordinates using unified workstation bounds so the first
   * subsequent orbit drag has zero angular jump.
   */
  enterFocus(
    target: WorkstationFocusTarget,
    options: { reducedMotion?: boolean } = {},
  ): CameraFrameState {
    this.inertia = null
    if (this.mode === 'fps' && !this.savedFpsPose) {
      this.savedFpsPose = {
        position: [this.position[0], this.position[1], this.position[2]],
        yaw: this.yaw,
        pitch: this.pitch,
      }
    }

    this.mode = 'focus'
    this.focusedTarget = target
    this.orbitKind = resolveOrbitWorkstationKind(target)
    const bounds = getOrbitBoundsForKind(this.orbitKind)
    this.focusLookAt = [target.lookAt[0], target.lookAt[1], target.lookAt[2]]

    // Initialize orbital offsets using the exact same bounds enforced by `orbitFocus`
    const ox = target.cameraPosition[0] - target.lookAt[0]
    const oy = target.cameraPosition[1] - target.lookAt[1]
    const oz = target.cameraPosition[2] - target.lookAt[2]
    const rawDist = Math.max(1e-5, Math.hypot(ox, oy, oz))
    this.orbitDistance = clamp(rawDist, bounds.minDistance, bounds.maxDistance)
    this.orbitAzimuth = clampAzimuthWithBounds(Math.atan2(ox, oz), bounds)
    this.orbitElevation = clamp(
      Math.asin(clamp(oy / rawDist, -1, 1)),
      bounds.minElevation,
      bounds.maxElevation,
    )

    // Derive exact target camera pose from clamped spherical coordinates (zero first-drag jump)
    const cosE = Math.cos(this.orbitElevation)
    const resolvedCamPos: [number, number, number] = [
      this.focusLookAt[0] + Math.sin(this.orbitAzimuth) * cosE * this.orbitDistance,
      this.focusLookAt[1] + Math.sin(this.orbitElevation) * this.orbitDistance,
      this.focusLookAt[2] + Math.cos(this.orbitAzimuth) * cosE * this.orbitDistance,
    ]
    const targetAngles = directionToYawPitch(resolvedCamPos, this.focusLookAt)

    const durationMs = options.reducedMotion
      ? FOCUS_TRANSITION_REDUCED_MOTION_MS
      : FOCUS_TRANSITION_MS

    if (durationMs <= 0) {
      this.position = resolvedCamPos
      this.lookAt = [this.focusLookAt[0], this.focusLookAt[1], this.focusLookAt[2]]
      this.yaw = targetAngles.yaw
      this.pitch = targetAngles.pitch
      this.transition = null
      return this.getState()
    }

    this.transition = {
      fromPos: [this.position[0], this.position[1], this.position[2]],
      toPos: resolvedCamPos,
      fromLookAt: [this.lookAt[0], this.lookAt[1], this.lookAt[2]],
      toLookAt: [this.focusLookAt[0], this.focusLookAt[1], this.focusLookAt[2]],
      fromYaw: this.yaw,
      toYaw: targetAngles.yaw,
      fromPitch: this.pitch,
      toPitch: targetAngles.pitch,
      durationMs,
      elapsedMs: 0,
    }
    return this.getState()
  }

  /**
   * Restores the exact pre-focus FPS roaming position & orientation (`Escape` key).
   */
  exitFocus(options: { reducedMotion?: boolean } = {}): CameraFrameState {
    this.inertia = null
    if (this.mode !== 'focus' || !this.savedFpsPose) {
      return this.getState()
    }

    const restore = this.savedFpsPose
    this.savedFpsPose = null
    this.mode = 'fps'
    this.focusedTarget = null

    const restoredLookAt = poseToLookAt(restore.position, restore.yaw, restore.pitch)
    const durationMs = options.reducedMotion
      ? FOCUS_TRANSITION_REDUCED_MOTION_MS
      : FOCUS_TRANSITION_MS

    if (durationMs <= 0) {
      this.position = [restore.position[0], restore.position[1], restore.position[2]]
      this.lookAt = restoredLookAt
      this.yaw = restore.yaw
      this.pitch = restore.pitch
      this.transition = null
      return this.getState()
    }

    this.transition = {
      fromPos: [this.position[0], this.position[1], this.position[2]],
      toPos: [restore.position[0], restore.position[1], restore.position[2]],
      fromLookAt: [this.lookAt[0], this.lookAt[1], this.lookAt[2]],
      toLookAt: restoredLookAt,
      fromYaw: this.yaw,
      toYaw: restore.yaw,
      fromPitch: this.pitch,
      toPitch: restore.pitch,
      durationMs,
      elapsedMs: 0,
    }
    return this.getState()
  }

  getOrbitDistance(): number {
    return this.orbitDistance
  }

  private recomputeOrbitPose(): CameraFrameState {
    const bounds = this.getOrbitBounds()
    const cosE = Math.cos(this.orbitElevation)
    const cx = this.focusLookAt[0] + Math.sin(this.orbitAzimuth) * cosE * this.orbitDistance
    let cy = this.focusLookAt[1] + Math.sin(this.orbitElevation) * this.orbitDistance
    if (bounds.minCameraY !== undefined && cy < bounds.minCameraY) {
      const lift = bounds.minCameraY - cy
      this.focusLookAt[1] = Math.min(bounds.lookAtMax[1], this.focusLookAt[1] + lift)
      cy = Math.max(bounds.minCameraY, this.focusLookAt[1] + Math.sin(this.orbitElevation) * this.orbitDistance)
    }
    const cz = this.focusLookAt[2] + Math.cos(this.orbitAzimuth) * cosE * this.orbitDistance

    this.position = [cx, cy, cz]
    this.lookAt = [this.focusLookAt[0], this.focusLookAt[1], this.focusLookAt[2]]
    const angles = directionToYawPitch(this.position, this.lookAt)
    this.yaw = angles.yaw
    this.pitch = angles.pitch
    return this.getState()
  }

  private clampFocusLookAt(): void {
    const bounds = this.getOrbitBounds()
    this.focusLookAt[0] = clamp(this.focusLookAt[0], bounds.lookAtMin[0], bounds.lookAtMax[0])
    const minYForCamera =
      bounds.minCameraY !== undefined
        ? bounds.minCameraY - Math.sin(this.orbitElevation) * this.orbitDistance
        : -Infinity
    const effMinY = Math.max(bounds.lookAtMin[1], minYForCamera)
    this.focusLookAt[1] = clamp(this.focusLookAt[1], Math.min(effMinY, bounds.lookAtMax[1]), bounds.lookAtMax[1])
    this.focusLookAt[2] = clamp(this.focusLookAt[2], bounds.lookAtMin[2], bounds.lookAtMax[2])
  }

  orbitFocus(deltaAzimuthRad: number, deltaElevationRad: number, deltaDistance = 0): CameraFrameState {
    if (this.mode !== 'focus' || !this.focusedTarget) {
      return this.getState()
    }
    this.inertia = null
    if (this.transition !== null) {
      this.transition = null
    }
    const bounds = this.getOrbitBounds()
    this.orbitAzimuth = clampAzimuthWithBounds(this.orbitAzimuth + deltaAzimuthRad, bounds)
    this.orbitElevation = clamp(
      this.orbitElevation + deltaElevationRad,
      bounds.minElevation,
      bounds.maxElevation,
    )
    this.orbitDistance = clamp(
      this.orbitDistance + deltaDistance,
      bounds.minDistance,
      bounds.maxDistance,
    )
    return this.recomputeOrbitPose()
  }

  /**
   * Trucks (pans) the focused camera and its POI (`focusLookAt`) parallel to the view plane.
   * Positive `deltaRightM` shifts the camera right; positive `deltaUpM` shifts the camera up.
   */
  panFocus(deltaRightM: number, deltaUpM: number): CameraFrameState {
    if (this.mode !== 'focus' || !this.focusedTarget) {
      return this.getState()
    }
    this.inertia = null
    if (this.transition !== null) {
      this.transition = null
    }
    const sinA = Math.sin(this.orbitAzimuth)
    const cosA = Math.cos(this.orbitAzimuth)
    const sinE = Math.sin(this.orbitElevation)
    const cosE = Math.cos(this.orbitElevation)

    // Camera screen-right vector = (cosA, 0, -sinA)
    // Camera screen-up vector = (-sinA * sinE, cosE, -cosA * sinE)
    const rightX = cosA
    const rightZ = -sinA
    const upX = -sinA * sinE
    const upY = cosE
    const upZ = -cosA * sinE

    this.focusLookAt[0] += rightX * deltaRightM + upX * deltaUpM
    this.focusLookAt[1] += upY * deltaUpM
    this.focusLookAt[2] += rightZ * deltaRightM + upZ * deltaUpM
    this.clampFocusLookAt()
    return this.recomputeOrbitPose()
  }

  /**
   * Zooms toward/away from the cursor world point (`dollyToCursor`, ADR-009).
   * When zooming in (`deltaDistance < 0`), interpolates `focusLookAt` toward `cursorPoint`
   * proportionally so the point beneath the pointer stays anchored on screen.
   */
  dollyFocusToPoint(deltaDistance: number, cursorPoint?: Vec3Tuple): CameraFrameState {
    if (this.mode !== 'focus' || !this.focusedTarget) {
      return this.getState()
    }
    this.inertia = null
    if (this.transition !== null) {
      this.transition = null
    }
    const bounds = this.getOrbitBounds()
    const oldDist = this.orbitDistance
    const newDist = clamp(oldDist + deltaDistance, bounds.minDistance, bounds.maxDistance)
    const actualDelta = newDist - oldDist
    this.orbitDistance = newDist

    if (cursorPoint && Math.abs(actualDelta) > 1e-6 && oldDist > 1e-4) {
      if (actualDelta < 0) {
        // Zoom in: shift POI toward cursor point proportionally to distance reduction
        const factor = clamp(-actualDelta / oldDist, 0, 0.65)
        this.focusLookAt[0] += (cursorPoint[0] - this.focusLookAt[0]) * factor
        this.focusLookAt[1] += (cursorPoint[1] - this.focusLookAt[1]) * factor
        this.focusLookAt[2] += (cursorPoint[2] - this.focusLookAt[2]) * factor
        this.clampFocusLookAt()
      } else {
        // Zoom out: gently nudge POI slightly away from cursor for symmetric feel
        const factor = clamp((actualDelta / newDist) * 0.25, 0, 0.25)
        this.focusLookAt[0] -= (cursorPoint[0] - this.focusLookAt[0]) * factor
        this.focusLookAt[1] -= (cursorPoint[1] - this.focusLookAt[1]) * factor
        this.focusLookAt[2] -= (cursorPoint[2] - this.focusLookAt[2]) * factor
        this.clampFocusLookAt()
      }
    }
    return this.recomputeOrbitPose()
  }

  /**
   * Smoothly focuses onto a new world POI (e.g. double-clicking a 3D device or auto-zooming
   * into a dense terminal cluster) while preserving `savedFpsPose` for Escape restoration.
   */
  setFocusPoi(
    worldPoint: Vec3Tuple,
    options: {
      readonly distance?: number
      readonly azimuth?: number
      readonly elevation?: number
      readonly reducedMotion?: boolean
      readonly id?: string
      readonly label?: string
      readonly orbitKind?: OrbitWorkstationKind
    } = {},
  ): CameraFrameState {
    const resolvedId = options.id ?? this.focusedTarget?.id ?? 'poi-focus'
    const resolvedKind =
      options.orbitKind ??
      (options.id
        ? resolveOrbitWorkstationKind({
            id: options.id,
            label: options.label ?? '',
            cameraPosition: [0, 0, 0],
            lookAt: [0, 0, 0],
          })
        : this.mode === 'focus'
          ? this.orbitKind
          : 'cabinet')
    const bounds = getOrbitBoundsForKind(resolvedKind)
    const clampedPoi: [number, number, number] = [
      clamp(worldPoint[0], bounds.lookAtMin[0], bounds.lookAtMax[0]),
      clamp(worldPoint[1], bounds.lookAtMin[1], bounds.lookAtMax[1]),
      clamp(worldPoint[2], bounds.lookAtMin[2], bounds.lookAtMax[2]),
    ]
    const nextDist = clamp(
      options.distance ?? clamp(this.orbitDistance * 0.65, 0.36, 0.62),
      bounds.minDistance,
      bounds.maxDistance,
    )
    const nextAzimuth = clampAzimuthWithBounds(
      options.azimuth ?? (this.mode === 'focus' ? this.orbitAzimuth * 0.35 : 0),
      bounds,
    )
    const nextElevation = clamp(
      options.elevation ??
        (this.mode === 'focus'
          ? clamp(this.orbitElevation, Math.max(bounds.minElevation, -0.15), 0.45)
          : Math.max(bounds.minElevation, 0.08)),
      bounds.minElevation,
      bounds.maxElevation,
    )
    const cosE = Math.cos(nextElevation)
    const camPos: Vec3Tuple = [
      clampedPoi[0] + Math.sin(nextAzimuth) * cosE * nextDist,
      clampedPoi[1] + Math.sin(nextElevation) * nextDist,
      clampedPoi[2] + Math.cos(nextAzimuth) * cosE * nextDist,
    ]
    return this.enterFocus(
      {
        id: resolvedId,
        label: options.label ?? this.focusedTarget?.label ?? '器件聚焦',
        cameraPosition: camPos,
        lookAt: clampedPoi,
        orbitKind: resolvedKind,
      },
      { reducedMotion: options.reducedMotion },
    )
  }

  private stepInertia(dtMs: number): void {
    if (!this.inertia || dtMs <= 0) return
    if (
      this.mode !== 'focus' ||
      !this.focusedTarget ||
      this.orbitDistance < ORBIT_INERTIA_MIN_DISTANCE_M
    ) {
      this.inertia = null
      return
    }
    const remainingBudgetMs = ORBIT_INERTIA_MAX_DURATION_MS - this.inertia.elapsedMs
    if (remainingBudgetMs <= 0) {
      this.inertia = null
      return
    }
    const clampedDtMs = Math.min(dtMs, remainingBudgetMs)
    const bounds = this.getOrbitBounds()
    const tauSec = ORBIT_INERTIA_TAU_MS / 1000

    // Check whether either axis is currently near a finite angular bound;
    // if clear of edges, integrate analytically (0.00% frame-rate drift);
    // near edges, substep at <= 4ms for smooth linear velocity attenuation to zero.
    const nearAzEdge =
      (this.inertia.velAzimuthRadPerS > 0 &&
        Number.isFinite(bounds.maxAzimuth) &&
        bounds.maxAzimuth - this.orbitAzimuth < ORBIT_INERTIA_EDGE_DAMP_ZONE_RAD * 2.5) ||
      (this.inertia.velAzimuthRadPerS < 0 &&
        Number.isFinite(bounds.minAzimuth) &&
        this.orbitAzimuth - bounds.minAzimuth < ORBIT_INERTIA_EDGE_DAMP_ZONE_RAD * 2.5)
    const nearElEdge =
      (this.inertia.velElevationRadPerS > 0 &&
        Number.isFinite(bounds.maxElevation) &&
        bounds.maxElevation - this.orbitElevation < ORBIT_INERTIA_EDGE_DAMP_ZONE_RAD * 2.5) ||
      (this.inertia.velElevationRadPerS < 0 &&
        Number.isFinite(bounds.minElevation) &&
        this.orbitElevation - bounds.minElevation < ORBIT_INERTIA_EDGE_DAMP_ZONE_RAD * 2.5)

    if (!nearAzEdge && !nearElEdge) {
      const dtSec = clampedDtMs / 1000
      const decay = Math.exp(-dtSec / tauSec)
      const integral = tauSec * (1 - decay)
      this.orbitAzimuth = clampAzimuthWithBounds(
        this.orbitAzimuth + this.inertia.velAzimuthRadPerS * integral,
        bounds,
      )
      this.orbitElevation = clamp(
        this.orbitElevation + this.inertia.velElevationRadPerS * integral,
        bounds.minElevation,
        bounds.maxElevation,
      )
      this.inertia.velAzimuthRadPerS *= decay
      this.inertia.velElevationRadPerS *= decay
      this.inertia.elapsedMs += clampedDtMs
    } else {
      const subSteps = Math.max(1, Math.ceil(clampedDtMs / 4))
      const subDtSec = clampedDtMs / subSteps / 1000
      const subDecay = Math.exp(-subDtSec / tauSec)
      const subIntegral = tauSec * (1 - subDecay)
      for (let i = 0; i < subSteps; i++) {
        const azScale = edgeSoftScale(
          this.orbitAzimuth,
          this.inertia.velAzimuthRadPerS,
          bounds.minAzimuth,
          bounds.maxAzimuth,
        )
        const elScale = edgeSoftScale(
          this.orbitElevation,
          this.inertia.velElevationRadPerS,
          bounds.minElevation,
          bounds.maxElevation,
        )
        this.orbitAzimuth = clampAzimuthWithBounds(
          this.orbitAzimuth + this.inertia.velAzimuthRadPerS * azScale * subIntegral,
          bounds,
        )
        this.orbitElevation = clamp(
          this.orbitElevation + this.inertia.velElevationRadPerS * elScale * subIntegral,
          bounds.minElevation,
          bounds.maxElevation,
        )
        if (azScale === 0) this.inertia.velAzimuthRadPerS = 0
        if (elScale === 0) this.inertia.velElevationRadPerS = 0
        this.inertia.velAzimuthRadPerS *= subDecay
        this.inertia.velElevationRadPerS *= subDecay
      }
      this.inertia.elapsedMs += clampedDtMs
    }

    this.recomputeOrbitPose()

    const eff = this.getOrbitInertiaVelocity()
    if (
      this.inertia.elapsedMs >= ORBIT_INERTIA_MAX_DURATION_MS ||
      Math.hypot(eff.azimuthRadPerS, eff.elevationRadPerS) < ORBIT_INERTIA_STOP_VEL_RAD_PER_S
    ) {
      this.inertia = null
    }
  }

  step(dtMs: number): CameraFrameState {
    if (dtMs <= 0) {
      return this.getState()
    }

    if (this.transition) {
      this.transition.elapsedMs += dtMs
      const rawT = this.transition.elapsedMs / this.transition.durationMs
      const eased = easeOutCubic(rawT)

      this.position = [
        lerp(this.transition.fromPos[0], this.transition.toPos[0], eased),
        lerp(this.transition.fromPos[1], this.transition.toPos[1], eased),
        lerp(this.transition.fromPos[2], this.transition.toPos[2], eased),
      ]
      this.lookAt = [
        lerp(this.transition.fromLookAt[0], this.transition.toLookAt[0], eased),
        lerp(this.transition.fromLookAt[1], this.transition.toLookAt[1], eased),
        lerp(this.transition.fromLookAt[2], this.transition.toLookAt[2], eased),
      ]
      this.yaw = shortestAngleLerp(this.transition.fromYaw, this.transition.toYaw, eased)
      this.pitch = lerp(this.transition.fromPitch, this.transition.toPitch, eased)

      if (rawT >= 1) {
        this.position = [...this.transition.toPos]
        this.lookAt = [...this.transition.toLookAt]
        this.yaw = this.transition.toYaw
        this.pitch = this.transition.toPitch
        this.transition = null
      }
      return this.getState()
    }

    if (this.inertia) {
      this.stepInertia(dtMs)
    }

    return this.getState()
  }
}
