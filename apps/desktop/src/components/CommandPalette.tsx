import { AUTOMATION_SCENES, DEVICE_PEDIA_CATALOG, ELECTRICAL_LABS } from '@plc-sim/training-packs'
import {
  Activity,
  Box,
  Cable,
  Cpu,
  ExternalLink,
  Gauge,
  LayoutGrid,
  Monitor,
  MousePointer2,
  Redo2,
  Scissors,
  SunMoon,
  Type,
  Undo2,
  Wrench,
  Zap,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command'
import { Kbd } from '@/components/ui/kbd'
import { useModalHotkeyIsolation, useScopedHotkey, WORKBENCH_HOTKEY_MAP } from '@/lib/hotkeys'
import type { ActiveWorkbenchTool, WorkbenchLayoutPreset } from '@/store/workbench-store'

export interface CommandPaletteProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly isWorkbench: boolean
  readonly isAutomationScene?: boolean
  readonly canUndo?: boolean
  readonly canRedo?: boolean
  readonly fontScale: '1' | '1.25'
  readonly theme: 'light' | 'dark'
  readonly onOpenElectricalLab: (labId: string) => void
  readonly onOpenAutomationScene: (sceneId: string) => void
  readonly onOpenPediaDevice: (deviceId: string) => void
  readonly onApplyLayoutPreset?: (preset: WorkbenchLayoutPreset) => void
  readonly onToggleLeftDock?: () => void
  readonly onToggleBottomDock?: () => void
  readonly onToggleRightDock?: () => void
  readonly onSelectTool?: (tool: ActiveWorkbenchTool) => void
  readonly onOpenMeterTab?: () => void
  readonly onOpenPopoutSchematic?: () => void
  readonly onOpenIoModal?: () => void
  readonly onOpenHmiModal?: () => void
  readonly onUndo?: () => void
  readonly onRedo?: () => void
  readonly onToggleTheme: () => void
  readonly onToggleFontScale: () => void
  readonly onOpenDiagnostics: () => void
}

