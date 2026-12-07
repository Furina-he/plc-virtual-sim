# 项目执行路线图（ROADMAP.md）

> **维护规则：** 仅维护全局里程碑总览与跨会话交接规则。当前活跃任务单唯一存放在 `docs/plan/current-phase.md`；阶段完成后归档至 `docs/plan/archive/<phase>-<slug>.md`。

---

## 1. 里程碑规划

| 阶段 | 阶段名称 | 核心交付产出 | 状态 | 前置依赖 |
| :--- | :--- | :--- | :---: | :--- |
| **P0** | 混合工程脚手架、开源底座迁入与核心契约初始化 | `pnpm` + `.NET 10` 工作区、迁入 `Open-Industry-Project` 无头与软 PLC 核心、落地 `UPI 1024B SeqLock`、跨品牌地址解析器与 `.glb` 校验器，清零全部 P0 阶段占位标记 | `已完成` | ADR-000 已通过 |
| **P1** | 桌面工作台外壳、双视角视口与流式本地录屏 | `app://` 离线特权宿主、启动大厅与实训工作台骨架、FPS 漫游/工位聚焦双相机、`★(1)` 分片流式 WebM 录屏与 EBML 封尾修头、`.plcproj` 存档读写 | `已完成` | P0 |
| **P1b** | 前端工业样本与铭牌视觉体系重构及设计规范固化 | 落地白天投影默认/暗色实验室双主题、原生无边框融合顶栏与三栏主从实训大厅、`3D` 主导工作台、同步 `E-01..E-08` 权威清单并固化 `DESIGN.md` | `已完成` | P1 |
| **P2a** | 工频 MNA 电路与排故核心引擎、38 种百科注册表与 8 项黄金单测 | 双通道 50Hz 相量 + DC MNA 求解器、`E-01..E-08` 黄金单测与 150 节点压测、VFD/KT/FR 参数模型、虚拟仪表与 5 类故障/AES-GCM 加密题包判分、`SimWorker` 集成、导轨/工具/走槽规则引擎及首批 38 种百科元数据注册表与引擎端子契约测试 | `已完成` | P1b |
| **P2b** | 现成高精 3D 工业资产管线、工作台视觉升级与拆解/布线 3D 交互 | 现成 CC0/MIT 与原厂免费 CAD `.glb` 压缩补锚管线及 `THIRD_PARTY_NOTICES.md` 登记、离线 `PMREM`+阴影实训台升级、`3.2.1 ▲` 3D 拆解百科与三维走槽布线/工具/万用表/排故前端 UI 闭环 | `已完成` | P2a |
| **P3** | `.NET` 虚实 PLC 网关、自由 I/O、内置 HMI 与标杆场景 | `plc-bridge-x64` / `mx86` 双 Sidecar、真机/仿真双模板自由 I/O 工作台、内置 15 控件触摸屏组态器、6 类机电 `BehaviorTrait` 原语及首批 6 个代表性自动化场景 | `已完成` | P1（可与 P2 并行） |
| **P4** | 剩余 14 个自动化场景量产与配套示范工程完备 | 完成 `A-01..A-20` 全量场景拼装、首批 38 种 `.glb` 压缩模型入库、20 套内置软 PLC 示范程序及西门子博途 / 三菱 GX Works2 配套模板工程 | `已完成` | P2b, P3 |
| **R1** | 3D 工业 PBR 质感重塑、硬边 CAD 管线与双工位实训室重构 | `38°` 硬边法线拆分与工业 PBR 材质重加工（106 项资产）、`NeutralToneMapping` 影棚三点光与接触阴影、方案 A 左右双工位实训岛（左控柜+桥架+右工艺岛台）、正面丝印铭牌与实体 3D 接线螺钉 | `已完成` | P4, ADR-005 |
| **R2** | 双工作台分离、分级教学指引引擎与直觉 3D 交互 | 拆分电工/PLC 专属工作台、练习步骤向导与考核防剧透排故向导、工作台内嵌实时双向原理图、3D 悬停/橡皮筋布线、`E` 键上下文紧固+线头一键预制、直点万用表、3D I/O 浮标与首次引导 | `已完成` | R1 |
| **R3** | 20 项自动化场景高质量工业资产升级、工艺岛台迁移与百科深化 | 筛选高质量清晰开源工业 `.glb`/CAD 资产替换卡通低模、将 20 场景迁移至右侧宽敞工业铝型材工艺岛台并配齐工业三色柱灯/视液管/光电支架，优化 3D 百科检视阻尼与部件联动 | `已完成` | R2 |
| **R4** | 全景视觉体验精修、交互微调与核显性能打磨 | 对大厅、电工工作台、PLC 自动化舞台与 3D 百科开展逐屏实机视觉审查、交互阻力与引导文案精修、Draw Call/材质复用/显存稳态优化及全量回归收口 | `已完成` | R3 |
| **R5** | 标准 GB/T 4728 交互式原理图引擎与工作台可调分栏落地 | 960×560 一题一图标准国标原理图与独立对照弹窗、P&ID 工艺预览图、`react-resizable-panels`、`zundo` 撤销重做、`cmdk`、`DSEG7` 与快捷落点浮窗 | `已完成` | R4, ADR-006 |
| **R6** | 前端 UI 组件体系锁定（shadcn/ui Nova）与交互体验重构 | 接入 `Tailwind v4` + `shadcn/ui Nova/Radix` + `Inter` + `motion` + `dnd-kit` + `react-hotkeys-hook` 与防回潮守卫脚本，清零手写 CSS/原生控件与基线实测 P0/P1/P2 交互缺陷 | `已完成` | R5, ADR-007 |
| **R7** | 姊妹仓 `virtual` 同源家族 UI 与教学布局升级 | 纯净 Zinc `OKLCH` 双主题 + 深青蓝主色、`Noto Sans SC` / `JetBrains Mono` 离线字体与 `12px` 字号底线、`virtual` 同源两栏教学大纲大厅 + `Sheet` 原理图预览、工作台 `上 3D + 下宽幅横栏坞`（默认折叠）、百科单侧大画幅、`IoMappingModal` 三栏可视化拖拽及 `packages/hmi-studio` 同源对齐 | `已完成` | R6, ADR-008 |
| **R8** | P5 前核心性能治理、电气拓扑升级、稳定性加固与 3D 资产深化 | `R8a` 解除 30 Hz `simSnap` 根级耦合与连锁 Bug、修复排故状态机、升级电气拓扑并查集与多工况验机里程碑锁存；`R8b` Worker/Sidecar/离线外网硬拦截加固、3D 导线避障与防穿透拾取、`overflow-clip` 与原子 `.autosave`、8+20 全量无头通关门禁；`R8c` 38 件 `.pedia.glb` 4 视角 QA 巡检、CAD 语义拆解/工业 PBR/透明罩分层/离线字体丝印与百科 XYZ 三轴剖切面 | `已完成` | R7 |
| **R9** | 高自由度 3D 直接交互内核、深拟真台面 3D 仪器与弹窗拖拽修复 | `R9a` `virtual` 混合风相机（左/中键平移、`dollyToCursor`、双击设 POI）、按工具分流智能拾取与远景推近、邻近端子标牌、单端螺钉紧固显示与 `AppTitleBar`/原理图弹窗拖动修复；`R9b` 元件/仪表托盘直拖上台、已装 3D 器件拖移重排与导线跟随、拖线/端头拔插/中点理线/右键菜单、右侧窄条落点浮窗、3D 按钮真点动/电机连片直拆/锚定旋钮与原理图点线；`R9c` 方案 B 深拟真 3D 台面仪器（复用 `meter-*.glb` 活屏/旋钮/柔性表笔/插孔校验/钳口/激光束/离线音效）并收敛重复 2D 双面板为单一角落读数卡与放大弹窗；`R9d` `A-01..A-20` 轻量 3D 直点、核显稳态性能与双主题实机截屏验收 | `已完成` | R8, ADR-009 |
| **P5** | 第一版离线安装包发布、远程真机诊断加固与 Agent HIL 交接 | `.NET 10` 双 Sidecar 自包含单文件打包、`--probe-env` 只读环境探测与详细异常诊断、通讯面板一键导出联调 JSON、NSIS 离线安装程序 + 便携 ZIP 打包管线、静态合规审计、云端打包态 `--verify-coi` 门禁及偏 Agent 真机测试手册（`docs/testing/hil-agent-runbook.md`） | `已完成` | R9 |
| **P6** | 外部真机 HIL 实测与体验/功能反馈滚动迭代（按需） | 按外部硬件测试方回传的 `hilResults` / `uxAndVisualIssues` / `featureRequests` 报告定向修复优化并滚动发版；无反馈则维持 `P5` 第一版交付态 | `按需待命` | P5 |
| **P7** | 3D 手感与接线流加固、内置 LD 编程闭环、UX 深化与机房稳态 3D 质感 | 四个独立收口子阶段（`P7d → P7a → P7b → P7c`，`ADR-010`）：`P7d` 按模式单台纯净呈现（仅 `FULL_CABINET_WIRING` 展开双工位）、对象与仪器紧致构图（`65%–75%` 主视觉）、工位视场防穿墙/防钻桌底、1:1 透视平移、时间常数惯性、统一 `8px` 阈值与防误拖柜、指数缩放、`>=22px` 一步推近、上下文操控微提示及接线流界面断点修复；`P7a` 20 套示范全部重写为 LD（与原 ST 行为等价）、可视化 LD 编辑器与地址槽位变量表、在线监控、运行自检、第一版 16 场景编程闭环（`A-09/10/14/15` 放二期）、`.plcproj` `plcPrograms` 与大厅主/次级入口；`P7b` 单一新手引导（适配还原卡）、引导接线上下文拾取、I/O 任务式向导、PLC 状态文案统一与排故自动测量记录卡；`P7c` 零后处理机房稳态 3D 质感（`gltf-transform` 7 类 PBR 预设与校验、工艺台降噪收紧、白塑防过曝与 `PWR` 铭牌贴合、哑光导线、指示灯光晕贴片、背板接触阴影贴片、工位阴影视锥收紧） | `进行中` | P5 |

