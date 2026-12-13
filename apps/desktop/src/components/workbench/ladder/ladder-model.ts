import {
  generateDefaultIoTemplate,
  parsePlcAddress,
  type IoMappingEntry,
  type PlcBrand,
  type PlcTargetProfile,
  type SceneSignalPort,
} from '@plc-sim/core'
import {
  addPath,
  branchOf,
  declareInstance,
  elementAt,
  isBranch,
  lex,
  removeSelected,
  selKind,
  type LadderEdit,
  type LadderSel,
  type NewItem,
  type Rung,
  type RungBranchOf,
  type RungElement,
  type RungItem,
  type TagValue,
} from '@plc-sim/plc-runtime'

export type LadderDisplayFormat = 'name_addr' | 'addr_only' | 'symbol_only'

export type LadderVarDirection = 'INPUT' | 'OUTPUT' | 'LOCAL'

export interface LadderHmiBindingInput {
  readonly regIndex: number
  readonly name: string
  readonly siemensAddress: string
  readonly mitsubishiAddress: string
  readonly direction: 'HMI_TO_PLC' | 'PLC_TO_HMI' | 'BIDIRECTIONAL'
  readonly unit?: string
}

export interface LadderVariableRow {
  readonly symbol: string
  readonly address: string
  readonly deviceLabel: string
  readonly rebound: boolean
  readonly factoryAddress?: string
  readonly dataType: string
  readonly direction: LadderVarDirection
  readonly portId?: string
  readonly isLocalAllocated?: boolean
  readonly isHmiRegister?: boolean
  readonly comment?: string
}

export interface LadderPaletteItemSpec {
  readonly id: string
  readonly group: 'contact' | 'coil' | 'timer_counter' | 'compare' | 'math'
  readonly label: string
  readonly symbolText: string
  readonly description: string
  readonly shortcut?: string
  readonly item: NewItem
}

export const LADDER_PALETTE_GROUPS: readonly {
  readonly id: LadderPaletteItemSpec['group']
  readonly title: string
  readonly items: readonly LadderPaletteItemSpec[]
}[] = [
  {
    id: 'contact',
    title: '触点',
    items: [
      {
        id: 'contact-open',
        group: 'contact',
        label: '常开触点',
        symbolText: '┤ ├',
        description: '位操作数为 1 时导通',
        shortcut: 'F2',
        item: { kind: 'contact', mode: 'open' },
      },
      {
        id: 'contact-closed',
        group: 'contact',
        label: '常闭触点',
        symbolText: '┤/├',
        description: '位操作数为 0 时导通',
        shortcut: 'F3',
        item: { kind: 'contact', mode: 'closed' },
      },
      {
        id: 'contact-rising',
        group: 'contact',
        label: '上升沿',
        symbolText: '┤P├',
        description: '0→1 跳变单周期脉冲',
        shortcut: 'Shift+F2',
        item: { kind: 'contact', mode: 'rising' },
      },
      {
        id: 'contact-falling',
        group: 'contact',
        label: '下降沿',
        symbolText: '┤N├',
        description: '1→0 跳变单周期脉冲',
        shortcut: 'Shift+F3',
        item: { kind: 'contact', mode: 'falling' },
      },
    ],
  },
  {
    id: 'coil',
    title: '线圈',
    items: [
      {
        id: 'coil-normal',
        group: 'coil',
        label: '普通线圈',
        symbolText: '( )',
        description: '能流为 1 时置 1，否则清 0',
        shortcut: 'F6',
        item: { kind: 'coil', mode: 'normal' },
      },
      {
        id: 'coil-set',
        group: 'coil',
        label: '置位线圈',
        symbolText: '(S)',
        description: '能流为 1 时保持置位',
        shortcut: 'Shift+F6',
        item: { kind: 'coil', mode: 'set' },
      },
      {
        id: 'coil-reset',
        group: 'coil',
        label: '复位线圈',
        symbolText: '(R)',
        description: '能流为 1 时复位清 0',
        shortcut: 'Alt+F6',
        item: { kind: 'coil', mode: 'reset' },
      },
    ],
  },
  {
    id: 'timer_counter',
    title: '定时 / 计数',
    items: [
      {
        id: 'fb-ton',
        group: 'timer_counter',
        label: '接通延时',
        symbolText: 'TON',
        description: 'IEC 接通延时定时器（自动声明实例）',
        item: { kind: 'block', type: 'TON' },
      },
      {
        id: 'fb-tof',
        group: 'timer_counter',
        label: '断开延时',
        symbolText: 'TOF',
        description: 'IEC 断开延时定时器（自动声明实例）',
        item: { kind: 'block', type: 'TOF' },
      },
      {
        id: 'fb-ctu',
        group: 'timer_counter',
        label: '加计数器',
        symbolText: 'CTU',
        description: 'IEC 加法计数器（自动声明实例）',
        item: { kind: 'block', type: 'CTU' },
      },
    ],
  },
  {
    id: 'compare',
    title: '比较',
    items: [
      {
        id: 'cmp-eq',
        group: 'compare',
        label: '等于',
        symbolText: 'EQ',
        description: 'IN1 = IN2 时导通',
        item: { kind: 'compare', name: 'EQ' },
      },
      {
        id: 'cmp-ne',
        group: 'compare',
        label: '不等',
        symbolText: 'NE',
        description: 'IN1 ≠ IN2 时导通',
        item: { kind: 'compare', name: 'NE' },
      },
      {
        id: 'cmp-gt',
        group: 'compare',
        label: '大于',
        symbolText: 'GT',
        description: 'IN1 > IN2 时导通',
        item: { kind: 'compare', name: 'GT' },
      },
      {
        id: 'cmp-lt',
        group: 'compare',
        label: '小于',
        symbolText: 'LT',
        description: 'IN1 < IN2 时导通',
        item: { kind: 'compare', name: 'LT' },
      },
      {
        id: 'cmp-ge',
        group: 'compare',
        label: '大于等于',
        symbolText: 'GE',
        description: 'IN1 ≥ IN2 时导通',
        item: { kind: 'compare', name: 'GE' },
      },
      {
        id: 'cmp-le',
        group: 'compare',
        label: '小于等于',
        symbolText: 'LE',
        description: 'IN1 ≤ IN2 时导通',
        item: { kind: 'compare', name: 'LE' },
      },
    ],
  },
  {
    id: 'math',
    title: '运算 / 传送',
    items: [
      {
        id: 'fn-move',
        group: 'math',
        label: '传送',
        symbolText: 'MOV',
        description: '整数传送（IEC 标准 MOVE 指令）',
        item: { kind: 'function', name: 'MOVE' },
      },
      {
        id: 'fn-add',
        group: 'math',
        label: '加法',
        symbolText: 'ADD',
        description: 'OUT := IN1 + IN2',
        item: { kind: 'function', name: 'ADD' },
      },
      {
        id: 'fn-sub',
        group: 'math',
        label: '减法',
        symbolText: 'SUB',
        description: 'OUT := IN1 - IN2',
        item: { kind: 'function', name: 'SUB' },
      },
    ],
  },
]

