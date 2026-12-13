# 核心领域概念、契约索引与系统不变量

<!-- 单一事实源原则：本文件定义核心概念、权威契约位置、跨进程二进制布局与必须守住的系统不变量；具体枚举定义以权威源码 / Schema 为准。 -->

## 1. 核心术语表（Ubiquitous Language）

| 标准术语（代码命名） | 精确定义 | 常见混淆辨析（它不是什么） |
| :--- | :--- | :--- |
| **端子锚点 (`TerminalAnchor`)** | 元器件 `.glb` 模型上标识物理螺丝接线位点的语义空节点（`TERM__<id>`）及其额定载流上限 | 不等同于 PLC 内部的软元件逻辑地址 |
| **导线实例 (`WireInstance`)** | 连接两个 `TerminalAnchor` 的三维实体导线，携带国标相色、截面积（`mm²`）、端头类型、紧固状态与线槽路径点 | 不等同于 2D 原理图上的零阻抗理想连线 |
| **故障修饰器 (`FaultDecorator`)** | 在不改动三维外观与原网表拓扑的前提下，于 MNA 矩阵组装阶段覆写目标支路导纳或锁定触点状态的非侵入算子 | 不等同于学员接线失误产生的显式错线 |
| **场景信号端口 (`SceneSignalPort`)** | 实训场景暴露给控制系统的传感器输出端或执行器驱动端（如 `conveyor_s1`、`motor_m1_fwd`） | 不等同于写死的 `I0.0` / `X000`；必须经映射表或柜内导线网表绑定 |
| **统一过程映像区 (`UnifiedProcessImage` / `UPI`)** | 驻留于 `SharedArrayBuffer` 的 `1024 Bytes` 标准内存交换区（受 `SeqLock` 保护），统一承载 `DI/DO/AI/AO/Force/HMI` 实时数据 | 不绑定单一品牌 PLC 的私有内存格式 |
| **机电行为单元 (`BehaviorTrait`)** | 挂载在三维场景实体上的标准化动力学算子（传送带、线性气缸、接近传感器、流体热工罐、声光发射器、安全监视器） | 不允许写成与单一题目强耦合的私有硬编码脚本 |
| **通讯桥会话 (`PlcBridgeSession`)** | `SimWorker` 与本地 `.NET Sidecar`（或内置软 PLC）建立的带代次号（`sessionEpoch`）的周期性映像同步会话 | 不等同于下拉框静态选中的驱动配置项 |
| **工程原理图文档 (`SchematicDocument`)** | 面向 `E-01..E-08` 与 `VFD-BENCH` 的标准 `GB/T 4728` 矢量电路图定义，内置图区列号、触点交叉引用表及带 `data-terminal="<compId>:<termId>"` 的可交互端子锚点与支路映射 | 不等同于纯装饰性缩略框图；其端子与 `standard-labs.ts` 引擎网表同源，支持直接接线、搭表笔与独立窗口同步 |

---

## 2. 实体关系与权威契约索引

```text
[Electron Main] ──(spawn + stdin注入32B Token / stdout读回动态Port)──► [plc-bridge-x64.exe / plc-bridge-mx86.exe]
      │                                                                             ▲
 (下发 port+token / 流式录屏修头 / .plcproj 读写)                       (S7 / MC / PLCSIM / MX STA COM)
      ▼                                                                             ▼
[Renderer: React 工作台 + HMI + Three.js] ◄═(SharedArrayBuffer UPI)═► [SimWorker] ◄═(ws://127.0.0.1:<port>)═► [博途 / GX Works2 / 真机PLC]
```

| 契约领域 | 权威源码 / Schema 路径 | 职责说明 |
| :--- | :--- | :--- |
| **场景、配电网表与工程存档 Schema** | `packages/core/src/model/index.ts` | `.plcproj`（含 `schemaVersion`）结构、元器件实例、导线网表、故障、I/O 映射与内置梯形图程序（`plcPrograms`）模型 |
| **UPI `1024B` 内存布局与 `SeqLock` 读写器** | `packages/core/src/upi/layout.ts` | 固定字节偏移、奇偶代次原子整帧读写与模拟量工程量换算 |
| **TS ↔ .NET Sidecar 协议定义** | `packages/core/src/contracts/sidecar.ts` ↔ `services/plc-sidecar-dotnet/PlcSidecar.Protocol/` | 握手配置、连接三态事件、I/O 与 HMI 寄存器双向二进制帧结构 |
| **电工引擎与标准实训端子契约** | `packages/circuit-solver/src/mna-engine.ts`（`listDeviceTerminalIds`）与 `packages/circuit-solver/src/standard-labs.ts` | 与引擎拓扑同源的端子清单及 `E-01..E-08` 权威网表；百科端子与 `.glb` 锚点据此派生 |
| **三维模型资产校验契约** | `assets-pipeline/scripts/validate-assets.ts` | 机械化校验 `.glb` 语义锚点完整性、七类 PBR 材质预设归类与参数区间及三角面预算 |

---

## 3. 统一过程映像区（`UPI 1024B`）与 Sidecar 通讯契约

