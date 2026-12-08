import { useMemo, useState } from 'react'
import type {
  BenchMeterId,
  ConstructionMode,
  DmmBlackJack,
  DmmRedJack,
  PlcProject,
  WireInstance,
} from '@plc-sim/core'
import type { MultimeterMode, MultimeterReading } from '@plc-sim/circuit-solver'
import type { KeyboardFocusItem } from '@plc-sim/scene-3d'
import {
  ChevronDown,
  ChevronRight,
  Crosshair,
  Gauge,
  Maximize2,
  Minimize2,
  PlugZap,
  Power,
  RotateCcw,
  X,
} from 'lucide-react'
import { motion } from 'motion/react'
import { Combobox, type ComboboxOption } from '@/components/Combobox'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useModalHotkeyIsolation } from '@/lib/hotkeys'
import { cn } from '@/lib/utils'
import { useSimTelemetryStore } from '@/store/sim-telemetry-store'
import { validateDmmJacks } from '@/store/workbench-store'
import type { SerializedCircuitSnapshot } from '@/worker/sim-protocol'

const DMM_RANGES: readonly { id: MultimeterMode; label: string; title: string }[] = [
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

export function formatBenchDmmDisplay(
  reading: MultimeterReading | null,
  range: MultimeterMode,
  fuseBlownOverride: boolean,
  jackError: string | null,
): { readonly value: string; readonly unit: string } {
  if (range === 'OFF') return { value: 'OFF', unit: '' }
  if (fuseBlownOverride && (range === 'OHM' || range === 'CONT')) {
    return { value: 'FUSE', unit: 'ERR' }
  }
  if (jackError) {
    return { value: '----', unit: 'CHK' }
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

export interface BenchInstrumentOverlayCardProps {
  readonly activeMeterId: BenchMeterId
  readonly collapsed: boolean
  readonly zoomModalOpen: boolean
  readonly activeProject: PlcProject
  readonly wires: readonly WireInstance[]
  readonly simSnap?: SerializedCircuitSnapshot | null
  readonly constructionMode: ConstructionMode
  readonly terminals: readonly KeyboardFocusItem[]
  readonly focusedAnchor: KeyboardFocusItem | null
  readonly meterRange: MultimeterMode
  readonly meterReading: MultimeterReading | null
  readonly dmmRedJack: DmmRedJack
  readonly dmmBlackJack: DmmBlackJack
  readonly redProbeKey: string | null
  readonly blackProbeKey: string | null
  readonly probePinned: boolean
  readonly clampWireId: string
  readonly tachoMotorId: string
  readonly onSwitchMeter: (meterId: BenchMeterId) => void
  readonly onToggleCollapsed: () => void
  readonly onSetZoomModalOpen: (open: boolean) => void
  readonly onClose: () => void
  readonly onFocus3dMeter: (meterId: BenchMeterId) => void
  readonly onReturnProbesToHolster: () => void
  readonly onPowerOffAll: () => void
  readonly onSetMeterRange: (range: MultimeterMode) => void
  readonly onSetDmmJacks: (patch: { redJack?: DmmRedJack; blackJack?: DmmBlackJack }) => void
  readonly onSetRedProbe: (key: string | null) => void
  readonly onSetBlackProbe: (key: string | null) => void
  readonly onToggleProbePinned: () => void
  readonly onResetMultimeterFuse: () => void
  readonly onSelectClampWire: (wireId: string) => void
  readonly onSelectTachoMotor: (motorId: string) => void
}

/**
 * Scheme B Diegetic 3D Bench Instrument Synchronized Corner Readout Card (`ADR-009` / `R9c`).
 *
 * Replaces BOTH legacy duplicate 2D meter panels (right-sidebar `meter` tab & bottom-dock horizontal `meter`).
 * Anchored top-right directly beneath the single-row 3D toolbar (leaving bottom-right clear for `sonner`).
 */
export function BenchInstrumentOverlayCard(props: BenchInstrumentOverlayCardProps) {
  const [fallbackOpen, setFallbackOpen] = useState(false)
  const storeSnap = useSimTelemetryStore((s) => (props.simSnap === undefined ? s.uiSnapshot : null))
  const simSnap = props.simSnap !== undefined ? props.simSnap : storeSnap

  useModalHotkeyIsolation(props.zoomModalOpen)

  const jackCheck = validateDmmJacks(
    props.constructionMode,
    props.meterRange,
    props.dmmRedJack,
    props.dmmBlackJack,
  )
  const fuseBlown = Boolean(props.meterReading?.fuseBlown || simSnap?.audit.multimeterFuseBlown)
  const isLivePower = Boolean(simSnap?.mainPowerEnergized)
  const dmmLcd = formatBenchDmmDisplay(
    props.meterReading,
    props.meterRange,
    fuseBlown,
    jackCheck.ok ? null : (jackCheck.message ?? '插孔未就绪'),
  )
  const clampAmps = props.clampWireId ? (simSnap?.wires[props.clampWireId]?.currentRmsA ?? 0) : 0
  const motors = Object.values(simSnap?.motors ?? {})
  const activeMotor = simSnap?.motors[props.tachoMotorId] ?? motors[0] ?? null
  const tachoRpm = Math.round(Math.abs(activeMotor?.rpm ?? 0))

  const terminalOptions: readonly ComboboxOption[] = useMemo(
    () =>
      props.terminals.map((t) => ({
        value: t.id,
        label: t.label,
        group: formatDeviceDesignator(props.activeProject, t.componentId),
      })),
    [props.terminals, props.activeProject],
  )

  const wireOptions: readonly ComboboxOption[] = useMemo(
    () =>
      props.wires.map((w) => ({
        value: w.id,
        label: formatWireHumanLabel(props.activeProject, w),
        group: w.crossSectionMm2 >= 1.5 ? '主回路导线' : '控制回路导线',
      })),
    [props.wires, props.activeProject],
  )

  const summaryBadgeText =
    props.activeMeterId === 'dmm'
      ? `${dmmLcd.value}${dmmLcd.unit ? ` ${dmmLcd.unit}` : ''}`
      : props.activeMeterId === 'clamp'
        ? `${clampAmps.toFixed(2)} A`
        : `${tachoRpm} rpm`

  const hasNeutralRef = props.terminals.some((t) => t.id.endsWith(':N') || t.id.endsWith(':PE'))

  const handleClampBlackToNeutral = () => {
    const refTerm =
      props.terminals.find((t) => t.id.endsWith(':N')) ??
      props.terminals.find((t) => t.id.endsWith(':PE'))
    if (refTerm) props.onSetBlackProbe(refTerm.id)
  }

  return (
    <>
      <motion.div
        initial={{ opacity: 0, x: 12 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 10 }}
        transition={{ duration: 0.16, ease: 'easeOut' }}
        className="pointer-events-auto absolute top-2.5 right-2.5 z-20"
        data-testid="bench-instrument-card"
        role="region"
        aria-label="3D 台面仪器同步读数卡"
      >
        {props.collapsed ? (
          <div className="flex items-center gap-1 rounded-md border border-border bg-card/95 px-2 py-1 shadow-md">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="h-6 gap-1.5 px-1.5 text-xs"
              onClick={props.onToggleCollapsed}
            >
              <Gauge className="size-3.5 text-primary" />
              <span className="lcd-font text-sm">{summaryBadgeText}</span>
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="放大仪器读数窗"
              onClick={() => props.onSetZoomModalOpen(true)}
            >
              <Maximize2 className="size-3" />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="收起仪器同步读数卡"
              onClick={props.onClose}
            >
              <X className="size-3" />
            </Button>
          </div>
        ) : (
          <Card className="w-[252px] gap-2 border-border bg-card/95 py-2 shadow-lg">
            {/* Compact Header: 3D Meter Switcher + Actions */}
            <div className="flex items-center justify-between gap-1 px-2.5">
              <ToggleGroup
                type="single"
                size="sm"
                variant="outline"
                spacing={0}
                value={props.activeMeterId}
                onValueChange={(v) => {
                  if (v === 'dmm' || v === 'clamp' || v === 'tacho') props.onSwitchMeter(v)
                }}
              >
                <ToggleGroupItem
                  value="dmm"
                  className="h-6 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  万用表
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="clamp"
                  className="h-6 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  钳表
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="tacho"
                  className="h-6 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  转速
                </ToggleGroupItem>
              </ToggleGroup>

              <div className="flex items-center gap-0.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="拉近 3D 仪表表身"
                      onClick={() => props.onFocus3dMeter(props.activeMeterId)}
                    >
                      <Crosshair className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">拉近观察 3D 实体仪表</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="打开放大读数窗"
                      onClick={() => props.onSetZoomModalOpen(true)}
                    >
                      <Maximize2 className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">大屏旋钮读数窗（适合投影）</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="折叠读数卡"
                      onClick={props.onToggleCollapsed}
                    >
                      <Minimize2 className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">折叠为角落迷你读数条</TooltipContent>
                </Tooltip>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="关闭读数卡"
                  onClick={props.onClose}
                >
                  <X className="size-3.5" />
                </Button>
              </div>
            </div>

            <CardContent className="flex flex-col gap-2 px-2.5 py-0">
              {/* 1. Digital Multimeter Live Sync */}
              {props.activeMeterId === 'dmm' && (
                <>
                  <div
                    className={cn(
                      'flex flex-col gap-1 rounded-md border px-2.5 py-2',
                      fuseBlown
                        ? 'border-[var(--signal-err)] bg-[#2a0f13]'
                        : !jackCheck.ok
                          ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)]'
                          : 'border-[var(--meter-lcd-border)] bg-[var(--meter-lcd-bg)]',
                    )}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={cn(
                          'font-medium',
                          fuseBlown
                            ? 'text-[#fca5a5]'
                            : !jackCheck.ok
                              ? 'text-[var(--signal-warn-text)]'
                              : 'text-[var(--meter-lcd-muted)]',
                        )}
                      >
                        {fuseBlown
                          ? '熔断保护 · 严禁带电测阻'
                          : !jackCheck.ok
                            ? '插孔未正确连接'
                            : props.meterReading?.continuityBeep
                              ? '蜂鸣导通 )))'
                              : `3D 台式万用表 · ${props.meterRange}`}
                      </span>
                    </div>
                    <div
                      className="flex items-baseline justify-end gap-1.5"
                      data-testid="dmm-lcd-value"
                    >
                      <span
                        className={cn(
                          'lcd-font text-2xl leading-none tracking-wider',
                          fuseBlown
                            ? 'text-[#fecaca]'
                            : !jackCheck.ok
                              ? 'text-[var(--signal-warn-text)]'
                              : 'text-[var(--meter-lcd-fg)]',
                        )}
                      >
                        {dmmLcd.value}
                      </span>
                      {dmmLcd.unit && (
                        <span
                          className={cn(
                            'mono text-xs font-semibold',
                            fuseBlown
                              ? 'text-[#fca5a5]'
                              : !jackCheck.ok
                                ? 'text-[var(--signal-warn-text)]'
                                : 'text-[var(--meter-lcd-muted)]',
                          )}
                        >
                          {dmmLcd.unit}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Blown Fuse Inline Recovery */}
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
                        className="gap-1 text-xs"
                        onClick={props.onPowerOffAll}
                      >
                        <Power className="size-3" />
                        <span>立即拉闸断电</span>
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="default"
                        className="gap-1 text-xs"
                        onClick={props.onResetMultimeterFuse}
                      >
                        <RotateCcw className="size-3" />
                        <span>更换熔断器</span>
                      </Button>
                    </div>
                  )}

                  {/* Strict-Mode Jack Validation Bar */}
                  <div className="flex flex-col gap-1" data-testid="dmm-jack-bar">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">
                        插孔状态（{props.constructionMode === 'strict' ? '规范校验' : '自动就绪'}）
                      </span>
                      {!jackCheck.ok && (
                        <Button
                          type="button"
                          size="xs"
                          variant="default"
                          className="h-5 gap-1 px-1.5 text-xs"
                          onClick={() => props.onSetDmmJacks({ redJack: 'V_OHM', blackJack: 'COM' })}
                        >
                          <PlugZap className="size-3" />
                          <span>正确插接</span>
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      <Button
                        type="button"
                        size="xs"
                        variant={props.dmmRedJack === 'A10' ? 'destructive' : 'outline'}
                        className="mono h-6 px-1 text-xs"
                        onClick={() =>
                          props.onSetDmmJacks({
                            redJack: props.dmmRedJack === 'A10' ? 'UNPLUGGED' : 'A10',
                          })
                        }
                      >
                        10A {props.dmmRedJack === 'A10' ? '●' : '○'}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant={props.dmmBlackJack === 'COM' ? 'secondary' : 'outline'}
                        className="mono h-6 px-1 text-xs"
                        onClick={() =>
                          props.onSetDmmJacks({
                            blackJack: props.dmmBlackJack === 'COM' ? 'UNPLUGGED' : 'COM',
                          })
                        }
                      >
                        COM {props.dmmBlackJack === 'COM' ? '●' : '○'}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant={props.dmmRedJack === 'V_OHM' ? 'secondary' : 'outline'}
                        className="mono h-6 px-1 text-xs"
                        onClick={() =>
                          props.onSetDmmJacks({
                            redJack: props.dmmRedJack === 'V_OHM' ? 'UNPLUGGED' : 'V_OHM',
                          })
                        }
                      >
                        VΩ {props.dmmRedJack === 'V_OHM' ? '●' : '○'}
                      </Button>
                    </div>
                  </div>

                  {/* Rotary Range Selector */}
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    spacing={0}
                    value={props.meterRange}
                    onValueChange={(v) => {
                      if (v) props.onSetMeterRange(v as MultimeterMode)
                    }}
                    aria-label="3D 万用表量程"
                    className="w-full"
                  >
                    {DMM_RANGES.map((r) => (
                      <ToggleGroupItem
                        key={r.id}
                        value={r.id}
                        className="h-6.5 flex-1 px-1 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                      >
                        {r.label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>

                  {/* Quick Actions */}
                  <div className="flex flex-wrap gap-1">
                    {hasNeutralRef && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="h-6 flex-1 text-xs"
                        onClick={handleClampBlackToNeutral}
                      >
                        黑笔夹 N
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="xs"
                      variant={props.probePinned ? 'default' : 'outline'}
                      className="h-6 flex-1 text-xs"
                      onClick={props.onToggleProbePinned}
                    >
                      {props.probePinned ? '已夹持' : '夹持锁'}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="h-6 flex-1 text-xs"
                      onClick={props.onReturnProbesToHolster}
                    >
                      放回表架
                    </Button>
                  </div>

                  {/* Accessible Collapsible Combobox / Keyboard Fallback */}
                  <Collapsible open={fallbackOpen} onOpenChange={setFallbackOpen}>
                    <CollapsibleTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-6 w-full justify-between px-1 text-xs text-muted-foreground hover:text-foreground"
                      >
                        <span className="flex items-center gap-1">
                          {fallbackOpen ? (
                            <ChevronDown className="size-3" />
                          ) : (
                            <ChevronRight className="size-3" />
                          )}
                          <span>表笔测点检索（键盘退路）</span>
                        </span>
                        <Badge variant="outline" className="mono h-4 px-1 text-xs">
                          {props.redProbeKey ? '红' : '—'}/{props.blackProbeKey ? '黑' : '—'}
                        </Badge>
                      </Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent className="flex flex-col gap-1.5 pt-1.5">
                      <Combobox
                        ariaLabel="红表笔端子"
                        value={props.redProbeKey}
                        options={terminalOptions}
                        placeholder="红表笔 (+) · 点或拖至 3D 端子"
                        emptyOptionLabel="放回表架"
                        onChange={props.onSetRedProbe}
                      />
                      <Combobox
                        ariaLabel="黑表笔端子"
                        value={props.blackProbeKey}
                        options={terminalOptions}
                        placeholder="黑表笔 (COM) · Shift+点端子"
                        emptyOptionLabel="放回表架"
                        onChange={props.onSetBlackProbe}
                      />
                      <div className="grid grid-cols-2 gap-1">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={!props.focusedAnchor}
                          onClick={() =>
                            props.focusedAnchor && props.onSetRedProbe(props.focusedAnchor.id)
                          }
                        >
                          焦点→红笔
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={!props.focusedAnchor}
                          onClick={() =>
                            props.focusedAnchor && props.onSetBlackProbe(props.focusedAnchor.id)
                          }
                        >
                          焦点→黑笔
                        </Button>
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                </>
              )}

              {/* 2. 3D Clamp Ammeter */}
              {props.activeMeterId === 'clamp' && (
                <>
                  <div className="flex flex-col gap-1 rounded-md border border-[var(--meter-lcd-border)] bg-[var(--meter-lcd-bg)] px-2.5 py-2">
                    <span className="text-xs font-medium text-[var(--meter-lcd-muted)]">
                      3D 钳形电流表 · AC RMS
                    </span>
                    <div className="flex items-baseline justify-end gap-1.5">
                      <span className="lcd-font text-2xl leading-none text-[var(--meter-lcd-fg)]">
                        {clampAmps.toFixed(2)}
                      </span>
                      <span className="mono text-xs font-semibold text-[var(--meter-lcd-muted)]">
                        A
                      </span>
                    </div>
                  </div>
                  <Combobox
                    ariaLabel="钳形表卡测导线"
                    value={props.clampWireId || null}
                    options={wireOptions}
                    placeholder="拖拽 3D 钳表到导线或搜索..."
                    emptyOptionLabel="松开钳口放回台面"
                    onChange={(v) => props.onSelectClampWire(v ?? '')}
                  />
                  <p className="text-xs text-muted-foreground">
                    直接拖动台面 3D 钳表靠近导线张口卡夹，或单击任意 3D 导线测流。
                  </p>
                </>
              )}

              {/* 3. 3D Optical Tachometer */}
              {props.activeMeterId === 'tacho' && (
                <>
                  <div className="flex flex-col gap-1 rounded-md border border-[var(--meter-lcd-border)] bg-[#140b0d] px-2.5 py-2">
                    <span className="text-xs font-medium text-[#fda4af]">
                      3D 激光光电转速表 · {activeMotor ? formatDeviceDesignator(props.activeProject, activeMotor.id) : '待对准'}
                    </span>
                    <div className="flex items-baseline justify-end gap-1.5">
                      <span className="lcd-font text-2xl leading-none text-[#ff3b5c]">
                        {String(tachoRpm).padStart(4, '0')}
                      </span>
                      <span className="mono text-xs font-semibold text-[#fda4af]">rpm</span>
                    </div>
                  </div>
                  {motors.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {motors.map((m) => (
                        <Button
                          key={m.id}
                          type="button"
                          size="xs"
                          variant={props.tachoMotorId === m.id ? 'default' : 'outline'}
                          className="mono h-6 flex-1 text-xs"
                          onClick={() => props.onSelectTachoMotor(m.id)}
                        >
                          对准 {formatDeviceDesignator(props.activeProject, m.id)}
                        </Button>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    3D 激光束实时锁定电机轴端反射条测速（支持 E-03 双电机切换）。
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        )}
      </motion.div>

      {/* Enlarged Realistic Projection Dial Dialog (Classroom / Far-View Readout) */}
      <Dialog open={props.zoomModalOpen} onOpenChange={props.onSetZoomModalOpen}>
        <DialogContent className="max-w-md" data-testid="bench-instrument-zoom-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Gauge className="size-4 text-primary" />
              <span>
                {props.activeMeterId === 'dmm'
                  ? '台式数字万用表 · 放大读数窗'
                  : props.activeMeterId === 'clamp'
                    ? '钳形电流表 · 放大读数窗'
                    : '激光光电转速表 · 放大读数窗'}
              </span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              与 3D 实训台实体仪器实时同步，便于教室投影与远景精细拨档读数。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            <div
              className={cn(
                'flex flex-col gap-1.5 rounded-lg border-2 px-4 py-3',
                props.activeMeterId === 'tacho'
                  ? 'border-[#4c1d24] bg-[#140a0c]'
                  : fuseBlown && props.activeMeterId === 'dmm'
                    ? 'border-[var(--signal-err)] bg-[#2a0f13]'
                    : 'border-[var(--meter-lcd-border)] bg-[var(--meter-lcd-bg)]',
              )}
            >
              <span
                className={cn(
                  'mono text-xs font-semibold',
                  props.activeMeterId === 'tacho'
                    ? 'text-[#fda4af]'
                    : fuseBlown && props.activeMeterId === 'dmm'
                      ? 'text-[#fca5a5]'
                      : 'text-[var(--meter-lcd-muted)]',
                )}
              >
                {props.activeMeterId === 'dmm'
                  ? fuseBlown
                    ? 'FUSE BLOWN · 200 mA 熔断保护'
                    : !jackCheck.ok
                      ? jackCheck.message
                      : `量程 ${props.meterRange}${props.meterReading?.continuityBeep ? ' · 蜂鸣导通' : ''}`
                  : props.activeMeterId === 'clamp'
                    ? `卡测导线：${props.clampWireId ? '已夹持' : '未夹持'}`
                    : `激光锁定：${activeMotor ? formatDeviceDesignator(props.activeProject, activeMotor.id) : '无电机'}`}
              </span>
              <div className="flex items-baseline justify-end gap-2">
                <span
                  className={cn(
                    'lcd-font text-5xl leading-none tracking-wider',
                    props.activeMeterId === 'tacho'
                      ? 'text-[#ff3b5c]'
                      : fuseBlown && props.activeMeterId === 'dmm'
                        ? 'text-[#fecaca]'
                        : 'text-[var(--meter-lcd-fg)]',
                  )}
                >
                  {props.activeMeterId === 'dmm'
                    ? dmmLcd.value
                    : props.activeMeterId === 'clamp'
                      ? clampAmps.toFixed(2)
                      : String(tachoRpm).padStart(4, '0')}
                </span>
                <span
                  className={cn(
                    'mono text-lg font-bold',
                    props.activeMeterId === 'tacho'
                      ? 'text-[#fda4af]'
                      : fuseBlown && props.activeMeterId === 'dmm'
                        ? 'text-[#fca5a5]'
                        : 'text-[var(--meter-lcd-muted)]',
                  )}
                >
                  {props.activeMeterId === 'dmm'
                    ? dmmLcd.unit
                    : props.activeMeterId === 'clamp'
                      ? 'A'
                      : 'rpm'}
                </span>
              </div>
            </div>

            {props.activeMeterId === 'dmm' && (
              <>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  spacing={0}
                  value={props.meterRange}
                  onValueChange={(v) => {
                    if (v) props.onSetMeterRange(v as MultimeterMode)
                  }}
                  className="w-full"
                >
                  {DMM_RANGES.map((r) => (
                    <ToggleGroupItem
                      key={r.id}
                      value={r.id}
                      className="h-9 flex-1 text-xs font-semibold data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                    >
                      {r.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>

                {fuseBlown && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={!isLivePower}
                      className="gap-1.5"
                      onClick={props.onPowerOffAll}
                    >
                      <Power className="size-4" />
                      <span>立即拉闸断电</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      className="gap-1.5"
                      onClick={props.onResetMultimeterFuse}
                    >
                      <RotateCcw className="size-4" />
                      <span>更换熔断器</span>
                    </Button>
                  </div>
                )}

                <Separator />

                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-muted-foreground">红表笔 (+)</span>
                    <Combobox
                      ariaLabel="弹窗红表笔端子"
                      value={props.redProbeKey}
                      options={terminalOptions}
                      placeholder="选择红表笔测点"
                      emptyOptionLabel="放回表架"
                      onChange={props.onSetRedProbe}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-muted-foreground">黑表笔 (COM)</span>
                    <Combobox
                      ariaLabel="弹窗黑表笔端子"
                      value={props.blackProbeKey}
                      options={terminalOptions}
                      placeholder="选择黑表笔测点"
                      emptyOptionLabel="放回表架"
                      onChange={props.onSetBlackProbe}
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
