# PLC-Virtual-Sim 真机硬件在环（HIL）与体验测试执行手册（Agent-Ready Runbook）

> **目标读者：** 持有西门子 / 三菱 / 通用 Modbus TCP 真机 PLC 或原厂仿真软件的测试工程师，以及辅助执行采集、断言与汇报的本地 AI Agent。  
> **测试环境定位：** 常规 Windows 10/11 硬件联调测试机（非受限学校机房）；重点验证离线包完整性、五路外部 PLC 通讯闭环（含 IP 自动识别与通用 Modbus TCP 兜底）、安全急停、HMI 双向同步及整体 3D/UI 体验，并回收结构化优化反馈。

---

## 0. Agent 执行契约与硬件安全边界

1. **硬件安全红线（执行前必核对）：** 若待测实体 PLC 的输出端子（`Q0.0+` / `Y000+`）外接了真实带电接触器、电机或气动阀，测试前必须先**断开外设主回路电源**或使用空载测试 CPU，避免本软件发出的联调输入触发真实机械误动。
2. **如实标注硬件范围：** 仅执行当前测试机实际具备硬件或原厂软件的测试套件；未具备对应设备的套件统一标记为 `SKIPPED_NO_HARDWARE`，**严禁**用内置 Loopback 环回结果冒充真实硬件 `PASS`。
3. **证据采集优先：** 任一真机用例失败、超时或状态异常时，**必须**在软件「通讯网关 → 虚实 PLC 通讯连接」面板底部点击 **「导出联调日志」**（生成 `plc-hil-diagnostic-<sceneId>-<timestamp>.json`），将该 JSON 文件连同下方第 6 节的反馈报告一并回传。
4. **双轨反馈：** 除真机通讯 Pass/Fail 外，所有在试用中发现的 **3D 交互阻力、界面排版/文案问题、电工或自动化场景体验改进与功能建议**，均可直接填入第 6 节报告的 `uxAndVisualIssues` 与 `featureRequests`，供下一轮版本迭代按需采纳。

---

## 1. 交付物与关键二进制入口

每次发版同时提供两种 Windows x64 离线产物（均零外网依赖、零西门子/三菱商业私有 DLL）：

| 产物文件名模式 | 推荐用途 | 说明 |
| :--- | :--- | :--- |
| `plc-virtual-sim-<ver>-win-x64-portable.zip` | **Agent / 快速真机测试首选** | 解压到任意英文路径 `<APP_DIR>` 即用，可直接通过命令行调用主程序与双 Sidecar CLI |
| `plc-virtual-sim-<ver>-win-x64-setup.exe` | 安装/快捷方式/卸载验证 | 标准 Windows NSIS 离线安装程序（支持用户目录免管理员安装，亦支持 `/S` 静默参数） |
| `SHA256SUMS.txt` | 完整性校验 | 可在 PowerShell 运行 `Get-FileHash <file> -Algorithm SHA256` 核对 |

解压或安装后的关键目录布局（以 `<APP_DIR>` 表示程序根目录）：

```text
<APP_DIR>\
  plc-virtual-sim.exe                       # Electron 主程序（支持 --verify-coi 离线自检）
  resources\
    app.asar                                # 前端 UI、3D 视口与 100Hz SimWorker 仿真内核
    assets\                                 # 108 项离线压缩 .glb 模型与 studio HDRI
    sidecar\
      plc-bridge-x64.exe                    # .NET 10 自包含 x64 桥接服务（S7 / PLCSIM / MC / MX v5 / Generic Modbus TCP）
      plc-bridge-mx86.exe                   # .NET 10 自包含 x86 STA 专用桥接（32 位 MX Component v4）
    HIL-AGENT-RUNBOOK.md                    # 本测试手册
    THIRD_PARTY_NOTICES.md                  # 开源许可证声明
```

---

## 2. Phase 0 — 自动化环境预检（Agent CLI Direct）

在连接任何真实 PLC 之前，测试 Agent 可直接运行以下只读 PowerShell 命令，完成环境画像与离线包健康自检（全程不连接外部 IP、不激活宿主机 COM 实例）：

