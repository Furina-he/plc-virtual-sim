import { useMemo } from 'react'
import {
  resolveLadderProgressForMode,
  resolveSavedLadderSourceForMode,
  type PlcProgramMode,
  type PlcProject,
  type WireInstance,
} from '@plc-sim/core'
import {
  isBenchmarkAutomationSceneId,
  type AutomationRuntimeStatus,
  type LadderCompileResult,
  type LadderSelfCheckResult,
} from '@plc-sim/sim-worker'
import { ChevronDown, Code2, Cpu, ExternalLink, Maximize2, Minimize2, Network } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { GuidedNextWireHint, PlcCodingGuidanceStatus } from '@/guidance/guidance-engine'
import { cn } from '@/lib/utils'
import { useSimTelemetryStore } from '@/store/sim-telemetry-store'
import type { BottomDockTab } from '@/store/workbench-store'
import type { SerializedCircuitSnapshot } from '@/worker/sim-protocol'
import { InteractiveSchematicView } from './InteractiveSchematicView'
import { LadderEditorView } from './ladder/LadderEditorView'

export interface WorkbenchBottomDockProps {
  readonly activeTab: BottomDockTab
  readonly activeProject: PlcProject
  readonly isAutomationScene: boolean
  readonly isSoftIoAutomationMode: boolean
  readonly wires: readonly WireInstance[]
  readonly simSnap?: SerializedCircuitSnapshot | null
  readonly automation?: AutomationRuntimeStatus | null
  readonly showCurrentFlow: boolean
  readonly activeInteractionMode: 'wire' | 'probe' | 'fault' | 'inspect'
  readonly highlightedComponentId: string | null
  readonly hoveredTerminalKey: string | null
  readonly wiringStartKey: string | null
  readonly selectedWireId?: string | null
  readonly redProbeKey: string | null
  readonly blackProbeKey: string | null
  readonly nextWireHint: GuidedNextWireHint | null
  readonly antiSpoilerLocked: boolean
  readonly wrongWireIds: readonly string[]
  readonly popoutOpen: boolean
  readonly schematicMaximized?: boolean
  readonly observingStage?: boolean
  readonly ladderMaximized?: boolean
  readonly onInitialLadderHeight?: (height: number) => void
  readonly onToggleLadderMaximized?: () => void
  readonly onToggleSchematicMaximized?: () => void
  readonly ladderPopoutOpen?: boolean
  readonly ladderDraftScopeKey?: string
  readonly plcProgramMode?: PlcProgramMode
  readonly externalPlcActive?: boolean
  // Callbacks
  readonly onChangeTab: (tab: BottomDockTab) => void
  readonly onClose: () => void
  readonly onToggleCurrentFlow: () => void
  readonly onHoverDevice: (componentId: string | null) => void
  readonly onHoverTerminal: (key: string | null) => void
  readonly onFocusDevice: (componentId: string) => void
  readonly onClickSchematicTerminal: (componentId: string, terminalId: string, shiftKey: boolean) => void
  readonly onClickSchematicWire?: (wireId: string) => void
  readonly onRemoveSchematicWire?: (wireId: string) => void
  readonly onHoverSchematicWire?: (wireId: string | null) => void
  readonly onOpenPopoutSchematic: () => void
  readonly onOpenIoModal: () => void
  readonly onToggleIoPortForce: (
    portId: string,
    label: string,
    address: string,
    dir: 'DI' | 'DO',
    forced: boolean,
    currentVal: boolean,
  ) => void
  // Ladder callbacks
  readonly onChangePlcProgramMode?: (mode: PlcProgramMode) => void
  readonly onLadderDirtyChange?: (dirty: boolean) => void
  readonly onLadderDraftChange?: (source: string, mode: PlcProgramMode) => void
  readonly onLadderCodingStatusChange?: (status: PlcCodingGuidanceStatus) => void
  readonly onSaveLadderProgram?: (mode: PlcProgramMode, source: string) => void
  readonly onCompileLadderSource?: (source: string) => Promise<LadderCompileResult>
  readonly onDownloadLadderProgram?: (
    source: string,
  ) => Promise<{ readonly ok: boolean; readonly error?: string }>
  readonly onStopBuiltinPlc?: () => void
  readonly onResetAutomationScene?: () => void
  readonly onRestoreDemoProgram?: () => void
  readonly onRunLadderSelfCheck?: (source: string) => Promise<LadderSelfCheckResult>
  readonly onLadderSelfCheckResult?: (
    source: string,
    mode: PlcProgramMode,
    result: LadderSelfCheckResult,
  ) => void
  readonly onSwitchToBuiltinPlc?: () => void
  readonly onOpenPopoutLadder?: () => void
}

