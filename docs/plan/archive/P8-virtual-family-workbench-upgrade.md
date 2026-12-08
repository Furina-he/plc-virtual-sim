# 当前阶段工作单：P8 同源精密实训台 3D 重塑与工作台 UI 壳层升级

> 状态：**进行中**（前置依赖：`P7` 已完成并归档，已获用户明确确认参照授权姊妹仓 `Furina-he/virtual` 同步升级 3D 实训台与 2D 工作台壳层）  
> 关联规格：[ROADMAP.md](./ROADMAP.md)、[DESIGN.md](../../DESIGN.md)、[stack-and-rules.md](../specs/stack-and-rules.md)、[ADR-006](../adr/006-schematic-and-workbench-ux-overhaul.md)、[ADR-008](../adr/008-virtual-family-ui-layout-upgrade.md)、[THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)

---

## 1. 阶段目标与 3D 资产多候选对比结论

1. **固化 3D 模型选型铁律：** 已在 `docs/specs/stack-and-rules.md` §2 与 `DESIGN.md` §6.2 写入多候选对比规则——后续每次新增/替换 3D 模型或 PBR 贴图前至少横向对比 3 个宽松协议候选并读图核验质感与几何精度，优先选用质感好、质量高的资产。
2. **本阶段 3D 实训台与贴面候选对比：**
   - **台体候选：** 淘汰 Poly Haven `SchoolDesk_01`（单人课桌尺寸不符且桌腿磨损）、`drawer_cabinet`（家居四斗柜）、`tool_cart / industrial_storage_cart`（严重锈蚀做旧）与 `Open-Industry-Project`（无台体资产）；选用授权姊妹仓 `Furina-he/virtual` 同源高校实训台构型（`roundedBox` 倒角台面 + 深板岩灰方钢腿与橡胶脚垫 + 双下挂抽屉/拉手/锁芯 + 顶部丝印门楣铭牌 + 嵌入式表头额眉），按材质 `mergeGeometries` 合批控 Draw Call。
   - **台面 PBR 木纹候选（6 组 Poly Haven `CC0-1.0` 逐图对比）：** 淘汰 `wood_table_001`（深红高光家具风）、`oak_veneer_01`（高饱和琥珀高光）、`plywood`（偏暗粗糙）、`white_oak_veneer`（竖向深纹噪点重）；保留 `silver_oak_veneer_01` 为备选，胜出选用 **`washed_grey_oak_veneer`**（柔哑水平浅灰暖橡木贴面，低对比不抢国标彩色导线与仪器读数），离线落盘 `assets/env/washed_grey_oak_veneer_diff_1k.jpg` 并登记 `sources-manifest.json` 与 `THIRD_PARTY_NOTICES.md`。

---

## 2. 交付任务清单

### P8a · 双工位 3D 精密实训台与洁净影棚舞台
- [x] 在 `packages/scene-3d/src/visuals/lab-bench-builder.ts` 构建合批静态实训台几何体与高清离线丝印纹理：
  - 电工/PLC 控制实训台：圆角橡木贴面台面（`Y = 0.851 m` 严格不变）+ 浅色前封边条、深板岩灰钢架桌腿与橡胶脚垫、左右双抽屉（金属拉手与圆锁芯）、圆角侧护柱与散热百叶槽、顶部 `电气控制与 PLC 综合实训台` 丝印门楣、顶部内嵌式活态三相电压表头额眉（`Uab / Ubc / Uca` + `L1/L2/L3` 指示灯，随供电状态实时刷新）、圆角螺栓电机减振底座；
  - PLC 自动化工艺实训岛台：同源圆角橡木边框台面 + 拉丝阳极氧化铝护角封边 + 中央哑光防静电浅灰工装底板（`Y = 0.860 m` 严格不变）、方钢腿与橡胶脚垫、双下挂抽屉与下层储物托盘、后缘低矮铝型材背栏与 `PLC 自动化工艺实训岛台` 丝印铭牌条；
  - 洁净影棚底色与地面/台面柔和接触阴影（工位聚焦态采用无缝 `ShadowMaterial` 接影并隐藏刺眼地面瓷砖格线，仅 `fps` 漫游态轻柔显现）；
  - 双工位默认聚焦视角微调，呈现完整实训台立体厚度与门楣/抽屉质感，同时保持器件与仪器占视觉主角、一步推近 `>= 22 px` 端子间距与防钻桌底限位。