export const ALL_LADDER_PALETTE_ITEMS: readonly LadderPaletteItemSpec[] =
  LADDER_PALETTE_GROUPS.flatMap((g) => g.items)

/** Extracts declared variables by VAR section from IEC source text, including trailing `(* ... *)` / `// ...` comments. */
export function parseDeclaredVariables(source: string): readonly {
  readonly name: string
  readonly type: string
  readonly section: 'VAR_INPUT' | 'VAR_OUTPUT' | 'VAR'
  readonly comment?: string
}[] {
  const result: {
    name: string
    type: string
    section: 'VAR_INPUT' | 'VAR_OUTPUT' | 'VAR'
    comment?: string
  }[] = []
  let tokens: ReturnType<typeof lex>
  try {
    tokens = lex(source)
  } catch {
    return result
  }
  let section: 'VAR_INPUT' | 'VAR_OUTPUT' | 'VAR' | undefined
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!
    if (token.kind === 'kw') {
      if (token.value === 'VAR_INPUT' || token.value === 'VAR_OUTPUT' || token.value === 'VAR') section = token.value
      if (token.value === 'END_VAR') section = undefined
      if (token.value === 'LADDER') break
    }
    if (!section || token.kind !== 'ident' || tokens[index + 1]?.value !== ':') continue
    const type = tokens[index + 2]?.value.toUpperCase()
    if (!type) continue
    while (index < tokens.length && tokens[index]!.value !== ';' && tokens[index]!.value !== 'END_VAR') index++
    const end = tokens[index]
    if (end?.value !== ';') break
    const tail = source.slice(end.pos.offset + 1, tokens[index + 1]?.pos.offset)
    const match = /^[ \t]*(?:\(\*([^\n]*?)\*\)|\/\/([^\n]*))/.exec(tail)
    const comment = (match?.[1] ?? match?.[2])?.trim()
    result.push({ name: token.value, type, section, ...(comment ? { comment } : {}) })
  }
  return result
}

/**
 * Declares a new local variable in the POU's `VAR` block, appending a standard IEC trailing
 * Chinese comment `(* ... *)` when provided.
 */
export function declareLocalVariableWithComment(
  source: string,
  index: number,
  name: string,
  type: string,
  comment?: string,
): string {
  const declared = declareInstance(source, index, name, type)
  if (declared === source) return source
  const cleanedComment = comment?.replace(/\*\)/g, '* )').replace(/\(\*/g, '( *').replace(/[\r\n]+/g, ' ').trim()
  if (!cleanedComment) return declared
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const escapedType = type.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const lineRe = new RegExp(`(^|\\n)([ \\t]*${escapedName}[ \\t]*:[ \\t]*${escapedType}[ \\t]*;)`)
  return declared.replace(lineRe, (line) => `${line} (* ${cleanedComment} *)`)
}

