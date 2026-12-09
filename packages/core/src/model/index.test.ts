import { describe, expect, it } from 'vitest'
import {
  CURRENT_PLCPROJ_SCHEMA_VERSION,
  FaultDecoratorKindSchema,
  migratePlcProject,
  SceneSignalPortSchema,
  type FaultDecorator,
  type WireInstance,
} from './index'
import { decryptFaultBundle, encryptFaultBundle } from './fault-crypto'
import {
  computeInterDeviceRiserXs,
  DEFAULT_CABINET_DIN35_RAILS,
  DEFAULT_CABINET_DUCT_LAYOUT,
  getWireAmpacityAmps,
  isWireOvercurrent,
  routeWireThroughDucts,
  tightenWiresAtTerminal,
  tryPlaceOnDin35Rail,
  validateAndPrepareWireAddition,
  validateComponentRemoval,
  validateMotorBridgeChange,
  validateWireRemoval,
  type DeviceObstacleBox,
} from './electrical-rules'

function makeWire(
  id: string,
  fromComponentId: string,
  fromTerminalId: string,
  toComponentId: string,
  toTerminalId: string,
  screwTightened = false,
): WireInstance {
  return {
    id,
    fromComponentId,
    fromTerminalId,
    toComponentId,
    toTerminalId,
    color: 'CTRL_RED',
    crossSectionMm2: 1.0,
    ferrule: 'PIN',
    screwTightened,
    waypoints: [],
  }
}

describe('.plcproj schema & migration chain', () => {
  it('parses a valid v1 project with wiringMode, synced fault kinds, and encrypted fault bundle', () => {
    expect(FaultDecoratorKindSchema.options).toEqual([
      'OPEN_CIRCUIT',
      'LOOSE_TERMINAL',
      'CONTACT_WELDED',
      'COIL_BURNED',
      'PARAM_MISCONFIG',
    ])

    const project = migratePlcProject({
      schemaVersion: CURRENT_PLCPROJ_SCHEMA_VERSION,
      projectId: 'proj-001',
      name: 'E-01 三相异步电动机自锁控制实训',
      sceneId: 'E-01',
      wiringMode: 'FULL_CABINET_WIRING',
      driver: 'BUILTIN_IEC',
      components: [
        {
          id: 'qf1',
          catalogId: 'mcb-3p',
          designator: 'QF1',
          position: [0, 1.58, -2.04],
        },
      ],
      wires: [
        {
          id: 'w1',
          fromComponentId: 'qf1',
          fromTerminalId: 'T1',
          toComponentId: 'km1',
          toTerminalId: 'L1',
          color: 'L1_YELLOW',
          crossSectionMm2: 1.5,
          ferrule: 'PIN',
          screwTightened: true,
          waypoints: [
            [0, 1.55, -2.02],
            [0.1, 1.55, -2.02],
          ],
        },
      ],
      ioMappings: [],
      faults: [
        {
          id: 'f-param',
          targetId: 'vfd1',
          kind: 'PARAM_MISCONFIG',
          overrideParamKey: 'P79',
          overrideParamValue: 1,
        },
      ],
      encryptedFaults: {
        kdf: 'PBKDF2-SHA256',
        iterations: 210_000,
        cipher: 'AES-256-GCM',
        saltBase64: 'c2FsdA==',
        ivBase64: 'aXYxMjM0NTY3ODkw',
        ciphertextBase64: 'Y2lwaGVydGV4dA==',
      },
    })

    expect(project.schemaVersion).toBe(CURRENT_PLCPROJ_SCHEMA_VERSION)
    expect(project.wiringMode).toBe('FULL_CABINET_WIRING')
    expect(project.faults[0]?.kind).toBe('PARAM_MISCONFIG')
    expect(project.encryptedFaults?.cipher).toBe('AES-256-GCM')
  })

  it('migrates legacy v1 .plcproj losslessly to v2 and preserves optional plcPrograms', () => {
    const migrated = migratePlcProject({
      schemaVersion: 1,
      projectId: 'proj-v1-legacy',
      name: 'A-04 水塔水位控制实训',
      sceneId: 'A-04',
      wiringMode: 'SOFT_IO_MAPPING',
      driver: 'BUILTIN_IEC',
      components: [],
      wires: [],
      ioMappings: [{ portId: 'btn_auto_start', plcAddress: 'I0.0' }],
    })
    expect(migrated.schemaVersion).toBe(2)
    expect(migrated.ioMappings).toEqual([{ portId: 'btn_auto_start', plcAddress: 'I0.0' }])
    expect(migrated.plcPrograms).toBeUndefined()

    const withPrograms = migratePlcProject({
      ...migrated,
      plcPrograms: {
        'A-04': {
          mode: 'autonomous',
          source: 'PROGRAM Main\nLADDER\n  (* 测试 *) |btn_auto_start| (lamp_running);\nEND_LADDER\nEND_PROGRAM',
          updatedAtIso: '2026-12-08T00:00:00.000Z',
        },
      },
    })
    expect(withPrograms.plcPrograms?.['A-04']?.mode).toBe('autonomous')
    expect(withPrograms.plcPrograms?.['A-04']?.source).toContain('LADDER')
  })

  it('rejects missing or unsupported future schemaVersion', () => {
    expect(() => migratePlcProject({})).toThrow('plcproj_missing_integer_schema_version')
    expect(() => migratePlcProject({ schemaVersion: 99 })).toThrow(
      'plcproj_unsupported_future_schema_version:99',
    )
  })

  it('enforces UPI channel bounds (0..255 for DI/DO, 0..63 for AI/AO)', () => {
    expect(
      SceneSignalPortSchema.safeParse({
        portId: 's_max',
        direction: 'DI',
        upiChannel: 255,
        label: 'Max DI',
      }).success,
    ).toBe(true)

    expect(
      SceneSignalPortSchema.safeParse({
        portId: 'ai_max',
        direction: 'AI',
        upiChannel: 63,
        label: 'Max AI',
      }).success,
    ).toBe(true)

    expect(
      SceneSignalPortSchema.safeParse({
        portId: 'ai_overflow',
        direction: 'AI',
        upiChannel: 64,
        label: 'Overflow AI',
      }).success,
    ).toBe(false)
  })
})

