import type { WireColor, WireInstance } from '@plc-sim/core'
import type { CircuitDeviceSpec } from './types'

export type StandardElectricalLabId =
  | 'E-01'
  | 'E-02'
  | 'E-03'
  | 'E-04'
  | 'E-05'
  | 'E-06'
  | 'E-07'
  | 'E-08'

export interface StandardLabCircuitTemplate {
  readonly labId: StandardElectricalLabId | 'VFD-BENCH'
  readonly devices: readonly CircuitDeviceSpec[]
  readonly wires: readonly WireInstance[]
}

function w(
  id: string,
  fromComponentId: string,
  fromTerminalId: string,
  toComponentId: string,
  toTerminalId: string,
  color: WireColor = 'CTRL_RED',
  crossSectionMm2 = 1.0,
): WireInstance {
  return {
    id,
    fromComponentId,
    fromTerminalId,
    toComponentId,
    toTerminalId,
    color,
    crossSectionMm2,
    ferrule: 'PIN',
    screwTightened: true,
    waypoints: [],
  }
}

function commonSourceAndMainDevices(): CircuitDeviceSpec[] {
  return [
    { id: 'src', designator: 'PWR', kind: 'THREE_PHASE_SOURCE', ratedVoltageV: 380 },
    { id: 'qf1', designator: 'QF1', kind: 'MCB_3P', ratedCurrentAmps: 16, initialClosed: true },
    { id: 'fu1', designator: 'FU1', kind: 'FUSE', fusePoles: 3, ratedCurrentAmps: 20 },
    { id: 'fu2', designator: 'FU2', kind: 'FUSE', fusePoles: 1, ratedCurrentAmps: 6 },
  ]
}

function commonMainSupplyWires(): WireInstance[] {
  return [
    w('w_src_qf_l1', 'src', 'L1', 'qf1', 'L1', 'L1_YELLOW', 2.5),
    w('w_src_qf_l2', 'src', 'L2', 'qf1', 'L2', 'L2_GREEN', 2.5),
    w('w_src_qf_l3', 'src', 'L3', 'qf1', 'L3', 'L3_RED', 2.5),
    w('w_qf_fu1_l1', 'qf1', 'T1', 'fu1', 'L1', 'L1_YELLOW', 2.5),
    w('w_qf_fu1_l2', 'qf1', 'T2', 'fu1', 'L2', 'L2_GREEN', 2.5),
    w('w_qf_fu1_l3', 'qf1', 'T3', 'fu1', 'L3', 'L3_RED', 2.5),
    w('w_qf_fu2', 'qf1', 'T1', 'fu2', '1', 'CTRL_RED', 1.0),
  ]
}

function buildE01(): StandardLabCircuitTemplate {
  return {
    labId: 'E-01',
    devices: [
      ...commonSourceAndMainDevices(),
      { id: 'km1', designator: 'KM1', kind: 'CONTACTOR', ratedVoltageV: 220, armatureTravelMs: 18 },
      { id: 'fr1', designator: 'FR1', kind: 'THERMAL_RELAY', ratedCurrentAmps: 4.5, thermalResetMode: 'H' },
      { id: 'sb1', designator: 'SB1', kind: 'PUSH_BUTTON' },
      { id: 'sb2', designator: 'SB2', kind: 'PUSH_BUTTON' },
      { id: 'm1', designator: 'M1', kind: 'MOTOR_3P', motorBridge: 'Y' },
    ],
    wires: [
      ...commonMainSupplyWires(),
      // Main circuit: FU1 -> KM1 -> FR1 -> M1
      w('w_e01_m_l1', 'fu1', 'T1', 'km1', '1', 'L1_YELLOW', 1.5),
      w('w_e01_m_l2', 'fu1', 'T2', 'km1', '3', 'L2_GREEN', 1.5),
      w('w_e01_m_l3', 'fu1', 'T3', 'km1', '5', 'L3_RED', 1.5),
      w('w_e01_km_fr_1', 'km1', '2', 'fr1', '1', 'CTRL_BLACK', 1.5),
      w('w_e01_km_fr_2', 'km1', '4', 'fr1', '3', 'CTRL_BLACK', 1.5),
      w('w_e01_km_fr_3', 'km1', '6', 'fr1', '5', 'CTRL_BLACK', 1.5),
      w('w_e01_fr_m_u1', 'fr1', '2', 'm1', 'U1', 'CTRL_BLACK', 1.5),
      w('w_e01_fr_m_v1', 'fr1', '4', 'm1', 'V1', 'CTRL_BLACK', 1.5),
      w('w_e01_fr_m_w1', 'fr1', '6', 'm1', 'W1', 'CTRL_BLACK', 1.5),
      // Control circuit (220V L1 -> N) with KM1(13-14) self-hold
      w('w_e01_c1', 'fu2', '2', 'fr1', '95', 'CTRL_RED', 1.0),
      w('w_e01_c2', 'fr1', '96', 'sb1', '1', 'CTRL_RED', 1.0),
      w('w_e01_c3', 'sb1', '2', 'sb2', '3', 'CTRL_RED', 1.0),
      w('w_e01_c4', 'sb2', '4', 'km1', 'A1', 'CTRL_RED', 1.0),
      w('w_e01_self_hold_in', 'sb1', '2', 'km1', '13', 'CTRL_RED', 1.0),
      w('w_e01_self_hold', 'km1', '14', 'km1', 'A1', 'CTRL_RED', 1.0),
      w('w_e01_cn', 'km1', 'A2', 'src', 'N', 'N_LIGHT_BLUE', 1.0),
    ],
  }
}

