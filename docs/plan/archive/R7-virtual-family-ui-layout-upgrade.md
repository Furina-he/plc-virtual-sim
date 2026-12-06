# 已归档阶段工作单：R7 姊妹仓 `virtual` 同源家族 UI 与教学布局升级

> 状态：已完成（归档自 `docs/plan/current-phase.md`）。依据 [ADR-008](../../adr/008-virtual-family-ui-layout-upgrade.md)、[ADR-007](../../adr/007-ui-architecture-and-interaction-overhaul.md)、[ADR-006](../../adr/006-schematic-and-workbench-ux-overhaul.md) 与 [DESIGN.md](../../../DESIGN.md) 完成全部执行包（`R7a → R7d`）、R7 阶段审查 P1/P2 缺陷整改及非原始需求项 `1.25×` 字号清理，本机 `1280×720` 亮/暗双主题实机截屏验收与 GitHub Actions 云端 CI 全绿通过。

---

## 1. 阶段交付摘要（R7a → R7d 与审查收口）

- **R7a（同源 Zinc `OKLCH` 令牌、离线字体与基础原语）：** 离线引入 `@fontsource-variable/noto-sans-sc` 与 `@fontsource-variable/jetbrains-mono`（保留 `dseg` `DSEG7 Classic`）并登记于 `THIRD_PARTY_NOTICES.md`，清理旧 `Inter`/`Hack` 字体；重写 `apps/desktop/src/styles/globals.css` 为纯净 Zinc `OKLCH` 亮/暗双主题与深青蓝主色（WCAG AA `>= 4.5:1`），同步 `titleBarOverlay` 与 `packages/scene-3d` 光照；统一 `--radius: 0.625rem`、直角分栏接缝、`TabsList variant="line"` 与全局 `>= 12px` 最小字号下限，清除 `border-l-4` 粗装饰边框。
- **R7b（`LauncherHall` 两栏教学大纲与按需 `Sheet` 预览）：** 取消常驻右侧窄预览栏，重构为左侧 `192px` 窄导航 + 右侧宽幅教学大纲行（含顶部「继续上次实训」条、同行 `Ctrl+K` 搜索与分组课程行）；新增按需右侧 `Sheet` 预览抽屉展示 `GB/T 4728` 原理图 / `P&ID` / 器件剖面与可点击 BOM（直跳 3D 百科），并实现单次 `Escape` 关闭与触发焦点精确恢复。
- **R7c（工作台底部宽幅横栏坞与阶段预设）：** 在 `WorkbenchShell.tsx` 落地 `左 | 中(上 3D + 默认折叠的下宽幅横栏坞) | 右` 嵌套可调分栏与底部 `26px` 诚实状态栏；底栏横向承载适宽可读（端子号实测 `>= 12px`）的 `960×560` `GB/T 4728` 交互原理图、支持紧凑滚动的左屏右控横版万用表与 PLC 实时 I/O 监控条；切至「仪表排故」自动退出布线工具防止误触发接线，修复大厅「排故」入口 `simClientEpoch` 竞态确保自动注入隐藏故障。
- **R7d（3D 百科大画幅、I/O 三栏可视化拖拽与 `hmi-studio` 对齐）：** `DevicePediaView` 收敛为单侧 `240px` 左栏 + 大画幅 3D + 单行拆解控制条，并解耦 `glb-loader.ts` 共享预取与单次调用 `AbortSignal` 消除开发版首载 5% 卡顿；`IoMappingModal` 默认提供三栏可视化拖拽视图，统一经 `validatePlcAddressForPort` 与 `canonicalizePlcAddress` 拦截不兼容拖拽（如 `IW64 → DI`）、规范等价地址（如 `%I0.0 → I0.0`）并诚实同步外联 PLC `RUN / STOP / FAULT` 指示灯；`packages/hmi-studio` 对齐同源令牌与 `A-09` 触摸屏堆叠按钮面板，确保「正转 STF」「反转 STR」在运行态与组态态均完整无截断。
- **范围精简与回归收口：** 核对原始客户需求文档后彻底移除非必需的 `1.25×` 演示字号开关与样式，同步更新活规格文档与 `apps/desktop/src/r7-review-regressions.test.ts`、`packages/scene-3d/src/loader/glb-loader.test.ts` 等回归测试，完成 `1280×720` 双主题实机读图验收与云端 CI 全绿通过。

---

## 2. 客观验收门槛（全部通过）

| 验收项 | 量化门槛 | 校验方式 |
| :--- | :--- | :--- |
| [x] **机械守卫与合规零违规** | `check_docs.py --root . --check-code-refs` 与 `check_ui_deps.py --root .` 均为 `0 FAIL`；无禁用依赖；新增离线字体已登记 `THIRD_PARTY_NOTICES.md` | 本机 Python + 云端 CI |
| [x] **排版、字号与对比度** | 离线 `Noto Sans SC` / `JetBrains Mono` / `DSEG7` 生效且零公网请求；全局可见最小字号 `>= 12px`；深青蓝主色在 Light/Dark 下文本对比度 `>= 4.5:1`；零 `border-l-4` 装饰粗边框 | `1280×720` 实机检查 |
| [x] **两栏大厅与 `Sheet` 预览** | `LauncherHall` 为左 `192px` 窄导航 + 右分组大纲行，同行搜索含 `Ctrl+K`；点击行/预览可滑出 `Sheet` 展示原理图/P&ID 与 BOM 并直跳 3D 百科，单次 `Escape` 关闭并恢复触发焦点 | 实机交互 + 截屏 |
| [x] **工作台底栏坞与 `<= 9` 顶栏** | 底栏默认折叠，展开后横向 `GB/T 4728` 原理图默认适宽（端子号 `>= 12px`）且左屏右控万用表支持 `180px` 紧凑滚动；中央 3D 净宽 `>= 640px`；顶栏可见主控按钮 `<= 9` 个 | `1280×720` 亮/暗截屏 |
| [x] **百科大画幅、I/O 三栏与 HMI** | `DevicePediaView` 首载无 5% 卡顿；`IoMappingModal` 拦截不兼容拖拽、规范化等价地址并同步外联 `RUN` 灯；`A-09` 触摸屏「正转 STF」「反转 STR」双态无截断 | 单测 + 实机截屏 |
| [x] **R6 交互卫生零回潮与全量 CI** | `0` 条 `toast.success`、`0` 处 `.stage-banner`、`0` 处可见工程术语、`0` 条控制台报错；云端 `.github/workflows/ci.yml` 全绿 | 单测 + GitHub Actions |
