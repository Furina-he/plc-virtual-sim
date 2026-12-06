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

const MAX_PITCH_RAD = (80 * Math.PI) / 180

export type CameraMode = 'fps' | 'focus'
export type Vec3Tuple = readonly [number, number, number]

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

export const DEFAULT_WORKSTATION_COLLIDERS: readonly AabbColliderXZ[] = [
  // Left bay: main electrical / PLC control cabinet bench along north wall
  { id: 'cabinet-bench', minX: -1.0, maxX: 1.0, minZ: -2.8, maxZ: -1.65 },
  // Right bay (Scheme A): dedicated industrial automation process island
  { id: 'automation-island', minX: 1.32, maxX: 3.38, minZ: -2.2, maxZ: -0.92 },
]

export const DEFAULT_CABINET_FOCUS_TARGET: WorkstationFocusTarget = {
  id: 'cabinet-main',
  label: '主配电控制柜工位',
  cameraPosition: [0, 1.38, -0.46],
  lookAt: [0, 1.32, -2.05],
}

export const MOTOR_BENCH_FOCUS_TARGET: WorkstationFocusTarget = {
  id: 'motor-bench',
  label: '电机接线盒与台面',
  cameraPosition: [0.24, 1.18, -1.14],
  lookAt: [0, 0.96, -1.78],
}

export const AUTOMATION_ISLAND_FOCUS_TARGET: WorkstationFocusTarget = {
  id: 'automation-island',
  label: '工业工艺岛台全景',
  cameraPosition: [2.35, 1.88, 0.14],
  lookAt: [2.35, 1.05, -1.55],
}

export const AUTOMATION_TOP_FOCUS_TARGET: WorkstationFocusTarget = {
  id: 'automation-top',
  label: '工艺岛台俯视监控',
  cameraPosition: [2.35, 2.58, -0.78],
  lookAt: [2.35, 0.94, -1.55],
}

