import { useState } from 'react'
import type { PlcProject } from '@plc-sim/core'
import type { AutomationRuntimeStatus } from '@plc-sim/sim-worker'
import { AUTOMATION_SCENES, ELECTRICAL_LABS } from '@plc-sim/training-packs'
import {
  ArrowLeft,
  ChevronDown,
  Cpu,
  ExternalLink,
  FolderOpen,
  LayoutGrid,
  Mic,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  Power,
  Save,
  Search,
  Square,
  Trash2,
} from 'lucide-react'
import { AppTitleBar } from '@/components/AppTitleBar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatDurationClock } from '@/recorder/recording-controller'
import { cn } from '@/lib/utils'
import type {
  ElectricalEntryMode,
  RecordingPreset,
  RecordingStatus,
  WorkbenchLayoutPreset,
} from '@/store/workbench-store'

export interface WorkbenchTopBarProps {
  readonly activeProject: PlcProject
  readonly isAutomationScene: boolean
  readonly isSoftIoAutomationMode: boolean
  readonly isExternalPlc: boolean
  readonly electricalEntryMode: ElectricalEntryMode
  readonly layoutPreset: WorkbenchLayoutPreset
  readonly leftDockOpen: boolean
  readonly bottomDockOpen: boolean
  readonly rightDockOpen: boolean
  readonly stepProgress?: { readonly completed: number; readonly total: number } | null
  readonly wireCount: number
  readonly qf1State: { readonly id: string; readonly closed: boolean; readonly tripped: boolean } | null
  readonly automation?: AutomationRuntimeStatus | null
  readonly hasAutomation?: boolean
  readonly builtinPlcRunning?: boolean
  readonly builtinPlcProgramSource?: 'demo' | 'student'
  readonly onRunStandardDemo?: () => void
  readonly show3dIoTags: boolean
  readonly show3dControlHint?: boolean
  readonly recordingStatus: RecordingStatus
  readonly recordingPreset: RecordingPreset
  readonly micEnabled: boolean
  readonly clickRippleEnabled: boolean
  readonly recordingElapsedMs: number
  readonly recordingBytes: number
  readonly onRequestReturnToLauncher: () => void
  readonly onRequestSwitchElectrical: (sceneId: string, mode: ElectricalEntryMode) => void
  readonly onRequestClearAllWires: () => void
  readonly onSwitchAutomationScene: (sceneId: string) => void
  readonly onOpenProjectFile: () => void
  readonly onSaveProjectFile: () => void
  readonly onApplyLayoutPreset: (preset: WorkbenchLayoutPreset) => void
  readonly onToggleLeftDock: (open: boolean) => void
  readonly onToggleBottomDock: (open: boolean) => void
  readonly onToggleRightDock: (open: boolean) => void
  readonly onOpenPopoutSchematic: () => void
  readonly onToggleQf1: (breakerId: string, nextClosed: boolean) => void
  readonly onToggleBuiltinRun: (nextRunning: boolean) => void
  readonly onToggle3dIoTags: () => void
  readonly onToggle3dControlHint?: () => void
  readonly onOpenIoModal: () => void
  readonly onOpenHmiModal: () => void
  readonly onStartRecording: () => void
  readonly onPauseOrResumeRecording: () => void
  readonly onStopAndSaveRecording: () => void
  readonly onSetRecordingPreset: (preset: RecordingPreset) => void
  readonly onToggleMic: () => void
  readonly onToggleClickRipple: () => void
  readonly onOpenCommandPalette: () => void
}

