import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import type {
  IoMappingEntry,
  PlcBrand,
  PlcProgramMode,
  PlcTargetProfile,
  SceneSignalPort,
} from '@plc-sim/core'
import {
  addRung,
  declareInstance,
  freshInstanceName,
  insertItem,
  insertRungs,
  isBranch,
  moveRung,
  newItem,
  readLadder,
  removeSelected,
  selKind,
  setComment,
  updateLeaf,
  writeLadder,
  type DropSlot,
  type LadderSel,
  type NewItem,
  type Rung,
  type RungElement,
  type RungItem,
  type TagValue,
} from '@plc-sim/plc-runtime'
import {
  DEMO_LADDER_PROGRAMS,
  compileAndDiagnoseLadder,
  deriveGuidedLadderSource,
  extractDeclaredVarTypes,
  getBenchmarkSceneDefinition,
  type BenchmarkAutomationSceneId,
  type LadderCompileResult,
  type LadderDiagnosticEntry,
  type LadderSelfCheckResult,
} from '@plc-sim/sim-worker'
import {
  PLC_EDITOR_UNAVAILABLE_REASON,
  buildAutonomousStarterSourceFromPorts,
  findGuidedBlankSpec,
  getGuidedLadderBlanks,
  isPlcEditorOpenScene,
} from '@plc-sim/training-packs'
import { restoreGuidedSource } from '@/labs/guided-migration'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  ExternalLink,
  GitBranch,
  GitMerge,
  Loader2,
  Play,
  Redo2,
  RotateCcw,
  Save,
  ShieldAlert,
  Square,
  Undo2,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  WORKBENCH_HOTKEY_MAP,
  useLadderHotkeyScope,
  useModalHotkeyIsolation,
  useScopedHotkey,
} from '@/lib/hotkeys'
import { notify } from '@/lib/notify'
import { cn } from '@/lib/utils'
import {
  clearLadderSessionDraft,
  ensureLadderHistorySession,
  getLadderHistoryCounts,
  getLadderSelfCheckPassedSource,
  getLadderSessionDraft,
  normalizeLadderSourceForCompare,
  pushLadderHistorySource,
  redoLadderHistory,
  resetLadderHistory,
  setLadderSelfCheckPassedSource,
  setLadderSessionDraft,
  undoLadderHistory,
} from '@/store/ladder-history'
import type { PlcCodingGuidanceStatus } from '@/guidance/guidance-engine'
import { useSimTelemetryStore } from '@/store/sim-telemetry-store'
import { LadderCanvas } from './LadderCanvas'
import { LadderVariableTable } from './LadderVariableTable'
import {
  LADDER_PALETTE_GROUPS,
  buildLadderVariableTable,
  closeParallelBranchOnSelection,
  computeLadderWatchSignature,
  declareLocalVariableWithComment,
  evaluateLadderPowerFlow,
  isLadderSourceSyncedWithRunning,
  openParallelBranchOnSelection,
  type LadderDisplayFormat,
  type LadderPaletteItemSpec,
  type LadderPowerFlowSnapshot,
} from './ladder-model'

export type LadderEditorStatus = 'empty' | 'editing' | 'compiled' | 'error'

export interface LadderEditorViewProps {
  readonly inactive?: boolean
  readonly onInitialHeight?: (height: number) => void
  readonly sceneId: BenchmarkAutomationSceneId
  readonly mode: PlcProgramMode
  /** Stable session scope key (e.g. `${projectId}:${sessionNonce}`) so drafts survive dock collapse without leaking across projects. */
  readonly draftScopeKey?: string
  readonly brand: PlcBrand
  readonly targetProfile: PlcTargetProfile
  readonly ports: readonly SceneSignalPort[]
  readonly ioMappings: readonly IoMappingEntry[]
  readonly savedProgramSource?: string | null
  readonly guidedBackup?: string
  /** Mode tag of `savedProgramSource` when known; mismatched saved sources are ignored. */
  readonly savedProgramMode?: PlcProgramMode | null
  /** Normalized ladder source version explicitly downloaded & run by the student for `mode`. */
  readonly savedDownloadedSource?: string | null
  /** Normalized ladder source version that passed automated self-check for `mode`. */
  readonly savedSelfCheckPassedSource?: string | null
  readonly externalPlcActive: boolean
  readonly builtinPlcRunning: boolean
  readonly popoutOpen?: boolean
  readonly hidePopoutButton?: boolean
  /** Optional custom compile debounce in ms (defaults to 500ms per spec). */
  readonly compileDebounceMs?: number
  /** Optional watch override (used by popout view & deterministic tests). */
  readonly watchOverride?: Readonly<Record<string, TagValue>> | null
  /** Optional explicit running state override for popout view. */
  readonly runningOverride?: boolean
  /** Optional downloaded PLC source override (used by popout view & tests to detect undownloaded edits). */
  readonly downloadedSourceOverride?: string | null
  // Callbacks
  readonly onChangeMode: (nextMode: PlcProgramMode) => void
  readonly onDirtyChange?: (dirty: boolean) => void
  readonly onDraftSourceChange?: (source: string, mode: PlcProgramMode) => void
  readonly onCodingStatusChange?: (status: PlcCodingGuidanceStatus) => void
  readonly onSaveProgramToProject: (mode: PlcProgramMode, source: string) => void
  readonly onCompileSource: (source: string) => Promise<LadderCompileResult>
  readonly onDownloadAndRun: (source: string) => Promise<{ readonly ok: boolean; readonly error?: string }>
  readonly onStopBuiltinPlc: () => void
  readonly onResetScene: () => void
  readonly onRestoreDemoProgram: () => void
  readonly onRunSelfCheck: (source: string) => Promise<LadderSelfCheckResult>
  readonly onSelfCheckResult?: (
    source: string,
    mode: PlcProgramMode,
    result: LadderSelfCheckResult,
  ) => void
  readonly onSwitchToBuiltinPlc: () => void
  readonly onOpenPopout?: () => void
}

