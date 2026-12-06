import { create } from 'zustand'
import { temporal } from 'zundo'
import type {
  ElectricalRuleViolationCode,
  HmiProjectData,
  IoMappingEntry,
  MountedComponent,
  PlcProject,
  WireInstance,
} from '@plc-sim/core'
import { isBenchmarkAutomationSceneId } from '@plc-sim/sim-worker'
import { mountedComponentsToDeviceSpecs } from '../labs/lab-layouts'
import type { SimWorkerClient } from '../worker/sim-client'

/**
 * Editable topology slice managed by `zundo` (`Ctrl+Z / Ctrl+Y`).
 *
 * Security & Safety Invariant (ADR-006 / R5b):
 * - ONLY tracks user-editable topology (`components`, `wires`, `ioMappings`, `hmiProject`).
 * - NEVER stores or mutates kernel-owned exam answers, exam locks, or safety violation counters.
 * - Electrical undo/redo ALWAYS reconciles through `SimWorkerClient.syncEditableTopology` so
 *   live-power safety interlocks (`live_wiring_forbidden`) are strictly enforced.
 */
export type EditableEntryMode = 'guided' | 'autonomous' | 'demo' | 'troubleshoot'

export interface EditableTopologySnapshot {
  readonly components: readonly MountedComponent[]
  readonly wires: readonly WireInstance[]
  readonly ioMappings: readonly IoMappingEntry[]
  readonly hmiProject?: HmiProjectData
  readonly electricalEntryMode?: EditableEntryMode
}

interface TopologyHistoryState extends EditableTopologySnapshot {
  readonly sessionKey: string
  setTopology(next: EditableTopologySnapshot): void
  resetSession(sessionKey: string, initial: EditableTopologySnapshot): void
}

function cloneTopology(src: EditableTopologySnapshot): EditableTopologySnapshot {
  return {
    components: src.components.map((c) => ({
      ...c,
      position: [c.position[0], c.position[1], c.position[2]],
      parameters: c.parameters ? { ...c.parameters } : {},
    })),
    wires: src.wires.map((w) => ({
      ...w,
      waypoints: w.waypoints.map((pt) => [pt[0], pt[1], pt[2]]),
      ...(w.bendOffset
        ? { bendOffset: [w.bendOffset[0], w.bendOffset[1], w.bendOffset[2]] as [number, number, number] }
        : {}),
    })),
    ioMappings: src.ioMappings.map((m) => ({ ...m })),
    hmiProject: src.hmiProject
      ? (JSON.parse(JSON.stringify(src.hmiProject)) as HmiProjectData)
      : undefined,
    ...(src.electricalEntryMode ? { electricalEntryMode: src.electricalEntryMode } : {}),
  }
}

export function extractEditableTopology(
  project: PlcProject,
  electricalEntryMode?: EditableEntryMode,
): EditableTopologySnapshot {
  return cloneTopology({
    components: project.components,
    wires: project.wires,
    ioMappings: project.ioMappings,
    hmiProject: project.hmiProject,
    ...(electricalEntryMode ? { electricalEntryMode } : {}),
  })
}

function topologyEquals(a: EditableTopologySnapshot, b: EditableTopologySnapshot): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export const useTopologyHistoryStore = create<TopologyHistoryState>()(
  temporal(
    (set) => ({
      sessionKey: '',
      components: [],
      wires: [],
      ioMappings: [],
      hmiProject: undefined,
      electricalEntryMode: undefined,
      setTopology: (next) => set(cloneTopology(next)),
      resetSession: (sessionKey, initial) => set({ sessionKey, ...cloneTopology(initial) }),
    }),
    {
      limit: 60,
      partialize: (state): EditableTopologySnapshot => ({
        components: state.components,
        wires: state.wires,
        ioMappings: state.ioMappings,
        hmiProject: state.hmiProject,
        ...(state.electricalEntryMode ? { electricalEntryMode: state.electricalEntryMode } : {}),
      }),
      equality: (past, current) => topologyEquals(past, current),
    },
  ),
)

export function resetTopologyHistory(
  sessionKey: string,
  project: PlcProject,
  electricalEntryMode?: EditableEntryMode,
): void {
  const temporalApi = useTopologyHistoryStore.temporal.getState()
  temporalApi.pause()
  useTopologyHistoryStore
    .getState()
    .resetSession(sessionKey, extractEditableTopology(project, electricalEntryMode))
  temporalApi.clear()
  temporalApi.resume()
}

