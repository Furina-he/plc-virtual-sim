# 当前阶段工作单：R7 姊妹仓 `virtual` 同源家族 UI 与教学布局升级

> 状态：**待启动（文档已同步，业务源码尚未开始改造）**  
> 决策依据：[ADR-008](../adr/008-virtual-family-ui-layout-upgrade.md)、[ADR-007](../adr/007-ui-architecture-and-interaction-overhaul.md)、[ADR-006](../adr/006-schematic-and-workbench-ux-overhaul.md)、[DESIGN.md](../../DESIGN.md)  
> 接力说明：本工作单由上一会话完成调研、方案定稿与活规格同步；`DESIGN.md` 与 `docs/specs/*` 已更新至 `R7` 目标终态，**`apps/desktop` 与 `packages/hmi-studio` 源码仍处于 `R6` 基线（commit `b5a51b3`）**，新会话可直接按 `R7a → R7d` 顺序推进，无需重复发起设计选型。

---

## 1. 阶段目标与硬性约束

- **核心定位（原始需求 `3.2.2`）：** 以**学生动手实训与引导学习**为主角，兼顾教师课堂一键示范/加密出题与 **`7` 处 `▲` 条款招投标截图举证清晰度**；与团队自有姊妹仓 `Furina-he/virtual`（本地参考 `D:\desk\Desktop\virtual`）保持**同源家族视觉与排版体系**。
- **锁定技术栈与合规红线：** 延续 `Tailwind CSS v4` + `shadcn/ui`（Nova / `radix-ui`）+ `lucide-react` + `motion` + `react-resizable-panels` + `@dnd-kit` + `zustand/zundo` + `cmdk` + `sonner` + `react-hotkeys-hook`；**严禁引入 `AnxForever/ui-vault` 任何源码/样式**，严禁引入被 `scripts/check_ui_deps.py` 拦截的依赖或手写原生控件。
- **零回潮基线：** 保留 `R6` 全部交互契约（顶栏 `<= 9` 主控按钮、中央 3D 净宽 `>= 640px`、`bottom-right` 唯一 `notify()` 通道且零 `toast.success`、零 `.stage-banner`、模态 `Escape` 零穿透、可见界面零代码术语、`SimWorker` / `UPI` / `.plcproj` / `zundo` 安全边界不变）。

---

## 2. 执行包拆解（`R7a → R7d`）

### `R7a` — 同源 Zinc `OKLCH` 令牌、离线字体与基础原语统一
- [ ] **离线字体接入与包体核验：** 在 `apps/desktop/package.json` 引入 `@fontsource-variable/noto-sans-sc` 与 `@fontsource-variable/jetbrains-mono`（`SIL OFL 1.1`，保留 `dseg` `DSEG7 Classic`），全量离线随包打包；核查离线构建产物体积增量（如全量 CJK 可变字体过大，记录数据并评估常用中文子集构建）；同步登记至 `THIRD_PARTY_NOTICES.md` 并清理不再引用的旧 `Inter`/`Hack` `.woff2`（确认无测试/样式残留引用后）。
- [ ] **双主题 `OKLCH` 令牌与圆角阶梯：** 重写 `apps/desktop/src/styles/globals.css` 为纯净 Zinc `OKLCH`（Light 纯白底 `oklch(1 0 0)` / `--sidebar: oklch(0.985 0 0)` / `--muted: oklch(0.967 0.001 286.375)` / `--border: oklch(0.92 0.004 286.32)`；Dark 深石墨 `oklch(0.141 0.005 285.823)` / `--card/--sidebar: oklch(0.21 0.006 285.885)`）+ **深青蓝主色**（Light `oklch(0.50 0.13 220)`，Dark 校准至 WCAG AA `>= 4.5:1` 文本对比度）；同步更新 `apps/desktop/electron/main.ts` 的 `titleBarOverlay` 配色与 `packages/scene-3d` 浅/暗环境协调色。
- [ ] **字号底线与原语对齐：** `--radius` 调整为 `0.625rem`（`sm: 6px / md: 8px / lg: 10px`），分栏接缝保持 `rounded-none`，移除卡片上大于 `1px` 的彩色左/右装饰粗边框（如 `border-l-4`）；核查 `apps/desktop/src/components/ui/` 中 `tabs.tsx`（支持简洁 `variant="line"` 下划线风格）、`button.tsx`、`card.tsx`、`badge.tsx`、`sheet.tsx`，全量清理业务代码中 `9–11px` 极小字号（全局最小字号下限 **`12px` / `text-xs`**，正文 `14px`，标题上限 `18px`）。

