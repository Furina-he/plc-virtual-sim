# 实战防坑与环境约束清单（Pitfalls & Constraints）

> **用途：** 记录本项目客观存在的机房运行环境与工业 PLC 软硬件约束，以及开发联调中真实踩过的底层暗坑。最关键的约束同步提炼至根目录 `AGENTS.md`。

## 1. 运行环境与外部资产约束

1. **院校机房离线与普通学生权限约束：**
   - 目标机房普遍处于断网内网、还原卡保护环境，且学生日常登录为非管理员标准账户（Standard User，无权执行 `net stop` 停止占用 `TCP 102` 的西门子 `S7DOS` 系统服务，也无权修改注册表）。系统部署级服务必须在管理员安装阶段预置，运行期诊断提示须区分当前用户权限。
2. **西门子与三菱 PLC 软硬件客观机制约束：**
   - **三菱 `X / Y` 八进制编址：** 三菱 FX 系列输入 `X` 与输出 `Y` 为纯八进制（`X000..X007, X010..X017`，无 `8/9`），而辅助继电器 `M` 与数据寄存器 `D` 为十进制，点位递增与校验严禁混用。
   - **32位 `MX Component v4` 架构与线程约束：** 存量机房常见的 `MX Component v4` 仅提供 32位 (`x86`) `ActUtlType` COM 组件，且不支持多线程并发调用；必须隔离在独立 `x86` 子进程的单一 `[STAThread]` 队列中串行执行。
   - **实体真机硬件输入扫描覆盖约束：** 连接真实西门子 `S7-1200/1500` 或真实三菱 `FX` 硬件时，CPU 每个扫描周期初会用物理空悬端子电平 `0` 覆盖板载 `%I0.0~I1.7`（及 S7-1200 板载模拟量 `IW64/IW66`）与物理 `X000~X017`。虚拟传感器默认走无板载冲突的真机偏移地址模板（西门子 DI `I10.0+`、AI `IW96+`；三菱 DI `M100+` 或 `X100+`），并在地址解析器中对真机模式下的板载冲突地址发出内联告警。
   - **`PLCSIM Advanced` 机型覆盖边界：** `V1.0~V7.0` 仅支持 `S7-1500`；`V8.0+` 始支持新一代 `S7-1200 G2`；经典一代 `S7-1200 (G1)` 仿真须走标准版 `S7-PLCSIM` 配合桥接服务与免硬件刷新模板工程。
3. **局域网真实工业设备保护约束：**
   - 实训室局域网可能挂载真实带电的电机与气动台，任何单元与自动化集成测试必须使用内存态 Mock 驱动，严禁向外部 IP 或宿主机真实 COM 驱动发起连接。

## 2. 实测暗坑记录

1. **glTF `baseColorFactor` 线性空间误填 sRGB 导致 CAD 器件发白失真（R8c）：**
   - **现象：** 无贴图原厂 STEP 经转换后在亮色视口（`#f4f4f5`）下呈现惨白素模轮廓，`RAL 7035` 外壳与白底融为一体。
   - **根因：** glTF 2.0 规范要求 `baseColorFactor` 存储 **线性 RGB** 而非 sRGB；直接写入 `0.78~0.85` 经伽马编码后对应 sRGB `#e4e7ec` 近乎纯白。
   - **固定做法：** 在 `assets-pipeline/scripts/process-assets.ts` 中一律使用真实线性色值（如 `RAL 7035` 对应 `[0.42, 0.46, 0.50]`、西门子/三菱深灰对应 `[0.045, 0.055, 0.068]`），对透明防尘罩/灯罩配置 `alphaMode: 'BLEND'` 并在渲染端配齐 `depthWrite = false` 与 `renderOrder = 2`。
2. **`30 Hz` 仿真快照直推 React 根组件触发 3D 导线重建雪崩（R8a）：**
   - **现象：** `SimWorker` 每 `33 ms` 推送含新引用 `wireInstances` 的快照至 `WorkbenchShell`，导致每帧销毁重建 3D `TubeGeometry`、清空线号管输入草稿并高频重绑弹出窗 IPC。
   - **固定做法：** 经 `sim-telemetry-store.ts` 拆离低频稳定引用 `topologyWires` 与 `<= 10 Hz` UI 切片，3D 视口在 Worker 订阅回调中 `30 Hz` 直推，并在 `syncWires` 入口通过拓扑签名守卫跳过无变更重建。
3. **Windows 子进程管道未排空导致 `.NET` Sidecar 握手后死锁（R8b）：**
   - **现象：** Electron 主进程在 `sidecar-supervisor.ts` 握手完成后调用 `rl.close()`，随后 `.NET` Sidecar 持续写日志占满 Windows 匿名管道缓冲区而阻塞挂起。
   - **固定做法：** 握手完成后立即挂载持续消费监听排空 `stdout / stderr` 并写入限长环形日志缓冲，同时监听非主动退出事件推送 UI 断线告警。
4. **单实体 STEP 器件强行切三角面伪造爆炸与 `overflow-hidden` 焦距滚偏（R8b / R8c）：**
   - **现象：** 单实体原厂 STEP 强行按质心切片会出现锯齿断口；非滚动外壳使用 `overflow-hidden` 时 Chromium 焦点 `scrollIntoView` 会把 `40px` 顶栏滚偏出画。
   - **固定做法：** 仅真实多部件 CAD 启用 `supportsExplosion: true`，单实体器件诚实标为一体式并配合 XYZ 三轴实时剖切检视；非滚动页面壳体统一使用 `overflow-clip`。
