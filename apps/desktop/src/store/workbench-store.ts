import { create } from 'zustand'
import {
  CURRENT_PLCPROJ_SCHEMA_VERSION,
  type PlcProject,
  type WiringMode,
} from '@plc-sim/core'
import {
  DEFAULT_CABINET_FOCUS_TARGET,
  FPS_EYE_HEIGHT_M,
  type CameraFrameState,
  type KeyboardFocusItem,
} from '@plc-sim/scene-3d'

export type AppSurface = 'launcher' | 'workbench'
export type RecordingStatus = 'idle' | 'recording' | 'paused' | 'finalizing'
export type RecordingPreset = '1080p30' | '720p24'

export interface InlineBannerNotice {
  readonly severity: 'ok' | 'partial' | 'error'
  readonly code: string
  readonly message: string
}

export interface WorkbenchStoreState {
  surface: AppSurface
  activeProject: PlcProject
  activeFilePath: string | null
  dirty: boolean
  leftPanelOpen: boolean
  rightPanelOpen: boolean
  cameraState: CameraFrameState
  focusedAnchor: KeyboardFocusItem | null
  pendingWireStart: KeyboardFocusItem | null
  recordingStatus: RecordingStatus
  recordingPreset: RecordingPreset
  micEnabled: boolean
  clickRippleEnabled: boolean
  recordingElapsedMs: number
  recordingBytes: number
  notice: InlineBannerNotice | null

  openScene(sceneId: string, name: string, wiringMode: WiringMode): void
  loadProject(project: PlcProject, filePath: string | null): void
  markSaved(filePath: string, project: PlcProject): void
  returnToLauncher(): void
  toggleLeftPanel(): void
  toggleRightPanel(): void
  setCameraState(state: CameraFrameState): void
  setKeyboardFocus(active: KeyboardFocusItem | null, pending: KeyboardFocusItem | null): void
  setRecordingStatus(status: RecordingStatus): void
  setRecordingPreset(preset: RecordingPreset): void
  toggleMic(): void
  toggleClickRipple(): void
  setRecordingProgress(elapsedMs: number, bytes: number): void
  setNotice(notice: InlineBannerNotice | null): void
}

function makeDefaultProject(
  sceneId = 'E-01',
  name = '三相异步电动机点动控制',
  wiringMode: WiringMode = 'FULL_CABINET_WIRING',
): PlcProject {
  return {
    schemaVersion: CURRENT_PLCPROJ_SCHEMA_VERSION,
    projectId: `proj-${sceneId.toLowerCase()}`,
    name,
    sceneId,
    wiringMode,
    driver: 'BUILTIN_IEC',
    components: [],
    wires: [],
    ioMappings: [],
    faults: [],
  }
}

const initialSurface: AppSurface =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('view') === 'workbench'
    ? 'workbench'
    : 'launcher'

export const useWorkbenchStore = create<WorkbenchStoreState>((set) => ({
  surface: initialSurface,
  activeProject: makeDefaultProject(),
  activeFilePath: null,
  dirty: false,
  leftPanelOpen: true,
  rightPanelOpen: true,
  cameraState: {
    mode: 'fps',
    focusedTargetId: null,
    position: [0, FPS_EYE_HEIGHT_M, 1.35],
    lookAt: [
      DEFAULT_CABINET_FOCUS_TARGET.lookAt[0],
      DEFAULT_CABINET_FOCUS_TARGET.lookAt[1],
      DEFAULT_CABINET_FOCUS_TARGET.lookAt[2],
    ],
    yaw: 0,
    pitch: -0.06,
    transitioning: false,
    transitionProgress: 1,
  },
  focusedAnchor: null,
  pendingWireStart: null,
  recordingStatus: 'idle',
  recordingPreset: '1080p30',
  micEnabled: false,
  clickRippleEnabled: true,
  recordingElapsedMs: 0,
  recordingBytes: 0,
  notice: null,

  openScene: (sceneId, name, wiringMode) =>
    set({
      surface: 'workbench',
      activeProject: makeDefaultProject(sceneId, name, wiringMode),
      activeFilePath: null,
      dirty: false,
      notice: null,
    }),

  loadProject: (project, filePath) =>
    set({
      surface: 'workbench',
      activeProject: project,
      activeFilePath: filePath,
      dirty: false,
      notice: {
        severity: 'ok',
        code: 'project_loaded',
        message: `已加载工程「${project.name}」（schema v${project.schemaVersion}）`,
      },
    }),

  markSaved: (filePath, project) =>
    set({
      activeFilePath: filePath,
      activeProject: project,
      dirty: false,
      notice: {
        severity: 'ok',
        code: 'project_saved',
        message: `工程已保存至 ${filePath}`,
      },
    }),

  returnToLauncher: () => set({ surface: 'launcher', notice: null }),
  toggleLeftPanel: () => set((s) => ({ leftPanelOpen: !s.leftPanelOpen })),
  toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),
  setCameraState: (cameraState) => set({ cameraState }),
  setKeyboardFocus: (focusedAnchor, pendingWireStart) => set({ focusedAnchor, pendingWireStart }),
  setRecordingStatus: (recordingStatus) => set({ recordingStatus }),
  setRecordingPreset: (recordingPreset) => set({ recordingPreset }),
  toggleMic: () => set((s) => ({ micEnabled: !s.micEnabled })),
  toggleClickRipple: () => set((s) => ({ clickRippleEnabled: !s.clickRippleEnabled })),
  setRecordingProgress: (recordingElapsedMs, recordingBytes) =>
    set({ recordingElapsedMs, recordingBytes }),
  setNotice: (notice) => set({ notice }),
}))
