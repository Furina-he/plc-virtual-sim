import { useEffect } from 'react'
import type { TrainingRoomViewportHandle } from '@plc-sim/scene-3d'
import {
  useModalHotkeyIsolation,
  useScopedHotkey,
  WORKBENCH_HOTKEY_MAP,
} from '@/lib/hotkeys'
import type { ActiveWorkbenchTool } from '@/store/workbench-store'
import type { CameraPresetId } from './WorkbenchBottomBar'

export interface UseWorkbenchHotkeysOptions {
  readonly anyModalOpen: boolean
  readonly isAutomationScene: boolean
  readonly isSoftIoAutomationMode: boolean
  readonly isFpsRoam: boolean
  readonly viewportRef: React.RefObject<TrainingRoomViewportHandle | null>
  readonly onUndo: () => void
  readonly onRedo: () => void
  readonly onSelectTool: (tool: ActiveWorkbenchTool) => void
  readonly onOpenMeterTab: () => void
  readonly onSelectCameraPreset: (preset: CameraPresetId) => void
  readonly onEscapeWorkbench: () => void
}

/**
 * Central scoped hotkey registry for the Workbench (`DESIGN.md` Principle 7).
 *
 * - Isolates `workbench-3d` shortcuts AND Three.js viewport key listener whenever any
 *   shadcn Dialog / AlertDialog / CommandPalette is open, eliminating Escape penetration.
 */
export function useWorkbenchHotkeys(opts: UseWorkbenchHotkeysOptions): void {
  useModalHotkeyIsolation(opts.anyModalOpen)

  useEffect(() => {
    if (opts.anyModalOpen) {
      opts.viewportRef.current?.setKeyboardEnabled?.(false)
      return
    }
    // Defer re-enabling the Three.js window keydown listener to the next macrotask so
    // an Escape keypress closing a Radix Dialog cannot also bubble to `window` and exit focus.
    const timer = window.setTimeout(() => {
      opts.viewportRef.current?.setKeyboardEnabled?.(true)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [opts.anyModalOpen, opts.viewportRef])

  // Undo / Redo (global when not typing in form fields and no modal is open)
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.undo.keys,
    'workbench-3d',
    () => opts.onUndo(),
    { enabled: !opts.anyModalOpen },
    [opts.onUndo, opts.anyModalOpen],
  )

  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.redo.keys,
    'workbench-3d',
    () => opts.onRedo(),
    { enabled: !opts.anyModalOpen },
    [opts.onRedo, opts.anyModalOpen],
  )

  // Electrical single-key tool shortcuts (V/W/S/X/T) — MUST yield to WASD movement during FPS roam
  const electricalToolsEnabled =
    !opts.anyModalOpen && !opts.isSoftIoAutomationMode && !opts.isFpsRoam
  const meterShortcutEnabled = !opts.anyModalOpen && !opts.isSoftIoAutomationMode

  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.toolSelect.keys,
    'workbench-3d',
    () => opts.onSelectTool('select'),
    { enabled: electricalToolsEnabled },
    [opts.onSelectTool, electricalToolsEnabled],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.toolWire.keys,
    'workbench-3d',
    () => opts.onSelectTool('wire'),
    { enabled: electricalToolsEnabled },
    [opts.onSelectTool, electricalToolsEnabled],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.toolScrewdriver.keys,
    'workbench-3d',
    () => opts.onSelectTool('screwdriver'),
    { enabled: electricalToolsEnabled },
    [opts.onSelectTool, electricalToolsEnabled],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.toolCutter.keys,
    'workbench-3d',
    () => opts.onSelectTool('cutter'),
    { enabled: electricalToolsEnabled },
    [opts.onSelectTool, electricalToolsEnabled],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.toolProbe.keys,
    'workbench-3d',
    () => opts.onSelectTool('probe'),
    { enabled: electricalToolsEnabled },
    [opts.onSelectTool, electricalToolsEnabled],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.openMeter.keys,
    'workbench-3d',
    () => opts.onOpenMeterTab(),
    { enabled: meterShortcutEnabled },
    [opts.onOpenMeterTab, meterShortcutEnabled],
  )

  // Camera presets (1/2/3/4)
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.cameraCabinet.keys,
    'workbench-3d',
    () => opts.onSelectCameraPreset(opts.isAutomationScene ? 'island' : 'cabinet'),
    { enabled: !opts.anyModalOpen },
    [opts.onSelectCameraPreset, opts.isAutomationScene, opts.anyModalOpen],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.cameraMotor.keys,
    'workbench-3d',
    () => opts.onSelectCameraPreset(opts.isAutomationScene ? 'top' : 'motor'),
    { enabled: !opts.anyModalOpen },
    [opts.onSelectCameraPreset, opts.isAutomationScene, opts.anyModalOpen],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.cameraIsland.keys,
    'workbench-3d',
    () => opts.onSelectCameraPreset(opts.isAutomationScene ? 'overview' : 'island'),
    { enabled: !opts.anyModalOpen },
    [opts.onSelectCameraPreset, opts.isAutomationScene, opts.anyModalOpen],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.cameraRoam.keys,
    'workbench-3d',
    () => opts.onSelectCameraPreset('fps'),
    { enabled: !opts.anyModalOpen },
    [opts.onSelectCameraPreset, opts.anyModalOpen],
  )

  // Escape in workbench-3d scope ONLY (cancels pending wire start / overlays; never fires while modal is open)
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.exitFocusOrCancel.keys,
    'workbench-3d',
    (evt) => {
      evt.preventDefault()
      opts.onEscapeWorkbench()
    },
    {
      enabled: !opts.anyModalOpen,
      ignoreEventWhen: (evt) =>
        evt.defaultPrevented ||
        Boolean(document.querySelector('[role="dialog"], [role="alertdialog"]')),
    },
    [opts.onEscapeWorkbench, opts.anyModalOpen],
  )
}
