import { useMemo } from 'react'
import type { PlcProject, WireInstance } from '@plc-sim/core'
import type { MultimeterMode, MultimeterReading } from '@plc-sim/circuit-solver'
import type { KeyboardFocusItem } from '@plc-sim/scene-3d'
import type { AutomationRuntimeStatus } from '@plc-sim/sim-worker'
import {
  ChevronDown,
  Cpu,
  ExternalLink,
  Gauge,
  Network,
  Power,
  RotateCcw,
} from 'lucide-react'
import { Combobox, type ComboboxOption } from '@/components/Combobox'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { GuidedNextWireHint } from '@/guidance/guidance-engine'
import { cn } from '@/lib/utils'
import { useSimTelemetryStore } from '@/store/sim-telemetry-store'
import type { BottomDockTab } from '@/store/workbench-store'
import type { SerializedCircuitSnapshot } from '@/worker/sim-protocol'
import { InteractiveSchematicView } from './InteractiveSchematicView'

const METER_RANGES: readonly { id: MultimeterMode; label: string; title: string }[] = [
  { id: 'OFF', label: 'OFF', title: '关闭' },
  { id: 'VAC', label: 'V~', title: '交流电压' },
  { id: 'VDC', label: 'V⎓', title: '直流电压' },
  { id: 'OHM', label: 'Ω', title: '电阻（断电）' },
  { id: 'CONT', label: '通断', title: '蜂鸣通断' },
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
  readonly nextWireHint: GuidedNextWireHint | null
  readonly antiSpoilerLocked: boolean
  readonly wrongWireIds: readonly string[]
  readonly popoutOpen: boolean
  // Multimeter / Clamp / Tacho props
  readonly terminals: readonly KeyboardFocusItem[]
  readonly focusedAnchor: KeyboardFocusItem | null
  readonly meterRange: MultimeterMode
  readonly meterReading: MultimeterReading | null
  readonly redProbeKey: string | null
  readonly blackProbeKey: string | null
  readonly probePinned: boolean
  readonly clampWireId: string
  readonly clampAmps?: number
  readonly tachoMotorId?: string
  readonly tachoRpm?: number
  // Callbacks
  readonly onChangeTab: (tab: BottomDockTab) => void
  readonly onClose: () => void
  readonly onToggleCurrentFlow: () => void
  readonly onHoverDevice: (componentId: string | null) => void
  readonly onHoverTerminal: (key: string | null) => void
  readonly onFocusDevice: (componentId: string) => void
  readonly onClickSchematicTerminal: (componentId: string, terminalId: string, shiftKey: boolean) => void
  readonly onOpenPopoutSchematic: () => void
  readonly onPowerOffAll: () => void
  readonly onSetMeterRange: (range: MultimeterMode) => void
  readonly onSetRedProbe: (key: string | null) => void
  readonly onSetBlackProbe: (key: string | null) => void
  readonly onToggleProbePinned: () => void
  readonly onResetMultimeterFuse: () => void
  readonly onSelectClampWire: (wireId: string) => void
  readonly onOpenIoModal: () => void
  readonly onToggleIoPortForce: (
    portId: string,
    label: string,
    address: string,
    dir: 'DI' | 'DO',
    forced: boolean,
    currentVal: boolean,
  ) => void
}

/**
 * Wide Horizontal Bottom Dock (`ADR-008` / `DESIGN.md` Section 3.2).
 *
 * Hosts 3 wide-format surfaces without squashing the 3D stage on first paint:
 * 1. Landscape `960x560` GB/T 4728 Interactive Schematic (with pop-out sync)
 * 2. Horizontal Left-LCD / Right-Controls Digital Multimeter (zero vertical scroll)
 * 3. Live PLC I/O Monitor Strip with 1-click online Force
 */
