import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CURRENT_PLCPROJ_SCHEMA_VERSION,
  isWireEndpointTightened,
  PlcProjectSchema,
} from '@plc-sim/core'
import { CircuitSimulationEngine } from '@plc-sim/circuit-solver'
import { computeSchematicSvgDimensions } from './components/workbench/InteractiveSchematicView'
import {
  BENCH_METER_CATALOG,
  buildProjectFromStandardLab,
  MOUNTABLE_CABINET_CATALOG,
} from './labs/lab-layouts'
import {
  recordTopologyCheckpoint,
  resetTopologyHistory,
  useTopologyHistoryStore,
} from './store/topology-history'
import { validateDmmJacks } from './store/workbench-store'

describe('Phase R9 acceptance & regression suite', () => {
  it('R9a: frameless AppTitleBar exposes continuous >=48px .app-drag-region and never blanket-wraps flex-1 wrappers in .app-no-drag', () => {
    const titleBarSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/AppTitleBar.tsx'),
      'utf-8',
    )
    const globalsCss = fs.readFileSync(path.resolve(__dirname, 'styles/globals.css'), 'utf-8')

    expect(titleBarSrc).toContain('data-testid="titlebar-drag-spacer"')
    expect(titleBarSrc).toContain('min-w-12 flex-1')
    expect(titleBarSrc).not.toContain('app-no-drag flex min-w-0 flex-1')
    expect(globalsCss).toContain('.app-drag-region button')
    expect(globalsCss).toContain('-webkit-app-region: no-drag')
  })

  it('R9a: InteractiveSchematicView in contain mode with no overflow does not falsely claim pannable grab cursor', () => {
    const viewportW = 1024
    const viewportH = 680
    const metrics = computeSchematicSvgDimensions({
      containerWidth: viewportW,
      containerHeight: viewportH,
      viewBoxWidth: 960,
      viewBoxHeight: 560,
      fitMode: 'contain',
      zoom: 1,
    })
    expect(metrics.renderedWidth).toBeLessThanOrEqual(viewportW)
    expect(metrics.renderedHeight).toBeLessThanOrEqual(viewportH)
    const canPan = metrics.renderedWidth > viewportW + 2 || metrics.renderedHeight > viewportH + 2
    expect(canPan).toBe(false)
  })

  it('R9a: single-end screw tightness independently distinguishes fromScrewTightened vs toScrewTightened', () => {
    const halfTight = {
      id: 'w1',
      fromComponentId: 'qf1',
      fromTerminalId: '2',
      toComponentId: 'km1',
      toTerminalId: '1',
      color: 'L1_YELLOW' as const,
      crossSectionMm2: 2.5 as const,
      ferrule: 'PIN' as const,
      screwTightened: false,
      fromScrewTightened: true,
      toScrewTightened: false,
      waypoints: [],
    }
    expect(isWireEndpointTightened(halfTight, 'from')).toBe(true)
    expect(isWireEndpointTightened(halfTight, 'to')).toBe(false)
  })

  it('R9b: expanded MOUNTABLE_CABINET_CATALOG & BENCH_METER_CATALOG include motor, transformer, rectifier, 3p meter, and 3 bench meters', () => {
    const ids = new Set(MOUNTABLE_CABINET_CATALOG.map((c) => c.catalogId))
    expect(ids.has('motor-3ph')).toBe(true)
    expect(ids.has('transformer-tc')).toBe(true)
    expect(ids.has('rectifier-vc')).toBe(true)
    expect(ids.has('meter-power-3p')).toBe(true)
    expect(BENCH_METER_CATALOG.map((m) => m.meterId)).toEqual(['dmm', 'clamp', 'tacho'])
  })

  it('R9b/R9c: PlcProjectSchema roundtrips wire bendOffset & benchMeters while staying backwards-compatible with legacy projects', () => {
    const base = buildProjectFromStandardLab('E-01', { includeReferenceWires: true }).project
    // 1. Legacy project (no bendOffset, no benchMeters) parses cleanly
    const parsedLegacy = PlcProjectSchema.parse(base)
    expect(parsedLegacy.schemaVersion).toBe(CURRENT_PLCPROJ_SCHEMA_VERSION)
    expect(parsedLegacy.benchMeters).toBeUndefined()

    // 2. Upgraded project with bendOffset & benchMeters roundtrips losslessly
    const upgraded = {
      ...base,
      wires: base.wires.map((w, idx) =>
        idx === 0 ? { ...w, bendOffset: [0.035, -0.015, 0.005] as [number, number, number] } : w,
      ),
      benchMeters: {
        dmm: {
          deployed: true,
          position: [-0.52, 0.851, -1.64] as [number, number, number],
          rotationY: 0,
          redJack: 'V_OHM' as const,
          blackJack: 'COM' as const,
        },
        clamp: {
          deployed: true,
          position: [0.54, 0.851, -1.66] as [number, number, number],
          rotationY: 0,
        },
      },
    }
    const parsedNew = PlcProjectSchema.parse(upgraded)
    expect(parsedNew.wires[0]?.bendOffset).toEqual([0.035, -0.015, 0.005])
    expect(parsedNew.benchMeters?.dmm?.redJack).toBe('V_OHM')
    expect(parsedNew.benchMeters?.clamp?.deployed).toBe(true)

    // 3. zundo topology history preserves & restores moved component position and wire bendOffset
    resetTopologyHistory('r9-undo', base, 'demo')
    const moved = {
      ...upgraded,
      components: upgraded.components.map((c) =>
        c.id === 'km1' ? { ...c, position: [0.22, c.position[1], c.position[2]] as [number, number, number] } : c,
      ),
    }
    recordTopologyCheckpoint(moved, 'demo')
    expect(useTopologyHistoryStore.getState().wires[0]?.bendOffset).toEqual([0.035, -0.015, 0.005])
    useTopologyHistoryStore.temporal.getState().undo(1)
    expect(useTopologyHistoryStore.getState().wires[0]?.bendOffset).toBeUndefined()
    useTopologyHistoryStore.temporal.getState().redo(1)
    expect(useTopologyHistoryStore.getState().wires[0]?.bendOffset).toEqual([0.035, -0.015, 0.005])
  })

  it('R9b/R9c: POWER_METER_3P senses real 380V line voltages & 220V phase voltages inside MNA CircuitSimulationEngine', () => {
    const engine = new CircuitSimulationEngine({
      devices: [
        { id: 'src', designator: 'PWR', kind: 'THREE_PHASE_SOURCE' },
        { id: 'pv1', designator: 'PV1', kind: 'POWER_METER_3P' },
      ],
      wires: [
        { id: 'wa', fromComponentId: 'src', fromTerminalId: 'L1', toComponentId: 'pv1', toTerminalId: 'UA', color: 'L1_YELLOW', crossSectionMm2: 1.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'wb', fromComponentId: 'src', fromTerminalId: 'L2', toComponentId: 'pv1', toTerminalId: 'UB', color: 'L2_GREEN', crossSectionMm2: 1.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'wc', fromComponentId: 'src', fromTerminalId: 'L3', toComponentId: 'pv1', toTerminalId: 'UC', color: 'L3_RED', crossSectionMm2: 1.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'wn', fromComponentId: 'src', fromTerminalId: 'N', toComponentId: 'pv1', toTerminalId: 'UN', color: 'N_LIGHT_BLUE', crossSectionMm2: 1.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      ],
      faults: [],
    })
    const snap = engine.step(0.01)
    const pm = snap.powerMeters?.get('pv1')
    expect(pm).toBeDefined()
    expect(pm?.powered).toBe(true)
    expect(pm?.uabV).toBeGreaterThan(365)
    expect(pm?.uabV).toBeLessThan(395)
    expect(pm?.uaV).toBeGreaterThan(210)
    expect(pm?.uaV).toBeLessThan(230)

    // Live resistance test blows fuse with single-edge violation count until reset
    const r1 = engine.measureMultimeter('OHM', 'src:L1', 'src:N')
    expect(r1.fuseBlown).toBe(true)
    const countAfterFirst = engine.getLiveResistanceViolationCount()
    expect(countAfterFirst).toBe(1)
    const r2 = engine.measureMultimeter('OHM', 'src:L1', 'src:N')
    expect(r2.fuseBlown).toBe(true)
    expect(engine.getLiveResistanceViolationCount()).toBe(1)
  })

  it('R9c: strict-mode DMM jack validation blocks unplugged / 10A misplug, while fast mode auto-readies', () => {
    expect(validateDmmJacks('strict', 'VAC', 'V_OHM', 'COM').ok).toBe(true)
    expect(validateDmmJacks('strict', 'VAC', 'UNPLUGGED', 'COM')).toMatchObject({
      ok: false,
      code: 'jack_unplugged',
    })
    expect(validateDmmJacks('strict', 'VAC', 'V_OHM', 'UNPLUGGED')).toMatchObject({
      ok: false,
      code: 'jack_unplugged',
    })
    expect(validateDmmJacks('strict', 'OHM', 'A10', 'COM')).toMatchObject({
      ok: false,
      code: 'jack_misplugged_10a',
    })
    // OFF range or fast mode never blocks
    expect(validateDmmJacks('strict', 'OFF', 'UNPLUGGED', 'UNPLUGGED').ok).toBe(true)
    expect(validateDmmJacks('fast', 'VAC', 'A10', 'UNPLUGGED').ok).toBe(true)
  })
})
