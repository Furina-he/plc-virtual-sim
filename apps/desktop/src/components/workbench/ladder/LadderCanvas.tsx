import { cloneElement, useMemo, useState, type ReactElement, type ReactNode, type RefObject } from 'react'
import { useDroppable } from '@dnd-kit/core'
import type { PlcBrand } from '@plc-sim/core'
import {
  isBranch,
  type DropSlot,
  type LadderSel,
  type Rung,
  type RungElement,
  type RungItem,
  type TagValue,
} from '@plc-sim/plc-runtime'
import type { LadderDiagnosticEntry } from '@plc-sim/sim-worker'
import {
  findGuidedBlankSpec,
  type GuidedBlankSpec,
} from '@plc-sim/training-packs'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  GitBranch,
  Lock,
  Plus,
  Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { LadderOperandPicker } from './LadderOperandPicker'
import {
  extractBoxTypeName,
  formatElementLabels,
  formatLiveTagValue,
  formatTiaDisplayAddress,
  getDisplayBoxTitle,
  lookupWatchValue,
  splitRungComment,
  type ElementPowerFlowState,
  type LadderDisplayFormat,
  type LadderPowerFlowSnapshot,
  type LadderVariableRow,
} from './ladder-model'

const WIRE_CENTER_PX = 34 + 10
const INLINE_WIRE_CENTER_PX = 18 + 10

const COMPARE_SYMBOL_MAP: Readonly<Record<string, string>> = {
  EQ: '==',
  NE: '<>',
  GT: '>',
  LT: '<',
  GE: '>=',
  LE: '<=',
}

const DEFAULT_FB_SIGNATURE: Readonly<
  Record<
    string,
    { readonly inputs: readonly string[]; readonly outputs: readonly string[]; readonly railIn: string | null; readonly railOut: string }
  >
> = {
  TON: { inputs: ['IN', 'PT'], outputs: ['Q', 'ET'], railIn: 'IN', railOut: 'Q' },
  TOF: { inputs: ['IN', 'PT'], outputs: ['Q', 'ET'], railIn: 'IN', railOut: 'Q' },
  TP: { inputs: ['IN', 'PT'], outputs: ['Q', 'ET'], railIn: 'IN', railOut: 'Q' },
  CTU: { inputs: ['CU', 'R', 'PV'], outputs: ['Q', 'CV'], railIn: 'CU', railOut: 'Q' },
  CTD: { inputs: ['CD', 'LD', 'PV'], outputs: ['Q', 'CV'], railIn: 'CD', railOut: 'Q' },
  CTUD: { inputs: ['CU', 'CD', 'R', 'LD', 'PV'], outputs: ['QU', 'QD', 'CV'], railIn: 'CU', railOut: 'QU' },
  MOVE: { inputs: ['EN', 'IN'], outputs: ['ENO', 'OUT'], railIn: 'EN', railOut: 'ENO' },
  ADD: { inputs: ['EN', 'IN1', 'IN2'], outputs: ['ENO', 'OUT'], railIn: 'EN', railOut: 'ENO' },
  SUB: { inputs: ['EN', 'IN1', 'IN2'], outputs: ['ENO', 'OUT'], railIn: 'EN', railOut: 'ENO' },
  MUL: { inputs: ['EN', 'IN1', 'IN2'], outputs: ['ENO', 'OUT'], railIn: 'EN', railOut: 'ENO' },
  DIV: { inputs: ['EN', 'IN1', 'IN2'], outputs: ['ENO', 'OUT'], railIn: 'EN', railOut: 'ENO' },
  INT_TO_DINT: { inputs: ['EN', 'IN'], outputs: ['ENO', 'OUT'], railIn: 'EN', railOut: 'ENO' },
  DINT_TO_INT: { inputs: ['EN', 'IN'], outputs: ['ENO', 'OUT'], railIn: 'EN', railOut: 'ENO' },
}

export interface LadderCanvasProps {
  readonly canvasRef?: RefObject<HTMLDivElement | null>
  readonly thirdNetworkRef?: RefObject<HTMLDivElement | null>
  readonly compactBranches?: boolean
  readonly sceneId: string
  readonly mode: 'demo' | 'guided' | 'autonomous'
  readonly brand: PlcBrand
  readonly readOnly: boolean
  readonly rungs: readonly Rung[]
  readonly sel: LadderSel | null
  readonly zoomPct: number
  readonly displayFormat: LadderDisplayFormat
  readonly variables: readonly LadderVariableRow[]
  readonly varMap: ReadonlyMap<string, LadderVariableRow>
  readonly varTypes: ReadonlyMap<string, string>
  readonly diagnostics: readonly LadderDiagnosticEntry[]
  readonly powerFlow: LadderPowerFlowSnapshot
  readonly liveWatch?: Readonly<Record<string, TagValue>> | null
  readonly onlineMonitorEnabled: boolean
  readonly hasCopiedRung: boolean
  readonly isDraggingPalette: boolean
  readonly collapsedRungs?: ReadonlySet<number>
  readonly onToggleCollapseRung?: (rungIndex: number) => void
  readonly onSelect: (sel: LadderSel) => void
  readonly onUpdateElementOperand: (rungIndex: number, trail: readonly number[], nextValue: string) => void
  readonly onUpdateBoxPin: (
    rungIndex: number,
    trail: readonly number[],
    pinName: string,
    nextValue: string,
  ) => void
  readonly onAddRung: (afterIndex: number) => void
  readonly onDeleteRung: (rungIndex: number) => void
  readonly onMoveRung: (rungIndex: number, delta: -1 | 1) => void
  readonly onCopyRung: (rungIndex: number) => void
  readonly onPasteRung: (afterIndex: number) => void
  readonly onUpdateComment: (rungIndex: number, comment: string) => void
  readonly onOpenBranch: (sel: LadderSel) => void
  readonly onWheelZoom: (deltaY: number) => void
}

function sameSel(a: LadderSel | null, rung: number, trail: readonly number[]): boolean {
  if (!a || a.rung !== rung || a.trail.length !== trail.length) return false
  return a.trail.every((v, i) => v === trail[i])
}

/** Checks whether an element is a terminal right-rail output (single coil or parallel branch of coils). */
function isTerminalOutputElement(el: RungElement): boolean {
  if (!isBranch(el)) return el.type === 'coil'
  return el.paths.length > 0 && el.paths.every((p) => p.length > 0 && p.every((child) => isTerminalOutputElement(child)))
}

function supportsInlineLabels(elements: readonly RungElement[]): boolean {
  const fits = (item: RungElement) => !isBranch(item) && (item.type !== 'box' || item.func)
  return elements.length <= 3 && elements.some(isBranch) && elements.every((element) =>
    isBranch(element) ? element.paths.every((path) => path.length === 1 && fits(path[0]!)) : fits(element),
  )
}

function sharesPinValue(previous: RungElement | undefined, current: RungElement | undefined): boolean {
  if (previous?.type !== 'box' || !previous.func || current?.type !== 'box' || !current.func) return false
  const output = previous.pins.find((pin) => pin.out && pin.name.toUpperCase() === 'OUT')?.value?.trim()
  const input = current.pins.find((pin) => !pin.out && pin.name.toUpperCase() !== 'EN')
  return Boolean(output && output !== '?' && input && /^IN1?$/i.test(input.name) &&
    input.value?.trim().toUpperCase() === output.toUpperCase())
}

/** Splits a top-level rung into leading logic elements and right-rail-aligned output elements. */
function splitTrailingOutputs(elements: readonly RungElement[]): {
  readonly leadingCount: number
  readonly hasTrailingOutput: boolean
} {
  let splitIdx = elements.length
  while (splitIdx > 0 && isTerminalOutputElement(elements[splitIdx - 1]!)) {
    splitIdx -= 1
  }
  return {
    leadingCount: splitIdx,
    hasTrailingOutput: splitIdx < elements.length,
  }
}

