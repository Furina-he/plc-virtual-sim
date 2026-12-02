# 已归档阶段工作单：P3 `.NET` 虚实 PLC 网关、自由 I/O、内置 HMI 与标杆自动化场景

> 状态：已完成（已归档）。前置阶段见 [P2b 归档](P2b-assets-and-interactive-workbench.md)；全局路线图已同步至 `docs/plan/ROADMAP.md`。

## 1. 阶段目标与边界

打通三维自动化实训场景与内置软 PLC / `.NET 10` 双 Sidecar 外部 PLC 网关的 `20ms` 周期双向闭环；落地跨品牌自由 I/O 映射工作台（含真机/仿真双地址模板与 `FULL_CABINET_WIRING` 只读派生视图）、内置 `800×480` 15 控件虚拟工业触摸屏（HMI）组态器、6 类标准机电 `BehaviorTrait` 原语，以及首批 **6 个代表性自动化标杆场景**（覆盖逻辑、运动、过程与含 HMI 四大类）。

- **测试与合规硬红线：** 严禁将西门子（`S7ONLINE`）或三菱（`MX Component`）私有商业 DLL 打包入库；单元与自动化集成测试一律注入内存态 Mock / Loopback 适配器，严禁连接局域网真实 PLC（TCP 102 / SLMP / Modbus）或激活宿主机真实 COM 组件 / 启停系统服务。
- **不越界范围：** 剩余 14 个自动化场景量产、剩余 27/38 种百科高精模型入库与全套博途/GX Works2 示范模板工程归属 P4；实训室实体 PLC 真机联调与 NSIS 离线安装包交付归属 P5。
- **实时性与可信边界：** 外部 PLC 通讯会话驱动、看门狗急停（`60ms` 归零 `DisconnectedFrozen`）、`1.0x` 外联锁速、`Force` 覆盖与场景安全联锁监控均驻留于独立 `SimWorker` / Sidecar，UI 层只发配置与操作命令并消费快照。

## 2. 开工读取顺序

1. `AGENTS.md` → `docs/plan/ROADMAP.md` → 本工作单 → `DESIGN.md`。
2. `docs/specs/domain-and-contracts.md` → `docs/specs/feature-plc-hmi-and-scenes.md` → `docs/specs/stack-and-rules.md` → `docs/lessons/pitfalls.md`。
3. 先核对现有 `services/plc-sidecar-dotnet/`、`apps/desktop/electron/sidecar-supervisor.ts`、`packages/core/src/io/address-parser.ts`、`packages/plc-runtime/` 与 `packages/hmi-studio/` 脚手架，在既有契约上增量演进，不重复造轮子。

## 3. 任务清单

1. **`.NET 10` 双 Sidecar 虚实 PLC 网关与 `SimWorker` 闭环（`▲6` / F-401）**
   - 完善 `services/plc-sidecar-dotnet` 下的 `PlcSidecar.Protocol`、`PlcSidecar.Host.x64`（`S7NetPlus`、`IoTClient` MC 3E / Modbus TCP、`PLCSIM` / `NetToPLCSim`、`MX Component v5 x64` 动态反射探测）与 `PlcSidecar.Host.Mx86`（独立 32 位 `[STAThread]` 串行隔离 `MX Component v4`），严格按 `127.0.0.1:0` + `stdin` 32B `sessionToken` 鉴权握手与 `0x01 IO_CYCLE_FRAME` / `0x02 HMI_REG_DELTA_FRAME` 二进制协议通信。
   - 在 `apps/desktop/electron/sidecar-supervisor.ts` 与 `packages/sim-worker` / `apps/desktop/src/worker/` 接入 `PlcBridgeSession`：落实 `Configured / BridgeReady / PlcRunSynced / DisconnectedFrozen` 状态机、`sessionEpoch` 过期帧丢弃、连续 3 周期（`60ms`）超时立即清零 `DO/AO` 并压制 `Force` 覆盖急停，以及外联驱动激活时强制锁死 `1.0x` 仿真速率。
   - 提供可离线/云端运行的 Loopback Mock Sidecar 适配器与通讯中心 UI 面板（支持五种驱动配置、中文故障诊断提示、在线重握手与一键切换内置软 PLC）。
2. **跨品牌自由 I/O 映射工作台与单一事实源（`▲7` / F-402）**
   - 复用 `packages/core/src/io/address-parser.ts`，实现 `SOFT_IO_MAPPING` 模式下的 2D 自由 I/O 映射面板：支持 `SceneSignalPort` 自由改绑、西门子位地址与奇数字节告警、三菱 FX 纯八进制（`X/Y` 严禁 `8/9`）与十进制（`M/D`）硬校验、重复绑定冲突标黄预警、逐行在线 `Force` 覆盖（写入 `UPI.Force_Masks_Vals`）及 CSV / Markdown 分配表导出。
   - 落实仿真器模板（`I0.0+ / Q0.0+`、`X000+ / Y000+`）与实体真机免覆盖模板（西门子 DI 默认偏移 `I10.0+`、AI 默认避开 S7-1200 板载 `IW64/IW66` 并通过 `frameSlot` 对齐 `IW96`；三菱 DI 默认偏移 `M100+` / `X100+`）自动提示切换。
   - 落实 `FULL_CABINET_WIRING` 模式下的单一事实源不变量：2D 映射表所有输入框转为只读派生视图，Worker 路由与 2D 视图同步跟随三维控制柜导线拓扑重建，杜绝双源并写。
