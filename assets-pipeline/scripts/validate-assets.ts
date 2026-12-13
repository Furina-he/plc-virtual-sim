import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, extname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Document, type Mesh, type Node as GltfNode, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import {
  buildStandardElectricalLabNetlist,
  listDeviceTerminalIds,
  type CircuitComponentKind,
  type CircuitDeviceSpec,
  type StandardElectricalLabId,
} from '@plc-sim/circuit-solver'
import { DEVICE_PEDIA_CATALOG, getDevicePediaById } from '@plc-sim/training-packs'
import {
  collectReferencedMaterials,
  colorSaturation,
  linearLuminance,
  MATERIAL_PRESET_EXTRA_KEY,
  MATERIAL_PRESET_SPECS,
  VALID_MATERIAL_PRESET_IDS,
  type MaterialPresetId,
} from './material-presets'

export type AssetValidationMode = 'cabinet' | 'pedia' | 'scene'

export const TRIANGLE_BUDGETS: Record<AssetValidationMode, number> = {
  cabinet: 8_000,
  pedia: 22_000,
  scene: 200_000,
}

export const SCENE_MAX_VRAM_MIB = 350

export interface AssetValidationOptions {
  readonly mode?: AssetValidationMode
  readonly requireSemanticAnchor?: boolean
  readonly baseDir?: string
  readonly expectedTerminals?: readonly string[]
  readonly expectedExplosionParts?: readonly string[]
  readonly expectedPivotParentParts?: Readonly<Record<string, string>>
  readonly requireActionAnchor?: boolean
  /** Enforce the 7 industrial PBR material presets & zero KHR_materials_transmission (`DESIGN.md` §6.1). Defaults to true for non-fixture assets. */
  readonly validateMaterialPresets?: boolean
}

export interface AssetValidationIssue {
  readonly severity: 'error' | 'warning'
  readonly code:
    | 'triangle_budget_exceeded'
    | 'malformed_semantic_anchor'
    | 'duplicate_semantic_anchor'
    | 'missing_required_anchor'
    | 'missing_contract_terminal'
    | 'missing_explosion_part'
    | 'empty_explosion_part'
    | 'missing_action_anchor'
    | 'misplaced_action_pivot'
    | 'empty_action_pivot'
    | 'missing_provenance_entry'
    | 'provenance_hash_mismatch'
    | 'missing_source_manifest_entry'
    | 'scene_budget_exceeded'
    | 'forbidden_transmission_extension'
    | 'unclassified_material_preset'
    | 'material_preset_out_of_range'
    | 'overexposed_white_plastic'
  readonly message: string
}

export interface AssetValidationReport {
  readonly filePath: string
  readonly mode: AssetValidationMode
  readonly isFixture: boolean
  readonly triangleCount: number
  readonly maxTriangles: number
  readonly estimatedVramBytes: number
  readonly anchors: {
    readonly terminals: readonly string[]
    readonly mounts: readonly string[]
    readonly pivots: readonly string[]
    readonly parts: readonly string[]
    readonly emitters: readonly string[]
  }
  readonly issues: readonly AssetValidationIssue[]
  readonly ok: boolean
}

export interface AssetProvenanceRecord {
  readonly outputPath: string
  readonly mode: AssetValidationMode
  readonly catalogId?: string
  readonly engineKind?: CircuitComponentKind
  readonly sourceVendor: string
  readonly sourceModel: string
  readonly sourceUrl: string
  readonly license: string
  readonly sourceSha256: string
  readonly outputSha256: string
  readonly triangleCount: number
}

export interface AssetManifest {
  readonly schemaVersion: 1
  readonly materialPipelineVersion?: string
  readonly generatedAt: string
  readonly environment?: {
    readonly outputPath: string
    readonly sourceVendor: string
    readonly sourceModel: string
    readonly sourceUrl: string
    readonly license: string
    readonly sha256: string
  }
  readonly assets: readonly AssetProvenanceRecord[]
}

const VALID_TERM_RE = /^TERM__[A-Za-z0-9_]+$/
const VALID_MOUNT_RE = /^MOUNT__DIN35(?:_[A-Za-z0-9_]+)?$/
const VALID_PIVOT_RE = /^PIVOT__[A-Za-z0-9_]+$/
const VALID_PART_RE = /^PART__L\d+_[A-Za-z0-9_]+$/
const VALID_EMIT_RE = /^EMIT__[A-Za-z0-9_]+$/
const VALID_ANCHOR_RE = /^ANCHOR__[A-Za-z0-9_]+$/

