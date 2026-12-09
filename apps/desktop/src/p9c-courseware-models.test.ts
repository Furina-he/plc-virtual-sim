import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  CircuitSimulationEngine,
  buildStandardElectricalLabNetlist,
  buildVfdTestBench,
  type CircuitDeviceSpec,
} from '@plc-sim/circuit-solver'
import { evaluateElectricalTopologyEquivalence, type WireInstance } from '@plc-sim/core'
import { DEVICE_PEDIA_CATALOG, getDevicePediaById } from '@plc-sim/training-packs'
import { DeviceSymbolSvg } from './components/DeviceSymbolSvg'
import { evaluateWorkbenchGuidance } from './guidance/guidance-engine'
import { buildProjectFromStandardLab, resolvePediaIdForCatalogId } from './labs/lab-layouts'
import {
  ALL_SCHEMATIC_LAB_IDS,
  getElectricalSchematicDocument,
} from './schematics/electrical-schematics'

const REPO_ROOT = resolve(__dirname, '../../..')

function segmentIntersectsCircle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  r: number,
): boolean {
  const dx = x2 - x1
  const dy = y2 - y1
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 1e-9) {
    return Math.hypot(x1 - cx, y1 - cy) < r
  }
  const t = Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / lenSq))
  const px = x1 + t * dx
  const py = y1 + t * dy
  return Math.hypot(px - cx, py - cy) < r
}

