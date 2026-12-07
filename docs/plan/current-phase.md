# 当前阶段工作单：P6 外部真机 HIL 反馈按需待命（P7 已归档）

> 状态：**按需待命**（`P0..P5 / R1..R9 / P7` 均已完成并归档；当前无未收口开发任务）  
> 关联手册：[ROADMAP.md](./ROADMAP.md)、[hil-agent-runbook.md](../testing/hil-agent-runbook.md)、[pitfalls.md](../lessons/pitfalls.md)

---

## 1. 待命触发条件

1. **外部真机 HIL / 机房核显实测回传（`P6`）：** 收到外部测试方按 `docs/testing/hil-agent-runbook.md` 回传的 `hilResults`、`uxAndVisualIssues`、`featureRequests` 或 Intel UHD 核显机房帧率实测结果时，就地展开定向修复与滚动发版（`release-package.yml`）。
2. **新版本发布打包：** 需基于含 `P7` 全量能力的主干产出新版 Windows NSIS 离线安装包与便携 ZIP 时，经 GitHub Actions `release-package.yml` 构建与合规审计。
3. **后续规划候选（待用户确认后立项）：**
   - `A-09 / A-10 / A-14 / A-15` 含模拟量换算与 HMI 变量的梯形图二期编程开放（见 `docs/specs/feature-plc-editor.md`）。

---

## 2. 活跃门禁约束

- 严禁未经用户确认擅自开启下一大阶段或改动 `PRODUCT.md` / `stack-and-rules.md` 顶层边界。
- 收到新需求或反馈并确认范围后，原地重写本文件为正式阶段工作单，继续执行 `check_docs.py --root . --check-code-refs`、`check_ui_deps.py --root .` 与云端 `ci.yml`。