```powershell
$AppDir = "<填写解压或安装目录，例如 D:\plc-sim-test>"

# 1. 只读探测宿主机原厂驱动、权限与本地 102 端口状态（x64 与 mx86）
& "$AppDir\resources\sidecar\plc-bridge-x64.exe" --probe-env
& "$AppDir\resources\sidecar\plc-bridge-mx86.exe" --probe-env

# 1b. （可选，真机已接入同一网段时）纯只读并发探测目标 PLC IP 协议（102 / 5000 / 502，零写帧；亦支持 IP:端口 如 192.168.1.10:5020）
# & "$AppDir\resources\sidecar\plc-bridge-x64.exe" --probe-plc 192.168.0.1
# & "$AppDir\resources\sidecar\plc-bridge-x64.exe" --probe-plc 192.168.1.10:5020

# 2. 离线打包态自检（验证 app:// COI、SharedArrayBuffer、WASM、108 项资产、双 Sidecar 与 3D 百科切换耗时）
$p = Start-Process -FilePath "$AppDir\plc-virtual-sim.exe" -ArgumentList "--verify-coi" -NoNewWindow -Wait -PassThru
Write-Host "VERIFY_COI_EXIT_CODE=$($p.ExitCode)"
```

### Phase 0 预期断言（Gate P0）

- `plc-bridge-x64.exe --probe-env` 返回退出码 `0` 与单行 JSON，其中：
  - `arch == "x64"`，`processArchitecture == "X64"`；
  - 读取 `plcSimAdvancedApiFound`、`mxComponentV5X64Registered`、`mxComponentV4X86Registered`、`localhostPort102Listening`、`port102OwnerKind`（区分 `s7dos` / `nettoplcsim` / `other` / `none`）、`port102OwnerProcessName`、`port102OwnerPid`、`netToPlcSimRunning`、`plcSimProcessRunning`、`localIpv4Addresses` 与 `isElevated`，自动确定本机可执行的后续 Suite。
- `plc-bridge-mx86.exe --probe-env` 返回退出码 `0` 且 `arch == "mx86"`、`processArchitecture == "X86"`。
- `plc-virtual-sim.exe --verify-coi` 退出码为 `0`，输出中 `crossOriginIsolated: true`、`assetsOk: true`、`isPackaged: true`、`sidecarX64Found: true`、`sidecarMx86Found: true`、`p95ClickToFirstFrameMs <= 300`。
- **无硬件 UI 环回冒烟（可选 1 分钟）：** 双击启动 `plc-virtual-sim.exe` → 进入 `A-01 数码显示控制实训` → 展开底部/右侧「PLC 通讯」→ 通道切至 `西门子实体 PLC 以太网` → 点击 **「本地环回测试」** → 验证状态灯绿灯 `已同步 RUN`、倍速锁定 `1x` → 点 **「模拟断线急停」** 立即切红灯 `断线急停冻结（输出已清零）` → 点 **「导出联调日志」** 确认可正常下载 JSON。

---

## 3. Phase 1 ~ Phase 5 — 五路 PLC 真机 / 原厂仿真 HIL 测试剧本

推荐先用 **`A-01 数码显示控制实训`**（纯开关量 `3 DI / 8 DO`，最容易肉眼核对点位）跑通基础读写与断线急停，再用 **`A-09 基于触摸屏的变频器控制电机正反转实训`**（含 `DO + AO + 内置 HMI 双向寄存器`）验证模拟量与触摸屏同步。

> **软件内快捷功能：** 进入 `A-01` 或 `A-09` 后，可在「PLC 通讯」面板直接点击 **「博途模板」** 或 **「三菱模板」** 导出对应场景的 CSV 变量表、参考源码与接线清单。

---

### Suite S1 — 西门子博途仿真（`SIEMENS_PLCSIM`）