export function recordTopologyCheckpoint(
  project: PlcProject,
  electricalEntryMode?: EditableEntryMode,
): void {
  useTopologyHistoryStore
    .getState()
    .setTopology(extractEditableTopology(project, electricalEntryMode))
}

export function getTopologyHistoryCounts(): {
  readonly undoCount: number
  readonly redoCount: number
} {
  const { pastStates, futureStates } = useTopologyHistoryStore.temporal.getState()
  return {
    undoCount: pastStates.length,
    redoCount: futureStates.length,
  }
}

export type UndoRedoApplyResult =
  | {
      readonly ok: true
      readonly direction: 'undo' | 'redo'
      readonly restored: EditableTopologySnapshot
    }
  | {
      readonly ok: false
      readonly reason: 'empty_stack' | ElectricalRuleViolationCode | 'io_readonly_mode'
      readonly message: string
    }

/**
 * Executes an undo or redo step while strictly honoring `SimWorker` live-power
 * interlocks. If the kernel rejects the step (e.g. `live_wiring_forbidden` when
 * `QF1` is closed), the temporal stack cursor is immediately restored so no
 * divergence occurs between UI history and physics kernel state.
 */
export async function executeTopologyUndoRedo(params: {
  readonly direction: 'undo' | 'redo'
  readonly client: SimWorkerClient
  readonly currentProject: PlcProject
  readonly onApplyProject: (restored: EditableTopologySnapshot) => void
  readonly onSyncExternalHmiBindings?: (hmiProject: HmiProjectData | undefined) => Promise<void> | void
}): Promise<UndoRedoApplyResult> {
  const temporalApi = useTopologyHistoryStore.temporal.getState()
  if (params.direction === 'undo' && temporalApi.pastStates.length === 0) {
    return { ok: false, reason: 'empty_stack', message: '当前没有可撤销的操作。' }
  }
  if (params.direction === 'redo' && temporalApi.futureStates.length === 0) {
    return { ok: false, reason: 'empty_stack', message: '当前没有可重做的操作。' }
  }

  // Step the zundo temporal pointer tentatively
  if (params.direction === 'undo') {
    temporalApi.undo(1)
  } else {
    temporalApi.redo(1)
  }

  const candidate = cloneTopology(useTopologyHistoryStore.getState())
  const revertPointer = (): void => {
    const api = useTopologyHistoryStore.temporal.getState()
    if (params.direction === 'undo') {
      api.redo(1)
    } else {
      api.undo(1)
    }
  }

  const isAuto = isBenchmarkAutomationSceneId(params.currentProject.sceneId)
  if (isAuto) {
    if (params.currentProject.wiringMode === 'SOFT_IO_MAPPING') {
      const ioRes = await params.client.setAutomationIoMappings(candidate.ioMappings)
      if (!ioRes.ok) {
        revertPointer()
        return {
          ok: false,
          reason: 'io_readonly_mode',
          message: ioRes.error ?? '当前只读模式无法撤销 I/O 映射。',
        }
      }
    } else {
      await params.client.syncCabinetWiringTopology(candidate.wires, candidate.components)
    }
    if (params.onSyncExternalHmiBindings) {
      await params.onSyncExternalHmiBindings(candidate.hmiProject)
    }
    params.onApplyProject(candidate)
    return { ok: true, direction: params.direction, restored: candidate }
  }

  // Electrical lab / VFD-BENCH / FREE-CABINET: reconcile strictly through SimWorker safety gate
  const deviceSpecs = mountedComponentsToDeviceSpecs(candidate.components)
  const syncRes = await params.client.syncEditableTopology({
    devices: deviceSpecs,
    wires: candidate.wires,
  })
  if (!syncRes.ok) {
    revertPointer()
    return {
      ok: false,
      reason: syncRes.code,
      message: syncRes.message,
    }
  }

  const restored: EditableTopologySnapshot = {
    ...candidate,
    wires: syncRes.value.wires.map((w) => ({ ...w })),
  }
  params.onApplyProject(restored)
  return { ok: true, direction: params.direction, restored }
}
