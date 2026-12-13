import type { BenchmarkAutomationSceneId } from './benchmark-scenes'

/**
 * Authoritative IEC 61131-3 Ladder Diagram (`LADDER ... END_LADDER`) benchmark demo programs
 * for all 20 automation scenes (`A-01..A-20`), per `docs/specs/feature-plc-editor.md` & `ADR-011`.
 *
 * - Every program body is pure `LADDER ... END_LADDER` with zero ST state-machine wrappers.
 * - Every rung carries a non-empty two-part TIA Portal style Chinese comment
 *   (`首行网络标题` + `次行工艺/步序说明`), and every local `VAR` declaration carries a trailing
 *   IEC Chinese comment `(* ... *)` consumed directly by the variable table.
 * - Zero horizontal series double-coils: multi-coil outputs use standard right-side parallel branches.
 * - The 16 open programming scenes (`A-01..A-08`, `A-11..A-13`, `A-16..A-20`) use strictly the v1 palette
 *   elements: contacts (`open/closed/rising/falling`), coils (`normal/set/reset`), `TON/TOF/CTU`,
 *   comparisons (`EQ/NE/GT/LT/GE/LE`), and `MOVE/ADD/SUB`.
 * - The 4 Phase-2 analog/HMI scenes (`A-09`, `A-10`, `A-14`, `A-15`) use standard `MUL/DIV/INT_TO_DINT/DINT_TO_INT`
 *   function boxes for read-only visualization.
 */
