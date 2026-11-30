# ADR-000：开工前对抗式规格评审报告（Adversarial Spec Review）

- **状态：** `Accepted`（全部 12 项缺陷已完成拍板并原地同步至 `docs/specs/*`、`AGENTS.md` 与 `docs/lessons/pitfalls.md`）
- **评审日期：** 2026-11-30
- **评审范围：** `AGENTS.md`、`PRODUCT.md`、`docs/specs/*`、`docs/plan/*`、`docs/lessons/pitfalls.md`

---

## 结论摘要

**【初版检出的 5 处阻断级底层技术/物理漏洞、4 处跨模块数据源/权限冲突及 3 处一般遗漏已全部完成方案拍板与活规格原地闭环修订，当前规格基线满足启动 `P0` 工程脚手架与门禁落地的准入条件。】**

共发现问题 **12** 条：阻断级（Blocker）**5** 条，严重级（Major）**4** 条，一般级（Minor）**3** 条。

---

## 一、分级问题清单

- **阻断（Blocker）：** 不修会导致核心条款不可实现、运行时直接抛异常/产出 `NaN`，或违背安全承诺。
- **严重（Major）：** 会造成跨模块状态撕裂、伪安全设计或机房非管理员权限下功能报错。
- **一般（Minor）：** 默认值一致性、存档演进兼容或键盘无障碍退路遗漏。

### 1.1 阻断级（Blocker）