function buildE02(): StandardLabCircuitTemplate {
  return {
    labId: 'E-02',
    devices: [
      ...commonSourceAndMainDevices(),
      { id: 'km1', designator: 'KM1', kind: 'CONTACTOR', ratedVoltageV: 220, armatureTravelMs: 18 },
      { id: 'sb1', designator: 'SB1', kind: 'PUSH_BUTTON' },
      { id: 'm1', designator: 'M1', kind: 'MOTOR_3P', motorBridge: 'Y' },
    ],
    wires: [
      ...commonMainSupplyWires(),
      w('w_e02_m_l1', 'fu1', 'T1', 'km1', '1', 'L1_YELLOW', 1.5),
      w('w_e02_m_l2', 'fu1', 'T2', 'km1', '3', 'L2_GREEN', 1.5),
      w('w_e02_m_l3', 'fu1', 'T3', 'km1', '5', 'L3_RED', 1.5),
      w('w_e02_km_m_u1', 'km1', '2', 'm1', 'U1', 'CTRL_BLACK', 1.5),
      w('w_e02_km_m_v1', 'km1', '4', 'm1', 'V1', 'CTRL_BLACK', 1.5),
      w('w_e02_km_m_w1', 'km1', '6', 'm1', 'W1', 'CTRL_BLACK', 1.5),
      // Jog control without self-hold
      w('w_e02_c1', 'fu2', '2', 'sb1', '3', 'CTRL_RED', 1.0),
      w('w_e02_c2', 'sb1', '4', 'km1', 'A1', 'CTRL_RED', 1.0),
      w('w_e02_cn', 'km1', 'A2', 'src', 'N', 'N_LIGHT_BLUE', 1.0),
    ],
  }
}

