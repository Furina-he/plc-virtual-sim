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
import { AUTOMATION_SCENES, ELECTRICAL_LABS } from '@plc-sim/training-packs'
import { DEFAULT_PEDIA_DEVICE_ID } from '../pedia/pedia-helpers'

export type AppSurface = 'launcher' | 'workbench' | 'pedia' | 'schematic-popout'
export type RecordingStatus = 'idle' | 'recording' | 'paused' | 'finalizing'
export type RecordingPreset = '1080p30' | '720p24'
export type WorkbenchDrawerTab =
  | 'control'
  | 'assembly'
  | 'meter'
  | 'fault'
  | 'pedia'
  | 'plc'
  | 'monitor'
export type LeftDockTab = 'guide' | 'schematic'
export type WorkbenchLayoutPreset = 'wiring' | 'schematic' | 'meter_fault' | 'focus_3d'
export type ElectricalEntryMode = 'guided' | 'autonomous' | 'demo' | 'troubleshoot'
export type FontScaleMode = '1' | '1.25'
export type ActiveWorkbenchTool = WorkbenchElectricalTool
export type WirePhaseCode = 'L1' | 'L2' | 'L3' | 'N' | 'PE' | 'CTRL_R' | 'CTRL_K'
export type MultimeterRange = MultimeterMode

export interface RecentTrainingSession {
  readonly sceneId: string
  readonly title: string
  readonly wiringMode: WiringMode
  readonly entryMode: ElectricalEntryMode
  readonly wireCount: number
  readonly completedSteps: number
  readonly totalSteps: number
  readonly updatedAtIso: string
  readonly filePath?: string | null
  readonly projectSnapshot?: PlcProject
}

export const RECENT_SESSION_STORAGE_KEY = 'plc-sim-recent-session-v1'
export const FONT_SCALE_STORAGE_KEY = 'plc-sim-font-scale-v1'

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
  fontScale: FontScaleMode
  selectedPediaId: string
  activeProject: PlcProject
  projectSessionNonce: number
  activeFilePath: string | null
  dirty: boolean
  electricalEntryMode: ElectricalEntryMode
  layoutPreset: WorkbenchLayoutPreset
  leftDockOpen: boolean
  leftDockTab: LeftDockTab
  drawerOpen: boolean
  drawerTab: WorkbenchDrawerTab
  commandPaletteOpen: boolean
  diagnosticsOpen: boolean
  selectedWireId: string | null
  activeTool: ActiveWorkbenchTool
  wirePhase: WirePhaseCode
  wireCrossSectionMm2: WireCrossSectionMm2
  wireFerrule: WireFerrule
  wireLabelTube: string
  wireAutoSpecLocked: boolean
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
  recentSession: RecentTrainingSession | null

  setTheme(theme: ViewportTheme): void
  toggleTheme(): void
  setFontScale(scale: FontScaleMode): void
  toggleFontScale(): void
  setCommandPaletteOpen(open: boolean): void
  setDiagnosticsOpen(open: boolean): void
  setSelectedWireId(wireId: string | null): void
  openPedia(deviceId?: string): void
  setSelectedPediaId(deviceId: string): void
  openScene(
    sceneId: string,
    name?: string,
    wiringMode?: WiringMode,
    entryMode?: ElectricalEntryMode,
  ): void
  setElectricalEntryMode(mode: ElectricalEntryMode): void
  loadProject(
    project: PlcProject,
    filePath: string | null,
    options?: { readonly entryMode?: ElectricalEntryMode },
  ): void
  resumeRecentSession(): void
  updateActiveProject(updater: (prev: PlcProject) => PlcProject, markDirty?: boolean): void
  markSaved(filePath: string, project?: PlcProject): void
  returnToLauncher(): void
  applyLayoutPreset(preset: WorkbenchLayoutPreset): void
  setLeftDockOpen(open: boolean): void
  setLeftDockTab(tab: LeftDockTab): void
  openLeftDockTab(tab: LeftDockTab): void
  setDrawerOpen(open: boolean): void
  toggleDrawer(): void
  openDrawerTab(tab: WorkbenchDrawerTab): void
  setActiveTool(tool: ActiveWorkbenchTool): void
  setWirePhase(phase: WirePhaseCode, manual?: boolean): void
  setWireCrossSectionMm2(size: WireCrossSectionMm2, manual?: boolean): void
  setWireFerrule(ferrule: WireFerrule): void
  setWireLabelTube(label: string): void
  setWireAutoSpecLocked(locked: boolean): void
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
  saveRecentSession(session: RecentTrainingSession): void
}