function formatEntryModeTag(mode: ElectricalEntryMode): string {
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

/**
 * Compact Workbench Titlebar strictly capped at `<= 9` visible primary buttons
 * across Electrical (8) and Automation (9) modes including recording state (`DESIGN.md` Section 1).
 */
export function WorkbenchTopBar(props: WorkbenchTopBarProps) {
  const [projectMenuOpen, setProjectMenuOpen] = useState(false)
  const { activeProject, isAutomationScene, isSoftIoAutomationMode, qf1State, automation } = props
  const hasAutomation = props.hasAutomation ?? Boolean(automation)
  const builtinPlcRunning = props.builtinPlcRunning ?? Boolean(automation?.builtinPlcRunning)
  const isRecordingActive =
    props.recordingStatus === 'recording' || props.recordingStatus === 'paused'
  const isFinalizing = props.recordingStatus === 'finalizing'

  return (
    <AppTitleBar
      left={
        <div className="flex min-w-0 items-center gap-1.5">
          {/* 1. Back to Launcher — never silently disabled during recording */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={props.onRequestReturnToLauncher}
                className="h-7 shrink-0 gap-1 px-2 text-xs"
              >
                <ArrowLeft className="size-3.5" />
                <span>大厅</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {isRecordingActive ? '录屏中返回大厅（将询问停止保存）' : '返回实训大厅'}
            </TooltipContent>
          </Tooltip>

          {/* 2. Project & Mode Switcher Popover */}
          <Popover open={projectMenuOpen} onOpenChange={setProjectMenuOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 min-w-0 max-w-[330px] gap-1.5 px-2 text-xs font-medium"
                data-testid="topbar-project-trigger"
              >
                <Badge
                  variant="secondary"
                  className="mono h-5 shrink-0 rounded-sm px-1.5 text-xs font-semibold text-primary"
                >
                  {activeProject.sceneId}
                </Badge>
                <span className="truncate text-foreground">{activeProject.name}</span>
                {!isAutomationScene && (
                  <Badge variant="outline" className="h-5 shrink-0 rounded-sm px-1.5 text-xs font-normal">
                    {formatEntryModeTag(props.electricalEntryMode)}
                  </Badge>
                )}
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-76 p-3" align="start" sideOffset={6}>
              <div className="flex flex-col gap-3">
                {!isAutomationScene && (
                  <div className="flex flex-col gap-1.5">
                    <p className="text-xs font-medium text-muted-foreground">当前实训模式</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          ['guided', '引导接线（空线）'],
                          ['autonomous', '自主接线（空线）'],
                          ['demo', '标准示范（满线）'],
                          ['troubleshoot', '排故练手（注障）'],
                        ] as const
                      ).map(([m, label]) => (
                        <Button
                          key={m}
                          type="button"
                          size="xs"
                          variant={props.electricalEntryMode === m ? 'default' : 'outline'}
                          onClick={() => {
                            setProjectMenuOpen(false)
                            props.onRequestSwitchElectrical(activeProject.sceneId, m)
                          }}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    {isAutomationScene ? '切换自动化场景' : '快速切换电工实训'}
                  </p>
                  {isAutomationScene ? (
                    <Select
                      value={activeProject.sceneId}
                      onValueChange={(v) => {
                        setProjectMenuOpen(false)
                        props.onSwitchAutomationScene(v)
                      }}
                    >
                      <SelectTrigger className="h-8 w-full min-w-0 text-xs [&_[data-slot=select-value]]:truncate">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {AUTOMATION_SCENES.map((sc) => (
                          <SelectItem key={sc.id} value={sc.id} className="text-xs">
                            {sc.id} · {sc.title}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Select
                      value={activeProject.sceneId}
                      onValueChange={(v) => {
                        setProjectMenuOpen(false)
                        props.onRequestSwitchElectrical(v, 'guided')
                      }}
                    >
                      <SelectTrigger
                        aria-label="快速切换电工实训"
                        className="h-8 w-full min-w-0 text-xs [&_[data-slot=select-value]]:truncate"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ELECTRICAL_LABS.map((lab) => (
                          <SelectItem key={lab.id} value={lab.id} className="text-xs">
                            {lab.id} · {lab.title}
                          </SelectItem>
                        ))}
                        <SelectItem value="VFD-BENCH" className="text-xs">
                          VFD-BENCH · 通用变频器调试台
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </div>

                {!isAutomationScene && props.wireCount > 0 && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="w-full justify-start gap-1.5 text-destructive hover:text-destructive"
                    onClick={() => {
                      setProjectMenuOpen(false)
                      props.onRequestClearAllWires()
                    }}
                  >
                    <Trash2 className="size-3.5" />
                    <span>清空当前柜内全部导线 ({props.wireCount} 根)</span>
                  </Button>
                )}

                <Separator />

                <div className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-muted-foreground">录屏采集设置</p>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">分辨率</span>
                    <Select
                      value={props.recordingPreset}
                      onValueChange={(v) => props.onSetRecordingPreset(v as RecordingPreset)}
                    >
                      <SelectTrigger className="mono h-7 w-36 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1080p30" className="mono text-xs">
                          1080p · 30 fps
                        </SelectItem>
                        <SelectItem value="720p24" className="mono text-xs">
                          720p · 24 fps
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <Mic className="size-3.5" /> 麦克风混音
                    </span>
                    <Switch checked={props.micEnabled} onCheckedChange={props.onToggleMic} />
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">点击波纹标注</span>
                    <Switch
                      checked={props.clickRippleEnabled}
                      onCheckedChange={props.onToggleClickRipple}
                    />
                  </div>
                  {props.recordingBytes > 0 && (
                    <span className="mono text-xs text-muted-foreground">
                      上次写入 {(props.recordingBytes / (1024 * 1024)).toFixed(2)} MiB
                    </span>
                  )}
                </div>

                <Separator />

                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="gap-1"
                    onClick={() => {
                      setProjectMenuOpen(false)
                      props.onOpenProjectFile()
                    }}
                  >
                    <FolderOpen className="size-3.5" />
                    <span>打开工程</span>
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    className="gap-1"
                    onClick={() => {
                      setProjectMenuOpen(false)
                      props.onSaveProjectFile()
                    }}
                  >
                    <Save className="size-3.5" />
                    <span>保存工程</span>
                  </Button>
                </div>
              </div>
            </PopoverContent>
          </Popover>

          {/* 3. Unified View Menu Dropdown (4 Stage Presets + 3 Independent Pane Toggles) */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 shrink-0 gap-1 px-2 text-xs"
                data-testid="topbar-view-menu-btn"
              >
                <LayoutGrid className="size-3.5" />
                <span>视图</span>
                <ChevronDown className="size-3 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              <DropdownMenuLabel className="text-xs">阶段布局预设</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={props.layoutPreset}
                onValueChange={(v) => props.onApplyLayoutPreset(v as WorkbenchLayoutPreset)}
              >
                {!isAutomationScene ? (
                  <>
                    <DropdownMenuRadioItem value="wiring" className="text-xs">
                      接线专注（左向导 + 大幅 3D）
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="schematic" className="text-xs">
                      原理对照（上 3D + 下横幅原理图）
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="meter_fault" className="text-xs">
                      仪表排故（3D 台面表 + 右排故）
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="focus_3d" className="text-xs">
                      专注 3D（收起全部停靠栏）
                    </DropdownMenuRadioItem>
                  </>
                ) : (
                  <>
                    <DropdownMenuRadioItem value="plc_coding" className="text-xs">
                      编程专注（上 3D + 下梯形图）
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="meter_fault" className="text-xs">
                      联调工作台（3D 岛台 + 右联调）
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="schematic" className="text-xs">
                      I/O 监控对照（上 3D + 下 I/O 条）
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="focus_3d" className="text-xs">
                      专注 3D 工艺岛台（收起全部停靠栏）
                    </DropdownMenuRadioItem>
                  </>
                )}
              </DropdownMenuRadioGroup>

              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs">停靠分栏独立开关</DropdownMenuLabel>
              <DropdownMenuCheckboxItem
                checked={props.leftDockOpen}
                onCheckedChange={(v) => props.onToggleLeftDock(Boolean(v))}
                className="text-xs"
              >
                左侧栏（{isAutomationScene ? '联调向导' : '步骤向导'}）
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem
                checked={props.bottomDockOpen}
                onCheckedChange={(v) => props.onToggleBottomDock(Boolean(v))}
                className="text-xs"
              >
                底部宽幅坞（{isSoftIoAutomationMode ? '梯形图 / 实时 I/O 条' : 'GB/T 4728 交互原理图'}）
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem
                checked={props.rightDockOpen}
                onCheckedChange={(v) => props.onToggleRightDock(Boolean(v))}
                className="text-xs"
              >
                右侧检查面板
              </DropdownMenuCheckboxItem>

              {!isAutomationScene && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="gap-1.5 text-xs"
                    onClick={props.onOpenPopoutSchematic}
                  >
                    <ExternalLink className="size-3.5" />
                    <span>弹出独立原理图对照窗口</span>
                  </DropdownMenuItem>
                </>
              )}

              {isSoftIoAutomationMode && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuCheckboxItem
                    checked={props.show3dIoTags}
                    onCheckedChange={() => props.onToggle3dIoTags()}
                    className="text-xs"
                  >
                    显示 3D 设备 I/O 悬浮标签
                  </DropdownMenuCheckboxItem>
                </>
              )}

              {props.onToggle3dControlHint && (
                <>
                  {!isSoftIoAutomationMode && <DropdownMenuSeparator />}
                  <DropdownMenuCheckboxItem
                    checked={props.show3dControlHint ?? true}
                    onCheckedChange={() => props.onToggle3dControlHint?.()}
                    className="text-xs"
                  >
                    显示 3D 操控微提示
                  </DropdownMenuCheckboxItem>
                </>
              )}

              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="justify-between gap-2 text-xs"
                onClick={props.onOpenCommandPalette}
              >
                <span className="flex items-center gap-1.5">
                  <Search className="size-3.5" />
                  <span>打开命令搜索</span>
                </span>
                <Kbd>Ctrl+K</Kbd>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {!isAutomationScene && props.stepProgress && props.stepProgress.total > 0 && (
            <span
              className="mono hidden items-center gap-0.5 rounded-sm border border-border bg-muted/60 px-1.5 py-0.5 text-xs text-muted-foreground sm:inline-flex"
              title={`实训步骤进度：已完成 ${props.stepProgress.completed} / ${props.stepProgress.total} 步`}
              data-testid="topbar-step-progress"
            >
              <span className="font-semibold text-foreground">{props.stepProgress.completed}</span>
              <span>/</span>
              <span>{props.stepProgress.total}</span>
            </span>
          )}
        </div>
      }
      right={
        <div className="flex items-center gap-1">
          {isSoftIoAutomationMode && hasAutomation ? (
            <>
              {/* 4. Builtin Standard Demo Run / Pause (explicitly distinguished from student LD download) */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <Button
                      type="button"
                      size="sm"
                      variant={builtinPlcRunning ? 'destructive' : 'default'}
                      disabled={props.isExternalPlc}
                      data-testid="topbar-builtin-run-btn"
                      onClick={() => {
                        if (builtinPlcRunning) {
                          props.onToggleBuiltinRun(false)
                        } else if (props.onRunStandardDemo) {
                          props.onRunStandardDemo()
                        } else {
                          props.onToggleBuiltinRun(true)
                        }
                      }}
                      className="h-7 gap-1 px-2.5 text-xs"
                    >
                      {builtinPlcRunning ? (
                        <Pause className="size-3.5" />
                      ) : (
                        <Play className="size-3.5" />
                      )}
                      <span>
                        {builtinPlcRunning
                          ? (props.builtinPlcProgramSource ?? props.automation?.builtinPlcProgramSource) === 'student'
                            ? '暂停我的程序'
                            : '暂停示范'
                          : '运行标准示范'}
                      </span>
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {props.isExternalPlc
                    ? '外联 PLC 模式下由外部控制器驱动运行'
                    : builtinPlcRunning
                      ? (props.builtinPlcProgramSource ?? props.automation?.builtinPlcProgramSource) === 'student'
                        ? '暂停当前正在运行的我的梯形图程序'
                        : '暂停内置标准示范程序扫描'
                      : '运行内置标准示范（不影响你的梯形图草稿）；要运行自己的程序请在梯形图编辑器点「下载并运行我的程序」'}
                </TooltipContent>
              </Tooltip>

              {/* 5. I/O Mapping Modal */}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={props.onOpenIoModal}
                className="h-7 px-2 text-xs"
              >
                I/O 映射
              </Button>

              {/* 6. Built-in 7-inch HMI Modal */}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={props.onOpenHmiModal}
                className="h-7 gap-1 px-2 text-xs"
              >
                <Cpu className="size-3.5" />
                <span>触摸屏</span>
              </Button>
            </>
          ) : (
            qf1State && (
              /* 4. Electrical Main Breaker QF1 (High-contrast primary CTA matching virtual's 上电/断电) */
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant={qf1State.closed ? 'destructive' : 'default'}
                    onClick={() => props.onToggleQf1(qf1State.id, !qf1State.closed)}
                    className="h-7 gap-1.5 px-2.5 text-xs font-medium"
                    data-testid="topbar-qf1-btn"
                  >
                    <Power className="size-3.5" />
                    <span>
                      {qf1State.tripped
                        ? 'QF1 脱扣'
                        : qf1State.closed
                          ? 'QF1 断电'
                          : 'QF1 上电'}
                    </span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {qf1State.closed
                    ? '总断路器 QF1 已合闸带电（点击拉闸断电）'
                    : '总断路器 QF1 已分闸安全（点击合闸上电）'}
                </TooltipContent>
              </Tooltip>
            )
          )}

          {/* 5/7. Recording Controls */}
          {!isRecordingActive && !isFinalizing ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={props.onStartRecording}
                  className="h-7 gap-1.5 px-2 text-xs"
                >
                  <span className="size-2 rounded-full bg-[var(--signal-err)]" />
                  <span>录屏</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                开始本地流式高清录屏（在项目菜单可调分辨率与麦克风）
              </TooltipContent>
            </Tooltip>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  disabled={isFinalizing}
                  data-testid="topbar-rec-active-btn"
                  className={cn(
                    'mono h-7 gap-1.5 px-2 text-xs font-semibold text-white',
                    props.recordingStatus === 'paused'
                      ? 'bg-[var(--signal-warn)] hover:bg-[var(--signal-warn)]/90'
                      : 'bg-[var(--signal-err)] hover:bg-[var(--signal-err)]/90',
                  )}
                  aria-live="polite"
                >
                  <span className="size-1.5 rounded-full bg-white" />
                  <span>
                    {isFinalizing
                      ? '保存中...'
                      : `REC ${formatDurationClock(props.recordingElapsedMs)}`}
                  </span>
                  <ChevronDown className="size-3 opacity-85" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuLabel className="text-xs">
                  {props.recordingStatus === 'paused' ? '录屏已暂停' : '本地流式录屏进行中'}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="gap-2 text-xs"
                  onClick={props.onPauseOrResumeRecording}
                >
                  {props.recordingStatus === 'paused' ? (
                    <Play className="size-3.5" />
                  ) : (
                    <Pause className="size-3.5" />
                  )}
                  <span>{props.recordingStatus === 'paused' ? '继续录屏' : '暂停录屏'}</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="gap-2 text-xs font-medium text-primary"
                  onClick={props.onStopAndSaveRecording}
                >
                  <Square className="size-3.5 fill-current" />
                  <span>停止并保存视频</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <Separator orientation="vertical" className="mx-0.5 h-4" />

          {/* Independent pane toggle icons (strictly <= 9 total visible header buttons including theme toggle!) */}
          <ButtonGroup aria-label="停靠栏显隐开关">
            {!isSoftIoAutomationMode && (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant={props.leftDockOpen ? 'secondary' : 'ghost'}
                      size="icon-sm"
                      aria-pressed={props.leftDockOpen}
                      aria-label={props.leftDockOpen ? '收起左侧向导栏' : '展开左侧向导栏'}
                      data-testid="topbar-toggle-left-btn"
                      onClick={() => props.onToggleLeftDock(!props.leftDockOpen)}
                      className={cn(
                        'size-7',
                        props.leftDockOpen && 'bg-primary/12 text-primary hover:bg-primary/18',
                      )}
                    >
                      <PanelLeft className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {props.leftDockOpen ? '收起左侧步骤向导' : '展开左侧步骤向导'}
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant={props.bottomDockOpen ? 'secondary' : 'ghost'}
                      size="icon-sm"
                      aria-pressed={props.bottomDockOpen}
                      aria-label={props.bottomDockOpen ? '收起底部宽幅坞' : '展开底部宽幅坞'}
                      data-testid="topbar-toggle-bottom-btn"
                      onClick={() => props.onToggleBottomDock(!props.bottomDockOpen)}
                      className={cn(
                        'size-7',
                        props.bottomDockOpen && 'bg-primary/12 text-primary hover:bg-primary/18',
                      )}
                    >
                      <PanelBottom className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {props.bottomDockOpen ? '收起底部原理图' : '展开底部交互原理图'}
                  </TooltipContent>
                </Tooltip>
              </>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant={props.rightDockOpen ? 'secondary' : 'ghost'}
                  size="icon-sm"
                  aria-pressed={props.rightDockOpen}
                  aria-label={props.rightDockOpen ? '收起右侧检查面板' : '展开右侧检查面板'}
                  data-testid="topbar-toggle-right-btn"
                  onClick={() => props.onToggleRightDock(!props.rightDockOpen)}
                  className={cn(
                    'size-7',
                    props.rightDockOpen && 'bg-primary/12 text-primary hover:bg-primary/18',
                  )}
                >
                  <PanelRight className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {props.rightDockOpen ? '收起右侧检查面板' : '展开右侧检查面板'}
              </TooltipContent>
            </Tooltip>
          </ButtonGroup>
        </div>
      }
    />
  )
}
