import { describe, expect, it } from 'vitest'
import {
  countTerminalConnections,
  decryptFaultBundle,
  encryptFaultBundle,
  MAX_WIRES_PER_TERMINAL,
  type FaultDecorator,
  type WireInstance,
} from '@plc-sim/core'
import {
  buildStandardElectricalLabNetlist,
  buildVfdTestBench,
  CircuitSimulationEngine,
  complexAbs,
  complexSub,
  gradeTroubleshootingTicket,
  type CircuitDeviceSpec,
  type CircuitStepSnapshot,
  type StandardElectricalLabId,
} from './index'

function runSteps(engine: CircuitSimulationEngine, steps: number, dt = 0.01) {
  let snap = engine.step(dt)
  for (let i = 1; i < steps; i++) {
    snap = engine.step(dt)
  }
  return snap
}

function expectRunningVoltages(snapshot: CircuitStepSnapshot, contactorId = 'km1', motorId = 'm1'): void {
  expect(Math.abs(snapshot.contactors.get(contactorId)!.coilVoltageV - 220)).toBeLessThanOrEqual(1)
  for (const voltage of snapshot.motors.get(motorId)!.windingVoltagesV) {
    expect(Math.abs(voltage - 220)).toBeLessThanOrEqual(1)
  }
}

function measureE02CoastSeconds(engine: CircuitSimulationEngine): number {
  engine.setSwitchPressed('sb1', false)
  for (let steps = 1; steps <= 600; steps++) {
    const snapshot = engine.step()
    if (steps >= 5) expect(snapshot.contactors.get('km1')?.energized).toBe(false)
    if (snapshot.motors.get('m1')!.rpm < 20) return steps * 0.01
  }
  throw new Error('E-02 did not stop within 6 seconds')
}

describe('Standard lab netlist installation compliance (F-301)', () => {
  const allLabs: readonly StandardElectricalLabId[] = [
    'E-01',
    'E-02',
    'E-03',
    'E-04',
    'E-05',
    'E-06',
    'E-07',
    'E-08',
  ]

  it('guarantees every physical terminal in E-01..E-08 obeys <= 2 wires max', () => {
    for (const labId of allLabs) {
      const tpl = buildStandardElectricalLabNetlist(labId)
      const terminals = new Set<string>()
      for (const w of tpl.wires) {
        terminals.add(`${w.fromComponentId}:${w.fromTerminalId}`)
        terminals.add(`${w.toComponentId}:${w.toTerminalId}`)
      }
      for (const term of terminals) {
        const [compId, termId] = term.split(':')
        const count = countTerminalConnections(tpl.wires, compId!, termId!)
        expect(count, `${labId} terminal ${term} exceeded ${MAX_WIRES_PER_TERMINAL} wires`).toBeLessThanOrEqual(
          MAX_WIRES_PER_TERMINAL,
        )
      }
    }
  })
})

