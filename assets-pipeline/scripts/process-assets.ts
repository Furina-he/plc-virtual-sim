import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Document, NodeIO, type Mesh, type Node as GltfNode, type Texture } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import {
  dedup,
  join,
  meshopt,
  prune,
  quantize,
  simplify,
  weld,
} from '@gltf-transform/functions'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import { MeshoptEncoder } from 'meshoptimizer/encoder'
import { MeshoptSimplifier } from 'meshoptimizer/simplifier'
import {
  listDeviceTerminalIds,
  type CircuitComponentKind,
  type CircuitDeviceSpec,
} from '@plc-sim/circuit-solver'
import { getDevicePediaById, type DeviceExplosionPartMeta } from '@plc-sim/training-packs'
import {
  countDocumentTriangles,
  deriveContractExpectationsForAsset,
  TRIANGLE_BUDGETS,
  validateGlbDocument,
  type AssetManifest,
  type AssetProvenanceRecord,
  type AssetValidationMode,
} from './validate-assets'
import {
  applyMaterialPresetsToDocument,
  MATERIAL_PIPELINE_VERSION,
  purgeTransmissionDocumentExtension,
} from './material-presets'

interface SourceIndexItem {
  readonly key: string
  readonly filename: string
  readonly url: string
  readonly vendor: string
  readonly model: string
  readonly license: string
  readonly sha256: string
  readonly localPath?: string
  readonly bytes?: number
}

type AxisRotation =
  | 'none'
  | 'rotY90'
  | 'rotY-90'
  | 'rotZ90'
  | 'rotX90'
  | 'rotX-90'
  | 'rotX180'
  | 'rotX90Y180'
  | 'rotX90Z90'

interface AssetRecipe {
  readonly outputStem: string
  readonly rawKey: string
  readonly companionRawKeys?: readonly string[]
  readonly outputCategory?: 'cabinet' | 'scene'
  readonly pediaId?: string
  readonly engineSpec?: CircuitDeviceSpec
  readonly buildPedia: boolean
  readonly dinMounted: boolean
  readonly targetWidthM?: number
  readonly targetHeightM?: number
  readonly maxDimensionM?: number
  readonly postScaleAxis?: readonly [number, number, number]
  readonly excludeNodePattern?: RegExp
  readonly rotation?: AxisRotation
  readonly originMode: 'din-back-center' | 'bottom-center' | 'center'
  readonly pivotName?: `PIVOT__${string}`
  readonly pivotTargetPartNodeName?: string
  readonly extraPivotName?: `PIVOT__${string}`
  readonly emitterName?: `EMIT__${string}`
  readonly emitterColor?: [number, number, number]
  readonly explosionStrategy?:
    | 'motor-cad-named'
    | 'vfd-cad-named'
    | 'plc-s7-cad-named'
    | 'plc-fx-cad-named'
    | 'hmi-cad-named'
    | 'relay-ka-cad-named'
    | 'fuse-cad-named'
    | 'cylinder-cad-named'
    | 'stepper-cad-named'
    | 'motor-brake-cad-named'
    | 'motor-dc-cad-named'
    | 'meter-clamp-cad-named'
    | 'meter-dmm-cad-named'
    | 'beacon-cad-named'
    | 'level-float-cad-named'
    | 'depth-z'
    | 'vertical-y'
    | 'horizontal-x'
  readonly cabinetTargetTris: number
  readonly pediaTargetTris: number
}

const PRODUCTION_RECIPES: readonly AssetRecipe[] = [
  {
    outputStem: 'mcb-3p',
    rawKey: 'mcb-3p',
    pediaId: 'mcb-3p',
    engineSpec: { id: 'qf1', designator: 'QF1', kind: 'MCB_3P' },
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.054,
    rotation: 'none',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__HANDLE',
    emitterName: 'EMIT__TRIP',
    emitterColor: [0.88, 0.18, 0.14],
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_600,
    pediaTargetTris: 12_000,
  },
  {
    outputStem: 'fuse-rt18',
    rawKey: 'fuse-rt18-3p',
    companionRawKeys: ['fuse-link-10x38'],
    pediaId: 'fuse-rt18',
    engineSpec: { id: 'fu1', designator: 'FU1', kind: 'FUSE', fusePoles: 3 },
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.054,
    rotation: 'none',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__CARRIER',
    pivotTargetPartNodeName: 'PART__L3_CERAMIC_FUSE_LINK',
    explosionStrategy: 'fuse-cad-named',
    cabinetTargetTris: 2_600,
    pediaTargetTris: 11_500,
  },
  {
    outputStem: 'fuse-rt18-1p',
    rawKey: 'fuse-rt18-1p',
    companionRawKeys: ['fuse-link-10x38'],
    pediaId: 'fuse-rt18',
    engineSpec: { id: 'fu2', designator: 'FU2', kind: 'FUSE', fusePoles: 1 },
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.018,
    rotation: 'none',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__CARRIER',
    pivotTargetPartNodeName: 'PART__L3_CERAMIC_FUSE_LINK',
    explosionStrategy: 'fuse-cad-named',
    cabinetTargetTris: 1_800,
    pediaTargetTris: 6_000,
  },
  {
    outputStem: 'contactor-ac',
    rawKey: 'contactor-ac-eti',
    pediaId: 'contactor-ac',
    engineSpec: { id: 'km1', designator: 'KM1', kind: 'CONTACTOR' },
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.046,
    rotation: 'none',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__ARMATURE',
    emitterName: 'EMIT__COIL',
    emitterColor: [0.0, 0.65, 0.72],
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_700,
    pediaTargetTris: 12_500,
  },
  {
    outputStem: 'relay-ka',
    rawKey: 'relay-ka',
    pediaId: 'relay-ka',
    engineSpec: { id: 'ka1', designator: 'KA1', kind: 'RELAY' },
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.036,
    rotation: 'none',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__ARMATURE',
    emitterName: 'EMIT__LED',
    emitterColor: [0.14, 0.78, 0.34],
    explosionStrategy: 'relay-ka-cad-named',
    cabinetTargetTris: 2_000,
    pediaTargetTris: 2_800,
  },
  {
    outputStem: 'timer-kt',
    rawKey: 'timer-kt',
    pediaId: 'timer-kt',
    engineSpec: { id: 'kt1', designator: 'KT1', kind: 'TIMER_RELAY' },
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.024,
    rotation: 'rotZ90',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__DIAL',
    emitterName: 'EMIT__UP',
    emitterColor: [0.95, 0.62, 0.08],
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_200,
    pediaTargetTris: 4_200,
  },
  {
    outputStem: 'thermal-relay-fr',
    rawKey: 'thermal-relay-fr',
    pediaId: 'thermal-relay-fr',
    engineSpec: { id: 'fr1', designator: 'FR1', kind: 'THERMAL_RELAY' },
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.046,
    rotation: 'none',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__TRIP_FLAG',
    emitterName: 'EMIT__TRIP',
    emitterColor: [0.92, 0.22, 0.16],
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_500,
    pediaTargetTris: 10_500,
  },
  {
    outputStem: 'push-button-sb',
    rawKey: 'push-button-sb',
    pediaId: 'push-button-sb',
    engineSpec: { id: 'sb1', designator: 'SB1', kind: 'PUSH_BUTTON' },
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.048,
    rotation: 'rotX90',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__CAP',
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_200,
    pediaTargetTris: 11_000,
  },
  {
    outputStem: 'indicator-lamp',
    rawKey: 'indicator-lamp',
    engineSpec: { id: 'hl1', designator: 'HL1', kind: 'INDICATOR_LAMP' },
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.036,
    rotation: 'none',
    originMode: 'din-back-center',
    emitterName: 'EMIT__LAMP',
    emitterColor: [0.16, 0.8, 0.35],
    cabinetTargetTris: 2_200,
    pediaTargetTris: 3_000,
  },
  {
    outputStem: 'transformer-tc',
    rawKey: 'transformer-tc',
    pediaId: 'transformer-tc',
    engineSpec: { id: 'tc1', designator: 'TC1', kind: 'TRANSFORMER' },
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.088,
    rotation: 'none',
    originMode: 'din-back-center',
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 4_200,
  },
  {
    outputStem: 'terminal-block-xt',
    rawKey: 'terminal-block-xt',
    pediaId: 'terminal-block-xt',
    engineSpec: { id: 'xt1', designator: 'XT1', kind: 'TERMINAL_BLOCK' },
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.012,
    rotation: 'none',
    originMode: 'din-back-center',
    cabinetTargetTris: 800,
    pediaTargetTris: 1_200,
  },
  {
    outputStem: 'vfd-general',
    rawKey: 'vfd-general',
    pediaId: 'vfd-general',
    engineSpec: { id: 'vfd1', designator: 'UF1', kind: 'VFD' },
    buildPedia: true,
    dinMounted: true,
    targetHeightM: 0.165,
    rotation: 'rotX90Y180',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__KEYPAD',
    pivotTargetPartNodeName: 'PART__L3_PU_KEYPAD',
    emitterName: 'EMIT__STATUS',
    emitterColor: [0.05, 0.78, 0.85],
    explosionStrategy: 'vfd-cad-named',
    cabinetTargetTris: 2_600,
    pediaTargetTris: 12_500,
  },
  {
    outputStem: 'motor-3ph',
    rawKey: 'motor-3ph',
    pediaId: 'motor-3ph',
    engineSpec: { id: 'm1', designator: 'M1', kind: 'MOTOR_3P' },
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.28,
    rotation: 'rotY90',
    originMode: 'bottom-center',
    pivotName: 'PIVOT__ROTOR',
    extraPivotName: 'PIVOT__BOX_COVER',
    explosionStrategy: 'motor-cad-named',
    cabinetTargetTris: 3_100,
    pediaTargetTris: 13_500,
  },
  {
    outputStem: 'source-pwr',
    rawKey: 'source-pwr',
    engineSpec: { id: 'src', designator: 'PWR', kind: 'THREE_PHASE_SOURCE' },
    buildPedia: false,
    dinMounted: true,
    targetWidthM: 0.088,
    rotation: 'none',
    originMode: 'din-back-center',
    cabinetTargetTris: 2_600,
    pediaTargetTris: 5_000,
  },
  {
    outputStem: 'rectifier-vc',
    rawKey: 'rectifier-vc',
    engineSpec: { id: 'vc', designator: 'VC', kind: 'BRIDGE_RECTIFIER' },
    buildPedia: false,
    dinMounted: true,
    targetWidthM: 0.056,
    rotation: 'rotX-90',
    originMode: 'din-back-center',
    cabinetTargetTris: 2_200,
    pediaTargetTris: 4_000,
  },
  {
    outputStem: 'resistor-r',
    rawKey: 'resistor-r',
    engineSpec: { id: 'r1', designator: 'R1', kind: 'RESISTOR' },
    buildPedia: false,
    dinMounted: true,
    targetHeightM: 0.075,
    rotation: 'none',
    originMode: 'din-back-center',
    cabinetTargetTris: 1_800,
    pediaTargetTris: 3_000,
  },
  /* --- P4 Batch: Remaining 27 Device Pedia + Cabinet Models (38/38 total) --- */
  {
    outputStem: 'selector-switch-sa',
    rawKey: 'selector-switch-sa',
    pediaId: 'selector-switch-sa',
    engineSpec: { id: 'sa1', designator: 'SA1', kind: 'SELECTOR_SWITCH' },
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.056,
    rotation: 'none',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__KNOB',
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_200,
    pediaTargetTris: 8_500,
  },
  {
    outputStem: 'limit-switch-sq',
    rawKey: 'limit-switch-sq',
    pediaId: 'limit-switch-sq',
    engineSpec: { id: 'sq1', designator: 'SQ1', kind: 'LIMIT_SWITCH' },
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.115,
    rotation: 'rotX-90',
    originMode: 'bottom-center',
    pivotName: 'PIVOT__LEVER',
    explosionStrategy: 'vertical-y',
    cabinetTargetTris: 2_200,
    pediaTargetTris: 8_500,
  },
  {
    outputStem: 'psu-24v',
    rawKey: 'psu-24v',
    pediaId: 'psu-24v',
    engineSpec: { id: 'vc1', designator: 'VC1', kind: 'DC_POWER_SUPPLY' },
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.055,
    rotation: 'none',
    originMode: 'din-back-center',
    emitterName: 'EMIT__DC_OK',
    emitterColor: [0.14, 0.82, 0.36],
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 9_000,
  },
  {
    outputStem: 'sensor-inductive',
    rawKey: 'sensor-inductive',
    pediaId: 'sensor-inductive',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.075,
    rotation: 'none',
    originMode: 'center',
    emitterName: 'EMIT__LED',
    emitterColor: [0.95, 0.58, 0.08],
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 1_800,
    pediaTargetTris: 6_500,
  },
  {
    outputStem: 'sensor-capacitive',
    rawKey: 'sensor-capacitive',
    pediaId: 'sensor-capacitive',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.09,
    rotation: 'rotY-90',
    originMode: 'center',
    emitterName: 'EMIT__LED',
    emitterColor: [0.95, 0.58, 0.08],
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 6_500,
  },
  {
    outputStem: 'sensor-photo-diffuse',
    rawKey: 'sensor-photo-diffuse',
    pediaId: 'sensor-photo-diffuse',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.056,
    rotation: 'none',
    originMode: 'center',
    emitterName: 'EMIT__BEAM',
    emitterColor: [0.95, 0.18, 0.14],
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 1_800,
    pediaTargetTris: 5_500,
  },
  {
    outputStem: 'sensor-photo-thru',
    rawKey: 'sensor-photo-thru',
    pediaId: 'sensor-photo-thru',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.12,
    rotation: 'none',
    originMode: 'center',
    emitterName: 'EMIT__BEAM',
    emitterColor: [0.95, 0.18, 0.14],
    explosionStrategy: 'horizontal-x',
    cabinetTargetTris: 2_200,
    pediaTargetTris: 8_000,
  },
  {
    outputStem: 'sensor-photo-retro',
    rawKey: 'sensor-photo-retro',
    pediaId: 'sensor-photo-retro',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.075,
    rotation: 'none',
    originMode: 'center',
    emitterName: 'EMIT__BEAM',
    emitterColor: [0.95, 0.18, 0.14],
    explosionStrategy: 'horizontal-x',
    cabinetTargetTris: 1_800,
    pediaTargetTris: 5_500,
  },
  {
    outputStem: 'sensor-reed-magnetic',
    rawKey: 'sensor-reed-magnetic',
    pediaId: 'sensor-reed-magnetic',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.048,
    rotation: 'none',
    originMode: 'center',
    emitterName: 'EMIT__LED',
    emitterColor: [0.95, 0.18, 0.14],
    explosionStrategy: 'vertical-y',
    cabinetTargetTris: 1_800,
    pediaTargetTris: 5_500,
  },
  {
    outputStem: 'sensor-level',
    rawKey: 'sensor-level',
    pediaId: 'sensor-level',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.16,
    rotation: 'none',
    originMode: 'center',
    pivotName: 'PIVOT__FLOAT',
    pivotTargetPartNodeName: 'PART__L1_FLOAT_BOB',
    explosionStrategy: 'level-float-cad-named',
    cabinetTargetTris: 2_600,
    pediaTargetTris: 8_500,
  },
  {
    outputStem: 'sensor-pt100',
    rawKey: 'sensor-pt100',
    pediaId: 'sensor-pt100',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.15,
    rotation: 'none',
    originMode: 'center',
    explosionStrategy: 'vertical-y',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 6_500,
  },
  {
    outputStem: 'sensor-pressure',
    rawKey: 'sensor-pressure',
    pediaId: 'sensor-pressure',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.11,
    rotation: 'none',
    originMode: 'bottom-center',
    explosionStrategy: 'vertical-y',
    cabinetTargetTris: 2_000,
    pediaTargetTris: 7_500,
  },
  {
    outputStem: 'sensor-encoder',
    rawKey: 'sensor-encoder',
    pediaId: 'sensor-encoder',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.068,
    rotation: 'none',
    originMode: 'center',
    pivotName: 'PIVOT__ROTOR',
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_000,
    pediaTargetTris: 7_000,
  },
  {
    outputStem: 'meter-dmm',
    rawKey: 'meter-dmm',
    pediaId: 'meter-dmm',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.18,
    rotation: 'none',
    originMode: 'center',
    pivotName: 'PIVOT__DIAL',
    emitterName: 'EMIT__LCD',
    emitterColor: [0.18, 0.72, 0.56],
    explosionStrategy: 'meter-dmm-cad-named',
    cabinetTargetTris: 2_200,
    pediaTargetTris: 8_000,
  },
  {
    outputStem: 'meter-clamp',
    rawKey: 'meter-clamp',
    pediaId: 'meter-clamp',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.19,
    rotation: 'rotX90Z90',
    originMode: 'center',
    pivotName: 'PIVOT__JAW',
    emitterName: 'EMIT__LCD',
    emitterColor: [0.18, 0.72, 0.56],
    explosionStrategy: 'meter-clamp-cad-named',
    cabinetTargetTris: 2_200,
    pediaTargetTris: 8_000,
  },
  {
    outputStem: 'meter-tachometer',
    rawKey: 'meter-tachometer',
    pediaId: 'meter-tachometer',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.115,
    rotation: 'none',
    originMode: 'center',
    emitterName: 'EMIT__LED',
    emitterColor: [0.95, 0.16, 0.12],
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 9_000,
  },
  {
    outputStem: 'meter-power-3p',
    rawKey: 'meter-power-3p',
    pediaId: 'meter-power-3p',
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.096,
    rotation: 'none',
    originMode: 'din-back-center',
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 9_500,
  },
  {
    outputStem: 'tool-voltage-pen',
    rawKey: 'tool-voltage-pen',
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.138,
    rotation: 'none',
    originMode: 'center',
    emitterName: 'EMIT__NEON',
    emitterColor: [0.98, 0.45, 0.08],
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 1_500,
    pediaTargetTris: 1_500,
  },
  {
    outputStem: 'plc-s7-1214c',
    rawKey: 'plc-s7-1214c',
    pediaId: 'plc-s7-1214c',
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.11,
    rotation: 'none',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__DOOR',
    emitterName: 'EMIT__RUN',
    emitterColor: [0.14, 0.82, 0.36],
    explosionStrategy: 'plc-s7-cad-named',
    cabinetTargetTris: 2_600,
    pediaTargetTris: 11_000,
  },
  {
    outputStem: 'plc-fx3u',
    rawKey: 'plc-fx3u',
    pediaId: 'plc-fx3u',
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.15,
    rotation: 'none',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__SWITCH',
    emitterName: 'EMIT__RUN',
    emitterColor: [0.14, 0.82, 0.36],
    explosionStrategy: 'plc-fx-cad-named',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 9_000,
  },
  {
    outputStem: 'hmi-7inch',
    rawKey: 'hmi-7inch',
    pediaId: 'hmi-7inch',
    buildPedia: true,
    dinMounted: false,
    targetWidthM: 0.214,
    rotation: 'none',
    originMode: 'din-back-center',
    emitterName: 'EMIT__SCREEN',
    emitterColor: [0.06, 0.66, 0.88],
    explosionStrategy: 'hmi-cad-named',
    cabinetTargetTris: 2_200,
    pediaTargetTris: 7_500,
  },
  {
    outputStem: 'motor-brake',
    rawKey: 'motor-brake',
    pediaId: 'motor-brake',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.28,
    rotation: 'none',
    originMode: 'bottom-center',
    pivotName: 'PIVOT__ROTOR',
    explosionStrategy: 'motor-brake-cad-named',
    cabinetTargetTris: 2_600,
    pediaTargetTris: 11_000,
  },
  {
    outputStem: 'motor-dc-gear',
    rawKey: 'motor-dc-gear',
    pediaId: 'motor-dc-gear',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.18,
    rotation: 'none',
    originMode: 'bottom-center',
    pivotName: 'PIVOT__ROTOR',
    explosionStrategy: 'motor-dc-cad-named',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 9_500,
  },
  {
    outputStem: 'motor-stepper-drive',
    rawKey: 'motor-stepper-drive',
    pediaId: 'motor-stepper-drive',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.11,
    rotation: 'none',
    originMode: 'bottom-center',
    pivotName: 'PIVOT__ROTOR',
    explosionStrategy: 'stepper-cad-named',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 9_500,
  },
  {
    outputStem: 'cylinder-double',
    rawKey: 'cylinder-double',
    pediaId: 'cylinder-double',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.24,
    rotation: 'rotY-90',
    originMode: 'center',
    pivotName: 'PIVOT__PISTON',
    pivotTargetPartNodeName: 'PART__L2_MAG_PISTON',
    explosionStrategy: 'cylinder-cad-named',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 9_500,
  },
  {
    outputStem: 'valve-5-2',
    rawKey: 'valve-5-2',
    pediaId: 'valve-5-2',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.14,
    rotation: 'rotY-90',
    originMode: 'bottom-center',
    pivotName: 'PIVOT__SPOOL',
    emitterName: 'EMIT__COIL',
    emitterColor: [0.06, 0.68, 0.85],
    explosionStrategy: 'horizontal-x',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 9_500,
  },
  {
    outputStem: 'valve-water',
    rawKey: 'valve-water',
    pediaId: 'valve-water',
    buildPedia: true,
    dinMounted: false,
    maxDimensionM: 0.11,
    rotation: 'none',
    originMode: 'bottom-center',
    pivotName: 'PIVOT__PLUNGER',
    emitterName: 'EMIT__COIL',
    emitterColor: [0.06, 0.68, 0.85],
    explosionStrategy: 'vertical-y',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 9_500,
  },
  {
    outputStem: 'alarm-seg7-beacon',
    rawKey: 'alarm-seg7-beacon',
    pediaId: 'alarm-seg7-beacon',
    buildPedia: true,
    dinMounted: false,
    targetHeightM: 0.28,
    rotation: 'rotX-90',
    originMode: 'bottom-center',
    emitterName: 'EMIT__BEACON',
    emitterColor: [0.95, 0.22, 0.14],
    explosionStrategy: 'beacon-cad-named',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 9_500,
  },
]

