# ADR-007: 前端成熟组件体系锁定（shadcn/ui Nova）与交互体验重构

- **状态：** `Accepted`
- **日期：** `2026-12-05`
- **影响的活规格：** `AGENTS.md`、`DESIGN.md`、`docs/specs/stack-and-rules.md`、`docs/specs/feature-workbench-and-tools.md`、`docs/specs/feature-circuit-and-faults.md`、`docs/specs/feature-plc-hmi-and-scenes.md`、`docs/plan/ROADMAP.md`、`docs/plan/current-phase.md`

---

## 1. 背景与触发问题

在 `ADR-006` 落地原理图引擎与基础可调分栏后，对桌面端开展了源码盘点与 `1280×720`（Mock 模式）全量 5 项核心学生任务基线实机走查，确认前端视觉观感粗糙、“AI 味”重且交互摩擦突出：

1. **缺乏统一可控的组件层，手写样式与控件失控：** `apps/desktop/src/styles.css` 膨胀至 **4,481 行**手写 CSS，`WorkbenchShell.tsx` 达 **3,770+ 行**；虽已安装 `radix-ui`，实际仅在 4 处用了 `Dialog`、18 处用了 `Popover`，其余页签、分段器、Tooltip、滑块、开关、下拉菜单、滚动区、折叠面板及 `IoMappingModal` / `HmiWorkbenchModal` 全部手工拼装；`DESIGN.md` 以 555 行逐像素堆叠 100+ 十六进制色值与营销式命名规则，进一步加剧视觉失真与风格分裂。
2. **双通知冲突 + 万用表轮询 Toast 风暴（P0）：** `App.tsx` 的 `<Toaster position="top-center" />` 与 `WorkbenchShell.tsx` 的持久 `.stage-banner` 在屏幕顶中正面重叠，且 Toast 直接覆盖 `40px` 标题栏按钮。万用表测量 `useEffect` 依赖 `simSnap?.tick`，带电误切 `Ω` 档后 10 秒内连发 **8 条**红色 Toast、反复扣分 `-40`，切回大厅进入 `A-04` 后仍残留遮挡「运行」按钮；同时 0 分交卷弹绿色 `success` Toast、紧固导线弹笼统的「导线属性已更新」、`partial` 横幅跨模式永不自消。
3. **手写模态框 `Escape` 穿透破坏 3D 机位（P0）：** `IoMappingModal` 与 `HmiWorkbenchModal` 未使用 Radix `Dialog`，按 `Escape` 无法关闭弹窗，反而穿透触发 3D 退出聚焦，将水塔视角踢回空柜子并出现「岛台 + 漫游」双高亮。
4. **开销操作高于有效操作（P1）：** 顶栏塞入 **14 个按钮**（超标 `<= 10`）导致 `1280×720` 下项目名截断；左栏切至「原理图」页签时不自动加宽，图纸缩成不可读小图；可撤销的同实训模式切换仍先弹二次确认、确认后才报带电拦截且无一键拉闸；右侧「装调」把已接导线清单埋在 48 行端子列表最下方；快捷落点浮窗把多个器件粘连在同一行且底行 `M1` 被裁切；T1 接首线并紧固产生 **6 次开销点击**（高于 5 次有效点击）。
5. **细节粗糙与规范缺口（P2）：** 录屏时「大厅」按钮静音禁用但提示仍写「返回实训大厅」；`Ctrl+K` 在 PLC 场景仍列出电工布局预设；A-04 暴露「接线数据源」等工程术语并使用浏览器默认蓝色 `<input type="range">`；`plc-pid-diagrams.tsx` 存在 `<polyline>` 非法 `M` 命令导致控制台报错；英文界面字体 `Arimo` 观感偏旧，深石油青大面积铺底标题栏过重。

---

## 2. 备选方案对比

| 决策维度 | 方案 A（采纳） | 方案 B（放弃） |
| :--- | :--- | :--- |
| **前端组件体系与样式引擎** | **锁定单库成熟栈：** `Tailwind CSS v4` + **`shadcn/ui`（Nova 风格 · Radix 底座 · Lucide 图标，源码拷入 `apps/desktop/src/components/ui/` 完全可控）** + `motion` + `react-resizable-panels` + `@dnd-kit` + `zustand/zundo` + `cmdk` + `sonner` + `react-hotkeys-hook`，并立机械化守卫脚本严禁同类重复依赖与手写原生控件 | 继续在 4,481 行手写 CSS 上修修补补，或引入 MUI / Antd / Mantine 等黑盒重型组件库（样式覆盖成本高且破坏工程紧凑感） |
| **视觉语言微调** | **Nova 结构 + 小圆角（`radius-sm` 约 `4px`）**；标题栏改为中性色（随 `--background` / `--sidebar`），技术青仅作 `--primary` 点缀；英文字体 `Arimo` 换为离线内置 `Inter`（SIL OFL），保留 `Hack` 与 `DSEG7 Classic` | 保留大面积深石油青标题栏与 `Arimo` 字体，或彻底零圆角（Lyra）导致工具栏过硬 |
| **动画分层策略** | `tw-animate-css` 仅允许在 `components/ui/` 内部驱动 shadcn 状态出入场；**业务层动效一律使用 `motion`**，且仅表达空间因果关系 | 全面重写 shadcn 内部动画为 JS Motion（增加无必要维护负担），或放任业务层手写 CSS `@keyframes` / `transition` |
| **通知与布局范式** | 彻底废除 `.stage-banner`，唯一 `notify()` 封装 `sonner` 置于 **`bottom-right`**；**严格禁止 `toast.success`**（守卫脚本强制）；布局与面板尺寸随工具与任务自动适配，四套预设移出顶栏降级为手动覆盖 | 维持双通知通道与顶栏常驻四套手动预设，继续依靠大量成功提示刷屏 |
| **里程碑排期** | **在 `P5` 离线安装包交付前插入 `R6`（U0–U4）专项 UI 与交互重构**；本机 PLC 真机硬件在环联调可与 `R6` 并行，`P5` 最终 NSIS 打包在 `R6` 收口后执行 | 先用粗糙 UI 打包交付 `P5` 再返工，导致二次回归与安装包重验 |

