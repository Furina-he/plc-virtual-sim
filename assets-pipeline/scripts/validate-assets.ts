import { readdirSync, statSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Document, NodeIO } from '@gltf-transform/core'

export type AssetValidationMode = 'cabinet' | 'pedia' | 'scene'

export const TRIANGLE_BUDGETS: Record<AssetValidationMode, number> = {
  cabinet: 3_500,
  pedia: 15_000,
  scene: 200_000,
}

export interface AssetValidationOptions {
  readonly mode?: AssetValidationMode
  readonly requireSemanticAnchor?: boolean
}

export interface AssetValidationIssue {
  readonly severity: 'error' | 'warning'
  readonly code:
    | 'triangle_budget_exceeded'
    | 'malformed_semantic_anchor'
    | 'duplicate_semantic_anchor'
    | 'missing_required_anchor'
  readonly message: string
}

export interface AssetValidationReport {
  readonly filePath: string
  readonly mode: AssetValidationMode
  readonly triangleCount: number
  readonly maxTriangles: number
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

const VALID_TERM_RE = /^TERM__[A-Za-z0-9_]+$/
const VALID_MOUNT_RE = /^MOUNT__DIN35(?:_[A-Za-z0-9_]+)?$/
const VALID_PIVOT_RE = /^PIVOT__[A-Za-z0-9_]+$/
const VALID_PART_RE = /^PART__L\d+_[A-Za-z0-9_]+$/
const VALID_EMIT_RE = /^EMIT__[A-Za-z0-9_]+$/

const SUSPICIOUS_PREFIX_RE = /^(TERM|MOUNT|PIVOT|PART|EMIT)_/

function countPrimitiveTriangles(mode: number, vertexCount: number): number {
  if (vertexCount <= 0) return 0
  // glTF primitive modes: 4 = TRIANGLES, 5 = TRIANGLE_STRIP, 6 = TRIANGLE_FAN
  if (mode === 4) return Math.floor(vertexCount / 3)
  if (mode === 5 || mode === 6) return Math.max(0, vertexCount - 2)
  return 0
}

export function countDocumentTriangles(doc: Document): number {
  let total = 0
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const indices = prim.getIndices()
      const position = prim.getAttribute('POSITION')
      const count = indices ? indices.getCount() : position ? position.getCount() : 0
      total += countPrimitiveTriangles(prim.getMode(), count)
    }
  }
  return total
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

  const terminals: string[] = []
  const mounts: string[] = []
  const pivots: string[] = []
  const parts: string[] = []
  const emitters: string[] = []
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
      matched = true
    } else if (VALID_PART_RE.test(name)) {
      parts.push(name)
      matched = true
    } else if (VALID_EMIT_RE.test(name)) {
      emitters.push(name)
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

  return {
    filePath,
    mode,
    triangleCount,
    maxTriangles,
    anchors: { terminals, mounts, pivots, parts, emitters },
    issues,
    ok: issues.every((i) => i.severity !== 'error'),
  }
}

export async function validateGlbFile(
  filePath: string,
  options: AssetValidationOptions = {},
): Promise<AssetValidationReport> {
  const io = new NodeIO()
  const doc = await io.read(filePath)
  const inferredMode: AssetValidationMode =
    options.mode ??
    (filePath.includes('pedia') ? 'pedia' : filePath.includes('scene') ? 'scene' : 'cabinet')
  return validateGlbDocument(doc, filePath, { ...options, mode: inferredMode })
}

function collectGlbFiles(roots: readonly string[]): string[] {
  const found: string[] = []
  const visit = (target: string): void => {
    let st
    try {
      st = statSync(target)
    } catch {
      return
    }
    if (st.isFile()) {
      if (extname(target).toLowerCase() === '.glb') found.push(target)
      return
    }
    if (st.isDirectory()) {
      for (const entry of readdirSync(target)) {
        visit(resolve(target, entry))
      }
    }
  }
  for (const r of roots) visit(r)
  return found.sort()
}

async function runCli(): Promise<void> {
  const args = process.argv.slice(2)
  const scriptDir = resolve(fileURLToPath(import.meta.url), '..')
  const defaultRoots = [resolve(scriptDir, '../fixtures'), resolve(scriptDir, '../../assets')]
  const targets = args.length > 0 ? args.map((p) => resolve(p)) : defaultRoots
  const files = collectGlbFiles(targets)

  if (files.length === 0) {
    console.log('[validate-assets] No .glb files found in target directories.')
    return
  }

  let failed = 0
  for (const file of files) {
    const report = await validateGlbFile(file)
    const status = report.ok ? 'PASS' : 'FAIL'
    console.log(
      `[${status}] ${report.filePath} (${report.mode}, ${report.triangleCount}/${report.maxTriangles} tris, TERM=${report.anchors.terminals.length}, MOUNT=${report.anchors.mounts.length}, PIVOT=${report.anchors.pivots.length}, PART=${report.anchors.parts.length}, EMIT=${report.anchors.emitters.length})`,
    )
    for (const issue of report.issues) {
      console.error(`  - [${issue.severity}] ${issue.code}: ${issue.message}`)
    }
    if (!report.ok) failed += 1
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
