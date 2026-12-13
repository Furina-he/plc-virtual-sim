# P10 紧凑电工挂板、电机开盖与无重叠走线、博途梯形图与全量 3D 场景重建

> **已完成，交付版本 `v0.1.5`**。P10a–d 为首轮实现，P10e 为审查整改与复验。架构决策见 [ADR-011](../../adr/011-compact-bench-wiring-tia-ladder-and-scene-assets.md)。
> 关联规格见 [ROADMAP.md](../ROADMAP.md)、[DESIGN.md](../../../DESIGN.md)、[stack-and-rules.md](../../specs/stack-and-rules.md)、[domain-and-contracts.md](../../specs/domain-and-contracts.md)、[feature-workbench-and-tools.md](../../specs/feature-workbench-and-tools.md)、[feature-circuit-and-faults.md](../../specs/feature-circuit-and-faults.md)、[feature-plc-hmi-and-scenes.md](../../specs/feature-plc-hmi-and-scenes.md)、[feature-plc-editor.md](../../specs/feature-plc-editor.md)。

---

## 1. 实施与复验清单

### P10a · 高危 3D 驱动/朝向 Bug 与无重叠走线内核
- [x] **10a-1 · `A-11` 舞台灯光全链路 3D 驱动与桁架修复（Bug 根治）：**
  - 按多候选优选替换平躺解体的 `gantry-frame.glb` 为标准铝合金门式舞台桁架 + 深色哑光演艺舞台底台；
  - 在 `packages/scene-3d/src/viewport/automation-stage.ts` 补齐 8 路对应 `spot_1..spot_8` 的实体舞台灯具（横梁射灯 + 追光摇头灯），保存每盏灯镜片/LED 网格并克隆独立材质实时绑定对应 `DO`，移除错位悬空的 8 颗小球；
  - 修正 `palette` 颜色与 `packages/sim-worker/src/automation/scenes-logic-motion.ts` 端口名 6 处错配；新增兼容亮/暗双主题的半透明聚光灯锥与台面落斑（禁用亮底洗白的纯 `AdditiveBlending`）；修正 3D 现场按钮标注并补全 `sel_mode_chase`（对称追逐）与 `sel_mode_strobe`（交替频闪）独立按钮。
- [x] **10a-2 · `A-19` 三层电梯轿厢倒置与井道重建：**
  - 修正 `assets-pipeline/scripts/process-assets.ts` 中 `elevator-cabin.glb` 缺失的 Z-up→Y-up 90° 旋转（解决轿厢面朝下趴倒穿模）；
  - 按多候选优选替换建筑脚手架 `shaft-structure.glb` 为透明工业电梯井道（内径严格大于轿厢，零穿模），并驱动轿门真实开合动画而非孤立浮空蓝球。
- [x] **10a-3 · 修复走线 `measureVerticalCorridor` 缺 Z 轴过滤 Bug：**
  - 在 `packages/core/src/model/electrical-rules.ts` 过滤 `box.minZ > layout.ductZ + 0.08` 的非背板障碍（彻底消除台面电机把背板下排中间竖通道误判堵死导致绕行 `1.5m` 至外墙的问题）；
  - 在 `computeInterDeviceRiserXs` 增加器件群紧左右外侧（`minDeviceX - 0.045` / `maxDeviceX + 0.045`）贴边竖通道。
- [x] **10a-4 · 按走槽段动态分道器、双排端子防遮挡与 3D 悬停高亮：**
  - 在 `packages/scene-3d/src/viewport/training-room-viewport.ts` 废除 `idx % 5` 同余偏移，对每条水平线槽/竖通道的重合区间执行区间图着色动态分道（相邻中心距 `>= r1 + r2 + 1.5 mm`，主回路 `L1/L2/L3` 连续成束，控制回路独立分层），实现 `E-01..E-08` 零 `d = 0.00 mm` 精确重合；
  - 双排同 X 端子（`KM1/KM2` 等）内排引线执行前移 Z 层 + `±4 mm` 侧偏出线，避免正前方遮挡外排端子螺钉与端号；
  - 走槽主干沉入 PVC 线槽腔内（配半透明/可一键掀开的齿状线槽盖），正交交叉处施加 `+3.5 mm` 跨线微拱（Z-hop），并补齐 3D 视口直接鼠标悬停导线高亮整条路由与两端起止浮标（非关联线淡化至 `opacity = 0.18`）。

