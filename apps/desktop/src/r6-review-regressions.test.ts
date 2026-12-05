import { describe, expect, it, vi } from 'vitest'
import { buildProjectFromStandardLab } from './labs/lab-layouts'
import { StreamingRecordingController } from './recorder/recording-controller'
import {
  getTopologyHistoryCounts,
  recordTopologyCheckpoint,
  resetTopologyHistory,
  useTopologyHistoryStore,
} from './store/topology-history'
import { useWorkbenchStore } from './store/workbench-store'

describe('Phase R6 review regressions (P1/P2)', () => {
  it('P1-3: topology history snapshots capture and restore electricalEntryMode across same-scene mode switches', () => {
    const guided = buildProjectFromStandardLab('E-02', { includeReferenceWires: false }).project
    const demo = buildProjectFromStandardLab('E-02', { includeReferenceWires: true }).project

    resetTopologyHistory('session-e02', guided, 'guided')
    expect(useTopologyHistoryStore.getState().electricalEntryMode).toBe('guided')
    expect(useTopologyHistoryStore.getState().wires).toHaveLength(0)

    recordTopologyCheckpoint(demo, 'demo')
    expect(useTopologyHistoryStore.getState().electricalEntryMode).toBe('demo')
    expect(useTopologyHistoryStore.getState().wires.length).toBeGreaterThan(0)
    expect(getTopologyHistoryCounts().undoCount).toBe(1)

    useTopologyHistoryStore.temporal.getState().undo(1)
    expect(useTopologyHistoryStore.getState().electricalEntryMode).toBe('guided')
    expect(useTopologyHistoryStore.getState().wires).toHaveLength(0)

    useTopologyHistoryStore.temporal.getState().redo(1)
    expect(useTopologyHistoryStore.getState().electricalEntryMode).toBe('demo')
    expect(useTopologyHistoryStore.getState().wires.length).toBe(demo.wires.length)
  })

  it('P1-5: opening right meter drawer while wide left schematic is open resolves in favor of meter on 1280px viewports', () => {
    const store = useWorkbenchStore.getState()
    const origWindow = globalThis.window
    vi.stubGlobal('window', { innerWidth: 1280 })

    try {
      store.openLeftDockTab('schematic')
      expect(useWorkbenchStore.getState().leftDockOpen).toBe(true)
      expect(useWorkbenchStore.getState().leftDockTab).toBe('schematic')

      // Pressing M opens meter on right — must NOT be immediately collapsed back to 0px!
      store.openDrawerTab('meter')
      expect(useWorkbenchStore.getState().drawerOpen).toBe(true)
      expect(useWorkbenchStore.getState().drawerTab).toBe('meter')
      expect(useWorkbenchStore.getState().leftDockOpen).toBe(false)

      // Opening wide schematic again resolves in favor of schematic while protecting >= 640px stage
      store.openLeftDockTab('schematic')
      expect(useWorkbenchStore.getState().leftDockOpen).toBe(true)
      expect(useWorkbenchStore.getState().leftDockTab).toBe('schematic')
      expect(useWorkbenchStore.getState().drawerOpen).toBe(false)
    } finally {
      vi.stubGlobal('window', origWindow)
    }
  })

  it('P1-1: canceling recording save dialog preserves recording in paused state and returns saved=false without discarding', async () => {
    const statuses: string[] = []
    const notices: string[] = []
    const pickSavePath = vi.fn().mockResolvedValue({ canceled: true })
    const finalizeAndSave = vi.fn().mockResolvedValue({ saved: true, filePath: 'C:/tmp/out.webm' })
    const discard = vi.fn().mockResolvedValue({ ok: true })
    const start = vi.fn().mockResolvedValue({ sessionId: 'rec-test-1' })
    const appendChunk = vi.fn().mockResolvedValue({ ok: true, bytesWritten: 128 })

    class FakeMediaRecorder {
      state: 'inactive' | 'recording' | 'paused' = 'inactive'
      ondataavailable: ((e: unknown) => void) | null = null
      private listeners = new Map<string, Array<() => void>>()
      start() {
        this.state = 'recording'
      }
      pause() {
        this.state = 'paused'
      }
      resume() {
        this.state = 'recording'
      }
      stop() {
        this.state = 'inactive'
        for (const fn of this.listeners.get('stop') ?? []) fn()
      }
      addEventListener(type: string, fn: () => void) {
        const list = this.listeners.get(type) ?? []
        list.push(fn)
        this.listeners.set(type, list)
      }
      static isTypeSupported() {
        return true
      }
    }

    class FakeMediaStream {
      private tracks: Array<{ stop: () => void }>
      constructor(tracks: Array<{ stop: () => void }> = [{ stop: vi.fn() }]) {
        this.tracks = tracks
      }
      getVideoTracks() {
        return this.tracks
      }
      getAudioTracks() {
        return []
      }
      getTracks() {
        return this.tracks
      }
    }

    const origWindow = globalThis.window
    const origNav = globalThis.navigator
    const origMr = globalThis.MediaRecorder
    const origMs = globalThis.MediaStream

    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
    vi.stubGlobal('MediaStream', FakeMediaStream)
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getDisplayMedia: vi.fn().mockResolvedValue(new FakeMediaStream()),
      },
    })
    vi.stubGlobal('window', {
      setInterval: vi.fn().mockReturnValue(1),
      clearInterval: vi.fn(),
      plcDesktop: {
        recorder: { start, appendChunk, pickSavePath, finalizeAndSave, discard },
      },
    })

    try {
      const ctrl = new StreamingRecordingController({
        onStatusChange: (s) => statuses.push(s),
        onProgress: () => {},
        onNotice: (n) => {
          if (n) notices.push(n.code)
        },
      })

      await ctrl.start({ projectName: 'A-04 水塔水位控制实训', preset: '1080p30', micEnabled: false })
      expect(statuses.at(-1)).toBe('recording')

      // 1. User clicks Stop & Save, then CANCELS OS save dialog -> recording stays paused & intact!
      const cancelRes = await ctrl.stopAndSave('completed')
      expect(cancelRes).toEqual({ saved: false, canceled: true })
      expect(finalizeAndSave).not.toHaveBeenCalled()
      expect(discard).not.toHaveBeenCalled()
      expect(statuses.at(-1)).toBe('paused')
      expect(notices.at(-1)).toBe('recording_save_canceled')

      // 2. User can still save the preserved recording afterwards!
      pickSavePath.mockResolvedValueOnce({ canceled: false, filePath: 'C:/tmp/a04.webm' })
      const okRes = await ctrl.stopAndSave('completed')
      expect(okRes.saved).toBe(true)
      expect(finalizeAndSave).toHaveBeenCalledTimes(1)
      expect(finalizeAndSave).toHaveBeenCalledWith(
        'rec-test-1',
        expect.any(Number),
        'completed',
        'C:/tmp/a04.webm',
      )
      expect(statuses.at(-1)).toBe('idle')
    } finally {
      vi.stubGlobal('window', origWindow)
      vi.stubGlobal('navigator', origNav)
      vi.stubGlobal('MediaRecorder', origMr)
      vi.stubGlobal('MediaStream', origMs)
    }
  })
})
