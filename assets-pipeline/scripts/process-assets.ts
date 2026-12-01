import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Document, NodeIO, type Mesh, type Node as GltfNode } from '@gltf-transform/core'
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions'
import {
  dedup,
  join,
  meshopt,
  normals,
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
  TRIANGLE_BUDGETS,
  validateGlbDocument,
  type AssetManifest,
  type AssetProvenanceRecord,
  type AssetValidationMode,
} from './validate-assets'

interface SourceIndexItem {
  readonly key: string
  readonly filename: string
  readonly url: string
  readonly vendor: string
  readonly model: string
  readonly license: string
  readonly localPath: string
  readonly bytes: number
  readonly sha256: string
}

type AxisRotation = 'none' | 'rotY90' | 'rotY-90' | 'rotZ90' | 'rotX90' | 'rotX-90'

interface AssetRecipe {
  readonly outputStem: string
  readonly rawKey: string
  readonly pediaId?: string
  readonly engineSpec?: CircuitDeviceSpec
  readonly buildPedia: boolean
  readonly dinMounted: boolean
  readonly targetWidthM?: number
  readonly targetHeightM?: number
  readonly maxDimensionM?: number
  readonly rotation?: AxisRotation
  readonly originMode: 'din-back-center' | 'bottom-center' | 'center'
  readonly pivotName?: `PIVOT__${string}`
  readonly extraPivotName?: `PIVOT__${string}`
  readonly emitterName?: `EMIT__${string}`
  readonly emitterColor?: [number, number, number]
  readonly explosionStrategy?: 'motor-cad-named' | 'depth-z' | 'vertical-y'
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
    pediaId: 'fuse-rt18',
    engineSpec: { id: 'fu1', designator: 'FU1', kind: 'FUSE', fusePoles: 3 },
    buildPedia: true,
    dinMounted: true,
    targetWidthM: 0.053,
    rotation: 'none',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__CARRIER',
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_200,
    pediaTargetTris: 7_200,
  },
  {
    outputStem: 'fuse-rt18-1p',
    rawKey: 'fuse-rt18-1p',
    engineSpec: { id: 'fu2', designator: 'FU2', kind: 'FUSE', fusePoles: 1 },
    buildPedia: false,
    dinMounted: true,
    targetWidthM: 0.018,
    rotation: 'none',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__CARRIER',
    cabinetTargetTris: 1_800,
    pediaTargetTris: 4_000,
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
    explosionStrategy: 'depth-z',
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
    targetHeightM: 0.145,
    rotation: 'none',
    originMode: 'din-back-center',
    pivotName: 'PIVOT__KEYPAD',
    emitterName: 'EMIT__STATUS',
    emitterColor: [0.05, 0.78, 0.85],
    explosionStrategy: 'depth-z',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 2_800,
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
    targetHeightM: 0.085,
    rotation: 'rotY90',
    originMode: 'din-back-center',
    cabinetTargetTris: 2_400,
    pediaTargetTris: 5_000,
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

  // 3. Apply translation + uniform scale into positions
  visitedPos.clear()
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const posAcc = prim.getAttribute('POSITION')
      if (posAcc && !visitedPos.has(posAcc)) {
        visitedPos.add(posAcc)
        const arr = posAcc.getArray() as Float32Array
        for (let i = 0; i < arr.length; i += 3) {
          arr[i] = (arr[i]! - ox) * scale
          arr[i + 1] = (arr[i + 1]! - oy) * scale
          arr[i + 2] = (arr[i + 2]! - oz) * scale
        }
        posAcc.setArray(arr)
      }
    }
  }

  return computeDocBounds(doc)
}

function resolveAuthoritativeTerminalIds(recipe: AssetRecipe): string[] {
  if (recipe.pediaId) {
    const entry = getDevicePediaById(recipe.pediaId)
    if (entry) {
      return entry.terminals.map((t) => t.terminalId)
    }
  }
  if (recipe.engineSpec) {
    return listDeviceTerminalIds(recipe.engineSpec)
  }
  return []
}

