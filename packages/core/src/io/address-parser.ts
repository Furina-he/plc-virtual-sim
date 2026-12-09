/**
 * Cross-brand PLC address parser & simulator/physical-PLC template generator.
 * Single source of truth for Siemens S7 bit/byte/word addressing and Mitsubishi FX
 * octal X/Y + decimal M/D addressing (docs/specs/feature-plc-hmi-and-scenes.md F-402).
 */

import type { ModbusBrandPreset } from '../model/index'

export type PlcBrand = 'SIEMENS' | 'MITSUBISHI' | 'MODBUS'
export type PlcTargetProfile = 'SIMULATOR' | 'PHYSICAL_PLC'
export type SignalKind = 'DI' | 'DO' | 'AI' | 'AO' | 'HMI_REG'

export type PlcAddressErrorCode =
  | 'empty_address'
  | 'invalid_bit_index'
  | 'invalid_octal_address'
  | 'invalid_siemens_address'
  | 'invalid_mitsubishi_address'
  | 'invalid_modbus_address'

export interface PlcAddressWarning {
  readonly code: 'odd_word_byte_address' | 'physical_onboard_input_overwrite_risk'
  readonly message: string
}

export interface ParsedPlcAddress {
  readonly brand: PlcBrand
  readonly canonical: string
  readonly area: string
  readonly dataType: 'BIT' | 'WORD' | 'DWORD'
  readonly dbNumber?: number
  readonly byteOrIndex: number
  readonly bitIndex?: number
  readonly flatBitOffset?: number
  readonly warnings: readonly PlcAddressWarning[]
}

export type ParsePlcAddressResult =
  | { readonly ok: true; readonly address: ParsedPlcAddress }
  | {
      readonly ok: false
      readonly code: PlcAddressErrorCode
      readonly message: string
      readonly suggestion?: string
    }

const SIEMENS_BIT_RE = /^%?(I|Q|M)(\d+)\.(\d+)$/
const SIEMENS_WORD_RE = /^%?(IW|QW|MW)(\d+)$/
const SIEMENS_DB_RE = /^DB(\d+)\.DB(X|W|D)(\d+)(?:\.(\d+))?$/

const MITSUBISHI_XY_RAW_RE = /^(X|Y)(\d+)$/
const MITSUBISHI_XY_OCTAL_RE = /^(X|Y)([0-7]{1,3})$/
const MITSUBISHI_DEC_RE = /^(M|D)(\d+)$/

const MODBUS_SYMBOLIC_RE = /^(C|COIL|DI|HR|IR)(\d+)$/
const MODBUS_MODICON_RE = /^([0134])(\d{4,5})$/

export interface ModbusPresetDefinition {
  readonly id: ModbusBrandPreset
  readonly label: string
  readonly vendorHint: string
  readonly diCoilBase: number
  readonly doCoilBase: number
  readonly aiHrBase: number
  readonly aoHrBase: number
  readonly hmiHrBase: number
  readonly defaultZeroBased: boolean
}

export const MODBUS_BRAND_PRESETS: Readonly<Record<ModbusBrandPreset, ModbusPresetDefinition>> = {
  STANDARD: {
    id: 'STANDARD',
    label: '标准通用 Modbus TCP',
    vendorHint: '通用兜底：C0+ 传感器、C100+ 执行器、HR0+ 模拟量、HR200+ 触摸屏',
    diCoilBase: 0,
    doCoilBase: 100,
    aiHrBase: 0,
    aoHrBase: 100,
    hmiHrBase: 200,
    defaultZeroBased: true,
  },
  INOVANCE: {
    id: 'INOVANCE',
    label: '汇川（H3U / H5U / AM）',
    vendorHint: 'M0→C0、M100→C100、D0→HR0、D100→HR100、D200→HR200',
    diCoilBase: 0,
    doCoilBase: 100,
    aiHrBase: 0,
    aoHrBase: 100,
    hmiHrBase: 200,
    defaultZeroBased: true,
  },
  XINJE: {
    id: 'XINJE',
    label: '信捷（XD / XL / XDM）',
    vendorHint: 'M0→C0、M100→C100、D0→HR0、D100→HR100、D200→HR200',
    diCoilBase: 0,
    doCoilBase: 100,
    aiHrBase: 0,
    aoHrBase: 100,
    hmiHrBase: 200,
    defaultZeroBased: true,
  },
  DELTA: {
    id: 'DELTA',
    label: '台达（DVP / AS）',
    vendorHint: 'M0→C2048、Y0→C1280、D0→HR4096、D100→HR4196、D200→HR4296',
    diCoilBase: 2048,
    doCoilBase: 1280,
    aiHrBase: 4096,
    aoHrBase: 4196,
    hmiHrBase: 4296,
    defaultZeroBased: true,
  },
  SCHNEIDER: {
    id: 'SCHNEIDER',
    label: '施耐德（M200 / M241）',
    vendorHint: '%M0→C0、%M100→C100、%MW0→HR0、%MW100→HR100、%MW200→HR200',
    diCoilBase: 0,
    doCoilBase: 100,
    aiHrBase: 0,
    aoHrBase: 100,
    hmiHrBase: 200,
    defaultZeroBased: true,
  },
  CODESYS: {
    id: 'CODESYS',
    label: 'CODESYS 软 PLC',
    vendorHint: 'Coils C0+/C64+、Holding Registers HR0+/HR64+/HR128+',
    diCoilBase: 0,
    doCoilBase: 64,
    aiHrBase: 0,
    aoHrBase: 64,
    hmiHrBase: 128,
    defaultZeroBased: true,
  },
  SIEMENS_MB: {
    id: 'SIEMENS_MB',
    label: '西门子 MB_SERVER',
    vendorHint: 'MB_SERVER 共享 DB：C0+/C64+、HR0+/HR64+/HR128+',
    diCoilBase: 0,
    doCoilBase: 64,
    aiHrBase: 0,
    aoHrBase: 64,
    hmiHrBase: 128,
    defaultZeroBased: true,
  },
  MITSUBISHI_FX5U: {
    id: 'MITSUBISHI_FX5U',
    label: '三菱 FX5U Modbus',
    vendorHint: 'M0→C8192、Y0→C0、D100→HR100、D200→HR200、D300→HR300',
    diCoilBase: 8192,
    doCoilBase: 0,
    aiHrBase: 100,
    aoHrBase: 200,
    hmiHrBase: 300,
    defaultZeroBased: true,
  },
}

