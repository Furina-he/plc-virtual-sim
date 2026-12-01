# 当前阶段工作单：P2b 现成高精 3D 工业资产管线与拆解、布线、工具、仪表、排故工作台闭环

> 状态：验收通过，待归档。前置阶段 P2a 已完成，工作单见 [P2a 归档](archive/P2a-circuit-engine-faults-and-pedia-registry.md)。本阶段验收确认后，归档至 `docs/plan/archive/P2b-assets-and-interactive-workbench.md`，同步 `docs/plan/ROADMAP.md` 并准备下一阶段工作单。

## 1. 阶段目标与边界

将 P2a 已验收的电工物理内核、施工规则、仪表与可信排故判分接入真实三维资产和桌面交互，完成 `E-01..E-08` 电工工作台及设备认知模块的可操作闭环；建立现成工业模型获取、转换、压缩、语义锚点与许可登记管线，并升级纯离线 `PMREM` 环境光与阴影表现。

- 优先贯通 `E-01` 与交流接触器 / 三相电机典型拆解资产，再覆盖全部 `E-01..E-08` 所需运行态器件。首批 `38` 条百科元数据不等于 `38` 个已入库模型；其余模型量产按路线图 P4 推进，不以测试夹具或程序化方块冒充交付资产。
- 不在本阶段开发外部 PLC 网关、自由 I/O 映射、完整 HMI 组态或 `A-01..A-20` 自动化场景，这些按 P3 / P4 推进；不连接实体 PLC 或激活原厂 COM。
- 保持电路求解、PLC 周期与物理仿真在独立 `100Hz SimWorker`，渲染层只提交操作命令并消费快照，不复制 MNA、施工互锁或判分逻辑。

## 2. 开工读取顺序

1. `AGENTS.md` → `docs/plan/ROADMAP.md` → 本工作单 → `DESIGN.md`。
2. `docs/specs/stack-and-rules.md` → `docs/specs/domain-and-contracts.md` → `docs/specs/feature-device-pedia.md` → `docs/specs/feature-workbench-and-tools.md` → `docs/specs/feature-circuit-and-faults.md`。
3. 涉及架构取舍时按 `docs/adr/README.md` 读取相关 `Accepted` ADR；先核对当前源码和资产状态，不重做 P2a 已完成的内核与注册表，不采纳历史替代方案。

## 3. 任务清单

1. **现成工业资产来源与入库管线**
   - 从宽松许可开源资产、允许使用的公开模型库或原厂免费 CAD 获取现成模型，核实来源及许可并登记 `THIRD_PARTY_NOTICES.md`；禁止从零手建或拼凑基础几何体生成工业元器件。
   - 建立可复验的 CAD / glTF 转换、减面压缩与运行态 / 百科学习态资产处理流程；所有实际交付资产纳入 `assets-pipeline/scripts/validate-assets.ts` 的扫描与校验，不能只验证现有样例夹具。
   - 端子与锚点依据 `packages/circuit-solver/src/mna-engine.ts` 的 `listDeviceTerminalIds`、`packages/circuit-solver/src/standard-labs.ts` 及 `packages/training-packs/src/device-pedia-catalog.ts` 派生；锚点、面数和显存预算遵循 `domain-and-contracts.md`，不维护重复端子清单。
2. **离线资产加载与实训台视觉升级**
   - 扩展 `packages/scene-3d/src/loader/glb-loader.ts` 与 `packages/scene-3d/src/viewport/training-room-viewport.ts`，接入真实模型、离线环境资源、`PMREM` 和阴影；切换模型 / 场景时取消过期加载并释放无用 GPU 资源。
   - 保持 `DESIGN.md` 的双主题、色彩校准与视口主导布局；工作台器件动作、灯光及电机轴运动由内核快照驱动，不用界面按钮直接伪造得电状态。
3. **设备认知与拆解百科（`3.2.1 ▲`）**
   - 复用既有 `38` 条注册表实现分类检索、轨道检视、透视、端子标签、线性爆炸拆解、隔离的动作预览及三页签知识面板，遵循 `feature-device-pedia.md` F-101 / F-102。
   - `supportsExplosion: true` 的模型必须具备真实现成部件层级，不通过修改元数据逃避拆解验收；已定义为一体式的元件按既有规则降级，缺失模型明确展示不可用，不伪造拆解。覆盖检索空态、加载取消、资产异常与切换恢复。
