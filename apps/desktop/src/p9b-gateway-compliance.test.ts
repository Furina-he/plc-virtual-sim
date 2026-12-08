import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  encodeIoCycleFrame,
  parsePlcAddress,
  UPI_AO_COUNT,
  UPI_DO_BYTES,
  type IPlcBridgeAdapter,
  type SidecarConnectionEvent,
  type SidecarHandshakeConfig,
} from '@plc-sim/core'
import { createDefaultHmiProjectForScene } from '@plc-sim/hmi-studio'
import {
  getBenchmarkSceneDefinition,
  getOfflineTemplateStSource,
  PlcBridgeSession,
} from '@plc-sim/sim-worker'
import { buildPlcOfflineTemplatePackage } from '@plc-sim/training-packs'
import { buildEffectiveSidecarHmiBindings } from './labs/lab-layouts'

describe('P9b PLC Gateway & Delivery Compliance Remediation (B1..B5)', () => {
  it('B1: preserves Mitsubishi D100+/D300+ preset HMI addresses even when HMI widgets carry Siemens MW20 defaults, and honors explicit Mitsubishi overrides', () => {
    for (const sceneId of ['A-09', 'A-10', 'A-14', 'A-15'] as const) {
      const def = getBenchmarkSceneDefinition(sceneId)!
      // Simulate existing Siemens preset HMI project (widgets have targetPlcAddress: 'MW20'...)
      const siemensPresetHmi = createDefaultHmiProjectForScene(sceneId, 'SIEMENS')
      const mitsuBindings = buildEffectiveSidecarHmiBindings(siemensPresetHmi, def, 'MITSUBISHI')
      expect(mitsuBindings.length).toBeGreaterThan(0)
      for (const b of mitsuBindings) {
        const parsed = parsePlcAddress('MITSUBISHI', b.plcAddress)
        expect(parsed.ok, `${sceneId} Mitsubishi HMI reg ${b.regIndex} got invalid "${b.plcAddress}"`).toBe(true)
        expect(b.plcAddress.startsWith('D')).toBe(true)
      }

      // Explicit Mitsubishi user override (e.g. D450 on reg 0) IS preserved
      const overriddenHmi = createDefaultHmiProjectForScene(sceneId, 'MITSUBISHI')
      const firstReg0Widget = overriddenHmi.screens[0]!.widgets.find(
        (w) => w.hmiRegisterIndex === 0 && Boolean(w.targetPlcAddress),
      )
      expect(firstReg0Widget?.targetPlcAddress).toMatch(/^D(100|300)$/)
      const customHmi = {
        ...overriddenHmi,
        screens: overriddenHmi.screens.map((s, si) =>
          si !== 0
            ? s
            : {
                ...s,
                widgets: s.widgets.map((w) =>
                  w.id === firstReg0Widget?.id ? { ...w, targetPlcAddress: 'D450' } : w,
                ),
              },
        ),
      }
      const customBindings = buildEffectiveSidecarHmiBindings(customHmi, def, 'MITSUBISHI')
      expect(customBindings.find((b) => b.regIndex === 0)?.plcAddress).toBe('D450')
    }
  })

  it('B3: clears stale-epoch inFlight cleanly on reconnect/reconfigure so delayed old replies never freeze the new session', async () => {
    let releaseEpoch1Reply: ((val: Uint8Array) => void) | null = null
    let currentEpoch = 0

    const delayedAdapter: IPlcBridgeAdapter = {
      driver: 'SIEMENS_PLCSIM',
      state: 'PlcRunSynced',
      async connect(config: SidecarHandshakeConfig): Promise<SidecarConnectionEvent> {
        currentEpoch = config.sessionEpoch
        return {
          sessionEpoch: config.sessionEpoch,
          state: 'PlcRunSynced',
          code: 'ok',
        }
      },
      async disconnect(): Promise<void> {},
      async exchangeIoCycle(frameBytes: Uint8Array): Promise<Uint8Array> {
        const reqEpoch = new DataView(frameBytes.buffer, frameBytes.byteOffset, frameBytes.byteLength).getUint32(1, true)
        const reply = encodeIoCycleFrame({
          sessionEpoch: reqEpoch,
          tick: 1,
          bitPayload: new Uint8Array(UPI_DO_BYTES),
          analogPayload: new Int16Array(UPI_AO_COUNT),
        })
        if (reqEpoch === 1) {
          return new Promise<Uint8Array>((resolveReply) => {
            releaseEpoch1Reply = resolveReply
          })
        }
        return reply
      },
      async syncHmiRegisters(): Promise<Uint8Array | null> {
        return null
      },
    }

    const frozenCalls: string[] = []
    const session = new PlcBridgeSession({
      readOutgoingIo: () => ({
        tick: 1,
        diBytes: new Uint8Array(UPI_DO_BYTES),
        aiValues: new Int16Array(UPI_AO_COUNT),
      }),
      applyIncomingIo: () => {},
      drainOutgoingHmiDeltas: () => [],
      applyIncomingHmiDeltas: () => {},
      onFreezeOutputs: (code) => frozenCalls.push(code),
    })

    await session.connect(
      delayedAdapter,
      { driver: 'SIEMENS_PLCSIM', host: '127.0.0.1', port: 102, cycleIntervalMs: 20 },
      { autoStartLoop: false },
    )
    expect(session.currentEpoch).toBe(1)

    // Start epoch 1 cycle which stays stalled in flight
    const stalledEpoch1Promise = session.exchangeCycleOnce(false)
    expect(releaseEpoch1Reply).not.toBeNull()

    // Reconfigure / reconnect to epoch 2 WHILE epoch 1 is still stalled in flight!
    await session.reconfigureActiveSession({ ioMappings: [] })
    expect(session.currentEpoch).toBe(2)
    expect(currentEpoch).toBe(2)

    // Epoch 2 cycles MUST succeed immediately with ZERO missedCycles and ZERO watchdog freeze!
    for (let i = 0; i < 4; i++) {
      const ok = await session.exchangeCycleOnce(false)
      expect(ok).toBe(true)
    }
    expect(session.getSnapshot().missedCycles).toBe(0)
    expect(session.currentState).toBe('PlcRunSynced')
    expect(frozenCalls).toHaveLength(0)

    // Now resolve the late epoch 1 reply -> MUST be ignored without poisoning epoch 2!
    releaseEpoch1Reply!(
      encodeIoCycleFrame({
        sessionEpoch: 1,
        tick: 1,
        bitPayload: new Uint8Array(UPI_DO_BYTES),
        analogPayload: new Int16Array(UPI_AO_COUNT),
      }),
    )
    await stalledEpoch1Promise
    expect(await session.exchangeCycleOnce(false)).toBe(true)
    expect(session.currentState).toBe('PlcRunSynced')
    expect(frozenCalls).toHaveLength(0)
  })

  it('B4: exports real executable Siemens TIA Portal SCL (FB + instance DB + Main OB call) with timer mapping', () => {
    const def = getBenchmarkSceneDefinition('A-01')!
    const pkg = buildPlcOfflineTemplatePackage({
      sceneId: def.id,
      title: def.title,
      brand: 'SIEMENS',
      targetProfile: 'SIMULATOR',
      ports: def.ports,
      hmiBindings: def.hmiBindings,
      demoStSource: getOfflineTemplateStSource('A-01'),
    })
    const scl = pkg.programFile.content
    expect(scl).toContain('FUNCTION_BLOCK "FB_A_01"')
    expect(scl).toContain('t_step : TON_TIME;')
    expect(scl).toContain('DATA_BLOCK "DB_A_01"')
    expect(scl).toContain('ORGANIZATION_BLOCK "Main"')
    expect(scl).toContain('btn_start := "btn_start"')
    expect(scl).toContain('seg_a => "seg_a"')
    // Ensure logic is real executable code, NOT commented out!
    expect(scl).toContain('#running := TRUE;')
    expect(scl).not.toContain('// PROGRAM Main')
  })

  it('B5: embeds full Lucide ISC license text in THIRD_PARTY_NOTICES.md and removes stale P0/local path from README.md', () => {
    const root = resolve(__dirname, '../../..')
    const notices = readFileSync(resolve(root, 'THIRD_PARTY_NOTICES.md'), 'utf8')
    expect(notices).toContain('ISC License')
    expect(notices).toContain('Copyright (c) 2026 Lucide Icons and Contributors')
    expect(notices).toContain('Permission to use, copy, modify, and/or distribute this software')
    expect(notices).toContain('The MIT License (MIT)')

    const readme = readFileSync(resolve(root, 'README.md'), 'utf8')
    expect(readme).not.toContain('C:/Users/34683')
    expect(readme).not.toContain('P0 混合工程脚手架')
    expect(readme).toContain('python scripts/check_docs.py --root . --check-code-refs')
  })
})
