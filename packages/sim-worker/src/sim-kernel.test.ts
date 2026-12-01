import { describe, expect, it } from 'vitest'
import { getBit, UPI_STATUS_DISCONNECTED_FROZEN } from '@plc-sim/core'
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
})
