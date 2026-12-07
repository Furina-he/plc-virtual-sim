# 已归档阶段工作单：R9 高自由度 3D 直接交互内核、深拟真台面 3D 仪器与弹窗拖拽修复

> 状态：**已完成**（归档自 `docs/plan/current-phase.md`）。按 **`R9a → R9b → R9c → R9d`** 四批次完成全部实现、两轮评审缺陷清零、本机 `1280×720` Light / Dark 双主题实机截屏读图验收与 GitHub Actions 云端全量 CI；依赖实训室真实硬件的目标核显稳态帧率实测、Windows DWM 物理鼠标拖动核验与全 20 场景逐项实机巡检顺延至 `P5` 闭环验证。  
> 核心决策：[ADR-009](../../adr/009-free-3d-interaction-and-diegetic-instruments.md)  
> 关联规格：[PRODUCT.md](../../../PRODUCT.md)、[DESIGN.md](../../../DESIGN.md)、[stack-and-rules.md](../../specs/stack-and-rules.md)、[domain-and-contracts.md](../../specs/domain-and-contracts.md)、[feature-workbench-and-tools.md](../../specs/feature-workbench-and-tools.md)、[feature-circuit-and-faults.md](../../specs/feature-circuit-and-faults.md)、[feature-plc-hmi-and-scenes.md](../../specs/feature-plc-hmi-and-scenes.md)、[pitfalls.md](../../lessons/pitfalls.md)

---

## 1. 阶段交付摘要（R9a → R9d）

- **R9a（`virtual` 混合风 3D 相机、按工具分流拾取与窗口拖动修复）：**
  - 在 `packages/scene-3d/src/camera/dual-camera.ts` 与 `packages/scene-3d/src/viewport/training-room-viewport.ts` 落地左键空白/中键平移、右键旋转、滚轮 `dollyToCursor` 与双击 3D 器件平滑聚焦并重设 POI（自动撤回首击拉线）；
  - 实现按工具分流拾取与 `14px` 密集端子防误触自动推近（`布线` 工具点 `QF1` 本体零误合闸、`剪线钳` 命中屏幕投影折线）、光标 `64px` 邻近端子动态标牌与 `packages/scene-3d/src/visuals/industrial-polish.ts` 接触器正面缺失丝印补齐；
  - 修复 `apps/desktop/src/components/AppTitleBar.tsx` 整块挂 `.app-no-drag` 吞噬标题栏拖动区的根因，恢复主窗口与独立原理图对照窗连续 `.app-drag-region` 空白区，并修复单端螺钉独立紧固显示、规范施工档 `wirePrepState` 真实流转与悬停/弹窗模式同步。
- **R9b（高自由度 3D 装调、拖拽布线理线、器件真操控与原理图同步）：**
  - 扩充 `MOUNTABLE_CABINET_CATALOG` 并将元件与台面 3D 仪表托盘升级为 `@dnd-kit` 直拖上台（含 3D 真模型半透明幽灵预览、台面落位与 `5mm` 防重叠、重复拖装同类元件唯一位号递增、`onDragCancel` 预览即时清理）；
  - 支持断电态 3D 器件沿 `DIN35` 导轨自由滑动重排与跨轨换位（松手单次提交入 `zundo` 撤销栈，已接导线自动重新走槽跟随）及短按右键上下文菜单；
  - 支持「点选两点 + 按住拖线」双模式连线（两端均执行 `14px` 密集端子保护）、导线两端拔插改接手柄、中点手动理线 `bendOffset` 持久化（带电拒绝后自动回滚预览）、器件遮挡穿透过滤，以及右侧可折叠非遮挡 `apps/desktop/src/components/workbench/QuickTargetWiringDock.tsx`；
  - 落地 3D 按钮真点动（`pointerdown / pointerup` + `Shift` 锁定）、电机 `M1` 接线盒 3D 铜连片直拆直装、`KT / FR / VFD` 局部坐标旋钮连续拖拽整定与锚定微调窗（消除 VFD 调频误发启动命令），并在 `apps/desktop/src/components/workbench/InteractiveSchematicView.tsx` 与 `apps/desktop/src/components/workbench/schematic-wire-binding.ts` 实现基于实际路径匹配的交互式原理图点线/拆线（杜绝等效接线误删支路）。