| 编号 | 原规格位置 | 矛盾或漏洞事实 | 实际后果 | 修订方案与落位文件 |
| :--- | :--- | :--- | :--- | :--- |
| **R-01** | `feature-plc-hmi-and-scenes.md` (`F-401`, `F-402`)<br/>`pitfalls.md` | 1. **硬件输入扫描覆盖漏洞**：连接实体 `S7-1200/1500` 或标准 `S7-PLCSIM`（含板载 DI）时，CPU 每个扫描周期初会用物理空端子 `0` 覆盖 `%I0.0~I1.7`；连接三菱实体 `FX` PLC 时 MC 协议写 `X000` 同样被物理输入覆盖。<br/>2. **版本事实失真**：`PLCSIM Advanced V1~V7` 仅支持 `S7-1500`（经典一代 `S7-1200` 仅能用标准版 `S7-PLCSIM`，仅 `V8.0+` 支持 `S7-1200 G2`）。 | 连接真实西门子/三菱 PLC 或默认博途硬件配置时，三维场景光电/按钮信号被硬件周期瞬间清零，虚实联调（`▲6`）100% 失效或疯狂闪烁。 | 1. 在 `feature-plc-hmi-and-scenes.md` 区分「仿真器模板」与「真机虚实联调模板」：西门子默认推荐虚拟输入偏移至 **`I10.0+`**（避开板载物理模块，或随包博途模板将板载 DI 过程映像设为 `None`）；三菱真机模式虚拟输入默认映射至 **`M100+` 软元件或未插扩展高地址 `X100+`**。<br/>2. 修正 `PLCSIM Adv` 适用机型说明并同步至 `pitfalls.md`。 |
| **R-02** | `domain-and-ipc.md` (`3.1` vs `3.2`) | `3.1` 定义了 `576B HMI_Registers (0x180..0x3BF)` 供虚拟触摸屏读写，但 `3.2` 定义的 `SimWorker ↔ .NET Sidecar` 高速二进制帧仅含 `[32B BitPayload][128B AnalogPayload]`，**漏传了全部 `HMI_Registers`**。 | 《A-09/A-10 基于触摸屏的变频器控制》在内置软 PLC 下正常，一旦切到外部博途 / GX Works2 联调，触摸屏全部按钮与频率给定信号无法到达外部 PLC！ | 在 `domain-and-ipc.md` `3.2` 扩展二进制帧协议：增加双向脏块同步帧（`HMI_Register_Delta` 或固定搭载 `64 Words` 核心保持寄存器窗口），并明确 HMI 控件直接绑定目标 PLC 地址（如 `MW20` / `D100`）时的双向路由契约。 |
| **R-03** | `domain-and-ipc.md` (`2`, `3.1`)<br/>`stack-and-rules.md` | 1. 自定义离线协议 `app://` 未声明必须注册特权 Scheme 并返回 `COOP: same-origin` + `COEP: require-corp` 响应头，Chromium 默认禁用 `SharedArrayBuffer`。<br/>2. `3.1` 规定用 `Atomics` 访问 `Telemetry_Header (Int32/Float32)`，而 JS `Atomics` 传入 `Float32Array` 直接抛 `TypeError`。<br/>3. `UPI` 无帧级同步锁，PLC 正反转切换瞬间可能被 `100Hz` 电路求解器读到跨字节撕裂态。 | 应用启动报 `SharedArrayBuffer is not defined`；读取遥测时抛运行时异常；正反转正常切换时偶发误判 `KM1/KM2` 同吸触发假短路跳闸！ | 1. `stack-and-rules.md` 与 `domain-and-ipc.md` 强制规定 `app://` 注入 `COOP/COEP` 头。<br/>2. `Telemetry_Header` 全改为 `Int32Array` 定点整数（微秒 `us`、毫伏 `mV`）。<br/>3. `UPI` 引入基于 `Atomics` 的 **SeqLock（奇偶代次序列号）** 或双缓冲槽位，保证整帧 I/O 原子可见。 |
| **R-04** | `feature-circuit-and-faults.md` (`F-302`, `AC-2`) | 1. 控制变压器 `TC` 次级、`24VDC` 独立电源回路及学生接线中途悬空的孤立端子与三相中性线 `N` 无导电通路，导纳矩阵 $\mathbf{Y}$ 奇异（行列式为 `0`）。<br/>2. 理想电压源经两个闭合触点（$R_{on}=1\text{m}\Omega$）构成低阻环路或源间短接时若无电源内阻模型，数值条件数恶化或奇异。 | 学生刚接第一根悬空导线或接入隔离变压器合闸瞬间，MNA 求解器除零产出全网 `NaN`，直接违背 `AC-2`！ | 在 `feature-circuit-and-faults.md` `F-302` 增补两条数值稳定硬公理：① 全部非地节点默认对全局参考地 `0` 并联微泄漏电导 $G_{min} = 10^{-12}\ \text{S}$ 消除悬空奇异性；② 三相源、变压器次级与变频器输出统一采用带真实内阻（如 $Z_{src} = 0.02 + j0.01\ \Omega$）的诺顿等效伴随源。 |
| **R-05** | `feature-workbench-and-tools.md` (`F-204`, `AC-1`)<br/>`stack-and-rules.md` | 1. 现行 Electron 渲染进程无 `desktopCapturer`，未规定主进程注册 `session.defaultSession.setDisplayMediaRequestHandler` 锁定本窗口源。<br/>2. Chromium `MediaRecorder` 流式直写 `video/webm` 不写头部总时长（`Duration = Infinity`）与 `Cues` 索引，播放器显示 `00:00` 无法拖动且 `AC-1` 时长断言必败。 | `★(1)` 实质性录屏条款无法唤起录制（或误录学生桌面隐私），且导出的视频无法拖动进度条、无法通过时长验收！ | 1. 主进程通过 `setDisplayMediaRequestHandler` 严格绑定当前 `BrowserWindow.getMediaSourceId()`。<br/>2. 根据用户拍板方案，在 `recorder-writer.ts` 封尾时原地回填修补 EBML `Duration` 与 `Cues` 索引头（零新增依赖），同步写入 `feature-workbench-and-tools.md`。 |

---

### 1.2 严重级（Major）

