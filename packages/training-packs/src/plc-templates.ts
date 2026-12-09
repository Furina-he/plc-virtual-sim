import {
  generateDefaultIoTemplate,
  generateDefaultModbusHmiAddress,
  MODBUS_BRAND_PRESETS,
  parsePlcAddress,
  type ModbusBrandPreset,
  type PlcBrand,
  type PlcTargetProfile,
  type SceneSignalPort,
} from '@plc-sim/core'

export interface PlcTemplateHmiBinding {
  readonly regIndex: number
  readonly name: string
  readonly siemensAddress: string
  readonly mitsubishiAddress: string
  readonly direction: 'HMI_TO_PLC' | 'PLC_TO_HMI' | 'BIDIRECTIONAL'
  readonly unit?: string
}

export interface PlcTemplatePackageInput {
  readonly sceneId: string
  readonly title: string
  readonly brand: PlcBrand
  readonly targetProfile: PlcTargetProfile
  readonly ports: readonly SceneSignalPort[]
  readonly hmiBindings?: readonly PlcTemplateHmiBinding[]
  readonly demoStSource?: string
  readonly mitsubishiPhysicalInputArea?: 'M' | 'X_EXT'
  readonly modbusPreset?: ModbusBrandPreset
  readonly modbusZeroBased?: boolean
  readonly customIoMappings?: readonly { readonly portId: string; readonly plcAddress: string }[]
}

export interface PlcTemplateTagRow {
  readonly symbol: string
  readonly kind: 'DI' | 'DO' | 'AI' | 'AO' | 'HMI_REG'
  readonly dataType: 'Bool' | 'Int'
  readonly plcAddress: string
  readonly comment: string
}

export interface PlcTemplateFileArtifact {
  readonly filename: string
  readonly mime: string
  readonly content: string
}

export interface PlcOfflineTemplatePackage {
  readonly sceneId: string
  readonly title: string
  readonly brand: PlcBrand
  readonly targetProfile: PlcTargetProfile
  readonly rows: readonly PlcTemplateTagRow[]
  readonly programFile: PlcTemplateFileArtifact
  readonly tagTableCsvFile: PlcTemplateFileArtifact
  readonly setupChecklistFile: PlcTemplateFileArtifact
}

