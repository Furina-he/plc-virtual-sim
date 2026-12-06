# 当前阶段工作单：R8 P5 前核心性能治理、电气拓扑升级、稳定性加固与 3D 资产深化

> 状态：**待执行**（作为 `P5` 真机靶机联调与安装包交付前的深度打磨阶段，按 **`R8a → R8b → R8c`** 三批次顺序实施；完成后归档至 `docs/plan/archive/R8-perf-topology-stability-and-3d-assets.md`，并恢复 `P5` 工作单）  
> 关联规格：[DESIGN.md](../../DESIGN.md)、[stack-and-rules.md](../specs/stack-and-rules.md)、[feature-circuit-and-faults.md](../specs/feature-circuit-and-faults.md)、[feature-device-pedia.md](../specs/feature-device-pedia.md)、[feature-workbench-and-tools.md](../specs/feature-workbench-and-tools.md)、[feature-plc-hmi-and-scenes.md](../specs/feature-plc-hmi-and-scenes.md)、[pitfalls.md](../lessons/pitfalls.md)

---

## 1. 阶段定位与执行纪律

基于姊妹仓 `virtual` 排坑复盘与本仓全量代码/资产审计，在进入 `P5` 实训室靶机联调与安装包封装前，集中治理 30 Hz 根组件性能雪崩、排故/接线判对逻辑缺陷、Electron/Worker/Sidecar 运行稳定性以及 38 件 3D 元器件百科资产表现力。

**执行纪律（贯穿 `R8a` / `R8b` / `R8c`）：**
1. **分批推进与闭环自检：** 严格按 `R8a → R8b → R8c` 分批落地；每批完成后先本机运行 `python scripts/check_docs.py --root . --check-code-refs`、`python scripts/check_ui_deps.py --root .` 与该批定向 `vitest` 单测，全量 `typecheck / vitest / validate:assets / verify:coi / dotnet test` 交由 GitHub Actions `.github/workflows/ci.yml` 云端运行器执行。
2. **UI / 3D 必做双主题实机读图验收：** 每批涉及前端布局、交互原理图、3D 视口或 `.glb` 资产改动时，必须在本机以 `1280×720`（Light / Dark 双主题）截取真实渲染 PNG 并用读图工具逐张检查，严禁以无头单测替代视觉验收。
3. **现成原厂 STEP CAD 优先与开源合规：** `R8c` 替换错配模型或扩充材质/拆解一律优先使用原厂免费 `STEP` CAD 或 `MIT / CC0 / CC-BY` 公开模型并登记于 `THIRD_PARTY_NOTICES.md`，严禁从零手工建元器件；严禁新增违规 UI 依赖或原生 `<button>` / `<select>` / `<input type="range">` 控件。
4. **真机硬件严格隔离：** 全部自动化测试一律使用内存态 Mock 适配器，严禁连接局域网真实 PLC 或调用宿主机 COM 驱动。
5. **活规格与暗坑同步：** 阶段中凡更新对外功能契约（如百科 XYZ 剖切面、等效接线判对）或定位典型底层暗坑，原地同步对应活规格与 `docs/lessons/pitfalls.md`（禁止叠补丁墙）。

---

## 2. 批次 R8a：P0 高危 Bug 与 30 Hz 性能雪崩治理

### R8a-1. 解除 `WorkbenchShell` 对 30 Hz `simSnap` 的根级耦合与连锁 Bug

