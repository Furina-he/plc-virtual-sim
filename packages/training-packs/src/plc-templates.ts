import {
  generateDefaultIoTemplate,
  parsePlcAddress,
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
  return trimmed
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

  const headerLines = [
    `// ============================================================================`,
    `// PLC Virtual Simulation — Siemens TIA Portal SCL Offline Template`,
    `// Scene   : ${sceneId} (${title})`,
    `// Profile : ${targetProfile === 'PHYSICAL_PLC' ? 'PHYSICAL_PLC (Onboard Overwrite-Safe I10.0+ / IW96+)' : 'SIMULATOR (S7-PLCSIM / NetToPLCSim I0.0+ / IW64+)'}`,
    `// Usage   : Import Tag CSV first, then External Source Files -> Generate blocks`,
    `// ============================================================================`,
    ``,
    `ORGANIZATION_BLOCK "Main"`,
    `{ S7_Optimized_Access := 'FALSE' }`,
    `VERSION : 0.1`,
    `BEGIN`,
    `    // 1. Symbolic I/O Tag Bindings (${ioRows.length} scene ports, ${hmiRows.length} HMI registers)`,
  ]

  for (const row of rows) {
    headerLines.push(
      `    //    "${row.symbol}"  <=>  ${row.plcAddress}  [${row.kind}/${row.dataType}]  ${row.comment}`,
    )
  }

  headerLines.push(
    ``,
    `    // 2. Call Scene Control Function Block (uncomment after importing FB_${safeScene})`,
    `    "DB_${safeScene}"();`,
    `END_ORGANIZATION_BLOCK`,
    ``,
    `FUNCTION_BLOCK "FB_${safeScene}"`,
    `{ S7_Optimized_Access := 'FALSE' }`,
    `VERSION : 0.1`,
    `BEGIN`,
    `    // Reference IEC 61131-3 ST / SCL control logic for ${sceneId}:`,
  )

  const safeSt = resolveSafeTemplateStSource(sceneId, 'SIEMENS', demoStSource)
  const stLines = (safeSt ?? '// Add custom student ladder / SCL logic here.').split(/\r?\n/)
  for (const line of stLines) {
    headerLines.push(`    // ${line}`)
  }

  headerLines.push(
    `    ;`,
    `END_FUNCTION_BLOCK`,
    ``,
  )

  return headerLines.join('\r\n')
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
    `1. 在 TIA Portal 左侧项目树打开 **PLC 变量 → 显示所有变量**，点击工具栏「导入」选择本包的 \`*_tags.csv\` 文件。`,
    `2. 在 **外部源文件 → 添加新外部文件** 中导入本包的 \`*.scl\` 模板文件，右键选择「从源生成块」。`,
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
 * Generates an exportable, zero-drift Siemens TIA Portal or Mitsubishi GX Works2/3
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
    { mitsubishiPhysicalInputArea: input.mitsubishiPhysicalInputArea },
  )

  const portById = new Map(input.ports.map((p) => [p.portId, p]))
  const rows: PlcTemplateTagRow[] = []

  for (const item of generated) {
    const parsed = parsePlcAddress(input.brand, item.plcAddress, {
      targetProfile: input.targetProfile,
    })
    if (!parsed.ok) {
      throw new Error(
        `invalid_template_address:${input.sceneId}:${item.portId}:${item.plcAddress}:${parsed.code}`,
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
    const rawAddr = input.brand === 'SIEMENS' ? hmi.siemensAddress : hmi.mitsubishiAddress
    const parsed = parsePlcAddress(input.brand, rawAddr, {
      targetProfile: input.targetProfile,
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