function canonicalAddress(brand: PlcBrand, raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const parsed = parsePlcAddress(brand, trimmed)
  return parsed.ok ? parsed.address.canonical : trimmed.toUpperCase()
}

/**
 * Builds the address-slot-centric variable table (`feature-plc-editor.md` §4 & AC-3).
 *
 * - Each scene I/O port occupies its brand baseline address slot (e.g. `I0.0` / `X000`).
 * - Looks up the currently bound 3D device at that address in `ioMappings`:
 *   if a different device is now wired/mapped to that slot OR the factory device was moved
 *   to another address, updates `deviceLabel` and sets `rebound = true` ("已改绑").
 * - Local `VAR` declarations receive brand-appropriate display addresses:
 *   Siemens (`M10.0+ / MW20+ / T0+ / C0+`) or Mitsubishi (`M100+ / D0+ / T0+ / C0+`).
 */
export function buildLadderVariableTable(params: {
  readonly ports: readonly SceneSignalPort[]
  readonly ioMappings: readonly IoMappingEntry[]
  readonly brand: PlcBrand
  readonly targetProfile: PlcTargetProfile
  readonly source: string
  readonly hmiBindings?: readonly LadderHmiBindingInput[]
  readonly hmiSymbolRegs?: Readonly<Record<string, number>>
}): readonly LadderVariableRow[] {
  const { ports, ioMappings, brand, targetProfile, source, hmiBindings, hmiSymbolRegs } = params
  const hmiByReg = new Map<number, LadderHmiBindingInput>()
  for (const b of hmiBindings ?? []) {
    hmiByReg.set(b.regIndex, b)
  }
  const hmiRegBySymUpper = new Map<string, number>()
  for (const [sym, regIdx] of Object.entries(hmiSymbolRegs ?? {})) {
    hmiRegBySymUpper.set(sym.toUpperCase(), regIdx)
  }
  const baselineTemplate = generateDefaultIoTemplate(
    brand,
    targetProfile,
    ports.map((p) => ({ portId: p.portId, kind: p.direction, upiChannel: p.upiChannel })),
  )
  const baselineAddrByPortId = new Map<string, string>()
  for (const row of baselineTemplate) {
    baselineAddrByPortId.set(row.portId, canonicalAddress(brand, row.plcAddress))
  }

  const currentAddrByPortId = new Map<string, string>()
  const currentPortByDirAddr = new Map<string, SceneSignalPort>()
  const portById = new Map(ports.map((p) => [p.portId, p]))

  for (const entry of ioMappings) {
    const port = portById.get(entry.portId)
    if (!port) continue
    const canon = canonicalAddress(brand, entry.plcAddress)
    currentAddrByPortId.set(entry.portId, canon)
    if (canon) {
      currentPortByDirAddr.set(`${port.direction}:${canon}`, port)
    }
  }

  const rows: LadderVariableRow[] = []
  const declaredSymbols = new Set<string>()

  for (const port of ports) {
    const baseAddr = baselineAddrByPortId.get(port.portId) ?? ''
    const mappedToThisPort = currentAddrByPortId.get(port.portId)
    const portAtBaseSlot = baseAddr
      ? currentPortByDirAddr.get(`${port.direction}:${baseAddr}`)
      : undefined

    let deviceLabel = port.label
    let rebound = false
    if (ioMappings.length > 0 && baseAddr) {
      if (portAtBaseSlot && portAtBaseSlot.portId !== port.portId) {
        deviceLabel = portAtBaseSlot.label
        rebound = true
      } else if (!portAtBaseSlot && mappedToThisPort && mappedToThisPort !== baseAddr) {
        deviceLabel = `未接入（原设备改绑至 ${mappedToThisPort}）`
        rebound = true
      } else if (mappedToThisPort !== undefined && mappedToThisPort !== baseAddr) {
        deviceLabel = portAtBaseSlot?.label ?? `未接入（原：${port.label}）`
        rebound = true
      }
    }

    declaredSymbols.add(port.portId.toUpperCase())
    rows.push({
      symbol: port.portId,
      address: baseAddr || (mappedToThisPort ?? '—'),
      deviceLabel,
      rebound,
      factoryAddress: baseAddr,
      dataType: port.direction === 'AI' || port.direction === 'AO' ? 'INT' : 'BOOL',
      direction: port.direction === 'DI' || port.direction === 'AI' ? 'INPUT' : 'OUTPUT',
      portId: port.portId,
    })
  }

  // Local variables from source `VAR` sections
  const parsedVars = parseDeclaredVariables(source)
  const mitsubishi = brand === 'MITSUBISHI'
  const reserved = new Set<number>()
  const reservedRelays = new Set<number>()
  const wordWidth = mitsubishi ? 1 : 2
  const reserve = (start: number, width: number) => {
    for (let offset = 0; offset < width; offset++) reserved.add(start + offset)
  }
  const fixedAddresses = [
    ...currentAddrByPortId.values(),
    ...(hmiBindings ?? []).map((binding) => mitsubishi ? binding.mitsubishiAddress : binding.siemensAddress),
  ]
  for (const fixed of fixedAddresses) {
    const match = mitsubishi ? /^D(\d+)$/i.exec(fixed) : /^%?M(?:[WD])?(\d+)(?:\.\d+)?$/i.exec(fixed)
    if (match) reserve(Number(match[1]), /^%?MD/i.test(fixed) ? 4 : /^%?MW/i.test(fixed) ? 2 : 1)
    if (mitsubishi && /^M\d+$/i.test(fixed)) reservedRelays.add(Number(fixed.slice(1)))
  }
  let word = mitsubishi ? 0 : 20
  const numericAddresses = new Map<string, string>()
  for (const variable of parsedVars) {
    if (variable.section !== 'VAR' || !['INT', 'DINT'].includes(variable.type)) continue
    const wide = variable.type === 'DINT'
    const width = wordWidth * (wide ? 2 : 1)
    while (Array.from({ length: width }, (_, offset) => reserved.has(word + offset)).some(Boolean)) word += wordWidth
    numericAddresses.set(variable.name, `${mitsubishi ? 'D' : wide ? 'MD' : 'MW'}${word}`)
    reserve(word, width)
    word += width
  }
  let boolIdx = 0
  let timerIdx = 0
  let counterIdx = 0

  for (const v of parsedVars) {
    if (declaredSymbols.has(v.name.toUpperCase())) continue
    declaredSymbols.add(v.name.toUpperCase())
    if (v.section !== 'VAR') {
      // Extra HMI or VAR_INPUT/VAR_OUTPUT symbol (e.g. A-09/A-10/A-14/A-15)
      const hmiRegIdx = hmiRegBySymUpper.get(v.name.toUpperCase())
      const hmiSpec = hmiRegIdx !== undefined ? hmiByReg.get(hmiRegIdx) : undefined
      const hmiAddr = hmiSpec
        ? brand === 'MITSUBISHI'
          ? hmiSpec.mitsubishiAddress
          : hmiSpec.siemensAddress
        : v.section === 'VAR_INPUT'
          ? 'HMI/IN'
          : 'HMI/OUT'
      const hmiLabel = hmiSpec?.name ?? v.comment ?? v.name
      rows.push({
        symbol: v.name,
        address: hmiAddr,
        deviceLabel: hmiLabel,
        rebound: false,
        dataType: v.type,
        direction: v.section === 'VAR_INPUT' ? 'INPUT' : 'OUTPUT',
        ...(hmiSpec ? { isHmiRegister: true } : {}),
        ...(v.comment ? { comment: v.comment } : {}),
      })
      continue
    }

    let address = ''
    if (v.type === 'TON' || v.type === 'TOF' || v.type === 'TP') {
      address = `T${timerIdx++}`
    } else if (v.type === 'CTU' || v.type === 'CTD' || v.type === 'CTUD') {
      address = `C${counterIdx++}`
    } else if (v.type === 'INT' || v.type === 'DINT') {
      address = numericAddresses.get(v.name)!
    } else {
      if (brand === 'MITSUBISHI') {
        while (reservedRelays.has(100 + boolIdx)) boolIdx++
        address = `M${100 + boolIdx}`
      } else {
        while (reserved.has(10 + Math.floor(boolIdx / 8))) boolIdx += 8
        const byteOff = 10 + Math.floor(boolIdx / 8)
        const bitOff = boolIdx % 8
        address = `M${byteOff}.${bitOff}`
      }
      boolIdx += 1
    }

    rows.push({
      symbol: v.name,
      address,
      deviceLabel: v.comment || '内部中间变量',
      rebound: false,
      dataType: v.type,
      direction: 'LOCAL',
      isLocalAllocated: true,
      ...(v.comment ? { comment: v.comment } : {}),
    })
  }

  return rows
}

