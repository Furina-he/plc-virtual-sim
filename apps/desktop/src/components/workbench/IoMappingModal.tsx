import { useMemo, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import {
  canonicalizePlcAddress,
  deriveCabinetIoMappings,
  detectIoMappingConflicts,
  exportIoMappingsToCsv,
  exportIoMappingsToMarkdown,
  generateDefaultIoTemplate,
  MODBUS_BRAND_PRESETS,
  resolveDriverIoProfile,
  validatePlcAddressForPort,
  type IoMappingEntry,
  type ModbusBrandPreset,
  type PlcBrand,
  type PlcDriverKind,
  type PlcProject,
  type PlcTargetProfile,
  type SignalKind,
  type WiringMode,
} from '@plc-sim/core'
import {
  getOfflineTemplateStSource,
  isBenchmarkAutomationSceneId,
  type AutomationRuntimeStatus,
} from '@plc-sim/sim-worker'
import {
  buildPlcOfflineTemplatePackage,
  isInternalLadderDialect,
} from '@plc-sim/training-packs'
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  GripVertical,
  Info,
  LayoutGrid,
  Redo2,
  RotateCcw,
  Sparkles,
  Table2,
  Undo2,
} from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  useModalHotkeyIsolation,
  useScopedHotkey,
  WORKBENCH_HOTKEY_MAP,
} from '@/lib/hotkeys'
import { resolvePlcConnectionPresentation } from '@/lib/plc-status-presentation'
import { cn } from '@/lib/utils'
import { useSimTelemetryStore } from '@/store/sim-telemetry-store'

type IoViewMode = 'visual' | 'table'

export interface IoCardPlcStatus {
  readonly state: 'run' | 'stop' | 'fault'
  readonly label: 'RUN' | 'ONLINE' | 'STOP' | 'FAULT'
  readonly detail: string
}

export type IoWizardStep = 1 | 2 | 3

export interface IoWizardState {
  readonly enabled: boolean
  readonly step: IoWizardStep
  readonly selectedPortId: string | null
  readonly boundAddress: string | null
  readonly verified: boolean
  readonly pending3dVerify?: boolean
}

export function createInitialIoWizardState(enabled = false): IoWizardState {
  return {
    enabled,
    step: 1,
    selectedPortId: null,
    boundAddress: null,
    verified: false,
    pending3dVerify: false,
  }
}

export function advanceIoWizardOnPortSelect(
  prev: IoWizardState,
  portId: string,
): IoWizardState {
  if (!prev.enabled) return prev
  return {
    ...prev,
    step: 2,
    selectedPortId: portId,
    boundAddress: null,
    verified: false,
    pending3dVerify: false,
  }
}

export function advanceIoWizardOnAddressBind(
  prev: IoWizardState,
  portId: string,
  address: string,
): IoWizardState {
  if (!prev.enabled) return prev
  return {
    ...prev,
    step: 3,
    selectedPortId: portId,
    boundAddress: address,
    verified: false,
    pending3dVerify: false,
  }
}

export function markIoWizardPending3dVerify(prev: IoWizardState): IoWizardState {
  if (!prev.enabled || prev.step !== 3) return prev
  return {
    ...prev,
    pending3dVerify: true,
    verified: false,
  }
}

export function advanceIoWizardOnForceVerify(prev: IoWizardState): IoWizardState {
  if (!prev.enabled) return prev
  return {
    ...prev,
    step: 3,
    verified: true,
    pending3dVerify: false,
  }
}

/**
 * Resolves the center PLC terminal card RUN/STOP/FAULT LED state consistently across
 * both built-in soft PLC (`BUILTIN_IEC`) and external PLC / loopback adapters via
 * the unified `resolvePlcConnectionPresentation` single source of truth.
 */
export function resolveIoCardPlcStatus(input: {
  readonly driver: PlcDriverKind
  readonly bridgeState?: string | null
  readonly builtinPlcRunning?: boolean
  readonly rttUs?: number
  readonly diagnosticCode?: string | null
  readonly diagnosticMessage?: string | null
  readonly modbusRunCoilConfigured?: boolean
  readonly isMockLoopback?: boolean
}): IoCardPlcStatus {
  const pres = resolvePlcConnectionPresentation(input)
  return {
    state: pres.ledState,
    label: pres.shortLed,
    detail: pres.label,
  }
}

export interface IoMappingModalProps {
  readonly open: boolean
  readonly activeProject: PlcProject
  readonly automation?: AutomationRuntimeStatus | null
  readonly plcBridgeDriver?: PlcDriverKind
  readonly plcBridgeState?: string
  readonly plcRttUs?: number
  readonly plcDiagnosticCode?: string | null
  readonly plcDiagnosticMessage?: string | null
  readonly isMockLoopback?: boolean
  readonly canUndo?: boolean
  readonly canRedo?: boolean
  readonly onUndo?: () => void
  readonly onRedo?: () => void
  readonly verifiedForcedPortIds?: ReadonlySet<string>
  readonly onClose: () => void
  readonly onVerifyWith3dIoTags?: () => void
  readonly onChangeWiringMode: (mode: WiringMode) => void
  readonly onUpdateMappings: (entries: readonly IoMappingEntry[]) => void
  readonly onApplyTemplate: (
    brand: PlcBrand,
    targetProfile: PlcTargetProfile,
    mitsuArea?: 'M' | 'X_EXT',
    modbusPreset?: ModbusBrandPreset,
  ) => void
  readonly onSetForceDigital: (
    portId: string,
    enabled: boolean,
    value: boolean,
  ) => void | boolean | Promise<boolean | void>
  readonly onSetForceAnalog: (
    portId: string,
    enabled: boolean,
    rawValue: number,
  ) => void | boolean | Promise<boolean | void>
  readonly onNotice: (msg: string, severity?: 'ok' | 'partial' | 'error') => void
}

function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export type TerminalSlotBindingInput =
  | string
  | { readonly plcAddress: string; readonly direction: Exclude<SignalKind, 'HMI_REG'> }

export function buildTerminalSlots(
  brand: PlcBrand,
  profile: PlcTargetProfile,
  existingAddresses: readonly TerminalSlotBindingInput[],
  modbusPreset: ModbusBrandPreset = 'STANDARD',
  modbusZeroBased = true,
): { readonly inputs: readonly string[]; readonly outputs: readonly string[] } {
  const mbPresetDef = MODBUS_BRAND_PRESETS[modbusPreset] ?? MODBUS_BRAND_PRESETS.STANDARD
  const mbShift = modbusZeroBased ? 0 : 1
  const baseInputs =
    brand === 'SIEMENS'
      ? profile === 'PHYSICAL_PLC'
        ? [
            'I10.0', 'I10.1', 'I10.2', 'I10.3', 'I10.4', 'I10.5', 'I10.6', 'I10.7',
            'I11.0', 'I11.1', 'I11.2', 'I11.3', 'IW96', 'IW98',
          ]
        : [
            'I0.0', 'I0.1', 'I0.2', 'I0.3', 'I0.4', 'I0.5', 'I0.6', 'I0.7',
            'I1.0', 'I1.1', 'I1.2', 'I1.3', 'IW64', 'IW66',
          ]
      : brand === 'MODBUS'
        ? [
            ...Array.from({ length: 12 }, (_, i) => `C${mbPresetDef.diCoilBase + mbShift + i}`),
            `HR${mbPresetDef.aiHrBase + mbShift}`,
            `HR${mbPresetDef.aiHrBase + mbShift + 1}`,
          ]
        : profile === 'PHYSICAL_PLC'
          ? [
              'M100', 'M101', 'M102', 'M103', 'M104', 'M105', 'M106', 'M107',
              'M108', 'M109', 'M110', 'M111', 'D100', 'D102',
            ]
          : [
              'X000', 'X001', 'X002', 'X003', 'X004', 'X005', 'X006', 'X007',
              'X010', 'X011', 'X012', 'X013', 'D100', 'D102',
            ]

  const baseOutputs =
    brand === 'SIEMENS'
      ? [
          'Q0.0', 'Q0.1', 'Q0.2', 'Q0.3', 'Q0.4', 'Q0.5', 'Q0.6', 'Q0.7',
          'Q1.0', 'Q1.1', 'Q1.2', 'Q1.3', 'QW80', 'QW82',
        ]
      : brand === 'MODBUS'
        ? [
            ...Array.from({ length: 12 }, (_, i) => `C${mbPresetDef.doCoilBase + mbShift + i}`),
            `HR${mbPresetDef.aoHrBase + mbShift}`,
            `HR${mbPresetDef.aoHrBase + mbShift + 1}`,
          ]
        : [
            'Y000', 'Y001', 'Y002', 'Y003', 'Y004', 'Y005', 'Y006', 'Y007',
            'Y010', 'Y011', 'Y012', 'Y013', 'D200', 'D202',
          ]

  const inputs = [...baseInputs]
  const outputs = [...baseOutputs]

  for (const entry of existingAddresses) {
    const raw = typeof entry === 'string' ? entry : entry.plcAddress
    const explicitDir = typeof entry === 'string' ? null : entry.direction
    if (explicitDir) {
      const check = validatePlcAddressForPort(brand, explicitDir, raw, {
        targetProfile: profile,
        modbusZeroBased,
      })
      if (!check.ok) continue
      const clean = check.address.canonical
      if (explicitDir === 'DI' || explicitDir === 'AI') {
        if (!inputs.includes(clean)) inputs.push(clean)
      } else {
        if (!outputs.includes(clean)) outputs.push(clean)
      }
      continue
    }

    const clean = canonicalizePlcAddress(brand, raw, {
      targetProfile: profile,
      modbusZeroBased,
    })
    if (!clean) continue
    if (brand === 'MODBUS') {
      const isOut =
        clean.startsWith('DI') ||
        clean.startsWith('IR') ||
        baseOutputs.includes(clean)
      if (isOut) {
        if (!outputs.includes(clean)) outputs.push(clean)
      } else if (!inputs.includes(clean) && !outputs.includes(clean)) {
        inputs.push(clean)
      }
      continue
    }
    const isInput =
      clean.startsWith('I') || clean.startsWith('X') || clean.startsWith('M') || clean.startsWith('D1')
    const isOutput = clean.startsWith('Q') || clean.startsWith('Y') || clean.startsWith('D2')
    if (isInput && !inputs.includes(clean)) inputs.push(clean)
    else if (isOutput && !outputs.includes(clean)) outputs.push(clean)
  }

  return { inputs, outputs }
}

