import * as THREE from 'three'

/**
 * Decoupled visual snapshot contract for the 3D automation bench overlay
 * (keeps `@plc-sim/scene-3d` strictly independent of `@plc-sim/sim-worker`).
 * Industrial devices (VFD, 3-phase motor, MCB, lamps, pushbuttons) are ALWAYS loaded
 * from ready-made CAD `.glb` assets via `syncSceneLayout`; this controller exclusively
 * renders runtime dynamic process media (7-segment emissive LEDs, dynamic liquid level
 * columns, traffic signal lights & lane vehicles, conveyor moving workpieces).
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
    readonly overflowCount: number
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

  // A-01 seven segment emissive meshes
  private sevenSegMeshes = new Map<string, THREE.Mesh>()
  // A-03 traffic signal lamps & vehicles
  private trafficLamps = new Map<string, THREE.Mesh>()
  private vehicleMeshes = new Map<string, THREE.Mesh>()
  // A-04 dynamic liquid level columns & probe indicators
  private poolLiquidMesh: THREE.Mesh | null = null
  private towerLiquidMesh: THREE.Mesh | null = null
  private tankSensorMeshes = new Map<string, THREE.Mesh>()
  // A-06 4-stage conveyor belt indicators & workpiece pools
  private beltStatusMeshes: THREE.Mesh[] = []
  private beltWorkpieceGroups: THREE.Group[] = []
  // Alarm beacon
  private alarmBeacon: THREE.Mesh | null = null

  private readonly matOff = new THREE.MeshStandardMaterial({
    color: '#2b3945',
    roughness: 0.7,
    metalness: 0.1,
  })

  constructor() {
    this.root = new THREE.Group()
    this.root.name = 'AutomationProcessStageGroup'
    this.root.visible = false
  }

  private clearActiveStage(): void {
    while (this.root.children.length > 0) {
      const child = this.root.children[0]!
      this.root.remove(child)
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose()
          if (obj.material !== this.matOff) {
            if (Array.isArray(obj.material)) {
              for (const m of obj.material) m.dispose()
            } else if (obj.material instanceof THREE.Material) {
              obj.material.dispose()
            }
          }
        }
      })
    }
    this.sevenSegMeshes.clear()
    this.trafficLamps.clear()
    this.vehicleMeshes.clear()
    this.tankSensorMeshes.clear()
    this.beltStatusMeshes = []
    this.beltWorkpieceGroups = []
    this.poolLiquidMesh = null
    this.towerLiquidMesh = null
    this.alarmBeacon = null
    this.activeSceneId = null
  }

  private buildStageForScene(sceneId: string): void {
    this.clearActiveStage()
    this.activeSceneId = sceneId

    // Bench stage platform positioned cleanly on the front workbench surface
    const stageBaseY = 0.855
    const stageCenterZ = -1.76

    const beaconGeo = new THREE.SphereGeometry(0.018, 16, 12)
    const beaconMat = new THREE.MeshStandardMaterial({
      color: '#15803d',
      emissive: '#000000',
      roughness: 0.35,
    })
    this.alarmBeacon = new THREE.Mesh(beaconGeo, beaconMat)
    this.alarmBeacon.position.set(0.56, stageBaseY + 0.04, stageCenterZ)
    this.root.add(this.alarmBeacon)

    if (sceneId === 'A-01') {
      // Seven-segment LED display panel mounted at ergonomic eye angle
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.42, 0.024),
        new THREE.MeshStandardMaterial({ color: '#14202b', roughness: 0.65 }),
      )
      panel.position.set(0, 1.38, -1.96)
      this.root.add(panel)

      const segSpecs: readonly [string, number, number, number, number][] = [
        ['a', 0, 0.13, 0.12, 0.022],
        ['b', 0.068, 0.065, 0.022, 0.11],
        ['c', 0.068, -0.065, 0.022, 0.11],
        ['d', 0, -0.13, 0.12, 0.022],
        ['e', -0.068, -0.065, 0.022, 0.11],
        ['f', -0.068, 0.065, 0.022, 0.11],
        ['g', 0, 0, 0.12, 0.022],
        ['dp', 0.115, -0.13, 0.026, 0.026],
      ]
      for (const [id, x, y, w, h] of segSpecs) {
        const mat = new THREE.MeshStandardMaterial({
          color: '#2b3945',
          emissive: '#000000',
          roughness: 0.3,
        })
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.012), mat)
        mesh.position.set(x, 1.38 + y, -1.944)
        this.root.add(mesh)
        this.sevenSegMeshes.set(id, mesh)
      }
      return
    }

    if (sceneId === 'A-03') {
      // Intersection asphalt cross-roads on bench surface
      const roadMat = new THREE.MeshStandardMaterial({ color: '#263440', roughness: 0.9 })
      const roadEw = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.008, 0.22), roadMat)
      roadEw.position.set(0, stageBaseY + 0.004, stageCenterZ)
      const roadNs = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.008, 0.44), roadMat)
      roadNs.position.set(0, stageBaseY + 0.005, stageCenterZ)
      this.root.add(roadEw, roadNs)

      // EW and NS traffic signal heads
      const buildSignalPost = (
        prefix: 'ew' | 'ns',
        x: number,
        z: number,
      ): void => {
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.008, 0.008, 0.24, 10),
          new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.5 }),
        )
        post.position.set(x, stageBaseY + 0.12, z)
        const housing = new THREE.Mesh(
          new THREE.BoxGeometry(0.044, 0.12, 0.036),
          new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.6 }),
        )
        housing.position.set(x, stageBaseY + 0.25, z)
        this.root.add(post, housing)

        const colors: readonly [string, number][] = [
          ['red', 0.034],
          ['yellow', 0],
          ['green', -0.034],
        ]
        for (const [col, dy] of colors) {
          const lamp = new THREE.Mesh(
            new THREE.SphereGeometry(0.013, 12, 10),
            new THREE.MeshStandardMaterial({ color: '#334155', emissive: '#000000' }),
          )
          lamp.position.set(x, stageBaseY + 0.25 + dy, z + 0.019)
          this.root.add(lamp)
          this.trafficLamps.set(`${prefix}_${col}`, lamp)
        }
      }
      buildSignalPost('ew', -0.2, stageCenterZ - 0.14)
      buildSignalPost('ns', 0.2, stageCenterZ - 0.14)

      const carIds = ['car_ew_1', 'car_ew_2', 'car_ns_1', 'car_ns_2']
      for (const id of carIds) {
        const isEw = id.includes('_ew_')
        const car = new THREE.Mesh(
          new THREE.BoxGeometry(isEw ? 0.07 : 0.042, 0.032, isEw ? 0.042 : 0.07),
          new THREE.MeshStandardMaterial({
            color: isEw ? '#00798c' : '#d97706',
            roughness: 0.4,
          }),
        )
        car.position.set(0, stageBaseY + 0.026, stageCenterZ)
        this.root.add(car)
        this.vehicleMeshes.set(id, car)
      }
      return
    }

    if (sceneId === 'A-04') {
      // Dynamic translucent water tanks + live liquid level media (per §4.5 allowed dynamic fluid)
      const shellMat = new THREE.MeshStandardMaterial({
        color: '#cbd5e1',
        transparent: true,
        opacity: 0.3,
        roughness: 0.18,
      })
      const waterMat = new THREE.MeshStandardMaterial({
        color: '#0284c7',
        transparent: true,
        opacity: 0.78,
        roughness: 0.2,
      })

      // Ground Pool (left)
      const poolShell = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.26, 20), shellMat)
      poolShell.position.set(-0.28, stageBaseY + 0.13, stageCenterZ)
      const poolLiquid = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.132, 0.24, 20), waterMat.clone())
      poolLiquid.position.set(-0.28, stageBaseY + 0.01, stageCenterZ)
      this.poolLiquidMesh = poolLiquid
      this.root.add(poolShell, poolLiquid)

      // High Water Tower (right, elevated)
      const stand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.045, 0.22, 12),
        new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.6 }),
      )
      stand.position.set(0.26, stageBaseY + 0.11, stageCenterZ)
      const towerShell = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.34, 20), shellMat)
      towerShell.position.set(0.26, stageBaseY + 0.39, stageCenterZ)
      const towerLiquid = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.132, 0.32, 20), waterMat.clone())
      towerLiquid.position.set(0.26, stageBaseY + 0.23, stageCenterZ)
      this.towerLiquidMesh = towerLiquid
      this.root.add(stand, towerShell, towerLiquid)

      const sensorSpecs: readonly [string, number, number][] = [
        ['sensor_s1_tower_high', 0.42, stageBaseY + 0.51],
        ['sensor_s2_tower_low', 0.42, stageBaseY + 0.32],
        ['sensor_s3_pool_high', -0.44, stageBaseY + 0.23],
        ['sensor_s4_pool_low', -0.44, stageBaseY + 0.07],
      ]
      for (const [id, x, y] of sensorSpecs) {
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(0.014, 12, 10),
          new THREE.MeshStandardMaterial({ color: '#64748b', emissive: '#000000' }),
        )
        dot.position.set(x, y, stageCenterZ)
        this.root.add(dot)
        this.tankSensorMeshes.set(id, dot)
      }
      return
    }

    if (sceneId === 'A-06') {
      // 4 cascaded stepped conveyor lanes (M1 -> M2 -> M3 -> M4)
      const laneWidth = 0.27
      const startX = -0.46
      for (let i = 0; i < 4; i++) {
        const x = startX + i * 0.3
        const y = stageBaseY + 0.16 - i * 0.036
        const lane = new THREE.Mesh(
          new THREE.BoxGeometry(laneWidth, 0.024, 0.14),
          new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.78 }),
        )
        lane.position.set(x, y, stageCenterZ)
        const indicator = new THREE.Mesh(
          new THREE.SphereGeometry(0.013, 12, 10),
          new THREE.MeshStandardMaterial({ color: '#64748b', emissive: '#000000' }),
        )
        indicator.position.set(x, y + 0.035, stageCenterZ + 0.08)
        const wpGroup = new THREE.Group()
        wpGroup.position.set(x - laneWidth / 2, y + 0.028, stageCenterZ)
        this.root.add(lane, indicator, wpGroup)
        this.beltStatusMeshes.push(indicator)
        this.beltWorkpieceGroups.push(wpGroup)
      }
      return
    }
  }

  applySnapshot(snap: ViewportAutomationSnapshot | null): void {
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
          const mesh = this.vehicleMeshes.get(v.id)
          if (!mesh) continue
          if (v.axis === 'EW') {
            mesh.position.x = v.pos * 0.46
            mesh.position.z = -1.76 + (v.id.endsWith('1') ? 0.045 : -0.045)
          } else {
            mesh.position.x = v.id.endsWith('1') ? 0.045 : -0.045
            mesh.position.z = -1.76 + v.pos * 0.18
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
        this.poolLiquidMesh.position.y = 0.855 + 0.01 + 0.12 * hScale
      }
      if (tower && this.towerLiquidMesh) {
        const hScale = Math.max(0.02, tower.level01)
        this.towerLiquidMesh.scale.y = hScale
        this.towerLiquidMesh.position.y = 0.855 + 0.23 + 0.16 * hScale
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
          mat.color.set(conv.overflowCount > 0 ? '#dc2626' : conv.running ? '#15803d' : '#64748b')
          mat.emissive.set(conv.overflowCount > 0 ? '#991b1b' : conv.running ? '#14532d' : '#000000')
        }
        const wpGroup = this.beltWorkpieceGroups[i]
        if (wpGroup) {
          while (wpGroup.children.length > conv.itemPositions.length) {
            const extra = wpGroup.children.pop()!
            if (extra instanceof THREE.Mesh) {
              extra.geometry.dispose()
              if (extra.material instanceof THREE.Material) extra.material.dispose()
            }
          }
          while (wpGroup.children.length < conv.itemPositions.length) {
            const crate = new THREE.Mesh(
              new THREE.BoxGeometry(0.044, 0.036, 0.048),
              new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.55 }),
            )
            wpGroup.add(crate)
          }
          for (let j = 0; j < conv.itemPositions.length; j++) {
            const posNorm = (conv.itemPositions[j] ?? 0) / Math.max(0.1, conv.lengthM)
            const mesh = wpGroup.children[j]!
            mesh.position.set(posNorm * 0.25, 0, 0)
          }
        }
      }
    }
  }

  dispose(): void {
    this.clearActiveStage()
    this.matOff.dispose()
  }
}
