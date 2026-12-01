---
name: 电气控制与 PLC 应用技术虚拟仿真教学平台 (plc-virtual-sim)
description: 面向高校与职业院校教室高亮投影与离线实训机房的工业铭牌与日光实训台桌面设计系统
colors:
  chrome-bar-bg: "#0f3d4c"
  chrome-bar-border: "#092933"
  chrome-bar-text: "#f4f8fa"
  chrome-bar-muted: "#bdd4dc"
  accent: "#00798c"
  accent-hover: "#006170"
  accent-soft: "#e3f4f6"
  signal-ok: "#15803d"
  signal-ok-bg: "#dcfce7"
  signal-ok-text: "#14532d"
  signal-ok-border: "#86efac"
  signal-warn: "#d97706"
  signal-warn-bg: "#fef3c7"
  signal-warn-text: "#92400e"
  signal-warn-border: "#f59e0b"
  signal-err: "#dc2626"
  signal-err-bg: "#fee2e2"
  signal-err-text: "#991b1b"
  signal-err-border: "#f87171"
  meter-lcd-bg: "#0f2933"
  meter-lcd-fg: "#a7f3d0"
  meter-lcd-muted: "#84d6c4"
  phase-l1: "#eab308"
  phase-l2: "#16a34a"
  phase-l3: "#dc2626"
  phase-n: "#0284c7"
  bg-canvas: "#edf2f6"
  bg-surface: "#ffffff"
  bg-subtle: "#f4f7fa"
  bg-hover: "#e7eff4"
  border: "#d2dde6"
  border-strong: "#9fb2c1"
  plate-border: "#b8c8d4"
  text-primary: "#14202b"
  text-secondary: "#435668"
  dark-chrome-bar-bg: "#0a2530"
  dark-chrome-bar-border: "#173f4f"
  dark-chrome-bar-text: "#eaf3f7"
  dark-chrome-bar-muted: "#9bc0cd"
  dark-plate-bg: "#1e3748"
  dark-plate-border: "#55819c"
  dark-plate-text: "#f3f9fc"
  dark-plate-spec: "#b8d3e3"
  dark-plate-code: "#7ee3f2"
  dark-bg-canvas: "#0d151d"
  dark-bg-surface: "#131e28"
  dark-bg-subtle: "#192633"
  dark-bg-hover: "#213242"
  dark-stage-bg: "#0f1821"
  dark-border: "#25384a"
  dark-border-strong: "#3c566e"
  dark-text-primary: "#e8f0f6"
  dark-text-secondary: "#9cb2c5"
  dark-accent: "#0b7e91"
  dark-accent-hover: "#0e90a6"
  dark-accent-soft: "#103542"
  dark-accent-fg: "#5bd2e3"
  dark-signal-ok: "#22c55e"
  dark-signal-ok-bg: "#0f2e1d"
  dark-signal-ok-text: "#86efac"
  dark-signal-ok-border: "#166534"
  dark-signal-warn: "#f59e0b"
  dark-signal-warn-bg: "#362409"
  dark-signal-warn-text: "#fde68a"
  dark-signal-warn-border: "#b45309"
  dark-signal-err: "#ef4444"
  dark-signal-err-bg: "#3a1417"
  dark-signal-err-text: "#fecaca"
  dark-signal-err-border: "#b91c1c"
  dark-meter-lcd-bg: "#071920"
  dark-meter-lcd-muted: "#7dd3c0"
typography:
  display:
    fontFamily: "'Roboto Condensed', 'Microsoft YaHei UI', sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "'Roboto Condensed', 'Microsoft YaHei UI', sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  title:
    fontFamily: "'Roboto Condensed', 'Microsoft YaHei UI', sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "0em"
  body:
    fontFamily: "'Roboto', 'Microsoft YaHei UI', system-ui, -apple-system, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "0em"
  label:
    fontFamily: "'Roboto', 'Microsoft YaHei UI', system-ui, -apple-system, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0em"
  caption:
    fontFamily: "'Roboto', 'Microsoft YaHei UI', system-ui, -apple-system, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.35
    letterSpacing: "0em"
  mono:
    fontFamily: "'Hack', 'Consolas', ui-monospace, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0.02em"
    fontFeature: '"tnum" 1'
  meter-lcd:
    fontFamily: "'Hack', 'Consolas', ui-monospace, monospace"
    fontSize: "23px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.02em"
    fontFeature: '"tnum" 1'
rounded:
  swatch: "1px"
  xs: "2px"
  sm: "3px"
  md: "4px"
  full: "50%"
spacing:
  xs: "4px"
  sm: "6px"
  md: "8px"
  base: "10px"
  lg: "12px"
  inset: "14px"
  xl: "16px"
  2xl: "20px"
