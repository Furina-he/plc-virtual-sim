import { useEffect, useMemo, useRef, useState } from 'react'
import {
  DEFAULT_PEDIA_CLIPPING,
  isAnyPediaClippingActive,
  mountDevicePediaViewport,
  notifyInteractiveGlbActivity,
  preloadGlbAssets,
  type DevicePediaViewportHandle,
  type PediaClippingAxis,
  type PediaClippingConfig,
  type PediaLoadStatus,
  type ProjectedPediaLabel,
} from '@plc-sim/scene-3d'
import {
  DEVICE_PEDIA_CATALOG,
  DEVICE_PEDIA_FAMILIES,
  hasInstalledPediaModel,
  INSTALLED_PEDIA_ASSET_IDS,
  OFFLINE_ENV_HDR_PATH,
  type DevicePediaEntry,
} from '@plc-sim/training-packs'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Box,
  ChevronLeft,
  Eye,
  PanelLeft,
  Play,
  RotateCcw,
  Scissors,
  Search,
  Square,
  Tag,
  X,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useScopedHotkey } from '@/lib/hotkeys'
import { cn } from '@/lib/utils'
import {
  DEFAULT_PEDIA_DEVICE_ID,
  filterPediaCatalog,
  findRelatedElectricalLabs,
  resolvePediaModelUrl,
  resolvePediaViewMode,
  shouldDefaultShowPediaTerminals,
  type PediaFamilyFilter,
} from '../pedia/pedia-helpers'
import { useWorkbenchStore } from '../store/workbench-store'
import { AppTitleBar } from './AppTitleBar'
import { DeviceSymbolSvg } from './DeviceSymbolSvg'

type KnowledgeTab = 'structure' | 'specs' | 'application'

const FAMILY_FILTERS: readonly { id: PediaFamilyFilter; label: string }[] = [
  { id: 'all', label: `全部 ${DEVICE_PEDIA_CATALOG.length}` },
  ...DEVICE_PEDIA_FAMILIES.map((f) => ({
    id: f.id as PediaFamilyFilter,
    label: `${f.name.replace(/类$/, '').replace(/与控制器/, '').replace(/电器/, '')} ${f.count}`,
  })),
]

