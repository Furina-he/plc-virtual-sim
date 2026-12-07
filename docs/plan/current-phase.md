# 当前阶段工作单：P6 外部真机 HIL 实测与体验/功能反馈滚动迭代（按需待命）

> 状态：**按需待命**（`P5` 第一版离线安装包、合规审计与 Agent 真机交接包已归档至 `docs/plan/archive/P5-v1-offline-release-and-hil-handoff.md`；当前等待外部硬件测试方回传结果，若无问题反馈则维持第一版交付态，无需主动改动）  
> 关联规格：[PRODUCT.md](../../PRODUCT.md)、[DESIGN.md](../../DESIGN.md)、[stack-and-rules.md](../specs/stack-and-rules.md)、[feature-plc-hmi-and-scenes.md](../specs/feature-plc-hmi-and-scenes.md)、[hil-agent-runbook.md](../testing/hil-agent-runbook.md)、[pitfalls.md](../lessons/pitfalls.md)

---

## 1. 触发条件与处理流程

当外部硬件测试方或试用人员回传 `docs/testing/hil-agent-runbook.md` 第 6 节格式的结构化报告（或 `plc-hil-diagnostic-*.json` / 截图录屏）时，按三轨分拣并就地展开定向迭代：

1. **真机 HIL 通讯缺陷（`hilResults` 中 `FAIL` 项）：** 结合 `plcBridge.diagnosticCode/Detail` 与 `sidecarLogs` 定位 `services/plc-sidecar-dotnet/` 或 `packages/sim-worker/src/plc-bridge-session.ts` 根因，补充内存态单测回归，云端重新出包供复测。
2. **UI / 3D 交互体验问题（`uxAndVisualIssues`）：** 严格遵循 `DESIGN.md` 与 `ADR-007 / 008 / 009` 进行定向精修，改动后在本机 `1280×720`（亮/暗双主题）实机截屏读图复核。
3. **新增或调整的功能需求（`featureRequests`）：** 先与用户核对是否符合 `PRODUCT.md` 顶层边界与 `Non-Goals`，确认后原地同步受影响的活规格再编码实现。

---

## 2. 迭代发版验收门槛（仅在启动某轮反馈修复时启用）

| 验收项 | 量化门槛 | 校验方式 |
| :--- | :--- | :--- |
| [ ] **反馈缺陷单测回归** | 新增/修复逻辑具备针对性单元测试（严禁直连真实 PLC 硬件），`ci.yml` 全绿 | GitHub Actions `ci.yml` |
| [ ] **UI / 3D 改动视觉复核** | 若涉及前端/3D 改动，完成本机 `1280×720` 亮/暗双主题实机截屏读图确认 | 本机实机截屏 + 读图 |
| [ ] **新版本离线包出包审计** | 触发 `gh workflow run release-package.yml -f release_label=<tag>` 产出新包，合规审计与打包态 `--verify-coi` 退出码 `0` | GitHub Actions `release-package.yml` |
| [ ] **文档与依赖守卫零报错** | `check_docs.py --root . --check-code-refs` 与 `check_ui_deps.py --root .` 均为 `0 FAIL` | 本机 + 云端 CI |
