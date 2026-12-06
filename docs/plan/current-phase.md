# 当前阶段工作单：R9 高自由度 3D 直接交互内核、深拟真台面 3D 仪器与弹窗拖拽修复

> 状态：**已拍板待执行**（前置 `R8` 已全量归档至 `docs/plan/archive/R8-perf-topology-stability-and-3d-assets.md`；`P5` 顺延至 `R9` 验收收口后启动）  
> 核心决策：[ADR-009](../adr/009-free-3d-interaction-and-diegetic-instruments.md)  
> 关联规格：[PRODUCT.md](../../PRODUCT.md)、[DESIGN.md](../../DESIGN.md)、[stack-and-rules.md](../specs/stack-and-rules.md)、[domain-and-contracts.md](../specs/domain-and-contracts.md)、[feature-workbench-and-tools.md](../specs/feature-workbench-and-tools.md)、[feature-circuit-and-faults.md](../specs/feature-circuit-and-faults.md)、[feature-plc-hmi-and-scenes.md](../specs/feature-plc-hmi-and-scenes.md)、[pitfalls.md](../lessons/pitfalls.md)

---

## 1. 阶段目标与不可妥协边界

将姊妹仓 `Furina-he/virtual`（已获所有者跨仓复用授权）验证成熟的 3D 直接交互内核移植至本仓纯 `Three.js` 视口，并落地**方案 B 深拟真台面 3D 实体仪器体系**，彻底解决「3D 操控自由度低、易误触、仪器为双套重复 2D 表单 + 占位圆锥、独立原理图弹窗无法拖动」等体验缺陷。

**严守红线：**
1. **沿用纯 `Three.js` + 锁定前端依赖栈：** 不迁移 React Three Fiber，不引入 `check_ui_deps.py` 禁止的任何重复依赖；常规 UI 控件统一使用 `apps/desktop/src/components/ui/` 下 shadcn/ui 原语。
2. **现成 `.glb` 资产优先：** 直接复用已入库的 `assets/cabinet/meter-dmm.glb`、`assets/cabinet/meter-clamp.glb`、`assets/cabinet/meter-tachometer.glb`、`assets/cabinet/meter-power-3p.glb`；如需新增手持工具模型必须走宽松协议现成 CAD / `.glb` 管线并登记 `THIRD_PARTY_NOTICES.md`，严禁手搓方块冒充工业器件。
3. **核显性能与可信审计边界：** 拖拽期间仅直接更新 Three.js `Object3D` 变换（零 React 根重渲染），3D 活屏 `CanvasTexture` 按 `<= 10 Hz` 脏刷新；`SimWorker` 带电安全互锁、单次烧表扣分、加密考核防剧透、修复后复测证据与 `.plcproj` 向后兼容绝不退化。
4. **云端 CI 优先 + 本机双主题实机截屏验收：** 自动化构建与单测优先交由 GitHub Actions 执行；全部 UI / 3D 改动收口前必须在本机 `1280×720`（亮/暗双主题）截取实机 PNG 并逐张读图核验。

---

## 2. 分阶段任务清单（建议按 `R9a → R9b → R9c → R9d` 串行推进）

### R9a. 3D 相机导航、工具分流拾取与既有缺陷/弹窗拖动修复
- **`virtual` / 2D-3D 混合风相机（`packages/scene-3d/src/camera/dual-camera.ts` & `packages/scene-3d/src/viewport/training-room-viewport.ts`）：**
  - 聚焦态实现**左键空白拖拽或中键拖拽平移（Truck）**、**右键拖拽轨道旋转（Orbit）**、**滚轮朝光标位置缩放（`dollyToCursor`）**；
  - 实现**双击任意 3D 器件平滑聚焦并重设旋转中心 POI**（若双击第一下误开启了拉线起点须自动撤销）；
  - 拉线与拖表笔中途保持镜头平移/旋转/缩放完全可用；保留 `FPS` 第一视角漫游与 `Escape` 精准恢复。
- **按工具分流拾取与远景自动推近：**
  - 当器件相邻端子屏幕间距 `< 14px` 时禁止直接拾取端子，光标变 `zoom-in`，单击平滑推近至特写；
  - 改写 `handlePrimaryClick` 硬编码优先级，按当前工具分流：`选择/操控` 优先器件本体/旋钮/按钮/3D 仪表/导线；`布线` 优先端子（**严禁误触 `QF1` 本体合闸**）；`螺丝刀` 优先未紧固端子螺钉；`剪线钳` 优先导线**屏幕投影折线（`8px` 容差）**；
  - 动态切换语义光标（`pointer / grab / grabbing / zoom-in / crosshair`）。