export function generateDefaultModbusHmiAddress(
  regIndex: number,
  preset: ModbusBrandPreset = 'STANDARD',
  modbusZeroBased = true,
): string {
  const def = MODBUS_BRAND_PRESETS[preset] ?? MODBUS_BRAND_PRESETS.STANDARD
  const baseShift = modbusZeroBased ? 0 : 1
  return `HR${def.hmiHrBase + baseShift + Math.max(0, Math.floor(regIndex))}`
}

function formatMitsubishiOctal(area: 'X' | 'Y', bitNumber: number): string {
  return `${area}${bitNumber.toString(8).padStart(3, '0')}`
}

function suggestNextValidOctal(area: 'X' | 'Y', digits: string): string {
  const chars = digits.split('')
  const badIdx = chars.findIndex((c) => c === '8' || c === '9')
  if (badIdx === -1) {
    const parsed = Number.parseInt(digits, 8)
    return formatMitsubishiOctal(area, Number.isNaN(parsed) ? 0 : parsed)
  }

  // Zero out from the first non-octal digit onward and ripple a base-8 carry leftward
  // (e.g. 008 -> 010, 019 -> 020, 078 -> 100, 080 -> 100, 180 -> 200).
  const prefix = chars.slice(0, badIdx).map((c) => Number.parseInt(c, 10))
  const tailZeros = chars.length - badIdx
  let carry = 1
  for (let i = prefix.length - 1; i >= 0 && carry > 0; i--) {
    const sum = (prefix[i] ?? 0) + carry
    if (sum >= 8) {
      prefix[i] = 0
      carry = 1
    } else {
      prefix[i] = sum
      carry = 0
    }
  }
  if (carry > 0) {
    prefix.unshift(1)
  }

  const octalDigits = (prefix.join('') + '0'.repeat(tailZeros)).replace(/^0+(?=\d)/, '')
  return `${area}${octalDigits.padStart(3, '0')}`
}

export interface PlcAddressParseOptions {
  readonly targetProfile?: PlcTargetProfile
  /**
   * Modbus addressing base (`true` = 0-based `C0/HR0`, `false` = 1-based `C1/HR1`).
   * Ignored for Siemens/Mitsubishi. Defaults to `true`.
   */
  readonly modbusZeroBased?: boolean
}

