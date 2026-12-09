import { useEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import {
  parsePlcAddress,
  type HmiProjectData,
  type HmiWidgetConfig,
  type PlcBrand,
} from '@plc-sim/core'
import {
  HmiButton,
  HmiCheckbox,
  HmiSelect,
  HmiToggleGroup,
  HmiToggleGroupItem,
} from './components/ui/hmi-primitives'
import {
  createDefaultWidget,
  HMI_CANVAS_HEIGHT,
  HMI_CANVAS_WIDTH,
  HMI_WIDGET_CATALOG,
  type HmiWidgetCatalogMeta,
  type HmiWidgetKind,
} from './presets'
import { HmiWidgetRenderer, type HmiTrendPoint } from './HmiWidgetRenderer'

export interface HmiControllerStatusBadge {
  readonly label: string
  readonly tone: 'ok' | 'warn' | 'err' | 'idle'
  readonly channelLabel?: string
}

export interface HmiStudioCanvasProps {
  readonly project: HmiProjectData
  readonly brand: PlcBrand
  readonly modbusZeroBased?: boolean
  readonly registers: readonly number[]
  readonly activeAlarmMessage?: string | null
  readonly controllerStatus?: HmiControllerStatusBadge
  /**
   * True when an external PLC channel is selected but NOT currently `PlcRunSynced`:
   * disables runtime HMI writes (preventing queued offline commands), pauses trend sampling,
   * and labels displayed telemetry honestly as last-valid pre-disconnect readings.
   */
  readonly offlineReadOnly?: boolean
  readonly initialMode?: 'design' | 'runtime'
  readonly onChangeProject: (next: HmiProjectData) => void
  readonly onWriteRegister: (regIndex: number, value: number) => void
  readonly onResetToPreset?: () => void
}

const GRID_STEP = 8

function snap(val: number, enabled: boolean): number {
  return enabled ? Math.round(val / GRID_STEP) * GRID_STEP : Math.round(val)
}

function DraggablePaletteItem({
  item,
  onAddClick,
}: {
  readonly item: HmiWidgetCatalogMeta
  readonly onAddClick: (kind: HmiWidgetKind) => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `palette:${item.kind}`,
    data: { source: 'palette' as const, kind: item.kind },
  })

  return (
    <HmiButton
      ref={setNodeRef}
      variant="default"
      onClick={() => onAddClick(item.kind)}
      title={item.description}
      style={{
        height: 'auto',
        width: '100%',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: '1px',
        padding: '5px 7px',
        textAlign: 'left',
        whiteSpace: 'normal',
        cursor: isDragging ? 'grabbing' : 'grab',
        opacity: isDragging ? 0.45 : 1,
      }}
      {...attributes}
      {...listeners}
    >
      <span style={{ fontSize: '12px', fontWeight: 600 }}>{item.name}</span>
      <span style={{ fontSize: '12px', lineHeight: 1.35, color: 'var(--muted-foreground, #71717a)' }}>
        {item.description}
      </span>
    </HmiButton>
  )
}

function DraggableCanvasWidget({
  widget,
  mode,
  isSelected,
  rawValue,
  readOnly,
  staleOffline,
  trendSamples,
  trendPoints,
  externalAlarmMessage,
  onSelect,
  onWriteRegister,
  onSwitchScreen,
  onStartResize,
}: {
  readonly widget: HmiWidgetConfig
  readonly mode: 'design' | 'runtime'
  readonly isSelected: boolean
  readonly rawValue: number
  readonly readOnly?: boolean
  readonly staleOffline?: boolean
  readonly trendSamples?: readonly number[]
  readonly trendPoints?: readonly HmiTrendPoint[]
  readonly externalAlarmMessage?: string | null
  readonly onSelect: (widgetId: string) => void
  readonly onWriteRegister: (regIndex: number, value: number) => void
  readonly onSwitchScreen: (screenId: string) => void
  readonly onStartResize: (evt: React.PointerEvent, w: HmiWidgetConfig) => void
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `widget:${widget.id}`,
    data: { source: 'widget' as const, widgetId: widget.id },
    disabled: mode !== 'design',
  })

  const leftPct = (widget.x / HMI_CANVAS_WIDTH) * 100
  const topPct = (widget.y / HMI_CANVAS_HEIGHT) * 100
  const widthPct = (widget.width / HMI_CANVAS_WIDTH) * 100
  const heightPct = (widget.height / HMI_CANVAS_HEIGHT) * 100
  const zIndex = isDragging ? 20 : widget.kind === 'group_frame' ? 1 : isSelected ? 10 : 4

  return (
    <div
      ref={setNodeRef}
      data-widget-id={widget.id}
      data-widget-kind={widget.kind}
      onClick={(e) => {
        if (mode === 'design') {
          e.stopPropagation()
          onSelect(widget.id)
        }
      }}
      style={{
        position: 'absolute',
        left: `${leftPct}%`,
        top: `${topPct}%`,
        width: `${widthPct}%`,
        height: `${heightPct}%`,
        zIndex,
        outline: isSelected ? '2px solid var(--signal-focus, #d97706)' : undefined,
        outlineOffset: '1px',
        cursor: mode === 'design' ? (isDragging ? 'grabbing' : 'grab') : undefined,
        transform: transform
          ? `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)`
          : undefined,
      }}
      {...(mode === 'design' ? attributes : {})}
      {...(mode === 'design' ? listeners : {})}
    >
      <HmiWidgetRenderer
        widget={widget}
        mode={mode}
        rawValue={rawValue}
        readOnly={readOnly}
        staleOffline={staleOffline}
        trendSamples={trendSamples}
        trendPoints={trendPoints}
        externalAlarmMessage={externalAlarmMessage}
        onWriteRegister={onWriteRegister}
        onSwitchScreen={onSwitchScreen}
      />
      {isSelected && (
        <div
          onPointerDown={(e) => {
            e.stopPropagation()
            onStartResize(e, widget)
          }}
          title="拖动调整尺寸"
          style={{
            position: 'absolute',
            right: '-3px',
            bottom: '-3px',
            width: '10px',
            height: '10px',
            background: 'var(--signal-focus, #d97706)',
            border: '1px solid #ffffff',
            borderRadius: '1px',
            cursor: 'nwse-resize',
          }}
        />
      )}
    </div>
  )
}

