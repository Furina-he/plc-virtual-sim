import { useState } from 'react'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import {
  resolveDriverIoProfile,
  type HmiProjectData,
  type HmiWidgetConfig,
  type PlcProject,
} from '@plc-sim/core'
import {
  createDefaultHmiProjectForScene,
  HMI_WIDGET_CATALOG,
  HmiStudioCanvas,
  rebaseHmiProjectForBrand,
} from '@plc-sim/hmi-studio'
import type { AutomationRuntimeStatus } from '@plc-sim/sim-worker'
import { GripVertical, Layers, Redo2, Undo2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  useModalHotkeyIsolation,
  useScopedHotkey,
  WORKBENCH_HOTKEY_MAP,
} from '@/lib/hotkeys'
import { resolvePlcConnectionPresentation } from '@/lib/plc-status-presentation'
import { cn } from '@/lib/utils'
import { useSimTelemetryStore } from '@/store/sim-telemetry-store'

export interface HmiWorkbenchModalProps {
  readonly open: boolean
  readonly activeProject: PlcProject
  readonly automation?: AutomationRuntimeStatus | null
  readonly isMockLoopback?: boolean
  readonly canUndo?: boolean
  readonly canRedo?: boolean
  readonly onUndo?: () => void
  readonly onRedo?: () => void
  readonly onClose: () => void
  readonly onChangeHmiProject: (next: HmiProjectData) => void
  readonly onWriteRegister: (regIndex: number, value: number) => void
}

