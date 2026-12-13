# 架构、调研与产品决策记录（ADR）

本目录专门承接**「前期竞品与开源调研结论、为什么这么选型、哪天改了主意、放弃了什么备选方案」**，从而保证根目录 `PRODUCT.md`、`DESIGN.md` 与 `docs/specs/*.md` 永远只写干净的**当前终态**，不堆叠历史修订背景。

## 状态流转规则

每篇 ADR 顶部必须标明当前状态：

- `Draft`：讨论或评审中，尚未获批实施。
- `Accepted`：当前生效的决策，其结论已同步进对应的活规格（`docs/specs/*`）。
- `Superseded by ADR-XXX`：已被后续决策推翻，仅作历史溯源只读保留，**Agent 严禁按已废止 ADR 编写代码**。

## 目录索引

| 编号 | 标题 | 状态 | 日期 |
| :--- | :--- | :---: | :--- |
| [ADR-000](./000-spec-review.md) | 开工前对抗式规格评审报告（12 项缺陷闭环与外部生态核验） | `Accepted` | 2026-11-30 |
| [ADR-001](./001-tech-stack-and-oss-reuse.md) | 商业竞品对标、Web 3D + Electron 技术栈选型与开源底座复用红线 | `Accepted` | 2026-11-30 |
| [ADR-002](./002-plc-bridge-and-dual-track-teaching.md) | 双进程 `.NET Sidecar` 虚实 PLC 桥接与院校教学「外联+内置」双轨策略 | `Accepted` | 2026-11-30 |
| [ADR-003](./003-phasor-dc-mna-circuit-solver.md) | 采用工频复数相量 + DC 叠加 MNA 混合电路求解器替代硬编码回路脚本 | `Accepted` | 2026-11-30 |
| [ADR-004](./004-circuit-pedia-and-runtime-fault-contracts.md) | 统一开路数值语义、百科端子与首批计数，并隔离运行异常标志与题包答案 | `Accepted` | 2026-12-01 |
| [ADR-005](./005-visual-pbr-and-guided-ux-redesign.md) | 3D 工业 PBR 视觉质感重塑与双工作台分级教学指引重构 | `Accepted` | 2026-12-02 |
| [ADR-006](./006-schematic-and-workbench-ux-overhaul.md) | 工业级 GB/T 4728 交互式原理图引擎与工作台交互体验重构 | `Accepted` | 2026-12-04 |
| [ADR-007](./007-ui-architecture-and-interaction-overhaul.md) | 前端成熟组件体系锁定（shadcn/ui Nova）与交互体验重构 | `Accepted` | 2026-12-05 |
| [ADR-008](./008-virtual-family-ui-layout-upgrade.md) | 姊妹仓 `virtual` 同源家族 UI 与教学布局升级（并否决 `ui-vault`） | `Accepted` | 2026-12-05 |
| [ADR-009](./009-free-3d-interaction-and-diegetic-instruments.md) | 高自由度 3D 直接交互内核与深拟真台面 3D 实体仪器体系（R9） | `Accepted` | 2026-12-07 |
| [ADR-010](./010-plc-editor-and-ux-deepening.md) | 内置 LD 编程闭环、全链路 UX 深化、机房稳态 3D 质感与交互手感加固（P7） | `Accepted` | 2026-12-07 |
| [ADR-011](./011-compact-bench-wiring-tia-ladder-and-scene-assets.md) | 基础电工紧凑挂板、电机接线盒与无重叠走线、博途风格梯形图及全量 3D 场景资产重建（P10） | `Accepted` | 2026-12-12 |
