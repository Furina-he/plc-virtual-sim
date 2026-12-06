import { describe, expect, it } from 'vitest'
import {
  evaluateElectricalTopologyEquivalence,
  terminalKey,
  type FaultDecorator,
  type WireInstance,
} from '@plc-sim/core'
import {
  buildStandardElectricalLabNetlist,
  buildVfdTestBench,
  type StandardElectricalLabId,
  type StandardLabCircuitTemplate,
} from '@plc-sim/circuit-solver'
import {
  BENCHMARK_AUTOMATION_SCENE_IDS,
  SimKernel,
  type BenchmarkAutomationSceneId,
} from './index'

type FullElectricalCurriculumId = StandardElectricalLabId | 'VFD-BENCH'

const ALL_ELECTRICAL_CURRICULUM_IDS: readonly FullElectricalCurriculumId[] = [
  'E-01',
  'E-02',
  'E-03',
  'E-04',
  'E-05',
  'E-06',
  'E-07',
  'E-08',
  'VFD-BENCH',
]

function stepKernel(kernel: SimKernel, count: number): void {
  for (let i = 0; i < count; i++) {
    kernel.stepOnce()
  }
}

function getTemplate(id: FullElectricalCurriculumId): StandardLabCircuitTemplate {
  return id === 'VFD-BENCH' ? buildVfdTestBench() : buildStandardElectricalLabNetlist(id)
}

/**
 * Produces a genuine electrically equivalent wiring variant for each lab
 * (re-anchoring a shared-net tap onto another terminal in the same equipotential net
 * while preserving <= 2 wires per terminal).
 */
function buildEquivalentWiringVariant(
  id: FullElectricalCurriculumId,
  template: StandardLabCircuitTemplate,
): WireInstance[] {
  const wires = template.wires.map((w) => ({ ...w }))
  if (id === 'E-01' || id === 'E-06') {
    // Re-route self-hold input from sb1:2 -> km1:13 to sb2:3 -> km1:13 (same equipotential net!)
    return wires.map((w) =>
      w.id === 'w_e01_self_hold_in'
        ? { ...w, id: `${w.id}_eq`, fromComponentId: 'sb2', fromTerminalId: '3' }
        : w,
    )
  }
  if (id === 'E-04') {
    // Re-route km1:13 off sb12:3 instead of sb22:3 (same parallel start net, <= 2 wires/terminal)
    // Template has: sb21:2->sb12:3, sb12:3->sb22:3, sb22:3->km1:13 -> replace with sb21:2->sb22:3, sb22:3->sb12:3, sb12:3->km1:13
    return wires.map((w) => {
      if (w.id === 'w_e04_c4') {
        return { ...w, id: 'w_e04_c4_eq', toComponentId: 'sb22', toTerminalId: '3' }
      }
      if (w.id === 'w_e04_c6') {
        return { ...w, id: 'w_e04_c6_eq', fromComponentId: 'sb12', fromTerminalId: '3' }
      }
      return w
    })
  }
  if (id === 'E-07') {
    // Reverse neutral daisy-chain order: src:N -> kmd:A2 -> kmy:A2 -> kt:A2 -> km:A2
    return wires.map((w) => {
      if (w.id === 'w_e07_cn_km') {
        return { ...w, id: 'w_e07_cn_kmd_root', fromComponentId: 'kmd', fromTerminalId: 'A2', toComponentId: 'src', toTerminalId: 'N' }
      }
      if (w.id === 'w_e07_cn_kmd') {
        return { ...w, id: 'w_e07_cn_km_tail', fromComponentId: 'km', fromTerminalId: 'A2', toComponentId: 'kt', toTerminalId: 'A2' }
      }
      if (w.id === 'w_e07_cn_kt') {
        return { ...w, id: 'w_e07_cn_kmy_kmd', fromComponentId: 'kmy', fromTerminalId: 'A2', toComponentId: 'kmd', toTerminalId: 'A2' }
      }
      return w
    })
  }
  if (id === 'E-03') {
    // Swap M2 neutral tap from km1:A2 directly onto src:N (km1:A2->src:N + km2:A2->src:N, both <= 2)
    return wires.map((w) =>
      w.id === 'w_e03_cn2'
        ? { ...w, id: 'w_e03_cn2_eq', toComponentId: 'src', toTerminalId: 'N' }
        : w,
    )
  }
  if (id === 'E-05') {
    // Tap control fuse fu2:1 from fu1:L1 (same L1 net after QF1:T1) and reverse wire direction
    return wires.map((w) =>
      w.id === 'w_qf_fu2'
        ? { ...w, id: 'w_qf_fu2_eq', fromComponentId: 'fu1', fromTerminalId: 'L1' }
        : w,
    )
  }
  if (id === 'E-08') {
    // Tap km1:13 from sb1:2 instead of sb2:3 (sb1:2 already has 1 wire c3; wait c3 is sb1:2->sb2:3 so sb1:2 has 1 -> becomes 2!)
    return wires.map((w) =>
      w.id === 'w_e08_c4'
        ? { ...w, id: 'w_e08_c4_eq', fromComponentId: 'sb1', fromTerminalId: '2' }
        : w,
    )
  }
  // E-02 & VFD-BENCH: tap control fuse fu2:1 from fu1:L1 (same equipotential net as qf1:T1)
  return wires.map((w) =>
    w.id === 'w_qf_fu2'
      ? { ...w, id: 'w_qf_fu2_eq', fromComponentId: 'fu1', fromTerminalId: 'L1' }
      : w,
  )
}

