import { useMemo, useState } from 'react'
import { isBenchmarkAutomationSceneId } from '@plc-sim/sim-worker'
import {
  AUTOMATION_SCENES,
  DEVICE_PEDIA_CATALOG,
  DEVICE_PEDIA_FAMILIES,
  ELECTRICAL_LABS,
  INSTALLED_PEDIA_ASSET_IDS,
  type AutomationSceneCategory,
} from '@plc-sim/training-packs'
import {
  Box,
  ClipboardList,
  Cpu,
  FolderOpen,
  History,
  Info,
  Play,
  Search,
  X,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item'
import { Kbd } from '@/components/ui/kbd'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { useWorkbenchStore, type ElectricalEntryMode } from '@/store/workbench-store'
import { AppTitleBar } from './AppTitleBar'
import { CommandPalette } from './CommandPalette'
import {
  ElectricalSchematicPreview,
  PediaExplodePreview,
  PlcTopologyPreview,
} from './SchematicPreview'
import { SystemDiagnosticsModal } from './SystemDiagnosticsModal'

type LauncherTab = 'electrical' | 'plc' | 'pedia'
type PlcFilter = 'all' | AutomationSceneCategory

interface LauncherHallProps {
  runtimeMode: string
  onOpenProjectFile(): Promise<void>
}

const PLC_FILTERS: readonly { id: PlcFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'logic', label: '逻辑' },
  { id: 'motion', label: '运动' },
  { id: 'process', label: '过程' },
  { id: 'hmi', label: '含 HMI' },
]

function formatRuntimeModeLabel(mode: string): string {
  switch (mode) {
    case 'standard':
      return '离线教学桌面端就绪'
    case 'mock':
      return '本地模拟联调模式'
    case 'browser-preview':
      return '浏览器预览模式'
    default:
      return '正在初始化平台'
  }
}

function formatEntryModeLabel(mode: ElectricalEntryMode | undefined): string {
  switch (mode) {
    case 'autonomous':
      return '自主接线'
    case 'demo':
      return '标准示范'
    case 'troubleshoot':
      return '排故练手'
    default:
      return '引导接线'
  }
}

