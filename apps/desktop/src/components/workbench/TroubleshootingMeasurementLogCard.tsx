import { ArrowUpRight, CheckCircle2, ClipboardList, Trash2, XCircle } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type {
  MeasurementVerdict,
  TroubleshootingMeasurementEntry,
} from '@/guidance/measurement-log'
import { cn } from '@/lib/utils'

export interface TroubleshootingMeasurementLogCardProps {
  readonly entries: readonly TroubleshootingMeasurementEntry[]
  readonly isExamMode?: boolean
  readonly onMarkVerdict: (entryId: string, verdict: MeasurementVerdict) => void
  readonly onBringToTicket: (entry: TroubleshootingMeasurementEntry) => void
  readonly onClearLog: () => void
}

/**
 * Automatic Multimeter Measurement Log Card (`feature-circuit-and-faults.md` F-305 / P7b):
 * - Automatically logs every valid DMM probe pair, range, and reading in troubleshooting mode.
 * - Lets students annotate each reading as `正常` / `异常` (pure student note — NEVER leaks
 *   correctness or fault answers in exam/assessment mode) and bring the measured target into
 *   the right-dock troubleshooting ticket with 1 click.
 */
export function TroubleshootingMeasurementLogCard(
  props: TroubleshootingMeasurementLogCardProps,
) {
  return (
    <Card
      className="mx-2.5 mb-2.5 gap-2 py-2.5 shadow-none"
      data-testid="troubleshooting-measurement-log-card"
    >
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 px-3 py-0">
        <CardTitle className="flex items-center gap-1.5 text-xs font-semibold">
          <ClipboardList className="size-3.5 text-primary" />
          <span>排故测量记录</span>
          <Badge variant="secondary" className="mono h-4 px-1.5 text-[10px]">
            {props.entries.length}
          </Badge>
        </CardTitle>
        {props.entries.length > 0 && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                onClick={props.onClearLog}
                aria-label="清空测量记录"
              >
                <Trash2 className="size-3 text-muted-foreground" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">清空本地测量笔记</TooltipContent>
          </Tooltip>
        )}
      </CardHeader>

      <CardContent className="flex flex-col gap-1.5 px-3 py-0">
        {props.entries.length === 0 ? (
          <p className="rounded-sm border border-dashed border-border bg-muted/20 px-2 py-2 text-[11px] leading-relaxed text-muted-foreground">
            使用台面 3D 万用表搭接任意两点测得读数后，将自动记录测点对、档位与数值，便于对比排查与带入排故工单。
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {props.entries.map((entry) => (
              <div
                key={entry.id}
                data-testid={`measurement-log-item-${entry.id}`}
                data-verdict={entry.verdict}
                className={cn(
                  'flex flex-col gap-1 rounded-sm border p-2 text-xs',
                  entry.verdict === 'abnormal'
                    ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)]/45'
                    : entry.verdict === 'normal'
                      ? 'border-[var(--signal-ok-border)] bg-[var(--signal-ok-bg)]/35'
                      : 'border-border bg-muted/20',
                )}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="mono truncate font-semibold text-foreground" title={entry.pairLabel}>
                    {entry.pairLabel}
                  </span>
                  <span className="mono shrink-0 font-bold text-primary">{entry.displayText}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <Badge variant="outline" className="mono h-5 shrink-0 px-1.5 text-[10px] font-medium">
                    {entry.modeLabel}
                  </Badge>
                  <div className="flex flex-wrap items-center gap-1">
                    <Button
                      type="button"
                      size="xs"
                      variant={entry.verdict === 'normal' ? 'default' : 'outline'}
                      onClick={() =>
                        props.onMarkVerdict(
                          entry.id,
                          entry.verdict === 'normal' ? 'unmarked' : 'normal',
                        )
                      }
                      data-testid={`meas-mark-normal-${entry.id}`}
                      className="h-5 gap-0.5 px-1.5 text-[10px]"
                    >
                      <CheckCircle2 className="size-2.5" />
                      <span>正常</span>
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant={entry.verdict === 'abnormal' ? 'default' : 'outline'}
                      onClick={() =>
                        props.onMarkVerdict(
                          entry.id,
                          entry.verdict === 'abnormal' ? 'unmarked' : 'abnormal',
                        )
                      }
                      data-testid={`meas-mark-abnormal-${entry.id}`}
                      className={cn(
                        'h-5 gap-0.5 px-1.5 text-[10px]',
                        entry.verdict === 'abnormal' &&
                          'bg-[var(--signal-err)] text-white hover:bg-[var(--signal-err)]/90',
                      )}
                    >
                      <XCircle className="size-2.5" />
                      <span>异常</span>
                    </Button>
                    {entry.suggestedTargetId && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="xs"
                            variant="secondary"
                            onClick={() => props.onBringToTicket(entry)}
                            data-testid={`meas-bring-ticket-${entry.id}`}
                            className="h-5 gap-0.5 px-1.5 text-[10px]"
                          >
                            <ArrowUpRight className="size-2.5" />
                            <span>带入工单</span>
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="text-xs">
                          在右栏排故工单中预选「{entry.suggestedTargetLabel}」
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        {props.isExamMode && (
          <p className="text-[10px] text-muted-foreground">
            考核模式：测量标注仅作个人排查笔记，系统不提示对错。
          </p>
        )}
      </CardContent>
    </Card>
  )
}
