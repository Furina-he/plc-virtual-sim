# 当前阶段工作单：P5 实训室真机靶机联调、低配核显调优与离线安装包交付

> 状态：**待启动**（`R7` 已验收并归档至 [R7-virtual-family-ui-layout-upgrade.md](archive/R7-virtual-family-ui-layout-upgrade.md)；本阶段将在用户确认实训室真机环境就绪后启动）  
> 关联规格：[PRODUCT.md](../../PRODUCT.md)、[stack-and-rules.md](../specs/stack-and-rules.md)、[feature-plc-hmi-and-scenes.md](../specs/feature-plc-hmi-and-scenes.md)、[pitfalls.md](../lessons/pitfalls.md)

---

## 1. 阶段目标（待用户启动后细化执行）

1. **西门子 / 三菱虚实联调真机验收：** 在 Windows 实训室靶机上验证博途 TIA Portal（`PLCSIM` / `S7-1200` 实体 PLC）与三菱 GX Works2（`GX Simulator2` / `FX3U` / `FX5U` 实体 PLC，经独立 `x86 STA` 子进程调用宿主机 `MX Component`）的 `20 ms` 双向同步与真机防清零偏移模板。
2. **低配核显 `1280×720` 性能打磨：** 在无独立显卡的院校机房 PC 上压测 3D 柜面、20 项自动化工艺岛台与 38 种 3D 百科切换帧率，确保长时运行显存稳定且 `★(1)` 流式录屏流畅。
3. **纯离线 Windows 安装包交付：** 完成 `electron-builder` NSIS 纯离线安装包封装与内网无公网环境洁净安装验证（严禁打包西门子/三菱商业私有 DLL）。

---

## 2. 客观验收门槛（待启动）

| 验收项 | 量化门槛 | 校验方式 |
| :--- | :--- | :--- |
| [ ] **西门子博途 / 实体 S7 联调闭环** | 至少 3 个典型自动化场景（含 `A-09` 含 HMI 场景）与博途 PLCSIM 及实体 S7-1200 完成输入/输出双向同步与断线冻结保护 | 实训室靶机实测 |
| [ ] **三菱 GX Works2 / 实体 FX 联调闭环** | 经独立 `x86 STA` Sidecar 与 GX Simulator2 及实体 FX PLC 完成八进制 `X/Y` 与真机偏移模板双向同步 | 实训室靶机实测 |
| [ ] **核显性能与离线安装包验收** | 低配核显机房 `1280×720` 稳定流畅；纯离线 NSIS 安装包在断网 Windows 10/11 环境一次安装运行，全量云端 CI 保持全绿 | 靶机实测 + CI |
