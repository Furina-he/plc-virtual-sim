# AGENTS.md

本文件是所有 Coding Agent 在本仓库工作的**唯一常驻入口**（严格控制在 150 行以内；`CLAUDE.md` 仅写 `@AGENTS.md`，避免多入口规则分叉）。

## 1. 项目概览

**电气控制与PLC应用技术虚拟仿真教学软件（`plc-virtual-sim`）** — 面向高校与职业院校实训室的三维低压配电装调排故与西门子/三菱 PLC 虚实联调 Windows 离线桌面教学平台（`Electron` + `TypeScript` + `React` + `Three.js` + `Jolt-WASM` + `.NET 10 LTS Sidecar`）。

## 2. 按需上下文路由表（Progressive Disclosure）

不要在每次会话盲目通读全部文档，请按当前任务按需加载：

| 当前任务类型 | 必读文档（按顺序） |
| :--- | :--- |
| **新会话接力 / 推进当前阶段** | `docs/plan/ROADMAP.md` → `docs/plan/current-phase.md` → 关联的 `docs/specs/*` |
| **理解产品目标、受众与 Non-Goals** | `PRODUCT.md` |
| **确认技术选型、许可证边界与架构约定** | `docs/specs/stack-and-rules.md` |
| **修改前端界面、双主题 Token、shadcn/ui 组件或工作台交互** | `DESIGN.md` |
| **修改领域概念、`UPI` 映像、Sidecar 协议或 `.glb` 锚点** | `docs/specs/domain-and-contracts.md` |
| **实现 3D 元器件拆解学习模块 (`3.2.1 ▲`)** | `docs/specs/feature-device-pedia.md` |
| **实现三维漫游、导轨装配、`★`工具库与`★`流式录屏** | `docs/specs/feature-workbench-and-tools.md` |
| **实现三维布线、MNA 电路求解、参数仪表、排故与 8 项电工实训** | `docs/specs/feature-circuit-and-faults.md` |
| **实现虚实 PLC 网关、自由 I/O 映射、内置 HMI 与 20 项自动化场景** | `docs/specs/feature-plc-hmi-and-scenes.md` |
| **实现内置可视化梯形图编程环境（无外部环境编程闭环）** | `docs/specs/feature-plc-editor.md` → `docs/adr/010-plc-editor-and-ux-deepening.md` → `packages/plc-runtime/src/index.ts` |
| **执行离线打包、真机 HIL 联调交接或回收测试反馈** | `docs/testing/hil-agent-runbook.md` → `docs/lessons/pitfalls.md` |
| **排查机房环境限制、PLC 软硬件客观约束与历史暗坑** | `docs/lessons/pitfalls.md` |
| **追溯开源底座选型与重大架构决策** | `docs/adr/README.md` → 相关 `Accepted` ADR（勿采纳 `Superseded` 旧方案） |

**冲突处理原则：**
- 活规格表达**当前生效的约定**；`docs/plan/archive/`、`Superseded` ADR 与根目录原始客户参数文档仅为历史溯源参考，不得绕过当前活规格。
- 发现**文档与源码实现冲突**、或**局部功能规格突破顶层约束 / Non-Goals** 时，**不得静默偏向任意一方**——先停下来与用户核对结论，再原地同步受影响的活规格与代码。

## 3. 常用命令

```bash
# 文档治理机械化自检（本机零负载，直接运行）
python scripts/check_docs.py --root .

# 云端 CI 测试优先（编译与测试默认交由 GitHub Actions `.github/workflows/ci.yml` 执行）
gh workflow run ci.yml && gh run watch     # 云端执行 check_docs / typecheck / vitest / validate:assets / verify:coi / dotnet test
gh workflow run release-package.yml        # 云端构建 Windows NSIS 离线安装包 + 便携 ZIP 并执行合规审计与打包态自检
gh run view <run-id> --log-failed          # 拉取云端失败日志定位修复
pnpm dev:mock                              # 本机仅按需启动交互式三维预览与 P5 真机联调
```

## 4. 项目红线与关键环境约束

