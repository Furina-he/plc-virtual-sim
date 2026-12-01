import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CABINET_FOCUS_TARGET,
  DualCameraController,
  FOCUS_TRANSITION_MS,
  FPS_MOVE_SPEED_MPS,
} from './dual-camera'

describe('DualCameraController (F-201 / AC-3)', () => {
  it('moves at exact 2.2 m/s in FPS mode and respects room & workstation AABB collisions', () => {
    const ctrl = new DualCameraController({
      initialPose: { position: [0, 1.62, 1.0], yaw: 0, pitch: 0 },
    })

    // Walk straight forward (-Z) for 0.5s => deltaZ = -1.1m
    const moved = ctrl.moveFps({ forward: 1, right: 0 }, 0.5)
    expect(moved.position[0]).toBeCloseTo(0, 5)
    expect(moved.position[2]).toBeCloseTo(1.0 - FPS_MOVE_SPEED_MPS * 0.5, 5)

    // Keep walking toward the north cabinet bench collider (maxZ = -1.65, playerRadius = 0.35 => stop >= -1.30)
    for (let i = 0; i < 40; i++) {
      ctrl.moveFps({ forward: 1, right: 0 }, 0.05)
    }
    expect(ctrl.getState().position[2]).toBeGreaterThanOrEqual(-1.31)
  })

  it('transitions to workstation focus in 250ms (0ms with reducedMotion) and restores exact FPS pose on Escape', () => {
    const startPose = { position: [0.85, 1.62, 1.42] as [number, number, number], yaw: 0.37, pitch: -0.11 }
    const ctrl = new DualCameraController({ initialPose: startPose })

    // Normal mode: 250ms smooth transition
    const entered = ctrl.enterFocus(DEFAULT_CABINET_FOCUS_TARGET, { reducedMotion: false })
    expect(entered.mode).toBe('focus')
    expect(entered.transitioning).toBe(true)

    const mid = ctrl.step(FOCUS_TRANSITION_MS / 2)
    expect(mid.transitioning).toBe(true)

    const arrived = ctrl.step(FOCUS_TRANSITION_MS / 2)
    expect(arrived.transitioning).toBe(false)
    expect(arrived.position[0]).toBeCloseTo(DEFAULT_CABINET_FOCUS_TARGET.cameraPosition[0], 5)
    expect(arrived.position[1]).toBeCloseTo(DEFAULT_CABINET_FOCUS_TARGET.cameraPosition[1], 5)
    expect(arrived.position[2]).toBeCloseTo(DEFAULT_CABINET_FOCUS_TARGET.cameraPosition[2], 5)

    // Orbit around the cabinet panel while focused
    ctrl.orbitFocus(0.25, -0.1, -0.15)
    expect(ctrl.getState().position[0]).not.toBeCloseTo(0, 2)

    // Escape restores exact pre-focus FPS position & orientation (AC-3 error <= 0.01m)
    ctrl.exitFocus({ reducedMotion: false })
    ctrl.step(FOCUS_TRANSITION_MS)
    const restored = ctrl.getState()
    expect(restored.mode).toBe('fps')
    expect(restored.transitioning).toBe(false)
    const posError = Math.hypot(
      restored.position[0] - startPose.position[0],
      restored.position[1] - startPose.position[1],
      restored.position[2] - startPose.position[2],
    )
    expect(posError).toBeLessThanOrEqual(0.0001)
    expect(restored.yaw).toBeCloseTo(startPose.yaw, 5)
    expect(restored.pitch).toBeCloseTo(startPose.pitch, 5)

    // Reduced motion transitions immediately in 0ms
    const instant = ctrl.enterFocus(DEFAULT_CABINET_FOCUS_TARGET, { reducedMotion: true })
    expect(instant.transitioning).toBe(false)
    expect(instant.position[2]).toBeCloseTo(DEFAULT_CABINET_FOCUS_TARGET.cameraPosition[2], 5)
    const instantBack = ctrl.exitFocus({ reducedMotion: true })
    expect(instantBack.transitioning).toBe(false)
    expect(instantBack.position[0]).toBeCloseTo(startPose.position[0], 5)
  })
})