/** Validates a brand address string (enforcing Mitsubishi octal X/Y rule via `parsePlcAddress`). */
export function validateBrandAddressInput(
  brand: PlcBrand,
  raw: string,
): { readonly ok: true; readonly canonical: string } | { readonly ok: false; readonly message: string } {
  const parsed = parsePlcAddress(brand, raw)
  if (!parsed.ok) {
    return { ok: false, message: parsed.message }
  }
  return { ok: true, canonical: parsed.address.canonical }
}

/** Resolves a variable or FB member (`t_step.Q`, `t_step.ET`, `c_items.CV`) from SoftPlc watch map. */
export function lookupWatchValue(
  watch: Readonly<Record<string, TagValue>> | null | undefined,
  operand: string,
): TagValue | undefined {
  if (!watch || !operand) return undefined
  if (operand in watch) return watch[operand]
  const qualified = `Main.${operand}`
  if (qualified in watch) return watch[qualified]
  const targetUpper = operand.toUpperCase()
  const qualUpper = `MAIN.${targetUpper}`
  for (const [k, v] of Object.entries(watch)) {
    const ku = k.toUpperCase()
    if (ku === targetUpper || ku === qualUpper) return v
  }
  return undefined
}

export function formatLiveTagValue(val: TagValue | undefined, dataType?: string): string {
  if (val === undefined || val === null) return '—'
  if (typeof val === 'boolean') return val ? '1' : '0'
  if (typeof val === 'number') {
    if (dataType === 'TON' || dataType === 'TOF') return `${Math.round(val)}ms`
    return String(Math.round(val))
  }
  return String(val)
}