components:
  button-surface:
    backgroundColor: "{colors.bg-surface}"
    textColor: "{colors.text-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "30px"
  button-surface-hover:
    backgroundColor: "{colors.bg-hover}"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.bg-surface}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "30px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-active:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent-hover}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "30px"
  button-record:
    backgroundColor: "{colors.signal-err}"
    textColor: "{colors.bg-surface}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "30px"
  rating-plate:
    backgroundColor: "{colors.bg-surface}"
    textColor: "{colors.text-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "30px"
  search-input:
    backgroundColor: "{colors.bg-surface}"
    textColor: "{colors.text-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 28px"
    height: "30px"
    width: "224px"
  nav-item:
    backgroundColor: "{colors.bg-surface}"
    textColor: "{colors.text-secondary}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "9px 10px"
  nav-item-selected:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent-hover}"
  plc-pill:
    backgroundColor: "{colors.chrome-bar-bg}"
    textColor: "{colors.chrome-bar-text}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 9px"
    height: "30px"
  plc-pill-bridge:
    backgroundColor: "{colors.signal-warn-bg}"
    textColor: "{colors.signal-warn-text}"
  plc-pill-run:
    backgroundColor: "{colors.signal-ok-bg}"
    textColor: "{colors.signal-ok-text}"
  plc-pill-error:
    backgroundColor: "{colors.signal-err-bg}"
    textColor: "{colors.signal-err-text}"
  code-chip:
    backgroundColor: "{colors.bg-subtle}"
    textColor: "{colors.accent-hover}"
    typography: "{typography.mono}"
    rounded: "{rounded.xs}"
    padding: "2px 7px"
  meter-lcd:
    backgroundColor: "{colors.meter-lcd-bg}"
    textColor: "{colors.meter-lcd-fg}"
    typography: "{typography.meter-lcd}"
    rounded: "{rounded.sm}"
    padding: "12px 14px"
  tool-dock-button:
    backgroundColor: "{colors.bg-subtle}"
    textColor: "{colors.text-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 9px"
    height: "30px"
  tool-dock-button-pressed:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.bg-surface}"
  workbench-drawer:
    backgroundColor: "{colors.bg-surface}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    width: "312px"
---

# Design System: 电气控制与 PLC 应用技术虚拟仿真教学平台 (plc-virtual-sim)

## Overview

**Creative North Star: "The Industrial Rating Plate & Daylight Bench（工业铭牌与日光实训台）"**

本设计系统服务于纯离线 Windows 桌面端三维电气控制与 PLC 实训平台（`plc-virtual-sim`），根植于西门子 / 施耐德开关柜铭牌与工业元器件数据手册的视觉谱系。系统默认采用面向明亮顶灯教室与高亮投影仪的**浅色投影主题（Light Classroom）**：深石油青铭牌顶栏（`#0f3d4c`）稳固承载工程身份与全局安全状态，瓷白（`#ffffff`）浮层抽屉与目录数据表依托 `1px` 精密技术分割线落在日光浅冷灰工坊底色（`#edf2f6`）之上，将 `88%+` 视口留给无遮挡的三维配电柜舞台；同时提供一键切换的**暗色实训主题（Dark Lab）**，并将主题无缝同步至 Three.js 三维实训室灯光、地面网格与 DIN35 导轨材质，满足暗室实训室长时间接线排故需求。

界面拒绝泛化深灰蓝 CAD 外壳、霓虹发光仪表、双侧常驻挤压视口的工具栏以及虚假连通动效。所有控件遵循高密度紧凑型工业面板秩序：标题采用离线内置窄体工业无衬线字族，正文与表格采用高辨识度无衬线字族，严格将等宽数字留给电气量值、端子编号、三维坐标、I/O 地址与录屏计时。状态表达完全平实诚实——PLC 通讯严格区分未连接、桥接就绪、RUN 同步与通信异常，录屏状态栏常驻可见并支持工位聚焦自动退让右侧抽屉，在 `1280×720` 院校机房底线分辨率下保持零横向溢出与清晰可读性。

**Key Characteristics:**
- **深石油青铭牌顶栏 + 日光瓷白浮层**：默认面向教室高亮投影环境校准对比度，支持浅色投影与暗色实训双主题 2D/3D 同步切换。
- **3D 视口绝对主导**：启动大厅聚焦高密度课程数据表；进入三维工作台后，右侧浮动抽屉按需展开且在进入工位正视聚焦时自动退让，保障 `>= 640px` 视口净宽。
- **物理真实色码与等宽锁齐**：内置国标 `GB/T 4025 / 50258` 五色导线色标（L1/L2/L3/N/PE），全部读数、坐标、地址与编号启用 `tabular-nums` 防抖动对齐。
- **纯离线零外部依赖**：全部字体（`Roboto Condensed` / `Roboto` / `Hack` `.woff2`）与 `16×16` 线性 SVG 图标本地随包内置，拒绝 Emoji 或系统装饰字族。
- **诚实平实的三态反馈**：通讯状态、录屏计时、施工安全档与待接入功能槽位均采用扁平实色语义标识，绝不使用呼吸灯、霓虹外发光或伪造实时数值。

## Colors

色彩系统以深石油青工业顶栏与日光冷灰画布为骨架，单色技术青负责唯一主操作声部，安全信号色与国标导线色严格绑定真实物理/运行态，并通过 `:root[data-theme='dark']` 映射完整的暗色实训色板与三维光照。

