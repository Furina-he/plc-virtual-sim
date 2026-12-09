import { describe, expect, it } from 'vitest'
import type { MountedComponent, WireInstance } from '@plc-sim/core'
import {
  advanceIoWizardOnAddressBind,
  advanceIoWizardOnForceVerify,
  advanceIoWizardOnPortSelect,
  createInitialIoWizardState,
  resolveIoCardPlcStatus,
} from './components/workbench/IoMappingModal'
import { shouldTriggerGuidedContextWiringPick } from './guidance/guided-pick-guard'
import {
  appendManualDmmMeasurementLog,
  appendMeasurementLog,
  formatTerminalKeyHuman,
  setMeasurementEntryVerdict,
} from './guidance/measurement-log'
import {
  resolveClampEffectiveDisplay,
  resolveDmmEffectiveDisplay,
  resolveTachoEffectiveDisplay,
} from './components/workbench/BenchInstrumentOverlayCard'
import { getDevicePediaById } from '@plc-sim/training-packs'
import {
  evaluateOnboardingPolicy,
  markOnboardingSurfaceDone,
  parseLabPolicyJson,
  resolveMachineOnboardingDisabled,
  setGlobalOnboardingDisabled,
} from './lib/onboarding-policy'
import { resolvePlcConnectionPresentation } from './lib/plc-status-presentation'

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k)
    },
    setItem: (k: string, v: string) => {
      map.set(k, String(v))
    },
  }
}

