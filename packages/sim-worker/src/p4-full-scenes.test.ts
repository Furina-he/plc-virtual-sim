import { describe, expect, it } from 'vitest'
import { UpiSeqLockBuffer, UPI_AO_COUNT, UPI_DO_BYTES, setBit } from '@plc-sim/core'
import {
  AutomationSceneCoordinator,
  BENCHMARK_AUTOMATION_SCENE_IDS,
  getBenchmarkSceneDefinition,
  type BenchmarkAutomationSceneId,
} from './index'

function runBuiltinDemoUntilCycles(
  sceneId: BenchmarkAutomationSceneId,
  options: {
    readonly maxSteps?: number
    readonly brand?: 'SIEMENS' | 'MITSUBISHI'
  } = {},
) {
  const upi = new UpiSeqLockBuffer()
  const coord = new AutomationSceneCoordinator(upi)
  coord.loadScene(sceneId, {
    brand: options.brand ?? 'SIEMENS',
    targetProfile: 'SIMULATOR',
    wiringMode: 'SOFT_IO_MAPPING',
    autoStartBuiltinDemo: true,
  })

  const maxSteps = options.maxSteps ?? 2500 // 25.0s at 100Hz
  let lastSnap = coord.step(0.01, 1, false)!
  for (let tick = 2; tick <= maxSteps; tick++) {
    lastSnap = coord.step(0.01, tick, false)!
    if (lastSnap.metrics.completedCycles >= 1 && tick >= 200) {
      break
    }
  }
  return { coord, snap: lastSnap }
}

