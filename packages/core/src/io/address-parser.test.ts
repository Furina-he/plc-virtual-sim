import { describe, expect, it } from 'vitest'
import {
  detectIoMappingConflicts,
  generateDefaultIoTemplate,
  parsePlcAddress,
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

  it('strictly enforces Mitsubishi FX octal X/Y addressing and rejects digits 8/9', () => {
    for (const valid of ['X000', 'X007', 'X010', 'Y000', 'Y007', 'Y020', 'M100', 'D100']) {
      const res = parsePlcAddress('MITSUBISHI', valid)
      expect(res.ok).toBe(true)
    }

    const x010 = parsePlcAddress('MITSUBISHI', 'X010')
    expect(x010.ok).toBe(true)
    if (x010.ok) {
      expect(x010.address.flatBitOffset).toBe(8)
    }

    for (const invalidOctal of ['X008', 'X009', 'X080', 'Y018', 'Y019']) {
      const res = parsePlcAddress('MITSUBISHI', invalidOctal)
      expect(res.ok).toBe(false)
      if (!res.ok) {
        expect(res.code).toBe('invalid_octal_address')
        expect(res.suggestion).toBeDefined()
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

    const mitsuSim = generateDefaultIoTemplate('MITSUBISHI', 'SIMULATOR', ports)
    expect(mitsuSim[7]?.plcAddress).toBe('X007')
    expect(mitsuSim[8]?.plcAddress).toBe('X010') // octal wrap!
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

  it('warns on onboard I0.0 / X000 when targeting a physical PLC and detects binding conflicts', () => {
    const warnSiemens = parsePlcAddress('SIEMENS', 'I0.0', { targetProfile: 'PHYSICAL_PLC' })
    expect(warnSiemens.ok).toBe(true)
    if (warnSiemens.ok) {
      expect(warnSiemens.address.warnings.some((w) => w.code === 'physical_onboard_input_overwrite_risk')).toBe(true)
    }

    const conflicts = detectIoMappingConflicts([
      { portId: 'motor_fwd', kind: 'DO', plcAddress: 'Q0.0' },
      { portId: 'motor_rev', kind: 'DO', plcAddress: 'q0.0' },
    ])
    expect(conflicts).toHaveLength(1)
    expect(conflicts[0]?.kind).toBe('duplicate_output_binding')
  })
})
