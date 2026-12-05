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
import type { ActiveWorkbenchTool, WirePhaseCode } from '@/store/workbench-store'

export type CameraPresetId = 'cabinet' | 'motor' | 'island' | 'top' | 'overview' | 'fps'

export interface WorkbenchBottomBarProps {
  readonly activeProject: PlcProject
  readonly isAutomationScene: boolean
  readonly isSoftIoAutomationMode: boolean
  readonly automation: AutomationRuntimeStatus | null
  readonly activeAutomationDef: BenchmarkSceneDefinition | null
  readonly activeTool: ActiveWorkbenchTool
  readonly wirePhase: WirePhaseCode
  readonly wireCrossSectionMm2: WireCrossSectionMm2
  readonly wireFerrule: WireFerrule
  readonly wireLabelTube: string
  readonly wirePrepState: 'raw' | 'stripped' | 'crimped'
  readonly showWirePrepStrip: boolean
  readonly constructionMode: ConstructionMode
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly cameraMode: 'fps' | 'focus'
  readonly activeCameraPreset: CameraPresetId
  readonly onSelectTool: (tool: ActiveWorkbenchTool) => void
  readonly onSelectWirePhase: (phase: WirePhaseCode) => void
  readonly onSelectCrossSection: (size: WireCrossSectionMm2) => void
  readonly onSelectFerrule: (ferrule: WireFerrule) => void
  readonly onChangeLabelTube: (label: string) => void
  readonly onOneClickWirePrep: () => void
  readonly onToggleConstructionMode: () => void
  readonly onUndo: () => void
  readonly onRedo: () => void
  readonly onSetAutomationControl: (controlId: string, value: number | boolean) => void
  readonly onResetAutomationScene: () => void
  readonly onSelectCameraPreset: (preset: CameraPresetId) => void
}