- **适用环境：** 本机已安装 `TIA Portal` + `S7-PLCSIM`（经典 `S7-1200 G1` 需配 `NetToPLCSim` 映射至 `127.0.0.1:102`）或 `PLCSIM Advanced`（`S7-1500` / `S7-1200 G2`）。
- **博途前置配置 Checklist：**
  1. CPU 属性 → **防护与安全 → 连接机制**：勾选 **「允许来自远程对象的 PUT/GET 通信访问」**；
  2. 若为 `S7-1200 (G1)` 标准 PLCSIM：硬件组态中将板载 DI 的 **IO 地址 → 过程映像（Process image）** 设为 `None`（避免空悬硬件周期清零 `I0.0~I1.7`），并启动 `NetToPLCSim` 将本机 `127.0.0.1:102` 指向仿真 PLC IP（如 `192.168.0.1`）；
  3. 下载至 PLCSIM，初始先保持 CPU 处于 **`STOP`** 态。
- **最小测试程序（博途 OB1 SCL，对应 `A-01` 仿真默认映射 `I0.0~I0.2` / `Q0.0~Q0.7`）：**

```scl
// A-01 最小 HIL 验证逻辑（仿真器模板：DI = I0.0..I0.2, DO = Q0.0..Q0.7）
// 按下启动 I0.0=1 且未按停止 I0.1=0 时点亮数字 "8"（a..g 全亮）；按清零 I0.2=1 点亮小数点 dp
"Tag_seg_a"  := %I0.0 AND NOT %I0.1;  // Q0.0
"Tag_seg_b"  := %I0.0 AND NOT %I0.1;  // Q0.1
"Tag_seg_c"  := %I0.0 AND NOT %I0.1;  // Q0.2
"Tag_seg_d"  := %I0.0 AND NOT %I0.1;  // Q0.3
"Tag_seg_e"  := %I0.0 AND NOT %I0.1;  // Q0.4
"Tag_seg_f"  := %I0.0 AND NOT %I0.1;  // Q0.5
"Tag_seg_g"  := %I0.0 AND NOT %I0.1;  // Q0.6
"Tag_seg_dp" := %I0.2;                // Q0.7
```

- **执行步骤与 Pass/Fail 断言：**
  1. 软件打开 `A-01` → 通道选 `西门子博途仿真（PLCSIM / NetToPLCSim）` → 选对应机型子通道 → 填写监听/目标地址（`S7-1200 G1` 在「NetToPLCSim 监听地址」填本机 `127.0.0.1` 或本机网卡 IP，**切勿将仿真 CPU 内部 IP 如 `192.168.0.1` 填入此处，该地址应填在 NetToPLCSim 的 `Plcsim IP` 栏**；PLCSIM Adv 填虚拟网卡 IP）与机架/槽位 `0/1` → 查看「连接链路诊断」确认 `102` 监听程序为 `NetToPLCSim`（非 `S7DOS`）→ 点 **「连接本机服务」**；
  2. **断言 S1-1（诚实 STOP 态）：** 外部 CPU 在 `STOP` 时，状态栏显示琥珀色 **`已连接 · 等待外部 CPU 切至 RUN`**（`BridgeReady`），3D 数码管全灭；
  3. **断言 S1-2（RUN 闭环与倍速锁）：** 外部仿真器拨至 `RUN` 后，`<= 500ms` 内自动转绿色 **`已同步 RUN · <RTT> ms`**（`PlcRunSynced`），仿真倍速自动锁定 `1x`（`2x/5x` 禁用）；
  4. **断言 S1-3（双向 I/O 联动）：** 在 3D 视口或底栏切换「启动计数 SB1」/「清零复位 SB3」，博途在线监控表可见 `%I0.0` / `%I0.2` 实时翻转，同时 3D 数码管 `a..g` 与小数点 `dp` 实时亮灭；
  5. **断言 S1-4（断线安全急停）：** 在数码管点亮状态下强行关闭 `NetToPLCSim` 或退出 PLCSIM，软件在 `<= 60ms` 监测周期后立即转红灯 **`断线急停冻结（输出已清零）`**（`DisconnectedFrozen`），数码管立刻熄灭且软件无崩溃弹窗。

---

### Suite S2 — 西门子实体 PLC 以太网（`SIEMENS_S7_TCP`）