export function parsePlcAddress(
  brand: PlcBrand,
  rawInput: string,
  options?: PlcAddressParseOptions,
): ParsePlcAddressResult {
  const normalized = rawInput.trim().toUpperCase()
  if (!normalized) {
    return { ok: false, code: 'empty_address', message: 'PLC 地址不能为空' }
  }

  if (brand === 'SIEMENS') {
    const bitMatch = SIEMENS_BIT_RE.exec(normalized)
    if (bitMatch) {
      const area = bitMatch[1]!
      const byteOffset = Number.parseInt(bitMatch[2]!, 10)
      const bitIndex = Number.parseInt(bitMatch[3]!, 10)
      if (bitIndex > 7) {
        return {
          ok: false,
          code: 'invalid_bit_index',
          message: `西门子位地址 "${rawInput}" 的位号超出 0..7 范围`,
          suggestion: `${area}${byteOffset + 1}.0`,
        }
      }
      const warnings: PlcAddressWarning[] = []
      if (options?.targetProfile === 'PHYSICAL_PLC' && area === 'I' && byteOffset <= 1) {
        warnings.push({
          code: 'physical_onboard_input_overwrite_risk',
          message: '实体 S7 PLC 每个扫描周期初会覆盖板载 I0.0~I1.7，建议将虚拟输入偏移至 I10.0+',
        })
      }
      return {
        ok: true,
        address: {
          brand,
          canonical: `${area}${byteOffset}.${bitIndex}`,
          area,
          dataType: 'BIT',
          byteOrIndex: byteOffset,
          bitIndex,
          flatBitOffset: byteOffset * 8 + bitIndex,
          warnings,
        },
      }
    }

    const wordMatch = SIEMENS_WORD_RE.exec(normalized)
    if (wordMatch) {
      const area = wordMatch[1]!
      const byteOffset = Number.parseInt(wordMatch[2]!, 10)
      const warnings: PlcAddressWarning[] = []
      if (byteOffset % 2 !== 0) {
        warnings.push({
          code: 'odd_word_byte_address',
          message: `西门子字地址 "${area}${byteOffset}" 为奇数字节偏移，存在地址重叠与对齐风险，建议使用偶数偏移`,
        })
      }
      if (
        options?.targetProfile === 'PHYSICAL_PLC' &&
        area === 'IW' &&
        byteOffset >= 64 &&
        byteOffset <= 67
      ) {
        warnings.push({
          code: 'physical_onboard_input_overwrite_risk',
          message:
            '实体 S7-1200 CPU 板载模拟量输入默认占用 IW64/IW66，扫描周期初会被硬件覆盖，建议将虚拟模拟量输入偏移至 IW96+',
        })
      }
      return {
        ok: true,
        address: {
          brand,
          canonical: `${area}${byteOffset}`,
          area,
          dataType: 'WORD',
          byteOrIndex: byteOffset,
          warnings,
        },
      }
    }

    const dbMatch = SIEMENS_DB_RE.exec(normalized)
    if (dbMatch) {
      const dbNumber = Number.parseInt(dbMatch[1]!, 10)
      const kind = dbMatch[2]!
      const byteOffset = Number.parseInt(dbMatch[3]!, 10)
      const bitStr = dbMatch[4]
      if (kind === 'X') {
        if (bitStr === undefined) {
          return {
            ok: false,
            code: 'invalid_siemens_address',
            message: `DB 位地址 "${rawInput}" 缺少位号（示例：DB1.DBX0.0）`,
          }
        }
        const bitIndex = Number.parseInt(bitStr, 10)
        if (bitIndex > 7) {
          return {
            ok: false,
            code: 'invalid_bit_index',
            message: `DB 位地址 "${rawInput}" 的位号超出 0..7 范围`,
            suggestion: `DB${dbNumber}.DBX${byteOffset + 1}.0`,
          }
        }
        return {
          ok: true,
          address: {
            brand,
            canonical: `DB${dbNumber}.DBX${byteOffset}.${bitIndex}`,
            area: 'DBX',
            dataType: 'BIT',
            dbNumber,
            byteOrIndex: byteOffset,
            bitIndex,
            flatBitOffset: byteOffset * 8 + bitIndex,
            warnings: [],
          },
        }
      }
      if (bitStr !== undefined) {
        return {
          ok: false,
          code: 'invalid_siemens_address',
          message: `字/双字 DB 地址 "${rawInput}" 不应包含位号`,
        }
      }
      const warnings: PlcAddressWarning[] = []
      if (kind === 'W' && byteOffset % 2 !== 0) {
        warnings.push({
          code: 'odd_word_byte_address',
          message: `西门子 DB 字地址 "DB${dbNumber}.DBW${byteOffset}" 为奇数字节偏移，建议使用偶数偏移`,
        })
      }
      return {
        ok: true,
        address: {
          brand,
          canonical: `DB${dbNumber}.DB${kind}${byteOffset}`,
          area: `DB${kind}`,
          dataType: kind === 'W' ? 'WORD' : 'DWORD',
          dbNumber,
          byteOrIndex: byteOffset,
          warnings,
        },
      }
    }

    return {
      ok: false,
      code: 'invalid_siemens_address',
      message: `非法的西门子地址 "${rawInput}"（支持 I/Q/M 位、IW/QW/MW 字或 DB 块地址）`,
    }
  }

  if (brand === 'MODBUS') {
    const zeroBased = options?.modbusZeroBased ?? true
    const symMatch = MODBUS_SYMBOLIC_RE.exec(normalized)
    if (symMatch) {
      const rawArea = symMatch[1]!
      const area = rawArea === 'COIL' ? 'C' : rawArea
      const rawIndex = Number.parseInt(symMatch[2]!, 10)
      if (!zeroBased) {
        if (!Number.isFinite(rawIndex) || rawIndex < 1 || rawIndex > 65536) {
          return {
            ok: false,
            code: 'invalid_modbus_address',
            message: `Modbus「1 起步」模式下地址 "${rawInput}" 无效（序号须为 1..65536，如 ${area}1 对应协议地址 0）`,
            suggestion: `${area}1`,
          }
        }
      } else if (!Number.isFinite(rawIndex) || rawIndex < 0 || rawIndex > 65535) {
        return {
          ok: false,
          code: 'invalid_modbus_address',
          message: `Modbus 地址 "${rawInput}" 超出 0..65535 协议范围`,
        }
      }
      const wireOffset = zeroBased ? rawIndex : rawIndex - 1
      const isBit = area === 'C' || area === 'DI'
      return {
        ok: true,
        address: {
          brand,
          canonical: `${area}${rawIndex}`,
          area,
          dataType: isBit ? 'BIT' : 'WORD',
          byteOrIndex: wireOffset,
          flatBitOffset: isBit ? wireOffset : undefined,
          warnings: [],
        },
      }
    }

    const modiconMatch = MODBUS_MODICON_RE.exec(normalized)
    if (modiconMatch) {
      const prefix = modiconMatch[1]!
      const oneBased = Number.parseInt(modiconMatch[2]!, 10)
      if (!Number.isFinite(oneBased) || oneBased < 1 || oneBased > 65536) {
        return {
          ok: false,
          code: 'invalid_modbus_address',
          message: `Modicon 地址 "${rawInput}" 序号须在 0001..65536 之间`,
        }
      }
      const wireOffset = oneBased - 1
      const displayIndex = zeroBased ? wireOffset : oneBased
      const area =
        prefix === '0' ? 'C' : prefix === '1' ? 'DI' : prefix === '3' ? 'IR' : 'HR'
      const isBit = area === 'C' || area === 'DI'
      return {
        ok: true,
        address: {
          brand,
          canonical: `${area}${displayIndex}`,
          area,
          dataType: isBit ? 'BIT' : 'WORD',
          byteOrIndex: wireOffset,
          flatBitOffset: isBit ? wireOffset : undefined,
          warnings: [],
        },
      }
    }

    return {
      ok: false,
      code: 'invalid_modbus_address',
      message: zeroBased
        ? `非法的通用 Modbus 地址 "${rawInput}"（支持线圈 C0 / 00001、离散输入 DI0 / 10001、保持寄存器 HR0 / 40001、输入寄存器 IR0 / 30001）`
        : `非法的通用 Modbus（1 起步）地址 "${rawInput}"（支持线圈 C1 / 00001、离散输入 DI1 / 10001、保持寄存器 HR1 / 40001、输入寄存器 IR1 / 30001）`,
    }
  }

  // MITSUBISHI FX addressing
  const xyRaw = MITSUBISHI_XY_RAW_RE.exec(normalized)
  if (xyRaw) {
    const area = xyRaw[1] as 'X' | 'Y'
    const digits = xyRaw[2]!
    const octalMatch = MITSUBISHI_XY_OCTAL_RE.exec(normalized)
    if (!octalMatch) {
      const suggestion = suggestNextValidOctal(area, digits)
      return {
        ok: false,
        code: 'invalid_octal_address',
        message: `三菱 X/Y 采用纯八进制编址（仅允许 0..7，逢八进一），"${rawInput}" 非法，请改为 ${suggestion}`,
        suggestion,
      }
    }
    const bitNumber = Number.parseInt(octalMatch[2]!, 8)
    const warnings: PlcAddressWarning[] = []
    if (options?.targetProfile === 'PHYSICAL_PLC' && area === 'X' && bitNumber < 16) {
      warnings.push({
        code: 'physical_onboard_input_overwrite_risk',
        message: '实体三菱 FX PLC 扫描周期初会覆盖物理输入 X000~X017，建议虚拟输入改用 M100+ 或未插扩展高地址 X100+',
      })
    }
    return {
      ok: true,
      address: {
        brand,
        canonical: formatMitsubishiOctal(area, bitNumber),
        area,
        dataType: 'BIT',
        byteOrIndex: bitNumber,
        flatBitOffset: bitNumber,
        warnings,
      },
    }
  }

  const decMatch = MITSUBISHI_DEC_RE.exec(normalized)
  if (decMatch) {
    const area = decMatch[1] as 'M' | 'D'
    const index = Number.parseInt(decMatch[2]!, 10)
    return {
      ok: true,
      address: {
        brand,
        canonical: `${area}${index}`,
        area,
        dataType: area === 'M' ? 'BIT' : 'WORD',
        byteOrIndex: index,
        flatBitOffset: area === 'M' ? index : undefined,
        warnings: [],
      },
    }
  }

  return {
    ok: false,
    code: 'invalid_mitsubishi_address',
    message: `非法的三菱 FX 地址 "${rawInput}"（支持八进制 X/Y 及十进制 M/D）`,
  }
}

export interface PortTemplateInput {
  readonly portId: string
  readonly kind: Exclude<SignalKind, 'HMI_REG'>
  readonly upiChannel: number
}

export interface GeneratedIoMapping {
  readonly portId: string
  readonly kind: Exclude<SignalKind, 'HMI_REG'>
  readonly upiChannel: number
  readonly plcAddress: string
}