const SUSPICIOUS_PREFIX_RE = /^(TERM|MOUNT|PIVOT|PART|EMIT|ANCHOR)_/

const RUNTIME_HELPER_SPECS: Readonly<Record<string, CircuitDeviceSpec>> = {
  'source-pwr': { id: 'src', designator: 'PWR', kind: 'THREE_PHASE_SOURCE' },
  'indicator-lamp': { id: 'hl1', designator: 'HL1', kind: 'INDICATOR_LAMP' },
  'rectifier-vc': { id: 'vc', designator: 'VC', kind: 'BRIDGE_RECTIFIER' },
  'resistor-r': { id: 'r1', designator: 'R1', kind: 'RESISTOR' },
  'fuse-rt18-1p': { id: 'fu2', designator: 'FU2', kind: 'FUSE', fusePoles: 1 },
}

const CABINET_ASSET_KEY_BY_ENGINE_KIND: Readonly<Record<CircuitComponentKind, string>> = {
  THREE_PHASE_SOURCE: 'source-pwr',
  DC_POWER_SUPPLY: 'psu-24v',
  MCB_3P: 'mcb-3p',
  FUSE: 'fuse-rt18',
  CONTACTOR: 'contactor-ac',
  RELAY: 'relay-ka',
  TIMER_RELAY: 'timer-kt',
  THERMAL_RELAY: 'thermal-relay-fr',
  PUSH_BUTTON: 'push-button-sb',
  SELECTOR_SWITCH: 'selector-switch-sa',
  LIMIT_SWITCH: 'limit-switch-sq',
  INDICATOR_LAMP: 'indicator-lamp',
  TRANSFORMER: 'transformer-tc',
  BRIDGE_RECTIFIER: 'rectifier-vc',
  RESISTOR: 'resistor-r',
  TERMINAL_BLOCK: 'terminal-block-xt',
  MOTOR_3P: 'motor-3ph',
  VFD: 'vfd-general',
  POWER_METER_3P: 'meter-power-3p',
}

function countPrimitiveTriangles(mode: number, vertexCount: number): number {
  if (vertexCount <= 0) return 0
  // glTF primitive modes: 4 = TRIANGLES, 5 = TRIANGLE_STRIP, 6 = TRIANGLE_FAN
  if (mode === 4) return Math.floor(vertexCount / 3)
  if (mode === 5 || mode === 6) return Math.max(0, vertexCount - 2)
  return 0
}

function countMeshTriangles(mesh: Mesh): number {
  let total = 0
  for (const prim of mesh.listPrimitives()) {
    const indices = prim.getIndices()
    const position = prim.getAttribute('POSITION')
    const count = indices ? indices.getCount() : position ? position.getCount() : 0
    total += countPrimitiveTriangles(prim.getMode(), count)
  }
  return total
}

function getGpuInstanceMultiplier(node: GltfNode): number {
  const ext = node.getExtension('EXT_mesh_gpu_instancing') as
    | { getAttribute?: (semantic: string) => { getCount(): number } | null }
    | null
  if (!ext || typeof ext.getAttribute !== 'function') return 1
  const attr =
    ext.getAttribute('TRANSLATION') ?? ext.getAttribute('ROTATION') ?? ext.getAttribute('SCALE')
  return attr ? Math.max(1, attr.getCount()) : 1
}

function countSubtreeTriangles(node: GltfNode, meshCache: Map<Mesh, number>): number {
  let total = 0
  const mesh = node.getMesh()
  if (mesh) {
    let cached = meshCache.get(mesh)
    if (cached === undefined) {
      cached = countMeshTriangles(mesh)
      meshCache.set(mesh, cached)
    }
    total += cached * getGpuInstanceMultiplier(node)
  }
  for (const child of node.listChildren()) {
    total += countSubtreeTriangles(child, meshCache)
  }
  return total
}

/**
 * Counts rendered triangles by traversing scene node instances rather than raw
 * mesh definitions. Shared meshes (e.g. CAD screws/terminals instanced across
 * multiple nodes) are summed per instance; unreferenced orphan meshes count 0.
 */