---

## 3. 最终决定与硬性约束

1. **每项前端能力唯一指定成熟库（禁止同类第二套依赖）：**
   - **样式引擎：** `tailwindcss` v4 + `@tailwindcss/vite`
   - **组件源码层：** `shadcn/ui`（Nova 风格 · Radix 底座，源码拷入 `apps/desktop/src/components/ui/`）+ `class-variance-authority` + `clsx` + `tailwind-merge`（`cn()`）+ `radix-ui`（统一包）
   - **图标 / 动效 / 布局 / 拖拽 / 快捷键：** `lucide-react` / `motion`（`motion/react`；`tw-animate-css` 仅限 `components/ui/` 内部）/ `react-resizable-panels` / `@dnd-kit/core` + `@dnd-kit/sortable` / `react-hotkeys-hook`
   - **状态 / 撤销 / 命令 / 通知：** `zustand` + `zundo` / `cmdk` / `sonner`（经业务 `notify()` 统一调用）
   - **离线字体：** `Inter`（替换 `Arimo`）、`Hack`、`DSEG7 Classic`（全量离线内置，SIL OFL 1.1）
   - **明确禁止引入：** `framer-motion`、`react-spring`、零散 `@radix-ui/react-*`、第二套图标库、`classnames`、CSS-in-JS（`emotion` / `styled-components`）、`react-beautiful-dnd`、`redux` / `jotai`、MUI / Antd / Mantine / HeroUI 等第二套组件库。
   - **按需延迟（确需时另立 ADR）：** `@tanstack/react-table`、`react-hook-form`。
2. **严禁重复造轮子与领域自研边界：**
   - 凡锁定依赖可正确表达的组件与交互行为，**严禁自行设计实现**；新增基础控件必须先通过 `pnpm dlx shadcn add` 落入 `components/ui/`。
   - **仅四类领域专有能力允许自研：** ① GB/T 4728 矢量原理图与 P&ID 引擎；② Three.js 三维视口与 3D 拾取/拖拽；③ `DSEG7 Classic` 仪表读数内容区（外壳用 shadcn `Card`）；④ 内置 HMI 触摸屏运行态工业控件（模拟西门子/三菱屏外观）。
3. **八条交互原则与基线量化收口：**
   - 废除 `.stage-banner`，唯一 `notify()` 定位 `bottom-right`、严禁 `toast.success`、同类告警边沿去重且切场景清零；
   - 禁用必有 `Tooltip` 解释原因，有前置条件的拦截必在 `AlertDialog` 或就地控件提供一键出路（如 `[拉闸并切换]`、`[停止保存并返回]`）；
   - 布局随任务自动适配（切原理图自动加宽左栏、选万用表自动展右栏），顶栏按钮收敛至 `<= 9` 个；
   - 已接导线清单在「装调」页签置顶、`QuickTargetWiringDock` 按器件分块配 `ScrollArea`；
   - 可撤销操作免确认直行（配带 `[撤销]` 提示），全量模态切换为 shadcn `Dialog` 并由 `react-hotkeys-hook` 做作用域隔离，彻底根除 `Escape` 穿透；
   - `CommandPalette` 按当前电工/PLC 场景上下文过滤。
4. **机械化防回潮守卫（U0 落地并接入 CI）：**
   - 新增零负载检查脚本 `scripts/check_ui_deps.py`，拦截：① 禁用依赖清单或同类双库；② `components/ui/` 之外业务代码直接写原生 `<button`、`<select`、`<input type="range"`、`<dialog`、手写 CSS `@keyframes` / `transition:` 或直调 `toast.success` / `.stage-banner`（确需领域例外须显式标注 `// ui-allow: <原因>`）。
5. **文档治理收缩：**
   - `DESIGN.md` 原地重写并收缩至约 150 行精简规格，纳入 `.docs-spec.json` 的 `externalLivingDocs` 统一机械巡检，具体样式以 `components/ui/*` 与 `globals.css` 为单一事实源；旧 4,481 行 `styles.css` 在 `R6` 收尾时收缩至 300 行以内。
