#!/usr/bin/env node
/**
 * Reproducible offline Windows release packager for `plc-virtual-sim`.
 *
 * Steps:
 *  1. Build Electron main/preload/renderer bundles (unless --skip-build)
 *  2. Publish self-contained single-file .NET 10 Sidecars:
 *       - plc-bridge-x64.exe  (win-x64)
 *       - plc-bridge-mx86.exe (win-x86, dedicated 32-bit STA for MX Component v4)
 *     (unless --skip-sidecar)
 *  3. Stage a clean dependency-free `apps/desktop/dist-stage/app` directory
 *     (avoids pnpm workspace:* symlink issues; main & renderer are already bundled)
 *  4. Invoke electron-builder to emit Windows NSIS installer + portable ZIP
 *  5. Run static compliance & integrity audit (`scripts/audit-release-bundle.py`)
 *  6. Emit `release/SHA256SUMS.txt` and copy `HIL-AGENT-RUNBOOK.md` alongside installers
 */

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(__dirname, '..')
const desktopDir = resolve(repoRoot, 'apps/desktop')
const stageDir = resolve(desktopDir, 'dist-stage')
const stageAppDir = resolve(stageDir, 'app')
const stageSidecarDir = resolve(stageDir, 'sidecar')
const releaseDir = resolve(repoRoot, 'release')

const cliArgs = new Set(process.argv.slice(2))
const skipBuild = cliArgs.has('--skip-build')
const skipSidecar = cliArgs.has('--skip-sidecar')
const dirOnly = cliArgs.has('--dir-only')
const skipAudit = cliArgs.has('--skip-audit')

function run(cmd, args, cwd = repoRoot) {
  console.log(`\n==> [${cwd}] ${cmd} ${args.join(' ')}`)
  const res = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (res.status !== 0) {
    process.exit(res.status ?? 1)
  }
}

function sha256File(filePath) {
  const hash = createHash('sha256')
  hash.update(readFileSync(filePath))
  return hash.digest('hex')
}

function publishSidecar(projectRelPath, rid, expectedExeName) {
  const projPath = resolve(repoRoot, projectRelPath)
  const publishTmpDir = resolve(stageDir, `publish-${rid}`)
  rmSync(publishTmpDir, { recursive: true, force: true })
  mkdirSync(publishTmpDir, { recursive: true })

  // Note: PublishTrimmed is intentionally disabled so reflection-based COM (MX Component)
  // and S7netplus/IoTClient dynamic metadata remain intact at runtime.
  run('dotnet', [
    'publish',
    projPath,
    '--configuration',
    'Release',
    '--runtime',
    rid,
    '--self-contained',
    'true',
    '-p:PublishSingleFile=true',
    '-p:IncludeNativeLibrariesForSelfExtract=true',
    '-p:EnableCompressionInSingleFile=true',
    '-p:PublishTrimmed=false',
    '-p:DebugType=none',
    '-p:DebugSymbols=false',
    '--output',
    publishTmpDir,
  ])

  const producedExe = resolve(publishTmpDir, expectedExeName)
  if (!existsSync(producedExe)) {
    throw new Error(`Expected self-contained sidecar binary not found: ${producedExe}`)
  }

  mkdirSync(stageSidecarDir, { recursive: true })
  const destExe = resolve(stageSidecarDir, expectedExeName)
  copyFileSync(producedExe, destExe)
  rmSync(publishTmpDir, { recursive: true, force: true })

  const sizeMb = (statSync(destExe).size / (1024 * 1024)).toFixed(2)
  console.log(`  [OK] Staged ${expectedExeName} (${rid}, ${sizeMb} MiB)`)
}

function stageDesktopApp() {
  const outDir = resolve(desktopDir, 'out')
  if (!existsSync(resolve(outDir, 'main/main.js'))) {
    throw new Error(`Missing built main bundle at ${resolve(outDir, 'main/main.js')}`)
  }
  if (!existsSync(resolve(outDir, 'renderer/index.html'))) {
    throw new Error(`Missing built renderer bundle at ${resolve(outDir, 'renderer/index.html')}`)
  }

  const desktopPkg = JSON.parse(readFileSync(resolve(desktopDir, 'package.json'), 'utf-8'))
  rmSync(stageAppDir, { recursive: true, force: true })
  mkdirSync(stageAppDir, { recursive: true })

  // Clean manifest with zero runtime npm dependencies (main/preload/renderer are fully bundled)
  const cleanPkg = {
    name: 'plc-virtual-sim',
    productName: 'PLC-Virtual-Sim',
    version: desktopPkg.version || '0.1.0',
    description:
      '3D Low-Voltage Electrical Control & PLC Virtual Simulation Teaching Software',
    author: 'plc-virtual-sim Contributors',
    license: desktopPkg.license || 'MIT',
    type: 'module',
    main: './out/main/main.js',
  }
  writeFileSync(resolve(stageAppDir, 'package.json'), `${JSON.stringify(cleanPkg, null, 2)}\n`, 'utf-8')
  cpSync(outDir, resolve(stageAppDir, 'out'), { recursive: true })
  console.log(`  [OK] Staged clean Electron app bundle (${cleanPkg.version})`)
}

function writeReleaseChecksums() {
  if (!existsSync(releaseDir)) return
  const runbookSrc = resolve(repoRoot, 'docs/testing/hil-agent-runbook.md')
  if (existsSync(runbookSrc)) {
    copyFileSync(runbookSrc, resolve(releaseDir, 'HIL-AGENT-RUNBOOK.md'))
  }

  const artifacts = readdirSync(releaseDir)
    .filter((name) => name.endsWith('.exe') || name.endsWith('.zip') || name === 'HIL-AGENT-RUNBOOK.md')
    .sort()

  const lines = artifacts.map((name) => `${sha256File(join(releaseDir, name))}  ${name}`)
  writeFileSync(resolve(releaseDir, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`, 'utf-8')
  console.log(`\n==> Emitted release/SHA256SUMS.txt (${artifacts.length} file(s))`)
  for (const line of lines) {
    console.log(`  ${line}`)
  }
}

function main() {
  mkdirSync(stageDir, { recursive: true })

  if (!skipBuild) {
    run('pnpm', ['build:desktop'])
  }

  if (!skipSidecar) {
    publishSidecar(
      'services/plc-sidecar-dotnet/PlcSidecar.Host.x64/PlcSidecar.Host.x64.csproj',
      'win-x64',
      'plc-bridge-x64.exe',
    )
    publishSidecar(
      'services/plc-sidecar-dotnet/PlcSidecar.Host.Mx86/PlcSidecar.Host.Mx86.csproj',
      'win-x86',
      'plc-bridge-mx86.exe',
    )
  }

  stageDesktopApp()

  // Clean previous installers/unpacked outputs to keep release directory deterministic
  rmSync(releaseDir, { recursive: true, force: true })

  const ebArgs = ['exec', 'electron-builder', '--config', 'electron-builder.yml', '--win']
  if (dirOnly) {
    ebArgs.push('--dir')
  } else {
    ebArgs.push('nsis', 'zip')
  }
  ebArgs.push('--x64', '--publish', 'never')

  run('pnpm', ebArgs, desktopDir)

  if (!skipAudit) {
    const pyCmd = process.platform === 'win32' ? 'python' : 'python3'
    const auditArgs = ['scripts/audit-release-bundle.py', '--root', '.']
    if (dirOnly) auditArgs.push('--dir-only')
    run(pyCmd, auditArgs, repoRoot)
  }

  writeReleaseChecksums()
  console.log('\n[PASS] Offline Windows release package completed.')
}

main()