- **邻近端子动态标牌与丝印补齐：**
  - 光标 `64px` 半径内且屏幕间距 `>= 28px` 时动态展示最近 `<= 4` 个端子号；
  - 补齐 `packages/scene-3d/src/visuals/industrial-polish.ts` 中接触器 `A1/A2/21NC/22NC` 等缺失正面丝印标注。
- **专项缺陷修复（含用户反馈的原理图弹窗拖动故障）：**
  1. **【重点定位修复】原理图独立对照窗（及主窗口）无法拖动：**
     - **已定位根因：** `apps/desktop/electron/main.ts` 使用 `titleBarStyle: 'hidden'` + `titleBarOverlay`，而共享标题栏 `apps/desktop/src/components/AppTitleBar.tsx` 将整条 `flex-1` 左侧容器（及右侧容器）直接包裹为 `.app-no-drag`（`-webkit-app-region: no-drag`），导致 `SchematicPopoutView.tsx` 与主窗口标题栏几乎零像素暴露 `.app-drag-region`。
     - **修复要求：** 仅对实际可交互控件（按钮、输入、弹出菜单触发器）加 `.app-no-drag`，静态标题/徽章允许拖动，并在左右区之间保留显式 `min-w-6 flex-1 self-stretch` 空白拖动区；Electron 实机验证主窗口与独立原理图窗均可按住标题栏空白处自由拖动、双击最大化且不阻挡按钮点击。
     - **连带核查画布拖动：** 复查 `apps/desktop/src/components/workbench/InteractiveSchematicView.tsx` 在 `contain` 模式 `100%` 缩放无滚动溢出时仍显示 `cursor-grab` 却无法拖动画布的问题（无溢出时改默认光标，或升级为可自由平移的视图变换）。
  2. **单端螺钉紧固 3D 状态同步：** 修复 `training-room-viewport.ts` 中 `refreshTerminalScrewTightness` 与 `rebuildWireMeshes` 仅检查 `w.screwTightened` 的缺陷，改为按 `fromScrewTightened / toScrewTightened` 单端独立控制外凸螺钉与琥珀环。
  3. **规范施工档备线工序真实生效：** 将 `WorkbenchShell.tsx` 中恒为 `'crimped'` 的 `wirePrepState` 改为真实流转状态（保留「一键预制」与高效联调档自动跳过，消除纯装饰按钮）。
  4. **悬停提示与弹窗模式状态同步：** 修复 `WorkbenchStageOverlays.tsx` 与 `buildPopoutPayload` 漏检仪表激活态导致提示/交互模式错位的问题。

### R9b. 高自由度 3D 导轨装调、拖拽布线理线与器件真操控
- **元件与 3D 仪表托盘直拖上台（`@dnd-kit`）：**
  - 扩充 `apps/desktop/src/labs/lab-layouts.ts` 的 `MOUNTABLE_CABINET_CATALOG`，补齐三相电机 `M1`、控制变压器 `TC`、整流桥 `VC`、三相导轨多功能电表（`assets/cabinet/meter-power-3p.glb`）及 3 款台面便携 3D 仪表；
  - 将托盘从二级折叠下拉框提升为右侧「装调」直观可切换区，支持 `@dnd-kit` 直接拖入 3D 导轨/ESD 台面呈现**半透明 3D 真模型幽灵预览**与 `5mm` 防重叠吸附，保留一键空位安装 / 上台。
- **已装 3D 器件自由拖动重排与右键菜单：**
  - 断电态下（顶部「布局整理」切换或修饰键拖动）支持沿上下 `DIN35` 导轨水平滑动、跨轨换位与相邻器件防碰撞/互换（拖拽期仅改 `Object3D.position`，松手一次提交并入 `zundo` 撤销栈），**已接导线自动重新走槽跟随**；
  - 短按右键 3D 器件弹出上下文菜单（`聚焦近景 / 参数整定 / 3D 百科拆解 / 拆卸`，保留带线禁止拆卸保护）。