### P10b · 基础电工紧凑装配挂板、默认构图与电机接线盒重构
- [x] **10b-1 · 基础电工紧凑装配挂板（`E-01..E-08` 专属挂板预设，`FULL_CABINET_WIRING` 保留大柜板）：**
  - 在 `packages/core/src/model/electrical-rules.ts`、`packages/scene-3d/src/visuals/lab-bench-builder.ts` 与 `packages/scene-3d/src/viewport/training-room-viewport.ts` 引入基础电工紧凑挂板规格（有效装调背板 `~0.96×0.76 m`，双导轨有效宽 `0.72–0.80 m`、轨距 `0.22–0.24 m`，同步压缩上中下三线槽坐标），进阶 `FULL_CABINET_WIRING` 保持原宽大柜板预设；
  - 改造 `apps/desktop/src/labs/lab-layouts.ts` 重排 `E-01..E-08` 布局：上轨按「进线/保护 + 主控接触器/继电器」均匀铺展（器件间距放宽至 `36–48 mm`），下轨左放热继电器/过渡端子排、右成组放置配标准工业底座的按钮与指示灯，确保 `E-01` 器件包围盒占有效背板 `45%–60%`、导轨利用率 `60%–75%`。
- [x] **10b-2 · 默认布线构图解限与端子直接可读：**
  - 解除 `focusCabinetContent()` 硬编码的 `0.88 m` 距离下限（下限降至 `0.52 m`），结合紧凑挂板与当前视口净尺寸动态计算，使 `1280×720` 默认视口下器件群占主视觉 `65%–75%`、核心器件端子清晰可辨，并确保「柜面布线 / 含电机全景 / 电机接线盒特写」机位切换顺畅无裁切盲区。
- [x] **10b-3 · 电机接线盒真 CAD 端子重锚、直觉拆盖与格兰头规范进线：**
  - 修改 `assets-pipeline/scripts/process-assets.ts` 读取 `motor-3ph.glb` 真 CAD 接线板 `Morsettiera` 局部包围盒精准落位 `U1/V1/W1/W2/U2/V2`（6 柱全部居中落于真实接线柱顶端，补挂 `ANCHOR__CABLE_GLAND` 于 `PRESSACAVO M25` 格兰头，按需补充盒内 `PE` 位），修正顶置螺钉朝向为 `+Y`；
  - 重设 `PIVOT__BOX_COVER` 枢轴，拆盖后平滑取下并规整置放于电机旁台面（不再半空漂浮遮挡）；
  - `wire` 工具下支持单击盒盖拆装。跨工位引导接线先定位柜面起点，选中后切至电机 **`45°–55°` 俯视特写**，开盖时按需显示六柱端号，落线后返回下一根的起点。
  - 改造 `routeBenchWireThroughDucts()` 使电机三相/六相导线经下线槽与台面线槽从 `ANCHOR__CABLE_GLAND` 水平进盒再扇形接至各柱，零穿透铸铁机座 `Carcassa` 与盒壁。

### P10c · 西门子博途（TIA Portal）风格梯形图与 20 套示范可读性重构
- [x] **10c-1 · `VAR` 行尾中文注释解析与变量表增强：**
  - 扩展 `apps/desktop/src/components/workbench/ladder/ladder-model.ts` 的 `parseDeclaredVariables()` 解析 IEC 标准行尾 `(* ... *)` / `//` 中文注释写入变量表，彻底替换 152 个局部变量硬编码的 `'软 PLC 内部分配'`；同步接入 `A-09 / A-10 / A-14 / A-15` 的 `hmiBindings` 中文名与实际寄存器地址（`MW20 / D100`）；
  - 升级 `apps/desktop/src/components/workbench/ladder/LadderVariableTable.tsx`（全用 `shadcn/ui`）：支持关键词搜索与分区筛选（全部 / 输入 / 输出 / 中间变量），展示中文用途说明，并在「+ 局部变量」弹窗支持填写中文备注写入源码行尾注释（同步更新 `apps/desktop/src/p7a-ladder-editor.test.ts` 相关断言）。
- [x] **10c-2 · 全部 20 套示范程序注释补齐与 `A-20` 步序位改写：**
  - 全面补全 `packages/sim-worker/src/automation/demo-ladder-programs.ts` 中 156 处空白网络注释（实行「首行网络标题 + 次行起工艺/步序说明」双段写法）与 152 个局部变量行尾中文注释；
  - 将 `A-20` 自动装箱示范从 `step / next_step` 双缓冲改写为初学者直观易懂的**置位/复位步序位**写法（如进空箱步 / 装填计数步 / 满箱放行步），同步更新 `packages/training-packs/src/ladder-guided-templates.ts` 填空坐标；其余含整数步号的顺控在步序转换网络补齐完整步号中文对照表；
  - 将全 20 套中 16 处非规范“横向串联双线圈”改为标准右端并联输出分支，确保 `packages/sim-worker/src/p7a-ladder-demos.test.ts` 西门子/三菱双品牌与原 ST 基线 100% 行为等价且零安全告警。
