import {
  applyForceMask,
  assignDynamicIoSlots,
  deriveCabinetIoMappings,
  generateDefaultIoTemplate,
  getBit,
  parsePlcAddress,
  resolvePlcAddressAnalogSlot,
  resolvePlcAddressBitSlot,
  scaleMitsubishiRawToNormalized,
  scaleModbusRawToNormalized,
  scaleNormalizedToMitsubishiRaw,
  scaleNormalizedToModbusRaw,
  scaleNormalizedToSiemensRaw,
  scaleSiemensRawToNormalized,
  setBit,
  UPI_AI_COUNT,
  UPI_AO_COUNT,
  UPI_DI_BYTES,
  UPI_DO_BYTES,
  UPI_HMI_COUNT,
  type CabinetComponentLike,
  type CabinetWireEndpointLike,
  type HmiRegisterEntry,
  type IoMappingEntry,
  type ModbusBrandPreset,
  type PlcBrand,
  type PlcTargetProfile,
  type SceneSignalPort,
  type SidecarIoMappingRule,
  type UpiSeqLockBuffer,
  type WiringMode,
} from '@plc-sim/core'
import { SoftPlc, type TagValue } from '@plc-sim/plc-runtime'
import {
  getBenchmarkSceneDefinition,
  type AutomationSceneRuntime,
  type AutomationSceneSnapshot,
  type BenchmarkAutomationSceneId,
  type BenchmarkSceneDefinition,
  type HmiRegisterBindingSpec,
} from './benchmark-scenes'

export interface CompiledPortRoute {
  readonly port: SceneSignalPort
  readonly plcAddress: string
  readonly valid: boolean
  readonly slotIndex: number | null
}

export interface AnalogForceEntry {
  readonly enabled: boolean
  readonly rawValue: number
}

export interface AutomationRuntimeStatus {
  readonly sceneId: BenchmarkAutomationSceneId
  readonly wiringMode: WiringMode
  readonly brand: PlcBrand
  readonly targetProfile: PlcTargetProfile
  readonly builtinPlcRunning: boolean
  readonly builtinPlcSource: string
  readonly builtinPlcProgramSource: 'demo' | 'student'
  readonly builtinWatch: Readonly<Record<string, TagValue>>
  readonly ports: readonly SceneSignalPort[]
  readonly hmiBindings: readonly HmiRegisterBindingSpec[]
  readonly ioMappings: readonly IoMappingEntry[]
  readonly sceneSnapshot: AutomationSceneSnapshot
  readonly diPortValues: Readonly<Record<string, boolean>>
  readonly doPortValues: Readonly<Record<string, boolean>>
  readonly aiPortRaw: Readonly<Record<string, number>>
  readonly aoPortRaw: Readonly<Record<string, number>>
  readonly forceDiPorts: Readonly<Record<string, { readonly enabled: boolean; readonly value: boolean }>>
  readonly forceDoPorts: Readonly<Record<string, { readonly enabled: boolean; readonly value: boolean }>>
  readonly forceAnalogPorts: Readonly<Record<string, AnalogForceEntry>>
  readonly hmiRegisters: readonly number[]
}

/**
 * Coordinates a declarative automation scene (`A-01..A-10`), cross-brand free I/O address
 * routing (`SOFT_IO_MAPPING` vs read-only `FULL_CABINET_WIRING`), online `Force` overrides
 * (persisted in `UPI.Force_Masks_Vals`), bidirectional `UPI.HMI_Registers` dirty tracking,
 * and the built-in IEC 61131-3 ST `SoftPlc` demo runner.
 */
export class AutomationSceneCoordinator {
  readonly upi: UpiSeqLockBuffer
  private def: BenchmarkSceneDefinition | null = null
  private runtime: AutomationSceneRuntime | null = null
  private wiringMode: WiringMode = 'SOFT_IO_MAPPING'
  private brand: PlcBrand = 'SIEMENS'
  private targetProfile: PlcTargetProfile = 'SIMULATOR'
  private activePhysicalOffsetTemplate = false
  private modbusZeroBased = true

  private softIoMappings: IoMappingEntry[] = []
  private cabinetDerivedIoMappings: IoMappingEntry[] = []
  private cabinetWires: readonly CabinetWireEndpointLike[] = []
  private cabinetComponents: readonly CabinetComponentLike[] = []
  private routes: CompiledPortRoute[] = []
  private defaultSlotsByPortId = new Map<string, number>()
  private emergencyFrozen = false

  private builtinPlc: SoftPlc | null = null
  private builtinPlcSource = ''
  private builtinPlcProgramSource: 'demo' | 'student' = 'demo'
  private builtinPlcRunning = false
  private builtinWatch: Record<string, TagValue> = {}

  private readonly diBytes = new Uint8Array(UPI_DI_BYTES)
  private readonly doBytes = new Uint8Array(UPI_DO_BYTES)
  // Full 256-bit force masks covering both process-image (0..127) and M-area (128..255) bit slots
  private readonly forceDiMask = new Uint8Array(UPI_DI_BYTES)
  private readonly forceDiVal = new Uint8Array(UPI_DI_BYTES)
  private readonly forceDoMask = new Uint8Array(UPI_DO_BYTES)
  private readonly forceDoVal = new Uint8Array(UPI_DO_BYTES)
  private readonly aiRaw = new Int16Array(UPI_AI_COUNT)
  private readonly aoRaw = new Int16Array(UPI_AO_COUNT)
  private readonly hmiRegs = new Int16Array(UPI_HMI_COUNT)
  private readonly dirtyHmiForExternal = new Set<number>()