const DEFAULT_LAB = ELECTRICAL_LABS[0]!

export interface ResolvedBootScene {
  readonly sceneId: string
  readonly name: string
  readonly wiringMode: WiringMode
  readonly isAutomation: boolean
  readonly defaultDrawerTab: WorkbenchDrawerTab
  readonly defaultPreset: WorkbenchLayoutPreset
}

/**
 * Resolves any scene identifier (`E-01..E-08`, `A-01..A-20`, `VFD-BENCH`, `FREE-CABINET`)
 * into its authoritative initial project metadata. Used by both URL `?scene=` boot
 * parsing and programmatic scene launches so `?scene=A-06` never falls back to `E-01`.
 */
export function resolveSceneDescriptor(rawSceneId: string | null | undefined): ResolvedBootScene {
  const id = (rawSceneId ?? '').trim()
  const auto = AUTOMATION_SCENES.find((s) => s.id === id)
  if (auto) {
    return {
      sceneId: auto.id,
      name: auto.title,
      wiringMode: auto.defaultWiringMode,
      isAutomation: true,
      defaultDrawerTab: 'plc',
      defaultPreset: 'focus_3d',
    }
  }
  const lab = ELECTRICAL_LABS.find((l) => l.id === id)
  if (lab) {
    return {
      sceneId: lab.id,
      name: lab.title,
      wiringMode: 'FULL_CABINET_WIRING',
      isAutomation: false,
      defaultDrawerTab: 'control',
      defaultPreset: 'wiring',
    }
  }
  if (id === 'VFD-BENCH') {
    return {
      sceneId: 'VFD-BENCH',
      name: '通用变频器多段速与加减速调试台',
      wiringMode: 'FULL_CABINET_WIRING',
      isAutomation: false,
      defaultDrawerTab: 'control',
      defaultPreset: 'wiring',
    }
  }
  if (id === 'FREE-CABINET') {
    return {
      sceneId: 'FREE-CABINET',
      name: '自由配电柜装调',
      wiringMode: 'FULL_CABINET_WIRING',
      isAutomation: false,
      defaultDrawerTab: 'assembly',
      defaultPreset: 'wiring',
    }
  }
  return {
    sceneId: DEFAULT_LAB.id,
    name: DEFAULT_LAB.title,
    wiringMode: 'FULL_CABINET_WIRING',
    isAutomation: false,
    defaultDrawerTab: 'control',
    defaultPreset: 'wiring',
  }
}

function makeDefaultProject(
  sceneId: string = DEFAULT_LAB.id,
  name?: string,
  wiringMode?: WiringMode,
): PlcProject {
  const resolved = resolveSceneDescriptor(sceneId)
  return {
    schemaVersion: CURRENT_PLCPROJ_SCHEMA_VERSION,
    projectId: `proj-${resolved.sceneId.toLowerCase()}`,
    name: name ?? resolved.name,
    sceneId: resolved.sceneId,
    wiringMode: wiringMode ?? resolved.wiringMode,
    driver: 'BUILTIN_IEC',
    components: [],
    wires: [],
    ioMappings: [],
    faults: [],
  }
}

