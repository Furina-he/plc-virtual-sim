import { useMemo } from 'react'
import {
  isWireEndpointTightened,
  isWireFullyTightened,
  type BenchMeterId,
  type ConstructionMode,
  type DmmBlackJack,
  type DmmRedJack,
  type PlcProject,
  type WireColor,
  type WireInstance,
} from '@plc-sim/core'
import type { MultimeterMode, MultimeterReading } from '@plc-sim/circuit-solver'
import type {
  KeyboardFocusItem,
  NearbyTerminalBadge,
  ProjectedAutomationTagAnchor,
  ProjectedGuideWireHint,
  TerminalHoverInfo,
  WireHoverInfo,
} from '@plc-sim/scene-3d'
import {
  BookOpen,
  Code2,
  Cpu,
  Crosshair,
  Gauge,
  Layers,
  Maximize2,
  Minimize2,
  Move,
  Network,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Sliders,
  Sparkles,
  Tag,
  Trash2,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { GuidedNextWireHint } from '@/guidance/guidance-engine'
import { resolvePediaIdForCatalogId } from '@/labs/lab-layouts'
import { cn } from '@/lib/utils'
import { useSimTelemetryStore } from '@/store/sim-telemetry-store'
import type { ActiveWorkbenchTool, WorkbenchDrawerTab } from '@/store/workbench-store'
import type { SerializedCircuitSnapshot } from '@/worker/sim-protocol'
import {
  BenchInstrumentOverlayCard,
  type ClampHoldSnapshot,
  type DmmHoldSnapshot,
  type DmmRelReference,
  type TachoHoldSnapshot,
} from './BenchInstrumentOverlayCard'
import { layoutNonOverlappingIoTags } from './io-tag-layout'
import { QuickTargetWiringDock } from './QuickTargetWiringDock'
import type { CameraPresetId } from './WorkbenchBottomBar'

export type StageContextMenuState =
  | { readonly kind: 'device'; readonly componentId: string; readonly x: number; readonly y: number }
  | { readonly kind: 'wire'; readonly wireId: string; readonly x: number; readonly y: number }

export interface Resolved3dIoTag {
  readonly key: string
  readonly portId: string
  readonly label: string
  readonly address: string
  readonly direction: 'DI' | 'DO' | 'AI' | 'AO'
  readonly active: boolean
  readonly forced: boolean
  readonly analogText?: string
  readonly signalTone?: 'red' | 'amber' | 'green' | 'off'
  readonly hideAddress?: boolean
  readonly customTooltip?: string
  readonly screenX: number
  readonly screenY: number
}

export interface ClickRipplePoint {
  readonly id: number
  readonly x: number
  readonly y: number
}

export interface WorkbenchStageOverlaysProps {
  readonly activeProject: PlcProject
  readonly isAutomationScene: boolean
  readonly isSoftIoAutomationMode: boolean
  readonly leftDockOpen: boolean
  readonly bottomDockOpen: boolean
  readonly drawerOpen: boolean
  readonly drawerTab: WorkbenchDrawerTab
  readonly activeTool: ActiveWorkbenchTool
  readonly webglReady: boolean
  readonly stageBounds: { readonly width: number; readonly height: number }
  readonly cameraMode: 'fps' | 'focus'
  readonly activeCameraPreset: CameraPresetId
  readonly showCurrentFlow: boolean
  readonly ductCoversOpen?: boolean
  readonly show3dIoTags: boolean
  readonly show3dControlHint?: boolean
  readonly layoutArrangeMode?: boolean
  readonly audioMuted?: boolean
  readonly isDraggingWire?: boolean
  readonly quickTargetAutoOpen?: boolean
  readonly needsStrictWirePrep?: boolean
  readonly onOneClickWirePrep?: () => void
  readonly onOneClickPrepAndSelectTarget?: (componentId: string, terminalId: string) => void
  readonly projectedGuideHint?: ProjectedGuideWireHint | null
  readonly unpreparedWirePrompt?: {
    readonly fromCompId: string
    readonly fromTermId: string
    readonly toCompId: string
    readonly toTermId: string
    readonly toLabel: string
    readonly screenX: number
    readonly screenY: number
  } | null
  readonly onConfirmUnpreparedPrepAndWire?: () => void
  readonly onDismissUnpreparedWirePrompt?: () => void
  readonly miniStepBadge: string
  readonly miniStepTitle: string
  /** Always-visible PLC program source indicator alongside the 3D automation viewport (Item #2). */
  readonly plcProgramSourcePill?: {
    readonly label: string
    readonly tone: 'ok' | 'warn' | 'idle'
    readonly tooltip: string
  } | null
  readonly hoverTerm: TerminalHoverInfo | null
  readonly hoverWire?: WireHoverInfo | null
  readonly nearbyTerminals?: readonly NearbyTerminalBadge[]
  readonly resolved3dIoTags?: readonly Resolved3dIoTag[]
  readonly projectedAutoTags?: readonly ProjectedAutomationTagAnchor[]
  readonly tuningDeviceId: string | null
  readonly tuningAnchor?: { readonly screenX: number; readonly screenY: number } | null
  readonly stageContextMenu?: StageContextMenuState | null
  readonly simSnap?: SerializedCircuitSnapshot | null
  readonly ripples: readonly ClickRipplePoint[]
  readonly wireStartTerm: {
    readonly componentId: string
    readonly terminalId: string
    readonly label: string
  } | null
  readonly terminals: readonly KeyboardFocusItem[]
  readonly focusedAnchor?: KeyboardFocusItem | null
  readonly wires?: readonly WireInstance[]
  readonly constructionMode?: ConstructionMode
  readonly activeBenchMeter?: BenchMeterId | null
  readonly benchCardCollapsed?: boolean
  readonly benchZoomModalOpen?: boolean
  readonly meterRange?: MultimeterMode
  readonly meterReading?: MultimeterReading | null
  readonly dmmRedJack?: DmmRedJack
  readonly dmmBlackJack?: DmmBlackJack
  readonly redProbeKey?: string | null
  readonly blackProbeKey?: string | null
  readonly probePinned?: boolean
  readonly clampWireId?: string
  readonly tachoMotorId?: string
  readonly isTroubleshootingMode?: boolean
  readonly dmmHold?: DmmHoldSnapshot | null
  readonly dmmRelRef?: DmmRelReference | null
  readonly clampHold?: ClampHoldSnapshot | null
  readonly clampRelRef?: number | null
  readonly tachoHold?: TachoHoldSnapshot | null
  readonly wireCountByTerminal: ReadonlyMap<string, number>
  readonly continuousWiring: boolean
  readonly showGuidedSuggestion: boolean
  readonly nextWireHint: GuidedNextWireHint | null
  readonly selectedWireObj: WireInstance | null
  readonly rewireMode: { readonly wireId: string; readonly end: 'from' | 'to' } | null
  readonly tubeEditDraft: string
  readonly onOpenLeftDock: () => void
  readonly onOpenRightDock: () => void
  readonly onToggleBottomDock: () => void
  readonly onSelectCameraPreset: (preset: CameraPresetId) => void
  readonly onResetCameraView: () => void
  readonly onToggleCurrentFlow: () => void
  readonly onToggleLayoutArrangeMode?: () => void
  readonly onToggleAudioMuted?: () => void
  readonly onToggleQuickTargetAutoOpen?: () => void
  readonly onToggleBenchMeterCard?: () => void
  readonly onSwitchBenchMeter?: (meterId: BenchMeterId) => void
  readonly onToggleBenchCardCollapsed?: () => void
  readonly onSetBenchZoomModalOpen?: (open: boolean) => void
  readonly onCloseBenchMeterCard?: () => void
  readonly onFocus3dMeter?: (meterId: BenchMeterId) => void
  readonly onReturnProbesToHolster?: () => void
  readonly onPowerOffAll?: () => void
  readonly onSetMeterRange?: (range: MultimeterMode) => void
  readonly onSetDmmJacks?: (patch: { redJack?: DmmRedJack; blackJack?: DmmBlackJack }) => void
  readonly onSetRedProbe?: (key: string | null) => void
  readonly onSetBlackProbe?: (key: string | null) => void
  readonly onToggleProbePinned?: () => void
  readonly onToggleDmmHold?: () => void
  readonly onToggleDmmRel?: () => void
  readonly onManualLogDmm?: () => void
  readonly onToggleClampHold?: () => void
  readonly onToggleClampRel?: () => void
  readonly onToggleTachoHold?: () => void
  readonly onResetMultimeterFuse?: () => void
  readonly onSelectClampWire?: (wireId: string) => void
  readonly onSelectTachoMotor?: (motorId: string) => void
  readonly onCloseContextMenu?: () => void
  readonly onFocusComponent?: (componentId: string) => void
  readonly onOpenTuningForComponent?: (componentId: string) => void
  readonly onOpenPediaForComponent?: (pediaId: string) => void
  readonly onRemoveComponent?: (componentId: string) => void
  readonly onResetWireBend?: (wireId: string) => void
  readonly onSelectWire?: (wireId: string) => void
  readonly onToggle3dIoTags: () => void
  readonly onToggle3dIoTagForce: (
    portId: string,
    label: string,
    address: string,
    dir: 'DI' | 'DO',
    forced: boolean,
    currentVal: boolean,
  ) => void
  readonly onToggle3dIoAnalogForce?: (
    portId: string,
    label: string,
    address: string,
    dir: 'AI' | 'AO',
    forced: boolean,
  ) => void
  readonly onCloseTuning: () => void
  readonly onSetTimerConfig: (
    id: string,
    patch: Partial<{ mode: 'ON_DELAY' | 'OFF_DELAY'; delaySeconds: number }>,
  ) => void
  readonly onSetThermalConfig: (
    id: string,
    patch: Partial<{ ratedCurrentAmps: number; resetMode: 'H' | 'A' }>,
  ) => void
  readonly onTriggerThermalTest: (id: string) => void
  readonly onResetThermalRelay: (id: string) => void
  readonly onSetVfdPu: (
    id: string,
    cmd: Partial<{ run: boolean; reverse: boolean; freqHz: number }>,
  ) => void
  readonly onToggleContinuousWiring: () => void
  readonly onHoverQuickTarget: (terminalKeyOrNull: string | null) => void
  readonly onSelectQuickTarget: (componentId: string, terminalId: string) => void
  readonly onCancelWireStart: () => void
  readonly onSetRewireMode: (mode: { wireId: string; end: 'from' | 'to' } | null) => void
  readonly onChangeTubeDraft: (val: string) => void
  readonly onUpdateSelectedWire: (
    wireId: string,
    patch: Partial<
      Pick<
        WireInstance,
        | 'color'
        | 'labelTube'
        | 'screwTightened'
        | 'fromScrewTightened'
        | 'toScrewTightened'
      >
    >,
  ) => void
  readonly onRemoveSelectedWire: (wireId: string) => void
  readonly onCloseSelectedWire: () => void
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

function Stage3dIoTagsOverlay(props: {
  readonly sceneId: string
  readonly projectedAutoTags: readonly ProjectedAutomationTagAnchor[]
  readonly resolved3dIoTagsProp?: readonly Resolved3dIoTag[]
  readonly simSnapProp?: SerializedCircuitSnapshot | null
  readonly showAddresses?: boolean
  readonly maxX: number
  readonly maxY: number
  readonly reserveTopLeftCapsule?: boolean
  readonly onToggle3dIoTagForce: WorkbenchStageOverlaysProps['onToggle3dIoTagForce']
  readonly onToggle3dIoAnalogForce?: WorkbenchStageOverlaysProps['onToggle3dIoAnalogForce']
}) {
  const showAddresses = props.showAddresses ?? true
  const needsStoreAuto =
    props.resolved3dIoTagsProp === undefined && props.simSnapProp === undefined
  const storeAuto = useSimTelemetryStore((s) => (needsStoreAuto ? (s.uiSnapshot?.automation ?? null) : null))
  const auto = props.simSnapProp !== undefined ? props.simSnapProp?.automation ?? null : storeAuto

  const allTags: readonly Resolved3dIoTag[] = useMemo(() => {
    if (props.resolved3dIoTagsProp !== undefined) return props.resolved3dIoTagsProp
    if (!auto) return []
    const visibleAnchors = props.projectedAutoTags.filter((a) => a.visible)
    if (visibleAnchors.length === 0) return []
    const addrMap = new Map(auto.ioMappings.map((m) => [m.portId, m.plcAddress]))
    const usedPortIds = new Set<string>()
    const results: Resolved3dIoTag[] = []

    for (const anchor of visibleAnchors) {
      if (results.length >= 10) break

      // A-03 Traffic Light poles: ALWAYS report the honest current lamp state (`东西红`/`东西黄`/`东西绿`)
      // AND preserve any forced output address on this pole so a forced-OFF lamp (e.g. Q0.2) can always
      // be seen and released directly from the buoy without silently switching to another address.
      if (auto.sceneId === 'A-03' && (anchor.key === 'ew_green' || anchor.key === 'ns_green')) {
        const prefix = anchor.key === 'ew_green' ? 'ew' : 'ns'
        const dirText = prefix === 'ew' ? '东西' : '南北'
        const redPortId = `${prefix}_red`
        const yellowPortId = `${prefix}_yellow`
        const greenPortId = `${prefix}_green`
        const redOn = Boolean(auto.doPortValues[redPortId])
        const yellowOn = Boolean(auto.doPortValues[yellowPortId])
        const greenOn = Boolean(auto.doPortValues[greenPortId])
        const livePortId = redOn
          ? redPortId
          : yellowOn
            ? yellowPortId
            : greenOn
              ? greenPortId
              : redPortId
        const liveStateLabel = redOn
          ? `${dirText}红`
          : yellowOn
            ? `${dirText}黄`
            : greenOn
              ? `${dirText}绿`
              : `${dirText}灭`
        const forcedPortIds = [redPortId, yellowPortId, greenPortId].filter((pid) =>
          Boolean(auto.forceDoPorts[pid]?.enabled),
        )
        const targetPortId = forcedPortIds[0] ?? livePortId
        const isForced = forcedPortIds.length > 0
        const targetColorText =
          targetPortId === redPortId
            ? `${dirText}红`
            : targetPortId === yellowPortId
              ? `${dirText}黄`
              : `${dirText}绿`
        const targetActive = Boolean(auto.doPortValues[targetPortId])
        const displayStateLabel = isForced ? targetColorText : liveStateLabel
        const signalTone: 'red' | 'amber' | 'green' | 'off' = isForced
          ? targetActive
            ? targetPortId === redPortId
              ? 'red'
              : targetPortId === yellowPortId
                ? 'amber'
                : 'green'
            : 'off'
          : redOn
            ? 'red'
            : yellowOn
              ? 'amber'
              : greenOn
                ? 'green'
                : 'off'
        const rAddr = addrMap.get(redPortId) ?? redPortId
        const yAddr = addrMap.get(yellowPortId) ?? yellowPortId
        const gAddr = addrMap.get(greenPortId) ?? greenPortId
        const targetAddr = addrMap.get(targetPortId) ?? targetPortId
        const forcedSummary = forcedPortIds
          .map((pid) => addrMap.get(pid) ?? pid)
          .join(' / ')
        usedPortIds.add(targetPortId)
        results.push({
          key: `${anchor.key}:${prefix}_state`,
          portId: targetPortId,
          label: showAddresses || isForced ? targetAddr : '',
          address: displayStateLabel,
          direction: 'DO',
          active: isForced ? targetActive : redOn || yellowOn || greenOn,
          forced: isForced,
          signalTone,
          hideAddress: !showAddresses && !isForced,
          customTooltip: isForced
            ? `${dirText}向当前灯态：${liveStateLabel}；已在线强制 ${forcedSummary}（红 ${rAddr} · 黄 ${yAddr} · 绿 ${gAddr}）— 单击解除 ${targetAddr} 强制`
            : `${dirText}向灯态：${liveStateLabel}（红 ${rAddr} · 黄 ${yAddr} · 绿 ${gAddr}）— 单击切换 ${targetAddr} 在线强制`,
          screenX: anchor.screenX,
          screenY: anchor.screenY,
        })
        continue
      }

      if (!showAddresses) continue

      const matched = auto.ports.find(
        (p) => !usedPortIds.has(p.portId) && p.portId === anchor.key,
      )
      if (!matched) continue
      usedPortIds.add(matched.portId)

      const isDig = matched.direction === 'DI' || matched.direction === 'DO'
      const active =
        matched.direction === 'DI'
          ? Boolean(auto.diPortValues[matched.portId])
          : matched.direction === 'DO'
            ? Boolean(auto.doPortValues[matched.portId])
            : (matched.direction === 'AI'
                ? (auto.aiPortRaw[matched.portId] ?? 0)
                : (auto.aoPortRaw[matched.portId] ?? 0)) > 0
      const forceDig =
        matched.direction === 'DI'
          ? auto.forceDiPorts[matched.portId]
          : matched.direction === 'DO'
            ? auto.forceDoPorts[matched.portId]
            : undefined
      const forceAnalog =
        matched.direction === 'AI' || matched.direction === 'AO'
          ? auto.forceAnalogPorts[matched.portId]
          : undefined
      const analogRaw =
        matched.direction === 'AI'
          ? (auto.aiPortRaw[matched.portId] ?? 0)
          : matched.direction === 'AO'
            ? (auto.aoPortRaw[matched.portId] ?? 0)
            : 0
      results.push({
        key: `${anchor.key}:${matched.portId}`,
        portId: matched.portId,
        label: matched.label,
        address: addrMap.get(matched.portId) || matched.label,
        direction: matched.direction,
        active,
        forced: isDig ? Boolean(forceDig?.enabled) : Boolean(forceAnalog?.enabled),
        analogText: isDig ? undefined : `${analogRaw}`,
        screenX: anchor.screenX,
        screenY: anchor.screenY,
      })
    }
    return results
  }, [props.resolved3dIoTagsProp, auto, props.projectedAutoTags, showAddresses])

  const tags = useMemo(() => {
    if (props.sceneId !== 'A-19') return allTags
    const floor = `hl_floor_${auto?.sceneSnapshot.metrics.elevatorFloor ?? 1}`
    return allTags.filter((tag) => tag.forced || tag.active || tag.portId === floor ||
      tag.portId === 'sq_door_open' || (props.maxY >= 180 && tag.portId.startsWith('hl_dir_')) || props.maxY >= 300)
  }, [allTags, props.sceneId, props.maxY, auto?.sceneSnapshot.metrics.elevatorFloor])

  const placed = useMemo(() => {
    const exclusions = []
    if (props.reserveTopLeftCapsule) {
      exclusions.push({ x: 0, y: 0, width: Math.min(310, Math.round(props.maxX * 0.42)), height: 42 })
    }
    if (props.maxY < 110) exclusions.push({ x: props.maxX - 178, y: 0, width: 178, height: 42 })
    if (props.maxX >= 500 && ['A-04', 'A-07', 'A-08', 'A-11', 'A-12', 'A-13', 'A-14', 'A-15', 'A-17', 'A-18', 'A-19', 'A-20'].includes(props.sceneId)) {
      const anchors = allTags.filter((tag) => !/^(?:btn|sel)_/.test(tag.portId)).map((tag) => tag.screenX)
      if (anchors.length) {
        const margin = Math.min(72, Math.max(24, props.maxY * 0.12))
        const left = Math.min(...anchors) - margin
        const right = Math.max(...anchors) + margin
        exclusions.push({ x: left, y: 0, width: right - left, height: props.maxY })
      }
    }
    return layoutNonOverlappingIoTags(
      tags.map((tag) => ({ ...tag, anchorX: tag.screenX, anchorY: tag.screenY })),
      { width: props.maxX, height: props.maxY, exclusions },
    )
  }, [tags, allTags, props.sceneId, props.maxX, props.maxY, props.reserveTopLeftCapsule])

  if (tags.length === 0) return null

  const placedByKey = new Map(placed.map((p) => [p.key, p]))
  const hasAnyLeader = placed.some((p) => p.showLeader)

  return (
    <div
      className="pointer-events-none absolute inset-0 z-10 overflow-clip"
      aria-label="3D 设备 I/O 悬浮标签"
      data-testid="stage-3d-io-tags"
      data-compact-mode={placed[0]?.compact ? 'true' : 'false'}
    >
      {hasAnyLeader && (
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          aria-hidden="true"
        >
          {tags.map((tag) => {
            const pos = placedByKey.get(tag.key)
            if (!pos || !pos.showLeader) return null
            const strokeColor = tag.forced
              ? 'var(--signal-warn)'
              : tag.active
                ? 'var(--signal-ok)'
                : 'var(--muted-foreground)'
            return (
              <g key={`leader-${tag.key}`} opacity={tag.active || tag.forced ? 0.72 : 0.45}>
                <line
                  x1={pos.anchorX}
                  y1={pos.anchorY}
                  x2={pos.leaderEndX}
                  y2={pos.leaderEndY}
                  stroke={strokeColor}
                  strokeWidth={1.1}
                  strokeDasharray="2.5 2"
                />
                <circle cx={pos.anchorX} cy={pos.anchorY} r={2.5} fill={strokeColor} />
              </g>
            )
          })}
        </svg>
      )}
      {tags.map((tag) => {
        const pos = placedByKey.get(tag.key)
        const leftPx = pos ? pos.x : clamp(Math.round(tag.screenX), 72, Math.max(72, props.maxX - 72))
        const topPx = pos ? pos.y : clamp(Math.round(tag.screenY), 16, Math.max(16, props.maxY - 16))
        const isCompact = pos?.compact ?? false
        const displayLabel = isCompact ? pos?.shortLabel ?? '' : tag.label
        return (
          <Tooltip key={tag.key}>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="xs"
                variant="secondary"
                data-testid={`io-tag-${tag.portId}`}
                data-collapsed-label={pos?.collapsedLabel ? 'true' : 'false'}
                aria-label={tag.label ? `${tag.address} ${tag.label}` : tag.address}
                style={{ left: `${leftPx}px`, top: `${topPx}px` }}
                className={cn(
                  'mono pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 rounded-sm border text-xs shadow-sm transition-colors',
                  isCompact ? 'h-[22px] gap-1 px-1.5' : 'h-6 gap-1.5 px-2',
                  tag.forced
                    ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-[var(--signal-warn-text)]'
                    : tag.signalTone === 'red'
                      ? 'border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] text-[var(--signal-err-text)]'
                      : tag.signalTone === 'amber'
                        ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-[var(--signal-warn-text)]'
                        : tag.active
                          ? 'border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)] text-[var(--signal-ok-text)]'
                          : 'border-border bg-card/95 text-foreground',
                )}
                onClick={() => {
                  if (tag.direction === 'DI' || tag.direction === 'DO') {
                    props.onToggle3dIoTagForce(
                      tag.portId,
                      tag.label,
                      tag.address,
                      tag.direction,
                      tag.forced,
                      tag.active,
                    )
                  } else if (props.onToggle3dIoAnalogForce) {
                    props.onToggle3dIoAnalogForce(
                      tag.portId,
                      tag.label,
                      tag.address,
                      tag.direction,
                      tag.forced,
                    )
                  }
                }}
              >
                <span
                  className={cn(
                    'size-2 shrink-0 rounded-full',
                    tag.signalTone === 'red'
                      ? 'bg-[var(--signal-err)]'
                      : tag.signalTone === 'amber'
                        ? 'bg-[var(--signal-warn)]'
                        : tag.active
                          ? 'bg-[var(--signal-ok)]'
                          : 'bg-muted-foreground/50',
                  )}
                />
                <span className={cn('shrink-0 font-bold', tag.signalTone && 'font-sans')}>
                  {tag.address}
                </span>
                {displayLabel && (
                  <span
                    className={cn(
                      'whitespace-nowrap font-normal',
                      tag.signalTone ? 'mono opacity-80' : 'font-sans',
                    )}
                  >
                    {displayLabel}
                  </span>
                )}
                {tag.analogText && <span className="font-semibold">{tag.analogText}</span>}
                {tag.forced && (
                  <Badge variant="outline" className="h-4 px-1 text-xs">
                    强
                  </Badge>
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
              {tag.customTooltip
                ? tag.customTooltip
                : tag.direction === 'DI' || tag.direction === 'DO'
                  ? `${tag.address} · ${tag.label} — 单击切换在线强制`
                  : props.onToggle3dIoAnalogForce
                    ? `${tag.address} · ${tag.label} = ${tag.analogText} — 单击切换模拟量在线强制 (50% 测试值)`
                    : `${tag.address} · ${tag.label} = ${tag.analogText}`}
            </TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}

function StageInPlaceTuningPopover(props: {
  readonly tuningDeviceId: string
  readonly anchor?: { readonly screenX: number; readonly screenY: number } | null
  readonly maxX: number
  readonly maxY: number
  readonly activeProject: PlcProject
  readonly simSnapProp?: SerializedCircuitSnapshot | null
  readonly onCloseTuning: () => void
  readonly onSetTimerConfig: WorkbenchStageOverlaysProps['onSetTimerConfig']
  readonly onSetThermalConfig: WorkbenchStageOverlaysProps['onSetThermalConfig']
  readonly onTriggerThermalTest: WorkbenchStageOverlaysProps['onTriggerThermalTest']
  readonly onResetThermalRelay: WorkbenchStageOverlaysProps['onResetThermalRelay']
  readonly onSetVfdPu: WorkbenchStageOverlaysProps['onSetVfdPu']
}) {
  const storeSnap = useSimTelemetryStore((s) =>
    props.simSnapProp === undefined ? s.uiSnapshot : null,
  )
  const simSnap = props.simSnapProp !== undefined ? props.simSnapProp : storeSnap
  const tuningTimer = simSnap?.timers[props.tuningDeviceId]
  const tuningThermal = simSnap?.thermalRelays[props.tuningDeviceId]
  const tuningVfd = simSnap?.vfds[props.tuningDeviceId]

  if (!tuningTimer && !tuningThermal && !tuningVfd) return null

  const anchoredStyle = props.anchor
    ? {
        left: `${clamp(Math.round(props.anchor.screenX + 24), 12, Math.max(12, props.maxX - 272))}px`,
        top: `${clamp(Math.round(props.anchor.screenY - 24), 48, Math.max(48, props.maxY - 220))}px`,
      }
    : undefined

  const handlePopoverWheel = (evt: React.WheelEvent<HTMLDivElement>): void => {
    evt.stopPropagation()
    evt.preventDefault()
    const stepDir = evt.deltaY < 0 ? 1 : -1
    if (tuningTimer) {
      const next = clamp(Math.round((tuningTimer.delaySeconds + stepDir * 0.5) * 10) / 10, 0.5, 15)
      props.onSetTimerConfig(tuningTimer.id, { delaySeconds: next })
    } else if (tuningThermal) {
      const next = clamp(Math.round((tuningThermal.ratedCurrentAmps + stepDir * 0.5) * 10) / 10, 1.0, 20.0)
      props.onSetThermalConfig(tuningThermal.id, { ratedCurrentAmps: next })
    } else if (tuningVfd) {
      const baseFreq = tuningVfd.puFreqHz ?? tuningVfd.outputFreqHz
      const next = clamp(Math.round(baseFreq + stepDir), 0, 50)
      props.onSetVfdPu(tuningVfd.id, { freqHz: next })
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96, y: -6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96, y: -6 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      style={anchoredStyle}
      onWheel={handlePopoverWheel}
      className={cn(
        'pointer-events-auto absolute z-20 w-64',
        !anchoredStyle && 'top-2.5 right-3',
      )}
      role="region"
      aria-label="就地参数整定"
      data-testid="in-place-tuning-popover"
    >
      <Card className="gap-2 py-2.5 shadow-lg">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 px-3 py-0">
          <CardTitle className="mono text-xs font-semibold">
            {props.activeProject.components.find((c) => c.id === props.tuningDeviceId)?.designator ??
              props.tuningDeviceId.toUpperCase()}{' '}
            · 就地整定
          </CardTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={props.onCloseTuning}
            aria-label="关闭调参浮窗"
          >
            <X className="size-3.5" />
          </Button>
        </CardHeader>

        <CardContent className="flex flex-col gap-2.5 px-3 py-0">
          {tuningTimer && (
            <>
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">延时模式</span>
                <Select
                  value={tuningTimer.mode}
                  onValueChange={(v) =>
                    props.onSetTimerConfig(tuningTimer.id, {
                      mode: v as 'ON_DELAY' | 'OFF_DELAY',
                    })
                  }
                >
                  <SelectTrigger className="h-7 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ON_DELAY" className="text-xs">
                      通电延时
                    </SelectItem>
                    <SelectItem value="OFF_DELAY" className="text-xs">
                      断电延时
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">延时设定</span>
                  <span className="mono tabular">{tuningTimer.delaySeconds.toFixed(1)} s</span>
                </div>
                <Slider
                  min={0.5}
                  max={15}
                  step={0.5}
                  value={[tuningTimer.delaySeconds]}
                  onValueChange={([v]) => {
                    if (v !== undefined)
                      props.onSetTimerConfig(tuningTimer.id, { delaySeconds: v })
                  }}
                />
              </div>
            </>
          )}

          {tuningThermal && (
            <>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">整定电流</span>
                  <span className="mono tabular">
                    {tuningThermal.ratedCurrentAmps.toFixed(1)} A
                  </span>
                </div>
                <Slider
                  min={1.0}
                  max={20.0}
                  step={0.5}
                  value={[tuningThermal.ratedCurrentAmps]}
                  onValueChange={([v]) => {
                    if (v !== undefined)
                      props.onSetThermalConfig(tuningThermal.id, { ratedCurrentAmps: v })
                  }}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => props.onTriggerThermalTest(tuningThermal.id)}
                >
                  测试脱扣
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  onClick={() => props.onResetThermalRelay(tuningThermal.id)}
                >
                  复位
                </Button>
              </div>
            </>
          )}

          {tuningVfd && (
            <>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">频率设定</span>
                  <span className="mono tabular">
                    {(tuningVfd.puFreqHz ?? tuningVfd.outputFreqHz).toFixed(1)} Hz
                    <span className="ml-1 text-[10px] text-muted-foreground">
                      (输出 {tuningVfd.outputFreqHz.toFixed(1)})
                    </span>
                  </span>
                </div>
                <Slider
                  min={0}
                  max={50}
                  step={1}
                  value={[Math.round(tuningVfd.puFreqHz ?? tuningVfd.outputFreqHz)]}
                  onValueChange={([v]) => {
                    if (v !== undefined)
                      props.onSetVfdPu(tuningVfd.id, { freqHz: v })
                  }}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  onClick={() => props.onSetVfdPu(tuningVfd.id, { run: true })}
                >
                  启动
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => props.onSetVfdPu(tuningVfd.id, { run: false })}
                >
                  停机
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </motion.div>
  )
}

export interface WorkbenchStageTopBarProps {
  readonly sceneId: string
  readonly isAutomationScene: boolean
  readonly isSoftIoAutomationMode: boolean
  readonly bottomDockOpen: boolean
  readonly bottomDockTab?: 'schematic' | 'plc_io' | 'ladder'
  readonly cameraMode: 'fps' | 'focus'
  readonly activeCameraPreset: CameraPresetId
  readonly showCurrentFlow: boolean
  readonly ductCoversOpen?: boolean
  readonly show3dIoTags: boolean
  readonly showStageDarkroomToggle?: boolean
  readonly stageDarkroomActive?: boolean
  readonly layoutArrangeMode?: boolean
  readonly audioMuted?: boolean
  readonly activeBenchMeter?: BenchMeterId | null
  readonly drawerOpen: boolean
  readonly onSelectCameraPreset: (preset: CameraPresetId) => void
  readonly onResetCameraView: () => void
  readonly onToggleCurrentFlow: () => void
  readonly onToggleDuctCoversOpen?: () => void
  readonly showMotorNumbers?: boolean
  readonly onToggleMotorNumbers?: () => void
  readonly onToggle3dIoTags: () => void
  readonly onToggleStageDarkroom?: () => void
  readonly onToggleBottomDock: () => void
  readonly onToggleLadderDock?: () => void
  readonly observingStage?: boolean
  readonly onToggleObservation?: () => void
  readonly onExpandProgramming?: () => void
  readonly onToggleBenchMeterCard?: () => void
  readonly onToggleLayoutArrangeMode?: () => void
  readonly onToggleAudioMuted?: () => void
  readonly onOpenRightDock: () => void
}

/**
 * Docked Single-Row 3D Viewport Control Bar (`DESIGN.md` Section 3.2):
 * Mirrors sister repo `virtual`'s fixed `border-b` bar directly above the 3D WebGL canvas
 * so viewport controls never float on top of the bench header nameplate or devices.
 */
export function WorkbenchStageTopBar(props: WorkbenchStageTopBarProps) {
  const effectiveCameraValue: CameraPresetId =
    props.cameraMode === 'fps' ? 'fps' : props.activeCameraPreset

  const useIslandCameraSet =
    props.isAutomationScene && props.sceneId !== 'A-09' && props.sceneId !== 'A-10'

  const isLadderActive = props.bottomDockOpen && props.bottomDockTab === 'ladder'
  const isPlcIoActive = props.bottomDockOpen && props.bottomDockTab === 'plc_io'

  return (
    <div
      data-testid="stage-top-toolbar"
      className="flex h-9 shrink-0 flex-nowrap items-center justify-between gap-2 overflow-hidden border-b border-border bg-sidebar px-2.5"
      role="toolbar"
      aria-label="三维视口控制条"
    >
      {/* Left: Camera Preset ToggleGroup + Reset */}
      <div className="flex shrink-0 flex-nowrap items-center gap-1">
        <div data-testid="camera-preset-pill" aria-label="三维机位切换">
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
                  className="h-6 px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  岛台
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="top"
                  className="h-6 px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  俯视
                </ToggleGroupItem>
                {!props.isSoftIoAutomationMode && (
                  <ToggleGroupItem
                    value="overview"
                    className="h-6 px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                  >
                    双工位
                  </ToggleGroupItem>
                )}
              </>
            ) : (
              <>
                <ToggleGroupItem
                  value="bench_overview"
                  className="h-6 px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  全景
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="cabinet"
                  className="h-6 px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  柜面
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="motor"
                  className="h-6 px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  电机
                </ToggleGroupItem>
              </>
            )}
            <ToggleGroupItem
              value="fps"
              className="h-6 px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
            >
              漫游
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        <Separator orientation="vertical" className="mx-0.5 h-4" />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={props.onResetCameraView}
              aria-label="复位工位视角"
            >
              <RotateCcw className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">复位默认工位视角</TooltipContent>
        </Tooltip>
        {props.onToggleObservation && (
          <>
            <Separator orientation="vertical" className="mx-0.5 h-4" />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" variant={props.observingStage ? 'default' : 'outline'} size="xs"
                  className="h-6 gap-1 text-xs" aria-pressed={props.observingStage}
                  data-testid="stage-observe-btn" onClick={props.onToggleObservation}>
                  {props.observingStage ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
                  {props.observingStage ? '返回分栏' : '观察 3D'}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {props.observingStage ? '返回原来的梯形图与三维分栏（Esc）' : '放大工艺画面，保留程序运行和编辑位置'}
              </TooltipContent>
            </Tooltip>
          </>
        )}
      </div>

      {/* Right: Context Overlays & High-Frequency Mode Toggles */}
      <div className="flex shrink-0 flex-nowrap items-center gap-1">
        {props.isSoftIoAutomationMode ? (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant={props.show3dIoTags ? 'secondary' : 'ghost'}
                  onClick={props.onToggle3dIoTags}
                  className={cn(
                    'h-6 gap-1 px-2 text-xs',
                    props.show3dIoTags && 'bg-primary/12 text-primary',
                  )}
                >
                  <Tag className="size-3.5" />
                  <span>3D I/O</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">开关三维设备实时 I/O 悬浮标签</TooltipContent>
            </Tooltip>

            {props.showStageDarkroomToggle && props.onToggleStageDarkroom && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant={props.stageDarkroomActive ? 'secondary' : 'ghost'}
                    aria-pressed={Boolean(props.stageDarkroomActive)}
                    onClick={props.onToggleStageDarkroom}
                    data-testid="stage-toggle-darkroom-btn"
                    className={cn(
                      'h-6 gap-1 px-2 text-xs',
                      props.stageDarkroomActive && 'bg-primary/12 text-primary',
                    )}
                  >
                    <Sparkles className="size-3.5" />
                    <span>{props.stageDarkroomActive ? '退出暗室' : '暗室光效'}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  仅将 3D 演艺舞台切换为暗室光效以突出灯光/水幕色彩，不改变全局亮色界面主题
                </TooltipContent>
              </Tooltip>
            )}

            {props.onExpandProgramming && (
              <Button type="button" variant="outline" size="xs" className="h-6 gap-1 text-xs"
                data-testid="ladder-maximize-btn" onClick={props.onExpandProgramming}>
                <Code2 className="size-3.5" />
                全幅编程
              </Button>
            )}
            {props.onToggleLadderDock && !props.observingStage && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant={isLadderActive ? 'secondary' : 'ghost'}
                    onClick={props.onToggleLadderDock}
                    data-testid="stage-toggle-ladder-btn"
                    className={cn(
                      'h-6 gap-1 px-2 text-xs',
                      isLadderActive && 'bg-primary/12 text-primary',
                    )}
                  >
                    <Code2 className="size-3.5" />
                    <span>梯形图</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">展开或收起底部内置梯形图编程与监控画布</TooltipContent>
              </Tooltip>
            )}

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant={isPlcIoActive ? 'secondary' : 'ghost'}
                  onClick={props.onToggleBottomDock}
                  className={cn(
                    'h-6 gap-1 px-2 text-xs',
                    isPlcIoActive && 'bg-primary/12 text-primary',
                  )}
                >
                  <Cpu className="size-3.5" />
                  <span>I/O 监控</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">展开或折叠底部实时 I/O 监控条</TooltipContent>
            </Tooltip>
          </>
        ) : (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant={props.showCurrentFlow ? 'secondary' : 'ghost'}
                  onClick={props.onToggleCurrentFlow}
                  className={cn(
                    'h-6 gap-1 px-2 text-xs',
                    props.showCurrentFlow && 'bg-primary/12 text-primary',
                  )}
                >
                  <Zap className="size-3.5" />
                  <span>电流</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">高亮带电导线与得电回路</TooltipContent>
            </Tooltip>

            {props.onToggleMotorNumbers && (
              <Button type="button" size="xs" variant={props.showMotorNumbers ? 'secondary' : 'ghost'}
                className="h-6 gap-1 px-2 text-xs" onClick={props.onToggleMotorNumbers}
                aria-pressed={props.showMotorNumbers} aria-label="电机端号">
                <Tag className="size-3.5" />端号
              </Button>
            )}
            {props.onToggleDuctCoversOpen && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant={props.ductCoversOpen ? 'secondary' : 'ghost'}
                    onClick={props.onToggleDuctCoversOpen}
                    data-testid="stage-toggle-duct-cover-btn"
                    className={cn(
                      'h-6 gap-1 px-2 text-xs',
                      props.ductCoversOpen && 'bg-primary/12 text-primary',
                    )}
                  >
                    <Layers className="size-3.5" />
                    <span>{props.ductCoversOpen ? '合槽盖' : '掀槽盖'}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  一键掀开或合上 PVC 走线槽透明盖板，直视槽内分道走线
                </TooltipContent>
              </Tooltip>
            )}

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant={props.bottomDockOpen ? 'secondary' : 'ghost'}
                  onClick={props.onToggleBottomDock}
                  data-testid="stage-toggle-schematic-btn"
                  className={cn(
                    'h-6 gap-1 px-2 text-xs',
                    props.bottomDockOpen && 'bg-primary/12 text-primary',
                  )}
                >
                  <Network className="size-3.5" />
                  <span>原理图</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">展开或折叠底部横幅 GB/T 4728 交互原理图</TooltipContent>
            </Tooltip>

            {props.onToggleBenchMeterCard && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant={props.activeBenchMeter ? 'secondary' : 'ghost'}
                    onClick={props.onToggleBenchMeterCard}
                    data-testid="stage-toggle-bench-meter-btn"
                    className={cn(
                      'h-6 gap-1 px-2 text-xs',
                      props.activeBenchMeter && 'bg-primary/12 text-primary',
                    )}
                  >
                    <Gauge className="size-3.5" />
                    <span>仪表</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  激活 3D 台面仪器（万用表 / 钳表 / 转速表）与同步读数卡 (M)
                </TooltipContent>
              </Tooltip>
            )}

            {props.onToggleLayoutArrangeMode && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant={props.layoutArrangeMode ? 'default' : 'ghost'}
                    onClick={props.onToggleLayoutArrangeMode}
                    data-testid="stage-layout-arrange-btn"
                    className="h-6 gap-1 px-2 text-xs"
                  >
                    <Move className="size-3.5" />
                    <span>排布</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  布局整理模式：断电下拖动已装 3D 元器件沿 DIN35 导轨或台面重排（导线自动重新走槽）
                </TooltipContent>
              </Tooltip>
            )}
          </>
        )}

        {props.onToggleAudioMuted && (
          <>
            <Separator orientation="vertical" className="mx-0.5 h-4" />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={props.onToggleAudioMuted}
                  aria-label={props.audioMuted ? '取消静音' : '静音仪器音效'}
                  data-testid="stage-audio-mute-btn"
                >
                  {props.audioMuted ? (
                    <VolumeX className="size-3.5 text-muted-foreground" />
                  ) : (
                    <Volume2 className="size-3.5" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {props.audioMuted ? '已静音（点击开启离线合成音效）' : '点击静音旋钮/蜂鸣/工具音效'}
              </TooltipContent>
            </Tooltip>
          </>
        )}

        {!props.drawerOpen && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={props.onOpenRightDock}
                className="h-6 gap-1 px-2 text-xs"
              >
                <PanelRight className="size-3.5" />
                <span>面板</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">展开右侧检查面板</TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  )
}

/**
 * Central 3D viewport overlays (`ADR-008` / `DESIGN.md` Section 3.2):
 * Mounted directly inside the WebGL canvas frame so projected 3D pixel coordinates
 * stay exact with zero offset from the docked top/bottom viewport toolbars.
 */
export function WorkbenchStageOverlays(props: WorkbenchStageOverlaysProps) {
  const { activeProject, tuningDeviceId, selectedWireObj, stageBounds } = props

  const maxX = stageBounds.width > 0 ? Math.max(180, stageBounds.width) : 320
  const maxY = stageBounds.height > 0 ? Math.max(110, stageBounds.height) : 240
  const wire = props.hoverWire
  const badgeX = (value: number) => clamp(Math.round(value - 42), 8, Math.max(8, maxX - 132))
  const badgeY = (value: number) => clamp(Math.round(value - 30), 8, Math.max(8, maxY - 32))
  const mergeBadges = wire?.fromVisible && wire.toVisible &&
    Math.abs(badgeX(wire.fromScreenX) - badgeX(wire.toScreenX)) < 136 &&
    Math.abs(badgeY(wire.fromScreenY) - badgeY(wire.toScreenY)) < 28

  return (
    <>
      {/* Top-Left: Quiet Single-Line "Current Step" Micro-Bar when Left Guide Dock is collapsed */}
      {!props.leftDockOpen && (
        <div className="pointer-events-none absolute top-2.5 left-2.5 z-10 flex max-w-[min(460px,calc(100%-20px))] items-center">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={props.onOpenLeftDock}
                data-testid="stage-mini-step-capsule"
                className="pointer-events-auto h-7 max-w-full gap-1.5 rounded-md border-primary/35 bg-background/95 px-2.5 text-xs shadow-sm hover:bg-background"
              >
                <PanelLeft className="size-3.5 shrink-0 text-primary" />
                <span className="shrink-0 font-semibold text-primary">
                  {props.miniStepBadge}
                </span>
                <span className="truncate font-medium text-foreground">
                  {props.miniStepTitle}
                </span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">展开左侧步骤向导面板</TooltipContent>
          </Tooltip>
        </div>
      )}

      {/* Top-Right (Automation): Persistent Active Program Source Indicator beside 3D Stage */}
      {props.isSoftIoAutomationMode && props.plcProgramSourcePill && (
        <div className="pointer-events-none absolute top-2.5 right-2.5 z-10 flex max-w-[min(320px,calc(100%-20px))] items-center">
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                data-testid="stage-program-source-badge"
                className={cn(
                  'pointer-events-auto inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium shadow-sm',
                  props.plcProgramSourcePill.tone === 'ok'
                    ? 'border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)] text-[var(--signal-ok-text)]'
                    : props.plcProgramSourcePill.tone === 'warn'
                      ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-[var(--signal-warn-text)]'
                      : 'border-border bg-background/95 text-muted-foreground',
                )}
              >
                <span
                  className={cn(
                    'size-2 shrink-0 rounded-full',
                    props.plcProgramSourcePill.tone === 'ok'
                      ? 'bg-[var(--signal-ok)]'
                      : props.plcProgramSourcePill.tone === 'warn'
                        ? 'bg-[var(--signal-warn)]'
                        : 'bg-muted-foreground/50',
                  )}
                />
                <span className="truncate">{props.plcProgramSourcePill.label}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-xs text-xs">
              {props.plcProgramSourcePill.tooltip}
            </TooltipContent>
          </Tooltip>
        </div>
      )}

      {!props.webglReady && (
        <Badge
          variant="secondary"
          className="pointer-events-none absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-sm border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-xs text-[var(--signal-warn-text)]"
        >
          无头兼容预览（未启用硬件 3D）
        </Badge>
      )}

      {/* Nearby Non-Overlapping Terminal Badges (<= 4 within 64px radius when spacing >= 28px) */}
      {(props.nearbyTerminals?.length ?? 0) > 0 && (
        <div
          className="pointer-events-none absolute inset-0 z-10 overflow-clip"
          aria-hidden="true"
          data-testid="nearby-terminal-badges"
        >
          {props.nearbyTerminals!.some((badge) => badge.labelX !== undefined) && (
            <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
              {props.nearbyTerminals!.map((badge) => (
                <line key={badge.key} x1={badge.screenX} y1={badge.screenY}
                  x2={badge.labelX} y2={badge.labelY} stroke="var(--primary)" strokeWidth={1.5} />
              ))}
            </svg>
          )}
          {props.nearbyTerminals!.map((b) => (
            <span
              key={b.key}
              style={{
                left: `${clamp(b.labelX ?? Math.round(b.screenX), 24, Math.max(24, maxX - 24))}px`,
                top: `${clamp(b.labelY ?? Math.round(b.screenY - 14), 44, Math.max(44, maxY - 56))}px`,
              }}
              className={cn(
                'mono absolute -translate-x-1/2 -translate-y-1/2 rounded-sm border px-1 py-0.5 text-xs leading-none font-semibold shadow-xs',
                b.hasUnfastenedWire
                  ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-[var(--signal-warn-text)]'
                  : 'border-border bg-popover/90 text-popover-foreground',
              )}
            >
              {b.terminalId}
            </span>
          ))}
        </div>
      )}

      {/* Guided Next-Wire Projected Endpoint Badges (`① 起点` / `② 终点`) */}
      {props.projectedGuideHint && !props.isSoftIoAutomationMode && (() => {
        const g = props.projectedGuideHint
        const closeHorizontally =
          g.startVisible && g.endVisible && Math.abs(g.startX - g.endX) < 180 && Math.abs(g.startY - g.endY) < 42
        const placeEndBelow = closeHorizontally || g.endY < 76
        const startLeft = clamp(g.startX - (closeHorizontally ? 14 : 0), 46, Math.max(46, maxX - 46))
        const startTop = clamp(g.startY - 22, 30, Math.max(30, maxY - 24))
        const endLeft = clamp(g.endX + (closeHorizontally ? 14 : 0), 46, Math.max(46, maxX - 46))
        const endTop = placeEndBelow
          ? clamp(g.endY + 14, 30, Math.max(30, maxY - 34))
          : clamp(g.endY - 22, 30, Math.max(30, maxY - 24))
        return (
          <>
            {g.startVisible && (
              <span
                data-testid="guide-hint-start-badge"
                className="pointer-events-none absolute z-10 inline-flex -translate-x-1/2 -translate-y-full items-center gap-1 rounded-sm border border-primary/60 bg-background/95 px-1.5 py-0.5 text-xs font-semibold text-primary shadow-sm"
                style={{ left: `${startLeft}px`, top: `${startTop}px` }}
              >
                ① 起点
              </span>
            )}
            {g.endVisible && (
              <span
                data-testid="guide-hint-end-badge"
                className={cn(
                  'pointer-events-none absolute z-10 inline-flex -translate-x-1/2 items-center gap-1 rounded-sm border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-1.5 py-0.5 text-xs font-semibold text-[var(--signal-warn-text)] shadow-sm',
                  !placeEndBelow && '-translate-y-full',
                )}
                style={{ left: `${endLeft}px`, top: `${endTop}px` }}
              >
                ② 终点
              </span>
            )}
          </>
        )
      })()}

      {/* Inline Near-Terminal One-Click Prepare & Wire Prompt (strict mode without prepped wire) */}
      {props.unpreparedWirePrompt && props.onConfirmUnpreparedPrepAndWire && (
        <div
          data-testid="terminal-inline-prep-prompt"
          className="pointer-events-auto absolute z-25 flex items-center gap-2 rounded-md border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-2.5 py-1.5 text-xs text-[var(--signal-warn-text)] shadow-md"
          style={{
            left: `${clamp(Math.round(props.unpreparedWirePrompt.screenX - 110), 10, Math.max(10, maxX - 270))}px`,
            top: `${clamp(Math.round(props.unpreparedWirePrompt.screenY + 18), 44, Math.max(44, maxY - 64))}px`,
          }}
          role="status"
          aria-label="未备线快捷操作"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <span className="truncate font-medium">
            缺少备线 · {props.unpreparedWirePrompt.toLabel}
          </span>
          <Button
            type="button"
            size="xs"
            variant="default"
            data-testid="terminal-inline-prep-and-wire-btn"
            className="h-6 shrink-0 gap-1 px-2 text-xs"
            onClick={props.onConfirmUnpreparedPrepAndWire}
          >
            <Wrench className="size-3" />
            <span>一键预制并接线</span>
          </Button>
          {props.onDismissUnpreparedWirePrompt && (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="关闭提示"
              className="size-5 shrink-0"
              onClick={props.onDismissUnpreparedWirePrompt}
            >
              <X className="size-3" />
            </Button>
          )}
        </div>
      )}

      {/* 3D Terminal Hover Tooltip (positioned above terminal to clear front faceplate silkscreen) */}
      {props.hoverTerm && (() => {
        const isHoveringStart = Boolean(
          props.wireStartTerm &&
            props.hoverTerm.componentId === props.wireStartTerm.componentId &&
            props.hoverTerm.terminalId === props.wireStartTerm.terminalId,
        )
        const liveWireCount =
          props.wireCountByTerminal.get(props.hoverTerm.key) ?? props.hoverTerm.wireCount
        const liveHasUnfastened = props.wires
          ? props.wires.some(
              (w) =>
                (w.fromComponentId === props.hoverTerm!.componentId &&
                  w.fromTerminalId === props.hoverTerm!.terminalId &&
                  !isWireEndpointTightened(w, 'from')) ||
                (w.toComponentId === props.hoverTerm!.componentId &&
                  w.toTerminalId === props.hoverTerm!.terminalId &&
                  !isWireEndpointTightened(w, 'to')),
            )
          : props.hoverTerm.hasUnfastenedWire
        const tooltipTop =
          props.hoverTerm.screenY >= 108
            ? props.hoverTerm.screenY - 56
            : Math.min(Math.max(46, maxY - 84), props.hoverTerm.screenY + 18)
        const tooltipLeft = clamp(Math.round(props.hoverTerm.screenX - 86), 10, Math.max(10, maxX - 216))
        return (
          <div
            data-testid="terminal-hover-tooltip"
            className={cn(
              'pointer-events-none absolute z-20 flex flex-col gap-0.5 rounded-md border px-2.5 py-1.5 text-xs shadow-md',
              liveHasUnfastened
                ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-[var(--signal-warn-text)]'
                : 'border-border bg-popover/95 text-popover-foreground',
            )}
            style={{
              left: `${tooltipLeft}px`,
              top: `${clamp(Math.round(tooltipTop), 46, Math.max(46, maxY - 84))}px`,
            }}
            role="tooltip"
          >
            <div className="mono flex items-center gap-2 text-xs">
              <strong>
                {props.hoverTerm.designator} · {props.hoverTerm.terminalId}
              </strong>
              <span className="text-muted-foreground">已接 {liveWireCount}/2</span>
            </div>
            {liveHasUnfastened ? (
              <span className="text-xs font-semibold">未紧固 · 按 E 键快捷拧紧</span>
            ) : props.activeTool === 'wire' ? (
              <span
                className={cn(
                  'text-xs',
                  props.wireStartTerm && !isHoveringStart && props.needsStrictWirePrep
                    ? 'font-medium text-[var(--signal-warn-text)]'
                    : 'text-muted-foreground',
                )}
              >
                {isHoveringStart
                  ? '已选起点 · 点击终点或按 Esc 取消'
                  : props.wireStartTerm
                    ? props.needsStrictWirePrep
                      ? '未备线 · 点击可一键预制并接线'
                      : '点击完成接线'
                    : props.needsStrictWirePrep
                      ? '点击选起点（规范档需先一键预制）'
                      : '点击或按住拖动连线'}
              </span>
            ) : props.activeBenchMeter === 'dmm' ? (
              <span className="text-xs text-muted-foreground">
                左键红笔(+) · Shift+左键黑笔(COM)
              </span>
            ) : null}
          </div>
        )
      })()}

      {/* 3D Hovered Wire Endpoint Badges (highlights full route & shows start/end terminal labels) */}
      {!props.hoverTerm && props.hoverWire && (
        <>
          {mergeBadges && (
            <div data-testid="wire-hover-pair-badge"
              className="mono pointer-events-none absolute z-30 -translate-x-1/2 rounded-sm border border-primary/50 bg-popover/95 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-popover-foreground shadow-sm"
              style={{ left: clamp((wire.fromScreenX + wire.toScreenX) / 2, 90, maxX - 90), top: badgeY(Math.min(wire.fromScreenY, wire.toScreenY)) }}>
              {wire.fromLabel} → {wire.toLabel}{wire.wireNumber && ` #${wire.wireNumber}`}
            </div>
          )}
          {!mergeBadges && props.hoverWire.fromVisible && (
            <div
              data-testid="wire-hover-from-badge"
              className="pointer-events-none absolute z-30 flex items-center gap-1 rounded-sm border border-primary/50 bg-popover/95 px-2 py-0.5 text-xs font-medium text-popover-foreground shadow-sm"
              style={{
                left: badgeX(props.hoverWire.fromScreenX),
                top: badgeY(props.hoverWire.fromScreenY),
              }}
            >
              <span className="text-primary">起</span>
              <span className="mono">{props.hoverWire.fromLabel}</span>
              {props.hoverWire.wireNumber ? (
                <span className="mono text-muted-foreground">#{props.hoverWire.wireNumber}</span>
              ) : null}
            </div>
          )}
          {!mergeBadges && props.hoverWire.toVisible && (
            <div
              data-testid="wire-hover-to-badge"
              className="pointer-events-none absolute z-30 flex items-center gap-1 rounded-sm border border-primary/50 bg-popover/95 px-2 py-0.5 text-xs font-medium text-popover-foreground shadow-sm"
              style={{
                left: badgeX(props.hoverWire.toScreenX),
                top: badgeY(props.hoverWire.toScreenY),
              }}
            >
              <span className="text-primary">止</span>
              <span className="mono">{props.hoverWire.toLabel}</span>
            </div>
          )}
        </>
      )}

      {/* 3D I/O Tags for Automation Scenes (A-03 always displays honest live lamp state pills; addresses expand with 3D I/O) */}
      {props.isAutomationScene &&
        (props.show3dIoTags || activeProject.sceneId === 'A-03') &&
        ((props.resolved3dIoTags?.length ?? 0) > 0 || (props.projectedAutoTags?.length ?? 0) > 0) && (
          <Stage3dIoTagsOverlay
            sceneId={activeProject.sceneId}
            projectedAutoTags={props.projectedAutoTags ?? []}
            resolved3dIoTagsProp={props.resolved3dIoTags}
            simSnapProp={props.simSnap}
            showAddresses={props.show3dIoTags}
            maxX={maxX}
            maxY={stageBounds.height || maxY}
            reserveTopLeftCapsule={!props.leftDockOpen}
            onToggle3dIoTagForce={props.onToggle3dIoTagForce}
            onToggle3dIoAnalogForce={props.onToggle3dIoAnalogForce}
          />
        )}

      {/* In-Place Anchored Parameter Popover when clicking KT / FR / VFD in 3D */}
      <AnimatePresence>
        {tuningDeviceId && (
          <StageInPlaceTuningPopover
            key={tuningDeviceId}
            tuningDeviceId={tuningDeviceId}
            anchor={props.tuningAnchor}
            maxX={maxX}
            maxY={maxY}
            activeProject={activeProject}
            simSnapProp={props.simSnap}
            onCloseTuning={props.onCloseTuning}
            onSetTimerConfig={props.onSetTimerConfig}
            onSetThermalConfig={props.onSetThermalConfig}
            onTriggerThermalTest={props.onTriggerThermalTest}
            onResetThermalRelay={props.onResetThermalRelay}
            onSetVfdPu={props.onSetVfdPu}
          />
        )}
      </AnimatePresence>

      {/* Scheme B 3D Bench Instrument Corner Sync Readout Card + Projection Dialog */}
      <AnimatePresence>
        {props.activeBenchMeter &&
          !props.isSoftIoAutomationMode &&
          !props.wireStartTerm &&
          props.onSwitchBenchMeter &&
          props.onToggleBenchCardCollapsed &&
          props.onSetBenchZoomModalOpen &&
          props.onCloseBenchMeterCard &&
          props.onFocus3dMeter &&
          props.onReturnProbesToHolster &&
          props.onPowerOffAll &&
          props.onSetMeterRange &&
          props.onSetDmmJacks &&
          props.onSetRedProbe &&
          props.onSetBlackProbe &&
          props.onToggleProbePinned &&
          props.onResetMultimeterFuse &&
          props.onSelectClampWire &&
          props.onSelectTachoMotor && (
            <BenchInstrumentOverlayCard
              activeMeterId={props.activeBenchMeter}
              collapsed={Boolean(props.benchCardCollapsed)}
              zoomModalOpen={Boolean(props.benchZoomModalOpen)}
              activeProject={activeProject}
              wires={props.wires ?? activeProject.wires}
              simSnap={props.simSnap}
              constructionMode={props.constructionMode ?? 'strict'}
              terminals={props.terminals}
              focusedAnchor={props.focusedAnchor ?? null}
              meterRange={props.meterRange ?? 'VAC'}
              meterReading={props.meterReading ?? null}
              dmmRedJack={props.dmmRedJack ?? 'V_OHM'}
              dmmBlackJack={props.dmmBlackJack ?? 'COM'}
              redProbeKey={props.redProbeKey ?? null}
              blackProbeKey={props.blackProbeKey ?? null}
              probePinned={Boolean(props.probePinned)}
              clampWireId={props.clampWireId ?? ''}
              tachoMotorId={props.tachoMotorId ?? 'm1'}
              isTroubleshootingMode={props.isTroubleshootingMode}
              dmmHold={props.dmmHold}
              dmmRelRef={props.dmmRelRef}
              clampHold={props.clampHold}
              clampRelRef={props.clampRelRef}
              tachoHold={props.tachoHold}
              onSwitchMeter={props.onSwitchBenchMeter}
              onToggleCollapsed={props.onToggleBenchCardCollapsed}
              onSetZoomModalOpen={props.onSetBenchZoomModalOpen}
              onClose={props.onCloseBenchMeterCard}
              onFocus3dMeter={props.onFocus3dMeter}
              onReturnProbesToHolster={props.onReturnProbesToHolster}
              onPowerOffAll={props.onPowerOffAll}
              onSetMeterRange={props.onSetMeterRange}
              onSetDmmJacks={props.onSetDmmJacks}
              onSetRedProbe={props.onSetRedProbe}
              onSetBlackProbe={props.onSetBlackProbe}
              onToggleProbePinned={props.onToggleProbePinned}
              onToggleDmmHold={props.onToggleDmmHold}
              onToggleDmmRel={props.onToggleDmmRel}
              onManualLogDmm={props.onManualLogDmm}
              onToggleClampHold={props.onToggleClampHold}
              onToggleClampRel={props.onToggleClampRel}
              onToggleTachoHold={props.onToggleTachoHold}
              onResetMultimeterFuse={props.onResetMultimeterFuse}
              onSelectClampWire={props.onSelectClampWire}
              onSelectTachoMotor={props.onSelectTachoMotor}
            />
          )}
      </AnimatePresence>

      {/* 3D Right-Click Floating Context Menu (Device / Wire) */}
      {props.stageContextMenu && (
        <div
          className="pointer-events-auto absolute z-30 w-44 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
          style={{
            left: `${clamp(Math.round(props.stageContextMenu.x), 8, Math.max(8, maxX - 188))}px`,
            top: `${clamp(Math.round(props.stageContextMenu.y), 44, Math.max(44, maxY - 168))}px`,
          }}
          role="menu"
          data-testid="stage-3d-context-menu"
        >
          {props.stageContextMenu.kind === 'device' ? (
            (() => {
              const cid = props.stageContextMenu.componentId
              const comp = activeProject.components.find((c) => c.id === cid)
              const pediaId = comp ? resolvePediaIdForCatalogId(comp.catalogId) : cid
              const tunable =
                comp?.catalogId === 'timer-kt' ||
                comp?.catalogId === 'thermal-relay-fr' ||
                comp?.catalogId === 'vfd-general'
              return (
                <div className="flex flex-col gap-0.5">
                  <div className="mono flex items-center justify-between px-2 py-1 text-xs font-semibold text-muted-foreground">
                    <span>{comp?.designator ?? cid.toUpperCase()}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={props.onCloseContextMenu}
                      aria-label="关闭菜单"
                    >
                      <X className="size-3" />
                    </Button>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="h-7 w-full justify-start gap-2 px-2 text-xs"
                    onClick={() => {
                      props.onFocusComponent?.(cid)
                      props.onCloseContextMenu?.()
                    }}
                  >
                    <Crosshair className="size-3.5" />
                    <span>聚焦近景</span>
                  </Button>
                  {tunable && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-7 w-full justify-start gap-2 px-2 text-xs"
                      onClick={() => {
                        props.onOpenTuningForComponent?.(cid)
                        props.onCloseContextMenu?.()
                      }}
                    >
                      <Sliders className="size-3.5" />
                      <span>就地参数整定</span>
                    </Button>
                  )}
                  {pediaId && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-7 w-full justify-start gap-2 px-2 text-xs"
                      onClick={() => {
                        props.onOpenPediaForComponent?.(pediaId)
                        props.onCloseContextMenu?.()
                      }}
                    >
                      <BookOpen className="size-3.5" />
                      <span>3D 百科拆解</span>
                    </Button>
                  )}
                  {cid !== 'src' && (
                    <>
                      <Separator className="my-0.5" />
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-7 w-full justify-start gap-2 px-2 text-xs text-destructive hover:text-destructive"
                        onClick={() => {
                          props.onRemoveComponent?.(cid)
                          props.onCloseContextMenu?.()
                        }}
                      >
                        <Trash2 className="size-3.5" />
                        <span>拆卸元器件</span>
                      </Button>
                    </>
                  )}
                </div>
              )
            })()
          ) : (
            (() => {
              const wid = props.stageContextMenu.wireId
              const wObj = (props.wires ?? activeProject.wires).find((w) => w.id === wid)
              const loose = wObj ? !isWireFullyTightened(wObj) : false
              return (
                <div className="flex flex-col gap-0.5">
                  <div className="mono flex items-center justify-between px-2 py-1 text-xs font-semibold text-muted-foreground">
                    <span>导线快捷操作</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={props.onCloseContextMenu}
                      aria-label="关闭菜单"
                    >
                      <X className="size-3" />
                    </Button>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="h-7 w-full justify-start gap-2 px-2 text-xs"
                    onClick={() => {
                      props.onSelectWire?.(wid)
                      props.onCloseContextMenu?.()
                    }}
                  >
                    <Sliders className="size-3.5" />
                    <span>选中编辑 / 拔插改接</span>
                  </Button>
                  {loose && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-7 w-full justify-start gap-2 px-2 text-xs"
                      onClick={() => {
                        props.onUpdateSelectedWire(wid, {
                          screwTightened: true,
                          fromScrewTightened: true,
                          toScrewTightened: true,
                        })
                        props.onCloseContextMenu?.()
                      }}
                    >
                      <Wrench className="size-3.5" />
                      <span>紧固两端螺钉</span>
                    </Button>
                  )}
                  {wObj?.bendOffset && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-7 w-full justify-start gap-2 px-2 text-xs"
                      onClick={() => {
                        props.onResetWireBend?.(wid)
                        props.onCloseContextMenu?.()
                      }}
                    >
                      <RotateCcw className="size-3.5" />
                      <span>复位手动理线折弯</span>
                    </Button>
                  )}
                  <Separator className="my-0.5" />
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="h-7 w-full justify-start gap-2 px-2 text-xs text-destructive hover:text-destructive"
                    onClick={() => {
                      props.onRemoveSelectedWire(wid)
                      props.onCloseContextMenu?.()
                    }}
                  >
                    <Trash2 className="size-3.5" />
                    <span>拆除导线</span>
                  </Button>
                </div>
              )
            })()
          )}
        </div>
      )}

      {/* Recording Click Ripples */}
      {props.ripples.map((r) => (
        <motion.span
          key={r.id}
          initial={{ scale: 0.2, opacity: 0.9 }}
          animate={{ scale: 2.2, opacity: 0 }}
          transition={{ duration: 0.42, ease: 'easeOut' }}
          className="pointer-events-none absolute z-30 size-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary"
          style={{ left: `${r.x}px`, top: `${r.y}px` }}
        />
      ))}

      {/* Right-Edge Non-Occluding Quick-Target Wiring Strip */}
      <AnimatePresence>
        {props.wireStartTerm && !props.isSoftIoAutomationMode && (
          <QuickTargetWiringDock
            startTerminal={props.wireStartTerm}
            terminals={props.terminals}
            wireCountByTerminal={props.wireCountByTerminal}
            continuousMode={props.continuousWiring}
            showGuidedSuggestion={props.showGuidedSuggestion}
            nextWireHint={props.nextWireHint}
            isDraggingWire={props.isDraggingWire}
            autoOpen={props.quickTargetAutoOpen}
            needsStrictWirePrep={props.needsStrictWirePrep}
            onOneClickWirePrep={props.onOneClickWirePrep}
            onOneClickPrepAndSelectTarget={props.onOneClickPrepAndSelectTarget}
            onToggleAutoOpen={props.onToggleQuickTargetAutoOpen}
            onToggleContinuous={props.onToggleContinuousWiring}
            onHoverTarget={props.onHoverQuickTarget}
            onSelectTarget={props.onSelectQuickTarget}
            onCancel={props.onCancelWireStart}
          />
        )}
      </AnimatePresence>

      {/* Non-Intercepting Contextual 3D Control Micro-Hint (hidden in low-height coding strips to keep 3D clean) */}
      {(props.show3dControlHint ?? true) && maxX >= 520 && maxY >= 250 && (
        <div
          data-testid="stage-3d-control-hint"
          aria-hidden="true"
          className="pointer-events-none absolute right-2.5 bottom-2.5 z-[5] rounded-sm border border-border/50 bg-card/75 px-2 py-0.5 text-xs text-muted-foreground select-none backdrop-blur-[2px]"
        >
          {props.cameraMode === 'fps'
            ? 'WASD 移动 · 右拖环视 · Esc 退回'
            : '左拖平移 · 右拖旋转 · 滚轮缩放 · 双击聚焦'}
        </div>
      )}

      {/* Selected-Wire Inline Floating Action Bar */}
      <AnimatePresence>
        {selectedWireObj && !props.wireStartTerm && !props.isSoftIoAutomationMode && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className="pointer-events-auto absolute bottom-14 left-1/2 z-20 flex max-w-[calc(100%-24px)] -translate-x-1/2 flex-nowrap items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded-md border border-border bg-popover/95 px-2.5 py-1.5 shadow-lg"
            role="toolbar"
            aria-label="导线快捷操作栏"
          >
            <Badge variant="secondary" className="mono h-6 rounded-sm px-2 text-xs">
              {activeProject.components.find((c) => c.id === selectedWireObj.fromComponentId)
                ?.designator ?? selectedWireObj.fromComponentId.toUpperCase()}
              :{selectedWireObj.fromTerminalId} →{' '}
              {activeProject.components.find((c) => c.id === selectedWireObj.toComponentId)
                ?.designator ?? selectedWireObj.toComponentId.toUpperCase()}
              :{selectedWireObj.toTerminalId}
            </Badge>

            {props.rewireMode ? (
              <span className="text-xs font-medium text-primary">
                请点击新的{props.rewireMode.end === 'from' ? '起点' : '终点'}端子...
              </span>
            ) : (
              <>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => props.onSetRewireMode({ wireId: selectedWireObj.id, end: 'from' })}
                >
                  改起点
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => props.onSetRewireMode({ wireId: selectedWireObj.id, end: 'to' })}
                >
                  改终点
                </Button>

                <Select
                  value={selectedWireObj.color}
                  onValueChange={(v) =>
                    props.onUpdateSelectedWire(selectedWireObj.id, { color: v as WireColor })
                  }
                >
                  <SelectTrigger aria-label="修改导线相色" className="h-7 w-[78px] px-1.5 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="L1_YELLOW" className="text-xs">
                      黄 L1
                    </SelectItem>
                    <SelectItem value="L2_GREEN" className="text-xs">
                      绿 L2
                    </SelectItem>
                    <SelectItem value="L3_RED" className="text-xs">
                      红 L3
                    </SelectItem>
                    <SelectItem value="N_LIGHT_BLUE" className="text-xs">
                      蓝 N
                    </SelectItem>
                    <SelectItem value="CTRL_RED" className="text-xs">
                      控红
                    </SelectItem>
                    <SelectItem value="CTRL_BLACK" className="text-xs">
                      黑线
                    </SelectItem>
                    <SelectItem value="DC24_BROWN" className="text-xs">
                      棕 DC+
                    </SelectItem>
                    <SelectItem value="DC0_BLUE" className="text-xs">
                      蓝 DC-
                    </SelectItem>
                  </SelectContent>
                </Select>

                <Input
                  type="text"
                  maxLength={12}
                  placeholder="号管"
                  value={props.tubeEditDraft}
                  onChange={(e) => props.onChangeTubeDraft(e.target.value)}
                  onBlur={() => {
                    const nextLabel = props.tubeEditDraft.trim() || undefined
                    const committedLabel = selectedWireObj.labelTube?.trim() || undefined
                    if (nextLabel !== committedLabel) {
                      props.onUpdateSelectedWire(selectedWireObj.id, {
                        labelTube: nextLabel,
                      })
                    }
                  }}
                  className="mono h-7 w-16 px-1.5 text-xs"
                />

                {!isWireFullyTightened(selectedWireObj) && (
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    onClick={() =>
                      props.onUpdateSelectedWire(selectedWireObj.id, {
                        screwTightened: true,
                        fromScrewTightened: true,
                        toScrewTightened: true,
                      })
                    }
                  >
                    紧固
                  </Button>
                )}

                {selectedWireObj.bendOffset && props.onResetWireBend && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => props.onResetWireBend?.(selectedWireObj.id)}
                  >
                    复位折线
                  </Button>
                )}

                <Button
                  type="button"
                  size="xs"
                  variant="destructive"
                  onClick={() => props.onRemoveSelectedWire(selectedWireObj.id)}
                >
                  拆线
                </Button>
              </>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={props.onCloseSelectedWire}
              aria-label="关闭导线操作栏"
            >
              <X className="size-3.5" />
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
