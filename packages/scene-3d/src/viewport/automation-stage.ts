import * as THREE from 'three'
import { A03_TRAFFIC_ROAD_GEOMETRY, CARTON_CONVEYOR, MAIL_CONVEYOR } from '@plc-sim/core'
import {
  disposeObject3DResources,
  loadGlbAssetWithAnchors,
  type LoadedGlbAsset,
} from '../loader/glb-loader'
import { applySevenSegSegmentMaterial, extractNativeSevenSegMeshes } from './seven-seg-native'

/** Reuses the validated Auer ZMR-4ZDC-ZDE manufacturer CAD signal tower GLB asset. */
const SIGNAL_TOWER_GLB_URL = '/assets/cabinet/alarm-seg7-beacon.glb'
/** Reuses the validated ETISIG NSE-PB2I 22mm push-button CAD GLB for field control stations. */
const FIELD_BUTTON_GLB_URL = '/assets/cabinet/push-button-sb.glb'

export interface AutomationFieldControlSpec {
  readonly controlId: string
  readonly portId?: string
  readonly label: string
  readonly colorHex: string
  /** True when bound to mounted DIN35 cabinet hardware (A-09 / A-10) instead of island apron. */
  readonly mountedCabinet?: boolean
}

/**
 * Declarative 3D direct-click field controls across ALL 20 benchmark automation scenes (A-01..A-20).
 * Every controlId matches `BENCHMARK_SCENE_REGISTRY[sceneId].operatorControls` so clicking/holding
 * in 3D synchronizes bidirectionally with the bottom operator bar and PLC DI image.
 */
export const AUTOMATION_SCENE_FIELD_CONTROLS: Readonly<
  Record<string, readonly AutomationFieldControlSpec[]>
> = {
  'A-01': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动 SB1', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止 SB2', colorHex: '#ef4444' },
    { controlId: 'btn_reset', portId: 'btn_reset', label: '清零 SB3', colorHex: '#f59e0b' },
  ],
  'A-02': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
    { controlId: 'btn_reset', portId: 'btn_reset', label: '复位', colorHex: '#f59e0b' },
  ],
  'A-03': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
    { controlId: 'btn_night_flash', portId: 'btn_night_flash', label: '黄闪', colorHex: '#f59e0b' },
    { controlId: 'btn_emergency_red', portId: 'btn_emergency_red', label: '全红', colorHex: '#dc2626' },
  ],
  'A-04': [
    { controlId: 'btn_auto_start', portId: 'btn_auto_start', label: '自动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
  ],
  'A-05': [
    { controlId: 'btn_host_start', portId: 'btn_host_start', label: '主持开始', colorHex: '#22c55e' },
    { controlId: 'btn_host_reset', portId: 'btn_host_reset', label: '主持复位', colorHex: '#f59e0b' },
  ],
  'A-06': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
  ],
  'A-07': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
  ],
  'A-08': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
    { controlId: 'btn_reset', portId: 'btn_reset', label: '复位', colorHex: '#f59e0b' },
  ],
  'A-09': [
    { controlId: 'btn_estop', portId: 'btn_estop', label: '急停 SB0', colorHex: '#dc2626', mountedCabinet: true },
    { controlId: 'vfd_fault_in', portId: 'vfd_fault_in', label: '变频故障', colorHex: '#f59e0b', mountedCabinet: true },
  ],
  'A-10': [
    { controlId: 'btn_estop', portId: 'btn_estop', label: '急停 SB0', colorHex: '#dc2626', mountedCabinet: true },
    { controlId: 'vfd_fault_in', portId: 'vfd_fault_in', label: '变频故障', colorHex: '#f59e0b', mountedCabinet: true },
  ],
  'A-11': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
    { controlId: 'sel_mode_chase', portId: 'sel_mode_chase', label: '对称追逐', colorHex: '#38bdf8' },
    { controlId: 'sel_mode_strobe', portId: 'sel_mode_strobe', label: '交替频闪', colorHex: '#a855f7' },
  ],
  'A-12': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
    { controlId: 'sel_mode_a', portId: 'sel_mode_a', label: '花型 A', colorHex: '#38bdf8' },
  ],
  'A-13': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
  ],
  'A-14': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
  ],
  'A-15': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
  ],
  'A-16': [
    { controlId: 'btn_estop', portId: 'btn_estop', label: '急停 SB0', colorHex: '#dc2626' },
    { controlId: 'btn_chuck_mag', portId: 'btn_chuck_mag', label: '充磁 SB1', colorHex: '#22c55e' },
    { controlId: 'btn_chuck_demag', portId: 'btn_chuck_demag', label: '退磁 SB2', colorHex: '#f59e0b' },
  ],
  'A-17': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
    { controlId: 'btn_estop', portId: 'btn_estop', label: '急停', colorHex: '#dc2626' },
  ],
  'A-18': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
  ],
  'A-19': [
    { controlId: 'btn_estop', portId: 'btn_estop', label: '急停 SB0', colorHex: '#dc2626' },
    { controlId: 'btn_car_f1', portId: 'btn_car_f1', label: '1F', colorHex: '#38bdf8' },
    { controlId: 'btn_car_f2', portId: 'btn_car_f2', label: '2F', colorHex: '#38bdf8' },
    { controlId: 'btn_car_f3', portId: 'btn_car_f3', label: '3F', colorHex: '#38bdf8' },
  ],
  'A-20': [
    { controlId: 'btn_start', portId: 'btn_start', label: '启动', colorHex: '#22c55e' },
    { controlId: 'btn_stop', portId: 'btn_stop', label: '停止', colorHex: '#ef4444' },
    { controlId: 'btn_reset', portId: 'btn_reset', label: '复位', colorHex: '#f59e0b' },
  ],
}

export interface ProjectedAutomationTagAnchor {
  readonly key: string
  readonly screenX: number
  readonly screenY: number
  readonly visible: boolean
}

export const BENCHMARK_SCENE_GLB_URLS = {
  sevenSegDisplay: '/assets/scenes/seven-seg-display.glb',
  trafficLight: '/assets/scenes/traffic-light.glb',
  trafficIntersection: '/assets/scenes/traffic-intersection.glb',
  trafficCar: '/assets/scenes/traffic-car.glb',
  trafficTaxi: '/assets/scenes/traffic-taxi.glb',
  waterTower: '/assets/scenes/water-tower.glb',
  waterReservoir: '/assets/scenes/water-reservoir.glb',
  waterPump: '/assets/scenes/water-pump.glb',
  conveyorBelt: '/assets/scenes/conveyor-belt.glb',
  workpieceCrate: '/assets/scenes/workpiece-crate.glb',
  robotArm6Axis: '/assets/scenes/robot-arm-6axis.glb',
  mixingTank: '/assets/scenes/mixing-tank.glb',
  reactorVessel: '/assets/scenes/reactor-vessel.glb',
  elevatorCabin: '/assets/scenes/elevator-cabin.glb',
  surfaceGrinder: '/assets/scenes/surface-grinder.glb',
  gantryFrame: '/assets/scenes/gantry-frame.glb',
  stageDeck: '/assets/scenes/stage-deck.glb',
  stageSpotlight: '/assets/scenes/stage-spotlight.glb',
  stageMovingHead: '/assets/scenes/stage-moving-head.glb',
  transferCart: '/assets/scenes/transfer-cart.glb',
  cardboardCarton: '/assets/scenes/cardboard-carton.glb',
  pneumaticPusher: '/assets/scenes/pneumatic-pusher.glb',
  opticalScanner: '/assets/scenes/optical-scanner.glb',
  feedHopper: '/assets/scenes/feed-hopper.glb',
  buzzerPodium: '/assets/scenes/buzzer-podium.glb',
  shaftStructure: '/assets/scenes/shaft-structure.glb',
  fountainBasin: '/assets/scenes/fountain-basin.glb',
  platingTank: '/assets/scenes/plating-tank.glb',
  platingBasket: '/assets/scenes/plating-basket.glb',
  platingHoist: '/assets/scenes/plating-hoist.glb',
  railTrack: '/assets/scenes/rail-track.glb',
  sortingBin: '/assets/scenes/sorting-bin.glb',
  sortingChute: '/assets/scenes/sorting-chute.glb',
  parallelGripper: '/assets/scenes/parallel-gripper.glb',
  processTube: '/assets/scenes/process-tube.glb',
  metalWorkpiece: '/assets/scenes/metal-workpiece.glb',
} as const

export interface ViewportSpilledWorkpiece {
  readonly id: number
  readonly xOffsetNorm: number
  readonly yDropM: number
  readonly zOffsetM: number
  readonly tiltRad: number
}

export interface ViewportAutomationMetrics {
  readonly quizWinnerSeat?: number
  readonly armXNorm?: number
  readonly armZNorm?: number
  readonly armClamped?: boolean
  readonly armHolding?: boolean
  readonly armExchange?: number
  readonly mailSortedCounts?: readonly [number, number, number]
  readonly mailTransfer?: { readonly chute: number; readonly progress: number; readonly positionM: number }
  readonly productFall?: number
  readonly platingTankIndex?: number
  readonly cartStation?: number
  readonly packedBoxCount?: number
  readonly itemsInCurrentBox?: number
  readonly mixColorHex?: string
  readonly fountainJets?: readonly [number, number, number, number]
  readonly reactorTempC?: number
  readonly reactorPressureMpa?: number
  readonly reactorHeaterPct?: number
  readonly pipePressureMpa?: number
  readonly activePumpCount?: number
  readonly grinderChuckActive?: boolean
  readonly grinderWheelRunning?: boolean
  readonly grinderTableNorm?: number
  readonly elevatorFloor?: number
  readonly elevatorDoorOpen01?: number
}

/**
 * Decoupled visual snapshot contract for the 3D automation bench overlay
 * (keeps `@plc-sim/scene-3d` strictly independent of `@plc-sim/sim-worker`).
 *
 * All industrial equipment across A-01..A-20 is loaded strictly from ready-made `.glb`
 * assets under `/assets/scenes/*.glb`; only dynamic process media (live liquid columns,
 * parabolic fountain jets, and emissive LED indicator overlays) are updated procedurally.
 */
export interface ViewportAutomationSnapshot {
  readonly sceneId: string
  readonly emitters: readonly {
    readonly id: string
    readonly channels: Readonly<Record<string, boolean>>
    readonly decodedDigit?: number | null
  }[]
  readonly tanks: readonly {
    readonly id: string
    readonly level01: number
    readonly overflowing: boolean
  }[]
  readonly conveyors: readonly {
    readonly id: string
    readonly running: boolean
    readonly lengthM: number
    readonly itemPositions: readonly number[]
    readonly piledCount?: number
    readonly spilledItems?: readonly ViewportSpilledWorkpiece[]
    readonly overflowCount: number
    readonly jammed?: boolean
  }[]
  readonly actuators?: readonly {
    readonly id: string
    readonly positionM: number
    readonly normalized01: number
  }[]
  readonly sensors: readonly {
    readonly id: string
    readonly triggered: boolean
  }[]
  readonly safetyAlarmCount: number
  readonly vehicles?: readonly {
    readonly id: string
    readonly axis: 'EW' | 'NS'
    readonly pos: number
    readonly stopped: boolean
  }[]
  readonly metrics?: ViewportAutomationMetrics
  readonly operatorControls?: Readonly<Record<string, number | boolean>>
}

// Local coordinates relative to the Scheme-A Right Bay Industrial Process Island
// (`this.root` sits at world X = +2.35, Y = 0.86, Z = -1.55 with 1.38x industrial scale).
const ISLAND_WORLD_X = 2.35
const ISLAND_WORLD_Y = 0.86
const ISLAND_WORLD_Z = -1.55
const ISLAND_LOCAL_SCALE = 1.38
const STAGE_BASE_Y = 0.0
const STAGE_CENTER_Z = 0.0
const ARM_BELT_SCALE = 0.84
const ARM_PICK_HEIGHT = 0.132 * ARM_BELT_SCALE
const ARM_PICK_DEPTH = 0.035
const ARM_PICK_X = Math.sqrt(0.1854 ** 2 + 0.1298 ** 2 - ARM_PICK_DEPTH ** 2)
const SORT_BELT_SPAN = 0.54
const SORT_CHUTE_X = MAIL_CONVEYOR.chuteStartM.map((position) => SORT_BELT_SPAN * (position / MAIL_CONVEYOR.lengthM - 0.5))
const BOX_BELT_SPAN = 0.44
const BOX_DOCK_X = 0.04
const BOX_STOP_X = BOX_DOCK_X + 0.049
const BOX_BELT_START = BOX_DOCK_X - BOX_BELT_SPAN * CARTON_CONVEYOR.dockStartM / CARTON_CONVEYOR.lengthM
const BOX_FLOOR = 0.132
const PRODUCT_BELT_HEIGHT = 0.42
const WATER_PUMP_PORTS = { inletX: -0.10528, inletY: 0.09582, outletX: -0.06136, outletY: 0.16 } as const
const PARALLEL_PUMPS = [-0.086, 0.154] as const
export const A18_CART_FIT = {
  stationSpan: 0.72,
  trackScaleX: 0.52 / 0.46,
  trackScaleZ: 0.0216 / 0.07764,
  cartScaleX: 0.84 / 0.54,
  cartScaleY: 0.84 / 1.18,
  railTop: 0.048674,
  treadAboveFlange: 0.00066,
  supportHeight: 0.138,
  supportDepth: 0.166,
  supportWidth: 0.014,
} as const
export const PLATING_PICK_PORTS = { trolley: 'sq_up', basket: 'sq_down', gantry: 'sq_home' } as const

/**
 * Exact sight-tube graduation heights for `A-04` water tower & reservoir level probes
 * (`S1–S4`), mathematically aligned with `benchmark-scenes.ts` trigger thresholds
 * (`0.85 / 0.30` on tower `[0.17..0.41]` and `0.85 / 0.20` on reservoir `[0.01..0.21]`).
 */
export interface A04SightTubeProbeSpec {
  readonly sensorId:
    | 'sensor_s1_tower_high'
    | 'sensor_s2_tower_low'
    | 'sensor_s3_pool_high'
    | 'sensor_s4_pool_low'
  readonly tankId: 'high_water_tower' | 'ground_pool'
  readonly thresholdLevel01: number
  readonly tubeX: number
  readonly tubeBottomY: number
  readonly tubeHeight: number
  readonly tubeZ: number
  readonly tubeRadius: number
  readonly probeY: number
  readonly sideDir: 1 | -1
}

export const A04_LEVEL_PROBE_SPECS: readonly A04SightTubeProbeSpec[] = [
  {
    sensorId: 'sensor_s1_tower_high',
    tankId: 'high_water_tower',
    thresholdLevel01: 0.85,
    tubeX: 0.26,
    tubeBottomY: STAGE_BASE_Y + 0.17,
    tubeHeight: 0.24,
    tubeZ: STAGE_CENTER_Z + 0.17,
    tubeRadius: 0.024,
    probeY: STAGE_BASE_Y + 0.17 + 0.24 * 0.85,
    sideDir: 1,
  },
  {
    sensorId: 'sensor_s2_tower_low',
    tankId: 'high_water_tower',
    thresholdLevel01: 0.3,
    tubeX: 0.26,
    tubeBottomY: STAGE_BASE_Y + 0.17,
    tubeHeight: 0.24,
    tubeZ: STAGE_CENTER_Z + 0.17,
    tubeRadius: 0.024,
    probeY: STAGE_BASE_Y + 0.17 + 0.24 * 0.3,
    sideDir: 1,
  },
  {
    sensorId: 'sensor_s3_pool_high',
    tankId: 'ground_pool',
    thresholdLevel01: 0.85,
    tubeX: -0.28,
    tubeBottomY: STAGE_BASE_Y + 0.01,
    tubeHeight: 0.2,
    tubeZ: STAGE_CENTER_Z + 0.14,
    tubeRadius: 0.022,
    probeY: STAGE_BASE_Y + 0.01 + 0.2 * 0.85,
    sideDir: -1,
  },
  {
    sensorId: 'sensor_s4_pool_low',
    tankId: 'ground_pool',
    thresholdLevel01: 0.2,
    tubeX: -0.28,
    tubeBottomY: STAGE_BASE_Y + 0.01,
    tubeHeight: 0.2,
    tubeZ: STAGE_CENTER_Z + 0.14,
    tubeRadius: 0.022,
    probeY: STAGE_BASE_Y + 0.01 + 0.2 * 0.2,
    sideDir: -1,
  },
] as const

