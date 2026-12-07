import { useEffect, useState } from 'react'
import { Redo2, Undo2 } from 'lucide-react'
import { AppTitleBar } from '@/components/AppTitleBar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useScopedHotkey, WORKBENCH_HOTKEY_MAP } from '@/lib/hotkeys'
import {
  sendSchematicPopoutAction,
  subscribeSchematicState,
  type SchematicPopoutSyncState,
} from '@/schematics/popout-bridge'
import { useWorkbenchStore } from '@/store/workbench-store'
import { InteractiveSchematicView } from './InteractiveSchematicView'

/**
 * Dedicated full-window interactive GB/T 4728 schematic view (`?view=schematic-popout`).
 * Uses shared neutral `AppTitleBar` and `react-hotkeys-hook` scoped shortcuts.
 */
export function SchematicPopoutView() {
  const initialSceneId = useWorkbenchStore((s) => s.activeProject.sceneId)
  const setTheme = useWorkbenchStore((s) => s.setTheme)

  const [synced, setSynced] = useState<SchematicPopoutSyncState>({
    sceneId: initialSceneId,
    theme: useWorkbenchStore.getState().theme,
    showCurrentFlow: true,
    activeInteractionMode: 'wire',
    wires: [],
    simSnap: null,
    highlightedComponentId: null,
    selectedWireId: null,
    hoveredTerminalKey: null,
    wiringStartKey: null,
    dmmRedKey: null,
    dmmBlackKey: null,
    nextWireHint: null,
    antiSpoilerLocked: false,
    wrongWireIds: [],
    mountedComponentIds: undefined,
    canUndo: false,
    canRedo: false,
    statusBanner: null,
  })

  useEffect(() => {
    const unsub = subscribeSchematicState((next) => {
      setSynced(next)
      setTheme(next.theme)
    })
    sendSchematicPopoutAction({ type: 'request_state' })
    return unsub
  }, [setTheme])

  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.undo.keys,
    'global',
    () => sendSchematicPopoutAction({ type: 'undo' }),
    {},
    [],
  )

  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.redo.keys,
    'global',
    () => sendSchematicPopoutAction({ type: 'redo' }),
    {},
    [],
  )

  return (
    <div
      className="flex h-full w-full flex-col overflow-clip bg-background text-foreground"
      data-surface="schematic-popout"
    >
      <AppTitleBar
        showDisplayToggles={false}
        left={
          <div className="flex min-w-0 items-center gap-2">
            <Badge variant="default" className="mono h-5 px-1.5 text-xs">
              {synced.sceneId}
            </Badge>
            <span className="truncate text-xs font-semibold">GB/T 4728 交互电气原理图</span>
            <ButtonGroup aria-label="原理图窗口撤销与重做">
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-xs"
                      disabled={!synced.canUndo}
                      onClick={() => sendSchematicPopoutAction({ type: 'undo' })}
                      aria-label="撤销上一步操作"
                    >
                      <Undo2 className="size-3.5" />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {synced.canUndo ? '撤销 (Ctrl+Z)' : '暂无可撤销操作'}
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-xs"
                      disabled={!synced.canRedo}
                      onClick={() => sendSchematicPopoutAction({ type: 'redo' })}
                      aria-label="重做操作"
                    >
                      <Redo2 className="size-3.5" />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {synced.canRedo ? '重做 (Ctrl+Y)' : '暂无可重做操作'}
                </TooltipContent>
              </Tooltip>
            </ButtonGroup>
            {synced.statusBanner && (
              <Badge variant="secondary" className="h-5 truncate text-xs font-normal">
                {synced.statusBanner}
              </Badge>
            )}
          </div>
        }
        right={
          <span className="hidden text-xs text-muted-foreground sm:inline">
            与主三维工作台实时双向联动
          </span>
        }
      />
      <main className="min-h-0 flex-1 overflow-clip">
        <InteractiveSchematicView
          sceneId={synced.sceneId}
          wires={synced.wires}
          simSnap={synced.simSnap}
          showCurrentFlow={synced.showCurrentFlow}
          defaultFitMode="contain"
          activeInteractionMode={synced.activeInteractionMode}
          highlightedComponentId={synced.highlightedComponentId}
          selectedWireId={synced.selectedWireId ?? null}
          hoveredTerminalKey={synced.hoveredTerminalKey}
          wiringStartKey={synced.wiringStartKey}
          dmmRedKey={synced.dmmRedKey}
          dmmBlackKey={synced.dmmBlackKey}
          nextWireHint={synced.nextWireHint}
          antiSpoilerLocked={synced.antiSpoilerLocked}
          wrongWireIds={synced.wrongWireIds}
          mountedComponentIds={synced.mountedComponentIds}
          hidePopoutButton
          onToggleCurrentFlow={() => sendSchematicPopoutAction({ type: 'toggle_current_flow' })}
          onHoverDevice={(componentId) =>
            sendSchematicPopoutAction({ type: 'hover_device', componentId })
          }
          onHoverTerminal={(terminalKey) =>
            sendSchematicPopoutAction({ type: 'hover_terminal', terminalKey })
          }
          onFocusDevice={(componentId) =>
            sendSchematicPopoutAction({ type: 'focus_device', componentId })
          }
          onClickTerminal={(componentId, terminalId, shiftKey) =>
            sendSchematicPopoutAction({
              type: 'terminal_click',
              componentId,
              terminalId,
              shiftKey,
            })
          }
          onClickWire={(wireId) => sendSchematicPopoutAction({ type: 'wire_click', wireId })}
          onRemoveWire={(wireId) => sendSchematicPopoutAction({ type: 'wire_remove', wireId })}
          onHoverWire={(wireId) => sendSchematicPopoutAction({ type: 'wire_hover', wireId })}
        />
      </main>
    </div>
  )
}
