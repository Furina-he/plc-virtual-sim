import { useMemo, useState } from 'react'
import {
  resolveDriverIoProfile,
  type PlcBrand,
  type PlcConnectionConfig,
  type PlcDriverKind,
  type PlcProject,
} from '@plc-sim/core'
import {
  BENCHMARK_AUTOMATION_SCENE_IDS,
  getBenchmarkSceneDefinition,
  getOfflineTemplateStSource,
  isBenchmarkAutomationSceneId,
  type BenchmarkAutomationSceneId,
  type SimSpeedMultiplier,
} from '@plc-sim/sim-worker'
import { AUTOMATION_SCENES, buildPlcOfflineTemplatePackage } from '@plc-sim/training-packs'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  FileDown,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
} from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { notify } from '@/lib/notify'
import {
  buildPlcConnectionStepDiagnostics,
  isLikelyLocalAddress,
  isSiemensG1NetToPlcSim,
  resolveEffectivePort102Probe,
  resolveFirstErrorDisplay,
  type SidecarEnvProbeViewState,
  type SidecarLaunchState,
} from '@/lib/plc-gateway-diagnostics'
import { resolvePlcConnectionPresentation } from '@/lib/plc-status-presentation'
import { cn } from '@/lib/utils'
import type { SerializedCircuitSnapshot } from '@/worker/sim-protocol'