- **开源合规与商业驱动红线：** 软件本体仅允许引入 `MIT / Apache-2.0 / BSD / ISC` 宽松协议依赖（字体允许 `SIL OFL 1.1`，三维模型允许 `MIT / CC0 / CC-BY` 及原厂公开免费产品 CAD 转换，并统一登记于 `THIRD_PARTY_NOTICES.md`；团队自有姊妹仓 `Furina-he/virtual` 经项目所有者授权可跨仓复用设计及组件思路，详见 `ADR-006`）；严禁从外部 `GPL/AGPL` 或无许可证第三方仓库拷贝代码；严禁将西门子（`S7ONLINE`）或三菱（`MX Component`）私有商业 DLL 打包分发进安装包。
- **前端成熟组件库与零重复造轮子红线（详见 `ADR-007`、`docs/specs/stack-and-rules.md` 与 `DESIGN.md`）：** UI 一律使用锁定单一成熟库——`Tailwind CSS v4` + `shadcn/ui`（Nova 风格 · Radix 底座，源码拷入 `apps/desktop/src/components/ui/` 可控维护）+ `lucide-react` + `motion` + `react-resizable-panels` + `@dnd-kit` + `zustand/zundo` + `cmdk` + `sonner` + `react-hotkeys-hook`；**严禁在已有依赖可以正确表达的情况下自行设计实现组件和行为**（新增基础控件先用 `pnpm dlx shadcn add`），严禁引入同类第二套依赖（如 `framer-motion` / 第二套图标库 / MUI / Antd / CSS-in-JS），业务层严禁手写原生 `<button>` / `<select>` / `<input type="range">` / 手写模态遮罩、手写全局 `keydown` 或直接调用 `toast.success` / `.stage-banner`。
- **3D 资产四级策略（现成 CAD/开源优先，禁代码硬搓基础体）：** 标准工业元器件、传感器、电机与 PLC 一律优先采用原厂免费 `STEP` CAD 与宽松协议开源 `.glb`（`≥ 3` 候选读图优选），经 `assets-pipeline` 做裁剪、合装、硬边法线与七类 PBR 校准；上游轮廓可用但存在拓扑/分件缺陷时，允许用专业 3D 建模软件（如 Blender）基于未压缩源资产二次精修；仅当非标场景装置经 `≥ 3` 候选比选仍无合格原型时，允许用专业 3D 建模软件按真实物理尺寸自建兜底。**严禁在渲染代码中用基础几何体拼凑冒充工业元器件或静态设备**（仅动态导线、柔性表笔线、激光束、液面、水幕、光锥与粒子允许程序化生成），且所有精修/自建模型均须登记来源并 100% 通过 `pnpm validate:assets`。
- **GitHub 云端测试优先：** 凡无需连接本机原厂软件与物理 PLC 的校验任务（`typecheck`、`Vitest` 单测、`.glb` 资产校验、`.NET` Sidecar 构建与 Mock 单测、无头冒烟及打包验证），**一律优先通过 GitHub Actions 云端运行器执行**，避免占用本机算力；仅零成本纯文本自检（如 `check_docs.py`）、UI/3D 实机截屏视觉验收、本地交互预览及 `P5` 博途/GX Works2/实体 PLC 硬件在环联调在本机执行。
- **UI / 3D 改动必做实机视觉与交互验收（Playwright 主力 + Computer Use 补盲）：** 凡改动前端页面布局、主题样式/Token、交互流、内置 HMI 画面、`.glb` 三维资产或 Three.js 视口/工艺舞台，在宣告完成或提交收口前**必须在本机 `pnpm dev:mock` 下以 `1280×720`（涉及主题/样式改动时覆盖亮/暗双主题）截取实机 PNG 并用读图工具逐张检查**（详见 `DESIGN.md` 第 7 节）。端到端验收统一按两层分工执行：**① Playwright 优先（主力）**——负责多场景/双主题批量截屏、DOM 溢出与控制台零报错断言、常规点击/表单/快捷键与功能流回归；**② Computer Use / 桌面 GUI 自动化（补盲）**——仅在涉及 OS 级桌面窗口行为与真实操作手感（无边框标题栏拖拽、独立副屏弹出拖动、系统原生文件弹窗、DPI 缩放、3D 轨道旋转与拖拽布线手感）时实操真实 Electron 窗口（严禁连接真实 PLC/COM 驱动，操作限定于目标应用窗口，优先非侵入/后台模式与语义控件定位）。严禁仅凭无头数值门禁代替视觉与交互验收；如环境受限无法完成某项验证，必须在汇报中明确列为「未验证项」。
- **主动提出 UI 与 3D 体验改进建议：** 视觉与交互实测中如发现影响观感、层次、可读性、操作效率的 UI 设计问题或 3D 模型/资产问题（比例、外壳缝隙、铭牌悬浮、材质光照、遮挡与构图等），须在汇报中**主动给出可落地的改进建议**，并明确区分「已在本次范围内修复的阻断缺陷」与「待用户确认的优化建议」（不擅自扩大任务范围，3D 资产改进遵守四级资产策略）。
- **真实工业硬件测试隔离：** 单元与自动化测试**严禁**连接局域网真实 PLC（TCP 102 / SLMP / Modbus），**严禁**激活宿主机真实 `MX Component` / `S7ProSim` COM 组件或启停系统服务，一律注入内存态 Mock 适配器。
- **仿真确定性与实时性边界：** 电路求解、PLC 周期与刚体物理必须运行在独立 `100Hz` `SimWorker` 中（与渲染帧解耦）；一旦连接外部仿真器或实体 PLC，仿真速率强制锁定为 `1.0x`。
- **关键工业客观约束（详见 `docs/lessons/pitfalls.md`）：** ① 三菱 FX `X/Y` 为纯八进制编址（无 `8/9`）；② 连接实体西门子/三菱真机时物理扫描会清零板载 `%I0.0 / X000`，虚拟传感器默认须走真机偏移模板；③ 32位 `MX Component v4` 必须由独立 `x86 STA` 子进程隔离串行调用。

## 5. 文档治理铁律

1. **原地重写，禁止叠补丁墙：** 需求或设计变更直接改写活规格正文并清零废弃术语，严禁顶部堆叠「某日修订推翻上文」横幅或在活规格中维护变更日志。
2. **状态与历史物理分离：** 活规格只写当前终态；「为什么改、放弃了什么方案」记入 `docs/adr/`。
3. **单一事实源，拒绝重复抄写：** 长段字段清单或配置细节链接至权威源码 / Schema，不在多份文档间复制副本。
4. **长期文档零过程垃圾：** 验收命令输出与排错日志只在对话汇报；阶段完成后将 `docs/plan/current-phase.md` 归档至 `docs/plan/archive/`。