function readStoredRecentSession(): RecentTrainingSession | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(RECENT_SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<RecentTrainingSession>
    if (typeof parsed.sceneId === 'string' && typeof parsed.title === 'string') {
      return {
        sceneId: parsed.sceneId,
        title: parsed.title,
        wiringMode: parsed.wiringMode === 'SOFT_IO_MAPPING' ? 'SOFT_IO_MAPPING' : 'FULL_CABINET_WIRING',
        entryMode:
          parsed.entryMode === 'autonomous' ||
          parsed.entryMode === 'demo' ||
          parsed.entryMode === 'troubleshoot'
            ? parsed.entryMode
            : 'guided',
        wireCount: typeof parsed.wireCount === 'number' ? parsed.wireCount : 0,
        completedSteps: typeof parsed.completedSteps === 'number' ? parsed.completedSteps : 0,
        totalSteps: typeof parsed.totalSteps === 'number' ? parsed.totalSteps : 5,
        updatedAtIso:
          typeof parsed.updatedAtIso === 'string' ? parsed.updatedAtIso : new Date().toISOString(),
        filePath: typeof parsed.filePath === 'string' ? parsed.filePath : null,
        projectSnapshot:
          parsed.projectSnapshot &&
          typeof parsed.projectSnapshot === 'object' &&
          typeof parsed.projectSnapshot.sceneId === 'string' &&
          Array.isArray(parsed.projectSnapshot.components) &&
          Array.isArray(parsed.projectSnapshot.wires)
            ? parsed.projectSnapshot
            : undefined,
      }
    }
  } catch {
    // Ignore corrupt localStorage
  }
  return null
}

function normalizeDrawerTabParam(
  raw: string | null,
  fallback: WorkbenchDrawerTab,
): WorkbenchDrawerTab {
  if (!raw) return fallback
  if (raw === 'task') return 'control'
  const valid: readonly WorkbenchDrawerTab[] = [
    'control',
    'assembly',
    'meter',
    'fault',
    'pedia',
    'plc',
    'monitor',
  ]
  return valid.includes(raw as WorkbenchDrawerTab) ? (raw as WorkbenchDrawerTab) : fallback
}

export function resolveInitialBootParams(search: string): {
  readonly surface: AppSurface
  readonly theme: ViewportTheme
  readonly fontScale: FontScaleMode
  readonly leftDockOpen: boolean
  readonly leftDockTab: LeftDockTab
  readonly drawerOpen: boolean
  readonly drawerTab: WorkbenchDrawerTab
  readonly layoutPreset: WorkbenchLayoutPreset
  readonly electricalEntryMode: ElectricalEntryMode
  readonly selectedPediaId: string
  readonly resolvedScene: ResolvedBootScene
} {
  const params = new URLSearchParams(search)
  const rawView = params.get('view')
  const surface: AppSurface =
    rawView === 'workbench'
      ? 'workbench'
      : rawView === 'pedia'
        ? 'pedia'
        : rawView === 'schematic-popout'
          ? 'schematic-popout'
          : 'launcher'

  let theme: ViewportTheme = 'light'
  const queryTheme = params.get('theme')
  if (queryTheme === 'dark' || queryTheme === 'light') {
    theme = queryTheme
  } else if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem('plc-sim-theme')
      if (saved === 'dark' || saved === 'light') theme = saved
    } catch {
      theme = 'light'
    }
  }

  let fontScale: FontScaleMode = '1'
  const queryScale = params.get('fontScale')
  if (queryScale === '1.25' || queryScale === '1') {
    fontScale = queryScale
  } else if (typeof window !== 'undefined') {
    try {
      const savedScale = window.localStorage.getItem(FONT_SCALE_STORAGE_KEY)
      if (savedScale === '1.25') fontScale = '1.25'
    } catch {
      fontScale = '1'
    }
  }

  const resolvedScene = resolveSceneDescriptor(params.get('scene'))
  const rawEntry = params.get('mode')
  const electricalEntryMode: ElectricalEntryMode =
    rawEntry === 'autonomous' || rawEntry === 'demo' || rawEntry === 'troubleshoot'
      ? rawEntry
      : 'guided'

  const rawPreset = params.get('preset')
  let layoutPreset: WorkbenchLayoutPreset =
    rawPreset === 'wiring' ||
    rawPreset === 'schematic' ||
    rawPreset === 'meter_fault' ||
    rawPreset === 'focus_3d'
      ? rawPreset
      : electricalEntryMode === 'troubleshoot'
        ? 'meter_fault'
        : resolvedScene.defaultPreset

  let leftDockOpen = layoutPreset === 'wiring' || layoutPreset === 'schematic'
  let leftDockTab: LeftDockTab = layoutPreset === 'schematic' ? 'schematic' : 'guide'
  let drawerOpen = layoutPreset === 'meter_fault' || (resolvedScene.isAutomation && params.get('drawer') !== 'closed')

  const queryDrawer = params.get('drawer')
  if (queryDrawer === 'closed') {
    drawerOpen = false
  } else if (queryDrawer) {
    drawerOpen = true
  }
  const drawerTab = normalizeDrawerTabParam(
    queryDrawer,
    electricalEntryMode === 'troubleshoot' ? 'fault' : resolvedScene.defaultDrawerTab,
  )
  if (resolvedScene.isAutomation && !rawPreset) {
    leftDockOpen = false
    drawerOpen = queryDrawer === 'closed' ? false : true
    layoutPreset = drawerOpen ? 'meter_fault' : 'focus_3d'
  }

  const selectedPediaId = params.get('device') || DEFAULT_PEDIA_DEVICE_ID

  return {
    surface,
    theme,
    fontScale,
    leftDockOpen,
    leftDockTab,
    drawerOpen,
    drawerTab,
    layoutPreset,
    electricalEntryMode,
    selectedPediaId,
    resolvedScene,
  }
}