- [x] **10c-3 · 博途（TIA Portal）风格画布渲染重构：**
  - 重构 `apps/desktop/src/components/workbench/ladder/LadderCanvas.tsx`：
    1. **网络头与折叠：** `网络 N：<加粗标题>` + 可展开多行灰色工艺说明区 + 单网络折叠与工具条「全部展开/折叠」；
    2. **标准左入右出功能块：** 取消过滤 `value === null`，消费底层 `resolved.inputs / outputs` 完整展示 `EN/ENO/IN/CU/R/PT/PV/Q/ET/CV/OUT`（左列输入引脚接中文+地址实参，右列输出引脚接输出与实时值胶囊，顶部显示实例地址与中文名）；
    3. **紧凑比较触点：** `EQ / NE / GT / LT / GE / LE` 改绘为博途比较触点盒（居中 `== / <> / > / < / >= / <=`，上下两行紧凑操作数）；
    4. **精确分支与线圈右对齐：** 用 SVG/精确网格重写并联支路竖线（起止精确对齐首末支路中心线、零 2px 断口、不等宽支路右侧弹性补全连线）；输出线圈统一右对齐紧贴右母线；移除会导致断线的 `flex-wrap`（改用横向滚动画布）并固定标签区高度修复单行模式 6px 错位；
    5. **可读性与悬浮详情：** 触点/线圈宽度适度放宽、字号 `>= 12px`、展示博途式 `%I0.0 / M10.0` + `"中文名"`，悬停弹出含地址、符号、中文说明与实时值的富语义 `Tooltip`。

### P10d · `A-12` 音乐喷泉与全量失真自动化场景重建（多候选优选）
- [x] **10d-1 · `A-12` 音乐喷泉重建（P0）：**
  - 多候选（`≥3`）读图优选引入开放式圆形/八角景观喷泉水池（带池沿、内池底、水面）、同心圆环不锈钢喷管/喷嘴组与水下灯座替换压扁保温缓冲罐 `water-reservoir.glb`；恢复 `water-pump.glb` 工业双色涂装并补设泵至水池实体管路；
  - 废弃 X 轴一字排开的 4 根倒圆台，改在开放池内按中心主喷 + 内/中/外三环真实同心布置，开启时渲染由 `fountainJets[i]` 与节拍驱动的抛物线动态水幕/水花粒子，**阀门关闭时隐藏水柱（彻底消除浮空蓝圆片）**，同步驱动池底水下四色灯实态亮灭。
- [x] **10d-2 · `A-17` 电镀槽重建（P0）：**
  - 复用修复后的标准龙门行车导轨架替换平躺 `gantry-frame.glb`，多候选优选引入 3 座开放式矩形工业电镀槽 + 挂具吊篮替换缩小版密闭带搅拌电机圆罐 `mixing-tank.glb`，确保吊篮下浸精准入槽零穿模。
- [x] **10d-3 · P1 重点失真场景替换与装配校正（5 项）：**
  - `A-18` 送料小车：替换为现成轨道与轨道电动平车，为悬空 22cm 的 `feed-hopper.glb` 配落地龙门支架；
  - `A-05` 抢答器：替换机器人控制柜 `buzzer-podium.glb` 为标准抢答桌/拍钮台与落地计分立屏，灯珠紧贴灯座零悬空；
  - `A-02` 装配流水线 & `A-13` 邮件分拣：用窄幅工业光电检测门架替换侧向穿模的机场安检门 `optical-scanner.glb`，补齐气缸龙门支架、`A-02` 落料仓与 `A-13` 三路分拣滑槽/料框；
  - `A-07` 机械手：替换/重设机械手关节装配与底座中心，消除底座偏心乱转与整体下沉 `-4cm` 穿入桌面，实现夹爪与工件同步联动。
- [x] **10d-4 · P2 体验精修（7 项）：**
  - `A-01` 数码管加装落地底座消除 6cm 悬空；`A-16` 平面磨床以金属块工件替换压扁塑料箱并驱动砂轮旋转；`A-20` 自动装箱补齐料斗与封箱气缸落地支架；`A-04 / A-15` 恢复 `water-pump.glb` 双色涂装；将 `A-08 / A-14 / A-15 / A-16` 等所有无支架悬空 LED 附着于对应阀体/管道/立柱。

---

### P10e · 审查整改与复验