- **根因现状：** `apps/desktop/src/worker/sim.worker.ts` 每 `33 ms` 推送含新引用 `wireInstances` 的完整 `SerializedCircuitSnapshot`，`apps/desktop/src/components/WorkbenchShell.tsx` 根组件直接 `setSimSnap(snap)`，引发四重故障：
  1. `useEffect(() => viewportRef.current?.syncWires(effectiveWires), [effectiveWires])` 每 `33 ms` 销毁重建全部 3D 导线 `TubeGeometry` / 材质与 A* 寻路；
  2. `useEffect` 监听 `[selectedWireId, effectiveWires]` 执行 `setTubeEditDraft(...)`，每 `33 ms` 清空用户在 `WorkbenchStageOverlays.tsx` 线号管输入框中正在键入的文字；
  3. `buildPopoutPayload` 依赖 `simSnap`，导致 `subscribeSchematicActions` / `onClosed` IPC 监听每 `33 ms` 拆装重绑并以 30 Hz 全量同步弹出窗；
  4. 万用表 `useEffect` 依赖 `simSnap?.tick`，以 30 Hz 持续发送 `measureMultimeter` RPC；同时 `training-room-viewport.ts` 的 `onCameraChange`、`onTerminalHover`、`onAutomationTagsUpdate`（空数组 16 Hz 持续推送）反复触发根组件重渲染。
- **涉及文件：**
  - 新增 `apps/desktop/src/store/sim-telemetry-store.ts`（复用已锁定 `zustand`）
  - 修改 `apps/desktop/src/components/WorkbenchShell.tsx`、`apps/desktop/src/components/workbench/WorkbenchStageOverlays.tsx`、`apps/desktop/src/components/workbench/WorkbenchBottomDock.tsx`、`apps/desktop/src/components/workbench/WorkbenchInspectorTabs.tsx`、`apps/desktop/src/components/workbench/WorkbenchStatusBar.tsx`
  - 修改 `apps/desktop/src/schematics/popout-bridge.ts`、`packages/scene-3d/src/viewport/training-room-viewport.ts`
- **精确改动：**
  1. **低频拓扑与高频遥测隔离：** 在 `sim-telemetry-store.ts` 维护稳定引用的低频切片 `topologyWires` / `topologySignature`（仅真实增删改紧固时变引用）与 `<= 10 Hz`（`>= 100 ms` 间隔 + 尾帧 flush）的 `uiSnapshot`（离散边沿如合分闸、脱扣、按钮/接触器/审计/桥接状态/拓扑变化时立即直通提交）；3D 视口在 `client.subscribe(...)` 回调内通过 `pushSnapshotToViewport(...)` **30 Hz 直推** `applySimulationSnapshot` / `applyAutomationSnapshot`，不经由 `WorkbenchShell` 根状态。
  2. **根组件瘦身与按需订阅：** 移除 `WorkbenchShell.tsx` 根级 `simSnap`、`clampAmps`、`tachoRpm` 状态；根组件仅订阅低频/离散字段（拓扑、电源、脱扣、烧表、审计、里程碑等），交互回调按需从 `simClientRef.current?.getLatestSnapshot()` 读取最新态；打开态子面板与弹窗各自按需订阅 `useSimTelemetryStore` 的 `<= 10 Hz` 切片（保留可选 `simSnap` prop 兼容既有测试）。
  3. **`syncWires` 签名守卫：** 在 `training-room-viewport.ts` 导出 `computeWireMeshSignature(wires)`，在 `syncWires` 入口比对签名，未变时仅更新引用不重建 `TubeGeometry`（`syncSceneLayout` 后重置签名）；运行期电流流向/高亮由 `applySimulationSnapshot` → `applyWireEmissives()` 就地更新材质属性。
  4. **`tubeEditDraft` 防清空：** `setSelectedWire` 仅依赖 `[selectedWireId]`，`setTubeEditDraft` 仅依赖 `[selectedWireId, selectedWireCommittedTube]`；`WorkbenchStageOverlays.tsx` 的 `onBlur` 仅在号管文本真实变化时提交 `updateWire`。
  5. **弹窗稳定注册与限频去重：** 在 `popout-bridge.ts` 新增 `createPopoutSyncController`（内容签名去重 + `<= 10 Hz` 节流 + `request_state` 立即下发）；`WorkbenchShell.tsx` 用 `popoutHandlersRef` 转发动作，`subscribeSchematicActions` 与 `onClosed` 仅挂载注册 1 次。
  6. **万用表限频 `<= 10 Hz`：** 移除对 `simSnap?.tick` 的依赖；量程/表笔/电源/拓扑变化时立即测一次，有效测量态下以 `100 ms` 定时器（带 `inFlight` 守卫与读数等值比对）轮询，烧表后立即停轮询。
  7. **3D 视口高频回调收口：** `onCameraChange` 离散状态变化即推、连续移动限频 `<= 10 Hz`，`WorkbenchShell` 仅订阅 `cameraState.mode`；`onTerminalHover` 增加 `key / wireCount / hasUnfastenedWire / 取整坐标` 等值守卫；`onAutomationTagsUpdate` 增加 `lastEmittedTags` 守卫，连续空数组 `[]` 不重复推送，静态态坐标无变化不推送。

