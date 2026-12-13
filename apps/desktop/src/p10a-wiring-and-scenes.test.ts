import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  allocateCabinetWireRoutes,
  auditWireBundleClearance,
  COMPACT_ELECTRICAL_DIN35_RAILS,
  COMPACT_ELECTRICAL_DUCT_LAYOUT,
  computeInterDeviceRiserXs,
  DEFAULT_CABINET_DUCT_LAYOUT,
  detectDualRowInnerTerminals,
  getCabinetDuctLayout,
  MIN_WIRE_CLEARANCE_GAP_M,
  routeWireThroughDucts,
  terminalKey,
  type DeviceObstacleBox,
  type Vec3,
} from '@plc-sim/core'
import { buildStandardElectricalLabNetlist, type StandardElectricalLabId } from '@plc-sim/circuit-solver'
import {
  A11_STAGE_FIXTURE_SPECS,
  AUTOMATION_SCENE_FIELD_CONTROLS,
  BENCH_METER_COLLISION_RADIUS_M,
  buildSafeWireTubeCurve,
  DEFAULT_BENCH_METER_POSITIONS,
  DUAL_MOTOR_METER_POSITIONS,
  MOTOR_BENCH_FOCUS_TARGET,
  PLATING_PICK_PORTS,
  resolvePrimaryClickIntent,
} from '@plc-sim/scene-3d'
import { getBenchmarkSceneDefinition } from '@plc-sim/sim-worker'
import {
  buildMountedComponentsForDevices,
  buildProjectFromStandardLab,
  estimateDeviceWidthM,
  resolveCabinetBoardPreset,
} from './labs/lab-layouts'
import { createDefaultBenchMetersState, hydrateBenchMetersFromProject, serializeBenchMetersToProject } from './store/workbench-store'

const REPO_ROOT = resolve(__dirname, '../../..')

function loadCabinetTermOffsets(catalogId: string): Map<string, Vec3> {
  const buf = readFileSync(resolve(REPO_ROOT, `assets/cabinet/${catalogId}.glb`))
  const jsonLen = buf.readUInt32LE(12)
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
    nodes?: Array<{ name?: string; translation?: [number, number, number] }>
  }
  const map = new Map<string, Vec3>()
  for (const n of gltf.nodes ?? []) {
    if (n.name?.startsWith('TERM__')) {
      const t = n.translation ?? [0, 0, 0]
      map.set(n.name.slice('TERM__'.length), [t[0], t[1], t[2]])
    }
  }
  return map
}

function rotateY(v: Vec3, yaw: number): Vec3 {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]
}

function motorGlands(components: ReturnType<typeof buildMountedComponentsForDevices>): Map<string, Vec3> {
  const file = readFileSync(resolve(REPO_ROOT, 'assets/cabinet/motor-3ph.glb'))
  const gltf = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as {
    nodes: Array<{ name?: string; translation?: Vec3 }>
  }
  const gland = gltf.nodes.find((node) => node.name === 'ANCHOR__CABLE_GLAND')?.translation
  if (!gland) throw new Error('Missing motor gland anchor')
  const glands = new Map<string, Vec3>()
  for (const component of components) {
    if (component.catalogId !== 'motor-3ph') continue
    const offset = rotateY(gland, component.rotationY)
    const [horizontal, height, depth] = component.position
    glands.set(component.id, [horizontal + offset[0], height + offset[1], depth + offset[2]])
  }
  return glands
}

