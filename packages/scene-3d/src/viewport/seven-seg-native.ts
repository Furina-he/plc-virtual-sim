import * as THREE from 'three'

export type SevenSegId = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'dp'

export const SEVEN_SEG_OFF_COLOR = '#1f252e'
export const SEVEN_SEG_ON_COLOR = '#ff3b30'
export const SEVEN_SEG_ON_EMISSIVE = '#ef4444'

interface SegmentIsland {
  readonly triangles: number[]
  readonly cx: number
  readonly cy: number
  readonly dx: number
  readonly dy: number
}

/**
 * Classifies the 8 connected geometric islands of a standard 7-segment + DP CAD mesh
 * into canonical segment IDs (`a..g`, `dp`) based on local bounding box geometry.
 */
export function classifySevenSegIslands(
  islands: readonly { readonly cx: number; readonly cy: number; readonly dx: number; readonly dy: number }[],
): Map<number, SevenSegId> {
  const result = new Map<number, SevenSegId>()
  if (islands.length === 0) return result

  // Horizontal bars have dx > dy * 1.6; vertical bars have dy > dx * 1.4; DP is compact near bottom-right
  const horizontals: number[] = []
  const verticals: number[] = []
  const compactCandidates: number[] = []

  islands.forEach((isl, idx) => {
    const ratio = isl.dx / Math.max(1e-5, isl.dy)
    if (ratio >= 1.6) {
      horizontals.push(idx)
    } else if (ratio <= 0.65) {
      verticals.push(idx)
    } else {
      compactCandidates.push(idx)
    }
  })

  // Sort horizontals by cy descending: top -> a, middle -> g, bottom -> d
  horizontals.sort((i, j) => islands[j]!.cy - islands[i]!.cy)
  if (horizontals[0] !== undefined) result.set(horizontals[0], 'a')
  if (horizontals[1] !== undefined) result.set(horizontals[1], 'g')
  if (horizontals[2] !== undefined) result.set(horizontals[2], 'd')

  // Split verticals into upper (cy > 0) and lower (cy <= 0); right -> b/c, left -> f/e
  const upperVerts = verticals.filter((i) => islands[i]!.cy > 0).sort((i, j) => islands[i]!.cx - islands[j]!.cx)
  const lowerVerts = verticals.filter((i) => islands[i]!.cy <= 0).sort((i, j) => islands[i]!.cx - islands[j]!.cx)
  if (upperVerts[0] !== undefined) result.set(upperVerts[0], 'f')
  if (upperVerts[upperVerts.length - 1] !== undefined && upperVerts.length >= 2) {
    result.set(upperVerts[upperVerts.length - 1]!, 'b')
  }
  if (lowerVerts[0] !== undefined) result.set(lowerVerts[0], 'e')
  if (lowerVerts[lowerVerts.length - 1] !== undefined && lowerVerts.length >= 2) {
    result.set(lowerVerts[lowerVerts.length - 1]!, 'c')
  }

  // Decimal point: pick compact island closest to bottom-right (max cx - cy)
  if (compactCandidates.length > 0) {
    compactCandidates.sort((i, j) => (islands[j]!.cx - islands[j]!.cy) - (islands[i]!.cx - islands[i]!.cy))
    result.set(compactCandidates[0]!, 'dp')
  }

  return result
}

function isRedSegmentMaterial(mat: THREE.Material | THREE.Material[]): boolean {
  const m = Array.isArray(mat) ? mat[0] : mat
  if (!m) return false
  if (m.name === 'mat_255,0,0') return true
  if (m instanceof THREE.MeshStandardMaterial) {
    return m.color.r > 0.75 && m.color.g < 0.25 && m.color.b < 0.25
  }
  return false
}

function splitGeometryIntoIslands(geo: THREE.BufferGeometry): SegmentIsland[] {
  const posAttr = geo.getAttribute('POSITION') ?? geo.getAttribute('position')
  if (!posAttr) return []
  const indexAttr = geo.getIndex()
  const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3)
  if (triCount === 0) return []

  const vKeyToWeld = new Map<string, number>()
  const vertWeldId = new Int32Array(posAttr.count)
  let weldCount = 0
  for (let i = 0; i < posAttr.count; i++) {
    const key = `${Math.round(posAttr.getX(i) * 1000)},${Math.round(posAttr.getY(i) * 1000)},${Math.round(posAttr.getZ(i) * 1000)}`
    let wid = vKeyToWeld.get(key)
    if (wid === undefined) {
      wid = weldCount++
      vKeyToWeld.set(key, wid)
    }
    vertWeldId[i] = wid
  }

  // Union-Find over welded vertices for fast connected-component partitioning
  const parent = new Int32Array(weldCount)
  for (let i = 0; i < weldCount; i++) parent[i] = i
  const find = (x: number): number => {
    let cur = x
    while (parent[cur]! !== cur) {
      parent[cur] = parent[parent[cur]!]!
      cur = parent[cur]!
    }
    return cur
  }
  const union = (a: number, b: number): void => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[rb] = ra
  }

  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2
    const w0 = vertWeldId[i0]!
    const w1 = vertWeldId[i1]!
    const w2 = vertWeldId[i2]!
    union(w0, w1)
    union(w1, w2)
  }

  const trisByRoot = new Map<number, number[]>()
  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3
    const r = find(vertWeldId[i0]!)
    let list = trisByRoot.get(r)
    if (!list) {
      list = []
      trisByRoot.set(r, list)
    }
    list.push(t)
  }

  const islands: SegmentIsland[] = []
  for (const triangles of trisByRoot.values()) {
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const t of triangles) {
      for (let k = 0; k < 3; k++) {
        const vi = indexAttr ? indexAttr.getX(t * 3 + k) : t * 3 + k
        const x = posAttr.getX(vi)
        const y = posAttr.getY(vi)
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
    islands.push({
      triangles,
      cx: (minX + maxX) * 0.5,
      cy: (minY + maxY) * 0.5,
      dx: maxX - minX,
      dy: maxY - minY,
    })
  }
  return islands
}