export function countDocumentTriangles(doc: Document): number {
  const meshCache = new Map<Mesh, number>()
  let total = 0
  for (const scene of doc.getRoot().listScenes()) {
    for (const rootNode of scene.listChildren()) {
      total += countSubtreeTriangles(rootNode, meshCache)
    }
  }
  return total
}

/**
 * Estimates uncompressed GPU vertex/index buffer + texture memory footprint in bytes.
 */
export function estimateDocumentVramBytes(doc: Document): number {
  let bytes = 0
  for (const acc of doc.getRoot().listAccessors()) {
    bytes += acc.getByteLength()
  }
  for (const tex of doc.getRoot().listTextures()) {
    const size = tex.getSize()
    if (size) {
      // Uncompressed RGBA8 + mipmap chain (~1.33x)
      bytes += Math.ceil(size[0] * size[1] * 4 * 1.33)
    } else {
      bytes += tex.getImage()?.byteLength ?? 0
    }
  }
  return bytes
}

/**
 * Infers budget mode solely from explicit asset-relative directory segments
 * (`pedia/`, `device-pedia/`, `scenes/`) or filename suffixes (`.pedia.glb`,
 * `.scene.glb`), never from arbitrary outer workspace directories such as
 * `packages/scene-3d/`.
 */
export function inferAssetModeFromPath(filePath: string, baseDir?: string): AssetValidationMode {
  const rel = baseDir ? relative(baseDir, filePath) : basename(filePath)
  const effectiveRel = rel.startsWith('..') ? basename(filePath) : rel
  const segments = effectiveRel.split(/[/\\]+/).map((s) => s.toLowerCase())
  const fileName = segments[segments.length - 1] ?? ''
  const dirSegments = segments.slice(0, -1)

  if (
    dirSegments.includes('pedia') ||
    dirSegments.includes('device-pedia') ||
    fileName.endsWith('.pedia.glb')
  ) {
    return 'pedia'
  }
  if (dirSegments.includes('scenes') || fileName.endsWith('.scene.glb')) {
    return 'scene'
  }
  return 'cabinet'
}

export const REQUIRED_BENCHMARK_SCENE_ASSETS: readonly string[] = [
  'seven-seg-display',
  'traffic-light',
  'traffic-intersection',
  'traffic-car',
  'traffic-taxi',
  'water-tower',
  'water-reservoir',
  'water-pump',
  'conveyor-belt',
  'workpiece-crate',
  'robot-arm-6axis',
  'mixing-tank',
  'reactor-vessel',
  'elevator-cabin',
  'surface-grinder',
  'gantry-frame',
  'stage-deck',
  'stage-spotlight',
  'stage-moving-head',
  'transfer-cart',
  'cardboard-carton',
  'pneumatic-pusher',
  'optical-scanner',
  'feed-hopper',
  'buzzer-podium',
  'shaft-structure',
  'fountain-basin',
  'plating-tank',
  'plating-basket',
  'plating-hoist',
  'rail-track',
  'sorting-bin',
  'sorting-chute',
  'parallel-gripper',
  'process-tube',
  'metal-workpiece',
]

const EXPECTED_PEDIA_PIVOT_PARENTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'fuse-rt18': {
    PIVOT__CARRIER: 'PART__L3_CERAMIC_FUSE_LINK',
  },
  'fuse-rt18-1p': {
    PIVOT__CARRIER: 'PART__L3_CERAMIC_FUSE_LINK',
  },
  'vfd-general': {
    PIVOT__KEYPAD: 'PART__L3_PU_KEYPAD',
  },
  'motor-3ph': {
    PIVOT__ROTOR: 'PART__L1_ROTOR_SHAFT',
    PIVOT__BOX_COVER: 'PART__L3_TERMINAL_BOX',
  },
}

export function deriveContractExpectationsForAsset(
  filePath: string,
  mode: AssetValidationMode,
): Pick<
  AssetValidationOptions,
  'expectedTerminals' | 'expectedExplosionParts' | 'expectedPivotParentParts' | 'requireActionAnchor'