/** Parses IEC time literal like `T#300ms`, `T#1.2s`, `T#2s` into milliseconds. */
export function parseIecTimeLiteralMs(raw: string | null | undefined): number | null {
  if (!raw) return null
  const s = raw.trim().toUpperCase()
  const m = /^(?:T|TIME)#([0-9]+(?:\.[0-9]+)?)(MS|S|M)?$/.exec(s)
  if (!m) return null
  const num = Number(m[1])
  if (!Number.isFinite(num)) return null
  const unit = m[2] ?? 'MS'
  if (unit === 'S') return num * 1000
  if (unit === 'M') return num * 60_000
  return num
}

function evalNumericOperand(
  raw: string | null | undefined,
  watch: Readonly<Record<string, TagValue>>,
): number | null {
  if (!raw) return null
  const s = raw.trim()
  if (!s || s === '?') return null
  const typedInt = /^(?:DINT|INT|UINT|SINT|LINT)#(-?\d+)$/i.exec(s)
  if (typedInt) return Number(typedInt[1])
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s)
  const v = lookupWatchValue(watch, s)
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return v ? 1 : 0
  return null
}

export interface ElementPowerFlowState {
  readonly inFlow: boolean
  readonly outFlow: boolean
  readonly energized: boolean
  readonly closedContact?: boolean
  readonly liveBadge?: string
  readonly progress01?: number
}

export interface LadderPowerFlowSnapshot {
  readonly running: boolean
  readonly outOfSync?: boolean
  readonly signature: string
  readonly byElementKey: ReadonlyMap<string, ElementPowerFlowState>
  readonly rungOutputFlow: readonly boolean[]
}

/**
 * Checks whether the ladder editor canvas matches the exact program currently running
 * inside the built-in SoftPlc (ignoring trailing whitespace and CRLF vs LF differences).
 */
export function isLadderSourceSyncedWithRunning(
  editorSource: string,
  runningSource: string | null | undefined,
): boolean {
  if (typeof runningSource !== 'string' || runningSource.trim().length === 0) {
    return false
  }
  return (
    editorSource.replace(/\r\n/g, '\n').trim() === runningSource.replace(/\r\n/g, '\n').trim()
  )
}

/**
 * Evaluates live left-to-right power flow, energized coils, timer `ET` progress arcs,
 * and counter `CV` badges across every rung from `SimWorker`'s `builtinWatch`.
 *
 * Pedagogical invariants:
 *  - When `synced === false` (draft edited locally, not yet downloaded), power flow is
 *    paused (`outOfSync: true`) so undownloaded edits never falsely display as energized.
 *  - Rising (`|P x|`) and falling (`|N x|`) edge contacts strictly reflect single-scan
 *    transition state via SoftPlc's lowered `LD_E*` variable (`el.edge`) or edge history,
 *    never falling back to steady-state input level.
 */
