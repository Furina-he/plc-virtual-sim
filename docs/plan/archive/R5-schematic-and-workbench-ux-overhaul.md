# 已归档阶段工作单：R5 标准 GB/T 4728 交互式原理图引擎与工作台可调分栏落地

> 状态：已完成（补归档自 R5 阶段，对应 [ADR-006](../../adr/006-schematic-and-workbench-ux-overhaul.md)）。在 R1–R4 视觉与双工作台重构之后完成标准国标原理图体系、独立对照弹窗、可调分栏工作台与低阻力施工交互落地，为 R6 前端组件库锁定迁移奠定功能底座。

## 1. 阶段交付摘要

- **工业级 GB/T 4728 交互式原理图体系：** 新建 `apps/desktop/src/schematics/gb-symbols.tsx`、`electrical-schematics.ts`、`plc-pid-diagrams.tsx`、`pedia-family-cutaways.tsx`、`popout-bridge.ts`、`InteractiveSchematicView.tsx` 与 `SchematicPopoutView.tsx`；为 `E-01..E-08` 与 `VFD-BENCH` 独立构建 `960×560` 一题一图标准原理图（图区列号、主/控分区、真实端子号、导线线号、触点交叉引用表及 `data-terminal` 锚点），为 `A-01..A-20` 构建差异化 `P&ID` 工艺简图，支持缩放平移、逐线接通/紧固/得电态叠加、两点直连接线、表笔直点及独立 Electron 对照窗口实时同步。
- **阶段化可调工作台与课堂套件：** 接入 `react-resizable-panels`、`zundo`、`cmdk`、`sonner`、`lucide-react` 与离线 `DSEG7 Classic` 数码屏字体并登记于 `THIRD_PARTY_NOTICES.md`；在 `WorkbenchShell.tsx`、`topology-history.ts`、`QuickTargetWiringDock.tsx`、`CommandPalette.tsx` 与 `SystemDiagnosticsModal.tsx` 落地可调分栏与布局预设、电工默认「引导接线态（空线+断电）」、单动作导航卡、免切镜快捷落点浮窗、`Ctrl+Z / Ctrl+Y` 撤销重做、`Ctrl+K` 全局命令面板、`1.25×` 课堂演示字号、大厅续接栏及面向学生界面的内部术语清零。

## 2. 客观验收门槛（全部通过）

- [x] **标准原理图与图元完整度：** `E-01..E-08` 与 `VFD-BENCH` 一题一图标准 GB/T 4728 原理图及 `A-01..A-20` 差异化工艺简图均通过 `apps/desktop/src/r5-schematic-and-ux.test.ts`（11/11 用例通过）。
- [x] **工作台可调分栏、撤销栈与弹窗同步：** `react-resizable-panels`、`zundo` 历史栈、快捷落点浮窗、`CommandPalette` 与独立原理图对照窗联调通过，且保持内核安全审计与考核判分边界不可篡改。
- [x] **文档与全量回归门槛：** 新增宽松协议依赖已登记至 `THIRD_PARTY_NOTICES.md`，`pnpm typecheck`、`pnpm test:unit` 与 `check_docs.py --root . --check-code-refs` 均通过。
