import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  encryptFaultBundle,
  parsePlcAddress,
  resolvePlcAddressBitSlot,
  validatePlcAddressForPort,
} from '@plc-sim/core'
import { buildStandardElectricalLabNetlist, CircuitSimulationEngine } from '@plc-sim/circuit-solver'
import { classifySevenSegIslands } from '@plc-sim/scene-3d'
import {
  AutomationSceneCoordinator,
  DEMO_LADDER_PROGRAMS,
  runLadderSelfCheck,
  SimKernel,
} from '@plc-sim/sim-worker'
import { createRecorderSession } from '../electron/recorder-writer'
import { evaluateWorkbenchGuidance } from './guidance/guidance-engine'
import {
  advanceVerificationMilestones,
  createInitialVerificationMilestones,
} from './guidance/verification-milestones'
import { buildProjectFromAutomationScene, buildProjectFromStandardLab } from './labs/lab-layouts'
import { validateAndBuildTeacherFault } from './lib/fault-authoring'
import { resolvePlcConnectionPresentation } from './lib/plc-status-presentation'
import { StreamingRecordingController } from './recorder/recording-controller'
import { getElectricalSchematicDocument } from './schematics/electrical-schematics'
import {
  clearAllLadderSessionDrafts,
  mergeActiveLadderDraftsIntoProject,
  setLadderSessionDraft,
} from './store/ladder-history'
import { serializeCircuitState, type SerializedCircuitSnapshot } from './worker/sim-protocol'

function makeSerializedFromKernel(kernel: SimKernel): SerializedCircuitSnapshot {
  const engine = kernel.getCircuitEngine()!
  const upi = kernel.upi.readSnapshot()
  return serializeCircuitState({
    snap: kernel.getLastCircuitSnapshot(),
    constructionMode: engine.getConstructionMode(),
    mainPowerEnergized: engine.isMainPowerEnergized(),
    benchSupplyOn: engine.isBenchSupplyOn(),
    upstreamSupplyLive: engine.isUpstreamSupplyLive(),
    devices: engine.getDevices(),
    wireInstances: engine.getWires(),
    switchesPressed: engine.getSwitchesPressedSnapshot(),
    audit: kernel.getTroubleshootingAuditSummary(),
    automation: kernel.getAutomationStatus(),
    plcBridge: kernel.getPlcBridgeSnapshot(),
    upiHeader: {
      tick: upi.telemetry.tick,
      solverTimeUs: upi.telemetry.solverTimeUs,
      sidecarRttUs: upi.telemetry.sidecarRttUs,
      simSpeedPermille: upi.telemetry.simSpeedPermille,
      statusFlags: upi.telemetry.statusAndFaultFlags,
    },
  })
}

