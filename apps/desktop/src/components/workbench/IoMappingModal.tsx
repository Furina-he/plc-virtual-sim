import { useMemo, useState } from 'react'
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  deriveCabinetIoMappings,
  detectIoMappingConflicts,
  exportIoMappingsToCsv,
  exportIoMappingsToMarkdown,
  generateDefaultIoTemplate,
  parsePlcAddress,
  resolveDriverIoProfile,
  type IoMappingEntry,
  type PlcBrand,
  type PlcProject,
  type PlcTargetProfile,
  type WiringMode,
} from '@plc-sim/core'
import type { AutomationRuntimeStatus } from '@plc-sim/sim-worker'
import { buildPlcOfflineTemplatePackage } from '@plc-sim/training-packs'
import { AlertTriangle, Download, GripVertical, Info, Redo2, RotateCcw, Undo2 } from 'lucide-react'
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
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  useModalHotkeyIsolation,
  useScopedHotkey,
  WORKBENCH_HOTKEY_MAP,
} from '@/lib/hotkeys'
import { cn } from '@/lib/utils'

export interface IoMappingModalProps {
  readonly open: boolean
  readonly activeProject: PlcProject
  readonly automation: AutomationRuntimeStatus | null
  readonly canUndo?: boolean
  readonly canRedo?: boolean
  readonly onUndo?: () => void
  readonly onRedo?: () => void
  readonly onClose: () => void
  readonly onChangeWiringMode: (mode: WiringMode) => void
  readonly onUpdateMappings: (entries: readonly IoMappingEntry[]) => void
  readonly onApplyTemplate: (
    brand: PlcBrand,
    targetProfile: PlcTargetProfile,
    mitsuArea?: 'M' | 'X_EXT',
  ) => void
  readonly onSetForceDigital: (portId: string, enabled: boolean, value: boolean) => void
  readonly onSetForceAnalog: (portId: string, enabled: boolean, rawValue: number) => void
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
    id: `addr:${address}`,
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
        'mono inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[11px] select-none',
        disabled
          ? 'cursor-not-allowed border-border/50 bg-muted/40 text-muted-foreground opacity-50'
          : 'cursor-grab border-border bg-card text-foreground hover:border-primary active:cursor-grabbing',
        assigned && 'border-primary/40 bg-accent/60 text-accent-foreground',
        isDragging && 'z-50 shadow-md ring-1 ring-primary',
      )}
    >
      <GripVertical className="size-2.5 text-muted-foreground" />
      <span>{address}</span>
    </div>
  )
}

function DroppableIoRow({
  portId,
  hasConflict,
  children,
}: {
  readonly portId: string
  readonly hasConflict: boolean
  readonly children: React.ReactNode
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: `port:${portId}`,
    data: { type: 'port_row', portId },
  })

  return (
    <tr
      ref={setNodeRef}
      className={cn(
        'border-b border-border/60 transition-colors',
        hasConflict && 'bg-[var(--signal-warn-bg)]/45',
        isOver && 'bg-accent/80 ring-1 ring-inset ring-primary',
      )}
    >
      {children}
    </tr>
  )
}

function buildQuickAddressPool(brand: PlcBrand, profile: PlcTargetProfile): readonly string[] {
  if (brand === 'SIEMENS') {
    const diBase = profile === 'PHYSICAL_PLC' ? 'I10' : 'I0'
    const aiBase = profile === 'PHYSICAL_PLC' ? 96 : 64
    return [
      `${diBase}.0`,
      `${diBase}.1`,
      `${diBase}.2`,
      `${diBase}.3`,
      `${diBase}.4`,
      `${diBase}.5`,
      'Q0.0',
      'Q0.1',
      'Q0.2',
      'Q0.3',
      'Q0.4',
      `IW${aiBase}`,
      'QW80',
    ]
  }
  const diList =
    profile === 'PHYSICAL_PLC'
      ? ['M100', 'M101', 'M102', 'M103', 'M104', 'M105']
      : ['X000', 'X001', 'X002', 'X003', 'X004', 'X005']
  return [...diList, 'Y000', 'Y001', 'Y002', 'Y003', 'Y004', 'D100', 'D200']
}