/**
 * Runs the authentic functional closed-loop verification sequence for each electrical lab
 * on a live `SimKernel` and asserts expected motor/contactor/lamp/VFD behaviors + zero shorts.
 */
function assertElectricalClosedLoopPass(id: FullElectricalCurriculumId, kernel: SimKernel): void {
  const engine = kernel.getCircuitEngine()!
  expect(engine).not.toBeNull()
  engine.setBreakerClosed('qf1', true)
  stepKernel(kernel, 5)
  expect(kernel.getLastCircuitSnapshot()?.shortCircuitDetected).toBe(false)

  switch (id) {
    case 'E-01': {
      engine.setSwitchPressed('sb2', true)
      stepKernel(kernel, 15)
      engine.setSwitchPressed('sb2', false)
      stepKernel(kernel, 80)
      const running = kernel.getLastCircuitSnapshot()!
      expect(running.contactors.get('km1')?.energized).toBe(true)
      expect(running.motors.get('m1')?.rpm ?? 0).toBeGreaterThan(800)

      engine.setSwitchPressed('sb1', true)
      stepKernel(kernel, 10)
      engine.setSwitchPressed('sb1', false)
      stepKernel(kernel, 20)
      expect(kernel.getLastCircuitSnapshot()!.contactors.get('km1')?.energized).toBe(false)
      break
    }
    case 'E-02': {
      engine.setSwitchPressed('sb1', true)
      stepKernel(kernel, 60)
      const jogging = kernel.getLastCircuitSnapshot()!
      expect(jogging.contactors.get('km1')?.energized).toBe(true)
      expect(jogging.motors.get('m1')?.rpm ?? 0).toBeGreaterThan(500)

      engine.setSwitchPressed('sb1', false)
      stepKernel(kernel, 15)
      expect(kernel.getLastCircuitSnapshot()!.contactors.get('km1')?.energized).toBe(false)
      break
    }
    case 'E-03': {
      // Pressing SB4 before M1 starts must NOT energize KM2 (sequential interlock)
      engine.setSwitchPressed('sb4', true)
      stepKernel(kernel, 12)
      engine.setSwitchPressed('sb4', false)
      expect(kernel.getLastCircuitSnapshot()!.contactors.get('km2')?.energized).toBe(false)

      // Start M1 via SB2
      engine.setSwitchPressed('sb2', true)
      stepKernel(kernel, 12)
      engine.setSwitchPressed('sb2', false)
      stepKernel(kernel, 60)
      expect(kernel.getLastCircuitSnapshot()!.contactors.get('km1')?.energized).toBe(true)
      expect(kernel.getLastCircuitSnapshot()!.motors.get('m1')?.rpm ?? 0).toBeGreaterThan(600)

      // Now start M2 via SB4
      engine.setSwitchPressed('sb4', true)
      stepKernel(kernel, 12)
      engine.setSwitchPressed('sb4', false)
      stepKernel(kernel, 60)
      const both = kernel.getLastCircuitSnapshot()!
      expect(both.contactors.get('km2')?.energized).toBe(true)
      expect(both.motors.get('m2')?.rpm ?? 0).toBeGreaterThan(600)
      break
    }
    case 'E-04': {
      // Station A start (SB12) -> Station B stop (SB21)
      engine.setSwitchPressed('sb12', true)
      stepKernel(kernel, 12)
      engine.setSwitchPressed('sb12', false)
      stepKernel(kernel, 40)
      expect(kernel.getLastCircuitSnapshot()!.contactors.get('km1')?.energized).toBe(true)
      expect(kernel.getLastCircuitSnapshot()!.motors.get('m1')?.rpm ?? 0).toBeGreaterThan(500)

      engine.setSwitchPressed('sb21', true)
      stepKernel(kernel, 12)
      engine.setSwitchPressed('sb21', false)
      expect(kernel.getLastCircuitSnapshot()!.contactors.get('km1')?.energized).toBe(false)

      // Station B start (SB22) -> Station A stop (SB11)
      engine.setSwitchPressed('sb22', true)
      stepKernel(kernel, 12)
      engine.setSwitchPressed('sb22', false)
      stepKernel(kernel, 40)
      expect(kernel.getLastCircuitSnapshot()!.contactors.get('km1')?.energized).toBe(true)

      engine.setSwitchPressed('sb11', true)
      stepKernel(kernel, 12)
      engine.setSwitchPressed('sb11', false)
      expect(kernel.getLastCircuitSnapshot()!.contactors.get('km1')?.energized).toBe(false)
      break
    }
    case 'E-05': {
      // Forward via SB2
      engine.setSwitchPressed('sb2', true)
      stepKernel(kernel, 15)
      engine.setSwitchPressed('sb2', false)
      stepKernel(kernel, 80)
      const fwd = kernel.getLastCircuitSnapshot()!
      expect(fwd.contactors.get('km1')?.energized).toBe(true)
      expect(fwd.contactors.get('km2')?.energized).toBe(false)
      expect(fwd.motors.get('m1')?.rpm ?? 0).toBeGreaterThan(500)

      // Compound reverse via SB3 (dual interlock safely switches without short)
      engine.setSwitchPressed('sb3', true)
      stepKernel(kernel, 15)
      engine.setSwitchPressed('sb3', false)
      stepKernel(kernel, 120)
      const rev = kernel.getLastCircuitSnapshot()!
      expect(rev.shortCircuitDetected).toBe(false)
      expect(rev.contactors.get('km2')?.energized).toBe(true)
      expect(rev.contactors.get('km1')?.energized).toBe(false)
      expect(rev.motors.get('m1')?.rpm ?? 0).toBeLessThan(-500)
      break
    }
    case 'E-06': {
      engine.setSwitchPressed('sb2', true)
      stepKernel(kernel, 15)
      engine.setSwitchPressed('sb2', false)
      stepKernel(kernel, 60)
      const runSnap = kernel.getLastCircuitSnapshot()!
      expect(runSnap.contactors.get('km1')?.energized).toBe(true)
      expect(runSnap.lamps.get('hl1')?.lit).toBe(true)
      expect(runSnap.lamps.get('hl2')?.lit).toBe(false)

      // Trigger FR1 overload trip -> KM1 drops, HL1 off, HL2 fault lamp lit
      engine.triggerThermalRelayTest('fr1')
      stepKernel(kernel, 15)
      const tripSnap = kernel.getLastCircuitSnapshot()!
      expect(tripSnap.contactors.get('km1')?.energized).toBe(false)
      expect(tripSnap.lamps.get('hl1')?.lit).toBe(false)
      expect(tripSnap.lamps.get('hl2')?.lit).toBe(true)
      break
    }
    case 'E-07': {
      engine.setSwitchPressed('sb2', true)
      stepKernel(kernel, 15)
      engine.setSwitchPressed('sb2', false)
      stepKernel(kernel, 40)
      const starSnap = kernel.getLastCircuitSnapshot()!
      expect(starSnap.shortCircuitDetected).toBe(false)
      expect(starSnap.contactors.get('km')?.energized).toBe(true)
      expect(starSnap.contactors.get('kmy')?.energized).toBe(true)
      expect(starSnap.contactors.get('kmd')?.energized).toBe(false)

      // Wait > 1.5 s for KT ON_DELAY transition to Delta
      stepKernel(kernel, 160)
      const deltaSnap = kernel.getLastCircuitSnapshot()!
      expect(deltaSnap.shortCircuitDetected).toBe(false)
      expect(deltaSnap.contactors.get('km')?.energized).toBe(true)
      expect(deltaSnap.contactors.get('kmy')?.energized).toBe(false)
      expect(deltaSnap.contactors.get('kmd')?.energized).toBe(true)
      expect(deltaSnap.motors.get('m1')?.rpm ?? 0).toBeGreaterThan(1000)
      break
    }
    case 'E-08': {
      engine.setSwitchPressed('sb2', true)
      stepKernel(kernel, 15)
      engine.setSwitchPressed('sb2', false)
      stepKernel(kernel, 80)
      const runSnap = kernel.getLastCircuitSnapshot()!
      expect(runSnap.contactors.get('km1')?.energized).toBe(true)
      expect(runSnap.motors.get('m1')?.rpm ?? 0).toBeGreaterThan(800)

      // Compound stop/brake SB1 -> KM1 drops, KM2 injects DC braking current
      engine.setSwitchPressed('sb1', true)
      stepKernel(kernel, 20)
      engine.setSwitchPressed('sb1', false)
      stepKernel(kernel, 30)
      const brakeSnap = kernel.getLastCircuitSnapshot()!
      expect(brakeSnap.shortCircuitDetected).toBe(false)
      expect(brakeSnap.contactors.get('km1')?.energized).toBe(false)
      expect(brakeSnap.contactors.get('km2')?.energized).toBe(true)
      expect(brakeSnap.motors.get('m1')?.dcBrakeCurrentA ?? 0).toBeGreaterThan(0.5)

      // After KT delay (~1.3s), KM2 releases cleanly
      stepKernel(kernel, 150)
      expect(kernel.getLastCircuitSnapshot()!.contactors.get('km2')?.energized).toBe(false)
      break
    }
    case 'VFD-BENCH': {
      engine.setVfdParameters('vfd1', { P79: 1, P7: 1.0 })
      engine.setVfdPuCommand('vfd1', { run: true, reverse: false, freqHz: 35 })
      stepKernel(kernel, 160)
      const vfdRun = kernel.getLastCircuitSnapshot()!
      expect(vfdRun.vfds.get('vfd1')?.outputFreqHz ?? 0).toBeGreaterThan(15)
      expect(vfdRun.motors.get('m1')?.rpm ?? 0).toBeGreaterThan(400)

      engine.setVfdPuCommand('vfd1', { run: false })
      stepKernel(kernel, 40)
      expect(kernel.getLastCircuitSnapshot()!.shortCircuitDetected).toBe(false)
      break
    }
  }
}