### R8a-2. 修复排故引导「未维修先判已修复」的状态机 Bug

- **根因现状：** `packages/sim-worker/src/index.ts` 首次电压测量即置 `hasPostEditMeasurement = true`，而 `guidance-engine.ts` 第 323 行用 `repairedOnce || simSnap?.audit.hasPostEditMeasurement` 判已修复，导致学生刚测第一下电压（未断电、未修故障），第 4 步「断电修复」就被标绿并跳去提交工单；同时 `WorkbenchInspectorTabs.tsx` 亦误显「已完成验证测量」。
- **涉及文件：**
  - 修改 `packages/sim-worker/src/index.ts`、`apps/desktop/src/guidance/guidance-engine.ts`、`apps/desktop/src/components/workbench/WorkbenchInspectorTabs.tsx`、`apps/desktop/src/components/WorkbenchShell.tsx`
- **精确改动：**
  1. 在 `SimKernel` 内新增内核独占字段 `hasValidRepairAction` 与 `measuredPostRepairRevision`（仅当存在考核题、`engine.getFaults().length === 0`、主电源合闸且完成有效 `VAC/VDC` 测量时记录当前 `circuitRevision`，任何编辑/修复后失效）。
  2. 扩展 `TroubleshootingAuditSummary`：`remainingFaultCount`、`allFaultsCleared`、`hasEffectiveRepair`、`hasPostRepairMeasurement`，并在考核态下使 `hasPostEditMeasurement` 严格对齐 `hasPostRepairMeasurement`。
  3. `guidance-engine.ts` 第 4 步 `ts_repair` 仅在 `audit.allFaultsCleared === true` 时标 `done`（多故障修部分时保持 `active` 并显示 `已修 X/Y 处`），未修前绝不跳至提交工单；修复全清后未上电复测前提示「合闸复测」，复测完成后提示「提交工单」。
  4. `WorkbenchInspectorTabs.tsx` 如实展示「尚未完成断电修复 / 部分修复 / 已清除故障待复测 / 已完成修复后合闸复测」四态；`WorkbenchShell.tsx` 在重新注入故障或解锁加密考卷时同步重置 `repairedOnce / meterMeasuredOnce / ticketSubmittedPassed`。

### R8a-3. 接线判对与引导升级为「电气拓扑并查集」+ 多工况验机里程碑锁存

- **根因现状：** `guidance-engine.ts`、`InteractiveSchematicView.tsx` 与 `SimKernel.isCircuitVerifiedHealthy()` 均采用 `canonicalEdgeKey(a, b)` 逐边比对，误将等电位节点等价接法（如自锁公共端、公共零线）标红告警，甚至在自主模式正常运转时误报「先拉闸断电再接线」；此外 `el_power_verify` 未锁存，点动松手即倒退，且多工况实验未区分完整闭环。
- **涉及文件：**
  - 新增 `packages/core/src/model/electrical-topology.ts`（并从 `packages/core/src/index.ts` 导出）
  - 新增 `apps/desktop/src/guidance/verification-milestones.ts`
  - 修改 `packages/sim-worker/src/index.ts`、`apps/desktop/src/guidance/guidance-engine.ts`、`apps/desktop/src/components/workbench/InteractiveSchematicView.tsx`、`apps/desktop/src/store/sim-telemetry-store.ts`、`apps/desktop/src/components/WorkbenchShell.tsx`
