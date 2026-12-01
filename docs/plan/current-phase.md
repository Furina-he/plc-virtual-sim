# 当前阶段工作单：P2 工频 MNA 电路引擎、高精 3D 资产与元器件拆解及 8 项电工实训

> 本阶段验收确认后，重命名归档至 `docs/plan/archive/P2-circuit-engine-pedia-and-electrical-labs.md`，同步更新 `docs/plan/ROADMAP.md`，再将 `P3` 阶段任务单写入本文件。体量较大时可按需拆分为 `P2a`（无头电路与排故引擎 + `E-01..E-08` 黄金单测）与 `P2b`（高精 3D 资产替换 + 三维布线/工具/万用表/拆解百科交互）分批验收。

## 1. 阶段目标

完成本平台电工实训与三维装备的核心闭环：实现双通道工频相量 + DC 直流 `100Hz` MNA 电路求解器与 `E-01..E-08` 黄金回路物理涌现；建立严格遵守“现成资产优先”红线的工业 `.glb` 资产入库管线，替换 P1 临时占位工作台与测试断路器夹具并接入 `PMREM` PBR 环境反射与实时阴影；完整落地 `3.2.1 ▲` 3D 元器件拆解学习模块、导轨吸附装配、`★(4)` 工具辅材交互、三维走槽布线、虚拟万用表/钳形表/转速表（`▲5`）及加密故障排查闭环（`▲8`），所有新增前端面板严格遵循已固化的 `DESIGN.md` 设计系统。

## 2. 任务清单

1. **双通道工频相量 + DC MNA 求解器与 `SimWorker` 集成（关联 `docs/specs/feature-circuit-and-faults.md` F-301 ~ F-303）**
   - 在 `packages/circuit-solver` 实现 `380V / 220V 50Hz` 复数相量 MNA 与 DC 直流叠加求解器（支撑 `E-08` 变压器 `TC` + 整流桥 `VC` 直流能耗制动），具备奇异矩阵微导纳防崩溃、继电器/时间继电器/热过载继电器反时限状态机、`<= 8` 迭代收敛与振荡熔断保护。
   - 实现相间直接短路 1 步跳闸（`short_circuit_trip` + `QF` 脱扣）及主回路缺相电机堵转过热物理涌现；实现通用变频器参数响应模型（`P79`、`P4/P5/P6`、`P7` 加减速斜率）。
   - 接入 `100Hz` `packages/sim-worker`，并编写 `E-01..E-08` 8 项标准图纸黄金单测及 `150` 节点 / `40` 触点防奇异、防振荡性能压测（`<= 1.0ms/step`）。
2. **现成高精 3D 工业资产管线、工作台升级与 `3.2.1 ▲` 元器件拆解百科（关联 `docs/specs/feature-device-pedia.md`、`docs/specs/stack-and-rules.md` 3D 资产红线）**
   - 扩展 `assets-pipeline`：建立现成开源 `.glb` / 原厂免费 `STEP/glTF` 模型减面压缩（Meshopt）与 `TERM__*` / `MOUNT__DIN35` / `PIVOT__*` / `PART__L*` / `EMIT__*` 语义锚点补挂管线，所有外部模型许可证与来源登记于 `THIRD_PARTY_NOTICES.md`（严禁手搓方块冒充工业元器件）。
   - 升级 `packages/scene-3d` 实训台与渲染质感：替换 P1 临时占位工作台与 4 面测试夹具，接入真实工业配电实训台/控制柜资产、离线 `PMREM` 环境光反射、金属/漆面 PBR 材质与实时阴影。
   - 落地 `3.2.1 ▲` 3D 元器件拆解认知模块：建立四大类 `>= 36` 种元器件结构化注册表（结构描述、`>= 4` 项铭牌参数、应用范围、国标符号），支持 `360°` 轨道检视、外壳透视、`0%..100%` 轴向爆炸拆解、端子引脚标注与通电动作微动画预览。
3. **导轨装配、`★(4)` 电工工具辅材交互与三维走槽布线（关联 `docs/specs/feature-workbench-and-tools.md` F-202 ~ F-203、`feature-circuit-and-faults.md`）**
   - 实现 `35mm DIN` 导轨 `5mm` 步进吸附装配与元器件拆装；接入左下角工具栏中 `★(4)` 绝缘螺丝刀、斜口剪线钳、低压验电笔、剥线钳、冷压端头/号码管及 `规范施工档 / 高效联调档` 真实物理交互。
   - 实现三维控制柜走槽布线：按国标相色（L1 黄/L2 绿/L3 红/N 淡蓝/PE 黄绿）沿线槽生成光滑三维导线，强制执行单端子最多压接 `2` 根导线与带电改线安全拦截；接入键盘焦点环 `Enter` 成线闭环。
4. **虚拟仪表检测（`▲5`）、隐蔽故障排查闭环（`▲8`）与 `DESIGN.md` 一致性（关联 `docs/specs/feature-circuit-and-faults.md` F-304 ~ F-305、`DESIGN.md`）**
   - 激活工作台浮动抽屉中的数字万用表（`V~ / V⎓ / Ω / 通断` 真实测点读数及电阻档带电测高压 `ERR: LIVE CIRCUIT` 烧表保护）、数字钳形电流表与光电转速表。
   - 实现 5 类隐蔽故障注入修饰器（`OPEN_CIRCUIT`、`LOOSE_TERMINAL`、`CONTACT_WELDED`、`COIL_BURNED`、`PARAM_MISCONFIG`）、教师 `PBKDF2-SHA256 + AES-256-GCM` 加密考核题包导出与排故工单自动判分闭环。
   - 同步核对所有新增 UI 遵循 `DESIGN.md` Token 与 `1280×720` 零溢出护栏。

## 3. 客观验收门槛（Acceptance Gates）

- [ ] **8 项标准图纸黄金单测与性能防线通过（`feature-circuit-and-faults.md` AC-1 ~ AC-4）：** `E-01..E-08` 节点电压误差 `<= 1.0V`、转向与能耗制动时间达标；`150` 节点 / `40` 触点规模下单步 `<= 1.0ms` 且连续 `10,000` 步零 `NaN` / `Infinity`；`E-05` 漏互锁 1 步短路跳闸、缺相堵转过载脱扣与变频器 `P79/P4/P5/P7` 调速斜率误差 `<= 2%`。
- [ ] **万用表分段排故与加密题包闭环通过（`feature-circuit-and-faults.md` AC-5）：** `E-01` 注入 `OPEN_CIRCUIT` 后万用表 `V~` 档准确测出 `220V -> 0V` 阶跃，电阻档带电触碰准确触发 `ERR: LIVE CIRCUIT`，修复提交判分 `100` 分且加密故障块不可明文读取。
- [ ] **3D 元器件拆解百科与高精 `.glb` 资产校验通过（`feature-device-pedia.md` AC-1 ~ AC-4）：** 四大家族注册表 `>= 36` 种元数据完整；所有入库实训台与工业元器件 `.glb` 经 `pnpm validate:assets` 校验通过（柜内 `<= 3,500` 面、百科 `<= 15,000` 面、锚点齐全）且第三方来源均登记于 `THIRD_PARTY_NOTICES.md`。
- [ ] **文档门禁与 GitHub 云端 CI 全绿：** 本机 `python scripts/check_docs.py --root . --phase P2 --check-code-refs` 输出 `0 FAIL`；GitHub Actions 云端运行 `docs-gate`、`typecheck`、`vitest`、`validate:assets`、`verify:coi` 与 `dotnet test` 全部退出码 `0`。
