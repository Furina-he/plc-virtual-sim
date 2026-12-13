import { z } from 'zod'

/**
 * Core domain models & `.plcproj` archive schema (single source of truth).
 * Enforces schemaVersion migration chain, mutually exclusive wiringMode,
 * and password-derived AES-256-GCM encrypted exam fault envelopes.
 */

export const CURRENT_PLCPROJ_SCHEMA_VERSION = 2 as const
export const GUIDED_TEMPLATE_VERSION = 2

export const PlcProgramModeSchema = z.enum(['demo', 'guided', 'autonomous'])
export type PlcProgramMode = z.infer<typeof PlcProgramModeSchema>

export const PlcSceneProgramByModeSchema = z.object({
  guided: z.string().optional(),
  autonomous: z.string().optional(),
})
export type PlcSceneProgramByMode = z.infer<typeof PlcSceneProgramByModeSchema>

export const PlcModeProgressStampSchema = z.object({
  /** Normalized ladder source explicitly downloaded & run by the student. */
  downloadedSource: z.string().optional(),
  /** Normalized ladder source that passed automated self-check. */
  selfCheckPassedSource: z.string().optional(),
})
export type PlcModeProgressStamp = z.infer<typeof PlcModeProgressStampSchema>

export const PlcSceneProgressByModeSchema = z.object({
  guided: PlcModeProgressStampSchema.optional(),
  autonomous: PlcModeProgressStampSchema.optional(),
})
export type PlcSceneProgressByMode = z.infer<typeof PlcSceneProgressByModeSchema>

export const PlcSceneProgramSchema = z.object({
  mode: PlcProgramModeSchema,
  source: z.string(),
  updatedAtIso: z.string(),
  /**
   * Optional per-mode source slots so saving an `autonomous` program never overwrites
   * or masquerades as a `guided` fill-in-the-blank template (and vice versa).
   * Backward compatible with existing v2 `.plcproj` archives lacking `byMode`.
   */
  byMode: PlcSceneProgramByModeSchema.optional(),
  guidedTemplateVersion: z.number().int().optional(),
  guidedBackup: z.string().optional(),
  /**
   * Per-mode version-keyed completion stamps (`downloadedSource` / `selfCheckPassedSource`)
   * so reopening a draft or passing self-check in the popout window never loses or fabricates progress.
   */
  progressByMode: PlcSceneProgressByModeSchema.optional(),
})
export type PlcSceneProgram = z.infer<typeof PlcSceneProgramSchema>

/**
 * Resolves the saved ladder program source strictly matching `targetMode`.
 * Returns `null` for `demo` mode or when only a different mode was saved so an
 * `autonomous` program is never mistaken for a `guided` blank template.
 */
export function resolveSavedLadderSourceForMode(
  record: PlcSceneProgram | null | undefined,
  targetMode: PlcProgramMode,
): string | null {
  if (!record || targetMode === 'demo') return null
  const scoped = record.byMode?.[targetMode]
  if (typeof scoped === 'string' && scoped.length > 0) {
    return scoped
  }
  return record.mode === targetMode && record.source.length > 0 ? record.source : null
}

/**
 * Resolves version-keyed download / self-check progress stamps strictly matching `targetMode`.
 */
export function resolveLadderProgressForMode(
  record: PlcSceneProgram | null | undefined,
  targetMode: PlcProgramMode,
): PlcModeProgressStamp {
  if (!record || targetMode === 'demo') return {}
  return record.progressByMode?.[targetMode] ?? {}
}

/**
 * Upserts a scene's saved ladder program while keeping top-level `{ mode, source, updatedAtIso }`
 * backward-compatible and isolating `guided` vs `autonomous` sources inside `byMode`.
 */
export function upsertScenePlcProgram(
  existingMap: Readonly<Record<string, PlcSceneProgram>> | undefined,
  sceneId: string,
  mode: PlcProgramMode,
  source: string,
  updatedAtIso: string,
): Record<string, PlcSceneProgram> {
  const prev = existingMap?.[sceneId]
  const nextByMode: { guided?: string; autonomous?: string } = {
    ...(prev?.byMode ?? {}),
  }
  // Preserve legacy single-slot source under its original mode before updating the new mode
  if (prev && prev.mode === 'guided' && nextByMode.guided === undefined) {
    nextByMode.guided = prev.source
  } else if (prev && prev.mode === 'autonomous' && nextByMode.autonomous === undefined) {
    nextByMode.autonomous = prev.source
  }
  if (mode === 'guided') {
    nextByMode.guided = source
  } else if (mode === 'autonomous') {
    nextByMode.autonomous = source
  }
  return {
    ...(existingMap ?? {}),
    [sceneId]: {
      ...prev,
      mode,
      source,
      updatedAtIso,
      byMode: nextByMode,
      ...(mode === 'guided' ? { guidedTemplateVersion: GUIDED_TEMPLATE_VERSION } : {}),
    },
  }
}