### 3.1 `SharedArrayBuffer` 内存布局（Little-Endian + `SeqLock` 防撕裂）

为消除正反转互锁切换或多通道模拟量写入时的跨字节撕裂读（Torn Read），并遵守 ECMAScript `Atomics` 仅支持整型视图的规范，`UPI` 全区按整型对齐并通过头部奇偶序列号同步：

| 字节偏移区间 | 区域标识 | 数据规格 | 写入方 → 读取方 | 语义约定 |
| :--- | :--- | :--- | :---: | :--- |
| `0x000 .. 0x01F` | `DI_Image` | `256 Bits` (`8 × Int32`) | `SimWorker` → `PLC` | 场景传感器/按钮送往 PLC 输入端的有效电平 |
| `0x020 .. 0x03F` | `DO_Image` | `256 Bits` (`8 × Int32`) | `PLC` → `SimWorker` | PLC 解算输出驱动接触器/电磁阀/数码管的电平 |
| `0x040 .. 0x07F` | `Force_Masks_Vals` | `128 Bits × 4` (`16 × Int32`) | `UI` → `SimWorker` | `DI_Mask`、`DI_Val`、`DO_Mask`、`DO_Val` 在线强制覆盖表（覆盖前 128 路 DI/DO） |
| `0x080 .. 0x0FF` | `AI_Image` | `64 × Int16` (`128 B`) | `SimWorker` → `PLC` | 模拟量输入（西门子映射 `0..27648`，三菱映射 `0..4000`） |
| `0x100 .. 0x17F` | `AO_Image` | `64 × Int16` (`128 B`) | `PLC` → `SimWorker` | 模拟量输出（如变频器 `0..10V` 频率给定、加热功率比例） |
| `0x180 .. 0x3BF` | `HMI_Registers` | `288 × Int16` (`576 B`) | `HMI` ↔ `PLC/Sim` | 内置触摸屏绑定的保持寄存器与控制字（双向映射外部 `MW/DB/D`） |
| `0x3C0 .. 0x3FF` | `Telemetry_Header` | `16 × Int32` (`64 B`) | `SimWorker` → `UI` | **全定点 `Int32`**：`[0] seqGeneration`（奇=写入中，偶=整帧就绪）、`[1] tick`、`[2] solverTimeUs`、`[3] sidecarRttUs`、`[4] simSpeedPermille`（`1000=1.0x`）、`[5] statusAndFaultFlags` |

- **`SeqLock` 整帧读写规约：** 写方更新前先 `Atomics.add(header, 0, 1)` 置为奇数，完成整帧拷贝后再 `+1` 恢复偶数；读方读取前后复核序列号为同一偶数，否则立即重试，确保电路求解器绝不读到半截脏帧。
- **`statusAndFaultFlags` 位语义（以 `packages/core/src/upi/layout.ts` 为权威定义）：** `bit0`（`DISCONNECTED_FROZEN`）表示断线冻结安全态；`bit1`（`EXTERNAL_PLC_LOCKED_1X`）表示外部仿真器/实体 PLC 会话激活并强制锁定 `1.0x`；`bit2`（`LIVE_FAULT_ACTIVE`）只表示当前运行期电气异常（短路/热过载跳闸、导线过热、缺相堵转、虚接、衔铁抖动等），由内核电路状态派生，高阻虚接须有实际异常压降才置位，不因注入故障或加密题包答案是否存在而置位。`bit3..bit31` 保留且始终写 `0`。

### 3.2 `SimWorker` ↔ `.NET Sidecar` 二进制帧契约

- **本机鉴权握手：** Sidecar 仅绑定 `127.0.0.1:0`，从 `stdin` 读取主进程注入的 `32-byte sessionToken`，将动态端口回传主进程并转交 `SimWorker` 建立 WebSocket（无匹配 Token 立即 `403` 断开）；握手阶段超时（`8000ms`）与周期帧超时解耦，支持 `SIEMENS_PLCSIM / SIEMENS_S7_TCP / MITSUBISHI_GX_SIM2 / MITSUBISHI_MC_TCP / GENERIC_MODBUS_TCP` 五路外部驱动及 `--probe-env / --probe-plc <host>` 只读命令行探测。
- **周期同步二进制帧（默认 `20ms`，可切 `50 / 100ms`）：**
  1. `0x01 IO_CYCLE_FRAME`：`[1B Type=0x01][4B Epoch][4B Tick][32B BitPayload][128B AnalogPayload]`（周期双向同步 `DI/AI` 与 `DO/AO`；支持 `assignDynamicIoSlots` 动态紧凑 `frameSlot` 映射与 Sidecar 侧连续地址块合并批量读 + 变化写优化）；
  2. `0x02 HMI_REG_DELTA_FRAME`：`[1B Type=0x02][4B Epoch][2B EntryCount][N × (2B RegIndex + 2B Int16Value)]`（双向增量同步内置触摸屏与外部 PLC `MW/DB/D/HR/C` 寄存器，无 HMI 绑定时跳过空轮询）。

---

## 4. 核心不变量与三维资产契约

