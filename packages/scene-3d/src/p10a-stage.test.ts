import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  A11_STAGE_FIXTURE_SPECS,
  bindClonedStageFixtureLensMaterials,
} from './viewport/automation-stage'

describe('P10a scene-3d: A-11 fixture material cloning isolation', () => {
  it('clones independent MeshStandardMaterial per stage fixture for spot_1..spot_8', () => {
    expect(A11_STAGE_FIXTURE_SPECS).toHaveLength(8)
    const sharedLensMat = new THREE.MeshStandardMaterial({
      name: 'Front lens, lit (emissive)',
      color: '#ffffff',
      emissive: '#ffffff',
      emissiveIntensity: 1,
    })
    const clonedPerFixture: THREE.MeshStandardMaterial[] = []
    for (const spec of A11_STAGE_FIXTURE_SPECS) {
      const grp = new THREE.Group()
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.02), sharedLensMat)
      lens.name =
        spec.fixtureKind === 'spotlight'
          ? 'Lamp front lens - Front lens, lit (emissive)'
          : 'LED cells (emissive)'
      grp.add(lens)
      const bracket = new THREE.Mesh(lens.geometry, new THREE.MeshStandardMaterial({ name: 'Yokes and brackets, black steel' }))
      bracket.name = 'Lamp bracket and LED cell housing'
      const original = bracket.material
      grp.add(bracket)
      const mats = bindClonedStageFixtureLensMaterials(grp)
      expect(bracket.material).toBe(original)
      expect(mats).toHaveLength(1)
      expect(mats[0]).not.toBe(sharedLensMat)
      expect(mats[0]!.emissiveIntensity).toBe(0)
      clonedPerFixture.push(mats[0]!)
    }
    expect(new Set(clonedPerFixture).size).toBe(8)
    sharedLensMat.dispose()
    clonedPerFixture.forEach((m) => m.dispose())
  })
})