const SCENE_RECIPES: readonly AssetRecipe[] = [
  {
    outputStem: 'seven-seg-display',
    rawKey: 'seven-seg-display',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetHeightM: 0.36,
    rotation: 'none',
    originMode: 'center',
    cabinetTargetTris: 1_500,
    pediaTargetTris: 1_500,
  },
  {
    outputStem: 'traffic-light',
    rawKey: 'traffic-light',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetHeightM: 0.28,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 2_800,
    pediaTargetTris: 2_800,
  },
  {
    outputStem: 'traffic-intersection',
    rawKey: 'traffic-intersection',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetWidthM: 0.78,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 4_500,
    pediaTargetTris: 4_500,
  },
  {
    outputStem: 'traffic-car',
    rawKey: 'traffic-car',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.105,
    rotation: 'rotY90',
    originMode: 'bottom-center',
    cabinetTargetTris: 3_200,
    pediaTargetTris: 3_200,
  },
  {
    outputStem: 'traffic-taxi',
    rawKey: 'traffic-taxi',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.105,
    rotation: 'rotY90',
    originMode: 'bottom-center',
    cabinetTargetTris: 3_200,
    pediaTargetTris: 3_200,
  },
  {
    outputStem: 'water-tower',
    rawKey: 'water-tower',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetHeightM: 0.44,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 4_500,
    pediaTargetTris: 4_500,
  },
  {
    outputStem: 'water-reservoir',
    rawKey: 'water-reservoir',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetHeightM: 0.28,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 3_000,
    pediaTargetTris: 3_000,
  },
  {
    outputStem: 'water-pump',
    rawKey: 'water-pump',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetHeightM: 0.16,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 2_500,
    pediaTargetTris: 2_500,
  },
  {
    outputStem: 'conveyor-belt',
    rawKey: 'conveyor-belt',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetWidthM: 0.27,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 4_000,
    pediaTargetTris: 4_000,
  },
  {
    outputStem: 'workpiece-crate',
    rawKey: 'workpiece-crate',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.052,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 1_800,
    pediaTargetTris: 1_800,
  },
  /* --- P4 Batch: 15 Ready-Made Scene GLBs for Remaining 14 Automation Scenes --- */
  {
    outputStem: 'robot-arm-6axis',
    rawKey: 'robot-arm-6axis',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetHeightM: 0.36,
    rotation: 'none',
    originMode: 'bottom-center',
    pivotName: 'PIVOT__TURRET',
    extraPivotName: 'PIVOT__SHOULDER',
    cabinetTargetTris: 4_500,
    pediaTargetTris: 4_500,
  },
  {
    outputStem: 'mixing-tank',
    rawKey: 'mixing-tank',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetHeightM: 0.44,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 6_000,
    pediaTargetTris: 6_000,
  },
  {
    outputStem: 'reactor-vessel',
    rawKey: 'reactor-vessel',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetHeightM: 0.46,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 6_000,
    pediaTargetTris: 6_000,
  },
  {
    outputStem: 'elevator-cabin',
    rawKey: 'elevator-cabin',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetHeightM: 0.095,
    rotation: 'rotX-90',
    originMode: 'bottom-center',
    pivotName: 'PIVOT__DOOR_LEFT',
    extraPivotName: 'PIVOT__DOOR_RIGHT',
    cabinetTargetTris: 3_500,
    pediaTargetTris: 3_500,
  },
  {
    outputStem: 'surface-grinder',
    rawKey: 'surface-grinder',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetHeightM: 0.44,
    rotation: 'rotX180',
    originMode: 'bottom-center',
    pivotName: 'PIVOT__WHEEL',
    cabinetTargetTris: 14_000,
    pediaTargetTris: 14_000,
  },
  {
    outputStem: 'gantry-frame',
    rawKey: 'gantry-frame',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetWidthM: 0.86,
    excludeNodePattern: /Cabinets and booth|Lamps, warm/i,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 6_000,
    pediaTargetTris: 6_000,
  },
  {
    outputStem: 'stage-deck',
    rawKey: 'stage-deck',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetWidthM: 0.94,
    postScaleAxis: [1.0, 0.36, 1.0],
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 2_500,
    pediaTargetTris: 2_500,
  },
  {
    outputStem: 'stage-spotlight',
    rawKey: 'stage-spotlight',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.12,
    rotation: 'none',
    originMode: 'center',
    cabinetTargetTris: 2_500,
    pediaTargetTris: 2_500,
  },
  {
    outputStem: 'stage-moving-head',
    rawKey: 'stage-moving-head',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.14,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 3_000,
    pediaTargetTris: 3_000,
  },
  {
    outputStem: 'transfer-cart',
    rawKey: 'transfer-cart',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetWidthM: 0.34,
    postScaleAxis: [0.54, 1.18, 1.48],
    excludeNodePattern:
      /bolt|helical suspension|ladder|brake hose|handbrake|brake piston|brake actuation|brake cylinder|brake linkage|brake pipe|reservoir|bearing guide|sideframe welded pad|knuckle|hose coupling|axle bearing housing/i,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 7_500,
    pediaTargetTris: 7_500,
  },
  {
    outputStem: 'cardboard-carton',
    rawKey: 'cardboard-carton',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.085,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 1_200,
    pediaTargetTris: 1_200,
  },
  {
    outputStem: 'pneumatic-pusher',
    rawKey: 'pneumatic-pusher',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.16,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 3_500,
    pediaTargetTris: 3_500,
  },
  {
    outputStem: 'optical-scanner',
    rawKey: 'optical-scanner',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetHeightM: 0.25,
    postScaleAxis: [1.0, 1.0, 1.32],
    excludeNodePattern: /Cardboard|Labels and plaques|Rubber bumpers|Steel rollers/i,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 2_500,
    pediaTargetTris: 2_500,
  },
  {
    outputStem: 'feed-hopper',
    rawKey: 'feed-hopper',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.18,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 3_200,
    pediaTargetTris: 3_200,
  },
  {
    outputStem: 'buzzer-podium',
    rawKey: 'buzzer-podium',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetHeightM: 0.21,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 2_000,
    pediaTargetTris: 2_000,
  },
  {
    outputStem: 'shaft-structure',
    rawKey: 'shaft-structure',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetHeightM: 0.64,
    postScaleAxis: [1.55, 1.0, 1.15],
    excludeNodePattern: /Car with sling|Landing door panel/i,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 6_500,
    pediaTargetTris: 6_500,
  },
  {
    outputStem: 'fountain-basin',
    rawKey: 'fountain-basin',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetWidthM: 0.56,
    postScaleAxis: [1.0, 0.55, 1.0],
    excludeNodePattern: /Entry step|Step nosing|Skimmer/i,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 5_500,
    pediaTargetTris: 5_500,
  },
  {
    outputStem: 'plating-tank',
    rawKey: 'plating-tank',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetWidthM: 0.165,
    postScaleAxis: [1.0, 1.85, 1.45],
    excludeNodePattern: /Contained water volume/i,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 1_200,
    pediaTargetTris: 1_200,
  },
  {
    outputStem: 'plating-basket',
    rawKey: 'plating-basket',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.095,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 3_000,
    pediaTargetTris: 3_000,
  },
  {
    outputStem: 'plating-hoist',
    rawKey: 'plating-hoist',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.16,
    rotation: 'rotX-90',
    originMode: 'center',
    cabinetTargetTris: 4_500,
    pediaTargetTris: 4_500,
  },
  {
    outputStem: 'rail-track',
    rawKey: 'rail-track',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    targetWidthM: 0.92,
    postScaleAxis: [1.0, 1.35, 1.12],
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 5_000,
    pediaTargetTris: 5_000,
  },
  {
    outputStem: 'sorting-bin',
    rawKey: 'sorting-bin',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.135,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 2_000,
    pediaTargetTris: 2_000,
  },
  {
    outputStem: 'parallel-gripper',
    rawKey: 'parallel-gripper',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    excludeNodePattern: /^(?!Axis_6_tool_roll_and_gripper)/i,
    targetHeightM: 0.048,
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 500,
    pediaTargetTris: 500,
  },
  {
    outputStem: 'process-tube',
    rawKey: 'process-tube',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    rotation: 'none',
    originMode: 'center',
    cabinetTargetTris: 500,
    pediaTargetTris: 500,
  },
  {
    outputStem: 'sorting-chute',
    rawKey: 'sorting-chute',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    postScaleAxis: [0.142, 0.72, 1],
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 500,
    pediaTargetTris: 500,
  },
  {
    outputStem: 'metal-workpiece',
    rawKey: 'metal-workpiece',
    outputCategory: 'scene',
    buildPedia: false,
    dinMounted: false,
    maxDimensionM: 0.088,
    postScaleAxis: [1.0, 0.68, 0.72],
    rotation: 'none',
    originMode: 'bottom-center',
    cabinetTargetTris: 2_500,
    pediaTargetTris: 2_500,
  },
]

function rotatePoint(x: number, y: number, z: number, rot: AxisRotation): [number, number, number] {
  switch (rot) {
    case 'rotY90':
      return [z, y, -x]
    case 'rotY-90':
      return [-z, y, x]
    case 'rotZ90':
      return [-y, x, z]
    case 'rotX90':
      return [x, -z, y]
    case 'rotX-90':
      return [x, z, -y]
    case 'rotX180':
      return [x, -y, -z]
    case 'rotX90Y180':
      return [-x, -z, -y]
    case 'rotX90Z90':
      return [z, x, y]
    case 'none':
    default:
      return [x, y, z]
  }
}

interface BBox3 {
  min: [number, number, number]
  max: [number, number, number]
}

function emptyBox(): BBox3 {
  return { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
}

function expandBox(box: BBox3, x: number, y: number, z: number): void {
  if (x < box.min[0]) box.min[0] = x
  if (y < box.min[1]) box.min[1] = y
  if (z < box.min[2]) box.min[2] = z
  if (x > box.max[0]) box.max[0] = x
  if (y > box.max[1]) box.max[1] = y
  if (z > box.max[2]) box.max[2] = z
}

function computeDocBounds(doc: Document): BBox3 {
  const box = emptyBox()
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')?.getArray()
      if (!pos) continue
      for (let i = 0; i < pos.length; i += 3) {
        expandBox(box, pos[i]!, pos[i + 1]!, pos[i + 2]!)
      }
    }
  }
  return box
}

function computeMeshBounds(mesh: Mesh): BBox3 {
  const box = emptyBox()
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION')?.getArray()
    if (!pos) continue
    for (let i = 0; i < pos.length; i += 3) {
      expandBox(box, pos[i]!, pos[i + 1]!, pos[i + 2]!)
    }
  }
  return box
}

function multiplyMat4(a: readonly number[], b: readonly number[]): number[] {
  const out = new Array<number>(16).fill(0)
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row]! * b[col * 4 + 0]! +
        a[1 * 4 + row]! * b[col * 4 + 1]! +
        a[2 * 4 + row]! * b[col * 4 + 2]! +
        a[3 * 4 + row]! * b[col * 4 + 3]!
    }
  }
  return out
}