/**
 * Upserts version-keyed download/self-check completion stamps for `(sceneId, mode)` without
 * clobbering sibling modes or existing saved ladder source.
 */
export function upsertScenePlcProgramProgress(
  existingMap: Readonly<Record<string, PlcSceneProgram>> | undefined,
  sceneId: string,
  mode: 'guided' | 'autonomous',
  patch: Partial<PlcModeProgressStamp>,
  updatedAtIso: string,
): Record<string, PlcSceneProgram> {
  const prev = existingMap?.[sceneId]
  const prevProgress = prev?.progressByMode?.[mode] ?? {}
  const nextModeProgress: PlcModeProgressStamp = {
    ...prevProgress,
    ...patch,
  }
  const nextProgressByMode: PlcSceneProgressByMode = {
    ...(prev?.progressByMode ?? {}),
    [mode]: nextModeProgress,
  }
  return {
    ...(existingMap ?? {}),
    [sceneId]: {
      ...prev,
      mode: prev?.mode ?? mode,
      source: prev?.source ?? '',
      updatedAtIso: prev?.updatedAtIso ?? updatedAtIso,
      ...(prev?.byMode ? { byMode: prev.byMode } : {}),
      progressByMode: nextProgressByMode,
    },
  }
}

export const WiringModeSchema = z.enum(['SOFT_IO_MAPPING', 'FULL_CABINET_WIRING'])
export type WiringMode = z.infer<typeof WiringModeSchema>

export const MotorBridgeModeSchema = z.enum(['Y', 'DELTA', 'NONE'])
export type MotorBridgeMode = z.infer<typeof MotorBridgeModeSchema>

export const PlcDriverSchema = z.enum([
  'SIEMENS_PLCSIM',
  'SIEMENS_S7_TCP',
  'MITSUBISHI_GX_SIM2',
  'MITSUBISHI_MC_TCP',
  'GENERIC_MODBUS_TCP',
  'BUILTIN_IEC',
])

export const SiemensCpuModelSchema = z.enum([
  'S7_1200',
  'S7_1500',
  'S7_200_SMART',
  'S7_300',
  'S7_400',
])
export type SiemensCpuModel = z.infer<typeof SiemensCpuModelSchema>

export const ModbusBrandPresetSchema = z.enum([
  'STANDARD',
  'INOVANCE',
  'XINJE',
  'DELTA',
  'SCHNEIDER',
  'CODESYS',
  'SIEMENS_MB',
  'MITSUBISHI_FX5U',
])
export type ModbusBrandPreset = z.infer<typeof ModbusBrandPresetSchema>

export const WireColorSchema = z.enum([
  'L1_YELLOW',
  'L2_GREEN',
  'L3_RED',
  'N_LIGHT_BLUE',
  'PE_YELLOW_GREEN',
  'CTRL_BLACK',
  'CTRL_RED',
  'DC24_BROWN',
  'DC0_BLUE',
  'DC_WHITE',
])
export type WireColor = z.infer<typeof WireColorSchema>

export const WireFerruleSchema = z.enum(['PIN', 'FORK_U', 'BARE'])
export type WireFerrule = z.infer<typeof WireFerruleSchema>

export const ConstructionModeSchema = z.enum(['strict', 'fast'])
export type ConstructionMode = z.infer<typeof ConstructionModeSchema>

export const Vec3Schema = z.tuple([z.number(), z.number(), z.number()])
export type Vec3 = z.infer<typeof Vec3Schema>

export const TerminalAnchorSchema = z.object({
  anchorName: z.string().regex(/^TERM__[A-Za-z0-9_]+$/),
  componentId: z.string().min(1),
  terminalId: z.string().min(1),
  ratedCurrentAmps: z.number().positive(),
})
export type TerminalAnchor = z.infer<typeof TerminalAnchorSchema>

