# 当前阶段工作单：P5 实训室真机靶机联调、低配核显调优与离线安装包交付

> 状态：**待启动**（前置 `R9` 已全量归档至 `docs/plan/archive/R9-free-3d-interaction-and-diegetic-instruments.md`；待实训室原厂仿真器/实体 PLC 靶机与目标核显环境就绪后推进）  
> 关联规格：[PRODUCT.md](../../PRODUCT.md)、[DESIGN.md](../../DESIGN.md)、[stack-and-rules.md](../specs/stack-and-rules.md)、[domain-and-contracts.md](../specs/domain-and-contracts.md)、[feature-workbench-and-tools.md](../specs/feature-workbench-and-tools.md)、[feature-circuit-and-faults.md](../specs/feature-circuit-and-faults.md)、[feature-plc-hmi-and-scenes.md](../specs/feature-plc-hmi-and-scenes.md)、[pitfalls.md](../lessons/pitfalls.md)

---

## 1. 阶段目标与不可妥协边界

完成教学软件进入真实院校实训室前的最后一公里交付闭环：在真实博途/GX Works2 与西门子/三菱实体 PLC 靶机上完成硬件在环（HIL）联调验证，在目标低配核显机完成稳态帧率调优与 `R9` 遗留实机项补齐，并封装通过断网、还原卡与普通学生账户验收的 Windows NSIS 纯离线安装包。

**严守红线：**
1. **硬件在环测试严格隔离：** 任何自动化单元测试、集成测试与 GitHub Actions CI **严禁**连接局域网真实 PLC（TCP 102 / SLMP / Modbus）或激活宿主机真实 `MX Component` / `S7ProSim` COM 组件，继续统一走内存态 `LoopbackMockPlcAdapter`；真机联调仅在独立靶机按本工作单清单执行人工闭环验收。
2. **商业驱动零打包与开源合规：** 严禁将西门子（`S7ONLINE`）或三菱（`MX Component`）任何私有商业 DLL 打包进 NSIS 安装包；仅随包分发自包含 `.NET 10` 双 Sidecar（`services/plc-sidecar-dotnet/PlcSidecar.Host.x64` 与 `services/plc-sidecar-dotnet/PlcSidecar.Host.Mx86`）、离线资产/字体与宽松协议依赖，新增第三方声明完整登记至 `THIRD_PARTY_NOTICES.md`。
3. **机房断网与非管理员账户兼容：** 运行态 100% 离线零外网请求、`app://` `crossOriginIsolated === true`，所有写盘操作限定在 Electron `userData` 与用户显式选择的工程/录像路径；面对端口 `102` 占用或驱动缺失，须针对普通学生账号（Standard User）给出诚实可行的恢复指引。
4. **前端组件与 3D 资产红线不退化：** 不得引入 `check_ui_deps.py` 禁止依赖，不得回退 `R9` 3D 自由交互与深拟真仪器能力；涉及任何 UI / 3D 改动均须在本机 `1280×720`（亮/暗双主题）实机截屏读图复核。

---

## 2. 分阶段任务清单（按 `P5a → P5b → P5c` 推进）

### P5a. 西门子 / 三菱原厂仿真器与实体 PLC 硬件在环联调（HIL）
- **西门子三通道真机/仿真闭环：**
  - `SIEMENS_PLCSIM`：验证 `TIA Portal` + `PLCSIM Advanced`（`S7-1500` / `S7-1200 G2` 共享内存/虚拟网卡）及经典 `S7-1200 (G1)` 配合管理员安装期预部署 `NetToPLCSim` 与免板载刷新模板工程的双向读写；
  - `SIEMENS_S7_TCP`：验证 `S7NetPlus` 直连实体 `S7-1200 / S7-1500 / S7-200 SMART`，核验博途开启 PUT/GET 与关闭 DB 优化访问指引，并实测真机偏移映射模板（`I10.0+ / IW96+`）避免板载物理扫描周期清零 `%I0.0~I1.7` 与 `IW64`。
- **三菱双通道真机/仿真闭环：**
  - `MITSUBISHI_GX_SIM2`：验证自动探测宿主机 `MX Component v5 (x64)` 与 `MX Component v4 (x86)` 注册表分流，重点实测 `services/plc-sidecar-dotnet/PlcSidecar.Host.Mx86` 独立 32 位 `[STAThread]` 子进程连续读写稳定性与无黑框闪烁退出；
  - `MITSUBISHI_MC_TCP`：验证 `IoTClient` MC 3E (SLMP Binary) 直连实体 `FX5U / FX3U-ENET`，核验纯八进制地址校验（`X000..X007, X010`）与真机偏移映射模板（`M100+` / `X100+`）。
