import { describe, expect, it } from 'vitest'
import {
  computeMinDeviceTerminalSpacingPx,
  computeWireMeshSignature,
  DEFAULT_CABINET_FOCUS_TARGET,
  DualCameraController,
  isLocalHitInDeviceKnobZone,
  pickBenchMeterHitFromCandidates,
  pickClosestWireByScreenPolyline,
  resolvePrimaryClickIntent,
  resolveSemanticViewportCursor,
  selectNearbyTerminalBadges,
  type ProjectedTerminalPoint,
} from './index'

describe('Phase R9a/R9b 3D camera, tool-aware picking, and wire mesh signatures', () => {
  it('supports Truck pan, dollyToCursor, and double-click POI while preserving FPS Escape recovery', () => {
    const cam = new DualCameraController()
    cam.moveFps({ forward: 1, right: 0 }, 0.4)
    cam.lookFps(0.25, -0.08)
    const savedPose = cam.getState()

    cam.enterFocus(DEFAULT_CABINET_FOCUS_TARGET, { reducedMotion: true })
    const initialFocus = cam.getState()
    expect(initialFocus.mode).toBe('focus')

    // 1. Truck pan shifts lookAt horizontally & vertically
    cam.panFocus(0.18, -0.09)
    const panned = cam.getState()
    expect(panned.lookAt[0]).toBeGreaterThan(initialFocus.lookAt[0] + 0.08)
    expect(panned.lookAt[1]).toBeLessThan(initialFocus.lookAt[1] - 0.04)

    // 2. dollyToCursor zooms closer AND pulls lookAt toward cursor 3D point
    const distBefore = cam.getOrbitDistance()
    const cursorPt: [number, number, number] = [0.32, 1.58, -2.04]
    cam.dollyFocusToPoint(-0.22, cursorPt)
    expect(cam.getOrbitDistance()).toBeLessThan(distBefore)
    expect(cam.getState().lookAt[0]).toBeGreaterThan(panned.lookAt[0])

    // 3. Double-click setFocusPoi re-centers orbit smoothly
    cam.setFocusPoi([-0.24, 1.24, -2.04], { distance: 0.48, reducedMotion: true })
    const poiState = cam.getState()
    expect(poiState.lookAt[0]).toBeCloseTo(-0.24, 2)
    expect(poiState.lookAt[1]).toBeCloseTo(1.24, 2)
    expect(cam.getOrbitDistance()).toBeCloseTo(0.48, 2)

    // 4. Escape (exitFocus) restores the exact saved FPS pose cleanly
    cam.exitFocus({ reducedMotion: true })
    const restored = cam.getState()
    expect(restored.mode).toBe('fps')
    expect(restored.position[0]).toBeCloseTo(savedPose.position[0], 3)
    expect(restored.position[2]).toBeCloseTo(savedPose.position[2], 3)
    expect(restored.yaw).toBeCloseTo(savedPose.yaw, 3)
  })

  it('routes primary clicks strictly by active tool: wire/screwdriver/probe never toggle QF1 and dense <14px devices auto-zoom', () => {
    // 1. Wire tool on QF1 body (with no terminal hit) -> NEVER toggles QF1!
    expect(
      resolvePrimaryClickIntent({
        tool: 'wire',
        meterProbeActive: false,
        layoutArrangeMode: false,
        terminalHit: null,
        terminalDeviceMinSpacingPx: Infinity,
        wireHitId: null,
        componentHitId: 'qf1',
        componentMinTerminalSpacingPx: 24,
        motorBridgeHitComponentId: null,
        meterHit: null,
      }),
    ).toEqual({ kind: 'none' })

    // 2. Wire tool on dense device (spacing < 14px) -> auto-zooms to device instead of mis-clicking
    expect(
      resolvePrimaryClickIntent({
        tool: 'wire',
        meterProbeActive: false,
        layoutArrangeMode: false,
        terminalHit: { componentId: 'km1', terminalId: 'A1', key: 'km1:A1', hasUnfastenedWire: false },
        terminalDeviceMinSpacingPx: 9.5,
        wireHitId: null,
        componentHitId: 'km1',
        componentMinTerminalSpacingPx: 9.5,
        motorBridgeHitComponentId: null,
        meterHit: null,
      }),
    ).toEqual({ kind: 'zoom_device', componentId: 'km1' })

    // 3. Cutter tool prioritizes 8px screen-space wire polyline and ignores terminals/breakers
    expect(
      resolvePrimaryClickIntent({
        tool: 'cutter',
        meterProbeActive: false,
        layoutArrangeMode: false,
        terminalHit: { componentId: 'qf1', terminalId: '1', key: 'qf1:1', hasUnfastenedWire: false },
        terminalDeviceMinSpacingPx: 30,
        wireHitId: 'w_l1',
        componentHitId: 'qf1',
        componentMinTerminalSpacingPx: 30,
        motorBridgeHitComponentId: null,
        meterHit: null,
      }),
    ).toEqual({ kind: 'wire', wireId: 'w_l1' })

    // 4. Select tool prioritizes 3D bench meter dial/jacks and motor bridge bars over device body
    expect(
      resolvePrimaryClickIntent({
        tool: 'select',
        meterProbeActive: false,
        layoutArrangeMode: false,
        terminalHit: null,
        terminalDeviceMinSpacingPx: Infinity,
        wireHitId: null,
        componentHitId: 'm1',
        componentMinTerminalSpacingPx: 20,
        motorBridgeHitComponentId: 'm1',
        meterHit: null,
      }),
    ).toEqual({ kind: 'motor_bridge', componentId: 'm1' })

    expect(
      resolvePrimaryClickIntent({
        tool: 'select',
        meterProbeActive: false,
        layoutArrangeMode: false,
        terminalHit: null,
        terminalDeviceMinSpacingPx: Infinity,
        wireHitId: null,
        componentHitId: null,
        componentMinTerminalSpacingPx: Infinity,
        motorBridgeHitComponentId: null,
        meterHit: { meterId: 'dmm', part: 'dial' },
      }),
    ).toEqual({ kind: 'meter_interact', meterId: 'dmm', part: 'dial' })

    // 5. Semantic cursor switches to zoom-in when hovering dense terminal device
    expect(
      resolveSemanticViewportCursor({
        isDragging: false,
        isPanningOrOrbiting: false,
        tool: 'wire',
        meterProbeActive: false,
        layoutArrangeMode: false,
        overDenseTerminalDevice: true,
        overDraggableHandleOrDevice: false,
        overInteractiveTarget: true,
      }),
    ).toBe('zoom-in')
  })

  it('caps nearby terminal badges at <=4 within 64px radius and enforces >=28px spacing, plus 8px wire screen picking', () => {
    const densePts: ProjectedTerminalPoint[] = [
      { componentId: 'km1', terminalId: '1', key: 'km1:1', designator: 'KM1', screenX: 100, screenY: 100, cameraDistM: 1 },
      { componentId: 'km1', terminalId: '3', key: 'km1:3', designator: 'KM1', screenX: 110, screenY: 100, cameraDistM: 1 },
    ]
    expect(computeMinDeviceTerminalSpacingPx('km1', densePts)).toBe(10)
    // Spacing 10px < 28px -> zero nearby badges emitted so zoomed-out view stays uncluttered
    expect(selectNearbyTerminalBadges(105, 100, densePts)).toHaveLength(0)

    const spacedPts: ProjectedTerminalPoint[] = [0, 1, 2, 3, 4, 5].map((i) => ({
      componentId: 'qf1',
      terminalId: `${i + 1}`,
      key: `qf1:${i + 1}`,
      designator: 'QF1',
      screenX: 200 + (i % 3) * 32,
      screenY: 200 + Math.floor(i / 3) * 32,
      cameraDistM: 0.6,
    }))
    const badges = selectNearbyTerminalBadges(230, 215, spacedPts)
    expect(badges.length).toBeGreaterThan(0)
    expect(badges.length).toBeLessThanOrEqual(4)

    // 8px screen-space polyline wire picking
    const hit = pickClosestWireByScreenPolyline(150, 106, [
      { wireId: 'w1', points: [[100, 100], [200, 100]] },
      { wireId: 'w2', points: [[100, 130], [200, 130]] },
    ])
    expect(hit?.wireId).toBe('w1')
    expect(hit?.distPx).toBeCloseTo(6, 3)

    const miss = pickClosestWireByScreenPolyline(150, 112, [
      { wireId: 'w1', points: [[100, 100], [200, 100]] },
    ])
    expect(miss).toBeNull()
  })

  it('does not pick across a clipped wire gap and preserves the original 3D segment index', () => {
    const projected = [{ wireId: 'motor', points: [[0, 50], [40, 50], null, [100, 50], [140, 50]] }] as const
    expect(pickClosestWireByScreenPolyline(70, 50, projected)).toBeNull()
    expect(pickClosestWireByScreenPolyline(120, 50, projected)?.segmentIndex).toBe(3)
  })

  it('tracks bendOffset and single-end screw tightness in wire mesh signature', () => {
    const baseWire = {
      id: 'w1',
      fromComponentId: 'qf1',
      fromTerminalId: '2',
      toComponentId: 'km1',
      toTerminalId: '1',
      color: 'L1_YELLOW' as const,
      crossSectionMm2: 2.5 as const,
      ferrule: 'PIN' as const,
      screwTightened: false,
      fromScrewTightened: true,
      toScrewTightened: false,
      waypoints: [],
    }
    const sig1 = computeWireMeshSignature([baseWire])
    const sig2 = computeWireMeshSignature([{ ...baseWire, bendOffset: [0.04, -0.02, 0] }])
    const sig3 = computeWireMeshSignature([{ ...baseWire, toScrewTightened: true }])
    expect(sig1).not.toBe(sig2)
    expect(sig1).not.toBe(sig3)
  })

  it('R9 follow-up P2-A/B: local-space VFD/KT/FR knob hit test & DMM dial priority over body', () => {
    // VFD front PU keypad face in LOCAL coordinates (x in [-0.055,0.055], y in [-0.08,0.08], z in [0,0.10])
    const vfdSize: [number, number, number] = [0.11, 0.16, 0.10]
    expect(isLocalHitInDeviceKnobZone('VFD', [0, 0.02, 0.098], vfdSize)).toBe(true)
    // Outer side housing & rear heatsink must NOT trigger knob-drag
    expect(isLocalHitInDeviceKnobZone('VFD', [0.052, 0.02, 0.098], vfdSize)).toBe(false)
    expect(isLocalHitInDeviceKnobZone('VFD', [0, 0.02, 0.02], vfdSize)).toBe(false)
    // Timer & thermal relay front dial zones
    const relaySize: [number, number, number] = [0.055, 0.08, 0.07]
    expect(isLocalHitInDeviceKnobZone('TIMER_RELAY', [0, 0, 0.068], relaySize)).toBe(true)
    expect(isLocalHitInDeviceKnobZone('THERMAL_RELAY', [0.01, -0.01, 0.066], relaySize)).toBe(true)

    // DMM visible rotary dial takes priority over co-planar/enclosing body within depth window
    const dialOverBody = pickBenchMeterHitFromCandidates([
      { meterId: 'dmm', part: 'body', distance: 0.812 },
      { meterId: 'dmm', part: 'dial', distance: 0.818 },
    ])
    expect(dialOverBody).toEqual({ meterId: 'dmm', part: 'dial' })

    // Plain body hit away from dial/jacks/probes still picks body for benchtop drag
    const bodyOnly = pickBenchMeterHitFromCandidates([
      { meterId: 'dmm', part: 'body', distance: 0.812 },
    ])
    expect(bodyOnly).toEqual({ meterId: 'dmm', part: 'body' })
  })
})
