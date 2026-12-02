import { useEffect, useMemo, useRef, useState } from 'react'
import {
  parsePlcAddress,
  type HmiProjectData,
  type HmiWidgetConfig,
  type PlcBrand,
} from '@plc-sim/core'
import {
  createDefaultWidget,
  HMI_CANVAS_HEIGHT,
  HMI_CANVAS_WIDTH,
  HMI_WIDGET_CATALOG,
  type HmiWidgetKind,
} from './presets'
import { HmiWidgetRenderer } from './HmiWidgetRenderer'

export interface HmiStudioCanvasProps {
  readonly project: HmiProjectData
  readonly brand: PlcBrand
  readonly registers: readonly number[]
  readonly activeAlarmMessage?: string | null
  readonly initialMode?: 'design' | 'runtime'
  readonly onChangeProject: (next: HmiProjectData) => void
  readonly onWriteRegister: (regIndex: number, value: number) => void
  readonly onResetToPreset?: () => void
}

const GRID_STEP = 8

function snap(val: number, enabled: boolean): number {
  return enabled ? Math.round(val / GRID_STEP) * GRID_STEP : Math.round(val)
}

/**
 * Built-in 800x480 15-widget Industrial HMI Studio & Runtime Canvas (`F-403`).
 * Supports 1-click Design/Runtime switching, drag-and-drop widget authoring,
 * UPI.HMI_Registers + external PLC address binding, and rolling trend histories.
 */