- **状态机、安全急停、HMI 外联与权限感知核验：**
  - 实测 `PlcRunSynced / BridgeReady / DisconnectedFrozen` 三态精准切换；强制拔网线或关闭仿真器进程，实测 `SimWorker` 在 `<= 60ms` 内将全部 `DO/AO` 归零冻结机构且无未捕获异常；
  - 实测外联会话期间仿真倍速强制锁定 `1.0x`，并在 `A-09 / A-10` 场景核验内置 HMI 经 `0x02 HMI_REG_DELTA_FRAME` 与外部 `MW / D` 寄存器双向同步（往返 p95 `<= 25ms`）；
  - 在非管理员标准学生账号下复测端口 `102` 被 `S7DOS` 占用与未装 `MX Component` 场景，确认诊断文案准确区分权限且不误导学生执行管理员命令。

### P5b. 低配核显性能调优与全场景 / DWM 实机验收补齐
- **目标教学机房低配核显性能基准与调优：**
  - 在目标核显环境（Intel UHD 630 或同级核显，`1280×720` 分辨率）实机采样大厅、复杂电工接线满载态（`E-04 / E-08`）、高动态 PLC 产线（`A-02 / A-12 / A-19`）与 3D 百科切换的稳态帧率、显存占用与拖拽/导线重建帧时延；
  - 针对采样瓶颈执行精准优化（材质与几何实例复用、阴影贴图分辨率按 GPU 档位分级、高频拾取/活屏刷新预算收敛），确保不牺牲 `DESIGN.md` 视觉与可读性前提下达成稳态 `>= 30 FPS`、显存 `<= 350 MiB` 与百科切换 `p95 <= 300ms`。
- **补齐 `R9` 转入的实机核验项：**
  - 完成 `A-01..A-20` 全部 20 项自动化场景的 3D 直点、底栏操控与工艺循环逐项实机抽检，以及全视图亮/暗双主题 `1280×720` 视觉走查；
  - 在真实 Windows DWM 桌面环境下使用物理鼠标实机核验主窗口与独立原理图对照窗按住标题栏空白区自由拖动、双击最大化及标题栏按钮点击零冲突。

### P5c. Windows NSIS 纯离线安装包封装与机房断网交付验收
- **离线安装包构建管线：**
  - 完善 `apps/desktop` 的 `electron-builder` NSIS 打包配置与发布构建脚本，统一打入前端渲染产物、全部压缩 `.glb`/离线字体资产、`.NET 10` 自包含 `plc-bridge-x64.exe` 与 `plc-bridge-mx86.exe`、教学配套博途/GX Works2 模板工程及 `THIRD_PARTY_NOTICES.md`；
  - 增加打包产物静态审计检查，机械校验安装包内不含任何西门子/三菱商业私有 DLL 及冗余源码/临时调试文件。
- **断网 + 还原卡 + 普通学生账号全链路交付验收：**
  - 在彻底断网的 Windows 10/11 目标机完成静默安装/向导安装与覆盖升级测试；
  - 在普通学生标准账号（Standard User）下完成冷启、验证 `app://` `crossOriginIsolated === true`、零外网连接尝试、`.plcproj` 保存与重新打开、`★(1)` 分片流式 WebM 录屏封尾修头（外部播放器可拖拽进度条播放）以及卸载后无残留后台 Sidecar 进程。

---

## 3. 客观验收门槛

| 验收项 | 量化门槛 | 校验方式 |
| :--- | :--- | :--- |
| [ ] **西门子 / 三菱真机与仿真 HIL 闭环** | `SIEMENS_PLCSIM`、`SIEMENS_S7_TCP`、`MITSUBISHI_GX_SIM2`（含 32 位 `MX Component v4` `x86 STA`）、`MITSUBISHI_MC_TCP` 四路外部通道均实机跑通闭环；真机偏移模板无输入清零；断线 `<= 60ms` 急停清零；外联倍速锁 `1.0x`；`A-09 / A-10` HMI 双向同步 p95 `<= 25ms` | 实训室靶机实测 |
| [ ] **低配核显性能达标** | Intel UHD 630 级核显 `1280×720` 下电工柜满载与复杂 PLC 产线稳态帧率 `>= 30 FPS`、显存 `<= 350 MiB`、3D 百科切换 `p95 <= 300ms` | 目标核显实机采样 |
| [ ] **全场景与 Windows DWM 实机复核** | `A-01..A-20` 逐项实机直点与循环核验通过；主窗口与独立原理图窗物理鼠标标题栏拖动/双击最大化正常；亮/暗双主题 `1280×720` 实机截屏读图零遮挡/零裁切 | 本机 Electron 实测 + 截屏读图 |
| [ ] **NSIS 纯离线安装包与合规审计** | 生成可独立安装的 Windows NSIS 离线安装包；产物审计确认零西门子/三菱商业私有 DLL、`THIRD_PARTY_NOTICES.md` 完整随包、安装与卸载无残留 Sidecar 进程 | 构建脚本 + 产物审计 |
| [ ] **断网标准用户交付与门禁全绿** | 断网 Windows 10/11 普通学生账号冷启通过（`crossOriginIsolated === true`、零外网请求、`.plcproj` 往返与流式 WebM 录屏可拖进度条播放）；`check_docs.py --phase P5 --check-code-refs`、`check_ui_deps.py` 与 GitHub Actions CI 全绿 | 断网实机验收 + 云端 CI |
