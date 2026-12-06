import { describe, expect, it } from 'vitest'
import {
  terminalKey,
  UPI_STATUS_DISCONNECTED_FROZEN,
  UPI_STATUS_EXTERNAL_PLC_LOCKED_1X,
  UPI_STATUS_LIVE_FAULT_ACTIVE,
  type FaultDecorator,
} from '@plc-sim/core'
import { buildStandardElectricalLabNetlist } from '@plc-sim/circuit-solver'
import { SimKernel } from './index'

const faults: FaultDecorator[] = [{ id: 'f1', targetId: 'w_e01_self_hold_in', kind: 'OPEN_CIRCUIT' }]
const diagnoses = [{ targetId: 'w_e01_self_hold_in', kind: 'OPEN_CIRCUIT' as const }]

function step(kernel: SimKernel, count = 10): void {
  for (let i = 0; i < count; i++) kernel.stepOnce()
}

function flags(kernel: SimKernel): number {
  return kernel.upi.readSnapshot().telemetry.statusAndFaultFlags
}

function electricalHealthEvidence(kernel: SimKernel): string {
  const snapshot = kernel.getLastCircuitSnapshot()
  if (!snapshot) return 'Missing circuit snapshot'
  return JSON.stringify({
    tick: snapshot.tick,
    statusFlags: flags(kernel),
    shortCircuitDetected: snapshot.shortCircuitDetected,
    events: snapshot.events,
    overcurrentWires: [...snapshot.wires.values()].filter((wire) => wire.overcurrent),
    breakers: [...snapshot.breakers.values()],
    thermalRelays: [...snapshot.thermalRelays.values()],
    motors: [...snapshot.motors.values()],
  })
}