export const WireInstanceSchema = z.object({
  id: z.string().min(1),
  fromComponentId: z.string().min(1),
  fromTerminalId: z.string().min(1),
  toComponentId: z.string().min(1),
  toTerminalId: z.string().min(1),
  color: WireColorSchema,
  crossSectionMm2: z.number().positive(),
  ferrule: WireFerruleSchema,
  screwTightened: z.boolean(),
  fromScrewTightened: z.boolean().optional(),
  toScrewTightened: z.boolean().optional(),
  labelTube: z.string().max(16).optional(),
  waypoints: z.array(Vec3Schema),
  bendOffset: Vec3Schema.optional(),
})
export type WireInstance = z.infer<typeof WireInstanceSchema>

export const FaultDecoratorKindSchema = z.enum([
  'OPEN_CIRCUIT',
  'LOOSE_TERMINAL',
  'CONTACT_WELDED',
  'COIL_BURNED',
  'PARAM_MISCONFIG',
])
export type FaultDecoratorKind = z.infer<typeof FaultDecoratorKindSchema>

export const FaultDecoratorSchema = z.object({
  id: z.string().min(1),
  targetId: z.string().min(1),
  kind: FaultDecoratorKindSchema,
  overrideResistanceOhm: z.number().nonnegative().optional(),
  weldedClosed: z.boolean().optional(),
  overrideParamKey: z.string().min(1).optional(),
  overrideParamValue: z.union([z.number(), z.string(), z.boolean()]).optional(),
  description: z.string().optional(),
})
export type FaultDecorator = z.infer<typeof FaultDecoratorSchema>

/**
 * Exam package encrypted fault container (PBKDF2-SHA256 + AES-256-GCM).
 * Honest boundary: prevents accidental plaintext peeking in `.plcproj` archives.
 */
export const EncryptedFaultBundleSchema = z.object({
  kdf: z.literal('PBKDF2-SHA256'),
  iterations: z.number().int().min(100_000),
  cipher: z.literal('AES-256-GCM'),
  saltBase64: z.string().min(1),
  ivBase64: z.string().min(1),
  ciphertextBase64: z.string().min(1),
})
export type EncryptedFaultBundle = z.infer<typeof EncryptedFaultBundleSchema>

export const SceneSignalPortSchema = z
  .object({
    portId: z.string().min(1),
    direction: z.enum(['DI', 'DO', 'AI', 'AO']),
    upiChannel: z.number().int().min(0).max(255),
    label: z.string().min(1),
  })
  .superRefine((port, ctx) => {
    if ((port.direction === 'AI' || port.direction === 'AO') && port.upiChannel > 63) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['upiChannel'],
        message: `Analog channel ${port.upiChannel} exceeds UPI 64-channel limit (0..63)`,
      })
    }
  })
export type SceneSignalPort = z.infer<typeof SceneSignalPortSchema>

export const IoMappingEntrySchema = z.object({
  portId: z.string().min(1),
  plcAddress: z.string().min(1),
})
export type IoMappingEntry = z.infer<typeof IoMappingEntrySchema>

export const MountedComponentSchema = z.object({
  id: z.string().min(1),
  catalogId: z.string().min(1),
  designator: z.string().min(1),
  position: Vec3Schema,
  rotationY: z.number().default(0),
  motorBridge: MotorBridgeModeSchema.optional(),
  parameters: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).default({}),
})
export type MountedComponent = z.infer<typeof MountedComponentSchema>

export const HmiWidgetKindSchema = z.enum([
  'momentary_button',
  'toggle_switch',
  'multi_state_lamp',
  'numeric_input',
  'numeric_display',
  'slider',
  'selector_knob',
  'analog_gauge',
  'level_bar',
  'pipe_flow',
  'text_label',
  'trend_chart',
  'alarm_banner',
  'screen_switch_button',
  'group_frame',
])
export type HmiWidgetKindModel = z.infer<typeof HmiWidgetKindSchema>

export const HmiLampStateSchema = z.object({
  value: z.number().int(),
  label: z.string(),
  color: z.string(),
})

export const HmiSelectorOptionSchema = z.object({
  value: z.number().int(),
  label: z.string(),
})

