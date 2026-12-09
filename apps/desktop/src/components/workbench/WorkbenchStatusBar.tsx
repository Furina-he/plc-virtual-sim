import type { ConstructionMode, PlcDriverKind } from '@plc-sim/core'
import type { AutomationRuntimeStatus } from '@plc-sim/sim-worker'
import { PanelBottom } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { resolvePlcConnectionPresentation } from '@/lib/plc-status-presentation'
import { formatDurationClock } from '@/recorder/recording-controller'
import { cn } from '@/lib/utils'
import { useSimTelemetryStore } from '@/store/sim-telemetry-store'
import type { RecordingStatus } from '@/store/workbench-store'

export interface WorkbenchStatusBarProps {
  readonly isAutomationScene: boolean
  readonly isSoftIoAutomationMode: boolean
  readonly mainPowerEnergized: boolean
  readonly upstreamSupplyLive?: boolean
  readonly qf1Tripped: boolean
  readonly wireCount: number
  readonly unfastenedWireCount: number
  readonly constructionMode: ConstructionMode
  readonly driver: PlcDriverKind
  readonly plcBridgeState: string
  readonly plcRttUs?: number
  readonly plcDiagnosticCode?: string | null
  readonly plcDiagnosticMessage?: string | null
  readonly modbusRunCoilConfigured?: boolean
  readonly isMockLoopback?: boolean
  readonly automation?: AutomationRuntimeStatus | null
  readonly recordingStatus: RecordingStatus
  readonly recordingElapsedMs: number
  readonly bottomDockOpen: boolean
  readonly onToggleBottomDock: () => void
  readonly onInspectPlcReason?: () => void
}

/**
 * Honest 26px Bottom Status Bar (`ADR-008` / `DESIGN.md` Section 3.2).
 * Zero engineering jargon; strictly reports truthful power, tightening, unified PLC status, and recording state.
 */
