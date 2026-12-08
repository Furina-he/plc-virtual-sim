import type { InlineBannerNotice, RecordingPreset } from '../store/workbench-store'

/**
 * Renderer-side streaming WebM recorder controller (★1):
 * - Captures strictly the locked Electron application window via `getDisplayMedia`
 * - Gracefully degrades to video-only with amber `partial` notice if mic is unavailable
 * - Streams 2s MediaRecorder chunks straight to main process `recorder-writer.ts`
 * - Auto-finalizes valid chunks safely if main reports `disk_space_exhausted` (< 100 MiB)
 */

export const RECORDER_CHUNK_TIMESLICE_MS = 2000

const PRESET_SPECS: Record<
  RecordingPreset,
  { width: number; height: number; frameRate: number; videoBitsPerSecond: number }
> = {
  '1080p30': { width: 1920, height: 1080, frameRate: 30, videoBitsPerSecond: 4_000_000 },
  '720p24': { width: 1280, height: 720, frameRate: 24, videoBitsPerSecond: 2_000_000 },
}

function pickSupportedWebmMimeType(): string {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp8',
    'video/webm',
  ]
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime
    }
  }
  return 'video/webm'
}

export interface RecordingControllerCallbacks {
  onStatusChange(status: 'idle' | 'recording' | 'paused' | 'finalizing'): void
  onProgress(elapsedMs: number, bytesWritten: number): void
  onNotice(notice: InlineBannerNotice | null): void
}

export interface StopAndSaveResult {
  readonly saved: boolean
  readonly canceled?: boolean
  readonly filePath?: string
  readonly preservedCachePath?: string
  readonly error?: string
}

export class StreamingRecordingController {
  private readonly callbacks: RecordingControllerCallbacks
  private projectName = 'PLC实训录制'
  private sessionId: string | null = null
  private recorder: MediaRecorder | null = null
  private displayStream: MediaStream | null = null
  private micStream: MediaStream | null = null
  private audioContext: AudioContext | null = null
  private chunkQueue: Promise<void> = Promise.resolve()

  private activeStartMs = 0
  private accumulatedMs = 0
  private bytesWritten = 0
  private timerId: number | null = null
  private stopping = false
  private diskSpaceExhaustedTriggered = false

  constructor(callbacks: RecordingControllerCallbacks) {
    this.callbacks = callbacks
  }

  private getCurrentElapsedMs(): number {
    if (this.recorder?.state === 'recording') {
      return this.accumulatedMs + Math.max(0, performance.now() - this.activeStartMs)
    }
    return this.accumulatedMs
  }