export interface TemplateGenerationOptions {
  readonly mitsubishiPhysicalInputArea?: 'M' | 'X_EXT'
  readonly modbusPreset?: ModbusBrandPreset
  readonly modbusZeroBased?: boolean
}

/**
 * Generates simulator or physical-PLC default I/O templates per ADR-000 R-01 & pitfalls.md:
 * - Siemens SIMULATOR: DI=I0.0+, DO=Q0.0+, AI=IW64+, AO=QW80+
 * - Siemens PHYSICAL_PLC: DI=I10.0+ (avoids onboard I0.0..I1.7 overwrite), DO=Q0.0+,
 *   AI=IW96+ (avoids S7-1200 onboard IW64/IW66 overwrite), AO=QW80+
 * - Mitsubishi SIMULATOR: DI=X000+ (octal), DO=Y000+ (octal), AI=D100+, AO=D200+
 * - Mitsubishi PHYSICAL_PLC: DI=M100+ (or X100+ octal when X_EXT selected), DO=Y000+ (octal)
 */
export function generateDefaultIoTemplate(
  brand: PlcBrand,
  targetProfile: PlcTargetProfile,
  ports: readonly PortTemplateInput[],
  options: TemplateGenerationOptions = {},
): GeneratedIoMapping[] {
  let diIdx = 0
  let doIdx = 0
  let aiIdx = 0
  let aoIdx = 0

  return ports.map((port) => {
    let plcAddress: string

    if (brand === 'SIEMENS') {
      if (port.kind === 'DI') {
        const startByte = targetProfile === 'PHYSICAL_PLC' ? 10 : 0
        const byte = startByte + Math.floor(diIdx / 8)
        const bit = diIdx % 8
        plcAddress = `I${byte}.${bit}`
        diIdx += 1
      } else if (port.kind === 'DO') {
        const byte = Math.floor(doIdx / 8)
        const bit = doIdx % 8
        plcAddress = `Q${byte}.${bit}`
        doIdx += 1
      } else if (port.kind === 'AI') {
        const startAiByte = targetProfile === 'PHYSICAL_PLC' ? 96 : 64
        plcAddress = `IW${startAiByte + aiIdx * 2}`
        aiIdx += 1
      } else {
        plcAddress = `QW${80 + aoIdx * 2}`
        aoIdx += 1
      }
    } else if (brand === 'MODBUS') {
      const presetDef =
        MODBUS_BRAND_PRESETS[options.modbusPreset ?? 'STANDARD'] ?? MODBUS_BRAND_PRESETS.STANDARD
      const baseShift = options.modbusZeroBased === false ? 1 : 0
      if (port.kind === 'DI') {
        plcAddress = `C${presetDef.diCoilBase + baseShift + diIdx}`
        diIdx += 1
      } else if (port.kind === 'DO') {
        plcAddress = `C${presetDef.doCoilBase + baseShift + doIdx}`
        doIdx += 1
      } else if (port.kind === 'AI') {
        plcAddress = `HR${presetDef.aiHrBase + baseShift + aiIdx}`
        aiIdx += 1
      } else {
        plcAddress = `HR${presetDef.aoHrBase + baseShift + aoIdx}`
        aoIdx += 1
      }
    } else {
      if (port.kind === 'DI') {
        if (targetProfile === 'PHYSICAL_PLC') {
          if (options.mitsubishiPhysicalInputArea === 'X_EXT') {
            plcAddress = formatMitsubishiOctal('X', 0o100 + diIdx)
          } else {
            plcAddress = `M${100 + diIdx}`
          }
        } else {
          plcAddress = formatMitsubishiOctal('X', diIdx)
        }
        diIdx += 1
      } else if (port.kind === 'DO') {
        plcAddress = formatMitsubishiOctal('Y', doIdx)
        doIdx += 1
      } else if (port.kind === 'AI') {
        plcAddress = `D${100 + aiIdx}`
        aiIdx += 1
      } else {
        plcAddress = `D${200 + aoIdx}`
        aoIdx += 1
      }
    }

    return {
      portId: port.portId,
      kind: port.kind,
      upiChannel: port.upiChannel,
      plcAddress,
    }
  })
}

export interface IoMappingConflict {
  readonly plcAddress: string
  readonly portIds: readonly string[]
  readonly kind: 'duplicate_output_binding' | 'duplicate_input_binding'
}

function canonicalizeForConflict(
  rawAddress: string,
  brand?: PlcBrand,
  options?: PlcAddressParseOptions,
): { readonly key: string; readonly display: string } {
  const trimmed = rawAddress.trim().toUpperCase()
  if (brand) {
    const parsed = parsePlcAddress(brand, trimmed, options)
    if (parsed.ok) {
      const key =
        brand === 'MODBUS'
          ? `MODBUS:${parsed.address.area}:${parsed.address.byteOrIndex}`
          : parsed.address.canonical
      return { key, display: parsed.address.canonical }
    }
    return { key: trimmed, display: trimmed }
  }
  const siemens = parsePlcAddress('SIEMENS', trimmed, options)
  if (siemens.ok) return { key: siemens.address.canonical, display: siemens.address.canonical }
  const mitsubishi = parsePlcAddress('MITSUBISHI', trimmed, options)
  if (mitsubishi.ok) return { key: mitsubishi.address.canonical, display: mitsubishi.address.canonical }
  const modbus = parsePlcAddress('MODBUS', trimmed, options)
  if (modbus.ok) {
    return {
      key: `MODBUS:${modbus.address.area}:${modbus.address.byteOrIndex}`,
      display: modbus.address.canonical,
    }
  }
  return { key: trimmed, display: trimmed }
}

export function detectIoMappingConflicts(
  mappings: readonly Pick<GeneratedIoMapping, 'portId' | 'kind' | 'plcAddress'>[],
  brand?: PlcBrand,
  options?: PlcAddressParseOptions,
): IoMappingConflict[] {
  const byKey = new Map<string, { kind: Exclude<SignalKind, 'HMI_REG'>; address: string; ports: string[] }>()
  for (const m of mappings) {
    const { key: addrKey, display } = canonicalizeForConflict(m.plcAddress, brand, options)
    const direction = m.kind === 'DO' || m.kind === 'AO' ? 'OUT' : 'IN'
    const key = `${direction}:${addrKey}`
    const existing = byKey.get(key)
    if (existing) {
      existing.ports.push(m.portId)
    } else {
      byKey.set(key, { kind: m.kind, address: display, ports: [m.portId] })
    }
  }

  const conflicts: IoMappingConflict[] = []
  for (const entry of byKey.values()) {
    if (entry.ports.length > 1) {
      conflicts.push({
        plcAddress: entry.address,
        portIds: entry.ports,
        kind:
          entry.kind === 'DO' || entry.kind === 'AO'
            ? 'duplicate_output_binding'
            : 'duplicate_input_binding',
      })
    }
  }
  return conflicts
}

