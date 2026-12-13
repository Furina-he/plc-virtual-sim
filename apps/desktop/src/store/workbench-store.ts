import { create } from 'zustand'
import {
  CURRENT_PLCPROJ_SCHEMA_VERSION,
  resolveSavedLadderSourceForMode,
  withoutLadderDraftMode,
  type BenchMeterId,
  type BenchMeterLayout,
  type ConstructionMode,
  type DmmBlackJack,
  type DmmRedJack,
  type PlcProgramMode,
  type PlcProject,
  type Vec3,
  type WireColor,
  type WireCrossSectionMm2,
  type WireFerrule,
  type WiringMode,
  type WorkbenchElectricalTool,
} from '@plc-sim/core'
import type { MultimeterMode } from '@plc-sim/circuit-solver'
import {
  DEFAULT_BENCH_METER_POSITIONS,
  DEFAULT_CABINET_FOCUS_TARGET,
  DUAL_MOTOR_METER_POSITIONS,
  FPS_EYE_HEIGHT_M,
  type CameraFrameState,
  type KeyboardFocusItem,
  type ViewportTheme,
} from '@plc-sim/scene-3d'
import { AUTOMATION_SCENES, ELECTRICAL_LABS } from '@plc-sim/training-packs'
import { benchAudio } from '../lib/bench-audio'
import { notify } from '../lib/notify'
import { migrateGuidedPrograms } from '../labs/guided-migration'
import {
  hasElectricalProjectCustomizations,
  isBenchmarkAutomationSceneId,
  migrateElectricalRails,
  reconcileAutomationSceneComponents,
} from '../labs/lab-layouts'
import { DEFAULT_PEDIA_DEVICE_ID } from '../pedia/pedia-helpers'

export type AppSurface = 'launcher' | 'workbench' | 'pedia' | 'schematic-popout' | 'ladder-popout'
export type RecordingStatus = 'idle' | 'recording' | 'paused' | 'finalizing'
export type RecordingPreset = '1080p30' | '720p24'
export type WorkbenchDrawerTab =
  | 'control'
  | 'assembly'
  | 'fault'
  | 'pedia'
  | 'plc'
  | 'monitor'
export type LeftDockTab = 'guide' | 'schematic'
export type BottomDockTab = 'schematic' | 'plc_io' | 'ladder'
export type WorkbenchLayoutPreset = 'wiring' | 'schematic' | 'meter_fault' | 'focus_3d' | 'plc_coding'
export type ElectricalEntryMode = 'guided' | 'autonomous' | 'demo' | 'troubleshoot'
export type ActiveWorkbenchTool = WorkbenchElectricalTool
export type WirePhaseCode = 'L1' | 'L2' | 'L3' | 'N' | 'PE' | 'CTRL_R' | 'CTRL_K' | 'DC24' | 'DC0'
export type MultimeterRange = MultimeterMode

export const QUICK_TARGET_AUTO_OPEN_KEY = 'plc-sim-quick-target-full-auto-open-v2'
export const SHOW_3D_CONTROL_HINT_KEY = 'plc-sim-show-3d-control-hint-v1'

export interface BenchMetersRuntimeState {
  readonly dmm: {
    readonly deployed: boolean
    readonly position: Vec3
    readonly redJack: DmmRedJack
    readonly blackJack: DmmBlackJack
  }
  readonly clamp: {
    readonly deployed: boolean
    readonly position: Vec3
  }
  readonly tacho: {
    readonly deployed: boolean
    readonly position: Vec3
  }
}

export function createDefaultBenchMetersState(
  isAutomation = false,
  activeMeter: BenchMeterId | null = null,
  dualMotor = false,
): BenchMetersRuntimeState {
  const positions = dualMotor ? DUAL_MOTOR_METER_POSITIONS : DEFAULT_BENCH_METER_POSITIONS
  return {
    dmm: {
      deployed: !isAutomation || activeMeter === 'dmm',
      position: [...positions.dmm],
      redJack: 'V_OHM',
      blackJack: 'COM',
    },
    clamp: {
      deployed: activeMeter === 'clamp',
      position: [...positions.clamp],
    },
    tacho: {
      deployed: activeMeter === 'tacho',
      position: [...positions.tacho],
    },
  }
}

export function hydrateBenchMetersFromProject(
  project: PlcProject,
  isAutomation: boolean,
): BenchMetersRuntimeState {
  const dualMotor = project.sceneId === 'E-03' || project.components.filter((item) => item.catalogId === 'motor-3ph').length > 1
  const base = createDefaultBenchMetersState(isAutomation, null, dualMotor)
  const saved = project.benchMeters
  if (!saved) return base
  const restorePosition = (id: BenchMeterId, position: Vec3): Vec3 =>
    dualMotor && position.every((value, axis) => value === DEFAULT_BENCH_METER_POSITIONS[id][axis])
      ? base[id].position
      : [...position]
  const dmmSaved = saved.dmm
  const clampSaved = saved.clamp
  const tachoSaved = saved.tacho
  return {
    dmm: dmmSaved
      ? {
          deployed: dmmSaved.deployed,
          position: restorePosition('dmm', dmmSaved.position),
          redJack: dmmSaved.redJack ?? 'V_OHM',
          blackJack: dmmSaved.blackJack ?? 'COM',
        }
      : base.dmm,
    clamp: clampSaved
      ? { deployed: clampSaved.deployed, position: restorePosition('clamp', clampSaved.position) }
      : base.clamp,
    tacho: tachoSaved
      ? { deployed: tachoSaved.deployed, position: restorePosition('tacho', tachoSaved.position) }
      : base.tacho,
  }
}

const VALID_DMM_RANGES: readonly MultimeterRange[] = ['OFF', 'VAC', 'VDC', 'OHM', 'CONT']

export function hydrateDmmRangeFromProject(project: PlcProject): MultimeterRange {
  const raw = project.benchMeters?.dmm?.range
  if (raw && VALID_DMM_RANGES.includes(raw as MultimeterRange)) {
    return raw as MultimeterRange
  }
  return 'VAC'
}

export function serializeBenchMetersToProject(
  state: BenchMetersRuntimeState,
  meterRange?: MultimeterRange,
): Record<string, BenchMeterLayout> {
  return {
    dmm: {
      deployed: state.dmm.deployed,
      position: [...state.dmm.position],
      rotationY: 0,
      ...(meterRange ? { range: meterRange } : {}),
      redJack: state.dmm.redJack,
      blackJack: state.dmm.blackJack,
    },
    clamp: {
      deployed: state.clamp.deployed,
      position: [...state.clamp.position],
      rotationY: 0,
    },
    tacho: {
      deployed: state.tacho.deployed,
      position: [...state.tacho.position],
      rotationY: 0,
    },
  }
}

export interface DmmJackValidationResult {
  readonly ok: boolean
  readonly code?: 'jack_unplugged' | 'jack_misplugged_10a'
  readonly message?: string
}

/**
 * Scheme B 3D DMM Jack Plug Validation (ADR-009 / R9c):
 * - In `fast` mode: always ready (auto-plugged).
 * - In `strict` mode: requires red lead in `V_OHM` and black lead in `COM` for voltage/resistance checks.
 */
export function validateDmmJacks(
  constructionMode: ConstructionMode,
  range: MultimeterMode,
  redJack: DmmRedJack,
  blackJack: DmmBlackJack,
): DmmJackValidationResult {
  if (range === 'OFF' || constructionMode === 'fast') {
    return { ok: true }
  }
  if (redJack === 'A10') {
    return {
      ok: false,
      code: 'jack_misplugged_10a',
      message: '插孔错误：电压/电阻档严禁插入 10A 孔，请将红表笔改插至 VΩ 孔',
    }
  }
  if (redJack !== 'V_OHM' || blackJack !== 'COM') {
    return {
      ok: false,
      code: 'jack_unplugged',
      message: '规范施工档：请先将红表笔插入 VΩ 孔、黑表笔插入 COM 孔后再测读',
    }
  }
  return { ok: true }
}

export interface RecentTrainingSession {
  readonly sceneId: string
  readonly title: string
  readonly wiringMode: WiringMode
  readonly entryMode: ElectricalEntryMode
  readonly plcProgramMode?: PlcProgramMode
  readonly wireCount: number
  readonly targetWireCount?: number
  readonly completedSteps: number
  readonly totalSteps: number
  readonly updatedAtIso: string
  readonly filePath?: string | null
  readonly hasSavedLadderProgram?: boolean
  readonly hasCustomParameters?: boolean
  readonly projectSnapshot?: PlcProject
}

export const RECENT_SESSION_STORAGE_KEY = 'plc-sim-recent-session-v1'
export const SCENE_PROGRESS_STORAGE_KEY = 'plc-sim-scene-progress-v1'
export const SCENE_DRAFTS_STORAGE_KEY = 'plc-sim-scene-drafts-v1'
const BROWSER_DRAFT_SNAP_PREFIX = 'plc-sim-draft-snap-v1::'

