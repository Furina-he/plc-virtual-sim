# 已归档阶段工作单：R8 P5 前核心性能治理、电气拓扑升级、稳定性加固与 3D 资产深化

> 状态：已完成（归档自 `docs/plan/current-phase.md`）。按 **`R8a → R8b → R8c`** 三批次顺序完成全部交付与回归单测，并通过本机 `1280×720` Light / Dark 双主题实机读图验收、42 件三维模型 4 视角 QA 图集巡检、`pnpm validate:assets`（106 项生产资产）与 GitHub Actions 云端全量 CI。

---

## 1. 阶段交付摘要（R8a → R8c）

- **R8a（30 Hz 性能雪崩清零、排故状态机修复与电气拓扑并查集）：**
  - 新增 `apps/desktop/src/store/sim-telemetry-store.ts`，将低频稳定引用 `topologyWires` 与 `<= 10 Hz` UI 切片和 30 Hz 3D 直推彻底解耦；`syncWires` 增加 `computeWireMeshSignature` 签名守卫、`tubeEditDraft` 防清空、弹窗 `createPopoutSyncController` 稳定注册与 `<= 10 Hz` 去重、万用表限频 `<= 10 Hz`、视口 `onCameraChange / onTerminalHover / onAutomationTagsUpdate` 去重守卫；
  - 在 `packages/sim-worker/src/index.ts` 与 `guidance-engine.ts` 修复「首次测压未修先判已修复」状态机缺陷（内核维护 `hasValidRepairAction`、`measuredPostRepairRevision` 与 `allFaultsCleared` 四态）；
  - 新增 `packages/core/src/model/electrical-topology.ts` 并查集等价判对工具与 `apps/desktop/src/guidance/verification-milestones.ts` 多工况验机里程碑锁存，全面替换 `SimKernel`、`guidance-engine` 与 `InteractiveSchematicView` 的逐边死板比对。
- **R8b（运行稳定性、3D 导线避障防穿透、壳体治理与 8+20 无头通关门禁）：**
  - `sim-client.ts` / `sim.worker.ts` 增加崩溃 `reject` + 熔断重连与 `accumulatorMs` 复位；`sidecar-supervisor.ts` 在握手后持续排空 `stdout/stderr` 杜绝 Windows 管道写满死锁并推送意外退出告警；`electron/main.ts` 落地离线外网请求硬拦截与独立原理图窗口切场景标题/主题同步；
  - 3D 导线路由引入器件包围盒 `DeviceObstacleBox[]` 避障与 `CatmullRomCurve3` 采样点后置硬钳位，端子拾取增加外壳遮挡射线过滤与 `4 px` 悬停防抖；非滚动页面壳体全面改用 `overflow-clip`；Electron 主进程落地 `userData` 原子写入 `.autosave.json`；
  - 新增 `packages/sim-worker/src/full-curriculum-e2e.test.ts`，在 CI 中全自动验证全部 8 项电工实验（标准接线 + 等效接线 + 排故全链路）与全部 20 项 PLC 自动化场景完整周期零报警通过。