function SortableHmiLayerRow({ widget }: { readonly widget: HmiWidgetConfig }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: widget.id,
  })

  const style: React.CSSProperties = {
    transform: transform
      ? `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)`
      : undefined,
    transition,
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={cn(
        'flex cursor-grab items-center justify-between gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-xs select-none active:cursor-grabbing',
        isDragging && 'z-50 border-primary bg-accent shadow-md',
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <GripVertical className="size-3 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium text-foreground">{widget.label || widget.kind}</span>
      </span>
      <Badge variant="outline" className="mono h-5 shrink-0 px-1.5 text-xs">
        R{widget.hmiRegisterIndex}
      </Badge>
    </div>
  )
}

export function HmiWorkbenchModal(props: HmiWorkbenchModalProps) {
  const { open, activeProject } = props
  const storeSnap = useSimTelemetryStore((s) => (open ? s.uiSnapshot : null))
  const automation = props.automation !== undefined ? props.automation : (storeSnap?.automation ?? null)
  const plcDriver =
    storeSnap?.plcBridge.driver && storeSnap.plcBridge.driver !== 'BUILTIN_IEC'
      ? storeSnap.plcBridge.driver
      : activeProject.driver
  const plcPresentation = resolvePlcConnectionPresentation({
    driver: plcDriver,
    bridgeState: storeSnap?.plcBridge.state ?? 'Configured',
    builtinPlcRunning: Boolean(automation?.builtinPlcRunning),
    rttUs: storeSnap?.plcBridge.lastRttUs ?? storeSnap?.upiHeader.sidecarRttUs ?? 0,
    diagnosticCode: storeSnap?.plcBridge.diagnosticCode ?? null,
    diagnosticMessage: storeSnap?.plcBridge.diagnosticMessage ?? null,
    modbusRunCoilConfigured: Boolean(activeProject.plcConfig?.modbusRunCoilAddress?.trim()),
    isMockLoopback: props.isMockLoopback,
  })
  const isOfflineExternal =
    plcDriver !== 'BUILTIN_IEC' && (storeSnap?.plcBridge.state ?? 'Configured') !== 'PlcRunSynced'
  useModalHotkeyIsolation(open)

  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.undo.keys,
    'modal',
    (evt) => {
      evt.preventDefault()
      props.onUndo?.()
    },
    { enabled: open && Boolean(props.onUndo), enableOnFormTags: ['input'] },
    [open, props.onUndo],
  )

  useScopedHotkey(
    WORKBENCH_HOTKEY_MAP.redo.keys,
    'modal',
    (evt) => {
      evt.preventDefault()
      props.onRedo?.()
    },
    { enabled: open && Boolean(props.onRedo), enableOnFormTags: ['input'] },
    [open, props.onRedo],
  )

  const [showLayerSorter, setShowLayerSorter] = useState(false)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))

  const brand =
    activeProject.driver === 'BUILTIN_IEC'
      ? (automation?.brand ?? 'SIEMENS')
      : resolveDriverIoProfile(activeProject.driver).brand
  const modbusPreset = activeProject.plcConfig?.modbusPreset ?? 'STANDARD'
  const modbusZeroBased = activeProject.plcConfig?.modbusZeroBased ?? true
  const project: HmiProjectData = activeProject.hmiProject
    ? rebaseHmiProjectForBrand(
        activeProject.sceneId,
        activeProject.hmiProject,
        brand,
        modbusPreset,
        modbusZeroBased,
      )
    : createDefaultHmiProjectForScene(
        activeProject.sceneId,
        brand,
        modbusPreset,
        modbusZeroBased,
      )
  const activeScreen =
    project.screens.find((s) => s.id === project.activeScreenId) ?? project.screens[0]!
  const activeAlarmMessage = automation?.sceneSnapshot.safety.activeAlarms[0]?.message ?? null

  const handleReorderLayers = (evt: DragEndEvent): void => {
    const { active, over } = evt
    if (!over || active.id === over.id) return
    const oldIndex = activeScreen.widgets.findIndex((w) => w.id === active.id)
    const newIndex = activeScreen.widgets.findIndex((w) => w.id === over.id)
    if (oldIndex < 0 || newIndex < 0) return
    const nextWidgets = arrayMove([...activeScreen.widgets], oldIndex, newIndex)
    props.onChangeHmiProject({
      ...project,
      screens: project.screens.map((s) =>
        s.id === activeScreen.id ? { ...s, widgets: nextWidgets } : s,
      ),
    })
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && props.onClose()}>
      <DialogContent
        className="flex h-[90vh] max-h-[calc(100vh-20px)] w-[96vw] max-w-[1120px] flex-col gap-2 overflow-clip p-3.5 sm:max-w-[1120px]"
        aria-label="内置 800x480 工业触摸屏组态器"
      >
        <DialogHeader className="shrink-0 gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
            <div className="flex items-center gap-2">
              <Badge variant="default" className="mono h-5 px-2 text-xs">
                {activeProject.sceneId}
              </Badge>
              <DialogTitle className="text-sm font-semibold">
                内置 7″ 工业触摸屏（800×480 · 当前画面 {activeScreen.widgets.length} 个控件）
              </DialogTitle>
            </div>
            <div className="flex items-center gap-1.5">
              {props.onUndo && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex">
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="outline"
                        disabled={!props.canUndo}
                        onClick={props.onUndo}
                        aria-label="撤销 HMI 组态编辑"
                      >
                        <Undo2 className="size-3.5" />
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="flex items-center gap-1.5">
                    <span>撤销组态编辑</span>
                    <Kbd>Ctrl+Z</Kbd>
                  </TooltipContent>
                </Tooltip>
              )}
              {props.onRedo && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex">
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="outline"
                        disabled={!props.canRedo}
                        onClick={props.onRedo}
                        aria-label="重做 HMI 组态编辑"
                      >
                        <Redo2 className="size-3.5" />
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="flex items-center gap-1.5">
                    <span>重做组态编辑</span>
                    <Kbd>Ctrl+Y</Kbd>
                  </TooltipContent>
                </Tooltip>
              )}
              <Button
                type="button"
                size="xs"
                variant={showLayerSorter ? 'secondary' : 'outline'}
                className="gap-1"
                onClick={() => setShowLayerSorter((v) => !v)}
              >
                <Layers className="size-3" />
                <span>图层拖拽排序 ({activeScreen.widgets.length})</span>
              </Button>
            </div>
          </div>
          <DialogDescription className="text-xs">
            支持 {HMI_WIDGET_CATALOG.length} 类标准工业组态控件拖拽摆放与 PLC 寄存器同步；支持 Ctrl+Z 撤销、按 Esc 关闭。
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 gap-2.5 overflow-clip">
          {showLayerSorter && (
            <aside
              className="flex w-52 shrink-0 flex-col gap-2 rounded-md border border-border bg-sidebar p-2.5"
              aria-label="组态控件图层排序"
            >
              <p className="text-xs font-semibold text-muted-foreground">
                拖拽调整控件叠放层级
              </p>
              <ScrollArea className="min-h-0 flex-1">
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleReorderLayers}
                >
                  <SortableContext
                    items={activeScreen.widgets.map((w) => w.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    <div className="flex flex-col gap-1 pr-1">
                      {activeScreen.widgets.map((widget) => (
                        <SortableHmiLayerRow key={widget.id} widget={widget} />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
              </ScrollArea>
            </aside>
          )}

          <div className="min-h-0 flex-1 overflow-clip">
            <HmiStudioCanvas
              project={project}
              brand={brand}
              modbusZeroBased={modbusZeroBased}
              registers={automation?.hmiRegisters ?? []}
              activeAlarmMessage={activeAlarmMessage}
              offlineReadOnly={isOfflineExternal}
              controllerStatus={{
                label: plcPresentation.label,
                tone: plcPresentation.tone,
                channelLabel:
                  plcDriver === 'BUILTIN_IEC'
                    ? `内置软 PLC (${brand === 'SIEMENS' ? '西门子语义' : brand === 'MODBUS' ? 'Modbus 语义' : '三菱语义'})`
                    : props.isMockLoopback
                      ? `本地环回模拟 (${brand === 'SIEMENS' ? 'S7 语义' : brand === 'MODBUS' ? 'Modbus 语义' : '三菱语义'})`
                      : brand === 'SIEMENS'
                        ? 'PROFINET / S7 外部联调'
                        : brand === 'MODBUS'
                          ? '通用 Modbus TCP 外部联调'
                          : 'MC / SLMP 外部联调',
              }}
              initialMode="runtime"
              onChangeProject={props.onChangeHmiProject}
              onWriteRegister={(regIndex, value) => {
                if (isOfflineExternal) return
                props.onWriteRegister(regIndex, value)
              }}
              onResetToPreset={() =>
                props.onChangeHmiProject(
                  createDefaultHmiProjectForScene(
                    activeProject.sceneId,
                    brand,
                    modbusPreset,
                    modbusZeroBased,
                  ),
                )
              }
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