  private readonly forceAnalog = new Map<string, AnalogForceEntry>()
  private lastDiByPort: Record<string, boolean> = {}
  private lastDoByPort: Record<string, boolean> = {}
  private lastAiRawByPort: Record<string, number> = {}
  private lastAoRawByPort: Record<string, number> = {}

  constructor(upi: UpiSeqLockBuffer) {
    this.upi = upi
  }

  get isLoaded(): boolean {
    return this.def !== null && this.runtime !== null
  }

  get sceneId(): BenchmarkAutomationSceneId | null {
    return this.def?.id ?? null
  }

  get definition(): BenchmarkSceneDefinition | null {
    return this.def
  }

  loadScene(
    sceneId: BenchmarkAutomationSceneId,
    options: {
      readonly brand?: PlcBrand
      readonly targetProfile?: PlcTargetProfile
      readonly wiringMode?: WiringMode
      readonly ioMappings?: readonly IoMappingEntry[]
      readonly preserveEmptyIoMappings?: boolean
      readonly cabinetWires?: readonly CabinetWireEndpointLike[]
      readonly cabinetComponents?: readonly CabinetComponentLike[]
      readonly autoStartBuiltinDemo?: boolean
      readonly modbusZeroBased?: boolean
    } = {},
  ): BenchmarkSceneDefinition {
    const def = getBenchmarkSceneDefinition(sceneId)
    if (!def) {
      throw new Error(`unknown_benchmark_scene:${sceneId}`)
    }

    this.def = def
    this.runtime = def.createRuntime()
    this.wiringMode = options.wiringMode ?? 'SOFT_IO_MAPPING'
    this.brand = options.brand ?? 'SIEMENS'
    this.targetProfile = options.targetProfile ?? 'SIMULATOR'
    this.modbusZeroBased = options.modbusZeroBased ?? true
    this.activePhysicalOffsetTemplate = this.targetProfile === 'PHYSICAL_PLC'
    this.emergencyFrozen = false
    this.cabinetWires = options.cabinetWires ?? []
    this.cabinetComponents = options.cabinetComponents ?? []

    this.diBytes.fill(0)
    this.doBytes.fill(0)
    this.forceDiMask.fill(0)
    this.forceDiVal.fill(0)
    this.forceDoMask.fill(0)
    this.forceDoVal.fill(0)
    this.aiRaw.fill(0)
    this.aoRaw.fill(0)
    this.hmiRegs.fill(0)
    this.dirtyHmiForExternal.clear()
    this.forceAnalog.clear()
    this.lastDiByPort = {}
    this.lastDoByPort = {}
    this.lastAiRawByPort = {}
    this.lastAoRawByPort = {}

    // Reset Force masks in UPI
    this.upi.writeFrame((w) => {
      w.writeDiBytes(this.diBytes)
      w.writeDoBytes(this.doBytes)
      w.writeAiValues(this.aiRaw)
      w.writeAoValues(this.aoRaw)
      for (let i = 0; i < 128; i++) {
        w.setForceDi(i, false, false)
        w.setForceDo(i, false, false)
      }
      for (let r = 0; r < UPI_HMI_COUNT; r++) {
        w.setHmiRegister(r, 0)
      }
    })

    // Initialize default HMI demo registers for HMI-enabled scenes
    if (sceneId === 'A-09') {
      this.setHmiRegister(3, 350, false) // 35.0 Hz default target
    } else if (sceneId === 'A-10') {
      this.setHmiRegister(1, 1, false) // Auto multi-speed ladder cycle enabled by default for demo
    } else if (sceneId === 'A-14') {
      this.setHmiRegister(0, 850, false) // 85.0 deg C target reactor temperature
      this.setHmiRegister(1, 1, false) // Auto batch enabled
    } else if (sceneId === 'A-15') {
      this.setHmiRegister(0, 450, false) // 0.450 MPa (450 kPa) target constant pressure
      this.setHmiRegister(1, 35, false) // Default nominal demand (auto wave active)
    }

    const defaultTemplate = generateDefaultIoTemplate(
      this.brand,
      this.targetProfile,
      def.ports.map((p) => ({ portId: p.portId, kind: p.direction, upiChannel: p.upiChannel })),
      { modbusZeroBased: this.modbusZeroBased },
    )

    // Precompute the baseline PLC address slot for each port (used by built-in ST program I/O)
    this.defaultSlotsByPortId.clear()
    for (const row of defaultTemplate) {
      const parsed = parsePlcAddress(this.brand, row.plcAddress, {
        targetProfile: this.targetProfile,
        modbusZeroBased: this.modbusZeroBased,
      })
      if (parsed.ok) {
        const slot =
          row.kind === 'DI' || row.kind === 'DO'
            ? resolvePlcAddressBitSlot(parsed.address)
            : resolvePlcAddressAnalogSlot(parsed.address, row.kind)
        if (slot !== null) {
          this.defaultSlotsByPortId.set(row.portId, slot)
        }
      }
    }

    const initialSoftMappings: IoMappingEntry[] =
      options.ioMappings !== undefined &&
      (options.ioMappings.length > 0 || options.preserveEmptyIoMappings === true)
        ? options.ioMappings.map((m) => ({ portId: m.portId, plcAddress: m.plcAddress }))
        : defaultTemplate.map((t) => ({ portId: t.portId, plcAddress: t.plcAddress }))

    this.softIoMappings = initialSoftMappings.map((e) => ({ portId: e.portId, plcAddress: e.plcAddress.trim() }))
    this.activePhysicalOffsetTemplate = this.matchesPhysicalOffsetTemplate(
      this.brand,
      this.softIoMappings,
    )
    this.rebuildCabinetDerivedMappings()
    this.recompileRoutes()

    this.builtinPlcSource = def.demoStSource
    this.builtinPlcProgramSource = 'demo'
    this.builtinPlc = new SoftPlc(def.demoStSource)
    this.builtinPlcRunning = Boolean(options.autoStartBuiltinDemo)
    this.builtinWatch = this.builtinPlc.watch()

    return def
  }

