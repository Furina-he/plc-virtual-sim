# 归档阶段工作单：P1b 前端工业样本与铭牌视觉体系重构及设计规范固化

> **状态：** 已完成并归档（2026-12-01，终版提交 `2b49048`，GitHub Actions CI Run `#46600032463` 全绿）。

## 1. 阶段目标

在进入 `P2` 深度电路引擎与实训交互开发前，正式落地经确认的 **「工业样本与铭牌体系（Catalog & Rating Plate）」** 视觉与交互体系：默认面向白天教室投影的高对比浅色主题并支持一键切换暗色实训室主题（同步驱动 Three.js 3D 实训室照明与背景）；移除 Electron 默认系统标题栏与英文菜单栏并升级为 `40px` 原生无边框融合顶栏；将启动大厅重构为满幅三栏主从式桌面工程浏览器（内置 GB/T 电路与 PLC 信号拓扑蓝图预览），将工作台重构为 **3D 控制柜绝对主导、扁平工程工具条与单行头浮动检查面板按需呼出且工位聚焦自动退让** 的空间架构；同步 `E-01..E-08` 权威实训清单，并固化带完整 Design Tokens 的 `DESIGN.md` 与 `.impeccable/design.json`。

## 2. 任务清单

1. **视觉方向契约、离线字体与双主题 Token 体系落地**
   - 在 `apps/desktop/src/styles.css` 建立完整语义化 CSS 变量体系：白天教室投影浅色默认（深石油青 `#0f3d4c` 融合顶栏、瓷白 `#ffffff` 工作面、`#edf2f6` 日光底、技术青 `#00798c` 唯一主操作色、国标相色与纯平安全三态色）+ 暗色实训室主题（`[data-theme="dark"]`）。
   - 离线自托管宽松许可字体 `Arimo`（400/500/600/700，Apache-2.0）与 `Hack`（400/700，MIT）于 `apps/desktop/src/assets/fonts/`，并在 `apps/desktop/electron/main.ts` 注册 `font/woff2` MIME 与 `THIRD_PARTY_NOTICES.md` 署名。
   - 同步 `packages/training-packs/src/index.ts` 中的 `E-01..E-08`、`A-01..A-20` 与四大元器件家族清单，补充 `packages/training-packs/src/index.test.ts` 单一事实源校验单测。
2. **原生无边框融合顶栏、三栏实训大厅与 3D 主导工作台重构**
   - 在 `apps/desktop/electron/main.ts` 与 `preload.ts` 移除默认菜单栏（`Menu.setApplicationMenu(null)`），启用 `titleBarStyle: 'hidden'` + 动态明暗同步的 `titleBarOverlay`（`40px` 高）并替换为定制工业断路器应用图标 `apps/desktop/electron/app-icon.png`。
   - 重构 `apps/desktop/src/components/LauncherHall.tsx` 与 `apps/desktop/src/components/SchematicPreview.tsx`：全幅三栏主从桌面门户（左栏导航与 GB/T 相色、中栏高密度单选/双击列表、右栏矢量电路/PLC 拓扑蓝图与闭环验证规格），底部配 `24px` 紧凑状态栏。
   - 重构 `apps/desktop/src/components/WorkbenchShell.tsx`、`apps/desktop/src/store/workbench-store.ts` 与 `packages/scene-3d/src/viewport/training-room-viewport.ts`：扁平桌面工具条、单行头内容紧贴浮动检查面板、工位聚焦自动退让、3D `TERM__*` 焦点环与二维端子表双向联动，以及 Three.js 明暗照明实时同步。
3. **实机视觉评审、机械化检测与 `DESIGN.md` 固化**
   - 完成 `1440×900` / `1280×720` 多状态实机截图检查、独立 Finish Review（8 项修复全量 `resolved`，`disposition: ship`）及 `impeccable detect --json` 零告警校验。
   - 产出并持久化 `DESIGN.md`（96 项双主题 Token、9 级字阶、13 条命名规范）与 `.impeccable/design.json`，并在 `AGENTS.md` 补充按需路由入口。

## 3. 客观验收门槛（Acceptance Gates）

- [x] **双主题与 `1280×720` / `1440×900` 布局无溢出：** `LauncherHall` 与 `WorkbenchShell` 在浅色默认与暗色切换下均无横向溢出，`1280×720` 下 `data-testid="workbench-stage"` 宽度 `>= 640px`（抽屉收起时占满全幅视口），所有悬浮控件无遮挡或裁切。
- [x] **实训目录与规格单一事实源对齐：** `packages/training-packs/src/index.ts` 中 `E-01..E-08` 标题与 `defaultMotorBridge` 与 `docs/specs/feature-circuit-and-faults.md` 第 3 节 100% 一致，且通过对应单测校验。
- [x] **视觉审查与设计规范落盘：** 完成独立 Finish Review 并清零实质性缺陷，仓库根目录生成完整 token 化 `DESIGN.md` 及 `.impeccable/design.json`（`impeccable detect` 返回 `[]`）。
- [x] **文档门禁与 GitHub 云端 CI 全绿：** 本机 `python scripts/check_docs.py --root . --check-code-refs` 输出 `0 FAIL`；GitHub Actions 云端 Run `#46600032463`（提交 `2b49048`）执行 `docs-gate`、`typecheck`、`vitest`、`validate:assets`、`verify:coi` 与 `dotnet test` 全部退出码 `0`。