/**
 * Wide Horizontal Bottom Dock (`ADR-008` / `ADR-009` Scheme B convergence):
 * Dedicated exclusively to landscape wide-format surfaces:
 * 1. Landscape `960x560` GB/T 4728 Interactive Schematic (with pop-out & wire selection/removal sync)
 * 2. Live PLC I/O Monitor Strip with 1-click online Force
 *
 * (Legacy horizontal 2D multimeter tab removed in R9c — superseded by real 3D benchtop instruments
 *  + collapsible `BenchInstrumentOverlayCard`.)
 */
export function WorkbenchBottomDock(props: WorkbenchBottomDockProps) {
  const ladderMaximized = Boolean(props.ladderMaximized)
  const { activeProject, isSoftIoAutomationMode, wires } = props
  const storeUiSnap = useSimTelemetryStore((s) =>
    props.simSnap === undefined ? s.uiSnapshot : null,
  )
  const simSnap = props.simSnap !== undefined ? props.simSnap : storeUiSnap
  const automation =
    props.automation !== undefined ? props.automation : (simSnap?.automation ?? null)

  const effectiveTab: BottomDockTab = !props.isAutomationScene
    ? 'schematic'
    : isSoftIoAutomationMode
      ? props.activeTab === 'ladder'
        ? 'ladder'
        : 'plc_io'
      : props.activeTab

  const ioMappingByPort = useMemo(
    () =>
      new Map(
        (automation?.ioMappings ?? activeProject.ioMappings).map((m) => [m.portId, m.plcAddress]),
      ),
    [automation?.ioMappings, activeProject.ioMappings],
  )

  const inputPorts = useMemo(
    () => (automation?.ports ?? []).filter((p) => p.direction === 'DI' || p.direction === 'AI'),
    [automation?.ports],
  )

  const outputPorts = useMemo(
    () => (automation?.ports ?? []).filter((p) => p.direction === 'DO' || p.direction === 'AO'),
    [automation?.ports],
  )

  const isMaximizedSchematic = Boolean(
    props.schematicMaximized && effectiveTab === 'schematic' && !isSoftIoAutomationMode,
  )
  const maximized = isMaximizedSchematic || (effectiveTab === 'ladder' && ladderMaximized)

  return (
    <section
      className={cn(
        'flex h-full w-full flex-col overflow-clip border-t border-border bg-card',
        maximized && 'fixed inset-x-0 top-10 bottom-[26px] z-35 h-auto w-auto',
      )}
      data-testid="workbench-bottom-dock"
      inert={props.observingStage}
      data-maximized={maximized ? 'true' : 'false'}
      aria-label="底部宽幅工作坞"
    >
      {/* Unified Single-Row Line Tabs Header */}
      <div className={cn('flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-sidebar px-3',
        isSoftIoAutomationMode && effectiveTab === 'ladder' && !ladderMaximized && 'hidden')}>
        <Tabs
          value={effectiveTab}
          onValueChange={(v) => props.onChangeTab(v as BottomDockTab)}
        >
          <TabsList variant="line" className="h-8 border-b-0">
            {!isSoftIoAutomationMode && (
              <TabsTrigger value="schematic" className="flex-none gap-1.5 px-2.5 text-xs">
                <Network className="size-3.5" />
                <span>GB/T 4728 交互原理图</span>
              </TabsTrigger>
            )}
            {props.isAutomationScene && (
              <TabsTrigger
                value="ladder"
                className="flex-none gap-1.5 px-2.5 text-xs"
                data-testid="bottom-dock-tab-ladder"
              >
                <Code2 className="size-3.5" />
                <span>梯形图</span>
              </TabsTrigger>
            )}
            {props.isAutomationScene && (
              <TabsTrigger value="plc_io" className="flex-none gap-1.5 px-2.5 text-xs">
                <Cpu className="size-3.5" />
                <span>PLC 实时 I/O 监控条</span>
              </TabsTrigger>
            )}
          </TabsList>
        </Tabs>

        <div className="flex shrink-0 items-center gap-1.5">
          {effectiveTab === 'ladder' && (!isSoftIoAutomationMode || ladderMaximized) && (
            <Button type="button" size="xs" variant="outline" className="gap-1 text-xs"
              data-testid="ladder-maximize-btn" aria-pressed={ladderMaximized}
              onClick={props.onToggleLadderMaximized}>
              {ladderMaximized ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
              {ladderMaximized ? '返回 3D 分栏' : '全幅编程'}
            </Button>
          )}
          {effectiveTab === 'schematic' && !isSoftIoAutomationMode && (
            <>
              {props.onToggleSchematicMaximized && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      size="xs"
                      variant={isMaximizedSchematic ? 'default' : 'secondary'}
                      className="gap-1 text-xs font-medium"
                      data-testid="schematic-maximize-btn"
                      onClick={props.onToggleSchematicMaximized}
                    >
                      {isMaximizedSchematic ? (
                        <Minimize2 className="size-3.5" />
                      ) : (
                        <Maximize2 className="size-3.5" />
                      )}
                      <span>{isMaximizedSchematic ? '返回 3D' : '图纸最大化'}</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {isMaximizedSchematic
                      ? '还原分栏并返回 3D（快捷键 Esc，保留当前选中导线与视角）'
                      : '单屏全幅展开原理图，看清全图与端号（保留 3D 视角）'}
                  </TooltipContent>
                </Tooltip>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant={props.popoutOpen ? 'default' : 'outline'}
                    className="gap-1 text-xs"
                    onClick={props.onOpenPopoutSchematic}
                  >
                    <ExternalLink className="size-3.5" />
                    <span>独立对照窗</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">在独立窗口弹出原理图，双屏实时同步</TooltipContent>
              </Tooltip>
            </>
          )}

          {effectiveTab === 'plc_io' && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="gap-1 text-xs"
              onClick={props.onOpenIoModal}
            >
              <Cpu className="size-3.5" />
              <span>打开完整 I/O 映射台</span>
            </Button>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                onClick={props.onClose}
                aria-label="折叠底部宽幅坞"
              >
                <ChevronDown className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">折叠底部宽幅坞（释放 3D 视口高度）</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-clip">
        {effectiveTab === 'schematic' && !isSoftIoAutomationMode && (
          <InteractiveSchematicView
            sceneId={activeProject.sceneId}
            wires={wires}
            simSnap={simSnap}
            showCurrentFlow={props.showCurrentFlow}
            defaultFitMode="contain"
            activeInteractionMode={props.activeInteractionMode}
            highlightedComponentId={props.highlightedComponentId}
            hoveredTerminalKey={props.hoveredTerminalKey}
            wiringStartKey={props.wiringStartKey}
            selectedWireId={props.selectedWireId ?? null}
            dmmRedKey={props.redProbeKey}
            dmmBlackKey={props.blackProbeKey}
            nextWireHint={props.nextWireHint}
            antiSpoilerLocked={props.antiSpoilerLocked}
            wrongWireIds={props.wrongWireIds}
            mountedComponentIds={activeProject.components.map((c) => c.id)}
            popoutOpen={props.popoutOpen}
            hidePopoutButton
            onToggleCurrentFlow={props.onToggleCurrentFlow}
            onHoverDevice={props.onHoverDevice}
            onHoverTerminal={props.onHoverTerminal}
            onFocusDevice={props.onFocusDevice}
            onClickTerminal={props.onClickSchematicTerminal}
            onClickWire={props.onClickSchematicWire}
            onRemoveWire={props.onRemoveSchematicWire}
            onHoverWire={props.onHoverSchematicWire}
            onOpenPopout={props.onOpenPopoutSchematic}
          />
        )}

        {/* Built-in Visual Ladder Diagram Editor (`feature-plc-editor.md`) */}
        {effectiveTab === 'ladder' &&
          props.isAutomationScene &&
          isBenchmarkAutomationSceneId(activeProject.sceneId) &&
          automation && (
            <LadderEditorView
              inactive={props.observingStage}
              onInitialHeight={props.onInitialLadderHeight}
              sceneId={activeProject.sceneId}
              mode={props.plcProgramMode ?? 'demo'}
              draftScopeKey={props.ladderDraftScopeKey ?? activeProject.projectId}
              brand={automation.brand}
              targetProfile={automation.targetProfile}
              ports={automation.ports}
              ioMappings={automation.ioMappings}
              savedProgramSource={resolveSavedLadderSourceForMode(
                activeProject.plcPrograms?.[activeProject.sceneId],
                props.plcProgramMode ?? 'demo',
              )}
              savedProgramMode={props.plcProgramMode ?? 'demo'}
              guidedBackup={activeProject.plcPrograms?.[activeProject.sceneId]?.guidedBackup}
              savedDownloadedSource={
                resolveLadderProgressForMode(
                  activeProject.plcPrograms?.[activeProject.sceneId],
                  props.plcProgramMode ?? 'demo',
                ).downloadedSource ?? null
              }
              savedSelfCheckPassedSource={
                resolveLadderProgressForMode(
                  activeProject.plcPrograms?.[activeProject.sceneId],
                  props.plcProgramMode ?? 'demo',
                ).selfCheckPassedSource ?? null
              }
              externalPlcActive={Boolean(props.externalPlcActive)}
              builtinPlcRunning={automation.builtinPlcRunning}
              popoutOpen={props.ladderPopoutOpen}
              onChangeMode={(m) => props.onChangePlcProgramMode?.(m)}
              onDirtyChange={props.onLadderDirtyChange}
              onDraftSourceChange={props.onLadderDraftChange}
              onCodingStatusChange={props.onLadderCodingStatusChange}
              onSaveProgramToProject={(m, src) => props.onSaveLadderProgram?.(m, src)}
              onCompileSource={(src) =>
                props.onCompileLadderSource
                  ? props.onCompileLadderSource(src)
                  : Promise.resolve({
                      ok: false,
                      diagnostics: [],
                      doubleCoilOperands: [],
                      rungCount: 0,
                      hasUnreadableText: false,
                    })
              }
              onDownloadAndRun={(src) =>
                props.onDownloadLadderProgram
                  ? props.onDownloadLadderProgram(src)
                  : Promise.resolve({ ok: false, error: 'sim_worker_unavailable' })
              }
              onStopBuiltinPlc={() => props.onStopBuiltinPlc?.()}
              onResetScene={() => props.onResetAutomationScene?.()}
              onRestoreDemoProgram={() => props.onRestoreDemoProgram?.()}
              onRunSelfCheck={(src) =>
                props.onRunLadderSelfCheck
                  ? props.onRunLadderSelfCheck(src)
                  : Promise.resolve({
                      status: 'compile_error',
                      passed: false,
                      completedCycles: 0,
                      simTimeSeconds: 0,
                      summary: '自检通道未就绪',
                    })
              }
              onSelfCheckResult={props.onLadderSelfCheckResult}
              onSwitchToBuiltinPlc={() => props.onSwitchToBuiltinPlc?.()}
              onOpenPopout={props.onOpenPopoutLadder}
            />
          )}

        {/* PLC Live I/O Monitor Strip */}
        {effectiveTab === 'plc_io' && automation && (
          <ScrollArea className="h-full w-full">
            <div
              className="grid grid-cols-1 gap-3 p-3 md:grid-cols-2"
              data-testid="plc-live-io-strip"
            >
              {/* Sensor Inputs (DI / AI) */}
              <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/20 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">
                    传感器输入通道（DI / AI · {inputPorts.length}）
                  </span>
                  <span className="text-xs text-muted-foreground">单击开关量标签可在线强制</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {inputPorts.map((port) => {
                    const addr = ioMappingByPort.get(port.portId) ?? '—'
                    const isDigital = port.direction === 'DI'
                    const active = Boolean(automation.diPortValues[port.portId])
                    const forced = Boolean(automation.forceDiPorts[port.portId]?.enabled)
                    const analogVal = automation.aiPortRaw[port.portId] ?? 0
                    return (
                      <Button
                        key={port.portId}
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={!isDigital}
                        onClick={() =>
                          isDigital &&
                          props.onToggleIoPortForce(
                            port.portId,
                            port.label,
                            addr,
                            'DI',
                            forced,
                            active,
                          )
                        }
                        className={cn(
                          'h-7 gap-1.5 rounded-sm px-2 text-xs font-normal',
                          forced
                            ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-[var(--signal-warn-text)]'
                            : active
                              ? 'border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)] text-[var(--signal-ok-text)]'
                              : 'bg-card text-foreground',
                        )}
                      >
                        <span
                          className={cn(
                            'size-2 shrink-0 rounded-full',
                            active ? 'bg-[var(--signal-ok)]' : 'bg-muted-foreground/40',
                          )}
                        />
                        <span className="mono font-semibold">{addr}</span>
                        <span className="max-w-28 truncate">{port.label}</span>
                        {!isDigital && (
                          <span className="mono font-semibold text-primary">{analogVal}</span>
                        )}
                        {forced && (
                          <Badge variant="outline" className="h-4 px-1 text-xs">
                            强
                          </Badge>
                        )}
                      </Button>
                    )
                  })}
                </div>
              </div>

              {/* Actuator Outputs (DO / AO) */}
              <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/20 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">
                    执行器输出通道（DO / AO · {outputPorts.length}）
                  </span>
                  <span className="text-xs text-muted-foreground">实时反映 PLC 扫描输出</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {outputPorts.map((port) => {
                    const addr = ioMappingByPort.get(port.portId) ?? '—'
                    const isDigital = port.direction === 'DO'
                    const active = Boolean(automation.doPortValues[port.portId])
                    const forced = Boolean(automation.forceDoPorts[port.portId]?.enabled)
                    const analogVal = automation.aoPortRaw[port.portId] ?? 0
                    return (
                      <Button
                        key={port.portId}
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={!isDigital}
                        onClick={() =>
                          isDigital &&
                          props.onToggleIoPortForce(
                            port.portId,
                            port.label,
                            addr,
                            'DO',
                            forced,
                            active,
                          )
                        }
                        className={cn(
                          'h-7 gap-1.5 rounded-sm px-2 text-xs font-normal',
                          forced
                            ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-[var(--signal-warn-text)]'
                            : active
                              ? 'border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)] text-[var(--signal-ok-text)]'
                              : 'bg-card text-foreground',
                        )}
                      >
                        <span
                          className={cn(
                            'size-2 shrink-0 rounded-full',
                            active ? 'bg-[var(--signal-ok)]' : 'bg-muted-foreground/40',
                          )}
                        />
                        <span className="mono font-semibold">{addr}</span>
                        <span className="max-w-28 truncate">{port.label}</span>
                        {!isDigital && (
                          <span className="mono font-semibold text-primary">{analogVal}</span>
                        )}
                        {forced && (
                          <Badge variant="outline" className="h-4 px-1 text-xs">
                            强
                          </Badge>
                        )}
                      </Button>
                    )
                  })}
                </div>
              </div>
            </div>
          </ScrollArea>
        )}
      </div>
    </section>
  )
}
