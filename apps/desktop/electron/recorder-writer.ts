import { randomUUID } from 'node:crypto'
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

/**
 * Streaming WebM recorder writer (★1).
 * P0 establishes the single-entry contract; P1 completes chunk flushing and
 * in-place EBML Duration + Cues header patching on finalize.
 */
export interface RecorderChunkHeader {
  projectName: string
  cacheDir?: string
}

export interface RecorderFinalizeResult {
  sessionId: string
  tempFilePath: string
  bytesWritten: number
  durationMs: number
  ebmlPatched: boolean
}

export interface RecorderSessionHandle {
  readonly sessionId: string
  readonly tempFilePath: string
  appendChunk(chunk: Uint8Array): Promise<void>
  finalize(durationMs: number): Promise<RecorderFinalizeResult>
}

export function createRecorderSession(header: RecorderChunkHeader): RecorderSessionHandle {
  const sessionId = randomUUID()
  const baseDir = header.cacheDir ?? join(tmpdir(), 'plc-virtual-sim-recordings')
  mkdirSync(baseDir, { recursive: true })
  const tempFilePath = join(baseDir, `rec_${sessionId}.part.webm`)
  let stream: WriteStream | null = null
  let streamError: Error | null = null
  let bytesWritten = 0

  const ensureStream = (): WriteStream => {
    if (streamError) {
      throw streamError
    }
    if (!stream) {
      stream = createWriteStream(tempFilePath, { flags: 'a' })
      // Permanent error listener prevents unhandled EventEmitter crashes on disk-full / I/O failure
      stream.on('error', (err) => {
        streamError = err
        stream = null
      })
    }
    return stream
  }

  return {
    sessionId,
    tempFilePath,
    appendChunk(chunk: Uint8Array): Promise<void> {
      let target: WriteStream
      try {
        target = ensureStream()
      } catch (err) {
        return Promise.reject(err)
      }
      bytesWritten += chunk.byteLength
      return new Promise((resolve, reject) => {
        target.write(chunk, (err) => {
          if (err) {
            streamError = err
            reject(err)
          } else if (streamError) {
            reject(streamError)
          } else {
            resolve()
          }
        })
      })
    },
    finalize(durationMs: number): Promise<RecorderFinalizeResult> {
      return new Promise((resolve, reject) => {
        if (streamError) {
          reject(streamError)
          return
        }
        if (!stream) {
          resolve({
            sessionId,
            tempFilePath,
            bytesWritten,
            durationMs,
            ebmlPatched: false,
          })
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
            return
          }
          resolve({
            sessionId,
            tempFilePath,
            bytesWritten,
            durationMs,
            ebmlPatched: false,
          })
        })
      })
    },
  }
}