### Primary
- **Petroleum Chrome（深石油青顶栏底，`--chrome-bar-bg`）** (`#0f3d4c`)：专用于大厅顶栏（`58px`）与工作台顶栏（`48px`）底色，并在浅色模式下同时充当铭牌编号文字色（`--plate-code`）；搭配深青边界 `--chrome-bar-border` (`#092933`)、亮瓷白前景 `--chrome-bar-text` (`#f4f8fa`) 与青雾灰次级文字 `--chrome-bar-muted` (`#bdd4dc`)。顶栏半透明按钮叠加层使用 `--chrome-btn-bg: rgba(255, 255, 255, 0.1)`、悬停 `--chrome-btn-hover: rgba(255, 255, 255, 0.19)`、描边 `--chrome-btn-border: rgba(255, 255, 255, 0.25)` 与竖向分隔线 `--chrome-divider: rgba(255, 255, 255, 0.2)`。
- **Technical Teal（技术青主强调色，`--accent`）** (`#00798c`)：主行动按钮（「进入实训」「新建自由装调」「进入场景」）、激活的工具坞按钮、选中抽屉标签底边、导航激活框线与文本选区背景。
- **Deep Teal（深技术青悬停与前景色，`--accent-hover` / `--accent-fg`）** (`#006170`)：主按钮悬停底色，以及浅色底（`--accent-soft`、`--bg-subtle`）上的高对比度编号、链接与选中项文字色。
- **Mist Teal（技术青柔选底，`--accent-soft`）** (`#e3f4f6`)：左侧课程导航选中项、筛选激活按钮、含 HMI 规格徽章与施工模式高亮底色。

### Secondary
- **Synced Emerald（同步运行翠绿，`--signal-ok`）** (`#15803d`)：仅用于外部 PLC 真正进入双向周期同步（`PlcRunSynced`）与工程读写成功横幅；配套浅底 `--signal-ok-bg` (`#dcfce7`)、深绿字 `--signal-ok-text` (`#14532d`) 与绿框 `--signal-ok-border` (`#86efac`)。
- **Focus & Bridge Amber（聚焦与桥接琥珀，`--signal-warn` / `--signal-focus`）** (`#d97706`)：用于工位聚焦按钮激活态、键盘全局 `:focus-visible` 焦点外框、3D 端子高亮定位环（`focusMarker`）、2D 端子交叉高亮行、录屏点击波纹、PLC 桥接待命（`BridgeReady`）、六线无连片提示与部分就绪横幅；配套浅底 `--signal-warn-bg` (`#fef3c7`)、深褐字 `--signal-warn-text` (`#92400e`) 与琥珀框 `--signal-warn-border` (`#f59e0b`)。
- **Recording & Fault Crimson（录屏与故障朱红，`--signal-err`）** (`#dc2626`)：专用于常驻录屏启动按钮、录制中 `REC` 计时牌、短路/通讯错误横幅与异常 PLC 态；配套浅底 `--signal-err-bg` (`#fee2e2`)、深红字 `--signal-err-text` (`#991b1b`) 与红框 `--signal-err-border` (`#f87171`)。
- **Instrument LCD Teal（数字万用表液晶屏，`--meter-lcd-bg` / `--meter-lcd-fg` / `--meter-lcd-muted`）** (`#0f2933` / `#a7f3d0` / `#84d6c4`)：专用于数字万用表测量读数显示屏，模拟工业液晶背光的高对比度读数区。

### Tertiary
- **GB/T 4025 / 50258 国标相线与保护地色码**：专用于大厅左栏相色基准图例、底部工具坞线色选择器及三维接线，不作界面装饰：
  - **L1 黄相 (`--phase-l1` / `--phase-pe-a`)** (`#eab308`)
  - **L2 绿相 (`--phase-l2` / `--phase-pe-b`)** (`#16a34a`)
  - **L3 红相 (`--phase-l3`)** (`#dc2626`)
  - **N 淡蓝零线 (`--phase-n`)** (`#0284c7`)
  - **PE 黄绿双色保护地**：使用 `linear-gradient(135deg, var(--phase-pe-a) 50%, var(--phase-pe-b) 50%)` 45° 斜切双色实现。

### Neutral
- **Daylight Workshop Ground（日光冷灰底，`--bg-canvas` / `--stage-bg`）** (`#edf2f6`)：大厅内容区底板与三维视口背景/雾效统一色，在明亮投影环境下呈现干净的冷白工坊观感。
- **Porcelain Surface（瓷白面板底，`--bg-surface` / `--plate-bg` / `--text-on-accent`）** (`#ffffff`)：课程目录表、左侧导航轨、浮动检查抽屉、底部工具坞、相机 HUD、螺栓铭牌与技术青按钮上的纯白前景色。
- **Subtle Mist（雾灰次级底，`--bg-subtle`）** (`#f4f7fa`)：表头、抽屉标题栏、未选中标签栏、编号芯片、待命槽位说明卡与滚动条轨道。
- **Cool Hover（悬停微冷灰，`--bg-hover`）** (`#e7eff4`)：常规按钮、未选抽屉标签、搜索清空按钮与工具按钮悬停底色。
- **Technical Hairline（常规 1px 线，`--border`）** (`#d2dde6`)：表格行线、导航轨分割线、键值组分隔线与次级卡片描边。
- **Structural Rule（加强 1px 线，`--border-strong`）** (`#9fb2c1`)：浮层抽屉、工具坞、相机 HUD、表单输入框、表头底线与常规按钮描边。
- **Nameplate Rule（铭牌框线，`--plate-border`）** (`#b8c8d4`)：顶栏品牌铭牌与项目铭牌的外框及内部规格竖线。
- **Carbon Steel Ink（主正文深碳钢，`--text-primary` / `--plate-text`）** (`#14202b`)：所有标题、正文、按钮与表格主键文字，白底对比度超过 `15:1`。
- **Slate Spec Ink（次级说明石板灰，`--text-secondary` / `--plate-spec`）** (`#435668`)：表头、元器件清单概要、铭牌规格尾标、底部状态栏与键值项键名。

