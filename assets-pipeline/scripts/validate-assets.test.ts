import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { Document } from '@gltf-transform/core'
import { KHRMaterialsTransmission } from '@gltf-transform/extensions'
import { describe, expect, it } from 'vitest'
import { runAtomicRecalibrationBatch } from './process-assets'
import {
  countDocumentTriangles,
  inferAssetModeFromPath,
  REQUIRED_BENCHMARK_SCENE_ASSETS,
  validateGlbDocument,
  validateGlbFile,
  type AssetManifest,
} from './validate-assets'

function buildSyntheticDoc(triangleCount: number, nodeNames: string[]): Document {
  const doc = new Document()
  const buffer = doc.createBuffer()
  const scene = doc.createScene('Scene')

  if (triangleCount > 0) {
    const positions = new Float32Array(triangleCount * 3 * 3)
    const accessor = doc.createAccessor('pos').setType('VEC3').setArray(positions).setBuffer(buffer)
    const prim = doc.createPrimitive().setAttribute('POSITION', accessor)
    const mesh = doc.createMesh('Body').addPrimitive(prim)
    const meshNode = doc.createNode('PART__L0_BODY').setMesh(mesh)
    scene.addChild(meshNode)
  }

  for (const name of nodeNames) {
    scene.addChild(doc.createNode(name))
  }
  return doc
}