export function DevicePediaView() {
  const theme = useWorkbenchStore((s) => s.theme)
  const selectedPediaId = useWorkbenchStore((s) => s.selectedPediaId)
  const setSelectedPediaId = useWorkbenchStore((s) => s.setSelectedPediaId)
  const show3dControlHint = useWorkbenchStore((s) => s.show3dControlHint)
  const returnToLauncher = useWorkbenchStore((s) => s.returnToLauncher)
  const openScene = useWorkbenchStore((s) => s.openScene)

  const [leftRailOpen, setLeftRailOpen] = useState(true)
  const [familyFilter, setFamilyFilter] = useState<PediaFamilyFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [knowledgeTab, setKnowledgeTab] = useState<KnowledgeTab>('structure')
  const [explosionPct, setExplosionPct] = useState(0)
  const [xrayEnabled, setXrayEnabled] = useState(false)
  const [clipping, setClipping] = useState<PediaClippingConfig>(DEFAULT_PEDIA_CLIPPING)
  const [showTerminals, setShowTerminals] = useState(false)
  const [showTerminalsWhileExploded, setShowTerminalsWhileExploded] = useState(false)
  const [actionPreview, setActionPreview] = useState(false)
  const [hoveredPartNode, setHoveredPartNode] = useState<string | null>(null)
  const [pinnedPartNode, setPinnedPartNode] = useState<string | null>(null)
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null)
  const effectiveHighlightPart = hoveredPartNode ?? pinnedPartNode
  const [reloadNonce, setReloadNonce] = useState(0)

  const [loadStatus, setLoadStatus] = useState<PediaLoadStatus>({
    state: 'idle',
    deviceId: null,
    progress: 0,
    triangleCount: 0,
    loadDurationMs: 0,
    actualExplosionPartCount: 0,
    terminalAnchorCount: 0,
    pivotCount: 0,
  })
  const [overlays, setOverlays] = useState<readonly ProjectedPediaLabel[]>([])

  const viewportContainerRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<DevicePediaViewportHandle | null>(null)

  const filteredEntries = useMemo(
    () => filterPediaCatalog(familyFilter, searchQuery),
    [familyFilter, searchQuery],
  )

  const activeEntry: DevicePediaEntry = useMemo(() => {
    return (
      DEVICE_PEDIA_CATALOG.find((e) => e.id === selectedPediaId) ??
      DEVICE_PEDIA_CATALOG.find((e) => e.id === DEFAULT_PEDIA_DEVICE_ID) ??
      DEVICE_PEDIA_CATALOG[0]!
    )
  }, [selectedPediaId])

  const activeVariant = useMemo(() => {
    if (!activeEntry.modelVariants || activeEntry.modelVariants.length === 0) return null
    return (
      activeEntry.modelVariants.find((v) => v.id === selectedVariantId) ??
      activeEntry.modelVariants[0]!
    )
  }, [activeEntry, selectedVariantId])

  const activeSupportsExplosion = activeVariant
    ? activeVariant.supportsExplosion
    : activeEntry.supportsExplosion
  const activeSupportsActionPreview = activeVariant
    ? activeVariant.supportsActionPreview
    : activeEntry.supportsActionPreview
  const activeExplosionParts = useMemo(
    () => activeVariant?.explosionParts ?? activeEntry.explosionParts,
    [activeVariant, activeEntry.explosionParts],
  )
  const activeVariantTerminals = useMemo(() => {
    if (!activeVariant) return activeEntry.terminals
    const allow = new Set(activeVariant.terminalIds)
    return activeEntry.terminals.filter((term) => allow.has(term.terminalId))
  }, [activeEntry.terminals, activeVariant])

  const modelInstalled = hasInstalledPediaModel(activeEntry.id)
  const viewMode = resolvePediaViewMode({
    entry: activeEntry,
    modelInstalled,
    loadState: loadStatus.state,
  })
  const relatedLabs = useMemo(() => findRelatedElectricalLabs(activeEntry), [activeEntry])

  const clippingActive = isAnyPediaClippingActive(clipping)
  const activeClippingAxes = (['x', 'y', 'z'] as const)
    .filter((axis) => clipping[axis].enabled)
    .map((axis) => axis.toUpperCase())
    .join('')

  const handleResetViewAndClipping = (): void => {
    setHoveredPartNode(null)
    setPinnedPartNode(null)
    setClipping(DEFAULT_PEDIA_CLIPPING)
    viewportRef.current?.setClipping(DEFAULT_PEDIA_CLIPPING)
    viewportRef.current?.setHighlightedPart?.(null)
    viewportRef.current?.resetView()
  }

  useScopedHotkey('r', 'global', () => {
    handleResetViewAndClipping()
  })

  useEffect(() => {
    const container = viewportContainerRef.current
    if (!container) return

    const handle = mountDevicePediaViewport({
      container,
      envHdrUrl: `/${OFFLINE_ENV_HDR_PATH}`,
      theme: useWorkbenchStore.getState().theme,
      onLoadStatus: (st) => setLoadStatus(st),
      onOverlayUpdate: (labels) => setOverlays(labels),
      onClippingChange: (cfg) => setClipping(cfg),
    })
    viewportRef.current = handle

    const installedUrlSet = new Set<string>()
    for (const e of DEVICE_PEDIA_CATALOG) {
      if (!hasInstalledPediaModel(e.id)) continue
      installedUrlSet.add(`/${e.pediaGlbPath.replace(/^\/+/, '')}`)
      for (const variant of e.modelVariants ?? []) {
        installedUrlSet.add(`/${variant.modelGlbPath.replace(/^\/+/, '')}`)
      }
    }
    const installedUrls = [...installedUrlSet]
    const preloadAbort = new AbortController()
    const preloadTimer = window.setTimeout(() => {
      void preloadGlbAssets(installedUrls, preloadAbort.signal)
    }, 20)

    return () => {
      window.clearTimeout(preloadTimer)
      preloadAbort.abort()
      handle.dispose()
      viewportRef.current = null
    }
  }, [])

  useEffect(() => {
    viewportRef.current?.setTheme(theme)
  }, [theme])

  useEffect(() => {
    const vp = viewportRef.current
    if (!vp) return

    setExplosionPct(0)
    setActionPreview(false)
    setHoveredPartNode(null)
    setPinnedPartNode(null)
    const defaultShowTerms = shouldDefaultShowPediaTerminals({
      terminals: activeVariantTerminals,
    })
    setShowTerminals(defaultShowTerms)
    setShowTerminalsWhileExploded(false)
    setClipping((prev) => (isAnyPediaClippingActive(prev) ? DEFAULT_PEDIA_CLIPPING : prev))
    vp.setExplosion(0)
    vp.setActionPreview(false)
    vp.setShowTerminals(defaultShowTerms)
    vp.setClipping(DEFAULT_PEDIA_CLIPPING)
    vp.resetView()

    const url = activeVariant
      ? `/${activeVariant.modelGlbPath.replace(/^\/+/, '')}`
      : resolvePediaModelUrl(activeEntry)
    if (!url) {
      vp.clearDevice()
      return
    }

    void vp.loadDevice({
      deviceId: activeVariant ? `${activeEntry.id}:${activeVariant.id}` : activeEntry.id,
      modelUrl: url,
      supportsExplosion: activeSupportsExplosion,
      explosionParts: activeSupportsExplosion ? activeExplosionParts : [],
      terminals: activeVariantTerminals,
      bypassCache: reloadNonce > 0,
    })
  }, [
    activeEntry,
    activeVariant,
    activeSupportsExplosion,
    activeExplosionParts,
    activeVariantTerminals,
    reloadNonce,
  ])

  useEffect(() => {
    viewportRef.current?.setExplosion(activeSupportsExplosion ? explosionPct / 100 : 0)
  }, [explosionPct, activeSupportsExplosion])

  useEffect(() => {
    viewportRef.current?.setXray(xrayEnabled)
  }, [xrayEnabled])

  useEffect(() => {
    viewportRef.current?.setClipping(clipping)
  }, [clipping])

  const updateClippingAxis = (
    axis: PediaClippingAxis,
    patch: Partial<PediaClippingConfig[PediaClippingAxis]>,
  ): void => {
    setClipping((prev) => ({
      ...prev,
      [axis]: { ...prev[axis], ...patch },
    }))
  }

  const isExplodedView = activeSupportsExplosion && explosionPct > 6
  const effectiveShowTerminals = isExplodedView ? showTerminalsWhileExploded : showTerminals

  useEffect(() => {
    viewportRef.current?.setShowTerminals(effectiveShowTerminals)
  }, [effectiveShowTerminals])

  useEffect(() => {
    viewportRef.current?.setActionPreview(actionPreview)
  }, [actionPreview])

  useEffect(() => {
    viewportRef.current?.setHighlightedPart?.(effectiveHighlightPart)
  }, [effectiveHighlightPart])

  const handleSelectDevice = (entry: DevicePediaEntry): void => {
    notifyInteractiveGlbActivity(650)
    setReloadNonce(0)
    setHoveredPartNode(null)
    setPinnedPartNode(null)
    setSelectedVariantId(entry.modelVariants?.[0]?.id ?? null)
    setSelectedPediaId(entry.id)
  }

  const handleClearSearch = (): void => {
    setFamilyFilter('all')
    setSearchQuery('')
  }

  return (
    <div
      className="flex h-full w-full flex-col overflow-clip bg-background text-foreground"
      data-surface="pedia"
      data-view-mode={viewMode}
      data-load-state={loadStatus.state}
      data-loaded-device-id={loadStatus.deviceId ?? ''}
    >
      {/* Unified 40px Neutral Titlebar */}
      <AppTitleBar
        left={
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs"
                  onClick={returnToLauncher}
                >
                  <ArrowLeft className="size-3.5" />
                  <span>大厅</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">返回实训大厅</TooltipContent>
            </Tooltip>

            <Separator orientation="vertical" className="mx-0.5 h-4" />

            <div className="flex min-w-0 items-center gap-1.5">
              <Box className="size-4 shrink-0 text-primary" />
              <span className="truncate text-sm font-medium">3D 元器件拆解百科</span>
            </div>

            <Badge variant="secondary" className="mono h-5 shrink-0 rounded-sm px-2 text-xs font-medium">
              {INSTALLED_PEDIA_ASSET_IDS.size} / {DEVICE_PEDIA_CATALOG.length} 种器件
            </Badge>
          </>
        }
        right={
          <Button
            type="button"
            size="sm"
            className="h-7 gap-1.5 px-2.5 text-xs"
            onClick={() =>
              openScene('E-01', '三相异步电动机自锁控制实训', 'FULL_CABINET_WIRING', 'guided')
            }
          >
            <Play className="size-3.5" />
            <span>进入电工实训</span>
          </Button>
        }
      />

      {/* Single Collapsible Left Rail (240px) + Wide 3D Canvas (>= 720px) + 320px Knowledge Panel */}
      <div className="flex min-h-0 flex-1 overflow-clip">
        {leftRailOpen && (
          <aside
            className="flex w-[240px] shrink-0 flex-col border-r border-border bg-sidebar"
            aria-label="元器件分类目录"
          >
            <div className="flex items-center justify-between border-b border-border px-3 py-2">
              <span className="text-xs font-semibold text-foreground">
                器件目录 ({filteredEntries.length})
              </span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => setLeftRailOpen(false)}
                    aria-label="折叠左侧目录"
                  >
                    <ChevronLeft className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right">收起目录扩大 3D 视口</TooltipContent>
              </Tooltip>
            </div>

            <div className="flex flex-col gap-2 border-b border-border p-2.5">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" />
                <Input
                  type="text"
                  className="h-8 bg-card pr-7 pl-8 text-xs"
                  placeholder="检索名称 / GB 代号 / 型号"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="absolute right-1 size-5"
                    aria-label="清空搜索"
                    onClick={() => setSearchQuery('')}
                  >
                    <X className="size-3" />
                  </Button>
                )}
              </div>

              <ToggleGroup
                type="single"
                value={familyFilter}
                onValueChange={(val) => {
                  if (val) setFamilyFilter(val as PediaFamilyFilter)
                }}
                spacing={1}
                className="flex w-full flex-wrap justify-start gap-1"
                aria-label="元器件大类筛选"
              >
                {FAMILY_FILTERS.map((f) => (
                  <ToggleGroupItem
                    key={f.id}
                    value={f.id}
                    size="sm"
                    variant="outline"
                    className="h-6 rounded-sm px-2 text-xs font-medium data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                  >
                    {f.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>

            <ScrollArea className="min-h-0 flex-1">
              <div
                className="flex flex-col gap-1 p-2"
                role="listbox"
                aria-label="元器件列表"
              >
                {filteredEntries.length === 0 ? (
                  <Empty className="border-0 p-4" data-testid="pedia-empty-state">
                    <EmptyHeader>
                      <EmptyTitle className="text-sm font-medium">未找到匹配的元器件</EmptyTitle>
                      <EmptyDescription className="text-xs">
                        3D 视口保留上次检视的模型，可随时清空筛选恢复目录。
                      </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                      <Button type="button" size="sm" onClick={handleClearSearch}>
                        清空筛选
                      </Button>
                    </EmptyContent>
                  </Empty>
                ) : (
                  filteredEntries.map((entry) => {
                    const selected = entry.id === activeEntry.id
                    return (
                      <Button
                        key={entry.id}
                        type="button"
                        variant="ghost"
                        role="option"
                        aria-selected={selected}
                        data-device-id={entry.id}
                        onClick={() => handleSelectDevice(entry)}
                        className={cn(
                          'pedia-catalog-item h-auto w-full flex-col items-start justify-start gap-0.5 rounded-md border px-2.5 py-2 text-left whitespace-normal',
                          selected
                            ? 'border-primary/40 bg-primary/10 text-foreground hover:bg-primary/12'
                            : 'border-transparent bg-transparent text-foreground hover:border-border hover:bg-card',
                        )}
                      >
                        <div className="flex w-full items-center gap-1.5">
                          <Badge
                            variant={selected ? 'default' : 'secondary'}
                            className="mono h-5 shrink-0 rounded-sm px-1.5 text-xs font-semibold"
                          >
                            {entry.gbSymbol}
                          </Badge>
                          <span className="line-clamp-1 flex-1 text-xs leading-snug font-medium">
                            {entry.name}
                          </span>
                        </div>
                        <span className="mono w-full truncate pl-0.5 text-xs text-muted-foreground">
                          {entry.typicalModel}
                        </span>
                      </Button>
                    )
                  })
                )}
              </div>
            </ScrollArea>
          </aside>
        )}

        {/* Center Big-Canvas 3D Inspection Stage (>= 720px at 1280x720) */}
        <section
          className="pedia-stage relative flex min-w-[640px] flex-1 flex-col overflow-clip bg-background"
          aria-label="3D 元器件检视区"
        >
          {/* Top Minimal Single-Row Inspection Bar (`ADR-008` / `DESIGN.md` Section 3.3) */}
          <div
            className="z-10 flex shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-border bg-card/95 px-3 py-1.5"
            aria-label="3D 检视控制条"
            data-testid="pedia-top-toolbar"
          >
            <div className="flex min-w-0 items-center gap-2">
              {!leftRailOpen && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setLeftRailOpen(true)}
                      className="h-7 shrink-0 gap-1 px-2 text-xs"
                    >
                      <PanelLeft className="size-3.5" />
                      <span>目录</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">展开左侧元器件目录</TooltipContent>
                </Tooltip>
              )}

              {activeEntry.modelVariants && activeEntry.modelVariants.length > 1 && activeVariant && (
                <ToggleGroup
                  type="single"
                  size="sm"
                  variant="outline"
                  spacing={0}
                  value={activeVariant.id}
                  onValueChange={(v) => {
                    if (v) setSelectedVariantId(v)
                  }}
                  aria-label="元器件极数变体"
                  data-testid="pedia-variant-toggle"
                  className="shrink-0"
                >
                  {activeEntry.modelVariants.map((variant) => (
                    <ToggleGroupItem
                      key={variant.id}
                      value={variant.id}
                      title={variant.label}
                      data-testid={`pedia-variant-${variant.id}`}
                      className="mono h-7 px-2 text-xs font-medium data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                    >
                      {variant.shortLabel}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}

              {modelInstalled && viewMode !== 'corrupted' ? (
                activeSupportsExplosion ? (
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="shrink-0 text-xs font-medium text-muted-foreground">
                      爆炸拆解
                    </span>
                    <div className="w-20">
                      <Slider
                        value={[explosionPct]}
                        min={0}
                        max={100}
                        step={1}
                        onValueChange={(vals) => setExplosionPct(vals[0] ?? 0)}
                        aria-label="爆炸拆解滑块"
                      />
                    </div>
                    <span className="mono tabular w-9 text-right text-xs font-semibold text-foreground">
                      {explosionPct}%
                    </span>
                  </div>
                ) : (
                  <Badge
                    variant="secondary"
                    className="shrink-0 rounded-sm text-xs font-medium"
                    data-testid="pedia-partial-badge"
                  >
                    一体式结构 · 可三轴剖切
                  </Badge>
                )
              ) : null}
            </div>

            {modelInstalled && viewMode !== 'corrupted' && (
              <div className="flex shrink-0 flex-nowrap items-center gap-1">
                <Button
                  type="button"
                  variant={xrayEnabled ? 'default' : 'outline'}
                  size="xs"
                  className="h-7 gap-1 px-2 text-xs"
                  onClick={() => setXrayEnabled((v) => !v)}
                >
                  <Eye className="size-3.5" />
                  <span>透视</span>
                </Button>

                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant={clippingActive ? 'default' : 'outline'}
                      size="xs"
                      className="h-7 gap-1 px-2 text-xs"
                      data-testid="pedia-clipping-trigger"
                    >
                      <Scissors className="size-3.5" />
                      <span>{clippingActive ? `剖切 ${activeClippingAxes}` : '三轴剖切'}</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    sideOffset={6}
                    className="w-72 p-3"
                    data-testid="pedia-clipping-popover"
                  >
                    <div className="flex items-center justify-between pb-2">
                      <div className="flex items-center gap-1.5">
                        <Scissors className="size-3.5 text-primary" />
                        <span className="text-xs font-semibold text-foreground">
                          XYZ 三轴实时剖切
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-6 px-1.5 text-xs"
                        disabled={!clippingActive}
                        onClick={() => setClipping(DEFAULT_PEDIA_CLIPPING)}
                      >
                        全部关闭
                      </Button>
                    </div>
                    <Separator className="mb-2.5" />
                    <div className="flex flex-col gap-2.5">
                      {(
                        [
                          { axis: 'x', label: 'X 轴', desc: '左右剖面' },
                          { axis: 'y', label: 'Y 轴', desc: '上下剖面' },
                          { axis: 'z', label: 'Z 轴', desc: '前后剖面' },
                        ] as const
                      ).map(({ axis, label, desc }) => {
                        const st = clipping[axis]
                        return (
                          <div key={axis} className="flex flex-col gap-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <Switch
                                  checked={st.enabled}
                                  onCheckedChange={(checked) =>
                                    updateClippingAxis(axis, { enabled: checked })
                                  }
                                  aria-label={`启用${label}剖切`}
                                  data-testid={`pedia-clip-toggle-${axis}`}
                                />
                                <span className="mono text-xs font-semibold text-foreground">
                                  {label}
                                </span>
                                <span className="text-xs text-muted-foreground">{desc}</span>
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="mono tabular w-10 text-right text-xs text-muted-foreground">
                                  {st.positionPct > 0 ? `+${st.positionPct}%` : `${st.positionPct}%`}
                                </span>
                                <Button
                                  type="button"
                                  variant={st.flipped ? 'secondary' : 'ghost'}
                                  size="icon-xs"
                                  disabled={!st.enabled}
                                  title="翻转保留侧"
                                  aria-label={`翻转${label}剖切方向`}
                                  onClick={() =>
                                    updateClippingAxis(axis, { flipped: !st.flipped })
                                  }
                                >
                                  <ArrowLeftRight className="size-3" />
                                </Button>
                              </div>
                            </div>
                            <Slider
                              value={[st.positionPct]}
                              min={-100}
                              max={100}
                              step={1}
                              disabled={!st.enabled}
                              onValueChange={(vals) =>
                                updateClippingAxis(axis, { positionPct: vals[0] ?? 0 })
                              }
                              aria-label={`${label}剖切位置`}
                              data-testid={`pedia-clip-slider-${axis}`}
                            />
                          </div>
                        )
                      })}
                    </div>
                  </PopoverContent>
                </Popover>

                <Button
                  type="button"
                  variant={effectiveShowTerminals ? 'default' : 'outline'}
                  size="xs"
                  className="h-7 gap-1 px-2 text-xs"
                  data-testid="pedia-terminals-toggle"
                  onClick={() => {
                    if (isExplodedView) {
                      setShowTerminalsWhileExploded((v) => !v)
                    } else {
                      setShowTerminals((v) => !v)
                    }
                  }}
                >
                  <Tag className="size-3.5" />
                  <span>
                    端子{activeVariantTerminals.length > 0 ? ` (${activeVariantTerminals.length})` : ''}
                  </span>
                </Button>

                {activeSupportsActionPreview && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant={actionPreview ? 'default' : 'outline'}
                        size="xs"
                        className="h-7 gap-1 px-2 text-xs"
                        onClick={() => setActionPreview((v) => !v)}
                      >
                        {actionPreview ? (
                          <Square className="size-3.5" />
                        ) : (
                          <Play className="size-3.5" />
                        )}
                        <span>{actionPreview ? '停止' : '动作'}</span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      {activeEntry.actionLabel ?? '模拟典型机构动作'}
                    </TooltipContent>
                  </Tooltip>
                )}

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      className="h-7 gap-1 px-2 text-xs"
                      onClick={handleResetViewAndClipping}
                    >
                      <RotateCcw className="size-3.5" />
                      <span>复位</span>
                      <Kbd className="ml-0.5">R</Kbd>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">快捷键 R 或点击复位视角与三轴剖切</TooltipContent>
                </Tooltip>
              </div>
            )}
          </div>

          {/* 3D Canvas Container */}
          <div className="relative min-h-0 flex-1 overflow-clip">
            <div ref={viewportContainerRef} className="stage-canvas-host" />

            {/* 2D Projected Leader Lines + Part Callouts + Persistent Terminal Labels */}
            {viewMode !== 'unavailable' && viewMode !== 'corrupted' && overlays.length > 0 && (
              <div
                className="pointer-events-none absolute inset-0 z-10 overflow-clip"
                aria-hidden="true"
              >
                <svg className="h-full w-full">
                  {overlays
                    .filter((o) => o.visible && o.kind === 'part')
                    .map((o) => (
                      <g key={o.id}>
                        {o.kneeX !== undefined ? (
                          <polyline
                            points={`${o.anchorX},${o.anchorY} ${o.kneeX},${o.labelY} ${o.labelX},${o.labelY}`}
                            fill="none"
                            stroke="var(--primary)"
                            strokeWidth={1.25}
                            strokeLinejoin="round"
                            strokeOpacity={0.85}
                          />
                        ) : (
                          <line
                            x1={o.anchorX}
                            y1={o.anchorY}
                            x2={o.labelX}
                            y2={o.labelY}
                            stroke="var(--primary)"
                            strokeWidth={1.25}
                            strokeDasharray="3 2"
                          />
                        )}
                        <circle cx={o.anchorX} cy={o.anchorY} r={3} fill="var(--primary)" />
                        <circle
                          cx={o.anchorX}
                          cy={o.anchorY}
                          r={5.5}
                          fill="none"
                          stroke="var(--primary)"
                          strokeOpacity={0.35}
                          strokeWidth={1}
                        />
                      </g>
                    ))}
                </svg>
                {overlays
                  .filter((o) => o.visible)
                  .map((o) =>
                    o.kind === 'part' ? (
                      <div
                        key={o.id}
                        data-callout-side={o.align ?? 'center'}
                        className={cn(
                          'absolute flex -translate-y-1/2 items-center gap-1 rounded-sm border border-primary/40 bg-popover/95 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-popover-foreground shadow-sm',
                          o.align === 'left'
                            ? '-translate-x-full'
                            : o.align === 'right'
                              ? 'translate-x-0'
                              : '-translate-x-1/2',
                        )}
                        style={{
                          left: `${o.labelX}px`,
                          top: `${o.labelY}px`,
                          ...(o.maxWidthPx ? { maxWidth: `${o.maxWidthPx}px` } : {}),
                        }}
                      >
                        <span className="mono shrink-0 font-bold text-primary">{o.subtext}</span>
                        <span className="truncate">{o.text}</span>
                      </div>
                    ) : (
                      <div
                        key={o.id}
                        className="mono absolute -translate-x-1/2 -translate-y-1/2 rounded-sm border border-border bg-card/95 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-foreground shadow-xs"
                        style={{ left: `${o.labelX}px`, top: `${o.labelY}px` }}
                        title={o.subtext}
                      >
                        {o.text}
                      </div>
                    ),
                  )}
              </div>
            )}

            {/* Quiet Bottom-Left Stage Status Chips */}
            <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-1.5">
              <Badge
                variant="secondary"
                className="mono rounded-sm border border-border bg-card/90 px-2 py-0.5 text-xs font-medium text-foreground shadow-xs"
              >
                {activeEntry.gbSymbol} · {activeEntry.name}
              </Badge>
              {loadStatus.state === 'loading' && (
                <Badge
                  variant="secondary"
                  className="mono rounded-sm border border-primary/40 bg-card/95 px-2 py-0.5 text-xs font-medium text-primary"
                >
                  加载模型 {Math.round(loadStatus.progress * 100)}%
                </Badge>
              )}
              {loadStatus.state === 'ready' && modelInstalled && loadStatus.terminalAnchorCount > 0 && (
                <Badge
                  variant="secondary"
                  className="mono rounded-sm border border-border bg-card/90 px-2 py-0.5 text-xs text-muted-foreground"
                >
                  {loadStatus.terminalAnchorCount} 个物理端子
                </Badge>
              )}
            </div>

            {/* Non-Intercepting Contextual 3D Control Micro-Hint (P7d / F-201) */}
            {show3dControlHint && (
              <div
                data-testid="pedia-3d-control-hint"
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 bottom-2.5 z-10 rounded-sm border border-border/50 bg-card/75 px-2 py-0.5 text-[11px] text-muted-foreground select-none backdrop-blur-[2px]"
              >
                左拖旋转 · 右拖平移 · 滚轮缩放
              </div>
            )}

            {/* Corrupted Model Fallback */}
            {viewMode === 'corrupted' && (
              <div className="absolute inset-0 z-20 flex items-center justify-center p-6">
                <Card className="w-full max-w-md border-destructive/40 bg-card shadow-md" role="alert">
                  <CardContent className="flex flex-col gap-3 p-4">
                    <div className="flex items-center gap-2 text-destructive">
                      <AlertTriangle className="size-4 shrink-0" />
                      <p className="text-sm font-semibold">三维模型加载异常 (asset_corrupted)</p>
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      元器件「{activeEntry.name}」的离线模型文件读取失败，可重试加载或切换其他元器件。
                    </p>
                    <div className="flex items-center gap-2">
                      <Button type="button" size="sm" onClick={() => setReloadNonce((n) => n + 1)}>
                        重试加载
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedPediaId(DEFAULT_PEDIA_DEVICE_ID)}
                      >
                        切回交流接触器
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}

            {/* Model Unavailable Fallback */}
            {viewMode === 'unavailable' && (
              <div className="absolute inset-0 z-20 flex items-center justify-center p-6">
                <Card className="w-full max-w-md border-border bg-card shadow-md" role="status">
                  <CardContent className="flex flex-col gap-3 p-4">
                    <p className="text-sm font-semibold">
                      {activeEntry.gbSymbol} · {activeEntry.name}（三维模型未安装）
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      右侧结构原理、GB 电气图形符号、铭牌参数与端子定义已完整开放查阅。
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setSelectedPediaId('contactor-ac')}
                      >
                        检视交流接触器 KM
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedPediaId('motor-3ph')}
                      >
                        检视三相异步电动机 M
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          </div>
        </section>

        {/* Right 320px Knowledge Panel: Specs Chip Row + Unified GB/T 4728 Symbol + Line 3-Tabs */}
        <aside
          className="flex w-[320px] shrink-0 flex-col border-l border-border bg-sidebar"
          aria-label="元器件知识面板"
        >
          {/* Header + Specs Chip Row + Unified GB Symbol */}
          <div className="flex shrink-0 flex-col gap-2.5 border-b border-border p-3.5">
            <div className="flex items-start gap-2">
              <Badge className="mono mt-0.5 shrink-0 rounded-sm px-2 text-xs font-semibold">
                {activeEntry.gbSymbol}
              </Badge>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-base leading-snug font-medium text-foreground">
                  {activeEntry.name}
                </h2>
                <p className="mono truncate text-xs text-muted-foreground">
                  {activeEntry.typicalModel}
                </p>
              </div>
            </div>

            {/* Key Specs Chip Row (aligned with sister repo `virtual` LearnPage) */}
            {activeEntry.specsTable.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {activeEntry.specsTable.slice(0, 3).map((spec) => (
                  <span
                    key={spec.label}
                    className="mono rounded-sm border border-border bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground"
                  >
                    {spec.label}：
                    <strong className="font-medium text-foreground">{spec.value}</strong>
                  </span>
                ))}
              </div>
            )}

            {/* Unified GB/T 4728 Symbol Card */}
            <div className="overflow-hidden rounded-md border border-border bg-[var(--bp-bg)] p-1">
              <DeviceSymbolSvg entry={activeEntry} actionActive={actionPreview} />
            </div>
          </div>

          <Tabs
            value={knowledgeTab}
            onValueChange={(v) => setKnowledgeTab(v as KnowledgeTab)}
            className="flex min-h-0 flex-1 flex-col gap-0"
          >
            <div className="border-b border-border px-3 pt-1">
              <TabsList variant="line" className="w-full justify-start border-b-0" aria-label="知识卡片标签页">
                <TabsTrigger value="structure" className="flex-none px-2.5 text-xs">
                  结构与原理
                </TabsTrigger>
                <TabsTrigger value="specs" className="flex-none px-2.5 text-xs">
                  参数与铭牌
                </TabsTrigger>
                <TabsTrigger value="application" className="flex-none px-2.5 text-xs">
                  关联实训
                </TabsTrigger>
              </TabsList>
            </div>

            <ScrollArea className="min-h-0 flex-1">
              <TabsContent value="structure" className="mt-0 flex flex-col gap-3.5 p-3.5">
                <section className="flex flex-col gap-1.5">
                  <p className="text-xs font-medium text-muted-foreground">结构组成与工作原理</p>
                  <p
                    className="text-sm leading-relaxed text-foreground"
                    data-testid="pedia-structure-desc"
                  >
                    {activeVariant?.structureDesc ?? activeEntry.structureDesc}
                  </p>
                </section>

                <Separator />

                <section className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-muted-foreground">
                      可拆解零件清单（{activeExplosionParts.length} 组）
                    </p>
                    {pinnedPartNode && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-5 px-1.5 text-xs text-primary"
                        onClick={() => {
                          setPinnedPartNode(null)
                          setHoveredPartNode(null)
                          viewportRef.current?.focusExplosionPart?.(null)
                        }}
                      >
                        显示全部
                      </Button>
                    )}
                  </div>
                  {activeSupportsExplosion && activeExplosionParts.length > 0 ? (
                    <ul className="flex flex-col gap-1.5">
                      {activeExplosionParts.map((part, idx) => {
                        const circled =
                          ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'][idx] ??
                          String(idx + 1)
                        const isPinned = pinnedPartNode === part.nodeName
                        const isActive = effectiveHighlightPart === part.nodeName
                        return (
                          <li key={part.nodeName}>
                            <Button
                              type="button"
                              variant={isActive ? 'secondary' : 'outline'}
                              size="sm"
                              data-testid={`pedia-part-btn-${idx}`}
                              aria-pressed={isPinned}
                              className={cn(
                                'h-auto w-full justify-start gap-2 rounded-md px-2.5 py-2 text-left text-xs font-normal whitespace-normal',
                                isActive && 'border-primary bg-primary/10 text-foreground',
                              )}
                              onMouseEnter={() => setHoveredPartNode(part.nodeName)}
                              onMouseLeave={() =>
                                setHoveredPartNode((cur) =>
                                  cur === part.nodeName ? null : cur,
                                )
                              }
                              onClick={() => {
                                const nextPin = isPinned ? null : part.nodeName
                                if (nextPin && explosionPct < 45) {
                                  setExplosionPct(70)
                                  viewportRef.current?.setExplosion(0.7)
                                }
                                setPinnedPartNode(nextPin)
                                setHoveredPartNode(null)
                                viewportRef.current?.setHighlightedPart?.(nextPin)
                                viewportRef.current?.focusExplosionPart?.(nextPin)
                              }}
                              title="点击单独高亮、拉近并淡化其余壳体（再次点击恢复）"
                            >
                              <Badge
                                variant={isActive ? 'default' : 'secondary'}
                                className="h-5 shrink-0 rounded-sm px-1.5 text-xs font-medium"
                              >
                                零件 {circled}
                              </Badge>
                              <span className="flex-1 leading-snug">{part.label}</span>
                              {isPinned && (
                                <span className="shrink-0 text-xs font-medium text-primary">
                                  聚焦中
                                </span>
                              )}
                            </Button>
                          </li>
                        )
                      })}
                    </ul>
                  ) : (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      一体式封装原厂 CAD 元器件，内部无独立装配爆炸层级；支持 360° 检视、端子定位及顶部「三轴剖切」实时剖视内部轮廓。
                    </p>
                  )}
                </section>
              </TabsContent>

              <TabsContent value="specs" className="mt-0 flex flex-col gap-3.5 p-3.5">
                <section className="flex flex-col gap-1.5">
                  <p className="text-xs font-medium text-muted-foreground">典型铭牌与额定技术参数</p>
                  <dl className="divide-y divide-border overflow-hidden rounded-md border border-border bg-card">
                    {activeEntry.specsTable.map((row) => (
                      <div
                        key={row.label}
                        className="flex items-baseline justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <dt className="shrink-0 text-muted-foreground">{row.label}</dt>
                        <dd className="mono tabular text-right font-medium text-foreground">
                          {row.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>

                <Separator />

                <section className="flex flex-col gap-1.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    端子排与额定载流（{activeEntry.terminals.length} 端子）
                  </p>
                  {activeEntry.modelVariants && activeEntry.modelVariants.length > 1 ? (
                    <div className="flex flex-col gap-2" data-testid="pedia-variant-terminals">
                      {activeEntry.modelVariants.map((variant) => {
                        const allow = new Set(variant.terminalIds)
                        const rows = activeEntry.terminals.filter((term) =>
                          allow.has(term.terminalId),
                        )
                        const isCurrent = activeVariant?.id === variant.id
                        return (
                          <div
                            key={variant.id}
                            className="overflow-hidden rounded-md border border-border bg-card"
                          >
                            <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-2.5 py-1">
                              <span className="text-xs font-medium text-foreground">
                                {variant.label}
                              </span>
                              <Button
                                type="button"
                                size="xs"
                                variant={isCurrent ? 'secondary' : 'ghost'}
                                className="h-5 px-1.5 text-xs"
                                onClick={() => setSelectedVariantId(variant.id)}
                              >
                                {isCurrent ? '3D 检视中' : `查看 ${variant.shortLabel} 模型`}
                              </Button>
                            </div>
                            <div className="divide-y divide-border">
                              {rows.map((term) => (
                                <div
                                  key={term.anchorName}
                                  className="grid grid-cols-[54px_minmax(0,1fr)_52px] items-center gap-1.5 px-2.5 py-1.5 text-xs"
                                >
                                  <span className="mono font-semibold text-primary">
                                    {term.terminalId}
                                  </span>
                                  <span className="truncate text-foreground" title={term.label}>
                                    {term.label}
                                  </span>
                                  <span className="mono tabular text-right text-xs text-muted-foreground">
                                    {term.ratedCurrentAmps} A
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="divide-y divide-border overflow-hidden rounded-md border border-border bg-card">
                      {activeEntry.terminals.map((term) => (
                        <div
                          key={term.anchorName}
                          className="grid grid-cols-[54px_minmax(0,1fr)_52px] items-center gap-1.5 px-2.5 py-1.5 text-xs"
                        >
                          <span className="mono font-semibold text-primary">{term.terminalId}</span>
                          <span className="truncate text-foreground" title={term.label}>
                            {term.label}
                          </span>
                          <span className="mono tabular text-right text-xs text-muted-foreground">
                            {term.ratedCurrentAmps} A
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </TabsContent>

              <TabsContent value="application" className="mt-0 flex flex-col gap-3.5 p-3.5">
                <section className="flex flex-col gap-1.5">
                  <p className="text-xs font-medium text-muted-foreground">工程应用与选型规范</p>
                  <p className="text-sm leading-relaxed text-foreground">
                    {activeEntry.applicationScope}
                  </p>
                </section>

                <Separator />

                <section className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    关联电气实训课题（点击直达）
                  </p>
                  {relatedLabs.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      {relatedLabs.map((lab) => (
                        <Button
                          key={lab.id}
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-auto w-full justify-start gap-2 rounded-md px-2.5 py-2 text-left text-xs whitespace-normal"
                          onClick={() =>
                            openScene(lab.id, lab.title, 'FULL_CABINET_WIRING', 'guided')
                          }
                        >
                          <Badge variant="secondary" className="mono shrink-0 rounded-sm px-1.5 text-xs">
                            {lab.id}
                          </Badge>
                          <span className="flex-1 leading-snug font-medium">{lab.title}</span>
                        </Button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      可在实训工作台自由装调模式中选用本类器件开展综合控制接线。
                    </p>
                  )}
                </section>
              </TabsContent>
            </ScrollArea>
          </Tabs>
        </aside>
      </div>
    </div>
  )
}