  async start(options: {
    projectName: string
    preset: RecordingPreset
    micEnabled: boolean
  }): Promise<void> {
    if (this.recorder) return
    const api = window.plcDesktop?.recorder
    if (!api) {
      this.callbacks.onNotice({
        severity: 'error',
        code: 'desktop_bridge_unavailable',
        message: '本地流式录屏需在 Electron 桌面端运行。',
      })
      return
    }

    const spec = PRESET_SPECS[options.preset]
    this.projectName = options.projectName
    this.stopping = false
    this.diskSpaceExhaustedTriggered = false
    this.accumulatedMs = 0
    this.bytesWritten = 0
    this.chunkQueue = Promise.resolve()

    const displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        width: { ideal: spec.width },
        height: { ideal: spec.height },
        frameRate: { ideal: spec.frameRate },
      },
      audio: false,
    })
    this.displayStream = displayStream

    const tracks: MediaStreamTrack[] = [...displayStream.getVideoTracks()]
    let micDegraded = false

    if (options.micEnabled) {
      try {
        const micStream = await navigator.mediaDevices.getUserMedia({ audio: true })
        this.micStream = micStream
        const audioCtx = new AudioContext()
        this.audioContext = audioCtx
        const dest = audioCtx.createMediaStreamDestination()
        audioCtx.createMediaStreamSource(micStream).connect(dest)
        tracks.push(...dest.stream.getAudioTracks())
      } catch {
        micDegraded = true
      }
    }

    const { sessionId } = await api.start(options.projectName)
    this.sessionId = sessionId

    const combinedStream = new MediaStream(tracks)
    const mimeType = pickSupportedWebmMimeType()
    const recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: spec.videoBitsPerSecond,
    })
    this.recorder = recorder

    recorder.ondataavailable = (evt: BlobEvent) => {
      if (!evt.data || evt.data.size === 0 || !this.sessionId) return
      const activeId = this.sessionId
      const blob = evt.data
      this.chunkQueue = this.chunkQueue.then(async () => {
        if (this.diskSpaceExhaustedTriggered) return
        const buffer = await blob.arrayBuffer()
        const res = await api.appendChunk(activeId, new Uint8Array(buffer))
        this.bytesWritten = res.bytesWritten
        this.callbacks.onProgress(this.getCurrentElapsedMs(), this.bytesWritten)
        if (!res.ok && res.code === 'disk_space_exhausted' && !this.stopping && !this.diskSpaceExhaustedTriggered) {
          this.diskSpaceExhaustedTriggered = true
          this.callbacks.onNotice({
            severity: 'error',
            code: 'disk_space_exhausted',
            message: '磁盘剩余空间不足 100 MiB，已自动安全封尾当前有效录制片段，请选择其他盘符保存。',
          })
          // Schedule stopAndSave outside chunkQueue so awaiting chunkQueue inside stopAndSave never deadlocks
          queueMicrotask(() => {
            void this.stopAndSave('disk_space_exhausted')
          })
        }
      })
    }

    recorder.start(RECORDER_CHUNK_TIMESLICE_MS)
    this.activeStartMs = performance.now()
    this.callbacks.onStatusChange('recording')
    this.callbacks.onNotice(
      micDegraded
        ? {
            severity: 'partial',
            code: 'mic_unavailable',
            message: '未检测到可用麦克风，当前仅录制画面',
          }
        : null,
    )

    this.timerId = window.setInterval(() => {
      this.callbacks.onProgress(this.getCurrentElapsedMs(), this.bytesWritten)
    }, 250)
  }

  pause(): void {
    if (!this.recorder || this.recorder.state !== 'recording') return
    this.accumulatedMs = this.getCurrentElapsedMs()
    this.recorder.pause()
    this.callbacks.onStatusChange('paused')
    this.callbacks.onProgress(this.accumulatedMs, this.bytesWritten)
  }

  resume(): void {
    if (!this.recorder || this.recorder.state !== 'paused') return
    this.activeStartMs = performance.now()
    this.recorder.resume()
    this.callbacks.onStatusChange('recording')
  }

  async stopAndSave(
    stoppedReason: 'completed' | 'disk_space_exhausted' = 'completed',
  ): Promise<StopAndSaveResult> {
    if (!this.recorder || !this.sessionId || this.stopping) {
      return { saved: false, error: 'not_recording' }
    }
    const api = window.plcDesktop?.recorder
    if (!api) {
      return { saved: false, error: 'desktop_bridge_unavailable' }
    }

    this.stopping = true
    let targetFilePath: string | undefined

    // For normal stop-and-save, pause first and ask for save destination BEFORE stopping
    // MediaRecorder or cleaning temp chunks — canceling the save dialog preserves the recording!
    if (stoppedReason === 'completed' && typeof api.pickSavePath === 'function') {
      if (this.recorder.state === 'recording') {
        this.pause()
      }
      const pick = await api.pickSavePath(this.projectName)
      if (pick.canceled || !pick.filePath) {
        this.stopping = false
        this.callbacks.onNotice({
          severity: 'partial',
          code: 'recording_save_canceled',
          message: '已取消保存，录屏已暂停且未丢弃，可继续录制或重新保存。',
        })
        return { saved: false, canceled: true }
      }
      targetFilePath = pick.filePath
    }

    const finalDurationMs = Math.round(this.getCurrentElapsedMs())
    const activeId = this.sessionId

    if (this.timerId !== null) {
      clearInterval(this.timerId)
      this.timerId = null
    }

    this.callbacks.onStatusChange('finalizing')

    const rec = this.recorder
    if (rec.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        rec.addEventListener('stop', () => resolve(), { once: true })
        rec.stop()
      })
    }

    await this.chunkQueue
    this.releaseMediaTracks()

    const res = await api.finalizeAndSave(activeId, finalDurationMs, stoppedReason, targetFilePath)
    if (res.saved && res.filePath) {
      this.callbacks.onNotice({
        severity: 'ok',
        code: 'recording_saved',
        message: `视频已封尾保存至 ${res.filePath}（已写入 EBML 时长与可拖动索引）`,
      })
    } else if (res.canceled) {
      this.callbacks.onNotice({
        severity: 'partial',
        code: 'recording_save_canceled',
        message: '已取消保存，录屏内容未丢弃，可重新导出或放弃。',
      })
    } else if (res.error) {
      const cacheHint = res.preservedCachePath
        ? `；原缓存文件已保留于 ${res.preservedCachePath}，未丢失`
        : ''
      this.callbacks.onNotice({
        severity: 'error',
        code: 'recording_finalize_failed',
        message: `录屏封尾保存失败：${res.error}${cacheHint}`,
      })
    }

    this.sessionId = null
    this.recorder = null
    this.stopping = false
    this.diskSpaceExhaustedTriggered = false
    this.callbacks.onStatusChange('idle')
    return {
      saved: Boolean(res.saved),
      canceled: res.canceled,
      filePath: res.filePath,
      preservedCachePath: res.preservedCachePath,
      error: res.error,
    }
  }

  dispose(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId)
      this.timerId = null
    }
    this.releaseMediaTracks()
    if (this.sessionId) {
      void window.plcDesktop?.recorder.discard(this.sessionId)
      this.sessionId = null
    }
    this.recorder = null
  }

  private releaseMediaTracks(): void {
    for (const track of this.displayStream?.getTracks() ?? []) track.stop()
    for (const track of this.micStream?.getTracks() ?? []) track.stop()
    this.displayStream = null
    this.micStream = null
    if (this.audioContext) {
      void this.audioContext.close()
      this.audioContext = null
    }
  }
}

export function formatDurationClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`
}