- **适用环境：** 局域网直连真实 `S7-1200` / `S7-1500` / `S7-200 SMART`（确认 PC 与 PLC 同网段、`ping <PLC_IP>` 畅通，博途已勾选 `PUT/GET`）。
- **关键测试重点：** 验证 **真机免板载输入清零偏移模板（`DI = I10.0+`, `AI = IW96+`, `DO = Q0.0+`, `AO = QW80+`）** 与 **HMI 双向寄存器同步（`A-09`）**。
- **最小测试程序 A（`A-01` 真机偏移模板：`I10.0~I10.2` → `Q0.0~Q0.7`）：**
  - 同 S1 逻辑，仅将 `%I0.0 / %I0.1 / %I0.2` 替换为 **`%I10.0 / %I10.1 / %I10.2`**。
- **最小测试程序 B（`A-09` 触摸屏变频器正反转，验证 `0x02 HMI_REG_DELTA_FRAME` 与 `QW80`）：**
  - 预设绑定：`MW20`=正转指令、`MW22`=反转指令、`MW24`=停机指令、`MW26`=目标频率(`0.1Hz`，如 `350` 代表 `35.0Hz`)；回写：`MW40`=实际频率、`MW42`=转速、`MW44`=方向(`-1/0/+1`)；输出：`Q0.0`=STF、`Q0.1`=STR、`Q0.2`=RUN灯、`QW80`=频率模拟量(`0..27648`)。

```scl
// A-09 最小真机 HMI + 模拟量闭环验证（OB1 SCL，使用非优化 M 区）
IF %MW24 <> 0 OR %I10.0 THEN
    %MW44 := 0;
ELSIF %MW20 <> 0 THEN
    %MW44 := 1;
ELSIF %MW22 <> 0 THEN
    %MW44 := -1;
END_IF;

%Q0.0 := (%MW44 = 1);
%Q0.1 := (%MW44 = -1);
%Q0.2 := (%MW44 <> 0);

IF %Q0.2 THEN
    %MW40 := %MW26;
    %MW42 := (%MW26 * 29) / 10;
    %QW80 := DINT_TO_INT((INT_TO_DINT(%MW26) * 27648) / 500);
ELSE
    %MW40 := 0;
    %MW42 := 0;
    %QW80 := 0;
END_IF;
```

- **执行步骤与 Pass/Fail 断言：**
  1. **断言 S2-1（真机偏移模板提示）：** 通道选 `西门子实体 PLC 以太网（S7 协议）` 时，界面弹出琥珀色告警并显示 **「套用 I10.0+ / IW96+」** 按钮；点击后打开 I/O 映射表确认所有 DI 变为 `I10.0+`；
  2. **断言 S2-2（无板载输入清零）：** 连接真机 IP（Rack `0` / Slot `1`，S7-300 选 `0/2`）并切至 RUN；置位虚拟按钮 `I10.0=1`，在博途监控表观察 `%I10.0` **持续稳定为 `TRUE` 不闪烁清零**，且 `Q0.0~Q0.6` 正常回驱 3D 数码管；
  3. **断言 S2-3（A-09 HMI 双向同步）：** 切入 `A-09` → 套用真机模板 → 连接真机 → 打开内置 **「触摸屏」** → 设定频率 `35.0 Hz` 并点「正转启动」→ 观察实体 PLC 中 `MW20=1`、`MW26=350`，3D 变频器与电机平滑正转加速，触摸屏同步回显实际频率 `35.0 Hz` 与转速 `~1015 rpm`，观察 RTT（记录实测 ms 值）；
  4. **断言 S2-4（物理拔网线急停）：** 运行态拔掉网线（或将实体 PLC 拨至 `STOP`），验证拔线触发 `DisconnectedFrozen` 输出清零，拨 `STOP` 准确退回琥珀色 `BridgeReady`。

---

### Suite S3 — 三菱 GX Simulator2 仿真（`MITSUBISHI_GX_SIM2`，含 32 位 MX v4 自动切换）