5. **Electron 无边框标题栏 `flex-1` 容器整块挂 `.app-no-drag` 吞噬窗口拖动区（R9 定位）：**
   - **现象：** 在 `titleBarStyle: 'hidden'` + `titleBarOverlay` 下，独立原理图对照窗（`SchematicPopoutView.tsx`）及主窗口标题栏看似有大段空白，实际鼠标按住无法拖动整个窗口。
   - **根因：** `apps/desktop/src/components/AppTitleBar.tsx` 将左侧 `flex-1` 伸展容器与右侧容器整块加上了 `.app-no-drag`（`-webkit-app-region: no-drag`），仅剩数像素 `gap` 暴露 `.app-drag-region`。
   - **固定做法：** 仅对实际可交互按钮/输入框/菜单触发器应用 `.app-no-drag`（静态标题与徽章保持可拖动），并在左右槽位之间保留显式 `min-w-6 flex-1 self-stretch` 空白拖动垫片。
6. **S7-1200 (G1) 仿真误填内部 CPU IP、`S7DOS` 冒充 `102` 就绪及传输断开误报「连续 3 周期无响应」（2026-12-08 现场实测定位）：**
   - **现象：** 选择 `S7-1200 (G1) · NetToPLCSim` 并填入仿真 CPU 内部 IP `192.168.0.1` 后，后台按普通以太网目标把流量发往有线网卡上的 `192.168.0.1:102`；同时本机 `0.0.0.0:102` 实际由 `s7oiehsx64.exe`（`S7DOS Help Service`）监听而非 `NetToPLCSim`，仅凭 TCP `connect(127.0.0.1:102)` 探测返回 `true` 无法分辨；断线时又统一把 `missedCycles` 置为 `3` 并覆盖原始底层异常。
   - **固定做法：** ① 前端 G1 通道显式标注「NetToPLCSim 监听地址」并提示仿真 CPU 内部 IP 填在 NetToPLCSim 中，对非本机地址就地告警拦截；② `.NET` Sidecar 通过免管理员 `GetExtendedTcpTable` 读取 `TCP 102` 真实监听进程名与 PID，严格区分 `s7dos`（`s7oiehsx64`）与 `nettoplcsim` 并拦截 G1 非本机目标；③ `PlcBridgeSession` 严格区分 `transport_disconnected` 与真实连续丢帧/墙钟 `watchdog_timeout_frozen`，锁定保留首次底层异常（`firstError`）与失败阶段（`failureStage`），并在 UI 分四步展示本机后台、NetToPLCSim、S7 握手与周期读写状态。
7. **S7-1200 (G1) NetToPLCSim 握手成功后首周期 I/O 触发 `previous_cycle_still_in_flight` 60 ms 误冻结（2026-12-11 现场实测定位）：**
   - **现象：** `A-03` 场景连本机 `127.0.0.1:102`（NetToPLCSim + S7-PLCSIM V16），S7 握手正常完成（`178 ms`）且 Sidecar 零异常日志，但在 `20 ms` 周期下首次同步尚未返回即连丢 3 周期并报 `watchdog_timeout_frozen (previous_cycle_still_in_flight)` 冻结，`syncedCycleCount = 0`。
   - **根因：** ① `PlcBridgeSession.startCycleLoop()` 按 `20 ms` 固定 `setInterval` 盲目重入 `exchangeCycleOnce()`，每次遇到在途首包都计入 `missedCycles` 并在第 3 次（`60 ms`）硬冻结，绕过了 `watchdogTimeoutMs`；② `X64PlcDrivers.SyncSiemensIo` 在首周期与周期全刷时逐点串行调用 `plc.WriteBit()`（`A-03` 首周期需 5 次串行 S7 往返，`A-19` 达 16 次），经 NetToPLCSim 转发后轻松超过 `60 ms`；③ 早期修复曾出现稳态看门狗偏宽、冻结未中止 Sidecar 排队写入、`STOP` 心跳消耗首包预热、暂停复用 `tick` 及 S7 多点写部分成功误重试等次生问题。
   - **固定做法：** ① `PlcBridgeSession.startCycleLoop()` 采用单飞背压并区分 `syncedRunCycleCount`（`STOP` 心跳不消耗首包预热），将单次请求超时与当前看门狗窗口严格对齐（直连以太网稳态 `500 ms` / 首包 `1500 ms`，仿真桥接稳态 `800 ms` / 首包 `2000 ms`，TCP 断链仍 `< 60 ms` 急停），且锁定保留会话内首次异常；② 进入冻结态时客户端立即发送 `session_freeze` 并关闭 WebSocket，`.NET` Sidecar（x64/Mx86）并发接收并即刻中止该代次写入与丢弃排队帧；③ `WebSocketPlcBridgeAdapter` 为每帧 `0x01` 注入独立单调递增 `wireSeq`（暂停步进时 `tick` 不变也能精准拦截迟到回包）；④ `SyncSiemensIo` 使用 `plc.Write(DataItem[])` 按每 PDU `<= 8` 点批量合帧写 DI/AI（仅在执行前 PDU 拒绝时回退串行，严禁对 `AggregateException` 部分成功整批重写）并与 CPU 轮询错峰，全驱动统一输出首周期/慢周期真实读写计数日志。
