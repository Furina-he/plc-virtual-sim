import * as THREE from 'three'
import {
  allocateCabinetWireRoutes,
  buildObstacleClearedWirePolyline,
  DEFAULT_CABINET_DIN35_RAILS,
  DEFAULT_CABINET_DUCT_LAYOUT,
  getCabinetDin35Rails,
  getCabinetDuctLayout,
  getWireRadiusMeters,
  isWireEndpointTightened,
  snapXToDin35Grid,
  terminalKey,
  tryPlaceOnDin35Rail,
  type CabinetBoardPreset,
  type DeviceObstacleBox,
  type Din35MountedSpan,
  type Din35RailSpec,
  type MotorBridgeMode,
  type Vec3,
  type WireColor,
  type WireDuctLayout,
  type WireInstance,
} from '@plc-sim/core'
import {
  AUTOMATION_ISLAND_COLLIDER,
  CABINET_BENCH_COLLIDER,
  computeExponentialZoomDeltaDistance,
  computeMinSpacingFocusDistanceM,
  computeOrbitSensitivityRadPerPx,
  computePerspectivePanScale,
  DEFAULT_CABINET_FOCUS_TARGET,
  DEFAULT_WORKSTATION_COLLIDERS,
  DualCameraController,
  FPS_EYE_HEIGHT_M,
  MIN_ORBIT_DISTANCE_M,
  MOTOR_BENCH_FOCUS_TARGET,
  normalizeWheelDeltaYToPx,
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
import {
  computeMinDeviceTerminalSpacingPx,
  hasExceededDragThreshold,
  isLocalHitInDeviceKnobZone,
  MIN_TERMINAL_PICK_SPACING_PX,
  pickBenchMeterHitFromCandidates,
  pickClosestWireByScreenPolyline,
  resolvePrimaryClickIntent,
  resolveSemanticViewportCursor,
  resolveWireToolLeftPointerDown,
  selectNearbyTerminalBadges,
  shouldProjectHoverTerminals,
  WIRE_SCREEN_PICK_TOLERANCE_PX,
  type NearbyTerminalBadge,
  type ProjectedTerminalPoint,
  type ProjectedWirePolyline,
  type ViewportDragKind,
  type ViewportToolKind,
} from '../interaction/picking-rules'
import { createOfflinePmremEnvironment, type OfflinePmremHandle } from '../lighting/offline-pmrem'
import { loadGlbAssetWithAnchors, type LoadedGlbAsset } from '../loader/glb-loader'
import {
  attachSubtleCadEdges,
  createDeviceFaceplateMesh,
  createEpoxyFloorTexture,
  createIndicatorGlowTexture,
  createPerforatedBackplaneTexture,
  createRadialContactShadowTexture,
  createSharedTerminalPostAssets,
  createSoftBackplaneShadowTexture,
  createTerminalPostInstance,
  resolveSilkscreenAnisotropy,
  scheduleCanvasTextureFontRedraw,
  SILKSCREEN_MONO_FONT,
  updateCadEdgeTheme,
  type TerminalPostHandle,
} from '../visuals/industrial-polish'
import {
  buildAutomationIslandBench,
  buildCabinetTrainingBench,
  createFallbackOakVeneerTexture,
  loadOfflineOakVeneerTexture,
  OFFLINE_BENCH_OAK_TEX_PATH,
} from '../visuals/lab-bench-builder'
import {
  AutomationStageController,
  type ProjectedAutomationTagAnchor,
  type ViewportAutomationSnapshot,
} from './automation-stage'
import {
  BENCH_METER_COLLISION_RADIUS_M,
  BENCH_SURFACE_Y,
  BenchInstrumentsController,
  createNeonVoltagePencilHandle,
  createPowerMeter3pDisplayHandle,
  DEFAULT_BENCH_METER_POSITIONS,
  DMM_DIAL_ANGLE_BY_MODE,
  dmmDialModeFromAngle,
  resolveBenchMeterCollisionPosition,
  type BenchMeterId,
  type BenchObstacleCircle,
  type DmmBlackJack,
  type DmmDialMode,
  type DmmRedJack,
  type PowerMeter3pDisplayHandle,
} from './bench-instruments'

export type ViewportTheme = 'light' | 'dark'
export type StageBayMode = 'cabinet-only' | 'island-only' | 'dual-bay'

/**
 * Resolves single-bench vs dual-bay physical stage visibility (P7d / F-201):
 * - Electrical labs (`E-01..E-08`), `FREE-CABINET`, `VFD-BENCH`, and `A-09`/`A-10` -> `cabinet-only`
 * - Other 18 PLC scenes in `SOFT_IO_MAPPING` -> `island-only`
 * - PLC scenes in `FULL_CABINET_WIRING` -> `dual-bay`
 */
export function resolveStageBayMode(
  sceneId: string | null | undefined,
  wiringMode?: string | null,
): StageBayMode {
  if (!sceneId) return 'cabinet-only'
  if (
    sceneId.startsWith('E-') ||
    sceneId === 'FREE-CABINET' ||
    sceneId === 'VFD-BENCH' ||
    sceneId === 'A-09' ||
    sceneId === 'A-10'
  ) {
    return 'cabinet-only'
  }
  if (sceneId.startsWith('A-')) {
    return wiringMode === 'FULL_CABINET_WIRING' ? 'dual-bay' : 'island-only'
  }
  return 'cabinet-only'
}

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
    const bend = w.bendOffset
      ? `${w.bendOffset[0].toFixed(4)},${w.bendOffset[1].toFixed(4)},${w.bendOffset[2].toFixed(4)}`
      : ''
    parts[i] =
      `${w.id}|${w.fromComponentId}:${w.fromTerminalId}|${w.toComponentId}:${w.toTerminalId}|` +
      `${w.color}|${w.crossSectionMm2}|${w.ferrule}|${w.screwTightened ? 1 : 0}|` +
      `${w.fromScrewTightened === undefined ? '' : w.fromScrewTightened ? 1 : 0}|` +
      `${w.toScrewTightened === undefined ? '' : w.toScrewTightened ? 1 : 0}|` +
      `${w.labelTube ?? ''}|${wp}|${bend}`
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
  readonly automationControlId?: string
  readonly automationPortId?: string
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
  readonly powerMeterVoltages?: {
    readonly uabV: number
    readonly ubcV: number
    readonly ucaV: number
    readonly powered: boolean
  }
}

export interface ViewportSimSnapshot {
  readonly devices: Readonly<Record<string, ViewportDeviceVisualState>>
  readonly overcurrentWireIds?: readonly string[]
  readonly energizedWireIds?: readonly string[]
  readonly mainSupplyVoltages?: {
    readonly uabV: number
    readonly ubcV: number
    readonly ucaV: number
    readonly powered: boolean
  }
}

export interface ProbeMarkerState {
  readonly redTerminalKey: string | null
  readonly blackTerminalKey: string | null
  readonly voltageProbeTerminalKey: string | null
  readonly voltageProbeLit: boolean
}

export interface BenchMetersSyncInput {
  readonly activeMeterId: BenchMeterId | null
  readonly dmm: {
    readonly deployed: boolean
    readonly position?: Vec3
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
    readonly redTerminalKey: string | null
    readonly blackTerminalKey: string | null
  }
  readonly clamp: {
    readonly deployed: boolean
    readonly position?: Vec3
    readonly currentA: number | null
    readonly displayText?: string
    readonly displayHold?: boolean
    readonly relActive?: boolean
    readonly clampedWireId: string | null
  }
  readonly tacho: {
    readonly deployed: boolean
    readonly position?: Vec3
    readonly rpm: number | null
    readonly displayHold?: boolean
    readonly displayMotorLabel?: string | null
    readonly targetMotorId: string | null
  }
}

export interface DinPlacementPreviewSpec {
  readonly catalogId: string
  readonly label: string
  readonly widthM: number
  readonly glbUrl?: string
  readonly mountSurface?: 'din35' | 'bench'
}

export interface TerminalPickEvent {
  readonly componentId: string
  readonly terminalId: string
  readonly key: string
  readonly designator?: string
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

export interface ProjectedGuideWireHint {
  readonly fromKey: string
  readonly toKey: string
  readonly startX: number
  readonly startY: number
  readonly endX: number
  readonly endY: number
  readonly startVisible: boolean
  readonly endVisible: boolean
}

export interface DinRailPlaceEvent {
  readonly railId: string
  readonly centerX: number
  readonly snappedPosition: Vec3
}

export interface ComponentClickMeta {
  readonly screenX: number
  readonly screenY: number
  readonly shiftKey?: boolean
}

export interface ComponentMoveCommitEvent {
  readonly componentId: string
  readonly position: Vec3
  readonly railId: string | null
}

export interface WireRewireCommitEvent {
  readonly wireId: string
  readonly end: 'from' | 'to'
  readonly targetComponentId: string
  readonly targetTerminalId: string
}

export interface BenchMeterInteractEvent {
  readonly meterId: BenchMeterId
  readonly part: string
  readonly shiftKey?: boolean
  readonly targetMode?: DmmDialMode
}

export interface AutomationDirectControlEvent {
  readonly controlId: string | null
  readonly portId: string | null
  readonly pressed: boolean
}

export interface WireHoverInfo {
  readonly wireId: string
  readonly wireNumber?: string
  readonly fromLabel: string
  readonly toLabel: string
  readonly fromScreenX: number
  readonly fromScreenY: number
  readonly fromVisible: boolean
  readonly toScreenX: number
  readonly toScreenY: number
  readonly toVisible: boolean
}

export interface TrainingRoomViewportOptions {
  readonly container: HTMLElement
  readonly sampleAssetUrl?: string
  readonly envHdrUrl?: string
  readonly benchWoodTexUrl?: string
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
  readonly onWireHover?: (info: WireHoverInfo | null) => void
  readonly onNearbyTerminalsChange?: (badges: readonly NearbyTerminalBadge[]) => void
  readonly onGuideHintProjected?: (hint: ProjectedGuideWireHint | null) => void
  readonly onContextualTighten?: (evt: TerminalPickEvent) => void
  readonly onWireClick?: (wireId: string) => void
  readonly onWireDragStateChange?: (dragging: boolean) => void
  readonly onWireDragCommit?: (evt: { readonly fromKey: string; readonly toKey: string }) => void
  readonly onWireRewireCommit?: (evt: WireRewireCommitEvent) => void
  readonly onWireBendCommit?: (wireId: string, bendOffset: Vec3 | undefined) => void
  readonly onComponentClick?: (componentId: string, meta?: ComponentClickMeta) => void
  readonly onSwitchPressChange?: (componentId: string, pressed: boolean, shiftKey?: boolean) => void
  readonly onMotorBridgeClick?: (componentId: string) => void
  readonly onMotorBoxCoverClick?: (componentId: string) => void
  readonly onDeviceKnobDelta?: (componentId: string, deltaNorm: number, shiftKey?: boolean) => void
  readonly onComponentMoveCommit?: (evt: ComponentMoveCommitEvent) => void
  readonly onDeviceContextMenu?: (componentId: string, clientX: number, clientY: number) => void
  readonly onWireContextMenu?: (wireId: string, clientX: number, clientY: number) => void
  readonly onDoubleClickFocus?: (targetLabel: string) => void
  readonly onBenchMeterInteract?: (evt: BenchMeterInteractEvent) => void
  readonly onBenchMeterMoveCommit?: (meterId: BenchMeterId, position: Vec3) => void
  readonly onBenchProbeDrop?: (evt: { readonly color: 'red' | 'black'; readonly terminalKey: string | null }) => void
  readonly onClampWireDrop?: (wireId: string | null) => void
  readonly onTachoTargetMotor?: (motorId: string | null) => void
  readonly onAutomationControlPress?: (evt: AutomationDirectControlEvent) => void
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
  focusTerminalPair?(fromKey: string, toKey: string): void
  focusCabinetContent?(): void
  focusBenchOverview?(): void
  focusMotorBench?(): void
  focusBenchMeter?(meterId: BenchMeterId): void
  setStageBayMode?(mode: StageBayMode): void
  setCabinetBoardPreset?(preset: CabinetBoardPreset): void
  syncSceneLayout(
    components: readonly WorkbenchMountedVisual[],
    wires: readonly WireInstance[],
  ): Promise<void>
  syncWires(wires: readonly WireInstance[]): void
  forceRebuildWires?(wires: readonly WireInstance[]): void
  applySimulationSnapshot(snapshot: ViewportSimSnapshot): void
  applyAutomationSnapshot(snapshot: ViewportAutomationSnapshot | null): void
  setProbeMarkers(state: ProbeMarkerState): void
  syncBenchMeters?(input: BenchMetersSyncInput): void
  projectClientToBenchPosition?(meterId: BenchMeterId, clientX: number, clientY: number): Vec3 | null
  triggerDmmSparkAtTerminal?(terminalKeyStr: string | null): void
  setActiveTool?(tool: ViewportToolKind): void
  setMeterProbeActive?(active: boolean): void
  setLayoutArrangeMode?(enabled: boolean): void
  setDinPlacementPreview(spec: DinPlacementPreviewSpec | null): void
  updateDinDragClientPos?(clientX: number, clientY: number): boolean
  commitDinDragDrop?(clientX: number, clientY: number): DinRailPlaceEvent | null
  setHighlightedWire(wireId: string | null): void
  setSelectedWire?(wireId: string | null): void
  setDuctCoversOpen?(open: boolean): void
  setMotorTerminalNumbers?(visible: boolean): void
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
  readonly islandFrameColor: string
  readonly motorPadColor: string
  readonly floorLineColor: string
  readonly taskLightIntensity: number
  readonly backplaneShadowOpacity: number
  readonly shadowOpacity: number
}

const LIGHT_ROOM_PALETTE: RoomLightingPalette = {
  background: '#f4f5f7',
  exposure: 1.0,
  envIntensity: 0.64,
  ambientColor: '#ffffff',
  ambientIntensity: 0.28,
  hemiSky: '#ffffff',
  hemiGround: '#d8d5cf',
  hemiIntensity: 0.52,
  keyColor: '#fffdf8',
  keyIntensity: 1.50,
  fillColor: '#e8edf2',
  fillIntensity: 0.52,
  wallColor: '#f4f5f7',
  wainscotColor: '#e4e7eb',
  cabinetOuterColor: '#41505d',
  cabinetBezelColor: '#33404c',
  shelfColor: '#64748b',
  islandDeckColor: '#d2d9e0',
  islandFrameColor: '#41505d',
  motorPadColor: '#556370',
  floorLineColor: '#b8c4ce',
  taskLightIntensity: 0.30,
  backplaneShadowOpacity: 0.34,
  shadowOpacity: 0.26,
}

const DARK_ROOM_PALETTE: RoomLightingPalette = {
  background: '#14171c',
  // Calibrated exposure/key/env prevents white PA66 plastic (QF1/FU1/FU2) blowout while preserving >= 4.5:1 silkscreen legibility
  exposure: 0.94,
  envIntensity: 0.52,
  ambientColor: '#d4d4d8',
  ambientIntensity: 0.25,
  hemiSky: '#dce3ea',
  hemiGround: '#1a1e24',
  hemiIntensity: 0.44,
  keyColor: '#f8fafc',
  keyIntensity: 1.32,
  fillColor: '#94a3b8',
  fillIntensity: 0.44,
  wallColor: '#181c22',
  wainscotColor: '#242931',
  cabinetOuterColor: '#333e49',
  cabinetBezelColor: '#252c35',
  shelfColor: '#2d3741',
  islandDeckColor: '#2b333c',
  islandFrameColor: '#333e49',
  motorPadColor: '#27313b',
  floorLineColor: '#2f3e4c',
  taskLightIntensity: 0.22,
  backplaneShadowOpacity: 0.46,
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
  sprite.raycast = () => {}
  return sprite
}

interface MountedDeviceRuntime {
  readonly spec: WorkbenchMountedVisual
  readonly container: THREE.Group
  readonly asset: LoadedGlbAsset
  readonly localSize: THREE.Vector3
  readonly labelSprite: THREE.Sprite | null
  readonly faceplateMesh: THREE.Mesh | null
  readonly dinCarrierMesh: THREE.Mesh | null
  readonly powerMeterDisplay: PowerMeter3pDisplayHandle | null
  readonly cadEdgeMaterials: THREE.LineBasicMaterial[]
  readonly terminalPosts: Map<string, TerminalPostHandle>
  readonly terminalLight?: THREE.PointLight
  readonly pivotRest: Map<string, { pos: THREE.Vector3; rot: THREE.Euler }>
  readonly emitterMeshes: THREE.Mesh[]
  bridgeGroup: THREE.Group | null
  rotorAngle: number
}

interface WireMeshRuntime {
  readonly wire: WireInstance
  readonly mesh: THREE.Mesh
  readonly looseRings: THREE.Mesh[]
  readonly polyline: readonly Vec3[]
  readonly midpoint: THREE.Vector3
}

class WireTubePath extends THREE.CurvePath<THREE.Vector3> {
  override getPointAt(fraction: number, target = new THREE.Vector3()): THREE.Vector3 {
    const offset = fraction * this.curves.length
    const index = Math.min(Math.floor(offset), this.curves.length - 1)
    return this.curves[index]!.getPoint(offset - index, target)
  }

  override getTangentAt(fraction: number, target = new THREE.Vector3()): THREE.Vector3 {
    const offset = fraction * this.curves.length
    const index = Math.round(offset)
    if (index > 0 && index < this.curves.length && Math.abs(index - offset) < 1e-7) {
      const incoming = this.curves[index - 1]!.getTangent(1)
      this.curves[index]!.getTangent(0, target)
      if (incoming.dot(target) > -0.99999) target.add(incoming).normalize()
      return target
    }
    return this.curves[Math.min(Math.floor(offset), this.curves.length - 1)]!.getTangent(0, target)
  }

  override getSpacedPoints(divisions = this.curves.length): THREE.Vector3[] {
    if (!this.curves.length) return []
    return Array.from({ length: divisions + 1 }, (_, index) => this.getPointAt(index / divisions))
  }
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
  const benchLead = rawWaypoints.length > 1 && (rawWaypoints[0]![1] < 1.05 || rawWaypoints[rawWaypoints.length - 1]![1] < 1.05)
  const polyline = buildObstacleClearedWirePolyline(rawWaypoints, obstacles, {
    ignoreComponentIds: options.ignoreComponentIds,
    bevelRadiusM: benchLead ? 0.002 : undefined,
  })
  const curve = new WireTubePath()
  for (let index = 1; index < polyline.length; index++) {
    const start = new THREE.Vector3(...polyline[index - 1]!)
    const end = new THREE.Vector3(...polyline[index]!)
    const length = start.distanceTo(end)
    if (length < 1e-5) continue
    if (length > 0.012) {
      const afterStart = start.clone().lerp(end, 0.004 / length)
      const beforeEnd = end.clone().lerp(start, 0.004 / length)
      curve.add(new THREE.LineCurve3(start, afterStart))
      curve.add(new THREE.LineCurve3(afterStart, beforeEnd))
      curve.add(new THREE.LineCurve3(beforeEnd, end))
    } else {
      curve.add(new THREE.LineCurve3(start, end))
    }
  }
  return { polyline, curve, tubularSegments: curve.curves.length }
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
  type ActiveDragMode =
    | 'none'
    | 'right'
    | 'pan'
    | 'wire-drag'
    | 'wire-rewire'
    | 'wire-bend'
    | 'device-drag'
    | 'knob-drag'
    | 'probe-drag'
    | 'bench-meter-drag'
    | 'clamp-drag'
    | 'dmm-dial-drag'
    | 'dense-focus-guard'
  let dragMode: ActiveDragMode = 'none'
  let dragActivated = false
  let denseGuardComponentId: string | null = null
  let pendingOrbitDeltaAz = 0
  let pendingOrbitDeltaEl = 0
  let orbitVelSamples: { readonly t: number; readonly dAz: number; readonly dEl: number }[] = []
  let currentStageBayMode: StageBayMode = 'dual-bay'
  let pendingAutoFrameStageSceneId: string | null = null
  let userInteractedWithStageCamera = false
  let activeTool: ViewportToolKind = 'select'
  let meterProbeActive = false
  let layoutArrangeMode = false
  let pointerDownButton = -1
  let pointerDownX = 0
  let pointerDownY = 0
  let pointerMovedPx = 0
  let lastPointerX = 0
  let lastPointerY = 0
  let hoveredTerminal: TerminalHoverInfo | null = null
  let lastNearbyBadgesSig = ''
  let showMotorTerminalNumbers = false
  let pressedSwitchId: string | null = null
  let pressedSwitchShiftLatched = false
  let pressedAutoControl: { readonly controlId: string | null; readonly portId: string | null } | null = null
  let activeWireDragStartKey: string | null = null
  let wireDragNotified = false
  let activeRewireInfo: { readonly wireId: string; readonly end: 'from' | 'to'; readonly anchorKey: string } | null = null
  let activeBendWireId: string | null = null
  let activeBendOrigin: Vec3 = [0, 0, 0]
  let activeBendStartWorld = new THREE.Vector3()
  let activeBendCurrent: Vec3 | null = null
  let activeBendObstacles: DeviceObstacleBox[] = []
  let activeDmmDialDrag: {
    readonly startX: number
    readonly startAngle: number
    lastMode: DmmDialMode
  } | null = null
  let activeDeviceDrag: {
    readonly componentId: string
    readonly isBenchDevice: boolean
    readonly startPos: Vec3
    readonly widthM: number
    currentPos: Vec3
    currentRailId: string | null
    valid: boolean
  } | null = null
  let activeKnobDragCompId: string | null = null
  let activeProbeDragColor: 'red' | 'black' | null = null
  let activeBenchMeterDrag: {
    readonly meterId: BenchMeterId
    readonly startPos: Vec3
    currentPos: Vec3
  } | null = null
  let activeClampHoveredWireId: string | null = null
  let rafId = 0
  let lastTimeMs = performance.now()
  let lastTagEmitMs = 0
  let disposed = false

  let activeShadowFocusKind: 'cabinet' | 'motor' | 'island' | 'fps' = 'cabinet'
  let syncShadowFrustumRef: () => void = () => {}
  let syncBackdropModeRef: () => void = () => {}