- **适用环境：** 本机已安装 `GX Works2` / `GX Works3`（内置 GX Simulator2/3）及官方 `MX Component`（`v5 x64` 或 `v4 x86`），并已在 `Communication Setup Utility` 中配置好逻辑站号（例如 Station `1` → `GX Simulator2`）。
- **最小测试程序（GX Works2 ST，对应 `A-01` 仿真模板 `X000~X002` → `Y000~Y007`）：**

```pascal
(* A-01 三菱最小 HIL 验证逻辑（八进制 X/Y） *)
Y000 := X000 AND NOT X001;
Y001 := X000 AND NOT X001;
Y002 := X000 AND NOT X001;
Y003 := X000 AND NOT X001;
Y004 := X000 AND NOT X001;
Y005 := X000 AND NOT X001;
Y006 := X000 AND NOT X001;
Y007 := X002;
```

- **执行步骤与 Pass/Fail 断言：**
  1. 在 GX Works2 中启动仿真并将虚拟 CPU 置 `RUN`；
  2. 软件打开 `A-01` → 通道选 `三菱 GX Simulator2（MX Component）` → 填入逻辑站号（如 `1`）→ 点 **「连接本机服务」**；
  3. **断言 S3-1（v4 32 位自动无缝分流）：** 若宿主机仅安装了 32 位 `MX Component v4`（Phase 0 报告 `mxComponentV5X64Registered: false, mxComponentV4X86Registered: true`），软件自动收到 `mx86_sidecar_required` 并无缝切起 `plc-bridge-mx86.exe`，任务管理器可见 32 位 `plc-bridge-mx86.exe` 无黑框运行，导出的诊断 JSON 中 `runtimeInfo.sidecarState.arch == "mx86"`；
  4. **断言 S3-2（八进制读写与稳定连续运行）：** 切换 3D 按钮验证 `X000..X002` ↔ `Y000..Y007` 稳定联动持续 `>= 30 秒` 无 COM 异常/无闪退；
  5. **断言 S3-3（STOP/RUN 识别与关闭仿真器急停）：** 在 GX Simulator2 切 `STOP` 验证进入 `BridgeReady`（读取 `SM400/M8000`），关闭 GX Simulator2 验证进入 `DisconnectedFrozen` 输出清零。

---

### Suite S4 — 三菱实体 PLC 以太网（`MITSUBISHI_MC_TCP`）

- **适用环境：** 局域网直连实体三菱 `FX5U` / `FX3U-ENET` / `Q` / `iQ-R`，PLC 以太网参数已开启 **SLMP / MC 3E Binary 协议（TCP，默认端口 `5000`）**（若测 Modbus TCP 备选通道，开启端口 `502`）。
- **最小测试程序：**
  - `A-01` 真机免清零模板：将 S3 中 `X000..X002` 替换为 **`M100..M102`**（或未插扩展模块的八进制高地址 `X100..X102`），输出仍为 `Y000..Y007`。
  - `A-09` HMI 同步寄存器：`D100`=正转、`D101`=反转、`D102`=停机、`D103`=目标频率(`0.1Hz`)；回写 `D110`=实际频率、`D111`=转速、`D112`=方向(`-1/0/+1`)；输出 `Y000`=STF、`Y001`=STR、`Y002`=RUN灯、`D200`=模拟量给定(`0..4000`)。
- **执行步骤与 Pass/Fail 断言：**
  1. **断言 S4-1（真机偏移模板与八进制拦截）：** 通道选 `三菱实体 PLC 以太网` → 点击 **「套用 M100+ 模板」**（或「套用 X100+ 八进制」）；打开 I/O 映射表尝试输入非法地址 `X008` 或 `Y019`，断言界面立即标红拒绝并提示八进制规则；
  2. **断言 S4-2（MC 3E 真机闭环）：** 填入 PLC IP 与端口（如 `5000`）→ 连接并验证 `M100+` 不被实体输入扫描清零、`Y000+` 实时驱动 3D 场景；
  3. **断言 S4-3（A-09 HMI 与断线急停）：** 若测 `A-09`，验证触摸屏写 `D100/D103` 与回读 `D110/D111/D112` 双向同步，物理拔网线触发 `DisconnectedFrozen` 清零。

