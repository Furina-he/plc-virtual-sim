import { useEffect, useMemo, useState } from 'react'
import {
  encryptFaultBundle,
  isWireFullyTightened,
  type FaultDecorator,
  type FaultDecoratorKind,
  type MotorBridgeMode,
  type PlcBrand,
  type PlcConnectionConfig,
  type PlcDriverKind,
  type PlcProject,
  type WireInstance,
} from '@plc-sim/core'
import type {
  MultimeterMode,
  MultimeterReading,
  TroubleshootingDiagnosisItem,
  TroubleshootingScoreReport,
  VfdParameters,
} from '@plc-sim/circuit-solver'
import type { KeyboardFocusItem } from '@plc-sim/scene-3d'
import type { BenchmarkAutomationSceneId, SimSpeedMultiplier } from '@plc-sim/sim-worker'
import {
  DEVICE_PEDIA_CATALOG,
  DEVICE_PEDIA_FAMILIES,
  hasInstalledPediaModel,
} from '@plc-sim/training-packs'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Power,
  RotateCcw,
  Trash2,
  Wrench,
} from 'lucide-react'
import { Combobox, type ComboboxOption } from '@/components/Combobox'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  MOUNTABLE_CABINET_CATALOG,
  resolvePediaIdForCatalogId,
  type MountableCatalogDevice,
} from '@/labs/lab-layouts'
import { notify } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { useSimTelemetryStore } from '@/store/sim-telemetry-store'
import type { ActiveWorkbenchTool, WorkbenchDrawerTab } from '@/store/workbench-store'
import type { SerializedCircuitSnapshot } from '@/worker/sim-protocol'
import { PlcGatewayTab } from './PlcGatewayTab'

export const FAULT_KIND_LABELS: Readonly<Record<FaultDecoratorKind, string>> = {
  OPEN_CIRCUIT: '导线断线 / 回路开路',
  LOOSE_TERMINAL: '端子虚接 / 接触不良',
  CONTACT_WELDED: '触点粘连无法释放',
  COIL_BURNED: '线圈烧毁断路',
  PARAM_MISCONFIG: '参数整定不当',
}

const METER_RANGES: readonly { id: MultimeterMode; label: string; unit: string; title: string }[] = [
  { id: 'OFF', label: 'OFF', unit: '', title: '关闭' },
  { id: 'VAC', label: 'V~', unit: 'V~', title: '交流电压' },
  { id: 'VDC', label: 'V⎓', unit: 'V⎓', title: '直流电压' },
  { id: 'OHM', label: 'Ω', unit: 'Ω', title: '电阻（断电）' },
  { id: 'CONT', label: '通断', unit: 'Ω', title: '蜂鸣通断' },
]

function formatDeviceDesignator(project: PlcProject, compId: string): string {
  return project.components.find((c) => c.id === compId)?.designator ?? compId.toUpperCase()
}

function formatWireHumanLabel(project: PlcProject, w: WireInstance): string {
  const fromDes = formatDeviceDesignator(project, w.fromComponentId)
  const toDes = formatDeviceDesignator(project, w.toComponentId)
  const tube = w.labelTube ? ` [${w.labelTube}]` : ''
  return `${fromDes}:${w.fromTerminalId} → ${toDes}:${w.toTerminalId}${tube}`
}

function formatSiLcdReading(
  reading: MultimeterReading | null,
  range: MultimeterMode,
  fuseBlownOverride: boolean,
): { value: string; unit: string } {
  if (range === 'OFF') return { value: 'OFF', unit: '' }
  if (fuseBlownOverride && (range === 'OHM' || range === 'CONT')) {
    return { value: 'FUSE', unit: 'ERR' }
  }
  if (!reading) return { value: '---.-', unit: range === 'VAC' ? 'V~' : range === 'VDC' ? 'V' : 'Ω' }
  if (reading.fuseBlown && (range === 'OHM' || range === 'CONT')) {
    return { value: 'FUSE', unit: 'ERR' }
  }
  if (reading.numericValue === null || !Number.isFinite(reading.numericValue)) {
    const clean = reading.displayText.replace(/\s*(V~|V⎓|V|Ω|kΩ|MΩ)\s*$/i, '').trim()
    return { value: clean || 'OL', unit: reading.unit || '' }
  }
  if (range === 'VAC' || range === 'VDC') {
    return { value: reading.numericValue.toFixed(1), unit: range === 'VAC' ? 'V~' : 'V' }
  }
  if (reading.numericValue >= 1000) {
    return { value: (reading.numericValue / 1000).toFixed(2), unit: 'kΩ' }
  }
  return { value: reading.numericValue.toFixed(1), unit: 'Ω' }
}