### Dark Lab Mode & 3D Training Room Parity
切换至暗色实训主题（`:root[data-theme='dark']`）时，界面整体转入深石板蓝灰层级，同时 `WorkbenchShell` 实时调用 `viewport.setTheme(theme)` 同步更新 Three.js 场景光照与机柜材质（`packages/scene-3d/src/viewport/training-room-viewport.ts`）：

| 层级 / 场景要素 | 浅色投影模式 (`light`) | 暗色实训模式 (`dark`) |
| :--- | :--- | :--- |
| 顶栏底色 / 边框 | `#0f3d4c` / `#092933` | `#0a2530` / `#173f4f` |
| 顶栏螺栓铭牌底 / 边框 / 编号 | `#ffffff` / `#b8c8d4` / `#0f3d4c` | `#1e3748` / `#55819c` / `#7ee3f2`（含顶缘 1px 高光） |
| 界面底板 / 面板 / 次级底 / 悬停 | `#edf2f6` / `#ffffff` / `#f4f7fa` / `#e7eff4` | `#0d151d` / `#131e28` / `#192633` / `#213242` |
| 1px 常规线 / 加强线 | `#d2dde6` / `#9fb2c1` | `#25384a` / `#3c566e` |
| 主字 / 次字 / 技术青前景色 | `#14202b` / `#435668` / `#006170` | `#e8f0f6` / `#9cb2c5` / `#5bd2e3` |
| 信号色（OK / Warn / Err） | `#15803d` / `#d97706` / `#dc2626` | `#22c55e` / `#f59e0b` / `#ef4444` |
| 3D 视口背景 & 雾效 (`11m..22m`) | `#edf2f6`（与 `--stage-bg` 严格一致） | `#0f1821`（与 `--stage-bg` 严格一致） |
| 3D 光照（Ambient / Hemi / Key / Fill） | `#ffffff` 1.05 / `#ffffff`→`#d8e3ec` 1.15 / `#ffffff` 0.9 / `#f3f8fc` 0.55 | `#a8c3d8` 0.55 / `#d4e6f4`→`#1e3040` 0.95 / `#f4f9fc` 1.15 / `#86aec9` 0.5 |
| 3D 实训室地面 / 后墙 / 配电柜背板 | `#dde5ec` / `#eef3f7` / `#fafcfd` | `#15212d` / `#121e29` / `#2c3f52` |
| 3D 机柜外框 / 台面 / 机架立柱 | `#8d9fae` / `#cbd6df` / `#506475` | `#56728a` / `#364b5f` / `#243647` |
| 3D 地面网格（中心线 / 辅线） | `#9db1c2` / `#c7d5e0` | `#2c4154` / `#1b2a37` |
| 3D 接地阴影透明度 (`#0f2735`) | `0.16` | `0.34` |
| 3D 渲染色彩校准 | `THREE.SRGBColorSpace` + `THREE.NoToneMapping`（`dpr <= 1.5`） | 同左，防止色调映射导致 2D/3D 肤色割裂 |

### Named Rules
**The One-Voice Technical Teal Rule.** 技术青（`--accent`）仅用于主行动按钮、当前选中导航/标签页、激活工具按钮与焦点边界，占屏面积严格受控；其余结构层级由深石油青顶栏与瓷白/浅冷灰中性面承担，防止色相喧宾夺主。

**The Honest Flat-Signal Rule.** 绿（`--signal-ok`）、琥珀（`--signal-warn` / `--signal-focus`）、红（`--signal-err`）仅用于真实系统状态（PLC 运行同步、工位聚焦/端子高亮/桥接告警、录屏中/短路故障），严禁用于装饰徽标，且一律采用扁平实底 + 1px 实线边框，严禁使用脉冲呼吸动效或发光阴影。

**The GB/T Phase Fidelity Rule.** 三相及零地色标必须严格对应国标色值（L1 黄、L2 绿、L3 红、N 淡蓝、PE 45° 黄绿双色斜切），并搭配 `1px` 深色细框确保黄相在瓷白底与教室投影仪下清晰可辨。

## Typography

**Display Font:** `'Roboto Condensed'`（离线内置 `400 / 700` `.woff2`，回退 `'Microsoft YaHei UI', sans-serif`）
**Body Font:** `'Roboto'`（离线内置 `400 / 500 / 700` `.woff2`，回退 `'Microsoft YaHei UI', system-ui, -apple-system, sans-serif`）
**Label/Mono Font:** `'Hack'`（离线内置 `400 / 700` `.woff2`，回退 `'Consolas', ui-monospace, monospace`）

**Character:** 窄体工业铭牌标题与高辨识度中性无衬线正文配合，呈现西门子/施耐德设备手册般的紧凑专业气质；所有电气测量值与地址则切入 `Hack` 等宽字族并强制 `tabular-nums`，确保高速刷新时数字零水平抖动。

