import { describe, expect, it } from 'vitest'
import { buildProjectFromAutomationScene, buildProjectFromStandardLab } from '../labs/lab-layouts'
import type { SerializedCircuitSnapshot } from '../worker/sim-protocol'
import { evaluateWorkbenchGuidance } from './guidance-engine'

function makeBaseSimSnap(overrides: Partial<SerializedCircuitSnapshot> = {}): SerializedCircuitSnapshot {
  return {
    tick: 1,
    simTimeSeconds: 0,
    solverTimeUs: 120,
    mainPowerEnergized: false,
    shortCircuitDetected: false,
    constructionMode: 'strict',
    energizedNodeIds: [],
    breakers: {},
    contactors: {},
    motors: {},
    timers: {},
    thermalRelays: {},
    vfds: {},
    lamps: {},
    wires: {},
    wireInstances: [],
    devices: [],
    switchesPressed: {},
    events: [],
    audit: {
      hasActiveAssessment: false,
      totalFaultCount: 0,
      remainingFaultCount: 0,
      allFaultsCleared: false,
      hasEffectiveRepair: false,
      hasPostRepairMeasurement: false,
      liveSafetyViolationCount: 0,
      multimeterFuseBlown: false,
      hasPostEditMeasurement: false,
      examMode: 'none',
      examLocked: false,
      canSubmitTicket: false,
      canInjectPracticeFault: true,
    },
    plcBridge: {
      driver: 'BUILTIN_IEC',
      state: 'Configured',
      sessionEpoch: 1,
      diagnosticCode: 'ok',
      diagnosticMessage: 'OK',
      requiresAdminForPortRelease: false,
      lastRttUs: 0,
      p95RttUs: 0,
      missedCycles: 0,
      lastExchangeTick: 0,
      syncedCycleCount: 0,
    },
    upiHeader: {
      tick: 1,
      solverTimeUs: 120,
      sidecarRttUs: 0,
      simSpeedPermille: 1000,
      statusFlags: 0,
    },
    automation: null,
    ...overrides,
  }
}

