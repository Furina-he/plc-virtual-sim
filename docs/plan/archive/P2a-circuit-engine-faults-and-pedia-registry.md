# 当前阶段工作单：P2a 工频 MNA 电路与排故核心引擎、38 种百科注册表与 8 项电工黄金验收

> 本阶段验收确认后，重命名归档至 `docs/plan/archive/P2a-circuit-engine-faults-and-pedia-registry.md`，同步更新 `docs/plan/ROADMAP.md`，再将 `P2b`（现成高精 3D 工业资产入库管线、离线 `PMREM`+阴影实训台升级与 3D 拆解/布线/工具/万用表/排故前端工作台闭环）工作单写入本文件。

## 1. 阶段目标

完成电工实训与三维装备全部无头物理引擎、领域契约与结构化课程注册表：统一源码与活规格中的故障枚举与国标线色契约；严格按 `ADR-003` 实现双通道（50Hz 三相复数相量 + DC 直流叠加）`100Hz` MNA 求解器及 `E-01..E-08` 标准回路物理涌现；完整落地变频器/时间继电器/热继电器参数模型、虚拟万用表/钳形表/转速表（`▲5`）、5 类隐蔽故障修饰器、`PBKDF2-SHA256 + AES-256-GCM` 考核题包加解密与排故工单判分（`▲8`）；补齐导轨 `5mm` 吸附防撞、线槽 A* 走线与 `★(4)` 工具规范/高效双档状态引擎；并建立四大家族 `12 / 10 / 8 / 8` 首批共 `38` 种元器件完整百科结构化注册表（`3.2.1 ▲` AC-1），与引擎/标准实训端子契约精确对齐，全量接入 `SimWorker` 并通过 GitHub Actions 云端 CI 验收。

## 2. 任务清单

1. **核心契约同步与施工/导轨/走槽规则引擎（关联 `docs/specs/domain-and-contracts.md`、`feature-workbench-and-tools.md` F-202 ~ F-203、`feature-circuit-and-faults.md` F-301）**
   - 在 `packages/core/src/model/index.ts` 对齐 `FaultDecoratorKindSchema`（`OPEN_CIRCUIT`、`LOOSE_TERMINAL`、`CONTACT_WELDED`、`COIL_BURNED`、`PARAM_MISCONFIG` 及参数覆写字段）与国标 `WireColorSchema`（含 `CTRL_RED`、`DC_WHITE`）。
   - 实现 `PBKDF2-SHA256 + AES-256-GCM` 考核故障包纯 WebCrypto 加解密（`packages/core/src/model/fault-crypto.ts`）。
   - 实现单端子最多 `2` 根导线限制、带电改线安全拦截（`live_wiring_forbidden`）、已接线拆卸保护（`component_has_active_wires`）、国标线径载流表、`35mm DIN` 导轨 `5mm` 步进吸附防重叠检测与背板线槽 A* 寻路器。
2. **双通道 50Hz 相量 + DC MNA 求解器与器件物理模型（关联 `docs/specs/feature-circuit-and-faults.md` F-302 ~ F-303、`docs/adr/003-phasor-dc-mna-circuit-solver.md`）**
   - 在 `packages/circuit-solver` 实现稀疏高效 `50Hz` 复数相量 MNA 与 `DC` 直流叠加 MNA 求解器（断开元件/故障开路支路统一 `0 S`，仅保留全局 $G_{min} = 10^{-12}\ \text{S}$ 孤岛防奇异与诺顿电源内阻），严守 `ADR-003` 单步线性求解与接触器/继电器 `15..20ms` 机械行程迟滞状态机（禁止单步触点翻转死循环；纯代数非线性整流桥耦合采用 `<= 8` 次有界定点收敛）。
   - 实现三相六柱异步电动机（支持 `Y / DELTA / NONE` 连片、对称分量正负序转矩、缺相堵转过热与 `E-08` 直流能耗制动）、`QF` 1 步短路脱扣（`short_circuit_trip`）、时间继电器 `KT`（通/断电延时）、热过载继电器 `FR`（反时限 + 手/自动复位 + `TEST/RESET`）与通用变频器 `VFD`（`P1/P2/P4/P5/P6/P7/P8/P79`）。
   - 提供 `E-01..E-08` 标准配电网表模板与 `>= 150` 节点、`14` 个真实继电器 / `56` 个实接触点的防奇异、防振荡性能压测，计时与有限值检查口径遵循 AC-2。