export const DUAL_BAY_OVERVIEW_TARGET: WorkstationFocusTarget = {
  id: 'dual-bay-overview',
  label: '双工位实训岛总览',
  cameraPosition: [1.18, 2.08, 1.48],
  lookAt: [1.16, 1.16, -1.76],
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

export class DualCameraController {
  private readonly roomBounds: RoomBoundsXZ
  private readonly colliders: readonly AabbColliderXZ[]
  private mode: CameraMode = 'fps'
  private focusedTarget: WorkstationFocusTarget | null = null

  private position: [number, number, number]
  private lookAt: [number, number, number]
  private yaw: number
  private pitch: number

  private savedFpsPose: FpsPose | null = null
  private transition: TransitionState | null = null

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
   */
  enterFocus(
    target: WorkstationFocusTarget,
    options: { reducedMotion?: boolean } = {},
  ): CameraFrameState {
    if (this.mode === 'fps' && !this.savedFpsPose) {
      this.savedFpsPose = {
        position: [this.position[0], this.position[1], this.position[2]],
        yaw: this.yaw,
        pitch: this.pitch,
      }
    }

    this.mode = 'focus'
    this.focusedTarget = target
    this.focusLookAt = [target.lookAt[0], target.lookAt[1], target.lookAt[2]]
    const targetAngles = directionToYawPitch(target.cameraPosition, target.lookAt)

    // Initialize orbital offsets from target default camera pose
    const ox = target.cameraPosition[0] - target.lookAt[0]
    const oy = target.cameraPosition[1] - target.lookAt[1]
    const oz = target.cameraPosition[2] - target.lookAt[2]
    this.orbitDistance = Math.max(0.24, Math.hypot(ox, oy, oz))
    this.orbitAzimuth = Math.atan2(ox, oz)
    this.orbitElevation = clamp(Math.asin(clamp(oy / this.orbitDistance, -1, 1)), -0.7, 1.15)

    const durationMs = options.reducedMotion
      ? FOCUS_TRANSITION_REDUCED_MOTION_MS
      : FOCUS_TRANSITION_MS

    if (durationMs <= 0) {
      this.position = [target.cameraPosition[0], target.cameraPosition[1], target.cameraPosition[2]]
      this.lookAt = [target.lookAt[0], target.lookAt[1], target.lookAt[2]]
      this.yaw = targetAngles.yaw
      this.pitch = targetAngles.pitch
      this.transition = null
      return this.getState()
    }

    this.transition = {
      fromPos: [this.position[0], this.position[1], this.position[2]],
      toPos: [target.cameraPosition[0], target.cameraPosition[1], target.cameraPosition[2]],
      fromLookAt: [this.lookAt[0], this.lookAt[1], this.lookAt[2]],
      toLookAt: [target.lookAt[0], target.lookAt[1], target.lookAt[2]],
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
    const cosE = Math.cos(this.orbitElevation)
    const cx = this.focusLookAt[0] + Math.sin(this.orbitAzimuth) * cosE * this.orbitDistance
    const cy = this.focusLookAt[1] + Math.sin(this.orbitElevation) * this.orbitDistance
    const cz = this.focusLookAt[2] + Math.cos(this.orbitAzimuth) * cosE * this.orbitDistance

    this.position = [cx, cy, cz]
    this.lookAt = [this.focusLookAt[0], this.focusLookAt[1], this.focusLookAt[2]]
    const angles = directionToYawPitch(this.position, this.lookAt)
    this.yaw = angles.yaw
    this.pitch = angles.pitch
    return this.getState()
  }

  private clampFocusLookAt(): void {
    this.focusLookAt[0] = clamp(this.focusLookAt[0], -1.45, 4.1)
    this.focusLookAt[1] = clamp(this.focusLookAt[1], 0.45, 2.25)
    this.focusLookAt[2] = clamp(this.focusLookAt[2], -2.25, 0.55)
  }

  orbitFocus(deltaAzimuthRad: number, deltaElevationRad: number, deltaDistance = 0): CameraFrameState {
    if (this.mode !== 'focus' || !this.focusedTarget) {
      return this.getState()
    }
    if (this.transition !== null) {
      this.transition = null
    }
    this.orbitAzimuth = clamp(this.orbitAzimuth + deltaAzimuthRad, -2.6, 2.6)
    this.orbitElevation = clamp(this.orbitElevation + deltaElevationRad, -0.45, 1.2)
    this.orbitDistance = clamp(this.orbitDistance + deltaDistance, 0.24, 3.8)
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
    if (this.transition !== null) {
      this.transition = null
    }
    const oldDist = this.orbitDistance
    const newDist = clamp(oldDist + deltaDistance, 0.24, 3.8)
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
    } = {},
  ): CameraFrameState {
    const clampedPoi: [number, number, number] = [
      clamp(worldPoint[0], -1.45, 4.1),
      clamp(worldPoint[1], 0.45, 2.25),
      clamp(worldPoint[2], -2.25, 0.55),
    ]
    const nextDist = clamp(options.distance ?? clamp(this.orbitDistance * 0.65, 0.36, 0.62), 0.24, 3.6)
    const nextAzimuth = clamp(
      options.azimuth ?? (this.mode === 'focus' ? this.orbitAzimuth * 0.35 : 0),
      -2.6,
      2.6,
    )
    const nextElevation = clamp(
      options.elevation ?? (this.mode === 'focus' ? clamp(this.orbitElevation, -0.15, 0.45) : 0.08),
      -0.45,
      1.2,
    )
    const cosE = Math.cos(nextElevation)
    const camPos: Vec3Tuple = [
      clampedPoi[0] + Math.sin(nextAzimuth) * cosE * nextDist,
      clampedPoi[1] + Math.sin(nextElevation) * nextDist,
      clampedPoi[2] + Math.cos(nextAzimuth) * cosE * nextDist,
    ]
    return this.enterFocus(
      {
        id: options.id ?? this.focusedTarget?.id ?? 'poi-focus',
        label: options.label ?? this.focusedTarget?.label ?? '器件聚焦',
        cameraPosition: camPos,
        lookAt: clampedPoi,
      },
      { reducedMotion: options.reducedMotion },
    )
  }

  step(dtMs: number): CameraFrameState {
    if (!this.transition || dtMs <= 0) {
      return this.getState()
    }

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
}
