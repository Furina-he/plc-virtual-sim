import { useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Gauge,
  Power,
  Scissors,
  Sparkles,
  Wrench,
} from 'lucide-react'
import { motion } from 'motion/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Separator } from '@/components/ui/separator'
import type { GuidanceEvaluation } from '@/guidance/guidance-engine'
import { cn } from '@/lib/utils'
import type { ElectricalEntryMode } from '@/store/workbench-store'

export interface TaskGuideCardProps {
  readonly evaluation: GuidanceEvaluation
  readonly electricalEntryMode: ElectricalEntryMode
  readonly wireHintActive: boolean
  readonly show3dIoTags: boolean
  readonly onHeroActionClick: () => void
  readonly onClearWireHint: () => void
  readonly onOpenSchematicTab: () => void
  readonly onOpenMeterTab: () => void
  readonly onToggle3dIoTags: () => void
  readonly onOpenIoModal: () => void
}

export function TaskGuideCard(props: TaskGuideCardProps) {
  const { evaluation } = props
  const { heroAction } = evaluation
  const [stepsExpanded, setStepsExpanded] = useState(true)

  const totalWires = evaluation.powerTotalCount + evaluation.controlTotalCount
  const matchedWires = evaluation.powerMatchedCount + evaluation.controlMatchedCount
  const pct =
    totalWires > 0
      ? Math.min(100, Math.round((matchedWires / totalWires) * 100))
      : Math.round((evaluation.completedCount / Math.max(1, evaluation.totalCount)) * 100)

  const renderHeroIcon = () => {
    switch (heroAction.kind) {
      case 'power_off':
        return <Power className="size-3.5" />
      case 'wire':
        return <Crosshair className="size-3.5" />
      case 'wire_remove':
        return <Scissors className="size-3.5" />
      case 'unfastened':
        return <Wrench className="size-3.5" />
      case 'measure':
        return <Gauge className="size-3.5" />
      case 'complete':
        return <CheckCircle2 className="size-3.5" />
      default:
        return heroAction.tone === 'err' || heroAction.tone === 'warn' ? (
          <AlertTriangle className="size-3.5" />
        ) : (
          <Sparkles className="size-3.5" />
        )
    }
  }

  const toneBorder =
    heroAction.tone === 'err'
      ? 'border-[var(--signal-err-border)] bg-[var(--signal-err-bg)]/50'
      : heroAction.tone === 'warn'
        ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)]/50'
        : heroAction.tone === 'ok'
          ? 'border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)]/50'
          : 'border-primary/35 bg-primary/6'

  const toneBadgeColor =
    heroAction.tone === 'err'
      ? 'text-[var(--signal-err-text)]'
      : heroAction.tone === 'warn'
        ? 'text-[var(--signal-warn-text)]'
        : heroAction.tone === 'ok'
          ? 'text-[var(--signal-ok-text)]'
          : 'text-primary'

  return (
    <div className="flex flex-col gap-3 p-3" data-testid="task-guide-card">
      {/* Progress Overview */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-xs font-semibold text-foreground">
            {evaluation.heading}
          </span>
          <span className="mono tabular shrink-0 text-xs font-semibold text-primary">
            {totalWires > 0
              ? `${matchedWires}/${totalWires} 线`
              : `${evaluation.completedCount}/${evaluation.totalCount}`}
          </span>
        </div>
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
          aria-hidden="true"
        >
          <motion.div
            className="h-full rounded-full bg-primary"
            initial={false}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          />
        </div>
        {totalWires > 0 && (
          <div className="mono tabular flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            <span>
              主回路 {evaluation.powerMatchedCount}/{evaluation.powerTotalCount}
            </span>
            <span>
              控制回路 {evaluation.controlMatchedCount}/{evaluation.controlTotalCount}
            </span>
            {evaluation.looseWireCount > 0 && (
              <span className="w-full text-[var(--signal-warn-text)]">
                实时状态：还有 {evaluation.looseWireCount} 根导线螺钉未紧固
              </span>
            )}
          </div>
        )}
      </div>

      {/* Turn-by-Turn Hero Action Card */}
      <motion.div
        key={`${heroAction.kind}-${heroAction.title}`}
        initial={{ opacity: 0.75, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: 'easeOut' }}
      >
        <Card className={cn('gap-2 rounded-md py-2.5 shadow-none', toneBorder)} aria-label="当前建议动作">
          <CardHeader className="flex flex-row items-center justify-between gap-1.5 space-y-0 px-3 py-0">
            <span className={cn('inline-flex items-center gap-1.5 text-xs font-semibold', toneBadgeColor)}>
              {renderHeroIcon()}
              <span>{heroAction.badge}</span>
            </span>
            {props.electricalEntryMode === 'autonomous' &&
              evaluation.mode === 'electrical_practice' && (
                <Badge variant="outline" className="h-5 rounded-sm px-1.5 text-xs">
                  自主模式
                </Badge>
              )}
          </CardHeader>
          <CardContent className="flex flex-col gap-2 px-3 py-0">
            <h3 className="mono text-sm leading-snug font-semibold text-foreground">
              {heroAction.title}
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">{heroAction.detail}</p>

            {heroAction.ctaLabel && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <Button
                  type="button"
                  size="xs"
                  variant={
                    heroAction.tone === 'err'
                      ? 'destructive'
                      : heroAction.kind === 'wire' && props.wireHintActive
                        ? 'outline'
                        : 'default'
                  }
                  onClick={
                    heroAction.kind === 'wire' && props.wireHintActive
                      ? props.onClearWireHint
                      : props.onHeroActionClick
                  }
                >
                  {heroAction.kind === 'wire' && props.wireHintActive
                    ? '隐藏 3D 高亮'
                    : heroAction.ctaLabel}
                </Button>

                {evaluation.mode === 'electrical_practice' && heroAction.kind === 'wire' && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={props.onOpenSchematicTab}
                  >
                    看原理图
                  </Button>
                )}

                {evaluation.mode === 'plc_automation' && (
                  <Button
                    type="button"
                    size="xs"
                    variant={props.show3dIoTags ? 'default' : 'outline'}
                    onClick={props.onToggle3dIoTags}
                  >
                    {props.show3dIoTags ? '隐藏 3D I/O' : '显示 3D I/O'}
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      <Separator />

      {/* Collapsible Step Directory */}
      <Collapsible open={stepsExpanded} onOpenChange={setStepsExpanded}>
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-7 w-full justify-between px-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
          >
            <span className="flex items-center gap-1">
              {stepsExpanded ? (
                <ChevronDown className="size-3.5" />
              ) : (
                <ChevronRight className="size-3.5" />
              )}
              <span>实训步骤目录</span>
            </span>
            <span className="mono tabular text-xs">
              {evaluation.completedCount}/{evaluation.totalCount}
            </span>
          </Button>
        </CollapsibleTrigger>

        <CollapsibleContent className="pt-1.5">
          <ol className="flex flex-col gap-1.5">
            {evaluation.steps.map((step, idx) => (
              <li
                key={step.id}
                className={cn(
                  'flex items-start gap-2 rounded-md border px-2 py-1.5 text-xs',
                  step.status === 'active'
                    ? 'border-primary/40 bg-primary/6'
                    : step.status === 'done'
                      ? 'border-border/70 bg-muted/30 text-muted-foreground'
                      : 'border-transparent bg-transparent text-muted-foreground',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                    step.status === 'done'
                      ? 'bg-[var(--signal-ok)] text-white'
                      : step.status === 'active'
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground',
                  )}
                  aria-hidden="true"
                >
                  {step.status === 'done' ? <Check className="size-2.5" /> : idx + 1}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={cn(
                        'truncate font-medium',
                        step.status === 'active' ? 'text-foreground' : 'text-foreground/80',
                      )}
                    >
                      {step.title}
                    </span>
                    {step.progressText && (
                      <span className="mono tabular shrink-0 text-xs text-muted-foreground">
                        {step.progressText}
                      </span>
                    )}
                  </div>
                  {step.status === 'active' && (
                    <p className="text-xs leading-relaxed text-muted-foreground">{step.detail}</p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </CollapsibleContent>
      </Collapsible>

      {/* Contextual footer shortcuts */}
      {evaluation.mode === 'troubleshooting_exam' && (
        <div className="grid grid-cols-2 gap-1.5 pt-1">
          <Button type="button" variant="outline" size="xs" onClick={props.onOpenSchematicTab}>
            展开原理图
          </Button>
          <Button type="button" variant="default" size="xs" onClick={props.onOpenMeterTab}>
            横版万用表
          </Button>
        </div>
      )}

      {evaluation.mode === 'plc_automation' && (
        <div className="pt-1">
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="w-full"
            onClick={props.onOpenIoModal}
          >
            打开 I/O 映射台
          </Button>
        </div>
      )}
    </div>
  )
}
