import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ASSET_BUDGETS } from './index'
import { clearGlbAssetCache, isGlbAssetCached } from './loader/glb-loader'
import {
  A18_CART_FIT,
  AutomationStageController,
  BENCHMARK_SCENE_GLB_URLS,
  type ViewportAutomationSnapshot,
} from './viewport/automation-stage'

const REPO_ROOT = resolve(__dirname, '../../..')

function makeA12Snapshot(
  jets: readonly [number, number, number, number],
  rgb: { r?: boolean; g?: boolean; b?: boolean; beat?: boolean } = {},
): ViewportAutomationSnapshot {
  return {
    sceneId: 'A-12',
    emitters: [
      {
        id: 'fountain_io',
        channels: {
          hl_rgb_r: Boolean(rgb.r),
          hl_rgb_g: Boolean(rgb.g),
          hl_rgb_b: Boolean(rgb.b),
          hl_beat_accent: Boolean(rgb.beat),
        },
      },
    ],
    tanks: [],
    conveyors: [],
    sensors: [],
    safetyAlarmCount: 0,
    metrics: { fountainJets: jets },
  }
}

describe('P10d scene-3d: rebuilt automation scene assets & runtime invariants', () => {
  it('registers all P10d scene GLBs in BENCHMARK_SCENE_GLB_URLS and provides them on disk', () => {
    const requiredKeys: (keyof typeof BENCHMARK_SCENE_GLB_URLS)[] = [
      'fountainBasin',
      'platingTank',
      'platingBasket',
      'platingHoist',
      'railTrack',
      'sortingBin',
      'metalWorkpiece',
      'transferCart',
      'opticalScanner',
      'buzzerPodium',
      'waterPump',
      'robotArm6Axis',
      'parallelGripper',
      'sortingChute',
      'processTube',
      'surfaceGrinder',
    ]
    for (const key of requiredKeys) {
      const url = BENCHMARK_SCENE_GLB_URLS[key]
      expect(url.startsWith('/assets/scenes/')).toBe(true)
      const diskPath = resolve(REPO_ROOT, url.slice(1))
      expect(existsSync(diskPath), `Missing GLB on disk: ${diskPath}`).toBe(true)
    }
  })

  it('hides all A-12 concentric fountain jet groups when valves are closed and reveals only active channels', () => {
    const ctrl = new AutomationStageController()
    // Build A-12 stage synchronously (procedural concentric manifolds + jet groups are created before async GLBs)
    ctrl.applySnapshot(makeA12Snapshot([0, 0, 0, 0]))
    const jetGroups = (ctrl as unknown as { fountainJetGroups: THREE.Group[] }).fountainJetGroups
    expect(jetGroups).toHaveLength(4)
    expect(jetGroups.every((g) => g.visible === false)).toBe(true)

    // Turn on center + mid rings only -> strictly channels 0 & 2 visible, 1 & 3 stay hidden
    ctrl.applySnapshot(makeA12Snapshot([0.85, 0, 0.65, 0], { r: true, b: true, beat: true }))
    expect(jetGroups.map((g) => g.visible)).toEqual([true, false, true, false])
    expect(jetGroups[0]!.children.some((child) => child instanceof THREE.InstancedMesh)).toBe(true)
    expect(jetGroups[2]!.children.some((child) => child instanceof THREE.InstancedMesh && child.count === 8)).toBe(true)

    // Closing all valves hides every ring cleanly again (zero floating discs)
    ctrl.applySnapshot(makeA12Snapshot([0, 0.01, 0, 0]))
    expect(jetGroups.every((g) => g.visible === false)).toBe(true)
    ctrl.dispose()
  })

  it('mounts A-17 hoist cable + 3 open bath surfaces cleanly without errors', () => {
    const ctrl = new AutomationStageController()
    ctrl.applySnapshot({
      sceneId: 'A-17',
      emitters: [{ id: 'io', channels: {} }],
      tanks: [],
      conveyors: [],
      sensors: [],
      safetyAlarmCount: 0,
      metrics: { armXNorm: 0.5, armZNorm: 1.0, platingTankIndex: 2 },
    })
    const cable = (ctrl as unknown as { platingHoistCable: THREE.Mesh | null }).platingHoistCable
    expect(cable).not.toBeNull()
    expect(cable!.scale.y).toBeGreaterThan(0.15)
    ctrl.dispose()
  })
})

