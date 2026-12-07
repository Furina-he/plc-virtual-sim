# 已归档阶段工作单：P5 第一版离线安装包发布、远程真机诊断加固与 HIL 测试交接

> 状态：**已完成并归档**（2026-12-07；产出第一版可独立运行的 Windows NSIS 离线安装包与免安装便携 ZIP，并移交持有实体 PLC 硬件的测试方开展真机 HIL 与体验试用；后续按回收反馈按需启动 `P6` 滚动迭代）  
> 关联规格：[PRODUCT.md](../../../PRODUCT.md)、[DESIGN.md](../../../DESIGN.md)、[stack-and-rules.md](../../specs/stack-and-rules.md)、[domain-and-contracts.md](../../specs/domain-and-contracts.md)、[feature-plc-hmi-and-scenes.md](../../specs/feature-plc-hmi-and-scenes.md)、[hil-agent-runbook.md](../../testing/hil-agent-runbook.md)、[pitfalls.md](../../lessons/pitfalls.md)

---

## 1. 阶段目标与不可妥协边界

完成面向外部硬件测试团队的第一版纯离线 Windows 桌面交付物（NSIS 离线安装包 + 免安装便携 ZIP）及 Agent 友好真机联调交接体系，打通云端自动打包、合规审计与打包态无头验证闭环，并完成本机 UI/双主题实机视觉复核后正式收口归档。

---

## 2. 交付任务清单

### P5a. 远程真机排错加固与只读环境探测
- 在 `services/plc-sidecar-dotnet/PlcSidecar.Protocol/SidecarProtocol.cs` 新增 `SidecarDetailFormatter` 与 `SidecarEnvProbe`（只读检测 `PLCSIM Advanced` API 路径、`MX Component v5/v4` 注册表 ProgID、进程提权状态与非 Mock 模式下的本地 `127.0.0.1:102` 状态，零 COM 激活、零外部 IP 连接）；
- 为 `plc-bridge-x64.exe` 与 `plc-bridge-mx86.exe` 增加 `--probe-env` CLI 模式，补全连接/周期/HMI 异常详细 `Detail` 与 stderr 诊断日志，并修复 `PLCSIM Advanced` 非回环 IP 误报 `port_102_occupied` 问题；
- 在 `apps/desktop/electron/main.ts` / `apps/desktop/electron/preload.ts` / `apps/desktop/src/components/workbench/PlcGatewayTab.tsx` 增加 `sidecar:probeEnv` IPC、扩展 `sim:getRuntimeInfo` 字段，并在通讯面板外联区提供一键 **「导出联调日志」**（JSON）。

### P5b. 打包态资源/图标适配、离线打包管线与合规审计
- 修复 `apps/desktop/electron/main.ts` 打包态 `process.resourcesPath/assets` 与 `app-icon.png` 寻址，并在 `--verify-coi` 中增加打包态双 Sidecar 存在性校验；
- 升级 `apps/desktop/electron/app-icon.png`（`512×512`）并生成多尺寸 `apps/desktop/electron/app-icon.ico`；
- 落地 `apps/desktop/electron-builder.yml`、`scripts/package-desktop.mjs`、`scripts/audit-release-bundle.py` 以及云端发布工作流 `.github/workflows/release-package.yml`。

### P5c. 偏 Agent 真机测试运行手册与实机验证收口
- 编写 `docs/testing/hil-agent-runbook.md`（并随包打入 `resources/HIL-AGENT-RUNBOOK.md` 与发行目录），提供 Phase 0 自动化 CLI 预检命令、四路 PLC 驱动（西门子 PLCSIM / 西门子真机 / 三菱 GX Simulator2 含 32 位 MX v4 / 三菱 MC 3E）最小可复制测试程序与 Pass/Fail 断言、10 大故障码排障矩阵及三轨结构化 JSON 回传模板；
- 云端执行 `ci.yml` 与 `release-package.yml` 全绿验收（含打包态 `plc-virtual-sim.exe --verify-coi` 与双 Sidecar `--probe-env --mock` 冒烟），并在本机完成 `1280×720` 亮/暗双主题通讯面板与外联按钮实机截屏读图复核。

---

## 3. 客观验收门槛

| 验收项 | 量化门槛 | 校验方式 |
| :--- | :--- | :--- |
| [x] **文档与 UI 依赖门禁** | `check_docs.py --root . --phase P5 --check-code-refs` 0 FAIL，`check_ui_deps.py --root .` 0 FAIL | 本机 + 云端 CI |
| [x] **核心单测与 Sidecar 协议验证** | `typecheck`、`vitest`、`validate:assets`、`dotnet test`（含 `SidecarEnvProbe` 与 `SidecarDetailFormatter` 单测）全绿 | GitHub Actions `ci.yml` |
| [x] **离线安装包构建、合规审计与打包态自检** | 成功产出 Windows NSIS 安装程序（`*-setup.exe`）与免安装便携包（`*-portable.zip`）及 `SHA256SUMS.txt`；`audit-release-bundle.py` 确认零商业 DLL、PE `x64+x86` 准确、108 项资产完整；打包态 `plc-virtual-sim.exe --verify-coi` 退出码 `0` | GitHub Actions `release-package.yml` |
| [x] **UI 改动双主题实机视觉复核** | 本机 `1280×720` 亮/暗双主题截取工作台「PLC 通讯」外联面板（含「导出联调日志」按钮）与图标，读图确认零遮挡、零裁切、零多余术语 | 本机实机截屏 + 读图 |
| [x] **Agent 友好真机测试交接手册就绪** | `docs/testing/hil-agent-runbook.md` 覆盖 Phase 0 CLI 预检、S1~S4 四路 PLC 剧本、故障码决策表与 JSON 回传模板，并随包分发 | 文档审查 + 打包审计 |