function buildIslandGeometry(sourceGeo: THREE.BufferGeometry, triangles: readonly number[]): THREE.BufferGeometry {
  const posAttr = sourceGeo.getAttribute('position')
  const normAttr = sourceGeo.getAttribute('normal')
  const indexAttr = sourceGeo.getIndex()
  const vertCount = triangles.length * 3
  const positions = new Float32Array(vertCount * 3)
  const normals = normAttr ? new Float32Array(vertCount * 3) : null

  let ptr = 0
  for (const t of triangles) {
    for (let k = 0; k < 3; k++) {
      const vi = indexAttr ? indexAttr.getX(t * 3 + k) : t * 3 + k
      positions[ptr * 3] = posAttr.getX(vi)
      positions[ptr * 3 + 1] = posAttr.getY(vi)
      positions[ptr * 3 + 2] = posAttr.getZ(vi)
      if (normals && normAttr) {
        normals[ptr * 3] = normAttr.getX(vi)
        normals[ptr * 3 + 1] = normAttr.getY(vi)
        normals[ptr * 3 + 2] = normAttr.getZ(vi)
      }
      ptr++
    }
  }

  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  if (normals) {
    out.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  } else {
    out.computeVertexNormals()
  }
  return out
}

/**
 * Splits the native CAD red LED primitive inside `seven-seg-display.glb` into 8 individually
 * driven segment meshes (`a..g`, `dp`) sharing the exact CAD bezel transform, and hides the
 * static combined red primitive so all-OFF state renders dark recessed segments with zero ghost "8.".
 */
export function extractNativeSevenSegMeshes(
  housingRoot: THREE.Object3D,
): Map<SevenSegId, THREE.Mesh> {
  const segMap = new Map<SevenSegId, THREE.Mesh>()
  const candidates: THREE.Mesh[] = []
  housingRoot.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry && obj.material && isRedSegmentMaterial(obj.material)) {
      candidates.push(obj)
    }
  })

  for (const redMesh of candidates) {
    const islands = splitGeometryIntoIslands(redMesh.geometry)
    const classified = classifySevenSegIslands(islands)
    if (classified.size < 7 || !redMesh.parent) {
      continue
    }

    const parent = redMesh.parent
    classified.forEach((segId, islandIdx) => {
      const island = islands[islandIdx]!
      const geo = buildIslandGeometry(redMesh.geometry, island.triangles)
      const mat = new THREE.MeshStandardMaterial({
        name: `seven_seg_${segId}`,
        color: SEVEN_SEG_OFF_COLOR,
        emissive: '#000000',
        emissiveIntensity: 0,
        roughness: 0.42,
        metalness: 0.08,
      })
      const segMesh = new THREE.Mesh(geo, mat)
      segMesh.name = `native_seg_${segId}`
      segMesh.position.copy(redMesh.position)
      segMesh.rotation.copy(redMesh.rotation)
      segMesh.scale.copy(redMesh.scale)
      // Tiny +0.002 local Z nudge avoids z-fighting against dark recessed bezel face
      segMesh.position.z += 0.002
      segMesh.userData.automationPortId = `seg_${segId}`
      segMesh.userData.partId = 'seven_seg_display'
      parent.add(segMesh)
      segMap.set(segId, segMesh)
    })

    // Hide the static combined red CAD primitive completely so no ghost "8." remains when OFF
    redMesh.visible = false
  }

  return segMap
}

export function applySevenSegSegmentMaterial(mesh: THREE.Mesh, lit: boolean): void {
  const mat = mesh.material
  if (!(mat instanceof THREE.MeshStandardMaterial)) return
  if (lit) {
    mat.color.set(SEVEN_SEG_ON_COLOR)
    mat.emissive.set(SEVEN_SEG_ON_EMISSIVE)
    mat.emissiveIntensity = 1.55
  } else {
    mat.color.set(SEVEN_SEG_OFF_COLOR)
    mat.emissive.set('#000000')
    mat.emissiveIntensity = 0
  }
}