  getSelfCheckContext(): {
    readonly sceneId: BenchmarkAutomationSceneId | null
    readonly brand: PlcBrand
    readonly targetProfile: PlcTargetProfile
    readonly wiringMode: WiringMode
    readonly ioMappings: readonly IoMappingEntry[]
    readonly cabinetWires: readonly CabinetWireEndpointLike[]
    readonly cabinetComponents: readonly CabinetComponentLike[]
  } {
    return {
      sceneId: this.def?.id ?? null,
      brand: this.brand,
      targetProfile: this.targetProfile,
      wiringMode: this.wiringMode,
      ioMappings: this.softIoMappings.map((e) => ({ portId: e.portId, plcAddress: e.plcAddress })),
      cabinetWires: this.cabinetWires,
      cabinetComponents: this.cabinetComponents,
    }
  }

  unload(): void {
    this.def = null
    this.runtime = null
    this.builtinPlc = null
    this.builtinPlcRunning = false
    this.activePhysicalOffsetTemplate = false
    this.emergencyFrozen = false
    this.routes = []
    this.softIoMappings = []
    this.cabinetDerivedIoMappings = []
    this.cabinetWires = []
    this.cabinetComponents = []
  }

  /**
   * Recomputes the authoritative 3D-wire-derived I/O mapping table used whenever
   * `wiringMode === 'FULL_CABINET_WIRING'`. If no PLC wires are connected in the 3D cabinet,
   * `cabinetDerivedIoMappings` is empty and NO scene port can respond to stale soft addresses.
   */
  syncCabinetWiringTopology(
    wires: readonly CabinetWireEndpointLike[],
    components: readonly CabinetComponentLike[],
  ): readonly IoMappingEntry[] {
    this.cabinetWires = wires
    this.cabinetComponents = components
    this.rebuildCabinetDerivedMappings()
    if (this.wiringMode === 'FULL_CABINET_WIRING') {
      this.recompileRoutes()
    }
    return this.getIoMappings()
  }

  private rebuildCabinetDerivedMappings(): void {
    if (!this.def) {
      this.cabinetDerivedIoMappings = []
      return
    }
    const derivedRows = deriveCabinetIoMappings({
      wires: this.cabinetWires,
      components: this.cabinetComponents,
      brand: this.brand,
    })

    // Map each physical cabinet PLC wire deterministically to a SceneSignalPort:
    // 1. Exact portId match (if field component/terminal matches a portId)
    // 2. Same direction + matching default/soft PLC address
    // 3. First unassigned SceneSignalPort of the same direction
    const usedPortIds = new Set<string>()
    const nextDerived: IoMappingEntry[] = []
    const softByAddr = new Map(
      this.softIoMappings.map((m) => [m.plcAddress.trim().toUpperCase(), m.portId]),
    )

    for (const row of derivedRows) {
      const sameDirPorts = this.def.ports.filter(
        (p) => p.direction === row.direction && !usedPortIds.has(p.portId),
      )
      if (sameDirPorts.length === 0) continue

      const directMatch = sameDirPorts.find(
        (p) =>
          p.portId.toLowerCase() === row.fieldComponentId.toLowerCase() ||
          p.portId.toLowerCase() === `${row.fieldComponentId}_${row.fieldTerminalId}`.toLowerCase(),
      )
      const addrPortId = softByAddr.get(row.plcAddress.trim().toUpperCase())
      const addrMatch = addrPortId ? sameDirPorts.find((p) => p.portId === addrPortId) : undefined
      const chosen = directMatch ?? addrMatch ?? sameDirPorts[0]!
      usedPortIds.add(chosen.portId)
      nextDerived.push({
        portId: chosen.portId,
        plcAddress: row.plcAddress,
      })
    }

    this.cabinetDerivedIoMappings = nextDerived
  }

  setWiringMode(mode: WiringMode): void {
    this.wiringMode = mode
    if (mode === 'FULL_CABINET_WIRING') {
      this.rebuildCabinetDerivedMappings()
    }
    this.recompileRoutes()
  }

  setEmergencyFrozen(frozen: boolean): void {
    this.emergencyFrozen = frozen
    if (frozen) {
      this.zeroAllOutputs()
    }
  }

  get isEmergencyFrozen(): boolean {
    return this.emergencyFrozen
  }