function escapeCsvCell(text: string): string {
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`
  }
  return text
}

function sanitizeIdentifier(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_]/g, '_')
}

/**
 * Detects the built-in soft PLC's internal `LADDER ... END_LADDER` text dialect so it is
 * never emitted verbatim as IEC 61131-3 ST / Siemens SCL in external vendor template files.
 */
export function isInternalLadderDialect(source: string | undefined): boolean {
  if (!source) return false
  return /(^|\r?\n)\s*LADDER\b/i.test(source) && /(^|\r?\n)\s*END_LADDER\b/i.test(source)
}

function resolveSafeTemplateStSource(
  sceneId: string,
  brand: PlcBrand,
  rawSource: string | undefined,
): string | null {
  const trimmed = rawSource?.trim()
  if (!trimmed) return null
  if (isInternalLadderDialect(trimmed)) {
    throw new Error(
      `invalid_offline_template_st:${sceneId}:${brand}:internal_ladder_dialect_forbidden`,
    )
  }
  if (brand === 'MODBUS') {
    return trimmed.replace(/\bDINT#27648\b/g, 'DINT#10000').replace(/\b27648\b/g, '10000')
  }
  if (brand === 'MITSUBISHI') {
    return trimmed.replace(/\bDINT#27648\b/g, 'DINT#4000').replace(/\b27648\b/g, '4000')
  }
  return trimmed
}

interface ParsedIecStSections {
  readonly inputs: readonly { readonly name: string; readonly type: string }[]
  readonly outputs: readonly { readonly name: string; readonly type: string }[]
  readonly statics: readonly { readonly name: string; readonly type: string }[]
  readonly bodyLines: readonly string[]
}

const SCL_KEYWORDS = new Set([
  'IF', 'THEN', 'ELSIF', 'ELSE', 'END_IF',
  'CASE', 'OF', 'END_CASE',
  'FOR', 'TO', 'BY', 'DO', 'END_FOR',
  'WHILE', 'END_WHILE', 'REPEAT', 'UNTIL', 'END_REPEAT',
  'AND', 'OR', 'XOR', 'NOT', 'MOD',
  'TRUE', 'FALSE', 'IN', 'PT', 'Q', 'ET', 'CU', 'R', 'PV', 'CV',
  'BOOL', 'INT', 'DINT', 'REAL', 'TIME', 'TON', 'TOF', 'CTU',
])

function mapIecTypeToSiemensScl(rawType: string): string {
  const upper = rawType.trim().toUpperCase()
  if (upper === 'TON') return 'TON_TIME'
  if (upper === 'TOF') return 'TOF_TIME'
  if (upper === 'CTU') return 'CTU_INT'
  if (upper === 'BOOL') return 'Bool'
  if (upper === 'INT') return 'Int'
  if (upper === 'DINT') return 'DInt'
  if (upper === 'REAL') return 'Real'
  if (upper === 'TIME') return 'Time'
  return rawType.trim()
}

function parseIecStProgramSections(stSource: string): ParsedIecStSections {
  const inputs: { name: string; type: string }[] = []
  const outputs: { name: string; type: string }[] = []
  const statics: { name: string; type: string }[] = []
  const bodyLines: string[] = []

  type Section = 'NONE' | 'VAR_INPUT' | 'VAR_OUTPUT' | 'VAR' | 'BODY'
  let section: Section = 'NONE'

  for (const rawLine of stSource.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (/^PROGRAM\b/i.test(trimmed)) {
      section = 'NONE'
      continue
    }
    if (/^END_PROGRAM\b/i.test(trimmed)) {
      break
    }
    if (/^VAR_INPUT\b/i.test(trimmed)) {
      section = 'VAR_INPUT'
      continue
    }
    if (/^VAR_OUTPUT\b/i.test(trimmed)) {
      section = 'VAR_OUTPUT'
      continue
    }
    if (/^VAR\b/i.test(trimmed)) {
      section = 'VAR'
      continue
    }
    if (/^END_VAR\b/i.test(trimmed)) {
      section = 'BODY'
      continue
    }

    if (section === 'VAR_INPUT' || section === 'VAR_OUTPUT' || section === 'VAR') {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([A-Za-z_][A-Za-z0-9_]*)\s*;?/.exec(trimmed)
      if (m) {
        const entry = { name: m[1]!, type: m[2]! }
        if (section === 'VAR_INPUT') inputs.push(entry)
        else if (section === 'VAR_OUTPUT') outputs.push(entry)
        else statics.push(entry)
      }
      continue
    }

    if (section === 'BODY') {
      bodyLines.push(rawLine)
    }
  }

  return { inputs, outputs, statics, bodyLines }
}

function prefixLocalSclIdentifiers(line: string, localNames: ReadonlySet<string>): string {
  // Convert IEC (* ... *) inline comments to SCL // comments first
  const commentConverted = line.replace(/\(\*([\s\S]*?)\*\)/g, '//$1')
  const commentIdx = commentConverted.indexOf('//')
  const codePart = commentIdx >= 0 ? commentConverted.slice(0, commentIdx) : commentConverted
  const commentPart = commentIdx >= 0 ? commentConverted.slice(commentIdx) : ''

  // Prefix declared FB parameter/static identifiers with `#`, skipping member pins (`.Q`), time literals (`T#300ms`), and named call pins (`IN :=`)
  const rewritten = codePart.replace(
    /(?<![A-Za-z0-9_#.])([A-Za-z_][A-Za-z0-9_]*)(?!\s*#)(?!\s*:=|\s*=>)/g,
    (match, ident: string) => {
      if (SCL_KEYWORDS.has(ident.toUpperCase())) return match
      return localNames.has(ident) ? `#${ident}` : match
    },
  )
  // Also prefix LHS targets of assignments (`foo := ...` -> `#foo := ...`) when `foo` is a local var and NOT a named call pin inside `(...)`
  const withLhs = rewritten.replace(
    /(^|[\s;])([A-Za-z_][A-Za-z0-9_]*)(\s*:=)/g,
    (full, lead: string, ident: string, op: string) => {
      if (SCL_KEYWORDS.has(ident.toUpperCase())) return full
      return localNames.has(ident) ? `${lead}#${ident}${op}` : full
    },
  )
  return `${withLhs}${commentPart}`
}

function buildSiemensSclProgram(
  sceneId: string,
  title: string,
  targetProfile: PlcTargetProfile,
  rows: readonly PlcTemplateTagRow[],
  demoStSource?: string,
): string {
  const safeScene = sanitizeIdentifier(sceneId)
  const ioRows = rows.filter((r) => r.kind !== 'HMI_REG')
  const hmiRows = rows.filter((r) => r.kind === 'HMI_REG')
  const safeSt = resolveSafeTemplateStSource(sceneId, 'SIEMENS', demoStSource)
  const parsed = safeSt ? parseIecStProgramSections(safeSt) : null

  const rowSymbolSet = new Set(rows.map((r) => r.symbol))
  const hmiInputSymbols = rows.filter((r) => r.kind === 'HMI_REG').map((r) => r.symbol)
  const localNames = new Set<string>()
  if (parsed) {
    for (const d of [...parsed.inputs, ...parsed.outputs, ...parsed.statics]) {
      localNames.add(d.name)
    }
  }

  const lines: string[] = [
    `// ============================================================================`,
    `// PLC Virtual Simulation — Siemens TIA Portal Executable SCL Offline Template`,
    `// Scene   : ${sceneId} (${title})`,
    `// Profile : ${targetProfile === 'PHYSICAL_PLC' ? 'PHYSICAL_PLC (Onboard Overwrite-Safe I10.0+ / IW96+)' : 'SIMULATOR (S7-PLCSIM / NetToPLCSim I0.0+ / IW64+)'}`,
    `// Usage   : 1) Import *_tags.csv into PLC Tags  2) Add External Source -> Generate Blocks`,
    `// ============================================================================`,
    ``,
    `FUNCTION_BLOCK "FB_${safeScene}"`,
    `{ S7_Optimized_Access := 'FALSE' }`,
    `VERSION : 0.1`,
  ]

  if (parsed && parsed.inputs.length > 0) {
    lines.push(`   VAR_INPUT`)
    for (const d of parsed.inputs) {
      lines.push(`      ${d.name} : ${mapIecTypeToSiemensScl(d.type)};`)
    }
    lines.push(`   END_VAR`)
  }
  if (parsed && parsed.outputs.length > 0) {
    lines.push(`   VAR_OUTPUT`)
    for (const d of parsed.outputs) {
      lines.push(`      ${d.name} : ${mapIecTypeToSiemensScl(d.type)};`)
    }
    lines.push(`   END_VAR`)
  }
  if (parsed && parsed.statics.length > 0) {
    lines.push(`   VAR`)
    for (const d of parsed.statics) {
      lines.push(`      ${d.name} : ${mapIecTypeToSiemensScl(d.type)};`)
    }
    lines.push(`   END_VAR`)
  }

  lines.push(`BEGIN`)
  if (parsed && parsed.bodyLines.some((l) => l.trim().length > 0)) {
    for (const rawLine of parsed.bodyLines) {
      const trimmed = rawLine.trim()
      if (!trimmed) {
        lines.push(``)
        continue
      }
      lines.push(`   ${prefixLocalSclIdentifiers(rawLine, localNames)}`)
    }
  } else {
    lines.push(`   ; // Add custom SCL control logic here`)
  }
  lines.push(`END_FUNCTION_BLOCK`, ``)

  // Instance Data Block matching FB_<safeScene>
  lines.push(
    `DATA_BLOCK "DB_${safeScene}"`,
    `{ S7_Optimized_Access := 'FALSE' }`,
    `VERSION : 0.1`,
    `NON_RETAIN`,
    `"FB_${safeScene}"`,
    `BEGIN`,
    `END_DATA_BLOCK`,
    ``,
    `ORGANIZATION_BLOCK "Main"`,
    `{ S7_Optimized_Access := 'FALSE' }`,
    `VERSION : 0.1`,
    `BEGIN`,
    `   // Symbolic I/O Tag Bindings (${ioRows.length} scene ports, ${hmiRows.length} HMI registers)`,
  )

  for (const row of rows) {
    lines.push(
      `   //   "${row.symbol}"  <=>  ${row.plcAddress}  [${row.kind}/${row.dataType}]  ${row.comment}`,
    )
  }

  // Bind FB inputs & outputs cleanly to exported CSV PLC tags inside Main OB1
  const callArgs: string[] = []
  if (parsed) {
    let hmiCursor = 0
    for (const inp of parsed.inputs) {
      if (rowSymbolSet.has(inp.name)) {
        callArgs.push(`      ${inp.name} := "${inp.name}"`)
      } else if (inp.name.startsWith('hmi_') && hmiCursor < hmiInputSymbols.length) {
        callArgs.push(`      ${inp.name} := "${hmiInputSymbols[hmiCursor++]!}"`)
      }
    }
    for (const outp of parsed.outputs) {
      if (rowSymbolSet.has(outp.name)) {
        callArgs.push(`      ${outp.name} => "${outp.name}"`)
      }
    }
  }

  lines.push(``)
  if (callArgs.length > 0) {
    lines.push(`   "DB_${safeScene}"(`)
    callArgs.forEach((arg, idx) => {
      lines.push(`${arg}${idx < callArgs.length - 1 ? ',' : ''}`)
    })
    lines.push(`   );`)
  } else {
    lines.push(`   "DB_${safeScene}"();`)
  }
  lines.push(`END_ORGANIZATION_BLOCK`, ``)

  return lines.join('\r\n')
}

function buildSiemensTagTableCsv(sceneId: string, rows: readonly PlcTemplateTagRow[]): string {
  const header =
    'Name,Path,Data Type,Logical Address,Comment,Hmi Visible,Hmi Accessible,Hmi Writeable,Typeobject ID,Version ID'
  const tagTablePath = `PLC_${sanitizeIdentifier(sceneId)}`
  const lines = [header]
  for (const row of rows) {
    const logicalAddr = row.plcAddress.startsWith('%') ? row.plcAddress : `%${row.plcAddress}`
    lines.push(
      [
        escapeCsvCell(row.symbol),
        escapeCsvCell(tagTablePath),
        row.dataType,
        escapeCsvCell(logicalAddr),
        escapeCsvCell(row.comment),
        'True',
        'True',
        'True',
        '',
        '',
      ].join(','),
    )
  }
  return `${lines.join('\r\n')}\r\n`
}

function buildSiemensChecklistMd(
  sceneId: string,
  title: string,
  targetProfile: PlcTargetProfile,
  rows: readonly PlcTemplateTagRow[],
): string {
  const isPhys = targetProfile === 'PHYSICAL_PLC'
  const lines = [
    `# ${sceneId} · ${title} — 西门子 TIA Portal 离线模板配置清单`,
    ``,
    `- **目标运行环境**：\`${isPhys ? 'PHYSICAL_PLC（实体 S7-1200 / S7-1500 / S7-200 SMART 真机）' : 'SIMULATOR（S7-PLCSIM / NetToPLCSim / PLCSIM Advanced）'}\``,
    `- **I/O 端口总数**：${rows.length} 项（已全部通过 \`parsePlcAddress('SIEMENS')\` 规范校验）`,
    ``,
    `## 1. 导入步骤`,
    `1. 在 TIA Portal 左侧项目树打开 **PLC 变量 → 显示所有变量**，点击工具栏「导入」选择本包的 \`*_tags.csv\` 文件（确保先建立全部符号与绝对地址）。`,
    `2. 在 **外部源文件 → 添加新外部文件** 中导入本包的 \`*.scl\` 模板文件，右键选择「**从源生成块**」，系统将自动生成可执行的 \`FB_${sanitizeIdentifier(sceneId)}\`、实例背景数据块 \`DB_${sanitizeIdentifier(sceneId)}\` 以及调用它的 \`Main [OB1]\`。`,
    `3. 如为 \`SIMULATOR\` 模式，请先按下方第 2 节将 DI / AI 模块的 **过程映像（Process image）设为 \`None\`**，再编译下载并切换 CPU 至 **RUN**。`,
    ``,
    `## 2. 必查硬件与通讯设置`,
    isPhys
      ? `- **防止实体机扫描清零（关键）**：本模板已将虚拟传感器输入自动偏移至 \`%I10.0+\`、虚拟模拟量输入偏移至 \`%IW96+\`，避免实体 S7-1200 CPU 扫描周期初覆盖板载 \`%I0.0~%I1.7\` 及 \`%IW64/%IW66\`。`
      : `- **过程映像分区置空（关键）**：使用 \`S7-PLCSIM\` / \`NetToPLCSim\` 仿真时，在设备组态中选中 DI / AI 模块 → 属性 → **过程映像（Process image）设为 \`None\`**，确保虚拟仿真软件写入的传感器信号不被空输入映像清零。`,
    `- **允许 PUT/GET 通讯**：CPU 属性 → **保护与安全 → 连接机制** → 勾选「**允许来自远程对象的 PUT/GET 通信访问**」。`,
    `- **关闭优化的块访问**：如使用自定义 DB 块与 HMI 交互，请右键 DB 属性取消勾选「优化的块访问（Optimized block access）」。`,
    `- **机架 / 槽位**：S7-1200 / S7-1500 默认 \`Rack = 0, Slot = 1\`，TCP 端口 \`102\`。`,
    ``,
    `## 3. 地址分配明细表`,
    `| 符号名 | 类型 | 数据类型 | 逻辑地址 | 说明 |`,
    `| :--- | :--- | :--- | :--- | :--- |`,
    ...rows.map(
      (r) => `| \`${r.symbol}\` | ${r.kind} | ${r.dataType} | \`${r.plcAddress}\` | ${r.comment} |`,
    ),
    ``,
  ]
  return lines.join('\n')
}

function buildMitsubishiStProgram(
  sceneId: string,
  title: string,
  targetProfile: PlcTargetProfile,
  rows: readonly PlcTemplateTagRow[],
  demoStSource?: string,
): string {
  const lines = [
    `(* ============================================================================ *)`,
    `(* PLC Virtual Simulation — Mitsubishi GX Works2 / GX Works3 ST Template       *)`,
    `(* Scene   : ${sceneId} (${title})                                             *)`,
    `(* Profile : ${targetProfile === 'PHYSICAL_PLC' ? 'PHYSICAL_PLC (M100+ / X100+ Overwrite-Safe)' : 'SIMULATOR (GX Simulator2 Octal X000+/Y000+)'} *)`,
    `(* Note    : X/Y devices are strictly OCTAL (0..7, no 8 or 9).                 *)`,
    `(* ============================================================================ *)`,
    ``,
    `(* Global Device Binding Reference *)`,
  ]
  for (const row of rows) {
    lines.push(
      `(*   ${row.plcAddress.padEnd(8)}  [${row.kind}/${row.dataType}]  ${row.symbol} — ${row.comment} *)`,
    )
  }
  const safeSt = resolveSafeTemplateStSource(sceneId, 'MITSUBISHI', demoStSource)
  lines.push(
    ``,
    `(* Reference IEC 61131-3 ST Program Body *)`,
    ...(safeSt ?? '(* Paste or adapt student FX3U/FX5U ST logic here *)').split(/\r?\n/),
    ``,
  )
  return lines.join('\r\n')
}

function buildMitsubishiCommentCsv(rows: readonly PlcTemplateTagRow[]): string {
  const lines = ['Device Name,Label,Comment']
  for (const row of rows) {
    lines.push(
      [
        escapeCsvCell(row.plcAddress),
        escapeCsvCell(row.symbol),
        escapeCsvCell(`${row.kind}: ${row.comment}`),
      ].join(','),
    )
  }
  return `${lines.join('\r\n')}\r\n`
}

function buildMitsubishiChecklistMd(
  sceneId: string,
  title: string,
  targetProfile: PlcTargetProfile,
  rows: readonly PlcTemplateTagRow[],
): string {
  const isPhys = targetProfile === 'PHYSICAL_PLC'
  const lines = [
    `# ${sceneId} · ${title} — 三菱 GX Works2 / GX Works3 离线模板配置清单`,
    ``,
    `- **目标运行环境**：\`${isPhys ? 'PHYSICAL_PLC（实体 FX5U / FX3U-ENET / Q 系列）' : 'SIMULATOR（GX Simulator2 + MX Component 逻辑站）'}\``,
    `- **软元件总数**：${rows.length} 项（已全部通过 \`parsePlcAddress('MITSUBISHI')\` 纯八进制 X/Y 校验）`,
    ``,
    `## 1. 导入步骤`,
    `1. 在 GX Works2 / GX Works3 中打开 **软元件注释（Device Comment）**，选择「从 CSV 文件读取」导入本包的 \`*_comments.csv\`。`,
    `2. 新建 ST 语言程序 POU，参考本包 \`*.st\` 中的软元件映射与控制逻辑完成编译下载。`,
    ``,
    `## 2. 必查通讯与编址规范`,
    `- **X/Y 纯八进制硬规则**：三菱 FX 系列 \`X/Y\` 仅允许 \`0~7\`，逢八进一（\`X007\` 的下一位是 \`X010\`，严禁出现 \`X008/X009\`）。`,
    isPhys
      ? `- **防止实体机覆盖物理输入**：本模板已将虚拟传感器输入偏移至 \`M100+\`（或未插扩展高地址 \`X100+\`），避免实体 FX PLC 扫描周期清零 \`X000~X017\`；以太网请开启 **SLMP (MC 3E Binary) 端口 5000** 或 **Modbus TCP 端口 502**。`
      : `- **MX Component 逻辑站配置**：打开 Communication Setup Utility 新建逻辑站号 \`Station #1\` 指向 \`GX Simulator2 (FXCPU)\`。本软件 .NET Sidecar 会自动识别 64 位 \`MX v5\` 或由独立 \`x86 STA\` 代理进程隔离调用 32 位 \`MX v4\`。`,
    ``,
    `## 3. 软元件分配明细表`,
    `| 软元件 | 变量标签 | 类型 | 数据类型 | 说明 |`,
    `| :--- | :--- | :--- | :--- | :--- |`,
    ...rows.map(
      (r) => `| \`${r.plcAddress}\` | \`${r.symbol}\` | ${r.kind} | ${r.dataType} | ${r.comment} |`,
    ),
    ``,
  ]
  return lines.join('\n')
}

/**
 * Converts a canonical Modbus address (`C0`, `DI4`, `IR10`, `HR200`) into 5-digit/6-digit
 * Modicon notation (`00001`, `10005`, `30011`, `40201`) for PLC tools expecting Modicon tables.
 */
export function formatModbusModiconAddress(canonicalAddress: string): string {
  const m = /^(C|DI|IR|HR)(\d+)$/.exec(canonicalAddress.trim().toUpperCase())
  if (!m) return canonicalAddress
  const area = m[1]!
  const offset = Number.parseInt(m[2]!, 10)
  const oneBased = offset + 1
  const prefix = area === 'C' ? '0' : area === 'DI' ? '1' : area === 'IR' ? '3' : '4'
  const width = oneBased >= 10000 ? 5 : 4
  return `${prefix}${String(oneBased).padStart(width, '0')}`
}

/**
 * Maps a canonical Modbus address (`C0`, `HR4096`, etc.) back to the native PLC soft-element
 * syntax of the selected brand preset (Inovance AutoShop `M/D`, Xinje XDPPro `M/D`,
 * Delta ISPSoft `M/Y/D`, Schneider `%M/%MW`, CODESYS, Siemens MB_SERVER, Mitsubishi FX5U).
 */
export function resolveModbusVendorSoftElement(
  preset: ModbusBrandPreset,
  canonicalAddress: string,
): string {
  const m = /^(C|DI|IR|HR)(\d+)$/.exec(canonicalAddress.trim().toUpperCase())
  if (!m) return canonicalAddress
  const area = m[1]!
  const offset = Number.parseInt(m[2]!, 10)

  switch (preset) {
    case 'INOVANCE':
    case 'XINJE':
      if (area === 'C') return `M${offset}`
      if (area === 'DI') return `X${offset}`
      if (area === 'HR') return `D${offset}`
      return `SD${offset}`
    case 'DELTA':
      if (area === 'C') {
        if (offset >= 2048) return `M${offset - 2048}`
        if (offset >= 1280 && offset < 1536) return `Y${(offset - 1280).toString(8)}`
        return `C${offset}`
      }
      if (area === 'HR') {
        return offset >= 4096 ? `D${offset - 4096}` : `HR${offset}`
      }
      return canonicalAddress
    case 'SCHNEIDER':
      if (area === 'C') return `%M${offset}`
      if (area === 'DI') return `%I0.${offset}`
      if (area === 'HR') return `%MW${offset}`
      return `%IW${offset}`
    case 'CODESYS':
      if (area === 'C') return `GVL.Coil_${offset}`
      if (area === 'DI') return `GVL.DI_${offset}`
      if (area === 'HR') return `GVL.HR_${offset}`
      return `GVL.IR_${offset}`
    case 'SIEMENS_MB':
      if (area === 'C') return `DB_MB.Coil[${offset}]`
      if (area === 'HR') return `DB_MB.HR[${offset}]`
      return canonicalAddress
    case 'MITSUBISHI_FX5U':
      if (area === 'C') {
        if (offset >= 8192) return `M${offset - 8192}`
        if (offset >= 1024 && offset < 2048) {
          return `X${(offset - 1024).toString(8).padStart(3, '0')}`
        }
        return `Y${offset.toString(8).padStart(3, '0')}`
      }
      if (area === 'HR') return `D${offset}`
      return canonicalAddress
    case 'STANDARD':
    default:
      return canonicalAddress
  }
}

interface ModbusVendorExportProfile {
  readonly softwareTitle: string
  readonly softElementColLabel: string
  readonly csvFilename: string
  readonly programFilename: string
  readonly checklistFilename: string
  readonly csvContent: string
  readonly importSteps: readonly string[]
}

function buildModbusVendorExportProfile(
  slug: string,
  preset: ModbusBrandPreset,
  presetLabel: string,
  rows: readonly PlcTemplateTagRow[],
): ModbusVendorExportProfile {
  switch (preset) {
    case 'INOVANCE': {
      const lines = ['VariableName,Address,DataType,ModbusAddress,ModiconAddress,Direction,Comment']
      for (const r of rows) {
        const soft = resolveModbusVendorSoftElement('INOVANCE', r.plcAddress)
        const dt = r.dataType === 'Bool' ? 'BOOL' : 'INT'
        lines.push(
          [
            escapeCsvCell(r.symbol),
            escapeCsvCell(soft),
            dt,
            escapeCsvCell(r.plcAddress),
            escapeCsvCell(formatModbusModiconAddress(r.plcAddress)),
            r.kind,
            escapeCsvCell(r.comment),
          ].join(','),
        )
      }
      return {
        softwareTitle: '汇川 AutoShop（H3U / H5U / Easy / AM）',
        softElementColLabel: '汇川软元件',
        csvFilename: `${slug}_inovance_autoshop_vars.csv`,
        programFilename: `${slug}_inovance_autoshop.st`,
        checklistFilename: `${slug}_inovance_autoshop_setup.md`,
        csvContent: `${lines.join('\r\n')}\r\n`,
        importSteps: [
          '打开 **汇川 AutoShop**，在左侧工程树进入「以太网配置 / Modbus TCP 从站」，启用本机以太网口 Modbus TCP Server（默认端口 `502`、站号 `1`）。',
          '进入「全局变量表 / 软元件注释」点击 **导入 CSV**，导入本包 `*_inovance_autoshop_vars.csv`（已将 `C0+ → M0+`、`C100+ → M100+`、`HR0+ → D0+` 对齐）。',
          '新建梯形图（LD）或 ST 程序块，参考 `*_inovance_autoshop.st` 编写控制逻辑并下载至 PLC 置 `RUN`；仿真软件选择「通用 Modbus TCP → 汇川预设」即可联调。',
        ],
      }
    }
    case 'XINJE': {
      const lines = ['Element,Alias,DataType,ModbusAddress,ModiconAddress,Direction,Comment']
      for (const r of rows) {
        const soft = resolveModbusVendorSoftElement('XINJE', r.plcAddress)
        const dt = r.dataType === 'Bool' ? 'BIT' : 'INT16'
        lines.push(
          [
            escapeCsvCell(soft),
            escapeCsvCell(r.symbol),
            dt,
            escapeCsvCell(r.plcAddress),
            escapeCsvCell(formatModbusModiconAddress(r.plcAddress)),
            r.kind,
            escapeCsvCell(r.comment),
          ].join(','),
        )
      }
      return {
        softwareTitle: '信捷 XDPPro（XD / XL / XDM）',
        softElementColLabel: '信捷软元件',
        csvFilename: `${slug}_xinje_xdppro_comments.csv`,
        programFilename: `${slug}_xinje_xdppro.st`,
        checklistFilename: `${slug}_xinje_xdppro_setup.md`,
        csvContent: `${lines.join('\r\n')}\r\n`,
        importSteps: [
          '打开 **信捷 XDPPro**，进入「PLC 串口/网口配置 → 以太网（NET）」，设置 PLC IP 并开启 **Modbus TCP 从站**（端口 `502`、站号 `1`）。',
          '打开「软元件注释 / 自由标签」导入本包 `*_xinje_xdppro_comments.csv`（默认 `M0+ → C0+`、`M100+ → C100+`、`D0+ → HR0+`）。',
          '注意信捷部分机型如采用 `M` 区高址或扩展网口模块，请核对软元件 Modbus 映射表，再参考 `*_xinje_xdppro.st` 下载运行。',
        ],
      }
    }
    case 'DELTA': {
      const lines = ['Identifier,Address,Type,ModbusAddress,ModiconAddress,Direction,Comment']
      for (const r of rows) {
        const soft = resolveModbusVendorSoftElement('DELTA', r.plcAddress)
        const dt = r.dataType === 'Bool' ? 'BOOL' : 'INT'
        lines.push(
          [
            escapeCsvCell(r.symbol),
            escapeCsvCell(soft),
            dt,
            escapeCsvCell(r.plcAddress),
            escapeCsvCell(formatModbusModiconAddress(r.plcAddress)),
            r.kind,
            escapeCsvCell(r.comment),
          ].join(','),
        )
      }
      return {
        softwareTitle: '台达 ISPSoft / WPLSoft（DVP / AS）',
        softElementColLabel: '台达软元件',
        csvFilename: `${slug}_delta_ispsoft_symbols.csv`,
        programFilename: `${slug}_delta_ispsoft.st`,
        checklistFilename: `${slug}_delta_ispsoft_setup.md`,
        csvContent: `${lines.join('\r\n')}\r\n`,
        importSteps: [
          '打开 **台达 ISPSoft**（或 WPLSoft），在「HWCONFIG → 以太网设置」中配置 PLC IP 并启用 **Modbus TCP Server**（端口 `502`、站号 `1`）。',
          '在「全局符号表（Global Symbols）」导入本包 `*_delta_ispsoft_symbols.csv`（已按台达标准偏移映射：`M0→C2048`、`Y0→C1280` 八进制、`D0→HR4096`、`D100→HR4196`、`D200→HR4296`）。',
          '若为台达 AS 系列新架构且自定义了 Modbus 映射区，可在仿真软件「I/O 映射表」直接改绑对应 `C/HR` 地址后联调。',
        ],
      }
    }
    case 'SCHNEIDER': {
      const lines = ['Symbol,Address,DataType,ModbusAddress,ModiconAddress,Direction,Comment']
      for (const r of rows) {
        const soft = resolveModbusVendorSoftElement('SCHNEIDER', r.plcAddress)
        const dt = r.dataType === 'Bool' ? 'BOOL' : 'INT'
        lines.push(
          [
            escapeCsvCell(r.symbol),
            escapeCsvCell(soft),
            dt,
            escapeCsvCell(r.plcAddress),
            escapeCsvCell(formatModbusModiconAddress(r.plcAddress)),
            r.kind,
            escapeCsvCell(r.comment),
          ].join(','),
        )
      }
      return {
        softwareTitle: '施耐德 EcoStruxure Machine Expert（M200 / M221 / M241）',
        softElementColLabel: '施耐德地址',
        csvFilename: `${slug}_schneider_modbus_vars.csv`,
        programFilename: `${slug}_schneider_modbus.st`,
        checklistFilename: `${slug}_schneider_modbus_setup.md`,
        csvContent: `${lines.join('\r\n')}\r\n`,
        importSteps: [
          '打开 **EcoStruxure Machine Expert**，在以太网口属性中勾选「启用 Modbus TCP 服务器」（默认端口 `502`、Unit ID `1`）。',
          '导入或对照 `*_schneider_modbus_vars.csv` 将 `%M0+ / %M100+ / %MW0+` 绑定到程序变量，下载并置控制器为 `RUN`。',
        ],
      }
    }
    case 'CODESYS': {
      const lines = ['Variable,ModbusAddress,ModiconAddress,Direction,DataType,Comment']
      for (const r of rows) {
        lines.push(
          [
            escapeCsvCell(resolveModbusVendorSoftElement('CODESYS', r.plcAddress)),
            escapeCsvCell(r.plcAddress),
            escapeCsvCell(formatModbusModiconAddress(r.plcAddress)),
            r.kind,
            r.dataType === 'Bool' ? 'BOOL' : 'INT',
            escapeCsvCell(r.comment),
          ].join(','),
        )
      }
      return {
        softwareTitle: 'CODESYS V3 软 PLC（Modbus TCP Server Device）',
        softElementColLabel: 'CODESYS 变量',
        csvFilename: `${slug}_codesys_modbus_vars.csv`,
        programFilename: `${slug}_codesys_modbus.st`,
        checklistFilename: `${slug}_codesys_modbus_setup.md`,
        csvContent: `${lines.join('\r\n')}\r\n`,
        importSteps: [
          '在 CODESYS 设备树中添加 `Ethernet → ModbusTCP_Server_Device`（端口 `502`），设置足够的 Coils 与 Holding Registers 长度（至少覆盖 `C0..C127` 与 `HR0..HR255`）。',
          '参照 `*_codesys_modbus_vars.csv` 在 `ModbusTCP_Server_Device I/O Mapping` 中绑定变量并启动软 PLC 运行。',
        ],
      }
    }
    case 'SIEMENS_MB': {
      const lines = ['DbTag,ModbusAddress,ModiconAddress,Direction,DataType,Comment']
      for (const r of rows) {
        lines.push(
          [
            escapeCsvCell(resolveModbusVendorSoftElement('SIEMENS_MB', r.plcAddress)),
            escapeCsvCell(r.plcAddress),
            escapeCsvCell(formatModbusModiconAddress(r.plcAddress)),
            r.kind,
            r.dataType,
            escapeCsvCell(r.comment),
          ].join(','),
        )
      }
      return {
        softwareTitle: '西门子 TIA Portal（MB_SERVER 指令）',
        softElementColLabel: 'MB_SERVER DB 标签',
        csvFilename: `${slug}_siemens_mbserver_vars.csv`,
        programFilename: `${slug}_siemens_mbserver.st`,
        checklistFilename: `${slug}_siemens_mbserver_setup.md`,
        csvContent: `${lines.join('\r\n')}\r\n`,
        importSteps: [
          '在博途中调用 `MB_SERVER` 指令（本地端口 `502`），将 `MB_HOLD_REG` 指向非优化全局 DB 数组（覆盖 `HR0..HR255`）。',
          '对照 `*_siemens_mbserver_vars.csv` 完成 DB 字/位映射；若可直连西门子 S7 协议（端口 `102`），建议优先使用原生「西门子实体 PLC 以太网」通道。',
        ],
      }
    }
    case 'MITSUBISHI_FX5U': {
      const lines = ['Device,Symbol,DataType,ModbusAddress,ModiconAddress,Direction,Comment']
      for (const r of rows) {
        lines.push(
          [
            escapeCsvCell(resolveModbusVendorSoftElement('MITSUBISHI_FX5U', r.plcAddress)),
            escapeCsvCell(r.symbol),
            r.dataType === 'Bool' ? 'Bit' : 'Word',
            escapeCsvCell(r.plcAddress),
            escapeCsvCell(formatModbusModiconAddress(r.plcAddress)),
            r.kind,
            escapeCsvCell(r.comment),
          ].join(','),
        )
      }
      return {
        softwareTitle: '三菱 GX Works3（FX5U 内置 Modbus/TCP）',
        softElementColLabel: 'FX5U 软元件',
        csvFilename: `${slug}_fx5u_modbus_vars.csv`,
        programFilename: `${slug}_fx5u_modbus.st`,
        checklistFilename: `${slug}_fx5u_modbus_setup.md`,
        csvContent: `${lines.join('\r\n')}\r\n`,
        importSteps: [
          '在 GX Works3「模块参数 → 以太网端口 → 对象设备连接配置」中拖入 `MODBUS/TCP 连接设备`（端口 `502`）并启用默认软元件分配（`M0→C8192`、`Y0→C0`、`D100→HR100`）。',
          '对照 `*_fx5u_modbus_vars.csv` 导入软元件注释并下载程序运行；若已开启 SLMP 端口 `5000`，亦可直接使用原生「三菱实体 PLC 以太网」通道。',
        ],
      }
    }
    case 'STANDARD':
    default: {
      const lines = ['ModbusAddress,ModiconAddress,Symbol,Direction,DataType,Comment']
      for (const r of rows) {
        lines.push(
          [
            escapeCsvCell(r.plcAddress),
            escapeCsvCell(formatModbusModiconAddress(r.plcAddress)),
            escapeCsvCell(r.symbol),
            r.kind,
            r.dataType,
            escapeCsvCell(r.comment),
          ].join(','),
        )
      }
      return {
        softwareTitle: `通用 Modbus TCP（${presetLabel}）`,
        softElementColLabel: 'Modbus 地址',
        csvFilename: `${slug}_modbus_tags.csv`,
        programFilename: `${slug}_modbus_reference.st`,
        checklistFilename: `${slug}_modbus_setup.md`,
        csvContent: `${lines.join('\r\n')}\r\n`,
        importSteps: [
          '在目标 PLC / 网关 / 软 PLC 中启用标准 **Modbus TCP Server（从站）**，确认监听端口（默认 `502`，若走路由器端口映射可填 `IP:端口` 自动识别）与站号 `Unit ID`（默认 `1`）。',
          '对照 `*_modbus_tags.csv`（同时提供 `0 起步` 符号地址与 `5 位 Modicon` 地址）在目标 PLC 中分配对应读写线圈 `C` 与保持寄存器 `HR`。',
          '如需严格识别外部 PLC 的 `STOP / RUN` 状态，可在 PLC 程序中置位一个常 ON 标志线圈（如 `C200`）并在软件「运行状态位」栏填入该地址。',
        ],
      }
    }
  }
}

/**
 * Generates an exportable, zero-drift Siemens TIA Portal, Mitsubishi GX Works2/3,
 * or vendor-tailored Generic Modbus TCP (AutoShop / XDPPro / ISPSoft / CODESYS / etc.)
 * offline template package directly from the scene's authoritative `SceneSignalPort[]`
 * and HMI register bindings, validating every address through `parsePlcAddress()`.
 */
export function buildPlcOfflineTemplatePackage(
  input: PlcTemplatePackageInput,
): PlcOfflineTemplatePackage {
  const generated = generateDefaultIoTemplate(
    input.brand,
    input.targetProfile,
    input.ports.map((p) => ({
      portId: p.portId,
      kind: p.direction,
      upiChannel: p.upiChannel,
    })),
    {
      mitsubishiPhysicalInputArea: input.mitsubishiPhysicalInputArea,
      modbusPreset: input.modbusPreset,
      modbusZeroBased: input.modbusZeroBased,
    },
  )

  const customByPort = new Map(
    (input.customIoMappings ?? [])
      .filter((m) => m.plcAddress.trim().length > 0)
      .map((m) => [m.portId, m.plcAddress.trim()]),
  )

  const portById = new Map(input.ports.map((p) => [p.portId, p]))
  const rows: PlcTemplateTagRow[] = []

  for (const item of generated) {
    const candidateCustom = customByPort.get(item.portId)
    const customParsed = candidateCustom
      ? parsePlcAddress(input.brand, candidateCustom, {
          targetProfile: input.targetProfile,
          modbusZeroBased: input.modbusZeroBased,
        })
      : null
    const effectiveRaw = customParsed?.ok ? candidateCustom! : item.plcAddress
    const parsed = customParsed?.ok
      ? customParsed
      : parsePlcAddress(input.brand, effectiveRaw, {
          targetProfile: input.targetProfile,
          modbusZeroBased: input.modbusZeroBased,
        })
    if (!parsed.ok) {
      throw new Error(
        `invalid_template_address:${input.sceneId}:${item.portId}:${effectiveRaw}:${parsed.code}`,
      )
    }
    const port = portById.get(item.portId)
    const canonical =
      input.brand === 'SIEMENS' ? `%${parsed.address.canonical}` : parsed.address.canonical
    rows.push({
      symbol: item.portId,
      kind: item.kind,
      dataType: item.kind === 'DI' || item.kind === 'DO' ? 'Bool' : 'Int',
      plcAddress: canonical,
      comment: port?.label ?? item.portId,
    })
  }

  for (const hmi of input.hmiBindings ?? []) {
    const rawAddr =
      input.brand === 'SIEMENS'
        ? hmi.siemensAddress
        : input.brand === 'MODBUS'
          ? generateDefaultModbusHmiAddress(
              hmi.regIndex,
              input.modbusPreset,
              input.modbusZeroBased ?? true,
            )
          : hmi.mitsubishiAddress
    const parsed = parsePlcAddress(input.brand, rawAddr, {
      targetProfile: input.targetProfile,
      modbusZeroBased: input.modbusZeroBased,
    })
    if (!parsed.ok) {
      throw new Error(
        `invalid_hmi_template_address:${input.sceneId}:reg${hmi.regIndex}:${rawAddr}:${parsed.code}`,
      )
    }
    const canonical =
      input.brand === 'SIEMENS' ? `%${parsed.address.canonical}` : parsed.address.canonical
    rows.push({
      symbol: `hmi_reg_${hmi.regIndex}`,
      kind: 'HMI_REG',
      dataType: 'Int',
      plcAddress: canonical,
      comment: `${hmi.name}${hmi.unit ? ` (${hmi.unit})` : ''} [${hmi.direction}]`,
    })
  }

  const slug = input.sceneId.toLowerCase()
  const profSlug = input.targetProfile === 'PHYSICAL_PLC' ? 'physical' : 'simulator'

  if (input.brand === 'MODBUS') {
    const presetId: ModbusBrandPreset = input.modbusPreset ?? 'STANDARD'
    const presetMeta = MODBUS_BRAND_PRESETS[presetId] ?? MODBUS_BRAND_PRESETS.STANDARD
    const vendorProfile = buildModbusVendorExportProfile(slug, presetId, presetMeta.label, rows)
    const checklist = [
      `# ${input.sceneId} · ${input.title} — ${vendorProfile.softwareTitle} Modbus TCP 点位与联调清单`,
      ``,
      `- **推荐预设**：${presetMeta.label}（${presetMeta.vendorHint}）`,
      `- **目标编程软件**：${vendorProfile.softwareTitle}`,
      `- **通讯参数**：TCP 默认端口 \`502\`，站号 Unit ID 默认 \`1\`，地址基址默认 \`${presetMeta.defaultZeroBased ? '0 起步' : '1 起步'}\``,
      `- **点位总数**：${rows.length} 项（均已通过标准 \`C / DI / HR / IR\` 语法校验）`,
      ``,
      `## 1. ${vendorProfile.softwareTitle} 启用与变量表导入步骤`,
      ...vendorProfile.importSteps.map((step, idx) => `${idx + 1}. ${step}`),
      ``,
      `## 2. 软元件 ↔ Modbus 地址明细对照表`,
      `| ${vendorProfile.softElementColLabel} | Modbus 地址 | Modicon 5位 | 符号名 | 方向 | 类型 | 说明 |`,
      `| :--- | :--- | :--- | :--- | :---: | :---: | :--- |`,
      ...rows.map((r) => {
        const soft = resolveModbusVendorSoftElement(presetId, r.plcAddress)
        const modicon = formatModbusModiconAddress(r.plcAddress)
        return `| \`${soft}\` | \`${r.plcAddress}\` | \`${modicon}\` | \`${r.symbol}\` | ${r.kind} | ${r.dataType} | ${r.comment} |`
      }),
      ``,
    ].join('\n')

    const safeSt = resolveSafeTemplateStSource(input.sceneId, 'MODBUS', input.demoStSource)
    const stHeader = [
      `(* ============================================================================`,
      ` * ${input.sceneId} · ${input.title} — ${vendorProfile.softwareTitle} 参考 ST 逻辑`,
      ` * 品牌预设：${presetMeta.label} (${presetMeta.vendorHint})`,
      ` * 模拟量满量程：0..10000（如 A-09 变频器 0..50.0 Hz 线性对应 0..10000）`,
      ` * ----------------------------------------------------------------------------`,
      ...rows.map((r) => {
        const soft = resolveModbusVendorSoftElement(presetId, r.plcAddress)
        return ` *   ${r.symbol.padEnd(20)} : ${r.dataType.padEnd(4)}  /* ${soft.padEnd(10)} <-> ${r.plcAddress.padEnd(7)} (${r.kind}) ${r.comment} */`
      }),
      ` * ============================================================================ *)`,
      ``,
    ].join('\n')

    return {
      sceneId: input.sceneId,
      title: input.title,
      brand: input.brand,
      targetProfile: input.targetProfile,
      rows,
      programFile: {
        filename: vendorProfile.programFilename,
        mime: 'text/plain;charset=utf-8',
        content: `${stHeader}${safeSt ?? `(* ${input.sceneId} Modbus TCP reference *)`}`,
      },
      tagTableCsvFile: {
        filename: vendorProfile.csvFilename,
        mime: 'text/csv;charset=utf-8',
        content: vendorProfile.csvContent,
      },
      setupChecklistFile: {
        filename: vendorProfile.checklistFilename,
        mime: 'text/markdown;charset=utf-8',
        content: checklist,
      },
    }
  }

  if (input.brand === 'SIEMENS') {
    return {
      sceneId: input.sceneId,
      title: input.title,
      brand: input.brand,
      targetProfile: input.targetProfile,
      rows,
      programFile: {
        filename: `${slug}_siemens_${profSlug}.scl`,
        mime: 'text/plain;charset=utf-8',
        content: buildSiemensSclProgram(
          input.sceneId,
          input.title,
          input.targetProfile,
          rows,
          input.demoStSource,
        ),
      },
      tagTableCsvFile: {
        filename: `${slug}_siemens_${profSlug}_tags.csv`,
        mime: 'text/csv;charset=utf-8',
        content: buildSiemensTagTableCsv(input.sceneId, rows),
      },
      setupChecklistFile: {
        filename: `${slug}_siemens_${profSlug}_setup.md`,
        mime: 'text/markdown;charset=utf-8',
        content: buildSiemensChecklistMd(input.sceneId, input.title, input.targetProfile, rows),
      },
    }
  }

  return {
    sceneId: input.sceneId,
    title: input.title,
    brand: input.brand,
    targetProfile: input.targetProfile,
    rows,
    programFile: {
      filename: `${slug}_mitsubishi_${profSlug}.st`,
      mime: 'text/plain;charset=utf-8',
      content: buildMitsubishiStProgram(
        input.sceneId,
        input.title,
        input.targetProfile,
        rows,
        input.demoStSource,
      ),
    },
    tagTableCsvFile: {
      filename: `${slug}_mitsubishi_${profSlug}_comments.csv`,
      mime: 'text/csv;charset=utf-8',
      content: buildMitsubishiCommentCsv(rows),
    },
    setupChecklistFile: {
      filename: `${slug}_mitsubishi_${profSlug}_setup.md`,
      mime: 'text/markdown;charset=utf-8',
      content: buildMitsubishiChecklistMd(input.sceneId, input.title, input.targetProfile, rows),
    },
  }
}

/**
 * Parses all logical / device addresses back out of an exported Siemens TIA Tag CSV
 * or Mitsubishi GX Works2/3 Device Comment CSV (used by automated round-trip verification).
 */
export function extractAddressesFromTemplateCsv(brand: PlcBrand, csvText: string): string[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
  if (lines.length <= 1) return []

  const results: string[] = []
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!
    const cols: string[] = []
    let cur = ''
    let inQuotes = false
    for (let c = 0; c < line.length; c++) {
      const ch = line[c]!
      if (ch === '"') {
        if (inQuotes && line[c + 1] === '"') {
          cur += '"'
          c += 1
        } else {
          inQuotes = !inQuotes
        }
      } else if (ch === ',' && !inQuotes) {
        cols.push(cur)
        cur = ''
      } else {
        cur += ch
      }
    }
    cols.push(cur)

    // Siemens TIA CSV: column index 3 = Logical Address; Mitsubishi CSV: column index 0 = Device Name
    const addr = brand === 'SIEMENS' ? (cols[3] ?? '') : (cols[0] ?? '')
    if (addr.trim()) {
      results.push(addr.trim())
    }
  }
  return results
}