export function resolveSessionModeKey(input: {
  readonly sceneId: string
  readonly entryMode: ElectricalEntryMode
  readonly plcProgramMode?: PlcProgramMode
  readonly projectSnapshot?: PlcProject
}): string {
  if (input.sceneId.startsWith('A-')) {
    if (input.plcProgramMode) {
      return input.plcProgramMode
    }
    const prog = input.projectSnapshot?.plcPrograms?.[input.sceneId]
    if (prog) {
      const hasAuto = Boolean(resolveSavedLadderSourceForMode(prog, 'autonomous'))
      const hasGuided = Boolean(resolveSavedLadderSourceForMode(prog, 'guided'))
      if (prog.mode === 'autonomous' || (hasAuto && !hasGuided)) return 'autonomous'
      if (prog.mode === 'guided' || hasGuided) return 'guided'
    }
  }
  return input.entryMode
}

export function makeSceneDraftKey(sceneId: string, modeKey: string): string {
  return `${sceneId}::${modeKey}`
}

export interface SceneDraftSummary {
  readonly sceneId: string
  readonly modeKey: string
  readonly title: string
  readonly wiringMode: WiringMode
  readonly entryMode: ElectricalEntryMode
  readonly plcProgramMode?: PlcProgramMode
  readonly wireCount: number
  readonly targetWireCount?: number
  readonly completedSteps: number
  readonly totalSteps: number
  readonly updatedAtIso: string
  readonly filePath?: string | null
  readonly hasSavedLadderProgram?: boolean
  readonly hasCustomParameters?: boolean
}

export interface SceneProgressSummary {
  readonly completedSteps: number
  readonly totalSteps: number
  readonly wireCount: number
  readonly targetWireCount?: number
  readonly modeKey?: string
  readonly updatedAtIso: string
}

export const WIRE_PHASE_TO_COLOR: Readonly<Record<WirePhaseCode, WireColor>> = {
  L1: 'L1_YELLOW',
  L2: 'L2_GREEN',
  L3: 'L3_RED',
  N: 'N_LIGHT_BLUE',
  PE: 'PE_YELLOW_GREEN',
  CTRL_R: 'CTRL_RED',
  CTRL_K: 'CTRL_BLACK',
  DC24: 'DC24_BROWN',
  DC0: 'DC0_BLUE',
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
  electricalEntryMode: ElectricalEntryMode
  plcProgramMode: PlcProgramMode
  ladderDirty: boolean
  layoutPreset: WorkbenchLayoutPreset
  leftDockOpen: boolean
  leftDockTab: LeftDockTab
  bottomDockOpen: boolean
  bottomDockTab: BottomDockTab
  drawerOpen: boolean
  drawerTab: WorkbenchDrawerTab
  rightDockWidthPx: number
  commandPaletteOpen: boolean
  selectedWireId: string | null
  activeTool: ActiveWorkbenchTool
  wirePhase: WirePhaseCode
  wireCrossSectionMm2: WireCrossSectionMm2
  wireFerrule: WireFerrule
  wireLabelTube: string
  wireAutoSpecLocked: boolean
  constructionMode: ConstructionMode
  meterRange: MultimeterRange
  activeBenchMeter: BenchMeterId | null
  benchMeters: BenchMetersRuntimeState
  benchCardCollapsed: boolean
  benchZoomModalOpen: boolean
  layoutArrangeMode: boolean
  audioMuted: boolean
  quickTargetAutoOpen: boolean
  show3dControlHint: boolean
  machineDisableOnboarding: boolean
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
  autosaveError: string | null
  recentSession: RecentTrainingSession | null
  sceneProgressById: Readonly<Record<string, SceneProgressSummary>>
  sceneDraftsByKey: Readonly<Record<string, SceneDraftSummary>>

  setTheme(theme: ViewportTheme): void
  toggleTheme(): void
  setCommandPaletteOpen(open: boolean): void
  setSelectedWireId(wireId: string | null): void
  openPedia(deviceId?: string): void
  setSelectedPediaId(deviceId: string): void
  openScene(
    sceneId: string,
    name?: string,
    wiringMode?: WiringMode,
    entryMode?: ElectricalEntryMode,
    options?: { readonly plcMode?: PlcProgramMode; readonly openLadderCoding?: boolean },
  ): void
  setElectricalEntryMode(mode: ElectricalEntryMode): void
  setPlcProgramMode(mode: PlcProgramMode): void
  setLadderDirty(dirty: boolean): void
  loadProject(
    project: PlcProject,
    filePath: string | null,
    options?: {
      readonly entryMode?: ElectricalEntryMode
      readonly plcMode?: PlcProgramMode
      readonly openLadderCoding?: boolean
    },
  ): void
  resumeRecentSession(): Promise<void>
  loadScopedDraftSnapshot(sceneId: string, modeKey: string): Promise<PlcProject | null>
  resumeSceneDraft(
    sceneId: string,
    modeKey: string,
    fallback: {
      readonly title: string
      readonly wiringMode: WiringMode
      readonly entryMode: ElectricalEntryMode
      readonly plcMode?: PlcProgramMode
      readonly openLadderCoding?: boolean
    },
  ): Promise<boolean>
  clearSceneDraft(sceneId: string, modeKey: string): Promise<void>
  hydrateAutosaveDraft(): Promise<void>
  clearAutosaveDraft(): Promise<void>
  updateActiveProject(updater: (prev: PlcProject) => PlcProject, markDirty?: boolean): void
  markSaved(filePath: string, project?: PlcProject): void
  returnToLauncher(): void
  applyLayoutPreset(preset: WorkbenchLayoutPreset): void
  setLeftDockOpen(open: boolean): void
  setLeftDockTab(tab: LeftDockTab): void
  openLeftDockTab(tab: LeftDockTab): void
  setBottomDockOpen(open: boolean): void
  setBottomDockTab(tab: BottomDockTab): void
  openBottomDockTab(tab: BottomDockTab): void
  toggleBottomDock(): void
  setDrawerOpen(open: boolean): void
  setRightDockWidthPx(widthPx: number): void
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
  setActiveBenchMeter(meterId: BenchMeterId | null): void
  activateBenchMeter(meterId: BenchMeterId): void
  setBenchMeterDeployed(meterId: BenchMeterId, deployed: boolean): void
  setBenchMeterPosition(meterId: BenchMeterId, position: Vec3): void
  setDmmJacks(patch: { readonly redJack?: DmmRedJack; readonly blackJack?: DmmBlackJack }): void
  setBenchCardCollapsed(collapsed: boolean): void
  setBenchZoomModalOpen(open: boolean): void
  setLayoutArrangeMode(enabled: boolean): void
  setAudioMuted(muted: boolean): void
  setQuickTargetAutoOpen(autoOpen: boolean): void
  setShow3dControlHint(show: boolean): void
  setMachineDisableOnboarding(disabled: boolean): void
  setCameraState(state: CameraFrameState): void
  setTerminals(items: readonly KeyboardFocusItem[]): void
  setKeyboardFocus(active: KeyboardFocusItem | null, pending: KeyboardFocusItem | null): void
  setRecordingStatus(status: RecordingStatus): void
  setRecordingPreset(preset: RecordingPreset): void
  toggleMic(): void
  toggleClickRipple(): void
  setRecordingProgress(elapsedMs: number, bytes: number): void
  setNotice(notice: InlineBannerNotice | null): void
  saveRecentSession(session: RecentTrainingSession): Promise<boolean>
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

function readStoredSceneProgress(): Readonly<Record<string, SceneProgressSummary>> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(SCENE_PROGRESS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, Partial<SceneProgressSummary>>
    const result: Record<string, SceneProgressSummary> = {}
    for (const [id, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry.completedSteps === 'number' &&
        typeof entry.totalSteps === 'number'
      ) {
        result[id] = {
          completedSteps: entry.completedSteps,
          totalSteps: entry.totalSteps,
          wireCount: typeof entry.wireCount === 'number' ? entry.wireCount : 0,
          ...(typeof entry.targetWireCount === 'number'
            ? { targetWireCount: entry.targetWireCount }
            : {}),
          ...(typeof entry.modeKey === 'string' ? { modeKey: entry.modeKey } : {}),
          updatedAtIso:
            typeof entry.updatedAtIso === 'string' ? entry.updatedAtIso : new Date().toISOString(),
        }
      }
    }
    return result
  } catch {
    return {}
  }
}