---

### Suite S5 — IP 自动识别与通用 Modbus TCP 兜底（`GENERIC_MODBUS_TCP`）

- **适用环境：** 任意开启标准 Modbus TCP 从站（默认端口 `502`）的第三方或国产 PLC（汇川 H5U/AM/Easy、信捷 XD/XL、台达 AS/DVP、施耐德 M221/M241、CODESYS、欧姆龙或西门子/三菱 Modbus TCP 服务端），亦可先对任一已知 IP 校验只读自动探测能力。
- **执行步骤与 Pass/Fail 断言：**
  1. **断言 S5-1（只读自动识别、非标端口与兜底推荐）：** 在「PLC 通讯」面板顶部的 **「智能识别 PLC」** 栏输入目标 IP（或非标端口 `IP:端口`，如 `192.168.1.10:5020`）并点击 **「自动识别」**（或命令行运行 `plc-bridge-x64.exe --probe-plc <IP[:端口]>`）；若目标为西门子/三菱 PLC 应推荐对应原生协议，若仅开放 Modbus TCP 应自动推荐 **`通用 Modbus TCP（兜底）`** 并支持一键套用；连接成功后识别卡片自动收起释放底部诊断区视野；
  2. **断言 S5-2（预设模板与读写闭环）：** 通道切至 `通用 Modbus TCP（兜底）`，选择对应品牌地址预设（如 `标准通用`、`汇川`、`信捷`、`台达`、`CODESYS` 等），填写 IP / 端口（`502`）/ 从站号 `Unit ID`（默认 `1`）与 `0-based / 1-based` 选项；在 `A-01` 验证 `C0..C2`（DI）与 `C100..C107`（DO，或预设基址）双向实时联动，确认状态栏显示 **`Modbus 在线同步 · <RTT> ms`**（若填写可选 RUN 状态监测线圈并置 0，应如实退回琥珀色 `等待 PLC 切至 RUN`）；
  3. **断言 S5-3（断开保留配置与拔线急停）：** 点击 **「断开（保留配置）」** 确认 IP/端口/预设与 I/O 映射原样保留，点 **「重新连接」** 可直接恢复同步；运行态物理拔网线验证立即进入 `DisconnectedFrozen` 并清零输出。

---

## 4. Phase 5 — 通用功能、3D 交互与打包体验顺手巡检（选测但建议覆盖）

测试人员在有空余时间时，建议顺手抽测以下核心体验，有任何不顺手、卡顿、遮挡或改进建议均记录进反馈表：

| 巡检编号 | 模块与动作 | 关注点 |
| :--- | :--- | :--- |
| **U-01** | **窗口管理与双主题** | 主窗口及独立弹出的「原理图对照窗」按住标题栏空白区拖动、双击最大化、右上角按钮无冲突；切换亮/暗主题无文字裁切或遮挡 |
| **U-02** | **电工接线与 3D 仪表**（`E-01` / `E-05` / `E-07`） | 拖装导轨器件、3D 端子拖线/拆线/理线、合闸运行与短路跳闸；拿起台面 3D 万用表/钳形表/转速表测电压、电流、转速 |
| **U-03** | **3D 元器件百科** | 切换 5~10 个器件流畅无卡顿，拖拽旋转、XYZ 三轴剖切与爆炸拆解正常 |
| **U-04** | **存档与本地录屏** | 保存/重开 `.plcproj`；录屏 5 秒保存 `.webm`，用系统播放器或浏览器打开可**正常拖动进度条** |
| **U-05** | **卸载与无残留进程**（仅测 NSIS 安装包时） | 关闭软件并卸载后，任务管理器无残留 `plc-virtual-sim.exe`、`plc-bridge-x64.exe`、`plc-bridge-mx86.exe` |

---

## 5. 故障码（`diagnosticCode`）快速排障决策表

导出 `plc-hil-diagnostic-*.json` 后，先检查 `plcBridge.diagnosticCode`、`plcBridge.failureStage`、`plcBridge.freezeCause`、`plcBridge.firstError`、`plcBridge.port102Probe` 与 `sidecarLogs.logs`：

