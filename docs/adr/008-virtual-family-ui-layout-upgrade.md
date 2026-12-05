# ADR-008: 姊妹仓 `virtual` 同源家族 UI 与教学布局升级（并否决 `ui-vault`）

- **状态：** `Accepted`（文档已同步，源码按 `R7` 阶段工作单执行）
- **日期：** `2026-12-05`
- **影响的活规格：** `DESIGN.md`、`docs/specs/stack-and-rules.md`、`docs/specs/feature-workbench-and-tools.md`、`docs/specs/feature-device-pedia.md`、`docs/specs/feature-plc-hmi-and-scenes.md`、`docs/plan/ROADMAP.md`、`docs/plan/current-phase.md`

---

## 1. 背景与触发问题

在 `R6`（[ADR-007](./007-ui-architecture-and-interaction-overhaul.md)）完成 `Tailwind CSS v4 + shadcn/ui (Radix)` 组件底座锁定与交互缺陷清零后，实机审视发现前端**工程底座已稳，但视觉与教学空间观感仍偏简陋**：

1. **排版发紧、中文字体观感偏旧：** 大量控件使用 `10–11px` 小字、`h-6.5 / h-7` 紧凑高度与 Windows 默配 `Microsoft YaHei UI` 回退字体，在 `1280×720` 教室投影下显得拥挤发糙；冷灰底色（`#f1f5f9` / `#d4dee7`）叠加 `4px` 硬框缺少纯净表面纯度与呼吸感。
2. **启动大厅三栏常驻割裂：** 固定三栏（左导航 + 中窄清单 + 右 `356px` 常驻预览）呈典型后台文件表观感；而原始需求文档（`3.2.2`）明确指出本软件**以培养学生动手职业能力为主**，并有 **7 处 `▲` 条款要求提供加盖公章的软件截图举证**，需要更舒展、洁净、具商业交付质感的教学界面。
3. **横向原理图与窄竖栏比例失配：** `E-01..E-08` 标准 `GB/T 4728` 原理图为 **`960×560` 横向 `16:9` 比例**，仅放于左侧窄竖栏会挤压 3D 视口且难以一眼读全主/控回路；万用表放在窄右栏也存在竖向滚动。
4. **姊妹产品家族割裂：** 团队自有姊妹仓 `Furina-he/virtual`（《电工电子技术虚拟仿真实训》，[ADR-006](./006-schematic-and-workbench-ux-overhaul.md) 已获所有者跨仓授权复用）已验证了一套面向高校/职校课堂的纯净 Zinc `OKLCH` + `Noto Sans SC Variable` + `JetBrains Mono Variable` + `12px` 字号底线 + **「上 3D + 下宽幅横栏坞」** 布局，若同校并装两套软件，保持同源家族感可大幅降低师生学习成本。

---

## 2. 备选方案对比