> {
  const stem = basename(filePath)
    .replace(/\.pedia\.glb$/i, '')
    .replace(/\.scene\.glb$/i, '')
    .replace(/\.glb$/i, '')

  const normalizedPath = filePath.replace(/\\/g, '/')
  let pediaEntry = getDevicePediaById(stem)
  let matchedVariant = pediaEntry?.modelVariants?.find((v) =>
    normalizedPath.endsWith(v.modelGlbPath.replace(/\\/g, '/')),
  )
  if (!pediaEntry) {
    for (const candidate of DEVICE_PEDIA_CATALOG) {
      const hit = candidate.modelVariants?.find((v) =>
        normalizedPath.endsWith(v.modelGlbPath.replace(/\\/g, '/')),
      )
      if (hit) {
        pediaEntry = candidate
        matchedVariant = hit
        break
      }
    }
  }
  if (pediaEntry) {
    const resolvedVariant = matchedVariant ?? pediaEntry.modelVariants?.[0]
    const expectedTerminalAnchors = resolvedVariant
      ? resolvedVariant.terminalIds.map((id) => `TERM__${id}`)
      : pediaEntry.terminals.map((t) => t.anchorName)
    const supportsExplosion = resolvedVariant
      ? resolvedVariant.supportsExplosion
      : pediaEntry.supportsExplosion
    const explosionParts = resolvedVariant?.explosionParts ?? pediaEntry.explosionParts
    const supportsActionPreview = resolvedVariant
      ? resolvedVariant.supportsActionPreview
      : pediaEntry.supportsActionPreview
    return {
      expectedTerminals: expectedTerminalAnchors,
      expectedExplosionParts:
        mode === 'pedia' && supportsExplosion
          ? explosionParts.map((p) => p.nodeName)
          : undefined,
      expectedPivotParentParts:
        mode === 'pedia' ? EXPECTED_PEDIA_PIVOT_PARENTS[stem] : undefined,
      requireActionAnchor: mode === 'pedia' && supportsActionPreview,
    }
  }

  const helperSpec = RUNTIME_HELPER_SPECS[stem]
  if (helperSpec) {
    return {
      expectedTerminals: listDeviceTerminalIds(helperSpec).map((id) => `TERM__${id}`),
    }
  }

  return {}
}

function isDescendantNodeOf(node: GltfNode, ancestor: GltfNode): boolean {
  let cursor = node.getParentNode()
  while (cursor) {
    if (cursor === ancestor) return true
    cursor = cursor.getParentNode()
  }
  return false
}

