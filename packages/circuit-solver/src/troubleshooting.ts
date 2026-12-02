import type { FaultDecorator } from '@plc-sim/core'
import { CircuitSimulationEngine } from './mna-engine'
import type {
  CircuitDeviceSpec,
  CircuitSolveInput,
  CircuitSolveOutput,
  ICircuitSolver,
  TroubleshootingScoreReport,
  TroubleshootingSubmission,
} from './types'

const MISREPLACED_PENALTY_POINTS = 10
const SAFETY_VIOLATION_PENALTY_POINTS = 20

/**
 * Grades a student's troubleshooting ticket per F-305:
 * Wrong/duplicate diagnoses cost 10 points each, in addition to audited extra replacements
 * and live safety violations. Verification and audit counts come from SimKernel, not the UI.
 */
export function gradeTroubleshootingTicket(
  actualFaults: readonly FaultDecorator[],
  submission: TroubleshootingSubmission,
): TroubleshootingScoreReport {
  const totalFaults = actualFaults.length
  const matchedIds = new Set<string>()
  let wrongDiagnosisCount = 0
  for (const diag of submission.diagnoses) {
    const actual = actualFaults.find(
      (fault) => !matchedIds.has(fault.id) && fault.targetId === diag.targetId && fault.kind === diag.kind,
    )
    if (actual) {
      matchedIds.add(actual.id)
    } else {
      // Blanket selection and repeated guesses must not retain a perfect score.
      wrongDiagnosisCount += 1
    }
  }

  const hitCount = matchedIds.size
  // Never award 100 points when no assessment faults are loaded (e.g. locked encrypted pack or empty practice).
  if (totalFaults === 0) {
    const misreplacedPenalty =
      (wrongDiagnosisCount + Math.max(0, submission.misreplacedHealthyCount)) * MISREPLACED_PENALTY_POINTS
    const safetyViolationPenalty =
      Math.max(0, submission.liveSafetyViolationCount) * SAFETY_VIOLATION_PENALTY_POINTS
    return {
      score: 0,
      hitCount: 0,
      totalFaults: 0,
      hitRate: 0,
      misreplacedPenalty,
      safetyViolationPenalty,
      passed: false,
    }
  }

  const hitRate = hitCount / totalFaults
  const basePoints = Math.round(hitRate * (submission.circuitVerifiedHealthy ? 100 : 80))
  const misreplacedPenalty =
    (wrongDiagnosisCount + Math.max(0, submission.misreplacedHealthyCount)) * MISREPLACED_PENALTY_POINTS
  const safetyViolationPenalty =
    Math.max(0, submission.liveSafetyViolationCount) * SAFETY_VIOLATION_PENALTY_POINTS
  const score = Math.max(0, Math.min(100, basePoints - misreplacedPenalty - safetyViolationPenalty))

  return {
    score,
    hitCount,
    totalFaults,
    hitRate,
    misreplacedPenalty,
    safetyViolationPenalty,
    passed: score >= 60 && submission.circuitVerifiedHealthy,
  }
}

/**
 * Stateless/stateful ICircuitSolver adapter backed by `CircuitSimulationEngine`.
 */
export class PhasorDcMnaSolver implements ICircuitSolver {
  private readonly engine: CircuitSimulationEngine
  private readonly mainBreakerId: string

  constructor(devices: readonly CircuitDeviceSpec[], mainBreakerId = 'qf1') {
    this.mainBreakerId = mainBreakerId
    this.engine = new CircuitSimulationEngine({ devices, wires: [] })
  }

  getEngine(): CircuitSimulationEngine {
    return this.engine
  }

  solve(input: CircuitSolveInput): CircuitSolveOutput {
    if (input.constructionMode) {
      this.engine.setConstructionMode(input.constructionMode)
    }
    this.engine.setWires(input.wires)
    this.engine.setFaults(input.faults)
    this.engine.setBreakerClosed(this.mainBreakerId, input.mainBreakerClosed)
    const snap = this.engine.step(input.dtSeconds)
    return {
      energizedNodeIds: snap.energizedNodeIds,
      solverTimeUs: snap.solverTimeUs,
      shortCircuitDetected: snap.shortCircuitDetected,
    }
  }
}
