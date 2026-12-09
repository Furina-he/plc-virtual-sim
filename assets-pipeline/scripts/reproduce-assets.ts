import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

export interface RegisteredAssetSource {
  readonly key: string
  readonly filename: string
  readonly format: 'step' | 'zip-step' | 'zip-brep' | 'glb' | 'hdr' | 'texture'
  readonly zipEntryChain?: readonly string[]
  readonly companionSourceKeys?: readonly string[]
  readonly targetRelativeRawPath?: string
  readonly url: string
  readonly vendor: string
  readonly model: string
  readonly license: string
  readonly sha256: string
}

/**
 * Expands a `--only` source key filter to transitively include any declared
 * `companionSourceKeys` (e.g. `fuse-rt18-3p` -> `fuse-link-10x38`) alongside
 * companion textures so single-asset rebuilds succeed cleanly from an empty cache.
 */
export function selectSourcesForReproduction(
  sources: readonly RegisteredAssetSource[],
  onlySet: ReadonlySet<string> | null,
): RegisteredAssetSource[] {
  const companionTextures = sources.filter((s) => s.format === 'texture')
  if (!onlySet) {
    return [...companionTextures, ...sources.filter((s) => s.format !== 'texture')]
  }
  const byKey = new Map(sources.map((s) => [s.key, s]))
  const requiredKeys = new Set<string>()
  const queue: string[] = [...onlySet]
  while (queue.length > 0) {
    const key = queue.shift()!
    if (requiredKeys.has(key)) continue
    const src = byKey.get(key)
    if (!src) continue
    requiredKeys.add(key)
    for (const dep of src.companionSourceKeys ?? []) {
      if (!requiredKeys.has(dep)) queue.push(dep)
    }
  }
  return [
    ...companionTextures,
    ...sources.filter((s) => s.format !== 'texture' && requiredKeys.has(s.key)),
  ]
}

export function buildRawCacheStamp(source: RegisteredAssetSource): string {
  const chain = source.zipEntryChain?.join('>') ?? ''
  return `${source.sha256.toLowerCase()}|${source.format}|${chain}`
}

export function isCachedRawGlbFresh(
  rawOutPath: string,
  source: RegisteredAssetSource,
): boolean {
  if (!existsSync(rawOutPath)) return false
  const stampPath = `${rawOutPath}.sha256`
  if (!existsSync(stampPath)) return false
  try {
    return readFileSync(stampPath, 'utf-8').trim() === buildRawCacheStamp(source)
  } catch {
    return false
  }
}

export function writeRawCacheStamp(rawOutPath: string, source: RegisteredAssetSource): void {
  writeFileSync(`${rawOutPath}.sha256`, `${buildRawCacheStamp(source)}\n`, 'utf-8')
}

function sha256Hex(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

/**
 * Pure Node.js ZIP single-entry extractor (supports Store=0 and Deflate=8)
 * so nested manufacturer STEP archives work identically on Windows, Linux, and macOS.
 */
function extractZipEntry(zipBuffer: Buffer, targetEntryName: string): Buffer {
  // Locate End of Central Directory (EOCD) signature 0x06054b50 from the tail
  const minPos = Math.max(0, zipBuffer.length - 65557)
  let eocdOffset = -1
  for (let i = zipBuffer.length - 22; i >= minPos; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset < 0) {
    throw new Error(`Invalid ZIP archive while searching for "${targetEntryName}"`)
  }

  const cdEntries = zipBuffer.readUInt16LE(eocdOffset + 10)
  let cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16)
  const targetLower = targetEntryName.replace(/\\/g, '/').toLowerCase()

  for (let i = 0; i < cdEntries; i++) {
    if (zipBuffer.readUInt32LE(cdOffset) !== 0x02014b50) {
      throw new Error(`Corrupt ZIP central directory at offset ${cdOffset}`)
    }
    const method = zipBuffer.readUInt16LE(cdOffset + 10)
    const compSize = zipBuffer.readUInt32LE(cdOffset + 20)
    const nameLen = zipBuffer.readUInt16LE(cdOffset + 28)
    const extraLen = zipBuffer.readUInt16LE(cdOffset + 30)
    const commentLen = zipBuffer.readUInt16LE(cdOffset + 32)
    const localHeaderOffset = zipBuffer.readUInt32LE(cdOffset + 42)
    const entryName = zipBuffer
      .subarray(cdOffset + 46, cdOffset + 46 + nameLen)
      .toString('utf-8')
      .replace(/\\/g, '/')

    cdOffset += 46 + nameLen + extraLen + commentLen

    const lower = entryName.toLowerCase()
    if (lower !== targetLower && !lower.endsWith(`/${targetLower}`)) {
      continue
    }

    if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Corrupt ZIP local header for "${entryName}"`)
    }
    const lhNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26)
    const lhExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen
    const compressed = zipBuffer.subarray(dataStart, dataStart + compSize)

    if (method === 0) return Buffer.from(compressed)
    if (method === 8) return inflateRawSync(compressed)
    throw new Error(`Unsupported ZIP compression method ${method} for "${entryName}"`)
  }

  throw new Error(`ZIP entry "${targetEntryName}" not found in archive`)
}

async function downloadVerified(source: RegisteredAssetSource, destPath: string): Promise<string> {
  mkdirSync(dirname(destPath), { recursive: true })
  if (existsSync(destPath)) {
    const existingSha = sha256Hex(readFileSync(destPath))
    if (existingSha === source.sha256.toLowerCase()) {
      return destPath
    }
  }

  console.log(`[reproduce] Downloading ${source.key} from ${source.url} ...`)
  const res = await fetch(source.url, {
    headers: { 'User-Agent': 'plc-virtual-sim-asset-pipeline/1.0' },
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${source.key} from ${source.url}`)
  }
  const buf = Buffer.from(await res.arrayBuffer())
  const actualSha = sha256Hex(buf)
  if (actualSha !== source.sha256.toLowerCase()) {
    throw new Error(
      `SHA-256 mismatch for ${source.key}: expected ${source.sha256}, got ${actualSha}`,
    )
  }
  writeFileSync(destPath, buf)
  return destPath
}