| 编号 | 原规格位置 | 问题描述 | 修订方案与落位文件 |
| :--- | :--- | :--- | :--- |
| **R-06** | `domain-and-ipc.md`<br/>`feature-plc-hmi-and-scenes.md` (`F-402`) | **双数据源冲突**：既允许在 3D 控制柜将导线接到虚拟 PLC 端子（如 `I0.3`），又允许在 2D 映射面板绑地址（如 `I0.0`），未定义哪份生效，违反单一事实源。 | 在 `domain-and-ipc.md` 与 `F-402` 定义互斥的场景接线模式：`SOFT_IO_MAPPING`（20 项场景默认，2D 映射表为唯一事实源）与 `FULL_CABINET_WIRING`（进阶全配电模式，2D 表锁为 3D 网表只读派生视图）。 |
| **R-07** | `stack-and-rules.md`<br/>`PRODUCT.md` | **离线加密考题包伪安全**：纯离线客户端若用内置固定密钥加密 `.plcproj` 中的预设故障答案，等同明文混淆，违背 `PRODUCT.md`「不做虚假安全承诺」。 | 在 `domain-and-ipc.md` 与 `feature-circuit-and-faults.md` 改为：考题包使用教师设题时输入的口令经 `PBKDF2 + AES-256-GCM` 加密故障块（或仅校验答案哈希承诺），并诚实声明单机环境防普通查看误透题、不宣称防逆向内存调试。 |
| **R-08** | `stack-and-rules.md` (`1`, `4.C`) | 1. 依赖白名单列了 `electron` 与 `vite ^8.4`，漏列了连接主进程/预加载/渲染进程的核心构建器 `electron-vite ^6.0` 及 `@vitejs/plugin-react`。<br/>2. `port_102_occupied` 文案提示学生点击「释放 102 端口」，但机房学生为非管理员标准账户，无权停止西门子系统服务，点击必报 `Access Denied`。 | 1. 在 `stack-and-rules.md` 白名单补齐 `electron-vite ^6.0`（原生支持 Vite 8 / Node 22.12+）与 `@vitejs/plugin-react`。<br/>2. 修正端口冲突恢复逻辑：检测管理员权限；普通学生权限下不展示停系统服务按钮，改为引导连接管理员在安装阶段预注册的开机本地桥接服务或切换驱动。 |
| **R-09** | `domain-and-ipc.md` (`2`, `3.2`) | `Sidecar` 动态监听 `127.0.0.1:0` 且通过 `stdin` 拿一次性 `sessionToken`，但未定义 `SimWorker` 如何获知动态端口与 Token，也未说明渲染层 CSP `connect-src` 放行环回端口规则。 | 在 `domain-and-ipc.md` 补齐握手链路：主进程 `sidecar-supervisor.ts` 解析子进程首行就绪回执拿到 `(port, sessionToken)` 后经 IPC 下发给 `SimWorker`，同时 CSP 严格限定 `default-src 'self' app:; connect-src ws://127.0.0.1:*;`（封死一切外网请求）。 |

---

### 1.3 一般级（Minor）

| 编号 | 原规格位置 | 问题描述 | 修订方案与落位文件 |
| :--- | :--- | :--- | :--- |
| **R-10** | `feature-workbench-and-tools.md` (`F-202`)<br/>`feature-circuit-and-faults.md` | 三相电机接线盒支持 `Y / △ / 无连片` 三态，但未明确默认初态。若初态为「无连片」，学员做 `E-01~E-06` 只接上排 `U1/V1/W1` 时电机定子开路不转。 | 明确规定：`E-01..E-06, E-08` 电机默认预装 `星形短接连片（Y）`；仅 `E-07 (Y-△降压启动)` 默认置于「待拆连片/六线引出检视态」作为实训考核点。 |
| **R-11** | `domain-and-ipc.md`<br/>`feature-plc-hmi-and-scenes.md` | 1. `.plcproj` 未声明 `schemaVersion` 与旧存档向前兼容迁移。<br/>2. `A-14 反应釜` / `A-17 电镀槽` 热工与浸泡耗时长，未定义仿真倍速边界。 | 1. `.plcproj` 顶层强制包含 `schemaVersion: 1` 及纯函数迁移链。<br/>2. 允许内置软 PLC / 纯电工模式开启 `1x / 2x / 5x` 倍速；**一旦连接外部仿真器或实体 PLC，强制锁定 `1.0x` 实时步进**防止外部定时器失步。 |
| **R-12** | `PRODUCT.md`<br/>`feature-workbench-and-tools.md` | `PRODUCT.md` 承诺核心流程支持纯键盘操作，但三维端子接线仅描述了鼠标光线拾取，缺少纯键盘连线辅助退路。 | 在 `feature-workbench-and-tools.md` 增加键盘无障碍接线路径：工位聚焦态下支持按 `Tab` / 方向键在可见元器件及 `TERM__*` 端子间移动高亮焦点环，`Enter` 键选定起止端子完成连线。 |

