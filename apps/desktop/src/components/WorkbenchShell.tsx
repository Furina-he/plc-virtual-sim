import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  DEFAULT_CABINET_DIN35_RAILS,
  parsePlcAddress,
  resolveDriverIoProfile,
  resolvePlcAddressAnalogSlot,
  resolvePlcAddressBitSlot,
  terminalKey,
  tryPlaceOnDin35Rail,
  type Din35MountedSpan,
  type HmiProjectData,
  type IoMappingEntry,
  type MotorBridgeMode,
  type PlcBrand,
  type PlcConnectionConfig,
  type PlcDriverKind,
  type PlcProject,
  type PlcTargetProfile,
  type WireCrossSectionMm2,
  type WireFerrule,
  type WireInstance,
  type WiringMode,
} from '@plc-sim/core'
import type {
  MultimeterReading,
  TroubleshootingDiagnosisItem,
  TroubleshootingScoreReport,
  VfdParameters,
} from '@plc-sim/circuit-solver'
import {
  DEFAULT_CABINET_FOCUS_TARGET,
  mountTrainingRoomViewport,
  type KeyboardFocusItem,
  type TrainingRoomViewportHandle,
  type ViewportDeviceVisualState,
} from '@plc-sim/scene-3d'
import {
  getBenchmarkSceneDefinition,
  isBenchmarkAutomationSceneId,
  type BenchmarkAutomationSceneId,
  type SimSpeedMultiplier,
} from '@plc-sim/sim-worker'
import { OFFLINE_ENV_HDR_PATH } from '@plc-sim/training-packs'
import {
  buildEffectiveSidecarHmiBindings,
  buildMountedComponentForCatalogPlacement,
  buildProjectFromAutomationScene,
  buildProjectFromStandardLab,
  estimateDeviceWidthM,
  mountedComponentsToDeviceSpecs,
  mountedComponentsToViewportVisuals,
  syncComponentBridgeAndParams,
  type MountableCatalogDevice,
} from '../labs/lab-layouts'
import {
  formatDurationClock,
  StreamingRecordingController,
} from '../recorder/recording-controller'
import {
  useWorkbenchStore,
  WIRE_PHASE_TO_COLOR,
  type ActiveWorkbenchTool,
  type RecordingPreset,
  type WirePhaseCode,
  type WorkbenchDrawerTab,
} from '../store/workbench-store'
import { SimWorkerClient } from '../worker/sim-client'
import type { SerializedCircuitSnapshot } from '../worker/sim-protocol'
import {
  IconBack,
  IconCamera,
  IconClipboard,
  IconClose,
  IconCpu,
  IconCrimper,
  IconCube,
  IconCutter,
  IconFolder,
  IconMeter,
  IconMic,
  IconMoon,
  IconPanel,
  IconPause,
  IconPlay,
  IconPointer,
  IconProbe,
  IconSave,
  IconScrewdriver,
  IconStop,
  IconStripper,
  IconSun,
  IconWire,
  IconWrench,
} from './Icons'
import { WorkbenchInspectorTabs } from './workbench/WorkbenchInspectorTabs'
import { IoMappingModal } from './workbench/IoMappingModal'
import { HmiWorkbenchModal } from './workbench/HmiWorkbenchModal'

interface ClickRipplePoint {
  readonly id: number
  readonly x: number
  readonly y: number
}

interface WorkbenchShellProps {
  onOpenProjectFile(): Promise<void>
  onSaveProjectFile(): Promise<void>
}

const DRAWER_TABS: readonly { id: WorkbenchDrawerTab; label: string }[] = [
  { id: 'task', label: '任务' },
  { id: 'meter', label: '仪表' },
  { id: 'fault', label: '排故' },
  { id: 'pedia', label: '百科' },
  { id: 'plc', label: 'PLC' },
]

const WIRE_PHASES: readonly { code: WirePhaseCode; label: string; className: string }[] = [
  { code: 'L1', label: 'L1 黄相', className: 'phase-l1' },
  { code: 'L2', label: 'L2 绿相', className: 'phase-l2' },
  { code: 'L3', label: 'L3 红相', className: 'phase-l3' },
  { code: 'N', label: 'N 淡蓝零线', className: 'phase-n' },
  { code: 'PE', label: 'PE 黄绿保护地', className: 'phase-pe' },
  { code: 'CTRL_R', label: '控制线 红', className: 'phase-ctrl-r' },
  { code: 'CTRL_K', label: '控制线 黑', className: 'phase-ctrl-k' },
]

const TOOL_ITEMS: readonly { id: ActiveWorkbenchTool; label: string; title: string }[] = [
  { id: 'select', label: '选择', title: '选择与柜面交互（点击 QF/SB/电机接线盒）' },
  { id: 'wire', label: '布线', title: '点击起点端子与终点端子自动沿线槽布线' },
  { id: 'stripper', label: '剥线', title: '剥线钳：剥离导线绝缘外皮' },
  { id: 'crimper', label: '压线', title: '压线钳：压接针形/U型冷压端子' },
  { id: 'screwdriver', label: '螺丝刀', title: '绝缘螺丝刀：点击未紧固端子拧紧螺钉' },
  { id: 'cutter', label: '剪线钳', title: '斜口剪线钳：断电后点击导线拆除' },
  { id: 'probe', label: '验电笔', title: '验电笔：点击任意端子检测 ≥50V 带电状态' },
]

const CROSS_SECTIONS: readonly WireCrossSectionMm2[] = [0.5, 0.75, 1.0, 1.5, 2.5, 4.0]

function renderToolIcon(tool: ActiveWorkbenchTool) {
  switch (tool) {
    case 'select':
      return <IconPointer />
    case 'wire':
      return <IconWire />
    case 'stripper':
      return <IconStripper />
    case 'crimper':
      return <IconCrimper />
    case 'screwdriver':
      return <IconScrewdriver />
    case 'cutter':
      return <IconCutter />
    case 'probe':
      return <IconProbe />
  }
}

function renderRailIcon(tab: WorkbenchDrawerTab) {
  switch (tab) {
    case 'task':
      return <IconClipboard />
    case 'meter':
      return <IconMeter />
    case 'fault':
      return <IconWrench />
    case 'pedia':
      return <IconCube />
    case 'plc':
      return <IconCpu />
  }
}