---

## 2. 阶段交付与文档收口纪律

1. **单次聚焦：** 每个阶段保持改动边界清晰可控，体量较大的阶段可拆分为子阶段（如 `U0..U4`）。
2. **过程日志不入长期文档：** 验收命令、测试输出与排错过程仅在对话中如实汇报，**严禁**追加到本文件或新建验收日志文档。
3. **归档收口闭环：** 验收确认后，将 `docs/plan/current-phase.md` 重命名移至 `docs/plan/archive/<phase>-<slug>.md`，运行 `check_docs.py --root . --phase <phase> --check-code-refs` 确认 `0 FAIL` 后起草下一阶段工作单。

---

## 3. 新会话开场提示词（直接复制复用）

```text
你在当前仓库继续推进「电气控制与PLC应用技术虚拟仿真教学软件（plc-virtual-sim）」的开发。
请先阅读 `AGENTS.md` 与 `docs/plan/ROADMAP.md`，再按 `AGENTS.md` 的按需路由表仅读取与 `docs/plan/current-phase.md` 直接相关的 `DESIGN.md`、`docs/specs/*`、`docs/adr/007-ui-architecture-and-interaction-overhaul.md`、`docs/adr/008-virtual-family-ui-layout-upgrade.md`、`docs/adr/009-free-3d-interaction-and-diegetic-instruments.md`、`docs/adr/010-plc-editor-and-ux-deepening.md` 和 `docs/lessons/pitfalls.md`（不要读取 `docs/plan/archive/`）。

执行规则：
1. 先检查工作区文件与 `git status`，避免重复实现或覆盖未提交工作。
2. 若发现活规格与代码实现冲突、或局部改动突破 `PRODUCT.md` / `stack-and-rules.md` 顶层边界，先停下来与我核对，再原地同步文档与代码。
3. 严禁在已有锁定依赖（Tailwind v4 / shadcn/ui Nova / Lucide / Motion / react-resizable-panels / dnd-kit / Zustand / cmdk / sonner / react-hotkeys-hook）可表达时自行实现组件和行为；新增基础控件先用 `pnpm dlx shadcn add`。
4. 凡能在云端执行的构建与自动化测试优先通过 GitHub Actions 云端运行；测试统一使用内存态 Mock PLC 适配器，严禁连接局域网真实 PLC 硬件或调用宿主机真实 COM 驱动；UI/3D 改动完成后须在本机 1280×720（亮/暗双主题）实机截屏读图验收。
5. 完成后逐条验证 `docs/plan/current-phase.md` 的客观验收门槛并运行 `check_docs.py` 与 `check_ui_deps.py`，在对话中如实汇报结果与未验证项（不将过程日志写入长期文档）。
```
