import { describe, expect, it } from 'vitest'
import {
  canonicalizePlcAddress,
  deriveCabinetIoMappings,
  detectIoMappingConflicts,
  exportIoMappingsToCsv,
  exportIoMappingsToMarkdown,
  generateDefaultIoTemplate,
  parsePlcAddress,
  resolveDriverIoProfile,
  resolvePlcAddressBitSlot,
  validatePlcAddressForPort,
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
  })
})