function downloadTemplateArtifact(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export interface PlcGatewayTabProps {
  readonly section?: 'plc' | 'monitor'
  readonly activeProject: PlcProject
  readonly simSnap: SerializedCircuitSnapshot | null
  readonly plcConfig: PlcConnectionConfig
  readonly isSoftIoTopbarActive?: boolean
  readonly sidecarLaunchState?: SidecarLaunchState
  readonly envProbeState?: SidecarEnvProbeViewState
  readonly onRefreshEnvProbe?: () => Promise<void>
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

const DRIVER_OPTIONS: readonly { id: PlcDriverKind; label: string }[] = [
  { id: 'BUILTIN_IEC', label: '内置教学软 PLC（免外部软件）' },
  { id: 'SIEMENS_PLCSIM', label: '西门子博途仿真（PLCSIM / NetToPLCSim）' },
  { id: 'SIEMENS_S7_TCP', label: '西门子实体 PLC 以太网（S7 协议）' },
  { id: 'MITSUBISHI_GX_SIM2', label: '三菱 GX Simulator2（MX Component）' },
  { id: 'MITSUBISHI_MC_TCP', label: '三菱实体 PLC 以太网（MC 3E / Modbus）' },
]

export function PlcGatewayTab(props: PlcGatewayTabProps) {
  const { activeProject, simSnap, plcConfig } = props
  const section = props.section ?? 'plc'
  const [showSource, setShowSource] = useState(false)
  const [showWatch, setShowWatch] = useState(true)
  const [externalExtrasOpen, setExternalExtrasOpen] = useState(false)
  const [exportingDiag, setExportingDiag] = useState(false)

  const automation = simSnap?.automation ?? null
  const bridge = simSnap?.plcBridge
  const activeDriver = activeProject.driver
  const profile = useMemo(() => resolveDriverIoProfile(activeDriver), [activeDriver])
  const isExternal = activeDriver !== 'BUILTIN_IEC'
  const isG1NetToPlcSim = isSiemensG1NetToPlcSim(activeDriver, plcConfig)
  const effectiveSpeed = Math.round((simSnap?.upiHeader.simSpeedPermille ?? 1000) / 1000)
  const effectiveSiemensHost =
    plcConfig.host ?? (activeDriver === 'SIEMENS_PLCSIM' ? '127.0.0.1' : '192.168.0.1')
  const g1HostIsLocal =
    !isG1NetToPlcSim ||
    isLikelyLocalAddress(effectiveSiemensHost, props.envProbeState?.report?.localIpv4Addresses)
  const effectivePort102Probe = useMemo(
    () => resolveEffectivePort102Probe(bridge, props.envProbeState?.report ?? null),
    [bridge, props.envProbeState?.report],
  )
  const detectedNetToListenerIp = useMemo(
    () =>
      effectivePort102Probe?.listeners?.find((l) => l.kind === 'nettoplcsim')?.localAddress ?? null,
    [effectivePort102Probe],
  )
  const connectionSteps = useMemo(
    () =>
      isExternal
        ? buildPlcConnectionStepDiagnostics({
            driver: activeDriver,
            plcConfig,
            bridge,
            sidecarLaunch: props.sidecarLaunchState,
            envProbe: props.envProbeState,
          })
        : [],
    [activeDriver, bridge, isExternal, plcConfig, props.envProbeState, props.sidecarLaunchState],
  )
  const firstError = useMemo(
    () =>
      isExternal
        ? resolveFirstErrorDisplay({
            bridge,
            sidecarLaunch: props.sidecarLaunchState,
          })
        : null,
    [bridge, isExternal, props.sidecarLaunchState],
  )

  const handleExportHilDiagnostic = async () => {
    if (exportingDiag) return
    setExportingDiag(true)
    try {
      const desktop = window.plcDesktop
      const [runtimeInfo, sidecarLogs, envProbe] = await Promise.all([
        desktop?.getRuntimeInfo().catch(() => null) ?? Promise.resolve(null),
        desktop?.sidecar.getLogs?.().catch(() => null) ?? Promise.resolve(null),
        desktop?.sidecar.probeEnv?.('x64').catch(() => null) ?? Promise.resolve(null),
      ])
      const sceneId = automation?.sceneId ?? activeProject.sceneId
      const payload = {
        schemaVersion: 2,
        generatedAtIso: new Date().toISOString(),
        sceneId,
        driver: activeProject.driver,
        wiringMode: activeProject.wiringMode,
        plcConfig,
        ioMappingCount: activeProject.ioMappings.length,
        ioMappings: activeProject.ioMappings,
        plcBridge: simSnap?.plcBridge ?? null,
        sidecarLaunchState: props.sidecarLaunchState ?? null,
        connectionSteps,
        firstError,
        upiHeader: simSnap?.upiHeader ?? null,
        runtimeInfo,
        envProbe,
        sidecarLogs,
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      downloadTemplateArtifact(
        `plc-hil-diagnostic-${sceneId}-${stamp}.json`,
        JSON.stringify(payload, null, 2),
        'application/json;charset=utf-8',
      )
      notify('已导出 PLC 联调诊断日志（JSON）', {
        id: 'export-hil-diag',
        severity: 'info',
      })
    } finally {
      setExportingDiag(false)
    }
  }

  const sceneDef = automation ? getBenchmarkSceneDefinition(automation.sceneId) : null
  const effectiveDisplayDriver =
    bridge?.driver && bridge.driver !== 'BUILTIN_IEC' ? bridge.driver : activeDriver
  const badge = resolvePlcConnectionPresentation({
    driver: effectiveDisplayDriver,
    bridgeState: bridge?.state ?? 'Configured',
    builtinPlcRunning: Boolean(automation?.builtinPlcRunning),
    rttUs: bridge?.lastRttUs ?? simSnap?.upiHeader.sidecarRttUs ?? 0,
    diagnosticMessage: bridge?.diagnosticMessage,
  })

  const benchmarkScenes = useMemo(
    () =>
      AUTOMATION_SCENES.filter((s) =>
        (BENCHMARK_AUTOMATION_SCENE_IDS as readonly string[]).includes(s.id),
      ),
    [],
  )

  const watchEntries = useMemo(
    () => Object.entries(automation?.builtinWatch ?? {}).slice(0, 24),
    [automation?.builtinWatch],
  )

  const dotToneClass =
    badge.tone === 'ok'
      ? 'bg-[var(--signal-ok)]'
      : badge.tone === 'warn'
        ? 'bg-[var(--signal-warn)]'
        : badge.tone === 'err'
          ? 'bg-[var(--signal-err)]'
          : 'bg-muted-foreground/60'

  if (section === 'monitor') {
    if (!automation || !sceneDef) {
      return (
        <div className="flex flex-col gap-2 p-3">
          <h3 className="text-xs font-semibold text-foreground">工艺运行监控</h3>
          <p className="text-xs leading-relaxed text-muted-foreground">
            请先加载一项 PLC 自动化场景（A-01 ~ A-20）查看实时工艺与变量监控。
          </p>
        </div>
      )
    }

    const metrics = automation.sceneSnapshot.metrics

    return (
      <div className="flex flex-col gap-3 p-3">
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
            实时工艺指标与联锁
          </h3>
          <div className="grid grid-cols-2 gap-1.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="flex">
                  <Button
                    type="button"
                    size="xs"
                    variant={automation.builtinPlcRunning ? 'destructive' : 'default'}
                    disabled={isExternal}
                    className="w-full gap-1"
                    onClick={() => props.onToggleBuiltinRun(!automation.builtinPlcRunning)}
                  >
                    {automation.builtinPlcRunning ? (
                      <Pause className="size-3" />
                    ) : (
                      <Play className="size-3" />
                    )}
                    <span>
                      {automation.builtinPlcRunning
                        ? automation.builtinPlcProgramSource === 'student'
                          ? '暂停我的程序'
                          : '暂停示范'
                        : '运行标准示范'}
                    </span>
                  </Button>
                </span>
              </TooltipTrigger>
              {isExternal && (
                <TooltipContent side="top">外联 PLC 模式下由外部控制器驱动扫描</TooltipContent>
              )}
            </Tooltip>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="gap-1"
              onClick={props.onResetAutomationScene}
            >
              <RotateCcw className="size-3" />
              <span>复位场景</span>
            </Button>
          </div>

          <dl className="grid grid-cols-[92px_minmax(0,1fr)] gap-y-1.5 rounded-sm border border-border bg-card p-2.5 text-xs">
            <dt className="text-muted-foreground">当前工艺阶段</dt>
            <dd className="truncate font-medium text-foreground">{metrics.phaseLabel}</dd>
            <dt className="text-muted-foreground">完成循环数</dt>
            <dd className="mono tabular text-foreground">{metrics.completedCycles} 次</dd>
            {metrics.towerLevelPct !== undefined && (
              <>
                <dt className="text-muted-foreground">
                  {metrics.poolLevelPct !== undefined ? '水塔 / 水池' : '容器液位'}
                </dt>
                <dd className="mono tabular text-foreground">
                  {metrics.towerLevelPct}%
                  {metrics.poolLevelPct !== undefined ? ` / ${metrics.poolLevelPct}%` : ''}
                </dd>
              </>
            )}
            {metrics.reactorTempC !== undefined && (
              <>
                <dt className="text-muted-foreground">反应釜温压</dt>
                <dd className="mono tabular text-foreground">
                  {metrics.reactorTempC.toFixed(1)} ℃ ·{' '}
                  {metrics.reactorPressureMpa?.toFixed(3)} MPa
                </dd>
              </>
            )}
            {metrics.pipePressureMpa !== undefined && (
              <>
                <dt className="text-muted-foreground">母管压力 / 泵组</dt>
                <dd className="mono tabular text-foreground">
                  {metrics.pipePressureMpa.toFixed(3)} MPa · {metrics.activePumpCount ?? 0} 泵
                </dd>
              </>
            )}
            {metrics.elevatorFloor !== undefined && (
              <>
                <dt className="text-muted-foreground">轿厢楼层 / 门位</dt>
                <dd className="mono tabular text-foreground">
                  {metrics.elevatorFloor}F · 门开度{' '}
                  {Math.round((metrics.elevatorDoorOpen01 ?? 0) * 100)}%
                </dd>
              </>
            )}
            {metrics.cartStation !== undefined && (
              <>
                <dt className="text-muted-foreground">小车工位</dt>
                <dd className="mono tabular text-foreground">{metrics.cartStation}# 工位</dd>
              </>
            )}
            {metrics.packedBoxCount !== undefined && (
              <>
                <dt className="text-muted-foreground">装箱计数</dt>
                <dd className="mono tabular text-foreground">
                  {metrics.packedBoxCount} 箱（当前 {metrics.itemsInCurrentBox ?? 0} 件）
                </dd>
              </>
            )}
            {metrics.grinderChuckActive !== undefined && (
              <>
                <dt className="text-muted-foreground">电磁吸盘状态</dt>
                <dd className="mono text-foreground">
                  {metrics.grinderChuckActive ? '吸合安全' : '未充磁 / 欠流'}
                </dd>
              </>
            )}
            {metrics.mailSortedCounts !== undefined && (
              <>
                <dt className="text-muted-foreground">分拣计数 A/B/C</dt>
                <dd className="mono tabular text-foreground">
                  {metrics.mailSortedCounts.join(' / ')}
                </dd>
              </>
            )}
            {metrics.motorRpm !== undefined && (
              <>
                <dt className="text-muted-foreground">电机转速</dt>
                <dd className="mono tabular text-foreground">
                  {metrics.motorRpm} rpm
                  {metrics.vfdOutputFreqHz !== undefined
                    ? ` (${metrics.vfdOutputFreqHz.toFixed(1)} Hz)`
                    : ''}
                </dd>
              </>
            )}
          </dl>

          {automation.sceneSnapshot.safety.activeAlarms.length > 0 ? (
            <div className="flex flex-col gap-1.5" data-testid="safety-monitor-alarms">
              {automation.sceneSnapshot.safety.activeAlarms.map((alarm) => (
                <Alert key={alarm.ruleId} variant="destructive" className="px-2.5 py-2">
                  <AlertTriangle className="size-3.5" />
                  <AlertTitle className="text-xs font-semibold">安全联锁告警</AlertTitle>
                  <AlertDescription className="text-xs">{alarm.message}</AlertDescription>
                </Alert>
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-between rounded-sm border border-border bg-card px-2.5 py-1.5 text-xs">
              <span className="text-muted-foreground">安全联锁监控</span>
              <span className="font-medium text-[var(--signal-ok)]">运行正常 · 零告警</span>
            </div>
          )}
        </section>

        {sceneDef.operatorControls.length > 0 && (
          <>
            <Separator />
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
                现场按钮与工况调节
              </h3>
              <Card className="gap-2.5 py-2.5 shadow-none">
                <CardContent className="flex flex-col gap-2.5 px-2.5 py-0">
                  {sceneDef.operatorControls.map((ctrl) => {
                    const val =
                      automation.sceneSnapshot.operatorControls[ctrl.id] ?? ctrl.defaultValue
                    if (ctrl.kind === 'slider') {
                      const numVal = Number(val)
                      return (
                        <div key={ctrl.id} className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-foreground">{ctrl.label}</span>
                            <span className="mono tabular text-muted-foreground">{numVal}</span>
                          </div>
                          <Slider
                            min={ctrl.min ?? 0}
                            max={ctrl.max ?? 100}
                            step={ctrl.step ?? 5}
                            value={[numVal]}
                            onValueChange={([next]) => {
                              if (next !== undefined) props.onSetOperatorControl(ctrl.id, next)
                            }}
                            aria-label={ctrl.label}
                          />
                        </div>
                      )
                    }
                    if (ctrl.kind === 'momentary') {
                      return (
                        <Button
                          key={ctrl.id}
                          type="button"
                          size="xs"
                          variant={val ? 'default' : 'outline'}
                          onPointerDown={() => props.onSetOperatorControl(ctrl.id, true)}
                          onPointerUp={() => props.onSetOperatorControl(ctrl.id, false)}
                          onPointerLeave={() =>
                            Boolean(val) && props.onSetOperatorControl(ctrl.id, false)
                          }
                        >
                          {ctrl.label}
                        </Button>
                      )
                    }
                    return (
                      <div key={ctrl.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-foreground">{ctrl.label}</span>
                        <Switch
                          checked={Boolean(val)}
                          onCheckedChange={(checked) =>
                            props.onSetOperatorControl(ctrl.id, checked)
                          }
                          aria-label={ctrl.label}
                        />
                      </div>
                    )
                  })}
                </CardContent>
              </Card>
            </section>
          </>
        )}

        <Separator />

        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
            内置软 PLC 变量与示范程序
          </h3>

          <Collapsible open={showWatch} onOpenChange={setShowWatch}>
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-6.5 w-full justify-between px-1.5 text-xs text-muted-foreground"
              >
                <span className="flex items-center gap-1">
                  {showWatch ? (
                    <ChevronDown className="size-3.5" />
                  ) : (
                    <ChevronRight className="size-3.5" />
                  )}
                  <span>变量监视表</span>
                </span>
                <Badge variant="secondary" className="mono h-4.5 px-1.5 text-xs">
                  {watchEntries.length}
                </Badge>
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-1">
              {watchEntries.length === 0 ? (
                <p className="px-1.5 text-xs text-muted-foreground">暂无变量数据</p>
              ) : (
                <div className="flex max-h-40 flex-col divide-y divide-border/60 overflow-y-auto rounded-sm border border-border bg-card">
                  {watchEntries.map(([name, val]) => (
                    <div
                      key={name}
                      className="mono flex items-center justify-between px-2 py-1 text-xs"
                    >
                      <span className="truncate text-muted-foreground">{name}</span>
                      <span className="font-semibold text-foreground">{String(val)}</span>
                    </div>
                  ))}
                </div>
              )}
            </CollapsibleContent>
          </Collapsible>

          <Collapsible open={showSource} onOpenChange={setShowSource}>
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-6.5 w-full justify-between px-1.5 text-xs text-muted-foreground"
              >
                <span className="flex items-center gap-1">
                  {showSource ? (
                    <ChevronDown className="size-3.5" />
                  ) : (
                    <ChevronRight className="size-3.5" />
                  )}
                  <span>示范 LD 源码</span>
                </span>
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-1">
              <pre className="mono max-h-48 overflow-auto rounded-sm border border-border bg-muted/50 p-2 text-xs leading-relaxed text-foreground">
                {automation.builtinPlcSource}
              </pre>
            </CollapsibleContent>
          </Collapsible>
        </section>
      </div>
    )
  }

  // Default section === 'plc': 联调
  const templateExportButtons =
    automation && sceneDef ? (
      <div className="grid grid-cols-2 gap-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="gap-1"
              onClick={() => {
                const pkg = buildPlcOfflineTemplatePackage({
                  sceneId: sceneDef.id,
                  title: sceneDef.title,
                  brand: 'SIEMENS',
                  targetProfile:
                    profile.brand === 'SIEMENS' ? profile.targetProfile : 'SIMULATOR',
                  ports: sceneDef.ports,
                  hmiBindings: sceneDef.hmiBindings,
                  demoStSource: getOfflineTemplateStSource(sceneDef.id),
                })
                downloadTemplateArtifact(
                  pkg.tagTableCsvFile.filename,
                  pkg.tagTableCsvFile.content,
                  pkg.tagTableCsvFile.mime,
                )
                downloadTemplateArtifact(
                  pkg.programFile.filename,
                  pkg.programFile.content,
                  pkg.programFile.mime,
                )
                downloadTemplateArtifact(
                  pkg.setupChecklistFile.filename,
                  pkg.setupChecklistFile.content,
                  pkg.setupChecklistFile.mime,
                )
                notify(`已导出 ${sceneDef.id} 西门子博途 TIA 离线模板包`, {
                  id: 'export-tia-tpl',
                  severity: 'info',
                })
              }}
            >
              <Download className="size-3" />
              <span>博途模板</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">导出西门子博途 TIA Portal 变量表与程序模板</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="gap-1"
              onClick={() => {
                const pkg = buildPlcOfflineTemplatePackage({
                  sceneId: sceneDef.id,
                  title: sceneDef.title,
                  brand: 'MITSUBISHI',
                  targetProfile:
                    profile.brand === 'MITSUBISHI' ? profile.targetProfile : 'SIMULATOR',
                  ports: sceneDef.ports,
                  hmiBindings: sceneDef.hmiBindings,
                  demoStSource: getOfflineTemplateStSource(sceneDef.id),
                })
                downloadTemplateArtifact(
                  pkg.tagTableCsvFile.filename,
                  pkg.tagTableCsvFile.content,
                  pkg.tagTableCsvFile.mime,
                )
                downloadTemplateArtifact(
                  pkg.programFile.filename,
                  pkg.programFile.content,
                  pkg.programFile.mime,
                )
                downloadTemplateArtifact(
                  pkg.setupChecklistFile.filename,
                  pkg.setupChecklistFile.content,
                  pkg.setupChecklistFile.mime,
                )
                notify(`已导出 ${sceneDef.id} 三菱 GX Works2/3 离线模板包`, {
                  id: 'export-gx-tpl',
                  severity: 'info',
                })
              }}
            >
              <Download className="size-3" />
              <span>三菱模板</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">导出三菱 GX Works2/3 程序模板与软元件注释</TooltipContent>
        </Tooltip>
      </div>
    ) : null

  const simRateAndModeContent = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">仿真倍速</span>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          spacing={0}
          value={String(effectiveSpeed)}
          onValueChange={(v) => {
            const num = Number(v)
            if (num === 1 || num === 2 || num === 5) props.onSetSimSpeed(num)
          }}
          aria-label="仿真倍速选择"
        >
          {([1, 2, 5] as const).map((sp) => {
            const blocked = isExternal && sp !== 1
            return (
              <Tooltip key={sp}>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <ToggleGroupItem
                      value={String(sp)}
                      disabled={blocked}
                      className="mono h-7 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                    >
                      {sp}x
                    </ToggleGroupItem>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">
                  {blocked ? '外联 PLC 期间强制锁定 1.0x 实时速率' : `${sp}.0x 仿真速率`}
                </TooltipContent>
              </Tooltip>
            )
          })}
        </ToggleGroup>
      </div>

      {isExternal && (
        <p className="text-xs text-muted-foreground">
          外联 PLC 期间自动锁定 1.0x 实时速率，防止定时器偏差。
        </p>
      )}

      <dl className="grid grid-cols-[84px_minmax(0,1fr)] gap-y-1 rounded-sm border border-border bg-card p-2 text-xs">
        <dt className="text-muted-foreground">控制信号方式</dt>
        <dd className="text-foreground">
          {activeProject.wiringMode === 'FULL_CABINET_WIRING'
            ? '3D 控制柜硬接线'
            : '2D 自由 I/O 映射'}
        </dd>
        <dt className="text-muted-foreground">通信往返</dt>
        <dd className="mono tabular text-foreground">
          {bridge?.lastRttUs ? `${(bridge.lastRttUs / 1000).toFixed(1)} ms` : '本地直驱'}
        </dd>
      </dl>
    </>
  )

  return (
    <div className={cn('flex flex-col', isExternal ? 'gap-2 p-2.5' : 'gap-3 p-3')}>
      <section className="flex flex-col gap-1.5">
        {!isExternal && (
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
            自动化实训场景（20 项）
          </h3>
        )}

        <Select
          value={isBenchmarkAutomationSceneId(activeProject.sceneId) ? activeProject.sceneId : ''}
          onValueChange={(val) => {
            if (isBenchmarkAutomationSceneId(val)) {
              props.onSwitchAutomationScene(val)
            }
          }}
        >
          <SelectTrigger
            aria-label="切换自动化实训场景"
            className={cn(
              'w-full min-w-0 text-xs [&_[data-slot=select-value]]:truncate',
              isExternal ? 'h-7.5' : 'h-8',
            )}
          >
            <SelectValue placeholder="选择自动化场景..." />
          </SelectTrigger>
          <SelectContent>
            {benchmarkScenes.map((s) => (
              <SelectItem key={s.id} value={s.id} className="text-xs">
                {s.id} · {s.title} {s.includesHmi ? '[含触摸屏]' : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Deduplicate I/O & HMI entry buttons when already exposed in the Automation topbar */}
        {!props.isSoftIoTopbarActive && (
          <div className="grid grid-cols-2 gap-1.5">
            <Button type="button" size="xs" variant="default" onClick={props.onOpenIoModal}>
              自由 I/O 映射表
            </Button>
            <Button
              type="button"
              size="xs"
              variant={sceneDef?.includesHmi ? 'default' : 'outline'}
              onClick={props.onOpenHmiModal}
            >
              7 寸工业触摸屏
            </Button>
          </div>
        )}

        {!isExternal && templateExportButtons}
      </section>

      {!isExternal && <Separator />}

      <section className={cn('flex flex-col', isExternal ? 'gap-1.5' : 'gap-2')}>
        {!isExternal && (
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
            虚实 PLC 通讯连接
          </h3>
        )}

        <div
          className={cn(
            'flex items-center justify-between gap-2 rounded-sm border px-2.5 py-1.5 text-xs font-medium',
            badge.tone === 'ok'
              ? 'border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)]/60 text-[var(--signal-ok-text)]'
              : badge.tone === 'warn'
                ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)]/60 text-[var(--signal-warn-text)]'
                : badge.tone === 'err'
                  ? 'border-[var(--signal-err-border)] bg-[var(--signal-err-bg)]/60 text-[var(--signal-err-text)]'
                  : 'border-border bg-card text-muted-foreground',
          )}
          data-testid="plc-connection-status"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className={cn('size-2 shrink-0 rounded-full', dotToneClass)} />
            <span className="mono truncate">{badge.label}</span>
          </span>
          {badge.hasReasonAction && badge.reasonText && (
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  data-testid="gateway-plc-reason-btn"
                  className="h-5 shrink-0 px-1.5 text-xs text-[var(--signal-err-text)] underline underline-offset-2"
                >
                  查看原因
                </Button>
              </PopoverTrigger>
              <PopoverContent side="left" className="w-64 p-2.5 text-xs">
                <p className="font-semibold text-[var(--signal-err-text)]">断线诊断详情</p>
                <p className="mt-1 leading-relaxed text-muted-foreground">{badge.reasonText}</p>
              </PopoverContent>
            </Popover>
          )}
        </div>

        <div className="flex flex-col gap-1">
          {!isExternal && <span className="text-xs text-muted-foreground">通讯通道</span>}
          <Select
            value={activeDriver}
            onValueChange={(val) => props.onSelectDriver(val as PlcDriverKind)}
          >
            <SelectTrigger aria-label="PLC 通讯驱动通道" className="h-7.5 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DRIVER_OPTIONS.map((opt) => (
                <SelectItem key={opt.id} value={opt.id} className="text-xs">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {!isExternal && automation && (
          <div className="flex flex-col gap-1.5" data-testid="gateway-builtin-controls">
            <Button
              type="button"
              size="xs"
              variant={automation.builtinPlcRunning ? 'destructive' : 'default'}
              className="w-full gap-1"
              data-testid="gateway-builtin-run-btn"
              onClick={() => props.onToggleBuiltinRun(!automation.builtinPlcRunning)}
            >
              {automation.builtinPlcRunning ? (
                <Pause className="size-3" />
              ) : (
                <Play className="size-3" />
              )}
              <span>
                {automation.builtinPlcRunning
                  ? automation.builtinPlcProgramSource === 'student'
                    ? '暂停我的程序'
                    : '暂停标准示范'
                  : '运行标准示范'}
              </span>
            </Button>
            <p className="text-xs leading-snug text-muted-foreground">
              免外部连接，在本地直接运行内置标准示范（与顶栏「运行标准示范」同步）；要运行自己的程序请在梯形图编辑器点「下载并运行我的程序」。
            </p>
          </div>
        )}

        {profile.isPhysicalPlc && (
          <Alert
            className="border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)]/50 px-2.5 py-2"
            data-testid="physical-plc-template-banner"
          >
            <AlertTriangle className="size-3.5 text-[var(--signal-warn)]" />
            <AlertDescription className="flex flex-col gap-1.5 text-xs leading-relaxed text-[var(--signal-warn-text)]">
              <p>
                {profile.brand === 'SIEMENS'
                  ? '实体西门子 PLC 会清零板载 I0.0~I1.7 与 IW64/IW66，建议套用免覆盖真机模板（DI=I10.0+，AI=IW96+）。'
                  : '实体三菱 FX PLC 会清零物理 X000~X017，建议将虚拟输入偏移至 M100+ 或扩展 X100+。'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  onClick={() => props.onApplyRecommendedTemplate(profile.brand, 'PHYSICAL_PLC', 'M')}
                >
                  {profile.brand === 'SIEMENS' ? '套用 I10.0+ / IW96+' : '套用 M100+ 模板'}
                </Button>
                {profile.brand === 'MITSUBISHI' && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      props.onApplyRecommendedTemplate('MITSUBISHI', 'PHYSICAL_PLC', 'X_EXT')
                    }
                  >
                    套用 X100+ 八进制
                  </Button>
                )}
              </div>
            </AlertDescription>
          </Alert>
        )}

        {(activeDriver === 'SIEMENS_PLCSIM' || activeDriver === 'SIEMENS_S7_TCP') && (
          <Card className="gap-1.5 py-2 shadow-none">
            <CardContent className="flex flex-col gap-1.5 px-2.5 py-0">
              {activeDriver === 'SIEMENS_PLCSIM' && (
                <div className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">博途仿真机型通道</span>
                  <Select
                    value={plcConfig.plcsimVariant ?? 'S7_1200_G1_NETTOPLCSIM'}
                    onValueChange={(v) => {
                      const nextVariant = v as 'S7_1500_ADV' | 'S7_1200_G1_NETTOPLCSIM'
                      const hostPatch =
                        nextVariant === 'S7_1200_G1_NETTOPLCSIM' &&
                        (plcConfig.host?.trim() ?? '') === '192.168.0.1'
                          ? { host: '127.0.0.1' }
                          : {}
                      props.onUpdatePlcConfig({
                        plcsimVariant: nextVariant,
                        ...hostPatch,
                      })
                    }}
                  >
                    <SelectTrigger className="h-7 w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="S7_1200_G1_NETTOPLCSIM" className="text-xs">
                        S7-1200 (G1) · NetToPLCSim
                      </SelectItem>
                      <SelectItem value="S7_1500_ADV" className="text-xs">
                        S7-1500 / 1200 G2 · PLCSIM Adv
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}

              {isG1NetToPlcSim ? (
                <div className="flex flex-col gap-1.5">
                  <div className="grid grid-cols-[minmax(0,1fr)_68px] gap-1.5">
                    <label className="flex flex-col gap-1">
                      <span
                        className="truncate text-xs text-muted-foreground"
                        data-testid="siemens-host-label"
                      >
                        NetToPLCSim 监听地址
                      </span>
                      <Input
                        type="text"
                        aria-label="NetToPLCSim 监听地址"
                        placeholder="127.0.0.1"
                        className="mono h-7 px-2 text-xs"
                        value={effectiveSiemensHost}
                        onChange={(e) => props.onUpdatePlcConfig({ host: e.target.value })}
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="truncate text-xs text-muted-foreground">机架/槽位</span>
                      <Input
                        type="text"
                        aria-label="机架 / 槽位"
                        className="mono h-7 px-2 text-xs"
                        value={`${plcConfig.rack ?? 0}/${plcConfig.slot ?? 1}`}
                        onChange={(e) => {
                          const [r, s] = e.target.value.split('/')
                          props.onUpdatePlcConfig({
                            rack: Number(r) || 0,
                            slot: Number(s) || 1,
                          })
                        }}
                      />
                    </label>
                  </div>
                  <p className="text-xs leading-snug text-muted-foreground">
                    填本机监听地址（常为 <span className="mono text-foreground">127.0.0.1</span>
                    ）；仿真 CPU 内部 IP（如 <span className="mono text-foreground">192.168.0.1</span>
                    ）填在 NetToPLCSim 中。
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-[minmax(0,1fr)_68px] gap-1.5">
                  <label className="flex flex-col gap-1">
                    <span
                      className="truncate text-xs text-muted-foreground"
                      data-testid="siemens-host-label"
                    >
                      {activeDriver === 'SIEMENS_PLCSIM' ? '虚拟网卡 IP' : '实体 PLC IP'}
                    </span>
                    <Input
                      type="text"
                      className="mono h-7 px-2 text-xs"
                      value={effectiveSiemensHost}
                      onChange={(e) => props.onUpdatePlcConfig({ host: e.target.value })}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="truncate text-xs text-muted-foreground">机架/槽位</span>
                    <Input
                      type="text"
                      aria-label="机架 / 槽位"
                      className="mono h-7 px-2 text-xs"
                      value={`${plcConfig.rack ?? 0}/${plcConfig.slot ?? 1}`}
                      onChange={(e) => {
                        const [r, s] = e.target.value.split('/')
                        props.onUpdatePlcConfig({
                          rack: Number(r) || 0,
                          slot: Number(s) || 1,
                        })
                      }}
                    />
                  </label>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {isG1NetToPlcSim && !g1HostIsLocal && (
          <Alert
            className="border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)]/50 px-2.5 py-2"
            data-testid="g1-non-local-host-alert"
          >
            <AlertTriangle className="size-3.5 text-[var(--signal-warn)]" />
            <AlertDescription className="flex flex-col gap-1.5 text-xs leading-snug text-[var(--signal-warn-text)]">
              <p>
                <span className="mono font-medium">{effectiveSiemensHost}</span>{' '}
                非本机监听地址（疑似仿真 CPU 内部 IP）；为避免误连局域网设备，请改为本机
                NetToPLCSim 监听地址。
              </p>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  onClick={() => props.onUpdatePlcConfig({ host: '127.0.0.1' })}
                >
                  改为 127.0.0.1
                </Button>
                {detectedNetToListenerIp &&
                  detectedNetToListenerIp !== '127.0.0.1' &&
                  detectedNetToListenerIp !== '0.0.0.0' && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => props.onUpdatePlcConfig({ host: detectedNetToListenerIp })}
                    >
                      改用 {detectedNetToListenerIp}
                    </Button>
                  )}
              </div>
            </AlertDescription>
          </Alert>
        )}

        {activeDriver === 'MITSUBISHI_GX_SIM2' && (
          <Card className="py-2 shadow-none">
            <CardContent className="px-2.5 py-0">
              <label className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">MX Component 逻辑站号</span>
                <Input
                  type="number"
                  min={1}
                  max={1023}
                  className="mono h-7 px-2 text-xs"
                  value={plcConfig.logicalStationNumber ?? 1}
                  onChange={(e) =>
                    props.onUpdatePlcConfig({ logicalStationNumber: Number(e.target.value) || 1 })
                  }
                />
              </label>
            </CardContent>
          </Card>
        )}

        {activeDriver === 'MITSUBISHI_MC_TCP' && (
          <Card className="gap-1.5 py-2 shadow-none">
            <CardContent className="flex flex-col gap-1.5 px-2.5 py-0">
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">以太网协议</span>
                <Select
                  value={plcConfig.mcProtocol ?? 'MC_3E'}
                  onValueChange={(v) =>
                    props.onUpdatePlcConfig({ mcProtocol: v as 'MC_3E' | 'MODBUS_TCP' })
                  }
                >
                  <SelectTrigger className="h-7 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MC_3E" className="text-xs">
                      MC 3E（SLMP · 默认端口 5000）
                    </SelectItem>
                    <SelectItem value="MODBUS_TCP" className="text-xs">
                      Modbus TCP（默认端口 502）
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_68px] gap-1.5">
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">PLC IP</span>
                  <Input
                    type="text"
                    className="mono h-7 px-2 text-xs"
                    value={plcConfig.host ?? '192.168.3.39'}
                    onChange={(e) => props.onUpdatePlcConfig({ host: e.target.value })}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">端口</span>
                  <Input
                    type="number"
                    className="mono h-7 px-2 text-xs"
                    value={plcConfig.port ?? (plcConfig.mcProtocol === 'MODBUS_TCP' ? 502 : 5000)}
                    onChange={(e) => props.onUpdatePlcConfig({ port: Number(e.target.value) || 5000 })}
                  />
                </label>
              </div>
            </CardContent>
          </Card>
        )}

        {isExternal && (
          <div className="flex flex-col gap-1">
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="default"
                onClick={() => void props.onConnectSidecar()}
              >
                连接本机服务
              </Button>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => void props.onConnectMockExternal(true)}
                  >
                    本地环回测试
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">使用内置模拟环回测试 20 ms 双向联调</TooltipContent>
              </Tooltip>
            </div>

            {(bridge?.state === 'BridgeReady' || bridge?.state === 'PlcRunSynced') && (
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void props.onToggleMockCpuRun(bridge.state !== 'PlcRunSynced')}
                >
                  {bridge.state === 'PlcRunSynced' ? '切至 CPU STOP' : '切至 CPU RUN'}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="destructive"
                  onClick={() => void props.onSimulateExternalCrash()}
                >
                  模拟断线急停
                </Button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => void props.onDisconnectToBuiltin()}
              >
                断开切回内置 PLC
              </Button>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="gap-1"
                    disabled={exportingDiag}
                    data-testid="export-hil-diagnostic-btn"
                    onClick={() => void handleExportHilDiagnostic()}
                  >
                    <FileDown className="size-3" />
                    <span>{exportingDiag ? '导出中…' : '导出联调日志'}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">
                  导出当前通讯参数、点位映射、环境探测与桥接日志供真机排障
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
        )}

        {isExternal && connectionSteps.length > 0 && (
          <Card className="gap-1.5 py-2 shadow-none" data-testid="plc-connection-steps">
            <CardContent className="flex flex-col gap-1.5 px-2.5 py-0">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs font-semibold text-muted-foreground">连接链路诊断</span>
                {props.onRefreshEnvProbe && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="h-5 gap-1 px-1.5 text-xs text-muted-foreground"
                    disabled={props.envProbeState?.status === 'loading'}
                    data-testid="refresh-env-probe-btn"
                    onClick={() => void props.onRefreshEnvProbe?.()}
                  >
                    <RefreshCw className="size-3" />
                    <span>{props.envProbeState?.status === 'loading' ? '检测中…' : '检测端口'}</span>
                  </Button>
                )}
              </div>

              <div className="flex flex-col divide-y divide-border/70">
                {connectionSteps.map((step) => {
                  const stepDotClass =
                    step.tone === 'ok'
                      ? 'bg-[var(--signal-ok)]'
                      : step.tone === 'warn'
                        ? 'bg-[var(--signal-warn)]'
                        : step.tone === 'err'
                          ? 'bg-[var(--signal-err)]'
                          : step.tone === 'active'
                            ? 'bg-primary'
                            : 'bg-muted-foreground/50'
                  const summaryToneClass =
                    step.tone === 'ok'
                      ? 'text-[var(--signal-ok-text)]'
                      : step.tone === 'warn'
                        ? 'text-[var(--signal-warn-text)]'
                        : step.tone === 'err'
                          ? 'text-[var(--signal-err-text)]'
                          : 'text-foreground'
                  return (
                    <div
                      key={step.id}
                      data-testid={`plc-step-${step.id}`}
                      className="flex flex-col gap-0.5 py-1 first:pt-0 last:pb-0 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                          <span className={cn('size-2 shrink-0 rounded-full', stepDotClass)} />
                          <span>{step.label}</span>
                        </span>
                        <span className={cn('min-w-0 text-right font-medium break-words', summaryToneClass)}>
                          {step.summary}
                        </span>
                      </div>
                      {step.detail && (
                        <p className="pl-3.5 text-xs leading-snug text-muted-foreground break-words">
                          {step.detail}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>

              {firstError && (
                <div
                  className="flex flex-col gap-1 border-t border-border pt-1.5 text-xs"
                  data-testid="plc-first-error-box"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate font-semibold text-[var(--signal-err-text)]">
                      首次异常 · {firstError.stageLabel}
                    </span>
                    {firstError.elapsedMs !== undefined && (
                      <span className="mono tabular shrink-0 text-muted-foreground">
                        {firstError.elapsedMs.toFixed(0)} ms
                      </span>
                    )}
                  </div>
                  <p className="mono rounded-sm border border-border bg-muted/50 px-2 py-1 text-xs leading-snug text-foreground break-all">
                    {firstError.rawError}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {bridge && bridge.diagnosticCode !== 'ok' && (
          <p
            className="text-xs leading-snug text-[var(--signal-warn-text)] break-words"
            data-testid="plc-diagnostic-message"
          >
            {bridge.diagnosticMessage}
          </p>
        )}
      </section>

      {isExternal ? (
        <Collapsible open={externalExtrasOpen} onOpenChange={setExternalExtrasOpen}>
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-testid="external-settings-collapsible"
              className="h-7 w-full justify-between px-1.5 text-xs text-muted-foreground"
            >
              <span className="flex items-center gap-1">
                {externalExtrasOpen ? (
                  <ChevronDown className="size-3.5" />
                ) : (
                  <ChevronRight className="size-3.5" />
                )}
                <span>模板导出与仿真设置</span>
              </span>
              <Badge variant="secondary" className="mono h-4.5 px-1.5 text-xs">
                1.0x 锁定
              </Badge>
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-2 pt-1.5">
            {templateExportButtons}
            {simRateAndModeContent}
          </CollapsibleContent>
        </Collapsible>
      ) : (
        <>
          <Separator />
          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
              仿真速率与控制方式
            </h3>
            {simRateAndModeContent}
          </section>
        </>
      )}
    </div>
  )
}
