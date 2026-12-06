#!/usr/bin/env node
/**
 * Offline STEP (.step / .stp) -> raw multi-part GLB tessellator.
 *
 * Licensing note:
 *   `occt-import-js` (OpenCASCADE WASM, LGPL-2.1) is intentionally kept OUT of
 *   workspace `package.json` / `pnpm-lock.yaml` and never shipped with the desktop
 *   application. This offline build script resolves an out-of-tree copy from
 *   `STEP_CONVERTER_NODE_MODULES` or `assets-pipeline/.cache/step-converter/node_modules`.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Document, NodeIO } from '@gltf-transform/core'

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token === '--input' && argv[i + 1]) out.input = resolve(argv[++i])
    else if (token === '--inputs' && argv[i + 1]) {
      out.inputs = argv[++i]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((p) => resolve(p))
    } else if (token === '--format' && argv[i + 1]) out.format = argv[++i].trim().toLowerCase()
    else if (token === '--output' && argv[i + 1]) out.output = resolve(argv[++i])
    else if (token === '--converter-dir' && argv[i + 1]) out.converterDir = resolve(argv[++i])
  }
  return out
}

function loadOcctFactory(converterDir) {
  const scriptDir = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    converterDir,
    process.env.STEP_CONVERTER_NODE_MODULES,
    resolve(scriptDir, '../.cache/step-converter/node_modules'),
  ].filter(Boolean)

  for (const base of candidates) {
    const pkgPath = resolve(base, 'occt-import-js', 'package.json')
    if (existsSync(pkgPath)) {
      const req = createRequire(pkgPath)
      return req(resolve(base, 'occt-import-js'))
    }
  }
  throw new Error(
    `occt-import-js not found in offline converter cache (${candidates.join(', ')}). Run "pnpm --filter @plc-sim/assets-pipeline reproduce" to bootstrap the out-of-tree converter cache automatically.`,
  )
}

function toMaterialKey(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3) return 'default'
  return rgb
    .slice(0, 3)
    .map((v) => Math.round(Math.max(0, Math.min(1, Number(v))) * 255))
    .join(',')
}

async function convertStepToRawGlb(inputPaths, outputPath, converterDir, format = 'step') {
  const initOcct = loadOcctFactory(converterDir)
  const occt = await initOcct()
  const tessParams = {
    linearUnit: 'millimeter',
    linearDeflectionType: 'bounding_box_ratio',
    linearDeflection: 0.0025,
    angularDeflection: 0.5,
  }
  const combinedMeshes = []
  for (let fileIdx = 0; fileIdx < inputPaths.length; fileIdx++) {
    const inPath = inputPaths[fileIdx]
    const rawBytes = new Uint8Array(readFileSync(inPath))
    const result =
      format === 'brep'
        ? occt.ReadBrepFile(rawBytes, tessParams)
        : occt.ReadStepFile(rawBytes, tessParams)
    if (!result || !result.success || !Array.isArray(result.meshes) || result.meshes.length === 0) {
      throw new Error(`OpenCASCADE ${format.toUpperCase()} import returned 0 meshes for ${inPath}`)
    }
    for (let mIdx = 0; mIdx < result.meshes.length; mIdx++) {
      const m = result.meshes[mIdx]
      const fallbackName =
        format === 'brep'
          ? `brep_part_${fileIdx}_${mIdx}`
          : `step_part_${combinedMeshes.length}`
      combinedMeshes.push({
        ...m,
        name:
          typeof m.name === 'string' && m.name.trim().length > 0
            ? m.name.trim()
            : fallbackName,
      })
    }
  }
  const result = { success: true, meshes: combinedMeshes }

  const doc = new Document()
  const buffer = doc.createBuffer()
  const scene = doc.createScene('StepImport')
  const materials = new Map()

  const getMaterial = (rgb) => {
    const key = toMaterialKey(rgb)
    let mat = materials.get(key)
    if (!mat) {
      const baseColor =
        Array.isArray(rgb) && rgb.length >= 3
          ? [
              Math.max(0, Math.min(1, Number(rgb[0]))),
              Math.max(0, Math.min(1, Number(rgb[1]))),
              Math.max(0, Math.min(1, Number(rgb[2]))),
              1,
            ]
          : [0.68, 0.72, 0.76, 1]
      mat = doc
        .createMaterial(`mat_${key}`)
        .setBaseColorFactor(baseColor)
        .setRoughnessFactor(0.48)
        .setMetallicFactor(0.18)
      materials.set(key, mat)
    }
    return mat
  }

  result.meshes.forEach((rawMesh, meshIndex) => {
    const posRaw = rawMesh.attributes?.position?.array
    const normRaw = rawMesh.attributes?.normal?.array
    const idxRaw = rawMesh.index?.array
    if (!posRaw || posRaw.length < 9 || !idxRaw || idxRaw.length < 3) return

    // Convert millimeters to meters while preserving exact CAD coordinates
    const pos = new Float32Array(posRaw.length)
    for (let i = 0; i < posRaw.length; i++) {
      pos[i] = Number(posRaw[i]) * 0.001
    }

    const meshName =
      typeof rawMesh.name === 'string' && rawMesh.name.trim().length > 0
        ? rawMesh.name.trim()
        : `step_part_${meshIndex}`

    const gltfMesh = doc.createMesh(meshName)
    const posAccessor = doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buffer)
    const normAccessor =
      normRaw && normRaw.length === posRaw.length
        ? doc
            .createAccessor()
            .setType('VEC3')
            .setArray(Float32Array.from(normRaw))
            .setBuffer(buffer)
        : null

    const brepFaces = Array.isArray(rawMesh.brep_faces) ? rawMesh.brep_faces : []
    if (brepFaces.length > 0) {
      // Group BREP face index spans by face color to keep primitive count compact
      const byColor = new Map()
      for (const face of brepFaces) {
        const firstTri = Number(face.first ?? 0)
        const lastTri = Number(face.last ?? -1)
        if (lastTri < firstTri) continue
        const color = face.color ?? rawMesh.color ?? null
        const key = toMaterialKey(color)
        let bucket = byColor.get(key)
        if (!bucket) {
          bucket = { color, indices: [] }
          byColor.set(key, bucket)
        }
        const startIdx = firstTri * 3
        const endIdx = Math.min(idxRaw.length, (lastTri + 1) * 3)
        for (let k = startIdx; k < endIdx; k++) {
          bucket.indices.push(Number(idxRaw[k]))
        }
      }

      for (const { color, indices } of byColor.values()) {
        if (indices.length < 3) continue
        const idxAcc = doc
          .createAccessor()
          .setType('SCALAR')
          .setArray(new Uint32Array(indices))
          .setBuffer(buffer)
        const prim = doc
          .createPrimitive()
          .setAttribute('POSITION', posAccessor)
          .setIndices(idxAcc)
          .setMaterial(getMaterial(color))
        if (normAccessor) prim.setAttribute('NORMAL', normAccessor)
        gltfMesh.addPrimitive(prim)
      }
    }

    if (gltfMesh.listPrimitives().length === 0) {
      const idxAcc = doc
        .createAccessor()
        .setType('SCALAR')
        .setArray(Uint32Array.from(idxRaw))
        .setBuffer(buffer)
      const prim = doc
        .createPrimitive()
        .setAttribute('POSITION', posAccessor)
        .setIndices(idxAcc)
        .setMaterial(getMaterial(rawMesh.color))
      if (normAccessor) prim.setAttribute('NORMAL', normAccessor)
      gltfMesh.addPrimitive(prim)
    }

    const node = doc.createNode(meshName).setMesh(gltfMesh)
    scene.addChild(node)
  })

  if (scene.listChildren().length === 0) {
    throw new Error(
      `${format.toUpperCase()} conversion produced 0 valid scene nodes for ${inputPaths.join(', ')}`,
    )
  }

  mkdirSync(dirname(outputPath), { recursive: true })
  const io = new NodeIO()
  await io.write(outputPath, doc)
  console.log(
    `[step-to-raw-glb] ${inputPaths.join(' + ')} -> ${outputPath} (${scene.listChildren().length} parts)`,
  )
}

const args = parseArgs(process.argv.slice(2))
const inputList = args.inputs && args.inputs.length > 0 ? args.inputs : args.input ? [args.input] : []
if (inputList.length === 0 || !args.output) {
  console.error(
    'Usage: node step-to-raw-glb.mjs (--input <file.step> | --inputs <a.brp,b.brp> --format brep) --output <file.raw.glb>',
  )
  process.exit(1)
}

convertStepToRawGlb(inputList, args.output, args.converterDir, args.format ?? 'step').catch(
  (err) => {
    console.error('[step-to-raw-glb] ERROR:', err)
    process.exit(1)
  },
)
