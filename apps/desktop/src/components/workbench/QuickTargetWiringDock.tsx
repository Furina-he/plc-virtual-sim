import { useEffect, useMemo, useState } from 'react'
import { terminalKey } from '@plc-sim/core'
import type { KeyboardFocusItem } from '@plc-sim/scene-3d'
import { ChevronRight, Link2, ListFilter, Search, Sparkles, Wrench, X } from 'lucide-react'
import { motion } from 'motion/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { GuidedNextWireHint } from '@/guidance/guidance-engine'
import { cn } from '@/lib/utils'

export interface QuickTargetWiringDockProps {
  readonly startTerminal: {
    readonly componentId: string
    readonly terminalId: string
    readonly label: string
  }
  readonly terminals: readonly KeyboardFocusItem[]
  readonly wireCountByTerminal: ReadonlyMap<string, number>
  readonly continuousMode: boolean
  readonly showGuidedSuggestion: boolean
  readonly nextWireHint: GuidedNextWireHint | null
  readonly isDraggingWire?: boolean
  readonly autoOpen?: boolean
  readonly needsStrictWirePrep?: boolean
  readonly onOneClickWirePrep?: () => void
  readonly onOneClickPrepAndSelectTarget?: (componentId: string, terminalId: string) => void
  readonly onToggleAutoOpen?: () => void
  readonly onToggleContinuous: () => void
  readonly onHoverTarget: (terminalKeyOrNull: string | null) => void
  readonly onSelectTarget: (componentId: string, terminalId: string) => void
  readonly onCancel: () => void
}

/**
 * Right-Edge Non-Occluding Quick-Target Wiring Strip (`ADR-009` / `P7d`).
 *
 * - In guided mode defaults to a compact single-row non-occluding target capsule (`autoOpen = false`),
 *   keeping adjacent 3D devices (`QF1 / FU1`) fully unobstructed; expands to full `244px` grouped list on demand.
 * - Automatically hidden while actively dragging a wire (`isDraggingWire`).
 * - Supports inline `[一键预制]` in strict construction mode and `Escape` cancel even while filter input is focused.
 */