describe('P4 Full 20/20 Automation Scenes Headless Regression & Safety Interlocks', () => {
  it('registers all 20 automation scenes A-01..A-20 in numerical order', () => {
    expect(BENCHMARK_AUTOMATION_SCENE_IDS).toHaveLength(20)
    for (let i = 1; i <= 20; i++) {
      const id = `A-${String(i).padStart(2, '0')}` as BenchmarkAutomationSceneId
      expect(BENCHMARK_AUTOMATION_SCENE_IDS[i - 1]).toBe(id)
      const def = getBenchmarkSceneDefinition(id)
      expect(def).not.toBeNull()
      expect(def!.ports.length).toBeGreaterThanOrEqual(4)
      expect(def!.demoStSource.length).toBeGreaterThan(40)
    }
  })

  it.each(BENCHMARK_AUTOMATION_SCENE_IDS)(
    'runs built-in IEC 61131-3 ST demo for %s through >= 1 full craft cycle at 100Hz with 0 safety alarms',
    (sceneId) => {
      const { snap } = runBuiltinDemoUntilCycles(sceneId, { maxSteps: 2600 })
      expect(
        snap.metrics.completedCycles,
        `${sceneId} phase="${snap.metrics.phaseLabel}" t=${snap.simTimeSeconds}s`,
      ).toBeGreaterThanOrEqual(1)
      expect(
        snap.safety.activeAlarms,
        `${sceneId} active alarms: ${JSON.stringify(snap.safety.activeAlarms)}`,
      ).toHaveLength(0)
      expect(
        snap.safety.totalTriggeredCount,
        `${sceneId} historical safety triggers=${snap.safety.totalTriggeredCount}`,
      ).toBe(0)
    },
  )

  it('keeps analog built-in demos (A-14 reactor & A-15 constant-pressure water) valid under MITSUBISHI brand scaling', () => {
    for (const sceneId of ['A-14', 'A-15'] as const) {
      const { snap } = runBuiltinDemoUntilCycles(sceneId, {
        brand: 'MITSUBISHI',
        maxSteps: 2600,
      })
      expect(snap.metrics.completedCycles).toBeGreaterThanOrEqual(1)
      expect(snap.safety.totalTriggeredCount).toBe(0)
    }
  })

  it('A-16 Surface Grinder hard interlock: alarms immediately if wheel/table starts without magnetized chuck KA', () => {
    const upi = new UpiSeqLockBuffer()
    const coord = new AutomationSceneCoordinator(upi)
    coord.loadScene('A-16', { autoStartBuiltinDemo: false })

    // Force wheel motor DO (Q0.2 -> bit 2) ON while chuck is NOT magnetized (km_chuck_mag = false)
    const doBytes = new Uint8Array(UPI_DO_BYTES)
    setBit(doBytes, 2, true) // km_wheel_motor
    coord.applyExternalPlcOutputs(doBytes, new Int16Array(UPI_AO_COUNT))

    const snap = coord.step(0.01, 1, true)!
    expect(snap.safety.activeAlarms.some((a) => a.ruleId === 'grinder_chuck_undercurrent_eject')).toBe(true)
    expect(snap.metrics.grinderChuckActive).toBe(false)
  })

  it('A-19 3-Floor Elevator hard interlocks: door-open traction emergency stop & light curtain anti-pinch', () => {
    const upi = new UpiSeqLockBuffer()
    const coord = new AutomationSceneCoordinator(upi)
    coord.loadScene('A-19', { autoStartBuiltinDemo: false })

    // 1. Open door slightly (km_door_open = Q0.3 -> bit 3)
    const openDo = new Uint8Array(UPI_DO_BYTES)
    setBit(openDo, 3, true)
    coord.applyExternalPlcOutputs(openDo, new Int16Array(UPI_AO_COUNT))
    for (let t = 1; t <= 20; t++) coord.step(0.01, t, true)

    // 2. Attempt traction UP (km_motor_up = bit 0) while door is still open -> hard alarm & car stays frozen at 0
    const illegalTraction = new Uint8Array(UPI_DO_BYTES)
    setBit(illegalTraction, 0, true)
    coord.applyExternalPlcOutputs(illegalTraction, new Int16Array(UPI_AO_COUNT))
    const snap1 = coord.step(0.01, 21, true)!
    expect(snap1.safety.activeAlarms.some((a) => a.ruleId === 'elevator_door_open_traction')).toBe(true)
    expect(snap1.actuators[0]?.positionM).toBe(0)

    // 3. Trigger light curtain while commanding door close (km_door_close = bit 4) -> anti-pinch alarm!
    coord.setOperatorControl('sq_light_curtain', true)
    const illegalClose = new Uint8Array(UPI_DO_BYTES)
    setBit(illegalClose, 4, true)
    coord.applyExternalPlcOutputs(illegalClose, new Int16Array(UPI_AO_COUNT))
    const snap2 = coord.step(0.01, 22, true)!
    expect(snap2.safety.activeAlarms.some((a) => a.ruleId === 'elevator_curtain_close_violation')).toBe(true)
  })

  it('A-07 carries exactly one piece through pickup, release and replenishment', () => {
    const coordinator = new AutomationSceneCoordinator(new UpiSeqLockBuffer())
    coordinator.loadScene('A-07', { autoStartBuiltinDemo: true })
    const states = new Set<string>()
    for (let tick = 1; tick <= 800; tick++) {
      const snapshot = coordinator.step(0.01, tick, false)!
      const locations = snapshot.sensors.filter((sensor) => sensor.triggered).map((sensor) => sensor.id)
      if (snapshot.metrics.armHolding) locations.push('gripper')
      if (snapshot.metrics.armExchange !== undefined && !locations.includes('sq_part_right')) locations.push('exchange')
      expect(locations).toHaveLength(1)
      states.add(locations[0]!)
    }
    expect([...states]).toEqual(['sq_part_left', 'gripper', 'sq_part_right', 'exchange'])
  })

  it('A-13 pushes each parcel on contact and counts it only on arrival in its bin', () => {
    const coordinator = new AutomationSceneCoordinator(new UpiSeqLockBuffer())
    coordinator.loadScene('A-13', { autoStartBuiltinDemo: true })
    const counts: [number, number, number] = [0, 0, 0]
    const pushed = new Set<number>()
    const sliding = new Set<number>()
    for (let tick = 1; tick <= 900 && counts[2] === 0; tick++) {
      const snapshot = coordinator.step(0.01, tick, false)!
      const transfer = snapshot.metrics.mailTransfer
      const reportedCounts = snapshot.metrics.mailSortedCounts!
      if (transfer) {
        const activeChute = transfer.chute
        expect(reportedCounts[activeChute - 1]).toBe(counts[activeChute - 1])
        const ram = snapshot.actuators.find((actuator) => actuator.id === `pusher_${activeChute}`)!
        if (transfer.progress > 0 && transfer.progress < 0.23) {
          expect(ram.normalized01).toBeGreaterThan(0.48)
          pushed.add(activeChute)
        }
        if (transfer.progress > 0.5 && transfer.progress < 1) sliding.add(activeChute)
      }
      for (let index = 0; index < counts.length; index++) {
        if (reportedCounts[index] === counts[index]) continue
        expect(reportedCounts[index]).toBe(counts[index]! + 1)
        expect(sliding.has(index + 1)).toBe(true)
        counts[index] = reportedCounts[index]!
      }
    }
    expect([...pushed]).toEqual([1, 2, 3])
    expect([...sliding]).toEqual([1, 2, 3])
    expect(counts).toEqual([1, 1, 1])
  })

  it('A-20 counts a product once it lands, with the carton stationary throughout the fall', () => {
    const coordinator = new AutomationSceneCoordinator(new UpiSeqLockBuffer())
    coordinator.loadScene('A-20', { autoStartBuiltinDemo: true })
    const phases = new Set<number>()
    let landed = 0
    let falling = false
    for (let tick = 1; tick <= 900 && landed < 6; tick++) {
      const snapshot = coordinator.step(0.01, tick, false)!
      const progress = snapshot.metrics.productFall
      if (progress !== undefined) {
        expect(snapshot.conveyors[1]!.running).toBe(false)
        expect(progress).toBeLessThan(1)
        phases.add(progress)
        falling = true
      } else if (falling) {
        landed++
        falling = false
      }
      expect(snapshot.metrics.itemsInCurrentBox).toBe(landed)
    }
    expect(phases.size).toBeGreaterThan(10)
    expect(landed).toBe(6)
  })

  it('A-07 Manipulator safety interlock: lateral motion while lowered & opposing cylinder valves alarm', () => {
    const upi = new UpiSeqLockBuffer()
    const coord = new AutomationSceneCoordinator(upi)
    coord.loadScene('A-07', { autoStartBuiltinDemo: false })

    // Lower arm first (yv_move_down = bit 0)
    const lowerDo = new Uint8Array(UPI_DO_BYTES)
    setBit(lowerDo, 0, true)
    coord.applyExternalPlcOutputs(lowerDo, new Int16Array(UPI_AO_COUNT))
    for (let t = 1; t <= 40; t++) coord.step(0.01, t, true)

    // Attempt lateral right move (bit 3) while lowered -> lateral_move_while_lowered
    const lateralDo = new Uint8Array(UPI_DO_BYTES)
    setBit(lateralDo, 3, true)
    coord.applyExternalPlcOutputs(lateralDo, new Int16Array(UPI_AO_COUNT))
    const snap = coord.step(0.01, 41, true)!
    expect(snap.safety.activeAlarms.some((a) => a.ruleId === 'lateral_move_while_lowered')).toBe(true)
  })

  it('A-15 Constant-Pressure Water Supply hard interlock: VFD + Line contactor short-circuit on Pump 1', () => {
    const upi = new UpiSeqLockBuffer()
    const coord = new AutomationSceneCoordinator(upi)
    coord.loadScene('A-15', { autoStartBuiltinDemo: false })

    const shortDo = new Uint8Array(UPI_DO_BYTES)
    setBit(shortDo, 0, true) // km_p1_vfd
    setBit(shortDo, 1, true) // km_p1_line
    coord.applyExternalPlcOutputs(shortDo, new Int16Array(UPI_AO_COUNT))

    const snap = coord.step(0.01, 1, true)!
    expect(snap.safety.activeAlarms.some((a) => a.ruleId === 'water_pump_vfd_line_short')).toBe(true)
  })

  it('A-14 Reactor dry-heat interlock: heating when vessel level < 20% triggers reactor_dry_heat', () => {
    const upi = new UpiSeqLockBuffer()
    const coord = new AutomationSceneCoordinator(upi)
    coord.loadScene('A-14', { autoStartBuiltinDemo: false })

    const ao = new Int16Array(UPI_AO_COUNT)
    ao[0] = 20000 // ~72% heater power while vessel starts at 0% level
    coord.applyExternalPlcOutputs(new Uint8Array(UPI_DO_BYTES), ao)

    const snap = coord.step(0.01, 1, true)!
    expect(snap.safety.activeAlarms.some((a) => a.ruleId === 'reactor_dry_heat')).toBe(true)
  })

  it('A-05 Quiz Buzzer premature buzz & A-08 Mixer dry run & A-12 Fountain dry pump safety interlocks', () => {
    // A-05 premature contestant buzz before host starts
    const u5 = new UpiSeqLockBuffer()
    const c5 = new AutomationSceneCoordinator(u5)
    c5.loadScene('A-05', { autoStartBuiltinDemo: false })
    c5.setOperatorControl('auto_contestant_sim', false)
    c5.setOperatorControl('btn_team_1', true)
    const s5 = c5.step(0.01, 1, true)!
    expect(s5.safety.activeAlarms.some((a) => a.ruleId === 'premature_buzz_violation')).toBe(true)

    // A-08 mixer dry run at 0L
    const u8 = new UpiSeqLockBuffer()
    const c8 = new AutomationSceneCoordinator(u8)
    c8.loadScene('A-08', { autoStartBuiltinDemo: false })
    const mixDo = new Uint8Array(UPI_DO_BYTES)
    setBit(mixDo, 3, true) // km_mixer
    c8.applyExternalPlcOutputs(mixDo, new Int16Array(UPI_AO_COUNT))
    const s8 = c8.step(0.01, 1, true)!
    expect(s8.safety.activeAlarms.some((a) => a.ruleId === 'mixer_dry_run')).toBe(true)

    // A-12 fountain dry pump with low pool fault
    const u12 = new UpiSeqLockBuffer()
    const c12 = new AutomationSceneCoordinator(u12)
    c12.loadScene('A-12', { autoStartBuiltinDemo: false })
    c12.setOperatorControl('low_pool_fault', true)
    const pumpDo = new Uint8Array(UPI_DO_BYTES)
    setBit(pumpDo, 0, true) // km_pump_main
    c12.applyExternalPlcOutputs(pumpDo, new Int16Array(UPI_AO_COUNT))
    const s12 = c12.step(0.01, 1, true)!
    expect(s12.safety.activeAlarms.some((a) => a.ruleId === 'fountain_dry_pump')).toBe(true)
  })
})