### `R7b` — `LauncherHall` 两栏教学大纲重构（参考 `virtual` `HomePage`）
- [ ] **取消固定右侧 `356px` 预览栏，改为清爽两栏：** 重构 `apps/desktop/src/components/LauncherHall.tsx`——左侧 **`192px` 窄导航**（品牌标、`3D 元器件百科 (38)`、`基础电气控制 (8)`、`PLC 自动化场景 (20)`、分割线下 `自由配电柜 / 变频器独立调试台 / 打开工程与考卷`，底部固定 `演示字号 1.25×`、`亮/暗主题` 与 `关于与系统诊断`）；右侧宽阔主区顶部一行 **`继续上次实训`** 续接卡（对齐 `virtual` 样式）。
- [ ] **分组教学大纲行 + 同行前置搜索：** 模块 `line` 分类 Tab（PLC 保留 `全部 / 逻辑 / 运动 / 过程 / 含 HMI`）与实时搜索框（内置 `Ctrl+K` `<Kbd>` 提示与清除按钮）置同一水平行；下方按教学阶段/工艺类别分组渲染舒展项目行（`divide-y rounded-md border`，每行展示等宽编号、名称、关键规格/电机连片/HMI 徽章、本地进度 `进度 X/Y` 或 `未开始`、默认主按钮 `引导接线 / 进入实训`，电工行附轻量 `自主 / 示范 / 排故` 快捷入口与 `预览` 按钮）。
- [ ] **按需右侧 `Sheet` 预览抽屉：** 点击行或 `预览` 滑出 shadcn `Sheet`，完整展示复用自 `apps/desktop/src/components/SchematicPreview.tsx` 的 `GB/T 4728` 矢量原理图 / `P&ID` 工艺简图 / 器件家族剖面图、必备 BOM（支持点击器件直跳 `DevicePediaView`）、闭环验机要点与四模式启动按钮；`Escape` 正常关闭。

### `R7c` — `WorkbenchShell` 底部宽幅横栏坞与阶段化工作台升级
- [ ] **嵌套可调分栏 `左 | 中(上 3D + 下宽幅横栏坞) | 右`：** 在 `apps/desktop/src/components/WorkbenchShell.tsx` 中将中央区域升级为上下嵌套 `ResizablePanelGroup`；**底部宽幅横栏坞默认折叠**（不压扁 `1280×720` 首屏 3D 视口），打开「原理图」或切换 `原理对照` / `仪表排故` 时平滑拉出（约 `38%–44%` 高度）。
- [ ] **底栏三大宽幅内容视图：** ① 电工 **`960×560` 横向 `GB/T 4728` 交互式原理图**（复用 `apps/desktop/src/components/workbench/InteractiveSchematicView.tsx`，保留缩放平移、两点直连、搭表笔与一键弹 Electron 独立对照窗）；② **左屏右控横版万用表**（`DSEG7 Classic` 液晶读数屏固定左侧、量程/表笔/熔断恢复按钮在右侧，零竖向滚动）；③ PLC 场景**实时 I/O 监控条**。
- [ ] **3D 视口内单行工具条 + 阶段预设 + 状态栏：** 梳理 `WorkbenchTopBar.tsx`、`WorkbenchBottomBar.tsx`、`WorkbenchStageOverlays.tsx`、`TaskGuideCard.tsx` 与 `WorkbenchInspectorTabs.tsx`——3D 视口顶部保留**单行紧凑控制条**（严禁两行溢出）；左栏收起时左上角浮出「当前一步」迷你胶囊；阶段预设（`接线专注 / 原理对照 / 仪表排故 / 专注 3D`）与左/底/右三栏独立开关收进顶栏视图菜单与 `Ctrl+K`（守住顶栏 `<= 9` 主控按钮）；窗口底端新增 **`26px` 诚实状态栏**（供电/仿真态、导线与紧固计数、PLC 诚实三态、录屏态与诊断入口），确保 `bottom-right` `Toaster` 位于状态栏之上且不遮挡底栏主控钮。

