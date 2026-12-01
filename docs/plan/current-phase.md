# 当前阶段工作单：P1 桌面工作台外壳、双视角视口与流式本地录屏

> 本阶段验收确认后，重命名归档至 `docs/plan/archive/P1-desktop-workbench-and-recorder.md`，同步更新 `docs/plan/ROADMAP.md`，再将 `P2` 阶段任务单写入本文件。

## 1. 阶段目标

落地离线桌面工作台完整外壳与核心基础交互：在 `app://` 跨域隔离宿主下实现启动大厅与适配 `1440×900` / `1280×720` 视口的实训工作台骨架，构建 `FPS 漫游 / 工位聚焦` 双模式相机与纯键盘无障碍焦点环，完整实现 `★(1)` 分片流式本地 WebM 录屏及纯 Node Buffer 原地 EBML `Duration + Cues` 封尾修头器，并打通 `.plcproj` 工程存档原子读写与校验闭环。

## 2. 任务清单

1. **`★(1)` 分片流式本地录屏与 EBML 封尾修头（关联 `docs/specs/feature-workbench-and-tools.md` F-204）**
   - 实现 `apps/desktop/electron/webm-ebml-patcher.ts`：零新增依赖流式解析未知大小 `Segment` 与 `Cluster` 偏移，生成含 `SeekHead`、精确浮点 `Info.Duration` 及关键帧 `Cues` 索引的完整可拖动 `.webm` 文件（流式分块拷贝，不将整段视频载入内存）。
   - 完善 `apps/desktop/electron/recorder-writer.ts`：接入 `< 100 MiB` 磁盘剩余空间保护（`disk_space_exhausted` 时安全封尾已录分片）、停止时调用 EBML 修头器并弹出 `<实训项目名>_<YYYYMMDD_HHmmss>.webm` 保存框落盘。
   - 在 `apps/desktop/electron/main.ts` 与 `preload.ts` 暴露完整录屏 IPC（创建会话、分片落盘、停止修头与导出），渲染端实现 `MediaRecorder.start(2000)` 流式推送、麦克风缺失自动静音降级（`partial` 琥珀提示）、`1080p@30fps` / `720p@24fps` 清晰度切换与鼠标点击波纹高亮。
2. **`.plcproj` 工程存档原子读写与离线文件桥（关联 `docs/specs/domain-and-contracts.md`、`feature-workbench-and-tools.md` AC-5）**
   - 实现 `apps/desktop/electron/project-storage.ts`：基于 `@plc-sim/core` `PlcProjectSchema` 与 `migratePlcProject` 提供原子写盘（临时文件+重命名）与版本校验读取，对接 Electron 原生打开/保存对话框。
3. **双视角三维视口、键盘焦点环与 `.glb` 加载底座（关联 `feature-workbench-and-tools.md` F-201、`stack-and-rules.md` 3D 资产红线）**
   - 实现 `packages/scene-3d/src/camera/dual-camera.ts`：第一视角漫游（`W/A/S/D` 方向键 `2.2 m/s`、房间与工位 AABB 碰撞阻挡、右键环视）与工位聚焦（`250ms` 平滑过渡、`prefers-reduced-motion` 下 `0ms`、`Escape` 精确复原至进入聚焦前的站立位误差 `<= 0.01m`）。
   - 实现 `packages/scene-3d/src/interaction/keyboard-focus.ts`：工位聚焦态 `Tab` / `Shift+Tab` / 方向键循环高亮可见元器件及 `TERM__*` 端子、`Enter` 选定起止端子。
   - 实现 `packages/scene-3d/src/loader/glb-loader.ts`：接入 `Three.js GLTFLoader` + `MeshoptDecoder`，解析 `.glb` 中的 `TERM__*` / `MOUNT__DIN35` / `PIVOT__*` / `PART__*` / `EMIT__*` 语义锚点；视口仅加载真实 `.glb` 资产与基础实训室空间框架，严禁用简陋方块冒充工业元器件。
4. **启动大厅、实训工作台 UI 外壳与 `1280×720` 布局护栏**
   - 在 `apps/desktop/src/` 实现启动大厅（`3.2.1 ▲` 元器件百科入口、`E-01..E-08` 电工实训清单、`A-01..A-20` PLC 自动化场景清单、打开 `.plcproj`）与实训工作台（44px 顶栏含常驻录屏条、可折叠左右面板与中央 Three.js 视口，严格确保 `1280×720` 下双侧展开时中央视口净宽 `>= 640px` 且无横向溢出）。
   - 升级 Electron 冒烟校验（`verify:coi`）同时在 `1280×720` 窗口下实测 `crossOriginIsolated`、WASM 编译与工作台中央视口净宽 `>= 640px`、零横向滚动条。

## 3. 客观验收门槛（Acceptance Gates）

- [ ] **`★(1)` EBML 封尾修头与磁盘保护单测通过：** 针对流式无时长/无索引 WebM 样本执行修头后，独立解析验证 `Segment` 有限字节长度、`SeekHead` 偏移有效、`Info.Duration` 有限且误差 `<= 1.5s`、`Cues` 全部精准命中对应 `Cluster` 起始字节；模拟剩余空间 `< 100 MiB` 时触发 `disk_space_exhausted` 并安全保留已录片段。
- [ ] **双视角相机与键盘焦点单测通过（AC-3）：** 断言漫游速度 `2.2 m/s` 与碰撞不穿墙、聚焦切换时间（正常 `250ms` / `reduced-motion` `0ms`）、按 `Escape` 恢复原漫游位置与朝向误差 `<= 0.01m`，以及 `Tab`/`Enter` 键盘端子循环拾取。
- [ ] **`.plcproj` 存档往返一致性单测通过（AC-5）：** 含元器件装配、导线网表、电机连片状态与加密故障包的工程原子保存后重新加载，结构与字段 100% 无损一致，非法或未来版本被准确拦截。
- [ ] **GitHub 云端 CI 全栈与 `1280×720` Electron 冒烟全绿：** 云端 CI 执行 `check_docs.py`、`pnpm typecheck`、`pnpm test:unit`、`pnpm validate:assets`、`pnpm verify:coi`（验证 `app://` `COOP/COEP` + WASM 编译 + `1280×720` 双侧栏展开中央视口净宽 `>= 640px` 无横向溢出）及 `dotnet test` 退出码全部为 `0`。
