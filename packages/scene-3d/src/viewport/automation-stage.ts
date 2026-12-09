import * as THREE from 'three'
import { A03_TRAFFIC_ROAD_GEOMETRY } from '@plc-sim/core'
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
    { controlId: 'sel_mode_chase', portId: 'sel_mode_chase', label: '流水', colorHex: '#38bdf8' },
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
  stageSpotlight: '/assets/scenes/stage-spotlight.glb',
  stageMovingHead: '/assets/scenes/stage-moving-head.glb',
  transferCart: '/assets/scenes/transfer-cart.glb',
  cardboardCarton: '/assets/scenes/cardboard-carton.glb',
  pneumaticPusher: '/assets/scenes/pneumatic-pusher.glb',
  opticalScanner: '/assets/scenes/optical-scanner.glb',
  feedHopper: '/assets/scenes/feed-hopper.glb',
  buzzerPodium: '/assets/scenes/buzzer-podium.glb',
  shaftStructure: '/assets/scenes/shaft-structure.glb',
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
  private fountainJetMeshes: THREE.Mesh[] = []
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

    this.sevenSegMeshes.clear()
    this.trafficLamps.clear()
    this.vehicleNodes.clear()
    this.tankSensorMeshes.clear()
    this.tankSensorRingMeshes.clear()
    this.namedLeds.clear()
    this.fieldControlIndicators.clear()
    this.animatedNodes.clear()
    this.tagAnchors.clear()
    this.fountainJetMeshes = []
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

  /**
   * Builds a bezel-mounted industrial indicator lamp (dark metallic collar + glowing dome lens)
   * grounded with a slender anodized aluminum sensor stalk when elevated, and registers its
   * position as a 3D I/O tag anchor.
   */
  private addLed(
    id: string,
    x: number,
    y: number,
    z: number,
    radius = 0.012,
    withStalk = false,
    tagPortId?: string | null,
  ): THREE.Mesh {
    const bezel = this.registerProceduralMesh(
      new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 1.25, radius * 1.35, radius * 0.85, 16),
        new THREE.MeshStandardMaterial({ color: '#273440', roughness: 0.42, metalness: 0.65 }),
      ),
    )
    bezel.rotation.x = Math.PI / 2
    bezel.position.set(x, y, z - radius * 0.25)

    if (withStalk && y > STAGE_BASE_Y + 0.03) {
      const stalkH = y - STAGE_BASE_Y
      const stalk = this.registerProceduralMesh(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.0045, 0.0055, stalkH, 10),
          new THREE.MeshStandardMaterial({ color: '#9ba8b4', roughness: 0.34, metalness: 0.78 }),
        ),
      )
      stalk.position.set(x, STAGE_BASE_Y + stalkH / 2, z - radius * 0.6)
      const foot = this.registerProceduralMesh(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.014, 0.016, 0.008, 12),
          new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.5, metalness: 0.55 }),
        ),
      )
      foot.position.set(x, STAGE_BASE_Y + 0.004, z - radius * 0.6)
    }

    const mesh = this.registerProceduralMesh(
      new THREE.Mesh(
        new THREE.SphereGeometry(radius, 14, 10),
        new THREE.MeshStandardMaterial({
          color: '#1e293b',
          emissive: '#000000',
          emissiveIntensity: 0,
          roughness: 0.30,
          metalness: 0.0,
        }),
      ),
    )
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

  /** Grounds stepped conveyors or elevated hoppers with an anodized aluminum riser plinth. */
  private addRiserBlock(x: number, height: number, z: number, width: number, depth: number): void {
    if (height <= 0.004) return
    const riser = this.registerProceduralMesh(
      new THREE.Mesh(
        new THREE.BoxGeometry(width, height, depth),
        new THREE.MeshStandardMaterial({ color: '#8f9daa', roughness: 0.42, metalness: 0.68 }),
      ),
    )
    riser.position.set(x, STAGE_BASE_Y + height / 2, z)
    riser.castShadow = true
    riser.receiveShadow = true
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
    const pipe = this.registerProceduralMesh(
      new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, len, 14),
        new THREE.MeshStandardMaterial({ color: '#c4d0da', roughness: 0.26, metalness: 0.86 }),
      ),
    )
    pipe.position.copy(start).addScaledVector(dir, 0.5)
    pipe.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
    pipe.castShadow = true
    pipe.receiveShadow = true
  }

  /**
   * Builds an industrial sight-glass level gauge tube (stainless end flanges + clear glass housing)
   * around a dynamic fluid level column.
   */
  private addSightGlassFrame(x: number, bottomY: number, height: number, z: number, radius: number): void {
    const flangeMat = new THREE.MeshStandardMaterial({
      color: '#b8c5d0',
      roughness: 0.28,
      metalness: 0.85,
    })
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#e0f2fe',
      transparent: true,
      opacity: 0.26,
      roughness: 0.12,
      metalness: 0.1,
      depthWrite: false,
    })
    const botCap = this.registerProceduralMesh(
      new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.38, radius * 1.38, 0.012, 16), flangeMat),
    )
    botCap.position.set(x, bottomY, z)
    const topCap = this.registerProceduralMesh(
      new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.38, radius * 1.38, 0.012, 16), flangeMat.clone()),
    )
    topCap.position.set(x, bottomY + height, z)
    const glassTube = this.registerProceduralMesh(
      new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.18, radius * 1.18, height, 16, 1, true), glassMat),
    )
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
      const ring = this.registerProceduralMesh(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.022, 0.024, 0.012, 18),
          new THREE.MeshStandardMaterial({
            color: ctrl.colorHex,
            emissive: ctrl.colorHex,
            emissiveIntensity: 0.35,
            roughness: 0.35,
            metalness: 0.25,
          }),
        ),
      )
      ring.position.set(bx, STAGE_BASE_Y + 0.008, bz)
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
        btnAsset.root.position.set(bx - center.x, STAGE_BASE_Y + 0.012 - box.min.y, bz - center.z)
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
      // Assembly line: 2x flat-belt conveyors + overhead ISO cylinder press + inspection arch + totes
      const wpGroup = new THREE.Group()
      wpGroup.position.set(-0.32, stageBaseY + 0.136, stageCenterZ)
      this.root.add(wpGroup)
      this.beltWorkpieceGroups.push(wpGroup)

      this.addLed('km_belt', -0.26, stageBaseY + 0.19, stageCenterZ + 0.12, 0.012, true, 'km_belt')
      this.addLed('yv_press', 0, stageBaseY + 0.34, stageCenterZ + 0.12, 0.012, true, 'yv_press_down')
      this.addLed('hl_pass', 0.24, stageBaseY + 0.24, stageCenterZ + 0.12, 0.012, true, 'lamp_run')
      this.addLed('hl_reject', 0.3, stageBaseY + 0.24, stageCenterZ + 0.12, 0.012, true, 'yv_sort_eject')
      this.addLed('sq_base_entry', -0.32, stageBaseY + 0.16, stageCenterZ + 0.12, 0.011, true, 'sq_base_entry')
      this.addLed('sq_exit_done', 0.22, stageBaseY + 0.28, stageCenterZ + 0.12, 0.011, true, 'sq_exit_done')

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.pneumaticPusher, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.opticalScanner, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.workpieceCrate, gen, abort.signal),
      ]).then(([b1, b2, press, scanner, crate]) => {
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
        if (press) {
          this.loadedAssets.push(press)
          press.root.position.set(0, stageBaseY + 0.3, stageCenterZ)
          press.root.rotation.z = -Math.PI / 2
          this.tagAutomationSubtree(press.root, { portId: 'sq_press_down', partId: 'press_cylinder' })
          this.root.add(press.root)
          this.animatedNodes.set('press_head', press.root)
        }
        if (scanner) {
          this.loadedAssets.push(scanner)
          scanner.root.scale.setScalar(1.06)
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

      // Both signal heads face the student camera (+Z) so all 6 red/yellow/green lenses stay readable from default framing
      const lampPositions: readonly {
        readonly prefix: 'ew' | 'ns'
        readonly x: number
        readonly z: number
      }[] = [
        { prefix: 'ew', x: roadCenterX - 0.19, z: stageCenterZ - 0.17 },
        { prefix: 'ns', x: roadCenterX + 0.19, z: stageCenterZ - 0.17 },
      ]

      for (const post of lampPositions) {
        const colors: readonly [string, number][] = [
          ['red', 0.246],
          ['yellow', 0.217],
          ['green', 0.188],
        ]
        for (const [col, yOff] of colors) {
          const lamp = this.registerProceduralMesh(
            new THREE.Mesh(
              new THREE.SphereGeometry(0.014, 14, 10),
              new THREE.MeshStandardMaterial({
                color: '#1e293b',
                emissive: '#000000',
                emissiveIntensity: 0,
                roughness: 0.25,
              }),
            ),
          )
          lamp.position.set(post.x, stageBaseY + yOff, post.z + 0.028)
          lamp.userData.automationPortId = `${post.prefix}_${col}`
          this.trafficLamps.set(`${post.prefix}_${col}`, lamp)
        }
      }

      const styleSignalPole = (root: THREE.Object3D): void => {
        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh) || !obj.material) return
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
          for (const mat of mats) {
            if (!(mat instanceof THREE.MeshStandardMaterial)) continue
            const lower = mat.name.toLowerCase()
            if (lower.includes('red') || lower.includes('lens') || lower.includes('signal')) {
              // Strip baked permanent red emissive from source GLB so dark lamps stay genuinely off
              mat.color.set('#1f2937')
              mat.emissive.set('#000000')
              mat.emissiveIntensity = 0
            } else {
              mat.color.set('#2c3540')
              mat.roughness = 0.52
              mat.metalness = 0.55
            }
          }
        })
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
        if (sigEw) {
          this.loadedAssets.push(sigEw)
          sigEw.root.position.set(roadCenterX - 0.19, stageBaseY + 0.004, stageCenterZ - 0.17)
          styleSignalPole(sigEw.root)
          this.tagAutomationSubtree(sigEw.root, { portId: 'ew_red', partId: 'signal_ew' })
          this.root.add(sigEw.root)
        }
        if (sigNs) {
          this.loadedAssets.push(sigNs)
          sigNs.root.position.set(roadCenterX + 0.19, stageBaseY + 0.004, stageCenterZ - 0.17)
          styleSignalPole(sigNs.root)
          this.tagAutomationSubtree(sigNs.root, { portId: 'ns_red', partId: 'signal_ns' })
          this.root.add(sigNs.root)
        }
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
          pump.root.position.set(-0.01, stageBaseY, stageCenterZ + 0.06)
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
      this.addSightGlassFrame(-0.28, stageBaseY + 0.01, 0.2, stageCenterZ + 0.14, 0.022)

      this.towerLiquidMesh = this.registerProceduralMesh(
        new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.24, 16), waterMatTower),
      )
      this.towerLiquidMesh.position.set(0.26, stageBaseY + 0.29, stageCenterZ + 0.17)
      this.addSightGlassFrame(0.26, stageBaseY + 0.17, 0.24, stageCenterZ + 0.17, 0.024)

      for (const spec of A04_LEVEL_PROBE_SPECS) {
        // Graduation collar ring encircling the transparent sight glass at the exact trigger threshold
        const ring = this.registerProceduralMesh(
          new THREE.Mesh(
            new THREE.TorusGeometry(spec.tubeRadius + 0.0045, 0.0028, 8, 28),
            new THREE.MeshStandardMaterial({
              color: '#94a3b8',
              emissive: '#000000',
              emissiveIntensity: 0,
              roughness: 0.32,
              metalness: 0.65,
            }),
          ),
        )
        ring.rotation.x = Math.PI / 2
        ring.position.set(spec.tubeX, spec.probeY, spec.tubeZ)
        this.tankSensorRingMeshes.set(spec.sensorId, ring)

        // Horizontal stainless clamp bracket linking sight-glass graduation collar to probe LED head
        const armLength = 0.032
        const arm = this.registerProceduralMesh(
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.0032, 0.0032, armLength, 10),
            new THREE.MeshStandardMaterial({
              color: '#9ba8b4',
              roughness: 0.34,
              metalness: 0.78,
            }),
          ),
        )
        arm.rotation.z = Math.PI / 2
        arm.position.set(
          spec.tubeX + spec.sideDir * (spec.tubeRadius + 0.004 + armLength * 0.5),
          spec.probeY,
          spec.tubeZ,
        )

        const ledX = spec.tubeX + spec.sideDir * (spec.tubeRadius + 0.004 + armLength + 0.006)
        const dot = this.addLed(spec.sensorId, ledX, spec.probeY, spec.tubeZ, 0.011, false)
        this.tankSensorMeshes.set(spec.sensorId, dot)
      }
      // Stainless steel process piping: reservoir -> centrifugal pump -> elevated water tower
      this.addStainlessPipe(-0.21, stageBaseY + 0.055, stageCenterZ + 0.04, -0.07, stageBaseY + 0.055, stageCenterZ + 0.05)
      this.addStainlessPipe(0.06, stageBaseY + 0.088, stageCenterZ + 0.05, 0.22, stageBaseY + 0.088, stageCenterZ + 0.02)
      this.addStainlessPipe(0.22, stageBaseY + 0.088, stageCenterZ + 0.02, 0.22, stageBaseY + 0.26, stageCenterZ + 0.02)
      this.registerTagAnchor('pump_motor', -0.01, stageBaseY + 0.19, stageCenterZ + 0.06)
      return
    }

    if (sceneId === 'A-05') {
      // Quiz buzzer: 4 contestant podiums + center 7-segment scoreboard
      const podiumX = [-0.39, -0.13, 0.13, 0.39]
      for (let i = 0; i < 4; i++) {
        this.addLed(`hl_seat_${i + 1}`, podiumX[i]!, stageBaseY + 0.23, stageCenterZ + 0.12, 0.016, false, `lamp_team_${i + 1}`)
      }
      this.addLed('ha_buzzer', 0, stageBaseY + 0.46, stageCenterZ - 0.06, 0.016, false, 'buzzer')

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.sevenSegDisplay, gen, abort.signal),
        ...podiumX.map(() =>
          this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.buzzerPodium, gen, abort.signal),
        ),
      ]).then(([board, ...podiums]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (board) {
          this.loadedAssets.push(board)
          board.root.scale.setScalar(0.72)
          board.root.position.set(0, stageBaseY + 0.28, stageCenterZ - 0.14)
          const nativeSegs = extractNativeSevenSegMeshes(board.root)
          this.sevenSegMeshes.clear()
          for (const [segId, mesh] of nativeSegs.entries()) {
            this.proceduralMeshes.push(mesh)
            this.sevenSegMeshes.set(segId, mesh)
          }
          if (this.sevenSegMeshes.size === 0) {
            this.buildSevenSegOverlay(0, stageBaseY + 0.28, stageCenterZ - 0.032, 0.72)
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
        if (crateAsset) this.crateTemplateAsset = crateAsset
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
      // 6-axis industrial robot arm between left/right conveyor platforms + clamped workpiece
      this.addLed('yv_clamp', 0, stageBaseY + 0.42, stageCenterZ + 0.14)
      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.robotArm6Axis, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.workpieceCrate, gen, abort.signal),
      ]).then(([arm, leftBelt, rightBelt, crate]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (arm) {
          this.loadedAssets.push(arm)
          arm.root.position.set(0, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(arm.root, { portId: 'yv_clamp', partId: 'robot_arm' })
          this.root.add(arm.root)
          this.animatedNodes.set('robot_arm', arm.root)
        }
        if (leftBelt) {
          this.loadedAssets.push(leftBelt)
          leftBelt.root.scale.setScalar(0.78)
          leftBelt.root.position.set(-0.34, stageBaseY, stageCenterZ + 0.04)
          this.tagAutomationSubtree(leftBelt.root, { portId: 'sq_part_left', partId: 'left_platform' })
          this.root.add(leftBelt.root)
        }
        if (rightBelt) {
          this.loadedAssets.push(rightBelt)
          rightBelt.root.scale.setScalar(0.78)
          rightBelt.root.position.set(0.34, stageBaseY, stageCenterZ + 0.04)
          this.tagAutomationSubtree(rightBelt.root, { portId: 'sq_part_right', partId: 'right_platform' })
          this.root.add(rightBelt.root)
        }
        if (crate) {
          this.loadedAssets.push(crate)
          crate.root.position.set(-0.28, stageBaseY + 0.108, stageCenterZ + 0.04)
          this.root.add(crate.root)
          this.animatedNodes.set('arm_workpiece', crate.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-07') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-08') {
      // Multi-liquid mixing tank with live blended RGB fluid sight column
      this.addLed('yv_liquid_a', -0.22, stageBaseY + 0.36, stageCenterZ + 0.12)
      this.addLed('yv_liquid_b', 0, stageBaseY + 0.38, stageCenterZ + 0.12)
      this.addLed('yv_liquid_c', 0.22, stageBaseY + 0.36, stageCenterZ + 0.12)
      this.addLed('km_mixer', 0.24, stageBaseY + 0.22, stageCenterZ + 0.12)
      this.addLed('yv_drain', 0, stageBaseY + 0.04, stageCenterZ + 0.16)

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
      this.addSightGlassFrame(0, stageBaseY + 0.02, 0.26, stageCenterZ + 0.17, 0.032)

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
      // Stage lighting gantry truss + 4 spotlights + 2 moving heads + 8 dynamic light orbs
      for (let i = 0; i < 8; i++) {
        const x = -0.42 + i * 0.12
        this.addLed(`hl_spot_${i + 1}`, x, stageBaseY + 0.36, stageCenterZ + 0.09, 0.022, false, `spot_${i + 1}`)
      }
      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.gantryFrame, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.stageSpotlight, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.stageSpotlight, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.stageSpotlight, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.stageSpotlight, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.stageMovingHead, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.stageMovingHead, gen, abort.signal),
      ]).then(([truss, s1, s2, s3, s4, mh1, mh2]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (truss) {
          this.loadedAssets.push(truss)
          truss.root.position.set(0, stageBaseY, stageCenterZ - 0.04)
          this.root.add(truss.root)
        }
        const spots = [s1, s2, s3, s4]
        const sx = [-0.36, -0.12, 0.12, 0.36]
        spots.forEach((sp, i) => {
          if (!sp) return
          this.loadedAssets.push(sp)
          sp.root.position.set(sx[i]!, stageBaseY + 0.42, stageCenterZ)
          this.tagAutomationSubtree(sp.root, { portId: `spot_${i + 1}`, partId: `spotlight_${i + 1}` })
          this.root.add(sp.root)
        })
        if (mh1) {
          this.loadedAssets.push(mh1)
          mh1.root.position.set(-0.24, stageBaseY + 0.02, stageCenterZ + 0.08)
          this.tagAutomationSubtree(mh1.root, { portId: 'spot_5', partId: 'moving_head_1' })
          this.root.add(mh1.root)
          this.animatedNodes.set('moving_head_1', mh1.root)
        }
        if (mh2) {
          this.loadedAssets.push(mh2)
          mh2.root.position.set(0.24, stageBaseY + 0.02, stageCenterZ + 0.08)
          this.tagAutomationSubtree(mh2.root, { portId: 'spot_6', partId: 'moving_head_2' })
          this.root.add(mh2.root)
          this.animatedNodes.set('moving_head_2', mh2.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-11') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-12') {
      // Musical fountain: basin + pump GLB + 4 ring dynamic water jet columns
      const jetRadii = [0.026, 0.065, 0.115, 0.165]
      const jetHeights = [0.34, 0.27, 0.21, 0.16]
      const jetPortIds = ['yv_jet_center', 'yv_jet_inner', 'yv_jet_mid', 'yv_jet_outer'] as const
      for (let i = 0; i < 4; i++) {
        const mesh = this.registerProceduralMesh(
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.012, 0.02 + i * 0.008, jetHeights[i]!, 16),
            new THREE.MeshStandardMaterial({
              color: '#38bdf8',
              emissive: '#0284c7',
              transparent: true,
              opacity: 0.78,
              roughness: 0.12,
            }),
          ),
        )
        mesh.position.set(i === 0 ? 0 : (i % 2 === 0 ? 1 : -1) * jetRadii[i]!, stageBaseY + 0.15, stageCenterZ)
        mesh.userData.automationPortId = jetPortIds[i]
        this.fountainJetMeshes.push(mesh)
      }

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.waterReservoir, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.waterPump, gen, abort.signal),
      ]).then(([basin, pump]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (basin) {
          this.loadedAssets.push(basin)
          basin.root.scale.set(1.4, 0.5, 1.2)
          basin.root.position.set(0, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(basin.root, { portId: 'sq_pool_low', partId: 'fountain_basin' })
          this.root.add(basin.root)
        }
        if (pump) {
          this.loadedAssets.push(pump)
          pump.root.position.set(-0.34, stageBaseY, stageCenterZ + 0.08)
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
      // Mail sorting line: 2x conveyors + overhead inspection arch + 3 ISO pneumatic pushers + cartons
      const wpGroup = new THREE.Group()
      wpGroup.position.set(-0.38, stageBaseY + 0.136, stageCenterZ)
      this.root.add(wpGroup)
      this.beltWorkpieceGroups.push(wpGroup)

      this.addLed('yv_push_1', -0.12, stageBaseY + 0.18, stageCenterZ + 0.13, 0.012, true)
      this.addLed('yv_push_2', 0.1, stageBaseY + 0.18, stageCenterZ + 0.13, 0.012, true)
      this.addLed('yv_push_3', 0.32, stageBaseY + 0.18, stageCenterZ + 0.13, 0.012, true)

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.opticalScanner, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.pneumaticPusher, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.pneumaticPusher, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.pneumaticPusher, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.cardboardCarton, gen, abort.signal),
      ]).then(([b1, b2, scan, p1, p2, p3, carton]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (carton) this.cartonTemplateAsset = carton
        if (b1) {
          this.loadedAssets.push(b1)
          b1.root.position.set(-0.14, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(b1.root, { portId: 'km_main_belt', partId: 'mail_belt_1' })
          this.root.add(b1.root)
        }
        if (b2) {
          this.loadedAssets.push(b2)
          b2.root.position.set(0.14, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(b2.root, { portId: 'sq_belt_end', partId: 'mail_belt_2' })
          this.root.add(b2.root)
        }
        if (scan) {
          this.loadedAssets.push(scan)
          scan.root.scale.setScalar(1.06)
          scan.root.position.set(-0.28, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(scan.root, { portId: 'sq_scan_gate', partId: 'mail_scanner' })
          this.root.add(scan.root)
        }
        const pushers: readonly [LoadedGlbAsset | null, number, string, string][] = [
          [p1, -0.12, 'pusher_1', 'yv_push_1'],
          [p2, 0.1, 'pusher_2', 'yv_push_2'],
          [p3, 0.32, 'pusher_3', 'yv_push_3'],
        ]
        for (const [asset, x, key, portId] of pushers) {
          if (!asset) continue
          this.addRiserBlock(x, 0.14, stageCenterZ - 0.14, 0.04, 0.06)
          this.loadedAssets.push(asset)
          asset.root.position.set(x, stageBaseY + 0.142, stageCenterZ - 0.12)
          asset.root.rotation.y = Math.PI / 2
          this.tagAutomationSubtree(asset.root, { portId, partId: key })
          this.root.add(asset.root)
          this.animatedNodes.set(key, asset.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-13') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-14') {
      // Reactor vessel + thermal color-shifting sight column + valve/agitator LEDs
      this.addLed('yv_feed', -0.22, stageBaseY + 0.38, stageCenterZ + 0.12)
      this.addLed('km_agitator', 0, stageBaseY + 0.44, stageCenterZ + 0.12)
      this.addLed('yv_cooling', 0.22, stageBaseY + 0.24, stageCenterZ + 0.12)
      this.addLed('yv_relief', 0.18, stageBaseY + 0.42, stageCenterZ + 0.12)
      this.addLed('yv_discharge', 0, stageBaseY + 0.04, stageCenterZ + 0.15)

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
      this.addSightGlassFrame(0, stageBaseY + 0.03, 0.26, stageCenterZ + 0.18, 0.03)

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
      // Constant pressure water supply: supply reservoir + 2 parallel pumps + pressure tower
      this.addLed('km_p1_vfd', -0.08, stageBaseY + 0.16, stageCenterZ + 0.14)
      this.addLed('km_p1_line', -0.02, stageBaseY + 0.16, stageCenterZ + 0.14)
      this.addLed('km_p2_vfd', 0.08, stageBaseY + 0.16, stageCenterZ + 0.14)
      this.addLed('km_p2_line', 0.14, stageBaseY + 0.16, stageCenterZ + 0.14)
      this.addLed('hl_const_ok', 0.32, stageBaseY + 0.36, stageCenterZ + 0.15)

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
      this.addSightGlassFrame(0.32, stageBaseY + 0.09, 0.26, stageCenterZ + 0.16, 0.022)
      // Stainless steel parallel suction/discharge header manifold
      this.addStainlessPipe(-0.26, stageBaseY + 0.055, stageCenterZ + 0.05, 0.12, stageBaseY + 0.055, stageCenterZ + 0.05)
      this.addStainlessPipe(0.12, stageBaseY + 0.09, stageCenterZ + 0.05, 0.29, stageBaseY + 0.09, stageCenterZ + 0.02)
      this.addStainlessPipe(0.29, stageBaseY + 0.09, stageCenterZ + 0.02, 0.29, stageBaseY + 0.26, stageCenterZ + 0.02)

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
          p1.root.position.set(-0.05, stageBaseY, stageCenterZ + 0.05)
          this.tagAutomationSubtree(p1.root, { portId: 'km_p1_vfd', partId: 'pump_1' })
          this.root.add(p1.root)
        }
        if (p2) {
          this.loadedAssets.push(p2)
          p2.root.position.set(0.11, stageBaseY, stageCenterZ + 0.05)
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
      // Surface grinder GLB + reciprocating workpiece + chuck safety & wheel status LEDs
      this.addLed('hl_chuck_safe', -0.22, stageBaseY + 0.24, stageCenterZ + 0.15, 0.017)
      this.addLed('km_wheel_motor', 0, stageBaseY + 0.34, stageCenterZ + 0.15, 0.016)
      this.addLed('km_coolant', 0.22, stageBaseY + 0.24, stageCenterZ + 0.15, 0.015)

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.surfaceGrinder, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.workpieceCrate, gen, abort.signal),
      ]).then(([grinder, wp]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (grinder) {
          this.loadedAssets.push(grinder)
          grinder.root.position.set(0, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(grinder.root, { portId: 'km_wheel_motor', partId: 'surface_grinder' })
          this.root.add(grinder.root)
        }
        if (wp) {
          this.loadedAssets.push(wp)
          wp.root.scale.set(1.2, 0.35, 0.8)
          wp.root.position.set(-0.14, stageBaseY + 0.15, stageCenterZ + 0.06)
          this.tagAutomationSubtree(wp.root, { portId: 'sq_table_left', partId: 'grinder_workpiece' })
          this.root.add(wp.root)
          this.animatedNodes.set('grinder_workpiece', wp.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-16') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-17') {
      // Electroplating line: gantry frame + 3 treatment tanks + traveling hoist carriage
      this.addLed('hl_tank_1', -0.06, stageBaseY + 0.2, stageCenterZ + 0.14, 0.012, false, 'sq_tank_1')
      this.addLed('hl_tank_2', 0.14, stageBaseY + 0.2, stageCenterZ + 0.14, 0.012, false, 'sq_tank_2')
      this.addLed('hl_tank_3', 0.34, stageBaseY + 0.2, stageCenterZ + 0.14, 0.012, false, 'sq_tank_3')

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.gantryFrame, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.mixingTank, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.mixingTank, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.mixingTank, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.workpieceCrate, gen, abort.signal),
      ]).then(([gantry, t1, t2, t3, basket]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (gantry) {
          this.loadedAssets.push(gantry)
          gantry.root.position.set(0.05, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(gantry.root, { portId: 'sq_home', partId: 'plating_gantry' })
          this.root.add(gantry.root)
        }
        const tanks: readonly [LoadedGlbAsset | null, number, string][] = [
          [t1, -0.06, 'sq_tank_1'],
          [t2, 0.14, 'sq_tank_2'],
          [t3, 0.34, 'sq_tank_3'],
        ]
        for (const [tk, x, portId] of tanks) {
          if (!tk) continue
          this.loadedAssets.push(tk)
          tk.root.scale.setScalar(0.42)
          tk.root.position.set(x, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(tk.root, { portId, partId: portId })
          this.root.add(tk.root)
        }
        if (basket) {
          this.loadedAssets.push(basket)
          basket.root.position.set(-0.28, stageBaseY + 0.28, stageCenterZ + 0.04)
          this.root.add(basket.root)
          this.animatedNodes.set('plating_hoist', basket.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-17') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-18') {
      // Automatic feeding rail cart across stations 1..4 + loading hopper
      const stX = [-0.36, -0.12, 0.12, 0.36]
      stX.forEach((x, idx) => {
        this.addLed(`hl_st_${idx + 1}`, x, stageBaseY + 0.04, stageCenterZ + 0.13, 0.012, false, `sq_pos_${idx + 1}`)
      })

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.conveyorBelt, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.feedHopper, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.transferCart, gen, abort.signal),
      ]).then(([r1, r2, hopper, cart]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (r1) {
          this.loadedAssets.push(r1)
          r1.root.scale.set(1.1, 0.42, 0.85)
          r1.root.position.set(-0.2, stageBaseY, stageCenterZ)
          this.root.add(r1.root)
        }
        if (r2) {
          this.loadedAssets.push(r2)
          r2.root.scale.set(1.1, 0.42, 0.85)
          r2.root.position.set(0.2, stageBaseY, stageCenterZ)
          this.root.add(r2.root)
        }
        if (hopper) {
          this.loadedAssets.push(hopper)
          hopper.root.position.set(-0.36, stageBaseY + 0.22, stageCenterZ)
          this.tagAutomationSubtree(hopper.root, { portId: 'yv_load_gate', partId: 'feed_hopper' })
          this.root.add(hopper.root)
        }
        if (cart) {
          this.loadedAssets.push(cart)
          cart.root.position.set(-0.36, stageBaseY + 0.058, stageCenterZ)
          this.tagAutomationSubtree(cart.root, { portId: 'sq_pos_1', partId: 'transfer_cart' })
          this.root.add(cart.root)
          this.animatedNodes.set('transfer_cart', cart.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-18') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-19') {
      // 3-floor elevator: shaft structure GLB + rising elevator cabin GLB + floor & door LEDs
      const f1 = this.addLed('hl_floor_1', 0.22, stageBaseY + 0.08, stageCenterZ + 0.14)
      const f2 = this.addLed('hl_floor_2', 0.22, stageBaseY + 0.28, stageCenterZ + 0.14)
      const f3 = this.addLed('hl_floor_3', 0.22, stageBaseY + 0.48, stageCenterZ + 0.14)
      f1.userData.automationControlId = 'btn_car_f1'
      f2.userData.automationControlId = 'btn_car_f2'
      f3.userData.automationControlId = 'btn_car_f3'
      this.addLed('hl_dir_up', -0.22, stageBaseY + 0.46, stageCenterZ + 0.14)
      this.addLed('hl_dir_down', -0.22, stageBaseY + 0.4, stageCenterZ + 0.14)
      const doorLed = this.addLed('door_open_glow', 0, stageBaseY + 0.12, stageCenterZ + 0.16, 0.016, false, 'sq_door_open')
      doorLed.userData.automationControlId = 'btn_door_open_cmd'

      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.shaftStructure, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.elevatorCabin, gen, abort.signal),
      ]).then(([shaft, cabin]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (shaft) {
          this.loadedAssets.push(shaft)
          shaft.root.position.set(0, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(shaft.root, { portId: 'sq_floor_1', partId: 'elevator_shaft' })
          this.root.add(shaft.root)
        }
        if (cabin) {
          this.loadedAssets.push(cabin)
          cabin.root.position.set(0, stageBaseY + 0.02, stageCenterZ + 0.02)
          this.tagAutomationSubtree(cabin.root, {
            controlId: 'sq_light_curtain',
            portId: 'sq_light_curtain',
            partId: 'elevator_cabin',
          })
          this.root.add(cabin.root)
          this.animatedNodes.set('elevator_cabin', cabin.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-19') this.applyRuntimeValues(this.latestSnapshot)
      })
      return
    }

    if (sceneId === 'A-20') {
      // Automatic packing line: elevated item conveyor + feed hopper + carton conveyor + sealer cylinder
      this.addRiserBlock(-0.28, 0.07, stageCenterZ, 0.25, 0.15)
      const itemGroup = new THREE.Group()
      itemGroup.position.set(-0.42, stageBaseY + 0.206, stageCenterZ)
      this.root.add(itemGroup)
      this.beltWorkpieceGroups.push(itemGroup)

      const boxGroup = new THREE.Group()
      boxGroup.position.set(-0.1, stageBaseY + 0.136, stageCenterZ)
      this.root.add(boxGroup)
      this.beltWorkpieceGroups.push(boxGroup)

      this.addLed('km_item_belt', -0.28, stageBaseY + 0.26, stageCenterZ + 0.12, 0.012, true, 'km_prod_belt')
      this.addLed('km_box_belt', 0.18, stageBaseY + 0.18, stageCenterZ + 0.12, 0.012, true, 'km_box_belt')
      this.addLed('yv_sealer', 0.26, stageBaseY + 0.3, stageCenterZ + 0.12, 0.012, true, 'yv_box_stopper')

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
        if (carton) this.cartonTemplateAsset = carton
        if (bItem) {
          this.loadedAssets.push(bItem)
          bItem.root.position.set(-0.28, stageBaseY + 0.07, stageCenterZ)
          this.tagAutomationSubtree(bItem.root, { portId: 'km_prod_belt', partId: 'item_belt' })
          this.root.add(bItem.root)
        }
        if (bBox) {
          this.loadedAssets.push(bBox)
          bBox.root.position.set(0.14, stageBaseY, stageCenterZ)
          this.tagAutomationSubtree(bBox.root, { portId: 'sq_box_ready', partId: 'box_belt' })
          this.root.add(bBox.root)
        }
        if (hopper) {
          this.loadedAssets.push(hopper)
          hopper.root.position.set(-0.04, stageBaseY + 0.16, stageCenterZ)
          this.tagAutomationSubtree(hopper.root, { portId: 'sq_product_drop', partId: 'packing_hopper' })
          this.root.add(hopper.root)
        }
        if (sealer) {
          this.loadedAssets.push(sealer)
          sealer.root.position.set(0.26, stageBaseY + 0.28, stageCenterZ)
          sealer.root.rotation.z = -Math.PI / 2
          this.tagAutomationSubtree(sealer.root, { portId: 'yv_box_stopper', partId: 'box_sealer' })
          this.root.add(sealer.root)
          this.animatedNodes.set('box_sealer', sealer.root)
        }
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
        pressHead.position.y = STAGE_BASE_Y + 0.3 - pressPos * 0.11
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
              isPiled ? pileRank * 0.022 : 0,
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
      const xNorm = m?.armXNorm ?? snap.actuators?.[0]?.normalized01 ?? 0
      const zNorm = m?.armZNorm ?? snap.actuators?.[1]?.normalized01 ?? 0
      const clamped = Boolean(m?.armClamped ?? ch.yv_clamp)
      this.setLedState('yv_clamp', clamped, '#f59e0b')

      const arm = this.animatedNodes.get('robot_arm')
      if (arm) {
        arm.rotation.y = (0.5 - xNorm) * 1.9
        arm.position.y = STAGE_BASE_Y - zNorm * 0.04
      }
      const wp = this.animatedNodes.get('arm_workpiece')
      if (wp) {
        const wpX = clamped ? -0.28 + xNorm * 0.56 : xNorm > 0.7 ? 0.28 : -0.28
        const wpY = clamped ? STAGE_BASE_Y + 0.25 - zNorm * 0.13 : STAGE_BASE_Y + 0.108
        wp.position.set(wpX, wpY, STAGE_CENTER_Z + 0.04)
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
      const palette = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899']
      let anyLit = false
      for (let i = 1; i <= 8; i++) {
        const lit = Boolean(ch[`spot_${i}`])
        if (lit) anyLit = true
        this.setLedState(`hl_spot_${i}`, lit, palette[i - 1]!)
      }
      if (anyLit) {
        this.stageSpinAngle += 0.08
      }
      const mh1 = this.animatedNodes.get('moving_head_1')
      const mh2 = this.animatedNodes.get('moving_head_2')
      if (mh1) mh1.rotation.y = Math.sin(this.stageSpinAngle) * 0.75
      if (mh2) mh2.rotation.y = -Math.sin(this.stageSpinAngle) * 0.75
      return
    }

    if (snap.sceneId === 'A-12') {
      const jets = m?.fountainJets ?? [0, 0, 0, 0]
      const r = ch.hl_rgb_r ? 239 : 40
      const g = ch.hl_rgb_g ? 210 : 120
      const b = ch.hl_rgb_b ? 250 : 140
      const jetColor = new THREE.Color(r / 255, g / 255, b / 255)
      const baseHeights = [0.34, 0.27, 0.21, 0.16]
      for (let i = 0; i < this.fountainJetMeshes.length; i++) {
        const mesh = this.fountainJetMeshes[i]!
        const h = Math.max(0.02, jets[i] ?? 0)
        mesh.scale.y = h
        mesh.position.y = STAGE_BASE_Y + 0.05 + (baseHeights[i]! * h) / 2
        const mat = mesh.material as THREE.MeshStandardMaterial
        mat.color.copy(jetColor)
        mat.emissive.copy(jetColor).multiplyScalar(ch.hl_beat_accent ? 0.65 : 0.3)
      }
      return
    }

    if (snap.sceneId === 'A-13') {
      this.setLedState('yv_push_1', Boolean(ch.yv_push_1), '#3b82f6')
      this.setLedState('yv_push_2', Boolean(ch.yv_push_2), '#10b981')
      this.setLedState('yv_push_3', Boolean(ch.yv_push_3), '#f59e0b')
      for (let i = 1; i <= 3; i++) {
        const node = this.animatedNodes.get(`pusher_${i}`)
        if (node) {
          node.position.z = STAGE_CENTER_Z - 0.12 + (ch[`yv_push_${i}`] ? 0.065 : 0)
        }
      }
      const conv = snap.conveyors[0]
      if (conv) {
        this.syncWorkpieceGroup(
          this.beltWorkpieceGroups[0],
          this.cartonTemplateAsset,
          conv.itemPositions,
          conv.lengthM,
          0.76,
        )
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
      this.setLedState('hl_chuck_safe', Boolean(m?.grinderChuckActive), '#16a34a', '#dc2626')
      this.setLedState('km_wheel_motor', Boolean(m?.grinderWheelRunning), '#f59e0b')
      this.setLedState('km_coolant', Boolean(ch.km_coolant), '#0284c7')
      const wp = this.animatedNodes.get('grinder_workpiece')
      if (wp) {
        const tbl = m?.grinderTableNorm ?? snap.actuators?.[0]?.normalized01 ?? 0
        wp.position.x = -0.14 + tbl * 0.28
      }
      return
    }

    if (snap.sceneId === 'A-17') {
      const xNorm = m?.armXNorm ?? snap.actuators?.[0]?.normalized01 ?? 0
      const zNorm = m?.armZNorm ?? snap.actuators?.[1]?.normalized01 ?? 0
      const tankIdx = m?.platingTankIndex ?? 0
      this.setLedState('hl_tank_1', tankIdx === 1, '#f59e0b')
      this.setLedState('hl_tank_2', tankIdx === 2, '#0284c7')
      this.setLedState('hl_tank_3', tankIdx === 3, '#10b981')
      const hoist = this.animatedNodes.get('plating_hoist')
      if (hoist) {
        hoist.position.set(-0.28 + xNorm * 0.62, STAGE_BASE_Y + 0.29 - zNorm * 0.2, STAGE_CENTER_Z + 0.04)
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
        cart.position.x = -0.36 + cartNorm * 0.72
      }
      return
    }

    if (snap.sceneId === 'A-19') {
      const carNorm = snap.actuators?.[0]?.normalized01 ?? ((m?.elevatorFloor ?? 1) - 1) / 2
      const doorOpen = m?.elevatorDoorOpen01 ?? snap.actuators?.[1]?.normalized01 ?? 0
      this.setLedState('hl_floor_1', Boolean(ch.hl_floor_1), '#16a34a')
      this.setLedState('hl_floor_2', Boolean(ch.hl_floor_2), '#16a34a')
      this.setLedState('hl_floor_3', Boolean(ch.hl_floor_3), '#16a34a')
      this.setLedState('hl_dir_up', Boolean(ch.hl_dir_up), '#0284c7')
      this.setLedState('hl_dir_down', Boolean(ch.hl_dir_down), '#f59e0b')
      this.setLedState('door_open_glow', doorOpen > 0.15, '#38bdf8')

      const cabin = this.animatedNodes.get('elevator_cabin')
      if (cabin) {
        cabin.position.y = STAGE_BASE_Y + 0.02 + carNorm * 0.42
      }
      const doorGlow = this.namedLeds.get('door_open_glow')
      if (doorGlow) {
        doorGlow.position.y = STAGE_BASE_Y + 0.1 + carNorm * 0.42
      }
      return
    }

    if (snap.sceneId === 'A-20') {
      this.setLedState('km_item_belt', Boolean(ch.km_prod_belt), '#16a34a')
      this.setLedState('km_box_belt', Boolean(ch.km_box_belt), '#0284c7')
      this.setLedState('yv_sealer', Boolean(ch.yv_box_stopper || ch.lamp_box_full), '#f59e0b')
      const sealer = this.animatedNodes.get('box_sealer')
      if (sealer) {
        sealer.position.y = STAGE_BASE_Y + 0.28 - (ch.yv_box_stopper ? 0.075 : 0)
      }
      const itemConv = snap.conveyors[0]
      if (itemConv) {
        this.syncWorkpieceGroup(
          this.beltWorkpieceGroups[0],
          this.crateTemplateAsset,
          itemConv.itemPositions,
          itemConv.lengthM,
          0.34,
        )
      }
      const boxConv = snap.conveyors[1]
      if (boxConv) {
        this.syncWorkpieceGroup(
          this.beltWorkpieceGroups[1],
          this.cartonTemplateAsset,
          boxConv.itemPositions,
          boxConv.lengthM,
          0.48,
        )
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

    // Also project traffic signal heads (A-03) when present
    if (this.trafficLamps.size > 0) {
      pushLocal('ew_green', new THREE.Vector3(0.04 - 0.19, 0.295, -0.17))
      pushLocal('ns_green', new THREE.Vector3(0.04 + 0.19, 0.295, -0.17))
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
      mesh.getWorldPosition(tmpVec)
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