describe('R8b-3 Full Curriculum Headless E2E Gate — 8 Electrical Labs + VFD-BENCH', () => {
  it.each(ALL_ELECTRICAL_CURRICULUM_IDS)(
    '%s passes standard reference wiring, electrical-equivalent wiring, and full troubleshooting 100-score loop',
    (labId) => {
      const template = getTemplate(labId)

      // 1. Standard reference wiring closed-loop pass
      const stdKernel = new SimKernel()
      stdKernel.loadElectricalCircuit({
        devices: template.devices,
        wires: template.wires,
        constructionMode: 'fast',
      })
      assertElectricalClosedLoopPass(labId, stdKernel)

      // 2. Electrically equivalent wiring topology check + MNA closed-loop pass
      const eqWires = buildEquivalentWiringVariant(labId, template)
      const eqEval = evaluateElectricalTopologyEquivalence(template.wires, eqWires, {
        devices: template.devices,
      })
      expect(eqEval.isEquivalent, `${labId} eq missing=${eqEval.missingWireSuggestions.length}`).toBe(true)
      expect(eqEval.wrongWireIds, `${labId} wrong wires`).toEqual([])
      expect(eqEval.terminalLimitViolations).toEqual([])

      const eqKernel = new SimKernel()
      eqKernel.loadElectricalCircuit({
        devices: template.devices,
        wires: eqWires,
        constructionMode: 'fast',
      })
      assertElectricalClosedLoopPass(labId, eqKernel)

      // 3. Full troubleshooting pipeline: inject fault -> measure VAC -> power-off repair -> power-on retest -> submit 100
      const targetWire = template.wires[template.wires.length - 1]!
      const fault: FaultDecorator = {
        id: `fault_${labId}`,
        targetId: targetWire.id,
        kind: 'OPEN_CIRCUIT',
      }
      const tsKernel = new SimKernel()
      tsKernel.loadElectricalCircuit({
        devices: template.devices,
        wires: template.wires,
        faults: [fault],
        constructionMode: 'fast',
      })
      tsKernel.getCircuitEngine()!.setBreakerClosed('qf1', true)
      stepKernel(tsKernel, 5)

      // Initial diagnostic voltage measurement must NOT clear ts_repair or mark post-repair retest
      const preRead = tsKernel.measureMultimeter(
        'VAC',
        terminalKey('qf1', 'L1'),
        terminalKey('src', 'N'),
      )
      expect(preRead.numericValue ?? 0).toBeGreaterThan(200)
      const preAudit = tsKernel.getTroubleshootingAuditSummary()
      expect(preAudit.allFaultsCleared).toBe(false)
      expect(preAudit.hasPostRepairMeasurement).toBe(false)

      // Power off -> repair fault target -> verify cleared but still awaiting powered retest
      tsKernel.getCircuitEngine()!.setBreakerClosed('qf1', false)
      stepKernel(tsKernel, 2)
      const repRes = tsKernel.repairFaultTarget(targetWire.id)
      expect(repRes.ok).toBe(true)
      const postRepairAudit = tsKernel.getTroubleshootingAuditSummary()
      expect(postRepairAudit.allFaultsCleared).toBe(true)
      expect(postRepairAudit.hasPostRepairMeasurement).toBe(false)

      // Power on -> powered post-repair retest -> submit ticket 100/100
      tsKernel.getCircuitEngine()!.setBreakerClosed('qf1', true)
      stepKernel(tsKernel, 5)
      const retestRead = tsKernel.measureMultimeter(
        'VAC',
        terminalKey('qf1', 'L1'),
        terminalKey('src', 'N'),
      )
      expect(retestRead.numericValue ?? 0).toBeGreaterThan(200)
      expect(tsKernel.getTroubleshootingAuditSummary().hasPostRepairMeasurement).toBe(true)

      const report = tsKernel.submitTroubleshootingTicket([
        { targetId: targetWire.id, kind: 'OPEN_CIRCUIT' },
      ])
      expect(report.score, `${labId} ticket=${JSON.stringify(report)}`).toBe(100)
      expect(report.passed).toBe(true)
      expect(report.safetyViolationPenalty).toBe(0)
    },
  )
})

