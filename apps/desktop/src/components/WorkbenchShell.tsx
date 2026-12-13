import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import {
  assignDynamicIoSlots,
  detectIoMappingConflicts,
  generateDefaultIoTemplate,
  getCabinetDin35Rails,
  isWireFullyTightened,
  parsePlcProbeTarget,
  resolveDriverIoProfile,
  resolveLadderProgressForMode,
  resolveSavedLadderSourceForMode,
  terminalKey,
  tryPlaceOnDin35Rail,
  upsertScenePlcProgram,
  upsertScenePlcProgramProgress,
  validatePlcAddressForPort,
  type BenchMeterId,
  type Din35MountedSpan,
  type HmiProjectData,
  type IoMappingEntry,
  type ModbusBrandPreset,
  type MotorBridgeMode,
  type PlcAutoProbeCandidate,
  type PlcBrand,
  type PlcConnectionConfig,
  type PlcDriverKind,
  type PlcProgramMode,
  type PlcProject,
  type PlcTargetProfile,
  type Vec3,
  type WireInstance,
  type WiringMode,
} from '@plc-sim/core'
import type {
  MultimeterMode,
  MultimeterReading,
  TroubleshootingDiagnosisItem,
  TroubleshootingScoreReport,
  VfdParameters,
} from '@plc-sim/circuit-solver'
import {
  AUTOMATION_ISLAND_FOCUS_TARGET,
  AUTOMATION_TOP_FOCUS_TARGET,
  DEFAULT_CABINET_FOCUS_TARGET,
  DMM_DIAL_MODES,
  DUAL_BAY_OVERVIEW_TARGET,
  MOTOR_BENCH_FOCUS_TARGET,
  mountTrainingRoomViewport,
  OFFLINE_BENCH_OAK_TEX_PATH,
  resolveStageBayMode,
  VFD_CABINET_FOCUS_TARGET,
  type AutomationDirectControlEvent,
  type BenchMeterInteractEvent,
  type ComponentClickMeta,
  type ComponentMoveCommitEvent,
  type KeyboardFocusItem,
  type NearbyTerminalBadge,
  type ProjectedAutomationTagAnchor,
  type ProjectedGuideWireHint,
  type TerminalHoverInfo,
  type TrainingRoomViewportHandle,
  type WireHoverInfo,
  type WireRewireCommitEvent,
  type WorkstationFocusTarget,
} from '@plc-sim/scene-3d'
import { rebaseHmiProjectForBrand } from '@plc-sim/hmi-studio'
import {
  getBenchmarkSceneDefinition,
  isBenchmarkAutomationSceneId,
  type BenchmarkAutomationSceneId,
  type SimSpeedMultiplier,
} from '@plc-sim/sim-worker'
import { OFFLINE_ENV_HDR_PATH } from '@plc-sim/training-packs'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { usePanelRef } from 'react-resizable-panels'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  classifyTroubleshootingMeasurement,
  evaluateWorkbenchGuidance,
  isSourceOnlyProbePair,
  type PlcCodingGuidanceStatus,
} from '@/guidance/guidance-engine'
import { shouldTriggerGuidedContextWiringPick } from '@/guidance/guided-pick-guard'
import {
  appendManualDmmMeasurementLog,
  appendMeasurementLog,
  setMeasurementEntryVerdict,
  type TroubleshootingMeasurementEntry,
} from '@/guidance/measurement-log'
import {
  evaluateOnboardingPolicy,
  markOnboardingSurfaceDone,
  setGlobalOnboardingDisabled,
} from '@/lib/onboarding-policy'
import {
  buildEffectiveSidecarHmiBindings,
  buildMountedComponentForCatalogPlacement,
  buildProjectFromAutomationScene,
  buildProjectFromStandardLab,
  estimateDeviceWidthM,
  mountedComponentsToDeviceSpecs,
  mountedComponentsToViewportVisuals,
  reconcileAutomationSceneComponents,
  resolveCabinetBoardPreset,
  resolveGlbUrlForCatalogItem,
  syncComponentBridgeAndParams,
  type MountableCatalogDevice,
} from '@/labs/lab-layouts'
import { benchAudio } from '@/lib/bench-audio'
import {
  dismissAllNotifications,
  dismissNotification,
  notify,
  notifyOnRisingEdge,
  resetNotifyEdge,
} from '@/lib/notify'
import { StreamingRecordingController } from '@/recorder/recording-controller'
import {
  createPopoutSyncController,
  subscribeSchematicActions,
  type PopoutSyncController,
  type SchematicPopoutAction,
  type SchematicPopoutSyncState,
} from '@/schematics/popout-bridge'
import {
  publishLadderDownloadAck,
  publishLadderState,
  subscribeLadderActions,
  type LadderPopoutAction,
  type LadderPopoutSyncState,
} from './workbench/ladder/ladder-popout-bridge'
import {
  clearLadderSessionDraft,
  clearLadderSessionDraftsForScope,
  getLadderSessionDraft,
  mergeActiveLadderDraftsIntoProject,
  normalizeLadderSourceForCompare,
  setLadderSelfCheckPassedSource,
} from '@/store/ladder-history'
import {
  areMultimeterReadingsEqual,
  pushSnapshotToViewport,
  startMultimeterPollLoop,
  useSimTelemetryStore,
} from '@/store/sim-telemetry-store'
import {
  executeTopologyUndoRedo,
  getTopologyHistoryCounts,
  recordTopologyCheckpoint,
  resetTopologyHistory,
  useTopologyHistoryStore,
} from '@/store/topology-history'
import {
  useWorkbenchStore,
  validateDmmJacks,
  WIRE_PHASE_TO_COLOR,
  type ActiveWorkbenchTool,
  type ElectricalEntryMode,
  type WorkbenchDrawerTab,
} from '@/store/workbench-store'
import type {
  PlcAutoProbeViewState,
  SidecarEnvProbeViewState,
  SidecarLaunchState,
} from '@/lib/plc-gateway-diagnostics'
import { SimWorkerClient } from '@/worker/sim-client'
import type { SerializedCircuitSnapshot } from '@/worker/sim-protocol'
import { CommandPalette } from './CommandPalette'
import {
  formatBenchDmmDisplay,
  formatDeviceDesignator,
  formatWireHumanLabel,
  resolveClampEffectiveDisplay,
  resolveDmmEffectiveDisplay,
  type ClampHoldSnapshot,
  type DmmHoldSnapshot,
  type DmmRelReference,
  type TachoHoldSnapshot,
} from './workbench/BenchInstrumentOverlayCard'
import { HmiWorkbenchModal } from './workbench/HmiWorkbenchModal'
import { IoMappingModal } from './workbench/IoMappingModal'
import { TaskGuideCard } from './workbench/TaskGuideCard'
import { TroubleshootingMeasurementLogCard } from './workbench/TroubleshootingMeasurementLogCard'
import { useWorkbenchHotkeys } from './workbench/useWorkbenchHotkeys'
import {
  WorkbenchAlertDialogs,
  type PendingWorkbenchAlert,
} from './workbench/WorkbenchAlertDialogs'
import { WorkbenchBottomBar, type CameraPresetId } from './workbench/WorkbenchBottomBar'
import { migrateGuidedPrograms } from '@/labs/guided-migration'
import { WorkbenchBottomDock } from './workbench/WorkbenchBottomDock'
import { WorkbenchInspectorTabs } from './workbench/WorkbenchInspectorTabs'
import { WorkbenchOnboardingBanner } from './workbench/WorkbenchOnboardingBanner'
import {
  WorkbenchStageOverlays,
  WorkbenchStageTopBar,
  type ClickRipplePoint,
  type StageContextMenuState,
} from './workbench/WorkbenchStageOverlays'
import { WorkbenchStatusBar } from './workbench/WorkbenchStatusBar'
import { WorkbenchTopBar } from './workbench/WorkbenchTopBar'

interface WorkbenchShellProps {
  onOpenProjectFile(): Promise<void>
  onSaveProjectFile(): Promise<void>
}

const ELECTRICAL_DRAWER_TABS: readonly { id: WorkbenchDrawerTab; label: string }[] = [
  { id: 'control', label: '操控' },
  { id: 'assembly', label: '装调' },
  { id: 'fault', label: '排故' },
  { id: 'pedia', label: '百科' },
]

const AUTOMATION_DRAWER_TABS: readonly { id: WorkbenchDrawerTab; label: string }[] = [
  { id: 'plc', label: '联调' },
  { id: 'monitor', label: '监控' },
  { id: 'pedia', label: '百科' },
]

function resolveDefaultPresetForScene(sceneId: string): {
  preset: CameraPresetId
  target: WorkstationFocusTarget
} {
  if (sceneId === 'A-09' || sceneId === 'A-10') {
    return { preset: 'cabinet', target: VFD_CABINET_FOCUS_TARGET }
  }
  if (isBenchmarkAutomationSceneId(sceneId)) {
    return { preset: 'island', target: AUTOMATION_ISLAND_FOCUS_TARGET }
  }
  return { preset: 'cabinet', target: DEFAULT_CABINET_FOCUS_TARGET }
}

function formatEntryModeLabel(mode: ElectricalEntryMode): string {
  switch (mode) {
    case 'guided':
      return '引导接线'
    case 'autonomous':
      return '自主接线'
    case 'demo':
      return '标准示范'
    case 'troubleshoot':
      return '排故练手'
  }
}

function PopoutSyncBridge(props: {
  readonly controllerRef: React.RefObject<PopoutSyncController | null>
  readonly buildPayload: (snap: SerializedCircuitSnapshot | null) => SchematicPopoutSyncState
}) {
  const uiSnap = useSimTelemetryStore((s) => s.uiSnapshot)
  const { controllerRef, buildPayload } = props
  useEffect(() => {
    controllerRef.current?.sync(buildPayload(uiSnap))
  }, [controllerRef, buildPayload, uiSnap])
  return null
}