1. **三态连接诚实表达与断线急停：** 严格区分 `Configured`（已配置未连）、`BridgeReady`（桥接就绪但外部 CPU 处于 `STOP` 态，显示琥珀色等待提示）与 `PlcRunSynced`（`RUN` 态周期同步中）。本地环回断连、TCP 断开或 Sidecar 进程退出须在 **`<= 60 ms`** 内即刻转入 `DisconnectedFrozen` 并清零全部 `DO/AO`；真实外部 PLC 运行中静默失联按通道看门狗上限触发冻结清零（直连以太网稳态 **`500 ms`** / `max(500, 6×周期)`，仿真桥接稳态 **`800 ms`** / `max(800, 8×周期)`；首次进入 `RUN` 且输出仍全零的冷启动首包预热窗口为直连 **`1500 ms`** / 仿真桥接 **`2000 ms`**），且进入冻结态时须同步发送 `session_freeze` 并关闭传输连接以立即中止 Sidecar 排队或滞后的 PLC 写入。
2. **`wiringMode` 单一事实源不变量：** `SOFT_IO_MAPPING` 模式（20 项自动化场景默认）以 2D I/O 映射表为唯一事实源；`FULL_CABINET_WIRING` 模式（全配电装调）以三维柜内接入虚拟 PLC 端子的导线网表为唯一事实源，此时 2D 映射表锁定为只读派生视图，严禁双源并写。
3. **外联实时倍速锁与会话代次（`sessionEpoch`）：** 仅 `BUILTIN_IEC` 或纯电工模式允许 `1x / 2x / 5x` 倍速；外部仿真器或真机会话激活期间强制锁定 `1.0x`。切换场景或重连时 `sessionEpoch + 1`，过期异步回包直接丢弃。
4. **电工带电安全互锁、撤销边界与存档演进：** 主断路器 `QF` 合闸得电期间禁止拆改导线、撤销回滚导线、拖移重排导轨器件或切换电机连片（返回 `live_wiring_forbidden`）；前端 `zundo` 撤销栈仅管理编辑态拓扑与配置（导线增删改接与理线偏移、导轨器件装拆/位置重排、电机连片、I/O 映射、HMI 编辑及独立作用域的梯形图编辑），严禁篡改或清空 `SimWorker` 内核的考核答案、误拆审计或带电安全违章累计。`.plcproj` 顶层必含整数 `schemaVersion` 并经纯函数迁移链向前兼容（导线可选 `bendOffset`、台面 3D 仪表可选摆放/插孔状态、可选 `plcPrograms` 均为向后兼容字段）；考核题包采用教师设题口令派生的 `PBKDF2-SHA256 + AES-256-GCM` 加密 `FaultDecorator[]`（防学生直接查看存档明文透题）。
5. **原理图与独立对照窗口同源不变量：** 任意电工实训的原理图端子锚点（`data-terminal`）必须与 `packages/circuit-solver/src/standard-labs.ts` 及 `listDeviceTerminalIds` 保持精确一一对应；在嵌入式原理图面板或可拖动的 Electron 独立弹出窗口中点击两点连线、点击已有导线选中/断电拆线或同步搭接 3D 表笔，必须与 3D 视口走同一 `SimWorker` 断电校验、端子 2 线限制与 `zundo` 撤销契约。
6. **`.glb` 三维资产来源、语义锚点与面数预算：**
   - **资产获取与精修原则：** 按 `docs/specs/stack-and-rules.md` 四级策略执行——标准工业件优先采用原厂公开免费 `STEP` CAD 或宽松协议开源 `.glb`；上游轮廓合格但拓扑/分件不足时允许用专业 3D 建模软件（如 Blender）基于未压缩源二次精修；仅当非标场景装置经 `≥ 3` 候选比选仍无合格原型时允许用专业 3D 建模软件自建源资产并纳入可复现清单与 `pnpm validate:assets` 门禁。严禁在渲染代码中用基础几何体拼凑冒充工业元器件或静态设备；Z-up STEP/CAD 或 Blender 导出转换后须逐件校验正置朝向与外包围盒尺寸（杜绝倒置或井道/槽体穿模）；仅动态连接导线、柔性仪表表笔悬垂线、光电转速表激光束、变化液面、抛物线喷泉水幕、舞台聚光灯锥与电火花/粒子特效采用运行时程序化几何体。
   - **必选锚点前缀：** `TERM__<TerminalId>`（紧贴真实 CAD 接线柱的物理螺丝位点，默认 `+Z` 朝前出线，顶置水平接线柱如三相电机朝 `+Y`）、`MOUNT__DIN35`（导轨卡槽）、`PIVOT__<PartId>`（以真实运动轴心/铰链为原点的旋转/平移部件）、`ANCHOR__CABLE_GLAND`（电机/箱体电缆格兰头进线口）、`PART__L<Depth>_<Name>`（百科爆炸拆解层级）、`EMIT__<ChannelId>`（独立自发光材质，严禁多路共享单一静态发光材质）。
   - **面数与显存上限：** 柜内运行态单个元器件 `<= 8,000 Triangles`（设备学习百科独立高模 `<= 22,000 Triangles`）；单实训场景同屏总面数 `<= 200,000 Triangles`，总显存占用 `<= 350 MiB`。