3. **虚拟仪表检测（`▲5`）、5 类隐蔽故障与排故工单判分（关联 `docs/specs/feature-circuit-and-faults.md` F-304 ~ F-305）**
   - 实现数字万用表（`OFF / V~ / V⎓ / Ω / 通断` 真实戴维南等效电阻测量及有效压差 `> 30V` 触发 `live_resistance_measure` / `ERR: LIVE CIRCUIT` 烧表保护与保险丝复位）、数字钳形电流表与光电转速表。
   - 实现 5 类非侵入式 `FaultDecorator` 注入与《排故工单》自动判分引擎（定位命中率 - 错误/重复诊断及误换正常件扣分 - 带电违规扣分）；安全违规由 `SimKernel` 记录，修复重测由内核电路状态派生，不接受 UI 自报健康标记或违规次数。
4. **`SimWorker` 100Hz 集成与首批 38 种元器件百科结构化注册表（关联 `docs/specs/feature-device-pedia.md` F-101、`packages/sim-worker`）**
   - 将电路求解、带电安全互锁、`★(4)` 规范施工档虚接判定（`loose_terminal_unfastened`）与在线仪表读取接入 `packages/sim-worker` `SimKernel`，向 `1024B SeqLock UPI` 同步实时 `solverTimeUs` 与运行异常标志位（不因注入故障或题包答案是否存在而置位）。
   - 在 `packages/training-packs` 建立四大家族 `12 / 10 / 8 / 8` 共 `38` 种工业元器件结构化注册表（每项含 `structureDesc`、`>= 4` 项 `specsTable`、`applicationScope`、国标文字符号、`TERM__<id>` 定义与 `supportsExplosion: true` 元器件 `>= 3` 级 `PART__L*` 爆炸层描述符）；通过 `apps/desktop/src/pedia-engine-terminals.test.ts` 校验默认器件端子精确集合（熔断器取 `1P / 3P` 并集）及 `E-01..E-08` 对应百科端子覆盖。

## 3. 客观验收门槛（Acceptance Gates）

- [x] **8 项标准图纸黄金单测与可复验性能防线通过（`feature-circuit-and-faults.md` AC-1 ~ AC-4）：** `E-01..E-08` 节点电压误差 `<= 1.0V`、转向符号及能耗制动停转时间（`<= 1.5s` 且显著快于 `E-02`）达标；`>= 150` 节点、`14` 个真实继电器的 `56` 个全部实接触点（含隔离 `TC` 次级、真实 `XT` 悬空岛、短路环路与自断振荡拓扑），预热后连续 `10,000` 步每步全节点 AC/DC 电压零 `NaN` / `Infinity`，且 `solverTimeUs` 平均值换算后 `<= 1.0ms`，不以 Vitest 断言/共享运行器调度的整段测试墙钟耗时计量，也不声称硬实时最大延迟已验证；`E-05` 漏互锁 1 步短路跳闸、缺相堵转过载脱扣及变频器 `P79/P4/P5/P7` 调速斜率误差 `<= 2%`。
- [x] **万用表分段排故、可信判分、工具安全互锁与加密题包闭环通过（`feature-circuit-and-faults.md` AC-5、`feature-workbench-and-tools.md` AC-2 & AC-4）：** `E-01` 注入 `OPEN_CIRCUIT` 后万用表 `V~` 档准确测出 `220V -> 0V` 阶跃，电阻档带电触碰触发 `ERR: LIVE CIRCUIT`（`live_resistance_measure`），修复提交判分 `100` 分且加密故障块不可明文读取；错误/重复诊断有扣分，运行期安全违规与修复重测结果由内核提供，UI 自报数据不能绕过判分；规范施工档未紧固在实际压降下触发 `loose_terminal_unfastened`，待机无告警仍不得判为已修复，螺丝刀紧固后吸合并重新测量才可通过；带电剪线、连片变更与元件拆卸返回 `live_wiring_forbidden` 且网表不变；单端子超 2 线拦截。
- [x] **首批 38 种元器件百科结构化目录与端子契约通过（`feature-device-pedia.md` AC-1）：** 四大家族精确为 `12 / 10 / 8 / 8` 共 `38` 种元数据，全部具备非空 `structureDesc`、`>= 4` 项 `specsTable`、`applicationScope`、国标符号，所有 `supportsExplosion: true` 元器件声明 `>= 3` 个 `PART__L*` 拆解层级；默认引擎器件端子与百科精确集合一致（熔断器取 `1P / 3P` 并集），`E-01..E-08` 对应百科端子均有同名 `TERM__<id>` 定义。
- [x] **文档门禁与 GitHub 云端 CI 全绿：** 本机 `python scripts/check_docs.py --root . --phase P2a --check-code-refs` 输出 `0 FAIL`；GitHub Actions 云端运行 `docs-gate`、`typecheck`、`vitest`、`validate:assets`、`verify:coi` 与 `dotnet test` 全部退出码 `0`。