/**
 * Built-in 800x480 15-widget Industrial HMI Studio & Runtime Canvas (`F-403`).
 * Uses `@dnd-kit/core` for both palette-to-canvas drop and in-canvas widget positioning,
 * and Radix UI primitives styled via locked shadcn CSS variables.
 */
export function HmiStudioCanvas({
  project,
  brand,
  modbusZeroBased = true,
  registers,
  activeAlarmMessage,
  controllerStatus,
  offlineReadOnly = false,
  initialMode = 'runtime',
  onChangeProject,
  onWriteRegister,
  onResetToPreset,
}: HmiStudioCanvasProps) {
  const [mode, setMode] = useState<'design' | 'runtime'>(initialMode)
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null)
  const [snapToGrid, setSnapToGrid] = useState(true)
  const [trendHistory, setTrendHistory] = useState<Record<number, HmiTrendPoint[]>>({})
  const [activePaletteDrag, setActivePaletteDrag] = useState<HmiWidgetCatalogMeta | null>(null)

  const canvasRef = useRef<HTMLDivElement | null>(null)
  const resizeRef = useRef<{
    widgetId: string
    startX: number
    startY: number
    origX: number
    origY: number
    origW: number
    origH: number
  } | null>(null)

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const { setNodeRef: setDropZoneRef, isOver: isCanvasDropOver } = useDroppable({
    id: 'hmi-canvas-dropzone',
    disabled: mode !== 'design',
  })

  const bindCanvasRefs = (node: HTMLDivElement | null): void => {
    canvasRef.current = node
    setDropZoneRef(node)
  }

  const activeScreen =
    project.screens.find((s) => s.id === project.activeScreenId) ?? project.screens[0]!

  const selectedWidget = useMemo(
    () => activeScreen.widgets.find((w) => w.id === selectedWidgetId) ?? null,
    [activeScreen.widgets, selectedWidgetId],
  )

  const trendRegIndices = useMemo(() => {
    const set = new Set<number>()
    for (const screen of project.screens) {
      for (const w of screen.widgets) {
        if (w.kind === 'trend_chart') set.add(w.hmiRegisterIndex)
      }
    }
    return Array.from(set)
  }, [project.screens])

  useEffect(() => {
    if (trendRegIndices.length === 0 || offlineReadOnly) return
    const nowMs = Date.now()
    setTrendHistory((prev) => {
      const next = { ...prev }
      let changed = false
      for (const idx of trendRegIndices) {
        const val = registers[idx] ?? 0
        const arr = prev[idx] ?? []
        const last = arr[arr.length - 1]
        // Sample at ~500 ms cadence (or immediately when value shifts) so X-axis spans a readable ~30-60s window
        if (last && last.value === val && nowMs - last.tsMs < 500) continue
        const point: HmiTrendPoint = { value: val, tsMs: nowMs }
        const cutoffMs = nowMs - 60_000
        const pruned = arr.filter((p) => p.tsMs >= cutoffMs)
        const updated = pruned.length >= 120 ? [...pruned.slice(1), point] : [...pruned, point]
        next[idx] = updated
        changed = true
      }
      return changed ? next : prev
    })
  }, [registers, trendRegIndices, offlineReadOnly])

  const updateActiveScreenWidgets = (
    updater: (widgets: readonly HmiWidgetConfig[]) => HmiWidgetConfig[],
  ): void => {
    onChangeProject({
      ...project,
      screens: project.screens.map((s) =>
        s.id === activeScreen.id ? { ...s, widgets: updater(s.widgets) } : s,
      ),
    })
  }

  const updateWidget = (widgetId: string, patch: Partial<HmiWidgetConfig>): void => {
    updateActiveScreenWidgets((widgets) =>
      widgets.map((w) => (w.id === widgetId ? { ...w, ...patch } : w)),
    )
  }

  const addWidgetAt = (kind: HmiWidgetKind, x = 40, y = 64): void => {
    const id = `w_${kind}_${Date.now().toString(36).slice(-4)}`
    const widget = createDefaultWidget(kind, {
      id,
      x: snap(Math.max(0, Math.min(HMI_CANVAS_WIDTH - 80, x)), snapToGrid),
      y: snap(Math.max(0, Math.min(HMI_CANVAS_HEIGHT - 40, y)), snapToGrid),
    })
    updateActiveScreenWidgets((widgets) => [...widgets, widget])
    setSelectedWidgetId(id)
  }

  const handleAddScreen = (): void => {
    const nextIdx = project.screens.length + 1
    const id = `screen_${nextIdx}`
    onChangeProject({
      ...project,
      activeScreenId: id,
      screens: [
        ...project.screens,
        {
          id,
          name: `子画面 ${nextIdx}`,
          widgets: [
            createDefaultWidget('text_label', {
              id: `w_title_${id}`,
              label: `自定义组态画面 ${nextIdx}`,
              x: 20,
              y: 16,
              width: 320,
              height: 28,
              hmiRegisterIndex: 0,
            }),
            createDefaultWidget('screen_switch_button', {
              id: `w_back_${id}`,
              label: '返回主画面',
              x: 644,
              y: 12,
              width: 136,
              height: 32,
              hmiRegisterIndex: 0,
              targetScreenId: project.screens[0]!.id,
            }),
          ],
        },
      ],
    })
  }

  const handleSwitchScreen = (screenId: string): void => {
    if (!project.screens.some((s) => s.id === screenId)) return
    setSelectedWidgetId(null)
    onChangeProject({ ...project, activeScreenId: screenId })
  }

  const handleDndStart = (evt: DragStartEvent): void => {
    const data = evt.active.data.current as
      | { source: 'palette'; kind: HmiWidgetKind }
      | { source: 'widget'; widgetId: string }
      | undefined
    if (data?.source === 'palette') {
      const entry = HMI_WIDGET_CATALOG.find((c) => c.kind === data.kind) ?? null
      setActivePaletteDrag(entry)
    } else if (data?.source === 'widget') {
      setSelectedWidgetId(data.widgetId)
      setActivePaletteDrag(null)
    }
  }

  const handleDndEnd = (evt: DragEndEvent): void => {
    setActivePaletteDrag(null)
    if (mode !== 'design' || !canvasRef.current) return
    const data = evt.active.data.current as
      | { source: 'palette'; kind: HmiWidgetKind }
      | { source: 'widget'; widgetId: string }
      | undefined
    if (!data) return

    const rect = canvasRef.current.getBoundingClientRect()
    const scaleX = HMI_CANVAS_WIDTH / Math.max(1, rect.width)
    const scaleY = HMI_CANVAS_HEIGHT / Math.max(1, rect.height)

    if (data.source === 'palette' && evt.over?.id === 'hmi-canvas-dropzone') {
      const translated = evt.active.rect.current.translated
      const dropCenterX = translated
        ? translated.left + translated.width * 0.5
        : rect.left + rect.width * 0.5
      const dropCenterY = translated
        ? translated.top + translated.height * 0.5
        : rect.top + rect.height * 0.5
      const logicalX = (dropCenterX - rect.left) * scaleX - 48
      const logicalY = (dropCenterY - rect.top) * scaleY - 20
      addWidgetAt(data.kind, logicalX, logicalY)
      return
    }

    if (data.source === 'widget') {
      const widget = activeScreen.widgets.find((w) => w.id === data.widgetId)
      if (!widget || (evt.delta.x === 0 && evt.delta.y === 0)) return
      const nextX = snap(
        Math.max(0, Math.min(HMI_CANVAS_WIDTH - widget.width, widget.x + evt.delta.x * scaleX)),
        snapToGrid,
      )
      const nextY = snap(
        Math.max(0, Math.min(HMI_CANVAS_HEIGHT - widget.height, widget.y + evt.delta.y * scaleY)),
        snapToGrid,
      )
      if (nextX !== widget.x || nextY !== widget.y) {
        updateWidget(widget.id, { x: nextX, y: nextY })
      }
    }
  }

  const startCornerResize = (evt: React.PointerEvent, w: HmiWidgetConfig): void => {
    if (mode !== 'design') return
    setSelectedWidgetId(w.id)
    resizeRef.current = {
      widgetId: w.id,
      startX: evt.clientX,
      startY: evt.clientY,
      origX: w.x,
      origY: w.y,
      origW: w.width,
      origH: w.height,
    }
    ;(evt.currentTarget as HTMLElement).setPointerCapture(evt.pointerId)
  }

  const handleResizeMove = (evt: React.PointerEvent): void => {
    const resize = resizeRef.current
    if (!resize || !canvasRef.current) return
    const rect = canvasRef.current.getBoundingClientRect()
    const scaleX = HMI_CANVAS_WIDTH / Math.max(1, rect.width)
    const scaleY = HMI_CANVAS_HEIGHT / Math.max(1, rect.height)
    const nextW = snap(
      Math.max(48, Math.min(HMI_CANVAS_WIDTH - resize.origX, resize.origW + (evt.clientX - resize.startX) * scaleX)),
      snapToGrid,
    )
    const nextH = snap(
      Math.max(24, Math.min(HMI_CANVAS_HEIGHT - resize.origY, resize.origH + (evt.clientY - resize.startY) * scaleY)),
      snapToGrid,
    )
    updateWidget(resize.widgetId, { width: nextW, height: nextH })
  }

  const handleResizeUp = (): void => {
    resizeRef.current = null
  }

  const selectedAddressCheck = useMemo(() => {
    if (!selectedWidget?.targetPlcAddress?.trim()) return null
    return parsePlcAddress(brand, selectedWidget.targetPlcAddress, { modbusZeroBased })
  }, [brand, modbusZeroBased, selectedWidget?.targetPlcAddress])

  const fieldLabelStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: '3px',
    fontSize: '12px',
    color: 'var(--muted-foreground, #71717a)',
  }

  const fieldInputStyle: React.CSSProperties = {
    width: '100%',
    height: '28px',
    padding: '0 8px',
    borderRadius: 'var(--radius-sm, 6px)',
    border: '1px solid var(--input, #e4e4e7)',
    background: 'var(--card, #ffffff)',
    color: 'var(--foreground, #09090b)',
    fontFamily:
      "var(--font-sans, 'Noto Sans SC Variable', 'Noto Sans SC', 'Microsoft YaHei UI', sans-serif)",
    fontSize: '12px',
    boxSizing: 'border-box',
  }

  const fieldMonoInputStyle: React.CSSProperties = {
    ...fieldInputStyle,
    fontFamily: "var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace)",
  }

  const fieldPairStyle: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: '6px',
  }

  return (
    <div
      data-testid="hmi-studio-root"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        height: '100%',
        minHeight: 0,
        fontFamily:
          "var(--font-sans, 'Noto Sans SC Variable', 'Noto Sans SC', 'Microsoft YaHei UI', sans-serif)",
        color: 'var(--foreground, #09090b)',
      }}
    >
      {/* Top Studio Toolbar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          padding: '6px 10px',
          borderRadius: 'var(--radius-md, 8px)',
          background: 'var(--muted, #f4f4f5)',
          border: '1px solid var(--border, #e4e4e7)',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <HmiToggleGroup
            value={mode}
            ariaLabel="HMI 工作模式"
            onValueChange={(next) => {
              if (next === 'runtime' || next === 'design') {
                setMode(next)
                if (next === 'runtime') setSelectedWidgetId(null)
              }
            }}
          >
            <HmiToggleGroupItem value="runtime" active={mode === 'runtime'}>
              运行操控
            </HmiToggleGroupItem>
            <HmiToggleGroupItem value="design" active={mode === 'design'}>
              组态设计
            </HmiToggleGroupItem>
          </HmiToggleGroup>

          {(() => {
            const st = controllerStatus ?? { label: '控制器待命', tone: 'idle' as const }
            const isDesign = mode === 'design'
            const toneStyle = isDesign
              ? {
                  border: '1px solid var(--primary, #007296)',
                  bg: 'color-mix(in oklch, var(--primary, #007296) 12%, var(--card, #ffffff))',
                  fg: 'var(--primary, #007296)',
                  dot: 'var(--primary, #007296)',
                  text: '组态设计态 · 拖拽排版与改绑',
                }
              : st.tone === 'ok'
                ? {
                    border: '1px solid var(--signal-ok-border, #86efac)',
                    bg: 'var(--signal-ok-bg, #ecfdf5)',
                    fg: 'var(--signal-ok-text, #166534)',
                    dot: 'var(--signal-ok, #16a34a)',
                    text: `${st.label} · 控件实时直写`,
                  }
                : st.tone === 'warn'
                  ? {
                      border: '1px solid var(--signal-warn-border, #fcd34d)',
                      bg: 'var(--signal-warn-bg, #fffbeb)',
                      fg: 'var(--signal-warn-text, #92400e)',
                      dot: 'var(--signal-warn, #d97706)',
                      text: offlineReadOnly
                        ? `${st.label} · 最后有效读数（写入与趋势采样已暂停）`
                        : `操控画面 · ${st.label}`,
                    }
                  : st.tone === 'err'
                    ? {
                        border: '1px solid var(--signal-err-border, #fca5a5)',
                        bg: 'var(--signal-err-bg, #fef2f2)',
                        fg: 'var(--signal-err-text, #991b1b)',
                        dot: 'var(--signal-err, #dc2626)',
                        text: offlineReadOnly
                          ? `${st.label} · 最后有效读数（写入与趋势采样已暂停）`
                          : `操控画面 · ${st.label}`,
                      }
                    : {
                        border: '1px solid var(--border, #d4d4d8)',
                        bg: 'var(--card, #ffffff)',
                        fg: 'var(--muted-foreground, #52525b)',
                        dot: 'var(--muted-foreground, #71717a)',
                        text: offlineReadOnly
                          ? `${st.label} · 最后有效读数（写入与趋势采样已暂停）`
                          : `操控画面 · ${st.label}（请先点顶栏「运行标准示范」或下载程序）`,
                      }
            return (
              <span
                data-testid="hmi-mode-badge"
                data-status-tone={isDesign ? 'design' : st.tone}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  height: '24px',
                  padding: '0 8px',
                  borderRadius: '999px',
                  fontSize: '12px',
                  fontWeight: 600,
                  border: toneStyle.border,
                  background: toneStyle.bg,
                  color: toneStyle.fg,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: '7px',
                    height: '7px',
                    borderRadius: '50%',
                    background: toneStyle.dot,
                  }}
                />
                {toneStyle.text}
              </span>
            )
          })()}

          <span
            aria-hidden="true"
            style={{ width: '1px', height: '16px', background: 'var(--border, #e4e4e7)' }}
          />

          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
            {project.screens.map((s) => (
              <HmiButton
                key={s.id}
                variant={s.id === activeScreen.id ? 'primary' : 'default'}
                onClick={() => handleSwitchScreen(s.id)}
              >
                {s.name}
              </HmiButton>
            ))}
            {mode === 'design' && (
              <HmiButton variant="default" onClick={handleAddScreen}>
                + 画面
              </HmiButton>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              fontFamily:
                "var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace)",
              fontVariantNumeric: 'tabular-nums',
              fontSize: '12px',
              color: 'var(--muted-foreground, #71717a)',
            }}
          >
            {HMI_CANVAS_WIDTH}×{HMI_CANVAS_HEIGHT} · {activeScreen.widgets.length} 控件
          </span>
          {mode === 'design' && (
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '12px',
                color: 'var(--muted-foreground, #71717a)',
                cursor: 'pointer',
              }}
            >
              <HmiCheckbox
                checked={snapToGrid}
                onCheckedChange={setSnapToGrid}
                ariaLabel="8px 网格对齐"
              />
              <span>8px 网格对齐</span>
            </label>
          )}
          {onResetToPreset && (
            <HmiButton variant="default" onClick={onResetToPreset}>
              恢复默认模板
            </HmiButton>
          )}
        </div>
      </div>

      {/* Main Workspace Area wrapped in @dnd-kit/core DndContext */}
      <DndContext sensors={sensors} onDragStart={handleDndStart} onDragEnd={handleDndEnd}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns:
              mode === 'design' ? '172px minmax(0, 1fr) 232px' : 'minmax(0, 1fr)',
            gap: '8px',
            flex: 1,
            minHeight: 0,
          }}
        >
          {/* Left 15-Widget Palette (Design Mode — @dnd-kit/core draggable items) */}
          {mode === 'design' && (
            <aside
              aria-label="HMI 15 控件工具箱"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '5px',
                overflowY: 'auto',
                padding: '8px',
                borderRadius: 'var(--radius-md, 8px)',
                background: 'var(--sidebar, #fafafa)',
                border: '1px solid var(--border, #e4e4e7)',
              }}
            >
              <p
                style={{
                  margin: '0 0 4px',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'var(--muted-foreground, #71717a)',
                }}
              >
                标准控件库（点击/拖拽）
              </p>
              {HMI_WIDGET_CATALOG.map((item) => (
                <DraggablePaletteItem
                  key={item.kind}
                  item={item}
                  onAddClick={(kind) => addWidgetAt(kind)}
                />
              ))}
            </aside>
          )}

          {/* Center 7-Inch Industrial Touchscreen Bezel + 800x480 Scaled Canvas */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '8px 10px',
              borderRadius: 'var(--radius-md, 8px)',
              background: 'var(--background, #ffffff)',
              border: '1px solid var(--border, #e4e4e7)',
              overflow: 'auto',
              minHeight: 0,
            }}
          >
            <div
              data-testid="hmi-touchscreen-bezel"
              style={{
                width: `min(100%, ${HMI_CANVAS_WIDTH + 24}px, calc((90vh - 216px) * 1.6667 + 24px))`,
                padding: '8px 12px 9px',
                borderRadius: '14px',
                background:
                  mode === 'runtime'
                    ? 'linear-gradient(180deg, #27272a 0%, #18181b 100%)'
                    : 'linear-gradient(180deg, #27272a 0%, #1c242b 100%)',
                border:
                  mode === 'runtime'
                    ? '2px solid #3f3f46'
                    : '2px solid var(--primary, #007296)',
                boxShadow:
                  '0 10px 28px rgba(9, 9, 11, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
                boxSizing: 'border-box',
              }}
            >
              {/* Bezel Top Industrial Nameplate Strip */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  marginBottom: '6px',
                  padding: '0 2px',
                  color: '#d4d4d8',
                  fontSize: '12px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    minWidth: 0,
                    flexShrink: 1,
                  }}
                >
                  <span
                    style={{
                      fontFamily:
                        "var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace)",
                      fontWeight: 700,
                      letterSpacing: '0.06em',
                      color: '#fafafa',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    TP700 · 7″ HMI
                  </span>
                  <span
                    style={{
                      color: '#a1a1aa',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      minWidth: 0,
                    }}
                  >
                    {activeScreen.name}
                  </span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    flexShrink: 0,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {/* Screen Operation Mode Pill (separated from truthful PLC controller status) */}
                  <span
                    data-testid="hmi-screen-mode-badge"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '1px 8px',
                      borderRadius: '999px',
                      fontSize: '12px',
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                      background:
                        mode === 'runtime' ? 'rgba(113, 113, 122, 0.25)' : 'rgba(0, 171, 202, 0.22)',
                      color: mode === 'runtime' ? '#e4e4e7' : '#7dd3fc',
                      border:
                        mode === 'runtime'
                          ? '1px solid rgba(161, 161, 170, 0.35)'
                          : '1px solid rgba(125, 211, 252, 0.45)',
                    }}
                  >
                    {mode === 'runtime' ? '画面：运行操控' : '画面：组态编辑'}
                  </span>
                  {/* Truthful PLC Controller Runtime Status Pill */}
                  {(() => {
                    const st = controllerStatus ?? {
                      label: '控制器待命',
                      tone: 'idle' as const,
                    }
                    const palette =
                      st.tone === 'ok'
                        ? {
                            bg: 'rgba(22, 163, 74, 0.22)',
                            fg: '#86efac',
                            border: '1px solid rgba(134, 239, 172, 0.4)',
                            dot: '#4ade80',
                          }
                        : st.tone === 'warn'
                          ? {
                              bg: 'rgba(217, 119, 6, 0.22)',
                              fg: '#fcd34d',
                              border: '1px solid rgba(252, 211, 77, 0.4)',
                              dot: '#fbbf24',
                            }
                          : st.tone === 'err'
                            ? {
                                bg: 'rgba(220, 38, 38, 0.22)',
                                fg: '#fca5a5',
                                border: '1px solid rgba(252, 165, 165, 0.45)',
                                dot: '#f87171',
                              }
                            : {
                                bg: 'rgba(113, 113, 122, 0.24)',
                                fg: '#d4d4d8',
                                border: '1px solid rgba(161, 161, 170, 0.35)',
                                dot: '#a1a1aa',
                              }
                    return (
                      <span
                        data-testid="hmi-controller-status-badge"
                        data-status-tone={st.tone}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '1px 8px',
                          borderRadius: '999px',
                          fontSize: '12px',
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                          maxWidth: '220px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          background: palette.bg,
                          color: palette.fg,
                          border: palette.border,
                        }}
                      >
                        <span
                          aria-hidden="true"
                          style={{
                            width: '6px',
                            height: '6px',
                            borderRadius: '50%',
                            flexShrink: 0,
                            background: palette.dot,
                          }}
                        />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {st.label}
                        </span>
                      </span>
                    )
                  })()}
                </div>
              </div>

              {/* Recessed 800x480 Screen Aperture */}
              <div
                ref={bindCanvasRefs}
                data-testid="hmi-canvas-800x480"
                onClick={() => mode === 'design' && setSelectedWidgetId(null)}
                onPointerMove={handleResizeMove}
                onPointerUp={handleResizeUp}
                style={{
                  position: 'relative',
                  width: '100%',
                  maxWidth: `${HMI_CANVAS_WIDTH}px`,
                  aspectRatio: `${HMI_CANVAS_WIDTH} / ${HMI_CANVAS_HEIGHT}`,
                  background: 'var(--bp-bg, #ffffff)',
                  backgroundImage:
                    mode === 'design'
                      ? 'linear-gradient(to right, var(--bp-grid, #e4e4e7) 1px, transparent 1px), linear-gradient(to bottom, var(--bp-grid, #e4e4e7) 1px, transparent 1px)'
                      : undefined,
                  backgroundSize: mode === 'design' ? '16px 16px' : undefined,
                  border: isCanvasDropOver
                    ? '2px solid var(--primary, #007296)'
                    : '2px solid #09090b',
                  borderRadius: '4px',
                  overflow: 'hidden',
                  boxSizing: 'border-box',
                }}
              >
                {activeScreen.widgets.map((widget) => (
                  <DraggableCanvasWidget
                    key={widget.id}
                    widget={widget}
                    mode={mode}
                    isSelected={mode === 'design' && selectedWidgetId === widget.id}
                    rawValue={registers[widget.hmiRegisterIndex] ?? 0}
                    readOnly={offlineReadOnly}
                    staleOffline={offlineReadOnly}
                    trendPoints={trendHistory[widget.hmiRegisterIndex]}
                    externalAlarmMessage={widget.kind === 'alarm_banner' ? activeAlarmMessage : null}
                    onSelect={setSelectedWidgetId}
                    onWriteRegister={onWriteRegister}
                    onSwitchScreen={handleSwitchScreen}
                    onStartResize={startCornerResize}
                  />
                ))}
              </div>

              {/* Bottom Bezel Status LEDs */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginTop: '5px',
                  padding: '0 2px',
                  fontSize: '12px',
                  color: '#a1a1aa',
                }}
              >
                <span
                  style={{
                    fontFamily:
                      "var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace)",
                  }}
                >
                  {controllerStatus?.channelLabel ??
                    (brand === 'SIEMENS'
                      ? 'PROFINET / S7'
                      : brand === 'MODBUS'
                        ? 'Modbus TCP'
                        : 'MC / SLMP')}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <span
                      aria-hidden="true"
                      style={{
                        width: '6px',
                        height: '6px',
                        borderRadius: '50%',
                        background: '#22c55e',
                      }}
                    />
                    PWR
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <span
                      aria-hidden="true"
                      style={{
                        width: '6px',
                        height: '6px',
                        borderRadius: '50%',
                        background: activeAlarmMessage ? '#ef4444' : '#52525b',
                      }}
                    />
                    ALM
                  </span>
                </span>
              </div>
            </div>
          </div>

          {/* Right Property Inspector (Design Mode) */}
          {mode === 'design' && (
            <aside
              aria-label="控件属性检查器"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                overflowY: 'auto',
                padding: '10px',
                borderRadius: 'var(--radius-md, 8px)',
                background: 'var(--sidebar, #fafafa)',
                border: '1px solid var(--border, #e4e4e7)',
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'var(--muted-foreground, #71717a)',
                }}
              >
                属性与寄存器绑定
              </p>
              {!selectedWidget ? (
                <p style={{ margin: 0, fontSize: '12px', color: 'var(--muted-foreground, #71717a)' }}>
                  点击画布中的控件以编辑坐标尺寸、触摸屏寄存器编号及外联 PLC 地址。
                </p>
              ) : (
                <>
                  <label style={fieldLabelStyle}>
                    <span>控件标题</span>
                    <input
                      type="text"
                      style={fieldInputStyle}
                      value={selectedWidget.label}
                      onChange={(e) => updateWidget(selectedWidget.id, { label: e.target.value })}
                    />
                  </label>

                  <div style={fieldPairStyle}>
                    <label style={fieldLabelStyle}>
                      <span>内部寄存器 (0..287)</span>
                      <input
                        type="number"
                        min={0}
                        max={287}
                        style={fieldMonoInputStyle}
                        value={selectedWidget.hmiRegisterIndex}
                        onChange={(e) =>
                          updateWidget(selectedWidget.id, {
                            hmiRegisterIndex: Math.max(0, Math.min(287, Number(e.target.value) || 0)),
                          })
                        }
                      />
                    </label>
                    <label style={fieldLabelStyle}>
                      <span>单位</span>
                      <input
                        type="text"
                        style={fieldMonoInputStyle}
                        value={selectedWidget.unit ?? ''}
                        onChange={(e) =>
                          updateWidget(selectedWidget.id, { unit: e.target.value || undefined })
                        }
                      />
                    </label>
                  </div>

                  <label style={fieldLabelStyle}>
                    <span>
                      外联 PLC 寄存器 (
                      {brand === 'SIEMENS'
                        ? 'MW / DBW'
                        : brand === 'MODBUS'
                          ? 'HR / C'
                          : 'D / M'}
                      )
                    </span>
                    <input
                      type="text"
                      style={fieldMonoInputStyle}
                      placeholder={
                        brand === 'SIEMENS'
                          ? '如 MW20 或 DB1.DBW0'
                          : brand === 'MODBUS'
                            ? '如 HR200 或 C0'
                            : '如 D100 或 M50'
                      }
                      value={selectedWidget.targetPlcAddress ?? ''}
                      onChange={(e) =>
                        updateWidget(selectedWidget.id, {
                          targetPlcAddress: e.target.value.trim() || undefined,
                        })
                      }
                    />
                  </label>
                  {selectedAddressCheck && !selectedAddressCheck.ok && (
                    <p style={{ margin: 0, fontSize: '12px', color: 'var(--signal-err, #dc2626)' }}>
                      {selectedAddressCheck.message}
                    </p>
                  )}

                  <div style={fieldPairStyle}>
                    <label style={fieldLabelStyle}>
                      <span>X</span>
                      <input
                        type="number"
                        style={fieldMonoInputStyle}
                        value={selectedWidget.x}
                        onChange={(e) => updateWidget(selectedWidget.id, { x: Number(e.target.value) || 0 })}
                      />
                    </label>
                    <label style={fieldLabelStyle}>
                      <span>Y</span>
                      <input
                        type="number"
                        style={fieldMonoInputStyle}
                        value={selectedWidget.y}
                        onChange={(e) => updateWidget(selectedWidget.id, { y: Number(e.target.value) || 0 })}
                      />
                    </label>
                  </div>

                  <div style={fieldPairStyle}>
                    <label style={fieldLabelStyle}>
                      <span>宽 W</span>
                      <input
                        type="number"
                        min={32}
                        style={fieldMonoInputStyle}
                        value={selectedWidget.width}
                        onChange={(e) =>
                          updateWidget(selectedWidget.id, {
                            width: Math.max(32, Number(e.target.value) || 64),
                          })
                        }
                      />
                    </label>
                    <label style={fieldLabelStyle}>
                      <span>高 H</span>
                      <input
                        type="number"
                        min={20}
                        style={fieldMonoInputStyle}
                        value={selectedWidget.height}
                        onChange={(e) =>
                          updateWidget(selectedWidget.id, {
                            height: Math.max(20, Number(e.target.value) || 32),
                          })
                        }
                      />
                    </label>
                  </div>

                  <div style={fieldPairStyle}>
                    <label style={fieldLabelStyle}>
                      <span>下限 Raw</span>
                      <input
                        type="number"
                        style={fieldMonoInputStyle}
                        value={selectedWidget.min ?? 0}
                        onChange={(e) =>
                          updateWidget(selectedWidget.id, { min: Number(e.target.value) || 0 })
                        }
                      />
                    </label>
                    <label style={fieldLabelStyle}>
                      <span>上限 Raw</span>
                      <input
                        type="number"
                        style={fieldMonoInputStyle}
                        value={selectedWidget.max ?? 100}
                        onChange={(e) =>
                          updateWidget(selectedWidget.id, { max: Number(e.target.value) || 100 })
                        }
                      />
                    </label>
                  </div>

                  {selectedWidget.kind === 'screen_switch_button' && (
                    <div style={fieldLabelStyle}>
                      <span>跳转目标画面</span>
                      <HmiSelect
                        ariaLabel="跳转目标画面"
                        value={selectedWidget.targetScreenId ?? project.screens[0]?.id ?? ''}
                        options={project.screens.map((s) => ({
                          value: s.id,
                          label: `${s.name} (${s.id})`,
                        }))}
                        onValueChange={(val) =>
                          updateWidget(selectedWidget.id, { targetScreenId: val || undefined })
                        }
                      />
                    </div>
                  )}

                  <HmiButton
                    variant="danger"
                    onClick={() => {
                      updateActiveScreenWidgets((widgets) =>
                        widgets.filter((w) => w.id !== selectedWidget.id),
                      )
                      setSelectedWidgetId(null)
                    }}
                  >
                    删除该控件
                  </HmiButton>
                </>
              )}
            </aside>
          )}
        </div>

        <DragOverlay dropAnimation={null}>
          {activePaletteDrag ? (
            <div
              style={{
                padding: '6px 10px',
                borderRadius: 'var(--radius-sm, 6px)',
                border: '1px solid var(--primary, #007296)',
                background: 'var(--card, #ffffff)',
                color: 'var(--foreground, #09090b)',
                fontSize: '12px',
                fontWeight: 600,
                boxShadow: '0 8px 20px rgba(9, 9, 11, 0.18)',
                pointerEvents: 'none',
              }}
            >
              + {activePaletteDrag.name}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  )
}
