import { useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react'
import {
  evaluateElectricalTopologyEquivalence,
  isWireFullyTightened,
  terminalKey,
  type ElectricalTopologyDeviceLike,
  type ElectricalTopologyWireLike,
  type WireColor,
  type WireInstance,
} from '@plc-sim/core'
import { Crosshair, ExternalLink, Maximize2, Minus, MoveHorizontal, Plus, Trash2, Zap } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { GuidedNextWireHint } from '@/guidance/guidance-engine'
import { cn } from '@/lib/utils'
import { resolveSchematicTemplateWireBindings } from './schematic-wire-binding'
import {
  getElectricalSchematicDocument,
  hasAuthoredSchematic,
  type ElectricalSchematicDocument,
  type SchematicSymbolPlacement,
} from '@/schematics/electrical-schematics'
import {
  SymbolBridgeRectifier,
  SymbolCoil,
  SymbolContactorMain3P,
  SymbolControlContact,
  SymbolFuse1P,
  SymbolFuse3P,
  SymbolIndicatorLamp,
  SymbolMcb3P,
  SymbolMotor3P,
  SymbolResistor,
  SymbolThermalHeater3P,
  SymbolTransformer,
  SymbolVfd,
  type SymbolRenderContext,
} from '@/schematics/gb-symbols'
import type { SerializedCircuitSnapshot } from '@/worker/sim-protocol'

export interface InteractiveSchematicViewProps {
  readonly sceneId: string
  readonly wires: readonly WireInstance[]
  readonly simSnap: SerializedCircuitSnapshot | null
  readonly showCurrentFlow: boolean
  readonly interactive?: boolean
  readonly compact?: boolean
  readonly defaultFitMode?: SchematicFitMode
  readonly activeInteractionMode?: 'wire' | 'probe' | 'fault' | 'inspect' | 'cutter'
  readonly highlightedComponentId?: string | null
  readonly selectedWireId?: string | null
  readonly hoveredTerminalKey?: string | null
  readonly wiringStartKey?: string | null
  readonly dmmRedKey?: string | null
  readonly dmmBlackKey?: string | null
  readonly nextWireHint?: GuidedNextWireHint | null
  readonly antiSpoilerLocked?: boolean
  readonly wrongWireIds?: readonly string[]
  readonly mountedComponentIds?: readonly string[]
  readonly devices?: readonly ElectricalTopologyDeviceLike[]
  readonly popoutOpen?: boolean
  readonly hidePopoutButton?: boolean
  readonly onToggleCurrentFlow?: () => void
  readonly onHoverDevice?: (componentId: string | null) => void
  readonly onHoverTerminal?: (key: string | null) => void
  readonly onFocusDevice?: (componentId: string) => void
  readonly onClickTerminal?: (componentId: string, terminalId: string, shiftKey: boolean) => void
  readonly onClickWire?: (wireId: string) => void
  readonly onRemoveWire?: (wireId: string) => void
  readonly onHoverWire?: (wireId: string | null) => void
  readonly onOpenPopout?: () => void
}

function edgeKey(a: string, b: string): string {
  return a < b ? `${a}<->${b}` : `${b}<->${a}`
}

function wireColorToCss(color: WireColor): string {
  switch (color) {
    case 'L1_YELLOW':
      return 'var(--phase-l1)'
    case 'L2_GREEN':
      return 'var(--phase-l2)'
    case 'L3_RED':
      return 'var(--phase-l3)'
    case 'N_LIGHT_BLUE':
      return 'var(--phase-n)'
    case 'PE_YELLOW_GREEN':
      return 'var(--phase-pe)'
    case 'DC24_BROWN':
      return 'var(--phase-dc24)'
    case 'DC0_BLUE':
      return 'var(--phase-dc0)'
    case 'CTRL_RED':
      return 'var(--phase-ctrl-r)'
    default:
      return 'var(--bp-ink)'
  }
}

function pointsToSvgString(pts: readonly (readonly [number, number])[]): string {
  return pts.map(([x, y]) => `${x},${y}`).join(' ')
}

function midpointOfPolyline(pts: readonly (readonly [number, number])[]): readonly [number, number] {
  if (pts.length < 2) return pts[0] ?? [0, 0]
  const idx = Math.floor((pts.length - 1) / 2)
  const [x1, y1] = pts[idx]!
  const [x2, y2] = pts[idx + 1]!
  return [(x1 + x2) / 2, (y1 + y2) / 2]
}

function buildSymbolContext(
  sym: SchematicSymbolPlacement,
  simSnap: SerializedCircuitSnapshot | null,
  highlightedComponentId: string | null | undefined,
  showCurrentFlow: boolean,
): SymbolRenderContext {
  const id = sym.componentId
  const highlighted = highlightedComponentId === id
  const powerOn = Boolean(simSnap?.mainPowerEnergized)
  const contactor = simSnap?.contactors[id]
  const timer = simSnap?.timers[id]
  const thermal = simSnap?.thermalRelays[id]
  const motor = simSnap?.motors[id]
  const vfd = simSnap?.vfds[id]

  if (sym.kind === 'MCB_3P') {
    return { closed: powerOn, energized: powerOn, highlighted, showCurrentFlow }
  }
  if (sym.kind === 'CONTACTOR_MAIN_3P') {
    return {
      energized: Boolean(contactor?.energized),
      closed: Boolean(contactor?.energized),
      highlighted,
      showCurrentFlow,
    }
  }
  if (sym.kind === 'THERMAL_HEATER_3P') {
    return { tripped: Boolean(thermal?.tripped), highlighted, showCurrentFlow }
  }
  if (sym.kind === 'COIL') {
    const energized = Boolean(contactor?.energized || timer?.energized)
    return { energized, highlighted, showCurrentFlow }
  }
  if (sym.kind === 'CONTACT_NO' || sym.kind === 'CONTACT_NC') {
    const switchPressed = Boolean(simSnap?.switchesPressed[id])
    const active = Boolean(
      switchPressed ||
        contactor?.energized ||
        thermal?.tripped ||
        (sym.variant === 'timer_on_nc' || sym.variant === 'timer_on_no' ? timer?.timedOut : false),
    )
    return { active, tripped: Boolean(thermal?.tripped), highlighted, showCurrentFlow }
  }
  if (sym.kind === 'MOTOR_3P') {
    return { rpm: motor?.rpm, active: Math.abs(motor?.rpm ?? 0) > 20, highlighted, showCurrentFlow }
  }
  if (sym.kind === 'VFD') {
    return { freqHz: vfd?.outputFreqHz, active: (vfd?.outputFreqHz ?? 0) > 0.2, highlighted, showCurrentFlow }
  }
  if (sym.kind === 'LAMP') {
    return { energized: Boolean(simSnap?.lamps[id]?.lit), highlighted, showCurrentFlow }
  }
  return { highlighted, showCurrentFlow }
}

function renderSymbol(sym: SchematicSymbolPlacement, ctx: SymbolRenderContext) {
  switch (sym.kind) {
    case 'MCB_3P':
      return <SymbolMcb3P x={sym.x} y={sym.y} designator={sym.designator} poleSpacing={sym.poleSpacing} ctx={ctx} />
    case 'FUSE_3P':
      return <SymbolFuse3P x={sym.x} y={sym.y} designator={sym.designator} poleSpacing={sym.poleSpacing} ctx={ctx} />
    case 'FUSE_1P':
      return (
        <SymbolFuse1P
          x={sym.x}
          y={sym.y}
          designator={sym.designator}
          orientation={sym.orientation}
          ctx={ctx}
        />
      )
    case 'CONTACTOR_MAIN_3P':
      return (
        <SymbolContactorMain3P
          x={sym.x}
          y={sym.y}
          designator={sym.designator}
          poleSpacing={sym.poleSpacing}
          labelSide={sym.labelSide}
          ctx={ctx}
        />
      )
    case 'THERMAL_HEATER_3P':
      return (
        <SymbolThermalHeater3P
          x={sym.x}
          y={sym.y}
          designator={sym.designator}
          poleSpacing={sym.poleSpacing}
          ctx={ctx}
        />
      )
    case 'CONTACT_NO':
      return (
        <SymbolControlContact
          x={sym.x}
          y={sym.y}
          designator={sym.designator}
          contactType="NO"
          variant={sym.variant}
          labelSide={sym.labelSide}
          ctx={ctx}
        />
      )
    case 'CONTACT_NC':
      return (
        <SymbolControlContact
          x={sym.x}
          y={sym.y}
          designator={sym.designator}
          contactType="NC"
          variant={sym.variant}
          labelSide={sym.labelSide}
          ctx={ctx}
        />
      )
    case 'COIL':
      return (
        <SymbolCoil
          x={sym.x}
          y={sym.y}
          designator={sym.designator}
          isTimer={sym.isTimer}
          crossRef={sym.crossRef}
          ctx={ctx}
        />
      )
    case 'LAMP':
      return (
        <SymbolIndicatorLamp
          x={sym.x}
          y={sym.y}
          designator={sym.designator}
          colorTone={sym.colorTone}
          ctx={ctx}
        />
      )
    case 'MOTOR_3P':
      return (
        <SymbolMotor3P
          x={sym.x}
          y={sym.y}
          designator={sym.designator}
          sixTerminal={sym.sixTerminal}
          poleSpacing={sym.poleSpacing}
          ctx={ctx}
        />
      )
    case 'TRANSFORMER':
      return <SymbolTransformer x={sym.x} y={sym.y} designator={sym.designator} ctx={ctx} />
    case 'BRIDGE_RECTIFIER':
      return <SymbolBridgeRectifier x={sym.x} y={sym.y} designator={sym.designator} ctx={ctx} />
    case 'RESISTOR':
      return <SymbolResistor x={sym.x} y={sym.y} designator={sym.designator} ctx={ctx} />
    case 'VFD':
      return <SymbolVfd x={sym.x} y={sym.y} designator={sym.designator} ctx={ctx} />
  }
}

export type SchematicFitMode = 'auto' | 'width' | 'contain'

/**
 * Computes physical CSS render dimensions for the GB/T 4728 SVG drawing so that
 * wide/short bottom docks default to legible fit-width scaling (keeping `.gb-term-num`
 * at >= 12px effective screen size instead of shrinking the 960x560 canvas down to ~256px),
 * while tall popout windows default to full-diagram `contain`.
 */
export function computeSchematicSvgDimensions(params: {
  readonly containerWidth: number
  readonly containerHeight: number
  readonly viewBoxWidth: number
  readonly viewBoxHeight: number
  readonly fitMode: SchematicFitMode
  readonly zoom: number
}): {
  readonly effectiveFitMode: 'width' | 'contain'
  readonly renderedWidth: number
  readonly renderedHeight: number
  readonly scale: number
} {
  const vbW = Math.max(1, params.viewBoxWidth)
  const vbH = Math.max(1, params.viewBoxHeight)
  const cW = Math.max(0, params.containerWidth)
  const cH = Math.max(0, params.containerHeight)
  // Base `.gb-term-num` is 11.5px SVG units; scale >= 1.06 guarantees >= 12.19px on screen
  const MIN_LEGIBLE_WIDTH_SCALE = 1.06
  const availW = Math.max(320, cW - 16)
  const availH = Math.max(120, cH - 16)
  const containScale = Math.max(0.25, Math.min(availW / vbW, availH / vbH))

  const effectiveFitMode: 'width' | 'contain' =
    params.fitMode === 'auto'
      ? containScale < MIN_LEGIBLE_WIDTH_SCALE
        ? 'width'
        : 'contain'
      : params.fitMode

  let baseScale: number
  if (effectiveFitMode === 'width') {
    baseScale = Math.max(availW / vbW, MIN_LEGIBLE_WIDTH_SCALE)
  } else {
    baseScale = containScale
  }

  const scale = baseScale * Math.max(0.4, Math.min(3.0, params.zoom))
  return {
    effectiveFitMode,
    renderedWidth: Math.round(vbW * scale),
    renderedHeight: Math.round(vbH * scale),
    scale,
  }
}

export function InteractiveSchematicView(props: InteractiveSchematicViewProps) {
  const interactive = props.interactive ?? true
  const compact = props.compact ?? false
  const authored = hasAuthoredSchematic(props.sceneId)
  const doc: ElectricalSchematicDocument = useMemo(
    () => getElectricalSchematicDocument(props.sceneId),
    [props.sceneId],
  )
  const mountedIdSet = useMemo(
    () => (props.mountedComponentIds ? new Set(props.mountedComponentIds) : null),
    [props.mountedComponentIds],
  )

  const [zoom, setZoom] = useState(1)
  const [fitMode, setFitMode] = useState<SchematicFitMode>(props.defaultFitMode ?? 'auto')
  const prevDefaultFitModeRef = useRef<SchematicFitMode | undefined>(props.defaultFitMode)
  useEffect(() => {
    if (props.defaultFitMode && props.defaultFitMode !== prevDefaultFitModeRef.current) {
      prevDefaultFitModeRef.current = props.defaultFitMode
      setFitMode(props.defaultFitMode)
      setZoom(1)
    }
  }, [props.defaultFitMode])
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 1024,
    height: 220,
  })
  const dragRef = useRef<{
    active: boolean
    startX: number
    startY: number
    origScrollLeft: number
    origScrollTop: number
  }>({
    active: false,
    startX: 0,
    startY: 0,
    origScrollLeft: 0,
    origScrollTop: 0,
  })

  useEffect(() => {
    if (compact) return
    const el = viewportRef.current
    if (!el) return
    const syncSize = () => {
      const nextW = Math.round(el.clientWidth)
      const nextH = Math.round(el.clientHeight)
      if (nextW > 0 && nextH > 0) {
        setViewportSize((prev) =>
          prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH },
        )
      }
    }
    syncSize()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(syncSize)
    ro.observe(el)
    return () => ro.disconnect()
  }, [compact])

  const svgMetrics = useMemo(
    () =>
      computeSchematicSvgDimensions({
        containerWidth: viewportSize.width,
        containerHeight: viewportSize.height,
        viewBoxWidth: doc.viewBox[2],
        viewBoxHeight: doc.viewBox[3],
        fitMode,
        zoom,
      }),
    [viewportSize.width, viewportSize.height, doc.viewBox, fitMode, zoom],
  )

  const docRefWires: readonly ElectricalTopologyWireLike[] = useMemo(
    () =>
      doc.wires.map((w) => ({
        id: w.refWireId,
        fromComponentId: w.fromComponentId,
        fromTerminalId: w.fromTerminalId,
        toComponentId: w.toComponentId,
        toTerminalId: w.toTerminalId,
        color: w.color,
        crossSectionMm2: w.circuitGroup === 'power' ? 2.5 : 1.0,
      })),
    [doc.wires],
  )

  const topologyDevices = props.devices ?? props.simSnap?.devices

  const topologyEval = useMemo(
    () =>
      evaluateElectricalTopologyEquivalence(docRefWires, props.wires, {
        devices: topologyDevices,
      }),
    [docRefWires, props.wires, topologyDevices],
  )

  const wiredEdgeMap = useMemo(() => {
    const map = new Map<string, WireInstance>()
    for (const w of props.wires) {
      const k = edgeKey(
        terminalKey(w.fromComponentId, w.fromTerminalId),
        terminalKey(w.toComponentId, w.toTerminalId),
      )
      map.set(k, w)
    }
    return map
  }, [props.wires])

  const anchorByKey = useMemo(() => {
    const map = new Map<string, { x: number; y: number; componentId: string; terminalId: string }>()
    for (const a of doc.anchors) {
      map.set(a.key, a)
    }
    return map
  }, [doc.anchors])

  // Compute disjoint circular hit radii per anchor so adjacent terminals (e.g. QF1:T1 / T2) never steal center hits
  const anchorHitRadiusByKey = useMemo(() => {
    const radii = new Map<string, number>()
    for (let i = 0; i < doc.anchors.length; i++) {
      const a = doc.anchors[i]!
      let minDist = Infinity
      for (let j = 0; j < doc.anchors.length; j++) {
        if (i === j) continue
        const b = doc.anchors[j]!
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        if (d < minDist) minDist = d
      }
      const r = compact
        ? Math.min(5, Math.max(3, minDist * 0.42))
        : Math.min(10, Math.max(5.5, minDist * 0.44))
      radii.set(a.key, Number(r.toFixed(2)))
    }
    return radii
  }, [doc.anchors, compact])

  const wrongWireIdSet = useMemo(() => new Set(props.wrongWireIds ?? []), [props.wrongWireIds])

  const { resolvedTemplateWireMap, claimedWireIdSet } = useMemo(
    () => resolveSchematicTemplateWireBindings(doc.wires, props.wires, topologyEval),
    [doc.wires, props.wires, topologyEval],
  )

  const extraUserWires = useMemo(() => {
    if (compact || props.antiSpoilerLocked) return []
    return props.wires.filter(
      (w) =>
        !claimedWireIdSet.has(w.id) ||
        topologyEval.wrongWireIdSet.has(w.id) ||
        wrongWireIdSet.has(w.id),
    )
  }, [compact, props.antiSpoilerLocked, props.wires, claimedWireIdSet, topologyEval, wrongWireIdSet])

  const offSchematicWires = useMemo(() => {
    if (compact || props.antiSpoilerLocked) return []
    return props.wires.filter((w) => {
      const fk = terminalKey(w.fromComponentId, w.fromTerminalId)
      const tk = terminalKey(w.toComponentId, w.toTerminalId)
      return !anchorByKey.has(fk) || !anchorByKey.has(tk)
    })
  }, [compact, props.antiSpoilerLocked, props.wires, anchorByKey])

  const nextHintEdge =
    !props.antiSpoilerLocked && props.nextWireHint
      ? edgeKey(props.nextWireHint.fromKey, props.nextWireHint.toKey)
      : null

  const matchedCount = useMemo(
    () => Math.min(doc.wires.length, topologyEval.matchedEdgeCount),
    [doc.wires.length, topologyEval.matchedEdgeCount],
  )

  const energizedNow = Boolean(props.simSnap?.mainPowerEnergized)
  const flowOn = props.showCurrentFlow && energizedNow
  const energizedNodeSet = useMemo(
    () => new Set(props.simSnap?.energizedNodeIds ?? []),
    [props.simSnap?.energizedNodeIds],
  )

  const clampZoom = (next: number) => Math.max(0.5, Math.min(2.5, Math.round(next * 100) / 100))

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!interactive || compact) return
    if (e.ctrlKey || e.metaKey || svgMetrics.effectiveFitMode === 'contain') {
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12
      setZoom((z) => clampZoom(z * factor))
    }
  }

  const canPan =
    interactive &&
    !compact &&
    (svgMetrics.renderedWidth > viewportSize.width + 2 ||
      svgMetrics.renderedHeight > viewportSize.height + 2)

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!canPan) return
    const target = e.target as HTMLElement | null
    if (
      target?.closest('[data-terminal]') ||
      target?.closest('.gb-symbol-hit') ||
      target?.closest('[data-wire-id]')
    ) {
      return
    }
    const vp = viewportRef.current
    if (!vp) return
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origScrollLeft: vp.scrollLeft,
      origScrollTop: vp.scrollTop,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return
    const vp = viewportRef.current
    if (!vp) return
    vp.scrollLeft = dragRef.current.origScrollLeft - (e.clientX - dragRef.current.startX)
    vp.scrollTop = dragRef.current.origScrollTop - (e.clientY - dragRef.current.startY)
  }

  const handlePointerUp = () => {
    dragRef.current.active = false
  }

  const resetFitWidth = () => {
    setFitMode('width')
    setZoom(1)
    if (viewportRef.current) {
      viewportRef.current.scrollTo({ left: 0, top: 0 })
    }
  }

  const resetFitContain = () => {
    setFitMode('contain')
    setZoom(1)
    if (viewportRef.current) {
      viewportRef.current.scrollTo({ left: 0, top: 0 })
    }
  }

  const focusNextWireStep = () => {
    const hint = !props.antiSpoilerLocked ? props.nextWireHint : null
    const vp = viewportRef.current
    if (!hint || !vp) return
    const a = anchorByKey.get(hint.fromKey)
    const b = anchorByKey.get(hint.toKey)
    if (!a || !b) return
    setFitMode('width')
    setZoom(1.15)
    requestAnimationFrame(() => {
      const el = viewportRef.current
      if (!el) return
      const mx = (a.x + b.x) / 2
      const my = (a.y + b.y) / 2
      const targetScale = computeSchematicSvgDimensions({
        containerWidth: el.clientWidth,
        containerHeight: el.clientHeight,
        viewBoxWidth: doc.viewBox[2],
        viewBoxHeight: doc.viewBox[3],
        fitMode: 'width',
        zoom: 1.15,
      }).scale
      el.scrollTo({
        left: Math.max(0, mx * targetScale - el.clientWidth * 0.5),
        top: Math.max(0, my * targetScale - el.clientHeight * 0.5),
        behavior: 'smooth',
      })
    })
  }

  const selectedWireObj = useMemo(
    () => (props.selectedWireId ? props.wires.find((w) => w.id === props.selectedWireId) ?? null : null),
    [props.selectedWireId, props.wires],
  )

  const modeHintText =
    props.activeInteractionMode === 'probe'
      ? '左键放红笔 · Shift+左键放黑笔（同步驱动 3D 表笔）'
      : props.activeInteractionMode === 'cutter'
        ? '点击已有导线断电拆除（与 3D 柜面实时同步）'
        : props.activeInteractionMode === 'fault'
          ? '点击器件或导线快速填入疑似故障目标'
          : canPan
            ? '点击两端子接线 · 点击导线选中/拆线 · 拖拽平移 · Ctrl+滚轮缩放'
            : '点击两端子接线 · 点击导线选中/拆线 · Ctrl+滚轮放大后可平移'

  if (!authored) {
    return (
      <div
        className={cn(
          'flex w-full items-center justify-center p-4',
          compact ? 'h-auto' : 'h-full',
        )}
        data-testid="interactive-schematic"
        data-lab-id={props.sceneId}
      >
        <Card className="max-w-xs border-dashed shadow-none">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-semibold">自由配电柜 · 自主拓扑设计</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-xs text-muted-foreground">
            <p className="leading-relaxed">
              自由配电柜无固定标准原理图模板。请先在右侧「装调」面板装配 DIN35 导轨器件，再直接在 3D 配电柜中点选端子接线。
            </p>
            <div className="mono flex items-center gap-2 text-xs font-semibold text-foreground">
              <span>已装器件 {mountedIdSet?.size ?? 0} 件</span>
              <span>·</span>
              <span>已接导线 {props.wires.length} 根</span>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'flex w-full flex-col overflow-clip bg-[var(--bp-bg)]',
        compact ? 'h-auto' : 'h-full',
      )}
      data-testid="interactive-schematic"
      data-lab-id={doc.labId}
    >
      {!compact && interactive && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-border bg-sidebar px-2 py-1">
          <div className="flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  onClick={() => setZoom((z) => clampZoom(z - 0.2))}
                  aria-label="缩小原理图"
                >
                  <Minus className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">缩小原理图</TooltipContent>
            </Tooltip>

            <Badge
              variant="secondary"
              className="mono h-6 min-w-12 justify-center px-1.5 text-xs"
              title="当前原理图实际渲染倍率"
              data-testid="schematic-effective-scale-badge"
            >
              {Math.round(svgMetrics.scale * 100)}%
            </Badge>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  onClick={() => setZoom((z) => clampZoom(z + 0.2))}
                  aria-label="放大原理图"
                >
                  <Plus className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">放大原理图</TooltipContent>
            </Tooltip>

            <Button
              type="button"
              variant={svgMetrics.effectiveFitMode === 'width' ? 'secondary' : 'outline'}
              size="xs"
              onClick={resetFitWidth}
              className="gap-1"
              title="1:1 可读字号缩放（可拖拽与滚轮查看局部端子）"
            >
              <MoveHorizontal className="size-3" />
              <span>1:1 可读</span>
            </Button>

            <Button
              type="button"
              variant={svgMetrics.effectiveFitMode === 'contain' ? 'secondary' : 'outline'}
              size="xs"
              onClick={resetFitContain}
              className="gap-1"
              title="整图适配总览（缩略浏览全图结构）"
            >
              <Maximize2 className="size-3" />
              <span>整图适配</span>
            </Button>

            {!props.antiSpoilerLocked && props.nextWireHint && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={focusNextWireStep}
                className="gap-1"
                title="自动放大并滚动定位到当前建议连线支路"
                data-testid="schematic-focus-step-btn"
              >
                <Crosshair className="size-3" />
                <span>聚焦当前两端</span>
              </Button>
            )}
          </div>

          <div className="flex items-center gap-1">
            {selectedWireObj && props.onRemoveWire && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="destructive"
                    size="xs"
                    onClick={() => props.onRemoveWire?.(selectedWireObj.id)}
                    className="gap-1"
                    data-testid="schematic-remove-selected-wire"
                  >
                    <Trash2 className="size-3" />
                    <span>拆线</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">断电拆除当前选中导线</TooltipContent>
              </Tooltip>
            )}
            {props.onToggleCurrentFlow && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant={props.showCurrentFlow ? 'default' : 'outline'}
                    size="xs"
                    onClick={props.onToggleCurrentFlow}
                    className="gap-1"
                  >
                    <Zap className="size-3" />
                    <span>电流</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">高亮实时带电回路</TooltipContent>
              </Tooltip>
            )}
            {!props.hidePopoutButton && props.onOpenPopout && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant={props.popoutOpen ? 'default' : 'outline'}
                    size="xs"
                    onClick={props.onOpenPopout}
                    className="gap-1"
                  >
                    <ExternalLink className="size-3" />
                    <span>独立窗</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">在独立窗口打开原理图（支持双屏对照）</TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>
      )}

      <div
        ref={viewportRef}
        data-schematic-can-pan={canPan ? '1' : '0'}
        className={cn(
          'relative min-h-0 flex-1',
          compact ? 'overflow-clip' : 'overflow-auto',
          canPan ? 'cursor-grab active:cursor-grabbing' : 'cursor-default',
        )}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div
          className={cn(
            compact
              ? 'w-full'
              : 'flex min-h-full min-w-full justify-center p-1',
            !compact &&
              (svgMetrics.renderedHeight > viewportSize.height - 8 ? 'items-start' : 'items-center'),
          )}
        >
          <svg
            className={cn(compact ? 'gb-schematic-svg h-[162px]' : 'block shrink-0')}
            viewBox={doc.viewBox.join(' ')}
            role="img"
            aria-label={doc.title}
            data-schematic-fit={compact ? 'compact' : svgMetrics.effectiveFitMode}
            data-schematic-scale={compact ? undefined : svgMetrics.scale.toFixed(3)}
            style={
              compact
                ? undefined
                : {
                    width: `${svgMetrics.renderedWidth}px`,
                    height: `${svgMetrics.renderedHeight}px`,
                  }
            }
          >
          <defs>
            <pattern id={`gb-grid-${doc.labId}`} width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="var(--bp-grid)" strokeWidth="0.6" />
            </pattern>
          </defs>

          <rect x="0" y="0" width="960" height="560" fill="var(--bp-bg)" />
          <rect x="0" y="0" width="960" height="560" fill={`url(#gb-grid-${doc.labId})`} />

          <rect
            x="24"
            y="18"
            width="912"
            height="524"
            fill="none"
            stroke="var(--bp-ink)"
            strokeWidth="1.4"
          />

          <rect
            x="24"
            y="18"
            width="912"
            height="22"
            fill="var(--bp-node)"
            stroke="var(--bp-ink)"
            strokeWidth="1"
          />
          {doc.columns.map((c, idx) => (
            <g key={c.col}>
              {idx > 0 && (
                <line x1={c.x} y1="18" x2={c.x} y2="40" stroke="var(--bp-divider)" strokeWidth="0.8" />
              )}
              <text x={c.x + c.width / 2} y="33" textAnchor="middle" className="gb-ruler-num">
                {c.col}
              </text>
            </g>
          ))}

          <text x="42" y="58" className="gb-section-hdr">
            主回路 · 380V~ 50Hz 三相动力线
          </text>
          <text x={doc.dividerX + 18} y="58" className="gb-section-hdr">
            控制回路 · 220V~ 逻辑联锁与保护
          </text>

          <line
            x1={doc.dividerX}
            y1="44"
            x2={doc.dividerX}
            y2="508"
            stroke="var(--bp-divider)"
            strokeWidth="1.2"
            strokeDasharray="6 4"
          />

          {(['L1', 'L2', 'L3'] as const).map((phase, idx) => {
            const by = doc.busbarY[idx]!
            const stroke =
              phase === 'L1'
                ? 'var(--phase-l1)'
                : phase === 'L2'
                  ? 'var(--phase-l2)'
                  : 'var(--phase-l3)'
            return (
              <g key={phase}>
                <line
                  x1="54"
                  y1={by}
                  x2={doc.dividerX - 24}
                  y2={by}
                  stroke={stroke}
                  strokeWidth={flowOn ? 2.5 : 2.0}
                />
                <text x="48" y={by + 3.5} textAnchor="end" className="gb-phase-lbl">
                  {phase}
                </text>
              </g>
            )
          })}

          <line
            x1={doc.dividerX + 20}
            y1={doc.neutralRailY}
            x2="914"
            y2={doc.neutralRailY}
            stroke="var(--phase-n)"
            strokeWidth="1.8"
          />
          <text x="920" y={doc.neutralRailY + 4} textAnchor="start" className="gb-phase-lbl">
            N
          </text>

          {doc.mechanicalLinks.map((lnk, idx) => {
            const t = idx % 2 === 0 ? 0.34 : 0.66
            const lx = lnk.x1 + (lnk.x2 - lnk.x1) * t
            const ly = lnk.y1 + (lnk.y2 - lnk.y1) * t + (idx % 2 === 0 ? -6 : 12)
            return (
              <g key={idx}>
                <line
                  x1={lnk.x1}
                  y1={lnk.y1}
                  x2={lnk.x2}
                  y2={lnk.y2}
                  stroke="var(--bp-divider)"
                  strokeWidth="1.1"
                  strokeDasharray="4 3"
                />
                {lnk.label && (
                  <g>
                    <rect
                      x={lx - 30}
                      y={ly - 9}
                      width="60"
                      height="12"
                      rx="2"
                      fill="var(--bp-bg)"
                      opacity="0.92"
                    />
                    <text x={lx} y={ly} textAnchor="middle" className="gb-link-lbl">
                      {lnk.label}
                    </text>
                  </g>
                )}
              </g>
            )
          })}

          {doc.wires.map((w) => {
            const ek = edgeKey(w.fromKey, w.toKey)
            const matched = wiredEdgeMap.get(ek)
            const boundWire = resolvedTemplateWireMap.get(w.refWireId)
            const equivalentConnected =
              Boolean(matched) || topologyEval.areTerminalsConnected(w.fromKey, w.toKey)
            const isGuided = nextHintEdge === ek
            const componentWires =
              !matched && equivalentConnected
                ? topologyEval.getValidWiresInComponent(w.fromKey)
                : []
            const isLoose = Boolean(
              matched
                ? !isWireFullyTightened(matched)
                : componentWires.some((cw) => !isWireFullyTightened(cw)),
            )
            const isWired = equivalentConnected || compact

            const wireTelemetry = boundWire ? props.simSnap?.wires[boundWire.id] : undefined
            const isEnergized =
              flowOn &&
              isWired &&
              !isLoose &&
              ((energizedNodeSet.has(w.fromKey) && energizedNodeSet.has(w.toKey)) ||
                Math.abs(wireTelemetry?.currentRmsA ?? 0) > 0.015)

            const baseWidth = w.circuitGroup === 'power' ? 2.2 : 1.5
            let stroke = wireColorToCss(w.color)
            let dashArray: string | undefined
            let strokeWidth = baseWidth
            let opacity = 1

            if (!isWired) {
              stroke = isGuided ? 'var(--bp-accent)' : 'var(--bp-unwired)'
              dashArray = isGuided ? '6 3' : '5 4'
              strokeWidth = isGuided ? baseWidth + 1.1 : baseWidth
              opacity = isGuided ? 1 : 0.72
            } else if (isLoose) {
              stroke = 'var(--bp-warn)'
              dashArray = '5 3'
              strokeWidth = baseWidth + 0.8
            } else if (isEnergized) {
              stroke = 'var(--bp-live)'
              strokeWidth = baseWidth + 0.7
            }

            const isSelected = Boolean(boundWire && props.selectedWireId === boundWire.id)
            const [mx, my] = midpointOfPolyline(w.points)
            const canInteractWire = interactive && !compact && Boolean(boundWire)
            return (
              <g
                key={w.refWireId}
                data-wire-edge={ek}
                data-wired={isWired ? '1' : '0'}
                data-wire-id={boundWire?.id}
              >
                {canInteractWire && boundWire && (
                  <polyline
                    points={pointsToSvgString(w.points)}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={12}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => props.onHoverWire?.(boundWire.id)}
                    onMouseLeave={() => props.onHoverWire?.(null)}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (props.activeInteractionMode === 'cutter' && props.onRemoveWire) {
                        props.onRemoveWire(boundWire.id)
                      } else {
                        props.onClickWire?.(boundWire.id)
                      }
                    }}
                  />
                )}
                {isSelected && (
                  <polyline
                    points={pointsToSvgString(w.points)}
                    fill="none"
                    stroke="var(--bp-warn)"
                    strokeWidth={strokeWidth + 4}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    opacity={0.35}
                    pointerEvents="none"
                  />
                )}
                <polyline
                  points={pointsToSvgString(w.points)}
                  fill="none"
                  stroke={isSelected ? 'var(--bp-warn)' : stroke}
                  strokeWidth={isSelected ? strokeWidth + 1.2 : strokeWidth}
                  strokeDasharray={dashArray}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  opacity={opacity}
                  pointerEvents="none"
                />
                {w.wireNumber && !compact && (
                  <g transform={`translate(${mx}, ${my})`}>
                    <rect
                      x="-8"
                      y="-6"
                      width="16"
                      height="12"
                      rx="2"
                      fill="var(--bp-bg)"
                      stroke="var(--bp-divider)"
                      strokeWidth="0.6"
                    />
                    <text x="0" y="3.5" textAnchor="middle" className="gb-wire-num">
                      {w.wireNumber}
                    </text>
                  </g>
                )}
                {isLoose && !compact && (
                  <circle cx={mx} cy={my} r="5" fill="var(--bp-warn)" stroke="var(--bp-bg)" strokeWidth="1.2" />
                )}
              </g>
            )
          })}

          {extraUserWires.map((w) => {
            const fk = terminalKey(w.fromComponentId, w.fromTerminalId)
            const tk = terminalKey(w.toComponentId, w.toTerminalId)
            const a = anchorByKey.get(fk)
            const z = anchorByKey.get(tk)
            if (!a || !z) return null
            const isSel = props.selectedWireId === w.id
            const isWrong = topologyEval.wrongWireIdSet.has(w.id) || wrongWireIdSet.has(w.id)
            const strokeColor = isSel
              ? 'var(--bp-warn)'
              : isWrong
                ? 'var(--signal-err)'
                : wireColorToCss(w.color)
            return (
              <g key={`extra_${w.id}`} data-wire-id={w.id} data-extra-wire="1">
                {interactive && !compact && (
                  <line
                    x1={a.x}
                    y1={a.y}
                    x2={z.x}
                    y2={z.y}
                    stroke="transparent"
                    strokeWidth="12"
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => props.onHoverWire?.(w.id)}
                    onMouseLeave={() => props.onHoverWire?.(null)}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (props.activeInteractionMode === 'cutter' && props.onRemoveWire) {
                        props.onRemoveWire(w.id)
                      } else {
                        props.onClickWire?.(w.id)
                      }
                    }}
                  />
                )}
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={z.x}
                  y2={z.y}
                  stroke={strokeColor}
                  strokeWidth={isSel ? '3.4' : isWrong ? '2.4' : '2.0'}
                  strokeDasharray={isWrong ? '6 3' : '4 2'}
                  pointerEvents="none"
                />
              </g>
            )
          })}

          {doc.symbols.map((sym) => {
            const ctx = buildSymbolContext(sym, props.simSnap, props.highlightedComponentId, flowOn)
            return (
              <g
                key={sym.id}
                className="gb-symbol-hit"
                data-symbol-component={sym.componentId}
                onMouseEnter={interactive ? () => props.onHoverDevice?.(sym.componentId) : undefined}
                onMouseLeave={interactive ? () => props.onHoverDevice?.(null) : undefined}
                onClick={interactive ? () => props.onFocusDevice?.(sym.componentId) : undefined}
                style={interactive ? { cursor: 'pointer' } : undefined}
              >
                {renderSymbol(sym, ctx)}
              </g>
            )
          })}

          {/* Visual-only anchor layer (dots, rings, terminal numbers & probe badges — NEVER intercepts pointer hits) */}
          <g data-layer="terminal-visuals" pointerEvents="none">
            {doc.anchors.map((a) => {
              const isMounted = mountedIdSet ? mountedIdSet.has(a.componentId) : true
              const isStart = props.wiringStartKey === a.key
              const isHovered = props.hoveredTerminalKey === a.key
              const isGuidedEndpoint =
                !props.antiSpoilerLocked &&
                props.nextWireHint &&
                (props.nextWireHint.fromKey === a.key || props.nextWireHint.toKey === a.key)
              const isRedProbe = props.dmmRedKey === a.key
              const isBlackProbe = props.dmmBlackKey === a.key

              return (
                <g
                  key={`vis-${a.key}`}
                  transform={`translate(${a.x}, ${a.y})`}
                  opacity={isMounted ? 1 : 0.35}
                >
                  {(isStart || isGuidedEndpoint || isHovered) && !compact && (
                    <circle
                      r={isStart ? 8.5 : 7.5}
                      fill="none"
                      stroke={isStart ? 'var(--bp-warn)' : 'var(--bp-accent)'}
                      strokeWidth="2"
                    />
                  )}

                  <circle
                    r={compact ? 2.1 : isStart || isHovered ? 4 : 3}
                    fill={
                      isStart
                        ? 'var(--bp-warn)'
                        : isRedProbe
                          ? 'var(--signal-err)'
                          : isBlackProbe
                            ? 'var(--bp-ink)'
                            : isGuidedEndpoint
                              ? 'var(--bp-accent)'
                              : 'var(--bp-bg)'
                    }
                    stroke={isStart ? 'var(--bp-warn)' : 'var(--bp-ink)'}
                    strokeWidth="1.2"
                  />

                  {!compact && a.label && (
                    <text
                      x={a.labelDx ?? 8}
                      y={a.labelDy ?? 3}
                      textAnchor={(a.labelDx ?? 8) < 0 ? 'end' : 'start'}
                      className="gb-term-num pointer-events-none select-none"
                      pointerEvents="none"
                    >
                      {a.label}
                    </text>
                  )}

                  {isRedProbe && !compact && (
                    <g transform="translate(8, -10)">
                      <rect x="0" y="-7" width="16" height="12" rx="2" fill="var(--signal-err)" />
                      <text
                        x="8"
                        y="2"
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize="8"
                        fontWeight="700"
                        className="pointer-events-none select-none"
                      >
                        红+
                      </text>
                    </g>
                  )}
                  {isBlackProbe && !compact && (
                    <g transform="translate(-24, -10)">
                      <rect x="0" y="-7" width="16" height="12" rx="2" fill="var(--bp-ink)" />
                      <text
                        x="8"
                        y="2"
                        textAnchor="middle"
                        fill="var(--bp-bg)"
                        fontSize="8"
                        fontWeight="700"
                        className="pointer-events-none select-none"
                      >
                        黑-
                      </text>
                    </g>
                  )}
                </g>
              )
            })}
          </g>

          {/* Bottom Title Block (GB/T 4728 Standard Title Strip) */}
          <rect
            x="24"
            y="508"
            width="912"
            height="34"
            fill="var(--bp-node)"
            stroke="var(--bp-ink)"
            strokeWidth="1"
          />
          <text x="36" y="528" className="gb-titleblock-code">
            {doc.labId}
          </text>
          <text x="98" y="528" className="gb-titleblock-title">
            {doc.title}
          </text>
          <text
            x={compact ? 924 : 822}
            y="528"
            textAnchor="end"
            className="gb-titleblock-sub"
          >
            {doc.subtitle}
          </text>
          {!compact && (
            <text x="924" y="528" textAnchor="end" className="gb-titleblock-code">
              已接 {matchedCount}/{doc.wires.length} 线
            </text>
          )}

          {/* Topmost dedicated terminal hitbox layer (disjoint circles, strictly above wires/symbols/labels) */}
          <g data-layer="terminal-hitboxes">
            {doc.anchors.map((a) => {
              const isMounted = mountedIdSet ? mountedIdSet.has(a.componentId) : true
              const canClickAnchor = interactive && isMounted
              const hitR = anchorHitRadiusByKey.get(a.key) ?? (compact ? 4.5 : 8)
              return (
                <circle
                  key={a.key}
                  data-terminal={a.key}
                  data-mounted={isMounted ? '1' : '0'}
                  cx={a.x}
                  cy={a.y}
                  r={hitR}
                  fill="transparent"
                  onMouseEnter={
                    canClickAnchor
                      ? () => {
                          props.onHoverTerminal?.(a.key)
                          props.onHoverDevice?.(a.componentId)
                        }
                      : undefined
                  }
                  onMouseLeave={
                    canClickAnchor
                      ? () => {
                          props.onHoverTerminal?.(null)
                          props.onHoverDevice?.(null)
                        }
                      : undefined
                  }
                  onClick={
                    canClickAnchor
                      ? (e) => {
                          e.stopPropagation()
                          props.onClickTerminal?.(a.componentId, a.terminalId, e.shiftKey)
                        }
                      : undefined
                  }
                  style={canClickAnchor ? { cursor: 'pointer' } : { cursor: 'not-allowed' }}
                />
              )
            })}
          </g>
          </svg>
        </div>
      </div>

      {!compact && interactive && offSchematicWires.length > 0 && (
        <div
          className="flex shrink-0 flex-wrap items-center gap-1 border-t border-border bg-muted/40 px-2.5 py-1 text-xs"
          data-testid="schematic-offdoc-wires"
        >
          <span className="shrink-0 font-medium text-muted-foreground">
            端子排 / 附加转接线 ({offSchematicWires.length})
          </span>
          {offSchematicWires.map((w) => {
            const isSel = props.selectedWireId === w.id
            const isWrong = topologyEval.wrongWireIdSet.has(w.id) || wrongWireIdSet.has(w.id)
            return (
              <Button
                key={w.id}
                type="button"
                size="xs"
                variant={isSel ? 'secondary' : 'outline'}
                className={cn(
                  'mono h-5 px-1.5 text-xs',
                  isWrong && 'border-destructive/60 text-destructive',
                )}
                data-offdoc-wire-id={w.id}
                onMouseEnter={() => props.onHoverWire?.(w.id)}
                onMouseLeave={() => props.onHoverWire?.(null)}
                onClick={() => {
                  if (props.activeInteractionMode === 'cutter' && props.onRemoveWire) {
                    props.onRemoveWire(w.id)
                  } else {
                    props.onClickWire?.(w.id)
                  }
                }}
              >
                {`${w.fromComponentId.toUpperCase()}:${w.fromTerminalId}→${w.toComponentId.toUpperCase()}:${w.toTerminalId}`}
              </Button>
            )
          })}
        </div>
      )}

      {!compact && interactive && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-sidebar px-2.5 py-1 text-xs text-muted-foreground">
          <span className="truncate">{modeHintText}</span>
          <span className="mono tabular shrink-0 text-foreground">
            {matchedCount}/{doc.wires.length}
          </span>
        </div>
      )}
    </div>
  )
}
