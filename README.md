# 电气控制与PLC应用技术虚拟仿真教学软件 (`plc-virtual-sim`)

面向高校与职业院校《电机与电气控制技术》《PLC应用技术》实训教学的 Windows 离线桌面虚拟仿真平台。融合**三维元器件拆解认知**、**三维控制柜配电布线与工频电路实时求解排故**、以及**西门子博途 / 三菱 GX Works2 / 实体 PLC 工业场景虚实联调**。

---

## 📁 仓库文档架构（遵循 `docs-spec` 通用文档治理规范）

```text
plc-virtual-sim/
├── .docs-spec.json           # 文档治理配置（目录、代码引用检查与异源废弃词机械封禁）
├── AGENTS.md                 # AI Coding Agent 唯一常驻薄入口（按需路由表、项目红线与治理铁律）
├── CLAUDE.md                 # 单行引用 @AGENTS.md
├── PRODUCT.md                # 产品目标与受众、明确「不做什么」与诚实边界
├── docs/
│   ├── specs/                # 模块化活规格（Living Specs，只维护当前生效终态）
│   │   ├── stack-and-rules.md             # 技术栈与许可证边界、架构分层与交付完成定义
│   │   ├── domain-and-contracts.md        # 核心工业术语表、UPI 1024B SeqLock 契约、Sidecar 帧与 .glb 锚点契约
│   │   ├── feature-device-pedia.md        # [3.2.1 ▲] 3D 设备拆解学习模块（36+ 元器件认知、参数与应用）
│   │   ├── feature-workbench-and-tools.md # [3.2.2 ★1/★4] 双视角漫游、导轨装配、虚拟工具库与流式本地录屏
│   │   ├── feature-circuit-and-faults.md  # [3.2.2 ▲2/3/5/8 & 3.3(1)] 三维布线、工频 MNA 求解、仪表排故与 8 项电工实训
│   │   └── feature-plc-hmi-and-scenes.md  # [3.2.2 ▲6/7 & 3.3(2)] 虚实 PLC 网关、自由 I/O 映射、内置 HMI 与 20 项自动化场景
│   ├── plan/
│   │   ├── ROADMAP.md                     # P0~P5 里程碑规划与跨会话开场提示词
│   │   ├── current-phase.md               # 当前阶段工作单（P0 混合工程脚手架与核心契约初始化）
│   │   └── archive/                       # 已完成阶段工作单归档目录
│   ├── adr/                  # 架构评审与选型决策溯源（状态与历史物理分离）
│   │   ├── README.md
│   │   ├── 000-spec-review.md
│   │   ├── 001-tech-stack-and-oss-reuse.md
│   │   ├── 002-plc-bridge-and-dual-track-teaching.md
│   │   └── 003-phasor-dc-mna-circuit-solver.md
│   └── lessons/
│       └── pitfalls.md                    # 机房环境与 PLC 软硬件客观约束及实测暗坑记录
└── 电气控制与PLC应用技术虚拟仿真教学软件-需求文档.md  # 客户原始采购技术参数基线（只读留存）
```

---

## 🚀 开发介入与文档自检

1. **AI 协同推进阶段任务**：新开会话直接复用 [docs/plan/ROADMAP.md](./docs/plan/ROADMAP.md) 第 3 节开场提示词，按 [AGENTS.md](./AGENTS.md) 路由表加载 [docs/plan/current-phase.md](./docs/plan/current-phase.md)。
2. **查阅竞品对标与底层选型决策**：见 [docs/adr/README.md](./docs/adr/README.md)。
3. **运行文档机械化自检**：
   ```bash
   python C:/Users/34683/.gemini/config/skills/docs-spec/scripts/check_docs.py --root .
   ```