export function validateGlbDocument(
  doc: Document,
  filePath: string,
  options: AssetValidationOptions = {},
): AssetValidationReport {
  const mode: AssetValidationMode = options.mode ?? 'cabinet'
  const requireSemanticAnchor = options.requireSemanticAnchor ?? mode === 'cabinet'
  const maxTriangles = TRIANGLE_BUDGETS[mode]
  const triangleCount = countDocumentTriangles(doc)
  const estimatedVramBytes = estimateDocumentVramBytes(doc)

  const terminals: string[] = []
  const mounts: string[] = []
  const pivots: string[] = []
  const parts: string[] = []
  const emitters: string[] = []
  const partNodes = new Map<string, GltfNode>()
  const pivotNodes = new Map<string, GltfNode>()
  const seenAnchors = new Set<string>()
  const issues: AssetValidationIssue[] = []

  if (triangleCount > maxTriangles) {
    issues.push({
      severity: 'error',
      code: 'triangle_budget_exceeded',
      message: `Triangle count ${triangleCount} exceeds ${mode} budget of ${maxTriangles}`,
    })
  }

  for (const node of doc.getRoot().listNodes()) {
    const name = node.getName().trim()
    if (!name) continue

    let matched = false
    if (VALID_TERM_RE.test(name)) {
      terminals.push(name)
      matched = true
    } else if (VALID_MOUNT_RE.test(name)) {
      mounts.push(name)
      matched = true
    } else if (VALID_PIVOT_RE.test(name)) {
      pivots.push(name)
      pivotNodes.set(name, node)
      matched = true
    } else if (VALID_PART_RE.test(name)) {
      parts.push(name)
      partNodes.set(name, node)
      matched = true
    } else if (VALID_EMIT_RE.test(name)) {
      emitters.push(name)
      matched = true
    } else if (VALID_ANCHOR_RE.test(name)) {
      matched = true
    } else if (SUSPICIOUS_PREFIX_RE.test(name)) {
      issues.push({
        severity: 'error',
        code: 'malformed_semantic_anchor',
        message: `Node "${name}" violates semantic anchor format (expected TERM__<id>, MOUNT__DIN35, PIVOT__<id>, PART__L<Depth>_<Name>, or EMIT__<id>)`,
      })
    }

    if (matched) {
      if (seenAnchors.has(name)) {
        issues.push({
          severity: 'error',
          code: 'duplicate_semantic_anchor',
          message: `Duplicate semantic anchor "${name}"`,
        })
      }
      seenAnchors.add(name)
    }
  }

  if (requireSemanticAnchor && terminals.length === 0 && mounts.length === 0) {
    issues.push({
      severity: 'error',
      code: 'missing_required_anchor',
      message: `Cabinet asset "${filePath}" must declare at least one TERM__* or MOUNT__DIN35 semantic anchor`,
    })
  }

  if (options.expectedTerminals) {
    const termSet = new Set(terminals)
    for (const reqTerm of options.expectedTerminals) {
      if (!termSet.has(reqTerm)) {
        issues.push({
          severity: 'error',
          code: 'missing_contract_terminal',
          message: `Missing required contract terminal anchor "${reqTerm}"`,
        })
      }
    }
  }

  if (options.expectedExplosionParts && options.expectedExplosionParts.length > 0) {
    const meshCache = new Map<Mesh, number>()
    for (const reqPart of options.expectedExplosionParts) {
      const node = partNodes.get(reqPart)
      if (!node) {
        issues.push({
          severity: 'error',
          code: 'missing_explosion_part',
          message: `Missing required explosion part node "${reqPart}"`,
        })
      } else {
        const partTris = countSubtreeTriangles(node, meshCache)
        if (partTris <= 0) {
          issues.push({
            severity: 'error',
            code: 'empty_explosion_part',
            message: `Explosion part "${reqPart}" contains 0 triangles (must wrap real mesh geometry)`,
          })
        }
      }
    }
  }

  if (options.requireActionAnchor && pivots.length === 0 && emitters.length === 0) {
    issues.push({
      severity: 'error',
      code: 'missing_action_anchor',
      message: `Action-preview pedia asset "${filePath}" must declare at least one PIVOT__* or EMIT__* anchor`,
    })
  }

  if (options.expectedPivotParentParts) {
    const meshCache = new Map<Mesh, number>()
    for (const [pivotName, expectedPartName] of Object.entries(options.expectedPivotParentParts)) {
      const pNode = pivotNodes.get(pivotName)
      const parentPart = partNodes.get(expectedPartName)
      if (!pNode) {
        issues.push({
          severity: 'error',
          code: 'missing_action_anchor',
          message: `Missing expected action pivot "${pivotName}" (expected under "${expectedPartName}")`,
        })
        continue
      }
      if (!parentPart || !isDescendantNodeOf(pNode, parentPart)) {
        const actualParent = pNode.getParentNode()?.getName() || '<scene-root>'
        issues.push({
          severity: 'error',
          code: 'misplaced_action_pivot',
          message: `Action pivot "${pivotName}" is mounted under "${actualParent}" instead of required part "${expectedPartName}"`,
        })
      }
      if (countSubtreeTriangles(pNode, meshCache) <= 0) {
        issues.push({
          severity: 'error',
          code: 'empty_action_pivot',
          message: `Action pivot "${pivotName}" contains 0 triangles (must wrap moving CAD geometry)`,
        })
      }
    }
  }

  const normalizedPath = filePath.replace(/\\/g, '/').toLowerCase()
  const isFixture = normalizedPath.includes('/fixtures/')
  const checkMaterials = options.validateMaterialPresets ?? !isFixture

  if (checkMaterials) {
    const usedExtNames = new Set(doc.getRoot().listExtensionsUsed().map((e) => e.extensionName))
    if (usedExtNames.has('KHR_materials_transmission')) {
      issues.push({
        severity: 'error',
        code: 'forbidden_transmission_extension',
        message: `Asset "${filePath}" declares forbidden KHR_materials_transmission extension (use standard alpha blend transparent_cover preset)`,
      })
    }

    const EPS = 1e-3
    for (const mat of collectReferencedMaterials(doc)) {
      const mName = mat.getName() || '<unnamed>'
      if (mat.getExtension('KHR_materials_transmission')) {
        issues.push({
          severity: 'error',
          code: 'forbidden_transmission_extension',
          message: `Material "${mName}" uses forbidden KHR_materials_transmission extension`,
        })
      }
      const extras = (mat.getExtras() ?? {}) as Record<string, unknown>
      const rawPreset = extras[MATERIAL_PRESET_EXTRA_KEY]
      if (typeof rawPreset !== 'string' || !VALID_MATERIAL_PRESET_IDS.has(rawPreset)) {
        issues.push({
          severity: 'error',
          code: 'unclassified_material_preset',
          message: `Material "${mName}" is missing valid extras.${MATERIAL_PRESET_EXTRA_KEY} (expected one of 7 DESIGN.md §6.1 presets)`,
        })
        continue
      }
      const spec = MATERIAL_PRESET_SPECS[rawPreset as MaterialPresetId]
      const rough = mat.getRoughnessFactor()
      const metal = mat.getMetallicFactor()
      if (rough < spec.roughnessMin - EPS || rough > spec.roughnessMax + EPS) {
        issues.push({
          severity: 'error',
          code: 'material_preset_out_of_range',
          message: `Material "${mName}" (${spec.id}) roughness=${rough.toFixed(3)} outside [${spec.roughnessMin}, ${spec.roughnessMax}]`,
        })
      }
      if (metal < spec.metalnessMin - EPS || metal > spec.metalnessMax + EPS) {
        issues.push({
          severity: 'error',
          code: 'material_preset_out_of_range',
          message: `Material "${mName}" (${spec.id}) metalness=${metal.toFixed(3)} outside [${spec.metalnessMin}, ${spec.metalnessMax}]`,
        })
      }
      if (
        spec.id === 'industrial_plastic' &&
        !mat.getBaseColorTexture() &&
        spec.maxNeutralLinearLuminance !== undefined
      ) {
        const [r, g, b] = mat.getBaseColorFactor()
        const sat = colorSaturation(r!, g!, b!)
        const lum = linearLuminance(r!, g!, b!)
        if (sat < 0.22 && lum > spec.maxNeutralLinearLuminance + EPS) {
          issues.push({
            severity: 'error',
            code: 'overexposed_white_plastic',
            message: `Material "${mName}" (industrial_plastic) linear luminance=${lum.toFixed(3)} exceeds cap ${spec.maxNeutralLinearLuminance}`,
          })
        }
      }
    }
  }

  return {
    filePath,
    mode,
    isFixture,
    triangleCount,
    maxTriangles,
    estimatedVramBytes,
    anchors: { terminals, mounts, pivots, parts, emitters },
    issues,
    ok: issues.every((i) => i.severity !== 'error'),
  }
}

