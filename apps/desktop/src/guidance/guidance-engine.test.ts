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
      lastRttUs: 0,
      p95RttUs: 0,
      missedCycles: 0,
      speedLocked1x: false,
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
})
