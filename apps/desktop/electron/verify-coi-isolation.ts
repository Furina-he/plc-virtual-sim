import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Resolves and prepares an isolated temporary `userData` directory when Electron
 * is launched with `--verify-coi`, preventing self-check smoke runs from reading
 * or overwriting real student `.autosave.json` drafts.
 */
export function resolveVerifyCoiUserDataDir(
  argv: readonly string[],
  createTempDir: (prefix: string) => string = (prefix) => mkdtempSync(prefix),
  baseTempDir: string = tmpdir(),
): string | null {
  if (!argv.includes('--verify-coi')) {
    return null
  }
  return createTempDir(join(baseTempDir, 'plc-sim-verify-coi-'))
}

export function resolveMockPreviewUserDataDir(
  argv: readonly string[],
  mode: string | undefined,
  packaged: boolean,
): string | null {
  if (mode !== 'mock' || packaged) return null
  if (!argv.some((arg) => /^--remote-debugging-port(?:=|$)/.test(arg))) return null
  if (argv.some((arg) => /^--user-data-dir(?:=|$)/.test(arg))) return null
  return mkdtempSync(join(tmpdir(), 'plc-sim-mock-preview-'))
}

export function cleanupVerifyCoiUserDataDir(dirPath: string | null): void {
  if (!dirPath) return
  try {
    rmSync(dirPath, { recursive: true, force: true })
  } catch {
    // Best-effort cleanup of isolated self-check directory
  }
}