export interface DriverIoProfile {
  readonly brand: PlcBrand
  readonly targetProfile: PlcTargetProfile
  readonly isExternal: boolean
  readonly isPhysicalPlc: boolean
}

export function resolveDriverIoProfile(
  driver:
    | 'SIEMENS_PLCSIM'
    | 'SIEMENS_S7_TCP'
    | 'MITSUBISHI_GX_SIM2'
    | 'MITSUBISHI_MC_TCP'
    | 'GENERIC_MODBUS_TCP'
    | 'BUILTIN_IEC',
  preferredBrand: PlcBrand = 'SIEMENS',
): DriverIoProfile {
  switch (driver) {
    case 'SIEMENS_PLCSIM':
      return { brand: 'SIEMENS', targetProfile: 'SIMULATOR', isExternal: true, isPhysicalPlc: false }
    case 'SIEMENS_S7_TCP':
      return { brand: 'SIEMENS', targetProfile: 'PHYSICAL_PLC', isExternal: true, isPhysicalPlc: true }
    case 'MITSUBISHI_GX_SIM2':
      return { brand: 'MITSUBISHI', targetProfile: 'SIMULATOR', isExternal: true, isPhysicalPlc: false }
    case 'MITSUBISHI_MC_TCP':
      return { brand: 'MITSUBISHI', targetProfile: 'PHYSICAL_PLC', isExternal: true, isPhysicalPlc: true }
    case 'GENERIC_MODBUS_TCP':
      return { brand: 'MODBUS', targetProfile: 'PHYSICAL_PLC', isExternal: true, isPhysicalPlc: true }
    case 'BUILTIN_IEC':
      return { brand: preferredBrand, targetProfile: 'SIMULATOR', isExternal: false, isPhysicalPlc: false }
  }
}

/**
 * Resolves a parsed PLC bit address to a deterministic, area-segregated 0..255 bit slot inside
 * the 32B UPI DI/DO payload so distinct PLC memory areas NEVER alias each other:
 * - Physical / process-image I/Q (Siemens I0.0..I15.7, Q0.0..Q15.7) & X/Y (Mitsubishi X000..X177, Y000..Y177): slots 0..127
 * - Internal memory bit area M (Siemens M0.0..M15.7, Mitsubishi M0..M127 incl. physical-safe M100+): slots 128..255
 */
export function resolvePlcAddressBitSlot(parsed: ParsedPlcAddress): number | null {
  if (parsed.dataType !== 'BIT' || parsed.flatBitOffset === undefined) {
    return null
  }
  if (parsed.brand === 'MODBUS') {
    if (parsed.area === 'C' && parsed.flatBitOffset >= 0 && parsed.flatBitOffset < 128) {
      return parsed.flatBitOffset
    }
    if (parsed.area === 'DI' && parsed.flatBitOffset >= 0 && parsed.flatBitOffset < 128) {
      return 128 + parsed.flatBitOffset
    }
    return null
  }
  if (parsed.area === 'DBX') {
    return null
  }
  if (parsed.area === 'M') {
    if (parsed.flatBitOffset < 0 || parsed.flatBitOffset >= 128) {
      return null
    }
    return 128 + parsed.flatBitOffset
  }
  if (parsed.flatBitOffset < 0 || parsed.flatBitOffset >= 128) {
    return null
  }
  return parsed.flatBitOffset
}

/**
 * Resolves a parsed PLC word address to a deterministic 0..63 analog slot inside the 128B UPI
 * AI/AO payload.
 */
export function resolvePlcAddressAnalogSlot(
  parsed: ParsedPlcAddress,
  direction: 'AI' | 'AO',
): number | null {
  if (parsed.dataType !== 'WORD') return null
  if (parsed.brand === 'MODBUS') {
    if (parsed.byteOrIndex >= 0 && parsed.byteOrIndex < 64) {
      return parsed.byteOrIndex
    }
    if (direction === 'AO' && parsed.byteOrIndex >= 100 && parsed.byteOrIndex < 164) {
      return parsed.byteOrIndex - 100
    }
    return null
  }
  if (parsed.brand === 'SIEMENS') {
    if (direction === 'AI' && parsed.area === 'IW') {
      if (parsed.byteOrIndex >= 64) {
        const slot = Math.floor((parsed.byteOrIndex - 64) / 2)
        return slot >= 0 && slot < 64 ? slot : null
      }
      const slot = Math.floor(parsed.byteOrIndex / 2)
      return slot >= 0 && slot < 64 ? slot : null
    }
    if (direction === 'AO' && parsed.area === 'QW') {
      if (parsed.byteOrIndex >= 80) {
        const slot = Math.floor((parsed.byteOrIndex - 80) / 2)
        return slot >= 0 && slot < 64 ? slot : null
      }
      const slot = Math.floor(parsed.byteOrIndex / 2)
      return slot >= 0 && slot < 64 ? slot : null
    }
    if (parsed.area === 'MW' || parsed.area === 'DBW') {
      const slot = Math.floor(parsed.byteOrIndex / 2)
      return slot >= 0 && slot < 64 ? slot : null
    }
    return null
  }

  // MITSUBISHI D registers
  if (parsed.area === 'D') {
    if (direction === 'AI' && parsed.byteOrIndex >= 100 && parsed.byteOrIndex < 164) {
      return parsed.byteOrIndex - 100
    }
    if (direction === 'AO' && parsed.byteOrIndex >= 200 && parsed.byteOrIndex < 264) {
      return parsed.byteOrIndex - 200
    }
    return parsed.byteOrIndex >= 0 && parsed.byteOrIndex < 64 ? parsed.byteOrIndex : null
  }
  return null
}

export function canonicalizePlcAddress(
  brand: PlcBrand,
  rawInput: string,
  options?: PlcAddressParseOptions,
): string {
  const trimmed = rawInput.trim().toUpperCase()
  if (!trimmed) return ''
  const parsed = parsePlcAddress(brand, trimmed, options)
  return parsed.ok ? parsed.address.canonical : trimmed
}

export type PlcAddressCompatibilityErrorCode =
  | PlcAddressErrorCode
  | 'incompatible_data_type'
  | 'incompatible_direction'
  | 'slot_out_of_range'