function formatPinArgument(params: {
  readonly raw: string
  readonly varMap: ReadonlyMap<string, LadderVariableRow>
  readonly format: LadderDisplayFormat
  readonly brand: PlcBrand
}): { readonly primary: string; readonly secondary?: string; readonly fullTooltip: string } {
  const s = params.raw.trim()
  if (!s || s === '?') {
    return { primary: '? 待填', fullTooltip: '未填写的参数槽位' }
  }
  // Literal (time, integer, typed constant)
  if (/^(?:T|TIME)#/i.test(s) || /^(?:DINT|INT|UINT|SINT|LINT)#/i.test(s) || /^-?\d+(?:\.\d+)?$/.test(s)) {
    return { primary: s, fullTooltip: `常量参数：${s}` }
  }
  const baseName = s.includes('.') ? s.split('.')[0]! : s
  const suffix = s.includes('.') ? s.slice(baseName.length) : ''
  const row = params.varMap.get(baseName.toUpperCase())
  if (!row) {
    return { primary: s, fullTooltip: `符号：${s}` }
  }
  const tiaAddr = formatTiaDisplayAddress(`${row.address}${suffix}`, params.brand)
  const hasLabel =
    Boolean(row.deviceLabel) &&
    row.deviceLabel !== '内部中间变量' &&
    row.deviceLabel !== '软 PLC 内部分配'
  const label = hasLabel ? `${row.deviceLabel}${suffix}` : s
  if (params.format === 'addr_only') {
    return { primary: tiaAddr, fullTooltip: `${tiaAddr} · ${label} (${s})` }
  }
  if (params.format === 'symbol_only') {
    return { primary: s, fullTooltip: `${tiaAddr} · ${label} (${s})` }
  }
  return {
    primary: label,
    secondary: tiaAddr,
    fullTooltip: `${tiaAddr} · ${label} (${s})`,
  }
}

/**
 * On-demand shadcn/ui Tooltip wrapper for dense TIA ladder diagrams (15+ networks / 100+ elements).
 * Avoids instantiating ~200 Radix Tooltip state machines on initial render; mounts the full
 * `<Tooltip defaultOpen>` seamlessly on first pointer hover or keyboard focus.
 */
function LazyTooltip(props: {
  readonly side?: 'top' | 'bottom' | 'left' | 'right'
  readonly contentClassName?: string
  readonly renderContent: () => ReactNode
  readonly children: ReactElement<Record<string, unknown>>
}) {
  const [engaged, setEngaged] = useState(false)
  const [open, setOpen] = useState(false)
  const childProps = props.children.props

  if (!engaged) {
    return cloneElement(props.children, {
      onPointerEnter: (e: unknown) => {
        const orig = childProps.onPointerEnter as ((ev: unknown) => void) | undefined
        orig?.(e)
        setEngaged(true)
        setOpen(true)
      },
      onFocus: (e: unknown) => {
        const orig = childProps.onFocus as ((ev: unknown) => void) | undefined
        orig?.(e)
        setEngaged(true)
        setOpen(true)
      },
    })
  }

  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        {cloneElement(props.children, {
          onPointerLeave: (e: unknown) => {
            const orig = childProps.onPointerLeave as ((ev: unknown) => void) | undefined
            orig?.(e)
            setOpen(false)
          },
          onBlur: (e: unknown) => {
            const orig = childProps.onBlur as ((ev: unknown) => void) | undefined
            orig?.(e)
            setOpen(false)
          },
        })}
      </TooltipTrigger>
      <TooltipContent side={props.side ?? 'top'} className={props.contentClassName}>
        {props.renderContent()}
      </TooltipContent>
    </Tooltip>
  )
}

function ActiveDropZoneSlot(props: {
  readonly id: string
  readonly slot: DropSlot
  readonly hot: boolean
  readonly compact?: boolean
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: props.id,
    data: { slot: props.slot },
  })

  return (
    <div
      ref={setNodeRef}
      data-testid={props.id}
      className="relative flex w-7 shrink-0 items-start justify-center"
      style={{ height: WIRE_CENTER_PX + 14 }}
    >
      <div
        className={cn(
          'h-[2px] w-full',
          props.hot ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/50',
        )}
        style={{ marginTop: WIRE_CENTER_PX - 1 }}
      />
      <div
        className={cn(
          'pointer-events-none absolute inset-x-0.5 rounded-sm border border-dashed',
          isOver
            ? 'border-primary bg-primary/25'
            : 'border-primary/45 bg-primary/5',
        )}
        style={{ top: WIRE_CENTER_PX - 14, height: 28 }}
      />
    </div>
  )
}

function DropZoneSlot(props: {
  readonly slot: DropSlot
  readonly activeDragging: boolean
  readonly disabled: boolean
  readonly hot: boolean
  readonly compact?: boolean
  readonly wireCenter?: number
}) {
  const wireCenter = props.wireCenter ?? WIRE_CENTER_PX
  const id = `ld-slot:${props.slot.rung}:${props.slot.home.join('.')}:${props.slot.index}`
  if (props.activeDragging && !props.disabled) {
    return (
      <ActiveDropZoneSlot
        id={id}
        slot={props.slot}
        hot={props.hot}
        compact={props.compact}
      />
    )
  }

  return (
    <div
      data-testid={id}
      className={cn(
        'relative flex shrink-0 items-start justify-center',
        props.compact ? 'w-2.5' : 'w-3',
      )}
      style={{ height: wireCenter + (props.disabled ? 10 : 14) }}
    >
      <div
        className={cn(
          'h-[2px] w-full',
          props.hot ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/50',
        )}
        style={{ marginTop: wireCenter - 1 }}
      />
    </div>
  )
}