describe('P10e production CAD assemblies', () => {
  let stage: AutomationStageController

  beforeEach(() => {
    const fetchBlob = globalThis.fetch
    vi.stubGlobal('self', globalThis)
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1 }))
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.startsWith('blob:nodedata:')) return fetchBlob(url)
      if (!/^\/assets\/(cabinet|scenes)\/[\w-]+\.glb$/.test(url)) throw new Error(`Unexpected asset ${url}`)
      return new Response(new Uint8Array(readFileSync(resolve(REPO_ROOT, url.slice(1)))))
    })
  })

  afterEach(() => {
    stage?.dispose()
    clearGlbAssetCache()
    vi.unstubAllGlobals()
  })

  async function renderStage(sceneId: string, overrides: Partial<ViewportAutomationSnapshot> = {}) {
    const snapshot: ViewportAutomationSnapshot = {
      sceneId, emitters: [], conveyors: [], tanks: [], sensors: [], safetyAlarmCount: 0, ...overrides,
    }
    await new Promise<void>((ready) => {
      stage = new AutomationStageController({ onStageAssetsReady: () => ready() })
      stage.root.position.set(0, 0, 0)
      stage.root.scale.setScalar(1)
      stage.applySnapshot(snapshot)
    })
    stage.root.updateMatrixWorld(true)
    return snapshot
  }

  function assembly(partId: string) {
    const part = stage.root.children.find((node) => node.userData.automationPartId === partId)
    if (!part) throw new Error(`Missing ${partId}`)
    return part
  }

  it('drives the six native traffic lenses independently, including the two amber-material meshes', async () => {
    const snapshot = await renderStage('A-03', { emitters: [{ id: 'signals', channels: { ew_green: true, ns_red: true } }] })
    const lenses = stage.root.getObjectsByProperty('isMesh', true)
      .filter((node): node is THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> =>
        node instanceof THREE.Mesh && node.material instanceof THREE.MeshStandardMaterial && /signal lens/i.test(node.material.name))
    expect(lenses).toHaveLength(6)
    expect(new Set(lenses.map((lens) => lens.material)).size).toBe(6)
    const litPorts = () => lenses.filter((lens) => lens.material.emissiveIntensity > 0)
      .map((lens) => lens.userData.automationPortId).sort()
    expect(litPorts()).toEqual(['ew_green', 'ns_red'])
    stage.applySnapshot({ ...snapshot, emitters: [{ id: 'signals', channels: { ew_yellow: true, ns_green: true } }] })
    expect(litPorts()).toEqual(['ew_yellow', 'ns_green'])
  })

  it('keeps all 72 crates in the four-belt overload case within the visible triangle budget', async () => {
    const conveyors = Array.from({ length: 4 }, (_, index) => ({
      id: `conveyor_m${index + 1}`, lengthM: 1, running: false, overflowCount: 12, piledCount: 3,
      itemPositions: [0, 0.2, 0.4, 0.6, 0.8, 1],
      spilledItems: Array.from({ length: 12 }, (_, id) => ({ id, xOffsetNorm: 0.9, yDropM: -0.1, zOffsetM: 0.05, tiltRad: 0.1 })),
    }))
    await renderStage('A-06', { conveyors })
    expect(isGlbAssetCached(BENCHMARK_SCENE_GLB_URLS.workpieceCrate)).toBe(true)
    for (const index of conveyors.keys()) {
      for (const [groupName, count] of [['ConveyorWorkpieces', 6], ['ConveyorSpilled', 12]] as const) {
        const group = stage.root.getObjectByName(`${groupName}_${index}`)
        expect(group?.visible).toBe(true)
        expect(group?.children).toHaveLength(count)
        for (const crate of group!.children) {
          let visibleBody = false
          crate.traverseVisible((part) => {
            if (part instanceof THREE.Mesh && part.material.visible !== false) visibleBody = true
          })
          expect(visibleBody).toBe(true)
        }
      }
    }
    let triangles = 0
    stage.root.traverseVisible((object) => {
      if (!(object instanceof THREE.Mesh) || object.material.visible === false) return
      const vertices = object.geometry.index?.count ?? object.geometry.getAttribute('position').count
      triangles += vertices / 3 * (object instanceof THREE.InstancedMesh ? object.count : 1)
    })
    expect(triangles).toBeLessThanOrEqual(ASSET_BUDGETS.sceneMaxTriangles - 5_000)
  })

  it('keeps both A-15 baseplates separate and clear of the tanks', async () => {
    await renderStage('A-15')
    const ordered = ['supply_tank', 'pump_1', 'pump_2', 'pressure_tower']
      .map((partId) => new THREE.Box3().setFromObject(assembly(partId), true))
    for (let index = 1; index < ordered.length; index++) {
      expect(ordered[index]!.min.x - ordered[index - 1]!.max.x).toBeGreaterThan(0.005)
    }
  })

  it('picks the actual A-17 trolley, basket and third tank inputs after horizontal travel', async () => {
    const snapshot = await renderStage('A-17')
    const raycaster = new THREE.Raycaster()
    for (const armXNorm of [0.25, 0.7]) {
      stage.applySnapshot({ ...snapshot, metrics: { armXNorm, armZNorm: 0 } })
      stage.root.updateMatrixWorld(true)
      for (const [partId, portId, heightOffset] of [
        ['plating_hoist_trolley', 'sq_up', 0.2],
        ['plating_basket', 'sq_down', 0],
        ['sq_tank_3', 'sq_tank_3', 0],
      ] as const) {
        const bounds = new THREE.Box3().setFromObject(assembly(partId), true)
        const origin = bounds.getCenter(new THREE.Vector3())
        origin.y += heightOffset * (bounds.max.y - bounds.min.y)
        origin.z = 1
        raycaster.set(origin, new THREE.Vector3(0, 0, -1))
        expect(stage.pickTarget(raycaster)).toMatchObject({ partId, portId, controlId: null })
      }
    }
  })

  it('seats round wheels on both rail heads and clears the loading portal throughout travel', async () => {
    const snapshot = await renderStage('A-18')
    const cart = assembly('transfer_cart')
    const track = assembly('rail-track')
    const rails = track.getObjectsByProperty('isMesh', true).filter((node) => node.name.includes('flat-bottom_rail'))
      .map((node) => new THREE.Box3().setFromObject(node, true))
    const wheels = cart.getObjectsByProperty('isMesh', true).filter((node) => node.name.includes('integral_flanged_steel_wheel'))
    expect(rails).toHaveLength(2)
    expect(wheels).toHaveLength(8)
    for (const wheel of wheels) {
      const bounds = new THREE.Box3().setFromObject(wheel, true)
      const size = bounds.getSize(new THREE.Vector3())
      const rail = rails.find((box) => box.min.z * bounds.min.z > 0)!
      const railCenter = rail.getCenter(new THREE.Vector3()).z
      expect(Math.abs(size.x - size.y)).toBeLessThan(0.00003)
      expect(railCenter).toBeGreaterThan(bounds.min.z + 0.001)
      expect(railCenter).toBeLessThan(bounds.max.z - 0.001)
      expect(Math.abs(bounds.min.y + A18_CART_FIT.treadAboveFlange * cart.scale.y - rail.max.y)).toBeLessThan(0.00005)
    }
    const trackBounds = new THREE.Box3().setFromObject(track, true)
    for (const station of [1, 2, 3, 4]) {
      stage.applySnapshot({ ...snapshot, metrics: { cartStation: station } })
      const body = new THREE.Box3().setFromObject(cart, true)
      expect(cart.position.x).toBeCloseTo((station - 2.5) * 0.24, 5)
      expect(body.min.x).toBeGreaterThan(trackBounds.min.x)
      expect(body.max.x).toBeLessThan(trackBounds.max.x)
      expect(body.max.y).toBeLessThan(A18_CART_FIT.supportHeight - A18_CART_FIT.supportWidth)
      expect(body.getSize(new THREE.Vector3()).z).toBeLessThan(A18_CART_FIT.supportDepth - A18_CART_FIT.supportWidth)
    }
  })
})