function nodeLocalMat4(node: GltfNode): number[] {
  const t = node.getTranslation()
  const q = node.getRotation()
  const s = node.getScale()
  const x = q[0]!, y = q[1]!, z = q[2]!, w = q[3]!
  const x2 = x + x, y2 = y + y, z2 = z + z
  const xx = x * x2, xy = x * y2, xz = x * z2
  const yy = y * y2, yz = y * z2, zz = z * z2
  const wx = w * x2, wy = w * y2, wz = w * z2
  const sx = s[0]!, sy = s[1]!, sz = s[2]!
  return [
    (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
    t[0]!, t[1]!, t[2]!, 1,
  ]
}

function isIdentityMat4(m: readonly number[]): boolean {
  const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  for (let i = 0; i < 16; i++) {
    if (Math.abs(m[i]! - id[i]!) > 1e-6) return false
  }
  return true
}

function det3x3OfMat4(m: readonly number[]): number {
  const a00 = m[0]!, a10 = m[1]!, a20 = m[2]!
  const a01 = m[4]!, a11 = m[5]!, a21 = m[6]!
  const a02 = m[8]!, a12 = m[9]!, a22 = m[10]!
  return (
    a00 * (a11 * a22 - a12 * a21) -
    a01 * (a10 * a22 - a12 * a20) +
    a02 * (a10 * a21 - a11 * a20)
  )
}

function normalMat3FromMat4(m: readonly number[]): number[] {
  const a00 = m[0]!, a10 = m[1]!, a20 = m[2]!
  const a01 = m[4]!, a11 = m[5]!, a21 = m[6]!
  const a02 = m[8]!, a12 = m[9]!, a22 = m[10]!
  const c00 = a11 * a22 - a12 * a21
  const c01 = -(a10 * a22 - a12 * a20)
  const c02 = a10 * a21 - a11 * a20
  const c10 = -(a01 * a22 - a02 * a21)
  const c11 = a00 * a22 - a02 * a20
  const c12 = -(a00 * a21 - a01 * a20)
  const c20 = a01 * a12 - a02 * a11
  const c21 = -(a00 * a12 - a02 * a10)
  const c22 = a00 * a11 - a01 * a10
  const det = a00 * c00 + a01 * c01 + a02 * c02
  if (Math.abs(det) < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1]
  const inv = 1 / det
  return [
    c00 * inv, c01 * inv, c02 * inv,
    c10 * inv, c11 * inv, c12 * inv,
    c20 * inv, c21 * inv, c22 * inv,
  ]
}

/**
 * Flattens nested glTF node hierarchies and bakes world transforms into vertex coordinates
 * so downstream scaling, explosion buckets, and anchor placement operate in uniform world space.
 */
function bakeNodeTransformsIntoMeshes(doc: Document): void {
  const scene = doc.getRoot().listScenes()[0]
  if (!scene) return

  const instances: Array<{ readonly name: string; readonly mesh: Mesh; readonly worldMat: number[] }> = []
  let needsBake = false

  const visit = (node: GltfNode, parentMat: readonly number[], depth: number): void => {
    const local = nodeLocalMat4(node)
    if (depth > 0 || !isIdentityMat4(local)) needsBake = true
    const world = multiplyMat4(parentMat, local)
    const mesh = node.getMesh()
    if (mesh) {
      instances.push({ name: node.getName(), mesh, worldMat: world })
    }
    for (const child of node.listChildren()) {
      visit(child, world, depth + 1)
    }
  }

  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  for (const child of scene.listChildren()) {
    visit(child, identity, 0)
  }

  if (!needsBake) return

  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer()
  const meshUseCount = new Map<Mesh, number>()
  for (const inst of instances) {
    meshUseCount.set(inst.mesh, (meshUseCount.get(inst.mesh) ?? 0) + 1)
  }

  // Detach all existing scene nodes and rebuild clean flat root mesh nodes
  for (const child of [...scene.listChildren()]) {
    scene.removeChild(child)
  }
  for (const node of [...doc.getRoot().listNodes()]) {
    node.dispose()
  }

  const usedMeshes = new Set<Mesh>()
  for (const inst of instances) {
    const isShared = (meshUseCount.get(inst.mesh) ?? 1) > 1 || usedMeshes.has(inst.mesh)
    usedMeshes.add(inst.mesh)

    let targetMesh = inst.mesh
    if (isShared) {
      targetMesh = doc.createMesh(inst.mesh.getName())
      for (const srcPrim of inst.mesh.listPrimitives()) {
        const clonedPrim = doc.createPrimitive()
        clonedPrim.setMode(srcPrim.getMode())
        clonedPrim.setMaterial(srcPrim.getMaterial())
        const srcInd = srcPrim.getIndices()
        if (srcInd) {
          const arr = srcInd.getArray()
          if (arr) {
            clonedPrim.setIndices(
              doc.createAccessor().setType(srcInd.getType()).setArray(arr.slice()).setBuffer(buffer),
            )
          }
        }
        for (const sem of srcPrim.listSemantics()) {
          const acc = srcPrim.getAttribute(sem)
          const arr = acc?.getArray()
          if (acc && arr) {
            clonedPrim.setAttribute(
              sem,
              doc
                .createAccessor()
                .setType(acc.getType())
                .setNormalized(acc.getNormalized())
                .setArray(arr.slice())
                .setBuffer(buffer),
            )
          }
        }
        targetMesh.addPrimitive(clonedPrim)
      }
    }

    const m = inst.worldMat
    const det = det3x3OfMat4(m)
    const nMat = normalMat3FromMat4(m)
    const bakedPos = new Set<unknown>()
    const bakedNorm = new Set<unknown>()

    for (const prim of targetMesh.listPrimitives()) {
      const posAcc = prim.getAttribute('POSITION')
      if (posAcc && !bakedPos.has(posAcc)) {
        bakedPos.add(posAcc)
        const src = posAcc.getArray() as Float32Array
        const dst = new Float32Array(src.length)
        for (let i = 0; i < src.length; i += 3) {
          const x = src[i]!, y = src[i + 1]!, z = src[i + 2]!
          dst[i] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!
          dst[i + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!
          dst[i + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!
        }
        posAcc.setArray(dst)
      }
      const normAcc = prim.getAttribute('NORMAL')
      if (normAcc && !bakedNorm.has(normAcc)) {
        bakedNorm.add(normAcc)
        const src = normAcc.getArray() as Float32Array
        const dst = new Float32Array(src.length)
        for (let i = 0; i < src.length; i += 3) {
          const x = src[i]!, y = src[i + 1]!, z = src[i + 2]!
          const nx = nMat[0]! * x + nMat[3]! * y + nMat[6]! * z
          const ny = nMat[1]! * x + nMat[4]! * y + nMat[7]! * z
          const nz = nMat[2]! * x + nMat[5]! * y + nMat[8]! * z
          const len = Math.hypot(nx, ny, nz) || 1
          dst[i] = nx / len
          dst[i + 1] = ny / len
          dst[i + 2] = nz / len
        }
        normAcc.setArray(dst)
      }
      if (det < 0 && prim.getMode() === 4) {
        const indAcc = prim.getIndices()
        if (indAcc) {
          const arr = indAcc.getArray()!.slice()
          for (let i = 0; i + 2 < arr.length; i += 3) {
            const tmp = arr[i + 1]!
            arr[i + 1] = arr[i + 2]!
            arr[i + 2] = tmp
          }
          indAcc.setArray(arr)
        }
      }
    }

    const flatNode = doc.createNode(inst.name).setMesh(targetMesh)
    scene.addChild(flatNode)
  }
}

/**
 * Keeps GPU texture VRAM strictly inside the 350 MiB cross-project budget while
 * preserving crisp industrial UI/albedo maps (<=1024px) and PBR micro-detail maps (<=512px).
 */
function optimizeTexturesForVramBudget(doc: Document): void {
  const isOversizedSecondary = (tex: Texture | null): boolean => {
    if (!tex) return false
    const size = tex.getSize()
    const bytes = tex.getImage()?.byteLength ?? 0
    if (size && (size[0] > 512 || size[1] > 512)) return true
    return bytes > 320 * 1024
  }
  const isOversizedPrimary = (tex: Texture | null): boolean => {
    if (!tex) return false
    const size = tex.getSize()
    const bytes = tex.getImage()?.byteLength ?? 0
    if (bytes <= 128 * 1024 && (!size || (size[0] <= 1024 && size[1] <= 1024))) return false
    if (size && (size[0] > 1024 || size[1] > 1024)) return true
    return bytes > 640 * 1024
  }

  for (const mat of doc.getRoot().listMaterials()) {
    if (isOversizedSecondary(mat.getNormalTexture())) {
      mat.setNormalTexture(null)
    }
    if (isOversizedSecondary(mat.getOcclusionTexture())) {
      mat.setOcclusionTexture(null)
    }
    if (isOversizedSecondary(mat.getMetallicRoughnessTexture())) {
      mat.setMetallicRoughnessTexture(null)
    }
    if (isOversizedPrimary(mat.getEmissiveTexture())) {
      mat.setEmissiveTexture(null)
    }
    if (isOversizedPrimary(mat.getBaseColorTexture())) {
      mat.setBaseColorTexture(null)
      const f = mat.getBaseColorFactor()
      if (f[0] > 0.96 && f[1] > 0.96 && f[2] > 0.96) {
        mat.setBaseColorFactor(mat.getMetallicFactor() > 0.4 ? [0.74, 0.78, 0.82, f[3]] : [0.58, 0.62, 0.66, f[3]])
      }
    }
  }
}

const METALLIC_EQUIPMENT_STEMS = new Set([
  'sensor-inductive',
  'sensor-capacitive',
  'sensor-level',
  'sensor-pt100',
  'sensor-pressure',
  'sensor-encoder',
  'cylinder-double',
  'valve-5-2',
  'valve-water',
  'mixing-tank',
  'reactor-vessel',
  'gantry-frame',
])

const CAST_ENAMEL_MOTOR_STEMS = new Set([
  'motor-3ph',
  'motor-brake',
  'motor-dc-gear',
  'motor-stepper-drive',
  'surface-grinder',
  'water-pump',
])

const DIN_HOUSING_STEMS = new Set([
  'mcb-3p',
  'fuse-rt18',
  'fuse-rt18-1p',
  'contactor-ac',
  'relay-ka',
  'timer-kt',
  'thermal-relay-fr',
  'psu-24v',
  'meter-power-3p',
  'transformer-tc',
  'terminal-block-xt',
  'source-pwr',
  'rectifier-vc',
  'plc-s7-1214c',
  'plc-fx3u',
  'vfd-general',
  'hmi-7inch',
])

/**
 * Applies device-specific industrial PBR finishes, transparent dust/lens cover layering,
 * and linear-space RAL 7035 / dark-slate calibration so CAD STEP/GLB models read crisply
 * across both Light and Dark studio themes without white washout.
 */
function applyDeviceSpecificPbrOverrides(
  doc: Document,
  recipe: AssetRecipe,
  bounds: BBox3,
): void {
  const scene = doc.getRoot().listScenes()[0]
  if (!scene) return
  const stem = recipe.outputStem
  const makeMat = (
    name: string,
    rgba: [number, number, number, number],
    metallic: number,
    roughness: number,
    blend = false,
  ) => {
    const m = doc
      .createMaterial(name)
      .setBaseColorFactor(rgba)
      .setMetallicFactor(metallic)
      .setRoughnessFactor(roughness)
    if (blend || rgba[3] < 0.99) {
      m.setAlphaMode('BLEND')
      m.setDoubleSided(true)
    }
    return m
  }
  const setNodeMat = (node: GltfNode, mat: ReturnType<Document['createMaterial']>): void => {
    const mesh = node.getMesh()
    if (!mesh) return
    for (const prim of mesh.listPrimitives()) {
      prim.setMaterial(mat)
    }
  }

  if (stem === 'parallel-gripper' || stem === 'sorting-chute' || stem === 'process-tube') {
    const steel = makeMat('brushed_aluminium', [0.46, 0.53, 0.61, 1], 0.74, 0.38)
    const jaw = makeMat('jaw_dark_steel', [0.09, 0.13, 0.18, 1], 0.68, 0.4)
    for (const node of scene.listChildren()) setNodeMat(node, node.getName().includes('JAW') ? jaw : steel)
    return
  }

  // 1. Named-material calibration for textured/stripped CC0 instruments & rectifier board
  if (stem === 'meter-clamp') {
    for (const mat of doc.getRoot().listMaterials()) {
      const n = mat.getName().toLowerCase()
      if (n.includes('yellow')) {
        mat.setBaseColorFactor([0.78, 0.48, 0.012, 1]).setMetallicFactor(0.04).setRoughnessFactor(0.42)
      } else if (n.includes('terminal_red') || n.includes('red')) {
        mat.setBaseColorFactor([0.58, 0.03, 0.03, 1]).setMetallicFactor(0.05).setRoughnessFactor(0.38)
      } else if (n.includes('screen')) {
        mat.setBaseColorFactor([0.04, 0.085, 0.075, 1]).setMetallicFactor(0.14).setRoughnessFactor(0.14)
      } else if (n.includes('grey') || n.includes('gray')) {
        mat.setBaseColorFactor([0.18, 0.21, 0.24, 1]).setMetallicFactor(0.08).setRoughnessFactor(0.46)
      } else {
        mat.setBaseColorFactor([0.042, 0.05, 0.06, 1]).setMetallicFactor(0.08).setRoughnessFactor(0.58)
      }
    }
    return
  }

  if (stem === 'tool-voltage-pen') {
    for (const mat of doc.getRoot().listMaterials()) {
      const n = mat.getName().toLowerCase()
      if (n.includes('orange') || n.includes('amber') || n.includes('polymer')) {
        mat
          .setBaseColorFactor([0.96, 0.56, 0.08, 0.88])
          .setAlphaMode('BLEND')
          .setMetallicFactor(0.04)
          .setRoughnessFactor(0.22)
      } else if (n.includes('steel') || n.includes('metal') || n.includes('galvanized')) {
        mat.setBaseColorFactor([0.78, 0.82, 0.86, 1]).setMetallicFactor(0.92).setRoughnessFactor(0.2)
      } else {
        mat.setBaseColorFactor([0.14, 0.17, 0.21, 1]).setMetallicFactor(0.1).setRoughnessFactor(0.45)
      }
    }
    return
  }

  if (stem === 'rectifier-vc') {
    const epoxyMat = makeMat('rectifier_epoxy_body', [0.036, 0.040, 0.048, 1], 0.08, 0.44)
    const pinMat = makeMat('rectifier_tinned_leads', [0.58, 0.62, 0.66, 1], 0.88, 0.22)
    for (const node of scene.listChildren()) {
      if (!node.getMesh()) continue
      const n = node.getName().toLowerCase()
      if (n.includes('brep_part_1')) {
        setNodeMat(node, pinMat)
      } else {
        setNodeMat(node, epoxyMat)
      }
    }
    return
  }

  // 2. Transparent dust cover layering on industrial plug-in relay KA
  if (stem === 'relay-ka') {
    const clearCoverMat = makeMat('relay_clear_cover', [0.64, 0.78, 0.88, 0.36], 0.04, 0.12, true)
    const copperPinMat = makeMat('relay_copper_pin', [0.66, 0.34, 0.07, 1], 0.88, 0.24)
    const latchMat = makeMat('relay_test_latch', [0.52, 0.03, 0.08, 1], 0.05, 0.36)
    for (const node of scene.listChildren()) {
      const name = node.getName()
      if (name === 'TMP_DWG_58') {
        setNodeMat(node, clearCoverMat)
      } else if (name.startsWith('TMP_DWG_59')) {
        setNodeMat(node, latchMat)
      } else if (node.getMesh()) {
        setNodeMat(node, copperPinMat)
      }
    }
    return
  }

  // 3. Translucent emerald-green pilot indicator lamp dome
  if (stem === 'indicator-lamp') {
    const lensMat = makeMat('pilot_lamp_emerald', [0.04, 0.52, 0.18, 0.78], 0.06, 0.14, true)
    for (const node of scene.listChildren()) {
      if (node.getMesh()) setNodeMat(node, lensMat)
    }
    return
  }

  // 4. Multi-tier translucent RGB LED stack light + dark anodized base & aluminum stalk
  if (stem === 'alarm-seg7-beacon') {
    const lensGreen = makeMat('beacon_lens_green', [0.04, 0.58, 0.16, 0.70], 0.04, 0.14, true)
    const lensBlue = makeMat('beacon_lens_blue', [0.04, 0.28, 0.78, 0.70], 0.04, 0.14, true)
    const lensAmber = makeMat('beacon_lens_amber', [0.84, 0.44, 0.02, 0.70], 0.04, 0.14, true)
    const lensRed = makeMat('beacon_lens_red', [0.76, 0.04, 0.04, 0.70], 0.04, 0.14, true)
    const stalkMat = makeMat('beacon_stalk_alu', [0.46, 0.50, 0.54, 1], 0.82, 0.28)
    const darkBody = makeMat('beacon_housing_dark', [0.055, 0.065, 0.078, 1], 0.12, 0.46)
    for (const node of scene.listChildren()) {
      if (!node.getMesh()) continue
      const n = node.getName()
      if (n === 'step_part_9') setNodeMat(node, lensGreen)
      else if (n === 'step_part_0') setNodeMat(node, lensBlue)
      else if (n === 'step_part_8') setNodeMat(node, lensAmber)
      else if (n === 'step_part_10') setNodeMat(node, lensRed)
      else if (n === 'step_part_5') setNodeMat(node, stalkMat)
      else setNodeMat(node, darkBody)
    }
    return
  }

  // 5. Three-phase motor baked cast-iron steel-blue enamel + machined drive shaft
  if (stem === 'motor-3ph') {
    const enamelMat = makeMat('motor_cast_enamel', [0.045, 0.088, 0.142, 1], 0.38, 0.42)
    const shaftMat = makeMat('motor_steel_shaft', [0.54, 0.58, 0.62, 1], 0.88, 0.22)
    const nameplateMat = makeMat('motor_nameplate', [0.36, 0.40, 0.44, 1], 0.76, 0.30)
    const glandMat = makeMat('motor_dark_trim', [0.04, 0.048, 0.058, 1], 0.10, 0.52)
    for (const node of scene.listChildren()) {
      if (!node.getMesh()) continue
      const lower = node.getName().toLowerCase()
      if (/albero|parallel|screw|tirante/.test(lower)) setNodeMat(node, shaftMat)
      else if (/targhetta/.test(lower)) setNodeMat(node, nameplateMat)
      else if (/pressacavo|tappo|guarnizione/.test(lower)) setNodeMat(node, glandMat)
      else setNodeMat(node, enamelMat)
    }
    return
  }

  // 6. Siemens SIMATIC S7-1214C anthracite body, slate covers, vivid orange terminal blocks
  if (stem === 'plc-s7-1214c') {
    const bodyMat = makeMat('s7_anthracite_body', [0.052, 0.066, 0.082, 1], 0.08, 0.48)
    const flapMat = makeMat('s7_slate_flap', [0.125, 0.15, 0.18, 1], 0.06, 0.44)
    const orangeMat = makeMat('s7_orange_term', [0.78, 0.16, 0.01, 1], 0.05, 0.36)
    const grayTermMat = makeMat('s7_gray_term', [0.32, 0.36, 0.40, 1], 0.08, 0.48)
    for (const node of scene.listChildren()) {
      if (!node.getMesh()) continue
      const lower = node.getName().toLowerCase()
      if (lower.includes('orange')) setNodeMat(node, orangeMat)
      else if (lower.includes('connector1_16pin') || lower.includes('gray')) setNodeMat(node, grayTermMat)
      else if (lower.includes('cover_')) setNodeMat(node, flapMat)
      else if (lower.includes('box')) setNodeMat(node, bodyMat)
    }
    return
  }

  // 7. Mitsubishi MELSEC FX5U dark charcoal chassis, slate covers, DIN rail metal clips & red cap
  if (stem === 'plc-fx3u') {
    const bodyMat = makeMat('fx_charcoal_body', [0.045, 0.055, 0.068, 1], 0.08, 0.46)
    const coverMat = makeMat('fx_slate_cover', [0.12, 0.14, 0.17, 1], 0.06, 0.42)
    const clipMat = makeMat('fx_din_metal', [0.46, 0.50, 0.54, 1], 0.80, 0.28)
    const redCapMat = makeMat('fx_accent_red', [0.58, 0.03, 0.04, 1], 0.05, 0.34)
    for (const node of scene.listChildren()) {
      if (!node.getMesh()) continue
      const lower = node.getName().toLowerCase()
      if (lower.includes('cap-')) setNodeMat(node, redCapMat)
      else if (lower.includes('hook_') || lower.includes('slider_')) setNodeMat(node, clipMat)
      else if (lower.includes('cover_')) setNodeMat(node, coverMat)
      else setNodeMat(node, bodyMat)
    }
    return
  }

  // 8. Mitsubishi GOT2000 7-inch HMI dark charcoal bezel, rear covers & galvanized clamps
  if (stem === 'hmi-7inch') {
    const bezelMat = makeMat('hmi_charcoal_bezel', [0.042, 0.050, 0.062, 1], 0.10, 0.38)
    const rearCoverMat = makeMat('hmi_rear_cover', [0.11, 0.13, 0.16, 1], 0.08, 0.48)
    const hardwareMat = makeMat('hmi_clamp_steel', [0.48, 0.52, 0.56, 1], 0.82, 0.26)
    for (const node of scene.listChildren()) {
      if (!node.getMesh()) continue
      const lower = node.getName().toLowerCase()
      if (lower.includes('plate_') || lower.includes('screw_')) setNodeMat(node, hardwareMat)
      else if (lower.includes('cover_')) setNodeMat(node, rearCoverMat)
      else setNodeMat(node, bezelMat)
    }
    return
  }

  // 9. Fritz Kuebler GmbH Codix 542 (6.542.012.300) Industrial Electronic Digital Tachometer
  if (stem === 'meter-tachometer') {
    const bezelMat = makeMat('tach_front_bezel', [0.038, 0.044, 0.054, 1], 0.08, 0.40)
    const housingMat = makeMat('tach_din_housing', [0.14, 0.16, 0.19, 1], 0.08, 0.48)
    const displayMat = makeMat('tach_led_window', [0.16, 0.022, 0.028, 0.86], 0.10, 0.10, true)
    const keyMat = makeMat('tach_setting_keys', [0.06, 0.24, 0.46, 1], 0.06, 0.42)
    const clampMat = makeMat('tach_clamp_collar', [0.34, 0.37, 0.41, 1], 0.56, 0.34)
    const termBlockMat = makeMat('tach_rear_terminal_block', [0.045, 0.28, 0.12, 1], 0.05, 0.44)
    const screwMat = makeMat('tach_terminal_steel', [0.58, 0.62, 0.66, 1], 0.88, 0.22)
    const depthSpan = Math.max(1e-4, bounds.max[2] - bounds.min[2])
    for (const node of scene.listChildren()) {
      const mesh = node.getMesh()
      if (!mesh) continue
      const n = node.getName()
      const b = computeMeshBounds(mesh)
      const cz = (b.min[2] + b.max[2]) / 2
      const zNorm = (cz - bounds.min[2]) / depthSpan
      if (n === 'step_part_1') {
        setNodeMat(node, keyMat)
      } else if (n === 'step_part_2') {
        setNodeMat(node, bezelMat)
      } else if (n === 'step_part_3') {
        setNodeMat(node, displayMat)
      } else if (n === 'step_part_6' || n === 'step_part_7') {
        setNodeMat(node, screwMat)
      } else if (n === 'step_part_8' || n === 'step_part_9' || n === 'step_part_10' || n === 'step_part_11' || zNorm < 0.24) {
        setNodeMat(node, termBlockMat)
      } else if (n === 'step_part_12') {
        setNodeMat(node, clampMat)
      } else {
        setNodeMat(node, housingMat)
      }
    }
    return
  }

  // 10. 5/2 Solenoid Directional Valve: aluminum valve body + matte-black solenoid coil head
  if (stem === 'valve-5-2') {
    const aluBody = makeMat('valve_alu_body', [0.44, 0.48, 0.53, 1], 0.80, 0.28)
    const coilBlack = makeMat('valve_solenoid_coil', [0.045, 0.052, 0.062, 1], 0.08, 0.46)
    const xMid = (bounds.min[0] + bounds.max[0]) / 2
    const yMid = (bounds.min[1] + bounds.max[1]) / 2
    for (const node of scene.listChildren()) {
      const mesh = node.getMesh()
      if (!mesh) continue
      const b = computeMeshBounds(mesh)
      const cx = (b.min[0] + b.max[0]) / 2
      const cy = (b.min[1] + b.max[1]) / 2
      if (cx > xMid + 0.008 && cy > yMid - 0.012) {
        setNodeMat(node, coilBlack)
      } else {
        setNodeMat(node, aluBody)
      }
    }
    return
  }

  // 11. Allen-Bradley 42CM Diffuse Photoelectric Sensor dark industrial cobalt-slate shell
  if (stem === 'sensor-photo-diffuse') {
    const bodyMat = makeMat('photo_diffuse_body', [0.06, 0.092, 0.145, 1], 0.12, 0.42)
    for (const node of scene.listChildren()) {
      if (node.getMesh()) setNodeMat(node, bodyMat)
    }
    return
  }

  // 12. DIN35 terminal block RAL 7035 engineering gray & PT100 stainless sheath calibration
  if (stem === 'terminal-block-xt') {
    const pa66Mat = makeMat('terminal_pa66_gray', [0.34, 0.38, 0.42, 1], 0.05, 0.50)
    for (const node of scene.listChildren()) {
      if (node.getMesh()) setNodeMat(node, pa66Mat)
    }
    return
  }

  if (stem === 'sensor-pt100') {
    const steelMat = makeMat('pt100_stainless', [0.54, 0.58, 0.62, 1], 0.80, 0.38)
    for (const node of scene.listChildren()) {
      if (node.getMesh()) setNodeMat(node, steelMat)
    }
    return
  }

  if (stem === 'sensor-capacitive') {
    // CT1-00-2H: M30 dark-blue PBT tubular barrel (step_part_0) + nickel-plated hex locknuts (step_part_1/2)
    const barrelMat = makeMat('cap_pbt_body', [0.06, 0.14, 0.24, 1], 0.0, 0.68)
    const nutMat = makeMat('cap_hex_nut', [0.52, 0.56, 0.60, 1], 0.78, 0.38)
    for (const node of scene.listChildren()) {
      if (!node.getMesh()) continue
      const lower = node.getName().toLowerCase()
      setNodeMat(node, /step_part_[12]/.test(lower) ? nutMat : barrelMat)
    }
    return
  }

  if (stem === 'sensor-level') {
    // FLS-VL-400: 316L stainless float bob & stem + matte black PVC lead insulation (step_part_2)
    const floatSteel = makeMat('level_ss_float', [0.56, 0.60, 0.65, 1], 0.82, 0.36)
    const stemSteel = makeMat('level_ss_stem', [0.44, 0.48, 0.52, 1], 0.78, 0.40)
    const leadRubber = makeMat('level_lead_insul', [0.045, 0.052, 0.062, 1], 0.0, 0.84)
    for (const node of scene.listChildren()) {
      if (!node.getMesh()) continue
      const lower = node.getName().toLowerCase()
      if (lower.includes('step_part_5')) setNodeMat(node, floatSteel)
      else if (lower.includes('step_part_2')) setNodeMat(node, leadRubber)
      else setNodeMat(node, stemSteel)
    }
    return
  }

  if (stem === 'surface-grinder') {
    // Calibrate Objaverse CC-BY horizontal-spindle surface grinder materials cleanly to 7-preset budgets
    for (const mat of doc.getRoot().listMaterials()) {
      const name = mat.getName().toLowerCase()
      if (name.includes('split.18')) {
        // Abrasive grinding wheel + dial face: satin light ceramic grey (lum <= 0.40)
        mat.setBaseColorFactor([0.36, 0.37, 0.39, 1]).setMetallicFactor(0.0).setRoughnessFactor(0.72)
      } else if (name.includes('dark_blue')) {
        // Industrial workshop machine-tool enamel casting
        mat.setBaseColorFactor([0.04, 0.22, 0.36, 1]).setMetallicFactor(0.76).setRoughnessFactor(0.42)
      } else if (name.includes('dark_green')) {
        // Horizontal spindle induction motor enamel
        mat.setBaseColorFactor([0.05, 0.32, 0.18, 1]).setMetallicFactor(0.76).setRoughnessFactor(0.42)
      } else if (name.includes('clear_grey') || name.includes('metal')) {
        // Reciprocating worktable, splash guard, column ways
        mat.setBaseColorFactor([0.48, 0.51, 0.55, 1]).setMetallicFactor(0.80).setRoughnessFactor(0.38)
      } else if (name.includes('black') || name.includes('dark_grey')) {
        // Electromagnetic chuck & pushbuttons
        mat.setBaseColorFactor([0.055, 0.062, 0.072, 1]).setMetallicFactor(0.0).setRoughnessFactor(0.68)
      }
    }
    return
  }

  if (stem === 'water-pump') {
    // Restore authentic industrial two-tone finish after oversized 2K solid-color albedo strip:
    // crimson cast-iron pump volute + cobalt-blue induction motor + dark frame + concrete plinth.
    const pumpRedMat = makeMat('p10d_pump_casing_red', [0.50, 0.055, 0.055, 1], 0.74, 0.38)
    const motorBlueMat = makeMat('p10d_motor_housing_blue', [0.045, 0.20, 0.46, 1], 0.74, 0.40)
    const stubBlueMat = makeMat('p10d_stub_flange_blue', [0.06, 0.30, 0.52, 1], 0.78, 0.36)
    const baseDarkMat = makeMat('p10d_base_frame_dark', [0.09, 0.11, 0.14, 1], 0.72, 0.44)
    const plinthMat = makeMat('p10d_concrete_plinth', [0.24, 0.26, 0.29, 1], 0.0, 0.72)
    const steelMat = makeMat('p10d_steel_galvanised', [0.62, 0.66, 0.70, 1], 0.82, 0.36)
    for (const node of doc.getRoot().listNodes()) {
      const full = node.getName().toLowerCase()
      const part = full.includes(' - ') ? full.split(' - ').pop()! : full
      if (part.includes('pump casings') || part.includes('red')) setNodeMat(node, pumpRedMat)
      else if (part.includes('motors')) setNodeMat(node, motorBlueMat)
      else if (part.includes('stubs') || part.includes('chilled')) setNodeMat(node, stubBlueMat)
      else if (part.includes('concrete') || part.includes('plinth')) setNodeMat(node, plinthMat)
      else if (part.includes('base frames') || part.includes('dark grey')) setNodeMat(node, baseDarkMat)
      else if (part.includes('steel') || part.includes('galvan')) setNodeMat(node, steelMat)
    }
    return
  }

  if (stem === 'fountain-basin') {
    const copingMat = makeMat('p10d_fountain_coping', [0.36, 0.34, 0.30, 1], 0.0, 0.72)
    const mosaicMat = makeMat('p10d_fountain_mosaic', [0.04, 0.18, 0.32, 1], 0.0, 0.68)
    const shellMat = makeMat('p10d_fountain_concrete', [0.16, 0.19, 0.22, 1], 0.0, 0.74)
    const waterMat = makeMat('p10d_pool_water_surface', [0.12, 0.50, 0.72, 0.48], 0.0, 0.10, true)
    const steelMat = makeMat('p10d_fountain_stainless', [0.64, 0.68, 0.72, 1], 0.82, 0.36)
    const lightMat = makeMat('p10d_pool_light_glow', [0.18, 0.68, 0.92, 1], 0.0, 0.30)
    lightMat.setEmissiveFactor([0.12, 0.45, 0.68])
    for (const node of doc.getRoot().listNodes()) {
      const nm = node.getName().toLowerCase()
      if (nm.includes('coping')) setNodeMat(node, copingMat)
      else if (nm.includes('water surface')) setNodeMat(node, waterMat)
      else if (nm.includes('light lens')) setNodeMat(node, lightMat)
      else if (nm.includes('drain') || nm.includes('ring') || nm.includes('flange') || nm.includes('nozzle') || nm.includes('eyeball')) {
        setNodeMat(node, steelMat)
      } else if (nm.includes('shell')) {
        const mesh = node.getMesh()
        if (mesh) {
          for (const prim of mesh.listPrimitives()) {
            const pm = (prim.getMaterial()?.getName() ?? '').toLowerCase()
            prim.setMaterial(pm.includes('mosaic') ? mosaicMat : shellMat)
          }
        }
      }
    }
    return
  }

  if (stem === 'plating-tank') {
    const vatMat = makeMat('p10d_vat_stainless', [0.32, 0.37, 0.43, 1], 0.78, 0.38)
    for (const node of doc.getRoot().listNodes()) setNodeMat(node, vatMat)
    return
  }

  if (stem === 'plating-basket') {
    const wireMat = makeMat('p10d_basket_stainless_wire', [0.56, 0.61, 0.66, 1], 0.82, 0.36)
    const gripMat = makeMat('p10d_basket_insulated_grip', [0.14, 0.17, 0.21, 1], 0.0, 0.70)
    for (const node of doc.getRoot().listNodes()) {
      const nm = node.getName().toLowerCase()
      setNodeMat(node, nm.includes('grip') || nm.includes('handle') ? gripMat : wireMat)
    }
    return
  }

  if (stem === 'transfer-cart') {
    const bodyRedMat = makeMat('p10d_railcar_red_steel', [0.52, 0.085, 0.055, 1], 0.74, 0.40)
    const bogieDarkMat = makeMat('p10d_railcar_iron_dark', [0.10, 0.11, 0.13, 1], 0.76, 0.42)
    const wheelSteelMat = makeMat('p10d_railcar_steel', [0.62, 0.66, 0.70, 1], 0.84, 0.36)
    for (const node of doc.getRoot().listNodes()) {
      const mesh = node.getMesh()
      if (!mesh) continue
      for (const prim of mesh.listPrimitives()) {
        const pm = (prim.getMaterial()?.getName() ?? '').toLowerCase()
        if (pm.includes('red')) prim.setMaterial(bodyRedMat)
        else if (pm.includes('polished') || pm.includes('steel') || pm.includes('brass')) prim.setMaterial(wheelSteelMat)
        else prim.setMaterial(bogieDarkMat)
      }
    }
    return
  }

  if (stem === 'buzzer-podium') {
    const bodyMat = makeMat('p10d_podium_body_slate', [0.13, 0.17, 0.23, 1], 0.0, 0.68)
    const panelMat = makeMat('p10d_podium_front_panel', [0.22, 0.28, 0.36, 1], 0.0, 0.66)
    const topMat = makeMat('p10d_podium_sloped_top', [0.33, 0.36, 0.40, 1], 0.0, 0.68)
    const trimMat = makeMat('p10d_podium_trim_dark', [0.06, 0.07, 0.09, 1], 0.0, 0.70)
    for (const node of doc.getRoot().listNodes()) {
      const nm = node.getName().toLowerCase()
      if (nm.includes('table') || nm.includes('counter')) setNodeMat(node, topMat)
      else if (nm.includes('graphic') || nm.includes('banner')) setNodeMat(node, panelMat)
      else if (nm.includes('black') || nm.includes('socket')) setNodeMat(node, trimMat)
      else setNodeMat(node, bodyMat)
    }
    return
  }

  if (stem === 'optical-scanner') {
    const frameAluMat = makeMat('p10d_scanner_alu_frame', [0.60, 0.64, 0.68, 1], 0.80, 0.36)
    const bodyBlackMat = makeMat('p10d_scanner_housing_black', [0.07, 0.08, 0.10, 1], 0.0, 0.66)
    const lensRedMat = makeMat('p10d_scanner_window_red', [0.58, 0.04, 0.04, 0.80], 0.0, 0.10, true)
    for (const node of doc.getRoot().listNodes()) {
      const nm = node.getName().toLowerCase()
      if (nm.includes('scan window')) setNodeMat(node, lensRedMat)
      else if (nm.includes('housing') || nm.includes('black')) setNodeMat(node, bodyBlackMat)
      else setNodeMat(node, frameAluMat)
    }
    return
  }

  if (stem === 'sorting-bin') {
    const binMat = makeMat('p10d_sorting_bin_polymer', [0.16, 0.30, 0.40, 1], 0.0, 0.68)
    for (const node of doc.getRoot().listNodes()) setNodeMat(node, binMat)
    return
  }

  if (stem === 'metal-workpiece') {
    const billetMat = makeMat('p10d_machined_steel_billet', [0.58, 0.62, 0.67, 1], 0.84, 0.35)
    for (const node of doc.getRoot().listNodes()) setNodeMat(node, billetMat)
    return
  }

  if (stem === 'robot-arm-6axis') {
    const baseMat = makeMat('p10d_robot_base_charcoal', [0.10, 0.12, 0.15, 1], 0.0, 0.68)
    const linkMat = makeMat('p10d_robot_link_industrial', [0.34, 0.36, 0.39, 1], 0.0, 0.66)
    const flangeMat = makeMat('p10d_robot_flange_steel', [0.66, 0.70, 0.74, 1], 0.82, 0.36)
    for (const node of doc.getRoot().listNodes()) {
      const nm = node.getName().toLowerCase()
      if (nm.includes('flange')) setNodeMat(node, flangeMat)
      else if (nm.includes('dark grey') || nm.includes('base,')) setNodeMat(node, baseMat)
      else setNodeMat(node, linkMat)
    }
    return
  }
}

/**
 * Classifies flat STEP/CAD default materials (which arrive with uniform roughness=0.48,
 * metallic=0.18) into physically authentic industrial PBR finishes in linear glTF color space:
 * RAL 7035 PA66 enclosures, brushed stainless/galvanized hardware, copper terminals,
 * powder-coated motors, and satin safety plastics.
 */
function enhanceIndustrialPbrMaterials(doc: Document, recipe: AssetRecipe, bounds: BBox3): void {
  const isMetallicEquip = METALLIC_EQUIPMENT_STEMS.has(recipe.outputStem)
  const isCastMotor = CAST_ENAMEL_MOTOR_STEMS.has(recipe.outputStem)
  const isDinHousing = DIN_HOUSING_STEMS.has(recipe.outputStem)
  const isSceneAsset = recipe.outputCategory === 'scene'

  applyDeviceSpecificPbrOverrides(doc, recipe, bounds)

  for (const mat of doc.getRoot().listMaterials()) {
    // Preserve authored metallic-roughness maps on textured GLBs
    if (mat.getMetallicRoughnessTexture()) continue
    // Preserve materials already explicitly authored by device-specific PBR overrides
    if (/^(p10d_|relay_|pilot_lamp_|beacon_|motor_|s7_|fx_|hmi_|laser_|valve_|photo_diffuse_|terminal_|pt100_|cap_|level_)/.test(mat.getName())) {
      continue
    }

    const base = mat.getBaseColorFactor()
    let r = base[0]
    let g = base[1]
    let b = base[2]
    const a = base[3]
    const maxC = Math.max(r, g, b)
    const minC = Math.min(r, g, b)
    const sat = maxC > 1e-4 ? (maxC - minC) / maxC : 0
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b

    // Skip glass/transparent covers except giving them smooth clear optical roughness
    if (a < 0.92) {
      mat.setMetallicFactor(0.05)
      mat.setRoughnessFactor(0.14)
      continue
    }

    // If the material has an authored albedo map (e.g. DMM screen or scene palette), tune gently
    if (mat.getBaseColorTexture()) {
      if (isSceneAsset) {
        mat.setMetallicFactor(Math.max(0.18, mat.getMetallicFactor()))
        mat.setRoughnessFactor(Math.min(0.62, Math.max(0.38, mat.getRoughnessFactor())))
      }
      continue
    }

    // Lift pitch-black CAD solids to rich industrial graphite so bevels catch HDR highlights
    if (lum < 0.032) {
      r = 0.055
      g = 0.064
      b = 0.076
      mat.setBaseColorFactor([r, g, b, a])
      mat.setMetallicFactor(isCastMotor || isSceneAsset ? 0.24 : 0.08)
      mat.setRoughnessFactor(isSceneAsset ? 0.58 : 0.48)
      continue
    }

    // Copper / brass / gold screw clamps and contacts
    if (r > 0.40 && g > 0.14 && b < 0.26 && r > g * 1.15 && g > b * 1.2) {
      mat.setMetallicFactor(0.88)
      mat.setRoughnessFactor(0.24)
      continue
    }

    if (isMetallicEquip) {
      if (sat < 0.16 && lum >= 0.22) {
        // Linear-calibrated brushed stainless / anodized aluminum (sRGB ~#adb6be, never chalk white)
        const scale = lum > 0.56 ? 0.48 / lum : 1.0
        mat.setBaseColorFactor([
          Math.min(0.56, r * scale * 0.98),
          Math.min(0.60, g * scale * 1.01),
          Math.min(0.64, b * scale * 1.04),
          a,
        ])
        mat.setMetallicFactor(0.84)
        mat.setRoughnessFactor(0.26)
      } else if (sat >= 0.24) {
        // Industrial sensor cap / valve solenoid coil
        mat.setMetallicFactor(0.06)
        mat.setRoughnessFactor(0.36)
      } else {
        // Dark anodized mount / rubber seal
        mat.setMetallicFactor(0.18)
        mat.setRoughnessFactor(0.54)
      }
      continue
    }

    if (isCastMotor) {
      if (sat < 0.14 && lum > 0.46) {
        // Machined steel drive shaft & nameplate bolts
        mat.setBaseColorFactor([0.52, 0.56, 0.60, a])
        mat.setMetallicFactor(0.88)
        mat.setRoughnessFactor(0.24)
      } else {
        // Industrial powder-coated iron motor housing
        if (sat < 0.12 && lum > 0.28 && lum <= 0.46) {
          mat.setBaseColorFactor([r * 0.78, g * 0.90, Math.min(1, b * 1.08), a])
        }
        mat.setMetallicFactor(0.36)
        mat.setRoughnessFactor(0.40)
      }
      continue
    }

    if (isDinHousing) {
      if (sat >= 0.24) {
        // Saturated brand fascia / red-green-yellow toggles / blue Lenze enclosure
        mat.setMetallicFactor(0.05)
        mat.setRoughnessFactor(0.35)
      } else if (lum > 0.56) {
        // True linear-space RAL 7035 flame-retardant PA66 cool engineering gray
        // (linear [0.42, 0.46, 0.50] -> sRGB #aeb6be, crisp against both Light and Dark backdrops)
        mat.setBaseColorFactor([0.42, 0.46, 0.50, a])
        mat.setMetallicFactor(0.04)
        mat.setRoughnessFactor(0.52)
      } else if (lum >= 0.34 && lum <= 0.56 && sat < 0.12) {
        // Galvanized steel DIN clips, heatsinks, and screw hardware
        mat.setMetallicFactor(0.76)
        mat.setRoughnessFactor(0.30)
      } else if (lum < 0.24) {
        // Matte dark polycarbonate / industrial charcoal chassis
        mat.setBaseColorFactor([
          Math.max(0.065, r * 0.95),
          Math.max(0.075, g * 0.98),
          Math.max(0.09, b * 1.04),
          a,
        ])
        mat.setMetallicFactor(0.08)
        mat.setRoughnessFactor(0.48)
      } else {
        // Mid-tone industrial enclosure plastic
        mat.setMetallicFactor(0.04)
        mat.setRoughnessFactor(0.50)
      }
      continue
    }

    // Default industrial calibration (push buttons, limit switches, meters, scene props)
    if (sat >= 0.26) {
      mat.setMetallicFactor(isSceneAsset ? 0.12 : 0.05)
      mat.setRoughnessFactor(0.36)
    } else if (lum > 0.56) {
      mat.setBaseColorFactor([0.44, 0.48, 0.52, a])
      mat.setMetallicFactor(0.62)
      mat.setRoughnessFactor(0.32)
    } else if (lum < 0.22) {
      mat.setMetallicFactor(0.12)
      mat.setRoughnessFactor(0.54)
    } else {
      mat.setMetallicFactor(0.28)
      mat.setRoughnessFactor(0.44)
    }
  }
}

/**
 * Splits multi-primitive CAD meshes into individual material sub-nodes so genuine CAD
 * assemblies can be grouped into semantic `PART__L*` explosion buckets.
 * Deliberately NEVER slices single-solid STEP shells into jagged triangle chunks;
 * single-solid devices declare `supportsExplosion: false` and use XYZ clipping inspection.
 */
function ensureMinimumSubpartNodes(
  doc: Document,
  scene: ReturnType<Document['getRoot']>['listScenes'] extends () => (infer S)[] ? S : never,
  minCount: number,
  _axisIdx: 0 | 1 | 2,
): void {
  const meshNodes = scene.listChildren().filter((n) => n.getMesh() !== null)
  if (meshNodes.length >= minCount) return

  // Pass 1 only: split multi-primitive meshes into genuine CAD material sub-nodes
  for (const node of [...meshNodes]) {
    const mesh = node.getMesh()!
    const prims = mesh.listPrimitives()
    if (prims.length <= 1) continue
    scene.removeChild(node)
    prims.forEach((prim, pIdx) => {
      const subMesh = doc.createMesh(`${mesh.getName() || 'part'}_p${pIdx}`)
      mesh.removePrimitive(prim)
      subMesh.addPrimitive(prim)
      scene.addChild(doc.createNode(`${node.getName() || 'part'}_p${pIdx}`).setMesh(subMesh))
    })
  }
}

/**
 * Bakes rotation, physical dimension scaling, and origin alignment directly into
 * vertex positions & normals so semantic anchors and explosion offsets are pure meters.
 */
function normalizeGeometryInPlace(doc: Document, recipe: AssetRecipe): BBox3 {
  const rot = recipe.rotation ?? 'none'
  const visitedPos = new Set<unknown>()
  const visitedNorm = new Set<unknown>()

  // 1. Rotate all vertices & normals into canonical orientation (+Z front, +Y up, +X right)
  if (rot !== 'none') {
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const posAcc = prim.getAttribute('POSITION')
        if (posAcc && !visitedPos.has(posAcc)) {
          visitedPos.add(posAcc)
          const arr = posAcc.getArray() as Float32Array
          for (let i = 0; i < arr.length; i += 3) {
            const [nx, ny, nz] = rotatePoint(arr[i]!, arr[i + 1]!, arr[i + 2]!, rot)
            arr[i] = nx
            arr[i + 1] = ny
            arr[i + 2] = nz
          }
          posAcc.setArray(arr)
        }
        const normAcc = prim.getAttribute('NORMAL')
        if (normAcc && !visitedNorm.has(normAcc)) {
          visitedNorm.add(normAcc)
          const arr = normAcc.getArray() as Float32Array
          for (let i = 0; i < arr.length; i += 3) {
            const [nx, ny, nz] = rotatePoint(arr[i]!, arr[i + 1]!, arr[i + 2]!, rot)
            arr[i] = nx
            arr[i + 1] = ny
            arr[i + 2] = nz
          }
          normAcc.setArray(arr)
        }
      }
    }
  }

  // 2. Compute scale factor from real bounding box to target physical size
  const rawBox = computeDocBounds(doc)
  const sx = Math.max(1e-6, rawBox.max[0] - rawBox.min[0])
  const sy = Math.max(1e-6, rawBox.max[1] - rawBox.min[1])
  const sz = Math.max(1e-6, rawBox.max[2] - rawBox.min[2])

  let scale = 1
  if (recipe.targetWidthM) {
    scale = recipe.targetWidthM / sx
  } else if (recipe.targetHeightM) {
    scale = recipe.targetHeightM / sy
  } else if (recipe.maxDimensionM) {
    scale = recipe.maxDimensionM / Math.max(sx, sy, sz)
  }

  const cx = (rawBox.min[0] + rawBox.max[0]) / 2
  const cy = (rawBox.min[1] + rawBox.max[1]) / 2
  const cz = (rawBox.min[2] + rawBox.max[2]) / 2

  let ox = cx
  let oy = cy
  let oz = cz
  if (recipe.originMode === 'din-back-center') {
    ox = cx
    oy = cy
    oz = rawBox.min[2]
  } else if (recipe.originMode === 'bottom-center') {
    ox = cx
    oy = rawBox.min[1]
    oz = cz
  }

  // 3. Apply translation + scale (uniform or explicit postScaleAxis) into positions
  const axisScale: readonly [number, number, number] = recipe.postScaleAxis ?? [1, 1, 1]
  const sxOut = scale * axisScale[0]
  const syOut = scale * axisScale[1]
  const szOut = scale * axisScale[2]
  visitedPos.clear()
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const posAcc = prim.getAttribute('POSITION')
      if (posAcc && !visitedPos.has(posAcc)) {
        visitedPos.add(posAcc)
        const arr = posAcc.getArray() as Float32Array
        for (let i = 0; i < arr.length; i += 3) {
          arr[i] = (arr[i]! - ox) * sxOut
          arr[i + 1] = (arr[i + 1]! - oy) * syOut
          arr[i + 2] = (arr[i + 2]! - oz) * szOut
        }
        posAcc.setArray(arr)
      }
      if (recipe.postScaleAxis) {
        const normAcc = prim.getAttribute('NORMAL')
        if (normAcc) {
          const arr = normAcc.getArray() as Float32Array
          for (let i = 0; i < arr.length; i += 3) {
            const nx = arr[i]! / axisScale[0]
            const ny = arr[i + 1]! / axisScale[1]
            const nz = arr[i + 2]! / axisScale[2]
            const len = Math.hypot(nx, ny, nz) || 1
            arr[i] = nx / len
            arr[i + 1] = ny / len
            arr[i + 2] = nz / len
          }
          normAcc.setArray(arr)
        }
      }
    }
  }

  return computeDocBounds(doc)
}