- **3D 导线直操升级与非遮挡快捷落点浮窗：**
  - 兼容「点选两点」与「按住起点拖到终点松手」双模式连线；
  - 选中导线呈现 **3D 两端拔插改接手柄**（支持 `Alt+拖` 任意端子拔起线头改接）与 **中点手动理线偏移手柄**（双击复位，持久化至 `.plcproj` 可选 `bendOffset` 字段）；短按右键导线弹快捷菜单（右拖仍是旋转镜头）；
  - 改造 `apps/desktop/src/components/workbench/QuickTargetWiringDock.tsx`：改为贴靠 **3D 视口右侧窄条（`224–256px`）**、按住拖线时自动隐藏、可折叠为小按钮（不取消拉线）并增加持久化的「接线时自动弹出」开关。
- **3D 器件真实操控：**
  - 按钮 `SB1/SB2` 改为真实 **`pointerdown` 按下、`pointerup / pointercancel / 失焦` 弹起**（支撑 `E-02` 按住点动），支持 `Shift+点击` 锁定保持；
  - 电机 `M1` 接线盒开盖后支持**直接在 3D 六柱端子点击/拆装铜连片**切换 `Y / △ / 无连片`（断电互锁 + 可撤销）；
  - `KT / FR / VFD` 支持 **3D 旋钮上下拖拽连续拧**（`Shift` 粗调），短按单击在**器件屏幕投影旁**弹出锚定式 `Popover` 微调窗（仅浮窗内允许滚轮微调）；`FR` 支持直点 `TEST / RESET` 键。
- **原理图轻量同步增强：** 保持标准 `GB/T 4728` 只读模板定位（不做自由画图 EDA），为 `InteractiveSchematicView.tsx` 已有导线补齐点击高亮/选中与断电拆线，双向同步 3D 与独立对照窗。

### R9c. 方案 B：深拟真 3D 实体台面仪器与工具（收敛重复 2D 面板）
- **前置资产核验：** 实测 `meter-dmm.glb`、`meter-clamp.glb`、`meter-tachometer.glb` 中 `EMIT__LCD / EMIT__LED` 网格 UV 朝向与 `PIVOT__DIAL / PIVOT__JAW` 旋转轴向（若 `EMIT__LCD` 为空节点则贴合精准尺寸的活屏薄片）；如需独立 `10A` 误插孔位，按需经 `assets-pipeline` 补挂锚点并过 `validate:assets`。
- **3D 数字万用表（`meter-dmm.glb`）：**
  - 常驻 ESD 台面（支持 XZ 平面自由拖动防碰撞、托盘收回/上台、一键「拉近视野角 / 放回台面」）；
  - `EMIT__LCD` 挂载实时 `CanvasTexture` + `DSEG7 Classic` 活屏（`<= 10 Hz` 脏刷新，SI 单位留空，熔断红屏 `FUSE ERR`）；
  - `PIVOT__DIAL` 支持直接点击/拖拽拨档（`OFF / V~ / V⎓ / Ω / 通断`），带动 3D 旋钮转动 + 机械卡位声 + 通断蜂鸣声；
  - 配备带程序化柔性悬垂线的 3D 红/黑表笔手柄与表架卡槽；**规范施工档启用插孔插拔校验**（尾插需正确插入 `TERM__V_OHM`、`TERM__COM`，未插/误插拒绝出数并提示；高效联调档默认预插就绪）；
  - 兼容 **按住拖表笔磁吸测点（拖回空白/表架放回）、点表笔再点端子、一键黑笔夹 `N` 零线、交互原理图点端子同步搭 3D 表笔**；
  - `Ω` / 通断档误测 `> 30V` 带电节点时触发短促电火花粒子 + 熔断音 + 红屏 `FUSE ERR`，边沿单次扣分并就地提供 **`[立即拉闸断电]` + `[更换熔断器]`**。