describe('Workbench Pedagogical Guidance Engine (R2)', () => {
  it('guides E-01 practice step-by-step and recommends the next missing power/control wire', () => {
    const { project } = buildProjectFromStandardLab('E-01', { includeReferenceWires: false })
    const evalEmpty = evaluateWorkbenchGuidance({
      project,
      simSnap: makeBaseSimSnap({ wireInstances: [] }),
      constructionMode: 'strict',
    })

    expect(evalEmpty.mode).toBe('electrical_practice')
    expect(evalEmpty.antiSpoilerLocked).toBe(false)
    expect(evalEmpty.nextWireHint).not.toBeNull()
    expect(evalEmpty.nextWireHint?.circuitGroup).toBe('power')
    expect(evalEmpty.powerTotalCount).toBeGreaterThan(0)
    expect(evalEmpty.controlTotalCount).toBeGreaterThan(0)

    // With full reference wires + 1 loose wire, warns about tightening
    const full = buildProjectFromStandardLab('E-01', { includeReferenceWires: true }).project
    const wiresWithLoose = full.wires.map((w, idx) => (idx === 0 ? { ...w, screwTightened: false } : w))
    const evalLoose = evaluateWorkbenchGuidance({
      project: { ...full, wires: wiresWithLoose },
      simSnap: makeBaseSimSnap({ wireInstances: wiresWithLoose }),
      constructionMode: 'strict',
    })
    expect(evalLoose.nextWireHint).toBeNull()
    expect(evalLoose.looseWireCount).toBe(1)
    expect(evalLoose.steps.find((s) => s.id === 'el_tighten_screws')?.status).toBe('active')
  })

  it('strictly disables next-wire spoilers when hidden faults or encrypted exams are active', () => {
    const { project } = buildProjectFromStandardLab('E-01', { includeReferenceWires: false })
    const evalFault = evaluateWorkbenchGuidance({
      project,
      simSnap: makeBaseSimSnap({
        audit: {
          hasActiveAssessment: true,
          totalFaultCount: 2,
          remainingFaultCount: 2,
          allFaultsCleared: false,
          hasEffectiveRepair: false,
          hasPostRepairMeasurement: false,
          liveSafetyViolationCount: 0,
          multimeterFuseBlown: false,
          hasPostEditMeasurement: false,
          examMode: 'practice',
          examLocked: false,
          canSubmitTicket: true,
          canInjectPracticeFault: true,
        },
      }),
      constructionMode: 'strict',
    })

    expect(evalFault.mode).toBe('troubleshooting_exam')
    expect(evalFault.antiSpoilerLocked).toBe(true)
    expect(evalFault.nextWireHint).toBeNull()
    expect(evalFault.steps).toHaveLength(5)
  })

  it('provides 4-step PLC commissioning guidance for automation scenes A-01..A-20', () => {
    const proj = buildProjectFromAutomationScene('A-06')
    const evalPlc = evaluateWorkbenchGuidance({
      project: proj,
      simSnap: makeBaseSimSnap(),
      constructionMode: 'fast',
      show3dIoTags: true,
    })

    expect(evalPlc.mode).toBe('plc_automation')
    expect(evalPlc.steps).toHaveLength(4)
    expect(evalPlc.steps[0]?.status).toBe('done')
    expect(evalPlc.steps[1]?.status).toBe('done')
    expect(evalPlc.steps[2]?.status).toBe('active')
  })

  it('R8a-2: keeps ts_repair active after first diagnostic measurement until allFaultsCleared is true, then guides retest -> submit', () => {
    const { project } = buildProjectFromStandardLab('E-01', { includeReferenceWires: true })

    // 1. After measuring voltage BEFORE repairing (2 faults still remaining): ts_repair MUST stay active!
    const evalUnrepaired = evaluateWorkbenchGuidance({
      project,
      simSnap: makeBaseSimSnap({
        mainPowerEnergized: true,
        wireInstances: project.wires,
        audit: {
          hasActiveAssessment: true,
          totalFaultCount: 2,
          remainingFaultCount: 2,
          allFaultsCleared: false,
          hasEffectiveRepair: false,
          hasPostRepairMeasurement: false,
          liveSafetyViolationCount: 0,
          multimeterFuseBlown: false,
          hasPostEditMeasurement: false,
          examMode: 'practice',
          examLocked: false,
          canSubmitTicket: true,
          canInjectPracticeFault: true,
        },
      }),
      constructionMode: 'strict',
      schematicOpenedOnce: true,
      faultObservedWithPower: true,
      suspectBranchMeasuredOnce: true,
      meterMeasuredOnce: true,
      repairedOnce: false,
    })
    expect(evalUnrepaired.steps.find((s) => s.id === 'ts_repair')?.status).toBe('active')
    expect(evalUnrepaired.heroAction.badge).not.toBe('提交工单')

    // 2. Partial repair (1 of 2 cleared): ts_repair remains active showing `已修 1/2 处`
    const evalPartial = evaluateWorkbenchGuidance({
      project,
      simSnap: makeBaseSimSnap({
        mainPowerEnergized: false,
        wireInstances: project.wires,
        audit: {
          hasActiveAssessment: true,
          totalFaultCount: 2,
          remainingFaultCount: 1,
          allFaultsCleared: false,
          hasEffectiveRepair: true,
          hasPostRepairMeasurement: false,
          liveSafetyViolationCount: 0,
          multimeterFuseBlown: false,
          hasPostEditMeasurement: false,
          examMode: 'practice',
          examLocked: false,
          canSubmitTicket: true,
          canInjectPracticeFault: true,
        },
      }),
      constructionMode: 'strict',
      schematicOpenedOnce: true,
      faultObservedWithPower: true,
      suspectBranchMeasuredOnce: true,
      meterMeasuredOnce: true,
      repairedOnce: true,
    })
    const partialRepairStep = evalPartial.steps.find((s) => s.id === 'ts_repair')
    expect(partialRepairStep?.status).toBe('active')
    expect(partialRepairStep?.progressText).toBe('已修 1/2 处')

    // 3. All faults cleared, before powered retest -> ts_repair done, hero prompts 合闸复测
    const evalClearedWaitRetest = evaluateWorkbenchGuidance({
      project,
      simSnap: makeBaseSimSnap({
        mainPowerEnergized: false,
        wireInstances: project.wires,
        audit: {
          hasActiveAssessment: true,
          totalFaultCount: 2,
          remainingFaultCount: 0,
          allFaultsCleared: true,
          hasEffectiveRepair: true,
          hasPostRepairMeasurement: false,
          liveSafetyViolationCount: 0,
          multimeterFuseBlown: false,
          hasPostEditMeasurement: false,
          examMode: 'practice',
          examLocked: false,
          canSubmitTicket: true,
          canInjectPracticeFault: true,
        },
      }),
      constructionMode: 'strict',
      meterMeasuredOnce: true,
      repairedOnce: true,
    })
    expect(evalClearedWaitRetest.steps.find((s) => s.id === 'ts_repair')?.status).toBe('done')
    expect(evalClearedWaitRetest.heroAction.badge).toBe('合闸复测')

    // 4. Post-repair powered measurement done -> hero prompts 提交工单
    const evalReadySubmit = evaluateWorkbenchGuidance({
      project,
      simSnap: makeBaseSimSnap({
        mainPowerEnergized: true,
        wireInstances: project.wires,
        audit: {
          hasActiveAssessment: true,
          totalFaultCount: 2,
          remainingFaultCount: 0,
          allFaultsCleared: true,
          hasEffectiveRepair: true,
          hasPostRepairMeasurement: true,
          liveSafetyViolationCount: 0,
          multimeterFuseBlown: false,
          hasPostEditMeasurement: true,
          examMode: 'practice',
          examLocked: false,
          canSubmitTicket: true,
          canInjectPracticeFault: true,
        },
      }),
      constructionMode: 'strict',
      meterMeasuredOnce: true,
      repairedOnce: true,
    })
    expect(evalReadySubmit.heroAction.badge).toBe('提交工单')
  })

  it('R8a-3: accepts equivalent wiring in autonomous & guided modes without falsely warning power-off', () => {
    const { project } = buildProjectFromStandardLab('E-01', { includeReferenceWires: true })
    // Replace w_e01_self_hold_in (sb1:2 -> km1:13) with equivalent sb2:3 -> km1:13
    const equivWires = project.wires.map((w) =>
      w.id === 'w_e01_self_hold_in'
        ? { ...w, fromComponentId: 'sb2', fromTerminalId: '3' }
        : w,
    )
    const runningSnap = makeBaseSimSnap({
      mainPowerEnergized: true,
      wireInstances: equivWires,
      contactors: {
        km1: { id: 'km1', coilVoltageV: 220, armaturePos: 1, energized: true, chatterEvents: 0 },
      },
      motors: {
        m1: {
          id: 'm1',
          bridge: 'Y',
          rpm: 1440,
          direction: 1,
          torqueNm: 2,
          loadTorqueNm: 1.8,
          windingVoltagesV: [220, 220, 220],
          windingCurrentsA: [3, 3, 3],
          dcBrakeCurrentA: 0,
          phaseLossDetected: false,
          stalled: false,
        },
      },
    })

    const guidedEval = evaluateWorkbenchGuidance({
      project: { ...project, wires: equivWires },
      simSnap: runningSnap,
      constructionMode: 'strict',
      electricalEntryMode: 'guided',
    })
    expect(guidedEval.wrongWireIds).toEqual([])
    expect(guidedEval.nextWireHint).toBeNull()
    expect(guidedEval.heroAction.kind).toBe('complete')

    const autoEval = evaluateWorkbenchGuidance({
      project: { ...project, wires: equivWires },
      simSnap: runningSnap,
      constructionMode: 'strict',
      electricalEntryMode: 'autonomous',
    })
    expect(autoEval.heroAction.kind).toBe('complete')
    expect(autoEval.heroAction.title).not.toContain('拉闸断电')
  })

  it('R8a-3: latches verification milestones across E-02/E-03/E-04/E-05/E-07/E-08 and clears on wire edit', async () => {
    const { createSimTelemetryStore } = await import('../store/sim-telemetry-store')

    const motorSnap = (id: string, rpm: number, dcBrakeCurrentA = 0) => ({
      id,
      bridge: 'Y' as const,
      rpm,
      direction: (rpm > 0 ? 1 : rpm < 0 ? -1 : 0) as -1 | 0 | 1,
      torqueNm: 2,
      loadTorqueNm: 1.8,
      windingVoltagesV: [220, 220, 220] as const,
      windingCurrentsA: [3, 3, 3] as const,
      dcBrakeCurrentA,
      phaseLossDetected: false,
      stalled: false,
    })
    const kmSnap = (id: string, energized: boolean) => ({
      id,
      coilVoltageV: energized ? 220 : 0,
      armaturePos: energized ? 1 : 0,
      energized,
      chatterEvents: 0,
    })

    // 1. E-02 (Jog): hold SB1 latches done; releasing SB1 and coasting to 0 rpm keeps done!
    const e02Proj = buildProjectFromStandardLab('E-02', { includeReferenceWires: true }).project
    const store = createSimTelemetryStore({ minIntervalMs: 100 })
    store.getState().reset('E-02', 'guided')
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        wireInstances: e02Proj.wires,
        switchesPressed: { sb1: true },
        contactors: { km1: kmSnap('km1', true) },
        motors: { m1: motorSnap('m1', 520) },
      }),
      1000,
    )
    expect(store.getState().verificationMilestones.allAchieved).toBe(true)

    // Release SB1 -> motor coasts down to 0 rpm, contactor drops out -> milestone stays latched!
    const releasedSnap = makeBaseSimSnap({
      mainPowerEnergized: true,
      wireInstances: e02Proj.wires,
      switchesPressed: { sb1: false },
      contactors: { km1: kmSnap('km1', false) },
      motors: { m1: motorSnap('m1', 0) },
    })
    store.getState().ingestSnapshot(releasedSnap, 1200)
    expect(store.getState().verificationMilestones.allAchieved).toBe(true)
    const e02Eval = evaluateWorkbenchGuidance({
      project: e02Proj,
      simSnap: releasedSnap,
      verificationMilestones: store.getState().verificationMilestones,
      constructionMode: 'strict',
    })
    expect(e02Eval.steps.find((s) => s.id === 'el_power_verify')?.status).toBe('done')
    expect(e02Eval.heroAction.kind).toBe('complete')

    // Editing a wire automatically clears latched verification milestones!
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: false,
        wireInstances: e02Proj.wires.slice(1),
      }),
      1400,
    )
    expect(store.getState().verificationMilestones.allAchieved).toBe(false)
    expect(store.getState().verificationMilestones.achievedCount).toBe(0)

    // 2. E-03 (Sequential start): M1 run alone -> 1/2; M1 + M2 run -> 2/2
    store.getState().reset('E-03', 'guided')
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        contactors: { km1: kmSnap('km1', true), km2: kmSnap('km2', false) },
        motors: { m1: motorSnap('m1', 1400), m2: motorSnap('m2', 0) },
      }),
      2000,
    )
    expect(store.getState().verificationMilestones.achievedCount).toBe(1)
    expect(store.getState().verificationMilestones.allAchieved).toBe(false)
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        contactors: { km1: kmSnap('km1', true), km2: kmSnap('km2', true) },
        motors: { m1: motorSnap('m1', 1400), m2: motorSnap('m2', 1400) },
      }),
      2200,
    )
    expect(store.getState().verificationMilestones.allAchieved).toBe(true)

    // 3. E-04 (Two-station): pressing SB22 while already running from SB12 MUST NOT pass!
    // Must verify independent start from rest + stop from both stations (SB12, SB11, SB22, SB21).
    store.getState().reset('E-04', 'guided')
    // Press SB12 from rest -> KM1 energizes (1/4)
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        switchesPressed: { sb12: true, sb22: false, sb11: false, sb21: false },
        contactors: { km1: kmSnap('km1', true) },
      }),
      3000,
    )
    expect(store.getState().verificationMilestones.achievedCount).toBe(1)
    expect(store.getState().verificationMilestones.allAchieved).toBe(false)

    // Press SB22 while KM1 is STILL running -> MUST remain 1/4 and NOT pass!
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        switchesPressed: { sb12: false, sb22: true, sb11: false, sb21: false },
        contactors: { km1: kmSnap('km1', true) },
      }),
      3100,
    )
    expect(store.getState().verificationMilestones.achievedCount).toBe(1)
    expect(store.getState().verificationMilestones.allAchieved).toBe(false)

    // Press SB11 -> KM1 drops out -> station A stop verified (2/4)
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        switchesPressed: { sb12: false, sb22: false, sb11: true, sb21: false },
        contactors: { km1: kmSnap('km1', false) },
      }),
      3200,
    )
    expect(store.getState().verificationMilestones.achievedCount).toBe(2)
    expect(store.getState().verificationMilestones.allAchieved).toBe(false)

    // Press SB22 from stopped state -> KM1 energizes -> station B independent start verified (3/4)
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        switchesPressed: { sb12: false, sb22: true, sb11: false, sb21: false },
        contactors: { km1: kmSnap('km1', true) },
      }),
      3300,
    )
    expect(store.getState().verificationMilestones.achievedCount).toBe(3)
    expect(store.getState().verificationMilestones.allAchieved).toBe(false)

    // Press SB21 -> KM1 drops out -> station B stop verified (4/4 -> allAchieved!)
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        switchesPressed: { sb12: false, sb22: false, sb11: false, sb21: true },
        contactors: { km1: kmSnap('km1', false) },
      }),
      3400,
    )
    expect(store.getState().verificationMilestones.achievedCount).toBe(4)
    expect(store.getState().verificationMilestones.allAchieved).toBe(true)

    // 4. E-05 (Forward / Reverse): forward latches 1/2, reverse latches 2/2
    store.getState().reset('E-05', 'guided')
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        contactors: { km1: kmSnap('km1', true), km2: kmSnap('km2', false) },
        motors: { m1: motorSnap('m1', 1200) },
      }),
      4000,
    )
    expect(store.getState().verificationMilestones.achievedCount).toBe(1)
    expect(store.getState().verificationMilestones.allAchieved).toBe(false)
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        contactors: { km1: kmSnap('km1', false), km2: kmSnap('km2', true) },
        motors: { m1: motorSnap('m1', -1200) },
      }),
      4200,
    )
    expect(store.getState().verificationMilestones.allAchieved).toBe(true)

    // 5. E-07 (Y-Delta): KM+KMY latches 1/2, KM+KMD latches 2/2
    store.getState().reset('E-07', 'guided')
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        contactors: { km: kmSnap('km', true), kmy: kmSnap('kmy', true), kmd: kmSnap('kmd', false) },
      }),
      5000,
    )
    expect(store.getState().verificationMilestones.achievedCount).toBe(1)
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        contactors: { km: kmSnap('km', true), kmy: kmSnap('kmy', false), kmd: kmSnap('kmd', true) },
      }),
      5200,
    )
    expect(store.getState().verificationMilestones.allAchieved).toBe(true)

    // 6. E-08 (Dynamic braking): KM1 run latches 1/2, KM2 DC brake latches 2/2
    store.getState().reset('E-08', 'guided')
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        contactors: { km1: kmSnap('km1', true), km2: kmSnap('km2', false) },
        motors: { m1: motorSnap('m1', 1400, 0) },
      }),
      6000,
    )
    expect(store.getState().verificationMilestones.achievedCount).toBe(1)
    store.getState().ingestSnapshot(
      makeBaseSimSnap({
        mainPowerEnergized: true,
        contactors: { km1: kmSnap('km1', false), km2: kmSnap('km2', true) },
        motors: { m1: motorSnap('m1', 400, 12.5) },
      }),
      6200,
    )
    expect(store.getState().verificationMilestones.allAchieved).toBe(true)
    store.getState().reset()
  })

  it('R8 review P2-2: guides student to remove redundant closed-loop wire instead of suggesting a 3rd wire to a 2/2 terminal', () => {
    const { project } = buildProjectFromStandardLab('E-04', { includeReferenceWires: true })
    // Remove w_e04_c6 (sb22:3 -> km1:13) and close a 3-terminal triangle (sb21:2 -> sb22:3)
    // so sb21:2, sb12:3, and sb22:3 are ALL saturated at 2/2 while km1:13 is unconnected.
    const wiresWithoutKm13 = project.wires.filter(
      (w) =>
        !(
          (w.fromComponentId === 'km1' && w.fromTerminalId === '13') ||
          (w.toComponentId === 'km1' && w.toTerminalId === '13')
        ),
    )
    const closedLoopWire = {
      id: 'w_student_closed_triangle',
      fromComponentId: 'sb22',
      fromTerminalId: '3',
      toComponentId: 'sb21',
      toTerminalId: '2',
      color: 'CTRL_RED' as const,
      crossSectionMm2: 1.0,
      ferrule: 'PIN' as const,
      screwTightened: true,
      waypoints: [] as const,
    }
    const loopedWires = [...wiresWithoutKm13, closedLoopWire]

    const ev = evaluateWorkbenchGuidance({
      project: { ...project, wires: loopedWires },
      simSnap: makeBaseSimSnap({
        mainPowerEnergized: false,
        wireInstances: loopedWires,
      }),
      constructionMode: 'strict',
      electricalEntryMode: 'guided',
    })

    expect(ev.nextWireHint).toBeNull()
    expect(ev.heroAction.kind).toBe('wire_remove')
    expect(ev.heroAction.badge).toContain('2/2')
    expect(ev.wrongWireIds).toContain('w_student_closed_triangle')
  })

  it('UX-Eval #1: removing E-01 FR1:2->M1:U1 drops power circuit count (14/15, not control) and recommends 主回路黑线; E-02 copy omits FR', () => {
    const { project: e01 } = buildProjectFromStandardLab('E-01', { includeReferenceWires: true })
    const withoutU1 = e01.wires.filter(
      (w) => !(w.fromComponentId === 'fr1' && w.fromTerminalId === '2' && w.toComponentId === 'm1' && w.toTerminalId === 'U1'),
    )
    expect(withoutU1).toHaveLength(e01.wires.length - 1)
    const ev = evaluateWorkbenchGuidance({
      project: { ...e01, wires: withoutU1 },
      discreteState: { wires: withoutU1, mainPowerEnergized: false },
      constructionMode: 'strict',
      electricalEntryMode: 'guided',
    })
    expect(ev.powerTotalCount).toBe(15)
    expect(ev.powerMatchedCount).toBe(14)
    expect(ev.controlTotalCount).toBe(8)
    expect(ev.controlMatchedCount).toBe(8)
    expect(ev.heroAction.badge).toBe('主回路接线')
    expect(ev.heroAction.title).toContain('FR1:2')
    expect(ev.heroAction.title).toContain('M1:U1')
    expect(ev.heroAction.detail).toContain('主回路黑线')
    expect(ev.heroAction.detail).not.toContain('控制黑线')

    // E-02 jog control has NO thermal relay FR, direct KM1 -> M1
    const { project: e02 } = buildProjectFromStandardLab('E-02', { includeReferenceWires: false })
    const ev2 = evaluateWorkbenchGuidance({
      project: e02,
      discreteState: { wires: [], mainPowerEnergized: false },
      constructionMode: 'strict',
      electricalEntryMode: 'guided',
    })
    expect(ev2.powerTotalCount).toBe(12)
    expect(ev2.controlTotalCount).toBe(4)
    const pwrStep = ev2.steps.find((s) => s.id === 'el_power_wiring')
    expect(pwrStep?.detail).toContain('无热继电器')
    expect(pwrStep?.detail).not.toContain('KM → FR → M1')
  })

  it('UX-Eval #2: PLC guided coding stays 0/4 with warning when demo runs while student draft has 0/4 blanks & 4 errors', () => {
    const { project } = buildProjectFromStandardLab('E-01', { includeReferenceWires: false })
    const a03Proj = { ...project, sceneId: 'A-03', name: '十字路口交通灯控制实训', wiringMode: 'SOFT_IO_MAPPING' as const }
    const ev = evaluateWorkbenchGuidance({
      project: a03Proj,
      discreteState: {
        automationSummary: {
          sceneId: 'A-03',
          builtinPlcRunning: true,
          anyMotionOrActive: true,
          alarmCount: 0,
          firstAlarmMessage: null,
        },
        builtinPlcProgramSource: 'demo',
      },
      plcCodingStatus: {
        mode: 'guided',
        blanksFilled: 0,
        blanksTotal: 4,
        compileStatus: 'error',
        errorCount: 4,
        downloadedSynced: false,
        selfCheckPassed: false,
      },
      constructionMode: 'strict',
    })
    expect(ev.completedCount).toBe(0)
    expect(ev.totalCount).toBe(4)
    expect(ev.heroAction.tone).toBe('warn')
    expect(ev.heroAction.title).toContain('标准示范')
  })

  it('UX-Eval #4: mid-wiring tightening does NOT jump 1/5 -> 2/5 -> 1/5; source-only L1-N check with QF1 open does NOT jump to 3/5', () => {
    const { project: e01 } = buildProjectFromStandardLab('E-01', { includeReferenceWires: true })
    const oneTight = [{ ...e01.wires[0]!, screwTightened: true }]
    const twoOneLoose = [oneTight[0]!, { ...e01.wires[1]!, screwTightened: false }]
    const ev1 = evaluateWorkbenchGuidance({
      project: { ...e01, wires: oneTight },
      discreteState: { wires: oneTight, mainPowerEnergized: false },
      constructionMode: 'strict',
    })
    const ev2 = evaluateWorkbenchGuidance({
      project: { ...e01, wires: twoOneLoose },
      discreteState: { wires: twoOneLoose, mainPowerEnergized: false },
      constructionMode: 'strict',
    })
    expect(ev1.completedCount).toBe(1)
    expect(ev1.steps.find((s) => s.id === 'el_tighten_screws')?.status).toBe('pending')
    expect(ev2.completedCount).toBe(1)

    // Troubleshooting with QF1 open, measuring only PWR:L1-N = 220V -> stays 0/5, guides power-on observation
    const evFault = evaluateWorkbenchGuidance({
      project: e01,
      discreteState: {
        wires: e01.wires,
        mainPowerEnergized: false,
        audit: {
          hasActiveAssessment: true,
          totalFaultCount: 1,
          remainingFaultCount: 1,
          allFaultsCleared: false,
          hasEffectiveRepair: false,
          hasPostRepairMeasurement: false,
          liveSafetyViolationCount: 0,
          multimeterFuseBlown: false,
          hasPostEditMeasurement: false,
          examMode: 'practice',
          examLocked: false,
          canSubmitTicket: true,
          canInjectPracticeFault: true,
        },
      },
      constructionMode: 'strict',
      sourceOnlyMeasuredOnce: true,
      suspectBranchMeasuredOnce: false,
      faultObservedWithPower: false,
      schematicOpenedOnce: false,
    })
    expect(evFault.completedCount).toBe(0)
    expect(evFault.heroAction.title).toContain('合闸观察故障现象')
  })

  it('UX-Eval #5: when QF1 is open but bench upstream supply is live and next wire touches PWR:L2, hero asks to cut bench supply', () => {
    const { project: e01 } = buildProjectFromStandardLab('E-01', { includeReferenceWires: false })
    const ev = evaluateWorkbenchGuidance({
      project: e01,
      discreteState: {
        wires: [],
        benchSupplyOn: true,
        upstreamSupplyLive: true,
        mainPowerEnergized: false,
      },
      constructionMode: 'strict',
      electricalEntryMode: 'guided',
    })
    expect(ev.heroAction.kind).toBe('bench_power_off')
    expect(ev.heroAction.title).toBe('QF1 已分闸，进线侧仍带电')
    expect(ev.heroAction.ctaLabel).toBe('切断实训台总电源')
  })
})