export const DEMO_LADDER_PROGRAMS: Readonly<Record<BenchmarkAutomationSceneId, string>> = {
  /* ------------------------------------------------------------------------ */
  /* A-01: 数码显示控制实训 (3 DI / 8 DO)                                      */
  /* ------------------------------------------------------------------------ */
  'A-01': `
PROGRAM Main
VAR_INPUT
  btn_start : BOOL;
  btn_stop  : BOOL;
  btn_reset : BOOL;
END_VAR
VAR_OUTPUT
  seg_a  : BOOL;
  seg_b  : BOOL;
  seg_c  : BOOL;
  seg_d  : BOOL;
  seg_e  : BOOL;
  seg_f  : BOOL;
  seg_g  : BOOL;
  seg_dp : BOOL;
END_VAR
VAR
  running : BOOL; (* 数码显示运行自锁标志 *)
  digit   : INT;  (* 当前显示数字 0..9 *)
  t_step  : TON;  (* 0.3s 节拍翻页定时器 *)
  pulse   : BOOL; (* 节拍定时完成单周期脉冲 *)
END_VAR
LADDER
  (* 启动与停止自锁控制 *)
  (* 按下启动按钮自锁运行，按下停止或复位按钮立即断开运行标志 *)
  [|btn_start|, |running|] |/btn_stop| |/btn_reset| (running);
  (* 清零复位：当前数字归 0 *)
  (* 按下复位按钮时将显示数字寄存器清零，回到数字 0 *)
  |btn_reset| MOVE(IN := 0, OUT => digit);
  (* 0.3s 节拍脉冲定时器 *)
  (* 运行状态下每 300ms 产生一个单扫描周期脉冲用于数字加 1 *)
  |running| |/pulse| t_step(IN, PT := T#300ms) (pulse);
  (* 每个节拍数字加 1 *)
  (* 收到节拍脉冲时将当前数字寄存器递增 1 *)
  |pulse| ADD(IN1 := digit, IN2 := 1, OUT => digit);
  (* 计满 9 后自动回 0 循环 *)
  (* 数字超过 9 时自动复位为 0，实现 0→9 循环滚动显示 *)
  |running| GT(IN1 := digit, IN2 := 9, OUT) MOVE(IN := 0, OUT => digit);
  (* 数码管段 a 译码输出 *)
  (* 共阴七段译码：数字不为 1、4 时点亮顶横段 a *)
  |running| NE(IN1 := digit, IN2 := 1, OUT) NE(IN1 := digit, IN2 := 4, OUT) (seg_a);
  (* 数码管段 b 译码输出 *)
  (* 共阴七段译码：数字不为 5、6 时点亮右上竖段 b *)
  |running| NE(IN1 := digit, IN2 := 5, OUT) NE(IN1 := digit, IN2 := 6, OUT) (seg_b);
  (* 数码管段 c 译码输出 *)
  (* 共阴七段译码：数字不为 2 时点亮右下竖段 c *)
  |running| NE(IN1 := digit, IN2 := 2, OUT) (seg_c);
  (* 数码管段 d 译码输出 *)
  (* 共阴七段译码：数字不为 1、4、7 时点亮底横段 d *)
  |running| NE(IN1 := digit, IN2 := 1, OUT) NE(IN1 := digit, IN2 := 4, OUT) NE(IN1 := digit, IN2 := 7, OUT) (seg_d);
  (* 数码管段 e 译码输出 *)
  (* 共阴七段译码：数字为 0、2、6、8 时点亮左下竖段 e *)
  |running| [EQ(IN1 := digit, IN2 := 0, OUT), EQ(IN1 := digit, IN2 := 2, OUT), EQ(IN1 := digit, IN2 := 6, OUT), EQ(IN1 := digit, IN2 := 8, OUT)] (seg_e);
  (* 数码管段 f 译码输出 *)
  (* 共阴七段译码：数字不为 1、2、3、7 时点亮左上竖段 f *)
  |running| NE(IN1 := digit, IN2 := 1, OUT) NE(IN1 := digit, IN2 := 2, OUT) NE(IN1 := digit, IN2 := 3, OUT) NE(IN1 := digit, IN2 := 7, OUT) (seg_f);
  (* 数码管段 g 译码输出 *)
  (* 共阴七段译码：数字不为 0、1、7 时点亮中横段 g *)
  |running| NE(IN1 := digit, IN2 := 0, OUT) NE(IN1 := digit, IN2 := 1, OUT) NE(IN1 := digit, IN2 := 7, OUT) (seg_g);
  (* 运行状态小数点指示 *)
  (* 系统处于自动循环显示期间常亮小数点段 dp *)
  |running| (seg_dp);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-02: 装配流水线控制实训 (9 DI / 7 DO)                                    */
  /* ------------------------------------------------------------------------ */
  'A-02': `
PROGRAM Main
VAR_INPUT
  btn_start     : BOOL;
  btn_stop      : BOOL;
  btn_reset     : BOOL;
  sq_base_entry : BOOL;
  sq_part_a_pos : BOOL;
  sq_part_b_pos : BOOL;
  sq_press_pos  : BOOL;
  sq_press_down : BOOL;
  sq_exit_done  : BOOL;
END_VAR
VAR_OUTPUT
  km_belt       : BOOL;
  yv_base_push  : BOOL;
  yv_drop_a     : BOOL;
  yv_drop_b     : BOOL;
  yv_press_down : BOOL;
  yv_sort_eject : BOOL;
  lamp_run      : BOOL;
END_VAR
VAR
  running   : BOOL; (* 流水线自动运行自锁标志 *)
  step      : INT;  (* 当前工艺步号 0..9 *)
  next_step : INT;  (* 本扫描周期目标步号缓冲 *)
  t_push    : TON;  (* 底座上料推缸延时 0.3s *)
  t_drop_a  : TON;  (* A 零件落料延时 0.35s *)
  t_drop_b  : TON;  (* B 零件落料延时 0.35s *)
  t_retract : TON;  (* 压装气缸退回延时 0.45s *)
  t_eject   : TON;  (* 成品出料排空延时 0.35s *)
END_VAR
LADDER
  (* 流水线启停自锁与复位 *)
  (* 启动后自锁运行，停机或复位按钮切断自动运行状态 *)
  [|btn_start|, |running|] |/btn_stop| |/btn_reset| (running);
  (* 复位按钮将工艺步号清零 *)
  (* 按下复位按钮后回到初始步 0（底座上料准备） *)
  |btn_reset| MOVE(IN := 0, OUT => step);
  (* 同步本扫描周期目标步号（工艺步号对照表） *)
  (* 步0底座上料｜步1送往A位｜步2落A件｜步3送往B位｜步4落B件｜步5送往压装｜步6压装下压｜步7压头退回｜步8送往成品口｜步9成品分拣出料 *)
  MOVE(IN := step, OUT => next_step);
  (* 步 0 底座上料超时保护定时 0.3s *)
  (* 底座推出阶段计时 300ms，与到位光电共同保障上料转换 *)
  |running| EQ(IN1 := step, IN2 := 0, OUT) t_push(IN, PT := T#300ms);
  (* 步 2 A 零件落料定时 0.35s *)
  (* 托盘停在 A 料仓正下方时，保持电磁阀开启 350ms 完成落料 *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) t_drop_a(IN, PT := T#350ms);
  (* 步 4 B 零件落料定时 0.35s *)
  (* 托盘停在 B 料仓正下方时，保持电磁阀开启 350ms 完成落料 *)
  |running| EQ(IN1 := step, IN2 := 4, OUT) t_drop_b(IN, PT := T#350ms);
  (* 步 7 压装气缸退回等待定时 0.45s *)
  (* 压装下压完成后失电复位压头，等待 450ms 确保完全抬起再启皮带 *)
  |running| EQ(IN1 := step, IN2 := 7, OUT) t_retract(IN, PT := T#450ms);
  (* 步 9 成品出料排空定时 0.35s *)
  (* 成品推入滑槽后持续输送 350ms 清空末端通道再启动下一件 *)
  |running| EQ(IN1 := step, IN2 := 9, OUT) t_eject(IN, PT := T#350ms);
  (* 步 0→1：底座上料到位转主带输送 *)
  (* 入口光电检测到托盘到位或推料定时到，切入步 1 运往 A 工位 *)
  |running| EQ(IN1 := step, IN2 := 0, OUT) [|sq_base_entry|, |t_push.Q|] MOVE(IN := 1, OUT => next_step);
  (* 步 1→2：到达 A 零件工位光电停带 *)
  (* A 工位光电触发后切入步 2 停带执行 A 零件落料 *)
  |running| EQ(IN1 := step, IN2 := 1, OUT) |sq_part_a_pos| MOVE(IN := 2, OUT => next_step);
  (* 步 2→3：A 零件落料延时完成 *)
  (* A 落料定时器到后切入步 3，重新启动主输送带运往 B 工位 *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) |t_drop_a.Q| MOVE(IN := 3, OUT => next_step);
  (* 步 3→4：到达 B 零件工位光电停带 *)
  (* B 工位光电触发后切入步 4 停带执行 B 零件落料 *)
  |running| EQ(IN1 := step, IN2 := 3, OUT) |sq_part_b_pos| MOVE(IN := 4, OUT => next_step);
  (* 步 4→5：B 零件落料延时完成 *)
  (* B 落料定时器到后切入步 5，输送装配体前往压装工位 *)
  |running| EQ(IN1 := step, IN2 := 4, OUT) |t_drop_b.Q| MOVE(IN := 5, OUT => next_step);
  (* 步 5→6：到达压装工位光电停带 *)
  (* 压装工位光电检测到托盘到位后停带，切入步 6 执行压合 *)
  |running| EQ(IN1 := step, IN2 := 5, OUT) |sq_press_pos| MOVE(IN := 6, OUT => next_step);
  (* 步 6→7：压装气缸下压到位 *)
  (* 压装下限磁性开关吸合表明压合到位，切入步 7 退回压头 *)
  |running| EQ(IN1 := step, IN2 := 6, OUT) |sq_press_down| MOVE(IN := 7, OUT => next_step);
  (* 步 7→8：压装气缸退回延时结束 *)
  (* 确认压头已退回安全高度后，切入步 8 运往末端成品出料口 *)
  |running| EQ(IN1 := step, IN2 := 7, OUT) |t_retract.Q| MOVE(IN := 8, OUT => next_step);
  (* 步 8→9：输送至成品滑槽触发分拣 *)
  (* 末端出口光电检测到成品到达后，切入步 9 推料出站 *)
  |running| EQ(IN1 := step, IN2 := 8, OUT) |sq_exit_done| MOVE(IN := 9, OUT => next_step);
  (* 步 9→0：成品出料排空完毕回初始步 *)
  (* 排空延时结束回到步 0，开始下一件底座上料循环 *)
  |running| EQ(IN1 := step, IN2 := 9, OUT) |t_eject.Q| MOVE(IN := 0, OUT => next_step);
  (* 统一写入本周期最终步号 *)
  (* 防止同一扫描周期内连续跨步跳变，保证每拍最多推进 1 步 *)
  MOVE(IN := next_step, OUT => step);
  (* 主输送带电机驱动输出 *)
  (* 仅在步 1、3、5、8、9 等输送/出料工步运行主带，加工工步自动停带 *)
  |running| [EQ(IN1 := step, IN2 := 1, OUT), EQ(IN1 := step, IN2 := 3, OUT), EQ(IN1 := step, IN2 := 5, OUT), EQ(IN1 := step, IN2 := 8, OUT), EQ(IN1 := step, IN2 := 9, OUT)] (km_belt);
  (* 底座推缸电磁阀输出 *)
  (* 步 0 期间驱动底座推料气缸将空底座推上输送带 *)
  |running| EQ(IN1 := step, IN2 := 0, OUT) (yv_base_push);
  (* A 料仓落料阀输出 *)
  (* 步 2 期间打开 A 料仓电磁阀投放零件 A *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) (yv_drop_a);
  (* B 料仓落料阀输出 *)
  (* 步 4 期间打开 B 料仓电磁阀投放零件 B *)
  |running| EQ(IN1 := step, IN2 := 4, OUT) (yv_drop_b);
  (* 压装气缸下压阀输出 *)
  (* 步 6 期间驱动压装气缸下压压合工件 *)
  |running| EQ(IN1 := step, IN2 := 6, OUT) (yv_press_down);
  (* 成品分拣推缸输出 *)
  (* 步 8 出口到位瞬间及步 9 全程驱动末端成品推料气缸 *)
  |running| [EQ(IN1 := step, IN2 := 8, OUT) |sq_exit_done|, EQ(IN1 := step, IN2 := 9, OUT)] (yv_sort_eject);
  (* 运行状态指示灯输出 *)
  (* 自动流水线运行自锁期间常亮绿色运行灯 *)
  |running| (lamp_run);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-03: 十字路口交通灯控制实训 (4 DI / 8 DO)                                 */
  /* ------------------------------------------------------------------------ */
  'A-03': `
PROGRAM Main
VAR_INPUT
  btn_start         : BOOL;
  btn_stop          : BOOL;
  btn_night_flash   : BOOL;
  btn_emergency_red : BOOL;
END_VAR
VAR_OUTPUT
  ew_red       : BOOL;
  ew_yellow    : BOOL;
  ew_green     : BOOL;
  ns_red       : BOOL;
  ns_yellow    : BOOL;
  ns_green     : BOOL;
  ew_ped_green : BOOL;
  ns_ped_green : BOOL;
END_VAR
VAR
  running     : BOOL; (* 交通灯系统总运行自锁标志 *)
  norm_run    : BOOL; (* 正常六相位自动运行使能位 *)
  phase       : INT;  (* 当前交通信号相位号 0..5 *)
  t_green     : TON;  (* 绿灯通行定时 1.2s *)
  t_yellow    : TON;  (* 黄灯警示定时 0.4s *)
  t_clear     : TON;  (* 全红清口安全间隔定时 0.2s *)
  t_flash_on  : TON;  (* 夜间黄闪亮半周期定时 0.3s *)
  t_flash_off : TON;  (* 夜间黄闪灭半周期定时 0.3s *)
  flash_bit   : BOOL; (* 夜间黄闪方波脉冲输出位 *)
END_VAR
LADDER
  (* 路口控制器启停自锁 *)
  (* 按下启动进入自动配时控制，按下停止关闭正常相位 *)
  [|btn_start|, |running|] |/btn_stop| (running);
  (* 正常自动相位使能（优先响应应急与夜闪） *)
  (* 相位表：0东西绿｜1东西黄｜2全红清口｜3南北绿｜4南北黄｜5全红清口；应急全红或夜间黄闪时自动屏蔽常规配时 *)
  |running| |/btn_emergency_red| |/btn_night_flash| (norm_run);
  (* 夜间黄闪 0.3s 亮周期定时 *)
  (* 与 t_flash_off 构成对称多谐振荡器，产生 0.6s 周期闪烁位 *)
  |/t_flash_off.Q| t_flash_on(IN, PT := T#300ms) (flash_bit);
  (* 夜间黄闪 0.3s 灭周期定时 *)
  (* 亮周期定时满后启动灭周期，满 300ms 复位振荡循环 *)
  |t_flash_on.Q| t_flash_off(IN, PT := T#300ms);
  (* 绿灯相位定时 1.2s（东西相 0 / 南北相 3） *)
  (* 东西或南北通行绿灯阶段计时 1200ms 后切换黄灯 *)
  |norm_run| [EQ(IN1 := phase, IN2 := 0, OUT), EQ(IN1 := phase, IN2 := 3, OUT)] t_green(IN, PT := T#1200ms);
  (* 黄灯相位定时 0.4s（东西相 1 / 南北相 4） *)
  (* 通行结束前黄灯警示 400ms，提示车辆清空路口 *)
  |norm_run| [EQ(IN1 := phase, IN2 := 1, OUT), EQ(IN1 := phase, IN2 := 4, OUT)] t_yellow(IN, PT := T#400ms);
  (* 全红清口定时 0.2s（清口相 2 / 清口相 5） *)
  (* 两方向切换前全红清口 200ms，杜绝绿灯冲突 *)
  |norm_run| [EQ(IN1 := phase, IN2 := 2, OUT), EQ(IN1 := phase, IN2 := 5, OUT)] t_clear(IN, PT := T#200ms);
  (* 相位定时到自动切入下一相位 *)
  (* 任一相位定时器时间到即递增相位寄存器 phase *)
  |norm_run| [|t_green.Q|, |t_yellow.Q|, |t_clear.Q|] ADD(IN1 := phase, IN2 := 1, OUT => phase);
  (* 6 相循环结束回 0 *)
  (* 相位超过 5 后回零至东西绿灯相 0，周而复始 *)
  |norm_run| GT(IN1 := phase, IN2 := 5, OUT) MOVE(IN := 0, OUT => phase);
  (* 东西向绿灯与人行绿灯并联输出（相位 0） *)
  (* 仅相位 0 放行东西向直行车流与东西向人行横道 *)
  |norm_run| EQ(IN1 := phase, IN2 := 0, OUT) [(ew_green), (ew_ped_green)];
  (* 东西向黄灯输出（相位 1 或夜间黄闪） *)
  (* 常规相位 1 常亮，夜间黄闪模式下随 flash_bit 闪烁 *)
  [|btn_night_flash| |/btn_emergency_red| |flash_bit|, |norm_run| EQ(IN1 := phase, IN2 := 1, OUT)] (ew_yellow);
  (* 东西向红灯输出（应急全红或相位 2..5） *)
  (* 应急全红最高优先，或在清口相及南北放行相亮东西红灯 *)
  [|btn_emergency_red|, |norm_run| GE(IN1 := phase, IN2 := 2, OUT)] (ew_red);
  (* 南北向绿灯与人行绿灯并联输出（相位 3） *)
  (* 仅相位 3 放行南北向车流与人行横道，与东西绿灯严格互斥 *)
  |norm_run| EQ(IN1 := phase, IN2 := 3, OUT) [(ns_green), (ns_ped_green)];
  (* 南北向黄灯输出（相位 4 或夜间黄闪） *)
  (* 常规相位 4 常亮，夜间黄闪模式下与东西黄灯同步闪烁 *)
  [|btn_night_flash| |/btn_emergency_red| |flash_bit|, |norm_run| EQ(IN1 := phase, IN2 := 4, OUT)] (ns_yellow);
  (* 南北向红灯输出（应急全红或相位 0..2、5） *)
  (* 应急全红或东西放行/清口期间亮南北红灯禁行 *)
  [|btn_emergency_red|, |norm_run| LE(IN1 := phase, IN2 := 2, OUT), |norm_run| EQ(IN1 := phase, IN2 := 5, OUT)] (ns_red);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-04: 水塔水位控制实训 (6 DI, 1 AI / 4 DO)                                */
  /* ------------------------------------------------------------------------ */
  'A-04': `
PROGRAM Main
VAR_INPUT
  btn_auto_start       : BOOL;
  btn_stop             : BOOL;
  sensor_s1_tower_high : BOOL;
  sensor_s2_tower_low  : BOOL;
  sensor_s3_pool_high  : BOOL;
  sensor_s4_pool_low   : BOOL;
  ai_tower_level       : INT;
END_VAR
VAR_OUTPUT
  pump_motor       : BOOL;
  inlet_pool_valve : BOOL;
  lamp_running     : BOOL;
  lamp_alarm       : BOOL;
END_VAR
VAR
  auto_mode : BOOL; (* 自动水位控制运行自锁标志 *)
END_VAR
LADDER
  (* 自动水位模式启停自锁 *)
  (* 按下自动启动按钮自锁投入，按下停止按钮退出自动供水 *)
  [|btn_auto_start|, |auto_mode|] |/btn_stop| (auto_mode);
  (* 蓄水池补水阀控制 *)
  (* 自动运行期间若蓄水池未达高液位 S3，则开启市政补水电磁阀 *)
  |auto_mode| |/sensor_s3_pool_high| (inlet_pool_valve);
  (* 抽水泵启停滞回与防干抽联锁 *)
  (* 水塔低于 S2 启动并自锁、达高液位 S1 停泵，且串联蓄水池有水 S4 防干转 *)
  |auto_mode| [|/sensor_s2_tower_low|, |pump_motor|] |/sensor_s1_tower_high| |sensor_s4_pool_low| (pump_motor);
  (* 自动运行指示灯输出 *)
  (* 系统处于自动水位控制状态时点亮绿色运行灯 *)
  |auto_mode| (lamp_running);
  (* 蓄水池缺水报警灯输出 *)
  (* 自动模式下蓄水池低于 S4 低液位时立即点亮缺水报警灯 *)
  |auto_mode| |/sensor_s4_pool_low| (lamp_alarm);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-05: 抢答器控制实训 (6 DI / 9 DO)                                        */
  /* ------------------------------------------------------------------------ */
  'A-05': `
PROGRAM Main
VAR_INPUT
  btn_host_start : BOOL;
  btn_host_reset : BOOL;
  btn_team_1     : BOOL;
  btn_team_2     : BOOL;
  btn_team_3     : BOOL;
  btn_team_4     : BOOL;
END_VAR
VAR_OUTPUT
  lamp_team_1 : BOOL;
  lamp_team_2 : BOOL;
  lamp_team_3 : BOOL;
  lamp_team_4 : BOOL;
  lamp_foul   : BOOL;
  buzzer      : BOOL;
  bcd_0       : BOOL;
  bcd_1       : BOOL;
  bcd_2       : BOOL;
END_VAR
VAR
  round_open   : BOOL; (* 主持人已发令开放本轮抢答标志 *)
  winner_seat  : INT;  (* 锁存的最先抢答席位号 0..4 *)
  foul_latched : BOOL; (* 提前拍钮违规抢答锁存标志 *)
  t_buzz       : TON;  (* 声光蜂鸣器 0.5s 鸣响定时 *)
END_VAR
LADDER
  (* 主持人复位清零回合状态与席位锁存 *)
  (* 清除胜出席位号并并联复位抢答开放标志与违规标志 *)
  |btn_host_reset| MOVE(IN := 0, OUT => winner_seat) [(R round_open), (R foul_latched)];
  (* 主持人按下开始开放本轮抢答窗口 *)
  (* 未复位且无人抢答/未违规时，置位本轮允许抢答标志 *)
  |/btn_host_reset| |btn_host_start| EQ(IN1 := winner_seat, IN2 := 0, OUT) |/foul_latched| (S round_open);
  (* 1# 选手先手抢答锁存 *)
  (* 当前席位号为 0 时优先记录 1# 席位，后续拍钮自然互锁 *)
  |/btn_host_reset| EQ(IN1 := winner_seat, IN2 := 0, OUT) |/foul_latched| |btn_team_1| MOVE(IN := 1, OUT => winner_seat);
  (* 2# 选手先手抢答锁存 *)
  (* 当前席位号为 0 时记录 2# 席位号并锁定本轮 *)
  |/btn_host_reset| EQ(IN1 := winner_seat, IN2 := 0, OUT) |/foul_latched| |btn_team_2| MOVE(IN := 2, OUT => winner_seat);
  (* 3# 选手先手抢答锁存 *)
  (* 当前席位号为 0 时记录 3# 席位号并锁定本轮 *)
  |/btn_host_reset| EQ(IN1 := winner_seat, IN2 := 0, OUT) |/foul_latched| |btn_team_3| MOVE(IN := 3, OUT => winner_seat);
  (* 4# 选手先手抢答锁存 *)
  (* 当前席位号为 0 时记录 4# 席位号并锁定本轮 *)
  |/btn_host_reset| EQ(IN1 := winner_seat, IN2 := 0, OUT) |/foul_latched| |btn_team_4| MOVE(IN := 4, OUT => winner_seat);
  (* 提前拍钮违规抢答判别 *)
  (* 主持人尚未置位 round_open 即出现非零席位号，判定违规并锁存 *)
  |/btn_host_reset| |/round_open| GT(IN1 := winner_seat, IN2 := 0, OUT) (S foul_latched);
  (* 抢答提示蜂鸣器 0.5s 定时 *)
  (* 任一席位锁存后启动 500ms 定时，超时自动止鸣 *)
  GT(IN1 := winner_seat, IN2 := 0, OUT) t_buzz(IN, PT := T#500ms);
  (* 1# 选手合法抢答指示灯 *)
  (* 席位号为 1 且未违规时点亮 1# 席位灯 *)
  EQ(IN1 := winner_seat, IN2 := 1, OUT) |/foul_latched| (lamp_team_1);
  (* 2# 选手合法抢答指示灯 *)
  (* 席位号为 2 且未违规时点亮 2# 席位灯 *)
  EQ(IN1 := winner_seat, IN2 := 2, OUT) |/foul_latched| (lamp_team_2);
  (* 3# 选手合法抢答指示灯 *)
  (* 席位号为 3 且未违规时点亮 3# 席位灯 *)
  EQ(IN1 := winner_seat, IN2 := 3, OUT) |/foul_latched| (lamp_team_3);
  (* 4# 选手合法抢答指示灯 *)
  (* 席位号为 4 且未违规时点亮 4# 席位灯 *)
  EQ(IN1 := winner_seat, IN2 := 4, OUT) |/foul_latched| (lamp_team_4);
  (* 违规报警红灯输出 *)
  (* 发生提前抢答违规时常亮违规红灯直至主持人复位 *)
  |foul_latched| (lamp_foul);
  (* 声光提示蜂鸣器输出 *)
  (* 锁存席位后在 0.5s 定时未结束前驱动蜂鸣器鸣响 *)
  GT(IN1 := winner_seat, IN2 := 0, OUT) |/t_buzz.Q| (buzzer);
  (* 席位号 BCD 编码 bit0 输出 *)
  (* 1#（001）与 3#（011）席位时置位 BCD 最低位 *)
  [EQ(IN1 := winner_seat, IN2 := 1, OUT), EQ(IN1 := winner_seat, IN2 := 3, OUT)] (bcd_0);
  (* 席位号 BCD 编码 bit1 输出 *)
  (* 2#（010）与 3#（011）席位时置位 BCD 中间位 *)
  [EQ(IN1 := winner_seat, IN2 := 2, OUT), EQ(IN1 := winner_seat, IN2 := 3, OUT)] (bcd_1);
  (* 席位号 BCD 编码 bit2 输出 *)
  (* 4#（100）席位时置位 BCD 最高位 *)
  EQ(IN1 := winner_seat, IN2 := 4, OUT) (bcd_2);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-06: 四节传送带控制实训 (8 DI / 6 DO)                                    */
  /* ------------------------------------------------------------------------ */
  'A-06': `
PROGRAM Main
VAR_INPUT
  btn_start      : BOOL;
  btn_stop       : BOOL;
  sensor_m1_load : BOOL;
  sensor_m2_load : BOOL;
  sensor_m3_load : BOOL;
  sensor_m4_load : BOOL;
  fault_m2_jam   : BOOL;
  fault_m3_jam   : BOOL;
END_VAR
VAR_OUTPUT
  motor_m1   : BOOL;
  motor_m2   : BOOL;
  motor_m3   : BOOL;
  motor_m4   : BOOL;
  feeder_run : BOOL;
  alarm_horn : BOOL;
END_VAR
VAR
  start_req : BOOL; (* 产线运行请求自锁标志 *)
  t_m3_on   : TON;  (* 逆物流启动 M3 延时 0.2s *)
  t_m2_on   : TON;  (* 逆物流启动 M2 延时 0.2s *)
  t_m1_on   : TON;  (* 逆物流启动 M1 延时 0.2s *)
  t_feed_on : TON;  (* 逆物流启动供料器延时 0.2s *)
  t_m1_off  : TOF;  (* 顺物流停机 M1 排空延时 0.3s *)
  t_m2_off  : TOF;  (* 顺物流停机 M2 排空延时 0.6s *)
  t_m3_off  : TOF;  (* 顺物流停机 M3 排空延时 0.9s *)
  t_m4_off  : TOF;  (* 顺物流停机 M4 排空延时 1.2s *)
  any_fault : BOOL; (* 中游传送带堵料故障汇总位 *)
END_VAR
LADDER
  (* 产线启停自锁控制 *)
  (* 启动自锁保持运行请求，停机后通过 TOF 依次顺物流排空停机 *)
  [|btn_start|, |start_req|] |/btn_stop| (start_req);
  (* 堵料故障汇总与声光报警并联输出 *)
  (* M2 或 M3 发生堵料时立即汇总故障位并触发声光报警器 *)
  [|fault_m2_jam|, |fault_m3_jam|] [(any_fault), (alarm_horn)];
  (* 逆物流启动：M4 启动后延时 0.2s 启 M3 *)
  (* 先启最下游 M4，确认无堵料故障延时 200ms 许启 M3 *)
  |start_req| |/any_fault| t_m3_on(IN, PT := T#200ms);
  (* 逆物流启动：M3 就绪后延时 0.2s 启 M2 *)
  (* M3 已建速且 M2 无堵料，延时 200ms 许启 M2 *)
  |t_m3_on.Q| |/fault_m2_jam| t_m2_on(IN, PT := T#200ms);
  (* 逆物流启动：M2 就绪后延时 0.2s 启 M1 *)
  (* M2 已建速，延时 200ms 许启最上游传送带 M1 *)
  |t_m2_on.Q| t_m1_on(IN, PT := T#200ms);
  (* 逆物流启动：M1 就绪后延时 0.2s 启供料器 *)
  (* 全部四节皮带建速完毕后才开启供料器，防堆积 *)
  |t_m1_on.Q| t_feed_on(IN, PT := T#200ms);
  (* 顺物流延时停机：M1 断电延时 0.3s 排空 *)
  (* 停机时供料器先停，M1 继续运行 300ms 排空本段物料 *)
  |t_m1_on.Q| |/any_fault| t_m1_off(IN, PT := T#300ms);
  (* 顺物流延时停机：M2 断电延时 0.6s 排空 *)
  (* M2 延时 600ms 停机，确保承接完 M1 余料 *)
  |t_m2_on.Q| |/fault_m2_jam| t_m2_off(IN, PT := T#600ms);
  (* 顺物流延时停机：M3 断电延时 0.9s 排空 *)
  (* M3 延时 900ms 停机，承接完 M2 余料 *)
  |t_m3_on.Q| |/fault_m3_jam| t_m3_off(IN, PT := T#900ms);
  (* 顺物流延时停机：M4 断电延时 1.2s 排空 *)
  (* 最下游 M4 最后延时 1200ms 停机，彻底清空全线物料 *)
  |start_req| t_m4_off(IN, PT := T#1200ms);
  (* 上游供料器输出与故障联锁 *)
  (* 全线无故障且四段皮带建速后方允许供料 *)
  |t_feed_on.Q| |/any_fault| (feeder_run);
  (* 1# 传送带电机 M1 输出 *)
  (* 下游 M2/M3 任意堵料时立即联锁急停上游 M1 *)
  |t_m1_off.Q| |/any_fault| (motor_m1);
  (* 2# 传送带电机 M2 输出 *)
  (* 本段发生堵料故障时立即断开 M2 *)
  |t_m2_off.Q| |/fault_m2_jam| (motor_m2);
  (* 3# 传送带电机 M3 输出 *)
  (* 本段发生堵料故障时立即断开 M3 *)
  |t_m3_off.Q| |/fault_m3_jam| (motor_m3);
  (* 4# 传送带电机 M4 输出 *)
  (* 下游 M4 最先启动、最后停机，堵料时继续排空下游物料 *)
  |t_m4_off.Q| (motor_m4);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-07: 机械手控制实训 (8 DI / 5 DO)                                        */
  /* ------------------------------------------------------------------------ */
  'A-07': `
PROGRAM Main
VAR_INPUT
  btn_start     : BOOL;
  btn_stop      : BOOL;
  sq_up         : BOOL;
  sq_down       : BOOL;
  sq_left       : BOOL;
  sq_right      : BOOL;
  sq_part_left  : BOOL;
  sq_part_right : BOOL;
END_VAR
VAR_OUTPUT
  yv_down  : BOOL;
  yv_up    : BOOL;
  yv_right : BOOL;
  yv_left  : BOOL;
  yv_clamp : BOOL;
END_VAR
VAR
  running    : BOOL; (* 机械手自动搬运自锁标志 *)
  step       : INT;  (* 当前搬运步号 0..8 *)
  next_step  : INT;  (* 本周期目标步号缓冲 *)
  t_grip_on  : TON;  (* 气动夹爪夹紧确认延时 0.25s *)
  t_grip_off : TON;  (* 气动夹爪松开确认延时 0.25s *)
END_VAR
LADDER
  (* 机械手自动搬运启停自锁 *)
  (* 按下启动进入循环取放，按下停止暂停动作 *)
  [|btn_start|, |running|] |/btn_stop| (running);
  (* 同步当前步号（搬运步序对照表） *)
  (* 步0左上原位待料｜步1下降取件｜步2夹紧延时｜步3载件上升｜步4右移｜步5下降放件｜步6松开延时｜步7空载上升｜步8左移回原位 *)
  MOVE(IN := step, OUT => next_step);
  (* 步 2 夹爪夹紧确认定时 0.25s *)
  (* 步 2 闭合夹爪并保持 250ms 确保工件抓稳后再上升 *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) t_grip_on(IN, PT := T#250ms);
  (* 步 6 夹爪松开确认定时 0.25s *)
  (* 步 6 失电松开夹爪并等待 250ms 确保工件完全释放后再上升 *)
  |running| EQ(IN1 := step, IN2 := 6, OUT) t_grip_off(IN, PT := T#250ms);
  (* 步 0→1：原位就绪且左料台有件 *)
  (* 确认在左上原位且左台检测到工件后，转入步 1 下降取件 *)
  |running| EQ(IN1 := step, IN2 := 0, OUT) |sq_up| |sq_left| |sq_part_left| MOVE(IN := 1, OUT => next_step);
  (* 步 1→2：下降至下限位 *)
  (* 到达下限位 SQ2 后停止下降，转入步 2 闭合夹爪 *)
  |running| EQ(IN1 := step, IN2 := 1, OUT) |sq_down| MOVE(IN := 2, OUT => next_step);
  (* 步 2→3：夹爪夹紧延时到 *)
  (* 夹紧定时完成转入步 3 垂直提升工件 *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) |t_grip_on.Q| MOVE(IN := 3, OUT => next_step);
  (* 步 3→4：载件上升至上限位 *)
  (* 到达上限位 SQ1 确保越过障碍后，转入步 4 右移 *)
  |running| EQ(IN1 := step, IN2 := 3, OUT) |sq_up| MOVE(IN := 4, OUT => next_step);
  (* 步 4→5：横移至右限位 *)
  (* 到达右工位限位 SQ4 后停止横移，转入步 5 下降放料 *)
  |running| EQ(IN1 := step, IN2 := 4, OUT) |sq_right| MOVE(IN := 5, OUT => next_step);
  (* 步 5→6：右工位下降至下限位 *)
  (* 工件平稳落台触发下限位 SQ2 后，转入步 6 松开夹爪 *)
  |running| EQ(IN1 := step, IN2 := 5, OUT) |sq_down| MOVE(IN := 6, OUT => next_step);
  (* 步 6→7：夹爪松开延时到 *)
  (* 夹爪松开定时完成后转入步 7 空载上升 *)
  |running| EQ(IN1 := step, IN2 := 6, OUT) |t_grip_off.Q| MOVE(IN := 7, OUT => next_step);
  (* 步 7→8：空载上升至上限位 *)
  (* 到达上限位 SQ1 后转入步 8 左移返回原位 *)
  |running| EQ(IN1 := step, IN2 := 7, OUT) |sq_up| MOVE(IN := 8, OUT => next_step);
  (* 步 8→0：左移回原位完成循环 *)
  (* 触发左限位 SQ3 回到初始步 0，等待下一工件 *)
  |running| EQ(IN1 := step, IN2 := 8, OUT) |sq_left| MOVE(IN := 0, OUT => next_step);
  (* 更新本周期最终步号 *)
  (* 将目标步号写回 step，防止单周期多次跃迁 *)
  MOVE(IN := next_step, OUT => step);
  (* 上升电磁阀输出（回原位与两处提升） *)
  (* 步 0/3/7 未达上限位时驱动上升，串上限位常闭防越程 *)
  |running| [EQ(IN1 := step, IN2 := 0, OUT), EQ(IN1 := step, IN2 := 3, OUT), EQ(IN1 := step, IN2 := 7, OUT)] |/sq_up| (yv_up);
  (* 下降电磁阀输出（左取料与右放料） *)
  (* 步 1/5 未达下限位时驱动下降，串下限位常闭保护 *)
  |running| [EQ(IN1 := step, IN2 := 1, OUT), EQ(IN1 := step, IN2 := 5, OUT)] |/sq_down| (yv_down);
  (* 左移电磁阀输出（上限位安全联锁） *)
  (* 仅在上限位 SQ1 吸合且未到左限位时允许左移防撞台 *)
  |running| [EQ(IN1 := step, IN2 := 0, OUT), EQ(IN1 := step, IN2 := 8, OUT)] |sq_up| |/sq_left| (yv_left);
  (* 右移电磁阀输出（上限位安全联锁） *)
  (* 仅在上限位 SQ1 吸合且未到右限位时允许右移防撞台 *)
  |running| EQ(IN1 := step, IN2 := 4, OUT) |sq_up| |/sq_right| (yv_right);
  (* 气动夹爪夹紧阀输出 *)
  (* 步 2（夹紧）至步 5（下降到位）全程保持夹紧电磁阀得电 *)
  |running| GE(IN1 := step, IN2 := 2, OUT) LE(IN1 := step, IN2 := 5, OUT) (yv_clamp);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-08: 多种液体混合 (6 DI / 5 DO)                                          */
  /* ------------------------------------------------------------------------ */
  'A-08': `
PROGRAM Main
VAR_INPUT
  btn_start   : BOOL;
  btn_stop    : BOOL;
  sq_lvl_low  : BOOL;
  sq_lvl_mid  : BOOL;
  sq_lvl_high : BOOL;
  btn_reset   : BOOL;
END_VAR
VAR_OUTPUT
  yv_liquid_a : BOOL;
  yv_liquid_b : BOOL;
  yv_liquid_c : BOOL;
  km_mixer    : BOOL;
  yv_drain    : BOOL;
END_VAR
VAR
  step_id   : INT;  (* 当前混料批次步号 1..6 *)
  next_step : INT;  (* 本周期目标步号缓冲 *)
  t_mix     : TON;  (* 混合搅拌定时器 1.8s *)
  t_drain   : TON;  (* 成品排空余液延时 0.7s *)
  t_pause   : TON;  (* 批次间歇等待延时 0.4s *)
  running   : BOOL; (* 混料系统自动运行自锁标志 *)
  inited    : BOOL; (* 首次扫描初始化完成位 *)
END_VAR
LADDER
  (* 首次扫描自动初始化进入步 1 *)
  (* 上电首拍置步号为 1 并并联置位运行与初始化完成标志 *)
  |/inited| MOVE(IN := 1, OUT => step_id) [(S running), (S inited)];
  (* 混料系统启停与复位自锁 *)
  (* 启动或复位可投入自动批次，按下停止暂停工艺输出 *)
  [|btn_start|, |btn_reset|, |running|] |/btn_stop| (running);
  (* 步号异常保护：为 0 时恢复至步 1 *)
  (* 确保运行态步号始终落在有效工艺步 1..6 范围内 *)
  |running| EQ(IN1 := step_id, IN2 := 0, OUT) MOVE(IN := 1, OUT => step_id);
  (* 同步目标步号（混料步序对照表） *)
  (* 步1注A液至SL1｜步2注B液至SL2｜步3注C液至SL3｜步4搅拌1.8s｜步5排放并排空0.7s｜步6批次间歇0.4s *)
  MOVE(IN := step_id, OUT => next_step);
  (* 步 4 混合搅拌定时 1.8s *)
  (* 三种液体齐备后搅拌机持续运转 1800ms *)
  |running| EQ(IN1 := step_id, IN2 := 4, OUT) t_mix(IN, PT := T#1800ms);
  (* 步 5 低液位以下排空余液定时 0.7s *)
  (* 液位低于 SL1 后继续开排放阀 700ms 排净罐底残液 *)
  |running| EQ(IN1 := step_id, IN2 := 5, OUT) |/sq_lvl_low| t_drain(IN, PT := T#700ms);
  (* 步 6 批次间歇定时 0.4s *)
  (* 排空后停顿 400ms 再启动下一批次进料 *)
  |running| EQ(IN1 := step_id, IN2 := 6, OUT) t_pause(IN, PT := T#400ms);
  (* 步 1→2：注入 A 液达低液位 SL1 *)
  (* 低液位开关 SL1 吸合后关闭 A 阀，切入步 2 注入 B 液 *)
  |running| EQ(IN1 := step_id, IN2 := 1, OUT) |sq_lvl_low| MOVE(IN := 2, OUT => next_step);
  (* 步 2→3：注入 B 液达中液位 SL2 *)
  (* 中液位开关 SL2 吸合后关闭 B 阀，切入步 3 注入 C 液 *)
  |running| EQ(IN1 := step_id, IN2 := 2, OUT) |sq_lvl_mid| MOVE(IN := 3, OUT => next_step);
  (* 步 3→4：注入 C 液达高液位 SL3 *)
  (* 高液位开关 SL3 吸合后关闭 C 阀，切入步 4 开始搅拌 *)
  |running| EQ(IN1 := step_id, IN2 := 3, OUT) |sq_lvl_high| MOVE(IN := 4, OUT => next_step);
  (* 步 4→5：搅拌定时结束转入排料 *)
  (* 搅拌定时 1.8s 满后停搅拌，切入步 5 打开底部排放阀 *)
  |running| EQ(IN1 := step_id, IN2 := 4, OUT) |t_mix.Q| MOVE(IN := 5, OUT => next_step);
  (* 步 5→6：排空延时结束转入间歇 *)
  (* 确认罐内已彻底排空后关闭排放阀，切入步 6 间歇 *)
  |running| EQ(IN1 := step_id, IN2 := 5, OUT) |t_drain.Q| MOVE(IN := 6, OUT => next_step);
  (* 步 6→1：批次间歇结束进入下一循环 *)
  (* 间歇定时到后回到步 1，开始新一轮配比混料 *)
  |running| EQ(IN1 := step_id, IN2 := 6, OUT) |t_pause.Q| MOVE(IN := 1, OUT => next_step);
  (* 更新本周期最终步号 *)
  (* 写回 step_id 完成单步切换 *)
  MOVE(IN := next_step, OUT => step_id);
  (* A 液进料电磁阀输出 *)
  (* 步 1 且未达低液位 SL1 时开启 A 液阀，防溢流 *)
  |running| EQ(IN1 := step_id, IN2 := 1, OUT) |/sq_lvl_low| (yv_liquid_a);
  (* B 液进料电磁阀输出 *)
  (* 步 2 且未达中液位 SL2 时开启 B 液阀 *)
  |running| EQ(IN1 := step_id, IN2 := 2, OUT) |/sq_lvl_mid| (yv_liquid_b);
  (* C 液进料电磁阀输出 *)
  (* 步 3 且未达高液位 SL3 时开启 C 液阀 *)
  |running| EQ(IN1 := step_id, IN2 := 3, OUT) |/sq_lvl_high| (yv_liquid_c);
  (* 搅拌电机输出（含防干转低液位联锁） *)
  (* 步 4 且确认低液位 SL1 有液时方许启动搅拌电机 *)
  |running| EQ(IN1 := step_id, IN2 := 4, OUT) |sq_lvl_low| (km_mixer);
  (* 成品排放电磁阀输出 *)
  (* 步 5 期间打开罐底排放阀输出混合成品 *)
  |running| EQ(IN1 := step_id, IN2 := 5, OUT) (yv_drain);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-09: 基于触摸屏的变频器控制电机正反转实训 (二期开放编程 · 只读 LD 示范)     */
  /* ------------------------------------------------------------------------ */
  'A-09': `
PROGRAM Main
VAR_INPUT
  btn_estop         : BOOL;
  vfd_fault_in      : BOOL;
  hmi_cmd_fwd       : INT;  (* 触摸屏正转按钮指令 *)
  hmi_cmd_rev       : INT;  (* 触摸屏反转按钮指令 *)
  hmi_cmd_stop      : INT;  (* 触摸屏停机按钮指令 *)
  hmi_target_freq10 : INT;  (* 触摸屏目标频率 0.1Hz *)
END_VAR
VAR_OUTPUT
  vfd_stf      : BOOL;
  vfd_str      : BOOL;
  lamp_run     : BOOL;
  ao_freq_ref  : INT;
  hmi_fb_dir   : INT;  (* 回传触摸屏当前转向 *)
  hmi_fb_alarm : INT;  (* 回传触摸屏报警状态码 *)
END_VAR
VAR
  fault_active : BOOL; (* 急停或变频器故障综合位 *)
  auto_idle    : BOOL; (* 无手动操作时自动示范使能位 *)
  latched_dir  : INT;  (* 锁存运行方向：1正转 / 0停 / -1反转 *)
  clamped_f10  : INT;  (* 限幅后目标频率 0..500 (0.1Hz) *)
  t_demo       : TON;  (* 自动正反转示范节拍定时 1.2s *)
  demo_stage   : INT;  (* 自动示范阶段：0正/1停/2反/3停 *)
  d_f10        : DINT; (* 频率换算 32 位中间值 *)
  d_prod       : DINT; (* 标度乘法 32 位中间积 *)
  d_quot       : DINT; (* 标度除法 32 位中间商 *)
END_VAR
LADDER
  (* 急停或变频器故障综合检测 *)
  (* 急停拍下或变频器故障接点动作时置位综合故障保护位 *)
  [|btn_estop|, |vfd_fault_in|] (fault_active);
  (* 故障时强制停机并反馈报警码 1 *)
  (* 立即将锁存方向归零并向 HMI 写入报警码 1 *)
  |fault_active| MOVE(IN := 0, OUT => latched_dir) MOVE(IN := 1, OUT => hmi_fb_alarm);
  (* 无故障时清除 HMI 报警码 *)
  (* 故障解除后将触摸屏报警码清零 *)
  |/fault_active| MOVE(IN := 0, OUT => hmi_fb_alarm);
  (* 触摸屏停机指令优先响应 *)
  (* 无故障时若 HMI 按下停机按钮，立即清零方向指令 *)
  |/fault_active| NE(IN1 := hmi_cmd_stop, IN2 := 0, OUT) MOVE(IN := 0, OUT => latched_dir);
  (* 触摸屏正转指令与反转互锁 *)
  (* 停机与反转均未触发且按下正转时，锁存方向 +1 *)
  |/fault_active| EQ(IN1 := hmi_cmd_stop, IN2 := 0, OUT) NE(IN1 := hmi_cmd_fwd, IN2 := 0, OUT) EQ(IN1 := hmi_cmd_rev, IN2 := 0, OUT) MOVE(IN := 1, OUT => latched_dir);
  (* 触摸屏反转指令与正转互锁 *)
  (* 停机与正转均未触发且按下反转时，锁存方向 -1 *)
  |/fault_active| EQ(IN1 := hmi_cmd_stop, IN2 := 0, OUT) NE(IN1 := hmi_cmd_rev, IN2 := 0, OUT) EQ(IN1 := hmi_cmd_fwd, IN2 := 0, OUT) MOVE(IN := -1, OUT => latched_dir);
  (* 自动示范空闲判别（阶段对照表） *)
  (* 阶段0正转｜阶段1停机缓冲｜阶段2反转｜阶段3停机缓冲；当 HMI 无按键指令时自动投入 *)
  |/fault_active| EQ(IN1 := hmi_cmd_stop, IN2 := 0, OUT) EQ(IN1 := hmi_cmd_fwd, IN2 := 0, OUT) EQ(IN1 := hmi_cmd_rev, IN2 := 0, OUT) (auto_idle);
  (* 自动示范 1.2s 节拍定时器 *)
  (* 自动示范期间每 1200ms 产生一次切相脉冲 *)
  |auto_idle| |/t_demo.Q| t_demo(IN, PT := T#1200ms);
  (* 自动示范阶段递增 *)
  (* 节拍定时满时推进 demo_stage *)
  |auto_idle| |t_demo.Q| ADD(IN1 := demo_stage, IN2 := 1, OUT => demo_stage);
  (* 自动示范 4 阶段循环归零 *)
  (* demo_stage 超过 3 时回到阶段 0 *)
  |auto_idle| GT(IN1 := demo_stage, IN2 := 3, OUT) MOVE(IN := 0, OUT => demo_stage);
  (* 自动示范阶段 0：正转运行 *)
  (* 阶段 0 将运行方向置为 +1 正转 *)
  |auto_idle| EQ(IN1 := demo_stage, IN2 := 0, OUT) MOVE(IN := 1, OUT => latched_dir);
  (* 自动示范阶段 1/3：换向停机缓冲 *)
  (* 正反转切换之间插入停机阶段避免冲击 *)
  |auto_idle| [EQ(IN1 := demo_stage, IN2 := 1, OUT), EQ(IN1 := demo_stage, IN2 := 3, OUT)] MOVE(IN := 0, OUT => latched_dir);
  (* 自动示范阶段 2：反转运行 *)
  (* 阶段 2 将运行方向置为 -1 反转 *)
  |auto_idle| EQ(IN1 := demo_stage, IN2 := 2, OUT) MOVE(IN := -1, OUT => latched_dir);
  (* 读取触摸屏目标频率设定 *)
  (* 将 HMI 频率寄存器复制到限幅变量 clamped_f10 *)
  MOVE(IN := hmi_target_freq10, OUT => clamped_f10);
  (* 目标频率下限默认 35.0 Hz *)
  (* HMI 尚未给定有效频率（<=0）时默认采用 35.0 Hz *)
  LE(IN1 := clamped_f10, IN2 := 0, OUT) MOVE(IN := 350, OUT => clamped_f10);
  (* 目标频率上限钳位 50.0 Hz *)
  (* 防止设定值超过变频器 50.0 Hz 额定频率 *)
  GT(IN1 := clamped_f10, IN2 := 500, OUT) MOVE(IN := 500, OUT => clamped_f10);
  (* 变频器正转端子 STF 输出 *)
  (* 方向为 +1 时接通正转端子 STF *)
  EQ(IN1 := latched_dir, IN2 := 1, OUT) (vfd_stf);
  (* 变频器反转端子 STR 输出 *)
  (* 方向为 -1 时接通反转端子 STR，与 STF 天然互斥 *)
  EQ(IN1 := latched_dir, IN2 := -1, OUT) (vfd_str);
  (* 柜面运行指示灯输出 *)
  (* 正转或反转任一有效时点亮运行指示灯 *)
  [|vfd_stf|, |vfd_str|] (lamp_run);
  (* 回传当前运行方向至 HMI *)
  (* 将 +1/0/-1 方向码实时写入触摸屏反馈寄存器 *)
  MOVE(IN := latched_dir, OUT => hmi_fb_dir);
  (* 模拟量 0..500 (0.1Hz) 换算至 0..27648 *)
  (* 运行期间按 32 位定点数线性换算输出变频器频率给定 AO *)
  |lamp_run| INT_TO_DINT(IN := clamped_f10, OUT => d_f10) MUL(IN1 := d_f10, IN2 := DINT#27648, OUT => d_prod) DIV(IN1 := d_prod, IN2 := DINT#500, OUT => d_quot) DINT_TO_INT(IN := d_quot, OUT => ao_freq_ref);
  (* 停机时模拟量频率给定归零 *)
  (* 停止运行时将频率给定 AO 清零至 0 *)
  |/lamp_run| MOVE(IN := 0, OUT => ao_freq_ref);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-10: 基于触摸屏的变频器多段速控制实训 (二期开放编程 · 只读 LD 示范)         */
  /* ------------------------------------------------------------------------ */
  'A-10': `
PROGRAM Main
VAR_INPUT
  btn_estop     : BOOL;
  vfd_fault_in  : BOOL;
  hmi_step_sel  : INT;  (* 触摸屏目标多段速档位 0..7 *)
  hmi_auto_demo : INT;  (* 触摸屏自动阶梯开关 0/1 *)
END_VAR
VAR_OUTPUT
  vfd_stf         : BOOL;
  vfd_rh          : BOOL;
  vfd_rm          : BOOL;
  vfd_rl          : BOOL;
  lamp_run        : BOOL;
  hmi_active_step : INT;  (* 回传触摸屏当前运行档位 0..7 *)
END_VAR
VAR
  fault_active : BOOL; (* 急停或变频器故障综合位 *)
  manual_valid : BOOL; (* HMI 手动 1..7 档位有效标志 *)
  auto_en      : BOOL; (* 自动阶梯多段速使能位 *)
  eff_step     : INT;  (* 最终生效速度档位 0..7 *)
  demo_idx     : INT;  (* 自动阶梯索引：0→1档/1→3档/2→5档/3→7档/4→停 *)
  t_step       : TON;  (* 自动阶梯换挡定时 0.7s *)
END_VAR
LADDER
  (* 急停或变频器故障汇总 *)
  (* 急停拍下或故障接点动作时置位故障保护标志 *)
  [|btn_estop|, |vfd_fault_in|] (fault_active);
  (* HMI 手动 1..7 档速有效判别 *)
  (* 无故障且触摸屏目标档位位于 1..7 之间时启用手动选档 *)
  |/fault_active| GT(IN1 := hmi_step_sel, IN2 := 0, OUT) LE(IN1 := hmi_step_sel, IN2 := 7, OUT) (manual_valid);
  (* 自动阶梯多段速示范使能 *)
  (* 阶梯表：索引0→1档｜索引1→3档｜索引2→5档｜索引3→7档｜索引4→0档待机 *)
  |/fault_active| |/manual_valid| NE(IN1 := hmi_auto_demo, IN2 := 0, OUT) (auto_en);
  (* 自动示范 0.7s 换挡定时器 *)
  (* 自动阶梯使能时每 700ms 产生一次换挡脉冲 *)
  |auto_en| |/t_step.Q| t_step(IN, PT := T#700ms);
  (* 自动阶梯索引递增 *)
  (* 换挡定时到时推进阶梯索引 demo_idx *)
  |auto_en| |t_step.Q| ADD(IN1 := demo_idx, IN2 := 1, OUT => demo_idx);
  (* 自动阶梯 5 步循环归零 *)
  (* 索引超过 4 时回到索引 0 重新升速 *)
  |auto_en| GT(IN1 := demo_idx, IN2 := 4, OUT) MOVE(IN := 0, OUT => demo_idx);
  (* 故障或停机待命时清零有效档位 *)
  (* 存在故障或既非手动也非自动时将生效档位归零 *)
  [|fault_active|, |/manual_valid| |/auto_en|] MOVE(IN := 0, OUT => eff_step);
  (* HMI 手动目标档位直通 *)
  (* 手动选档有效时直接采用触摸屏选定的 1..7 档 *)
  |manual_valid| MOVE(IN := hmi_step_sel, OUT => eff_step);
  (* 自动阶梯索引 0：切至 1 档低速 *)
  (* 1 档对应编码 RL=1 (10 Hz) *)
  |auto_en| EQ(IN1 := demo_idx, IN2 := 0, OUT) MOVE(IN := 1, OUT => eff_step);
  (* 自动阶梯索引 1：切至 3 档中低速 *)
  (* 3 档对应编码 RM+RL=1 (25 Hz) *)
  |auto_en| EQ(IN1 := demo_idx, IN2 := 1, OUT) MOVE(IN := 3, OUT => eff_step);
  (* 自动阶梯索引 2：切至 5 档中高速 *)
  (* 5 档对应编码 RH+RL=1 (38 Hz) *)
  |auto_en| EQ(IN1 := demo_idx, IN2 := 2, OUT) MOVE(IN := 5, OUT => eff_step);
  (* 自动阶梯索引 3：切至 7 档满速 *)
  (* 7 档对应编码 RH+RM+RL=1 (50 Hz) *)
  |auto_en| EQ(IN1 := demo_idx, IN2 := 3, OUT) MOVE(IN := 7, OUT => eff_step);
  (* 自动阶梯索引 4：切至 0 档待机 *)
  (* 满速运行后短暂回 0 档完成一轮多段速循环 *)
  |auto_en| EQ(IN1 := demo_idx, IN2 := 4, OUT) MOVE(IN := 0, OUT => eff_step);
  (* 回传当前生效档位至 HMI *)
  (* 将当前 0..7 运行档位写入触摸屏反馈寄存器 *)
  MOVE(IN := eff_step, OUT => hmi_active_step);
  (* 驱动变频器 STF 与运行灯并联输出 *)
  (* 有效档位大于 0 时同步接通 STF 启动端子与运行指示灯 *)
  GT(IN1 := eff_step, IN2 := 0, OUT) [(vfd_stf), (lamp_run)];
  (* 多段速二进制低位 RL (bit0) 译码 *)
  (* 档位 1、3、5、7 时输出低速段端子 RL *)
  [EQ(IN1 := eff_step, IN2 := 1, OUT), EQ(IN1 := eff_step, IN2 := 3, OUT), EQ(IN1 := eff_step, IN2 := 5, OUT), EQ(IN1 := eff_step, IN2 := 7, OUT)] (vfd_rl);
  (* 多段速二进制中位 RM (bit1) 译码 *)
  (* 档位 2、3、6、7 时输出中速段端子 RM *)
  [EQ(IN1 := eff_step, IN2 := 2, OUT), EQ(IN1 := eff_step, IN2 := 3, OUT), EQ(IN1 := eff_step, IN2 := 6, OUT), EQ(IN1 := eff_step, IN2 := 7, OUT)] (vfd_rm);
  (* 多段速二进制高位 RH (bit2) 译码 *)
  (* 档位 4、5、6、7 时输出高速段端子 RH *)
  [EQ(IN1 := eff_step, IN2 := 4, OUT), EQ(IN1 := eff_step, IN2 := 5, OUT), EQ(IN1 := eff_step, IN2 := 6, OUT), EQ(IN1 := eff_step, IN2 := 7, OUT)] (vfd_rh);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-11: 舞台灯光控制实训 (4 DI / 8 DO)                                      */
  /* ------------------------------------------------------------------------ */
  'A-11': `
PROGRAM Main
VAR_INPUT
  btn_start       : BOOL;
  btn_stop        : BOOL;
  sel_mode_chase  : BOOL;
  sel_mode_strobe : BOOL;
END_VAR
VAR_OUTPUT
  spot_1 : BOOL;
  spot_2 : BOOL;
  spot_3 : BOOL;
  spot_4 : BOOL;
  spot_5 : BOOL;
  spot_6 : BOOL;
  spot_7 : BOOL;
  spot_8 : BOOL;
END_VAR
VAR
  running     : BOOL; (* 舞台灯光总运行自锁标志 *)
  beat        : INT;  (* 8 拍灯光节拍计数器 0..7 *)
  t_beat      : TON;  (* 0.22s 灯光节拍定时脉冲 *)
  tick_q      : BOOL; (* 节拍定时完成单周期脉冲 *)
  m_strobe    : BOOL; (* 交替频闪演艺模式激活位 *)
  m_chase     : BOOL; (* 对称追逐演艺模式激活位 *)
  m_flow      : BOOL; (* 默认双灯流水演艺模式激活位 *)
  strobe_odd  : BOOL; (* 频闪模式奇数灯组点亮位 *)
  strobe_even : BOOL; (* 频闪模式偶数灯组点亮位 *)
END_VAR
LADDER
  (* 舞台灯光总启停自锁 *)
  (* 按下启动开启演艺节拍，按下停止熄灭全部 8 路灯具 *)
  [|btn_start|, |running|] |/btn_stop| (running);
  (* 停机时节拍计数清零 *)
  (* 按下停止按钮将节拍寄存器复位为 0 *)
  |btn_stop| MOVE(IN := 0, OUT => beat);
  (* 0.22s 灯光节拍定时脉冲 *)
  (* 运行期间每 220ms 输出一个单周期脉冲驱动节拍步进 *)
  |running| |/tick_q| t_beat(IN, PT := T#220ms) (tick_q);
  (* 节拍计数器加 1 *)
  (* 收到节拍脉冲时将节拍号 beat 递增 1 *)
  |tick_q| ADD(IN1 := beat, IN2 := 1, OUT => beat);
  (* 8 拍循环归零（0..7） *)
  (* 节拍号超过 7 后自动回 0 循环演艺 *)
  |running| GT(IN1 := beat, IN2 := 7, OUT) MOVE(IN := 0, OUT => beat);
  (* 模式选择：交替频闪优先激活 *)
  (* 拨动交替频闪模式开关时进入奇偶交替闪烁 *)
  |running| |sel_mode_strobe| (m_strobe);
  (* 模式选择：对称追逐激活 *)
  (* 未选频闪且拨动对称追逐时，8 路灯具左右镜像向中心追逐 *)
  |running| |/sel_mode_strobe| |sel_mode_chase| (m_chase);
  (* 模式选择：默认流水追光激活 *)
  (* 两个模式开关均未拨动时运行默认双灯顺次流水 *)
  |running| |/sel_mode_strobe| |/sel_mode_chase| (m_flow);
  (* 频闪模式奇数拍组判别 *)
  (* 偶数节拍 0/2/4/6 点亮 1/3/5/7 号奇数灯组 *)
  |m_strobe| [EQ(IN1 := beat, IN2 := 0, OUT), EQ(IN1 := beat, IN2 := 2, OUT), EQ(IN1 := beat, IN2 := 4, OUT), EQ(IN1 := beat, IN2 := 6, OUT)] (strobe_odd);
  (* 频闪模式偶数拍组判别 *)
  (* 奇数节拍 1/3/5/7 交替点亮 2/4/6/8 号偶数灯组 *)
  |m_strobe| |/strobe_odd| (strobe_even);
  (* 1# 暖红主射灯译码输出 *)
  (* 频闪奇拍、追逐第 0/4 拍或流水第 0/7 拍点亮 1# 射灯 *)
  [|strobe_odd|, |m_chase| EQ(IN1 := beat, IN2 := 0, OUT), |m_chase| EQ(IN1 := beat, IN2 := 4, OUT), |m_flow| EQ(IN1 := beat, IN2 := 0, OUT), |m_flow| EQ(IN1 := beat, IN2 := 7, OUT)] (spot_1);
  (* 2# 琥珀射灯译码输出 *)
  (* 频闪偶拍、追逐第 1/5 拍或流水第 0/1 拍点亮 2# 射灯 *)
  [|strobe_even|, |m_chase| EQ(IN1 := beat, IN2 := 1, OUT), |m_chase| EQ(IN1 := beat, IN2 := 5, OUT), |m_flow| EQ(IN1 := beat, IN2 := 0, OUT), |m_flow| EQ(IN1 := beat, IN2 := 1, OUT)] (spot_2);
  (* 3# 翠绿射灯译码输出 *)
  (* 频闪奇拍、追逐第 2/6 拍或流水第 1/2 拍点亮 3# 射灯 *)
  [|strobe_odd|, |m_chase| EQ(IN1 := beat, IN2 := 2, OUT), |m_chase| EQ(IN1 := beat, IN2 := 6, OUT), |m_flow| EQ(IN1 := beat, IN2 := 1, OUT), |m_flow| EQ(IN1 := beat, IN2 := 2, OUT)] (spot_3);
  (* 4# 冰青主追光灯译码输出 *)
  (* 频闪偶拍、追逐第 3/7 拍或流水第 2/3 拍点亮 4# 台面追光灯 *)
  [|strobe_even|, |m_chase| EQ(IN1 := beat, IN2 := 3, OUT), |m_chase| EQ(IN1 := beat, IN2 := 7, OUT), |m_flow| EQ(IN1 := beat, IN2 := 2, OUT), |m_flow| EQ(IN1 := beat, IN2 := 3, OUT)] (spot_4);
  (* 5# 宝蓝主追光灯译码输出 *)
  (* 频闪奇拍、追逐第 3/7 拍或流水第 3/4 拍点亮 5# 台面追光灯 *)
  [|strobe_odd|, |m_chase| EQ(IN1 := beat, IN2 := 3, OUT), |m_chase| EQ(IN1 := beat, IN2 := 7, OUT), |m_flow| EQ(IN1 := beat, IN2 := 3, OUT), |m_flow| EQ(IN1 := beat, IN2 := 4, OUT)] (spot_5);
  (* 6# 靛紫射灯译码输出 *)
  (* 频闪偶拍、追逐第 2/6 拍或流水第 4/5 拍点亮 6# 射灯 *)
  [|strobe_even|, |m_chase| EQ(IN1 := beat, IN2 := 2, OUT), |m_chase| EQ(IN1 := beat, IN2 := 6, OUT), |m_flow| EQ(IN1 := beat, IN2 := 4, OUT), |m_flow| EQ(IN1 := beat, IN2 := 5, OUT)] (spot_6);
  (* 7# 品红射灯译码输出 *)
  (* 频闪奇拍、追逐第 1/5 拍或流水第 5/6 拍点亮 7# 射灯 *)
  [|strobe_odd|, |m_chase| EQ(IN1 := beat, IN2 := 1, OUT), |m_chase| EQ(IN1 := beat, IN2 := 5, OUT), |m_flow| EQ(IN1 := beat, IN2 := 5, OUT), |m_flow| EQ(IN1 := beat, IN2 := 6, OUT)] (spot_7);
  (* 8# 暖白压轴射灯译码输出 *)
  (* 频闪偶拍、追逐第 0/4 拍或流水第 6/7 拍点亮 8# 射灯 *)
  [|strobe_even|, |m_chase| EQ(IN1 := beat, IN2 := 0, OUT), |m_chase| EQ(IN1 := beat, IN2 := 4, OUT), |m_flow| EQ(IN1 := beat, IN2 := 6, OUT), |m_flow| EQ(IN1 := beat, IN2 := 7, OUT)] (spot_8);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-12: 音乐喷泉控制实训 (5 DI, 1 AI / 9 DO)                                */
  /* ------------------------------------------------------------------------ */
  'A-12': `
PROGRAM Main
VAR_INPUT
  btn_start    : BOOL;
  btn_stop     : BOOL;
  sel_mode_a   : BOOL;
  sel_mode_b   : BOOL;
  sq_pool_low  : BOOL;
  ai_audio_env : INT;
END_VAR
VAR_OUTPUT
  km_pump_main   : BOOL;
  yv_jet_center  : BOOL;
  yv_jet_inner   : BOOL;
  yv_jet_mid     : BOOL;
  yv_jet_outer   : BOOL;
  hl_rgb_r       : BOOL;
  hl_rgb_g       : BOOL;
  hl_rgb_b       : BOOL;
  hl_beat_accent : BOOL;
END_VAR
VAR
  running : BOOL; (* 音乐喷泉总运行自锁标志 *)
  inited  : BOOL; (* 首次扫描初始化完成位 *)
  stage   : INT;  (* 交响水型节拍阶段 0..3 *)
  t_beat  : TON;  (* 0.9s 水型变换节拍定时器 *)
  m_crown : BOOL; (* 皇冠花篮水型模式激活位 *)
  m_audio : BOOL; (* 音频包络随动水型模式激活位 *)
  m_auto  : BOOL; (* 默认交响自动水型循环激活位 *)
END_VAR
LADDER
  (* 首次扫描初始化运行 *)
  (* 上电首拍复位水型阶段为 0，并并联置位运行与初始化完成标志 *)
  |/inited| MOVE(IN := 0, OUT => stage) [(S running), (S inited)];
  (* 喷泉启停自锁与欠水位防干转联锁 *)
  (* 启动自锁运行；按下停止或水池欠水位开关动作时立即停泵防干烧 *)
  [|btn_start|, |running|] |/btn_stop| |/sq_pool_low| (running);
  (* 0.9s 交响水型节拍定时器 *)
  (* 水型表：阶段0中心主喷｜阶段1中心+内环｜阶段2内中外三环｜阶段3全开绽放 *)
  |running| |/t_beat.Q| t_beat(IN, PT := T#900ms);
  (* 水型节拍阶段递增 *)
  (* 900ms 定时到时切入下一水型阶段 *)
  |running| |t_beat.Q| ADD(IN1 := stage, IN2 := 1, OUT => stage);
  (* 4 阶段水型循环归零 *)
  (* 阶段号超过 3 后回到阶段 0 循环编排 *)
  |running| GT(IN1 := stage, IN2 := 3, OUT) MOVE(IN := 0, OUT => stage);
  (* 演出模式选择：皇冠花篮 *)
  (* 仅拨动模式 A 时开启中心主喷与外环花篮喷泉 *)
  |running| |sel_mode_a| |/sel_mode_b| (m_crown);
  (* 演出模式选择：音频包络随动 *)
  (* 仅拨动模式 B 时按音频响度分级触发各环水柱 *)
  |running| |sel_mode_b| |/sel_mode_a| (m_audio);
  (* 演出模式选择：默认交响自动循环 *)
  (* 未单独指定 A/B 模式时自动循环四段交响水型 *)
  |running| |/m_crown| |/m_audio| (m_auto);
  (* 喷泉主水泵接触器输出 *)
  (* 运行且水位正常期间保持主水泵增压供水 *)
  |running| (km_pump_main);
  (* 音频强拍追光灯输出 *)
  (* 音频包络强度超过 12000 阈值时点亮强拍追光灯 *)
  |running| GT(IN1 := ai_audio_env, IN2 := 12000, OUT) (hl_beat_accent);
  (* 中心主喷嘴电磁阀 YV1 *)
  (* 皇冠/音随模式常开，交响模式在阶段 0/1/3 开启中心主水柱 *)
  [|m_crown|, |m_audio|, |m_auto| NE(IN1 := stage, IN2 := 2, OUT)] (yv_jet_center);
  (* 内环喷嘴电磁阀 YV2 *)
  (* 音随模式响度 >6500 或交响模式阶段 1/2/3 开启内环水柱 *)
  [|m_audio| GT(IN1 := ai_audio_env, IN2 := 6500, OUT), |m_auto| NE(IN1 := stage, IN2 := 0, OUT)] (yv_jet_inner);
  (* 中环喷嘴电磁阀 YV3 *)
  (* 音随模式响度 >13000 或交响模式阶段 2/3 开启中环水柱 *)
  [|m_audio| GT(IN1 := ai_audio_env, IN2 := 13000, OUT), |m_auto| GE(IN1 := stage, IN2 := 2, OUT)] (yv_jet_mid);
  (* 外环花篮喷嘴阀 YV4 *)
  (* 皇冠模式常开、音随模式响度 >19000 或交响阶段 2/3 开启外环水柱 *)
  [|m_crown|, |m_audio| GT(IN1 := ai_audio_env, IN2 := 19000, OUT), |m_auto| GE(IN1 := stage, IN2 := 2, OUT)] (yv_jet_outer);
  (* 水下红光射灯 R 输出 *)
  (* 外环绽放或交响高潮阶段 2/3 点亮水下红灯 *)
  [|m_audio| |yv_jet_outer|, |m_auto| GE(IN1 := stage, IN2 := 2, OUT)] (hl_rgb_r);
  (* 水下绿光射灯 G 输出 *)
  (* 皇冠强拍、音随中环开启或交响阶段 1/3 点亮水下绿灯 *)
  [|m_crown| |hl_beat_accent|, |m_audio| |yv_jet_mid|, |m_auto| EQ(IN1 := stage, IN2 := 1, OUT), |m_auto| EQ(IN1 := stage, IN2 := 3, OUT)] (hl_rgb_g);
  (* 水下蓝光射灯 B 输出 *)
  (* 皇冠/音随常亮或交响阶段 0/2/3 点亮水下蓝灯 *)
  [|m_crown|, |m_audio|, |m_auto| NE(IN1 := stage, IN2 := 1, OUT)] (hl_rgb_b);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-13: 邮件分拣控制实训 (9 DI / 5 DO)                                      */
  /* ------------------------------------------------------------------------ */
  'A-13': `
PROGRAM Main
VAR_INPUT
  btn_start    : BOOL;
  btn_stop     : BOOL;
  code_bit_0   : BOOL;
  code_bit_1   : BOOL;
  sq_scan_gate : BOOL;
  sq_chute_1   : BOOL;
  sq_chute_2   : BOOL;
  sq_chute_3   : BOOL;
  sq_belt_end  : BOOL;
END_VAR
VAR_OUTPUT
  km_main_belt : BOOL;
  yv_push_1    : BOOL;
  yv_push_2    : BOOL;
  yv_push_3    : BOOL;
  lamp_sorting : BOOL;
END_VAR
VAR
  running     : BOOL; (* 邮件分拣线运行自锁标志 *)
  active_code : INT;  (* 当前扫码锁存的目标格口号 1..3 *)
  scan_pulse  : BOOL; (* 扫码门架光电上升沿单周期采样脉冲 *)
END_VAR
LADDER
  (* 分拣线启停自锁 *)
  (* 按下启动进入连续分拣运行，按下停止切断主带 *)
  [|btn_start|, |running|] |/btn_stop| (running);
  (* 漏分拣包裹离线时清除格口编码 *)
  (* 普通停机保留在途包裹的目标格口，漏检到达带尾才清零。下一件扫码后锁存新编码 *)
  |sq_belt_end| MOVE(IN := 0, OUT => active_code);
  (* 扫码门架光电上升沿采样触发 *)
  (* 包裹进入光电扫码门前沿瞬间输出单周期采样脉冲 *)
  |P sq_scan_gate| (scan_pulse);
  (* 二进制邮编 01 译码→1# 格口 *)
  (* 采样瞬间 B0=1、B1=0 时锁存目标格口号 1 *)
  |scan_pulse| |code_bit_0| |/code_bit_1| MOVE(IN := 1, OUT => active_code);
  (* 二进制邮编 10 译码→2# 格口 *)
  (* 采样瞬间 B0=0、B1=1 时锁存目标格口号 2 *)
  |scan_pulse| |/code_bit_0| |code_bit_1| MOVE(IN := 2, OUT => active_code);
  (* 二进制邮编 11 译码→3# 格口 *)
  (* 采样瞬间 B0=1、B1=1 时锁存目标格口号 3 *)
  |scan_pulse| |code_bit_0| |code_bit_1| MOVE(IN := 3, OUT => active_code);
  (* 主分拣皮带与运行指示灯并联输出 *)
  (* 运行期间同步驱动主输送带电机与分拣运行灯 *)
  |running| [(km_main_belt), (lamp_sorting)];
  (* 1# 格口斜推分流气缸输出 *)
  (* 1# 格口光电到位且锁存编码为 1 时推出包裹 *)
  |running| |sq_chute_1| EQ(IN1 := active_code, IN2 := 1, OUT) (yv_push_1);
  (* 2# 格口斜推分流气缸输出 *)
  (* 2# 格口光电到位且锁存编码为 2 时推出包裹 *)
  |running| |sq_chute_2| EQ(IN1 := active_code, IN2 := 2, OUT) (yv_push_2);
  (* 3# 格口斜推分流气缸输出 *)
  (* 3# 格口光电到位且锁存编码为 3 时推出包裹 *)
  |running| |sq_chute_3| EQ(IN1 := active_code, IN2 := 3, OUT) (yv_push_3);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-14: 反应釜控制实训 (二期开放编程 · 只读 LD 示范)                          */
  /* ------------------------------------------------------------------------ */
  'A-14': `
PROGRAM Main
VAR_INPUT
  btn_start          : BOOL;
  btn_stop           : BOOL;
  sq_lvl_min         : BOOL;
  sq_overpressure_sw : BOOL;
  ai_temp            : INT;
  ai_pressure        : INT;
  hmi_target_temp10  : INT;  (* 触摸屏目标反应温度 0.1℃ *)
  hmi_auto_run       : INT;  (* 触摸屏自动批次使能 0/1 *)
END_VAR
VAR_OUTPUT
  yv_feed         : BOOL;
  km_agitator     : BOOL;
  yv_cooling      : BOOL;
  yv_relief       : BOOL;
  yv_discharge    : BOOL;
  ao_heater_power : INT;
END_VAR
VAR
  stage       : INT;  (* 反应釜当前批次步号 1..4 *)
  next_stage  : INT;  (* 本周期目标批次步号缓冲 *)
  running     : BOOL; (* 反应批次自动运行自锁标志 *)
  inited      : BOOL; (* 首次扫描初始化完成位 *)
  overpress   : BOOL; (* 釜内超压保护触发位 *)
  heat_enable : BOOL; (* 比例电加热允许输出使能位 *)
  temp10      : INT;  (* 实测釜内温度 0.1℃ *)
  target10    : INT;  (* 限幅后目标温度 0.1℃ *)
  hold_thr    : INT;  (* 保温计时进入阈值 (目标-2℃) *)
  err10       : INT;  (* 温度偏差 = 目标 - 实测 (0.1℃) *)
  pwr_pct     : INT;  (* 加热调功百分比 20..100% *)
  d_tmp       : DINT; (* 温度原码 *)
  d_prod      : DINT; (* 温度乘积 *)
  d_quot      : DINT; (* 温度商值 *)
  d_power     : DINT; (* 功率百分比 *)
  d_power_mul : DINT; (* 功率乘积 *)
  d_power_div : DINT; (* 功率商值 *)
  t_feed      : TON;  (* 投料液位稳定定时 0.9s *)
  t_hold      : TON;  (* 恒温反应保温定时 1.4s *)
  t_discharge : TON;  (* 排料排空余液定时 0.6s *)
END_VAR
LADDER
  (* 首次扫描自动进入投料步 1 *)
  (* 上电首拍初始化步号为 1 并并联置位运行与初始化位 *)
  |/inited| MOVE(IN := 1, OUT => stage) [(S running), (S inited)];
  (* 批次启停与 HMI 自动使能 *)
  (* 现场启动或 HMI 自动使能均可投入，停机按钮退出批次 *)
  [|btn_start|, NE(IN1 := hmi_auto_run, IN2 := 0, OUT), |running|] |/btn_stop| (running);
  (* 釜内温度模拟量 0..27648 换算至 0..2000 (0.1℃) *)
  (* 将温度变送器 AI 码值线性换算为 0.1℃ 工程单位 *)
  INT_TO_DINT(IN := ai_temp, OUT => d_tmp) MUL(IN1 := d_tmp, IN2 := DINT#2000, OUT => d_prod) DIV(IN1 := d_prod, IN2 := DINT#27648, OUT => d_quot) DINT_TO_INT(IN := d_quot, OUT => temp10);
  (* 读取 HMI 目标温度设定 *)
  (* 复制触摸屏设定温度值用于后续上下限安全钳位 *)
  MOVE(IN := hmi_target_temp10, OUT => target10);
  (* 目标温度下限保护（默认 85.0℃） *)
  (* 设定值低于 50.0℃ 时自动采用工艺默认温度 85.0℃ *)
  LT(IN1 := target10, IN2 := 500, OUT) MOVE(IN := 850, OUT => target10);
  (* 目标温度上限安全钳位 130.0℃ *)
  (* 防止设定过高触发超温联锁 *)
  GT(IN1 := target10, IN2 := 1300, OUT) MOVE(IN := 1300, OUT => target10);
  (* 计算恒温保温进入阈值 *)
  (* 温度达到目标值减 2.0℃ 时开始计入恒温保温时间 *)
  SUB(IN1 := target10, IN2 := 20, OUT => hold_thr);
  (* 计算当前温度偏差 err10 *)
  (* 正偏差表示需加热升温，负偏差表示过冲需冷却 *)
  SUB(IN1 := target10, IN2 := temp10, OUT => err10);
  (* 超压保护硬/软双重判别 *)
  (* 超压开关动作或压力 AI 超过 19500 时立即触发超压保护 *)
  [|sq_overpressure_sw|, GT(IN1 := ai_pressure, IN2 := 19500, OUT)] (overpress);
  (* 同步目标工艺步号（批次步序对照表） *)
  (* 步1投料进液｜步2比例升温恒温保温｜步3夹套冷却降温｜步4成品排料出罐 *)
  MOVE(IN := stage, OUT => next_stage);
  (* 步 1 投料稳定定时 0.9s *)
  (* 液位达到安全低液位后继续投料 900ms 保证反应装料量 *)
  |running| EQ(IN1 := stage, IN2 := 1, OUT) |sq_lvl_min| t_feed(IN, PT := T#900ms);
  (* 步 2 恒温反应保温定时 1.4s *)
  (* 釜温达到保温阈值后持续恒温反应 1400ms *)
  |running| EQ(IN1 := stage, IN2 := 2, OUT) GE(IN1 := temp10, IN2 := hold_thr, OUT) t_hold(IN, PT := T#1400ms);
  (* 步 4 成品排空定时 0.6s *)
  (* 液位低于下限后继续开阀 600ms 排净罐底物料 *)
  |running| EQ(IN1 := stage, IN2 := 4, OUT) |/sq_lvl_min| t_discharge(IN, PT := T#600ms);
  (* 步 1→2：投料完成转升温保温 *)
  (* 投料定时到且无超压时进入步 2 加热反应 *)
  |running| |/overpress| EQ(IN1 := stage, IN2 := 1, OUT) |t_feed.Q| MOVE(IN := 2, OUT => next_stage);
  (* 步 2→3：保温完成转夹套冷却 *)
  (* 保温定时满后停止加热，转入步 3 冷却降温 *)
  |running| |/overpress| EQ(IN1 := stage, IN2 := 2, OUT) |t_hold.Q| MOVE(IN := 3, OUT => next_stage);
  (* 步 3→4：冷却至 52.0℃ 以下转排料 *)
  (* 确认物料冷却至安全出料温度后切入步 4 *)
  |running| |/overpress| EQ(IN1 := stage, IN2 := 3, OUT) LE(IN1 := temp10, IN2 := 520, OUT) MOVE(IN := 4, OUT => next_stage);
  (* 步 4→1：排空完毕开始下一批次 *)
  (* 排空定时到后回到步 1 进行下一轮反应 *)
  |running| |/overpress| EQ(IN1 := stage, IN2 := 4, OUT) |t_discharge.Q| MOVE(IN := 1, OUT => next_stage);
  (* 更新本周期最终批次步号 *)
  (* 将缓冲步号写回 stage *)
  MOVE(IN := next_stage, OUT => stage);
  (* 原料进料电磁阀输出 *)
  (* 步 1 且无超压时开启进料阀 *)
  |running| |/overpress| EQ(IN1 := stage, IN2 := 1, OUT) (yv_feed);
  (* 反应釜搅拌电机输出 *)
  (* 步 2/3 且满足低液位防干转条件时运行搅拌机 *)
  |running| |/overpress| [EQ(IN1 := stage, IN2 := 2, OUT), EQ(IN1 := stage, IN2 := 3, OUT)] |sq_lvl_min| (km_agitator);
  (* 夹套冷却水电磁阀输出 *)
  (* 超压保护、步 3 冷却或步 2 温度过冲超 4℃ 时开启冷却阀 *)
  [|overpress|, |running| EQ(IN1 := stage, IN2 := 3, OUT), |running| EQ(IN1 := stage, IN2 := 2, OUT) |sq_lvl_min| LT(IN1 := err10, IN2 := -40, OUT)] (yv_cooling);
  (* 紧急泄压电磁阀输出 *)
  (* 触发超压保护时立即开启顶部泄压阀降压 *)
  |overpress| (yv_relief);
  (* 成品出料电磁阀输出 *)
  (* 步 4 排料阶段且无超压时开启出料阀 *)
  |running| |/overpress| EQ(IN1 := stage, IN2 := 4, OUT) (yv_discharge);
  (* 电加热防干烧与超压硬联锁使能 *)
  (* 仅步 2、无超压、液位达标且实测低于目标温时允许加热 *)
  |running| |/overpress| EQ(IN1 := stage, IN2 := 2, OUT) |sq_lvl_min| GT(IN1 := err10, IN2 := 0, OUT) (heat_enable);
  (* 比例调功百分比初步计算 *)
  (* 按比例增益 Kp=4 将温度偏差换算为功率百分比 *)
  |heat_enable| MUL(IN1 := err10, IN2 := 4, OUT => pwr_pct);
  (* 加热功率上限钳位 100% *)
  (* 限制调功输出不超过满功率 100% *)
  |heat_enable| GT(IN1 := pwr_pct, IN2 := 100, OUT) MOVE(IN := 100, OUT => pwr_pct);
  (* 加热功率下限维持 20% *)
  (* 小偏差时保持 20% 最小保温功率平滑逼近设定值 *)
  |heat_enable| LT(IN1 := pwr_pct, IN2 := 20, OUT) MOVE(IN := 20, OUT => pwr_pct);
  (* 电加热模拟量 AO 标度输出 *)
  (* 将 0..100% 功率百分比换算为 0..27648 写入调功器 AO *)
  |heat_enable| INT_TO_DINT(IN := pwr_pct, OUT => d_power) MUL(IN1 := d_power, IN2 := DINT#27648, OUT => d_power_mul) DIV(IN1 := d_power_mul, IN2 := DINT#100, OUT => d_power_div) DINT_TO_INT(IN := d_power_div, OUT => ao_heater_power);
  (* 禁止加热时调功器 AO 清零 *)
  (* 冷却/排料/低液位/超压时强制切断加热模拟量输出 *)
  |/heat_enable| MOVE(IN := 0, OUT => ao_heater_power);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-15: 恒压供水控制实训 (二期开放编程 · 只读 LD 示范)                        */
  /* ------------------------------------------------------------------------ */
  'A-15': `
PROGRAM Main
VAR_INPUT
  btn_start      : BOOL;
  btn_stop       : BOOL;
  sq_tank_low    : BOOL;
  fr_p1_trip     : BOOL;
  fr_p2_trip     : BOOL;
  ai_pressure    : INT;
  hmi_target_kpa : INT;  (* 触摸屏目标母管水压 kPa *)
END_VAR
VAR_OUTPUT
  km_p1_vfd   : BOOL;
  km_p1_line  : BOOL;
  km_p2_vfd   : BOOL;
  km_p2_line  : BOOL;
  hl_const_ok : BOOL;
  hl_alarm    : BOOL;
  ao_vfd_freq : INT;
END_VAR
VAR
  running     : BOOL; (* 恒压供水自动运行自锁标志 *)
  inited      : BOOL; (* 首次扫描初始化完成位 *)
  fault_trip  : BOOL; (* 缺水或水泵过载保护综合位 *)
  vfd_active  : BOOL; (* 任一变频接触器吸合运行标志 *)
  mode_state  : INT;  (* 泵组运行状态 1..4 *)
  next_mode   : INT;  (* 本周期目标泵组状态缓冲 *)
  pres_kpa    : INT;  (* 实测母管水压 kPa *)
  sp_kpa      : INT;  (* 限幅后目标水压 kPa *)
  sp_low      : INT;  (* 增泵判别低压阈值 kPa *)
  sp_high     : INT;  (* 减泵判别高压阈值 kPa *)
  err_kpa     : INT;  (* 水压偏差 = 目标 - 实测 kPa *)
  freq10      : INT;  (* 变频器增量调节频率 0.1Hz *)
  d_tmp       : DINT; (* 压力原码 *)
  d_prod      : DINT; (* 压力乘积 *)
  d_quot      : DINT; (* 压力商值 *)
  d_freq      : DINT; (* 频率给定值 *)
  d_freq_mul  : DINT; (* 频率乘积 *)
  d_freq_div  : DINT; (* 频率商值 *)
  t_add       : TON;  (* 满频欠压增泵延时 0.7s *)
  t_shed      : TON;  (* 低频超压减泵延时 0.7s *)
  t_dead_up   : TON;  (* 增泵工变频切换死区 0.25s *)
  t_dead_dn   : TON;  (* 减泵工变频切换死区 0.25s *)
END_VAR
LADDER
  (* 首次扫描初始化为 1# 单泵变频模式 *)
  (* 上电默认状态 1（1# 变频）、初频 32.0 Hz，并联置位运行与初始化位 *)
  |/inited| MOVE(IN := 1, OUT => mode_state) MOVE(IN := 320, OUT => freq10) [(S running), (S inited)];
  (* 缺水与热继电器故障汇总并报警 *)
  (* 吸水池缺水或任一泵热保护动作时并联置位故障与报警灯 *)
  [|sq_tank_low|, |fr_p1_trip|, |fr_p2_trip|] [(fault_trip), (hl_alarm)];
  (* 供水系统启停自锁与故障联锁 *)
  (* 启动自锁运行，停机或保护故障时立即停泵 *)
  [|btn_start|, |running|] |/btn_stop| |/fault_trip| (running);
  (* 母管压力 0..27648 换算至 0..1000 kPa *)
  (* 将远传压力变送器 AI 码值换算为 kPa 工程值 *)
  INT_TO_DINT(IN := ai_pressure, OUT => d_tmp) MUL(IN1 := d_tmp, IN2 := DINT#1000, OUT => d_prod) DIV(IN1 := d_prod, IN2 := DINT#27648, OUT => d_quot) DINT_TO_INT(IN := d_quot, OUT => pres_kpa);
  (* 读取 HMI 目标水压设定 *)
  (* 复制触摸屏水压设定值至限幅变量 sp_kpa *)
  MOVE(IN := hmi_target_kpa, OUT => sp_kpa);
  (* 目标水压下限保护（默认 450 kPa） *)
  (* 低于 200 kPa 时采用默认设定值 450 kPa *)
  LT(IN1 := sp_kpa, IN2 := 200, OUT) MOVE(IN := 450, OUT => sp_kpa);
  (* 目标水压上限保护 750 kPa *)
  (* 防止管网设定压力超限 *)
  GT(IN1 := sp_kpa, IN2 := 750, OUT) MOVE(IN := 750, OUT => sp_kpa);
  (* 计算当前管网水压偏差 err_kpa *)
  (* 正偏差说明水压偏低需升频，负偏差说明偏高需降频 *)
  SUB(IN1 := sp_kpa, IN2 := pres_kpa, OUT => err_kpa);
  (* 计算增泵低压判别阈值 *)
  (* 实测水压低于设定值 25 kPa 以上时计入增泵判别 *)
  SUB(IN1 := sp_kpa, IN2 := 25, OUT => sp_low);
  (* 计算减泵高压判别阈值 *)
  (* 实测水压高于设定值 15 kPa 以上时计入减泵判别 *)
  ADD(IN1 := sp_kpa, IN2 := 15, OUT => sp_high);
  (* 增量调节：大负压快速升频 *)
  (* 压差 >12 kPa 时每拍步进 +1.4 Hz 快速补压 *)
  |running| GT(IN1 := err_kpa, IN2 := 12, OUT) ADD(IN1 := freq10, IN2 := 14, OUT => freq10);
  (* 增量调节：小负压精细升频 *)
  (* 压差 4..12 kPa 时每拍步进 +0.5 Hz 平滑稳压 *)
  |running| GT(IN1 := err_kpa, IN2 := 4, OUT) LE(IN1 := err_kpa, IN2 := 12, OUT) ADD(IN1 := freq10, IN2 := 5, OUT => freq10);
  (* 增量调节：大超压快速降频 *)
  (* 压差 <-12 kPa 时每拍步降 -1.4 Hz 快速泄压 *)
  |running| LT(IN1 := err_kpa, IN2 := -12, OUT) SUB(IN1 := freq10, IN2 := 14, OUT => freq10);
  (* 增量调节：小超压精细降频 *)
  (* 压差 -12..-4 kPa 时每拍步降 -0.5 Hz 平滑稳压 *)
  |running| LT(IN1 := err_kpa, IN2 := -4, OUT) GE(IN1 := err_kpa, IN2 := -12, OUT) SUB(IN1 := freq10, IN2 := 5, OUT => freq10);
  (* 变频频率下限保护 15.0 Hz *)
  (* 避免水泵转速过低造成回流或散热不足 *)
  |running| LT(IN1 := freq10, IN2 := 150, OUT) MOVE(IN := 150, OUT => freq10);
  (* 变频频率上限保护 50.0 Hz *)
  (* 限制变频输出最高不超过工频 50.0 Hz *)
  |running| GT(IN1 := freq10, IN2 := 500, OUT) MOVE(IN := 500, OUT => freq10);
  (* 满频欠压增泵确认定时 0.7s *)
  (* 状态 1 下频率 >=48.5 Hz 仍欠压，持续 700ms 触发增泵 *)
  |running| EQ(IN1 := mode_state, IN2 := 1, OUT) GE(IN1 := freq10, IN2 := 485, OUT) LT(IN1 := pres_kpa, IN2 := sp_low, OUT) t_add(IN, PT := T#700ms);
  (* 增泵工变频接触器切换死区 0.25s *)
  (* 状态 2 全断开接触器等待 250ms，严防工变频短接反送电 *)
  |running| EQ(IN1 := mode_state, IN2 := 2, OUT) t_dead_up(IN, PT := T#250ms);
  (* 低频超压减泵确认定时 0.7s *)
  (* 状态 3 下频率 <=18.0 Hz 仍偏高，持续 700ms 触发减泵 *)
  |running| EQ(IN1 := mode_state, IN2 := 3, OUT) LE(IN1 := freq10, IN2 := 180, OUT) GT(IN1 := pres_kpa, IN2 := sp_high, OUT) t_shed(IN, PT := T#700ms);
  (* 减泵工变频接触器切换死区 0.25s *)
  (* 状态 4 全断开接触器等待 250ms 后安全退回单泵变频 *)
  |running| EQ(IN1 := mode_state, IN2 := 4, OUT) t_dead_dn(IN, PT := T#250ms);
  (* 同步泵组目标状态（泵组状态对照表） *)
  (* 状态1：1#单泵变频｜状态2：增泵切换死区｜状态3：1#工频+2#变频双泵｜状态4：减泵切换死区 *)
  MOVE(IN := mode_state, OUT => next_mode);
  (* 状态 1→2：满足增泵条件进入死区 *)
  (* 增泵延时满后切入状态 2 断开 1# 变频准备转工频 *)
  |running| EQ(IN1 := mode_state, IN2 := 1, OUT) |t_add.Q| MOVE(IN := 2, OUT => next_mode);
  (* 状态 2→3：死区结束投入双泵并预置初频 *)
  (* 切换死区结束进入 1# 工频 + 2# 变频双泵，并重置变频初频 32.0 Hz *)
  |running| EQ(IN1 := mode_state, IN2 := 2, OUT) |t_dead_up.Q| MOVE(IN := 3, OUT => next_mode) MOVE(IN := 320, OUT => freq10);
  (* 状态 3→4：满足减泵条件进入死区 *)
  (* 减泵延时满后切入状态 4 退出 1# 工频泵 *)
  |running| EQ(IN1 := mode_state, IN2 := 3, OUT) |t_shed.Q| MOVE(IN := 4, OUT => next_mode);
  (* 状态 4→1：死区结束恢复单泵变频 *)
  (* 死区结束回到状态 1 单泵变频并将初频设为 34.0 Hz *)
  |running| EQ(IN1 := mode_state, IN2 := 4, OUT) |t_dead_dn.Q| MOVE(IN := 1, OUT => next_mode) MOVE(IN := 340, OUT => freq10);
  (* 更新本周期泵组状态 *)
  (* 写回 mode_state 保持安全死区时序 *)
  MOVE(IN := next_mode, OUT => mode_state);
  (* 1# 泵变频接触器 KM1 输出 *)
  (* 仅状态 1 吸合，与 1# 工频 KM2 及 2# 变频 KM3 严格互锁 *)
  |running| EQ(IN1 := mode_state, IN2 := 1, OUT) (km_p1_vfd);
  (* 双泵并联输出：1# 工频 KM2 与 2# 变频 KM3 *)
  (* 仅状态 3 同步投入 1# 工频恒速与 2# 变频调压 *)
  |running| EQ(IN1 := mode_state, IN2 := 3, OUT) [(km_p1_line), (km_p2_vfd)];
  (* 恒压达标指示灯输出 *)
  (* 母管实测水压落入设定值 ±45 kPa 稳压带内时点亮绿灯 *)
  |running| GE(IN1 := err_kpa, IN2 := -45, OUT) LE(IN1 := err_kpa, IN2 := 45, OUT) (hl_const_ok);
  (* 变频支路运行状态汇总 *)
  (* 1# 或 2# 任一泵由变频器驱动时使能频率 AO 输出 *)
  [|km_p1_vfd|, |km_p2_vfd|] (vfd_active);
  (* 变频器频率给定 AO 线性换算 *)
  (* 将 0..500 (0.1Hz) 线性换算为 0..27648 驱动变频器 *)
  |vfd_active| INT_TO_DINT(IN := freq10, OUT => d_freq) MUL(IN1 := d_freq, IN2 := DINT#27648, OUT => d_freq_mul) DIV(IN1 := d_freq_mul, IN2 := DINT#500, OUT => d_freq_div) DINT_TO_INT(IN := d_freq_div, OUT => ao_vfd_freq);
  (* 死区或停机时变频器频率给定清零 *)
  (* 接触器切换死区与停机期间强制归零 AO 防冲击 *)
  |/vfd_active| MOVE(IN := 0, OUT => ao_vfd_freq);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-16: 平面磨床控制实训 (9 DI / 7 DO)                                      */
  /* ------------------------------------------------------------------------ */
  'A-16': `
PROGRAM Main
VAR_INPUT
  btn_estop        : BOOL;
  btn_chuck_mag    : BOOL;
  btn_chuck_demag  : BOOL;
  ka_chuck_curr_ok : BOOL;
  btn_wheel_start  : BOOL;
  btn_wheel_stop   : BOOL;
  btn_table_start  : BOOL;
  sq_table_left    : BOOL;
  sq_table_right   : BOOL;
END_VAR
VAR_OUTPUT
  km_chuck_mag   : BOOL;
  km_chuck_demag : BOOL;
  km_wheel_motor : BOOL;
  km_coolant     : BOOL;
  yv_table_left  : BOOL;
  yv_table_right : BOOL;
  hl_chuck_safe  : BOOL;
END_VAR
VAR
  stage      : INT;  (* 磨床当前工艺步号 0..6 *)
  next_stage : INT;  (* 本周期目标工艺步号缓冲 *)
  pass_count : INT;  (* 工作台已完成往复磨削次数 *)
  t_demag    : TON;  (* 电磁吸盘脉冲退磁定时 0.4s *)
  t_pause    : TON;  (* 磨削循环间歇定时 0.4s *)
  inited     : BOOL; (* 首次扫描初始化完成位 *)
END_VAR
LADDER
  (* 首次扫描进入电磁吸盘充磁步 1 *)
  (* 上电初始化步号为 1 并清零往复次数，先确保吸盘吸紧工件 *)
  |/inited| MOVE(IN := 1, OUT => stage) MOVE(IN := 0, OUT => pass_count) (S inited);
  (* 急停或砂轮停止立即清零停机 *)
  (* 急停拍下或停止按钮按下时立即退出加工步 0 *)
  [|btn_estop|, |btn_wheel_stop|] MOVE(IN := 0, OUT => stage) MOVE(IN := 0, OUT => pass_count);
  (* 待机态响应启动按钮进入充磁步 1 *)
  (* 无急停时按下充磁/砂轮/工作台任一启动按钮即从步 1 充磁开始 *)
  |/btn_estop| |/btn_wheel_stop| EQ(IN1 := stage, IN2 := 0, OUT) [|btn_chuck_mag|, |btn_wheel_start|, |btn_table_start|] MOVE(IN := 1, OUT => stage) MOVE(IN := 0, OUT => pass_count);
  (* 砂轮停转后允许手动退磁 *)
  (* 串联砂轮主轴常闭触点，严禁砂轮转动期间退磁飞出工件 *)
  |/btn_estop| |/btn_wheel_stop| |btn_chuck_demag| |/km_wheel_motor| MOVE(IN := 5, OUT => stage);
  (* 同步目标工艺步号（磨床步序对照表） *)
  (* 步0停机｜步1吸盘充磁｜步2工作台右行磨削｜步3工作台左行磨削｜步4停砂轮准备退磁｜步5脉冲退磁0.4s｜步6间歇0.4s *)
  MOVE(IN := stage, OUT => next_stage);
  (* 步 5 电磁吸盘脉冲退磁定时 0.4s *)
  (* 反向施加退磁电流 400ms 消除钢工件剩磁 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 5, OUT) t_demag(IN, PT := T#400ms);
  (* 步 6 循环间歇定时 0.4s *)
  (* 退磁完成后停顿 400ms 再进入下一轮自动加工 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 6, OUT) t_pause(IN, PT := T#400ms);
  (* 步 1→2：欠流继电器 KA 吸合确认吸紧 *)
  (* 仅当 KA 确认电磁吸盘吸力达标后，才允许转步 2 启砂轮右行磨削 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 1, OUT) |ka_chuck_curr_ok| MOVE(IN := 2, OUT => next_stage) MOVE(IN := 0, OUT => pass_count);
  (* 步 2→3：工作台到达右换向开关 SQ2 *)
  (* 撞击右换向开关后切入步 3 反向左行磨削 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 2, OUT) |ka_chuck_curr_ok| |sq_table_right| MOVE(IN := 3, OUT => next_stage);
  (* 步 3：到达左换向开关 SQ1 往复计数加 1 *)
  (* 每完成一次右行+左行往复，计次器 pass_count 递增 1 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 3, OUT) |ka_chuck_curr_ok| |sq_table_left| ADD(IN1 := pass_count, IN2 := 1, OUT => pass_count);
  (* 往复未满 2 次继续右行磨削 *)
  (* 计次小于 2 时回到步 2 继续下一趟精磨 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 3, OUT) |ka_chuck_curr_ok| |sq_table_left| LT(IN1 := pass_count, IN2 := 2, OUT) MOVE(IN := 2, OUT => next_stage);
  (* 往复满 2 次转入停砂轮退磁准备 *)
  (* 达标后切入步 4 先停砂轮主轴与工作台 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 3, OUT) |ka_chuck_curr_ok| |sq_table_left| GE(IN1 := pass_count, IN2 := 2, OUT) MOVE(IN := 4, OUT => next_stage);
  (* 步 4→5：砂轮停稳后转入脉冲退磁 *)
  (* 步 4 断开砂轮后下一拍安全切入步 5 执行退磁 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 4, OUT) MOVE(IN := 5, OUT => next_stage);
  (* 步 5→6：退磁定时结束转循环间歇 *)
  (* 400ms 退磁完成后断开退磁接触器，进入步 6 间歇 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 5, OUT) |t_demag.Q| MOVE(IN := 6, OUT => next_stage);
  (* 步 6→1：间歇结束开启下一循环 *)
  (* 间歇定时到后回到步 1 重新充磁磨削 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 6, OUT) |t_pause.Q| MOVE(IN := 1, OUT => next_stage) MOVE(IN := 0, OUT => pass_count);
  (* 更新本周期最终步号 *)
  (* 将 next_stage 写回 stage *)
  MOVE(IN := next_stage, OUT => stage);
  (* 电磁吸盘充磁接触器输出 *)
  (* 步 1..3 全程充磁吸紧工件，与退磁步 5 互斥 *)
  |/btn_estop| GE(IN1 := stage, IN2 := 1, OUT) LE(IN1 := stage, IN2 := 3, OUT) (km_chuck_mag);
  (* 电磁吸盘退磁接触器输出 *)
  (* 仅步 5 脉冲退磁期间吸合 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 5, OUT) (km_chuck_demag);
  (* 砂轮主轴与冷却泵并联输出（欠流硬联锁） *)
  (* 必须由欠流继电器 KA 确认吸紧后方允许同步启动砂轮与冷却泵 *)
  |/btn_estop| |ka_chuck_curr_ok| [EQ(IN1 := stage, IN2 := 2, OUT), EQ(IN1 := stage, IN2 := 3, OUT)] [(km_wheel_motor), (km_coolant)];
  (* 液压工作台右行电磁阀（欠流硬联锁） *)
  (* 步 2 且吸盘吸紧有效时驱动工作台向右磨削 *)
  |/btn_estop| |ka_chuck_curr_ok| EQ(IN1 := stage, IN2 := 2, OUT) (yv_table_right);
  (* 液压工作台左行电磁阀（欠流硬联锁） *)
  (* 步 3 且吸盘吸紧有效时驱动工作台向左磨削 *)
  |/btn_estop| |ka_chuck_curr_ok| EQ(IN1 := stage, IN2 := 3, OUT) (yv_table_left);
  (* 吸盘吸紧安全指示灯输出 *)
  (* 欠流继电器 KA 吸合期间点亮安全就绪指示灯 *)
  |ka_chuck_curr_ok| (hl_chuck_safe);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-17: 电镀槽生产线控制实训 (9 DI / 5 DO)                                  */
  /* ------------------------------------------------------------------------ */
  'A-17': `
PROGRAM Main
VAR_INPUT
  btn_start : BOOL;
  btn_stop  : BOOL;
  sq_up     : BOOL;
  sq_down   : BOOL;
  sq_home   : BOOL;
  sq_tank_1 : BOOL;
  sq_tank_2 : BOOL;
  sq_tank_3 : BOOL;
  btn_estop : BOOL;
END_VAR
VAR_OUTPUT
  km_right     : BOOL;
  km_left      : BOOL;
  km_down      : BOOL;
  km_up        : BOOL;
  lamp_plating : BOOL;
END_VAR
VAR
  running   : BOOL; (* 电镀行车自动运行自锁标志 *)
  step      : INT;  (* 当前三槽工艺步号 0..12 *)
  next_step : INT;  (* 本周期目标步号缓冲 *)
  t_dip_1   : TON;  (* 1# 除油槽浸液定时 0.4s *)
  t_dip_2   : TON;  (* 2# 水洗槽浸液定时 0.4s *)
  t_dip_3   : TON;  (* 3# 电镀槽浸液定时 0.5s *)
END_VAR
LADDER
  (* 电镀行车启停自锁与急停切断 *)
  (* 启动自锁运行，停机或急停按钮立即切断行车动力 *)
  [|btn_start|, |running|] |/btn_stop| |/btn_estop| (running);
  (* 同步步号（三槽电镀步序对照表） *)
  (* 0→1#槽右行｜1降入1#｜2浸除油0.4s｜3升出1#｜4→2#槽右行｜5降入2#｜6浸水洗0.4s｜7升出2#｜8→3#槽右行｜9降入3#｜10浸电镀0.5s｜11升出3#｜12左行回原位 *)
  MOVE(IN := step, OUT => next_step);
  (* 1# 除油槽浸液定时 0.4s *)
  (* 吊篮完全降入 1# 槽后保温除油 400ms *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) t_dip_1(IN, PT := T#400ms);
  (* 2# 水洗槽浸液定时 0.4s *)
  (* 吊篮完全降入 2# 槽后漂洗 400ms *)
  |running| EQ(IN1 := step, IN2 := 6, OUT) t_dip_2(IN, PT := T#400ms);
  (* 3# 电镀槽浸液定时 0.5s *)
  (* 吊篮完全降入 3# 槽后电镀 500ms *)
  |running| EQ(IN1 := step, IN2 := 10, OUT) t_dip_3(IN, PT := T#500ms);
  (* 步 0→1：高位到达 1# 除油槽上方 *)
  (* 确认吊钩高位且对准 1# 槽限位后转步 1 下降 *)
  |running| EQ(IN1 := step, IN2 := 0, OUT) |sq_up| |sq_tank_1| MOVE(IN := 1, OUT => next_step);
  (* 步 1→2：吊篮降入 1# 除油槽到位 *)
  (* 触及下限位 SQ2 后转步 2 开始除油计时 *)
  |running| EQ(IN1 := step, IN2 := 1, OUT) |sq_down| MOVE(IN := 2, OUT => next_step);
  (* 步 2→3：1# 除油浸液定时完成 *)
  (* 400ms 计时到转步 3 提升吊篮出槽 *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) |t_dip_1.Q| MOVE(IN := 3, OUT => next_step);
  (* 步 3→4：吊篮升出 1# 槽达高位 *)
  (* 触及上限位 SQ1 确认离液后转步 4 横移前往 2# 槽 *)
  |running| EQ(IN1 := step, IN2 := 3, OUT) |sq_up| MOVE(IN := 4, OUT => next_step);
  (* 步 4→5：高位到达 2# 水洗槽上方 *)
  (* 高位对准 2# 槽限位后转步 5 下降 *)
  |running| EQ(IN1 := step, IN2 := 4, OUT) |sq_up| |sq_tank_2| MOVE(IN := 5, OUT => next_step);
  (* 步 5→6：吊篮降入 2# 水洗槽到位 *)
  (* 触及下限位 SQ2 后转步 6 开始水洗计时 *)
  |running| EQ(IN1 := step, IN2 := 5, OUT) |sq_down| MOVE(IN := 6, OUT => next_step);
  (* 步 6→7：2# 水洗浸液定时完成 *)
  (* 400ms 计时到转步 7 提升吊篮出槽 *)
  |running| EQ(IN1 := step, IN2 := 6, OUT) |t_dip_2.Q| MOVE(IN := 7, OUT => next_step);
  (* 步 7→8：吊篮升出 2# 槽达高位 *)
  (* 触及上限位 SQ1 后转步 8 横移前往 3# 电镀槽 *)
  |running| EQ(IN1 := step, IN2 := 7, OUT) |sq_up| MOVE(IN := 8, OUT => next_step);
  (* 步 8→9：高位到达 3# 电镀槽上方 *)
  (* 高位对准 3# 槽限位后转步 9 下降 *)
  |running| EQ(IN1 := step, IN2 := 8, OUT) |sq_up| |sq_tank_3| MOVE(IN := 9, OUT => next_step);
  (* 步 9→10：吊篮降入 3# 电镀槽到位 *)
  (* 触及下限位 SQ2 后转步 10 开始电镀计时 *)
  |running| EQ(IN1 := step, IN2 := 9, OUT) |sq_down| MOVE(IN := 10, OUT => next_step);
  (* 步 10→11：3# 电镀浸液定时完成 *)
  (* 500ms 电镀计时到转步 11 提升吊篮出槽 *)
  |running| EQ(IN1 := step, IN2 := 10, OUT) |t_dip_3.Q| MOVE(IN := 11, OUT => next_step);
  (* 步 11→12：吊篮升出 3# 槽达高位 *)
  (* 触及上限位 SQ1 后转步 12 左行返回原位 *)
  |running| EQ(IN1 := step, IN2 := 11, OUT) |sq_up| MOVE(IN := 12, OUT => next_step);
  (* 步 12→0：高位返回上料原位完成循环 *)
  (* 回到原位限位 SQ_HOME 后切回步 0 开始下一挂件电镀 *)
  |running| EQ(IN1 := step, IN2 := 12, OUT) |sq_up| |sq_home| MOVE(IN := 0, OUT => next_step);
  (* 更新本周期最终步号 *)
  (* 写回 step 完成单步切换 *)
  MOVE(IN := next_step, OUT => step);
  (* 行车右行接触器 KM1（高位安全联锁） *)
  (* 必须先确认吊钩位于上限位 SQ1，防横移撞槽壁 *)
  |running| |sq_up| [EQ(IN1 := step, IN2 := 0, OUT) |/sq_tank_1|, EQ(IN1 := step, IN2 := 4, OUT) |/sq_tank_2|, EQ(IN1 := step, IN2 := 8, OUT) |/sq_tank_3|] (km_right);
  (* 行车左行回原位接触器 KM2（高位安全联锁） *)
  (* 步 12 且位于上限位时向左返回原位 *)
  |running| |sq_up| EQ(IN1 := step, IN2 := 12, OUT) |/sq_home| (km_left);
  (* 吊钩下降接触器 KM3 *)
  (* 步 1/5/9 分别将吊篮平稳降入 1#/2#/3# 槽 *)
  |running| [EQ(IN1 := step, IN2 := 1, OUT), EQ(IN1 := step, IN2 := 5, OUT), EQ(IN1 := step, IN2 := 9, OUT)] |/sq_down| (km_down);
  (* 吊钩上升接触器 KM4 *)
  (* 步 0/3/7/11 未达上限位时驱动吊钩上升 *)
  |running| [EQ(IN1 := step, IN2 := 0, OUT), EQ(IN1 := step, IN2 := 3, OUT), EQ(IN1 := step, IN2 := 7, OUT), EQ(IN1 := step, IN2 := 11, OUT)] |/sq_up| (km_up);
  (* 电镀线运行指示灯输出 *)
  (* 自动运行期间常亮电镀运行指示灯 *)
  |running| (lamp_plating);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-18: 自动送料小车控制实训 (10 DI / 7 DO)                                 */
  /* ------------------------------------------------------------------------ */
  'A-18': `
PROGRAM Main
VAR_INPUT
  btn_start : BOOL;
  btn_stop  : BOOL;
  sb_call_1 : BOOL;
  sb_call_2 : BOOL;
  sb_call_3 : BOOL;
  sb_call_4 : BOOL;
  sq_pos_1  : BOOL;
  sq_pos_2  : BOOL;
  sq_pos_3  : BOOL;
  sq_pos_4  : BOOL;
END_VAR
VAR_OUTPUT
  km_right       : BOOL;
  km_left        : BOOL;
  yv_load_gate   : BOOL;
  yv_unload_gate : BOOL;
  lamp_moving    : BOOL;
  lamp_arrived   : BOOL;
  lamp_alarm     : BOOL;
END_VAR
VAR
  running     : BOOL; (* 小车自动调度自锁标志 *)
  cur_station : INT;  (* 小车当前所在工位号 1..4 *)
  tgt_station : INT;  (* 当前锁存目标呼叫工位号 0..4 *)
  unloading   : BOOL; (* 到位装卸料仓门开启状态位 *)
  t_gate      : TON;  (* 装/卸料仓门开启定时 0.45s *)
END_VAR
LADDER
  (* 小车调度系统启停自锁 *)
  (* 启动后进入四站自动呼叫调度，停机切断牵引与仓门 *)
  [|btn_start|, |running|] |/btn_stop| (running);
  (* 停机时复位装卸仓门状态 *)
  (* 防止再次启动时仓门处于异常开启态 *)
  |btn_stop| (R unloading);
  (* 1# 上料站行程开关位置采样 *)
  (* 压下 SQ1 时记录当前位置 cur_station = 1 *)
  |sq_pos_1| MOVE(IN := 1, OUT => cur_station);
  (* 2# 卸料站行程开关位置采样 *)
  (* 压下 SQ2 时记录当前位置 cur_station = 2 *)
  |sq_pos_2| MOVE(IN := 2, OUT => cur_station);
  (* 3# 卸料站行程开关位置采样 *)
  (* 压下 SQ3 时记录当前位置 cur_station = 3 *)
  |sq_pos_3| MOVE(IN := 3, OUT => cur_station);
  (* 4# 卸料站行程开关位置采样 *)
  (* 压下 SQ4 时记录当前位置 cur_station = 4 *)
  |sq_pos_4| MOVE(IN := 4, OUT => cur_station);
  (* 响应 4# 站呼叫锁存目标站 *)
  (* 非装卸期间按下 4# 呼叫按钮即设定目标为 4# 站 *)
  |/unloading| |sb_call_4| MOVE(IN := 4, OUT => tgt_station);
  (* 响应 3# 站呼叫锁存目标站 *)
  (* 非装卸期间按下 3# 呼叫按钮即设定目标为 3# 站 *)
  |/unloading| |sb_call_3| MOVE(IN := 3, OUT => tgt_station);
  (* 响应 2# 站呼叫锁存目标站 *)
  (* 非装卸期间按下 2# 呼叫按钮即设定目标为 2# 站 *)
  |/unloading| |sb_call_2| MOVE(IN := 2, OUT => tgt_station);
  (* 响应 1# 上料站呼叫锁存目标站 *)
  (* 非装卸期间按下 1# 呼叫按钮即设定目标返回 1# 上料站 *)
  |/unloading| |sb_call_1| MOVE(IN := 1, OUT => tgt_station);
  (* 到达目标工位转入装/卸料状态 *)
  (* 当前站号等于目标站号时置位 unloading 开启仓门 *)
  |running| GT(IN1 := tgt_station, IN2 := 0, OUT) EQ(IN1 := cur_station, IN2 := tgt_station, OUT) (S unloading);
  (* 装/卸料仓门 0.45s 定时 *)
  (* 保持料斗或卸料闸门开启 450ms 完成送料 *)
  |running| |unloading| t_gate(IN, PT := T#450ms);
  (* 装/卸料定时完成关闭仓门并清除目标 *)
  (* 定时满后清除目标站号并复位 unloading 允许下次呼叫 *)
  |running| |t_gate.Q| MOVE(IN := 0, OUT => tgt_station) (R unloading);
  (* 目标站号大于当前站号→右行接触器 KM1 *)
  (* 串联仓门关闭联锁，防止带开仓门误行走 *)
  |running| GT(IN1 := tgt_station, IN2 := 0, OUT) |/unloading| LT(IN1 := cur_station, IN2 := tgt_station, OUT) (km_right);
  (* 目标站号小于当前站号→左行接触器 KM2 *)
  (* 串联仓门关闭联锁，与 KM1 由比较条件天然互锁 *)
  |running| GT(IN1 := tgt_station, IN2 := 0, OUT) |/unloading| GT(IN1 := cur_station, IN2 := tgt_station, OUT) (km_left);
  (* 1# 上料站料斗装料阀输出 *)
  (* 停靠 1# 站装卸态时打开顶部料斗放料阀 *)
  |running| |unloading| EQ(IN1 := cur_station, IN2 := 1, OUT) (yv_load_gate);
  (* 2#~4# 工位卸料仓门阀输出 *)
  (* 停靠 2#~4# 任一卸料站时打开小车底卸料阀 *)
  |running| |unloading| NE(IN1 := cur_station, IN2 := 1, OUT) (yv_unload_gate);
  (* 小车行走指示灯输出 *)
  (* 左行或右行接触器吸合期间点亮行走指示灯 *)
  [|km_right|, |km_left|] (lamp_moving);
  (* 到位装卸指示灯输出 *)
  (* 小车到位开闸装卸期间点亮到位指示灯 *)
  |unloading| (lamp_arrived);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-19: 三层电梯控制实训 (15 DI / 14 DO)                                    */
  /* ------------------------------------------------------------------------ */
  'A-19': `
PROGRAM Main
VAR_INPUT
  btn_estop         : BOOL;
  sq_floor_1        : BOOL;
  sq_floor_2        : BOOL;
  sq_floor_3        : BOOL;
  sq_door_closed    : BOOL;
  sq_door_open      : BOOL;
  sq_light_curtain  : BOOL;
  btn_car_f1        : BOOL;
  btn_car_f2        : BOOL;
  btn_car_f3        : BOOL;
  btn_hall_1u       : BOOL;
  btn_hall_2u       : BOOL;
  btn_hall_2d       : BOOL;
  btn_hall_3d       : BOOL;
  btn_door_open_cmd : BOOL;
END_VAR
VAR_OUTPUT
  km_motor_up      : BOOL;
  km_motor_down    : BOOL;
  km_brake_release : BOOL;
  km_door_open     : BOOL;
  km_door_close    : BOOL;
  hl_floor_1       : BOOL;
  hl_floor_2       : BOOL;
  hl_floor_3       : BOOL;
  hl_dir_up        : BOOL;
  hl_dir_down      : BOOL;
  hl_call_1        : BOOL;
  hl_call_2        : BOOL;
  hl_call_3        : BOOL;
  hl_safety_alarm  : BOOL;
END_VAR
VAR
  cur_floor       : INT;  (* 轿厢当前平层楼层 1..3 *)
  target_floor    : INT;  (* 当前调度目标楼层 1..3 *)
  door_state      : INT;  (* 门机状态：0运行/1开门/2驻留/3关门 *)
  next_door_state : INT;  (* 本周期目标门机状态缓冲 *)
  demo_idx        : INT;  (* 空闲自动巡检楼层索引 0..2 *)
  call1           : BOOL; (* 1F 内外呼梯登记锁存位 *)
  call2           : BOOL; (* 2F 内外呼梯登记锁存位 *)
  call3           : BOOL; (* 3F 内外呼梯登记锁存位 *)
  need_dispatch   : BOOL; (* 关门锁闭完成触发调度脉冲位 *)
  pick_done       : BOOL; (* 本周期已选定呼梯楼层标记位 *)
  t_dwell         : TON;  (* 平层开门驻留定时 0.6s *)
  inited          : BOOL; (* 首次扫描初始化完成位 *)
END_VAR
LADDER
  (* 首次扫描初始化轿厢与首趟目标 *)
  (* 上电位于 1F、门闭态、首趟前往 2F，并联置位 2F 呼梯与初始化位 *)
  |/inited| MOVE(IN := 1, OUT => cur_floor) MOVE(IN := 2, OUT => target_floor) MOVE(IN := 0, OUT => door_state) MOVE(IN := 0, OUT => demo_idx) [(S call2), (S inited)];
  (* 1F 平层感应开关采样 *)
  (* 轿厢平层 1F 时更新当前楼层为 1 *)
  |sq_floor_1| MOVE(IN := 1, OUT => cur_floor);
  (* 2F 平层感应开关采样 *)
  (* 轿厢平层 2F 时更新当前楼层为 2 *)
  |sq_floor_2| MOVE(IN := 2, OUT => cur_floor);
  (* 3F 平层感应开关采样 *)
  (* 轿厢平层 3F 时更新当前楼层为 3 *)
  |sq_floor_3| MOVE(IN := 3, OUT => cur_floor);
  (* 1F 轿内选层与厅外上呼登记 *)
  (* 按下 1F 内选或 1F 上呼按钮即锁存 call1 *)
  [|btn_car_f1|, |btn_hall_1u|] (S call1);
  (* 2F 轿内选层与厅外上下呼登记 *)
  (* 按下 2F 内选或 2F 上/下呼按钮即锁存 call2 *)
  [|btn_car_f2|, |btn_hall_2u|, |btn_hall_2d|] (S call2);
  (* 3F 轿内选层与厅外下呼登记 *)
  (* 按下 3F 内选或 3F 下呼按钮即锁存 call3 *)
  [|btn_car_f3|, |btn_hall_3d|] (S call3);
  (* 开门驻留 0.6s 定时器 *)
  (* 门全开进入驻留态 2 后保持 600ms 供乘客进出 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 2, OUT) t_dwell(IN, PT := T#600ms);
  (* 门机状态同步（门机状态对照表） *)
  (* 态0门闭运行｜态1正在开门｜态2开门驻留0.6s｜态3正在关门 *)
  MOVE(IN := door_state, OUT => next_door_state);
  (* 抵达 1F 消号：清除 1F 呼梯登记 *)
  (* 轿厢平层到达目标 1F 时复位 call1 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) EQ(IN1 := target_floor, IN2 := cur_floor, OUT) EQ(IN1 := cur_floor, IN2 := 1, OUT) (R call1);
  (* 抵达 2F 消号：清除 2F 呼梯登记 *)
  (* 轿厢平层到达目标 2F 时复位 call2 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) EQ(IN1 := target_floor, IN2 := cur_floor, OUT) EQ(IN1 := cur_floor, IN2 := 2, OUT) (R call2);
  (* 抵达 3F 消号：清除 3F 呼梯登记 *)
  (* 轿厢平层到达目标 3F 时复位 call3 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) EQ(IN1 := target_floor, IN2 := cur_floor, OUT) EQ(IN1 := cur_floor, IN2 := 3, OUT) (R call3);
  (* 抵达目标楼层触发开门（态 0→1） *)
  (* 停稳平层后切入门机开门状态 1 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) EQ(IN1 := target_floor, IN2 := cur_floor, OUT) MOVE(IN := 1, OUT => next_door_state);
  (* 未锁闭门时优先关门（态 0→3） *)
  (* 存在异层目标但轿门未关到位时，先切入关门态 3 锁闭轿门 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) NE(IN1 := target_floor, IN2 := cur_floor, OUT) |/sq_door_closed| MOVE(IN := 3, OUT => next_door_state);
  (* 门全开到位转入驻留（态 1→2） *)
  (* 开门限位吸合后切入驻留态 2 开始 0.6s 计时 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 1, OUT) |sq_door_open| MOVE(IN := 2, OUT => next_door_state);
  (* 驻留结束且光幕无遮挡转关门（态 2→3） *)
  (* 驻留定时满、光幕畅通且未按开门键时切入关门态 3 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 2, OUT) |t_dwell.Q| |/sq_light_curtain| |/btn_door_open_cmd| MOVE(IN := 3, OUT => next_door_state);
  (* 关门期防夹光幕或开门键立即重开（态 3→1） *)
  (* 关门过程触发光幕防夹或开门指令，立即退回开门态 1 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 3, OUT) [|sq_light_curtain|, |btn_door_open_cmd|] MOVE(IN := 1, OUT => next_door_state);
  (* 关门锁闭到位触发下一楼层调度 *)
  (* 确认关门到位且无防夹信号，置位单周期调度使能 need_dispatch *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 3, OUT) |/sq_light_curtain| |/btn_door_open_cmd| |sq_door_closed| (need_dispatch);
  (* 调度初始化：切回运行态 0 并清选层标记 *)
  (* 准备按 1F→2F→3F 优先级挑选下一待响应呼梯 *)
  |need_dispatch| MOVE(IN := 0, OUT => next_door_state) (R pick_done);
  (* 调度优先级 1：响应 1F 待服务呼梯 *)
  (* 若 1F 有呼梯且当前不在 1F，设定目标楼层为 1F *)
  |need_dispatch| |/pick_done| |call1| NE(IN1 := cur_floor, IN2 := 1, OUT) MOVE(IN := 1, OUT => target_floor) (S pick_done);
  (* 调度优先级 2：响应 2F 待服务呼梯 *)
  (* 若尚未选定且 2F 有呼梯，设定目标楼层为 2F *)
  |need_dispatch| |/pick_done| |call2| NE(IN1 := cur_floor, IN2 := 2, OUT) MOVE(IN := 2, OUT => target_floor) (S pick_done);
  (* 调度优先级 3：响应 3F 待服务呼梯 *)
  (* 若尚未选定且 3F 有呼梯，设定目标楼层为 3F *)
  |need_dispatch| |/pick_done| |call3| NE(IN1 := cur_floor, IN2 := 3, OUT) MOVE(IN := 3, OUT => target_floor) (S pick_done);
  (* 无待响应呼梯：推进示范巡检索引 *)
  (* 全部呼梯处理完毕后，按 2F→3F→1F 巡检示范 *)
  |need_dispatch| |/pick_done| ADD(IN1 := demo_idx, IN2 := 1, OUT => demo_idx);
  (* 示范巡检索引 0..2 循环归零 *)
  (* 巡检索引超过 2 时回到 0 *)
  |need_dispatch| |/pick_done| GT(IN1 := demo_idx, IN2 := 2, OUT) MOVE(IN := 0, OUT => demo_idx);
  (* 巡检索引 0：发往 2F 并登记 2F 呼梯 *)
  (* 自动演示往返 2F 停靠开门 *)
  |need_dispatch| |/pick_done| EQ(IN1 := demo_idx, IN2 := 0, OUT) MOVE(IN := 2, OUT => target_floor) (S call2);
  (* 巡检索引 1：发往 3F 并登记 3F 呼梯 *)
  (* 自动演示上行至 3F 停靠开门 *)
  |need_dispatch| |/pick_done| EQ(IN1 := demo_idx, IN2 := 1, OUT) MOVE(IN := 3, OUT => target_floor) (S call3);
  (* 巡检索引 2：发往 1F 并登记 1F 呼梯 *)
  (* 自动演示下行回 1F 停靠开门 *)
  |need_dispatch| |/pick_done| EQ(IN1 := demo_idx, IN2 := 2, OUT) MOVE(IN := 1, OUT => target_floor) (S call1);
  (* 更新本周期最终门机状态 *)
  (* 写回 door_state 避免单周期越态 *)
  MOVE(IN := next_door_state, OUT => door_state);
  (* 曳引机上行与上行方向灯并联输出（门锁闭硬联锁） *)
  (* 仅态 0、轿门锁闭且目标层高于当前层时允许上行 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) |sq_door_closed| GT(IN1 := target_floor, IN2 := cur_floor, OUT) [(km_motor_up), (hl_dir_up)];
  (* 曳引机下行与下行方向灯并联输出（门锁闭硬联锁） *)
  (* 仅态 0、轿门锁闭且目标层低于当前层时允许下行 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) |sq_door_closed| LT(IN1 := target_floor, IN2 := cur_floor, OUT) [(km_motor_down), (hl_dir_down)];
  (* 曳引机抱闸松闸线圈输出 *)
  (* 仅上行或下行驱动有效时打开抱闸，停层自动抱死防溜车 *)
  [|km_motor_up|, |km_motor_down|] (km_brake_release);
  (* 门机开门接触器输出 *)
  (* 门机态 1 驱动轿门向两侧开启 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 1, OUT) (km_door_open);
  (* 门机关门接触器输出（防夹光幕硬联锁） *)
  (* 门机态 3 且光幕无遮挡、未按开门键时驱动关门 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 3, OUT) |/sq_light_curtain| |/btn_door_open_cmd| (km_door_close);
  (* 1F 楼层指层灯输出 *)
  (* 当前位于 1F 时点亮 1F 楼层灯 *)
  EQ(IN1 := cur_floor, IN2 := 1, OUT) (hl_floor_1);
  (* 2F 楼层指层灯输出 *)
  (* 当前位于 2F 时点亮 2F 楼层灯 *)
  EQ(IN1 := cur_floor, IN2 := 2, OUT) (hl_floor_2);
  (* 3F 楼层指层灯输出 *)
  (* 当前位于 3F 时点亮 3F 楼层灯 *)
  EQ(IN1 := cur_floor, IN2 := 3, OUT) (hl_floor_3);
  (* 1F 呼梯登记灯输出 *)
  (* 1F 呼梯锁存期间点亮 1F 呼梯灯 *)
  |call1| (hl_call_1);
  (* 2F 呼梯登记灯输出 *)
  (* 2F 呼梯锁存期间点亮 2F 呼梯灯 *)
  |call2| (hl_call_2);
  (* 3F 呼梯登记灯输出 *)
  (* 3F 呼梯锁存期间点亮 3F 呼梯灯 *)
  |call3| (hl_call_3);
  (* 急停安全报警灯输出 *)
  (* 急停按钮拍下期间点亮红色安全报警灯 *)
  |btn_estop| (hl_safety_alarm);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-20: 自动装箱生产线控制实训 (6 DI / 5 DO · 初学者友好 SET/RESET 步序位版) */
  /* ------------------------------------------------------------------------ */
  'A-20': `
PROGRAM Main
VAR_INPUT
  btn_start       : BOOL;
  btn_stop        : BOOL;
  sq_box_ready    : BOOL;
  sq_product_drop : BOOL;
  sq_box_exit     : BOOL;
  btn_reset       : BOOL;
END_VAR
VAR_OUTPUT
  km_box_belt    : BOOL;
  km_prod_belt   : BOOL;
  yv_box_stopper : BOOL;
  lamp_box_full  : BOOL;
  lamp_run       : BOOL;
END_VAR
VAR
  running          : BOOL; (* 自动装箱线运行自锁标志 *)
  step_feed_box    : BOOL; (* 步1：进空箱并阻挡定位 *)
  step_fill_count  : BOOL; (* 步2：停箱落料装填计件 *)
  step_release_box : BOOL; (* 步3：满6件松挡放行满箱 *)
  cnt_reset        : BOOL; (* 计件计数器清零信号 *)
  c_items          : CTU;  (* 每箱 6 件产品加计数器 *)
END_VAR
LADDER
  (* 自动装箱线启停与复位自锁 *)
  (* 按下启动按钮自锁运行，按下停止或复位立即切断运行标志 *)
  [|btn_start|, |running|] |/btn_stop| |/btn_reset| (running);
  (* 复位按钮清空全部工艺步序位 *)
  (* 按下复位后并行复位三枚步序位，等待重新启动进空箱 *)
  |btn_reset| [(R step_feed_box), (R step_fill_count), (R step_release_box)];
  (* 首次启动自动进入步 1（进空箱步） *)
  (* 步序说明：步1进空箱定位 → 步2上带落料计满6件 → 步3松挡放行满箱 *)
  |running| |/step_feed_box| |/step_fill_count| |/step_release_box| (S step_feed_box);
  (* 计件计数器清零控制 *)
  (* 复位或满箱离开出口光电后清零，普通停机保留箱内件数 *)
  [|btn_reset|, |step_feed_box| |/sq_box_exit|] (cnt_reset);
  (* 产品落箱光电上升沿计数（每箱 6 件） *)
  (* 步 2 装填期间每落入 1 件产品计数加 1，计满 PV=6 时 c_items.Q 置 1 *)
  |/btn_reset| |step_fill_count| |sq_product_drop| c_items(CU, R := cnt_reset, PV := 6);
  (* 步 1→步 2：空纸箱到位转入装填计数 *)
  (* 检测到空纸箱到达装填工位光电后，复位步 1 并置位步 2 *)
  |running| |step_feed_box| |sq_box_ready| [(R step_feed_box), (S step_fill_count)];
  (* 步 2→步 3：计满 6 件转入满箱放行 *)
  (* 计数器满 6 件（c_items.Q=1）后，复位步 2 并置位步 3 *)
  |running| |step_fill_count| |c_items.Q| [(R step_fill_count), (S step_release_box)];
  (* 步 3→步 1：满箱离站转入下一轮进空箱 *)
  (* 满箱通过出口光电后，复位步 3 并置位步 1 迎入下一空箱 *)
  |running| |step_release_box| |sq_box_exit| [(R step_release_box), (S step_feed_box)];
  (* 下层纸箱输送带 KM1 输出 *)
  (* 仅步 1（进空箱）与步 3（送出满箱）运行下层纸箱输送带 *)
  |running| [|step_feed_box|, |step_release_box|] (km_box_belt);
  (* 上层产品输送带 KM2 输出 *)
  (* 仅步 2（空箱停稳装填计数步）运行上层带投放产品，防空投 *)
  |running| |step_fill_count| (km_prod_belt);
  (* 空箱定位阻挡气缸 YV1 输出 *)
  (* 步 1 与步 2 伸出阻挡缸精确定位纸箱，步 3 缩回放行满箱 *)
  |running| [|step_feed_box|, |step_fill_count|] (yv_box_stopper);
  (* 满箱放行指示灯输出 *)
  (* 处于步 3 满箱放行阶段时点亮满箱提示灯 *)
  |running| |step_release_box| (lamp_box_full);
  (* 系统运行指示灯输出 *)
  (* 自动装箱线运行自锁期间常亮绿色运行灯 *)
  |running| (lamp_run);
END_LADDER
END_PROGRAM
`.trim(),
}