function placeTerminalAnchors(
  doc: Document,
  scene: ReturnType<Document['getRoot']>['listScenes'] extends () => (infer S)[] ? S : never,
  bounds: BBox3,
  terminalIds: readonly string[],
  recipe: AssetRecipe,
): void {
  const width = Math.max(0.01, bounds.max[0] - bounds.min[0])
  const height = Math.max(0.01, bounds.max[1] - bounds.min[1])
  const depth = Math.max(0.01, bounds.max[2] - bounds.min[2])

  if (recipe.outputStem === 'motor-3ph') {
    // Place 6-post terminals U1/V1/W1 and W2/U2/V2 inside the top terminal box
    const topY = bounds.max[1] - height * 0.14
    const frontRowZ = bounds.min[2] + depth * 0.56
    const rearRowZ = bounds.min[2] + depth * 0.44
    const spreadX = Math.min(0.048, width * 0.24)
    const coords: Record<string, [number, number, number]> = {
      U1: [-spreadX, topY, frontRowZ],
      V1: [0, topY, frontRowZ],
      W1: [spreadX, topY, frontRowZ],
      W2: [-spreadX, topY, rearRowZ],
      U2: [0, topY, rearRowZ],
      V2: [spreadX, topY, rearRowZ],
    }
    for (const id of terminalIds) {
      const p = coords[id] ?? [0, topY, frontRowZ]
      scene.addChild(doc.createNode(`TERM__${id}`).setTranslation(p))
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

function attachExplosionAndPivotHierarchy(
  doc: Document,
  recipe: AssetRecipe,
  mode: AssetValidationMode,
  bounds: BBox3,
): void {
  const scene = doc.getRoot().listScenes()[0]!
  const meshNodes = scene.listChildren().filter((n) => n.getMesh() !== null)
  const pediaEntry = recipe.pediaId ? getDevicePediaById(recipe.pediaId) : undefined
  const explosionParts: readonly DeviceExplosionPartMeta[] =
    mode === 'pedia' && pediaEntry?.supportsExplosion ? pediaEntry.explosionParts : []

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

    if (recipe.explosionStrategy === 'motor-cad-named' && partCount === 4) {
      for (const info of nodeInfos) {
        const bIdx = classifyMotorPartBucket(info.name, info.center, bounds)
        buckets[bIdx]!.push(info)
      }
    } else {
      // Sort genuine CAD sub-parts along Z (back -> front) or Y (bottom -> top)
      const axisIdx = recipe.explosionStrategy === 'vertical-y' ? 1 : 2
      const sorted = [...nodeInfos].sort((a, b) => a.center[axisIdx]! - b.center[axisIdx]!)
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
          if (extraPivotNode && /coperchio scatola/.test(lower)) {
            if (!extraPivotNode.getParentNode()) partGroup.addChild(extraPivotNode)
            extraPivotNode.addChild(info.node)
            continue
          }
        }
        partGroup.addChild(info.node)
      }

      // Attach DIN device action pivot to the moving front/middle real CAD layer
      if (pivotNode && recipe.outputStem !== 'motor-3ph' && b === Math.min(partCount - 1, 2)) {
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
      const coverParts = nodeInfos.filter((i) => /coperchio scatola/i.test(i.name))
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
    } else if (pivotNode && nodeInfos.length > 1) {
      // Wrap the front-most real CAD sub-part (handle/armature/cap) inside PIVOT__*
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
    }
  }
}

async function simplifyToBudget(
  doc: Document,
  targetTris: number,
  hardMaxTris: number,
  bounds: BBox3,
): Promise<number> {
  // Clear raw CAD leaf node names so `join({ keepNamed: true })` merges sibling CAD
  // solids inside each semantic PART__L* / PIVOT__* group while preserving all semantic nodes.
  for (const node of doc.getRoot().listNodes()) {
    const name = node.getName()
    if (name && !/^(TERM|MOUNT|PIVOT|PART|EMIT)__/.test(name)) {
      node.setName('')
    }
  }
  // Strip CAD per-face normals so coincident BREP face edges weld into manifold shells
  stripNormalsForWelding(doc)
  await doc.transform(dedup(), join({ keepNamed: true }), weld())

  let tris = countDocumentTriangles(doc)
  if (tris <= targetTris) {
    await doc.transform(normals({ overwrite: true }))
    return tris
  }

  let ratio = Math.max(0.01, Math.min(0.92, (targetTris / tris) * 0.9))
  let error = 0.004

  for (let pass = 0; pass < 7 && tris > hardMaxTris; pass++) {
    await doc.transform(
      simplify({
        simplifier: MeshoptSimplifier,
        ratio,
        error,
        lockBorder: false,
      }),
    )
    tris = countDocumentTriangles(doc)
    if (tris <= hardMaxTris) break
    ratio = Math.max(0.008, (targetTris / Math.max(1, tris)) * 0.6)
    error = Math.min(0.5, error * 2.8)
  }

  // Fallback voxel clustering only for ultra-dense multi-solid CAD fillets/screws
  const maxSpan = Math.max(
    1e-4,
    bounds.max[0] - bounds.min[0],
    bounds.max[1] - bounds.min[1],
    bounds.max[2] - bounds.min[2],
  )
  let gridFrac = 0.006
  for (let vPass = 0; vPass < 8 && tris > hardMaxTris; vPass++) {
    voxelClusterDecimate(doc, maxSpan * gridFrac)
    await doc.transform(
      weld(),
      simplify({
        simplifier: MeshoptSimplifier,
        ratio: Math.max(0.05, (targetTris / Math.max(1, countDocumentTriangles(doc))) * 0.8),
        error: 0.25,
        lockBorder: false,
      }),
    )
    tris = countDocumentTriangles(doc)
    gridFrac *= 1.45
  }

  await doc.transform(normals({ overwrite: true }))
  return tris
}

async function buildSingleOutput(params: {
  readonly io: NodeIO
  readonly rawGlbPath: string
  readonly outPath: string
  readonly recipe: AssetRecipe
  readonly mode: AssetValidationMode
  readonly sourceInfo: SourceIndexItem
  readonly repoRoot: string
}): Promise<AssetProvenanceRecord> {
  const { io, rawGlbPath, outPath, recipe, mode, sourceInfo, repoRoot } = params
  const doc = await io.read(rawGlbPath)

  // Cleanly normalize CAD geometry into physical meters
  const bounds = normalizeGeometryInPlace(doc, recipe)

  // Organize real CAD multi-part hierarchy & attach PIVOT / MOUNT / EMIT anchors
  attachExplosionAndPivotHierarchy(doc, recipe, mode, bounds)

  // Decimate strictly within mode budget while preserving PART__L* and PIVOT__* hierarchy
  const targetTris = mode === 'pedia' ? recipe.pediaTargetTris : recipe.cabinetTargetTris
  const hardMax = TRIANGLE_BUDGETS[mode]
  await simplifyToBudget(doc, targetTris, hardMax, bounds)

  // Prune, quantize & compress geometry first so empty semantic anchors are never stripped
  await doc.transform(
    prune({ keepAttributes: false, keepLeaves: true, keepSolidTextures: false }),
    quantize(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  )

  // Attach authoritative MOUNT__DIN35, EMIT__*, and TERM__* anchors after mesh optimization
  attachMountAndEmitterAnchors(doc, recipe, bounds)
  const scene = doc.getRoot().listScenes()[0]!
  const terminalIds = resolveAuthoritativeTerminalIds(recipe)
  placeTerminalAnchors(doc, scene, bounds, terminalIds, recipe)

  mkdirSync(dirname(outPath), { recursive: true })
  await io.write(outPath, doc)

  // Immediately re-read and validate with validateGlbDocument
  const verifyDoc = await io.read(outPath)
  const pediaEntry = recipe.pediaId ? getDevicePediaById(recipe.pediaId) : undefined
  const report = validateGlbDocument(verifyDoc, outPath, {
    mode,
    expectedTerminals: terminalIds.map((id) => `TERM__${id}`),
    expectedExplosionParts:
      mode === 'pedia' && pediaEntry?.supportsExplosion
        ? pediaEntry.explosionParts.map((p) => p.nodeName)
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

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const rawDirArgIdx = args.indexOf('--raw-dir')
  const sourcesIndexArgIdx = args.indexOf('--sources-index')

  if (rawDirArgIdx < 0 || !args[rawDirArgIdx + 1] || sourcesIndexArgIdx < 0 || !args[sourcesIndexArgIdx + 1]) {
    console.error(
      'Usage: pnpm --filter @plc-sim/assets-pipeline process -- --raw-dir <dir> --sources-index <sources-index.json>',
    )
    process.exitCode = 1
    return
  }

  const rawDir = resolve(args[rawDirArgIdx + 1]!)
  const sourcesIndexPath = resolve(args[sourcesIndexArgIdx + 1]!)
  const scriptDir = resolve(fileURLToPath(import.meta.url), '..')
  const repoRoot = resolve(scriptDir, '../..')

  await MeshoptDecoder.ready
  await MeshoptEncoder.ready
  await MeshoptSimplifier.ready

  const io = new NodeIO()
    .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
    })

  const sourcesList = JSON.parse(readFileSync(sourcesIndexPath, 'utf-8')) as SourceIndexItem[]
  const sourceByKey = new Map(sourcesList.map((s) => [s.key, s]))

  const provenance: AssetProvenanceRecord[] = []

  for (const recipe of PRODUCTION_RECIPES) {
    const rawPath = resolve(rawDir, `${recipe.rawKey}.raw.glb`)
    const sourceInfo = sourceByKey.get(recipe.rawKey)
    if (!existsSync(rawPath) || !sourceInfo) {
      throw new Error(`Missing raw CAD glb or source metadata for key "${recipe.rawKey}"`)
    }

    const cabinetOut = resolve(repoRoot, `assets/cabinet/${recipe.outputStem}.glb`)
    provenance.push(
      await buildSingleOutput({
        io,
        rawGlbPath: rawPath,
        outPath: cabinetOut,
        recipe,
        mode: 'cabinet',
        sourceInfo,
        repoRoot,
      }),
    )

    if (recipe.buildPedia) {
      const pediaOut = resolve(repoRoot, `assets/pedia/${recipe.outputStem}.pedia.glb`)
      provenance.push(
        await buildSingleOutput({
          io,
          rawGlbPath: rawPath,
          outPath: pediaOut,
          recipe,
          mode: 'pedia',
          sourceInfo,
          repoRoot,
        }),
      )
    }
  }

  const envSrc = sourceByKey.get('env-studio-hdr')
  const envDest = resolve(repoRoot, 'assets/env/studio_small_09_1k.hdr')
  const envSha = existsSync(envDest)
    ? createHash('sha256').update(readFileSync(envDest)).digest('hex')
    : envSrc?.sha256 ?? ''

  const manifest: AssetManifest = {
    schemaVersion: 1,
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

  const manifestPath = resolve(repoRoot, 'assets-pipeline/asset-manifest.json')
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8')
  const totalKb = provenance.reduce(
    (sum, rec) => sum + statSync(resolve(repoRoot, rec.outputPath)).size / 1024,
    0,
  )
  console.log(
    `[MANIFEST] Wrote ${provenance.length} production assets (${totalKb.toFixed(1)} KB total) to ${relative(repoRoot, manifestPath)}`,
  )
}

void main().catch((err) => {
  console.error('[process-assets] ERROR:', err)
  process.exitCode = 1
})
