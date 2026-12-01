# 技术栈与项目规约

<!-- 只维护当前生效的技术选型、许可证边界与核心工程约定；历史选型对比见 docs/adr/001-tech-stack-and-oss-reuse.md。 -->

## 1. 技术栈与关键依赖（核实日期：2026-12-01）

软件本体直接集成的开源代码与运行时库严格限定为 `MIT`、`Apache-2.0`、`BSD`、`ISC` 宽松协议（严禁引入 `GPL/AGPL` 传染性源码或无许可证仓库代码；`NetToPLCSim` 遵循 LGPLv3 仅作为独立外部桥接进程托管调用，不静态合并源码）。

| 层级 / 职责 | 选型 | 锁定主版本 | 许可证 | 选型与兼容性要点 |
| :--- | :--- | :--- | :---: | :--- |
| **桌面宿主与打包** | `electron` + `electron-vite` + `electron-builder` | `^45.0` / `^6.0` / `^26.0` | MIT | 内置锁定 Chromium 与 D3D11 ANGLE，兼容无外网 Win10 LTSC 机房；`electron-vite 6` 原生对接 Vite 8 |
| **Node 与工作区** | `Node.js LTS` + `pnpm` | `>=22.12` / `10.x` | MIT | 满足 `electron-vite 6` 最低运行时要求；采用 `pnpm-workspace.yaml` 隔离多包依赖 |
| **前端与工作台框架** | `vite` + `@vitejs/plugin-react` + `react` + `typescript` | `^8.4` / `^6.0` / `^19.0` / `^6.0` | MIT / Apache-2.0 | 承载 3D 元器件认知面板、I/O 映射表、虚拟仪器浮窗与内置触摸屏 HMI 画布（`@vitejs/plugin-react ^6.0` 适配 Vite 8） |
| **3D 渲染与模型解压** | `three` + `meshoptimizer` | `^0.187` / `^1.2` | MIT | 复用 `Open-Industry-Project` 视口底座；支持 `.glb` Meshopt/Draco 与 KTX2 离线纹理压缩 |
| **3D 刚体物理引擎** | `jolt-physics` (WASM) | `^1.1` | MIT | 驻留于独立 `SimWorker`，驱动传送带表面摩擦、工件碰撞与气缸推拉 |
| **UI 状态与 Schema** | `zustand` + `immer` + `zod` | `^5.1` / `^10.1` / `^4.6` | MIT | `zustand` 管理面板与编辑态场景图；`zod` 统一校验 `.plcproj` 存档、元器件元数据与控制报文 |
| **内置软 PLC 底座** | `Open-Industry-Project` (`core` / `plc`) | 锁定提交 `69f40e81` | MIT | 提供 IEC 61131-3 ST / 梯形图子集编译执行引擎，支撑 20 个场景一键示范与无环境自习 |
| **本地 PLC 桥接服务** | `.NET LTS` (C# Self-Contained) | `10.0.x` | MIT | 编译产出免装运行时的 `plc-bridge-x64.exe` 与专职兼容 32位 `MX Component v4` 的 `plc-bridge-mx86.exe` |
| **C# 工业协议库** | `S7NetPlus` + `IoTClient` | `0.20.0` / `1.0.48` | MIT | 均基于 `.NET Standard 2.0`，纯 MIT 覆盖西门子 S7 全系、三菱 MC (3E SLMP) 与 Modbus TCP/RTU |
| **自动化测试与资产校验** | `vitest` + `@playwright/test` + `@gltf-transform/core` | `^5.1` / `^1.52` / `^4.5` | MIT / Apache-2.0 | 覆盖工频 MNA 矩阵黄金测试、Electron 冒烟测试以及 `.glb` 语义锚点与面数预算校验 |
| **云端 CI 执行平台** | `GitHub Actions` (`windows-latest` / `ubuntu-latest`) | Workflow v4 | - | 优先在 GitHub 云端执行编译、单测、`.NET x64/x86` Sidecar 测试与资产校验，减轻本机负载 |

---

## 2. 唯一事实源与核心约定

1. **Monorepo 单向分层约定：**
   - `packages/core`（最底层无头模型、序列化、`UPI` 内存布局与地址解析，零 DOM / Three / React / Electron 依赖） → `packages/circuit-solver` & `packages/plc-runtime` → `packages/sim-worker`（`100Hz` 固定步长仿真内核） → `packages/scene-3d` & `packages/hmi-studio` & `packages/training-packs` → `apps/desktop`（Electron 宿主与工作台 UI），以及独立 `services/plc-sidecar-dotnet/`。底层核心包严禁反向引用渲染层或宿主层。
2. **关键能力唯一收敛入口：**
   - **离线特权协议与跨域隔离：** 统一在 `apps/desktop/electron/main.ts` 注册 `app://` 协议并注入 `COOP: same-origin`、`COEP: require-corp` 响应头（解锁 `SharedArrayBuffer`）及仅放行 `ws://127.0.0.1:*` 的严格 CSP。
   - **跨品牌 PLC 地址解析：** 西门子位字节编址（`I0.0..I0.7`）与三菱八进制编址（`X000..X007, X010`）统一经由 `packages/core/src/io/address-parser.ts` 校验与转换，禁止在各业务面板重复手写正则。
   - **本地流式录屏与封尾修头（`★1`）：** 统一由主进程 `setDisplayMediaRequestHandler` 锁定本窗口句柄，经 `apps/desktop/electron/recorder-writer.ts` 每 `2s` 分片落盘并在停止时原地回填 WebM EBML `Duration` 与 `Cues` 索引头。
   - **Windows Sidecar 进程托管：** 统一由 `apps/desktop/electron/sidecar-supervisor.ts` 以 `windowsHide: true`（禁止黑框闪烁）拉起并注入一次性 `sessionToken`，父进程退出时 Sidecar 监听 `stdin` 闭合自动释放句柄退出。
   - **结构化诊断与权限感知提示：** `SimWorker` 与 `.NET Sidecar` 仅向上返回结构化错误标识与参数（不直接抛原始 C# COM 堆栈）；针对端口 `102` 冲突等系统级问题，须区分管理员权限与机房普通学生账号给出诚实可行的恢复指引。
   - **测试态真实工业硬件隔离：** 单元与集成测试环境下，真实 TCP `102` / `SLMP` 客户端与原生 `ActUtlType` / `S7ProSim` COM 激活器必须拒绝真实外部连接，统一走内存态 `LoopbackMockPlcAdapter`（`packages/core/src/contracts/sidecar.ts` 与 `services/plc-sidecar-dotnet/PlcSidecar.Protocol/LoopbackMockPlcAdapter.cs`）。
   - **三维模型现成获取与转换管线（禁止从零建模）：**
     1. **直接复用开源 `.glb`：** 传送带、光电传感器、箱体托盘等通用产线件优先复用 `Open-Industry-Project` (MIT) 等宽松协议仓库现成网格；环境背景道具（十字路口车辆、灯架、台架）优先选用 `CC0 / MIT / CC-BY` 公开低模库（如 Kenney、Quaternius、Poly Pizza、Sketchfab 宽松许可资产，按要求在 `THIRD_PARTY_NOTICES.md` 署名）。
     2. **原厂免费 3D CAD 自动转换：** 断路器、接触器、继电器、PLC、变频器、气缸等标准工业件，优先从西门子 SiePortal CAx、三菱电机 CAD 库、施耐德/正泰、SMC/亚德客或嘉立创 FA 标准件库下载现成免费 `STEP/IGES/glTF` 模型，经脚本化转换与 `@gltf-transform/core` 减面压缩后补挂语义锚点，**严禁从零手搓元器件网格或用简陋 `BoxGeometry` 方块冒充工业元器件**（仅动态路径导线、液面与粒子效果使用程序化几何体）。

---

## 3. 交付完成定义（Definition of Done）

每次特性交付或阶段收口前必须同时满足：

1. **云端 CI 验收通过：** 凡可上云的检查项（类型检查、`Vitest` 单测、`.NET Sidecar` 构建测试、`.glb` 资产校验与无头冒烟）优先通过 `.github/workflows/ci.yml` 在 GitHub Actions 云端运行并全部绿灯通过（退出码为 `0`）；仅依赖本机博途/GX Works2 或实体 PLC 的联调在本地靶机验证。
2. 新增或变更的第三方依赖符合本文件第 1 节选型与宽松开源许可证红线。
3. 受影响的活规格（`PRODUCT.md`、`docs/specs/*.md`）已原地同步至最新终态，废弃旧术语已清零。
4. 运行 `docs-spec` 机械化文档自检脚本 `check_docs.py` 结果为 **`0 FAIL`**（阶段收口归档时附带 `--phase <当前阶段>` 确认到期 `TBD` 已清零）。
