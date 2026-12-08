import { randomUUID } from 'node:crypto'
import {
  copyFileSync,
  createWriteStream,
  mkdirSync,
  statfsSync,
  unlinkSync,
  type WriteStream,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { patchWebmEbmlMetadata } from './webm-ebml-patcher'

/**
 * Streaming WebM recorder writer (★1).
 * Streams 2s MediaRecorder chunks straight to disk (zero renderer memory buildup),
 * enforces a 100 MiB minimum free disk guard (`disk_space_exhausted`), and repairs
 * WebM EBML Segment/SeekHead/Info.Duration/Cues on finalize.
 */

export const MIN_FREE_DISK_BYTES = 100 * 1024 * 1024 // 100 MiB per feature-workbench-and-tools.md

export interface RecorderChunkHeader {
  projectName: string
  cacheDir?: string
}

export interface RecorderSessionOptions {
  getFreeDiskBytes?: (dirPath: string) => number
}

export interface RecorderFinalizeResult {
  sessionId: string
  tempFilePath: string
  patchedFilePath: string
  bytesWritten: number
  durationMs: number
  clusterCount: number
  cueCount: number
  ebmlPatched: boolean
  suggestedFileName: string
  stoppedReason: 'completed' | 'disk_space_exhausted'
}

export interface RecorderSessionHandle {
  readonly sessionId: string
  readonly tempFilePath: string
  readonly patchedFilePath: string
  appendChunk(chunk: Uint8Array): Promise<{ ok: true; bytesWritten: number } | { ok: false; code: 'disk_space_exhausted'; bytesWritten: number }>
  finalize(durationMs: number, stoppedReason?: 'completed' | 'disk_space_exhausted'): Promise<RecorderFinalizeResult>
  exportTo(destinationPath: string): void
  cleanup(): void
}

export function buildSuggestedRecordingFileName(projectName: string, now = new Date()): string {
  const safeName = projectName
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_') || 'PLC实训录制'
  const pad2 = (n: number): string => String(n).padStart(2, '0')
  const stamp = [
    now.getFullYear(),
    pad2(now.getMonth() + 1),
    pad2(now.getDate()),
    '_',
    pad2(now.getHours()),
    pad2(now.getMinutes()),
    pad2(now.getSeconds()),
  ].join('')
  return `${safeName}_${stamp}.webm`
}

function defaultGetFreeDiskBytes(dirPath: string): number {
  const stats = statfsSync(dirPath)
  return stats.bavail * stats.bsize
}

export function createRecorderSession(
  header: RecorderChunkHeader,
  options: RecorderSessionOptions = {},
): RecorderSessionHandle {
  const sessionId = randomUUID()
  const baseDir = header.cacheDir ?? join(tmpdir(), 'plc-virtual-sim-recordings')
  mkdirSync(baseDir, { recursive: true })
  const tempFilePath = join(baseDir, `rec_${sessionId}.part.webm`)
  const patchedFilePath = join(baseDir, `rec_${sessionId}.final.webm`)
  const getFreeDiskBytes = options.getFreeDiskBytes ?? defaultGetFreeDiskBytes

  let stream: WriteStream | null = null
  let streamError: Error | null = null
  let bytesWritten = 0
  let patched = false
  let finalizedResult: RecorderFinalizeResult | null = null

  const ensureStream = (): WriteStream => {
    if (streamError) {
      throw streamError
    }
    if (!stream) {
      stream = createWriteStream(tempFilePath, { flags: 'a' })
      stream.on('error', (err) => {
        streamError = err
        stream = null
      })
    }
    return stream
  }

  const closeActiveStream = (): Promise<void> =>
    new Promise((resolve, reject) => {
      if (streamError) {
        reject(streamError)
        return
      }
      if (!stream) {
        resolve()
        return
      }
      const active = stream
      stream = null
      let settled = false
      const onErr = (err: Error): void => {
        if (settled) return
        settled = true
        streamError = err
        reject(err)
      }
      active.once('error', onErr)
      active.end(() => {
        active.off('error', onErr)
        if (settled) return
        settled = true
        if (streamError) {
          reject(streamError)
        } else {
          resolve()
        }
      })
    })

  return {
    sessionId,
    tempFilePath,
    patchedFilePath,
    async appendChunk(chunk: Uint8Array) {
      const freeBytes = getFreeDiskBytes(baseDir)
      if (freeBytes < MIN_FREE_DISK_BYTES) {
        return { ok: false as const, code: 'disk_space_exhausted' as const, bytesWritten }
      }

      const target = ensureStream()
      await new Promise<void>((resolve, reject) => {
        target.write(chunk, (err) => {
          if (err) {
            streamError = err
            reject(err)
          } else if (streamError) {
            reject(streamError)
          } else {
            bytesWritten += chunk.byteLength
            resolve()
          }
        })
      })
      return { ok: true as const, bytesWritten }
    },
    async finalize(
      durationMs: number,
      stoppedReason: 'completed' | 'disk_space_exhausted' = 'completed',
    ): Promise<RecorderFinalizeResult> {
      if (finalizedResult) {
        return finalizedResult
      }
      await closeActiveStream()

      let ebmlPatched = false
      let resolvedDurationMs = durationMs
      let clusterCount = 0
      let cueCount = 0

      if (bytesWritten > 0) {
        try {
          const res = patchWebmEbmlMetadata(tempFilePath, patchedFilePath, durationMs)
          ebmlPatched = true
          patched = true
          resolvedDurationMs = res.durationMs
          clusterCount = res.clusterCount
          cueCount = res.cueCount
        } catch {
          // If stream stopped before any valid EBML header arrived, fall back cleanly
          copyFileSync(tempFilePath, patchedFilePath)
          patched = true
        }
      }

      finalizedResult = {
        sessionId,
        tempFilePath,
        patchedFilePath: patched ? patchedFilePath : tempFilePath,
        bytesWritten,
        durationMs: resolvedDurationMs,
        clusterCount,
        cueCount,
        ebmlPatched,
        suggestedFileName: buildSuggestedRecordingFileName(header.projectName),
        stoppedReason,
      }
      return finalizedResult
    },
    exportTo(destinationPath: string): void {
      const source = patched ? patchedFilePath : tempFilePath
      copyFileSync(source, destinationPath)
    },
    cleanup(): void {
      for (const path of [tempFilePath, patchedFilePath]) {
        try {
          unlinkSync(path)
        } catch {
          // ignore already removed temp files
        }
      }
    },
  }
}