describe('P9a Audit Remediation Regression Suite (A1..A10)', () => {
  afterEach(() => {
    clearAllLadderSessionDrafts()
  })

  it('A1: isolates upstream PWR->QF1 live voltage with benchSupplyOn and blocks live incoming wire removal', () => {
    const tpl = buildStandardElectricalLabNetlist('E-06')
    const kernel = new SimKernel()
    kernel.loadElectricalCircuit({
      devices: tpl.devices,
      wires: tpl.wires,
      benchSupplyOn: true,
      constructionMode: 'fast',
    })
    const engine = kernel.getCircuitEngine()!
    engine.setBreakerClosed('qf1', false)
    kernel.stepOnce()

    expect(engine.isMainPowerEnergized()).toBe(false)
    expect(engine.isBenchSupplyOn()).toBe(true)
    expect(engine.isUpstreamSupplyLive()).toBe(true)

    // QF1:L1 to source N is genuinely live at ~220 V while QF1 is open
    const srcId = engine.getDevices().find((d) => d.kind === 'THREE_PHASE_SOURCE')!.id
    const liveVac = kernel.measureMultimeter('VAC', 'qf1:L1', `${srcId}:N`)
    expect(liveVac.numericValue).toBeGreaterThan(215)
    expect(liveVac.numericValue).toBeLessThan(225)

    // Removing live incoming feeder PWR:L1 -> QF1:L1 MUST be blocked
    const incomingWire = engine
      .getWires()
      .find(
        (w) =>
          (w.fromComponentId === srcId && w.toComponentId === 'qf1') ||
          (w.fromComponentId === 'qf1' && w.toComponentId === srcId),
      )!
    expect(incomingWire).toBeDefined()
    const blockedRemove = kernel.removeWire(incomingWire.id, 'cutter')
    expect(blockedRemove.ok).toBe(false)
    if (!blockedRemove.ok) {
      expect(blockedRemove.code).toBe('live_wiring_forbidden')
      expect(blockedRemove.message).toContain('实训台总电源')
    }

    // Downstream wire isolated by open QF1 can still be removed safely
    const downstreamWire = engine
      .getWires()
      .find((w) => w.fromComponentId === 'hl1' || w.toComponentId === 'hl1')!
    expect(downstreamWire).toBeDefined()
    expect(kernel.removeWire(downstreamWire.id, 'cutter').ok).toBe(true)

    // Cutting off Bench Main Supply drops incoming line to 0 V and permits incoming wire removal
    kernel.setBenchSupplyOn(false)
    kernel.stepOnce()
    expect(engine.isUpstreamSupplyLive()).toBe(false)
    const zeroVac = kernel.measureMultimeter('VAC', 'qf1:L1', `${srcId}:N`)
    expect(zeroVac.numericValue).toBeLessThan(0.1)
    expect(kernel.removeWire(incomingWire.id, 'cutter').ok).toBe(true)
  })

  it('A2: E-06 requires full overload protection sequence (run -> FR1 trip -> M1 stop + HL2 -> reset) and shows honest post-power-off copy', () => {
    const built = buildProjectFromStandardLab('E-06', {
      includeReferenceWires: true,
      initialBreakerClosed: false,
    })
    const kernel = new SimKernel()
    kernel.loadElectricalCircuit({
      ...built.circuitInit,
      benchSupplyOn: true,
      constructionMode: 'fast',
    })
    const engine = kernel.getCircuitEngine()!
    let milestones = createInitialVerificationMilestones('E-06')
    expect(milestones.totalCount).toBe(4)

    // Close QF1 & start M1 via SB2
    engine.setBreakerClosed('qf1', true)
    engine.setSwitchPressed('sb2', true)
    for (let i = 0; i < 40; i++) kernel.stepOnce()
    engine.setSwitchPressed('sb2', false)
    for (let i = 0; i < 40; i++) kernel.stepOnce()

    milestones = advanceVerificationMilestones(milestones, makeSerializedFromKernel(kernel))
    // Simply starting motor MUST NOT pass E-06 verification!
    expect(milestones.achievedCount).toBe(1)
    expect(milestones.allAchieved).toBe(false)

    // Trigger FR1 overload trip -> KM1 drops, M1 coasts down, HL2 lights
    engine.triggerThermalRelayTest('fr1')
    for (let i = 0; i < 300; i++) {
      kernel.stepOnce()
      milestones = advanceVerificationMilestones(milestones, makeSerializedFromKernel(kernel))
    }
    expect(milestones.achievedCount).toBe(3)
    expect(milestones.allAchieved).toBe(false)

    // Reset FR1 -> HL2 turns off -> all 4 milestones achieved!
    engine.resetThermalRelay('fr1')
    for (let i = 0; i < 20; i++) {
      kernel.stepOnce()
      milestones = advanceVerificationMilestones(milestones, makeSerializedFromKernel(kernel))
    }
    expect(milestones.achievedCount).toBe(4)
    expect(milestones.allAchieved).toBe(true)

    // Open QF1 after verification passed -> keeps completed 5/5 but MUST NOT claim circuit is running!
    engine.setBreakerClosed('qf1', false)
    kernel.stepOnce()
    const snapOff = makeSerializedFromKernel(kernel)
    const guidance = evaluateWorkbenchGuidance({
      project: built.project,
      effectiveWires: built.project.wires,
      entryMode: 'demo',
      constructionMode: 'fast',
      simSnap: snapOff,
      verificationMilestones: milestones,
      activeTool: 'select',
      schematicOpenedOnce: true,
      meterMeasuredOnce: false,
      repairedOnce: false,
      ticketSubmittedPassed: false,
    })
    expect(guidance.completedCount).toBe(5)
    expect(guidance.heroAction.title).not.toContain('电路已闭环正常运行')
    expect(guidance.heroAction.badge).toContain('历史成绩')
    expect(guidance.heroAction.title).toContain('上游进线带电')
  })

  it('A3: A-02 rejects incomplete 2-rung base-only program and A-18 rejects stationary gate-toggle cheat, while demos pass', () => {
    const a02CheatSource = `
PROGRAM Main
VAR_INPUT
  btn_start     : BOOL;
  btn_stop      : BOOL;
  btn_reset     : BOOL;
  sq_base_entry : BOOL;
  sq_part_a_pos : BOOL;
  sq_part_b_pos : BOOL;
  sq_press_pos  : BOOL;
  sq_press_down : BOOL;
  sq_exit_done  : BOOL;
END_VAR
VAR_OUTPUT
  km_belt       : BOOL;
  yv_base_push  : BOOL;
  yv_drop_a     : BOOL;
  yv_drop_b     : BOOL;
  yv_press_down : BOOL;
  yv_sort_eject : BOOL;
  lamp_run      : BOOL;
END_VAR
LADDER
  |btn_start| (km_belt);
  |btn_start| (yv_base_push);
END_LADDER
END_PROGRAM
`.trim()

    const a02Cheat = runLadderSelfCheck({
      sceneId: 'A-02',
      source: a02CheatSource,
      maxSimSeconds: 10,
    })
    expect(a02Cheat.passed).toBe(false)
    expect(a02Cheat.completedCycles).toBe(0)
    expect(a02Cheat.alarmMessage ?? a02Cheat.summary).toContain('未完成装配工序')

    const a02Demo = runLadderSelfCheck({
      sceneId: 'A-02',
      source: DEMO_LADDER_PROGRAMS['A-02'],
      maxSimSeconds: 15,
    })
    expect(a02Demo.passed).toBe(true)
    expect(a02Demo.completedCycles).toBeGreaterThanOrEqual(1)

    const a18CheatSource = `
PROGRAM Main
VAR_INPUT
  btn_start : BOOL;
  btn_stop  : BOOL;
  sb_call_1 : BOOL;
  sb_call_2 : BOOL;
  sb_call_3 : BOOL;
  sb_call_4 : BOOL;
  sq_pos_1  : BOOL;
  sq_pos_2  : BOOL;
  sq_pos_3  : BOOL;
  sq_pos_4  : BOOL;
END_VAR
VAR_OUTPUT
  km_right       : BOOL;
  km_left        : BOOL;
  yv_load_gate   : BOOL;
  yv_unload_gate : BOOL;
  lamp_moving    : BOOL;
  lamp_arrived   : BOOL;
  lamp_alarm     : BOOL;
END_VAR
VAR
  t_open : TON;
END_VAR
LADDER
  |btn_start| |/t_open.Q| t_open(IN, PT := T#300ms);
  |btn_start| |/t_open.Q| (yv_load_gate);
END_LADDER
END_PROGRAM
`.trim()

    const a18Cheat = runLadderSelfCheck({
      sceneId: 'A-18',
      source: a18CheatSource,
      maxSimSeconds: 10,
    })
    expect(a18Cheat.passed).toBe(false)
    expect(a18Cheat.completedCycles).toBe(0)

    const a18Demo = runLadderSelfCheck({
      sceneId: 'A-18',
      source: DEMO_LADDER_PROGRAMS['A-18'],
      maxSimSeconds: 15,
    })
    expect(a18Demo.passed).toBe(true)
    expect(a18Demo.completedCycles).toBeGreaterThanOrEqual(1)
  })

  it('A4: segregates PLC memory areas (I0.0 vs M0.0, X000 vs M0) into distinct bit slots with independent forcing', () => {
    const i00 = parsePlcAddress('SIEMENS', 'I0.0')
    const m00 = parsePlcAddress('SIEMENS', 'M0.0')
    const x000 = parsePlcAddress('MITSUBISHI', 'X000')
    const m0 = parsePlcAddress('MITSUBISHI', 'M0')
    const m100 = parsePlcAddress('MITSUBISHI', 'M100')

    expect(i00.ok && resolvePlcAddressBitSlot(i00.address)).toBe(0)
    expect(m00.ok && resolvePlcAddressBitSlot(m00.address)).toBe(128)
    expect(x000.ok && resolvePlcAddressBitSlot(x000.address)).toBe(0)
    expect(m0.ok && resolvePlcAddressBitSlot(m0.address)).toBe(128)
    expect(m100.ok && resolvePlcAddressBitSlot(m100.address)).toBe(228)

    const validatedM00 = validatePlcAddressForPort('SIEMENS', 'DI', 'M0.0')
    expect(validatedM00.ok && validatedM00.slot).toBe(128)

    // Verify independent DI forcing in AutomationSceneCoordinator when one port is I0.0 and another is M0.0
    const kernel = new SimKernel()
    const runner = new AutomationSceneCoordinator(kernel.upi)
    runner.loadScene('A-01', {
      brand: 'SIEMENS',
      ioMappings: [
        { portId: 'btn_start', plcAddress: 'I0.0' },
        { portId: 'btn_stop', plcAddress: 'M0.0' },
        { portId: 'btn_reset', plcAddress: 'I0.2' },
        { portId: 'seg_a', plcAddress: 'Q0.0' },
      ],
      autoStartBuiltinDemo: false,
    })
    runner.setOperatorControl('btn_start', false)
    runner.setOperatorControl('btn_stop', false)

    expect(runner.setPortForceDigital('btn_start', true, true)).toBe(true)
    runner.step(0.01, 1, false)
    let st = runner.getStatus()!
    expect(st.forceDiPorts['btn_start']).toEqual({ enabled: true, value: true })
    expect(st.forceDiPorts['btn_stop']?.enabled).toBe(false)
    expect(st.diPortValues['btn_start']).toBe(true)
    expect(st.diPortValues['btn_stop']).toBe(false)

    // Force M0.0 independently and release I0.0 -> M0.0 stays forced!
    expect(runner.setPortForceDigital('btn_stop', true, true)).toBe(true)
    expect(runner.setPortForceDigital('btn_start', false, false)).toBe(true)
    runner.step(0.01, 2, false)
    st = runner.getStatus()!
    expect(st.forceDiPorts['btn_start']?.enabled).toBe(false)
    expect(st.forceDiPorts['btn_stop']).toEqual({ enabled: true, value: true })
    expect(st.diPortValues['btn_start']).toBe(false)
    expect(st.diPortValues['btn_stop']).toBe(true)
  })

  it('A5: merges in-memory ladder drafts into project.plcPrograms before saving or switching scenes', () => {
    const project = buildProjectFromAutomationScene('A-01')
    const scope = `${project.projectId}:3`
    const customSource = DEMO_LADDER_PROGRAMS['A-01'].replace('T#600ms', 'T#900ms')
    setLadderSessionDraft(`${scope}::A-01:autonomous`, {
      source: customSource,
      dirty: true,
    })

    const merged = mergeActiveLadderDraftsIntoProject(project, scope, '2026-12-08T12:00:00.000Z')
    expect(merged.mergedCount).toBe(1)
    expect(merged.project.plcPrograms?.['A-01']?.byMode?.autonomous).toBe(customSource)
    expect(merged.project.plcPrograms?.['A-01']?.mode).toBe('autonomous')
  })

  it('A6: breaks low-space recorder deadlock and preserves cache when export destination fails', async () => {
    // 1. RecorderController low-space path settles promptly without self-deadlock
    const fakeTrack = { stop: vi.fn() } as unknown as MediaStreamTrack
    const fakeStream = {
      getTracks: () => [fakeTrack],
      getVideoTracks: () => [fakeTrack],
    } as unknown as MediaStream
    let dataHandler: ((evt: { data: Blob }) => void) | null = null
    let stopHandler: (() => void) | null = null
    const fakeRecorder = {
      state: 'inactive' as 'inactive' | 'recording' | 'paused',
      set ondataavailable(fn: ((evt: { data: Blob }) => void) | null) {
        dataHandler = fn
      },
      start: vi.fn(() => {
        fakeRecorder.state = 'recording'
      }),
      stop: vi.fn(() => {
        fakeRecorder.state = 'inactive'
        stopHandler?.()
      }),
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'stop') stopHandler = cb
      }),
    }

    const finalizeAndSave = vi.fn().mockResolvedValue({
      saved: true,
      filePath: 'D:/backup/saved.webm',
      stoppedReason: 'disk_space_exhausted',
    })
    const appendChunk = vi
      .fn()
      .mockResolvedValue({ ok: false, code: 'disk_space_exhausted', bytesWritten: 64 })

    const origNav = globalThis.navigator
    const origWin = (globalThis as { window?: unknown }).window
    const origMediaStream = (globalThis as { MediaStream?: unknown }).MediaStream
    const origMediaRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder
    try {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { mediaDevices: { getDisplayMedia: vi.fn().mockResolvedValue(fakeStream) } },
      })
      ;(globalThis as { MediaStream?: unknown }).MediaStream = function () {
        return fakeStream
      }
      ;(globalThis as { MediaRecorder?: unknown }).MediaRecorder = Object.assign(
        function () {
          return fakeRecorder
        },
        { isTypeSupported: () => true },
      )
      ;(globalThis as { window?: unknown }).window = {
        setInterval: globalThis.setInterval.bind(globalThis),
        plcDesktop: {
          recorder: {
            start: vi.fn().mockResolvedValue({ sessionId: 'sess-low-disk' }),
            appendChunk,
            pickSavePath: vi.fn(),
            finalizeAndSave,
            discard: vi.fn(),
          },
        },
      }

      const statuses: string[] = []
      const ctrl = new StreamingRecordingController({
        onStatusChange: (s) => statuses.push(s),
        onProgress: () => {},
        onNotice: () => {},
      })
      await ctrl.start({ projectName: 'LowDiskTest', preset: '720p24', micEnabled: false })
      dataHandler?.({
        data: { size: 16, arrayBuffer: async () => new ArrayBuffer(16) } as unknown as Blob,
      })

      // Wait briefly; must NOT deadlock and MUST call finalizeAndSave('sess-low-disk', ..., 'disk_space_exhausted')
      await new Promise((r) => setTimeout(r, 80))
      expect(finalizeAndSave).toHaveBeenCalledTimes(1)
      expect(finalizeAndSave.mock.calls[0]?.[0]).toBe('sess-low-disk')
      expect(finalizeAndSave.mock.calls[0]?.[2]).toBe('disk_space_exhausted')
      expect(statuses[statuses.length - 1]).toBe('idle')
    } finally {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav })
      ;(globalThis as { window?: unknown }).window = origWin
      ;(globalThis as { MediaStream?: unknown }).MediaStream = origMediaStream
      ;(globalThis as { MediaRecorder?: unknown }).MediaRecorder = origMediaRecorder
    }

    // 2. Recorder writer keeps temp file intact if exportTo fails, and idempotent finalize allows retry
    const dir = join(tmpdir(), `plc-p9a-rec-${Date.now()}`)
    mkdirSync(dir, { recursive: true })
    try {
      const rec = createRecorderSession(
        { projectName: 'RetryTest', cacheDir: dir },
        { getFreeDiskBytes: () => 500 * 1024 * 1024 },
      )
      await rec.appendChunk(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]))
      const fin1 = await rec.finalize(1200, 'completed')
      expect(existsSync(fin1.patchedFilePath)).toBe(true)

      // Exporting into nonexistent nested directory throws, but temp cache stays intact!
      expect(() => rec.exportTo(join(dir, 'nonexistent-drive', 'out.webm'))).toThrow()
      expect(existsSync(fin1.patchedFilePath)).toBe(true)

      // Retry finalize (idempotent) + export to valid path succeeds!
      const fin2 = await rec.finalize(1200, 'completed')
      expect(fin2.patchedFilePath).toBe(fin1.patchedFilePath)
      const validOut = join(dir, 'recovered.webm')
      rec.exportTo(validOut)
      expect(existsSync(validOut)).toBe(true)
      rec.cleanup()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('A7: schematic terminal circular hitboxes are strictly disjoint across all 8 electrical labs', () => {
    for (const labId of ['E-01', 'E-02', 'E-03', 'E-04', 'E-05', 'E-06', 'E-07', 'E-08']) {
      const doc = getElectricalSchematicDocument(labId)
      const radii = doc.anchors.map((a, i) => {
        let minDist = Infinity
        for (let j = 0; j < doc.anchors.length; j++) {
          if (i === j) continue
          const d = Math.hypot(a.x - doc.anchors[j]!.x, a.y - doc.anchors[j]!.y)
          if (d < minDist) minDist = d
        }
        return Math.min(10, Math.max(5.5, minDist * 0.44))
      })
      for (let i = 0; i < doc.anchors.length; i++) {
        for (let j = i + 1; j < doc.anchors.length; j++) {
          const d = Math.hypot(
            doc.anchors[i]!.x - doc.anchors[j]!.x,
            doc.anchors[i]!.y - doc.anchors[j]!.y,
          )
          // Guaranteed center-click isolation: neither circle reaches the other terminal's center
          expect(radii[i]!).toBeLessThan(d)
          expect(radii[j]!).toBeLessThan(d)
        }
      }
    }
  })

  it('A8: classifies all 8 CAD 7-segment islands accurately and drives OFF/ON emissive cleanly', () => {
    // Exact bounding boxes extracted from assets/scenes/seven-seg-display.glb red primitive
    const cadIslands = [
      { cx: 0.3726, cy: 0.3196, dx: 0.2202, dy: 0.6113 }, // b
      { cx: 0.0863, cy: 0.6097, dx: 0.6961, dy: 0.1421 }, // a
      { cx: -0.0003, cy: 0.0018, dx: 0.6396, dy: 0.1421 }, // g
      { cx: -0.2917, cy: 0.3232, dx: 0.1988, dy: 0.6185 }, // f
      { cx: -0.0867, cy: -0.606, dx: 0.696, dy: 0.1421 }, // d
      { cx: -0.3804, cy: -0.3164, dx: 0.2053, dy: 0.6102 }, // e
      { cx: 0.4537, cy: -0.5943, dx: 0.1684, dy: 0.1671 }, // dp
      { cx: 0.2838, cy: -0.32, dx: 0.2137, dy: 0.6174 }, // c
    ]
    const classified = classifySevenSegIslands(cadIslands)
    expect(classified.get(0)).toBe('b')
    expect(classified.get(1)).toBe('a')
    expect(classified.get(2)).toBe('g')
    expect(classified.get(3)).toBe('f')
    expect(classified.get(4)).toBe('d')
    expect(classified.get(5)).toBe('e')
    expect(classified.get(6)).toBe('dp')
    expect(classified.get(7)).toBe('c')
  })

  it('A9: enforces PARAM_MISCONFIG validation in teacher authoring and blocks re-unlocking active encrypted exam', async () => {
    const tpl = buildStandardElectricalLabNetlist('E-06')

    // Rejects PARAM_MISCONFIG on a wire or contactor
    const invalidOnWire = validateAndBuildTeacherFault({
      id: 'f1',
      targetId: tpl.wires[0]!.id,
      kind: 'PARAM_MISCONFIG',
      devices: tpl.devices,
      wires: tpl.wires,
    })
    expect(invalidOnWire.ok).toBe(false)

    // Rejects PARAM_MISCONFIG on FR1 without overrideParamKey/Value
    const missingParam = validateAndBuildTeacherFault({
      id: 'f2',
      targetId: 'fr1',
      kind: 'PARAM_MISCONFIG',
      devices: tpl.devices,
      wires: tpl.wires,
    })
    expect(missingParam.ok).toBe(false)

    // Accepts valid PARAM_MISCONFIG on FR1 and applies it in MNA engine
    const validParam = validateAndBuildTeacherFault({
      id: 'f3',
      targetId: 'fr1',
      kind: 'PARAM_MISCONFIG',
      devices: tpl.devices,
      wires: tpl.wires,
      overrideParamKey: 'ratedCurrentAmps',
      overrideParamValue: 0.5,
    })
    expect(validParam.ok).toBe(true)
    if (validParam.ok) {
      const engine = new CircuitSimulationEngine({
        devices: tpl.devices,
        wires: tpl.wires,
        faults: [validParam.fault],
      })
      engine.setBreakerClosed('qf1', true)
      engine.setSwitchPressed('sb2', true)
      for (let i = 0; i < 60; i++) engine.step(0.01)
      // Rated current overridden to 0.5A -> normal ~3.6A motor current trips FR1 rapidly!
      expect(engine.getLastSnapshot()!.thermalRelays.get('fr1')!.tripped).toBe(true)
    }

    // Encrypted exam lock prevents re-unlocking to wipe violations
    const bundle = await encryptFaultBundle(
      [{ id: 'exam_1', targetId: 'km1', kind: 'COIL_BURNED' }],
      'secret1234',
    )
    const kernel = new SimKernel()
    kernel.loadElectricalCircuit(
      { devices: tpl.devices, wires: tpl.wires, benchSupplyOn: true },
      { encryptedExamLocked: true },
    )
    const firstUnlock = await kernel.loadEncryptedExamBundle(
      { devices: tpl.devices, wires: tpl.wires, benchSupplyOn: true },
      bundle,
      'secret1234',
    )
    expect(firstUnlock.ok).toBe(true)

    // Commit a live safety violation
    kernel.getCircuitEngine()!.setBreakerClosed('qf1', true)
    kernel.stepOnce()
    kernel.removeWire(tpl.wires[0]!.id, 'cutter')
    expect(kernel.getTroubleshootingAuditSummary().liveSafetyViolationCount).toBe(1)

    // Attempting to re-unlock MUST be rejected and MUST preserve violation count!
    const secondUnlock = await kernel.loadEncryptedExamBundle(
      { devices: tpl.devices, wires: tpl.wires, benchSupplyOn: true },
      bundle,
      'secret1234',
    )
    expect(secondUnlock.ok).toBe(false)
    expect(kernel.getTroubleshootingAuditSummary().liveSafetyViolationCount).toBe(1)
  })

  it('A10: separates HMI screen mode from honest PLC controller runtime state', () => {
    const standby = resolvePlcConnectionPresentation({
      driver: 'BUILTIN_IEC',
      builtinPlcRunning: false,
    })
    expect(standby.tone).toBe('idle')
    expect(standby.label).toBe('内置软 PLC 待命')

    const running = resolvePlcConnectionPresentation({
      driver: 'BUILTIN_IEC',
      builtinPlcRunning: true,
    })
    expect(running.tone).toBe('ok')
    expect(running.label).toBe('内置软 PLC 运行中')

    const disconnected = resolvePlcConnectionPresentation({
      driver: 'SIEMENS_S7_TCP',
      bridgeState: 'DisconnectedFrozen',
    })
    expect(disconnected.tone).toBe('err')
    expect(disconnected.label).toContain('已断线')
  })
})