4. **三维导轨装配、端子拾取与走槽布线**
   - 接入既有 DIN 吸附、防重叠、单端子双线限制、线槽寻路和电机连片规则，完成真实 `TERM__*` 拾取、三维导线、端子列表与焦点 HUD 的双向联动。
   - 复用 `packages/scene-3d/src/camera/dual-camera.ts` 与 `packages/scene-3d/src/interaction/keyboard-focus.ts`，落实 FPS / 工位聚焦切换、键盘接线退路与 `Escape` 恢复；交互行为遵循 `feature-workbench-and-tools.md` F-201 / F-202 及 `feature-circuit-and-faults.md` F-301。
5. **工具、仪表与电器参数前端闭环（`★4 / ▲5`）**
   - 落实规范施工 / 高效联调两档，接入剪线、螺丝刀紧固、验电笔与辅材操作；新增规范档导线不得继承 UI 自报的紧固标记，带电拆改及关联导线拆卸保护均由内核裁决。
   - 接入万用表表笔固定 / 移动、量程切换、钳形表、转速表及 VFD / KT / FR 参数面板，显示内核真实读数、烧表状态与结构化错误；详细规则遵循 F-203、F-303 / F-304。
6. **故障题包、排故工单与工程往返（`▲8`）**
   - 接入练习故障、教师加密题包与排故工单；学生只提交诊断列表，答案、违规审计及修复后重测证据留在内核，保持 F-305 的可信边界。
   - 完成八项标准实训的加载、操作与故障恢复，以及装配、导线、紧固和连片状态的 `.plcproj` 往返；保持现有窗口源隔离、流式录屏及封尾行为不退化。

## 4. 客观验收门槛（Acceptance Gates）

- [x] **实际资产与来源合规：** 本阶段接入的工业模型均有可核对来源与许可登记，全部交付资产进入校验扫描；运行态、百科态与场景总预算符合 `domain-and-contracts.md` §4，端子和动作锚点符合权威契约，现有测试夹具不计作生产资产。
- [x] **百科交互与资产异常隔离：** 四大家族 `38` 条元数据与引擎端子一致性回归保持通过；本阶段已接入模型满足 `feature-device-pedia.md` AC-2 ~ AC-4，包括真实拆解层级、纯离线切换 p95 `<= 300ms`、搜索恢复与单模型异常不导致白屏，未入库资产不伪装为可用。
- [x] **八项电工实训端到端：** `E-01..E-08` 在工作台可加载、接线、操作及读取实际仪表结果，三维动作与内核一致；保持 `feature-circuit-and-faults.md` AC-1 ~ AC-5 的电压、互锁、缺相、参数响应与能耗制动回归，不以硬编码演示替代物理求解。
- [x] **工具、施工互锁与可信排故：** 在规范档自锁控制回路中故意不紧固 `KM1:A1` 时分压不足无法吸合，任一已接导线未紧固不得健康验收；断电紧固并稳定运行重测后可通过；带电剪线、连片变更及元件拆卸均被内核拒绝且网表不变；烧表审计、错误 / 重复诊断扣分、题包加密及修复后测量证据不能被 UI 绕过。
- [x] **桌面交互与往返不退化：** 双主题及 `1280×720` 视口无横向溢出、接线区净宽 `>= 640px`，双相机与键盘恢复符合规格；工程装配 / 接线 / 连片往返一致，录屏保持窗口源隔离与流式封尾，Electron COI / SharedArrayBuffer 验证通过。
- [x] **文档与云端验证：** `python scripts/check_docs.py --root . --phase P2b --check-code-refs` 为 `0 FAIL`；GitHub Actions 执行类型检查、单测、全部实际资产校验、Electron 无头交互 / COI 冒烟与 `.NET` Mock 回归，全绿后方可确认归档。自动验证优先上云，本机仅执行纯文本门禁与按需交互预览。