function buildE03(): StandardLabCircuitTemplate {
  return {
    labId: 'E-03',
    devices: [
      ...commonSourceAndMainDevices(),
      { id: 'km1', designator: 'KM1', kind: 'CONTACTOR', ratedVoltageV: 220, armatureTravelMs: 18 },
      { id: 'km2', designator: 'KM2', kind: 'CONTACTOR', ratedVoltageV: 220, armatureTravelMs: 18 },
      { id: 'fr1', designator: 'FR1', kind: 'THERMAL_RELAY', ratedCurrentAmps: 4.5 },
      { id: 'fr2', designator: 'FR2', kind: 'THERMAL_RELAY', ratedCurrentAmps: 4.5 },
      { id: 'sb1', designator: 'SB1', kind: 'PUSH_BUTTON' }, // M1 Stop (NC)
      { id: 'sb2', designator: 'SB2', kind: 'PUSH_BUTTON' }, // M1 Start (NO)
      { id: 'sb3', designator: 'SB3', kind: 'PUSH_BUTTON' }, // M2 Stop (NC)
      { id: 'sb4', designator: 'SB4', kind: 'PUSH_BUTTON' }, // M2 Start (NO)
      { id: 'm1', designator: 'M1', kind: 'MOTOR_3P', motorBridge: 'Y' },
      { id: 'm2', designator: 'M2', kind: 'MOTOR_3P', motorBridge: 'Y' },
    ],
    wires: [
      ...commonMainSupplyWires(),
      // M1 main
      w('w_e03_m1_l1', 'fu1', 'T1', 'km1', '1', 'L1_YELLOW', 1.5),
      w('w_e03_m1_l2', 'fu1', 'T2', 'km1', '3', 'L2_GREEN', 1.5),
      w('w_e03_m1_l3', 'fu1', 'T3', 'km1', '5', 'L3_RED', 1.5),
      w('w_e03_km1_fr1_1', 'km1', '2', 'fr1', '1', 'CTRL_BLACK', 1.5),
      w('w_e03_km1_fr1_2', 'km1', '4', 'fr1', '3', 'CTRL_BLACK', 1.5),
      w('w_e03_km1_fr1_3', 'km1', '6', 'fr1', '5', 'CTRL_BLACK', 1.5),
      w('w_e03_fr1_m1_u', 'fr1', '2', 'm1', 'U1', 'CTRL_BLACK', 1.5),
      w('w_e03_fr1_m1_v', 'fr1', '4', 'm1', 'V1', 'CTRL_BLACK', 1.5),
      w('w_e03_fr1_m1_w', 'fr1', '6', 'm1', 'W1', 'CTRL_BLACK', 1.5),
      // M2 main tapped off KM1 top bus
      w('w_e03_m2_l1', 'km1', '1', 'km2', '1', 'L1_YELLOW', 1.5),
      w('w_e03_m2_l2', 'km1', '3', 'km2', '3', 'L2_GREEN', 1.5),
      w('w_e03_m2_l3', 'km1', '5', 'km2', '5', 'L3_RED', 1.5),
      w('w_e03_km2_fr2_1', 'km2', '2', 'fr2', '1', 'CTRL_BLACK', 1.5),
      w('w_e03_km2_fr2_2', 'km2', '4', 'fr2', '3', 'CTRL_BLACK', 1.5),
      w('w_e03_km2_fr2_3', 'km2', '6', 'fr2', '5', 'CTRL_BLACK', 1.5),
      w('w_e03_fr2_m2_u', 'fr2', '2', 'm2', 'U1', 'CTRL_BLACK', 1.5),
      w('w_e03_fr2_m2_v', 'fr2', '4', 'm2', 'V1', 'CTRL_BLACK', 1.5),
      w('w_e03_fr2_m2_w', 'fr2', '6', 'm2', 'W1', 'CTRL_BLACK', 1.5),
      // M1 control
      w('w_e03_c1', 'fu2', '2', 'fr1', '95', 'CTRL_RED', 1.0),
      w('w_e03_c2', 'fr1', '96', 'sb1', '1', 'CTRL_RED', 1.0),
      w('w_e03_c3', 'sb1', '2', 'sb2', '3', 'CTRL_RED', 1.0),
      w('w_e03_c4', 'sb2', '4', 'km1', 'A1', 'CTRL_RED', 1.0),
      w('w_e03_c5', 'sb1', '2', 'km1', '13', 'CTRL_RED', 1.0),
      w('w_e03_c6', 'km1', '14', 'km1', 'A1', 'CTRL_RED', 1.0),
      w('w_e03_cn1', 'km1', 'A2', 'src', 'N', 'N_LIGHT_BLUE', 1.0),
      // M2 sequential control gated by KM1(43-44) NO
      w('w_e03_c7', 'fu2', '2', 'km1', '43', 'CTRL_RED', 1.0),
      w('w_e03_c8', 'km1', '44', 'fr2', '95', 'CTRL_RED', 1.0),
      w('w_e03_c9', 'fr2', '96', 'sb3', '1', 'CTRL_RED', 1.0),
      w('w_e03_c10', 'sb3', '2', 'sb4', '3', 'CTRL_RED', 1.0),
      w('w_e03_c11', 'sb4', '4', 'km2', 'A1', 'CTRL_RED', 1.0),
      w('w_e03_c12', 'sb3', '2', 'km2', '13', 'CTRL_RED', 1.0),
      w('w_e03_c13', 'km2', '14', 'km2', 'A1', 'CTRL_RED', 1.0),
      w('w_e03_cn2', 'km2', 'A2', 'km1', 'A2', 'N_LIGHT_BLUE', 1.0),
    ],
  }
}