describe('.glb asset validator', () => {
  it('passes valid cabinet component within 8,000 triangle budget and valid semantic anchors', () => {
    const doc = buildSyntheticDoc(120, [
      'TERM__L1',
      'TERM__T1',
      'MOUNT__DIN35',
      'PIVOT__HANDLE',
      'EMIT__TRIP',
    ])
    const report = validateGlbDocument(doc, 'breaker.glb', { mode: 'cabinet' })
    expect(report.ok).toBe(true)
    expect(report.triangleCount).toBe(120)
    expect(report.anchors.terminals).toEqual(['TERM__L1', 'TERM__T1'])
    expect(report.anchors.mounts).toEqual(['MOUNT__DIN35'])
    expect(report.anchors.pivots).toEqual(['PIVOT__HANDLE'])
    expect(report.anchors.parts).toEqual(['PART__L0_BODY'])
    expect(report.anchors.emitters).toEqual(['EMIT__TRIP'])
  })

  it('counts triangles per scene instance (shared meshes multiply, unreferenced meshes count 0)', () => {
    const doc = new Document()
    const buffer = doc.createBuffer()
    const scene = doc.createScene('Scene')

    // One 900-tri screw mesh instanced 10 times => 9,000 rendered triangles (> 8,000 cabinet budget)
    const screwPos = new Float32Array(900 * 3 * 3)
    const screwAcc = doc.createAccessor('screwPos').setType('VEC3').setArray(screwPos).setBuffer(buffer)
    const screwMesh = doc.createMesh('Screw').addPrimitive(doc.createPrimitive().setAttribute('POSITION', screwAcc))
    for (let i = 0; i < 10; i++) {
      scene.addChild(doc.createNode(`Screw_${i}`).setMesh(screwMesh))
    }

    // One orphan 5,000-tri mesh NOT attached to any scene node => must NOT inflate triangle count
    const orphanPos = new Float32Array(5_000 * 3 * 3)
    const orphanAcc = doc.createAccessor('orphanPos').setType('VEC3').setArray(orphanPos).setBuffer(buffer)
    doc.createMesh('OrphanMesh').addPrimitive(doc.createPrimitive().setAttribute('POSITION', orphanAcc))

    scene.addChild(doc.createNode('TERM__L1'))
    scene.addChild(doc.createNode('MOUNT__DIN35'))

    expect(countDocumentTriangles(doc)).toBe(9_000)
    const report = validateGlbDocument(doc, 'instanced-screws.glb', { mode: 'cabinet' })
    expect(report.ok).toBe(false)
    expect(report.triangleCount).toBe(9_000)
    expect(report.issues.some((i) => i.code === 'triangle_budget_exceeded')).toBe(true)
  })

  it('infers budget mode strictly from asset-relative directories or suffixes, not outer paths', () => {
    // Component under packages/scene-3d/ must NOT be misclassified as a 200k scene!
    expect(
      inferAssetModeFromPath(
        'D:/repo/packages/scene-3d/fixtures/breaker-qf1.glb',
        'D:/repo/packages/scene-3d/fixtures',
      ),
    ).toBe('cabinet')
    expect(inferAssetModeFromPath('D:/repo/packages/scene-3d/fixtures/breaker-qf1.glb')).toBe(
      'cabinet',
    )
    expect(inferAssetModeFromPath('D:/repo/assets/pedia/breaker-qf1.glb', 'D:/repo/assets')).toBe(
      'pedia',
    )
    expect(inferAssetModeFromPath('D:/repo/assets/scenes/A-03-traffic.glb', 'D:/repo/assets')).toBe(
      'scene',
    )
    expect(inferAssetModeFromPath('D:/repo/packages/scene-3d/breaker.pedia.glb')).toBe('pedia')
    expect(inferAssetModeFromPath('D:/repo/packages/scene-3d/A-03.scene.glb')).toBe('scene')
  })

  it('rejects cabinet model exceeding 8,000 triangles while allowing pedia high-poly <= 22,000', () => {
    const doc = buildSyntheticDoc(9_000, ['TERM__L1', 'MOUNT__DIN35'])
    const cabinetReport = validateGlbDocument(doc, 'heavy.glb', { mode: 'cabinet' })
    expect(cabinetReport.ok).toBe(false)
    expect(cabinetReport.issues.some((i) => i.code === 'triangle_budget_exceeded')).toBe(true)

    const pediaReport = validateGlbDocument(doc, 'heavy-pedia.glb', { mode: 'pedia' })
    expect(pediaReport.ok).toBe(true)
  })

  it('rejects malformed or duplicate semantic anchors and missing required cabinet anchors', () => {
    const doc = buildSyntheticDoc(10, ['TERM_BAD', 'PART__NOLEVEL', 'TERM__L1', 'TERM__L1'])
    const report = validateGlbDocument(doc, 'malformed.glb', { mode: 'cabinet' })
    expect(report.ok).toBe(false)
    expect(report.issues.some((i) => i.code === 'malformed_semantic_anchor')).toBe(true)
    expect(report.issues.some((i) => i.code === 'duplicate_semantic_anchor')).toBe(true)

    const emptyAnchorsDoc = buildSyntheticDoc(10, [])
    const missingReport = validateGlbDocument(emptyAnchorsDoc, 'no-anchors.glb', { mode: 'cabinet' })
    expect(missingReport.ok).toBe(false)
    expect(missingReport.issues.some((i) => i.code === 'missing_required_anchor')).toBe(true)
  })

  it('rejects misplaced action pivot (e.g. PIVOT__KEYPAD under PART__L2 instead of PART__L3_PU_KEYPAD)', () => {
    const doc = new Document()
    const buf = doc.createBuffer()
    const scene = doc.createScene('Scene')
    const pos = doc.createAccessor().setType('VEC3').setArray(new Float32Array(9)).setBuffer(buf)
    const mesh = doc.createMesh('Panel').addPrimitive(doc.createPrimitive().setAttribute('POSITION', pos))
    const l2 = doc.createNode('PART__L2_TERMINAL_BAY')
    const l3 = doc.createNode('PART__L3_PU_KEYPAD').setMesh(mesh)
    const pivot = doc.createNode('PIVOT__KEYPAD').setMesh(mesh)
    l2.addChild(pivot) // Wrong parent!
    scene.addChild(l2)
    scene.addChild(l3)

    const report = validateGlbDocument(doc, 'vfd-general.pedia.glb', {
      mode: 'pedia',
      expectedExplosionParts: ['PART__L2_TERMINAL_BAY', 'PART__L3_PU_KEYPAD'],
      expectedPivotParentParts: { PIVOT__KEYPAD: 'PART__L3_PU_KEYPAD' },
      requireActionAnchor: true,
    })
    expect(report.ok).toBe(false)
    expect(report.issues.some((i) => i.code === 'misplaced_action_pivot')).toBe(true)
  })

  it('validates production .glb assets, Lenze VFD pivot hierarchy, and reproducible sources manifest', async () => {
    const repoRoot = resolve(import.meta.dirname, '../..')
    const manifestPath = resolve(repoRoot, 'assets-pipeline/asset-manifest.json')
    const sourcesPath = resolve(repoRoot, 'assets-pipeline/sources-manifest.json')
    expect(existsSync(manifestPath)).toBe(true)
    expect(existsSync(sourcesPath)).toBe(true)

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      assets: Array<{
        outputPath: string
        mode: 'cabinet' | 'pedia' | 'scene'
        sourceVendor: string
        sourceModel: string
        license: string
        sourceUrl: string
        sourceSha256: string
      }>
    }
    const sources = JSON.parse(readFileSync(sourcesPath, 'utf8')) as Array<{
      key: string
      url: string
      sha256: string
    }>
    const sourceKeySet = new Set(sources.map((s) => `${s.url}::${s.sha256.toLowerCase()}`))
    expect(manifest.assets.length).toBeGreaterThanOrEqual(119)
    const gripper = readFileSync(resolve(repoRoot, 'assets/scenes/parallel-gripper.glb'))
    const gltf = JSON.parse(gripper.toString('utf8', 20, 20 + gripper.readUInt32LE(12))) as {
      nodes: Array<{ name?: string; mesh?: number }>
    }
    for (const name of ['GRIPPER_BODY', 'JAW_LEFT', 'JAW_RIGHT']) {
      expect(gltf.nodes.filter((node) => node.name === name && node.mesh !== undefined)).toHaveLength(1)
    }
    const pusher = readFileSync(resolve(repoRoot, 'assets/scenes/pneumatic-pusher.glb'))
    const cylinder = JSON.parse(pusher.toString('utf8', 20, 20 + pusher.readUInt32LE(12))) as {
      nodes: Array<{ name?: string; mesh?: number }>
      meshes: Array<{ name?: string }>
    }
    const movingParts = cylinder.nodes.map((node) => node.name ?? cylinder.meshes[node.mesh ?? -1]?.name)
    for (const name of ['Chrome_piston_rod', 'Rod_nut_M16x1.5']) {
      expect(movingParts.filter((part) => part === name)).toHaveLength(1)
    }
    expect(manifest.assets.filter((a) => a.mode === 'pedia')).toHaveLength(39)
    expect(manifest.assets.filter((a) => a.mode === 'scene')).toHaveLength(36)

    for (const item of manifest.assets) {
      expect(item.license.length).toBeGreaterThan(0)
      expect(item.sourceUrl.startsWith('https://')).toBe(true)
      expect(
        sourceKeySet.has(`${item.sourceUrl}::${item.sourceSha256.toLowerCase()}`),
        `${item.outputPath} source must be registered in sources-manifest.json`,
      ).toBe(true)
      const absPath = resolve(repoRoot, item.outputPath)
      expect(existsSync(absPath)).toBe(true)
      const report = await validateGlbFile(absPath, {
        mode: item.mode,
        baseDir: resolve(repoRoot, 'assets'),
      })
      expect(report.ok, `${item.outputPath}: ${JSON.stringify(report.issues)}`).toBe(true)
    }

    // Verify vfd-general uses authentic Lenze SMVector VFD CAD (NOT softstarter) & PIVOT__KEYPAD under PART__L3_PU_KEYPAD
    const vfdManifest = manifest.assets.find((a) => a.outputPath === 'assets/pedia/vfd-general.pedia.glb')
    expect(vfdManifest?.sourceVendor).toContain('Lenze')
    expect(vfdManifest?.sourceModel).toContain('Frequency Inverter')
    const vfdReport = await validateGlbFile(
      resolve(repoRoot, 'assets/pedia/vfd-general.pedia.glb'),
      { mode: 'pedia', baseDir: resolve(repoRoot, 'assets') },
    )
    expect(vfdReport.ok, JSON.stringify(vfdReport.issues)).toBe(true)
    expect(vfdReport.anchors.parts).toEqual([
      'PART__L0_HEATSINK_CHASSIS',
      'PART__L1_DRIVE_HOUSING',
      'PART__L2_TERMINAL_BAY',
      'PART__L3_PU_KEYPAD',
    ])
    expect(vfdReport.anchors.pivots).toContain('PIVOT__KEYPAD')

    // Verify all 10 ready-made benchmark scene GLB assets exist and pass
    for (const stem of REQUIRED_BENCHMARK_SCENE_ASSETS) {
      const scenePath = resolve(repoRoot, `assets/scenes/${stem}.glb`)
      expect(existsSync(scenePath)).toBe(true)
    }

    // Verify motor pedia has real explosion parts + rotor & box cover pivots
    const motorReport = await validateGlbFile(
      resolve(repoRoot, 'assets/pedia/motor-3ph.pedia.glb'),
      { mode: 'pedia', baseDir: resolve(repoRoot, 'assets') },
    )
    expect(motorReport.anchors.parts.length).toBe(4)
    expect(motorReport.anchors.pivots).toContain('PIVOT__ROTOR')
    expect(motorReport.anchors.pivots).toContain('PIVOT__BOX_COVER')

    // Verify integrated non-explodable terminal block stays PART-empty
    const xtReport = await validateGlbFile(
      resolve(repoRoot, 'assets/pedia/terminal-block-xt.pedia.glb'),
      { mode: 'pedia', baseDir: resolve(repoRoot, 'assets') },
    )
    expect(xtReport.anchors.parts.length).toBe(0)
  })

  it('rejects unclassified materials, out-of-range preset PBR params, overexposed white plastic & KHR_materials_transmission', () => {
    const makeWithMat = (configure: (doc: Document, mat: ReturnType<Document['createMaterial']>) => void) => {
      const doc = new Document()
      const buf = doc.createBuffer()
      const scene = doc.createScene('Scene')
      const mat = doc.createMaterial('TestMat')
      configure(doc, mat)
      const pos = doc.createAccessor().setType('VEC3').setArray(new Float32Array(9)).setBuffer(buf)
      const prim = doc.createPrimitive().setAttribute('POSITION', pos).setMaterial(mat)
      scene.addChild(doc.createNode('PART__L0_BODY').setMesh(doc.createMesh('M').addPrimitive(prim)))
      scene.addChild(doc.createNode('TERM__L1'))
      return doc
    }

    // 1. Missing extras.plcMaterialPreset
    const docUnclass = makeWithMat((_d, m) => {
      m.setRoughnessFactor(0.7).setMetallicFactor(0)
    })
    const repUnclass = validateGlbDocument(docUnclass, 'assets/cabinet/test.glb', { mode: 'cabinet' })
    expect(repUnclass.ok).toBe(false)
    expect(repUnclass.issues.some((i) => i.code === 'unclassified_material_preset')).toBe(true)

    // 2. Roughness outside industrial_plastic [0.65, 0.75]
    const docBadRange = makeWithMat((_d, m) => {
      m.setRoughnessFactor(0.35).setMetallicFactor(0).setExtras({ plcMaterialPreset: 'industrial_plastic' })
    })
    const repBadRange = validateGlbDocument(docBadRange, 'assets/cabinet/test.glb', { mode: 'cabinet' })
    expect(repBadRange.ok).toBe(false)
    expect(repBadRange.issues.some((i) => i.code === 'material_preset_out_of_range')).toBe(true)

    // 3. Overexposed neutral white plastic (> 0.40 linear luminance)
    const docOverexp = makeWithMat((_d, m) => {
      m.setBaseColorFactor([0.85, 0.86, 0.88, 1])
        .setRoughnessFactor(0.7)
        .setMetallicFactor(0)
        .setExtras({ plcMaterialPreset: 'industrial_plastic' })
    })
    const repOverexp = validateGlbDocument(docOverexp, 'assets/cabinet/test.glb', { mode: 'cabinet' })
    expect(repOverexp.ok).toBe(false)
    expect(repOverexp.issues.some((i) => i.code === 'overexposed_white_plastic')).toBe(true)

    // 4. Forbidden KHR_materials_transmission extension
    const docTrans = makeWithMat((d, m) => {
      const ext = d.createExtension(KHRMaterialsTransmission)
      m.setRoughnessFactor(0.15)
        .setMetallicFactor(0)
        .setExtras({ plcMaterialPreset: 'transparent_cover' })
        .setExtension('KHR_materials_transmission', ext.createTransmission().setTransmissionFactor(0.8))
    })
    const repTrans = validateGlbDocument(docTrans, 'assets/scenes/test.glb', { mode: 'scene' })
    expect(repTrans.ok).toBe(false)
    expect(repTrans.issues.some((i) => i.code === 'forbidden_transmission_extension')).toBe(true)

    // 5. Valid calibrated industrial_plastic passes
    const docValid = makeWithMat((_d, m) => {
      m.setBaseColorFactor([0.33, 0.35, 0.37, 1])
        .setRoughnessFactor(0.7)
        .setMetallicFactor(0)
        .setExtras({ plcMaterialPreset: 'industrial_plastic' })
    })
    const repValid = validateGlbDocument(docValid, 'assets/cabinet/test.glb', { mode: 'cabinet' })
    expect(repValid.ok).toBe(true)
  })

  it('keeps production .glb files and asset-manifest.json byte-identical if --recalibrate-presets fails mid-batch', async () => {
    const sandbox = resolve(tmpdir(), `plc-recal-atomic-${process.pid}-${Date.now()}`)
    const assetsDir = resolve(sandbox, 'assets/cabinet')
    const manifestPath = resolve(sandbox, 'assets-pipeline/asset-manifest.json')
    mkdirSync(assetsDir, { recursive: true })
    mkdirSync(resolve(sandbox, 'assets-pipeline'), { recursive: true })

    const fileA = resolve(assetsDir, 'a.glb')
    const fileB = resolve(assetsDir, 'b.glb')
    writeFileSync(fileA, 'ORIG_A')
    writeFileSync(fileB, 'ORIG_B')

    const initialManifest: AssetManifest = {
      schemaVersion: 1,
      generatedAt: '2026-12-08T00:00:00.000Z',
      materialPipelineVersion: 'old-v0',
      assets: [
        {
          outputPath: 'assets/cabinet/a.glb',
          mode: 'cabinet',
          sourceVendor: 'Test',
          sourceModel: 'A',
          license: 'MIT',
          sourceUrl: 'https://example.com/a',
          sourceSha256: 'a'.repeat(64),
          outputSha256: '1'.repeat(64),
          triangleCount: 10,
        },
        {
          outputPath: 'assets/cabinet/b.glb',
          mode: 'cabinet',
          sourceVendor: 'Test',
          sourceModel: 'B',
          license: 'MIT',
          sourceUrl: 'https://example.com/b',
          sourceSha256: 'b'.repeat(64),
          outputSha256: '2'.repeat(64),
          triangleCount: 20,
        },
      ],
    }
    const origManifestText = `${JSON.stringify(initialManifest, null, 2)}\n`
    writeFileSync(manifestPath, origManifestText, 'utf-8')

    try {
      await expect(
        runAtomicRecalibrationBatch({
          repoRoot: sandbox,
          manifestPath,
          existingManifest: initialManifest,
          onlySet: null,
          pipelineVersion: 'p7c-v1',
          stageRoot: resolve(sandbox, 'stage-fail'),
          processOne: async (_rec, stem, _absIn, absStagedOut) => {
            if (stem === 'a') {
              writeFileSync(absStagedOut, 'NEW_A')
              return { totalMats: 1, strippedTransmission: 0, triangleCount: 12 }
            }
            throw new Error('simulated_validation_error_on_b')
          },
        }),
      ).rejects.toThrow('simulated_validation_error_on_b')

      // Neither a.glb nor b.glb nor asset-manifest.json may be touched!
      expect(readFileSync(fileA, 'utf-8')).toBe('ORIG_A')
      expect(readFileSync(fileB, 'utf-8')).toBe('ORIG_B')
      expect(readFileSync(manifestPath, 'utf-8')).toBe(origManifestText)
      expect(existsSync(resolve(sandbox, 'stage-fail'))).toBe(false)

      // Full success updates all files & manifest SHA-256 atomically
      const ok = await runAtomicRecalibrationBatch({
        repoRoot: sandbox,
        manifestPath,
        existingManifest: initialManifest,
        onlySet: null,
        pipelineVersion: 'p7c-v1',
        stageRoot: resolve(sandbox, 'stage-ok'),
        processOne: async (_rec, stem, _absIn, absStagedOut) => {
          writeFileSync(absStagedOut, `NEW_${stem.toUpperCase()}`)
          return { totalMats: 2, strippedTransmission: 0, triangleCount: 15 }
        },
      })
      expect(ok.updatedCount).toBe(2)
      expect(readFileSync(fileA, 'utf-8')).toBe('NEW_A')
      expect(readFileSync(fileB, 'utf-8')).toBe('NEW_B')
      const savedManifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as AssetManifest
      expect(savedManifest.materialPipelineVersion).toBe('p7c-v1')
      expect(savedManifest.assets[0]!.outputSha256).not.toBe('1'.repeat(64))
      expect(savedManifest.assets[1]!.outputSha256).not.toBe('2'.repeat(64))
      expect(existsSync(resolve(sandbox, 'stage-ok'))).toBe(false)
    } finally {
      rmSync(sandbox, { recursive: true, force: true })
    }
  })
})