- **R9c（方案 B 深拟真 3D 台面仪器与重复 2D 面板收敛）：**
  - 直接复用并激活 `assets/cabinet/meter-dmm.glb`、`assets/cabinet/meter-clamp.glb`、`assets/cabinet/meter-tachometer.glb`、`assets/cabinet/meter-power-3p.glb` 及新增登记的 `assets/cabinet/tool-voltage-pen.glb`；
  - 落地 3D 万用表 `EMIT__LCD` 活屏（`DSEG7` `<= 10 Hz` 脏刷新）、`PIVOT__DIAL` 可视旋钮点击/拖拽拨档、柔性悬垂表笔、规范施工档插孔校验、`Ω`/通断档带电误测火花与单次扣分、收纳后测点自动解绑保护以及仪表完整状态 `.plcproj` 往返存档；
  - 落地 3D 钳形电流表随光标悬停实时跟踪与 `PIVOT__JAW` 开合卡线、3D 光电转速表 `TERM__LASER` 激光束测速与多电机锁定跟踪、3D 验电笔氖管发光及离线 Web Audio 交互音效与静音开关；
  - 收敛移除双套重复 2D 仪表面板（右侧竖版仪表页签与底栏横版万用表），统一为角落同步读数卡与放大弹窗；并按用户决策移除冗余的系统诊断弹窗，同步更新全部活规格。
- **R9d（`A-01..A-20` 轻量 3D 直点、软件渲染防抖优化与双主题视觉验收）：**
  - 在 `packages/scene-3d/src/viewport/automation-stage.ts` 与工作台补齐全部 20 项自动化场景（含 `A-01` 启停复位、`A-02` 扫描器、`A-09/A-10` 柜面急停及旧版草稿自愈补全）的 3D 现场按钮/急停/传感器直点与双击聚焦 POI，与 `3D I/O` 浮标及底栏双向同步；
  - 优化 3D 百科在软件 WebGL 下的后台预加载退让与阴影开销，补齐定向单测与回归单测，完成 `1280×720` Light / Dark 双主题实机截屏逐张读图核验与云端 CI 全绿。

---

## 2. 客观验收门槛（归档收口）

| 验收项 | 量化门槛 | 校验方式 |
| :--- | :--- | :--- |
| [x] **窗口与原理图拖动修复** | 主窗口与独立原理图对照窗标题栏存在 `>= 48px` 连续有效 `.app-drag-region` 空白区且不拦截按钮；`contain` 无溢出态不误示抓手（Windows DWM 物理鼠标拖动复核转入 `P5`） | 回归单测 + 实机截屏验证 |
| [x] **相机与按工具分流拾取** | 左键空白/中键平移、右键旋转、朝光标缩放、双击设 POI 全部生效；`间距 < 14px` 触发自动推近；`布线` 工具点 `QF1` 本体零误合闸；单端紧固仅消除对应端琥珀环 | Vitest 单测 + 实机验证 |
| [x] **高自由度 3D 装调与操控** | `@dnd-kit` 拖放上轨与重复位号递增、断电拖移重排导线自动跟随与 `Ctrl+Z`、拖线/拔插/`bendOffset` 存档往返、`E-02` 真点动、`E-07` 3D 电机连片直拆、等效接法精准拆线与右侧窄条 `QuickTargetWiringDock` 全部通过 | Vitest + 实机验证 |
| [x] **方案 B 深拟真 3D 仪器** | 4 款仪表与验电笔 `.glb` 正常加载登记；活屏 `DSEG7`、`PIVOT__DIAL` 旋钮/柔性表笔/插孔校验/收纳解绑/`PIVOT__JAW` 实时跟随夹线/`TERM__LASER` 激光测速/带电误测单次扣分/仪表状态往返存档闭环通过；重复 2D 仪表面板已清零 | 回归单测 + 云端 CI + 实机验证 |
| [x] **合规、回归与双主题视觉验收** | 零外网音频/资源请求；`check_docs.py --phase R9 --check-code-refs`、`check_ui_deps.py` 与 GitHub Actions CI 全绿；核心工作台/大厅/百科亮暗双主题 `1280×720` 实机截屏读图通过（目标 UHD 630 稳态 `>= 30 FPS` 与全 20 场景巡检转入 `P5`） | 云端 CI + 本机截屏读图 |