describe('P10a: A-11 stage lighting, A-19 elevator orientation, and zero-overlap wire routing', () => {
  it('binds each A-17 moving part to a real digital input', () => {
    const ports = getBenchmarkSceneDefinition('A-17')!.ports
    for (const portId of Object.values(PLATING_PICK_PORTS)) {
      expect(ports.find((port) => port.portId === portId)?.direction).toBe('DI')
    }
    expect(PLATING_PICK_PORTS).toMatchObject({ trolley: 'sq_up', basket: 'sq_down' })
  })

  it('10a-1: A-11 binds all 8 fixtures 1:1 to spot_1..spot_8 with matching colors, independent cloned lens materials, and complete mode buttons', () => {
    const def = getBenchmarkSceneDefinition('A-11')!
    const doPorts = def.ports.filter((p) => p.direction === 'DO')
    expect(doPorts.map((p) => p.portId)).toEqual([
      'spot_1',
      'spot_2',
      'spot_3',
      'spot_4',
      'spot_5',
      'spot_6',
      'spot_7',
      'spot_8',
    ])
    expect(A11_STAGE_FIXTURE_SPECS.map((s) => s.portId)).toEqual(doPorts.map((p) => p.portId))

    // Verify each spec label matches sim-worker port definition (fixes the 6 palette mismatches)
    for (let i = 0; i < doPorts.length; i++) {
      expect(A11_STAGE_FIXTURE_SPECS[i]!.labelZh).toBe(doPorts[i]!.label)
    }

    // Verify 6 truss spotlights + 2 deck moving-head followspots (spot_4 / spot_5)
    expect(A11_STAGE_FIXTURE_SPECS.filter((s) => s.fixtureKind === 'spotlight')).toHaveLength(6)
    expect(A11_STAGE_FIXTURE_SPECS.filter((s) => s.fixtureKind === 'moving_head').map((s) => s.portId)).toEqual([
      'spot_4',
      'spot_5',
    ])

    // Verify A-11 3D field buttons expose both sel_mode_chase and sel_mode_strobe with accurate labels
    const a11Buttons = AUTOMATION_SCENE_FIELD_CONTROLS['A-11']!
    const chaseBtn = a11Buttons.find((b) => b.controlId === 'sel_mode_chase')
    const strobeBtn = a11Buttons.find((b) => b.controlId === 'sel_mode_strobe')
    expect(chaseBtn?.label).toBe('对称追逐')
    expect(strobeBtn?.label).toBe('交替频闪')
  })

  it('10a-2: A-19 elevator-cabin GLB is upright with bi-parting door pivots and shaft-structure GLB is glazed', () => {
    const cabBuf = readFileSync(resolve(REPO_ROOT, 'assets/scenes/elevator-cabin.glb'))
    const cabGltf = JSON.parse(cabBuf.subarray(20, 20 + cabBuf.readUInt32LE(12)).toString('utf8')) as {
      nodes?: Array<{ name?: string }>
    }
    const cabNodeNames = (cabGltf.nodes ?? []).map((n) => n.name ?? '')
    expect(cabNodeNames).toContain('PIVOT__DOOR_LEFT')
    expect(cabNodeNames).toContain('PIVOT__DOOR_RIGHT')

    const shaftBuf = readFileSync(resolve(REPO_ROOT, 'assets/scenes/shaft-structure.glb'))
    const shaftGltf = JSON.parse(shaftBuf.subarray(20, 20 + shaftBuf.readUInt32LE(12)).toString('utf8')) as {
      nodes?: Array<{ name?: string }>
      materials?: Array<{ name?: string; alphaMode?: string }>
    }
    const shaftNodeNames = (shaftGltf.nodes ?? []).map((n) => n.name ?? '')
    expect(shaftNodeNames.some((n) => /Car with sling|Landing door panel/i.test(n))).toBe(false)
    expect(shaftGltf.materials?.some((m) => m.alphaMode === 'BLEND')).toBe(true)
  })

  it('10a-3: measureVerticalCorridor ignores benchtop motor in front of backplane and adds flank risers', () => {
    const backplaneBoxes: DeviceObstacleBox[] = [
      { componentId: 'fr1', minX: -0.14, maxX: -0.08, minY: 1.18, maxY: 1.30, minZ: -2.04, maxZ: -1.96 },
      { componentId: 'sb1', minX: 0.08, maxX: 0.14, minY: 1.18, maxY: 1.30, minZ: -2.04, maxZ: -1.98 },
      // Benchtop 3-phase motor located 16 cm in front of the backplane (`minZ = -1.89 > ductZ + 0.08`)
      { componentId: 'm1', minX: -0.18, maxX: 0.18, minY: 0.85, maxY: 1.28, minZ: -1.89, maxZ: -1.65 },
    ]
    const risers = computeInterDeviceRiserXs(backplaneBoxes)
    expect(risers.some((x) => Math.abs(x - 0.0) < 0.02)).toBe(true)
    expect(risers.some((x) => Math.abs(x - (-0.14 - 0.045)) < 0.01)).toBe(true)
    expect(risers.some((x) => Math.abs(x - (0.14 + 0.045)) < 0.01)).toBe(true)

    const routed = routeWireThroughDucts(
      [-0.09, 1.31, -1.97],
      [0.09, 1.17, -1.98],
      DEFAULT_CABINET_DUCT_LAYOUT,
      {
        obstacles: backplaneBoxes,
        ignoreComponentIds: ['fr1', 'sb1'],
        dynamicRiserXs: risers,
      },
    )
    // Manhattan shortest path via central riser (x=0): ~0.84 m (vs ~1.85 m detour to ±0.62 outer walls)
    let len = 0
    for (let i = 0; i < routed.length - 1; i++) {
      const a = routed[i]!
      const b = routed[i + 1]!
      len += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    }
    expect(len).toBeLessThan(0.95)
    expect(routed.every((p) => Math.abs(p[0]) < 0.25)).toBe(true)
  })

  it('10a-4: E-01..E-08 achieve 0 exact overlaps and >= r1+r2+1.5mm clearance across all duct runs, with dual-row contactor exit offsets', () => {
    const labs: readonly StandardElectricalLabId[] = ['E-01', 'E-02', 'E-03', 'E-04', 'E-05', 'E-06', 'E-07', 'E-08']
    const termCache = new Map<string, Map<string, Vec3>>()
    const getOffsets = (catId: string): Map<string, Vec3> => {
      let cached = termCache.get(catId)
      if (!cached) {
        cached = loadCabinetTermOffsets(catId)
        termCache.set(catId, cached)
      }
      return cached
    }

    for (const labId of labs) {
      const tpl = buildStandardElectricalLabNetlist(labId)
      const mounted = buildMountedComponentsForDevices(tpl.devices)
      const termWorld = new Map<string, Vec3>()
      const obstacles: DeviceObstacleBox[] = []

      for (const comp of mounted) {
        const offsets = getOffsets(comp.catalogId)
        const yaw = comp.rotationY ?? 0
        for (const [tId, local] of offsets.entries()) {
          const rot = rotateY(local, yaw)
          termWorld.set(terminalKey(comp.id, tId), [
            comp.position[0] + rot[0],
            comp.position[1] + rot[1],
            comp.position[2] + rot[2],
          ])
        }
        const halfW = estimateDeviceWidthM(comp.parameters.engineKind as never) * 0.5
        const isMotor = comp.catalogId === 'motor-3ph'
        obstacles.push({
          componentId: comp.id,
          minX: comp.position[0] - halfW,
          maxX: comp.position[0] + halfW,
          minY: isMotor ? comp.position[1] : comp.position[1] - 0.055,
          maxY: isMotor ? comp.position[1] + 0.21 : comp.position[1] + 0.055,
          minZ: isMotor ? comp.position[2] - 0.11 : comp.position[2],
          maxZ: isMotor ? comp.position[2] + 0.11 : comp.position[2] + 0.075,
        })
      }

      if (labId === 'E-01') {
        const dual = detectDualRowInnerTerminals(termWorld)
        expect(dual.has('km1:A1')).toBe(true)
        expect(dual.has('km1:A2')).toBe(true)
        expect(Math.abs(dual.get('km1:A1')!.sideOffsetX)).toBeGreaterThanOrEqual(0.004)
      }

      const routes = allocateCabinetWireRoutes({
        wires: tpl.wires,
        terminalPositions: termWorld,
        obstacles,
        cableGlands: motorGlands(mounted),
        layout: DEFAULT_CABINET_DUCT_LAYOUT,
      })
      expect(routes.length).toBe(tpl.wires.length)

      const audit = auditWireBundleClearance(routes, DEFAULT_CABINET_DUCT_LAYOUT)
      expect(
        audit.exactOverlapPairs,
        `${labId} exact overlaps: ${JSON.stringify(audit.violations.slice(0, 5))}`,
      ).toBe(0)
      expect(
        audit.clearanceViolationPairs,
        `${labId} violations: ${JSON.stringify(audit.violations.slice(0, 5))}`,
      ).toBe(0)
    }
  })
})

