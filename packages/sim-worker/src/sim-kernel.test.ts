import { describe, expect, it } from 'vitest'
import {
  getBit,
  UPI_STATUS_DISCONNECTED_FROZEN,
  UPI_STATUS_LIVE_FAULT_ACTIVE,
} from '@plc-sim/core'
import { SimKernel } from './index'

describe('SimKernel 100Hz invariants', () => {
  it('allows 1x/2x/5x in BUILTIN_IEC mode and forces 1.0x lock for external PLC drivers', () => {
    const kernel = new SimKernel()
    kernel.configureDriver('BUILTIN_IEC', 'PlcRunSynced')
    expect(kernel.setRequestedSpeed(5)).toBe(5)

    kernel.configureDriver('SIEMENS_PLCSIM', 'PlcRunSynced')
    expect(kernel.getEffectiveSpeed()).toBe(1)
    expect(kernel.setRequestedSpeed(5)).toBe(1)

    kernel.stepOnce(250)
    const snap = kernel.upi.readSnapshot()
    expect(snap.telemetry.simSpeedPermille).toBe(1000)
  })

  it('transitions to DisconnectedFrozen and zeros DO/AO after 3 consecutive missed cycles (60ms)', () => {
    const kernel = new SimKernel()
    kernel.configureDriver('MITSUBISHI_MC_TCP', 'PlcRunSynced')
    kernel.upi.writeFrame((w) => {
      w.setDoBit(0, true)
      w.setAo(0, 4000)
    })

    expect(kernel.recordMissedExternalCycle()).toBe('PlcRunSynced')
    expect(kernel.recordMissedExternalCycle()).toBe('PlcRunSynced')
    expect(kernel.recordMissedExternalCycle()).toBe('DisconnectedFrozen')

    const snap = kernel.upi.readSnapshot()
    expect(getBit(snap.do, 0)).toBe(false)
    expect(snap.ao[0]).toBe(0)
    expect((snap.telemetry.statusAndFaultFlags & UPI_STATUS_DISCONNECTED_FROZEN) !== 0).toBe(true)
  })

  it('zeros DO/AO immediately when configureDriver transitions directly to DisconnectedFrozen', () => {
    const kernel = new SimKernel()
    kernel.configureDriver('SIEMENS_S7_TCP', 'PlcRunSynced')
    kernel.upi.writeFrame((w) => {
      w.setDoBit(3, true)
      w.setAo(1, 27_648)
    })

    kernel.configureDriver('SIEMENS_S7_TCP', 'DisconnectedFrozen')
    const snap = kernel.upi.readSnapshot()
    expect(getBit(snap.do, 3)).toBe(false)
    expect(snap.ao[1]).toBe(0)
    expect((snap.telemetry.statusAndFaultFlags & UPI_STATUS_DISCONNECTED_FROZEN) !== 0).toBe(true)
  })

  it('enforces F-203 AC-2 strict-mode screwdriver tightening and AC-4 live-wiring block inside SimKernel', () => {
    const kernel = new SimKernel()
    const engine = kernel.loadStandardElectricalLab('E-01', { constructionMode: 'strict' })

    // AC-4: When QF1 is closed/live, cutting any main circuit wire MUST be rejected and preserve wires
    const wireCountBefore = engine.getWires().length
    const liveCut = kernel.removeWire('w_e01_m_l1', 'cutter')
    expect(liveCut.ok).toBe(false)
    if (!liveCut.ok) {
      expect(liveCut.code).toBe('live_wiring_forbidden')
    }
    expect(engine.getWires()).toHaveLength(wireCountBefore)

    // AC-2: Exercise the real remove/add entry point, including an untrusted pre-tightened input.
    engine.setBreakerClosed('qf1', false)
    const controlWire = engine.getWires().find((w) => w.id === 'w_e01_c4')!
    expect(kernel.removeWire(controlWire.id, 'cutter').ok).toBe(true)
    const reinstalled = kernel.addWire({ ...controlWire, screwTightened: true })
    expect(reinstalled.ok).toBe(true)
    if (reinstalled.ok) expect(reinstalled.value.screwTightened).toBe(false)

    // Energize QF1 and press SB2: KM1 coil must fail to pull in due to high-resistance loose drop
    engine.setBreakerClosed('qf1', true)
    engine.setSwitchPressed('sb2', true)
    let looseEventSeen = false
    for (let i = 0; i < 10; i++) {
      kernel.stepOnce()
      const snap = kernel.getLastCircuitSnapshot()!
      if (snap.events.some((e) => e.code === 'loose_terminal_unfastened')) {
        looseEventSeen = true
      }
    }
    expect(looseEventSeen).toBe(true)
    expect(kernel.getLastCircuitSnapshot()?.contactors.get('km1')?.energized).toBe(false)
    expect(
      (kernel.upi.readSnapshot().telemetry.statusAndFaultFlags & UPI_STATUS_LIVE_FAULT_ACTIVE) !== 0,
    ).toBe(true)

    // Release SB2, power off, tighten BOTH ends (km1:A1 and sb2:4) using insulated screwdriver, re-energize and start
    engine.setSwitchPressed('sb2', false)
    engine.setBreakerClosed('qf1', false)
    const tightenEnd1 = kernel.tightenTerminal('km1', 'A1', 'screwdriver')
    expect(tightenEnd1.ok).toBe(true)
    if (tightenEnd1.ok) {
      expect(tightenEnd1.value.tightenedCount).toBe(1)
    }
    const tightenEnd2 = kernel.tightenTerminal('sb2', '4', 'screwdriver')
    expect(tightenEnd2.ok).toBe(true)
    if (tightenEnd2.ok) {
      expect(tightenEnd2.value.tightenedCount).toBe(1)
    }

    engine.setBreakerClosed('qf1', true)
    engine.setSwitchPressed('sb2', true)
    for (let i = 0; i < 6; i++) kernel.stepOnce()
    engine.setSwitchPressed('sb2', false)
    for (let i = 0; i < 15; i++) kernel.stepOnce()

    // Now KM1 must self-hold and motor M1 must accelerate!
    const finalSnap = kernel.getLastCircuitSnapshot()!
    expect(finalSnap.contactors.get('km1')?.energized).toBe(true)
    expect(finalSnap.motors.get('m1')?.rpm).toBeGreaterThan(200)
    expect(kernel.upi.readSnapshot().telemetry.solverTimeUs).toBeGreaterThan(0)
  })
})
