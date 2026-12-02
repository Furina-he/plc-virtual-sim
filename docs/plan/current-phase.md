# 当前阶段工作单：P4 剩余 14 个自动化场景量产、38 种百科高精模型完备与配套示范工程

> 状态：待开始（已就绪）。前置阶段 P3 已完成，工作单见 [P3 归档](archive/P3-plc-gateway-hmi-and-benchmark-scenes.md)。本阶段体量较大，执行时可按需拆分为 `P4a`（剩余 14 个自动化场景与现成场景资产）与 `P4b`（剩余 27/38 种百科高精 CAD 模型与博途/GX Works2 示范模板包）；验收确认后归档至 `docs/plan/archive/P4-full-scenes-pedia-and-templates.md`。

## 1. 阶段目标与边界

将系统从 P3 的 6 个标杆自动化场景与 `11/38` 百科模型扩展至完整的 **20 项自动化实训场景（`A-01..A-20`）**、**首批全部 38 种设备认知与拆解高精 `.glb` 模型（`38/38`）**，以及可离线导出给院校机房直接导入使用的 **西门子博途（TIA Portal）/ 三菱 GX Works2 配套模板工程与点位表包**。

- **3D 资产硬红线：** 全部新增百科与场景设备模型一律通过 `assets-pipeline/sources-manifest.json` + `reproduce-assets.ts` 从宽松开源模型（`MIT / CC0 / CC-BY`）或原厂公开免费 STEP CAD 转换并登记于 `THIRD_PARTY_NOTICES.md`，严禁手建或用基础几何体拼装工业设备；百科拆解层级与 `PIVOT__*` 锚点须如实对应 CAD 真实子部件。
- **合规与测试隔离：** 严禁打包商业 PLC DLL，严禁在单测/CI 中访问局域网真机或激活宿主机 COM 组件；所有 20 项场景回归与资产验证继续走 GitHub Actions 云端 CI。
- **不越界范围：** 实训室实体西门子/三菱真机与原厂仿真器硬件在环实测、`1280×720` 低配核显帧率专项调优及 NSIS 纯离线安装包构建归属 P5。

## 2. 开工读取顺序

1. `AGENTS.md` → `docs/plan/ROADMAP.md` → 本工作单 → `DESIGN.md`。
2. `docs/specs/feature-plc-hmi-and-scenes.md` → `docs/specs/feature-device-pedia.md` → `docs/specs/domain-and-contracts.md` → `docs/lessons/pitfalls.md`。
3. 先核对现有 `packages/sim-worker/src/automation/`、`packages/scene-3d/src/viewport/automation-stage.ts`、`packages/training-packs/src/device-pedia-catalog.ts` 与 `assets-pipeline/sources-manifest.json`，复用既有 `BehaviorTrait` 原语与可复现资产管线。

## 3. 任务清单

1. **剩余 14 个自动化实训场景逻辑、物理与内置软 PLC 示范程序（`A-01..A-20` 全量 20/20）**
   - 基于 6 类 `BehaviorTrait` 原语补充实现剩余 14 项场景及各自内置 IEC 61131-3（ST）标准示范程序、西门子/三菱仿真与真机双默认 I/O 映射及 `SafetyRuleMonitor` 联锁规则：
     - **逻辑与顺控类：** `A-02` 装配流水线、`A-05` 抢答器、`A-07` 机械手、`A-11` 舞台灯光、`A-12` 音乐喷泉、`A-13` 邮件分拣、`A-17` 电镀槽生产线、`A-18` 自动送料小车、`A-19` 三层电梯、`A-20` 自动装箱生产线。
     - **过程控制与 PID 闭环类：** `A-08` 多种液体混合装置、`A-14` 反应釜温压控制（含内置 HMI 趋势图）、`A-15` 恒压供水（含多泵工变频切换与内置 HMI）。
     - **机床硬联锁类：** `A-16` 平面磨床控制（含电磁吸盘欠流/未充磁硬联锁告警）。
   - 在启动大厅与工作台开放全部 `A-01..A-20` 入口，为新增场景补齐现成工业 `.glb` 场景资产并接入 `automation-stage.ts` 实时渲染。
2. **剩余 `27/38` 种设备百科高精 CAD `.glb` 模型入库（补齐 `38/38`）**
   - 补齐剩余低压电器（`SA` 旋钮开关、`SQ` 行程开关、`PSU-24V` 导轨电源）、全部 10 种工业传感器、剩余仪器仪表与控制器（万用表、钳形表、转速表、电量表、`S7-1214C`、`FX3U/FX5U`、`7` 寸 HMI）及剩余 7 种执行器（抱闸电机、直流减速电机、步进电机、气缸、电磁换向阀、电磁水阀、数码管/报警器）的现成 CAD / 开源 `.glb` 资产。
   - 全部登记至 `assets-pipeline/sources-manifest.json`、`assets-pipeline/asset-manifest.json` 与 `THIRD_PARTY_NOTICES.md`，并更新 `packages/training-packs/src/device-pedia-catalog.ts` 的 `INSTALLED_PEDIA_ASSET_IDS` 至 `38/38`。
3. **西门子博途（TIA Portal）与三菱 GX Works2 配套模板工程包**
   - 在 `packages/training-packs/` 生成可离线导出的标准配套教学模板资源：覆盖全部 `A-01..A-20` 的西门子 `SCL` 示范源码、Tag 符号表 CSV、博途 `S7-1200/1500` DI `Process image = None` 与 `PUT/GET` 核查指引，以及三菱 `FX3U/FX5U` ST 示范源码与八进制软元件注释 CSV。
   - 在工作台通讯中心 / I/O 映射面板提供一键导出当前场景对应品牌模板源码与点位表。

## 4. 客观验收门槛（Acceptance Gates）

- [ ] **20 项自动化场景全自动工艺循环与安全告警回归（`feature-plc-hmi-and-scenes.md` AC-3）：** 无头测试遍历加载 `A-01..A-20` 全部 20 个场景并运行内置软 PLC 示范程序，均在规定步数内完成 `>= 1` 个完整工艺循环且 `SafetyRuleMonitor` 零告警；代表性违规激励（如 `A-16` 欠磁启磨、`A-19` 开门启梯、`A-07` 越限撞击、`A-05` 提前抢答）均能精准触发对应安全告警。
- [ ] **38 种百科模型全量入库与真实拆解校验（`feature-device-pedia.md` AC-1 ~ AC-3）：** `INSTALLED_PEDIA_ASSET_IDS` 覆盖 `38/38`，全部模型通过 `pnpm validate:assets`（单高模 `<= 15,000 tris`、运行态 `<= 3,500 tris`、`supportsExplosion: true` 具备 `>= 3` 个非空 `PART__L*`、动作 `PIVOT__*` 挂接正确且非空）；Electron `verify:coi` 真实点击切换首帧 p95 `<= 300ms`。
- [ ] **配套模板导出与跨品牌地址一致性：** 20 项场景导出的西门子 Tag CSV 与三菱注释 CSV 全部通过 `address-parser.ts` 零错误校验（含仿真/真机双模板），且与对应场景 `SceneSignalPort` 定义严格同源。
- [ ] **资产可复现性、文档治理与云端 CI 全绿：** 全部新增资产登记于 `sources-manifest.json`、`asset-manifest.json` 与 `THIRD_PARTY_NOTICES.md`，整库显存估算 `<= 350 MiB`；`python scripts/check_docs.py --root . --phase P4 --check-code-refs` 为 `0 FAIL`；GitHub Actions 云端全部 CI 作业全绿。
