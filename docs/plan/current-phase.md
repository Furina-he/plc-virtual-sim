# 当前阶段工作单：R6 前端 UI 组件体系锁定（shadcn/ui Nova）与交互体验重构

> 状态：进行中。依据 [ADR-007](../adr/007-ui-architecture-and-interaction-overhaul.md) 与新版 [DESIGN.md](../../DESIGN.md)，在 P5 离线 NSIS 安装包最终打包前插入本阶段，一次性解决手写 CSS/控件粗糙与基线实测暴露的交互摩擦问题（P5 本机原厂 PLC 硬件在环联调可并行推进，NSIS 安装包交付于本阶段收口后执行）。

---

## 1. 阶段目标与执行包（U0 → U4）

### U0：基础设施、设计令牌与防回潮守卫
- 接入锁定单一前端依赖：`tailwindcss` v4 + `@tailwindcss/vite`、`class-variance-authority`、`clsx`、`tailwind-merge`、`tw-animate-css`（仅限 `components/ui/` 内部）、`motion`、`@dnd-kit/core` + `@dnd-kit/sortable`、`react-hotkeys-hook`，并在 `THIRD_PARTY_NOTICES.md` 登记全部新增依赖与离线 **`Inter`** 字体（替换 `Arimo`，保留 `Hack` 与 `DSEG7 Classic`）。
- 初始化 `shadcn/ui`（**Nova 风格 · Radix 底座 · Lucide 图标**，圆角收紧至 `radius-sm` 约 `4px`），按需通过 `pnpm dlx shadcn add` 将核心组件源码落入 `apps/desktop/src/components/ui/`：`button`、`button-group`、`tabs`、`toggle-group`、`dialog`、`alert-dialog`、`sheet`、`popover`、`command`、`select`、`slider`、`switch`、`checkbox`、`tooltip`、`kbd`、`scroll-area`、`collapsible`、`badge`、`card`、`item`、`empty`、`alert`、`context-menu`、`resizable`、`sonner`、`separator`、`input`。
- 在 `apps/desktop/src/styles/globals.css` 建立完整 Light / Dark shadcn 语义令牌（中性色 `40px` 标题栏、技术青仅作 `--primary` 点缀）及四组领域命名空间（`--phase-*`、`--bp-*`、`--meter-*`、`--signal-*`），并同步更新 `apps/desktop/electron/main.ts` 的 `titleBarOverlay` 明暗中性色值。
- 实现唯一通知封装 `apps/desktop/src/lib/notify.ts`（底层 `sonner` 移至 `bottom-right`、严禁 `toast.success`、同类告警按状态边沿去重、切场景自动 `toast.dismiss()`）与统一作用域快捷键注册表 `apps/desktop/src/lib/hotkeys.ts`（基于 `react-hotkeys-hook`）。
- 新增零负载防回潮脚本 `scripts/check_ui_deps.py` 并接入 `.github/workflows/ci.yml`：拦截禁止重复依赖清单、拦截 `components/ui/` 之外业务代码直写 `<button` / `<select` / `<input type="range"` / `<dialog` / 手写 CSS `@keyframes` / `transition:` / 直调 `toast.success` / `.stage-banner`（允许领域例外写 `// ui-allow: <原因>`）。

### U1：桌面外壳与启动大厅迁移
- 抽离三端共享的中性色 `40px` 统一标题栏组件（大厅、工作台、3D 百科共用），顶栏主控按钮严格收敛至 **`<= 9` 个**，彻底消除 `1280×720` 项目名截断。
- 重构 `LauncherHall.tsx`：使用 shadcn `Button`、`Input`、`ToggleGroup`、`ScrollArea`、`Badge`、`Item`、`Tooltip`、`Separator` 重建左轨、中栏检索/目录与右栏规格检查器，保留现有 `GB/T 4728` 原理图与 `P&ID` 预览组件并修复 `plc-pid-diagrams.tsx` 中 `<polyline>` 非法 `M` 命令报错（改 `<path>`）。
- 同步重构 `CommandPalette.tsx`（基于 shadcn `Command`），按当前电工/PLC 场景上下文过滤命令，展示单键工具快捷键 `Kbd` 与视图覆盖项。

### U2：工作台拆解与 8 条交互原则闭环（根治基线 P0/P1）
- 将 `3,770+` 行 `WorkbenchShell.tsx` 拆分为职责清晰的子模块（顶栏、左停靠区、中央 3D 舞台覆层、底栏工具/操控台、右停靠检查区、快捷键与通知桥接）。
- **彻底清除 P0 缺陷：**
  1. 废除 `.stage-banner` 通道，消除与 Toast 顶中叠压与跨模式残留；
  2. 修复 `measureMultimeter` `useEffect` 依赖 `simSnap?.tick` 引发的带电 `Ω` 档无限告警风暴与重复扣分——改为状态边沿单次触发，仪表面板展开时在 LCD 下方就地提供 **`[立即拉闸断电]` + `[更换熔断器]`**，仅面板折叠时退回单次 `bottom-right` Toast；
  3. 业务全量禁发 `toast.success`（含 0 分提交、紧固导线、更换熔断器、卡装元件等）。