### `R7d` — 3D 百科大画幅、I/O 三栏可视化拖拽、`hmi-studio` 对齐与双主题验收
- [ ] **`DevicePediaView` 单侧栏 + 大画幅 3D：** 更新 `apps/desktop/src/components/DevicePediaView.tsx`——仅保留 **1 根 `240px` 可折叠左栏**（4 大家族胶囊 + 搜索），中央大画幅 3D 视口顶部采用极简单行条（`爆炸拆解 0–100% 滑块 / 外壳透视 / 端子标注 / 模拟动作 / 复位`），右侧 `320px` 顶部展示规格芯片行与统一 `GB/T 4728` 符号，下方使用 `line` 3 Tab 并支持直跳关联实训。
- [ ] **`IoMappingModal` 三栏可视化拖拽视图：** 更新 `apps/desktop/src/components/workbench/IoMappingModal.tsx`——基于现有 `@dnd-kit/core` 新增默认**可视化三栏拖拽映射视图**（左 `3D 传感器输入` → 中 `西门子/三菱 PLC 实体端子与运行灯卡片` → 右 `3D 执行器输出`，冲突地址配斜纹与语义高亮），保留一键切回紧凑表格精确编辑、真机偏移模板、`Ctrl+Z/Y` 撤销、CSV/Markdown 导出与 `Escape` 安全关闭。
- [ ] **`HmiWorkbenchModal` 与 `packages/hmi-studio` 同源对齐：** 更新 `apps/desktop/src/components/workbench/HmiWorkbenchModal.tsx` 与 `packages/hmi-studio/src/`（`HmiStudioCanvas.tsx`、`components/ui/hmi-primitives.tsx`），同步消费 Zinc `OKLCH` + 深青蓝令牌与 `12px` 字号底线，强化 7 寸触摸屏边框与设计/运行双态辨识度。
- [ ] **回归单测、实机双主题截屏与云端 CI 收口：** 更新/增补受布局变更影响的回归测试（如 `apps/desktop/src/r5-schematic-and-ux.test.ts`、`apps/desktop/src/r6-review-regressions.test.ts`）；在本机完成 `1280×720` **Light / Dark 双主题 + `1.25×` 演示字号** 实机 PNG 逐张读图验收（覆盖 `7` 项 `▲` 举证级画面）；运行 `check_docs.py`、`check_ui_deps.py` 与 GitHub Actions `.github/workflows/ci.yml` 全绿通过。

---

## 3. 客观验收门槛（Definition of Done）

| 验收项 | 量化门槛 | 校验方式 |
| :--- | :--- | :--- |
| [ ] **机械守卫与合规零违规** | `check_docs.py --root . --check-code-refs` 与 `check_ui_deps.py --root .` 均为 `0 FAIL`；无 `AnxForever/ui-vault` 源码/禁用依赖；新增离线字体已登记 `THIRD_PARTY_NOTICES.md` | 本机 Python + 云端 CI |
| [ ] **排版、字号与对比度** | 离线 `Noto Sans SC` / `JetBrains Mono` / `DSEG7` 生效且零公网请求；全局可见最小字号 `>= 12px`；深青蓝主色在 Light/Dark 下文本对比度 `>= 4.5:1`；零 `border-l-4` 装饰粗边框 | `1280×720` 实机检查 |
| [ ] **两栏大厅与 `Sheet` 预览** | `LauncherHall` 为左 `192px` 窄导航 + 右分组大纲行，同行搜索含 `Ctrl+K`；点击行/预览可滑出 `Sheet` 展示完整原理图/P&ID 与 BOM 并直跳 3D 百科，`Escape` 正常关闭 | 实机交互 + 截屏 |
| [ ] **工作台底栏坞与 `<= 9` 顶栏** | 底栏默认折叠（首屏 3D 高度不被压扁），展开后横向 `GB/T 4728` 原理图与左屏右控万用表零竖向狂滚；中央 3D 净宽 `>= 640px`；顶栏可见主控按钮 `<= 9` 个（含录屏态） | `1280×720` & `1.25×` 截屏 |
| [ ] **百科大画幅与 I/O 三栏视图** | `DevicePediaView` 单左侧栏 `240px` + 顶部单行拆解条，爆炸 `65%–100%` 不出画；`IoMappingModal` 默认三栏可视化拖拽 + 可切表格，`Escape` 不穿透 3D 机位 | 实机交互 + 截屏 |
| [ ] **R6 交互卫生零回潮** | `0` 条 `toast.success`、`0` 处 `.stage-banner`、`0` 处通知遮挡顶栏/底栏主控、`0` 处可见工程术语、`0` 条控制台 SVG/运行时报错 | 单测 + 实机控制台 |
| [ ] **7 项 `▲` 截图举证与云端 CI** | 3D 百科、线路搭建、参数整定、仪表检测、PLC 通讯、I/O 配置、排故工单 7 类核心画面在 `1280×720`（Light/Dark/`1.25×`）读图通过；`gh workflow run ci.yml` 全绿 | 读图工具 + GitHub Actions |
