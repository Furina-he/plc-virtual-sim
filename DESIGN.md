# Design System & Interaction Spec (`plc-virtual-sim`)

> 面向高校与职业院校 `1280×720` 教室高亮投影与离线机房的 Windows 原生工程桌面设计规范。具体样式值以 `globals.css` 与 `apps/desktop/src/components/ui/` 源码为单一事实源，本文档只约束设计方向、令牌分工、组件边界、交互原则与视觉验收门槛（架构决策与选型背景见 `docs/adr/007-ui-architecture-and-interaction-overhaul.md`）。

---

## 1. 视觉方向与外壳骨架

- **基础体系：** 基于 **`shadcn/ui`（Nova 风格 · Radix 底座 · Lucide 图标）** + `Tailwind CSS v4`，组件源码经 `pnpm dlx shadcn add` 拷入 `apps/desktop/src/components/ui/` 统一维护。
- **造型与圆角：** 采用 Nova 的高密度紧凑结构，圆角统一收紧至 **`radius-sm`（约 `4px`）**，保留工程软件的利落感（国标相色块 `1px`，状态点正圆 `50%`，禁用消费级大圆角卡片、毛玻璃与霓虹发光）。
- **中性色一体化标题栏（`40px`）：** 大厅、三维工作台与 3D 百科三端共用同一无边框 `40px` 标题栏（`titleBarStyle: 'hidden'` + `titleBarOverlay`），**改用中性底色（随 `--background` / `--sidebar` 与 `1px solid var(--border)` 底线）**，不再大面积深色铺底；Electron 桌面端右侧预留 `146px` 系统窗口三键安全区，顶栏高频主控按钮严格收敛至 **`<= 9` 个**，确保 `1280×720` 下工程标题完整不截断。
- **双主题四端同步与课堂大字：** 默认以浅色教室投影主题（Light Classroom）启动，一键切换暗色实训主题（Dark Lab）时同步更新 DOM、Electron `titleBarOverlay` / 窗口底色、标准 GB/T 4728 矢量原理图及 Three.js 实训室光照/地面/导轨材质；支持顶栏与 `Ctrl+K` 一键切换 **`1.25×` 课堂演示字号（`html[data-font-scale="1.25"]`）**。

---

## 2. 令牌体系与字体

- **标准语义令牌（权威定义在 `globals.css`）：** 常规界面全部消费 shadcn 标准语义变量（`--background` / `--foreground` / `--card` / `--popover` / `--primary` / `--secondary` / `--muted` / `--accent` / `--destructive` / `--border` / `--input` / `--ring` / `--sidebar-*`）。**技术青（Technical Teal）仅作为 `--primary` 用于唯一主行动、激活工具与选中强调**，界面层级靠中性表面明度差与 `1px` 分割线承担。
- **领域扩展令牌（仅保留四组命名空间）：**
  - `--phase-*`：国标 GB/T 4025/50258 相色（L1 黄、L2 绿、L3 红、N 淡蓝、PE 黄绿 45° 斜切双色，加 `1px` 细框防浅底失真），绝不作装饰色。
  - `--bp-*`：GB/T 4728 矢量原理图与 P&ID 色板（底图、网格、墨线、节点、线圈、引导高亮、实时通电、未接虚线、未紧固告警）。
  - `--meter-*`：数字万用表/钳表/转速表液晶屏深青底与薄荷绿读数。
  - `--signal-*`：平实诚实的运行状态色（绿仅表示真实同步/通电、琥珀表示聚焦/未紧固/等待 RUN、红表示录屏/故障/脱扣），禁用虚假脉冲呼吸或将未连通 PLC 伪装为绿色 `RUN`。
- **离线字体体系（零公网 CDN）：**
  - 界面正文与标题：**`Inter`**（离线内置 SIL OFL 1.1），中文回退 Windows 机房标配 `'Microsoft YaHei UI', system-ui, sans-serif`。
  - 技术编码与实时数值：**`Hack`**（离线内置），凡编号、端子号、I/O 地址、坐标与计时必须启用 `tabular-nums` 防抖动。
  - 仪表液晶主读数：**`DSEG7 Classic`**（离线内置 SIL OFL 1.1），仅用于仪表数码读数，SI 单位紧随其右保持 `Hack` 并留半角空格（如 `380.0 V`、`4.50 A`、`50.0 Hz`、`1480 rpm`）。