### Hierarchy
- **Display** (`700`, `17px`, line-height `1.2`, letter-spacing `-0.01em`): 大厅顶栏螺栓铭牌平台主标题（`Roboto Condensed`）。
- **Headline** (`700`, `15px`, line-height `1.3`, letter-spacing `-0.01em`): 大厅实训目录数据表区标题（`Roboto Condensed`）。
- **Title** (`700`, `13px`, line-height `1.35`, letter-spacing `0em`): 工作台右侧浮动抽屉头部标题（`Roboto Condensed`）。
- **Body** (`400`, `13px`, line-height `1.45`): 全局基准正文、左侧课程导航项与表格实训项目名称（`Roboto` / `Microsoft YaHei UI`）；长说明文字（如百科预览栏）限制最大行宽 `72ch`。
- **Label** (`500`, `12px`, line-height `1.4`): 按钮、表单输入框、表头、抽屉分区小标题（`700`）、键值清单、工具坞按钮与状态横幅；表格混排计数叠加 `.tabular`（`font-variant-numeric: tabular-nums`）。
- **Caption** (`500`, `11px`, line-height `1.35`): 导航计数徽标、电机连片/HMI 规格标签、铭牌规格尾标与国标相色图例文字。
- **Mono** (`400` / `700`, `12px`, line-height `1.4`, letter-spacing `0.02em`, `tabular-nums`): 实训编号芯片（`E-01`、`A-01`）、铭牌编号、I/O 点位规模、国标符号、端子编号、相机 `X/Y/Z` 坐标、录屏时钟 `REC 00:00:00` 与 `COI / SAB` 运行态参数。
- **Meter LCD** (`700`, `23px`, line-height `1.2`, letter-spacing `0.02em`, `tabular-nums`): 数字万用表液晶屏实时/待命读数（`---.- V~`）。

### Named Rules
**The Monospace Boundary Rule.** 等宽字族（`--font-mono`，`Hack`）与等宽数字仅用于电气参数、端子编号、I/O 地址、坐标读数、录屏时长与字节统计；中文正文与按钮标签严禁套用等宽字体，表格混排数字仅使用 `tabular-nums`。

**The Offline Typography Parity Rule.** 所有英文与数字字形必须命中随包打包的本地 `.woff2` 文件（`Roboto Condensed` 400/700、`Roboto` 400/500/700、`Hack` 400/700），中文统一回退至 Windows 机房标配 `'Microsoft YaHei UI'`，严禁引入公网字体 CDN。

## Layout

整体采用无滚动桌面应用外壳（`width: 100%; height: 100%; overflow: hidden`），面向 `1440×900` 主设计视口与 `1280×720` 院校机房底线分辨率构建两类清晰空间结构：

- **启动大厅（Launcher Hall）**：三段式垂直布局——顶部 `58px` 深石油青铭牌顶栏（左右内边距 `20px`，间距 `16px`）+ 中部左右分栏主体（左侧固定 `244px` 瓷白课程导航与国标相色/快捷键参考轨，内边距 `16px 12px`，区块间距 `20px`；右侧弹性目录区，内边距 `18px 22px`，容纳独立 `overflow-y: auto` 表格数据单）+ 底部 `32px` 运行态状态底栏（左右内边距 `20px`）。
- **三维工作台（Workbench Shell）**：两段式极简壳层——顶部 `48px` 深石油青紧凑顶栏（左右内边距 `12px`，控件组间距 `6px`~`8px`）+ 全宽全高三维舞台（`min-width: 640px`）。所有操作浮层按边缘定位并维持 `14px` 水平 / `12px`~`14px` 垂直安全边距：
  - 右上浮层：展开时为自适应内容高度的 `312px` 浮动抽屉（`top: 14px; right: 14px; height: auto; max-height: calc(100% - 76px)`）；收起时切换为紧凑垂直快捷工具轨（`edge-drawer-rail`）。
  - 底部浮层栏（`left: 14px; right: 14px; bottom: 12px`）：左侧为横向工具与国标线色坞（`max-width: calc(100% - 340px)`，支持窄屏内部横向滑动），右侧为 `40px` 高相机模式与三维坐标 HUD。
  - 左上状态横幅（`top: 12px; left: 14px; max-width: min(680px, calc(100% - 360px))`）：不遮挡右侧抽屉与底部工具栏。
- **响应式降级断点**：
  - `<= 1360px`：大厅顶栏隐藏次级副标（`.launcher-spec-tag`）；工作台项目铭牌最大宽度由 `480px` 收窄至 `248px` 并隐藏右侧电气规格尾标（`.rating-plate-spec`）。
  - `<= 1340px`：底部相机 HUD 隐藏快捷键操作提示尾段（`.hud-coords-extra`），保留视角模式、三维坐标与焦点端子编号。
- **间距节律**：严格遵守 `4px`（微小控件组）、`6px`（顶栏与键值行）、`8px`（区块与筛选组）、`10px`（按钮横向内边距与卡片说明）、`12px`（顶栏边距与抽屉正文内边距）、`14px`（浮层四边留白、表格列距与抽屉段距）、`16px` / `20px`（大厅顶栏与导航轨大留白）。

### Named Rules
**The Viewport Supremacy Rule.** 三维工作台严禁左右双常驻侧栏夹击视口；`workbench-stage` 保持 `min-width: 640px` 全宽铺满，右侧 `312px` 浮动抽屉按需开关，进入工位正视聚焦时自动收起以让出 `88%+` 净视口。

