import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  AUTOMATION_ISLAND_FOCUS_TARGET,
  AUTOMATION_TOP_FOCUS_TARGET,
  CABINET_ORBIT_BOUNDS,
  computeExponentialZoomDeltaDistance,
  computeExponentialZoomDistance,
  computeMinSpacingFocusDistanceM,
  computeOrbitSensitivityRadPerPx,
  computePerspectivePanScale,
  DEFAULT_CABINET_FOCUS_TARGET,
  DUAL_BAY_OVERVIEW_TARGET,
  DualCameraController,
  hasExceededDragThreshold,
  ISLAND_ORBIT_BOUNDS,
  MOTOR_BENCH_FOCUS_TARGET,
  normalizeWheelDeltaYToPx,
  ORBIT_INERTIA_MIN_DISTANCE_M,
  resolveStageBayMode,
  resolveWireToolLeftPointerDown,
  shouldProjectHoverTerminals,
  UNIFIED_DRAG_THRESHOLD_PX,
} from './index'

describe('Phase P7d — 3D camera feel & interaction gates (AC-7)', () => {
  it('AC-7(1): time-constant orbit inertia matches within <=10% across 30/60 FPS, stops in <=500ms, and disables <0.6m or reducedMotion', () => {
    const runCoast = (dtMs: number): { totalAz: number; totalEl: number; stopMs: number } => {
      const cam = new DualCameraController()
      cam.enterFocus(AUTOMATION_ISLAND_FOCUS_TARGET, { reducedMotion: true })
      const before = cam.getOrbitAngles()
      expect(before.distance).toBeGreaterThanOrEqual(ORBIT_INERTIA_MIN_DISTANCE_M)

      const started = cam.releaseOrbitInertia(2.4, 0.9, { reducedMotion: false })
      expect(started).toBe(true)

      let elapsed = 0
      while (cam.isInertiaActive() && elapsed < 1000) {
        cam.step(dtMs)
        elapsed += dtMs
      }
      const after = cam.getOrbitAngles()
      return {
        totalAz: after.azimuth - before.azimuth,
        totalEl: after.elevation - before.elevation,
        stopMs: elapsed,
      }
    }

    const r60 = runCoast(1000 / 60)
    const r30 = runCoast(1000 / 30)

    expect(r60.totalAz).toBeGreaterThan(0.15)
    expect(r60.stopMs).toBeLessThanOrEqual(500)
    expect(r30.stopMs).toBeLessThanOrEqual(500)

    const azDiffRatio = Math.abs(r30.totalAz - r60.totalAz) / Math.max(1e-6, Math.abs(r60.totalAz))
    const elDiffRatio = Math.abs(r30.totalEl - r60.totalEl) / Math.max(1e-6, Math.abs(r60.totalEl))
    expect(azDiffRatio).toBeLessThanOrEqual(0.1)
    expect(elDiffRatio).toBeLessThanOrEqual(0.1)

    // New pointerdown (stopInertia) immediately halts coasting
    const camStop = new DualCameraController()
    camStop.enterFocus(AUTOMATION_ISLAND_FOCUS_TARGET, { reducedMotion: true })
    expect(camStop.releaseOrbitInertia(2.0, 0)).toBe(true)
    camStop.step(32)
    camStop.stopInertia()
    expect(camStop.isInertiaActive()).toBe(false)
    const frozenAz = camStop.getOrbitAngles().azimuth
    camStop.step(100)
    expect(camStop.getOrbitAngles().azimuth).toBeCloseTo(frozenAz, 6)

    // Close-up wiring (< 0.6m) disables inertia completely
    const camClose = new DualCameraController()
    camClose.enterFocus(DEFAULT_CABINET_FOCUS_TARGET, { reducedMotion: true })
    camClose.setFocusPoi([0, 1.4, -2.04], { distance: 0.42, reducedMotion: true })
    expect(camClose.getOrbitDistance()).toBeLessThan(ORBIT_INERTIA_MIN_DISTANCE_M)
    expect(camClose.releaseOrbitInertia(3.0, 1.2)).toBe(false)
    expect(camClose.isInertiaActive()).toBe(false)

    // prefers-reduced-motion disables inertia completely
    const camReduced = new DualCameraController()
    camReduced.enterFocus(AUTOMATION_ISLAND_FOCUS_TARGET, { reducedMotion: true })
    expect(camReduced.releaseOrbitInertia(3.0, 1.2, { reducedMotion: true })).toBe(false)
    expect(camReduced.isInertiaActive()).toBe(false)
  })

  it('AC-7(2): enforces cabinet azimuth [-1.15, 1.15] rad, island elevation >= +0.06 rad with 360° orbit, and zero first-drag jump', () => {
    // 1. Cabinet never clips behind steel backplane even under extreme drags or inertia
    const cab = new DualCameraController()
    cab.enterFocus(DEFAULT_CABINET_FOCUS_TARGET, { reducedMotion: true })
    cab.orbitFocus(5.0, -5.0)
    expect(cab.getOrbitAngles().azimuth).toBeCloseTo(CABINET_ORBIT_BOUNDS.maxAzimuth, 6)
    expect(cab.getOrbitAngles().azimuth).toBeLessThanOrEqual(1.15)
    expect(cab.getOrbitAngles().elevation).toBeCloseTo(CABINET_ORBIT_BOUNDS.minElevation, 6)

    cab.orbitFocus(-10.0, 10.0)
    expect(cab.getOrbitAngles().azimuth).toBeCloseTo(CABINET_ORBIT_BOUNDS.minAzimuth, 6)
    expect(cab.getOrbitAngles().azimuth).toBeGreaterThanOrEqual(-1.15)
    expect(cab.getOrbitAngles().elevation).toBeCloseTo(CABINET_ORBIT_BOUNDS.maxElevation, 6)

    // Inertia approaching cabinet boundary smoothly attenuates to zero and never crosses 1.15
    cab.enterFocus(DEFAULT_CABINET_FOCUS_TARGET, { reducedMotion: true })
    cab.orbitFocus(1.06, 0)
    cab.releaseOrbitInertia(4.5, 0)
    for (let i = 0; i < 40; i++) {
      cab.step(16)
      expect(cab.getOrbitAngles().azimuth).toBeLessThanOrEqual(1.150001)
      expect(cab.getOrbitAngles().azimuth).toBeGreaterThanOrEqual(-1.150001)
    }

    // 2. Automation island allows full 360° azimuth orbit while clamping elevation >= +0.06 rad
    const isl = new DualCameraController()
    isl.enterFocus(AUTOMATION_ISLAND_FOCUS_TARGET, { reducedMotion: true })
    isl.orbitFocus(Math.PI * 1.5, -5.0)
    expect(isl.getOrbitAngles().azimuth).toBeGreaterThan(Math.PI)
    expect(isl.getOrbitAngles().elevation).toBeGreaterThanOrEqual(ISLAND_ORBIT_BOUNDS.minElevation)
    expect(isl.getOrbitAngles().elevation).toBeGreaterThanOrEqual(0.06)

    // 3. Zero angular/position jump on first orbitFocus(0, 0) after entering ANY preset
    for (const target of [
      DEFAULT_CABINET_FOCUS_TARGET,
      MOTOR_BENCH_FOCUS_TARGET,
      AUTOMATION_ISLAND_FOCUS_TARGET,
      AUTOMATION_TOP_FOCUS_TARGET,
      DUAL_BAY_OVERVIEW_TARGET,
    ]) {
      const c = new DualCameraController()
      c.enterFocus(target, { reducedMotion: true })
      const before = c.getState()
      const after = c.orbitFocus(0, 0, 0)
      const jumpM = Math.hypot(
        after.position[0] - before.position[0],
        after.position[1] - before.position[1],
        after.position[2] - before.position[2],
      )
      expect(jumpM, `First-drag jump on ${target.id}`).toBeLessThan(1e-6)
    }
  })

  it('AC-7(3): 1:1 perspective pixel-locked pan matches cursor displacement within <=5% at 720px and 900px heights', () => {
    const fovDeg = 48
    const tanHalfFov = Math.tan(((fovDeg * Math.PI) / 180) / 2)

    for (const viewportH of [720, 900]) {
      for (const dist of [0.45, 1.35, 2.2]) {
        const cam = new DualCameraController()
        cam.enterFocus(
          {
            id: 'cabinet-test',
            label: 'test',
            orbitKind: 'cabinet',
            cameraPosition: [0, 1.32, -2.05 + dist],
            lookAt: [0, 1.32, -2.05],
          },
          { reducedMotion: true },
        )
        const beforeLookAt = cam.getState().lookAt
        const dragDxPx = 120
        const dragDyPx = -80
        const panScale = computePerspectivePanScale(cam.getOrbitDistance(), fovDeg, viewportH)
        cam.panFocus(-dragDxPx * panScale, dragDyPx * panScale)
        const afterLookAt = cam.getState().lookAt

        // Projected pixel shift of original world anchor point on screen:
        // ΔscreenX = (beforeX - afterX) * (viewportH / (2 * dist * tan(fov/2)))
        const pxPerMeter = viewportH / (2 * dist * tanHalfFov)
        const projectedShiftX = (beforeLookAt[0] - afterLookAt[0]) * pxPerMeter
        const projectedShiftY = -(beforeLookAt[1] - afterLookAt[1]) * pxPerMeter

        expect(Math.abs(projectedShiftX / dragDxPx - 1)).toBeLessThanOrEqual(0.05)
        expect(Math.abs(projectedShiftY / dragDyPx - 1)).toBeLessThanOrEqual(0.05)
      }
    }

    // Distance-adaptive sensitivity follows 0.0045 * clamp(d / 1.2, 0.6, 1.2)
    expect(computeOrbitSensitivityRadPerPx(0.3)).toBeCloseTo(0.0045 * 0.6, 6)
    expect(computeOrbitSensitivityRadPerPx(1.2)).toBeCloseTo(0.0045, 6)
    expect(computeOrbitSensitivityRadPerPx(2.4)).toBeCloseTo(0.0045 * 1.2, 6)
  })

  it('AC-7(4): enforces unified 8px drag/click mutual exclusion (7px=click, 9px=drag) and wire-tool far-view anti-pan guard', () => {
    expect(UNIFIED_DRAG_THRESHOLD_PX).toBe(8)
    expect(hasExceededDragThreshold(7, 0)).toBe(false)
    expect(hasExceededDragThreshold(0, 7)).toBe(false)
    expect(hasExceededDragThreshold(5, 6)).toBe(false) // hypot = 7.81 <= 8
    expect(hasExceededDragThreshold(8, 0)).toBe(false)
    expect(hasExceededDragThreshold(9, 0)).toBe(true)
    expect(hasExceededDragThreshold(7, 6)).toBe(true) // hypot = 9.22 > 8

    // Wire tool on dense far-view device (< 14px) MUST return zoom-focus-guard, NEVER pan!
    expect(
      resolveWireToolLeftPointerDown({
        terminalHit: { componentId: 'km1', terminalId: '1', key: 'km1:1' },
        terminalDeviceMinSpacingPx: 9.2,
        componentHitId: 'km1',
        componentMinTerminalSpacingPx: 9.2,
      }),
    ).toEqual({ kind: 'zoom-focus-guard', componentId: 'km1' })

    expect(
      resolveWireToolLeftPointerDown({
        terminalHit: null,
        terminalDeviceMinSpacingPx: Infinity,
        componentHitId: 'qf1',
        componentMinTerminalSpacingPx: 11.4,
      }),
    ).toEqual({ kind: 'zoom-focus-guard', componentId: 'qf1' })

    // Zoomed-in terminal (>= 14px) allows wire-drag
    expect(
      resolveWireToolLeftPointerDown({
        terminalHit: { componentId: 'qf1', terminalId: '1', key: 'qf1:1' },
        terminalDeviceMinSpacingPx: 26,
        componentHitId: 'qf1',
        componentMinTerminalSpacingPx: 26,
      }),
    ).toEqual({ kind: 'wire-drag', componentId: 'qf1', terminalId: '1', key: 'qf1:1' })

    // Truly blank canvas still allows left-drag pan
    expect(
      resolveWireToolLeftPointerDown({
        terminalHit: null,
        terminalDeviceMinSpacingPx: Infinity,
        componentHitId: null,
        componentMinTerminalSpacingPx: Infinity,
      }),
    ).toEqual({ kind: 'pan' })
  })

  it('AC-7(5): exponential wheel zoom scales consistently (~12%/notch) at 0.5m and 2.5m and matches additive trackpad deltas', () => {
    const notchPx = normalizeWheelDeltaYToPx(-100, 0, 720)
    const d05 = computeExponentialZoomDistance(0.5, notchPx)
    const d25 = computeExponentialZoomDistance(2.5, notchPx)
    const ratio05 = d05 / 0.5
    const ratio25 = d25 / 2.5

    expect(ratio05).toBeCloseTo(ratio25, 6)
    expect(1 - ratio05).toBeGreaterThan(0.1)
    expect(1 - ratio05).toBeLessThan(0.14)

    // Ten small 10px trackpad deltas equal one 100px mouse wheel notch exactly
    let distTrackpad = 1.6
    for (let i = 0; i < 10; i++) {
      distTrackpad += computeExponentialZoomDeltaDistance(distTrackpad, -10)
    }
    const distSingleNotch = computeExponentialZoomDistance(1.6, -100)
    expect(distTrackpad).toBeCloseTo(distSingleNotch, 6)

    // deltaMode normalization: line (1) = *16px, page (2) = *viewportHeight
    expect(normalizeWheelDeltaYToPx(3, 1, 720)).toBe(48)
    expect(normalizeWheelDeltaYToPx(1, 2, 720)).toBe(720)
  })

  it('AC-7(6): one-step close-up zoom distance guarantees >= 22px minimum terminal screen spacing on 1280x720 and 1440x900', () => {
    const fovDeg = 48
    const tanHalfFov = Math.tan(((fovDeg * Math.PI) / 180) / 2)

    for (const viewportHeightPx of [620, 720, 800, 900]) {
      for (const pitchM of [0.008, 0.011, 0.014, 0.022]) {
        const focusDist = computeMinSpacingFocusDistanceM({
          minWorldSpacingM: pitchM,
          fovDeg,
          viewportHeightPx,
        })
        const screenSpacingPx = (pitchM * viewportHeightPx) / (2 * focusDist * tanHalfFov)
        expect(
          screenSpacingPx,
          `pitch=${pitchM}m viewportH=${viewportHeightPx}px dist=${focusDist.toFixed(3)}m`,
        ).toBeGreaterThanOrEqual(22)
      }
    }
  })

  it('AC-7(7): throttles hover terminal projection during non-wire drags, resolves single-bench bay modes, and resets drags/inertia on blur & pointercancel', () => {
    // Hover projection strictly paused during orbit, pan, device-drag, wire-bend, knob-drag, meter-drag, dense-focus-guard
    for (const pausedMode of [
      'orbit',
      'pan',
      'fps-look',
      'device-drag',
      'meter-drag',
      'wire-bend',
      'knob-drag',
      'dense-focus-guard',
    ] as const) {
      expect(shouldProjectHoverTerminals(pausedMode)).toBe(false)
    }
    // Hover / snap projection remains active for idle & wire/probe snap drags
    for (const activeMode of ['none', 'wire-drag', 'wire-replug', 'probe-drag'] as const) {
      expect(shouldProjectHoverTerminals(activeMode)).toBe(true)
    }

    // Mode-aware single-bench bay resolution
    expect(resolveStageBayMode('E-01', 'FULL_CABINET_WIRING')).toBe('cabinet-only')
    expect(resolveStageBayMode('FREE-CABINET', 'FULL_CABINET_WIRING')).toBe('cabinet-only')
    expect(resolveStageBayMode('VFD-BENCH', 'FULL_CABINET_WIRING')).toBe('cabinet-only')
    expect(resolveStageBayMode('A-09', 'SOFT_IO_MAPPING')).toBe('cabinet-only')
    expect(resolveStageBayMode('A-10', 'SOFT_IO_MAPPING')).toBe('cabinet-only')
    expect(resolveStageBayMode('A-06', 'SOFT_IO_MAPPING')).toBe('island-only')
    expect(resolveStageBayMode('A-01', 'SOFT_IO_MAPPING')).toBe('island-only')
    expect(resolveStageBayMode('A-06', 'FULL_CABINET_WIRING')).toBe('dual-bay')

    // Verify viewport binds dedicated blur & pointercancel reset clearing inertia and active drag state
    const vpSrc = fs.readFileSync(
      path.resolve(__dirname, 'viewport/training-room-viewport.ts'),
      'utf-8',
    )
    expect(vpSrc).toContain('const cancelActiveDragAndInertia = (): void => {')
    expect(vpSrc).toContain('cameraCtrl.stopInertia()')
    expect(vpSrc).toContain("window.addEventListener('pointercancel', cancelActiveDragAndInertia)")
    expect(vpSrc).toContain('const onWindowBlur = (): void => {\n    cancelActiveDragAndInertia()')
  })

  it('F9: prevents panning or dollying camera below the 0.86m automation island or 0.851m motor bench tabletop', () => {
    const cam = new DualCameraController()
    cam.enterFocus(AUTOMATION_ISLAND_FOCUS_TARGET, { reducedMotion: true })
    // Lower elevation straight onto minElevation floor (+0.06 rad), then pan downward aggressively
    cam.orbitFocus(0, -10)
    const afterIslandPan = cam.panFocus(0, -10)
    expect(afterIslandPan.lookAt[1]).toBeGreaterThanOrEqual(ISLAND_ORBIT_BOUNDS.lookAtMin[1] - 1e-6)
    expect(afterIslandPan.position[1]).toBeGreaterThanOrEqual(0.92 - 1e-6)
    // Zoom all the way in targeting a low floor point — eye height still cannot dive beneath Y = 0.86m deck
    const afterIslandDolly = cam.dollyFocusToPoint(-5, [2.35, 0.1, -1.59])
    expect(afterIslandDolly.position[1]).toBeGreaterThanOrEqual(0.92 - 1e-6)

    // Repeat for ESD motor bench (top surface Y = 0.851m)
    cam.enterFocus(MOTOR_BENCH_FOCUS_TARGET, { reducedMotion: true })
    cam.orbitFocus(0, -10)
    const afterBenchPan = cam.panFocus(0, -10)
    expect(afterBenchPan.lookAt[1]).toBeGreaterThanOrEqual(0.86 - 1e-6)
    expect(afterBenchPan.position[1]).toBeGreaterThanOrEqual(0.90 - 1e-6)
  })
})