function buildE04(): StandardLabCircuitTemplate {
  return {
    labId: 'E-04',
    devices: [
      ...commonSourceAndMainDevices(),
      { id: 'km1', designator: 'KM1', kind: 'CONTACTOR', ratedVoltageV: 220, armatureTravelMs: 18 },
      { id: 'fr1', designator: 'FR1', kind: 'THERMAL_RELAY', ratedCurrentAmps: 4.5 },
      { id: 'sb11', designator: 'SB11', kind: 'PUSH_BUTTON' }, // Station A Stop (NC)
      { id: 'sb12', designator: 'SB12', kind: 'PUSH_BUTTON' }, // Station A Start (NO)
      { id: 'sb21', designator: 'SB21', kind: 'PUSH_BUTTON' }, // Station B Stop (NC)
      { id: 'sb22', designator: 'SB22', kind: 'PUSH_BUTTON' }, // Station B Start (NO)
      { id: 'm1', designator: 'M1', kind: 'MOTOR_3P', motorBridge: 'Y' },
    ],
    wires: [
      ...commonMainSupplyWires(),
      w('w_e04_m1', 'fu1', 'T1', 'km1', '1', 'L1_YELLOW', 1.5),
      w('w_e04_m2', 'fu1', 'T2', 'km1', '3', 'L2_GREEN', 1.5),
      w('w_e04_m3', 'fu1', 'T3', 'km1', '5', 'L3_RED', 1.5),
      w('w_e04_km_fr1', 'km1', '2', 'fr1', '1', 'CTRL_BLACK', 1.5),
      w('w_e04_km_fr2', 'km1', '4', 'fr1', '3', 'CTRL_BLACK', 1.5),
      w('w_e04_km_fr3', 'km1', '6', 'fr1', '5', 'CTRL_BLACK', 1.5),
      w('w_e04_fr_m1', 'fr1', '2', 'm1', 'U1', 'CTRL_BLACK', 1.5),
      w('w_e04_fr_m2', 'fr1', '4', 'm1', 'V1', 'CTRL_BLACK', 1.5),
      w('w_e04_fr_m3', 'fr1', '6', 'm1', 'W1', 'CTRL_BLACK', 1.5),
      // Series stops SB11(NC) -> SB21(NC), parallel starts SB12(NO) || SB22(NO) || KM1(13-14)
      w('w_e04_c1', 'fu2', '2', 'fr1', '95', 'CTRL_RED', 1.0),
      w('w_e04_c2', 'fr1', '96', 'sb11', '1', 'CTRL_RED', 1.0),
      w('w_e04_c3', 'sb11', '2', 'sb21', '1', 'CTRL_RED', 1.0),
      w('w_e04_c4', 'sb21', '2', 'sb12', '3', 'CTRL_RED', 1.0),
      w('w_e04_c5', 'sb12', '3', 'sb22', '3', 'CTRL_RED', 1.0),
      w('w_e04_c6', 'sb22', '3', 'km1', '13', 'CTRL_RED', 1.0),
      w('w_e04_c7', 'sb12', '4', 'sb22', '4', 'CTRL_RED', 1.0),
      w('w_e04_c8', 'sb22', '4', 'km1', '14', 'CTRL_RED', 1.0),
      w('w_e04_c9', 'km1', '14', 'km1', 'A1', 'CTRL_RED', 1.0),
      w('w_e04_cn', 'km1', 'A2', 'src', 'N', 'N_LIGHT_BLUE', 1.0),
    ],
  }
}