3. **内置轻量化工业触摸屏（HMI 组态器，F-403）**
   - 在 `packages/hmi-studio` 与桌面工作台实现基准 `800×480`、支持设计态拖放编辑与运行态实时操控一键切换的虚拟工业触摸屏（可停靠工作台面板或弹层联动）。
   - 完整交付 15 种标准组态控件（瞬动按钮、交替开关、多状态指示灯、数值输入框、数值显示框、滑动条、多档位旋钮、圆形指针表盘、容器液位动态柱、管道流动条、文本标签、实时折线趋势图、报警横幅、画面切换键、分组边框），并绑定 `UPI.HMI_Registers` 与用户自定义外部寄存器（`MW/DB/D`）经 `0x02` 帧双向同步；支持 `.plcproj` 序列化往返。
4. **6 类标准化机电 `BehaviorTrait` 原语与内置软 PLC 集成**
   - 实现 `ConveyorBelt`（含物理堆积与侧边溢出）、`LinearActuator`、`ProximitySensor`、`FluidThermalTank`、`VisualEmitter`、`SafetyRuleMonitor` 六类标准化行为算子，并按 `UPI (1024B)` 端口契约与三维视口解耦联动。
   - 打通 `packages/plc-runtime` 内置 IEC 61131-3（ST/LD）软 PLC 引擎与 `SimWorker` 周期执行（仅 `BUILTIN_IEC` 模式开放 `1x / 2x / 5x` 倍速，支持查看示范源码与在线监控）。
5. **首批 6 个代表性自动化标杆场景端到端闭环与可复现现成资产管线（`3.3(2)` 首批 6/20）**
   - 落地端到端可复现 CAD/GLB 管线（`assets-pipeline/sources-manifest.json` + `reproduce-assets.ts`），完成 Lenze SMV G1 真变频器模型（`PIVOT__KEYPAD` 归属 `PART__L3_PU_KEYPAD`）与 10 个标杆场景现成 `.glb` 设备资产入库并登记至 `THIRD_PARTY_NOTICES.md`。
   - 基于上述 6 类原语、现成工业资产与内置 HMI 交付首批 6 个覆盖全工艺谱系的标杆场景（每个场景自带可一键运行的内置软 PLC 示范程序、默认双模板 I/O 映射、3D 机构/可视反馈及 `SafetyRuleMonitor` 联锁规则）：
     1. **`A-01` 数码显示控制实训**（逻辑 / `VisualEmitter` 七段数码管）
     2. **`A-03` 十字路口交通灯控制实训**（逻辑 / `VisualEmitter` + 车流与绿灯同亮碰撞 `SafetyRuleMonitor`）
     3. **`A-04` 水塔水位控制实训**（过程 / `FluidThermalTank` + AI 液位与低水位干抽过热告警）
     4. **`A-06` 四节传送带控制实训**（运动 / `ConveyorBelt` + `ProximitySensor` 逆启顺停防堆积联锁）
     5. **`A-09` 基于触摸屏的变频器控制电机正反转实训**（含 HMI + 模拟量 `AO` + 变频器闭环）
     6. **`A-10` 基于触摸屏的变频器多段速控制实训**（含 HMI 趋势图 + `RH/RM/RL` 多段速阶梯曲线）

## 4. 客观验收门槛（Acceptance Gates）

- [x] **跨品牌地址校验与双模板单一事实源（`feature-plc-hmi-and-scenes.md` AC-1 / AC-6）：** 西门子 `I/Q/M/IW/QW/MW` 与三菱纯八进制 `X/Y`、十进制 `M/D` 校验单测 100% 通过；切真机驱动自动提示免硬件扫描覆盖偏移模板（含西门子 AI `IW96` 槽位对齐）；`FULL_CABINET_WIRING` 下 2D I/O 表锁定只读且 Worker 路由实时跟随 3D 导线重建。
- [x] **自由改绑与 6 个标杆场景内置示范全自动回归（AC-2 / AC-3 首批）：** 在 `A-06` 将 `M1` 从 `Q0.0` 自由改绑至 `Q2.5` 后仅响应 `Q2.5`；无头回归遍历 `A-01`、`A-03`、`A-04`、`A-06`、`A-09`、`A-10` 全部 6 个场景，均在规定步数内走完完整工艺循环且 `SafetyRuleMonitor` 零告警，违规激励（如交通灯同绿、干抽、逆序堆料溢出）可准确触发安全告警。
- [x] **Sidecar 同步延迟、三态语义与 `60ms` 断线安全急停（AC-4）：** 本地 Loopback Mock Sidecar 压测下 `0x01 / 0x02` 往返 p95 `<= 25ms`；`BridgeReady`（CPU `STOP`）与 `PlcRunSynced`（`RUN`）状态区分清晰且 Modbus 严格按映射表读写；强制终止 Mock Sidecar 后 `<= 60ms` 内进入 `DisconnectedFrozen`、清零所有 `DO/AO`、作废迟到回包并压制 `Force`，渲染层零未捕获异常。
- [x] **15 控件内置 HMI 外联双向同步与 `1.0x` 锁速（AC-5）：** 15 种控件均可在设计态编排并在运行态绑定 `UPI.HMI_Registers`；在 `A-09 / A-10` 连接 Mock Sidecar 时，HMI 改绑与运行写入经 `0x02` 帧在 `<= 25ms` 内送达外部寄存器且反馈转速与 3D 转子 `1.0x` 严格一致，外联期间仿真倍速强制锁定 `1.0x`。
- [x] **文档治理、资产合规与云端 CI 全绿：** 零商业 DLL 入库、零真机网络/COM 触达；37 项生产 `.glb` 资产通过预算、锚点与来源复现校验；Electron COI 与真实 3D 百科点击到首帧延迟 `<= 300ms`；`python scripts/check_docs.py --root . --phase P3 --check-code-refs` 为 `0 FAIL`；GitHub Actions 云端三个 CI 作业全绿。
