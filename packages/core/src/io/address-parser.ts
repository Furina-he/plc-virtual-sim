/**
 * Cross-brand PLC address parser & simulator/physical-PLC template generator.
 * Single source of truth for Siemens S7 bit/byte/word addressing and Mitsubishi FX
 * octal X/Y + decimal M/D addressing (docs/specs/feature-plc-hmi-and-scenes.md F-402).
 */

export type PlcBrand = 'SIEMENS' | 'MITSUBISHI'
export type PlcTargetProfile = 'SIMULATOR' | 'PHYSICAL_PLC'
export type SignalKind = 'DI' | 'DO' | 'AI' | 'AO' | 'HMI_REG'

export type PlcAddressErrorCode =
  | 'empty_address'
  | 'invalid_bit_index'
  | 'invalid_octal_address'
  | 'invalid_siemens_address'
  | 'invalid_mitsubishi_address'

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

export function parsePlcAddress(
  brand: PlcBrand,
  rawInput: string,
  options?: { targetProfile?: PlcTargetProfile },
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
}

/**
 * Generates simulator or physical-PLC default I/O templates per ADR-000 R-01:
 * - Siemens SIMULATOR: DI=I0.0+, DO=Q0.0+, AI=IW64+, AO=QW80+
 * - Siemens PHYSICAL_PLC: DI=I10.0+ (avoids onboard scan overwrite), DO=Q0.0+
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
        plcAddress = `IW${64 + aiIdx * 2}`
        aiIdx += 1
      } else {
        plcAddress = `QW${80 + aoIdx * 2}`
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

function canonicalizeForConflict(rawAddress: string, brand?: PlcBrand): string {
  const trimmed = rawAddress.trim().toUpperCase()
  if (brand) {
    const parsed = parsePlcAddress(brand, trimmed)
    return parsed.ok ? parsed.address.canonical : trimmed
  }
  const siemens = parsePlcAddress('SIEMENS', trimmed)
  if (siemens.ok) return siemens.address.canonical
  const mitsubishi = parsePlcAddress('MITSUBISHI', trimmed)
  if (mitsubishi.ok) return mitsubishi.address.canonical
  return trimmed
}

export function detectIoMappingConflicts(
  mappings: readonly Pick<GeneratedIoMapping, 'portId' | 'kind' | 'plcAddress'>[],
  brand?: PlcBrand,
): IoMappingConflict[] {
  const byKey = new Map<string, { kind: Exclude<SignalKind, 'HMI_REG'>; address: string; ports: string[] }>()
  for (const m of mappings) {
    const canonical = canonicalizeForConflict(m.plcAddress, brand)
    const direction = m.kind === 'DO' || m.kind === 'AO' ? 'OUT' : 'IN'
    const key = `${direction}:${canonical}`
    const existing = byKey.get(key)
    if (existing) {
      existing.ports.push(m.portId)
    } else {
      byKey.set(key, { kind: m.kind, address: canonical, ports: [m.portId] })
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