- **3D 钳形电流表（`meter-clamp.glb`）：** 拖近 3D 导线时 `PIVOT__JAW` 钳口张开，松手真实卡夹导线并高亮该导线，`EMIT__LCD` 实时显示 RMS 电流 `A`。
- **3D 光电转速表（`meter-tachometer.glb`）：** 指向/拖近任意 3D 电机轴端（支持 `E-03` 双电机 `M1/M2` 分别直测），`TERM__LASER` 射出红色细激光束，`EMIT__LED` 实时显示 `rpm`（支持锁定跟踪）。
- **3D 验电笔 & 工具反馈 + 离线 Web Audio 音效：** 验电笔在 3D 端子旁渲染笔身与氖管真实发光（`≥ 50 V`）；螺丝刀紧固/剪线钳拆线/旋钮卡位/通断蜂鸣/烧表告警采用纯离线 Web Audio 合成，视口工具条提供全局静音开关。
- **取消双套重复 2D 仪表面板：** 移除右侧栏竖版「仪表」页签（电工 Tab 收敛为 `操控 / 装调 / 排故 / 百科`）与底部宽幅坞「横版数字万用表」（底栏聚焦 `GB/T 4728 原理图` 与 `PLC 实时 I/O 监控条`）；替换为任一 3D 仪表激活时浮出的**极简可折叠角落同步读数卡**（含 `DSEG7` 读数、档位、插孔状态、`黑笔夹 N`、`放回表架`、`FUSE ERR` 恢复钮与可搜索 Combobox / 键盘退路），支持一键展开**拟真旋钮大弹窗 / 独立窗口**供远景与教室投影读数。

### R9d. 自动化产线轻量 3D 直点、回归测试与双主题实机验收
- 为 `packages/scene-3d/src/viewport/automation-stage.ts` 接入轻量 3D 射线拾取：允许直接单击/按住 `A-01..A-20` 工艺岛台上的现场按钮、急停、限位/光电传感器切换触发或在线强制，双击机构平滑聚焦并重设 POI，与 `3D I/O` 浮标及底栏操控条双向同步（不改动 20 套工艺脚本既有坐标体系）。
- 补充单元与回归测试：相机平移/`dollyToCursor`/双击 POI、按工具分流拾取、单端螺钉显示、导线拖拉/拔插/`bendOffset` 存档往返、已装器件拖移撤销、3D 仪表插孔校验与烧表边沿单次扣分、标题栏拖动区结构断言。
- 完成 `check_docs.py`、`check_ui_deps.py`、GitHub Actions 云端 CI 全绿，以及本机 `1280×720`（亮/暗双主题）实机 Electron 截屏逐张读图验收。

---

## 3. 客观验收门槛

| 验收项 | 量化门槛 | 校验方式 |
| :--- | :--- | :--- |
| [ ] **窗口与原理图拖动修复** | 主窗口与独立原理图对照窗标题栏存在 `>= 48px` 连续有效 `.app-drag-region` 空白区，实机按住可自由拖动且不拦截按钮；`contain` 无溢出态不误示抓手或可平滑平移 | Electron 实机验证 + 回归单测 |
| [ ] **相机与按工具分流拾取** | 左键空白/中键平移、右键旋转、朝光标缩放、双击设 POI 全部生效；`间距 < 14px` 触发自动推近；`布线` 工具点 `QF1` 本体零误合闸；单端紧固仅消除对应端琥珀环 | Vitest 单测 + 实机验证 |
| [ ] **高自由度 3D 装调与操控** | `@dnd-kit` 拖放上轨 + 断电拖移重排导线自动跟随并支持 `Ctrl+Z`；拖线/端头拔插/中点 `bendOffset` 存档往返 100% 还原；`E-02` 3D 按钮真点动、`E-07` 3D 电机连片直拆直装；右侧 `QuickTargetWiringDock` 拖线隐藏且不遮挡主柜 | Vitest / E2E + 实机验证 |
| [ ] **方案 B 深拟真 3D 仪器** | 3 款台面 `.glb`（`meter-dmm / meter-clamp / meter-tachometer`）与导轨电表 `meter-power-3p` 正常加载；活屏 `DSEG7` 实时刷新、`PIVOT__DIAL` 旋钮/柔性表笔/插孔校验/`PIVOT__JAW` 夹线高亮/`TERM__LASER` 激光测速/带电误测火花与单次扣分闭环通过；旧双套重复 2D 仪表面板已清零并收敛为角落同步读数卡 + 放大弹窗 | 回归单测 + 云端 CI + 实机验证 |
| [ ] **性能、合规与双主题视觉验收** | `1280×720` 核显稳态 `>= 30 FPS`、零外网音频/资源请求；`check_docs.py --phase R9 --check-code-refs`、`check_ui_deps.py` 与 GitHub Actions CI 全绿；亮/暗双主题实机截屏逐张读图确认零遮挡/零裁切/零术语泄漏 | 云端 CI + 本机截屏读图 |
