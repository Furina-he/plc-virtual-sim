import { describe, expect, it } from 'vitest'
import { computeMotorRotorDeltaRad } from './training-room-viewport'

describe('3D Motor Rotor Kinematics (Review B3)', () => {
  it('rotates backward for signed-negative reverse RPM (E-05 MNA) without double-negating', () => {
    const delta = computeMotorRotorDeltaRad(-1450, -1, 1)
    expect(delta).toBeLessThan(0)
    expect(delta).toBeCloseTo((-1450 * 2 * Math.PI) / 60, 6)
  })

  it('rotates at exact 1.0x angular velocity (no 0.25x damping) for A-09/A-10 VFD speeds', () => {
    const fwd = computeMotorRotorDeltaRad(1160, 1, 1)
    expect(fwd).toBeCloseTo((1160 * 2 * Math.PI) / 60, 6)

    const rev = computeMotorRotorDeltaRad(1160, -1, 0.5)
    expect(rev).toBeCloseTo((-1160 * 2 * Math.PI * 0.5) / 60, 6)
  })

  it('returns 0 when stopped or dtSec <= 0', () => {
    expect(computeMotorRotorDeltaRad(0, 0, 1)).toBe(0)
    expect(computeMotorRotorDeltaRad(1450, 1, 0)).toBe(0)
  })
})
