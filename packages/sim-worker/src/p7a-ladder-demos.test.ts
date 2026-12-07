import { describe, expect, it } from 'vitest'
import { UpiSeqLockBuffer } from '@plc-sim/core'
import { readLadder, elementAt, isBranch, diagnostics as checkDiagnostics } from '@plc-sim/plc-runtime'
import {
  GUIDED_LADDER_TEMPLATES,
  PLC_EDITOR_OPEN_SCENE_IDS,
  PLC_EDITOR_PHASE2_SCENE_IDS,
  type PlcEditorOpenSceneId,
} from '../../training-packs/src/index'
import {
  AutomationSceneCoordinator,
  BENCHMARK_AUTOMATION_SCENE_IDS,
  DEMO_LADDER_PROGRAMS,
  auditLadderElementsAgainstV1Palette,
  compileAndDiagnoseLadder,
  deriveGuidedLadderSource,
  extractDeclaredVarTypes,
  getBenchmarkSceneDefinition,
  runLadderSelfCheck,
  type BenchmarkAutomationSceneId,
} from './index'
import { LEGACY_ST_DEMO_SOURCES } from './automation/__fixtures__/legacy-st-demos'

function runProgramForCycles(params: {
  readonly sceneId: BenchmarkAutomationSceneId
  readonly source: string
  readonly brand: 'SIEMENS' | 'MITSUBISHI'
  readonly maxSteps?: number
}) {
  const upi = new UpiSeqLockBuffer()
  const coord = new AutomationSceneCoordinator(upi)
  coord.loadScene(params.sceneId, {
    brand: params.brand,
    targetProfile: 'SIMULATOR',
    wiringMode: 'SOFT_IO_MAPPING',
    autoStartBuiltinDemo: false,
  })
  const loaded = coord.loadCustomStSource(params.source)
  expect(loaded.ok, `${params.sceneId} (${params.brand}) load error`).toBe(true)
  coord.setBuiltinPlcRunning(true)

  const maxSteps = params.maxSteps ?? 2600
  let snap = coord.step(0.01, 1, false)!
  for (let tick = 2; tick <= maxSteps; tick++) {
    snap = coord.step(0.01, tick, false)!
  }
  return snap
}