function buildE05(): StandardLabCircuitTemplate {
  return {
    labId: 'E-05',
    devices: [
      ...commonSourceAndMainDevices(),
      { id: 'km1', designator: 'KM1', kind: 'CONTACTOR', ratedVoltageV: 220, armatureTravelMs: 18 },
      { id: 'km2', designator: 'KM2', kind: 'CONTACTOR', ratedVoltageV: 220, armatureTravelMs: 18 },
      { id: 'fr1', designator: 'FR1', kind: 'THERMAL_RELAY', ratedCurrentAmps: 4.5 },
      { id: 'sb1', designator: 'SB1', kind: 'PUSH_BUTTON' }, // Stop (NC)
      { id: 'sb2', designator: 'SB2', kind: 'PUSH_BUTTON' }, // Compound Forward (NO 3-4, NC 1-2)
      { id: 'sb3', designator: 'SB3', kind: 'PUSH_BUTTON' }, // Compound Reverse (NO 3-4, NC 1-2)
      { id: 'm1', designator: 'M1', kind: 'MOTOR_3P', motorBridge: 'Y' },
    ],
    wires: [
      ...commonMainSupplyWires(),
      // Main circuit with L1 <-> L3 phase swap on KM2
      w('w_e05_l1_km1', 'fu1', 'T1', 'km1', '1', 'L1_YELLOW', 1.5),
      w('w_e05_l2_km1', 'fu1', 'T2', 'km1', '3', 'L2_GREEN', 1.5),
      w('w_e05_l3_km1', 'fu1', 'T3', 'km1', '5', 'L3_RED', 1.5),
      w('w_e05_l1_km2', 'km1', '1', 'km2', '5', 'L1_YELLOW', 1.5),
      w('w_e05_l2_km2', 'km1', '3', 'km2', '3', 'L2_GREEN', 1.5),
      w('w_e05_l3_km2', 'km1', '5', 'km2', '1', 'L3_RED', 1.5),
      w('w_e05_km2_km1_2', 'km2', '2', 'km1', '2', 'CTRL_BLACK', 1.5),
      w('w_e05_km2_km1_4', 'km2', '4', 'km1', '4', 'CTRL_BLACK', 1.5),
      w('w_e05_km2_km1_6', 'km2', '6', 'km1', '6', 'CTRL_BLACK', 1.5),
      w('w_e05_km1_fr1', 'km1', '2', 'fr1', '1', 'CTRL_BLACK', 1.5),
      w('w_e05_km1_fr2', 'km1', '4', 'fr1', '3', 'CTRL_BLACK', 1.5),
      w('w_e05_km1_fr3', 'km1', '6', 'fr1', '5', 'CTRL_BLACK', 1.5),
      w('w_e05_fr_m1', 'fr1', '2', 'm1', 'U1', 'CTRL_BLACK', 1.5),
      w('w_e05_fr_m2', 'fr1', '4', 'm1', 'V1', 'CTRL_BLACK', 1.5),
      w('w_e05_fr_m3', 'fr1', '6', 'm1', 'W1', 'CTRL_BLACK', 1.5),
      // Dual interlock control circuit
      w('w_e05_c1', 'fu2', '2', 'fr1', '95', 'CTRL_RED', 1.0),
      w('w_e05_c2', 'fr1', '96', 'sb1', '1', 'CTRL_RED', 1.0),
      // Forward path: SB1:2 -> (SB2:3-4 || KM1:13-14) -> SB3:1-2(NC) -> KM2:21-22(NC) -> KM1:A1
      w('w_e05_cf1', 'sb1', '2', 'sb2', '3', 'CTRL_RED', 1.0),
      w('w_e05_cf2', 'sb2', '3', 'km1', '13', 'CTRL_RED', 1.0),
      w('w_e05_cf3', 'km1', '14', 'sb2', '4', 'CTRL_RED', 1.0),
      w('w_e05_cf4', 'sb2', '4', 'sb3', '1', 'CTRL_RED', 1.0),
      w('w_e05_cf5', 'sb3', '2', 'km2', '21', 'CTRL_RED', 1.0),
      w('w_e05_cf6', 'km2', '22', 'km1', 'A1', 'CTRL_RED', 1.0),
      w('w_e05_cn1', 'km1', 'A2', 'src', 'N', 'N_LIGHT_BLUE', 1.0),
      // Reverse path: SB1:2 -> (SB3:3-4 || KM2:13-14) -> SB2:1-2(NC) -> KM1:21-22(NC) -> KM2:A1
      w('w_e05_cr1', 'sb1', '2', 'sb3', '3', 'CTRL_RED', 1.0),
      w('w_e05_cr2', 'sb3', '3', 'km2', '13', 'CTRL_RED', 1.0),
      w('w_e05_cr3', 'km2', '14', 'sb3', '4', 'CTRL_RED', 1.0),
      w('w_e05_cr4', 'sb3', '4', 'sb2', '1', 'CTRL_RED', 1.0),
      w('w_e05_cr5', 'sb2', '2', 'km1', '21', 'CTRL_RED', 1.0),
      w('w_e05_cr6', 'km1', '22', 'km2', 'A1', 'CTRL_RED', 1.0),
      w('w_e05_cn2', 'km2', 'A2', 'km1', 'A2', 'N_LIGHT_BLUE', 1.0),
    ],
  }
}

function buildE06(): StandardLabCircuitTemplate {
  const base = buildE01()
  return {
    labId: 'E-06',
    devices: [
      ...base.devices.map((d) =>
        d.id === 'fr1'
          ? { ...d, ratedCurrentAmps: 4.5, thermalResetMode: 'H' as const, thermalTimeConstantS: 10.0 }
          : d,
      ),
      { id: 'hl1', designator: 'HL1', kind: 'INDICATOR_LAMP', ratedVoltageV: 220 }, // Running green lamp
      { id: 'hl2', designator: 'HL2', kind: 'INDICATOR_LAMP', ratedVoltageV: 220 }, // Overload amber/red lamp
    ],
    wires: [
      ...base.wires,
      // Running indicator HL1 via KM1(43-44) NO
      w('w_e06_hl1_in', 'fu2', '2', 'km1', '43', 'CTRL_RED', 1.0),
      w('w_e06_hl1_out', 'km1', '44', 'hl1', 'X1', 'CTRL_RED', 1.0),
      w('w_e06_hl1_n', 'hl1', 'X2', 'km1', 'A2', 'N_LIGHT_BLUE', 1.0),
      // Overload indicator HL2 via FR1(97-98) NO
      w('w_e06_hl2_in', 'fr1', '95', 'fr1', '97', 'CTRL_RED', 1.0),
      w('w_e06_hl2_out', 'fr1', '98', 'hl2', 'X1', 'CTRL_RED', 1.0),
      w('w_e06_hl2_n', 'hl2', 'X2', 'hl1', 'X2', 'N_LIGHT_BLUE', 1.0),
    ],
  }
}