export function HmiStudioCanvas({
  project,
  brand,
  registers,
  activeAlarmMessage,
  initialMode = 'runtime',
  onChangeProject,
  onWriteRegister,
  onResetToPreset,
}: HmiStudioCanvasProps) {
  const [mode, setMode] = useState<'design' | 'runtime'>(initialMode)
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null)
  const [snapToGrid, setSnapToGrid] = useState(true)
  const [trendHistory, setTrendHistory] = useState<Record<number, number[]>>({})

  const canvasRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{
    widgetId: string
    kind: 'move' | 'resize'
    startX: number
    startY: number
    origX: number
    origY: number
    origW: number
    origH: number
  } | null>(null)

  const activeScreen =
    project.screens.find((s) => s.id === project.activeScreenId) ?? project.screens[0]!

  const selectedWidget = useMemo(
    () => activeScreen.widgets.find((w) => w.id === selectedWidgetId) ?? null,
    [activeScreen.widgets, selectedWidgetId],
  )

  // Sample trend chart registers into a rolling 48-point buffer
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
    if (trendRegIndices.length === 0) return
    setTrendHistory((prev) => {
      const next = { ...prev }
      let changed = false
      for (const idx of trendRegIndices) {
        const val = registers[idx] ?? 0
        const arr = prev[idx] ?? []
        const updated = arr.length >= 48 ? [...arr.slice(1), val] : [...arr, val]
        next[idx] = updated
        changed = true
      }
      return changed ? next : prev
    })
  }, [registers, trendRegIndices])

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

  const startPointerDrag = (
    evt: React.PointerEvent,
    w: HmiWidgetConfig,
    kind: 'move' | 'resize',
  ): void => {
    if (mode !== 'design') return
    evt.stopPropagation()
    setSelectedWidgetId(w.id)
    dragRef.current = {
      widgetId: w.id,
      kind,
      startX: evt.clientX,
      startY: evt.clientY,
      origX: w.x,
      origY: w.y,
      origW: w.width,
      origH: w.height,
    }
    ;(evt.currentTarget as HTMLElement).setPointerCapture(evt.pointerId)
  }

  const handlePointerMove = (evt: React.PointerEvent): void => {
    const drag = dragRef.current
    if (!drag || !canvasRef.current) return
    const rect = canvasRef.current.getBoundingClientRect()
    const scaleX = HMI_CANVAS_WIDTH / Math.max(1, rect.width)
    const scaleY = HMI_CANVAS_HEIGHT / Math.max(1, rect.height)
    const dx = (evt.clientX - drag.startX) * scaleX
    const dy = (evt.clientY - drag.startY) * scaleY

    if (drag.kind === 'move') {
      const nextX = snap(Math.max(0, Math.min(HMI_CANVAS_WIDTH - drag.origW, drag.origX + dx)), snapToGrid)
      const nextY = snap(Math.max(0, Math.min(HMI_CANVAS_HEIGHT - drag.origH, drag.origY + dy)), snapToGrid)
      updateWidget(drag.widgetId, { x: nextX, y: nextY })
    } else {
      const nextW = snap(Math.max(48, Math.min(HMI_CANVAS_WIDTH - drag.origX, drag.origW + dx)), snapToGrid)
      const nextH = snap(Math.max(24, Math.min(HMI_CANVAS_HEIGHT - drag.origY, drag.origH + dy)), snapToGrid)
      updateWidget(drag.widgetId, { width: nextW, height: nextH })
    }
  }

  const handlePointerUp = (): void => {
    dragRef.current = null
  }

  const selectedAddressCheck = useMemo(() => {
    if (!selectedWidget?.targetPlcAddress?.trim()) return null
    return parsePlcAddress(brand, selectedWidget.targetPlcAddress)
  }, [brand, selectedWidget?.targetPlcAddress])

  return (
    <div
      data-testid="hmi-studio-root"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        height: '100%',
        minHeight: 0,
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
          borderRadius: '3px',
          background: 'var(--bg-subtle, #f3f6f9)',
          border: '1px solid var(--border, #d5dfe7)',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <div className="segmented-row" role="group" aria-label="HMI 工作模式">
            <button
              type="button"
              className="seg-btn"
              aria-pressed={mode === 'runtime'}
              onClick={() => {
                setMode('runtime')
                setSelectedWidgetId(null)
              }}
            >
              运行态操控
            </button>
            <button
              type="button"
              className="seg-btn"
              aria-pressed={mode === 'design'}
              onClick={() => setMode('design')}
            >
              设计态组态 (15 控件)
            </button>
          </div>

          <span className="surface-divider" />

          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
            {project.screens.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`btn btn-sm ${s.id === activeScreen.id ? 'btn-primary' : ''}`}
                onClick={() => handleSwitchScreen(s.id)}
              >
                {s.name}
              </button>
            ))}
            {mode === 'design' && (
              <button type="button" className="btn btn-sm" onClick={handleAddScreen}>
                + 画面
              </button>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span
            className="mono"
            style={{ fontSize: '11px', color: 'var(--text-muted, #607486)' }}
          >
            {HMI_CANVAS_WIDTH}×{HMI_CANVAS_HEIGHT} · {activeScreen.widgets.length} 控件
          </span>
          {mode === 'design' && (
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '11px',
                color: 'var(--text-secondary, #485b6d)',
              }}
            >
              <input
                type="checkbox"
                checked={snapToGrid}
                onChange={(e) => setSnapToGrid(e.target.checked)}
              />
              8px 网格对齐
            </label>
          )}
          {onResetToPreset && (
            <button type="button" className="btn btn-sm" onClick={onResetToPreset}>
              恢复默认模板
            </button>
          )}
        </div>
      </div>

      {/* Main Workspace Area */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns:
            mode === 'design' ? '172px minmax(0, 1fr) 232px' : 'minmax(0, 1fr)',
          gap: '10px',
          flex: 1,
          minHeight: 0,
        }}
      >
        {/* Left 15-Widget Palette (Design Mode) */}
        {mode === 'design' && (
          <aside
            aria-label="HMI 15 控件工具箱"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              overflowY: 'auto',
              padding: '8px',
              borderRadius: '3px',
              background: 'var(--bg-rail, #f2f5f8)',
              border: '1px solid var(--border, #d5dfe7)',
            }}
          >
            <p
              style={{
                margin: '0 0 4px',
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--text-muted, #607486)',
              }}
            >
              标准控件库（点击/拖放）
            </p>
            {HMI_WIDGET_CATALOG.map((item) => (
              <button
                key={item.kind}
                type="button"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-hmi-widget-kind', item.kind)
                }}
                onClick={() => addWidgetAt(item.kind)}
                title={item.description}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: '1px',
                  padding: '5px 7px',
                  borderRadius: '2px',
                  border: '1px solid var(--border, #d5dfe7)',
                  background: 'var(--bg-surface, #ffffff)',
                  color: 'var(--text-primary, #14202b)',
                  textAlign: 'left',
                  cursor: 'grab',
                }}
              >
                <span style={{ fontSize: '12px', fontWeight: 600 }}>{item.name}</span>
                <span style={{ fontSize: '11px', color: 'var(--text-muted, #607486)' }}>
                  {item.description}
                </span>
              </button>
            ))}
          </aside>
        )}

        {/* Center 800x480 Scaled Bezel Canvas */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '10px',
            borderRadius: '3px',
            background: 'var(--bg-canvas, #edf2f6)',
            border: '1px solid var(--border, #d5dfe7)',
            overflow: 'auto',
            minHeight: 0,
          }}
        >
          <div
            ref={canvasRef}
            data-testid="hmi-canvas-800x480"
            onClick={() => mode === 'design' && setSelectedWidgetId(null)}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onDragOver={(e) => {
              if (mode === 'design') e.preventDefault()
            }}
            onDrop={(e) => {
              if (mode !== 'design' || !canvasRef.current) return
              e.preventDefault()
              const kind = e.dataTransfer.getData('application/x-hmi-widget-kind') as HmiWidgetKind
              if (!kind) return
              const rect = canvasRef.current.getBoundingClientRect()
              const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * HMI_CANVAS_WIDTH
              const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * HMI_CANVAS_HEIGHT
              addWidgetAt(kind, x - 40, y - 20)
            }}
            style={{
              position: 'relative',
              width: '100%',
              maxWidth: `${HMI_CANVAS_WIDTH}px`,
              aspectRatio: `${HMI_CANVAS_WIDTH} / ${HMI_CANVAS_HEIGHT}`,
              background: 'var(--bp-bg, #ffffff)',
              backgroundImage:
                mode === 'design'
                  ? 'linear-gradient(to right, var(--bp-grid, #e5edf3) 1px, transparent 1px), linear-gradient(to bottom, var(--bp-grid, #e5edf3) 1px, transparent 1px)'
                  : undefined,
              backgroundSize: mode === 'design' ? '16px 16px' : undefined,
              border: '2px solid var(--chrome-bar-bg, #0f3d4c)',
              borderRadius: '3px',
              overflow: 'hidden',
              boxSizing: 'border-box',
            }}
          >
            {activeScreen.widgets.map((widget) => {
              const isSelected = mode === 'design' && selectedWidgetId === widget.id
              const leftPct = (widget.x / HMI_CANVAS_WIDTH) * 100
              const topPct = (widget.y / HMI_CANVAS_HEIGHT) * 100
              const widthPct = (widget.width / HMI_CANVAS_WIDTH) * 100
              const heightPct = (widget.height / HMI_CANVAS_HEIGHT) * 100
              const zIndex = widget.kind === 'group_frame' ? 1 : isSelected ? 10 : 4

              return (
                <div
                  key={widget.id}
                  data-widget-id={widget.id}
                  data-widget-kind={widget.kind}
                  onPointerDown={(e) => startPointerDrag(e, widget, 'move')}
                  onClick={(e) => {
                    if (mode === 'design') {
                      e.stopPropagation()
                      setSelectedWidgetId(widget.id)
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
                    cursor: mode === 'design' ? 'move' : undefined,
                  }}
                >
                  <HmiWidgetRenderer
                    widget={widget}
                    mode={mode}
                    rawValue={registers[widget.hmiRegisterIndex] ?? 0}
                    trendSamples={trendHistory[widget.hmiRegisterIndex]}
                    externalAlarmMessage={widget.kind === 'alarm_banner' ? activeAlarmMessage : null}
                    onWriteRegister={onWriteRegister}
                    onSwitchScreen={handleSwitchScreen}
                  />
                  {isSelected && (
                    <div
                      onPointerDown={(e) => startPointerDrag(e, widget, 'resize')}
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
            })}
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
              padding: '8px',
              borderRadius: '3px',
              background: 'var(--bg-inspector, #f7f9fb)',
              border: '1px solid var(--border, #d5dfe7)',
            }}
          >
            <p
              style={{
                margin: 0,
                fontSize: '11px',
                fontWeight: 700,
                color: 'var(--text-muted, #607486)',
              }}
            >
              属性与寄存器绑定
            </p>
            {!selectedWidget ? (
              <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-secondary, #485b6d)' }}>
                点击画布中的控件以编辑坐标尺寸、UPI.HMI_Registers 索引及目标外部 PLC 寄存器地址。
              </p>
            ) : (
              <>
                <label className="wb-mini-label">
                  <span>控件标题</span>
                  <input
                    type="text"
                    className="wb-text-input"
                    value={selectedWidget.label}
                    onChange={(e) => updateWidget(selectedWidget.id, { label: e.target.value })}
                  />
                </label>

                <div className="wb-btn-pair">
                  <label className="wb-mini-label">
                    <span>UPI 寄存器 (0..287)</span>
                    <input
                      type="number"
                      min={0}
                      max={287}
                      className="wb-num-input mono"
                      value={selectedWidget.hmiRegisterIndex}
                      onChange={(e) =>
                        updateWidget(selectedWidget.id, {
                          hmiRegisterIndex: Math.max(0, Math.min(287, Number(e.target.value) || 0)),
                        })
                      }
                    />
                  </label>
                  <label className="wb-mini-label">
                    <span>单位</span>
                    <input
                      type="text"
                      className="wb-text-input mono"
                      value={selectedWidget.unit ?? ''}
                      onChange={(e) =>
                        updateWidget(selectedWidget.id, { unit: e.target.value || undefined })
                      }
                    />
                  </label>
                </div>

                <label className="wb-mini-label">
                  <span>外联 PLC 寄存器 ({brand === 'SIEMENS' ? 'MW / DBW' : 'D / M'})</span>
                  <input
                    type="text"
                    className="wb-text-input mono"
                    placeholder={brand === 'SIEMENS' ? '如 MW20 或 DB1.DBW0' : '如 D100 或 M50'}
                    value={selectedWidget.targetPlcAddress ?? ''}
                    onChange={(e) =>
                      updateWidget(selectedWidget.id, {
                        targetPlcAddress: e.target.value.trim() || undefined,
                      })
                    }
                  />
                </label>
                {selectedAddressCheck && !selectedAddressCheck.ok && (
                  <p style={{ margin: 0, fontSize: '11px', color: 'var(--signal-err, #dc2626)' }}>
                    {selectedAddressCheck.message}
                  </p>
                )}

                <div className="wb-btn-pair">
                  <label className="wb-mini-label">
                    <span>X</span>
                    <input
                      type="number"
                      className="wb-num-input mono"
                      value={selectedWidget.x}
                      onChange={(e) => updateWidget(selectedWidget.id, { x: Number(e.target.value) || 0 })}
                    />
                  </label>
                  <label className="wb-mini-label">
                    <span>Y</span>
                    <input
                      type="number"
                      className="wb-num-input mono"
                      value={selectedWidget.y}
                      onChange={(e) => updateWidget(selectedWidget.id, { y: Number(e.target.value) || 0 })}
                    />
                  </label>
                </div>

                <div className="wb-btn-pair">
                  <label className="wb-mini-label">
                    <span>宽 W</span>
                    <input
                      type="number"
                      min={32}
                      className="wb-num-input mono"
                      value={selectedWidget.width}
                      onChange={(e) =>
                        updateWidget(selectedWidget.id, { width: Math.max(32, Number(e.target.value) || 64) })
                      }
                    />
                  </label>
                  <label className="wb-mini-label">
                    <span>高 H</span>
                    <input
                      type="number"
                      min={20}
                      className="wb-num-input mono"
                      value={selectedWidget.height}
                      onChange={(e) =>
                        updateWidget(selectedWidget.id, { height: Math.max(20, Number(e.target.value) || 32) })
                      }
                    />
                  </label>
                </div>

                <div className="wb-btn-pair">
                  <label className="wb-mini-label">
                    <span>下限 Raw</span>
                    <input
                      type="number"
                      className="wb-num-input mono"
                      value={selectedWidget.min ?? 0}
                      onChange={(e) =>
                        updateWidget(selectedWidget.id, { min: Number(e.target.value) || 0 })
                      }
                    />
                  </label>
                  <label className="wb-mini-label">
                    <span>上限 Raw</span>
                    <input
                      type="number"
                      className="wb-num-input mono"
                      value={selectedWidget.max ?? 100}
                      onChange={(e) =>
                        updateWidget(selectedWidget.id, { max: Number(e.target.value) || 100 })
                      }
                    />
                  </label>
                </div>

                {selectedWidget.kind === 'screen_switch_button' && (
                  <label className="wb-mini-label">
                    <span>跳转目标画面</span>
                    <select
                      className="wb-select"
                      value={selectedWidget.targetScreenId ?? ''}
                      onChange={(e) =>
                        updateWidget(selectedWidget.id, { targetScreenId: e.target.value || undefined })
                      }
                    >
                      {project.screens.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.id})
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => {
                    updateActiveScreenWidgets((widgets) =>
                      widgets.filter((w) => w.id !== selectedWidget.id),
                    )
                    setSelectedWidgetId(null)
                  }}
                >
                  删除该控件
                </button>
              </>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}