export function WorkbenchStatusBar(props: WorkbenchStatusBarProps) {
  const needsStoreTelemetry =
    (props.isSoftIoAutomationMode && props.automation === undefined) ||
    (props.driver !== 'BUILTIN_IEC' &&
      (props.plcRttUs === undefined || props.plcDiagnosticMessage === undefined))
  const storeSnap = useSimTelemetryStore((s) => (needsStoreTelemetry ? s.uiSnapshot : null))
  const automation =
    props.automation !== undefined ? props.automation : (storeSnap?.automation ?? null)
  const plcRttUs =
    props.plcRttUs !== undefined
      ? props.plcRttUs
      : (storeSnap?.plcBridge.lastRttUs ?? storeSnap?.upiHeader.sidecarRttUs ?? 0)
  const plcDiagnosticCode =
    props.plcDiagnosticCode !== undefined
      ? props.plcDiagnosticCode
      : (storeSnap?.plcBridge.diagnosticCode ?? null)
  const plcDiagnosticMessage =
    props.plcDiagnosticMessage !== undefined
      ? props.plcDiagnosticMessage
      : (storeSnap?.plcBridge.diagnosticMessage ?? null)

  const isRecordingActive =
    props.recordingStatus === 'recording' || props.recordingStatus === 'paused'

  const plcStatus = resolvePlcConnectionPresentation({
    driver: props.driver,
    bridgeState: props.plcBridgeState,
    builtinPlcRunning: Boolean(automation?.builtinPlcRunning),
    builtinPlcProgramSource: automation?.builtinPlcProgramSource,
    rttUs: plcRttUs,
    diagnosticCode: plcDiagnosticCode,
    diagnosticMessage: plcDiagnosticMessage,
    modbusRunCoilConfigured: props.modbusRunCoilConfigured,
    isMockLoopback: props.isMockLoopback,
  })

  return (
    <footer
      data-testid="workbench-status-bar"
      className="relative z-20 flex h-[26px] shrink-0 items-center justify-between gap-3 border-t border-border bg-sidebar px-3 text-xs text-muted-foreground"
    >
      {/* Left: Truthful Operational Telemetry (Zero Code Jargon) */}
      <div className="flex min-w-0 items-center gap-2.5 overflow-hidden">
        {props.isSoftIoAutomationMode ? (
          <>
            <span
              className="flex shrink-0 items-center gap-1.5 text-foreground"
              data-testid="statusbar-plc-status"
            >
              <span className={cn('size-2 shrink-0 rounded-full', plcStatus.dotClass)} />
              <span className="mono">{plcStatus.label}</span>
            </span>
            {plcStatus.hasReasonAction && plcStatus.reasonText && (
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    data-testid="statusbar-plc-reason-btn"
                    className="h-5 px-1.5 text-xs text-[var(--signal-err-text)] underline underline-offset-2 hover:bg-[var(--signal-err-bg)]/50"
                  >
                    查看原因
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  side="top"
                  align="start"
                  className="flex w-72 flex-col gap-2 p-3 text-xs"
                >
                  <p className="font-semibold text-[var(--signal-err-text)]">外部 PLC 断线原因</p>
                  <p className="leading-relaxed text-muted-foreground">{plcStatus.reasonText}</p>
                  {props.onInspectPlcReason && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={props.onInspectPlcReason}
                      className="self-end"
                    >
                      打开联调面板
                    </Button>
                  )}
                </PopoverContent>
              </Popover>
            )}
            {automation && (
              <>
                <Separator orientation="vertical" className="h-3" />
                <span className="truncate">
                  {automation.sceneSnapshot.metrics.phaseLabel} · 循环{' '}
                  <span className="mono text-foreground">
                    {automation.sceneSnapshot.metrics.completedCycles}
                  </span>{' '}
                  次
                </span>
              </>
            )}
          </>
        ) : (
          <>
            <span className="flex shrink-0 items-center gap-1.5">
              <span
                className={cn(
                  'size-2 shrink-0 rounded-full',
                  props.qf1Tripped
                    ? 'bg-[var(--signal-err)]'
                    : props.mainPowerEnergized || props.upstreamSupplyLive
                      ? 'bg-[var(--signal-warn)]'
                      : 'bg-[var(--signal-ok)]',
                )}
              />
              <span
                className={cn(
                  'font-medium',
                  props.qf1Tripped
                    ? 'text-[var(--signal-err-text)]'
                    : props.mainPowerEnergized || props.upstreamSupplyLive
                      ? 'text-[var(--signal-warn-text)]'
                      : 'text-foreground',
                )}
                data-testid="statusbar-power-label"
              >
                {props.qf1Tripped
                  ? 'QF1 短路保护脱扣'
                  : props.mainPowerEnergized
                    ? 'QF1 合闸带电 (380/220 V)'
                    : props.upstreamSupplyLive
                      ? '上游进线带电 (QF1 分闸)'
                      : '已断电安全'}
              </span>
            </span>

            <Separator orientation="vertical" className="h-3" />

            <span className="mono shrink-0">
              导线 <strong className="font-medium text-foreground">{props.wireCount}</strong> 根
              {props.unfastenedWireCount > 0 ? (
                <span className="ml-1.5 text-[var(--signal-warn-text)]">
                  · 未紧固 {props.unfastenedWireCount} 处
                </span>
              ) : props.wireCount > 0 ? (
                <span className="ml-1.5 text-[var(--signal-ok-text)]">· 全部紧固</span>
              ) : null}
            </span>

            <Separator orientation="vertical" className="hidden h-3 sm:block" />

            <span className="hidden shrink-0 sm:inline">
              {props.constructionMode === 'strict' ? '规范施工档' : '高效联调档'}
            </span>
          </>
        )}
      </div>

      {/* Right: Recording Status + Bottom Dock Toggle */}
      <div className="flex shrink-0 items-center gap-2">
        {isRecordingActive && (
          <>
            <span className="mono flex items-center gap-1.5 font-semibold text-[var(--signal-err-text)]">
              <span className="size-1.5 rounded-full bg-[var(--signal-err)]" />
              <span>
                {props.recordingStatus === 'paused' ? '录屏暂停' : 'REC'}{' '}
                {formatDurationClock(props.recordingElapsedMs)}
              </span>
            </span>
            <Separator orientation="vertical" className="h-3" />
          </>
        )}

        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={props.onToggleBottomDock}
          className={cn(
            'h-5 gap-1 px-1.5 text-xs',
            props.bottomDockOpen ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <PanelBottom className="size-3" />
          <span>
            {props.isSoftIoAutomationMode
              ? props.bottomDockOpen
                ? '收起梯形图 / I/O'
                : '梯形图 / I/O 监控'
              : props.bottomDockOpen
                ? '收起原理图'
                : '交互原理图'}
          </span>
        </Button>
      </div>
    </footer>
  )
}