function separateGripperJaws(doc: Document): void {
  const scene = doc.getRoot().listScenes()[0]!
  const tool = scene.listChildren().find((node) => node.getName().startsWith('Axis_6_tool_roll_and_gripper'))
  const primitive = tool?.getMesh()?.listPrimitives()[0]
  const indices = primitive?.getIndices()?.getArray()
  if (!primitive || !indices || !tool) throw new Error('Missing indexed Axis 6 gripper CAD')
  for (const attribute of ['POSITION', 'NORMAL']) {
    const accessor = primitive.getAttribute(attribute)!
    const coords = accessor.getArray() as Float32Array
    for (let offset = 0; offset < coords.length; offset += 3) {
      const [forward, lateral, up] = [coords[offset]!, coords[offset + 1]!, coords[offset + 2]!]
      coords[offset] = lateral + (attribute === 'POSITION' ? 0.15 : 0)
      coords[offset + 1] = -0.6 * forward + 0.8 * up
      coords[offset + 2] = 0.8 * forward + 0.6 * up
    }
    accessor.setArray(coords)
  }
  const position = primitive.getAttribute('POSITION')!
  const groups: number[][] = [[], [], []]
  for (let offset = 0; offset < indices.length; offset += 3) {
    const triangle = [indices[offset]!, indices[offset + 1]!, indices[offset + 2]!]
    const points = triangle.map((index) => position.getElement(index, [0, 0, 0]))
    const finger = points.some((point) => point[1]! < 0.14)
    groups[finger ? (points[0]![0]! < 0 ? 1 : 2) : 0]!.push(...triangle)
  }
  const buffer = doc.getRoot().listBuffers()[0]!
  for (const [index, name] of ['GRIPPER_BODY', 'JAW_LEFT', 'JAW_RIGHT'].entries()) {
    const faces = groups[index]!
    if (!faces.length) throw new Error(`No CAD triangles for ${name}`)
    const part = doc.createPrimitive().setMaterial(primitive.getMaterial())
    for (const attribute of ['POSITION', 'NORMAL']) {
      const original = primitive.getAttribute(attribute)!
      const values = faces.flatMap((vertex) => original.getElement(vertex, [0, 0, 0]))
      part.setAttribute(attribute, doc.createAccessor().setType('VEC3').setBuffer(buffer).setArray(new Float32Array(values)))
    }
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(part)))
  }
  const originalMesh = tool.getMesh()!
  tool.dispose()
  originalMesh.dispose()
}

