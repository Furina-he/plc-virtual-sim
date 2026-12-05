# 已归档阶段工作单：R1–R4 3D 工业 PBR 视觉重塑、双工作台指引重构与全景体验打磨

> 状态：已完成（归档自 `docs/plan/current-phase.md`）。依据 [ADR-005](../../adr/005-visual-pbr-and-guided-ux-redesign.md) 完成全部四阶段（`R1 / R2 / R3 / R4`）视觉与交互重构，现正式进入 P5 真机联调与 NSIS 纯离线安装包交付。

## 1. 阶段交付摘要

- **R1（硬边 CAD 管线、工业 PBR 与方案 A 双工位实训室）：** 在 `assets-pipeline/scripts/process-assets.ts` 中落地 `38°` 硬边折角法线拆分、工业 PBR 材质分级与边界锁减面压缩，重加工全部 106 项生产 `.glb`；在 `packages/scene-3d/src/visuals/industrial-polish.ts`、`training-room-viewport.ts` 与 `device-pedia-viewport.ts` 落地 `THREE.NeutralToneMapping` 影棚三点光、`2048×2048` 紧贴软阴影、接触阴影、正面丝印铭牌、实体 3D 金属接线螺钉与**方案 A 左右双工位实训岛**（左钣金控柜+接地铜排+LED 柜灯，中间经架空金属电缆桥架衔接右侧工业铝型材工艺岛台）。
- **R2（双工作台分离与三级教学指引）：** 新建 `apps/desktop/src/guidance/guidance-engine.ts`、`TaskGuideCard.tsx`、`InteractiveSchematicPiP.tsx` 与 `WorkbenchOnboardingBanner.tsx`；在 `WorkbenchShell.tsx` 彻底拆分电工装调工作台与 PLC 自动化工作台（Factory I/O 顶栏运行/暂停/复位/倍速主控条 + 底栏现场操控台 + 可点击 `Force` 的 3D I/O 标签），落地进入即自动聚焦最佳工位、多机位快捷键 `1/2/3/4`、3D 悬停端子浮标与实时橡皮筋布线、规范施工档「线头一键预制 + 悬停按 `E` 快捷紧固」、以及 3D 端子左键红笔 / `Shift+左键` 黑笔直点万用表。
- **R3（高质量清晰工业资产替换、独立工艺岛台与百科深化）：** 将全部 14 项低模卡通场景模型（原 Kenney 与 lowpoly 资产）替换为 Innerscene 高清工业级 `CC0-1.0` 模型并登记于 `THIRD_PARTY_NOTICES.md` 与 `sources-manifest.json`；在 `automation-stage.ts` 中完成 20 项自动化场景的岛台高度防穿模标定、垫高支座、不锈钢过程管路、三色工业声光柱灯与带金属端盖的视液管装配；为 3D 百科增加阻尼轨道惯性与右栏结构层联动高亮。
- **R4（专项视觉审查与体验收口）：** 对启动大厅、电工工作台（浅色/暗色 `1280×720`）、PLC 自动化场景（`A-06`/`A-04`/`A-03`）与 3D 百科拆解视图开展真实 Electron WebGL 逐屏截屏审查，修复暗色主题按钮过渡闪白、顶左向导与提示横幅重叠、3D I/O 标签精确端口映射、电机连片分段按钮裁切、窗口缩放空帧及百科爆炸标注边缘裁切问题。

## 2. 客观验收门槛（全部通过）

- [x] **R1 资产与渲染门槛：** 106/106 生产 `.glb` 通过 `pnpm validate:assets`（单柜件 `<= 8,000` 面、百科 `<= 22,000` 面、单场景 `<= 200,000` 面、总显存 `18.23 / 350 MiB`、全部语义锚点与 SHA-256 溯源一致）。
- [x] **R2 交互与指引闭环门槛：** `guidance-engine.test.ts`、`dual-camera.test.ts` 与全量单元测试 `25 files / 174 tests` 全部通过。
- [x] **R3 高质量资产与独立工业岛台门槛：** 14 项低模卡通资产已全部清零替换并完成 `THIRD_PARTY_NOTICES.md` 与 `sources-manifest.json` 溯源登记，20 项自动化场景运行于右侧工业岛台。
- [x] **R4 专项视觉与性能收口门槛：** `1280×720` 下 `verify:coi` 零横向溢出、`workbenchStageWidth >= 640px` 且 3D 百科切换 `p95 <= 300ms`；`check_docs.py --root . --check-code-refs` 为 `0 FAIL`。