const boot = resolveInitialBootParams(typeof window !== 'undefined' ? window.location.search : '')

export const useWorkbenchStore = create<WorkbenchStoreState>((set) => ({
  surface: boot.surface,
  theme: boot.theme,
  fontScale: boot.fontScale,
  selectedPediaId: boot.selectedPediaId,
  activeProject: makeDefaultProject(
    boot.resolvedScene.sceneId,
    boot.resolvedScene.name,
    boot.resolvedScene.wiringMode,
  ),
  projectSessionNonce: 1,
  activeFilePath: null,
  dirty: false,
  electricalEntryMode: boot.electricalEntryMode,
  layoutPreset: boot.layoutPreset,
  leftDockOpen: boot.leftDockOpen,
  leftDockTab: boot.leftDockTab,
  drawerOpen: boot.drawerOpen,
  drawerTab: boot.drawerTab,
  commandPaletteOpen: false,
  diagnosticsOpen: false,
  selectedWireId: null,
  activeTool: boot.electricalEntryMode === 'guided' || boot.electricalEntryMode === 'autonomous' ? 'wire' : 'select',
  wirePhase: 'L1',
  wireCrossSectionMm2: 2.5,
  wireFerrule: 'PIN',
  wireLabelTube: '',
  wireAutoSpecLocked: false,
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
  recentSession: readStoredRecentSession(),

  setTheme: (theme) => set({ theme }),
  toggleTheme: () => set((s) => ({ theme: s.theme === 'light' ? 'dark' : 'light' })),

  setFontScale: (fontScale) => set({ fontScale }),
  toggleFontScale: () => set((s) => ({ fontScale: s.fontScale === '1' ? '1.25' : '1' })),

  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setDiagnosticsOpen: (diagnosticsOpen) => set({ diagnosticsOpen }),
  setSelectedWireId: (selectedWireId) => set({ selectedWireId }),

  openPedia: (deviceId) =>
    set((s) => ({
      surface: 'pedia',
      selectedPediaId: deviceId ?? s.selectedPediaId,
      notice: null,
    })),

  setSelectedPediaId: (selectedPediaId) => set({ selectedPediaId }),

  openScene: (sceneId, name, wiringMode, entryMode = 'guided') =>
    set((s) => {
      if (sceneId === 'PEDIA-PREVIEW') {
        return { surface: 'pedia', notice: null }
      }
      const resolved = resolveSceneDescriptor(sceneId)
      const effectiveMode = wiringMode ?? resolved.wiringMode
      const isAuto = resolved.isAutomation
      const nextPreset: WorkbenchLayoutPreset = isAuto
        ? 'focus_3d'
        : entryMode === 'troubleshoot'
          ? 'meter_fault'
          : 'wiring'
      const nextDrawerTab: WorkbenchDrawerTab = isAuto
        ? 'plc'
        : entryMode === 'troubleshoot'
          ? 'fault'
          : resolved.defaultDrawerTab

      return {
        surface: 'workbench',
        activeProject: makeDefaultProject(resolved.sceneId, name ?? resolved.name, effectiveMode),
        projectSessionNonce: s.projectSessionNonce + 1,
        activeFilePath: null,
        dirty: false,
        electricalEntryMode: entryMode,
        layoutPreset: nextPreset,
        leftDockOpen: !isAuto && entryMode !== 'troubleshoot',
        leftDockTab: 'guide',
        drawerOpen: isAuto || entryMode === 'troubleshoot',
        drawerTab: nextDrawerTab,
        selectedWireId: null,
        activeTool: !isAuto && (entryMode === 'guided' || entryMode === 'autonomous') ? 'wire' : 'select',
        wireAutoSpecLocked: false,
        notice: null,
      }
    }),

  setElectricalEntryMode: (electricalEntryMode) => set({ electricalEntryMode }),

  loadProject: (project, filePath, options) =>
    set((s) => {
      const resolved = resolveSceneDescriptor(project.sceneId)
      const isExam = Boolean(project.encryptedFaults)
      const nextEntryMode: ElectricalEntryMode =
        options?.entryMode ??
        (isExam ? 'troubleshoot' : project.wires.length > 0 ? 'demo' : 'guided')
      const isTroubleshoot = isExam || nextEntryMode === 'troubleshoot'
      return {
        surface: 'workbench',
        activeProject: project,
        projectSessionNonce: s.projectSessionNonce + 1,
        activeFilePath: filePath,
        dirty: false,
        electricalEntryMode: nextEntryMode,
        layoutPreset: isTroubleshoot
          ? 'meter_fault'
          : resolved.isAutomation
            ? 'focus_3d'
            : 'wiring',
        leftDockOpen: !resolved.isAutomation && !isTroubleshoot,
        leftDockTab: 'guide',
        drawerOpen: isTroubleshoot || resolved.isAutomation,
        drawerTab: isTroubleshoot ? 'fault' : resolved.defaultDrawerTab,
        activeTool:
          !resolved.isAutomation && (nextEntryMode === 'guided' || nextEntryMode === 'autonomous')
            ? 'wire'
            : 'select',
        selectedWireId: null,
        notice: {
          severity: 'ok',
          code: 'project_loaded',
          message: isExam
            ? `已加载加密考核工程「${project.name}」，请前往「排故」面板输入口令解锁考题`
            : `已加载工程「${project.name}」`,
        },
      }
    }),

  resumeRecentSession: () => {
    const state = useWorkbenchStore.getState()
    const recent = state.recentSession
    if (!recent) return
    if (recent.projectSnapshot) {
      state.loadProject(recent.projectSnapshot, recent.filePath ?? null, {
        entryMode: recent.entryMode,
      })
      return
    }
    state.openScene(recent.sceneId, recent.title, recent.wiringMode, recent.entryMode)
  },

  updateActiveProject: (updater, markDirty = true) =>
    set((s) => ({
      activeProject: updater(s.activeProject),
      dirty: markDirty ? true : s.dirty,
    })),

  markSaved: (filePath, project) =>
    set((s) => ({
      activeFilePath: filePath,
      activeProject: project ?? s.activeProject,
      dirty: false,
      notice: {
        severity: 'ok',
        code: 'project_saved',
        message: `工程已保存至 ${filePath}`,
      },
    })),

  returnToLauncher: () => set({ surface: 'launcher', selectedWireId: null, notice: null }),

  applyLayoutPreset: (preset) =>
    set((s) => {
      switch (preset) {
        case 'wiring':
          return {
            layoutPreset: 'wiring',
            leftDockOpen: true,
            leftDockTab: 'guide',
            drawerOpen: false,
          }
        case 'schematic':
          return {
            layoutPreset: 'schematic',
            leftDockOpen: true,
            leftDockTab: 'schematic',
            drawerOpen: false,
          }
        case 'meter_fault':
          return {
            layoutPreset: 'meter_fault',
            leftDockOpen: false,
            drawerOpen: true,
            drawerTab:
              s.drawerTab === 'meter' || s.drawerTab === 'fault' || s.drawerTab === 'plc'
                ? s.drawerTab
                : 'meter',
          }
        case 'focus_3d':
          return {
            layoutPreset: 'focus_3d',
            leftDockOpen: false,
            drawerOpen: false,
          }
      }
    }),

  setLeftDockOpen: (leftDockOpen) =>
    set((s) => {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
      const conflictsWideSchematic =
        leftDockOpen && s.leftDockTab === 'schematic' && s.drawerOpen && vw - 420 - 296 < 640
      return {
        leftDockOpen,
        ...(conflictsWideSchematic ? { drawerOpen: false } : {}),
      }
    }),
  setLeftDockTab: (leftDockTab) =>
    set((s) => {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
      const conflictsWideSchematic =
        s.leftDockOpen && leftDockTab === 'schematic' && s.drawerOpen && vw - 420 - 296 < 640
      return {
        leftDockTab,
        ...(conflictsWideSchematic ? { drawerOpen: false } : {}),
      }
    }),
  openLeftDockTab: (leftDockTab) =>
    set((s) => {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
      const conflictsWideSchematic =
        leftDockTab === 'schematic' && s.drawerOpen && vw - 420 - 296 < 640
      return {
        leftDockTab,
        leftDockOpen: true,
        layoutPreset: leftDockTab === 'schematic' ? 'schematic' : 'wiring',
        ...(conflictsWideSchematic ? { drawerOpen: false } : {}),
      }
    }),

  setDrawerOpen: (drawerOpen) =>
    set((s) => {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
      const conflictsWideSchematic =
        drawerOpen && s.leftDockOpen && s.leftDockTab === 'schematic' && vw - 420 - 296 < 640
      return {
        drawerOpen,
        ...(conflictsWideSchematic ? { leftDockOpen: false } : {}),
      }
    }),
  toggleDrawer: () =>
    set((s) => {
      const nextOpen = !s.drawerOpen
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
      const conflictsWideSchematic =
        nextOpen && s.leftDockOpen && s.leftDockTab === 'schematic' && vw - 420 - 296 < 640
      return {
        drawerOpen: nextOpen,
        ...(conflictsWideSchematic ? { leftDockOpen: false } : {}),
      }
    }),
  openDrawerTab: (drawerTab) =>
    set((s) => {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
      const conflictsWideSchematic =
        s.leftDockOpen && s.leftDockTab === 'schematic' && vw - 420 - 296 < 640
      return {
        drawerTab,
        drawerOpen: true,
        ...(conflictsWideSchematic ? { leftDockOpen: false } : {}),
      }
    }),
  setActiveTool: (activeTool) => set({ activeTool }),
  setWirePhase: (wirePhase, manual = false) =>
    set((s) => ({ wirePhase, wireAutoSpecLocked: manual ? true : s.wireAutoSpecLocked })),
  setWireCrossSectionMm2: (wireCrossSectionMm2, manual = false) =>
    set((s) => ({ wireCrossSectionMm2, wireAutoSpecLocked: manual ? true : s.wireAutoSpecLocked })),
  setWireFerrule: (wireFerrule) => set({ wireFerrule }),
  setWireLabelTube: (wireLabelTube) => set({ wireLabelTube }),
  setWireAutoSpecLocked: (wireAutoSpecLocked) => set({ wireAutoSpecLocked }),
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
  saveRecentSession: (recentSession) => {
    set({ recentSession })
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(RECENT_SESSION_STORAGE_KEY, JSON.stringify(recentSession))
      } catch {
        // Fallback: if full project snapshot exceeds storage quota, persist lightweight metadata
        try {
          const { projectSnapshot: _omit, ...lite } = recentSession
          window.localStorage.setItem(RECENT_SESSION_STORAGE_KEY, JSON.stringify(lite))
        } catch {
          // Ignore sandbox errors
        }
      }
    }
  },
}))