function buildE07(): StandardLabCircuitTemplate {
  return {
    labId: 'E-07',
    devices: [
      ...commonSourceAndMainDevices(),
      { id: 'km', designator: 'KM', kind: 'CONTACTOR', ratedVoltageV: 220, armatureTravelMs: 18 },
      { id: 'kmy', designator: 'KMY', kind: 'CONTACTOR', ratedVoltageV: 220, armatureTravelMs: 18 },
      { id: 'kmd', designator: 'KM△', kind: 'CONTACTOR', ratedVoltageV: 220, armatureTravelMs: 18 },
      {
        id: 'kt',
        designator: 'KT',
        kind: 'TIMER_RELAY',
        ratedVoltageV: 220,
        timerMode: 'ON_DELAY',
        timerDelaySeconds: 1.5,
      },
      { id: 'fr1', designator: 'FR1', kind: 'THERMAL_RELAY', ratedCurrentAmps: 6.0 },
      { id: 'sb1', designator: 'SB1', kind: 'PUSH_BUTTON' },
      { id: 'sb2', designator: 'SB2', kind: 'PUSH_BUTTON' },
      { id: 'm1', designator: 'M1', kind: 'MOTOR_3P', motorBridge: 'NONE' },
    ],
    wires: [
      ...commonMainSupplyWires(),
      // Main contactor KM -> FR1 -> M1(U1, V1, W1)
      w('w_e07_m1', 'fu1', 'T1', 'km', '1', 'L1_YELLOW', 1.5),
      w('w_e07_m2', 'fu1', 'T2', 'km', '3', 'L2_GREEN', 1.5),
      w('w_e07_m3', 'fu1', 'T3', 'km', '5', 'L3_RED', 1.5),
      w('w_e07_km_fr1', 'km', '2', 'fr1', '1', 'CTRL_BLACK', 1.5),
      w('w_e07_km_fr2', 'km', '4', 'fr1', '3', 'CTRL_BLACK', 1.5),
      w('w_e07_km_fr3', 'km', '6', 'fr1', '5', 'CTRL_BLACK', 1.5),
      w('w_e07_fr_u1', 'fr1', '2', 'm1', 'U1', 'CTRL_BLACK', 1.5),
      w('w_e07_fr_v1', 'fr1', '4', 'm1', 'V1', 'CTRL_BLACK', 1.5),
      w('w_e07_fr_w1', 'fr1', '6', 'm1', 'W1', 'CTRL_BLACK', 1.5),
      // Star contactor KMY shorting U2-V2-W2
      w('w_e07_y_bar1', 'kmy', '1', 'kmy', '3', 'CTRL_BLACK', 1.5),
      w('w_e07_y_bar2', 'kmy', '3', 'kmy', '5', 'CTRL_BLACK', 1.5),
      w('w_e07_y_u2', 'kmy', '2', 'm1', 'U2', 'CTRL_BLACK', 1.5),
      w('w_e07_y_v2', 'kmy', '4', 'm1', 'V2', 'CTRL_BLACK', 1.5),
      w('w_e07_y_w2', 'kmy', '6', 'm1', 'W2', 'CTRL_BLACK', 1.5),
      // Delta contactor KMD feeding U2<-L2, V2<-L3, W2<-L1 from KM output
      w('w_e07_d_l1', 'km', '2', 'kmd', '1', 'L1_YELLOW', 1.5),
      w('w_e07_d_l2', 'km', '4', 'kmd', '3', 'L2_GREEN', 1.5),
      w('w_e07_d_l3', 'km', '6', 'kmd', '5', 'L3_RED', 1.5),
      w('w_e07_d_w2', 'kmd', '2', 'm1', 'W2', 'CTRL_BLACK', 1.5),
      w('w_e07_d_u2', 'kmd', '4', 'm1', 'U2', 'CTRL_BLACK', 1.5),
      w('w_e07_d_v2', 'kmd', '6', 'm1', 'V2', 'CTRL_BLACK', 1.5),
      // Control circuit: SB2 latches KM; KM(43-44) energizes KT + KMY(via KT NC + KMD NC) -> switches to KMD(via KT NO + KMY NC)
      w('w_e07_c1', 'fu2', '2', 'fr1', '95', 'CTRL_RED', 1.0),
      w('w_e07_c2', 'fr1', '96', 'sb1', '1', 'CTRL_RED', 1.0),
      w('w_e07_c3', 'sb1', '2', 'sb2', '3', 'CTRL_RED', 1.0),
      w('w_e07_c4', 'sb2', '4', 'km', 'A1', 'CTRL_RED', 1.0),
      w('w_e07_c5', 'sb1', '2', 'km', '13', 'CTRL_RED', 1.0),
      w('w_e07_c6', 'km', '14', 'km', 'A1', 'CTRL_RED', 1.0),
      w('w_e07_cn_km', 'km', 'A2', 'src', 'N', 'N_LIGHT_BLUE', 1.0),
      // Secondary control bus fed by KM(43-44)
      w('w_e07_c7', 'fu2', '2', 'km', '43', 'CTRL_RED', 1.0),
      w('w_e07_c8', 'km', '44', 'kt', 'A1', 'CTRL_RED', 1.0),
      w('w_e07_c9', 'km', '44', 'kt', '55', 'CTRL_RED', 1.0),
      w('w_e07_c10', 'kt', '55', 'kt', '67', 'CTRL_RED', 1.0),
      // KMY branch
      w('w_e07_cy1', 'kt', '56', 'kmd', '21', 'CTRL_RED', 1.0),
      w('w_e07_cy2', 'kmd', '22', 'kmy', 'A1', 'CTRL_RED', 1.0),
      // KMD branch
      w('w_e07_cd1', 'kt', '68', 'kmy', '21', 'CTRL_RED', 1.0),
      w('w_e07_cd2', 'kmy', '22', 'kmd', 'A1', 'CTRL_RED', 1.0),
      // Neutral daisy-chain (each terminal <= 2 wires)
      w('w_e07_cn_kt', 'kt', 'A2', 'km', 'A2', 'N_LIGHT_BLUE', 1.0),
      w('w_e07_cn_kmy', 'kmy', 'A2', 'kt', 'A2', 'N_LIGHT_BLUE', 1.0),
      w('w_e07_cn_kmd', 'kmd', 'A2', 'kmy', 'A2', 'N_LIGHT_BLUE', 1.0),
    ],
  }
}