function DraggableAddressChip({
  address,
  assigned,
  disabled,
}: {
  readonly address: string
  readonly assigned: boolean
  readonly disabled: boolean
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `chip:${address}`,
    disabled,
    data: { type: 'address_chip', address },
  })

  const style = transform
    ? { transform: `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)` }
    : undefined

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      className={cn(
        'mono inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-xs select-none',
        disabled
          ? 'cursor-not-allowed border-border/50 bg-muted/40 text-muted-foreground opacity-50'
          : 'cursor-grab border-border bg-card text-foreground hover:border-primary active:cursor-grabbing',
        assigned && 'border-primary/40 bg-primary/10 text-primary',
        isDragging && 'z-50 shadow-md ring-1 ring-primary',
      )}
    >
      <GripVertical className="size-3 text-muted-foreground" />
      <span>{address}</span>
    </div>
  )
}

function DroppableIoRow({
  portId,
  hasConflict,
  dropCompatible,
  children,
}: {
  readonly portId: string
  readonly hasConflict: boolean
  readonly dropCompatible: boolean
  readonly children: React.ReactNode
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: `row:${portId}`,
    data: { type: 'port_target', portId },
  })

  return (
    <tr
      ref={setNodeRef}
      className={cn(
        'border-b border-border/60',
        hasConflict && 'io-conflict-stripe bg-[var(--signal-warn-bg)]/45',
        isOver &&
          (dropCompatible
            ? 'bg-primary/10 ring-1 ring-inset ring-primary'
            : 'bg-destructive/10 ring-1 ring-inset ring-destructive'),
      )}
    >
      {children}
    </tr>
  )
}

