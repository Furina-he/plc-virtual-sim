# 当前阶段工作单：P5 实训室真机靶机联调、低配核显调优与 NSIS 纯离线安装包交付

> 状态：**待实训室真机环境就绪后启动**（前置 `R8` 已全量验收并归档至 `docs/plan/archive/R8-perf-topology-stability-and-3d-assets.md`）  
> 关联规格：[PRODUCT.md](../../PRODUCT.md)、[DESIGN.md](../../DESIGN.md)、[stack-and-rules.md](../specs/stack-and-rules.md)、[feature-plc-hmi-and-scenes.md](../specs/feature-plc-hmi-and-scenes.md)、[pitfalls.md](../lessons/pitfalls.md)

---

## 1. 阶段目标与准入前置

在纯离线机房与真机靶机环境中完成端到端硬件在环（HIL）验证、低配集成显卡稳态帧率调优与 Windows 10/11 纯离线 NSIS 安装包交付。

**严守红线：**
1. 任何非本机实训靶机的自动化测试依然禁止连接局域网真实 PLC 或调用宿主机 COM 驱动；真机联调必须由实训指导教师在隔离实验台确认急停与空载后开展。
2. 严禁将西门子 `S7ONLINE` / 三菱 `MX Component` 私有商业 DLL 打包进安装包。

---

## 2. 核心任务清单

### P5-1. 虚实 PLC 靶机闭环验收
- **西门子链路：** 使用 `TIA Portal` + `S7-PLCSIM`（以及局域网实体 `S7-1214C` 真机），验证配套模板工程、`plc-bridge-x64` Sidecar 握手、真机偏移地址模板（`I10.0+ / IW96+`）防硬件覆盖、1.0x 速率锁定及 `A-01..A-20` 代表性场景往返通讯时延（`RTT <= 80ms`）。
- **三菱链路：** 在安装 `MX Component v4/v5` 的实训机验证 `plc-bridge-mx86` 独立 `x86 STA` 子进程对接 `GX Works2 / GX Simulator2`，并在局域网实体 `FX3U/FX5U` 验证 `MC 3E SLMP TCP` 读写与纯八进制 `X/Y` 点位校验。
- **学生非管理员权限验证：** 在 Windows Standard User 账户下核验无权停 `S7DOS` 时的诊断提示与正常仿真降级流程。

### P5-2. 低配核显（`1280×720`）性能压测与稳定性收口
- 在无独显核显靶机（如 Intel UHD 630 / Iris Xe）验证连续 30 分钟运行复杂场景（`E-07` / `E-08` / `A-06` / `A-12` / `A-20`）下的稳态帧率（目标 `>= 30 FPS`）、内存/显存零泄漏、分片流式 WebM 录屏及 3D 百科切换 `p95 <= 300ms`。
- 排查核显下透明罩、剖切面与阴影贴图开销，按需补充画质档位微调并回写 `docs/lessons/pitfalls.md`。

### P5-3. Windows NSIS 纯离线安装包封装与断网实测
- 打包完整离线安装包（含 `Electron` 渲染端、`.NET 10` 自包含 Sidecar、106 项 `.glb` 与 HDRI、离线字体与模板工程，零第三方私有 PLC DLL）。
- 在物理拔网线 / 禁用全部外网网卡的纯净 Windows 10/11 虚拟机中完成安装、启动、全模块冒烟、`.plcproj` 存档/恢复、加密排故考卷解锁与卸载验收。

---

## 3. 客观验收门槛

| 验收项 | 量化门槛 | 校验方式 |
| :--- | :--- | :--- |
| [ ] **西门子 / 三菱虚实闭环** | 博途 `PLCSIM` / `GX Simulator2` 与实体 `S7-1214C / FX` 实机联调通过，通讯 `RTT <= 80ms`，真机模式自动切换无冲突偏移模板并锁定 `1.0x` | 实训室靶机实测 |
| [ ] **低配核显与纯离线合规** | 核显 `1280×720` 稳态 `>= 30 FPS`、百科切换 `p95 <= 300ms`、全程零公网外联放行（离线拦截日志无阻断核心功能） | 拔网线靶机压测 |
| [ ] **NSIS 安装包与全量 CI** | 纯净断网 Windows 虚拟机安装/运行/存档/卸载零报错；`check_docs.py`、`check_ui_deps.py` 与 GitHub Actions CI 全绿 | 虚拟机实测 + 云端 CI |
