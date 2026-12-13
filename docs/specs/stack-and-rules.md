# 技术栈与项目规约

<!-- 只维护当前生效的技术选型、许可证边界与核心工程约定；历史选型对比见 docs/adr/001-tech-stack-and-oss-reuse.md 与 docs/adr/007-ui-architecture-and-interaction-overhaul.md。 -->

## 1. 技术栈与关键依赖（核实日期：2026-12-05）

软件本体直接集成的开源代码与运行时库严格限定为 `MIT`、`Apache-2.0`、`BSD`、`ISC` 宽松协议，离线字体允许 `SIL OFL 1.1`（严禁引入外部 `GPL/AGPL`、`CC-BY-SA` 传染性源码/图元或无许可证第三方仓库代码；团队自有姊妹仓 `Furina-he/virtual` 经项目所有者授权可跨仓复用交互设计与原理图/落点架构思路，详见 `docs/adr/006-schematic-and-workbench-ux-overhaul.md`；`NetToPLCSim` 遵循 LGPLv3 仅作为独立外部桥接进程托管调用，不静态合并源码）。

| 层级 / 职责 | 选型（每项能力唯一指定） | 锁定主版本 | 许可证 | 选型与兼容性要点 |
| :--- | :--- | :--- | :---: | :--- |
| **桌面宿主与打包** | `electron` + `electron-vite` + `electron-builder` | `^45.0` / `^6.0` / `^26.0` | MIT | 内置锁定 Chromium 与 D3D11 ANGLE，兼容无外网 Win10 LTSC 机房；`electron-vite 6` 原生对接 Vite 8；支持独立原理图对照弹窗 |
| **Node 与工作区** | `Node.js LTS` + `pnpm` | `>=22.12` / `10.x` | MIT | 满足 `electron-vite 6` 最低运行时要求；采用 `pnpm-workspace.yaml` 隔离多包依赖 |
| **前端与样式引擎** | `vite` + `@vitejs/plugin-react` + `react` + `typescript` + `tailwindcss` + `@tailwindcss/vite` | `^8.4` / `^6.0` / `^19.0` / `^6.0` / `^4.x` / `^4.x` | MIT / Apache-2.0 | Tailwind CSS v4 驱动统一设计令牌与紧凑桌面排版；`@vitejs/plugin-react ^6.0` 适配 Vite 8 |
| **UI 组件源码层** | `shadcn/ui`（**Nova 风格 · Radix 底座**）+ `radix-ui` + `class-variance-authority` + `clsx` + `tailwind-merge` | `radix-ui ^1.x` / `cva ^0.7` | MIT / Apache-2.0 | 组件源码经 `pnpm dlx shadcn add` 拷入 `apps/desktop/src/components/ui/` 完全可控维护；`tw-animate-css` 仅允许在 `components/ui/` 内部使用 |
| **图标、动效、布局、拖拽与快捷键** | `lucide-react` + `motion` + `react-resizable-panels` + `@dnd-kit/core` + `@dnd-kit/sortable` + `react-hotkeys-hook` | `^1.x` / `^12.x` / `^4.x` / `^6.x` / `^10.x` / `^5.x` | ISC / MIT | 工业线性图标、业务层因果动效（`motion/react`）、可调停靠分栏、DOM 拖拽（HMI 组态、I/O 绑定及元件/3D 仪表托盘拖放上台）与作用域隔离快捷键 |
| **命令、通知与离线字体** | `cmdk` + `sonner` + `@fontsource-variable/noto-sans-sc` + `@fontsource-variable/jetbrains-mono` + `dseg` (`DSEG7 Classic`) | `^1.1` / `^2.x` / `^5.3` / `^5.3` / `^0.46` | MIT / SIL OFL 1.1 | `cmdk` / `sonner` 通过 shadcn `Command` / `Sonner` 使用（业务统一走 `notify()`）；与 `virtual` 同源全量离线字体内置随包（`R7` 落地并登记于 `THIRD_PARTY_NOTICES.md`，按需评估 CJK 子集包体） |
| **3D 渲染与模型解压** | `three` + `meshoptimizer` | `^0.187` / `^1.2` | MIT | 复用 `Open-Industry-Project` 视口底座；支持 `.glb` Meshopt/Draco 与 KTX2 离线纹理压缩 |
| **3D 刚体物理引擎** | `jolt-physics` (WASM) | `^1.1` | MIT | 驻留于独立 `SimWorker`，驱动传送带表面摩擦、工件碰撞与气缸推拉 |
| **UI 状态、撤销与 Schema** | `zustand` + `zundo` + `immer` + `zod` | `^5.1` / `^2.3` / `^10.1` / `^4.6` | MIT | `zustand` + `zundo` 管理面板、编辑态场景图与 `Ctrl+Z/Y` 撤销重做栈；`zod` 统一校验 `.plcproj` 存档、元器件元数据与控制报文 |
| **内置软 PLC 底座** | `Open-Industry-Project` (`core` / `plc`) | 锁定提交 `69f40e81` | MIT | 提供 IEC 61131-3 ST / 梯形图子集编译执行引擎，支撑 20 个场景一键示范与无环境自习 |
| **本地 PLC 桥接服务** | `.NET LTS` (C# Self-Contained) | `10.0.x` | MIT | 编译产出免装运行时的 `plc-bridge-x64.exe` 与专职兼容 32位 `MX Component v4` 的 `plc-bridge-mx86.exe` |
| **C# 工业协议库** | `S7NetPlus` + `IoTClient` | `0.20.0` / `1.0.48` | MIT | 均基于 `.NET Standard 2.0`，纯 MIT 覆盖西门子 S7 全系、三菱 MC (3E SLMP) 与 Modbus TCP/RTU |
| **自动化测试与资产校验** | `vitest` + `@playwright/test` + `@gltf-transform/core` | `^5.1` / `^1.52` / `^4.5` | MIT / Apache-2.0 | 覆盖工频 MNA 矩阵黄金测试、Electron 冒烟测试以及 `.glb` 语义锚点与面数预算校验 |
| **云端 CI 执行平台** | `GitHub Actions` (`windows-latest` / `ubuntu-latest`) | Workflow v4 | - | 优先在 GitHub 云端执行编译、单测、`.NET x64/x86` Sidecar 测试与资产校验，减轻本机负载 |

**明确禁止引入的重复或冲突前端依赖（由 `check_ui_deps.py` 机械拦截）：**
- 动画：`framer-motion`（已被 `motion` 取代）、`react-spring`、`gsap`
- 原语与组件库：零散 `@radix-ui/react-*`（统一走 `radix-ui`）、MUI / Antd / Mantine / HeroUI / Chakra 等第二套组件库
- 图标与样式：`@tabler/icons-react` / `react-icons` 等第二套图标库、`classnames`、`styled-components` / `@emotion/*` 等 CSS-in-JS
- 拖拽与状态：`react-beautiful-dnd` / `@hello-pangea/dnd`、`redux` / `@reduxjs/toolkit` / `jotai` / `recoil`
- **暂不引入（确有需要时另立 ADR）：** `@tanstack/react-table`、`react-hook-form`

---

## 2. 唯一事实源与核心约定

1. **Monorepo 单向分层约定：**
   - `packages/core`（最底层无头模型、序列化、`UPI` 内存布局与地址解析，零 DOM / Three / React / Electron 依赖） → `packages/circuit-solver` & `packages/plc-runtime` → `packages/sim-worker`（`100Hz` 固定步长仿真内核） → `packages/scene-3d` & `packages/hmi-studio` & `packages/training-packs` → `apps/desktop`（Electron 宿主与工作台 UI），以及独立 `services/plc-sidecar-dotnet/`。底层核心包严禁反向引用渲染层或宿主层。
2. **关键能力唯一收敛入口：**
   - **UI 组件源码可控与零重复约束：** 所有常规交互控件（按钮、页签、分段切换、弹窗/确认框、下拉/搜索 Combobox、滑块、开关、复选框、Tooltip/Kbd、滚动区、折叠面板、右键菜单、可调分栏）统一经 `pnpm dlx shadcn add` 落入 `apps/desktop/src/components/ui/`；**严禁在已有依赖可表达时手写控件或交互行为**。业务代码（`components/ui/` 以外）禁止直接书写 `<button>`、`<select>`、`<input type="range">`、`<dialog>`、手写模态遮罩或手写 CSS `@keyframes` / `transition:`（确属领域例外须加 `// ui-allow: <原因>` 注释）；`tw-animate-css` 仅限 `components/ui/` 内部，业务层动效一律用 `motion`。**仅四类领域专有能力允许自研：** GB/T 4728 矢量原理图引擎、Three.js 3D 视口（含 3D 拾取拖拽、`CanvasTexture` 实体仪表活屏与离线 Web Audio 交互音效）、DSEG7 液晶读数内容区（外壳套 shadcn `Card`）、HMI 运行态工业触摸屏控件。
   - **唯一通知通道与作用域快捷键收敛：** 废除 `.stage-banner`，全局统一经 `notify()`（底层 `sonner`，定位 `bottom-right` 避让顶栏与底栏）发出通知；严禁业务层直调 `toast.success`，同类安全告警按状态边沿去重且切场景自动 `toast.dismiss()`。全局快捷键统一使用 `react-hotkeys-hook` 按作用域（`workbench-3d` / `schematic` / `modal`）注册，任一 shadcn `Dialog` / `Command` 打开时自动屏蔽 3D 快捷键，杜绝 `Escape` 穿透。
   - **离线特权协议与跨域隔离：** 统一在 `apps/desktop/electron/main.ts` 注册 `app://` 协议并注入 `COOP: same-origin`、`COEP: require-corp` 响应头（解锁 `SharedArrayBuffer`）及仅放行 `ws://127.0.0.1:*` 的严格 CSP。
   - **跨品牌 PLC 地址解析：** 西门子位字节编址（`I0.0..I0.7`）与三菱八进制编址（`X000..X007, X010`）统一经由 `packages/core/src/io/address-parser.ts` 校验与转换，禁止在各业务面板重复手写正则。
   - **本地流式录屏与封尾修头（`★1`）：** 统一由主进程 `setDisplayMediaRequestHandler` 锁定本窗口句柄，经 `apps/desktop/electron/recorder-writer.ts` 每 `2s` 分片落盘并在停止时原地回填 WebM EBML `Duration` 与 `Cues` 索引头。
   - **Windows Sidecar 进程托管：** 统一由 `apps/desktop/electron/sidecar-supervisor.ts` 以 `windowsHide: true`（禁止黑框闪烁）拉起并注入一次性 `sessionToken`，父进程退出时 Sidecar 监听 `stdin` 闭合自动释放句柄退出。
   - **结构化诊断与权限感知提示：** `SimWorker` 与 `.NET Sidecar` 仅向上返回结构化错误标识与参数（不直接抛原始 C# COM 堆栈）；针对端口 `102` 冲突等系统级问题，须区分管理员权限与机房普通学生账号给出诚实可行的恢复指引。
   - **测试态真实工业硬件隔离：** 单元与集成测试环境下，真实 TCP `102` / `SLMP` 客户端与原生 `ActUtlType` / `S7ProSim` COM 激活器必须拒绝真实外部连接，统一走内存态 `LoopbackMockPlcAdapter`（`packages/core/src/contracts/sidecar.ts` 与 `services/plc-sidecar-dotnet/PlcSidecar.Protocol/LoopbackMockPlcAdapter.cs`）。
   - **桌面验收存档隔离**由 Electron 主进程在就绪前设置 `userData` 和 `sessionData`。未打包的 Mock 应用启用远程调试端口且未指定用户目录时，每次启动使用独立临时目录，退出时尝试清理。普通开发和正式使用的存档路径不变。批量检查脚本只在确认应用为 Mock 且 `isolatedPreview` 为真后切换课题，自选配置目录不作为临时目录清理。
   - **统一 GB/T 4728 矢量原理图与弹窗同步：** 大厅原理预览、工作台交互式原理图、Electron 独立原理图对照窗与 3D 百科符号统一复用一套标准 `GB/T 4728` 符号原语与带 `data-terminal` 锚点的原理图文档定义，禁止维护多套互相失步的硬编码方框简图；独立对照窗与主工作台经由主进程安全 IPC / 广播通道实时双向同步高亮、连线与断电校验。
   - **前端撤销重做安全边界（`zundo`）：** `Ctrl+Z / Ctrl+Y` 仅回放/恢复前端编辑态拓扑（导线增删改接、导轨器件装拆、I/O 映射表与 HMI 控件编辑），必须严格服从 `SimWorker` 断电安全互锁（带电时阻断撤销拆线并提示断电），且绝不允许撤销或重置 `SimWorker` 内核持有的考核题目答案、误拆审计记录或带电违章次数。
   - **面向学生零代码术语纪律：** 面向学生的主界面文案、排故目标选项、I/O 映射名称、状态栏与 3D 浮标严禁直接暴露代码内部 ID（如 `w_src_qf_l1`、`OPEN_CIRCUIT`、`SOFT_IO_MAPPING`、`btn_start`、`Worker`、`Kernel`、`COI`、`UPI 1024B`、`tris/ms`、`接线数据源` 等）；内部技术键仅置于 `data-*` / `aria-label` 或后台日志，严禁暴露给面向学生的前端界面。
   - **三维模型四级获取、精修与自建兜底管线：**
     1. **第 1 级 — 原厂免费 3D CAD 与宽松开源 `.glb` 优先（标准工业件与通用件）：** 断路器、接触器、继电器、PLC、变频器、气缸、传感器与测量仪表等标准工业件，优先采用西门子 SiePortal CAx、三菱电机 CAD 库、ETI、Lenze、Rockwell、SMC/嘉立创 FA 等公开免费 `STEP/IGES/glTF`；通用产线与环境道具优先采用 `Open-Industry-Project` (MIT)、Innerscene (`CC0`)、Poly Haven (`CC0`)、`FreeCAD-library` (`CC-BY`) 等宽松协议库（统一登记于 `THIRD_PARTY_NOTICES.md`）。每次新增或替换前须**至少横向对比 3 个宽松协议候选**并读图核验几何轮廓、PBR 质感、面数/显存与教学可读性。
     2. **第 2 级 — `assets-pipeline` 脚本化二次加工：** 轮廓合格但存在冗余节点、朝向/原点偏差、法线发糊或材质脏旧/过曝时，优先在 `assets-pipeline/scripts/process-assets.ts` 与 `assets-pipeline/scripts/material-presets.ts` 中通过节点裁剪、多件原厂 CAD 装配、硬边法线拆分与七类工业 PBR 校准修复。
     3. **第 3 级 — 专业 3D 建模软件二次精修：** 上游大轮廓准确但存在活动件焊死、拓扑破面、UV 拉伸或细节缺失时，允许在专业 3D 建模软件（如 Blender）中基于**未压缩原始源模型**（不可直接导入 Meshopt 压缩后的生产 `.glb`）执行拆件、重拓扑、倒角与材质分槽，导出无压缩源 `.glb` 交由 `assets-pipeline` 统一压缩与校验。
     4. **第 4 级 — 专业 3D 建模软件自建兜底（限非标装置）：** 仅当横向比选 `≥ 3` 个宽松协议上游候选均无合格或语义贴切的原型（典型如非标自动化工艺场景装置）时，允许使用专业 3D 建模软件（如 Blender）按真实物理尺寸建模产出源 `.glb`；自建与精修源资产均须纳入仓库可复现源清单（登记版权/自研归属与 SHA-256），统一经过七类 PBR 校准、Meshopt 压缩、锚点契约与 `pnpm validate:assets` 门禁。**任何层级均严禁在 Three.js 渲染代码中用 `BoxGeometry` 等基础几何体拼凑冒充工业元器件或静态设备**（仅动态路径导线、柔性仪表表笔悬垂线、激光测速束、液面、抛物线水幕、舞台聚光灯锥与电火花/粒子效果允许运行时程序化生成）。

---

## 3. 交付完成定义（Definition of Done）

每次特性交付或阶段收口前必须同时满足：

1. **云端 CI 验收通过：** 凡可上云的检查项（类型检查、`Vitest` 单测、`.NET Sidecar` 构建测试、`.glb` 资产校验、UI 依赖与原生控件防回潮检查 `check_ui_deps.py` 及无头冒烟）优先通过 `.github/workflows/ci.yml` 在 GitHub Actions 云端运行并全部绿灯通过（退出码为 `0`）；仅依赖本机博途/GX Works2 或实体 PLC 的联调在本地靶机验证。
2. 新增或变更的第三方依赖符合本文件第 1 节选型、唯一依赖约束与宽松开源许可证红线。
3. 涉及前端 UI、主题、原理图、HMI 或 3D 资产改动时，完成 `1280×720`（亮/暗双主题）实机截屏读图验收。
4. 受影响的活规格（`PRODUCT.md`、`DESIGN.md`、`docs/specs/*.md`）已原地同步至最新终态，废弃旧术语已清零；运行 `python scripts/check_docs.py --root . --check-code-refs` 结果为 **`0 FAIL`**（阶段收口归档时附带 `--phase <当前阶段>`）。