function assertFiniteAutomationChannels(sceneId: BenchmarkAutomationSceneId, kernel: SimKernel): void {
  const status = kernel.getAutomationStatus()
  expect(status, `${sceneId} automation status`).not.toBeNull()
  const snap = status!.sceneSnapshot
  expect(Number.isFinite(snap.simTimeSeconds), `${sceneId} simTimeSeconds`).toBe(true)
  for (const c of snap.conveyors) {
    expect(Number.isFinite(c.speedMps), `${sceneId} conveyor speed`).toBe(true)
    expect(Number.isFinite(c.beltOffsetM), `${sceneId} conveyor offset`).toBe(true)
  }
  for (const a of snap.actuators) {
    expect(Number.isFinite(a.positionM), `${sceneId} actuator pos`).toBe(true)
  }
  for (const t of snap.tanks) {
    expect(Number.isFinite(t.level01), `${sceneId} tank level`).toBe(true)
    expect(Number.isFinite(t.volumeLiters), `${sceneId} tank volume`).toBe(true)
    expect(Number.isFinite(t.temperatureC), `${sceneId} tank temp`).toBe(true)
  }

  const upiSnap = kernel.upi.readSnapshot()
  for (let i = 0; i < upiSnap.ai.length; i++) {
    expect(Number.isFinite(upiSnap.ai[i]), `${sceneId} AI[${i}]`).toBe(true)
  }
  for (let i = 0; i < upiSnap.ao.length; i++) {
    expect(Number.isFinite(upiSnap.ao[i]), `${sceneId} AO[${i}]`).toBe(true)
  }
  expect(Number.isFinite(upiSnap.telemetry.tick), `${sceneId} upi tick`).toBe(true)
}