describe('PBKDF2-SHA256 + AES-256-GCM exam fault bundle encryption (F-305 / AC-5)', () => {
  it('encrypts fault decorators without leaking plaintext and decrypts accurately with teacher passphrase', async () => {
    const secretFaults: FaultDecorator[] = [
      {
        id: 'exam-f1',
        targetId: 'w_self_hold_km1_14',
        kind: 'OPEN_CIRCUIT',
        description: '自锁支路隐蔽断芯',
      },
      {
        id: 'exam-f2',
        targetId: 'vfd1',
        kind: 'PARAM_MISCONFIG',
        overrideParamKey: 'P79',
        overrideParamValue: 1,
      },
    ]

    const bundle = await encryptFaultBundle(secretFaults, 'Teacher#2026', 100_000)
    const serialized = JSON.stringify(bundle)
    expect(serialized).not.toContain('w_self_hold_km1_14')
    expect(serialized).not.toContain('OPEN_CIRCUIT')
    expect(serialized).not.toContain('自锁支路隐蔽断芯')

    const restored = await decryptFaultBundle(bundle, 'Teacher#2026')
    expect(restored).toEqual(secretFaults)

    await expect(decryptFaultBundle(bundle, 'WrongPass999')).rejects.toThrow(
      'fault_bundle_decryption_failed',
    )
  })
})

