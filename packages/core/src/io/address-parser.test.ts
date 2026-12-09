import { describe, expect, it } from 'vitest'
import {
  assignDynamicIoSlots,
  canonicalizePlcAddress,
  deriveCabinetIoMappings,
  detectIoMappingConflicts,
  exportIoMappingsToCsv,
  exportIoMappingsToMarkdown,
  generateDefaultIoTemplate,
  generateDefaultModbusHmiAddress,
  MODBUS_BRAND_PRESETS,
  parsePlcAddress,
  resolveDriverIoProfile,
  resolvePlcAddressBitSlot,
  validatePlcAddressForPort,
  type ModbusBrandPreset,
} from './address-parser'

describe('Cross-brand PLC address parser & templates', () => {
  it('validates Siemens bit and word addresses and flags odd word offsets', () => {
    const i00 = parsePlcAddress('SIEMENS', 'I0.0')
    expect(i00.ok).toBe(true)
    if (i00.ok) {
      expect(i00.address.canonical).toBe('I0.0')
      expect(i00.address.flatBitOffset).toBe(0)
    }

    const i157 = parsePlcAddress('SIEMENS', '%I15.7')
    expect(i157.ok).toBe(true)
    if (i157.ok) {
      expect(i157.address.canonical).toBe('I15.7')
      expect(i157.address.flatBitOffset).toBe(15 * 8 + 7)
    }

    const iw64 = parsePlcAddress('SIEMENS', 'IW64')
    expect(iw64.ok).toBe(true)
    if (iw64.ok) {
      expect(iw64.address.warnings).toHaveLength(0)
    }

    const iw63 = parsePlcAddress('SIEMENS', 'IW63')
    expect(iw63.ok).toBe(true)
    if (iw63.ok) {
      expect(iw63.address.warnings.some((w) => w.code === 'odd_word_byte_address')).toBe(true)
    }

    const dbw0 = parsePlcAddress('SIEMENS', 'DB1.DBW0')
    expect(dbw0.ok).toBe(true)
  })

  it('strictly rejects invalid Siemens bit indices >= 8 (e.g., I0.8, Q2.9)', () => {
    for (const bad of ['I0.8', 'Q0.8', 'M3.9', 'DB1.DBX0.8']) {
      const res = parsePlcAddress('SIEMENS', bad)
      expect(res.ok).toBe(false)
      if (!res.ok) {
        expect(res.code).toBe('invalid_bit_index')
      }
    }
  })

  it('strictly enforces Mitsubishi FX octal X/Y addressing and computes exact octal suggestions', () => {
    for (const valid of ['X000', 'X007', 'X010', 'Y000', 'Y007', 'Y020', 'M100', 'D100']) {
      const res = parsePlcAddress('MITSUBISHI', valid)
      expect(res.ok).toBe(true)
    }

    const x010 = parsePlcAddress('MITSUBISHI', 'X010')
    expect(x010.ok).toBe(true)
    if (x010.ok) {
      expect(x010.address.flatBitOffset).toBe(8)
    }

    const expectedSuggestions: readonly [string, string][] = [
      ['X008', 'X010'],
      ['X009', 'X010'],
      ['Y018', 'Y020'],
      ['Y019', 'Y020'],
      ['X078', 'X100'],
      ['X080', 'X100'],
      ['X180', 'X200'],
      ['X778', 'X1000'],
    ]

    for (const [invalidOctal, expectedSuggestion] of expectedSuggestions) {
      const res = parsePlcAddress('MITSUBISHI', invalidOctal)
      expect(res.ok).toBe(false)
      if (!res.ok) {
        expect(res.code).toBe('invalid_octal_address')
        expect(res.suggestion).toBe(expectedSuggestion)
      }
    }
  })

  it('generates simulator vs physical-PLC offset templates preventing onboard input overwrite', () => {
    const ports = Array.from({ length: 10 }, (_, i) => ({
      portId: `s${i}`,
      kind: 'DI' as const,
      upiChannel: i,
    })).concat([
      { portId: 'km1', kind: 'DO' as const, upiChannel: 0 },
      { portId: 'temp', kind: 'AI' as const, upiChannel: 0 },
      { portId: 'freq', kind: 'AO' as const, upiChannel: 0 },
    ])

    const siemensSim = generateDefaultIoTemplate('SIEMENS', 'SIMULATOR', ports)
    expect(siemensSim[0]?.plcAddress).toBe('I0.0')
    expect(siemensSim[8]?.plcAddress).toBe('I1.0')
    expect(siemensSim[10]?.plcAddress).toBe('Q0.0')
    expect(siemensSim[11]?.plcAddress).toBe('IW64')
    expect(siemensSim[12]?.plcAddress).toBe('QW80')

    const siemensPhys = generateDefaultIoTemplate('SIEMENS', 'PHYSICAL_PLC', ports)
    expect(siemensPhys[0]?.plcAddress).toBe('I10.0')
    expect(siemensPhys[8]?.plcAddress).toBe('I11.0')
    expect(siemensPhys[10]?.plcAddress).toBe('Q0.0')
    // Must avoid S7-1200 onboard IW64/IW66 analog inputs
    expect(siemensPhys[11]?.plcAddress).toBe('IW96')
    expect(siemensPhys[12]?.plcAddress).toBe('QW80')

    const mitsuSim = generateDefaultIoTemplate('MITSUBISHI', 'SIMULATOR', ports)
    expect(mitsuSim[7]?.plcAddress).toBe('X007')
    expect(mitsuSim[8]?.plcAddress).toBe('X010')
    expect(mitsuSim[10]?.plcAddress).toBe('Y000')
    expect(mitsuSim[11]?.plcAddress).toBe('D100')
    expect(mitsuSim[12]?.plcAddress).toBe('D200')

    const mitsuPhys = generateDefaultIoTemplate('MITSUBISHI', 'PHYSICAL_PLC', ports)
    expect(mitsuPhys[0]?.plcAddress).toBe('M100')
    expect(mitsuPhys[8]?.plcAddress).toBe('M108')
    expect(mitsuPhys[10]?.plcAddress).toBe('Y000')

    const mitsuPhysExt = generateDefaultIoTemplate('MITSUBISHI', 'PHYSICAL_PLC', ports, {
      mitsubishiPhysicalInputArea: 'X_EXT',
    })
    expect(mitsuPhysExt[0]?.plcAddress).toBe('X100')
    expect(mitsuPhysExt[8]?.plcAddress).toBe('X110')
  })

  it('warns on onboard I0.0 / X000 on physical PLC and detects equivalent-notation conflicts', () => {
    const warnSiemens = parsePlcAddress('SIEMENS', 'I0.0', { targetProfile: 'PHYSICAL_PLC' })
    expect(warnSiemens.ok).toBe(true)
    if (warnSiemens.ok) {
      expect(
        warnSiemens.address.warnings.some(
          (w) => w.code === 'physical_onboard_input_overwrite_risk',
        ),
      ).toBe(true)
    }

    const siemensConflicts = detectIoMappingConflicts(
      [
        { portId: 'motor_fwd', kind: 'DO', plcAddress: 'Q0.0' },
        { portId: 'motor_rev', kind: 'DO', plcAddress: '%q0.0' },
      ],
      'SIEMENS',
    )
    expect(siemensConflicts).toHaveLength(1)
    expect(siemensConflicts[0]?.plcAddress).toBe('Q0.0')
    expect(siemensConflicts[0]?.kind).toBe('duplicate_output_binding')

    const mitsuConflicts = detectIoMappingConflicts(
      [
        { portId: 'sensor_a', kind: 'DI', plcAddress: 'X0' },
        { portId: 'sensor_b', kind: 'DI', plcAddress: 'X000' },
      ],
      'MITSUBISHI',
    )
    expect(mitsuConflicts).toHaveLength(1)
    expect(mitsuConflicts[0]?.plcAddress).toBe('X000')
    expect(mitsuConflicts[0]?.kind).toBe('duplicate_input_binding')
  })

  it('warns on Siemens physical PLC onboard IW64/IW66, derives cabinet read-only mappings, and exports CSV/Markdown', () => {
    const warnIw64 = parsePlcAddress('SIEMENS', 'IW64', { targetProfile: 'PHYSICAL_PLC' })
    expect(warnIw64.ok).toBe(true)
    if (warnIw64.ok) {
      expect(
        warnIw64.address.warnings.some((w) => w.code === 'physical_onboard_input_overwrite_risk'),
      ).toBe(true)
    }

    const okIw96 = parsePlcAddress('SIEMENS', 'IW96', { targetProfile: 'PHYSICAL_PLC' })
    expect(okIw96.ok).toBe(true)
    if (okIw96.ok) {
      expect(okIw96.address.warnings).toHaveLength(0)
    }

    expect(resolveDriverIoProfile('SIEMENS_S7_TCP')).toMatchObject({
      brand: 'SIEMENS',
      targetProfile: 'PHYSICAL_PLC',
      isPhysicalPlc: true,
    })
    expect(resolveDriverIoProfile('MITSUBISHI_MC_TCP')).toMatchObject({
      brand: 'MITSUBISHI',
      targetProfile: 'PHYSICAL_PLC',
      isPhysicalPlc: true,
    })

    const q25 = parsePlcAddress('SIEMENS', 'Q2.5')
    expect(q25.ok && resolvePlcAddressBitSlot(q25.address)).toBe(2 * 8 + 5)

    const derived = deriveCabinetIoMappings({
      brand: 'SIEMENS',
      components: [
        { id: 'plc1', catalogId: 'plc-s7-1200', designator: 'PLC1' },
        { id: 'sb1', catalogId: 'push-button-sb', designator: 'SB1' },
        { id: 'km1', catalogId: 'contactor-ac', designator: 'KM1' },
      ],
      wires: [
        { id: 'w1', fromComponentId: 'sb1', fromTerminalId: '3', toComponentId: 'plc1', toTerminalId: 'I0.0' },
        { id: 'w2', fromComponentId: 'plc1', fromTerminalId: 'Q0.0', toComponentId: 'km1', toTerminalId: 'A1' },
      ],
    })
    expect(derived).toHaveLength(2)
    expect(derived.map((r) => [r.direction, r.plcAddress])).toEqual([
      ['DI', 'I0.0'],
      ['DO', 'Q0.0'],
    ])

    const csv = exportIoMappingsToCsv(derived)
    expect(csv).toContain('PortID,SignalLabel,Direction,PlcAddress')
    expect(csv).toContain('I0.0')
    const md = exportIoMappingsToMarkdown(derived, {
      sceneId: 'A-06',
      title: '四节传送带控制实训',
      brand: 'SIEMENS',
    })
    expect(md).toContain('# A-06 四节传送带控制实训')
    expect(md).toContain('`Q0.0`')
  })

  it('R7 P1-1 / P2-4: validates port direction/type compatibility and canonicalizes equivalent addresses', () => {
    // Rejects analog word address on digital input (A-09 E-stop SB0 regression)
    const iwOnDi = validatePlcAddressForPort('SIEMENS', 'DI', 'IW64')
    expect(iwOnDi.ok).toBe(false)
    if (!iwOnDi.ok) {
      expect(iwOnDi.code).toBe('incompatible_data_type')
    }

    // Rejects output bit on DI and input bit on DO
    const qOnDi = validatePlcAddressForPort('SIEMENS', 'DI', 'Q0.0')
    expect(qOnDi.ok).toBe(false)
    if (!qOnDi.ok) expect(qOnDi.code).toBe('incompatible_direction')

    const iOnDo = validatePlcAddressForPort('SIEMENS', 'DO', 'I0.0')
    expect(iOnDo.ok).toBe(false)
    if (!iOnDo.ok) expect(iOnDo.code).toBe('incompatible_direction')

    // Rejects bit address on AI/AO and wrong analog direction
    const bitOnAi = validatePlcAddressForPort('SIEMENS', 'AI', 'I0.0')
    expect(bitOnAi.ok).toBe(false)
    if (!bitOnAi.ok) expect(bitOnAi.code).toBe('incompatible_data_type')

    const qwOnAi = validatePlcAddressForPort('SIEMENS', 'AI', 'QW80')
    expect(qwOnAi.ok).toBe(false)
    if (!qwOnAi.ok) expect(qwOnAi.code).toBe('incompatible_direction')

    const iwOnAo = validatePlcAddressForPort('SIEMENS', 'AO', 'IW64')
    expect(iwOnAo.ok).toBe(false)
    if (!iwOnAo.ok) expect(iwOnAo.code).toBe('incompatible_direction')

    // Accepts %I0.0 as canonical I0.0 and valid analog/memory bindings
    const pctI00 = validatePlcAddressForPort('SIEMENS', 'DI', '%I0.0')
    expect(pctI00.ok).toBe(true)
    if (pctI00.ok) {
      expect(pctI00.address.canonical).toBe('I0.0')
      expect(pctI00.slot).toBe(0)
    }
    expect(validatePlcAddressForPort('SIEMENS', 'DI', 'M0.0').ok).toBe(true)
    expect(validatePlcAddressForPort('SIEMENS', 'DO', 'M0.1').ok).toBe(true)
    expect(validatePlcAddressForPort('SIEMENS', 'AI', 'IW64').ok).toBe(true)
    expect(validatePlcAddressForPort('SIEMENS', 'AO', 'QW80').ok).toBe(true)

    // Mitsubishi direction & data-type checks
    expect(validatePlcAddressForPort('MITSUBISHI', 'DI', 'D100').ok).toBe(false)
    expect(validatePlcAddressForPort('MITSUBISHI', 'DI', 'Y000').ok).toBe(false)
    expect(validatePlcAddressForPort('MITSUBISHI', 'DO', 'X000').ok).toBe(false)
    expect(validatePlcAddressForPort('MITSUBISHI', 'DI', 'X0').ok).toBe(true)
    expect(validatePlcAddressForPort('MITSUBISHI', 'AI', 'D100').ok).toBe(true)
    expect(validatePlcAddressForPort('MITSUBISHI', 'AO', 'D200').ok).toBe(true)

    // Canonicalizer normalizes equivalent notations cleanly
    expect(canonicalizePlcAddress('SIEMENS', ' %i0.0 ')).toBe('I0.0')
    expect(canonicalizePlcAddress('MITSUBISHI', 'x0')).toBe('X000')
    expect(canonicalizePlcAddress('MODBUS', 'coil12')).toBe('C12')
    expect(canonicalizePlcAddress('MODBUS', '40001')).toBe('HR0')
  })

  it('parses Generic Modbus TCP symbolic & Modicon addresses, enforces direction rules, and builds all 8 brand presets', () => {
    const c0 = parsePlcAddress('MODBUS', 'C0')
    expect(c0.ok).toBe(true)
    if (c0.ok) {
      expect(c0.address.canonical).toBe('C0')
      expect(c0.address.area).toBe('C')
      expect(c0.address.dataType).toBe('BIT')
      expect(c0.address.byteOrIndex).toBe(0)
    }

    const coil100 = parsePlcAddress('MODBUS', 'COIL100')
    expect(coil100.ok).toBe(true)
    if (coil100.ok) {
      expect(coil100.address.canonical).toBe('C100')
    }

    // Modicon 5-digit & 6-digit conversions (1-based -> 0-based canonical)
    const m00001 = parsePlcAddress('MODBUS', '00001')
    expect(m00001.ok && m00001.address.canonical).toBe('C0')
    const m10005 = parsePlcAddress('MODBUS', '10005')
    expect(m10005.ok && m10005.address.canonical).toBe('DI4')
    const m30010 = parsePlcAddress('MODBUS', '30010')
    expect(m30010.ok && m30010.address.canonical).toBe('IR9')
    const m40101 = parsePlcAddress('MODBUS', '40101')
    expect(m40101.ok && m40101.address.canonical).toBe('HR100')
    const m400001 = parsePlcAddress('MODBUS', '400001')
    expect(m400001.ok && m400001.address.canonical).toBe('HR0')

    // Invalid syntax
    const bad = parsePlcAddress('MODBUS', 'Q0.0')
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.code).toBe('invalid_modbus_address')

    // Direction & data-type rules: DI / IR are read-only so cannot be sensor inputs (DI/AI)
    const diOnDi = validatePlcAddressForPort('MODBUS', 'DI', 'DI0')
    expect(diOnDi.ok).toBe(false)
    if (!diOnDi.ok) expect(diOnDi.code).toBe('incompatible_direction')

    const irOnAi = validatePlcAddressForPort('MODBUS', 'AI', 'IR0')
    expect(irOnAi.ok).toBe(false)
    if (!irOnAi.ok) expect(irOnAi.code).toBe('incompatible_direction')

    // Valid Modbus bindings for all 4 directions
    expect(validatePlcAddressForPort('MODBUS', 'DI', 'C0').ok).toBe(true)
    expect(validatePlcAddressForPort('MODBUS', 'DO', 'C100').ok).toBe(true)
    expect(validatePlcAddressForPort('MODBUS', 'DO', 'DI0').ok).toBe(true)
    expect(validatePlcAddressForPort('MODBUS', 'AI', 'HR0').ok).toBe(true)
    expect(validatePlcAddressForPort('MODBUS', 'AO', 'HR100').ok).toBe(true)
    expect(validatePlcAddressForPort('MODBUS', 'AO', 'IR0').ok).toBe(true)

    // Profile resolution for GENERIC_MODBUS_TCP
    const mbProf = resolveDriverIoProfile('GENERIC_MODBUS_TCP')
    expect(mbProf.brand).toBe('MODBUS')
    expect(mbProf.targetProfile).toBe('PHYSICAL_PLC')

    // All 8 brand presets generate valid non-overlapping templates & HMI addresses
    const ports = [
      { portId: 'di0', kind: 'DI' as const, upiChannel: 0 },
      { portId: 'do0', kind: 'DO' as const, upiChannel: 0 },
      { portId: 'ai0', kind: 'AI' as const, upiChannel: 0 },
      { portId: 'ao0', kind: 'AO' as const, upiChannel: 0 },
    ]
    const presetIds = Object.keys(MODBUS_BRAND_PRESETS) as ModbusBrandPreset[]
    expect(presetIds).toHaveLength(8)
    for (const presetId of presetIds) {
      const tpl = generateDefaultIoTemplate('MODBUS', 'PHYSICAL_PLC', ports, {
        modbusPreset: presetId,
      })
      expect(tpl).toHaveLength(4)
      for (let i = 0; i < tpl.length; i++) {
        const res = validatePlcAddressForPort('MODBUS', ports[i]!.kind, tpl[i]!.plcAddress)
        expect(res.ok, `${presetId} generated invalid ${tpl[i]!.plcAddress}`).toBe(true)
      }
      const hmiAddr = generateDefaultModbusHmiAddress(0, presetId)
      expect(parsePlcAddress('MODBUS', hmiAddr).ok).toBe(true)
    }
  })

  it('assigns collision-free dynamic UPI slots for extended Siemens/Mitsubishi/Modbus addresses without drifting standard static slots', () => {
    // 1. Siemens: standard I0.0/Q0.0 keep static slots while M200.0, DB1.DBX0.0, I20.0 get unique dynamic slots
    const siemensAssigned = assignDynamicIoSlots('SIEMENS', [
      { portId: 'p_i0', direction: 'DI', plcAddress: 'I0.0' },
      { portId: 'p_m200', direction: 'DI', plcAddress: 'M200.0' },
      { portId: 'p_db1', direction: 'DI', plcAddress: 'DB1.DBX0.0' },
      { portId: 'p_db1_dup', direction: 'DI', plcAddress: 'DB1.DBX0.0' },
      { portId: 'p_db2', direction: 'DI', plcAddress: 'DB2.DBX0.0' },
      { portId: 'p_i20', direction: 'DI', plcAddress: 'I20.0' },
      { portId: 'p_ai_std', direction: 'AI', plcAddress: 'IW64' },
      { portId: 'p_ai_ext', direction: 'AI', plcAddress: 'DB10.DBW40' },
    ])

    const byId = new Map(siemensAssigned.map((r) => [r.portId, r]))
    expect(byId.get('p_i0')?.slotIndex).toBe(0)
    expect(byId.get('p_ai_std')?.slotIndex).toBe(0)
    expect(byId.get('p_m200')?.valid).toBe(true)
    expect(byId.get('p_db1')?.valid).toBe(true)
    expect(byId.get('p_db2')?.valid).toBe(true)
    expect(byId.get('p_i20')?.valid).toBe(true)
    expect(byId.get('p_ai_ext')?.valid).toBe(true)
    // Identical canonical address in same direction shares the same dynamic slot
    expect(byId.get('p_db1')?.slotIndex).toBe(byId.get('p_db1_dup')?.slotIndex)
    // Distinct extended addresses MUST NOT collide with each other or with static I0.0
    const distinctDiSlots = new Set([
      byId.get('p_i0')?.slotIndex,
      byId.get('p_m200')?.slotIndex,
      byId.get('p_db1')?.slotIndex,
      byId.get('p_db2')?.slotIndex,
      byId.get('p_i20')?.slotIndex,
    ])
    expect(distinctDiSlots.size).toBe(5)
    expect(byId.get('p_ai_ext')?.slotIndex).not.toBe(0)

    // 2. Modbus high-offset preset addresses (e.g., Inovance C8192 / HR4096) pack cleanly into 0..255 & 0..63
    const modbusAssigned = assignDynamicIoSlots('MODBUS', [
      { portId: 'mb_di0', direction: 'DI', plcAddress: 'C8192' },
      { portId: 'mb_di1', direction: 'DI', plcAddress: 'C8193' },
      { portId: 'mb_do0', direction: 'DO', plcAddress: 'C8292' },
      { portId: 'mb_ai0', direction: 'AI', plcAddress: 'HR4096' },
      { portId: 'mb_ao0', direction: 'AO', plcAddress: 'HR4196' },
    ])
    for (const r of modbusAssigned) {
      expect(r.valid).toBe(true)
      expect(r.slotIndex).not.toBeNull()
      expect(r.slotIndex!).toBeGreaterThanOrEqual(0)
    }
    expect(modbusAssigned[0]?.slotIndex).not.toBe(modbusAssigned[1]?.slotIndex)
  })

  it('prevents extended addresses like DB1.DBX0.0 from stealing vacated static slot 0 and enforces Modbus 1-based rules without Modicon double-shift', () => {
    // P1-4: Rebinding Q0.0 -> DB1.DBX0.0 MUST allocate from top (e.g. 255), NEVER slot 0!
    const rebound = assignDynamicIoSlots(
      'SIEMENS',
      [
        { portId: 'm1', direction: 'DO', plcAddress: 'DB1.DBX0.0' },
        { portId: 'm2', direction: 'DO', plcAddress: 'Q0.1' },
      ],
      {
        reservedStaticSlots: { do: new Set([0, 1]) },
      },
    )
    const m1 = rebound.find((r) => r.portId === 'm1')
    const m2 = rebound.find((r) => r.portId === 'm2')
    expect(m1?.valid).toBe(true)
    expect(m1?.slotIndex).not.toBe(0)
    expect(m1?.slotIndex).toBe(255)
    expect(m2?.slotIndex).toBe(1)

    // P1-5: Modbus 1-based rejects C0/DI0/HR0/IR0, maps C1 & 00001 both to wire 0 (canonical C1),
    // and maps Modicon 40002 -> canonical HR2 (wire 1) with zero double-shift on re-parse!
    expect(parsePlcAddress('MODBUS', 'C0', { modbusZeroBased: false }).ok).toBe(false)
    expect(parsePlcAddress('MODBUS', 'HR0', { modbusZeroBased: false }).ok).toBe(false)

    const c1 = parsePlcAddress('MODBUS', 'C1', { modbusZeroBased: false })
    expect(c1.ok).toBe(true)
    if (c1.ok) {
      expect(c1.address.canonical).toBe('C1')
      expect(c1.address.byteOrIndex).toBe(0)
    }

    const m40002OneBased = parsePlcAddress('MODBUS', '40002', { modbusZeroBased: false })
    expect(m40002OneBased.ok).toBe(true)
    if (m40002OneBased.ok) {
      expect(m40002OneBased.address.canonical).toBe('HR2')
      expect(m40002OneBased.address.byteOrIndex).toBe(1)
      // Re-parsing canonical HR2 in 1-based mode must stay wire offset 1 (no double-shift!)
      const reparsed = parsePlcAddress('MODBUS', m40002OneBased.address.canonical, {
        modbusZeroBased: false,
      })
      expect(reparsed.ok && reparsed.address.byteOrIndex).toBe(1)
    }

    // Wire-level duplicate detection in 1-based mode catches C1 + 00001 targeting the same coil
    const oneBasedConflicts = detectIoMappingConflicts(
      [
        { portId: 'estop', kind: 'DI', plcAddress: 'C1' },
        { portId: 'fault', kind: 'DI', plcAddress: '00001' },
      ],
      'MODBUS',
      { modbusZeroBased: false },
    )
    expect(oneBasedConflicts).toHaveLength(1)
    expect(oneBasedConflicts[0]?.plcAddress).toBe('C1')

    // Default template under 1-based mode shifts base indices by +1
    const oneBasedTpl = generateDefaultIoTemplate(
      'MODBUS',
      'PHYSICAL_PLC',
      [
        { portId: 'di0', kind: 'DI', upiChannel: 0 },
        { portId: 'do0', kind: 'DO', upiChannel: 0 },
        { portId: 'ai0', kind: 'AI', upiChannel: 0 },
        { portId: 'ao0', kind: 'AO', upiChannel: 0 },
      ],
      { modbusPreset: 'STANDARD', modbusZeroBased: false },
    )
    expect(oneBasedTpl.map((t) => t.plcAddress)).toEqual(['C1', 'C101', 'HR1', 'HR101'])
  })
})