export type ValidatePortAddressResult =
  | {
      readonly ok: true
      readonly address: ParsedPlcAddress
      readonly slot: number
      readonly isDynamicSlot?: boolean
    }
  | {
      readonly ok: false
      readonly code: PlcAddressCompatibilityErrorCode
      readonly message: string
      readonly suggestion?: string
    }

/**
 * Validates that a PLC address is not only syntactically valid for the target brand,
 * but also type- and direction-compatible with a specific 3D scene port (DI/DO/AI/AO).
 * Supports both direct-mapped static UPI slots (e.g. I0.0..I15.7, M0..M127) and extended
 * arbitrary PLC addresses (e.g. M200+, DB1.DBX0.0, I20.0+, D500+, Modbus C8192/HR4096)
 * via compact dynamic slot allocation (`assignDynamicIoSlots`).
 */
export function validatePlcAddressForPort(
  brand: PlcBrand,
  direction: Exclude<SignalKind, 'HMI_REG'>,
  rawInput: string,
  options?: PlcAddressParseOptions,
): ValidatePortAddressResult {
  const parsed = parsePlcAddress(brand, rawInput, options)
  if (!parsed.ok) {
    return parsed
  }

  const addr = parsed.address
  if (direction === 'DI' || direction === 'DO') {
    if (addr.dataType !== 'BIT') {
      const expected =
        brand === 'SIEMENS'
          ? direction === 'DI'
            ? 'I / M / DBX 位地址（如 I0.0）'
            : 'Q / M / DBX 位地址（如 Q0.0）'
          : brand === 'MODBUS'
            ? direction === 'DI'
              ? '可写线圈地址（如 C0 或 00001）'
              : '线圈或离散输入（如 C100 / DI0）'
            : direction === 'DI'
              ? 'X / M 位地址（如 X000 / M100）'
              : 'Y / M 位地址（如 Y000）'
      return {
        ok: false,
        code: 'incompatible_data_type',
        message: `${direction === 'DI' ? '数字量输入 (DI)' : '数字量输出 (DO)'} 必须绑定布尔位地址，不能绑定字/双字地址 "${addr.canonical}"（请改用 ${expected}）`,
      }
    }

    if (brand === 'SIEMENS') {
      if (direction === 'DI' && addr.area === 'Q') {
        return {
          ok: false,
          code: 'incompatible_direction',
          message: `数字量输入 (DI) 不能绑定输出区地址 "${addr.canonical}"，请改用 I / M / DBX 位地址`,
        }
      }
      if (direction === 'DO' && addr.area === 'I') {
        return {
          ok: false,
          code: 'incompatible_direction',
          message: `数字量输出 (DO) 不能绑定输入区地址 "${addr.canonical}"，请改用 Q / M / DBX 位地址`,
        }
      }
    } else if (brand === 'MODBUS') {
      if (direction === 'DI' && addr.area === 'DI') {
        return {
          ok: false,
          code: 'incompatible_direction',
          message: `Modbus 离散输入 "${addr.canonical}"（1xxxx）为只读区，无法由仿真传感器写入，请改用可写线圈 C0+ / 00001+`,
        }
      }
    } else {
      if (direction === 'DI' && addr.area === 'Y') {
        return {
          ok: false,
          code: 'incompatible_direction',
          message: `数字量输入 (DI) 不能绑定输出区地址 "${addr.canonical}"，请改用 X / M 位地址`,
        }
      }
      if (direction === 'DO' && addr.area === 'X') {
        return {
          ok: false,
          code: 'incompatible_direction',
          message: `数字量输出 (DO) 不能绑定输入区地址 "${addr.canonical}"，请改用 Y / M 位地址`,
        }
      }
    }

    const staticSlot = resolvePlcAddressBitSlot(addr)
    return {
      ok: true,
      address: addr,
      slot: staticSlot ?? 0,
      ...(staticSlot === null ? { isDynamicSlot: true } : {}),
    }
  }

  // Analog ports: AI / AO
  if (addr.dataType !== 'WORD') {
    const expected =
      brand === 'SIEMENS'
        ? direction === 'AI'
          ? 'IW / MW / DBW 字地址（如 IW64）'
          : 'QW / MW / DBW 字地址（如 QW80）'
        : brand === 'MODBUS'
          ? direction === 'AI'
            ? '可写保持寄存器（如 HR0 / 40001）'
            : '保持/输入寄存器（如 HR100 / IR0）'
          : direction === 'AI'
            ? 'D 字寄存器（如 D100）'
            : 'D 字寄存器（如 D200）'
    return {
      ok: false,
      code: 'incompatible_data_type',
      message: `${direction === 'AI' ? '模拟量输入 (AI)' : '模拟量输出 (AO)'} 必须绑定 16 位字地址，不能绑定 "${addr.canonical}"（请改用 ${expected}）`,
    }
  }

  if (brand === 'SIEMENS') {
    if (direction === 'AI' && addr.area === 'QW') {
      return {
        ok: false,
        code: 'incompatible_direction',
        message: `模拟量输入 (AI) 不能绑定输出区地址 "${addr.canonical}"，请改用 IW / MW / DBW`,
      }
    }
    if (direction === 'AO' && addr.area === 'IW') {
      return {
        ok: false,
        code: 'incompatible_direction',
        message: `模拟量输出 (AO) 不能绑定输入区地址 "${addr.canonical}"，请改用 QW / MW / DBW`,
      }
    }
  } else if (brand === 'MODBUS') {
    if (direction === 'AI' && addr.area === 'IR') {
      return {
        ok: false,
        code: 'incompatible_direction',
        message: `Modbus 输入寄存器 "${addr.canonical}"（3xxxx）为只读区，无法由仿真传感器写入，请改用保持寄存器 HR0+ / 40001+`,
      }
    }
  }

  const staticSlot = resolvePlcAddressAnalogSlot(addr, direction)
  return {
    ok: true,
    address: addr,
    slot: staticSlot ?? 0,
    ...(staticSlot === null ? { isDynamicSlot: true } : {}),
  }
}

export interface DynamicSlotRouteInput {
  readonly portId: string
  readonly direction: Exclude<SignalKind, 'HMI_REG'>
  readonly plcAddress: string
}

export interface ResolvedDynamicSlotEntry {
  readonly portId: string
  readonly direction: Exclude<SignalKind, 'HMI_REG'>
  readonly plcAddress: string
  readonly valid: boolean
  readonly slotIndex: number | null
  readonly errorCode?: PlcAddressCompatibilityErrorCode
  readonly errorMessage?: string
}