export interface WorkbenchInspectorTabsProps {
  readonly drawerTab: WorkbenchDrawerTab
  readonly activeProject: PlcProject
  readonly activeFilePath: string | null
  readonly simSnap?: SerializedCircuitSnapshot | null
  readonly terminals: readonly KeyboardFocusItem[]
  readonly focusedAnchor: KeyboardFocusItem | null
  readonly activeTool: ActiveWorkbenchTool
  readonly constructionMode: 'strict' | 'fast'
  readonly meterRange: MultimeterMode
  readonly meterReading: MultimeterReading | null
  readonly redProbeKey: string | null
  readonly blackProbeKey: string | null
  readonly probePinned: boolean
  readonly voltageProbeKey: string | null
  readonly voltageProbeLit: boolean
  readonly clampWireId: string
  readonly clampAmps?: number
  readonly tachoMotorId: string
  readonly tachoRpm?: number
  readonly pendingMountDevice: MountableCatalogDevice | null
  readonly motorBoxOpenIds: ReadonlySet<string>
  readonly pickedSuspectTargetId?: string | null
  readonly isSoftIoTopbarActive?: boolean
  readonly onPowerOffAll: () => void
  readonly onSetBreakerClosed: (breakerId: string, closed: boolean) => void
  readonly onSetSwitchPressed: (switchId: string, pressed: boolean) => void
  readonly onSetMotorBridge: (motorId: string, bridge: MotorBridgeMode) => void
  readonly onSetMotorLoadTorque: (motorId: string, torqueNm: number) => void
  readonly onToggleMotorBox: (motorId: string) => void
  readonly onSetTimerConfig: (
    timerId: string,
    patch: Partial<{ mode: 'ON_DELAY' | 'OFF_DELAY'; delaySeconds: number }>,
  ) => void
  readonly onSetThermalConfig: (
    relayId: string,
    patch: Partial<{ ratedCurrentAmps: number; resetMode: 'H' | 'A' }>,
  ) => void
  readonly onTriggerThermalTest: (relayId: string) => void
  readonly onResetThermalRelay: (relayId: string) => void
  readonly onSetVfdParams: (vfdId: string, patch: Partial<VfdParameters>) => void
  readonly onSetVfdExternal: (
    vfdId: string,
    inputs: Partial<{ stf: boolean; str: boolean; rh: boolean; rm: boolean; rl: boolean }>,
  ) => void
  readonly onSetVfdPu: (
    vfdId: string,
    cmd: Partial<{ run: boolean; reverse: boolean; freqHz: number }>,
  ) => void
  readonly onSelectMountDevice: (item: MountableCatalogDevice | null) => void
  readonly onQuickAutoMount: (item: MountableCatalogDevice) => void
  readonly onRemoveComponent: (componentId: string) => void
  readonly onTerminalClick: (item: KeyboardFocusItem) => void
  readonly onWireSelect: (wireId: string) => void
  readonly onWireTighten: (wireId: string) => void
  readonly onTightenAllWires: () => void
  readonly onWireRemove: (wireId: string) => void
  readonly onWireHover: (wireId: string | null) => void
  readonly onSetMeterRange: (range: MultimeterMode) => void
  readonly onSetRedProbe: (key: string | null) => void
  readonly onSetBlackProbe: (key: string | null) => void
  readonly onToggleProbePinned: () => void
  readonly onResetMultimeterFuse: () => void
  readonly onSelectClampWire: (wireId: string) => void
  readonly onSelectTachoMotor: (motorId: string) => void
  readonly onVoltageTestTerminal: (key: string) => void
  readonly onInjectRandomFault: () => void
  readonly onUnlockEncryptedExam: (passphrase: string) => Promise<void>
  readonly onRepairFaultTarget: (targetId: string) => Promise<void>
  readonly onSubmitTroubleshootingTicket: (
    diagnoses: readonly TroubleshootingDiagnosisItem[],
  ) => Promise<TroubleshootingScoreReport>
  readonly onExportEncryptedExam: (projectWithBundle: PlcProject) => Promise<void>
  readonly onOpenPedia: (pediaId?: string) => void
  // PLC Gateway, Free I/O & Built-in HMI callbacks
  readonly plcConfig: PlcConnectionConfig
  readonly onUpdatePlcConfig: (patch: Partial<PlcConnectionConfig>) => void
  readonly onSelectDriver: (driver: PlcDriverKind) => void
  readonly onSwitchAutomationScene: (sceneId: BenchmarkAutomationSceneId) => void
  readonly onConnectSidecar: () => Promise<void>
  readonly onConnectMockExternal: (cpuRunning: boolean) => Promise<void>
  readonly onToggleMockCpuRun: (running: boolean) => Promise<void>
  readonly onSimulateExternalCrash: () => Promise<void>
  readonly onDisconnectToBuiltin: () => Promise<void>
  readonly onToggleBuiltinRun: (running: boolean) => void
  readonly onResetAutomationScene: () => void
  readonly onSetSimSpeed: (speed: SimSpeedMultiplier) => void
  readonly onSetOperatorControl: (controlId: string, value: number | boolean) => void
  readonly onApplyRecommendedTemplate: (
    brand: PlcBrand,
    profile: 'SIMULATOR' | 'PHYSICAL_PLC',
    mitsuArea?: 'M' | 'X_EXT',
  ) => void
  readonly onOpenIoModal: () => void
  readonly onOpenHmiModal: () => void
}