export function evaluateLadderPowerFlow(params: {
  readonly rungs: readonly Rung[]
  readonly watch: Readonly<Record<string, TagValue>> | null | undefined
  readonly running: boolean
  readonly synced?: boolean
  readonly varTypes?: ReadonlyMap<string, string>
  readonly prevEdgeLevels?: Map<string, boolean>
}): LadderPowerFlowSnapshot {
  const byElementKey = new Map<string, ElementPowerFlowState>()
  const rungOutputFlow: boolean[] = []
  if (params.running && params.synced === false) {
    return {
      running: false,
      outOfSync: true,
      signature: 'out_of_sync',
      byElementKey,
      rungOutputFlow,
    }
  }
  if (!params.running || !params.watch) {
    return { running: false, signature: 'off', byElementKey, rungOutputFlow }
  }

  const watch = params.watch
  const sigParts: string[] = ['1']

  const evalSeries = (
    rIdx: number,
    list: readonly RungElement[],
    home: number[],
    entryFlow: boolean,
  ): boolean => {
    let flow = entryFlow
    list.forEach((el, idx) => {
      const trail = [...home, idx]
      const key = `${rIdx}:${trail.join('.')}`
      if (isBranch(el)) {
        let anyOut = false
        el.paths.forEach((path, pIdx) => {
          const pathOut = evalSeries(rIdx, path, [...trail, pIdx], flow)
          if (pathOut) anyOut = true
        })
        byElementKey.set(key, { inFlow: flow, outFlow: anyOut, energized: anyOut })
        sigParts.push(`${key}:${flow ? 1 : 0}${anyOut ? 1 : 0}`)
        flow = anyOut
        return
      }

      if (el.type === 'contact') {
        const rawVal = lookupWatchValue(watch, el.operand)
        const bit = Boolean(rawVal)
        let closed: boolean
        if (el.mode === 'closed') {
          closed = !bit
        } else if (el.mode === 'rising' || el.mode === 'falling') {
          const edgeRaw = el.edge ? lookupWatchValue(watch, el.edge) : undefined
          if (typeof edgeRaw === 'boolean') {
            closed = edgeRaw
          } else if (params.prevEdgeLevels) {
            const prev = params.prevEdgeLevels.get(key)
            params.prevEdgeLevels.set(key, bit)
            if (prev === undefined) {
              // Never pretend an already-steady signal is a fresh transition edge on first sample
              closed = false
            } else {
              closed = el.mode === 'rising' ? !prev && bit : prev && !bit
            }
          } else {
            // Without authoritative LD_E* or transition history, steady level is NOT an edge pulse
            closed = false
          }
        } else {
          closed = bit
        }
        const outFlow = flow && closed
        byElementKey.set(key, {
          inFlow: flow,
          outFlow,
          energized: outFlow,
          closedContact: closed,
        })
        sigParts.push(`${key}:${flow ? 1 : 0}${closed ? 1 : 0}`)
        flow = outFlow
        return
      }

      if (el.type === 'coil') {
        const rawVal = lookupWatchValue(watch, el.operand)
        const energized =
          rawVal !== undefined
            ? Boolean(rawVal)
            : el.mode === 'normal'
              ? flow
              : el.mode === 'negated'
                ? !flow
                : false
        byElementKey.set(key, {
          inFlow: flow,
          outFlow: flow,
          energized,
        })
        sigParts.push(`${key}:${flow ? 1 : 0}${energized ? 1 : 0}`)
        return
      }

      // Box: comparison, math/MOVE, or TON/TOF/CTU function block
      const typeName = (
        el.resolved?.type ??
        (el.func ? el.head : params.varTypes?.get(el.head.toUpperCase()) ?? el.head)
      ).toUpperCase()

      if (['EQ', 'NE', 'GT', 'LT', 'GE', 'LE'].includes(typeName)) {
        const p1 = el.pins.find((p) => p.name.toUpperCase() === 'IN1')?.value
        const p2 = el.pins.find((p) => p.name.toUpperCase() === 'IN2')?.value
        const n1 = evalNumericOperand(p1, watch)
        const n2 = evalNumericOperand(p2, watch)
        let cmp = false
        if (n1 !== null && n2 !== null) {
          switch (typeName) {
            case 'EQ':
              cmp = n1 === n2
              break
            case 'NE':
              cmp = n1 !== n2
              break
            case 'GT':
              cmp = n1 > n2
              break
            case 'LT':
              cmp = n1 < n2
              break
            case 'GE':
              cmp = n1 >= n2
              break
            case 'LE':
              cmp = n1 <= n2
              break
          }
        }
        const outFlow = flow && cmp
        const liveBadge = n1 !== null && n2 !== null ? `${n1}/${n2}` : undefined
        byElementKey.set(key, {
          inFlow: flow,
          outFlow,
          energized: outFlow,
          liveBadge,
        })
        sigParts.push(`${key}:${outFlow ? 1 : 0}:${liveBadge ?? ''}`)
        flow = outFlow
        return
      }

      if (typeName === 'TON' || typeName === 'TOF' || typeName === 'TP') {
        const qVal = Boolean(lookupWatchValue(watch, `${el.head}.Q`))
        const etVal = Number(lookupWatchValue(watch, `${el.head}.ET`) ?? 0)
        const ptPin = el.pins.find((p) => p.name.toUpperCase() === 'PT')?.value
        const ptMs = parseIecTimeLiteralMs(ptPin)
        const progress01 =
          ptMs && ptMs > 0 ? Math.max(0, Math.min(1, etVal / ptMs)) : qVal ? 1 : 0
        const liveBadge = `ET ${Math.round(etVal)}ms`
        byElementKey.set(key, {
          inFlow: flow,
          outFlow: qVal,
          energized: flow || qVal,
          liveBadge,
          progress01,
        })
        sigParts.push(`${key}:${flow ? 1 : 0}${qVal ? 1 : 0}:${Math.round(etVal / 10)}`)
        flow = qVal
        return
      }

      if (typeName === 'CTU' || typeName === 'CTD' || typeName === 'CTUD') {
        const qVal = Boolean(lookupWatchValue(watch, `${el.head}.Q`))
        const cvVal = Number(lookupWatchValue(watch, `${el.head}.CV`) ?? 0)
        const pvPin = el.pins.find((p) => p.name.toUpperCase() === 'PV')?.value
        const liveBadge = pvPin && pvPin !== '?' ? `CV ${Math.round(cvVal)}/${pvPin}` : `CV ${Math.round(cvVal)}`
        byElementKey.set(key, {
          inFlow: flow,
          outFlow: qVal,
          energized: flow || qVal,
          liveBadge,
        })
        sigParts.push(`${key}:${flow ? 1 : 0}${qVal ? 1 : 0}:${Math.round(cvVal)}`)
        flow = qVal
        return
      }

      // Math / MOVE / conversion box
      const outPin = el.pins.find((p) => p.out && p.value)
      const outVal = outPin?.value ? lookupWatchValue(watch, outPin.value) : undefined
      const liveBadge = outVal !== undefined ? `=${formatLiveTagValue(outVal)}` : undefined
      byElementKey.set(key, {
        inFlow: flow,
        outFlow: flow,
        energized: flow,
        liveBadge,
      })
      sigParts.push(`${key}:${flow ? 1 : 0}:${liveBadge ?? ''}`)
    })
    return flow
  }

  params.rungs.forEach((r, rIdx) => {
    const out = evalSeries(rIdx, r.elements, [], true)
    rungOutputFlow.push(out)
  })

  return {
    running: true,
    signature: sigParts.join('|'),
    byElementKey,
    rungOutputFlow,
  }
}

