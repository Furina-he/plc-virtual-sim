import type { FaultDecorator, WireInstance } from '@plc-sim/core'

export interface Complex {
  readonly re: number
  readonly im: number
}

/**
 * Numerical stability axioms from ADR-000 R-04 / ADR-003:
 * - G_min = 1e-12 S leakage conductance to ground prevents singular matrices on floating nodes.
 * - Norton source internal impedance prevents singular ideal voltage loops.
 */
export const G_MIN_LEAKAGE_S = 1e-12
export const DEFAULT_SOURCE_IMPEDANCE_OHM: Complex = { re: 0.02, im: 0.01 }

export interface CircuitSolveInput {
  readonly wires: readonly WireInstance[]
  readonly faults: readonly FaultDecorator[]
  readonly mainBreakerClosed: boolean
  readonly dtSeconds: number
}

export interface CircuitSolveOutput {
  readonly energizedNodeIds: readonly string[]
  readonly solverTimeUs: number
  readonly shortCircuitDetected: boolean
}

export interface ICircuitSolver {
  solve(input: CircuitSolveInput): CircuitSolveOutput
}
