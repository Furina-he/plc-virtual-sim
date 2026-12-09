import { useEffect, useState } from 'react'
import { compileAndDiagnoseLadder, runLadderSelfCheck } from '@plc-sim/sim-worker'
import { Cpu } from 'lucide-react'
import { AppTitleBar } from '@/components/AppTitleBar'
import { Badge } from '@/components/ui/badge'
import { useWorkbenchStore } from '@/store/workbench-store'
import { LadderEditorView } from './LadderEditorView'
import {
  requestPopoutDownloadAndRun,
  sendLadderPopoutAction,
  subscribeLadderState,
  type LadderPopoutSyncState,
} from './ladder-popout-bridge'

/**
 * Independent Electron Pop-out Window for the Visual Ladder Diagram Editor (`feature-plc-editor.md` §5).
 * Mirrors live state from the main workbench window and forwards download/run/save actions back to it.
 */
export function LadderPopoutView() {
  const [synced, setSynced] = useState<LadderPopoutSyncState | null>(null)
  const setTheme = useWorkbenchStore((s) => s.setTheme)

  useEffect(() => {
    const unsub = subscribeLadderState((next) => {
      setSynced(next)
      setTheme(next.theme)
    })
    sendLadderPopoutAction({ type: 'request_state' })
    return unsub
  }, [setTheme])

  return (
    <div
      className="flex h-full w-full flex-col overflow-clip bg-background text-foreground"
      data-page="ladder-popout"
    >
      <AppTitleBar
        showDisplayToggles={false}
        left={
          <div className="flex items-center gap-2">
            <Cpu className="size-4 text-primary" />
            <span className="text-xs font-semibold">梯形图编程副屏窗口</span>
            {synced && (
              <Badge variant="secondary" className="mono h-5 px-1.5 text-xs">
                {synced.sceneId}
              </Badge>
            )}
          </div>
        }
      />
      <div className="min-h-0 flex-1 overflow-clip">
        {synced ? (
          <LadderEditorView
            sceneId={synced.sceneId}
            mode={synced.mode}
            brand={synced.brand}
            targetProfile={synced.targetProfile}
            ports={synced.ports}
            ioMappings={synced.ioMappings}
            savedProgramSource={synced.source}
            savedProgramMode={synced.mode}
            savedDownloadedSource={synced.savedDownloadedSource ?? null}
            savedSelfCheckPassedSource={synced.savedSelfCheckPassedSource ?? null}
            downloadedSourceOverride={synced.runningSource ?? null}
            externalPlcActive={synced.externalPlcActive}
            builtinPlcRunning={synced.builtinPlcRunning}
            watchOverride={synced.watch}
            runningOverride={!synced.externalPlcActive && synced.builtinPlcRunning}
            hidePopoutButton
            onChangeMode={(mode) => sendLadderPopoutAction({ type: 'change_mode', mode })}
            onSaveProgramToProject={(mode, source) =>
              sendLadderPopoutAction({ type: 'save_program', mode, source })
            }
            onCompileSource={async (src) => compileAndDiagnoseLadder(src)}
            onDownloadAndRun={(source) => requestPopoutDownloadAndRun(source)}
            onStopBuiltinPlc={() => sendLadderPopoutAction({ type: 'stop_builtin' })}
            onResetScene={() => sendLadderPopoutAction({ type: 'reset_scene' })}
            onRestoreDemoProgram={() => sendLadderPopoutAction({ type: 'restore_demo' })}
            onRunSelfCheck={async (source) =>
              runLadderSelfCheck({
                sceneId: synced.sceneId,
                source,
                brand: synced.brand,
                targetProfile: synced.targetProfile,
                wiringMode: synced.wiringMode,
                ioMappings: synced.ioMappings,
                cabinetWires: synced.cabinetWires,
                cabinetComponents: synced.cabinetComponents,
              })
            }
            onSelfCheckResult={(checkedSource, checkedMode, result) =>
              sendLadderPopoutAction({
                type: 'report_self_check_result',
                mode: checkedMode,
                source: checkedSource,
                passed: result.passed,
              })
            }
            onSwitchToBuiltinPlc={() => sendLadderPopoutAction({ type: 'switch_to_builtin' })}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            正在与主实训工作台同步梯形图会话…
          </div>
        )}
      </div>
    </div>
  )
}