/**
 * Opens a parallel branch wrapping the selected element or contiguous range (`feature-plc-editor.md` §6.2),
 * or adds a new parallel path if the selection is already inside a branch.
 */
export function openParallelBranchOnSelection(
  rungs: readonly Rung[],
  sel: LadderSel,
  rangeCount = 1,
): LadderEdit<RungItem> {
  const rung = rungs[sel.rung]
  if (!rung) return { rungs: [...rungs], sel }
  const kind = selKind(sel)

  // If selection is on a branch or branch path directly, add a parallel path
  if (kind === 'path' || isBranch(elementAt(rungs, sel))) {
    return addPath(rungs, sel)
  }

  if (kind === 'rung') {
    const next = JSON.parse(JSON.stringify(rungs)) as Rung[]
    const targetRung = next[sel.rung]!
    if (targetRung.elements.length === 0) {
      const branch: RungBranchOf<RungItem> = { type: 'branch', paths: [[], []] }
      targetRung.elements.push(branch)
      return { rungs: next, sel: { rung: sel.rung, trail: [0, 1] } }
    }
    const existing = targetRung.elements.splice(0, targetRung.elements.length)
    const branch: RungBranchOf<RungItem> = { type: 'branch', paths: [existing, []] }
    targetRung.elements.push(branch)
    return { rungs: next, sel: { rung: sel.rung, trail: [0, 1] } }
  }

  // Wrap selected element (or contiguous range) in a new parallel branch
  const next = JSON.parse(JSON.stringify(rungs)) as Rung[]
  const home = sel.trail.slice(0, -1)
  const idx = sel.trail[sel.trail.length - 1]!
  let series: RungElement[] = next[sel.rung]!.elements
  for (let i = 0; i + 1 < home.length; i += 2) {
    const b = series[home[i]!]
    if (!isBranch(b)) return { rungs: [...rungs], sel }
    const p = b.paths[home[i + 1]!]
    if (!p) return { rungs: [...rungs], sel }
    series = p
  }
  const safeCount = Math.max(1, Math.min(rangeCount, series.length - idx))
  const wrapped = series.splice(idx, safeCount)
  const branch: RungBranchOf<RungItem> = { type: 'branch', paths: [wrapped, []] }
  series.splice(idx, 0, branch)
  return { rungs: next, sel: { rung: sel.rung, trail: [...home, idx, 1] } }
}

/**
 * Closes/collapses the enclosing parallel branch (`feature-plc-editor.md` §6.2):
 * if inside a branch path, removes that path (or collapses the 2-path branch back into series).
 */
export function closeParallelBranchOnSelection(
  rungs: readonly Rung[],
  sel: LadderSel,
): LadderEdit<RungItem> {
  const bTrail = branchOf(rungs, sel)
  if (!bTrail) return { rungs: [...rungs], sel }
  const kind = selKind(sel)
  if (kind === 'path') {
    return removeSelected(rungs, sel)
  }
  // If selection is on an element inside a path, remove the current path if empty or move selection to enclosing branch
  const pathTrail = sel.trail.slice(0, bTrail.length + 1)
  const branch = elementAt(rungs, { rung: sel.rung, trail: bTrail })
  if (!isBranch(branch)) return { rungs: [...rungs], sel }
  const pathIdx = pathTrail[pathTrail.length - 1]
  if (pathIdx !== undefined && branch.paths[pathIdx]?.length === 0) {
    return removeSelected(rungs, { rung: sel.rung, trail: pathTrail })
  }
  // Otherwise collapse the branch's last path (removing empty branch tail) or unwrap selection past branch
  const emptyIdx = branch.paths.findIndex((p) => p.length === 0)
  if (emptyIdx >= 0) {
    return removeSelected(rungs, { rung: sel.rung, trail: [...bTrail, emptyIdx] })
  }
  return removeSelected(rungs, { rung: sel.rung, trail: [...bTrail, branch.paths.length - 1] })
}

