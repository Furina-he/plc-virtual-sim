# 已归档阶段工作单：P4 剩余 14 个自动化场景量产、38 种百科高精模型完备与配套示范工程

> 状态：已完成（已归档）。前置阶段见 [P3 归档](P3-plc-gateway-hmi-and-benchmark-scenes.md)；全局路线图已同步至 `docs/plan/ROADMAP.md`。

## 1. 阶段目标与边界

将系统从 P3 的 6 个标杆自动化场景与 `11/38` 百科模型扩展至完整的 **20 项自动化实训场景（`A-01..A-20`）**、**首批全部 38 种设备认知与拆解高精 `.glb` 模型（`38/38`）**，以及可离线导出给院校机房直接导入使用的 **西门子博途（TIA Portal）/ 三菱 GX Works2 配套模板工程与点位表包**。

- **3D 资产硬红线：** 全部新增百科与场景设备模型一律通过 `assets-pipeline/sources-manifest.json` + `reproduce-assets.ts` 从宽松开源模型（`MIT / CC0 / CC-BY`）或原厂公开免费 STEP CAD 转换并登记于 `THIRD_PARTY_NOTICES.md`，严禁手建或用基础几何体拼装工业设备；百科拆解层级与 `PIVOT__*` 锚点均对应 CAD 真实子部件。
- **合规与测试隔离：** 严禁打包商业 PLC DLL，严禁在单测/CI 中访问局域网真机或激活宿主机 COM 组件；所有 20 项场景回归与资产验证通过 GitHub Actions 云端 CI 闭环。
- **不越界范围：** 实训室实体西门子/三菱真机与原厂仿真器硬件在环实测、`1280×720` 低配核显帧率专项调优及 NSIS 纯离线安装包构建归属 P5。

## 2. 开工读取顺序

1. `AGENTS.md` → `docs/plan/ROADMAP.md` → 本工作单 → `DESIGN.md`。
2. `docs/specs/feature-plc-hmi-and-scenes.md` → `docs/specs/feature-device-pedia.md` → `docs/specs/domain-and-contracts.md` → `docs/lessons/pitfalls.md`。
3. 复用既有 `packages/sim-worker/src/automation/`、`packages/scene-3d/src/viewport/automation-stage.ts`、`packages/training-packs/src/device-pedia-catalog.ts` 与 `assets-pipeline/sources-manifest.json` 增量交付。

## 3. 任务清单

1. **剩余 14 个自动化实训场景逻辑、物理与内置软 PLC 示范程序（`A-01..A-20` 全量 20/20）**
   - 基于 6 类 `BehaviorTrait` 原语实现剩余 14 项场景（`packages/sim-worker/src/automation/scenes-logic-motion.ts` 与 `scenes-process-interlock.ts`）及各自内置 IEC 61131-3（ST）标准示范程序、西门子/三菱仿真与真机双默认 I/O 映射及 `SafetyRuleMonitor` 联锁规则：
     - **逻辑与顺控类：** `A-02` 装配流水线、`A-05` 抢答器、`A-07` 机械手、`A-11` 舞台灯光、`A-12` 音乐喷泉、`A-13` 邮件分拣、`A-17` 电镀槽生产线、`A-18` 自动送料小车、`A-19` 三层电梯（含开门启梯急停与光幕防夹联锁）、`A-20` 自动装箱生产线。
     - **过程控制与 PID 闭环类：** `A-08` 多种液体混合装置、`A-14` 反应釜温压控制（含内置 HMI 温度/压力实时趋势图）、`A-15` 恒压供水（含多泵工变频切换防短路联锁与内置 HMI 水压/频率趋势图）。
     - **机床硬联锁类：** `A-16` 平面磨床控制（含电磁吸盘欠流/未充磁硬联锁告警）。
   - 在启动大厅与工作台开放全部 `A-01..A-20` 入口，新增 15 个现成工业 `.glb` 场景资产（场景库共 25/25）并接入 `automation-stage.ts` 实时渲染。