function pruneExcludedNodes(doc: Document, recipe: AssetRecipe): void {
  if (!recipe.excludeNodePattern) return
  const scene = doc.getRoot().listScenes()[0]
  if (!scene) return
  const toRemove: GltfNode[] = []
  for (const node of doc.getRoot().listNodes()) {
    const name = `${node.getName()} ${node.getMesh()?.getName() ?? ''}`
    if (recipe.excludeNodePattern.test(name)) {
      toRemove.push(node)
    }
  }
  for (const node of toRemove) {
    const parent = node.getParentNode()
    if (parent) parent.removeChild(node)
    else scene.removeChild(node)
    const mesh = node.getMesh()
    node.setMesh(null)
    node.dispose()
    if (mesh && mesh.listParents().length <= 1) {
      mesh.dispose()
    }
  }
}

/**
 * Widens the open-position cabin door leaves slightly inward toward the door opening center
 * so sliding `PIVOT__DOOR_LEFT / PIVOT__DOOR_RIGHT` inward closes the doorway flush with zero gap,
 * while sliding outward retracts both panels cleanly inside the cabin wall bounds.
 */
/**
 * Filters the combined aluminium frame mesh in `fixed-mount-scanner-over-a-conveyor` to retain
 * strictly the narrow overhead optical scanner portal arch (`|x| <= 0.08`) while dropping the
 * horizontal conveyor frame rails & legs so the portal straddles `conveyor-belt.glb` cleanly.
 */
function trimOpticalScannerConveyorGeometry(doc: Document, recipe: AssetRecipe): void {
  if (recipe.outputStem !== 'optical-scanner') return
  for (const node of doc.getRoot().listNodes()) {
    if (!/aluminium frames/i.test(node.getName())) continue
    const mesh = node.getMesh()
    if (!mesh) continue
    for (const prim of mesh.listPrimitives()) {
      const posAcc = prim.getAttribute('POSITION')
      if (!posAcc) continue
      const pos = posAcc.getArray() as Float32Array
      const indAcc = prim.getIndices()
      const rawInd = indAcc
        ? Array.from(indAcc.getArray() as ArrayLike<number>)
        : Array.from({ length: Math.floor(pos.length / 3) }, (_, i) => i)
      const kept: number[] = []
      for (let t = 0; t + 2 < rawInd.length; t += 3) {
        const i0 = rawInd[t]!
        const i1 = rawInd[t + 1]!
        const i2 = rawInd[t + 2]!
        const maxAbsX = Math.max(
          Math.abs(pos[i0 * 3]!),
          Math.abs(pos[i1 * 3]!),
          Math.abs(pos[i2 * 3]!),
        )
        if (maxAbsX <= 0.085) {
          kept.push(i0, i1, i2)
        }
      }
      if (kept.length >= 3) {
        if (indAcc) {
          indAcc.setArray(new Uint32Array(kept))
        } else {
          const buf = doc.getRoot().listBuffers()[0] ?? doc.createBuffer()
          const newInd = doc.createAccessor('optical_arch_indices').setArray(new Uint32Array(kept)).setBuffer(buf)
          prim.setIndices(newInd)
        }
      }
    }
  }
}

/**
 * Re-centers `robot-arm-6axis.glb` strictly on its bolted `Base` pedestal center `(x=0, z=0)`
 * so yaw rotation never swings the pedestal off-center across the worktable.
 */
function centerRobotArmOnPedestal(doc: Document, recipe: AssetRecipe): BBox3 | null {
  if (recipe.outputStem !== 'robot-arm-6axis') return null
  const baseBox = computeNamedSubpartBounds(doc, /^base\b/i)
  if (!baseBox) return null
  const shiftX = (baseBox.min[0] + baseBox.max[0]) / 2
  const shiftZ = (baseBox.min[2] + baseBox.max[2]) / 2
  const shiftY = baseBox.min[1]
  const visitedPos = new Set<unknown>()
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const posAcc = prim.getAttribute('POSITION')
      if (!posAcc || visitedPos.has(posAcc)) continue
      visitedPos.add(posAcc)
      const arr = posAcc.getArray() as Float32Array
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = arr[i]! - shiftX
        arr[i + 1] = arr[i + 1]! - shiftY
        arr[i + 2] = arr[i + 2]! - shiftZ
      }
      posAcc.setArray(arr)
    }
  }
  return computeDocBounds(doc)
}

function shiftNodeVerticesInPlace(node: GltfNode, dx: number, dy: number, dz: number): void {
  const mesh = node.getMesh()
  if (!mesh) return
  const visited = new Set<unknown>()
  for (const prim of mesh.listPrimitives()) {
    const posAcc = prim.getAttribute('POSITION')
    if (!posAcc || visited.has(posAcc)) continue
    visited.add(posAcc)
    const arr = posAcc.getArray() as Float32Array
    for (let i = 0; i < arr.length; i += 3) {
      arr[i] = arr[i]! + dx
      arr[i + 1] = arr[i + 1]! + dy
      arr[i + 2] = arr[i + 2]! + dz
    }
    posAcc.setArray(arr)
  }
}

function prepareElevatorCabinDoorPanels(doc: Document, recipe: AssetRecipe): void {
  if (recipe.outputStem !== 'elevator-cabin') return
  for (const node of doc.getRoot().listNodes()) {
    const name = node.getName()
    if (name !== 'Open_door_-1' && name !== 'Open_door_1') continue
    const mesh = node.getMesh()
    if (!mesh) continue
    let minX = Infinity
    let maxX = -Infinity
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      if (!pos) continue
      const arr = pos.getArray() as Float32Array
      for (let i = 0; i < arr.length; i += 3) {
        if (arr[i]! < minX) minX = arr[i]!
        if (arr[i]! > maxX) maxX = arr[i]!
      }
    }
    if (!Number.isFinite(minX) || !Number.isFinite(maxX)) continue
    // Anchor outer edge (`minX` for left door, `maxX` for right door) and widen inner edge by 1.48x
    // so each panel covers half the doorway cleanly when closed.
    const anchorX = name === 'Open_door_-1' ? minX : maxX
    const factor = 1.48
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      if (!pos) continue
      const arr = pos.getArray() as Float32Array
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = anchorX + (arr[i]! - anchorX) * factor
      }
      pos.setArray(arr)
    }
  }
}

function resolveAuthoritativeTerminalIds(recipe: AssetRecipe): string[] {
  if (recipe.pediaId) {
    const entry = getDevicePediaById(recipe.pediaId)
    if (entry) {
      if (entry.modelVariants && entry.modelVariants.length > 0 && recipe.engineSpec) {
        return listDeviceTerminalIds(recipe.engineSpec)
      }
      return entry.terminals.map((t) => t.terminalId)
    }
  }
  if (recipe.engineSpec) {
    return listDeviceTerminalIds(recipe.engineSpec)
  }
  return []
}

function computeNamedSubpartBounds(doc: Document, pattern: RegExp): BBox3 | null {
  const bMin: [number, number, number] = [Infinity, Infinity, Infinity]
  const bMax: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  let found = false
  for (const node of doc.getRoot().listNodes()) {
    const nm = `${node.getName()} ${node.getMesh()?.getName() ?? ''}`
    if (!pattern.test(nm)) continue
    const mesh = node.getMesh()
    if (!mesh) continue
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      if (!pos) continue
      const arr = pos.getArray() as Float32Array
      for (let i = 0; i < arr.length; i += 3) {
        const vx = arr[i]!
        const vy = arr[i + 1]!
        const vz = arr[i + 2]!
        if (vx < bMin[0]) bMin[0] = vx
        if (vy < bMin[1]) bMin[1] = vy
        if (vz < bMin[2]) bMin[2] = vz
        if (vx > bMax[0]) bMax[0] = vx
        if (vy > bMax[1]) bMax[1] = vy
        if (vz > bMax[2]) bMax[2] = vz
        found = true
      }
    }
  }
  return found ? { min: bMin, max: bMax } : null
}

interface MotorCadBoxAnchors {
  readonly morsettieraBox: BBox3 | null
  readonly cableGlandBox: BBox3 | null
}

function placeTerminalAnchors(
  doc: Document,
  scene: ReturnType<Document['getRoot']>['listScenes'] extends () => (infer S)[] ? S : never,
  bounds: BBox3,
  terminalIds: readonly string[],
  recipe: AssetRecipe,
  motorCadBoxes?: MotorCadBoxAnchors,
): void {
  const width = Math.max(0.01, bounds.max[0] - bounds.min[0])
  const height = Math.max(0.01, bounds.max[1] - bounds.min[1])
  const depth = Math.max(0.01, bounds.max[2] - bounds.min[2])

  if (recipe.outputStem === 'motor-3ph') {
    // Use pre-quantization real CAD ceramic terminal block (`Morsettiera`) & M25 gland (`PRESSACAVO M25`)
    // bounds in normalized local space (`rotY90` + `originMode: bottom-center`):
    // long 3-post axis runs along Z (becomes world +X when motor is rotated +90 deg on bench),
    // 2-row axis runs along X (local -X becomes world +Z front row U1/V1/W1; +X becomes world -Z rear row W2/U2/V2).
    const mBox = motorCadBoxes?.morsettieraBox ?? null
    const gBox = motorCadBoxes?.cableGlandBox ?? null

    let postTopY: number
    let xFront: number
    let xRear: number
    let zLeft: number
    let zMid: number
    let zRight: number

    if (mBox) {
      const mSpanX = mBox.max[0] - mBox.min[0]
      const mSpanZ = mBox.max[2] - mBox.min[2]
      // Sit right atop the 6 real porcelain terminal studs inside the open terminal box cavity
      postTopY = mBox.max[1] + 0.0018
      xFront = mBox.min[0] + mSpanX * 0.27
      xRear = mBox.max[0] - mSpanX * 0.27
      zLeft = mBox.min[2] + mSpanZ * 0.20
      zMid = (mBox.min[2] + mBox.max[2]) * 0.5
      zRight = mBox.max[2] - mSpanZ * 0.20
    } else {
      postTopY = bounds.max[1] - height * 0.14
      xFront = -0.008
      xRear = 0.008
      zLeft = -0.015
      zMid = 0
      zRight = 0.015
    }

    const coords: Record<string, [number, number, number]> = {
      U1: [xFront, postTopY, zLeft],
      V1: [xFront, postTopY, zMid],
      W1: [xFront, postTopY, zRight],
      W2: [xRear, postTopY, zLeft],
      U2: [xRear, postTopY, zMid],
      V2: [xRear, postTopY, zRight],
    }
    for (const id of terminalIds) {
      const p = coords[id] ?? [xFront, postTopY, zMid]
      scene.addChild(doc.createNode(`TERM__${id}`).setTranslation(p))
    }

    // Attach M25 cable gland entry anchor (`ANCHOR__CABLE_GLAND`) at the outer mouth of `PRESSACAVO M25`
    if (gBox) {
      scene.addChild(
        doc
          .createNode('ANCHOR__CABLE_GLAND')
          .setTranslation([
            (gBox.min[0] + gBox.max[0]) * 0.5,
            (gBox.min[1] + gBox.max[1]) * 0.5,
            gBox.min[2],
          ]),
      )
    }
    return
  }

  // B80C5000 single-phase inline 4-pin silicon bridge rectifier: align TERM__* directly onto the 4 bottom metallic leads
  if (recipe.outputStem === 'rectifier-vc') {
    const cx = (bounds.min[0] + bounds.max[0]) / 2
    const pinY = bounds.min[1] + height * 0.08
    const pinZ = bounds.max[2] - depth * 0.32
    const pinCoords: Record<string, [number, number, number]> = {
      DC_NEG: [cx - width * 0.415, pinY, pinZ],
      AC1: [cx - width * 0.138, pinY, pinZ],
      AC2: [cx + width * 0.138, pinY, pinZ],
      DC_POS: [cx + width * 0.415, pinY, pinZ],
    }
    for (const id of terminalIds) {
      const p = pinCoords[id] ?? [cx, pinY, pinZ]
      scene.addChild(doc.createNode(`TERM__${id}`).setTranslation(p))
    }
    return
  }

  // ETI EFD10 / EFH10 10x38mm fuse disconnectors: align TERM__* flush with the real recessed
  // pole screw decks (raw z=37.0mm on 64.4mm depth) at exact 17.5mm-module pole centers.
  if (recipe.outputStem === 'fuse-rt18' || recipe.outputStem === 'fuse-rt18-1p') {
    const cx = (bounds.min[0] + bounds.max[0]) / 2
    const topY = bounds.max[1] - height * 0.0965
    const bottomY = bounds.min[1] + height * 0.1193
    const termZ = bounds.min[2] + depth * 0.652
    const polePitch = width / 3
    const coords: Record<string, [number, number, number]> =
      recipe.outputStem === 'fuse-rt18-1p'
        ? {
            '1': [cx, topY, termZ],
            '2': [cx, bottomY, termZ],
          }
        : {
            L1: [cx - polePitch, topY, termZ],
            L2: [cx, topY, termZ],
            L3: [cx + polePitch, topY, termZ],
            T1: [cx - polePitch, bottomY, termZ],
            T2: [cx, bottomY, termZ],
            T3: [cx + polePitch, bottomY, termZ],
          }
    for (const id of terminalIds) {
      const p = coords[id]
      if (p) {
        scene.addChild(doc.createNode(`TERM__${id}`).setTranslation(p))
      }
    }
    return
  }

  // Split terminals cleanly into top (line/input) and bottom (load/output) rows
  const topIds: string[] = []
  const bottomIds: string[] = []
  terminalIds.forEach((id, idx) => {
    const upper = id.toUpperCase()
    const isTop =
      /^L\d*$/.test(upper) ||
      /^[RST]$/.test(upper) ||
      ['1', '3', '5', '13', '21', '31', '43', '55', '67', '95', '97', 'A1', 'P1', 'P2', 'AC1', 'AC2', 'X1'].includes(
        upper,
      )
    const isBottom =
      /^T\d*$/.test(upper) ||
      /^[UVW]$/.test(upper) ||
      [
        '2',
        '4',
        '6',
        '14',
        '22',
        '32',
        '44',
        '56',
        '68',
        '96',
        '98',
        'A2',
        'S1',
        'S2',
        'DC_POS',
        'DC_NEG',
        'X2',
        'N',
        'PE',
        'STF',
        'STR',
        'RH',
        'RM',
        'RL',
        'SD',
        'AI_10V',
      ].includes(upper)
    if (isTop && !isBottom) topIds.push(id)
    else if (isBottom && !isTop) bottomIds.push(id)
    else if (idx % 2 === 0) topIds.push(id)
    else bottomIds.push(id)
  })

  const usableW = width * 0.78
  const frontZ = bounds.max[2] - depth * 0.16
  const topY = bounds.max[1] - height * 0.11
  const bottomY = bounds.min[1] + height * 0.11

  const placeRow = (ids: readonly string[], y: number): void => {
    const n = ids.length
    if (n === 0) return
    // If many terminals (e.g., contactor 16 terminals = 8 top + 8 bottom), stagger into 2 tiers
    const perTier = n > 6 ? Math.ceil(n / 2) : n
    ids.forEach((id, idx) => {
      const tier = Math.floor(idx / perTier)
      const col = idx % perTier
      const tierCount = Math.min(perTier, n - tier * perTier)
      const t = tierCount === 1 ? 0.5 : col / (tierCount - 1)
      const x = (bounds.min[0] + bounds.max[0]) / 2 + (t - 0.5) * usableW
      const yOffset = tier === 0 ? 0 : (y > 0 ? -1 : 1) * height * 0.09
      const zOffset = tier === 0 ? 0 : depth * 0.08
      scene.addChild(doc.createNode(`TERM__${id}`).setTranslation([x, y + yOffset, frontZ + zOffset]))
    })
  }

  placeRow(topIds, topY)
  placeRow(bottomIds, bottomY)
}

function classifyMotorPartBucket(name: string, centroid: [number, number, number], bounds: BBox3): number {
  const lower = name.toLowerCase()
  const yNorm = (centroid[1] - bounds.min[1]) / Math.max(1e-6, bounds.max[1] - bounds.min[1])
  const zNorm = (centroid[2] - bounds.min[2]) / Math.max(1e-6, bounds.max[2] - bounds.min[2])

  // Bucket 3: Top terminal box (Morsettiera, Coperchio, Guarnizione scatola, Pressacavo, Tappo)
  if (
    /morsett|coperchio|scatola|pressacavo|tappo/.test(lower) ||
    yNorm > 0.78
  ) {
    return 3
  }
  // Bucket 1: Rotor shaft & front drive-end shield (Albero, parallel key, Scudo anteriore)
  if (/albero|parallel|anteriore/.test(lower) || zNorm > 0.66) {
    return 1
  }
  // Bucket 2: Rear fan cowl & rear mounting screws (Copriventola, posteriore, M4 screw)
  if (/copriventola|posteriore|pan head/.test(lower) || zNorm < 0.32) {
    return 2
  }
  // Bucket 0: Finned stator housing, nameplate & tie-rods (Carcassa, Targhetta, Tirante)
  return 0
}

