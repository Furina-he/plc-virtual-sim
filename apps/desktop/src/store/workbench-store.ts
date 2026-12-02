import { create } from 'zustand'
import {
  CURRENT_PLCPROJ_SCHEMA_VERSION,
  type ConstructionMode,
  type PlcProject,
  type WireColor,
  type WireCrossSectionMm2,
  type WireFerrule,
  type WiringMode,
  type WorkbenchElectricalTool,
} from '@plc-sim/core'
import type { MultimeterMode } from '@plc-sim/circuit-solver'
import {
  DEFAULT_CABINET_FOCUS_TARGET,
  FPS_EYE_HEIGHT_M,
  type CameraFrameState,
  type KeyboardFocusItem,
  type ViewportTheme,
} from '@plc-sim/scene-3d'
import { ELECTRICAL_LABS } from '@plc-sim/training-packs'
import { DEFAULT_PEDIA_DEVICE_ID } from '../pedia/pedia-helpers'

export type AppSurface = 'launcher' | 'workbench' | 'pedia'
export type RecordingStatus = 'idle' | 'recording' | 'paused' | 'finalizing'
export type RecordingPreset = '1080p30' | '720p24'
export type WorkbenchDrawerTab = 'task' | 'meter' | 'fault' | 'pedia' | 'plc'
export type ActiveWorkbenchTool = WorkbenchElectricalTool
export type WirePhaseCode = 'L1' | 'L2' | 'L3' | 'N' | 'PE' | 'CTRL_R' | 'CTRL_K'
export type MultimeterRange = MultimeterMode

export const WIRE_PHASE_TO_COLOR: Readonly<Record<WirePhaseCode, WireColor>> = {
  L1: 'L1_YELLOW',
  L2: 'L2_GREEN',
  L3: 'L3_RED',
  N: 'N_LIGHT_BLUE',
  PE: 'PE_YELLOW_GREEN',
  CTRL_R: 'CTRL_RED',
  CTRL_K: 'CTRL_BLACK',
}

export interface InlineBannerNotice {
  readonly severity: 'ok' | 'partial' | 'error'
  readonly code: string
  readonly message: string
}

export interface WorkbenchStoreState {
  surface: AppSurface
  theme: ViewportTheme
  selectedPediaId: string
  activeProject: PlcProject
  projectSessionNonce: number
  activeFilePath: string | null
  dirty: boolean
  drawerOpen: boolean
  drawerTab: WorkbenchDrawerTab
  activeTool: ActiveWorkbenchTool
  wirePhase: WirePhaseCode
  wireCrossSectionMm2: WireCrossSectionMm2
  wireFerrule: WireFerrule
  wireLabelTube: string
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
  openPedia(deviceId?: string): void
  setSelectedPediaId(deviceId: string): void
  openScene(sceneId: string, name: string, wiringMode: WiringMode): void
  loadProject(project: PlcProject, filePath: string | null): void
  updateActiveProject(updater: (prev: PlcProject) => PlcProject, markDirty?: boolean): void
  markSaved(filePath: string, project: PlcProject): void
  returnToLauncher(): void
  setDrawerOpen(open: boolean): void
  toggleDrawer(): void
  openDrawerTab(tab: WorkbenchDrawerTab): void
  setActiveTool(tool: ActiveWorkbenchTool): void
  setWirePhase(phase: WirePhaseCode): void
  setWireCrossSectionMm2(size: WireCrossSectionMm2): void
  setWireFerrule(ferrule: WireFerrule): void
  setWireLabelTube(label: string): void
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
  selectedPediaId: string
  sceneId: string
} {
  if (typeof window === 'undefined') {
    return {
      surface: 'launcher',
      theme: 'light',
      drawerOpen: true,
      drawerTab: 'task',
      selectedPediaId: DEFAULT_PEDIA_DEVICE_ID,
      sceneId: DEFAULT_LAB.id,
    }
  }
  const params = new URLSearchParams(window.location.search)
  const rawView = params.get('view')
  const surface: AppSurface =
    rawView === 'workbench' ? 'workbench' : rawView === 'pedia' ? 'pedia' : 'launcher'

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

  const selectedPediaId = params.get('device') || DEFAULT_PEDIA_DEVICE_ID
  const sceneId = params.get('scene') || DEFAULT_LAB.id

  return { surface, theme, drawerOpen, drawerTab, selectedPediaId, sceneId }
}

const boot = resolveInitialParams()
const bootLab = ELECTRICAL_LABS.find((l) => l.id === boot.sceneId) ?? DEFAULT_LAB

export const useWorkbenchStore = create<WorkbenchStoreState>((set) => ({
  surface: boot.surface,
  theme: boot.theme,
  selectedPediaId: boot.selectedPediaId,
  activeProject: makeDefaultProject(bootLab.id, bootLab.title, 'FULL_CABINET_WIRING'),
  projectSessionNonce: 1,
  activeFilePath: null,
  dirty: false,
  drawerOpen: boot.drawerOpen,
  drawerTab: boot.drawerTab,
  activeTool: 'select',
  wirePhase: 'CTRL_R',
  wireCrossSectionMm2: 1.0,
  wireFerrule: 'PIN',
  wireLabelTube: '',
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

  openPedia: (deviceId) =>
    set((s) => ({
      surface: 'pedia',
      selectedPediaId: deviceId ?? s.selectedPediaId,
      notice: null,
    })),

  setSelectedPediaId: (selectedPediaId) => set({ selectedPediaId }),

  openScene: (sceneId, name, wiringMode) =>
    set((s) => ({
      surface: sceneId === 'PEDIA-PREVIEW' ? 'pedia' : 'workbench',
      activeProject: makeDefaultProject(sceneId, name, wiringMode),
      projectSessionNonce: s.projectSessionNonce + 1,
      activeFilePath: null,
      dirty: false,
      drawerOpen: true,
      drawerTab: wiringMode === 'SOFT_IO_MAPPING' ? 'plc' : 'task',
      notice: null,
    })),

  loadProject: (project, filePath) =>
    set((s) => ({
      surface: 'workbench',
      activeProject: project,
      projectSessionNonce: s.projectSessionNonce + 1,
      activeFilePath: filePath,
      dirty: false,
      drawerOpen: true,
      drawerTab: project.encryptedFaults ? 'fault' : 'task',
      notice: {
        severity: 'ok',
        code: 'project_loaded',
        message: project.encryptedFaults
          ? `已加载加密考核工程「${project.name}」，请前往「排故」抽屉输入口令解锁考题`
          : `已加载工程「${project.name}」（schema v${project.schemaVersion}）`,
      },
    })),

  updateActiveProject: (updater, markDirty = true) =>
    set((s) => ({
      activeProject: updater(s.activeProject),
      dirty: markDirty ? true : s.dirty,
    })),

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
  setWireCrossSectionMm2: (wireCrossSectionMm2) => set({ wireCrossSectionMm2 }),
  setWireFerrule: (wireFerrule) => set({ wireFerrule }),
  setWireLabelTube: (wireLabelTube) => set({ wireLabelTube }),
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
