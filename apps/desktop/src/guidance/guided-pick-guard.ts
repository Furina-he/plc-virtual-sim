import type { WorkbenchElectricalTool } from '@plc-sim/core'
import type { HeroActionKind } from './guidance-engine'
import type { ElectricalEntryMode } from '../store/workbench-store'

export interface GuidedContextPickGuardInput {
  readonly isAutomationScene: boolean
  readonly electricalEntryMode: ElectricalEntryMode
  readonly heroActionKind: HeroActionKind | null
  readonly activeTool: WorkbenchElectricalTool
  readonly holdingProbe: boolean
  readonly isDragging: boolean
  readonly isAssessmentOrExam: boolean
}

/**
 * Step-aware contextual terminal picking (`feature-workbench-and-tools.md` F-201 / P7b):
 *
 * When the student is in guided wiring mode (`electricalEntryMode === 'guided'`) and the
 * left-dock single hero action is a wiring step (`heroActionKind === 'wire'`), clicking any
 * terminal under the `select` tool directly begins wiring (same behavior as `wire` tool)
 * WITHOUT switching the global active tool or firing a Toast.
 *
 * Strictly suppressed when holding multimeter probes, dragging, in automation scenes,
 * or during any troubleshooting assessment / exam mode.
 */
export function shouldTriggerGuidedContextWiringPick(
  input: GuidedContextPickGuardInput,
): boolean {
  if (input.isAutomationScene) return false
  if (input.electricalEntryMode !== 'guided') return false
  if (input.heroActionKind !== 'wire') return false
  if (input.activeTool !== 'select') return false
  if (input.holdingProbe) return false
  if (input.isDragging) return false
  if (input.isAssessmentOrExam) return false
  return true
}