- **精确改动：**
  1. **共享纯 TS 并查集工具（`electrical-topology.ts`）：**
     - `evaluateElectricalTopologyEquivalence(...)`：基于 `referenceWires`（及可选 `TERMINAL_BLOCK` `1-2` 内部桥接）构建参考等电位划分；仅对真正跨越不同参考网络或接入未使用孤立端子的连线标为 `wrongWires`；
     - 基于合法用户导线的连通分量与端子度数表给出恰好 `N - 1` 条缺线建议——优先选两端均 `< 2` 线的参考边，若某端子已被等价接法占满 `2/2`，自动在跨分量未满端子间合成合法建议连线（沿用该网络线色/截面积），避免引导死锁；同步输出准确的 `powerMatchedCount / controlMatchedCount`；
     - `areWireTopologiesEquivalent(...)` 替换 `SimKernel.isCircuitVerifiedHealthy()` 的逐边比对（保留规范施工每孔 `<= 2` 线、螺钉紧固、线径载流与器件/连片校验）；
     - `InteractiveSchematicView.tsx` 同步采用并查集判断参考连线已接态与错线红虚线，杜绝原理图对合法等效接法误标红；自主模式下无错线且通电运转正常时不误报「先拉闸断电再接线」。
  2. **多工况验机里程碑会话内锁存（`verification-milestones.ts`）：**
     - 在 `mainPowerEnergized && !shortCircuitDetected` 条件下单调锁存（`false -> true`），松手/停机不倒退，切换场景/模式、增删改导线、变更电机连片、撤销重做或重置时自动清零：
       - **E-01 / E-06 / VFD-BENCH / FREE-CABINET：** 有效吸合/运转/变频输出即锁存完成；
       - **E-02（点动）：** 按住 `SB1` 有效吸合运转即锁存，松手自由停转后保持 `done`；
       - **E-03（顺序启动）：** 分别锁存 `M1 启动运行` + `M2 顺序启动运行`；
       - **E-04（两地控制）：** 分别锁存 `甲地 SB12 启动吸合` + `乙地 SB22 启动吸合`；
       - **E-05（联锁正反转）：** 分别锁存 `正转（KM1 吸合且 M1 rpm > 30）` + `反转（KM2 吸合且 M1 rpm < -30）`；
       - **E-07（Y-△ 降压）：** 分别锁存 `Y 启动（KM+KMY 吸合、KM△ 断）` + `△ 切换（KM+KM△ 吸合、KMY 断）`；
       - **E-08（能耗制动）：** 分别锁存 `KM1 正常运转` + `KM2 直流能耗制动介入`。

### R8a 回归测试点
- 新增 `packages/core/src/model/electrical-topology.test.ts`：等效接法（`E-01` 自锁、`E-04` 多地、`E-07` 零线逆序）、跨网错线、`N - 1` 缺线建议及 `2/2` 满端子绕行推荐。
- 新增 `apps/desktop/src/phase-a-perf-and-state.test.ts`：60 次 30 Hz 克隆快照下 `topologyWires` 引用零变与 `rebuildWireMeshes` 仅调用 1 次、`tubeEditDraft` 不被快照清空、弹窗监听仅注册 1 次且推送 `<= 10 Hz` 内容去重、万用表限频 `<= 10 Hz`、`onTerminalHover` / `onAutomationTagsUpdate` 守卫。
- 扩展 `packages/sim-worker/src/p2a-kernel-regressions.test.ts`：未修复测压不置 `hasPostRepairMeasurement` / `allFaultsCleared`；修复后未复测与合闸复测态区分；等效重接导线通过排故验机。
- 扩展 `apps/desktop/src/guidance/guidance-engine.test.ts`：排故未修前 `ts_repair` 不标绿、自主模式等效接法不误报断电、`E-02 / E-03 / E-04 / E-05 / E-07 / E-08` 里程碑锁存与改线清零。

---

## 3. 批次 R8b：P1 稳定性、3D 接线体验、壳体治理与全量通关门禁