export function IoMappingModal(props: IoMappingModalProps) {
  const { open, activeProject, automation } = props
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
  const [brandOverride, setBrandOverride] = useState<PlcBrand | null>(null)
  const [profileOverride, setProfileOverride] = useState<PlcTargetProfile | null>(null)

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  const brand: PlcBrand =
    activeProject.driver === 'BUILTIN_IEC'
      ? (brandOverride ?? automation?.brand ?? 'SIEMENS')
      : driverProfile.brand
  const targetProfile: PlcTargetProfile =
    activeProject.driver === 'BUILTIN_IEC'
      ? (profileOverride ?? automation?.targetProfile ?? 'SIMULATOR')
      : driverProfile.targetProfile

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
    () => new Set(Array.from(mappingByPort.values()).map((a) => a.trim().toUpperCase())),
    [mappingByPort],
  )

  const conflicts = useMemo(() => {
    if (isReadOnlyCabinet) return []
    const items = ports.map((p) => ({
      portId: p.portId,
      kind: p.direction,
      plcAddress: mappingByPort.get(p.portId) ?? '',
    }))
    return detectIoMappingConflicts(items, brand)
  }, [isReadOnlyCabinet, ports, mappingByPort, brand])

  const conflictPortIds = useMemo(() => {
    const s = new Set<string>()
    for (const c of conflicts) {
      for (const pid of c.portIds) s.add(pid)
    }
    return s
  }, [conflicts])

  const quickAddresses = useMemo(
    () => buildQuickAddressPool(brand, targetProfile),
    [brand, targetProfile],
  )

  const handleEditAddress = (portId: string, nextAddress: string): void => {
    if (isReadOnlyCabinet) return
    const nextList: IoMappingEntry[] = ports.map((p) => ({
      portId: p.portId,
      plcAddress: p.portId === portId ? nextAddress : (mappingByPort.get(p.portId) ?? ''),
    }))
    props.onUpdateMappings(nextList)
  }

  const handleDragEnd = (evt: DragEndEvent): void => {
    if (isReadOnlyCabinet || !evt.over) return
    const activeData = evt.active.data.current as
      | { type: 'address_chip'; address: string }
      | undefined
    const overData = evt.over.data.current as { type: 'port_row'; portId: string } | undefined
    if (activeData?.type === 'address_chip' && overData?.type === 'port_row') {
      handleEditAddress(overData.portId, activeData.address)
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
    const pkg = buildPlcOfflineTemplatePackage({
      sceneId: automation.sceneId,
      title: activeProject.name,
      brand: targetBrand,
      targetProfile,
      ports,
      hmiBindings: automation.hmiBindings,
      demoStSource: automation.builtinPlcSource,
    })
    downloadText(pkg.tagTableCsvFile.filename, pkg.tagTableCsvFile.content, pkg.tagTableCsvFile.mime)
    downloadText(pkg.programFile.filename, pkg.programFile.content, pkg.programFile.mime)
    downloadText(
      pkg.setupChecklistFile.filename,
      pkg.setupChecklistFile.content,
      pkg.setupChecklistFile.mime,
    )
    props.onNotice(
      `已导出 ${targetBrand === 'SIEMENS' ? '西门子 TIA Portal' : '三菱 GX Works2/3'} 离线工程模板包（${pkg.rows.length} 项点位校验通过）。`,
      'ok',
    )
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && props.onClose()}>
      <DialogContent
        className="flex h-[90vh] max-h-[calc(100vh-20px)] w-[96vw] max-w-[1040px] flex-col gap-2 overflow-hidden p-3.5 sm:max-w-[1040px]"
        aria-label="跨品牌自由 I/O 映射工作台"
      >
        <DialogHeader className="shrink-0 gap-1">
          <div className="flex items-center gap-2 pr-8">
            <Badge variant="default" className="mono h-5 px-1.5 text-[11px]">
              {activeProject.sceneId}
            </Badge>
            <DialogTitle className="text-sm font-semibold">
              跨品牌自由 I/O 映射与在线强制台
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs">
            支持手动键入或拖拽 PLC 点位芯片至目标行完成绑定；支持 Ctrl+Z 撤销、按 Esc 关闭弹窗。
          </DialogDescription>
        </DialogHeader>

        {/* Top Toolbar (shrink-0; separated from scrollable table so footer never clips at 1.25x) */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 rounded-sm border border-border bg-muted/35 p-2">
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
                  className="h-7 whitespace-nowrap px-2.5 text-xs data-[state=on]:bg-accent data-[state=on]:text-accent-foreground"
                >
                  2D 自由 I/O 映射
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="FULL_CABINET_WIRING"
                  className="h-7 whitespace-nowrap px-2.5 text-xs data-[state=on]:bg-accent data-[state=on]:text-accent-foreground"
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
                    className="h-7 whitespace-nowrap px-2.5 text-xs data-[state=on]:bg-accent data-[state=on]:text-accent-foreground"
                  >
                    西门子 S7
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="MITSUBISHI"
                    className="h-7 whitespace-nowrap px-2.5 text-xs data-[state=on]:bg-accent data-[state=on]:text-accent-foreground"
                  >
                    三菱八进制
                  </ToggleGroupItem>
                </ToggleGroup>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {!isReadOnlyCabinet && (
                <>
                  <Button
                    type="button"
                    size="xs"
                    variant={targetProfile === 'SIMULATOR' ? 'secondary' : 'outline'}
                    onClick={() => {
                      setProfileOverride('SIMULATOR')
                      props.onApplyTemplate(brand, 'SIMULATOR')
                    }}
                  >
                    仿真器模板 ({brand === 'SIEMENS' ? 'I0.0+' : 'X000+'})
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={targetProfile === 'PHYSICAL_PLC' ? 'default' : 'outline'}
                    onClick={() => {
                      setProfileOverride('PHYSICAL_PLC')
                      props.onApplyTemplate(brand, 'PHYSICAL_PLC', 'M')
                    }}
                  >
                    真机免覆盖 ({brand === 'SIEMENS' ? 'I10.0+/IW96+' : 'M100+'})
                  </Button>
                  {brand === 'MITSUBISHI' && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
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
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="gap-1"
                onClick={() => handleExport('csv')}
              >
                <Download className="size-3" />
                <span>CSV</span>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="gap-1"
                onClick={() => handleExport('md')}
              >
                <Download className="size-3" />
                <span>Markdown</span>
              </Button>
              {automation && (
                <>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => handleExportTemplatePackage('SIEMENS')}
                  >
                    TIA 模板
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => handleExportTemplatePackage('MITSUBISHI')}
                  >
                    GX 模板
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Editable Mapping Area (flex-1 min-h-0 guarantees ScrollArea shrinks cleanly & footer stays visible) */}
          {!isReadOnlyCabinet && ports.length > 0 && (
            <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
              <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5 rounded-sm border border-border/80 bg-muted/25 px-2 py-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    拖拽点位芯片到下方表格行快速绑定：
                  </span>
                  {quickAddresses.map((addr) => (
                    <DraggableAddressChip
                      key={addr}
                      address={addr}
                      assigned={assignedAddresses.has(addr.toUpperCase())}
                      disabled={isReadOnlyCabinet}
                    />
                  ))}
                </div>

                {conflicts.length > 0 && (
                  <Alert
                    className="shrink-0 border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)]/60 px-2.5 py-1.5"
                    data-testid="io-conflict-banner"
                  >
                    <AlertTriangle className="size-3.5 text-[var(--signal-warn)]" />
                    <AlertDescription className="text-xs text-[var(--signal-warn-text)]">
                      检测到 {conflicts.length} 处重复地址冲突：
                      {conflicts.map((c) => c.plcAddress).join('、')}
                    </AlertDescription>
                  </Alert>
                )}

                <ScrollArea className="min-h-0 flex-1 rounded-sm border border-border bg-card">
                  <table className="w-full border-collapse text-xs">
                    <thead className="sticky top-0 z-10 border-b border-border bg-muted/90 text-[11px] text-muted-foreground">
                      <tr>
                        <th className="px-2.5 py-2 text-left font-semibold">通道</th>
                        <th className="px-2.5 py-2 text-left font-semibold">工艺信号名称</th>
                        <th className="px-2.5 py-2 text-left font-semibold">方向</th>
                        <th className="px-2.5 py-2 text-left font-semibold">
                          PLC 地址（{brand === 'SIEMENS' ? '西门子 S7' : '三菱八进制'}）
                        </th>
                        <th className="px-2.5 py-2 text-left font-semibold">实时状态</th>
                        <th className="px-2.5 py-2 text-left font-semibold">在线强制覆盖</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ports.map((port, idx) => {
                        const rawAddr = mappingByPort.get(port.portId) ?? ''
                        const parsed = parsePlcAddress(brand, rawAddr, { targetProfile })
                        const hasConflict = conflictPortIds.has(port.portId)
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
                          >
                            <td className="mono tabular px-2.5 py-1.5 text-muted-foreground">
                              CH{String(idx + 1).padStart(2, '0')}
                            </td>
                            <td className="px-2.5 py-1.5 font-medium text-foreground">
                              {port.label}
                            </td>
                            <td className="px-2.5 py-1.5">
                              <Badge variant="outline" className="mono h-5 px-1.5 text-[10px]">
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
                                      'mono h-6.5 w-28 px-2 text-xs',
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
                                  <span className="text-[11px] text-destructive">
                                    {parsed.message}
                                  </span>
                                )}
                                {parsed.ok &&
                                  parsed.address.warnings.map((w) => (
                                    <span
                                      key={w.code}
                                      className="text-[11px] text-[var(--signal-warn-text)]"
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
                                  className="mono h-5 px-1.5 text-[10.5px]"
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
                                          className="mono h-6 px-2 text-[11px]"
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
                                    className="mono h-6.5 w-20 px-1.5 text-xs"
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
              </DndContext>
            </div>
          )}

        {/* Read-only 3D Cabinet Derived Table OR Empty State */}
        {isReadOnlyCabinet ? (
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
            <Alert
              className="shrink-0 border-primary/40 bg-accent/50 px-2.5 py-2"
              data-testid="io-readonly-banner"
            >
              <Info className="size-3.5 text-primary" />
              <AlertDescription className="text-xs text-foreground">
                当前处于<strong>全 3D 控制柜硬接线模式</strong>：本表锁定为只读派生视图，实时跟随三维控制柜中接入虚拟
                PLC 端子的实体导线自动刷新。
              </AlertDescription>
            </Alert>
            <ScrollArea className="min-h-0 flex-1 rounded-sm border border-border bg-card">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 z-10 border-b border-border bg-muted/90 text-[11px] text-muted-foreground">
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
                            className="mono h-6.5 w-28 bg-muted/40 px-2 text-xs"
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
          <div className="flex flex-1 items-center justify-center rounded-sm border border-dashed border-border text-xs text-muted-foreground">
            请先加载自动化实训场景（A-01 ~ A-20）以配置自由 I/O 点位。
          </div>
        ) : null}

        <DialogFooter
          className="-mx-3.5 -mb-3.5 shrink-0 flex-row flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 sm:justify-between"
          data-testid="io-modal-footer"
        >
          <span className="mono text-[11px] text-muted-foreground">
            共 {isReadOnlyCabinet ? derivedCabinetRows.length : ports.length} 条点位 · 模板基准：
            {brand === 'SIEMENS' ? '西门子 S7' : '三菱 FX 八进制'}（
            {targetProfile === 'PHYSICAL_PLC' ? '实体真机免覆盖' : '仿真器'}）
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
                    onClick={() => {
                      if (!isReadOnlyCabinet && ports.length > 0) {
                        const tpl = generateDefaultIoTemplate(
                          brand,
                          targetProfile,
                          ports.map((p) => ({
                            portId: p.portId,
                            kind: p.direction,
                            upiChannel: p.upiChannel,
                          })),
                        )
                        props.onUpdateMappings(
                          tpl.map((t) => ({ portId: t.portId, plcAddress: t.plcAddress })),
                        )
                      }
                    }}
                  >
                    <RotateCcw className="size-3" />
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