/** Formats a PLC address in TIA Portal style (`%I0.0` / `%Q0.0` / `%M10.0` / `%MW20`) for Siemens, native for Mitsubishi/Modbus. */
export function formatTiaDisplayAddress(address: string, brand: PlcBrand): string {
  const trimmed = address.trim()
  if (!trimmed || trimmed === '—' || trimmed.startsWith('HMI/') || trimmed.startsWith('%')) {
    return trimmed
  }
  if (brand === 'SIEMENS') {
    if (/^(?:I|Q|IW|QW|M|MW|MD)\d/i.test(trimmed)) {
      return `%${trimmed}`
    }
  }
  return trimmed
}

/** Splits a two-part rung comment (`首行标题\n次行起工艺/步序说明`) cleanly for TIA network headers. */
export function splitRungComment(comment: string): {
  readonly title: string
  readonly description: string
} {
  const normalized = comment.replace(/\r\n/g, '\n').trim()
  if (!normalized) return { title: '', description: '' }
  const idx = normalized.indexOf('\n')
  if (idx < 0) return { title: normalized, description: '' }
  return {
    title: normalized.slice(0, idx).trim(),
    description: normalized.slice(idx + 1).trim(),
  }
}

export function formatElementLabels(params: {
  readonly operand: string
  readonly varMap: ReadonlyMap<string, LadderVariableRow>
  readonly format: LadderDisplayFormat
  readonly brand?: PlcBrand
}): { readonly top: string; readonly bottom: string; readonly isUndefined: boolean; readonly chineseName: string; readonly addressText: string } {
  const op = params.operand.trim()
  if (!op || op === '?') {
    return { top: '?', bottom: '', isUndefined: false, chineseName: '', addressText: '' }
  }
  // Support FB output member syntax e.g. `t_step.Q`
  const baseName = op.includes('.') ? op.split('.')[0]! : op
  const suffix = op.includes('.') ? op.slice(baseName.length) : ''
  const row = params.varMap.get(baseName.toUpperCase())
  if (!row) {
    return { top: op, bottom: '未定义', isUndefined: true, chineseName: '', addressText: op }
  }
  const rawAddr = row.address && row.address !== '—' ? `${row.address}${suffix}` : `${op}`
  const addrText = params.brand ? formatTiaDisplayAddress(rawAddr, params.brand) : rawAddr
  const hasMeaningfulLabel =
    Boolean(row.deviceLabel) &&
    row.deviceLabel !== '内部中间变量' &&
    row.deviceLabel !== '软 PLC 内部分配'
  const chineseName = hasMeaningfulLabel ? `${row.deviceLabel}${suffix}` : op

  if (params.format === 'addr_only') {
    return { top: addrText, bottom: '', isUndefined: false, chineseName, addressText: addrText }
  }
  if (params.format === 'symbol_only') {
    return { top: op, bottom: '', isUndefined: false, chineseName, addressText: addrText }
  }
  // TIA Portal style: address (`%I0.0` / `M10.0`) on top + `"中文名"` below (or symbol fallback)
  return {
    top: addrText,
    bottom: `"${chineseName}"`,
    isUndefined: false,
    chineseName,
    addressText: addrText,
  }
}

export function extractBoxTypeName(
  el: Extract<RungItem, { type: 'box' }>,
  varTypes: ReadonlyMap<string, string>,
): string {
  return (
    el.resolved?.type ??
    (el.func ? el.head : varTypes.get(el.head.toUpperCase()) ?? el.head)
  ).toUpperCase()
}

export function getDisplayBoxTitle(typeName: string): string {
  if (typeName === 'MOVE') return 'MOV'
  return typeName
}

/**
 * Deterministic signature over the full runtime variable watch table so online
 * monitoring updates the variable table even when inputs/registers change that
 * are not currently referenced inside any ladder rung.
 */
export function computeLadderWatchSignature(
  watch: Readonly<Record<string, unknown>> | null | undefined,
): string {
  if (!watch) return 'null'
  const keys = Object.keys(watch).sort()
  if (keys.length === 0) return 'empty'
  let sig = ''
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]!
    const v = watch[k]
    const formatted = typeof v === 'boolean' ? (v ? '1' : '0') : String(v)
    sig += i === 0 ? `${k}=${formatted}` : `|${k}=${formatted}`
  }
  return sig
}