- **任务驱动自适应布局：** 左栏切至「原理图」页签自动平滑扩宽至可读幅宽（约 `420px`，保证 3D 舞台 `>= 640px`），切回「步骤向导」自动收窄；选万用表/验电笔或进入排故自动展开右侧对应页签；四套预设移出顶栏进入视图菜单与 `Ctrl+K`。
- **事前预防与免确认撤销：** 同实训断电态切换模式/拆线/清空导线取消二次确认窗（直接执行 + 带 `[撤销]` 提示）；带电切换弹出 `AlertDialog` 提供 `[拉闸断电并切换]`；录屏中点击「大厅」不再静默禁用，弹出 `AlertDialog` 提供 `[停止保存并返回]` / `[继续录屏]`；禁用控件一律配 `Tooltip` 解释原因。
- **高频信息重构与 Motion 动效：** 右侧「装调」页签将**已接导线清单（含未紧固一键筛选/紧固）置顶**，导轨装拆与端子定位以 `Collapsible` 折叠；`QuickTargetWiringDock` 改为按器件清晰分组 + `ScrollArea` 防裁切 + `motion` 因果滑入；导线就地操作同步接入 shadcn `ContextMenu`；A-04 等自动化场景底栏全面换用 shadcn `Button` + `Slider` 并清除「接线数据源」等工程术语与过时引导文案。

### U3：3D 百科、模态窗口与拖拽组态迁移
- 将 `IoMappingModal.tsx`、`HmiWorkbenchModal.tsx`、`SystemDiagnosticsModal.tsx` 全部迁移为 shadcn `Dialog`（全屏遮罩覆盖顶栏、原生 `Escape` 关闭与焦点陷阱），配合 `react-hotkeys-hook` 在弹窗打开时自动禁用 `workbench-3d` 作用域，**彻底根除 `Escape` 穿透破坏 3D 机位与「岛台+漫游」双高亮问题**。
- 在 `HmiWorkbenchModal`（设计态控件摆放/排序）与 `IoMappingModal`（点位拖拽绑定）接入 `@dnd-kit/core` + `@dnd-kit/sortable`，修正 HMI 模态标题与实际控件数不一致问题，去重自动化场景顶栏与右栏重复入口。
- 将 `DevicePediaView.tsx` 迁移至共享中性色标题栏与 shadcn `Input` / `ToggleGroup` / `Tabs` / `Slider` / `ScrollArea` / `Tooltip`，优化浅色背景下白色器件轮廓辨识度与左侧目录长标题展示。

### U4：旧样式清零、量化基线复验与全量回归
- 将 `apps/desktop/src/styles.css` 从 4,481 行收缩至 300 行以内（仅保留 Tailwind 入口、令牌及少量原理图/液晶/3D 领域样式），彻底删除自造控件类与自写 `SearchableCombobox.tsx`（改由 shadcn `Popover` + `Command` 组成）。
- 在本机 `1280×720`（Light / Dark 双主题 + `1.25×` 课堂字号）复跑 5 项核心任务走查脚本并逐张读图验收，验证全部量化指标达标。

---

## 2. 客观验收门槛（Acceptance Gates）

| 验收项 | 基线实测（2026-12-05） | R6 必达门槛 |
| :--- | :---: | :---: |
| [ ] **UI 依赖与原生控件守卫** | 4,481 行手写 CSS，无守卫 | `python scripts/check_ui_deps.py --root .` 为 `0 FAIL`，`styles.css` `<= 300` 行，禁止依赖零引入 |
| [ ] **工作台顶栏控件数与截断** | 14 按钮，项目名截断 | 顶栏可见主控按钮 `<= 9` 个，`1280×720` 与 `1.25×` 字号下零文字截断、零横向溢出、3D 舞台 `>= 640px` |
| [ ] **唯一通知通道与零风暴** | 3 条冗余成功 Toast、Ω 档 10s 连发 8 次且盖顶栏跨场景泄漏、3 处 Banner/Toast 叠压 | `toast.success` 为 `0`、`.stage-banner` 清零、通知定位 `bottom-right` 零遮顶栏、带电 Ω 档单次边沿触发且切场景清零 |
| [ ] **模态 `Escape` 与快捷键作用域** | I/O 与 HMI 模态 `Escape` 关闭 `0/2` 且穿透切漫游 | `Escape` 关闭 `2/2` 且 3D 机位零漂移；快捷键全部经 `react-hotkeys-hook` 作用域注册 |
| [ ] **高频任务开销与术语清零** | T1 开销点击 6 次、露出「接线数据源」、1 条 SVG 控制台报错 | T1 开销点击 `<= 2` 次、可见界面零工程术语、`0` 条控制台 SVG/运行时报错 |
| [ ] **实机双主题视觉与全量 CI** | — | 完成 `1280×720` Light / Dark / `1.25×` 实机 PNG 读图验收；`check_docs.py --check-code-refs`、`pnpm typecheck`、`pnpm test:unit`、`pnpm validate:assets`、`pnpm verify:coi`、`.NET` 测试与云端 CI 全绿 |