function classifyVfdPartBucket(
  name: string,
  centroid: [number, number, number],
  bounds: BBox3,
): number {
  const match = /^step_part_(\d+)$/i.exec(name.trim())
  if (match) {
    const idx = Number(match[1])
    // Lenze SMVector Frame G1 STEP assembly sub-parts:
    // - step_part_10 (rear finned heatsink) & step_part_1 (rear shroud plate) -> Bucket 0
    if (idx === 10 || idx === 1) return 0
    // - step_part_8 (main Lenze blue enclosure body) -> Bucket 1
    if (idx === 8) return 1
    // - step_part_0, 2, 3..7, 9 (lower hinged terminal guard & wiring conduit bay) -> Bucket 2
    if (idx === 0 || idx === 2 || (idx >= 3 && idx <= 7) || idx === 9) return 2
    // - step_part_11..48 (front keypad membrane, LED display surround & EPM fascia) -> Bucket 3
    if (idx >= 11) return 3
  }
  const zNorm = (centroid[2] - bounds.min[2]) / Math.max(1e-6, bounds.max[2] - bounds.min[2])
  const yNorm = (centroid[1] - bounds.min[1]) / Math.max(1e-6, bounds.max[1] - bounds.min[1])
  if (zNorm < 0.3) return 0
  if (zNorm > 0.82) return 3
  if (yNorm < 0.35) return 2
  return 1
}

function classifyNamedCadBucket(
  strategy: AssetRecipe['explosionStrategy'],
  name: string,
  centroid: [number, number, number],
  bounds: BBox3,
  partCount: number,
): number | null {
  const lower = name.toLowerCase()
  const zNorm = (centroid[2] - bounds.min[2]) / Math.max(1e-6, bounds.max[2] - bounds.min[2])
  const yNorm = (centroid[1] - bounds.min[1]) / Math.max(1e-6, bounds.max[1] - bounds.min[1])

  if (strategy === 'motor-cad-named' && partCount === 4) {
    return classifyMotorPartBucket(name, centroid, bounds)
  }
  if (strategy === 'vfd-cad-named' && partCount === 4) {
    return classifyVfdPartBucket(name, centroid, bounds)
  }
  if (strategy === 'plc-s7-cad-named' && partCount === 3) {
    if (lower.includes('cover_')) return 2
    if (lower.includes('connector1_') || (zNorm >= 0.44 && zNorm <= 0.72)) return 1
    if (lower.includes('box') || zNorm < 0.44) return 0
    return 2
  }
  if (strategy === 'plc-fx-cad-named' && partCount === 3) {
    if (lower.includes('slider_') || lower.includes('hook_') || lower.includes('cover_a8')) return 0
    if (lower.includes('cover_') || lower.includes('cap-')) return 2
    return 1
  }
  if (strategy === 'hmi-cad-named' && partCount === 3) {
    if (lower.includes('cover_')) return 0
    if (lower.includes('plate_') || lower.includes('screw_')) return 1
    return 2
  }
  if (strategy === 'relay-ka-cad-named' && partCount === 4) {
    if (name === 'TMP_DWG_58') return 3
    if (name.startsWith('TMP_DWG_59')) return 2
    const m = /^TMP_DWG_(\d+)/.exec(name)
    if (m) {
      const idx = Number(m[1])
      if (idx <= 51) return 0
      if (idx <= 54) return 1
      return 2
    }
    return zNorm > 0.65 ? 3 : zNorm < 0.35 ? 0 : 1
  }
  if (strategy === 'fuse-cad-named' && (partCount === 3 || partCount === 4)) {
    // ETI EFD10 3P + CH 10x38 gG STEP CAD real sub-assemblies:
    //   0: insulated fuse-holder housings (`EFD10_1P_*`), front logo letters (`LOGO_*`), rear DIN clips (`DI_*`)
    //   1: 6 copper terminal cage clamps / conductive brackets (`CONTACT*`)
    //   2: 6 terminal clamping screws (`SCREW*`, `PRT0006*`)
    //   3: 3× OEM ETI CH 10x38 gG cylindrical ceramic fuse-links (`FUSE_LINK_P*`)
    if (partCount === 4 && lower.includes('fuse_link')) return 3
    if (lower.includes('screw') || lower.includes('prt0006')) return 2
    if (lower.includes('contact')) return 1
    return 0
  }
  if (strategy === 'cylinder-cad-named' && partCount === 4) {
    if (lower.includes('rear_')) return 0
    if (lower.includes('barrel')) return 1
    if (lower.includes('piston') || lower.includes('rod_nut')) return 2
    if (lower.includes('front_') || lower.includes('wiper')) return 3
    return zNorm < 0.22 ? 0 : zNorm > 0.78 ? 2 : 1
  }
  if (strategy === 'stepper-cad-named' && partCount === 3) {
    if (lower.includes('rotor')) return 2
    if (lower.includes('rear') || lower.includes('conector') || lower.includes('pin')) return 0
    return 1
  }
  if (strategy === 'level-float-cad-named' && partCount === 3) {
    // FLS-VL-400: step_part_5 = 316L magnetic float bob; step_part_0/1/3 = bottom stop clip/collar; step_part_2/4 = stem & twin lead wires
    if (lower.includes('step_part_5')) return 1
    if (lower.includes('step_part_2') || lower.includes('step_part_4')) return 2
    if (lower.includes('step_part_0') || lower.includes('step_part_1') || lower.includes('step_part_3')) return 0
    return yNorm > 0.55 ? 2 : yNorm < 0.25 ? 0 : 1
  }
  if (strategy === 'motor-brake-cad-named' && partCount === 4) {
    if (lower.includes('fan cover')) return 3
    if (lower.includes('fan') || lower.includes('non-drive') || lower.includes('shield bolts')) return 2
    if (lower.includes('output ') || lower.includes('drive end shield')) return 1
    return 0
  }
  if (strategy === 'motor-dc-cad-named' && partCount === 3) {
    if (lower.includes('output') || lower.includes('housing foot') || lower.includes('stage bolts')) return 2
    if (lower.includes('stage ') || lower.includes('adapter') || lower.includes('flange') || lower.includes('drive end')) return 1
    return 0
  }
  if (strategy === 'meter-clamp-cad-named' && partCount === 3) {
    if (lower.includes('display') || lower.includes('rotary') || lower.includes('push button')) return 2
    if (lower.includes('jaw opening') || lower.includes('socket')) return 1
    return 0
  }
  if (strategy === 'meter-dmm-cad-named' && partCount === 3) {
    if (lower.includes('display') || lower.includes('screen') || lower.includes('rotary') || lower.includes('control') || lower.includes('button')) return 2
    if (lower.includes('front') || lower.includes('socket')) return 1
    return 0
  }
  if (strategy === 'beacon-cad-named' && partCount === 3) {
    if (name === 'step_part_9' || name === 'step_part_0' || name === 'step_part_8' || name === 'step_part_10') return 2
    if (name === 'step_part_1' || name === 'step_part_2' || name === 'step_part_4' || name === 'step_part_7') return 1
    if (name === 'step_part_3' || name === 'step_part_5' || name === 'step_part_6' || name === 'step_part_11') return 0
    return yNorm < 0.35 ? 0 : yNorm > 0.72 ? 2 : 1
  }
  return null
}

function attachExplosionAndPivotHierarchy(
  doc: Document,
  recipe: AssetRecipe,
  mode: AssetValidationMode,
  bounds: BBox3,
): void {
  const scene = doc.getRoot().listScenes()[0]!
  const pediaEntry = recipe.pediaId ? getDevicePediaById(recipe.pediaId) : undefined
  const explosionParts: readonly DeviceExplosionPartMeta[] =
    mode === 'pedia' && pediaEntry?.supportsExplosion ? pediaEntry.explosionParts : []

  const strategyAxis: 0 | 1 | 2 =
    recipe.explosionStrategy === 'horizontal-x'
      ? 0
      : recipe.explosionStrategy === 'vertical-y'
        ? 1
        : 2
  if (explosionParts.length > 0) {
    ensureMinimumSubpartNodes(doc, scene, explosionParts.length, strategyAxis)
  }

  const meshNodes = scene.listChildren().filter((n) => n.getMesh() !== null)

  // Helper to get centroid of each mesh node
  const nodeInfos = meshNodes.map((node) => {
    const b = computeMeshBounds(node.getMesh()!)
    const center: [number, number, number] = [
      (b.min[0] + b.max[0]) / 2,
      (b.min[1] + b.max[1]) / 2,
      (b.min[2] + b.max[2]) / 2,
    ]
    return { node, name: node.getName(), center }
  })

  const pivotNode = recipe.pivotName ? doc.createNode(recipe.pivotName) : null
  const extraPivotNode = recipe.extraPivotName ? doc.createNode(recipe.extraPivotName) : null

  if (explosionParts.length > 0 && nodeInfos.length >= explosionParts.length) {
    const partCount = explosionParts.length
    const buckets: (typeof nodeInfos)[] = Array.from({ length: partCount }, () => [])

    const usesNamedClassifier =
      recipe.explosionStrategy !== undefined &&
      recipe.explosionStrategy !== 'depth-z' &&
      recipe.explosionStrategy !== 'vertical-y' &&
      recipe.explosionStrategy !== 'horizontal-x'

    if (usesNamedClassifier) {
      for (const info of nodeInfos) {
        const bIdx =
          classifyNamedCadBucket(
            recipe.explosionStrategy,
            info.name,
            info.center,
            bounds,
            partCount,
          ) ?? 0
        buckets[Math.min(partCount - 1, Math.max(0, bIdx))]!.push(info)
      }
    } else {
      // Sort genuine CAD sub-parts along X (left -> right), Y (bottom -> top), or Z (back -> front)
      const sorted = [...nodeInfos].sort((a, b) => a.center[strategyAxis]! - b.center[strategyAxis]!)
      sorted.forEach((info, i) => {
        const bIdx = Math.min(partCount - 1, Math.floor((i * partCount) / sorted.length))
        buckets[bIdx]!.push(info)
      })
    }

    // Guarantee every PART__L* bucket holds >= 1 real CAD sub-part
    for (let b = 0; b < partCount; b++) {
      if (buckets[b]!.length === 0) {
        let donorIdx = 0
        for (let d = 1; d < partCount; d++) {
          if (buckets[d]!.length > buckets[donorIdx]!.length) donorIdx = d
        }
        if (buckets[donorIdx]!.length > 1) {
          buckets[b]!.push(buckets[donorIdx]!.pop()!)
        }
      }
    }

    for (let b = 0; b < partCount; b++) {
      const partMeta = explosionParts[b]!
      const partGroup = doc.createNode(partMeta.nodeName)
      scene.addChild(partGroup)

      for (const info of buckets[b]!) {
        scene.removeChild(info.node)
        const lower = info.name.toLowerCase()

        if (recipe.outputStem === 'motor-3ph') {
          if (pivotNode && /albero|parallel/.test(lower)) {
            if (!pivotNode.getParentNode()) partGroup.addChild(pivotNode)
            pivotNode.addChild(info.node)
            continue
          }
          if (extraPivotNode && /coperchio scatola|guarnizione scatola-coperchio/.test(lower)) {
            if (!extraPivotNode.getParentNode()) partGroup.addChild(extraPivotNode)
            extraPivotNode.addChild(info.node)
            continue
          }
        }
        partGroup.addChild(info.node)
      }

      // Attach DIN/VFD device action pivot strictly to its declared semantic part group
      const shouldMountPivotHere = recipe.pivotTargetPartNodeName
        ? partMeta.nodeName === recipe.pivotTargetPartNodeName
        : b === Math.min(partCount - 1, 2)
      if (pivotNode && recipe.outputStem !== 'motor-3ph' && shouldMountPivotHere) {
        if (!pivotNode.getParentNode()) {
          // Reparent existing children of this part group under pivotNode so action moves real CAD parts
          const children = [...partGroup.listChildren()]
          partGroup.addChild(pivotNode)
          for (const c of children) {
            partGroup.removeChild(c)
            pivotNode.addChild(c)
          }
        }
      }
    }
  } else {
    // Cabinet mode or non-explodable integrated pedia asset (e.g. terminal-block-xt)
    if (pivotNode && recipe.outputStem === 'motor-3ph') {
      const rotorParts = nodeInfos.filter((i) => /albero|parallel/i.test(i.name))
      const coverParts = nodeInfos.filter((i) => /coperchio scatola|guarnizione scatola-coperchio/i.test(i.name))
      if (rotorParts.length > 0) {
        scene.addChild(pivotNode)
        for (const r of rotorParts) {
          scene.removeChild(r.node)
          pivotNode.addChild(r.node)
        }
      }
      if (extraPivotNode && coverParts.length > 0) {
        scene.addChild(extraPivotNode)
        for (const c of coverParts) {
          scene.removeChild(c.node)
          extraPivotNode.addChild(c.node)
        }
      }
    } else if (pivotNode && recipe.outputStem === 'elevator-cabin') {
      const leftDoorParts = nodeInfos.filter((i) => i.name === 'Open_door_-1')
      const rightDoorParts = nodeInfos.filter((i) => i.name === 'Open_door_1')
      if (leftDoorParts.length > 0) {
        scene.addChild(pivotNode)
        for (const p of leftDoorParts) {
          scene.removeChild(p.node)
          pivotNode.addChild(p.node)
        }
      }
      if (extraPivotNode && rightDoorParts.length > 0) {
        scene.addChild(extraPivotNode)
        for (const p of rightDoorParts) {
          scene.removeChild(p.node)
          extraPivotNode.addChild(p.node)
        }
      }
    } else if (pivotNode && recipe.outputStem === 'robot-arm-6axis') {
      // Base stays bolted at scene root (x=0, y=0, z=0); PIVOT__TURRET yaws strictly on pedestal axis;
      // PIVOT__SHOULDER pitches Lower Arm + Forearm + Wrist around the real shoulder hinge pin.
      const turretParts = nodeInfos.filter((i) => /^turret\b/i.test(i.name))
      const armChainParts = nodeInfos.filter((i) => /^(lower arm|forearm|wrist)\b/i.test(i.name))
      const lowerArmInfo = nodeInfos.find((i) => /^lower arm\b/i.test(i.name))
      const flangeInfo = nodeInfos.find((i) => /^wrist\b/i.test(i.name) && /flange/i.test(i.name))
      scene.addChild(pivotNode)
      for (const tp of turretParts) {
        scene.removeChild(tp.node)
        pivotNode.addChild(tp.node)
      }
      if (extraPivotNode && armChainParts.length > 0) {
        const lowerBox = lowerArmInfo ? computeMeshBounds(lowerArmInfo.node.getMesh()!) : null
        const shoulderX = lowerBox ? (lowerBox.min[0] + lowerBox.max[0]) * 0.35 : 0
        const shoulderY = lowerBox ? lowerBox.min[1] + 0.025 : 0.165
        const shoulderZ = lowerBox ? (lowerBox.min[2] + lowerBox.max[2]) * 0.5 : 0
        extraPivotNode.setTranslation([shoulderX, shoulderY, shoulderZ])
        pivotNode.addChild(extraPivotNode)
        for (const ap of armChainParts) {
          scene.removeChild(ap.node)
          shiftNodeVerticesInPlace(ap.node, -shoulderX, -shoulderY, -shoulderZ)
          extraPivotNode.addChild(ap.node)
        }
        if (flangeInfo) {
          const flangeBox = computeMeshBounds(flangeInfo.node.getMesh()!)
          const fx = (flangeBox.min[0] + flangeBox.max[0]) / 2
          const fy = flangeBox.min[1]
          const fz = (flangeBox.min[2] + flangeBox.max[2]) / 2
          extraPivotNode.addChild(doc.createNode('ANCHOR__TOOL_FLANGE').setTranslation([fx, fy, fz]))
        }
      }
    } else if (pivotNode && recipe.outputStem === 'surface-grinder') {
      // Group the abrasive grinding wheel disc and center spindle flange under PIVOT__WHEEL
      // centered precisely on the horizontal Z spindle shaft so rotation.z spins cleanly.
      const wheelParts = nodeInfos.filter((i) => {
        const b = computeMeshBounds(i.node.getMesh()!)
        const dx = b.max[0] - b.min[0]
        const dy = b.max[1] - b.min[1]
        const dz = b.max[2] - b.min[2]
        return (
          i.center[0] >= -0.015 &&
          i.center[0] <= 0.012 &&
          i.center[1] >= 0.20 &&
          i.center[1] <= 0.24 &&
          i.center[2] >= 0.036 &&
          i.center[2] <= 0.045 &&
          dx >= 0.03 &&
          dx <= 0.10 &&
          dy >= 0.03 &&
          dy <= 0.10 &&
          dz <= 0.012
        )
      })
      if (wheelParts.length > 0) {
        const outer = wheelParts.reduce((a, b) => {
          const ba = computeMeshBounds(a.node.getMesh()!)
          const bb = computeMeshBounds(b.node.getMesh()!)
          return ba.max[0] - ba.min[0] >= bb.max[0] - bb.min[0] ? a : b
        })
        const [wx, wy, wz] = outer.center
        pivotNode.setTranslation([wx, wy, wz])
        scene.addChild(pivotNode)
        for (const wp of wheelParts) {
          scene.removeChild(wp.node)
          shiftNodeVerticesInPlace(wp.node, -wx, -wy, -wz)
          pivotNode.addChild(wp.node)
        }
      } else {
        scene.addChild(pivotNode)
      }
    } else if (pivotNode && recipe.explosionStrategy === 'vfd-cad-named' && nodeInfos.length > 1) {
      const keypadParts = nodeInfos.filter((i) => classifyVfdPartBucket(i.name, i.center, bounds) === 3)
      if (keypadParts.length > 0) {
        scene.addChild(pivotNode)
        for (const kp of keypadParts) {
          scene.removeChild(kp.node)
          pivotNode.addChild(kp.node)
        }
      }
    } else if (pivotNode && nodeInfos.length >= 1) {
      // Wrap the front-most real CAD sub-part (or single-solid actuator body) inside PIVOT__*
      const sortedByZ = [...nodeInfos].sort((a, b) => b.center[2] - a.center[2])
      const frontPart = sortedByZ[0]!
      scene.removeChild(frontPart.node)
      pivotNode.addChild(frontPart.node)
      scene.addChild(pivotNode)
    } else if (pivotNode) {
      scene.addChild(pivotNode)
    }
  }

  // Ensure pivots exist in scene even if heuristic found no match
  if (pivotNode && !pivotNode.getParentNode() && !scene.listChildren().includes(pivotNode)) {
    scene.addChild(pivotNode)
  }
  if (
    extraPivotNode &&
    !extraPivotNode.getParentNode() &&
    !scene.listChildren().includes(extraPivotNode)
  ) {
    scene.addChild(extraPivotNode)
  }
}

function attachMountAndEmitterAnchors(
  doc: Document,
  recipe: AssetRecipe,
  bounds: BBox3,
): void {
  const scene = doc.getRoot().listScenes()[0]!

  // Attach DIN35 rear rail clip anchor
  if (recipe.dinMounted) {
    scene.addChild(
      doc
        .createNode('MOUNT__DIN35')
        .setTranslation([
          (bounds.min[0] + bounds.max[0]) / 2,
          (bounds.min[1] + bounds.max[1]) / 2,
          bounds.min[2],
        ]),
    )
  }

  // Attach emissive status indicator anchor at the front indicator face
  if (recipe.emitterName) {
    const cx = (bounds.min[0] + bounds.max[0]) / 2
    const cy = bounds.max[1] - (bounds.max[1] - bounds.min[1]) * 0.25
    const cz = bounds.max[2] + 0.001
    scene.addChild(doc.createNode(recipe.emitterName).setTranslation([cx, cy, cz]))
  }
  if (recipe.outputStem === 'tool-voltage-pen') {
    const cx = (bounds.min[0] + bounds.max[0]) / 2
    const cy = (bounds.min[1] + bounds.max[1]) / 2
    scene.addChild(doc.createNode('TERM__TIP').setTranslation([cx, cy, bounds.min[2]]))
  }
}

function stripNormalsForWelding(doc: Document): void {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      prim.setAttribute('NORMAL', null)
    }
  }
}

/**
 * Spatial vertex-grid clustering decimation (last-resort CAD fillet/thread fallback)
 * that collapses triangles on a uniform voxel grid without ever replacing real CAD meshes
 * with synthetic geometry.
 */
