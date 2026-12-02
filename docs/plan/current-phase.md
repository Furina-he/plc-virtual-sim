# 当前阶段工作单：P5 实训室真机靶机联调、低配核显调优与离线安装包交付

> 状态：待开始（已就绪）。前置阶段 P4 已完成，工作单见 [P4 归档](archive/P4-full-scenes-pedia-and-templates.md)。验收确认后归档至 `docs/plan/archive/P5-hil-optimization-and-installer.md`。

## 1. 阶段目标与边界

完成软件正式交付前的最后一公里工程化闭环：**实训室真机与原厂仿真器硬件在环（HIL）联调验收**、**`1280×720` 低配集显（Intel UHD 630 等价）帧率与内存稳态调优**，以及 **纯离线 Windows NSIS 一键安装包（内嵌 `.NET 10` 双 Sidecar 自包含单文件、本地字体、HDR 与全部 106 个 `.glb` 离线资产）** 打包与干净环境安装验机。

- **合规红线（持续生效）：** 安装包严禁夹带西门子（`S7ONLINE` / `PLCSIM`）或三菱（`MX Component`）私有商业 DLL；所有第三方依赖与 3D 资产均保持 `THIRD_PARTY_NOTICES.md` 清单可追溯。
- **测试隔离边界：** 自动化单测与 GitHub Actions 云端 CI 依然严禁触达真实局域网 PLC 或宿主机 COM 组件；真机与原厂仿真器联调在本机实训靶机环境按验收清单人工/半自动执行并留痕于对话汇报。

## 2. 开工读取顺序

1. `AGENTS.md` → `docs/plan/ROADMAP.md` → 本工作单 → `DESIGN.md`。
2. `docs/specs/stack-and-rules.md` → `docs/specs/feature-plc-hmi-and-scenes.md` → `docs/lessons/pitfalls.md`。
3. 核对 `apps/desktop/package.json`、`apps/desktop/electron/sidecar-supervisor.ts`、`services/plc-sidecar-dotnet/` 发布配置与 `.github/workflows/ci.yml`。

## 3. 任务清单

1. **实训室真机与原厂仿真器硬件在环（HIL）联调验收**
   - **西门子通道：** 验证 `TIA Portal` 导入本软件导出的 `.scl` + Tag CSV 后，经 `S7-PLCSIM` / `NetToPLCSim`（`S7-1200 G1`，`Process image = None`）及 `S7-PLCSIM Advanced` / 实体 `S7-1200/1500`（`PUT/GET` + `I10.0+ / IW96+` 免覆盖真机模板）运行代表性场景（`A-04 / A-06 / A-09 / A-14 / A-15 / A-19`）与 `60ms` 拔网线急停恢复。
   - **三菱通道：** 验证 `GX Works2/3` 导入八进制软元件注释 CSV + ST 模板后，经 `GX Simulator2`（自动探测 64 位 `MX v5` 或独立 32 位 `x86 STA` 隔离调用 `MX v4`）及实体 `FX5U / FX3U-ENET`（`MC 3E SLMP 5000` + `M100+` 免覆盖真机模板）完成双向联调与断线急停。
   - 依据真机实测结果修正通讯重连、超时诊断文案与 `docs/lessons/pitfalls.md`。
2. **低配核显渲染性能与长时间运行稳定性调优**
   - 在 `1280×720` 分辨率、高复杂场景（`E-08` 满载配电柜、`A-06` 四节传送带、`A-19` 三层电梯及 38/38 百科高频切换）下排查 draw calls、阴影贴图分辨率、HDR/材质复用与 `SimWorker` 100Hz 抖动，确保稳定 `>= 30 FPS`、显存占用 `<= 350 MiB` 且连续切换 100 次零 WebGL Context Lost / 内存泄漏。
   - 核验流式 WebM 录屏在低配机上录制 `>= 10` 分钟渲染帧率无明显劣化、磁盘写满告警优雅止损且导出的 `.webm` 可拖动进度条。
3. **Windows 纯离线 NSIS 安装包构建与断网干净机验机**
   - 配置 `dotnet publish` 产出 `PlcSidecar.Host.x64`（`win-x64`）与 `PlcSidecar.Host.Mx86`（`win-x86`）自包含单文件，并集成至 `electron-builder` NSIS 打包流程（零外网依赖、无商业 DLL、含 `THIRD_PARTY_NOTICES.md` 与桌面/开始菜单快捷方式）。
   - 在完全断网的 Windows 10/11 干净机器（无 Node.js / 无 .NET Runtime）完成安装、启动、离线字体渲染、`app://` COI 验证、全功能抽测与干净卸载。

## 4. 客观验收门槛（Acceptance Gates）

- [ ] **双品牌仿真器 + 实体 PLC 真机联调闭环：** 西门子（`PLCSIM/NetToPLCSim` 与实体 `S7-1200/1500`）与三菱（`GX Simulator2 MX v4/v5` 与实体 `FX5U/FX3U`）双通路均跑通至少 1 个开关量与 1 个含模拟量/HMI 场景，真机板载输入零被覆盖，拔网线/停机 `<= 60ms` 触发 `DisconnectedFrozen` 清零保护。
- [ ] **低配核显性能与稳态门槛：** `1280×720` 视口下核心电工柜与自动化场景稳态帧率 `>= 30 FPS`、显存 `<= 350 MiB`、3D 百科切换首帧 p95 `<= 300ms`、连续 100 次场景/百科切换无内存泄漏或崩溃。
- [ ] **纯离线 NSIS 安装包干净机验收：** NSIS 安装包不含任何西门子/三菱商业 DLL，在断网无运行时依赖的 Windows 10/11 干净机安装启动一次成功，离线字体/HDR/106 项 `.glb`/双 Sidecar 均就绪可用，卸载无残留进程。
- [ ] **文档治理与云端 CI 全绿：** `python scripts/check_docs.py --root . --phase P5 --check-code-refs` 为 `0 FAIL`；GitHub Actions 云端全部 CI 作业全绿。