export function WorkbenchInspectorTabs(props: WorkbenchInspectorTabsProps) {
  const {
    drawerTab,
    activeProject,
    activeFilePath,
    terminals,
    focusedAnchor,
    constructionMode,
    meterRange,
    meterReading,
  } = props

  const storeUiSnap = useSimTelemetryStore((s) =>
    props.simSnap === undefined ? s.uiSnapshot : null,
  )
  const simSnap = props.simSnap !== undefined ? props.simSnap : storeUiSnap
  const clampAmps =
    props.clampAmps !== undefined
      ? props.clampAmps
      : props.clampWireId
        ? (simSnap?.wires[props.clampWireId]?.currentRmsA ?? 0)
        : 0
  const tachoRpm =
    props.tachoRpm !== undefined
      ? props.tachoRpm
      : ((simSnap?.motors[props.tachoMotorId] ?? Object.values(simSnap?.motors ?? {})[0])?.rpm ?? 0)

  const [wireFilter, setWireFilter] = useState<'all' | 'loose'>('all')
  const [dinOpen, setDinOpen] = useState(false)
  const [locatorOpen, setLocatorOpen] = useState(false)
  const [teacherOpen, setTeacherOpen] = useState(false)
  const [termFilter, setTermFilter] = useState('')
  const [selectedMountId, setSelectedMountId] = useState(MOUNTABLE_CABINET_CATALOG[3]!.catalogId)

  // Troubleshooting tab state (answers remain isolated in SimWorker)
  const [examPassphrase, setExamPassphrase] = useState('')
  const [suspectTargetId, setSuspectTargetId] = useState('')
  const [suspectKind, setSuspectKind] = useState<FaultDecoratorKind>('OPEN_CIRCUIT')
  const [diagnoses, setDiagnoses] = useState<TroubleshootingDiagnosisItem[]>([])
  const [scoreReport, setScoreReport] = useState<TroubleshootingScoreReport | null>(null)

  // Teacher exam authoring state
  const [teacherFaults, setTeacherFaults] = useState<FaultDecorator[]>([])
  const [teacherTargetId, setTeacherTargetId] = useState('')
  const [teacherKind, setTeacherKind] = useState<FaultDecoratorKind>('OPEN_CIRCUIT')
  const [teacherPassphrase, setTeacherPassphrase] = useState('')

  useEffect(() => {
    if (props.pickedSuspectTargetId) {
      setSuspectTargetId(props.pickedSuspectTargetId)
    }
  }, [props.pickedSuspectTargetId])

  const filteredTerminals = useMemo(() => {
    const q = termFilter.trim().toLowerCase()
    if (!q) return terminals
    return terminals.filter(
      (t) => t.label.toLowerCase().includes(q) || t.id.toLowerCase().includes(q),
    )
  }, [terminals, termFilter])

  const wiresList: readonly WireInstance[] = simSnap?.wireInstances ?? activeProject.wires
  const unfastenedWires = useMemo(
    () => wiresList.filter((w) => !isWireFullyTightened(w)),
    [wiresList],
  )
  const visibleWires = wireFilter === 'loose' ? unfastenedWires : wiresList

  const terminalComboOptions: readonly ComboboxOption[] = useMemo(
    () =>
      terminals.map((t) => ({
        value: t.id,
        label: t.label,
        group: formatDeviceDesignator(activeProject, t.componentId),
      })),
    [terminals, activeProject],
  )

  const clampWireOptions: readonly ComboboxOption[] = useMemo(
    () =>
      wiresList.map((w) => ({
        value: w.id,
        label: formatWireHumanLabel(activeProject, w),
        group: w.crossSectionMm2 >= 1.5 ? '主回路导线' : '控制回路导线',
      })),
    [wiresList, activeProject],
  )

  const suspectTargetOptions: readonly ComboboxOption[] = useMemo(() => {
    const opts: ComboboxOption[] = []
    for (const w of wiresList) {
      opts.push({
        value: w.id,
        label: `导线 ${formatWireHumanLabel(activeProject, w)}`,
        group: '柜内导线',
      })
    }
    for (const d of simSnap?.devices ?? []) {
      if (d.kind === 'THREE_PHASE_SOURCE') continue
      opts.push({ value: d.id, label: `元器件 ${d.designator}`, group: '低压元器件' })
      if (d.kind === 'CONTACTOR' || d.kind === 'RELAY' || d.kind === 'TIMER_RELAY') {
        opts.push({ value: `${d.id}:A1`, label: `线圈端子 ${d.designator}:A1`, group: '线圈与触点' })
        opts.push({
          value: `${d.id}:13-14`,
          label: `常开触点 ${d.designator}:13-14`,
          group: '线圈与触点',
        })
        opts.push({
          value: `${d.id}:21-22`,
          label: `常闭触点 ${d.designator}:21-22`,
          group: '线圈与触点',
        })
      }
      if (d.kind === 'THERMAL_RELAY') {
        opts.push({
          value: `${d.id}:95-96`,
          label: `常闭保护触点 ${d.designator}:95-96`,
          group: '线圈与触点',
        })
      }
    }
    return opts
  }, [wiresList, simSnap?.devices, activeProject])

  const targetLabelById = useMemo(() => {
    const m = new Map<string, string>()
    for (const o of suspectTargetOptions) m.set(o.value, o.label)
    return m
  }, [suspectTargetOptions])

  const effectiveSuspectTarget = suspectTargetId || suspectTargetOptions[0]?.value || ''
  const effectiveTeacherTarget = teacherTargetId || suspectTargetOptions[0]?.value || ''

  const breakers = Object.values(simSnap?.breakers ?? {})
  const motors = Object.values(simSnap?.motors ?? {})
  const timers = Object.values(simSnap?.timers ?? {})
  const thermals = Object.values(simSnap?.thermalRelays ?? {})
  const vfds = Object.values(simSnap?.vfds ?? {})
  const contactors = Object.values(simSnap?.contactors ?? {})
  const lamps = Object.values(simSnap?.lamps ?? {})
  const switches = (simSnap?.devices ?? []).filter(
    (d) => d.kind === 'PUSH_BUTTON' || d.kind === 'SELECTOR_SWITCH' || d.kind === 'LIMIT_SWITCH',
  )

  const handleAddDiagnosis = (): void => {
    if (!effectiveSuspectTarget) return
    setDiagnoses((prev) => [...prev, { targetId: effectiveSuspectTarget, kind: suspectKind }])
  }

  const handleSubmitTicket = async (): Promise<void> => {
    const report = await props.onSubmitTroubleshootingTicket(diagnoses)
    setScoreReport(report)
  }

  const handleExportExam = async (): Promise<void> => {
    if (teacherFaults.length === 0) {
      notify('请至少添加 1 个考核故障后再导出加密工程。', {
        id: 'exam-no-faults',
        severity: 'error',
      })
      return
    }
    if (teacherPassphrase.trim().length < 4) {
      notify('考核口令长度至少为 4 位。', {
        id: 'exam-passphrase-short',
        severity: 'error',
      })
      return
    }
    const encryptedFaults = await encryptFaultBundle(teacherFaults, teacherPassphrase.trim())
    const examProject: PlcProject = {
      ...activeProject,
      name: `${activeProject.name} [加密考核包]`,
      wires: [...wiresList],
      faults: [],
      encryptedFaults,
    }
    await props.onExportEncryptedExam(examProject)
  }

  // TAB 1: 操控 (Live Cabinet Control & Device Parameter Tuning)
  if (drawerTab === 'control') {
    return (
      <div className="flex flex-col gap-3 p-3">
        <section className="flex flex-col gap-1.5">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
            配电柜实时状态
          </h3>
          <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-y-1 rounded-sm border border-border bg-card p-2.5 text-xs">
            <dt className="text-muted-foreground">供电状态</dt>
            <dd
              className={cn(
                'mono font-semibold',
                simSnap?.mainPowerEnergized
                  ? 'text-[var(--signal-warn-text)]'
                  : 'text-[var(--signal-ok-text)]',
              )}
            >
              {simSnap?.mainPowerEnergized ? '合闸带电 (380/220 V)' : '已断电安全'}
            </dd>
            <dt className="text-muted-foreground">元件 / 导线</dt>
            <dd className="mono tabular text-foreground">
              {activeProject.components.length} 件 / {wiresList.length} 根
            </dd>
            <dt className="text-muted-foreground">工程存档</dt>
            <dd className="truncate text-foreground" title={activeFilePath ?? '未保存草稿'}>
              {activeFilePath ?? '未保存草稿'}
            </dd>
          </dl>
        </section>

        <Separator />

        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
            柜面开关与运行反馈
          </h3>

          {breakers.map((b) => {
            const des = formatDeviceDesignator(activeProject, b.id)
            return (
              <div
                key={b.id}
                className="flex items-center justify-between gap-2 rounded-sm border border-border bg-card px-2.5 py-1.5"
              >
                <span className="mono text-xs font-semibold text-foreground">
                  {des} {b.tripped ? '(保护脱扣)' : b.closed ? '合闸' : '分闸'}
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant={b.closed ? 'destructive' : 'default'}
                  onClick={() => props.onSetBreakerClosed(b.id, !b.closed)}
                >
                  {b.closed ? '拉闸断电' : '合闸上电'}
                </Button>
              </div>
            )
          })}

          {switches.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5">
              {switches.map((sw) => {
                const pressed = Boolean(simSnap?.switchesPressed[sw.id])
                return (
                  <Button
                    key={sw.id}
                    type="button"
                    size="xs"
                    variant={pressed ? 'default' : 'outline'}
                    className="mono justify-between px-2.5"
                    onPointerDown={() => props.onSetSwitchPressed(sw.id, true)}
                    onPointerUp={() => props.onSetSwitchPressed(sw.id, false)}
                    onPointerLeave={() => pressed && props.onSetSwitchPressed(sw.id, false)}
                  >
                    <span>{sw.designator}</span>
                    <span>{pressed ? '●' : '○'}</span>
                  </Button>
                )
              })}
            </div>
          )}

          {(contactors.length > 0 || lamps.length > 0) && (
            <div className="flex flex-wrap gap-1">
              {contactors.map((km) => (
                <Badge
                  key={km.id}
                  variant={km.energized ? 'default' : 'secondary'}
                  className="mono h-5.5 px-1.5 text-xs"
                >
                  {formatDeviceDesignator(activeProject, km.id)} {km.energized ? '吸合' : '释放'} (
                  {Math.round(km.coilVoltageV)} V)
                </Badge>
              ))}
              {lamps.map((hl) => (
                <Badge
                  key={hl.id}
                  variant={hl.lit ? 'default' : 'secondary'}
                  className="mono h-5.5 px-1.5 text-xs"
                >
                  {formatDeviceDesignator(activeProject, hl.id)} {hl.lit ? '亮灯' : '熄灭'}
                </Badge>
              ))}
            </div>
          )}

          {motors.map((m) => (
            <Card key={m.id} className="gap-2 py-2.5 shadow-none">
              <CardContent className="flex flex-col gap-2 px-2.5 py-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="mono text-xs font-semibold text-foreground">
                    {formatDeviceDesignator(activeProject, m.id)} · {Math.round(m.rpm)} rpm{' '}
                    {m.direction === 1 ? '正转' : m.direction === -1 ? '反转' : '停转'}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => props.onToggleMotorBox(m.id)}
                  >
                    {props.motorBoxOpenIds.has(m.id) ? '合盖' : '开接线盒'}
                  </Button>
                </div>

                {m.phaseLossDetected && (
                  <Alert variant="destructive" className="px-2 py-1.5">
                    <AlertTriangle className="size-3.5" />
                    <AlertDescription className="text-xs">
                      检测到缺相堵转，请立即拉闸排查主回路。
                    </AlertDescription>
                  </Alert>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">短接连片</span>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    spacing={0}
                    value={m.bridge}
                    onValueChange={(val) => {
                      if (val === 'Y' || val === 'DELTA' || val === 'NONE') {
                        props.onSetMotorBridge(m.id, val)
                      }
                    }}
                  >
                    <ToggleGroupItem value="Y" className="h-6 px-2 text-xs">
                      Y 星形
                    </ToggleGroupItem>
                    <ToggleGroupItem value="DELTA" className="h-6 px-2 text-xs">
                      △ 角形
                    </ToggleGroupItem>
                    <ToggleGroupItem value="NONE" className="h-6 px-2 text-xs">
                      无连片
                    </ToggleGroupItem>
                  </ToggleGroup>
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">负载转矩</span>
                    <span className="mono tabular text-foreground">
                      {m.loadTorqueNm.toFixed(1)} N·m
                    </span>
                  </div>
                  <Slider
                    min={0}
                    max={25}
                    step={0.5}
                    value={[m.loadTorqueNm]}
                    onValueChange={([v]) => {
                      if (v !== undefined) props.onSetMotorLoadTorque(m.id, v)
                    }}
                    aria-label="电机负载转矩"
                  />
                </div>
              </CardContent>
            </Card>
          ))}
        </section>

        {(vfds.length > 0 || timers.length > 0 || thermals.length > 0) && (
          <>
            <Separator />
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
                器件参数整定（点 3D 器件可就地调参）
              </h3>

              {timers.map((kt) => (
                <Card key={kt.id} className="gap-2 py-2.5 shadow-none">
                  <CardContent className="flex flex-col gap-2 px-2.5 py-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="mono text-xs font-semibold">
                        {formatDeviceDesignator(activeProject, kt.id)} ·{' '}
                        {kt.elapsedSeconds.toFixed(1)} / {kt.delaySeconds.toFixed(1)} s
                      </span>
                      <Badge variant={kt.upIndicatorOn ? 'default' : 'secondary'} className="h-5 text-xs">
                        {kt.upIndicatorOn ? '延时到' : '计时待命'}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <Select
                        value={kt.mode}
                        onValueChange={(v) =>
                          props.onSetTimerConfig(kt.id, { mode: v as 'ON_DELAY' | 'OFF_DELAY' })
                        }
                      >
                        <SelectTrigger aria-label={`${kt.id} 延时模式`} className="h-7 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ON_DELAY" className="text-xs">
                            通电延时
                          </SelectItem>
                          <SelectItem value="OFF_DELAY" className="text-xs">
                            断电延时
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        type="number"
                        min={0.5}
                        max={60}
                        step={0.5}
                        className="mono h-7 px-2 text-xs"
                        value={kt.delaySeconds}
                        aria-label={`${kt.id} 延时秒数`}
                        onChange={(e) =>
                          props.onSetTimerConfig(kt.id, {
                            delaySeconds: Number(e.target.value) || 1,
                          })
                        }
                      />
                    </div>
                  </CardContent>
                </Card>
              ))}

              {thermals.map((fr) => (
                <Card key={fr.id} className="gap-2 py-2.5 shadow-none">
                  <CardContent className="flex flex-col gap-2 px-2.5 py-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="mono text-xs font-semibold">
                        {formatDeviceDesignator(activeProject, fr.id)} · 热积累{' '}
                        {Math.min(100, Math.round(fr.heatRatio * 100))}%
                      </span>
                      <Badge
                        variant={fr.tripped ? 'destructive' : 'secondary'}
                        className="h-5 text-xs"
                      >
                        {fr.tripped ? '已脱扣' : '正常'}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">整定电流 (A)</span>
                        <Input
                          type="number"
                          min={0.5}
                          max={32}
                          step={0.5}
                          className="mono h-7 px-2 text-xs"
                          value={fr.ratedCurrentAmps}
                          onChange={(e) =>
                            props.onSetThermalConfig(fr.id, {
                              ratedCurrentAmps: Number(e.target.value) || 4.5,
                            })
                          }
                        />
                      </label>
                      <div className="flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">复位方式</span>
                        <Select
                          value={fr.resetMode}
                          onValueChange={(v) =>
                            props.onSetThermalConfig(fr.id, { resetMode: v as 'H' | 'A' })
                          }
                        >
                          <SelectTrigger aria-label={`${fr.id} 复位模式`} className="h-7 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="H" className="text-xs">
                              H 手动复位
                            </SelectItem>
                            <SelectItem value="A" className="text-xs">
                              A 自动复位
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => props.onTriggerThermalTest(fr.id)}
                      >
                        测试脱扣
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => props.onResetThermalRelay(fr.id)}
                      >
                        手动复位
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}

              {vfds.map((vfd) => (
                <Card key={vfd.id} className="gap-2 py-2.5 shadow-none">
                  <CardContent className="flex flex-col gap-2 px-2.5 py-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="mono text-xs font-semibold">
                        {formatDeviceDesignator(activeProject, vfd.id)} ·{' '}
                        {vfd.outputFreqHz.toFixed(1)} Hz
                      </span>
                      <Badge variant={vfd.powered ? 'default' : 'secondary'} className="h-5 text-xs">
                        {vfd.powered ? '上电就绪' : '待机'}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['P1', 'P2', 'P4', 'P5', 'P6', 'P7', 'P8'] as const).map((k) => (
                        <label key={k} className="flex flex-col gap-0.5">
                          <span className="mono text-xs text-muted-foreground">{k}</span>
                          <Input
                            type="number"
                            step={k === 'P7' || k === 'P8' ? 0.5 : 1}
                            className="mono h-7 px-2 text-xs"
                            value={vfd.params[k]}
                            onChange={(e) =>
                              props.onSetVfdParams(vfd.id, { [k]: Number(e.target.value) || 0 })
                            }
                          />
                        </label>
                      ))}
                      <div className="flex flex-col gap-0.5">
                        <span className="mono text-xs text-muted-foreground">P79</span>
                        <Select
                          value={String(vfd.params.P79)}
                          onValueChange={(v) =>
                            props.onSetVfdParams(vfd.id, { P79: Number(v) as 0 | 1 | 2 | 3 })
                          }
                        >
                          <SelectTrigger className="mono h-7 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="0" className="text-xs">
                              0 面板/外部
                            </SelectItem>
                            <SelectItem value="1" className="text-xs">
                              1 面板
                            </SelectItem>
                            <SelectItem value="2" className="text-xs">
                              2 外部
                            </SelectItem>
                            <SelectItem value="3" className="text-xs">
                              3 组合
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="default"
                        onClick={() => props.onSetVfdPu(vfd.id, { run: true, reverse: false })}
                      >
                        面板启动
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => props.onSetVfdPu(vfd.id, { run: false })}
                      >
                        面板停机
                      </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          ['stf', '正转 STF'],
                          ['str', '反转 STR'],
                          ['rh', '高速 RH'],
                          ['rm', '中速 RM'],
                          ['rl', '低速 RL'],
                        ] as const
                      ).map(([field, label]) => (
                        <Button
                          key={field}
                          type="button"
                          size="xs"
                          variant="outline"
                          className="mono"
                          onPointerDown={() => props.onSetVfdExternal(vfd.id, { [field]: true })}
                          onPointerUp={() => props.onSetVfdExternal(vfd.id, { [field]: false })}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </section>
          </>
        )}
      </div>
    )
  }

  // TAB 2: 装调 — Principle 5: Wired list AT TOP with untightened filter/tighten; DIN35 & Locator collapsed below
  if (drawerTab === 'assembly') {
    const selectedMountItem =
      MOUNTABLE_CABINET_CATALOG.find((c) => c.catalogId === selectedMountId) ??
      MOUNTABLE_CABINET_CATALOG[0]!

    return (
      <div className="flex flex-col gap-3 p-3">
        {/* TOP PRIORITY: Wired list with unfastened quick filter & ContextMenu */}
        <section className="flex flex-col gap-2" data-testid="assembly-wire-list-section">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
              已接导线清单（<span className="mono">{wiresList.length}</span>）
            </h3>
            {unfastenedWires.length > 0 && (
              <Button
                type="button"
                size="xs"
                variant="default"
                className="h-5.5 gap-1 px-1.5 text-xs"
                onClick={props.onTightenAllWires}
              >
                <Wrench className="size-3" />
                <span>一键紧固 ({unfastenedWires.length})</span>
              </Button>
            )}
          </div>

          {wiresList.length > 0 && (
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={wireFilter}
              onValueChange={(v) => {
                if (v === 'all' || v === 'loose') setWireFilter(v)
              }}
              className="w-full"
            >
              <ToggleGroupItem value="all" className="h-6.5 flex-1 text-xs">
                全部 ({wiresList.length})
              </ToggleGroupItem>
              <ToggleGroupItem value="loose" className="h-6.5 flex-1 text-xs">
                未紧固 ({unfastenedWires.length})
              </ToggleGroupItem>
            </ToggleGroup>
          )}

          {visibleWires.length === 0 ? (
            <p className="rounded-sm border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
              {wiresList.length === 0
                ? '当前柜内暂无导线，可点击 3D 或原理图两端端子开始布线。'
                : '所有已接导线螺钉均已紧固。'}
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-border/60 rounded-sm border border-border bg-card">
              {visibleWires.map((w) => {
                const tel = simSnap?.wires[w.id]
                const humanLabel = formatWireHumanLabel(activeProject, w)
                const loose = !isWireFullyTightened(w)
                return (
                  <ContextMenu key={w.id}>
                    <ContextMenuTrigger asChild>
                      <div
                        className="flex items-center justify-between gap-1.5 px-2 py-1.5 hover:bg-muted/50"
                        onMouseEnter={() => props.onWireHover(w.id)}
                        onMouseLeave={() => props.onWireHover(null)}
                      >
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="mono h-6 min-w-0 flex-1 justify-start truncate px-1 text-xs font-normal"
                          onClick={() => props.onWireSelect(w.id)}
                        >
                          <span className="truncate">{humanLabel}</span>
                        </Button>
                        <div className="flex shrink-0 items-center gap-1">
                          {loose && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="secondary"
                                  className="h-5.5 border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-1.5 text-xs text-[var(--signal-warn-text)]"
                                  onClick={() => props.onWireTighten(w.id)}
                                >
                                  紧固
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent side="top">拧紧两端接线螺钉</TooltipContent>
                            </Tooltip>
                          )}
                          {tel?.overcurrent && (
                            <Badge variant="destructive" className="h-5 px-1 text-xs">
                              过流
                            </Badge>
                          )}
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                className="size-5.5 text-muted-foreground hover:text-destructive"
                                onClick={() => props.onWireRemove(w.id)}
                                aria-label="拆除此导线"
                              >
                                <Trash2 className="size-3" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent side="top">断电拆除该导线（右键更多操作）</TooltipContent>
                          </Tooltip>
                        </div>
                      </div>
                    </ContextMenuTrigger>
                    <ContextMenuContent className="w-40">
                      <ContextMenuItem onClick={() => props.onWireSelect(w.id)}>
                        选中编辑 / 贴号管
                      </ContextMenuItem>
                      {loose && (
                        <ContextMenuItem onClick={() => props.onWireTighten(w.id)}>
                          紧固两端螺钉
                        </ContextMenuItem>
                      )}
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        variant="destructive"
                        onClick={() => props.onWireRemove(w.id)}
                      >
                        拆除此导线
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                )
              })}
            </div>
          )}
        </section>

        <Separator />

        {/* Collapsible: DIN35 Rail Mounting */}
        <Collapsible open={dinOpen} onOpenChange={setDinOpen}>
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="h-7 w-full justify-between px-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              <span className="flex items-center gap-1">
                {dinOpen ? (
                  <ChevronDown className="size-3.5" />
                ) : (
                  <ChevronRight className="size-3.5" />
                )}
                <span>DIN35 导轨装拆</span>
              </span>
              <Badge variant="secondary" className="mono h-4.5 px-1.5 text-xs">
                {activeProject.components.filter((c) => c.id !== 'src').length} 件
              </Badge>
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-2 pt-2">
            <Select value={selectedMountId} onValueChange={setSelectedMountId}>
              <SelectTrigger aria-label="选择待安装元器件" className="h-7.5 w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MOUNTABLE_CABINET_CATALOG.map((item) => (
                  <SelectItem key={item.catalogId} value={item.catalogId} className="text-xs">
                    {item.name} ({Math.round(item.widthM * 1000)} mm)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                size="xs"
                variant={props.pendingMountDevice ? 'default' : 'outline'}
                onClick={() =>
                  props.onSelectMountDevice(props.pendingMountDevice ? null : selectedMountItem)
                }
              >
                {props.pendingMountDevice ? '取消 3D 落位' : '3D 导轨选点'}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => props.onQuickAutoMount(selectedMountItem)}
              >
                自动空位安装
              </Button>
            </div>
            <div className="flex max-h-44 flex-col divide-y divide-border/60 overflow-y-auto rounded-sm border border-border bg-card">
              {activeProject.components
                .filter((c) => c.id !== 'src')
                .map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between px-2 py-1 text-xs"
                  >
                    <span className="mono font-medium">{c.designator}</span>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          className="h-5.5 px-1.5 text-xs"
                          onClick={() => props.onRemoveComponent(c.id)}
                        >
                          拆卸
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="left">断电且无关联导线时可卸下</TooltipContent>
                    </Tooltip>
                  </div>
                ))}
            </div>
          </CollapsibleContent>
        </Collapsible>

        <Separator />

        {/* Collapsible: Terminal Locator */}
        <Collapsible open={locatorOpen} onOpenChange={setLocatorOpen}>
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="h-7 w-full justify-between px-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              <span className="flex items-center gap-1">
                {locatorOpen ? (
                  <ChevronDown className="size-3.5" />
                ) : (
                  <ChevronRight className="size-3.5" />
                )}
                <span>三维端子快速定位</span>
              </span>
              <Badge variant="secondary" className="mono h-4.5 px-1.5 text-xs">
                {terminals.length}
              </Badge>
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-2 pt-2">
            <Input
              type="text"
              className="h-7 text-xs"
              placeholder="检索器件或端子如 KM1 / A1 / U1..."
              value={termFilter}
              onChange={(e) => setTermFilter(e.target.value)}
            />
            <div className="flex max-h-48 flex-col gap-1 overflow-y-auto">
              {filteredTerminals.slice(0, 48).map((item) => {
                const isFocused = focusedAnchor?.id === item.id
                return (
                  <Button
                    key={item.id}
                    type="button"
                    size="xs"
                    variant={isFocused ? 'secondary' : 'ghost'}
                    className={cn(
                      'h-6.5 w-full justify-between px-2 text-xs',
                      isFocused && 'bg-primary/10 text-primary',
                    )}
                    onClick={() => props.onTerminalClick(item)}
                  >
                    <span className="mono truncate">{item.label}</span>
                    <span className="text-xs text-muted-foreground">
                      {props.activeTool === 'wire'
                        ? '接线'
                        : props.activeTool === 'screwdriver'
                          ? '紧固'
                          : props.activeTool === 'probe'
                            ? '验电'
                            : isFocused
                              ? '焦点'
                              : '定位'}
                    </span>
                  </Button>
                )
              })}
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>
    )
  }

  // TAB 3: 仪表 — Principle 4: DSEG7 LCD Card + inline [立即拉闸断电] & [更换熔断器] on FUSE ERR
  if (drawerTab === 'meter') {
    const activeMeterMeta = METER_RANGES.find((r) => r.id === meterRange) ?? METER_RANGES[1]!
    const fuseBlown = Boolean(meterReading?.fuseBlown || simSnap?.audit.multimeterFuseBlown)
    const isLivePower = Boolean(simSnap?.mainPowerEnergized)
    const lcd = formatSiLcdReading(meterReading, meterRange, fuseBlown)

    return (
      <div className="flex flex-col gap-3 p-3">
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
            数字万用表
          </h3>

          <Card
            className={cn(
              'gap-1.5 border py-2.5 shadow-none',
              fuseBlown
                ? 'border-[var(--signal-err)] bg-[#2a0f13]'
                : 'border-[var(--meter-lcd-border)] bg-[var(--meter-lcd-bg)]',
            )}
          >
            <CardContent className="flex flex-col gap-1 px-3 py-0">
              <span
                className={cn(
                  'text-xs font-medium',
                  fuseBlown ? 'text-[#fca5a5]' : 'text-[var(--meter-lcd-muted)]',
                )}
              >
                {fuseBlown
                  ? '熔断保护 · 禁止带电测电阻'
                  : `${activeMeterMeta.title}${meterReading?.continuityBeep ? ' · 蜂鸣导通' : ''}`}
              </span>
              <div
                className="flex items-baseline justify-end gap-1.5 pt-0.5"
                data-testid="dmm-lcd-value"
              >
                <span
                  className={cn(
                    'lcd-font text-2xl leading-none tracking-wider',
                    fuseBlown ? 'text-[#fecaca]' : 'text-[var(--meter-lcd-fg)]',
                  )}
                >
                  {lcd.value}
                </span>
                {lcd.unit && (
                  <span
                    className={cn(
                      'mono text-xs font-semibold',
                      fuseBlown ? 'text-[#fca5a5]' : 'text-[var(--meter-lcd-muted)]',
                    )}
                  >
                    {lcd.unit}
                  </span>
                )}
              </div>
            </CardContent>
          </Card>

          {fuseBlown && (
            <div
              className="grid grid-cols-2 gap-1.5"
              data-testid="dmm-fuse-recovery-actions"
            >
              <Button
                type="button"
                size="xs"
                variant="destructive"
                disabled={!isLivePower}
                className="gap-1"
                onClick={props.onPowerOffAll}
              >
                <Power className="size-3" />
                <span>立即拉闸断电</span>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="default"
                className="gap-1"
                onClick={props.onResetMultimeterFuse}
              >
                <RotateCcw className="size-3" />
                <span>更换熔断器</span>
              </Button>
            </div>
          )}

          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={0}
            value={meterRange}
            onValueChange={(v) => {
              if (v) props.onSetMeterRange(v as MultimeterMode)
            }}
            aria-label="万用表量程"
            className="w-full"
          >
            {METER_RANGES.map((r) => (
              <ToggleGroupItem
                key={r.id}
                value={r.id}
                className="h-7 flex-1 px-1 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                {r.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <p className="text-xs leading-relaxed text-muted-foreground">
            点 3D 或原理图端子：左键放<strong className="text-foreground">红笔 (+)</strong>
            ，Shift+左键放<strong className="text-foreground">黑笔 (COM)</strong>
          </p>

          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted-foreground">红表笔 (+)</span>
              <Combobox
                ariaLabel="红表笔端子"
                value={props.redProbeKey}
                options={terminalComboOptions}
                placeholder="搜索或选择红笔测点"
                emptyOptionLabel="未搭接"
                onChange={props.onSetRedProbe}
              />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted-foreground">黑表笔 (COM)</span>
              <Combobox
                ariaLabel="黑表笔端子"
                value={props.blackProbeKey}
                options={terminalComboOptions}
                placeholder="搜索或选择黑笔测点"
                emptyOptionLabel="未搭接"
                onChange={props.onSetBlackProbe}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="flex">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={!focusedAnchor}
                    className="w-full px-1 text-xs"
                    onClick={() => focusedAnchor && props.onSetRedProbe(focusedAnchor.id)}
                  >
                    焦点→红笔
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top">
                {focusedAnchor ? `将红笔搭至 ${focusedAnchor.label}` : '请先在 3D 视口选中端子焦点'}
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <span className="flex">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={!focusedAnchor}
                    className="w-full px-1 text-xs"
                    onClick={() => focusedAnchor && props.onSetBlackProbe(focusedAnchor.id)}
                  >
                    焦点→黑笔
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top">
                {focusedAnchor ? `将黑笔搭至 ${focusedAnchor.label}` : '请先在 3D 视口选中端子焦点'}
              </TooltipContent>
            </Tooltip>

            <Button
              type="button"
              size="xs"
              variant={props.probePinned ? 'default' : 'outline'}
              className="px-1 text-xs"
              onClick={props.onToggleProbePinned}
            >
              {props.probePinned ? '已夹持' : '夹持锁定'}
            </Button>
          </div>

          {terminals.some((t) => t.id.endsWith(':N') || t.id.endsWith(':PE')) && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => {
                const refTerm =
                  terminals.find((t) => t.id.endsWith(':N')) ??
                  terminals.find((t) => t.id.endsWith(':PE'))
                if (refTerm) props.onSetBlackProbe(refTerm.id)
              }}
            >
              黑笔鳄鱼夹固定至 N 零线
            </Button>
          )}
        </section>

        <Separator />

        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
            钳形电流表与光电转速表
          </h3>

          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">钳形表卡测导线</span>
            <Combobox
              ariaLabel="钳形表导线选择"
              value={props.clampWireId || null}
              options={clampWireOptions}
              placeholder="检索或点 3D 导线..."
              emptyOptionLabel="未卡测"
              onChange={(v) => props.onSelectClampWire(v ?? '')}
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <Card className="gap-1 border-[var(--meter-lcd-border)] bg-[var(--meter-lcd-bg)] py-2 shadow-none">
              <CardContent className="flex flex-col gap-0.5 px-2.5 py-0">
                <span className="text-xs text-[var(--meter-lcd-muted)]">钳表电流</span>
                <div className="flex items-baseline justify-end gap-1">
                  <span className="lcd-font text-lg text-[var(--meter-lcd-fg)]">
                    {clampAmps.toFixed(2)}
                  </span>
                  <span className="mono text-xs text-[var(--meter-lcd-muted)]">A</span>
                </div>
              </CardContent>
            </Card>
            <Card className="gap-1 border-[var(--meter-lcd-border)] bg-[var(--meter-lcd-bg)] py-2 shadow-none">
              <CardContent className="flex flex-col gap-0.5 px-2.5 py-0">
                <span className="text-xs text-[var(--meter-lcd-muted)]">电机转速</span>
                <div className="flex items-baseline justify-end gap-1">
                  <span className="lcd-font text-lg text-[var(--meter-lcd-fg)]">
                    {Math.round(tachoRpm)}
                  </span>
                  <span className="mono text-xs text-[var(--meter-lcd-muted)]">rpm</span>
                </div>
              </CardContent>
            </Card>
          </div>

          {motors.length > 1 && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">测速目标电机</span>
              <Select value={props.tachoMotorId} onValueChange={props.onSelectTachoMotor}>
                <SelectTrigger aria-label="转速表电机选择" className="mono h-7 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {motors.map((m) => (
                    <SelectItem key={m.id} value={m.id} className="mono text-xs">
                      {formatDeviceDesignator(activeProject, m.id)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-y-1 rounded-sm border border-border bg-card p-2 text-xs">
            <dt className="text-muted-foreground">验电笔氖管</dt>
            <dd
              className={cn(
                'mono font-medium',
                props.voltageProbeLit ? 'text-[var(--signal-err-text)]' : 'text-foreground',
              )}
            >
              {props.voltageProbeKey
                ? props.voltageProbeLit
                  ? '亮灯 (≥ 50 V)'
                  : '熄灭 (安全)'
                : '切至验电笔点击端子'}
            </dd>
          </dl>

          {focusedAnchor && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => props.onVoltageTestTerminal(focusedAnchor.id)}
            >
              验电笔检测当前焦点 ({focusedAnchor.label})
            </Button>
          )}
        </section>
      </div>
    )
  }

  // TAB 4: 排故 (Zero-Jargon Troubleshooting & Encrypted Exam)
  if (drawerTab === 'fault') {
    const audit = simSnap?.audit
    const injectDisabled = audit
      ? !audit.canInjectPracticeFault
      : Boolean(activeProject.encryptedFaults)
    return (
      <div className="flex flex-col gap-3 p-3">
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
            故障排查与考核状态
          </h3>
          <dl className="grid grid-cols-[84px_minmax(0,1fr)] gap-y-1 rounded-sm border border-border bg-card p-2.5 text-xs">
            <dt className="text-muted-foreground">当前故障题数</dt>
            <dd className="mono tabular text-foreground">
              {audit?.totalFaultCount ?? 0} 处（答案隔离）
            </dd>
            <dt className="text-muted-foreground">工艺规范</dt>
            <dd className="text-foreground">
              {constructionMode === 'strict' ? '规范施工档' : '高效联调档'}
            </dd>
            <dt className="text-muted-foreground">安全违章记录</dt>
            <dd className="mono tabular text-foreground">
              {audit?.liveSafetyViolationCount ?? 0} 次
            </dd>
            <dt className="text-muted-foreground">修复后复测</dt>
            <dd className="text-foreground" data-testid="fault-repair-retest-status">
              {!audit?.hasActiveAssessment
                ? '待注入故障题'
                : !audit.allFaultsCleared
                  ? audit.remainingFaultCount < audit.totalFaultCount
                    ? `部分修复（已修 ${audit.totalFaultCount - audit.remainingFaultCount}/${audit.totalFaultCount} 处）`
                    : '尚未完成断电修复'
                  : audit.hasPostRepairMeasurement
                    ? '已完成修复后合闸复测'
                    : '已清除故障，待合闸复测'}
            </dd>
          </dl>

          <Tooltip>
            <TooltipTrigger asChild>
              <span className="flex">
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  disabled={injectDisabled}
                  className="w-full"
                  onClick={props.onInjectRandomFault}
                >
                  {injectDisabled ? '考核会话已锁定' : '随机注入 1 处实训隐藏故障'}
                </Button>
              </span>
            </TooltipTrigger>
            {injectDisabled && (
              <TooltipContent side="top">教师加密考核进行中，禁止随机练习覆盖考题</TooltipContent>
            )}
          </Tooltip>

          {activeProject.encryptedFaults && (
            <Card className="gap-1.5 py-2 shadow-none">
              <CardContent className="flex flex-col gap-1.5 px-2.5 py-0">
                <p className="text-xs font-semibold text-foreground">已载入加密考核题包</p>
                <div className="flex gap-1.5">
                  <Input
                    type="password"
                    className="h-7 flex-1 text-xs"
                    placeholder="输入教师考核口令"
                    value={examPassphrase}
                    onChange={(e) => setExamPassphrase(e.target.value)}
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    onClick={() => void props.onUnlockEncryptedExam(examPassphrase)}
                  >
                    解锁考题
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </section>

        <Separator />

        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
            排故诊断工单与断电修复
          </h3>
          <p className="text-xs leading-relaxed text-muted-foreground">
            可直接点击 3D 柜面或原理图中的元器件，快速填入下方疑似故障点。
          </p>

          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">疑似故障点</span>
            <Combobox
              ariaLabel="疑似故障目标"
              value={effectiveSuspectTarget || null}
              options={suspectTargetOptions}
              placeholder="搜索器件、触点或导线..."
              onChange={(v) => v && setSuspectTargetId(v)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">故障现象与类型</span>
            <Select
              value={suspectKind}
              onValueChange={(v) => setSuspectKind(v as FaultDecoratorKind)}
            >
              <SelectTrigger aria-label="故障类型判定" className="h-7.5 w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(FAULT_KIND_LABELS) as FaultDecoratorKind[]).map((k) => (
                  <SelectItem key={k} value={k} className="text-xs">
                    {FAULT_KIND_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <Button type="button" size="xs" variant="outline" onClick={handleAddDiagnosis}>
              加入诊断清单
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() =>
                effectiveSuspectTarget && void props.onRepairFaultTarget(effectiveSuspectTarget)
              }
            >
              断电修复该目标
            </Button>
          </div>

          {diagnoses.length > 0 && (
            <div className="flex flex-col divide-y divide-border/60 rounded-sm border border-border bg-card">
              {diagnoses.map((d, idx) => (
                <div
                  key={`${d.targetId}-${d.kind}-${idx}`}
                  className="flex items-center justify-between gap-1.5 px-2 py-1.5 text-xs"
                >
                  <span className="truncate text-foreground">
                    {targetLabelById.get(d.targetId) ?? d.targetId} · {FAULT_KIND_LABELS[d.kind]}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="h-5.5 shrink-0 px-1.5 text-xs"
                    onClick={() => setDiagnoses((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    移出
                  </Button>
                </div>
              ))}
            </div>
          )}

          {/* Irreversible grading action guarded by shadcn AlertDialog (DESIGN.md Principle 6) */}
          <AlertDialog>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="flex">
                  <AlertDialogTrigger asChild>
                    <Button
                      type="button"
                      size="xs"
                      variant="default"
                      disabled={!audit?.canSubmitTicket}
                      className="w-full"
                    >
                      {audit?.examLocked
                        ? '请先输入教师口令解锁考题'
                        : !audit?.canSubmitTicket
                          ? '当前无待排查故障'
                          : '提交排故工单并评分'}
                    </Button>
                  </AlertDialogTrigger>
                </span>
              </TooltipTrigger>
              {!audit?.canSubmitTicket && (
                <TooltipContent side="top">
                  {audit?.examLocked ? '请先输入教师口令解锁加密考核题包' : '请先注入故障后再提交工单'}
                </TooltipContent>
              )}
            </Tooltip>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>确认提交排故工单并评分？</AlertDialogTitle>
                <AlertDialogDescription>
                  当前诊断清单共有 {diagnoses.length} 项记录。提交后系统将按故障定位命中率、安全违章与修复复测证据立即计算成绩。
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>继续排查</AlertDialogCancel>
                <AlertDialogAction onClick={() => void handleSubmitTicket()}>
                  确认提交评分
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          {scoreReport && (
            <Card className="gap-1.5 py-2.5 shadow-none" data-testid="troubleshooting-score-card">
              <CardContent className="flex flex-col gap-1.5 px-2.5 py-0">
                <div className="flex items-center justify-between">
                  <strong className="mono text-sm">得分 {scoreReport.score} / 100</strong>
                  <Badge variant={scoreReport.passed ? 'default' : 'destructive'} className="h-5 text-xs">
                    {scoreReport.passed ? '考核通过' : '未达标'}
                  </Badge>
                </div>
                <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-y-0.5 text-xs">
                  <dt className="text-muted-foreground">定位命中</dt>
                  <dd className="mono text-foreground">
                    {scoreReport.hitCount} / {scoreReport.totalFaults} (
                    {Math.round(scoreReport.hitRate * 100)}%)
                  </dd>
                  <dt className="text-muted-foreground">误换扣分</dt>
                  <dd className="mono text-foreground">-{scoreReport.misreplacedPenalty}</dd>
                  <dt className="text-muted-foreground">违章扣分</dt>
                  <dd className="mono text-foreground">-{scoreReport.safetyViolationPenalty}</dd>
                </dl>
              </CardContent>
            </Card>
          )}
        </section>

        <Separator />

        <Collapsible open={teacherOpen} onOpenChange={setTeacherOpen}>
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="h-7 w-full justify-between px-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              <span className="flex items-center gap-1">
                {teacherOpen ? (
                  <ChevronDown className="size-3.5" />
                ) : (
                  <ChevronRight className="size-3.5" />
                )}
                <span>教师加密考卷出题</span>
              </span>
              {teacherFaults.length > 0 && (
                <Badge variant="secondary" className="mono h-4.5 px-1.5 text-xs">
                  {teacherFaults.length}
                </Badge>
              )}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-2 pt-2">
            <Combobox
              ariaLabel="教师设障目标"
              value={effectiveTeacherTarget || null}
              options={suspectTargetOptions}
              placeholder="选择设障目标..."
              onChange={(v) => v && setTeacherTargetId(v)}
            />
            <Select
              value={teacherKind}
              onValueChange={(v) => setTeacherKind(v as FaultDecoratorKind)}
            >
              <SelectTrigger aria-label="教师设障类型" className="h-7.5 w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(FAULT_KIND_LABELS) as FaultDecoratorKind[]).map((k) => (
                  <SelectItem key={k} value={k} className="text-xs">
                    {FAULT_KIND_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => {
                if (!effectiveTeacherTarget) return
                setTeacherFaults((prev) => [
                  ...prev,
                  {
                    id: `exam_f_${prev.length + 1}`,
                    targetId: effectiveTeacherTarget,
                    kind: teacherKind,
                  },
                ])
              }}
            >
              添加考核故障（已设 {teacherFaults.length} 项）
            </Button>
            <Input
              type="password"
              className="h-7 text-xs"
              placeholder="设置考核口令（至少 4 位）"
              value={teacherPassphrase}
              onChange={(e) => setTeacherPassphrase(e.target.value)}
            />
            <Button
              type="button"
              size="xs"
              variant="default"
              onClick={() => void handleExportExam()}
            >
              导出加密考核工程
            </Button>
          </CollapsibleContent>
        </Collapsible>
      </div>
    )
  }

  // TAB 5: 百科 (3D Device Pedia Quick Jump)
  if (drawerTab === 'pedia') {
    const mountedPediaIds = Array.from(
      new Set(activeProject.components.map((c) => resolvePediaIdForCatalogId(c.catalogId))),
    )
    const mountedEntries = mountedPediaIds
      .map((id) => DEVICE_PEDIA_CATALOG.find((e) => e.id === id))
      .filter((e): e is NonNullable<typeof e> => Boolean(e))

    return (
      <div className="flex flex-col gap-3 p-3">
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
            当前工位元器件拆解
          </h3>
          <div className="flex flex-col divide-y divide-border/60 rounded-sm border border-border bg-card">
            {mountedEntries.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
              >
                <span className="truncate">
                  <strong className="mono text-primary">{entry.gbSymbol}</strong> · {entry.name}
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-6 shrink-0 px-2 text-xs"
                  onClick={() => props.onOpenPedia(entry.id)}
                >
                  {hasInstalledPediaModel(entry.id) ? '3D 拆解' : '查阅'}
                </Button>
              </div>
            ))}
          </div>

          <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-y-1 rounded-sm border border-border bg-card p-2 text-xs">
            <dt className="text-muted-foreground">百科总量</dt>
            <dd className="mono tabular text-foreground">
              {DEVICE_PEDIA_FAMILIES.length} 大类 · {DEVICE_PEDIA_CATALOG.length} 种
            </dd>
          </dl>
        </section>

        <Button
          type="button"
          size="sm"
          variant="default"
          className="w-full text-xs"
          onClick={() => props.onOpenPedia(mountedEntries[0]?.id ?? 'contactor-ac')}
        >
          打开 3D 元器件拆解百科
        </Button>
      </div>
    )
  }

  // Automation tabs: `plc` (联调) or `monitor` (监控)
  return (
    <PlcGatewayTab
      section={drawerTab === 'monitor' ? 'monitor' : 'plc'}
      activeProject={activeProject}
      simSnap={simSnap}
      plcConfig={props.plcConfig}
      isSoftIoTopbarActive={props.isSoftIoTopbarActive}
      onUpdatePlcConfig={props.onUpdatePlcConfig}
      onSelectDriver={props.onSelectDriver}
      onSwitchAutomationScene={props.onSwitchAutomationScene}
      onConnectSidecar={props.onConnectSidecar}
      onConnectMockExternal={props.onConnectMockExternal}
      onToggleMockCpuRun={props.onToggleMockCpuRun}
      onSimulateExternalCrash={props.onSimulateExternalCrash}
      onDisconnectToBuiltin={props.onDisconnectToBuiltin}
      onToggleBuiltinRun={props.onToggleBuiltinRun}
      onResetAutomationScene={props.onResetAutomationScene}
      onSetSimSpeed={props.onSetSimSpeed}
      onSetOperatorControl={props.onSetOperatorControl}
      onApplyRecommendedTemplate={props.onApplyRecommendedTemplate}
      onOpenIoModal={props.onOpenIoModal}
      onOpenHmiModal={props.onOpenHmiModal}
    />
  )
}
