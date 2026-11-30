# ADR-001：商业竞品对标、Web 3D + Electron 技术栈选型与开源底座复用红线

- **状态：** `Accepted`
- **日期：** 2026-11-30
- **影响的活规格：** `PRODUCT.md`, `docs/specs/stack-and-rules.md`, `docs/specs/domain-and-contracts.md`（已同步）

## 1. 背景与调研摸底

原始需求要求构建一套覆盖 **3D 元器件拆解学习**、**低压配电线路搭建与仪表排故（8项电工实训）**、**西门子博途/三菱 GX Works2/真机 PLC 联调与组态（20项自动化场景）**，且带 **`★` 本地录屏** 与 **`★` 工具库应用** 的 Windows 桌面虚拟仿真教学软件。

立项期对国内外标杆竞品与 GitHub 开源生态进行了全面摸底：
- **商业标杆对标：**
  - *Factory I/O*：三维被控物理场景与左右分栏 I/O 映射交互极佳，但无柜内低压配电布线、无万用表量测与故障排故。
  - *北京欧倍尔 / 杭州维讯 SFB*：覆盖国内教材 8 项电工与 20 项经典 PLC 场景，但传统 Unity 架构开发高密度 2D 工程面板（I/O 映射表、触摸屏组态器、排故表单）效率低，部分场景逻辑硬编码重。
  - *CADe_SIMU*：2D 继电接触器电机控制求解轻量准确，但缺乏三维空间漫游与外部博途/GX Works2 联调能力。
- **同类开源项目筛查评估：**
  1. **`Open-Industry-Project/Open-Industry-Project`（MIT）**：TypeScript + Three.js + Jolt-WASM + React + Electron；具备严格解耦的 `core/sim/render/plc` 架构、刚体传送带/传感器物理、内置 IEC 61131-3 ST/LD 引擎及 S7/SLMP/Modbus/OPC UA 协议实现，可直接节省约 40% 底层基建工期。
  2. **`frangoteam/FUXA`（MIT）**：成熟 Web SCADA/HMI 组态项目，工业 SVG 控件与变量绑定设计极具参考与裁剪复用价值。
  3. **`S7NetPlus/s7netplus`（MIT）** 与 **`zhaopeiym/IoTClient`（MIT）**：高质量 C# 工业协议库，免除某国产商业通讯库的闭源授权费风险。
  4. **`malgaroshy-maker/factoryforge`（MIT，Godot 4）**：其 PLCSIM Adv 桥接与分拣/光电状态机可作算法参考。
  5. **`dreamweaver90/electrical-control-virtual-simulation`** 与 **`UserCel/nodevolt`**：验证了浏览器内工频相量 MNA 求解继电接触器回路的可行性，但**仓库未声明开源协议（No License，默认保留全部著作权）**，严禁复制代码。

## 2. 备选方案对比

| 方案 | 做法简述 | 优点 | 代价 / 风险 |
| :--- | :--- | :--- | :--- |
| **方案 A（采纳）：`Electron + TS + Three.js + React + .NET Sidecar`** | 复用 `Open-Industry-Project` 底座，React 构建高密度工程 UI 与内置 HMI，独立 `.NET Sidecar` 处理 Windows 工业 COM/TCP 协议 | 开源复用率最高；UI/组态与原生 `MediaRecorder` 流式录屏开发极快；内置锁定 Chromium 彻底免疫老旧 Win10 LTSC 机房缺 WebView2 问题 | 极端写实大型工厂全局光照弱于 UE/Unity HDRP（但对工位级 PLC 实训台 `<= 20万面` 绰绰有余） |
| 方案 B（放弃）：`Unity (C#) URP` | 全量采用 Unity 引擎 + UGUI 自建三维与工程面板 | 国内传统仿真厂商常见路线，C# 可直接调工业库 | 无法复用 `Open-Industry-Project` 与 Web 组态生态；UGUI 开发复杂表格/HMI 画布工期翻倍；存在引擎商业席位授权门槛 |
| 方案 C（放弃）：`Tauri v2 + Three.js` | 用系统 WebView2 替代 Electron 内置 Chromium | 安装包体积小约 `80MB` | 院校大量断网老旧 Win10 LTSC 1809/21H2 机房未预装 WebView2，且不同机器 WebView2 版本差异易引发 WebGL/录屏编码器兼容事故 |
| 方案 D（放弃）：`Godot 4 (.NET)` | 基于 `factoryforge` 在 Godot 内重做配电与组态 | 100% MIT 免引擎费 | 三维电工柜配线与复杂 2D 工程表格生态不如 React + Three.js 成熟 |

## 3. 最终决定与合规边界约束

- 锁定 **`Electron + TypeScript + React + Three.js + Jolt-WASM + .NET 10 LTS Sidecar`** 为唯一研发技术栈，裁剪复用 `Open-Industry-Project` (MIT) 核心包。
- **开源知识产权铁律：** 本体仅引入 `MIT / Apache-2.0 / BSD / ISC` 依赖；对无协议仓库（`nodevolt` 等）与 `GPL/AGPL` 仓库（`circuitjs1`、`realvirtual-WEB`）执行严格的 **Clean-room 净室隔离**（仅参考公开电工学 MNA 数学公式自主编码）；`NetToPLCSim`（LGPLv3）仅作为外部独立工具进程托管调用，绝不静态合并修改源码。