let sharedNodeIo: NodeIO | null = null

async function getNodeIo(): Promise<NodeIO> {
  if (!sharedNodeIo) {
    await MeshoptDecoder.ready
    sharedNodeIo = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
  }
  return sharedNodeIo
}

export async function validateGlbFile(
  filePath: string,
  options: AssetValidationOptions = {},
): Promise<AssetValidationReport> {
  const io = await getNodeIo()
  const doc = await io.read(filePath)
  const inferredMode: AssetValidationMode =
    options.mode ?? inferAssetModeFromPath(filePath, options.baseDir)
  const isFixture = filePath.replace(/\\/g, '/').toLowerCase().includes('/fixtures/')
  const derived = isFixture ? {} : deriveContractExpectationsForAsset(filePath, inferredMode)
  return validateGlbDocument(doc, filePath, {
    ...derived,
    ...options,
    mode: inferredMode,
  })
}

interface DiscoveredGlb {
  readonly filePath: string
  readonly baseDir: string
  readonly isFixture: boolean
}

function collectGlbFiles(roots: readonly { readonly dir: string; readonly isFixture: boolean }[]): DiscoveredGlb[] {
  const found: DiscoveredGlb[] = []
  const visit = (target: string, baseDir: string, isFixture: boolean): void => {
    let st
    try {
      st = statSync(target)
    } catch {
      return
    }
    if (st.isFile()) {
      if (extname(target).toLowerCase() === '.glb') {
        found.push({ filePath: target, baseDir, isFixture })
      }
      return
    }
    if (st.isDirectory()) {
      for (const entry of readdirSync(target)) {
        visit(resolve(target, entry), baseDir, isFixture)
      }
    }
  }
  for (const r of roots) visit(r.dir, r.dir, r.isFixture)
  return found.sort((a, b) => a.filePath.localeCompare(b.filePath))
}

function loadManifest(repoRoot: string): AssetManifest | null {
  const manifestPath = resolve(repoRoot, 'assets-pipeline/asset-manifest.json')
  if (!existsSync(manifestPath)) return null
  return JSON.parse(readFileSync(manifestPath, 'utf-8')) as AssetManifest
}