### R8b-1. Worker / Sidecar / Electron 主进程调度与安全加固
- **`apps/desktop/src/worker/sim-client.ts` & `sim.worker.ts`：**
  - `sim-client.ts` 监听 `worker.onerror` 与 `worker.onmessageerror`：触发时立即 `reject` 全部挂起 RPC，并通过带退避与最大重试上限（如 3 次熔断）的自动重建机制拉起新 Worker，按最近记录的会话上下文（`loadCircuit` / `loadAutomationScene` + 当前拓扑/模式）恢复会话并通知 UI，防止无限崩溃死循环；
  - `sim.worker.ts` 在 `onReplaceKernel`（重载/切场景）和 `onSetPaused(false)`（恢复暂停）时清零 `accumulatorMs` 并刷新 `lastTickMs`，防止恢复瞬间堆积大步进跳帧；优化 10 ms 步进调度（补偿 Windows 默认 15.6 ms `setInterval` 定时器颗粒度抖动，限制单次最大追赶步数防螺旋）；
  - 评估并在 `apps/desktop/electron/main.ts` 按需配置防后台降频/Win11 EcoQoS 开关（如 `app.commandLine.appendSwitch('disable-renderer-backgrounding')` / `disable-background-timer-throttling`，并评估对 `.NET` Sidecar 子进程避免低优先级调度，同时确保不影响低配核显正常节能与 `--verify-coi`）。
- **`apps/desktop/electron/sidecar-supervisor.ts` & `preload.ts`：**
  - 握手成功 `rl.close()` 后，立即挂载持续消费监听器排空 `proc.stdout` 与 `proc.stderr` 并写入环形限长日志缓冲（如最近 200 行 / 32 KB），彻底杜绝 Windows 管道写满导致 `.NET` Sidecar 死锁；
  - 增加意外退出（非主动 `stopAll()`）状态事件通知（通过 IPC 推送给渲染层，联动断线告警与可控重启能力，绝不静默吞错）。
- **`apps/desktop/electron/main.ts`：**
  - 注册 `session.defaultSession.webRequest.onBeforeRequest` 离线外网硬拦截：仅放行 `app://plc-sim/*`、`ws://127.0.0.1:*`、`http://127.0.0.1:*`、`http://localhost:*`（仅开发态 `ELECTRON_RENDERER_URL`）、`data:`、`blob:`、`devtools:`，阻断全部公网 HTTP/HTTPS/WS 请求并记录结构化阻断日志（供系统诊断查看与离线合规验证）；
  - 修复 `schematic:openPopout` 在独立原理图窗口已存在且切换 `sceneId` 时同步调用 `schematicWindow.setTitle(`${payload.sceneId} · GB/T 4728 交互电气原理图`)` 与主题同步。

### R8b-2. 3D 导线避障、端子防穿透拾取与壳体防滚偏 / 原子自动续接
- **3D 导线避障与渲染优化（`packages/core/src/model/electrical-rules.ts` & `packages/scene-3d/src/viewport/training-room-viewport.ts`）：**
  - 为 `routeWireThroughDucts` 及柜内→电机台面路由引入已装配元器件真实 3D 包围盒（`DeviceObstacleBox[]`）避障检测与前移/绕行策略，并对 `CatmullRomCurve3` 采样点执行后置硬钳位（防止过冲穿入厚器件/变频器机身、背板后侧或 ESD 台面下方）；
  - 优化导线材质与阴影开销：按颜色/状态共享基础材质或缓存常用绝缘材质，避免高频克隆无谓材质实例，控制低配核显投影成本。
- **端子防穿透拾取与 4 px 悬停防抖（`packages/scene-3d/src/viewport/training-room-viewport.ts`）：**
  - 在 `pickClosestTerminalWithinRadius` 中，对屏幕空间候选端子按深度排序并追加相机→端子的设备外壳遮挡射线校验（容许端点所属壳体表面微容差，剔除被前方器件机身完全遮挡的背面/侧后端子），彻底杜绝隔壳误点；
  - 指针悬停切换增加 `4 px` 滞后防抖（hysteresis），消除两邻近端子边界处标签与高亮闪烁。