- **R8c（42 件三维模型 4 视角 QA 巡检、CAD 语义拆解/工业 PBR/透明罩分层、离线字体丝印与 XYZ 三轴剖切）：**
  - 新增离线 4 视角巡检脚本 `assets-pipeline/scripts/render-pedia-qa-atlas.ts`，完成全部 38 件 `.pedia.glb` 与重点柜内件 4 视角图集逐页读图核验；替换外形错配的 `rectifier-vc`（换源 Innerscene `CC0-1.0` 四器件功率整流滤波板）与 `meter-tachometer`（换源 Micro-Epsilon 原厂免费 `STEP` 双光口激光测速仪 `optoNCDT ILR1171-125`），修正 `alarm-seg7-beacon`、`meter-clamp`、`limit-switch-sq`、`valve-5-2`、`cylinder-double` 朝向，并同步登记 `assets-pipeline/sources-manifest.json` 与 `THIRD_PARTY_NOTICES.md`；
  - 在 `assets-pipeline/scripts/process-assets.ts` 中移除单实体锯齿切片逻辑、为 12 类真实多部件 CAD 装配体补充语义分桶拆解器，在 `device-pedia-catalog.ts` 对单实体 STEP（`selector-switch-sa`、`sensor-photo-diffuse`、`sensor-pressure`、`terminal-block-xt`）诚实标记 `supportsExplosion: false`；修复 glTF 线性空间 `baseColorFactor` 发白缺陷并为 `relay-ka` 透明防尘罩、`indicator-lamp`、`alarm-seg7-beacon` 四色透光灯罩及激光镜头配置 `BLEND` + `depthWrite = false` / `renderOrder = 2` 分层渲染；
  - 升级 `industrial-polish.ts` 与 `training-room-viewport.ts` 为 2x HiDPI 离线 `JetBrains Mono Variable` / `Noto Sans SC Variable`（`document.fonts.ready` 自动重绘 + `<= 8` 各向异性过滤）丝印贴图；
  - 在 `device-pedia-viewport.ts` 与 `DevicePediaView.tsx` 落地 XYZ 三轴实时剖切面（`localClippingEnabled = true`、模型本体与 CAD 边线联动、单行工具条 `Popover`、切换器件与复位自动归零），同步更新 `docs/specs/feature-device-pedia.md` 与 `docs/lessons/pitfalls.md`。

---

## 2. 客观验收门槛（全部通过）

| 验收项 | 量化门槛 | 校验方式 |
| :--- | :--- | :--- |
| [x] **R8a 30 Hz 性能雪崩清零** | 运行态连续 60 帧 30 Hz 快照下 `rebuildWireMeshes` 仅调用 1 次；`tubeEditDraft` 输入不被快照清空；弹窗 IPC 监听仅注册 1 次且推送 `<= 10 Hz` 去重；万用表轮询 `<= 10 Hz`；视口 `onTerminalHover / onAutomationTagsUpdate` 零冗余推送 | 定向单测 + 实机验证 |
| [x] **R8a 排故状态机与并查集判对** | 首次测压未修复前 `ts_repair` 保持 `active`；等效接法 `wrongWireIds === []` 且通过排故验机；`E-02 / E-03 / E-04 / E-05 / E-07 / E-08` 验机里程碑正确锁存并在改线/切场景后清零 | 定向单测 + 实机交互 |
| [x] **R8b 运行稳定性与外网硬拦截** | Worker 崩溃自动 reject + 熔断重建；Sidecar 持续写 `stdout/stderr` 零死锁；离线外网请求 100% 阻断并记录日志；独立原理图切场景标题同步；壳体全面 `overflow-clip` 防滚偏；`userData` 原子 `.autosave` 读写与损坏恢复通过 | 单元/集成测试 + 实机 |
| [x] **R8b 3D 接线体验与 8+20 通关门禁** | 3D 导线绕过已装器件包围盒且不穿背板/台面；端子拾取经外壳遮挡过滤 + 4 px 滞后防抖；`full-curriculum-e2e.test.ts` 覆盖全部 8 项电工（含等效接法/排故）与 20 项 PLC 场景零报警全绿 | Vitest + `1280×720` 实机 |
| [x] **R8c 38 件 4 视角 QA 与百科升级** | 38 件 `.pedia.glb` 与重点柜内件完成 4 视角拼图逐页读图核验，错配模型已换源并登记 `THIRD_PARTY_NOTICES.md`；重点元器件具备真实 CAD 语义拆解/工业 PBR/透明罩分层与离线字体丝印；百科 XYZ 三轴剖切面可用且 `pnpm validate:assets`、`p95 <= 300ms` 全绿 | QA 图集读图 + `validate:assets` + `verify:coi` |
| [x] **双主题视觉验收与全量云端 CI** | `1280×720` Light / Dark 双主题实机截屏逐张读图通过（大厅、电工工作台、底部原理图/万用表、PLC 岛台、3D 百科含剖切态）；`check_docs.py --root . --check-code-refs`、`check_ui_deps.py --root .` 与 GitHub Actions `.github/workflows/ci.yml` 全部全绿 | 本机读图 + 云端 CI |