function ensureStepConverterInstalled(cacheDir: string): string {
  const custom = process.env.STEP_CONVERTER_NODE_MODULES
  if (custom && existsSync(resolve(custom, 'occt-import-js', 'package.json'))) {
    return custom
  }
  const converterRoot = resolve(cacheDir, 'step-converter')
  const nodeModulesDir = resolve(converterRoot, 'node_modules')
  if (existsSync(resolve(nodeModulesDir, 'occt-import-js', 'package.json'))) {
    return nodeModulesDir
  }

  mkdirSync(converterRoot, { recursive: true })
  const pkgJson = resolve(converterRoot, 'package.json')
  if (!existsSync(pkgJson)) {
    writeFileSync(
      pkgJson,
      JSON.stringify({ name: 'plc-sim-offline-step-cache', private: true }, null, 2),
      'utf-8',
    )
  }
  console.log(
    `[reproduce] Bootstrapping out-of-tree STEP tessellator cache in ${converterRoot} (never shipped or added to workspace lockfile)...`,
  )
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  execFileSync(
    npmCmd,
    ['install', '--no-save', '--no-package-lock', '--prefix', converterRoot, 'occt-import-js@0.0.23'],
    { stdio: 'inherit', shell: process.platform === 'win32' },
  )
  return nodeModulesDir
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const onlyIdx = args.indexOf('--only')
  const onlySet =
    onlyIdx >= 0 && args[onlyIdx + 1]
      ? new Set(
          args[onlyIdx + 1]!
            .split(/[,\s]+/)
            .map((s) => s.trim())
            .filter(Boolean),
        )
      : null
  const stageOnly = args.includes('--stage-only')
  const forceRaw = args.includes('--force-raw')

  const scriptDir = dirname(fileURLToPath(import.meta.url))
  const pipelineDir = resolve(scriptDir, '..')
  const repoRoot = resolve(pipelineDir, '..')
  const cacheIdx = args.indexOf('--cache-dir')
  const cacheDir =
    cacheIdx >= 0 && args[cacheIdx + 1]
      ? resolve(args[cacheIdx + 1]!)
      : resolve(pipelineDir, '.cache')

  const sourcesPath = resolve(pipelineDir, 'sources-manifest.json')
  const sources = JSON.parse(readFileSync(sourcesPath, 'utf-8')) as RegisteredAssetSource[]
  const selected = selectSourcesForReproduction(sources, onlySet)

  if (selected.filter((s) => s.format !== 'texture').length === 0) {
    throw new Error(
      `No registered sources matched filter: ${onlySet ? [...onlySet].join(',') : '(all)'}`,
    )
  }

  const downloadsDir = resolve(cacheDir, 'downloads')
  const extractedDir = resolve(cacheDir, 'extracted')
  const rawDir = resolve(cacheDir, 'raw')
  mkdirSync(downloadsDir, { recursive: true })
  mkdirSync(extractedDir, { recursive: true })
  mkdirSync(rawDir, { recursive: true })

  let stepConverterDir: string | null = null
  const stepScript = resolve(scriptDir, 'step-to-raw-glb.mjs')

  for (const src of selected) {
    const dlPath = resolve(downloadsDir, `${src.key}__${src.filename}`)
    await downloadVerified(src, dlPath)

    if (src.format === 'texture') {
      if (src.key.startsWith('env-')) {
        const envTexOut = resolve(repoRoot, 'assets/env', src.filename)
        mkdirSync(dirname(envTexOut), { recursive: true })
        copyFileSync(dlPath, envTexOut)
        console.log(`[reproduce] Synced environment texture -> assets/env/${src.filename}`)
        continue
      }
      const rel = src.targetRelativeRawPath ?? src.filename
      const texOut = resolve(rawDir, rel)
      mkdirSync(dirname(texOut), { recursive: true })
      copyFileSync(dlPath, texOut)
      console.log(`[reproduce] Staged companion texture -> ${rel}`)
      continue
    }

    if (src.format === 'hdr') {
      const hdrOut = resolve(repoRoot, 'assets/env/studio_small_09_1k.hdr')
      mkdirSync(dirname(hdrOut), { recursive: true })
      copyFileSync(dlPath, hdrOut)
      console.log(`[reproduce] Synced HDRI environment -> assets/env/studio_small_09_1k.hdr`)
      continue
    }

    const rawOut = resolve(rawDir, `${src.key}.raw.glb`)
    if (!forceRaw && isCachedRawGlbFresh(rawOut, src)) {
      console.log(`[reproduce] Using verified cached raw GLB: ${src.key}.raw.glb`)
      continue
    }

    if (src.format === 'glb') {
      copyFileSync(dlPath, rawOut)
      writeRawCacheStamp(rawOut, src)
      console.log(`[reproduce] Staged upstream GLB -> ${src.key}.raw.glb`)
      continue
    }

    if (src.format === 'zip-brep') {
      if (!src.zipEntryChain || src.zipEntryChain.length === 0) {
        throw new Error(`Source "${src.key}" has format "zip-brep" without zipEntryChain`)
      }
      const archiveBuf = readFileSync(dlPath)
      const brepPaths: string[] = []
      for (let idx = 0; idx < src.zipEntryChain.length; idx++) {
        const entry = src.zipEntryChain[idx]!
        const partBuf = extractZipEntry(archiveBuf, entry)
        const partPath = resolve(extractedDir, `${src.key}__part_${idx}.brp`)
        writeFileSync(partPath, partBuf)
        brepPaths.push(partPath)
      }
      if (!stepConverterDir) {
        stepConverterDir = ensureStepConverterInstalled(cacheDir)
      }
      execFileSync(
        process.execPath,
        [
          stepScript,
          '--format',
          'brep',
          '--inputs',
          brepPaths.join(','),
          '--output',
          rawOut,
          '--converter-dir',
          stepConverterDir,
        ],
        { stdio: 'inherit' },
      )
      writeRawCacheStamp(rawOut, src)
      continue
    }

    let stepPath = dlPath
    if (src.format === 'zip-step') {
      if (!src.zipEntryChain || src.zipEntryChain.length === 0) {
        throw new Error(`Source "${src.key}" has format "zip-step" without zipEntryChain`)
      }
      let currentBuf: Buffer = readFileSync(dlPath)
      for (const entry of src.zipEntryChain) {
        currentBuf = extractZipEntry(currentBuf, entry)
      }
      stepPath = resolve(extractedDir, `${src.key}.step`)
      writeFileSync(stepPath, currentBuf)
      console.log(
        `[reproduce] Extracted ${src.zipEntryChain.join(' -> ')} (${(currentBuf.length / 1024).toFixed(1)} KB)`,
      )
    }

    if (!stepConverterDir) {
      stepConverterDir = ensureStepConverterInstalled(cacheDir)
    }
    execFileSync(
      process.execPath,
      [stepScript, '--input', stepPath, '--output', rawOut, '--converter-dir', stepConverterDir],
      { stdio: 'inherit' },
    )
    writeRawCacheStamp(rawOut, src)
  }

  if (stageOnly) {
    console.log(`[reproduce] Stage-only complete (${selected.length} sources staged in ${rawDir})`)
    return
  }

  const processArgs = [
    '--import',
    'tsx',
    resolve(scriptDir, 'process-assets.ts'),
    '--raw-dir',
    rawDir,
    '--sources-index',
    sourcesPath,
  ]
  if (onlySet) {
    processArgs.push('--only', [...onlySet].join(','))
  }
  execFileSync(process.execPath, processArgs, { cwd: pipelineDir, stdio: 'inherit' })
}

const isDirectEntry =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))

if (isDirectEntry) {
  void main().catch((err) => {
    console.error('[reproduce-assets] ERROR:', err)
    process.exitCode = 1
  })
}