describe('AC-1: E-01..E-08 golden circuit physics verification', () => {

  it('E-01: self-hold motor control, accurate 220V/380V node voltages, stop & no power-loss auto-restart', () => {
    const engine = new CircuitSimulationEngine(buildStandardElectricalLabNetlist('E-01'))
    const idleSnap = engine.step(0.01)

    // Verify 3-phase source voltages within <= 1.0V tolerance
    const vL1 = idleSnap.acNodeVoltages.get('src:L1')!
    const vL2 = idleSnap.acNodeVoltages.get('src:L2')!
    const vL3 = idleSnap.acNodeVoltages.get('src:L3')!
    expect(Math.abs(complexAbs(vL1) - 220)).toBeLessThanOrEqual(1.0)
    expect(Math.abs(complexAbs(complexSub(vL1, vL2)) - 381.05)).toBeLessThanOrEqual(1.0)
    expect(Math.abs(complexAbs(complexSub(vL2, vL3)) - 381.05)).toBeLessThanOrEqual(1.0)
    expect(engine.testVoltageProbeNeonLit('qf1:T1')).toBe(true)
    expect(engine.testVoltageProbeNeonLit('src:N')).toBe(false)

    // Momentarily press SB2 (50ms) then release
    engine.setSwitchPressed('sb2', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb2', false)
    const runSnap = runSteps(engine, 120)

    expect(runSnap.contactors.get('km1')?.energized).toBe(true)
    const m1 = runSnap.motors.get('m1')!
    expect(m1.direction).toBe(1)
    expect(m1.rpm).toBeGreaterThan(1400)
    expect(Math.abs(m1.windingVoltagesV[0] - 220)).toBeLessThanOrEqual(1.0)
    expect(engine.measureTachometerRpm('m1')).toBeGreaterThan(1400)
    expect(engine.measureClampCurrent('w_e01_m_l1')).toBeGreaterThan(2.0)

    // Press SB1 stop -> KM1 drops out
    engine.setSwitchPressed('sb1', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb1', false)
    const stopSnap = runSteps(engine, 5)
    expect(stopSnap.contactors.get('km1')?.energized).toBe(false)

    // Restart, then simulate power outage (QF1 open -> close): must NOT auto-restart
    engine.setSwitchPressed('sb2', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb2', false)
    runSteps(engine, 10)
    expect(engine.getLastSnapshot()?.contactors.get('km1')?.energized).toBe(true)

    engine.setBreakerClosed('qf1', false)
    runSteps(engine, 10)
    engine.setBreakerClosed('qf1', true)
    const afterOutage = runSteps(engine, 10)
    expect(afterOutage.contactors.get('km1')?.energized).toBe(false)
  })

  it('E-02: jog control accelerates while held and coasts freely on release', () => {
    const engine = new CircuitSimulationEngine(buildStandardElectricalLabNetlist('E-02'))
    engine.setSwitchPressed('sb1', true)
    const running = runSteps(engine, 120)
    expect(running.contactors.get('km1')?.energized).toBe(true)
    expect(running.motors.get('m1')!.rpm).toBeGreaterThan(1400)
    expectRunningVoltages(running)

    // Release SB1 -> KM1 drops, measure free inertial coast-down time to < 20 RPM.
    expect(measureE02CoastSeconds(engine)).toBeGreaterThan(1.8)
  })

  it('E-03: sequential startup blocks M2 until M1 is running', () => {
    const engine = new CircuitSimulationEngine(buildStandardElectricalLabNetlist('E-03'))

    // Try starting M2 before M1 -> must remain stopped
    engine.setSwitchPressed('sb4', true)
    const blocked = runSteps(engine, 10)
    engine.setSwitchPressed('sb4', false)
    expect(blocked.contactors.get('km2')?.energized).toBe(false)
    expect(blocked.motors.get('m2')!.rpm).toBe(0)

    // Start M1
    engine.setSwitchPressed('sb2', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb2', false)
    runSteps(engine, 50)
    expect(engine.getLastSnapshot()?.contactors.get('km1')?.energized).toBe(true)

    // Now start M2 -> must pull in and accelerate
    engine.setSwitchPressed('sb4', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb4', false)
    const bothRun = runSteps(engine, 100)
    expect(bothRun.contactors.get('km1')?.energized).toBe(true)
    expect(bothRun.contactors.get('km2')?.energized).toBe(true)
    expect(bothRun.motors.get('m1')!.rpm).toBeGreaterThan(1350)
    expect(bothRun.motors.get('m2')!.rpm).toBeGreaterThan(1350)
    expectRunningVoltages(bothRun)
    expectRunningVoltages(bothRun, 'km2', 'm2')

    // Stopping M1 stops both M1 and M2
    engine.setSwitchPressed('sb1', true)
    runSteps(engine, 6)
    engine.setSwitchPressed('sb1', false)
    const stopped = runSteps(engine, 5)
    expect(stopped.contactors.get('km1')?.energized).toBe(false)
    expect(stopped.contactors.get('km2')?.energized).toBe(false)
  })

  it('E-04: two-place control allows independent start and stop from either station', () => {
    const engine = new CircuitSimulationEngine(buildStandardElectricalLabNetlist('E-04'))

    // Start from station A (sb12), stop from station B (sb21)
    engine.setSwitchPressed('sb12', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb12', false)
    expect(runSteps(engine, 20).contactors.get('km1')?.energized).toBe(true)

    engine.setSwitchPressed('sb21', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb21', false)
    expect(runSteps(engine, 5).contactors.get('km1')?.energized).toBe(false)

    // Start from station B (sb22), stop from station A (sb11)
    engine.setSwitchPressed('sb22', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb22', false)
    const stationBRun = runSteps(engine, 80)
    expect(stationBRun.motors.get('m1')!.rpm).toBeGreaterThan(1300)
    expectRunningVoltages(stationBRun)

    engine.setSwitchPressed('sb11', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb11', false)
    expect(runSteps(engine, 5).contactors.get('km1')?.energized).toBe(false)
  })

  it('E-05: interlocked forward/reverse control swaps phase sequence and supports direct reversal safely', () => {
    const engine = new CircuitSimulationEngine(buildStandardElectricalLabNetlist('E-05'))

    // Forward start (SB2)
    engine.setSwitchPressed('sb2', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb2', false)
    const fwd = runSteps(engine, 120)
    expect(fwd.shortCircuitDetected).toBe(false)
    expect(fwd.contactors.get('km1')?.energized).toBe(true)
    expect(fwd.contactors.get('km2')?.energized).toBe(false)
    expect(fwd.motors.get('m1')!.direction).toBe(1)
    expect(fwd.motors.get('m1')!.rpm).toBeGreaterThan(1400)
    expectRunningVoltages(fwd)

    // Direct reverse switch (press SB3 while running forward -> compound interlock drops KM1 before KM2 closes)
    engine.setSwitchPressed('sb3', true)
    let anyShort = false
    for (let i = 0; i < 8; i++) {
      const s = engine.step(0.01)
      if (s.shortCircuitDetected) anyShort = true
    }
    engine.setSwitchPressed('sb3', false)
    const rev = runSteps(engine, 180)
    expect(anyShort).toBe(false)
    expect(rev.breakers.get('qf1')?.closed).toBe(true)
    expect(rev.contactors.get('km1')?.energized).toBe(false)
    expect(rev.contactors.get('km2')?.energized).toBe(true)
    expect(rev.motors.get('m1')!.direction).toBe(-1)
    expect(rev.motors.get('m1')!.rpm).toBeLessThan(-1350)
    expectRunningVoltages(rev, 'km2')
  })

  it('E-06: thermal overload relay trips on mechanical overload, lights HL2, and blocks restart until manual RESET', () => {
    const engine = new CircuitSimulationEngine(buildStandardElectricalLabNetlist('E-06'))

    engine.setSwitchPressed('sb2', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb2', false)
    const normalRun = runSteps(engine, 100)
    expect(normalRun.lamps.get('hl1')?.lit).toBe(true)
    expect(normalRun.lamps.get('hl2')?.lit).toBe(false)
    expect(normalRun.thermalRelays.get('fr1')?.tripped).toBe(false)
    expectRunningVoltages(normalRun)
    expect(Math.abs(normalRun.lamps.get('hl1')!.voltageV - 220)).toBeLessThanOrEqual(1)

    // Apply heavy shaft load so motor current exceeds 1.3 * I_set (4.5A)
    engine.setMotorLoadTorque('m1', 24)
    let tripped = false
    for (let i = 0; i < 400; i++) {
      const s = engine.step(0.01)
      if (s.thermalRelays.get('fr1')?.tripped) {
        tripped = true
        break
      }
    }
    expect(tripped).toBe(true)
    const afterTrip = runSteps(engine, 10)
    expect(afterTrip.contactors.get('km1')?.energized).toBe(false)
    expect(afterTrip.lamps.get('hl1')?.lit).toBe(false)
    expect(afterTrip.lamps.get('hl2')?.lit).toBe(true)
    expect(engine.measureMultimeter('VAC', 'fr1:96', 'src:N').numericValue!).toBeLessThanOrEqual(1)
    expect(Math.abs(afterTrip.lamps.get('hl2')!.voltageV - 220)).toBeLessThanOrEqual(1)

    // Attempt restart BEFORE manual RESET -> must stay blocked
    engine.setMotorLoadTorque('m1', 1.8)
    engine.setSwitchPressed('sb2', true)
    const blockedRestart = runSteps(engine, 10)
    engine.setSwitchPressed('sb2', false)
    expect(blockedRestart.contactors.get('km1')?.energized).toBe(false)

    // Manual RESET clears trip -> restart succeeds
    engine.resetThermalRelay('fr1')
    engine.setSwitchPressed('sb2', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb2', false)
    const restarted = runSteps(engine, 15)
    expect(restarted.contactors.get('km1')?.energized).toBe(true)
    expect(restarted.lamps.get('hl1')?.lit).toBe(true)
    expect(restarted.lamps.get('hl2')?.lit).toBe(false)
  })

  it('E-07: Y-Delta startup transitions winding voltage from 220V to 381V and trips if bridge plate was left installed', () => {
    const engine = new CircuitSimulationEngine(buildStandardElectricalLabNetlist('E-07'))

    engine.setSwitchPressed('sb2', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb2', false)

    // Star phase (t = 0.6s < 1.5s KT delay)
    const ySnap = runSteps(engine, 55)
    expect(ySnap.contactors.get('km')?.energized).toBe(true)
    expect(ySnap.contactors.get('kmy')?.energized).toBe(true)
    expect(ySnap.contactors.get('kmd')?.energized).toBe(false)
    for (const vPhase of ySnap.motors.get('m1')!.windingVoltagesV) {
      expect(Math.abs(vPhase - 220)).toBeLessThanOrEqual(1.0)
    }

    // Advance past KT 1.5s delay -> switches to Delta (KM + KM△)
    const deltaSnap = runSteps(engine, 120)
    expect(deltaSnap.breakers.get('qf1')?.closed).toBe(true)
    expect(deltaSnap.contactors.get('km')?.energized).toBe(true)
    expect(deltaSnap.contactors.get('kmy')?.energized).toBe(false)
    expect(deltaSnap.contactors.get('kmd')?.energized).toBe(true)
    expect(deltaSnap.motors.get('m1')!.direction).toBe(1)
    for (const vLine of deltaSnap.motors.get('m1')!.windingVoltagesV) {
      expect(Math.abs(vLine - 381.05)).toBeLessThanOrEqual(1.0)
    }

    // Hazard verification: leaving Y bridge plate installed on M1 causes dead short on Delta switch
    const badBridgeEngine = new CircuitSimulationEngine(buildStandardElectricalLabNetlist('E-07'))
    badBridgeEngine.setBreakerClosed('qf1', false)
    expect(badBridgeEngine.setMotorBridge('m1', 'Y').ok).toBe(true)
    badBridgeEngine.setBreakerClosed('qf1', true)
    badBridgeEngine.setSwitchPressed('sb2', true)
    runSteps(badBridgeEngine, 5)
    badBridgeEngine.setSwitchPressed('sb2', false)
    let shortTripped = false
    for (let i = 0; i < 200; i++) {
      const s = badBridgeEngine.step(0.01)
      if (s.shortCircuitDetected && !s.breakers.get('qf1')?.closed) {
        shortTripped = true
        break
      }
    }
    expect(shortTripped).toBe(true)
  })

  it('E-08: DC dynamic braking stops motor in <= 1.5s (significantly faster than E-02) and KT cuts DC off', () => {
    const engine = new CircuitSimulationEngine(buildStandardElectricalLabNetlist('E-08'))

    // Accelerate motor up to rated speed
    engine.setSwitchPressed('sb2', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb2', false)
    const runSnap = runSteps(engine, 120)
    expect(runSnap.motors.get('m1')!.rpm).toBeGreaterThan(1400)
    expectRunningVoltages(runSnap)

    // Press compound SB1 (drops KM1, starts KM2 + KT DC braking)
    engine.setSwitchPressed('sb1', true)
    let maxDcBrakeA = 0
    let stopSteps = -1
    for (let i = 1; i <= 150; i++) {
      if (i === 7) engine.setSwitchPressed('sb1', false)
      const s = engine.step(0.01)
      const brakeA = s.motors.get('m1')!.dcBrakeCurrentA
      if (i === 10) {
        expect(s.contactors.get('km2')?.energized).toBe(true)
        expect(Math.abs(s.contactors.get('km2')!.coilVoltageV - 220)).toBeLessThanOrEqual(1)
        expect(Math.abs(s.timers.get('kt')!.coilVoltageV - 220)).toBeLessThanOrEqual(1)
        const secondary = engine.measureMultimeter('VAC', 'tc:S1', 'tc:S2').numericValue!
        expect(Math.abs(secondary - 36)).toBeLessThanOrEqual(1)
      }
      if (brakeA > maxDcBrakeA) maxDcBrakeA = brakeA
      if (stopSteps < 0 && s.motors.get('m1')!.rpm < 20) {
        stopSteps = i
      }
    }

    expect(maxDcBrakeA).toBeGreaterThan(2.0)
    expect(stopSteps).toBeGreaterThan(0)
    const brakeSeconds = stopSteps * 0.01
    expect(brakeSeconds).toBeLessThanOrEqual(1.5)
    const coastEngine = new CircuitSimulationEngine(buildStandardElectricalLabNetlist('E-02'))
    coastEngine.setSwitchPressed('sb1', true)
    expect(runSteps(coastEngine, 120).motors.get('m1')!.rpm).toBeGreaterThan(1400)
    const coastSeconds = measureE02CoastSeconds(coastEngine)
    expect(coastSeconds).toBeGreaterThan(1.8)
    expect(brakeSeconds).toBeLessThan(coastSeconds * 0.5)

    // Past KT delay (1.3s -> total 1.5s already elapsed), KT must cut off KM2 and DC current
    const postBrake = runSteps(engine, 25)
    expect(postBrake.contactors.get('km2')?.energized).toBe(false)
    expect(postBrake.motors.get('m1')!.dcBrakeCurrentA).toBeLessThan(0.05)
  })
})

describe('AC-2: 150-node / 56-connected-contact stability, anti-singularity, anti-oscillation, and average solver budget', () => {
  it('solves 150+ nodes & 56 connected relay contacts (with floating XT, isolated TC, short loop, and self-chatter KM) for 10,000 steps with <= 1.0ms average solverTimeUs and zero NaN', () => {
    const devices: CircuitDeviceSpec[] = [
      { id: 'src', designator: 'PWR', kind: 'THREE_PHASE_SOURCE', ratedVoltageV: 380 },
      { id: 'qf1', designator: 'QF1', kind: 'MCB_3P', ratedCurrentAmps: 16, initialClosed: true },
      { id: 'tc_iso', designator: 'TC1', kind: 'TRANSFORMER', transformerRatio: 24 / 220 },
      { id: 'r_sec', designator: 'R1', kind: 'RESISTOR', resistanceOhm: 100 },
      // Self-chattering contactor: NC contact 21-22 wired in series with its own A1-A2 coil
      { id: 'km_osc', designator: 'KM_OSC', kind: 'CONTACTOR', ratedVoltageV: 220, armatureTravelMs: 15 },
      // Short-circuit test breaker + switch
      { id: 'qf_short', designator: 'QF2', kind: 'MCB_3P', ratedCurrentAmps: 10, initialClosed: true },
    ]
    const wires: WireInstance[] = [
      { id: 'ws1', fromComponentId: 'src', fromTerminalId: 'L1', toComponentId: 'qf1', toTerminalId: 'L1', color: 'L1_YELLOW', crossSectionMm2: 2.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      { id: 'ws2', fromComponentId: 'src', fromTerminalId: 'L2', toComponentId: 'qf1', toTerminalId: 'L2', color: 'L2_GREEN', crossSectionMm2: 2.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      { id: 'ws3', fromComponentId: 'src', fromTerminalId: 'L3', toComponentId: 'qf1', toTerminalId: 'L3', color: 'L3_RED', crossSectionMm2: 2.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      // Isolated TC secondary loop (no ground reference -> tests G_min anti-singularity)
      { id: 'wtc1', fromComponentId: 'qf1', fromTerminalId: 'T1', toComponentId: 'tc_iso', toTerminalId: 'P1', color: 'CTRL_RED', crossSectionMm2: 1.0, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      { id: 'wtc2', fromComponentId: 'tc_iso', fromTerminalId: 'P2', toComponentId: 'src', toTerminalId: 'N', color: 'N_LIGHT_BLUE', crossSectionMm2: 1.0, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      { id: 'wtc3', fromComponentId: 'tc_iso', fromTerminalId: 'S1', toComponentId: 'r_sec', toTerminalId: '1', color: 'CTRL_BLACK', crossSectionMm2: 1.0, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      { id: 'wtc4', fromComponentId: 'tc_iso', fromTerminalId: 'S2', toComponentId: 'r_sec', toTerminalId: '2', color: 'CTRL_BLACK', crossSectionMm2: 1.0, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      // Self-interrupting KM_OSC (L1 -> KM_OSC:21 -> KM_OSC:22 -> KM_OSC:A1 -> KM_OSC:A2 -> N)
      { id: 'wosc1', fromComponentId: 'qf1', fromTerminalId: 'T1', toComponentId: 'km_osc', toTerminalId: '21', color: 'CTRL_RED', crossSectionMm2: 1.0, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      { id: 'wosc2', fromComponentId: 'km_osc', fromTerminalId: '22', toComponentId: 'km_osc', toTerminalId: 'A1', color: 'CTRL_RED', crossSectionMm2: 1.0, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      { id: 'wosc3', fromComponentId: 'km_osc', fromTerminalId: 'A2', toComponentId: 'src', toTerminalId: 'N', color: 'N_LIGHT_BLUE', crossSectionMm2: 1.0, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      // Direct phase-to-phase short loop through qf_short (trips in step 1 without NaN)
      { id: 'wsh1', fromComponentId: 'src', fromTerminalId: 'L1', toComponentId: 'qf_short', toTerminalId: 'L1', color: 'L1_YELLOW', crossSectionMm2: 1.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      { id: 'wsh2', fromComponentId: 'src', fromTerminalId: 'L2', toComponentId: 'qf_short', toTerminalId: 'L2', color: 'L2_GREEN', crossSectionMm2: 1.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      { id: 'wsh3', fromComponentId: 'qf_short', fromTerminalId: 'T1', toComponentId: 'qf_short', toTerminalId: 'T2', color: 'CTRL_BLACK', crossSectionMm2: 1.5, ferrule: 'PIN', screwTightened: true, waypoints: [] },
    ]

    // Cascade 14 real relays: 13-14 starts the next coil; all other contacts form loaded/floating chains.
    // This exercises 56 connected contacts, rather than counting unused pedia terminals as workload.
    const connect = (id: string, fromComponentId: string, fromTerminalId: string, toComponentId: string, toTerminalId: string): void => {
      wires.push({ id, fromComponentId, fromTerminalId, toComponentId, toTerminalId, color: 'CTRL_RED', crossSectionMm2: 1, ferrule: 'PIN', screwTightened: true, waypoints: [] })
    }
    for (let i = 1; i <= 14; i++) {
      const id = `ka_${i}`
      const previous = `ka_${i - 1}`
      devices.push({ id, designator: `KA${i}`, kind: 'RELAY', ratedVoltageV: 220, armatureTravelMs: 18 })
      connect(`coil_${i}`, i === 1 ? 'qf1' : previous, i === 1 ? 'T2' : '14', id, 'A1')
      connect(`hold_${i}`, id, 'A1', id, '13')
      connect(`neutral_${i}`, i === 1 ? 'km_osc' : previous, 'A2', id, 'A2')
      connect(`no_chain_${i}`, i === 1 ? 'qf1' : previous, i === 1 ? 'T2' : '44', id, '43')
      connect(`nc_chain_${i}`, i === 1 ? 'qf1' : previous, i === 1 ? 'T3' : '22', id, '21')
      connect(`floating_chain_${i}`, i === 1 ? 'float_a' : previous, i === 1 ? '2' : '32', id, '31')
    }
    devices.push(
      { id: 'hl_cascade', designator: 'HL1', kind: 'INDICATOR_LAMP' },
      { id: 'hl_no', designator: 'HL2', kind: 'INDICATOR_LAMP' },
      { id: 'hl_nc', designator: 'HL3', kind: 'INDICATOR_LAMP' },
      { id: 'float_a', designator: 'XT1', kind: 'TERMINAL_BLOCK' },
      { id: 'float_b', designator: 'XT2', kind: 'TERMINAL_BLOCK' },
    )
    connect('cascade_load', 'ka_14', '14', 'hl_cascade', 'X1')
    connect('no_load', 'ka_14', '44', 'hl_no', 'X1')
    connect('nc_load', 'ka_14', '22', 'hl_nc', 'X1')
    connect('floating_end', 'ka_14', '32', 'float_b', '1')
    connect('load_neutral_1', 'ka_14', 'A2', 'hl_cascade', 'X2')
    connect('load_neutral_2', 'hl_cascade', 'X2', 'hl_no', 'X2')
    connect('load_neutral_3', 'hl_no', 'X2', 'hl_nc', 'X2')

    for (const wire of wires) {
      const from = devices.find((device) => device.id === wire.fromComponentId)
      const to = devices.find((device) => device.id === wire.toComponentId)
      expect(from).toBeDefined()
      expect(to).toBeDefined()
    }
    const wiredContactCount = devices.filter((device) => device.kind === 'RELAY').reduce((count, device) =>
      count + [['13', '14'], ['21', '22'], ['31', '32'], ['43', '44']].filter((pair) =>
        pair.every((terminal) => wires.some((wire) =>
          (wire.fromComponentId === device.id && wire.fromTerminalId === terminal) ||
          (wire.toComponentId === device.id && wire.toTerminalId === terminal),
        )),
      ).length, 0)
    expect(wiredContactCount).toBeGreaterThanOrEqual(40)

    const engine = new CircuitSimulationEngine({ devices, wires })

    // Verify >= 150 electrical nodes & short trip on step 1
    const firstSnap = engine.step(0.01)
    expect(firstSnap.acNodeVoltages.size).toBeGreaterThanOrEqual(150)
    expect(firstSnap.shortCircuitDetected).toBe(true)
    expect(firstSnap.breakers.get('qf_short')?.closed).toBe(false)

    // On step 2 (after qf_short cleared the bus fault), verify isolated TC secondary carries exact ~24V differential despite zero ground bond
    const secondSnap = engine.step(0.01)
    const vS1 = secondSnap.acNodeVoltages.get('tc_iso:S1')!
    const vS2 = secondSnap.acNodeVoltages.get('tc_iso:S2')!
    expect(Math.abs(complexAbs(complexSub(vS1, vS2)) - 24)).toBeLessThanOrEqual(1.0)

    // Warm up JIT and allow the real relay cascade to settle before measuring solver time.
    const warm = runSteps(engine, 50)
    expect(warm.contactors.get('ka_14')?.energized).toBe(true)
    expect(warm.lamps.get('hl_cascade')?.lit).toBe(true)
    expect(warm.lamps.get('hl_no')?.lit).toBe(true)
    expect(warm.lamps.get('hl_nc')?.lit).toBe(false)
    expect(complexAbs(warm.acNodeVoltages.get('float_a:1')!)).toBeLessThanOrEqual(1)

    let totalSolverUs = 0
    let allNodesFinite = true
    for (let step = 0; step < 10_000; step++) {
      const s = engine.step(0.01)
      totalSolverUs += s.solverTimeUs
      for (const voltage of s.acNodeVoltages.values()) {
        if (!Number.isFinite(voltage.re) || !Number.isFinite(voltage.im)) allNodesFinite = false
      }
      for (const voltage of s.dcNodeVoltages.values()) {
        if (!Number.isFinite(voltage)) allNodesFinite = false
      }
    }
    expect(allNodesFinite).toBe(true)
    // Exclude Vitest assertion overhead and shared-runner scheduling from the electrical solver budget.
    const avgSolverMs = totalSolverUs / 10_000 / 1000
    expect(avgSolverMs).toBeLessThanOrEqual(1.0)

    // Verify self-interrupting contactor physically chattered instead of deadlocking
    const finalSnap = engine.getLastSnapshot()!
    expect(finalSnap.contactors.get('km_osc')!.chatterEvents).toBeGreaterThan(10)
    // A 10,000-step solver budget alone can total 10s; allow setup/checking overhead in the watchdog.
  }, 30_000)
})

describe('AC-3: short-circuit 1-step trip and phase-loss stall + overload trip', () => {
  it('trips QF1 in 1 step with short_circuit_trip when E-05 interlocks are removed and both buttons pressed', () => {
    const tpl = buildStandardElectricalLabNetlist('E-05')
    // Remove button & contactor interlocks: wire SB2:4 -> KM1:A1 and SB3:4 -> KM2:A1 directly
    const bypassedWires = tpl.wires
      .filter(
        (w) =>
          !['w_e05_cf4', 'w_e05_cf5', 'w_e05_cf6', 'w_e05_cr4', 'w_e05_cr5', 'w_e05_cr6'].includes(
            w.id,
          ),
      )
      .concat([
        { id: 'w_bypass_1', fromComponentId: 'sb2', fromTerminalId: '4', toComponentId: 'km1', toTerminalId: 'A1', color: 'CTRL_RED', crossSectionMm2: 1.0, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'w_bypass_2', fromComponentId: 'sb3', fromTerminalId: '4', toComponentId: 'km2', toTerminalId: 'A1', color: 'CTRL_RED', crossSectionMm2: 1.0, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      ])

    const engine = new CircuitSimulationEngine({ devices: tpl.devices, wires: bypassedWires })
    engine.setSwitchPressed('sb2', true)
    engine.setSwitchPressed('sb3', true)

    let stepsAfterBothClosed = 0
    let tripEventSeen = false
    for (let i = 0; i < 10; i++) {
      const s = engine.step(0.01)
      if (s.shortCircuitDetected) {
        tripEventSeen = s.events.some((e) => e.code === 'short_circuit_trip')
        expect(s.breakers.get('qf1')?.closed).toBe(false)
        expect(s.breakers.get('qf1')?.tripped).toBe(true)
        expect(stepsAfterBothClosed).toBeLessThanOrEqual(1)
        break
      }
      if (s.contactors.get('km1')?.energized && s.contactors.get('km2')?.energized) {
        stepsAfterBothClosed += 1
      }
    }
    expect(tripEventSeen).toBe(true)
  })

  it('keeps motor at 0 RPM on L2 phase loss and trips FR1 thermal overload relay', () => {
    const tpl = buildStandardElectricalLabNetlist('E-01')
    const missingL2 = tpl.wires.filter((w) => w.id !== 'w_e01_m_l2')
    const engine = new CircuitSimulationEngine({
      devices: tpl.devices,
      wires: missingL2,
    })

    engine.setSwitchPressed('sb2', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb2', false)

    let frTripped = false
    let phaseLossObserved = false
    for (let i = 0; i < 1_000; i++) {
      const s = engine.step(0.01)
      expect(s.motors.get('m1')!.rpm).toBe(0)
      if (s.motors.get('m1')!.phaseLossDetected) phaseLossObserved = true
      if (s.thermalRelays.get('fr1')?.tripped) {
        frTripped = true
        break
      }
    }
    expect(phaseLossObserved).toBe(true)
    expect(frTripped).toBe(true)
  })
})

describe('AC-4: VFD parameter response (P79 PU/EXT lock & P4/P5/P7 linear ramp <= 2% error)', () => {
  it('blocks external STF when P79=1 and tracks P4=50Hz / P5=25Hz with P7=5.0s slope within <= 2%', () => {
    const engine = new CircuitSimulationEngine(buildVfdTestBench())

    // P79 = 1 (PU mode): external STF=1 must NOT start the motor
    engine.setVfdParameters('vfd1', { P79: 1, P4: 50, P5: 25, P7: 5.0, P8: 5.0 })
    engine.setVfdExternalInputs('vfd1', { stf: true, rh: true })
    const puSnap = runSteps(engine, 100)
    expect(puSnap.vfds.get('vfd1')!.outputFreqHz).toBe(0)
    expect(puSnap.motors.get('m1')!.rpm).toBe(0)

    // Switch to P79 = 2 (EXT mode), accelerate 0 -> 50Hz over P7 = 5.0s
    engine.setVfdParameters('vfd1', { P79: 2, P4: 50, P5: 25, P7: 5.0, P8: 5.0 })
    const midAccel = runSteps(engine, 250) // 2.5s -> expect 25Hz (~750 RPM)
    expect(Math.abs(midAccel.vfds.get('vfd1')!.outputFreqHz - 25) / 25).toBeLessThanOrEqual(0.02)
    expect(Math.abs(midAccel.motors.get('m1')!.rpm - 750) / 750).toBeLessThanOrEqual(0.02)

    const ratedRun = runSteps(engine, 250) // 5.0s -> expect 50Hz (~1500 RPM)
    const ratedRpm = ratedRun.motors.get('m1')!.rpm
    expect(Math.abs(ratedRun.vfds.get('vfd1')!.outputFreqHz - 50) / 50).toBeLessThanOrEqual(0.02)
    expect(Math.abs(ratedRpm - 1500) / 1500).toBeLessThanOrEqual(0.02)

    // Switch RH -> RM (50Hz -> 25Hz at 10 Hz/s = 2.5s)
    engine.setVfdExternalInputs('vfd1', { rh: false, rm: true })
    const midDecel = runSteps(engine, 125) // 1.25s -> expect 37.5Hz (~1125 RPM)
    expect(Math.abs(midDecel.vfds.get('vfd1')!.outputFreqHz - 37.5) / 37.5).toBeLessThanOrEqual(0.02)
    expect(Math.abs(midDecel.motors.get('m1')!.rpm - ratedRpm * 0.75) / (ratedRpm * 0.75)).toBeLessThanOrEqual(0.02)

    const halfRun = runSteps(engine, 125) // 2.5s -> expect 25Hz (half speed ~750 RPM)
    const halfRpm = halfRun.motors.get('m1')!.rpm
    expect(Math.abs(halfRun.vfds.get('vfd1')!.outputFreqHz - 25) / 25).toBeLessThanOrEqual(0.02)
    expect(Math.abs(halfRpm - ratedRpm * 0.5) / (ratedRpm * 0.5)).toBeLessThanOrEqual(0.02)

    // Switch RM -> RH (25Hz -> 50Hz at P7 = 5.0s slope -> 2.5s)
    engine.setVfdExternalInputs('vfd1', { rh: true, rm: false })
    const backMid = runSteps(engine, 125)
    expect(Math.abs(backMid.motors.get('m1')!.rpm - ratedRpm * 0.75) / (ratedRpm * 0.75)).toBeLessThanOrEqual(0.02)
    const backFull = runSteps(engine, 125)
    expect(Math.abs(backFull.motors.get('m1')!.rpm - ratedRpm) / ratedRpm).toBeLessThanOrEqual(0.02)
  })
})

describe('AC-5: multimeter voltage-step troubleshooting, live-OHM fuse protection, encrypted bundle, and 100-point grading', () => {
  it('completes E-01 diagnosis, encryption and repair while retaining the intentional live-resistance penalty', async () => {
    const injectedFaults: FaultDecorator[] = [
      {
        id: 'fault-e01-open',
        targetId: 'w_e01_self_hold_in',
        kind: 'OPEN_CIRCUIT',
        description: 'E-01 自锁支路进线隐蔽断芯',
      },
    ]

    // Encrypt exam bundle and assert zero plaintext leak
    const encrypted = await encryptFaultBundle(injectedFaults, 'ExamPass@2026', 100_000)
    const rawJson = JSON.stringify(encrypted)
    expect(rawJson).not.toContain('w_e01_self_hold_in')
    expect(rawJson).not.toContain('OPEN_CIRCUIT')
    const decrypted = await decryptFaultBundle(encrypted, 'ExamPass@2026')
    expect(decrypted).toEqual(injectedFaults)

    // Load E-01 with injected OPEN_CIRCUIT fault on self-hold branch
    const tpl = buildStandardElectricalLabNetlist('E-01')
    const engine = new CircuitSimulationEngine({
      devices: tpl.devices,
      wires: tpl.wires,
      faults: decrypted,
    })
    engine.step(0.01)

    // Confirm self-hold fails when SB2 is pressed and released
    engine.setSwitchPressed('sb2', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb2', false)
    const dropped = runSteps(engine, 10)
    expect(dropped.contactors.get('km1')?.energized).toBe(false)

    // Multimeter V~ segmented measurement with black probe on src:N
    const vUpstream = engine.measureMultimeter('VAC', 'sb1:2', 'src:N')
    const vDownstream = engine.measureMultimeter('VAC', 'km1:13', 'src:N')
    expect(Math.abs((vUpstream.numericValue ?? 0) - 220)).toBeLessThanOrEqual(1.0)
    expect(vDownstream.numericValue ?? 999).toBeLessThanOrEqual(1.0)

    // Multimeter OHM mode touching live 220V -> ERR: LIVE CIRCUIT fuse trip!
    const liveOhm = engine.measureMultimeter('OHM', 'sb1:2', 'src:N')
    expect(liveOhm.displayText).toBe('ERR: LIVE CIRCUIT')
    expect(liveOhm.errorCode).toBe('live_resistance_measure')
    expect(liveOhm.fuseBlown).toBe(true)

    // Reset fuse, open QF1, verify offline OHM shows OL across broken wire and ~0 Ohm across intact wire
    engine.resetMultimeterFuse()
    engine.setBreakerClosed('qf1', false)
    engine.step(0.01)
    const brokenOhm = engine.measureMultimeter('OHM', 'sb1:2', 'km1:13')
    expect(brokenOhm.displayText).toBe('OL')
    const intactCont = engine.measureMultimeter('CONT', 'fr1:96', 'sb1:1')
    expect(intactCont.continuityBeep).toBe(true)

    // Repair fault, re-energize, verify E-01 self-holds cleanly
    engine.setFaults([])
    engine.setBreakerClosed('qf1', true)
    engine.setSwitchPressed('sb2', true)
    runSteps(engine, 5)
    engine.setSwitchPressed('sb2', false)
    const repaired = runSteps(engine, 50)
    expect(repaired.contactors.get('km1')?.energized).toBe(true)
    expect(repaired.motors.get('m1')!.rpm).toBeGreaterThan(500)

    // Intentional live-OHM misuse costs 20 points; it must not be erased by a fuse reset.
    const report = gradeTroubleshootingTicket(injectedFaults, {
      diagnoses: [{ targetId: 'w_e01_self_hold_in', kind: 'OPEN_CIRCUIT' }],
      circuitVerifiedHealthy: true,
      misreplacedHealthyCount: 0,
      liveSafetyViolationCount: engine.getLiveResistanceViolationCount(),
    })
    expect(report.score).toBe(80)
    expect(report.passed).toBe(true)

    // Verify penalties apply cleanly when mistakes/violations happen
    const penalized = gradeTroubleshootingTicket(injectedFaults, {
      diagnoses: [{ targetId: 'w_e01_self_hold_in', kind: 'OPEN_CIRCUIT' }],
      circuitVerifiedHealthy: true,
      misreplacedHealthyCount: 1,
      liveSafetyViolationCount: 1,
    })
    expect(penalized.score).toBe(70)
  })

  it('exercises all 5 FaultDecorator kinds (LOOSE_TERMINAL, CONTACT_WELDED, COIL_BURNED, PARAM_MISCONFIG) and DC V⎓ measurement', () => {
    // 1. COIL_BURNED prevents KM1 from pulling in even with full voltage across A1-A2
    const burnedEngine = new CircuitSimulationEngine({
      ...buildStandardElectricalLabNetlist('E-01'),
      faults: [{ id: 'f_coil', targetId: 'km1', kind: 'COIL_BURNED' }],
    })
    burnedEngine.setSwitchPressed('sb2', true)
    const burnedSnap = runSteps(burnedEngine, 10)
    expect(burnedSnap.contactors.get('km1')?.energized).toBe(false)

    // 2. CONTACT_WELDED keeps KM1(13-14) welded closed even before pressing SB2 -> auto-energizes KM1!
    const weldedEngine = new CircuitSimulationEngine({
      ...buildStandardElectricalLabNetlist('E-01'),
      faults: [{ id: 'f_weld', targetId: 'km1:13-14', kind: 'CONTACT_WELDED', weldedClosed: true }],
    })
    const weldedSnap = runSteps(weldedEngine, 10)
    expect(weldedSnap.contactors.get('km1')?.energized).toBe(true)

    // 3. LOOSE_TERMINAL inserts high resistance voltage drop preventing KM1 pull-in
    const looseEngine = new CircuitSimulationEngine({
      ...buildStandardElectricalLabNetlist('E-01'),
      faults: [
        { id: 'f_loose', targetId: 'w_e01_c4', kind: 'LOOSE_TERMINAL', overrideResistanceOhm: 1800 },
      ],
    })
    looseEngine.setSwitchPressed('sb2', true)
    const looseSnap = runSteps(looseEngine, 10)
    expect(looseSnap.contactors.get('km1')?.energized).toBe(false)

    // 4. PARAM_MISCONFIG locks VFD P79=1 even when user configured P79=2
    const vfdMisconfig = new CircuitSimulationEngine({
      ...buildVfdTestBench(),
      faults: [
        {
          id: 'f_vfd_p79',
          targetId: 'vfd1',
          kind: 'PARAM_MISCONFIG',
          overrideParamKey: 'P79',
          overrideParamValue: 1,
        },
      ],
    })
    vfdMisconfig.setVfdParameters('vfd1', { P79: 2, P4: 50 })
    vfdMisconfig.setVfdExternalInputs('vfd1', { stf: true, rh: true })
    const misconfigSnap = runSteps(vfdMisconfig, 50)
    expect(misconfigSnap.vfds.get('vfd1')!.outputFreqHz).toBe(0)

    // 5. AC-fed DC 24V power supply + multimeter V⎓ measurement
    const dcEngine = new CircuitSimulationEngine({
      devices: [
        { id: 'src', designator: 'L', kind: 'THREE_PHASE_SOURCE' },
        { id: 'psu1', designator: 'VC1', kind: 'DC_POWER_SUPPLY', ratedVoltageV: 24 },
        { id: 'r_load', designator: 'R1', kind: 'RESISTOR', resistanceOhm: 120 },
      ],
      wires: [
        { id: 'wac1', fromComponentId: 'src', fromTerminalId: 'L1', toComponentId: 'psu1', toTerminalId: 'L', color: 'CTRL_RED', crossSectionMm2: 0.75, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'wac2', fromComponentId: 'psu1', fromTerminalId: 'N', toComponentId: 'src', toTerminalId: 'N', color: 'N_LIGHT_BLUE', crossSectionMm2: 0.75, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'wdc1', fromComponentId: 'psu1', fromTerminalId: 'DC_POS', toComponentId: 'r_load', toTerminalId: '1', color: 'DC24_BROWN', crossSectionMm2: 0.75, ferrule: 'PIN', screwTightened: true, waypoints: [] },
        { id: 'wdc2', fromComponentId: 'psu1', fromTerminalId: 'DC_NEG', toComponentId: 'r_load', toTerminalId: '2', color: 'DC0_BLUE', crossSectionMm2: 0.75, ferrule: 'PIN', screwTightened: true, waypoints: [] },
      ],
    })
    dcEngine.step(0.01)
    const vdc = dcEngine.measureMultimeter('VDC', 'r_load:1', 'r_load:2')
    expect(Math.abs((vdc.numericValue ?? 0) - 24)).toBeLessThanOrEqual(0.5)
  })
})
