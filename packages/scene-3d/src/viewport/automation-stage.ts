import * as THREE from 'three'
import {
  disposeObject3DResources,
  loadGlbAssetWithAnchors,
  type LoadedGlbAsset,
} from '../loader/glb-loader'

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
} as const

export interface ViewportSpilledWorkpiece {
  readonly id: number
  readonly xOffsetNorm: number
  readonly yDropM: number
  readonly zOffsetM: number
  readonly tiltRad: number
}

/**
 * Decoupled visual snapshot contract for the 3D automation bench overlay
 * (keeps `@plc-sim/scene-3d` strictly independent of `@plc-sim/sim-worker`).
 *
 * All industrial equipment (7-segment housing, traffic intersection/signals/vehicles,
 * water tower/reservoir/pump, stepped conveyor belts and workpiece crates) is loaded
 * strictly from ready-made `.glb` assets under `/assets/scenes/*.glb`; only dynamic
 * process media (live liquid level columns and emissive LED indicator overlays) are
 * updated procedurally.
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
}

export class AutomationStageController {
  readonly root: THREE.Group
  private activeSceneId: string | null = null
  private stageGeneration = 0
  private stageAbort: AbortController | null = null
  private latestSnapshot: ViewportAutomationSnapshot | null = null

  // Loaded ready-made GLB assets owned by the active scene stage
  private loadedAssets: LoadedGlbAsset[] = []
  // Dynamic procedural indicator/fluid overlays disposed separately from GLB template geometries
  private proceduralMeshes: THREE.Mesh[] = []

  // A-01 seven segment emissive LED bar overlays
  private sevenSegMeshes = new Map<string, THREE.Mesh>()
  // A-03 traffic signal emissive lamps & ready-made vehicle GLB roots
  private trafficLamps = new Map<string, THREE.Mesh>()
  private vehicleNodes = new Map<string, THREE.Object3D>()
  // A-04 dynamic liquid level columns & level probe LED indicators
  private poolLiquidMesh: THREE.Mesh | null = null
  private towerLiquidMesh: THREE.Mesh | null = null
  private tankSensorMeshes = new Map<string, THREE.Mesh>()
  // A-06 4-stage conveyor belt indicators, workpiece pools, spilled pools & crate GLB template
  private beltStatusMeshes: THREE.Mesh[] = []
  private beltWorkpieceGroups: THREE.Group[] = []
  private beltSpilledGroups: THREE.Group[] = []
  private crateTemplateAsset: LoadedGlbAsset | null = null
  // Alarm beacon LED
  private alarmBeacon: THREE.Mesh | null = null

  constructor() {
    this.root = new THREE.Group()
    this.root.name = 'AutomationProcessStageGroup'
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

    for (const g of this.beltWorkpieceGroups) this.clearGroupClones(g)
    for (const g of this.beltSpilledGroups) this.clearGroupClones(g)

    for (const mesh of this.proceduralMeshes) {
      mesh.parent?.remove(mesh)
      mesh.geometry.dispose()
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) m.dispose()
      } else if (mesh.material instanceof THREE.Material) {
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

    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]!)
    }

    this.sevenSegMeshes.clear()
    this.trafficLamps.clear()
    this.vehicleNodes.clear()
    this.tankSensorMeshes.clear()
    this.beltStatusMeshes = []
    this.beltWorkpieceGroups = []
    this.beltSpilledGroups = []
    this.poolLiquidMesh = null
    this.towerLiquidMesh = null
    this.alarmBeacon = null
    this.activeSceneId = null
  }

  private registerProceduralMesh(mesh: THREE.Mesh, parent: THREE.Object3D = this.root): THREE.Mesh {
    this.proceduralMeshes.push(mesh)
    parent.add(mesh)
    return mesh
  }

  private async loadStageGlb(
    url: string,
    generation: number,
    signal: AbortSignal,
  ): Promise<LoadedGlbAsset | null> {
    try {
      const asset = await loadGlbAssetWithAnchors(url, { signal })
      if (generation !== this.stageGeneration || signal.aborted) {
        asset.dispose()
        return null
      }
      asset.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true
          obj.receiveShadow = true
        }
      })
      return asset
    } catch {
      return null
    }
  }

  private cloneCrateInstance(): THREE.Object3D | null {
    if (!this.crateTemplateAsset) return null
    const clone = this.crateTemplateAsset.root.clone(true)
    clone.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material) {
        obj.material = Array.isArray(obj.material)
          ? obj.material.map((m) => m.clone())
          : obj.material.clone()
      }
    })
    return clone
  }

  private buildStageForScene(sceneId: string): void {
    this.clearActiveStage()
    this.activeSceneId = sceneId
    const gen = this.stageGeneration
    const abort = new AbortController()
    this.stageAbort = abort

    const stageBaseY = 0.855
    const stageCenterZ = -1.76

    // Dynamic safety alarm status LED
    this.alarmBeacon = this.registerProceduralMesh(
      new THREE.Mesh(
        new THREE.SphereGeometry(0.016, 14, 10),
        new THREE.MeshStandardMaterial({
          color: '#15803d',
          emissive: '#000000',
          roughness: 0.35,
        }),
      ),
    )
    this.alarmBeacon.position.set(0.56, stageBaseY + 0.04, stageCenterZ)

    if (sceneId === 'A-01') {
      // Ready-made 7-segment display housing GLB + flush emissive LED segment overlays
      void this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.sevenSegDisplay, gen, abort.signal).then(
        (housing) => {
          if (!housing) return
          this.loadedAssets.push(housing)
          housing.root.position.set(0, 1.38, -1.96)
          this.root.add(housing.root)
        },
      )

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
            new THREE.PlaneGeometry(w, h),
            new THREE.MeshStandardMaterial({
              color: '#2b3945',
              emissive: '#000000',
              roughness: 0.25,
            }),
          ),
        )
        mesh.position.set(x, 1.38 + y, -1.832)
        this.sevenSegMeshes.set(id, mesh)
      }
      return
    }

    if (sceneId === 'A-03') {
      // Load ready-made 4-way asphalt intersection, 2x traffic signal posts & 4x vehicles
      const lampPositions: readonly {
        readonly prefix: 'ew' | 'ns'
        readonly x: number
        readonly z: number
        readonly rotY: number
      }[] = [
        { prefix: 'ew', x: -0.22, z: stageCenterZ - 0.16, rotY: 0 },
        { prefix: 'ns', x: 0.22, z: stageCenterZ - 0.16, rotY: Math.PI },
      ]

      for (const post of lampPositions) {
        const colors: readonly [string, number][] = [
          ['red', 0.245],
          ['yellow', 0.218],
          ['green', 0.191],
        ]
        for (const [col, yOff] of colors) {
          const lamp = this.registerProceduralMesh(
            new THREE.Mesh(
              new THREE.SphereGeometry(0.011, 12, 10),
              new THREE.MeshStandardMaterial({ color: '#334155', emissive: '#000000' }),
            ),
          )
          lamp.position.set(post.x, stageBaseY + yOff, post.z + 0.03)
          this.trafficLamps.set(`${post.prefix}_${col}`, lamp)
        }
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
          road.root.position.set(0, stageBaseY - 0.09, stageCenterZ)
          this.root.add(road.root)
        }
        if (sigEw) {
          this.loadedAssets.push(sigEw)
          sigEw.root.position.set(-0.22, stageBaseY, stageCenterZ - 0.16)
          this.root.add(sigEw.root)
        }
        if (sigNs) {
          this.loadedAssets.push(sigNs)
          sigNs.root.position.set(0.22, stageBaseY, stageCenterZ - 0.16)
          sigNs.root.rotation.y = Math.PI
          this.root.add(sigNs.root)
        }
        const pairs: readonly [string, LoadedGlbAsset | null, number][] = [
          ['car_ew_1', carEw1, Math.PI / 2],
          ['car_ew_2', carEw2, -Math.PI / 2],
          ['car_ns_1', carNs1, 0],
          ['car_ns_2', carNs2, Math.PI],
        ]
        for (const [id, asset, rotY] of pairs) {
          if (!asset) continue
          this.loadedAssets.push(asset)
          asset.root.rotation.y = rotY
          asset.root.position.set(0, stageBaseY + 0.048, stageCenterZ)
          this.root.add(asset.root)
          this.vehicleNodes.set(id, asset.root)
        }
        if (this.latestSnapshot?.sceneId === 'A-03') {
          this.applyRuntimeValues(this.latestSnapshot)
        }
      })
      return
    }

    if (sceneId === 'A-04') {
      // Load ready-made water reservoir, elevated water tower & centrifugal pump GLBs
      void Promise.all([
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.waterReservoir, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.waterTower, gen, abort.signal),
        this.loadStageGlb(BENCHMARK_SCENE_GLB_URLS.waterPump, gen, abort.signal),
      ]).then(([reservoir, tower, pump]) => {
        if (gen !== this.stageGeneration || abort.signal.aborted) return
        if (reservoir) {
          this.loadedAssets.push(reservoir)
          reservoir.root.position.set(-0.28, stageBaseY, stageCenterZ)
          this.root.add(reservoir.root)
        }
        if (tower) {
          this.loadedAssets.push(tower)
          tower.root.position.set(0.26, stageBaseY, stageCenterZ)
          this.root.add(tower.root)
        }
        if (pump) {
          this.loadedAssets.push(pump)
          pump.root.position.set(-0.01, stageBaseY, stageCenterZ + 0.06)
          this.root.add(pump.root)
        }
      })

      // Dynamic translucent fluid level sight columns (permitted runtime fluid media per AGENTS.md §4)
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

      this.towerLiquidMesh = this.registerProceduralMesh(
        new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.24, 16), waterMatTower),
      )
      this.towerLiquidMesh.position.set(0.26, stageBaseY + 0.29, stageCenterZ + 0.17)

      const sensorSpecs: readonly [string, number, number][] = [
        ['sensor_s1_tower_high', 0.41, stageBaseY + 0.39],
        ['sensor_s2_tower_low', 0.41, stageBaseY + 0.21],
        ['sensor_s3_pool_high', -0.43, stageBaseY + 0.21],
        ['sensor_s4_pool_low', -0.43, stageBaseY + 0.06],
      ]
      for (const [id, x, y] of sensorSpecs) {
        const dot = this.registerProceduralMesh(
          new THREE.Mesh(
            new THREE.SphereGeometry(0.013, 12, 10),
            new THREE.MeshStandardMaterial({ color: '#64748b', emissive: '#000000' }),
          ),
        )
        dot.position.set(x, y, stageCenterZ + 0.1)
        this.tankSensorMeshes.set(id, dot)
      }
      return
    }

    if (sceneId === 'A-06') {
      // 4 cascaded stepped conveyor lanes (M1 -> M2 -> M3 -> M4) using ready-made Kenney GLB models
      const laneWidth = 0.27
      const startX = -0.46
      const laneCoords: { x: number; y: number }[] = []
      for (let i = 0; i < 4; i++) {
        const x = startX + i * 0.3
        const y = stageBaseY + 0.12 - i * 0.032
        laneCoords.push({ x, y })

        const indicator = this.registerProceduralMesh(
          new THREE.Mesh(
            new THREE.SphereGeometry(0.012, 12, 10),
            new THREE.MeshStandardMaterial({ color: '#64748b', emissive: '#000000' }),
          ),
        )
        indicator.position.set(x, y + 0.072, stageCenterZ + 0.085)
        this.beltStatusMeshes.push(indicator)

        const wpGroup = new THREE.Group()
        wpGroup.name = `ConveyorWorkpieces_${i}`
        wpGroup.position.set(x - laneWidth / 2, y + 0.052, stageCenterZ)
        this.root.add(wpGroup)
        this.beltWorkpieceGroups.push(wpGroup)

        const spillGroup = new THREE.Group()
        spillGroup.name = `ConveyorSpilled_${i}`
        spillGroup.position.set(x - laneWidth / 2, y + 0.052, stageCenterZ)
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
          this.crateTemplateAsset = crateAsset
        }
        for (let i = 0; i < 4; i++) {
          const beltAsset = results[i]
          const pos = laneCoords[i]!
          if (beltAsset) {
            this.loadedAssets.push(beltAsset)
            beltAsset.root.position.set(pos.x, pos.y, stageCenterZ)
            this.root.add(beltAsset.root)
          }
        }
        if (this.latestSnapshot?.sceneId === 'A-06') {
          this.applyRuntimeValues(this.latestSnapshot)
        }
      })
    }
  }

  private applyRuntimeValues(snap: ViewportAutomationSnapshot): void {
    if (this.alarmBeacon && this.alarmBeacon.material instanceof THREE.MeshStandardMaterial) {
      const alarmed = snap.safetyAlarmCount > 0
      this.alarmBeacon.material.color.set(alarmed ? '#dc2626' : '#15803d')
      this.alarmBeacon.material.emissive.set(alarmed ? '#991b1b' : '#000000')
    }

    if (snap.sceneId === 'A-01' && snap.emitters[0]) {
      const ch = snap.emitters[0].channels
      for (const [id, mesh] of this.sevenSegMeshes.entries()) {
        const lit = Boolean(ch[id])
        const mat = mesh.material as THREE.MeshStandardMaterial
        mat.color.set(lit ? '#ef4444' : '#2b3945')
        mat.emissive.set(lit ? '#dc2626' : '#000000')
      }
    }

    if (snap.sceneId === 'A-03' && snap.emitters[0]) {
      const ch = snap.emitters[0].channels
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
        mat.color.set(lit ? hex : '#334155')
        mat.emissive.set(lit ? hex : '#000000')
      }

      if (snap.vehicles) {
        for (const v of snap.vehicles) {
          const node = this.vehicleNodes.get(v.id)
          if (!node) continue
          if (v.axis === 'EW') {
            node.position.x = v.pos * 0.34
            node.position.z = -1.76 + (v.id.endsWith('1') ? 0.055 : -0.055)
          } else {
            node.position.x = v.id.endsWith('1') ? 0.055 : -0.055
            node.position.z = -1.76 + v.pos * 0.32
          }
        }
      }
    }

    if (snap.sceneId === 'A-04') {
      const pool = snap.tanks.find((t) => t.id === 'ground_pool')
      const tower = snap.tanks.find((t) => t.id === 'high_water_tower')
      if (pool && this.poolLiquidMesh) {
        const hScale = Math.max(0.02, pool.level01)
        this.poolLiquidMesh.scale.y = hScale
        this.poolLiquidMesh.position.y = 0.855 + 0.01 + 0.1 * hScale
      }
      if (tower && this.towerLiquidMesh) {
        const hScale = Math.max(0.02, tower.level01)
        this.towerLiquidMesh.scale.y = hScale
        this.towerLiquidMesh.position.y = 0.855 + 0.17 + 0.12 * hScale
      }
      for (const s of snap.sensors) {
        const mesh = this.tankSensorMeshes.get(s.id)
        if (!mesh) continue
        const mat = mesh.material as THREE.MeshStandardMaterial
        mat.color.set(s.triggered ? '#00798c' : '#64748b')
        mat.emissive.set(s.triggered ? '#005f6e' : '#000000')
      }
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
            const crate = this.cloneCrateInstance()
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
            const crate = this.cloneCrateInstance()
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

  dispose(): void {
    this.clearActiveStage()
  }
}