2. **剩余 `27/38` 种设备百科高精 CAD `.glb` 模型入库（补齐 `38/38`）**
   - 补齐剩余低压电器（`SA` 转换开关、`SQ` 行程开关、`PSU-24V` 导轨电源）、全部 10 种工业传感器、剩余仪器仪表与控制器（万用表、钳形表、转速表、电量表、`S7-1214C`、`FX3U/FX5U`、`7` 寸 HMI）及剩余 7 种执行器（抱闸电机、直流减速电机、步进电机、气缸、电磁换向阀、电磁水阀、数码管/报警器）的现成 CAD / 开源 `.glb` 资产，并升级管线支持嵌套变换烘焙、显存纹理裁剪与真实三角面轴向拆分。
   - 全部登记至 `assets-pipeline/sources-manifest.json`（70 项可复现来源）、`assets-pipeline/asset-manifest.json`（106 项生产 `.glb`）与 `THIRD_PARTY_NOTICES.md`，`INSTALLED_PEDIA_ASSET_IDS` 覆盖 `38/38`。
3. **西门子博途（TIA Portal）与三菱 GX Works2 配套模板工程包**
   - 在 `packages/training-packs/src/plc-templates.ts` 实现与场景 `SceneSignalPort[]` 与 HMI 绑定严格同源的离线模板导出器：覆盖全部 `A-01..A-20` 的西门子 `.scl` + TIA 变量表 CSV + 博途 `Process image = None` / `PUT/GET` 配置清单，以及三菱 `.st` + GX Works2/3 纯八进制软元件注释 CSV + `MX Component` / `SLMP` 配置清单。
   - 在工作台通讯中心（`PlcGatewayTab.tsx`）与自由 I/O 映射台（`IoMappingModal.tsx`）提供一键导出入口。

## 4. 客观验收门槛（Acceptance Gates）

- [x] **20 项自动化场景全自动工艺循环与安全告警回归（`feature-plc-hmi-and-scenes.md` AC-3）：** 无头测试遍历加载 `A-01..A-20` 全部 20 个场景并运行内置软 PLC 示范程序，均在规定步数内完成 `>= 1` 个完整工艺循环且 `SafetyRuleMonitor` 零告警；代表性违规激励（`A-16` 欠磁启磨、`A-19` 开门启梯与光幕防夹、`A-07` 下潜横移、`A-05` 提前抢答、`A-15` 工变频短路、`A-14` 低液位干烧、`A-08` 空罐搅拌、`A-12` 缺水干泵）均精准触发对应安全告警。
- [x] **38 种百科模型全量入库与真实拆解校验（`feature-device-pedia.md` AC-1 ~ AC-3）：** `INSTALLED_PEDIA_ASSET_IDS` 覆盖 `38/38`，全部 106 项生产模型通过 `pnpm validate:assets`（单高模 `<= 15,000 tris`、运行态 `<= 3,500 tris`、最重实验室 `<= 200,000 tris`、整库显存 `<= 350 MiB`）；Electron `verify:coi` 真实点击切换首帧 p95 `<= 300ms`。
- [x] **配套模板导出与跨品牌地址一致性：** 20 项场景 × 双品牌（西门子/三菱）× 双环境（仿真/真机）导出的 Tag / 软元件注释 CSV 全部通过 `address-parser.ts` 零错误、零重复冲突、真机零板载覆盖风险校验，且与 `SceneSignalPort` 严格同源。
- [x] **资产可复现性、文档治理与云端 CI 全绿：** 全部新增资产登记于 `sources-manifest.json`、`asset-manifest.json` 与 `THIRD_PARTY_NOTICES.md`；`python scripts/check_docs.py --root . --phase P4 --check-code-refs` 为 `0 FAIL`；GitHub Actions 云端全部 CI 作业全绿。