export interface A11StageFixtureSpec {
  readonly portId: `spot_${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  readonly labelZh: string
  readonly colorHex: string
  readonly fixtureKind: 'spotlight' | 'moving_head'
  readonly x: number
  readonly yOffsetFromDeck: number
  readonly z: number
  readonly aimOffsetX: number
}

/**
 * Authoritative 8-channel A-11 stage lighting fixture layout & color palette,
 * 1:1 aligned with `packages/sim-worker/src/automation/scenes-logic-motion.ts` (`spot_1..spot_8`).
 * 6 truss-mounted PAR-64 spotlights (`spot_1..3`, `spot_6..8`) + 2 deck-mounted moving-head
 * followspots (`spot_4`, `spot_5`).
 */
export const A11_STAGE_FIXTURE_SPECS: readonly A11StageFixtureSpec[] = [
  { portId: 'spot_1', labelZh: '1# 红色射灯 HL1', colorHex: '#ef4444', fixtureKind: 'spotlight', x: -0.34, yOffsetFromDeck: 0.415, z: -0.04, aimOffsetX: -0.30 },
  { portId: 'spot_2', labelZh: '2# 琥珀射灯 HL2', colorHex: '#f59e0b', fixtureKind: 'spotlight', x: -0.205, yOffsetFromDeck: 0.415, z: -0.04, aimOffsetX: -0.18 },
  { portId: 'spot_3', labelZh: '3# 翡翠射灯 HL3', colorHex: '#10b981', fixtureKind: 'spotlight', x: -0.07, yOffsetFromDeck: 0.415, z: -0.04, aimOffsetX: -0.06 },
  { portId: 'spot_4', labelZh: '4# 青色追光 HL4', colorHex: '#06b6d4', fixtureKind: 'moving_head', x: -0.24, yOffsetFromDeck: 0.0, z: 0.11, aimOffsetX: -0.12 },
  { portId: 'spot_5', labelZh: '5# 蔚蓝追光 HL5', colorHex: '#3b82f6', fixtureKind: 'moving_head', x: 0.24, yOffsetFromDeck: 0.0, z: 0.11, aimOffsetX: 0.12 },
  { portId: 'spot_6', labelZh: '6# 紫罗兰射灯 HL6', colorHex: '#8b5cf6', fixtureKind: 'spotlight', x: 0.07, yOffsetFromDeck: 0.415, z: -0.04, aimOffsetX: 0.06 },
  { portId: 'spot_7', labelZh: '7# 洋红射灯 HL7', colorHex: '#ec4899', fixtureKind: 'spotlight', x: 0.205, yOffsetFromDeck: 0.415, z: -0.04, aimOffsetX: 0.18 },
  { portId: 'spot_8', labelZh: '8# 暖白主光 HL8', colorHex: '#fde68a', fixtureKind: 'spotlight', x: 0.34, yOffsetFromDeck: 0.415, z: -0.04, aimOffsetX: 0.30 },
] as const

export const A11_STAGE_SPOT_PALETTE: readonly string[] = A11_STAGE_FIXTURE_SPECS.map((s) => s.colorHex)

/**
 * Clones lens/LED emitter materials on a loaded stage fixture GLB so each channel (`spot_1..spot_8`)
 * is independently driven by its PLC DO without mutating shared template materials.
 */
export function bindClonedStageFixtureLensMaterials(
  root: THREE.Object3D,
): THREE.MeshStandardMaterial[] {
  const cloned: THREE.MeshStandardMaterial[] = []
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return
    const replaceMat = (m: THREE.Material): THREE.Material => {
      if (!(m instanceof THREE.MeshStandardMaterial)) return m
      if (!/^(?:Front lens|LED cells)\b/i.test(m.name)) return m
      const copy = m.clone()
      copy.color.set('#1f2937')
      copy.emissive.set('#000000')
      copy.emissiveIntensity = 0
      copy.roughness = 0.22
      copy.metalness = 0.0
      cloned.push(copy)
      return copy
    }
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(replaceMat)
    } else if (obj.material) {
      obj.material = replaceMat(obj.material)
    }
  })
  return cloned
}

function createSoftStagePoolTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60)
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)')
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.58)')
  grad.addColorStop(0.82, 'rgba(255, 255, 255, 0.16)')
  grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

interface StageFixtureBinding {
  readonly spec: A11StageFixtureSpec
  readonly fixture: THREE.Object3D
  readonly lens: THREE.Vector3
  readonly head: THREE.Group | null
  readonly lensMaterials: THREE.MeshStandardMaterial[]
  readonly beamMesh: THREE.Mesh
  readonly poolMesh: THREE.Mesh
}

export class AutomationStageController {
  readonly root: THREE.Group
  private activeSceneId: string | null = null
  private stageGeneration = 0
  private stageAbort: AbortController | null = null
  private latestSnapshot: ViewportAutomationSnapshot | null = null
  private pendingGlbCount = 0
  private assetsReadyTimer: ReturnType<typeof setTimeout> | null = null
  private readonly onStageAssetsReady?: (sceneId: string) => void

  // Loaded ready-made GLB assets owned by the active scene stage
  private loadedAssets: LoadedGlbAsset[] = []
  // Dynamic procedural indicator/fluid overlays disposed separately from GLB template geometries
  private proceduralMeshes: THREE.Mesh[] = []
  private readonly pipeTransforms: THREE.Matrix4[] = []
  private pipeBatch: THREE.InstancedMesh | null = null
  private readonly profileSources = new Map<string, Promise<THREE.Mesh | null>>()

  // Shared maps for dynamic indicator LEDs & animated ready-made GLB nodes
  private sevenSegMeshes = new Map<string, THREE.Mesh>()
  private trafficLamps = new Map<string, THREE.Mesh>()
  private vehicleNodes = new Map<string, THREE.Object3D>()
  private poolLiquidMesh: THREE.Mesh | null = null
  private towerLiquidMesh: THREE.Mesh | null = null
  private tankSensorMeshes = new Map<string, THREE.Mesh>()
  private tankSensorRingMeshes = new Map<string, THREE.Mesh>()
  private beltStatusMeshes: THREE.Mesh[] = []
  private beltWorkpieceGroups: THREE.Group[] = []
  private beltSpilledGroups: THREE.Group[] = []
  private crateTemplateAsset: LoadedGlbAsset | null = null
  private cartonTemplateAsset: LoadedGlbAsset | null = null

  // Dynamic LED / fluid / animated GLB handles & 3D I/O tag anchor map
  private namedLeds = new Map<string, THREE.Mesh>()
  private fieldControlIndicators = new Map<string, { readonly mesh: THREE.Mesh; readonly colorHex: string }>()
  private animatedNodes = new Map<string, THREE.Object3D>()
  private tagAnchors = new Map<string, THREE.Vector3>()
  private stageFixtureBindings = new Map<string, StageFixtureBinding>()
  private stagePoolTexture: THREE.CanvasTexture | null = null
  private ownedClonedMaterials: THREE.Material[] = []
  private fountainJetGroups: THREE.Group[] = []
  private fountainJetMaterials: THREE.MeshStandardMaterial[] = []
  private fountainUnderLights: THREE.Mesh[] = []
  private platingHoistCable: THREE.Mesh | null = null
  private grinderSparkMesh: THREE.Mesh | null = null
  private processLiquidMesh: THREE.Mesh | null = null
  private stageSpinAngle = 0
  private signalTowerMats: {
    red: THREE.MeshStandardMaterial[]
    amber: THREE.MeshStandardMaterial[]
    green: THREE.MeshStandardMaterial[]
  } = { red: [], amber: [], green: [] }

  constructor(options: { readonly onStageAssetsReady?: (sceneId: string) => void } = {}) {
    this.onStageAssetsReady = options.onStageAssetsReady
    this.root = new THREE.Group()
    this.root.name = 'AutomationProcessStageGroup'
    this.root.position.set(ISLAND_WORLD_X, ISLAND_WORLD_Y, ISLAND_WORLD_Z)
    this.root.scale.setScalar(ISLAND_LOCAL_SCALE)
    this.root.visible = false
  }

  private clearGroupClones(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children.pop()!
      disposeObject3DResources(child, { disposeGeometries: false, disposeTextures: false })
    }
  }

  private clearActiveStage(): void {
    this.stageGeneration += 1
    this.stageAbort?.abort()
    this.stageAbort = null
    this.pendingGlbCount = 0
    if (this.assetsReadyTimer !== null) {
      clearTimeout(this.assetsReadyTimer)
      this.assetsReadyTimer = null
    }

    for (const g of this.beltWorkpieceGroups) this.clearGroupClones(g)
    for (const g of this.beltSpilledGroups) this.clearGroupClones(g)

    for (const mesh of this.proceduralMeshes) {
      mesh.parent?.remove(mesh)
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose()
      mesh.geometry.dispose()
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) {
          if ('map' in m && m.map instanceof THREE.CanvasTexture) m.map.dispose()
          m.dispose()
        }
      } else if (mesh.material instanceof THREE.Material) {
        if ('map' in mesh.material && mesh.material.map instanceof THREE.CanvasTexture) {
          mesh.material.map.dispose()
        }
        mesh.material.dispose()
      }
    }
    this.proceduralMeshes = []
    this.pipeTransforms.length = 0
    this.profileSources.clear()
    this.pipeBatch?.dispose()
    this.pipeBatch = null

    for (const asset of this.loadedAssets) {
      asset.root.parent?.remove(asset.root)
      asset.dispose()
    }
    this.loadedAssets = []

    if (this.crateTemplateAsset) {
      this.crateTemplateAsset.dispose()
      this.crateTemplateAsset = null
    }
    if (this.cartonTemplateAsset) {
      this.cartonTemplateAsset.dispose()
      this.cartonTemplateAsset = null
    }

    this.signalTowerMats = { red: [], amber: [], green: [] }

    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]!)
    }

    for (const mat of this.ownedClonedMaterials) {
      mat.dispose()
    }
    this.ownedClonedMaterials = []
    this.stageFixtureBindings.clear()
    if (this.stagePoolTexture) {
      this.stagePoolTexture.dispose()
      this.stagePoolTexture = null
    }
    this.sevenSegMeshes.clear()
    this.trafficLamps.clear()
    this.vehicleNodes.clear()
    this.tankSensorMeshes.clear()
    this.tankSensorRingMeshes.clear()
    this.namedLeds.clear()
    this.fieldControlIndicators.clear()
    this.animatedNodes.clear()
    this.tagAnchors.clear()
    this.fountainJetGroups = []
    this.fountainJetMaterials = []
    this.fountainUnderLights = []
    this.platingHoistCable = null
    this.grinderSparkMesh = null
    this.processLiquidMesh = null
    this.beltStatusMeshes = []
    this.beltWorkpieceGroups = []
    this.beltSpilledGroups = []
    this.poolLiquidMesh = null
    this.towerLiquidMesh = null
    this.activeSceneId = null
  }

  private registerProceduralMesh(mesh: THREE.Mesh, parent: THREE.Object3D = this.root): THREE.Mesh {
    this.proceduralMeshes.push(mesh)
    parent.add(mesh)
    return mesh
  }

  private registerTagAnchor(key: string, x: number, y: number, z: number): void {
    this.tagAnchors.set(key, new THREE.Vector3(x, y, z))
  }

  private addCadPart(
    profile: 'processTube' | 'sortingChute' | 'trafficLight',
    dimensions: readonly [number, number, number],
    material: THREE.MeshStandardMaterial,
    parent: THREE.Object3D = this.root,
  ): THREE.Mesh {
    const mesh = this.registerProceduralMesh(new THREE.Mesh(new THREE.BufferGeometry(), material), parent)
    mesh.visible = false
    mesh.name = `CAD_${profile}`
    const signal = this.stageAbort?.signal
    if (!signal) return mesh
    let source = this.profileSources.get(profile)
    if (!source) {
      source = this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS[profile], this.stageGeneration, signal).then((asset) => {
        if (!asset || signal.aborted) {
          asset?.dispose()
          return null
        }
        this.loadedAssets.push(asset)
        asset.root.updateMatrixWorld(true)
        const part = asset.root.getObjectsByProperty('isMesh', true).find((node) =>
          node instanceof THREE.Mesh && (profile !== 'trafficLight' || /signal lens/i.test(node.material.name)),
        )
        return part instanceof THREE.Mesh ? part : null
      })
      this.profileSources.set(profile, source)
    }
    void source.then((part) => {
      if (!part || signal.aborted) return
      const geometry = mesh.geometry.copy(part.geometry)
      geometry.applyMatrix4(part.matrixWorld).center()
      geometry.computeBoundingBox()
      const extent = geometry.boundingBox!.getSize(new THREE.Vector3())
      if (Math.min(extent.x, extent.y, extent.z) <= 0) return
      mesh.scale.set(...dimensions).divide(extent)
      mesh.visible = true
      mesh.castShadow = !material.transparent
      mesh.receiveShadow = true
    })
    return mesh
  }

  private addIndicatorLens(radius: number, parent: THREE.Object3D = this.root): THREE.Mesh {
    return this.addCadPart('trafficLight', [radius * 2, radius * 2, radius * 0.26],
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.23, emissiveIntensity: 0 }), parent)
  }

  private addCollar(diameter: number, thickness: number, color = '#425568'): THREE.Mesh {
    const collar = this.addCadPart('processTube', [thickness, diameter, diameter],
      new THREE.MeshStandardMaterial({ color, roughness: 0.34, metalness: 0.68 }))
    collar.rotation.z = Math.PI / 2
    return collar
  }

  private addLed(
    id: string,
    x: number,
    y: number,
    z: number,
    radius = 0.012,
    withStalk = false,
    tagPortId?: string | null,
  ): THREE.Mesh {
    const bezel = this.addCollar(radius * 2.46, radius * 1.15, '#273440')
    bezel.rotation.set(0, -Math.PI / 2, 0)
    bezel.position.set(x, y, z - radius * 0.5)

    if (withStalk && y > STAGE_BASE_Y + 0.03) {
      const depth = bezel.position.z
      this.addRiserBlock(x, 0.008, depth, 0.032, 0.028)
      this.addStainlessPipe(x, STAGE_BASE_Y + 0.008, depth, x, y - radius * 1.1, depth, 0.005)
    }

    const mesh = this.addIndicatorLens(radius)
    mesh.userData.glowRadius = radius
    mesh.position.set(x, y, z + radius * 0.1)
    this.namedLeds.set(id, mesh)
    const resolvedTagId = tagPortId === undefined ? id : tagPortId
    if (resolvedTagId) {
      this.registerTagAnchor(resolvedTagId, x, y + 0.032, z)
      mesh.userData.automationPortId = resolvedTagId
      bezel.userData.automationPortId = resolvedTagId
      const hitHalo = this.registerProceduralMesh(
        new THREE.Mesh(
          new THREE.SphereGeometry(radius * 2.1, 10, 8),
          new THREE.MeshBasicMaterial({ visible: false }),
        ),
      )
      hitHalo.position.set(x, y, z + radius * 0.1)
      hitHalo.userData.automationPortId = resolvedTagId
      hitHalo.userData.automationLedId = id
    }
    mesh.userData.automationLedId = id
    return mesh
  }

  private addRiserBlock(x: number, height: number, z: number, width: number, depth: number): void {
    if (height <= 0.004) return
    const riser = this.addCadPart('sortingChute', [width, height, depth],
      new THREE.MeshStandardMaterial({ color: '#8f9daa', roughness: 0.42, metalness: 0.68 }))
    riser.rotation.x = Math.PI
    riser.position.set(x, STAGE_BASE_Y + height / 2, z)
  }

  /**
   * Builds a grounded industrial steel portal gantry (twin vertical columns, footplates,
   * and top crossbar) straddling a conveyor or rail track so overhead cylinders/hoppers never float.
   */
  private addPortalSupportFrame(
    x: number,
    topY: number,
    centerZ: number,
    spanZ: number,
    barWidthX = 0.036,
  ): void {
    const radius = Math.min(0.011, barWidthX / 2)
    const halfZ = spanZ / 2
    for (const side of [-1, 1] as const) {
      const pz = centerZ + side * halfZ
      this.addStainlessPipe(x, STAGE_BASE_Y, pz, x, STAGE_BASE_Y + topY - radius, pz, radius)
    }
    const height = STAGE_BASE_Y + topY - radius
    this.addStainlessPipe(x, height, centerZ - halfZ - radius, x, height, centerZ + halfZ + radius, radius)
  }

  private mountPusher(asset: LoadedGlbAsset, key: string, portId: string, centerX: number): void {
    this.loadedAssets.push(asset)
    asset.root.position.set(centerX, STAGE_BASE_Y + 0.142, STAGE_CENTER_Z - 0.12)
    asset.root.rotation.y = -Math.PI / 2
    this.tagAutomationSubtree(asset.root, { portId, partId: key })
    this.root.add(asset.root)
    const rod = asset.root.getObjectByName('Chrome_piston_rod')
    const nut = asset.root.getObjectByName('Rod_nut_M16x15')
    if (!rod || !nut) return
    rod.userData.restX = rod.position.x
    rod.userData.restScaleX = rod.scale.x
    nut.userData.restX = nut.position.x
    this.animatedNodes.set(`${key}_rod`, rod)
    this.animatedNodes.set(`${key}_nut`, nut)
  }

  private extendPusher(key: string, travel: number): void {
    const rod = this.animatedNodes.get(`${key}_rod`)
    const nut = this.animatedNodes.get(`${key}_nut`)
    if (!rod || !nut) return
    rod.position.x = rod.userData.restX + travel / 2
    rod.scale.x = rod.userData.restScaleX + travel / 2
    nut.position.x = nut.userData.restX + travel
  }

  /** Builds a grounded pedestal column + base plate under floor-standing scoreboards / displays. */
  private addDisplayPedestalStand(
    x: number,
    topY: number,
    z: number,
    baseWidth = 0.16,
    baseDepth = 0.11,
  ): void {
    this.addRiserBlock(x, 0.014, z, baseWidth, baseDepth)
    this.addStainlessPipe(x, STAGE_BASE_Y + 0.014, z, x, STAGE_BASE_Y + topY, z, 0.02)
  }

  /** Connects a bezel indicator lamp onto its host pipe, valve body, or equipment shell. */
  private addAttachedLed(
    id: string,
    x: number,
    y: number,
    z: number,
    mountX: number,
    mountY: number,
    mountZ: number,
    radius = 0.011,
    tagPortId?: string | null,
  ): THREE.Mesh {
    this.addStainlessPipe(mountX, mountY, mountZ, x, y, z - radius * 0.35, 0.0042)
    return this.addLed(id, x, y, z, radius, false, tagPortId)
  }

  /** Connects fluid tanks and pumps with brushed stainless steel process piping. */
  private addStainlessPipe(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    radius = 0.011,
  ): void {
    const start = new THREE.Vector3(x1, y1, z1)
    const end = new THREE.Vector3(x2, y2, z2)
    const dir = new THREE.Vector3().subVectors(end, start)
    const len = dir.length()
    if (len < 0.005) return
    const center = start.addScaledVector(dir, 0.5)
    const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize())
    this.pipeTransforms.push(new THREE.Matrix4().compose(center, rotation, new THREE.Vector3(len, radius / 0.005, radius / 0.005)))
    if (this.pipeTransforms.length !== 1 || !this.stageAbort) return
    void this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.processTube, this.stageGeneration, this.stageAbort.signal).then((asset) => {
      if (!asset) return
      this.loadedAssets.push(asset)
      const tube = asset.root.getObjectByProperty('isMesh', true)
      if (!(tube instanceof THREE.Mesh)) return
      asset.root.updateMatrixWorld(true)
      const batch = new THREE.InstancedMesh(tube.geometry, tube.material, this.pipeTransforms.length)
      this.pipeTransforms.forEach((matrix, index) => batch.setMatrixAt(index, matrix.multiply(tube.matrixWorld)))
      batch.castShadow = true
      batch.receiveShadow = true
      this.pipeBatch = batch
      this.root.add(batch)
    })
  }

  /**
   * Builds an industrial sight-glass level gauge tube (stainless end flanges + clear glass housing)
   * around a dynamic fluid level column.
   */
  private addSightGlassFrame(
    x: number, bottomY: number, height: number, z: number, radius: number,
    mount: { readonly lower: number; readonly upper: number; readonly depth: number; readonly offsetX?: number },
  ): void {
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#e0f2fe',
      transparent: true,
      opacity: 0.26,
      roughness: 0.12,
      metalness: 0.1,
      depthWrite: false,
    })
    for (const [level, anchorY] of [[bottomY, mount.lower], [bottomY + height, mount.upper]] as const) {
      this.addCollar(radius * 3.12, 0.012, '#b8c5d0').position.set(x, level, z)
      this.addStainlessPipe(x, level, z - radius * 1.41, x + (mount.offsetX ?? 0), anchorY, mount.depth, 0.005)
    }
    const glassTube = this.addCadPart('processTube', [height, radius * 2.5, radius * 2.5], glassMat)
    glassTube.rotation.z = Math.PI / 2
    glassTube.position.set(x, bottomY + height / 2, z)
  }

  private setLedState(id: string, lit: boolean, activeHex: string, offHex = '#1e293b'): void {
    const mesh = this.namedLeds.get(id)
    if (!mesh || !(mesh.material instanceof THREE.MeshStandardMaterial)) return
    mesh.material.color.set(lit ? activeHex : offHex)
    mesh.material.emissive.set(lit ? activeHex : '#000000')
    mesh.material.emissiveIntensity = lit ? 1.35 : 0
    mesh.userData.glowLit = lit
    mesh.userData.glowHex = activeHex
  }

  private async loadStageGlb(
    url: string,
    generation: number,
    signal: AbortSignal,
  ): Promise<LoadedGlbAsset | null> {
    this.pendingGlbCount += 1
    try {
      const asset = await loadGlbAssetWithAnchors(url, { signal })
      if (generation !== this.stageGeneration || signal.aborted) {
        asset.dispose()
        return null
      }
      const partSlug = url.split('/').pop()?.replace(/\.glb$/i, '') ?? 'stage-part'
      asset.root.userData.automationPartId = partSlug
      asset.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true
          obj.receiveShadow = true
          obj.userData.automationPartId = partSlug
        }
      })
      return asset
    } catch {
      return null
    } finally {
      if (generation === this.stageGeneration && !signal.aborted) {
        this.pendingGlbCount = Math.max(0, this.pendingGlbCount - 1)
        if (this.pendingGlbCount === 0 && this.activeSceneId) {
          const readySceneId = this.activeSceneId
          if (this.assetsReadyTimer !== null) clearTimeout(this.assetsReadyTimer)
          this.assetsReadyTimer = setTimeout(() => {
            this.assetsReadyTimer = null
            if (generation === this.stageGeneration && this.activeSceneId === readySceneId) {
              this.onStageAssetsReady?.(readySceneId)
            }
          }, 0)
        }
      }
    }
  }

  private cloneAssetTemplate(template: LoadedGlbAsset | null): THREE.Object3D | null {
    if (!template) return null
    const clone = template.root.clone(true)
    clone.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material) {
        obj.material = Array.isArray(obj.material)
          ? obj.material.map((m) => m.clone())
          : obj.material.clone()
      }
    })
    return clone
  }

  private buildSevenSegOverlay(centerX: number, centerY: number, z: number, scale = 1): void {
    const segSpecs: readonly [string, number, number, number, number][] = [
      ['a', 0, 0.112, 0.095, 0.018],
      ['b', 0.054, 0.056, 0.018, 0.092],
      ['c', 0.054, -0.056, 0.018, 0.092],
      ['d', 0, -0.112, 0.095, 0.018],
      ['e', -0.054, -0.056, 0.018, 0.092],
      ['f', -0.054, 0.056, 0.018, 0.092],
      ['g', 0, 0, 0.095, 0.018],
      ['dp', 0.092, -0.112, 0.022, 0.022],
    ]
    for (const [id, x, y, w, h] of segSpecs) {
      const mesh = this.registerProceduralMesh(
        new THREE.Mesh(
          new THREE.PlaneGeometry(w * scale, h * scale),
          new THREE.MeshStandardMaterial({
            color: '#2b3945',
            emissive: '#000000',
            roughness: 0.25,
          }),
        ),
      )
      mesh.position.set(centerX + x * scale, centerY + y * scale, z)
      this.sevenSegMeshes.set(id, mesh)
    }
  }

  private tagAutomationSubtree(
    root: THREE.Object3D,
    tags: {
      readonly portId?: string
      readonly controlId?: string
      readonly partId?: string
    },
  ): void {
    root.traverse((o) => {
      if (tags.portId) o.userData.automationPortId = tags.portId
      if (tags.controlId) o.userData.automationControlId = tags.controlId
      if (tags.partId) o.userData.automationPartId = tags.partId
    })
  }

  private createTrafficRoadMarkingTexture(): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null
    const size = 1024
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.clearRect(0, 0, size, size)

    const cx = size * 0.5
    const cy = size * 0.5
    // Intersection road band spans ~34% of the 0.70 m deck (~0.24 m wide crossroad)
    const halfRoad = size * 0.165
    const stopDist = size * A03_TRAFFIC_ROAD_GEOMETRY.stopLineInnerFrac
    const walkStart = stopDist - size * 0.042
    const walkEnd = stopDist - size * 0.008

    // Subtle crisp dark asphalt overlay on the 4 arms + center box so road clearly separates from light sidewalks
    ctx.fillStyle = '#242c37'
    ctx.fillRect(0, cy - halfRoad, size, halfRoad * 2)
    ctx.fillRect(cx - halfRoad, 0, halfRoad * 2, size)

    // Light curb edge borders framing the 4 sidewalk quadrants
    ctx.strokeStyle = '#cbd5e1'
    ctx.lineWidth = 5
    const edge = halfRoad
    ctx.beginPath()
    // NW, NE, SW, SE curbs
    ctx.moveTo(0, cy - edge); ctx.lineTo(cx - edge, cy - edge); ctx.lineTo(cx - edge, 0)
    ctx.moveTo(size, cy - edge); ctx.lineTo(cx + edge, cy - edge); ctx.lineTo(cx + edge, 0)
    ctx.moveTo(0, cy + edge); ctx.lineTo(cx - edge, cy + edge); ctx.lineTo(cx - edge, size)
    ctx.moveTo(size, cy + edge); ctx.lineTo(cx + edge, cy + edge); ctx.lineTo(cx + edge, size)
    ctx.stroke()

    // Yellow double centerlines along all 4 arms
    ctx.strokeStyle = '#f59e0b'
    ctx.lineWidth = 4
    const drawDouble = (x1: number, y1: number, x2: number, y2: number, horiz: boolean) => {
      const off = 5
      ctx.beginPath()
      if (horiz) {
        ctx.moveTo(x1, y1 - off); ctx.lineTo(x2, y2 - off)
        ctx.moveTo(x1, y1 + off); ctx.lineTo(x2, y2 + off)
      } else {
        ctx.moveTo(x1 - off, y1); ctx.lineTo(x2 - off, y2)
        ctx.moveTo(x1 + off, y1); ctx.lineTo(x2 + off, y2)
      }
      ctx.stroke()
    }
    drawDouble(24, cy, cx - stopDist - 12, cy, true)
    drawDouble(cx + stopDist + 12, cy, size - 24, cy, true)
    drawDouble(cx, 24, cx, cy - stopDist - 12, false)
    drawDouble(cx, cy + stopDist + 12, cx, size - 24, false)

    // White crosswalk zebra stripes on all 4 approaches
    ctx.fillStyle = 'rgba(241, 245, 249, 0.88)'
    const stripeCount = 6
    const stripeSpan = (halfRoad * 1.8) / stripeCount
    for (let i = 0; i < stripeCount; i++) {
      const offset = -halfRoad * 0.9 + i * stripeSpan + stripeSpan * 0.2
      const thick = stripeSpan * 0.56
      const depth = walkEnd - walkStart
      ctx.fillRect(cx - walkEnd, cy + offset, depth, thick) // West
      ctx.fillRect(cx + walkStart, cy + offset, depth, thick) // East
      ctx.fillRect(cx + offset, cy - walkEnd, thick, depth) // North
      ctx.fillRect(cx + offset, cy + walkStart, thick, depth) // South
    }

    // Thick white STOP lines (right-hand incoming lane on every approach + thin full bar)
    ctx.fillStyle = '#ffffff'
    const stopThick = Math.round(size * A03_TRAFFIC_ROAD_GEOMETRY.stopLineThicknessFrac)
    ctx.fillRect(cx - stopDist - stopThick, cy + 4, stopThick, halfRoad - 10) // Westbound incoming -> East (+X, bottom lane +Z)
    ctx.fillRect(cx + stopDist, cy - halfRoad + 6, stopThick, halfRoad - 10) // Eastbound incoming -> West (-X, top lane -Z)
    ctx.fillRect(cx - halfRoad + 6, cy - stopDist - stopThick, halfRoad - 10, stopThick) // North incoming -> South (+Z, left lane -X)
    ctx.fillRect(cx + 4, cy + stopDist, halfRoad - 10, stopThick) // South incoming -> North (-Z, right lane +X)

    // Crisp directional straight arrows in each incoming right-hand lane
    const drawArrow = (x: number, y: number, angleRad: number) => {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(angleRad)
      ctx.fillStyle = 'rgba(248, 250, 252, 0.92)'
      ctx.beginPath()
      ctx.moveTo(28, 0)
      ctx.lineTo(6, -15)
      ctx.lineTo(6, -6)
      ctx.lineTo(-28, -6)
      ctx.lineTo(-28, 6)
      ctx.lineTo(6, 6)
      ctx.lineTo(6, 15)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
    const laneOff = halfRoad * 0.5
    drawArrow(cx - stopDist - 78, cy + laneOff, 0) // W -> E (+X)
    drawArrow(cx + stopDist + 78, cy - laneOff, Math.PI) // E -> W (-X)
    drawArrow(cx - laneOff, cy - stopDist - 78, Math.PI / 2) // N -> S (+Z)
    drawArrow(cx + laneOff, cy + stopDist + 78, -Math.PI / 2) // S -> N (-Z)

    // Subtle yellow center intersection keep-clear guide box
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.5)'
    ctx.lineWidth = 3
    ctx.setLineDash([12, 10])
    ctx.strokeRect(cx - halfRoad * 0.72, cy - halfRoad * 0.72, halfRoad * 1.44, halfRoad * 1.44)
    ctx.setLineDash([])

    // Crisp high-contrast NSEW compass labels on the 4 outer approaches
    const drawCompassBadge = (x: number, y: number, text: string) => {
      ctx.save()
      ctx.font = '700 32px "Noto Sans SC Variable", "Microsoft YaHei UI", sans-serif'
      const w = 104
      const h = 44
      ctx.fillStyle = 'rgba(15, 23, 42, 0.84)'
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.78)'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.roundRect(x - w / 2, y - h / 2, w, h, 10)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#f8fafc'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(text, x, y + 1)
      ctx.restore()
    }
    drawCompassBadge(74, cy, '西 W')
    drawCompassBadge(size - 74, cy, '东 E')
    drawCompassBadge(cx, 54, '北 N')
    drawCompassBadge(cx, size - 54, '南 S')

    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    tex.needsUpdate = true
    return tex
  }

  getActiveSceneId(): string | null {
    return this.activeSceneId
  }

  pickTarget(raycaster: THREE.Raycaster): {
    readonly controlId: string | null
    readonly portId: string | null
    readonly partId: string | null
    readonly hitPoint: THREE.Vector3
  } | null {
    if (!this.root.visible) return null
    for (const hit of raycaster.intersectObjects(this.root.children, true)) {
      let node: THREE.Object3D | null = hit.object
      let controlId: string | null = null
      let portId: string | null = null
      let partId: string | null = null
      while (node && node !== this.root) {
        const data = node.userData
        if (!controlId && typeof data.automationControlId === 'string') controlId = data.automationControlId
        if (!portId && typeof data.automationPortId === 'string') portId = data.automationPortId
        if (!partId && typeof data.automationPartId === 'string') partId = data.automationPartId
        node = node.parent
      }
      if (controlId || portId || partId) return { controlId, portId, partId, hitPoint: hit.point.clone() }
    }
    return null
  }

  private buildFieldControlStation(sceneId: string, gen: number, signal: AbortSignal): void {
    const specs = (AUTOMATION_SCENE_FIELD_CONTROLS[sceneId] ?? []).filter((c) => !c.mountedCabinet)
    if (specs.length === 0) return

    const isTrafficScene = sceneId === 'A-03'
    const baseX = isTrafficScene ? -0.56 : -0.56
    const spacingX = 0.095
    // Tightened apron Z so field pushbuttons stay grouped near the process mechanism inside the compact 1.00m island deck
    const stationZ = STAGE_CENTER_Z + 0.25

    // Immediate hit halos + colored status rings (zero wait before async GLB finishes)
    specs.forEach((ctrl, idx) => {
      // On A-03, arrange the 4 pushbuttons in a neat 2×2 left apron console completely clear of the intersection pavement
      const bx = isTrafficScene ? -0.54 + (idx % 2) * 0.105 : baseX + idx * spacingX
      const bz = isTrafficScene ? STAGE_CENTER_Z + 0.14 + Math.floor(idx / 2) * 0.115 : stationZ
      const ring = this.addCollar(0.038, 0.012, ctrl.colorHex)
      ring.position.set(bx, STAGE_BASE_Y + 0.006, bz)
      ring.userData.automationControlId = ctrl.controlId
      ring.userData.automationPortId = ctrl.portId ?? ctrl.controlId
      this.fieldControlIndicators.set(ctrl.controlId, { mesh: ring, colorHex: ctrl.colorHex })

      const hitBox = this.registerProceduralMesh(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.036, 0.036, 0.068, 12),
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
        ),
      )
      hitBox.position.set(bx, STAGE_BASE_Y + 0.034, bz)
      hitBox.userData.automationControlId = ctrl.controlId
      hitBox.userData.automationPortId = ctrl.portId ?? ctrl.controlId
      this.registerTagAnchor(ctrl.controlId, bx, STAGE_BASE_Y + 0.085, bz)

      // Load real ETISIG push-button CAD `.glb` onto each field station slot
      void this.loadStageGlb(FIELD_BUTTON_GLB_URL, gen, signal).then((btnAsset) => {
        if (!btnAsset || gen !== this.stageGeneration || signal.aborted) {
          btnAsset?.dispose()
          return
        }
        this.loadedAssets.push(btnAsset)
        btnAsset.root.rotation.x = -Math.PI / 2
        btnAsset.root.scale.setScalar(0.85)
        btnAsset.root.updateMatrixWorld(true)
        const box = new THREE.Box3().setFromObject(btnAsset.root)
        const center = box.getCenter(new THREE.Vector3())
        btnAsset.root.position.set(bx - center.x, STAGE_BASE_Y - box.min.y, bz - center.z)
        btnAsset.root.traverse((obj) => {
          obj.userData.automationControlId = ctrl.controlId
          obj.userData.automationPortId = ctrl.portId ?? ctrl.controlId
        })
        this.root.add(btnAsset.root)
      })
    })
  }

  private buildStageForScene(sceneId: string): void {
    this.clearActiveStage()
    this.activeSceneId = sceneId
    const gen = this.stageGeneration
    const abort = new AbortController()
    this.stageAbort = abort

    const stageBaseY = STAGE_BASE_Y
    const stageCenterZ = STAGE_CENTER_Z

    // Mount compact 3D field push-button control strip (real ETISIG push-button CAD GLB)
    // along the front-left apron of every island scene so all 20 scenes support direct 3D clicks.
    this.buildFieldControlStation(sceneId, gen, abort.signal)

    // Reuse validated manufacturer CAD signal tower GLB (Auer ZMR-4ZDC-ZDE) on the right-rear corner
    void this.loadStageGlb(SIGNAL_TOWER_GLB_URL, gen, abort.signal).then((tower) => {
      if (!tower || gen !== this.stageGeneration || abort.signal.aborted) {
        tower?.dispose()
        return
      }
      this.loadedAssets.push(tower)
      // Auer ZMR-4ZDC-ZDE CAD asset axis runs along +Z (base at -Z, top beacon at +Z);
      // stand upright (+Z -> +Y) and normalize total height to 0.30 m before grounding on island deck.
      tower.root.updateMatrixWorld(true)
      const preBox = new THREE.Box3().setFromObject(tower.root)
      const preSize = preBox.getSize(new THREE.Vector3())
      if (preSize.z > preSize.y * 1.4) {
        tower.root.rotation.x = -Math.PI / 2
      } else if (preSize.x > preSize.y * 1.4) {
        tower.root.rotation.z = Math.PI / 2
      }
      tower.root.updateMatrixWorld(true)
      const rotBox = new THREE.Box3().setFromObject(tower.root)
      const rotSize = rotBox.getSize(new THREE.Vector3())
      const scale = 0.3 / Math.max(0.01, rotSize.y)
      tower.root.scale.setScalar(scale)
      tower.root.updateMatrixWorld(true)
      const scaledBox = new THREE.Box3().setFromObject(tower.root)
      const center = scaledBox.getCenter(new THREE.Vector3())
      tower.root.position.set(
        0.62 - center.x,
        stageBaseY - scaledBox.min.y,
        stageCenterZ - 0.32 - center.z,
      )

      const redMats: THREE.MeshStandardMaterial[] = []
      const amberMats: THREE.MeshStandardMaterial[] = []
      const greenMats: THREE.MeshStandardMaterial[] = []
      tower.root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return
        const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
        for (const m of mats) {
          if (!(m instanceof THREE.MeshStandardMaterial)) continue
          const { r, g, b } = m.color
          if (r > 0.25 && g < 0.12 && b < 0.12) {
            redMats.push(m)
          } else if (g > 0.2 && r < 0.2 && b < 0.2) {
            greenMats.push(m)
          } else if (b > 0.4 && r < 0.25) {
            amberMats.push(m)
          }
        }
      })
      this.signalTowerMats = { red: redMats, amber: amberMats, green: greenMats }
      this.root.add(tower.root)
      if (this.latestSnapshot?.sceneId === sceneId) {
        this.applySignalTowerStates(this.latestSnapshot)
      }
    })

    if (sceneId === 'A-01') {
      // Grounded brushed-aluminum floor pedestal supporting the 7-segment display (eliminates 6 cm float)
      this.addDisplayPedestalStand(0, 0.068, stageCenterZ - 0.02, 0.24, 0.14)
      void this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.sevenSegDisplay, gen, abort.signal).then(
        (housing) => {
          if (!housing) return
          this.loadedAssets.push(housing)
          housing.root.position.set(0, stageBaseY + 0.24, stageCenterZ - 0.02)
          this.tagAutomationSubtree(housing.root, { portId: 'seg_a', partId: 'seven_seg_display' })
          const nativeSegs = extractNativeSevenSegMeshes(housing.root)
          this.sevenSegMeshes.clear()
          for (const [segId, mesh] of nativeSegs.entries()) {
            this.proceduralMeshes.push(mesh)
            this.sevenSegMeshes.set(segId, mesh)
          }
          if (this.sevenSegMeshes.size === 0) {
            this.buildSevenSegOverlay(0, stageBaseY + 0.24, stageCenterZ + 0.048, 1)
          }
          this.root.add(housing.root)
          if (this.latestSnapshot?.sceneId === 'A-01') {
            this.applyRuntimeValues(this.latestSnapshot)
          }
        },
      )
      this.registerTagAnchor('seg_a', 0, stageBaseY + 0.44, stageCenterZ)
      return
    }

    if (sceneId === 'A-02') {
      // Assembly line: 2x flat-belt conveyors + 2 grounded part hoppers + gantry-mounted ISO press + narrow optical vision arch
      const wpGroup = new THREE.Group()
      wpGroup.position.set(-0.32, stageBaseY + 0.136, stageCenterZ)
      this.root.add(wpGroup)
      this.beltWorkpieceGroups.push(wpGroup)

      // Grounded steel portal gantries supporting Part A/B drop hoppers & overhead press cylinder
      this.addPortalSupportFrame(-0.24, 0.20, stageCenterZ, 0.20, 0.032)
      this.addPortalSupportFrame(-0.11, 0.20, stageCenterZ, 0.20, 0.032)
      this.addPortalSupportFrame(0.0, 0.31, stageCenterZ, 0.20, 0.042)

      this.addLed('km_belt', -0.28, stageBaseY + 0.18, stageCenterZ + 0.125, 0.011, true, 'km_belt')
      this.addAttachedLed('yv_press', 0, stageBaseY + 0.305, stageCenterZ + 0.115, 0, stageBaseY + 0.305, stageCenterZ + 0.095, 0.011, 'yv_press_down')
      this.addLed('hl_pass', 0.24, stageBaseY + 0.22, stageCenterZ + 0.125, 0.011, true, 'lamp_run')
      this.addLed('hl_reject', 0.3, stageBaseY + 0.22, stageCenterZ + 0.125, 0.011, true, 'yv_sort_eject')
      this.addLed('sq_base_entry', -0.34, stageBaseY + 0.15, stageCenterZ + 0.125, 0.010, true, 'sq_base_entry')
      this.addAttachedLed('sq_exit_done', 0.22, stageBaseY + 0.235, stageCenterZ + 0.105, 0.22, stageBaseY + 0.235, stageCenterZ + 0.088, 0.010, 'sq_exit_done')

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.pneumaticPusher, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.opticalScanner, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.workpieceCrate, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.feedHopper, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.feedHopper, gen, abort.signal),
      ]).then(([b1, b2, press, scanner, crate, hopperA, hopperB]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (crate) this.crateTemplateAsset = crate
        if (b1) {
          this.loadedAssets.push(b1)
          b1.root.position.set(-0.14, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(b1.root, { portId: 'sq_base_entry', partId: 'belt_entry' })
          this.root.add(b1.root)
        }
        if (b2) {
          this.loadedAssets.push(b2)
          b2.root.position.set(0.14, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(b2.root, { portId: 'sq_press_pos', partId: 'belt_press' })
          this.root.add(b2.root)
        }
        if (hopperA) {
          this.loadedAssets.push(hopperA)
          hopperA.root.scale.setScalar(0.72)
          hopperA.root.position.set(-0.24, stageBaseY + 0.17, stageCenterZ)
          this.tagAutomationSubtree(hopperA.root, { portId: 'yv_drop_a', partId: 'hopper_part_a' })
          this.root.add(hopperA.root)
        }
        if (hopperB) {
          this.loadedAssets.push(hopperB)
          hopperB.root.scale.setScalar(0.72)
          hopperB.root.position.set(-0.11, stageBaseY + 0.17, stageCenterZ)
          this.tagAutomationSubtree(hopperB.root, { portId: 'yv_drop_b', partId: 'hopper_part_b' })
          this.root.add(hopperB.root)
        }
        if (press) {
          this.loadedAssets.push(press)
          press.root.position.set(0, stageBaseY + 0.28, stageCenterZ)
          press.root.rotation.z = -Math.PI / 2
          this.tagAutomationSubtree(press.root, { portId: 'sq_press_down', partId: 'press_cylinder' })
          this.root.add(press.root)
          this.animatedNodes.set('press_head', press.root)
        }
        if (scanner) {
          this.loadedAssets.push(scanner)
          scanner.root.position.set(0.22, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(scanner.root, { portId: 'sq_exit_done', partId: 'optical_scanner' })
          this.root.add(scanner.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-02') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-03') {
      // Shift intersection slightly right (+0.04 m) & fit cleanly inside the island deck (`0.70 × 0.70 m`)
      const roadCenterX = 0.04
      const roadSizeM = A03_TRAFFIC_ROAD_GEOMETRY.roadSizeM
      const roadScale = roadSizeM / 0.78

      // Procedural high-contrast road markings decal (dark asphalt, stop lines, zebra crosswalks, arrows, NSEW labels)
      const markingTex = this.createTrafficRoadMarkingTexture()
      if (markingTex) {
        const markingMat = new THREE.MeshBasicMaterial({
          map: markingTex,
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        })
        const markingPlane = this.registerProceduralMesh(
          new THREE.Mesh(new THREE.PlaneGeometry(roadSizeM, roadSizeM), markingMat),
        )
        markingPlane.rotation.x = -Math.PI / 2
        markingPlane.position.set(roadCenterX, stageBaseY + 0.0085, stageCenterZ)
        markingPlane.renderOrder = 1
      }

      const mountSignal = (asset: LoadedGlbAsset, prefix: 'ew' | 'ns', offset: number): void => {
        this.loadedAssets.push(asset)
        const root = asset.root
        root.position.set(roadCenterX + offset, stageBaseY + 0.004, stageCenterZ - 0.17)
        root.updateMatrixWorld(true)
        this.tagAutomationSubtree(root, { portId: `${prefix}_red`, partId: `signal_${prefix}` })
        const lenses = root.getObjectsByProperty('isMesh', true)
          .filter((node): node is THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> =>
            node instanceof THREE.Mesh && node.material instanceof THREE.MeshStandardMaterial && /signal lens/i.test(node.material.name))
          .map((mesh) => ({ mesh, center: new THREE.Box3().setFromObject(mesh, true).getCenter(new THREE.Vector3()) }))
          .sort((first, second) => second.center.y - first.center.y)
        const channels = ['red', 'yellow', 'green']
        const assignedMaterials = new Set<THREE.MeshStandardMaterial>()
        for (const [index, { mesh, center }] of lenses.entries()) {
          const channel = channels[index]
          if (!channel) continue
          const portId = `${prefix}_${channel}`
          if (assignedMaterials.has(mesh.material)) mesh.material = mesh.material.clone()
          assignedMaterials.add(mesh.material)
          mesh.material.emissiveIntensity = 0
          mesh.userData.automationPortId = portId
          this.trafficLamps.set(portId, mesh)
          if (index === 0) this.registerTagAnchor(`${prefix}_green`, center.x, center.y + 0.04, center.z)
        }
        this.root.add(root)
      }

      const paintVehicle = (root: THREE.Object3D, hex: string): void => {
        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh) || !obj.material) return
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
          obj.material = Array.isArray(obj.material)
            ? mats.map((m) => m.clone())
            : mats[0]!.clone()
          const cloned = Array.isArray(obj.material) ? obj.material : [obj.material]
          for (const mat of cloned) {
            if (!(mat instanceof THREE.MeshStandardMaterial)) continue
            const lower = mat.name.toLowerCase()
            if (lower.includes('paint') || lower.includes('body') || mat.color.r > 0.68) {
              mat.color.set(hex)
              mat.roughness = 0.36
              mat.metalness = 0.22
            } else if (lower.includes('black') || lower.includes('tire') || lower.includes('wheel')) {
              mat.color.set('#1f2937')
              mat.roughness = 0.78
            } else if (lower.includes('glass') || lower.includes('window')) {
              mat.color.set('#334155')
              mat.roughness = 0.14
            }
          }
        })
      }

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.trafficIntersection, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.trafficLight, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.trafficLight, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.trafficCar, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.trafficCar, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.trafficTaxi, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.trafficTaxi, gen, abort.signal),
      ]).then(([road, sigEw, sigNs, carEw1, carEw2, carNs1, carNs2]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (road) {
          this.loadedAssets.push(road)
          road.root.scale.set(roadScale, 1, roadScale)
          road.root.position.set(roadCenterX, stageBaseY + 0.002, stageCenterZ)
          road.root.traverse((obj) => {
            if (!(obj instanceof THREE.Mesh) || !obj.material) return
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
            for (const mat of mats) {
              if (!(mat instanceof THREE.MeshStandardMaterial)) continue
              const lower = mat.name.toLowerCase()
              if (lower.includes('asphalt')) {
                mat.color.set('#28313d')
                mat.roughness = 0.9
              } else {
                mat.color.set('#a8b3bf')
                mat.roughness = 0.85
              }
            }
          })
          this.root.add(road.root)
        }
        if (sigEw) mountSignal(sigEw, 'ew', -0.19)
        if (sigNs) mountSignal(sigNs, 'ns', 0.19)
        // High-contrast vehicle paints so cars never blend into dark asphalt
        const pairs: readonly [string, LoadedGlbAsset | null, number, string][] = [
          ['car_ew_1', carEw1, Math.PI / 2, '#e6a817'], // Taxi amber-yellow (W -> E)
          ['car_ew_2', carEw2, -Math.PI / 2, '#2563eb'], // Cobalt blue (E -> W)
          ['car_ns_1', carNs1, 0, '#dc2626'], // Signal red (N -> S)
          ['car_ns_2', carNs2, Math.PI, '#f8fafc'], // Pearl white (S -> N)
        ]
        for (const [id, asset, rotY, paintHex] of pairs) {
          if (!asset) continue
          this.loadedAssets.push(asset)
          paintVehicle(asset.root, paintHex)
          asset.root.rotation.y = rotY
          asset.root.position.set(roadCenterX, stageBaseY + 0.01, stageCenterZ)
          this.root.add(asset.root)
          this.vehicleNodes.set(id, asset.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-03') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-04') {
      const pumpX = -0.01
      const inletX = pumpX + WATER_PUMP_PORTS.inletX
      const outletX = pumpX + WATER_PUMP_PORTS.outletX
      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.waterReservoir, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.waterTower, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.waterPump, gen, abort.signal),
      ]).then(([reservoir, tower, pump]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (reservoir) {
          this.loadedAssets.push(reservoir)
          reservoir.root.position.set(-0.28, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(reservoir.root, { portId: 'sensor_s4_pool_low', partId: 'water_reservoir' })
          this.root.add(reservoir.root)
        }
        if (tower) {
          this.loadedAssets.push(tower)
          tower.root.position.set(0.26, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(tower.root, { portId: 'sensor_s1_tower_high', partId: 'water_tower' })
          this.root.add(tower.root)
        }
        if (pump) {
          this.loadedAssets.push(pump)
          pump.root.position.set(pumpX, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(pump.root, {
            controlId: 'btn_auto_start',
            portId: 'pump_motor',
            partId: 'water_pump',
          })
          this.root.add(pump.root)
        }
      })

      const waterMatPool = new THREE.MeshStandardMaterial({
        color: '#0284c7',
        transparent: true,
        opacity: 0.82,
        roughness: 0.18,
      })
      const waterMatTower = waterMatPool.clone()
      this.poolLiquidMesh = this.registerProceduralMesh(
        new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 16), waterMatPool),
      )
      this.poolLiquidMesh.position.set(-0.28, stageBaseY + 0.11, stageCenterZ + 0.14)
      this.addSightGlassFrame(-0.28, stageBaseY + 0.01, 0.2, stageCenterZ + 0.14, 0.022,
        { lower: 0.0875, upper: 0.21, depth: 0.057 })

      this.towerLiquidMesh = this.registerProceduralMesh(
        new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.24, 16), waterMatTower),
      )
      this.towerLiquidMesh.position.set(0.26, stageBaseY + 0.29, stageCenterZ + 0.17)
      this.addSightGlassFrame(0.26, stageBaseY + 0.17, 0.24, stageCenterZ + 0.17, 0.024,
        { lower: 0.174, upper: 0.366, depth: 0.029, offsetX: 0.021 })

      for (const spec of A04_LEVEL_PROBE_SPECS) {
        // Graduation collar ring encircling the transparent sight glass at the exact trigger threshold
        const ring = this.addCollar(spec.tubeRadius * 3.12, 0.0056, '#94a3b8')
        ring.position.set(spec.tubeX, spec.probeY, spec.tubeZ)
        this.tankSensorRingMeshes.set(spec.sensorId, ring)

        // Horizontal stainless clamp bracket linking sight-glass graduation collar to probe LED head
        const armLength = 0.032
        const startX = spec.tubeX + spec.sideDir * spec.tubeRadius * 1.48
        const ledX = startX + spec.sideDir * (armLength + 0.012)
        this.addStainlessPipe(startX, spec.probeY, spec.tubeZ, ledX - spec.sideDir * 0.012, spec.probeY, spec.tubeZ - 0.0055, 0.0032)
        const dot = this.addLed(spec.sensorId, ledX, spec.probeY, spec.tubeZ, 0.011, false)
        this.tankSensorMeshes.set(spec.sensorId, dot)
      }
      // Stainless steel process piping: reservoir -> centrifugal pump -> elevated water tower
      this.addStainlessPipe(-0.194, 0.0875, 0, inletX + 0.001, WATER_PUMP_PORTS.inletY, 0, 0.009)
      this.addStainlessPipe(outletX, WATER_PUMP_PORTS.outletY, 0, outletX, 0.256, 0, 0.009)
      this.addStainlessPipe(outletX - 0.009, 0.256, 0, 0.202, 0.256, 0, 0.009)
      this.registerTagAnchor('pump_motor', pumpX, stageBaseY + 0.19, stageCenterZ)
      return
    }

    if (sceneId === 'A-05') {
      // Quiz buzzer: 4 sloped contestant podiums with flush lamp/button + grounded floor scoreboard stand
      const podiumX = [-0.39, -0.13, 0.13, 0.39]
      this.addDisplayPedestalStand(0, 0.155, stageCenterZ - 0.14, 0.20, 0.12)
      for (let i = 0; i < 4; i++) {
        // Seated flush on the upper bezel of each sloped podium (`height = 0.21 m`, zero floating orb)
        this.addLed(`hl_seat_${i + 1}`, podiumX[i]!, stageBaseY + 0.214, stageCenterZ + 0.088, 0.015, false, `lamp_team_${i + 1}`)
      }
      // Mounted flush on top bezel of the 7-segment scoreboard housing
      this.addLed('ha_buzzer', 0, stageBaseY + 0.415, stageCenterZ - 0.14, 0.015, false, 'buzzer')

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.sevenSegDisplay, gen, abort.signal),
        ...podiumX.map(() =>
          this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.buzzerPodium, gen, abort.signal),
        ),
        ...podiumX.map(() =>
          this.loadStageGlb(FIELD_BUTTON_GLB_URL, gen, abort.signal),
        ),
      ]).then(([board, ...rest]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        const podiums = rest.slice(0, 4)
        const buttons = rest.slice(4, 8)
        if (board) {
          this.loadedAssets.push(board)
          board.root.scale.setScalar(0.72)
          board.root.position.set(0, stageBaseY + 0.275, stageCenterZ - 0.14)
          const nativeSegs = extractNativeSevenSegMeshes(board.root)
          this.sevenSegMeshes.clear()
          for (const [segId, mesh] of nativeSegs.entries()) {
            this.proceduralMeshes.push(mesh)
            this.sevenSegMeshes.set(segId, mesh)
          }
          if (this.sevenSegMeshes.size === 0) {
            this.buildSevenSegOverlay(0, stageBaseY + 0.275, stageCenterZ - 0.048, 0.72)
          }
          this.root.add(board.root)
          if (this.latestSnapshot?.sceneId === 'A-05') {
            this.applyRuntimeValues(this.latestSnapshot)
          }
        }
        podiums.forEach((p, idx) => {
          if (!p) return
          this.loadedAssets.push(p)
          p.root.position.set(podiumX[idx]!, stageBaseY, stageCenterZ + 0.08)
          const teamCtrl = `btn_team_${idx + 1}`
          p.root.traverse((o) => {
            o.userData.automationControlId = teamCtrl
          })
          this.root.add(p.root)
        })
        buttons.forEach((btn, idx) => {
          if (!btn) return
          this.loadedAssets.push(btn)
          btn.root.rotation.x = -Math.PI / 2 + 0.22
          btn.root.scale.setScalar(0.72)
          btn.root.position.set(podiumX[idx]!, stageBaseY + 0.195, stageCenterZ + 0.105)
          const teamCtrl = `btn_team_${idx + 1}`
          btn.root.traverse((o) => {
            o.userData.automationControlId = teamCtrl
            o.userData.automationPortId = `lamp_team_${idx + 1}`
          })
          this.root.add(btn.root)
        })
        if (this.latestSnapshot?.sceneId === 'A-05') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-06') {
      const laneWidth = 0.27
      const startX = -0.45
      const laneCoords: { x: number; y: number }[] = []
      for (let i = 0; i < 4; i++) {
        const x = startX + i * 0.3
        const y = stageBaseY + 0.084 - i * 0.028
        laneCoords.push({ x, y })
        // Solid aluminum riser plinth under raised cascaded belts so legs are always grounded
        this.addRiserBlock(x, y - stageBaseY, stageCenterZ, 0.24, 0.15)

        const ind = this.addLed(`motor_m${i + 1}`, x, y + 0.165, stageCenterZ + 0.11, 0.012, true)
        this.beltStatusMeshes.push(ind)

        const wpGroup = new THREE.Group()
        wpGroup.name = `ConveyorWorkpieces_${i}`
        wpGroup.position.set(x - laneWidth / 2, y + 0.136, stageCenterZ)
        this.root.add(wpGroup)
        this.beltWorkpieceGroups.push(wpGroup)

        const spillGroup = new THREE.Group()
        spillGroup.name = `ConveyorSpilled_${i}`
        spillGroup.position.set(x - laneWidth / 2, y + 0.136, stageCenterZ)
        this.root.add(spillGroup)
        this.beltSpilledGroups.push(spillGroup)
      }

      void Promise.all([
        ...laneCoords.map(() =>
          this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        ),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.workpieceCrate, gen, abort.signal),
      ]).then((results) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        const crateAsset = results[4]
        if (crateAsset) {
          crateAsset.root.updateMatrixWorld(true)
          crateAsset.root.traverse((part) => {
            if (!(part instanceof THREE.Mesh)) return
            const size = new THREE.Box3().setFromObject(part, true).getSize(new THREE.Vector3())
            part.visible = size.toArray().filter((span) => span >= 0.018).length >= 2
          })
          crateAsset.root.scale.setScalar(0.78)
          this.crateTemplateAsset = crateAsset
        }
        for (let i = 0; i < 4; i++) {
          const beltAsset = results[i]
          const pos = laneCoords[i]!
          if (beltAsset) {
            this.loadedAssets.push(beltAsset)
            beltAsset.root.position.set(pos.x, pos.y, stageCenterZ)
            this.tagAutomationSubtree(beltAsset.root, {
              portId: `sensor_m${i + 1}_load`,
              partId: `conveyor_m${i + 1}`,
            })
            this.root.add(beltAsset.root)
          }
        }
        if (this.latestSnapshot?.sceneId === 'A-06') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-07') {
      // 6-axis industrial robot arm bolted dead-center on deck (`Base` fixed, `PIVOT__TURRET` yaw + `PIVOT__SHOULDER` pitch + parallel gripper)
      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.robotArm6Axis, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.workpieceCrate, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.parallelGripper, gen, abort.signal),
      ]).then(([arm, leftBelt, rightBelt, crate, tool]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (tool) this.loadedAssets.push(tool)
        if (arm) {
          this.loadedAssets.push(arm)
          arm.root.position.set(0, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(arm.root, { portId: 'yv_clamp', partId: 'robot_arm' })
          this.root.add(arm.root)
          this.animatedNodes.set('robot_arm', arm.root)

          const turret = arm.anchors.pivots.get('PIVOT__TURRET') ?? arm.root.getObjectByName('PIVOT__TURRET')
          const shoulder = arm.anchors.pivots.get('PIVOT__SHOULDER') ?? arm.root.getObjectByName('PIVOT__SHOULDER')
          const flange = arm.root.getObjectByName('ANCHOR__TOOL_FLANGE')
          if (turret) this.animatedNodes.set('robot_turret', turret)
          if (shoulder) this.animatedNodes.set('robot_shoulder', shoulder)
          if (flange) {
            this.animatedNodes.set('robot_flange', flange)
            if (tool) {
              this.tagAutomationSubtree(tool.root, { portId: 'yv_clamp', partId: 'robot_gripper' })
              tool.root.position.y = -0.048
              tool.root.scale.x = 1.6
              flange.add(tool.root)
              for (const side of ['LEFT', 'RIGHT']) {
                const finger = tool.root.getObjectByName(`JAW_${side}`)
                if (finger) this.animatedNodes.set(`robot_jaw_${side}`, finger)
              }
            }

            const clampLed = this.addIndicatorLens(0.008, flange)
            clampLed.position.set(0, -0.011, 0.013)
            clampLed.userData.automationPortId = 'yv_clamp'
            this.namedLeds.set('yv_clamp', clampLed)
          }
        }
        if (leftBelt) {
          this.loadedAssets.push(leftBelt)
          leftBelt.root.scale.setScalar(ARM_BELT_SCALE)
          leftBelt.root.position.set(-ARM_PICK_X, stageBaseY, stageCenterZ + ARM_PICK_DEPTH - 0.018 * ARM_BELT_SCALE)
          this.tagAutomationSubtree(leftBelt.root, { portId: 'sq_part_left', partId: 'left_platform' })
          this.root.add(leftBelt.root)
        }
        if (rightBelt) {
          this.loadedAssets.push(rightBelt)
          rightBelt.root.scale.setScalar(ARM_BELT_SCALE)
          rightBelt.root.position.set(ARM_PICK_X, stageBaseY, stageCenterZ + ARM_PICK_DEPTH - 0.018 * ARM_BELT_SCALE)
          this.tagAutomationSubtree(rightBelt.root, { portId: 'sq_part_right', partId: 'right_platform' })
          this.root.add(rightBelt.root)
        }
        if (crate) {
          this.loadedAssets.push(crate)
          crate.root.scale.set(0.56, 0.88, 0.84)
          crate.root.position.set(-ARM_PICK_X, stageBaseY + ARM_PICK_HEIGHT, stageCenterZ + ARM_PICK_DEPTH)
          this.root.add(crate.root)
          this.animatedNodes.set('arm_workpiece', crate.root)
          const incoming = crate.root.clone(true)
          incoming.visible = false
          this.root.add(incoming)
          this.animatedNodes.set('arm_incoming', incoming)
        }
        this.registerTagAnchor('yv_clamp', 0, stageBaseY + 0.34, stageCenterZ + 0.04)
        if (this.latestSnapshot?.sceneId === 'A-07') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-08') {
      // Multi-liquid mixing tank with top feed manifold pipes, drain pipe, sight glass, and pipe-mounted valve LEDs
      this.addStainlessPipe(-0.14, stageBaseY + 0.36, stageCenterZ + 0.02, 0.14, stageBaseY + 0.36, stageCenterZ + 0.02, 0.007)
      this.addStainlessPipe(-0.10, stageBaseY + 0.36, stageCenterZ + 0.02, -0.07, stageBaseY + 0.31, stageCenterZ + 0.02, 0.006)
      this.addStainlessPipe(0.0, stageBaseY + 0.36, stageCenterZ + 0.02, 0.0, stageBaseY + 0.31, stageCenterZ + 0.02, 0.006)
      this.addStainlessPipe(0.10, stageBaseY + 0.36, stageCenterZ + 0.02, 0.07, stageBaseY + 0.31, stageCenterZ + 0.02, 0.006)
      this.addStainlessPipe(0, stageBaseY + 0.045, stageCenterZ + 0.08, 0, stageBaseY + 0.045, stageCenterZ + 0.145, 0.008)

      this.addAttachedLed('yv_liquid_a', -0.13, stageBaseY + 0.36, stageCenterZ + 0.065, -0.13, stageBaseY + 0.36, stageCenterZ + 0.02, 0.011)
      this.addAttachedLed('yv_liquid_b', 0, stageBaseY + 0.36, stageCenterZ + 0.065, 0, stageBaseY + 0.36, stageCenterZ + 0.02, 0.011)
      this.addAttachedLed('yv_liquid_c', 0.13, stageBaseY + 0.36, stageCenterZ + 0.065, 0.13, stageBaseY + 0.36, stageCenterZ + 0.02, 0.011)
      this.addAttachedLed('km_mixer', 0.145, stageBaseY + 0.25, stageCenterZ + 0.04, 0.11, stageBaseY + 0.25, stageCenterZ + 0.01, 0.011)
      this.addAttachedLed('yv_drain', 0, stageBaseY + 0.045, stageCenterZ + 0.152, 0, stageBaseY + 0.045, stageCenterZ + 0.12, 0.011)

      this.processLiquidMesh = this.registerProceduralMesh(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.032, 0.032, 0.26, 18),
          new THREE.MeshStandardMaterial({
            color: '#2563eb',
            transparent: true,
            opacity: 0.86,
            roughness: 0.2,
          }),
        ),
      )
      this.processLiquidMesh.position.set(0, stageBaseY + 0.15, stageCenterZ + 0.17)
      this.addSightGlassFrame(0, stageBaseY + 0.02, 0.26, stageCenterZ + 0.17, 0.032,
        { lower: 0.13, upper: 0.28, depth: 0.084, offsetX: 0.022 })

      void this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.mixingTank, gen, abort.signal).then((tank) => {
        if (!tank) return
        this.loadedAssets.push(tank)
        tank.root.position.set(0, stageBaseY, stageCenterZ)
        this.tagAutomationSubtree(tank.root, { portId: 'sq_lvl_high', partId: 'mixing_tank' })
        this.root.add(tank.root)
        if (this.latestSnapshot?.sceneId === 'A-08') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-11') {
      // Stage lighting: matte-black stage riser deck + aluminum box-truss portal + 8 real GLB fixtures
      // (6 truss PAR-64 spotlights + 2 deck moving-head followspots) 1:1 bound to spot_1..spot_8.
      const deckSurfaceY = stageBaseY + 0.068
      const poolTex = createSoftStagePoolTexture()
      this.stagePoolTexture = poolTex

      for (const spec of A11_STAGE_FIXTURE_SPECS) {
        const tagY =
          spec.fixtureKind === 'spotlight'
            ? deckSurfaceY + spec.yOffsetFromDeck + 0.045
            : deckSurfaceY + 0.16
        this.registerTagAnchor(spec.portId, spec.x, tagY, stageCenterZ + spec.z)
      }

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.stageDeck, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.gantryFrame, gen, abort.signal),
        ...A11_STAGE_FIXTURE_SPECS.map((spec) =>
          this.loadStageGlb(
            spec.fixtureKind === 'spotlight'
              ? BENCHMARK_SCENE_GLB_URLS.stageSpotlight
              : BENCHMARK_SCENE_GLB_URLS.stageMovingHead,
            gen,
            abort.signal,
          ),
        ),
      ]).then(([deck, truss, ...fixtures]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (deck) {
          this.loadedAssets.push(deck)
          deck.root.position.set(0, stageBaseY, stageCenterZ + 0.02)
          this.root.add(deck.root)
        }
        if (truss) {
          this.loadedAssets.push(truss)
          truss.root.position.set(0, deckSurfaceY - 0.002, stageCenterZ - 0.04)
          this.root.add(truss.root)
        }

        A11_STAGE_FIXTURE_SPECS.forEach((spec, idx) => {
          const asset = fixtures[idx]
          if (!asset) return
          this.loadedAssets.push(asset)
          const fxY = deckSurfaceY + spec.yOffsetFromDeck
          const fxZ = stageCenterZ + spec.z
          asset.root.position.set(spec.x, fxY, fxZ)
          if (spec.fixtureKind === 'spotlight') {
            // Slight downward pitch toward the dark stage deck
            asset.root.rotation.x = 0.34
          } else {
            // Angle moving heads slightly toward center stage
            asset.root.rotation.y = spec.x < 0 ? 0.35 : -0.35
            this.animatedNodes.set(spec.portId, asset.root)
          }

          const lensMaterials = bindClonedStageFixtureLensMaterials(asset.root)
          const head = spec.fixtureKind === 'moving_head' ? new THREE.Group() : null
          if (head) {
            head.position.set(0, 0.105, -0.003)
            asset.root.add(head)
            const parts: THREE.Object3D[] = []
            asset.root.traverse((node) => {
              if (/^(Head_|Front_LED_cells)/.test(node.name)) parts.push(node)
            })
            for (const node of parts) head.attach(node)
          }
          this.ownedClonedMaterials.push(...lensMaterials)
          this.tagAutomationSubtree(asset.root, { portId: spec.portId, partId: spec.portId })
          this.root.add(asset.root)

          // Dual-theme legible translucent spotlight cone (NormalBlending — never white-washed on light theme)
          const beamLen = 1
          const beamRadius = spec.fixtureKind === 'spotlight' ? 0.085 : 0.068
          const beamGeo = new THREE.ConeGeometry(beamRadius, beamLen, 20, 1, true)
          // Put cone apex at local origin and extend downward along -Y
          beamGeo.translate(0, -beamLen / 2, 0)
          const beamMat = new THREE.MeshBasicMaterial({
            color: spec.colorHex,
            transparent: true,
            opacity: 0.26,
            blending: THREE.NormalBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
          const beamMesh = this.registerProceduralMesh(new THREE.Mesh(beamGeo, beamMat))
          beamMesh.renderOrder = 3
          beamMesh.visible = false
          const lens = new THREE.Vector3()
          asset.root.traverse((node) => {
            if (!(node instanceof THREE.Mesh) || !lensMaterials.includes(node.material)) return
            node.geometry.computeBoundingBox()
            node.geometry.boundingBox?.getCenter(lens)
            asset.root.worldToLocal(node.localToWorld(lens))
          })

          // Soft circular colored light pool on the matte-black stage deck
          const poolGeo = new THREE.CircleGeometry(spec.fixtureKind === 'spotlight' ? 0.088 : 0.078, 24)
          poolGeo.rotateX(-Math.PI / 2)
          const poolMat = new THREE.MeshBasicMaterial({
            color: spec.colorHex,
            map: poolTex ?? undefined,
            transparent: true,
            opacity: 0.62,
            blending: THREE.NormalBlending,
            depthWrite: false,
          })
          const poolMesh = this.registerProceduralMesh(new THREE.Mesh(poolGeo, poolMat))
          poolMesh.renderOrder = 2
          poolMesh.visible = false
          poolMesh.position.set(
            spec.aimOffsetX,
            deckSurfaceY + 0.0025 + idx * 0.0002,
            spec.fixtureKind === 'spotlight' ? stageCenterZ + 0.055 : stageCenterZ - 0.01,
          )

          this.stageFixtureBindings.set(spec.portId, {
            spec,
            head,
            fixture: asset.root,
            lens,
            lensMaterials,
            beamMesh,
            poolMesh,
          })
        })

        if (this.latestSnapshot?.sceneId === 'A-11') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-12') {
      // Musical fountain: open circular stone-coped fountain basin + concentric stainless nozzle rings +
      // 4 underwater RGB/beat lights + two-tone centrifugal pump with physical piping + parabolic water arcs
      const basinX = 0.05
      const basinZ = stageCenterZ
      const waterY = stageBaseY + 0.084

      // Physical pump-to-basin stainless manifold pipes
      this.addStainlessPipe(-0.30, stageBaseY + 0.055, basinZ + 0.04, basinX - 0.25, stageBaseY + 0.055, basinZ + 0.02, 0.010)
      this.addStainlessPipe(-0.30, stageBaseY + 0.095, basinZ + 0.02, basinX - 0.24, stageBaseY + 0.070, basinZ - 0.02, 0.009)

      // Concentric stainless nozzle manifold rings inside the open basin
      const ringRadii = [0.0, 0.062, 0.122, 0.180] as const
      const ringNozzleCounts = [1, 6, 8, 10] as const
      const jetPortIds = ['yv_jet_center', 'yv_jet_inner', 'yv_jet_mid', 'yv_jet_outer'] as const

      // Center brass/stainless fountain distributor hub + radial feed spokes
      this.addStainlessPipe(basinX, waterY - 0.021, basinZ, basinX, waterY, basinZ, 0.014)
      for (let s = 0; s < 4; s++) {
        const ang = (s * Math.PI) / 2
        this.addStainlessPipe(
          basinX,
          waterY - 0.012,
          basinZ,
          basinX + Math.cos(ang) * 0.18,
          waterY - 0.012,
          basinZ + Math.sin(ang) * 0.18,
          0.0045,
        )
      }

      for (let rIdx = 0; rIdx < 4; rIdx++) {
        const radius = ringRadii[rIdx]!
        const count = ringNozzleCounts[rIdx]!
        if (radius > 0) {
          const sections = count * 3
          for (let section = 0; section < sections; section++) {
            const start = section * 2 * Math.PI / sections
            const end = (section + 1) * 2 * Math.PI / sections
            this.addStainlessPipe(basinX + Math.cos(start) * radius, waterY - 0.012, basinZ + Math.sin(start) * radius,
              basinX + Math.cos(end) * radius, waterY - 0.012, basinZ + Math.sin(end) * radius, 0.005)
          }
        }

        // Dynamic water jet/arc group for this concentric ring (hidden completely when valve is closed!)
        const jetGroup = new THREE.Group()
        jetGroup.position.set(basinX, waterY, basinZ)
        jetGroup.visible = false
        this.root.add(jetGroup)

        const jetMat = new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          emissive: '#0284c7',
          emissiveIntensity: 0.35,
          transparent: true,
          opacity: 0.56,
          depthWrite: false,
          roughness: 0.12,
          metalness: 0.05,
        })
        this.fountainJetMaterials.push(jetMat)

        if (rIdx === 0) {
          // Center primary vertical geyser jet + foam plume
          const colGeo = new THREE.CylinderGeometry(0.006, 0.014, 0.34, 16, 10, true)
          colGeo.translate(0, 0.17, 0)
          const heights = colGeo.getAttribute('position')
          const colors: number[] = []
          for (let index = 0; index < heights.count; index++) {
            const ratio = heights.getY(index) / 0.34
            colors.push(1, 1, 1, 1 - ratio ** 5)
          }
          colGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4))
          jetMat.vertexColors = true
          const col = this.registerProceduralMesh(new THREE.Mesh(colGeo, jetMat), jetGroup)
          col.userData.automationPortId = jetPortIds[0]

          const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0026, 5, 4),
            new THREE.MeshBasicMaterial({ color: '#c7efff', transparent: true, opacity: 0.74, depthWrite: false }), 96)
          drops.frustumCulled = false
          this.registerProceduralMesh(drops, jetGroup)
          this.animatedNodes.set('fountain_spray', drops)
        } else {
          // Concentric parabolic water arcs curving gracefully inside the open circular basin
          const peakHeight = rIdx === 1 ? 0.25 : rIdx === 2 ? 0.19 : 0.13
          const landRadius = rIdx === 1 ? 0.105 : rIdx === 2 ? 0.175 : 0.095
          const tubeRad = rIdx === 1 ? 0.0055 : rIdx === 2 ? 0.005 : 0.0045
          const ripples = new THREE.InstancedMesh(
            new THREE.RingGeometry(0.84, 1, 18).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: '#dcf8ff', transparent: true, opacity: 0.55, depthWrite: false }),
            count,
          )
          ripples.userData.landRadius = landRadius
          ripples.frustumCulled = false
          this.registerProceduralMesh(ripples, jetGroup)
          this.animatedNodes.set(`fountain_ripples_${rIdx}`, ripples)
          for (let n = 0; n < count; n++) {
            const ang = (n / count) * Math.PI * 2
            const c = Math.cos(ang)
            const s = Math.sin(ang)
            // Stainless nozzle tip seated on the manifold ring
            this.addStainlessPipe(basinX + c * radius, waterY - 0.012, basinZ + s * radius,
              basinX + c * radius, waterY, basinZ + s * radius, 0.005)

            const midR = (radius + landRadius) * 0.5
            const curve = new THREE.QuadraticBezierCurve3(
              new THREE.Vector3(c * radius, 0, s * radius),
              new THREE.Vector3(c * midR, peakHeight * 1.45, s * midR),
              new THREE.Vector3(c * landRadius, 0.004, s * landRadius),
            )
            const arcMesh = this.registerProceduralMesh(
              new THREE.Mesh(new THREE.TubeGeometry(curve, 14, tubeRad, 7, false), jetMat),
              jetGroup,
            )
            arcMesh.userData.automationPortId = jetPortIds[rIdx]
          }
        }
        this.fountainJetGroups.push(jetGroup)
        this.registerTagAnchor(jetPortIds[rIdx]!, basinX + radius, waterY + 0.18 - rIdx * 0.03, basinZ)
      }

      // 4 underwater RGB + beat accent lights recessed inside the circular basin floor
      const underColors = ['#ef4444', '#22c55e', '#38bdf8', '#f59e0b'] as const
      const underPorts = ['hl_rgb_r', 'hl_rgb_g', 'hl_rgb_b', 'hl_beat_accent'] as const
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4
        const lx = basinX + Math.cos(ang) * 0.145
        const lz = basinZ + Math.sin(ang) * 0.145
        const bezel = this.addCollar(0.035, 0.008)
        bezel.position.set(lx, waterY - 0.012, lz)

        const lens = this.addIndicatorLens(0.014)
        lens.rotation.x = -Math.PI / 2
        lens.position.set(lx, waterY - 0.008, lz)
        lens.userData.underColorHex = underColors[i]
        lens.userData.automationPortId = underPorts[i]
        this.fountainUnderLights.push(lens)
      }

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.fountainBasin, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.waterPump, gen, abort.signal),
      ]).then(([basin, pump]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (basin) {
          this.loadedAssets.push(basin)
          basin.root.position.set(basinX, stageBaseY, basinZ)
          this.tagAutomationSubtree(basin.root, { portId: 'sq_pool_low', partId: 'fountain_basin' })
          this.root.add(basin.root)
        }
        if (pump) {
          this.loadedAssets.push(pump)
          pump.root.position.set(-0.35, stageBaseY, basinZ + 0.04)
          this.tagAutomationSubtree(pump.root, {
            controlId: 'btn_start',
            portId: 'km_pump_main',
            partId: 'fountain_pump',
          })
          this.root.add(pump.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-12') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-13') {
      // Mail sorting line: 2x conveyors + narrow optical vision scanner + 3 rear pneumatic pushers + 3 sorting chutes & open bins
      const wpGroup = new THREE.Group()
      wpGroup.position.set(-SORT_BELT_SPAN / 2, stageBaseY + 0.132, stageCenterZ + 0.018)
      this.root.add(wpGroup)
      this.beltWorkpieceGroups.push(wpGroup)
      SORT_CHUTE_X.forEach((cx, idx) => {
        this.addStainlessPipe(cx, stageBaseY, stageCenterZ - 0.14, cx, stageBaseY + 0.145, stageCenterZ - 0.14, 0.013)
        const parcels = new THREE.Group()
        parcels.position.set(cx, stageBaseY, stageCenterZ)
        this.root.add(parcels)
        this.beltWorkpieceGroups.push(parcels)
        void this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.sortingChute, gen, abort.signal).then((chute) => {
          if (!chute) return
          this.loadedAssets.push(chute)
          chute.root.rotation.set(0.46, -Math.PI / 2, 0)
          chute.root.position.set(cx, stageBaseY + 0.098, stageCenterZ + 0.128)
          this.tagAutomationSubtree(chute.root, { portId: `sq_chute_${idx + 1}`, partId: `chute_${idx + 1}` })
          this.root.add(chute.root)
        })
        this.addAttachedLed(
          `yv_push_${idx + 1}`,
          cx,
          stageBaseY + 0.168,
          stageCenterZ - 0.145,
          cx,
          stageBaseY + 0.142,
          stageCenterZ - 0.14,
          0.011,
          `yv_push_${idx + 1}`,
        )
      })

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.opticalScanner, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.pneumaticPusher, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.pneumaticPusher, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.pneumaticPusher, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.cardboardCarton, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.sortingBin, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.sortingBin, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.sortingBin, gen, abort.signal),
      ]).then(([b1, b2, scan, p1, p2, p3, carton, bin1, bin2, bin3]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (carton) this.cartonTemplateAsset = carton
        if (b1) {
          this.loadedAssets.push(b1)
          b1.root.position.set(-SORT_BELT_SPAN / 4, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(b1.root, { portId: 'km_main_belt', partId: 'mail_belt_1' })
          this.root.add(b1.root)
        }
        if (b2) {
          this.loadedAssets.push(b2)
          b2.root.position.set(SORT_BELT_SPAN / 4, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(b2.root, { portId: 'sq_belt_end', partId: 'mail_belt_2' })
          this.root.add(b2.root)
        }
        if (scan) {
          this.loadedAssets.push(scan)
          scan.root.position.set(-0.205, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(scan.root, { portId: 'sq_scan_gate', partId: 'mail_scanner' })
          this.root.add(scan.root)
        }
        const pushers: readonly [LoadedGlbAsset | null, LoadedGlbAsset | null, number, string, string][] = [
          [p1, bin1, SORT_CHUTE_X[0]!, 'pusher_1', 'yv_push_1'],
          [p2, bin2, SORT_CHUTE_X[1]!, 'pusher_2', 'yv_push_2'],
          [p3, bin3, SORT_CHUTE_X[2]!, 'pusher_3', 'yv_push_3'],
        ]
        for (const [asset, binAsset, x, key, portId] of pushers) {
          if (asset) this.mountPusher(asset, key, portId, x)
          if (binAsset) {
            this.loadedAssets.push(binAsset)
            binAsset.root.position.set(x, stageBaseY, stageCenterZ + 0.235)
            this.tagAutomationSubtree(binAsset.root, { portId, partId: `${key}_bin` })
            this.root.add(binAsset.root)
          }
        }
        if (this.latestSnapshot?.sceneId === 'A-13') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-14') {
      // Reactor vessel + physical process pipes + thermal sight column + pipe/shell-attached valve LEDs
      this.addStainlessPipe(-0.16, 0.36, 0.02, -0.055, 0.36, 0.005, 0.007)
      this.addStainlessPipe(-0.055, 0.36, 0.005, -0.055, 0.307, 0.005, 0.007)
      this.addStainlessPipe(0.16, 0.24, 0.02, 0.105, 0.129, 0.038, 0.007)
      this.addStainlessPipe(0.14, 0.38, 0.02, 0.043, 0.38, 0.043, 0.006)
      this.addStainlessPipe(0.043, 0.38, 0.043, 0.043, 0.306, 0.043, 0.006)
      this.addStainlessPipe(0, 0.045, 0.026, 0, 0.045, 0.15, 0.008)

      this.addAttachedLed('yv_feed', -0.16, stageBaseY + 0.36, stageCenterZ + 0.06, -0.16, stageBaseY + 0.36, stageCenterZ + 0.02, 0.011)
      this.addAttachedLed('km_agitator', 0, stageBaseY + 0.43, stageCenterZ + 0.055, 0, stageBaseY + 0.42, stageCenterZ + 0.01, 0.011)
      this.addAttachedLed('yv_cooling', 0.16, stageBaseY + 0.24, stageCenterZ + 0.06, 0.16, stageBaseY + 0.24, stageCenterZ + 0.02, 0.011)
      this.addAttachedLed('yv_relief', 0.14, stageBaseY + 0.38, stageCenterZ + 0.06, 0.14, stageBaseY + 0.38, stageCenterZ + 0.02, 0.011)
      this.addAttachedLed('yv_discharge', 0, stageBaseY + 0.045, stageCenterZ + 0.155, 0, stageBaseY + 0.045, stageCenterZ + 0.12, 0.011)

      this.processLiquidMesh = this.registerProceduralMesh(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.03, 0.26, 18),
          new THREE.MeshStandardMaterial({
            color: '#0284c7',
            emissive: '#000000',
            transparent: true,
            opacity: 0.85,
            roughness: 0.2,
          }),
        ),
      )
      this.processLiquidMesh.position.set(0, stageBaseY + 0.16, stageCenterZ + 0.18)
      this.addSightGlassFrame(0, stageBaseY + 0.03, 0.26, stageCenterZ + 0.18, 0.03,
        { lower: 0.126, upper: 0.264, depth: 0.096, offsetX: 0.022 })

      void this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.reactorVessel, gen, abort.signal).then(
        (vessel) => {
          if (!vessel) return
          this.loadedAssets.push(vessel)
          vessel.root.position.set(0, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(vessel.root, { portId: 'sq_overpressure_sw', partId: 'reactor_vessel' })
          this.root.add(vessel.root)
          if (this.latestSnapshot?.sceneId === 'A-14') this.applyRuntimeValues(this.latestSnapshot)
        },
      )
      return
    }

    if (sceneId === 'A-15') {
      // Constant pressure water supply: reservoir + 2 two-tone parallel pumps + header manifold + attached status LEDs
      const pumpZ = 0.05
      const suctionZ = -0.064
      const headerY = 0.23
      const { inletX, inletY, outletX, outletY } = WATER_PUMP_PORTS
      for (const [index, pumpX] of PARALLEL_PUMPS.entries()) {
        const branchX = pumpX + inletX - 0.014
        this.addStainlessPipe(branchX, inletY, suctionZ, branchX, inletY, pumpZ, 0.008)
        this.addStainlessPipe(branchX - 0.008, inletY, pumpZ, pumpX + inletX, inletY, pumpZ, 0.008)
        this.addStainlessPipe(pumpX + outletX, outletY, pumpZ, pumpX + outletX, headerY, pumpZ, 0.008)
        this.addAttachedLed(`km_p${index + 1}_vfd`, pumpX - 0.01, 0.165, 0.085, pumpX, 0.12, pumpZ, 0.010)
        this.addAttachedLed(`km_p${index + 1}_line`, pumpX + 0.04, 0.165, 0.085, pumpX + 0.04, 0.12, pumpZ, 0.010)
      }
      this.addAttachedLed('hl_const_ok', 0.32, stageBaseY + 0.355, stageCenterZ + 0.195, 0.32, stageBaseY + 0.35, stageCenterZ + 0.16, 0.011)

      this.processLiquidMesh = this.registerProceduralMesh(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.022, 0.022, 0.26, 16),
          new THREE.MeshStandardMaterial({
            color: '#0284c7',
            transparent: true,
            opacity: 0.84,
            roughness: 0.18,
          }),
        ),
      )
      this.processLiquidMesh.position.set(0.32, stageBaseY + 0.22, stageCenterZ + 0.16)
      this.addSightGlassFrame(0.32, stageBaseY + 0.09, 0.26, stageCenterZ + 0.16, 0.022,
        { lower: 0.166, upper: 0.35, depth: 0.033, offsetX: -0.01 })
      // Stainless steel parallel suction/discharge header manifold
      this.addStainlessPipe(-0.254, 0.0875, 0, -0.23, inletY, 0, 0.008)
      this.addStainlessPipe(-0.23, inletY, 0.008, -0.23, inletY, suctionZ, 0.008)
      this.addStainlessPipe(-0.238, inletY, suctionZ, PARALLEL_PUMPS[1] + inletX - 0.006, inletY, suctionZ, 0.008)
      this.addStainlessPipe(PARALLEL_PUMPS[0] + outletX - 0.008, headerY, pumpZ, 0.254, headerY, pumpZ, 0.008)
      this.addStainlessPipe(0.254, headerY, pumpZ, 0.29, headerY, 0, 0.008)

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.waterReservoir, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.waterPump, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.waterPump, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.waterTower, gen, abort.signal),
      ]).then(([tank, p1, p2, tower]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (tank) {
          this.loadedAssets.push(tank)
          tank.root.position.set(-0.34, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(tank.root, { portId: 'sq_tank_low', partId: 'supply_tank' })
          this.root.add(tank.root)
        }
        if (p1) {
          this.loadedAssets.push(p1)
          p1.root.position.set(PARALLEL_PUMPS[0], stageBaseY, pumpZ)
          this.tagAutomationSubtree(p1.root, { portId: 'km_p1_vfd', partId: 'pump_1' })
          this.root.add(p1.root)
        }
        if (p2) {
          this.loadedAssets.push(p2)
          p2.root.position.set(PARALLEL_PUMPS[1], stageBaseY, pumpZ)
          this.tagAutomationSubtree(p2.root, { portId: 'km_p2_vfd', partId: 'pump_2' })
          this.root.add(p2.root)
        }
        if (tower) {
          this.loadedAssets.push(tower)
          tower.root.position.set(0.34, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(tower.root, { portId: 'hl_const_ok', partId: 'pressure_tower' })
          this.root.add(tower.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-15') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-16') {
      // Surface grinder GLB + spinning PIVOT__WHEEL + machined steel billet on magnetic chuck + machine-attached LEDs
      this.addAttachedLed('hl_chuck_safe', -0.145, stageBaseY + 0.115, stageCenterZ + 0.115, -0.125, stageBaseY + 0.115, stageCenterZ + 0.095, 0.012)
      this.addAttachedLed('km_wheel_motor', 0.095, stageBaseY + 0.345, stageCenterZ + 0.015, 0.085, stageBaseY + 0.345, stageCenterZ - 0.015, 0.012)
      this.addAttachedLed('km_coolant', 0.145, stageBaseY + 0.115, stageCenterZ + 0.115, 0.125, stageBaseY + 0.115, stageCenterZ + 0.095, 0.012)

      // Subtle dynamic amber spark flare at wheel-to-billet grinding contact point
      const spark = this.registerProceduralMesh(
        new THREE.Mesh(
          new THREE.ConeGeometry(0.014, 0.042, 8),
          new THREE.MeshBasicMaterial({
            color: '#fbbf24',
            transparent: true,
            opacity: 0.78,
            depthWrite: false,
          }),
        ),
      )
      spark.rotation.z = Math.PI / 2
      spark.position.set(0.018, stageBaseY + 0.178, stageCenterZ + 0.041)
      spark.visible = false
      this.grinderSparkMesh = spark

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.surfaceGrinder, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.metalWorkpiece, gen, abort.signal),
      ]).then(([grinder, wp]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (grinder) {
          this.loadedAssets.push(grinder)
          grinder.root.position.set(0, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(grinder.root, { portId: 'km_wheel_motor', partId: 'surface_grinder' })
          this.root.add(grinder.root)
          const wheelPivot = grinder.anchors.pivots.get('PIVOT__WHEEL') ?? grinder.root.getObjectByName('PIVOT__WHEEL')
          if (wheelPivot) {
            this.animatedNodes.set('grinder_wheel', wheelPivot)
          }
        }
        if (wp) {
          this.loadedAssets.push(wp)
          // Seated flush atop the electromagnetic chuck (`y = 0.1527`, `z = 0.049`)
          wp.root.position.set(-0.085, stageBaseY + 0.1527, stageCenterZ + 0.049)
          this.tagAutomationSubtree(wp.root, { portId: 'sq_table_left', partId: 'grinder_workpiece' })
          this.root.add(wp.root)
          this.animatedNodes.set('grinder_workpiece', wp.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-16') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-17') {
      // Electroplating line: upright gantry truss + 3 open rectangular plating tanks with chemical baths +
      // traveling electric hoist carriage + dynamic hoist cable + open steel wire dipping basket
      this.addRiserBlock(-0.29, 0.036, stageCenterZ, 0.11, 0.11)

      const tankSpecs: readonly { readonly x: number; readonly portId: string; readonly ledId: string; readonly bathHex: string }[] = [
        { x: -0.10, portId: 'sq_tank_1', ledId: 'hl_tank_1', bathHex: '#d97706' }, // Degreasing alkaline bath
        { x: 0.09, portId: 'sq_tank_2', ledId: 'hl_tank_2', bathHex: '#0284c7' },  // Clear rinse bath
        { x: 0.28, portId: 'sq_tank_3', ledId: 'hl_tank_3', bathHex: '#059669' },  // Electroplating chemical bath
      ]
      for (const spec of tankSpecs) {
        // Translucent bath surface seated cleanly inside each open rectangular plating tank cavity
        const bath = this.registerProceduralMesh(
          new THREE.Mesh(
            new THREE.BoxGeometry(0.138, 0.008, 0.098),
            new THREE.MeshStandardMaterial({
              color: spec.bathHex,
              emissive: spec.bathHex,
              emissiveIntensity: 0.16,
              transparent: true,
              opacity: 0.72,
              roughness: 0.16,
            }),
          ),
        )
        bath.position.set(spec.x, stageBaseY + 0.082, stageCenterZ)
        // Tank indicator LED mounted flush on front upper lip of the vat
        this.addLed(spec.ledId, spec.x, stageBaseY + 0.092, stageCenterZ + 0.064, 0.011, false, spec.portId)
      }

      // Telescopic stainless steel hoist cable linking beam trolley to wire dipping basket
      const cable = this.registerProceduralMesh(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.0032, 0.0032, 1.0, 10),
          new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.35, metalness: 0.85 }),
        ),
      )
      cable.position.set(-0.29, stageBaseY + 0.31, stageCenterZ)
      cable.scale.y = 0.08
      this.platingHoistCable = cable

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.gantryFrame, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.platingTank, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.platingTank, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.platingTank, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.platingHoist, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.platingBasket, gen, abort.signal),
      ]).then(([gantry, t1, t2, t3, hoist, basket]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (gantry) {
          this.loadedAssets.push(gantry)
          gantry.root.scale.set(1.10, 1.0, 1.0)
          gantry.root.position.set(0.02, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(gantry.root, { portId: PLATING_PICK_PORTS.gantry, partId: 'plating_gantry' })
          this.root.add(gantry.root)
        }
        const tankAssets = [t1, t2, t3]
        tankSpecs.forEach((spec, idx) => {
          const tk = tankAssets[idx]
          if (!tk) return
          this.loadedAssets.push(tk)
          tk.root.position.set(spec.x, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(tk.root, { portId: spec.portId, partId: spec.portId })
          this.root.add(tk.root)
        })
        if (hoist) {
          this.loadedAssets.push(hoist)
          hoist.root.scale.setScalar(0.68)
          hoist.root.position.set(-0.29, stageBaseY + 0.382, stageCenterZ)
          this.tagAutomationSubtree(hoist.root, { portId: PLATING_PICK_PORTS.trolley, partId: 'plating_hoist_trolley' })
          this.root.add(hoist.root)
          this.animatedNodes.set('plating_trolley', hoist.root)
        }
        if (basket) {
          this.loadedAssets.push(basket)
          basket.root.position.set(-0.29, stageBaseY + 0.22, stageCenterZ)
          this.tagAutomationSubtree(basket.root, { portId: PLATING_PICK_PORTS.basket, partId: 'plating_basket' })
          this.root.add(basket.root)
          this.animatedNodes.set('plating_hoist', basket.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-17') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-18') {
      // Automatic feeding rail cart across stations 1..4: twin steel rail track + steel hopper railcar + gantry-supported feed hopper
      const fit = A18_CART_FIT
      const stX = Array.from({ length: 4 }, (_, index) => (index / 3 - 0.5) * fit.stationSpan)
      stX.forEach((x, idx) => {
        this.addLed(`hl_st_${idx + 1}`, x, stageBaseY + 0.055, stageCenterZ + 0.155, 0.011, true, `sq_pos_${idx + 1}`)
      })
      // Grounded 4-post portal gantry straddling the steel rail track to support `feed-hopper.glb` (eliminates 22 cm float)
      for (const side of [-1, 1]) this.addPortalSupportFrame(stX[0]! + side * 0.043, fit.supportHeight, stageCenterZ, fit.supportDepth, fit.supportWidth)

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.railTrack, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.feedHopper, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.transferCart, gen, abort.signal),
      ]).then(([track, hopper, cart]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (track) {
          this.loadedAssets.push(track)
          track.root.scale.set(fit.trackScaleX, 1, fit.trackScaleZ)
          track.root.position.set(0, stageBaseY, stageCenterZ)
          this.root.add(track.root)
        }
        if (hopper) {
          this.loadedAssets.push(hopper)
          hopper.root.position.set(stX[0]!, stageBaseY + fit.supportHeight, stageCenterZ)
          this.tagAutomationSubtree(hopper.root, { portId: 'yv_load_gate', partId: 'feed_hopper' })
          this.root.add(hopper.root)
        }
        if (cart) {
          this.loadedAssets.push(cart)
          cart.root.scale.set(fit.cartScaleX, fit.cartScaleY, 1)
          cart.root.position.set(stX[0]!, stageBaseY + fit.railTop - fit.treadAboveFlange * fit.cartScaleY, stageCenterZ)
          this.tagAutomationSubtree(cart.root, { portId: 'sq_pos_1', partId: 'transfer_cart' })
          this.root.add(cart.root)
          this.animatedNodes.set('transfer_cart', cart.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-18') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-19') {
      // 3-floor elevator: glazed industrial cutaway hoistway + upright cabin GLB with real sliding bi-parting doors
      // Floor landing elevations in `shaft-structure.glb` (`targetHeightM = 0.64`): 1F=0.055, 2F=0.192, 3F=0.329
      // Hall floor indicators & directional lanterns mounted via brushed stainless brackets directly onto the hoistway mullions
      const f1 = this.addAttachedLed('hl_floor_1', 0.096, stageBaseY + 0.106, stageCenterZ + 0.044, 0.056, stageBaseY + 0.106, stageCenterZ + 0.036, 0.011, 'hl_floor_1')
      const f2 = this.addAttachedLed('hl_floor_2', 0.096, stageBaseY + 0.243, stageCenterZ + 0.044, 0.056, stageBaseY + 0.243, stageCenterZ + 0.036, 0.011, 'hl_floor_2')
      const f3 = this.addAttachedLed('hl_floor_3', 0.096, stageBaseY + 0.380, stageCenterZ + 0.044, 0.056, stageBaseY + 0.380, stageCenterZ + 0.036, 0.011, 'hl_floor_3')
      f1.userData.automationControlId = 'btn_car_f1'
      f2.userData.automationControlId = 'btn_car_f2'
      f3.userData.automationControlId = 'btn_car_f3'
      this.addAttachedLed('hl_dir_up', -0.096, stageBaseY + 0.36, stageCenterZ + 0.044, -0.056, stageBaseY + 0.36, stageCenterZ + 0.036, 0.011, 'hl_dir_up')
      this.addAttachedLed('hl_dir_down', -0.096, stageBaseY + 0.31, stageCenterZ + 0.044, -0.056, stageBaseY + 0.31, stageCenterZ + 0.036, 0.011, 'hl_dir_down')
      // Register door sensor anchor without floating orb (real sliding cabin doors render door state)
      this.registerTagAnchor('sq_door_open', -0.0106, stageBaseY + 0.14, stageCenterZ + 0.03)

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.shaftStructure, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.elevatorCabin, gen, abort.signal),
      ]).then(([shaft, cabin]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (shaft) {
          this.loadedAssets.push(shaft)
          shaft.root.traverse((obj) => {
            if (!(obj instanceof THREE.Mesh)) return
            const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
            for (const m of mats) {
              if (m instanceof THREE.MeshStandardMaterial && (m.transparent || m.opacity < 0.98)) {
                m.depthWrite = false
                obj.renderOrder = 2
              }
            }
          })
          shaft.root.position.set(0, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(shaft.root, { portId: 'sq_floor_1', partId: 'elevator_shaft' })
          this.root.add(shaft.root)
        }
        if (cabin) {
          this.loadedAssets.push(cabin)
          // Aligned strictly inside hoistway guide rail clearance (zero interpenetration)
          cabin.root.position.set(-0.0106, stageBaseY + 0.055, stageCenterZ - 0.026)
          this.tagAutomationSubtree(cabin.root, {
            controlId: 'sq_light_curtain',
            portId: 'sq_light_curtain',
            partId: 'elevator_cabin',
          })
          this.root.add(cabin.root)
          this.animatedNodes.set('elevator_cabin', cabin.root)
          const leftDoor =
            cabin.anchors.pivots.get('PIVOT__DOOR_LEFT') ?? cabin.root.getObjectByName('Open_door_-1')
          const rightDoor =
            cabin.anchors.pivots.get('PIVOT__DOOR_RIGHT') ?? cabin.root.getObjectByName('Open_door_1')
          if (leftDoor) {
            leftDoor.userData.baseX = leftDoor.position.x
            this.animatedNodes.set('elevator_door_left', leftDoor)
          }
          if (rightDoor) {
            rightDoor.userData.baseX = rightDoor.position.x
            this.animatedNodes.set('elevator_door_right', rightDoor)
          }
        }
        if (this.latestSnapshot?.sceneId === 'A-19') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-20') {
      // Automatic packing line: elevated item conveyor + gantry-supported drop hopper + carton conveyor + gantry-mounted box stopper/sealer
      const beltCenterX = (-0.42 + BOX_DOCK_X) / 2
      const beltScaleX = (0.42 + BOX_DOCK_X) / 0.27
      for (const foot of [-0.0905, 0.0857]) {
        const footX = beltCenterX + foot * beltScaleX
        for (const side of [-1, 1]) {
          const legZ = stageCenterZ + side * 0.0573
          const baseZ = stageCenterZ + side * 0.096
          this.addStainlessPipe(footX, stageBaseY, baseZ, footX, stageBaseY + 0.23, baseZ, 0.009)
          this.addStainlessPipe(footX, stageBaseY + 0.23, baseZ, footX, stageBaseY + PRODUCT_BELT_HEIGHT - 0.132, legZ, 0.009)
        }
      }
      for (const side of [-1, 1]) this.addPortalSupportFrame(BOX_DOCK_X + side * 0.043, 0.222, stageCenterZ, 0.214, 0.014)
      this.addStainlessPipe(BOX_STOP_X, stageBaseY, stageCenterZ - 0.15, BOX_STOP_X, stageBaseY + 0.145, stageCenterZ - 0.15, 0.013)
      const itemGroup = new THREE.Group()
      itemGroup.position.set(-0.42, stageBaseY + PRODUCT_BELT_HEIGHT, stageCenterZ)
      this.root.add(itemGroup)
      this.beltWorkpieceGroups.push(itemGroup)

      const boxGroup = new THREE.Group()
      boxGroup.position.set(BOX_BELT_START, stageBaseY + BOX_FLOOR, stageCenterZ)
      this.root.add(boxGroup)
      this.beltWorkpieceGroups.push(boxGroup)
      const packed = new THREE.Group()
      this.root.add(packed)
      this.beltWorkpieceGroups.push(packed)

      this.addLed('km_item_belt', -0.28, stageBaseY + 0.26, stageCenterZ + 0.12, 0.011, true, 'km_prod_belt')
      this.addLed('km_box_belt', 0.16, stageBaseY + 0.18, stageCenterZ + 0.12, 0.011, true, 'km_box_belt')
      this.addAttachedLed('yv_sealer', BOX_STOP_X + 0.042, stageBaseY + 0.185, stageCenterZ - 0.15, BOX_STOP_X, stageBaseY + 0.16, stageCenterZ - 0.15, 0.011, 'yv_box_stopper')

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.feedHopper, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.pneumaticPusher, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.workpieceCrate, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.cardboardCarton, gen, abort.signal),
      ]).then(([bItem, bBox, hopper, sealer, crate, carton]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (crate) this.crateTemplateAsset = crate
        if (carton) {
          this.cartonTemplateAsset = carton
          carton.root.traverse((node) => {
            if (!(node instanceof THREE.Mesh)) return
            for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
              material.transparent = true
              material.opacity = 0.46
              material.depthWrite = false
              material.side = THREE.FrontSide
            }
          })
        }
        if (bItem) {
          this.loadedAssets.push(bItem)
          bItem.root.position.set(beltCenterX, stageBaseY + PRODUCT_BELT_HEIGHT - 0.132, stageCenterZ - 0.018)
          bItem.root.scale.x = beltScaleX
          this.tagAutomationSubtree(bItem.root, { portId: 'km_prod_belt', partId: 'item_belt' })
          this.root.add(bItem.root)
        }
        if (bBox) {
          this.loadedAssets.push(bBox)
          bBox.root.position.set(BOX_BELT_START + BOX_BELT_SPAN / 2, stageBaseY, stageCenterZ - 0.018)
          bBox.root.scale.x = BOX_BELT_SPAN / 0.27
          this.tagAutomationSubtree(bBox.root, { portId: 'sq_box_ready', partId: 'box_belt' })
          this.root.add(bBox.root)
        }
        if (hopper) {
          this.loadedAssets.push(hopper)
          hopper.root.position.set(BOX_DOCK_X, stageBaseY + 0.222, stageCenterZ)
          this.tagAutomationSubtree(hopper.root, { portId: 'sq_product_drop', partId: 'packing_hopper' })
          this.root.add(hopper.root)
        }
        if (sealer) this.mountPusher(sealer, 'box_stopper', 'yv_box_stopper', BOX_STOP_X)
        if (this.latestSnapshot?.sceneId === 'A-20') this.applyRuntimeValues(this.latestSnapshot)
      })
    }
  }

  private syncWorkpieceGroup(
    group: THREE.Group | undefined,
    template: LoadedGlbAsset | null,
    positions: readonly number[],
    lengthM: number,
    spanX: number,
  ): void {
    if (!group || !template) return
    while (group.children.length > positions.length) {
      const extra = group.children.pop()!
      disposeObject3DResources(extra, { disposeGeometries: false, disposeTextures: false })
    }
    while (group.children.length < positions.length) {
      const clone = this.cloneAssetTemplate(template)
      if (!clone) break
      group.add(clone)
    }
    for (let j = 0; j < group.children.length; j++) {
      const norm = (positions[j] ?? 0) / Math.max(0.1, lengthM)
      group.children[j]!.position.set(norm * spanX, 0, 0)
    }
  }

  private applySignalTowerStates(snap: ViewportAutomationSnapshot): void {
    const alarmed = snap.safetyAlarmCount > 0
    const anyActive =
      snap.conveyors.some((c) => c.running) ||
      Object.values(snap.emitters[0]?.channels ?? {}).some(Boolean)
    const redOn = alarmed
    const amberOn = !alarmed && !anyActive
    const greenOn = !alarmed && anyActive

    for (const m of this.signalTowerMats.red) {
      m.emissive.set(redOn ? '#ef4444' : '#000000')
      m.emissiveIntensity = redOn ? 1.4 : 0
    }
    for (const m of this.signalTowerMats.amber) {
      m.emissive.set(amberOn ? '#f59e0b' : '#000000')
      m.emissiveIntensity = amberOn ? 1.1 : 0
    }
    for (const m of this.signalTowerMats.green) {
      m.emissive.set(greenOn ? '#22c55e' : '#000000')
      m.emissiveIntensity = greenOn ? 1.25 : 0
    }
  }

  private applyRuntimeValues(snap: ViewportAutomationSnapshot): void {
    this.applySignalTowerStates(snap)

    // Sync 3D field control station button indicator glows with live operatorControls
    if (snap.operatorControls) {
      for (const [ctrlId, entry] of this.fieldControlIndicators.entries()) {
        const active = Boolean(snap.operatorControls[ctrlId])
        if (entry.mesh.material instanceof THREE.MeshStandardMaterial) {
          entry.mesh.material.color.set(active ? entry.colorHex : '#475569')
          entry.mesh.material.emissive.set(active ? entry.colorHex : '#000000')
          entry.mesh.material.emissiveIntensity = active ? 1.45 : 0.08
        }
      }
    }

    const ch = snap.emitters[0]?.channels ?? {}
    const m = snap.metrics

    if ((snap.sceneId === 'A-01' || snap.sceneId === 'A-05') && snap.emitters[0]) {
      const digitMaskByNum: Record<number, number> = {
        1: 0b0000110,
        2: 0b1011011,
        3: 0b1001111,
        4: 0b1100110,
      }
      const segKeys = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
      const seatDigit = snap.sceneId === 'A-05' ? (m?.quizWinnerSeat ?? 0) : 0
      const seatMask = digitMaskByNum[seatDigit] ?? 0
      for (const [id, mesh] of this.sevenSegMeshes.entries()) {
        const segIdx = segKeys.indexOf(id)
        const lit =
          snap.sceneId === 'A-05'
            ? segIdx >= 0 && Boolean((seatMask >> segIdx) & 1)
            : Boolean(ch[id])
        applySevenSegSegmentMaterial(mesh, lit)
      }
      if (snap.sceneId === 'A-05') {
        const seatColors = ['#2563eb', '#16a34a', '#d97706', '#9333ea']
        for (let i = 1; i <= 4; i++) {
          this.setLedState(`hl_seat_${i}`, Boolean(ch[`lamp_team_${i}`]), seatColors[i - 1]!)
        }
        this.setLedState('ha_buzzer', Boolean(ch.buzzer || ch.lamp_foul), ch.lamp_foul ? '#dc2626' : '#f59e0b')
      }
      return
    }

    if (snap.sceneId === 'A-02') {
      this.setLedState('km_belt', Boolean(ch.km_belt), '#15803d')
      this.setLedState('yv_press', Boolean(ch.yv_press_down), '#f59e0b')
      this.setLedState('hl_pass', Boolean(ch.lamp_run), '#16a34a')
      this.setLedState('hl_reject', Boolean(ch.yv_sort_eject), '#dc2626')
      const entrySensor = snap.sensors.find((s) => s.id === 'sq_base_entry')
      const exitSensor = snap.sensors.find((s) => s.id === 'sq_exit_done')
      this.setLedState('sq_base_entry', Boolean(entrySensor?.triggered), '#06b6d4')
      this.setLedState('sq_exit_done', Boolean(exitSensor?.triggered), '#06b6d4')
      const pressHead = this.animatedNodes.get('press_head')
      const pressPos = snap.actuators?.[0]?.normalized01 ?? (ch.yv_press_down ? 1 : 0)
      if (pressHead) {
        pressHead.position.y = STAGE_BASE_Y + 0.28 - pressPos * 0.10
      }
      const conv = snap.conveyors[0]
      if (conv) {
        this.syncWorkpieceGroup(
          this.beltWorkpieceGroups[0],
          this.crateTemplateAsset,
          conv.itemPositions,
          conv.lengthM,
          0.64,
        )
      }
      return
    }

    if (snap.sceneId === 'A-03' && snap.emitters[0]) {
      const colorMap: Record<string, string> = {
        red: '#dc2626',
        yellow: '#eab308',
        green: '#16a34a',
      }
      for (const [id, mesh] of this.trafficLamps.entries()) {
        const lit = Boolean(ch[id])
        const suffix = id.split('_')[1] ?? 'red'
        const hex = colorMap[suffix] ?? '#dc2626'
        const mat = mesh.material as THREE.MeshStandardMaterial
        mat.color.set(lit ? hex : '#1e293b')
        mat.emissive.set(lit ? hex : '#000000')
        mat.emissiveIntensity = lit ? 1.45 : 0
      }

      if (snap.vehicles) {
        const roadCenterX = 0.04
        const travelSpan = A03_TRAFFIC_ROAD_GEOMETRY.travelSpanM
        const laneOff = 0.056
        for (const v of snap.vehicles) {
          const node = this.vehicleNodes.get(v.id)
          if (!node) continue
          // True right-hand bidirectional traffic so every car drives FORWARDS matching its nose `rotY`
          const isLane1 = v.id.endsWith('1')
          if (v.axis === 'EW') {
            node.position.x = roadCenterX + (isLane1 ? v.pos * travelSpan : -v.pos * travelSpan)
            node.position.z = STAGE_CENTER_Z + (isLane1 ? laneOff : -laneOff)
          } else {
            node.position.x = roadCenterX + (isLane1 ? -laneOff : laneOff)
            node.position.z = STAGE_CENTER_Z + (isLane1 ? v.pos * travelSpan : -v.pos * travelSpan)
          }
        }
      }
      return
    }

    if (snap.sceneId === 'A-04') {
      const pool = snap.tanks.find((t) => t.id === 'ground_pool')
      const tower = snap.tanks.find((t) => t.id === 'high_water_tower')
      if (pool && this.poolLiquidMesh) {
        const hScale = Math.max(0.02, pool.level01)
        this.poolLiquidMesh.scale.y = hScale
        this.poolLiquidMesh.position.y = STAGE_BASE_Y + 0.01 + 0.1 * hScale
      }
      if (tower && this.towerLiquidMesh) {
        const hScale = Math.max(0.02, tower.level01)
        this.towerLiquidMesh.scale.y = hScale
        this.towerLiquidMesh.position.y = STAGE_BASE_Y + 0.17 + 0.12 * hScale
      }
      for (const s of snap.sensors) {
        const mesh = this.tankSensorMeshes.get(s.id)
        if (mesh) {
          const mat = mesh.material as THREE.MeshStandardMaterial
          mat.color.set(s.triggered ? '#0ea5e9' : '#475569')
          mat.emissive.set(s.triggered ? '#0284c7' : '#000000')
          mat.emissiveIntensity = s.triggered ? 1.25 : 0
        }
        const ring = this.tankSensorRingMeshes.get(s.id)
        if (ring) {
          const rMat = ring.material as THREE.MeshStandardMaterial
          rMat.color.set(s.triggered ? '#38bdf8' : '#94a3b8')
          rMat.emissive.set(s.triggered ? '#0284c7' : '#000000')
          rMat.emissiveIntensity = s.triggered ? 0.95 : 0
        }
      }
      return
    }

    if (snap.sceneId === 'A-06') {
      for (let i = 0; i < Math.min(4, snap.conveyors.length); i++) {
        const conv = snap.conveyors[i]!
        const ind = this.beltStatusMeshes[i]
        if (ind) {
          const mat = ind.material as THREE.MeshStandardMaterial
          const jammedOrOverflow = conv.overflowCount > 0 || Boolean(conv.jammed)
          mat.color.set(jammedOrOverflow ? '#dc2626' : conv.running ? '#15803d' : '#64748b')
          mat.emissive.set(jammedOrOverflow ? '#991b1b' : conv.running ? '#14532d' : '#000000')
        }

        const wpGroup = this.beltWorkpieceGroups[i]
        if (wpGroup && this.crateTemplateAsset) {
          while (wpGroup.children.length > conv.itemPositions.length) {
            const extra = wpGroup.children.pop()!
            disposeObject3DResources(extra, { disposeGeometries: false, disposeTextures: false })
          }
          while (wpGroup.children.length < conv.itemPositions.length) {
            const crate = this.cloneAssetTemplate(this.crateTemplateAsset)
            if (!crate) break
            wpGroup.add(crate)
          }
          const piledCount = conv.piledCount ?? 0
          const pileStartIdx = Math.max(0, conv.itemPositions.length - piledCount)
          for (let j = 0; j < wpGroup.children.length; j++) {
            const posNorm = (conv.itemPositions[j] ?? 0) / Math.max(0.1, conv.lengthM)
            const obj = wpGroup.children[j]!
            const isPiled = piledCount > 0 && j >= pileStartIdx
            const pileRank = isPiled ? j - pileStartIdx : 0
            obj.position.set(
              posNorm * 0.25,
              isPiled ? pileRank * 0.025 : 0,
              isPiled ? (pileRank % 2 === 0 ? 0.008 : -0.008) : 0,
            )
            obj.rotation.set(0, isPiled ? (pileRank % 2 === 0 ? 0.18 : -0.22) : 0, isPiled ? 0.12 : 0)
          }
        }

        const spillGroup = this.beltSpilledGroups[i]
        const spilled = conv.spilledItems ?? []
        if (spillGroup && this.crateTemplateAsset) {
          while (spillGroup.children.length > spilled.length) {
            const extra = spillGroup.children.pop()!
            disposeObject3DResources(extra, { disposeGeometries: false, disposeTextures: false })
          }
          while (spillGroup.children.length < spilled.length) {
            const crate = this.cloneAssetTemplate(this.crateTemplateAsset)
            if (!crate) break
            spillGroup.add(crate)
          }
          for (let j = 0; j < spillGroup.children.length; j++) {
            const sp = spilled[j]!
            const obj = spillGroup.children[j]!
            obj.position.set(sp.xOffsetNorm * 0.25, sp.yDropM, sp.zOffsetM)
            obj.rotation.set(sp.tiltRad * 0.5, sp.tiltRad, sp.tiltRad)
          }
        }
      }
      return
    }

    if (snap.sceneId === 'A-07') {
      const xNorm = Math.max(0, Math.min(1, m?.armXNorm ?? snap.actuators?.[0]?.normalized01 ?? 0))
      const zNorm = Math.max(0, Math.min(1, m?.armZNorm ?? snap.actuators?.[1]?.normalized01 ?? 0))
      const holding = Boolean(m?.armHolding)
      const clamped = holding || Boolean(m?.armClamped ?? ch.yv_clamp)
      this.setLedState('yv_clamp', clamped, '#f59e0b')

      const turret = this.animatedNodes.get('robot_turret')
      const shoulder = this.animatedNodes.get('robot_shoulder')
      const flange = this.animatedNodes.get('robot_flange')
      const part = this.animatedNodes.get('arm_workpiece')
      const toolPoint = new THREE.Vector3()
      if (turret && shoulder && flange) {
        const reach = Math.hypot(flange.position.x, flange.position.z)
        const neutralAngle = Math.atan2(flange.position.y, reach)
        const targetY = ARM_PICK_HEIGHT + 0.055 + (1 - zNorm) * 0.064
        const pitch = Math.asin((targetY - shoulder.position.y) / Math.hypot(reach, flange.position.y)) - neutralAngle
        const axis = new THREE.Vector3(-flange.position.z, 0, flange.position.x).normalize()
        shoulder.quaternion.setFromAxisAngle(axis, pitch)
        const end = flange.position.clone().applyQuaternion(shoulder.quaternion).add(shoulder.position)
        const offset = Math.atan2(ARM_PICK_DEPTH, ARM_PICK_X)
        const yaw = -Math.atan2(-end.z, end.x) - Math.PI + offset + xNorm * (Math.PI - 2 * offset)
        turret.rotation.y = yaw
        flange.quaternion.copy(turret.quaternion).multiply(shoulder.quaternion).invert()
        this.root.worldToLocal(flange.getWorldPosition(toolPoint))
        this.tagAnchors.get('yv_clamp')?.copy(toolPoint)
      }
      const leftJaw = this.animatedNodes.get('robot_jaw_LEFT')
      const rightJaw = this.animatedNodes.get('robot_jaw_RIGHT')
      const jawOffset = clamped ? 0.0118 : 0.0168
      if (leftJaw) leftJaw.position.x = -jawOffset
      if (rightJaw) rightJaw.position.x = jawOffset
      if (part) {
        const left = snap.sensors.some((sensor) => sensor.id === 'sq_part_left' && sensor.triggered)
        const right = snap.sensors.some((sensor) => sensor.id === 'sq_part_right' && sensor.triggered)
        const exchange = m?.armExchange
        const incoming = this.animatedNodes.get('arm_incoming')
        if (incoming) {
          incoming.visible = exchange !== undefined && exchange >= 0.5
          if (exchange !== undefined) incoming.position.set(-ARM_PICK_X - (1 - exchange) * 0.21, ARM_PICK_HEIGHT, ARM_PICK_DEPTH)
        }
        part.visible = (holding && Boolean(flange)) || left || right || (exchange !== undefined && exchange < 0.5)
        if (holding && flange) part.position.set(toolPoint.x, toolPoint.y - 0.055, toolPoint.z)
        else if (exchange !== undefined) part.position.set(ARM_PICK_X + exchange * 0.21, ARM_PICK_HEIGHT, ARM_PICK_DEPTH)
        else part.position.set(right ? ARM_PICK_X : -ARM_PICK_X, ARM_PICK_HEIGHT, ARM_PICK_DEPTH)
      }
      return
    }

    if (snap.sceneId === 'A-08') {
      this.setLedState('yv_liquid_a', Boolean(ch.yv_liquid_a), '#2563eb')
      this.setLedState('yv_liquid_b', Boolean(ch.yv_liquid_b), '#f59e0b')
      this.setLedState('yv_liquid_c', Boolean(ch.yv_liquid_c), '#10b981')
      this.setLedState('km_mixer', Boolean(ch.km_mixer), '#00798c')
      this.setLedState('yv_drain', Boolean(ch.yv_drain), '#ef4444')
      const tk = snap.tanks[0]
      if (tk && this.processLiquidMesh) {
        const hScale = Math.max(0.02, tk.level01)
        this.processLiquidMesh.scale.y = hScale
        this.processLiquidMesh.position.y = STAGE_BASE_Y + 0.03 + 0.13 * hScale
        const mat = this.processLiquidMesh.material as THREE.MeshStandardMaterial
        mat.color.set(m?.mixColorHex ?? '#2563eb')
      }
      return
    }

    if (snap.sceneId === 'A-11') {
      let anyLit = false
      for (const spec of A11_STAGE_FIXTURE_SPECS) {
        const lit = Boolean(ch[spec.portId])
        if (lit) anyLit = true
        const binding = this.stageFixtureBindings.get(spec.portId)
        if (!binding) continue
        for (const mat of binding.lensMaterials) {
          if (lit) {
            mat.color.set(spec.colorHex)
            mat.emissive.set(spec.colorHex)
            mat.emissiveIntensity = 1.65
          } else {
            mat.color.set('#1f2937')
            mat.emissive.set('#000000')
            mat.emissiveIntensity = 0
          }
        }
        binding.beamMesh.visible = lit
        binding.poolMesh.visible = lit
      }
      if (anyLit) {
        this.stageSpinAngle += 0.07
      }
      const sweep = Math.sin(this.stageSpinAngle) * 0.55
      for (const { spec, fixture, head, lens, beamMesh, poolMesh } of this.stageFixtureBindings.values()) {
        beamMesh.position.copy(lens)
        if (head) {
          poolMesh.position.x = spec.aimOffsetX - Math.sign(spec.x) * sweep * 0.14
          fixture.rotation.y = Math.atan2(poolMesh.position.x - spec.x, poolMesh.position.z - fixture.position.z)
          const horizontal = Math.hypot(poolMesh.position.x - spec.x, poolMesh.position.z - fixture.position.z)
          head.rotation.x = Math.atan2(head.position.y, horizontal) + Math.atan2(lens.y - head.position.y, lens.z - head.position.z)
          beamMesh.position.sub(head.position).applyQuaternion(head.quaternion).add(head.position)
        }
        beamMesh.position.applyQuaternion(fixture.quaternion).add(fixture.position)
        const direction = poolMesh.position.clone().sub(beamMesh.position)
        beamMesh.scale.y = direction.length()
        beamMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), direction.normalize())
      }
      return
    }

    if (snap.sceneId === 'A-12') {
      const jets = m?.fountainJets ?? [0, 0, 0, 0]
      const rOn = Boolean(ch.hl_rgb_r)
      const gOn = Boolean(ch.hl_rgb_g)
      const bOn = Boolean(ch.hl_rgb_b)
      const beatOn = Boolean(ch.hl_beat_accent)
      const anyRgb = rOn || gOn || bOn
      const jetColor = anyRgb
        ? new THREE.Color(rOn ? 0.94 : 0.18, gOn ? 0.85 : 0.45, bOn ? 0.98 : 0.52)
        : new THREE.Color('#38bdf8')

      let anyJetActive = false
      for (let i = 0; i < this.fountainJetGroups.length; i++) {
        const group = this.fountainJetGroups[i]!
        const mat = this.fountainJetMaterials[i]
        const level = jets[i] ?? 0
        // Strictly hide closed water valves (zero floating blue discs when idle/stopped)
        const active = level > 0.02
        group.visible = active
        if (!active) continue
        anyJetActive = true
        const pulse = 1 + Math.sin(this.stageSpinAngle * 2.2 + i * 1.3) * 0.06
        group.scale.set(1, Math.max(0.16, level) * pulse, 1)
        const ripples = this.animatedNodes.get(`fountain_ripples_${i}`)
        if (ripples instanceof THREE.InstancedMesh) {
          const transform = new THREE.Matrix4()
          const landing = Number(ripples.userData.landRadius)
          for (let index = 0; index < ripples.count; index++) {
            const angle = index / ripples.count * Math.PI * 2
            const phase = (this.stageSpinAngle * 0.23 + index * 0.38) % 1
            const radius = 0.006 + 0.013 * phase * level
            transform.makeScale(radius, 1, radius).setPosition(landing * Math.cos(angle), 0.004, landing * Math.sin(angle))
            ripples.setMatrixAt(index, transform)
          }
          ripples.instanceMatrix.needsUpdate = true
        }
        if (mat) {
          mat.color.copy(jetColor)
          mat.emissive.copy(jetColor)
          mat.emissiveIntensity = beatOn ? 0.65 : 0.28
          mat.opacity = 0.42 + level * 0.24
        }
      }
      if (anyJetActive) {
        this.stageSpinAngle += 0.12
      }
      const spray = this.animatedNodes.get('fountain_spray')
      if (spray instanceof THREE.InstancedMesh && (jets[0] ?? 0) > 0.02) {
        const matrix = new THREE.Matrix4()
        for (let index = 0; index < spray.count; index++) {
          const phase = (index * 0.618 + this.stageSpinAngle * 0.18) % 1
          const angle = index * 2.4
          const radius = (0.014 + (index % 9) * 0.003) * phase
          const height = 0.287 + 0.086 * Math.sin(phase * Math.PI) - 0.287 * phase ** 4
          matrix.makeScale(0.78, 1 + phase, 0.78).setPosition(Math.cos(angle) * radius, height, Math.sin(angle) * radius)
          spray.setMatrixAt(index, matrix)
        }
        spray.instanceMatrix.needsUpdate = true
      }
      const underStates = [rOn, gOn, bOn, beatOn] as const
      for (let i = 0; i < this.fountainUnderLights.length; i++) {
        const lens = this.fountainUnderLights[i]!
        const mat = lens.material as THREE.MeshStandardMaterial
        const lit = Boolean(underStates[i])
        const hex = String(lens.userData.underColorHex ?? '#38bdf8')
        mat.color.set(lit ? hex : '#1e293b')
        mat.emissive.set(lit ? hex : '#000000')
        mat.emissiveIntensity = lit ? 1.5 : 0
      }
      return
    }

    if (snap.sceneId === 'A-13') {
      this.setLedState('yv_push_1', Boolean(ch.yv_push_1), '#3b82f6')
      this.setLedState('yv_push_2', Boolean(ch.yv_push_2), '#10b981')
      this.setLedState('yv_push_3', Boolean(ch.yv_push_3), '#f59e0b')
      for (let index = 0; index < 3; index++) {
        const transfer = m?.mailTransfer?.chute === index + 1 ? m.mailTransfer : undefined
        const progress = transfer?.progress ?? 0
        this.extendPusher(`pusher_${index + 1}`, (snap.actuators?.[index]?.normalized01 ?? 0) * 0.089)
        const group = this.beltWorkpieceGroups[index + 1]
        const count = Math.min(m?.mailSortedCounts?.[index] ?? 0, transfer ? 2 : 3)
        this.syncWorkpieceGroup(group, this.cartonTemplateAsset, Array<number>(count + Number(Boolean(transfer))).fill(0), 1, 0)
        group?.children.forEach((parcel, slot) => {
          parcel.scale.setScalar(0.63)
          parcel.rotation.x = 0
          parcel.position.set(0, 0.006, 0.272 - slot * 0.034)
          if (!transfer || slot !== count) return
          const push = Math.min(1, progress / 0.23)
          const slide = THREE.MathUtils.clamp((progress - 0.23) / 0.53, 0, 1)
          const fall = Math.max(0, (progress - 0.76) / 0.24)
          const offset = SORT_BELT_SPAN * (transfer.positionM / MAIL_CONVEYOR.lengthM - 0.5) - SORT_CHUTE_X[index]!
          const landing = 0.272 - Math.min(slot, 2) * 0.034
          parcel.position.set(offset * (1 - push), 0.132 - 0.063 * slide - 0.063 * fall ** 2,
            0.018 + 0.046 * push + 0.128 * slide + (landing - 0.192) * fall)
          parcel.rotation.x = 0.46 * Math.min(1, slide * 5) * (1 - fall)
        })
      }
      const conv = snap.conveyors[0]
      if (conv) {
        this.syncWorkpieceGroup(
          this.beltWorkpieceGroups[0],
          this.cartonTemplateAsset,
          conv.itemPositions,
          conv.lengthM,
          SORT_BELT_SPAN,
        )
        this.beltWorkpieceGroups[0]?.children.forEach((parcel) => parcel.scale.setScalar(0.63))
      }
      return
    }

    if (snap.sceneId === 'A-14') {
      this.setLedState('yv_feed', Boolean(ch.yv_feed), '#0284c7')
      this.setLedState('km_agitator', Boolean(ch.km_agitator), '#16a34a')
      this.setLedState('yv_cooling', Boolean(ch.yv_cooling), '#06b6d4')
      this.setLedState('yv_relief', Boolean(ch.yv_relief), '#dc2626')
      this.setLedState('yv_discharge', Boolean(ch.yv_discharge), '#f59e0b')
      const tk = snap.tanks[0]
      if (tk && this.processLiquidMesh) {
        const hScale = Math.max(0.02, tk.level01)
        this.processLiquidMesh.scale.y = hScale
        this.processLiquidMesh.position.y = STAGE_BASE_Y + 0.04 + 0.13 * hScale
        const tempC = m?.reactorTempC ?? 25
        const tNorm = Math.max(0, Math.min(1, (tempC - 25) / 100))
        const mat = this.processLiquidMesh.material as THREE.MeshStandardMaterial
        mat.color.setRGB(0.08 + tNorm * 0.85, 0.55 - tNorm * 0.35, 0.82 - tNorm * 0.72)
        mat.emissive.setRGB(tNorm * 0.45, tNorm * 0.12, 0)
      }
      return
    }

    if (snap.sceneId === 'A-15') {
      this.setLedState('km_p1_vfd', Boolean(ch.km_p1_vfd), '#0284c7')
      this.setLedState('km_p1_line', Boolean(ch.km_p1_line), '#16a34a')
      this.setLedState('km_p2_vfd', Boolean(ch.km_p2_vfd), '#0284c7')
      this.setLedState('km_p2_line', Boolean(ch.km_p2_line), '#16a34a')
      this.setLedState('hl_const_ok', Boolean(ch.hl_const_ok), '#15803d')
      if (this.processLiquidMesh) {
        const pNorm = Math.max(0.05, Math.min(1, (m?.pipePressureMpa ?? 0.2) / 0.8))
        this.processLiquidMesh.scale.y = pNorm
        this.processLiquidMesh.position.y = STAGE_BASE_Y + 0.08 + 0.13 * pNorm
      }
      return
    }

    if (snap.sceneId === 'A-16') {
      const chuckOn = Boolean(m?.grinderChuckActive)
      const wheelOn = Boolean(m?.grinderWheelRunning)
      this.setLedState('hl_chuck_safe', chuckOn, '#16a34a', '#dc2626')
      this.setLedState('km_wheel_motor', wheelOn, '#f59e0b')
      this.setLedState('km_coolant', Boolean(ch.km_coolant), '#0284c7')
      const wp = this.animatedNodes.get('grinder_workpiece')
      if (wp) {
        const tbl = m?.grinderTableNorm ?? snap.actuators?.[0]?.normalized01 ?? 0
        wp.position.x = -0.085 + tbl * 0.17
      }
      const wheel = this.animatedNodes.get('grinder_wheel')
      if (wheel && wheelOn) {
        wheel.rotation.z -= 0.36
      }
      if (this.grinderSparkMesh) {
        this.grinderSparkMesh.visible = wheelOn && chuckOn
        if (this.grinderSparkMesh.visible) {
          this.stageSpinAngle += 0.35
          const flicker = 0.85 + Math.sin(this.stageSpinAngle * 3.1) * 0.25
          this.grinderSparkMesh.scale.set(flicker, flicker, flicker)
        }
      }
      return
    }

    if (snap.sceneId === 'A-17') {
      const xNorm = Math.max(0, Math.min(1, m?.armXNorm ?? snap.actuators?.[0]?.normalized01 ?? 0))
      const zNorm = Math.max(0, Math.min(1, m?.armZNorm ?? snap.actuators?.[1]?.normalized01 ?? 0))
      const tankIdx = m?.platingTankIndex ?? 0
      this.setLedState('hl_tank_1', tankIdx === 1, '#f59e0b')
      this.setLedState('hl_tank_2', tankIdx === 2, '#0284c7')
      this.setLedState('hl_tank_3', tankIdx === 3, '#10b981')
      const carriageX = -0.29 + xNorm * 0.57
      // Basket bottom lowers from `y = 0.23` cleanly down to `y = 0.035` inside open tank cavity (`0.015..0.105`)
      const basketY = STAGE_BASE_Y + 0.23 - zNorm * 0.195
      const trolley = this.animatedNodes.get('plating_trolley')
      if (trolley) {
        trolley.position.set(carriageX, STAGE_BASE_Y + 0.382, STAGE_CENTER_Z)
      }
      const basket = this.animatedNodes.get('plating_hoist')
      if (basket) {
        basket.position.set(carriageX, basketY, STAGE_CENTER_Z)
      }
      if (this.platingHoistCable) {
        const topY = STAGE_BASE_Y + 0.345
        const botY = basketY + 0.075
        const len = Math.max(0.02, topY - botY)
        this.platingHoistCable.position.set(carriageX, botY + len / 2, STAGE_CENTER_Z)
        this.platingHoistCable.scale.y = len
      }
      return
    }

    if (snap.sceneId === 'A-18') {
      const cartNorm = snap.actuators?.[0]?.normalized01 ?? ((m?.cartStation ?? 1) - 1) / 3
      const st = m?.cartStation ?? 1
      for (let i = 1; i <= 4; i++) {
        this.setLedState(`hl_st_${i}`, st === i, '#16a34a')
      }
      const cart = this.animatedNodes.get('transfer_cart')
      if (cart) {
        cart.position.x = (THREE.MathUtils.clamp(cartNorm, 0, 1) - 0.5) * A18_CART_FIT.stationSpan
      }
      return
    }

    if (snap.sceneId === 'A-19') {
      const carNorm = Math.max(0, Math.min(1, snap.actuators?.[0]?.normalized01 ?? ((m?.elevatorFloor ?? 1) - 1) / 2))
      const doorOpen = Math.max(0, Math.min(1, m?.elevatorDoorOpen01 ?? snap.actuators?.[1]?.normalized01 ?? 0))
      this.setLedState('hl_floor_1', Boolean(ch.hl_floor_1), '#16a34a')
      this.setLedState('hl_floor_2', Boolean(ch.hl_floor_2), '#16a34a')
      this.setLedState('hl_floor_3', Boolean(ch.hl_floor_3), '#16a34a')
      this.setLedState('hl_dir_up', Boolean(ch.hl_dir_up), '#0284c7')
      this.setLedState('hl_dir_down', Boolean(ch.hl_dir_down), '#f59e0b')

      const cabinY = STAGE_BASE_Y + 0.055 + carNorm * 0.274
      const cabin = this.animatedNodes.get('elevator_cabin')
      if (cabin) {
        cabin.position.y = cabinY
      }
      // Slide bi-parting cabin door leaves flush together when doorOpen = 0 and retract into wall pockets at 1
      const closedSlideOffsetM = 0.01385
      const slideInward = (1 - doorOpen) * closedSlideOffsetM
      const leftDoor = this.animatedNodes.get('elevator_door_left')
      const rightDoor = this.animatedNodes.get('elevator_door_right')
      if (leftDoor) {
        const baseX = typeof leftDoor.userData.baseX === 'number' ? leftDoor.userData.baseX : 0
        leftDoor.position.x = baseX + slideInward
      }
      if (rightDoor) {
        const baseX = typeof rightDoor.userData.baseX === 'number' ? rightDoor.userData.baseX : 0
        rightDoor.position.x = baseX - slideInward
      }
      const doorAnchor = this.tagAnchors.get('sq_door_open')
      if (doorAnchor) {
        doorAnchor.y = cabinY + 0.085
      }
      return
    }

    if (snap.sceneId === 'A-20') {
      this.setLedState('km_item_belt', Boolean(ch.km_prod_belt), '#16a34a')
      this.setLedState('km_box_belt', Boolean(ch.km_box_belt), '#0284c7')
      this.setLedState('yv_sealer', Boolean(ch.yv_box_stopper || ch.lamp_box_full), '#f59e0b')
      this.extendPusher('box_stopper', (snap.actuators?.[0]?.normalized01 ?? 0) * 0.065)
      const itemConv = snap.conveyors[0]
      if (itemConv) {
        this.syncWorkpieceGroup(
          this.beltWorkpieceGroups[0],
          this.crateTemplateAsset,
          itemConv.itemPositions,
          itemConv.lengthM,
          0.42 + BOX_DOCK_X,
        )
        this.beltWorkpieceGroups[0]?.children.forEach((product) => product.scale.setScalar(0.38))
      }
      const boxConv = snap.conveyors[1]
      if (boxConv) {
        this.syncWorkpieceGroup(
          this.beltWorkpieceGroups[1],
          this.cartonTemplateAsset,
          boxConv.itemPositions,
          boxConv.lengthM,
          BOX_BELT_SPAN,
        )
        const packed = this.beltWorkpieceGroups[2]
        const carton = this.beltWorkpieceGroups[1]?.children[0]
        const count = carton ? Math.min(6, m?.itemsInCurrentBox ?? 0) : 0
        const fall = m?.productFall
        this.syncWorkpieceGroup(packed, this.crateTemplateAsset, Array<number>(count + Number(fall !== undefined)).fill(0), 1, 0)
        packed?.children.forEach((product, slot) => {
          product.scale.setScalar(0.38)
          const progress = slot === count && fall !== undefined ? fall : 1
          const spread = Math.max(0, (progress - 0.84) / 0.16)
          const cartonX = BOX_BELT_START + (carton?.position.x ?? 0)
          product.position.set(THREE.MathUtils.lerp(BOX_DOCK_X, cartonX + (slot % 3 - 1) * 0.022, spread),
            THREE.MathUtils.lerp(PRODUCT_BELT_HEIGHT, BOX_FLOOR + 0.005, progress ** 2),
            STAGE_CENTER_Z + (Math.floor(slot / 3) - 0.5) * 0.017 * spread)
        })
      }
    }
  }

  applySnapshot(snap: ViewportAutomationSnapshot | null): void {
    this.latestSnapshot = snap
    if (!snap) {
      this.root.visible = false
      if (this.activeSceneId !== null) {
        this.clearActiveStage()
      }
      return
    }

    // A-09 and A-10 are rendered directly through the mounted CAD VFD + 3-phase motor `.glb` assets
    if (snap.sceneId === 'A-09' || snap.sceneId === 'A-10') {
      this.root.visible = false
      if (this.activeSceneId !== null) {
        this.clearActiveStage()
      }
      return
    }

    this.root.visible = true
    if (this.activeSceneId !== snap.sceneId) {
      this.buildStageForScene(snap.sceneId)
    }
    this.applyRuntimeValues(snap)
  }

  /**
   * Projects registered 3D sensor/actuator anchor positions (and fallback belt/tank nodes)
   * onto 2D viewport coordinates for Factory I/O-style interactive 3D I/O Tag Overlays.
   */
  projectTagAnchors(
    camera: THREE.Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): ProjectedAutomationTagAnchor[] {
    if (!this.root.visible) return []
    this.root.updateWorldMatrix(true, false)
    const out: ProjectedAutomationTagAnchor[] = []
    const world = new THREE.Vector3()
    const proj = new THREE.Vector3()
    const camPos = new THREE.Vector3()
    const camDir = new THREE.Vector3()
    const toPoint = new THREE.Vector3()
    camera.getWorldPosition(camPos)
    camera.getWorldDirection(camDir)

    const pushLocal = (key: string, local: THREE.Vector3): void => {
      world.copy(local).applyMatrix4(this.root.matrixWorld)
      // Strict camera-forward & frustum culling so off-screen/rear tags are hidden
      toPoint.subVectors(world, camPos)
      const inFront = toPoint.dot(camDir) > 0.05
      proj.copy(world).project(camera)
      const visible =
        inFront &&
        proj.z >= -1 &&
        proj.z <= 1 &&
        Math.abs(proj.x) <= 0.98 &&
        Math.abs(proj.y) <= 0.98
      out.push({
        key,
        screenX: (proj.x * 0.5 + 0.5) * viewportWidth,
        screenY: (-proj.y * 0.5 + 0.5) * viewportHeight,
        visible,
      })
    }

    for (const [key, local] of this.tagAnchors.entries()) {
      pushLocal(key, local)
    }

    return out
  }

  /**
   * Appends world-space active indicator LEDs & traffic lamps into a shared caller-owned
   * list so the viewport renders ALL cabinet + island glows in a single additive InstancedMesh draw call.
   */
  collectLitIndicatorGlows(
    out: Array<{ readonly x: number; readonly y: number; readonly z: number; readonly sizeM: number; readonly color: THREE.Color }>,
    tmpVec: THREE.Vector3,
  ): void {
    if (!this.root.visible) return
    const pushIfLit = (mesh: THREE.Mesh, baseRadius: number): void => {
      if (!mesh.visible || !(mesh.material instanceof THREE.MeshStandardMaterial)) return
      const em = mesh.material.emissive
      if (em.r + em.g + em.b <= 0.08 || mesh.material.emissiveIntensity <= 0.05) return
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
      mesh.geometry.boundingBox!.getCenter(tmpVec).applyMatrix4(mesh.matrixWorld)
      out.push({
        x: tmpVec.x,
        y: tmpVec.y,
        z: tmpVec.z,
        sizeM: baseRadius * ISLAND_LOCAL_SCALE * 5.2,
        color: em,
      })
    }
    for (const mesh of this.namedLeds.values()) {
      const r = typeof mesh.userData.glowRadius === 'number' ? mesh.userData.glowRadius : 0.012
      pushIfLit(mesh, r)
    }
    for (const lamp of this.trafficLamps.values()) {
      pushIfLit(lamp, 0.016)
    }
  }

  dispose(): void {
    this.clearActiveStage()
  }
}
