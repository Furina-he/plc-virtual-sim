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
  type ViewportTheme,
} from '@plc-sim/scene-3d'
import { ELECTRICAL_LABS } from '@plc-sim/training-packs'

export type AppSurface = 'launcher' | 'workbench'
export type RecordingStatus = 'idle' | 'recording' | 'paused' | 'finalizing'
export type RecordingPreset = '1080p30' | '720p24'
export type WorkbenchDrawerTab = 'task' | 'meter' | 'fault' | 'pedia' | 'plc'
export type ActiveWorkbenchTool = 'select' | 'wire' | 'screwdriver' | 'cutter' | 'probe'
export type WirePhaseCode = 'L1' | 'L2' | 'L3' | 'N' | 'PE'
export type ConstructionMode = 'strict' | 'fast'
export type MultimeterRange = 'VAC' | 'VDC' | 'OHM' | 'CONT'

export interface InlineBannerNotice {
  readonly severity: 'ok' | 'partial' | 'error'
  readonly code: string
  readonly message: string
}

export interface WorkbenchStoreState {
  surface: AppSurface
  theme: ViewportTheme
  activeProject: PlcProject
  activeFilePath: string | null
  dirty: boolean
  drawerOpen: boolean
  drawerTab: WorkbenchDrawerTab
  activeTool: ActiveWorkbenchTool
  wirePhase: WirePhaseCode
  constructionMode: ConstructionMode
  meterRange: MultimeterRange
  cameraState: CameraFrameState
  terminals: readonly KeyboardFocusItem[]
  focusedAnchor: KeyboardFocusItem | null
  pendingWireStart: KeyboardFocusItem | null
  recordingStatus: RecordingStatus
  recordingPreset: RecordingPreset
  micEnabled: boolean
  clickRippleEnabled: boolean
  recordingElapsedMs: number
  recordingBytes: number
  notice: InlineBannerNotice | null

  setTheme(theme: ViewportTheme): void
  toggleTheme(): void
  openScene(sceneId: string, name: string, wiringMode: WiringMode): void
  loadProject(project: PlcProject, filePath: string | null): void
  markSaved(filePath: string, project: PlcProject): void
  returnToLauncher(): void
  setDrawerOpen(open: boolean): void
  toggleDrawer(): void
  openDrawerTab(tab: WorkbenchDrawerTab): void
  setActiveTool(tool: ActiveWorkbenchTool): void
  setWirePhase(phase: WirePhaseCode): void
  setConstructionMode(mode: ConstructionMode): void
  setMeterRange(range: MultimeterRange): void
  setCameraState(state: CameraFrameState): void
  setTerminals(items: readonly KeyboardFocusItem[]): void
  setKeyboardFocus(active: KeyboardFocusItem | null, pending: KeyboardFocusItem | null): void
  setRecordingStatus(status: RecordingStatus): void
  setRecordingPreset(preset: RecordingPreset): void
  toggleMic(): void
  toggleClickRipple(): void
  setRecordingProgress(elapsedMs: number, bytes: number): void
  setNotice(notice: InlineBannerNotice | null): void
}

const DEFAULT_LAB = ELECTRICAL_LABS[0]!

function makeDefaultProject(
  sceneId: string = DEFAULT_LAB.id,
  name: string = DEFAULT_LAB.title,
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

function resolveInitialParams(): {
  surface: AppSurface
  theme: ViewportTheme
  drawerOpen: boolean
  drawerTab: WorkbenchDrawerTab
} {
  if (typeof window === 'undefined') {
    return { surface: 'launcher', theme: 'light', drawerOpen: true, drawerTab: 'task' }
  }
  const params = new URLSearchParams(window.location.search)
  const surface: AppSurface = params.get('view') === 'workbench' ? 'workbench' : 'launcher'

  let theme: ViewportTheme = 'light'
  const queryTheme = params.get('theme')
  if (queryTheme === 'dark' || queryTheme === 'light') {
    theme = queryTheme
  } else {
    try {
      const saved = window.localStorage.getItem('plc-sim-theme')
      if (saved === 'dark' || saved === 'light') {
        theme = saved
      }
    } catch {
      theme = 'light'
    }
  }

  const queryDrawer = params.get('drawer')
  const validTabs: readonly WorkbenchDrawerTab[] = ['task', 'meter', 'fault', 'pedia', 'plc']
  const drawerOpen = queryDrawer === 'closed' ? false : true
  const drawerTab: WorkbenchDrawerTab =
    queryDrawer && validTabs.includes(queryDrawer as WorkbenchDrawerTab)
      ? (queryDrawer as WorkbenchDrawerTab)
      : 'task'

  return { surface, theme, drawerOpen, drawerTab }
}

const boot = resolveInitialParams()

export const useWorkbenchStore = create<WorkbenchStoreState>((set) => ({
  surface: boot.surface,
  theme: boot.theme,
  activeProject: makeDefaultProject(),
  activeFilePath: null,
  dirty: false,
  drawerOpen: boot.drawerOpen,
  drawerTab: boot.drawerTab,
  activeTool: 'select',
  wirePhase: 'L1',
  constructionMode: 'strict',
  meterRange: 'VAC',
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
  terminals: [],
  focusedAnchor: null,
  pendingWireStart: null,
  recordingStatus: 'idle',
  recordingPreset: '1080p30',
  micEnabled: false,
  clickRippleEnabled: true,
  recordingElapsedMs: 0,
  recordingBytes: 0,
  notice: null,

  setTheme: (theme) => set({ theme }),
  toggleTheme: () => set((s) => ({ theme: s.theme === 'light' ? 'dark' : 'light' })),

  openScene: (sceneId, name, wiringMode) =>
    set({
      surface: 'workbench',
      activeProject: makeDefaultProject(sceneId, name, wiringMode),
      activeFilePath: null,
      dirty: false,
      drawerOpen: true,
      drawerTab: sceneId === 'PEDIA-PREVIEW' ? 'pedia' : wiringMode === 'SOFT_IO_MAPPING' ? 'plc' : 'task',
      notice: null,
    }),

  loadProject: (project, filePath) =>
    set({
      surface: 'workbench',
      activeProject: project,
      activeFilePath: filePath,
      dirty: false,
      drawerOpen: true,
      drawerTab: 'task',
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
  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
  toggleDrawer: () => set((s) => ({ drawerOpen: !s.drawerOpen })),
  openDrawerTab: (drawerTab) => set({ drawerTab, drawerOpen: true }),
  setActiveTool: (activeTool) => set({ activeTool }),
  setWirePhase: (wirePhase) => set({ wirePhase }),
  setConstructionMode: (constructionMode) => set({ constructionMode }),
  setMeterRange: (meterRange) => set({ meterRange }),
  setCameraState: (cameraState) => set({ cameraState }),
  setTerminals: (terminals) => set({ terminals }),
  setKeyboardFocus: (focusedAnchor, pendingWireStart) => set({ focusedAnchor, pendingWireStart }),
  setRecordingStatus: (recordingStatus) => set({ recordingStatus }),
  setRecordingPreset: (recordingPreset) => set({ recordingPreset }),
  toggleMic: () => set((s) => ({ micEnabled: !s.micEnabled })),
  toggleClickRipple: () => set((s) => ({ clickRippleEnabled: !s.clickRippleEnabled })),
  setRecordingProgress: (recordingElapsedMs, recordingBytes) =>
    set({ recordingElapsedMs, recordingBytes }),
  setNotice: (notice) => set({ notice }),
}))