describe('electrical installation rules, DIN35 snap/collision, and wire duct A* router', () => {
  it('enforces max 2 wires per terminal, live wiring block, strict tool rules, and ampacity', () => {
    const w1 = makeWire('w1', 'km1', 'A1', 'sb2', '4')
    const w2 = makeWire('w2', 'km1', 'A1', 'km1', '14')
    const w3 = makeWire('w3', 'km1', 'A1', 'hl1', 'X1')

    // Live wiring must be blocked
    const liveRes = validateAndPrepareWireAddition({
      wire: w1,
      existingWires: [],
      circuitEnergized: true,
      constructionMode: 'strict',
    })
    expect(liveRes.ok).toBe(false)
    if (!liveRes.ok) expect(liveRes.code).toBe('live_wiring_forbidden')

    // Strict mode must discard a caller-supplied tightened flag on a newly installed wire.
    const strictAdd1 = validateAndPrepareWireAddition({
      wire: { ...w1, screwTightened: true },
      existingWires: [],
      circuitEnergized: false,
      constructionMode: 'strict',
    })
    expect(strictAdd1.ok).toBe(true)
    if (!strictAdd1.ok) return
    expect(strictAdd1.value.screwTightened).toBe(false)
    const fastAdd = validateAndPrepareWireAddition({
      wire: w1,
      existingWires: [],
      circuitEnergized: false,
      constructionMode: 'fast',
    })
    expect(fastAdd.ok).toBe(true)
    if (fastAdd.ok) expect(fastAdd.value.screwTightened).toBe(true)

    const strictAdd2 = validateAndPrepareWireAddition({
      wire: w2,
      existingWires: [strictAdd1.value],
      circuitEnergized: false,
      constructionMode: 'strict',
    })
    expect(strictAdd2.ok).toBe(true)
    if (!strictAdd2.ok) return

    // 3rd wire on km1:A1 must be blocked
    const thirdRes = validateAndPrepareWireAddition({
      wire: w3,
      existingWires: [strictAdd1.value, strictAdd2.value],
      circuitEnergized: false,
      constructionMode: 'strict',
    })
    expect(thirdRes.ok).toBe(false)
    if (!thirdRes.ok) expect(thirdRes.code).toBe('terminal_wire_limit_exceeded')

    // Screwdriver tightens terminal per-endpoint and blocks live tightening
    const wrongToolTighten = tightenWiresAtTerminal({
      componentId: 'km1',
      terminalId: 'A1',
      existingWires: [strictAdd1.value],
      activeTool: 'select',
      circuitEnergized: false,
    })
    expect(wrongToolTighten.ok).toBe(false)

    const liveTighten = tightenWiresAtTerminal({
      componentId: 'km1',
      terminalId: 'A1',
      existingWires: [strictAdd1.value],
      activeTool: 'screwdriver',
      circuitEnergized: true,
    })
    expect(liveTighten.ok).toBe(false)
    if (!liveTighten.ok) expect(liveTighten.code).toBe('live_wiring_forbidden')

    const tightenedFrom = tightenWiresAtTerminal({
      componentId: 'km1',
      terminalId: 'A1',
      existingWires: [strictAdd1.value],
      activeTool: 'screwdriver',
      circuitEnergized: false,
    })
    expect(tightenedFrom.ok).toBe(true)
    if (tightenedFrom.ok) {
      expect(tightenedFrom.value.tightenedCount).toBe(1)
      expect(tightenedFrom.value.wires[0]?.fromScrewTightened).toBe(true)
      expect(tightenedFrom.value.wires[0]?.toScrewTightened).toBe(false)
      expect(tightenedFrom.value.wires[0]?.screwTightened).toBe(false)

      const tightenedBoth = tightenWiresAtTerminal({
        componentId: 'sb2',
        terminalId: '4',
        existingWires: tightenedFrom.value.wires,
        activeTool: 'screwdriver',
        circuitEnergized: false,
      })
      expect(tightenedBoth.ok).toBe(true)
      if (tightenedBoth.ok) {
        expect(tightenedBoth.value.tightenedCount).toBe(1)
        expect(tightenedBoth.value.wires[0]?.screwTightened).toBe(true)
      }
    }

    // Component removal blocked while wires are attached
    const compRemBlocked = validateComponentRemoval({
      componentId: 'km1',
      existingComponents: [
        { id: 'km1', catalogId: 'contactor-ac', designator: 'KM1', position: [0, 1.58, -2.04], rotationY: 0, parameters: {} },
      ],
      existingWires: [strictAdd1.value],
      circuitEnergized: false,
    })
    expect(compRemBlocked.ok).toBe(false)
    if (!compRemBlocked.ok) expect(compRemBlocked.code).toBe('component_has_active_wires')

    // Wire removal requires cutter in strict mode and rejects live removal
    const cutLive = validateWireRemoval({
      wireId: 'w1',
      existingWires: [strictAdd1.value],
      circuitEnergized: true,
      constructionMode: 'strict',
      activeTool: 'cutter',
    })
    expect(cutLive.ok).toBe(false)
    if (!cutLive.ok) expect(cutLive.code).toBe('live_wiring_forbidden')

    // Ampacity check: 0.5 mm² carries max 4A
    expect(getWireAmpacityAmps(0.5)).toBe(4)
    expect(isWireOvercurrent(0.5, 6.2)).toBe(true)
    expect(isWireOvercurrent(1.5, 6.2)).toBe(false)
  })

  it('guards motor bridge edits and component removal independently of the renderer', () => {
    const liveBridge = validateMotorBridgeChange({ circuitEnergized: true })
    expect(liveBridge.ok).toBe(false)
    if (!liveBridge.ok) expect(liveBridge.code).toBe('live_wiring_forbidden')
    expect(validateMotorBridgeChange({ circuitEnergized: false }).ok).toBe(true)

    const component = { id: 'xt', catalogId: 'terminal-block-xt' }
    const liveRemoval = validateComponentRemoval({
      componentId: component.id,
      existingComponents: [component],
      existingWires: [],
      circuitEnergized: true,
    })
    expect(liveRemoval.ok).toBe(false)
    if (!liveRemoval.ok) expect(liveRemoval.code).toBe('live_wiring_forbidden')
    const safeRemoval = validateComponentRemoval({
      componentId: component.id,
      existingComponents: [component],
      existingWires: [],
      circuitEnergized: false,
    })
    expect(safeRemoval).toEqual({ ok: true, value: [] })
  })

  it('snaps components to DIN35 5mm grid, prevents overlap, and routes wires along PVC ducts', () => {
    const rail = DEFAULT_CABINET_DIN35_RAILS[0]!
    const first = tryPlaceOnDin35Rail({
      candidateX: -0.102,
      widthM: 0.054,
      rail,
      existingSpans: [],
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.value.centerX).toBeCloseTo(-0.1, 6)

    const overlap = tryPlaceOnDin35Rail({
      candidateX: -0.08,
      widthM: 0.045,
      rail,
      existingSpans: [{ componentId: 'qf1', railId: rail.id, centerX: first.value.centerX, widthM: 0.054 }],
    })
    expect(overlap.ok).toBe(false)
    if (!overlap.ok) expect(overlap.code).toBe('din_rail_collision')

    const path = routeWireThroughDucts([-0.3, 1.56, -2.02], [0.25, 1.22, -2.02])
    expect(path.length).toBeGreaterThanOrEqual(4)
    expect(path[0]).toEqual([-0.3, 1.56, -2.02])
    expect(path[path.length - 1]).toEqual([0.25, 1.22, -2.02])
  })

  it('routes VFD-BENCH FU1->UF1 3-phase wires through clear inter-device gaps with separated non-backtracking lanes', () => {
    const obstacles: DeviceObstacleBox[] = [
      { componentId: 'src', minX: -0.224, maxX: -0.136, minY: 1.531, maxY: 1.629, minZ: -2.04, maxZ: -1.99 },
      { componentId: 'qf1', minX: -0.107, maxX: -0.053, minY: 1.536, maxY: 1.624, minZ: -2.04, maxZ: -1.966 },
      { componentId: 'fu1', minX: -0.022, maxX: 0.032, minY: 1.537, maxY: 1.623, minZ: -2.04, maxZ: -1.974 },
      { componentId: 'fu2', minX: 0.061, maxX: 0.079, minY: 1.537, maxY: 1.623, minZ: -2.04, maxZ: -1.974 },
      { componentId: 'vfd1', minX: 0.122, maxX: 0.208, minY: 1.498, maxY: 1.662, minZ: -2.04, maxZ: -1.944 },
    ]
    const dynamicRiserXs = computeInterDeviceRiserXs(obstacles)
    expect(dynamicRiserXs.some((x) => x > 0.08 && x < 0.12)).toBe(true)

    const phases = [
      { fromX: -0.013, toX: 0.131, laneY: -0.006, laneX: 0.005 }, // L1_YELLOW
      { fromX: 0.005, toX: 0.165, laneY: 0, laneX: 0 }, // L2_GREEN
      { fromX: 0.023, toX: 0.199, laneY: 0.006, laneX: -0.005 }, // L3_RED
    ] as const

    const riserXs: number[] = []
    const lowerDuctYs: number[] = []
    for (const p of phases) {
      const pts = routeWireThroughDucts(
        [p.fromX, 1.5475, -1.992],
        [p.toX, 1.6444, -1.955],
        DEFAULT_CABINET_DUCT_LAYOUT,
        {
          obstacles,
          ignoreComponentIds: ['fu1', 'vfd1'],
          dynamicRiserXs,
          ductLaneOffsetM: p.laneY,
          riserLaneOffsetM: p.laneX,
        },
      )
      // Must travel monotonically left-to-right (never backtrack to center riser x=0 behind FU1)
      for (let i = 1; i < pts.length; i++) {
        expect(pts[i]![0]).toBeGreaterThanOrEqual(pts[i - 1]![0] - 1e-5)
      }
      const verticalSeg = pts.find(
        (pt, i) => i + 1 < pts.length && Math.abs(pt[0] - pts[i + 1]![0]) < 1e-5 && Math.abs(pts[i + 1]![1] - pt[1]) > 0.3,
      )
      expect(verticalSeg).toBeDefined()
      // Wide FU2<->UF1 gap [0.079, 0.122] should be selected over FU1's own body [-0.022, 0.032]
      expect(verticalSeg![0]).toBeGreaterThan(0.085)
      expect(verticalSeg![0]).toBeLessThan(0.116)
      riserXs.push(Number(verticalSeg![0].toFixed(4)))
      lowerDuctYs.push(Number(pts[1]![1].toFixed(4)))
    }
    expect(new Set(riserXs).size).toBe(3)
    expect(new Set(lowerDuctYs).size).toBe(3)

    // Top-to-top PWR:L1 -> QF1:L1 must stay inside the upper duct (y≈1.82) rather than diving behind QF1
    const pwrToQf = routeWireThroughDucts(
      [-0.214, 1.6182, -1.994],
      [-0.101, 1.6141, -1.973],
      DEFAULT_CABINET_DUCT_LAYOUT,
      {
        obstacles,
        ignoreComponentIds: ['src', 'qf1'],
        dynamicRiserXs,
        ductLaneOffsetM: -0.006,
        riserLaneOffsetM: 0.005,
      },
    )
    for (let i = 1; i < pwrToQf.length - 1; i++) {
      expect(pwrToQf[i]![1]).toBeGreaterThan(1.78)
    }

    // Bottom-to-top QF1:T1 -> FU1:L1 must exit down to y≈1.41, climb between QF1 & FU1, and enter FU1 from above (y≈1.82)
    const qfToFu = routeWireThroughDucts(
      [-0.101, 1.5459, -1.973],
      [-0.013, 1.6144, -1.992],
      DEFAULT_CABINET_DUCT_LAYOUT,
      {
        obstacles,
        ignoreComponentIds: ['qf1', 'fu1'],
        dynamicRiserXs,
        ductLaneOffsetM: -0.006,
        riserLaneOffsetM: 0.005,
      },
    )
    expect(qfToFu[1]![1]).toBeLessThan(1.44)
    expect(qfToFu[qfToFu.length - 2]![1]).toBeGreaterThan(1.78)
    const qfFuVertical = qfToFu.find(
      (pt, i) => i + 1 < qfToFu.length && Math.abs(pt[0] - qfToFu[i + 1]![0]) < 1e-5 && Math.abs(qfToFu[i + 1]![1] - pt[1]) > 0.3,
    )
    expect(qfFuVertical).toBeDefined()
    expect(qfFuVertical![0]).toBeGreaterThan(-0.053)
    expect(qfFuVertical![0]).toBeLessThan(-0.022)
  })
})
