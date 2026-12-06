import { describe, expect, it, vi } from 'vitest'
import { buildProjectFromStandardLab } from './labs/lab-layouts'
import { StreamingRecordingController } from './recorder/recording-controller'
import {
  getTopologyHistoryCounts,
  recordTopologyCheckpoint,
  resetTopologyHistory,
  useTopologyHistoryStore,
} from './store/topology-history'
import { resolveInitialBootParams, useWorkbenchStore } from './store/workbench-store'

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

  it('P1-5 / R7c: wide schematic and horizontal meter live in bottom dock while preserving >= 640px 3D stage at 1280px', () => {
    const store = useWorkbenchStore.getState()
    const origWindow = globalThis.window
    vi.stubGlobal('window', { innerWidth: 1280 })

    try {
      // Default wiring preset keeps bottom dock collapsed so 3D canvas has full vertical height
      store.applyLayoutPreset('wiring')
      expect(useWorkbenchStore.getState().bottomDockOpen).toBe(false)
      expect(useWorkbenchStore.getState().leftDockOpen).toBe(true)

      // Opening schematic routes to bottom wide dock (never squashing horizontal 3D stage)
      store.openLeftDockTab('schematic')
      expect(useWorkbenchStore.getState().bottomDockOpen).toBe(true)
      expect(useWorkbenchStore.getState().bottomDockTab).toBe('schematic')

      // Opening right inspector stays open alongside 240px left guide (1280 - 240 - 268 = 772px >= 640px)
      store.openDrawerTab('fault')
      expect(useWorkbenchStore.getState().drawerOpen).toBe(true)
      expect(useWorkbenchStore.getState().drawerTab).toBe('fault')

      // Scheme B (R9c): activating 3D bench DMM deploys it on bench without opening legacy duplicate 2D meter tabs
      store.activateBenchMeter('dmm')
      expect(useWorkbenchStore.getState().activeBenchMeter).toBe('dmm')
      expect(useWorkbenchStore.getState().benchMeters.dmm.deployed).toBe(true)

      store.openBottomDockTab('plc_io')
      expect(useWorkbenchStore.getState().bottomDockOpen).toBe(true)
      expect(useWorkbenchStore.getState().bottomDockTab).toBe('plc_io')

      // Focus-3D preset collapses left, bottom, and right panes cleanly
      store.applyLayoutPreset('focus_3d')
      expect(useWorkbenchStore.getState().leftDockOpen).toBe(false)
      expect(useWorkbenchStore.getState().bottomDockOpen).toBe(false)
      expect(useWorkbenchStore.getState().drawerOpen).toBe(false)
    } finally {
      vi.stubGlobal('window', origWindow)
    }
  })

  it('R7b / R7c: persists per-scene launcher progress summaries and parses ?bottom= boot parameters', () => {
    const bootDefault = resolveInitialBootParams('?view=workbench&scene=E-01')
    expect(bootDefault.bottomDockOpen).toBe(false)
    expect(bootDefault.bottomDockTab).toBe('schematic')

    const bootMeter = resolveInitialBootParams('?view=workbench&scene=E-01&bottom=meter&theme=dark')
    expect(bootMeter.bottomDockOpen).toBe(false)
    expect(bootMeter.bottomDockTab).toBe('schematic')
    expect(bootMeter.initialBenchMeter).toBe('dmm')
    expect(bootMeter.theme).toBe('dark')

    const bootPlc = resolveInitialBootParams('?view=workbench&scene=A-09&bottom=plc_io')
    expect(bootPlc.bottomDockOpen).toBe(true)
    expect(bootPlc.bottomDockTab).toBe('plc_io')
    expect(bootPlc.resolvedScene.isAutomation).toBe(true)

    const store = useWorkbenchStore.getState()
    store.saveRecentSession({
      sceneId: 'E-03',
      title: '三相异步电动机星三角降压启动',
      wiringMode: 'FULL_CABINET_WIRING',
      entryMode: 'guided',
      wireCount: 8,
      completedSteps: 3,
      totalSteps: 6,
      updatedAtIso: new Date().toISOString(),
      filePath: null,
    })
    const summary = useWorkbenchStore.getState().sceneProgressById['E-03']
    expect(summary).toBeDefined()
    expect(summary?.completedSteps).toBe(3)
    expect(summary?.totalSteps).toBe(6)
    expect(summary?.wireCount).toBe(8)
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