| `diagnosticCode` | 根因定位 | 测试方 / Agent 优先排查动作 |
| :--- | :--- | :--- |
| `ok` | 已处于 `PlcRunSynced` 同步态 | 若 3D 无动作，检查 I/O 映射表地址与 PLC 程序是否一致、以及 PLC 程序是否真的置位输出 |
| `plc_cpu_stopped` | 网络/COM 已通，但 CPU 为 `STOP` 或状态读取受限 | ① 确认外部 PLC 已拨至 `RUN`；② 查看 `plcBridge.firstError.rawError` 是否有 `s7_read_status_failed`（通常是未勾选 **PUT/GET**）；③ 三菱确认 `SM400`（FX5U）或 `M8000`（FX3U）可读 |
| `nettoplcsim_non_local_host` | `S7-1200 (G1)` 通道误填了非本机 IP（如仿真 CPU 内部 IP `192.168.0.1`） | 仿真 CPU 内部 IP 须填在 NetToPLCSim 的 `Plcsim IP` 栏，本软件「NetToPLCSim 监听地址」改为 `127.0.0.1`（或本机网卡监听 IP）；若需连局域网实体 PLC 请切至 `SIEMENS_S7_TCP` |
| `nettoplcsim_required` | 本机 `102` 端口未监听，未启动 NetToPLCSim 或监听在另一网卡 IP | 查看 `port102Probe.listeners`：若 NetToPLCSim 监听在本机其他网卡 IP，改填该 IP 或在 NetToPLCSim 改绑 `127.0.0.1`；否则启动 NetToPLCSim 并点击 `Start Server` |
| `port_102_occupied` | 本机 `102` 端口被 `s7oiehsx64`（`S7DOS Help Service`）或其他程序占用 | 核对 `port102Probe.ownerProcessName / ownerPid`；以管理员身份在 NetToPLCSim 中停止 `S7DOS` 服务并开启端口 `102` 转发后重连；非管理员机房请联系管理员或切内置软 PLC |
| `plcsim_adv_missing` | 未在标准路径找到 `Siemens.Simatic.Simulation.Runtime.Api.x64.dll` | 经典 S7-1200 (G1) 改选 `S7-1200 (G1) · NetToPLCSim` 子通道；如已装 PLCSIM Adv 但位于自定义目录，请将实际路径写入反馈报告 |
| `mx86_sidecar_required` | 宿主机仅装 32 位 MX Component v4 | 正常分流事件，软件会自动拉起 `plc-bridge-mx86.exe`；若随后报 `sidecar_binary_missing`，核查 `resources\sidecar\plc-bridge-mx86.exe` 是否被杀毒软件误删 |
| `mx_component_missing` | 注册表未检出 `ActUtlType64` 或 `ActUtlType` | 确认已安装三菱官方 MX Component 并完成逻辑站号测试（在 MX Communication Setup Utility 内自带测试先跑通） |
| `plc_not_reachable` | TCP 建链失败 / 超时 | 检查 `firstError.rawError`、`handshakeDurationMs` 与 `diagnosticDetail`：`ping` 目标 IP、核对端口（S7=`102` / MC 3E=`5000` / Modbus=`502`）、Windows 防火墙、机架/槽位（1200/1500=`0/1`，300=`0/2`） |
| `transport_disconnected` | 本机 Sidecar WebSocket 断开或进程退出触发即时安全急停（非连续丢帧） | 检查 `firstError.rawError`（如 `sidecar_ws_closed(code=1006)`）与 `sidecarLogs.logs`，确认 NetToPLCSim / Sidecar 未被关闭或杀软拦截 |
| `watchdog_timeout_frozen` | 运行中连续 3 周期失败，或超过当前通道看门狗上限未完成同步（直连以太网稳态 `500 ms` / 首包 `1500 ms`，仿真桥接稳态 `800 ms` / 首包 `2000 ms`；进程退出或 TCP 断开仍 `< 60 ms` 即刻急停）触发安全冻结并中止 Sidecar 写入 | 查看 `freezeCause`（`consecutive_missed_cycles` vs `wall_clock_watchdog`）、`watchdogTimeoutMs`、`freezeElapsedMs`、`firstError`、`p95RttUs` 与 `sidecarLogs.logs` 中的首周期/慢周期耗时，定位是网络丢包、PLC 扫描停滞还是桥接阻塞 |
| `connection_cancelled` | 用户在握手等待期间点击了「取消连接」 | 正常用户中断；确认目标参数无误后重新点击连接即可 |
| `connection_failed` | 驱动层执行期异常（如 S7 读写被拒、Modbus 异常码或 COM `Open()` 返回非零错误码） | 直接读取 `plcBridge.failureStage`、`plcBridge.firstError.rawError` 与 `sidecarLogs.logs` 末 20 行定位原始错误码 |
| `live_plc_hardware_forbidden_in_test_mode` | 进程环境变量带 `PLC_SIM_MODE=mock` 或 `NODE_ENV=test` | 清除上述环境变量后重新启动 `plc-virtual-sim.exe` |