- **零代码术语纪律：** 面向学生的全部主界面、排故工单、I/O 表、引导步骤与状态栏严禁露出代码内部标识或工程词（如 `w_src_*`、`OPEN_CIRCUIT`、`SOFT_IO_MAPPING`、`Worker`、`Kernel`、`COI`、`UPI 1024B`、`tris/ms`、`接线数据源`），研发诊断指标统一收拢至「关于与系统诊断」弹窗。

---

## 3. 组件架构与边界

**总铁律：** 凡锁定依赖可正确表达的组件与交互行为，严禁自行手写；业务目录（`components/ui/` 以外）禁止直接写原生 `<button>`、`<select>`、`<input type="range">`、`<dialog>`、手写模态遮罩或手写 CSS `@keyframes` / `transition:`（领域例外须显式标注 `// ui-allow: <原因>`）。

| 界面元素 | 唯一指定组件 / 库 |
| :--- | :--- |
| 常规/图标/标题栏按钮、组合钮 | shadcn `Button`（variant + size）、`ButtonGroup` |
| 分类筛选、量程分段器、5 工具条、机位胶囊 | shadcn `ToggleGroup` / `Tabs` |
| 左右停靠分栏与可拖拽分割线 | `react-resizable-panels`（经 shadcn `Resizable` 封装） |
| 模态框、确认框、抽屉（I/O、HMI、诊断、录屏拦截） | shadcn `Dialog` / `AlertDialog` / `Sheet` |
| 搜索型端子/导线/故障选择器、下拉与参数控件 | shadcn `Popover` + `Command`（Combobox）、`Select`、`Slider`、`Switch`、`Checkbox` |
| 列表、折叠区、滚动区、标签、右键菜单、悬停键位 | shadcn `Item`、`Collapsible`、`ScrollArea`、`Badge`、`ContextMenu`、`Tooltip` + `Kbd` |
| 图标、全局命令、通知、拖拽、快捷键、业务动效 | `lucide-react`、`cmdk`、`sonner`（经 `notify()`）、`@dnd-kit`、`react-hotkeys-hook`、`motion` |

- **动画分层：** `tw-animate-css` 仅允许在 `components/ui/` 内部驱动 shadcn 原语出入场；业务层动效统一使用 `motion`（`150–220ms`，`prefers-reduced-motion` 下清零）。
- **仅四类领域专有能力允许自研：** ① 标准 GB/T 4728 交互式矢量原理图与 P&ID 引擎；② Three.js 三维视口、相机与 3D 拾取/拖拽（`dnd-kit` 仅负责 DOM 拖拽如 HMI 组态摆放与 I/O 拖拽绑定）；③ `DSEG7 Classic` 液晶读数内容区（外壳采用 shadcn `Card`）；④ 内置 800×480 HMI 运行态工业控件（还原西门子/三菱触摸屏外观）。

---

## 4. 八条交互原则