export const HmiWidgetConfigSchema = z.object({
  id: z.string().min(1),
  kind: HmiWidgetKindSchema,
  label: z.string(),
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  hmiRegisterIndex: z.number().int().min(0).max(287),
  targetPlcAddress: z.string().optional(),
  unit: z.string().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  scale: z.number().positive().optional(),
  targetScreenId: z.string().optional(),
  activeColor: z.string().optional(),
  lampStates: z.array(HmiLampStateSchema).optional(),
  selectorOptions: z.array(HmiSelectorOptionSchema).optional(),
  alarmCodeLabels: z.record(z.string(), z.string()).optional(),
  warnHigh: z.number().optional(),
  alarmHigh: z.number().optional(),
  alarmLow: z.number().optional(),
})
export type HmiWidgetConfig = z.infer<typeof HmiWidgetConfigSchema>

export const HmiScreenConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  widgets: z.array(HmiWidgetConfigSchema),
})
export type HmiScreenConfig = z.infer<typeof HmiScreenConfigSchema>

export const HmiProjectDataSchema = z.object({
  canvasWidth: z.number().int().positive().default(800),
  canvasHeight: z.number().int().positive().default(480),
  activeScreenId: z.string().min(1),
  screens: z.array(HmiScreenConfigSchema).min(1),
})
export type HmiProjectData = z.infer<typeof HmiProjectDataSchema>

export const PlcConnectionConfigSchema = z.object({
  host: z.string().optional(),
  port: z.number().int().positive().max(65535).optional(),
  rack: z.number().int().min(0).max(7).optional(),
  slot: z.number().int().min(0).max(31).optional(),
  siemensCpuModel: SiemensCpuModelSchema.optional(),
  logicalStationNumber: z.number().int().min(0).max(1023).optional(),
  plcsimVariant: z.enum(['S7_1500_ADV', 'S7_1200_G1_NETTOPLCSIM']).optional(),
  mcProtocol: z.enum(['MC_3E', 'MODBUS_TCP']).optional(),
  mitsubishiPhysicalInputArea: z.enum(['M', 'X_EXT']).optional(),
  modbusUnitId: z.number().int().min(1).max(247).optional(),
  modbusZeroBased: z.boolean().optional(),
  modbusPreset: ModbusBrandPresetSchema.optional(),
  modbusRunCoilAddress: z.string().optional(),
  cycleIntervalMs: z.number().int().min(10).max(500).default(20),
})
export type PlcConnectionConfig = z.infer<typeof PlcConnectionConfigSchema>

export const BenchMeterIdSchema = z.enum(['dmm', 'clamp', 'tacho'])
export type BenchMeterId = z.infer<typeof BenchMeterIdSchema>

export const DmmRedJackSchema = z.enum(['V_OHM', 'A10', 'UNPLUGGED'])
export type DmmRedJack = z.infer<typeof DmmRedJackSchema>

export const DmmBlackJackSchema = z.enum(['COM', 'UNPLUGGED'])
export type DmmBlackJack = z.infer<typeof DmmBlackJackSchema>

export const BenchMeterLayoutSchema = z.object({
  deployed: z.boolean().default(true),
  position: Vec3Schema,
  rotationY: z.number().default(0),
  range: z.string().optional(),
  redJack: DmmRedJackSchema.optional(),
  blackJack: DmmBlackJackSchema.optional(),
})
export type BenchMeterLayout = z.infer<typeof BenchMeterLayoutSchema>

export const ProjectEntryModeSchema = z.enum([
  'guided',
  'autonomous',
  'demo',
  'troubleshoot',
])
export type ProjectEntryMode = z.infer<typeof ProjectEntryModeSchema>

export const PlcProjectSchema = z.object({
  schemaVersion: z.literal(CURRENT_PLCPROJ_SCHEMA_VERSION),
  projectId: z.string().min(1),
  name: z.string().min(1),
  sceneId: z.string().min(1),
  entryMode: ProjectEntryModeSchema.optional(),
  wiringMode: WiringModeSchema,
  driver: PlcDriverSchema,
  components: z.array(MountedComponentSchema),
  wires: z.array(WireInstanceSchema),
  ioMappings: z.array(IoMappingEntrySchema),
  faults: z.array(FaultDecoratorSchema).default([]),
  encryptedFaults: EncryptedFaultBundleSchema.optional(),
  hmiProject: HmiProjectDataSchema.optional(),
  plcConfig: PlcConnectionConfigSchema.optional(),
  benchMeters: z.record(z.string(), BenchMeterLayoutSchema).optional(),
  plcPrograms: z.record(z.string(), PlcSceneProgramSchema).optional(),
})
export type PlcProject = z.infer<typeof PlcProjectSchema>