  const enterWorkstationFocus = (
    target: WorkstationFocusTarget = DEFAULT_CABINET_FOCUS_TARGET,
  ): void => {
    cameraCtrl.enterFocus(target, { reducedMotion })
    if (target.orbitKind === 'island' || target.id.includes('island') || target.id.includes('automation')) {
      activeShadowFocusKind = 'island'
    } else if (target.id.includes('motor')) {
      activeShadowFocusKind = 'motor'
    } else {
      activeShadowFocusKind = 'cabinet'
    }
    syncShadowFrustumRef()
    syncBackdropModeRef()
    syncCameraTelemetry()
    syncFocusTelemetry()
  }

  const exitWorkstationFocus = (): void => {
    cameraCtrl.exitFocus({ reducedMotion })
    activeShadowFocusKind = 'fps'
    syncShadowFrustumRef()
    syncBackdropModeRef()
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
          designator: target.designator,
        })
        return
      }
      const focused = focusRing.getActiveItem()
      if (focused?.terminalId) {
        evt.preventDefault()
        const desig = focused.label.split(':')[0]?.trim() || undefined
        options.onContextualTighten?.({
          componentId: focused.componentId,
          terminalId: focused.terminalId,
          key: focused.id,
          designator: desig,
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
      focusTerminalPair: () => {},
      focusCabinetContent: () => {},
      focusBenchOverview: () => {},
      focusBenchMeter: () => {},
      setStageBayMode: () => {},
      syncSceneLayout: async () => {},
      syncWires: () => {},
      forceRebuildWires: () => {},
      applySimulationSnapshot: () => {},
      applyAutomationSnapshot: () => {},
      setProbeMarkers: () => {},
      syncBenchMeters: () => {},
      projectClientToBenchPosition: () => null,
      triggerDmmSparkAtTerminal: () => {},
      setActiveTool: (tool) => {
        activeTool = tool
      },
      setMeterProbeActive: (active) => {
        meterProbeActive = active
      },
      setLayoutArrangeMode: (enabled) => {
        layoutArrangeMode = enabled
      },
      setDinPlacementPreview: () => {},
      updateDinDragClientPos: () => false,
      commitDinDragDrop: () => null,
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
  renderer.toneMappingExposure = currentTheme === 'dark' ? DARK_ROOM_PALETTE.exposure : LIGHT_ROOM_PALETTE.exposure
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

  // Subtle overhead cabinet work-light wash with quadratic falloff (front-bright / backplane-soft depth)
  const cabinetTaskLight = new THREE.PointLight('#eef8ff', 0.28, 1.95, 2)
  cabinetTaskLight.position.set(0, 1.92, -1.72)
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

  // Shared industrial procedural textures & offline CC0 pale oak veneer map
  const benchMaxAniso = resolveSilkscreenAnisotropy(renderer.capabilities.getMaxAnisotropy())
  const floorTexLight = createEpoxyFloorTexture('light')
  const floorTexDark = createEpoxyFloorTexture('dark')
  const backplaneTexLight = createPerforatedBackplaneTexture('light')
  const backplaneTexDark = createPerforatedBackplaneTexture('dark')
  const fallbackOakTex = createFallbackOakVeneerTexture()
  let loadedOakTex: THREE.Texture | null = null
  const oakTexAbort = new AbortController()
  const contactShadowTex = createRadialContactShadowTexture()
  const backplaneShadowTex = createSoftBackplaneShadowTexture()
  const indicatorGlowTex = createIndicatorGlowTexture()
  const railTexLight = createDinRailTexture('light')
  const railTexDark = createDinRailTexture('dark')
  const ductTexLight = createSlottedDuctTexture('light')
  const ductTexDark = createSlottedDuctTexture('dark')
  const peStripeTex = createPeStripeTexture()
  const sharedTerminalAssets = createSharedTerminalPostAssets()

  // =========================================================================
  // 1. Clean Seamless Studio Cyclorama & FPS Architectural Workshop Shell (`DESIGN.md` §6.2)
  // =========================================================================
  const floorMaterial = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: floorTexLight,
    roughness: 0.72,
    metalness: 0.04,
  })
  const studioShadowFloorMat = new THREE.ShadowMaterial({
    color: '#0f172a',
    opacity: 0.14,
  })
  const floorPlane: THREE.Mesh<THREE.PlaneGeometry, THREE.Material> = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 20),
    studioShadowFloorMat as THREE.Material,
  )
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

  // Low-contrast subtle architectural floor zone line (replaces high-contrast black/yellow zebra strip)
  const floorLineMat = new THREE.MeshStandardMaterial({
    color: LIGHT_ROOM_PALETTE.floorLineColor,
    roughness: 0.88,
    metalness: 0.0,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  })
  const frontZoneStrip = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 0.022), floorLineMat)
  frontZoneStrip.rotation.x = -Math.PI / 2
  frontZoneStrip.position.set(1.22, 0.0015, -0.92)
  scene.add(frontZoneStrip)

  // =========================================================================
  // 2. Left Bay: `virtual`-family Precision Electrical & PLC Control Bench
  // =========================================================================
  const workstationGroup = new THREE.Group()
  workstationGroup.name = 'Workstation_CabinetMain'

  const backplaneMaterial = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: backplaneTexLight,
    roughness: 0.64,
    metalness: 0.12,
  })
  const backplane = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 1.10), backplaneMaterial)
  backplane.position.set(0, 1.425, -2.06)
  backplane.receiveShadow = true
  workstationGroup.add(backplane)

  // Compact basic-electrical hang-board assembly (`0.96×0.76 m` anodized-aluminum framed perforated panel)
  const compactBoardGroup = new THREE.Group()
  compactBoardGroup.name = 'CompactElectricalHangBoard'
  const compactBoardPlateMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: backplaneTexLight,
    roughness: 0.62,
    metalness: 0.10,
  })
  const compactBoardFrameMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    roughness: 0.34,
    metalness: 0.72,
  })
  const compactBoardW = 0.96
  const compactBoardH = 0.76
  const compactBoardCy = 1.41
  const compactBoardPlate = new THREE.Mesh(
    new THREE.PlaneGeometry(compactBoardW, compactBoardH),
    compactBoardPlateMat,
  )
  compactBoardPlate.position.set(0, compactBoardCy, -2.0582)
  compactBoardPlate.receiveShadow = true
  compactBoardGroup.add(compactBoardPlate)
  const frameT = 0.018
  const frameD = 0.012
  const topBar = new THREE.Mesh(
    new THREE.BoxGeometry(compactBoardW + frameT * 2, frameT, frameD),
    compactBoardFrameMat,
  )
  topBar.position.set(0, compactBoardCy + compactBoardH / 2 + frameT / 2, -2.054)
  topBar.castShadow = true
  const botBar = new THREE.Mesh(
    new THREE.BoxGeometry(compactBoardW + frameT * 2, frameT, frameD),
    compactBoardFrameMat,
  )
  botBar.position.set(0, compactBoardCy - compactBoardH / 2 - frameT / 2, -2.054)
  botBar.castShadow = true
  const leftBar = new THREE.Mesh(
    new THREE.BoxGeometry(frameT, compactBoardH, frameD),
    compactBoardFrameMat,
  )
  leftBar.position.set(-(compactBoardW / 2 + frameT / 2), compactBoardCy, -2.054)
  leftBar.castShadow = true
  const rightBar = new THREE.Mesh(
    new THREE.BoxGeometry(frameT, compactBoardH, frameD),
    compactBoardFrameMat,
  )
  rightBar.position.set(compactBoardW / 2 + frameT / 2, compactBoardCy, -2.054)
  rightBar.castShadow = true
  compactBoardGroup.add(topBar, botBar, leftBar, rightBar)
  compactBoardGroup.visible = false
  workstationGroup.add(compactBoardGroup)

  const cabinetBench = buildCabinetTrainingBench(currentTheme, fallbackOakTex, benchMaxAniso)
  workstationGroup.add(cabinetBench.group)

  // Soft radial contact shadow under electrical training bench + tabletop instrument/motor zones
  const benchShadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  })
  const benchShadow = new THREE.Mesh(new THREE.PlaneGeometry(2.26, 1.14), benchShadowMat)
  benchShadow.rotation.x = -Math.PI / 2
  benchShadow.position.set(0, 0.0018, -1.78)
  workstationGroup.add(benchShadow)

  const worktopShadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  })
  const motorWorktopShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.60, 0.40), worktopShadowMat)
  motorWorktopShadow.rotation.x = -Math.PI / 2
  motorWorktopShadow.position.set(0, 0.8516, -1.76)
  workstationGroup.add(motorWorktopShadow)

  // Real profiled hat-section DIN35 zinc-plated steel rails (dynamically sized for compact vs wide preset)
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
  const dinCarrierMat = new THREE.MeshStandardMaterial({
    color: '#2b3644',
    roughness: 0.62,
    metalness: 0.16,
  })
  const dinRailsGroup = new THREE.Group()
  dinRailsGroup.name = 'CabinetDin35Rails'
  workstationGroup.add(dinRailsGroup)

  let activeCabinetBoardPreset: CabinetBoardPreset = 'wide'
  let activeDinRails: readonly Din35RailSpec[] = DEFAULT_CABINET_DIN35_RAILS
  let activeCabinetDuctLayout: WireDuctLayout = DEFAULT_CABINET_DUCT_LAYOUT
  let ductCoversOpen = false

  const clearGroupMeshes = (grp: THREE.Group): void => {
    while (grp.children.length > 0) {
      const ch = grp.children[0]!
      grp.remove(ch)
      if (ch instanceof THREE.Mesh) ch.geometry.dispose()
    }
  }

  const rebuildDinRailsGeometry = (rails: readonly Din35RailSpec[]): void => {
    clearGroupMeshes(dinRailsGroup)
    for (const r of rails) {
      const len = Math.max(0.56, r.maxX - r.minX + 0.04)
      const cx = (r.minX + r.maxX) * 0.5
      const web = new THREE.Mesh(new THREE.BoxGeometry(len, 0.036, 0.014), railMaterial)
      web.position.set(cx, r.y, -2.048)
      web.castShadow = true
      web.receiveShadow = true
      const topLip = new THREE.Mesh(new THREE.BoxGeometry(len, 0.005, 0.018), railFlangeMat)
      topLip.position.set(cx, r.y + 0.0175, -2.046)
      const botLip = new THREE.Mesh(new THREE.BoxGeometry(len, 0.005, 0.018), railFlangeMat)
      botLip.position.set(cx, r.y - 0.0175, -2.046)
      dinRailsGroup.add(web, topLip, botLip)
    }
  }
  rebuildDinRailsGeometry(activeDinRails)

  // 3D Slotted PVC wire ducts: open U-channel backplate + slotted side walls + translucent/toggleable clip-on covers
  const ductMaterial = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: ductTexLight,
    roughness: 0.68,
    metalness: 0.02,
  })
  const ductBackMaterial = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.72,
    metalness: 0.02,
  })
  const ductCoverMaterial = new THREE.MeshStandardMaterial({
    color: '#dbe4ee',
    map: ductTexLight,
    roughness: 0.36,
    metalness: 0.02,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  })
  const ductBodyGroup = new THREE.Group()
  ductBodyGroup.name = 'CabinetPvcDuctBodies'
  const ductCoversGroup = new THREE.Group()
  ductCoversGroup.name = 'CabinetPvcDuctCovers'
  workstationGroup.add(ductBodyGroup, ductCoversGroup)

  const rebuildPvcDuctGeometry = (layout: WireDuctLayout): void => {
    clearGroupMeshes(ductBodyGroup)
    clearGroupMeshes(ductCoversGroup)
    const minX = Math.min(...layout.verticalRiserXs)
    const maxX = Math.max(...layout.verticalRiserXs)
    const minY = Math.min(...layout.horizontalDuctYs)
    const maxY = Math.max(...layout.horizontalDuctYs)
    const horizLen = Math.max(0.76, maxX - minX + 0.04)
    const horizCenterX = (minX + maxX) * 0.5
    const vertLen = Math.max(0.54, maxY - minY + 0.044)
    const vertCenterY = (minY + maxY) * 0.5

    // U-channel back floor at Z = -2.0545, slotted comb side walls spanning Z = -2.053..-2.020 (33 mm deep cavity)
    // Translucent snap-on lid at Z = -2.0192 (toggleable open via setDuctCoversOpen)
    for (const yPos of layout.horizontalDuctYs) {
      const floor = new THREE.Mesh(new THREE.BoxGeometry(horizLen, 0.044, 0.003), ductBackMaterial)
      floor.position.set(horizCenterX, yPos, -2.0545)
      floor.receiveShadow = true
      const topWall = new THREE.Mesh(new THREE.BoxGeometry(horizLen, 0.004, 0.034), ductMaterial)
      topWall.position.set(horizCenterX, yPos + 0.020, -2.037)
      topWall.castShadow = true
      topWall.receiveShadow = true
      const botWall = new THREE.Mesh(new THREE.BoxGeometry(horizLen, 0.004, 0.034), ductMaterial)
      botWall.position.set(horizCenterX, yPos - 0.020, -2.037)
      botWall.castShadow = true
      botWall.receiveShadow = true
      ductBodyGroup.add(floor, topWall, botWall)

      const cover = new THREE.Mesh(new THREE.PlaneGeometry(horizLen, 0.042), ductCoverMaterial)
      cover.position.set(horizCenterX, yPos, -2.019)
      cover.renderOrder = 2
      cover.raycast = () => {}
      ductCoversGroup.add(cover)
    }
    for (const xPos of [minX - 0.015, maxX + 0.015]) {
      const floor = new THREE.Mesh(new THREE.BoxGeometry(0.036, vertLen, 0.003), ductBackMaterial)
      floor.position.set(xPos, vertCenterY, -2.0545)
      const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.004, vertLen, 0.032), ductMaterial)
      leftWall.position.set(xPos - 0.016, vertCenterY, -2.037)
      leftWall.castShadow = true
      const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.004, vertLen, 0.032), ductMaterial)
      rightWall.position.set(xPos + 0.016, vertCenterY, -2.037)
      rightWall.castShadow = true
      ductBodyGroup.add(floor, leftWall, rightWall)

      const cover = new THREE.Mesh(new THREE.PlaneGeometry(0.034, vertLen), ductCoverMaterial)
      cover.position.set(xPos, vertCenterY, -2.0192)
      cover.renderOrder = 2
      cover.raycast = () => {}
      ductCoversGroup.add(cover)
    }
    ductCoversGroup.visible = !ductCoversOpen
  }
  rebuildPvcDuctGeometry(activeCabinetDuctLayout)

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

  // Right Bay: Matching `virtual`-family Precision Automation Process Island (`DESIGN.md` §6.2)
  // Top inset tooling deck surface strictly stays at world Y = 0.860m.
  const islandGroup = new THREE.Group()
  islandGroup.name = 'IndustrialProcessIsland'

  const islandBench = buildAutomationIslandBench(currentTheme, fallbackOakTex, benchMaxAniso)
  islandGroup.add(islandBench.group)

  // Async offline load of Poly Haven CC0 pale oak veneer map (zero external network)
  const benchWoodUrl = options.benchWoodTexUrl ?? `/${OFFLINE_BENCH_OAK_TEX_PATH}`
  void loadOfflineOakVeneerTexture(benchWoodUrl, benchMaxAniso, oakTexAbort.signal).then((tex) => {
    if (!tex) return
    if (disposed) {
      tex.dispose()
      return
    }
    loadedOakTex = tex
    cabinetBench.setWoodTexture(tex)
    islandBench.setWoodTexture(tex)
  })

  // Soft radial contact shadow under industrial process island
  const islandShadow = new THREE.Mesh(new THREE.PlaneGeometry(2.50, 1.56), benchShadowMat)
  islandShadow.rotation.x = -Math.PI / 2
  islandShadow.position.set(2.35, 0.0018, -1.59)
  islandGroup.add(islandShadow)

  let focusAutomationStageRef: () => void = () => {}
  const automationStage = new AutomationStageController({
    onStageAssetsReady: (readySceneId) => {
      if (pendingAutoFrameStageSceneId === readySceneId && !userInteractedWithStageCamera) {
        pendingAutoFrameStageSceneId = null
        focusAutomationStageRef()
      }
    },
  })
  islandGroup.add(automationStage.root)
  scene.add(islandGroup)

  /**
   * Tightens the 2048x2048 directional shadow frustum to the currently active workstation bay
   * & snaps the target onto the shadow texel grid so cabinet face shadows stay <= 1.0 mm/texel
   * (strictly <= 2.0 mm per DESIGN.md §6.2) with zero shimmer on view switches.
   */
  const updateTightShadowFrustum = (): void => {
    const mapRes = 2048
    const snapToTexel = (val: number, spanM: number): number => {
      const texel = spanM / mapRes
      return Math.round(val / texel) * texel
    }
    if (currentStageBayMode === 'cabinet-only' && activeShadowFocusKind !== 'fps') {
      if (activeShadowFocusKind === 'motor') {
        const halfW = 0.56
        const halfH = 0.52
        const tx = snapToTexel(0, halfW * 2)
        const ty = snapToTexel(0.96, halfH * 2)
        const tz = snapToTexel(-1.76, halfW * 2)
        keyLight.target.position.set(tx, ty, tz)
        keyLight.position.set(tx + 1.15, ty + 2.65, tz + 2.85)
        keyLight.shadow.camera.left = -halfW
        keyLight.shadow.camera.right = halfW
        keyLight.shadow.camera.top = halfH
        keyLight.shadow.camera.bottom = -halfH
        keyLight.shadow.camera.near = 0.5
        keyLight.shadow.camera.far = 9.0
      } else {
        // Full precision cabinet bench: 2.16m / 2048 = 1.05 mm/texel (<= 2mm gate!)
        const halfW = 1.08
        const halfH = 1.12
        const tx = snapToTexel(0, halfW * 2)
        const ty = snapToTexel(1.22, halfH * 2)
        const tz = snapToTexel(-1.82, halfW * 2)
        keyLight.target.position.set(tx, ty, tz)
        keyLight.position.set(tx + 1.45, ty + 2.95, tz + 3.75)
        keyLight.shadow.camera.left = -halfW
        keyLight.shadow.camera.right = halfW
        keyLight.shadow.camera.top = halfH
        keyLight.shadow.camera.bottom = -halfH
        keyLight.shadow.camera.near = 0.5
        keyLight.shadow.camera.far = 11.0
      }
    } else if (currentStageBayMode === 'island-only' && activeShadowFocusKind !== 'fps') {
      // Precision process island bench: 2.32m / 2048 = 1.13 mm/texel (<= 2mm gate!)
      const halfW = 1.16
      const halfH = 1.12
      const tx = snapToTexel(2.35, halfW * 2)
      const ty = snapToTexel(0.94, halfH * 2)
      const tz = snapToTexel(-1.59, halfW * 2)
      keyLight.target.position.set(tx, ty, tz)
      keyLight.position.set(tx + 1.55, ty + 3.30, tz + 3.25)
      keyLight.shadow.camera.left = -halfW
      keyLight.shadow.camera.right = halfW
      keyLight.shadow.camera.top = halfH
      keyLight.shadow.camera.bottom = -halfH
      keyLight.shadow.camera.near = 0.5
      keyLight.shadow.camera.far = 11.5
    } else {
      // Full dual-bay / FPS roam frustum
      const tx = snapToTexel(1.1, 5.6)
      const ty = snapToTexel(1.0, 4.2)
      const tz = snapToTexel(-1.7, 5.6)
      keyLight.target.position.set(tx, ty, tz)
      keyLight.position.set(tx + 1.3, ty + 3.4, tz + 4.5)
      keyLight.shadow.camera.left = -2.6
      keyLight.shadow.camera.right = 3.0
      keyLight.shadow.camera.top = 2.4
      keyLight.shadow.camera.bottom = -1.8
      keyLight.shadow.camera.near = 0.5
      keyLight.shadow.camera.far = 14.0
    }
    keyLight.target.updateMatrixWorld()
    keyLight.shadow.camera.updateProjectionMatrix()
  }
  syncShadowFrustumRef = updateTightShadowFrustum

  const applyStageBayMode = (mode: StageBayMode): void => {
    const modeChanged = currentStageBayMode !== mode
    currentStageBayMode = mode
    if (mode === 'cabinet-only') {
      workstationGroup.visible = true
      islandGroup.visible = false
      bridgeTrayGroup.visible = false
      cabinetTaskLight.visible = true
      frontZoneStrip.scale.set(1.75 / 4.4, 1, 1)
      frontZoneStrip.position.set(0, 0.0015, -1.28)
      rearWall.position.set(0, 2.55, -2.42)
      rearWainscot.position.set(0, 0.54, -2.41)
      floorPlane.position.set(0, -0.002, 0.2)
      floorGridLight.position.set(0, 0.0005, 0)
      floorGridDark.position.set(0, 0.0005, 0)
      updateTightShadowFrustum()
      cameraCtrl.setColliders([CABINET_BENCH_COLLIDER])
      if (modeChanged) {
        cameraCtrl.setSavedFpsPose({ position: [0, FPS_EYE_HEIGHT_M, 1.35], yaw: 0, pitch: -0.06 })
      }
    } else if (mode === 'island-only') {
      workstationGroup.visible = false
      islandGroup.visible = true
      bridgeTrayGroup.visible = false
      cabinetTaskLight.visible = false
      frontZoneStrip.scale.set(2.05 / 4.4, 1, 1)
      frontZoneStrip.position.set(2.35, 0.0015, -0.98)
      // Push rear workshop wall behind the 360° island orbit envelope so back-side orbit never clips wall
      rearWall.position.set(2.35, 2.55, -4.4)
      rearWainscot.position.set(2.35, 0.54, -4.38)
      floorPlane.position.set(2.35, -0.002, -1.55)
      floorGridLight.position.set(2.35, 0.0005, -1.55)
      floorGridDark.position.set(2.35, 0.0005, -1.55)
      updateTightShadowFrustum()
      cameraCtrl.setColliders([AUTOMATION_ISLAND_COLLIDER])
      if (modeChanged) {
        cameraCtrl.setSavedFpsPose({ position: [2.35, FPS_EYE_HEIGHT_M, 1.25], yaw: 0, pitch: -0.08 })
      }
    } else {
      workstationGroup.visible = true
      islandGroup.visible = true
      bridgeTrayGroup.visible = true
      cabinetTaskLight.visible = true
      frontZoneStrip.scale.set(1, 1, 1)
      frontZoneStrip.position.set(1.22, 0.0015, -0.92)
      rearWall.position.set(1.0, 2.55, -2.42)
      rearWainscot.position.set(1.0, 0.54, -2.41)
      floorPlane.position.set(1.0, -0.002, 0.2)
      floorGridLight.position.set(1.0, 0.0005, 0)
      floorGridDark.position.set(1.0, 0.0005, 0)
      updateTightShadowFrustum()
      cameraCtrl.setColliders(DEFAULT_WORKSTATION_COLLIDERS)
      if (modeChanged) {
        cameraCtrl.setSavedFpsPose({ position: [1.1, FPS_EYE_HEIGHT_M, 1.45], yaw: 0, pitch: -0.06 })
      }
    }
  }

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

  // Shared instanced soft contact shadow planes on cabinet backplane behind DIN components (+1 draw call total, zero SSAO)
  const MAX_INSTANCED_SHADOWS = 64
  const sharedUnitQuadGeo = new THREE.PlaneGeometry(1, 1)
  const backplaneContactShadowMat = new THREE.MeshBasicMaterial({
    map: backplaneShadowTex,
    transparent: true,
    opacity: LIGHT_ROOM_PALETTE.backplaneShadowOpacity,
    depthWrite: false,
  })
  const backplaneContactShadows = new THREE.InstancedMesh(
    sharedUnitQuadGeo,
    backplaneContactShadowMat,
    MAX_INSTANCED_SHADOWS,
  )
  backplaneContactShadows.name = 'BackplaneContactShadowsInstanced'
  backplaneContactShadows.count = 0
  backplaneContactShadows.visible = false
  backplaneContactShadows.renderOrder = 1
  backplaneContactShadows.frustumCulled = false
  backplaneContactShadows.raycast = () => {}
  workstationGroup.add(backplaneContactShadows)

  // Shared instanced additive glow billboards for ALL lit EMIT__* indicators & automation LEDs (0-1 draw call total, zero Bloom)
  const MAX_INSTANCED_GLOWS = 64
  const emitterGlowMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    map: indicatorGlowTex,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  })
  const emitterGlowInstanced = new THREE.InstancedMesh(
    sharedUnitQuadGeo,
    emitterGlowMat,
    MAX_INSTANCED_GLOWS,
  )
  emitterGlowInstanced.name = 'IndicatorGlowsInstanced'
  emitterGlowInstanced.count = 0
  emitterGlowInstanced.visible = false
  emitterGlowInstanced.renderOrder = 5
  emitterGlowInstanced.frustumCulled = false
  emitterGlowInstanced.raycast = () => {}
  scene.add(emitterGlowInstanced)

  const sharedEmitterOrbGeo = new THREE.SphereGeometry(0.0048, 12, 10)
  const tmpInstMatrix = new THREE.Matrix4()
  const tmpInstPos = new THREE.Vector3()
  const tmpInstScale = new THREE.Vector3()
  const tmpInstQuat = new THREE.Quaternion()
  const tmpGlowColor = new THREE.Color()
  const stageGlowScratch: Array<{
    readonly x: number
    readonly y: number
    readonly z: number
    readonly sizeM: number
    readonly color: THREE.Color
  }> = []

  const syncBackplaneContactShadows = (): void => {
    let idx = 0
    tmpInstQuat.identity()
    for (const rt of mountedDevices.values()) {
      if (idx >= MAX_INSTANCED_SHADOWS) break
      if (rt.spec.engineKind === 'MOTOR_3P') continue
      const p = rt.container.position
      if (p.z > -1.92) continue
      const padW = Math.max(0.028, rt.localSize.x * 1.32)
      const padH = Math.max(0.036, rt.localSize.y * 1.24)
      // Subtle downward-left offset opposite top-right studio key light
      tmpInstPos.set(p.x - 0.006, p.y - 0.009, -2.0582)
      tmpInstScale.set(padW, padH, 1)
      tmpInstMatrix.compose(tmpInstPos, tmpInstQuat, tmpInstScale)
      backplaneContactShadows.setMatrixAt(idx, tmpInstMatrix)
      idx += 1
    }
    backplaneContactShadows.count = idx
    backplaneContactShadows.visible = idx > 0
    if (idx > 0) backplaneContactShadows.instanceMatrix.needsUpdate = true
  }

  const focusHitTarget = backplane
  const islandHitTarget = islandBench.deckMesh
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

  let guideArcGroup: THREE.Group | null = null
  let lastGuideHintEmitMs = 0
  let lastGuideHintEmittedSig = ''
  let rubberBandMesh: THREE.Mesh | null = null

  // Probe & 3D neon voltage test pencil markers + Scheme B 3D Bench Instruments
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
  const neonVoltagePencil = createNeonVoltagePencilHandle()
  markersGroup.add(redProbeMesh, blackProbeMesh, neonVoltagePencil.group)

  const benchInstruments = new BenchInstrumentsController({
    maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
    reducedMotion,
  })
  workstationGroup.add(benchInstruments.root)
  let latestBenchMetersInput: BenchMetersSyncInput | null = null

  // Selected wire 3D manipulation handles (endpoint rewire spheres + midpoint routing handle)
  const wireHandleEndGeo = new THREE.SphereGeometry(0.0085, 14, 12)
  const wireHandleEndMat = new THREE.MeshBasicMaterial({ color: '#f59e0b' })
  const wireFromHandle = new THREE.Mesh(wireHandleEndGeo, wireHandleEndMat)
  wireFromHandle.visible = false
  wireFromHandle.userData.wireHandle = 'from'
  const wireToHandle = new THREE.Mesh(wireHandleEndGeo, wireHandleEndMat)
  wireToHandle.visible = false
  wireToHandle.userData.wireHandle = 'to'

  const wireMidHandleGeo = new THREE.OctahedronGeometry(0.0095, 0)
  const wireMidHandleMat = new THREE.MeshBasicMaterial({ color: '#06b6d4' })
  const wireMidHandle = new THREE.Mesh(wireMidHandleGeo, wireMidHandleMat)
  wireMidHandle.visible = false
  wireMidHandle.userData.wireHandle = 'mid'
  markersGroup.add(wireFromHandle, wireToHandle, wireMidHandle)

  // DIN35 / ESD Bench placement ghost preview (real GLB translucent clone + instant box fallback)
  const dinGhostMat = new THREE.MeshBasicMaterial({
    color: '#16a34a',
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  })
  const dinGhostBox = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.082, 0.068), dinGhostMat)
  dinGhostBox.visible = false
  const dinGhostGroup = new THREE.Group()
  dinGhostGroup.name = 'DinPlacementGhostGroup'
  dinGhostGroup.visible = false
  let dinGhostGlbAsset: LoadedGlbAsset | null = null
  let dinGhostLoadGen = 0
  let dinGhostAbort: AbortController | null = null
  markersGroup.add(dinGhostBox, dinGhostGroup)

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

  const syncBackdropMode = (): void => {
    const isFps = activeShadowFocusKind === 'fps'
    rearWall.visible = isFps
    rearWainscot.visible = isFps
    frontZoneStrip.visible = isFps
    floorGridLight.visible = isFps && currentTheme === 'light'
    floorGridDark.visible = isFps && currentTheme === 'dark'
    if (isFps) {
      floorMaterial.map = currentTheme === 'dark' ? floorTexDark : floorTexLight
      floorMaterial.needsUpdate = true
      floorPlane.material = floorMaterial
    } else {
      // Seamless infinite studio backdrop (shadow-only floor eliminates any harsh horizon edge)
      studioShadowFloorMat.color.set(currentTheme === 'dark' ? '#020617' : '#1e293b')
      studioShadowFloorMat.opacity = currentTheme === 'dark' ? 0.36 : 0.14
      floorPlane.material = studioShadowFloorMat
    }
  }
  syncBackdropModeRef = syncBackdropMode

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
    cabinetBench.applyTheme(theme)
    islandBench.applyTheme(theme)
    floorLineMat.color.set(p.floorLineColor)
    cabinetTaskLight.intensity = p.taskLightIntensity
    backplaneContactShadowMat.opacity = p.backplaneShadowOpacity
    benchShadowMat.opacity = p.shadowOpacity
    worktopShadowMat.opacity = theme === 'dark' ? 0.34 : 0.22
    backplaneMaterial.map = theme === 'dark' ? backplaneTexDark : backplaneTexLight
    backplaneMaterial.color.set(
      activeCabinetBoardPreset === 'compact'
        ? theme === 'dark'
          ? '#7b8794'
          : '#cbd5e1'
        : '#ffffff',
    )
    backplaneMaterial.needsUpdate = true
    compactBoardPlateMat.map = theme === 'dark' ? backplaneTexDark : backplaneTexLight
    compactBoardPlateMat.needsUpdate = true
    compactBoardFrameMat.color.set(theme === 'dark' ? '#64748b' : '#94a3b8')
    dinCarrierMat.color.set(theme === 'dark' ? '#253140' : '#334155')
    railMaterial.map = theme === 'dark' ? railTexDark : railTexLight
    railMaterial.needsUpdate = true
    ductMaterial.map = theme === 'dark' ? ductTexDark : ductTexLight
    ductMaterial.needsUpdate = true
    ductBackMaterial.color.set(theme === 'dark' ? '#2c3746' : '#cbd5e1')
    ductCoverMaterial.map = theme === 'dark' ? ductTexDark : ductTexLight
    ductCoverMaterial.color.set(theme === 'dark' ? '#334155' : '#dbe4ee')
    ductCoverMaterial.needsUpdate = true
    syncBackdropMode()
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
      roughness: 0.85,
      metalness: 0.0,
    })
    rubberBandMesh = new THREE.Mesh(geo, mat)
    rubberBandMesh.raycast = () => {}
    markersGroup.add(rubberBandMesh)
  }

  const disposeGuideArcGroup = (): void => {
    if (!guideArcGroup) return
    markersGroup.remove(guideArcGroup)
    guideArcGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose()
        if (obj.material instanceof THREE.Material) obj.material.dispose()
      }
    })
    guideArcGroup = null
  }

  const rebuildGuideHintVisuals = (): void => {
    disposeGuideArcGroup()
    if (!activeGuideHint) {
      guideStartRing.visible = false
      guideEndRing.visible = false
      if (lastGuideHintEmittedSig !== '') {
        lastGuideHintEmittedSig = ''
        options.onGuideHintProjected?.(null)
      }
      return
    }
    const fromPos = terminalWorldPos.get(activeGuideHint.fromKey)
    const toPos = terminalWorldPos.get(activeGuideHint.toKey)
    if (!fromPos || !toPos) {
      guideStartRing.visible = false
      guideEndRing.visible = false
      if (lastGuideHintEmittedSig !== '') {
        lastGuideHintEmittedSig = ''
        options.onGuideHintProjected?.(null)
      }
      return
    }
    const a = fromPos.clone().add(new THREE.Vector3(0, 0, 0.011))
    const b = toPos.clone().add(new THREE.Vector3(0, 0, 0.011))
    const dist = a.distanceTo(b)
    const mid = a.clone().lerp(b, 0.5)
    mid.z += Math.min(0.11, 0.032 + dist * 0.2)
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b)
    const arcLen = Math.max(0.02, curve.getLength())

    // Build crisp discrete dashed capsule segments along the curve (never a solid tube,
    // so an unwired step at 0/23 cannot be mistaken for an already-installed cyan wire).
    const group = new THREE.Group()
    const startColor = new THREE.Color('#00a8b5')
    const endColor = new THREE.Color('#f59e0b')
    const dashLen = 0.0085
    const gapLen = 0.0095
    const stride = dashLen + gapLen
    const upAxis = new THREE.Vector3(0, 1, 0)
    const segmentCount = Math.max(3, Math.floor((arcLen - 0.014) / stride))
    const marginT = Math.min(0.12, 0.008 / arcLen)

    for (let i = 0; i < segmentCount; i++) {
      const tMid = marginT + ((i + 0.5) / segmentCount) * (1 - marginT * 2)
      const p0 = curve.getPointAt(Math.max(0, tMid - (dashLen * 0.48) / arcLen))
      const p1 = curve.getPointAt(Math.min(1, tMid + (dashLen * 0.48) / arcLen))
      const dir = p1.clone().sub(p0)
      const segLen = dir.length()
      if (segLen < 0.001) continue
      const isLast = i === segmentCount - 1
      const geo = isLast
        ? new THREE.ConeGeometry(0.0034, Math.max(0.008, segLen * 1.15), 8)
        : new THREE.CylinderGeometry(0.0016, 0.0016, segLen, 6)
      const segColor = startColor.clone().lerp(endColor, tMid)
      const mat = new THREE.MeshBasicMaterial({
        color: segColor,
        transparent: true,
        opacity: isLast ? 0.92 : 0.72,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.copy(p0).lerp(p1, 0.5)
      mesh.quaternion.setFromUnitVectors(upAxis, dir.normalize())
      mesh.raycast = () => {}
      group.add(mesh)
    }

    guideArcGroup = group
    markersGroup.add(guideArcGroup)
  }

  const refreshTerminalScrewTightness = (): void => {
    const looseTerminals = new Set<string>()
    for (const w of currentWires) {
      if (!isWireEndpointTightened(w, 'from')) {
        looseTerminals.add(terminalKey(w.fromComponentId, w.fromTerminalId))
      }
      if (!isWireEndpointTightened(w, 'to')) {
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
      // Matte rubber insulation preset (`DESIGN.md` §6.1: roughness 0.85, metalness 0.00)
      roughness: 0.85,
      metalness: 0.0,
      transparent: dimmed,
      opacity: dimmed ? 0.18 : 1.0,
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
    if (rt.spec.engineKind !== 'MOTOR_3P') return

    const u1 = rt.asset.anchors.terminals.get('TERM__U1')
    const v1 = rt.asset.anchors.terminals.get('TERM__V1')
    const w1 = rt.asset.anchors.terminals.get('TERM__W1')
    const u2 = rt.asset.anchors.terminals.get('TERM__U2')
    const v2 = rt.asset.anchors.terminals.get('TERM__V2')
    const w2 = rt.asset.anchors.terminals.get('TERM__W2')
    if (!u1 || !v1 || !w1 || !u2 || !v2 || !w2) return

    const group = new THREE.Group()
    group.name = 'MotorBridgeBars'
    group.userData.motorBridgeComponentId = rt.spec.id

    // Invisible bridge-zone hit pad across the 6 motor studs so clicking works in Y / DELTA / NONE modes
    const toLocal = (obj: THREE.Object3D): THREE.Vector3 => {
      const v = new THREE.Vector3()
      obj.getWorldPosition(v)
      rt.container.worldToLocal(v)
      return v
    }
    const pts = [u1, v1, w1, u2, v2, w2].map(toLocal)
    const center = new THREE.Vector3()
    for (const p of pts) center.add(p)
    center.divideScalar(pts.length)
    const hitPad = new THREE.Mesh(
      new THREE.BoxGeometry(0.056, 0.012, 0.044),
      new THREE.MeshBasicMaterial({ visible: false }),
    )
    hitPad.position.copy(center)
    hitPad.position.y += 0.004
    hitPad.userData.motorBridgeComponentId = rt.spec.id
    group.add(hitPad)

    if (mode && mode !== 'NONE') {
      const copperMat = new THREE.MeshStandardMaterial({
        color: '#d97706',
        roughness: 0.24,
        metalness: 0.90,
      })

      const addBar = (aObj: THREE.Object3D, bObj: THREE.Object3D): void => {
        const a = toLocal(aObj)
        const b = toLocal(bObj)
        const dir = b.clone().sub(a)
        const len = Math.max(0.008, dir.length())
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.003, len + 0.005), copperMat.clone())
        bar.position.copy(a).add(b).multiplyScalar(0.5)
        bar.position.y += 0.0035
        bar.lookAt(rt.container.localToWorld(b.clone()))
        bar.userData.motorBridgeComponentId = rt.spec.id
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
    }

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

  const resolveMotorShaftWorldPos = (motorId: string | null): Vec3 | null => {
    if (!motorId) return null
    const rt = mountedDevices.get(motorId)
    if (!rt) return null
    const rotor = rt.asset.anchors.pivots.get('PIVOT__ROTOR')
    const out = new THREE.Vector3()
    if (rotor) {
      rotor.updateWorldMatrix(true, false)
      const box = new THREE.Box3().setFromObject(rotor)
      if (!box.isEmpty()) {
        box.getCenter(out)
        // Aim at the protruding drive-end shaft face (+X side of motor)
        out.x = box.max.x
        return [out.x, out.y, out.z]
      }
      rotor.getWorldPosition(out)
    } else {
      const box = new THREE.Box3().setFromObject(rt.container)
      if (!box.isEmpty()) {
        box.getCenter(out)
        out.x = box.max.x
        return [out.x, out.y, out.z]
      }
      rt.container.getWorldPosition(out)
      out.y += 0.12
    }
    return [out.x, out.y, out.z]
  }

  const resolveWireMidpointWorldPos = (wireId: string | null): Vec3 | null => {
    if (!wireId) return null
    const wr = wireRuntimes.find((r) => r.wire.id === wireId)
    if (!wr) return null
    return [wr.midpoint.x, wr.midpoint.y, wr.midpoint.z]
  }

  const syncBenchInstrumentsResolved = (jawOpenOverride?: number): void => {
    if (!latestBenchMetersInput) return
    const inp = latestBenchMetersInput
    const redVec = inp.dmm.redTerminalKey ? terminalWorldPos.get(inp.dmm.redTerminalKey) : undefined
    const blkVec = inp.dmm.blackTerminalKey ? terminalWorldPos.get(inp.dmm.blackTerminalKey) : undefined
    const dmmPos =
      activeBenchMeterDrag?.meterId === 'dmm'
        ? activeBenchMeterDrag.currentPos
        : inp.dmm.position ?? DEFAULT_BENCH_METER_POSITIONS.dmm
    const clampPos =
      activeBenchMeterDrag?.meterId === 'clamp'
        ? activeBenchMeterDrag.currentPos
        : inp.clamp.position ?? DEFAULT_BENCH_METER_POSITIONS.clamp
    const tachoPos =
      activeBenchMeterDrag?.meterId === 'tacho'
        ? activeBenchMeterDrag.currentPos
        : inp.tacho.position ?? DEFAULT_BENCH_METER_POSITIONS.tacho

    benchInstruments.syncState({
      activeMeterId: inp.activeMeterId,
      dmm: {
        deployed: inp.dmm.deployed,
        position: dmmPos,
        mode: inp.dmm.mode,
        redJack: inp.dmm.redJack,
        blackJack: inp.dmm.blackJack,
        readingText: inp.dmm.readingText,
        unitText: inp.dmm.unitText,
        fuseBlown: inp.dmm.fuseBlown,
        jackError: inp.dmm.jackError,
        continuityBeep: inp.dmm.continuityBeep,
        displayHold: inp.dmm.displayHold,
        relActive: inp.dmm.relActive,
        relRefText: inp.dmm.relRefText,
        redTerminalPos: redVec ? [redVec.x, redVec.y, redVec.z] : null,
        blackTerminalPos: blkVec ? [blkVec.x, blkVec.y, blkVec.z] : null,
      },
      clamp: {
        deployed: inp.clamp.deployed,
        position: clampPos,
        currentA: inp.clamp.currentA,
        displayText: inp.clamp.displayText,
        displayHold: inp.clamp.displayHold,
        relActive: inp.clamp.relActive,
        clampedWireId: inp.clamp.clampedWireId,
        clampedPoint:
          dragMode === 'clamp-drag'
            ? null
            : resolveWireMidpointWorldPos(inp.clamp.clampedWireId),
        jawOpen01: jawOpenOverride ?? (dragMode === 'clamp-drag' ? (activeClampHoveredWireId ? 0.95 : 0.45) : 0),
      },
      tacho: {
        deployed: inp.tacho.deployed,
        position: tachoPos,
        rpm: inp.tacho.rpm,
        displayHold: inp.tacho.displayHold,
        displayMotorLabel: inp.tacho.displayMotorLabel,
        targetMotorId: inp.tacho.targetMotorId,
        targetShaftPos: resolveMotorShaftWorldPos(inp.tacho.targetMotorId),
      },
    })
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
    const use3dBenchDmm = Boolean(latestBenchMetersInput?.dmm.deployed)
    place(redProbeMesh, probeState.redTerminalKey, !use3dBenchDmm)
    place(blackProbeMesh, probeState.blackTerminalKey, !use3dBenchDmm)
    place(neonVoltagePencil.group, probeState.voltageProbeTerminalKey, true)
    neonVoltagePencil.setLit(probeState.voltageProbeLit)
    syncBenchInstrumentsResolved()
  }

  const refreshSelectedWireHandles = (): void => {
    const sel = selectedWireId ? wireRuntimes.find((r) => r.wire.id === selectedWireId) : null
    if (!sel || cameraCtrl.getState().mode !== 'focus' || sel.polyline.length < 2) {
      wireFromHandle.visible = false
      wireToHandle.visible = false
      wireMidHandle.visible = false
      return
    }
    const first = sel.polyline[0]!
    const last = sel.polyline[sel.polyline.length - 1]!
    wireFromHandle.visible = true
    wireFromHandle.position.set(first[0], first[1], first[2] + 0.008)
    wireToHandle.visible = true
    wireToHandle.position.set(last[0], last[1], last[2] + 0.008)
    wireMidHandle.visible = true
    wireMidHandle.position.set(sel.midpoint.x, sel.midpoint.y, sel.midpoint.z + 0.010)
  }

  let hoveredWireId: string | null = null
  let lastEmittedWireHoverSig = ''
  const emitWireHover = (info: WireHoverInfo | null): void => {
    const sig = info
      ? `${info.wireId}|${info.fromVisible}:${Math.round(info.fromScreenX)},${Math.round(info.fromScreenY)}|${info.toVisible}:${Math.round(info.toScreenX)},${Math.round(info.toScreenY)}`
      : ''
    if (sig === lastEmittedWireHoverSig) return
    lastEmittedWireHoverSig = sig
    options.onWireHover?.(info)
  }

  const clearWireHover = (): void => {
    const changed = hoveredWireId !== null
    hoveredWireId = null
    emitWireHover(null)
    if (changed) applyWireEmissives()
  }

  const projectHoveredWire = (): void => {
    if (!hoveredWireId) return
    const wire = wireRuntimes.find((entry) => entry.wire.id === hoveredWireId)?.wire
    if (!wire || !workstationGroup.visible) return clearWireHover()
    const point = (componentId: string, terminalId: string) => {
      const key = terminalKey(componentId, terminalId)
      const projected = terminalWorldPos.get(key)?.clone().project(threeCamera)
      return {
        label: `${terminalMetaMap.get(key)?.designator ?? componentId.toUpperCase()}:${terminalId}`,
        screenX: ((projected?.x ?? 0) + 1) * 0.5 * container.clientWidth,
        screenY: (1 - (projected?.y ?? 0)) * 0.5 * container.clientHeight,
        visible: Boolean(projected && Math.max(Math.abs(projected.x), Math.abs(projected.y), Math.abs(projected.z)) <= 1),
      }
    }
    const from = point(wire.fromComponentId, wire.fromTerminalId)
    const to = point(wire.toComponentId, wire.toTerminalId)
    emitWireHover({
      wireId: wire.id, wireNumber: wire.labelTube,
      fromLabel: from.label, fromScreenX: from.screenX, fromScreenY: from.screenY, fromVisible: from.visible,
      toLabel: to.label, toScreenX: to.screenX, toScreenY: to.screenY, toVisible: to.visible,
    })
  }

  const applyWireEmissives = (): void => {
    const overSet = new Set(latestSnapshot.overcurrentWireIds ?? [])
    const energizedSet = new Set(latestSnapshot.energizedWireIds ?? [])
    const focusTermKey = hoveredTerminal?.key ?? null
    const focusActive = Boolean(selectedWireId || highlightedWireId || hoveredWireId || focusTermKey)

    for (const wr of wireRuntimes) {
      const isOver = overSet.has(wr.wire.id)
      const isWrong = wrongWireIdSet.has(wr.wire.id)
      const isSelected = selectedWireId === wr.wire.id
      const isHi = highlightedWireId === wr.wire.id || hoveredWireId === wr.wire.id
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

  const allocatedBaseWaypointsByWireId = new Map<string, readonly Vec3[]>()

  const resolveMotorCableGlands = (): Map<string, Vec3> => {
    const glands = new Map<string, Vec3>()
    for (const [componentId, rt] of mountedDevices) {
      const gland = rt.asset.root.getObjectByName('ANCHOR__CABLE_GLAND')
      if (gland) {
        const wPos = new THREE.Vector3()
        gland.getWorldPosition(wPos)
        glands.set(componentId, [wPos.x, wPos.y, wPos.z])
      }
    }
    return glands
  }

  const buildWireRuntimeEntry = (
    wire: WireInstance,
    baseWaypoints: readonly Vec3[],
    deviceObstacles: readonly DeviceObstacleBox[],
  ): (typeof wireRuntimes)[number] | null => {
    const fromKey = terminalKey(wire.fromComponentId, wire.fromTerminalId)
    const toKey = terminalKey(wire.toComponentId, wire.toTerminalId)
    const fromVec = terminalWorldPos.get(fromKey)
    const toVec = terminalWorldPos.get(toKey)
    if (!fromVec || !toVec) return null

    const fromTuple: Vec3 = [fromVec.x, fromVec.y, fromVec.z + (fromVec.y < 1.05 ? 0.002 : 0.0045)]
    const toTuple: Vec3 = [toVec.x, toVec.y, toVec.z + (toVec.y < 1.05 ? 0.002 : 0.0045)]
    const endpointIds = [wire.fromComponentId, wire.toComponentId]

    let waypoints: Vec3[] = baseWaypoints.map((p) => [p[0], p[1], p[2]] as Vec3)
    if (waypoints.length < 2) return null
    const bend =
      activeBendWireId === wire.id && activeBendCurrent ? activeBendCurrent : wire.bendOffset
    if (bend && (Math.abs(bend[0]) > 1e-4 || Math.abs(bend[1]) > 1e-4 || Math.abs(bend[2]) > 1e-4)) {
      if (waypoints.length === 2) {
        const a = waypoints[0]!
        const b = waypoints[1]!
        waypoints = [
          a,
          [(a[0] + b[0]) * 0.5 + bend[0], (a[1] + b[1]) * 0.5 + bend[1], Math.max(a[2], b[2]) + 0.016 + bend[2]],
          b,
        ]
      } else {
        const n = waypoints.length
        waypoints = waypoints.map((pt, pIdx) => {
          if (pIdx === 0 || pIdx === n - 1) return pt
          const u = pIdx / (n - 1)
          const weight = Math.sin(u * Math.PI)
          return [
            pt[0] + bend[0] * weight,
            pt[1] + bend[1] * weight,
            pt[2] + bend[2] * weight + 0.008 * weight,
          ] as Vec3
        })
      }
    }

    const { polyline, curve: safeCurve, tubularSegments } = buildSafeWireTubeCurve(
      waypoints,
      deviceObstacles,
      { ignoreComponentIds: endpointIds },
    )
    if (safeCurve.curves.length === 0) return null
    const midpoint = safeCurve.getPoint(0.5)
    const radius = getWireRadiusMeters(wire.crossSectionMm2)
    const geo = new THREE.TubeGeometry(safeCurve, tubularSegments, radius, 8, false)
    const mat = getSharedWireMaterial(wire.color, 'base', false)

    const mesh = new THREE.Mesh(geo, mat)
    mesh.userData.wireId = wire.id
    mesh.castShadow = false
    mesh.receiveShadow = false
    wiresGroup.add(mesh)

    const looseRings: THREE.Mesh[] = []
    if (!isWireEndpointTightened(wire, 'from')) {
      const ring = new THREE.Mesh(sharedLooseRingGeo, sharedLooseRingMat)
      ring.position.set(fromTuple[0], fromTuple[1], fromTuple[2] + 0.003)
      wiresGroup.add(ring)
      looseRings.push(ring)
    }
    if (!isWireEndpointTightened(wire, 'to')) {
      const ring = new THREE.Mesh(sharedLooseRingGeo, sharedLooseRingMat)
      ring.position.set(toTuple[0], toTuple[1], toTuple[2] + 0.003)
      wiresGroup.add(ring)
      looseRings.push(ring)
    }

    return { wire, mesh, looseRings, polyline, midpoint }
  }

  /** Fast single-wire mesh update during midpoint bendOffset drag (avoids rebuilding the entire cabinet). */
  const updateSingleWireBendPreview = (wireId: string): void => {
    const rtIdx = wireRuntimes.findIndex((r) => r.wire.id === wireId)
    if (rtIdx < 0) return
    const prev = wireRuntimes[rtIdx]!
    const baseWaypoints = allocatedBaseWaypointsByWireId.get(wireId) ?? prev.polyline
    wiresGroup.remove(prev.mesh)
    prev.mesh.geometry.dispose()
    for (const ring of prev.looseRings) {
      wiresGroup.remove(ring)
    }
    const nextEntry = buildWireRuntimeEntry(
      prev.wire,
      baseWaypoints,
      activeBendObstacles,
    )
    if (nextEntry) {
      wireRuntimes[rtIdx] = nextEntry
      applyWireEmissives()
      refreshSelectedWireHandles()
    }
  }

  const rebuildWireMeshes = (wires: readonly WireInstance[]): void => {
    currentWires = wires
    clearWireMeshes()
    allocatedBaseWaypointsByWireId.clear()

    const deviceObstacles = collectDeviceObstacleBoxes()
    const termTupleMap = new Map<string, Vec3>()
    for (const [k, v] of terminalWorldPos.entries()) {
      termTupleMap.set(k, [v.x, v.y, v.z])
    }
    const allocatedRoutes = allocateCabinetWireRoutes({
      wires,
      terminalPositions: termTupleMap,
      obstacles: deviceObstacles,
      layout: activeCabinetDuctLayout,
      cableGlands: resolveMotorCableGlands(),
    })

    for (const alloc of allocatedRoutes) {
      allocatedBaseWaypointsByWireId.set(alloc.wire.id, alloc.waypoints)
      const entry = buildWireRuntimeEntry(alloc.wire, alloc.waypoints, deviceObstacles)
      if (entry) wireRuntimes.push(entry)
    }

    refreshTerminalScrewTightness()
    applyWireEmissives()
    refreshSelectedWireHandles()
    syncBenchInstrumentsResolved()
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
    if (rt.dinCarrierMesh) {
      rt.dinCarrierMesh.geometry.dispose()
    }
    rt.powerMeterDisplay?.dispose()
    for (const edgeMat of rt.cadEdgeMaterials) {
      edgeMat.dispose()
    }
    rt.asset.root.traverse((o) => {
      if (o instanceof THREE.LineSegments) {
        o.geometry.dispose()
      }
    })
    for (const em of rt.emitterMeshes) {
      if (em.geometry !== sharedEmitterOrbGeo) em.geometry.dispose()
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
          if (spec.automationControlId) {
            devContainer.userData.automationControlId = spec.automationControlId
          }
          if (spec.automationPortId) {
            devContainer.userData.automationPortId = spec.automationPortId
          }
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
          let terminalLight: THREE.PointLight | undefined
          if (spec.engineKind === 'MOTOR_3P') {
            terminalLight = new THREE.PointLight('#fff6e6', 0.036, 0.23, 2)
            terminalLight.position.set(-0.036, 0.255, 0.018)
            terminalLight.visible = false
            devContainer.add(terminalLight)
          }

          // Mount crisp industrial faceplate silkscreen decal on rectangular DIN housings
          // or live 3-line red DSEG7 screen for POWER_METER_3P
          const gpuMaxAnisotropy = renderer.capabilities.getMaxAnisotropy()
          let faceplateMesh: THREE.Mesh | null = null
          let powerMeterDisplay: PowerMeter3pDisplayHandle | null = null
          if (spec.engineKind === 'POWER_METER_3P') {
            powerMeterDisplay = createPowerMeter3pDisplayHandle(gpuMaxAnisotropy)
            if (powerMeterDisplay) {
              powerMeterDisplay.mesh.position.set(0, 0.002, size.z + 0.0018)
              powerMeterDisplay.mesh.userData.componentId = spec.id
              devContainer.add(powerMeterDisplay.mesh)
            }
          } else {
            faceplateMesh = createDeviceFaceplateMesh({
              designator: spec.designator,
              engineKind: spec.engineKind,
              catalogId: spec.catalogId,
              widthM: size.x,
              heightM: size.y,
              maxAnisotropy: gpuMaxAnisotropy,
            })
            if (faceplateMesh) {
              const fpY = size.y * 0.14
              const plateW = Math.min(size.x * 0.84, 0.092)
              const plateH = Math.min(size.y * 0.34, 0.044)
              // Sample a 5x3 grid across the faceplate footprint along -Z so sloped/protruding housings
              // (e.g. PWR flat boss vs QF1 curved pole shoulders) stay flush without geometry poke-through
              devContainer.updateMatrixWorld(true)
              const fpRay = new THREE.Raycaster()
              const dirWorld = new THREE.Vector3(0, 0, -1)
                .applyQuaternion(devContainer.quaternion)
                .normalize()
              let measuredFrontLocalZ: number | null = null
              const sampleXs = [-0.44, -0.22, 0, 0.22, 0.44]
              const sampleYs = [-0.4, 0, 0.4]
              for (const sy of sampleYs) {
                for (const sx of sampleXs) {
                  const originWorld = devContainer.localToWorld(
                    new THREE.Vector3(sx * plateW, fpY + sy * plateH, size.z + 0.05),
                  )
                  fpRay.set(originWorld, dirWorld)
                  const hits = fpRay.intersectObject(asset.root, true)
                  if (hits.length > 0) {
                    const localHit = devContainer.worldToLocal(hits[0]!.point.clone())
                    if (localHit.z > size.z * 0.35) {
                      measuredFrontLocalZ =
                        measuredFrontLocalZ === null
                          ? localHit.z
                          : Math.max(measuredFrontLocalZ, localHit.z)
                    }
                  }
                }
              }
              const flushZ = (measuredFrontLocalZ ?? size.z) + 0.0007
              faceplateMesh.position.set(0, fpY, flushZ)
              faceplateMesh.userData.componentId = spec.id
              devContainer.add(faceplateMesh)
            }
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

          // Add standard modular DIN35 rail-mount carrier housing behind push-buttons & indicator lamps
          // so lower-rail operator controls sit flush on the DIN35 rail (strictly behind terminals at z <= 20 mm)
          let dinCarrierMesh: THREE.Mesh | null = null
          if (spec.engineKind === 'PUSH_BUTTON' || spec.engineKind === 'INDICATOR_LAMP') {
            const cw = Math.max(spec.engineKind === 'PUSH_BUTTON' ? 0.044 : 0.036, size.x * 0.96)
            const ch = Math.max(0.064, size.y * 1.18)
            const cd = spec.engineKind === 'PUSH_BUTTON' ? 0.018 : 0.020
            dinCarrierMesh = new THREE.Mesh(new THREE.BoxGeometry(cw, ch, cd), dinCarrierMat)
            dinCarrierMesh.name = `DinCarrier_${spec.id}`
            dinCarrierMesh.position.set(0, 0, cd * 0.5 + 0.0005)
            dinCarrierMesh.castShadow = true
            dinCarrierMesh.receiveShadow = true
            dinCarrierMesh.userData.componentId = spec.id
            devContainer.add(dinCarrierMesh)
          }

          // Mount physical 3D nickel-plated recessed screw-clamp terminal posts on every TERM__*
          const terminalPosts = new Map<string, TerminalPostHandle>()
          for (const [anchorName, termNode] of asset.anchors.terminals.entries()) {
            const termId = anchorName.replace(/^TERM__/, '')
            const post = createTerminalPostInstance(sharedTerminalAssets)
            if (spec.engineKind === 'MOTOR_3P') {
              // Top-mounted porcelain motor terminal studs point vertically upward (+Y)
              post.group.rotation.x = -Math.PI / 2
            }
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
              sharedEmitterOrbGeo,
              new THREE.MeshStandardMaterial({
                color: '#1e293b',
                roughness: 0.30,
                metalness: 0.0,
                emissive: '#000000',
                emissiveIntensity: 0,
              }),
            )
            emitNode.add(orb)
            emitterMeshes.push(orb)
          }

          devicesGroup.add(devContainer)
          const rt: MountedDeviceRuntime = {
            spec,
            container: devContainer,
            asset,
            localSize: size.clone(),
            labelSprite,
            faceplateMesh,
            dinCarrierMesh,
            powerMeterDisplay,
            cadEdgeMaterials,
            terminalPosts,
            terminalLight,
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
    syncBackplaneContactShadows()
    updateTightShadowFrustum()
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
    let glowCount = 0
    let updatedCabinetVoltages = false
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
          if (rt.terminalLight) rt.terminalLight.visible = open
          if (rt.labelSprite) {
            if (open) rt.labelSprite.position.set(-0.078, 0.109, 0.014)
            else rt.labelSprite.position.set(0, rt.localSize.y + 0.025, 0.045)
          }
          // When opened, smoothly remove cover and lay it neatly flat on the pale oak benchtop beside the motor
          const targetX = rest.pos.x - (open && rt.container.position.x < -0.15 ? 0.13 : 0)
          const targetY = rest.pos.y + (open ? -0.188 : 0)
          const targetZ = rest.pos.z + (open ? 0.255 : 0)
          const targetRotY = rest.rot.y + (open ? 0.12 : 0)
          const alpha = reducedMotion ? 1 : Math.min(1, Math.max(0.08, dtSec * 14))
          pNode.position.x += (targetX - pNode.position.x) * alpha
          pNode.position.y += (targetY - pNode.position.y) * alpha
          pNode.position.z += (targetZ - pNode.position.z) * alpha
          pNode.rotation.x = rest.rot.x
          pNode.rotation.y += (targetRotY - pNode.rotation.y) * alpha
          pNode.rotation.z = rest.rot.z
        }
      }

      for (const em of rt.emitterMeshes) {
        if (!(em.material instanceof THREE.MeshStandardMaterial)) continue
        let litHex: string | null = null
        if (st?.tripped) {
          litHex = '#ef4444'
        } else if (st?.lampLit || (st?.armaturePos ?? 0) > 0.5 || st?.energized) {
          litHex = '#22c55e'
        }
        if (litHex) {
          em.material.color.set(litHex)
          em.material.emissive.set(litHex)
          em.material.emissiveIntensity = 1.45
          if (workstationGroup.visible && glowCount < MAX_INSTANCED_GLOWS) {
            em.getWorldPosition(tmpInstPos)
            // Pull billboard 1.5mm toward camera so it never clips into the LED lens dome
            tmpInstPos.z += 0.0025
            tmpInstScale.set(0.028, 0.028, 1)
            tmpInstMatrix.compose(tmpInstPos, threeCamera.quaternion, tmpInstScale)
            emitterGlowInstanced.setMatrixAt(glowCount, tmpInstMatrix)
            tmpGlowColor.set(litHex)
            emitterGlowInstanced.setColorAt(glowCount, tmpGlowColor)
            glowCount += 1
          }
        } else {
          em.material.color.set('#1e293b')
          em.material.emissive.set('#000000')
          em.material.emissiveIntensity = 0
        }
      }

      if (rt.powerMeterDisplay && st?.powerMeterVoltages) {
        rt.powerMeterDisplay.update(
          st.powerMeterVoltages.uabV,
          st.powerMeterVoltages.ubcV,
          st.powerMeterVoltages.ucaV,
          st.powerMeterVoltages.powered,
        )
        cabinetBench.updateVoltages(st.powerMeterVoltages)
        updatedCabinetVoltages = true
      } else if (st?.powerMeterVoltages) {
        cabinetBench.updateVoltages(st.powerMeterVoltages)
        updatedCabinetVoltages = true
      }
    }
    if (!updatedCabinetVoltages && latestSnapshot.mainSupplyVoltages) {
      cabinetBench.updateVoltages(latestSnapshot.mainSupplyVoltages)
    }

    // Batch any active automation-stage LED / traffic-lamp glows into the exact same single draw call
    stageGlowScratch.length = 0
    if (islandGroup.visible) {
      automationStage.collectLitIndicatorGlows(stageGlowScratch, tmpInstPos)
      for (const g of stageGlowScratch) {
        if (glowCount >= MAX_INSTANCED_GLOWS) break
        tmpInstPos.set(g.x, g.y, g.z)
        tmpInstScale.set(g.sizeM, g.sizeM, 1)
        tmpInstMatrix.compose(tmpInstPos, threeCamera.quaternion, tmpInstScale)
        emitterGlowInstanced.setMatrixAt(glowCount, tmpInstMatrix)
        emitterGlowInstanced.setColorAt(glowCount, g.color)
        glowCount += 1
      }
    }

    emitterGlowInstanced.count = glowCount
    emitterGlowInstanced.visible = glowCount > 0
    if (glowCount > 0) {
      emitterGlowInstanced.instanceMatrix.needsUpdate = true
      if (emitterGlowInstanced.instanceColor) emitterGlowInstanced.instanceColor.needsUpdate = true
    }
  }

  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const cabinetPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 2.04)
  const planeHit = new THREE.Vector3()

  const getExistingDinSpans = (): Din35MountedSpan[] => {
    const spans: Din35MountedSpan[] = []
    for (const rt of mountedDevices.values()) {
      for (const rail of activeDinRails) {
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
      if (k1 === key) {
        wireCount += 1
        if (!isWireEndpointTightened(w, 'from')) hasUnfastenedWire = true
      }
      if (k2 === key) {
        wireCount += 1
        if (!isWireEndpointTightened(w, 'to')) hasUnfastenedWire = true
      }
    }
    return { wireCount, hasUnfastenedWire }
  }

  const occlusionRaycaster = new THREE.Raycaster()
  occlusionRaycaster.camera = threeCamera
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

  const isMotorBoxClosed = (componentId: string): boolean =>
    mountedDevices.get(componentId)?.spec.engineKind === 'MOTOR_3P' && !latestSnapshot.devices[componentId]?.terminalBoxOpen

  const isTerminalWorldPosOccluded = (componentId: string, worldPos: THREE.Vector3): boolean => {
    if (isMotorBoxClosed(componentId)) return true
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

  const benchPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BENCH_SURFACE_Y)

  const computeTightFramingDistance = (
    box: THREE.Box3,
    azimuthRad: number,
    elevationRad: number,
    fillTarget = 0.72,
    depthWeight = 0.52,
  ): number => {
    const center = box.getCenter(new THREE.Vector3())
    const cosE = Math.cos(elevationRad)
    // Unit vector from lookAt center toward camera
    const toCam = new THREE.Vector3(
      Math.sin(azimuthRad) * cosE,
      Math.sin(elevationRad),
      Math.cos(azimuthRad) * cosE,
    ).normalize()
    const forward = toCam.clone().negate()
    const worldUp = new THREE.Vector3(0, 1, 0)
    const right = new THREE.Vector3().crossVectors(forward, worldUp)
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
    else right.normalize()
    const up = new THREE.Vector3().crossVectors(right, forward).normalize()

    let halfW = 0
    let halfH = 0
    let halfD = 0
    const corners: readonly [number, number, number][] = [
      [box.min.x, box.min.y, box.min.z],
      [box.min.x, box.min.y, box.max.z],
      [box.min.x, box.max.y, box.min.z],
      [box.min.x, box.max.y, box.max.z],
      [box.max.x, box.min.y, box.min.z],
      [box.max.x, box.min.y, box.max.z],
      [box.max.x, box.max.y, box.min.z],
      [box.max.x, box.max.y, box.max.z],
    ]
    const rel = new THREE.Vector3()
    for (const c of corners) {
      rel.set(c[0] - center.x, c[1] - center.y, c[2] - center.z)
      halfW = Math.max(halfW, Math.abs(rel.dot(right)))
      halfH = Math.max(halfH, Math.abs(rel.dot(up)))
      halfD = Math.max(halfD, Math.abs(rel.dot(forward)))
    }
    const fovRad = THREE.MathUtils.degToRad(threeCamera.fov)
    const aspect = Math.max(0.8, threeCamera.aspect)
    const tanV = Math.max(1e-4, Math.tan(fovRad / 2))
    const tanH = tanV * aspect
    const distV = halfH / (tanV * fillTarget) + halfD * depthWeight
    const distH = halfW / (tanH * fillTarget) + halfD * depthWeight
    return Math.max(distV, distH)
  }

  const computeDeviceTerminalGeometry = (
    componentId: string,
  ): {
    readonly minWorldSpacingM: number
    readonly centroid: THREE.Vector3 | null
  } => {
    const pts: THREE.Vector3[] = []
    for (const [key, pos] of terminalWorldPos.entries()) {
      if (key.startsWith(`${componentId}:`)) {
        pts.push(pos)
      }
    }
    if (pts.length === 0) {
      return { minWorldSpacingM: Infinity, centroid: null }
    }
    const centroid = new THREE.Vector3()
    for (const p of pts) centroid.add(p)
    centroid.divideScalar(pts.length)
    let minSpacing = Infinity
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const d = pts[i]!.distanceTo(pts[j]!)
        if (d > 1e-4 && d < minSpacing) minSpacing = d
      }
    }
    return { minWorldSpacingM: minSpacing, centroid }
  }

  const focusCabinetContent = (): void => {
    workstationGroup.updateWorldMatrix(true, true)
    // Tight wiring-first cabinet framing centered on mounted DIN35 devices (excluding oak table
    // drawers/legs & lower motor bench) so screw terminals are immediately legible for first-click wiring.
    const railBox = new THREE.Box3()
    const tmpBox = new THREE.Box3()
    let panelDeviceCount = 0
    for (const rt of mountedDevices.values()) {
      if (rt.spec.engineKind === 'MOTOR_3P') continue
      rt.container.updateWorldMatrix(true, true)
      tmpBox.setFromObject(rt.container)
      if (!tmpBox.isEmpty()) {
        railBox.union(tmpBox)
        panelDeviceCount += 1
      }
    }
    if (panelDeviceCount === 0 || railBox.isEmpty()) {
      railBox.set(
        activeCabinetBoardPreset === 'compact'
          ? new THREE.Vector3(-0.46, 1.08, -2.06)
          : new THREE.Vector3(-0.62, 1.12, -2.06),
        activeCabinetBoardPreset === 'compact'
          ? new THREE.Vector3(0.46, 1.74, -1.86)
          : new THREE.Vector3(0.62, 1.88, -1.78),
      )
    } else {
      railBox.expandByVector(
        activeCabinetBoardPreset === 'compact'
          ? new THREE.Vector3(0.055, 0.055, 0.03)
          : new THREE.Vector3(0.08, 0.08, 0.04),
      )
    }
    const center = railBox.getCenter(new THREE.Vector3())
    const azimuth = 0.03
    const elevation = 0.04
    const dist = Math.max(
      0.52,
      Math.min(1.42, computeTightFramingDistance(railBox, azimuth, elevation, 0.86, 0.14)),
    )
    const cosE = Math.cos(elevation)
    const lookY = center.y
    enterWorkstationFocus({
      id: 'cabinet-content-fit',
      label: '柜面布线特写视角',
      orbitKind: 'cabinet',
      cameraPosition: [
        center.x + Math.sin(azimuth) * cosE * dist,
        lookY + Math.sin(elevation) * dist,
        center.z + Math.cos(azimuth) * cosE * dist,
      ],
      lookAt: [center.x, lookY, center.z],
    })
  }

  const focusBenchOverview = (): void => {
    workstationGroup.updateWorldMatrix(true, true)
    // Full precision training bench overview (header nameplate, live 3-phase voltmeters,
    // all mounted DIN35 devices, motor, benchtop DMM, bevelled oak top & twin drawers).
    const benchHeroBox = new THREE.Box3(
      new THREE.Vector3(-0.84, 0.56, -2.08),
      new THREE.Vector3(0.84, 2.24, -1.42),
    )
    const tmpBox = new THREE.Box3()
    for (const rt of mountedDevices.values()) {
      rt.container.updateWorldMatrix(true, true)
      tmpBox.setFromObject(rt.container)
      if (!tmpBox.isEmpty()) benchHeroBox.union(tmpBox)
    }
    const center = benchHeroBox.getCenter(new THREE.Vector3())
    const azimuth = 0.08
    const elevation = 0.11
    const dist = Math.max(
      1.42,
      Math.min(2.12, computeTightFramingDistance(benchHeroBox, azimuth, elevation, 0.86, 0.24)),
    )
    const cosE = Math.cos(elevation)
    const lookY = center.y - 0.01
    enterWorkstationFocus({
      id: 'bench-overview-fit',
      label: '实训台全景视角',
      orbitKind: 'cabinet',
      cameraPosition: [
        center.x + Math.sin(azimuth) * cosE * dist,
        lookY + Math.sin(elevation) * dist,
        center.z + Math.cos(azimuth) * cosE * dist,
      ],
      lookAt: [center.x, lookY, center.z],
    })
  }

  const focusMotorBench = (): void => {
    const motors = [...mountedDevices.values()].filter((device) => device.spec.engineKind === 'MOTOR_3P')
    if (motors.length < 2) {
      enterWorkstationFocus(MOTOR_BENCH_FOCUS_TARGET)
      return
    }
    const bounds = new THREE.Box3()
    for (const motor of motors) {
      const size = motor.localSize
      const body = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(0, size.y / 2, 0), size)
      motor.container.updateWorldMatrix(true, false)
      bounds.union(body.applyMatrix4(motor.container.matrixWorld))
    }
    const center = bounds.getCenter(new THREE.Vector3())
    const elevation = 0.9
    const distance = computeTightFramingDistance(bounds, 0, elevation, 0.89, 0.72)
    enterWorkstationFocus({
      id: 'motor-bench-group',
      label: '多电机接线盒俯视',
      orbitKind: 'motor-bench',
      cameraPosition: [center.x, center.y + Math.sin(elevation) * distance, center.z + Math.cos(elevation) * distance],
      lookAt: [center.x, center.y, center.z],
    })
  }

  const focusComponentById = (componentId: string): void => {
    const rt = mountedDevices.get(componentId)
    if (!rt) return
    const wp = new THREE.Vector3()
    rt.container.getWorldPosition(wp)
    const isMotor = rt.spec.engineKind === 'MOTOR_3P'
    const stats = computeDeviceTerminalGeometry(componentId)
    const viewportH = Math.max(1, container.clientHeight)
    // Steep 48° overhead close-up on motor terminal box so all 6 porcelain studs clear the 31.7 mm front wall
    const effectiveSpacingM = isMotor ? stats.minWorldSpacingM * 0.78 : stats.minWorldSpacingM
    const focusDist = computeMinSpacingFocusDistanceM({
      minWorldSpacingM: effectiveSpacingM,
      fovDeg: threeCamera.fov,
      viewportHeightPx: viewportH,
      targetSpacingPx: 26,
      termDepthOffsetM: 0,
      minDistanceM: MIN_ORBIT_DISTANCE_M,
      maxCloseUpDistanceM: isMotor ? 0.44 : 0.48,
    })
    const lookPoint: Vec3 = stats.centroid
      ? [stats.centroid.x, stats.centroid.y, stats.centroid.z]
      : [wp.x, wp.y + (isMotor ? 0.16 : 0), wp.z]
    const azimuth = isMotor ? 0.12 : 0
    const elevation = isMotor ? 0.84 : 0.04
    const orbitKind = isMotor ? 'motor-bench' : 'cabinet'
    if (cameraCtrl.getState().mode === 'focus') {
      cameraCtrl.setFocusPoi(lookPoint, {
        distance: focusDist,
        azimuth,
        elevation,
        orbitKind,
        reducedMotion,
      })
      syncCameraTelemetry(performance.now(), true)
      return
    }
    const cosE = Math.cos(elevation)
    enterWorkstationFocus({
      id: `device-${componentId}`,
      label: `${rt.spec.designator} 近景`,
      orbitKind,
      cameraPosition: [
        lookPoint[0] + Math.sin(azimuth) * cosE * focusDist,
        lookPoint[1] + Math.sin(elevation) * focusDist,
        lookPoint[2] + Math.cos(azimuth) * cosE * focusDist,
      ],
      lookAt: lookPoint,
    })
  }

  const focusTerminalPair = (fromKey: string, toKey: string): void => {
    const fromPos = terminalWorldPos.get(fromKey)
    const toPos = terminalWorldPos.get(toKey)
    const fromCompId = fromKey.includes(':') ? fromKey.slice(0, fromKey.indexOf(':')) : ''
    const toCompId = toKey.includes(':') ? toKey.slice(0, toKey.indexOf(':')) : ''
    if (!fromPos && !toPos) return
    if (!fromPos || !toPos) {
      if (fromCompId) focusComponentById(fromCompId)
      else if (toCompId) focusComponentById(toCompId)
      return
    }
    const fromStats = fromCompId ? computeDeviceTerminalGeometry(fromCompId) : { minWorldSpacingM: Infinity, centroid: null }
    const toStats = toCompId ? computeDeviceTerminalGeometry(toCompId) : { minWorldSpacingM: Infinity, centroid: null }
    const minSpacingM = Math.min(fromStats.minWorldSpacingM, toStats.minWorldSpacingM)
    const viewportH = Math.max(1, container.clientHeight)
    const distForSpacing = computeMinSpacingFocusDistanceM({
      minWorldSpacingM: minSpacingM,
      fovDeg: threeCamera.fov,
      viewportHeightPx: viewportH,
      targetSpacingPx: 25,
      termDepthOffsetM: 0,
      minDistanceM: MIN_ORBIT_DISTANCE_M,
      maxCloseUpDistanceM: 0.62,
    })
    const fovRad = THREE.MathUtils.degToRad(threeCamera.fov)
    const visH = 2 * distForSpacing * Math.tan(fovRad / 2)
    const visW = visH * Math.max(0.8, threeCamera.aspect)
    const spanX = Math.abs(fromPos.x - toPos.x)
    const spanY = Math.abs(fromPos.y - toPos.y)
    if (spanX <= visW * 0.78 && spanY <= visH * 0.72) {
      const mid: Vec3 = [
        (fromPos.x + toPos.x) * 0.5,
        (fromPos.y + toPos.y) * 0.5,
        (fromPos.z + toPos.z) * 0.5,
      ]
      cameraCtrl.setFocusPoi(mid, {
        distance: distForSpacing,
        azimuth: 0,
        elevation: 0.05,
        orbitKind: 'cabinet',
        reducedMotion,
      })
      syncCameraTelemetry(performance.now(), true)
      return
    }
    // Pair spans further than one close-up frame: focus start device at guaranteed >= 22px terminal spacing
    if (fromCompId) {
      focusComponentById(fromCompId)
    }
  }

  const focusBenchMeter = (meterId: BenchMeterId): void => {
    const wp = benchInstruments.getMeterWorldCenter(meterId)
    if (cameraCtrl.getState().mode === 'focus') {
      cameraCtrl.setFocusPoi([wp.x, wp.y, wp.z], {
        distance: 0.44,
        azimuth: 0.08,
        elevation: 0.48,
        orbitKind: 'motor-bench',
        reducedMotion,
      })
      syncCameraTelemetry(performance.now(), true)
      return
    }
    enterWorkstationFocus({
      id: `bench-meter-${meterId}`,
      label: meterId === 'dmm' ? '台式万用表近景' : meterId === 'clamp' ? '钳形电流表近景' : '光电转速表近景',
      orbitKind: 'motor-bench',
      cameraPosition: [wp.x + 0.04, wp.y + 0.24, wp.z + 0.40],
      lookAt: [wp.x, wp.y, wp.z],
    })
  }

  const projectAllTerminals = (rect: DOMRect, motorOnly = false): ProjectedTerminalPoint[] => {
    const out: ProjectedTerminalPoint[] = []
    const proj = new THREE.Vector3()
    const camPos = threeCamera.position
    const camDir = new THREE.Vector3()
    const toTerm = new THREE.Vector3()
    const devForward = new THREE.Vector3()
    threeCamera.getWorldDirection(camDir)
    for (const [key, worldPos] of terminalWorldPos.entries()) {
      if (motorOnly && !/:[UVW][12]$/.test(key)) continue
      toTerm.subVectors(worldPos, camPos)
      if (toTerm.dot(camDir) <= 0.02) continue
      proj.copy(worldPos).project(threeCamera)
      // Off-screen frustum culling
      if (proj.z < -1 || proj.z > 1 || Math.abs(proj.x) > 1.02 || Math.abs(proj.y) > 1.02) continue
      const meta = terminalMetaMap.get(key)
      if (!meta) continue
      // Backface culling for cabinet DIN devices (whose terminals face local +Z);
      // hide covered motor studs until the terminal box lid is opened
      const rt = mountedDevices.get(meta.componentId)
      if (motorOnly && rt?.spec.engineKind !== 'MOTOR_3P') continue
      if (isMotorBoxClosed(meta.componentId)) {
        continue
      }
      if (rt && rt.spec.engineKind !== 'MOTOR_3P') {
        devForward.set(0, 0, 1).applyQuaternion(rt.container.quaternion).normalize()
        const termToCam = toTerm.clone().negate().normalize()
        if (devForward.dot(termToCam) < 0.05) continue
      }
      const sx = (proj.x * 0.5 + 0.5) * rect.width
      const sy = (-proj.y * 0.5 + 0.5) * rect.height
      const counts = countTerminalWires(key)
      out.push({
        componentId: meta.componentId,
        terminalId: meta.terminalId,
        key,
        designator: meta.designator,
        screenX: sx,
        screenY: sy,
        cameraDistM: camPos.distanceTo(worldPos),
        wireCount: counts.wireCount,
        hasUnfastenedWire: counts.hasUnfastenedWire,
      })
    }
    return out
  }

  const projectAllWirePolylines = (rect: DOMRect): ProjectedWirePolyline[] => {
    const out: ProjectedWirePolyline[] = []
    const proj = new THREE.Vector3()
    for (const wr of wireRuntimes) {
      if (wr.polyline.length < 2) continue
      const pts: ([number, number] | null)[] = []
      for (const p of wr.polyline) {
        proj.set(p[0], p[1], p[2]).project(threeCamera)
        if (!Number.isFinite(proj.z) || proj.z < -1 || proj.z > 1) {
          pts.push(null)
          continue
        }
        pts.push([
          (proj.x * 0.5 + 0.5) * rect.width,
          (-proj.y * 0.5 + 0.5) * rect.height,
        ])
      }
      if (pts.length >= 2) {
        out.push({ wireId: wr.wire.id, points: pts })
      }
    }
    return out
  }

  const emitNearbyBadges = (badges: readonly NearbyTerminalBadge[]): void => {
    if (!options.onNearbyTerminalsChange) return
    const sig = badges
      .map((b) => `${b.key}:${Math.round(b.screenX / 2)},${Math.round(b.screenY / 2)},${b.hasUnfastenedWire ? 1 : 0},${b.labelX},${b.labelY}`)
      .join('|')
    if (sig === lastNearbyBadgesSig) return
    lastNearbyBadgesSig = sig
    options.onNearbyTerminalsChange(badges)
  }

  const projectMotorNumbers = (): void => {
    const rect = renderer.domElement.getBoundingClientRect()
    const points = projectAllTerminals(rect, true)
    const badges: NearbyTerminalBadge[] = []
    for (const id of new Set(points.map((point) => point.componentId))) {
      const posts = points.filter((point) => point.componentId === id)
      const centerY = posts.reduce((sum, post) => sum + post.screenY, 0) / posts.length
      for (const row of ['1', '2']) {
        const group = posts.filter((post) => post.terminalId.endsWith(row)).sort((first, second) => first.screenX - second.screenX)
        if (!group.length) continue
        const centerX = group.reduce((sum, post) => sum + post.screenX, 0) / group.length
        const below = group.reduce((sum, post) => sum + post.screenY, 0) / group.length > centerY
        const edge = below ? Math.max(...posts.map((post) => post.screenY)) : Math.min(...posts.map((post) => post.screenY))
        group.forEach((post, index) => {
          const offset = index - (group.length - 1) / 2
          const labelX = centerX + Math.sign(offset) * Math.max(Math.abs(post.screenX - centerX), Math.abs(offset) * 36)
          badges.push({
            ...post,
            distPx: 0,
            hasUnfastenedWire: Boolean(post.hasUnfastenedWire),
            labelX: THREE.MathUtils.clamp(Math.round(labelX), 24, rect.width - 24),
            labelY: THREE.MathUtils.clamp(Math.round(edge + (below ? 35 : -35)), 44, rect.height - 56),
          })
        })
      }
    }
    emitNearbyBadges(badges)
  }

  const updateRubberBandBetween = (
    startKey: string | null,
    targetPoint: THREE.Vector3 | null,
    invalid = false,
  ): void => {
    disposeRubberBand()
    if (!startKey || !targetPoint) return
    const startPos = terminalWorldPos.get(startKey)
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
      roughness: 0.85,
      metalness: 0.0,
    })
    rubberBandMesh = new THREE.Mesh(geo, mat)
    rubberBandMesh.raycast = () => {}
    markersGroup.add(rubberBandMesh)
  }

  const disposeDinGhostGlb = (): void => {
    dinGhostAbort?.abort()
    dinGhostAbort = null
    if (dinGhostGlbAsset) {
      dinGhostGroup.remove(dinGhostGlbAsset.root)
      dinGhostGlbAsset.dispose()
      dinGhostGlbAsset = null
    }
    dinGhostGroup.visible = false
  }

  const setDinGhostTint = (valid: boolean): void => {
    const hex = valid ? '#16a34a' : '#dc2626'
    dinGhostMat.color.set(hex)
    if (dinGhostGlbAsset) {
      dinGhostGlbAsset.root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []
          for (const m of mats) {
            if (m instanceof THREE.MeshBasicMaterial || m instanceof THREE.MeshStandardMaterial) {
              m.color.set(hex)
            }
          }
        }
      })
    }
  }

  const loadDinGhostGlb = (spec: DinPlacementPreviewSpec): void => {
    disposeDinGhostGlb()
    if (!spec.glbUrl) return
    dinGhostLoadGen += 1
    const myGen = dinGhostLoadGen
    const abort = new AbortController()
    dinGhostAbort = abort
    void loadGlbAssetWithAnchors(spec.glbUrl, { signal: abort.signal })
      .then((asset) => {
        if (disposed || myGen !== dinGhostLoadGen || !dinPreviewSpec) {
          asset.dispose()
          return
        }
        asset.root.updateMatrixWorld(true)
        const box = new THREE.Box3().setFromObject(asset.root)
        const center = box.getCenter(new THREE.Vector3())
        if (spec.mountSurface === 'bench') {
          asset.root.position.set(-center.x, -box.min.y, -center.z)
        } else {
          asset.root.position.set(-center.x, -center.y, -box.min.z)
        }
        asset.root.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.raycast = () => {}
            o.material = new THREE.MeshBasicMaterial({
              color: '#16a34a',
              transparent: true,
              opacity: 0.46,
              depthWrite: false,
            })
          }
        })
        dinGhostGlbAsset = asset
        dinGhostGroup.add(asset.root)
        if (dinGhostBox.visible) {
          dinGhostGroup.position.copy(dinGhostBox.position)
          if (spec.mountSurface !== 'bench') {
            dinGhostGroup.position.z -= 0.036
          }
          dinGhostGroup.visible = true
          dinGhostBox.visible = false
        }
      })
      .catch(() => {})
  }

  const updateDinPlacementPreviewAtClientPos = (clientX: number, clientY: number): boolean => {
    if (!dinPreviewSpec) return false
    const rect = renderer.domElement.getBoundingClientRect()
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      dinGhostBox.visible = false
      dinGhostGroup.visible = false
      lastValidDinPlacement = null
      return false
    }
    ndc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
    ndc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    raycaster.setFromCamera(ndc, threeCamera)

    if (dinPreviewSpec.mountSurface === 'bench') {
      if (raycaster.ray.intersectPlane(benchPlane, planeHit)) {
        const clampedX = Math.max(-0.56, Math.min(0.56, Math.round(planeHit.x / 0.01) * 0.01))
        const clampedZ = Math.max(-1.90, Math.min(-1.60, Math.round(planeHit.z / 0.01) * 0.01))
        const pos: Vec3 = [clampedX, BENCH_SURFACE_Y, clampedZ]
        // Check horizontal clearance against existing bench motors
        let collides = false
        for (const rt of mountedDevices.values()) {
          if (rt.spec.engineKind === 'MOTOR_3P') {
            const d = Math.hypot(rt.spec.position[0] - clampedX, rt.spec.position[2] - clampedZ)
            if (d < 0.24) {
              collides = true
              break
            }
          }
        }
        setDinGhostTint(!collides)
        if (dinGhostGlbAsset) {
          dinGhostGroup.position.set(pos[0], pos[1], pos[2])
          dinGhostGroup.visible = true
          dinGhostBox.visible = false
        } else {
          dinGhostBox.visible = true
          dinGhostBox.scale.set(dinPreviewSpec.widthM / 0.054, 1.4, 2.2)
          dinGhostBox.position.set(pos[0], pos[1] + 0.06, pos[2])
        }
        lastValidDinPlacement = collides
          ? null
          : {
              railId: 'bench-esd',
              centerX: clampedX,
              snappedPosition: pos,
            }
        return !collides
      }
      return false
    }

    if (raycaster.ray.intersectPlane(cabinetPlane, planeHit)) {
      const rail =
        Math.abs(planeHit.y - activeDinRails[0]!.y) <=
        Math.abs(planeHit.y - activeDinRails[1]!.y)
          ? activeDinRails[0]!
          : activeDinRails[1]!
      const res = tryPlaceOnDin35Rail({
        candidateX: planeHit.x,
        widthM: dinPreviewSpec.widthM,
        rail,
        existingSpans: getExistingDinSpans(),
      })
      const valid = res.ok
      setDinGhostTint(valid)
      const ghostX = valid ? res.value.snappedPosition[0] : planeHit.x
      const ghostY = valid ? res.value.snappedPosition[1] : rail.y
      const ghostZ = valid ? res.value.snappedPosition[2] : rail.z
      if (dinGhostGlbAsset) {
        dinGhostGroup.position.set(ghostX, ghostY, ghostZ)
        dinGhostGroup.visible = true
        dinGhostBox.visible = false
      } else {
        dinGhostBox.visible = true
        dinGhostBox.scale.set(dinPreviewSpec.widthM / 0.054, 1, 1)
        dinGhostBox.position.set(ghostX, ghostY, ghostZ + 0.036)
      }
      lastValidDinPlacement = valid
        ? {
            railId: rail.id,
            centerX: res.value.centerX,
            snappedPosition: res.value.snappedPosition,
          }
        : null
      return valid
    }
    return false
  }

  const raycastBenchMeter = (): { readonly meterId: BenchMeterId; readonly part: string } | null => {
    const roots = benchInstruments.getInteractiveRoots()
    if (roots.length === 0) return null
    const hits = raycaster.intersectObjects(roots, true)
    const candidates: { readonly meterId: string; readonly part: string; readonly distance: number }[] = []
    for (const hit of hits) {
      let cur: THREE.Object3D | null = hit.object
      while (cur) {
        if (typeof cur.userData?.meterId === 'string') {
          candidates.push({
            meterId: cur.userData.meterId as string,
            part: typeof cur.userData.meterPart === 'string' ? cur.userData.meterPart : 'body',
            distance: hit.distance,
          })
          break
        }
        cur = cur.parent
      }
    }
    const picked = pickBenchMeterHitFromCandidates(candidates)
    return picked ? { meterId: picked.meterId as BenchMeterId, part: picked.part } : null
  }

  const raycastMotorBridge = (): string | null => {
    const hits = raycaster.intersectObjects(devicesGroup.children, true)
    for (const hit of hits) {
      let cur: THREE.Object3D | null = hit.object
      while (cur) {
        if (typeof cur.userData?.motorBridgeComponentId === 'string') {
          const compId = cur.userData.motorBridgeComponentId as string
          const st = latestSnapshot.devices[compId]
          if (st?.terminalBoxOpen) return compId
          return null
        }
        cur = cur.parent
      }
    }
    return null
  }

  const collectBenchObstacles = (excludeMeterId?: BenchMeterId): BenchObstacleCircle[] => {
    const obs: BenchObstacleCircle[] = []
    if (latestBenchMetersInput) {
      const ids: readonly BenchMeterId[] = ['dmm', 'clamp', 'tacho']
      for (const id of ids) {
        if (id === excludeMeterId) continue
        const m = latestBenchMetersInput[id]
        if (!m.deployed) continue
        const pos = m.position ?? DEFAULT_BENCH_METER_POSITIONS[id]
        obs.push({
          x: pos[0],
          z: pos[2],
          radius: BENCH_METER_COLLISION_RADIUS_M[id],
        })
      }
    }
    for (const rt of mountedDevices.values()) {
      if (rt.spec.engineKind === 'MOTOR_3P') {
        obs.push({ x: rt.container.position.x, z: rt.container.position.z, radius: 0.19 })
        if (latestSnapshot.devices[rt.spec.id]?.terminalBoxOpen) {
          const cover = rt.asset.anchors.pivots.get('PIVOT__BOX_COVER')
          if (cover) {
            const box = new THREE.Box3().setFromObject(cover)
            const center = box.getCenter(new THREE.Vector3())
            const size = box.getSize(new THREE.Vector3())
            obs.push({ x: center.x, z: center.z, radius: Math.hypot(size.x, size.z) / 2 })
          }
        }
      }
    }
    return obs
  }

  const projectClientToBenchPosition = (
    meterId: BenchMeterId,
    clientX: number,
    clientY: number,
  ): Vec3 | null => {
    const rect = renderer.domElement.getBoundingClientRect()
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null
    }
    ndc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
    ndc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    raycaster.setFromCamera(ndc, threeCamera)
    if (!raycaster.ray.intersectPlane(benchPlane, planeHit)) {
      const def = DEFAULT_BENCH_METER_POSITIONS[meterId]
      return resolveBenchMeterCollisionPosition(meterId, [def[0], def[2]], collectBenchObstacles(meterId))
    }
    return resolveBenchMeterCollisionPosition(
      meterId,
      [planeHit.x, planeHit.z],
      collectBenchObstacles(meterId),
    )
  }

  const isRaycastHitOnDeviceKnob = (
    rt: MountedDeviceRuntime,
    hitPoint: THREE.Vector3,
    hitObject: THREE.Object3D,
  ): boolean => {
    // 1. Direct named pivot match (PIVOT__DIAL / PIVOT__KNOB / PIVOT__KEYPAD)
    const knobPivots: THREE.Object3D[] = []
    for (const key of ['PIVOT__DIAL', 'PIVOT__KNOB', 'PIVOT__KEYPAD'] as const) {
      const p = rt.asset.anchors.pivots.get(key)
      if (p) knobPivots.push(p)
    }
    if (knobPivots.length > 0) {
      let cur: THREE.Object3D | null = hitObject
      while (cur && cur !== rt.container) {
        if (knobPivots.includes(cur)) return true
        cur = cur.parent
      }
    }
    // 2. Local-space front-face dial/keypad bounding sub-zone (excludes outer chassis, base & heatsink)
    rt.container.updateWorldMatrix(true, false)
    const localPt = rt.container.worldToLocal(hitPoint.clone())
    return isLocalHitInDeviceKnobZone(
      rt.spec.engineKind,
      [localPt.x, localPt.y, localPt.z],
      [rt.localSize.x, rt.localSize.y, rt.localSize.z],
    )
  }

  const raycastMountedComponentHit = (): {
    readonly componentId: string
    readonly hitPoint: THREE.Vector3
    readonly hitObject: THREE.Object3D
  } | null => {
    const hits = raycaster.intersectObjects(devicesGroup.children, true)
    for (const hit of hits) {
      const cid = resolveObjectComponentId(hit.object)
      if (cid) {
        return { componentId: cid, hitPoint: hit.point.clone(), hitObject: hit.object }
      }
    }
    return null
  }

  const raycastMountedComponent = (): string | null => {
    return raycastMountedComponentHit()?.componentId ?? null
  }

  const pickVisibleWire = (screenX: number, screenY: number, rect: DOMRect, componentHit: ReturnType<typeof raycastMountedComponentHit>) => {
    const hit = pickClosestWireByScreenPolyline(screenX, screenY, projectAllWirePolylines(rect), WIRE_SCREEN_PICK_TOLERANCE_PX)
    if (!hit || !componentHit) return hit
    const wire = wireRuntimes.find((entry) => entry.wire.id === hit.wireId)
    if (!wire) return null
    const start = wire.polyline[hit.segmentIndex]
    const end = wire.polyline[hit.segmentIndex + 1]
    if (!start || !end) return null
    const closest = new THREE.Vector3()
    raycaster.ray.distanceSqToSegment(new THREE.Vector3(...start), new THREE.Vector3(...end), undefined, closest)
    const depth = threeCamera.position.distanceTo(closest) - getWireRadiusMeters(wire.wire.crossSectionMm2)
    return depth > threeCamera.position.distanceTo(componentHit.hitPoint) + 0.001 ? null : hit
  }

  const projectComponentScreenCenter = (componentId: string, rect: DOMRect): ComponentClickMeta => {
    const rt = mountedDevices.get(componentId)
    if (!rt) return { screenX: rect.width * 0.5, screenY: rect.height * 0.5 }
    const wp = new THREE.Vector3()
    rt.container.getWorldPosition(wp)
    wp.project(threeCamera)
    return {
      screenX: (wp.x * 0.5 + 0.5) * rect.width,
      screenY: (-wp.y * 0.5 + 0.5) * rect.height,
    }
  }

  const releaseAllHeldControls = (): void => {
    if (pressedSwitchId && !pressedSwitchShiftLatched) {
      const id = pressedSwitchId
      pressedSwitchId = null
      options.onSwitchPressChange?.(id, false, false)
    }
    if (pressedAutoControl) {
      const prev = pressedAutoControl
      pressedAutoControl = null
      options.onAutomationControlPress?.({ ...prev, pressed: false })
    }
  }

  const toViewportDragKind = (mode: ActiveDragMode): ViewportDragKind => {
    switch (mode) {
      case 'none':
        return 'none'
      case 'right':
        return cameraCtrl.getState().mode === 'fps' ? 'fps-look' : 'orbit'
      case 'pan':
        return 'pan'
      case 'wire-drag':
        return 'wire-drag'
      case 'wire-rewire':
        return 'wire-replug'
      case 'wire-bend':
        return 'wire-bend'
      case 'device-drag':
        return 'device-drag'
      case 'knob-drag':
      case 'dmm-dial-drag':
        return 'knob-drag'
      case 'probe-drag':
        return 'probe-drag'
      case 'bench-meter-drag':
      case 'clamp-drag':
        return 'meter-drag'
      case 'dense-focus-guard':
        return 'dense-focus-guard'
    }
  }

  const cancelActiveDragAndInertia = (): void => {
    cameraCtrl.stopInertia()
    pendingOrbitDeltaAz = 0
    pendingOrbitDeltaEl = 0
    orbitVelSamples = []
    keysHeld.clear()
    releaseAllHeldControls()

    const prevMode = dragMode
    dragMode = 'none'
    dragActivated = false
    pointerDownButton = -1
    pointerMovedPx = 0
    denseGuardComponentId = null

    if (prevMode === 'wire-drag') {
      activeWireDragStartKey = null
      if (wireDragNotified) {
        wireDragNotified = false
        options.onWireDragStateChange?.(false)
      }
      disposeRubberBand()
    }
    if (prevMode === 'wire-rewire') {
      activeRewireInfo = null
      disposeRubberBand()
    }
    if (prevMode === 'wire-bend') {
      const hadBend = activeBendWireId !== null && activeBendCurrent !== null
      activeBendWireId = null
      activeBendCurrent = null
      activeBendObstacles = []
      if (hadBend) {
        rebuildWireMeshes(currentWires)
      }
    }
    if (prevMode === 'device-drag' && activeDeviceDrag) {
      const rt = mountedDevices.get(activeDeviceDrag.componentId)
      if (rt) {
        rt.container.position.set(
          activeDeviceDrag.startPos[0],
          activeDeviceDrag.startPos[1],
          activeDeviceDrag.startPos[2],
        )
      }
      activeDeviceDrag = null
    }
    if (prevMode === 'knob-drag') {
      activeKnobDragCompId = null
    }
    if (prevMode === 'probe-drag' && activeProbeDragColor) {
      benchInstruments.setProbeDragWorldPos(activeProbeDragColor, null)
      activeProbeDragColor = null
    }
    if (prevMode === 'dmm-dial-drag') {
      activeDmmDialDrag = null
      benchInstruments.setDmmDialAngleOverride(null)
    }
    if (prevMode === 'clamp-drag') {
      activeClampHoveredWireId = null
      benchInstruments.setClampDragWorldPos(null, 0)
      syncBenchInstrumentsResolved(0)
    }
    if (prevMode === 'bench-meter-drag' && activeBenchMeterDrag) {
      activeBenchMeterDrag = null
      syncBenchInstrumentsResolved(0)
    }
    renderer.domElement.style.cursor = 'default'
  }

  const onContextMenu = (evt: MouseEvent): void => evt.preventDefault()

  const onPointerDown = (evt: PointerEvent): void => {
    // Any new pointerdown immediately terminates ongoing orbital inertia
    cameraCtrl.stopInertia()
    pendingOrbitDeltaAz = 0
    pendingOrbitDeltaEl = 0
    orbitVelSamples = []
    userInteractedWithStageCamera = true

    pointerDownButton = evt.button
    pointerDownX = evt.clientX
    pointerDownY = evt.clientY
    lastPointerX = evt.clientX
    lastPointerY = evt.clientY
    pointerMovedPx = 0
    dragActivated = false
    denseGuardComponentId = null

    const rect = renderer.domElement.getBoundingClientRect()
    ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
    ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    raycaster.setFromCamera(ndc, threeCamera)

    // Middle mouse drag -> smooth Truck pan anywhere (even mid-wiring!)
    if (evt.button === 1 && cameraCtrl.getState().mode === 'focus') {
      evt.preventDefault()
      dragMode = 'pan'
      return
    }

    // Right mouse drag -> Orbit (in focus) or FPS Look; short release -> context menu
    if (evt.button === 2) {
      dragMode = 'right'
      return
    }

    if (evt.button !== 0 || cameraCtrl.getState().mode !== 'focus' || dinPreviewSpec) {
      return
    }

    // 1. Selected wire 3D handles (from/to rewire spheres, midpoint routing diamond)
    if (selectedWireId && wireMidHandle.visible) {
      const handleHits = raycaster.intersectObjects(
        [wireFromHandle, wireToHandle, wireMidHandle],
        false,
      )
      if (handleHits.length > 0) {
        const hKind = handleHits[0]!.object.userData?.wireHandle as 'from' | 'to' | 'mid' | undefined
        const sel = wireRuntimes.find((r) => r.wire.id === selectedWireId)
        if (sel && (hKind === 'from' || hKind === 'to')) {
          const anchorKey =
            hKind === 'from'
              ? terminalKey(sel.wire.toComponentId, sel.wire.toTerminalId)
              : terminalKey(sel.wire.fromComponentId, sel.wire.fromTerminalId)
          activeRewireInfo = { wireId: sel.wire.id, end: hKind, anchorKey }
          dragMode = 'wire-rewire'
          return
        }
        if (sel && hKind === 'mid') {
          activeBendWireId = sel.wire.id
          activeBendOrigin = sel.wire.bendOffset ? [...sel.wire.bendOffset] : [0, 0, 0]
          activeBendObstacles = collectDeviceObstacleBoxes()
          if (raycaster.ray.intersectPlane(cabinetPlane, planeHit)) {
            activeBendStartWorld.copy(planeHit)
          } else {
            activeBendStartWorld.copy(sel.midpoint)
          }
          activeBendCurrent = [...activeBendOrigin]
          dragMode = 'wire-bend'
          return
        }
      }
    }

    // 2. 3D Bench Instruments (DMM dial drag, probes drag, clamp drag onto wire, or bench meter reposition)
    const meterHit = raycastBenchMeter()
    if (meterHit && (activeTool === 'select' || activeTool === 'meter')) {
      if (meterHit.meterId === 'dmm' && meterHit.part === 'dial') {
        const curMode = latestBenchMetersInput?.dmm.mode ?? 'VAC'
        activeDmmDialDrag = {
          startX: evt.clientX,
          startAngle: DMM_DIAL_ANGLE_BY_MODE[curMode] ?? 0,
          lastMode: curMode,
        }
        dragMode = 'dmm-dial-drag'
        return
      }
      if (meterHit.meterId === 'dmm' && (meterHit.part === 'probe:red' || meterHit.part === 'probe:black')) {
        activeProbeDragColor = meterHit.part === 'probe:red' ? 'red' : 'black'
        dragMode = 'probe-drag'
        return
      }
      if (meterHit.meterId === 'clamp') {
        activeClampHoveredWireId = null
        dragMode = 'clamp-drag'
        return
      }
      if (meterHit.part === 'body') {
        const startPos =
          meterHit.meterId === 'dmm'
            ? latestBenchMetersInput?.dmm.position ?? DEFAULT_BENCH_METER_POSITIONS.dmm
            : latestBenchMetersInput?.tacho.position ?? DEFAULT_BENCH_METER_POSITIONS.tacho
        activeBenchMeterDrag = {
          meterId: meterHit.meterId,
          startPos: [...startPos],
          currentPos: [...startPos],
        }
        dragMode = 'bench-meter-drag'
        return
      }
      return
    }

    // 3. Alt+drag on a terminal with connected wire -> quick endpoint rewire; or wire tool drag-to-wire / dense focus guard
    const nearTerm = pickClosestTerminalWithinRadius(
      evt.clientX,
      evt.clientY,
      TERMINAL_PICK_RADIUS_PX + 6,
    )
    if (nearTerm && evt.altKey && (activeTool === 'select' || activeTool === 'wire')) {
      const attached = currentWires.find(
        (w) =>
          terminalKey(w.fromComponentId, w.fromTerminalId) === nearTerm.key ||
          terminalKey(w.toComponentId, w.toTerminalId) === nearTerm.key,
      )
      if (attached) {
        const end: 'from' | 'to' =
          terminalKey(attached.fromComponentId, attached.fromTerminalId) === nearTerm.key
            ? 'from'
            : 'to'
        const anchorKey =
          end === 'from'
            ? terminalKey(attached.toComponentId, attached.toTerminalId)
            : terminalKey(attached.fromComponentId, attached.fromTerminalId)
        activeRewireInfo = { wireId: attached.id, end, anchorKey }
        dragMode = 'wire-rewire'
        return
      }
    }

    const compHit = raycastMountedComponentHit()
    const compId = compHit?.componentId ?? null

    if (activeTool === 'wire' && !layoutArrangeMode) {
      // Clicking a closed motor terminal box lid in wire mode directly removes the lid on click release
      if (compId && isMotorBoxClosed(compId)) {
        return
      }
      const projected = projectAllTerminals(rect)
      const termSpacing = nearTerm
        ? computeMinDeviceTerminalSpacingPx(nearTerm.componentId, projected)
        : Infinity
      const compSpacing = compId
        ? computeMinDeviceTerminalSpacingPx(compId, projected)
        : Infinity
      const wireOutcome = resolveWireToolLeftPointerDown({
        terminalHit: nearTerm,
        terminalDeviceMinSpacingPx: termSpacing,
        componentHitId: compId,
        componentMinTerminalSpacingPx: compSpacing,
      })
      if (wireOutcome.kind === 'wire-drag') {
        activeWireDragStartKey = wireOutcome.key
        wireDragNotified = false
        dragMode = 'wire-drag'
        return
      }
      if (wireOutcome.kind === 'zoom-focus-guard') {
        // Far-view wire tool guard: NEVER fall through to pan and drag the cabinet away
        denseGuardComponentId = wireOutcome.componentId
        dragMode = 'dense-focus-guard'
        renderer.domElement.style.cursor = 'zoom-in'
        return
      }
    }

    // 4. Mounted device interactions: Layout Rearrange drag, Automation Cabinet Control (A-09/A-10),
    //    Pushbutton hold-to-jog, Knob vertical drag (restricted strictly to knob/dial zone)
    if (compId && compHit) {
      const rt = mountedDevices.get(compId)
      if (rt && (layoutArrangeMode || evt.altKey)) {
        const isBenchDevice = rt.spec.engineKind === 'MOTOR_3P'
        const startPos: Vec3 = [
          rt.container.position.x,
          rt.container.position.y,
          rt.container.position.z,
        ]
        activeDeviceDrag = {
          componentId: compId,
          isBenchDevice,
          startPos,
          widthM: rt.spec.widthM ?? 0.065,
          currentPos: [...startPos],
          currentRailId: null,
          valid: true,
        }
        dragMode = 'device-drag'
        return
      }
      if (rt && !meterProbeActive && rt.spec.automationControlId) {
        pressedAutoControl = {
          controlId: rt.spec.automationControlId,
          portId: rt.spec.automationPortId ?? rt.spec.automationControlId,
        }
        options.onAutomationControlPress?.({ ...pressedAutoControl, pressed: true })
        return
      }
      if (rt && activeTool === 'select' && !meterProbeActive) {
        if (rt.spec.engineKind === 'PUSH_BUTTON') {
          pressedSwitchId = compId
          pressedSwitchShiftLatched = evt.shiftKey
          options.onSwitchPressChange?.(compId, true, evt.shiftKey)
          return
        }
        if (
          (rt.spec.engineKind === 'TIMER_RELAY' ||
            rt.spec.engineKind === 'THERMAL_RELAY' ||
            rt.spec.engineKind === 'VFD') &&
          isRaycastHitOnDeviceKnob(rt, compHit.hitPoint, compHit.hitObject)
        ) {
          activeKnobDragCompId = compId
          dragMode = 'knob-drag'
          return
        }
      }
    }

    // 5. Automation Process Island direct button/sensor hold (R9d)
    const autoTarget = automationStage.pickTarget(raycaster)
    if (autoTarget && (autoTarget.controlId || autoTarget.portId)) {
      pressedAutoControl = { controlId: autoTarget.controlId, portId: autoTarget.portId }
      options.onAutomationControlPress?.({ ...pressedAutoControl, pressed: true })
      return
    }

    // 6. Empty canvas left-drag -> Truck pan (strictly requires > 8px threshold)
    if (!nearTerm) {
      dragMode = 'pan'
    }
  }

  const handlePrimaryClick = (evt: PointerEvent): void => {
    const rect = renderer.domElement.getBoundingClientRect()
    ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
    ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    raycaster.setFromCamera(ndc, threeCamera)

    if (cameraCtrl.getState().mode === 'fps') {
      if (
        workstationGroup.visible &&
        (raycaster.intersectObject(focusHitTarget, false).length > 0 ||
          raycaster.intersectObjects(devicesGroup.children, true).length > 0 ||
          raycastBenchMeter() !== null)
      ) {
        focusCabinetContent()
        return
      }
      if (
        islandGroup.visible &&
        (raycaster.intersectObject(islandHitTarget, false).length > 0 ||
          raycaster.intersectObjects(automationStage.root.children, true).length > 0)
      ) {
        focusAutomationStageRef()
      }
      return
    }

    // Focus mode: DIN rail click-to-place confirmation (never hijack bench-meter preview or cancelled drag)
    if (dinPreviewSpec && dinPreviewSpec.mountSurface !== 'bench' && lastValidDinPlacement) {
      options.onDinRailPlace?.(lastValidDinPlacement)
      return
    }

    // Gather all picking candidates cleanly and route via headless `resolvePrimaryClickIntent`
    const projectedTerms = projectAllTerminals(rect)
    const termHitRaw = pickClosestTerminalWithinRadius(
      evt.clientX,
      evt.clientY,
      TERMINAL_PICK_RADIUS_PX + 6,
    )
    const termHit = termHitRaw
      ? {
          componentId: termHitRaw.componentId,
          terminalId: termHitRaw.terminalId,
          key: termHitRaw.key,
          hasUnfastenedWire: countTerminalWires(termHitRaw.key).hasUnfastenedWire,
        }
      : null
    const termSpacing = termHit
      ? computeMinDeviceTerminalSpacingPx(termHit.componentId, projectedTerms)
      : Infinity

    const px = evt.clientX - rect.left
    const py = evt.clientY - rect.top
    const compHit = raycastMountedComponentHit()
    const compHitId = compHit?.componentId ?? null
    const wireHitId = pickVisibleWire(px, py, rect, compHit)?.wireId ?? null
    const compSpacing = compHitId
      ? computeMinDeviceTerminalSpacingPx(compHitId, projectedTerms)
      : Infinity
    const motorBridgeHitComponentId = raycastMotorBridge()
    const meterHit = raycastBenchMeter()
    const componentIsClosedMotorBox = Boolean(compHitId && isMotorBoxClosed(compHitId))

    const intent = resolvePrimaryClickIntent({
      tool: activeTool,
      meterProbeActive,
      layoutArrangeMode,
      terminalHit: termHit,
      terminalDeviceMinSpacingPx: termSpacing,
      wireHitId,
      componentHitId: compHitId,
      componentMinTerminalSpacingPx: compSpacing,
      componentIsClosedMotorBox,
      motorBridgeHitComponentId,
      meterHit,
    })

    switch (intent.kind) {
      case 'zoom_device':
        focusComponentById(intent.componentId)
        return
      case 'motor_box_cover':
        options.onMotorBoxCoverClick?.(intent.componentId)
        return
      case 'meter_interact':
        options.onBenchMeterInteract?.({
          meterId: intent.meterId as BenchMeterId,
          part: intent.part,
          shiftKey: evt.shiftKey,
        })
        return
      case 'motor_bridge':
        options.onMotorBridgeClick?.(intent.componentId)
        return
      case 'terminal':
        focusRing.selectById(intent.key)
        syncFocusTelemetry()
        options.onTerminalPick?.({
          componentId: intent.componentId,
          terminalId: intent.terminalId,
          key: intent.key,
          designator: terminalMetaMap.get(intent.key)?.designator,
          shiftKey: evt.shiftKey,
          altKey: evt.altKey,
        })
        return
      case 'wire':
        options.onWireClick?.(intent.wireId)
        return
      case 'component': {
        // PUSH_BUTTON / automation control already handled via pointerdown/pointerup (unless Shift-latched)
        const rt = mountedDevices.get(intent.componentId)
        if ((rt?.spec.engineKind === 'PUSH_BUTTON' || rt?.spec.automationControlId) && !layoutArrangeMode) {
          return
        }
        const meta = projectComponentScreenCenter(intent.componentId, rect)
        options.onComponentClick?.(intent.componentId, { ...meta, shiftKey: evt.shiftKey })
        return
      }
      case 'none':
        return
    }
  }

  const onPointerMove = (evt: PointerEvent): void => {
    const dx = evt.clientX - lastPointerX
    const dy = evt.clientY - lastPointerY
    lastPointerX = evt.clientX
    lastPointerY = evt.clientY

    if (pointerDownButton !== -1) {
      const totalDx = evt.clientX - pointerDownX
      const totalDy = evt.clientY - pointerDownY
      pointerMovedPx = Math.hypot(totalDx, totalDy)
      if (!dragActivated && dragMode !== 'none' && hasExceededDragThreshold(totalDx, totalDy)) {
        dragActivated = true
        if (dragMode === 'wire-drag' && !wireDragNotified) {
          wireDragNotified = true
          options.onWireDragStateChange?.(true)
        }
      }
    }

    const rect = renderer.domElement.getBoundingClientRect()

    // While a drag gesture is pending (<= 8px) or active (> 8px), short-circuit BEFORE idle hover projection
    if (dragMode !== 'none') {
      if (!dragActivated) {
        return
      }

      // 0. Dense terminal wire-tool focus guard (NEVER pans cabinet)
      if (dragMode === 'dense-focus-guard') {
        renderer.domElement.style.cursor = 'zoom-in'
        return
      }

      // 1. Right-drag Orbit (accumulated & applied in RAF with distance-adaptive sensitivity) / FPS Look
      if (dragMode === 'right') {
        const mode = cameraCtrl.getState().mode
        if (mode === 'fps') {
          cameraCtrl.lookFps(-dx * 0.004, -dy * 0.004)
          syncCameraTelemetry()
        } else {
          const sens = computeOrbitSensitivityRadPerPx(cameraCtrl.getOrbitDistance())
          const dAz = -dx * sens
          const dEl = dy * sens
          pendingOrbitDeltaAz += dAz
          pendingOrbitDeltaEl += dEl
          const now = performance.now()
          orbitVelSamples.push({ t: now, dAz, dEl })
          while (orbitVelSamples.length > 0 && now - orbitVelSamples[0]!.t > 100) {
            orbitVelSamples.shift()
          }
        }
        renderer.domElement.style.cursor = 'grabbing'
        return
      }

      // 2. Left-blank / Middle-drag 1:1 Perspective Pixel-Locked Truck Pan
      if (dragMode === 'pan') {
        const panScale = computePerspectivePanScale(
          cameraCtrl.getOrbitDistance(),
          threeCamera.fov,
          rect.height,
        )
        cameraCtrl.panFocus(-dx * panScale, dy * panScale)
        renderer.domElement.style.cursor = 'grabbing'
        syncCameraTelemetry()
        return
      }

      // 3. Knob vertical drag (KT / FR / VFD)
      if (dragMode === 'knob-drag' && activeKnobDragCompId) {
        renderer.domElement.style.cursor = 'ns-resize'
        if (Math.abs(dy) > 0) {
          options.onDeviceKnobDelta?.(activeKnobDragCompId, -dy / 140, evt.shiftKey)
        }
        return
      }

      // 4. Mounted device 3D drag rearrangement (zero React re-renders during drag)
      if (dragMode === 'device-drag' && activeDeviceDrag) {
        const rt = mountedDevices.get(activeDeviceDrag.componentId)
        if (!rt) return
        ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
        ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
        raycaster.setFromCamera(ndc, threeCamera)
        if (activeDeviceDrag.isBenchDevice) {
          if (raycaster.ray.intersectPlane(benchPlane, planeHit)) {
            const cx = Math.max(-0.56, Math.min(0.56, Math.round(planeHit.x / 0.01) * 0.01))
            const cz = Math.max(-1.90, Math.min(-1.60, Math.round(planeHit.z / 0.01) * 0.01))
            activeDeviceDrag.currentPos = [cx, BENCH_SURFACE_Y, cz]
            activeDeviceDrag.currentRailId = 'bench-esd'
            activeDeviceDrag.valid = true
            rt.container.position.set(cx, BENCH_SURFACE_Y, cz)
          }
        } else if (raycaster.ray.intersectPlane(cabinetPlane, planeHit)) {
          const rail =
            Math.abs(planeHit.y - activeDinRails[0]!.y) <=
            Math.abs(planeHit.y - activeDinRails[1]!.y)
              ? activeDinRails[0]!
              : activeDinRails[1]!
          const otherSpans = getExistingDinSpans().filter(
            (s) => s.componentId !== activeDeviceDrag!.componentId,
          )
          const res = tryPlaceOnDin35Rail({
            candidateX: planeHit.x,
            widthM: activeDeviceDrag.widthM,
            rail,
            existingSpans: otherSpans,
          })
          if (res.ok) {
            activeDeviceDrag.currentPos = res.value.snappedPosition
            activeDeviceDrag.currentRailId = rail.id
            activeDeviceDrag.valid = true
            rt.container.position.set(
              res.value.snappedPosition[0],
              res.value.snappedPosition[1],
              res.value.snappedPosition[2],
            )
          } else {
            const snappedX = snapXToDin35Grid(
              Math.max(rail.minX, Math.min(rail.maxX, planeHit.x)),
            )
            activeDeviceDrag.currentPos = [snappedX, rail.y, rail.z]
            activeDeviceDrag.currentRailId = rail.id
            activeDeviceDrag.valid = false
            rt.container.position.set(snappedX, rail.y, rail.z)
          }
          syncBackplaneContactShadows()
        }
        renderer.domElement.style.cursor = activeDeviceDrag.valid ? 'grabbing' : 'not-allowed'
        return
      }

      // 5. Wire midpoint bendOffset drag (fast single-wire mesh update, zero full-cabinet rebuild)
      if (dragMode === 'wire-bend' && activeBendWireId) {
        ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
        ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
        raycaster.setFromCamera(ndc, threeCamera)
        if (raycaster.ray.intersectPlane(cabinetPlane, planeHit)) {
          const offX = Math.max(-0.24, Math.min(0.24, activeBendOrigin[0] + (planeHit.x - activeBendStartWorld.x)))
          const offY = Math.max(-0.24, Math.min(0.24, activeBendOrigin[1] + (planeHit.y - activeBendStartWorld.y)))
          activeBendCurrent = [offX, offY, activeBendOrigin[2]]
          updateSingleWireBendPreview(activeBendWireId)
        }
        return
      }

      // 6. Drag-to-Wire or Wire Endpoint Rewire (allowed snap preview per `shouldProjectHoverTerminals`)
      if ((dragMode === 'wire-drag' && activeWireDragStartKey) || (dragMode === 'wire-rewire' && activeRewireInfo)) {
        const anchorKey = dragMode === 'wire-drag' ? activeWireDragStartKey : activeRewireInfo!.anchorKey
        const hitTerm = pickClosestTerminalWithinRadius(evt.clientX, evt.clientY, TERMINAL_PICK_RADIUS_PX + 8)
        if (hitTerm) {
          const pos = terminalWorldPos.get(hitTerm.key)
          if (pos) {
            const invalid = hitTerm.key === anchorKey
            updateRubberBandBetween(anchorKey, pos.clone().add(new THREE.Vector3(0, 0, 0.008)), invalid)
          }
        } else {
          ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
          ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
          raycaster.setFromCamera(ndc, threeCamera)
          if (raycaster.ray.intersectPlane(cabinetPlane, planeHit)) {
            updateRubberBandBetween(anchorKey, planeHit.clone().add(new THREE.Vector3(0, 0, 0.045)), false)
          }
        }
        renderer.domElement.style.cursor = 'crosshair'
        return
      }

      // 7. 3D Bench DMM Probe Drag onto terminal
      if (dragMode === 'probe-drag' && activeProbeDragColor) {
        const hitTerm = pickClosestTerminalWithinRadius(evt.clientX, evt.clientY, TERMINAL_PICK_RADIUS_PX + 9)
        if (hitTerm) {
          const pos = terminalWorldPos.get(hitTerm.key)
          if (pos) {
            benchInstruments.setProbeDragWorldPos(
              activeProbeDragColor,
              pos.clone().add(new THREE.Vector3(0, 0, 0.005)),
            )
          }
        } else {
          ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
          ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
          raycaster.setFromCamera(ndc, threeCamera)
          if (raycaster.ray.intersectPlane(cabinetPlane, planeHit)) {
            benchInstruments.setProbeDragWorldPos(
              activeProbeDragColor,
              planeHit.clone().add(new THREE.Vector3(0, 0, 0.05)),
            )
          }
        }
        renderer.domElement.style.cursor = 'grabbing'
        return
      }

      // 8. 3D Clamp Meter live drag onto wire
      if (dragMode === 'clamp-drag') {
        const px = evt.clientX - rect.left
        const py = evt.clientY - rect.top
        const hitWire = pickClosestWireByScreenPolyline(
          px,
          py,
          projectAllWirePolylines(rect),
          WIRE_SCREEN_PICK_TOLERANCE_PX + 6,
        )
        activeClampHoveredWireId = hitWire?.wireId ?? null
        let dragTargetPos: THREE.Vector3 | null = null
        if (hitWire) {
          const wireMid = resolveWireMidpointWorldPos(hitWire.wireId)
          if (wireMid) {
            dragTargetPos = new THREE.Vector3(wireMid[0], wireMid[1], wireMid[2])
          }
        }
        if (!dragTargetPos) {
          ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
          ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
          raycaster.setFromCamera(ndc, threeCamera)
          if (raycaster.ray.intersectPlane(cabinetPlane, planeHit)) {
            dragTargetPos = planeHit.clone().add(new THREE.Vector3(0, 0, 0.04))
          }
        }
        benchInstruments.setClampDragWorldPos(dragTargetPos, hitWire ? 0.95 : 0.48)
        renderer.domElement.style.cursor = hitWire ? 'crosshair' : 'grabbing'
        return
      }

      // 8b. 3D DMM rotary dial smooth drag-to-select across OFF/VAC/VDC/OHM/CONT
      if (dragMode === 'dmm-dial-drag' && activeDmmDialDrag) {
        const dragDeltaPx = evt.clientX - activeDmmDialDrag.startX
        const rawAngle = Math.max(-1.25, Math.min(1.25, activeDmmDialDrag.startAngle - dragDeltaPx * 0.016))
        benchInstruments.setDmmDialAngleOverride(rawAngle)
        const nextMode = dmmDialModeFromAngle(rawAngle)
        if (nextMode !== activeDmmDialDrag.lastMode) {
          activeDmmDialDrag.lastMode = nextMode
          options.onBenchMeterInteract?.({
            meterId: 'dmm',
            part: 'dial',
            targetMode: nextMode,
          })
        }
        renderer.domElement.style.cursor = 'ew-resize'
        return
      }

      // 9. Benchtop meter body reposition on ESD bench (with non-overlap collision clamping)
      if (dragMode === 'bench-meter-drag' && activeBenchMeterDrag) {
        ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
        ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
        raycaster.setFromCamera(ndc, threeCamera)
        if (raycaster.ray.intersectPlane(benchPlane, planeHit)) {
          activeBenchMeterDrag.currentPos = resolveBenchMeterCollisionPosition(
            activeBenchMeterDrag.meterId,
            [planeHit.x, planeHit.z],
            collectBenchObstacles(activeBenchMeterDrag.meterId),
          )
          syncBenchInstrumentsResolved()
        }
        renderer.domElement.style.cursor = 'grabbing'
        return
      }

      return
    }

    if (!shouldProjectHoverTerminals(toViewportDragKind(dragMode))) {
      clearWireHover()
      return
    }

    if (cameraCtrl.getState().mode !== 'focus') {
      if (hoveredTerminal) {
        hoveredTerminal = null
        hoverMarker.visible = false
        terminalHoverEmitter.emit(null)
        applyWireEmissives()
      }
      clearWireHover()
      emitNearbyBadges([])
      disposeRubberBand()
      renderer.domElement.style.cursor = 'default'
      return
    }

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
      clearWireHover()
      emitNearbyBadges([])
      return
    }

    if (dinPreviewSpec) {
      updateDinPlacementPreviewAtClientPos(evt.clientX, evt.clientY)
      renderer.domElement.style.cursor = lastValidDinPlacement ? 'copy' : 'not-allowed'
      return
    }

    // Normal focus hover: magnetic terminal detection + <= 4 nearby terminal badges + semantic cursor
    const px = evt.clientX - rect.left
    const py = evt.clientY - rect.top
    const projectedTerms = projectAllTerminals(rect)

    const hitTerm =
      activeTool === 'cutter' || layoutArrangeMode
        ? null
        : pickClosestTerminalWithinRadius(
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

    // Emit up to 4 non-overlapping nearby terminal badges (only when terminal tools active & >= 28px spaced)
    if (showMotorTerminalNumbers) {
      projectMotorNumbers()
    } else if (!layoutArrangeMode &&
      (activeTool === 'wire' || activeTool === 'screwdriver' || activeTool === 'probe' || meterProbeActive)) {
      const nearby = selectNearbyTerminalBadges(px, py, projectedTerms, {
        excludeKey: hoveredTerminal?.key ?? null,
      })
      emitNearbyBadges(nearby)
    } else {
      emitNearbyBadges([])
    }

    // Compute semantic cursor (zoom-in on < 14px dense devices, crosshair, pointer, grab)
    ndc.x = (px / Math.max(1, rect.width)) * 2 - 1
    ndc.y = -(py / Math.max(1, rect.height)) * 2 + 1
    raycaster.setFromCamera(ndc, threeCamera)
    const hoveredComponent = hitTerm ? null : raycastMountedComponentHit()
    const compHoverId = hitTerm?.componentId ?? hoveredComponent?.componentId
    const compMinSpacing = compHoverId
      ? computeMinDeviceTerminalSpacingPx(compHoverId, projectedTerms)
      : Infinity
    const needsTerminalZoom =
      (activeTool === 'wire' || activeTool === 'screwdriver' || activeTool === 'probe' || meterProbeActive) &&
      compMinSpacing < MIN_TERMINAL_PICK_SPACING_PX

    // Direct 3D wire hover highlight + endpoint badge projection (dim unrelated wires to 0.18 opacity)
    const wireHover =
      !hitTerm && !layoutArrangeMode && workstationGroup.visible && wireRuntimes.length > 0
        ? pickVisibleWire(px, py, rect, hoveredComponent)
        : null
    if (wireHover) {
      const prevHoveredWire = hoveredWireId
      hoveredWireId = wireHover.wireId
      if (prevHoveredWire !== hoveredWireId) {
        applyWireEmissives()
      }
    } else if (hoveredWireId !== null) {
      clearWireHover()
    }
    const meterHover = raycastBenchMeter()
    const overHandle =
      Boolean(selectedWireId && wireMidHandle.visible) &&
      raycaster.intersectObjects([wireFromHandle, wireToHandle, wireMidHandle], false).length > 0

    renderer.domElement.style.cursor = resolveSemanticViewportCursor({
      isDragging: false,
      isPanningOrOrbiting: false,
      tool: activeTool,
      meterProbeActive,
      layoutArrangeMode,
      overDenseTerminalDevice: needsTerminalZoom,
      overDraggableHandleOrDevice:
        overHandle ||
        Boolean(layoutArrangeMode && compHoverId) ||
        Boolean(meterHover && (meterHover.part.startsWith('probe:') || meterHover.meterId === 'clamp')),
      overInteractiveTarget: Boolean(hitTerm || wireHover || compHoverId || meterHover),
    })
  }

  const onPointerUp = (evt: PointerEvent): void => {
    const prevDragMode = dragMode
    const hadDragged = dragActivated
    const guardCompId = denseGuardComponentId
    const wasPrimaryClick = pointerDownButton === 0 && !hadDragged
    const wasShortRightClick = pointerDownButton === 2 && !hadDragged
    dragMode = 'none'
    dragActivated = false
    denseGuardComponentId = null
    pointerDownButton = -1

    // Release jog pushbutton / automation direct hold
    releaseAllHeldControls()

    // Release right-drag orbit with time-constant inertia (disabled when < 0.6m or reducedMotion)
    if (prevDragMode === 'right' && hadDragged && cameraCtrl.getState().mode === 'focus') {
      if (pendingOrbitDeltaAz !== 0 || pendingOrbitDeltaEl !== 0) {
        cameraCtrl.orbitFocus(pendingOrbitDeltaAz, pendingOrbitDeltaEl, 0)
        pendingOrbitDeltaAz = 0
        pendingOrbitDeltaEl = 0
        syncCameraTelemetry()
      }
      const now = performance.now()
      const recent = orbitVelSamples.filter((s) => now - s.t <= 100)
      orbitVelSamples = []
      if (recent.length > 0 && now - recent[recent.length - 1]!.t <= 60) {
        let sumAz = 0
        let sumEl = 0
        for (const s of recent) {
          sumAz += s.dAz
          sumEl += s.dEl
        }
        const spanSec = Math.max(0.016, (now - recent[0]!.t) / 1000)
        cameraCtrl.releaseOrbitInertia(sumAz / spanSec, sumEl / spanSec, { reducedMotion })
      }
      return
    }
    orbitVelSamples = []
    pendingOrbitDeltaAz = 0
    pendingOrbitDeltaEl = 0

    // Dense wire-tool focus guard: focus that device cleanly in one step (never panned cabinet)
    if (prevDragMode === 'dense-focus-guard') {
      if (guardCompId) {
        focusComponentById(guardCompId)
      }
      return
    }

    // Finish drag-to-wire (enforces < 14px dense-terminal spacing protection on drop target)
    if (prevDragMode === 'wire-drag') {
      const startKey = activeWireDragStartKey
      const wasNotified = wireDragNotified
      activeWireDragStartKey = null
      wireDragNotified = false
      if (hadDragged) {
        if (wasNotified) options.onWireDragStateChange?.(false)
        disposeRubberBand()
        const hitTerm = pickClosestTerminalWithinRadius(evt.clientX, evt.clientY, TERMINAL_PICK_RADIUS_PX + 8)
        if (startKey && hitTerm && hitTerm.key !== startKey) {
          const rect = renderer.domElement.getBoundingClientRect()
          const spacing = computeMinDeviceTerminalSpacingPx(hitTerm.componentId, projectAllTerminals(rect))
          if (spacing < MIN_TERMINAL_PICK_SPACING_PX) {
            focusComponentById(hitTerm.componentId)
            return
          }
          options.onWireDragCommit?.({ fromKey: startKey, toKey: hitTerm.key })
        }
        return
      }
    }

    // Finish wire endpoint rewire (enforces < 14px dense-terminal spacing protection on drop target)
    if (prevDragMode === 'wire-rewire' && activeRewireInfo) {
      const info = activeRewireInfo
      activeRewireInfo = null
      disposeRubberBand()
      if (hadDragged) {
        const hitTerm = pickClosestTerminalWithinRadius(evt.clientX, evt.clientY, TERMINAL_PICK_RADIUS_PX + 8)
        if (hitTerm && hitTerm.key !== info.anchorKey) {
          const rect = renderer.domElement.getBoundingClientRect()
          const spacing = computeMinDeviceTerminalSpacingPx(hitTerm.componentId, projectAllTerminals(rect))
          if (spacing < MIN_TERMINAL_PICK_SPACING_PX) {
            focusComponentById(hitTerm.componentId)
            return
          }
          options.onWireRewireCommit?.({
            wireId: info.wireId,
            end: info.end,
            targetComponentId: hitTerm.componentId,
            targetTerminalId: hitTerm.terminalId,
          })
        }
        return
      }
    }

    // Finish wire midpoint bend drag
    if (prevDragMode === 'wire-bend' && activeBendWireId) {
      const wId = activeBendWireId
      const bend = activeBendCurrent
      activeBendWireId = null
      activeBendCurrent = null
      activeBendObstacles = []
      if (hadDragged && bend) {
        options.onWireBendCommit?.(wId, bend)
        return
      }
    }

    // Finish mounted device 3D drag rearrangement
    if (prevDragMode === 'device-drag' && activeDeviceDrag) {
      const drag = activeDeviceDrag
      activeDeviceDrag = null
      const rt = mountedDevices.get(drag.componentId)
      if (rt) {
        if (hadDragged && drag.valid) {
          syncBackplaneContactShadows()
          refreshTerminalIndexAndFocusRing()
          options.onComponentMoveCommit?.({
            componentId: drag.componentId,
            position: drag.currentPos,
            railId: drag.currentRailId,
          })
          return
        }
        // Snap back cleanly on invalid overlap or cancelled click
        rt.container.position.set(drag.startPos[0], drag.startPos[1], drag.startPos[2])
        syncBackplaneContactShadows()
      }
      if (hadDragged) return
    }

    // Finish knob vertical drag
    if (prevDragMode === 'knob-drag') {
      activeKnobDragCompId = null
      if (hadDragged) return
    }

    // Finish 3D bench DMM probe drag
    if (prevDragMode === 'probe-drag' && activeProbeDragColor) {
      const color = activeProbeDragColor
      activeProbeDragColor = null
      benchInstruments.setProbeDragWorldPos(color, null)
      if (hadDragged) {
        const hitTerm = pickClosestTerminalWithinRadius(evt.clientX, evt.clientY, TERMINAL_PICK_RADIUS_PX + 9)
        options.onBenchProbeDrop?.({ color, terminalKey: hitTerm?.key ?? null })
        return
      }
    }

    // Finish 3D DMM rotary dial drag
    if (prevDragMode === 'dmm-dial-drag') {
      activeDmmDialDrag = null
      benchInstruments.setDmmDialAngleOverride(null)
      if (hadDragged) {
        return
      }
    }

    // Finish 3D clamp meter drag
    if (prevDragMode === 'clamp-drag') {
      const hoveredWire = activeClampHoveredWireId
      activeClampHoveredWireId = null
      benchInstruments.setClampDragWorldPos(null, 0)
      syncBenchInstrumentsResolved(0)
      if (hadDragged) {
        options.onClampWireDrop?.(hoveredWire)
        return
      }
    }

    // Finish bench meter reposition drag
    if (prevDragMode === 'bench-meter-drag' && activeBenchMeterDrag) {
      const drag = activeBenchMeterDrag
      activeBenchMeterDrag = null
      if (hadDragged) {
        options.onBenchMeterMoveCommit?.(drag.meterId, drag.currentPos)
        return
      }
    }

    // Short right-click -> 3D device / wire context menu
    if (wasShortRightClick && evt.target === renderer.domElement && cameraCtrl.getState().mode === 'focus') {
      const rect = renderer.domElement.getBoundingClientRect()
      ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
      ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
      raycaster.setFromCamera(ndc, threeCamera)
      const componentHit = raycastMountedComponentHit()
      const wireHit = pickVisibleWire(evt.clientX - rect.left, evt.clientY - rect.top, rect, componentHit)
      if (wireHit) {
        options.onWireContextMenu?.(wireHit.wireId, evt.clientX, evt.clientY)
        return
      }
      const compId = componentHit?.componentId
      if (compId) {
        options.onDeviceContextMenu?.(compId, evt.clientX, evt.clientY)
        return
      }
    }

    if (wasPrimaryClick && evt.target === renderer.domElement) {
      handlePrimaryClick(evt)
    }
  }

  const onDoubleClick = (evt: MouseEvent): void => {
    if (cameraCtrl.getState().mode !== 'focus') return
    const rect = renderer.domElement.getBoundingClientRect()
    ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
    ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    raycaster.setFromCamera(ndc, threeCamera)

    // Double-click selected wire midpoint handle -> reset bendOffset to auto-routed path
    if (selectedWireId && wireMidHandle.visible) {
      if (raycaster.intersectObject(wireMidHandle, false).length > 0) {
        options.onWireBendCommit?.(selectedWireId, undefined)
        return
      }
    }

    // Double-click benchtop 3D meter -> smooth POI focus on that meter
    const meterHit = workstationGroup.visible ? raycastBenchMeter() : null
    if (meterHit) {
      focusBenchMeter(meterHit.meterId)
      options.onDoubleClickFocus?.(meterHit.meterId === 'dmm' ? '台式万用表' : meterHit.meterId === 'clamp' ? '钳形电流表' : '光电转速表')
      return
    }

    // Double-click 3D mounted device -> smooth POI focus (and auto-cancel accidental wire start)
    const compId = workstationGroup.visible ? raycastMountedComponent() : null
    if (compId) {
      const rt = mountedDevices.get(compId)
      focusComponentById(compId)
      options.onDoubleClickFocus?.(rt?.spec.designator ?? compId)
      return
    }

    // Double-click 3D automation mechanism -> smooth POI focus on that mechanism (R9d)
    const autoHit = islandGroup.visible ? automationStage.pickTarget(raycaster) : null
    if (autoHit) {
      cameraCtrl.setFocusPoi([autoHit.hitPoint.x, autoHit.hitPoint.y, autoHit.hitPoint.z], {
        distance: 0.72,
        orbitKind: 'island',
        reducedMotion,
      })
      syncCameraTelemetry(performance.now(), true)
      options.onDoubleClickFocus?.(autoHit.partId ?? '工艺机构')
    }
  }

  const onWheel = (evt: WheelEvent): void => {
    if (cameraCtrl.getState().mode !== 'focus') return
    evt.preventDefault()
    userInteractedWithStageCamera = true
    const rect = renderer.domElement.getBoundingClientRect()
    ndc.x = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
    ndc.y = -((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    raycaster.setFromCamera(ndc, threeCamera)

    const rayTargets: THREE.Object3D[] = []
    if (workstationGroup.visible) {
      rayTargets.push(devicesGroup, benchInstruments.root, backplane, cabinetBench.topMesh)
    }
    if (islandGroup.visible) {
      rayTargets.push(automationStage.root, islandBench.deckMesh, islandBench.woodTop)
    }
    let cursorPoint: Vec3 | undefined
    const hits = rayTargets.length > 0 ? raycaster.intersectObjects(rayTargets, true) : []
    if (hits.length > 0) {
      const p = hits[0]!.point
      cursorPoint = [p.x, p.y, p.z]
    } else if (workstationGroup.visible && raycaster.ray.intersectPlane(cabinetPlane, planeHit)) {
      cursorPoint = [planeHit.x, planeHit.y, planeHit.z]
    }
    const normDeltaY = normalizeWheelDeltaYToPx(evt.deltaY, evt.deltaMode, rect.height)
    const bounds = cameraCtrl.getOrbitBounds()
    const deltaDist = computeExponentialZoomDeltaDistance(
      cameraCtrl.getOrbitDistance(),
      normDeltaY,
      bounds.minDistance,
      bounds.maxDistance,
    )
    cameraCtrl.dollyFocusToPoint(deltaDist, cursorPoint)
    syncCameraTelemetry()
  }

  const onWindowBlur = (): void => {
    cancelActiveDragAndInertia()
  }

  renderer.domElement.addEventListener('contextmenu', onContextMenu)
  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  renderer.domElement.addEventListener('dblclick', onDoubleClick)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', cancelActiveDragAndInertia)
  window.addEventListener('blur', onWindowBlur)
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false })

  const isLowStageStrip = () => container.clientHeight > 0 && container.clientHeight <= 270
  let wasLowStageStrip = isLowStageStrip()
  const resizeObserver = new ResizeObserver(() => {
    if (disposed || !renderer) return
    const w = Math.max(1, container.clientWidth)
    const h = Math.max(1, container.clientHeight)
    threeCamera.aspect = w / h
    threeCamera.updateProjectionMatrix()
    renderer.setSize(w, h)
    const lowStrip = isLowStageStrip()
    if (lowStrip !== wasLowStageStrip && automationStage.getActiveSceneId() === 'A-14' &&
        !userInteractedWithStageCamera && cameraCtrl.getState().focusedTargetId === 'automation-stage-fit') {
      focusAutomationStageRef()
    }
    wasLowStageStrip = lowStrip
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
    if (pendingOrbitDeltaAz !== 0 || pendingOrbitDeltaEl !== 0) {
      cameraCtrl.orbitFocus(pendingOrbitDeltaAz, pendingOrbitDeltaEl, 0)
      pendingOrbitDeltaAz = 0
      pendingOrbitDeltaEl = 0
    }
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

    const dtSec = dtMs / 1000
    stepDeviceKinematics(dtSec)
    benchInstruments.step(dtSec)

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

        if (options.onGuideHintProjected && nowMs - lastGuideHintEmitMs >= 50) {
          lastGuideHintEmitMs = nowMs
          const w = Math.max(1, container.clientWidth)
          const h = Math.max(1, container.clientHeight)
          const pA = fromPos.clone().add(new THREE.Vector3(0, 0, 0.012)).project(threeCamera)
          const pB = toPos.clone().add(new THREE.Vector3(0, 0, 0.012)).project(threeCamera)
          const startX = Math.round(((pA.x + 1) * 0.5) * w)
          const startY = Math.round(((-pA.y + 1) * 0.5) * h)
          const endX = Math.round(((pB.x + 1) * 0.5) * w)
          const endY = Math.round(((-pB.y + 1) * 0.5) * h)
          const startVisible = pA.z >= -1 && pA.z <= 1 && startX >= 0 && startX <= w && startY >= 0 && startY <= h
          const endVisible = pB.z >= -1 && pB.z <= 1 && endX >= 0 && endX <= w && endY >= 0 && endY <= h
          const sig = `${activeGuideHint.fromKey}|${activeGuideHint.toKey}|${startX},${startY},${startVisible ? 1 : 0}|${endX},${endY},${endVisible ? 1 : 0}`
          if (sig !== lastGuideHintEmittedSig) {
            lastGuideHintEmittedSig = sig
            options.onGuideHintProjected({
              fromKey: activeGuideHint.fromKey,
              toKey: activeGuideHint.toKey,
              startX,
              startY,
              endX,
              endY,
              startVisible,
              endVisible,
            })
          }
        }
      }
    } else if (options.onGuideHintProjected && lastGuideHintEmittedSig !== '') {
      lastGuideHintEmittedSig = ''
      options.onGuideHintProjected(null)
    }

    renderer.render(scene, threeCamera)
    projectHoveredWire()
    if (showMotorTerminalNumbers && nowMs - lastTagEmitMs >= 64) projectMotorNumbers()

    // Project true 3D I/O tag anchors at ~16Hz (DOM `layoutNonOverlappingIoTags` owns clamping & anti-overlap
    // so leader anchor dots remain pinned to the actual 3D signal head / pushbutton instead of pre-shifted coords).
    if (options.onAutomationTagsUpdate && nowMs - lastTagEmitMs >= 64) {
      lastTagEmitMs = nowMs
      const w = Math.max(1, container.clientWidth)
      const h = Math.max(1, container.clientHeight)
      const rawTags = automationStage.projectTagAnchors(threeCamera, w, h)
      automationTagsEmitter.emit(rawTags)
    }

    rafId = requestAnimationFrame(animate)
  }

  const focusAutomationStage = (): void => {
    automationStage.root.updateWorldMatrix(true, true)
    const box = new THREE.Box3().setFromObject(automationStage.root)
    if (box.isEmpty()) {
      const fallbackAz = 0.14
      const fallbackEl = 0.36
      const fallbackDist = 1.24
      const cosE = Math.cos(fallbackEl)
      const look: Vec3 = [2.35, 1.12, -1.55]
      enterWorkstationFocus({
        id: 'automation-stage-fit',
        label: '工艺岛台视角',
        orbitKind: 'island',
        cameraPosition: [
          look[0] + Math.sin(fallbackAz) * cosE * fallbackDist,
          look[1] + Math.sin(fallbackEl) * fallbackDist,
          look[2] + Math.cos(fallbackAz) * cosE * fallbackDist,
        ],
        lookAt: look,
      })
      return
    }
    const isLowStrip = isLowStageStrip()
    const sceneId = automationStage.getActiveSceneId()
    const isTrafficIntersection = sceneId === 'A-03'
    const isReactorPreview = isLowStrip && sceneId === 'A-14'
    const framedBox = box.clone()
    if (isTrafficIntersection) {
      // Elevate and zoom closely onto the flat crossroad deck + field console, cropping away drawers, desk edge & rear rail
      framedBox.min.y = Math.max(0.84, framedBox.min.y)
      framedBox.expandByVector(new THREE.Vector3(0.02, 0.03, 0.02))
    } else if (isLowStrip) {
      // In `plc_coding` wide low-height strips, focus tightly on tabletop + active mechanism
      // so compact scenes (e.g. A-01 7-segment display) stay large and crisp instead of shrinking.
      framedBox.min.y = Math.max(0.83, Math.min(framedBox.min.y, 0.855))
      if (!isReactorPreview) framedBox.expandByVector(new THREE.Vector3(0.08, 0.03, 0.08))
    } else {
      // Include bevelled oak tabletop edge & drawer upper profile so small/large scenes alike
      // sit solidly grounded on the physical island bench while mechanisms stay dominant hero.
      framedBox.min.y = Math.min(framedBox.min.y, 0.68)
      framedBox.min.x = Math.min(framedBox.min.x, 1.48)
      framedBox.max.x = Math.max(framedBox.max.x, 3.22)
      framedBox.min.z = Math.min(framedBox.min.z, -2.06)
      framedBox.max.z = Math.max(framedBox.max.z, -1.10)
      framedBox.expandByVector(new THREE.Vector3(0.025, 0.025, 0.025))
    }
    const center = framedBox.getCenter(new THREE.Vector3())
    const azimuth = isTrafficIntersection ? 0.04 : isLowStrip ? 0.12 : 0.15
    const stripElevation = isReactorPreview ? 0.14 : 0.30
    const elevation = isTrafficIntersection ? (isLowStrip ? 0.56 : 0.68) : (isLowStrip ? stripElevation : 0.41)
    const dist = isTrafficIntersection
      ? Math.max(
          0.95,
          Math.min(
            isLowStrip ? 1.38 : 1.46,
            computeTightFramingDistance(framedBox, azimuth, elevation, 0.88, 0.22),
          ),
        )
      : isLowStrip
        ? Math.max(
            0.74,
            Math.min(1.56, computeTightFramingDistance(framedBox, azimuth, elevation, 0.88, 0.24)),
          )
        : Math.max(
            1.18,
            Math.min(1.92, computeTightFramingDistance(framedBox, azimuth, elevation, 0.85, 0.24)),
          )
    const cosE = Math.cos(elevation)
    const stripOffsetY = isReactorPreview ? -0.03 : 0.02
    const lookY = center.y + (isTrafficIntersection ? -0.02 : isLowStrip ? stripOffsetY : 0.05)
    enterWorkstationFocus({
      id: 'automation-stage-fit',
      label: '工艺岛台视角',
      orbitKind: 'island',
      cameraPosition: [
        center.x + Math.sin(azimuth) * cosE * dist,
        lookY + Math.sin(elevation) * dist,
        center.z + Math.cos(azimuth) * cosE * dist,
      ],
      lookAt: [center.x, lookY, center.z],
    })
  }
  focusAutomationStageRef = focusAutomationStage
  let lastAutomationSceneId: string | null = null

  syncCameraTelemetry()
  rafId = requestAnimationFrame(animate)

  return {
    webglAvailable: true,
    camera: cameraCtrl,
    focusRing,
    enterWorkstationFocus,
    exitWorkstationFocus,
    focusAnchorById,
    focusComponentById,
    focusTerminalPair,
    focusCabinetContent,
    focusBenchOverview,
    focusMotorBench,
    focusBenchMeter,
    setStageBayMode: applyStageBayMode,
    setCabinetBoardPreset: (preset) => {
      if (activeCabinetBoardPreset === preset) return
      activeCabinetBoardPreset = preset
      activeDinRails = getCabinetDin35Rails(preset)
      activeCabinetDuctLayout = getCabinetDuctLayout(preset)
      compactBoardGroup.visible = preset === 'compact'
      backplaneMaterial.color.set(
        preset === 'compact'
          ? currentTheme === 'dark'
            ? '#7b8794'
            : '#cbd5e1'
          : '#ffffff',
      )
      rebuildDinRailsGeometry(activeDinRails)
      rebuildPvcDuctGeometry(activeCabinetDuctLayout)
      if (currentWires.length > 0) {
        rebuildWireMeshes(currentWires)
      }
    },
    syncSceneLayout,
    syncWires: (wires) => {
      currentWires = wires
      wireSyncGuard.sync(wires)
      if (hoveredTerminal) {
        const counts = countTerminalWires(hoveredTerminal.key)
        if (
          counts.wireCount !== hoveredTerminal.wireCount ||
          counts.hasUnfastenedWire !== hoveredTerminal.hasUnfastenedWire
        ) {
          hoveredTerminal = {
            ...hoveredTerminal,
            wireCount: counts.wireCount,
            hasUnfastenedWire: counts.hasUnfastenedWire,
          }
          terminalHoverEmitter.emit(hoveredTerminal)
        }
      }
    },
    forceRebuildWires: (wires) => {
      activeBendWireId = null
      activeBendCurrent = null
      rebuildWireMeshes(wires)
    },
    applySimulationSnapshot,
    applyAutomationSnapshot: (snap) => {
      const nextSceneId =
        snap && snap.sceneId !== 'A-09' && snap.sceneId !== 'A-10' ? snap.sceneId : null
      if (nextSceneId !== lastAutomationSceneId) {
        lastAutomationSceneId = nextSceneId
        pendingAutoFrameStageSceneId = nextSceneId
        userInteractedWithStageCamera = false
      }
      automationStage.applySnapshot(snap)
    },
    setProbeMarkers: (state) => {
      probeState = state
      updateProbeMarkerMeshes()
    },
    syncBenchMeters: (input) => {
      latestBenchMetersInput = input
      updateProbeMarkerMeshes()
    },
    projectClientToBenchPosition,
    triggerDmmSparkAtTerminal: (terminalKeyStr) => {
      if (!terminalKeyStr) return
      const pos = terminalWorldPos.get(terminalKeyStr)
      if (pos) {
        benchInstruments.triggerSparkAt([pos.x, pos.y, pos.z])
      }
    },
    setActiveTool: (tool) => {
      activeTool = tool
      if (tool !== 'wire') {
        disposeRubberBand()
      }
    },
    setMeterProbeActive: (active) => {
      meterProbeActive = active
    },
    setLayoutArrangeMode: (enabled) => {
      layoutArrangeMode = enabled
      if (enabled) {
        emitNearbyBadges([])
      }
    },
    setDinPlacementPreview: (spec) => {
      dinPreviewSpec = spec
      if (!spec) {
        dinGhostBox.visible = false
        disposeDinGhostGlb()
        lastValidDinPlacement = null
        renderer.domElement.style.cursor = 'default'
      } else {
        loadDinGhostGlb(spec)
      }
    },
    updateDinDragClientPos: (clientX, clientY) => {
      return updateDinPlacementPreviewAtClientPos(clientX, clientY)
    },
    commitDinDragDrop: (clientX, clientY) => {
      if (!dinPreviewSpec) return null
      updateDinPlacementPreviewAtClientPos(clientX, clientY)
      const placement = lastValidDinPlacement
      dinPreviewSpec = null
      dinGhostBox.visible = false
      disposeDinGhostGlb()
      lastValidDinPlacement = null
      renderer.domElement.style.cursor = 'default'
      return placement
    },
    setHighlightedWire: (wireId) => {
      highlightedWireId = wireId
      applyWireEmissives()
    },
    setSelectedWire: (wireId) => {
      selectedWireId = wireId
      applyWireEmissives()
      refreshSelectedWireHandles()
    },
    setMotorTerminalNumbers: (visible) => {
      showMotorTerminalNumbers = visible
      if (!visible) emitNearbyBadges([])
    },
    setDuctCoversOpen: (open) => {
      ductCoversOpen = open
      ductCoversGroup.visible = !open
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
    focusAutomationStage,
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
      disposeDinGhostGlb()
      cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', cancelActiveDragAndInertia)
      window.removeEventListener('blur', onWindowBlur)
      renderer.domElement.removeEventListener('contextmenu', onContextMenu)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('dblclick', onDoubleClick)
      renderer.domElement.removeEventListener('wheel', onWheel)
      clearWireMeshes()
      for (const mat of wireMaterialPool.values()) {
        mat.dispose()
      }
      wireMaterialPool.clear()
      sharedLooseRingGeo.dispose()
      sharedLooseRingMat.dispose()
      sharedUnitQuadGeo.dispose()
      sharedEmitterOrbGeo.dispose()
      backplaneContactShadowMat.dispose()
      emitterGlowMat.dispose()
      backplaneContactShadows.dispose()
      emitterGlowInstanced.dispose()
      oakTexAbort.abort()
      cabinetBench.dispose()
      islandBench.dispose()
      studioShadowFloorMat.dispose()
      worktopShadowMat.dispose()
      floorLineMat.dispose()
      wireHandleEndGeo.dispose()
      wireHandleEndMat.dispose()
      wireMidHandleGeo.dispose()
      wireMidHandleMat.dispose()
      neonVoltagePencil.dispose()
      benchInstruments.dispose()
      disposeRubberBand()
      disposeGuideArcGroup()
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
      fallbackOakTex?.dispose()
      loadedOakTex?.dispose()
      contactShadowTex?.dispose()
      backplaneShadowTex?.dispose()
      indicatorGlowTex?.dispose()
      railTexLight?.dispose()
      railTexDark?.dispose()
      ductTexLight?.dispose()
      ductTexDark?.dispose()
      clearGroupMeshes(dinRailsGroup)
      clearGroupMeshes(compactBoardGroup)
      clearGroupMeshes(ductBodyGroup)
      clearGroupMeshes(ductCoversGroup)
      compactBoardPlateMat.dispose()
      compactBoardFrameMat.dispose()
      dinCarrierMat.dispose()
      ductMaterial.dispose()
      ductBackMaterial.dispose()
      ductCoverMaterial.dispose()
      peStripeTex?.dispose()
      renderer.dispose()
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement)
      }
    },
  }
}
