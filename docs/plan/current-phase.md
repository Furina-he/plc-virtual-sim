# 当前阶段工作单：P1b 前端工业样本与铭牌视觉体系重构及设计规范固化

> 本阶段验收确认后，重命名归档至 `docs/plan/archive/P1b-ui-design-system-and-workbench-shell.md`，同步更新 `docs/plan/ROADMAP.md`，再将 `P2` 阶段任务单写入本文件。

## 1. 阶段目标

在进入 `P2` 深度电路引擎与实训交互开发前，正式落地经确认的 **「工业样本与铭牌体系（Catalog & Rating Plate）」** 视觉与交互体系：默认面向白天教室投影的高对比浅色主题并支持一键切换暗色实训室主题（同步驱动 Three.js 3D 实训室照明与背景）；将工作台重构为 **3D 控制柜绝对主导、工具栏与抽屉按需悬浮滑出且工位聚焦自动退让** 的空间架构；预留 `P2`（元器件拆解百科、万用表、排故工单、`★4` 工具辅材）与 `P3`（虚实 PLC / 自由 I/O）的标准容器；同步 `E-01..E-08` 权威实训清单，并从实际落地的界面中产出带完整 Design Tokens 的 `DESIGN.md` 与 `.impeccable/design.json`。

## 2. 任务清单

1. **视觉方向契约与设计 Token 体系落地**
   - 通过 `apps/desktop/src/styles.css` 建立完整语义化 CSS 变量体系：白天教室投影浅色默认（深石油青 `#0f3d4c` 铭牌顶栏、瓷白 `#ffffff` 悬浮样本抽屉、`#edf2f6` 日光实训底、技术青 `#00798c` 激活态、国标相色与平直三态安全色）+ 暗色实训室主题（`[data-theme="dark"]`），并统一定制滚动条、文本选区、焦点环与等宽数字排版。
   - 同步 `packages/training-packs/src/index.ts` 中的 `E-01..E-08` 实训项目标题、BOM 概要与电机默认连片状态，与 `docs/specs/feature-circuit-and-faults.md` 第 3 节严格一致。
2. **启动大厅与 3D 主导工作台重构（含 Three.js 视口明暗联动）**
   - 重构 `apps/desktop/src/components/LauncherHall.tsx`：深石油青铭牌顶栏（含明暗主题切换、打开 `.plcproj`、新建自由装调）、左侧课程导航轨、瓷白高对比课程选型表（含检索/筛选与关键电气规格列）、诚实的底部离线运行时遥测条。
   - 重构 `apps/desktop/src/components/WorkbenchShell.tsx` 与 `apps/desktop/src/store/workbench-store.ts`：`48px` 深石油青铭牌顶栏（返回大厅、项目铭牌卡、打开/保存、工位聚焦切换、诚实三态 PLC 徽标、常驻 `★(1)` 录屏条、明暗主题切换）；中央全幅 `data-testid="workbench-stage"` 三维视口；左下角悬浮 `★(4)` 实训工具与施工模式切换条；右下角相机与键盘端子焦点 HUD；右侧按需滑出单抽屉（任务与元件 / 万用表槽位 / 排故工单槽位 / 设备拆解槽位 / PLC 与 I-O 槽位），并在进入工位聚焦态时自动收起非必要抽屉让位于 3D 控制柜与 `TERM__*` 焦点高亮联动。
   - 升级 `packages/scene-3d/src/viewport/training-room-viewport.ts`：支持运行时 `setTheme('light' | 'dark')` 动态切换日光教室与暗色实训室的 Three.js 场景背景、雾效、半球/主光及地面/背板材质对比度。
3. **实机渲染视觉评审、机械化检测与 `DESIGN.md` 固化**
   - 截取 `1440×900` 与 `1280×720` 多状态实机截图进行对照检查并运行机械化前端检测器清零问题，完成独立完成态视觉审查。
   - 产出并持久化 `DESIGN.md` 与 `.impeccable/design.json` 作为 `P2`~`P5` 全部后续页面的单一设计系统事实源。

## 3. 客观验收门槛（Acceptance Gates）

- [x] **双主题与 `1280×720` / `1440×900` 布局无溢出：** `LauncherHall` 与 `WorkbenchShell` 在浅色默认与暗色切换下均无横向溢出，`1280×720` 下 `data-testid="workbench-stage"` 宽度 `>= 640px`（抽屉收起时占满全幅视口），所有悬浮控件无遮挡或裁切。
- [x] **实训目录与规格单一事实源对齐：** `packages/training-packs/src/index.ts` 中 `E-01..E-08` 标题与 `defaultMotorBridge` 与 `docs/specs/feature-circuit-and-faults.md` 第 3 节 100% 一致，且通过对应单测校验。
- [x] **视觉审查与设计规范落盘：** 完成独立 Finish Review 并清零实质性缺陷，仓库根目录生成完整 token 化 `DESIGN.md` 及 `.impeccable/design.json`。
- [ ] **文档门禁与 GitHub 云端 CI 全绿：** 本机 `python scripts/check_docs.py --root . --check-code-refs` 输出 `0 FAIL`；GitHub Actions 云端运行 `typecheck`、`vitest`、`validate:assets`、`verify:coi` 与 `dotnet test` 全部退出码 `0`。
