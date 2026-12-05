# 已归档阶段工作单：R6 前端 UI 组件体系锁定（shadcn/ui Nova）与交互体验重构

> 状态：已完成（归档自 `docs/plan/current-phase.md`）。依据 [ADR-007](../../adr/007-ui-architecture-and-interaction-overhaul.md) 与 [DESIGN.md](../../../DESIGN.md) 完成全部执行包（`U0 → U4`）与复核问题修复，本地实机视觉验收与云端 GitHub Actions CI 全量绿灯通过。

---

## 1. 阶段交付摘要（U0 → U4）

- **U0（基础设施、设计令牌与防回潮守卫）：** 锁定单一成熟前端依赖栈（`tailwindcss` v4 + `@tailwindcss/vite`、`shadcn/ui` Nova 风格 / `radix-ui` 底座、`lucide-react`、`motion`、`react-resizable-panels`、`@dnd-kit/core` + `@dnd-kit/sortable`、`zustand`/`zundo`、`cmdk`、`sonner`、`react-hotkeys-hook`）与离线 `Inter` / `Hack` / `DSEG7 Classic` 字体并登记于 `THIRD_PARTY_NOTICES.md`；建立 Light / Dark 语义与领域令牌（`apps/desktop/src/styles/globals.css`）、唯一通知封装（`apps/desktop/src/lib/notify.ts`）、引用计数与宏任务防穿透快捷键作用域（`apps/desktop/src/lib/hotkeys.ts`）及跨桌面与 HMI 包的零负载防回潮守卫脚本 `scripts/check_ui_deps.py`（已接入 `.github/workflows/ci.yml`）。
- **U1（桌面外壳与启动大厅迁移）：** 落地三端共享 `40px` 中性色标题栏 `AppTitleBar.tsx`，顶栏主控按钮在静态与录屏态下均严格收敛至 `<= 9` 个；基于 shadcn/ui 重构 `LauncherHall.tsx` 与上下文过滤 `CommandPalette.tsx`，修复 `plc-pid-diagrams.tsx` `<path>` 报错。
- **U2（工作台拆解与 8 条交互原则闭环）：** 拆分 `WorkbenchTopBar.tsx`、`WorkbenchBottomBar.tsx`、`WorkbenchStageOverlays.tsx`、`WorkbenchAlertDialogs.tsx`、`useWorkbenchHotkeys.ts`；彻底清除 `.stage-banner`、`toast.success` 与带电 `Ω` 档告警风暴（同一熔断周期去重锁存）；落地意图优先自适应分栏（原理图与仪表热切换不互压回 0）、同题模式切换含模式撤销、漫游 `W/S` 与无弹窗 `Escape` 退聚焦、取消录屏保存保留录制不离场、StrictMode Worker 代际初始化保护及「已接导线清单」置顶（T1 仅 2 次点击直达）。
- **U3（3D 百科、模态窗口与拖拽组态迁移）：** `IoMappingModal.tsx`、`HmiWorkbenchModal.tsx`、`SystemDiagnosticsModal.tsx` 迁移为 shadcn `Dialog`，支持弹窗内 `Ctrl+Z / Ctrl+Y`、`1.25×`（`20px`）底部栏无裁切与零机位漂移 `Escape` 关闭；完成 `packages/hmi-studio` 工具箱拖入及画布内移动至 `@dnd-kit/core` 与 Radix 原语的全量迁移；`DevicePediaView.tsx` 完成迁移并优化 3D 百科首帧延迟（阴影贴图 `1024×1024` + 停留异步补挂 CAD 折线）。
- **U4（旧样式清零、量化复验与全量回归）：** 收缩 `apps/desktop/src/styles.css` 至 `<= 300` 行，删除旧手写 `SearchableCombobox.tsx`；增补 `apps/desktop/src/r6-review-regressions.test.ts` 回归单测，完成 `1280×720` Light / Dark / `1.25×`（`20px`）实机截屏逐张读图验收与云端 CI 全绿收口。

---

## 2. 客观验收门槛（全部通过）

| 验收项 | 基线实测（2026-12-05） | R6 必达门槛 |
| :--- | :---: | :---: |
| [x] **UI 依赖与原生控件守卫** | 4,481 行手写 CSS，无守卫 | `python scripts/check_ui_deps.py --root .` 为 `0 FAIL`（覆盖桌面端与 `packages/hmi-studio`），`styles.css` `<= 300` 行，禁止依赖零引入 |
| [x] **工作台顶栏控件数与截断** | 14 按钮，项目名截断 | 顶栏可见主控按钮 `<= 9` 个（含录屏态），`1280×720` 与 `1.25×`（`20px`）字号下零文字截断、零横向溢出、3D 舞台 `>= 640px` |
| [x] **唯一通知通道与零风暴** | 3 条冗余成功 Toast、Ω 档 10s 连发 8 次且盖顶栏跨场景泄漏、3 处 Banner/Toast 叠压 | `toast.success` 为 `0`、`.stage-banner` 清零、通知定位 `bottom-right` 零遮顶栏、带电 Ω 档单次边沿锁存触发且切场景清零 |
| [x] **模态 `Escape` 与快捷键作用域** | I/O 与 HMI 模态 `Escape` 关闭 `0/2` 且穿透切漫游 | `Escape` 关闭 `2/2` 且 3D 机位零漂移；弹窗内支持 `Ctrl+Z / Ctrl+Y`；漫游 `W/S` 不抢占工具；快捷键全部经 `react-hotkeys-hook` 作用域注册 |
| [x] **高频任务开销与术语清零** | T1 开销点击 6 次、露出「接线数据源」、1 条 SVG 控制台报错 | T1 开销点击 `<= 2` 次（实测 2 次直达已接导线清单）、可见界面零工程术语、`0` 条控制台 SVG/运行时报错 |
| [x] **实机双主题视觉与全量 CI** | — | 完成 `1280×720` Light / Dark / `1.25×` 实机 PNG 读图验收；`check_docs.py --check-code-refs`、`pnpm typecheck`、`pnpm test:unit`、`pnpm validate:assets`、`pnpm verify:coi`、`.NET` 测试与云端 CI 全绿 |