function buildE08(): StandardLabCircuitTemplate {
  return {
    labId: 'E-08',
    devices: [
      ...commonSourceAndMainDevices(),
      { id: 'km1', designator: 'KM1', kind: 'CONTACTOR', ratedVoltageV: 220, armatureTravelMs: 18 },
      { id: 'km2', designator: 'KM2', kind: 'CONTACTOR', ratedVoltageV: 220, armatureTravelMs: 18 },
      { id: 'tc', designator: 'TC', kind: 'TRANSFORMER', transformerRatio: 36 / 381 },
      { id: 'vc', designator: 'VC', kind: 'BRIDGE_RECTIFIER' },
      { id: 'r1', designator: 'R', kind: 'RESISTOR', resistanceOhm: 1.5 },
      {
        id: 'kt',
        designator: 'KT',
        kind: 'TIMER_RELAY',
        ratedVoltageV: 220,
        timerMode: 'ON_DELAY',
        timerDelaySeconds: 1.3,
      },
      { id: 'fr1', designator: 'FR1', kind: 'THERMAL_RELAY', ratedCurrentAmps: 5.5 },
      { id: 'sb1', designator: 'SB1', kind: 'PUSH_BUTTON' }, // Compound stop/brake (NC 1-2 drops KM1, NO 3-4 starts KM2+KT)
      { id: 'sb2', designator: 'SB2', kind: 'PUSH_BUTTON' }, // Start (NO 3-4)
      { id: 'm1', designator: 'M1', kind: 'MOTOR_3P', motorBridge: 'Y' },
    ],
    wires: [
      ...commonMainSupplyWires(),
      // Main AC run path: FU1 -> KM1 -> FR1 -> M1(U1, V1, W1)
      w('w_e08_m1', 'fu1', 'T1', 'km1', '1', 'L1_YELLOW', 1.5),
      w('w_e08_m2', 'fu1', 'T2', 'km1', '3', 'L2_GREEN', 1.5),
      w('w_e08_m3', 'fu1', 'T3', 'km1', '5', 'L3_RED', 1.5),
      w('w_e08_km1_fr1', 'km1', '2', 'fr1', '1', 'CTRL_BLACK', 1.5),
      w('w_e08_km1_fr2', 'km1', '4', 'fr1', '3', 'CTRL_BLACK', 1.5),
      w('w_e08_km1_fr3', 'km1', '6', 'fr1', '5', 'CTRL_BLACK', 1.5),
      w('w_e08_fr_u1', 'fr1', '2', 'm1', 'U1', 'CTRL_BLACK', 1.5),
      w('w_e08_fr_v1', 'fr1', '4', 'm1', 'V1', 'CTRL_BLACK', 1.5),
      w('w_e08_fr_w1', 'fr1', '6', 'm1', 'W1', 'CTRL_BLACK', 1.5),
      // Dynamic braking DC path: FU1(L1,L2) -> KM2(1-2) -> TC(P1,P2) -> VC(AC1,AC2) -> R -> KM2(3-4, 5-6) -> M1(U1, V1)
      w('w_e08_tc_l1', 'km1', '1', 'km2', '1', 'L1_YELLOW', 1.5),
      w('w_e08_tc_p1', 'km2', '2', 'tc', 'P1', 'CTRL_BLACK', 1.5),
      w('w_e08_tc_p2', 'km1', '3', 'tc', 'P2', 'L2_GREEN', 1.5),
      w('w_e08_tc_vc1', 'tc', 'S1', 'vc', 'AC1', 'CTRL_BLACK', 1.5),
      w('w_e08_tc_vc2', 'tc', 'S2', 'vc', 'AC2', 'CTRL_BLACK', 1.5),
      w('w_e08_vc_r1', 'vc', 'DC_POS', 'r1', '1', 'DC24_BROWN', 1.5),
      w('w_e08_r1_km2', 'r1', '2', 'km2', '3', 'DC24_BROWN', 1.5),
      w('w_e08_km2_u1', 'km2', '4', 'm1', 'U1', 'DC24_BROWN', 1.5),
      w('w_e08_vc_km2', 'vc', 'DC_NEG', 'km2', '5', 'DC0_BLUE', 1.5),
      w('w_e08_km2_v1', 'km2', '6', 'm1', 'V1', 'DC0_BLUE', 1.5),
      // Control circuit: Run (KM1) + Brake (KM2 + KT) interlocked
      w('w_e08_c1', 'fu2', '2', 'fr1', '95', 'CTRL_RED', 1.0),
      w('w_e08_c2', 'fr1', '96', 'sb1', '1', 'CTRL_RED', 1.0),
      w('w_e08_c3', 'sb1', '2', 'sb2', '3', 'CTRL_RED', 1.0),
      w('w_e08_c4', 'sb2', '3', 'km1', '13', 'CTRL_RED', 1.0),
      w('w_e08_c5', 'km1', '14', 'sb2', '4', 'CTRL_RED', 1.0),
      w('w_e08_c6', 'sb2', '4', 'km2', '21', 'CTRL_RED', 1.0),
      w('w_e08_c7', 'km2', '22', 'km1', 'A1', 'CTRL_RED', 1.0),
      w('w_e08_cn1', 'km1', 'A2', 'src', 'N', 'N_LIGHT_BLUE', 1.0),
      // Brake control branch: FU2:2 -> KT(55-56 delayed NC) -> (SB1:3-4 || KM2:13-14) -> KM1(21-22 NC) -> KM2:A1 + KT:A1
      w('w_e08_cb1', 'fu2', '2', 'kt', '55', 'CTRL_RED', 1.0),
      w('w_e08_cb2', 'kt', '56', 'sb1', '3', 'CTRL_RED', 1.0),
      w('w_e08_cb3', 'sb1', '3', 'km2', '13', 'CTRL_RED', 1.0),
      w('w_e08_cb4', 'km2', '14', 'sb1', '4', 'CTRL_RED', 1.0),
      w('w_e08_cb5', 'sb1', '4', 'km1', '21', 'CTRL_RED', 1.0),
      w('w_e08_cb6', 'km1', '22', 'km2', 'A1', 'CTRL_RED', 1.0),
      w('w_e08_cb7', 'km2', 'A1', 'kt', 'A1', 'CTRL_RED', 1.0),
      w('w_e08_cn2', 'km2', 'A2', 'km1', 'A2', 'N_LIGHT_BLUE', 1.0),
      w('w_e08_cn3', 'kt', 'A2', 'km2', 'A2', 'N_LIGHT_BLUE', 1.0),
    ],
  }
}

