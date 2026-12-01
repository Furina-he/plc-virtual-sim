import { Document } from '@gltf-transform/core'
import { describe, expect, it } from 'vitest'
import {
  countDocumentTriangles,
  inferAssetModeFromPath,
  validateGlbDocument,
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
  it('passes valid cabinet component within 3,500 triangle budget and valid semantic anchors', () => {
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

    // One 400-tri screw mesh instanced 10 times => 4,000 rendered triangles (> 3,500 cabinet budget)
    const screwPos = new Float32Array(400 * 3 * 3)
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

    expect(countDocumentTriangles(doc)).toBe(4_000)
    const report = validateGlbDocument(doc, 'instanced-screws.glb', { mode: 'cabinet' })
    expect(report.ok).toBe(false)
    expect(report.triangleCount).toBe(4_000)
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

  it('rejects cabinet model exceeding 3,500 triangles while allowing pedia high-poly <= 15,000', () => {
    const doc = buildSyntheticDoc(4_000, ['TERM__L1', 'MOUNT__DIN35'])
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
})