| 决策维度 | 方案 A（采纳） | 方案 B（放弃） |
| :--- | :--- | :--- |
| **外部快照仓 `AnxForever/ui-vault`** | **明确拒绝引入代码或接入 registry**（仅允许个人概念层面参考交互思路） | 拷贝 `affectui`（339 项）或 `kobra`（86/96 项）源码。**否决理由：** ① 仓库自有脚本为 `PolyForm Strict 1.0.0`（严格非商业，禁止商用/客户交付/投标/分发），且 `LICENSE` 不代授上游版权，`kobra` 仅 11 项免费原件、其余付费组件商业授权需 \$199/\$499 并为 749 KB minified chunk 提取物，违反 `MIT / Apache-2.0 / BSD / ISC` 合规红线；② `kobra` 依赖 `@base-ui/react` + `@tabler/icons-react`（被 `check_ui_deps.py` 禁止），`affectui` 脱离 Tailwind 使用独立 CSS；③ 目录以 AI Agent / 对话组件为主，与工业 PLC 教学失配 |
| **整体视觉与主色策略** | **同源 `virtual` 家族升级 + 深青蓝主色区分：** 复用 `virtual` 的纯净亮白/暗色 Zinc `OKLCH` 表面、`--radius: 0.625rem` 圆角阶梯（`6/8/10px`）、`line` 下划线 Tab、`12px` 最小字号下限与离线 `Noto Sans SC Variable` / `JetBrains Mono Variable`；主色采用**深青蓝（Light `oklch(0.50 0.13 220)` / Dark 经 AA 对比度校准）**，既与 `virtual` 工程蓝（`hue 263`）同属一脉，又一眼区分两门课程 | 彻底另起一套高装饰跨界视觉世界（破坏两套教学软件家族统一性），或继续维持偏闷冷灰 `#f1f5f9` + `4px` 硬框 + `10px` 紧凑字号 |
| **启动大厅 `LauncherHall` 布局** | **参考 `virtual` 两栏教学大纲 + 按需 `Sheet` 预览抽屉：** 左 `192px` 窄导航 + 右宽阔主区（顶部「继续上次实训」横条 + 模块 `line` Tab + 同行前置搜索框 `Ctrl+K` + 按阶段/工艺分组的舒展项目行、本地进度与一键启动），点击详情滑出右侧 `Sheet` 展示完整 `GB/T 4728` 矢量原理图 / `P&ID` 工艺图、BOM（直跳 3D 百科）与四模式入口 | 维持固定三栏常驻列表，或直接改用纯重型大图卡片墙导致 20 项 PLC 场景检索效率下降 |
| **工作台 `WorkbenchShell` 布局** | **借鉴 `virtual` `左 \| 中(上 3D + 下宽幅横栏坞) \| 右` + 适配 `1280×720`：** 底栏**默认折叠**保障首屏 3D 高度，切「原理对照」/点原理图或排故仪表时平滑拉出，舒展呈现横向 `960×560` 原理图、左屏右控横版万用表或 PLC 实时 I/O 条；同时**保留 `PLC` 已优于 `virtual` 的 `<= 9` 顶栏按钮与 `bottom-right` 唯一去重通知** | 照搬 `virtual` 默认四块全开与 14+ 顶栏按钮（在 `1280×720` + `148px` Electron 三键安全区下会压扁 3D 并挤爆顶栏） |
| **3D 元器件百科 `DevicePediaView`** | **1 根紧凑可折叠左栏（`240px`）+ 大画幅 3D 视口：** 复用 `virtual` 单行顶部拆解条（爆炸滑块/透视/端子标注/模拟动作/复位）、规格芯片行与下划线 3 Tab，把 `~55%+` 宽度让渡给 3D 爆炸模型 | 照搬 `virtual` 的 `3+3+6` 双左栏（面向 176 项二级树；本仓仅 38 种一级家族器件，双左栏浪费 50% 宽度） |

---

## 3. 最终决定与执行边界

1. **严守合规与锁定栈：** 继续锁定 [ADR-007](./007-ui-architecture-and-interaction-overhaul.md) 前端依赖栈与 `scripts/check_ui_deps.py`（`0 FAIL`），严禁引入 `AnxForever/ui-vault` 任何源码、样式或禁用依赖。
2. **新增离线字体包（`SIL OFL 1.1`）：** 在 `R7a` 引入 `@fontsource-variable/noto-sans-sc` 与 `@fontsource-variable/jetbrains-mono`（与 `virtual` 同源，保留 `dseg` `DSEG7 Classic`），全量离线随包打包并同步登记至 `THIRD_PARTY_NOTICES.md`；同时核验离线包体增量（若全量可变 CJK 字体包体超出离线安装包预期，须采用按常用中文子集构建并保留系统字体安全回退）。
3. **同源家族排版与令牌规则：**
   - 采用纯净 Zinc `OKLCH` 双主题令牌（默认 Light Classroom 纯白底 + 一键 Dark Lab 深石墨底）+ 深青蓝 `--primary`（`>= 4.5:1` WCAG AA 文本对比度校验）；
   - 全局最小字号 **`12px`（`text-xs`）**，正文 `14px`（`text-sm`），标题上限 `18px`；
   - 基础圆角 `--radius: 0.625rem`（`sm: 6px / md: 8px / lg: 10px`），分栏分割区直角相接（`rounded-none`），**禁止**在卡片上使用大于 `1px` 的彩色左/右装饰粗边框（如 `border-l-4`）；
   - 保持 `Flat-By-Default`（静态区域靠 `1px solid var(--border)` 与浅底差分层，柔和阴影仅用于脱离文档流的浮层）。
4. **分阶段落地于 `R7`（插入 `R6` 与 `P5` 之间）：** 拆分为 `R7a`（令牌/字体/原语）→ `R7b`（两栏教学大纲大厅 + `Sheet` 原理图预览）→ `R7c`（工作台底部宽幅横栏坞 + 阶段预设 + 状态栏）→ `R7d`（3D 百科大画幅 + I/O 三栏可视化拖拽 + `packages/hmi-studio` 同源对齐 + `1280×720` 双主题/`1.25×` 实机截屏验收与云端 CI 全绿）。
5. **与 `R6` 交互契约完全兼容：** 绝不回潮 `toast.success`、`.stage-banner`、手写原生控件、顶栏超 `9` 按钮、模态 `Escape` 穿透或研发术语泄漏；`SimWorker`、`UPI`、`zundo` 撤销安全边界与 `.plcproj` 存档格式保持 100% 向后兼容。
