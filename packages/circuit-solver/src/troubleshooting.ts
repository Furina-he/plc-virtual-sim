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
 * Score = round(hitRate * 100) - misreplacedHealthyCount * 10 - liveSafetyViolationCount * 20
 * clamped to [0, 100]. Requires repaired circuit verification for full credit.
 */
export function gradeTroubleshootingTicket(
  actualFaults: readonly FaultDecorator[],
  submission: TroubleshootingSubmission,
): TroubleshootingScoreReport {
  const totalFaults = actualFaults.length
  if (totalFaults === 0) {
    const misreplacedPenalty =
      Math.max(0, submission.misreplacedHealthyCount) * MISREPLACED_PENALTY_POINTS
    const safetyViolationPenalty =
      Math.max(0, submission.liveSafetyViolationCount) * SAFETY_VIOLATION_PENALTY_POINTS
    const score = Math.max(0, 100 - misreplacedPenalty - safetyViolationPenalty)
    return {
      score,
      hitCount: 0,
      totalFaults: 0,
      hitRate: 1,
      misreplacedPenalty,
      safetyViolationPenalty,
      passed: score >= 60 && submission.circuitVerifiedHealthy,
    }
  }

  const matchedIds = new Set<string>()
  for (const diag of submission.diagnoses) {
    for (const actual of actualFaults) {
      if (
        !matchedIds.has(actual.id) &&
        actual.targetId === diag.targetId &&
        actual.kind === diag.kind
      ) {
        matchedIds.add(actual.id)
        break
      }
    }
  }

  const hitCount = matchedIds.size
  const hitRate = hitCount / totalFaults
  const basePoints = Math.round(hitRate * (submission.circuitVerifiedHealthy ? 100 : 80))
  const misreplacedPenalty =
    Math.max(0, submission.misreplacedHealthyCount) * MISREPLACED_PENALTY_POINTS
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
