import { useMemo, useState } from 'react'
import { terminalKey } from '@plc-sim/core'
import type { KeyboardFocusItem } from '@plc-sim/scene-3d'
import { Link2, Search, Sparkles, X } from 'lucide-react'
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
  readonly onToggleContinuous: () => void
  readonly onHoverTarget: (terminalKeyOrNull: string | null) => void
  readonly onSelectTarget: (componentId: string, terminalId: string) => void
  readonly onCancel: () => void
}

/**
 * Floating Quick-Target Wiring Dock (`DESIGN.md` Principle 5 & 8).
 *
 * - Slides in smoothly from the bottom edge via `motion` when a start terminal is chosen.
 * - Groups terminals cleanly one device per block inside `ScrollArea` so chips never glue
 *   together across devices and bottom devices (`M1`) are never clipped.
 */
export function QuickTargetWiringDock(props: QuickTargetWiringDockProps) {
  const [filter, setFilter] = useState('')
  const startKey = terminalKey(props.startTerminal.componentId, props.startTerminal.terminalId)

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

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className="pointer-events-auto absolute inset-x-3 bottom-14 z-20 mx-auto flex max-w-[600px] flex-col overflow-hidden rounded-sm border border-border bg-popover/95 text-popover-foreground shadow-lg"
      role="region"
      aria-label="快速选终点接线浮窗"
      data-testid="quick-target-dock"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-sidebar px-2.5 py-1.5">
        <Badge variant="default" className="mono h-5.5 shrink-0 gap-1 px-1.5 text-[11px]">
          <Link2 className="size-3" />
          <span>起点 {props.startTerminal.label} → 选终点</span>
        </Badge>

        <div className="relative min-w-[140px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="text"
            placeholder="过滤器件/端子 (如 KM1 / A1)"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="h-6.5 bg-background pr-2 pl-6.5 text-xs"
          />
        </div>

        <Tooltip>
          <TooltipTrigger asChild>
            <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-muted-foreground select-none">
              <Checkbox
                checked={props.continuousMode}
                onCheckedChange={() => props.onToggleContinuous()}
              />
              <span>连续多线</span>
            </label>
          </TooltipTrigger>
          <TooltipContent side="top">
            开启后连续从当前起点引出多根导线（点击目标时按住 Shift 同样生效）
          </TooltipContent>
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
          <TooltipContent side="top">取消当前起点 (Esc)</TooltipContent>
        </Tooltip>
      </div>

      {/* Scrollable Device-Grouped Body */}
      <ScrollArea className="max-h-[208px]">
        <div className="flex flex-col gap-2 p-2.5">
          {recommendedItem && (
            <div className="flex items-center justify-between gap-2 rounded-sm border border-primary/40 bg-accent/60 px-2.5 py-1.5">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent-foreground">
                <Sparkles className="size-3.5 text-primary" />
                <span>引导建议终点</span>
              </span>
              <Button
                type="button"
                variant="default"
                size="xs"
                className="mono h-6 gap-1.5 px-2 text-xs"
                onMouseEnter={() => props.onHoverTarget(recommendedItem.id)}
                onMouseLeave={() => props.onHoverTarget(null)}
                onClick={() =>
                  recommendedItem.terminalId &&
                  props.onSelectTarget(recommendedItem.componentId, recommendedItem.terminalId)
                }
              >
                <span>{recommendedItem.label}</span>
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
                  className="grid grid-cols-[64px_minmax(0,1fr)] items-start gap-2 rounded-sm border border-border/70 bg-card px-2 py-1.5"
                >
                  <span className="mono pt-0.5 text-[11px] font-bold text-foreground">
                    {grp.designator}
                  </span>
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
                                  'mono h-6 gap-1 px-1.5 text-[11px]',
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
                                  <span className="text-[10px] text-muted-foreground">
                                    {cnt}/2
                                  </span>
                                )}
                              </Button>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="top">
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