- **壳体 `overflow-clip` 防程序性滚偏（`apps/desktop/src/styles/globals.css` 及各页非滚动壳体）：**
  - 将 `globals.css` 的 `html, body, #root`、`stage-canvas-host` 以及 `WorkbenchShell`、`LauncherHall`、`DevicePediaView`、`SchematicPopoutView`、`WorkbenchBottomDock`、`IoMappingModal`、`HmiWorkbenchModal` 中非滚动外框/分栏壳体的 `overflow-hidden` 替换为 `overflow-clip`（保留真实可滚容器如 `ScrollArea` / `InteractiveSchematicView` 视口的 `overflow-auto`），彻底杜绝 Chromium `scrollIntoView` / 焦点滚动将 40 px 顶栏或分栏滚偏出画。
- **原子 `.autosave` 续接草稿（`apps/desktop/electron/project-storage.ts`、`main.ts`、`preload.ts`、`apps/desktop/src/store/workbench-store.ts`）：**
  - 在 Electron 主进程新增 `autosave:save` / `autosave:load` / `autosave:clear` IPC，在 `app.getPath('userData')` 下采用临时文件 + `renameSync` 原子写入 `.autosave.json`（含损坏回退校验），替代 `localStorage` 存储整份 `projectSnapshot`（保留 `localStorage` 仅存轻量索引及浏览器预览回退），杜绝 `localStorage` 5 MB 配额溢出与半截写入损坏。

### R8b-3. 全量场景无头通关门禁（8 项电工 + 20 项 PLC 自动化）
- 新增全量无头通关自动化回归测试（如 `packages/sim-worker/src/full-curriculum-e2e.test.ts`），直接纳入 `pnpm test:unit` 与 GitHub Actions CI：
  - **全部 8 项电工实验（`E-01..E-08`）+ `VFD-BENCH`：** 用真实 `SimKernel` 逐项验证标准参考接线闭环通关、典型**电气等效接线**通关、以及排故注障→万用表测压→断电修复→合闸复测→工单 `100` 分通过全链路；
  - **全部 20 项 PLC 自动化场景（`A-01..A-20`）：** 用真实 `SimKernel` + 内置软 PLC 示范程序跑满完整工艺周期，断言推进有效物理动作/完成周期、`activeAlarms.length === 0`（零安全联锁误报）、且所有输入/输出通道无 `NaN / Infinity`。

### R8b 回归测试点
- 扩展 `apps/desktop/electron/sidecar-supervisor.test.ts`：持续高吞吐写入 `stdout/stderr` 不死锁、限长日志截断、意外退出事件触发。
- 扩展 `apps/desktop/electron/project-storage.test.ts`：原子 `.autosave` 写入/读取/损坏容错/清空。
- 新增 `apps/desktop/src/phase-b-runtime-stability.test.ts`：Worker 崩溃 reject 挂起 RPC + 熔断重连、离线外网拦截 URL 白名单函数单测、导线障碍盒避障与后置硬钳位单测、端子遮挡射线过滤单测。
- 新增 `packages/sim-worker/src/full-curriculum-e2e.test.ts`：8 项电工（含等效接线与排故）+ 20 项自动化全量无头通关。

---

## 4. 批次 R8c：3D 元器件资产 4 视角 QA 巡检与百科体验深化

> **硬红线：** 严格遵守「原厂免费 STEP CAD / `MIT / CC0 / CC-BY` 公开资产优先，禁止从零手工建模或用基础几何体冒充元器件」，所有新增/替换来源与 SHA-256 必须同步登记于 `assets-pipeline/sources-manifest.json` 与 `THIRD_PARTY_NOTICES.md`。