describe('P7a Ladder Demos, Element Whitelist, Guided Templates & Self-Check (AC-1, AC-2, AC-6)', () => {
  it('AC-1: all 20 benchmark demos use pure LADDER ... END_LADDER without ST state-machine wrappers', () => {
    expect(BENCHMARK_AUTOMATION_SCENE_IDS).toHaveLength(20)
    for (const sceneId of BENCHMARK_AUTOMATION_SCENE_IDS) {
      const def = getBenchmarkSceneDefinition(sceneId)!
      const src = def.demoStSource
      expect(src).toBe(DEMO_LADDER_PROGRAMS[sceneId])
      expect(src).toContain('LADDER')
      expect(src).toContain('END_LADDER')
      // Ensure zero ST state-machine keywords outside LADDER
      expect(src).not.toMatch(/\bCASE\b\s+\w+\s+\bOF\b/i)
      expect(src).not.toMatch(/\bEND_IF\b/i)

      const compile = compileAndDiagnoseLadder(src)
      expect(compile.ok, `${sceneId} compile errors: ${JSON.stringify(compile.diagnostics)}`).toBe(
        true,
      )
      expect(
        compile.doubleCoilOperands,
        `${sceneId} double coils: ${JSON.stringify(compile.doubleCoilOperands)}`,
      ).toHaveLength(0)
      expect(compile.rungCount).toBeGreaterThanOrEqual(4)
    }
  })

  it.each(BENCHMARK_AUTOMATION_SCENE_IDS)(
    'AC-1: %s LD demo achieves >= ST baseline cycles with 0 safety alarms on BOTH SIEMENS & MITSUBISHI',
    (sceneId) => {
      const ldSource = DEMO_LADDER_PROGRAMS[sceneId]
      const stSource = LEGACY_ST_DEMO_SOURCES[sceneId]
      for (const brand of ['SIEMENS', 'MITSUBISHI'] as const) {
        const ldSnap = runProgramForCycles({ sceneId, source: ldSource, brand, maxSteps: 2200 })
        const stSnap = runProgramForCycles({ sceneId, source: stSource, brand, maxSteps: 2200 })

        expect(
          ldSnap.metrics.completedCycles,
          `${sceneId} (${brand}) LD cycles=${ldSnap.metrics.completedCycles} vs ST=${stSnap.metrics.completedCycles}`,
        ).toBeGreaterThanOrEqual(Math.max(1, stSnap.metrics.completedCycles))
        expect(
          ldSnap.safety.totalTriggeredCount,
          `${sceneId} (${brand}) LD safety alarms: ${JSON.stringify(ldSnap.safety.activeAlarms)}`,
        ).toBe(0)
      }
    },
  )

  it.each(PLC_EDITOR_OPEN_SCENE_IDS)(
    'AC-2: open scene %s LD demo uses strictly the v1 palette element whitelist',
    (sceneId) => {
      const violations = auditLadderElementsAgainstV1Palette(DEMO_LADDER_PROGRAMS[sceneId])
      expect(violations, `${sceneId} whitelist violations: ${JSON.stringify(violations)}`).toEqual(
        [],
      )
    },
  )

  it('Phase-2 scenes (A-09, A-10, A-14, A-15) parse cleanly into read-only ladder routines', () => {
    expect(PLC_EDITOR_PHASE2_SCENE_IDS).toEqual(['A-09', 'A-10', 'A-14', 'A-15'])
    for (const sceneId of PLC_EDITOR_PHASE2_SCENE_IDS) {
      const src = DEMO_LADDER_PROGRAMS[sceneId]
      const checked = checkDiagnostics(src)
      expect(checked).toEqual([])
      const routines = readLadder(src, checked)
      expect(routines).toHaveLength(1)
      expect(routines[0]!.rungs.length).toBeGreaterThanOrEqual(10)
    }
  })

  it.each(PLC_EDITOR_OPEN_SCENE_IDS)(
    'Guided template for %s points to exact matching demo elements, blanks cleanly, and fails self-check until completed',
    (sceneId: PlcEditorOpenSceneId) => {
      const demo = DEMO_LADDER_PROGRAMS[sceneId]
      const blanks = GUIDED_LADDER_TEMPLATES[sceneId]
      expect(blanks.length).toBeGreaterThanOrEqual(3)

      const routines = readLadder(demo, checkDiagnostics(demo))
      expect(routines).toHaveLength(1)
      const rungs = routines[0]!.rungs
      const varTypes = extractDeclaredVarTypes(demo)

      for (const blank of blanks) {
        const el = elementAt(rungs, { rung: blank.rungIndex, trail: [...blank.trail] })
        expect(
          el && !isBranch(el),
          `${sceneId} blank "${blank.id}" at rung ${blank.rungIndex} trail [${blank.trail.join(',')}] missing`,
        ).toBe(true)
        if (!el || isBranch(el)) continue
        expect(el.type, `${sceneId} blank "${blank.id}" kind mismatch`).toBe(blank.expectedKind)
        if (blank.expectedMode && (el.type === 'contact' || el.type === 'coil')) {
          expect(el.mode, `${sceneId} blank "${blank.id}" mode mismatch`).toBe(blank.expectedMode)
        }
        if (blank.expectedBoxType && el.type === 'box') {
          const actualType = (
            el.resolved?.type ??
            (el.func ? el.head : varTypes.get(el.head.toUpperCase()) ?? el.head)
          ).toUpperCase()
          expect(actualType, `${sceneId} blank "${blank.id}" box type mismatch`).toBe(
            blank.expectedBoxType.toUpperCase(),
          )
        }
        if (blank.blankPinName && el.type === 'box') {
          const pin = el.pins.find(
            (p) => p.name.toUpperCase() === blank.blankPinName!.toUpperCase(),
          )
          expect(pin, `${sceneId} blank "${blank.id}" pin ${blank.blankPinName} missing`).toBeTruthy()
        }
      }

      // Derive guided template with `?` blanks: must stay structurally readable and fail self-check
      const guidedSource = deriveGuidedLadderSource(demo, blanks)
      expect(guidedSource).toContain('?')
      const guidedRoutines = readLadder(guidedSource)
      expect(guidedRoutines).toHaveLength(1)
      expect(guidedRoutines[0]!.unreadable).toEqual([])

      const guidedCompile = compileAndDiagnoseLadder(guidedSource)
      expect(guidedCompile.ok).toBe(false)
      expect(guidedCompile.diagnostics.some((d) => d.code === 'blank_operand')).toBe(true)

      const failCheck = runLadderSelfCheck({ sceneId, source: guidedSource })
      expect(failCheck.passed).toBe(false)
      expect(failCheck.summary).not.toContain('btn_start')
      expect(failCheck.summary).not.toContain('motor_m4')
    },
  )

  it('AC-6: A-06 self-check passes when all guided blanks are filled correctly, fails on wrong logic without leaking reference answer', () => {
    const passRes = runLadderSelfCheck({
      sceneId: 'A-06',
      source: DEMO_LADDER_PROGRAMS['A-06'],
      brand: 'SIEMENS',
    })
    expect(passRes.passed).toBe(true)
    expect(passRes.status).toBe('passed')
    expect(passRes.completedCycles).toBeGreaterThanOrEqual(1)

    // Wrong logic: compiled cleanly but drives feeder_run immediately with M4 off -> fails without revealing solution
    const wrongSource = DEMO_LADDER_PROGRAMS['A-06'].replace(
      '|t_m4_off.Q| (motor_m4);',
      '|btn_stop| (motor_m4);',
    )
    const failRes = runLadderSelfCheck({
      sceneId: 'A-06',
      source: wrongSource,
      brand: 'SIEMENS',
    })
    expect(failRes.passed).toBe(false)
    expect(['incomplete_cycle', 'safety_alarm']).toContain(failRes.status)
    expect(failRes.summary).not.toContain('t_m4_off')
  })

  it('diagnoses undefined operands and double-coil warnings with Chinese rung/element locations', () => {
    const src = `
PROGRAM Main
VAR_INPUT
  btn_start : BOOL;
END_VAR
VAR_OUTPUT
  seg_a : BOOL;
END_VAR
LADDER
  (* 网络一 *)
  |btn_start| (seg_a);
  (* 网络二 *)
  |unknown_flag| (seg_a);
END_LADDER
END_PROGRAM
`.trim()
    const diag = compileAndDiagnoseLadder(src)
    expect(diag.ok).toBe(false)
    expect(diag.doubleCoilOperands).toContain('seg_a')
    expect(diag.diagnostics.some((d) => d.code === 'double_coil' && d.severity === 'warning')).toBe(
      true,
    )
    expect(
      diag.diagnostics.some(
        (d) =>
          d.code === 'undefined_operand' &&
          d.rungIndex === 1 &&
          d.message.includes('[网络 2'),
      ),
    ).toBe(true)
  })
})