function voxelClusterDecimate(doc: Document, gridStepM: number): void {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const posAcc = prim.getAttribute('POSITION')
      const indAcc = prim.getIndices()
      if (!posAcc || !indAcc) continue
      const pos = posAcc.getArray() as Float32Array
      const ind = indAcc.getArray()

      const cellMap = new Map<string, number>()
      const cellSums: number[] = []
      const cellCounts: number[] = []
      const vMap = new Uint32Array(pos.length / 3)

      for (let v = 0; v < pos.length / 3; v++) {
        const x = pos[v * 3]!
        const y = pos[v * 3 + 1]!
        const z = pos[v * 3 + 2]!
        const kx = Math.round(x / gridStepM)
        const ky = Math.round(y / gridStepM)
        const kz = Math.round(z / gridStepM)
        const key = `${kx},${ky},${kz}`
        let cid = cellMap.get(key)
        if (cid === undefined) {
          cid = cellCounts.length
          cellMap.set(key, cid)
          cellSums.push(x, y, z)
          cellCounts.push(1)
        } else {
          cellSums[cid * 3]! += x
          cellSums[cid * 3 + 1]! += y
          cellSums[cid * 3 + 2]! += z
          cellCounts[cid]! += 1
        }
        vMap[v] = cid
      }

      const newIndices: number[] = []
      for (let i = 0; i + 2 < ind.length; i += 3) {
        const a = vMap[ind[i]!]!
        const b = vMap[ind[i + 1]!]!
        const c = vMap[ind[i + 2]!]!
        if (a !== b && b !== c && c !== a) {
          newIndices.push(a, b, c)
        }
      }

      // Guard: never collapse a real part down to 0 triangles
      if (newIndices.length < 3) continue

      const newPos = new Float32Array(cellCounts.length * 3)
      for (let c = 0; c < cellCounts.length; c++) {
        const cnt = cellCounts[c]!
        newPos[c * 3] = cellSums[c * 3]! / cnt
        newPos[c * 3 + 1] = cellSums[c * 3 + 1]! / cnt
        newPos[c * 3 + 2] = cellSums[c * 3 + 2]! / cnt
      }

      posAcc.setArray(newPos)
      indAcc.setArray(new Uint32Array(newIndices))
      // Drop secondary per-vertex attributes whose counts no longer match clustered vertices
      for (const sem of prim.listSemantics()) {
        if (sem !== 'POSITION') {
          prim.setAttribute(sem, null)
        }
      }
    }
  }
}

/**
 * Computes crisp industrial crease-angle split normals (default 38°):
 * - Flat enclosure panels and 90° CAD edges split vertices cleanly for razor-sharp highlights;
 * - Smooth cylinders, shafts, button caps, and chamfers stay welded with area-weighted smooth normals.
 */
function computeCreaseAngleNormals(doc: Document, creaseAngleDeg = 38): void {
  const cosThreshold = Math.cos((creaseAngleDeg * Math.PI) / 180)
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer()

  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue
      const posAcc = prim.getAttribute('POSITION')
      if (!posAcc) continue
      const pos = posAcc.getArray() as Float32Array
      const vCount = Math.floor(pos.length / 3)
      if (vCount < 3) continue

      const indAcc = prim.getIndices()
      const rawInd: Uint32Array = indAcc
        ? Uint32Array.from(indAcc.getArray() as ArrayLike<number>)
        : Uint32Array.from({ length: vCount }, (_, i) => i)
      const triCount = Math.floor(rawInd.length / 3)
      if (triCount <= 0) continue

      const uvAcc = prim.getAttribute('TEXCOORD_0')
      const uvArr = uvAcc ? (uvAcc.getArray() as Float32Array) : null
      const colorAcc = prim.getAttribute('COLOR_0')
      const colorArr = colorAcc ? (colorAcc.getArray() as Float32Array) : null
      const colorElems = colorAcc ? colorAcc.getElementSize() : 0

      // 1. Precompute area-weighted face normals & unit face normals
      const faceWeighted = new Float32Array(triCount * 3)
      const faceUnit = new Float32Array(triCount * 3)
      const vertIncident: number[][] = Array.from({ length: vCount }, () => [])

      for (let t = 0; t < triCount; t++) {
        const i0 = rawInd[t * 3]!
        const i1 = rawInd[t * 3 + 1]!
        const i2 = rawInd[t * 3 + 2]!
        const ax = pos[i0 * 3]!, ay = pos[i0 * 3 + 1]!, az = pos[i0 * 3 + 2]!
        const e1x = pos[i1 * 3]! - ax, e1y = pos[i1 * 3 + 1]! - ay, e1z = pos[i1 * 3 + 2]! - az
        const e2x = pos[i2 * 3]! - ax, e2y = pos[i2 * 3 + 1]! - ay, e2z = pos[i2 * 3 + 2]! - az
        const nx = e1y * e2z - e1z * e2y
        const ny = e1z * e2x - e1x * e2z
        const nz = e1x * e2y - e1y * e2x
        const len = Math.hypot(nx, ny, nz)
        if (len > 1e-12) {
          faceWeighted[t * 3] = nx
          faceWeighted[t * 3 + 1] = ny
          faceWeighted[t * 3 + 2] = nz
          faceUnit[t * 3] = nx / len
          faceUnit[t * 3 + 1] = ny / len
          faceUnit[t * 3 + 2] = nz / len
        } else {
          faceUnit[t * 3 + 1] = 1
        }
        vertIncident[i0]!.push(t * 3)
        vertIncident[i1]!.push(t * 3 + 1)
        vertIncident[i2]!.push(t * 3 + 2)
      }

      // 2. Partition incident corners per vertex into smooth clusters within creaseAngleDeg
      const newPos: number[] = []
      const newNorm: number[] = []
      const newUv: number[] = []
      const newColor: number[] = []
      const newIndices = new Uint32Array(triCount * 3)

      for (let v = 0; v < vCount; v++) {
        const corners = vertIncident[v]!
        if (corners.length === 0) continue

        interface SmoothCluster {
          seedX: number
          seedY: number
          seedZ: number
          sumX: number
          sumY: number
          sumZ: number
          corners: number[]
        }
        const clusters: SmoothCluster[] = []

        for (const cornerIdx of corners) {
          const t = Math.floor(cornerIdx / 3)
          const ux = faceUnit[t * 3]!
          const uy = faceUnit[t * 3 + 1]!
          const uz = faceUnit[t * 3 + 2]!
          const wx = faceWeighted[t * 3]!
          const wy = faceWeighted[t * 3 + 1]!
          const wz = faceWeighted[t * 3 + 2]!

          let bestCluster: SmoothCluster | null = null
          let bestDot = cosThreshold
          for (const cl of clusters) {
            const seedDot = ux * cl.seedX + uy * cl.seedY + uz * cl.seedZ
            if (seedDot < cosThreshold) continue
            const clLen = Math.hypot(cl.sumX, cl.sumY, cl.sumZ) || 1
            const avgDot = (ux * cl.sumX + uy * cl.sumY + uz * cl.sumZ) / clLen
            if (avgDot >= bestDot) {
              bestDot = avgDot
              bestCluster = cl
            }
          }

          if (bestCluster) {
            bestCluster.sumX += wx
            bestCluster.sumY += wy
            bestCluster.sumZ += wz
            bestCluster.corners.push(cornerIdx)
          } else {
            clusters.push({
              seedX: ux,
              seedY: uy,
              seedZ: uz,
              sumX: wx,
              sumY: wy,
              sumZ: wz,
              corners: [cornerIdx],
            })
          }
        }

        const px = pos[v * 3]!, py = pos[v * 3 + 1]!, pz = pos[v * 3 + 2]!
        for (const cl of clusters) {
          const outVertIdx = newPos.length / 3
          newPos.push(px, py, pz)
          const len = Math.hypot(cl.sumX, cl.sumY, cl.sumZ)
          if (len > 1e-12) {
            newNorm.push(cl.sumX / len, cl.sumY / len, cl.sumZ / len)
          } else {
            newNorm.push(cl.seedX, cl.seedY, cl.seedZ)
          }
          if (uvArr) {
            newUv.push(uvArr[v * 2]!, uvArr[v * 2 + 1]!)
          }
          if (colorArr && colorElems > 0) {
            for (let k = 0; k < colorElems; k++) {
              newColor.push(colorArr[v * colorElems + k]!)
            }
          }
          for (const cIdx of cl.corners) {
            newIndices[cIdx] = outVertIdx
          }
        }
      }

      const outVertCount = newPos.length / 3
      prim.setAttribute(
        'POSITION',
        doc.createAccessor().setType('VEC3').setArray(new Float32Array(newPos)).setBuffer(buffer),
      )
      prim.setAttribute(
        'NORMAL',
        doc.createAccessor().setType('VEC3').setArray(new Float32Array(newNorm)).setBuffer(buffer),
      )
      if (uvArr) {
        prim.setAttribute(
          'TEXCOORD_0',
          doc.createAccessor().setType('VEC2').setArray(new Float32Array(newUv)).setBuffer(buffer),
        )
      }
      if (colorAcc && colorArr && colorElems > 0) {
        prim.setAttribute(
          'COLOR_0',
          doc
            .createAccessor()
            .setType(colorAcc.getType())
            .setNormalized(colorAcc.getNormalized())
            .setArray(new Float32Array(newColor))
            .setBuffer(buffer),
        )
      }
      // Remove any mismatched extra attributes (e.g. TANGENT) before compression
      for (const sem of prim.listSemantics()) {
        if (sem !== 'POSITION' && sem !== 'NORMAL' && sem !== 'TEXCOORD_0' && sem !== 'COLOR_0') {
          prim.setAttribute(sem, null)
        }
      }
      const idxArray =
        outVertCount < 65535 ? Uint16Array.from(newIndices) : newIndices
      prim.setIndices(
        doc.createAccessor().setType('SCALAR').setArray(idxArray).setBuffer(buffer),
      )
    }
  }
}

async function simplifyToBudget(
  doc: Document,
  targetTris: number,
  hardMaxTris: number,
  bounds: BBox3,
  mode: AssetValidationMode,
): Promise<number> {
  // Low-poly ready-made scene meshes already under budget keep crisp crease normals & UV seams intact.
  const initialTris = countDocumentTriangles(doc)
  if (mode === 'scene' && initialTris <= targetTris) {
    await doc.transform(dedup())
    computeCreaseAngleNormals(doc, 38)
    return initialTris
  }

  // Clear raw CAD leaf node names so `join({ keepNamed: true })` merges sibling CAD
  // solids inside each semantic PART__L* / PIVOT__* group while preserving all semantic nodes.
  for (const node of doc.getRoot().listNodes()) {
    const name = node.getName()
    if (name && !/^(TERM|MOUNT|PIVOT|PART|EMIT)__/.test(name)) {
      node.setName('')
    }
  }
  // Temporarily strip per-face normals so coincident BREP face edges weld cleanly before simplification,
  // then restore razor-sharp 38° crease-angle normals afterwards.
  stripNormalsForWelding(doc)
  await doc.transform(dedup(), join({ keepNamed: true }), weld())

  let tris = countDocumentTriangles(doc)
  if (tris <= targetTris) {
    computeCreaseAngleNormals(doc, 38)
    return tris
  }

  const effectiveLimit =
    mode === 'scene' ? Math.min(hardMaxTris, Math.max(targetTris * 2, 16_000)) : hardMaxTris

  // First try gentle border-locked simplification passes to preserve CAD silhouettes & chamfers
  let ratio = Math.max(0.04, Math.min(0.95, (targetTris / tris) * 0.96))
  let error = 0.0025

  for (let pass = 0; pass < 3 && tris > effectiveLimit; pass++) {
    await doc.transform(
      simplify({
        simplifier: MeshoptSimplifier,
        ratio,
        error,
        lockBorder: true,
      }),
    )
    tris = countDocumentTriangles(doc)
    if (tris <= effectiveLimit) break
    ratio = Math.max(0.02, (targetTris / Math.max(1, tris)) * 0.8)
    error = Math.min(0.05, error * 2.5)
  }

  // Relax border lock only if dense CAD fillets/threads still exceed the hard budget
  for (let pass = 0; pass < 6 && tris > effectiveLimit; pass++) {
    await doc.transform(
      simplify({
        simplifier: MeshoptSimplifier,
        ratio: Math.max(0.015, (targetTris / Math.max(1, tris)) * 0.72),
        error,
        lockBorder: false,
      }),
    )
    tris = countDocumentTriangles(doc)
    if (tris <= effectiveLimit) break
    error = Math.min(0.45, error * 2.4)
  }

  // Last-resort voxel clustering only for extreme multi-solid CAD threads
  const maxSpan = Math.max(
    1e-4,
    bounds.max[0] - bounds.min[0],
    bounds.max[1] - bounds.min[1],
    bounds.max[2] - bounds.min[2],
  )
  let gridFrac = 0.005
  for (let vPass = 0; vPass < 8 && tris > effectiveLimit; vPass++) {
    voxelClusterDecimate(doc, maxSpan * gridFrac)
    await doc.transform(
      weld(),
      simplify({
        simplifier: MeshoptSimplifier,
        ratio: Math.max(0.05, (targetTris / Math.max(1, countDocumentTriangles(doc))) * 0.85),
        error: 0.2,
        lockBorder: false,
      }),
    )
    tris = countDocumentTriangles(doc)
    gridFrac *= 1.45
  }

  computeCreaseAngleNormals(doc, 38)
  return tris
}

/**
 * Repairs open left/right side-wall gaps & stepped top-cover air gap on the ETIBOX EDB-411
 * distribution block (`source-pwr.glb`, `DESIGN.md` §6.1 / P7c) so grazing cabinet orbits
 * never expose hollow shell walls or floating front nameplate gaps.
 */
function sealSourcePwrHousing(doc: Document, recipe: AssetRecipe, bounds: BBox3): void {
  if (recipe.outputStem !== 'source-pwr') return
  const scene = doc.getRoot().listScenes()[0]
  if (!scene) return
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer()

  const addBoxMesh = (
    name: string,
    min: [number, number, number],
    max: [number, number, number],
    mat: ReturnType<Document['createMaterial']>,
  ): void => {
    const [x0, y0, z0] = min
    const [x1, y1, z1] = max
    const positions = new Float32Array([
      // -X (left wall)
      x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0,
      // +X (right wall)
      x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1,
      // -Y (bottom)
      x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1,
      // +Y (top)
      x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0,
      // -Z (rear)
      x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0,
      // +Z (front)
      x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1,
    ])
    const normals = new Float32Array([
      -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0,
       1, 0, 0,  1, 0, 0,  1, 0, 0,  1, 0, 0,
       0,-1, 0,  0,-1, 0,  0,-1, 0,  0,-1, 0,
       0, 1, 0,  0, 1, 0,  0, 1, 0,  0, 1, 0,
       0, 0,-1,  0, 0,-1,  0, 0,-1,  0, 0,-1,
       0, 0, 1,  0, 0, 1,  0, 0, 1,  0, 0, 1,
    ])
    const indices = new Uint16Array([
      0, 1, 2, 0, 2, 3,
      4, 5, 6, 4, 6, 7,
      8, 9, 10, 8, 10, 11,
      12, 13, 14, 12, 14, 15,
      16, 17, 18, 16, 18, 19,
      20, 21, 22, 20, 22, 23,
    ])
    const prim = doc
      .createPrimitive()
      .setMode(4)
      .setMaterial(mat)
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(normals).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buffer))
    const mesh = doc.createMesh(name).addPrimitive(prim)
    scene.addChild(doc.createNode(name).setMesh(mesh))
  }

  // Matched ETI EDB-411 cobalt-blue PA66 enclosure polymer (double-sided for clean oblique grazing angles)
  const sealMat = doc
    .createMaterial('source_pwr_seal_blue')
    .setBaseColorFactor([0.12, 0.24, 0.62, 1])
    .setMetallicFactor(0.0)
    .setRoughnessFactor(0.70)
    .setDoubleSided(true)

  const w = bounds.max[0] - bounds.min[0]
  const h = bounds.max[1] - bounds.min[1]
  const d = bounds.max[2] - bounds.min[2]
  const wallT = Math.max(0.0022, w * 0.032)
  const insetY = h * 0.025
  const zRear = bounds.min[2] + d * 0.04
  const zFront = bounds.max[2] - 0.0012

  // 1. Sealed left (-X) enclosure wall cap
  addBoxMesh(
    'PWR_SEAL_LEFT_WALL',
    [bounds.min[0] + 0.0004, bounds.min[1] + insetY, zRear],
    [bounds.min[0] + 0.0004 + wallT, bounds.max[1] - insetY, zFront],
    sealMat,
  )
  // 2. Sealed right (+X) enclosure wall cap
  addBoxMesh(
    'PWR_SEAL_RIGHT_WALL',
    [bounds.max[0] - 0.0004 - wallT, bounds.min[1] + insetY, zRear],
    [bounds.max[0] - 0.0004, bounds.max[1] - insetY, zFront],
    sealMat,
  )
  // 3. Flush solid front cover chassis bridge behind the nameplate mounting band (eliminates stepped gap)
  const midY = (bounds.min[1] + bounds.max[1]) / 2 + h * 0.14
  const plateHalfH = Math.min(h * 0.185, 0.021)
  const plateHalfW = Math.min(w * 0.435, 0.044)
  const midX = (bounds.min[0] + bounds.max[0]) / 2
  addBoxMesh(
    'PWR_SEAL_FACEPLATE_BOSS',
    [midX - plateHalfW, midY - plateHalfH, bounds.min[2] + d * 0.42],
    [midX + plateHalfW, midY + plateHalfH, bounds.max[2] - 0.0004],
    sealMat,
  )
}

/**
 * Assembles real OEM ETI CH 10x38 gG cylindrical ceramic fuse-links (`002620007_3DFile.stp`)
 * into the carrier bays of `fuse-rt18.pedia.glb` (`x = -18mm, 0mm, +18mm`) and
 * `fuse-rt18-1p.pedia.glb` (`x = 0mm`).
 * Uses exact right-handed axis permutation `(x, y, z) -> (y, z + 0.0108, x)` (`det = +1`)
 * so the 38mm barrel stands vertically along +Y and the embossed crimson ETI marking faces +Z.
 */
async function assembleFuseCeramicCartridges(
  doc: Document,
  io: NodeIO,
  recipe: AssetRecipe,
  mode: AssetValidationMode,
  rawDir: string,
): Promise<void> {
  if ((recipe.outputStem !== 'fuse-rt18' && recipe.outputStem !== 'fuse-rt18-1p') || mode !== 'pedia') {
    return
  }
  const linkKey = recipe.companionRawKeys?.[0] ?? 'fuse-link-10x38'
  const linkRawPath = resolve(rawDir, `${linkKey}.raw.glb`)
  if (!existsSync(linkRawPath)) {
    throw new Error(
      `Missing companion OEM fuse-link raw GLB at ${linkRawPath} (declared in companionRawKeys: [${(recipe.companionRawKeys ?? [linkKey]).join(', ')}])`,
    )
  }

  const linkDoc = await io.read(linkRawPath)
  bakeNodeTransformsIntoMeshes(linkDoc)

  const scene = doc.getRoot().listScenes()[0]!
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer()

  const capMat = doc
    .createMaterial('fuse_link_cap_metal')
    .setBaseColorFactor([0.76, 0.78, 0.80, 1])
    .setMetallicFactor(0.85)
    .setRoughnessFactor(0.36)
  const ceramicMat = doc
    .createMaterial('fuse_link_ceramic_body')
    .setBaseColorFactor([0.43, 0.40, 0.34, 1])
    .setMetallicFactor(0.0)
    .setRoughnessFactor(0.68)
  const logoMat = doc
    .createMaterial('fuse_link_logo_crimson')
    .setBaseColorFactor([0.44, 0.02, 0.14, 1])
    .setMetallicFactor(0.0)
    .setRoughnessFactor(0.65)

  const poleXs = recipe.outputStem === 'fuse-rt18-1p' ? ([0.0] as const) : ([-0.018, 0.0, 0.018] as const)
  const centerY = 0.002
  const centerZ = 0.033
  const rawMidZ = -0.0108

  const srcMeshNodes = linkDoc.getRoot().listNodes().filter((n) => n.getMesh() !== null)
  for (let poleIdx = 0; poleIdx < poleXs.length; poleIdx += 1) {
    const poleX = poleXs[poleIdx]!
    for (const srcNode of srcMeshNodes) {
      const srcMesh = srcNode.getMesh()!
      const rawName = (srcNode.getName() || srcMesh.getName() || 'PART').replace(/[^a-zA-Z0-9_-]/g, '_')
      const dstName = `FUSE_LINK_P${poleIdx + 1}_${rawName}`
      const dstMesh = doc.createMesh(dstName)

      for (const srcPrim of srcMesh.listPrimitives()) {
        const srcPos = srcPrim.getAttribute('POSITION')
        if (!srcPos) continue
        const vCount = srcPos.getCount()
        const posOut = new Float32Array(vCount * 3)
        for (let i = 0; i < vCount; i += 1) {
          const v = srcPos.getElement(i, [0, 0, 0])
          posOut[i * 3] = v[1]! + poleX
          posOut[i * 3 + 1] = v[2]! - rawMidZ + centerY
          posOut[i * 3 + 2] = v[0]! + centerZ
        }

        const dstPrim = doc.createPrimitive().setMode(srcPrim.getMode())
        dstPrim.setAttribute(
          'POSITION',
          doc.createAccessor().setType('VEC3').setArray(posOut).setBuffer(buffer),
        )

        const srcNorm = srcPrim.getAttribute('NORMAL')
        if (srcNorm) {
          const nOut = new Float32Array(vCount * 3)
          for (let i = 0; i < vCount; i += 1) {
            const n = srcNorm.getElement(i, [0, 0, 1])
            nOut[i * 3] = n[1]!
            nOut[i * 3 + 1] = n[2]!
            nOut[i * 3 + 2] = n[0]!
          }
          dstPrim.setAttribute(
            'NORMAL',
            doc.createAccessor().setType('VEC3').setArray(nOut).setBuffer(buffer),
          )
        }

        const srcIdx = srcPrim.getIndices()
        if (srcIdx) {
          const srcArr = srcIdx.getArray()
          if (srcArr) {
            const copyIdx =
              srcArr instanceof Uint32Array
                ? new Uint32Array(srcArr)
                : new Uint16Array(srcArr)
            dstPrim.setIndices(
              doc.createAccessor().setType('SCALAR').setArray(copyIdx).setBuffer(buffer),
            )
          }
        }

        const srcMatName = (srcPrim.getMaterial()?.getName() ?? '').toLowerCase()
        if (srcMatName.includes('222,216,202')) {
          dstPrim.setMaterial(ceramicMat)
        } else if (srcMatName.includes('103,1,41')) {
          dstPrim.setMaterial(logoMat)
        } else {
          dstPrim.setMaterial(capMat)
        }
        dstMesh.addPrimitive(dstPrim)
      }

      scene.addChild(doc.createNode(dstName).setMesh(dstMesh))
    }
  }
}