export function QuickTargetWiringDock(props: QuickTargetWiringDockProps) {
  const [filter, setFilter] = useState('')
  const [collapsed, setCollapsed] = useState(!(props.autoOpen ?? false))
  const startKey = terminalKey(props.startTerminal.componentId, props.startTerminal.terminalId)

  useEffect(() => {
    setCollapsed(!(props.autoOpen ?? false))
  }, [startKey, props.autoOpen])

  const recommendedTargetKey = useMemo(() => {
    if (!props.showGuidedSuggestion || !props.nextWireHint) return null
    if (props.nextWireHint.fromKey === startKey) return props.nextWireHint.toKey
    if (props.nextWireHint.toKey === startKey) return props.nextWireHint.fromKey
    return null
  }, [props.showGuidedSuggestion, props.nextWireHint, startKey])

  const candidates = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return props.terminals.filter((t) => {
      if (!t.terminalId) return false
      if (t.id === startKey) return false
      if (!q) return true
      return (
        t.label.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        t.componentId.toLowerCase().includes(q) ||
        t.terminalId.toLowerCase().includes(q)
      )
    })
  }, [props.terminals, startKey, filter])

  const recommendedItem = useMemo(
    () =>
      recommendedTargetKey
        ? candidates.find((c) => c.id === recommendedTargetKey) ?? null
        : null,
    [candidates, recommendedTargetKey],
  )

  const groupedByDevice = useMemo(() => {
    const map = new Map<string, { designator: string; items: KeyboardFocusItem[] }>()
    for (const item of candidates) {
      if (recommendedItem && item.id === recommendedItem.id) continue
      const des = item.label.split(/[·:\s]/)[0] || item.componentId.toUpperCase()
      const existing = map.get(item.componentId)
      if (existing) {
        existing.items.push(item)
      } else {
        map.set(item.componentId, { designator: des, items: [item] })
      }
    }
    return Array.from(map.entries())
  }, [candidates, recommendedItem])

  // Auto-hide completely while actively drag-wiring in 3D so the cabinet stays 100% unobstructed
  if (props.isDraggingWire) {
    return null
  }

  if (collapsed) {
    return (
      <motion.div
        initial={{ opacity: 0, x: 10 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 10 }}
        transition={{ duration: 0.14, ease: 'easeOut' }}
        className="pointer-events-auto absolute top-12 right-2.5 z-20 flex max-w-[calc(100%-24px)] items-center gap-1 rounded-md border border-border bg-popover/95 px-2 py-1 shadow-md"
        data-testid="quick-target-dock-collapsed"
        role="region"
        aria-label="快捷选终点胶囊"
      >
        <Badge variant="secondary" className="mono h-6 shrink-0 gap-1 rounded-sm px-1.5 text-xs text-primary">
          <Link2 className="size-3 shrink-0" />
          <span>{props.startTerminal.label}</span>
        </Badge>

        {props.needsStrictWirePrep && props.onOneClickWirePrep && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            data-testid="quick-target-inline-prep"
            className="h-6 shrink-0 gap-1 border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-2 text-xs text-[var(--signal-warn-text)] hover:bg-[var(--signal-warn-bg)]/80"
            onClick={props.onOneClickWirePrep}
          >
            <Wrench className="size-3" />
            <span>一键预制</span>
          </Button>
        )}

        {recommendedItem ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="xs"
                variant="default"
                data-testid="quick-target-recommended-btn"
                className="mono h-6 shrink-0 gap-1 px-2 text-xs"
                onMouseEnter={() => props.onHoverTarget(recommendedItem.id)}
                onMouseLeave={() => props.onHoverTarget(null)}
                onClick={() => {
                  if (!recommendedItem.terminalId) return
                  if (props.needsStrictWirePrep && props.onOneClickPrepAndSelectTarget) {
                    props.onOneClickPrepAndSelectTarget(
                      recommendedItem.componentId,
                      recommendedItem.terminalId,
                    )
                  } else {
                    props.onSelectTarget(recommendedItem.componentId, recommendedItem.terminalId)
                  }
                }}
              >
                <Sparkles className="size-3" />
                <span>
                  {props.needsStrictWirePrep && props.onOneClickPrepAndSelectTarget
                    ? `预制并接 → ${recommendedItem.label}`
                    : `→ ${recommendedItem.label}`}
                </span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {props.needsStrictWirePrep
                ? '一键完成剥线压接并连线至推荐终点'
                : '引导建议终点 · 单击直接落线'}
            </TooltipContent>
          </Tooltip>
        ) : null}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              data-testid="quick-target-expand-btn"
              className="h-6 shrink-0 gap-1 px-1.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setCollapsed(false)}
            >
              <ListFilter className="size-3.5" />
              <span>{recommendedItem ? '全部' : '选终点'}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">展开完整端子分组列表</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={props.onCancel}
              aria-label="取消当前接线起点"
            >
              <X className="size-3" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">取消当前起点 (Esc)</TooltipContent>
        </Tooltip>
      </motion.div>
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, x: 14 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 12 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className="pointer-events-auto absolute top-12 right-2.5 bottom-14 z-20 flex w-[244px] flex-col overflow-hidden rounded-md border border-border bg-popover/95 text-popover-foreground shadow-lg"
      role="region"
      aria-label="快速选终点接线侧条"
      data-testid="quick-target-dock"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          props.onCancel()
        }
      }}
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-1 border-b border-border bg-sidebar px-2 py-1.5">
        <Badge variant="default" className="mono h-5.5 min-w-0 gap-1 truncate px-1.5 text-xs">
          <Link2 className="size-3 shrink-0" />
          <span className="truncate">{props.startTerminal.label}</span>
        </Badge>
        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => setCollapsed(true)}
                aria-label="折叠选终点列表（保留起点）"
              >
                <ChevronRight className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="left">折叠列表（不取消当前拉线起点）</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={props.onCancel}
                aria-label="取消当前接线起点"
              >
                <X className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="left">取消当前起点 (Esc)</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* Filter & Preferences */}
      <div className="flex flex-col gap-1.5 border-b border-border px-2 py-1.5">
        {props.needsStrictWirePrep && props.onOneClickWirePrep && (
          <div className="flex items-center justify-between gap-1.5 rounded-sm border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-2 py-1 text-xs text-[var(--signal-warn-text)]">
            <span>规范档未备线</span>
            <Button
              type="button"
              size="xs"
              variant="default"
              className="h-5.5 px-2 text-xs"
              onClick={props.onOneClickWirePrep}
            >
              一键预制
            </Button>
          </div>
        )}
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="text"
            placeholder="过滤器件/端子 (KM1 / A1)"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                e.currentTarget.blur()
                props.onCancel()
              }
            }}
            className="h-7 bg-background pr-2 pl-7 text-xs"
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <label className="flex cursor-pointer items-center gap-1.5 select-none">
            <Checkbox
              checked={props.continuousMode}
              onCheckedChange={() => props.onToggleContinuous()}
            />
            <span>连续多线</span>
          </label>
          {props.onToggleAutoOpen && (
            <label className="flex cursor-pointer items-center gap-1.5 select-none">
              <Checkbox
                checked={props.autoOpen ?? false}
                onCheckedChange={() => props.onToggleAutoOpen?.()}
              />
              <span>自动展开列表</span>
            </label>
          )}
        </div>
      </div>

      {/* Scrollable Device-Grouped Body */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-2 p-2">
          {recommendedItem && (
            <div className="flex flex-col gap-1 rounded-md border border-primary/40 bg-primary/10 p-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
                <Sparkles className="size-3 text-primary" />
                <span>引导建议终点</span>
              </span>
              <Button
                type="button"
                variant="default"
                size="xs"
                className="mono h-6.5 w-full justify-between px-2 text-xs"
                onMouseEnter={() => props.onHoverTarget(recommendedItem.id)}
                onMouseLeave={() => props.onHoverTarget(null)}
                onClick={() =>
                  recommendedItem.terminalId &&
                  props.onSelectTarget(recommendedItem.componentId, recommendedItem.terminalId)
                }
              >
                <span className="truncate">{recommendedItem.label}</span>
                <span className="opacity-80">
                  {props.wireCountByTerminal.get(recommendedItem.id) ?? 0}/2
                </span>
              </Button>
            </div>
          )}

          {groupedByDevice.length === 0 && !recommendedItem ? (
            <p className="py-4 text-center text-xs text-muted-foreground">无匹配的目标端子</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {groupedByDevice.map(([compId, grp]) => (
                <div
                  key={compId}
                  className="flex flex-col gap-1 rounded-sm border border-border/70 bg-card px-2 py-1.5"
                >
                  <span className="mono text-xs font-bold text-foreground">{grp.designator}</span>
                  <div className="flex flex-wrap gap-1">
                    {grp.items.map((item) => {
                      const cnt = props.wireCountByTerminal.get(item.id) ?? 0
                      const isFull = cnt >= 2
                      return (
                        <Tooltip key={item.id}>
                          <TooltipTrigger asChild>
                            <span className="inline-flex">
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={isFull}
                                className={cn(
                                  'mono h-6 gap-1 px-1.5 text-xs',
                                  isFull && 'opacity-50',
                                )}
                                onMouseEnter={() => !isFull && props.onHoverTarget(item.id)}
                                onMouseLeave={() => props.onHoverTarget(null)}
                                onClick={() =>
                                  item.terminalId &&
                                  props.onSelectTarget(item.componentId, item.terminalId)
                                }
                              >
                                <span>{item.terminalId}</span>
                                {cnt > 0 && (
                                  <span className="text-xs text-muted-foreground">{cnt}/2</span>
                                )}
                              </Button>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="left">
                            {isFull
                              ? `${item.label} 已满 2 根导线（国标单端子限 2 线）`
                              : `接至 ${item.label}（已接 ${cnt}/2）`}
                          </TooltipContent>
                        </Tooltip>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </ScrollArea>
    </motion.div>
  )
}
