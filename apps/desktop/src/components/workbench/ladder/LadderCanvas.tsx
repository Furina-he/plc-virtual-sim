import { useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import type { PlcBrand } from '@plc-sim/core'
import {
  isBranch,
  type DropSlot,
  type LadderSel,
  type Rung,
  type RungElement,
  type RungItem,
} from '@plc-sim/plc-runtime'
import type { LadderDiagnosticEntry } from '@plc-sim/sim-worker'
import {
  findGuidedBlankSpec,
  type GuidedBlankSpec,
} from '@plc-sim/training-packs'
import {
  ArrowDown,
  ArrowUp,
  ClipboardPaste,
  Copy,
  GitBranch,
  Lock,
  Plus,
  Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { LadderOperandPicker } from './LadderOperandPicker'
import {
  extractBoxTypeName,
  formatElementLabels,
  getDisplayBoxTitle,
  type ElementPowerFlowState,
  type LadderDisplayFormat,
  type LadderPowerFlowSnapshot,
  type LadderVariableRow,
} from './ladder-model'

export interface LadderCanvasProps {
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
  readonly onlineMonitorEnabled: boolean
  readonly hasCopiedRung: boolean
  readonly isDraggingPalette: boolean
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

function DropZoneSlot(props: {
  readonly slot: DropSlot
  readonly activeDragging: boolean
  readonly disabled: boolean
  readonly hot: boolean
  readonly compact?: boolean
}) {
  const id = `ld-slot:${props.slot.rung}:${props.slot.home.join('.')}:${props.slot.index}`
  const { isOver, setNodeRef } = useDroppable({
    id,
    disabled: props.disabled,
    data: { slot: props.slot },
  })

  return (
    <div
      ref={setNodeRef}
      data-testid={id}
      className={cn(
        'relative flex shrink-0 items-center justify-center',
        props.compact ? 'h-7 w-2' : 'h-7 w-2.5',
        props.activeDragging && !props.disabled && 'w-6',
      )}
    >
      <div
        className={cn(
          'h-[2px] w-full',
          props.hot ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/45',
        )}
      />
      {props.activeDragging && !props.disabled && (
        <div
          className={cn(
            'pointer-events-none absolute inset-y-2 inset-x-0.5 rounded-sm border border-dashed',
            isOver
              ? 'border-primary bg-primary/25'
              : 'border-primary/40 bg-primary/5',
          )}
        />
      )}
    </div>
  )
}

function ContactGlyphSvg(props: {
  readonly mode: 'open' | 'closed' | 'rising' | 'falling'
  readonly hot: boolean
  readonly closed: boolean
}) {
  const stroke = props.hot ? 'var(--signal-run)' : 'var(--bp-ink)'
  const sw = props.closed && props.hot ? 2.5 : 1.8
  return (
    <svg width="100%" height="15" viewBox="0 0 76 15" preserveAspectRatio="none" aria-hidden="true" className="block w-full shrink-0">
      <line x1="0" y1="7.5" x2="30" y2="7.5" stroke={stroke} strokeWidth={sw} />
      <line x1="46" y1="7.5" x2="76" y2="7.5" stroke={stroke} strokeWidth={sw} />
      <line x1="30" y1="1.5" x2="30" y2="13.5" stroke={stroke} strokeWidth={sw} />
      <line x1="46" y1="1.5" x2="46" y2="13.5" stroke={stroke} strokeWidth={sw} />
      {props.mode === 'closed' && (
        <line x1="33" y1="13" x2="43" y2="2" stroke={stroke} strokeWidth={sw} />
      )}
      {props.mode === 'rising' && (
        <text
          x="38"
          y="11"
          textAnchor="middle"
          fontSize="9"
          fontWeight="700"
          fill={stroke}
          fontFamily="var(--font-mono)"
        >
          P
        </text>
      )}
      {props.mode === 'falling' && (
        <text
          x="38"
          y="11"
          textAnchor="middle"
          fontSize="9"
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

function CoilGlyphSvg(props: {
  readonly mode: string
  readonly energized: boolean
  readonly inHot: boolean
}) {
  const stroke = props.energized ? 'var(--signal-run)' : 'var(--bp-ink)'
  const sw = props.energized ? 2.4 : 1.8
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
    <svg width="100%" height="15" viewBox="0 0 76 15" preserveAspectRatio="none" aria-hidden="true" className="block w-full shrink-0">
      <line
        x1="0"
        y1="7.5"
        x2="28"
        y2="7.5"
        stroke={props.inHot ? 'var(--signal-run)' : 'var(--bp-ink)'}
        strokeWidth={props.inHot ? 2.4 : 1.8}
      />
      <line
        x1="48"
        y1="7.5"
        x2="76"
        y2="7.5"
        stroke={props.energized ? 'var(--signal-run)' : 'var(--bp-ink)'}
        strokeWidth={sw}
      />
      {props.energized && (
        <ellipse cx="38" cy="7.5" rx="9" ry="6" fill="var(--signal-run)" fillOpacity="0.24" />
      )}
      <path d="M 32 1.5 Q 26 7.5 32 13.5" fill="none" stroke={stroke} strokeWidth={sw} />
      <path d="M 44 1.5 Q 50 7.5 44 13.5" fill="none" stroke={stroke} strokeWidth={sw} />
      {tag && (
        <text
          x="38"
          y="11"
          textAnchor="middle"
          fontSize="9"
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
  const r = 6
  const circ = 2 * Math.PI * r
  const clamped = Math.max(0, Math.min(1, props.progress01))
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0">
      <circle
        cx="8"
        cy="8"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.2"
        strokeWidth="2"
      />
      <circle
        cx="8"
        cy="8"
        r={r}
        fill="none"
        stroke="var(--signal-run)"
        strokeWidth="2"
        strokeDasharray={circ}
        strokeDashoffset={circ * (1 - clamped)}
        transform="rotate(-90 8 8)"
      />
    </svg>
  )
}

export function LadderCanvas(props: LadderCanvasProps) {
  const [editingCommentRung, setEditingCommentRung] = useState<number | null>(null)
  const [commentDraft, setCommentDraft] = useState('')
  const [openPickerKey, setOpenPickerKey] = useState<string | null>(null)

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

    if (el.type === 'contact' || el.type === 'coil') {
      const isBlank = !el.operand.trim() || el.operand.trim() === '?'
      const labels = formatElementLabels({
        operand: el.operand,
        varMap: props.varMap,
        format: props.displayFormat,
      })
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
            'group relative flex min-w-[78px] max-w-[116px] flex-col items-center rounded-sm px-0 py-0.5 select-none',
            canEditThisElement ? 'cursor-pointer hover:bg-accent/60' : 'cursor-default',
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
          {/* Top label */}
          <span
            className={cn(
              'max-w-full truncate px-1 text-[10px] font-medium leading-tight',
              isBlank
                ? 'mono font-bold text-primary'
                : labels.isUndefined
                  ? 'text-[var(--signal-err-text)]'
                  : 'text-foreground',
            )}
            title={guidedBlank?.hint ?? labels.top}
          >
            {isBlank ? '? 待填' : labels.top}
          </span>

          {/* Symbol SVG */}
          <div className="flex w-full items-center justify-center">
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
          </div>

          {/* Bottom address */}
          {labels.bottom && (
            <span
              className={cn(
                'mono max-w-full truncate text-[10px] leading-tight',
                labels.isUndefined
                  ? 'font-semibold text-[var(--signal-err-text)]'
                  : 'text-muted-foreground',
              )}
            >
              {labels.bottom}
            </span>
          )}

          {isLockedInGuided && (
            <Lock className="pointer-events-none absolute top-0.5 right-0.5 size-2.5 text-muted-foreground/45" />
          )}
        </div>
      )

      if (!canEditThisElement) return nodeCard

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

    // Box element (TON / TOF / CTU / EQ..LE / MOVE / ADD / SUB / Phase-2 read-only boxes)
    const boxType = extractBoxTypeName(el, props.varTypes)
    const displayTitle = getDisplayBoxTitle(boxType)
    const isTimer = boxType === 'TON' || boxType === 'TOF' || boxType === 'TP'
    const isCompare = ['EQ', 'NE', 'GT', 'LT', 'GE', 'LE'].includes(boxType)
    const visiblePins = el.pins.filter((p) => p.value !== null)
    const boxHot = Boolean(flow?.outFlow)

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
        className={cn(
          'relative flex min-w-[116px] max-w-[232px] flex-col rounded-sm border bg-card text-xs',
          boxHot
            ? 'border-[var(--signal-run)] shadow-xs'
            : 'border-[var(--bp-ink)]/45',
          selected && 'ring-2 ring-primary',
          guidedBlank && 'border-dashed border-primary bg-primary/5',
          diag?.severity === 'error' && 'ring-2 ring-[var(--signal-err)]',
        )}
      >
        {/* Box header (embeds instance name & live ET/CV/value inline so it never collides with rung title) */}
        <div
          className={cn(
            'flex items-center justify-between gap-1.5 border-b border-border/70 px-1.5 py-0.5',
            boxHot ? 'bg-[var(--signal-ok-bg)]' : 'bg-muted/40',
          )}
        >
          <span className="flex min-w-0 items-center gap-1">
            <span className="mono shrink-0 font-bold text-foreground">{displayTitle}</span>
            {!el.func && (
              <span className="mono truncate text-xs text-muted-foreground" title={el.head}>
                {el.head}
              </span>
            )}
          </span>
          {showLive && flow?.liveBadge && (
            <span
              className="mono inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xs border border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)] px-1 py-0 text-xs leading-tight font-semibold text-[var(--signal-ok-text)]"
              data-testid={`ld-live-${rungIndex}-${trail.join('-')}`}
              title={!el.func ? `${el.head} · ${flow.liveBadge}` : flow.liveBadge}
            >
              {boxType === 'TON' && flow.progress01 !== undefined && (
                <TimerProgressArc progress01={flow.progress01} />
              )}
              <span>{flow.liveBadge}</span>
            </span>
          )}
        </div>

        {/* Box pins */}
        <div className="flex flex-col gap-0.5 px-1.5 py-0.5">
          {visiblePins.map((pin) => {
            const val = pin.value ?? '?'
            const isPinBlank = val.trim() === '?' || !val.trim()
            const pinGuidedEditable =
              isGuided &&
              guidedBlank !== null &&
              (!guidedBlank.blankPinName ||
                guidedBlank.blankPinName.toUpperCase() === pin.name.toUpperCase())
            const canEditPin =
              !props.readOnly && (props.mode === 'autonomous' || pinGuidedEditable)
            const pickerId = `${key}:pin:${pin.name}`
            const pinValueKind: 'bool' | 'int' | 'time' | 'any' =
              isTimer && pin.name.toUpperCase() === 'PT'
                ? 'time'
                : pin.name.toUpperCase() === 'R' || pin.name.toUpperCase() === 'IN'
                  ? 'any'
                  : isCompare || boxType === 'ADD' || boxType === 'SUB' || boxType === 'CTU'
                    ? 'int'
                    : 'any'

            const pinRow = (
              <div
                key={pin.name}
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
                  'flex items-center justify-between gap-1 rounded-xs px-1 py-0.5 text-[11px]',
                  canEditPin && 'cursor-pointer hover:bg-accent',
                  pinGuidedEditable && 'border border-dashed border-primary bg-primary/10',
                )}
              >
                <span className="mono text-[10px] text-muted-foreground">
                  {pin.name}
                  {pin.out ? '⇒' : ':'}
                </span>
                <span
                  className={cn(
                    'mono max-w-[84px] truncate font-medium',
                    isPinBlank ? 'font-bold text-primary' : 'text-foreground',
                  )}
                  title={val}
                >
                  {isPinBlank ? '? 待填' : val}
                </span>
              </div>
            )

            if (!canEditPin) return pinRow

            return (
              <LadderOperandPicker
                key={pin.name}
                open={openPickerKey === pickerId}
                onOpenChange={(o) => setOpenPickerKey(o ? pickerId : null)}
                value={val}
                brand={props.brand}
                variables={props.variables}
                valueKind={pinValueKind}
                requirePlace={pin.out}
                hint={pinGuidedEditable ? guidedBlank?.hint : undefined}
                onSelect={(nextVal) => props.onUpdateBoxPin(rungIndex, trail, pin.name, nextVal)}
              >
                {pinRow}
              </LadderOperandPicker>
            )
          })}
        </div>
      </div>
    )
  }

  const renderSeries = (
    rungIndex: number,
    list: readonly RungElement[],
    home: number[],
    entryHot: boolean,
  ): React.ReactNode => {
    let runningHot = entryHot
    return (
      <div className="flex flex-wrap items-center gap-y-2">
        <DropZoneSlot
          slot={{ rung: rungIndex, home, index: 0 }}
          activeDragging={props.isDraggingPalette}
          disabled={isStructureLocked}
          hot={showLive && runningHot}
          compact={home.length > 0}
        />
        {list.map((el, idx) => {
          const trail = [...home, idx]
          const key = `${rungIndex}:${trail.join('.')}`
          const flow = showLive ? props.powerFlow.byElementKey.get(key) : undefined
          const outHot = flow ? flow.outFlow : runningHot
          runningHot = outHot

          if (isBranch(el)) {
            const branchHotIn = showLive && (flow?.inFlow ?? entryHot)
            const branchHotOut = showLive && Boolean(flow?.outFlow)
            return (
              <div key={key} className="flex items-center">
                <div
                  className="flex flex-col gap-0.5 border-x-2 px-0.5 py-0.5"
                  style={{
                    borderLeftColor: branchHotIn ? 'var(--signal-run)' : 'var(--bp-ink)',
                    borderRightColor: branchHotOut ? 'var(--signal-run)' : 'var(--bp-ink)',
                  }}
                >
                  {el.paths.map((path, pIdx) => {
                    const pathTrail = [...trail, pIdx]
                    const pathSelected = sameSel(props.sel, rungIndex, pathTrail)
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
                          'flex min-h-6 min-w-14 items-center rounded-xs',
                          pathSelected && 'ring-1 ring-primary bg-primary/5',
                        )}
                      >
                        {path.length === 0 ? (
                          <div className="flex items-center px-1 text-[11px] text-muted-foreground">
                            <DropZoneSlot
                              slot={{ rung: rungIndex, home: pathTrail, index: 0 }}
                              activeDragging={props.isDraggingPalette}
                              disabled={isStructureLocked}
                              hot={branchHotIn}
                            />
                            {!isStructureLocked && (
                              <span className="px-1 text-[10px] text-primary">并联支路</span>
                            )}
                          </div>
                        ) : (
                          renderSeries(rungIndex, path, pathTrail, branchHotIn)
                        )}
                      </div>
                    )
                  })}
                </div>
                <DropZoneSlot
                  slot={{ rung: rungIndex, home, index: idx + 1 }}
                  activeDragging={props.isDraggingPalette}
                  disabled={isStructureLocked}
                  hot={branchHotOut}
                  compact={home.length > 0}
                />
              </div>
            )
          }

          const guidedBlank = isGuided
            ? findGuidedBlankSpec(props.sceneId, rungIndex, trail)
            : null

          return (
            <div key={key} className="flex items-center">
              {renderLeaf(rungIndex, trail, el, guidedBlank)}
              <DropZoneSlot
                slot={{ rung: rungIndex, home, index: idx + 1 }}
                activeDragging={props.isDraggingPalette}
                disabled={isStructureLocked}
                hot={showLive && outHot}
                compact={home.length > 0}
              />
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div
      className="relative h-full w-full overflow-x-hidden overflow-y-auto bg-[var(--bp-bg)] p-1.5"
      data-testid="ladder-canvas"
      onWheel={(e) => {
        if (e.ctrlKey) {
          e.preventDefault()
          props.onWheelZoom(e.deltaY)
        }
      }}
    >
      <div
        className="flex flex-col gap-1 origin-top-left"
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
              从左侧调色板拖入或按 F2 插入第一个触点，或点击 [+ 添加网络]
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

            return (
              <div
                key={rIdx}
                data-testid={`ladder-rung-${rIdx}`}
                onClick={() => {
                  if (!isStructureLocked) {
                    props.onSelect({ rung: rIdx, trail: [] })
                  }
                }}
                className={cn(
                  'rounded-md border bg-card/90',
                  rungSelected
                    ? 'border-primary ring-1 ring-primary/40'
                    : rungHasError
                      ? 'border-[var(--signal-err-border)]'
                      : 'border-border',
                )}
              >
                {/* Rung header bar */}
                <div className="flex h-5 items-center justify-between gap-2 border-b border-border/60 bg-muted/25 px-2">
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <Badge variant="secondary" className="mono h-4 shrink-0 px-1.5 text-[10px]">
                      网络 {rIdx + 1}
                    </Badge>
                    {editingCommentRung === rIdx && !isStructureLocked ? (
                      <Input
                        value={commentDraft}
                        onChange={(e) => setCommentDraft(e.target.value)}
                        onBlur={() => {
                          props.onUpdateComment(rIdx, commentDraft)
                          setEditingCommentRung(null)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            props.onUpdateComment(rIdx, commentDraft)
                            setEditingCommentRung(null)
                          } else if (e.key === 'Escape') {
                            setEditingCommentRung(null)
                          }
                        }}
                        autoFocus
                        className="h-5 max-w-80 text-xs"
                        placeholder="输入网络工艺注释…"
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
                          'truncate text-xs',
                          rung.comment ? 'text-foreground' : 'text-muted-foreground/70',
                          !isStructureLocked && 'cursor-text hover:underline',
                        )}
                      >
                        {rung.comment || (isStructureLocked ? '' : '点击添加网络注释…')}
                      </span>
                    )}
                  </div>

                  {!isStructureLocked && (
                    <div
                      className="flex shrink-0 items-center gap-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            onClick={() => props.onOpenBranch({ rung: rIdx, trail: [] })}
                            aria-label="在此网络生成并联分支"
                          >
                            <GitBranch className="size-3" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top">在当前网络生成并联分支</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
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
                        </TooltipTrigger>
                        <TooltipContent side="top">上移网络</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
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
                        </TooltipTrigger>
                        <TooltipContent side="top">下移网络</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            onClick={() => props.onCopyRung(rIdx)}
                            aria-label="复制网络"
                          >
                            <Copy className="size-3" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top">复制当前网络</TooltipContent>
                      </Tooltip>
                      {props.hasCopiedRung && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              onClick={() => props.onPasteRung(rIdx)}
                              aria-label="在下方粘贴网络"
                            >
                              <ClipboardPaste className="size-3" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="top">在下方粘贴网络</TooltipContent>
                        </Tooltip>
                      )}
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            onClick={() => props.onAddRung(rIdx)}
                            aria-label="下方插入新网络"
                          >
                            <Plus className="size-3" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top">在下方插入空白网络</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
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
                        </TooltipTrigger>
                        <TooltipContent side="top">删除当前网络</TooltipContent>
                      </Tooltip>
                    </div>
                  )}
                </div>

                {/* Rung body between Left Power Rail and Right Power Rail */}
                <div className="flex min-h-[36px] items-center px-2 py-0">
                  {/* Left power rail */}
                  <div
                    className={cn(
                      'w-[3px] shrink-0 self-stretch rounded-full',
                      showLive ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/70',
                    )}
                    data-testid={`ladder-left-rail-${rIdx}`}
                  />

                  {/* Rung elements (shrink-0 so tail rail wire connects seamlessly without gaps) */}
                  <div className="min-w-0 max-w-full shrink-0">
                    {rung.elements.length === 0 ? (
                      <div className="flex items-center">
                        <DropZoneSlot
                          slot={{ rung: rIdx, home: [], index: 0 }}
                          activeDragging={props.isDraggingPalette}
                          disabled={isStructureLocked}
                          hot={showLive}
                        />
                        <span className="px-2 text-xs text-muted-foreground">
                          {isStructureLocked
                            ? '空网络'
                            : '空网络 · 从调色板拖入或点击/按 F2 插入触点'}
                        </span>
                      </div>
                    ) : (
                      renderSeries(rIdx, rung.elements, [], showLive)
                    )}
                  </div>

                  {/* Connecting tail line to right power rail */}
                  <div
                    className={cn(
                      'h-[2px] min-w-3 flex-1',
                      rungOutHot ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/45',
                    )}
                  />

                  {/* Right power rail */}
                  <div
                    className={cn(
                      'w-[3px] shrink-0 self-stretch rounded-full',
                      rungOutHot ? 'bg-[var(--signal-run)]' : 'bg-[var(--bp-ink)]/70',
                    )}
                  />
                </div>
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