1. **反馈落在被操作的物体上，全局唯一通知通道：** 端子环变色、导线生成、接触器吸合、读数变化本身即是反馈。彻底废除 `.stage-banner`，唯一通知入口 `notify()`（底层 `sonner`）固定在 **`bottom-right`（底栏上方偏移，绝不遮挡 `40px` 标题栏）**；**严格禁止 `toast.success`**，仅保留异步结果（导出/存档/PLC 连接）、视线外故障（看门狗急停/短路跳闸）与带恢复按钮的安全拦截；同类故障按状态边沿触发一次（防心跳刷屏），切换场景或返回大厅自动 `toast.dismiss()`。
2. **事前预防优于事后报错，拦截必给一键出路：** 禁用控件必须通过 `Tooltip` 说明真实原因；带前置条件的拦截直接弹出 `AlertDialog` 提供一键满足并继续——例如带电切换模式提供 **`[拉闸断电并切换]`**，录屏中点「大厅」提供 **`[停止保存并返回]` / `[继续录屏]`**。
3. **布局与面板宽度跟随任务自动适配：** 选万用表/验电笔或进入排故模式自动展开右栏对应页签；左栏切至「原理图」页签自动平滑加宽至可读幅宽（约 `420px`，始终保障中央 3D 舞台 `>= 640px`），切回「步骤向导」自动收窄；3D 选起点端子自动滑出落点浮窗。四套布局预设降级为手动覆盖，移出顶栏收进视图菜单与 `Ctrl+K`。
4. **关键状态始终一目了然：** 供电状态（`QF1` 指示灯 + 3D 柜灯）、当前工具、录屏态（红色 `REC` 胶囊）与当前模式随时可见；仪表面板展开时，带电误测电阻在 LCD 显示 `FUSE ERR` 并就地提供 **`[立即拉闸断电]` + `[更换熔断器]`**，仅面板折叠时退回单次告警 Toast。
5. **高频核心对象置顶，拒绝列表埋葬：** 右侧「装调」页签将**已接导线清单（含未紧固快捷过滤/紧固）置顶**，DIN35 导轨装拆与端子定位默认以 `Collapsible` 折叠；`QuickTargetWiringDock` 按器件独立分行分组并包裹 `ScrollArea`，杜绝器件粘连与底行裁切。
6. **能撤销的操作不弹确认：** 已接入 `zundo` 撤销栈的同实训模式切换、拆线、清空导线在断电态**取消二次确认窗**，直接执行并给出带 `[撤销]` 按钮的轻量提示；仅不可逆操作（提交考卷评分、覆盖存档、录屏中离开）使用 `AlertDialog`。
7. **真 `Dialog` 焦点隔离 + 作用域快捷键 + 上下文命令面板：** 全部模态（含 `IoMappingModal`、`HmiWorkbenchModal`）统一采用 shadcn `Dialog`（全屏遮罩覆盖顶栏、原生 `Escape` 关闭与焦点陷阱）；全部快捷键经 `react-hotkeys-hook` 按作用域（`workbench-3d` / `schematic` / `modal`）统一注册并展示于 `Tooltip`/`Kbd`（工具单键 `V/W/S/X/T/M`、机位 `1-4`），弹窗打开时自动屏蔽 3D 快捷键杜绝 `Escape` 穿透；`Ctrl+K` 严格按当前电工/PLC 场景过滤命令。
8. **动效只表达空间因果关系：** 落点浮窗从触发侧滑出、向导步骤推进、面板折叠展开使用克制的 `motion` 过渡，严禁无意义的弹跳或装饰动画。

---

## 5. 视觉与交互验收清单

每次修改 UI 布局、主题、组件、原理图、HMI 或 3D 视口后，必须在本机以 **`1280×720`**（覆盖 **Light / Dark 双主题** 及 **`1.25×` 课堂大字**）截取真实渲染 PNG 并逐张读图核查：

- [ ] **空间与排版：** 零横向溢出、零文字竖排折行或省略裁切（含工程名、筛选条、模态框按钮）、零浮层重叠、中央 3D 舞台净宽始终 `>= 640px`，顶栏主控按钮 `<= 9` 个。
- [ ] **双主题与 3D 视觉：** 浅/暗主题与 `titleBarOverlay`、GB/T 4728 原理图、Three.js 光照四端一致；3D 器件与百科爆炸视图不出画、不过曝发黑、无穿模悬空；3D 滚轮专职缩放不劫持旋钮。
- [ ] **交互卫生：** `0` 条冗余 `toast.success`、`0` 处 `.stage-banner`、`0` 处通知遮挡顶栏、`0` 处模态 `Escape` 穿透、`0` 处可见工程术语、`0` 条控制台 SVG/运行时报错；机械守卫 `check_ui_deps.py` 与 `check_docs.py` 均为 `0 FAIL`。