**The 1280×720 Lab Floor Rule.** 所有界面在 `1280×720` 分辨率下必须零横向滚动溢出：顶栏铭牌在 `<= 1360px` 自动收窄并隐藏扩展规格尾标，底部相机 HUD 在 `<= 1340px` 自动隐藏辅助提示尾段，确保核心操作按钮与录屏栏始终完整可达。

## Elevation & Depth

本系统采用**「平面实线基准 + 3D 浮层轻抬升」混合层级策略**：大厅目录表、左侧导航栏、顶栏、底栏与表单控件全部保持零阴影平面形态，通过 `1px` 实线边界（`--border` / `--border-strong`）与三档冷灰底色（`--bg-canvas` → `--bg-surface` → `--bg-subtle`）建立清晰工业图纸层次；仅悬浮于 Three.js 三维画布之上的工作台浮层引入石油青调阴影与 3D 舞台分离。

### Shadow Vocabulary
- **Floating Drawer Elevation (`--shadow-float`)**：
  - Light：`box-shadow: 0 12px 28px rgba(15, 61, 76, 0.14), 0 2px 6px rgba(15, 61, 76, 0.08)`
  - Dark：`box-shadow: 0 14px 32px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.35)`
  - 用途：右侧 `312px` 浮动任务/仪表/PLC 抽屉（`z-index: 24`）。
- **Dock & HUD Elevation (`--shadow-dock`)**：
  - Light：`box-shadow: 0 8px 20px rgba(15, 61, 76, 0.12), 0 1px 4px rgba(15, 61, 76, 0.07)`
  - Dark：`box-shadow: 0 10px 24px rgba(0, 0, 0, 0.4), 0 1px 5px rgba(0, 0, 0, 0.3)`
  - 用途：底部工具坞、相机坐标 HUD、右侧收起态快捷工具轨（`z-index: 22`）及左上状态提示横幅（`z-index: 30`）。
- **Anodized Nameplate Inset (`--plate-shadow`)**：
  - Light：`none`（白底黑框纯平）；Dark：`inset 0 1px 0 rgba(255, 255, 255, 0.14)`（暗色阳极氧化铭牌顶缘金属高光）。
- **Z-Index 层级阶梯**：工具坞/HUD/快捷轨 `22` → 浮动抽屉 `24` → 录屏点击波纹 `28` → 状态横幅 `30`。

### Named Rules
**The Flat-Sheet, Lifted-Float Rule.** 大厅内页表格、侧边导航轨、铭牌与顶栏在默认平面保持零阴影，依靠 `1px` 实线边界与底色阶梯区分层次；仅悬浮于三维画布之上的浮层（右侧抽屉、快捷工具轨、底部工具坞、相机 HUD 与状态横幅）使用石油青深色投影（`--shadow-float` / `--shadow-dock`）与 3D 场景分离。

## Shapes

所有造型语言源自配电柜冲压铭牌与模块化断路器卡扣的精密机械几何，杜绝消费级大圆角与装饰异形：
- **微型色标 (`1px`)**：`14×8px` 国标相线色块（`.phase-swatch`），配 `1px solid rgba(20, 32, 43, 0.28)` 细框。
- **工业编号芯片 (`2px`)**：`E-01` / `A-01` 编号芯片、导航计数牌、规格胶囊（`.spec-pill`）、焦点端子胶囊与搜索清空按钮。
- **标准控件与铭牌 (`3px`)**：全部按钮、下拉框、搜索输入框、导航项、螺栓铭牌、三态 PLC 指示牌、录屏计时牌、万用表 LCD 屏、工具坞按钮与提示横幅。
- **容器与浮层 (`4px`)**：大厅数据目录表外框、右侧浮动抽屉、收起态快捷工具轨、底部工具坞与相机坐标 HUD。
- **状态点与点击波纹 (`50%`)**：`7×7px` PLC/录屏状态圆点，以及录屏中左键触发的 `28×28px` 琥珀色点击波纹环（`420ms` 缩放 `0.4 → 2.1`）。
- **图标体系**：全部 25 枚功能图标统一使用 `Icons.tsx` 内联线性 SVG（标准 `14×14px`，品牌铭牌图标 `18×18px`，`viewBox="0 0 16 16"`，`strokeWidth={1.5}`，圆角端头与拐点，颜色继承 `currentColor`）。

### Named Rules
**The Precision 3px/4px Bevel Rule.** 交互控件与铭牌统一采用 `3px` 精密工业倒角，浮层容器与数据表采用 `4px` 倒角，微型编号芯片采用 `2px`，仅状态圆点与录屏点击波纹使用 `50%` 正圆；严禁在工业面板中使用大圆角胶囊卡片（`>= 12px`）或斜切装饰异形。

## Components

所有组件均采用紧凑型桌面控制尺寸（常规高度 `30px`，紧凑表内高度 `26px`），状态过渡统一使用 `--ease-expo-out: cubic-bezier(0.16, 1, 0.3, 1)`，并在 `@media (prefers-reduced-motion: reduce)` 下清零过渡与波纹动画时长。