export function WorkbenchBottomDock(props: WorkbenchBottomDockProps) {
  const { activeProject, isSoftIoAutomationMode, terminals, wires } = props
  const storeUiSnap = useSimTelemetryStore((s) =>
    props.simSnap === undefined ? s.uiSnapshot : null,
  )
  const simSnap = props.simSnap !== undefined ? props.simSnap : storeUiSnap
  const automation =
    props.automation !== undefined ? props.automation : (simSnap?.automation ?? null)
  const clampAmps =
    props.clampAmps !== undefined
      ? props.clampAmps
      : props.clampWireId
        ? (simSnap?.wires[props.clampWireId]?.currentRmsA ?? 0)
        : 0
  const tachoRpm =
    props.tachoRpm !== undefined
      ? props.tachoRpm
      : ((simSnap?.motors[props.tachoMotorId ?? 'm1'] ?? Object.values(simSnap?.motors ?? {})[0])
          ?.rpm ?? 0)

  const effectiveTab: BottomDockTab = isSoftIoAutomationMode
    ? 'plc_io'
    : props.activeTab === 'plc_io' && !props.isAutomationScene
      ? 'schematic'
      : props.activeTab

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
      wires.map((w) => ({
        value: w.id,
        label: formatWireHumanLabel(activeProject, w),
        group: w.crossSectionMm2 >= 1.5 ? '主回路导线' : '控制回路导线',
      })),
    [wires, activeProject],
  )

  const activeMeterMeta = METER_RANGES.find((r) => r.id === props.meterRange) ?? METER_RANGES[1]!
  const fuseBlown = Boolean(props.meterReading?.fuseBlown || simSnap?.audit.multimeterFuseBlown)
  const isLivePower = Boolean(simSnap?.mainPowerEnergized)
  const lcd = formatSiLcdReading(props.meterReading, props.meterRange, fuseBlown)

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

  return (
    <section
      className="flex h-full w-full flex-col overflow-hidden border-t border-border bg-card"
      data-testid="workbench-bottom-dock"
      aria-label="底部宽幅工作坞"
    >
      {/* Unified Single-Row Line Tabs Header */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-sidebar px-3">
        <Tabs
          value={effectiveTab}
          onValueChange={(v) => props.onChangeTab(v as BottomDockTab)}
        >
          <TabsList variant="line" className="h-8 border-b-0">
            {!isSoftIoAutomationMode && (
              <>
                <TabsTrigger value="schematic" className="flex-none gap-1.5 px-2.5 text-xs">
                  <Network className="size-3.5" />
                  <span>GB/T 4728 交互原理图</span>
                </TabsTrigger>
                <TabsTrigger value="meter" className="flex-none gap-1.5 px-2.5 text-xs">
                  <Gauge className="size-3.5" />
                  <span>横版数字万用表</span>
                </TabsTrigger>
              </>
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
          {effectiveTab === 'schematic' && !isSoftIoAutomationMode && (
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
      <div className="min-h-0 flex-1 overflow-hidden">
        {effectiveTab === 'schematic' && !isSoftIoAutomationMode && (
          <InteractiveSchematicView
            sceneId={activeProject.sceneId}
            wires={wires}
            simSnap={simSnap}
            showCurrentFlow={props.showCurrentFlow}
            activeInteractionMode={props.activeInteractionMode}
            highlightedComponentId={props.highlightedComponentId}
            hoveredTerminalKey={props.hoveredTerminalKey}
            wiringStartKey={props.wiringStartKey}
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
            onOpenPopout={props.onOpenPopoutSchematic}
          />
        )}

        {/* Horizontal Left-LCD / Right-Controls Multimeter — Smooth vertical & horizontal scroll at compact dock heights */}
        {effectiveTab === 'meter' && !isSoftIoAutomationMode && (
          <ScrollArea className="h-full w-full" data-testid="horizontal-multimeter-scroll">
            <div
              className="grid min-h-full w-full grid-cols-[minmax(224px,264px)_minmax(460px,1fr)] items-start gap-3 px-3 py-2"
              data-testid="horizontal-multimeter-dock"
            >
            {/* Left Fixed LCD Screen Column */}
            <div className="flex flex-col gap-2">
              <Card
                className={cn(
                  'gap-1.5 rounded-md border py-2.5 shadow-none',
                  fuseBlown
                    ? 'border-[var(--signal-err)] bg-[#2a0f13]'
                    : 'border-[var(--meter-lcd-border)] bg-[var(--meter-lcd-bg)]',
                )}
              >
                <CardContent className="flex flex-col gap-1.5 px-3.5 py-0">
                  <span
                    className={cn(
                      'text-xs font-medium',
                      fuseBlown ? 'text-[#fca5a5]' : 'text-[var(--meter-lcd-muted)]',
                    )}
                  >
                    {fuseBlown
                      ? '熔断保护 · 禁止带电测电阻'
                      : `${activeMeterMeta.title}${props.meterReading?.continuityBeep ? ' · 蜂鸣导通' : ''}`}
                  </span>
                  <div
                    className="flex items-baseline justify-end gap-2 pt-0.5"
                    data-testid="dmm-lcd-value"
                  >
                    <span
                      className={cn(
                        'lcd-font text-3xl leading-none tracking-wider',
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

              {fuseBlown ? (
                <div
                  className="grid grid-cols-2 gap-1.5"
                  data-testid="dmm-fuse-recovery-actions"
                >
                  <Button
                    type="button"
                    size="xs"
                    variant="destructive"
                    disabled={!isLivePower}
                    className="gap-1 text-xs"
                    onClick={props.onPowerOffAll}
                  >
                    <Power className="size-3.5" />
                    <span>立即拉闸断电</span>
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    className="gap-1 text-xs"
                    onClick={props.onResetMultimeterFuse}
                  >
                    <RotateCcw className="size-3.5" />
                    <span>更换熔断器</span>
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-baseline justify-between rounded-md border border-[var(--meter-lcd-border)] bg-[var(--meter-lcd-bg)] px-2.5 py-1.5">
                    <span className="text-xs text-[var(--meter-lcd-muted)]">钳表</span>
                    <span className="lcd-font text-sm text-[var(--meter-lcd-fg)]">
                      {clampAmps.toFixed(2)}{' '}
                      <span className="mono text-xs text-[var(--meter-lcd-muted)]">A</span>
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between rounded-md border border-[var(--meter-lcd-border)] bg-[var(--meter-lcd-bg)] px-2.5 py-1.5">
                    <span className="text-xs text-[var(--meter-lcd-muted)]">转速</span>
                    <span className="lcd-font text-sm text-[var(--meter-lcd-fg)]">
                      {Math.round(tachoRpm)}{' '}
                      <span className="mono text-xs text-[var(--meter-lcd-muted)]">rpm</span>
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Right Controls Column: Range, Probes, Quick Actions & Clamp Wire */}
            <div className="flex min-w-0 flex-col gap-2.5">
              {/* Row 1: Range Selector + Quick Probe Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  spacing={0}
                  value={props.meterRange}
                  onValueChange={(v) => {
                    if (v) props.onSetMeterRange(v as MultimeterMode)
                  }}
                  aria-label="横版万用表量程"
                >
                  {METER_RANGES.map((r) => (
                    <ToggleGroupItem
                      key={r.id}
                      value={r.id}
                      className="h-7 px-3 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                    >
                      {r.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant={props.probePinned ? 'default' : 'outline'}
                    className="h-7 text-xs"
                    onClick={props.onToggleProbePinned}
                  >
                    {props.probePinned ? '表笔已夹持' : '夹持锁定'}
                  </Button>

                  {terminals.some((t) => t.id.endsWith(':N') || t.id.endsWith(':PE')) && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => {
                        const refTerm =
                          terminals.find((t) => t.id.endsWith(':N')) ??
                          terminals.find((t) => t.id.endsWith(':PE'))
                        if (refTerm) props.onSetBlackProbe(refTerm.id)
                      }}
                    >
                      黑笔夹 N 零线
                    </Button>
                  )}

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={!props.focusedAnchor}
                          className="h-7 text-xs"
                          onClick={() =>
                            props.focusedAnchor && props.onSetRedProbe(props.focusedAnchor.id)
                          }
                        >
                          焦点→红笔
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {props.focusedAnchor
                        ? `将红笔搭至 ${props.focusedAnchor.label}`
                        : '先在 3D 选中端子焦点'}
                    </TooltipContent>
                  </Tooltip>

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={!props.focusedAnchor}
                          className="h-7 text-xs"
                          onClick={() =>
                            props.focusedAnchor && props.onSetBlackProbe(props.focusedAnchor.id)
                          }
                        >
                          焦点→黑笔
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {props.focusedAnchor
                        ? `将黑笔搭至 ${props.focusedAnchor.label}`
                        : '先在 3D 选中端子焦点'}
                    </TooltipContent>
                  </Tooltip>
                </div>
              </div>

              {/* Row 2: Red Probe + Black Probe + Clamp Wire Side-by-Side */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-muted-foreground">红表笔 (+)</span>
                  <Combobox
                    ariaLabel="横版红表笔端子"
                    value={props.redProbeKey}
                    options={terminalComboOptions}
                    placeholder="搜索或点 3D 端子"
                    emptyOptionLabel="未搭接"
                    onChange={props.onSetRedProbe}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-muted-foreground">黑表笔 (COM)</span>
                  <Combobox
                    ariaLabel="横版黑表笔端子"
                    value={props.blackProbeKey}
                    options={terminalComboOptions}
                    placeholder="搜索或 Shift+点端子"
                    emptyOptionLabel="未搭接"
                    onChange={props.onSetBlackProbe}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-muted-foreground">钳形电流表卡测导线</span>
                  <Combobox
                    ariaLabel="横版钳形表导线"
                    value={props.clampWireId || null}
                    options={clampWireOptions}
                    placeholder="选择或点 3D 导线"
                    emptyOptionLabel="未卡测"
                    onChange={(v) => props.onSelectClampWire(v ?? '')}
                  />
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                提示：在上方 3D 柜面或原理图端子上直接左键搭红笔 (+)、Shift+左键搭黑笔 (COM)；测电阻前请先分闸断电。
              </p>
            </div>
            </div>
            <ScrollBar orientation="horizontal" />
          </ScrollArea>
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