interface SourcesManifestEntry {
  readonly key: string
  readonly url: string
  readonly sha256: string
}

function loadSourcesManifest(repoRoot: string): readonly SourcesManifestEntry[] | null {
  const sourcesPath = resolve(repoRoot, 'assets-pipeline/sources-manifest.json')
  if (!existsSync(sourcesPath)) return null
  return JSON.parse(readFileSync(sourcesPath, 'utf-8')) as SourcesManifestEntry[]
}

async function runCli(): Promise<void> {
  const args = process.argv.slice(2)
  const scriptDir = resolve(fileURLToPath(import.meta.url), '..')
  const repoRoot = resolve(scriptDir, '../..')

  const roots =
    args.length > 0
      ? args.map((p) => {
          const abs = resolve(p)
          return {
            dir: abs,
            isFixture: abs.replace(/\\/g, '/').toLowerCase().includes('/fixtures'),
          }
        })
      : [
          { dir: resolve(repoRoot, 'assets'), isFixture: false },
          { dir: resolve(scriptDir, '../fixtures'), isFixture: true },
        ]

  const files = collectGlbFiles(roots)
  if (files.length === 0) {
    console.error('[validate-assets] FAIL: No .glb files found in target directories.')
    process.exitCode = 1
    return
  }

  const manifest = loadManifest(repoRoot)
  const manifestByOutput = new Map<string, AssetProvenanceRecord>(
    (manifest?.assets ?? []).map((rec) => [rec.outputPath.replace(/\\/g, '/'), rec]),
  )
  const sourcesManifest = loadSourcesManifest(repoRoot)
  const sourceByUrlAndSha = new Set(
    (sourcesManifest ?? []).map((s) => `${s.url}::${s.sha256.toLowerCase()}`),
  )

  let failed = 0
  let productionCount = 0
  let fixtureCount = 0
  const cabinetReportsByStem = new Map<string, AssetValidationReport>()
  const sceneReportsByStem = new Map<string, AssetValidationReport>()
  let totalProductionVramBytes = 0

  for (const { filePath, baseDir, isFixture } of files) {
    const report = await validateGlbFile(filePath, { baseDir })
    const relFromRepo = relative(repoRoot, filePath).replace(/\\/g, '/')
    const extraIssues: AssetValidationIssue[] = []

    if (isFixture) {
      fixtureCount += 1
    } else {
      productionCount += 1
      totalProductionVramBytes += report.estimatedVramBytes
      if (report.mode === 'cabinet') {
        const stem = basename(filePath).replace(/\.glb$/i, '')
        cabinetReportsByStem.set(stem, report)
      } else if (report.mode === 'scene') {
        const stem = basename(filePath).replace(/\.scene\.glb$/i, '').replace(/\.glb$/i, '')
        sceneReportsByStem.set(stem, report)
      }
      if (args.length === 0) {
        const prov = manifestByOutput.get(relFromRepo)
        if (!prov || !prov.sourceVendor || !prov.sourceUrl || !prov.license) {
          extraIssues.push({
            severity: 'error',
            code: 'missing_provenance_entry',
            message: `Production asset "${relFromRepo}" is missing verified provenance in assets-pipeline/asset-manifest.json`,
          })
        } else {
          const actualSha = createHash('sha256').update(readFileSync(filePath)).digest('hex')
          if (prov.outputSha256 && actualSha !== prov.outputSha256.toLowerCase()) {
            extraIssues.push({
              severity: 'error',
              code: 'provenance_hash_mismatch',
              message: `Output SHA-256 mismatch for "${relFromRepo}": manifest=${prov.outputSha256}, disk=${actualSha}`,
            })
          }
          if (
            sourcesManifest &&
            !sourceByUrlAndSha.has(`${prov.sourceUrl}::${prov.sourceSha256.toLowerCase()}`)
          ) {
            extraIssues.push({
              severity: 'error',
              code: 'missing_source_manifest_entry',
              message: `Asset "${relFromRepo}" source (${prov.sourceUrl}) is not registered in reproducible assets-pipeline/sources-manifest.json`,
            })
          }
        }
      }
    }

    const allIssues = [...report.issues, ...extraIssues]
    const ok = allIssues.every((i) => i.severity !== 'error')
    const status = ok ? 'PASS' : 'FAIL'
    const tag = isFixture ? 'fixture' : 'prod'
    console.log(
      `[${status}] [${tag}] ${relFromRepo} (${report.mode}, ${report.triangleCount}/${report.maxTriangles} tris, TERM=${report.anchors.terminals.length}, MOUNT=${report.anchors.mounts.length}, PIVOT=${report.anchors.pivots.length}, PART=${report.anchors.parts.length}, EMIT=${report.anchors.emitters.length})`,
    )
    for (const issue of allIssues) {
      console.error(`  - [${issue.severity}] ${issue.code}: ${issue.message}`)
    }
    if (!ok) failed += 1
  }

  if (args.length === 0) {
    if (productionCount === 0) {
      console.error('[FAIL] Zero production .glb assets found under assets/ (fixtures do not count).')
      failed += 1
    }

    // Verify all E-01..E-08 labs fit within <= 200,000 tris & <= 350 MiB VRAM budget
    const labs: readonly StandardElectricalLabId[] = [
      'E-01',
      'E-02',
      'E-03',
      'E-04',
      'E-05',
      'E-06',
      'E-07',
      'E-08',
    ]
    let worstLabId = ''
    let worstLabTris = 0
    for (const labId of labs) {
      const tpl = buildStandardElectricalLabNetlist(labId)
      let labTris = 0
      for (const dev of tpl.devices) {
        const key =
          dev.kind === 'FUSE' && (dev.fusePoles ?? 1) === 1
            ? 'fuse-rt18-1p'
            : CABINET_ASSET_KEY_BY_ENGINE_KIND[dev.kind]
        const rep = cabinetReportsByStem.get(key)
        if (!rep) {
          console.error(
            `[FAIL] Lab ${labId} requires cabinet asset "assets/cabinet/${key}.glb" for device ${dev.designator} (${dev.kind}), which is missing.`,
          )
          failed += 1
        } else {
          labTris += rep.triangleCount
        }
      }
      if (labTris > worstLabTris) {
        worstLabTris = labTris
        worstLabId = labId
      }
      if (labTris > TRIANGLE_BUDGETS.scene) {
        console.error(
          `[FAIL] Lab ${labId} combined cabinet triangles ${labTris} exceeds scene budget ${TRIANGLE_BUDGETS.scene}`,
        )
        failed += 1
      }
    }

    if (!sourcesManifest || sourcesManifest.length === 0) {
      console.error('[FAIL] Reproducible source catalog assets-pipeline/sources-manifest.json is missing or empty.')
      failed += 1
    }

    for (const sceneStem of REQUIRED_BENCHMARK_SCENE_ASSETS) {
      if (!sceneReportsByStem.has(sceneStem)) {
        console.error(
          `[FAIL] Benchmark automation scene requires ready-made equipment asset "assets/scenes/${sceneStem}.glb", which is missing.`,
        )
        failed += 1
      }
    }

    const totalVramMiB = totalProductionVramBytes / (1024 * 1024)
    if (totalVramMiB > SCENE_MAX_VRAM_MIB) {
      console.error(
        `[FAIL] Total production asset estimated VRAM ${totalVramMiB.toFixed(2)} MiB exceeds ${SCENE_MAX_VRAM_MIB} MiB`,
      )
      failed += 1
    }

    // Enforce full 38/38 Device Pedia production model coverage
    const installedPediaCount = DEVICE_PEDIA_CATALOG.filter((entry) =>
      existsSync(resolve(repoRoot, entry.pediaGlbPath)),
    ).length
    if (installedPediaCount < DEVICE_PEDIA_CATALOG.length) {
      console.error(
        `[FAIL] Device Pedia production models incomplete: ${installedPediaCount}/${DEVICE_PEDIA_CATALOG.length}`,
      )
      failed += 1
    }
    console.log(
      `[SUMMARY] production=${productionCount} (pedia=${installedPediaCount}/${DEVICE_PEDIA_CATALOG.length}, scenes=${sceneReportsByStem.size}/${REQUIRED_BENCHMARK_SCENE_ASSETS.length}), fixtures=${fixtureCount} (excluded from production), worstLab=${worstLabId}(${worstLabTris}/${TRIANGLE_BUDGETS.scene} tris), estVram=${totalVramMiB.toFixed(2)}/${SCENE_MAX_VRAM_MIB} MiB`,
    )
  }

  if (failed > 0) {
    process.exitCode = 1
  }
}

const isMain =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))

if (isMain) {
  void runCli()
}