function PaletteDraggableButton(props: {
  readonly spec: LadderPaletteItemSpec
  readonly disabled: boolean
  readonly onClickInsert: (item: NewItem) => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `ld-pal:${props.spec.id}`,
    disabled: props.disabled,
    data: { paletteItem: props.spec.item },
  })

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          ref={setNodeRef}
          {...listeners}
          {...attributes}
          className={cn('inline-flex', isDragging && 'opacity-50')}
        >
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={props.disabled}
            onClick={() => props.onClickInsert(props.spec.item)}
            data-testid={`ladder-pal-${props.spec.id}`}
            className="mono h-6 gap-1 rounded-sm px-1.5 text-[11px] font-semibold"
          >
            <span>{props.spec.symbolText}</span>
          </Button>
        </div>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="flex items-center gap-1.5 text-xs">
        <span>
          {props.spec.label}：{props.spec.description}
        </span>
        {props.spec.shortcut && <Kbd>{props.spec.shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

export function buildInitialSourceForMode(params: {
  readonly sceneId: BenchmarkAutomationSceneId
  readonly mode: PlcProgramMode
  readonly ports: readonly SceneSignalPort[]
  readonly savedProgramSource?: string | null
  readonly savedProgramMode?: PlcProgramMode | null
}): string {
  const demo = DEMO_LADDER_PROGRAMS[params.sceneId]
  if (params.mode === 'demo') {
    return demo
  }
  const modeMatches =
    params.savedProgramMode === undefined ||
    params.savedProgramMode === null ||
    params.savedProgramMode === params.mode
  if (modeMatches && params.savedProgramSource && params.savedProgramSource.includes('LADDER')) {
    if (params.mode === 'guided' && isPlcEditorOpenScene(params.sceneId)) {
      return restoreGuidedSource(params.sceneId, params.savedProgramSource).source
    } else {
      return params.savedProgramSource
    }
  }
  if (params.mode === 'guided' && isPlcEditorOpenScene(params.sceneId)) {
    const blanks = getGuidedLadderBlanks(params.sceneId)
    return deriveGuidedLadderSource(demo, blanks)
  }
  return buildAutonomousStarterSourceFromPorts(params.ports)
}

const EMPTY_POWER_FLOW: LadderPowerFlowSnapshot = {
  running: false,
  signature: 'off',
  byElementKey: new Map(),
  rungOutputFlow: [],
}

function countElementsInList(elements: readonly RungElement[]): number {
  let count = 0
  for (const el of elements) {
    if (isBranch(el)) {
      for (const path of el.paths) {
        count += countElementsInList(path)
      }
    } else {
      count += 1
    }
  }
  return count
}

function countRungInstructions(rungs: readonly Rung[]): number {
  let total = 0
  for (const r of rungs) {
    total += countElementsInList(r.elements)
  }
  return total
}

function resolveCompileStatusFromResult(
  res: LadderCompileResult,
  source: string,
): LadderEditorStatus {
  const instrCount =
    res.instructionCount ?? countRungInstructions(readLadder(source)[0]?.rungs ?? [])
  if (res.rungCount === 0 || instrCount === 0) return 'empty'
  return res.ok ? 'compiled' : 'error'
}

export function LadderEditorView(props: LadderEditorViewProps) {
  const {
    sceneId,
    mode,
    brand,
    targetProfile,
    ports,
    ioMappings,
    externalPlcActive,
    builtinPlcRunning,
    compileDebounceMs = 500,
  } = props

  const sceneOpenForCoding = isPlcEditorOpenScene(sceneId)
  const effectiveMode: PlcProgramMode = sceneOpenForCoding ? mode : 'demo'
  const isReadOnly = externalPlcActive || effectiveMode === 'demo'
  const isStructureEditable = !isReadOnly && effectiveMode === 'autonomous'

  // Draft preservation across bottom-dock collapse/expand, tab switches & external-PLC lock/unlock
  const draftScope = props.draftScopeKey ?? 'default'
  const sessionKey = `${draftScope}::${sceneId}:${effectiveMode}`
  const editorRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const thirdNetworkRef = useRef<HTMLDivElement>(null)
  const { onInitialHeight } = props
  useEffect(() => {
    if (!onInitialHeight) return
    const frame = requestAnimationFrame(() => {
      const editor = editorRef.current
      const canvas = canvasRef.current
      const network = thirdNetworkRef.current
      if (!editor || !canvas) return
      const bounds = canvas.getBoundingClientRect()
      const controlsHeight = editor.getBoundingClientRect().height - bounds.height
      const height = network
        ? controlsHeight + network.getBoundingClientRect().bottom - bounds.top + canvas.scrollTop + 6
        : 418
      onInitialHeight(height)
    })
    return () => cancelAnimationFrame(frame)
  }, [sessionKey, onInitialHeight])

  const initialDraft = effectiveMode === 'demo' ? undefined : getLadderSessionDraft(sessionKey)
  const [source, setSource] = useState<string>(
    () =>
      initialDraft?.source ??
      buildInitialSourceForMode({
        sceneId,
        mode: effectiveMode,
        ports,
        savedProgramSource: props.savedProgramSource,
        savedProgramMode: props.savedProgramMode,
      }),
  )
  const [sel, setSel] = useState<LadderSel | null>({ rung: 0, trail: [] })
  const [dirty, setDirty] = useState<boolean>(() => Boolean(initialDraft?.dirty))
  const [varTableCollapsed, setVarTableCollapsed] = useState(false)
  const [displayFormat, setDisplayFormat] = useState<LadderDisplayFormat>('name_addr')
  const [zoomPct, setZoomPct] = useState(100)
  const [onlineMonitorEnabled, setOnlineMonitorEnabled] = useState(true)
  const [copiedRung, setCopiedRung] = useState<Rung | null>(null)
  const [isDraggingPalette, setIsDraggingPalette] = useState(false)
  const [diagExpanded, setDiagExpanded] = useState(false)
  const [collapsedRungs, setCollapsedRungs] = useState<ReadonlySet<number>>(() => new Set())

  // Compile & self-check states
  const [compileStatus, setCompileStatus] = useState<LadderEditorStatus>(() => {
    const initRes = compileAndDiagnoseLadder(source)
    return resolveCompileStatusFromResult(initRes, source)
  })
  const [compileResult, setCompileResult] = useState<LadderCompileResult>(() =>
    compileAndDiagnoseLadder(source),
  )
  const [selfChecking, setSelfChecking] = useState(false)
  const [selfCheckResult, setSelfCheckResult] = useState<LadderSelfCheckResult | null>(null)
  const [selfCheckCardDismissed, setSelfCheckCardDismissed] = useState(false)
  const [selfCheckPassedSource, setSelfCheckPassedSource] = useState<string | null>(() =>
    effectiveMode === 'demo'
      ? null
      : (props.savedSelfCheckPassedSource ?? getLadderSelfCheckPassedSource(sessionKey)),
  )

  useEffect(() => {
    if (effectiveMode === 'demo') return
    if (props.savedSelfCheckPassedSource) {
      setSelfCheckPassedSource(props.savedSelfCheckPassedSource)
      setLadderSelfCheckPassedSource(sessionKey, props.savedSelfCheckPassedSource)
    } else if (props.savedSelfCheckPassedSource === '') {
      setSelfCheckPassedSource(null)
      setLadderSelfCheckPassedSource(sessionKey, null)
    }
  }, [effectiveMode, props.savedSelfCheckPassedSource, sessionKey])

  // AlertDialogs (unsaved mode switch & re-download while running)
  const [pendingModeSwitch, setPendingModeSwitch] = useState<PlcProgramMode | null>(null)
  const [confirmRedownloadOpen, setConfirmRedownloadOpen] = useState(false)
  const [backupOpen, setBackupOpen] = useState(false)

  // History counters for toolbar buttons
  const [historyCounts, setHistoryCounts] = useState({ undoCount: 0, redoCount: 0 })

  // Live online monitoring state (updated at <= 20Hz ONLY inside LadderEditorView with dirty check)
  const [sampledState, setSampledState] = useState<{
    readonly watch: Readonly<Record<string, TagValue>> | null
    readonly powerFlow: LadderPowerFlowSnapshot
  }>({ watch: null, powerFlow: EMPTY_POWER_FLOW })
  const lastPowerSigRef = useRef<string>('off')
  const lastWatchSigRef = useRef<string>('off')

  const compileSeqRef = useRef(0)
  const compileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const prevSessionKeyRef = useRef(sessionKey)
  const prevSavedSourceRef = useRef(props.savedProgramSource)

  // Activate isolated `ladder` hotkey scope while mounted
  useLadderHotkeyScope(!props.inactive)
  useModalHotkeyIsolation(pendingModeSwitch !== null || confirmRedownloadOpen || backupOpen)

  // Re-initialize source when scene or mode changes (or a loaded .plcproj provides a new savedProgramSource)
  useEffect(() => {
    const sessionChanged = prevSessionKeyRef.current !== sessionKey
    const savedChanged = prevSavedSourceRef.current !== props.savedProgramSource
    if (!sessionChanged && !savedChanged) return
    prevSessionKeyRef.current = sessionKey
    prevSavedSourceRef.current = props.savedProgramSource

    const cachedDraft =
      effectiveMode === 'demo' ? undefined : getLadderSessionDraft(sessionKey)
    const nextSource =
      cachedDraft && (sessionChanged || cachedDraft.dirty)
        ? cachedDraft.source
        : buildInitialSourceForMode({
            sceneId,
            mode: effectiveMode,
            ports,
            savedProgramSource: props.savedProgramSource,
            savedProgramMode: props.savedProgramMode,
          })
    const nextDirty = Boolean(cachedDraft && (sessionChanged || cachedDraft.dirty) && cachedDraft.dirty)

    setSource(nextSource)
    if (sessionChanged) {
      setCollapsedRungs(new Set())
      setDiagExpanded(false)
    }
    setSel({ rung: 0, trail: [] })
    setDirty(nextDirty)
    props.onDirtyChange?.(nextDirty)
    setSelfCheckResult(null)
    setSelfCheckCardDismissed(false)
    const persistedPassed =
      effectiveMode === 'demo'
        ? null
        : (props.savedSelfCheckPassedSource || getLadderSelfCheckPassedSource(sessionKey))
    setSelfCheckPassedSource(
      persistedPassed && persistedPassed === normalizeLadderSourceForCompare(nextSource)
        ? persistedPassed
        : null,
    )
    ensureLadderHistorySession(sessionKey, nextSource)
    setHistoryCounts(getLadderHistoryCounts())

    const res = compileAndDiagnoseLadder(nextSource)
    setCompileResult(res)
    setCompileStatus(resolveCompileStatusFromResult(res, nextSource))
    props.onDraftSourceChange?.(nextSource, effectiveMode)
  }, [sessionKey, sceneId, effectiveMode, ports, props.savedProgramSource, props.savedProgramMode])

  // Preserve or initialize zundo history on mount & sync dirty/draft back to parent shell
  useEffect(() => {
    ensureLadderHistorySession(sessionKey, source)
    setHistoryCounts(getLadderHistoryCounts())
    props.onDirtyChange?.(dirty)
    props.onDraftSourceChange?.(source, effectiveMode)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Parse ladder rungs & variable types from current source
  const parsedRoutine = useMemo(() => {
    const routines = readLadder(source)
    return routines[0] ?? null
  }, [source])

  const rungs = useMemo<readonly Rung[]>(
    () => parsedRoutine?.rungs ?? [],
    [parsedRoutine],
  )

  const varTypes = useMemo(() => extractDeclaredVarTypes(source), [source])

  const sceneHmiMeta = useMemo(() => {
    const def = getBenchmarkSceneDefinition(sceneId)
    const symbolRegs: Record<string, number> = {}
    for (const [sym, entry] of Object.entries(def?.demoStInputMap ?? {})) {
      if (entry.kind === 'HMI') symbolRegs[sym] = entry.regIndex
    }
    for (const [sym, entry] of Object.entries(def?.demoStOutputMap ?? {})) {
      if (entry.kind === 'HMI') symbolRegs[sym] = entry.regIndex
    }
    return {
      hmiBindings: def?.hmiBindings,
      hmiSymbolRegs: symbolRegs,
    }
  }, [sceneId])

  const variables = useMemo(
    () =>
      buildLadderVariableTable({
        ports,
        ioMappings,
        brand,
        targetProfile,
        source,
        hmiBindings: sceneHmiMeta.hmiBindings,
        hmiSymbolRegs: sceneHmiMeta.hmiSymbolRegs,
      }),
    [ports, ioMappings, brand, targetProfile, source, sceneHmiMeta],
  )

  const varMap = useMemo(
    () => new Map(variables.map((v) => [v.symbol.toUpperCase(), v])),
    [variables],
  )

  // Dirty-flagged <= 20Hz online monitoring loop (zero overhead when off; zero React root re-renders!)
  const rungsRef = useRef(rungs)
  rungsRef.current = rungs
  const varTypesRef = useRef(varTypes)
  varTypesRef.current = varTypes

  const prevEdgeLevelsRef = useRef<Map<string, boolean>>(new Map())
  const syncHmiMonitor = Boolean(sceneHmiMeta.hmiBindings?.length) && props.watchOverride === undefined
  const hmiFrame = useSimTelemetryStore((state) =>
    syncHmiMonitor && onlineMonitorEnabled ? state.uiSnapshot?.automation : null,
  )
  const liveState = useMemo(() => {
    if (!syncHmiMonitor) return sampledState
    if (!hmiFrame || hmiFrame.sceneId !== sceneId) return { watch: null, powerFlow: EMPTY_POWER_FLOW }
    const watch = hmiFrame.builtinWatch
    const powerFlow = evaluateLadderPowerFlow({
      rungs,
      watch,
      running: !externalPlcActive && hmiFrame.builtinPlcRunning,
      synced: isLadderSourceSyncedWithRunning(source, hmiFrame.builtinPlcSource),
      varTypes,
    })
    return { watch, powerFlow }
  }, [syncHmiMonitor, sampledState, hmiFrame, sceneId, rungs, externalPlcActive, source, varTypes])

  useEffect(() => {
    prevEdgeLevelsRef.current.clear()
    if (!onlineMonitorEnabled || syncHmiMonitor) {
      if (lastPowerSigRef.current !== 'off' || lastWatchSigRef.current !== 'off') {
        lastPowerSigRef.current = 'off'
        lastWatchSigRef.current = 'off'
        setSampledState({ watch: null, powerFlow: EMPTY_POWER_FLOW })
      }
      return
    }

    const sampleOnce = () => {
      const rawSnap = useSimTelemetryStore.getState().getLatestRawSnapshot()
      const watch = props.watchOverride ?? rawSnap?.automation?.builtinWatch ?? null
      const isRun =
        props.runningOverride !== undefined
          ? props.runningOverride
          : !externalPlcActive && Boolean(rawSnap?.automation?.builtinPlcRunning ?? builtinPlcRunning)
      const runningSource =
        props.downloadedSourceOverride !== undefined
          ? props.downloadedSourceOverride
          : props.watchOverride !== undefined
            ? source
            : (rawSnap?.automation?.builtinPlcSource ?? null)
      const isSynced = isLadderSourceSyncedWithRunning(source, runningSource)

      const nextFlow = evaluateLadderPowerFlow({
        rungs: rungsRef.current,
        watch,
        running: isRun,
        synced: isSynced,
        varTypes: varTypesRef.current,
        prevEdgeLevels: prevEdgeLevelsRef.current,
      })

      const watchSig = computeLadderWatchSignature(watch)
      if (nextFlow.signature !== lastPowerSigRef.current || watchSig !== lastWatchSigRef.current) {
        lastPowerSigRef.current = nextFlow.signature
        lastWatchSigRef.current = watchSig
        setSampledState({ watch, powerFlow: nextFlow })
      }
    }

    sampleOnce()
    const timer = setInterval(sampleOnce, 50) // <= 20 Hz ceiling (`feature-plc-editor.md` §8)
    return () => clearInterval(timer)
  }, [
    onlineMonitorEnabled,
    syncHmiMonitor,
    externalPlcActive,
    builtinPlcRunning,
    props.watchOverride,
    props.runningOverride,
    props.downloadedSourceOverride,
    source,
  ])

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (compileTimerRef.current !== null) {
        clearTimeout(compileTimerRef.current)
      }
    }
  }, [])

  const scheduleOffThreadCompile = useCallback(
    (nextSource: string) => {
      if (compileTimerRef.current !== null) {
        clearTimeout(compileTimerRef.current)
      }
      const routines = readLadder(nextSource)
      const nextRungs = routines[0]?.rungs ?? []
      const count = nextRungs.length
      const instrCount = countRungInstructions(nextRungs)
      if (count === 0 || instrCount === 0) {
        setCompileStatus('empty')
        setCompileResult({
          ok: false,
          diagnostics: [],
          doubleCoilOperands: [],
          rungCount: count,
          instructionCount: instrCount,
          hasUnreadableText: false,
        })
        return
      }
      setCompileStatus('editing')
      const seq = ++compileSeqRef.current
      compileTimerRef.current = setTimeout(() => {
        compileTimerRef.current = null
        void props.onCompileSource(nextSource).then((res) => {
          if (seq !== compileSeqRef.current) return
          setCompileResult(res)
          setCompileStatus(resolveCompileStatusFromResult(res, nextSource))
        })
      }, compileDebounceMs)
    },
    [compileDebounceMs, props],
  )

  const commitSourceEdit = useCallback(
    (nextSource: string, recordUndo = true) => {
      if (nextSource === source) return
      setSource(nextSource)
      if (effectiveMode !== 'demo') {
        setLadderSessionDraft(sessionKey, { source: nextSource, dirty: true })
      }
      if (!dirty) {
        setDirty(true)
        props.onDirtyChange?.(true)
      }
      if (recordUndo) {
        pushLadderHistorySource(nextSource)
        setHistoryCounts(getLadderHistoryCounts())
      }
      setSelfCheckResult(null)
      setSelfCheckCardDismissed(false)
      if (
        selfCheckPassedSource &&
        selfCheckPassedSource !== normalizeLadderSourceForCompare(nextSource)
      ) {
        setSelfCheckPassedSource(null)
        if (effectiveMode !== 'demo') {
          setLadderSelfCheckPassedSource(sessionKey, null)
        }
      }
      props.onDraftSourceChange?.(nextSource, effectiveMode)
      scheduleOffThreadCompile(nextSource)
    },
    [
      source,
      sessionKey,
      dirty,
      effectiveMode,
      selfCheckPassedSource,
      props,
      scheduleOffThreadCompile,
    ],
  )

  const shiftCollapsed = useCallback((index: number, delta: 1 | -1) => {
    setCollapsedRungs((previous) => new Set([...previous]
      .filter((current) => delta > 0 || current !== index)
      .map((current) => current < index ? current : current + delta)))
  }, [])

  const applyRungMutation = useCallback(
    (nextRungs: readonly Rung[], nextSel?: LadderSel | null, baseSource = source) => {
      const nextSource = writeLadder(baseSource, 0, nextRungs)
      if (nextRungs.length > rungs.length && nextSel) shiftCollapsed(nextSel.rung, 1)
      if (nextSel !== undefined) {
        setSel(nextSel)
      }
      commitSourceEdit(nextSource, true)
    },
    [source, commitSourceEdit, rungs.length, shiftCollapsed],
  )

  const handleInsertPaletteItem = useCallback(
    (item: NewItem, dropSlot?: DropSlot) => {
      if (!isStructureEditable) return
      let workingSource = source
      let workingRungs = [...rungs]
      let targetSel: LadderSel = sel ?? { rung: 0, trail: [] }

      if (workingRungs.length === 0) {
        workingRungs = [{ comment: '', elements: [] }]
        targetSel = { rung: 0, trail: [] }
      }

      let head = '?'
      if (item.kind === 'block') {
        head = freshInstanceName(workingSource, item.type)
        workingSource = declareInstance(workingSource, 0, head, item.type)
      }
      const leaf = newItem(item, head)

      if (dropSlot) {
        // Insert directly at dropSlot index inside dropSlot.home
        const nextRungs = JSON.parse(JSON.stringify(workingRungs)) as Rung[]
        const targetRung = nextRungs[dropSlot.rung]
        if (!targetRung) return
        let series = targetRung.elements
        for (let i = 0; i + 1 < dropSlot.home.length; i += 2) {
          const b = series[dropSlot.home[i]!]
          if (!b || b.type !== 'branch') return
          const path = b.paths[dropSlot.home[i + 1]!]
          if (!path) return
          series = path
        }
        const idx = Math.max(0, Math.min(dropSlot.index, series.length))
        series.splice(idx, 0, leaf)
        applyRungMutation(nextRungs, { rung: dropSlot.rung, trail: [...dropSlot.home, idx] }, workingSource)
        return
      }

      const edit = insertItem(workingRungs, targetSel, leaf)
      applyRungMutation(edit.rungs, edit.sel, workingSource)
    },
    [isStructureEditable, source, rungs, sel, applyRungMutation],
  )

  const handleUpdateElementOperand = useCallback(
    (rungIndex: number, trail: readonly number[], nextValue: string) => {
      if (isReadOnly) return
      if (effectiveMode === 'guided' && !findGuidedBlankSpec(sceneId, rungIndex, trail)) return
      const nextRungs = updateLeaf(rungs, { rung: rungIndex, trail: [...trail] }, (leaf: RungItem) => {
        if (leaf.type === 'contact' || leaf.type === 'coil') {
          leaf.operand = nextValue
        }
      })
      applyRungMutation(nextRungs, { rung: rungIndex, trail: [...trail] })
    },
    [isReadOnly, effectiveMode, sceneId, rungs, applyRungMutation],
  )

  const handleUpdateBoxPin = useCallback(
    (rungIndex: number, trail: readonly number[], pinName: string, nextValue: string) => {
      if (isReadOnly) return
      if (effectiveMode === 'guided') {
        const spec = findGuidedBlankSpec(sceneId, rungIndex, trail)
        if (!spec || (spec.blankPinName && spec.blankPinName.toUpperCase() !== pinName.toUpperCase())) {
          return
        }
      }
      const nextRungs = updateLeaf(rungs, { rung: rungIndex, trail: [...trail] }, (leaf: RungItem) => {
        if (leaf.type === 'box') {
          const pin = leaf.pins.find((p) => p.name.toUpperCase() === pinName.toUpperCase())
          if (pin) pin.value = nextValue
        }
      })
      applyRungMutation(nextRungs, { rung: rungIndex, trail: [...trail] })
    },
    [isReadOnly, effectiveMode, sceneId, rungs, applyRungMutation],
  )

  const handleDeleteSelection = useCallback(() => {
    if (!sel || isReadOnly) return
    if (effectiveMode === 'guided') {
      // Guided mode: locked elements cannot be deleted; blank slots reset back to '?'
      const spec = findGuidedBlankSpec(sceneId, sel.rung, sel.trail)
      if (!spec) return
      const nextRungs = updateLeaf(rungs, sel, (leaf: RungItem) => {
        if (leaf.type === 'contact' || leaf.type === 'coil') {
          leaf.operand = '?'
        } else if (leaf.type === 'box' && spec.blankPinName) {
          const pin = leaf.pins.find((p) => p.name.toUpperCase() === spec.blankPinName!.toUpperCase())
          if (pin) pin.value = '?'
        }
      })
      applyRungMutation(nextRungs, sel)
      return
    }
    if (!isStructureEditable) return
    const edit = removeSelected(rungs, sel)
    if (selKind(sel) === 'rung') shiftCollapsed(sel.rung, -1)
    applyRungMutation(edit.rungs, edit.sel)
  }, [sel, isReadOnly, effectiveMode, sceneId, rungs, isStructureEditable, applyRungMutation, shiftCollapsed])

  const handleUndo = useCallback(() => {
    if (isReadOnly) return
    const prev = undoLadderHistory()
    if (prev !== null) {
      setCollapsedRungs(new Set())
      setHistoryCounts(getLadderHistoryCounts())
      commitSourceEdit(prev, false)
    }
  }, [isReadOnly, commitSourceEdit])

  const handleRedo = useCallback(() => {
    if (isReadOnly) return
    const next = redoLadderHistory()
    if (next !== null) {
      setCollapsedRungs(new Set())
      setHistoryCounts(getLadderHistoryCounts())
      commitSourceEdit(next, false)
    }
  }, [isReadOnly, commitSourceEdit])

  const handleAddLocalVariable = useCallback(
    (
      name: string,
      type: 'BOOL' | 'INT' | 'TON' | 'TOF' | 'CTU',
      comment?: string,
    ): string | null => {
      if (isReadOnly) return '当前为只读模式'
      if (varMap.has(name.toUpperCase())) {
        return `变量 "${name}" 已存在`
      }
      const nextSource = declareLocalVariableWithComment(source, 0, name, type, comment)
      if (nextSource === source) {
        return '无法向当前程序添加局部变量声明'
      }
      commitSourceEdit(nextSource, true)
      return null
    },
    [isReadOnly, varMap, source, commitSourceEdit],
  )

  const allRungsCollapsed = rungs.length > 0 && rungs.every((_, index) => collapsedRungs.has(index))

  const handleToggleAllRungsCollapse = useCallback(() => {
    if (allRungsCollapsed) {
      setCollapsedRungs(new Set())
    } else {
      setCollapsedRungs(new Set(rungs.map((_, idx) => idx)))
    }
  }, [allRungsCollapsed, rungs])

  const handleToggleCollapseRung = useCallback((rungIndex: number) => {
    setCollapsedRungs((prev) => {
      const next = new Set(prev)
      if (next.has(rungIndex)) next.delete(rungIndex)
      else next.add(rungIndex)
      return next
    })
  }, [])

  // Scoped `ladder` hotkeys (`feature-plc-editor.md` §6.2)
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.ladderContactOpen.keys,
    'ladder',
    () => handleInsertPaletteItem({ kind: 'contact', mode: 'open' }),
    { enabled: isStructureEditable },
    [handleInsertPaletteItem, isStructureEditable],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.ladderContactClosed.keys,
    'ladder',
    () => handleInsertPaletteItem({ kind: 'contact', mode: 'closed' }),
    { enabled: isStructureEditable },
    [handleInsertPaletteItem, isStructureEditable],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.ladderContactRising.keys,
    'ladder',
    () => handleInsertPaletteItem({ kind: 'contact', mode: 'rising' }),
    { enabled: isStructureEditable },
    [handleInsertPaletteItem, isStructureEditable],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.ladderContactFalling.keys,
    'ladder',
    () => handleInsertPaletteItem({ kind: 'contact', mode: 'falling' }),
    { enabled: isStructureEditable },
    [handleInsertPaletteItem, isStructureEditable],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.ladderCoilNormal.keys,
    'ladder',
    () => handleInsertPaletteItem({ kind: 'coil', mode: 'normal' }),
    { enabled: isStructureEditable },
    [handleInsertPaletteItem, isStructureEditable],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.ladderCoilSet.keys,
    'ladder',
    () => handleInsertPaletteItem({ kind: 'coil', mode: 'set' }),
    { enabled: isStructureEditable },
    [handleInsertPaletteItem, isStructureEditable],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.ladderCoilReset.keys,
    'ladder',
    () => handleInsertPaletteItem({ kind: 'coil', mode: 'reset' }),
    { enabled: isStructureEditable },
    [handleInsertPaletteItem, isStructureEditable],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.ladderBranch.keys,
    'ladder',
    () => {
      if (!isStructureEditable || !sel) return
      const edit = openParallelBranchOnSelection(rungs, sel)
      applyRungMutation(edit.rungs, edit.sel)
    },
    { enabled: isStructureEditable },
    [isStructureEditable, sel, rungs, applyRungMutation],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.ladderAddRung.keys,
    'ladder',
    () => {
      if (!isStructureEditable) return
      const after = sel ? sel.rung : rungs.length - 1
      const edit = addRung(rungs, after)
      applyRungMutation(edit.rungs, edit.sel)
    },
    { enabled: isStructureEditable },
    [isStructureEditable, sel, rungs, applyRungMutation],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.ladderDelete.keys,
    'ladder',
    handleDeleteSelection,
    { enabled: !isReadOnly },
    [handleDeleteSelection, isReadOnly],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.undo.keys,
    'ladder',
    handleUndo,
    { enabled: !isReadOnly },
    [handleUndo, isReadOnly],
  )
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.redo.keys,
    'ladder',
    handleRedo,
    { enabled: !isReadOnly },
    [handleRedo, isReadOnly],
  )

  // DnD sensors
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  const handleDragStart = (_evt: DragStartEvent) => {
    setIsDraggingPalette(true)
  }

  const handleDragEnd = (evt: DragEndEvent) => {
    setIsDraggingPalette(false)
    const palItem = evt.active.data.current?.paletteItem as NewItem | undefined
    const dropSlot = evt.over?.data.current?.slot as DropSlot | undefined
    if (palItem && dropSlot) {
      handleInsertPaletteItem(palItem, dropSlot)
    }
  }

  // Mode switching with unsaved guard (`feature-plc-editor.md` §2)
  const requestModeChange = (nextMode: PlcProgramMode) => {
    if (nextMode === effectiveMode) return
    if (nextMode !== 'demo' && !sceneOpenForCoding) return
    if (dirty && effectiveMode !== 'demo') {
      setPendingModeSwitch(nextMode)
      return
    }
    if (nextMode === 'demo') {
      props.onRestoreDemoProgram()
    } else if (effectiveMode === 'demo' && builtinPlcRunning) {
      // Leaving read-only demo into student coding stops the auto-running demo so lights/motors
      // aren't mistaken for the student's unfilled template running.
      props.onStopBuiltinPlc()
    }
    props.onChangeMode(nextMode)
  }

  const executeDownloadAndRun = async () => {
    if (effectiveMode === 'demo') {
      props.onRestoreDemoProgram()
      setOnlineMonitorEnabled(true)
      return
    }
    const res = await props.onDownloadAndRun(source)
    if (!res.ok) {
      notify(`下载失败：${res.error ?? '程序编译未通过'}`, {
        id: 'ladder-download-failed',
        severity: 'error',
      })
      return
    }
    props.onSaveProgramToProject(effectiveMode, source)
    clearLadderSessionDraft(sessionKey)
    setDirty(false)
    props.onDirtyChange?.(false)
    setOnlineMonitorEnabled(true)
  }

  const handleClickDownload = () => {
    if (externalPlcActive || compileStatus !== 'compiled') return
    if (builtinPlcRunning && effectiveMode !== 'demo') {
      setConfirmRedownloadOpen(true)
      return
    }
    void executeDownloadAndRun()
  }

  const handleClickSelfCheck = async () => {
    if (selfChecking) return
    const checkedSource = source
    setSelfChecking(true)
    try {
      const res = await props.onRunSelfCheck(checkedSource)
      setSelfCheckResult(res)
      setSelfCheckCardDismissed(false)
      const normalizedChecked = normalizeLadderSourceForCompare(checkedSource)
      if (res.passed) {
        setSelfCheckPassedSource(normalizedChecked)
        if (effectiveMode !== 'demo') {
          setLadderSelfCheckPassedSource(sessionKey, normalizedChecked)
        }
      } else {
        setSelfCheckPassedSource(null)
        if (effectiveMode !== 'demo') {
          setLadderSelfCheckPassedSource(sessionKey, null)
        }
      }
      props.onSelfCheckResult?.(checkedSource, effectiveMode, res)
    } finally {
      setSelfChecking(false)
    }
  }

  const handleSaveToProject = () => {
    if (effectiveMode === 'demo') return
    props.onSaveProgramToProject(effectiveMode, source)
    clearLadderSessionDraft(sessionKey)
    setDirty(false)
    props.onDirtyChange?.(false)
    notify('当前梯形图程序已写入工程档案', { id: 'ladder-program-saved', severity: 'info' })
  }

  const downloadDisabledReason = externalPlcActive
    ? '外部 PLC 通道激活中，请先切换回内置软 PLC'
    : compileStatus === 'editing'
      ? '正在增量编译，请稍候…'
      : compileStatus === 'empty'
        ? '程序为空，请先在网络中添加至少一条有效指令（触点、线圈或功能块）'
        : compileStatus === 'error'
          ? '存在编译错误，请先修复标红元素'
          : null

  const errorDiags = compileResult.diagnostics.filter((d) => d.severity === 'error')
  const warnDiags = compileResult.diagnostics.filter((d) => d.severity === 'warning')
  const guidedBlanksTotal =
    effectiveMode === 'guided' ? getGuidedLadderBlanks(sceneId).length : 0
  const guidedBlanksRemaining =
    effectiveMode === 'guided'
      ? compileResult.diagnostics.filter((d) => d.code === 'blank_operand').length
      : 0
  const guidedBlanksFilled = Math.max(0, guidedBlanksTotal - guidedBlanksRemaining)
  const onlyGuidedBlanks = guidedBlanksRemaining > 0 && guidedBlanksRemaining === compileResult.diagnostics.length
  const onCodingStatusChangeRef = useRef(props.onCodingStatusChange)
  onCodingStatusChangeRef.current = props.onCodingStatusChange
  const instructionCount = useMemo(() => countRungInstructions(rungs), [rungs])
  const hasEffectiveInstructions = instructionCount > 0
  const runningSourceSnapshot = useSimTelemetryStore(
    (s) => s.uiSnapshot?.automation?.builtinPlcSource ?? null,
  )
  const normalizedCurrentSource = useMemo(
    () => normalizeLadderSourceForCompare(source),
    [source],
  )
  const effectiveRunningSource =
    props.downloadedSourceOverride !== undefined
      ? props.downloadedSourceOverride
      : runningSourceSnapshot
  const explicitDownloadedMatch = Boolean(
    props.savedDownloadedSource && props.savedDownloadedSource === normalizedCurrentSource,
  )
  const liveRunningMatch = Boolean(
    (props.runningOverride ?? builtinPlcRunning) &&
      isLadderSourceSyncedWithRunning(source, effectiveRunningSource),
  )
  // For coding modes, require either an explicit persisted download stamp for this exact
  // source version OR live running sync (or direct prop override in isolated unit tests).
  const downloadedSynced =
    props.savedDownloadedSource !== undefined
      ? explicitDownloadedMatch || liveRunningMatch
      : isLadderSourceSyncedWithRunning(source, effectiveRunningSource)
  const selfCheckPassed = Boolean(
    selfCheckPassedSource && selfCheckPassedSource === normalizedCurrentSource,
  )

  useEffect(() => {
    onCodingStatusChangeRef.current?.({
      mode: effectiveMode,
      blanksFilled: guidedBlanksFilled,
      blanksTotal: guidedBlanksTotal,
      compileStatus,
      errorCount: errorDiags.length,
      hasEffectiveInstructions,
      downloadedSynced,
      selfCheckPassed,
    })
  }, [
    effectiveMode,
    guidedBlanksFilled,
    guidedBlanksTotal,
    compileStatus,
    errorDiags.length,
    hasEffectiveInstructions,
    downloadedSynced,
    selfCheckPassed,
  ])

  return (
    <DndContext
      sensors={sensors}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setIsDraggingPalette(false)}
    >
      <div
        ref={editorRef}
        className="flex h-full w-full flex-col overflow-clip bg-card text-foreground"
        data-testid="ladder-editor-view"
        data-ladder-mode={effectiveMode}
        data-ladder-status={externalPlcActive ? 'ext_locked' : compileStatus}
      >
        {/* External PLC Read-Only Banner (`feature-plc-editor.md` §7 & AC-7) */}
        {externalPlcActive && (
          <div
            className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-3 py-1.5 text-xs text-[var(--signal-warn-text)]"
            data-testid="ladder-external-readonly-banner"
          >
            <div className="flex items-center gap-1.5 font-medium">
              <ShieldAlert className="size-3.5 shrink-0" />
              <span>程序运行在外部 PLC 中 · 此处为本地草稿（只读）</span>
            </div>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={props.onSwitchToBuiltinPlc}
              data-testid="ladder-switch-builtin-btn"
              className="h-6 border-[var(--signal-warn-border)] bg-card text-xs text-foreground"
            >
              切换至内置软 PLC
            </Button>
          </div>
        )}

        {/* Toolbar Row */}
        <div className="flex h-9 shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-border bg-sidebar px-2">
          <div className="flex items-center gap-1.5">
            {/* Mode Switcher */}
            <Select
              value={effectiveMode}
              onValueChange={(v) => requestModeChange(v as PlcProgramMode)}
            >
              <SelectTrigger
                className="h-7 w-28 text-xs font-medium"
                data-testid="ladder-mode-select"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="demo" className="text-xs">
                  标准示范
                </SelectItem>
                <SelectItem value="guided" disabled={!sceneOpenForCoding} className="text-xs">
                  引导编程{!sceneOpenForCoding ? '（二期）' : ''}
                </SelectItem>
                <SelectItem value="autonomous" disabled={!sceneOpenForCoding} className="text-xs">
                  自主编程{!sceneOpenForCoding ? '（二期）' : ''}
                </SelectItem>
              </SelectContent>
            </Select>

            {!sceneOpenForCoding && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Badge
                    variant="outline"
                    className="h-6 cursor-help gap-1 text-[11px] text-muted-foreground"
                    data-testid="ladder-phase2-badge"
                  >
                    仅示范只读
                  </Badge>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-64 text-xs">
                  {PLC_EDITOR_UNAVAILABLE_REASON}
                </TooltipContent>
              </Tooltip>
            )}

            <Separator orientation="vertical" className="h-4" />

            {/* Download & Run */}
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    disabled={downloadDisabledReason !== null}
                    onClick={handleClickDownload}
                    data-testid="ladder-download-run-btn"
                    className="gap-1 text-xs"
                  >
                    <Download className="size-3.5" />
                    <span>
                      {effectiveMode === 'demo' ? '运行标准示范' : '下载并运行我的程序'}
                    </span>
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                {downloadDisabledReason ??
                  (effectiveMode === 'demo'
                    ? '载入并运行当前场景的标准示范梯形图'
                    : '将当前编辑的我的程序下载至内置软 PLC 并从初始状态开始运行')}
              </TooltipContent>
            </Tooltip>

            {/* Stop / Reset */}
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={externalPlcActive || !builtinPlcRunning}
              onClick={props.onStopBuiltinPlc}
              data-testid="ladder-stop-btn"
              className="gap-1 text-xs"
            >
              <Square className="size-3" />
              <span>停止</span>
            </Button>

            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={externalPlcActive}
              onClick={props.onResetScene}
              data-testid="ladder-reset-btn"
              className="gap-1 text-xs"
            >
              <RotateCcw className="size-3" />
              <span>复位</span>
            </Button>

            <Separator orientation="vertical" className="h-4" />

            {/* Online Monitoring Toggle */}
            <Button
              type="button"
              size="xs"
              variant={onlineMonitorEnabled ? 'secondary' : 'outline'}
              onClick={() => setOnlineMonitorEnabled((prev) => !prev)}
              data-testid="ladder-online-monitor-toggle"
              className={cn(
                'gap-1 text-xs',
                onlineMonitorEnabled &&
                  !externalPlcActive &&
                  liveState.powerFlow.outOfSync &&
                  'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-[var(--signal-warn-text)]',
                onlineMonitorEnabled &&
                  !externalPlcActive &&
                  !liveState.powerFlow.outOfSync &&
                  builtinPlcRunning &&
                  'border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)] text-[var(--signal-ok-text)]',
              )}
            >
              <Activity className="size-3.5" />
              <span>{liveState.powerFlow.outOfSync ? '监控已暂停' : '在线监控'}</span>
            </Button>

            {onlineMonitorEnabled && !externalPlcActive && liveState.powerFlow.outOfSync && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Badge
                    variant="outline"
                    data-testid="ladder-monitor-out-of-sync-badge"
                    className="h-6 border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-1.5 text-[11px] text-[var(--signal-warn-text)]"
                  >
                    未下载 · 暂停能流
                  </Badge>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-64 text-xs">
                  当前画布与软 PLC 正在运行的程序不一致，已暂停梯级通电着色以免误导；点击「{effectiveMode === 'demo' ? '运行标准示范' : '下载并运行我的程序'}」后恢复实时能流。
                </TooltipContent>
              </Tooltip>
            )}

            {/* Run Self-Check */}
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={selfChecking || compileStatus === 'editing'}
              onClick={() => void handleClickSelfCheck()}
              data-testid="ladder-self-check-btn"
              className="gap-1 text-xs"
            >
              {selfChecking ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="size-3.5 text-primary" />
              )}
              <span>运行自检</span>
            </Button>

            {/* Save to project (when dirty in editable mode) */}
            {effectiveMode !== 'demo' && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant={dirty ? 'secondary' : 'ghost'}
                    disabled={externalPlcActive}
                    onClick={handleSaveToProject}
                    data-testid="ladder-save-project-btn"
                    className="gap-1 text-xs"
                  >
                    <Save className="size-3.5" />
                    <span>{dirty ? '暂存*' : '已暂存'}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">写入当前工程的 plcPrograms 存档槽位</TooltipContent>
              </Tooltip>
            )}
          </div>

          {/* Right tools: Undo/Redo, Display format, Zoom, Compile badge, Popout */}
          <div className="flex items-center gap-1">
            {!isReadOnly && (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={historyCounts.undoCount === 0}
                      onClick={handleUndo}
                      aria-label="撤销梯形图编辑"
                      data-testid="ladder-undo-btn"
                    >
                      <Undo2 className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">撤销 (Ctrl+Z)</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={historyCounts.redoCount === 0}
                      onClick={handleRedo}
                      aria-label="重做梯形图编辑"
                      data-testid="ladder-redo-btn"
                    >
                      <Redo2 className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">重做 (Ctrl+Y)</TooltipContent>
                </Tooltip>
              </>
            )}

            <Select
              value={displayFormat}
              onValueChange={(v) => setDisplayFormat(v as LadderDisplayFormat)}
            >
              <SelectTrigger className="h-6 w-24 text-xs" data-testid="ladder-display-format">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="name_addr" className="text-xs">
                  名称+地址
                </SelectItem>
                <SelectItem value="addr_only" className="text-xs">
                  仅地址
                </SelectItem>
                <SelectItem value="symbol_only" className="text-xs">
                  仅符号
                </SelectItem>
              </SelectContent>
            </Select>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={rungs.length === 0}
                  onClick={handleToggleAllRungsCollapse}
                  data-testid="ladder-toggle-all-collapse-btn"
                  className="h-6 gap-1 px-1.5 text-[11px]"
                >
                  {allRungsCollapsed ? (
                    <ChevronsUpDown className="size-3" />
                  ) : (
                    <ChevronsDownUp className="size-3" />
                  )}
                  <span>{allRungsCollapsed ? '全部展开' : '全部折叠'}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {allRungsCollapsed ? '展开所有梯形图网络' : '折叠所有网络仅查看标题总览'}
              </TooltipContent>
            </Tooltip>

            <div className="flex items-center gap-0.5 rounded-sm border border-border bg-card px-1">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                onClick={() => setZoomPct((z) => Math.max(60, z - 10))}
                aria-label="缩小画布"
                className="size-5"
              >
                <ZoomOut className="size-3" />
              </Button>
              <span className="mono w-9 text-center text-xs tabular-nums">{zoomPct}%</span>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                onClick={() => setZoomPct((z) => Math.min(200, z + 10))}
                aria-label="放大画布"
                className="size-5"
              >
                <ZoomIn className="size-3" />
              </Button>
            </div>

            {/* Compile status badge */}
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => {
                if (compileResult.diagnostics.length > 0) setDiagExpanded((v) => !v)
              }}
              data-testid="ladder-compile-badge"
              aria-expanded={compileResult.diagnostics.length > 0 ? diagExpanded : undefined}
              className={cn(
                'h-6 gap-1 rounded-sm px-2 text-xs font-medium',
                compileStatus === 'compiled' &&
                  'border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)] text-[var(--signal-ok-text)]',
                compileStatus === 'error' && !onlyGuidedBlanks &&
                  'border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] text-[var(--signal-err-text)]',
                onlyGuidedBlanks && 'border-primary/30 bg-primary/5 text-primary',
                compileStatus === 'editing' &&
                  'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-[var(--signal-warn-text)]',
              )}
            >
              {compileStatus === 'compiled' && '已编译 ✓'}
              {compileStatus === 'editing' && '编辑中…'}
              {compileStatus === 'empty' && '空白程序'}
              {compileStatus === 'error' && (onlyGuidedBlanks ? `${diagExpanded ? '收起' : '查看'}待填 (${guidedBlanksRemaining})` : `错误 (${errorDiags.length})`)}
            </Button>

            {!props.hidePopoutButton && props.onOpenPopout && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant={props.popoutOpen ? 'default' : 'outline'}
                    onClick={props.onOpenPopout}
                    data-testid="ladder-popout-btn"
                    className="h-6 gap-1 px-1.5 text-[11px]"
                  >
                    <ExternalLink className="size-3" />
                    <span>独立窗</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">在独立副屏窗口弹出梯形图编辑器</TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>

        {/* Element Palette Strip (only in autonomous mode to keep >= 3 rungs visible in 1280x720) */}
        {effectiveMode === 'autonomous' && (
          <div
            className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-muted/20 px-2 py-1"
            data-testid="ladder-palette-bar"
          >
            {LADDER_PALETTE_GROUPS.map((group, gIdx) => (
              <div key={group.id} className="flex items-center gap-1">
                {gIdx > 0 && <Separator orientation="vertical" className="h-4" />}
                <span className="text-xs font-medium text-muted-foreground">{group.title}</span>
                {group.items.map((spec) => (
                  <PaletteDraggableButton
                    key={spec.id}
                    spec={spec}
                    disabled={!isStructureEditable}
                    onClickInsert={(item) => handleInsertPaletteItem(item)}
                  />
                ))}
              </div>
            ))}

            <Separator orientation="vertical" className="h-4" />
            <div className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={!isStructureEditable || !sel}
                    onClick={() => {
                      if (!sel || !isStructureEditable) return
                      const edit = openParallelBranchOnSelection(rungs, sel)
                      applyRungMutation(edit.rungs, edit.sel)
                    }}
                    data-testid="ladder-open-branch-btn"
                    className="h-6 gap-1 px-1.5 text-[11px]"
                  >
                    <GitBranch className="size-3" />
                    <span>打开分支</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="flex items-center gap-1.5 text-xs">
                  <span>为选中元素生成并联分支</span>
                  <Kbd>F7</Kbd>
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={!isStructureEditable || !sel}
                    onClick={() => {
                      if (!sel || !isStructureEditable) return
                      const edit = closeParallelBranchOnSelection(rungs, sel)
                      applyRungMutation(edit.rungs, edit.sel)
                    }}
                    data-testid="ladder-close-branch-btn"
                    className="h-6 gap-1 px-1.5 text-[11px]"
                  >
                    <GitMerge className="size-3" />
                    <span>闭合分支</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">收拢或删除当前并联支路</TooltipContent>
              </Tooltip>
            </div>
          </div>
        )}

        {/* Guided Mode Progress Strip */}
        {effectiveMode === 'guided' && guidedBlanksTotal > 0 && (
          <div
            className="flex h-7 shrink-0 items-center justify-between gap-2 border-b border-border bg-primary/5 px-3 text-xs"
            data-testid="ladder-guided-strip"
          >
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="mono h-5 px-1.5 text-xs text-primary">
                引导填空 {guidedBlanksFilled}/{guidedBlanksTotal}
              </Badge>
              {props.guidedBackup ? (
                <Dialog open={backupOpen} onOpenChange={setBackupOpen}>
                  <span className="text-[var(--signal-warn-text)]">旧答案未能自动迁移，已保留原文。</span>
                  <DialogTrigger asChild>
                    <Button type="button" variant="outline" size="xs">查看旧草稿</Button>
                  </DialogTrigger>
                  <DialogContent className="sm:max-w-2xl">
                    <DialogHeader>
                      <DialogTitle>旧引导草稿 · {props.sceneId}</DialogTitle>
                      <DialogDescription>可以复制原文，对照新模板重新填写。旧草稿会随工程保存。</DialogDescription>
                    </DialogHeader>
                    <Textarea readOnly aria-label="旧引导草稿原文" className="mono h-[52vh] text-xs" value={props.guidedBackup} />
                  </DialogContent>
                </Dialog>
              ) : (
                <span className="text-muted-foreground">
                  点击虚线高亮的 <strong className="text-primary">? 待填</strong> 槽位选择正确操作数或定时参数，结构元素已锁定防误删
                </span>
              )}
            </div>
          </div>
        )}

        {/* Inline Self-Check Verdict Card (`feature-plc-editor.md` §7 & AC-6) */}
        {selfCheckResult && !selfCheckCardDismissed && (
          <div
            data-testid="ladder-self-check-card"
            data-self-check-status={selfCheckResult.status}
            className={cn(
              'flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5 text-xs',
              selfCheckResult.passed
                ? 'border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)] text-[var(--signal-ok-text)]'
                : 'border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] text-[var(--signal-err-text)]',
            )}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              {selfCheckResult.passed ? (
                <CheckCircle2 className="size-4 shrink-0" />
              ) : (
                <XCircle className="size-4 shrink-0" />
              )}
              <span className="truncate font-medium">{selfCheckResult.summary}</span>
            </div>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={() => setSelfCheckCardDismissed(true)}
              aria-label="关闭自检结果"
            >
              <X className="size-3.5" />
            </Button>
          </div>
        )}

        {/* Main Split Body: Collapsible Address-Slot Variable Table + Visual Ladder Canvas */}
        <div className="flex min-h-0 flex-1 overflow-clip">
          <LadderVariableTable
            collapsed={varTableCollapsed}
            onToggleCollapse={() => setVarTableCollapsed((c) => !c)}
            brand={brand}
            variables={variables}
            liveWatch={liveState.watch}
            onlineRunning={onlineMonitorEnabled && liveState.powerFlow.running}
            readOnly={isReadOnly || effectiveMode === 'guided'}
            doubleCoilOperands={compileResult.doubleCoilOperands}
            onAddLocalVariable={handleAddLocalVariable}
            onPickSymbol={(sym) => {
              if (!sel || selKind(sel) !== 'element') return
              handleUpdateElementOperand(sel.rung, sel.trail, sym)
            }}
          />

          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
            <div className="min-h-0 flex-1 overflow-clip">
              <LadderCanvas
                canvasRef={canvasRef}
                thirdNetworkRef={thirdNetworkRef}
                compactBranches={Boolean(onInitialHeight) && effectiveMode === 'demo' && sceneId === 'A-14'}
                sceneId={sceneId}
                mode={effectiveMode}
                brand={brand}
                readOnly={isReadOnly}
                rungs={rungs}
                sel={sel}
                zoomPct={zoomPct}
                displayFormat={displayFormat}
                variables={variables}
                varMap={varMap}
                varTypes={varTypes}
                diagnostics={compileResult.diagnostics}
                powerFlow={liveState.powerFlow}
                liveWatch={liveState.watch}
                onlineMonitorEnabled={onlineMonitorEnabled}
                hasCopiedRung={copiedRung !== null}
                isDraggingPalette={isDraggingPalette}
                collapsedRungs={collapsedRungs}
                onToggleCollapseRung={handleToggleCollapseRung}
                onSelect={setSel}
                onUpdateElementOperand={handleUpdateElementOperand}
                onUpdateBoxPin={handleUpdateBoxPin}
                onAddRung={(after) => {
                  const edit = addRung(rungs, after)
                  applyRungMutation(edit.rungs, edit.sel)
                }}
                onDeleteRung={(idx) => {
                  const edit = removeSelected(rungs, { rung: idx, trail: [] })
                  shiftCollapsed(idx, -1)
                  applyRungMutation(edit.rungs, edit.sel)
                }}
                onMoveRung={(idx, delta) => {
                  const edit = moveRung(rungs, idx, delta)
                  const destination = edit.sel?.rung ?? idx
                  setCollapsedRungs((previous) => new Set([...previous].map((index) =>
                    index === idx ? destination : index === destination ? idx : index)))
                  applyRungMutation(edit.rungs, edit.sel)
                }}
                onCopyRung={(idx) => {
                  const r = rungs[idx]
                  if (r) setCopiedRung(JSON.parse(JSON.stringify(r)) as Rung)
                }}
                onPasteRung={(after) => {
                  if (!copiedRung) return
                  const edit = insertRungs(rungs, after, [copiedRung])
                  applyRungMutation(edit.rungs, edit.sel)
                }}
                onUpdateComment={(idx, text) => {
                  const nextRungs = setComment(rungs, idx, text)
                  applyRungMutation(nextRungs, sel)
                }}
                onOpenBranch={(targetSel) => {
                  const edit = openParallelBranchOnSelection(rungs, targetSel)
                  applyRungMutation(edit.rungs, edit.sel)
                }}
                onWheelZoom={(deltaY) => {
                  setZoomPct((z) => {
                    const step = deltaY < 0 ? 10 : -10
                    return Math.max(60, Math.min(200, z + step))
                  })
                }}
              />
            </div>

            {/* Compact Collapsible Chinese Diagnostics Bar (1 line by default, expandable) */}
            {(errorDiags.length > 0 || warnDiags.length > 0) && (!onlyGuidedBlanks || diagExpanded) && (
              <div
                className={cn(
                  'shrink-0 border-t border-border bg-sidebar px-2.5 py-1',
                  diagExpanded ? 'max-h-28 overflow-y-auto' : 'overflow-hidden',
                )}
                data-testid="ladder-diagnostics-list"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    {(diagExpanded ? compileResult.diagnostics : compileResult.diagnostics.slice(0, 1)).map(
                      (d: LadderDiagnosticEntry) => (
                        <Button
                          key={d.id}
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => {
                            if (d.rungIndex !== null) {
                              setSel({ rung: d.rungIndex, trail: d.trail ? [...d.trail] : [] })
                            }
                          }}
                          className={cn(
                            'h-5 w-full justify-start gap-1.5 px-1 py-0 text-left text-xs font-normal',
                            d.severity === 'error'
                              ? 'text-[var(--signal-err-text)] hover:bg-[var(--signal-err-bg)]'
                              : 'text-[var(--signal-warn-text)] hover:bg-[var(--signal-warn-bg)]',
                          )}
                        >
                          {d.severity === 'error' ? (
                            <XCircle className="size-3 shrink-0" />
                          ) : (
                            <AlertTriangle className="size-3 shrink-0" />
                          )}
                          <span className="truncate">{d.message}</span>
                        </Button>
                      ),
                    )}
                  </div>
                  {(compileResult.diagnostics.length > 1 || onlyGuidedBlanks) && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => setDiagExpanded((v) => !v)}
                      className="h-5 shrink-0 px-1.5 text-[11px] text-muted-foreground"
                    >
                      {diagExpanded ? '收起' : `展开全部 (${compileResult.diagnostics.length})`}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Unsaved Mode-Switch AlertDialog (`feature-plc-editor.md` §2) */}
        <AlertDialog
          open={pendingModeSwitch !== null}
          onOpenChange={(open) => {
            if (!open) setPendingModeSwitch(null)
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>离开当前编程模式前是否保存改动？</AlertDialogTitle>
              <AlertDialogDescription>
                当前「{effectiveMode === 'guided' ? '引导编程' : '自主编程'}」存在未保存的梯形图修改。切换模式前可先写入工程档案，或放弃未保存改动。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setPendingModeSwitch(null)}>取消</AlertDialogCancel>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  const next = pendingModeSwitch
                  setPendingModeSwitch(null)
                  if (!next) return
                  clearLadderSessionDraft(sessionKey)
                  resetLadderHistory(sessionKey, '')
                  setDirty(false)
                  props.onDirtyChange?.(false)
                  if (next === 'demo') props.onRestoreDemoProgram()
                  props.onChangeMode(next)
                }}
              >
                放弃改动
              </Button>
              <AlertDialogAction
                onClick={() => {
                  const next = pendingModeSwitch
                  setPendingModeSwitch(null)
                  if (!next) return
                  props.onSaveProgramToProject(effectiveMode, source)
                  clearLadderSessionDraft(sessionKey)
                  setDirty(false)
                  props.onDirtyChange?.(false)
                  if (next === 'demo') props.onRestoreDemoProgram()
                  props.onChangeMode(next)
                }}
              >
                保存到工程并离开
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Running Re-Download Confirmation AlertDialog (`feature-plc-editor.md` §7) */}
        <AlertDialog open={confirmRedownloadOpen} onOpenChange={setConfirmRedownloadOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>内置软 PLC 正在运行，确认重新下载？</AlertDialogTitle>
              <AlertDialogDescription>
                重新下载会将当前场景与软 PLC 复位至初始状态（所有定时器、计数器、工艺步号与中间变量清零），然后从头开始运行新程序。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  setConfirmRedownloadOpen(false)
                  void executeDownloadAndRun()
                }}
              >
                <Play className="mr-1 size-3.5" />
                重新下载并从头运行
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </DndContext>
  )
}