export function buildVfdTestBench(): StandardLabCircuitTemplate {
  return {
    labId: 'VFD-BENCH',
    devices: [
      ...commonSourceAndMainDevices(),
      { id: 'vfd1', designator: 'UF1', kind: 'VFD' },
      { id: 'm1', designator: 'M1', kind: 'MOTOR_3P', motorBridge: 'Y', motorInertiaKgM2: 0.035 },
    ],
    wires: [
      ...commonMainSupplyWires(),
      w('w_vfd_r', 'fu1', 'T1', 'vfd1', 'R', 'L1_YELLOW', 2.5),
      w('w_vfd_s', 'fu1', 'T2', 'vfd1', 'S', 'L2_GREEN', 2.5),
      w('w_vfd_t', 'fu1', 'T3', 'vfd1', 'T', 'L3_RED', 2.5),
      w('w_vfd_u', 'vfd1', 'U', 'm1', 'U1', 'CTRL_BLACK', 1.5),
      w('w_vfd_v', 'vfd1', 'V', 'm1', 'V1', 'CTRL_BLACK', 1.5),
      w('w_vfd_w', 'vfd1', 'W', 'm1', 'W1', 'CTRL_BLACK', 1.5),
    ],
  }
}

export function buildStandardElectricalLabNetlist(
  labId: StandardElectricalLabId,
): StandardLabCircuitTemplate {
  switch (labId) {
    case 'E-01':
      return buildE01()
    case 'E-02':
      return buildE02()
    case 'E-03':
      return buildE03()
    case 'E-04':
      return buildE04()
    case 'E-05':
      return buildE05()
    case 'E-06':
      return buildE06()
    case 'E-07':
      return buildE07()
    case 'E-08':
      return buildE08()
  }
}