export function WorkbenchShell({ onOpenProjectFile, onSaveProjectFile }: WorkbenchShellProps) {
  const stageSectionRef = useRef<HTMLElement | null>(null)
  const stageHostRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<TrainingRoomViewportHandle | null>(null)
  const simClientRef = useRef<SimWorkerClient | null>(null)
  const recorderRef = useRef<StreamingRecordingController | null>(null)
  const leftPanelRef = usePanelRef()
  const bottomPanelRef = usePanelRef()
  const rightPanelRef = usePanelRef()
  const rippleIdRef = useRef(1)
  const wireSeqRef = useRef(1)
  const loadedProjectSignatureRef = useRef<string>('')
  const simClientGenRef = useRef(0)
  const fuseToastLatchedRef = useRef(false)

  const [simClientEpoch, setSimClientEpoch] = useState(0)
  const [stageBounds, setStageBounds] = useState({ width: 800, height: 640 })
  const [ripples, setRipples] = useState<ClickRipplePoint[]>([])
  const [webglReady, setWebglReady] = useState(true)
  const [ioModalOpen, setIoModalOpen] = useState(false)
  const [hmiModalOpen, setHmiModalOpen] = useState(false)
  const [popoutOpen, setPopoutOpen] = useState(false)
  const [schematicMaximized, setSchematicMaximized] = useState(false)
  const [expandedPane, setExpandedPane] = useState<'stage' | 'ladder' | null>(null)
  const [ladderPopoutOpen, setLadderPopoutOpen] = useState(false)
  const [pendingAlert, setPendingAlert] = useState<PendingWorkbenchAlert | null>(null)
  const latestLadderDraftRef = useRef<{
    sceneId: string
    mode: PlcProgramMode
    source: string
  } | null>(null)

  const [faultObservedWithPower, setFaultObservedWithPower] = useState(false)
  const [schematicOpenedOnce, setSchematicOpenedOnce] = useState(false)
  const [meterMeasuredOnce, setMeterMeasuredOnce] = useState(false)
  const [suspectBranchMeasuredOnce, setSuspectBranchMeasuredOnce] = useState(false)
  const [sourceOnlyMeasuredOnce, setSourceOnlyMeasuredOnce] = useState(false)
  const [repairedOnce, setRepairedOnce] = useState(false)
  const [ticketSubmittedPassed, setTicketSubmittedPassed] = useState(false)
  const [ladderCodingStatus, setLadderCodingStatus] = useState<PlcCodingGuidanceStatus | null>(null)
  const [showCurrentFlow, setShowCurrentFlow] = useState(true)
  const [ductCoversOpen, setDuctCoversOpen] = useState(false)
  const [wireHintActive, setWireHintActive] = useState(false)
  const [show3dIoTags, setShow3dIoTags] = useState(true)
  const [hoverTerm, setHoverTerm] = useState<TerminalHoverInfo | null>(null)
  const [hoverWire, setHoverWire] = useState<WireHoverInfo | null>(null)
  const [nearbyTerminals, setNearbyTerminals] = useState<readonly NearbyTerminalBadge[]>([])
  const [projectedGuideHint, setProjectedGuideHint] = useState<ProjectedGuideWireHint | null>(null)
  const [unpreparedWirePrompt, setUnpreparedWirePrompt] = useState<{
    readonly fromCompId: string
    readonly fromTermId: string
    readonly toCompId: string
    readonly toTermId: string
    readonly toLabel: string
    readonly screenX: number
    readonly screenY: number
  } | null>(null)
  const unpreparedWirePromptEpochRef = useRef(0)
  const clearUnpreparedWirePrompt = useCallback(() => {
    unpreparedWirePromptEpochRef.current += 1
    setUnpreparedWirePrompt(null)
    dismissNotification('strict-wire-prep-required')
  }, [])
  const [hoveredSchematicTermKey, setHoveredSchematicTermKey] = useState<string | null>(null)
  const [highlightedComponentId, setHighlightedComponentId] = useState<string | null>(null)
  const [projectedAutoTags, setProjectedAutoTags] = useState<readonly ProjectedAutomationTagAnchor[]>([])
  const [activeCameraPreset, setActiveCameraPreset] = useState<CameraPresetId>('cabinet')
  const [pickedSuspectTargetId, setPickedSuspectTargetId] = useState<string | null>(null)
  const [tuningDeviceId, setTuningDeviceId] = useState<string | null>(null)
  const [tuningAnchor, setTuningAnchor] = useState<{ screenX: number; screenY: number } | null>(null)
  const [stageContextMenu, setStageContextMenu] = useState<StageContextMenuState | null>(null)
  const [isDraggingWire, setIsDraggingWire] = useState(false)
  const [guidedWireToolHint, setGuidedWireToolHint] = useState(false)
  const guidedWireHintTimerRef = useRef<number | null>(null)
  const [onboardingNonce, setOnboardingNonce] = useState(0)
  const [measurementLog, setMeasurementLog] = useState<readonly TroubleshootingMeasurementEntry[]>([])
  const [dmmHold, setDmmHold] = useState<DmmHoldSnapshot | null>(null)
  const [dmmRelRef, setDmmRelRef] = useState<DmmRelReference | null>(null)
  const [clampHold, setClampHold] = useState<ClampHoldSnapshot | null>(null)
  const [clampRelRef, setClampRelRef] = useState<number | null>(null)
  const [tachoHold, setTachoHold] = useState<TachoHoldSnapshot | null>(null)
  const [verifiedForcedPortIds, setVerifiedForcedPortIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  )

  // Wire creation & re-routing states
  const [wireStartTerm, setWireStartTerm] = useState<{
    componentId: string
    terminalId: string
    label: string
  } | null>(null)
  const [continuousWiring, setContinuousWiring] = useState(false)
  const [rewireMode, setRewireMode] = useState<{ wireId: string; end: 'from' | 'to' } | null>(null)
  const [wirePrepState, setWirePrepState] = useState<'raw' | 'stripped' | 'crimped'>('raw')
  const [pendingMountDevice, setPendingMountDevice] = useState<MountableCatalogDevice | null>(null)
  const dndPointerOriginRef = useRef<{ x: number; y: number } | null>(null)
  const lastDndCancelTsRef = useRef<number>(0)
  const activeDndItemRef = useRef<
    | { kind: 'catalog-device'; item: MountableCatalogDevice }
    | { kind: 'bench-meter'; meterId: BenchMeterId }
    | null
  >(null)
  const [motorBoxOpenIds, setMotorBoxOpenIds] = useState<ReadonlySet<string>>(() => new Set())
  const [showMotorNumbers, setShowMotorNumbers] = useState(false)
  const [tubeEditDraft, setTubeEditDraft] = useState('')

  // Instrument states
  const [redProbeKey, setRedProbeKey] = useState<string | null>(null)
  const [blackProbeKey, setBlackProbeKey] = useState<string | null>(null)
  const [probePinned, setProbePinned] = useState(false)
  const [meterReading, setMeterReading] = useState<MultimeterReading | null>(null)
  const [sampledMeter, setSampledMeter] = useState<{
    readonly redKey: string
    readonly blackKey: string
    readonly mode: MultimeterMode
    readonly topologySig: string
    readonly reading: MultimeterReading
  } | null>(null)
  const [voltageProbeKey, setVoltageProbeKey] = useState<string | null>(null)
  const [voltageProbeLit, setVoltageProbeLit] = useState(false)
  const [clampWireId, setClampWireId] = useState('')
  const [tachoMotorId, setTachoMotorId] = useState('m1')
  const motorBoxOpenIdsRef = useRef<ReadonlySet<string>>(motorBoxOpenIds)

  // Low-frequency & discrete simulation telemetry slices (never re-renders root at 30 Hz!)
  const hasSimTopology = useSimTelemetryStore((s) => s.hasTopology)
  const topologyWires = useSimTelemetryStore((s) => s.topologyWires)
  const topologySignature = useSimTelemetryStore((s) => s.topologySignature)
  const mainPowerEnergized = useSimTelemetryStore((s) => s.mainPowerEnergized)
  const benchSupplyOn = useSimTelemetryStore((s) => s.benchSupplyOn)
  const upstreamSupplyLive = useSimTelemetryStore((s) => s.upstreamSupplyLive)
  const shortCircuitDetected = useSimTelemetryStore((s) => s.shortCircuitDetected)
  const anyBreakerTripped = useSimTelemetryStore((s) => s.anyBreakerTripped)
  const qf1State = useSimTelemetryStore((s) => s.qf1State)
  const isFuseBlownInKernel = useSimTelemetryStore((s) => s.multimeterFuseBlown)
  const simAudit = useSimTelemetryStore((s) => s.audit)
  const plcBridgeSummary = useSimTelemetryStore((s) => s.plcBridgeSummary)
  const hasAutomation = useSimTelemetryStore((s) => s.hasAutomation)
  const builtinPlcRunning = useSimTelemetryStore((s) => s.builtinPlcRunning)
  const builtinPlcProgramSource = useSimTelemetryStore((s) => s.builtinPlcProgramSource)
  const automationGuidance = useSimTelemetryStore((s) => s.automationGuidance)
  const motorBridges = useSimTelemetryStore((s) => s.motorBridges)
  const verificationMilestones = useSimTelemetryStore((s) => s.verificationMilestones)

  // Store selectors
  const theme = useWorkbenchStore((s) => s.theme)
  const activeProject = useWorkbenchStore((s) => s.activeProject)
  const projectSessionNonce = useWorkbenchStore((s) => s.projectSessionNonce)
  const activeFilePath = useWorkbenchStore((s) => s.activeFilePath)
  const layoutPreset = useWorkbenchStore((s) => s.layoutPreset)
  const leftDockOpen = useWorkbenchStore((s) => s.leftDockOpen)
  const bottomDockOpen = useWorkbenchStore((s) => s.bottomDockOpen)
  const bottomDockTab = useWorkbenchStore((s) => s.bottomDockTab)
  const drawerOpen = useWorkbenchStore((s) => s.drawerOpen)
  const drawerTab = useWorkbenchStore((s) => s.drawerTab)
  const electricalEntryMode = useWorkbenchStore((s) => s.electricalEntryMode)
  const activeTool = useWorkbenchStore((s) => s.activeTool)
  const wirePhase = useWorkbenchStore((s) => s.wirePhase)
  const wireCrossSectionMm2 = useWorkbenchStore((s) => s.wireCrossSectionMm2)
  const wireFerrule = useWorkbenchStore((s) => s.wireFerrule)
  const wireLabelTube = useWorkbenchStore((s) => s.wireLabelTube)
  const wireAutoSpecLocked = useWorkbenchStore((s) => s.wireAutoSpecLocked)
  const selectedWireId = useWorkbenchStore((s) => s.selectedWireId)
  const constructionMode = useWorkbenchStore((s) => s.constructionMode)
  const meterRange = useWorkbenchStore((s) => s.meterRange)
  const activeBenchMeter = useWorkbenchStore((s) => s.activeBenchMeter)
  const benchMeters = useWorkbenchStore((s) => s.benchMeters)
  const benchCardCollapsed = useWorkbenchStore((s) => s.benchCardCollapsed)
  const benchZoomModalOpen = useWorkbenchStore((s) => s.benchZoomModalOpen)
  const layoutArrangeMode = useWorkbenchStore((s) => s.layoutArrangeMode)
  const audioMuted = useWorkbenchStore((s) => s.audioMuted)
  const quickTargetAutoOpen = useWorkbenchStore((s) => s.quickTargetAutoOpen)
  const show3dControlHint = useWorkbenchStore((s) => s.show3dControlHint)
  const machineDisableOnboarding = useWorkbenchStore((s) => s.machineDisableOnboarding)
  const cameraMode = useWorkbenchStore((s) => s.cameraState.mode)
  const terminals = useWorkbenchStore((s) => s.terminals)
  const focusedAnchor = useWorkbenchStore((s) => s.focusedAnchor)
  const recordingStatus = useWorkbenchStore((s) => s.recordingStatus)
  const recordingPreset = useWorkbenchStore((s) => s.recordingPreset)
  const micEnabled = useWorkbenchStore((s) => s.micEnabled)
  const clickRippleEnabled = useWorkbenchStore((s) => s.clickRippleEnabled)
  const recordingElapsedMs = useWorkbenchStore((s) => s.recordingElapsedMs)
  const recordingBytes = useWorkbenchStore((s) => s.recordingBytes)
  const commandPaletteOpen = useWorkbenchStore((s) => s.commandPaletteOpen)

  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme)
  const returnToLauncher = useWorkbenchStore((s) => s.returnToLauncher)
  const openPedia = useWorkbenchStore((s) => s.openPedia)
  const loadProject = useWorkbenchStore((s) => s.loadProject)
  const updateActiveProject = useWorkbenchStore((s) => s.updateActiveProject)
  const applyLayoutPreset = useWorkbenchStore((s) => s.applyLayoutPreset)
  const setLeftDockOpen = useWorkbenchStore((s) => s.setLeftDockOpen)
  const setBottomDockOpen = useWorkbenchStore((s) => s.setBottomDockOpen)
  const setBottomDockTab = useWorkbenchStore((s) => s.setBottomDockTab)
  const openBottomDockTab = useWorkbenchStore((s) => s.openBottomDockTab)
  const toggleBottomDock = useWorkbenchStore((s) => s.toggleBottomDock)
  const setDrawerOpen = useWorkbenchStore((s) => s.setDrawerOpen)
  const setRightDockWidthPx = useWorkbenchStore((s) => s.setRightDockWidthPx)
  const openDrawerTab = useWorkbenchStore((s) => s.openDrawerTab)
  const setElectricalEntryMode = useWorkbenchStore((s) => s.setElectricalEntryMode)
  const plcProgramMode = useWorkbenchStore((s) => s.plcProgramMode)
  const ladderDirty = useWorkbenchStore((s) => s.ladderDirty)
  const setPlcProgramMode = useWorkbenchStore((s) => s.setPlcProgramMode)
  const setLadderDirty = useWorkbenchStore((s) => s.setLadderDirty)
  const setActiveTool = useWorkbenchStore((s) => s.setActiveTool)
  const setWirePhase = useWorkbenchStore((s) => s.setWirePhase)
  const setWireCrossSectionMm2 = useWorkbenchStore((s) => s.setWireCrossSectionMm2)
  const setWireFerrule = useWorkbenchStore((s) => s.setWireFerrule)
  const setWireLabelTube = useWorkbenchStore((s) => s.setWireLabelTube)
  const setWireAutoSpecLocked = useWorkbenchStore((s) => s.setWireAutoSpecLocked)
  const setSelectedWireId = useWorkbenchStore((s) => s.setSelectedWireId)
  const setConstructionMode = useWorkbenchStore((s) => s.setConstructionMode)
  const setMeterRange = useWorkbenchStore((s) => s.setMeterRange)
  const setActiveBenchMeter = useWorkbenchStore((s) => s.setActiveBenchMeter)
  const activateBenchMeter = useWorkbenchStore((s) => s.activateBenchMeter)
  const setBenchMeterDeployed = useWorkbenchStore((s) => s.setBenchMeterDeployed)
  const setBenchMeterPosition = useWorkbenchStore((s) => s.setBenchMeterPosition)
  const setDmmJacks = useWorkbenchStore((s) => s.setDmmJacks)
  const setBenchCardCollapsed = useWorkbenchStore((s) => s.setBenchCardCollapsed)
  const setBenchZoomModalOpen = useWorkbenchStore((s) => s.setBenchZoomModalOpen)
  const setLayoutArrangeMode = useWorkbenchStore((s) => s.setLayoutArrangeMode)
  const setAudioMuted = useWorkbenchStore((s) => s.setAudioMuted)
  const setQuickTargetAutoOpen = useWorkbenchStore((s) => s.setQuickTargetAutoOpen)
  const setShow3dControlHint = useWorkbenchStore((s) => s.setShow3dControlHint)
  const setCameraState = useWorkbenchStore((s) => s.setCameraState)
  const setTerminals = useWorkbenchStore((s) => s.setTerminals)
  const setKeyboardFocus = useWorkbenchStore((s) => s.setKeyboardFocus)
  const setRecordingStatus = useWorkbenchStore((s) => s.setRecordingStatus)
  const setRecordingPreset = useWorkbenchStore((s) => s.setRecordingPreset)
  const toggleMic = useWorkbenchStore((s) => s.toggleMic)
  const toggleClickRipple = useWorkbenchStore((s) => s.toggleClickRipple)
  const setRecordingProgress = useWorkbenchStore((s) => s.setRecordingProgress)
  const setCommandPaletteOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen)
  const saveRecentSession = useWorkbenchStore((s) => s.saveRecentSession)
  const loadScopedDraftSnapshot = useWorkbenchStore((s) => s.loadScopedDraftSnapshot)
  const switchingPlcModeRef = useRef(false)

  // Subscribe to all editable topology fields so undo/redo button state tracks wires, I/O, HMI & mode
  useTopologyHistoryStore()
  const historyCounts = getTopologyHistoryCounts()

  const isAutomationScene = isBenchmarkAutomationSceneId(activeProject.sceneId)
  const isSoftIoAutomationMode = isAutomationScene && activeProject.wiringMode === 'SOFT_IO_MAPPING'
  const ladderOpen = isAutomationScene && bottomDockOpen && bottomDockTab === 'ladder'
  const observingStage = ladderOpen && isSoftIoAutomationMode && expandedPane === 'stage'
  const programmingFullScreen = ladderOpen && expandedPane === 'ladder'
  const autoSizeLadder = isSoftIoAutomationMode && layoutPreset === 'plc_coding'
  const [codingHeight, setCodingHeight] = useState('64%')
  const fitLadderHeight = useCallback((height: number) => {
    const panel = bottomPanelRef.current?.getSize()
    if (!panel?.inPixels) return
    const percent = Math.ceil(height * panel.asPercentage / panel.inPixels)
    setCodingHeight(`${Math.min(80, Math.max(50, percent))}%`)
  }, [bottomPanelRef])
  const codingDockSize = autoSizeLadder ? codingHeight : layoutPreset === 'plc_coding' ? '80%' : '59%'
  const bottomDockSize = bottomDockTab === 'ladder' ? codingDockSize : '42%'

  useEffect(() => {
    setExpandedPane(null)
  }, [projectSessionNonce, layoutPreset, bottomDockTab, bottomDockOpen, isSoftIoAutomationMode])
  const effectiveWires = hasSimTopology ? topologyWires : activeProject.wires
  const latestEffectiveWiresRef = useRef<readonly WireInstance[]>(effectiveWires)
  latestEffectiveWiresRef.current = effectiveWires

  const [sidecarLaunchState, setSidecarLaunchState] = useState<SidecarLaunchState>({
    status: 'idle',
  })
  const [envProbeState, setEnvProbeState] = useState<SidecarEnvProbeViewState>({
    status: 'idle',
  })
  const [autoProbeState, setAutoProbeState] = useState<PlcAutoProbeViewState>({
    status: 'idle',
  })
  const [lastConnectedConfigSig, setLastConnectedConfigSig] = useState<string | null>(null)
  const connectAttemptIdRef = useRef(0)
  const framedCabinetSigRef = useRef<string | null>(null)
  const qf1Id = qf1State?.id ?? 'qf1'
  const isRecordingActive = recordingStatus === 'recording' || recordingStatus === 'paused'
  const isFinalizing = recordingStatus === 'finalizing'
  const anyModalOpen =
    ioModalOpen ||
    hmiModalOpen ||
    commandPaletteOpen ||
    benchZoomModalOpen ||
    Boolean(pendingAlert)

  const dndSensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  )

  // Track stage container size for clamping floating overlays & 3D I/O tags
  useEffect(() => {
    const el = stageSectionRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (rect) {
        setStageBounds({ width: Math.round(rect.width), height: Math.round(rect.height) })
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const powerOffAllBreakers = useCallback(async (): Promise<boolean> => {
    const client = simClientRef.current
    if (!client) return false
    const snap = client.getLatestSnapshot()
    const breakerIds = snap ? Object.keys(snap.breakers) : [qf1Id]
    const targetIds = breakerIds.length > 0 ? breakerIds : [qf1Id]
    for (const id of targetIds) {
      await client.setBreakerClosed(id, false)
    }
    const after = client.getLatestSnapshot()
    return !(after?.mainPowerEnergized ?? false)
  }, [qf1Id])

  const powerOffAllSupply = useCallback(async (): Promise<boolean> => {
    const client = simClientRef.current
    if (!client) return false
    await powerOffAllBreakers()
    await client.setBenchSupplyOn(false)
    const after = client.getLatestSnapshot()
    return !(after?.mainPowerEnergized ?? false) && !(after?.upstreamSupplyLive ?? false)
  }, [powerOffAllBreakers])

  const handleRuleError = useCallback(
    (code: string, message: string) => {
      if (code === 'live_wiring_forbidden') {
        const isUpstreamBenchLive =
          message.includes('实训台总电源') ||
          (!simClientRef.current?.getLatestSnapshot()?.mainPowerEnergized &&
            Boolean(simClientRef.current?.getLatestSnapshot()?.upstreamSupplyLive))
        notify(message, {
          id: 'rule-live-wiring',
          severity: 'error',
          action: isUpstreamBenchLive
            ? {
                label: '切断台面总电源',
                onClick: () => {
                  void simClientRef.current?.setBenchSupplyOn(false).then(() => {
                    notify('已切断实训台总电源，全柜已处于 0 V 安全隔离状态。', {
                      id: 'bench-supply-off',
                      severity: 'info',
                    })
                  })
                },
              }
            : {
                label: '立即拉闸断电',
                onClick: () => {
                  void powerOffAllBreakers().then((ok) => {
                    if (!ok) {
                      notify('仍有断路器处于合闸状态，请检查柜内全部断路器。', {
                        id: 'poweroff-partial',
                        severity: 'error',
                      })
                    }
                  })
                },
              },
        })
      } else {
        notify(message, { id: `rule-${code}`, severity: 'error' })
      }
    },
    [powerOffAllBreakers],
  )

  const prevActiveToolRef = useRef(activeTool)

  useEffect(() => {
    if (prevActiveToolRef.current === 'wire' && activeTool !== 'wire') {
      setWireStartTerm(null)
    }
    prevActiveToolRef.current = activeTool
  }, [activeTool])

  // Cancel any stale "strict wire prep" prompt & toast whenever the wire start is cleared,
  // changed to another terminal, tool changes away from wiring, or prep is completed.
  useEffect(() => {
    if (!unpreparedWirePrompt) return
    const startMatches =
      wireStartTerm !== null &&
      wireStartTerm.componentId === unpreparedWirePrompt.fromCompId &&
      wireStartTerm.terminalId === unpreparedWirePrompt.fromTermId
    if (
      !startMatches ||
      activeTool !== 'wire' ||
      constructionMode !== 'strict' ||
      wirePrepState === 'crimped'
    ) {
      clearUnpreparedWirePrompt()
    }
  }, [
    unpreparedWirePrompt,
    wireStartTerm,
    activeTool,
    constructionMode,
    wirePrepState,
    clearUnpreparedWirePrompt,
  ])

  // Task-Driven Adaptive 3-Pane Layout (`ADR-008` / `DESIGN.md` Section 3.2):
  // Left Guide (240px) | Center (Top 3D Stage + Collapsible Bottom Wide Dock ~42%) | Right Inspector (268px).
  // Even with both sidebars open at 1280px, center 3D stage enjoys 772px (>= 640px).
  useEffect(() => {
    const left = leftPanelRef.current
    const right = rightPanelRef.current

    if (left) {
      if (!leftDockOpen) {
        if (!left.isCollapsed()) left.collapse()
      } else {
        if (left.isCollapsed()) left.expand()
        left.resize(232)
      }
    }
    if (right) {
      if (!drawerOpen) {
        if (!right.isCollapsed()) right.collapse()
      } else {
        if (right.isCollapsed()) right.expand()
        right.resize(260)
      }
    }
  }, [
    leftDockOpen,
    drawerOpen,
    leftPanelRef,
    rightPanelRef,
  ])

  useEffect(() => {
    const bottom = bottomPanelRef.current
    if (!bottom) return
    if (!bottomDockOpen) {
      if (!bottom.isCollapsed()) bottom.collapse()
    } else {
      if (bottom.isCollapsed()) bottom.expand()
      bottom.resize(bottomDockSize)
    }
  }, [bottomDockOpen, bottomDockSize, bottomPanelRef, layoutPreset, projectSessionNonce])

  // Auto re-frame 3D automation island when toggling bottom ladder/I/O dock so low-strip coding mode stays sharp
  useEffect(() => {
    if (!isAutomationScene || activeProject.sceneId === 'A-09' || activeProject.sceneId === 'A-10') {
      return
    }
    const timer = window.setTimeout(() => {
      if (cameraMode === 'focus' && activeCameraPreset === 'island') {
        viewportRef.current?.focusAutomationStage?.()
      }
    }, 180)
    return () => window.clearTimeout(timer)
  }, [isAutomationScene, activeProject.sceneId, bottomDockOpen, bottomDockTab, bottomDockSize, cameraMode, activeCameraPreset])

  // Keep automation / electrical drawer tabs domain-consistent
  useEffect(() => {
    if (isAutomationScene) {
      if (drawerTab !== 'plc' && drawerTab !== 'monitor' && drawerTab !== 'pedia') {
        openDrawerTab('plc')
      }
    } else if (drawerTab === 'plc' || drawerTab === 'monitor') {
      openDrawerTab('control')
    }
  }, [isAutomationScene, drawerTab, openDrawerTab])

  // Keep active tool and 3D bench instruments synchronized cleanly
  const handleSelectTool = useCallback(
    (tool: ActiveWorkbenchTool) => {
      setActiveTool(tool)
      setStageContextMenu(null)
      if (tool !== 'wire') setWireStartTerm(null)
      if (tool !== 'select') setLayoutArrangeMode(false)
    },
    [setActiveTool, setLayoutArrangeMode],
  )

  const handlersRef = useRef({
    onTerminalAction: (
      _componentId: string,
      _terminalId: string,
      _label: string,
      _shiftKey?: boolean,
      _fromSchematic?: boolean,
    ) => {},
    onContextualTighten: (_componentId: string, _terminalId: string) => {},
    onWireDirect: (_fc: string, _ft: string, _tc: string, _tt: string) => {},
    onWireDragCommit: (_fromKey: string, _toKey: string) => {},
    onWireRewireCommit: (_evt: WireRewireCommitEvent) => {},
    onWireBendCommit: (_wireId: string, _bendOffset: Vec3 | undefined) => {},
    onWireAction: (_wireId: string) => {},
    onComponentAction: (_componentId: string, _meta?: ComponentClickMeta) => {},
    onSwitchPressChange: (_componentId: string, _pressed: boolean, _shiftKey?: boolean) => {},
    onMotorBridgeClick: (_componentId: string) => {},
    onMotorBoxCoverClick: (_componentId: string) => {},
    onDeviceKnobDelta: (_componentId: string, _deltaNorm: number, _shiftKey?: boolean) => {},
    onComponentMoveCommit: (_evt: ComponentMoveCommitEvent) => {},
    onDeviceContextMenu: (_componentId: string, _clientX: number, _clientY: number) => {},
    onWireContextMenu: (_wireId: string, _clientX: number, _clientY: number) => {},
    onBenchMeterInteract: (_evt: BenchMeterInteractEvent) => {},
    onBenchMeterMoveCommit: (_meterId: BenchMeterId, _pos: Vec3) => {},
    onBenchProbeDrop: (_evt: { readonly color: 'red' | 'black'; readonly terminalKey: string | null }) => {},
    onClampWireDrop: (_wireId: string | null) => {},
    onAutomationControlPress: (_evt: AutomationDirectControlEvent) => {},
    onDinRailPlace: (_pos: [number, number, number]) => {},
  })

  // 1. Mount 100Hz SimWorkerClient (StrictMode-safe: resets loaded signature on dispose & bumps epoch)
  // 30 Hz snapshots push directly to Three.js viewport and feed the rate-limited telemetry store.
  useEffect(() => {
    const client = new SimWorkerClient()
    simClientRef.current = client
    simClientGenRef.current += 1
    setSimClientEpoch(simClientGenRef.current)
    const unsub = client.subscribe((snap) => {
      pushSnapshotToViewport(viewportRef.current, snap, motorBoxOpenIdsRef.current)
      useSimTelemetryStore.getState().ingestSnapshot(snap)
    })
    const unsubLifecycle = client.subscribeLifecycle((evt) => {
      if (evt.state === 'recovering') {
        notify(
          `仿真计算线程异常中断，正在自动恢复现场（第 ${evt.attempt}/${evt.maxAttempts} 次）…`,
          { id: 'sim-worker-recovery', severity: 'warning' },
        )
      } else if (evt.state === 'recovered') {
        if (evt.externalPlcFrozen) {
          notify(
            '仿真计算线程已自动恢复；原外部 PLC 同步已中断并进入安全冻结态，请重新连接外部 PLC 或手动切回内置软 PLC。',
            {
              id: 'sim-worker-recovery',
              severity: 'warning',
            },
          )
        } else {
          notify('仿真计算线程已自动恢复并同步当前接线与排故状态。', {
            id: 'sim-worker-recovery',
            severity: 'info',
          })
        }
      } else if (evt.state === 'circuit_open') {
        notify(
          `仿真计算线程连续异常（${evt.attempt}/${evt.maxAttempts} 次），已熔断自动重启，请点击重试恢复。`,
          {
            id: 'sim-worker-recovery',
            severity: 'error',
            action: {
              label: '重新启动仿真',
              onClick: () => {
                void client.retryRecovery()
              },
            },
          },
        )
      }
    })
    const unsubSidecarExit = window.plcDesktop?.sidecar.onUnexpectedExit?.((evt) => {
      const lastLog = evt.recentLogs[evt.recentLogs.length - 1]?.line
      const exitDetail = `本地桥接进程 (${evt.arch}) 意外退出（退出码 ${evt.code ?? evt.signal ?? '未知'}${lastLog ? ` · ${lastLog}` : ''}）`
      setSidecarLaunchState({
        status: 'exited',
        port: evt.port,
        arch: evt.arch,
        errorCode: 'sidecar_unexpected_exit',
        errorMessage: exitDetail,
        timestampIso: evt.timestampIso,
      })
      setLastConnectedConfigSig(null)
      void client.reportExternalTransportDrop(exitDetail).catch(() => {})
      notify(
        `本地 PLC 桥接服务（${evt.arch}）意外退出（退出码 ${evt.code ?? evt.signal ?? '未知'}），已切换至安全冻结态，请重新连接。`,
        {
          id: 'sidecar-unexpected-exit',
          severity: 'error',
        },
      )
    })
    return () => {
      unsub()
      unsubLifecycle()
      unsubSidecarExit?.()
      client.dispose()
      if (simClientRef.current === client) {
        simClientRef.current = null
      }
      loadedProjectSignatureRef.current = ''
      useSimTelemetryStore.getState().reset()
    }
  }, [])

  // 2. Mount streaming WebM recording controller (routed strictly through notify())
  useEffect(() => {
    const ctrl = new StreamingRecordingController({
      onStatusChange: setRecordingStatus,
      onProgress: setRecordingProgress,
      onNotice: (n) => {
        if (!n) return
        notify(n.message, {
          id: `rec-${n.code}`,
          severity: n.severity === 'error' ? 'error' : n.severity === 'partial' ? 'warning' : 'info',
        })
      },
    })
    recorderRef.current = ctrl
    return () => {
      ctrl.dispose()
      recorderRef.current = null
    }
  }, [setRecordingProgress, setRecordingStatus])

  // 3. Mount calibrated 3D training room viewport once
  useEffect(() => {
    const container = stageHostRef.current
    if (!container) return

    const handle = mountTrainingRoomViewport({
      container,
      envHdrUrl: `/${OFFLINE_ENV_HDR_PATH}`,
      benchWoodTexUrl: `/${OFFLINE_BENCH_OAK_TEX_PATH}`,
      theme: useWorkbenchStore.getState().theme,
      onCameraChange: setCameraState,
      onKeyboardFocusChange: setKeyboardFocus,
      onTerminalListChange: setTerminals,
      onKeyboardConfirm: (res) => {
        if (res.type === 'wire_complete' && res.from.terminalId && res.to.terminalId) {
          handlersRef.current.onWireDirect(
            res.from.componentId,
            res.from.terminalId,
            res.to.componentId,
            res.to.terminalId,
          )
        } else if (res.type === 'tool_apply') {
          if (res.target.kind === 'terminal' && res.target.terminalId) {
            handlersRef.current.onTerminalAction(
              res.target.componentId,
              res.target.terminalId,
              res.target.label,
            )
          } else if (res.target.kind === 'component') {
            handlersRef.current.onComponentAction(res.target.componentId)
          }
        }
      },
      onTerminalPick: (evt) => {
        const des =
          evt.designator ??
          useWorkbenchStore
            .getState()
            .activeProject.components.find((c) => c.id === evt.componentId)?.designator ??
          evt.componentId.toUpperCase()
        handlersRef.current.onTerminalAction(
          evt.componentId,
          evt.terminalId,
          `${des} · ${evt.terminalId}`,
          Boolean(evt.shiftKey),
          false,
        )
      },
      onTerminalHover: (info) => setHoverTerm(info),
      onWireHover: (info) => setHoverWire(info),
      onNearbyTerminalsChange: (badges) => setNearbyTerminals(badges),
      onGuideHintProjected: (hint) => setProjectedGuideHint(hint),
      onContextualTighten: (evt) => {
        handlersRef.current.onContextualTighten(evt.componentId, evt.terminalId)
      },
      onAutomationTagsUpdate: (tags) => setProjectedAutoTags(tags),
      onWireClick: (wireId) => handlersRef.current.onWireAction(wireId),
      onWireDragStateChange: (dragging) => setIsDraggingWire(dragging),
      onWireDragCommit: ({ fromKey, toKey }) =>
        handlersRef.current.onWireDragCommit(fromKey, toKey),
      onWireRewireCommit: (evt) => handlersRef.current.onWireRewireCommit(evt),
      onWireBendCommit: (wireId, bendOffset) =>
        handlersRef.current.onWireBendCommit(wireId, bendOffset),
      onComponentClick: (componentId, meta) =>
        handlersRef.current.onComponentAction(componentId, meta),
      onSwitchPressChange: (componentId, pressed, shiftKey) =>
        handlersRef.current.onSwitchPressChange(componentId, pressed, shiftKey),
      onMotorBridgeClick: (componentId) => handlersRef.current.onMotorBridgeClick(componentId),
      onMotorBoxCoverClick: (componentId) => handlersRef.current.onMotorBoxCoverClick(componentId),
      onDeviceKnobDelta: (componentId, deltaNorm, shiftKey) =>
        handlersRef.current.onDeviceKnobDelta(componentId, deltaNorm, shiftKey),
      onComponentMoveCommit: (evt) => handlersRef.current.onComponentMoveCommit(evt),
      onDeviceContextMenu: (componentId, clientX, clientY) =>
        handlersRef.current.onDeviceContextMenu(componentId, clientX, clientY),
      onWireContextMenu: (wireId, clientX, clientY) =>
        handlersRef.current.onWireContextMenu(wireId, clientX, clientY),
      onDoubleClickFocus: () => {
        setWireStartTerm(null)
        setStageContextMenu(null)
      },
      onBenchMeterInteract: (evt) => handlersRef.current.onBenchMeterInteract(evt),
      onBenchMeterMoveCommit: (meterId, pos) =>
        handlersRef.current.onBenchMeterMoveCommit(meterId, pos),
      onBenchProbeDrop: (evt) => handlersRef.current.onBenchProbeDrop(evt),
      onClampWireDrop: (wireId) => handlersRef.current.onClampWireDrop(wireId),
      onTachoTargetMotor: (motorId) => {
        if (motorId) setTachoMotorId(motorId)
      },
      onAutomationControlPress: (evt) => handlersRef.current.onAutomationControlPress(evt),
      onDinRailPlace: (evt) => {
        handlersRef.current.onDinRailPlace([
          evt.snappedPosition[0],
          evt.snappedPosition[1],
          evt.snappedPosition[2],
        ])
      },
    })

    viewportRef.current = handle
    setWebglReady(handle.webglAvailable)

    const bootProject = useWorkbenchStore.getState().activeProject
    handle.setStageBayMode?.(resolveStageBayMode(bootProject.sceneId, bootProject.wiringMode))
    handle.setCabinetBoardPreset?.(resolveCabinetBoardPreset(bootProject.sceneId, bootProject.components))
    const initial = resolveDefaultPresetForScene(bootProject.sceneId)
    handle.enterWorkstationFocus(initial.target)
    setActiveCameraPreset(initial.preset)

    return () => {
      benchAudio.setContinuityBeep(false)
      handle.dispose()
      viewportRef.current = null
    }
  }, [setCameraState, setKeyboardFocus, setTerminals])

  const supportsStageDarkroom =
    activeProject.sceneId === 'A-11' || activeProject.sceneId === 'A-12'
  const [stageDarkroomOverride, setStageDarkroomOverride] = useState(false)

  useEffect(() => {
    if (!supportsStageDarkroom || theme === 'dark') {
      setStageDarkroomOverride(false)
    }
  }, [supportsStageDarkroom, theme])

  const effectiveViewportTheme =
    supportsStageDarkroom && stageDarkroomOverride ? 'dark' : theme

  useEffect(() => {
    viewportRef.current?.setTheme(effectiveViewportTheme)
  }, [effectiveViewportTheme])

  useEffect(() => {
    const bayMode = resolveStageBayMode(activeProject.sceneId, activeProject.wiringMode)
    viewportRef.current?.setStageBayMode?.(bayMode)
    viewportRef.current?.setCabinetBoardPreset?.(resolveCabinetBoardPreset(activeProject.sceneId, activeProject.components))
  }, [activeProject.sceneId, activeProject.wiringMode, activeProject.components])

  useEffect(() => {
    viewportRef.current?.setKeyboardInteractionMode(activeTool === 'wire' ? 'wire' : 'tool')
    const vpTool =
      activeTool === 'stripper' || activeTool === 'crimper' ? 'wire' : activeTool
    viewportRef.current?.setActiveTool?.(vpTool)
  }, [activeTool])

  useEffect(() => {
    viewportRef.current?.setMeterProbeActive?.(activeBenchMeter === 'dmm')
  }, [activeBenchMeter])

  useEffect(() => {
    viewportRef.current?.setLayoutArrangeMode?.(layoutArrangeMode)
  }, [layoutArrangeMode])

  useEffect(() => {
    viewportRef.current?.setSelectedWire?.(selectedWireId)
  }, [selectedWireId])

  const selectedWireCommittedTube = useMemo(
    () =>
      selectedWireId
        ? (effectiveWires.find((w) => w.id === selectedWireId)?.labelTube ?? '')
        : '',
    [selectedWireId, effectiveWires],
  )

  useEffect(() => {
    setTubeEditDraft(selectedWireCommittedTube)
  }, [selectedWireId, selectedWireCommittedTube])

  // 4. Hydrate SimWorker + 3D cabinet on new session load (StrictMode double-mount safe)
  // Waits for `simClientEpoch === simClientGenRef.current` (> 0) so effect #1's
  // `setSimClientEpoch` commit never triggers a spurious cleanup before `loadCircuit` settles.
  useEffect(() => {
    const client = simClientRef.current
    if (!client || simClientEpoch === 0 || simClientEpoch !== simClientGenRef.current) return
    const currentProject = useWorkbenchStore.getState().activeProject
    const currentFilePath = useWorkbenchStore.getState().activeFilePath
    const sig = `${simClientEpoch}:${projectSessionNonce}:${currentProject.projectId}:${currentProject.sceneId}:${electricalEntryMode}`
    if (loadedProjectSignatureRef.current === sig) return
    loadedProjectSignatureRef.current = sig

    const isStale = (): boolean =>
      loadedProjectSignatureRef.current !== sig || simClientRef.current !== client
    const ignoreDisposed = (err: unknown): void => {
      if (isStale()) return
      if (err instanceof Error && err.message === 'sim_client_disposed') return
      console.error(err)
    }

    fuseToastLatchedRef.current = false
    dismissAllNotifications()
    useSimTelemetryStore.getState().reset(currentProject.sceneId, electricalEntryMode)
    setWireHintActive(false)
    setFaultObservedWithPower(false)
    setSchematicOpenedOnce(false)
    setMeterMeasuredOnce(false)
    setSuspectBranchMeasuredOnce(false)
    setSourceOnlyMeasuredOnce(false)
    setRepairedOnce(false)
    setTicketSubmittedPassed(false)
    setLadderCodingStatus(null)
    setHoverTerm(null)
    setProjectedGuideHint(null)
    setUnpreparedWirePrompt(null)
    setSchematicMaximized(false)
    setWireStartTerm(null)
    setSelectedWireId(null)
    setRewireMode(null)
    setTuningDeviceId(null)
    setMeterReading(null)
    setSampledMeter(null)
    setMeasurementLog([])
    setDmmHold(null)
    setDmmRelRef(null)
    setClampHold(null)
    setClampRelRef(null)
    setTachoHold(null)
    setVerifiedForcedPortIds(new Set())

    if (isBenchmarkAutomationSceneId(currentProject.sceneId)) {
      const sceneId = currentProject.sceneId
      const sceneDef = getBenchmarkSceneDefinition(sceneId)
      const prof = resolveDriverIoProfile(currentProject.driver)
      const presetInfo = resolveDefaultPresetForScene(sceneId)
      viewportRef.current?.enterWorkstationFocus(presetInfo.target)
      setActiveCameraPreset(presetInfo.preset)

      const initialPlcMode = useWorkbenchStore.getState().plcProgramMode
      const autoStartDemoOnLoad =
        initialPlcMode === 'demo' &&
        useWorkbenchStore.getState().bottomDockTab === 'ladder'
      const savedProgramForMode = resolveSavedLadderSourceForMode(
        currentProject.plcPrograms?.[sceneId],
        initialPlcMode,
      )
      const savedProgressForMode = resolveLadderProgressForMode(
        currentProject.plcPrograms?.[sceneId],
        initialPlcMode,
      )
      // Only preload the student's ladder program into SoftPlc on reopen when the student
      // previously explicitly downloaded & ran this exact source version; otherwise keep
      // the controller standby so self-check-only drafts never turn into fake "已下载".
      const shouldPreloadDownloadedProgram = Boolean(
        savedProgramForMode &&
          initialPlcMode !== 'demo' &&
          savedProgressForMode.downloadedSource &&
          savedProgressForMode.downloadedSource ===
            normalizeLadderSourceForCompare(savedProgramForMode),
      )

      if (currentProject.components.length === 0) {
        const built = buildProjectFromAutomationScene(sceneId)
        const effMappings =
          currentProject.ioMappings.length > 0 ? currentProject.ioMappings : built.ioMappings
        const effHmi = currentProject.hmiProject ?? built.hmiProject
        const hydratedProject: PlcProject = {
          ...currentProject,
          wiringMode: built.wiringMode,
          components: built.components,
          wires: built.wires,
          ioMappings: effMappings,
          hmiProject: effHmi,
          plcConfig: currentProject.plcConfig ?? built.plcConfig,
        }
        updateActiveProject(() => hydratedProject, false)
        resetTopologyHistory(sig, hydratedProject)
        void client
          .loadAutomationScene({
            sceneId,
            brand: prof.brand,
            targetProfile: prof.targetProfile,
            wiringMode: built.wiringMode,
            ioMappings: effMappings,
            cabinetWires: built.wires,
            cabinetComponents: built.components,
            hmiBindings: buildEffectiveSidecarHmiBindings(
              effHmi,
              sceneDef,
              prof.brand,
              (currentProject.plcConfig ?? built.plcConfig)?.modbusPreset,
            ),
            autoStartBuiltinDemo: autoStartDemoOnLoad,
          })
          .then(() => {
            if (shouldPreloadDownloadedProgram && savedProgramForMode) {
              return client.downloadLadderProgram(savedProgramForMode, false)
            }
            return undefined
          })
          .catch(ignoreDisposed)
      } else {
        const reconciled = reconcileAutomationSceneComponents(sceneId, currentProject.components)
        const effectiveProject: PlcProject = reconciled.changed
          ? { ...currentProject, components: reconciled.components }
          : currentProject
        if (reconciled.changed) {
          updateActiveProject(() => effectiveProject, false)
        }
        resetTopologyHistory(sig, effectiveProject)
        void client
          .loadAutomationScene({
            sceneId,
            brand: prof.brand,
            targetProfile: prof.targetProfile,
            wiringMode: effectiveProject.wiringMode,
            ioMappings: effectiveProject.ioMappings,
            cabinetWires: effectiveProject.wires,
            cabinetComponents: effectiveProject.components,
            hmiBindings: buildEffectiveSidecarHmiBindings(
              effectiveProject.hmiProject,
              sceneDef,
              prof.brand,
              effectiveProject.plcConfig?.modbusPreset,
              effectiveProject.plcConfig?.modbusZeroBased ?? true,
            ),
            autoStartBuiltinDemo: autoStartDemoOnLoad,
            modbusZeroBased: effectiveProject.plcConfig?.modbusZeroBased ?? true,
          })
          .then(() => {
            if (shouldPreloadDownloadedProgram && savedProgramForMode) {
              return client.downloadLadderProgram(savedProgramForMode, false)
            }
            return undefined
          })
          .catch(ignoreDisposed)
      }
      const focusTimer =
        sceneId !== 'A-09' && sceneId !== 'A-10'
          ? window.setTimeout(() => viewportRef.current?.focusAutomationStage?.(), 180)
          : window.setTimeout(() => viewportRef.current?.focusCabinetContent?.(), 260)
      return () => {
        if (focusTimer !== null) window.clearTimeout(focusTimer)
      }
    }

    // Electrical labs & VFD-BENCH & FREE-CABINET
    if (viewportRef.current?.focusCabinetContent) {
      viewportRef.current.focusCabinetContent()
    } else {
      viewportRef.current?.enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
    }
    setActiveCameraPreset('cabinet')

    const injectPracticeFaultIfNeeded = (): void => {
      if (isStale()) return
      if (electricalEntryMode === 'troubleshoot' && !currentProject.encryptedFaults) {
        void client
          .injectRandomPracticeFault()
          .then((res) => {
            if (isStale()) return
            openDrawerTab('fault')
            notify(res.hint, { id: 'practice-fault', severity: 'info' })
          })
          .catch(ignoreDisposed)
      }
    }

    if (currentProject.components.length === 0) {
      const includeReferenceWires =
        currentProject.sceneId !== 'FREE-CABINET' &&
        (electricalEntryMode === 'demo' || electricalEntryMode === 'troubleshoot')
      const built = buildProjectFromStandardLab(currentProject.sceneId, {
        includeReferenceWires,
        initialBreakerClosed: false,
      })
      const hydratedProject: PlcProject = {
        ...currentProject,
        components: built.project.components,
        wires: built.project.wires,
      }
      updateActiveProject(() => hydratedProject, false)
      resetTopologyHistory(sig, hydratedProject, electricalEntryMode)
      const initialBenchSupplyOn =
        electricalEntryMode === 'demo' || electricalEntryMode === 'troubleshoot'
      void client
        .loadCircuit(
          {
            ...built.circuitInit,
            benchSupplyOn: initialBenchSupplyOn,
            constructionMode: useWorkbenchStore.getState().constructionMode,
          },
          Boolean(currentProject.encryptedFaults),
        )
        .then(injectPracticeFaultIfNeeded)
        .catch(ignoreDisposed)
    } else {
      resetTopologyHistory(sig, currentProject, electricalEntryMode)
      const devices = mountedComponentsToDeviceSpecs(currentProject.components)
      const initialBenchSupplyOn =
        electricalEntryMode === 'demo' ||
        electricalEntryMode === 'troubleshoot' ||
        Boolean(currentProject.encryptedFaults)
      void client
        .loadCircuit(
          {
            devices,
            wires: currentProject.wires,
            faults: currentProject.encryptedFaults ? [] : currentProject.faults,
            benchSupplyOn: initialBenchSupplyOn,
            constructionMode: useWorkbenchStore.getState().constructionMode,
          },
          Boolean(currentProject.encryptedFaults),
        )
        .then(injectPracticeFaultIfNeeded)
        .catch(ignoreDisposed)
    }
  }, [
    simClientEpoch,
    projectSessionNonce,
    activeProject.projectId,
    activeProject.sceneId,
    electricalEntryMode,
    updateActiveProject,
    saveRecentSession,
    setSelectedWireId,
    openDrawerTab,
  ])

  // 5. Sync 3D devices & wires
  const visuals = useMemo(
    () => mountedComponentsToViewportVisuals(activeProject.components),
    [activeProject.components],
  )

  useEffect(() => {
    const vp = viewportRef.current
    if (!vp || visuals.length === 0) return
    const bayMode = resolveStageBayMode(activeProject.sceneId, activeProject.wiringMode)
    const frameSig = `${projectSessionNonce}:${activeProject.projectId}:${activeProject.sceneId}:${bayMode}`
    let cancelled = false
    void vp.syncSceneLayout(visuals, latestEffectiveWiresRef.current).then(() => {
      if (cancelled) return
      if (bayMode === 'cabinet-only' && framedCabinetSigRef.current !== frameSig) {
        framedCabinetSigRef.current = frameSig
        vp.focusCabinetContent?.()
      }
    })
    return () => {
      cancelled = true
    }
  }, [visuals, projectSessionNonce, activeProject.projectId, activeProject.sceneId, activeProject.wiringMode])

  useEffect(() => {
    viewportRef.current?.syncWires(effectiveWires)
  }, [effectiveWires])

  useEffect(() => {
    if (!isBenchmarkAutomationSceneId(activeProject.sceneId)) return
    const client = simClientRef.current
    if (!client || simClientEpoch === 0 || simClientEpoch !== simClientGenRef.current) return
    void client
      .syncCabinetWiringTopology(activeProject.wires, activeProject.components)
      .catch((err: unknown) => {
        if (err instanceof Error && err.message === 'sim_client_disposed') return
        console.error(err)
      })
  }, [simClientEpoch, activeProject.sceneId, activeProject.wires, activeProject.components])

  // 6. Re-push latest 3D snapshot immediately when user toggles a motor terminal box cover
  useEffect(() => {
    motorBoxOpenIdsRef.current = motorBoxOpenIds
    const latest = simClientRef.current?.getLatestSnapshot() ?? null
    if (latest && viewportRef.current) {
      pushSnapshotToViewport(viewportRef.current, latest, motorBoxOpenIds)
    }
  }, [motorBoxOpenIds])

  // 7. Sync 3D probes, Scheme B 3D bench instruments, & rate-limited (<= 10 Hz) DMM polling
  const dmmJackCheck = useMemo(
    () =>
      validateDmmJacks(
        constructionMode,
        meterRange,
        benchMeters.dmm.redJack,
        benchMeters.dmm.blackJack,
      ),
    [constructionMode, meterRange, benchMeters.dmm.redJack, benchMeters.dmm.blackJack],
  )

  const dmmDeployedOnBench = benchMeters.dmm.deployed && !isSoftIoAutomationMode

  // Stowing a 3D bench meter immediately detaches its leads/targets so stowed instruments
  // never continue measuring or triggering live-resistance fuse violations.
  useEffect(() => {
    if (!dmmDeployedOnBench) {
      setRedProbeKey(null)
      setBlackProbeKey(null)
      setProbePinned(false)
      setMeterReading(null)
    }
  }, [dmmDeployedOnBench])

  useEffect(() => {
    if (!benchMeters.clamp.deployed || isSoftIoAutomationMode) {
      setClampWireId('')
    }
  }, [benchMeters.clamp.deployed, isSoftIoAutomationMode])

  useEffect(() => {
    if (!benchMeters.tacho.deployed || isSoftIoAutomationMode) {
      setTachoMotorId('')
    }
  }, [benchMeters.tacho.deployed, isSoftIoAutomationMode])

  useEffect(() => {
    viewportRef.current?.setProbeMarkers({
      redTerminalKey: dmmDeployedOnBench ? redProbeKey : null,
      blackTerminalKey: dmmDeployedOnBench ? blackProbeKey : null,
      voltageProbeTerminalKey: voltageProbeKey,
      voltageProbeLit,
    })
  }, [dmmDeployedOnBench, redProbeKey, blackProbeKey, voltageProbeKey, voltageProbeLit])

  const isResistanceRange = meterRange === 'OHM' || meterRange === 'CONT'

  useEffect(() => {
    const client = simClientRef.current
    if (!client) return
    if (!dmmDeployedOnBench) {
      setMeterReading((prev) => (prev === null ? prev : null))
      return
    }
    if (meterRange === 'OFF') {
      const offReading: MultimeterReading = {
        mode: 'OFF',
        numericValue: null,
        unit: '',
        displayText: 'OFF',
        continuityBeep: false,
        fuseBlown: isFuseBlownInKernel,
      }
      setMeterReading((prev) => (areMultimeterReadingsEqual(prev, offReading) ? prev : offReading))
      return
    }
    // Strict-mode jack validation: refuse measurement if probes are unplugged or in 10A jack
    if (!dmmJackCheck.ok) {
      setMeterReading((prev) => (prev === null ? prev : null))
      return
    }
    // Never re-poll resistance once the fuse is already blown — eliminates repeat alerts & penalties
    if (isResistanceRange && isFuseBlownInKernel) {
      const blownReading: MultimeterReading = {
        mode: meterRange,
        numericValue: null,
        unit: 'Ω',
        displayText: 'ERR: LIVE CIRCUIT',
        continuityBeep: false,
        fuseBlown: true,
        errorCode: 'live_resistance_measure',
      }
      setMeterReading((prev) =>
        prev?.fuseBlown && areMultimeterReadingsEqual(prev, blownReading) ? prev : blownReading,
      )
      return
    }
    if (!redProbeKey || !blackProbeKey) {
      setMeterReading((prev) => (prev === null ? prev : null))
      setSampledMeter((prev) => (prev === null ? prev : null))
      return
    }

    // Clear stale reading from the previous probe pair / range synchronously before polling
    // so troubleshooting measurement logs never pair a new terminal key with an old reading.
    setSampledMeter(null)
    const capturedRed = redProbeKey
    const capturedBlack = blackProbeKey
    const capturedMode = meterRange
    const capturedTopoSig = `${topologySignature}|pwr:${mainPowerEnergized ? 1 : 0}|qf1:${qf1State ? 1 : 0}`

    const poller = startMultimeterPollLoop({
      mode: capturedMode,
      redProbeKey: capturedRed,
      blackProbeKey: capturedBlack,
      intervalMs: 100,
      measure: (mode, red, black) => client.measureMultimeter(mode, red, black),
      onReading: (reading) => {
        setMeterReading((prev) => (areMultimeterReadingsEqual(prev, reading) ? prev : reading))
        setSampledMeter((prev) =>
          prev &&
          prev.redKey === capturedRed &&
          prev.blackKey === capturedBlack &&
          prev.mode === capturedMode &&
          prev.topologySig === capturedTopoSig &&
          areMultimeterReadingsEqual(prev.reading, reading)
            ? prev
            : {
                redKey: capturedRed,
                blackKey: capturedBlack,
                mode: capturedMode,
                topologySig: capturedTopoSig,
                reading,
              },
        )
        const comps = useWorkbenchStore.getState().activeProject.components
        const kind = classifyTroubleshootingMeasurement({
          redKey: capturedRed,
          blackKey: capturedBlack,
          reading,
          components: comps,
        })
        if (kind === 'source_normal') {
          setSourceOnlyMeasuredOnce((prev) => (prev ? prev : true))
        } else if (kind === 'suspect_branch') {
          setSuspectBranchMeasuredOnce((prev) => (prev ? prev : true))
          setMeterMeasuredOnce((prev) => (prev ? prev : true))
        }
      },
    })
    return () => {
      poller.stop()
    }
  }, [
    simClientEpoch,
    dmmDeployedOnBench,
    meterRange,
    redProbeKey,
    blackProbeKey,
    mainPowerEnergized,
    qf1State,
    topologySignature,
    isResistanceRange,
    isFuseBlownInKernel,
    dmmJackCheck.ok,
  ])

  // Clear DMM HOLD / REL Δ when rotary range changes or fuse protection trips
  useEffect(() => {
    setDmmHold(null)
    setDmmRelRef(null)
  }, [meterRange, isFuseBlownInKernel])

  // Sync live readings & physical states to Scheme B 3D bench instruments (<= 10 Hz, ZERO root React re-renders)
  const benchSyncMetaRef = useRef({
    activeBenchMeter,
    benchMeters,
    isSoftIoAutomationMode,
    meterRange,
    meterReading,
    isFuseBlownInKernel,
    dmmJackCheck,
    redProbeKey,
    blackProbeKey,
    clampWireId,
    tachoMotorId,
    dmmHold,
    dmmRelRef,
    clampHold,
    clampRelRef,
    tachoHold,
    components: activeProject.components,
  })
  benchSyncMetaRef.current = {
    activeBenchMeter,
    benchMeters,
    isSoftIoAutomationMode,
    meterRange,
    meterReading,
    isFuseBlownInKernel,
    dmmJackCheck,
    redProbeKey,
    blackProbeKey,
    clampWireId,
    tachoMotorId,
    dmmHold,
    dmmRelRef,
    clampHold,
    clampRelRef,
    tachoHold,
    components: activeProject.components,
  }

  const pushBenchMetersImperative = useCallback((uiSnap: SerializedCircuitSnapshot | null) => {
    const m = benchSyncMetaRef.current
    const dmmOnBench = m.benchMeters.dmm.deployed && !m.isSoftIoAutomationMode
    const clampOnBench = m.benchMeters.clamp.deployed && !m.isSoftIoAutomationMode
    const tachoOnBench = m.benchMeters.tacho.deployed && !m.isSoftIoAutomationMode
    const fuseBlownNow = Boolean(m.meterReading?.fuseBlown || m.isFuseBlownInKernel)
    const dmmEff = resolveDmmEffectiveDisplay({
      reading: dmmOnBench ? m.meterReading : null,
      range: m.meterRange,
      fuseBlown: fuseBlownNow,
      jackError: m.dmmJackCheck.ok ? null : (m.dmmJackCheck.message ?? '插孔未就绪'),
      redProbeKey: dmmOnBench ? m.redProbeKey : null,
      blackProbeKey: dmmOnBench ? m.blackProbeKey : null,
      holdSnapshot: dmmOnBench ? m.dmmHold : null,
      relRef: dmmOnBench ? m.dmmRelRef : null,
    })
    const clampAmpsRaw =
      clampOnBench && m.clampWireId ? (uiSnap?.wires[m.clampWireId]?.currentRmsA ?? 0) : 0
    const clampEff = resolveClampEffectiveDisplay({
      liveAmps: clampAmpsRaw,
      holdSnapshot: clampOnBench ? m.clampHold : null,
      relRefAmps: clampOnBench ? m.clampRelRef : null,
    })
    const clampAmpsNow = clampOnBench && (m.clampWireId || m.clampHold || m.clampRelRef !== null)
      ? clampEff.effectiveAmps
      : null
    const motorObj = tachoOnBench
      ? (uiSnap?.motors[m.tachoMotorId] ?? Object.values(uiSnap?.motors ?? {})[0])
      : undefined
    const tachoRpmRaw = motorObj ? motorObj.rpm : null
    const tachoRpmNow = tachoOnBench
      ? m.tachoHold
        ? m.tachoHold.rpm
        : tachoRpmRaw
      : null
    const resolvedTachoMotor = tachoOnBench
      ? (motorObj?.id ??
        (m.components.some((c) => c.id === m.tachoMotorId) ? m.tachoMotorId : null))
      : null

    viewportRef.current?.syncBenchMeters?.({
      activeMeterId: m.activeBenchMeter,
      dmm: {
        deployed: dmmOnBench,
        position: m.benchMeters.dmm.position,
        mode: m.meterRange,
        redJack: m.benchMeters.dmm.redJack,
        blackJack: m.benchMeters.dmm.blackJack,
        readingText: dmmEff.value,
        unitText: dmmEff.unit,
        fuseBlown: fuseBlownNow,
        jackError: m.dmmJackCheck.ok ? null : (m.dmmJackCheck.message ?? 'CHK JACK'),
        continuityBeep: Boolean(dmmOnBench && dmmEff.continuityBeep && m.meterRange === 'CONT'),
        displayHold: dmmEff.displayHold,
        relActive: dmmEff.relActive,
        relRefText: dmmEff.relRefText,
        redTerminalKey: dmmOnBench ? m.redProbeKey : null,
        blackTerminalKey: dmmOnBench ? m.blackProbeKey : null,
      },
      clamp: {
        deployed: clampOnBench,
        position: m.benchMeters.clamp.position,
        currentA: clampAmpsNow,
        displayText: clampOnBench ? clampEff.value : undefined,
        displayHold: clampOnBench ? clampEff.displayHold : false,
        relActive: clampOnBench ? clampEff.relActive : false,
        clampedWireId: clampOnBench ? (m.clampWireId || null) : null,
      },
      tacho: {
        deployed: tachoOnBench,
        position: m.benchMeters.tacho.position,
        rpm: tachoRpmNow,
        displayHold: tachoOnBench ? Boolean(m.tachoHold) : false,
        displayMotorLabel: tachoOnBench
          ? m.tachoHold
            ? (m.tachoHold.motorDesignator ??
                m.components.find((c) => c.id === m.tachoHold?.motorId)?.designator ??
                m.tachoHold.motorId.toUpperCase())
            : resolvedTachoMotor
              ? (m.components.find((c) => c.id === resolvedTachoMotor)?.designator ??
                  resolvedTachoMotor.toUpperCase())
              : null
          : null,
        targetMotorId: resolvedTachoMotor,
      },
    })
  }, [])

  useEffect(() => {
    pushBenchMetersImperative(useSimTelemetryStore.getState().uiSnapshot)
  }, [
    pushBenchMetersImperative,
    activeBenchMeter,
    benchMeters,
    isSoftIoAutomationMode,
    meterRange,
    meterReading,
    isFuseBlownInKernel,
    dmmJackCheck,
    redProbeKey,
    blackProbeKey,
    clampWireId,
    tachoMotorId,
    dmmHold,
    dmmRelRef,
    clampHold,
    clampRelRef,
    tachoHold,
    activeProject.components,
  ])

  useEffect(() => {
    if (isSoftIoAutomationMode || (!benchMeters.clamp.deployed && !benchMeters.tacho.deployed)) {
      return
    }
    let lastPushMs = 0
    return useSimTelemetryStore.subscribe((state, prev) => {
      if (state.uiSnapshot === prev.uiSnapshot) return
      const now = performance.now()
      if (now - lastPushMs < 100) return
      lastPushMs = now
      pushBenchMetersImperative(state.uiSnapshot)
    })
  }, [
    isSoftIoAutomationMode,
    benchMeters.clamp.deployed,
    benchMeters.tacho.deployed,
    pushBenchMetersImperative,
  ])

  // Offline Web Audio continuity buzzer sync
  useEffect(() => {
    const shouldBeep = Boolean(
      !isSoftIoAutomationMode &&
        benchMeters.dmm.deployed &&
        meterRange === 'CONT' &&
        dmmJackCheck.ok &&
        !isFuseBlownInKernel &&
        meterReading?.continuityBeep,
    )
    benchAudio.setContinuityBeep(shouldBeep)
  }, [
    isSoftIoAutomationMode,
    benchMeters.dmm.deployed,
    meterRange,
    dmmJackCheck.ok,
    isFuseBlownInKernel,
    meterReading?.continuityBeep,
  ])

  // Edge-triggered spark burst + sound + single alert on live-resistance fuse blow
  const meterFuseErrActive = Boolean(
    isResistanceRange && (meterReading?.fuseBlown || isFuseBlownInKernel),
  )
  const meterPanelExpanded = Boolean(activeBenchMeter === 'dmm' && !benchCardCollapsed)

  useEffect(() => {
    if (!isFuseBlownInKernel) {
      fuseToastLatchedRef.current = false
      dismissNotification('dmm-live-resistance')
      return
    }
    if (!fuseToastLatchedRef.current && dmmDeployedOnBench) {
      fuseToastLatchedRef.current = true
      benchAudio.playFuseBlownSpark()
      viewportRef.current?.triggerDmmSparkAtTerminal?.(redProbeKey ?? blackProbeKey)
      if (!meterPanelExpanded) {
        const snapNow = simClientRef.current?.getLatestSnapshot()
        const onlyUpstreamLive =
          !(snapNow?.mainPowerEnergized ?? false) && Boolean(snapNow?.upstreamSupplyLive)
        notify('禁止带电测电阻：万用表熔断器已保护熔断', {
          id: 'dmm-live-resistance',
          severity: 'error',
          action: {
            label: onlyUpstreamLive ? '切断台面总电源' : '立即拉闸断电',
            onClick: () => {
              void powerOffAllSupply()
              activateBenchMeter('dmm')
            },
          },
        })
      }
    }
  }, [
    isFuseBlownInKernel,
    dmmDeployedOnBench,
    meterFuseErrActive,
    meterPanelExpanded,
    redProbeKey,
    blackProbeKey,
    powerOffAllSupply,
    activateBenchMeter,
  ])

  // Edge-triggered short-circuit trip warning
  useEffect(() => {
    notifyOnRisingEdge(
      'short-circuit-trip',
      anyBreakerTripped,
      '检测到主回路短路，断路器 QF1 已保护脱扣！请排查错线后复位。',
      { severity: 'error' },
    )
  }, [anyBreakerTripped])

  // 8. Sync DIN35 / ESD Bench real GLB ghost preview
  useEffect(() => {
    viewportRef.current?.setDinPlacementPreview(
      pendingMountDevice
        ? {
            catalogId: pendingMountDevice.catalogId,
            label: pendingMountDevice.name,
            widthM: pendingMountDevice.widthM,
            glbUrl: resolveGlbUrlForCatalogItem(pendingMountDevice),
            mountSurface: pendingMountDevice.mountSurface ?? 'din35',
          }
        : null,
    )
  }, [pendingMountDevice])

  const effectivePlcCodingStatus = useMemo<PlcCodingGuidanceStatus | null>(() => {
    if (!isAutomationScene || plcProgramMode === 'demo') return null
    if (ladderCodingStatus && ladderCodingStatus.mode === plcProgramMode) {
      return ladderCodingStatus
    }
    return {
      mode: plcProgramMode,
      blanksFilled: 0,
      blanksTotal: 0,
      compileStatus: plcProgramMode === 'autonomous' ? 'empty' : 'error',
      errorCount: 0,
      hasEffectiveInstructions: false,
      downloadedSynced: false,
      selfCheckPassed: false,
    }
  }, [isAutomationScene, plcProgramMode, ladderCodingStatus])

  // 9. Turn-by-Turn Guidance Evaluation (strictly driven by low-frequency & discrete state)
  const guidanceEval = useMemo(
    () =>
      evaluateWorkbenchGuidance({
        project: activeProject,
        simSnap: null,
        discreteState: {
          wires: effectiveWires,
          benchSupplyOn,
          upstreamSupplyLive,
          mainPowerEnergized,
          shortCircuitDetected,
          audit: simAudit,
          motorBridges,
          plcBridgeState: plcBridgeSummary?.state,
          isMockLoopback: sidecarLaunchState.status === 'mock_loopback',
          automationSummary: automationGuidance,
          builtinPlcProgramSource,
        },
        verificationMilestones,
        constructionMode,
        wirePrepState,
        electricalEntryMode,
        plcCodingStatus: effectivePlcCodingStatus,
        show3dIoTags,
        faultObservedWithPower,
        schematicOpenedOnce,
        meterMeasuredOnce,
        suspectBranchMeasuredOnce,
        sourceOnlyMeasuredOnce,
        repairedOnce,
        ticketSubmittedPassed,
      }),
    [
      activeProject,
      effectiveWires,
      benchSupplyOn,
      upstreamSupplyLive,
      mainPowerEnergized,
      shortCircuitDetected,
      simAudit,
      motorBridges,
      plcBridgeSummary?.state,
      sidecarLaunchState.status,
      automationGuidance,
      builtinPlcProgramSource,
      verificationMilestones,
      constructionMode,
      wirePrepState,
      electricalEntryMode,
      effectivePlcCodingStatus,
      show3dIoTags,
      faultObservedWithPower,
      schematicOpenedOnce,
      meterMeasuredOnce,
      suspectBranchMeasuredOnce,
      sourceOnlyMeasuredOnce,
      repairedOnce,
      ticketSubmittedPassed,
    ],
  )

  const plcProgramSourcePill = useMemo(() => {
    if (!isSoftIoAutomationMode || !hasAutomation) return null
    const externalActive = activeProject.driver !== 'BUILTIN_IEC'
    if (externalActive) {
      const synced = plcBridgeSummary?.state === 'PlcRunSynced'
      const isMock = sidecarLaunchState.status === 'mock_loopback'
      if (isMock) {
        return {
          label: synced ? '当前运行：本地环回模拟' : '程序来源：本地环回（未运行）',
          tone: synced ? ('ok' as const) : ('warn' as const),
          tooltip: synced
            ? '3D 场景当前由本机环回模拟器驱动（未连接实体外部 PLC）'
            : '已启用本地环回测试，等待模拟 CPU 切至 RUN',
        }
      }
      return {
        label: synced ? '当前运行：外部 PLC' : '程序来源：外部 PLC（未运行）',
        tone: synced ? ('ok' as const) : ('warn' as const),
        tooltip: synced
          ? '3D 场景当前由外部 PLC 实时驱动（非本地梯形图草稿）'
          : '已选择外部 PLC 通道，等待对方控制器切至 RUN',
      }
    }
    if (!builtinPlcRunning) {
      return {
        label:
          builtinPlcProgramSource === 'student'
            ? '待命 · 已加载我的程序'
            : '待命 · 未运行程序',
        tone: 'idle' as const,
        tooltip:
          plcProgramMode === 'demo'
            ? '点击顶栏「运行标准示范」观察参考工艺流程，或打开梯形图切换编程模式'
            : '点梯形图「下载并运行我的程序」运行你的草稿，或点顶栏「运行标准示范」对照参考动作',
      }
    }
    if (builtinPlcProgramSource === 'student') {
      const outOfSync =
        effectivePlcCodingStatus !== null && !effectivePlcCodingStatus.downloadedSynced
      return {
        label: outOfSync ? '当前运行：我的程序（草稿未同步）' : '当前运行：我的程序',
        tone: outOfSync ? ('warn' as const) : ('ok' as const),
        tooltip: outOfSync
          ? '3D 运行的是你上一次下载的程序，编辑器有未下载的新改动；请重新点击「下载并运行我的程序」'
          : '3D 场景当前由你在梯形图编辑器下载的程序驱动',
      }
    }
    const inCodingMode = plcProgramMode === 'guided' || plcProgramMode === 'autonomous'
    return {
      label: inCodingMode ? '当前运行：标准示范（非你的程序）' : '当前运行：标准示范',
      tone: inCodingMode ? ('warn' as const) : ('ok' as const),
      tooltip: inCodingMode
        ? '当前运行的是系统内置标准示范程序，仅供观察参考，不会计入你的编程完成度；请在梯形图编辑器点「下载并运行我的程序」'
        : '3D 场景当前由系统内置标准梯形图示范程序驱动',
    }
  }, [
    isSoftIoAutomationMode,
    hasAutomation,
    activeProject.driver,
    plcBridgeSummary?.state,
    sidecarLaunchState.status,
    builtinPlcRunning,
    builtinPlcProgramSource,
    plcProgramMode,
    effectivePlcCodingStatus,
  ])

  useEffect(() => {
    if (
      electricalEntryMode !== 'guided' ||
      guidanceEval.antiSpoilerLocked ||
      !guidanceEval.nextWireHint ||
      wireAutoSpecLocked
    ) {
      return
    }
    const hint = guidanceEval.nextWireHint
    if (wirePhase !== hint.phaseCode) setWirePhase(hint.phaseCode)
    if (wireCrossSectionMm2 !== hint.crossSectionMm2) {
      setWireCrossSectionMm2(hint.crossSectionMm2)
    }
  }, [
    electricalEntryMode,
    guidanceEval.antiSpoilerLocked,
    guidanceEval.nextWireHint,
    wireAutoSpecLocked,
    wirePhase,
    wireCrossSectionMm2,
    setWirePhase,
    setWireCrossSectionMm2,
  ])

  useEffect(() => {
    if (wireHintActive && (guidanceEval.antiSpoilerLocked || !guidanceEval.nextWireHint)) {
      setWireHintActive(false)
    }
  }, [wireHintActive, guidanceEval.antiSpoilerLocked, guidanceEval.nextWireHint])

  useEffect(() => {
    viewportRef.current?.setWrongWireIds?.(guidanceEval.wrongWireIds)
  }, [guidanceEval.wrongWireIds])

  const isTroubleshootingMode =
    !isAutomationScene &&
    (electricalEntryMode === 'troubleshoot' ||
      Boolean(simAudit?.hasActiveAssessment || simAudit?.examLocked))
  const isExamAssessmentMode = Boolean(
    guidanceEval.antiSpoilerLocked || simAudit?.hasActiveAssessment || simAudit?.examLocked,
  )

  useEffect(() => {
    if (isTroubleshootingMode && mainPowerEnergized) {
      setFaultObservedWithPower((prev) => (prev ? prev : true))
    }
  }, [isTroubleshootingMode, mainPowerEnergized])

  useEffect(() => {
    if (!isTroubleshootingMode || !sampledMeter) return
    if (
      sampledMeter.redKey !== redProbeKey ||
      sampledMeter.blackKey !== blackProbeKey ||
      sampledMeter.mode !== meterRange
    ) {
      return
    }
    setMeasurementLog((prev) =>
      appendMeasurementLog(prev, {
        redKey: sampledMeter.redKey,
        blackKey: sampledMeter.blackKey,
        reading: sampledMeter.reading,
        topologySignature: sampledMeter.topologySig,
        components: activeProject.components,
        wires: effectiveWires,
      }),
    )
  }, [
    isTroubleshootingMode,
    sampledMeter,
    redProbeKey,
    blackProbeKey,
    meterRange,
    activeProject.components,
    effectiveWires,
  ])

  useEffect(
    () => () => {
      if (guidedWireHintTimerRef.current !== null) {
        window.clearTimeout(guidedWireHintTimerRef.current)
      }
    },
    [],
  )

  const onboardingPolicy = useMemo(
    () => evaluateOnboardingPolicy({ machineDisableOnboarding }),
    [machineDisableOnboarding, onboardingNonce],
  )
  const showWorkbenchOnboarding =
    !anyModalOpen &&
    (isAutomationScene
      ? onboardingPolicy.showAutomationBanner
      : onboardingPolicy.showElectricalBanner)

  useEffect(() => {
    viewportRef.current?.setWirePreview?.({
      startKey:
        wireStartTerm
          ? terminalKey(wireStartTerm.componentId, wireStartTerm.terminalId)
          : null,
      color: WIRE_PHASE_TO_COLOR[wirePhase],
    })
  }, [wireStartTerm, wirePhase])

  useEffect(() => {
    const hint =
      wireHintActive && !guidanceEval.antiSpoilerLocked ? guidanceEval.nextWireHint : null
    viewportRef.current?.setGuidedWireHint?.(
      hint
        ? { fromKey: hint.fromKey, toKey: hint.toKey, label: `${hint.fromLabel} → ${hint.toLabel}` }
        : null,
    )
  }, [wireHintActive, guidanceEval.antiSpoilerLocked, guidanceEval.nextWireHint])

  useEffect(() => {
    viewportRef.current?.setShowCurrentFlow?.(showCurrentFlow)
  }, [showCurrentFlow])

  useEffect(() => {
    viewportRef.current?.setDuctCoversOpen?.(ductCoversOpen)
  }, [ductCoversOpen])

  const canShowMotorNumbers = motorBoxOpenIds.size > 0 && activeCameraPreset === 'motor' && cameraMode === 'focus' && !isAutomationScene
  useEffect(() => {
    viewportRef.current?.setMotorTerminalNumbers?.(canShowMotorNumbers && showMotorNumbers)
  }, [canShowMotorNumbers, showMotorNumbers, projectSessionNonce])

  useEffect(() => {
    viewportRef.current?.setHighlightedComponent?.(highlightedComponentId)
  }, [highlightedComponentId])

  const wireCountByTerminal = useMemo(() => {
    const map = new Map<string, number>()
    for (const w of effectiveWires) {
      const a = terminalKey(w.fromComponentId, w.fromTerminalId)
      const b = terminalKey(w.toComponentId, w.toTerminalId)
      map.set(a, (map.get(a) ?? 0) + 1)
      map.set(b, (map.get(b) ?? 0) + 1)
    }
    return map
  }, [effectiveWires])

  // 10. Undo / Redo handler
  const handleUndoRedo = useCallback(
    async (direction: 'undo' | 'redo') => {
      const client = simClientRef.current
      if (!client) return
      const res = await executeTopologyUndoRedo({
        direction,
        client,
        currentProject: activeProject,
        onSyncExternalHmiBindings: async (restoredHmi) => {
          if (activeProject.driver !== 'BUILTIN_IEC') {
            const sceneDef = getBenchmarkSceneDefinition(activeProject.sceneId)
            const prof = resolveDriverIoProfile(activeProject.driver)
            const hmiBindings = buildEffectiveSidecarHmiBindings(
              restoredHmi,
              sceneDef,
              prof.brand,
              activeProject.plcConfig?.modbusPreset,
            )
            await client.reconfigureExternalPlcSession(hmiBindings)
          }
        },
        onApplyProject: (snap) => {
          if (!isAutomationScene && snap.electricalEntryMode) {
            const curNonce = useWorkbenchStore.getState().projectSessionNonce
            loadedProjectSignatureRef.current = `${simClientGenRef.current}:${curNonce}:${activeProject.projectId}:${activeProject.sceneId}:${snap.electricalEntryMode}`
            if (snap.electricalEntryMode !== electricalEntryMode) {
              setElectricalEntryMode(snap.electricalEntryMode)
              setActiveTool(
                snap.electricalEntryMode === 'guided' || snap.electricalEntryMode === 'autonomous'
                  ? 'wire'
                  : 'select',
              )
            }
          }
          updateActiveProject((prev) => ({
            ...prev,
            components: [...snap.components],
            wires: [...snap.wires],
            ioMappings: [...snap.ioMappings],
            hmiProject: snap.hmiProject,
          }))
        },
      })
      if (!res.ok) {
        if (res.reason !== 'empty_stack') {
          handleRuleError(res.reason, res.message)
        }
        return
      }
      useSimTelemetryStore.getState().resetVerificationMilestones(activeProject.sceneId)
      setWireStartTerm(null)
      setSelectedWireId(null)
    },
    [
      activeProject,
      isAutomationScene,
      electricalEntryMode,
      setElectricalEntryMode,
      setActiveTool,
      updateActiveProject,
      handleRuleError,
      setSelectedWireId,
    ],
  )

  // Camera preset switching
  const handleSelectCameraPreset = useCallback((preset: CameraPresetId) => {
    const vp = viewportRef.current
    if (!vp) return
    setActiveCameraPreset(preset)
    switch (preset) {
      case 'cabinet':
        if (vp.focusCabinetContent) vp.focusCabinetContent()
        else vp.enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
        return
      case 'bench_overview':
        if (vp.focusBenchOverview) vp.focusBenchOverview()
        else vp.enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
        return
      case 'motor':
        if (vp.focusMotorBench) vp.focusMotorBench()
        else vp.enterWorkstationFocus(MOTOR_BENCH_FOCUS_TARGET)
        return
      case 'island':
        if (vp.focusAutomationStage) vp.focusAutomationStage()
        else vp.enterWorkstationFocus(AUTOMATION_ISLAND_FOCUS_TARGET)
        return
      case 'top':
        vp.enterWorkstationFocus(AUTOMATION_TOP_FOCUS_TARGET)
        return
      case 'overview': {
        const cur = useWorkbenchStore.getState().activeProject
        if (resolveStageBayMode(cur.sceneId, cur.wiringMode) === 'island-only') {
          if (vp.focusAutomationStage) vp.focusAutomationStage()
          else vp.enterWorkstationFocus(AUTOMATION_ISLAND_FOCUS_TARGET)
        } else {
          vp.enterWorkstationFocus(DUAL_BAY_OVERVIEW_TARGET)
        }
        return
      }
      case 'fps':
        vp.exitWorkstationFocus()
        return
    }
  }, [])

  const handleEscapeWorkbench = useCallback(() => {
    if (
      activeDndItemRef.current ||
      pendingMountDevice ||
      performance.now() - lastDndCancelTsRef.current < 250
    ) {
      dndPointerOriginRef.current = null
      activeDndItemRef.current = null
      setPendingMountDevice(null)
      viewportRef.current?.setDinPlacementPreview(null)
    } else if (stageContextMenu) {
      setStageContextMenu(null)
    } else if (wireStartTerm) {
      setWireStartTerm(null)
      clearUnpreparedWirePrompt()
      viewportRef.current?.setRubberBandTargetTerminal?.(null)
    } else if (unpreparedWirePrompt) {
      clearUnpreparedWirePrompt()
    } else if (schematicMaximized) {
      setSchematicMaximized(false)
    } else if (expandedPane) {
      setExpandedPane(null)
    } else if (rewireMode) {
      setRewireMode(null)
    } else if (selectedWireId) {
      setSelectedWireId(null)
    } else if (tuningDeviceId) {
      setTuningDeviceId(null)
      setTuningAnchor(null)
    } else if (layoutArrangeMode) {
      setLayoutArrangeMode(false)
    } else if (cameraMode === 'focus') {
      const vp = viewportRef.current
      if (vp?.cancelPendingOrExitFocus) {
        if (vp.cancelPendingOrExitFocus()) {
          setActiveCameraPreset('fps')
        }
      } else {
        vp?.exitWorkstationFocus()
        setActiveCameraPreset('fps')
      }
    }
  }, [
    pendingMountDevice,
    stageContextMenu,
    wireStartTerm,
    unpreparedWirePrompt,
    clearUnpreparedWirePrompt,
    schematicMaximized,
    expandedPane,
    rewireMode,
    selectedWireId,
    tuningDeviceId,
    layoutArrangeMode,
    cameraMode,
    setSelectedWireId,
    setLayoutArrangeMode,
  ])

  const handleActivateBenchDmm = useCallback(() => {
    activateBenchMeter('dmm')
    setWireStartTerm(null)
    viewportRef.current?.focusBenchMeter?.('dmm')
  }, [activateBenchMeter])

  // Scoped hotkey registration + modal isolation (DESIGN.md Principle 7)
  useWorkbenchHotkeys({
    anyModalOpen,
    isAutomationScene,
    isSoftIoAutomationMode,
    isFpsRoam: cameraMode === 'fps',
    viewportRef,
    onUndo: () => void handleUndoRedo('undo'),
    onRedo: () => void handleUndoRedo('redo'),
    onSelectTool: handleSelectTool,
    onOpenMeterTab: handleActivateBenchDmm,
    onSelectCameraPreset: handleSelectCameraPreset,
    onEscapeWorkbench: handleEscapeWorkbench,
  })

  const commitTopologySnapshot = useCallback(
    (nextProject: PlcProject, modeOverride?: ElectricalEntryMode) => {
      recordTopologyCheckpoint(
        nextProject,
        isAutomationScene ? undefined : (modeOverride ?? electricalEntryMode),
      )
    },
    [isAutomationScene, electricalEntryMode],
  )

  const handleToggleConstructionMode = useCallback(async () => {
    const next = constructionMode === 'strict' ? 'fast' : 'strict'
    setConstructionMode(next)
    setWirePrepState(next === 'fast' ? 'crimped' : 'raw')
    await simClientRef.current?.setConstructionMode(next)
  }, [constructionMode, setConstructionMode])

  const handleAddWireBetween = useCallback(
    async (
      fromCompId: string,
      fromTermId: string,
      toCompId: string,
      toTermId: string,
      bypassPrepCheck = false,
    ): Promise<boolean> => {
      const client = simClientRef.current
      if (!client) return false
      // Real strict-mode wire prep check (P7d: preserves selected start terminal and highlights prep controls!)
      if (constructionMode === 'strict' && wirePrepState !== 'crimped' && !bypassPrepCheck) {
        const toComp = useWorkbenchStore
          .getState()
          .activeProject.components.find((c) => c.id === toCompId)
        const toLabel = `${toComp?.designator ?? toCompId.toUpperCase()} · ${toTermId}`
        const anchorX =
          hoverTerm && hoverTerm.componentId === toCompId && hoverTerm.terminalId === toTermId
            ? hoverTerm.screenX
            : Math.round(stageBounds.width * 0.5)
        const anchorY =
          hoverTerm && hoverTerm.componentId === toCompId && hoverTerm.terminalId === toTermId
            ? hoverTerm.screenY
            : Math.round(stageBounds.height * 0.45)
        const promptEpoch = ++unpreparedWirePromptEpochRef.current
        setUnpreparedWirePrompt({
          fromCompId,
          fromTermId,
          toCompId,
          toTermId,
          toLabel,
          screenX: anchorX,
          screenY: anchorY,
        })
        notify('规范施工档：接线前需先剥线并压接冷压端子（已保留所选起点，可在端子旁或此处点一键预制并接线）。', {
          id: 'strict-wire-prep-required',
          severity: 'warning',
          action: {
            label: '一键预制并接线',
            onClick: () => {
              if (unpreparedWirePromptEpochRef.current !== promptEpoch) return
              clearUnpreparedWirePrompt()
              setWirePrepState('crimped')
              void handleAddWireBetween(fromCompId, fromTermId, toCompId, toTermId, true).then(
                (ok) => {
                  if (ok && !continuousWiring) setWireStartTerm(null)
                },
              )
            },
          },
        })
        return false
      }
      clearUnpreparedWirePrompt()
      const wireId = `w_user_${Date.now().toString(36)}_${wireSeqRef.current++}`
      const wire: WireInstance = {
        id: wireId,
        fromComponentId: fromCompId,
        fromTerminalId: fromTermId,
        toComponentId: toCompId,
        toTerminalId: toTermId,
        color: WIRE_PHASE_TO_COLOR[wirePhase],
        crossSectionMm2: wireCrossSectionMm2,
        ferrule: wireFerrule,
        screwTightened: constructionMode === 'fast',
        labelTube: wireLabelTube.trim() ? wireLabelTube.trim().slice(0, 16) : undefined,
        waypoints: [],
      }
      const res = await client.addWire(wire)
      if (!res.ok) {
        handleRuleError(res.code, res.message)
        return false
      }
      benchAudio.playSwitchClick(false)
      setWireAutoSpecLocked(false)
      if (constructionMode === 'strict' && !continuousWiring) {
        setWirePrepState('raw')
      }
      let nextProj: PlcProject | null = null
      updateActiveProject((prev) => {
        nextProj = { ...prev, wires: [...prev.wires, res.value] }
        return nextProj
      })
      if (nextProj) commitTopologySnapshot(nextProj)
      return true
    },
    [
      wirePhase,
      wireCrossSectionMm2,
      wireFerrule,
      wireLabelTube,
      constructionMode,
      wirePrepState,
      continuousWiring,
      hoverTerm,
      stageBounds,
      setWireAutoSpecLocked,
      updateActiveProject,
      commitTopologySnapshot,
      handleRuleError,
    ],
  )

  const handleUpdateSelectedWire = useCallback(
    async (
      wireId: string,
      patch: Partial<
        Pick<
          WireInstance,
          | 'fromComponentId'
          | 'fromTerminalId'
          | 'toComponentId'
          | 'toTerminalId'
          | 'color'
          | 'labelTube'
          | 'screwTightened'
          | 'fromScrewTightened'
          | 'toScrewTightened'
          | 'bendOffset'
        >
      >,
    ) => {
      const client = simClientRef.current
      if (!client) return
      const res = await client.updateWire(wireId, patch)
      if (!res.ok) {
        // Immediately roll back any optimistic 3D bendOffset preview so screen never diverges from kernel
        viewportRef.current?.forceRebuildWires?.(useWorkbenchStore.getState().activeProject.wires)
        handleRuleError(res.code, res.message)
        return
      }
      benchAudio.playScrewTighten()
      let nextProj: PlcProject | null = null
      updateActiveProject((prev) => {
        const updated: PlcProject = {
          ...prev,
          wires: prev.wires.map((w) => (w.id === wireId ? res.value : w)),
        }
        nextProj = updated
        return updated
      })
      if (nextProj) commitTopologySnapshot(nextProj)
      useSimTelemetryStore.getState().resetVerificationMilestones(activeProject.sceneId)
    },
    [activeProject.sceneId, updateActiveProject, commitTopologySnapshot, handleRuleError],
  )

  const handleTightenAllWires = useCallback(async () => {
    const client = simClientRef.current
    if (!client) return
    const loose = effectiveWires.filter((w) => !isWireFullyTightened(w))
    if (loose.length === 0) return
    let latestWires = [...effectiveWires]
    for (const w of loose) {
      const res = await client.updateWire(w.id, {
        screwTightened: true,
        fromScrewTightened: true,
        toScrewTightened: true,
      })
      if (!res.ok) {
        handleRuleError(res.code, res.message)
        return
      }
      latestWires = latestWires.map((cur) => (cur.id === w.id ? res.value : cur))
    }
    let nextProj: PlcProject | null = null
    updateActiveProject((prev) => {
      nextProj = { ...prev, wires: latestWires }
      return nextProj
    })
    if (nextProj) commitTopologySnapshot(nextProj)
  }, [effectiveWires, updateActiveProject, commitTopologySnapshot, handleRuleError])

  const handleRemoveWireById = useCallback(
    async (wireId: string, toolOverride?: ActiveWorkbenchTool) => {
      const client = simClientRef.current
      if (!client) return
      const res = await client.removeWire(wireId, toolOverride ?? activeTool)
      if (!res.ok) {
        handleRuleError(res.code, res.message)
        return
      }
      if (selectedWireId === wireId) setSelectedWireId(null)
      benchAudio.playWireCut()
      let nextProj: PlcProject | null = null
      updateActiveProject((prev) => {
        const updated: PlcProject = { ...prev, wires: res.value }
        nextProj = updated
        return updated
      })
      if (nextProj) commitTopologySnapshot(nextProj)
      notify('已拆除导线', {
        id: 'wire-removed',
        severity: 'info',
        duration: 3500,
        action: { label: '撤销', onClick: () => void handleUndoRedo('undo') },
      })
    },
    [
      activeTool,
      selectedWireId,
      setSelectedWireId,
      updateActiveProject,
      commitTopologySnapshot,
      handleRuleError,
      handleUndoRedo,
    ],
  )

  const executeClearAllWires = useCallback(async () => {
    const client = simClientRef.current
    if (!client) return
    const deEnergized = await powerOffAllBreakers()
    if (!deEnergized) {
      handleRuleError('live_wiring_forbidden', '请先断开全部断路器后再清空导线。')
      return
    }
    const nextDevices = mountedComponentsToDeviceSpecs(activeProject.components)
    const syncRes = await client.syncEditableTopology({ devices: nextDevices, wires: [] })
    if (!syncRes.ok) {
      handleRuleError(syncRes.code, syncRes.message)
      return
    }
    const nextProj: PlcProject = { ...activeProject, wires: [] }
    updateActiveProject(() => nextProj)
    commitTopologySnapshot(nextProj)
    useSimTelemetryStore.getState().resetVerificationMilestones(activeProject.sceneId)
    setSelectedWireId(null)
    setWireStartTerm(null)
    notify('已清空全部柜内导线', {
      id: 'wires-cleared',
      severity: 'info',
      duration: 4500,
      action: { label: '撤销', onClick: () => void handleUndoRedo('undo') },
    })
  }, [
    activeProject,
    powerOffAllBreakers,
    handleRuleError,
    updateActiveProject,
    commitTopologySnapshot,
    setSelectedWireId,
    handleUndoRedo,
  ])

  const handleRequestClearAllWires = useCallback(() => {
    if (mainPowerEnergized) {
      setPendingAlert({ kind: 'live_clear_wires' })
      return
    }
    void executeClearAllWires()
  }, [mainPowerEnergized, executeClearAllWires])

  const handleContextualTighten = useCallback(
    async (componentId: string, terminalId: string) => {
      const client = simClientRef.current
      if (!client) return
      const res = await client.tightenTerminal(componentId, terminalId, 'screwdriver')
      if (!res.ok) {
        handleRuleError(res.code, res.message)
        return
      }
      benchAudio.playScrewTighten()
      let nextProj: PlcProject | null = null
      updateActiveProject((prev) => {
        nextProj = { ...prev, wires: res.value.wires }
        return nextProj
      })
      if (nextProj) commitTopologySnapshot(nextProj)
      useSimTelemetryStore.getState().resetVerificationMilestones(activeProject.sceneId)
    },
    [activeProject.sceneId, updateActiveProject, commitTopologySnapshot, handleRuleError],
  )

  const handleStepStripWire = useCallback(() => {
    setWirePrepState('stripped')
    benchAudio.playWireCut()
  }, [])

  const handleStepCrimpWire = useCallback(() => {
    setWirePrepState('crimped')
    benchAudio.playScrewTighten()
  }, [])

  const handleOneClickWirePrep = useCallback(() => {
    setWirePrepState('crimped')
    benchAudio.playScrewTighten()
    setActiveTool('wire')
  }, [setActiveTool])

  const handleTerminalAction = useCallback(
    async (
      componentId: string,
      terminalId: string,
      label: string,
      shiftKey = false,
      fromSchematic = false,
    ) => {
      const key = terminalKey(componentId, terminalId)
      const client = simClientRef.current
      if (!client) return
      setStageContextMenu(null)

      if (rewireMode) {
        const patch =
          rewireMode.end === 'from'
            ? { fromComponentId: componentId, fromTerminalId: terminalId }
            : { toComponentId: componentId, toTerminalId: terminalId }
        setRewireMode(null)
        await handleUpdateSelectedWire(rewireMode.wireId, patch)
        return
      }

      if (drawerTab === 'fault' && activeTool === 'select' && !fromSchematic) {
        setPickedSuspectTargetId(componentId)
      }

      const isMeterModeActive = activeBenchMeter === 'dmm'

      if (isMeterModeActive && (activeTool === 'select' || fromSchematic)) {
        if (!probePinned) {
          if (shiftKey) {
            setBlackProbeKey(key)
          } else if (!redProbeKey || blackProbeKey) {
            setRedProbeKey(key)
          } else {
            setBlackProbeKey(key)
          }
          benchAudio.playSwitchClick(false)
        }
        return
      }

      const guidedContextWiring =
        !fromSchematic &&
        shouldTriggerGuidedContextWiringPick({
          isAutomationScene,
          electricalEntryMode,
          heroActionKind: guidanceEval.heroAction.kind,
          activeTool,
          holdingProbe: isMeterModeActive,
          isDragging: isDraggingWire,
          isAssessmentOrExam: isExamAssessmentMode,
        })

      if (activeTool === 'wire' || fromSchematic || guidedContextWiring) {
        if (fromSchematic && activeTool !== 'wire') {
          setActiveTool('wire')
        }
        if (guidedContextWiring) {
          setGuidedWireToolHint(true)
          if (guidedWireHintTimerRef.current !== null) {
            window.clearTimeout(guidedWireHintTimerRef.current)
          }
          guidedWireHintTimerRef.current = window.setTimeout(() => {
            setGuidedWireToolHint(false)
            guidedWireHintTimerRef.current = null
          }, 2400)
        }
        if (!wireStartTerm) {
          setWireStartTerm({ componentId, terminalId, label })
          setSelectedWireId(null)
        } else if (
          wireStartTerm.componentId === componentId &&
          wireStartTerm.terminalId === terminalId
        ) {
          setWireStartTerm(null)
        } else {
          const start = wireStartTerm
          const keepStart = continuousWiring || shiftKey
          const added = await handleAddWireBetween(
            start.componentId,
            start.terminalId,
            componentId,
            terminalId,
          )
          if (added && !keepStart) setWireStartTerm(null)
        }
        return
      }

      if (activeTool === 'screwdriver') {
        await handleContextualTighten(componentId, terminalId)
        return
      }

      if (activeTool === 'probe') {
        const lit = await client.testVoltageProbe(key)
        setVoltageProbeKey(key)
        setVoltageProbeLit(lit)
        benchAudio.playSwitchClick(false)
        notify(
          lit
            ? `验电笔测得 ${label} 带电（≥ 50 V，氖管发亮）`
            : `验电笔测得 ${label} 无危险电压（氖管熄灭）`,
          { id: 'voltage-probe-result', severity: lit ? 'warning' : 'info', duration: 3000 },
        )
        return
      }

      viewportRef.current?.focusAnchorById(key)
    },
    [
      rewireMode,
      drawerTab,
      activeBenchMeter,
      activeTool,
      probePinned,
      redProbeKey,
      blackProbeKey,
      wireStartTerm,
      continuousWiring,
      isAutomationScene,
      electricalEntryMode,
      guidanceEval.heroAction.kind,
      isDraggingWire,
      isExamAssessmentMode,
      setActiveTool,
      setSelectedWireId,
      handleUpdateSelectedWire,
      handleAddWireBetween,
      handleContextualTighten,
    ],
  )

  const handleWireAction = useCallback(
    async (wireId: string) => {
      setStageContextMenu(null)
      if (activeBenchMeter === 'clamp' && activeTool === 'select') {
        setClampWireId(wireId)
        benchAudio.playSwitchClick(false)
        return
      }
      if (drawerTab === 'fault' && activeTool === 'select') {
        setPickedSuspectTargetId(wireId)
        return
      }
      if (activeTool === 'cutter') {
        await handleRemoveWireById(wireId, 'cutter')
        return
      }
      setSelectedWireId(selectedWireId === wireId ? null : wireId)
    },
    [
      activeTool,
      activeBenchMeter,
      drawerTab,
      selectedWireId,
      setSelectedWireId,
      handleRemoveWireById,
    ],
  )

  const handleComponentAction = useCallback(
    (componentId: string, meta?: ComponentClickMeta) => {
      setStageContextMenu(null)
      const client = simClientRef.current
      const latestSnap = client?.getLatestSnapshot() ?? null
      if (!client || !latestSnap) return
      if (drawerTab === 'fault' && activeTool === 'select') {
        setPickedSuspectTargetId(componentId)
      }
      // If 3D tachometer is active and user clicks a motor, aim laser directly at that motor shaft!
      if (activeBenchMeter === 'tacho' && latestSnap.motors[componentId]) {
        setTachoMotorId(componentId)
        benchAudio.playSwitchClick(false)
        return
      }
      const b = latestSnap.breakers[componentId]
      if (b) {
        benchAudio.playSwitchClick(true)
        void client.setBreakerClosed(componentId, !b.closed)
        return
      }
      if (latestSnap.motors[componentId]) {
        benchAudio.playSwitchClick(false)
        setMotorBoxOpenIds((prev) => {
          const next = new Set(prev)
          if (next.has(componentId)) next.delete(componentId)
          else next.add(componentId)
          return next
        })
        return
      }
      if (
        latestSnap.timers[componentId] ||
        latestSnap.thermalRelays[componentId] ||
        latestSnap.vfds[componentId]
      ) {
        setTuningDeviceId((cur) => {
          const next = cur === componentId ? null : componentId
          setTuningAnchor(next && meta ? { screenX: meta.screenX, screenY: meta.screenY } : null)
          return next
        })
        return
      }
      if (componentId in latestSnap.switchesPressed) {
        benchAudio.playSwitchClick(false)
        void client.setSwitchPressed(componentId, true)
        window.setTimeout(() => {
          void simClientRef.current?.setSwitchPressed(componentId, false)
        }, 360)
      }
    },
    [drawerTab, activeTool, activeBenchMeter],
  )

  const handleSwitchPressChange = useCallback(
    (componentId: string, pressed: boolean, shiftKey = false) => {
      const client = simClientRef.current
      const snap = client?.getLatestSnapshot()
      if (!client || !snap || !(componentId in snap.switchesPressed)) return
      if (shiftKey && pressed) {
        // Shift+Click toggles latched hold state on pushbutton
        const nextVal = !snap.switchesPressed[componentId]
        benchAudio.playSwitchClick(false)
        void client.setSwitchPressed(componentId, nextVal)
        return
      }
      if (pressed) benchAudio.playSwitchClick(false)
      void client.setSwitchPressed(componentId, pressed)
    },
    [],
  )

  const openMotorTerminalBoxAndFocus = useCallback(
    (componentId: string, focusCamera = true) => {
      setMotorBoxOpenIds((prev) => {
        if (prev.has(componentId)) return prev
        const next = new Set(prev)
        next.add(componentId)
        return next
      })
      if (focusCamera) {
        viewportRef.current?.focusComponentById?.(componentId)
        setActiveCameraPreset('motor')
      }
    },
    [],
  )

  const isMotorComponentId = useCallback(
    (componentId: string): boolean =>
      activeProject.components.some(
        (c) =>
          c.id === componentId &&
          (c.catalogId === 'motor-3ph' || c.parameters?.engineKind === 'MOTOR_3P'),
      ),
    [activeProject.components],
  )

  const focusGuidedEndpoint = useCallback((fromKey: string, toKey: string) => {
    const start = wireStartTerm && terminalKey(wireStartTerm.componentId, wireStartTerm.terminalId)
    const target = start === fromKey ? toKey : fromKey
    const componentId = target.split(':')[0]!
    if (isMotorComponentId(componentId)) {
      openMotorTerminalBoxAndFocus(componentId)
    } else {
      viewportRef.current?.focusComponentById?.(componentId)
      setActiveCameraPreset('cabinet')
    }
  }, [wireStartTerm, isMotorComponentId, openMotorTerminalBoxAndFocus])

  const guidedFocusKey = useRef('')
  useEffect(() => {
    const hint = guidanceEval.nextWireHint
    if (electricalEntryMode !== 'guided' || guidanceEval.antiSpoilerLocked || !hint || activeTool !== 'wire') {
      guidedFocusKey.current = ''
      return
    }
    const motor = [hint.fromKey, hint.toKey].map((key) => key.split(':')[0]!).find(isMotorComponentId)
    if (!motor && !guidedFocusKey.current) return
    if (motor && !terminals.some((terminal) => terminal.componentId === motor)) return
    const start = wireStartTerm && terminalKey(wireStartTerm.componentId, wireStartTerm.terminalId)
    if (start && start !== hint.fromKey && start !== hint.toKey) return
    const signature = `${projectSessionNonce}:${hint.fromKey}:${hint.toKey}:${start ?? ''}`
    if (signature === guidedFocusKey.current) return
    if (motor) openMotorTerminalBoxAndFocus(motor, false)
    const frame = window.requestAnimationFrame(() => {
      guidedFocusKey.current = motor ? signature : ''
      focusGuidedEndpoint(hint.fromKey, hint.toKey)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [
    activeTool, terminals, projectSessionNonce, wireStartTerm, focusGuidedEndpoint,
    electricalEntryMode,
    guidanceEval.antiSpoilerLocked,
    guidanceEval.nextWireHint,
    isMotorComponentId,
    openMotorTerminalBoxAndFocus,
  ])

  const handleMotorBoxCoverClick = useCallback(
    (componentId: string) => {
      benchAudio.playSwitchClick(false)
      openMotorTerminalBoxAndFocus(componentId, true)
    },
    [openMotorTerminalBoxAndFocus],
  )

  const handleMotorBridgeClick = useCallback(
    (componentId: string) => {
      const snap = simClientRef.current?.getLatestSnapshot()
      const cur = snap?.motors[componentId]?.bridge ?? 'Y'
      const next: MotorBridgeMode = cur === 'Y' ? 'DELTA' : cur === 'DELTA' ? 'NONE' : 'Y'
      benchAudio.playSwitchClick(false)
      void handleSetMotorBridge(componentId, next)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const knobDragAccumRef = useRef<{
    compId: string
    kind: 'timer' | 'fr' | 'vfd'
    value: number
    lastCommitted: number
    lastTs: number
  } | null>(null)

  const handleDeviceKnobDelta = useCallback(
    (componentId: string, deltaNorm: number, shiftKey = false) => {
      const snap = simClientRef.current?.getLatestSnapshot()
      if (!snap) return
      const now = performance.now()
      const scale = shiftKey ? 3 : 1
      const timer = snap.timers[componentId]
      if (timer) {
        const prev = knobDragAccumRef.current
        const continuing = prev && prev.compId === componentId && prev.kind === 'timer' && now - prev.lastTs < 450
        const raw = Math.max(0.5, Math.min(15, (continuing ? prev.value : timer.delaySeconds) + deltaNorm * 6 * scale))
        const next = Math.max(0.5, Math.min(15, Math.round(raw * 2) / 2))
        const baseCommitted = continuing ? prev.lastCommitted : timer.delaySeconds
        knobDragAccumRef.current = { compId: componentId, kind: 'timer', value: raw, lastCommitted: next, lastTs: now }
        if (next !== baseCommitted) {
          benchAudio.playDialClick()
          void simClientRef.current?.setTimerConfig(componentId, { delaySeconds: next })
          useWorkbenchStore.getState().updateActiveProject((prev) => ({
            ...prev,
            components: syncComponentBridgeAndParams(prev.components, componentId, {
              paramsPatch: { timerDelaySeconds: next },
            }),
          }))
        }
        return
      }
      const fr = snap.thermalRelays[componentId]
      if (fr) {
        const prev = knobDragAccumRef.current
        const continuing = prev && prev.compId === componentId && prev.kind === 'fr' && now - prev.lastTs < 450
        const raw = Math.max(1.0, Math.min(20.0, (continuing ? prev.value : fr.ratedCurrentAmps) + deltaNorm * 8 * scale))
        const next = Math.max(1.0, Math.min(20.0, Math.round(raw * 2) / 2))
        const baseCommitted = continuing ? prev.lastCommitted : fr.ratedCurrentAmps
        knobDragAccumRef.current = { compId: componentId, kind: 'fr', value: raw, lastCommitted: next, lastTs: now }
        if (next !== baseCommitted) {
          benchAudio.playDialClick()
          void simClientRef.current?.setThermalRelayConfig(componentId, { ratedCurrentAmps: next })
          useWorkbenchStore.getState().updateActiveProject((prev) => ({
            ...prev,
            components: syncComponentBridgeAndParams(prev.components, componentId, {
              paramsPatch: { ratedCurrentAmps: next },
            }),
          }))
        }
        return
      }
      const vfd = snap.vfds[componentId]
      if (vfd) {
        const baseFreq = vfd.puFreqHz ?? vfd.outputFreqHz
        const prev = knobDragAccumRef.current
        const continuing = prev && prev.compId === componentId && prev.kind === 'vfd' && now - prev.lastTs < 450
        const raw = Math.max(0, Math.min(50, (continuing ? prev.value : baseFreq) + deltaNorm * 25 * scale))
        const next = Math.max(0, Math.min(50, Math.round(raw)))
        const baseCommitted = continuing ? prev.lastCommitted : Math.round(baseFreq)
        knobDragAccumRef.current = { compId: componentId, kind: 'vfd', value: raw, lastCommitted: next, lastTs: now }
        if (next !== baseCommitted) {
          benchAudio.playDialClick()
          void simClientRef.current?.setVfdPuCommand(componentId, { freqHz: next })
        }
      }
    },
    [],
  )

  const handleComponentMoveCommit = useCallback(
    (evt: ComponentMoveCommitEvent) => {
      if (mainPowerEnergized) {
        handleRuleError('live_wiring_forbidden', '严禁带电挪动元器件位置，请先断开 QF1 总闸！')
        // Re-sync viewport layout to snap device back to authoritative coordinates
        void viewportRef.current?.syncSceneLayout(visuals, effectiveWires)
        return
      }
      benchAudio.playSwitchClick(false)
      let nextProj: PlcProject | null = null
      updateActiveProject((prev) => {
        nextProj = {
          ...prev,
          components: prev.components.map((c) =>
            c.id === evt.componentId ? { ...c, position: [...evt.position] } : c,
          ),
        }
        return nextProj
      })
      if (nextProj) commitTopologySnapshot(nextProj)
    },
    [mainPowerEnergized, visuals, effectiveWires, handleRuleError, updateActiveProject, commitTopologySnapshot],
  )

  const handleBenchMeterInteract = useCallback(
    (evt: BenchMeterInteractEvent) => {
      setStageContextMenu(null)
      activateBenchMeter(evt.meterId)
      if (evt.meterId === 'dmm') {
        if (evt.part === 'dial') {
          const nextMode =
            evt.targetMode ??
            (() => {
              const idx = DMM_DIAL_MODES.indexOf(meterRange)
              const step = evt.shiftKey ? -1 : 1
              return DMM_DIAL_MODES[(idx + step + DMM_DIAL_MODES.length) % DMM_DIAL_MODES.length]!
            })()
          if (nextMode !== meterRange) {
            benchAudio.playDialClick()
            setMeterRange(nextMode)
          }
          return
        }
        if (evt.part === 'jack:A10') {
          benchAudio.playSwitchClick(false)
          setDmmJacks({ redJack: benchMeters.dmm.redJack === 'A10' ? 'UNPLUGGED' : 'A10' })
          return
        }
        if (evt.part === 'jack:V_OHM') {
          benchAudio.playSwitchClick(false)
          setDmmJacks({ redJack: benchMeters.dmm.redJack === 'V_OHM' ? 'UNPLUGGED' : 'V_OHM' })
          return
        }
        if (evt.part === 'jack:COM') {
          benchAudio.playSwitchClick(false)
          setDmmJacks({ blackJack: benchMeters.dmm.blackJack === 'COM' ? 'UNPLUGGED' : 'COM' })
          return
        }
        if (evt.part === 'holster') {
          setRedProbeKey(null)
          setBlackProbeKey(null)
          return
        }
      }
      benchAudio.playSwitchClick(false)
    },
    [activateBenchMeter, meterRange, setMeterRange, benchMeters.dmm, setDmmJacks],
  )

  const handleBenchMeterMoveCommit = useCallback(
    (meterId: BenchMeterId, position: Vec3) => {
      setBenchMeterPosition(meterId, position)
    },
    [setBenchMeterPosition],
  )

  const handleDndDragStart = useCallback(
    (evt: DragStartEvent) => {
      const data = evt.active.data.current as
        | { kind: 'catalog-device'; item: MountableCatalogDevice }
        | { kind: 'bench-meter'; meterId: BenchMeterId }
        | undefined
      if (!data) return
      activeDndItemRef.current = data
      const act = evt.activatorEvent as PointerEvent | MouseEvent | undefined
      dndPointerOriginRef.current =
        act && typeof act.clientX === 'number' ? { x: act.clientX, y: act.clientY } : null

      if (data.kind === 'catalog-device') {
        setPendingMountDevice(data.item)
        if (cameraMode !== 'focus') {
          viewportRef.current?.enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
        }
      } else if (data.kind === 'bench-meter') {
        const glbByMeter: Record<BenchMeterId, string> = {
          dmm: '/assets/cabinet/meter-dmm.glb',
          clamp: '/assets/cabinet/meter-clamp.glb',
          tacho: '/assets/cabinet/meter-tachometer.glb',
        }
        const labelByMeter: Record<BenchMeterId, string> = {
          dmm: '台式数字万用表',
          clamp: '钳形电流表',
          tacho: '光电转速表',
        }
        viewportRef.current?.setDinPlacementPreview({
          catalogId: `meter-${data.meterId}`,
          label: labelByMeter[data.meterId],
          widthM: data.meterId === 'dmm' ? 0.14 : 0.11,
          glbUrl: glbByMeter[data.meterId],
          mountSurface: 'bench',
        })
        if (cameraMode !== 'focus') {
          viewportRef.current?.enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
        }
      }
    },
    [cameraMode],
  )

  const handleDndDragMove = useCallback((evt: DragMoveEvent) => {
    const origin = dndPointerOriginRef.current
    const active = activeDndItemRef.current
    if (!origin || !active) return
    const cx = origin.x + evt.delta.x
    const cy = origin.y + evt.delta.y
    if (active.kind === 'catalog-device' || active.kind === 'bench-meter') {
      viewportRef.current?.updateDinDragClientPos?.(cx, cy)
    }
  }, [])

  const handleMountDeviceAtPosition = useCallback(
    async (item: MountableCatalogDevice, pos: [number, number, number]) => {
      const client = simClientRef.current
      if (!client) return
      // Always read live store components so consecutive DnD mounts never suffer stale closures
      const liveExisting = useWorkbenchStore.getState().activeProject.components
      const { mounted, spec } = buildMountedComponentForCatalogPlacement({
        item,
        existing: liveExisting,
        position: pos,
      })
      const res = await client.addComponent(spec)
      if (!res.ok) {
        handleRuleError(res.code, res.message)
        return
      }
      benchAudio.playSwitchClick(false)
      setPendingMountDevice(null)
      let nextProj: PlcProject | null = null
      updateActiveProject((prev) => {
        nextProj = { ...prev, components: [...prev.components, mounted] }
        return nextProj
      })
      if (nextProj) commitTopologySnapshot(nextProj)
    },
    [updateActiveProject, commitTopologySnapshot, handleRuleError],
  )

  const handleDndDragCancel = useCallback(() => {
    lastDndCancelTsRef.current = performance.now()
    dndPointerOriginRef.current = null
    activeDndItemRef.current = null
    setPendingMountDevice(null)
    viewportRef.current?.setDinPlacementPreview(null)
  }, [])

  const handleDndDragEnd = useCallback(
    (evt: DragEndEvent) => {
      const origin = dndPointerOriginRef.current
      const active = activeDndItemRef.current
      dndPointerOriginRef.current = null
      activeDndItemRef.current = null
      if (!active) return

      const cx = origin ? origin.x + evt.delta.x : 0
      const cy = origin ? origin.y + evt.delta.y : 0

      if (active.kind === 'catalog-device') {
        const placement = viewportRef.current?.commitDinDragDrop?.(cx, cy) ?? null
        setPendingMountDevice(null)
        if (placement) {
          void handleMountDeviceAtPosition(active.item, placement.snappedPosition)
        }
      } else if (active.kind === 'bench-meter') {
        viewportRef.current?.setDinPlacementPreview(null)
        const dropPos = viewportRef.current?.projectClientToBenchPosition?.(active.meterId, cx, cy)
        if (dropPos) {
          setBenchMeterPosition(active.meterId, dropPos)
          activateBenchMeter(active.meterId)
          benchAudio.playSwitchClick(false)
        }
      }
    },
    [activateBenchMeter, setBenchMeterPosition, handleMountDeviceAtPosition],
  )

  const handleQuickAutoMount = useCallback(
    async (item: MountableCatalogDevice) => {
      const liveComponents = useWorkbenchStore.getState().activeProject.components
      if (item.mountSurface === 'bench') {
        const existingMotors = liveComponents.filter(
          (c) => c.catalogId === 'motor-3ph',
        )
        const candidates: readonly [number, number, number][] = [
          [0, 0.851, -1.78],
          [-0.28, 0.851, -1.78],
          [0.28, 0.851, -1.78],
        ]
        const freePos =
          candidates.find(
            ([cx, , cz]) =>
              !existingMotors.some((m) => Math.hypot(m.position[0] - cx, m.position[2] - cz) < 0.22),
          ) ?? [0, 0.851, -1.78]
        await handleMountDeviceAtPosition(item, freePos)
        return
      }
      const activeRails = getCabinetDin35Rails(
        resolveCabinetBoardPreset(useWorkbenchStore.getState().activeProject.sceneId, liveComponents),
      )
      const spans: Din35MountedSpan[] = []
      for (const c of liveComponents) {
        for (const rail of activeRails) {
          if (Math.abs(c.position[1] - rail.y) < 0.06) {
            spans.push({
              componentId: c.id,
              railId: rail.id,
              centerX: c.position[0],
              widthM: estimateDeviceWidthM(
                (c.parameters?.engineKind as MountableCatalogDevice['engineKind']) ??
                  'TERMINAL_BLOCK',
              ),
            })
            break
          }
        }
      }
      for (const rail of activeRails) {
        for (
          let x = rail.minX + item.widthM / 2 + 0.01;
          x <= rail.maxX - item.widthM / 2;
          x += 0.015
        ) {
          const check = tryPlaceOnDin35Rail({
            candidateX: x,
            widthM: item.widthM,
            rail,
            existingSpans: spans,
          })
          if (check.ok) {
            await handleMountDeviceAtPosition(item, check.value.snappedPosition)
            return
          }
        }
      }
      handleRuleError('din_rail_collision', '上下 DIN35 导轨暂无空余宽度，请先拆卸多余元器件。')
    },
    [activeProject.components, handleMountDeviceAtPosition, handleRuleError],
  )

  const handleRemoveComponent = useCallback(
    async (componentId: string) => {
      const res = await simClientRef.current?.removeComponent(componentId)
      if (!res) return
      if (!res.ok) {
        handleRuleError(res.code, res.message)
        return
      }
      benchAudio.playScrewTighten()
      let nextProj: PlcProject | null = null
      updateActiveProject((prev) => {
        nextProj = { ...prev, components: prev.components.filter((c) => c.id !== componentId) }
        return nextProj
      })
      if (nextProj) commitTopologySnapshot(nextProj)
      useSimTelemetryStore.getState().resetVerificationMilestones(activeProject.sceneId)
    },
    [activeProject.sceneId, updateActiveProject, commitTopologySnapshot, handleRuleError],
  )

  const handleAutomationControlPress = useCallback(
    (evt: AutomationDirectControlEvent) => {
      const client = simClientRef.current
      const snap = client?.getLatestSnapshot()
      if (!client || !snap?.automation) return
      const auto = snap.automation
      const def = isBenchmarkAutomationSceneId(activeProject.sceneId)
        ? getBenchmarkSceneDefinition(activeProject.sceneId)
        : null
      const matchedCtrl = def?.operatorControls.find(
        (c) =>
          (evt.controlId && c.id === evt.controlId) ||
          (evt.portId && c.id === evt.portId),
      )
      if (matchedCtrl) {
        if (matchedCtrl.kind === 'momentary') {
          if (evt.pressed) benchAudio.playSwitchClick(false)
          void client.setAutomationOperatorControl(matchedCtrl.id, evt.pressed)
        } else if (matchedCtrl.kind === 'toggle' && evt.pressed) {
          const cur = Boolean(auto.sceneSnapshot.operatorControls[matchedCtrl.id] ?? matchedCtrl.defaultValue)
          benchAudio.playSwitchClick(false)
          void client.setAutomationOperatorControl(matchedCtrl.id, !cur)
        }
        return
      }
      // Fallback: direct sensor/actuator LED click toggles DI/DO online force cleanly on rising edge
      if (evt.pressed && evt.portId) {
        const port = auto.ports.find((p) => p.portId === evt.portId)
        if (port && (port.direction === 'DI' || port.direction === 'DO')) {
          const active =
            port.direction === 'DI'
              ? Boolean(auto.diPortValues[port.portId])
              : Boolean(auto.doPortValues[port.portId])
          const forced =
            port.direction === 'DI'
              ? Boolean(auto.forceDiPorts[port.portId]?.enabled)
              : Boolean(auto.forceDoPorts[port.portId]?.enabled)
          benchAudio.playSwitchClick(false)
          void client.setPortForceDigital(port.portId, !forced, !active)
        }
      }
    },
    [activeProject.sceneId],
  )

  useEffect(() => {
    handlersRef.current = {
      onTerminalAction: (c, t, l, shift, fromSch) =>
        void handleTerminalAction(c, t, l, shift, fromSch),
      onContextualTighten: (c, t) => void handleContextualTighten(c, t),
      onWireDirect: (fc, ft, tc, tt) => void handleAddWireBetween(fc, ft, tc, tt),
      onWireDragCommit: (fromKey, toKey) => {
        const [fc, ft] = fromKey.split(':')
        const [tc, tt] = toKey.split(':')
        if (fc && ft && tc && tt) {
          void handleAddWireBetween(fc, ft, tc, tt).then((ok) => {
            if (ok) setWireStartTerm(null)
          })
        }
      },
      onWireRewireCommit: (evt) => {
        const patch =
          evt.end === 'from'
            ? { fromComponentId: evt.targetComponentId, fromTerminalId: evt.targetTerminalId }
            : { toComponentId: evt.targetComponentId, toTerminalId: evt.targetTerminalId }
        void handleUpdateSelectedWire(evt.wireId, patch)
      },
      onWireBendCommit: (wireId, bendOffset) => {
        void handleUpdateSelectedWire(wireId, { bendOffset })
      },
      onWireAction: (w) => void handleWireAction(w),
      onComponentAction: (c, meta) => handleComponentAction(c, meta),
      onSwitchPressChange: (c, pressed, shift) => handleSwitchPressChange(c, pressed, shift),
      onMotorBridgeClick: (c) => handleMotorBridgeClick(c),
      onMotorBoxCoverClick: (c) => handleMotorBoxCoverClick(c),
      onDeviceKnobDelta: (c, delta, shift) => handleDeviceKnobDelta(c, delta, shift),
      onComponentMoveCommit: (evt) => handleComponentMoveCommit(evt),
      onDeviceContextMenu: (componentId, clientX, clientY) => {
        const rect = stageSectionRef.current?.getBoundingClientRect()
        const x = rect ? clientX - rect.left : clientX
        const y = rect ? clientY - rect.top : clientY
        setStageContextMenu({ kind: 'device', componentId, x, y })
      },
      onWireContextMenu: (wireId, clientX, clientY) => {
        const rect = stageSectionRef.current?.getBoundingClientRect()
        const x = rect ? clientX - rect.left : clientX
        const y = rect ? clientY - rect.top : clientY
        setStageContextMenu({ kind: 'wire', wireId, x, y })
      },
      onBenchMeterInteract: (evt) => handleBenchMeterInteract(evt),
      onBenchMeterMoveCommit: (meterId, pos) => handleBenchMeterMoveCommit(meterId, pos),
      onBenchProbeDrop: ({ color, terminalKey: tKey }) => {
        activateBenchMeter('dmm')
        benchAudio.playSwitchClick(false)
        if (color === 'red') setRedProbeKey(tKey)
        else setBlackProbeKey(tKey)
      },
      onClampWireDrop: (wireId) => {
        activateBenchMeter('clamp')
        benchAudio.playSwitchClick(false)
        setClampWireId(wireId ?? '')
      },
      onAutomationControlPress: (evt) => handleAutomationControlPress(evt),
      onDinRailPlace: (pos) => {
        if (pendingMountDevice) void handleMountDeviceAtPosition(pendingMountDevice, pos)
      },
    }
  }, [
    handleTerminalAction,
    handleContextualTighten,
    handleAddWireBetween,
    handleUpdateSelectedWire,
    handleWireAction,
    handleComponentAction,
    handleSwitchPressChange,
    handleMotorBridgeClick,
    handleMotorBoxCoverClick,
    handleDeviceKnobDelta,
    handleComponentMoveCommit,
    handleBenchMeterInteract,
    handleBenchMeterMoveCommit,
    activateBenchMeter,
    handleAutomationControlPress,
    pendingMountDevice,
    handleMountDeviceAtPosition,
  ])

  // Pop-out Schematic Window Sync: content-deduped <= 10 Hz controller + single-mount IPC registration
  const popoutSyncCtrlRef = useRef<PopoutSyncController | null>(null)
  useEffect(() => {
    const ctrl = createPopoutSyncController({ minIntervalMs: 100 })
    popoutSyncCtrlRef.current = ctrl
    return () => {
      ctrl.dispose()
      popoutSyncCtrlRef.current = null
    }
  }, [])

  const buildPopoutPayload = useCallback(
    (snap: SerializedCircuitSnapshot | null): SchematicPopoutSyncState => ({
      sceneId: activeProject.sceneId,
      theme,
      showCurrentFlow,
      activeInteractionMode:
        activeBenchMeter === 'dmm'
          ? ('probe' as const)
          : drawerTab === 'fault'
            ? ('fault' as const)
            : ('wire' as const),
      wires: effectiveWires,
      simSnap: snap,
      highlightedComponentId,
      hoveredTerminalKey: hoverTerm?.key ?? hoveredSchematicTermKey,
      wiringStartKey: wireStartTerm
        ? terminalKey(wireStartTerm.componentId, wireStartTerm.terminalId)
        : null,
      selectedWireId,
      dmmRedKey: redProbeKey,
      dmmBlackKey: blackProbeKey,
      nextWireHint: guidanceEval.nextWireHint,
      antiSpoilerLocked: guidanceEval.antiSpoilerLocked,
      wrongWireIds: guidanceEval.wrongWireIds,
      mountedComponentIds: activeProject.components.map((c) => c.id),
      canUndo: historyCounts.undoCount > 0,
      canRedo: historyCounts.redoCount > 0,
      statusBanner: wireStartTerm
        ? `起点 ${wireStartTerm.label} → 点击终点端子`
        : activeBenchMeter === 'dmm'
          ? '3D 万用表测量中 · 左键红笔(+) · Shift+左键黑笔(COM)'
          : (snap?.mainPowerEnergized ?? mainPowerEnergized)
            ? '已合闸上电（接线前请先断电）'
            : (snap?.upstreamSupplyLive ?? upstreamSupplyLive)
              ? 'QF1 上游进线带电 (220/380 V) · 拆改进线前请先切断实训台总电源'
              : '已断电安全 · 点击两端子直接接线，点击导线可选中/拆除',
    }),
    [
      activeProject.sceneId,
      activeProject.components,
      theme,
      showCurrentFlow,
      activeBenchMeter,
      drawerTab,
      effectiveWires,
      mainPowerEnergized,
      upstreamSupplyLive,
      highlightedComponentId,
      hoverTerm?.key,
      hoveredSchematicTermKey,
      wireStartTerm,
      selectedWireId,
      redProbeKey,
      blackProbeKey,
      guidanceEval.nextWireHint,
      guidanceEval.antiSpoilerLocked,
      guidanceEval.wrongWireIds,
      historyCounts.undoCount,
      historyCounts.redoCount,
    ],
  )

  const handlePopoutAction = useCallback(
    (act: SchematicPopoutAction) => {
      switch (act.type) {
        case 'request_state': {
          const latestSnap = simClientRef.current?.getLatestSnapshot() ?? null
          popoutSyncCtrlRef.current?.pushNow(buildPopoutPayload(latestSnap))
          break
        }
        case 'hover_device':
          setHighlightedComponentId(act.componentId)
          break
        case 'hover_terminal':
          setHoveredSchematicTermKey(act.terminalKey)
          break
        case 'wire_hover':
          viewportRef.current?.setHighlightedWire(act.wireId)
          break
        case 'wire_click':
          void handleWireAction(act.wireId)
          break
        case 'wire_remove':
          void handleRemoveWireById(act.wireId, 'cutter')
          break
        case 'focus_device':
          setHighlightedComponentId(act.componentId)
          viewportRef.current?.focusComponentById?.(act.componentId)
          if (drawerTab === 'fault') setPickedSuspectTargetId(act.componentId)
          break
        case 'toggle_current_flow':
          setShowCurrentFlow((v) => !v)
          break
        case 'undo':
          void handleUndoRedo('undo')
          break
        case 'redo':
          void handleUndoRedo('redo')
          break
        case 'terminal_click': {
          if (isMotorComponentId(act.componentId)) {
            openMotorTerminalBoxAndFocus(act.componentId, true)
          }
          const des =
            activeProject.components.find((c) => c.id === act.componentId)?.designator ??
            act.componentId.toUpperCase()
          void handleTerminalAction(
            act.componentId,
            act.terminalId,
            `${des} · ${act.terminalId}`,
            act.shiftKey,
            true,
          )
          break
        }
      }
    },
    [
      buildPopoutPayload,
      activeProject.components,
      drawerTab,
      isMotorComponentId,
      openMotorTerminalBoxAndFocus,
      handleTerminalAction,
      handleWireAction,
      handleRemoveWireById,
      handleUndoRedo,
    ],
  )

  const popoutHandlersRef = useRef({
    onAction: handlePopoutAction,
  })
  popoutHandlersRef.current = {
    onAction: handlePopoutAction,
  }

  // Register IPC / BroadcastChannel listeners ONCE per WorkbenchShell mount
  useEffect(() => {
    const unsubActions = subscribeSchematicActions((act) => {
      popoutHandlersRef.current.onAction(act)
    })
    const unsubClosed = window.plcDesktop?.schematic?.onClosed(() => {
      setPopoutOpen(false)
      popoutSyncCtrlRef.current?.reset()
    })
    return () => {
      unsubActions()
      unsubClosed?.()
    }
  }, [])

  const handleOpenPopoutSchematic = useCallback(async () => {
    setSchematicOpenedOnce(true)
    popoutSyncCtrlRef.current?.reset()
    if (window.plcDesktop?.schematic) {
      await window.plcDesktop.schematic.openPopout(activeProject.sceneId, theme)
      setPopoutOpen(true)
      window.setTimeout(() => {
        const latestSnap = simClientRef.current?.getLatestSnapshot() ?? null
        popoutSyncCtrlRef.current?.pushNow(buildPopoutPayload(latestSnap))
      }, 250)
      return
    }
    window.open(
      `${window.location.pathname}?view=schematic-popout&scene=${encodeURIComponent(activeProject.sceneId)}`,
      'plc-sim-schematic-popout',
      'width=1024,height=680',
    )
    setPopoutOpen(true)
  }, [activeProject.sceneId, theme, buildPopoutPayload])

  // Persist recent session + per-(course, mode) draft snapshot for Launcher Hall
  useEffect(() => {
    if (activeProject.components.length === 0) return
    if (switchingPlcModeRef.current) return
    const targetWireCount = guidanceEval.powerTotalCount + guidanceEval.controlTotalCount
    const effectiveSavePlcMode: PlcProgramMode | undefined = isAutomationScene
      ? guidanceEval.progressScope === 'commissioning'
        ? 'demo'
        : plcProgramMode
      : undefined
    const effectiveSaveEntryMode: ElectricalEntryMode =
      effectiveSavePlcMode ?? electricalEntryMode
    const timer = window.setTimeout(() => {
      saveRecentSession({
        sceneId: activeProject.sceneId,
        title: activeProject.name,
        wiringMode: activeProject.wiringMode,
        entryMode: effectiveSaveEntryMode,
        ...(effectiveSavePlcMode ? { plcProgramMode: effectiveSavePlcMode } : {}),
        wireCount: activeProject.wires.length,
        ...(targetWireCount > 0 ? { targetWireCount } : {}),
        completedSteps: guidanceEval.completedCount,
        totalSteps: guidanceEval.steps.length,
        updatedAtIso: new Date().toISOString(),
        filePath: activeFilePath,
        projectSnapshot: { ...activeProject, entryMode: effectiveSaveEntryMode },
      })
    }, 350)
    return () => window.clearTimeout(timer)
  }, [
    activeProject,
    activeFilePath,
    electricalEntryMode,
    isAutomationScene,
    plcProgramMode,
    guidanceEval.progressScope,
    guidanceEval.powerTotalCount,
    guidanceEval.controlTotalCount,
    guidanceEval.completedCount,
    guidanceEval.steps.length,
    saveRecentSession,
  ])

  // Switch electrical lab or mode (Principle 2 & 6: preserve student wires across guided<->autonomous; prompt before wiping)
  const executeSwitchElectrical = useCallback(
    async (
      sceneId: string,
      mode: ElectricalEntryMode,
      options?: { readonly preserveWires?: boolean },
    ) => {
      const includeWires = mode === 'demo' || mode === 'troubleshoot'
      const built = buildProjectFromStandardLab(sceneId, {
        includeReferenceWires: includeWires,
        initialBreakerClosed: false,
      })
      const isSameScene = sceneId === activeProject.sceneId && !isAutomationScene
      const client = simClientRef.current

      if (isSameScene && client) {
        const deEnergized = await powerOffAllBreakers()
        if (!deEnergized) {
          notify('仍有断路器处于合闸带电状态，请先断开后再切换模式。', {
            id: 'mode-switch-live-err',
            severity: 'error',
          })
          return
        }
        const preserveExistingWires =
          Boolean(options?.preserveWires) &&
          (mode === 'guided' || mode === 'autonomous') &&
          activeProject.wires.length > 0

        let nextProj: PlcProject
        if (preserveExistingWires) {
          nextProj = {
            ...activeProject,
            entryMode: mode,
          }
        } else {
          const nextDevices = mountedComponentsToDeviceSpecs(built.project.components)
          const syncRes = await client.syncEditableTopology({
            devices: nextDevices,
            wires: built.project.wires,
          })
          if (!syncRes.ok) {
            handleRuleError(syncRes.code, syncRes.message)
            return
          }
          nextProj = {
            ...activeProject,
            entryMode: mode,
            components: built.project.components,
            wires: syncRes.value.wires.map((w) => ({ ...w })),
          }
        }
        const curNonce = useWorkbenchStore.getState().projectSessionNonce
        loadedProjectSignatureRef.current = `${simClientGenRef.current}:${curNonce}:${nextProj.projectId}:${nextProj.sceneId}:${mode}`
        setElectricalEntryMode(mode)
        setActiveTool(mode === 'guided' || mode === 'autonomous' ? 'wire' : 'select')
        updateActiveProject(() => nextProj)
        commitTopologySnapshot(nextProj, mode)
        useSimTelemetryStore.getState().setSceneContext(nextProj.sceneId, mode)
        useSimTelemetryStore.getState().resetVerificationMilestones(nextProj.sceneId)
        setWireStartTerm(null)
        setSelectedWireId(null)
        setWireHintActive(false)
        setMeterMeasuredOnce(false)
        setRepairedOnce(false)
        setTicketSubmittedPassed(false)
        setRedProbeKey(null)
        setBlackProbeKey(null)
        setVoltageProbeKey(null)

        if (mode === 'troubleshoot') {
          const res = await client.injectRandomPracticeFault()
          openDrawerTab('fault')
          if (res) notify(res.hint, { id: 'practice-fault', severity: 'info' })
        } else {
          if (client.getLatestSnapshot()?.audit.canInjectPracticeFault) {
            await client.injectPracticeFaults([])
          }
          notify(
            preserveExistingWires
              ? `已切至 ${formatEntryModeLabel(mode)}（已保留当前 ${nextProj.wires.length} 根导线）`
              : `已切至 ${formatEntryModeLabel(mode)}`,
            {
              id: 'mode-switched',
              severity: 'info',
              duration: 4500,
              action: { label: '撤销', onClick: () => void handleUndoRedo('undo') },
            },
          )
        }
        return
      }

      const nextNonce = useWorkbenchStore.getState().projectSessionNonce + 1
      const nextSig = `${simClientGenRef.current}:${nextNonce}:${built.project.projectId}:${built.project.sceneId}:${mode}`
      loadedProjectSignatureRef.current = nextSig
      loadProject({ ...built.project, entryMode: mode }, null, { entryMode: mode })
      resetTopologyHistory(nextSig, { ...built.project, entryMode: mode }, mode)
      useSimTelemetryStore.getState().reset(built.project.sceneId, mode)
      setWireStartTerm(null)
      setSelectedWireId(null)
      setWireHintActive(false)
      setMeterMeasuredOnce(false)
      setRepairedOnce(false)
      setTicketSubmittedPassed(false)
      setRedProbeKey(null)
      setBlackProbeKey(null)
      setVoltageProbeKey(null)
      if (viewportRef.current?.focusCabinetContent) {
        viewportRef.current.focusCabinetContent()
      } else {
        viewportRef.current?.enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
      }
      setActiveCameraPreset('cabinet')
      await client?.loadCircuit({
        ...built.circuitInit,
        benchSupplyOn: mode === 'demo' || mode === 'troubleshoot',
        constructionMode,
      })
      if (mode === 'troubleshoot') {
        const res = await client?.injectRandomPracticeFault()
        openDrawerTab('fault')
        if (res) notify(res.hint, { id: 'practice-fault', severity: 'info' })
      }
    },
    [
      activeProject,
      isAutomationScene,
      constructionMode,
      powerOffAllBreakers,
      handleRuleError,
      setElectricalEntryMode,
      setActiveTool,
      updateActiveProject,
      commitTopologySnapshot,
      loadProject,
      setSelectedWireId,
      openDrawerTab,
      handleUndoRedo,
    ],
  )

  const requestSwitchElectrical = useCallback(
    (sceneId: string, mode: ElectricalEntryMode) => {
      const isSameScene = sceneId === activeProject.sceneId && !isAutomationScene
      const isLive = mainPowerEnergized
      if (isLive) {
        setPendingAlert({ kind: 'live_mode_switch', sceneId, mode, isSameScene })
        return
      }
      if (!isSameScene && effectiveWires.length > 0) {
        setPendingAlert({
          kind: 'cross_scene_switch',
          sceneId,
          mode,
          wireCount: effectiveWires.length,
        })
        return
      }
      if (
        isSameScene &&
        effectiveWires.length > 0 &&
        (mode === 'guided' || mode === 'autonomous')
      ) {
        // Switching between student wiring modes preserves existing wires immediately
        if (electricalEntryMode === 'guided' || electricalEntryMode === 'autonomous') {
          void executeSwitchElectrical(sceneId, mode, { preserveWires: true })
          return
        }
        // Switching from demo/troubleshoot to guided/autonomous asks whether to keep or clear wires
        setPendingAlert({
          kind: 'same_scene_mode_wires',
          sceneId,
          mode,
          wireCount: effectiveWires.length,
        })
        return
      }
      void executeSwitchElectrical(sceneId, mode)
    },
    [
      activeProject.sceneId,
      isAutomationScene,
      mainPowerEnergized,
      effectiveWires.length,
      electricalEntryMode,
      executeSwitchElectrical,
    ],
  )

  const handleSwitchAutomationScene = useCallback(
    async (sceneId: BenchmarkAutomationSceneId) => {
      // Flush any active in-memory ladder draft into plcPrograms and preserve it across scene switches
      const st = useWorkbenchStore.getState()
      const prevScope = `${st.activeProject.projectId}:${st.projectSessionNonce}`
      const mergedPrev = mergeActiveLadderDraftsIntoProject(st.activeProject, prevScope)
      if (mergedPrev.mergedCount > 0) {
        clearLadderSessionDraftsForScope(prevScope)
      }
      const preservedPlcPrograms = mergedPrev.project.plcPrograms

      const builtBase = buildProjectFromAutomationScene(sceneId)
      const built: PlcProject = preservedPlcPrograms
        ? { ...builtBase, plcPrograms: preservedPlcPrograms }
        : builtBase
      const sceneDef = getBenchmarkSceneDefinition(sceneId)
      const prof = resolveDriverIoProfile(activeProject.driver)
      const nextNonce = st.projectSessionNonce + 1
      const nextSig = `${simClientGenRef.current}:${nextNonce}:${built.projectId}:${built.sceneId}:${electricalEntryMode}`
      loadedProjectSignatureRef.current = nextSig
      setLadderDirty(false)
      loadProject(built, null)
      resetTopologyHistory(nextSig, built)
      useSimTelemetryStore.getState().reset(sceneId)
      openDrawerTab('plc')
      const presetInfo = resolveDefaultPresetForScene(sceneId)
      viewportRef.current?.enterWorkstationFocus(presetInfo.target)
      setActiveCameraPreset(presetInfo.preset)
      await simClientRef.current?.loadAutomationScene({
        sceneId,
        brand: prof.brand,
        targetProfile: prof.targetProfile,
        wiringMode: built.wiringMode,
        ioMappings: built.ioMappings,
        cabinetWires: built.wires,
        cabinetComponents: built.components,
        hmiBindings: buildEffectiveSidecarHmiBindings(
          built.hmiProject,
          sceneDef,
          prof.brand,
          built.plcConfig?.modbusPreset,
          built.plcConfig?.modbusZeroBased ?? true,
        ),
        autoStartBuiltinDemo: false,
        modbusZeroBased: built.plcConfig?.modbusZeroBased ?? true,
      })
      if (sceneId !== 'A-09' && sceneId !== 'A-10') {
        window.setTimeout(() => viewportRef.current?.focusAutomationStage?.(), 180)
      } else {
        window.setTimeout(() => viewportRef.current?.focusCabinetContent?.(), 260)
      }
    },
    [activeProject.driver, electricalEntryMode, loadProject, openDrawerTab, setLadderDirty],
  )

  // PLC & HMI callbacks
  const effectivePlcConfig: PlcConnectionConfig = useMemo(
    () =>
      activeProject.plcConfig ?? {
        host: '127.0.0.1',
        port: 102,
        rack: 0,
        slot: 1,
        siemensCpuModel: 'S7_1200',
        logicalStationNumber: 1,
        plcsimVariant: 'S7_1200_G1_NETTOPLCSIM',
        mcProtocol: 'MC_3E',
        modbusUnitId: 1,
        modbusZeroBased: true,
        modbusPreset: 'STANDARD',
        cycleIntervalMs: 20,
      },
    [activeProject.plcConfig],
  )

  const currentPlcConfigSig = useMemo(
    () =>
      JSON.stringify({
        driver: activeProject.driver,
        host: effectivePlcConfig.host ?? '',
        port: effectivePlcConfig.port ?? null,
        rack: effectivePlcConfig.rack ?? null,
        slot: effectivePlcConfig.slot ?? null,
        siemensCpuModel: effectivePlcConfig.siemensCpuModel ?? null,
        logicalStationNumber: effectivePlcConfig.logicalStationNumber ?? null,
        plcsimVariant: effectivePlcConfig.plcsimVariant ?? null,
        mcProtocol: effectivePlcConfig.mcProtocol ?? null,
        modbusUnitId: effectivePlcConfig.modbusUnitId ?? null,
        modbusZeroBased: effectivePlcConfig.modbusZeroBased ?? true,
        modbusRunCoilAddress: effectivePlcConfig.modbusRunCoilAddress?.trim() ?? '',
        cycleIntervalMs: effectivePlcConfig.cycleIntervalMs ?? 20,
      }),
    [activeProject.driver, effectivePlcConfig],
  )

  const isExternalBridgeActive =
    activeProject.driver !== 'BUILTIN_IEC' &&
    (plcBridgeSummary?.state === 'BridgeReady' || plcBridgeSummary?.state === 'PlcRunSynced')

  const configDirtySinceConnect =
    isExternalBridgeActive &&
    lastConnectedConfigSig !== null &&
    lastConnectedConfigSig !== currentPlcConfigSig

  const isMockLoopbackSession = sidecarLaunchState.status === 'mock_loopback'

  const ioMappingValidationSummary = useMemo(() => {
    if (!isBenchmarkAutomationSceneId(activeProject.sceneId)) {
      return { count: 0, firstIssue: null as string | null }
    }
    const sceneDef = getBenchmarkSceneDefinition(activeProject.sceneId)
    if (!sceneDef || sceneDef.ports.length === 0) {
      return { count: 0, firstIssue: null as string | null }
    }
    const prof = resolveDriverIoProfile(activeProject.driver)
    const modbusZeroBased = effectivePlcConfig.modbusZeroBased ?? true
    const byPort = new Map(activeProject.ioMappings.map((m) => [m.portId, m.plcAddress]))
    let count = 0
    let firstIssue: string | null = null
    for (const port of sceneDef.ports) {
      const raw = byPort.get(port.portId) ?? ''
      const check = validatePlcAddressForPort(prof.brand, port.direction, raw, {
        targetProfile: prof.targetProfile,
        modbusZeroBased,
      })
      if (!check.ok) {
        count += 1
        if (!firstIssue) {
          firstIssue = `${port.label} → "${raw || '空'}"`
        }
      }
    }
    const conflicts = detectIoMappingConflicts(
      sceneDef.ports.map((p) => ({
        portId: p.portId,
        kind: p.direction,
        plcAddress: byPort.get(p.portId) ?? '',
      })),
      prof.brand,
      { targetProfile: prof.targetProfile, modbusZeroBased },
    )
    if (conflicts.length > 0) {
      count += conflicts.length
      if (!firstIssue) {
        firstIssue = `重复地址 ${conflicts[0]!.plcAddress}`
      }
    }
    return { count, firstIssue }
  }, [
    activeProject.sceneId,
    activeProject.driver,
    activeProject.ioMappings,
    effectivePlcConfig.modbusZeroBased,
  ])

  const handleUpdatePlcConfig = useCallback(
    (patch: Partial<PlcConnectionConfig>) => {
      const nextCfg: PlcConnectionConfig = { ...effectivePlcConfig, ...patch }
      updateActiveProject((prev) => ({
        ...prev,
        plcConfig: nextCfg,
        ...(prev.hmiProject &&
        activeProject.driver === 'GENERIC_MODBUS_TCP' &&
        (patch.modbusPreset !== undefined || patch.modbusZeroBased !== undefined)
          ? {
              hmiProject: rebaseHmiProjectForBrand(
                prev.sceneId,
                prev.hmiProject,
                'MODBUS',
                nextCfg.modbusPreset ?? 'STANDARD',
                nextCfg.modbusZeroBased ?? true,
              ),
            }
          : {}),
      }))
      if (
        activeProject.driver === 'GENERIC_MODBUS_TCP' &&
        patch.modbusZeroBased !== undefined
      ) {
        void simClientRef.current?.setAutomationBrandProfile({
          brand: 'MODBUS',
          targetProfile: 'PHYSICAL_PLC',
          regenerateTemplate: false,
          modbusPreset: nextCfg.modbusPreset ?? 'STANDARD',
          modbusZeroBased: nextCfg.modbusZeroBased,
        })
      }
    },
    [activeProject.driver, effectivePlcConfig, updateActiveProject],
  )

  const handleRefreshEnvProbe = useCallback(async () => {
    const probeFn = window.plcDesktop?.sidecar.probeEnv
    if (!probeFn) {
      setEnvProbeState({
        status: 'unavailable',
        unavailableCode: 'desktop_only',
        unavailableMessage: '需在桌面端检测本机端口与驱动状态',
        updatedAtIso: new Date().toISOString(),
      })
      return
    }
    setEnvProbeState((prev) => ({ ...prev, status: 'loading' }))
    try {
      const res = await probeFn('x64')
      if (res.ok && res.report) {
        setEnvProbeState({
          status: 'ready',
          report: res.report,
          updatedAtIso: new Date().toISOString(),
        })
      } else {
        setEnvProbeState({
          status: 'unavailable',
          unavailableCode: res.code,
          unavailableMessage: res.message,
          updatedAtIso: new Date().toISOString(),
        })
      }
    } catch (err) {
      setEnvProbeState({
        status: 'unavailable',
        unavailableCode: 'sidecar_probe_failed',
        unavailableMessage: err instanceof Error ? err.message : String(err),
        updatedAtIso: new Date().toISOString(),
      })
    }
  }, [])

  useEffect(() => {
    if (activeProject.driver !== 'BUILTIN_IEC') {
      void handleRefreshEnvProbe()
    }
  }, [activeProject.driver, handleRefreshEnvProbe])

  const handleSelectDriver = useCallback(
    (driver: PlcDriverKind) => {
      setLastConnectedConfigSig(null)
      const switchedFromBuiltinToExternal =
        activeProject.driver === 'BUILTIN_IEC' && driver !== 'BUILTIN_IEC'
      const switchedSceneId = activeProject.sceneId
      updateActiveProject((prev) => {
        const curCfg = prev.plcConfig ?? effectivePlcConfig
        const curHost = curCfg.host?.trim() ?? ''
        const curPort = curCfg.port
        let nextHost = curCfg.host
        let nextPort = curPort
        const patch: Partial<PlcConnectionConfig> = {}
        if (driver === 'SIEMENS_PLCSIM') {
          if (
            (curCfg.plcsimVariant ?? 'S7_1200_G1_NETTOPLCSIM') === 'S7_1200_G1_NETTOPLCSIM' &&
            (curHost === '' ||
              curHost === '192.168.0.1' ||
              curHost === '192.168.3.39' ||
              curHost === '192.168.1.10')
          ) {
            nextHost = '127.0.0.1'
          }
          if (!curPort || curPort === 5000 || curPort === 502) nextPort = 102
        } else if (driver === 'SIEMENS_S7_TCP') {
          if (
            curHost === '' ||
            curHost === '127.0.0.1' ||
            curHost === '192.168.3.39' ||
            curHost === '192.168.1.10'
          ) {
            nextHost = '192.168.0.1'
          }
          if (!curPort || curPort === 5000 || curPort === 502) nextPort = 102
          if (!curCfg.siemensCpuModel) patch.siemensCpuModel = 'S7_1200'
        } else if (driver === 'MITSUBISHI_MC_TCP') {
          if (
            curHost === '' ||
            curHost === '127.0.0.1' ||
            curHost === '192.168.0.1' ||
            curHost === '192.168.1.10'
          ) {
            nextHost = '192.168.3.39'
          }
          if (!curPort || curPort === 102 || curPort === 502) nextPort = 5000
        } else if (driver === 'GENERIC_MODBUS_TCP') {
          if (
            curHost === '' ||
            curHost === '127.0.0.1' ||
            curHost === '192.168.0.1' ||
            curHost === '192.168.3.39'
          ) {
            nextHost = '192.168.1.10'
          }
          if (!curPort || curPort === 102 || curPort === 5000) nextPort = 502
          if (curCfg.modbusUnitId === undefined) patch.modbusUnitId = 1
          if (curCfg.modbusZeroBased === undefined) patch.modbusZeroBased = true
          if (!curCfg.modbusPreset) patch.modbusPreset = 'STANDARD'
        }
        const cfgChanged =
          nextHost !== curCfg.host || nextPort !== curPort || Object.keys(patch).length > 0
        const nextCfg = cfgChanged ? { ...curCfg, ...patch, host: nextHost, port: nextPort } : curCfg
        const prevProf = resolveDriverIoProfile(prev.driver)
        const nextProf = resolveDriverIoProfile(driver)
        const syncIoMappings =
          nextProf.brand !== prevProf.brand && isBenchmarkAutomationSceneId(prev.sceneId)
            ? (() => {
                const sceneDef = getBenchmarkSceneDefinition(prev.sceneId)
                if (!sceneDef) return undefined
                return generateDefaultIoTemplate(
                  nextProf.brand,
                  nextProf.targetProfile,
                  sceneDef.ports.map((p) => ({
                    portId: p.portId,
                    kind: p.direction,
                    upiChannel: p.upiChannel,
                  })),
                  {
                    modbusPreset:
                      driver === 'GENERIC_MODBUS_TCP'
                        ? (nextCfg.modbusPreset ?? 'STANDARD')
                        : undefined,
                    modbusZeroBased:
                      driver === 'GENERIC_MODBUS_TCP'
                        ? (nextCfg.modbusZeroBased ?? true)
                        : undefined,
                  },
                ).map((t) => ({ portId: t.portId, plcAddress: t.plcAddress }))
              })()
            : undefined
        return {
          ...prev,
          driver,
          plcConfig: cfgChanged ? nextCfg : prev.plcConfig,
          ...(syncIoMappings ? { ioMappings: syncIoMappings } : {}),
          ...(prev.hmiProject
            ? {
                hmiProject: rebaseHmiProjectForBrand(
                  prev.sceneId,
                  prev.hmiProject,
                  nextProf.brand,
                  nextCfg.modbusPreset ?? 'STANDARD',
                  nextCfg.modbusZeroBased ?? true,
                ),
              }
            : {}),
        }
      })
      const prof = resolveDriverIoProfile(driver)
      void simClientRef.current
        ?.setAutomationBrandProfile({
          brand: prof.brand,
          targetProfile: prof.targetProfile,
          modbusPreset:
            driver === 'GENERIC_MODBUS_TCP'
              ? (effectivePlcConfig.modbusPreset ?? 'STANDARD')
              : undefined,
          modbusZeroBased:
            driver === 'GENERIC_MODBUS_TCP'
              ? (effectivePlcConfig.modbusZeroBased ?? true)
              : undefined,
        })
        .then((nextMappings) => {
          if (nextMappings && nextMappings.length > 0) {
            updateActiveProject((prev) => ({ ...prev, ioMappings: nextMappings }), false)
          }
        })
      if (driver === 'BUILTIN_IEC') {
        connectAttemptIdRef.current += 1
        setSidecarLaunchState({ status: 'idle' })
        void simClientRef.current?.disconnectExternalPlc(true)
      } else if (switchedFromBuiltinToExternal && isBenchmarkAutomationSceneId(switchedSceneId)) {
        const sceneDef = getBenchmarkSceneDefinition(switchedSceneId)
        const curCtrls =
          simClientRef.current?.getLatestSnapshot()?.automation?.sceneSnapshot.operatorControls
        for (const ctrl of sceneDef?.operatorControls ?? []) {
          if (
            ctrl.kind === 'toggle' &&
            (ctrl.id === 'btn_start' || ctrl.id === 'btn_auto_start') &&
            Boolean(curCtrls?.[ctrl.id] ?? ctrl.defaultValue)
          ) {
            void simClientRef.current?.setAutomationOperatorControl(ctrl.id, false)
          }
        }
      }
    },
    [activeProject.driver, activeProject.sceneId, effectivePlcConfig, updateActiveProject],
  )

  const handleApplyRecommendedTemplate = useCallback(
    async (
      brand: PlcBrand,
      targetProfile: PlcTargetProfile,
      mitsuArea?: 'M' | 'X_EXT',
      modbusPreset?: ModbusBrandPreset,
    ) => {
      const nextModbusZeroBased =
        brand === 'MODBUS' ? (effectivePlcConfig.modbusZeroBased ?? true) : undefined
      const nextMappings = await simClientRef.current?.setAutomationBrandProfile({
        brand,
        targetProfile,
        regenerateTemplate: true,
        mitsubishiPhysicalInputArea: mitsuArea,
        modbusPreset,
        modbusZeroBased: nextModbusZeroBased,
      })
      if (nextMappings && nextMappings.length > 0) {
        let nextProj: PlcProject | null = null
        updateActiveProject((prev) => {
          const nextCfg =
            brand === 'MODBUS' && modbusPreset
              ? { ...(prev.plcConfig ?? effectivePlcConfig), modbusPreset }
              : prev.plcConfig
          nextProj = {
            ...prev,
            ioMappings: nextMappings,
            ...(nextCfg !== prev.plcConfig ? { plcConfig: nextCfg } : {}),
            ...(prev.hmiProject
              ? {
                  hmiProject: rebaseHmiProjectForBrand(
                    prev.sceneId,
                    prev.hmiProject,
                    brand,
                    modbusPreset ?? nextCfg?.modbusPreset ?? 'STANDARD',
                    nextModbusZeroBased ?? true,
                  ),
                }
              : {}),
          }
          return nextProj
        })
        if (nextProj) commitTopologySnapshot(nextProj)
      }
    },
    [effectivePlcConfig, updateActiveProject, commitTopologySnapshot],
  )

  const handleProbePlcHost = useCallback(async (rawHost: string) => {
    const parsed = parsePlcProbeTarget(rawHost)
    if (!parsed.ok) {
      setAutoProbeState({
        status: 'error',
        errorMessage: parsed.message,
        updatedAtIso: new Date().toISOString(),
      })
      return
    }
    const probePlcFn = window.plcDesktop?.sidecar.probePlc
    if (!probePlcFn) {
      setAutoProbeState({
        status: 'error',
        errorMessage: 'IP 自动识别仅在桌面端真实连接模式下可用（Mock 模式不访问真实局域网 PLC）。',
        updatedAtIso: new Date().toISOString(),
      })
      return
    }
    setAutoProbeState({ status: 'probing', updatedAtIso: new Date().toISOString() })
    try {
      const res = await probePlcFn(parsed.normalized)
      if (res.ok && res.report) {
        setAutoProbeState({
          status: 'ready',
          report: res.report,
          updatedAtIso: new Date().toISOString(),
        })
      } else {
        setAutoProbeState({
          status: 'error',
          errorMessage: res.message ?? '未能完成 PLC 协议自动探测。',
          updatedAtIso: new Date().toISOString(),
        })
      }
    } catch (err) {
      setAutoProbeState({
        status: 'error',
        errorMessage: err instanceof Error ? err.message : String(err),
        updatedAtIso: new Date().toISOString(),
      })
    }
  }, [])

  const handleApplyProbeCandidate = useCallback(
    (candidate: PlcAutoProbeCandidate, host: string) => {
      const parsed = parsePlcProbeTarget(host)
      const trimmedHost =
        (parsed.ok ? parsed.host : host.trim()) || effectivePlcConfig.host || '192.168.1.10'
      const nextModbusPreset = effectivePlcConfig.modbusPreset ?? 'STANDARD'
      setLastConnectedConfigSig(null)
      updateActiveProject((prev) => {
        const curCfg = prev.plcConfig ?? effectivePlcConfig
        return {
          ...prev,
          driver: candidate.driver,
          plcConfig: {
            ...curCfg,
            host: trimmedHost,
            port: candidate.port,
            ...(candidate.siemensCpuModel ? { siemensCpuModel: candidate.siemensCpuModel } : {}),
            ...(candidate.rack !== null && candidate.rack !== undefined
              ? { rack: candidate.rack }
              : {}),
            ...(candidate.slot !== null && candidate.slot !== undefined
              ? { slot: candidate.slot }
              : {}),
            ...(candidate.modbusUnitId !== null && candidate.modbusUnitId !== undefined
              ? { modbusUnitId: candidate.modbusUnitId }
              : {}),
            ...(candidate.driver === 'GENERIC_MODBUS_TCP'
              ? {
                  modbusPreset: nextModbusPreset,
                  modbusZeroBased: curCfg.modbusZeroBased ?? true,
                }
              : {}),
          },
        }
      })
      const prof = resolveDriverIoProfile(candidate.driver)
      void handleApplyRecommendedTemplate(
        prof.brand,
        prof.targetProfile,
        undefined,
        candidate.driver === 'GENERIC_MODBUS_TCP' ? nextModbusPreset : undefined,
      )
      notify(
        `已一键套用「${candidate.label}」连接参数（${trimmedHost}:${candidate.port}），点击「连接」即可联调。`,
        { id: 'plc-probe-apply', severity: 'info' },
      )
    },
    [effectivePlcConfig, handleApplyRecommendedTemplate, updateActiveProject],
  )

  const handleConnectMockExternal = useCallback(
    async (cpuRunning: boolean) => {
      if (ioMappingValidationSummary.count > 0) {
        notify(
          `无法启动联调：I/O 映射表存在 ${ioMappingValidationSummary.count} 项非法或冲突地址（${ioMappingValidationSummary.firstIssue ?? '请核对标红项'}），请先修正。`,
          { id: 'plc-invalid-io-block', severity: 'error' },
        )
        return
      }
      const driver =
        activeProject.driver === 'BUILTIN_IEC' ? 'SIEMENS_PLCSIM' : activeProject.driver
      const mockPreset =
        activeProject.sceneId === 'A-09'
          ? 'vfd_drive'
          : activeProject.sceneId === 'A-10'
            ? 'multi_speed'
            : 'echo'
      const evt = await simClientRef.current?.connectExternalPlcMock({
        driver,
        cpuRunning,
        mockPreset,
      })
      if (evt) {
        setSidecarLaunchState({
          status: 'mock_loopback',
          arch: 'mock',
          timestampIso: new Date().toISOString(),
        })
        setLastConnectedConfigSig(null)
        notify(
          evt.state === 'PlcRunSynced'
            ? '本地环回联调已同步运行（20 ms 周期 · 倍速锁定 1.0x）'
            : '本地环回桥接已就绪，等待模拟 CPU 切至 RUN',
          { id: 'plc-connect', severity: 'info' },
        )
      }
    },
    [activeProject.driver, activeProject.sceneId, ioMappingValidationSummary],
  )

  const handleConnectSidecar = useCallback(async () => {
    if (ioMappingValidationSummary.count > 0) {
      notify(
        `无法连接 PLC：I/O 映射表存在 ${ioMappingValidationSummary.count} 项非法或冲突地址（${ioMappingValidationSummary.firstIssue ?? '请核对标红项'}），已阻止下发以防误写点位。`,
        { id: 'plc-invalid-io-block', severity: 'error' },
      )
      return
    }
    const api = window.plcDesktop?.sidecar
    if (!api) {
      setSidecarLaunchState({
        status: 'failed',
        errorCode: 'desktop_only',
        errorMessage: '本机通讯服务托管需在桌面端运行',
        timestampIso: new Date().toISOString(),
      })
      notify('本机通讯服务托管需在桌面端运行，可使用「本地环回测试」验证双向联调。', {
        id: 'plc-sidecar-desktop-only',
        severity: 'info',
      })
      return
    }
    const attemptId = ++connectAttemptIdRef.current
    const isCancelled = () => attemptId !== connectAttemptIdRef.current
    const driver = activeProject.driver
    const sceneDef = getBenchmarkSceneDefinition(activeProject.sceneId)
    const prof = resolveDriverIoProfile(driver)
    const modbusZeroBased = effectivePlcConfig.modbusZeroBased ?? true
    const preferMx86FastPath =
      driver === 'MITSUBISHI_GX_SIM2' &&
      envProbeState.status === 'ready' &&
      Boolean(envProbeState.report) &&
      !envProbeState.report?.mxComponentV5X64Registered &&
      Boolean(envProbeState.report?.mxComponentV4X86Registered)

    setSidecarLaunchState({
      status: 'starting',
      arch: preferMx86FastPath ? 'mx86' : 'x64',
      timestampIso: new Date().toISOString(),
    })
    void handleRefreshEnvProbe()
    const startRes = await api.start(driver, preferMx86FastPath)
    if (isCancelled()) return
    if (!startRes.ok || !startRes.endpoint) {
      setSidecarLaunchState({
        status: 'failed',
        arch: preferMx86FastPath ? 'mx86' : 'x64',
        errorCode: startRes.code ?? 'sidecar_start_failed',
        errorMessage: startRes.message ?? '无法启动本机通讯服务。',
        timestampIso: new Date().toISOString(),
      })
      setLastConnectedConfigSig(null)
      notify(startRes.message ?? '无法启动本机通讯服务。', {
        id: 'plc-sidecar-err',
        severity: 'error',
      })
      return
    }
    // Keep cancel button active throughout the actual PLC handshake (TCP/S7/MC/Modbus/MX)
    setSidecarLaunchState({
      status: 'handshaking',
      port: startRes.endpoint.port,
      arch: startRes.endpoint.arch,
      timestampIso: new Date().toISOString(),
    })
    const latestSnap = simClientRef.current?.getLatestSnapshot() ?? null
    const rawMappings = latestSnap?.automation?.ioMappings ?? activeProject.ioMappings
    const resolvedDynamic = assignDynamicIoSlots(
      prof.brand,
      rawMappings.map((m) => {
        const port = sceneDef?.ports.find((p) => p.portId === m.portId)
        return {
          portId: m.portId,
          direction: port?.direction ?? 'DI',
          plcAddress: m.plcAddress,
        }
      }),
      { targetProfile: prof.targetProfile, modbusZeroBased },
    )
    const invalidResolved = resolvedDynamic.find((r) => !r.valid)
    if (invalidResolved) {
      setSidecarLaunchState({ status: 'idle' })
      notify(
        `无法连接 PLC：点位 ${invalidResolved.portId} 地址 "${invalidResolved.plcAddress}" 无效（${invalidResolved.errorMessage ?? '请修正'}）。`,
        { id: 'plc-invalid-io-block', severity: 'error' },
      )
      return
    }
    const dynamicSlotByPort = new Map(resolvedDynamic.map((r) => [r.portId, r.slotIndex]))
    const ioMappings = rawMappings.map((m) => {
      const port = sceneDef?.ports.find((p) => p.portId === m.portId)
      const direction = port?.direction ?? 'DI'
      const slot = dynamicSlotByPort.get(m.portId)
      return {
        portId: m.portId,
        kind: direction,
        upiChannel: port?.upiChannel ?? 0,
        plcAddress: m.plcAddress,
        frameSlot: slot !== null && slot !== undefined ? slot : undefined,
      }
    })
    const hmiBindings = buildEffectiveSidecarHmiBindings(
      activeProject.hmiProject,
      sceneDef,
      prof.brand,
      effectivePlcConfig.modbusPreset,
      modbusZeroBased,
    )
    const runCoilTrimmed = effectivePlcConfig.modbusRunCoilAddress?.trim()
    let activeEndpoint = startRes.endpoint
    let evt = await simClientRef.current?.connectExternalPlcSidecar({
      port: startRes.endpoint.port,
      sessionTokenHex: startRes.endpoint.sessionTokenHex,
      config: {
        driver,
        host: effectivePlcConfig.host,
        port: effectivePlcConfig.port,
        rack: effectivePlcConfig.rack,
        slot: effectivePlcConfig.slot,
        siemensCpuModel: effectivePlcConfig.siemensCpuModel,
        logicalStationNumber: effectivePlcConfig.logicalStationNumber,
        plcsimVariant: effectivePlcConfig.plcsimVariant,
        mcProtocol: effectivePlcConfig.mcProtocol,
        modbusUnitId: effectivePlcConfig.modbusUnitId,
        modbusZeroBased,
        modbusRunCoilAddress: runCoilTrimmed || undefined,
        cycleIntervalMs: effectivePlcConfig.cycleIntervalMs ?? 20,
        ioMappings,
        hmiBindings,
      },
    })
    if (isCancelled()) return
    if (evt?.code === 'mx86_sidecar_required' && !preferMx86FastPath) {
      setSidecarLaunchState({ status: 'starting', arch: 'mx86', timestampIso: new Date().toISOString() })
      const mxRes = await api.start(driver, true)
      if (isCancelled()) return
      if (!mxRes.ok || !mxRes.endpoint) {
        setSidecarLaunchState({
          status: 'failed',
          arch: 'mx86',
          errorCode: mxRes.code ?? 'sidecar_start_failed',
          errorMessage: mxRes.message ?? '无法启动 32 位 MX Component 桥接服务。',
          timestampIso: new Date().toISOString(),
        })
        setLastConnectedConfigSig(null)
        notify(mxRes.message ?? '无法启动 32 位 MX Component 桥接服务。', {
          id: 'plc-sidecar-err',
          severity: 'error',
        })
        return
      }
      activeEndpoint = mxRes.endpoint
      setSidecarLaunchState({
        status: 'handshaking',
        port: mxRes.endpoint.port,
        arch: mxRes.endpoint.arch,
        timestampIso: new Date().toISOString(),
      })
      evt = await simClientRef.current?.connectExternalPlcSidecar({
        port: mxRes.endpoint.port,
        sessionTokenHex: mxRes.endpoint.sessionTokenHex,
        config: {
          driver,
          logicalStationNumber: effectivePlcConfig.logicalStationNumber,
          cycleIntervalMs: effectivePlcConfig.cycleIntervalMs ?? 20,
          ioMappings,
          hmiBindings,
        },
      })
      if (isCancelled()) return
    }
    setSidecarLaunchState({
      status: 'ready',
      port: activeEndpoint.port,
      arch: activeEndpoint.arch,
      timestampIso: new Date().toISOString(),
    })
    if (evt) {
      if (evt.state === 'PlcRunSynced' || evt.state === 'BridgeReady') {
        setLastConnectedConfigSig(currentPlcConfigSig)
      } else {
        setLastConnectedConfigSig(null)
      }
      const postSnap = simClientRef.current?.getLatestSnapshot() ?? null
      const severity =
        evt.state === 'PlcRunSynced'
          ? 'info'
          : evt.state === 'BridgeReady'
            ? 'warning'
            : 'error'
      notify(postSnap?.plcBridge.diagnosticMessage ?? '已向本机 PLC 通讯服务发起连接。', {
        id: 'plc-sidecar-conn',
        severity,
      })
    }
  }, [
    activeProject,
    currentPlcConfigSig,
    effectivePlcConfig,
    envProbeState,
    handleRefreshEnvProbe,
    ioMappingValidationSummary,
  ])

  const handleCancelConnectSidecar = useCallback(async () => {
    connectAttemptIdRef.current += 1
    await window.plcDesktop?.sidecar.stop().catch(() => {})
    await simClientRef.current?.disconnectExternalPlcKeepConfig('connection_cancelled').catch(() => {})
    setSidecarLaunchState({ status: 'idle' })
    setLastConnectedConfigSig(null)
    notify('已取消本次外部 PLC 连接请求', { id: 'plc-connect-cancel', severity: 'info' })
  }, [])

  const handleDisconnectKeepConfig = useCallback(async () => {
    connectAttemptIdRef.current += 1
    const prevCtrls =
      simClientRef.current?.getLatestSnapshot()?.automation?.sceneSnapshot.operatorControls
    const hadLatchedStart = Boolean(prevCtrls?.btn_start || prevCtrls?.btn_auto_start)
    await window.plcDesktop?.sidecar.stop().catch(() => {})
    await simClientRef.current?.disconnectExternalPlcKeepConfig('ok').catch(() => {})
    setSidecarLaunchState({ status: 'idle' })
    setLastConnectedConfigSig(null)
    notify(
      hadLatchedStart
        ? '已断开外部 PLC 连接并复位启动开关（已保留驱动参数与 I/O 映射，可随时重新连接）'
        : '已断开外部 PLC 连接（已保留驱动参数与 I/O 映射，可随时重新连接）',
      {
        id: 'plc-disconnect-keep',
        severity: 'info',
      },
    )
  }, [])

  const handleDisconnectToBuiltin = useCallback(async () => {
    connectAttemptIdRef.current += 1
    await window.plcDesktop?.sidecar.stop().catch(() => {})
    await simClientRef.current?.disconnectExternalPlc(true)
    setSidecarLaunchState({ status: 'idle' })
    setLastConnectedConfigSig(null)
    const builtinProf = resolveDriverIoProfile('BUILTIN_IEC')
    const nextMappings = await simClientRef.current
      ?.setAutomationBrandProfile({
        brand: builtinProf.brand,
        targetProfile: builtinProf.targetProfile,
      })
      .catch(() => undefined)
    updateActiveProject((prev) => ({
      ...prev,
      driver: 'BUILTIN_IEC',
      ...(nextMappings && nextMappings.length > 0 ? { ioMappings: nextMappings } : {}),
    }))
    notify('已断开外部 PLC 并切回内置教学软 PLC', { id: 'plc-disconnect', severity: 'info' })
  }, [updateActiveProject])

  const handleUpdateIoMappings = useCallback(
    async (entries: readonly IoMappingEntry[]) => {
      const res = await simClientRef.current?.setAutomationIoMappings(entries)
      if (res && !res.ok) {
        notify(res.error ?? '当前模式禁止编辑 I/O 表。', {
          id: 'io-edit-err',
          severity: 'error',
        })
        return
      }
      let nextProj: PlcProject | null = null
      const changedPortIds: string[] = []
      updateActiveProject((prev) => {
        const oldByPort = new Map(prev.ioMappings.map((m) => [m.portId, m.plcAddress.trim()]))
        for (const e of entries) {
          if (oldByPort.get(e.portId) !== e.plcAddress.trim()) {
            changedPortIds.push(e.portId)
          }
        }
        nextProj = { ...prev, ioMappings: [...entries] }
        return nextProj
      })
      if (changedPortIds.length > 0) {
        setVerifiedForcedPortIds((prev) => {
          let mutated = false
          const next = new Set(prev)
          for (const pid of changedPortIds) {
            if (next.delete(pid)) mutated = true
          }
          return mutated ? next : prev
        })
      }
      if (nextProj) commitTopologySnapshot(nextProj)
    },
    [updateActiveProject, commitTopologySnapshot],
  )

  const handleChangeWiringMode = useCallback(
    async (mode: WiringMode) => {
      await simClientRef.current?.syncCabinetWiringTopology(
        activeProject.wires,
        activeProject.components,
      )
      await simClientRef.current?.setAutomationWiringMode(mode)
      updateActiveProject((prev) => ({ ...prev, wiringMode: mode }))
    },
    [activeProject.wires, activeProject.components, updateActiveProject],
  )

  const handleChangeHmiProject = useCallback(
    (next: HmiProjectData) => {
      let nextProj: PlcProject | null = null
      updateActiveProject((prev) => {
        nextProj = { ...prev, hmiProject: next }
        return nextProj
      })
      if (nextProj) commitTopologySnapshot(nextProj)
      if (activeProject.driver !== 'BUILTIN_IEC') {
        const sceneDef = getBenchmarkSceneDefinition(activeProject.sceneId)
        const prof = resolveDriverIoProfile(activeProject.driver)
        const hmiBindings = buildEffectiveSidecarHmiBindings(
          next,
          sceneDef,
          prof.brand,
          activeProject.plcConfig?.modbusPreset,
        )
        void simClientRef.current?.reconfigureExternalPlcSession(hmiBindings)
      }
    },
    [activeProject.driver, activeProject.sceneId, updateActiveProject, commitTopologySnapshot],
  )

  const handleSetTimerConfig = useCallback(
    (id: string, patch: Partial<{ mode: 'ON_DELAY' | 'OFF_DELAY'; delaySeconds: number }>) => {
      void simClientRef.current?.setTimerConfig(id, patch)
      let nextProj: PlcProject | null = null
      updateActiveProject((prev) => {
        const updated: PlcProject = {
          ...prev,
          components: syncComponentBridgeAndParams(prev.components, id, {
            paramsPatch: {
              ...(patch.mode ? { timerMode: patch.mode } : {}),
              ...(patch.delaySeconds !== undefined
                ? { timerDelaySeconds: patch.delaySeconds }
                : {}),
            },
          }),
        }
        nextProj = updated
        return updated
      })
      if (nextProj) commitTopologySnapshot(nextProj)
    },
    [updateActiveProject, commitTopologySnapshot],
  )

  const handleSetThermalConfig = useCallback(
    (id: string, patch: Partial<{ ratedCurrentAmps: number; resetMode: 'H' | 'A' }>) => {
      void simClientRef.current?.setThermalRelayConfig(id, patch)
      let nextProj: PlcProject | null = null
      updateActiveProject((prev) => {
        const updated: PlcProject = {
          ...prev,
          components: syncComponentBridgeAndParams(prev.components, id, {
            paramsPatch: {
              ...(patch.ratedCurrentAmps !== undefined
                ? { ratedCurrentAmps: patch.ratedCurrentAmps }
                : {}),
              ...(patch.resetMode ? { thermalResetMode: patch.resetMode } : {}),
            },
          }),
        }
        nextProj = updated
        return updated
      })
      if (nextProj) commitTopologySnapshot(nextProj)
    },
    [updateActiveProject, commitTopologySnapshot],
  )

  const handleSetMotorBridge = useCallback(
    async (motorId: string, bridge: MotorBridgeMode) => {
      const res = await simClientRef.current?.setMotorBridge(motorId, bridge)
      if (!res) return
      if (!res.ok) {
        handleRuleError(res.code, res.message)
        return
      }
      benchAudio.playScrewTighten()
      let nextProj: PlcProject | null = null
      updateActiveProject((prev) => {
        nextProj = {
          ...prev,
          components: syncComponentBridgeAndParams(prev.components, motorId, {
            motorBridge: bridge,
          }),
        }
        return nextProj
      })
      if (nextProj) commitTopologySnapshot(nextProj)
      useSimTelemetryStore.getState().resetVerificationMilestones(activeProject.sceneId)
    },
    [activeProject.sceneId, updateActiveProject, commitTopologySnapshot, handleRuleError],
  )

  const handleExportEncryptedExam = useCallback(async (examProject: PlcProject) => {
    const api = window.plcDesktop?.project
    if (api) {
      const res = await api.save(examProject)
      if (res.saved) {
        notify(`加密考核工程已导出至 ${res.filePath}`, { id: 'exam-export', severity: 'info' })
      } else if (res.error) {
        notify(res.error, { id: 'exam-export-err', severity: 'error' })
      }
      return
    }
    const blob = new Blob([JSON.stringify(examProject, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${examProject.sceneId.toLowerCase()}-exam.plcproj`
    a.click()
    URL.revokeObjectURL(url)
    notify('已导出加密考核工程文件', { id: 'exam-export', severity: 'info' })
  }, [])

  // Hero Guide primary CTA router
  const handleHeroActionClick = useCallback(() => {
    const hero = guidanceEval.heroAction
    switch (hero.kind) {
      case 'power_off':
        void powerOffAllBreakers()
        return
      case 'bench_power_off':
        void simClientRef.current?.setBenchSupplyOn(false)
        return
      case 'motor_bridge':
        openMotorTerminalBoxAndFocus('m1', true)
        void handleSetMotorBridge('m1', 'NONE')
        return
      case 'wire': {
        const hint = hero.wireHint ?? guidanceEval.nextWireHint
        if (!hint) return
        setActiveTool('wire')
        setWirePhase(hint.phaseCode)
        setWireCrossSectionMm2(hint.crossSectionMm2)
        setWireAutoSpecLocked(false)
        setWireHintActive(true)
        const fromCompId = hint.fromKey.split(':')[0] ?? ''
        const toCompId = hint.toKey.split(':')[0] ?? ''
        const motorTargetId = isMotorComponentId(fromCompId)
          ? fromCompId
          : isMotorComponentId(toCompId)
            ? toCompId
            : null
        if (motorTargetId) {
          openMotorTerminalBoxAndFocus(motorTargetId, false)
          focusGuidedEndpoint(hint.fromKey, hint.toKey)
        } else if (viewportRef.current?.focusTerminalPair) {
          viewportRef.current.focusTerminalPair(hint.fromKey, hint.toKey)
        } else if (fromCompId) {
          viewportRef.current?.focusComponentById?.(fromCompId)
        }
        return
      }
      case 'wire_remove':
        if (hero.wrongWireId) {
          setSelectedWireId(hero.wrongWireId)
          setActiveTool('cutter')
          void handleRemoveWireById(hero.wrongWireId, 'cutter')
        }
        return
      case 'unfastened':
        setActiveTool('screwdriver')
        return
      case 'power_on':
        if (hero.ctaLabel === '提交工单') {
          openDrawerTab('fault')
        } else if (hero.ctaLabel === '打开万用表复测') {
          handleActivateBenchDmm()
        } else if (mainPowerEnergized) {
          openDrawerTab('control')
        } else {
          void (async () => {
            await simClientRef.current?.setBenchSupplyOn(true)
            await simClientRef.current?.setBreakerClosed(qf1Id, true)
          })()
        }
        return
      case 'measure':
        if (guidanceEval.mode === 'troubleshooting_exam') {
          if (hero.ctaLabel === '前往排故面板') {
            openDrawerTab('fault')
          } else if (hero.ctaLabel === '查看原理图') {
            openBottomDockTab('schematic')
            setSchematicOpenedOnce(true)
          } else {
            handleActivateBenchDmm()
          }
        } else {
          openBottomDockTab('schematic')
          setSchematicOpenedOnce(true)
        }
        return
      case 'plc_action':
        if (hero.ctaLabel === '打开梯形图编辑器') openBottomDockTab('ladder')
        else if (hero.tone === 'err') openDrawerTab('monitor')
        else setIoModalOpen(true)
        return
      case 'complete':
        if (!isAutomationScene) openDrawerTab('fault')
        return
    }
  }, [
    guidanceEval,
    qf1Id,
    mainPowerEnergized,
    isAutomationScene,
    powerOffAllBreakers,
    handleSetMotorBridge,
    handleRemoveWireById,
    setActiveTool,
    setWirePhase,
    setWireCrossSectionMm2,
    setWireAutoSpecLocked,
    setSelectedWireId,
    openDrawerTab,
    openBottomDockTab,
    handleActivateBenchDmm,
    focusGuidedEndpoint,
    isMotorComponentId,
    openMotorTerminalBoxAndFocus,
  ])

  const markPortForceVerified = useCallback((portId: string) => {
    setVerifiedForcedPortIds((prev) => {
      if (prev.has(portId)) return prev
      const next = new Set(prev)
      next.add(portId)
      return next
    })
  }, [])

  const handleToggle3dIoTagForce = useCallback(
    (
      portId: string,
      _label: string,
      _address: string,
      _dir: 'DI' | 'DO',
      forced: boolean,
      currentVal: boolean,
    ) => {
      if (!forced) {
        void simClientRef.current?.setPortForceDigital(portId, true, !currentVal).then((ok) => {
          if (ok) markPortForceVerified(portId)
        })
      } else {
        void simClientRef.current?.setPortForceDigital(portId, false, false)
      }
    },
    [markPortForceVerified],
  )

  const handleToggle3dIoAnalogForce = useCallback(
    (
      portId: string,
      _label: string,
      _address: string,
      _dir: 'AI' | 'AO',
      forced: boolean,
    ) => {
      if (!forced) {
        const snap = simClientRef.current?.getLatestSnapshot()
        const raw =
          snap?.automation?.brand === 'MITSUBISHI'
            ? 2000
            : snap?.automation?.brand === 'MODBUS'
              ? 5000
              : 13824
        void simClientRef.current?.setPortForceAnalog(portId, true, raw).then((ok) => {
          if (ok) markPortForceVerified(portId)
        })
      } else {
        void simClientRef.current?.setPortForceAnalog(portId, false, 0)
      }
    },
    [markPortForceVerified],
  )

  const activeAutomationDef = useMemo(
    () =>
      isBenchmarkAutomationSceneId(activeProject.sceneId)
        ? getBenchmarkSceneDefinition(activeProject.sceneId)
        : null,
    [activeProject.sceneId],
  )

  const handleStartRecording = async (): Promise<void> => {
    try {
      await recorderRef.current?.start({
        projectName: activeProject.name,
        preset: recordingPreset,
        micEnabled,
      })
    } catch (err) {
      notify(`无法启动录屏：${err instanceof Error ? err.message : String(err)}`, {
        id: 'rec-start-err',
        severity: 'error',
      })
      setRecordingStatus('idle')
    }
  }

  const handleRequestReturnToLauncher = useCallback(() => {
    if (isRecordingActive || isFinalizing) {
      setPendingAlert({ kind: 'recording_leave', destination: 'launcher' })
      return
    }
    if (isAutomationScene && ladderDirty) {
      setPendingAlert({ kind: 'ladder_leave', destination: 'launcher' })
      return
    }
    const latestProj = useWorkbenchStore.getState().activeProject
    const targetWireCount = guidanceEval.powerTotalCount + guidanceEval.controlTotalCount
    const effectiveSavePlcMode: PlcProgramMode | undefined = isAutomationScene
      ? guidanceEval.progressScope === 'commissioning'
        ? 'demo'
        : plcProgramMode
      : undefined
    const effectiveSaveEntryMode: ElectricalEntryMode =
      effectiveSavePlcMode ?? electricalEntryMode
    const flush =
      latestProj.components.length > 0
        ? saveRecentSession({
            sceneId: latestProj.sceneId,
            title: latestProj.name,
            wiringMode: latestProj.wiringMode,
            entryMode: effectiveSaveEntryMode,
            ...(effectiveSavePlcMode ? { plcProgramMode: effectiveSavePlcMode } : {}),
            wireCount: latestProj.wires.length,
            ...(targetWireCount > 0 ? { targetWireCount } : {}),
            completedSteps: guidanceEval.completedCount,
            totalSteps: guidanceEval.steps.length,
            updatedAtIso: new Date().toISOString(),
            filePath: activeFilePath,
            projectSnapshot: { ...latestProj, entryMode: effectiveSaveEntryMode },
          })
        : Promise.resolve(true)
    void flush.finally(() => {
      returnToLauncher()
    })
  }, [
    isRecordingActive,
    isFinalizing,
    isAutomationScene,
    ladderDirty,
    saveRecentSession,
    electricalEntryMode,
    plcProgramMode,
    guidanceEval.progressScope,
    guidanceEval.powerTotalCount,
    guidanceEval.controlTotalCount,
    guidanceEval.completedCount,
    guidanceEval.steps.length,
    activeFilePath,
    returnToLauncher,
  ])

  const handleSafeOpenPedia = useCallback(
    (deviceId?: string) => {
      if (isRecordingActive || isFinalizing) {
        setPendingAlert({ kind: 'recording_leave', destination: 'pedia', pediaDeviceId: deviceId })
        return
      }
      if (isAutomationScene && ladderDirty) {
        setPendingAlert({ kind: 'ladder_leave', destination: 'pedia', pediaDeviceId: deviceId })
        return
      }
      openPedia(deviceId)
    },
    [isRecordingActive, isFinalizing, isAutomationScene, ladderDirty, openPedia],
  )

  const ladderDraftScopeKey = `${activeProject.projectId}:${projectSessionNonce}`

  const handleRecordLadderProgress = useCallback(
    (
      mode: PlcProgramMode,
      patch: { readonly downloadedSource?: string; readonly selfCheckPassedSource?: string },
    ) => {
      if (mode === 'demo') return
      const sceneId = activeProject.sceneId
      const nowIso = new Date().toISOString()
      if (patch.selfCheckPassedSource !== undefined) {
        setLadderSelfCheckPassedSource(
          `${ladderDraftScopeKey}::${sceneId}:${mode}`,
          patch.selfCheckPassedSource || null,
        )
      }
      updateActiveProject((prev) => ({
        ...prev,
        plcPrograms: upsertScenePlcProgramProgress(prev.plcPrograms, sceneId, mode, patch, nowIso),
      }))
    },
    [activeProject.sceneId, ladderDraftScopeKey, updateActiveProject],
  )

  const handleChangePlcProgramMode = useCallback(
    async (nextMode: PlcProgramMode) => {
      const currentMode = useWorkbenchStore.getState().plcProgramMode
      const currentProject = useWorkbenchStore.getState().activeProject
      const sceneId = currentProject.sceneId
      if (nextMode === currentMode) return

      switchingPlcModeRef.current = true
      try {
        // Hydrate any saved scoped draft for `(sceneId, nextMode)` BEFORE switching mode so
        // switching from Standard Demo -> Autonomous in the editor never overwrites disk drafts.
        if (nextMode === 'guided' || nextMode === 'autonomous') {
          const existingInProject = resolveSavedLadderSourceForMode(
            currentProject.plcPrograms?.[sceneId],
            nextMode,
          )
          const savedDraft = await loadScopedDraftSnapshot(sceneId, nextMode)
          const diskProgram = savedDraft ? migrateGuidedPrograms(savedDraft).plcPrograms?.[sceneId] : undefined
          const diskSource = resolveSavedLadderSourceForMode(diskProgram, nextMode)
          const diskProgress = resolveLadderProgressForMode(diskProgram, nextMode)
          if (diskSource && diskSource !== existingInProject) {
            if (diskProgram?.guidedBackup && nextMode === 'guided') {
              useWorkbenchStore.getState().setNotice({ severity: 'partial', code: 'guided_backup', message: '旧引导草稿无法自动迁移，已在工程中保留原文并打开新模板。' })
            }
            const nowIso = diskProgram?.updatedAtIso ?? new Date().toISOString()
            updateActiveProject((prev) => {
              let nextPrograms = upsertScenePlcProgram(
                prev.plcPrograms,
                sceneId,
                nextMode,
                diskSource,
                nowIso,
              )
              if (diskProgress.downloadedSource || diskProgress.selfCheckPassedSource) {
                nextPrograms = upsertScenePlcProgramProgress(
                  nextPrograms,
                  sceneId,
                  nextMode,
                  diskProgress,
                  nowIso,
                )
              }
              if (diskProgram?.guidedBackup) nextPrograms[sceneId] = { ...nextPrograms[sceneId]!, guidedBackup: diskProgram.guidedBackup }
              return { ...prev, plcPrograms: nextPrograms }
            }, false)
            clearLadderSessionDraft(`${ladderDraftScopeKey}::${sceneId}:${nextMode}`)
            if (diskProgress.selfCheckPassedSource) {
              setLadderSelfCheckPassedSource(
                `${ladderDraftScopeKey}::${sceneId}:${nextMode}`,
                diskProgress.selfCheckPassedSource,
              )
            }
            if (
              diskProgress.downloadedSource &&
              diskProgress.downloadedSource === normalizeLadderSourceForCompare(diskSource)
            ) {
              void simClientRef.current?.downloadLadderProgram(diskSource, false)
            }
          } else if (diskProgress.downloadedSource || diskProgress.selfCheckPassedSource) {
            const nowIso = diskProgram?.updatedAtIso ?? new Date().toISOString()
            updateActiveProject(
              (prev) => ({
                ...prev,
                plcPrograms: upsertScenePlcProgramProgress(
                  prev.plcPrograms,
                  sceneId,
                  nextMode,
                  diskProgress,
                  nowIso,
                ),
              }),
              false,
            )
            if (diskProgress.selfCheckPassedSource) {
              setLadderSelfCheckPassedSource(
                `${ladderDraftScopeKey}::${sceneId}:${nextMode}`,
                diskProgress.selfCheckPassedSource,
              )
            }
          }
        }
        setPlcProgramMode(nextMode)
      } finally {
        window.setTimeout(() => {
          switchingPlcModeRef.current = false
        }, 120)
      }
    },
    [ladderDraftScopeKey, loadScopedDraftSnapshot, setPlcProgramMode, updateActiveProject],
  )

  const handleSaveLadderProgram = useCallback(
    (mode: PlcProgramMode, source: string): PlcProject => {
      const sceneId = activeProject.sceneId
      const nowIso = new Date().toISOString()
      latestLadderDraftRef.current = { sceneId, mode, source }
      clearLadderSessionDraft(`${ladderDraftScopeKey}::${sceneId}:${mode}`)
      let savedSnapshot: PlcProject | null = null
      updateActiveProject((prev) => {
        savedSnapshot = {
          ...prev,
          plcPrograms: upsertScenePlcProgram(prev.plcPrograms, sceneId, mode, source, nowIso),
        }
        return savedSnapshot
      })
      setLadderDirty(false)
      return (
        savedSnapshot ?? {
          ...useWorkbenchStore.getState().activeProject,
          plcPrograms: upsertScenePlcProgram(
            useWorkbenchStore.getState().activeProject.plcPrograms,
            sceneId,
            mode,
            source,
            nowIso,
          ),
        }
      )
    },
    [activeProject.sceneId, ladderDraftScopeKey, updateActiveProject, setLadderDirty],
  )

  const handleSaveLadderAndLeave = useCallback(
    (destination: 'launcher' | 'pedia', pediaDeviceId?: string) => {
      const sceneId = activeProject.sceneId
      const cached =
        plcProgramMode !== 'demo'
          ? getLadderSessionDraft(`${ladderDraftScopeKey}::${sceneId}:${plcProgramMode}`)
          : undefined
      const draft =
        cached
          ? { sceneId, mode: plcProgramMode, source: cached.source }
          : latestLadderDraftRef.current
      let nextProject = useWorkbenchStore.getState().activeProject
      if (draft && draft.sceneId === sceneId && draft.mode !== 'demo') {
        nextProject = handleSaveLadderProgram(draft.mode, draft.source)
      }
      setLadderDirty(false)

      // Flush recentSession immediately BEFORE unmounting WorkbenchShell so the 350ms debounced
      // autosave effect cleanup cannot cancel writing the freshly saved ladder program.
      // Always evaluate coding-specific progress (never external commissioning 4/4) for coding drafts!
      const codingOnlyEval =
        plcProgramMode !== 'demo'
          ? evaluateWorkbenchGuidance({
              project: nextProject,
              simSnap: null,
              discreteState: {
                wires: nextProject.wires,
                plcBridgeState: 'Configured',
                automationSummary: automationGuidance,
                builtinPlcProgramSource,
              },
              constructionMode,
              electricalEntryMode,
              plcCodingStatus: effectivePlcCodingStatus,
            })
          : guidanceEval
      const flushPromise = saveRecentSession({
        sceneId: nextProject.sceneId,
        title: nextProject.name,
        wiringMode: nextProject.wiringMode,
        entryMode: plcProgramMode,
        plcProgramMode,
        wireCount: nextProject.wires.length,
        completedSteps: codingOnlyEval.completedCount,
        totalSteps: codingOnlyEval.steps.length,
        updatedAtIso: new Date().toISOString(),
        filePath: activeFilePath,
        projectSnapshot: { ...nextProject, entryMode: plcProgramMode },
      })

      void flushPromise.finally(() => {
        if (destination === 'pedia') {
          openPedia(pediaDeviceId)
        } else {
          returnToLauncher()
        }
      })
    },
    [
      activeProject.sceneId,
      plcProgramMode,
      ladderDraftScopeKey,
      handleSaveLadderProgram,
      setLadderDirty,
      saveRecentSession,
      electricalEntryMode,
      automationGuidance,
      builtinPlcProgramSource,
      constructionMode,
      effectivePlcCodingStatus,
      guidanceEval,
      activeFilePath,
      openPedia,
      returnToLauncher,
    ],
  )

  const handleDiscardLadderAndLeave = useCallback(
    (destination: 'launcher' | 'pedia', pediaDeviceId?: string) => {
      clearLadderSessionDraft(
        `${ladderDraftScopeKey}::${activeProject.sceneId}:${plcProgramMode}`,
      )
      setLadderDirty(false)
      if (destination === 'pedia') {
        openPedia(pediaDeviceId)
      } else {
        returnToLauncher()
      }
    },
    [ladderDraftScopeKey, activeProject.sceneId, plcProgramMode, setLadderDirty, openPedia, returnToLauncher],
  )

  const buildLadderPopoutPayload = useCallback((): LadderPopoutSyncState | null => {
    if (!isBenchmarkAutomationSceneId(activeProject.sceneId)) return null
    const snap = simClientRef.current?.getLatestSnapshot() ?? null
    const auto = snap?.automation
    if (!auto) return null
    const draft = latestLadderDraftRef.current
    const savedForMode = resolveSavedLadderSourceForMode(
      activeProject.plcPrograms?.[activeProject.sceneId],
      plcProgramMode,
    )
    const progressForMode = resolveLadderProgressForMode(
      activeProject.plcPrograms?.[activeProject.sceneId],
      plcProgramMode,
    )
    const src =
      draft && draft.sceneId === activeProject.sceneId && draft.mode === plcProgramMode
        ? draft.source
        : (savedForMode ?? auto.builtinPlcSource)
    return {
      sceneId: activeProject.sceneId,
      theme,
      mode: plcProgramMode,
      brand: auto.brand,
      targetProfile: auto.targetProfile,
      wiringMode: activeProject.wiringMode,
      ports: auto.ports,
      ioMappings: auto.ioMappings,
      cabinetWires: activeProject.wires,
      cabinetComponents: activeProject.components,
      source: src,
      runningSource: auto.builtinPlcSource,
      savedDownloadedSource: progressForMode.downloadedSource ?? null,
      savedSelfCheckPassedSource: progressForMode.selfCheckPassedSource ?? null,
      externalPlcActive: (plcBridgeSummary?.driver ?? activeProject.driver) !== 'BUILTIN_IEC',
      builtinPlcRunning: auto.builtinPlcRunning,
      watch: auto.builtinWatch,
    }
  }, [activeProject, theme, plcProgramMode, plcBridgeSummary?.driver])

  const handleOpenPopoutLadder = useCallback(async () => {
    if (window.plcDesktop?.ladder) {
      await window.plcDesktop.ladder.openPopout(activeProject.sceneId, theme)
      setLadderPopoutOpen(true)
      window.setTimeout(() => {
        const payload = buildLadderPopoutPayload()
        if (payload) publishLadderState(payload)
      }, 250)
      return
    }
    window.open(
      `${window.location.pathname}?view=ladder-popout&scene=${encodeURIComponent(activeProject.sceneId)}`,
      'plc-sim-ladder-popout',
      'width=1080,height=700',
    )
    setLadderPopoutOpen(true)
  }, [activeProject.sceneId, theme, buildLadderPopoutPayload])

  const handleRunOrResumeStandardDemo = useCallback(() => {
    const client = simClientRef.current
    if (!client) return
    const snap = client.getLatestSnapshot()
    if (isBenchmarkAutomationSceneId(activeProject.sceneId)) {
      const sceneDef = getBenchmarkSceneDefinition(activeProject.sceneId)
      const curCtrls = snap?.automation?.sceneSnapshot.operatorControls
      for (const ctrl of sceneDef?.operatorControls ?? []) {
        if (
          ctrl.kind === 'toggle' &&
          (ctrl.id === 'btn_start' || ctrl.id === 'btn_auto_start') &&
          ctrl.defaultValue === true &&
          curCtrls?.[ctrl.id] === false
        ) {
          void client.setAutomationOperatorControl(ctrl.id, true)
        }
      }
    }
    const loadedSource = snap?.automation?.builtinPlcProgramSource ?? builtinPlcProgramSource
    if (loadedSource === 'demo') {
      void client.setBuiltinPlcRunning(true)
      return
    }
    void client.restoreAutomationDemoProgram(true)
  }, [activeProject.sceneId, builtinPlcProgramSource])

  // Bidirectional sync for independent Ladder Pop-out Window (`feature-plc-editor.md` §5)
  useEffect(() => {
    if (!ladderPopoutOpen) return
    const unsubActions = subscribeLadderActions((action: LadderPopoutAction) => {
      switch (action.type) {
        case 'request_state': {
          const payload = buildLadderPopoutPayload()
          if (payload) publishLadderState(payload)
          break
        }
        case 'change_mode':
          void handleChangePlcProgramMode(action.mode)
          break
        case 'save_program':
          handleSaveLadderProgram(action.mode, action.source)
          break
        case 'report_self_check_result': {
          if (action.mode !== 'demo') {
            if (action.passed) {
              handleSaveLadderProgram(action.mode, action.source)
            }
            handleRecordLadderProgress(action.mode, {
              selfCheckPassedSource: action.passed
                ? normalizeLadderSourceForCompare(action.source)
                : '',
            })
            if (action.passed) {
              setLadderCodingStatus((prev) =>
                prev && prev.mode === action.mode
                  ? { ...prev, selfCheckPassed: true }
                  : prev,
              )
            }
          }
          break
        }
        case 'download_and_run': {
          const client = simClientRef.current
          const reqId = action.requestId
          if (!client) {
            if (reqId) {
              publishLadderDownloadAck(reqId, { ok: false, error: '主窗口仿真引擎未就绪' })
            }
            break
          }
          const activeModeNow = useWorkbenchStore.getState().plcProgramMode
          void client
            .downloadLadderProgram(action.source, true)
            .then((res) => {
              if (res.ok && activeModeNow !== 'demo') {
                handleRecordLadderProgress(activeModeNow, {
                  downloadedSource: normalizeLadderSourceForCompare(action.source),
                })
              }
              if (reqId) {
                publishLadderDownloadAck(reqId, res)
              }
            })
            .catch((err: unknown) => {
              if (reqId) {
                publishLadderDownloadAck(reqId, {
                  ok: false,
                  error: err instanceof Error ? err.message : String(err),
                })
              }
            })
          break
        }
        case 'stop_builtin':
          void simClientRef.current?.setBuiltinPlcRunning(false)
          break
        case 'reset_scene':
          void simClientRef.current?.resetAutomationScene()
          break
        case 'restore_demo':
          handleRunOrResumeStandardDemo()
          break
        case 'switch_to_builtin':
          void handleDisconnectToBuiltin()
          break
        default:
          break
      }
    })
    const unsubClosed = window.plcDesktop?.ladder?.onClosed(() => {
      setLadderPopoutOpen(false)
    })
    const syncInterval = window.setInterval(() => {
      const payload = buildLadderPopoutPayload()
      if (payload) publishLadderState(payload)
    }, 100)
    return () => {
      window.clearInterval(syncInterval)
      unsubActions()
      unsubClosed?.()
    }
  }, [
    ladderPopoutOpen,
    buildLadderPopoutPayload,
    handleChangePlcProgramMode,
    handleRecordLadderProgress,
    handleSaveLadderProgram,
    handleRunOrResumeStandardDemo,
    handleDisconnectToBuiltin,
  ])

  const handleStopRecordingAndLeave = useCallback(
    async (destination: 'launcher' | 'pedia', pediaDeviceId?: string) => {
      const res = await recorderRef.current?.stopAndSave('completed')
      if (!res?.saved) return
      if (destination === 'pedia') openPedia(pediaDeviceId)
      else returnToLauncher()
    },
    [openPedia, returnToLauncher],
  )

  const handleStagePointerDown = (evt: React.PointerEvent<HTMLElement>): void => {
    if (!clickRippleEnabled || recordingStatus !== 'recording') return
    const rect = evt.currentTarget.getBoundingClientRect()
    const id = rippleIdRef.current++
    setRipples((prev) => [...prev.slice(-6), { id, x: evt.clientX - rect.left, y: evt.clientY - rect.top }])
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id))
    }, 450)
  }

  const selectedWireObj = useMemo(
    () => (selectedWireId ? effectiveWires.find((w) => w.id === selectedWireId) ?? null : null),
    [selectedWireId, effectiveWires],
  )

  const unfastenedWireCount = useMemo(
    () => effectiveWires.filter((w) => !isWireFullyTightened(w)).length,
    [effectiveWires],
  )

  const handleResetCameraView = useCallback(() => {
    const presetInfo = resolveDefaultPresetForScene(activeProject.sceneId)
    handleSelectCameraPreset(presetInfo.preset)
  }, [activeProject.sceneId, handleSelectCameraPreset])

  const drawerTabsList = isAutomationScene ? AUTOMATION_DRAWER_TABS : ELECTRICAL_DRAWER_TABS
  const isExternalPlc = activeProject.driver !== 'BUILTIN_IEC'
  const isMeterInteractionActive = activeBenchMeter === 'dmm'

  return (
    <DndContext
      sensors={dndSensors}
      onDragStart={handleDndDragStart}
      onDragMove={handleDndDragMove}
      onDragEnd={handleDndDragEnd}
      onDragCancel={handleDndDragCancel}
    >
      <div className="flex h-full w-full flex-col overflow-clip bg-background text-foreground">
      <WorkbenchTopBar
        activeProject={activeProject}
        isAutomationScene={isAutomationScene}
        isSoftIoAutomationMode={isSoftIoAutomationMode}
        isExternalPlc={isExternalPlc}
        electricalEntryMode={electricalEntryMode}
        layoutPreset={layoutPreset}
        leftDockOpen={leftDockOpen}
        bottomDockOpen={bottomDockOpen}
        rightDockOpen={drawerOpen}
        stepProgress={
          !isAutomationScene
            ? { completed: guidanceEval.completedCount, total: guidanceEval.totalCount }
            : null
        }
        wireCount={effectiveWires.length}
        qf1State={qf1State}
        hasAutomation={hasAutomation}
        builtinPlcRunning={builtinPlcRunning}
        builtinPlcProgramSource={builtinPlcProgramSource}
        onRunStandardDemo={handleRunOrResumeStandardDemo}
        show3dIoTags={show3dIoTags}
        show3dControlHint={show3dControlHint}
        recordingStatus={recordingStatus}
        recordingPreset={recordingPreset}
        micEnabled={micEnabled}
        clickRippleEnabled={clickRippleEnabled}
        recordingElapsedMs={recordingElapsedMs}
        recordingBytes={recordingBytes}
        onRequestReturnToLauncher={handleRequestReturnToLauncher}
        onRequestSwitchElectrical={requestSwitchElectrical}
        onRequestClearAllWires={handleRequestClearAllWires}
        onSwitchAutomationScene={(id) => {
          if (isBenchmarkAutomationSceneId(id)) void handleSwitchAutomationScene(id)
        }}
        onOpenProjectFile={() => void onOpenProjectFile()}
        onSaveProjectFile={() => void onSaveProjectFile()}
        onApplyLayoutPreset={(p) => {
          applyLayoutPreset(p)
          if (p === 'meter_fault') setWireStartTerm(null)
          if (p === 'schematic') setSchematicOpenedOnce(true)
        }}
        onToggleLeftDock={(open) => setLeftDockOpen(open)}
        onToggleBottomDock={(open) => {
          setBottomDockOpen(open)
          if (open && !isSoftIoAutomationMode && bottomDockTab === 'schematic') {
            setSchematicOpenedOnce(true)
          }
        }}
        onToggleRightDock={(open) => setDrawerOpen(open)}
        onOpenPopoutSchematic={() => void handleOpenPopoutSchematic()}
        onToggleQf1={(id, closed) => {
          void (async () => {
            if (closed) {
              await simClientRef.current?.setBenchSupplyOn(true)
            }
            await simClientRef.current?.setBreakerClosed(id, closed)
          })()
        }}
        onToggleBuiltinRun={(run) => void simClientRef.current?.setBuiltinPlcRunning(run)}
        onToggle3dIoTags={() => setShow3dIoTags((v) => !v)}
        onToggle3dControlHint={() => setShow3dControlHint(!show3dControlHint)}
        onOpenIoModal={() => setIoModalOpen(true)}
        onOpenHmiModal={() => setHmiModalOpen(true)}
        onStartRecording={() => void handleStartRecording()}
        onPauseOrResumeRecording={() =>
          recordingStatus === 'paused'
            ? recorderRef.current?.resume()
            : recorderRef.current?.pause()
        }
        onStopAndSaveRecording={() => void recorderRef.current?.stopAndSave('completed')}
        onSetRecordingPreset={setRecordingPreset}
        onToggleMic={toggleMic}
        onToggleClickRipple={toggleClickRipple}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
      />

      <div className="min-h-0 flex-1 overflow-clip">
        <ResizablePanelGroup
          orientation="horizontal"
          id="plc-workbench-layout"
          className="h-full w-full"
        >
          {/* Left Dock (232px): Focused Turn-by-Turn Student Task Guide */}
          <ResizablePanel
            panelRef={leftPanelRef}
            id="wb-left-dock"
            defaultSize={leftDockOpen ? 232 : 0}
            minSize={212}
            maxSize={312}
            collapsible
            collapsedSize={0}
            groupResizeBehavior="preserve-pixel-size"
            onResize={(size) => {
              const collapsed = size.inPixels <= 4
              if (collapsed && leftDockOpen) setLeftDockOpen(false)
              else if (!collapsed && !leftDockOpen) setLeftDockOpen(true)
            }}
          >
            <aside
              className="flex h-full w-full flex-col overflow-clip border-r border-border bg-sidebar"
              aria-label="实训步骤向导面板"
            >
              <div className="flex h-9 shrink-0 items-center justify-between gap-1.5 border-b border-border px-3">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm font-medium text-foreground">
                    {isAutomationScene ? '联调向导' : '步骤向导'}
                  </span>
                  {guidanceEval.totalCount > 0 && (
                    <span className="mono shrink-0 text-xs text-muted-foreground">
                      {guidanceEval.completedCount}/{guidanceEval.totalCount}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-0.5">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => setLeftDockOpen(false)}
                        aria-label="收起左侧栏"
                      >
                        <ChevronLeft className="size-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">收起左侧向导栏</TooltipContent>
                  </Tooltip>
                </div>
              </div>
              {guidanceEval.totalCount > 0 && (
                <Progress
                  value={Math.round(
                    (guidanceEval.completedCount / Math.max(1, guidanceEval.totalCount)) * 100,
                  )}
                  aria-label="实训步骤完成进度"
                  className="h-0.5 shrink-0 rounded-none bg-border/60"
                />
              )}

              <div className="min-h-0 flex-1 overflow-clip">
                <ScrollArea className="h-full">
                  {(isTroubleshootingMode || measurementLog.length > 0) && (
                    <div className="pt-2.5">
                      <TroubleshootingMeasurementLogCard
                        entries={measurementLog}
                        isExamMode={isExamAssessmentMode}
                        isTroubleshootingMode={isTroubleshootingMode}
                        onMarkVerdict={(entryId, verdict) =>
                          setMeasurementLog((prev) =>
                            setMeasurementEntryVerdict(prev, entryId, verdict),
                          )
                        }
                        onBringToTicket={(entry) => {
                          if (entry.suggestedTargetId) {
                            setPickedSuspectTargetId(entry.suggestedTargetId)
                          }
                          openDrawerTab('fault')
                        }}
                        onClearLog={() => setMeasurementLog([])}
                      />
                    </div>
                  )}
                  <TaskGuideCard
                    evaluation={guidanceEval}
                    electricalEntryMode={electricalEntryMode}
                    wireHintActive={wireHintActive}
                    show3dIoTags={show3dIoTags}
                    onHeroActionClick={handleHeroActionClick}
                    onClearWireHint={() => setWireHintActive(false)}
                    onOpenSchematicTab={() => {
                      openBottomDockTab('schematic')
                      setSchematicOpenedOnce(true)
                    }}
                    onOpenMeterTab={handleActivateBenchDmm}
                    onToggle3dIoTags={() => setShow3dIoTags((v) => !v)}
                    onOpenIoModal={() => setIoModalOpen(true)}
                  />
                </ScrollArea>
              </div>
            </aside>
          </ResizablePanel>

          <ResizableHandle aria-label="调整左侧栏宽度" />

          {/* Center Column (strictly >= 640px): Top 3D Stage + Collapsible Bottom Wide Dock */}
          <ResizablePanel id="wb-center-column" minSize={640} className="min-h-0">
            <ResizablePanelGroup
              orientation="vertical"
              id="plc-workbench-center-vertical"
              className="h-full w-full"
            >
              {/* Top: 3D Training Stage (`Docked Top Bar | Clean 3D Canvas | Docked Bottom Tool Bar`) */}
              <ResizablePanel id="wb-center-stage" minSize={bottomDockTab === 'ladder' ? 128 : 220}>
                <section
                  className={observingStage
                    ? 'fixed inset-x-0 top-10 bottom-[26px] z-35 flex flex-col overflow-clip bg-background'
                    : 'flex h-full w-full flex-col overflow-clip bg-background'}
                  data-testid="workbench-stage"
                  data-observing={observingStage}
                  inert={programmingFullScreen}
                  aria-label="三维实训视口"
                >
                  <WorkbenchStageTopBar
                    sceneId={activeProject.sceneId}
                    isAutomationScene={isAutomationScene}
                    isSoftIoAutomationMode={isSoftIoAutomationMode}
                    bottomDockOpen={bottomDockOpen}
                    bottomDockTab={bottomDockTab}
                    cameraMode={cameraMode}
                    activeCameraPreset={activeCameraPreset}
                    showCurrentFlow={showCurrentFlow}
                    ductCoversOpen={ductCoversOpen}
                    show3dIoTags={show3dIoTags}
                    showStageDarkroomToggle={supportsStageDarkroom && theme === 'light'}
                    stageDarkroomActive={stageDarkroomOverride}
                    layoutArrangeMode={layoutArrangeMode}
                    audioMuted={audioMuted}
                    activeBenchMeter={activeBenchMeter}
                    drawerOpen={drawerOpen}
                    onSelectCameraPreset={handleSelectCameraPreset}
                    onResetCameraView={handleResetCameraView}
                    observingStage={observingStage}
                    onToggleObservation={isSoftIoAutomationMode && ladderOpen
                      ? () => setExpandedPane(observingStage ? null : 'stage')
                      : undefined}
                    onExpandProgramming={isSoftIoAutomationMode && ladderOpen && !programmingFullScreen ? () => setExpandedPane('ladder') : undefined}
                    onToggleCurrentFlow={() => setShowCurrentFlow((v) => !v)}
                    onToggleDuctCoversOpen={() => setDuctCoversOpen((v) => !v)}
                    showMotorNumbers={showMotorNumbers}
                    onToggleMotorNumbers={canShowMotorNumbers ? () => setShowMotorNumbers((visible) => !visible) : undefined}
                    onToggle3dIoTags={() => setShow3dIoTags((v) => !v)}
                    onToggleStageDarkroom={() => setStageDarkroomOverride((v) => !v)}
                    onToggleBottomDock={() => {
                      if (bottomDockOpen && (!isSoftIoAutomationMode || bottomDockTab === 'plc_io')) {
                        setBottomDockOpen(false)
                      } else {
                        openBottomDockTab(isSoftIoAutomationMode ? 'plc_io' : 'schematic')
                        if (!isSoftIoAutomationMode) setSchematicOpenedOnce(true)
                      }
                    }}
                    onToggleLadderDock={
                      isSoftIoAutomationMode
                        ? () => {
                            if (observingStage) {
                              setExpandedPane(null)
                            } else if (bottomDockOpen && bottomDockTab === 'ladder') {
                              setBottomDockOpen(false)
                            } else {
                              openBottomDockTab('ladder')
                            }
                          }
                        : undefined
                    }
                    onToggleBenchMeterCard={() => {
                      if (activeBenchMeter) {
                        setActiveBenchMeter(null)
                      } else {
                        handleActivateBenchDmm()
                      }
                    }}
                    onToggleLayoutArrangeMode={() => setLayoutArrangeMode(!layoutArrangeMode)}
                    onToggleAudioMuted={() => setAudioMuted(!audioMuted)}
                    onOpenRightDock={() => {
                      setExpandedPane(null)
                      setDrawerOpen(true)
                    }}
                  />

                  <div
                    ref={(node) => {
                      stageSectionRef.current = node
                    }}
                    className="relative min-h-0 flex-1 overflow-clip bg-muted/40"
                    onPointerDown={handleStagePointerDown}
                  >
                    <div ref={stageHostRef} className="stage-canvas-host" />

                    <WorkbenchStageOverlays
                    activeProject={activeProject}
                    isAutomationScene={isAutomationScene}
                    isSoftIoAutomationMode={isSoftIoAutomationMode}
                    leftDockOpen={leftDockOpen}
                    bottomDockOpen={bottomDockOpen}
                    drawerOpen={drawerOpen}
                    drawerTab={drawerTab}
                    activeTool={activeTool}
                    webglReady={webglReady}
                    stageBounds={stageBounds}
                    cameraMode={cameraMode}
                    activeCameraPreset={activeCameraPreset}
                    showCurrentFlow={showCurrentFlow}
                    show3dIoTags={show3dIoTags}
                    show3dControlHint={show3dControlHint}
                    layoutArrangeMode={layoutArrangeMode}
                    audioMuted={audioMuted}
                    isDraggingWire={isDraggingWire}
                    quickTargetAutoOpen={quickTargetAutoOpen}
                    needsStrictWirePrep={
                      constructionMode === 'strict' && wirePrepState !== 'crimped'
                    }
                    onOneClickWirePrep={() => {
                      clearUnpreparedWirePrompt()
                      handleOneClickWirePrep()
                    }}
                    onOneClickPrepAndSelectTarget={(targetCompId, targetTermId) => {
                      if (!wireStartTerm) return
                      clearUnpreparedWirePrompt()
                      setWirePrepState('crimped')
                      void handleAddWireBetween(
                        wireStartTerm.componentId,
                        wireStartTerm.terminalId,
                        targetCompId,
                        targetTermId,
                        true,
                      ).then((ok) => {
                        if (ok && !continuousWiring) setWireStartTerm(null)
                      })
                    }}
                    projectedGuideHint={wireHintActive ? projectedGuideHint : null}
                    unpreparedWirePrompt={
                      constructionMode === 'strict' && wirePrepState !== 'crimped'
                        ? unpreparedWirePrompt
                        : null
                    }
                    onConfirmUnpreparedPrepAndWire={() => {
                      if (!unpreparedWirePrompt) return
                      const req = unpreparedWirePrompt
                      clearUnpreparedWirePrompt()
                      setWirePrepState('crimped')
                      void handleAddWireBetween(
                        req.fromCompId,
                        req.fromTermId,
                        req.toCompId,
                        req.toTermId,
                        true,
                      ).then((ok) => {
                        if (ok && !continuousWiring) setWireStartTerm(null)
                      })
                    }}
                    onDismissUnpreparedWirePrompt={clearUnpreparedWirePrompt}
                    miniStepBadge={guidanceEval.heroAction.badge}
                    miniStepTitle={guidanceEval.heroAction.title}
                    plcProgramSourcePill={plcProgramSourcePill}
                    hoverTerm={hoverTerm}
                    hoverWire={hoverWire}
                    nearbyTerminals={nearbyTerminals}
                    projectedAutoTags={projectedAutoTags}
                    tuningDeviceId={tuningDeviceId}
                    tuningAnchor={tuningAnchor}
                    stageContextMenu={stageContextMenu}
                    ripples={ripples}
                    wireStartTerm={wireStartTerm}
                    terminals={terminals}
                    focusedAnchor={focusedAnchor}
                    wires={effectiveWires}
                    constructionMode={constructionMode}
                    activeBenchMeter={activeBenchMeter}
                    benchCardCollapsed={benchCardCollapsed}
                    benchZoomModalOpen={benchZoomModalOpen}
                    meterRange={meterRange}
                    meterReading={meterReading}
                    dmmRedJack={benchMeters.dmm.redJack}
                    dmmBlackJack={benchMeters.dmm.blackJack}
                    redProbeKey={redProbeKey}
                    blackProbeKey={blackProbeKey}
                    probePinned={probePinned}
                    clampWireId={clampWireId}
                    tachoMotorId={tachoMotorId}
                    isTroubleshootingMode={isTroubleshootingMode}
                    dmmHold={dmmHold}
                    dmmRelRef={dmmRelRef}
                    clampHold={clampHold}
                    clampRelRef={clampRelRef}
                    tachoHold={tachoHold}
                    wireCountByTerminal={wireCountByTerminal}
                    continuousWiring={continuousWiring}
                    showGuidedSuggestion={
                      electricalEntryMode === 'guided' && !guidanceEval.antiSpoilerLocked
                    }
                    nextWireHint={guidanceEval.nextWireHint}
                    selectedWireObj={selectedWireObj}
                    rewireMode={rewireMode}
                    tubeEditDraft={tubeEditDraft}
                    onOpenLeftDock={() => setLeftDockOpen(true)}
                    onOpenRightDock={() => setDrawerOpen(true)}
                    onToggleBottomDock={() => {
                      if (bottomDockOpen) {
                        setBottomDockOpen(false)
                      } else {
                        openBottomDockTab(isSoftIoAutomationMode ? 'plc_io' : 'schematic')
                        if (!isSoftIoAutomationMode) setSchematicOpenedOnce(true)
                      }
                    }}
                    onSelectCameraPreset={handleSelectCameraPreset}
                    onResetCameraView={handleResetCameraView}
                    onToggleCurrentFlow={() => setShowCurrentFlow((v) => !v)}
                    onToggleLayoutArrangeMode={() => setLayoutArrangeMode(!layoutArrangeMode)}
                    onToggleAudioMuted={() => setAudioMuted(!audioMuted)}
                    onToggleQuickTargetAutoOpen={() => setQuickTargetAutoOpen(!quickTargetAutoOpen)}
                    onToggleBenchMeterCard={() => {
                      if (activeBenchMeter) {
                        setActiveBenchMeter(null)
                      } else {
                        handleActivateBenchDmm()
                      }
                    }}
                    onSwitchBenchMeter={(mId) => {
                      activateBenchMeter(mId)
                      viewportRef.current?.focusBenchMeter?.(mId)
                    }}
                    onToggleBenchCardCollapsed={() => setBenchCardCollapsed(!benchCardCollapsed)}
                    onSetBenchZoomModalOpen={setBenchZoomModalOpen}
                    onCloseBenchMeterCard={() => setActiveBenchMeter(null)}
                    onFocus3dMeter={(mId) => viewportRef.current?.focusBenchMeter?.(mId)}
                    onReturnProbesToHolster={() => {
                      setRedProbeKey(null)
                      setBlackProbeKey(null)
                      benchAudio.playSwitchClick(false)
                    }}
                    onPowerOffAll={() => void powerOffAllSupply()}
                    onSetMeterRange={(r) => {
                      benchAudio.playDialClick()
                      setMeterRange(r)
                    }}
                    onSetDmmJacks={(patch) => {
                      benchAudio.playSwitchClick(false)
                      setDmmJacks(patch)
                    }}
                    onSetRedProbe={setRedProbeKey}
                    onSetBlackProbe={setBlackProbeKey}
                    onToggleProbePinned={() => setProbePinned((v) => !v)}
                    onToggleDmmHold={() => {
                      benchAudio.playSwitchClick(false)
                      setDmmHold((prev) => {
                        if (prev) return null
                        const fuseNow = Boolean(meterReading?.fuseBlown || isFuseBlownInKernel)
                        const eff = resolveDmmEffectiveDisplay({
                          reading: meterReading,
                          range: meterRange,
                          fuseBlown: fuseNow,
                          jackError: dmmJackCheck.ok ? null : (dmmJackCheck.message ?? '插孔未就绪'),
                          redProbeKey,
                          blackProbeKey,
                          holdSnapshot: null,
                          relRef: dmmRelRef,
                        })
                        if (meterRange === 'OFF' || fuseNow || !dmmJackCheck.ok) return null
                        return {
                          value: eff.value,
                          unit: eff.unit,
                          range: meterRange,
                          numericValue: eff.numericValue,
                          continuityBeep: eff.continuityBeep,
                          redProbeKey,
                          blackProbeKey,
                          relActive: eff.relActive,
                          relRefText: eff.relRefText,
                          bargraph: eff.bargraph,
                        }
                      })
                    }}
                    onToggleDmmRel={() => {
                      benchAudio.playSwitchClick(false)
                      setDmmRelRef((prev) => {
                        if (prev && prev.range === meterRange) return null
                        const rawNum = meterReading?.numericValue
                        if (rawNum === null || rawNum === undefined || !Number.isFinite(rawNum)) {
                          return null
                        }
                        const rawFmt = formatBenchDmmDisplay(meterReading, meterRange, false, null)
                        return {
                          range: meterRange,
                          baseNumeric: rawNum,
                          baseDisplay: `${rawFmt.value}${rawFmt.unit ? ` ${rawFmt.unit}` : ''}`,
                        }
                      })
                    }}
                    onManualLogDmm={() => {
                      const fuseNow = Boolean(meterReading?.fuseBlown || isFuseBlownInKernel)
                      const eff = resolveDmmEffectiveDisplay({
                        reading: meterReading,
                        range: meterRange,
                        fuseBlown: fuseNow,
                        jackError: dmmJackCheck.ok ? null : (dmmJackCheck.message ?? '插孔未就绪'),
                        redProbeKey,
                        blackProbeKey,
                        holdSnapshot: dmmHold,
                        relRef: dmmRelRef,
                      })
                      if (!eff.canLog) return
                      benchAudio.playSwitchClick(true)
                      const capturedTopoSig = `${topologySignature}|pwr:${mainPowerEnergized ? 1 : 0}|qf1:${qf1State ? 1 : 0}`
                      setMeasurementLog((prev) =>
                        appendManualDmmMeasurementLog(prev, {
                          redKey: eff.logRedKey,
                          blackKey: eff.logBlackKey,
                          mode: eff.logRange,
                          displayText: eff.logDisplayText,
                          noteTag: eff.logNoteTag,
                          topologySignature: capturedTopoSig,
                          components: activeProject.components,
                          wires: effectiveWires,
                        }),
                      )
                      setLeftDockOpen(true)
                    }}
                    onToggleClampHold={() => {
                      benchAudio.playSwitchClick(false)
                      setClampHold((prev) => {
                        if (prev) return null
                        const uiSnap = useSimTelemetryStore.getState().uiSnapshot
                        const liveAmps = clampWireId ? (uiSnap?.wires[clampWireId]?.currentRmsA ?? 0) : 0
                        const wireObj = clampWireId
                          ? effectiveWires.find((w) => w.id === clampWireId) ?? null
                          : null
                        const eff = resolveClampEffectiveDisplay({
                          liveAmps,
                          holdSnapshot: null,
                          relRefAmps: clampRelRef,
                        })
                        return {
                          value: eff.value,
                          effectiveAmps: eff.effectiveAmps,
                          wireId: clampWireId,
                          wireLabel: wireObj
                            ? formatWireHumanLabel(activeProject, wireObj)
                            : undefined,
                          relActive: eff.relActive,
                          relRefText: eff.relRefText,
                        }
                      })
                    }}
                    onToggleClampRel={() => {
                      benchAudio.playSwitchClick(false)
                      setClampRelRef((prev) => {
                        if (prev !== null) return null
                        const uiSnap = useSimTelemetryStore.getState().uiSnapshot
                        return clampWireId ? (uiSnap?.wires[clampWireId]?.currentRmsA ?? 0) : 0
                      })
                    }}
                    onToggleTachoHold={() => {
                      benchAudio.playSwitchClick(false)
                      setTachoHold((prev) => {
                        if (prev) return null
                        const uiSnap = useSimTelemetryStore.getState().uiSnapshot
                        const motorsList = Object.values(uiSnap?.motors ?? {})
                        const mObj = uiSnap?.motors[tachoMotorId] ?? motorsList[0] ?? null
                        const rpmNow = Math.round(Math.abs(mObj?.rpm ?? 0))
                        const dirLbl =
                          !mObj || Math.abs(mObj.rpm) < 1
                            ? '停转'
                            : mObj.rpm > 0
                              ? '正转'
                              : '反转'
                        const sampledMotorId = mObj?.id ?? tachoMotorId
                        return {
                          rpm: rpmNow,
                          motorId: sampledMotorId,
                          motorDesignator: sampledMotorId
                            ? formatDeviceDesignator(activeProject, sampledMotorId)
                            : undefined,
                          dirLabel: dirLbl,
                        }
                      })
                    }}
                    onResetMultimeterFuse={() => {
                      const liveOnResistance =
                        (mainPowerEnergized || upstreamSupplyLive) &&
                        isResistanceRange &&
                        Boolean(redProbeKey && blackProbeKey)
                      if (liveOnResistance) {
                        notify(
                          '带电测点仍接入电阻/通断档，请先切断总电源、放回表笔或旋离电阻档后再更换熔断器。',
                          {
                            id: 'dmm-fuse-reset-blocked',
                            severity: 'warning',
                          },
                        )
                        return
                      }
                      void simClientRef.current?.resetMultimeterFuse()
                      setMeterReading(null)
                      resetNotifyEdge('dmm-live-resistance')
                    }}
                    onSelectClampWire={setClampWireId}
                    onSelectTachoMotor={setTachoMotorId}
                    onCloseContextMenu={() => setStageContextMenu(null)}
                    onFocusComponent={(cid) => viewportRef.current?.focusComponentById?.(cid)}
                    onOpenTuningForComponent={(cid) => {
                      setTuningDeviceId(cid)
                      setTuningAnchor(null)
                    }}
                    onOpenPediaForComponent={(pediaId) => handleSafeOpenPedia(pediaId)}
                    onRemoveComponent={(cid) => void handleRemoveComponent(cid)}
                    onResetWireBend={(wid) =>
                      void handleUpdateSelectedWire(wid, { bendOffset: undefined })
                    }
                    onSelectWire={(wid) => setSelectedWireId(wid)}
                    onToggle3dIoTags={() => setShow3dIoTags((v) => !v)}
                    onToggle3dIoTagForce={handleToggle3dIoTagForce}
                    onToggle3dIoAnalogForce={handleToggle3dIoAnalogForce}
                    onCloseTuning={() => {
                      setTuningDeviceId(null)
                      setTuningAnchor(null)
                    }}
                    onSetTimerConfig={handleSetTimerConfig}
                    onSetThermalConfig={handleSetThermalConfig}
                    onTriggerThermalTest={(id) =>
                      void simClientRef.current?.triggerThermalRelayTest(id)
                    }
                    onResetThermalRelay={(id) => void simClientRef.current?.resetThermalRelay(id)}
                    onSetVfdPu={(id, cmd) => void simClientRef.current?.setVfdPuCommand(id, cmd)}
                    onToggleContinuousWiring={() => setContinuousWiring((v) => !v)}
                    onHoverQuickTarget={(k) => {
                      viewportRef.current?.setRubberBandTargetTerminal?.(k)
                      const targetCompId = k ? k.split(':')[0] ?? '' : ''
                      if (targetCompId && isMotorComponentId(targetCompId)) {
                        openMotorTerminalBoxAndFocus(targetCompId, false)
                      }
                    }}
                    onSelectQuickTarget={(toCompId, toTermId) => {
                      const start = wireStartTerm
                      if (!start) return
                      if (isMotorComponentId(toCompId)) {
                        openMotorTerminalBoxAndFocus(toCompId, true)
                      }
                      viewportRef.current?.setRubberBandTargetTerminal?.(null)
                      void handleAddWireBetween(
                        start.componentId,
                        start.terminalId,
                        toCompId,
                        toTermId,
                      ).then((added) => {
                        if (added && !continuousWiring) setWireStartTerm(null)
                      })
                    }}
                    onCancelWireStart={() => {
                      setWireStartTerm(null)
                      viewportRef.current?.setRubberBandTargetTerminal?.(null)
                    }}
                    onSetRewireMode={setRewireMode}
                    onChangeTubeDraft={setTubeEditDraft}
                    onUpdateSelectedWire={(wId, patch) => void handleUpdateSelectedWire(wId, patch)}
                    onRemoveSelectedWire={(wId) => void handleRemoveWireById(wId, 'cutter')}
                    onCloseSelectedWire={() => {
                      setRewireMode(null)
                      setSelectedWireId(null)
                    }}
                  />

                  <WorkbenchOnboardingBanner
                    open={showWorkbenchOnboarding}
                    isAutomationScene={isAutomationScene}
                    avoidTopRight={Boolean(activeBenchMeter) || isAutomationScene}
                    compactViewport={
                      (bottomDockOpen && !observingStage) || (stageBounds.height > 0 && stageBounds.height < 360)
                    }
                    onClose={() => {
                      markOnboardingSurfaceDone(isAutomationScene ? 'automation' : 'electrical')
                      setOnboardingNonce((v) => v + 1)
                    }}
                    onDisableAll={() => {
                      setGlobalOnboardingDisabled(true)
                      setOnboardingNonce((v) => v + 1)
                    }}
                  />
                  </div>

                  <WorkbenchBottomBar
                    activeProject={activeProject}
                    isAutomationScene={isAutomationScene}
                    isSoftIoAutomationMode={isSoftIoAutomationMode}
                    activeAutomationDef={activeAutomationDef}
                    activeTool={activeTool}
                    wirePhase={wirePhase}
                    wireCrossSectionMm2={wireCrossSectionMm2}
                    wireFerrule={wireFerrule}
                    wireLabelTube={wireLabelTube}
                    wirePrepState={wirePrepState}
                    showWirePrepStrip={activeTool === 'wire' && !selectedWireObj}
                    highlightWirePrep={Boolean(
                      wireStartTerm && constructionMode === 'strict' && wirePrepState !== 'crimped',
                    )}
                    guidedWireToolHint={guidedWireToolHint}
                    constructionMode={constructionMode}
                    canUndo={historyCounts.undoCount > 0}
                    canRedo={historyCounts.redoCount > 0}
                    onSelectTool={handleSelectTool}
                    onSelectWirePhase={(ph) => {
                      setWirePhase(ph)
                      setWireAutoSpecLocked(true)
                    }}
                    onSelectCrossSection={(sz) => {
                      setWireCrossSectionMm2(sz)
                      setWireAutoSpecLocked(true)
                    }}
                    onSelectFerrule={setWireFerrule}
                    onChangeLabelTube={setWireLabelTube}
                    onStepStripWire={handleStepStripWire}
                    onStepCrimpWire={handleStepCrimpWire}
                    onOneClickWirePrep={() => {
                      setUnpreparedWirePrompt(null)
                      handleOneClickWirePrep()
                    }}
                    onToggleConstructionMode={() => void handleToggleConstructionMode()}
                    onUndo={() => void handleUndoRedo('undo')}
                    onRedo={() => void handleUndoRedo('redo')}
                    onSetAutomationControl={(id, val) =>
                      void simClientRef.current?.setAutomationOperatorControl(id, val)
                    }
                    onResetAutomationScene={() =>
                      void simClientRef.current?.resetAutomationScene()
                    }
                  />
                </section>
              </ResizablePanel>

              <ResizableHandle aria-label="调整底部宽幅坞高度" />

              {/* Bottom: Wide Collapsible Horizontal Dock (Default Collapsed at First Paint) */}
              <ResizablePanel
                panelRef={bottomPanelRef}
                id="wb-bottom-dock"
                defaultSize={bottomDockOpen ? bottomDockSize : 0}
                minSize={180}
                maxSize={bottomDockTab === 'ladder' ? '82%' : '64%'}
                collapsible
                collapsedSize={0}
                onResize={(size) => {
                  const collapsed = size.inPixels <= 4
                  if (collapsed && bottomDockOpen) setBottomDockOpen(false)
                  else if (!collapsed && !bottomDockOpen) setBottomDockOpen(true)
                }}
              >
                {bottomDockOpen && (
                  <WorkbenchBottomDock
                    activeTab={bottomDockTab}
                    activeProject={activeProject}
                    isAutomationScene={isAutomationScene}
                    isSoftIoAutomationMode={isSoftIoAutomationMode}
                    wires={effectiveWires}
                    showCurrentFlow={showCurrentFlow}
                    activeInteractionMode={
                      isMeterInteractionActive
                        ? 'probe'
                        : drawerTab === 'fault'
                          ? 'fault'
                          : 'wire'
                    }
                    highlightedComponentId={highlightedComponentId}
                    hoveredTerminalKey={hoverTerm?.key ?? hoveredSchematicTermKey}
                    wiringStartKey={
                      wireStartTerm
                        ? terminalKey(wireStartTerm.componentId, wireStartTerm.terminalId)
                        : null
                    }
                    selectedWireId={selectedWireId}
                    redProbeKey={redProbeKey}
                    blackProbeKey={blackProbeKey}
                    nextWireHint={guidanceEval.nextWireHint}
                    antiSpoilerLocked={guidanceEval.antiSpoilerLocked}
                    wrongWireIds={guidanceEval.wrongWireIds}
                    popoutOpen={popoutOpen}
                    schematicMaximized={schematicMaximized}
                    observingStage={observingStage}
                    ladderMaximized={programmingFullScreen}
                    onInitialLadderHeight={autoSizeLadder ? fitLadderHeight : undefined}
                    onToggleLadderMaximized={() => setExpandedPane(programmingFullScreen ? null : 'ladder')}
                    onToggleSchematicMaximized={() => setSchematicMaximized((v) => !v)}
                    ladderPopoutOpen={ladderPopoutOpen}
                    ladderDraftScopeKey={ladderDraftScopeKey}
                    plcProgramMode={plcProgramMode}
                    externalPlcActive={
                      (plcBridgeSummary?.driver ?? activeProject.driver) !== 'BUILTIN_IEC'
                    }
                    onChangeTab={(tab) => {
                      setBottomDockTab(tab)
                      if (tab === 'schematic') setSchematicOpenedOnce(true)
                    }}
                    onClose={() => {
                      setSchematicMaximized(false)
                      setBottomDockOpen(false)
                    }}
                    onToggleCurrentFlow={() => setShowCurrentFlow((v) => !v)}
                    onHoverDevice={setHighlightedComponentId}
                    onHoverTerminal={setHoveredSchematicTermKey}
                    onFocusDevice={(compId) => {
                      setHighlightedComponentId(compId)
                      viewportRef.current?.focusComponentById?.(compId)
                      if (drawerTab === 'fault') setPickedSuspectTargetId(compId)
                    }}
                    onClickSchematicTerminal={(compId, termId, shift) => {
                      if (isMotorComponentId(compId)) {
                        openMotorTerminalBoxAndFocus(compId, true)
                      }
                      const des =
                        activeProject.components.find((c) => c.id === compId)?.designator ??
                        compId.toUpperCase()
                      void handleTerminalAction(compId, termId, `${des} · ${termId}`, shift, true)
                    }}
                    onClickSchematicWire={(wId) => void handleWireAction(wId)}
                    onRemoveSchematicWire={(wId) => void handleRemoveWireById(wId, 'cutter')}
                    onHoverSchematicWire={(wId) => viewportRef.current?.setHighlightedWire(wId)}
                    onOpenPopoutSchematic={() => void handleOpenPopoutSchematic()}
                    onOpenIoModal={() => setIoModalOpen(true)}
                    onToggleIoPortForce={handleToggle3dIoTagForce}
                    onChangePlcProgramMode={(nextMode) => void handleChangePlcProgramMode(nextMode)}
                    onLadderDirtyChange={setLadderDirty}
                    onLadderDraftChange={(src, m) => {
                      latestLadderDraftRef.current = {
                        sceneId: activeProject.sceneId,
                        mode: m,
                        source: src,
                      }
                    }}
                    onLadderCodingStatusChange={setLadderCodingStatus}
                    onSaveLadderProgram={handleSaveLadderProgram}
                    onCompileLadderSource={(src) =>
                      simClientRef.current
                        ? simClientRef.current.compileLadderSource(src)
                        : Promise.resolve({
                            ok: false,
                            diagnostics: [],
                            doubleCoilOperands: [],
                            rungCount: 0,
                            hasUnreadableText: false,
                          })
                    }
                    onDownloadLadderProgram={(src) => {
                      if (!simClientRef.current) {
                        return Promise.resolve({ ok: false, error: 'sim_worker_unavailable' })
                      }
                      const activeModeNow = useWorkbenchStore.getState().plcProgramMode
                      return simClientRef.current.downloadLadderProgram(src, true).then((res) => {
                        if (res.ok && activeModeNow !== 'demo') {
                          handleRecordLadderProgress(activeModeNow, {
                            downloadedSource: normalizeLadderSourceForCompare(src),
                          })
                        }
                        return res
                      })
                    }}
                    onStopBuiltinPlc={() => void simClientRef.current?.setBuiltinPlcRunning(false)}
                    onResetAutomationScene={() =>
                      void simClientRef.current?.resetAutomationScene()
                    }
                    onRestoreDemoProgram={handleRunOrResumeStandardDemo}
                    onRunLadderSelfCheck={(src) => {
                      const snap = simClientRef.current?.getLatestSnapshot()
                      const brand = snap?.automation?.brand ?? 'SIEMENS'
                      if (
                        !simClientRef.current ||
                        !isBenchmarkAutomationSceneId(activeProject.sceneId)
                      ) {
                        return Promise.resolve({
                          status: 'compile_error' as const,
                          passed: false,
                          completedCycles: 0,
                          simTimeSeconds: 0,
                          summary: '自检通道未就绪',
                        })
                      }
                      return simClientRef.current.runLadderSelfCheck({
                        sceneId: activeProject.sceneId,
                        source: src,
                        brand,
                        targetProfile: snap?.automation?.targetProfile,
                        wiringMode: activeProject.wiringMode,
                        ioMappings: snap?.automation?.ioMappings ?? activeProject.ioMappings,
                        cabinetWires: activeProject.wires,
                        cabinetComponents: activeProject.components,
                      })
                    }}
                    onLadderSelfCheckResult={(checkedSrc, checkedMode, result) => {
                      if (checkedMode !== 'demo') {
                        handleRecordLadderProgress(checkedMode, {
                          selfCheckPassedSource: result.passed
                            ? normalizeLadderSourceForCompare(checkedSrc)
                            : '',
                        })
                      }
                    }}
                    onSwitchToBuiltinPlc={() => void handleDisconnectToBuiltin()}
                    onOpenPopoutLadder={() => void handleOpenPopoutLadder()}
                  />
                )}
              </ResizablePanel>
            </ResizablePanelGroup>
          </ResizablePanel>

          <ResizableHandle aria-label="调整右侧栏宽度" />

          {/* Right Dock (260px): Clean Line-Tab Inspector */}
          <ResizablePanel
            panelRef={rightPanelRef}
            id="wb-right-dock"
            defaultSize={drawerOpen ? 260 : 0}
            minSize={244}
            maxSize={360}
            collapsible
            collapsedSize={0}
            groupResizeBehavior="preserve-pixel-size"
            onResize={(size) => {
              const collapsed = size.inPixels <= 4
              if (collapsed && drawerOpen) setDrawerOpen(false)
              else if (!collapsed) {
                if (!drawerOpen) setDrawerOpen(true)
                setRightDockWidthPx(size.inPixels)
              }
            }}
          >
            <aside
              className="flex h-full w-full flex-col overflow-clip border-l border-border bg-sidebar"
              aria-label="实训工具与检查面板"
            >
              <div className="flex h-9 shrink-0 items-center justify-between gap-0.5 border-b border-border px-1.5">
                <Tabs
                  value={drawerTab}
                  onValueChange={(v) => openDrawerTab(v as WorkbenchDrawerTab)}
                  className="min-w-0 flex-1 gap-0"
                >
                  <TabsList
                    variant="line"
                    className="h-8 w-full justify-between gap-0 border-b-0 p-0"
                  >
                    {drawerTabsList.map((t) => (
                      <TabsTrigger
                        key={t.id}
                        value={t.id}
                        className="min-w-0 flex-1 px-1 text-xs"
                      >
                        {t.label}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => setDrawerOpen(false)}
                      aria-label="收起右侧栏"
                    >
                      <ChevronRight className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">收起右侧栏</TooltipContent>
                </Tooltip>
              </div>

              <ScrollArea className="min-h-0 flex-1">
                {drawerOpen && (
                <WorkbenchInspectorTabs
                  drawerTab={drawerTab}
                  activeProject={activeProject}
                  activeFilePath={activeFilePath}
                  terminals={terminals}
                  focusedAnchor={focusedAnchor}
                  activeTool={activeTool}
                  constructionMode={constructionMode}
                  activeBenchMeter={activeBenchMeter}
                  benchMeters={benchMeters}
                  pendingMountDevice={pendingMountDevice}
                  motorBoxOpenIds={motorBoxOpenIds}
                  pickedSuspectTargetId={pickedSuspectTargetId}
                  isSoftIoTopbarActive={isSoftIoAutomationMode}
                  onPowerOffAll={() => void powerOffAllBreakers()}
                  onSetBenchSupplyOn={(on) => void simClientRef.current?.setBenchSupplyOn(on)}
                  onSetBreakerClosed={(id, closed) =>
                    void simClientRef.current?.setBreakerClosed(id, closed)
                  }
                  onSetSwitchPressed={(id, pressed) =>
                    void simClientRef.current?.setSwitchPressed(id, pressed)
                  }
                  onSetMotorBridge={(id, br) => void handleSetMotorBridge(id, br)}
                  onSetMotorLoadTorque={(id, nm) =>
                    void simClientRef.current?.setMotorLoadTorque(id, nm)
                  }
                  onToggleMotorBox={(id) =>
                    setMotorBoxOpenIds((prev) => {
                      const next = new Set(prev)
                      if (next.has(id)) next.delete(id)
                      else next.add(id)
                      return next
                    })
                  }
                  onSetTimerConfig={handleSetTimerConfig}
                  onSetThermalConfig={handleSetThermalConfig}
                  onTriggerThermalTest={(id) =>
                    void simClientRef.current?.triggerThermalRelayTest(id)
                  }
                  onResetThermalRelay={(id) => void simClientRef.current?.resetThermalRelay(id)}
                  onSetVfdParams={(id, patch: Partial<VfdParameters>) => {
                    void simClientRef.current?.setVfdParameters(id, patch)
                    const encoded: Record<string, number> = {}
                    for (const [k, v] of Object.entries(patch)) {
                      if (typeof v === 'number') encoded[`vfd_${k}`] = v
                    }
                    updateActiveProject((prev) => ({
                      ...prev,
                      components: syncComponentBridgeAndParams(prev.components, id, {
                        paramsPatch: encoded,
                      }),
                    }))
                  }}
                  onSetVfdExternal={(id, inputs) =>
                    void simClientRef.current?.setVfdExternalInputs(id, inputs)
                  }
                  onSetVfdPu={(id, cmd) => void simClientRef.current?.setVfdPuCommand(id, cmd)}
                  onSelectMountDevice={(item) => {
                    setPendingMountDevice(item)
                    if (item && cameraMode !== 'focus') {
                      viewportRef.current?.enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
                    }
                  }}
                  onQuickAutoMount={(item) => void handleQuickAutoMount(item)}
                  onRemoveComponent={(id) => void handleRemoveComponent(id)}
                  onActivateBenchMeter={(mId) => {
                    activateBenchMeter(mId)
                    viewportRef.current?.focusBenchMeter?.(mId)
                  }}
                  onToggleBenchMeterDeployed={(mId, deployed) => {
                    setBenchMeterDeployed(mId, deployed)
                  }}
                  onTerminalClick={(item: KeyboardFocusItem) => {
                    if (item.terminalId) {
                      void handleTerminalAction(item.componentId, item.terminalId, item.label)
                    }
                  }}
                  onWireSelect={(wId) => setSelectedWireId(wId)}
                  onWireTighten={(wId) =>
                    void handleUpdateSelectedWire(wId, {
                      screwTightened: true,
                      fromScrewTightened: true,
                      toScrewTightened: true,
                    })
                  }
                  onTightenAllWires={() => void handleTightenAllWires()}
                  onWireRemove={(wId) => void handleRemoveWireById(wId, 'cutter')}
                  onWireHover={(wId) => viewportRef.current?.setHighlightedWire(wId)}
                  onInjectRandomFault={() => {
                    void simClientRef.current?.injectRandomPracticeFault().then((res) => {
                      if (res.faultCount > 0 && !res.blockedByExamLock) {
                        setRepairedOnce(false)
                        setMeterMeasuredOnce(false)
                        setTicketSubmittedPassed(false)
                      }
                      notify(res.hint, { id: 'practice-fault', severity: 'info' })
                    })
                  }}
                  onUnlockEncryptedExam={async (passphrase) => {
                    if (!activeProject.encryptedFaults) return
                    const devices = mountedComponentsToDeviceSpecs(activeProject.components)
                    const res = await simClientRef.current?.loadEncryptedExamBundle(
                      { devices, wires: activeProject.wires, constructionMode },
                      activeProject.encryptedFaults,
                      passphrase,
                    )
                    if (!res) return
                    if (res.ok) {
                      setRepairedOnce(false)
                      setMeterMeasuredOnce(false)
                      setTicketSubmittedPassed(false)
                      notify(`考核故障包已解锁（共 ${res.faultCount} 处隐藏故障）`, {
                        id: 'exam-unlocked',
                        severity: 'info',
                      })
                    } else {
                      notify(res.message, { id: 'exam-unlock-err', severity: 'error' })
                    }
                  }}
                  onRepairFaultTarget={async (targetId) => {
                    const res = await simClientRef.current?.repairFaultTarget(targetId)
                    if (!res) return
                    if (!res.ok) {
                      handleRuleError(res.code, res.message)
                      return
                    }
                    if (res.value.repairedCount > 0) {
                      const postAudit = simClientRef.current?.getLatestSnapshot()?.audit
                      setRepairedOnce(Boolean(postAudit?.allFaultsCleared))
                      notify(
                        postAudit && !postAudit.allFaultsCleared
                          ? `已断电修复 ${res.value.repairedCount} 处故障，仍有 ${postAudit.remainingFaultCount} 处待继续排查修复。`
                          : '已清除全部隐藏故障，请合上 QF1 总闸并用万用表复测验证后提交工单。',
                        {
                          id: 'fault-repaired',
                          severity: 'info',
                        },
                      )
                    } else if (res.value.misreplacedHealthy) {
                      notify('已更换该目标（请确认是否误换健康元件）。', {
                        id: 'fault-misreplaced',
                        severity: 'warning',
                      })
                    }
                  }}
                  onSubmitTroubleshootingTicket={async (
                    diags: readonly TroubleshootingDiagnosisItem[],
                  ): Promise<TroubleshootingScoreReport> => {
                    const report = await simClientRef.current!.submitTroubleshootingTicket(diags)
                    if (report.passed) setTicketSubmittedPassed(true)
                    return report
                  }}
                  onExportEncryptedExam={handleExportEncryptedExam}
                  onOpenPedia={handleSafeOpenPedia}
                  plcConfig={effectivePlcConfig}
                  sidecarLaunchState={sidecarLaunchState}
                  envProbeState={envProbeState}
                  autoProbeState={autoProbeState}
                  configDirtySinceConnect={configDirtySinceConnect}
                  invalidIoMappingCount={ioMappingValidationSummary.count}
                  invalidIoMappingSummary={ioMappingValidationSummary.firstIssue}
                  onRefreshEnvProbe={handleRefreshEnvProbe}
                  onProbePlcHost={handleProbePlcHost}
                  onApplyProbeCandidate={handleApplyProbeCandidate}
                  onUpdatePlcConfig={handleUpdatePlcConfig}
                  onSelectDriver={handleSelectDriver}
                  onSwitchAutomationScene={(id) => void handleSwitchAutomationScene(id)}
                  onConnectSidecar={handleConnectSidecar}
                  onCancelConnectSidecar={handleCancelConnectSidecar}
                  onDisconnectKeepConfig={handleDisconnectKeepConfig}
                  onConnectMockExternal={handleConnectMockExternal}
                  onToggleMockCpuRun={async (running) => {
                    await simClientRef.current?.setMockPlcCpuRunning(running)
                  }}
                  onSimulateExternalCrash={async () => {
                    await simClientRef.current?.simulateMockPlcCrash()
                    notify('已触发外部 PLC 断线安全急停，全部输出已清零！', {
                      id: 'plc-watchdog',
                      severity: 'error',
                    })
                  }}
                  onDisconnectToBuiltin={handleDisconnectToBuiltin}
                  onToggleBuiltinRun={(running) =>
                    running
                      ? handleRunOrResumeStandardDemo()
                      : void simClientRef.current?.setBuiltinPlcRunning(false)
                  }
                  onResetAutomationScene={() => void simClientRef.current?.resetAutomationScene()}
                  onSetSimSpeed={(sp: SimSpeedMultiplier) =>
                    void simClientRef.current?.setSimSpeed(sp)
                  }
                  onSetOperatorControl={(id, val) =>
                    void simClientRef.current?.setAutomationOperatorControl(id, val)
                  }
                  onApplyRecommendedTemplate={(brand, prof, area, mbPreset) =>
                    void handleApplyRecommendedTemplate(brand, prof, area, mbPreset)
                  }
                  onOpenIoModal={() => setIoModalOpen(true)}
                  onOpenHmiModal={() => setHmiModalOpen(true)}
                />
                )}
              </ScrollArea>
            </aside>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      {/* Honest 26px Bottom Status Bar */}
      <WorkbenchStatusBar
        isAutomationScene={isAutomationScene}
        isSoftIoAutomationMode={isSoftIoAutomationMode}
        mainPowerEnergized={mainPowerEnergized}
        upstreamSupplyLive={upstreamSupplyLive}
        qf1Tripped={Boolean(qf1State?.tripped)}
        wireCount={effectiveWires.length}
        unfastenedWireCount={unfastenedWireCount}
        constructionMode={constructionMode}
        driver={
          plcBridgeSummary?.driver && plcBridgeSummary.driver !== 'BUILTIN_IEC'
            ? plcBridgeSummary.driver
            : activeProject.driver
        }
        plcBridgeState={plcBridgeSummary?.state ?? 'Configured'}
        plcDiagnosticCode={plcBridgeSummary?.diagnosticCode ?? null}
        plcDiagnosticMessage={plcBridgeSummary?.diagnosticMessage ?? null}
        modbusRunCoilConfigured={Boolean(effectivePlcConfig.modbusRunCoilAddress?.trim())}
        isMockLoopback={isMockLoopbackSession}
        recordingStatus={recordingStatus}
        recordingElapsedMs={recordingElapsedMs}
        bottomDockOpen={bottomDockOpen}
        onInspectPlcReason={() => openDrawerTab('plc')}
        onToggleBottomDock={() => {
          toggleBottomDock()
          if (!bottomDockOpen && !isSoftIoAutomationMode && bottomDockTab === 'schematic') {
            setSchematicOpenedOnce(true)
          }
        }}
      />

      {popoutOpen && (
        <PopoutSyncBridge
          controllerRef={popoutSyncCtrlRef}
          buildPayload={buildPopoutPayload}
        />
      )}

      {/* Preventive AlertDialogs (live switch / live clear / cross-scene / recording leave / ladder leave) */}
      <WorkbenchAlertDialogs
        pendingAlert={pendingAlert}
        onDismiss={() => setPendingAlert(null)}
        onPowerOffAndSwitch={(sceneId, mode) =>
          void executeSwitchElectrical(sceneId, mode, {
            preserveWires:
              sceneId === activeProject.sceneId &&
              !isAutomationScene &&
              (mode === 'guided' || mode === 'autonomous') &&
              (electricalEntryMode === 'guided' || electricalEntryMode === 'autonomous'),
          })
        }
        onPowerOffAndClearWires={() => void executeClearAllWires()}
        onConfirmCrossSceneSwitch={(sceneId, mode) => void executeSwitchElectrical(sceneId, mode)}
        onConfirmSameSceneSwitch={(sceneId, mode, preserveWires) =>
          void executeSwitchElectrical(sceneId, mode, { preserveWires })
        }
        onStopRecordingAndLeave={(dest, pediaId) => void handleStopRecordingAndLeave(dest, pediaId)}
        onSaveLadderAndLeave={handleSaveLadderAndLeave}
        onDiscardLadderAndLeave={handleDiscardLadderAndLeave}
      />

      <IoMappingModal
        open={ioModalOpen}
        activeProject={activeProject}
        plcBridgeDriver={
          plcBridgeSummary?.driver && plcBridgeSummary.driver !== 'BUILTIN_IEC'
            ? plcBridgeSummary.driver
            : activeProject.driver
        }
        plcBridgeState={plcBridgeSummary?.state ?? 'Configured'}
        plcDiagnosticCode={plcBridgeSummary?.diagnosticCode ?? null}
        plcDiagnosticMessage={plcBridgeSummary?.diagnosticMessage ?? null}
        isMockLoopback={isMockLoopbackSession}
        canUndo={historyCounts.undoCount > 0}
        canRedo={historyCounts.redoCount > 0}
        onUndo={() => void handleUndoRedo('undo')}
        onRedo={() => void handleUndoRedo('redo')}
        verifiedForcedPortIds={verifiedForcedPortIds}
        onClose={() => setIoModalOpen(false)}
        onVerifyWith3dIoTags={() => {
          setShow3dIoTags(true)
          setIoModalOpen(false)
        }}
        onChangeWiringMode={(m) => void handleChangeWiringMode(m)}
        onUpdateMappings={(entries) => void handleUpdateIoMappings(entries)}
        onApplyTemplate={(b, p, area, mbPreset) =>
          void handleApplyRecommendedTemplate(b, p, area, mbPreset)
        }
        onSetForceDigital={async (pid, en, val) => {
          const ok = await simClientRef.current?.setPortForceDigital(pid, en, val)
          if (en && ok) markPortForceVerified(pid)
          return Boolean(ok)
        }}
        onSetForceAnalog={async (pid, en, raw) => {
          const ok = await simClientRef.current?.setPortForceAnalog(pid, en, raw)
          if (en && ok) markPortForceVerified(pid)
          return Boolean(ok)
        }}
        onNotice={(msg, severity = 'ok') => {
          notify(msg, {
            id: 'io-modal-notice',
            severity: severity === 'error' ? 'error' : severity === 'partial' ? 'warning' : 'info',
          })
        }}
      />

      <HmiWorkbenchModal
        open={hmiModalOpen}
        activeProject={activeProject}
        isMockLoopback={isMockLoopbackSession}
        canUndo={historyCounts.undoCount > 0}
        canRedo={historyCounts.redoCount > 0}
        onUndo={() => void handleUndoRedo('undo')}
        onRedo={() => void handleUndoRedo('redo')}
        onClose={() => setHmiModalOpen(false)}
        onChangeHmiProject={handleChangeHmiProject}
        onWriteRegister={(reg, val) => void simClientRef.current?.setHmiRegister(reg, val)}
      />

      <CommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        isWorkbench
        isAutomationScene={isAutomationScene}
        canUndo={historyCounts.undoCount > 0}
        canRedo={historyCounts.redoCount > 0}
        theme={theme}
        onOpenElectricalLab={(id) => requestSwitchElectrical(id, 'guided')}
        onOpenAutomationScene={(id) => {
          if (isBenchmarkAutomationSceneId(id)) void handleSwitchAutomationScene(id)
        }}
        onOpenPediaDevice={handleSafeOpenPedia}
        onApplyLayoutPreset={(p) => {
          applyLayoutPreset(p)
          if (p === 'meter_fault') setWireStartTerm(null)
          if (p === 'schematic') setSchematicOpenedOnce(true)
        }}
        onToggleLeftDock={() => setLeftDockOpen(!leftDockOpen)}
        onToggleBottomDock={() => toggleBottomDock()}
        onToggleRightDock={() => setDrawerOpen(!drawerOpen)}
        onSelectTool={handleSelectTool}
        onOpenMeterTab={handleActivateBenchDmm}
        onOpenPopoutSchematic={() => void handleOpenPopoutSchematic()}
        onOpenIoModal={() => setIoModalOpen(true)}
        onOpenHmiModal={() => setHmiModalOpen(true)}
        onUndo={() => void handleUndoRedo('undo')}
        onRedo={() => void handleUndoRedo('redo')}
        onToggleTheme={toggleTheme}
      />
      </div>
    </DndContext>
  )
}