function readStoredSceneDrafts(): Readonly<Record<string, SceneDraftSummary>> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(SCENE_DRAFTS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, Partial<SceneDraftSummary>>
    const result: Record<string, SceneDraftSummary> = {}
    for (const [key, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry.sceneId === 'string' &&
        typeof entry.modeKey === 'string' &&
        typeof entry.title === 'string'
      ) {
        const entryMode: ElectricalEntryMode =
          entry.entryMode === 'autonomous' ||
          entry.entryMode === 'demo' ||
          entry.entryMode === 'troubleshoot'
            ? entry.entryMode
            : 'guided'
        const plcProgramMode: PlcProgramMode | undefined =
          entry.plcProgramMode === 'demo' ||
          entry.plcProgramMode === 'guided' ||
          entry.plcProgramMode === 'autonomous'
            ? entry.plcProgramMode
            : undefined
        result[key] = {
          sceneId: entry.sceneId,
          modeKey: entry.modeKey,
          title: entry.title,
          wiringMode:
            entry.wiringMode === 'SOFT_IO_MAPPING' ? 'SOFT_IO_MAPPING' : 'FULL_CABINET_WIRING',
          entryMode,
          ...(plcProgramMode ? { plcProgramMode } : {}),
          wireCount: typeof entry.wireCount === 'number' ? entry.wireCount : 0,
          ...(typeof entry.targetWireCount === 'number'
            ? { targetWireCount: entry.targetWireCount }
            : {}),
          completedSteps: typeof entry.completedSteps === 'number' ? entry.completedSteps : 0,
          totalSteps: typeof entry.totalSteps === 'number' ? entry.totalSteps : 5,
          updatedAtIso:
            typeof entry.updatedAtIso === 'string' ? entry.updatedAtIso : new Date().toISOString(),
          filePath: typeof entry.filePath === 'string' ? entry.filePath : null,
          ...(typeof entry.hasSavedLadderProgram === 'boolean'
            ? { hasSavedLadderProgram: entry.hasSavedLadderProgram }
            : {}),
          ...(typeof entry.hasCustomParameters === 'boolean'
            ? { hasCustomParameters: entry.hasCustomParameters }
            : {}),
        }
      }
    }
    return result
  } catch {
    return {}
  }
}

/** In-memory per-(sceneId, modeKey) snapshot cache for instantaneous cross-course switching. */
const memoryDraftSnapshots = new Map<string, PlcProject>()

function persistSceneDraftsIndex(drafts: Readonly<Record<string, SceneDraftSummary>>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(SCENE_DRAFTS_STORAGE_KEY, JSON.stringify(drafts))
  } catch {
    // Ignore storage quota errors
  }
}

function rebuildProgressFromDrafts(
  drafts: Readonly<Record<string, SceneDraftSummary>>,
): Record<string, SceneProgressSummary> {
  const byScene: Record<string, SceneProgressSummary> = {}
  for (const d of Object.values(drafts)) {
    const prev = byScene[d.sceneId]
    if (!prev || d.updatedAtIso > prev.updatedAtIso) {
      byScene[d.sceneId] = {
        completedSteps: d.completedSteps,
        totalSteps: d.totalSteps,
        wireCount: d.wireCount,
        ...(d.targetWireCount !== undefined ? { targetWireCount: d.targetWireCount } : {}),
        modeKey: d.modeKey,
        updatedAtIso: d.updatedAtIso,
      }
    }
  }
  return byScene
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
        ...(parsed.plcProgramMode === 'demo' ||
        parsed.plcProgramMode === 'guided' ||
        parsed.plcProgramMode === 'autonomous'
          ? { plcProgramMode: parsed.plcProgramMode }
          : {}),
        wireCount: typeof parsed.wireCount === 'number' ? parsed.wireCount : 0,
        ...(typeof parsed.targetWireCount === 'number'
          ? { targetWireCount: parsed.targetWireCount }
          : {}),
        completedSteps: typeof parsed.completedSteps === 'number' ? parsed.completedSteps : 0,
        totalSteps: typeof parsed.totalSteps === 'number' ? parsed.totalSteps : 5,
        updatedAtIso:
          typeof parsed.updatedAtIso === 'string' ? parsed.updatedAtIso : new Date().toISOString(),
        filePath: typeof parsed.filePath === 'string' ? parsed.filePath : null,
        ...(typeof parsed.hasSavedLadderProgram === 'boolean'
          ? { hasSavedLadderProgram: parsed.hasSavedLadderProgram }
          : {}),
        ...(typeof parsed.hasCustomParameters === 'boolean'
          ? { hasCustomParameters: parsed.hasCustomParameters }
          : {}),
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
  if (raw === 'meter') return 'fault'
  const valid: readonly WorkbenchDrawerTab[] = [
    'control',
    'assembly',
    'fault',
    'pedia',
    'plc',
    'monitor',
  ]
  return valid.includes(raw as WorkbenchDrawerTab) ? (raw as WorkbenchDrawerTab) : fallback
}

function readStoredQuickTargetAutoOpen(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const val = window.localStorage.getItem(QUICK_TARGET_AUTO_OPEN_KEY)
    return val === '1'
  } catch {
    return false
  }
}

function readStoredShow3dControlHint(): boolean {
  if (typeof window === 'undefined') return true
  try {
    const val = window.localStorage.getItem(SHOW_3D_CONTROL_HINT_KEY)
    return val === null ? true : val === '1'
  } catch {
    return true
  }
}

export function resolveInitialBootParams(search: string): {
  readonly surface: AppSurface
  readonly theme: ViewportTheme
  readonly leftDockOpen: boolean
  readonly leftDockTab: LeftDockTab
  readonly bottomDockOpen: boolean
  readonly bottomDockTab: BottomDockTab
  readonly drawerOpen: boolean
  readonly drawerTab: WorkbenchDrawerTab
  readonly layoutPreset: WorkbenchLayoutPreset
  readonly electricalEntryMode: ElectricalEntryMode
  readonly plcProgramMode: PlcProgramMode
  readonly selectedPediaId: string
  readonly resolvedScene: ResolvedBootScene
  readonly initialBenchMeter: BenchMeterId | null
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
          : rawView === 'ladder-popout'
            ? 'ladder-popout'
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

  const resolvedScene = resolveSceneDescriptor(params.get('scene'))
  const rawEntry = params.get('mode')
  const electricalEntryMode: ElectricalEntryMode =
    rawEntry === 'autonomous' || rawEntry === 'demo' || rawEntry === 'troubleshoot'
      ? rawEntry
      : 'guided'

  const rawPlcMode = params.get('plcMode')
  const plcProgramMode: PlcProgramMode =
    rawPlcMode === 'guided' || rawPlcMode === 'autonomous' ? rawPlcMode : 'demo'

  const rawPreset = params.get('preset')
  let layoutPreset: WorkbenchLayoutPreset =
    rawPreset === 'wiring' ||
    rawPreset === 'schematic' ||
    rawPreset === 'meter_fault' ||
    rawPreset === 'focus_3d' ||
    rawPreset === 'plc_coding'
      ? rawPreset
      : electricalEntryMode === 'troubleshoot'
        ? 'meter_fault'
        : resolvedScene.defaultPreset

  let leftDockOpen =
    layoutPreset === 'wiring' ||
    layoutPreset === 'schematic' ||
    (!resolvedScene.isAutomation && layoutPreset === 'meter_fault')
  const leftDockTab: LeftDockTab = 'guide'
  // Bottom wide dock defaults to collapsed on boot unless explicitly opened via schematic/plc_coding preset/query
  let bottomDockOpen =
    layoutPreset === 'schematic' ||
    layoutPreset === 'plc_coding' ||
    params.get('bottom') === 'open'
  let bottomDockTab: BottomDockTab =
    layoutPreset === 'plc_coding' && resolvedScene.isAutomation
      ? 'ladder'
      : resolvedScene.isAutomation
        ? 'plc_io'
        : 'schematic'
  let drawerOpen =
    layoutPreset === 'meter_fault' ||
    (!resolvedScene.isAutomation &&
      (layoutPreset === 'wiring' || layoutPreset === 'schematic') &&
      params.get('drawer') !== 'closed') ||
    (resolvedScene.isAutomation && layoutPreset !== 'plc_coding' && params.get('drawer') !== 'closed')
  let initialBenchMeter: BenchMeterId | null =
    !resolvedScene.isAutomation && (layoutPreset === 'meter_fault' || electricalEntryMode === 'troubleshoot')
      ? 'dmm'
      : null

  const queryBottom = params.get('bottom')
  if (queryBottom === 'schematic' || queryBottom === 'plc_io' || queryBottom === 'ladder') {
    bottomDockOpen = true
    bottomDockTab = queryBottom
    if (queryBottom === 'ladder' && resolvedScene.isAutomation && !rawPreset) {
      layoutPreset = 'plc_coding'
      leftDockOpen = false
      drawerOpen = false
    }
  } else if (queryBottom === 'meter') {
    // Legacy ?bottom=meter maps cleanly to Scheme B 3D bench DMM + corner card
    bottomDockOpen = false
    if (!resolvedScene.isAutomation) initialBenchMeter = 'dmm'
  } else if (queryBottom === 'closed') {
    bottomDockOpen = false
  }

  const queryDrawer = params.get('drawer')
  if (queryDrawer === 'closed') {
    drawerOpen = false
  } else if (queryDrawer === 'meter') {
    if (!resolvedScene.isAutomation) initialBenchMeter = 'dmm'
  } else if (queryDrawer) {
    drawerOpen = true
  }
  const queryMeter = params.get('meter')
  if (queryMeter === 'dmm' || queryMeter === 'clamp' || queryMeter === 'tacho') {
    initialBenchMeter = queryMeter
  }
  const drawerTab = normalizeDrawerTabParam(
    queryDrawer,
    electricalEntryMode === 'troubleshoot'
      ? 'fault'
      : !resolvedScene.isAutomation && (electricalEntryMode === 'guided' || electricalEntryMode === 'autonomous')
        ? 'assembly'
        : !resolvedScene.isAutomation && electricalEntryMode === 'demo'
          ? 'control'
          : resolvedScene.defaultDrawerTab,
  )
  if (resolvedScene.isAutomation && !rawPreset && queryBottom !== 'ladder') {
    leftDockOpen = false
    drawerOpen = queryDrawer === 'closed' ? false : true
    layoutPreset = drawerOpen ? 'meter_fault' : 'focus_3d'
  }

  const selectedPediaId = params.get('device') || DEFAULT_PEDIA_DEVICE_ID

  return {
    surface,
    theme,
    leftDockOpen,
    leftDockTab,
    bottomDockOpen,
    bottomDockTab,
    drawerOpen,
    drawerTab,
    layoutPreset,
    electricalEntryMode,
    plcProgramMode,
    selectedPediaId,
    resolvedScene,
    initialBenchMeter,
  }
}