### Buttons
- **Shape:** 精密 `3px` 倒角（`height: 30px`，`padding: 0 10px`，图标与文字间距 `6px`；表内紧凑变体 `height: 26px`，`padding: 0 8px`）。
- **Primary:** 技术青实底（`--accent` `#00798c`）、纯白字（`--text-on-accent` `#ffffff`），悬停加深至 `--accent-hover` (`#006170`)；在深石油青顶栏中使用 `.btn-chrome-teal`（附加高辨识浅青边 `#21a6bb` / 悬停 `#46bdd0`）。
- **Surface / Secondary / Active:** 瓷白底（`--bg-surface`）+ 加强 1px 框（`--border-strong`），悬停切至 `--bg-hover` 并点亮技术青边框；激活筛选态使用柔青底（`--accent-soft`）+ 技术青边框与文字（`--accent-fg`）。
- **Topbar Chrome & Record:** 顶栏常规按钮采用半透明浅白底（`--chrome-btn-bg`）与白框；工位聚焦/麦克风开启切为琥珀实底警告色（`.btn-chrome-active`）；常驻录屏启动按钮为朱红实底（`--signal-err` `#dc2626`）。禁用态统一 `opacity: 0.45; cursor: not-allowed`，过渡 `140ms var(--ease-expo-out)`。
- **Focus:** 全局 `:focus-visible` 叠加 `2px solid var(--signal-focus)` 琥珀焦点环（`outline-offset: 2px`）。

### Chips
- **Code Chip (`.code-chip`)**: `2px` 倒角、`padding: 2px 7px`、`--bg-subtle` 底色、`--border-strong` 边框、`--accent-fg` 加粗等宽字，用于实训项目编号与数量标牌。
- **Spec Pill (`.spec-pill`)**: `2px` 倒角、`11px` 字号；默认中性雾灰（`--bg-subtle` + `--border`），含内置 HMI 场景使用技术青柔底变体（`.spec-pill-accent`），六线无连片提示使用琥珀变体（`.spec-pill-warn`）。
- **Three-State Honest PLC Pill (`.plc-pill`)**: 位于工作台顶栏右侧，高 `30px`、`3px` 倒角，前置 `7×7px` 实色状态圆点。四种诚实状态严格区分：未连接（顶栏半透明灰点）、桥接就绪等待 RUN（琥珀底 `.plc-pill-bridge`）、双向 RUN 同步（翠绿底 `.plc-pill-run`）、通讯异常/断联冻结（朱红底 `.plc-pill-error`）。

### Cards / Containers
- **Catalog Sheet (`.catalog-sheet`)**: 大厅主数据表容器，`4px` 倒角、瓷白底、`1px solid var(--border)`、无阴影；由雾灰表头区（`padding: 14px 16px`）、高密度数据表（单元格 `padding: 10px 14px`，悬停行底色 `--bg-subtle`）与可选底部预览条构成。
- **On-Demand Floating Drawer (`.workbench-drawer`)**: 固定 `312px` 宽、自适应高度（`max-height: calc(100% - 76px)`）、`4px` 倒角、`1px solid var(--border-strong)`、`--shadow-float` 阴影。展开/收起采用 `translateX(calc(100% + 24px))` + `opacity` 过渡（`240ms` / `200ms var(--ease-expo-out)`）；进入三维工位正视聚焦时自动退让隐藏，退回漫游时恢复原展开态。顶部集成 `5` 列等宽标签条（任务 / 仪表 / 排故 / 百科 / PLC，选中项底部 `2px solid var(--accent)`）。
- **Slot Note & Key-Value List**: 待命功能说明卡（`.slot-note`）采用 `3px` 倒角、`10px` 内边距、`--bg-subtle` 底与 `1px solid var(--border)`；技术参数清单（`.kv-list`）为双列网格（左键次级灰不换行，右值右对齐单行省略）。

### Inputs / Fields
- **Catalog Search Input (`.search-input`)**: 宽 `224px`、高 `30px`、`3px` 倒角、瓷白底、`1px solid var(--border-strong)`、左右 `28px` 内边距容纳左侧放大镜图标与右侧 `22×22px` 清空按钮；聚焦遵循全局 `2px` 琥珀外框。
- **Topbar Resolution Select (`.chrome-select`)**: 高 `30px`、`3px` 倒角、`padding: 0 8px`、顶栏半透明底与等宽字（`1080p·30` / `720p·24`），展开选项回归 `--bg-surface` 与 `--text-primary` 确保下拉菜单清晰可读。

### Navigation
- **Topbar Rating Plates (`.brand-plate` & `.rating-plate`)**: 工业配电铭牌签名元素，高 `30px`（大厅为自适应内边距 `6px 13px`）、`3px` 倒角、浅色纯白板/暗色阳极氧化深蓝灰板（`#1e3748` + 顶缘高光），以等宽项目编号 + 粗体名称 + 竖线分隔电气规格（如 `380V~ 50Hz · DIN 导轨盘`）呈现高辨识工程身份。
- **Launcher Curriculum Rail (`.launcher-rail` & `.nav-item`)**: `244px` 宽左侧单栏导航，每项 `padding: 9px 10px`、`3px` 倒角，左侧 `14×14px` 线性图标 + 模块名，右侧带等宽数量徽标（`8` / `20` / `36`）；选中态切为柔青底 + 技术青框线，下方附带国标五色相线图例与快捷键速查表。
- **Collapsed Edge Quick-Rail (`.edge-drawer-rail`)**: 抽屉收起时自动显现于右上角，`4px` 倒角白板 + `--shadow-dock`，纵向排列 `5` 枚 `30px` 图标文字快捷入口，单点击直接展开对应抽屉标签。