async function buildSingleOutput(params: {
  readonly io: NodeIO
  readonly rawGlbPath: string
  readonly rawDir: string
  readonly outPath: string
  readonly recipe: AssetRecipe
  readonly mode: AssetValidationMode
  readonly sourceInfo: SourceIndexItem
  readonly repoRoot: string
}): Promise<AssetProvenanceRecord> {
  const { io, rawGlbPath, rawDir, outPath, recipe, mode, sourceInfo, repoRoot } = params
  const doc = await io.read(rawGlbPath)

  // Flatten nested glTF transforms, prune excluded nodes, optimize VRAM, and normalize CAD geometry into physical meters
  bakeNodeTransformsIntoMeshes(doc)
  pruneExcludedNodes(doc, recipe)
  if (recipe.outputStem === 'parallel-gripper') separateGripperJaws(doc)
  trimOpticalScannerConveyorGeometry(doc, recipe)
  optimizeTexturesForVramBudget(doc)
  const normalizedBounds = normalizeGeometryInPlace(doc, recipe)
  const bounds = centerRobotArmOnPedestal(doc, recipe) ?? normalizedBounds
  prepareElevatorCabinDoorPanels(doc, recipe)
  const motorCadBoxes: MotorCadBoxAnchors | undefined =
    recipe.outputStem === 'motor-3ph'
      ? {
          morsettieraBox: computeNamedSubpartBounds(doc, /^morsettiera\b/i),
          cableGlandBox: computeNamedSubpartBounds(doc, /pressacavo/i),
        }
      : undefined

  // Calibrate industrial linear-space PBR materials & transparent dust/lens covers
  enhanceIndustrialPbrMaterials(doc, recipe, bounds)
  await assembleFuseCeramicCartridges(doc, io, recipe, mode, rawDir)
  sealSourcePwrHousing(doc, recipe, bounds)
  applyMaterialPresetsToDocument(doc, recipe.outputStem)
  purgeTransmissionDocumentExtension(doc)

  // Organize real CAD multi-part hierarchy & attach PIVOT / MOUNT / EMIT anchors
  attachExplosionAndPivotHierarchy(doc, recipe, mode, bounds)

  // Decimate strictly within upgraded R1 quality budget while preserving sharp CAD creases
  const targetTris =
    mode === 'pedia'
      ? Math.min(20_500, Math.round(recipe.pediaTargetTris * 1.6))
      : mode === 'cabinet'
        ? Math.min(7_200, Math.round(recipe.cabinetTargetTris * 2.6))
        : Math.min(16_000, Math.round(recipe.cabinetTargetTris * 1.5))
  const hardMax = TRIANGLE_BUDGETS[mode]
  await simplifyToBudget(doc, targetTris, hardMax, bounds, mode)

  // Prune, quantize & compress geometry first so empty semantic anchors are never stripped
  await doc.transform(
    prune({ keepAttributes: false, keepLeaves: true, keepSolidTextures: false }),
    quantize(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  )

  // Attach authoritative MOUNT__DIN35, EMIT__*, and TERM__* anchors after mesh optimization
  attachMountAndEmitterAnchors(doc, recipe, bounds)
  // Re-ensure any emitter/helper material created during anchor attachment is preset-classified
  applyMaterialPresetsToDocument(doc, recipe.outputStem)
  purgeTransmissionDocumentExtension(doc)
  const scene = doc.getRoot().listScenes()[0]!
  const terminalIds = resolveAuthoritativeTerminalIds(recipe)
  placeTerminalAnchors(doc, scene, bounds, terminalIds, recipe, motorCadBoxes)

  mkdirSync(dirname(outPath), { recursive: true })
  await io.write(outPath, doc)

  // Immediately re-read and validate with validateGlbDocument
  const verifyDoc = await io.read(outPath)
  const pediaEntry = recipe.pediaId ? getDevicePediaById(recipe.pediaId) : undefined
  const report = validateGlbDocument(verifyDoc, outPath, {
    mode,
    expectedTerminals: terminalIds.length > 0 ? terminalIds.map((id) => `TERM__${id}`) : undefined,
    expectedExplosionParts:
      mode === 'pedia' && pediaEntry?.supportsExplosion
        ? pediaEntry.explosionParts.map((p) => p.nodeName)
        : undefined,
    expectedPivotParentParts:
      mode === 'pedia' && recipe.pivotName && recipe.pivotTargetPartNodeName
        ? { [recipe.pivotName]: recipe.pivotTargetPartNodeName }
        : undefined,
    requireActionAnchor: mode === 'pedia' && pediaEntry?.supportsActionPreview === true,
  })
  if (!report.ok) {
    throw new Error(
      `Validation failed for ${outPath}:\n${report.issues.map((i) => `  - ${i.code}: ${i.message}`).join('\n')}`,
    )
  }

  const outBytes = readFileSync(outPath)
  const outSha = createHash('sha256').update(outBytes).digest('hex')
  const relOut = relative(repoRoot, outPath).replace(/\\/g, '/')
  console.log(
    `[BUILD OK] ${relOut} (${mode}, ${report.triangleCount}/${hardMax} tris, ${(outBytes.length / 1024).toFixed(1)} KB, TERM=${report.anchors.terminals.length}, PART=${report.anchors.parts.length}, PIVOT=${report.anchors.pivots.length})`,
  )

  return {
    outputPath: relOut,
    mode,
    ...(recipe.pediaId ? { catalogId: recipe.pediaId } : {}),
    ...(recipe.engineSpec ? { engineKind: recipe.engineSpec.kind } : {}),
    sourceVendor: sourceInfo.vendor,
    sourceModel: sourceInfo.model,
    sourceUrl: sourceInfo.url,
    license: sourceInfo.license,
    sourceSha256: sourceInfo.sha256,
    outputSha256: outSha,
    triangleCount: report.triangleCount,
  }
}

export interface AtomicRecalibrationEntry {
  readonly outputPath: string
  readonly absOut: string
  readonly absStaged: string
  readonly absBackup: string
}

/**
 * Two-phase atomic recalibration executor (`--recalibrate-presets`):
 *  1. Recalibrates, writes, reads back, validates, and hashes EVERY selected `.glb` into an
 *     isolated staging directory before touching any production asset or `asset-manifest.json`.
 *  2. If ANY single asset fails or throws, production `.glb` files and `asset-manifest.json`
 *     remain byte-for-byte untouched and the staging directory is cleaned up.
 *  3. On commit, backs up each original `.glb` before replacing, rolls back all replaced files
 *     if any swap fails, and swaps `asset-manifest.json` via a temp file rename.
 */
export async function runAtomicRecalibrationBatch(params: {
  readonly repoRoot: string
  readonly manifestPath: string
  readonly existingManifest: AssetManifest
  readonly onlySet: ReadonlySet<string> | null
  readonly pipelineVersion: string
  readonly stageRoot: string
  readonly processOne: (
    rec: AssetProvenanceRecord,
    stem: string,
    absInput: string,
    absStagedOut: string,
  ) => Promise<{
    readonly totalMats: number
    readonly strippedTransmission: number
    readonly triangleCount: number
  }>
}): Promise<{
  readonly assetsCount: number
  readonly updatedCount: number
  readonly totalMats: number
  readonly totalStrippedTrans: number
}> {
  const { repoRoot, manifestPath, existingManifest, onlySet, pipelineVersion, stageRoot } = params
  const stagedFilesDir = resolve(stageRoot, 'staged')
  const backupFilesDir = resolve(stageRoot, 'backup')
  mkdirSync(stagedFilesDir, { recursive: true })
  mkdirSync(backupFilesDir, { recursive: true })

  const updatedAssets: AssetProvenanceRecord[] = []
  const stagedEntries: AtomicRecalibrationEntry[] = []
  let totalMats = 0
  let totalStrippedTrans = 0

  try {
    // Phase 1: stage & validate every selected asset without mutating production files
    for (let i = 0; i < existingManifest.assets.length; i += 1) {
      const rec = existingManifest.assets[i]!
      const absOut = resolve(repoRoot, rec.outputPath)
      const stem = rec.outputPath
        .split('/')
        .pop()!
        .replace(/\.pedia\.glb$/i, '')
        .replace(/\.scene\.glb$/i, '')
        .replace(/\.glb$/i, '')
      if (onlySet && !onlySet.has(stem)) {
        updatedAssets.push(rec)
        continue
      }
      const safeName = `${String(i).padStart(4, '0')}_${rec.outputPath.replace(/[\\/]+/g, '__')}`
      const absStaged = resolve(stagedFilesDir, safeName)
      const absBackup = resolve(backupFilesDir, safeName)
      const res = await params.processOne(rec, stem, absOut, absStaged)
      totalMats += res.totalMats
      totalStrippedTrans += res.strippedTransmission
      const outSha = createHash('sha256').update(readFileSync(absStaged)).digest('hex')
      updatedAssets.push({ ...rec, outputSha256: outSha, triangleCount: res.triangleCount })
      stagedEntries.push({ outputPath: rec.outputPath, absOut, absStaged, absBackup })
    }

    // Prepare temp manifest alongside target manifest before replacing any production file
    const nextManifest: AssetManifest = {
      ...existingManifest,
      materialPipelineVersion: pipelineVersion,
      generatedAt: new Date().toISOString(),
      assets: updatedAssets,
    }
    const manifestTmpPath = `${manifestPath}.tmp-${process.pid}-${Date.now()}`
    writeFileSync(manifestTmpPath, `${JSON.stringify(nextManifest, null, 2)}\n`, 'utf-8')

    // Phase 2: commit with full rollback protection
    const committed: AtomicRecalibrationEntry[] = []
    try {
      for (const entry of stagedEntries) {
        if (existsSync(entry.absOut)) {
          copyFileSync(entry.absOut, entry.absBackup)
        }
        mkdirSync(dirname(entry.absOut), { recursive: true })
        renameSync(entry.absStaged, entry.absOut)
        committed.push(entry)
      }
      renameSync(manifestTmpPath, manifestPath)
    } catch (commitErr) {
      // Roll back every replaced GLB so disk stays 100% consistent with previous manifest
      for (let j = committed.length - 1; j >= 0; j -= 1) {
        const entry = committed[j]!
        try {
          if (existsSync(entry.absBackup)) {
            copyFileSync(entry.absBackup, entry.absOut)
          }
        } catch {
          // Best-effort rollback of remaining entries
        }
      }
      try {
        if (existsSync(manifestTmpPath)) rmSync(manifestTmpPath, { force: true })
      } catch {
        // Ignore temp manifest cleanup failure
      }
      throw commitErr
    }

    return {
      assetsCount: updatedAssets.length,
      updatedCount: stagedEntries.length,
      totalMats,
      totalStrippedTrans,
    }
  } finally {
    rmSync(stageRoot, { recursive: true, force: true })
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const rawDirArgIdx = args.indexOf('--raw-dir')
  const sourcesIndexArgIdx = args.indexOf('--sources-index')
  const onlyArgIdx = args.indexOf('--only')
  const recalibratePresets = args.includes('--recalibrate-presets')

  const scriptDir = resolve(fileURLToPath(import.meta.url), '..')
  const repoRoot = resolve(scriptDir, '../..')

  const rawDir =
    rawDirArgIdx >= 0 && args[rawDirArgIdx + 1]
      ? resolve(args[rawDirArgIdx + 1]!)
      : resolve(scriptDir, '../.cache/raw')
  const sourcesIndexPath =
    sourcesIndexArgIdx >= 0 && args[sourcesIndexArgIdx + 1]
      ? resolve(args[sourcesIndexArgIdx + 1]!)
      : resolve(scriptDir, '../sources-manifest.json')
  const onlySet =
    onlyArgIdx >= 0 && args[onlyArgIdx + 1]
      ? new Set(
          args[onlyArgIdx + 1]!
            .split(/[,\s]+/)
            .map((s) => s.trim())
            .filter(Boolean),
        )
      : null

  if (!existsSync(sourcesIndexPath)) {
    console.error(`Missing sources manifest at ${sourcesIndexPath}`)
    process.exitCode = 1
    return
  }

  await MeshoptDecoder.ready
  await MeshoptEncoder.ready
  await MeshoptSimplifier.ready

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
    })

  const sourcesList = JSON.parse(readFileSync(sourcesIndexPath, 'utf-8')) as SourceIndexItem[]
  const sourceByKey = new Map(sourcesList.map((s) => [s.key, s]))

  const manifestPath = resolve(repoRoot, 'assets-pipeline/asset-manifest.json')
  const existingManifest = existsSync(manifestPath)
    ? (JSON.parse(readFileSync(manifestPath, 'utf-8')) as AssetManifest)
    : null

  if (recalibratePresets) {
    if (!existingManifest) {
      throw new Error(`--recalibrate-presets requires existing ${manifestPath}`)
    }
    const stageRoot = resolve(
      repoRoot,
      `assets-pipeline/.cache/recalibrate-stage-${process.pid}-${Date.now()}`,
    )
    const summary = await runAtomicRecalibrationBatch({
      repoRoot,
      manifestPath,
      existingManifest,
      onlySet,
      pipelineVersion: MATERIAL_PIPELINE_VERSION,
      stageRoot,
      processOne: async (rec, stem, absInput, absStagedOut) => {
        const doc = await io.read(absInput)
        const res = applyMaterialPresetsToDocument(doc, stem)
        purgeTransmissionDocumentExtension(doc)
        await io.write(absStagedOut, doc)

        const verifyDoc = await io.read(absStagedOut)
        const derived = deriveContractExpectationsForAsset(absInput, rec.mode)
        const report = validateGlbDocument(verifyDoc, absInput, {
          ...derived,
          mode: rec.mode,
          validateMaterialPresets: true,
        })
        if (!report.ok) {
          throw new Error(
            `Preset validation failed for ${rec.outputPath}:\n${report.issues.map((i) => `  - ${i.code}: ${i.message}`).join('\n')}`,
          )
        }
        return {
          totalMats: res.total,
          strippedTransmission: res.strippedTransmission,
          triangleCount: report.triangleCount,
        }
      },
    })
    console.log(
      `[RECALIBRATE OK] version=${MATERIAL_PIPELINE_VERSION} assets=${summary.assetsCount} updated=${summary.updatedCount} materials=${summary.totalMats} strippedTransmission=${summary.totalStrippedTrans}`,
    )
    return
  }

  const provenanceByOutput = new Map<string, AssetProvenanceRecord>(
    onlySet && existingManifest
      ? existingManifest.assets.map((rec) => [rec.outputPath.replace(/\\/g, '/'), rec])
      : [],
  )

  const allRecipes = [...PRODUCTION_RECIPES, ...SCENE_RECIPES]
  const selectedRecipes = onlySet
    ? allRecipes.filter((r) => onlySet.has(r.rawKey) || onlySet.has(r.outputStem))
    : allRecipes

  if (selectedRecipes.length === 0) {
    throw new Error(`No recipes matched --only filter: ${onlySet ? [...onlySet].join(',') : '(all)'}`)
  }

  for (const recipe of selectedRecipes) {
    const rawPath = resolve(rawDir, `${recipe.rawKey}.raw.glb`)
    const sourceInfo = sourceByKey.get(recipe.rawKey)
    if (!existsSync(rawPath) || !sourceInfo) {
      throw new Error(`Missing raw CAD glb or source metadata for key "${recipe.rawKey}"`)
    }

    if (recipe.outputCategory === 'scene') {
      const sceneOut = resolve(repoRoot, `assets/scenes/${recipe.outputStem}.glb`)
      const rec = await buildSingleOutput({
        io,
        rawGlbPath: rawPath,
        rawDir,
        outPath: sceneOut,
        recipe,
        mode: 'scene',
        sourceInfo,
        repoRoot,
      })
      provenanceByOutput.set(rec.outputPath, rec)
      continue
    }

    const cabinetOut = resolve(repoRoot, `assets/cabinet/${recipe.outputStem}.glb`)
    const cabRec = await buildSingleOutput({
      io,
      rawGlbPath: rawPath,
      rawDir,
      outPath: cabinetOut,
      recipe,
      mode: 'cabinet',
      sourceInfo,
      repoRoot,
    })
    provenanceByOutput.set(cabRec.outputPath, cabRec)

    if (recipe.buildPedia) {
      const pediaOut = resolve(repoRoot, `assets/pedia/${recipe.outputStem}.pedia.glb`)
      const pedRec = await buildSingleOutput({
        io,
        rawGlbPath: rawPath,
        rawDir,
        outPath: pediaOut,
        recipe,
        mode: 'pedia',
        sourceInfo,
        repoRoot,
      })
      provenanceByOutput.set(pedRec.outputPath, pedRec)
    }
  }

  // Emit manifest entries in canonical recipe order for deterministic diffs
  const orderedPaths: string[] = []
  for (const r of PRODUCTION_RECIPES) {
    orderedPaths.push(`assets/cabinet/${r.outputStem}.glb`)
    if (r.buildPedia) orderedPaths.push(`assets/pedia/${r.outputStem}.pedia.glb`)
  }
  for (const r of SCENE_RECIPES) {
    orderedPaths.push(`assets/scenes/${r.outputStem}.glb`)
  }
  const provenance: AssetProvenanceRecord[] = []
  const emitted = new Set<string>()
  for (const p of orderedPaths) {
    const rec = provenanceByOutput.get(p)
    if (rec) {
      provenance.push(rec)
      emitted.add(p)
    }
  }
  for (const [p, rec] of provenanceByOutput.entries()) {
    if (!emitted.has(p)) provenance.push(rec)
  }

  const envSrc = sourceByKey.get('env-studio-hdr')
  const envDest = resolve(repoRoot, 'assets/env/studio_small_09_1k.hdr')
  const envSha = existsSync(envDest)
    ? createHash('sha256').update(readFileSync(envDest)).digest('hex')
    : envSrc?.sha256 ?? ''

  const manifest: AssetManifest = {
    schemaVersion: 1,
    materialPipelineVersion: MATERIAL_PIPELINE_VERSION,
    generatedAt: new Date().toISOString(),
    ...(envSrc && existsSync(envDest)
      ? {
          environment: {
            outputPath: 'assets/env/studio_small_09_1k.hdr',
            sourceVendor: envSrc.vendor,
            sourceModel: envSrc.model,
            sourceUrl: envSrc.url,
            license: envSrc.license,
            sha256: envSha,
          },
        }
      : {}),
    assets: provenance,
  }

  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8')
  const totalKb = provenance.reduce(
    (sum, rec) => sum + statSync(resolve(repoRoot, rec.outputPath)).size / 1024,
    0,
  )
  console.log(
    `[MANIFEST] Wrote ${provenance.length} production assets (${totalKb.toFixed(1)} KB total) to ${relative(repoRoot, manifestPath)}`,
  )
}

const isDirectCliExecution =
  typeof process.argv[1] === 'string' &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectCliExecution) {
  void main().catch((err) => {
    console.error('[process-assets] ERROR:', err)
    process.exitCode = 1
  })
}