const boot = resolveInitialBootParams(typeof window !== 'undefined' ? window.location.search : '')

/** Monotonic sequence guarding out-of-order async autosave completions. */
let latestAutosaveSeq = 0

function persistLightweightRecentIndex(session: RecentTrainingSession): void {
  if (typeof window === 'undefined') return
  try {
    const { projectSnapshot: _omit, ...lite } = session
    window.localStorage.setItem(RECENT_SESSION_STORAGE_KEY, JSON.stringify(lite))
  } catch {
    // Ignore storage sandbox errors
  }
}

function clearStoredRecentIndex(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(RECENT_SESSION_STORAGE_KEY)
  } catch {
    // Ignore storage sandbox errors
  }
}

export const useWorkbenchStore = create<WorkbenchStoreState>((set, get) => ({
  surface: boot.surface,
  theme: boot.theme,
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
  plcProgramMode: boot.plcProgramMode,
  ladderDirty: false,
  layoutPreset: boot.layoutPreset,
  leftDockOpen: boot.leftDockOpen,
  leftDockTab: boot.leftDockTab,
  bottomDockOpen: boot.bottomDockOpen,
  bottomDockTab: boot.bottomDockTab,
  drawerOpen: boot.drawerOpen,
  drawerTab: boot.drawerTab,
  rightDockWidthPx: 260,
  commandPaletteOpen: false,
  selectedWireId: null,
  activeTool:
    !boot.resolvedScene.isAutomation &&
    (boot.electricalEntryMode === 'guided' || boot.electricalEntryMode === 'autonomous')
      ? 'wire'
      : 'select',
  wirePhase: 'L1',
  wireCrossSectionMm2: 2.5,
  wireFerrule: 'PIN',
  wireLabelTube: '',
  wireAutoSpecLocked: false,
  constructionMode: 'strict',
  meterRange: 'VAC',
  activeBenchMeter: boot.initialBenchMeter,
  benchMeters: createDefaultBenchMetersState(
    boot.resolvedScene.isAutomation,
    boot.initialBenchMeter,
    boot.resolvedScene.sceneId === 'E-03',
  ),
  benchCardCollapsed: false,
  benchZoomModalOpen: false,
  layoutArrangeMode: false,
  audioMuted: benchAudio.isMuted(),
  quickTargetAutoOpen: readStoredQuickTargetAutoOpen(),
  show3dControlHint: readStoredShow3dControlHint(),
  machineDisableOnboarding: false,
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
  autosaveError: null,
  recentSession: readStoredRecentSession(),
  sceneProgressById: readStoredSceneProgress(),
  sceneDraftsByKey: readStoredSceneDrafts(),

  setTheme: (theme) => set({ theme }),
  toggleTheme: () => set((s) => ({ theme: s.theme === 'light' ? 'dark' : 'light' })),

  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setSelectedWireId: (selectedWireId) => set({ selectedWireId }),

  openPedia: (deviceId) =>
    set((s) => ({
      surface: 'pedia',
      selectedPediaId: deviceId ?? s.selectedPediaId,
      notice: null,
    })),

  setSelectedPediaId: (selectedPediaId) => set({ selectedPediaId }),

  openScene: (sceneId, name, wiringMode, entryMode = 'guided', options) =>
    set((s) => {
      if (sceneId === 'PEDIA-PREVIEW') {
        return { surface: 'pedia', notice: null }
      }
      const resolved = resolveSceneDescriptor(sceneId)
      const effectiveMode = wiringMode ?? resolved.wiringMode
      const isAuto = resolved.isAutomation
      const openCoding = Boolean(isAuto && options?.openLadderCoding)
      const nextPlcMode: PlcProgramMode = options?.plcMode ?? 'demo'
      const nextPreset: WorkbenchLayoutPreset = openCoding
        ? 'plc_coding'
        : isAuto
          ? 'focus_3d'
          : entryMode === 'troubleshoot'
            ? 'meter_fault'
            : 'wiring'
      const nextDrawerTab: WorkbenchDrawerTab = isAuto
        ? 'plc'
        : entryMode === 'troubleshoot'
          ? 'fault'
          : entryMode === 'guided' || entryMode === 'autonomous'
            ? 'assembly'
            : entryMode === 'demo'
              ? 'control'
              : resolved.defaultDrawerTab

      return {
        surface: 'workbench',
        activeProject: makeDefaultProject(resolved.sceneId, name ?? resolved.name, effectiveMode),
        projectSessionNonce: s.projectSessionNonce + 1,
        activeFilePath: null,
        dirty: false,
        electricalEntryMode: entryMode,
        plcProgramMode: nextPlcMode,
        ladderDirty: false,
        layoutPreset: nextPreset,
        leftDockOpen: !isAuto,
        leftDockTab: 'guide',
        bottomDockOpen: openCoding,
        bottomDockTab: openCoding ? 'ladder' : isAuto ? 'plc_io' : 'schematic',
        drawerOpen: openCoding ? false : true,
        drawerTab: nextDrawerTab,
        activeBenchMeter: !isAuto && entryMode === 'troubleshoot' ? 'dmm' : null,
        benchMeters: createDefaultBenchMetersState(isAuto, null, resolved.sceneId === 'E-03'),
        benchCardCollapsed: false,
        benchZoomModalOpen: false,
        layoutArrangeMode: false,
        selectedWireId: null,
        activeTool: !isAuto && (entryMode === 'guided' || entryMode === 'autonomous') ? 'wire' : 'select',
        wireAutoSpecLocked: false,
        notice: null,
      }
    }),

  setElectricalEntryMode: (electricalEntryMode) => set({ electricalEntryMode }),
  setPlcProgramMode: (plcProgramMode) => set({ plcProgramMode }),
  setLadderDirty: (ladderDirty) => set({ ladderDirty }),

  loadProject: (original, filePath, options) =>
    set((s) => {
      const project = migrateGuidedPrograms(migrateElectricalRails(original))
      const resolved = resolveSceneDescriptor(project.sceneId)
      const isExam = Boolean(project.encryptedFaults)
      const nextEntryMode: ElectricalEntryMode =
        options?.entryMode ??
        (isExam
          ? 'troubleshoot'
          : (project.entryMode ?? (project.wires.length > 0 ? 'demo' : 'guided')))
      const isTroubleshoot = isExam || nextEntryMode === 'troubleshoot'
      const reconciledProject =
        isBenchmarkAutomationSceneId(project.sceneId) && project.components.length > 0
          ? (() => {
              const r = reconcileAutomationSceneComponents(project.sceneId, project.components)
              return r.changed ? { ...project, components: r.components } : project
            })()
          : project
      const savedProgram = reconciledProject.plcPrograms?.[reconciledProject.sceneId]
      const nextPlcMode: PlcProgramMode = options?.plcMode ?? savedProgram?.mode ?? 'demo'
      const hasSavedLadder = Boolean(
        resolved.isAutomation && (options?.openLadderCoding || savedProgram || nextPlcMode !== 'demo'),
      )
      return {
        surface: 'workbench',
        activeProject: reconciledProject,
        projectSessionNonce: s.projectSessionNonce + 1,
        activeFilePath: filePath,
        dirty: false,
        electricalEntryMode: nextEntryMode,
        plcProgramMode: nextPlcMode,
        ladderDirty: false,
        layoutPreset: isTroubleshoot
          ? 'meter_fault'
          : hasSavedLadder
            ? 'plc_coding'
            : resolved.isAutomation
              ? 'focus_3d'
              : 'wiring',
        leftDockOpen: !resolved.isAutomation,
        leftDockTab: 'guide',
        bottomDockOpen: hasSavedLadder,
        bottomDockTab: hasSavedLadder ? 'ladder' : resolved.isAutomation ? 'plc_io' : 'schematic',
        drawerOpen: hasSavedLadder ? false : true,
        drawerTab: isTroubleshoot
          ? 'fault'
          : !resolved.isAutomation && (nextEntryMode === 'guided' || nextEntryMode === 'autonomous')
            ? 'assembly'
            : !resolved.isAutomation && nextEntryMode === 'demo'
              ? 'control'
              : resolved.defaultDrawerTab,
        activeBenchMeter: !resolved.isAutomation && isTroubleshoot ? 'dmm' : null,
        meterRange: hydrateDmmRangeFromProject(project),
        benchMeters: hydrateBenchMetersFromProject(project, resolved.isAutomation),
        benchCardCollapsed: false,
        benchZoomModalOpen: false,
        layoutArrangeMode: false,
        activeTool:
          !resolved.isAutomation && (nextEntryMode === 'guided' || nextEntryMode === 'autonomous')
            ? 'wire'
            : 'select',
        selectedWireId: null,
        notice: {
          severity: savedProgram?.guidedBackup ? 'partial' : 'ok',
          code: 'project_loaded',
          message: savedProgram?.guidedBackup
            ? '旧答案无法自动迁移，原文已保留。请在引导编程中点击「查看旧草稿」。'
            : isExam
            ? `已加载加密考核工程「${project.name}」，请前往「排故」面板输入口令解锁考题`
            : `已加载工程「${project.name}」`,
        },
      }
    }),

  resumeRecentSession: async () => {
    const state = useWorkbenchStore.getState()
    const recent = state.recentSession
    if (!recent) return
    if (recent.projectSnapshot) {
      state.loadProject(recent.projectSnapshot, recent.filePath ?? null, {
        entryMode: recent.entryMode,
        plcMode: recent.plcProgramMode,
        openLadderCoding:
          recent.sceneId.startsWith('A-') &&
          Boolean(recent.plcProgramMode && recent.plcProgramMode !== 'demo'),
      })
      return
    }
    if (typeof window !== 'undefined' && window.plcDesktop?.autosave) {
      try {
        const res = await window.plcDesktop.autosave.load()
        if (res.draft?.projectSnapshot) {
          if (res.draft.sceneId === recent.sceneId) {
            useWorkbenchStore.getState().loadProject(
              res.draft.projectSnapshot,
              res.draft.filePath ?? recent.filePath ?? null,
              {
                entryMode: res.draft.entryMode,
                plcMode: res.draft.plcProgramMode,
                openLadderCoding:
                  res.draft.sceneId.startsWith('A-') &&
                  Boolean(res.draft.plcProgramMode && res.draft.plcProgramMode !== 'demo'),
              },
            )
            return
          }
          // Defense-in-depth: never silently open a mismatched older draft when index diverged
          const diskSession: RecentTrainingSession = {
            sceneId: res.draft.sceneId,
            title: res.draft.title,
            wiringMode: res.draft.wiringMode,
            entryMode: res.draft.entryMode,
            wireCount: res.draft.wireCount,
            completedSteps: res.draft.completedSteps,
            totalSteps: res.draft.totalSteps,
            updatedAtIso: res.draft.updatedAtIso,
            filePath: res.draft.filePath ?? null,
            projectSnapshot: res.draft.projectSnapshot,
          }
          persistLightweightRecentIndex(diskSession)
          const msg = `自动保存草稿与最近会话索引不一致（磁盘实际保存的是 ${res.draft.sceneId}·${res.draft.title}），已停止静默回退并同步「继续实训」记录，请确认后重新打开。`
          set({
            recentSession: diskSession,
            autosaveError: msg,
            notice: { severity: 'error', code: 'autosave_mismatch', message: msg },
          })
          notify(msg, { id: 'autosave-mismatch', severity: 'error' })
          return
        }
        if (res.corrupted) {
          const msg = '自动保存草稿文件已损坏，无法恢复原接线快照；已按空画布打开该场景。'
          set({
            autosaveError: res.reason ?? msg,
            notice: { severity: 'error', code: 'autosave_corrupted', message: msg },
          })
          notify(msg, { id: 'autosave-corrupted', severity: 'error' })
        }
        useWorkbenchStore
          .getState()
          .openScene(recent.sceneId, recent.title, recent.wiringMode, recent.entryMode)
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err)
        const msg = `读取自动保存草稿失败（${detail}），无法恢复上次保存的接线进度。`
        set({
          autosaveError: detail,
          notice: { severity: 'error', code: 'autosave_load_failed', message: msg },
        })
        notify(msg, { id: 'autosave-load-failed', severity: 'error' })
      }
      return
    }
    state.openScene(recent.sceneId, recent.title, recent.wiringMode, recent.entryMode)
  },

  loadScopedDraftSnapshot: async (sceneId, modeKey): Promise<PlcProject | null> => {
    const key = makeSceneDraftKey(sceneId, modeKey)
    const memSnap = memoryDraftSnapshots.get(key)
    if (memSnap) return memSnap
    const state = get()
    if (
      state.recentSession?.projectSnapshot &&
      state.recentSession.sceneId === sceneId &&
      resolveSessionModeKey(state.recentSession) === modeKey
    ) {
      memoryDraftSnapshots.set(key, state.recentSession.projectSnapshot)
      return state.recentSession.projectSnapshot
    }
    const autosaveApi = typeof window !== 'undefined' ? window.plcDesktop?.autosave : undefined
    if (autosaveApi?.loadSlot) {
      try {
        const res = await autosaveApi.loadSlot(sceneId, modeKey)
        if (res.draft?.projectSnapshot) {
          memoryDraftSnapshots.set(key, res.draft.projectSnapshot)
          return res.draft.projectSnapshot
        }
      } catch {
        // Fall through to browser storage / null
      }
    } else if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(`${BROWSER_DRAFT_SNAP_PREFIX}${key}`)
        if (raw) {
          const parsed = JSON.parse(raw) as PlcProject
          if (parsed && parsed.sceneId === sceneId && Array.isArray(parsed.components)) {
            memoryDraftSnapshots.set(key, parsed)
            return parsed
          }
        }
      } catch {
        // ignore
      }
    }
    return null
  },

  resumeSceneDraft: async (sceneId, modeKey, fallback): Promise<boolean> => {
    const key = makeSceneDraftKey(sceneId, modeKey)
    const state = get()
    const summary = state.sceneDraftsByKey[key]
    const applyLoaded = (
      snap: PlcProject,
      filePath: string | null,
      entryMode: ElectricalEntryMode,
      plcMode?: PlcProgramMode,
    ): boolean => {
      get().loadProject(snap, filePath, {
        entryMode,
        plcMode: plcMode ?? fallback.plcMode,
        openLadderCoding:
          fallback.openLadderCoding ??
          (sceneId.startsWith('A-') && Boolean((plcMode ?? fallback.plcMode) && (plcMode ?? fallback.plcMode) !== 'demo')),
      })
      return true
    }

    const memSnap = memoryDraftSnapshots.get(key)
    if (memSnap) {
      return applyLoaded(
        memSnap,
        summary?.filePath ?? null,
        summary?.entryMode ?? fallback.entryMode,
        summary?.plcProgramMode,
      )
    }

    if (
      state.recentSession?.projectSnapshot &&
      state.recentSession.sceneId === sceneId &&
      resolveSessionModeKey(state.recentSession) === modeKey
    ) {
      memoryDraftSnapshots.set(key, state.recentSession.projectSnapshot)
      return applyLoaded(
        state.recentSession.projectSnapshot,
        state.recentSession.filePath ?? null,
        state.recentSession.entryMode,
        state.recentSession.plcProgramMode,
      )
    }

    const autosaveApi = typeof window !== 'undefined' ? window.plcDesktop?.autosave : undefined
    if (autosaveApi?.loadSlot) {
      try {
        const res = await autosaveApi.loadSlot(sceneId, modeKey)
        if (res.draft?.projectSnapshot) {
          memoryDraftSnapshots.set(key, res.draft.projectSnapshot)
          return applyLoaded(
            res.draft.projectSnapshot,
            res.draft.filePath ?? summary?.filePath ?? null,
            res.draft.entryMode,
            res.draft.plcProgramMode,
          )
        }
      } catch {
        // Fall through to clean open below
      }
    } else if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(`${BROWSER_DRAFT_SNAP_PREFIX}${key}`)
        if (raw) {
          const parsed = JSON.parse(raw) as PlcProject
          if (parsed && parsed.sceneId === sceneId && Array.isArray(parsed.components)) {
            memoryDraftSnapshots.set(key, parsed)
            return applyLoaded(
              parsed,
              summary?.filePath ?? null,
              summary?.entryMode ?? fallback.entryMode,
              summary?.plcProgramMode,
            )
          }
        }
      } catch {
        // Ignore corrupt browser snapshot
      }
    }

    // No recoverable snapshot exists: prune stale index key so lobby never displays phantom progress!
    if (summary) {
      set((s) => {
        const nextDrafts = { ...s.sceneDraftsByKey }
        delete nextDrafts[key]
        const nextProgress = rebuildProgressFromDrafts(nextDrafts)
        persistSceneDraftsIndex(nextDrafts)
        if (typeof window !== 'undefined') {
          try {
            window.localStorage.setItem(SCENE_PROGRESS_STORAGE_KEY, JSON.stringify(nextProgress))
          } catch {
            // ignore
          }
        }
        return { sceneDraftsByKey: nextDrafts, sceneProgressById: nextProgress }
      })
    }

    get().openScene(
      sceneId,
      fallback.title,
      fallback.wiringMode,
      fallback.entryMode,
      {
        plcMode: fallback.plcMode,
        openLadderCoding: fallback.openLadderCoding,
      },
    )
    return false
  },

  clearSceneDraft: async (sceneId, modeKey) => {
    const key = makeSceneDraftKey(sceneId, modeKey)
    const removeMode = (snapshot: PlcProject) =>
      snapshot.sceneId === sceneId && sceneId.startsWith('A-') && (modeKey === 'guided' || modeKey === 'autonomous')
        ? withoutLadderDraftMode(snapshot, modeKey)
        : snapshot
    const desktopAutosave = typeof window !== 'undefined' ? window.plcDesktop?.autosave : undefined
    const result = await desktopAutosave?.clearSlot?.(sceneId, modeKey)
    if (result && !result.ok) throw new Error('autosave_clear_failed')
    memoryDraftSnapshots.delete(key)
    for (const [slot, snapshot] of memoryDraftSnapshots) {
      if (snapshot.sceneId === sceneId) memoryDraftSnapshots.set(slot, removeMode(snapshot))
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(`${BROWSER_DRAFT_SNAP_PREFIX}${key}`)
        if (!desktopAutosave && sceneId.startsWith('A-')) {
          for (const other of ['guided', 'autonomous', 'demo']) {
            const siblingKey = `${BROWSER_DRAFT_SNAP_PREFIX}${makeSceneDraftKey(sceneId, other)}`
            const raw = window.localStorage.getItem(siblingKey)
            if (raw) window.localStorage.setItem(siblingKey, JSON.stringify(removeMode(JSON.parse(raw))))
          }
        }
      } catch {
        // ignore
      }
    }
    set((s) => {
      const nextDrafts = { ...s.sceneDraftsByKey }
      delete nextDrafts[key]
      const nextProgress = rebuildProgressFromDrafts(nextDrafts)
      persistSceneDraftsIndex(nextDrafts)
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(SCENE_PROGRESS_STORAGE_KEY, JSON.stringify(nextProgress))
        } catch {
          // ignore
        }
      }
      const clearRecent =
        s.recentSession !== null &&
        s.recentSession.sceneId === sceneId &&
        resolveSessionModeKey(s.recentSession) === modeKey
      let nextRecent = s.recentSession
      if (clearRecent) {
        const remaining = Object.values(nextDrafts).sort((a, b) =>
          b.updatedAtIso.localeCompare(a.updatedAtIso),
        )
        const top = remaining[0]
        nextRecent = top
          ? {
              sceneId: top.sceneId,
              title: top.title,
              wiringMode: top.wiringMode,
              entryMode: top.entryMode,
              plcProgramMode: top.plcProgramMode,
              wireCount: top.wireCount,
              targetWireCount: top.targetWireCount,
              completedSteps: top.completedSteps,
              totalSteps: top.totalSteps,
              updatedAtIso: top.updatedAtIso,
              filePath: top.filePath ?? null,
              projectSnapshot: memoryDraftSnapshots.get(
                makeSceneDraftKey(top.sceneId, top.modeKey),
              ),
            }
          : null
        if (nextRecent) persistLightweightRecentIndex(nextRecent)
        else clearStoredRecentIndex()
      } else if (nextRecent?.projectSnapshot?.sceneId === sceneId) {
        const snapshot = removeMode(nextRecent.projectSnapshot)
        if (snapshot !== nextRecent.projectSnapshot) {
          nextRecent = { ...nextRecent, projectSnapshot: snapshot }
          if (desktopAutosave) persistLightweightRecentIndex(nextRecent)
          else if (typeof window !== 'undefined') {
            window.localStorage.setItem(RECENT_SESSION_STORAGE_KEY, JSON.stringify(nextRecent))
          }
        }
      }
      return {
        sceneDraftsByKey: nextDrafts,
        sceneProgressById: nextProgress,
        recentSession: nextRecent,
      }
    })
  },

  hydrateAutosaveDraft: async () => {
    if (typeof window === 'undefined' || !window.plcDesktop?.autosave) return
    try {
      const [res, listed] = await Promise.all([
        window.plcDesktop.autosave.load(),
        window.plcDesktop.autosave.list
          ? window.plcDesktop.autosave.list().catch(() => null)
          : Promise.resolve(null),
      ])
      if (listed && Array.isArray(listed.drafts)) {
        const diskDrafts: Record<string, SceneDraftSummary> = {}
        for (const item of listed.drafts) {
          const k = makeSceneDraftKey(item.sceneId, item.modeKey)
          diskDrafts[k] = {
            sceneId: item.sceneId,
            modeKey: item.modeKey,
            title: item.title,
            wiringMode: item.wiringMode,
            entryMode: item.entryMode,
            ...(item.plcProgramMode ? { plcProgramMode: item.plcProgramMode } : {}),
            wireCount: item.wireCount,
            ...(item.targetWireCount !== undefined
              ? { targetWireCount: item.targetWireCount }
              : {}),
            completedSteps: item.completedSteps,
            totalSteps: item.totalSteps,
            updatedAtIso: item.updatedAtIso,
            filePath: item.filePath ?? null,
            ...(item.hasSavedLadderProgram ? { hasSavedLadderProgram: true } : {}),
            ...(item.hasCustomParameters ? { hasCustomParameters: true } : {}),
          }
        }
        const reconciledProgress = rebuildProgressFromDrafts(diskDrafts)
        persistSceneDraftsIndex(diskDrafts)
        try {
          window.localStorage.setItem(
            SCENE_PROGRESS_STORAGE_KEY,
            JSON.stringify(reconciledProgress),
          )
        } catch {
          // ignore
        }
        set({
          sceneDraftsByKey: diskDrafts,
          sceneProgressById: reconciledProgress,
        })
      }
      if (res.corrupted) {
        clearStoredRecentIndex()
        const msg = '检测到上次自动保存草稿已损坏，已隔离损坏文件；请使用手动工程文件或重新进入场景。'
        set((s) => ({
          recentSession: s.recentSession?.projectSnapshot ? s.recentSession : null,
          autosaveError: res.reason ?? msg,
          notice: { severity: 'error', code: 'autosave_corrupted', message: msg },
        }))
        notify(msg, { id: 'autosave-corrupted', severity: 'error' })
        return
      }
      if (!res.draft) {
        set((s) => {
          if (s.recentSession && !s.recentSession.projectSnapshot) {
            clearStoredRecentIndex()
            return { recentSession: null }
          }
          return s
        })
        return
      }
      const draft = res.draft
      const draftModeKey = resolveSessionModeKey(draft)
      const draftHasSavedLadder = Boolean(
        draft.hasSavedLadderProgram ||
          (draft.sceneId.startsWith('A-') &&
            (draftModeKey === 'guided' || draftModeKey === 'autonomous') &&
            resolveSavedLadderSourceForMode(
              draft.projectSnapshot.plcPrograms?.[draft.sceneId],
              draftModeKey,
            )),
      )
      const draftHasCustomParams = Boolean(
        draft.hasCustomParameters ||
          hasElectricalProjectCustomizations(draft.projectSnapshot) ||
          (draft.sceneId.startsWith('A-') && draft.projectSnapshot.driver !== 'BUILTIN_IEC'),
      )
      const diskSession: RecentTrainingSession = {
        sceneId: draft.sceneId,
        title: draft.title,
        wiringMode: draft.wiringMode,
        entryMode: draft.entryMode,
        ...(draft.plcProgramMode ? { plcProgramMode: draft.plcProgramMode } : {}),
        wireCount: draft.wireCount,
        ...(draft.targetWireCount !== undefined ? { targetWireCount: draft.targetWireCount } : {}),
        completedSteps: draft.completedSteps,
        totalSteps: draft.totalSteps,
        updatedAtIso: draft.updatedAtIso,
        filePath: draft.filePath ?? null,
        ...(draftHasSavedLadder ? { hasSavedLadderProgram: true } : {}),
        ...(draftHasCustomParams ? { hasCustomParameters: true } : {}),
        projectSnapshot: draft.projectSnapshot,
      }
      const modeKey = resolveSessionModeKey(diskSession)
      memoryDraftSnapshots.set(makeSceneDraftKey(draft.sceneId, modeKey), draft.projectSnapshot)
      set((s) => {
        const nextDrafts = { ...s.sceneDraftsByKey }
        const diskKey = makeSceneDraftKey(draft.sceneId, modeKey)
        if (nextDrafts[diskKey]) {
          nextDrafts[diskKey] = {
            ...nextDrafts[diskKey]!,
            ...(draftHasSavedLadder ? { hasSavedLadderProgram: true } : {}),
            ...(draftHasCustomParams ? { hasCustomParameters: true } : {}),
          }
          persistSceneDraftsIndex(nextDrafts)
        }
        const cur = s.recentSession
        // Keep in-memory session only if it already holds a newer committed snapshot
        if (cur && cur.updatedAtIso > draft.updatedAtIso && cur.projectSnapshot) {
          return { sceneDraftsByKey: nextDrafts }
        }
        persistLightweightRecentIndex(diskSession)
        return {
          recentSession: diskSession,
          sceneDraftsByKey: nextDrafts,
          autosaveError: null,
        }
      })
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err)
      const msg = `启动加载自动保存草稿失败（${detail}）。`
      set({
        autosaveError: detail,
        notice: { severity: 'error', code: 'autosave_load_failed', message: msg },
      })
      notify(msg, { id: 'autosave-load-failed', severity: 'error' })
    }
  },

  clearAutosaveDraft: async () => {
    if (typeof window !== 'undefined' && window.plcDesktop?.autosave) {
      await window.plcDesktop.autosave.clear().catch(() => {})
    }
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
      const isAuto = resolveSceneDescriptor(s.activeProject.sceneId).isAutomation
      switch (preset) {
        case 'wiring':
          return {
            layoutPreset: 'wiring',
            leftDockOpen: true,
            leftDockTab: 'guide',
            bottomDockOpen: false,
            drawerOpen: !isAuto,
            ...(!isAuto
              ? {
                  drawerTab:
                    s.electricalEntryMode === 'demo'
                      ? ('control' as const)
                      : ('assembly' as const),
                }
              : {}),
            ...(
              !isAuto &&
              (s.electricalEntryMode === 'guided' || s.electricalEntryMode === 'autonomous') &&
              s.activeTool === 'select'
                ? { activeTool: 'wire' as const }
                : {}
            ),
          }
        case 'schematic':
          return {
            layoutPreset: 'schematic',
            leftDockOpen: !isAuto,
            leftDockTab: 'guide',
            bottomDockOpen: true,
            bottomDockTab: isAuto ? 'plc_io' : 'schematic',
            drawerOpen: false,
          }
        case 'meter_fault':
          return {
            layoutPreset: 'meter_fault',
            leftDockOpen: !isAuto,
            bottomDockOpen: false,
            bottomDockTab: isAuto ? 'plc_io' : 'schematic',
            drawerOpen: true,
            drawerTab: isAuto ? 'plc' : 'fault',
            ...(!isAuto
              ? {
                  activeTool: 'select' as const,
                  activeBenchMeter: 'dmm' as const,
                  benchCardCollapsed: false,
                  benchMeters: {
                    ...s.benchMeters,
                    dmm: { ...s.benchMeters.dmm, deployed: true },
                  },
                }
              : {}),
          }
        case 'focus_3d':
          return {
            layoutPreset: 'focus_3d',
            leftDockOpen: false,
            bottomDockOpen: false,
            drawerOpen: false,
          }
        case 'plc_coding':
          return {
            layoutPreset: 'plc_coding',
            leftDockOpen: false,
            bottomDockOpen: true,
            bottomDockTab: isAuto ? 'ladder' : 'schematic',
            drawerOpen: false,
          }
      }
    }),

  setLeftDockOpen: (leftDockOpen) => set({ leftDockOpen }),
  setLeftDockTab: (leftDockTab) =>
    set((s) =>
      leftDockTab === 'schematic'
        ? {
            leftDockTab: 'guide',
            bottomDockOpen: true,
            bottomDockTab: 'schematic',
            layoutPreset: 'schematic',
          }
        : { leftDockTab, leftDockOpen: s.leftDockOpen },
    ),
  openLeftDockTab: (leftDockTab) =>
    set(() =>
      leftDockTab === 'schematic'
        ? {
            leftDockTab: 'guide',
            bottomDockOpen: true,
            bottomDockTab: 'schematic',
            layoutPreset: 'schematic',
          }
        : {
            leftDockTab: 'guide',
            leftDockOpen: true,
            layoutPreset: 'wiring',
          },
    ),

  setBottomDockOpen: (bottomDockOpen) => set({ bottomDockOpen }),
  setBottomDockTab: (bottomDockTab) => set({ bottomDockTab }),
  openBottomDockTab: (bottomDockTab) =>
    set({
      bottomDockOpen: true,
      bottomDockTab,
      ...(bottomDockTab === 'schematic' ? { layoutPreset: 'schematic' as const } : {}),
    }),
  toggleBottomDock: () => set((s) => ({ bottomDockOpen: !s.bottomDockOpen })),

  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
  setRightDockWidthPx: (widthPx) =>
    set((s) => {
      const clamped = Math.max(244, Math.min(480, Math.round(widthPx)))
      return Math.abs(s.rightDockWidthPx - clamped) >= 2 ? { rightDockWidthPx: clamped } : s
    }),
  toggleDrawer: () => set((s) => ({ drawerOpen: !s.drawerOpen })),
  openDrawerTab: (drawerTab) =>
    set({
      drawerTab,
      drawerOpen: true,
    }),
  setActiveTool: (activeTool) => set({ activeTool }),
  setWirePhase: (wirePhase, manual = false) =>
    set((s) => ({ wirePhase, wireAutoSpecLocked: manual ? true : s.wireAutoSpecLocked })),
  setWireCrossSectionMm2: (wireCrossSectionMm2, manual = false) =>
    set((s) => ({ wireCrossSectionMm2, wireAutoSpecLocked: manual ? true : s.wireAutoSpecLocked })),
  setWireFerrule: (wireFerrule) => set({ wireFerrule }),
  setWireLabelTube: (wireLabelTube) => set({ wireLabelTube }),
  setWireAutoSpecLocked: (wireAutoSpecLocked) => set({ wireAutoSpecLocked }),
  setConstructionMode: (constructionMode) =>
    set((s) => {
      if (constructionMode !== 'fast') return { constructionMode }
      const nextMeters: BenchMetersRuntimeState = {
        ...s.benchMeters,
        dmm: { ...s.benchMeters.dmm, redJack: 'V_OHM', blackJack: 'COM' },
      }
      return {
        constructionMode,
        benchMeters: nextMeters,
        activeProject: {
          ...s.activeProject,
          benchMeters: serializeBenchMetersToProject(nextMeters, s.meterRange),
        },
      }
    }),
  setMeterRange: (meterRange) =>
    set((s) => ({
      meterRange,
      activeProject: {
        ...s.activeProject,
        benchMeters: serializeBenchMetersToProject(s.benchMeters, meterRange),
      },
      dirty: true,
    })),
  setActiveBenchMeter: (activeBenchMeter) => set({ activeBenchMeter }),
  activateBenchMeter: (meterId) =>
    set((s) => {
      const nextMeters: BenchMetersRuntimeState = {
        ...s.benchMeters,
        [meterId]: { ...s.benchMeters[meterId], deployed: true },
      }
      return {
        activeBenchMeter: meterId,
        benchCardCollapsed: false,
        ...(s.activeTool === 'wire' ? { activeTool: 'select' as const } : {}),
        benchMeters: nextMeters,
        activeProject: {
          ...s.activeProject,
          benchMeters: serializeBenchMetersToProject(nextMeters, s.meterRange),
        },
        dirty: true,
      }
    }),
  setBenchMeterDeployed: (meterId, deployed) =>
    set((s) => {
      const nextMeters: BenchMetersRuntimeState = {
        ...s.benchMeters,
        [meterId]: { ...s.benchMeters[meterId], deployed },
      }
      return {
        benchMeters: nextMeters,
        activeBenchMeter: !deployed && s.activeBenchMeter === meterId ? null : s.activeBenchMeter,
        activeProject: {
          ...s.activeProject,
          benchMeters: serializeBenchMetersToProject(nextMeters, s.meterRange),
        },
        dirty: true,
      }
    }),
  setBenchMeterPosition: (meterId, position) =>
    set((s) => {
      const nextMeters: BenchMetersRuntimeState = {
        ...s.benchMeters,
        [meterId]: { ...s.benchMeters[meterId], position: [...position] },
      }
      return {
        benchMeters: nextMeters,
        activeProject: {
          ...s.activeProject,
          benchMeters: serializeBenchMetersToProject(nextMeters, s.meterRange),
        },
        dirty: true,
      }
    }),
  setDmmJacks: (patch) =>
    set((s) => {
      const nextMeters: BenchMetersRuntimeState = {
        ...s.benchMeters,
        dmm: {
          ...s.benchMeters.dmm,
          ...(patch.redJack !== undefined ? { redJack: patch.redJack } : {}),
          ...(patch.blackJack !== undefined ? { blackJack: patch.blackJack } : {}),
        },
      }
      return {
        benchMeters: nextMeters,
        activeProject: {
          ...s.activeProject,
          benchMeters: serializeBenchMetersToProject(nextMeters, s.meterRange),
        },
        dirty: true,
      }
    }),
  setBenchCardCollapsed: (benchCardCollapsed) => set({ benchCardCollapsed }),
  setBenchZoomModalOpen: (benchZoomModalOpen) => set({ benchZoomModalOpen }),
  setLayoutArrangeMode: (layoutArrangeMode) =>
    set((s) => ({
      layoutArrangeMode,
      ...(layoutArrangeMode && s.activeTool !== 'select' ? { activeTool: 'select' as const } : {}),
    })),
  setAudioMuted: (audioMuted) => {
    benchAudio.setMuted(audioMuted)
    set({ audioMuted })
  },
  setQuickTargetAutoOpen: (quickTargetAutoOpen) => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(QUICK_TARGET_AUTO_OPEN_KEY, quickTargetAutoOpen ? '1' : '0')
      } catch {
        // Ignore storage errors
      }
    }
    set({ quickTargetAutoOpen })
  },
  setShow3dControlHint: (show3dControlHint) => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(SHOW_3D_CONTROL_HINT_KEY, show3dControlHint ? '1' : '0')
      } catch {
        // Ignore storage errors
      }
    }
    set({ show3dControlHint })
  },
  setMachineDisableOnboarding: (machineDisableOnboarding) => set({ machineDisableOnboarding }),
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
  saveRecentSession: async (recentSession) => {
    const modeKey = resolveSessionModeKey(recentSession)
    const draftKey = makeSceneDraftKey(recentSession.sceneId, modeKey)
    const hasSavedLadderProgram = Boolean(
      recentSession.hasSavedLadderProgram ||
        (recentSession.sceneId.startsWith('A-') &&
          (modeKey === 'guided' || modeKey === 'autonomous') &&
          resolveSavedLadderSourceForMode(
            recentSession.projectSnapshot?.plcPrograms?.[recentSession.sceneId],
            modeKey,
          )),
    )
    if (
      !hasSavedLadderProgram && recentSession.sceneId.startsWith('A-') &&
      (modeKey === 'guided' || modeKey === 'autonomous') && get().sceneDraftsByKey[draftKey]?.hasSavedLadderProgram
    ) return false
    const hasCustomParameters = Boolean(
      recentSession.hasCustomParameters ||
        (recentSession.projectSnapshot &&
          (hasElectricalProjectCustomizations(recentSession.projectSnapshot) ||
            (recentSession.sceneId.startsWith('A-') &&
              recentSession.projectSnapshot.driver !== 'BUILTIN_IEC'))),
    )
    const enrichedSession: RecentTrainingSession = {
      ...recentSession,
      ...(hasSavedLadderProgram ? { hasSavedLadderProgram: true } : {}),
      ...(hasCustomParameters ? { hasCustomParameters: true } : {}),
    }
    const commitSessionIndex = (): void => {
      if (enrichedSession.projectSnapshot) {
        memoryDraftSnapshots.set(draftKey, enrichedSession.projectSnapshot)
      }
      set((s) => {
        const nextDrafts: Record<string, SceneDraftSummary> = {
          ...s.sceneDraftsByKey,
          [draftKey]: {
            sceneId: enrichedSession.sceneId,
            modeKey,
            title: enrichedSession.title,
            wiringMode: enrichedSession.wiringMode,
            entryMode: enrichedSession.entryMode,
            ...(enrichedSession.plcProgramMode
              ? { plcProgramMode: enrichedSession.plcProgramMode }
              : {}),
            wireCount: enrichedSession.wireCount,
            ...(enrichedSession.targetWireCount !== undefined
              ? { targetWireCount: enrichedSession.targetWireCount }
              : {}),
            completedSteps: enrichedSession.completedSteps,
            totalSteps: enrichedSession.totalSteps,
            updatedAtIso: enrichedSession.updatedAtIso,
            filePath: enrichedSession.filePath ?? null,
            ...(hasSavedLadderProgram ? { hasSavedLadderProgram: true } : {}),
            ...(hasCustomParameters ? { hasCustomParameters: true } : {}),
          },
        }
        const nextProgress: Record<string, SceneProgressSummary> = {
          ...s.sceneProgressById,
          [enrichedSession.sceneId]: {
            completedSteps: enrichedSession.completedSteps,
            totalSteps: enrichedSession.totalSteps,
            wireCount: enrichedSession.wireCount,
            ...(enrichedSession.targetWireCount !== undefined
              ? { targetWireCount: enrichedSession.targetWireCount }
              : {}),
            modeKey,
            updatedAtIso: enrichedSession.updatedAtIso,
          },
        }
        persistSceneDraftsIndex(nextDrafts)
        if (typeof window !== 'undefined') {
          try {
            window.localStorage.setItem(SCENE_PROGRESS_STORAGE_KEY, JSON.stringify(nextProgress))
          } catch {
            // Ignore storage quota errors
          }
        }
        return {
          recentSession: enrichedSession,
          sceneDraftsByKey: nextDrafts,
          sceneProgressById: nextProgress,
          autosaveError: null,
        }
      })
    }

    const autosaveApi = typeof window !== 'undefined' ? window.plcDesktop?.autosave : undefined
    if (autosaveApi) {
      if (!enrichedSession.projectSnapshot) {
        // Without a full snapshot to commit to disk, only update progress if it matches the already-committed scene
        const cur = useWorkbenchStore.getState().recentSession
        if (cur && cur.sceneId === enrichedSession.sceneId) {
          persistLightweightRecentIndex({ ...enrichedSession, projectSnapshot: cur.projectSnapshot })
          commitSessionIndex()
          return true
        }
        return false
      }
      const seq = ++latestAutosaveSeq
      try {
        const result = await autosaveApi.save({
          sceneId: enrichedSession.sceneId,
          title: enrichedSession.title,
          wiringMode: enrichedSession.wiringMode,
          entryMode: enrichedSession.entryMode,
          ...(enrichedSession.plcProgramMode
            ? { plcProgramMode: enrichedSession.plcProgramMode }
            : {}),
          wireCount: enrichedSession.wireCount,
          ...(enrichedSession.targetWireCount !== undefined
            ? { targetWireCount: enrichedSession.targetWireCount }
            : {}),
          completedSteps: enrichedSession.completedSteps,
          totalSteps: enrichedSession.totalSteps,
          updatedAtIso: enrichedSession.updatedAtIso,
          filePath: enrichedSession.filePath ?? null,
          ...(hasSavedLadderProgram ? { hasSavedLadderProgram: true } : {}),
          ...(hasCustomParameters ? { hasCustomParameters: true } : {}),
          projectSnapshot: enrichedSession.projectSnapshot,
        })
        if (seq !== latestAutosaveSeq || result?.preserved) {
          return false
        }
        if (result?.ok) {
          persistLightweightRecentIndex(enrichedSession)
          commitSessionIndex()
          return true
        }
        const detail = result?.error ?? 'disk_write_failed'
        const msg = `自动保存草稿失败（${detail}），大厅「继续实训」已保留上次成功存档，请手动保存工程文件。`
        set({
          autosaveError: detail,
          notice: { severity: 'error', code: 'autosave_failed', message: msg },
        })
        notify(msg, { id: 'autosave-failed', severity: 'error' })
        return false
      } catch (err) {
        if (seq !== latestAutosaveSeq) {
          return false
        }
        const detail = err instanceof Error ? err.message : String(err)
        const msg = `自动保存草稿失败（${detail}），大厅「继续实训」已保留上次成功存档，请手动保存工程文件。`
        set({
          autosaveError: detail,
          notice: { severity: 'error', code: 'autosave_failed', message: msg },
        })
        notify(msg, { id: 'autosave-failed', severity: 'error' })
        return false
      }
    }

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(RECENT_SESSION_STORAGE_KEY, JSON.stringify(enrichedSession))
        if (enrichedSession.projectSnapshot) {
          window.localStorage.setItem(
            `${BROWSER_DRAFT_SNAP_PREFIX}${draftKey}`,
            JSON.stringify(enrichedSession.projectSnapshot),
          )
        }
        commitSessionIndex()
        return true
      } catch {
        // Fallback: if full project snapshot exceeds browser storage quota, persist lightweight metadata
        try {
          persistLightweightRecentIndex(enrichedSession)
          commitSessionIndex()
          return true
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err)
          const msg = `浏览器本地草稿保存失败（${detail}），请手动导出工程文件。`
          set({
            autosaveError: detail,
            notice: { severity: 'error', code: 'autosave_failed', message: msg },
          })
          notify(msg, { id: 'autosave-failed', severity: 'error' })
          return false
        }
      }
    }
    commitSessionIndex()
    return true
  },
}))