describe('P2a kernel safety boundaries', () => {
  it('blocks live bridge changes and device removal, then requires attached wires to be cut before removal', () => {
    const kernel = new SimKernel()
    const engine = kernel.loadStandardElectricalLab('E-07')
    const wireIds = engine.getWires().map((wire) => wire.id)
    const deviceIds = engine.getDevices().map((device) => device.id)
    step(kernel, 1)
    expect(engine.getLastSnapshot()?.motors.get('m1')?.bridge).toBe('NONE')

    const bridge = kernel.setMotorBridge('m1', 'Y')
    expect(bridge.ok).toBe(false)
    if (!bridge.ok) expect(bridge.code).toBe('live_wiring_forbidden')
    const removal = kernel.removeComponent('m1')
    expect(removal.ok).toBe(false)
    if (!removal.ok) expect(removal.code).toBe('live_wiring_forbidden')
    expect(engine.getWires().map((wire) => wire.id)).toEqual(wireIds)
    expect(engine.getDevices().map((device) => device.id)).toEqual(deviceIds)
    step(kernel, 1)
    expect(engine.getLastSnapshot()?.motors.get('m1')?.bridge).toBe('NONE')
    expect(kernel.submitTroubleshootingTicket([]).safetyViolationPenalty).toBe(40)

    engine.setBreakerClosed('qf1', false)
    const wiredRemoval = kernel.removeComponent('m1')
    expect(wiredRemoval.ok).toBe(false)
    if (!wiredRemoval.ok) expect(wiredRemoval.code).toBe('component_has_active_wires')
    expect(kernel.setMotorBridge('m1', 'Y').ok).toBe(true)
    step(kernel, 1)
    expect(engine.getLastSnapshot()?.motors.get('m1')?.bridge).toBe('Y')

    for (const wire of [...engine.getWires()]) {
      if (wire.fromComponentId === 'm1' || wire.toComponentId === 'm1') {
        expect(kernel.removeWire(wire.id, 'cutter').ok).toBe(true)
      }
    }
    expect(kernel.removeComponent('m1').ok).toBe(true)
    step(kernel, 1)
    expect(engine.getDevices().some((device) => device.id === 'm1')).toBe(false)
    expect(engine.getLastSnapshot()?.motors.has('m1')).toBe(false)
    expect([...engine.getLastSnapshot()!.acNodeVoltages.keys()].some((key) => key.startsWith('m1:'))).toBe(false)
    const missing = kernel.removeComponent('missing')
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.code).toBe('component_not_found')
  })

  it('audits rejected live wire additions as well as cuts without modifying the netlist', () => {
    const kernel = new SimKernel()
    const engine = kernel.loadStandardElectricalLab('E-01')
    const original = [...engine.getWires()]
    expect(kernel.addWire({ ...original[0]!, id: 'attempt' }).ok).toBe(false)
    expect(kernel.removeWire(original[0]!.id, 'cutter').ok).toBe(false)
    expect(engine.getWires()).toEqual(original)
    expect(kernel.submitTroubleshootingTicket([]).safetyViolationPenalty).toBe(40)
  })

  it('keeps LIVE_FAULT tied to runtime anomalies, including a latched FR trip across sync and freeze writes', () => {
    const kernel = new SimKernel()
    const engine = kernel.loadStandardElectricalLab('E-01', { faults })
    kernel.configureDriver('SIEMENS_S7_TCP', 'PlcRunSynced') // State-only mock, no PLC connection.
    step(kernel)
    expect(engine.getFaults()).toHaveLength(1)
    expect(flags(kernel) & UPI_STATUS_LIVE_FAULT_ACTIVE).toBe(0)

    engine.triggerThermalRelayTest('fr1')
    step(kernel, 2)
    expect(flags(kernel) & UPI_STATUS_LIVE_FAULT_ACTIVE).not.toBe(0)
    kernel.recordExternalSyncSuccess(true, 150)
    expect(flags(kernel) & UPI_STATUS_LIVE_FAULT_ACTIVE).not.toBe(0)
    expect(flags(kernel) & UPI_STATUS_EXTERNAL_PLC_LOCKED_1X).not.toBe(0)
    for (let i = 0; i < 3; i++) kernel.recordMissedExternalCycle()
    expect(flags(kernel) & UPI_STATUS_DISCONNECTED_FROZEN).not.toBe(0)
    expect(flags(kernel) & UPI_STATUS_LIVE_FAULT_ACTIVE).not.toBe(0)

    engine.resetThermalRelay('fr1')
    step(kernel, 2)
    expect(flags(kernel) & UPI_STATUS_LIVE_FAULT_ACTIVE).toBe(0)
    expect(flags(kernel) & UPI_STATUS_DISCONNECTED_FROZEN).not.toBe(0)
  })

  it('reports an injected high-resistance voltage drop only while it is electrically active', () => {
    const kernel = new SimKernel()
    const wireId = 'w_e01_c4'
    const engine = kernel.loadStandardElectricalLab('E-01', {
      faults: [{ id: 'f-loose', targetId: wireId, kind: 'LOOSE_TERMINAL', overrideResistanceOhm: 1500 }],
    })
    const wire = engine.getWires().find((candidate) => candidate.id === wireId)!
    step(kernel)
    expect(flags(kernel) & UPI_STATUS_LIVE_FAULT_ACTIVE).toBe(0)

    engine.setSwitchPressed('sb2', true)
    step(kernel)
    const snapshot = kernel.getLastCircuitSnapshot()!
    const drop = kernel.measureMultimeter(
      'VAC',
      terminalKey(wire.fromComponentId, wire.fromTerminalId),
      terminalKey(wire.toComponentId, wire.toTerminalId),
    )
    expect(drop.numericValue).toBeGreaterThan(15)
    expect(snapshot.wires.get(wireId)?.currentRmsA).toBeGreaterThan(0.05)
    expect(snapshot.wires.get(wireId)?.looseUnfastened).toBe(false)
    expect(snapshot.contactors.get('km1')?.energized).toBe(false)
    expect(snapshot.events.some((event) =>
      event.code === 'loose_terminal_voltage_drop' && event.targetId === wireId,
    )).toBe(true)
    expect(flags(kernel) & UPI_STATUS_LIVE_FAULT_ACTIVE).not.toBe(0)

    engine.setSwitchPressed('sb2', false)
    step(kernel)
    expect(engine.getFaults()).toHaveLength(1)
    expect(flags(kernel) & UPI_STATUS_LIVE_FAULT_ACTIVE).toBe(0)
  })
})