export function withoutLadderDraftMode(project: PlcProject, mode: 'guided' | 'autonomous'): PlcProject {
  const sceneId = project.sceneId
  const record = project.plcPrograms?.[sceneId]
  if (!record) return project
  const hasGuidedData = mode === 'guided' && (record.guidedTemplateVersion !== undefined || record.guidedBackup !== undefined)
  if (record.mode !== mode && record.byMode?.[mode] === undefined && !record.progressByMode?.[mode] && !hasGuidedData) return project
  const next = { ...record }
  if (next.byMode) {
    next.byMode = { ...next.byMode }
    delete next.byMode[mode]
  }
  if (next.progressByMode) {
    next.progressByMode = { ...next.progressByMode }
    delete next.progressByMode[mode]
  }
  if (mode === 'guided') {
    delete next.guidedBackup
    delete next.guidedTemplateVersion
  }
  const other = mode === 'guided' ? 'autonomous' : 'guided'
  if (record.mode === mode) {
    next.mode = other
    next.source = resolveSavedLadderSourceForMode(record, other) ?? ''
  }
  const plcPrograms = { ...project.plcPrograms, [sceneId]: next }
  if (!next.source && record.mode === mode && !next.guidedBackup && !next.progressByMode?.[other]) {
    delete plcPrograms[sceneId]
  }
  return { ...project, plcPrograms }
}

/**
 * Pure forward-migration entry point for `.plcproj` files.
 * Migrates v1 -> v2 (optional `plcPrograms` map for built-in LD editor) losslessly.
 */
export function migratePlcProject(raw: unknown): PlcProject {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('plcproj_invalid_root_object')
  }
  const candidate = { ...(raw as Record<string, unknown>) }
  const version = candidate.schemaVersion
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error('plcproj_missing_integer_schema_version')
  }
  if (version > CURRENT_PLCPROJ_SCHEMA_VERSION) {
    throw new Error(`plcproj_unsupported_future_schema_version:${version}`)
  }
  // v1 -> v2: `plcPrograms` is optional, so upgrading schemaVersion is lossless
  if (version === 1) {
    candidate.schemaVersion = 2
  }
  return PlcProjectSchema.parse(candidate)
}

export const MAIL_CONVEYOR = { lengthM: 2.4, chuteStartM: [0.88, 1.38, 1.88], detectionWidthM: 0.18 } as const
export const CARTON_CONVEYOR = { lengthM: 1.8, dockStartM: 0.8, dockEndM: 0.92, exitStartM: 1.56 } as const

/**
 * Shared single-source-of-truth intersection geometry for A-03 Traffic Light Control.
 * Consumed by both `@plc-sim/scene-3d` (painted road stop-line texture & vehicle transforms)
 * and `@plc-sim/sim-worker` (vehicle braking behind the painted stop line) so cars never
 * creep onto the crosswalk zebra stripes during red / all-red phases.
 */
export const A03_TRAFFIC_ROAD_GEOMETRY = (() => {
  const roadSizeM = 0.70
  const stopLineInnerFrac = 0.19
  const stopLineThicknessFrac = 11 / 1024
  const travelSpanM = 0.29
  const vehicleLengthM = 0.105
  const stopClearanceM = 0.010
  const stopLineInnerDistM = roadSizeM * stopLineInnerFrac
  const stopLineOuterDistM = roadSizeM * (stopLineInnerFrac + stopLineThicknessFrac)
  const vehicleStopCenterDistM = stopLineOuterDistM + vehicleLengthM * 0.5 + stopClearanceM
  const vehicleStopCenterPos = -vehicleStopCenterDistM / travelSpanM
  return {
    roadSizeM,
    stopLineInnerFrac,
    stopLineThicknessFrac,
    travelSpanM,
    vehicleLengthM,
    stopClearanceM,
    stopLineInnerDistM,
    stopLineOuterDistM,
    vehicleStopCenterDistM,
    vehicleStopCenterPos,
  } as const
})()