/** Visual 3-Column Draggable/Droppable 3D Field Device Port Card */
function VisualPortCard({
  portId,
  label,
  direction,
  plcAddress,
  valid,
  errorMessage,
  hasConflict,
  dropCompatible,
  liveDigital,
  liveAnalog,
  forced,
  wizardSelected,
  wizardPickActive,
  onWizardSelect,
  onToggleForce,
  onChangeAddress,
}: {
  readonly portId: string
  readonly label: string
  readonly direction: 'DI' | 'DO' | 'AI' | 'AO'
  readonly plcAddress: string
  readonly valid: boolean
  readonly errorMessage?: string
  readonly hasConflict: boolean
  readonly dropCompatible: boolean
  readonly liveDigital: boolean
  readonly liveAnalog: number
  readonly forced: boolean
  readonly wizardSelected?: boolean
  readonly wizardPickActive?: boolean
  readonly onWizardSelect?: () => void
  readonly onToggleForce?: () => void
  readonly onChangeAddress: (next: string) => void
}) {
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({
    id: `vport-drag:${portId}`,
    data: { type: 'port_card', portId, direction, label },
  })
  const { isOver, setNodeRef: setDropRef } = useDroppable({
    id: `vport-drop:${portId}`,
    data: { type: 'port_target', portId },
  })

  const isDigital = direction === 'DI' || direction === 'DO'

  return (
    <div
      ref={(node) => {
        setDragRef(node)
        setDropRef(node)
      }}
      data-visual-port={portId}
      data-wizard-selected={wizardSelected ? 'true' : undefined}
      onClick={(e) => {
        if (!onWizardSelect) return
        if ((e.target as HTMLElement | null)?.closest('input, button')) return
        onWizardSelect()
      }}
      className={cn(
        'flex flex-col gap-1.5 rounded-md border bg-card p-2.5 text-xs transition-shadow',
        hasConflict
          ? 'io-conflict-stripe border-[var(--signal-warn-border)]'
          : !valid
            ? 'border-destructive'
            : 'border-border',
        wizardSelected && 'border-primary bg-primary/8 ring-2 ring-primary/60',
        wizardPickActive && !wizardSelected && 'cursor-pointer border-primary/50 hover:border-primary hover:bg-primary/5',
        isOver &&
          (dropCompatible
            ? 'border-primary ring-2 ring-primary/40'
            : 'border-destructive bg-destructive/8 ring-2 ring-destructive/45'),
        isDragging && 'opacity-50',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div
          {...attributes}
          {...listeners}
          className="flex min-w-0 flex-1 cursor-grab items-center gap-1.5 active:cursor-grabbing"
          title="拖动本信号卡片至中央 PLC 端子槽位完成绑定"
        >
          <GripVertical className="size-3.5 shrink-0 text-muted-foreground" />
          <span
            className={cn(
              'size-2 shrink-0 rounded-full',
              isDigital
                ? liveDigital
                  ? 'bg-[var(--signal-ok)]'
                  : 'bg-muted-foreground/40'
                : 'bg-primary',
            )}
          />
          <span className="truncate font-medium text-foreground">{label}</span>
        </div>
        <Badge variant="outline" className="mono h-5 shrink-0 rounded-sm px-1.5 text-xs">
          {direction}
        </Badge>
      </div>

      <div className="flex items-center justify-between gap-1.5">
        <Input
          type="text"
          aria-label={`${label} 映射地址`}
          value={plcAddress}
          onChange={(e) => onChangeAddress(e.target.value)}
          className={cn(
            'mono h-7 w-24 px-2 text-xs font-semibold',
            !valid && 'border-destructive',
            hasConflict && 'border-[var(--signal-warn)]',
          )}
        />
        {isDigital && onToggleForce ? (
          <Button
            type="button"
            size="xs"
            variant={forced ? 'default' : 'outline'}
            onClick={onToggleForce}
            className={cn(
              'h-7 px-2 text-xs',
              forced &&
                'border-[var(--signal-warn-border)] bg-[var(--signal-warn)] text-white hover:bg-[var(--signal-warn)]/90',
            )}
          >
            {forced ? '已强制' : liveDigital ? 'ON' : 'OFF'}
          </Button>
        ) : (
          <span className="mono text-xs font-semibold text-primary">RAW {liveAnalog}</span>
        )}
      </div>

      {!valid && errorMessage && (
        <span className="text-xs text-destructive">{errorMessage}</span>
      )}
    </div>
  )
}

/** Center PLC Hardware Terminal Slot (both Draggable & Droppable!) */
function VisualPlcTerminalSlot({
  address,
  boundPorts,
  active,
  hasConflict,
  dropCompatible,
  wizardSelectable,
  wizardBoundHighlight,
  onWizardPickAddress,
}: {
  readonly address: string
  readonly boundPorts: readonly { readonly portId: string; readonly label: string }[]
  readonly active: boolean
  readonly hasConflict: boolean
  readonly dropCompatible: boolean
  readonly wizardSelectable?: boolean
  readonly wizardBoundHighlight?: boolean
  readonly onWizardPickAddress?: (address: string) => void
}) {
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({
    id: `vslot-drag:${address}`,
    data: { type: 'address_chip', address },
  })
  const { isOver, setNodeRef: setDropRef } = useDroppable({
    id: `vslot-drop:${address}`,
    data: { type: 'plc_slot', address },
  })

  const isBound = boundPorts.length > 0

  return (
    <div
      ref={(node) => {
        setDragRef(node)
        setDropRef(node)
      }}
      {...attributes}
      {...listeners}
      onClick={() => {
        if (wizardSelectable && onWizardPickAddress) onWizardPickAddress(address)
      }}
      data-plc-terminal={address}
      data-wizard-selectable={wizardSelectable ? 'true' : undefined}
      className={cn(
        'flex cursor-grab items-center justify-between gap-2 rounded-sm border px-2 py-1.5 text-xs select-none active:cursor-grabbing',
        hasConflict
          ? 'io-conflict-stripe border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)]/50'
          : isBound
            ? 'border-primary/40 bg-primary/8'
            : 'border-border bg-card hover:border-primary/50',
        wizardSelectable && 'cursor-pointer border-primary/70 ring-1 ring-primary/50 hover:bg-primary/15',
        wizardBoundHighlight && 'border-primary bg-primary/15 ring-2 ring-primary/70',
        isOver &&
          (dropCompatible
            ? 'border-primary bg-primary/15 ring-2 ring-primary/40'
            : 'border-destructive bg-destructive/10 ring-2 ring-destructive/45'),
        isDragging && 'opacity-50',
      )}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span
          className={cn(
            'size-2 shrink-0 rounded-full border border-border/40',
            active ? 'bg-[var(--signal-ok)]' : isBound ? 'bg-primary/50' : 'bg-muted',
          )}
        />
        <span className="mono shrink-0 font-semibold text-foreground">{address}</span>
      </div>
      <span
        className={cn(
          'truncate text-right text-xs',
          hasConflict
            ? 'font-semibold text-[var(--signal-warn-text)]'
            : isBound
              ? 'text-foreground'
              : 'text-muted-foreground',
        )}
        title={boundPorts.map((p) => p.label).join(' / ')}
      >
        {hasConflict
          ? `冲突 (${boundPorts.length})`
          : isBound
            ? boundPorts[0]!.label
            : '空闲'}
      </span>
    </div>
  )
}

export function IoMappingModal(props: IoMappingModalProps) {
  const { open, activeProject } = props
  const storeAuto = useSimTelemetryStore((s) =>
    open && props.automation === undefined ? (s.uiSnapshot?.automation ?? null) : null,
  )
  const automation = props.automation !== undefined ? props.automation : storeAuto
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

  const driverProfile = resolveDriverIoProfile(activeProject.driver)
  const [viewMode, setViewMode] = useState<IoViewMode>('visual')
  const [wizardState, setWizardState] = useState<IoWizardState>(() =>
    createInitialIoWizardState(false),
  )
  const [brandOverride, setBrandOverride] = useState<PlcBrand | null>(null)
  const [profileOverride, setProfileOverride] = useState<PlcTargetProfile | null>(null)
  const [activeDrag, setActiveDrag] = useState<
    | { readonly type: 'address_chip'; readonly address: string }
    | {
        readonly type: 'port_card'
        readonly portId: string
        readonly direction: Exclude<SignalKind, 'HMI_REG'>
        readonly label: string
      }
    | null
  >(null)
  const activeDragLabel =
    activeDrag?.type === 'address_chip'
      ? activeDrag.address
      : activeDrag?.type === 'port_card'
        ? activeDrag.label
        : null

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  const brand: PlcBrand =
    activeProject.driver === 'BUILTIN_IEC'
      ? (brandOverride ?? automation?.brand ?? 'SIEMENS')
      : driverProfile.brand
  const targetProfile: PlcTargetProfile =
    activeProject.driver === 'BUILTIN_IEC'
      ? (profileOverride ?? automation?.targetProfile ?? 'SIMULATOR')
      : driverProfile.targetProfile
  const modbusZeroBased = activeProject.plcConfig?.modbusZeroBased ?? true

  const isReadOnlyCabinet = activeProject.wiringMode === 'FULL_CABINET_WIRING'

  const derivedCabinetRows = useMemo(
    () =>
      deriveCabinetIoMappings({
        wires: activeProject.wires,
        components: activeProject.components,
        brand,
      }),
    [activeProject.wires, activeProject.components, brand],
  )

  const ports = automation?.ports ?? []
  const mappingByPort = useMemo(
    () =>
      new Map(
        (automation?.ioMappings ?? activeProject.ioMappings).map((m) => [m.portId, m.plcAddress]),
      ),
    [automation?.ioMappings, activeProject.ioMappings],
  )

  const assignedAddresses = useMemo(
    () =>
      new Set(
        Array.from(mappingByPort.values())
          .map((a) => canonicalizePlcAddress(brand, a, { targetProfile, modbusZeroBased }))
          .filter(Boolean),
      ),
    [mappingByPort, brand, targetProfile, modbusZeroBased],
  )

  const portValidations = useMemo(() => {
    const map = new Map<string, ReturnType<typeof validatePlcAddressForPort>>()
    for (const p of ports) {
      const rawAddr = mappingByPort.get(p.portId) ?? ''
      map.set(
        p.portId,
        validatePlcAddressForPort(brand, p.direction, rawAddr, {
          targetProfile,
          modbusZeroBased,
        }),
      )
    }
    return map
  }, [ports, mappingByPort, brand, targetProfile, modbusZeroBased])

  const invalidPortCount = useMemo(() => {
    let count = 0
    for (const res of portValidations.values()) {
      if (!res.ok) count += 1
    }
    return count
  }, [portValidations])

  const conflicts = useMemo(() => {
    if (isReadOnlyCabinet) return []
    const items = ports.map((p) => ({
      portId: p.portId,
      kind: p.direction,
      plcAddress: mappingByPort.get(p.portId) ?? '',
    }))
    return detectIoMappingConflicts(items, brand, { targetProfile, modbusZeroBased })
  }, [isReadOnlyCabinet, ports, mappingByPort, brand, targetProfile, modbusZeroBased])

  const conflictPortIds = useMemo(() => {
    const s = new Set<string>()
    for (const c of conflicts) {
      for (const pid of c.portIds) s.add(pid)
    }
    return s
  }, [conflicts])

  const conflictAddrSet = useMemo(
    () =>
      new Set(
        conflicts.map((c) =>
          canonicalizePlcAddress(brand, c.plcAddress, { targetProfile, modbusZeroBased }),
        ),
      ),
    [conflicts, brand, targetProfile, modbusZeroBased],
  )

  const terminalSlots = useMemo(
    () =>
      buildTerminalSlots(
        brand,
        targetProfile,
        ports.map((p) => ({
          plcAddress: mappingByPort.get(p.portId) ?? '',
          direction: p.direction,
        })),
        activeProject.plcConfig?.modbusPreset ?? 'STANDARD',
        modbusZeroBased,
      ),
    [brand, targetProfile, ports, mappingByPort, activeProject.plcConfig?.modbusPreset, modbusZeroBased],
  )

  const portsByAddress = useMemo(() => {
    const map = new Map<string, { portId: string; label: string; active: boolean }[]>()
    for (const p of ports) {
      const validation = portValidations.get(p.portId)
      if (!validation || !validation.ok) continue
      const canonicalAddr = validation.address.canonical
      const active =
        p.direction === 'DI'
          ? Boolean(automation?.diPortValues[p.portId])
          : p.direction === 'DO'
            ? Boolean(automation?.doPortValues[p.portId])
            : (p.direction === 'AI'
                ? (automation?.aiPortRaw[p.portId] ?? 0)
                : (automation?.aoPortRaw[p.portId] ?? 0)) > 0
      const list = map.get(canonicalAddr) ?? []
      list.push({ portId: p.portId, label: p.label, active })
      map.set(canonicalAddr, list)
    }
    return map
  }, [ports, portValidations, automation])

  const inputPorts = useMemo(
    () => ports.filter((p) => p.direction === 'DI' || p.direction === 'AI'),
    [ports],
  )
  const outputPorts = useMemo(
    () => ports.filter((p) => p.direction === 'DO' || p.direction === 'AO'),
    [ports],
  )

  const handleEditAddress = (portId: string, nextAddress: string): void => {
    if (isReadOnlyCabinet) return
    const nextList: IoMappingEntry[] = ports.map((p) => ({
      portId: p.portId,
      plcAddress: p.portId === portId ? nextAddress : (mappingByPort.get(p.portId) ?? ''),
    }))
    props.onUpdateMappings(nextList)
  }

  const handleDragStart = (evt: DragStartEvent): void => {
    const data = evt.active.data.current as
      | { type: 'address_chip'; address: string }
      | {
          type: 'port_card'
          portId: string
          direction: Exclude<SignalKind, 'HMI_REG'>
          label: string
        }
      | undefined
    if (data?.type === 'address_chip') {
      setActiveDrag({ type: 'address_chip', address: data.address })
    } else if (data?.type === 'port_card') {
      setActiveDrag({
        type: 'port_card',
        portId: data.portId,
        direction: data.direction,
        label: data.label,
      })
    }
  }

  const tryBindByDrop = (portId: string, address: string): void => {
    const port = ports.find((p) => p.portId === portId)
    if (!port) return
    const check = validatePlcAddressForPort(brand, port.direction, address, {
      targetProfile,
      modbusZeroBased,
    })
    if (!check.ok) {
      props.onNotice(`无法将 ${address} 绑定到「${port.label}」：${check.message}`, 'error')
      return
    }
    handleEditAddress(portId, check.address.canonical)
    setWizardState((prev) => advanceIoWizardOnAddressBind(prev, portId, check.address.canonical))
  }

  const wizardSelectedPort = useMemo(
    () =>
      wizardState.selectedPortId
        ? ports.find((p) => p.portId === wizardState.selectedPortId) ?? null
        : null,
    [wizardState.selectedPortId, ports],
  )

  const handleDragEnd = (evt: DragEndEvent): void => {
    setActiveDrag(null)
    if (isReadOnlyCabinet || !evt.over) return
    const activeData = evt.active.data.current as
      | { type: 'address_chip'; address: string }
      | {
          type: 'port_card'
          portId: string
          direction: Exclude<SignalKind, 'HMI_REG'>
          label: string
        }
      | undefined
    const overData = evt.over.data.current as
      | { type: 'port_target'; portId: string }
      | { type: 'plc_slot'; address: string }
      | undefined

    // Case 1: Drag PLC terminal address -> drop on 3D port card or table row
    if (activeData?.type === 'address_chip' && overData?.type === 'port_target') {
      tryBindByDrop(overData.portId, activeData.address)
      return
    }
    // Case 2: Drag 3D port card -> drop on center PLC terminal slot
    if (activeData?.type === 'port_card' && overData?.type === 'plc_slot') {
      tryBindByDrop(activeData.portId, overData.address)
    }
  }

  const handleExport = (format: 'csv' | 'md'): void => {
    const rows = isReadOnlyCabinet
      ? derivedCabinetRows.map((r) => ({
          portId: r.portId,
          label: r.label,
          direction: r.direction,
          plcAddress: r.plcAddress,
          comment: '3D 柜线派生',
        }))
      : ports.map((p) => ({
          portId: p.portId,
          label: p.label,
          direction: p.direction,
          plcAddress: mappingByPort.get(p.portId) ?? '',
          upiChannel: p.upiChannel,
        }))

    if (format === 'csv') {
      downloadText(
        `${activeProject.sceneId.toLowerCase()}-io-map.csv`,
        exportIoMappingsToCsv(rows),
        'text/csv;charset=utf-8',
      )
      props.onNotice('已导出 CSV 格式 I/O 分配表。', 'ok')
    } else {
      downloadText(
        `${activeProject.sceneId.toLowerCase()}-io-map.md`,
        exportIoMappingsToMarkdown(rows, {
          sceneId: activeProject.sceneId,
          title: activeProject.name,
          brand,
        }),
        'text/markdown;charset=utf-8',
      )
      props.onNotice('已导出 Markdown 格式 I/O 分配表。', 'ok')
    }
  }

  const handleExportTemplatePackage = (targetBrand: PlcBrand): void => {
    if (!automation || ports.length === 0) {
      props.onNotice('当前场景无自动化 I/O 端口可导出。', 'partial')
      return
    }
    const rawSource = automation.builtinPlcSource
    const templateStSource =
      rawSource && !isInternalLadderDialect(rawSource)
        ? rawSource
        : isBenchmarkAutomationSceneId(automation.sceneId)
          ? getOfflineTemplateStSource(automation.sceneId)
          : undefined
    const pkg = buildPlcOfflineTemplatePackage({
      sceneId: automation.sceneId,
      title: activeProject.name,
      brand: targetBrand,
      targetProfile,
      ports,
      hmiBindings: automation.hmiBindings,
      demoStSource: templateStSource,
      modbusPreset: activeProject.plcConfig?.modbusPreset,
      modbusZeroBased,
      customIoMappings: targetBrand === brand ? activeProject.ioMappings : undefined,
    })
    downloadText(pkg.tagTableCsvFile.filename, pkg.tagTableCsvFile.content, pkg.tagTableCsvFile.mime)
    downloadText(pkg.programFile.filename, pkg.programFile.content, pkg.programFile.mime)
    downloadText(
      pkg.setupChecklistFile.filename,
      pkg.setupChecklistFile.content,
      pkg.setupChecklistFile.mime,
    )
    const brandTitle =
      targetBrand === 'SIEMENS'
        ? '西门子 TIA Portal'
        : targetBrand === 'MODBUS'
          ? MODBUS_BRAND_PRESETS[activeProject.plcConfig?.modbusPreset ?? 'STANDARD'].label
          : '三菱 GX Works2/3'
    props.onNotice(
      `已导出 ${brandTitle} 离线工程模板包（${pkg.rows.length} 项点位校验通过）。`,
      'ok',
    )
  }

  const plcCardStatus = resolveIoCardPlcStatus({
    driver: props.plcBridgeDriver ?? activeProject.driver,
    bridgeState: props.plcBridgeState,
    builtinPlcRunning: automation?.builtinPlcRunning,
    rttUs: props.plcRttUs,
    diagnosticCode: props.plcDiagnosticCode,
    diagnosticMessage: props.plcDiagnosticMessage,
    modbusRunCoilConfigured: Boolean(activeProject.plcConfig?.modbusRunCoilAddress?.trim()),
    isMockLoopback: props.isMockLoopback,
  })
  const hasCardError =
    conflicts.length > 0 || invalidPortCount > 0 || plcCardStatus.state === 'fault'

  const handleResetToActiveDefaultTemplate = (): void => {
    if (isReadOnlyCabinet || ports.length === 0) return
    if (brand === 'MODBUS') {
      props.onApplyTemplate(
        'MODBUS',
        'PHYSICAL_PLC',
        undefined,
        activeProject.plcConfig?.modbusPreset ?? 'STANDARD',
      )
      return
    }
    const mitsuArea =
      brand === 'MITSUBISHI' && targetProfile === 'PHYSICAL_PLC'
        ? (activeProject.plcConfig?.mitsubishiPhysicalInputArea ?? 'M')
        : undefined
    props.onApplyTemplate(brand, targetProfile, mitsuArea)
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && props.onClose()}>
      <DialogContent
        className="flex h-[90vh] max-h-[calc(100vh-20px)] w-[96vw] max-w-[1120px] flex-col gap-2.5 overflow-clip p-4 sm:max-w-[1120px]"
        aria-label="跨品牌自由 I/O 映射工作台"
      >
        <DialogHeader className="shrink-0 gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
            <div className="flex items-center gap-2">
              <Badge variant="default" className="mono h-5 rounded-sm px-2 text-xs">
                {activeProject.sceneId}
              </Badge>
              <DialogTitle className="text-base font-medium">
                跨品牌自由 I/O 映射与在线强制台
              </DialogTitle>
            </div>

            {!isReadOnlyCabinet && ports.length > 0 && (
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="flex cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-muted/40 px-2 py-1 text-xs select-none">
                  <Sparkles className="size-3.5 text-primary" />
                  <span className="font-medium text-foreground">任务向导</span>
                  <Switch
                    checked={wizardState.enabled}
                    onCheckedChange={(checked) => {
                      setWizardState(createInitialIoWizardState(checked))
                      if (checked && viewMode !== 'visual') setViewMode('visual')
                    }}
                    data-testid="io-wizard-toggle"
                    aria-label="开启 I/O 映射三步任务向导"
                  />
                </label>

                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  spacing={0}
                  value={viewMode}
                  onValueChange={(v) => {
                    if (v === 'visual' || v === 'table') setViewMode(v)
                  }}
                  aria-label="I/O 映射视图切换"
                >
                  <ToggleGroupItem
                    value="visual"
                    className="h-7 gap-1.5 whitespace-nowrap px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                  >
                    <LayoutGrid className="size-3.5" />
                    <span>三栏拖拽视图</span>
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="table"
                    className="h-7 gap-1.5 whitespace-nowrap px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                  >
                    <Table2 className="size-3.5" />
                    <span>紧凑表格编辑</span>
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            )}
          </div>
          <DialogDescription className="text-xs">
            左右 3D 传感器/执行器卡片与中央 PLC 硬件端子支持双向拖拽改绑；支持真机防清零偏移模板、Ctrl+Z 撤销与按 Esc 关闭。
          </DialogDescription>
        </DialogHeader>

        {/* Top Toolbar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/40 p-2">
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={activeProject.wiringMode}
              onValueChange={(v) => {
                if (v === 'SOFT_IO_MAPPING' || v === 'FULL_CABINET_WIRING') {
                  props.onChangeWiringMode(v)
                }
              }}
              aria-label="控制信号映射模式"
            >
              <ToggleGroupItem
                value="SOFT_IO_MAPPING"
                className="h-7 whitespace-nowrap px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                2D 自由 I/O 映射
              </ToggleGroupItem>
              <ToggleGroupItem
                value="FULL_CABINET_WIRING"
                className="h-7 whitespace-nowrap px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                3D 柜线只读派生
              </ToggleGroupItem>
            </ToggleGroup>

            {activeProject.driver === 'BUILTIN_IEC' && (
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                spacing={0}
                value={brand}
                onValueChange={(v) => {
                  if (v === 'SIEMENS' || v === 'MITSUBISHI') {
                    setBrandOverride(v)
                    props.onApplyTemplate(v, targetProfile)
                  }
                }}
                aria-label="地址语法品牌"
              >
                <ToggleGroupItem
                  value="SIEMENS"
                  className="h-7 whitespace-nowrap px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  西门子 S7
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="MITSUBISHI"
                  className="h-7 whitespace-nowrap px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  三菱八进制
                </ToggleGroupItem>
              </ToggleGroup>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!isReadOnlyCabinet && brand !== 'MODBUS' && (
              <>
                <Button
                  type="button"
                  size="xs"
                  variant={targetProfile === 'SIMULATOR' ? 'secondary' : 'outline'}
                  className="h-7 text-xs"
                  onClick={() => {
                    setProfileOverride('SIMULATOR')
                    props.onApplyTemplate(brand, 'SIMULATOR')
                  }}
                >
                  仿真器 ({brand === 'SIEMENS' ? 'I0.0+' : 'X000+'})
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={targetProfile === 'PHYSICAL_PLC' ? 'default' : 'outline'}
                  className="h-7 text-xs"
                  onClick={() => {
                    setProfileOverride('PHYSICAL_PLC')
                    props.onApplyTemplate(brand, 'PHYSICAL_PLC', 'M')
                  }}
                >
                  真机免覆盖 ({brand === 'SIEMENS' ? 'I10.0+' : 'M100+'})
                </Button>
                {brand === 'MITSUBISHI' && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => {
                      setProfileOverride('PHYSICAL_PLC')
                      props.onApplyTemplate('MITSUBISHI', 'PHYSICAL_PLC', 'X_EXT')
                    }}
                  >
                    真机 X100+
                  </Button>
                )}
              </>
            )}
            {!isReadOnlyCabinet && brand === 'MODBUS' && (
              <Button
                type="button"
                size="xs"
                variant="default"
                className="h-7 text-xs"
                onClick={handleResetToActiveDefaultTemplate}
              >
                重置为 {MODBUS_BRAND_PRESETS[activeProject.plcConfig?.modbusPreset ?? 'STANDARD'].label}
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-7 gap-1 text-xs"
              onClick={() => handleExport('csv')}
            >
              <Download className="size-3.5" />
              <span>CSV</span>
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-7 gap-1 text-xs"
              onClick={() => handleExport('md')}
            >
              <Download className="size-3.5" />
              <span>Markdown</span>
            </Button>
            {automation && (
              <>
                {brand === 'MODBUS' ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-7 text-xs"
                    data-testid="io-export-modbus-tpl-btn"
                    onClick={() => handleExportTemplatePackage('MODBUS')}
                  >
                    Modbus 模板
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => handleExportTemplatePackage('SIEMENS')}
                    >
                      TIA 模板
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => handleExportTemplatePackage('MITSUBISHI')}
                    >
                      GX 模板
                    </Button>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {/* Editable Area: Default Visual 3-Col DnD OR Compact Table */}
        {!isReadOnlyCabinet && ports.length > 0 && (
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-clip">
            {wizardState.enabled && viewMode === 'visual' && (
              <div
                data-testid="io-wizard-bar"
                data-wizard-step={wizardState.step}
                className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-md border border-primary/35 bg-primary/8 px-3 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={wizardState.step === 1 ? 'default' : 'outline'}
                    className={cn(
                      'h-5 rounded-sm px-2 text-[11px]',
                      wizardState.step !== 1 && 'bg-card text-foreground',
                    )}
                  >
                    1. 选 3D 设备
                  </Badge>
                  <span className="text-muted-foreground">→</span>
                  <Badge
                    variant={wizardState.step === 2 ? 'default' : 'outline'}
                    className={cn(
                      'h-5 rounded-sm px-2 text-[11px]',
                      wizardState.step !== 2 && 'bg-card text-foreground',
                    )}
                  >
                    2. 选 PLC 端子
                  </Badge>
                  <span className="text-muted-foreground">→</span>
                  <Badge
                    variant={wizardState.step === 3 ? 'default' : 'outline'}
                    className={cn(
                      'h-5 rounded-sm px-2 text-[11px]',
                      wizardState.step !== 3 && 'bg-card text-foreground',
                    )}
                  >
                    3. 3D I/O 浮标强制验证
                  </Badge>
                  <span className="ml-1 text-foreground">
                    {wizardState.step === 1
                      ? '请点击左侧「传感器输入」或右侧「执行器输出」中的任一 3D 设备卡片'
                      : wizardState.step === 2 && wizardSelectedPort
                        ? `已选「${wizardSelectedPort.label} (${wizardSelectedPort.direction})」，请点击中央高亮的兼容 PLC 端子完成绑定`
                        : wizardSelectedPort && wizardState.boundAddress
                          ? (() => {
                              const liveForced = Boolean(
                                wizardSelectedPort.direction === 'DI'
                                  ? automation?.forceDiPorts[wizardSelectedPort.portId]?.enabled
                                  : wizardSelectedPort.direction === 'DO'
                                    ? automation?.forceDoPorts[wizardSelectedPort.portId]?.enabled
                                    : automation?.forceAnalogPorts[wizardSelectedPort.portId]?.enabled,
                              )
                              const reallyVerified =
                                wizardState.verified ||
                                liveForced ||
                                Boolean(props.verifiedForcedPortIds?.has(wizardSelectedPort.portId))
                              if (reallyVerified) {
                                return `已完成「${wizardSelectedPort.label}」↔ ${wizardState.boundAddress} 的在线强制验证`
                              }
                              if (wizardState.pending3dVerify) {
                                return `待验证：请在 3D 场景点击「${wizardSelectedPort.label}」浮标（或在此直接强制）完成验证`
                              }
                              return `已绑定「${wizardSelectedPort.label}」↔ ${wizardState.boundAddress}，请点击右侧按钮执行强制验证`
                            })()
                          : '请继续完成绑定验证'}
                  </span>
                </div>

                {wizardState.step === 3 && wizardSelectedPort && (() => {
                  const isDigital =
                    wizardSelectedPort.direction === 'DI' ||
                    wizardSelectedPort.direction === 'DO'
                  const liveForced = Boolean(
                    wizardSelectedPort.direction === 'DI'
                      ? automation?.forceDiPorts[wizardSelectedPort.portId]?.enabled
                      : wizardSelectedPort.direction === 'DO'
                        ? automation?.forceDoPorts[wizardSelectedPort.portId]?.enabled
                        : automation?.forceAnalogPorts[wizardSelectedPort.portId]?.enabled,
                  )
                  const isVerified =
                    wizardState.verified ||
                    liveForced ||
                    Boolean(props.verifiedForcedPortIds?.has(wizardSelectedPort.portId))
                  const analogTestRaw =
                    brand === 'MITSUBISHI' ? 2000 : brand === 'MODBUS' ? 5000 : 13824
                  return (
                    <div className="flex items-center gap-1.5">
                      {isDigital ? (
                        <Button
                          type="button"
                          size="xs"
                          variant={isVerified ? 'secondary' : 'default'}
                          data-testid="io-wizard-force-btn"
                          className="h-6 gap-1 px-2 text-xs"
                          onClick={() => {
                            void Promise.resolve(
                              props.onSetForceDigital(wizardSelectedPort.portId, true, true),
                            ).then((res) => {
                              if (res !== false) {
                                setWizardState((prev) => advanceIoWizardOnForceVerify(prev))
                              }
                            })
                          }}
                        >
                          <CheckCircle2 className="size-3" />
                          <span>{isVerified ? '已强制置 1' : '强制置 1 验证'}</span>
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="xs"
                          variant={isVerified ? 'secondary' : 'default'}
                          data-testid="io-wizard-force-analog-btn"
                          className="h-6 gap-1 px-2 text-xs"
                          onClick={() => {
                            void Promise.resolve(
                              props.onSetForceAnalog(wizardSelectedPort.portId, true, analogTestRaw),
                            ).then((res) => {
                              if (res !== false) {
                                setWizardState((prev) => advanceIoWizardOnForceVerify(prev))
                              }
                            })
                          }}
                        >
                          <CheckCircle2 className="size-3" />
                          <span>
                            {isVerified ? '已强制模拟量' : `强制 50% (${analogTestRaw})`}
                          </span>
                        </Button>
                      )}
                      {props.onVerifyWith3dIoTags && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          data-testid="io-wizard-3dio-btn"
                          className="h-6 px-2 text-xs"
                          onClick={() => {
                            // Never mark verified on navigation alone — await an actual force action
                            if (!isVerified) {
                              setWizardState((prev) => markIoWizardPending3dVerify(prev))
                            }
                            props.onVerifyWith3dIoTags?.()
                          }}
                        >
                          前往 3D I/O 浮标验证
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="h-6 px-2 text-xs"
                        onClick={() => setWizardState(createInitialIoWizardState(true))}
                      >
                        映射下一项
                      </Button>
                    </div>
                  )
                })()}
              </div>
            )}

            {conflicts.length > 0 && (
              <Alert
                className="io-conflict-stripe shrink-0 border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)]/60 px-3 py-2"
                data-testid="io-conflict-banner"
              >
                <AlertTriangle className="size-4 text-[var(--signal-warn)]" />
                <AlertDescription className="text-xs text-[var(--signal-warn-text)]">
                  检测到 {conflicts.length} 处重复地址冲突：
                  {conflicts.map((c) => c.plcAddress).join('、')}（已以斜纹标出）
                </AlertDescription>
              </Alert>
            )}

            <DndContext
              sensors={sensors}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
            >
              {viewMode === 'visual' ? (
                <div
                  className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-clip md:grid-cols-[minmax(0,1fr)_minmax(290px,1.25fr)_minmax(0,1fr)]"
                  data-testid="io-visual-3col"
                >
                  {/* Column 1: 3D Field Sensor Inputs */}
                  <div
                    className={cn(
                      'flex min-h-0 flex-col overflow-clip rounded-md border bg-muted/20',
                      wizardState.enabled && wizardState.step === 1
                        ? 'border-primary ring-1 ring-primary/40'
                        : 'border-border',
                    )}
                  >
                    <div className="flex shrink-0 items-center justify-between border-b border-border bg-sidebar px-3 py-2">
                      <span className="text-xs font-semibold text-foreground">
                        3D 传感器输入 ({inputPorts.length})
                      </span>
                      <span className="text-xs text-muted-foreground">DI / AI → PLC</span>
                    </div>
                    <ScrollArea className="min-h-0 flex-1">
                      <div className="flex flex-col gap-2 p-2.5">
                        {inputPorts.map((port) => {
                          const rawAddr = mappingByPort.get(port.portId) ?? ''
                          const parsed =
                            portValidations.get(port.portId) ??
                            validatePlcAddressForPort(brand, port.direction, rawAddr, {
                              targetProfile,
                            })
                          const liveDigital = Boolean(automation?.diPortValues[port.portId])
                          const liveAnalog = automation?.aiPortRaw[port.portId] ?? 0
                          const forceDig = automation?.forceDiPorts[port.portId]
                          const dropCompatible =
                            activeDrag?.type === 'address_chip'
                              ? validatePlcAddressForPort(
                                  brand,
                                  port.direction,
                                  activeDrag.address,
                                  { targetProfile },
                                ).ok
                              : true
                          return (
                            <VisualPortCard
                              key={port.portId}
                              portId={port.portId}
                              label={port.label}
                              direction={port.direction}
                              plcAddress={rawAddr}
                              valid={parsed.ok}
                              errorMessage={parsed.ok ? undefined : parsed.message}
                              hasConflict={conflictPortIds.has(port.portId)}
                              dropCompatible={dropCompatible}
                              liveDigital={liveDigital}
                              liveAnalog={liveAnalog}
                              forced={Boolean(forceDig?.enabled)}
                              wizardSelected={
                                wizardState.enabled && wizardState.selectedPortId === port.portId
                              }
                              wizardPickActive={wizardState.enabled && wizardState.step === 1}
                              onWizardSelect={
                                wizardState.enabled
                                  ? () =>
                                      setWizardState((prev) =>
                                        advanceIoWizardOnPortSelect(prev, port.portId),
                                      )
                                  : undefined
                              }
                              onToggleForce={
                                port.direction === 'DI'
                                  ? () =>
                                      props.onSetForceDigital(
                                        port.portId,
                                        !forceDig?.enabled,
                                        forceDig?.enabled ? false : !liveDigital,
                                      )
                                  : undefined
                              }
                              onChangeAddress={(val) => handleEditAddress(port.portId, val)}
                            />
                          )
                        })}
                      </div>
                    </ScrollArea>
                  </div>

                  {/* Column 2: Center Siemens/Mitsubishi PLC Hardware Terminal & Status LEDs Card */}
                  <div
                    className={cn(
                      'flex min-h-0 flex-col overflow-clip rounded-md border bg-sidebar',
                      wizardState.enabled && wizardState.step === 2
                        ? 'border-primary ring-1 ring-primary/40'
                        : 'border-border',
                    )}
                  >
                    <div className="flex shrink-0 items-center justify-between border-b border-border bg-card px-3 py-2">
                      <div className="flex items-center gap-2">
                        <Cpu className="size-4 text-primary" />
                        <span className="text-xs font-semibold text-foreground">
                          {brand === 'SIEMENS'
                            ? '西门子 S7 实体端子卡'
                            : brand === 'MODBUS'
                              ? '通用 Modbus TCP 寄存器端子卡'
                              : '三菱 FX3U/FX5U 八进制端子卡'}
                        </span>
                        {props.isMockLoopback && (
                          <Badge variant="secondary" className="h-4.5 px-1.5 text-xs">
                            本地环回
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span
                          className="flex items-center gap-1"
                          title={plcCardStatus.detail}
                          data-testid="io-plc-run-led"
                          data-plc-status={plcCardStatus.state}
                        >
                          <span
                            className={cn(
                              'size-2 rounded-full',
                              plcCardStatus.state === 'run'
                                ? 'bg-[var(--signal-ok)]'
                                : plcCardStatus.state === 'fault'
                                  ? 'bg-[var(--signal-err)]'
                                  : 'bg-[var(--signal-warn)]',
                            )}
                          />
                          <span className="mono text-xs text-muted-foreground">
                            {plcCardStatus.label}
                          </span>
                        </span>
                        <span className="flex items-center gap-1">
                          <span
                            className={cn(
                              'size-2 rounded-full',
                              hasCardError ? 'bg-[var(--signal-err)]' : 'bg-muted',
                            )}
                          />
                          <span className="mono text-xs text-muted-foreground">ERR</span>
                        </span>
                      </div>
                    </div>

                    <ScrollArea className="min-h-0 flex-1">
                      <div className="grid grid-cols-2 gap-2.5 p-2.5">
                        <div className="flex flex-col gap-1.5">
                          <span className="mono px-1 text-xs font-semibold text-muted-foreground">
                            输入端子排 (
                            {brand === 'SIEMENS'
                              ? 'I / IW'
                              : brand === 'MODBUS'
                                ? 'C / HR'
                                : 'X / M / D'}
                            )
                          </span>
                          {terminalSlots.inputs.map((addr) => {
                            const bound = portsByAddress.get(addr) ?? []
                            const dropCompatible =
                              activeDrag?.type === 'port_card'
                                ? validatePlcAddressForPort(
                                    brand,
                                    activeDrag.direction,
                                    addr,
                                    { targetProfile, modbusZeroBased },
                                  ).ok
                                : true
                            const wizardCompatible =
                              wizardState.enabled &&
                              wizardState.step === 2 &&
                              Boolean(wizardSelectedPort) &&
                              validatePlcAddressForPort(
                                brand,
                                wizardSelectedPort!.direction,
                                addr,
                                { targetProfile, modbusZeroBased },
                              ).ok
                            return (
                              <VisualPlcTerminalSlot
                                key={addr}
                                address={addr}
                                boundPorts={bound}
                                active={bound.some((b) => b.active)}
                                hasConflict={conflictAddrSet.has(addr)}
                                dropCompatible={dropCompatible}
                                wizardSelectable={wizardCompatible}
                                wizardBoundHighlight={
                                  wizardState.enabled &&
                                  wizardState.step === 3 &&
                                  wizardState.boundAddress === addr
                                }
                                onWizardPickAddress={(pickedAddr) => {
                                  if (wizardSelectedPort) {
                                    tryBindByDrop(wizardSelectedPort.portId, pickedAddr)
                                  }
                                }}
                              />
                            )
                          })}
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <span className="mono whitespace-nowrap px-1 text-xs font-semibold text-muted-foreground">
                            输出端子排 (
                            {brand === 'SIEMENS'
                              ? 'Q / QW'
                              : brand === 'MODBUS'
                                ? 'C/DI/HR/IR'
                                : 'Y / D'}
                            )
                          </span>
                          {terminalSlots.outputs.map((addr) => {
                            const bound = portsByAddress.get(addr) ?? []
                            const dropCompatible =
                              activeDrag?.type === 'port_card'
                                ? validatePlcAddressForPort(
                                    brand,
                                    activeDrag.direction,
                                    addr,
                                    { targetProfile, modbusZeroBased },
                                  ).ok
                                : true
                            const wizardCompatible =
                              wizardState.enabled &&
                              wizardState.step === 2 &&
                              Boolean(wizardSelectedPort) &&
                              validatePlcAddressForPort(
                                brand,
                                wizardSelectedPort!.direction,
                                addr,
                                { targetProfile, modbusZeroBased },
                              ).ok
                            return (
                              <VisualPlcTerminalSlot
                                key={addr}
                                address={addr}
                                boundPorts={bound}
                                active={bound.some((b) => b.active)}
                                hasConflict={conflictAddrSet.has(addr)}
                                dropCompatible={dropCompatible}
                                wizardSelectable={wizardCompatible}
                                wizardBoundHighlight={
                                  wizardState.enabled &&
                                  wizardState.step === 3 &&
                                  wizardState.boundAddress === addr
                                }
                                onWizardPickAddress={(pickedAddr) => {
                                  if (wizardSelectedPort) {
                                    tryBindByDrop(wizardSelectedPort.portId, pickedAddr)
                                  }
                                }}
                              />
                            )
                          })}
                        </div>
                      </div>
                    </ScrollArea>
                  </div>

                  {/* Column 3: 3D Field Actuator Outputs */}
                  <div
                    className={cn(
                      'flex min-h-0 flex-col overflow-clip rounded-md border bg-muted/20',
                      wizardState.enabled && wizardState.step === 1
                        ? 'border-primary ring-1 ring-primary/40'
                        : 'border-border',
                    )}
                  >
                    <div className="flex shrink-0 items-center justify-between border-b border-border bg-sidebar px-3 py-2">
                      <span className="text-xs font-semibold text-foreground">
                        3D 执行器输出 ({outputPorts.length})
                      </span>
                      <span className="text-xs text-muted-foreground">PLC → DO / AO</span>
                    </div>
                    <ScrollArea className="min-h-0 flex-1">
                      <div className="flex flex-col gap-2 p-2.5">
                        {outputPorts.map((port) => {
                          const rawAddr = mappingByPort.get(port.portId) ?? ''
                          const parsed =
                            portValidations.get(port.portId) ??
                            validatePlcAddressForPort(brand, port.direction, rawAddr, {
                              targetProfile,
                            })
                          const liveDigital = Boolean(automation?.doPortValues[port.portId])
                          const liveAnalog = automation?.aoPortRaw[port.portId] ?? 0
                          const forceDig = automation?.forceDoPorts[port.portId]
                          const dropCompatible =
                            activeDrag?.type === 'address_chip'
                              ? validatePlcAddressForPort(
                                  brand,
                                  port.direction,
                                  activeDrag.address,
                                  { targetProfile },
                                ).ok
                              : true
                          return (
                            <VisualPortCard
                              key={port.portId}
                              portId={port.portId}
                              label={port.label}
                              direction={port.direction}
                              plcAddress={rawAddr}
                              valid={parsed.ok}
                              errorMessage={parsed.ok ? undefined : parsed.message}
                              hasConflict={conflictPortIds.has(port.portId)}
                              dropCompatible={dropCompatible}
                              liveDigital={liveDigital}
                              liveAnalog={liveAnalog}
                              forced={Boolean(forceDig?.enabled)}
                              wizardSelected={
                                wizardState.enabled && wizardState.selectedPortId === port.portId
                              }
                              wizardPickActive={wizardState.enabled && wizardState.step === 1}
                              onWizardSelect={
                                wizardState.enabled
                                  ? () =>
                                      setWizardState((prev) =>
                                        advanceIoWizardOnPortSelect(prev, port.portId),
                                      )
                                  : undefined
                              }
                              onToggleForce={
                                port.direction === 'DO'
                                  ? () =>
                                      props.onSetForceDigital(
                                        port.portId,
                                        !forceDig?.enabled,
                                        forceDig?.enabled ? false : !liveDigital,
                                      )
                                  : undefined
                              }
                              onChangeAddress={(val) => handleEditAddress(port.portId, val)}
                            />
                          )
                        })}
                      </div>
                    </ScrollArea>
                  </div>
                </div>
              ) : (
                /* Compact Table Precision View */
                <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-clip" data-testid="io-table-view">
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5 rounded-md border border-border bg-muted/25 px-2.5 py-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      拖拽点位芯片到下方表格行快速绑定：
                    </span>
                    {[...terminalSlots.inputs.slice(0, 7), ...terminalSlots.outputs.slice(0, 6)].map(
                      (addr) => (
                        <DraggableAddressChip
                          key={addr}
                          address={addr}
                          assigned={assignedAddresses.has(addr.toUpperCase())}
                          disabled={isReadOnlyCabinet}
                        />
                      ),
                    )}
                  </div>

                  <ScrollArea className="min-h-0 flex-1 rounded-md border border-border bg-card">
                    <table className="w-full border-collapse text-xs">
                      <thead className="sticky top-0 z-10 border-b border-border bg-muted/90 text-xs text-foreground/85">
                        <tr>
                          <th className="px-2.5 py-2 text-left font-semibold">通道</th>
                          <th className="px-2.5 py-2 text-left font-semibold">工艺信号名称</th>
                          <th className="px-2.5 py-2 text-left font-semibold">方向</th>
                          <th className="px-2.5 py-2 text-left font-semibold">
                            PLC 地址（
                            {brand === 'SIEMENS'
                              ? '西门子 S7'
                              : brand === 'MODBUS'
                                ? '通用 Modbus TCP'
                                : '三菱八进制'}
                            ）
                          </th>
                          <th className="px-2.5 py-2 text-left font-semibold">实时状态</th>
                          <th className="px-2.5 py-2 text-left font-semibold">在线强制覆盖</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ports.map((port, idx) => {
                          const rawAddr = mappingByPort.get(port.portId) ?? ''
                          const parsed =
                            portValidations.get(port.portId) ??
                            validatePlcAddressForPort(brand, port.direction, rawAddr, {
                              targetProfile,
                              modbusZeroBased,
                            })
                          const hasConflict = conflictPortIds.has(port.portId)
                          const dropCompatible =
                            activeDrag?.type === 'address_chip'
                              ? validatePlcAddressForPort(
                                  brand,
                                  port.direction,
                                  activeDrag.address,
                                  { targetProfile, modbusZeroBased },
                                ).ok
                              : true
                          const isDigital = port.direction === 'DI' || port.direction === 'DO'
                          const liveDigital =
                            port.direction === 'DI'
                              ? Boolean(automation?.diPortValues[port.portId])
                              : Boolean(automation?.doPortValues[port.portId])
                          const liveAnalog =
                            port.direction === 'AI'
                              ? (automation?.aiPortRaw[port.portId] ?? 0)
                              : (automation?.aoPortRaw[port.portId] ?? 0)
                          const forceDig =
                            port.direction === 'DI'
                              ? automation?.forceDiPorts[port.portId]
                              : automation?.forceDoPorts[port.portId]
                          const forceAna = automation?.forceAnalogPorts[port.portId]

                          return (
                            <DroppableIoRow
                              key={port.portId}
                              portId={port.portId}
                              hasConflict={hasConflict}
                              dropCompatible={dropCompatible}
                            >
                              <td className="mono tabular px-2.5 py-1.5 text-muted-foreground">
                                CH{String(idx + 1).padStart(2, '0')}
                              </td>
                              <td className="px-2.5 py-1.5 font-medium text-foreground">
                                {port.label}
                              </td>
                              <td className="px-2.5 py-1.5">
                                <Badge variant="outline" className="mono h-5 rounded-sm px-1.5 text-xs">
                                  {port.direction}
                                </Badge>
                              </td>
                              <td className="px-2.5 py-1.5">
                                <div className="flex flex-col gap-1">
                                  <div className="flex items-center gap-1.5">
                                    <Input
                                      type="text"
                                      aria-label={`${port.label} PLC 地址`}
                                      value={rawAddr}
                                      onChange={(e) => handleEditAddress(port.portId, e.target.value)}
                                      className={cn(
                                        'mono h-7 w-28 px-2 text-xs',
                                        !parsed.ok && 'border-destructive ring-1 ring-destructive/40',
                                        parsed.ok &&
                                          (hasConflict || parsed.address.warnings.length > 0) &&
                                          'border-[var(--signal-warn)]',
                                      )}
                                    />
                                    {!parsed.ok && parsed.suggestion && (
                                      <Button
                                        type="button"
                                        size="xs"
                                        variant="outline"
                                        onClick={() =>
                                          handleEditAddress(port.portId, parsed.suggestion!)
                                        }
                                      >
                                        改为 {parsed.suggestion}
                                      </Button>
                                    )}
                                  </div>
                                  {!parsed.ok && (
                                    <span className="text-xs text-destructive">
                                      {parsed.message}
                                    </span>
                                  )}
                                  {parsed.ok &&
                                    parsed.address.warnings.map((w) => (
                                      <span
                                        key={w.code}
                                        className="text-xs text-[var(--signal-warn-text)]"
                                      >
                                        {w.message}
                                      </span>
                                    ))}
                                </div>
                              </td>
                              <td className="mono tabular px-2.5 py-1.5">
                                {isDigital ? (
                                  <Badge
                                    variant={liveDigital ? 'default' : 'secondary'}
                                    className="mono h-5 rounded-sm px-1.5 text-xs"
                                  >
                                    {liveDigital ? '1 (ON)' : '0 (OFF)'}
                                  </Badge>
                                ) : (
                                  <span className="font-semibold text-foreground">{liveAnalog}</span>
                                )}
                              </td>
                              <td className="px-2.5 py-1.5">
                                {isDigital ? (
                                  <div className="flex items-center gap-2">
                                    <label className="flex cursor-pointer items-center gap-1 text-xs select-none">
                                      <Checkbox
                                        checked={Boolean(forceDig?.enabled)}
                                        onCheckedChange={(checked) =>
                                          props.onSetForceDigital(
                                            port.portId,
                                            Boolean(checked),
                                            Boolean(forceDig?.value ?? liveDigital),
                                          )
                                        }
                                      />
                                      <span>强制</span>
                                    </label>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <span className="inline-flex">
                                          <Button
                                            type="button"
                                            size="xs"
                                            variant="outline"
                                            className="mono h-6 px-2 text-xs"
                                            disabled={!forceDig?.enabled}
                                            onClick={() =>
                                              props.onSetForceDigital(
                                                port.portId,
                                                true,
                                                !Boolean(forceDig?.value),
                                              )
                                            }
                                          >
                                            置 {forceDig?.value ? '0' : '1'}
                                          </Button>
                                        </span>
                                      </TooltipTrigger>
                                      {!forceDig?.enabled && (
                                        <TooltipContent side="top">请先勾选「强制」再切换电平</TooltipContent>
                                      )}
                                    </Tooltip>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-2">
                                    <Checkbox
                                      checked={Boolean(forceAna?.enabled)}
                                      onCheckedChange={(checked) =>
                                        props.onSetForceAnalog(
                                          port.portId,
                                          Boolean(checked),
                                          forceAna?.rawValue ?? liveAnalog,
                                        )
                                      }
                                      aria-label={`强制 ${port.label}`}
                                    />
                                    <Input
                                      type="number"
                                      className="mono h-7 w-20 px-1.5 text-xs"
                                      disabled={!forceAna?.enabled}
                                      value={forceAna?.rawValue ?? liveAnalog}
                                      onChange={(e) =>
                                        props.onSetForceAnalog(
                                          port.portId,
                                          true,
                                          Number(e.target.value) || 0,
                                        )
                                      }
                                    />
                                  </div>
                                )}
                              </td>
                            </DroppableIoRow>
                          )
                        })}
                      </tbody>
                    </table>
                  </ScrollArea>
                </div>
              )}

              <DragOverlay dropAnimation={null}>
                {activeDragLabel ? (
                  <div className="mono rounded-md border border-primary bg-popover px-2.5 py-1 text-xs font-semibold text-primary shadow-md">
                    {activeDragLabel}
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>
          </div>
        )}

        {/* Read-only 3D Cabinet Derived Table OR Empty State */}
        {isReadOnlyCabinet ? (
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-clip">
            <Alert
              className="shrink-0 border-primary/40 bg-primary/8 px-3 py-2"
              data-testid="io-readonly-banner"
            >
              <Info className="size-4 text-primary" />
              <AlertDescription className="text-xs text-foreground">
                当前处于<strong>全 3D 控制柜硬接线模式</strong>：本表锁定为只读派生视图，实时跟随三维控制柜中接入虚拟
                PLC 端子的实体导线自动刷新。
              </AlertDescription>
            </Alert>
            <ScrollArea className="min-h-0 flex-1 rounded-md border border-border bg-card">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 z-10 border-b border-border bg-muted/90 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-2.5 py-2 text-left font-semibold">序号</th>
                    <th className="px-2.5 py-2 text-left font-semibold">现场元件端子</th>
                    <th className="px-2.5 py-2 text-left font-semibold">方向</th>
                    <th className="px-2.5 py-2 text-left font-semibold">PLC 派生地址（只读）</th>
                    <th className="px-2.5 py-2 text-left font-semibold">PLC 模块端子</th>
                  </tr>
                </thead>
                <tbody>
                  {derivedCabinetRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-muted-foreground">
                        当前三维配电柜尚未检测到连接至虚拟 PLC 模块端子的实体导线。
                      </td>
                    </tr>
                  ) : (
                    derivedCabinetRows.map((row, idx) => (
                      <tr key={row.wireId} className="border-b border-border/60">
                        <td className="mono px-2.5 py-1.5 text-muted-foreground">{idx + 1}</td>
                        <td className="px-2.5 py-1.5 font-medium">{row.label}</td>
                        <td className="mono px-2.5 py-1.5">{row.direction}</td>
                        <td className="px-2.5 py-1.5">
                          <Input
                            type="text"
                            readOnly
                            value={row.plcAddress}
                            aria-label={`只读派生地址 ${row.label}`}
                            className="mono h-7 w-28 bg-muted/40 px-2 text-xs"
                          />
                        </td>
                        <td className="mono px-2.5 py-1.5 text-muted-foreground">
                          {row.plcComponentId.toUpperCase()}:{row.plcTerminalId}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </ScrollArea>
          </div>
        ) : ports.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
            请先加载自动化实训场景（A-01 ~ A-20）以配置自由 I/O 点位。
          </div>
        ) : null}

        <DialogFooter
          className="-mx-4 -mb-4 shrink-0 flex-row flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:justify-between"
          data-testid="io-modal-footer"
        >
          <span className="mono text-xs text-muted-foreground">
            共 {isReadOnlyCabinet ? derivedCabinetRows.length : ports.length} 条点位 · 模板基准：
            {brand === 'SIEMENS'
              ? '西门子 S7'
              : brand === 'MODBUS'
                ? '通用 Modbus TCP'
                : '三菱 FX 八进制'}
            （
            {brand === 'MODBUS'
              ? MODBUS_BRAND_PRESETS[activeProject.plcConfig?.modbusPreset ?? 'STANDARD'].label
              : targetProfile === 'PHYSICAL_PLC'
                ? '实体真机免覆盖'
                : '仿真器'}
            ）
          </span>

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
                      aria-label="撤销 I/O 映射修改"
                    >
                      <Undo2 className="size-3.5" />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top" className="flex items-center gap-1.5">
                  <span>撤销 I/O 修改</span>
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
                      aria-label="重做 I/O 映射修改"
                    >
                      <Redo2 className="size-3.5" />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top" className="flex items-center gap-1.5">
                  <span>重做 I/O 修改</span>
                  <Kbd>Ctrl+Y</Kbd>
                </TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isReadOnlyCabinet}
                    className="h-7 gap-1 text-xs"
                    onClick={handleResetToActiveDefaultTemplate}
                  >
                    <RotateCcw className="size-3.5" />
                    <span>恢复默认分配</span>
                  </Button>
                </span>
              </TooltipTrigger>
              {isReadOnlyCabinet && (
                <TooltipContent side="top">3D 硬接线只读模式下由柜内导线自动派生</TooltipContent>
              )}
            </Tooltip>

            <Button type="button" size="sm" variant="default" className="h-7 text-xs" onClick={props.onClose}>
              完成
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