describe('P9c courseware, 3D model fidelity, schematics & physical telemetry remediation', () => {
  it('C1: replaces 4 mismatched 3D assets with principle-accurate CAD/GLB and honest explosion metadata', () => {
    const sources = JSON.parse(
      readFileSync(resolve(REPO_ROOT, 'assets-pipeline/sources-manifest.json'), 'utf-8'),
    ) as Array<{ key: string; filename: string; vendor: string; license: string; model: string }>
    const byKey = new Map(sources.map((s) => [s.key, s]))

    expect(byKey.get('surface-grinder')?.model).toContain('Surface Grinding Machine')
    expect(byKey.get('surface-grinder')?.license).toBe('CC-BY-4.0')
    expect(byKey.get('sensor-pt100')?.filename).toBe('RTD1-50N-100-H.STEP')
    expect(byKey.get('sensor-capacitive')?.filename).toBe('CT1-00-2H.STEP')
    expect(byKey.get('sensor-level')?.filename).toBe('FLS-VL-400.STEP')

    const pt100 = getDevicePediaById('sensor-pt100')!
    const cap = getDevicePediaById('sensor-capacitive')!
    const level = getDevicePediaById('sensor-level')!
    expect(pt100.supportsExplosion).toBe(false)
    expect(pt100.explosionParts).toHaveLength(0)
    expect(cap.supportsExplosion).toBe(false)
    expect(cap.explosionParts).toHaveLength(0)
    expect(level.supportsExplosion).toBe(true)
    expect(level.explosionParts.map((p) => p.nodeName)).toEqual([
      'PART__L0_BOTTOM_STOP',
      'PART__L1_FLOAT_BOB',
      'PART__L2_STEM_LEADS',
    ])
    expect(DEVICE_PEDIA_CATALOG).toHaveLength(38)
  })

  it('C2: auto-computes exact coil cross-reference column indices across E-01..E-08 and routes E-08 outside M1', () => {
    const colOfX = (
      cols: readonly { readonly col: number; readonly x: number; readonly width: number }[],
      x: number,
    ): number => {
      for (const c of cols) {
        if (x >= c.x && x < c.x + c.width) return c.col
      }
      return cols.reduce((best, c) =>
        Math.abs(x - (c.x + c.width / 2)) < Math.abs(x - (best.x + best.width / 2)) ? c : best,
      ).col
    }

    for (const labId of ALL_SCHEMATIC_LAB_IDS) {
      const doc = getElectricalSchematicDocument(labId)
      for (const sym of doc.symbols) {
        if (sym.kind !== 'COIL') continue
        const mainCols = new Set<number>()
        const noCols = new Set<number>()
        const ncCols = new Set<number>()
        for (const other of doc.symbols) {
          if (other.componentId !== sym.componentId) continue
          const col = colOfX(doc.columns, other.x)
          if (other.kind === 'CONTACTOR_MAIN_3P') mainCols.add(col)
          if (other.kind === 'CONTACT_NO') noCols.add(col)
          if (other.kind === 'CONTACT_NC') ncCols.add(col)
        }
        const fmt = (s: Set<number>) => (s.size ? Array.from(s).sort((a, b) => a - b).join(',') : '—')
        expect(sym.crossRef, `${labId} coil ${sym.designator}`).toEqual({
          mainCols: fmt(mainCols),
          noCols: fmt(noCols),
          ncCols: fmt(ncCols),
        })
      }
    }

    // E-08 braking wires must NOT cross the M1 motor circle centered at (148, 444), radius 24
    const e08 = getElectricalSchematicDocument('E-08')
    const m1 = e08.symbols.find((s) => s.kind === 'MOTOR_3P')!
    for (const wireId of ['w_e08_km2_u1', 'w_e08_km2_v1']) {
      const wire = e08.wires.find((w) => w.refWireId === wireId)!
      expect(wire).toBeDefined()
      for (let i = 0; i < wire.points.length - 1; i++) {
        const [x1, y1] = wire.points[i]!
        const [x2, y2] = wire.points[i + 1]!
        expect(
          segmentIntersectsCircle(x1, y1, x2, y2, m1.x, m1.y, 24),
          `${wireId} segment ${i} (${x1},${y1})->(${x2},${y2}) intersects M1`,
        ).toBe(false)
      }
    }
  })

  it('C3: recognizes XT1 terminal-block internal bridge equivalence when devices are provided', () => {
    const e01 = buildStandardElectricalLabNetlist('E-01')
    const xtDev: CircuitDeviceSpec = { id: 'xt1', designator: 'XT1', kind: 'TERMINAL_BLOCK' }
    const devices: CircuitDeviceSpec[] = [...e01.devices, xtDev]

    // Replace direct wire fu1:T1 -> km1:L1 with two wires bridged via XT1 (1 <-> 2)
    const targetWire = e01.wires.find(
      (w) => w.fromComponentId === 'fu1' && w.fromTerminalId === 'T1' && w.toComponentId === 'km1',
    )!
    const userWires: WireInstance[] = [
      ...e01.wires.filter((w) => w.id !== targetWire.id),
      {
        id: 'w_xt_in',
        fromComponentId: targetWire.fromComponentId,
        fromTerminalId: targetWire.fromTerminalId,
        toComponentId: 'xt1',
        toTerminalId: '1',
        color: 'L1_YELLOW',
        crossSectionMm2: 2.5,
      },
      {
        id: 'w_xt_out',
        fromComponentId: 'xt1',
        fromTerminalId: '2',
        toComponentId: targetWire.toComponentId,
        toTerminalId: targetWire.toTerminalId,
        color: 'L1_YELLOW',
        crossSectionMm2: 2.5,
      },
    ]

    const eq = evaluateElectricalTopologyEquivalence(e01.wires, userWires, { devices })
    expect(eq.isEquivalent).toBe(true)
    expect(
      eq.areTerminalsConnected(
        `${targetWire.fromComponentId}:${targetWire.fromTerminalId}`,
        `${targetWire.toComponentId}:${targetWire.toTerminalId}`,
      ),
    ).toBe(true)
    expect(eq.wrongWireIdSet.size).toBe(0)
  })

  it('C4: renders KM 3-pole main contacts in DeviceSymbolSvg and removes false E-08 pedia redirects', () => {
    const kmEntry = getDevicePediaById('contactor-ac')!
    const svgHtml = renderToStaticMarkup(
      createElement(DeviceSymbolSvg, { entry: kmEntry, actionActive: false }),
    )
    expect(svgHtml).toContain('data-symbol-kind="contactor-ac-full"')
    expect(svgHtml).toContain('主触头')
    expect(svgHtml).toContain('>1<')
    expect(svgHtml).toContain('>3<')
    expect(svgHtml).toContain('>5<')
    expect(svgHtml).toContain('>2<')
    expect(svgHtml).toContain('>4<')
    expect(svgHtml).toContain('>6<')
    expect(svgHtml).toContain('A1')
    expect(svgHtml).toContain('13')
    expect(svgHtml).toContain('21')

    expect(resolvePediaIdForCatalogId('rectifier-vc')).toBeNull()
    expect(resolvePediaIdForCatalogId('resistor-r')).toBeNull()
    expect(resolvePediaIdForCatalogId('source-pwr')).toBeNull()
    expect(resolvePediaIdForCatalogId('indicator-lamp')).toBeNull()
    expect(resolvePediaIdForCatalogId('fuse-rt18-1p')).toBe('fuse-rt18')
    expect(resolvePediaIdForCatalogId('contactor-ac')).toBe('contactor-ac')
  })

  it('C5: generates dedicated VFD-BENCH guidance without hardcoded KM/FR contactor copy', () => {
    const { project } = buildProjectFromStandardLab('VFD-BENCH', { includeReferenceWires: false })
    const snap = evaluateWorkbenchGuidance({
      project,
      simSnap: null,
      constructionMode: 'efficient',
      electricalEntryMode: 'guided',
    })
    const powerStep = snap.steps.find((s) => s.id === 'el_power_wiring')!
    const ctrlStep = snap.steps.find((s) => s.id === 'el_control_wiring')!
    expect(powerStep.detail).toContain('UF1 (R/S/T)')
    expect(powerStep.detail).toContain('UF1 (U/V/W) → M1')
    expect(powerStep.detail).not.toContain('KM → FR')
    expect(ctrlStep.detail).toContain('FU2')
    expect(ctrlStep.detail).not.toContain('热继常闭')
  })

  it('C6: drives overhead 3-phase voltmeter from real solved node voltages and keeps open-fault HL1 off', () => {
    // 1. Overhead 3-phase supply voltages reflect full 3-phase, open-phase, and unwired cabinet truthfully
    const e01Tpl = buildStandardElectricalLabNetlist('E-01')
    const engFull = new CircuitSimulationEngine(e01Tpl)
    engFull.setBenchSupplyOn(true)
    engFull.setBreakerClosed('qf1', true)
    const snapFull = engFull.step(0.01)
    expect(snapFull.mainSupplyVoltages?.powered).toBe(true)
    expect(snapFull.mainSupplyVoltages?.uabV).toBeGreaterThan(360)
    expect(snapFull.mainSupplyVoltages?.ubcV).toBeGreaterThan(360)
    expect(snapFull.mainSupplyVoltages?.ucaV).toBeGreaterThan(360)

    // Unloaded E-01 (KM1 open) with L3 incoming wire removed -> Uab stays ~381V, while Ubc & Uca MUST read 0V
    const withoutL3 = {
      ...e01Tpl,
      wires: e01Tpl.wires.filter((w) => !(w.fromComponentId === 'src' && w.fromTerminalId === 'L3')),
    }
    const engDropL3 = new CircuitSimulationEngine(withoutL3)
    engDropL3.setBenchSupplyOn(true)
    engDropL3.setBreakerClosed('qf1', true)
    const snapDropL3 = engDropL3.step(0.01)
    expect(snapDropL3.mainSupplyVoltages?.uabV).toBeGreaterThan(360)
    expect(snapDropL3.mainSupplyVoltages?.ubcV).toBe(0)
    expect(snapDropL3.mainSupplyVoltages?.ucaV).toBe(0)

    // Unwired empty cabinet with QF1 closed MUST read 0V across all three line voltages
    const unwiredVfd = { ...buildVfdTestBench(), wires: [] }
    const engUnwired = new CircuitSimulationEngine(unwiredVfd)
    engUnwired.setBenchSupplyOn(true)
    engUnwired.setBreakerClosed('qf1', true)
    const snapUnwired = engUnwired.step(0.01)
    expect(snapUnwired.mainSupplyVoltages?.powered).toBe(false)
    expect(snapUnwired.mainSupplyVoltages?.uabV).toBe(0)
    expect(snapUnwired.mainSupplyVoltages?.ubcV).toBe(0)
    expect(snapUnwired.mainSupplyVoltages?.ucaV).toBe(0)

    // 2. Open-circuit fault on HL1 indicator lamp must NOT light up even with 220V across X1-X2
    const e06 = buildStandardElectricalLabNetlist('E-06')
    const engLamp = new CircuitSimulationEngine({
      ...e06,
      faults: [{ id: 'f_hl1_open', targetId: 'hl1', kind: 'OPEN_CIRCUIT' }],
    })
    engLamp.setBenchSupplyOn(true)
    engLamp.setBreakerClosed('qf1', true)
    engLamp.setSwitchPressed('sb2', true)
    for (let i = 0; i < 6; i++) engLamp.step(0.01)
    const lampSnap = engLamp.step(0.01)
    expect(lampSnap.contactors.get('km1')?.energized).toBe(true)
    expect(lampSnap.lamps.get('hl1')?.voltageV).toBeGreaterThan(180)
    expect(lampSnap.lamps.get('hl1')?.lit).toBe(false)
  })

  it('C7: keeps A-02 living spec aligned with 100Hz deterministic assembly sequence validation', () => {
    const spec = readFileSync(
      resolve(REPO_ROOT, 'docs/specs/feature-plc-hmi-and-scenes.md'),
      'utf-8',
    )
    const a02Line = spec.split(/\r?\n/).find((l) => l.includes('| **A-02** |')) ?? ''
    expect(a02Line).toContain('100Hz 确定性工序')
    expect(a02Line).not.toContain('Jolt 刚体')
  })
})