export function WorkbenchShell({ onOpenProjectFile, onSaveProjectFile }: WorkbenchShellProps) {
  const stageHostRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<TrainingRoomViewportHandle | null>(null)
  const simClientRef = useRef<SimWorkerClient | null>(null)
  const recorderRef = useRef<StreamingRecordingController | null>(null)
  const rippleIdRef = useRef(1)
  const wireSeqRef = useRef(1)
  const prevCameraModeRef = useRef<'fps' | 'focus'>('fps')
  const autoRecededRef = useRef(false)
  const loadedProjectSignatureRef = useRef<string>('')

  const [ripples, setRipples] = useState<ClickRipplePoint[]>([])
  const [webglReady, setWebglReady] = useState(true)
  const [simSnap, setSimSnap] = useState<SerializedCircuitSnapshot | null>(null)
  const [ioModalOpen, setIoModalOpen] = useState(false)
  const [hmiModalOpen, setHmiModalOpen] = useState(false)

  // Interactive workbench runtime states
  const [wireStartTerm, setWireStartTerm] = useState<{
    componentId: string
    terminalId: string
    label: string
  } | null>(null)
  const [wirePrepState, setWirePrepState] = useState<'raw' | 'stripped' | 'crimped'>('crimped')
  const [pendingMountDevice, setPendingMountDevice] = useState<MountableCatalogDevice | null>(null)
  const [motorBoxOpenIds, setMotorBoxOpenIds] = useState<ReadonlySet<string>>(() => new Set())

  // Instrument states
  const [redProbeKey, setRedProbeKey] = useState<string | null>(null)
  const [blackProbeKey, setBlackProbeKey] = useState<string | null>(null)
  const [probePinned, setProbePinned] = useState(false)
  const [meterReading, setMeterReading] = useState<MultimeterReading | null>(null)
  const [voltageProbeKey, setVoltageProbeKey] = useState<string | null>(null)
  const [voltageProbeLit, setVoltageProbeLit] = useState(false)
  const [clampWireId, setClampWireId] = useState('')
  const [clampAmps, setClampAmps] = useState(0)
  const [tachoMotorId, setTachoMotorId] = useState('m1')
  const [tachoRpm, setTachoRpm] = useState(0)

  const theme = useWorkbenchStore((s) => s.theme)
  const activeProject = useWorkbenchStore((s) => s.activeProject)
  const projectSessionNonce = useWorkbenchStore((s) => s.projectSessionNonce)
  const activeFilePath = useWorkbenchStore((s) => s.activeFilePath)
  const drawerOpen = useWorkbenchStore((s) => s.drawerOpen)
  const drawerTab = useWorkbenchStore((s) => s.drawerTab)
  const activeTool = useWorkbenchStore((s) => s.activeTool)
  const wirePhase = useWorkbenchStore((s) => s.wirePhase)
  const wireCrossSectionMm2 = useWorkbenchStore((s) => s.wireCrossSectionMm2)
  const wireFerrule = useWorkbenchStore((s) => s.wireFerrule)
  const wireLabelTube = useWorkbenchStore((s) => s.wireLabelTube)
  const constructionMode = useWorkbenchStore((s) => s.constructionMode)
  const meterRange = useWorkbenchStore((s) => s.meterRange)
  const cameraState = useWorkbenchStore((s) => s.cameraState)
  const terminals = useWorkbenchStore((s) => s.terminals)
  const focusedAnchor = useWorkbenchStore((s) => s.focusedAnchor)
  const pendingWireStart = useWorkbenchStore((s) => s.pendingWireStart)
  const recordingStatus = useWorkbenchStore((s) => s.recordingStatus)
  const recordingPreset = useWorkbenchStore((s) => s.recordingPreset)
  const micEnabled = useWorkbenchStore((s) => s.micEnabled)
  const clickRippleEnabled = useWorkbenchStore((s) => s.clickRippleEnabled)
  const recordingElapsedMs = useWorkbenchStore((s) => s.recordingElapsedMs)
  const recordingBytes = useWorkbenchStore((s) => s.recordingBytes)
  const notice = useWorkbenchStore((s) => s.notice)

  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme)
  const returnToLauncher = useWorkbenchStore((s) => s.returnToLauncher)
  const openPedia = useWorkbenchStore((s) => s.openPedia)
  const loadProject = useWorkbenchStore((s) => s.loadProject)
  const updateActiveProject = useWorkbenchStore((s) => s.updateActiveProject)
  const setDrawerOpen = useWorkbenchStore((s) => s.setDrawerOpen)
  const toggleDrawer = useWorkbenchStore((s) => s.toggleDrawer)
  const openDrawerTab = useWorkbenchStore((s) => s.openDrawerTab)
  const setActiveTool = useWorkbenchStore((s) => s.setActiveTool)
  const setWirePhase = useWorkbenchStore((s) => s.setWirePhase)
  const setWireCrossSectionMm2 = useWorkbenchStore((s) => s.setWireCrossSectionMm2)
  const setWireFerrule = useWorkbenchStore((s) => s.setWireFerrule)
  const setWireLabelTube = useWorkbenchStore((s) => s.setWireLabelTube)
  const setConstructionMode = useWorkbenchStore((s) => s.setConstructionMode)
  const setMeterRange = useWorkbenchStore((s) => s.setMeterRange)
  const setCameraState = useWorkbenchStore((s) => s.setCameraState)
  const setTerminals = useWorkbenchStore((s) => s.setTerminals)
  const setKeyboardFocus = useWorkbenchStore((s) => s.setKeyboardFocus)
  const setRecordingStatus = useWorkbenchStore((s) => s.setRecordingStatus)
  const setRecordingPreset = useWorkbenchStore((s) => s.setRecordingPreset)
  const toggleMic = useWorkbenchStore((s) => s.toggleMic)
  const toggleClickRipple = useWorkbenchStore((s) => s.toggleClickRipple)
  const setRecordingProgress = useWorkbenchStore((s) => s.setRecordingProgress)
  const setNotice = useWorkbenchStore((s) => s.setNotice)

  // Stable refs for viewport event handlers so Three.js scene never remounts on UI state change
  const handlersRef = useRef({
    onTerminalAction: (_componentId: string, _terminalId: string, _label: string) => {},
    onWireDirect: (_fromCompId: string, _fromTermId: string, _toCompId: string, _toTermId: string) => {},
    onWireAction: (_wireId: string) => {},
    onComponentAction: (_componentId: string) => {},
    onDinRailPlace: (_pos: [number, number, number]) => {},
  })

  // 1. Mount dedicated 100Hz SimWorkerClient
  useEffect(() => {
    const client = new SimWorkerClient()
    simClientRef.current = client
    const unsub = client.subscribe((snap) => {
      setSimSnap(snap)
    })
    return () => {
      unsub()
      client.dispose()
      simClientRef.current = null
    }
  }, [])

  // 2. Mount streaming WebM recording controller
  useEffect(() => {
    const ctrl = new StreamingRecordingController({
      onStatusChange: setRecordingStatus,
      onProgress: setRecordingProgress,
      onNotice: setNotice,
    })
    recorderRef.current = ctrl
    return () => {
      ctrl.dispose()
      recorderRef.current = null
    }
  }, [setNotice, setRecordingProgress, setRecordingStatus])

  // 3. Mount calibrated 3D training room viewport once
  useEffect(() => {
    const container = stageHostRef.current
    if (!container) return

    const handle = mountTrainingRoomViewport({
      container,
      envHdrUrl: `/${OFFLINE_ENV_HDR_PATH}`,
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
        } else if (res.type === 'wire_start_selected') {
          setNotice({
            severity: 'ok',
            code: 'wire_start_picked',
            message: `已用键盘选中布线起点 ${res.from.label}，移动焦点至终点后按 Enter 完成接线。`,
          })
        }
      },
      onTerminalPick: (evt) => {
        handlersRef.current.onTerminalAction(
          evt.componentId,
          evt.terminalId,
          `${evt.componentId.toUpperCase()} · ${evt.terminalId}`,
        )
      },
      onWireClick: (wireId) => {
        handlersRef.current.onWireAction(wireId)
      },
      onComponentClick: (componentId) => {
        handlersRef.current.onComponentAction(componentId)
      },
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

    if (new URLSearchParams(window.location.search).get('focus') === '1') {
      handle.enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
    }

    return () => {
      handle.dispose()
      viewportRef.current = null
    }
  }, [setCameraState, setKeyboardFocus, setTerminals])

  // 4. Sync Light/Dark theme & active keyboard tool mode to 3D viewport
  useEffect(() => {
    viewportRef.current?.setTheme(theme)
  }, [theme])

  useEffect(() => {
    viewportRef.current?.setKeyboardInteractionMode(activeTool === 'wire' ? 'wire' : 'tool')
  }, [activeTool])

  // 5. Hydrate SimWorker + 3D cabinet ONLY when a new lab/scene/project session is explicitly loaded
  // (NEVER re-initialize when saving an active draft to disk for the first time!)
  useEffect(() => {
    const sig = `${projectSessionNonce}:${activeProject.projectId}:${activeProject.sceneId}`
    if (loadedProjectSignatureRef.current === sig) return
    loadedProjectSignatureRef.current = sig

    const client = simClientRef.current
    if (!client) return

    if (isBenchmarkAutomationSceneId(activeProject.sceneId)) {
      const sceneId = activeProject.sceneId
      const sceneDef = getBenchmarkSceneDefinition(sceneId)
      const prof = resolveDriverIoProfile(activeProject.driver)
      if (activeProject.components.length === 0) {
        const built = buildProjectFromAutomationScene(sceneId)
        updateActiveProject(
          (prev) => ({
            ...prev,
            wiringMode: built.wiringMode,
            components: built.components,
            wires: built.wires,
            ioMappings: prev.ioMappings.length > 0 ? prev.ioMappings : built.ioMappings,
            hmiProject: prev.hmiProject ?? built.hmiProject,
            plcConfig: prev.plcConfig ?? built.plcConfig,
          }),
          false,
        )
        void client.loadAutomationScene({
          sceneId,
          brand: prof.brand,
          targetProfile: prof.targetProfile,
          wiringMode: built.wiringMode,
          ioMappings: activeProject.ioMappings.length > 0 ? activeProject.ioMappings : built.ioMappings,
          cabinetWires: built.wires,
          cabinetComponents: built.components,
          hmiBindings: buildEffectiveSidecarHmiBindings(activeProject.hmiProject ?? built.hmiProject, sceneDef, prof.brand),
          autoStartBuiltinDemo: false,
        })
      } else {
        void client.loadAutomationScene({
          sceneId,
          brand: prof.brand,
          targetProfile: prof.targetProfile,
          wiringMode: activeProject.wiringMode,
          ioMappings: activeProject.ioMappings,
          cabinetWires: activeProject.wires,
          cabinetComponents: activeProject.components,
          hmiBindings: buildEffectiveSidecarHmiBindings(activeProject.hmiProject, sceneDef, prof.brand),
          autoStartBuiltinDemo: false,
        })
      }
      return
    }

    if (activeProject.sceneId.startsWith('A-') && !isBenchmarkAutomationSceneId(activeProject.sceneId)) {
      setNotice({
        severity: 'partial',
        code: 'scene_unknown_id',
        message: `未识别的自动化场景编号 ${activeProject.sceneId}；可在右侧 PLC 面板一键切换全量 20 项自动化场景（A-01 ~ A-20）。`,
      })
      return
    }

    if (activeProject.components.length === 0) {
      const built = buildProjectFromStandardLab(activeProject.sceneId, {
        includeReferenceWires: activeProject.sceneId !== 'FREE-CABINET',
      })
      updateActiveProject(
        (prev) => ({
          ...prev,
          components: built.project.components,
          wires: built.project.wires,
        }),
        false,
      )
      void client.loadCircuit(
        {
          ...built.circuitInit,
          constructionMode: useWorkbenchStore.getState().constructionMode,
        },
        Boolean(activeProject.encryptedFaults),
      )
    } else {
      const devices = mountedComponentsToDeviceSpecs(activeProject.components)
      void client.loadCircuit(
        {
          devices,
          wires: activeProject.wires,
          faults: activeProject.encryptedFaults ? [] : activeProject.faults,
          constructionMode: useWorkbenchStore.getState().constructionMode,
        },
        Boolean(activeProject.encryptedFaults),
      )
    }
  }, [projectSessionNonce, activeProject, updateActiveProject, setNotice])

  // 6. Sync 3D `.glb` devices & wires whenever mounted components or wire list change
  const effectiveWires = simSnap?.wireInstances ?? activeProject.wires
  const visuals = useMemo(
    () => mountedComponentsToViewportVisuals(activeProject.components),
    [activeProject.components],
  )

  useEffect(() => {
    const vp = viewportRef.current
    if (!vp || visuals.length === 0) return
    void vp.syncSceneLayout(visuals, effectiveWires)
  }, [visuals])

  useEffect(() => {
    viewportRef.current?.syncWires(effectiveWires)
  }, [effectiveWires])

  // Keep Worker FULL_CABINET_WIRING topology strictly synchronized with 3D cabinet wires & components
  useEffect(() => {
    if (!isBenchmarkAutomationSceneId(activeProject.sceneId)) return
    void simClientRef.current?.syncCabinetWiringTopology(
      activeProject.wires,
      activeProject.components,
    )
  }, [activeProject.sceneId, activeProject.wires, activeProject.components])

  // 7. Drive 3D device kinematics, lights & wire overcurrent directly from SimWorker snapshots
  useEffect(() => {
    const vp = viewportRef.current
    if (!vp || !simSnap) return

    const deviceVisuals: Record<string, ViewportDeviceVisualState> = {}
    for (const [id, b] of Object.entries(simSnap.breakers)) {
      deviceVisuals[id] = { closed: b.closed, tripped: b.tripped, energized: b.closed && !b.tripped }
    }
    for (const [id, km] of Object.entries(simSnap.contactors)) {
      deviceVisuals[id] = { armaturePos: km.armaturePos, energized: km.energized }
    }
    for (const [id, kt] of Object.entries(simSnap.timers)) {
      deviceVisuals[id] = { energized: kt.energized, lampLit: kt.upIndicatorOn }
    }
    for (const [id, fr] of Object.entries(simSnap.thermalRelays)) {
      deviceVisuals[id] = { tripped: fr.tripped, energized: fr.heatRatio > 0.25 }
    }
    for (const [id, m] of Object.entries(simSnap.motors)) {
      deviceVisuals[id] = {
        motorRpm: m.rpm,
        motorDirection: m.direction,
        terminalBoxOpen: motorBoxOpenIds.has(id),
        tripped: m.phaseLossDetected,
      }
    }
    for (const [id, hl] of Object.entries(simSnap.lamps)) {
      deviceVisuals[id] = { lampLit: hl.lit, energized: hl.lit }
    }
    for (const [id, vfd] of Object.entries(simSnap.vfds)) {
      deviceVisuals[id] = { energized: vfd.powered, lampLit: vfd.outputFreqHz > 0.2 }
    }
    for (const [id, pressed] of Object.entries(simSnap.switchesPressed)) {
      deviceVisuals[id] = { ...(deviceVisuals[id] ?? {}), pressed }
    }

    const overcurrentWireIds = Object.values(simSnap.wires)
      .filter((w) => w.overcurrent)
      .map((w) => w.id)

    // Drive A-09 / A-10 mounted CAD VFD + 3-phase motor rotor angular velocity directly from automation snapshot
    if (simSnap.automation) {
      const autoSnap = simSnap.automation.sceneSnapshot
      const m = autoSnap.metrics
      if (m.motorRpm !== undefined) {
        deviceVisuals.m1 = {
          motorRpm: m.motorRpm,
          motorDirection: m.motorDirection ?? 0,
          terminalBoxOpen: motorBoxOpenIds.has('m1'),
          tripped: autoSnap.safety.activeAlarms.length > 0,
        }
      }
      if (m.vfdOutputFreqHz !== undefined) {
        deviceVisuals.vfd1 = {
          energized: true,
          lampLit: m.vfdOutputFreqHz > 0.2,
        }
      }
      deviceVisuals.hl1 = {
        lampLit:
          Boolean(simSnap.automation.doPortValues.lamp_run) ||
          Boolean(simSnap.automation.doPortValues.lamp_running) ||
          simSnap.automation.builtinPlcRunning,
      }

      vp.applyAutomationSnapshot({
        sceneId: autoSnap.sceneId,
        emitters: autoSnap.emitters,
        tanks: autoSnap.tanks,
        conveyors: autoSnap.conveyors,
        actuators: autoSnap.actuators,
        sensors: autoSnap.sensors,
        safetyAlarmCount: autoSnap.safety.activeAlarms.length,
        vehicles: m.vehicles,
        metrics: {
          quizWinnerSeat: m.quizWinnerSeat,
          armXNorm: m.armXNorm,
          armZNorm: m.armZNorm,
          armClamped: m.armClamped,
          platingTankIndex: m.platingTankIndex,
          cartStation: m.cartStation,
          packedBoxCount: m.packedBoxCount,
          itemsInCurrentBox: m.itemsInCurrentBox,
          mixColorHex: m.mixColorHex,
          fountainJets: m.fountainJets,
          reactorTempC: m.reactorTempC,
          reactorPressureMpa: m.reactorPressureMpa,
          reactorHeaterPct: m.reactorHeaterPct,
          pipePressureMpa: m.pipePressureMpa,
          activePumpCount: m.activePumpCount,
          grinderChuckActive: m.grinderChuckActive,
          grinderWheelRunning: m.grinderWheelRunning,
          grinderTableNorm: m.grinderTableNorm,
          elevatorFloor: m.elevatorFloor,
          elevatorDoorOpen01: m.elevatorDoorOpen01,
        },
      })
    } else {
      vp.applyAutomationSnapshot(null)
    }

    vp.applySimulationSnapshot({
      devices: deviceVisuals,
      overcurrentWireIds,
    })

    // Refresh clamp meter & tachometer live values
    if (clampWireId && simSnap.wires[clampWireId]) {
      setClampAmps(simSnap.wires[clampWireId]!.currentRmsA)
    } else {
      setClampAmps(0)
    }
    const tMotor = simSnap.motors[tachoMotorId] ?? Object.values(simSnap.motors)[0]
    if (tMotor) {
      setTachoRpm(tMotor.rpm)
    }
  }, [simSnap, motorBoxOpenIds, clampWireId, tachoMotorId])

  // 8. Sync 3D probe markers & live DMM reading
  useEffect(() => {
    viewportRef.current?.setProbeMarkers({
      redTerminalKey: redProbeKey,
      blackTerminalKey: blackProbeKey,
      voltageProbeTerminalKey: voltageProbeKey,
      voltageProbeLit,
    })
  }, [redProbeKey, blackProbeKey, voltageProbeKey, voltageProbeLit])

  useEffect(() => {
    const client = simClientRef.current
    if (!client) return
    if (meterRange === 'OFF') {
      setMeterReading({
        mode: 'OFF',
        numericValue: null,
        unit: '',
        displayText: 'OFF',
        continuityBeep: false,
        fuseBlown: false,
      })
      return
    }
    if (!redProbeKey || !blackProbeKey) {
      setMeterReading(null)
      return
    }
    let cancelled = false
    void client
      .measureMultimeter(meterRange, redProbeKey, blackProbeKey)
      .then((reading) => {
        if (cancelled) return
        setMeterReading(reading)
        if (reading.errorCode === 'live_resistance_measure') {
          setNotice({
            severity: 'error',
            code: 'live_resistance_measure',
            message: '严重违章：禁止在带电状态下使用电阻/通断档测量！万用表内部保险丝已熔断。',
          })
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [meterRange, redProbeKey, blackProbeKey, simSnap?.tick, setNotice])

  // 9. Sync DIN35 ghost preview to 3D viewport
  useEffect(() => {
    viewportRef.current?.setDinPlacementPreview(
      pendingMountDevice
        ? {
            catalogId: pendingMountDevice.catalogId,
            label: pendingMountDevice.name,
            widthM: pendingMountDevice.widthM,
          }
        : null,
    )
  }, [pendingMountDevice])

  // 10. Auto-recede inspector when entering focus mode
  useEffect(() => {
    const prev = prevCameraModeRef.current
    if (prev === 'fps' && cameraState.mode === 'focus') {
      if (useWorkbenchStore.getState().drawerOpen) {
        autoRecededRef.current = true
        setDrawerOpen(false)
      }
    } else if (prev === 'focus' && cameraState.mode === 'fps') {
      if (autoRecededRef.current) {
        autoRecededRef.current = false
        setDrawerOpen(true)
      }
    }
    prevCameraModeRef.current = cameraState.mode
  }, [cameraState.mode, setDrawerOpen])

  // --- Action Handlers ---

  const handleToggleConstructionMode = useCallback(async () => {
    const next = constructionMode === 'strict' ? 'fast' : 'strict'
    setConstructionMode(next)
    await simClientRef.current?.setConstructionMode(next)
    setNotice({
      severity: 'ok',
      code: 'construction_mode_changed',
      message:
        next === 'strict'
          ? '已切换「规范施工档」：新接导线默认未紧固，须用螺丝刀紧固端子且剪线须用剪线钳。'
          : '已切换「高效联调档」：自动剥线/压接/紧固，专注电路与控制逻辑联调。',
    })
  }, [constructionMode, setConstructionMode, setNotice])

  const handleAddWireBetween = useCallback(
    async (
      fromCompId: string,
      fromTermId: string,
      toCompId: string,
      toTermId: string,
    ) => {
      const client = simClientRef.current
      if (!client) return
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
        setNotice({ severity: 'error', code: res.code, message: res.message })
        return
      }
      updateActiveProject((prev) => ({ ...prev, wires: [...prev.wires, res.value] }))
      setNotice({
        severity: constructionMode === 'strict' ? 'partial' : 'ok',
        code: 'wire_added',
        message:
          constructionMode === 'strict'
            ? `导线 ${fromCompId}:${fromTermId}→${toCompId}:${toTermId} 已入槽（未紧固，请切换螺丝刀点击两端端子拧紧）`
            : `导线 ${fromCompId}:${fromTermId}→${toCompId}:${toTermId} 已接入并自动紧固。`,
      })
    },
    [
      wirePhase,
      wireCrossSectionMm2,
      wireFerrule,
      wireLabelTube,
      constructionMode,
      updateActiveProject,
      setNotice,
    ],
  )

  const handleTerminalAction = useCallback(
    async (componentId: string, terminalId: string, label: string) => {
      const key = terminalKey(componentId, terminalId)
      const client = simClientRef.current
      if (!client) return

      if (activeTool === 'wire') {
        if (constructionMode === 'strict' && wirePrepState === 'raw') {
          setNotice({
            severity: 'partial',
            code: 'wire_prep_recommended',
            message: '提示：规范施工档建议先用剥线钳/压线钳备线，当前仍可完成端子插入。',
          })
        }
        if (!wireStartTerm) {
          setWireStartTerm({ componentId, terminalId, label })
          setNotice({
            severity: 'ok',
            code: 'wire_start_picked',
            message: `已选布线起点 ${label}，请继续点击终点端子。`,
          })
        } else if (
          wireStartTerm.componentId === componentId &&
          wireStartTerm.terminalId === terminalId
        ) {
          setWireStartTerm(null)
        } else {
          const start = wireStartTerm
          setWireStartTerm(null)
          await handleAddWireBetween(start.componentId, start.terminalId, componentId, terminalId)
        }
        return
      }

      if (activeTool === 'screwdriver') {
        const res = await client.tightenTerminal(componentId, terminalId, 'screwdriver')
        if (!res.ok) {
          setNotice({ severity: 'error', code: res.code, message: res.message })
          return
        }
        updateActiveProject((prev) => ({ ...prev, wires: res.value.wires }))
        setNotice({
          severity: 'ok',
          code: 'terminal_tightened',
          message:
            res.value.tightenedCount > 0
              ? `已用绝缘螺丝刀紧固端子 ${label}（${res.value.tightenedCount} 根导线螺钉到位）。`
              : `端子 ${label} 螺钉已处于紧固状态。`,
        })
        return
      }

      if (activeTool === 'probe') {
        const lit = await client.testVoltageProbe(key)
        setVoltageProbeKey(key)
        setVoltageProbeLit(lit)
        setNotice({
          severity: lit ? 'partial' : 'ok',
          code: 'voltage_probe_result',
          message: lit
            ? `验电笔检测 ${label}：氖管亮灯（对地电压 ≥ 50V，带电危险！）`
            : `验电笔检测 ${label}：氖管熄灭（无危险对地电压）`,
        })
        return
      }

      if (activeTool === 'stripper') {
        setWirePrepState('stripped')
        setNotice({
          severity: 'ok',
          code: 'wire_stripped',
          message: '剥线钳已剥除 8mm 绝缘层，可继续使用压线钳压接冷压端子。',
        })
        return
      }

      if (activeTool === 'crimper') {
        setWirePrepState('crimped')
        setNotice({
          severity: 'ok',
          code: 'wire_crimped',
          message: `压线钳已完成 ${wireFerrule === 'PIN' ? '针形' : wireFerrule === 'FORK_U' ? 'U型' : '裸线'} 端头压接。`,
        })
        return
      }

      // Select tool: focus anchor & optionally place DMM probe when meter tab is active
      viewportRef.current?.focusAnchorById(key)
      if (drawerTab === 'meter' && !probePinned) {
        if (!redProbeKey) {
          setRedProbeKey(key)
        } else if (!blackProbeKey) {
          setBlackProbeKey(key)
        } else {
          setRedProbeKey(key)
        }
      }
    },
    [
      activeTool,
      constructionMode,
      wirePrepState,
      wireStartTerm,
      wireFerrule,
      drawerTab,
      probePinned,
      redProbeKey,
      blackProbeKey,
      handleAddWireBetween,
      updateActiveProject,
      setNotice,
    ],
  )

  const handleWireAction = useCallback(
    async (wireId: string) => {
      const client = simClientRef.current
      if (!client) return
      if (drawerTab === 'meter' && activeTool === 'select') {
        setClampWireId(wireId)
        setNotice({ severity: 'ok', code: 'clamp_selected', message: `钳形表已卡住导线 ${wireId}` })
        return
      }
      const res = await client.removeWire(wireId, activeTool)
      if (!res.ok) {
        setNotice({ severity: 'error', code: res.code, message: res.message })
        return
      }
      updateActiveProject((prev) => ({ ...prev, wires: res.value }))
      setNotice({ severity: 'ok', code: 'wire_removed', message: `已拆除导线 ${wireId}` })
    },
    [activeTool, drawerTab, updateActiveProject, setNotice],
  )

  const handleComponentAction = useCallback(
    (componentId: string) => {
      const client = simClientRef.current
      if (!client || !simSnap) return
      const b = simSnap.breakers[componentId]
      if (b) {
        void client.setBreakerClosed(componentId, !b.closed)
        return
      }
      if (simSnap.motors[componentId]) {
        setMotorBoxOpenIds((prev) => {
          const next = new Set(prev)
          if (next.has(componentId)) next.delete(componentId)
          else next.add(componentId)
          return next
        })
        return
      }
      if (componentId in simSnap.switchesPressed) {
        void client.setSwitchPressed(componentId, true)
        window.setTimeout(() => {
          void simClientRef.current?.setSwitchPressed(componentId, false)
        }, 360)
      }
    },
    [simSnap],
  )

  const handleMountDeviceAtPosition = useCallback(
    async (item: MountableCatalogDevice, pos: [number, number, number]) => {
      const client = simClientRef.current
      if (!client) return
      const { mounted, spec } = buildMountedComponentForCatalogPlacement({
        item,
        existing: activeProject.components,
        position: pos,
      })
      const res = await client.addComponent(spec)
      if (!res.ok) {
        setNotice({ severity: 'error', code: res.code, message: res.message })
        return
      }
      setPendingMountDevice(null)
      updateActiveProject((prev) => ({ ...prev, components: [...prev.components, mounted] }))
      setNotice({
        severity: 'ok',
        code: 'component_mounted',
        message: `已将 ${mounted.designator}（${item.name}）按 5mm 步进卡装到 DIN35 导轨。`,
      })
    },
    [activeProject.components, updateActiveProject, setNotice],
  )

  const handleQuickAutoMount = useCallback(
    async (item: MountableCatalogDevice) => {
      const spans: Din35MountedSpan[] = []
      for (const c of activeProject.components) {
        for (const rail of DEFAULT_CABINET_DIN35_RAILS) {
          if (Math.abs(c.position[1] - rail.y) < 0.06) {
            spans.push({
              componentId: c.id,
              railId: rail.id,
              centerX: c.position[0],
              widthM: estimateDeviceWidthM(
                (c.parameters?.engineKind as MountableCatalogDevice['engineKind']) ?? 'TERMINAL_BLOCK',
              ),
            })
            break
          }
        }
      }
      for (const rail of DEFAULT_CABINET_DIN35_RAILS) {
        for (let x = rail.minX + item.widthM / 2 + 0.01; x <= rail.maxX - item.widthM / 2; x += 0.015) {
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
      setNotice({
        severity: 'error',
        code: 'din_rail_collision',
        message: '上下 DIN35 导轨暂无足够空余宽度，请先拆卸多余元器件后再安装。',
      })
    },
    [activeProject.components, handleMountDeviceAtPosition, setNotice],
  )

  // Keep viewport callback refs fresh
  useEffect(() => {
    handlersRef.current = {
      onTerminalAction: (c, t, l) => void handleTerminalAction(c, t, l),
      onWireDirect: (fc, ft, tc, tt) => void handleAddWireBetween(fc, ft, tc, tt),
      onWireAction: (w) => void handleWireAction(w),
      onComponentAction: (c) => handleComponentAction(c),
      onDinRailPlace: (pos) => {
        if (pendingMountDevice) {
          void handleMountDeviceAtPosition(pendingMountDevice, pos)
        }
      },
    }
  }, [
    handleTerminalAction,
    handleAddWireBetween,
    handleWireAction,
    handleComponentAction,
    pendingMountDevice,
    handleMountDeviceAtPosition,
  ])

  const handleSwitchAutomationScene = useCallback(
    async (sceneId: BenchmarkAutomationSceneId) => {
      const built = buildProjectFromAutomationScene(sceneId)
      const sceneDef = getBenchmarkSceneDefinition(sceneId)
      const prof = resolveDriverIoProfile(activeProject.driver)
      const nextNonce = useWorkbenchStore.getState().projectSessionNonce + 1
      loadedProjectSignatureRef.current = `${nextNonce}:${built.projectId}:${built.sceneId}`
      loadProject(built, null)
      openDrawerTab('plc')
      await simClientRef.current?.loadAutomationScene({
        sceneId,
        brand: prof.brand,
        targetProfile: prof.targetProfile,
        wiringMode: built.wiringMode,
        ioMappings: built.ioMappings,
        cabinetWires: built.wires,
        cabinetComponents: built.components,
        hmiBindings: buildEffectiveSidecarHmiBindings(built.hmiProject, sceneDef, prof.brand),
        autoStartBuiltinDemo: false,
      })
      setNotice({
        severity: 'ok',
        code: 'automation_scene_loaded',
        message: `已加载 ${sceneId}「${built.name}」，可点击「启动内置示范」或连接外部 PLC 联调。`,
      })
    },
    [activeProject.driver, loadProject, openDrawerTab, setNotice],
  )

  const effectivePlcConfig: PlcConnectionConfig = useMemo(
    () =>
      activeProject.plcConfig ?? {
        host: '127.0.0.1',
        port: 102,
        rack: 0,
        slot: 1,
        logicalStationNumber: 1,
        plcsimVariant: 'S7_1200_G1_NETTOPLCSIM',
        mcProtocol: 'MC_3E',
        cycleIntervalMs: 20,
      },
    [activeProject.plcConfig],
  )

  const handleUpdatePlcConfig = useCallback(
    (patch: Partial<PlcConnectionConfig>) => {
      updateActiveProject((prev) => ({
        ...prev,
        plcConfig: { ...effectivePlcConfig, ...patch },
      }))
    },
    [effectivePlcConfig, updateActiveProject],
  )

  const handleSelectDriver = useCallback(
    (driver: PlcDriverKind) => {
      updateActiveProject((prev) => ({ ...prev, driver }))
      const prof = resolveDriverIoProfile(driver)
      void simClientRef.current
        ?.setAutomationBrandProfile({
          brand: prof.brand,
          targetProfile: prof.targetProfile,
        })
        .then((nextMappings) => {
          if (nextMappings && nextMappings.length > 0) {
            updateActiveProject((prev) => ({ ...prev, ioMappings: nextMappings }), false)
          }
        })
      if (prof.isPhysicalPlc) {
        setNotice({
          severity: 'partial',
          code: 'physical_plc_template_hint',
          message:
            prof.brand === 'SIEMENS'
              ? '已选择西门子实体真机驱动：为防止硬件输入扫描清零，请在右侧或 I/O 映射台一键套用免覆盖模板（DI=I10.0+，AI=IW96+ 避开 IW64/IW66）。'
              : '已选择三菱实体真机驱动：为防止硬件扫描覆盖 X000~X017，建议一键套用 M100+ 或 X100+ 真机模板。',
        })
      }
      if (driver === 'BUILTIN_IEC') {
        void simClientRef.current?.disconnectExternalPlc(true)
      }
    },
    [updateActiveProject, setNotice],
  )

  const handleApplyRecommendedTemplate = useCallback(
    async (
      brand: PlcBrand,
      targetProfile: PlcTargetProfile,
      mitsuArea?: 'M' | 'X_EXT',
    ) => {
      const nextMappings = await simClientRef.current?.setAutomationBrandProfile({
        brand,
        targetProfile,
        regenerateTemplate: true,
        mitsubishiPhysicalInputArea: mitsuArea,
      })
      if (nextMappings && nextMappings.length > 0) {
        updateActiveProject((prev) => ({ ...prev, ioMappings: nextMappings }))
      }
      setNotice({
        severity: 'ok',
        code: 'io_template_applied',
        message: `已套用 ${brand === 'SIEMENS' ? '西门子' : '三菱'} ${targetProfile === 'PHYSICAL_PLC' ? '实体真机免覆盖' : '仿真器'} 默认 I/O 模板。`,
      })
    },
    [updateActiveProject, setNotice],
  )

  const handleConnectMockExternal = useCallback(
    async (cpuRunning: boolean) => {
      const driver = activeProject.driver === 'BUILTIN_IEC' ? 'SIEMENS_PLCSIM' : activeProject.driver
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
        setNotice({
          severity: evt.state === 'PlcRunSynced' ? 'ok' : 'partial',
          code: evt.code,
          message:
            evt.state === 'PlcRunSynced'
              ? `Mock 外联 Sidecar 同步就绪（${driver} · 20ms 周期 · 倍速锁定 1.0x）。`
              : `Mock 外联桥接已就绪，但外部 CPU 处于 STOP 态（BridgeReady）。`,
        })
      }
    },
    [activeProject.driver, activeProject.sceneId, setNotice],
  )

  const handleConnectSidecar = useCallback(async () => {
    const api = window.plcDesktop?.sidecar
    if (!api) {
      setNotice({
        severity: 'partial',
        code: 'sidecar_desktop_only',
        message: '本地 .NET Sidecar 进程托管需在 Electron 桌面端运行；当前可点击「Mock 环回联调」体验完整 20ms 外联闭环。',
      })
      return
    }

    const driver = activeProject.driver
    const sceneDef = getBenchmarkSceneDefinition(activeProject.sceneId)
    const prof = resolveDriverIoProfile(driver)
    const startRes = await api.start(driver, false)
    if (!startRes.ok || !startRes.endpoint) {
      setNotice({
        severity: 'error',
        code: startRes.code ?? 'sidecar_start_failed',
        message: startRes.message ?? '无法启动本地 Sidecar 进程。',
      })
      return
    }

    const ioMappings = (simSnap?.automation?.ioMappings ?? activeProject.ioMappings).map((m) => {
      const port = sceneDef?.ports.find((p) => p.portId === m.portId)
      const direction = port?.direction ?? 'DI'
      const parsed = parsePlcAddress(prof.brand, m.plcAddress, { targetProfile: prof.targetProfile })
      const frameSlot = parsed.ok
        ? direction === 'DI' || direction === 'DO'
          ? (resolvePlcAddressBitSlot(parsed.address) ?? undefined)
          : (resolvePlcAddressAnalogSlot(parsed.address, direction) ?? undefined)
        : undefined
      return {
        portId: m.portId,
        kind: direction,
        upiChannel: port?.upiChannel ?? 0,
        plcAddress: m.plcAddress,
        frameSlot,
      }
    })
    const hmiBindings = buildEffectiveSidecarHmiBindings(
      activeProject.hmiProject,
      sceneDef,
      prof.brand,
    )

    const evt = await simClientRef.current?.connectExternalPlcSidecar({
      port: startRes.endpoint.port,
      sessionTokenHex: startRes.endpoint.sessionTokenHex,
      config: {
        driver,
        host: effectivePlcConfig.host,
        port: effectivePlcConfig.port,
        rack: effectivePlcConfig.rack,
        slot: effectivePlcConfig.slot,
        logicalStationNumber: effectivePlcConfig.logicalStationNumber,
        plcsimVariant: effectivePlcConfig.plcsimVariant,
        mcProtocol: effectivePlcConfig.mcProtocol,
        cycleIntervalMs: effectivePlcConfig.cycleIntervalMs ?? 20,
        ioMappings,
        hmiBindings,
      },
    })

    if (evt?.code === 'mx86_sidecar_required') {
      // Automatically switch to dedicated 32-bit STA plc-bridge-mx86.exe
      const mxRes = await api.start(driver, true)
      if (mxRes.ok && mxRes.endpoint) {
        await simClientRef.current?.connectExternalPlcSidecar({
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
      }
      return
    }

    if (evt) {
      setNotice({
        severity: evt.state === 'PlcRunSynced' ? 'ok' : evt.state === 'BridgeReady' ? 'partial' : 'error',
        code: evt.code,
        message: simSnap?.plcBridge.diagnosticMessage ?? `Sidecar 状态：${evt.state} (${evt.code})`,
      })
    }
  }, [activeProject, effectivePlcConfig, simSnap, setNotice])

  const handleDisconnectToBuiltin = useCallback(async () => {
    await window.plcDesktop?.sidecar.stop().catch(() => {})
    await simClientRef.current?.disconnectExternalPlc(true)
    updateActiveProject((prev) => ({ ...prev, driver: 'BUILTIN_IEC' }))
    setNotice({
      severity: 'ok',
      code: 'switched_to_builtin_plc',
      message: '已安全断开外部 PLC 并切回内置 IEC 61131-3 教学软 PLC（开放 1x/2x/5x 加速）。',
    })
  }, [updateActiveProject, setNotice])

  const handleUpdateIoMappings = useCallback(
    async (entries: readonly IoMappingEntry[]) => {
      const res = await simClientRef.current?.setAutomationIoMappings(entries)
      if (res && !res.ok) {
        setNotice({ severity: 'error', code: 'io_readonly_mode', message: res.error ?? '当前模式禁止编辑 I/O 表。' })
        return
      }
      updateActiveProject((prev) => ({ ...prev, ioMappings: [...entries] }))
    },
    [updateActiveProject, setNotice],
  )

  const handleChangeWiringMode = useCallback(
    async (mode: WiringMode) => {
      await simClientRef.current?.syncCabinetWiringTopology(
        activeProject.wires,
        activeProject.components,
      )
      await simClientRef.current?.setAutomationWiringMode(mode)
      updateActiveProject((prev) => ({ ...prev, wiringMode: mode }))
      setNotice({
        severity: 'ok',
        code: 'wiring_mode_changed',
        message:
          mode === 'FULL_CABINET_WIRING'
            ? '已切换至 FULL_CABINET_WIRING 模式：2D I/O 表锁定只读，内核路由实时跟随 3D 控制柜导线网表重建。'
            : '已切换至 SOFT_IO_MAPPING 模式：可在 2D I/O 映射表自由改绑 PLC 地址。',
      })
    },
    [activeProject.wires, activeProject.components, updateActiveProject, setNotice],
  )

  const handleChangeHmiProject = useCallback(
    (next: HmiProjectData) => {
      updateActiveProject((prev) => ({ ...prev, hmiProject: next }))
      // Push updated user HMI register addresses to an already-connected external PLC Sidecar
      if (activeProject.driver !== 'BUILTIN_IEC') {
        const sceneDef = getBenchmarkSceneDefinition(activeProject.sceneId)
        const prof = resolveDriverIoProfile(activeProject.driver)
        const hmiBindings = buildEffectiveSidecarHmiBindings(next, sceneDef, prof.brand)
        void simClientRef.current?.reconfigureExternalPlcSession(hmiBindings)
      }
    },
    [activeProject.driver, activeProject.sceneId, updateActiveProject],
  )

  const handleSwitchLab = useCallback(
    async (sceneId: string, includeWires: boolean) => {
      const built = buildProjectFromStandardLab(sceneId, { includeReferenceWires: includeWires })
      const nextNonce = useWorkbenchStore.getState().projectSessionNonce + 1
      loadedProjectSignatureRef.current = `${nextNonce}:${built.project.projectId}:${built.project.sceneId}`
      loadProject(built.project, null)
      setWireStartTerm(null)
      setRedProbeKey(null)
      setBlackProbeKey(null)
      setVoltageProbeKey(null)
      await simClientRef.current?.loadCircuit({
        ...built.circuitInit,
        constructionMode,
      })
      setNotice({
        severity: 'ok',
        code: 'lab_switched',
        message: includeWires
          ? `已加载实训「${built.project.name}」标准参考接线。`
          : `已清空导线，可在「${built.project.name}」开展自主装调接线。`,
      })
    },
    [constructionMode, loadProject, setNotice],
  )

  const handleSetMotorBridge = useCallback(
    async (motorId: string, bridge: MotorBridgeMode) => {
      const res = await simClientRef.current?.setMotorBridge(motorId, bridge)
      if (!res) return
      if (!res.ok) {
        setNotice({ severity: 'error', code: res.code, message: res.message })
        return
      }
      updateActiveProject((prev) => ({
        ...prev,
        components: syncComponentBridgeAndParams(prev.components, motorId, { motorBridge: bridge }),
      }))
      setNotice({
        severity: 'ok',
        code: 'motor_bridge_updated',
        message: `电机 ${motorId.toUpperCase()} 接线盒连片已切换为「${bridge === 'Y' ? '星形 Y' : bridge === 'DELTA' ? '三角形 △' : '无连片'}」。`,
      })
    },
    [updateActiveProject, setNotice],
  )

  const handleRemoveComponent = useCallback(
    async (componentId: string) => {
      const res = await simClientRef.current?.removeComponent(componentId)
      if (!res) return
      if (!res.ok) {
        setNotice({ severity: 'error', code: res.code, message: res.message })
        return
      }
      updateActiveProject((prev) => ({
        ...prev,
        components: prev.components.filter((c) => c.id !== componentId),
      }))
      setNotice({ severity: 'ok', code: 'component_removed', message: `已从导轨卸下元器件 ${componentId}` })
    },
    [updateActiveProject, setNotice],
  )

  const handleExportEncryptedExam = useCallback(
    async (examProject: PlcProject) => {
      const api = window.plcDesktop?.project
      if (api) {
        const res = await api.save(examProject)
        if (res.saved) {
          setNotice({
            severity: 'ok',
            code: 'exam_exported',
            message: `加密考核工程已导出至 ${res.filePath}（明文故障表已清零）`,
          })
        } else if (res.error) {
          setNotice({ severity: 'error', code: 'exam_export_failed', message: res.error })
        }
        return
      }
      // Browser preview fallback: download encrypted .plcproj JSON directly
      const blob = new Blob([JSON.stringify(examProject, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${examProject.sceneId.toLowerCase()}-exam.plcproj`
      a.click()
      URL.revokeObjectURL(url)
      setNotice({
        severity: 'ok',
        code: 'exam_exported_browser',
        message: '已生成加密考核 .plcproj 文件（明文 faults 已清零，答案受 PBKDF2+AES-256-GCM 保护）。',
      })
    },
    [setNotice],
  )

  const handleToggleCameraMode = (): void => {
    const vp = viewportRef.current
    if (!vp) return
    if (cameraState.mode === 'fps') {
      vp.enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
    } else {
      vp.exitWorkstationFocus()
    }
  }

  const handleStartRecording = async (): Promise<void> => {
    try {
      await recorderRef.current?.start({
        projectName: activeProject.name,
        preset: recordingPreset,
        micEnabled,
      })
    } catch (err) {
      setNotice({
        severity: 'error',
        code: 'recording_start_failed',
        message: `无法启动录屏：${err instanceof Error ? err.message : String(err)}`,
      })
      setRecordingStatus('idle')
    }
  }

  const handleStagePointerDown = (evt: React.PointerEvent<HTMLDivElement>): void => {
    if (!clickRippleEnabled || recordingStatus !== 'recording') return
    const rect = evt.currentTarget.getBoundingClientRect()
    const id = rippleIdRef.current++
    const x = evt.clientX - rect.left
    const y = evt.clientY - rect.top
    setRipples((prev) => [...prev.slice(-6), { id, x, y }])
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id))
    }, 450)
  }

  const isRecordingActive = recordingStatus === 'recording' || recordingStatus === 'paused'
  const isFinalizing = recordingStatus === 'finalizing'
  const qf1State = simSnap ? Object.values(simSnap.breakers)[0] : null

  return (
    <div className="workbench-root">
      <header className="titlebar">
        <div className="tb-group">
          <button
            type="button"
            className="tb-btn"
            onClick={returnToLauncher}
            disabled={isRecordingActive || isFinalizing}
            title="返回实训大厅"
          >
            <IconBack />
            大厅
          </button>

          <span className="tb-divider" />

          <div className="tb-project" title={`${activeProject.sceneId} · ${activeProject.name}`}>
            <span className="tb-code mono">{activeProject.sceneId}</span>
            <span className="tb-project-name">{activeProject.name}</span>
          </div>

          <span className="tb-divider" />

          <button
            type="button"
            className="tb-btn"
            onClick={() => void onOpenProjectFile()}
            title="打开本地实训工程"
          >
            <IconFolder />
            打开
          </button>
          <button
            type="button"
            className="tb-btn"
            onClick={() => void onSaveProjectFile()}
            title="保存当前实训工程"
          >
            <IconSave />
            保存
          </button>

          <span className="tb-divider" />

          <button
            type="button"
            className={`tb-btn ${cameraState.mode === 'focus' ? 'tb-btn-warn' : ''}`}
            onClick={handleToggleCameraMode}
          >
            <IconCamera />
            {cameraState.mode === 'fps' ? '工位聚焦' : '退回漫游 (Esc)'}
          </button>
        </div>

        <div className="tb-group">
          {qf1State && (
            <button
              type="button"
              className={`tb-btn ${qf1State.closed ? 'tb-btn-warn' : ''}`}
              onClick={() => void simClientRef.current?.setBreakerClosed(qf1State.id, !qf1State.closed)}
              title="主断路器总闸控制"
            >
              <span
                className="status-dot"
                style={{
                  background: qf1State.tripped
                    ? 'var(--signal-err)'
                    : qf1State.closed
                      ? 'var(--signal-ok)'
                      : 'var(--chrome-bar-muted)',
                }}
              />
              <span className="mono">
                {qf1State.id.toUpperCase()} {qf1State.tripped ? '脱扣' : qf1State.closed ? '合闸' : '分闸'}
              </span>
            </button>
          )}

          {isBenchmarkAutomationSceneId(activeProject.sceneId) && (
            <button
              type="button"
              className="tb-btn"
              onClick={() => setHmiModalOpen(true)}
              title="打开内置 800×480 虚拟工业触摸屏"
            >
              <IconCpu />
              HMI 屏
            </button>
          )}

          <button
            type="button"
            className={`tb-btn ${
              simSnap?.plcBridge.state === 'BridgeReady'
                ? 'tb-btn-warn'
                : ''
            }`}
            onClick={() => openDrawerTab('plc')}
            title="外部 PLC 通讯中心、自由 I/O 与 UPI 实时遥测"
          >
            <span
              className="status-dot"
              style={{
                background:
                  simSnap?.plcBridge.state === 'DisconnectedFrozen'
                    ? 'var(--signal-err)'
                    : simSnap?.plcBridge.state === 'BridgeReady'
                      ? 'var(--signal-warn)'
                      : simSnap?.plcBridge.state === 'PlcRunSynced' ||
                          simSnap?.automation?.builtinPlcRunning
                        ? 'var(--signal-ok)'
                        : 'var(--chrome-bar-muted)',
              }}
            />
            <span className="mono">
              {simSnap?.plcBridge.driver && simSnap.plcBridge.driver !== 'BUILTIN_IEC'
                ? simSnap.plcBridge.state === 'PlcRunSynced'
                  ? `RUN ${(simSnap.plcBridge.lastRttUs / 1000).toFixed(0)}ms`
                  : simSnap.plcBridge.state === 'BridgeReady'
                    ? '待 RUN'
                    : simSnap.plcBridge.state === 'DisconnectedFrozen'
                      ? '急停冻结'
                      : '未连接'
                : simSnap?.automation?.builtinPlcRunning
                  ? '软PLC RUN'
                  : '未连接'}
            </span>
          </button>

          <span className="tb-divider" />

          {!isRecordingActive && !isFinalizing ? (
            <>
              <select
                aria-label="录屏分辨率档位"
                className="tb-select mono"
                value={recordingPreset}
                onChange={(e) => setRecordingPreset(e.target.value as RecordingPreset)}
              >
                <option value="1080p30">1080p·30</option>
                <option value="720p24">720p·24</option>
              </select>
              <button
                type="button"
                className={`tb-btn tb-btn-icon ${micEnabled ? 'tb-btn-warn' : ''}`}
                onClick={toggleMic}
                title={micEnabled ? '麦克风已开启，点击静音' : '麦克风静音，点击开启语音混流'}
                aria-label="切换录屏麦克风"
              >
                <IconMic />
              </button>
              <button
                type="button"
                className="tb-btn"
                onClick={() => void handleStartRecording()}
                title="开始流式本地录屏"
              >
                <span className="rec-dot-idle" />
                录屏
              </button>
            </>
          ) : (
            <>
              <div
                className={`rec-live-pill mono ${
                  recordingStatus === 'paused' ? 'rec-live-pill-paused' : ''
                }`}
                aria-live="polite"
              >
                <span
                  className="status-dot"
                  style={{
                    background: recordingStatus === 'paused' ? 'var(--signal-warn)' : '#ffffff',
                  }}
                />
                <span>
                  {isFinalizing ? '修头中...' : `REC ${formatDurationClock(recordingElapsedMs)}`}
                </span>
              </div>
              <button
                type="button"
                className="tb-btn tb-btn-icon"
                disabled={isFinalizing}
                title={recordingStatus === 'paused' ? '继续录屏' : '暂停录屏'}
                aria-label={recordingStatus === 'paused' ? '继续录屏' : '暂停录屏'}
                onClick={() =>
                  recordingStatus === 'paused'
                    ? recorderRef.current?.resume()
                    : recorderRef.current?.pause()
                }
              >
                {recordingStatus === 'paused' ? <IconPlay /> : <IconPause />}
              </button>
              <button
                type="button"
                className="tb-btn tb-btn-accent"
                disabled={isFinalizing}
                onClick={() => void recorderRef.current?.stopAndSave('completed')}
              >
                <IconStop />
                停止保存
              </button>
            </>
          )}

          <span className="tb-divider" />

          <button
            type="button"
            className="tb-btn tb-btn-icon"
            onClick={toggleTheme}
            title={theme === 'light' ? '切换暗色实训主题' : '切换浅色投影主题'}
            aria-label="切换明暗主题"
          >
            {theme === 'light' ? <IconSun /> : <IconMoon />}
          </button>

          <button
            type="button"
            className={`tb-btn tb-btn-icon ${drawerOpen ? 'tb-btn-active' : ''}`}
            onClick={() => {
              autoRecededRef.current = false
              toggleDrawer()
            }}
            title="展开或收起右侧检查面板"
            aria-label="切换右侧检查面板"
          >
            <IconPanel />
          </button>
        </div>
      </header>

      <div className="workbench-main">
        <section
          className="workbench-stage"
          data-testid="workbench-stage"
          aria-label="三维实训视口"
          onPointerDown={handleStagePointerDown}
        >
          {notice && (
            <div className={`stage-banner stage-banner-${notice.severity}`} role="status">
              <span>{notice.message}</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setNotice(null)}
                aria-label="关闭提示"
              >
                <IconClose />
              </button>
            </div>
          )}

          {!webglReady && (
            <div
              className="stage-banner stage-banner-partial"
              style={{ top: notice ? '52px' : '10px' }}
            >
              当前未启用 WebGL 硬件上下文（无头预览模式）。
            </div>
          )}

          <div ref={stageHostRef} className="stage-canvas-host" />

          {ripples.map((r) => (
            <span
              key={r.id}
              className="click-ripple"
              style={{ left: `${r.x}px`, top: `${r.y}px` }}
            />
          ))}

          {!drawerOpen && (
            <nav className="edge-drawer-rail" aria-label="右侧面板快捷栏">
              {DRAWER_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="edge-rail-btn"
                  onClick={() => {
                    autoRecededRef.current = false
                    openDrawerTab(t.id)
                  }}
                >
                  {renderRailIcon(t.id)}
                  <span>{t.label}</span>
                </button>
              ))}
            </nav>
          )}

          <aside
            className={`workbench-drawer ${drawerOpen ? '' : 'workbench-drawer-hidden'}`}
            aria-label="实训工具与检查面板"
            aria-hidden={!drawerOpen}
          >
            <div className="drawer-tabbar">
              <div className="drawer-tabs" role="tablist" aria-label="检查面板页签">
                {DRAWER_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    className="dtab"
                    aria-selected={drawerTab === t.id}
                    onClick={() => openDrawerTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="drawer-close-btn"
                onClick={() => {
                  autoRecededRef.current = false
                  setDrawerOpen(false)
                }}
                aria-label="收起检查面板"
                title="收起面板"
              >
                <IconClose />
              </button>
            </div>

            <div className="drawer-body">
              <WorkbenchInspectorTabs
                drawerTab={drawerTab}
                activeProject={activeProject}
                activeFilePath={activeFilePath}
                simSnap={simSnap}
                terminals={terminals}
                focusedAnchor={focusedAnchor}
                activeTool={activeTool}
                constructionMode={constructionMode}
                meterRange={meterRange}
                meterReading={meterReading}
                redProbeKey={redProbeKey}
                blackProbeKey={blackProbeKey}
                probePinned={probePinned}
                voltageProbeKey={voltageProbeKey}
                voltageProbeLit={voltageProbeLit}
                clampWireId={clampWireId}
                clampAmps={clampAmps}
                tachoMotorId={tachoMotorId}
                tachoRpm={tachoRpm}
                pendingMountDevice={pendingMountDevice}
                motorBoxOpenIds={motorBoxOpenIds}
                recordingBytes={recordingBytes}
                clickRippleEnabled={clickRippleEnabled}
                onToggleClickRipple={toggleClickRipple}
                onSwitchLab={(id, inc) => void handleSwitchLab(id, inc)}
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
                onSetTimerConfig={(id, patch) => {
                  void simClientRef.current?.setTimerConfig(id, patch)
                  updateActiveProject((prev) => ({
                    ...prev,
                    components: syncComponentBridgeAndParams(prev.components, id, {
                      paramsPatch: {
                        ...(patch.mode ? { timerMode: patch.mode } : {}),
                        ...(patch.delaySeconds !== undefined
                          ? { timerDelaySeconds: patch.delaySeconds }
                          : {}),
                      },
                    }),
                  }))
                }}
                onSetThermalConfig={(id, patch) => {
                  void simClientRef.current?.setThermalRelayConfig(id, patch)
                  updateActiveProject((prev) => ({
                    ...prev,
                    components: syncComponentBridgeAndParams(prev.components, id, {
                      paramsPatch: {
                        ...(patch.ratedCurrentAmps !== undefined
                          ? { ratedCurrentAmps: patch.ratedCurrentAmps }
                          : {}),
                        ...(patch.resetMode ? { thermalResetMode: patch.resetMode } : {}),
                      },
                    }),
                  }))
                }}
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
                  if (item && cameraState.mode !== 'focus') {
                    viewportRef.current?.enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
                  }
                }}
                onQuickAutoMount={(item) => void handleQuickAutoMount(item)}
                onRemoveComponent={(id) => void handleRemoveComponent(id)}
                onTerminalClick={(item: KeyboardFocusItem) => {
                  if (item.terminalId) {
                    void handleTerminalAction(item.componentId, item.terminalId, item.label)
                  }
                }}
                onWireClick={(wId) => void handleWireAction(wId)}
                onWireHover={(wId) => viewportRef.current?.setHighlightedWire(wId)}
                onSetMeterRange={setMeterRange}
                onSetRedProbe={setRedProbeKey}
                onSetBlackProbe={setBlackProbeKey}
                onToggleProbePinned={() => setProbePinned((v) => !v)}
                onResetMultimeterFuse={() => {
                  void simClientRef.current?.resetMultimeterFuse()
                  setMeterReading(null)
                  setNotice({
                    severity: 'ok',
                    code: 'meter_fuse_replaced',
                    message: '已更换万用表熔断器，电阻与通断档恢复可用。',
                  })
                }}
                onSelectClampWire={setClampWireId}
                onSelectTachoMotor={setTachoMotorId}
                onVoltageTestTerminal={(key) => {
                  const sep = key.indexOf(':')
                  if (sep > 0) {
                    void simClientRef.current?.testVoltageProbe(key).then((lit) => {
                      setVoltageProbeKey(key)
                      setVoltageProbeLit(lit)
                    })
                  }
                }}
                onInjectRandomFault={() => {
                  void simClientRef.current?.injectRandomPracticeFault().then((res) => {
                    setNotice({
                      severity: res.faultCount > 0 ? 'partial' : 'error',
                      code: 'practice_fault_injected',
                      message: res.hint,
                    })
                  })
                }}
                onUnlockEncryptedExam={async (passphrase) => {
                  if (!activeProject.encryptedFaults) return
                  const devices = mountedComponentsToDeviceSpecs(activeProject.components)
                  const res = await simClientRef.current?.loadEncryptedExamBundle(
                    {
                      devices,
                      wires: activeProject.wires,
                      constructionMode,
                    },
                    activeProject.encryptedFaults,
                    passphrase,
                  )
                  if (!res) return
                  if (res.ok) {
                    setNotice({
                      severity: 'ok',
                      code: 'exam_unlocked',
                      message: `考核故障包已解锁并注入 ${res.faultCount} 处隐藏故障，开始排查！`,
                    })
                  } else {
                    setNotice({ severity: 'error', code: 'exam_unlock_failed', message: res.message })
                  }
                }}
                onRepairFaultTarget={async (targetId) => {
                  const res = await simClientRef.current?.repairFaultTarget(targetId)
                  if (!res) return
                  if (!res.ok) {
                    setNotice({ severity: 'error', code: res.code, message: res.message })
                    return
                  }
                  if (res.value.repairedCount > 0) {
                    setNotice({
                      severity: 'ok',
                      code: 'fault_repaired',
                      message: `已完成目标 ${targetId} 断电修复，请合闸并使用万用表复测验证后提交工单。`,
                    })
                  } else if (res.value.misreplacedHealthy) {
                    setNotice({
                      severity: 'partial',
                      code: 'healthy_target_replaced',
                      message: `已完成目标 ${targetId} 更换（内核已记录本次操作，请确认故障判断）。`,
                    })
                  }
                }}
                onSubmitTroubleshootingTicket={async (
                  diags: readonly TroubleshootingDiagnosisItem[],
                ): Promise<TroubleshootingScoreReport> => {
                  const report = await simClientRef.current!.submitTroubleshootingTicket(diags)
                  setNotice({
                    severity: report.passed ? 'ok' : 'partial',
                    code: 'troubleshooting_graded',
                    message: `工单已评分：${report.score} 分（命中 ${report.hitCount}/${report.totalFaults}，${report.passed ? '考核通过' : '未达标'}）`,
                  })
                  return report
                }}
                onExportEncryptedExam={handleExportEncryptedExam}
                onOpenPedia={(id) => openPedia(id)}
                onNotice={setNotice}
                plcConfig={effectivePlcConfig}
                onUpdatePlcConfig={handleUpdatePlcConfig}
                onSelectDriver={handleSelectDriver}
                onSwitchAutomationScene={(id) => void handleSwitchAutomationScene(id)}
                onConnectSidecar={handleConnectSidecar}
                onConnectMockExternal={handleConnectMockExternal}
                onToggleMockCpuRun={async (running) => {
                  const evt = await simClientRef.current?.setMockPlcCpuRunning(running)
                  if (evt) {
                    setNotice({
                      severity: running ? 'ok' : 'partial',
                      code: evt.code,
                      message: running
                        ? 'Mock PLC CPU 已切至 RUN（PlcRunSynced），开始 20ms 双向周期同步。'
                        : 'Mock PLC CPU 已切至 STOP（BridgeReady），输出安全清零待命。',
                    })
                  }
                }}
                onSimulateExternalCrash={async () => {
                  await simClientRef.current?.simulateMockPlcCrash()
                  setNotice({
                    severity: 'error',
                    code: 'watchdog_timeout_frozen',
                    message: '已触发外部 PLC 断线看门狗急停（DisconnectedFrozen），全部 DO/AO 输出已清零！',
                  })
                }}
                onDisconnectToBuiltin={handleDisconnectToBuiltin}
                onToggleBuiltinRun={(running) =>
                  void simClientRef.current?.setBuiltinPlcRunning(running)
                }
                onResetAutomationScene={() => void simClientRef.current?.resetAutomationScene()}
                onSetSimSpeed={(sp: SimSpeedMultiplier) => {
                  void simClientRef.current?.setSimSpeed(sp)
                }}
                onSetOperatorControl={(id, val) =>
                  void simClientRef.current?.setAutomationOperatorControl(id, val)
                }
                onApplyRecommendedTemplate={(brand, prof, area) =>
                  void handleApplyRecommendedTemplate(brand, prof, area)
                }
                onOpenIoModal={() => setIoModalOpen(true)}
                onOpenHmiModal={() => setHmiModalOpen(true)}
              />
            </div>
          </aside>

          <div className="stage-bottom-bar">
            <div className="stage-tool-dock" role="toolbar" aria-label="电工实训工具栏">
              {TOOL_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="dock-tool-btn"
                  aria-pressed={activeTool === item.id}
                  title={item.title}
                  onClick={() => {
                    setActiveTool(item.id)
                    if (item.id !== 'wire') setWireStartTerm(null)
                  }}
                >
                  {renderToolIcon(item.id)}
                  <span>{item.label}</span>
                </button>
              ))}

              <span className="surface-divider" />

              <div className="wire-swatch-group" role="group" aria-label="国标相线色标">
                {WIRE_PHASES.map((ph) => (
                  <button
                    key={ph.code}
                    type="button"
                    className="wire-swatch-btn"
                    aria-pressed={wirePhase === ph.code}
                    aria-label={ph.label}
                    title={ph.label}
                    onClick={() => {
                      setWirePhase(ph.code)
                      setActiveTool('wire')
                    }}
                  >
                    <span className={`phase-swatch ${ph.className}`} />
                  </button>
                ))}
              </div>

              <select
                aria-label="导线线径"
                className="dock-mini-select mono"
                value={wireCrossSectionMm2}
                onChange={(e) =>
                  setWireCrossSectionMm2(Number(e.target.value) as WireCrossSectionMm2)
                }
              >
                {CROSS_SECTIONS.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}mm²
                  </option>
                ))}
              </select>

              <select
                aria-label="冷压端子规格"
                className="dock-mini-select"
                value={wireFerrule}
                onChange={(e) => setWireFerrule(e.target.value as WireFerrule)}
              >
                <option value="PIN">针形</option>
                <option value="FORK_U">U型</option>
                <option value="BARE">裸线</option>
              </select>

              {activeTool === 'wire' && (
                <input
                  type="text"
                  maxLength={12}
                  aria-label="号码管编号"
                  className="dock-label-input mono"
                  placeholder="号管"
                  value={wireLabelTube}
                  onChange={(e) => setWireLabelTube(e.target.value)}
                />
              )}

              <span className="surface-divider" />

              <button
                type="button"
                className="dock-mode-btn"
                aria-pressed={constructionMode === 'strict'}
                onClick={() => void handleToggleConstructionMode()}
                title="切换规范施工档或高效联调档"
              >
                {constructionMode === 'strict' ? '规范施工' : '高效联调'}
              </button>
            </div>

            <div className="stage-cam-hud" aria-live="polite">
              <span className="hud-mode-strong">
                {cameraState.mode === 'fps' ? '漫游' : '工位聚焦'}
              </span>
              <span className="surface-divider" />
              <span className="mono">
                X {cameraState.position[0].toFixed(2)} · Y {cameraState.position[1].toFixed(2)} · Z{' '}
                {cameraState.position[2].toFixed(2)}
              </span>
              {wireStartTerm ? (
                <>
                  <span className="surface-divider" />
                  <span className="hud-focus-pill mono">起点 {wireStartTerm.label} → 选终点</span>
                </>
              ) : cameraState.mode === 'focus' && focusedAnchor ? (
                <>
                  <span className="surface-divider" />
                  <span className="hud-focus-pill mono">
                    {focusedAnchor.label}
                    {pendingWireStart ? ` ← ${pendingWireStart.label}` : ''}
                  </span>
                </>
              ) : (
                <span className="hud-coords-extra">
                  <span className="surface-divider" style={{ marginRight: '8px' }} />
                  {cameraState.mode === 'fps' ? 'WASD 移动 · 点击聚焦' : '点击 3D 端子作业 · Esc 退回'}
                </span>
              )}
            </div>
          </div>
        </section>
      </div>

      <IoMappingModal
        open={ioModalOpen}
        activeProject={activeProject}
        automation={simSnap?.automation ?? null}
        onClose={() => setIoModalOpen(false)}
        onChangeWiringMode={(m) => void handleChangeWiringMode(m)}
        onUpdateMappings={(entries) => void handleUpdateIoMappings(entries)}
        onApplyTemplate={(b, p, area) => void handleApplyRecommendedTemplate(b, p, area)}
        onSetForceDigital={(pid, en, val) =>
          void simClientRef.current?.setPortForceDigital(pid, en, val)
        }
        onSetForceAnalog={(pid, en, raw) =>
          void simClientRef.current?.setPortForceAnalog(pid, en, raw)
        }
        onNotice={(msg, severity = 'ok') =>
          setNotice({ severity, code: 'io_mapping_notice', message: msg })
        }
      />

      <HmiWorkbenchModal
        open={hmiModalOpen}
        activeProject={activeProject}
        automation={simSnap?.automation ?? null}
        onClose={() => setHmiModalOpen(false)}
        onChangeHmiProject={handleChangeHmiProject}
        onWriteRegister={(reg, val) => void simClientRef.current?.setHmiRegister(reg, val)}
      />
    </div>
  )
}