describe('Phase P7b: Full-Chain UX Deepening', () => {
  it('1. Single non-intrusive onboarding: per-surface once-only memory + restore-card machine override', () => {
    const emptyStorage = createMemoryStorage()

    // First launch shows launcher card + each workbench surface once
    const first = evaluateOnboardingPolicy({ storage: emptyStorage, search: '' })
    expect(first.globallyDisabled).toBe(false)
    expect(first.showLauncherCard).toBe(true)
    expect(first.showElectricalBanner).toBe(true)
    expect(first.showAutomationBanner).toBe(true)

    // Dismissing launcher & electrical leaves automation banner eligible for first visit
    markOnboardingSurfaceDone('launcher', emptyStorage)
    markOnboardingSurfaceDone('electrical', emptyStorage)
    const afterTwo = evaluateOnboardingPolicy({ storage: emptyStorage, search: '' })
    expect(afterTwo.showLauncherCard).toBe(false)
    expect(afterTwo.showElectricalBanner).toBe(false)
    expect(afterTwo.showAutomationBanner).toBe(true)

    markOnboardingSurfaceDone('automation', emptyStorage)
    expect(evaluateOnboardingPolicy({ storage: emptyStorage, search: '' }).showAutomationBanner).toBe(
      false,
    )

    // Restore-card machine-level switch ALWAYS wins even when localStorage is freshly wiped
    const wipedStorage = createMemoryStorage()
    const machineBlocked = evaluateOnboardingPolicy({
      storage: wipedStorage,
      search: '?onboarding=on',
      machineDisableOnboarding: true,
    })
    expect(machineBlocked.globallyDisabled).toBe(true)
    expect(machineBlocked.disabledByMachineConfig).toBe(true)
    expect(machineBlocked.showLauncherCard).toBe(false)
    expect(machineBlocked.showElectricalBanner).toBe(false)
    expect(machineBlocked.showAutomationBanner).toBe(false)

    // Policy JSON and environment parsing for restore-card labs
    expect(parseLabPolicyJson('{"disableOnboarding": true}').disableOnboarding).toBe(true)
    expect(parseLabPolicyJson('{"onboarding": false}').disableOnboarding).toBe(true)
    expect(parseLabPolicyJson('not-json').disableOnboarding).toBe(false)
    expect(resolveMachineOnboardingDisabled({ envValue: '1' })).toBe(true)
    expect(
      resolveMachineOnboardingDisabled({
        envValue: '',
        policyFileContents: ['{}', '{"disableOnboarding":true}'],
      }),
    ).toBe(true)

    // User-level "不再提示" persists in storage
    setGlobalOnboardingDisabled(true, wipedStorage)
    expect(evaluateOnboardingPolicy({ storage: wipedStorage, search: '' }).globallyDisabled).toBe(
      true,
    )
  })

  it('2. Step-aware guided wiring pick guard: triggers ONLY on guided wiring under select tool', () => {
    const base = {
      isAutomationScene: false,
      electricalEntryMode: 'guided' as const,
      heroActionKind: 'wire' as const,
      activeTool: 'select' as const,
      holdingProbe: false,
      isDragging: false,
      isAssessmentOrExam: false,
    }
    expect(shouldTriggerGuidedContextWiringPick(base)).toBe(true)

    // Must NOT trigger when holding DMM probes, dragging, in exam/assessment, automation, or non-wire steps
    expect(shouldTriggerGuidedContextWiringPick({ ...base, holdingProbe: true })).toBe(false)
    expect(shouldTriggerGuidedContextWiringPick({ ...base, isDragging: true })).toBe(false)
    expect(shouldTriggerGuidedContextWiringPick({ ...base, isAssessmentOrExam: true })).toBe(false)
    expect(shouldTriggerGuidedContextWiringPick({ ...base, isAutomationScene: true })).toBe(false)
    expect(shouldTriggerGuidedContextWiringPick({ ...base, electricalEntryMode: 'troubleshoot' })).toBe(
      false,
    )
    expect(shouldTriggerGuidedContextWiringPick({ ...base, electricalEntryMode: 'autonomous' })).toBe(
      false,
    )
    expect(shouldTriggerGuidedContextWiringPick({ ...base, heroActionKind: 'power_on' })).toBe(false)
    expect(shouldTriggerGuidedContextWiringPick({ ...base, activeTool: 'screwdriver' })).toBe(false)
    expect(shouldTriggerGuidedContextWiringPick({ ...base, activeTool: 'wire' })).toBe(false)
  })

  it('3. Unified PLC status copy single source of truth: 2 built-in + 4 external states + disconnect reason', () => {
    // Built-in Soft PLC (2 states)
    const biRun = resolvePlcConnectionPresentation({
      driver: 'BUILTIN_IEC',
      builtinPlcRunning: true,
    })
    expect(biRun.label).toBe('内置软 PLC 运行中')
    expect(biRun.tone).toBe('ok')
    expect(biRun.hasReasonAction).toBe(false)

    const biIdle = resolvePlcConnectionPresentation({
      driver: 'BUILTIN_IEC',
      builtinPlcRunning: false,
    })
    expect(biIdle.label).toBe('内置软 PLC 待命')
    expect(biIdle.tone).toBe('idle')

    // External PLC (4 states)
    const extUnconn = resolvePlcConnectionPresentation({
      driver: 'SIEMENS_PLCSIM',
      bridgeState: 'Configured',
    })
    expect(extUnconn.label).toBe('未连接外部 PLC')
    expect(extUnconn.hasReasonAction).toBe(false)

    const extReady = resolvePlcConnectionPresentation({
      driver: 'SIEMENS_PLCSIM',
      bridgeState: 'BridgeReady',
    })
    expect(extReady.label).toBe('已连接 · 等待 PLC 切至 RUN')
    expect(extReady.tone).toBe('warn')

    const extSynced = resolvePlcConnectionPresentation({
      driver: 'SIEMENS_S7_TCP',
      bridgeState: 'PlcRunSynced',
      rttUs: 8400,
    })
    expect(extSynced.label).toBe('已同步 RUN · 8.4 ms')
    expect(extSynced.tone).toBe('ok')

    const extFrozen = resolvePlcConnectionPresentation({
      driver: 'MITSUBISHI_MC_TCP',
      bridgeState: 'DisconnectedFrozen',
      diagnosticMessage: '超过 60ms 看门狗心跳超时',
    })
    expect(extFrozen.label).toBe('已断线 · 机构已冻结')
    expect(extFrozen.tone).toBe('err')
    expect(extFrozen.hasReasonAction).toBe(true)
    expect(extFrozen.reasonText).toContain('看门狗')

    // IoMappingModal card status shares the exact same source of truth
    const cardFrozen = resolveIoCardPlcStatus({
      driver: 'MITSUBISHI_MC_TCP',
      bridgeState: 'DisconnectedFrozen',
    })
    expect(cardFrozen).toEqual({
      state: 'fault',
      label: 'FAULT',
      detail: '已断线 · 机构已冻结',
    })
  })

  it('4. IoMappingModal 3-step task wizard progresses cleanly from 3D device -> PLC terminal -> force verify', () => {
    let wiz = createInitialIoWizardState(true)
    expect(wiz.step).toBe(1)
    expect(wiz.selectedPortId).toBeNull()

    wiz = advanceIoWizardOnPortSelect(wiz, 'di_start')
    expect(wiz.step).toBe(2)
    expect(wiz.selectedPortId).toBe('di_start')
    expect(wiz.boundAddress).toBeNull()

    wiz = advanceIoWizardOnAddressBind(wiz, 'di_start', 'I0.0')
    expect(wiz.step).toBe(3)
    expect(wiz.boundAddress).toBe('I0.0')
    expect(wiz.verified).toBe(false)

    wiz = advanceIoWizardOnForceVerify(wiz)
    expect(wiz.step).toBe(3)
    expect(wiz.verified).toBe(true)

    // When wizard is disabled, events are pure no-ops
    const disabled = createInitialIoWizardState(false)
    expect(advanceIoWizardOnPortSelect(disabled, 'di_start')).toEqual(disabled)
  })

  it('5. Troubleshooting measurement log: human labels, 10Hz dedup, student verdict & zero exam spoiler', () => {
    const components: MountedComponent[] = [
      {
        id: 'qf1',
        catalogId: 'mcb-3p',
        designator: 'QF1',
        position: [0, 0, 0],
        rotationY: 0,
        parameters: {},
      },
      {
        id: 'km1',
        catalogId: 'contactor-ac',
        designator: 'KM1',
        position: [0.1, 0, 0],
        rotationY: 0,
        parameters: {},
      },
    ]
    const wires: WireInstance[] = [
      {
        id: 'w_l1_qf_km',
        fromComponentId: 'qf1',
        fromTerminalId: '2',
        toComponentId: 'km1',
        toTerminalId: '1',
        color: 'L1_YELLOW',
        crossSectionMm2: 2.5,
        ferrule: 'PIN',
        screwTightened: true,
        waypoints: [],
      },
    ]

    expect(formatTerminalKeyHuman('qf1:2', components)).toBe('QF1:2')
    expect(formatTerminalKeyHuman('src:L1', components)).toBe('PWR:L1')

    // Valid reading appends a human-readable entry without exposing raw wire IDs in display text
    let log = appendMeasurementLog([], {
      redKey: 'qf1:2',
      blackKey: 'km1:1',
      reading: {
        mode: 'OHM',
        numericValue: Number.POSITIVE_INFINITY,
        unit: 'Ω',
        displayText: 'OL',
        continuityBeep: false,
        fuseBlown: false,
      },
      components,
      wires,
      nowIso: '2026-12-08T00:00:00.000Z',
    })
    expect(log).toHaveLength(1)
    expect(log[0]!.pairLabel).toBe('QF1:2 ↔ KM1:1')
    expect(log[0]!.displayText).toBe('OL')
    expect(log[0]!.verdict).toBe('unmarked')
    // Neutral target resolves the connecting wire for 1-click ticket prefill (no fault oracle consulted)
    expect(log[0]!.suggestedTargetId).toBe('w_l1_qf_km')
    expect(log[0]!.suggestedTargetLabel).toContain('QF1:2 → KM1:1')
    expect(log[0]!.suggestedTargetLabel).not.toContain('w_l1_qf_km')

    // 10 Hz duplicate poll with identical reading must NOT duplicate entries
    const dedup = appendMeasurementLog(log, {
      redKey: 'qf1:2',
      blackKey: 'km1:1',
      reading: {
        mode: 'OHM',
        numericValue: Number.POSITIVE_INFINITY,
        unit: 'Ω',
        displayText: 'OL',
        continuityBeep: false,
        fuseBlown: false,
      },
      components,
      wires,
    })
    expect(dedup).toBe(log)

    // Fuse-blown / OFF mode readings are never polluted into measurement log
    const ignored = appendMeasurementLog(log, {
      redKey: 'qf1:2',
      blackKey: 'km1:1',
      reading: {
        mode: 'OHM',
        numericValue: null,
        unit: 'Ω',
        displayText: 'ERR: LIVE CIRCUIT',
        continuityBeep: false,
        fuseBlown: true,
        errorCode: 'live_resistance_measure',
      },
      components,
      wires,
    })
    expect(ignored).toBe(log)

    // Student verdict annotation toggles purely locally (never leaks exam truth)
    log = setMeasurementEntryVerdict(log, log[0]!.id, 'abnormal')
    expect(log[0]!.verdict).toBe('abnormal')

    // Manual one-click log supports HOLD / REL Δ readings and skips OFF/FUSE states
    const manualLog = appendManualDmmMeasurementLog(log, {
      redKey: 'qf1:2',
      blackKey: 'km1:1',
      mode: 'VAC',
      displayText: '+12.4 V~',
      noteTag: 'HOLD · REL Δ',
      components,
      wires,
      nowIso: '2026-12-08T00:01:00.000Z',
    })
    expect(manualLog).toHaveLength(2)
    expect(manualLog[0]!.modeLabel).toBe('V~ · HOLD · REL Δ')
    expect(manualLog[0]!.displayText).toBe('+12.4 V~')
    expect(manualLog[0]!.suggestedTargetId).toBe('w_l1_qf_km')
    expect(
      appendManualDmmMeasurementLog(manualLog, {
        redKey: 'qf1:2',
        blackKey: 'km1:1',
        mode: 'OFF',
        displayText: 'OFF',
        components,
        wires,
      }),
    ).toBe(manualLog)
  })

  it('resolves DMM/Clamp/Tacho HOLD and REL Δ displays with safety override precedence', () => {
    const live220 = {
      mode: 'VAC' as const,
      numericValue: 220.0,
      unit: 'V~',
      displayText: '220.0 V~',
      continuityBeep: false,
      fuseBlown: false,
    }
    const live207 = {
      mode: 'VAC' as const,
      numericValue: 207.6,
      unit: 'V~',
      displayText: '207.6 V~',
      continuityBeep: false,
      fuseBlown: false,
    }

    // REL Δ calculates signed voltage drop against reference
    const relRes = resolveDmmEffectiveDisplay({
      reading: live207,
      range: 'VAC',
      fuseBlown: false,
      jackError: null,
      redProbeKey: 'km1:1',
      blackProbeKey: 'src:N',
      holdSnapshot: null,
      relRef: { range: 'VAC', baseNumeric: 220.0, baseDisplay: '220.0 V~' },
    })
    expect(relRes.relActive).toBe(true)
    expect(relRes.value).toBe('-12.4')
    expect(relRes.unit).toBe('V~')
    expect(relRes.relRefText).toBe('220.0 V~')
    expect(relRes.logNoteTag).toBe('REL Δ')

    // HOLD retains frozen reading & probe pair even after probes are lifted to holster
    const holdRes = resolveDmmEffectiveDisplay({
      reading: null,
      range: 'VAC',
      fuseBlown: false,
      jackError: null,
      redProbeKey: null,
      blackProbeKey: null,
      holdSnapshot: {
        value: '220.0',
        unit: 'V~',
        range: 'VAC',
        numericValue: 220.0,
        continuityBeep: false,
        redProbeKey: 'src:L1',
        blackProbeKey: 'src:N',
        relActive: false,
        relRefText: null,
        bargraph: { ratio: 0.49, ticks: ['0', '220', '450 V'] },
      },
      relRef: null,
    })
    expect(holdRes.displayHold).toBe(true)
    expect(holdRes.value).toBe('220.0')
    expect(holdRes.canLog).toBe(true)
    expect(holdRes.logRedKey).toBe('src:L1')
    expect(holdRes.logNoteTag).toBe('HOLD')

    // Blown fuse always overrides active HOLD
    const fuseOverride = resolveDmmEffectiveDisplay({
      reading: live220,
      range: 'OHM',
      fuseBlown: true,
      jackError: null,
      redProbeKey: 'src:L1',
      blackProbeKey: 'src:N',
      holdSnapshot: {
        value: '0.4',
        unit: 'Ω',
        range: 'OHM',
        numericValue: 0.4,
        continuityBeep: false,
        redProbeKey: 'src:L1',
        blackProbeKey: 'src:N',
        relActive: false,
        relRefText: null,
        bargraph: { ratio: 0.1, ticks: ['0', '1k', '100kΩ'] },
      },
      relRef: null,
    })
    expect(fuseOverride.displayHold).toBe(false)
    expect(fuseOverride.value).toBe('FUSE')
    expect(fuseOverride.canLog).toBe(false)

    // Clamp REL Δ + Tacho HOLD
    const clampDelta = resolveClampEffectiveDisplay({
      liveAmps: 4.85,
      holdSnapshot: null,
      relRefAmps: 4.10,
    })
    expect(clampDelta.relActive).toBe(true)
    expect(clampDelta.value).toBe('+0.75')
    expect(clampDelta.relRefText).toBe('4.10 A')

    const tachoHeld = resolveTachoEffectiveDisplay({
      liveRpm: 0,
      liveDirLabel: '停转',
      holdSnapshot: { rpm: 1480, motorId: 'm1', dirLabel: '正转' },
    })
    expect(tachoHeld.displayHold).toBe(true)
    expect(tachoHeld.value).toBe('1480')
    expect(tachoHeld.dirLabel).toBe('正转')
  })

  it('fuse-rt18 pedia metadata exposes 4 real OEM sub-assemblies including CH10x38 ceramic fuse-links', () => {
    const fu = getDevicePediaById('fuse-rt18')
    expect(fu).toBeDefined()
    expect(fu?.explosionParts).toHaveLength(4)
    expect(fu?.explosionParts[3]?.nodeName).toBe('PART__L3_CERAMIC_FUSE_LINK')
    expect(fu?.supportsActionPreview).toBe(true)
  })
})