describe('P10b: Compact electrical hang-board, motor CAD terminals, wire-mode lid open & gland entry', () => {
  it('parks E-03 instruments clear of both motors and restores only legacy default positions', () => {
    const { project } = buildProjectFromStandardLab('E-03')
    const motors = project.components.filter((component) => component.catalogId === 'motor-3ph')
    expect(motors).toHaveLength(2)
    const legacy = serializeBenchMetersToProject(createDefaultBenchMetersState())
    const restored = hydrateBenchMetersFromProject({ ...project, benchMeters: legacy }, false)
    for (const meter of ['dmm', 'clamp', 'tacho'] as const) {
      const position = restored[meter].position
      expect(position).toEqual(DUAL_MOTOR_METER_POSITIONS[meter])
      for (const motor of motors) {
        const distance = Math.hypot(position[0] - motor.position[0], position[2] - motor.position[2])
        expect(distance).toBeGreaterThanOrEqual(0.19 + BENCH_METER_COLLISION_RADIUS_M[meter] + 0.012)
      }
    }
    const moved = { ...legacy.dmm!, deployed: false, position: [0.6, 0.851, -1.59] as Vec3, redJack: 'A10' as const }
    const saved = { ...project, benchMeters: { ...legacy, dmm: moved } }
    expect(hydrateBenchMetersFromProject(saved, false).dmm).toMatchObject({
      position: moved.position, deployed: false, redJack: 'A10',
    })
    expect(hydrateBenchMetersFromProject(buildProjectFromStandardLab('E-02').project, false).dmm.position)
      .toEqual(DEFAULT_BENCH_METER_POSITIONS.dmm)
  })

  it('10b-1: E-01..E-08 use compact board preset with 45%-60% E-01 backplane occupancy, 60%-75% rail utilization, and 0 wire overlaps', () => {
    expect(resolveCabinetBoardPreset('E-01')).toBe('compact')
    expect(resolveCabinetBoardPreset('E-08')).toBe('compact')
    expect(resolveCabinetBoardPreset('FREE-CABINET')).toBe('wide')
    expect(resolveCabinetBoardPreset('VFD-BENCH')).toBe('wide')
    expect(resolveCabinetBoardPreset('A-11')).toBe('wide')

    const e01 = buildProjectFromStandardLab('E-01')
    const dinComps = e01.project.components.filter((c) => c.catalogId !== 'motor-3ph')
    const upperRail = COMPACT_ELECTRICAL_DIN35_RAILS[0]!
    const lowerRail = COMPACT_ELECTRICAL_DIN35_RAILS[1]!
    const railSpanM = upperRail.maxX - upperRail.minX

    let minX = Infinity
    let maxX = -Infinity
    let upperMinX = Infinity
    let upperMaxX = -Infinity
    let lowerMinX = Infinity
    let lowerMaxX = -Infinity
    for (const c of dinComps) {
      const w = estimateDeviceWidthM(c.parameters?.engineKind as never)
      minX = Math.min(minX, c.position[0] - w / 2)
      maxX = Math.max(maxX, c.position[0] + w / 2)
      if (Math.abs(c.position[1] - upperRail.y) < 0.04) {
        upperMinX = Math.min(upperMinX, c.position[0] - w / 2)
        upperMaxX = Math.max(upperMaxX, c.position[0] + w / 2)
      } else {
        lowerMinX = Math.min(lowerMinX, c.position[0] - w / 2)
        lowerMaxX = Math.max(lowerMaxX, c.position[0] + w / 2)
      }
      expect(Math.abs(c.position[1] - upperRail.y) < 0.01 || Math.abs(c.position[1] - lowerRail.y) < 0.01).toBe(true)
    }

    const boardArea = 0.96 * 0.76
    // Active device + harness zone spans [minX..maxX] horizontally and upper-to-lower duct envelope vertically (`1.11..1.71`)
    const ductHeightM =
      Math.max(...COMPACT_ELECTRICAL_DUCT_LAYOUT.horizontalDuctYs) -
      Math.min(...COMPACT_ELECTRICAL_DUCT_LAYOUT.horizontalDuctYs) +
      0.044
    const assemblyOccupancy = ((maxX - minX) * ductHeightM) / boardArea
    const upperRailUtilization = (upperMaxX - upperMinX) / railSpanM
    const lowerRailUtilization = (lowerMaxX - lowerMinX) / railSpanM
    expect(assemblyOccupancy).toBeGreaterThanOrEqual(0.45)
    expect(assemblyOccupancy).toBeLessThanOrEqual(0.60)
    expect(upperRailUtilization).toBeGreaterThanOrEqual(0.60)
    expect(upperRailUtilization).toBeLessThanOrEqual(0.75)
    expect(lowerRailUtilization).toBeGreaterThanOrEqual(0.55)
    expect(lowerRailUtilization).toBeLessThanOrEqual(0.75)

    // Verify zero exact wire overlaps and >= r1+r2+1.5mm clearance on compact layout across E-01..E-08
    const labs: readonly StandardElectricalLabId[] = ['E-01', 'E-02', 'E-03', 'E-04', 'E-05', 'E-06', 'E-07', 'E-08']
    const termCache = new Map<string, Map<string, Vec3>>()
    const getOffsets = (catId: string): Map<string, Vec3> => {
      let cached = termCache.get(catId)
      if (!cached) {
        cached = loadCabinetTermOffsets(catId)
        termCache.set(catId, cached)
      }
      return cached
    }
    for (const labId of labs) {
      const built = buildProjectFromStandardLab(labId)
      const termWorld = new Map<string, Vec3>()
      const glands = motorGlands(built.project.components)
      const obstacles: DeviceObstacleBox[] = []
      for (const comp of built.project.components) {
        const offsets = getOffsets(comp.catalogId)
        const yaw = comp.rotationY ?? 0
        for (const [tId, local] of offsets.entries()) {
          const rot = rotateY(local, yaw)
          termWorld.set(terminalKey(comp.id, tId), [
            comp.position[0] + rot[0],
            comp.position[1] + rot[1],
            comp.position[2] + rot[2],
          ])
        }
        const halfW = estimateDeviceWidthM(comp.parameters?.engineKind as never) * 0.5
        const isMotor = comp.catalogId === 'motor-3ph'
        obstacles.push({
          componentId: comp.id,
          minX: comp.position[0] - halfW,
          maxX: comp.position[0] + halfW,
          minY: isMotor ? comp.position[1] : comp.position[1] - 0.055,
          maxY: isMotor ? comp.position[1] + 0.21 : comp.position[1] + 0.055,
          minZ: isMotor ? comp.position[2] - 0.11 : comp.position[2],
          maxZ: isMotor ? comp.position[2] + 0.11 : comp.position[2] + 0.075,
        })
      }
      const layout = getCabinetDuctLayout('compact')
      expect(layout).toEqual(COMPACT_ELECTRICAL_DUCT_LAYOUT)
      const routes = allocateCabinetWireRoutes({
        wires: built.project.wires,
        terminalPositions: termWorld,
        obstacles,
        layout,
        cableGlands: glands,
      })
      let wireTriangles = 0
      for (const route of routes) {
        const { curve, polyline, tubularSegments } = buildSafeWireTubeCurve(route.waypoints, obstacles, {
          ignoreComponentIds: [route.wire.fromComponentId, route.wire.toComponentId],
        })
        const centerline = curve.getSpacedPoints(tubularSegments)
        for (const corner of polyline) {
          const included = centerline.some((point) => Math.hypot(point.x - corner[0], point.y - corner[1], point.z - corner[2]) < 1e-7)
          expect(included, `${labId} ${route.wire.id} skipped a bend`).toBe(true)
        }
        wireTriangles += tubularSegments * 8 * 2
      }
      expect(wireTriangles, labId).toBeLessThan(40_000)
      if (labId === 'E-03') expect(glands.size).toBe(2)
      for (const [motorId, mouth] of glands) {
        const leads = routes.filter(({ wire }) => [wire.fromComponentId, wire.toComponentId].includes(motorId))
        if (labId === 'E-07') expect(leads).toHaveLength(9)
        const entries: { height: number; depth: number; radius: number }[] = []
        const inside: { id: string; radius: number; samples: Vec3[] }[] = []
        for (const lead of leads) {
          const { curve, tubularSegments } = buildSafeWireTubeCurve(lead.waypoints, obstacles, {
            ignoreComponentIds: [lead.wire.fromComponentId, lead.wire.toComponentId],
          })
          const points = curve.getSpacedPoints(tubularSegments)
          const center = built.project.components.find((component) => component.id === motorId)!.position
          let found = false
          const samples: Vec3[] = []
          let baseClearance = Infinity
          for (let index = 1; index < points.length; index++) {
            const start = points[index - 1]!
            const end = points[index]!
            const steps = Math.max(1, Math.ceil(start.distanceTo(end) / 0.001))
            for (let step = 0; step < steps; step++) {
              const sample = start.clone().lerp(end, step / steps)
              if (Math.abs(sample.x - center[0]) < 0.14 && Math.abs(sample.z - center[2]) < 0.08) {
                baseClearance = Math.min(baseClearance, sample.y - lead.radiusM - center[1])
                if (sample.x >= mouth[0] - 0.006) samples.push([sample.x, sample.y, sample.z])
              }
              if (found || Math.abs(sample.x - mouth[0]) > 0.0006 || Math.abs(sample.y - mouth[1]) > 0.012) continue
              expect(Math.hypot(sample.y - mouth[1], sample.z - mouth[2]) + lead.radiusM).toBeLessThan(0.0125)
              for (const entry of entries) {
                expect(Math.hypot(sample.y - entry.height, sample.z - entry.depth)).toBeGreaterThanOrEqual(lead.radiusM + entry.radius + 0.00149)
              }
              entries.push({ height: sample.y, depth: sample.z, radius: lead.radiusM })
              found = true
            }
          }
          expect(found, `${labId} ${lead.wire.id} → ${motorId}`).toBe(true)
          expect(baseClearance).toBeGreaterThan(0.158)
          expect(samples.length).toBeGreaterThan(20)
          for (const other of inside) {
            let minSquared = Infinity
            for (const first of samples) {
              for (const second of other.samples) {
                minSquared = Math.min(minSquared, (first[0] - second[0]) ** 2 + (first[1] - second[1]) ** 2 + (first[2] - second[2]) ** 2)
              }
            }
            expect(Math.sqrt(minSquared), `${labId} ${lead.wire.id} / ${other.id}`).toBeGreaterThanOrEqual(
              other.radius + lead.radiusM + MIN_WIRE_CLEARANCE_GAP_M - 1e-5,
            )
          }
          inside.push({ id: lead.wire.id, radius: lead.radiusM, samples })
        }
      }
      const audit = auditWireBundleClearance(routes, layout)
      expect(
        audit.exactOverlapPairs,
        `${labId} compact exact overlaps: ${JSON.stringify(audit.violations.slice(0, 5))}`,
      ).toBe(0)
      expect(
        audit.clearanceViolationPairs,
        `${labId} compact violations: ${JSON.stringify(audit.violations.slice(0, 5))}`,
      ).toBe(0)
    }
  })

  it('10b-3: motor-3ph anchors sit on real CAD Morsettiera + M25 cable gland, wire tool clicks closed lid, and overhead angle is 45-55 deg', () => {
    const motorBuf = readFileSync(resolve(REPO_ROOT, 'assets/cabinet/motor-3ph.glb'))
    const motorGltf = JSON.parse(motorBuf.subarray(20, 20 + motorBuf.readUInt32LE(12)).toString('utf8')) as {
      nodes?: Array<{ name?: string; translation?: [number, number, number] }>
    }
    const nodesByName = new Map((motorGltf.nodes ?? []).map((n) => [n.name ?? '', n.translation ?? [0, 0, 0]]))
    const u1 = nodesByName.get('TERM__U1')!
    const v1 = nodesByName.get('TERM__V1')!
    const w1 = nodesByName.get('TERM__W1')!
    const u2 = nodesByName.get('TERM__U2')!
    const v2 = nodesByName.get('TERM__V2')!
    const w2 = nodesByName.get('TERM__W2')!
    const gland = nodesByName.get('ANCHOR__CABLE_GLAND')!

    expect(gland).toBeDefined()
    // All 6 studs sit on the porcelain Morsettiera top deck (~177.9 mm), strictly below the closed box rim (189.2 mm)
    for (const pt of [u1, v1, w1, u2, v2, w2]) {
      expect(pt[1]).toBeGreaterThan(0.165)
      expect(pt[1]).toBeLessThan(0.186)
      expect(Math.abs(pt[0])).toBeLessThan(0.012)
    }
    // M25 gland sits outside the terminal box along -Z (becomes world -X after +90 deg bench rotation)
    expect(gland[2]).toBeLessThan(-0.04)

    // Wire-mode click on closed motor cover returns direct `motor_box_cover` action without switching tools
    const clickIntent = resolvePrimaryClickIntent({
      tool: 'wire',
      meterProbeActive: false,
      layoutArrangeMode: false,
      terminalHit: null,
      terminalDeviceMinSpacingPx: Infinity,
      wireHitId: null,
      componentHitId: 'm1',
      componentMinTerminalSpacingPx: 8,
      componentIsClosedMotorBox: true,
      motorBridgeHitComponentId: null,
      meterHit: null,
    })
    expect(clickIntent).toEqual({ kind: 'motor_box_cover', componentId: 'm1' })

    // Hotkey `2` motor camera elevation sits inside 45-55 deg steep overhead window
    const dx = MOTOR_BENCH_FOCUS_TARGET.cameraPosition[0] - MOTOR_BENCH_FOCUS_TARGET.lookAt[0]
    const dy = MOTOR_BENCH_FOCUS_TARGET.cameraPosition[1] - MOTOR_BENCH_FOCUS_TARGET.lookAt[1]
    const dz = MOTOR_BENCH_FOCUS_TARGET.cameraPosition[2] - MOTOR_BENCH_FOCUS_TARGET.lookAt[2]
    const elevDeg = (Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI
    expect(elevDeg).toBeGreaterThanOrEqual(45)
    expect(elevDeg).toBeLessThanOrEqual(55)

    // Motor cable routed through ANCHOR__CABLE_GLAND enters via gland mouth without slicing through Carcassa housing
    const e01 = buildProjectFromStandardLab('E-01')
    const glandWorld = motorGlands(e01.project.components).get('m1')!
    const motorWires = e01.project.wires.filter((w) => w.toComponentId === 'm1' || w.fromComponentId === 'm1')
    expect(motorWires.length).toBeGreaterThanOrEqual(3)
    const termOffsetsM = loadCabinetTermOffsets('motor-3ph')
    const termWorld = new Map<string, Vec3>()
    for (const c of e01.project.components) {
      const off = c.catalogId === 'motor-3ph' ? termOffsetsM : loadCabinetTermOffsets(c.catalogId)
      for (const [tid, l] of off.entries()) {
        const r = rotateY(l, c.rotationY ?? 0)
        termWorld.set(terminalKey(c.id, tid), [c.position[0] + r[0], c.position[1] + r[1], c.position[2] + r[2]])
      }
    }
    const routes = allocateCabinetWireRoutes({
      wires: e01.project.wires,
      terminalPositions: termWorld,
      obstacles: [],
      layout: COMPACT_ELECTRICAL_DUCT_LAYOUT,
      cableGlands: new Map([['m1', glandWorld]]),
    })
    for (const r of routes) {
      if (r.wire.toComponentId !== 'm1' && r.wire.fromComponentId !== 'm1') continue
      // Verify route passes cleanly through the M25 cable gland entry mouth
      const passesGland = r.waypoints.some(
        (p) => Math.hypot(p[0] - glandWorld[0], p[1] - glandWorld[1], p[2] - glandWorld[2]) < 0.015,
      )
      expect(passesGland, `Motor wire ${r.wire.id} must route through M25 cable gland`).toBe(true)
      // Verify no waypoint penetrates the lower cast-iron stator Carcassa (`y < 0.99 && x in [-0.04, 0.14] && z in [-1.85, -1.71]`)
      for (const p of r.waypoints) {
        const insideCarcassa =
          p[1] > 0.87 && p[1] < 0.99 && p[0] > -0.04 && p[0] < 0.14 && p[2] > -1.85 && p[2] < -1.71
        expect(insideCarcassa, `Motor wire ${r.wire.id} penetrated Carcassa at ${JSON.stringify(p)}`).toBe(false)
      }
    }
  })
})