### R8c-1. 38 件百科模型 4 视角离线 QA 巡检图集
- 新增离线 QA 图集生成脚本 `assets-pipeline/scripts/render-pedia-qa-atlas.mjs`（或 `.ts`）：
  - 离线批量渲染全部 38 件 `.pedia.glb`（及重点柜内辅助件如 `rectifier-vc`、`resistor-r`）的 **4 视角拼图**：「正面正视 / 45° 轴测 / 70% 爆炸拆解 / 端子锚点 `TERM__*` 叠加」，按页输出 PNG 图集至临时验收目录（不入长期仓）；
  - 逐页调用读图工具人工核验并输出问题清单，重点排查：
    1. **外形错配：** 优先核查并替换 `assets-pipeline/sources-manifest.json` 中已确认用开关电源替代的 `rectifier-vc`（`Switching power supply.step`）及 `meter-tachometer`（`barcode-handheld-scanner.glb`）等疑似代用模型，选用原厂免费 `STEP` CAD 或 `CC0/CC-BY` 真实外形模型；
    2. **朝向、比例、端子锚点偏差、穿模与素白发灰清单。**

### R8c-2. CAD 语义拆解 + 工业 PBR 配色 + 透明罩分层 + 离线字体丝印
- **CAD 子件语义拆解（`assets-pipeline/scripts/process-assets.ts`）：**
  - 参照现有 `motor-cad-named` 与 `vfd-cad-named` 策略，排查高频重点元器件（`mcb-3p`、`contactor-ac`、`relay-ka`、`thermal-relay-fr`、`timer-kt`、`plc-s7-1214c`、`plc-fx3u`、`push-button-sb`、`cylinder-double`、`valve-5-2` 等）原始 STEP/GLB 的真实 CAD 子网格命名与几何层次，为其补齐语义分桶拆解（外壳、底座、动触头/衔铁、线圈/铁芯、散热片/端盖等）；
  - 对原厂确为单壳体不可分 STEP 的元器件，在 `packages/training-packs/src/device-pedia-catalog.ts` 如实标记 `supportsExplosion: false`（一体式结构，配合新增的三轴剖切面查看），不强行做几何切片假拆。
- **工业实物 PBR 配色与透明罩分层（`assets-pipeline/scripts/process-assets.ts` & `device-pedia-viewport.ts`）：**
  - 为素白无贴图 STEP 外壳建立按元器件类型/部件语义校准的工业 PBR 色值、金属度与粗糙度映射（如西门子浅灰/青绿盖板、三菱深灰/红标、施耐德/ETI 工程塑料哑光灰、黄铜/镀镍导电件、漆包铜线圈、铸铁蓝灰电机壳体）；
  - 对透明罩类零件（中间继电器 `KA` 透明罩、指示灯罩、光电传感器镜片等）在管线与渲染端配置合理的 `transparent`、`opacity`、`depthWrite = false` 与 `renderOrder` 分层，确保内部线圈/触点/发光体透壳清晰可见、无深度排序错乱。
- **3D 面板离线字体丝印与各向异性过滤（`packages/scene-3d/src/visuals/industrial-polish.ts`）：**
  - 改写 `createDeviceFaceplateMesh`（及 `training-room-viewport.ts` 标牌贴图），等待仓库离线内置的 `JetBrains Mono Variable` 与 `Noto Sans SC Variable` 经 `document.fonts.ready` 就绪后再绘制/重绘 Canvas 丝印，避免首帧回退为锯齿系统等宽字，并按 `renderer.capabilities.getMaxAnisotropy()` 启用高各向异性过滤（`>= 8` 上限封顶）。

### R8c-3. 3D 元器件百科查看器升级（`DevicePediaView` & `device-pedia-viewport.ts`）
- **XYZ 三轴剖切面（Clipping Plane）：**
  - 在 `packages/scene-3d/src/viewport/device-pedia-viewport.ts` 开启 `renderer.localClippingEnabled = true`，支持 X / Y / Z 三轴独立剖切开关、剖切位置滑块（`-100%..100%`）与方向翻转，并同步作用于模型本体与 CAD 边线，与现有爆炸拆解、外壳透视、模拟动作无缝协同（切器件或点击复位自动归零）；
  - 在 `apps/desktop/src/components/DevicePediaView.tsx` 遵循 `DESIGN.md` 单行紧凑视口控制条原则，通过 `Popover`（shadcn 原语，不撑破单行工具条）收纳「三轴剖切」控制控件。