export interface AssignDynamicIoSlotsOptions extends PlcAddressParseOptions {
  /**
   * Optional baseline static slots reserved by built-in SoftPlc demo programs so rebinding
   * a port from e.g. `Q0.0` (slot 0) to an extended address like `DB1.DBX0.0` never reuses
   * vacated slot 0 and falsely aliases the built-in program's `Q0.0` output.
   */
  readonly reservedStaticSlots?: {
    readonly di?: ReadonlySet<number>
    readonly do?: ReadonlySet<number>
    readonly ai?: ReadonlySet<number>
    readonly ao?: ReadonlySet<number>
  }
}

/**
 * Assigns deterministic, collision-free UPI frame slots (`0..255` bits, `0..63` analogs)
 * for all ports in a scene:
 *  - Standard direct-mapped addresses keep their canonical static slot (zero drift with built-in SoftPlc).
 *  - Extended addresses (`M200+`, `DB1.DBX0.0`, `I20.0+`, `D500+`, Modbus `C2048`/`HR4096`)
 *    are packed top-down (`max - 1` downward) into free slots that never collide with static
 *    or baseline reserved slots; identical canonical addresses within the same direction
 *    intentionally share the same slot.
 */
export function assignDynamicIoSlots(
  brand: PlcBrand,
  entries: readonly DynamicSlotRouteInput[],
  options?: AssignDynamicIoSlotsOptions,
): ResolvedDynamicSlotEntry[] {
  const MAX_BIT_SLOTS = 256
  const MAX_ANALOG_SLOTS = 64

  const usedDiBits = new Set<number>(options?.reservedStaticSlots?.di ?? [])
  const usedDoBits = new Set<number>(options?.reservedStaticSlots?.do ?? [])
  const usedAiWords = new Set<number>(options?.reservedStaticSlots?.ai ?? [])
  const usedAoWords = new Set<number>(options?.reservedStaticSlots?.ao ?? [])

  const canonicalSlotByDir = new Map<string, number>()

  interface PrecheckedItem {
    readonly input: DynamicSlotRouteInput
    readonly check: ValidatePortAddressResult
  }

  const prechecked: PrecheckedItem[] = entries.map((input) => ({
    input,
    check: validatePlcAddressForPort(brand, input.direction, input.plcAddress, options),
  }))

  // Pass 1: reserve all static slots first so dynamic slots never steal a baseline slot
  for (const item of prechecked) {
    if (!item.check.ok || item.check.isDynamicSlot) continue
    const dir = item.input.direction
    const key = `${dir}:${item.check.address.canonical}`
    canonicalSlotByDir.set(key, item.check.slot)
    if (dir === 'DI') usedDiBits.add(item.check.slot)
    else if (dir === 'DO') usedDoBits.add(item.check.slot)
    else if (dir === 'AI') usedAiWords.add(item.check.slot)
    else usedAoWords.add(item.check.slot)
  }

  // Allocate extended/dynamic slots from the top down so low static slots (e.g. Q0.0 = 0)
  // can never be aliased even when vacated by a port rebind.
  const allocFree = (used: Set<number>, max: number): number | null => {
    for (let s = max - 1; s >= 0; s--) {
      if (!used.has(s)) {
        used.add(s)
        return s
      }
    }
    return null
  }

  // Pass 2: finalize every entry, assigning compact free slots to dynamic addresses
  return prechecked.map(({ input, check }) => {
    if (!check.ok) {
      return {
        portId: input.portId,
        direction: input.direction,
        plcAddress: input.plcAddress,
        valid: false,
        slotIndex: null,
        errorCode: check.code,
        errorMessage: check.message,
      }
    }
    const dir = input.direction
    const canonical = check.address.canonical
    const key = `${dir}:${canonical}`
    const existing = canonicalSlotByDir.get(key)
    if (existing !== undefined) {
      return {
        portId: input.portId,
        direction: dir,
        plcAddress: canonical,
        valid: true,
        slotIndex: existing,
      }
    }
    const used =
      dir === 'DI'
        ? usedDiBits
        : dir === 'DO'
          ? usedDoBits
          : dir === 'AI'
            ? usedAiWords
            : usedAoWords
    const max = dir === 'DI' || dir === 'DO' ? MAX_BIT_SLOTS : MAX_ANALOG_SLOTS
    const allocated = allocFree(used, max)
    if (allocated === null) {
      return {
        portId: input.portId,
        direction: dir,
        plcAddress: canonical,
        valid: false,
        slotIndex: null,
        errorCode: 'slot_out_of_range',
        errorMessage: `当前方向 (${dir}) 已超出 UPI 最大 ${max} 路槽位上限`,
      }
    }
    canonicalSlotByDir.set(key, allocated)
    return {
      portId: input.portId,
      direction: dir,
      plcAddress: canonical,
      valid: true,
      slotIndex: allocated,
    }
  })
}

export interface CabinetWireEndpointLike {
  readonly id: string
  readonly fromComponentId: string
  readonly fromTerminalId: string
  readonly toComponentId: string
  readonly toTerminalId: string
}

export interface CabinetComponentLike {
  readonly id: string
  readonly catalogId: string
  readonly designator: string
}

export interface DerivedCabinetIoRow {
  readonly wireId: string
  readonly portId: string
  readonly label: string
  readonly direction: Exclude<SignalKind, 'HMI_REG'>
  readonly plcComponentId: string
  readonly plcTerminalId: string
  readonly plcAddress: string
  readonly fieldComponentId: string
  readonly fieldTerminalId: string
}

function isPlcModuleComponent(comp: CabinetComponentLike | undefined, compId: string): boolean {
  if (comp) {
    const cid = comp.catalogId.toLowerCase()
    const des = comp.designator.toUpperCase()
    if (cid.includes('plc') || cid.includes('s7-') || cid.includes('fx3u') || des.startsWith('PLC')) {
      return true
    }
  }
  return /^plc/i.test(compId)
}