function SymbolRow(props: {
  readonly inline: boolean
  readonly inHot: boolean
  readonly outHot: boolean
  readonly children: ReactNode
}) {
  return (
    <div className={cn('flex h-[20px] w-full items-center justify-center', props.inline && '[&>svg]:max-w-[104px]')}>
      {props.inline && <div className={cn('h-0.5 flex-1', props.inHot ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]')} />}
      {props.children}
      {props.inline && <div className={cn('h-0.5 flex-1', props.outHot ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]')} />}
    </div>
  )
}

function ContactGlyphSvg(props: {
  readonly mode: 'open' | 'closed' | 'rising' | 'falling'
  readonly hot: boolean
  readonly closed: boolean
}) {
  const stroke = props.hot ? 'var(--signal-run)' : 'var(--bp-ink)'
  const sw = props.closed && props.hot ? 2.5 : 1.9
  return (
    <svg
      width="100%"
      height="20"
      viewBox="0 0 96 20"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="block w-full shrink-0"
    >
      <line x1="0" y1="10" x2="39" y2="10" stroke={stroke} strokeWidth={sw} />
      <line x1="57" y1="10" x2="96" y2="10" stroke={stroke} strokeWidth={sw} />
      <line x1="39" y1="2" x2="39" y2="18" stroke={stroke} strokeWidth={sw} />
      <line x1="57" y1="2" x2="57" y2="18" stroke={stroke} strokeWidth={sw} />
      {props.mode === 'closed' && (
        <line x1="42" y1="17.5" x2="54" y2="2.5" stroke={stroke} strokeWidth={sw} />
      )}
      {props.mode === 'rising' && (
        <text
          x="48"
          y="14"
          textAnchor="middle"
          fontSize="11"
          fontWeight="700"
          fill={stroke}
          fontFamily="var(--font-mono)"
        >
          P
        </text>
      )}
      {props.mode === 'falling' && (
        <text
          x="48"
          y="14"
          textAnchor="middle"
          fontSize="11"
          fontWeight="700"
          fill={stroke}
          fontFamily="var(--font-mono)"
        >
          N
        </text>
      )}
    </svg>
  )
}

function CompareContactGlyphSvg(props: {
  readonly operatorText: string
  readonly inHot: boolean
  readonly outHot: boolean
}) {
  const strokeIn = props.inHot ? 'var(--signal-run)' : 'var(--bp-ink)'
  const strokeOut = props.outHot ? 'var(--signal-run)' : 'var(--bp-ink)'
  const swIn = props.inHot ? 2.4 : 1.9
  const swOut = props.outHot ? 2.4 : 1.9
  return (
    <svg
      width="100%"
      height="20"
      viewBox="0 0 104 20"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="block w-full shrink-0"
    >
      <line x1="0" y1="10" x2="34" y2="10" stroke={strokeIn} strokeWidth={swIn} />
      <line x1="70" y1="10" x2="104" y2="10" stroke={strokeOut} strokeWidth={swOut} />
      <line x1="34" y1="1.5" x2="34" y2="18.5" stroke={strokeOut} strokeWidth={swOut} />
      <line x1="70" y1="1.5" x2="70" y2="18.5" stroke={strokeOut} strokeWidth={swOut} />
      {props.outHot && (
        <rect x="36" y="2.5" width="32" height="15" rx="2" fill="var(--signal-run)" fillOpacity="0.18" />
      )}
      <text
        x="52"
        y="14"
        textAnchor="middle"
        fontSize="11.5"
        fontWeight="700"
        fill={strokeOut}
        fontFamily="var(--font-mono)"
      >
        {props.operatorText}
      </text>
    </svg>
  )
}

function CoilGlyphSvg(props: {
  readonly mode: string
  readonly energized: boolean
  readonly inHot: boolean
}) {
  const stroke = props.energized ? 'var(--signal-run)' : 'var(--bp-ink)'
  const sw = props.energized ? 2.5 : 1.9
  const tag =
    props.mode === 'set'
      ? 'S'
      : props.mode === 'reset'
        ? 'R'
        : props.mode === 'negated'
          ? '/'
          : props.mode === 'rising'
            ? 'P'
            : props.mode === 'falling'
              ? 'N'
              : ''
  return (
    <svg
      width="100%"
      height="20"
      viewBox="0 0 96 20"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="block w-full shrink-0"
    >
      <line
        x1="0"
        y1="10"
        x2="36"
        y2="10"
        stroke={props.inHot ? 'var(--signal-run)' : 'var(--bp-ink)'}
        strokeWidth={props.inHot ? 2.5 : 1.9}
      />
      <line
        x1="60"
        y1="10"
        x2="96"
        y2="10"
        stroke={props.energized ? 'var(--signal-run)' : 'var(--bp-ink)'}
        strokeWidth={sw}
      />
      {props.energized && (
        <ellipse cx="48" cy="10" rx="11" ry="7.5" fill="var(--signal-run)" fillOpacity="0.22" />
      )}
      <path d="M 41 2 Q 33 10 41 18" fill="none" stroke={stroke} strokeWidth={sw} />
      <path d="M 55 2 Q 63 10 55 18" fill="none" stroke={stroke} strokeWidth={sw} />
      {tag && (
        <text
          x="48"
          y="14"
          textAnchor="middle"
          fontSize="11"
          fontWeight="700"
          fill={stroke}
          fontFamily="var(--font-mono)"
        >
          {tag}
        </text>
      )}
    </svg>
  )
}

function TimerProgressArc(props: { readonly progress01: number }) {
  const r = 5.5
  const circ = 2 * Math.PI * r
  const clamped = Math.max(0, Math.min(1, props.progress01))
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="shrink-0">
      <circle
        cx="7"
        cy="7"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.2"
        strokeWidth="2"
      />
      <circle
        cx="7"
        cy="7"
        r={r}
        fill="none"
        stroke="var(--signal-run)"
        strokeWidth="2"
        strokeDasharray={circ}
        strokeDashoffset={circ * (1 - clamped)}
        transform="rotate(-90 7 7)"
      />
    </svg>
  )
}

export function LadderCanvas(props: LadderCanvasProps) {
  const [editingCommentRung, setEditingCommentRung] = useState<number | null>(null)
  const [commentDraft, setCommentDraft] = useState('')
  const [descriptionIndex, setDescriptionIndex] = useState<number | null>(null)
  const [openPickerKey, setOpenPickerKey] = useState<string | null>(null)
  const [internalCollapsed, setInternalCollapsed] = useState<ReadonlySet<number>>(() => new Set())

  const collapsedSet = props.collapsedRungs ?? internalCollapsed
  const toggleRungCollapse = (rIdx: number) => {
    if (props.onToggleCollapseRung) {
      props.onToggleCollapseRung(rIdx)
      return
    }
    setInternalCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(rIdx)) next.delete(rIdx)
      else next.add(rIdx)
      return next
    })
  }

  const diagByElementKey = new Map<string, LadderDiagnosticEntry>()
  for (const d of props.diagnostics) {
    if (d.rungIndex !== null && d.trail) {
      const k = `${d.rungIndex}:${d.trail.join('.')}`
      const prev = diagByElementKey.get(k)
      if (!prev || (prev.severity === 'warning' && d.severity === 'error')) {
        diagByElementKey.set(k, d)
      }
    }
  }

  const isGuided = props.mode === 'guided'
  const isStructureLocked = props.readOnly || props.mode === 'demo' || isGuided
  const showLive = props.onlineMonitorEnabled && props.powerFlow.running
  const rungLayouts = useMemo(() => props.rungs.map(({ elements }) => {
    const moveCount = elements.filter((item) => item.type === 'box' && item.head.toUpperCase() === 'MOVE').length
    const repeatedMoves = moveCount >= 3 || (isStructureLocked && moveCount >= 2 && elements.length >= 5)
    const inlineLabels = Boolean(props.compactBranches) && supportsInlineLabels(elements)
    return { repeatedMoves, inlineLabels, wireCenter: inlineLabels ? INLINE_WIRE_CENTER_PX : WIRE_CENTER_PX }
  }), [props.rungs, props.compactBranches, isStructureLocked])

  const renderLeaf = (
    rungIndex: number,
    trail: number[],
    el: RungItem,
    guidedBlank: GuidedBlankSpec | null,
  ) => {
    const key = `${rungIndex}:${trail.join('.')}`
    const flow: ElementPowerFlowState | undefined = showLive
      ? props.powerFlow.byElementKey.get(key)
      : undefined
    const diag = diagByElementKey.get(key)
    const selected = sameSel(props.sel, rungIndex, trail)
    const canEditThisElement =
      !props.readOnly &&
      (props.mode === 'autonomous' || (isGuided && guidedBlank !== null))
    const isLockedInGuided = isGuided && guidedBlank === null
    const elements = props.rungs[rungIndex]!.elements
    const { repeatedMoves, inlineLabels } = rungLayouts[rungIndex]!

    // -----------------------------------------------------------------------
    // 1. Contact / Coil
    // -----------------------------------------------------------------------
    if (el.type === 'contact' || el.type === 'coil') {
      const isBlank = !el.operand.trim() || el.operand.trim() === '?'
      const labels = formatElementLabels({
        operand: el.operand,
        varMap: props.varMap,
        format: props.displayFormat,
        brand: props.brand,
      })
      const baseSym = el.operand.includes('.') ? el.operand.split('.')[0]! : el.operand
      const varRow = props.varMap.get(baseSym.toUpperCase())
      const liveVal = showLive ? lookupWatchValue(props.liveWatch, el.operand) : undefined
      const liveText = showLive ? formatLiveTagValue(liveVal, varRow?.dataType) : null
      const pickerId = `${key}:op`

      const nodeCard = (
        <div
          role="button"
          tabIndex={isLockedInGuided ? -1 : 0}
          data-testid={`ld-el-${rungIndex}-${trail.join('-')}`}
          data-guided-blank={guidedBlank ? guidedBlank.id : undefined}
          data-guided-locked={isLockedInGuided ? 'true' : undefined}
          data-energized={flow?.energized ? 'true' : 'false'}
          onClick={(e) => {
            e.stopPropagation()
            if (isLockedInGuided) return
            props.onSelect({ rung: rungIndex, trail })
            if (canEditThisElement) {
              setOpenPickerKey(pickerId)
            }
          }}
          onKeyDown={(e) => {
            if (isLockedInGuided) return
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              props.onSelect({ rung: rungIndex, trail })
              if (canEditThisElement) setOpenPickerKey(pickerId)
            }
          }}
          className={cn(
            'group relative flex min-w-[96px] max-w-[144px] shrink-0 flex-col items-center rounded-sm select-none pb-1',
            isStructureLocked && 'pb-0',
            inlineLabels && 'max-w-[220px]',
            repeatedMoves && 'max-w-24',
            canEditThisElement ? 'cursor-pointer hover:bg-accent/55' : 'cursor-default',
            selected && 'ring-2 ring-primary bg-primary/8',
            guidedBlank &&
              'border border-dashed border-primary bg-primary/8 hover:bg-primary/15',
            diag?.severity === 'error' &&
              'ring-2 ring-[var(--signal-err)] bg-[var(--signal-err-bg)]/50',
            diag?.severity === 'warning' &&
              !selected &&
              'ring-1 ring-[var(--signal-warn)] bg-[var(--signal-warn-bg)]/40',
          )}
        >
          <div className={cn('flex w-full items-center px-1 pb-0.5 text-center',
            inlineLabels ? 'h-[18px] justify-center gap-1' : 'h-[34px] flex-col justify-end')}>
            {isBlank ? (
              <span className="mono text-xs font-bold leading-4 text-primary">? 待填</span>
            ) : (
              <>
                <span
                  className={cn(
                    'mono max-w-full shrink-0 truncate text-xs font-semibold leading-4',
                    labels.isUndefined
                      ? 'text-[var(--signal-err-text)]'
                      : varRow?.direction === 'INPUT'
                        ? 'text-primary'
                        : varRow?.direction === 'OUTPUT'
                          ? 'text-[var(--signal-ok-text)]'
                          : 'text-foreground',
                  )}
                >
                  {labels.top}
                </span>
                {labels.bottom && (
                  <span
                    className={cn(
                      'max-w-full truncate text-xs leading-4',
                      labels.isUndefined
                        ? 'font-semibold text-[var(--signal-err-text)]'
                        : 'text-muted-foreground',
                    )}
                  >
                    {labels.bottom}
                  </span>
                )}
              </>
            )}
          </div>

          <SymbolRow
            inline={inlineLabels}
            inHot={Boolean(el.type === 'contact' ? flow?.outFlow : flow?.inFlow)}
            outHot={Boolean(el.type === 'contact' ? flow?.outFlow : flow?.energized)}
          >
            {el.type === 'contact' ? (
              <ContactGlyphSvg
                mode={el.mode}
                hot={Boolean(flow?.outFlow)}
                closed={Boolean(flow?.closedContact)}
              />
            ) : (
              <CoilGlyphSvg
                mode={el.mode}
                energized={Boolean(flow?.energized)}
                inHot={Boolean(flow?.inFlow)}
              />
            )}
          </SymbolRow>

          {isLockedInGuided && (
            <Lock className="pointer-events-none absolute top-0.5 right-0.5 size-2.5 text-muted-foreground/45" />
          )}
        </div>
      )

      const withTooltip = (
        <LazyTooltip
          key={key}
          side="top"
          contentClassName="max-w-72 text-xs leading-relaxed"
          renderContent={() => (
            <div className="flex flex-col gap-0.5 text-background">
              <div className="flex items-center justify-between gap-3">
                <span className="mono font-semibold text-background">
                  {labels.addressText || el.operand}
                </span>
                <span className="mono text-[11px] text-background/70">
                  {varRow?.dataType ?? 'BOOL'}
                </span>
              </div>
              {labels.chineseName && (
                <span className="font-medium text-background">{labels.chineseName}</span>
              )}
              <span className="mono text-[11px] text-background/75">符号：{el.operand}</span>
              {liveText !== null && (
                <span className="mono mt-0.5 w-fit rounded-xs bg-background/15 px-1 text-[11px] font-medium text-background">
                  实时值：{liveText}
                </span>
              )}
              {guidedBlank?.hint && (
                <span className="text-[11px] text-background/90">提示：{guidedBlank.hint}</span>
              )}
              {diag && (
                <span className="text-[11px] font-medium text-background">{diag.message}</span>
              )}
            </div>
          )}
        >
          {nodeCard}
        </LazyTooltip>
      )

      if (!canEditThisElement) return withTooltip

      return (
        <LadderOperandPicker
          key={key}
          open={openPickerKey === pickerId}
          onOpenChange={(o) => setOpenPickerKey(o ? pickerId : null)}
          value={el.operand}
          brand={props.brand}
          variables={props.variables}
          valueKind="bool"
          requirePlace
          hint={guidedBlank?.hint}
          onSelect={(val) => props.onUpdateElementOperand(rungIndex, trail, val)}
        >
          {nodeCard}
        </LadderOperandPicker>
      )
    }

    // -----------------------------------------------------------------------
    // 2. TIA Portal Compact Comparison Contact (`== / <> / > / < / >= / <=`)
    // -----------------------------------------------------------------------
    const boxType = extractBoxTypeName(el, props.varTypes)
    const compareOp = COMPARE_SYMBOL_MAP[boxType]
    const boxHot = Boolean(flow?.outFlow)
    const boxInHot = Boolean(flow?.inFlow)

    if (compareOp) {
      const pin1 = el.pins.find((p) => p.name.toUpperCase() === 'IN1') ?? el.pins[0]
      const pin2 = el.pins.find((p) => p.name.toUpperCase() === 'IN2') ?? el.pins[1]
      const renderCmpOperand = (pin: typeof pin1, placement: 'top' | 'bottom') => {
        if (!pin) return <span className="text-xs text-muted-foreground">?</span>
        const val = pin.value ?? '?'
        const isPinBlank = val.trim() === '?' || !val.trim()
        const arg = formatPinArgument({
          raw: val,
          varMap: props.varMap,
          format: props.displayFormat,
          brand: props.brand,
        })
        const pinGuidedEditable =
          isGuided &&
          guidedBlank !== null &&
          (!guidedBlank.blankPinName ||
            guidedBlank.blankPinName.toUpperCase() === pin.name.toUpperCase())
        const canEditPin =
          !props.readOnly && (props.mode === 'autonomous' || pinGuidedEditable)
        const pickerId = `${key}:pin:${pin.name}`

        const opChip = (
          <div
            role={canEditPin ? 'button' : undefined}
            tabIndex={canEditPin ? 0 : undefined}
            data-testid={`ld-pin-${rungIndex}-${trail.join('-')}-${pin.name}`}
            onClick={(e) => {
              if (!canEditPin) return
              e.stopPropagation()
              props.onSelect({ rung: rungIndex, trail })
              setOpenPickerKey(pickerId)
            }}
            className={cn(
              'flex max-w-full flex-col items-center rounded-xs px-1',
              inlineLabels && placement === 'top' && 'flex-row gap-1',
              canEditPin && 'cursor-pointer hover:bg-accent',
              pinGuidedEditable && 'border border-dashed border-primary bg-primary/10',
            )}
            title={arg.fullTooltip}
          >
            {placement === 'top' && arg.secondary && (
              <span className="mono max-w-[120px] truncate text-xs leading-3.5 text-muted-foreground">
                {arg.secondary}
              </span>
            )}
            <span
              className={cn(
                'max-w-[124px] truncate text-xs leading-4 font-medium',
                isPinBlank ? 'mono font-bold text-primary' : 'text-foreground',
              )}
            >
              {arg.primary}
            </span>
          </div>
        )

        if (!canEditPin) return opChip
        return (
          <LadderOperandPicker
            open={openPickerKey === pickerId}
            onOpenChange={(o) => setOpenPickerKey(o ? pickerId : null)}
            value={val}
            brand={props.brand}
            variables={props.variables}
            valueKind="int"
            requirePlace={false}
            hint={pinGuidedEditable ? guidedBlank?.hint : undefined}
            onSelect={(nextVal) => props.onUpdateBoxPin(rungIndex, trail, pin.name, nextVal)}
          >
            {opChip}
          </LadderOperandPicker>
        )
      }

      return (
        <LazyTooltip
          key={key}
          side="top"
          contentClassName="max-w-72 text-xs leading-relaxed"
          renderContent={() => (
            <div className="flex flex-col gap-0.5 text-background">
              <span className="mono font-semibold text-background">
                比较触点 {boxType} ({compareOp})
              </span>
              <span className="text-background/75">
                左操作数：{pin1?.value ?? '?'} · 右操作数：{pin2?.value ?? '?'}
              </span>
              {showLive && flow?.liveBadge && (
                <span className="mono mt-0.5 w-fit rounded-xs bg-background/15 px-1 text-background">
                  实时比较：{flow.liveBadge} → {boxHot ? '导通 (1)' : '断开 (0)'}
                </span>
              )}
            </div>
          )}
        >
          <div
            role="button"
            tabIndex={isLockedInGuided ? -1 : 0}
            data-testid={`ld-el-${rungIndex}-${trail.join('-')}`}
            data-guided-blank={guidedBlank ? guidedBlank.id : undefined}
            data-guided-locked={isLockedInGuided ? 'true' : undefined}
            data-energized={flow?.energized ? 'true' : 'false'}
            onClick={(e) => {
              e.stopPropagation()
              if (isLockedInGuided) return
              props.onSelect({ rung: rungIndex, trail })
            }}
            className={cn(
              'relative flex min-w-[104px] max-w-[144px] shrink-0 flex-col items-center rounded-sm pb-1 select-none',
              inlineLabels && 'max-w-[220px]',
              selected && 'ring-2 ring-primary bg-primary/8',
              guidedBlank && 'border border-dashed border-primary bg-primary/5',
              diag?.severity === 'error' && 'ring-2 ring-[var(--signal-err)]',
            )}
          >
            <div className={cn('flex w-full items-end justify-center pb-0.5', inlineLabels ? 'h-[18px]' : 'h-[34px]')}>
              {renderCmpOperand(pin1, 'top')}
            </div>

            {/* 20px TIA comparison contact glyph (`┤ == ├`) */}
            <SymbolRow inline={inlineLabels} inHot={boxInHot} outHot={boxHot}>
              <CompareContactGlyphSvg
                operatorText={compareOp}
                inHot={boxInHot}
                outHot={boxHot}
              />
            </SymbolRow>

            {/* Bottom IN2 operand slot + live comparison badge */}
            <div className={cn('flex min-h-[18px] w-full items-center pt-0.5',
              isStructureLocked && /^-?\d+$/.test(pin2?.value ?? '') ? 'justify-center gap-1' : 'flex-col justify-start')}>
              {renderCmpOperand(pin2, 'bottom')}
              {showLive && flow?.liveBadge && (
                <span
                  className="mono mt-0.5 rounded-xs border border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)] px-1 text-xs leading-tight font-semibold text-[var(--signal-ok-text)]"
                  data-testid={`ld-live-${rungIndex}-${trail.join('-')}`}
                >
                  {flow.liveBadge}
                </span>
              )}
            </div>
          </div>
        </LazyTooltip>
      )
    }

    // -----------------------------------------------------------------------
    // 3. TIA Portal Left-In / Right-Out Full-Pin Function Block (TON/TOF/CTU/MOVE/ADD/...)
    // -----------------------------------------------------------------------
    const displayTitle = getDisplayBoxTitle(boxType)
    const compactMove = boxType === 'MOVE'
    const isTimer = boxType === 'TON' || boxType === 'TOF' || boxType === 'TP'
    const isCounter = boxType === 'CTU' || boxType === 'CTD' || boxType === 'CTUD'
    const fallbackSig = DEFAULT_FB_SIGNATURE[boxType]

    // Build complete ordered left (inputs) & right (outputs) pin lists from `el.resolved` without filtering `value === null`
    const explicitPinByUpper = new Map(el.pins.map((p) => [p.name.toUpperCase(), p]))
    const rawInputs: string[] = []
    const rawOutputs: string[] = []

    const pushUnique = (arr: string[], name: string) => {
      if (!arr.some((x) => x.toUpperCase() === name.toUpperCase())) arr.push(name)
    }

    if (el.func) {
      // Standard IEC functions (MOVE / ADD / SUB / MUL / DIV / conversions): EN/ENO sit on the top power rail
      pushUnique(rawInputs, 'EN')
      for (const n of el.resolved?.inputs ?? fallbackSig?.inputs ?? []) {
        if (n.toUpperCase() !== 'EN') pushUnique(rawInputs, n)
      }
      for (const p of el.pins) {
        if (!p.out && p.name.toUpperCase() !== 'EN') pushUnique(rawInputs, p.name)
      }
      pushUnique(rawOutputs, 'ENO')
      for (const n of el.resolved?.outputs ?? fallbackSig?.outputs ?? ['OUT']) {
        if (n.toUpperCase() !== 'ENO') pushUnique(rawOutputs, n)
      }
      for (const p of el.pins) {
        if (p.out && p.name.toUpperCase() !== 'ENO') pushUnique(rawOutputs, p.name)
      }
    } else {
      // IEC Function Blocks (TON / TOF / CTU): primary rail pin (`IN`/`CU`) & (`Q`) sit on row 0
      const railIn = el.resolved?.input ?? fallbackSig?.railIn ?? 'IN'
      if (railIn) pushUnique(rawInputs, railIn)
      for (const n of el.resolved?.inputs ?? fallbackSig?.inputs ?? []) {
        pushUnique(rawInputs, n)
      }
      for (const p of el.pins) {
        if (!p.out) pushUnique(rawInputs, p.name)
      }
      const railOut = el.resolved?.output ?? fallbackSig?.railOut ?? 'Q'
      if (railOut) pushUnique(rawOutputs, railOut)
      for (const n of el.resolved?.outputs ?? fallbackSig?.outputs ?? []) {
        pushUnique(rawOutputs, n)
      }
      for (const p of el.pins) {
        if (p.out) pushUnique(rawOutputs, p.name)
      }
    }

    const rowCount = Math.max(rawInputs.length, rawOutputs.length, 1)
    const chainIndex = trail[0]!
    const denseSeries = props.mode === 'demo' && trail.length === 1 && elements.length >= 3
    const linkedInput = denseSeries && sharesPinValue(elements[chainIndex - 1], el)
    const linkedOutput = denseSeries && sharesPinValue(el, elements[chainIndex + 1])
    const chained = linkedInput || linkedOutput
    const instRow = !el.func ? props.varMap.get(el.head.toUpperCase()) : undefined
    const instAddr = instRow ? formatTiaDisplayAddress(instRow.address, props.brand) : ''
    const instLabel =
      instRow &&
      instRow.deviceLabel &&
      instRow.deviceLabel !== '内部中间变量' &&
      instRow.deviceLabel !== '软 PLC 内部分配'
        ? instRow.deviceLabel
        : ''

    const renderEditablePinArg = (pinName: string, isOut: boolean) => {
      const explicitPin = explicitPinByUpper.get(pinName.toUpperCase())
      if (!explicitPin || explicitPin.value === null) {
        // Bare rail pin (`IN` / `CU` / `EN` / `Q` / `ENO`) or unconnected optional output (`ET` / `CV`)
        if (isOut && showLive && (pinName.toUpperCase() === 'ET' || pinName.toUpperCase() === 'CV')) {
          const liveMember = lookupWatchValue(props.liveWatch, `${el.head}.${pinName.toUpperCase()}`)
          const txt = formatLiveTagValue(liveMember, isTimer ? 'TON' : isCounter ? 'CTU' : undefined)
          return (
            <span
              className="mono inline-flex items-center gap-0.5 whitespace-nowrap rounded-xs border border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)] px-1 text-xs font-semibold text-[var(--signal-ok-text)]"
              data-testid={`ld-live-${rungIndex}-${trail.join('-')}`}
            >
              {isTimer && flow?.progress01 !== undefined && (
                <TimerProgressArc progress01={flow.progress01} />
              )}
              <span>{txt}</span>
            </span>
          )
        }
        return null
      }

      const val = explicitPin.value
      const isPinBlank = val.trim() === '?' || !val.trim()
      const arg = formatPinArgument({
        raw: val,
        varMap: props.varMap,
        format: props.displayFormat,
        brand: props.brand,
      })
      const pinGuidedEditable =
        isGuided &&
        guidedBlank !== null &&
        (!guidedBlank.blankPinName ||
          guidedBlank.blankPinName.toUpperCase() === explicitPin.name.toUpperCase())
      const canEditPin =
        !props.readOnly && (props.mode === 'autonomous' || pinGuidedEditable)
      const pickerId = `${key}:pin:${explicitPin.name}`
      const pinValueKind: 'bool' | 'int' | 'time' | 'any' =
        isTimer && explicitPin.name.toUpperCase() === 'PT'
          ? 'time'
          : explicitPin.name.toUpperCase() === 'R' || explicitPin.name.toUpperCase() === 'IN'
            ? 'any'
            : boxType === 'ADD' || boxType === 'SUB' || boxType === 'CTU'
              ? 'int'
              : 'any'

      const liveVal =
        isOut && showLive && !isPinBlank
          ? formatLiveTagValue(lookupWatchValue(props.liveWatch, val))
          : null

      if (linkedInput && !isOut && /^IN1?$/i.test(pinName)) {
        return (
          <span
            data-testid={`ld-pin-${rungIndex}-${trail.join('-')}-${explicitPin.name}`}
            title={arg.fullTooltip}
            aria-label={arg.fullTooltip}
            className="absolute inset-y-0 -left-3 right-0 my-auto h-[1.5px] bg-[var(--bp-ink)]/55"
          />
        )
      }

      const chip = (
        <div
          role={canEditPin ? 'button' : undefined}
          tabIndex={canEditPin ? 0 : undefined}
          data-testid={`ld-pin-${rungIndex}-${trail.join('-')}-${explicitPin.name}`}
          onClick={(e) => {
            if (!canEditPin) return
            e.stopPropagation()
            props.onSelect({ rung: rungIndex, trail })
            setOpenPickerKey(pickerId)
          }}
          className={cn(
            'inline-flex max-w-[132px] items-center gap-1 rounded-xs px-1 py-0 text-xs leading-4',
            inlineLabels && 'max-w-[240px]',
            repeatedMoves && isOut && 'grid w-[76px] grid-cols-[1fr_auto] items-center gap-x-0.5 gap-y-0 px-0.5 leading-3.5',
            chained && (isOut || arg.secondary) && 'w-[76px] flex-col gap-0 self-start px-0.5 leading-3.5',
            isOut ? 'justify-start' : 'justify-end',
            canEditPin && 'cursor-pointer hover:bg-accent',
            pinGuidedEditable && 'border border-dashed border-primary bg-primary/10',
          )}
          title={arg.fullTooltip}
        >
          <span
            className={cn(
              'max-w-full truncate font-medium',
              repeatedMoves && isOut && arg.secondary && 'col-span-2',
              isPinBlank ? 'mono font-bold text-primary' : 'text-foreground',
            )}
          >
            {arg.primary}
          </span>
          {arg.secondary && (
            <span className="mono shrink-0 text-xs leading-3.5 text-muted-foreground">
              {arg.secondary}
            </span>
          )}
          {liveVal !== null && liveVal !== '—' && (
            <span
              className="mono shrink-0 whitespace-nowrap rounded-xs border border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)] px-0.5 text-xs leading-3.5 font-semibold text-[var(--signal-ok-text)]"
              data-testid={`ld-live-${rungIndex}-${trail.join('-')}`}
            >
              ={liveVal}
            </span>
          )}
        </div>
      )

      if (!canEditPin) return chip

      return (
        <LadderOperandPicker
          open={openPickerKey === pickerId}
          onOpenChange={(o) => setOpenPickerKey(o ? pickerId : null)}
          value={val}
          brand={props.brand}
          variables={props.variables}
          valueKind={pinValueKind}
          requirePlace={explicitPin.out}
          hint={pinGuidedEditable ? guidedBlank?.hint : undefined}
          onSelect={(nextVal) => props.onUpdateBoxPin(rungIndex, trail, explicitPin.name, nextVal)}
        >
          {chip}
        </LadderOperandPicker>
      )
    }

    return (
      <div
        key={key}
        role="button"
        tabIndex={isLockedInGuided ? -1 : 0}
        data-testid={`ld-el-${rungIndex}-${trail.join('-')}`}
        data-guided-blank={guidedBlank ? guidedBlank.id : undefined}
        data-guided-locked={isLockedInGuided ? 'true' : undefined}
        data-energized={flow?.energized ? 'true' : 'false'}
        onClick={(e) => {
          e.stopPropagation()
          if (isLockedInGuided) return
          props.onSelect({ rung: rungIndex, trail })
        }}
        className={cn('relative flex shrink-0 flex-col items-stretch select-none', !chained && 'pb-1')}
      >
        {/* Top 16px instance address & Chinese name label above box */}
        <div className={cn('flex h-[16px] items-end justify-center gap-1 px-1 pb-0.5 text-xs leading-none', inlineLabels && 'hidden')}>
          {!el.func ? (
            <>
              <span className="mono font-semibold text-primary">
                {instAddr || el.head}
              </span>
              {instLabel ? (
                <span className="max-w-[150px] truncate text-muted-foreground" title={`${el.head} · ${instLabel}`}>
                  &ldquo;{instLabel}&rdquo;
                </span>
              ) : (
                <span className="mono text-muted-foreground">{el.head}</span>
              )}
            </>
          ) : (
            <span className="text-xs leading-none text-muted-foreground">IEC 指令</span>
          )}
        </div>

        {/* Left arguments + Center TIA Box + Right arguments */}
        <div className="flex items-start">
          {/* Left pin argument column */}
          <div className="flex flex-col pt-[18px]">
            {Array.from({ length: rowCount }).map((_, idx) => {
              const inName = rawInputs[idx]
              const isRailRow = idx === 0
              const argNode = inName ? renderEditablePinArg(inName, false) : null
              return (
                <div
                  key={`in-arg-${idx}`}
                  className="relative flex h-[20px] items-center justify-end"
                >
                  {isRailRow ? (
                    <div
                      className={cn(
                        'h-[2px] w-full min-w-3',
                        boxInHot ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/50',
                      )}
                    />
                  ) : inName ? (
                    <div className={cn('flex items-center', chained && idx === 1 && 'h-full')}>
                      {argNode}
                      <div className="h-[1.5px] w-2 shrink-0 bg-[var(--bp-ink)]/45" />
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>

          {/* Center TIA Function Block Box */}
          <LazyTooltip
            side="top"
            contentClassName="max-w-72 text-xs leading-relaxed"
            renderContent={() => (
              <div className="flex flex-col gap-0.5 text-background">
                <span className="mono font-semibold text-background">
                  {displayTitle}
                  {!el.func ? ` · ${instAddr || el.head}` : ''}
                </span>
                {instLabel && <span className="text-background">{instLabel}</span>}
                <span className="mono text-[11px] text-background/75">
                  输入：{rawInputs.join(', ')} · 输出：{rawOutputs.join(', ')}
                </span>
                {showLive && flow?.liveBadge && (
                  <span className="mono mt-0.5 w-fit rounded-xs bg-background/15 px-1 text-[11px] text-background">
                    实时状态：{flow.liveBadge}
                  </span>
                )}
              </div>
            )}
          >
            <div
              className={cn(
                'flex flex-col rounded-xs border bg-card text-xs',
                compactMove || chained ? 'min-w-14' : 'min-w-[92px]',
                boxHot
                  ? 'border-[var(--signal-run)] shadow-xs'
                  : 'border-[var(--bp-ink)]/60',
                selected && 'ring-2 ring-primary',
                guidedBlank && 'border-dashed border-primary bg-primary/5',
                diag?.severity === 'error' && 'ring-2 ring-[var(--signal-err)]',
              )}
            >
              {/* 17px box header (+ 1px top border = 18px exact to match left/right pt-[18px]) */}
              <div
                className={cn(
                  'flex h-[17px] items-center justify-center border-b border-border/80 px-2',
                  chained && 'px-1',
                  boxHot ? 'bg-[var(--signal-ok-bg)]' : 'bg-muted/50',
                )}
              >
                <span className="mono text-xs font-bold tracking-wide text-foreground">
                  {displayTitle}
                </span>
              </div>

              {/* Pin rows (each strictly 20px tall -> row 0 center = 16 + 18 + 10 = 44px exact!) */}
              <div className="flex flex-col">
                {Array.from({ length: rowCount }).map((_, idx) => {
                  const inName = rawInputs[idx]
                  const outName = rawOutputs[idx]
                  return (
                    <div
                      key={`box-row-${idx}`}
                      className={cn('flex h-[20px] items-center justify-between', compactMove || chained ? 'gap-1 px-1' : 'gap-3 px-1.5')}
                    >
                      <span
                        className={cn(
                          'mono text-xs font-medium',
                          idx === 0 && boxInHot
                            ? 'font-bold text-[var(--signal-run)]'
                            : 'text-muted-foreground',
                        )}
                      >
                        {inName ?? ''}
                      </span>
                      <span
                        className={cn(
                          'mono text-xs font-medium',
                          idx === 0 && boxHot
                            ? 'font-bold text-[var(--signal-run)]'
                            : 'text-muted-foreground',
                        )}
                      >
                        {outName ?? ''}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          </LazyTooltip>

          {/* Right pin output/live column */}
          <div className={cn('flex flex-col pt-[18px]', chained && 'min-h-[82px]')}>
            {Array.from({ length: rowCount }).map((_, idx) => {
              const outName = rawOutputs[idx]
              const isRailRow = idx === 0
              const argNode = outName ? renderEditablePinArg(outName, true) : null
              return (
                <div
                  key={`out-arg-${idx}`}
                  className="flex h-[20px] items-center justify-start"
                >
                  {isRailRow ? (
                    <div
                      className={cn(
                        'h-[2px] w-full min-w-3',
                        boxHot ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/50',
                      )}
                    />
                  ) : outName ? (
                    <div className={cn('flex items-center', chained && 'h-full')}>
                      <div className="h-[1.5px] w-2 shrink-0 bg-[var(--bp-ink)]/45" />
                      {argNode}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  /**
   * Renders a horizontal series of elements with exact Y=44px wire alignment and
   * zero `flex-wrap` line breaks. Parallel branches render exact vertical rails
   * aligned flush to the first & last branch wire centerlines with flexible
   * horizontal right-filler lines so unequal-width branches never float.
   */
  const renderSeries = (
    rungIndex: number,
    list: readonly RungElement[],
    home: number[],
    entryHot: boolean,
    indexOffset = 0,
    includeTrailingSlot = true,
  ): React.ReactNode => {
    let runningHot = entryHot
    const { wireCenter } = rungLayouts[rungIndex]!
    return (
      <div className="flex flex-nowrap items-start">
        <DropZoneSlot
          wireCenter={wireCenter}
          slot={{ rung: rungIndex, home, index: indexOffset }}
          activeDragging={props.isDraggingPalette}
          disabled={isStructureLocked}
          hot={showLive && runningHot}
          compact={home.length > 0}
        />
        {list.map((el, localIdx) => {
          const idx = indexOffset + localIdx
          const trail = [...home, idx]
          const key = `${rungIndex}:${trail.join('.')}`
          const flow = showLive ? props.powerFlow.byElementKey.get(key) : undefined
          const outHot = flow ? flow.outFlow : runningHot
          runningHot = outHot

          if (isBranch(el)) {
            const branchHotIn = showLive && (flow?.inFlow ?? entryHot)
            const branchHotOut = showLive && Boolean(flow?.outFlow)
            const leftRailColor = branchHotIn ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/70'
            const rightRailColor = branchHotOut ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/70'
            const isOutputCoilBranch = isTerminalOutputElement(el)
            const pathCount = el.paths.length

            return (
              <div key={key} className="flex flex-nowrap items-start">
                <div className="flex flex-col items-stretch">
                  {el.paths.map((path, pIdx) => {
                    const pathTrail = [...trail, pIdx]
                    const pathSelected = sameSel(props.sel, rungIndex, pathTrail)
                    const isFirst = pIdx === 0
                    const isLast = pIdx === pathCount - 1
                    const lastElTrail =
                      path.length > 0 ? `${rungIndex}:${[...pathTrail, path.length - 1].join('.')}` : null
                    const lastElFlow =
                      showLive && lastElTrail
                        ? props.powerFlow.byElementKey.get(lastElTrail)
                        : undefined
                    const pathOutHot = showLive
                      ? Boolean(lastElFlow ? lastElFlow.outFlow : branchHotIn)
                      : false

                    return (
                      <div
                        key={pIdx}
                        role="button"
                        tabIndex={isStructureLocked ? -1 : 0}
                        onClick={(e) => {
                          e.stopPropagation()
                          if (!isStructureLocked) {
                            props.onSelect({ rung: rungIndex, trail: pathTrail })
                          }
                        }}
                        className={cn(
                          'relative flex min-w-16 flex-nowrap items-start',
                          pathSelected && 'rounded-xs bg-primary/5 ring-1 ring-primary',
                        )}
                      >
                        {/* Left vertical branch rail segment (zero 2px gap!) */}
                        <div className="relative w-[2px] shrink-0 self-stretch">
                          {pathCount > 1 && (
                            <div
                              className={cn('absolute inset-x-0', leftRailColor)}
                              style={{
                                top: isFirst ? wireCenter - 1 : 0,
                                bottom: isLast ? undefined : 0,
                                height: isLast ? wireCenter + 1 : undefined,
                              }}
                            />
                          )}
                        </div>

                        {/* Horizontal branch entry stub */}
                        <div
                          className={cn(
                            'h-[2px] w-2 shrink-0',
                            branchHotIn ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/55',
                          )}
                          style={{ marginTop: wireCenter - 1 }}
                        />

                        {/* Branch path series content */}
                        <div className="flex flex-nowrap items-start">
                          {path.length === 0 ? (
                            <div className="flex items-start px-1 text-xs text-muted-foreground">
                              <DropZoneSlot
                                wireCenter={wireCenter}
                                slot={{ rung: rungIndex, home: pathTrail, index: 0 }}
                                activeDragging={props.isDraggingPalette}
                                disabled={isStructureLocked}
                                hot={branchHotIn}
                                compact
                              />
                              {!isStructureLocked && (
                                <span
                                  className="px-1 text-[11px] text-primary"
                                  style={{ marginTop: wireCenter - 18 }}
                                >
                                  并联支路
                                </span>
                              )}
                            </div>
                          ) : (
                            renderSeries(rungIndex, path, pathTrail, branchHotIn)
                          )}
                        </div>

                        {/* Flexible horizontal filler wire so shorter parallel branches connect flush to right merge rail */}
                        <div
                          className={cn(
                            'h-[2px] min-w-2 flex-1',
                            pathOutHot ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/55',
                          )}
                          style={{ marginTop: wireCenter - 1 }}
                        />

                        {/* Right vertical merge rail (omitted on terminal output coil branches that terminate directly into right power rail) */}
                        {!isOutputCoilBranch && (
                          <div className="relative w-[2px] shrink-0 self-stretch">
                            {pathCount > 1 && (
                              <div
                                className={cn('absolute inset-x-0', rightRailColor)}
                                style={{
                                  top: isFirst ? wireCenter - 1 : 0,
                                  bottom: isLast ? undefined : 0,
                                  height: isLast ? wireCenter + 1 : undefined,
                                }}
                              />
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
                {includeTrailingSlot && (
                  <DropZoneSlot
                    wireCenter={wireCenter}
                    slot={{ rung: rungIndex, home, index: idx + 1 }}
                    activeDragging={props.isDraggingPalette}
                    disabled={isStructureLocked}
                    hot={branchHotOut}
                    compact={home.length > 0}
                  />
                )}
              </div>
            )
          }

          const guidedBlank = isGuided
            ? findGuidedBlankSpec(props.sceneId, rungIndex, trail)
            : null

          return (
            <div key={key} className="flex flex-nowrap items-start">
              {renderLeaf(rungIndex, trail, el, guidedBlank)}
              {includeTrailingSlot && (
                <DropZoneSlot
                  wireCenter={wireCenter}
                  slot={{ rung: rungIndex, home, index: idx + 1 }}
                  activeDragging={props.isDraggingPalette}
                  disabled={isStructureLocked}
                  hot={showLive && outHot}
                  compact={home.length > 0}
                />
              )}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div
      ref={props.canvasRef}
      className="relative h-full w-full overflow-y-auto overflow-x-clip bg-[var(--bp-bg)] p-1"
      data-testid="ladder-canvas"
      onWheel={(e) => {
        if (e.ctrlKey) {
          e.preventDefault()
          props.onWheelZoom(e.deltaY)
        }
      }}
    >
      <div
        className="flex min-w-0 flex-col gap-1 origin-top-left"
        style={{
          zoom: props.zoomPct / 100,
        }}
      >
        {props.rungs.length === 0 ? (
          <div
            className="flex min-h-36 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border bg-card/70 p-6 text-center"
            data-testid="ladder-empty-state"
          >
            <p className="text-xs text-muted-foreground">
              从上方指令栏拖入或按 F2 插入第一个触点，或点击 [+ 添加网络]
            </p>
            {!isStructureLocked && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="gap-1"
                onClick={() => props.onAddRung(-1)}
                data-testid="ladder-empty-add-rung"
              >
                <Plus className="size-3.5" />
                <span>添加网络</span>
              </Button>
            )}
          </div>
        ) : (
          props.rungs.map((rung, rIdx) => {
            const rungSelected = props.sel?.rung === rIdx && props.sel.trail.length === 0
            const rungHasError = props.diagnostics.some(
              (d) => d.rungIndex === rIdx && d.severity === 'error',
            )
            const rungOutHot = showLive && Boolean(props.powerFlow.rungOutputFlow[rIdx])
            const isCollapsed = collapsedSet.has(rIdx)
            const { title: netTitle, description: netDesc } = splitRungComment(rung.comment)
            const { leadingCount, hasTrailingOutput } = splitTrailingOutputs(rung.elements)
            const leadingEls = rung.elements.slice(0, leadingCount)
            const trailingEls = rung.elements.slice(leadingCount)
            const lastLeadingKey = leadingCount > 0 ? `${rIdx}:${leadingCount - 1}` : null
            const midRailHot = showLive
              ? lastLeadingKey
                ? Boolean(props.powerFlow.byElementKey.get(lastLeadingKey)?.outFlow)
                : true
              : false

            return (
              <div
                key={rIdx}
                ref={rIdx === 2 ? props.thirdNetworkRef : undefined}
                data-testid={`ladder-rung-${rIdx}`}
                onClick={() => {
                  if (!isStructureLocked) {
                    props.onSelect({ rung: rIdx, trail: [] })
                  }
                }}
                className={cn(
                  'min-w-0 rounded-md border bg-card/95',
                  rungSelected
                    ? 'border-primary ring-1 ring-primary/40'
                    : rungHasError
                      ? 'border-[var(--signal-err-border)]'
                      : 'border-border',
                )}
              >
                {/* TIA Portal Network Header: `[chevron] 网络 N：<加粗标题>` */}
                <div className={cn('flex items-center justify-between gap-2 border-b border-border/70 bg-muted/35 px-2',
                  isStructureLocked ? 'min-h-5' : 'min-h-6')}>
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      className="size-5 shrink-0"
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleRungCollapse(rIdx)
                      }}
                      aria-label={isCollapsed ? `展开网络 ${rIdx + 1}` : `折叠网络 ${rIdx + 1}`}
                      data-testid={`ladder-rung-collapse-${rIdx}`}
                    >
                      {isCollapsed ? (
                        <ChevronRight className="size-3.5 text-muted-foreground" />
                      ) : (
                        <ChevronDown className="size-3.5 text-muted-foreground" />
                      )}
                    </Button>

                    <Badge variant="secondary" className="mono h-5 shrink-0 px-1.5 text-xs font-semibold">
                      网络 {rIdx + 1}
                    </Badge>

                    {editingCommentRung === rIdx && !isStructureLocked ? (
                      <Textarea
                        value={commentDraft}
                        onChange={(e) => setCommentDraft(e.target.value)}
                        onBlur={() => {
                          props.onUpdateComment(rIdx, commentDraft)
                          setEditingCommentRung(null)
                        }}
                        onKeyDown={(e) => {
                          e.stopPropagation()
                          if (e.nativeEvent.isComposing) return
                          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                            e.preventDefault()
                            e.currentTarget.blur()
                          } else if (e.key === 'Escape') {
                            setEditingCommentRung(null)
                          }
                        }}
                        autoFocus
                        className="my-1 min-h-16 max-w-xl text-xs"
                        placeholder="输入网络标题（支持换行写工艺说明）…"
                      />
                    ) : (
                      <span
                        role={!isStructureLocked ? 'button' : undefined}
                        tabIndex={!isStructureLocked ? 0 : undefined}
                        onClick={(e) => {
                          if (isStructureLocked) return
                          e.stopPropagation()
                          setCommentDraft(rung.comment)
                          setEditingCommentRung(rIdx)
                        }}
                        className={cn(
                          'truncate text-xs font-semibold',
                          netTitle ? 'text-foreground' : 'font-normal text-muted-foreground/75',
                          !isStructureLocked && 'cursor-text hover:underline',
                        )}
                        data-testid={`ladder-rung-title-${rIdx}`}
                      >
                        {netTitle || (isStructureLocked ? `网络 ${rIdx + 1}` : '点击添加网络标题与工艺说明…')}
                      </span>
                    )}
                  </div>

                  {netDesc && (
                    <Button type="button" size="xs" variant="ghost" className="h-5 gap-1 text-xs text-muted-foreground"
                      aria-expanded={!isCollapsed && descriptionIndex === rIdx} disabled={isCollapsed}
                      onClick={(event) => {
                        event.stopPropagation()
                        setDescriptionIndex(descriptionIndex === rIdx ? null : rIdx)
                      }}>
                      工艺说明 <ChevronDown className={cn('size-3', descriptionIndex === rIdx && 'rotate-180')} />
                    </Button>
                  )}
                  {!isStructureLocked && (
                    <div
                      className="flex shrink-0 items-center gap-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <LazyTooltip side="top" renderContent={() => '在当前网络生成并联分支'}>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          onClick={() => props.onOpenBranch({ rung: rIdx, trail: [] })}
                          aria-label="在此网络生成并联分支"
                        >
                          <GitBranch className="size-3" />
                        </Button>
                      </LazyTooltip>
                      <LazyTooltip side="top" renderContent={() => '上移网络'}>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          disabled={rIdx === 0}
                          onClick={() => props.onMoveRung(rIdx, -1)}
                          aria-label="上移网络"
                        >
                          <ArrowUp className="size-3" />
                        </Button>
                      </LazyTooltip>
                      <LazyTooltip side="top" renderContent={() => '下移网络'}>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          disabled={rIdx === props.rungs.length - 1}
                          onClick={() => props.onMoveRung(rIdx, 1)}
                          aria-label="下移网络"
                        >
                          <ArrowDown className="size-3" />
                        </Button>
                      </LazyTooltip>
                      <LazyTooltip side="top" renderContent={() => '复制当前网络'}>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          onClick={() => props.onCopyRung(rIdx)}
                          aria-label="复制网络"
                        >
                          <Copy className="size-3" />
                        </Button>
                      </LazyTooltip>
                      {props.hasCopiedRung && (
                        <LazyTooltip side="top" renderContent={() => '在下方粘贴网络'}>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            onClick={() => props.onPasteRung(rIdx)}
                            aria-label="在下方粘贴网络"
                          >
                            <ClipboardPaste className="size-3" />
                          </Button>
                        </LazyTooltip>
                      )}
                      <LazyTooltip side="top" renderContent={() => '在下方插入空白网络'}>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          onClick={() => props.onAddRung(rIdx)}
                          aria-label="下方插入新网络"
                        >
                          <Plus className="size-3" />
                        </Button>
                      </LazyTooltip>
                      <LazyTooltip side="top" renderContent={() => '删除当前网络'}>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          onClick={() => props.onDeleteRung(rIdx)}
                          aria-label="删除网络"
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="size-3" />
                        </Button>
                      </LazyTooltip>
                    </div>
                  )}
                </div>

                {/* Collapsible TIA multi-line process/step description banner */}
                {!isCollapsed && netDesc && descriptionIndex === rIdx && (
                  <div
                    className="border-b border-border/50 bg-muted/15 px-3 py-1 text-xs leading-relaxed whitespace-pre-line text-muted-foreground"
                    data-testid={`ladder-rung-desc-${rIdx}`}
                  >
                    {netDesc}
                  </div>
                )}

                {/* Rung body between Left Power Rail and Right Power Rail (hidden when collapsed) */}
                {!isCollapsed && (
                  <div className={cn('flex min-h-[58px] flex-nowrap items-stretch overflow-x-auto px-2',
                    isStructureLocked ? 'py-px' : 'py-0.5')}>
                    {/* Left power rail */}
                    <div
                      className={cn(
                        'w-[3px] shrink-0 self-stretch rounded-full',
                        showLive ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/75',
                      )}
                      data-testid={`ladder-left-rail-${rIdx}`}
                    />

                    {/* Leading logic chain */}
                    {rung.elements.length === 0 ? (
                      <div className="flex flex-1 items-start">
                        <DropZoneSlot
                          slot={{ rung: rIdx, home: [], index: 0 }}
                          activeDragging={props.isDraggingPalette}
                          disabled={isStructureLocked}
                          hot={showLive}
                        />
                        <span
                          className="px-2 text-xs text-muted-foreground"
                          style={{ marginTop: WIRE_CENTER_PX - 9 }}
                        >
                          {isStructureLocked
                            ? '空网络'
                            : '空网络 · 从上方指令栏拖入或点击/按 F2 插入触点'}
                        </span>
                      </div>
                    ) : (
                      <>
                        {leadingEls.length > 0 && (
                          <div className="shrink-0">
                            {renderSeries(rIdx, leadingEls, [], showLive, 0, true)}
                          </div>
                        )}

                        {/* Flexible mid-rail connecting logic chain cleanly to right-rail-aligned coils */}
                        <div
                          className={cn(
                            'h-[2px] min-w-5 flex-1',
                            (hasTrailingOutput ? midRailHot : rungOutHot)
                              ? 'bg-[var(--signal-run)]'
                              : 'bg-[var(--bp-ink)]/50',
                          )}
                          style={{ marginTop: rungLayouts[rIdx]!.wireCenter - 1 }}
                        />

                        {/* Right-rail-aligned output coils / output coil parallel branch */}
                        {hasTrailingOutput && (
                          <div className="shrink-0">
                            {renderSeries(
                              rIdx,
                              trailingEls,
                              [],
                              midRailHot,
                              leadingCount,
                              false,
                            )}
                          </div>
                        )}
                      </>
                    )}

                    {/* Right power rail */}
                    <div
                      className={cn(
                        'w-[3px] shrink-0 self-stretch rounded-full',
                        rungOutHot ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/75',
                      )}
                    />
                  </div>
                )}
              </div>
            )
          })
        )}

        {/* Bottom [+ 添加网络] button */}
        {!isStructureLocked && props.rungs.length > 0 && (
          <div className="pt-0.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="gap-1 text-xs"
              onClick={() => props.onAddRung(props.rungs.length - 1)}
              data-testid="ladder-add-rung-btn"
            >
              <Plus className="size-3.5" />
              <span>添加网络</span>
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