  setBrandAndProfile(
    brand: PlcBrand,
    targetProfile: PlcTargetProfile,
    regenerateTemplate?: boolean,
    mitsubishiPhysicalInputArea?: 'M' | 'X_EXT',
    modbusPreset?: ModbusBrandPreset,
    modbusZeroBased?: boolean,
  ): IoMappingEntry[] {
    const brandChanged = this.brand !== brand
    this.brand = brand
    this.targetProfile = targetProfile
    if (modbusZeroBased !== undefined) {
      this.modbusZeroBased = modbusZeroBased
    }
    if (!this.def) return []

    const template = generateDefaultIoTemplate(
      brand,
      targetProfile,
      this.def.ports.map((p) => ({ portId: p.portId, kind: p.direction, upiChannel: p.upiChannel })),
      { mitsubishiPhysicalInputArea, modbusPreset, modbusZeroBased: this.modbusZeroBased },
    )
    this.defaultSlotsByPortId.clear()
    const resolvedBaseline = assignDynamicIoSlots(
      brand,
      template.map((row) => ({
        portId: row.portId,
        direction: row.kind,
        plcAddress: row.plcAddress,
      })),
      { targetProfile, modbusZeroBased: this.modbusZeroBased },
    )
    for (const item of resolvedBaseline) {
      if (item.valid && item.slotIndex !== null) {
        this.defaultSlotsByPortId.set(item.portId, item.slotIndex)
      }
    }

    // Cross-brand switches (Siemens <-> Mitsubishi <-> Modbus) MUST re-template because prior-brand addresses
    // are syntactically invalid. Returning to SIMULATOR after applying a PHYSICAL_PLC offset
    // template (e.g., I10.0+ / IW96+) must also restore baseline I0.0+ slots so the built-in soft
    // PLC stays aligned with field buttons and sensors.
    const shouldRegenerate =
      regenerateTemplate ??
      (brandChanged ||
        (targetProfile === 'SIMULATOR' &&
          (this.activePhysicalOffsetTemplate ||
            this.matchesPhysicalOffsetTemplate(this.brand, this.softIoMappings))))
    if (shouldRegenerate) {
      this.softIoMappings = template.map((t) => ({ portId: t.portId, plcAddress: t.plcAddress }))
      this.activePhysicalOffsetTemplate = targetProfile === 'PHYSICAL_PLC'
    }
    this.rebuildCabinetDerivedMappings()
    this.recompileRoutes()
    return [...this.getIoMappings()]
  }

  private matchesPhysicalOffsetTemplate(
    brand: PlcBrand,
    mappings: readonly IoMappingEntry[],
  ): boolean {
    if (!this.def || mappings.length === 0) return false
    const portSpecs = this.def.ports.map((p) => ({
      portId: p.portId,
      kind: p.direction,
      upiChannel: p.upiChannel,
    }))
    const candidates =
      brand === 'MITSUBISHI'
        ? [
            generateDefaultIoTemplate('MITSUBISHI', 'PHYSICAL_PLC', portSpecs, {
              mitsubishiPhysicalInputArea: 'M',
            }),
            generateDefaultIoTemplate('MITSUBISHI', 'PHYSICAL_PLC', portSpecs, {
              mitsubishiPhysicalInputArea: 'X_EXT',
            }),
          ]
        : [generateDefaultIoTemplate(brand, 'PHYSICAL_PLC', portSpecs)]

    const byPort = new Map(
      mappings.map((m) => [m.portId, m.plcAddress.trim().toUpperCase()]),
    )
    return candidates.some(
      (tpl) =>
        tpl.length > 0 &&
        tpl.every((row) => byPort.get(row.portId) === row.plcAddress.trim().toUpperCase()),
    )
  }

  /**
   * Updates the free I/O mapping table. Enforces the single-source-of-truth invariant:
   * in `FULL_CABINET_WIRING` mode, manual table writes are rejected unless `forceSystemDerived`
   * is true (derived directly from 3D cabinet wires).
   */
  setIoMappings(
    entries: readonly IoMappingEntry[],
    forceSystemDerived = false,
  ): { readonly ok: boolean; readonly error?: string } {
    if (this.wiringMode === 'FULL_CABINET_WIRING' && !forceSystemDerived) {
      return {
        ok: false,
        error: 'FULL_CABINET_WIRING 模式下 2D I/O 映射表为只读派生视图，请通过三维控制柜接线更改。',
      }
    }
    const normalized = entries.map((e) => ({ portId: e.portId, plcAddress: e.plcAddress.trim() }))
    if (this.wiringMode === 'FULL_CABINET_WIRING') {
      this.cabinetDerivedIoMappings = normalized
    } else {
      this.softIoMappings = normalized
      this.activePhysicalOffsetTemplate = this.matchesPhysicalOffsetTemplate(
        this.brand,
        this.softIoMappings,
      )
    }
    this.recompileRoutes()
    return { ok: true }
  }

  getIoMappings(): readonly IoMappingEntry[] {
    return this.wiringMode === 'FULL_CABINET_WIRING'
      ? this.cabinetDerivedIoMappings
      : this.softIoMappings
  }

  /**
   * Builds Sidecar handshake I/O mapping rules from the currently active routes, carrying
   * exact resolved `frameSlot` (so offset addresses like Siemens IW96 -> slot 16 align 1:1
   * with the 128B AI/AO binary frame).
   */
  buildSidecarIoMappingRules(): SidecarIoMappingRule[] {
    return this.routes
      .filter((r) => r.valid && r.slotIndex !== null && r.plcAddress.length > 0)
      .map((r) => ({
        portId: r.port.portId,
        kind: r.port.direction,
        upiChannel: r.port.upiChannel,
        plcAddress: r.plcAddress,
        frameSlot: r.slotIndex ?? undefined,
      }))
  }

