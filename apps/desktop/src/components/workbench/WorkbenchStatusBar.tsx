import type { ConstructionMode, PlcDriverKind } from '@plc-sim/core'
import type { AutomationRuntimeStatus } from '@plc-sim/sim-worker'
import { Info, PanelBottom } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { formatDurationClock } from '@/recorder/recording-controller'
import { cn } from '@/lib/utils'
import { useSimTelemetryStore } from '@/store/sim-telemetry-store'
import type { RecordingStatus } from '@/store/workbench-store'

export interface WorkbenchStatusBarProps {
  readonly isAutomationScene: boolean
  readonly isSoftIoAutomationMode: boolean
  readonly mainPowerEnergized: boolean
  readonly qf1Tripped: boolean
  readonly wireCount: number
  readonly unfastenedWireCount: number
  readonly constructionMode: ConstructionMode
  readonly driver: PlcDriverKind
  readonly plcBridgeState: string
  readonly plcRttUs?: number
  readonly automation?: AutomationRuntimeStatus | null
  readonly recordingStatus: RecordingStatus
  readonly recordingElapsedMs: number
  readonly bottomDockOpen: boolean
  readonly onToggleBottomDock: () => void
  readonly onOpenDiagnostics: () => void
}

function resolvePlcStatusPresentation(
  driver: PlcDriverKind,
  bridgeState: string,
  builtinRunning: boolean,
  rttUs: number,
): { label: string; dotClass: string } {
  if (driver === 'BUILTIN_IEC') {
    return builtinRunning
      ? { label: '内置软 PLC 运行中', dotClass: 'bg-[var(--signal-ok)]' }
      : { label: '内置软 PLC 待命', dotClass: 'bg-muted-foreground/50' }
  }
  switch (bridgeState) {
    case 'PlcRunSynced':
      return {
        label: `外联 PLC 已同步 RUN · ${(rttUs / 1000).toFixed(1)} ms`,
        dotClass: 'bg-[var(--signal-ok)]',
      }
    case 'BridgeReady':
      return {
        label: '桥接就绪 · 等待 PLC 切至 RUN',
        dotClass: 'bg-[var(--signal-warn)]',
      }
    case 'DisconnectedFrozen':
      return {
        label: '外联断线急停冻结',
        dotClass: 'bg-[var(--signal-err)]',
      }
    default:
      return {
        label: '未连接外部 PLC',
        dotClass: 'bg-muted-foreground/50',
      }
  }
}

/**
 * Honest 26px Bottom Status Bar (`ADR-008` / `DESIGN.md` Section 3.2).
 * Zero engineering jargon; strictly reports truthful power, tightening, PLC 3-state, and recording state.
 */
export function WorkbenchStatusBar(props: WorkbenchStatusBarProps) {
  const needsStoreTelemetry =
    (props.isSoftIoAutomationMode && props.automation === undefined) ||
    (props.driver !== 'BUILTIN_IEC' && props.plcRttUs === undefined)
  const storeSnap = useSimTelemetryStore((s) => (needsStoreTelemetry ? s.uiSnapshot : null))
  const automation =
    props.automation !== undefined ? props.automation : (storeSnap?.automation ?? null)
  const plcRttUs =
    props.plcRttUs !== undefined
      ? props.plcRttUs
      : (storeSnap?.plcBridge.lastRttUs ?? storeSnap?.upiHeader.sidecarRttUs ?? 0)

  const isRecordingActive =
    props.recordingStatus === 'recording' || props.recordingStatus === 'paused'

  const plcStatus = resolvePlcStatusPresentation(
    props.driver,
    props.plcBridgeState,
    Boolean(automation?.builtinPlcRunning),
    plcRttUs,
  )

  return (
    <footer
      data-testid="workbench-status-bar"
      className="flex h-[26px] shrink-0 items-center justify-between gap-3 border-t border-border bg-sidebar px-3 text-xs text-muted-foreground"
    >
      {/* Left: Truthful Operational Telemetry (Zero Code Jargon) */}
      <div className="flex min-w-0 items-center gap-2.5 overflow-hidden">
        {props.isSoftIoAutomationMode ? (
          <>
            <span className="flex shrink-0 items-center gap-1.5 text-foreground">
              <span className={cn('size-2 shrink-0 rounded-full', plcStatus.dotClass)} />
              <span className="mono">{plcStatus.label}</span>
            </span>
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
                    : props.mainPowerEnergized
                      ? 'bg-[var(--signal-warn)]'
                      : 'bg-[var(--signal-ok)]',
                )}
              />
              <span
                className={cn(
                  'font-medium',
                  props.qf1Tripped
                    ? 'text-[var(--signal-err-text)]'
                    : props.mainPowerEnergized
                      ? 'text-[var(--signal-warn-text)]'
                      : 'text-foreground',
                )}
              >
                {props.qf1Tripped
                  ? 'QF1 短路保护脱扣'
                  : props.mainPowerEnergized
                    ? 'QF1 合闸带电 (380/220 V)'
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

      {/* Right: Recording Status + Bottom Dock Toggle + System Diagnostics */}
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
                ? '收起 I/O 监控'
                : '展开 I/O 监控'
              : props.bottomDockOpen
                ? '收起底栏'
                : '原理图 / 仪表'}
          </span>
        </Button>

        <Separator orientation="vertical" className="h-3" />

        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={props.onOpenDiagnostics}
          className="h-5 gap-1 px-1.5 text-xs text-muted-foreground hover:text-foreground"
        >
          <Info className="size-3" />
          <span>诊断</span>
        </Button>
      </div>
    </footer>
  )
}