- [x] 内置软 PLC 实操覆盖半箱停机、在途落料、反复启停、换箱及复位。邮件分拣在扫码后停机保留格口，重新启动后正确入框。四个 HMI 课题的复现地址不再冲突，同窗工艺读数和梯形图同步刷新。`A-14 / A-15` 采集与输出换算各用独立中间变量，八位乘积在变量表和指令旁均完整显示。
- [x] `v0.1.4` 的 `A-03 / A-13 / A-20` 引导草稿按稳定 ID 恢复进度，补填后可下载和自检。异常草稿原文可查看。空白模板保留已有程序。大厅重开前确认课题和模式，`A-20` 重开引导后可恢复自主程序，`A-13` 重开自主后可继续引导填空。旧挂板保留横向布局与接线，超宽布局沿用原宽板。
- [x] 电机按实例独立进线，分开同柱双线，支持开盖端号。双电机共同取景，默认表位避让机身，重载保留手动表位。近端浮标合并并跟随相机，引导接线按起点、终点切换机位。导线圆管逐拐点采样，拾取按实际线段深度处理遮挡。
- [x] 机械手夹持与双料台补料、分拣入框、落料入箱、行车与吊篮点击均按工艺状态复验。夹爪、滑槽、喷管和喷嘴采用 CAD 资产。复验交通灯六片镜片独立亮灭、四节皮带积料与溢料、双泵间距、小车四站轮轨接触和龙门净空。
- [x] 课堂实操覆盖折叠后删除、说明换行、注释含关键字、待填诊断展开、同窗全幅编程及观察 3D 后恢复分栏。`1280×720`、`100%`、编程专注模式下，20 套示范和 16 套引导在亮暗主题下首屏均完整显示前三个网络。全部 28 课题完成双主题画面巡检。
- [x] 云端验证双品牌计数、地址宽度及模拟量换算、旧档迁移、接线曲线间距和真实模型拾取。核验新增及替换工业件来源、模型净空和全量资产预算。PLC 与 Sidecar 测试使用内存模拟，实体 PLC 和原厂 COM 联调由 P6 按需跟进。

## 2. 客观验收门槛

- **文档与规范门禁：** `python scripts/check_docs.py --root . --check-code-refs` 与 `python scripts/check_ui_deps.py --root .` 均为 `0 FAIL`。
- **梯形图首屏复测**在单独的 PowerShell 窗口设置 `$env:REMOTE_DEBUGGING_PORT='9467'` 后运行 `pnpm dev:mock`。在装有 Python Playwright 的另一窗口运行 `python scripts/check_ladder_layout.py --port 9467`，可追加 `--screenshots test-results/ladder` 输出实机 PNG。脚本核对隔离状态、课题、模式、主题、首屏网络、实时值边界及 WebGL 阴影警告，并按[编辑器规格](../../specs/feature-plc-editor.md)检查 `A-14` 预览净尺寸、支路对齐与标签完整性。截图仍须逐张读图，调试窗的临时草稿仅供当次验收。
- **资产与显存门禁：** 所有新增/替换 `.glb` 须登记于 `THIRD_PARTY_NOTICES.md` 与 `assets-pipeline/sources-manifest.json`（保留 `≥3` 候选对比记录），全量通过 `pnpm validate:assets`（单场景 `<= 200k` 三角面、总显存 `<= 350 MiB`、七类 PBR 预设全归类）。
- **定量算法与行为单测（云端 CI `ci.yml` 全绿）：**
  - 走线单测断言 `E-01..E-08` 任意两根导线共槽重合段 `d = 0.00 mm` 为 `0` 对、相邻槽线中心距 `>= r1 + r2 + 1.5 mm`、`measureVerticalCorridor` 不受台面电机 Z 轴误阻、电机三相线不穿透 `Carcassa / Coprimorsettiera`；
  - 梯形图单测断言 `A-01..A-20` 全部网络注释非空、局部变量中文注释全覆盖、`A-20` 步序位版及全部 20 套双品牌行为等价且安全告警为 `0`、`p7a-ladder-editor.test.ts` 全绿；
  - `A-11` 单测/校验断言 8 路实体灯具材质均与 `spot_1..spot_8` 一一绑定且色板与端口定义一致。
- **实机视觉与交互验收（不可省略）：** 每批完成后在本机 `1280×720`（亮/暗双主题）实机渲染截屏并逐张读图核验，重点复验：① `E-01 / E-05 / E-07` 紧凑挂板占比、端子清晰度、无重叠走线与 `wire` 态一键拆电机盒盖；② `A-20 / A-11 / A-19` 博途风格梯形图画布与变量表；③ `A-11 / A-12 / A-17 / A-19` 与其余全部 20 项自动化场景无悬空、无穿模、无倒置。