---

## 6. 标准化反馈回传模板（请回传 JSON 或 Markdown）

测试完成后，请将以下结构化结果（连同任何失败项导出的 `plc-hil-diagnostic-*.json` 及必要截图）发回开发侧即可驱动下一轮定向优化：

```json
{
  "reportVersion": 1,
  "testedAt": "2026-12-XX",
  "packageFile": "plc-virtual-sim-0.1.0-win-x64-portable.zip",
  "hostMachine": {
    "os": "Windows 11 Pro 24H2",
    "gpu": "Intel UHD / NVIDIA RTX ...",
    "installedPlcSoftware": ["TIA Portal V18", "GX Works2", "MX Component v4/v5"],
    "availableHardware": ["S7-1214C", "FX5U-32MT"]
  },
  "phase0Cli": {
    "verifyCoiExitCode": 0,
    "x64ProbeJson": {},
    "mx86ProbeJson": {}
  },
  "hilResults": [
    {
      "suiteId": "S1_SIEMENS_PLCSIM",
      "status": "PASS | FAIL | SKIPPED_NO_HARDWARE",
      "hardwareModel": "S7-1200 G1 / S7-1500",
      "observedRttMs": 8.5,
      "notes": "填写现象、失败步骤与实际报错",
      "diagnosticFiles": ["plc-hil-diagnostic-A-01-xxxx.json"]
    },
    {
      "suiteId": "S2_SIEMENS_S7_TCP",
      "status": "PASS | FAIL | SKIPPED_NO_HARDWARE",
      "hardwareModel": "",
      "observedRttMs": null,
      "notes": "",
      "diagnosticFiles": []
    },
    {
      "suiteId": "S3_MITSUBISHI_GX_SIM2",
      "status": "PASS | FAIL | SKIPPED_NO_HARDWARE",
      "hardwareModel": "MX Component v4 / v5",
      "observedRttMs": null,
      "notes": "",
      "diagnosticFiles": []
    },
    {
      "suiteId": "S4_MITSUBISHI_MC_TCP",
      "status": "PASS | FAIL | SKIPPED_NO_HARDWARE",
      "hardwareModel": "FX5U / FX3U-ENET",
      "observedRttMs": null,
      "notes": "",
      "diagnosticFiles": []
    },
    {
      "suiteId": "S5_GENERIC_MODBUS_TCP",
      "status": "PASS | FAIL | SKIPPED_NO_HARDWARE",
      "hardwareModel": "汇川 / 信捷 / 台达 / CODESYS / 通用 Modbus TCP",
      "observedRttMs": null,
      "notes": "",
      "diagnosticFiles": []
    }
  ],
  "uxAndVisualIssues": [
    {
      "severity": "P0 | P1 | P2",
      "area": "大厅 / 电工工作台 / PLC场景 / 3D百科 / 触摸屏 / 安装包",
      "summary": "简述现象与复现步骤",
      "screenshotOrVideo": ""
    }
  ],
  "featureRequests": [
    {
      "priority": "high | medium | low",
      "summary": "希望新增或调整的功能与期望交互"
    }
  ]
}
```