  private recompileRoutes(): void {
    if (!this.def) {
      this.routes = []
      return
    }
    const activeList = this.getIoMappings()
    const byPort = new Map(activeList.map((m) => [m.portId, m.plcAddress]))
    const reservedDi = new Set<number>()
    const reservedDo = new Set<number>()
    const reservedAi = new Set<number>()
    const reservedAo = new Set<number>()
    for (const port of this.def.ports) {
      const baselineSlot = this.defaultSlotsByPortId.get(port.portId)
      if (baselineSlot === undefined) continue
      if (port.direction === 'DI') reservedDi.add(baselineSlot)
      else if (port.direction === 'DO') reservedDo.add(baselineSlot)
      else if (port.direction === 'AI') reservedAi.add(baselineSlot)
      else reservedAo.add(baselineSlot)
    }
    const resolved = assignDynamicIoSlots(
      this.brand,
      this.def.ports.map((port) => ({
        portId: port.portId,
        direction: port.direction,
        plcAddress: byPort.get(port.portId) ?? '',
      })),
      {
        targetProfile: this.targetProfile,
        modbusZeroBased: this.modbusZeroBased,
        reservedStaticSlots: {
          di: reservedDi,
          do: reservedDo,
          ai: reservedAi,
          ao: reservedAo,
        },
      },
    )
    this.routes = this.def.ports.map((port, idx) => {
      const r = resolved[idx]
      if (!r || !r.valid) {
        return { port, plcAddress: r?.plcAddress ?? '', valid: false, slotIndex: null }
      }
      return {
        port,
        plcAddress: r.plcAddress,
        valid: true,
        slotIndex: r.slotIndex,
      }
    })
  }

  setBuiltinPlcRunning(running: boolean): void {
    this.builtinPlcRunning = running
    if (!running) {
      this.doBytes.fill(0)
      this.aoRaw.fill(0)
      this.upi.writeFrame((w) => {
        w.writeDoBytes(this.doBytes)
        w.writeAoValues(this.aoRaw)
      })
    }
  }

  resetSceneAndBuiltinPlc(): void {
    if (!this.def || !this.runtime) return
    this.runtime.reset()
    this.builtinPlc = new SoftPlc(this.builtinPlcSource || this.def.demoStSource)
    this.builtinWatch = this.builtinPlc.watch()
    this.doBytes.fill(0)
    this.aoRaw.fill(0)
    if (this.def.id === 'A-09') {
      this.setHmiRegister(0, 0, false)
      this.setHmiRegister(1, 0, false)
      this.setHmiRegister(2, 0, false)
      this.setHmiRegister(3, 350, false)
    } else if (this.def.id === 'A-10') {
      this.setHmiRegister(0, 0, false)
      this.setHmiRegister(1, 1, false)
    } else if (this.def.id === 'A-14') {
      this.setHmiRegister(0, 850, false)
      this.setHmiRegister(1, 1, false)
    } else if (this.def.id === 'A-15') {
      this.setHmiRegister(0, 450, false)
      this.setHmiRegister(1, 35, false)
    }
  }

