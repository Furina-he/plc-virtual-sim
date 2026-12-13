import type {
  ConstructionMode,
  PlcProject,
  WireCrossSectionMm2,
  WireFerrule,
} from '@plc-sim/core'
import type { AutomationRuntimeStatus, BenchmarkSceneDefinition } from '@plc-sim/sim-worker'
import {
  Cable,
  MousePointer2,
  Redo2,
  RotateCcw,
  Scissors,
  Undo2,
  Wrench,
  Zap,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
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
import { WORKBENCH_HOTKEY_MAP } from '@/lib/hotkeys'
import { cn } from '@/lib/utils'
import { useSimTelemetryStore } from '@/store/sim-telemetry-store'
import type { ActiveWorkbenchTool, WirePhaseCode } from '@/store/workbench-store'

export type CameraPresetId =
  | 'cabinet'
  | 'bench_overview'
  | 'motor'
  | 'island'
  | 'top'
  | 'overview'
  | 'fps'

export interface WorkbenchBottomBarProps {
  readonly activeProject: PlcProject
  readonly isAutomationScene: boolean
  readonly isSoftIoAutomationMode: boolean
  readonly automation?: AutomationRuntimeStatus | null
  readonly activeAutomationDef: BenchmarkSceneDefinition | null
  readonly activeTool: ActiveWorkbenchTool
  readonly wirePhase: WirePhaseCode
  readonly wireCrossSectionMm2: WireCrossSectionMm2
  readonly wireFerrule: WireFerrule
  readonly wireLabelTube: string
  readonly wirePrepState: 'raw' | 'stripped' | 'crimped'
  readonly showWirePrepStrip: boolean
  readonly highlightWirePrep?: boolean
  readonly guidedWireToolHint?: boolean
  readonly constructionMode: ConstructionMode
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly onSelectTool: (tool: ActiveWorkbenchTool) => void
  readonly onSelectWirePhase: (phase: WirePhaseCode) => void
  readonly onSelectCrossSection: (size: WireCrossSectionMm2) => void
  readonly onSelectFerrule: (ferrule: WireFerrule) => void
  readonly onChangeLabelTube: (label: string) => void
  readonly onStepStripWire?: () => void
  readonly onStepCrimpWire?: () => void
  readonly onOneClickWirePrep: () => void
  readonly onToggleConstructionMode: () => void
  readonly onUndo: () => void
  readonly onRedo: () => void
  readonly onSetAutomationControl: (controlId: string, value: number | boolean) => void
  readonly onResetAutomationScene: () => void
}

const WIRE_PHASES: readonly { code: WirePhaseCode; label: string; className: string }[] = [
  { code: 'L1', label: 'L1 黄相', className: 'phase-l1' },
  { code: 'L2', label: 'L2 绿相', className: 'phase-l2' },
  { code: 'L3', label: 'L3 红相', className: 'phase-l3' },
  { code: 'N', label: 'N 淡蓝零线', className: 'phase-n' },
  { code: 'PE', label: 'PE 黄绿保护地', className: 'phase-pe' },
  { code: 'CTRL_R', label: '控制线 红', className: 'phase-ctrl-r' },
  { code: 'CTRL_K', label: '主/控内连线 黑', className: 'phase-ctrl-k' },
  { code: 'DC24', label: 'DC 棕线 (+)', className: 'phase-dc24' },
  { code: 'DC0', label: 'DC 蓝线 (-)', className: 'phase-dc0' },
]

const CROSS_SECTIONS: readonly WireCrossSectionMm2[] = [0.5, 0.75, 1.0, 1.5, 2.5, 4.0]

const PRIMARY_TOOLS: readonly {
  id: ActiveWorkbenchTool
  label: string
  hotkey: string
  tip: string
}[] = [
  {
    id: 'select',
    label: '选择',
    hotkey: WORKBENCH_HOTKEY_MAP.toolSelect.display,
    tip: '选择柜面器件或导线（点击 QF / SB / KT / FR / VFD / 导线）',
  },
  {
    id: 'wire',
    label: '布线',
    hotkey: WORKBENCH_HOTKEY_MAP.toolWire.display,
    tip: '点击起点与终点端子自动沿线槽布线',
  },
  {
    id: 'screwdriver',
    label: '螺丝刀',
    hotkey: WORKBENCH_HOTKEY_MAP.toolScrewdriver.display,
    tip: '绝缘螺丝刀：点击未紧固端子拧紧螺钉（悬停端子按 E 也可快捷拧紧）',
  },
  {
    id: 'cutter',
    label: '剪线钳',
    hotkey: WORKBENCH_HOTKEY_MAP.toolCutter.display,
    tip: '斜口剪线钳：断电后点击导线拆除',
  },
  {
    id: 'probe',
    label: '验电笔',
    hotkey: WORKBENCH_HOTKEY_MAP.toolProbe.display,
    tip: '低压验电笔：点击任意端子检测 ≥ 50 V 带电状态',
  },
]

function ToolIcon({ tool }: { readonly tool: ActiveWorkbenchTool }) {
  switch (tool) {
    case 'select':
      return <MousePointer2 className="size-3.5" />
    case 'wire':
      return <Cable className="size-3.5" />
    case 'screwdriver':
      return <Wrench className="size-3.5" />
    case 'cutter':
      return <Scissors className="size-3.5" />
    case 'probe':
      return <Zap className="size-3.5" />
    default:
      return <Cable className="size-3.5" />
  }
}

/**
 * Docked Bottom Action Strip (`DESIGN.md` Section 3.2):
 * Physically separated below the 3D WebGL canvas (`border-t bg-sidebar`) so benchtops,
 * drawers, benchtop instruments, and bottom-right `sonner` notifications are never covered.
 */
export function WorkbenchBottomBar(props: WorkbenchBottomBarProps) {
  const storeAuto = useSimTelemetryStore((s) =>
    props.isSoftIoAutomationMode && props.automation === undefined
      ? (s.uiSnapshot?.automation ?? null)
      : null,
  )
  const automation = props.automation !== undefined ? props.automation : storeAuto

  if (props.isSoftIoAutomationMode) {
    if (!automation || !props.activeAutomationDef) return null
    return (
      <div
        className="flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-sidebar px-2.5 py-1"
        role="toolbar"
        aria-label="自动化场景现场操控台"
        data-testid="stage-bottom-toolbar"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge variant="secondary" className="mono h-6 shrink-0 rounded-sm px-2 text-xs">
            {props.activeProject.sceneId} · {automation.sceneSnapshot.metrics.phaseLabel}
          </Badge>
          {automation.sceneSnapshot.metrics.mailSortedCounts?.some((count) => count > 3) && (
            <span className="text-xs text-muted-foreground">每框展示最近 3 件，计数为累计值</span>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                onClick={props.onResetAutomationScene}
                aria-label="复位工艺场景"
              >
                <RotateCcw className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">复位当前工艺场景</TooltipContent>
          </Tooltip>

          <Separator orientation="vertical" className="h-4" />

          {props.activeAutomationDef.operatorControls.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2.5">
              {props.activeAutomationDef.operatorControls.slice(0, 4).map((ctrl) => {
                const val =
                  automation.sceneSnapshot.operatorControls[ctrl.id] ?? ctrl.defaultValue
                if (ctrl.kind === 'slider') {
                  const numVal = Number(val)
                  return (
                    <div key={ctrl.id} className="flex items-center gap-2 text-xs">
                      <span className="shrink-0 text-muted-foreground">{ctrl.label}</span>
                      <Slider
                        min={ctrl.min ?? 0}
                        max={ctrl.max ?? 100}
                        step={ctrl.step ?? 5}
                        value={[numVal]}
                        onValueChange={([next]) => {
                          if (next !== undefined) props.onSetAutomationControl(ctrl.id, next)
                        }}
                        className="w-24"
                        aria-label={ctrl.label}
                      />
                      <span className="mono tabular w-8 text-right text-xs font-semibold">
                        {numVal}
                      </span>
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
                      onPointerDown={() => props.onSetAutomationControl(ctrl.id, true)}
                      onPointerUp={() => props.onSetAutomationControl(ctrl.id, false)}
                      onPointerLeave={() =>
                        Boolean(val) && props.onSetAutomationControl(ctrl.id, false)
                      }
                    >
                      {ctrl.label}
                    </Button>
                  )
                }
                return (
                  <label
                    key={ctrl.id}
                    className="flex cursor-pointer items-center gap-1.5 text-xs text-foreground select-none"
                  >
                    <span>{ctrl.label}</span>
                    <Switch
                      checked={Boolean(val)}
                      onCheckedChange={(checked) => props.onSetAutomationControl(ctrl.id, checked)}
                      aria-label={ctrl.label}
                    />
                  </label>
                )
              })}
            </div>
          ) : (
            <span className="text-xs text-muted-foreground">点击顶栏「运行」启动自动工艺循环</span>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="shrink-0 border-t border-border bg-sidebar" data-testid="stage-bottom-toolbar">
      {/* Contextual Wire Prep Sub-Bar (expands cleanly above main 5-tool strip only when Wire tool active) */}
      <AnimatePresence initial={false}>
        {props.showWirePrepStrip && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="overflow-hidden border-b border-border bg-card"
          >
            <div
              className="flex flex-wrap items-center gap-1.5 px-2.5 py-1"
              role="toolbar"
              aria-label="导线相色与规格预制"
            >
                <div className="flex items-center gap-0.5" role="group" aria-label="国标相线色标">
                  {WIRE_PHASES.map((ph) => (
                    <Tooltip key={ph.code}>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant={props.wirePhase === ph.code ? 'secondary' : 'ghost'}
                          size="icon-xs"
                          aria-pressed={props.wirePhase === ph.code}
                          aria-label={ph.label}
                          onClick={() => props.onSelectWirePhase(ph.code)}
                          className={cn(
                            'size-6',
                            props.wirePhase === ph.code && 'ring-1 ring-primary',
                          )}
                        >
                          <span className={`phase-swatch ${ph.className}`} />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="top">{ph.label}</TooltipContent>
                    </Tooltip>
                  ))}
                </div>

                <Separator orientation="vertical" className="h-4" />

                <Select
                  value={String(props.wireCrossSectionMm2)}
                  onValueChange={(v) =>
                    props.onSelectCrossSection(Number(v) as WireCrossSectionMm2)
                  }
                >
                  <SelectTrigger aria-label="导线线径" className="mono h-7 w-auto min-w-[92px] gap-1 px-2 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CROSS_SECTIONS.map((sz) => (
                      <SelectItem key={sz} value={String(sz)} className="mono text-xs">
                        {sz} mm²
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={props.wireFerrule}
                  onValueChange={(v) => props.onSelectFerrule(v as WireFerrule)}
                >
                  <SelectTrigger aria-label="冷压端子规格" className="h-7 w-auto min-w-[74px] gap-1 px-2 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PIN" className="text-xs">
                      针形
                    </SelectItem>
                    <SelectItem value="FORK_U" className="text-xs">
                      U 型
                    </SelectItem>
                    <SelectItem value="BARE" className="text-xs">
                      裸线
                    </SelectItem>
                  </SelectContent>
                </Select>

                <Input
                  type="text"
                  maxLength={12}
                  aria-label="号码管编号"
                  placeholder="号管"
                  value={props.wireLabelTube}
                  onChange={(e) => props.onChangeLabelTube(e.target.value)}
                  className="mono h-7 w-16 px-1.5 text-xs"
                />

                {props.constructionMode === 'strict' && (
                  <div
                    className={cn(
                      'flex items-center gap-1 rounded-sm transition-colors',
                      props.highlightWirePrep &&
                        props.wirePrepState !== 'crimped' &&
                        'bg-[var(--signal-warn-bg)] px-1 py-0.5 ring-1 ring-[var(--signal-warn)]',
                    )}
                    data-testid="strict-wire-prep-controls"
                  >
                    {props.onStepStripWire && (
                      <Button
                        type="button"
                        size="xs"
                        variant={props.wirePrepState !== 'raw' ? 'secondary' : 'outline'}
                        disabled={props.wirePrepState !== 'raw'}
                        className="h-7 px-2 text-xs"
                        onClick={props.onStepStripWire}
                      >
                        {props.wirePrepState !== 'raw' ? '已剥线' : '1.剥线'}
                      </Button>
                    )}
                    {props.onStepCrimpWire && (
                      <Button
                        type="button"
                        size="xs"
                        variant={props.wirePrepState === 'crimped' ? 'secondary' : 'outline'}
                        disabled={props.wirePrepState !== 'stripped'}
                        className="h-7 px-2 text-xs"
                        onClick={props.onStepCrimpWire}
                      >
                        {props.wirePrepState === 'crimped' ? '已压接' : '2.压接'}
                      </Button>
                    )}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          size="xs"
                          variant={props.wirePrepState === 'crimped' ? 'secondary' : 'default'}
                          className={cn(
                            'h-7 px-2 text-xs',
                            props.wirePrepState === 'crimped' &&
                              'border border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)] text-[var(--signal-ok-text)]',
                          )}
                          onClick={props.onOneClickWirePrep}
                        >
                          {props.wirePrepState === 'crimped' ? '备线就绪' : '一键预制'}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        规范施工档：接线前需剥线 8 mm 并压接冷压端子（或一键预制）
                      </TooltipContent>
                    </Tooltip>
                  </div>
                )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Docked 5-Tool Strip + Undo/Redo + Construction Mode */}
      <div
        className="flex h-9 items-center justify-between gap-2 px-2.5"
        role="toolbar"
        aria-label="电工实训工具栏"
      >
        <div className="flex min-w-0 items-center gap-1.5">
            <ToggleGroup
              type="single"
              variant="default"
              size="sm"
              spacing={0}
              value={props.activeTool}
              onValueChange={(v) => {
                if (v) props.onSelectTool(v as ActiveWorkbenchTool)
              }}
            >
              {PRIMARY_TOOLS.map((item) => {
                const isActive = props.activeTool === item.id
                const isGuidedWireHint = Boolean(props.guidedWireToolHint && item.id === 'wire')
                return (
                  <Tooltip key={item.id} open={isGuidedWireHint ? true : undefined}>
                    <TooltipTrigger asChild>
                      <ToggleGroupItem
                        value={item.id}
                        data-testid={`tool-dock-${item.id}`}
                        data-guided-hint={isGuidedWireHint ? 'true' : undefined}
                        className={cn(
                          'h-7 gap-1 px-2 text-xs',
                          isActive &&
                            'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground',
                          isGuidedWireHint &&
                            !isActive &&
                            'bg-primary/15 text-primary ring-2 ring-primary/80',
                        )}
                      >
                        <ToolIcon tool={item.id} />
                        <span>{item.label}</span>
                      </ToggleGroupItem>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="flex items-center gap-1.5">
                      <span>
                        {isGuidedWireHint ? '接线也可按 W 切换布线工具' : item.tip}
                      </span>
                      <Kbd>{item.hotkey}</Kbd>
                    </TooltipContent>
                  </Tooltip>
                )
              })}
            </ToggleGroup>

            <Separator orientation="vertical" className="h-4" />

            <ButtonGroup aria-label="撤销与重做">
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={!props.canUndo}
                      onClick={props.onUndo}
                      aria-label="撤销上一步操作"
                    >
                      <Undo2 className="size-3.5" />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top" className="flex items-center gap-1.5">
                  <span>{props.canUndo ? '撤销上一步编辑' : '暂无可撤销操作'}</span>
                  <Kbd>Ctrl+Z</Kbd>
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={!props.canRedo}
                      onClick={props.onRedo}
                      aria-label="重做操作"
                    >
                      <Redo2 className="size-3.5" />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top" className="flex items-center gap-1.5">
                  <span>{props.canRedo ? '重做编辑' : '暂无可重做操作'}</span>
                  <Kbd>Ctrl+Y</Kbd>
                </TooltipContent>
              </Tooltip>
            </ButtonGroup>
        </div>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="xs"
              variant={props.constructionMode === 'strict' ? 'secondary' : 'outline'}
              onClick={props.onToggleConstructionMode}
              className="h-7 shrink-0 px-2.5 text-xs"
            >
              {props.constructionMode === 'strict' ? '规范施工' : '高效联调'}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">
            {props.constructionMode === 'strict'
              ? '规范施工档：接线后须用螺丝刀紧固端子（点击切至高效联调档）'
              : '高效联调档：自动完成剥线、压接与紧固（点击切回规范施工档）'}
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}