export function CommandPalette(props: CommandPaletteProps) {
  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.commandPalette.keys,
    'global',
    () => props.onOpenChange(!props.open),
    { enableOnFormTags: true },
    [props.open, props.onOpenChange],
  )

  useModalHotkeyIsolation(props.open)

  const run = (fn: () => void) => {
    props.onOpenChange(false)
    fn()
  }

  return (
    <CommandDialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="全局命令面板"
      description="搜索实训项目、元器件百科、电工工具与视图覆盖项"
      className="max-w-lg"
    >
      <Command label="全局快捷搜索与操作">
        <CommandInput placeholder="搜索实训项目、元器件百科、工具快捷键或命令..." />
        <CommandList className="max-h-80">
          <CommandEmpty>未找到匹配的实训或命令</CommandEmpty>

          {/* Electrical Workbench-only View Overrides (hidden in PLC Automation scenes) */}
          {props.isWorkbench && !props.isAutomationScene && props.onApplyLayoutPreset && (
            <CommandGroup heading="阶段布局预设与分栏开关（电工实训）">
              <CommandItem onSelect={() => run(() => props.onApplyLayoutPreset!('wiring'))}>
                <LayoutGrid className="size-3.5 text-muted-foreground" />
                <span>接线专注（左向导 + 大幅 3D）</span>
              </CommandItem>
              <CommandItem onSelect={() => run(() => props.onApplyLayoutPreset!('schematic'))}>
                <LayoutGrid className="size-3.5 text-muted-foreground" />
                <span>原理对照（上 3D + 下宽幅 GB/T 4728 原理图）</span>
              </CommandItem>
              <CommandItem onSelect={() => run(() => props.onApplyLayoutPreset!('meter_fault'))}>
                <Wrench className="size-3.5 text-muted-foreground" />
                <span>仪表排故（3D + 横版万用表 + 右排故）</span>
              </CommandItem>
              <CommandItem onSelect={() => run(() => props.onApplyLayoutPreset!('focus_3d'))}>
                <Monitor className="size-3.5 text-muted-foreground" />
                <span>专注 3D 视口（收起全部停靠栏）</span>
              </CommandItem>
              {props.onToggleLeftDock && (
                <CommandItem onSelect={() => run(() => props.onToggleLeftDock!())}>
                  <LayoutGrid className="size-3.5 text-muted-foreground" />
                  <span>切换左侧步骤向导栏</span>
                </CommandItem>
              )}
              {props.onToggleBottomDock && (
                <CommandItem onSelect={() => run(() => props.onToggleBottomDock!())}>
                  <LayoutGrid className="size-3.5 text-muted-foreground" />
                  <span>切换底部宽幅坞（原理图 / 横版万用表）</span>
                </CommandItem>
              )}
              {props.onToggleRightDock && (
                <CommandItem onSelect={() => run(() => props.onToggleRightDock!())}>
                  <LayoutGrid className="size-3.5 text-muted-foreground" />
                  <span>切换右侧检查面板</span>
                </CommandItem>
              )}
            </CommandGroup>
          )}

          {/* Electrical single-key tool shortcuts */}
          {props.isWorkbench && !props.isAutomationScene && props.onSelectTool && (
            <>
              <CommandSeparator />
              <CommandGroup heading="电工工具快捷键">
                <CommandItem onSelect={() => run(() => props.onSelectTool!('select'))}>
                  <MousePointer2 className="size-3.5 text-muted-foreground" />
                  <span>选择与操控</span>
                  <CommandShortcut>
                    <Kbd>{WORKBENCH_HOTKEY_MAP.toolSelect.display}</Kbd>
                  </CommandShortcut>
                </CommandItem>
                <CommandItem onSelect={() => run(() => props.onSelectTool!('wire'))}>
                  <Cable className="size-3.5 text-muted-foreground" />
                  <span>三维布线工具</span>
                  <CommandShortcut>
                    <Kbd>{WORKBENCH_HOTKEY_MAP.toolWire.display}</Kbd>
                  </CommandShortcut>
                </CommandItem>
                <CommandItem onSelect={() => run(() => props.onSelectTool!('screwdriver'))}>
                  <Wrench className="size-3.5 text-muted-foreground" />
                  <span>绝缘螺丝刀（悬停端子按 E 快捷拧紧）</span>
                  <CommandShortcut>
                    <Kbd>{WORKBENCH_HOTKEY_MAP.toolScrewdriver.display}</Kbd>
                  </CommandShortcut>
                </CommandItem>
                <CommandItem onSelect={() => run(() => props.onSelectTool!('cutter'))}>
                  <Scissors className="size-3.5 text-muted-foreground" />
                  <span>斜口剪线钳</span>
                  <CommandShortcut>
                    <Kbd>{WORKBENCH_HOTKEY_MAP.toolCutter.display}</Kbd>
                  </CommandShortcut>
                </CommandItem>
                <CommandItem onSelect={() => run(() => props.onSelectTool!('probe'))}>
                  <Zap className="size-3.5 text-muted-foreground" />
                  <span>低压验电笔</span>
                  <CommandShortcut>
                    <Kbd>{WORKBENCH_HOTKEY_MAP.toolProbe.display}</Kbd>
                  </CommandShortcut>
                </CommandItem>
                {props.onOpenMeterTab && (
                  <CommandItem onSelect={() => run(() => props.onOpenMeterTab!())}>
                    <Gauge className="size-3.5 text-muted-foreground" />
                    <span>打开数字万用表与检测面板</span>
                    <CommandShortcut>
                      <Kbd>{WORKBENCH_HOTKEY_MAP.openMeter.display}</Kbd>
                    </CommandShortcut>
                  </CommandItem>
                )}
              </CommandGroup>
            </>
          )}

          {/* Context-aware PLC Workbench view override */}
          {props.isWorkbench && props.isAutomationScene && props.onApplyLayoutPreset && (
            <CommandGroup heading="自动化工作台视图与分栏">
              <CommandItem onSelect={() => run(() => props.onApplyLayoutPreset!('meter_fault'))}>
                <Monitor className="size-3.5 text-muted-foreground" />
                <span>展开联调与工艺监控面板</span>
              </CommandItem>
              <CommandItem onSelect={() => run(() => props.onApplyLayoutPreset!('schematic'))}>
                <LayoutGrid className="size-3.5 text-muted-foreground" />
                <span>展开底部 PLC 实时 I/O 监控条</span>
              </CommandItem>
              <CommandItem onSelect={() => run(() => props.onApplyLayoutPreset!('focus_3d'))}>
                <Monitor className="size-3.5 text-muted-foreground" />
                <span>专注 3D 工艺岛台（收起全部停靠栏）</span>
              </CommandItem>
              {props.onToggleBottomDock && (
                <CommandItem onSelect={() => run(() => props.onToggleBottomDock!())}>
                  <LayoutGrid className="size-3.5 text-muted-foreground" />
                  <span>切换底部实时 I/O 监控坞</span>
                </CommandItem>
              )}
              {props.onToggleRightDock && (
                <CommandItem onSelect={() => run(() => props.onToggleRightDock!())}>
                  <LayoutGrid className="size-3.5 text-muted-foreground" />
                  <span>切换右侧联调监控面板</span>
                </CommandItem>
              )}
            </CommandGroup>
          )}

          <CommandGroup heading="常用操作">
            {props.isWorkbench && props.onUndo && (
              <CommandItem
                disabled={!props.canUndo}
                onSelect={() => run(() => props.onUndo!())}
              >
                <Undo2 className="size-3.5 text-muted-foreground" />
                <span>撤销上一步编辑</span>
                <CommandShortcut>
                  <Kbd>{WORKBENCH_HOTKEY_MAP.undo.display}</Kbd>
                </CommandShortcut>
              </CommandItem>
            )}
            {props.isWorkbench && props.onRedo && (
              <CommandItem
                disabled={!props.canRedo}
                onSelect={() => run(() => props.onRedo!())}
              >
                <Redo2 className="size-3.5 text-muted-foreground" />
                <span>重做上一步编辑</span>
                <CommandShortcut>
                  <Kbd>{WORKBENCH_HOTKEY_MAP.redo.display}</Kbd>
                </CommandShortcut>
              </CommandItem>
            )}
            {props.isWorkbench && !props.isAutomationScene && props.onOpenPopoutSchematic && (
              <CommandItem onSelect={() => run(() => props.onOpenPopoutSchematic!())}>
                <ExternalLink className="size-3.5 text-muted-foreground" />
                <span>在独立窗口弹出 GB/T 4728 交互原理图</span>
              </CommandItem>
            )}
            {props.isWorkbench && props.isAutomationScene && props.onOpenIoModal && (
              <CommandItem onSelect={() => run(() => props.onOpenIoModal!())}>
                <Cpu className="size-3.5 text-muted-foreground" />
                <span>打开自由 I/O 地址映射表</span>
              </CommandItem>
            )}
            {props.isWorkbench && props.isAutomationScene && props.onOpenHmiModal && (
              <CommandItem onSelect={() => run(() => props.onOpenHmiModal!())}>
                <Monitor className="size-3.5 text-muted-foreground" />
                <span>打开 7 寸虚拟工业触摸屏（HMI）</span>
              </CommandItem>
            )}
            <CommandItem onSelect={() => run(props.onToggleFontScale)}>
              <Type className="size-3.5 text-muted-foreground" />
              <span>
                {props.fontScale === '1.25'
                  ? '恢复标准字号（1.0×）'
                  : '开启教室投影大字模式（1.25×）'}
              </span>
            </CommandItem>
            <CommandItem onSelect={() => run(props.onToggleTheme)}>
              <SunMoon className="size-3.5 text-muted-foreground" />
              <span>{props.theme === 'light' ? '切换深色实训主题' : '切换浅色投影主题'}</span>
            </CommandItem>
            <CommandItem onSelect={() => run(props.onOpenDiagnostics)}>
              <Activity className="size-3.5 text-muted-foreground" />
              <span>关于与系统诊断</span>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          <CommandGroup heading="电工实训（E-01 ~ E-08）">
            {ELECTRICAL_LABS.map((lab) => (
              <CommandItem
                key={lab.id}
                value={`${lab.id} ${lab.title} ${lab.bomSummary}`}
                onSelect={() => run(() => props.onOpenElectricalLab(lab.id))}
              >
                <Badge variant="secondary" className="mono h-5 min-w-11 justify-center px-1.5 text-xs">
                  {lab.id}
                </Badge>
                <span className="truncate">{lab.title}</span>
              </CommandItem>
            ))}
            <CommandItem
              value="VFD-BENCH 变频器调速实训台"
              onSelect={() => run(() => props.onOpenElectricalLab('VFD-BENCH'))}
            >
              <Badge variant="secondary" className="mono h-5 min-w-11 justify-center px-1.5 text-xs">
                VFD
              </Badge>
              <span className="truncate">通用变频器多段速与加减速调试台</span>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          <CommandGroup heading="PLC 自动化场景（A-01 ~ A-20）">
            {AUTOMATION_SCENES.map((scene) => (
              <CommandItem
                key={scene.id}
                value={`${scene.id} ${scene.title} ${scene.ioScale}`}
                onSelect={() => run(() => props.onOpenAutomationScene(scene.id))}
              >
                <Badge variant="secondary" className="mono h-5 min-w-11 justify-center px-1.5 text-xs">
                  {scene.id}
                </Badge>
                <span className="truncate">{scene.title}</span>
              </CommandItem>
            ))}
          </CommandGroup>

          <CommandSeparator />

          <CommandGroup heading="3D 元器件拆解百科（38 种）">
            {DEVICE_PEDIA_CATALOG.map((entry) => (
              <CommandItem
                key={entry.id}
                value={`${entry.gbSymbol} ${entry.name} ${entry.typicalModel}`}
                onSelect={() => run(() => props.onOpenPediaDevice(entry.id))}
              >
                <Box className="size-3.5 shrink-0 text-muted-foreground" />
                <Badge variant="outline" className="mono h-5 min-w-10 justify-center px-1 text-xs">
                  {entry.gbSymbol}
                </Badge>
                <span className="truncate">{entry.name}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