- [x] 在 `electron.vite.config.ts`、`apps/desktop/electron/main.ts` 与 `assets-pipeline/scripts/reproduce-assets.ts` 补齐离线 `.jpg` 纹理 MIME 与 `texture` 同步支持，确保 dev 与打包态 `app://` 零外网加载。

### P8b · 2D 工作台壳层对齐 `virtual` 桌面 EDA 秩序
- [x] 保持 `shadcn/ui` Nova 锁定栈（`pnpm dlx shadcn add progress` 补齐 `Progress` 原语），零新增原生控件或冲突依赖。
- [x] **物理分离 3D 工具条与画布：** 将 `stage-top-toolbar` 改为固定贴顶单行工具栏（`h-9 border-b bg-sidebar`），将 `WorkbenchBottomBar` 改为固定贴底紧凑工具条（`border-t bg-sidebar`，布线备线工序条上下文向上展开；PLC 现场操控台贴底一体化呈现），彻底消除悬浮胶囊压盖 3D 台体与仪表。
- [x] **顶栏强化（严格 `<= 9` 主控钮）：** 增设电工实训轻量进度计数、将 `QF1 上电/断电` 升级为高对比实心主钮（分闸深青蓝 `QF1 上电` / 合闸警示红 `QF1 断电`）、新增紧凑 `PanelLeft / PanelBottom / PanelRight` 独立显隐图标钮，含主题切换全栏严格 `9` 钮，保留 `148px` 系统窗口安全区与空白拖动区。
- [x] **平衡三栏默认态与细节打磨：** 电工标准实训默认平衡三栏（`左 232px : 中 786px : 右 260px`，严格 `>= 640px`），`plc_coding` 与 `focus_3d` 预设契约不变；左栏栏头补齐 `Progress` 细进度条；修复 `WorkbenchStatusBar` 个别 `11px` 字号至 `12px` 底线与右栏紧凑防折行。
- [x] **编程专注态（`plc_coding`）专项精修：** 落地 `io-tag-layout.ts` 2D 防重叠浮标排版与低高度（`<= 280px`）紧凑地址芯片 + 极细引导线、低矮视口自动收紧 3D 岛台构图并隐藏右下操控微提示、梯形图底栏 `59%` 兼顾上方 3D 可读性与至少 3 个完整网络，以及 `LadderCanvas` 功能块实例名与在线值徽标单行内嵌至块顶栏彻底消除压字。

---

## 3. 客观验收门槛

1. **文档与合规门禁：** `python scripts/check_docs.py --root . --check-code-refs` 与 `python scripts/check_ui_deps.py --root .` 均 `0 FAIL`；`washed_grey_oak_veneer_diff_1k.jpg` 在 `THIRD_PARTY_NOTICES.md`、`sources-manifest.json` 登记完整。
2. **自动化测试与云端 CI：** `pnpm typecheck`、相关 Vitest 单测（含既有 `r6/r7/p7a/p7` 回归与 `scene-3d` 相机/构图单测）及 GitHub Actions `.github/workflows/ci.yml` 全量绿灯（`verify:coi` 含 `p95 <= 300 ms` 与 `>= 640px` 舞台宽）。
3. **本机 `1280×720` 双主题实机截屏读图验收：** 分别截取 Light / Dark 双主题下的 `E-01`（引导三栏 + 标准示范 + 排故仪表）、`A-04`（水塔岛台 + I/O 浮标）、`A-01`（数码管岛台 + 梯形图编程底栏）与 `E-01` 原理图展开态，逐张读图核查：木纹台面清晰自然不过曝、门楣铭牌与活态电压表头可读、双抽屉/脚垫/铝边完整无穿模、工具条不压盖 3D 主体、无横向溢出或文字裁切、无 `toast.success` 与控制台报错。
