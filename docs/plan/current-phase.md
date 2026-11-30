# 当前阶段工作单：P0 混合工程脚手架、开源底座迁入与核心契约初始化

> 本阶段验收确认后，重命名归档至 `docs/plan/archive/P0-scaffold-and-contracts.md`，同步更新 `docs/plan/ROADMAP.md`，再将 `P1` 阶段任务单写入本文件。

## 1. 阶段目标

初始化可构建、可单测的 `pnpm workspace` + `.NET 10 LTS Solution` 混合仓库，裁剪迁入 `Open-Industry-Project` (MIT) 的无头模型层与 IEC 61131-3 软 PLC 运行时，落地 `docs/specs/domain-and-contracts.md` 定义的 `UPI 1024B SeqLock` 布局、跨品牌地址解析器、Sidecar 协议契约与 `.glb` 资产校验器，并将活规格中全部 P0 阶段占位标记替换为真实落盘路径与可用命令。

## 2. 任务清单

1. **混合工程工作区与离线宿主骨架（关联 `docs/specs/stack-and-rules.md`）**
   - 建立 `.gitignore`、`.gitattributes`（锁定 `.glb`/`.ktx2` 二进制属性）与 `pnpm-workspace.yaml`，创建 `apps/desktop`（`electron-vite 6` + `React 19` + `app://` `COOP/COEP` 特权协议）及 `packages/core`、`circuit-solver`、`plc-runtime`、`sim-worker`、`scene-3d`、`hmi-studio`、`training-packs` 包骨架。
   - 建立 `services/plc-sidecar-dotnet/PlcSidecar.sln`（含 `PlcSidecar.Protocol`、`PlcSidecar.Host.x64`、`PlcSidecar.Host.Mx86` 三个项目骨架，接入 `S7NetPlus` 与 `IoTClient` MIT 包）。
   - 建立 `.github/workflows/ci.yml`（在 GitHub Actions `windows-latest` 云端自动执行 `check_docs.py`、`pnpm typecheck`、`pnpm test:unit`、`pnpm validate:assets` 及 `dotnet test`）。
   - 从 `Open-Industry-Project` 裁剪迁入无头数学/场景核心与内置 ST/LD 软 PLC 模块（保留原项目 MIT 许可声明）。
2. **核心领域契约与基础工具落地（关联 `docs/specs/domain-and-contracts.md`）**
   - 实现 `packages/core/src/upi/layout.ts`（`1024B` `SharedArrayBuffer` 固定偏移与奇偶代次 `SeqLock` 读写器）及 `packages/core/src/io/address-parser.ts`（西门子位字节与三菱八进制 `X/Y` 严格解析与真机偏移模板生成）。
   - 实现 `packages/core/src/contracts/sidecar.ts` 与 `PlcSidecar.Protocol` 对齐的握手及 `0x01 / 0x02` 双向帧结构，提供测试专用的内存态 `LoopbackMockPlcAdapter`（并在测试态阻断真实外部 PLC Socket / COM 调用）。
   - 实现 `assets-pipeline/scripts/validate-assets.ts`（校验 `.glb` 三角面预算与 `TERM__*` / `PIVOT__*` / `PART__*` 语义锚点）。
3. **活规格路径兑现与文档收口**
   - 将 `AGENTS.md`、`docs/specs/stack-and-rules.md`、`docs/specs/domain-and-contracts.md` 中所有 P0 阶段占位标记更新为实际落地的命令与源码路径。

## 3. 客观验收门槛（Acceptance Gates）

- [x] **依赖与许可证合规：** 全仓 `package.json` 与 `.csproj` 直接依赖均在 `docs/specs/stack-and-rules.md` 限定范围内，零 GPL/AGPL 传染性包。
- [x] **核心契约单测通过：** `UPI SeqLock` 并发读写单测、西门子/三菱八进制地址解析单测（断言 `X008` / `I0.8` 100% 拦截）、`LoopbackMockPlcAdapter` 环回同步单测及 `.glb` 校验脚本测试全部通过。
- [x] **GitHub 云端 CI 全栈检查零错误：** 通过 GitHub Actions 云端工作流运行 `pnpm typecheck`、`pnpm test:unit`、`pnpm validate:assets` 与 `dotnet test services/plc-sidecar-dotnet/PlcSidecar.sln` 全部绿灯通过（退出码为 `0`），并验证 Electron 离线特权协议配置注入 `COOP/COEP`。
- [x] **文档机械化门禁清零：** 运行 `python scripts/check_docs.py --root . --phase P0 --check-code-refs` 输出 **`0 FAIL`**（确认全部 P0 阶段占位标记已清零且源码路径 100% 真实存在）。