  loadCustomStSource(source: string): { readonly ok: true } | { readonly ok: false; readonly error: string } {
    try {
      const compiled = new SoftPlc(source)
      this.builtinPlc = compiled
      this.builtinPlcSource = source
      this.builtinPlcProgramSource = 'student'
      this.builtinWatch = compiled.watch()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  /**
   * Downloads a custom LD/ST program into the built-in SoftPlc, resets the scene & PLC
   * state back to initial conditions (all timers, counters, step numbers & coils zeroed),
   * and optionally starts RUN mode (`feature-plc-editor.md` §7).
   */
  downloadProgramAndReset(
    source: string,
    autoRun = true,
  ): { readonly ok: true } | { readonly ok: false; readonly error: string } {
    const loaded = this.loadCustomStSource(source)
    if (!loaded.ok) return loaded
    this.resetSceneAndBuiltinPlc()
    this.setBuiltinPlcRunning(autoRun)
    return { ok: true }
  }

  /**
   * Restores the active scene's factory standard LD demo program and runs it.
   * When the standard demo is ALREADY loaded (standby / paused), resumes scanning
   * directly without resetting HMI setpoints or process parameters.
   */
  restoreDemoProgram(autoRun = true): void {
    if (!this.def) return
    if (this.builtinPlcProgramSource === 'demo' && this.builtinPlc !== null) {
      this.setBuiltinPlcRunning(autoRun)
      return
    }
    this.builtinPlcSource = this.def.demoStSource
    this.builtinPlcProgramSource = 'demo'
    this.resetSceneAndBuiltinPlc()
    this.setBuiltinPlcRunning(autoRun)
  }

  setOperatorControl(controlId: string, value: number | boolean): void {
    this.runtime?.setOperatorControl(controlId, value)
  }

  setPortForceDigital(portId: string, enabled: boolean, value: boolean): boolean {
    const route = this.routes.find((r) => r.port.portId === portId)
    if (!route || route.slotIndex === null || route.slotIndex < 0 || route.slotIndex >= UPI_DI_BYTES * 8) {
      return false
    }
    const slot = route.slotIndex
    if (route.port.direction === 'DI') {
      setBit(this.forceDiMask, slot, enabled)
      setBit(this.forceDiVal, slot, enabled ? value : false)
    } else if (route.port.direction === 'DO') {
      setBit(this.forceDoMask, slot, enabled)
      setBit(this.forceDoVal, slot, enabled ? value : false)
    }
    if (slot < 128) {
      this.upi.writeFrame((w) => {
        if (route.port.direction === 'DI') {
          w.setForceDi(slot, enabled, value)
        } else if (route.port.direction === 'DO') {
          w.setForceDo(slot, enabled, value)
        }
      })
    }
    return true
  }

  setPortForceAnalog(portId: string, enabled: boolean, rawValue: number): void {
    if (!enabled) {
      this.forceAnalog.delete(portId)
    } else {
      this.forceAnalog.set(portId, { enabled: true, rawValue: Math.round(rawValue) })
    }
  }

  /**
   * Releases every active DO/AO output Force override immediately (called on external PLC
   * disconnect / freeze so forced actuators cannot keep running after disconnecting).
   */
  clearAllOutputForces(): void {
    this.forceDoMask.fill(0)
    this.forceDoVal.fill(0)
    if (this.def) {
      for (const port of this.def.ports) {
        if (port.direction === 'AO') {
          this.forceAnalog.delete(port.portId)
        }
      }
    } else {
      this.forceAnalog.clear()
    }
    this.upi.writeFrame((w) => {
      for (let i = 0; i < 128; i++) {
        w.setForceDo(i, false, false)
      }
    })
  }

  /**
   * Releases latched start/auto-run operator toggle switches (`btn_start` / `btn_auto_start`)
   * to `false` (zero-voltage safety reset / 失压复位) when an external PLC disconnects or freezes,
   * preventing stale start commands from auto-firing immediately upon the next reconnect.
   */
  releaseLatchedStartControls(): readonly string[] {
    if (!this.def || !this.runtime) return []
    const current = this.runtime.getOperatorControls()
    const released: string[] = []
    for (const ctrl of this.def.operatorControls) {
      if (
        ctrl.kind === 'toggle' &&
        (ctrl.id === 'btn_start' || ctrl.id === 'btn_auto_start') &&
        Boolean(current[ctrl.id])
      ) {
        this.runtime.setOperatorControl(ctrl.id, false)
        released.push(ctrl.label)
      }
    }
    return released
  }

  /**
   * Drops any queued outgoing HMI writes so commands cannot leak across disconnect/reconnect.
   */
  clearPendingExternalHmiDeltas(): void {
    this.dirtyHmiForExternal.clear()
  }

  /**
   * Resets HMI register image & dirty queue when opening a fresh external PLC session so
   * stale offline commands or prior-session telemetry never bleed into the new session.
   */
  resetHmiRegistersForNewExternalSession(): void {
    this.dirtyHmiForExternal.clear()
    this.hmiRegs.fill(0)
    this.upi.writeFrame((w) => {
      for (let i = 0; i < UPI_HMI_COUNT; i++) {
        w.setHmiRegister(i, 0)
      }
    })
  }

  setHmiRegister(regIndex: number, value: number, markDirtyForExternal = true): void {
    if (regIndex < 0 || regIndex >= UPI_HMI_COUNT) return
    const int16Val = Math.max(-32768, Math.min(32767, Math.round(value)))
    this.hmiRegs[regIndex] = int16Val
    if (markDirtyForExternal) {
      this.dirtyHmiForExternal.add(regIndex)
    }
    this.upi.writeFrame((w) => {
      w.setHmiRegister(regIndex, int16Val)
    })
  }

  drainDirtyHmiDeltas(): HmiRegisterEntry[] {
    if (this.dirtyHmiForExternal.size === 0) return []
    const entries: HmiRegisterEntry[] = Array.from(this.dirtyHmiForExternal)
      .sort((a, b) => a - b)
      .map((regIndex) => ({ regIndex, value: this.hmiRegs[regIndex] ?? 0 }))
    this.dirtyHmiForExternal.clear()
    return entries
  }

  applyExternalHmiDeltas(entries: readonly HmiRegisterEntry[]): void {
    if (entries.length === 0) return
    this.upi.writeFrame((w) => {
      for (const e of entries) {
        if (e.regIndex >= 0 && e.regIndex < UPI_HMI_COUNT) {
          this.hmiRegs[e.regIndex] = e.value
          w.setHmiRegister(e.regIndex, e.value)
        }
      }
    })
  }

  /**
   * Direct PLC address-space write (for external Sidecar replies or headless AC-2 verification).
   */
  applyExternalPlcOutputs(doBytes: Uint8Array, aoValues: Int16Array): void {
    this.doBytes.set(doBytes.subarray(0, UPI_DO_BYTES))
    this.aoRaw.set(aoValues.subarray(0, UPI_AO_COUNT))
    this.upi.writeFrame((w) => {
      w.writeDoBytes(this.doBytes)
      w.writeAoValues(this.aoRaw)
    })
  }

  zeroAllOutputs(): void {
    this.doBytes.fill(0)
    this.aoRaw.fill(0)
    this.upi.writeFrame((w) => {
      w.writeDoBytes(this.doBytes)
      w.writeAoValues(this.aoRaw)
    })
  }

  private buildEffectiveForceMasks(upiSnap: ReturnType<UpiSeqLockBuffer['readSnapshot']>): {
    readonly diMask: Uint8Array
    readonly diVal: Uint8Array
    readonly doMask: Uint8Array
    readonly doVal: Uint8Array
  } {
    // Merge external UPI 0..127 force overrides (if written directly to SharedArrayBuffer) with runner 0..255 masks
    const diMask = new Uint8Array(this.forceDiMask)
    const diVal = new Uint8Array(this.forceDiVal)
    const doMask = new Uint8Array(this.forceDoMask)
    const doVal = new Uint8Array(this.forceDoVal)
    const lowBytes = Math.min(diMask.length, upiSnap.forceDiMask.length)
    for (let i = 0; i < lowBytes; i++) {
      const extDiMask = upiSnap.forceDiMask[i] ?? 0
      diMask[i] = (diMask[i] ?? 0) | extDiMask
      diVal[i] = ((diVal[i] ?? 0) & ~extDiMask) | ((upiSnap.forceDiVal[i] ?? 0) & extDiMask)
      const extDoMask = upiSnap.forceDoMask[i] ?? 0
      doMask[i] = (doMask[i] ?? 0) | extDoMask
      doVal[i] = ((doVal[i] ?? 0) & ~extDoMask) | ((upiSnap.forceDoVal[i] ?? 0) & extDoMask)
    }
    return { diMask, diVal, doMask, doVal }
  }

  readOutgoingPlcInputs(): { readonly diBytes: Uint8Array; readonly aiValues: Int16Array } {
    const upiSnap = this.upi.readSnapshot()
    const forces = this.buildEffectiveForceMasks(upiSnap)
    const effectiveDi = applyForceMask(this.diBytes, forces.diMask, forces.diVal)
    return {
      diBytes: effectiveDi,
      aiValues: new Int16Array(this.aiRaw),
    }
  }

  private scaleNormToRaw(norm: number): number {
    if (this.brand === 'MITSUBISHI') return scaleNormalizedToMitsubishiRaw(norm)
    if (this.brand === 'MODBUS') return scaleNormalizedToModbusRaw(norm)
    return scaleNormalizedToSiemensRaw(norm)
  }

  private scaleRawToNorm(raw: number): number {
    if (this.brand === 'MITSUBISHI') return scaleMitsubishiRawToNormalized(raw)
    if (this.brand === 'MODBUS') return scaleModbusRawToNormalized(raw)
    return scaleSiemensRawToNormalized(raw)
  }

  /**
   * Runs one fixed-step 100Hz simulation cycle:
   *  1. Apply Force masks on DO/AO and dispatch bound PLC outputs into scene traits
   *  2. Advance physical scene traits (ConveyorBelt, FluidThermalTank, VisualEmitter, SafetyRuleMonitor...)
   *  3. Encode sensor DI/AI back into PLC address slots (with Force masks) and update UPI
   *  4. If in BUILTIN_IEC mode and demo running, execute one IEC 61131-3 ST scan on the PLC address space
   */
  step(
    dt: number,
    tick: number,
    externalDriverActive: boolean,
    suppressOutputs = false,
  ): AutomationSceneSnapshot | null {
    if (!this.def || !this.runtime) return null

    const upiSnap = this.upi.readSnapshot()
    const forces = this.buildEffectiveForceMasks(upiSnap)
    // Emergency freeze & disconnected external-PLC invariant: while DisconnectedFrozen OR
    // disconnected in external PLC mode, suppress ALL digital/analog DO/AO Force overrides
    // and hold every actuator at 0 so forced conveyors/pumps/motors cannot keep running.
    const outputsSuppressed = this.emergencyFrozen || suppressOutputs
    const effectiveDoBytes = outputsSuppressed
      ? new Uint8Array(UPI_DO_BYTES)
      : applyForceMask(this.doBytes, forces.doMask, forces.doVal)

    // 1. Read bound PLC outputs for each scene DO/AO port
    const doValues: Record<string, boolean> = {}
    const aoNormalized: Record<string, number> = {}

    for (const route of this.routes) {
      if (route.port.direction === 'DO') {
        const bit =
          !outputsSuppressed && route.valid && route.slotIndex !== null
            ? getBit(effectiveDoBytes, route.slotIndex)
            : false
        doValues[route.port.portId] = bit
        this.lastDoByPort[route.port.portId] = bit
      } else if (route.port.direction === 'AO') {
        const forced = this.forceAnalog.get(route.port.portId)
        const raw = outputsSuppressed
          ? 0
          : forced?.enabled
            ? forced.rawValue
            : route.valid && route.slotIndex !== null
              ? (this.aoRaw[route.slotIndex] ?? 0)
              : 0
        this.lastAoRawByPort[route.port.portId] = raw
        aoNormalized[route.port.portId] = this.scaleRawToNorm(raw)
      }
    }

    // 2. Step physical scene traits
    const sceneOut = this.runtime.step(dt, tick, {
      doValues,
      aoNormalized,
      hmiRegisters: this.hmiRegs,
    })

    // 3. Encode scene sensor DI/AI into bound PLC address slots
    this.diBytes.fill(0)
    this.aiRaw.fill(0)
    for (const route of this.routes) {
      if (route.port.direction === 'DI') {
        const rawVal = Boolean(sceneOut.diValues[route.port.portId])
        if (route.valid && route.slotIndex !== null) {
          setBit(this.diBytes, route.slotIndex, rawVal)
        }
        this.lastDiByPort[route.port.portId] = rawVal
      } else if (route.port.direction === 'AI') {
        const forced = this.forceAnalog.get(route.port.portId)
        const norm = sceneOut.aiNormalized[route.port.portId] ?? 0
        const raw = forced?.enabled ? forced.rawValue : this.scaleNormToRaw(norm)
        if (route.valid && route.slotIndex !== null) {
          this.aiRaw[route.slotIndex] = raw
        }
        this.lastAiRawByPort[route.port.portId] = raw
      }
    }

    // Apply DI Force masks for effective sensor observation
    const effectiveDiBytes = applyForceMask(this.diBytes, forces.diMask, forces.diVal)
    for (const route of this.routes) {
      if (route.port.direction === 'DI' && route.valid && route.slotIndex !== null) {
        this.lastDiByPort[route.port.portId] = getBit(effectiveDiBytes, route.slotIndex)
      }
    }

    // Apply physical feedback registers to HMI (in external mode, only write if external PLC hasn't owned feedback or keep in sync)
    if (sceneOut.hmiFeedbackWrites && !externalDriverActive) {
      for (const fb of sceneOut.hmiFeedbackWrites) {
        if (fb.regIndex >= 0 && fb.regIndex < UPI_HMI_COUNT) {
          this.hmiRegs[fb.regIndex] = Math.max(-32768, Math.min(32767, Math.round(fb.value)))
        }
      }
    }

    // 4. Built-in IEC 61131-3 ST scan (operates strictly on baseline PLC address slots, so rebinding is honored!)
    if (!externalDriverActive && this.builtinPlcRunning && this.builtinPlc) {
      const stInputs: Record<string, TagValue> = {}
      for (const [varName, src] of Object.entries(this.def.demoStInputMap)) {
        if (src.kind === 'HMI') {
          stInputs[varName] = this.hmiRegs[src.regIndex] ?? 0
        } else {
          const port = this.def.ports.find((p) => p.portId === src.portId)
          const baselineSlot = this.defaultSlotsByPortId.get(src.portId)
          if (port?.direction === 'DI') {
            stInputs[varName] =
              baselineSlot !== undefined ? getBit(effectiveDiBytes, baselineSlot) : false
          } else if (port?.direction === 'AI') {
            const rawSlot = baselineSlot !== undefined ? (this.aiRaw[baselineSlot] ?? 0) : 0
            stInputs[varName] =
              this.brand === 'MITSUBISHI'
                ? scaleNormalizedToSiemensRaw(scaleMitsubishiRawToNormalized(rawSlot))
                : this.brand === 'MODBUS'
                  ? scaleNormalizedToSiemensRaw(scaleModbusRawToNormalized(rawSlot))
                  : rawSlot
          }
        }
      }

      const scanOut = this.builtinPlc.step(stInputs, dt)
      this.builtinWatch = scanOut.watch

      this.doBytes.fill(0)
      this.aoRaw.fill(0)
      for (const [varName, dst] of Object.entries(this.def.demoStOutputMap)) {
        const val = scanOut.v[varName]
        if (val === undefined) continue
        if (dst.kind === 'HMI') {
          if (dst.regIndex >= 0 && dst.regIndex < UPI_HMI_COUNT) {
            this.hmiRegs[dst.regIndex] = Number(val) | 0
          }
        } else {
          const port = this.def.ports.find((p) => p.portId === dst.portId)
          const baselineSlot = this.defaultSlotsByPortId.get(dst.portId)
          if (port?.direction === 'DO' && baselineSlot !== undefined) {
            setBit(this.doBytes, baselineSlot, Boolean(val))
          } else if (port?.direction === 'AO' && baselineSlot !== undefined) {
            const siemensRaw = Math.max(-32768, Math.min(32767, Math.round(Number(val) || 0)))
            this.aoRaw[baselineSlot] =
              this.brand === 'MITSUBISHI'
                ? scaleNormalizedToMitsubishiRaw(scaleSiemensRawToNormalized(siemensRaw))
                : this.brand === 'MODBUS'
                  ? scaleNormalizedToModbusRaw(scaleSiemensRawToNormalized(siemensRaw))
                  : siemensRaw
          }
        }
      }
    }

    // Publish full UPI frame atomically
    this.upi.writeFrame((w) => {
      w.writeDiBytes(effectiveDiBytes)
      w.writeDoBytes(this.doBytes)
      w.writeAiValues(this.aiRaw)
      w.writeAoValues(this.aoRaw)
      for (let i = 0; i < UPI_HMI_COUNT; i++) {
        w.setHmiRegister(i, this.hmiRegs[i] ?? 0)
      }
    })

    return this.runtime.snapshot()
  }

  getStatus(): AutomationRuntimeStatus | null {
    if (!this.def || !this.runtime) return null
    const upiSnap = this.upi.readSnapshot()
    const forces = this.buildEffectiveForceMasks(upiSnap)
    const forceDiPorts: Record<string, { readonly enabled: boolean; readonly value: boolean }> = {}
    const forceDoPorts: Record<string, { readonly enabled: boolean; readonly value: boolean }> = {}

    for (const route of this.routes) {
      if (route.slotIndex !== null && route.slotIndex >= 0 && route.slotIndex < UPI_DI_BYTES * 8) {
        if (route.port.direction === 'DI') {
          forceDiPorts[route.port.portId] = {
            enabled: getBit(forces.diMask, route.slotIndex),
            value: getBit(forces.diVal, route.slotIndex),
          }
        } else if (route.port.direction === 'DO') {
          forceDoPorts[route.port.portId] = {
            enabled: getBit(forces.doMask, route.slotIndex),
            value: getBit(forces.doVal, route.slotIndex),
          }
        }
      }
    }

    const forceAnalogPorts: Record<string, AnalogForceEntry> = {}
    for (const [k, v] of this.forceAnalog.entries()) {
      forceAnalogPorts[k] = { ...v }
    }

    return {
      sceneId: this.def.id,
      wiringMode: this.wiringMode,
      brand: this.brand,
      targetProfile: this.targetProfile,
      builtinPlcRunning: this.builtinPlcRunning,
      builtinPlcSource: this.builtinPlcSource,
      builtinPlcProgramSource: this.builtinPlcProgramSource,
      builtinWatch: { ...this.builtinWatch },
      ports: this.def.ports,
      hmiBindings: this.def.hmiBindings,
      ioMappings: [...this.getIoMappings()],
      sceneSnapshot: this.runtime.snapshot(),
      diPortValues: { ...this.lastDiByPort },
      doPortValues: { ...this.lastDoByPort },
      aiPortRaw: { ...this.lastAiRawByPort },
      aoPortRaw: { ...this.lastAoRawByPort },
      forceDiPorts,
      forceDoPorts,
      forceAnalogPorts,
      hmiRegisters: Array.from(this.hmiRegs),
    }
  }
}
