import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  applySevenSegSegmentMaterial,
  extractNativeSevenSegMeshes,
  SEVEN_SEG_OFF_COLOR,
  SEVEN_SEG_ON_COLOR,
} from './seven-seg-native'

function makeQuadTriangles(cx: number, cy: number, dx: number, dy: number, z = 0.6789): number[] {
  const x0 = cx - dx / 2
  const x1 = cx + dx / 2
  const y0 = cy - dy / 2
  const y1 = cy + dy / 2
  return [
    x0, y0, z, x1, y0, z, x1, y1, z,
    x0, y0, z, x1, y1, z, x0, y1, z,
  ]
}

describe('P9a A8 native 7-segment CAD material driving', () => {
  it('splits a combined red CAD 7-seg mesh into 8 individual segment meshes and drives OFF/ON without ghost red', () => {
    const verts = [
      ...makeQuadTriangles(0.086, 0.61, 0.696, 0.142),   // a
      ...makeQuadTriangles(0.373, 0.32, 0.22, 0.611),    // b
      ...makeQuadTriangles(0.284, -0.32, 0.214, 0.617),  // c
      ...makeQuadTriangles(-0.087, -0.606, 0.696, 0.142),// d
      ...makeQuadTriangles(-0.38, -0.316, 0.205, 0.61),  // e
      ...makeQuadTriangles(-0.292, 0.323, 0.199, 0.618), // f
      ...makeQuadTriangles(0, 0.002, 0.64, 0.142),       // g
      ...makeQuadTriangles(0.454, -0.594, 0.168, 0.167), // dp
    ]
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
    const redMat = new THREE.MeshStandardMaterial({ name: 'mat_255,0,0', color: '#ff0000' })
    const combinedMesh = new THREE.Mesh(geo, redMat)
    const root = new THREE.Group()
    root.add(combinedMesh)

    const segs = extractNativeSevenSegMeshes(root)
    expect(segs.size).toBe(8)
    expect(combinedMesh.visible).toBe(false)

    // Initially all 8 segments MUST be dark charcoal OFF (zero ghost red "8.")
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'] as const) {
      const m = segs.get(id)!
      expect(m).toBeDefined()
      const mat = m.material as THREE.MeshStandardMaterial
      expect(`#${mat.color.getHexString()}`).toBe(SEVEN_SEG_OFF_COLOR)
      expect(mat.emissiveIntensity).toBe(0)
    }

    // Light ONLY segment 'a' -> only 'a' turns red emissive, 'b' stays dark!
    applySevenSegSegmentMaterial(segs.get('a')!, true)
    const matA = segs.get('a')!.material as THREE.MeshStandardMaterial
    const matB = segs.get('b')!.material as THREE.MeshStandardMaterial
    expect(`#${matA.color.getHexString()}`).toBe(SEVEN_SEG_ON_COLOR)
    expect(matA.emissiveIntensity).toBeGreaterThan(1)
    expect(`#${matB.color.getHexString()}`).toBe(SEVEN_SEG_OFF_COLOR)
    expect(matB.emissiveIntensity).toBe(0)
  })
})