- **可选实物参考图双视图（严格开源合规）：**
  - 如在百科知识面板补充「3D 交互 / 实物参考」切换，仅筛选 `CC0 / CC-BY / CC-BY-SA` 自由许可高清 `.webp` 离线打包至仓库资产目录，并在 `THIRD_PARTY_NOTICES.md` 完整登记作者、许可证、原链与 SHA-256（无零风险自由许可图源的条目保持纯 3D 视图，绝不引入版权不明图片）。
- **同步更新活规格：** 同步更新 `docs/specs/feature-device-pedia.md` 中关于三轴剖切面与真实 CAD 拆解边界的终态描述。

---

## 5. 客观验收门槛（R8 全阶段收口门禁）

| 验收项 | 量化门槛 | 校验方式 |
| :--- | :--- | :--- |
| [x] **R8a 30 Hz 性能雪崩清零** | 运行态连续 60 帧 30 Hz 快照下 `rebuildWireMeshes` 仅调用 1 次；`tubeEditDraft` 输入不被快照清空；弹窗 IPC 监听仅注册 1 次且推送 `<= 10 Hz` 去重；万用表轮询 `<= 10 Hz`；视口 `onTerminalHover / onAutomationTagsUpdate` 零冗余推送 | 定向单测 + 实机验证 |
| [x] **R8a 排故状态机与并查集判对** | 首次测压未修复前 `ts_repair` 保持 `active`；等效接法 `wrongWireIds === []` 且通过排故验机；`E-02 / E-03 / E-04 / E-05 / E-07 / E-08` 验机里程碑正确锁存并在改线/切场景后清零 | 定向单测 + 实机交互 |
| [ ] **R8b 运行稳定性与外网硬拦截** | Worker 崩溃自动 reject + 熔断重建；Sidecar 持续写 `stdout/stderr` 零死锁；离线外网请求 100% 阻断并记录日志；独立原理图切场景标题同步；壳体全面 `overflow-clip` 防滚偏；`userData` 原子 `.autosave` 读写与损坏恢复通过 | 单元/集成测试 + 实机 |
| [ ] **R8b 3D 接线体验与 8+20 通关门禁** | 3D 导线绕过已装器件包围盒且不穿背板/台面；端子拾取经外壳遮挡过滤 + 4 px 滞后防抖；`full-curriculum-e2e.test.ts` 覆盖全部 8 项电工（含等效接法/排故）与 20 项 PLC 场景零报警全绿 | Vitest + `1280×720` 实机 |
| [ ] **R8c 38 件 4 视角 QA 与百科升级** | 38 件 `.pedia.glb` 完成 4 视角拼图逐页读图核验，错配模型已换源并登记 `THIRD_PARTY_NOTICES.md`；重点元器件具备真实 CAD 语义拆解/工业 PBR/透明罩分层与离线字体丝印；百科 XYZ 三轴剖切面可用且 `pnpm validate:assets`、`p95 <= 300ms` 全绿 | QA 图集读图 + `validate:assets` + `verify:coi` |
| [ ] **双主题视觉验收与全量云端 CI** | `1280×720` Light / Dark 双主题实机截屏逐张读图通过（大厅、电工工作台、底部原理图/万用表、PLC 岛台、3D 百科含剖切态）；`check_docs.py --root . --check-code-refs`、`check_ui_deps.py --root .` 与 GitHub Actions `.github/workflows/ci.yml` 全部全绿 | 本机读图 + 云端 CI |

---

## 6. 阶段归档与 P5 衔接

`R8` 全部验收门槛达成后：
1. 将本文件归档至 `docs/plan/archive/R8-perf-topology-stability-and-3d-assets.md`，在 `docs/plan/ROADMAP.md` 将 `R8` 标记为 `已完成`；
2. 恢复起草 `P5`（实训室真机靶机联调、低配核显调优与 NSIS 纯离线安装包交付）至 `docs/plan/current-phase.md`；
3. 运行 `python scripts/check_docs.py --root . --check-code-refs` 确认 `0 FAIL`。