---

## 二、外部技术生态与依赖事实核实表（截至 2026-11-30）

| 原规格中的技术假设 | 实际核实结果（含版本号 / 破坏性变更 / 平台限制） | 官方文档 / 社区事实依据 |
| :--- | :--- | :--- |
| 外部 S7 客户端可直接向 S7-1200 `%I0.0` 写入虚拟传感器电平 | **失真（阻断坑）**：S7-1200/1500 板载 DI 默认占据 `IB0~IB1`，每次 OB1 扫描前硬件自动将空端子 `0` 覆盖 `%I0.0`；必须将虚拟输入偏移至未占用地址（如 `%I10.0+`）或在博途硬件属性中将板载 DI 的 `Process image` 设为 `None` | Factory I/O Siemens S7-1200/1500 Official Troubleshooting Docs |
| `PLCSIM Advanced` 可通用仿真 S7-1200 与 S7-1500 | **部分失真**：`PLCSIM Advanced V1.0~V7.0` 仅支持 `S7-1500 / ET200SP`；直到 `PLCSIM Advanced V8.0`（配合 TIA V21）才新增支持新一代 `S7-1200 G2`，学校存量经典 `S7-1200 (G1)` 仍须走标准 `S7-PLCSIM + NetToPLCSim` | Siemens Industry Online Support (PLCSIM Adv V7/V8 Release Notes) |
| `electron` + `vite ^8.4` 构建兼容 | **核实通过但漏列胶水包**：`electron-vite v6.0.0` 已正式支持 `Vite 8`（兼容 Rolldown）并要求 `Node >= 22.12.0`，需将 `electron-vite ^6.0` 补入白名单 | `electron-vite` v6.0 Release Notes & Documentation |
| Electron 渲染进程调用录屏捕获窗口并流式存为可拖动视频 | **需补齐两处机制**：① 渲染层 `desktopCapturer` 已废弃移除，必须在主进程用 `session.defaultSession.setDisplayMediaRequestHandler` 授权窗口源；② `MediaRecorder` 流式直写 `webm` 缺失头部 `Duration` 与 `Cues`，需封尾回填 EBML 头（注：原 MIT 库 `mp4-muxer` 已弃用并转向 `MPL-2.0` 的 `mediabunny`，自研 60 行 Node Buffer EBML 修头可保持纯 MIT 零依赖） | Electron `session` Official API Docs & Chromium Issue `642012` |
| `.NET 10` 引用 `S7NetPlus` 与 `IoTClient` 兼容性及协议 | **核实通过**：`S7netplus 0.20.0` 与 `IoTClient 1.0.48` 均提供 `.NET Standard 2.0` 目标框架，可被 `.NET 10 (win-x64 / win-x86)` 无缝引用，且两者均为标准 **MIT License** | NuGet Gallery (`S7netplus`, `IoTClient`) |

---

## 三、关键取舍拍板与闭环记录（2026-11-30）

1. **`[R-01]` 仿真与真机双默认模板切换：** 采纳双模板自动切换方案——连接仿真器默认用 `I0.0/X000`（配合免刷新博途模板），连接实体真机默认偏移虚拟传感器至无冲突区（西门子 `I10.0+`、三菱 `M100+` 或扩展 `X100+`）。
2. **`[R-05]` 零新增依赖流式 WebM 封尾修头：** 采纳 `VP9 WebM` 分片直写落盘 + 主进程 `recorder-writer.ts` 停止时原地回填 EBML `Duration` 与 `Cues` 索引头方案，保持 100% MIT 零额外混流器体积膨胀。
3. **`[R-06 & R-07]` 单一事实源模式切换与口令加密考题包：** 20 项场景默认以 `SOFT_IO_MAPPING`（2D 映射表）为唯一事实源，切至 `FULL_CABINET_WIRING` 时将 2D 表锁为 3D 导线网表的只读派生视图；考核题包采用教师口令 `PBKDF2 + AES-256-GCM` 加密故障块。

