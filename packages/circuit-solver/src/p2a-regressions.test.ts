import { describe, expect, it } from 'vitest'
import type { FaultDecorator, WireInstance } from '@plc-sim/core'
import {
  buildStandardElectricalLabNetlist,
  CircuitSimulationEngine,
  gradeTroubleshootingTicket,
  type CircuitDeviceSpec,
} from './index'

function wire(id: string, fromComponentId: string, fromTerminalId: string, toComponentId: string, toTerminalId: string): WireInstance {
  return {
    id,
    fromComponentId,
    fromTerminalId,
    toComponentId,
    toTerminalId,
    color: 'CTRL_RED',
    crossSectionMm2: 1,
    ferrule: 'PIN',
    screwTightened: true,
    waypoints: [],
  }
}

function settle(engine: CircuitSimulationEngine, steps = 10): void {
  for (let i = 0; i < steps; i++) engine.step()
}

function acVoltage(engine: CircuitSimulationEngine, red: string, black = 'src:N'): number {
  const reading = engine.measureMultimeter('VAC', red, black)
  expect(reading.errorCode).toBeUndefined()
  expect(reading.numericValue).not.toBeNull()
  return reading.numericValue!
}

describe('P2a electrical isolation regressions', () => {
  it('isolates the E-01 control circuit behind a blown FU2 without ghost voltage or neon indication', () => {
    const engine = new CircuitSimulationEngine({
      ...buildStandardElectricalLabNetlist('E-01'),
      faults: [{ id: 'blown-fu2', targetId: 'fu2', kind: 'OPEN_CIRCUIT' }],
    })
    settle(engine)
    expect(acVoltage(engine, 'fu2:1')).toBeCloseTo(220, 0)
    expect(acVoltage(engine, 'fu2:2')).toBeLessThanOrEqual(1)
    expect(acVoltage(engine, 'sb1:2')).toBeLessThanOrEqual(1)
    expect(acVoltage(engine, 'km1:13')).toBeLessThanOrEqual(1)
    expect(Math.abs(acVoltage(engine, 'fu2:1', 'fu2:2') - 220)).toBeLessThanOrEqual(1)
    expect(engine.testVoltageProbeNeonLit('fu2:2')).toBe(false)

    engine.setBreakerClosed('qf1', false)
    settle(engine)
    expect(engine.measureMultimeter('OHM', 'fu2:1', 'fu2:2').displayText).toBe('OL')
  })

  const openBranches: readonly { device: CircuitDeviceSpec; input: string; output: string; fault?: FaultDecorator }[] = [
    { device: { id: 'branch', designator: 'FU', kind: 'FUSE' }, input: '1', output: '2', fault: { id: 'open', targetId: 'branch', kind: 'OPEN_CIRCUIT' } },
    { device: { id: 'branch', designator: 'KM', kind: 'CONTACTOR' }, input: '13', output: '14' },
    { device: { id: 'branch', designator: 'KT', kind: 'TIMER_RELAY' }, input: '67', output: '68' },
    { device: { id: 'branch', designator: 'FR', kind: 'THERMAL_RELAY' }, input: '97', output: '98' },
    { device: { id: 'branch', designator: 'SB', kind: 'PUSH_BUTTON' }, input: '3', output: '4' },
    { device: { id: 'branch', designator: 'HL', kind: 'INDICATOR_LAMP' }, input: 'X1', output: 'X2', fault: { id: 'open', targetId: 'branch', kind: 'OPEN_CIRCUIT' } },
    { device: { id: 'branch', designator: 'R', kind: 'RESISTOR' }, input: '1', output: '2', fault: { id: 'open', targetId: 'branch', kind: 'OPEN_CIRCUIT' } },
    { device: { id: 'branch', designator: 'TC', kind: 'TRANSFORMER' }, input: 'P1', output: 'P2', fault: { id: 'open', targetId: 'branch', kind: 'OPEN_CIRCUIT' } },
    { device: { id: 'branch', designator: 'KA', kind: 'RELAY' }, input: 'A1', output: 'A2', fault: { id: 'burned', targetId: 'branch', kind: 'COIL_BURNED' } },
    { device: { id: 'branch', designator: 'KT', kind: 'TIMER_RELAY' }, input: 'A1', output: 'A2', fault: { id: 'burned', targetId: 'branch', kind: 'COIL_BURNED' } },
  ]

  it.each(openBranches)('stamps an open $device.kind branch at 0 S', ({ device, input, output, fault }) => {
    const engine = new CircuitSimulationEngine({
      devices: [{ id: 'src', designator: 'L', kind: 'THREE_PHASE_SOURCE' }, device],
      wires: [wire('feed', 'src', 'L1', device.id, input)],
      faults: fault ? [fault] : [],
    })
    settle(engine)
    expect(acVoltage(engine, `${device.id}:${output}`)).toBeLessThanOrEqual(1)
    expect(Math.abs(acVoltage(engine, `${device.id}:${input}`, `${device.id}:${output}`) - 220)).toBeLessThanOrEqual(1)
    expect(engine.testVoltageProbeNeonLit(`${device.id}:${output}`)).toBe(false)
  })

  it('opens FR 95-96 after TEST without phantom voltage on the stopped coil supply', () => {
    const engine = new CircuitSimulationEngine(buildStandardElectricalLabNetlist('E-06'))
    engine.setSwitchPressed('sb2', true)
    settle(engine, 5)
    engine.setSwitchPressed('sb2', false)
    settle(engine, 100)
    expect(engine.getLastSnapshot()?.contactors.get('km1')?.energized).toBe(true)
    engine.triggerThermalRelayTest('fr1')
    settle(engine)
    expect(acVoltage(engine, 'fr1:96')).toBeLessThanOrEqual(1)
    expect(Math.abs(acVoltage(engine, 'fr1:95', 'fr1:96') - 220)).toBeLessThanOrEqual(1)
    expect(engine.getLastSnapshot()?.lamps.get('hl2')?.lit).toBe(true)
  })

  it('conducts through a two-terminal XT inserted in a live control feed', () => {
    const engine = new CircuitSimulationEngine({
      devices: [
        { id: 'src', designator: 'L', kind: 'THREE_PHASE_SOURCE' },
        { id: 'xt', designator: 'XT', kind: 'TERMINAL_BLOCK' },
        { id: 'r', designator: 'R', kind: 'RESISTOR', resistanceOhm: 100 },
      ],
      wires: [wire('in', 'src', 'L1', 'xt', '1'), wire('out', 'xt', '2', 'r', '1'), wire('return', 'r', '2', 'src', 'N')],
    })
    settle(engine)
    expect(Math.abs(acVoltage(engine, 'r:1', 'r:2') - 220)).toBeLessThanOrEqual(1)
    expect(engine.measureClampCurrent('in')).toBeGreaterThan(2)
  })

  it('requires AC input to supply 24VDC and drops the output when the input is disconnected', () => {
    const devices: CircuitDeviceSpec[] = [
      { id: 'src', designator: 'L', kind: 'THREE_PHASE_SOURCE' },
      { id: 'psu', designator: 'PS', kind: 'DC_POWER_SUPPLY', ratedVoltageV: 24 },
      { id: 'load', designator: 'R', kind: 'RESISTOR', resistanceOhm: 120 },
    ]
    const outputWires = [wire('out+', 'psu', 'DC_POS', 'load', '1'), wire('out-', 'psu', 'DC_NEG', 'load', '2')]
    const engine = new CircuitSimulationEngine({ devices, wires: outputWires })
    settle(engine)
    expect(Math.abs(engine.measureMultimeter('VDC', 'psu:DC_POS', 'psu:DC_NEG').numericValue!)).toBeLessThanOrEqual(0.1)

    engine.setWires([...outputWires, wire('input-l', 'src', 'L1', 'psu', 'L'), wire('input-n', 'psu', 'N', 'src', 'N')])
    settle(engine)
    expect(Math.abs(engine.measureMultimeter('VDC', 'psu:DC_POS', 'psu:DC_NEG').numericValue! - 24)).toBeLessThanOrEqual(0.1)

    engine.setWires(outputWires)
    settle(engine)
    expect(Math.abs(engine.measureMultimeter('VDC', 'psu:DC_POS', 'psu:DC_NEG').numericValue!)).toBeLessThanOrEqual(0.1)
  })
})