describe('P2a kernel-owned troubleshooting evidence', () => {
  it('rejects an idle strict-mode repair until the reinstalled wire is tightened and remeasured', () => {
    const kernel = new SimKernel()
    const wireId = 'w_e01_c4'
    const answer = [{ targetId: wireId, kind: 'OPEN_CIRCUIT' as const }]
    const engine = kernel.loadStandardElectricalLab('E-01', {
      constructionMode: 'strict',
      faults: [{ id: 'f-control', targetId: wireId, kind: 'OPEN_CIRCUIT' }],
    })
    const wire = engine.getWires().find((candidate) => candidate.id === wireId)!
    engine.setBreakerClosed('qf1', false)
    expect(kernel.removeWire(wireId, 'cutter').ok).toBe(true)
    const reinstalled = kernel.addWire({ ...wire, screwTightened: true })
    expect(reinstalled.ok).toBe(true)
    if (reinstalled.ok) expect(reinstalled.value.screwTightened).toBe(false)
    kernel.setFaults([])
    engine.setBreakerClosed('qf1', true)
    step(kernel)

    // The upstream test point is live, but the idle loose wire carries no current and emits no alert.
    expect(kernel.getLastCircuitSnapshot()?.wires.get(wireId)?.looseUnfastened).toBe(true)
    expect(kernel.getLastCircuitSnapshot()?.events.some((event) => event.code === 'loose_terminal_unfastened')).toBe(false)
    expect(kernel.measureMultimeter('VAC', 'km1:13', 'src:N').numericValue).toBeGreaterThan(219)
    expect(kernel.submitTroubleshootingTicket(answer).score).toBe(80)
    expect(kernel.submitTroubleshootingTicket(answer).passed).toBe(false)
    engine.setSwitchPressed('sb2', true)
    step(kernel)
    expect(kernel.getLastCircuitSnapshot()?.contactors.get('km1')?.energized).toBe(false)

    // Live screw tightening in strict mode MUST be rejected and audited as a safety violation!
    const liveTighten = kernel.tightenTerminal('km1', 'A1', 'screwdriver')
    expect(liveTighten.ok).toBe(false)
    if (!liveTighten.ok) expect(liveTighten.code).toBe('live_wiring_forbidden')
    expect(kernel.submitTroubleshootingTicket(answer).safetyViolationPenalty).toBe(20)

    engine.setSwitchPressed('sb2', false)
    engine.setBreakerClosed('qf1', false)
    // Tightening ONLY one end (km1:A1) must NOT clear the loose screw on the other end (sb2:4)!
    expect(kernel.tightenTerminal('km1', 'A1', 'screwdriver').ok).toBe(true)
    const afterOneEnd = engine.getWires().find((w) => w.id === wireId)!
    expect(afterOneEnd.toScrewTightened).toBe(true)
    expect(afterOneEnd.fromScrewTightened).toBe(false)
    expect(afterOneEnd.screwTightened).toBe(false)
    // Tightening the remaining end (sb2:4) completes the wire tightening.
    expect(kernel.tightenTerminal('sb2', '4', 'screwdriver').ok).toBe(true)
    const afterBothEnds = engine.getWires().find((w) => w.id === wireId)!
    expect(afterBothEnds.screwTightened).toBe(true)
    engine.setBreakerClosed('qf1', true)
    engine.setSwitchPressed('sb2', true)
    step(kernel)
    engine.setSwitchPressed('sb2', false)
    // Wait for normal running current, not merely contactor pull-in during motor startup.
    step(kernel, 120)
    const running = kernel.getLastCircuitSnapshot()!
    expect(running.contactors.get('km1')?.energized).toBe(true)
    expect(running.motors.get('m1')?.rpm).toBeGreaterThan(1400)
    expect(running.events.filter((event) => event.severity !== 'info'), electricalHealthEvidence(kernel)).toEqual([])
    expect(flags(kernel) & UPI_STATUS_LIVE_FAULT_ACTIVE).toBe(0)
    expect(kernel.submitTroubleshootingTicket(answer).passed).toBe(false)
    const coilVoltage = kernel.measureMultimeter('VAC', 'km1:A1', 'km1:A2').numericValue!
    expect(Math.abs(coilVoltage - 220)).toBeLessThanOrEqual(1)
    const repaired = kernel.submitTroubleshootingTicket(answer)
    // Score reflects 100 base minus 20 safety penalty from the intentional live-tighten attempt above
    expect(repaired.score, electricalHealthEvidence(kernel)).toBe(80)
    expect(repaired.safetyViolationPenalty).toBe(20)
    expect(repaired.passed).toBe(true)
  })

  it('checks every strict wire even when duplicate IDs collapse the telemetry map', () => {
    const kernel = new SimKernel()
    const answer = [{ targetId: 'w_e01_c4', kind: 'OPEN_CIRCUIT' as const }]
    const engine = kernel.loadStandardElectricalLab('E-01', {
      constructionMode: 'strict',
      faults: [{ id: 'f-control', targetId: 'w_e01_c4', kind: 'OPEN_CIRCUIT' }],
    })
    const c4 = engine.getWires().find((wire) => wire.id === 'w_e01_c4')!
    const c3 = engine.getWires().find((wire) => wire.id === 'w_e01_c3')!
    engine.setBreakerClosed('qf1', false)
    expect(kernel.removeWire(c4.id, 'cutter').ok).toBe(true)
    expect(kernel.removeWire(c3.id, 'cutter').ok).toBe(true)
    expect(kernel.addWire({ ...c4, id: 'repair-dup' }).ok).toBe(true)
    expect(kernel.addWire({ ...c3, id: 'repair-dup' }).ok).toBe(true)
    // Tighten BOTH ends of c3 (sb1:2 and sb2:3) so c3 is fully tightened while c4 remains loose
    expect(kernel.tightenTerminal(c3.fromComponentId, c3.fromTerminalId, 'screwdriver').ok).toBe(true)
    const tightened = kernel.tightenTerminal(c3.toComponentId, c3.toTerminalId, 'screwdriver')
    expect(tightened.ok).toBe(true)
    if (tightened.ok) expect(tightened.value.tightenedCount).toBe(1)
    const duplicateWires = engine.getWires().filter((wire) => wire.id === 'repair-dup')
    expect(duplicateWires).toHaveLength(2)
    expect(duplicateWires.map((wire) => wire.screwTightened)).toEqual([false, true])
    kernel.setFaults([])
    engine.setBreakerClosed('qf1', true)
    step(kernel)

    // The later tightened wire overwrites the loose wire's ID-keyed telemetry, not the real netlist.
    expect(kernel.getLastCircuitSnapshot()?.wires.get('repair-dup')?.looseUnfastened).toBe(false)
    expect(kernel.measureMultimeter('VAC', 'km1:13', 'src:N').numericValue).toBeGreaterThan(219)
    expect(kernel.submitTroubleshootingTicket(answer).score).toBe(80)
    expect(kernel.submitTroubleshootingTicket(answer).passed).toBe(false)
    engine.setSwitchPressed('sb2', true)
    step(kernel)
    expect(kernel.getLastCircuitSnapshot()?.contactors.get('km1')?.energized).toBe(false)

    engine.setSwitchPressed('sb2', false)
    engine.setBreakerClosed('qf1', false)
    // Tighten both ends of c4 (sb2:4 and km1:A1)
    expect(kernel.tightenTerminal(c4.fromComponentId, c4.fromTerminalId, 'screwdriver').ok).toBe(true)
    expect(kernel.tightenTerminal(c4.toComponentId, c4.toTerminalId, 'screwdriver').ok).toBe(true)
    engine.setBreakerClosed('qf1', true)
    engine.setSwitchPressed('sb2', true)
    step(kernel)
    engine.setSwitchPressed('sb2', false)
    // Wait for normal running current, not merely contactor pull-in during motor startup.
    step(kernel, 120)
    const running = kernel.getLastCircuitSnapshot()!
    expect(running.contactors.get('km1')?.energized).toBe(true)
    expect(running.motors.get('m1')?.rpm).toBeGreaterThan(1400)
    expect(running.events.filter((event) => event.severity !== 'info'), electricalHealthEvidence(kernel)).toEqual([])
    expect(flags(kernel) & UPI_STATUS_LIVE_FAULT_ACTIVE).toBe(0)
    const coilVoltage = kernel.measureMultimeter('VAC', 'km1:A1', 'km1:A2').numericValue!
    expect(Math.abs(coilVoltage - 220)).toBeLessThanOrEqual(1)
    expect(kernel.submitTroubleshootingTicket(answer).score, electricalHealthEvidence(kernel)).toBe(100)
    expect(kernel.submitTroubleshootingTicket(answer).passed).toBe(true)
  })

  it('preserves exam answers and requires post-repair, powered remeasurement of the correct netlist', () => {
    const kernel = new SimKernel()
    const engine = kernel.loadStandardElectricalLab('E-01', { faults })
    step(kernel)
    kernel.measureMultimeter('VAC', 'sb1:2', 'src:N')
    expect(kernel.submitTroubleshootingTicket(diagnoses).passed).toBe(false)
    expect(kernel.submitTroubleshootingTicket(diagnoses).score).toBe(80)

    kernel.setFaults([])
    expect(kernel.submitTroubleshootingTicket(diagnoses).passed).toBe(false)
    step(kernel)
    expect(kernel.submitTroubleshootingTicket(diagnoses).score).toBe(80)
    kernel.measureMultimeter('VAC', 'km1:13', 'src:N')
    const repaired = kernel.submitTroubleshootingTicket(diagnoses)
    expect(repaired.totalFaults).toBe(1)
    expect(repaired.hitCount).toBe(1)
    expect(repaired.score).toBe(100)
    expect(repaired.passed).toBe(true)
    expect(kernel.submitTroubleshootingTicket([]).score).toBe(0)

    engine.setBreakerClosed('qf1', false)
    step(kernel)
    kernel.measureMultimeter('VAC', 'src:L1', 'src:N')
    expect(kernel.submitTroubleshootingTicket(diagnoses).passed).toBe(false)

    // Deleting the faulty branch is not a repair. A correctly reinstalled wire may have a new ID.
    const originalWire = engine.getWires().find((wire) => wire.id === faults[0]!.targetId)!
    expect(kernel.removeWire(originalWire.id, 'cutter').ok).toBe(true)
    engine.setBreakerClosed('qf1', true)
    step(kernel)
    kernel.measureMultimeter('VAC', 'sb1:2', 'src:N')
    expect(kernel.submitTroubleshootingTicket(diagnoses).passed).toBe(false)
    engine.setBreakerClosed('qf1', false)
    expect(kernel.addWire({ ...originalWire, id: 'repaired-wire' }).ok).toBe(true)
    engine.setBreakerClosed('qf1', true)
    step(kernel)
    kernel.measureMultimeter('VAC', 'km1:13', 'src:N')
    expect(kernel.submitTroubleshootingTicket(diagnoses).score).toBe(100)
  })

  it('counts live interlock and meter trips, but not repeated reads of an already blown meter fuse', () => {
    const kernel = new SimKernel()
    const engine = kernel.loadStandardElectricalLab('E-01', { faults })
    step(kernel)
    expect(kernel.removeWire('w_e01_m_l1', 'cutter').ok).toBe(false)
    expect(kernel.measureMultimeter('OHM', 'fu2:2', 'src:N').errorCode).toBe('live_resistance_measure')
    expect(kernel.measureMultimeter('CONT', 'fu2:2', 'src:N').errorCode).toBe('live_resistance_measure')
    expect(kernel.submitTroubleshootingTicket(diagnoses).safetyViolationPenalty).toBe(40)

    kernel.setFaults([])
    step(kernel)
    kernel.measureMultimeter('VAC', 'km1:13', 'src:N')
    expect(kernel.submitTroubleshootingTicket(diagnoses).score).toBe(60)
    engine.resetMultimeterFuse()
    kernel.measureMultimeter('OHM', 'fu2:2', 'src:N')
    expect(kernel.submitTroubleshootingTicket(diagnoses).safetyViolationPenalty).toBe(60)

    kernel.loadStandardElectricalLab('E-01', { faults })
    expect(kernel.submitTroubleshootingTicket(diagnoses).safetyViolationPenalty).toBe(0)
  })

  it('audits healthy component removal without charging the same wrong diagnosis twice', () => {
    const kernel = new SimKernel()
    const template = buildStandardElectricalLabNetlist('E-01')
    const engine = kernel.loadElectricalCircuit({
      ...template,
      devices: [...template.devices, { id: 'xt', designator: 'XT', kind: 'TERMINAL_BLOCK' }],
      faults,
    })
    engine.setBreakerClosed('qf1', false)
    expect(kernel.removeComponent('xt').ok).toBe(true)
    expect(kernel.submitTroubleshootingTicket(diagnoses).misreplacedPenalty).toBe(10)
    const withWrongDiagnosis = kernel.submitTroubleshootingTicket([
      ...diagnoses,
      { targetId: 'xt', kind: 'OPEN_CIRCUIT' },
    ])
    expect(withWrongDiagnosis.misreplacedPenalty).toBe(10)
    expect(withWrongDiagnosis.passed).toBe(false)
  })

  it('R8a-2: never marks hasPostRepairMeasurement or allFaultsCleared on initial diagnostic measurement before repair', () => {
    const kernel = new SimKernel()
    const twoFaults: FaultDecorator[] = [
      { id: 'f1', targetId: 'w_e01_self_hold_in', kind: 'OPEN_CIRCUIT' },
      { id: 'f2', targetId: 'km1:A1', kind: 'LOOSE_TERMINAL', overrideResistanceOhm: 1800 },
    ]
    const engine = kernel.loadStandardElectricalLab('E-01', { faults: twoFaults })
    step(kernel)

    // First diagnostic voltage measurement BEFORE any repair must NOT mark repaired/post-repair retested
    const diagRead = kernel.measureMultimeter('VAC', 'sb1:2', 'src:N')
    expect(diagRead.numericValue).toBeGreaterThan(218)
    const auditBeforeRepair = kernel.getTroubleshootingAuditSummary()
    expect(auditBeforeRepair.totalFaultCount).toBe(2)
    expect(auditBeforeRepair.remainingFaultCount).toBe(2)
    expect(auditBeforeRepair.allFaultsCleared).toBe(false)
    expect(auditBeforeRepair.hasEffectiveRepair).toBe(false)
    expect(auditBeforeRepair.hasPostRepairMeasurement).toBe(false)
    expect(auditBeforeRepair.hasPostEditMeasurement).toBe(false)

    // Power off and repair only 1 of 2 faults -> partial repair state
    engine.setBreakerClosed('qf1', false)
    const rep1 = kernel.repairFaultTarget('w_e01_self_hold_in')
    expect(rep1.ok).toBe(true)
    const auditPartial = kernel.getTroubleshootingAuditSummary()
    expect(auditPartial.remainingFaultCount).toBe(1)
    expect(auditPartial.allFaultsCleared).toBe(false)
    expect(auditPartial.hasEffectiveRepair).toBe(true)
    expect(auditPartial.hasPostRepairMeasurement).toBe(false)

    // Repair 2nd fault -> allFaultsCleared becomes true, still awaiting powered post-repair remeasurement
    const rep2 = kernel.repairFaultTarget('km1:A1')
    expect(rep2.ok).toBe(true)
    step(kernel)
    // Measuring while main breaker is still OFF must NOT satisfy post-repair powered remeasurement
    kernel.measureMultimeter('VAC', 'src:L1', 'src:N')
    const auditClearedUnpowered = kernel.getTroubleshootingAuditSummary()
    expect(auditClearedUnpowered.remainingFaultCount).toBe(0)
    expect(auditClearedUnpowered.allFaultsCleared).toBe(true)
    expect(auditClearedUnpowered.hasPostRepairMeasurement).toBe(false)
    expect(auditClearedUnpowered.hasPostEditMeasurement).toBe(false)

    // Close QF1 and take valid powered VAC measurement -> unlocks post-repair retest evidence
    engine.setBreakerClosed('qf1', true)
    step(kernel)
    kernel.measureMultimeter('VAC', 'km1:13', 'src:N')
    const auditVerified = kernel.getTroubleshootingAuditSummary()
    expect(auditVerified.allFaultsCleared).toBe(true)
    expect(auditVerified.hasPostRepairMeasurement).toBe(true)
    expect(auditVerified.hasPostEditMeasurement).toBe(true)
  })

  it('R8a-3: accepts electrically equivalent rewiring during troubleshooting repair verification', () => {
    const kernel = new SimKernel()
    const engine = kernel.loadStandardElectricalLab('E-01', { faults })
    step(kernel)

    // Power off, remove faulty w_e01_self_hold_in (sb1:2 -> km1:13), clear fault,
    // and replace with electrically equivalent sb2:3 -> km1:13 (same equipotential net as sb1:2)
    engine.setBreakerClosed('qf1', false)
    expect(kernel.removeWire('w_e01_self_hold_in', 'cutter').ok).toBe(true)
    expect(kernel.repairFaultTarget('w_e01_self_hold_in').ok).toBe(true)
    const addEquiv = kernel.addWire({
      id: 'w_equiv_self_hold',
      fromComponentId: 'sb2',
      fromTerminalId: '3',
      toComponentId: 'km1',
      toTerminalId: '13',
      color: 'CTRL_RED',
      crossSectionMm2: 1.0,
      ferrule: 'PIN',
      screwTightened: true,
      waypoints: [],
    })
    expect(addEquiv.ok).toBe(true)

    // Power on, verify circuit physically works & remeasure under power
    engine.setBreakerClosed('qf1', true)
    engine.setSwitchPressed('sb2', true)
    step(kernel, 5)
    engine.setSwitchPressed('sb2', false)
    step(kernel, 40)
    expect(kernel.getLastCircuitSnapshot()?.contactors.get('km1')?.energized).toBe(true)
    kernel.measureMultimeter('VAC', 'km1:A1', 'km1:A2')

    const report = kernel.submitTroubleshootingTicket(diagnoses)
    expect(report.score).toBe(100)
    expect(report.passed).toBe(true)
  })
})