export function LauncherHall({ runtimeMode, onOpenProjectFile }: LauncherHallProps) {
  const [tab, setTab] = useState<LauncherTab>('electrical')
  const [query, setQuery] = useState('')
  const [plcFilter, setPlcFilter] = useState<PlcFilter>('all')
  const [selectedLabId, setSelectedLabId] = useState<string>(ELECTRICAL_LABS[0]!.id)
  const [selectedSceneId, setSelectedSceneId] = useState<string>(AUTOMATION_SCENES[0]!.id)
  const [selectedFamilyId, setSelectedFamilyId] = useState<string>(DEVICE_PEDIA_FAMILIES[0]!.id)

  const theme = useWorkbenchStore((s) => s.theme)
  const fontScale = useWorkbenchStore((s) => s.fontScale)
  const recentSession = useWorkbenchStore((s) => s.recentSession)
  const commandPaletteOpen = useWorkbenchStore((s) => s.commandPaletteOpen)
  const diagnosticsOpen = useWorkbenchStore((s) => s.diagnosticsOpen)
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme)
  const toggleFontScale = useWorkbenchStore((s) => s.toggleFontScale)
  const setCommandPaletteOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen)
  const setDiagnosticsOpen = useWorkbenchStore((s) => s.setDiagnosticsOpen)
  const openScene = useWorkbenchStore((s) => s.openScene)
  const resumeRecentSession = useWorkbenchStore((s) => s.resumeRecentSession)
  const openPedia = useWorkbenchStore((s) => s.openPedia)

  const normalizedQuery = query.trim().toLowerCase()

  const filteredElectrical = useMemo(() => {
    if (!normalizedQuery) return ELECTRICAL_LABS
    return ELECTRICAL_LABS.filter(
      (lab) =>
        lab.id.toLowerCase().includes(normalizedQuery) ||
        lab.title.toLowerCase().includes(normalizedQuery) ||
        lab.bomSummary.toLowerCase().includes(normalizedQuery),
    )
  }, [normalizedQuery])

  const filteredPlc = useMemo(() => {
    return AUTOMATION_SCENES.filter((scene) => {
      if (plcFilter === 'hmi') {
        if (!scene.includesHmi) return false
      } else if (plcFilter !== 'all' && scene.category !== plcFilter) {
        return false
      }
      if (!normalizedQuery) return true
      return (
        scene.id.toLowerCase().includes(normalizedQuery) ||
        scene.title.toLowerCase().includes(normalizedQuery) ||
        scene.ioScale.toLowerCase().includes(normalizedQuery)
      )
    })
  }, [normalizedQuery, plcFilter])

  const filteredPedia = useMemo(() => {
    if (!normalizedQuery) return DEVICE_PEDIA_FAMILIES
    return DEVICE_PEDIA_FAMILIES.filter(
      (fam) =>
        fam.name.toLowerCase().includes(normalizedQuery) ||
        fam.codeExamples.toLowerCase().includes(normalizedQuery) ||
        fam.devicesSummary.toLowerCase().includes(normalizedQuery),
    )
  }, [normalizedQuery])

  const activeLab =
    filteredElectrical.find((l) => l.id === selectedLabId) ??
    filteredElectrical[0] ??
    ELECTRICAL_LABS[0]!
  const activeScene =
    filteredPlc.find((s) => s.id === selectedSceneId) ??
    filteredPlc[0] ??
    AUTOMATION_SCENES[0]!
  const activeFamily =
    filteredPedia.find((f) => f.id === selectedFamilyId) ??
    filteredPedia[0] ??
    DEVICE_PEDIA_FAMILIES[0]!

  const totalPediaCount = DEVICE_PEDIA_FAMILIES.reduce((sum, f) => sum + f.count, 0)

  const clearFilters = (): void => {
    setQuery('')
    setPlcFilter('all')
  }

  const launchElectrical = (labId: string, title: string, mode: ElectricalEntryMode) => {
    openScene(labId, title, 'FULL_CABINET_WIRING', mode)
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background text-foreground">
      <AppTitleBar
        left={
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground">
              <Cpu className="size-3.5" />
            </span>
            <span className="truncate text-[0.8125rem] font-semibold tracking-tight text-foreground">
              电气控制与 PLC 虚拟仿真教学平台
            </span>
            <Separator orientation="vertical" className="hidden h-4 lg:block" />
            <span className="hidden truncate text-xs text-muted-foreground lg:inline">
              三维配电装调排故 · 西门子 / 三菱虚实联调
            </span>
          </div>
        }
        right={
          <div className="flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCommandPaletteOpen(true)}
                  className="h-7 gap-1.5 px-2 text-xs"
                >
                  <Search className="size-3.5 text-muted-foreground" />
                  <span>快速检索</span>
                  <Kbd className="text-[10px]">Ctrl+K</Kbd>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">全局命令与快速检索 (Ctrl+K)</TooltipContent>
            </Tooltip>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void onOpenProjectFile()}
              className="h-7 gap-1.5 px-2 text-xs"
            >
              <FolderOpen className="size-3.5" />
              <span>打开工程</span>
            </Button>

            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() =>
                openScene('FREE-CABINET', '自由配电柜装调', 'FULL_CABINET_WIRING', 'autonomous')
              }
              className="h-7 gap-1.5 px-2.5 text-xs"
            >
              <Play className="size-3.5" />
              <span>自由装调</span>
            </Button>
          </div>
        }
      />

      <div className="grid min-h-0 flex-1 grid-cols-[216px_minmax(0,1fr)_356px] overflow-hidden">
        {/* Pane 1: Left Navigation & Reference Rail */}
        <aside
          className="flex min-h-0 flex-col border-r border-border bg-sidebar"
          aria-label="实训模块导航"
        >
          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col gap-4 p-2.5">
              <nav className="flex flex-col gap-1" aria-label="课程库分类">
                <p className="px-2 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground">
                  实训学习路径
                </p>

                <Button
                  type="button"
                  variant={tab === 'pedia' ? 'secondary' : 'ghost'}
                  size="sm"
                  aria-pressed={tab === 'pedia'}
                  onClick={() => {
                    setTab('pedia')
                    setQuery('')
                  }}
                  className={cn(
                    'h-8 w-full justify-between px-2 text-xs font-medium',
                    tab === 'pedia' && 'bg-accent text-accent-foreground',
                  )}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Box className="size-3.5 shrink-0" />
                    <span className="truncate">1 · 3D 元器件百科</span>
                  </span>
                  <Badge variant="outline" className="mono h-4.5 px-1.5 text-[10px]">
                    {totalPediaCount}
                  </Badge>
                </Button>

                <Button
                  type="button"
                  variant={tab === 'electrical' ? 'secondary' : 'ghost'}
                  size="sm"
                  aria-pressed={tab === 'electrical'}
                  onClick={() => {
                    setTab('electrical')
                    setQuery('')
                  }}
                  className={cn(
                    'h-8 w-full justify-between px-2 text-xs font-medium',
                    tab === 'electrical' && 'bg-accent text-accent-foreground',
                  )}
                >
                  <span className="flex items-center gap-2 truncate">
                    <ClipboardList className="size-3.5 shrink-0" />
                    <span className="truncate">2 · 电工配电与排故</span>
                  </span>
                  <Badge variant="outline" className="mono h-4.5 px-1.5 text-[10px]">
                    {ELECTRICAL_LABS.length}
                  </Badge>
                </Button>

                <Button
                  type="button"
                  variant={tab === 'plc' ? 'secondary' : 'ghost'}
                  size="sm"
                  aria-pressed={tab === 'plc'}
                  onClick={() => {
                    setTab('plc')
                    setQuery('')
                  }}
                  className={cn(
                    'h-8 w-full justify-between px-2 text-xs font-medium',
                    tab === 'plc' && 'bg-accent text-accent-foreground',
                  )}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Cpu className="size-3.5 shrink-0" />
                    <span className="truncate">3 · PLC 自动化场景</span>
                  </span>
                  <Badge variant="outline" className="mono h-4.5 px-1.5 text-[10px]">
                    {AUTOMATION_SCENES.length}
                  </Badge>
                </Button>
              </nav>

              <Separator />

              <div className="flex flex-col gap-1">
                <p className="px-2 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground">
                  快捷入口
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    openScene('FREE-CABINET', '自由配电柜装调', 'FULL_CABINET_WIRING', 'autonomous')
                  }
                  className="h-7.5 w-full justify-start gap-2 px-2 text-xs font-normal"
                >
                  <Play className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">空白自由配电柜</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    openScene(
                      'VFD-BENCH',
                      '通用变频器多段速与加减速调试台',
                      'FULL_CABINET_WIRING',
                      'guided',
                    )
                  }
                  className="h-7.5 w-full justify-start gap-2 px-2 text-xs font-normal"
                >
                  <Cpu className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">变频器独立调试台</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void onOpenProjectFile()}
                  className="h-7.5 w-full justify-start gap-2 px-2 text-xs font-normal"
                >
                  <FolderOpen className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">打开本地工程存档</span>
                </Button>
              </div>

              <Separator />

              <div className="flex flex-col gap-2 px-2">
                <p className="text-[11px] font-semibold tracking-wide text-muted-foreground">
                  国标导线相色（GB/T）
                </p>
                <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <span className="phase-swatch phase-l1" />
                    <span className="mono text-foreground">L1</span> 黄相
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="phase-swatch phase-l2" />
                    <span className="mono text-foreground">L2</span> 绿相
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="phase-swatch phase-l3" />
                    <span className="mono text-foreground">L3</span> 红相
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="phase-swatch phase-n" />
                    <span className="mono text-foreground">N</span> 淡蓝
                  </span>
                  <span className="col-span-2 flex items-center gap-1.5">
                    <span className="phase-swatch phase-pe" />
                    <span className="mono text-foreground">PE</span> 黄绿保护地
                  </span>
                </div>
              </div>
            </div>
          </ScrollArea>
        </aside>

        {/* Pane 2: Center Dense Curriculum Browser */}
        <main className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-card">
          {recentSession && (
            <div
              className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-accent/60 px-3.5 py-1.5"
              data-testid="launcher-resume-bar"
            >
              <div className="flex min-w-0 items-center gap-2">
                <History className="size-3.5 shrink-0 text-primary" />
                <span className="shrink-0 text-xs font-semibold text-accent-foreground">
                  继续上次实训
                </span>
                <Badge variant="outline" className="mono h-5 shrink-0 bg-card px-1.5 text-[11px]">
                  {recentSession.sceneId}
                </Badge>
                <span className="truncate text-xs font-medium text-foreground">
                  {recentSession.title}
                </span>
                {recentSession.entryMode && !recentSession.sceneId.startsWith('A-') && (
                  <Badge variant="secondary" className="h-5 shrink-0 text-[11px]">
                    {formatEntryModeLabel(recentSession.entryMode)}
                  </Badge>
                )}
              </div>
              <Button
                type="button"
                variant="default"
                size="xs"
                onClick={() => resumeRecentSession()}
                className="shrink-0 gap-1"
              >
                <Play className="size-3" />
                <span>立即继续</span>
              </Button>
            </div>
          )}

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
            <h1 className="truncate text-sm font-semibold tracking-tight text-foreground">
              {tab === 'electrical' && '三相异步电动机继电控制与排故（E-01 ~ E-08）'}
              {tab === 'plc' && 'PLC 自动应用场景仿真（A-01 ~ A-20）'}
              {tab === 'pedia' && '3D 工业元器件拆解认知库'}
            </h1>

            <div className="flex flex-wrap items-center gap-2">
              {tab === 'plc' && (
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  spacing={0}
                  value={plcFilter}
                  onValueChange={(v) => {
                    if (v) setPlcFilter(v as PlcFilter)
                  }}
                  aria-label="场景工艺分类筛选"
                >
                  {PLC_FILTERS.map((f) => (
                    <ToggleGroupItem
                      key={f.id}
                      value={f.id}
                      className="h-7 whitespace-nowrap px-2 text-xs data-[state=on]:bg-accent data-[state=on]:text-accent-foreground"
                    >
                      {f.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}

              <div className="relative w-52">
                <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="检索编号、名称或元件..."
                  aria-label="检索实训目录"
                  className="h-7 pr-6 pl-7 text-xs"
                />
                {query && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => setQuery('')}
                    aria-label="清空检索词"
                    className="absolute top-1/2 right-0.5 size-5 -translate-y-1/2"
                  >
                    <X className="size-3" />
                  </Button>
                )}
              </div>
            </div>
          </div>

          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col" role="listbox" aria-label="实训项目列表">
              {tab === 'electrical' && (
                <>
                  <div className="grid grid-cols-[62px_minmax(0,1fr)_124px] items-center gap-2 border-b border-border bg-muted/40 px-3.5 py-1.5 text-[11px] font-semibold text-muted-foreground">
                    <span>编号</span>
                    <span>实训项目与核心清单</span>
                    <span className="text-right">电机默认连片</span>
                  </div>
                  {filteredElectrical.length === 0 ? (
                    <Empty className="py-12">
                      <EmptyHeader>
                        <EmptyTitle>未找到匹配的电工实训项目</EmptyTitle>
                        <EmptyDescription>当前关键词「{query}」无匹配项。</EmptyDescription>
                      </EmptyHeader>
                      <EmptyContent>
                        <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                          清空筛选
                        </Button>
                      </EmptyContent>
                    </Empty>
                  ) : (
                    <ItemGroup className="gap-0 divide-y divide-border/60">
                      {filteredElectrical.map((lab) => {
                        const isSelected = activeLab.id === lab.id
                        return (
                          <Item
                            key={lab.id}
                            size="xs"
                            role="option"
                            tabIndex={0}
                            aria-selected={isSelected}
                            onClick={() => setSelectedLabId(lab.id)}
                            onDoubleClick={() => launchElectrical(lab.id, lab.title, 'guided')}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                setSelectedLabId(lab.id)
                              }
                            }}
                            className={cn(
                              'grid cursor-pointer grid-cols-[62px_minmax(0,1fr)_124px] items-center gap-2 rounded-none border-0 border-l-2 border-l-transparent px-3.5 py-2 hover:bg-muted/60',
                              isSelected && 'border-l-primary bg-accent/60 hover:bg-accent/70',
                            )}
                          >
                            <Badge
                              variant={isSelected ? 'default' : 'secondary'}
                              className="mono h-5 w-fit px-1.5 text-[11px]"
                            >
                              {lab.id}
                            </Badge>
                            <ItemContent className="min-w-0 gap-0.5">
                              <ItemTitle className="w-full truncate text-xs font-semibold text-foreground">
                                {lab.title}
                              </ItemTitle>
                              <ItemDescription className="tabular line-clamp-1 text-[11px]">
                                {lab.bomSummary}
                              </ItemDescription>
                            </ItemContent>
                            <ItemActions className="justify-end">
                              <span
                                className={cn(
                                  'truncate text-[11px] font-medium',
                                  lab.defaultMotorBridge === 'NONE'
                                    ? 'text-[var(--signal-warn-text)]'
                                    : 'text-muted-foreground',
                                )}
                              >
                                {lab.defaultMotorBridge === 'NONE' ? '无连片（六线）' : '星形短接（Y）'}
                              </span>
                            </ItemActions>
                          </Item>
                        )
                      })}
                    </ItemGroup>
                  )}
                </>
              )}

              {tab === 'plc' && (
                <>
                  <div className="grid grid-cols-[58px_minmax(0,1fr)_auto] items-center gap-2 border-b border-border bg-muted/40 px-3.5 py-1.5 text-[11px] font-semibold text-muted-foreground">
                    <span>编号</span>
                    <span>自动化实训场景</span>
                    <span className="text-right">典型点位规模</span>
                  </div>
                  {filteredPlc.length === 0 ? (
                    <Empty className="py-12">
                      <EmptyHeader>
                        <EmptyTitle>暂无匹配的自动化场景</EmptyTitle>
                        <EmptyDescription>尝试切换工艺分类或清空搜索词。</EmptyDescription>
                      </EmptyHeader>
                      <EmptyContent>
                        <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                          恢复全部 20 项
                        </Button>
                      </EmptyContent>
                    </Empty>
                  ) : (
                    <ItemGroup className="gap-0 divide-y divide-border/60">
                      {filteredPlc.map((scene) => {
                        const isSelected = activeScene.id === scene.id
                        return (
                          <Item
                            key={scene.id}
                            size="xs"
                            role="option"
                            tabIndex={0}
                            aria-selected={isSelected}
                            onClick={() => setSelectedSceneId(scene.id)}
                            onDoubleClick={() =>
                              openScene(scene.id, scene.title, scene.defaultWiringMode)
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                setSelectedSceneId(scene.id)
                              }
                            }}
                            className={cn(
                              'grid cursor-pointer grid-cols-[58px_minmax(0,1fr)_auto] items-center gap-2 rounded-none border-0 border-l-2 border-l-transparent px-3.5 py-2 hover:bg-muted/60',
                              isSelected && 'border-l-primary bg-accent/60 hover:bg-accent/70',
                            )}
                          >
                            <Badge
                              variant={isSelected ? 'default' : 'secondary'}
                              className="mono h-5 w-fit px-1.5 text-[11px]"
                            >
                              {scene.id}
                            </Badge>
                            <ItemContent className="min-w-0 gap-0.5">
                              <ItemTitle className="w-full truncate text-xs font-semibold text-foreground">
                                {scene.title}
                              </ItemTitle>
                              <ItemDescription className="line-clamp-1 text-[11px]">
                                {scene.mechanismSummary}
                              </ItemDescription>
                            </ItemContent>
                            <ItemActions className="justify-end">
                              <span
                                className={cn(
                                  'mono whitespace-nowrap text-[11px]',
                                  scene.includesHmi
                                    ? 'font-semibold text-primary'
                                    : 'text-muted-foreground',
                                )}
                              >
                                {scene.ioScale}
                              </span>
                            </ItemActions>
                          </Item>
                        )
                      })}
                    </ItemGroup>
                  )}
                </>
              )}

              {tab === 'pedia' && (
                <>
                  <div className="grid grid-cols-[54px_minmax(0,1fr)_132px] items-center gap-2 border-b border-border bg-muted/40 px-3.5 py-1.5 text-[11px] font-semibold text-muted-foreground">
                    <span>数量</span>
                    <span>工业元器件家族与符号</span>
                    <span className="text-right">典型代表</span>
                  </div>
                  {filteredPedia.length === 0 ? (
                    <Empty className="py-12">
                      <EmptyHeader>
                        <EmptyTitle>未找到匹配的元器件分类</EmptyTitle>
                        <EmptyDescription>当前关键词「{query}」无匹配项。</EmptyDescription>
                      </EmptyHeader>
                      <EmptyContent>
                        <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                          清空筛选
                        </Button>
                      </EmptyContent>
                    </Empty>
                  ) : (
                    <ItemGroup className="gap-0 divide-y divide-border/60">
                      {filteredPedia.map((fam) => {
                        const isSelected = activeFamily.id === fam.id
                        return (
                          <Item
                            key={fam.id}
                            size="xs"
                            role="option"
                            tabIndex={0}
                            aria-selected={isSelected}
                            onClick={() => setSelectedFamilyId(fam.id)}
                            onDoubleClick={() => {
                              const firstInFamily =
                                DEVICE_PEDIA_CATALOG.find(
                                  (d) => d.family === fam.id && INSTALLED_PEDIA_ASSET_IDS.has(d.id),
                                ) ?? DEVICE_PEDIA_CATALOG.find((d) => d.family === fam.id)
                              openPedia(firstInFamily?.id ?? 'contactor-ac')
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                setSelectedFamilyId(fam.id)
                              }
                            }}
                            className={cn(
                              'grid cursor-pointer grid-cols-[54px_minmax(0,1fr)_132px] items-center gap-2 rounded-none border-0 border-l-2 border-l-transparent px-3.5 py-2 hover:bg-muted/60',
                              isSelected && 'border-l-primary bg-accent/60 hover:bg-accent/70',
                            )}
                          >
                            <Badge
                              variant={isSelected ? 'default' : 'secondary'}
                              className="mono h-5 w-fit px-1.5 text-[11px]"
                            >
                              {fam.count}
                            </Badge>
                            <ItemContent className="min-w-0 gap-0.5">
                              <ItemTitle className="w-full truncate text-xs font-semibold text-foreground">
                                {fam.name}
                              </ItemTitle>
                              <ItemDescription className="line-clamp-1 text-[11px]">
                                {fam.devicesSummary}
                              </ItemDescription>
                            </ItemContent>
                            <ItemActions className="justify-end">
                              <span className="mono truncate text-[11px] text-muted-foreground">
                                {fam.codeExamples.split(' · ').slice(0, 3).join(' · ')}
                              </span>
                            </ItemActions>
                          </Item>
                        )
                      })}
                    </ItemGroup>
                  )}
                </>
              )}
            </div>
          </ScrollArea>
        </main>

        {/* Pane 3: Right Technical Preview & Launch Inspector */}
        <aside
          className="flex min-h-0 flex-col border-l border-border bg-sidebar"
          aria-label="实训规格与原理预览"
        >
          {tab === 'electrical' && (
            <>
              <ScrollArea className="min-h-0 flex-1">
                <div className="flex flex-col gap-3 p-3.5">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <Badge variant="default" className="mono h-5 px-1.5 text-[11px]">
                        {activeLab.id}
                      </Badge>
                      <h2 className="truncate text-sm font-semibold text-foreground">
                        {activeLab.title}
                      </h2>
                    </div>
                    <p className="tabular text-xs text-muted-foreground">{activeLab.electricalSpec}</p>
                  </div>

                  <div className="overflow-hidden rounded-sm border border-border bg-[var(--bp-bg)]">
                    <ElectricalSchematicPreview lab={activeLab} />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <p className="text-[11px] font-semibold text-muted-foreground">实训电气规格</p>
                    <dl className="grid grid-cols-[84px_minmax(0,1fr)] gap-y-1 text-xs">
                      <dt className="text-muted-foreground">实训方式</dt>
                      <dd className="text-foreground">3D 柜面 + 原理图双向接线</dd>
                      <dt className="text-muted-foreground">默认电机连片</dt>
                      <dd className="text-foreground">
                        {activeLab.defaultMotorBridge === 'NONE'
                          ? '无连片（六线引出）'
                          : '星形短接（Y）'}
                      </dd>
                      <dt className="text-muted-foreground">安全起始态</dt>
                      <dd className="text-foreground">QF1 分闸断电，按步装调验机</dd>
                    </dl>
                  </div>

                  <Separator />

                  <div className="flex flex-col gap-1.5">
                    <p className="text-[11px] font-semibold text-muted-foreground">必备元器件清单</p>
                    <div className="flex flex-wrap gap-1">
                      {activeLab.bomItems.map((item) => (
                        <Badge key={item} variant="secondary" className="tabular h-5 px-1.5 text-[11px] font-normal">
                          {item}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  <Separator />

                  <div className="flex flex-col gap-1">
                    <p className="text-[11px] font-semibold text-muted-foreground">闭环验证要点</p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {activeLab.verificationRule}
                    </p>
                  </div>
                </div>
              </ScrollArea>

              <div className="flex shrink-0 flex-col gap-1.5 border-t border-border bg-card p-3">
                <Button
                  type="button"
                  variant="default"
                  size="default"
                  className="w-full gap-1.5 text-xs font-semibold"
                  onClick={() => launchElectrical(activeLab.id, activeLab.title, 'guided')}
                >
                  <Play className="size-3.5" />
                  <span>进入引导接线（空线断电）</span>
                </Button>
                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="其他进入模式">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-1.5 text-xs"
                        onClick={() => launchElectrical(activeLab.id, activeLab.title, 'autonomous')}
                      >
                        自主接线
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top">空线断电进入，不显示逐根提示</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-1.5 text-xs"
                        onClick={() => launchElectrical(activeLab.id, activeLab.title, 'demo')}
                      >
                        标准示范
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top">载入标准参考满线，默认 QF1 分闸验机</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-1.5 text-xs"
                        onClick={() =>
                          launchElectrical(activeLab.id, activeLab.title, 'troubleshoot')
                        }
                      >
                        排故练手
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top">载入标准接线并随机注入 1 处隐藏故障</TooltipContent>
                  </Tooltip>
                </div>
              </div>
            </>
          )}

          {tab === 'plc' && (
            <>
              <ScrollArea className="min-h-0 flex-1">
                <div className="flex flex-col gap-3 p-3.5">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <Badge variant="default" className="mono h-5 px-1.5 text-[11px]">
                        {activeScene.id}
                      </Badge>
                      <h2 className="truncate text-sm font-semibold text-foreground">
                        {activeScene.title}
                      </h2>
                    </div>
                    <p className="mono text-xs text-muted-foreground">{activeScene.ioScale}</p>
                  </div>

                  <div className="overflow-hidden rounded-sm border border-border bg-[var(--bp-bg)]">
                    <PlcTopologyPreview scene={activeScene} />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <p className="text-[11px] font-semibold text-muted-foreground">联调与组态规格</p>
                    <dl className="grid grid-cols-[84px_minmax(0,1fr)] gap-y-1 text-xs">
                      <dt className="text-muted-foreground">I/O 映射方式</dt>
                      <dd className="text-foreground">跨品牌自由 I/O 映射表</dd>
                      <dt className="text-muted-foreground">内置触摸屏</dt>
                      <dd className="text-foreground">
                        {activeScene.includesHmi ? '含 7 寸组态触摸屏' : '无独立触摸屏'}
                      </dd>
                      <dt className="text-muted-foreground">模拟量通道</dt>
                      <dd className="text-foreground">
                        {activeScene.hasAnalog ? '含 AI / AO 连续量' : '开关量 DI / DO'}
                      </dd>
                      <dt className="text-muted-foreground">支持控制器</dt>
                      <dd className="text-foreground">内置软 PLC / 西门子 / 三菱</dd>
                      <dt className="text-muted-foreground">课程完备度</dt>
                      <dd className="text-foreground">
                        {isBenchmarkAutomationSceneId(activeScene.id)
                          ? '含内置示范程序与离线模板'
                          : '待接入'}
                      </dd>
                    </dl>
                  </div>

                  <Separator />

                  <div className="flex flex-col gap-1">
                    <p className="text-[11px] font-semibold text-muted-foreground">
                      三维机构与传感配置
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {activeScene.mechanismSummary}
                    </p>
                  </div>

                  <Separator />

                  <div className="flex flex-col gap-1">
                    <p className="text-[11px] font-semibold text-muted-foreground">工艺与安全联锁</p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {activeScene.safetyRule}
                    </p>
                  </div>
                </div>
              </ScrollArea>

              <div className="flex shrink-0 flex-col gap-1.5 border-t border-border bg-card p-3">
                <Button
                  type="button"
                  variant="default"
                  size="default"
                  className="w-full gap-1.5 text-xs font-semibold"
                  onClick={() =>
                    openScene(activeScene.id, activeScene.title, activeScene.defaultWiringMode)
                  }
                >
                  <Play className="size-3.5" />
                  <span>进入 {activeScene.id} 自动化场景</span>
                </Button>
                <p className="text-center text-[11px] text-muted-foreground">
                  双击左侧场景行可直接打开联调工作台
                </p>
              </div>
            </>
          )}

          {tab === 'pedia' && (
            <>
              <ScrollArea className="min-h-0 flex-1">
                <div className="flex flex-col gap-3 p-3.5">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <Badge variant="default" className="mono h-5 px-1.5 text-[11px]">
                        {activeFamily.count} 种
                      </Badge>
                      <h2 className="truncate text-sm font-semibold text-foreground">
                        {activeFamily.name}
                      </h2>
                    </div>
                    <p className="mono text-xs text-muted-foreground">{activeFamily.codeExamples}</p>
                  </div>

                  <div className="overflow-hidden rounded-sm border border-border bg-[var(--bp-bg)]">
                    <PediaExplodePreview family={activeFamily} />
                  </div>

                  <div className="flex flex-col gap-1">
                    <p className="text-[11px] font-semibold text-muted-foreground">覆盖元器件清单</p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {activeFamily.devicesSummary}
                    </p>
                  </div>

                  <Separator />

                  <div className="flex flex-col gap-1.5">
                    <p className="text-[11px] font-semibold text-muted-foreground">三维拆解能力</p>
                    <dl className="grid grid-cols-[84px_minmax(0,1fr)] gap-y-1 text-xs">
                      <dt className="text-muted-foreground">结构拆解</dt>
                      <dd className="tabular text-foreground">0% ~ 100% 轴向爆炸视图</dd>
                      <dt className="text-muted-foreground">外壳透视</dt>
                      <dd className="text-foreground">半透明透视内部铁芯与触点</dd>
                      <dt className="text-muted-foreground">离线模型库</dt>
                      <dd className="mono tabular text-foreground">
                        {INSTALLED_PEDIA_ASSET_IDS.size} / {DEVICE_PEDIA_CATALOG.length} 种已入库
                      </dd>
                    </dl>
                  </div>
                </div>
              </ScrollArea>

              <div className="flex shrink-0 flex-col gap-1.5 border-t border-border bg-card p-3">
                <Button
                  type="button"
                  variant="default"
                  size="default"
                  className="w-full gap-1.5 text-xs font-semibold"
                  onClick={() => {
                    const firstInFamily =
                      DEVICE_PEDIA_CATALOG.find(
                        (d) => d.family === activeFamily.id && INSTALLED_PEDIA_ASSET_IDS.has(d.id),
                      ) ?? DEVICE_PEDIA_CATALOG[0]
                    openPedia(firstInFamily?.id ?? 'contactor-ac')
                  }}
                >
                  <Box className="size-3.5" />
                  <span>进入 3D 元器件拆解百科</span>
                </Button>
                <p className="text-center text-[11px] text-muted-foreground">
                  全量 {INSTALLED_PEDIA_ASSET_IDS.size} 种工业器件均已内置离线三维模型
                </p>
              </div>
            </>
          )}
        </aside>
      </div>

      <footer className="flex h-7 shrink-0 items-center justify-between border-t border-border bg-sidebar px-3 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-2">
          <span>{formatRuntimeModeLabel(runtimeMode)}</span>
          <Separator orientation="vertical" className="h-3" />
          <span>
            内置 {ELECTRICAL_LABS.length} 项电工实训 · {AUTOMATION_SCENES.length} 项 PLC 场景 ·{' '}
            {DEVICE_PEDIA_CATALOG.length} 种 3D 器件
          </span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => setDiagnosticsOpen(true)}
          className="h-5.5 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
        >
          <Info className="size-3" />
          <span>关于与系统诊断</span>
        </Button>
      </footer>

      <CommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        isWorkbench={false}
        fontScale={fontScale}
        theme={theme}
        onOpenElectricalLab={(id) => {
          const lab = ELECTRICAL_LABS.find((l) => l.id === id)
          launchElectrical(id, lab?.title ?? '通用变频器调试台', 'guided')
        }}
        onOpenAutomationScene={(id) => {
          const sc = AUTOMATION_SCENES.find((s) => s.id === id)
          openScene(id, sc?.title ?? id, 'SOFT_IO_MAPPING')
        }}
        onOpenPediaDevice={(id) => openPedia(id)}
        onToggleTheme={toggleTheme}
        onToggleFontScale={toggleFontScale}
        onOpenDiagnostics={() => setDiagnosticsOpen(true)}
      />

      <SystemDiagnosticsModal
        open={diagnosticsOpen}
        onOpenChange={setDiagnosticsOpen}
        runtimeMode={runtimeMode}
      />
    </div>
  )
}