describe('P2a troubleshooting grading regressions', () => {
  const faults: FaultDecorator[] = [{ id: 'f1', targetId: 'fu2', kind: 'OPEN_CIRCUIT' }]

  it('penalizes wrong and repeated diagnoses even if the caller reports zero wrong replacements', () => {
    const report = gradeTroubleshootingTicket(faults, {
      diagnoses: [
        { targetId: 'fu2', kind: 'OPEN_CIRCUIT' },
        { targetId: 'fu2', kind: 'OPEN_CIRCUIT' },
        { targetId: 'fu2', kind: 'COIL_BURNED' },
        { targetId: 'km1', kind: 'COIL_BURNED' },
      ],
      circuitVerifiedHealthy: true,
      misreplacedHealthyCount: 0,
      liveSafetyViolationCount: 0,
    })
    expect(report.hitCount).toBe(1)
    expect(report.misreplacedPenalty).toBe(30)
    expect(report.score).toBe(70)
  })

  it('never awards a passing score (0/100) on a zero-fault / locked exam circuit', () => {
    const submission = {
      diagnoses: [{ targetId: 'km1', kind: 'COIL_BURNED' as const }],
      circuitVerifiedHealthy: true,
      misreplacedHealthyCount: 0,
      liveSafetyViolationCount: 0,
    }
    const wrongOnEmpty = gradeTroubleshootingTicket([], submission)
    expect(wrongOnEmpty.score).toBe(0)
    expect(wrongOnEmpty.hitRate).toBe(0)
    expect(wrongOnEmpty.passed).toBe(false)

    const emptyOnEmpty = gradeTroubleshootingTicket([], { ...submission, diagnoses: [] })
    expect(emptyOnEmpty.score).toBe(0)
    expect(emptyOnEmpty.hitRate).toBe(0)
    expect(emptyOnEmpty.passed).toBe(false)
  })
})