### Signature Industrial Components
- **Digital Multimeter LCD (`.meter-lcd`)**: 深青灰液晶底（`#0f2933` / 暗色 `#071920`）、`3px` 倒角、`padding: 12px 14px`，左侧显示中文量程名称（`12px`），右侧基线对齐 `23px` 加粗薄荷绿等宽数值（未搭接诚实显示 `---.- V~`），下方紧接 `4` 列等宽量程分段钮（`V~` / `V⎓` / `Ω` / `通断`）。
- **Floating Tool & GB/T Wire Dock (`.stage-tool-dock`)**: 悬浮于视口左下角，`4px` 倒角瓷白条 + `--shadow-dock`，由三段竖线分隔区域构成：① 五项实训工具单选组（选择 / 布线 `1.5mm²` / 螺丝刀 / 剪线钳 / 验电笔，`aria-pressed="true"` 切为技术青实底白字）；② `22×22px` 国标五色线标按钮组（选中叠 `1px` 技术青外环）；③ 施工安全档切换钮（规范施工档 / 高效联调档）。
- **Camera Telemetry HUD (`.stage-cam-hud`)**: 悬浮于视口右下角，高 `40px`、`4px` 倒角，单行展示当前视角模式（第一视角漫游 / 工位正视聚焦）、实时等宽三维坐标（`X/Y/Z m`），工位聚焦时右侧以琥珀胶囊实时高亮当前 3D 端子编号及待接起点。
- **3D-to-2D Cross-Highlight Anchor Row (`.anchor-row-btn`)**: 抽屉内端子列表行，悬停点亮技术青框线，与 3D 场景 `#d97706` 端子环双向联动，激活态同步切换为琥珀浅底与琥珀边框（`.anchor-row-active`）；双视角相机切换耗时 `250ms` 三次缓出（`easeOutCubic`，无障碍减动效模式 `0ms`）。

### Named Rules
**The Cross-Highlight Linkage Rule.** 三维配电盘端子选择（`#d97706` 琥珀色 3D 定位环）与右侧抽屉端子列表行（`.anchor-row-active` 琥珀浅底 + 琥珀边框）必须双向实时同步，并同时通过键盘 `Tab / Enter / Esc` 可达。

## Do's and Don'ts

### Do:
- **Do** 默认以浅色投影主题（`--bg-canvas: #edf2f6`、`--bg-surface: #ffffff`、`--chrome-bar-bg: #0f3d4c`）启动，并确保所有新增 2D 面板与 3D 视口材质同时响应 `data-theme="light" | "dark"` 切换。
- **Do** 对所有电气读数、编号（`E-01`、`A-01`、`QF1`）、坐标（`X/Y/Z`）、I/O 地址（`I0.0 / X000`）与计时器（`00:00:00`）应用 `Hack` 等宽字族与 `font-variant-numeric: tabular-nums`。
- **Do** 保持工作台右侧仅存在单一 `312px` 按需浮动抽屉（`height: auto`，`max-height: calc(100% - 76px)`），并在切换至工位聚焦模式时执行 `240ms` 指数缓出自动退让（`prefers-reduced-motion: reduce` 下为 `0ms`）。
- **Do** 使用 `Icons.tsx` 规范的 `14×14`（品牌铭牌图标 `18×18`）、`viewBox="0 0 16 16"`、`strokeWidth={1.5}` 线性内联 SVG 图标，所有图标随 `currentColor` 继承文字色彩。
- **Do** 为待接入模块的界面槽位提供诚实清晰的能力说明与结构化键值表（如万用表未搭接显示 `---.-`，PLC 未连接显示灰点与空闲状态），绝不填充伪造的实时波形或假连接态。
- **Do** 遵守键盘无障碍焦点环规范（`:focus-visible` 使用 `2px solid var(--signal-focus)`、`outline-offset: 2px`）与 `1280×720` 响应式降级断点（`1360px` / `1340px`）。

### Don't:
- **Don't** 将界面改回高对比暗黑科技风默认主题、添加玻璃拟态大面积高斯模糊、霓虹外发光或装饰性渐变背景，避免教室高亮投影下发灰失真与集显机房掉帧。
- **Don't** 在三维工作台增加常驻左侧固定栏或双侧固定抽屉挤压 `workbench-stage`（任何状态下不得低于 `640px` 最小净宽）。
- **Don't** 使用外部在线字体 CDN、Emoji 图标、Unicode 符号充当工具图标，或将大段中文正文设为等宽字体。
- **Don't** 在按钮、卡片、状态铭牌上叠加硬偏移阴影、大写装饰性眉标（kicker/eyebrow）或无实际语义的动画徽标。
- **Don't** 将尚未建立真实物理/通讯会话的 PLC 状态渲染为绿色 `RUN` 同步态，或隐藏顶栏常驻的 `★(1)` 录屏控制与计时指示器。
- **Don't** 忽略 `prefers-reduced-motion: reduce` 偏好设置或修改 `training-room-viewport.ts` 的 `SRGBColorSpace` + `NoToneMapping` 校准策略导致 2D/3D 肤色割裂。