function inferDirectionFromTerminal(
  termId: string,
  brand: PlcBrand,
): { readonly direction: Exclude<SignalKind, 'HMI_REG'>; readonly plcAddress: string } | null {
  const cleaned = termId.replace(/^TERM__/i, '').replace(/_/g, '.').trim().toUpperCase()
  const parsed = parsePlcAddress(brand, cleaned)
  if (parsed.ok) {
    const area = parsed.address.area
    if (area === 'I' || area === 'X') {
      return { direction: 'DI', plcAddress: parsed.address.canonical }
    }
    if (area === 'Q' || area === 'Y') {
      return { direction: 'DO', plcAddress: parsed.address.canonical }
    }
    if (area === 'IW') {
      return { direction: 'AI', plcAddress: parsed.address.canonical }
    }
    if (area === 'QW') {
      return { direction: 'AO', plcAddress: parsed.address.canonical }
    }
  }

  // Fallback for generic PLC terminal names like DI0, DO1, AI0, AO0
  const generic = /^(DI|DO|AI|AO)(\d+)$/.exec(cleaned)
  if (generic) {
    const dir = generic[1] as Exclude<SignalKind, 'HMI_REG'>
    const idx = Number.parseInt(generic[2]!, 10)
    if (brand === 'SIEMENS') {
      if (dir === 'DI') return { direction: 'DI', plcAddress: `I${Math.floor(idx / 8)}.${idx % 8}` }
      if (dir === 'DO') return { direction: 'DO', plcAddress: `Q${Math.floor(idx / 8)}.${idx % 8}` }
      if (dir === 'AI') return { direction: 'AI', plcAddress: `IW${64 + idx * 2}` }
      return { direction: 'AO', plcAddress: `QW${80 + idx * 2}` }
    }
    if (brand === 'MODBUS') {
      if (dir === 'DI') return { direction: 'DI', plcAddress: `C${idx}` }
      if (dir === 'DO') return { direction: 'DO', plcAddress: `C${100 + idx}` }
      if (dir === 'AI') return { direction: 'AI', plcAddress: `HR${idx}` }
      return { direction: 'AO', plcAddress: `HR${100 + idx}` }
    }
    if (dir === 'DI') return { direction: 'DI', plcAddress: formatMitsubishiOctal('X', idx) }
    if (dir === 'DO') return { direction: 'DO', plcAddress: formatMitsubishiOctal('Y', idx) }
    if (dir === 'AI') return { direction: 'AI', plcAddress: `D${100 + idx}` }
    return { direction: 'AO', plcAddress: `D${200 + idx}` }
  }
  return null
}

/**
 * Single source of truth for `FULL_CABINET_WIRING` mode (`F-402` / `AC-6`):
 * derives a read-only 2D I/O mapping view strictly from 3D cabinet wires connected to
 * virtual PLC module terminals. Adding or removing 3D wires automatically updates this view.
 */
export function deriveCabinetIoMappings(params: {
  readonly wires: readonly CabinetWireEndpointLike[]
  readonly components: readonly CabinetComponentLike[]
  readonly brand: PlcBrand
}): DerivedCabinetIoRow[] {
  const byId = new Map(params.components.map((c) => [c.id, c]))
  const rows: DerivedCabinetIoRow[] = []

  for (const w of params.wires) {
    const fromComp = byId.get(w.fromComponentId)
    const toComp = byId.get(w.toComponentId)
    const fromIsPlc = isPlcModuleComponent(fromComp, w.fromComponentId)
    const toIsPlc = isPlcModuleComponent(toComp, w.toComponentId)

    let plcCompId: string
    let plcTermId: string
    let fieldCompId: string
    let fieldTermId: string

    if (fromIsPlc && !toIsPlc) {
      plcCompId = w.fromComponentId
      plcTermId = w.fromTerminalId
      fieldCompId = w.toComponentId
      fieldTermId = w.toTerminalId
    } else if (toIsPlc && !fromIsPlc) {
      plcCompId = w.toComponentId
      plcTermId = w.toTerminalId
      fieldCompId = w.fromComponentId
      fieldTermId = w.fromTerminalId
    } else {
      // Also allow wires whose terminal itself explicitly encodes a PLC I/O address
      const fromInferred = inferDirectionFromTerminal(w.fromTerminalId, params.brand)
      const toInferred = inferDirectionFromTerminal(w.toTerminalId, params.brand)
      if (fromInferred && !toInferred) {
        plcCompId = w.fromComponentId
        plcTermId = w.fromTerminalId
        fieldCompId = w.toComponentId
        fieldTermId = w.toTerminalId
      } else if (toInferred && !fromInferred) {
        plcCompId = w.toComponentId
        plcTermId = w.toTerminalId
        fieldCompId = w.fromComponentId
        fieldTermId = w.fromTerminalId
      } else {
        continue
      }
    }

    const inferred = inferDirectionFromTerminal(plcTermId, params.brand)
    if (!inferred) continue

    const fieldComp = byId.get(fieldCompId)
    const fieldDes = fieldComp?.designator ?? fieldCompId.toUpperCase()
    rows.push({
      wireId: w.id,
      portId: `${fieldCompId}:${fieldTermId}`,
      label: `${fieldDes}:${fieldTermId}`,
      direction: inferred.direction,
      plcComponentId: plcCompId,
      plcTerminalId: plcTermId,
      plcAddress: inferred.plcAddress,
      fieldComponentId: fieldCompId,
      fieldTerminalId: fieldTermId,
    })
  }

  return rows.sort((a, b) => a.plcAddress.localeCompare(b.plcAddress))
}

export interface IoExportRow {
  readonly portId: string
  readonly label: string
  readonly direction: Exclude<SignalKind, 'HMI_REG'>
  readonly plcAddress: string
  readonly upiChannel?: number
  readonly comment?: string
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

export function exportIoMappingsToCsv(rows: readonly IoExportRow[]): string {
  const header = ['PortID', 'SignalLabel', 'Direction', 'PlcAddress', 'UpiChannel', 'Comment']
  const lines = [header.join(',')]
  for (const r of rows) {
    lines.push(
      [
        escapeCsvCell(r.portId),
        escapeCsvCell(r.label),
        r.direction,
        escapeCsvCell(r.plcAddress),
        r.upiChannel !== undefined ? String(r.upiChannel) : '',
        escapeCsvCell(r.comment ?? ''),
      ].join(','),
    )
  }
  return lines.join('\n')
}

export function exportIoMappingsToMarkdown(
  rows: readonly IoExportRow[],
  meta: { readonly sceneId: string; readonly title: string; readonly brand: PlcBrand },
): string {
  const brandLabel =
    meta.brand === 'SIEMENS'
      ? '西门子 S7'
      : meta.brand === 'MODBUS'
        ? '通用 Modbus TCP'
        : '三菱 FX/MC'
  const lines = [
    `# ${meta.sceneId} ${meta.title} — I/O 分配表 (${brandLabel})`,
    '',
    '| 端口 ID | 信号名称 | 方向 | PLC 地址 | UPI 通道 | 备注 |',
    '| :--- | :--- | :---: | :---: | :---: | :--- |',
  ]
  for (const r of rows) {
    lines.push(
      `| \`${r.portId}\` | ${r.label} | ${r.direction} | \`${r.plcAddress}\` | ${r.upiChannel ?? '-'} | ${r.comment ?? ''} |`,
    )
  }
  return lines.join('\n')
}