describe('R8b-3 Full Curriculum Headless E2E Gate — 20 PLC Automation Scenes via SimKernel', () => {
  it.each(BENCHMARK_AUTOMATION_SCENE_IDS)(
    '%s completes >= 1 full cycle through real SimKernel with 0 safety alarms and finite I/O channels',
    (sceneId) => {
      const kernel = new SimKernel()
      kernel.loadAutomationScene(sceneId, {
        brand: 'SIEMENS',
        targetProfile: 'SIMULATOR',
        wiringMode: 'SOFT_IO_MAPPING',
        autoStartBuiltinDemo: true,
      })

      let observedMotionOrCycle = false
      for (let tick = 1; tick <= 2600; tick++) {
        kernel.stepOnce()
        if (tick % 100 === 0) {
          assertFiniteAutomationChannels(sceneId, kernel)
          const st = kernel.getAutomationStatus()!.sceneSnapshot
          if (
            st.metrics.completedCycles >= 1 ||
            st.conveyors.some((c) => Math.abs(c.speedMps) > 0.01) ||
            st.actuators.some((a) => Math.abs(a.positionM) > 0.001) ||
            st.tanks.some((t) => t.level01 > 0.01) ||
            st.emitters.some((e) => Object.values(e.channels).some(Boolean))
          ) {
            observedMotionOrCycle = true
          }
          if (st.metrics.completedCycles >= 1 && tick >= 200) {
            break
          }
        }
      }

      assertFiniteAutomationChannels(sceneId, kernel)
      const finalSnap = kernel.getAutomationStatus()!.sceneSnapshot
      expect(observedMotionOrCycle, `${sceneId} observed motion/output`).toBe(true)
      expect(
        finalSnap.metrics.completedCycles,
        `${sceneId} phase=${finalSnap.metrics.phaseLabel} t=${finalSnap.simTimeSeconds}`,
      ).toBeGreaterThanOrEqual(1)
      expect(
        finalSnap.safety.activeAlarms,
        `${sceneId} alarms=${JSON.stringify(finalSnap.safety.activeAlarms)}`,
      ).toHaveLength(0)
      expect(finalSnap.safety.totalTriggeredCount, `${sceneId} historical triggers`).toBe(0)
    },
  )
})