const WIRE_PHASES: readonly { code: WirePhaseCode; label: string; className: string }[] = [
  { code: 'L1', label: 'L1 黄相', className: 'phase-l1' },
  { code: 'L2', label: 'L2 绿相', className: 'phase-l2' },
  { code: 'L3', label: 'L3 红相', className: 'phase-l3' },
  { code: 'N', label: 'N 淡蓝零线', className: 'phase-n' },
  { code: 'PE', label: 'PE 黄绿保护地', className: 'phase-pe' },
  { code: 'CTRL_R', label: '控制线 红', className: 'phase-ctrl-r' },
  { code: 'CTRL_K', label: '控制线 黑', className: 'phase-ctrl-k' },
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

export function WorkbenchBottomBar(props: WorkbenchBottomBarProps) {
  // Single authoritative camera value prevents dual-highlight between Island & FPS Roam
  const effectiveCameraValue: CameraPresetId =
    props.cameraMode === 'fps' ? 'fps' : props.activeCameraPreset

  const useIslandCameraSet =
    props.isAutomationScene &&
    props.activeProject.sceneId !== 'A-09' &&
    props.activeProject.sceneId !== 'A-10'

  return (
    <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 z-10 flex items-end justify-between gap-2">
      {/* Left / Center Contextual Tool or Automation Dock */}
      {props.isSoftIoAutomationMode && props.automation && props.activeAutomationDef ? (
        <div
          className="pointer-events-auto flex max-w-[calc(100%-210px)] flex-wrap items-center gap-2 rounded-sm border border-border bg-card/95 px-2.5 py-1.5 shadow-md"
          role="toolbar"
          aria-label="自动化场景现场操控台"
        >
          <Badge variant="secondary" className="mono h-5.5 shrink-0 px-1.5 text-[11px]">
            {props.activeProject.sceneId} ·{' '}
            {props.automation.sceneSnapshot.metrics.phaseLabel}
          </Badge>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                onClick={props.onResetAutomationScene}
                aria-label="复位工艺场景"
              >
                <RotateCcw className="size-3" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">复位当前工艺场景</TooltipContent>
          </Tooltip>

          <Separator orientation="vertical" className="h-4" />

          {props.activeAutomationDef.operatorControls.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {props.activeAutomationDef.operatorControls.slice(0, 4).map((ctrl) => {
                const val =
                  props.automation!.sceneSnapshot.operatorControls[ctrl.id] ?? ctrl.defaultValue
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
                      <span className="mono tabular w-7 text-right text-[11px] font-semibold">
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
      ) : (
        <div className="pointer-events-auto flex flex-col items-start gap-1.5">
          {/* Contextual Wire Prep Strip (slides in cleanly when Wire tool is active) */}
          <AnimatePresence>
            {props.showWirePrepStrip && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.15, ease: 'easeOut' }}
                className="flex flex-wrap items-center gap-1.5 rounded-sm border border-border bg-card/95 px-2 py-1 shadow-md"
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
                  <SelectTrigger aria-label="导线线径" className="mono h-6.5 w-auto min-w-[92px] gap-1 px-2 text-xs">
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
                  <SelectTrigger aria-label="冷压端子规格" className="h-6.5 w-auto min-w-[74px] gap-1 px-2 text-xs">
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
                  className="mono h-6.5 w-16 px-1.5 text-xs"
                />

                {props.constructionMode === 'strict' && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        size="xs"
                        variant={props.wirePrepState === 'crimped' ? 'secondary' : 'default'}
                        className={cn(
                          'h-6.5 px-2 text-[11px]',
                          props.wirePrepState === 'crimped' &&
                            'border border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)] text-[var(--signal-ok-text)]',
                        )}
                        onClick={props.onOneClickWirePrep}
                      >
                        {props.wirePrepState === 'crimped' ? '已预制' : '一键预制'}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top">一键剥线 8 mm + 压接冷压端子</TooltipContent>
                  </Tooltip>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* 5-Tool Dock + Undo/Redo + Construction Mode */}
          <div
            className="flex items-center gap-1.5 rounded-sm border border-border bg-card/95 px-2 py-1 shadow-md"
            role="toolbar"
            aria-label="电工实训工具栏"
          >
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
                return (
                  <Tooltip key={item.id}>
                    <TooltipTrigger asChild>
                      <ToggleGroupItem
                        value={item.id}
                        className={cn(
                          'h-7 gap-1 px-2 text-xs',
                          isActive &&
                            'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground',
                        )}
                      >
                        <ToolIcon tool={item.id} />
                        <span>{item.label}</span>
                      </ToggleGroupItem>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="flex items-center gap-1.5">
                      <span>{item.tip}</span>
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

            <Separator orientation="vertical" className="h-4" />

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant={props.constructionMode === 'strict' ? 'secondary' : 'outline'}
                  onClick={props.onToggleConstructionMode}
                  className="h-7 px-2 text-xs"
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
      )}

      {/* Right Camera Preset Capsule (strictly single-selected ToggleGroup) */}
      <div
        className="pointer-events-auto shrink-0 rounded-sm border border-border bg-card/95 p-0.5 shadow-md"
        aria-label="三维机位切换"
        data-testid="camera-preset-pill"
      >
        <ToggleGroup
          type="single"
          variant="default"
          size="sm"
          spacing={0}
          value={effectiveCameraValue}
          onValueChange={(v) => {
            if (v) props.onSelectCameraPreset(v as CameraPresetId)
          }}
        >
          {useIslandCameraSet ? (
            <>
              <ToggleGroupItem
                value="island"
                className="h-7 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                岛台
              </ToggleGroupItem>
              <ToggleGroupItem
                value="top"
                className="h-7 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                俯视
              </ToggleGroupItem>
              <ToggleGroupItem
                value="overview"
                className="h-7 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                全景
              </ToggleGroupItem>
            </>
          ) : (
            <>
              <ToggleGroupItem
                value="cabinet"
                className="h-7 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                柜面
              </ToggleGroupItem>
              <ToggleGroupItem
                value="motor"
                className="h-7 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                电机
              </ToggleGroupItem>
            </>
          )}
          <ToggleGroupItem
            value="fps"
            className="h-7 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
          >
            漫游
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
    </div>
  )
}
