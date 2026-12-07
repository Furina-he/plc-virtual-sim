import type { BenchmarkAutomationSceneId } from './benchmark-scenes'

/**
 * Authoritative IEC 61131-3 Ladder Diagram (`LADDER ... END_LADDER`) benchmark demo programs
 * for all 20 automation scenes (`A-01..A-20`), per `docs/specs/feature-plc-editor.md`.
 *
 * - Every program body is pure `LADDER ... END_LADDER` with Chinese rung comments (zero ST state machines).
 * - The 16 open programming scenes (`A-01..A-08`, `A-11..A-13`, `A-16..A-20`) use strictly the v1 palette
 *   elements: contacts (`open/closed/rising/falling`), coils (`normal/set/reset`), `TON/TOF/CTU`,
 *   comparisons (`EQ/NE/GT/LT/GE/LE`), and `MOVE/ADD/SUB`.
 * - The 4 Phase-2 analog/HMI scenes (`A-09`, `A-10`, `A-14`, `A-15`) are also pure `LADDER ... END_LADDER`
 *   using standard `MUL/DIV/INT_TO_DINT/DINT_TO_INT` function boxes for read-only visualization.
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
  running : BOOL;
  digit   : INT;
  t_step  : TON;
  pulse   : BOOL;
END_VAR
LADDER
  (* 启动与停止自锁控制 *)
  [|btn_start|, |running|] |/btn_stop| |/btn_reset| (running);
  (* 清零复位：当前数字归 0 *)
  |btn_reset| MOVE(IN := 0, OUT => digit);
  (* 0.3s 节拍脉冲定时器 *)
  |running| |/pulse| t_step(IN, PT := T#300ms) (pulse);
  (* 每个节拍数字加 1 *)
  |pulse| ADD(IN1 := digit, IN2 := 1, OUT => digit);
  (* 计满 9 后自动回 0 循环 *)
  |running| GT(IN1 := digit, IN2 := 9, OUT) MOVE(IN := 0, OUT => digit);
  (* 数码管段 a 译码（除 1、4 外点亮） *)
  |running| NE(IN1 := digit, IN2 := 1, OUT) NE(IN1 := digit, IN2 := 4, OUT) (seg_a);
  (* 数码管段 b 译码（除 5、6 外点亮） *)
  |running| NE(IN1 := digit, IN2 := 5, OUT) NE(IN1 := digit, IN2 := 6, OUT) (seg_b);
  (* 数码管段 c 译码（除 2 外点亮） *)
  |running| NE(IN1 := digit, IN2 := 2, OUT) (seg_c);
  (* 数码管段 d 译码（除 1、4、7 外点亮） *)
  |running| NE(IN1 := digit, IN2 := 1, OUT) NE(IN1 := digit, IN2 := 4, OUT) NE(IN1 := digit, IN2 := 7, OUT) (seg_d);
  (* 数码管段 e 译码（0、2、6、8 点亮） *)
  |running| [EQ(IN1 := digit, IN2 := 0, OUT), EQ(IN1 := digit, IN2 := 2, OUT), EQ(IN1 := digit, IN2 := 6, OUT), EQ(IN1 := digit, IN2 := 8, OUT)] (seg_e);
  (* 数码管段 f 译码（除 1、2、3、7 外点亮） *)
  |running| NE(IN1 := digit, IN2 := 1, OUT) NE(IN1 := digit, IN2 := 2, OUT) NE(IN1 := digit, IN2 := 3, OUT) NE(IN1 := digit, IN2 := 7, OUT) (seg_f);
  (* 数码管段 g 译码（除 0、1、7 外点亮） *)
  |running| NE(IN1 := digit, IN2 := 0, OUT) NE(IN1 := digit, IN2 := 1, OUT) NE(IN1 := digit, IN2 := 7, OUT) (seg_g);
  (* 运行状态小数点指示 *)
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
  running   : BOOL;
  step      : INT;
  next_step : INT;
  t_push    : TON;
  t_drop_a  : TON;
  t_drop_b  : TON;
  t_retract : TON;
  t_eject   : TON;
END_VAR
LADDER
  (* 流水线启停自锁与复位 *)
  [|btn_start|, |running|] |/btn_stop| |/btn_reset| (running);
  (* 复位按钮将工艺步号清零 *)
  |btn_reset| MOVE(IN := 0, OUT => step);
  (* 同步本扫描周期目标步号 *)
  MOVE(IN := step, OUT => next_step);
  (* 各停留工位延时定时器 *)
  |running| EQ(IN1 := step, IN2 := 0, OUT) t_push(IN, PT := T#300ms);
  |running| EQ(IN1 := step, IN2 := 2, OUT) t_drop_a(IN, PT := T#350ms);
  |running| EQ(IN1 := step, IN2 := 4, OUT) t_drop_b(IN, PT := T#350ms);
  |running| EQ(IN1 := step, IN2 := 7, OUT) t_retract(IN, PT := T#450ms);
  |running| EQ(IN1 := step, IN2 := 9, OUT) t_eject(IN, PT := T#350ms);
  (* 步 0→1：底座上料到位后转入主带输送 *)
  |running| EQ(IN1 := step, IN2 := 0, OUT) [|sq_base_entry|, |t_push.Q|] MOVE(IN := 1, OUT => next_step);
  (* 步 1→2：到达 A 零件工位光电停带 *)
  |running| EQ(IN1 := step, IN2 := 1, OUT) |sq_part_a_pos| MOVE(IN := 2, OUT => next_step);
  (* 步 2→3：A 零件落料延时完成 *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) |t_drop_a.Q| MOVE(IN := 3, OUT => next_step);
  (* 步 3→4：到达 B 零件工位光电停带 *)
  |running| EQ(IN1 := step, IN2 := 3, OUT) |sq_part_b_pos| MOVE(IN := 4, OUT => next_step);
  (* 步 4→5：B 零件落料延时完成 *)
  |running| EQ(IN1 := step, IN2 := 4, OUT) |t_drop_b.Q| MOVE(IN := 5, OUT => next_step);
  (* 步 5→6：到达压装工位光电停带 *)
  |running| EQ(IN1 := step, IN2 := 5, OUT) |sq_press_pos| MOVE(IN := 6, OUT => next_step);
  (* 步 6→7：压装气缸下压到位 *)
  |running| EQ(IN1 := step, IN2 := 6, OUT) |sq_press_down| MOVE(IN := 7, OUT => next_step);
  (* 步 7→8：压装气缸退回等待延时结束 *)
  |running| EQ(IN1 := step, IN2 := 7, OUT) |t_retract.Q| MOVE(IN := 8, OUT => next_step);
  (* 步 8→9：输送至成品滑槽触发分拣 *)
  |running| EQ(IN1 := step, IN2 := 8, OUT) |sq_exit_done| MOVE(IN := 9, OUT => next_step);
  (* 步 9→0：成品出料排空完毕回初始步 *)
  |running| EQ(IN1 := step, IN2 := 9, OUT) |t_eject.Q| MOVE(IN := 0, OUT => next_step);
  (* 更新工艺步号 *)
  MOVE(IN := next_step, OUT => step);
  (* 主输送带电机驱动（输送与出料工步） *)
  |running| [EQ(IN1 := step, IN2 := 1, OUT), EQ(IN1 := step, IN2 := 3, OUT), EQ(IN1 := step, IN2 := 5, OUT), EQ(IN1 := step, IN2 := 8, OUT), EQ(IN1 := step, IN2 := 9, OUT)] (km_belt);
  (* 底座推缸电磁阀输出 *)
  |running| EQ(IN1 := step, IN2 := 0, OUT) (yv_base_push);
  (* A 料仓落料阀输出 *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) (yv_drop_a);
  (* B 料仓落料阀输出 *)
  |running| EQ(IN1 := step, IN2 := 4, OUT) (yv_drop_b);
  (* 压装气缸下压阀输出 *)
  |running| EQ(IN1 := step, IN2 := 6, OUT) (yv_press_down);
  (* 成品分拣推缸输出 *)
  |running| [EQ(IN1 := step, IN2 := 8, OUT) |sq_exit_done|, EQ(IN1 := step, IN2 := 9, OUT)] (yv_sort_eject);
  (* 运行状态指示灯 *)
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
  running     : BOOL;
  norm_run    : BOOL;
  phase       : INT;
  t_green     : TON;
  t_yellow    : TON;
  t_clear     : TON;
  t_flash_on  : TON;
  t_flash_off : TON;
  flash_bit   : BOOL;
END_VAR
LADDER
  (* 路口控制器启停自锁 *)
  [|btn_start|, |running|] |/btn_stop| (running);
  (* 正常自动相位使能（非应急全红、非夜间黄闪） *)
  |running| |/btn_emergency_red| |/btn_night_flash| (norm_run);
  (* 夜间黄闪 0.3s 周期方波振荡器 *)
  |/t_flash_off.Q| t_flash_on(IN, PT := T#300ms) (flash_bit);
  |t_flash_on.Q| t_flash_off(IN, PT := T#300ms);
  (* 绿灯相位定时 1.2s（东西绿相 0 / 南北绿相 3） *)
  |norm_run| [EQ(IN1 := phase, IN2 := 0, OUT), EQ(IN1 := phase, IN2 := 3, OUT)] t_green(IN, PT := T#1200ms);
  (* 黄灯相位定时 0.4s（东西黄相 1 / 南北黄相 4） *)
  |norm_run| [EQ(IN1 := phase, IN2 := 1, OUT), EQ(IN1 := phase, IN2 := 4, OUT)] t_yellow(IN, PT := T#400ms);
  (* 全红清口定时 0.2s（清口相 2 / 清口相 5） *)
  |norm_run| [EQ(IN1 := phase, IN2 := 2, OUT), EQ(IN1 := phase, IN2 := 5, OUT)] t_clear(IN, PT := T#200ms);
  (* 相位定时到自动切入下一相位 *)
  |norm_run| [|t_green.Q|, |t_yellow.Q|, |t_clear.Q|] ADD(IN1 := phase, IN2 := 1, OUT => phase);
  (* 6 相循环结束回 0 *)
  |norm_run| GT(IN1 := phase, IN2 := 5, OUT) MOVE(IN := 0, OUT => phase);
  (* 东西向绿灯与人行绿灯（相位 0） *)
  |norm_run| EQ(IN1 := phase, IN2 := 0, OUT) (ew_green) (ew_ped_green);
  (* 东西向黄灯（相位 1 或夜间黄闪） *)
  [|btn_night_flash| |/btn_emergency_red| |flash_bit|, |norm_run| EQ(IN1 := phase, IN2 := 1, OUT)] (ew_yellow);
  (* 东西向红灯（应急全红或相位 2..5） *)
  [|btn_emergency_red|, |norm_run| GE(IN1 := phase, IN2 := 2, OUT)] (ew_red);
  (* 南北向绿灯与人行绿灯（相位 3，与东西绿灯严格互锁） *)
  |norm_run| EQ(IN1 := phase, IN2 := 3, OUT) (ns_green) (ns_ped_green);
  (* 南北向黄灯（相位 4 或夜间黄闪） *)
  [|btn_night_flash| |/btn_emergency_red| |flash_bit|, |norm_run| EQ(IN1 := phase, IN2 := 4, OUT)] (ns_yellow);
  (* 南北向红灯（应急全红或相位 0..2、5） *)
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
  auto_mode : BOOL;
END_VAR
LADDER
  (* 自动水位模式启停自锁 *)
  [|btn_auto_start|, |auto_mode|] |/btn_stop| (auto_mode);
  (* 蓄水池补水阀控制（低于高液位 S3 自动补水） *)
  |auto_mode| |/sensor_s3_pool_high| (inlet_pool_valve);
  (* 抽水泵启停滞回与防干抽联锁（低液位 S2 启、高液位 S1 停、水池有水 S4 许启） *)
  |auto_mode| [|/sensor_s2_tower_low|, |pump_motor|] |/sensor_s1_tower_high| |sensor_s4_pool_low| (pump_motor);
  (* 自动运行指示灯 *)
  |auto_mode| (lamp_running);
  (* 蓄水池缺水报警灯 *)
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
  round_open   : BOOL;
  winner_seat  : INT;
  foul_latched : BOOL;
  t_buzz       : TON;
END_VAR
LADDER
  (* 主持人复位清零回合状态与席位锁存 *)
  |btn_host_reset| MOVE(IN := 0, OUT => winner_seat) (R round_open) (R foul_latched);
  (* 主持人按下开始开放本轮抢答窗口 *)
  |/btn_host_reset| |btn_host_start| EQ(IN1 := winner_seat, IN2 := 0, OUT) |/foul_latched| (S round_open);
  (* 1# 选手先手抢答锁存 *)
  |/btn_host_reset| EQ(IN1 := winner_seat, IN2 := 0, OUT) |/foul_latched| |btn_team_1| MOVE(IN := 1, OUT => winner_seat);
  (* 2# 选手先手抢答锁存 *)
  |/btn_host_reset| EQ(IN1 := winner_seat, IN2 := 0, OUT) |/foul_latched| |btn_team_2| MOVE(IN := 2, OUT => winner_seat);
  (* 3# 选手先手抢答锁存 *)
  |/btn_host_reset| EQ(IN1 := winner_seat, IN2 := 0, OUT) |/foul_latched| |btn_team_3| MOVE(IN := 3, OUT => winner_seat);
  (* 4# 选手先手抢答锁存 *)
  |/btn_host_reset| EQ(IN1 := winner_seat, IN2 := 0, OUT) |/foul_latched| |btn_team_4| MOVE(IN := 4, OUT => winner_seat);
  (* 主持人未开始前提前拍钮判定违规 *)
  |/btn_host_reset| |/round_open| GT(IN1 := winner_seat, IN2 := 0, OUT) (S foul_latched);
  (* 抢答声光蜂鸣器 0.5s 定时 *)
  GT(IN1 := winner_seat, IN2 := 0, OUT) t_buzz(IN, PT := T#500ms);
  (* 1#~4# 合法抢答席位指示灯输出 *)
  EQ(IN1 := winner_seat, IN2 := 1, OUT) |/foul_latched| (lamp_team_1);
  EQ(IN1 := winner_seat, IN2 := 2, OUT) |/foul_latched| (lamp_team_2);
  EQ(IN1 := winner_seat, IN2 := 3, OUT) |/foul_latched| (lamp_team_3);
  EQ(IN1 := winner_seat, IN2 := 4, OUT) |/foul_latched| (lamp_team_4);
  (* 违规红灯与蜂鸣器输出 *)
  |foul_latched| (lamp_foul);
  GT(IN1 := winner_seat, IN2 := 0, OUT) |/t_buzz.Q| (buzzer);
  (* 席位号 BCD 三位编码输出 *)
  [EQ(IN1 := winner_seat, IN2 := 1, OUT), EQ(IN1 := winner_seat, IN2 := 3, OUT)] (bcd_0);
  [EQ(IN1 := winner_seat, IN2 := 2, OUT), EQ(IN1 := winner_seat, IN2 := 3, OUT)] (bcd_1);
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
  start_req : BOOL;
  t_m3_on   : TON;
  t_m2_on   : TON;
  t_m1_on   : TON;
  t_feed_on : TON;
  t_m1_off  : TOF;
  t_m2_off  : TOF;
  t_m3_off  : TOF;
  t_m4_off  : TOF;
  any_fault : BOOL;
END_VAR
LADDER
  (* 产线启停自锁控制 *)
  [|btn_start|, |start_req|] |/btn_stop| (start_req);
  (* 堵料故障汇总与声光报警 *)
  [|fault_m2_jam|, |fault_m3_jam|] (any_fault) (alarm_horn);
  (* 逆物流启动：M4 启动后延时 0.2s 启 M3 *)
  |start_req| |/any_fault| t_m3_on(IN, PT := T#200ms);
  (* 逆物流启动：M3 就绪后延时 0.2s 启 M2 *)
  |t_m3_on.Q| |/fault_m2_jam| t_m2_on(IN, PT := T#200ms);
  (* 逆物流启动：M2 就绪后延时 0.2s 启 M1 *)
  |t_m2_on.Q| t_m1_on(IN, PT := T#200ms);
  (* 逆物流启动：M1 就绪后延时 0.2s 启供料器 *)
  |t_m1_on.Q| t_feed_on(IN, PT := T#200ms);
  (* 顺物流延时停机：M1 断电延时 0.3s 排空 *)
  |t_m1_on.Q| |/any_fault| t_m1_off(IN, PT := T#300ms);
  (* 顺物流延时停机：M2 断电延时 0.6s 排空 *)
  |t_m2_on.Q| |/fault_m2_jam| t_m2_off(IN, PT := T#600ms);
  (* 顺物流延时停机：M3 断电延时 0.9s 排空 *)
  |t_m3_on.Q| |/fault_m3_jam| t_m3_off(IN, PT := T#900ms);
  (* 顺物流延时停机：M4 断电延时 1.2s 排空 *)
  |start_req| t_m4_off(IN, PT := T#1200ms);
  (* 上游供料器输出与故障联锁 *)
  |t_feed_on.Q| |/any_fault| (feeder_run);
  (* 1# 传送带电机 M1 输出 *)
  |t_m1_off.Q| |/any_fault| (motor_m1);
  (* 2# 传送带电机 M2 输出 *)
  |t_m2_off.Q| |/fault_m2_jam| (motor_m2);
  (* 3# 传送带电机 M3 输出 *)
  |t_m3_off.Q| |/fault_m3_jam| (motor_m3);
  (* 4# 传送带电机 M4 输出 *)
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
  running    : BOOL;
  step       : INT;
  next_step  : INT;
  t_grip_on  : TON;
  t_grip_off : TON;
END_VAR
LADDER
  (* 机械手自动搬运启停自锁 *)
  [|btn_start|, |running|] |/btn_stop| (running);
  (* 同步当前步号 *)
  MOVE(IN := step, OUT => next_step);
  (* 夹紧与松开确认延时 0.25s *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) t_grip_on(IN, PT := T#250ms);
  |running| EQ(IN1 := step, IN2 := 6, OUT) t_grip_off(IN, PT := T#250ms);
  (* 步 0→1：位于左上原位且左料台有件 *)
  |running| EQ(IN1 := step, IN2 := 0, OUT) |sq_up| |sq_left| |sq_part_left| MOVE(IN := 1, OUT => next_step);
  (* 步 1→2：下降至下限位 *)
  |running| EQ(IN1 := step, IN2 := 1, OUT) |sq_down| MOVE(IN := 2, OUT => next_step);
  (* 步 2→3：夹爪夹紧延时到 *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) |t_grip_on.Q| MOVE(IN := 3, OUT => next_step);
  (* 步 3→4：上升至上限位 *)
  |running| EQ(IN1 := step, IN2 := 3, OUT) |sq_up| MOVE(IN := 4, OUT => next_step);
  (* 步 4→5：横移至右限位 *)
  |running| EQ(IN1 := step, IN2 := 4, OUT) |sq_right| MOVE(IN := 5, OUT => next_step);
  (* 步 5→6：右工位下降至下限位 *)
  |running| EQ(IN1 := step, IN2 := 5, OUT) |sq_down| MOVE(IN := 6, OUT => next_step);
  (* 步 6→7：夹爪松开延时到 *)
  |running| EQ(IN1 := step, IN2 := 6, OUT) |t_grip_off.Q| MOVE(IN := 7, OUT => next_step);
  (* 步 7→8：空载上升至上限位 *)
  |running| EQ(IN1 := step, IN2 := 7, OUT) |sq_up| MOVE(IN := 8, OUT => next_step);
  (* 步 8→0：左移回原位完成循环 *)
  |running| EQ(IN1 := step, IN2 := 8, OUT) |sq_left| MOVE(IN := 0, OUT => next_step);
  (* 更新步号 *)
  MOVE(IN := next_step, OUT => step);
  (* 上升电磁阀输出（回原位与两处提升） *)
  |running| [EQ(IN1 := step, IN2 := 0, OUT), EQ(IN1 := step, IN2 := 3, OUT), EQ(IN1 := step, IN2 := 7, OUT)] |/sq_up| (yv_up);
  (* 下降电磁阀输出（左取料与右放料） *)
  |running| [EQ(IN1 := step, IN2 := 1, OUT), EQ(IN1 := step, IN2 := 5, OUT)] |/sq_down| (yv_down);
  (* 左移电磁阀输出（须在上限位 SQ1 联锁下运行） *)
  |running| [EQ(IN1 := step, IN2 := 0, OUT), EQ(IN1 := step, IN2 := 8, OUT)] |sq_up| |/sq_left| (yv_left);
  (* 右移电磁阀输出（须在上限位 SQ1 联锁下运行） *)
  |running| EQ(IN1 := step, IN2 := 4, OUT) |sq_up| |/sq_right| (yv_right);
  (* 气动夹爪夹紧阀（步 2..5 保持夹持） *)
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
  step_id   : INT;
  next_step : INT;
  t_mix     : TON;
  t_drain   : TON;
  t_pause   : TON;
  running   : BOOL;
  inited    : BOOL;
END_VAR
LADDER
  (* 首次扫描自动初始化进入步 1 *)
  |/inited| MOVE(IN := 1, OUT => step_id) (S running) (S inited);
  (* 混料系统启停与复位自锁 *)
  [|btn_start|, |btn_reset|, |running|] |/btn_stop| (running);
  (* 若步号为 0 则恢复至步 1 *)
  |running| EQ(IN1 := step_id, IN2 := 0, OUT) MOVE(IN := 1, OUT => step_id);
  (* 同步目标步号 *)
  MOVE(IN := step_id, OUT => next_step);
  (* 搅拌 1.8s、排空延时 0.7s、间隔 0.4s 定时器 *)
  |running| EQ(IN1 := step_id, IN2 := 4, OUT) t_mix(IN, PT := T#1800ms);
  |running| EQ(IN1 := step_id, IN2 := 5, OUT) |/sq_lvl_low| t_drain(IN, PT := T#700ms);
  |running| EQ(IN1 := step_id, IN2 := 6, OUT) t_pause(IN, PT := T#400ms);
  (* 步 1→2：注入 A 液达低液位 SL1 *)
  |running| EQ(IN1 := step_id, IN2 := 1, OUT) |sq_lvl_low| MOVE(IN := 2, OUT => next_step);
  (* 步 2→3：注入 B 液达中液位 SL2 *)
  |running| EQ(IN1 := step_id, IN2 := 2, OUT) |sq_lvl_mid| MOVE(IN := 3, OUT => next_step);
  (* 步 3→4：注入 C 液达高液位 SL3 *)
  |running| EQ(IN1 := step_id, IN2 := 3, OUT) |sq_lvl_high| MOVE(IN := 4, OUT => next_step);
  (* 步 4→5：搅拌定时结束转入排料 *)
  |running| EQ(IN1 := step_id, IN2 := 4, OUT) |t_mix.Q| MOVE(IN := 5, OUT => next_step);
  (* 步 5→6：排空延时结束转入间歇 *)
  |running| EQ(IN1 := step_id, IN2 := 5, OUT) |t_drain.Q| MOVE(IN := 6, OUT => next_step);
  (* 步 6→1：批次间歇结束进入下一循环 *)
  |running| EQ(IN1 := step_id, IN2 := 6, OUT) |t_pause.Q| MOVE(IN := 1, OUT => next_step);
  (* 更新工艺步号 *)
  MOVE(IN := next_step, OUT => step_id);
  (* A/B/C 液进料电磁阀输出 *)
  |running| EQ(IN1 := step_id, IN2 := 1, OUT) |/sq_lvl_low| (yv_liquid_a);
  |running| EQ(IN1 := step_id, IN2 := 2, OUT) |/sq_lvl_mid| (yv_liquid_b);
  |running| EQ(IN1 := step_id, IN2 := 3, OUT) |/sq_lvl_high| (yv_liquid_c);
  (* 搅拌电机输出（含低液位防干转联锁） *)
  |running| EQ(IN1 := step_id, IN2 := 4, OUT) |sq_lvl_low| (km_mixer);
  (* 成品排放电磁阀输出 *)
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
  hmi_cmd_fwd       : INT;
  hmi_cmd_rev       : INT;
  hmi_cmd_stop      : INT;
  hmi_target_freq10 : INT;
END_VAR
VAR_OUTPUT
  vfd_stf      : BOOL;
  vfd_str      : BOOL;
  lamp_run     : BOOL;
  ao_freq_ref  : INT;
  hmi_fb_dir   : INT;
  hmi_fb_alarm : INT;
END_VAR
VAR
  fault_active : BOOL;
  auto_idle    : BOOL;
  latched_dir  : INT;
  clamped_f10  : INT;
  t_demo       : TON;
  demo_stage   : INT;
  d_f10        : DINT;
  d_prod       : DINT;
  d_quot       : DINT;
END_VAR
LADDER
  (* 急停或变频器故障综合检测 *)
  [|btn_estop|, |vfd_fault_in|] (fault_active);
  (* 故障时强制停机并反馈报警码 1 *)
  |fault_active| MOVE(IN := 0, OUT => latched_dir) MOVE(IN := 1, OUT => hmi_fb_alarm);
  (* 无故障时清除 HMI 报警码 *)
  |/fault_active| MOVE(IN := 0, OUT => hmi_fb_alarm);
  (* 触摸屏停机 / 正转 / 反转指令译码与互锁 *)
  |/fault_active| NE(IN1 := hmi_cmd_stop, IN2 := 0, OUT) MOVE(IN := 0, OUT => latched_dir);
  |/fault_active| EQ(IN1 := hmi_cmd_stop, IN2 := 0, OUT) NE(IN1 := hmi_cmd_fwd, IN2 := 0, OUT) EQ(IN1 := hmi_cmd_rev, IN2 := 0, OUT) MOVE(IN := 1, OUT => latched_dir);
  |/fault_active| EQ(IN1 := hmi_cmd_stop, IN2 := 0, OUT) NE(IN1 := hmi_cmd_rev, IN2 := 0, OUT) EQ(IN1 := hmi_cmd_fwd, IN2 := 0, OUT) MOVE(IN := -1, OUT => latched_dir);
  (* 无 HMI 按钮干预时启用正反转自动示范节拍 *)
  |/fault_active| EQ(IN1 := hmi_cmd_stop, IN2 := 0, OUT) EQ(IN1 := hmi_cmd_fwd, IN2 := 0, OUT) EQ(IN1 := hmi_cmd_rev, IN2 := 0, OUT) (auto_idle);
  |auto_idle| |/t_demo.Q| t_demo(IN, PT := T#1200ms);
  |auto_idle| |t_demo.Q| ADD(IN1 := demo_stage, IN2 := 1, OUT => demo_stage);
  |auto_idle| GT(IN1 := demo_stage, IN2 := 3, OUT) MOVE(IN := 0, OUT => demo_stage);
  |auto_idle| EQ(IN1 := demo_stage, IN2 := 0, OUT) MOVE(IN := 1, OUT => latched_dir);
  |auto_idle| [EQ(IN1 := demo_stage, IN2 := 1, OUT), EQ(IN1 := demo_stage, IN2 := 3, OUT)] MOVE(IN := 0, OUT => latched_dir);
  |auto_idle| EQ(IN1 := demo_stage, IN2 := 2, OUT) MOVE(IN := -1, OUT => latched_dir);
  (* 目标频率限幅（默认 35.0 Hz，上限 50.0 Hz） *)
  MOVE(IN := hmi_target_freq10, OUT => clamped_f10);
  LE(IN1 := clamped_f10, IN2 := 0, OUT) MOVE(IN := 350, OUT => clamped_f10);
  GT(IN1 := clamped_f10, IN2 := 500, OUT) MOVE(IN := 500, OUT => clamped_f10);
  (* 变频器正转 STF / 反转 STR 与运行灯输出 *)
  EQ(IN1 := latched_dir, IN2 := 1, OUT) (vfd_stf);
  EQ(IN1 := latched_dir, IN2 := -1, OUT) (vfd_str);
  [|vfd_stf|, |vfd_str|] (lamp_run);
  MOVE(IN := latched_dir, OUT => hmi_fb_dir);
  (* 模拟量 0..500 (0.1Hz) 线性换算至 0..27648 *)
  |lamp_run| INT_TO_DINT(IN := clamped_f10, OUT => d_f10) MUL(IN1 := d_f10, IN2 := DINT#27648, OUT => d_prod) DIV(IN1 := d_prod, IN2 := DINT#500, OUT => d_quot) DINT_TO_INT(IN := d_quot, OUT => ao_freq_ref);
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
  hmi_step_sel  : INT;
  hmi_auto_demo : INT;
END_VAR
VAR_OUTPUT
  vfd_stf         : BOOL;
  vfd_rh          : BOOL;
  vfd_rm          : BOOL;
  vfd_rl          : BOOL;
  lamp_run        : BOOL;
  hmi_active_step : INT;
END_VAR
VAR
  fault_active : BOOL;
  manual_valid : BOOL;
  auto_en      : BOOL;
  eff_step     : INT;
  demo_idx     : INT;
  t_step       : TON;
END_VAR
LADDER
  (* 急停或变频器故障汇总 *)
  [|btn_estop|, |vfd_fault_in|] (fault_active);
  (* HMI 手动 1..7 档速有效判别 *)
  |/fault_active| GT(IN1 := hmi_step_sel, IN2 := 0, OUT) LE(IN1 := hmi_step_sel, IN2 := 7, OUT) (manual_valid);
  (* 自动阶梯多段速示范使能 *)
  |/fault_active| |/manual_valid| NE(IN1 := hmi_auto_demo, IN2 := 0, OUT) (auto_en);
  (* 自动示范 0.7s 换挡定时器 *)
  |auto_en| |/t_step.Q| t_step(IN, PT := T#700ms);
  |auto_en| |t_step.Q| ADD(IN1 := demo_idx, IN2 := 1, OUT => demo_idx);
  |auto_en| GT(IN1 := demo_idx, IN2 := 4, OUT) MOVE(IN := 0, OUT => demo_idx);
  (* 默认清零或故障清零 *)
  [|fault_active|, |/manual_valid| |/auto_en|] MOVE(IN := 0, OUT => eff_step);
  (* HMI 手动目标档位直通 *)
  |manual_valid| MOVE(IN := hmi_step_sel, OUT => eff_step);
  (* 自动阶梯循环：1→3→5→7→0 档 *)
  |auto_en| EQ(IN1 := demo_idx, IN2 := 0, OUT) MOVE(IN := 1, OUT => eff_step);
  |auto_en| EQ(IN1 := demo_idx, IN2 := 1, OUT) MOVE(IN := 3, OUT => eff_step);
  |auto_en| EQ(IN1 := demo_idx, IN2 := 2, OUT) MOVE(IN := 5, OUT => eff_step);
  |auto_en| EQ(IN1 := demo_idx, IN2 := 3, OUT) MOVE(IN := 7, OUT => eff_step);
  |auto_en| EQ(IN1 := demo_idx, IN2 := 4, OUT) MOVE(IN := 0, OUT => eff_step);
  (* 回传当前档位并驱动 STF 与运行灯 *)
  MOVE(IN := eff_step, OUT => hmi_active_step);
  GT(IN1 := eff_step, IN2 := 0, OUT) (vfd_stf) (lamp_run);
  (* 3 位二进制多段速编码输出：RL(bit0) / RM(bit1) / RH(bit2) *)
  [EQ(IN1 := eff_step, IN2 := 1, OUT), EQ(IN1 := eff_step, IN2 := 3, OUT), EQ(IN1 := eff_step, IN2 := 5, OUT), EQ(IN1 := eff_step, IN2 := 7, OUT)] (vfd_rl);
  [EQ(IN1 := eff_step, IN2 := 2, OUT), EQ(IN1 := eff_step, IN2 := 3, OUT), EQ(IN1 := eff_step, IN2 := 6, OUT), EQ(IN1 := eff_step, IN2 := 7, OUT)] (vfd_rm);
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
  running     : BOOL;
  beat        : INT;
  t_beat      : TON;
  tick_q      : BOOL;
  m_strobe    : BOOL;
  m_chase     : BOOL;
  m_flow      : BOOL;
  strobe_odd  : BOOL;
  strobe_even : BOOL;
END_VAR
LADDER
  (* 舞台灯光总启停自锁 *)
  [|btn_start|, |running|] |/btn_stop| (running);
  (* 停机时节拍计数清零 *)
  |btn_stop| MOVE(IN := 0, OUT => beat);
  (* 0.22s 灯光节拍定时脉冲 *)
  |running| |/tick_q| t_beat(IN, PT := T#220ms) (tick_q);
  |tick_q| ADD(IN1 := beat, IN2 := 1, OUT => beat);
  |running| GT(IN1 := beat, IN2 := 7, OUT) MOVE(IN := 0, OUT => beat);
  (* 三种灯光演艺模式互斥选择 *)
  |running| |sel_mode_strobe| (m_strobe);
  |running| |/sel_mode_strobe| |sel_mode_chase| (m_chase);
  |running| |/sel_mode_strobe| |/sel_mode_chase| (m_flow);
  (* 频闪模式奇偶拍交替 *)
  |m_strobe| [EQ(IN1 := beat, IN2 := 0, OUT), EQ(IN1 := beat, IN2 := 2, OUT), EQ(IN1 := beat, IN2 := 4, OUT), EQ(IN1 := beat, IN2 := 6, OUT)] (strobe_odd);
  |m_strobe| |/strobe_odd| (strobe_even);
  (* 1#~8# 彩色射灯综合译码输出 *)
  [|strobe_odd|, |m_chase| EQ(IN1 := beat, IN2 := 0, OUT), |m_chase| EQ(IN1 := beat, IN2 := 4, OUT), |m_flow| EQ(IN1 := beat, IN2 := 0, OUT), |m_flow| EQ(IN1 := beat, IN2 := 7, OUT)] (spot_1);
  [|strobe_even|, |m_chase| EQ(IN1 := beat, IN2 := 1, OUT), |m_chase| EQ(IN1 := beat, IN2 := 5, OUT), |m_flow| EQ(IN1 := beat, IN2 := 0, OUT), |m_flow| EQ(IN1 := beat, IN2 := 1, OUT)] (spot_2);
  [|strobe_odd|, |m_chase| EQ(IN1 := beat, IN2 := 2, OUT), |m_chase| EQ(IN1 := beat, IN2 := 6, OUT), |m_flow| EQ(IN1 := beat, IN2 := 1, OUT), |m_flow| EQ(IN1 := beat, IN2 := 2, OUT)] (spot_3);
  [|strobe_even|, |m_chase| EQ(IN1 := beat, IN2 := 3, OUT), |m_chase| EQ(IN1 := beat, IN2 := 7, OUT), |m_flow| EQ(IN1 := beat, IN2 := 2, OUT), |m_flow| EQ(IN1 := beat, IN2 := 3, OUT)] (spot_4);
  [|strobe_odd|, |m_chase| EQ(IN1 := beat, IN2 := 3, OUT), |m_chase| EQ(IN1 := beat, IN2 := 7, OUT), |m_flow| EQ(IN1 := beat, IN2 := 3, OUT), |m_flow| EQ(IN1 := beat, IN2 := 4, OUT)] (spot_5);
  [|strobe_even|, |m_chase| EQ(IN1 := beat, IN2 := 2, OUT), |m_chase| EQ(IN1 := beat, IN2 := 6, OUT), |m_flow| EQ(IN1 := beat, IN2 := 4, OUT), |m_flow| EQ(IN1 := beat, IN2 := 5, OUT)] (spot_6);
  [|strobe_odd|, |m_chase| EQ(IN1 := beat, IN2 := 1, OUT), |m_chase| EQ(IN1 := beat, IN2 := 5, OUT), |m_flow| EQ(IN1 := beat, IN2 := 5, OUT), |m_flow| EQ(IN1 := beat, IN2 := 6, OUT)] (spot_7);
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
  running : BOOL;
  inited  : BOOL;
  stage   : INT;
  t_beat  : TON;
  m_crown : BOOL;
  m_audio : BOOL;
  m_auto  : BOOL;
END_VAR
LADDER
  (* 首次扫描初始化运行 *)
  |/inited| MOVE(IN := 0, OUT => stage) (S running) (S inited);
  (* 喷泉启停自锁与欠水位防干转联锁 *)
  [|btn_start|, |running|] |/btn_stop| |/sq_pool_low| (running);
  (* 0.9s 交响水型节拍定时与 0..3 循环 *)
  |running| |/t_beat.Q| t_beat(IN, PT := T#900ms);
  |running| |t_beat.Q| ADD(IN1 := stage, IN2 := 1, OUT => stage);
  |running| GT(IN1 := stage, IN2 := 3, OUT) MOVE(IN := 0, OUT => stage);
  (* 三种喷泉演出模式选择 *)
  |running| |sel_mode_a| |/sel_mode_b| (m_crown);
  |running| |sel_mode_b| |/sel_mode_a| (m_audio);
  |running| |/m_crown| |/m_audio| (m_auto);
  (* 主水泵与音频强拍追光灯 *)
  |running| (km_pump_main);
  |running| GT(IN1 := ai_audio_env, IN2 := 12000, OUT) (hl_beat_accent);
  (* 中心主喷嘴电磁阀 YV1 *)
  [|m_crown|, |m_audio|, |m_auto| NE(IN1 := stage, IN2 := 2, OUT)] (yv_jet_center);
  (* 内环喷嘴电磁阀 YV2 *)
  [|m_audio| GT(IN1 := ai_audio_env, IN2 := 6500, OUT), |m_auto| NE(IN1 := stage, IN2 := 0, OUT)] (yv_jet_inner);
  (* 中环喷嘴电磁阀 YV3 *)
  [|m_audio| GT(IN1 := ai_audio_env, IN2 := 13000, OUT), |m_auto| GE(IN1 := stage, IN2 := 2, OUT)] (yv_jet_mid);
  (* 外环花篮喷嘴阀 YV4 *)
  [|m_crown|, |m_audio| GT(IN1 := ai_audio_env, IN2 := 19000, OUT), |m_auto| GE(IN1 := stage, IN2 := 2, OUT)] (yv_jet_outer);
  (* 水下三色射灯 RGB 联动输出 *)
  [|m_audio| |yv_jet_outer|, |m_auto| GE(IN1 := stage, IN2 := 2, OUT)] (hl_rgb_r);
  [|m_crown| |hl_beat_accent|, |m_audio| |yv_jet_mid|, |m_auto| EQ(IN1 := stage, IN2 := 1, OUT), |m_auto| EQ(IN1 := stage, IN2 := 3, OUT)] (hl_rgb_g);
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
  running     : BOOL;
  active_code : INT;
  scan_pulse  : BOOL;
END_VAR
LADDER
  (* 分拣线启停自锁 *)
  [|btn_start|, |running|] |/btn_stop| (running);
  (* 停机时清空当前包裹格口编码 *)
  |btn_stop| MOVE(IN := 0, OUT => active_code);
  (* 扫码门架光电上升沿采样触发 *)
  |P sq_scan_gate| (scan_pulse);
  (* 二进制邮编 B0/B1 译码并锁存格口号 1..3 *)
  |scan_pulse| |code_bit_0| |/code_bit_1| MOVE(IN := 1, OUT => active_code);
  |scan_pulse| |/code_bit_0| |code_bit_1| MOVE(IN := 2, OUT => active_code);
  |scan_pulse| |code_bit_0| |code_bit_1| MOVE(IN := 3, OUT => active_code);
  (* 主分拣皮带与运行灯 *)
  |running| (km_main_belt) (lamp_sorting);
  (* 1#~3# 格口光电到位且编码匹配时斜推分流 *)
  |running| |sq_chute_1| EQ(IN1 := active_code, IN2 := 1, OUT) (yv_push_1);
  |running| |sq_chute_2| EQ(IN1 := active_code, IN2 := 2, OUT) (yv_push_2);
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
  hmi_target_temp10  : INT;
  hmi_auto_run       : INT;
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
  stage       : INT;
  next_stage  : INT;
  running     : BOOL;
  inited      : BOOL;
  overpress   : BOOL;
  heat_enable : BOOL;
  temp10      : INT;
  target10    : INT;
  hold_thr    : INT;
  err10       : INT;
  pwr_pct     : INT;
  d_tmp       : DINT;
  d_prod      : DINT;
  d_quot      : DINT;
  t_feed      : TON;
  t_hold      : TON;
  t_discharge : TON;
END_VAR
LADDER
  (* 首次扫描自动进入投料步 1 *)
  |/inited| MOVE(IN := 1, OUT => stage) (S running) (S inited);
  (* 批次启停与 HMI 自动使能 *)
  [|btn_start|, NE(IN1 := hmi_auto_run, IN2 := 0, OUT), |running|] |/btn_stop| (running);
  (* 釜内温度模拟量 0..27648 换算至 0..2000 (0.1℃) *)
  INT_TO_DINT(IN := ai_temp, OUT => d_tmp) MUL(IN1 := d_tmp, IN2 := DINT#2000, OUT => d_prod) DIV(IN1 := d_prod, IN2 := DINT#27648, OUT => d_quot) DINT_TO_INT(IN := d_quot, OUT => temp10);
  (* 目标温度限幅（50.0~130.0℃，默认 85.0℃） *)
  MOVE(IN := hmi_target_temp10, OUT => target10);
  LT(IN1 := target10, IN2 := 500, OUT) MOVE(IN := 850, OUT => target10);
  GT(IN1 := target10, IN2 := 1300, OUT) MOVE(IN := 1300, OUT => target10);
  SUB(IN1 := target10, IN2 := 20, OUT => hold_thr);
  SUB(IN1 := target10, IN2 := temp10, OUT => err10);
  (* 超压保护判别 *)
  [|sq_overpressure_sw|, GT(IN1 := ai_pressure, IN2 := 19500, OUT)] (overpress);
  (* 同步目标工艺步号 *)
  MOVE(IN := stage, OUT => next_stage);
  (* 投料 0.9s、恒温保温 1.4s、排料 0.6s 定时器 *)
  |running| EQ(IN1 := stage, IN2 := 1, OUT) |sq_lvl_min| t_feed(IN, PT := T#900ms);
  |running| EQ(IN1 := stage, IN2 := 2, OUT) GE(IN1 := temp10, IN2 := hold_thr, OUT) t_hold(IN, PT := T#1400ms);
  |running| EQ(IN1 := stage, IN2 := 4, OUT) |/sq_lvl_min| t_discharge(IN, PT := T#600ms);
  (* 工艺步序推进 1→2→3→4→1 *)
  |running| |/overpress| EQ(IN1 := stage, IN2 := 1, OUT) |t_feed.Q| MOVE(IN := 2, OUT => next_stage);
  |running| |/overpress| EQ(IN1 := stage, IN2 := 2, OUT) |t_hold.Q| MOVE(IN := 3, OUT => next_stage);
  |running| |/overpress| EQ(IN1 := stage, IN2 := 3, OUT) LE(IN1 := temp10, IN2 := 520, OUT) MOVE(IN := 4, OUT => next_stage);
  |running| |/overpress| EQ(IN1 := stage, IN2 := 4, OUT) |t_discharge.Q| MOVE(IN := 1, OUT => next_stage);
  MOVE(IN := next_stage, OUT => stage);
  (* 进料、搅拌、冷却、泄压与出料输出 *)
  |running| |/overpress| EQ(IN1 := stage, IN2 := 1, OUT) (yv_feed);
  |running| |/overpress| [EQ(IN1 := stage, IN2 := 2, OUT), EQ(IN1 := stage, IN2 := 3, OUT)] |sq_lvl_min| (km_agitator);
  [|overpress|, |running| EQ(IN1 := stage, IN2 := 3, OUT), |running| EQ(IN1 := stage, IN2 := 2, OUT) |sq_lvl_min| LT(IN1 := err10, IN2 := -40, OUT)] (yv_cooling);
  |overpress| (yv_relief);
  |running| |/overpress| EQ(IN1 := stage, IN2 := 4, OUT) (yv_discharge);
  (* 比例电加热功率计算与防干烧硬联锁 *)
  |running| |/overpress| EQ(IN1 := stage, IN2 := 2, OUT) |sq_lvl_min| GT(IN1 := err10, IN2 := 0, OUT) (heat_enable);
  |heat_enable| MUL(IN1 := err10, IN2 := 4, OUT => pwr_pct);
  |heat_enable| GT(IN1 := pwr_pct, IN2 := 100, OUT) MOVE(IN := 100, OUT => pwr_pct);
  |heat_enable| LT(IN1 := pwr_pct, IN2 := 20, OUT) MOVE(IN := 20, OUT => pwr_pct);
  |heat_enable| INT_TO_DINT(IN := pwr_pct, OUT => d_tmp) MUL(IN1 := d_tmp, IN2 := DINT#27648, OUT => d_prod) DIV(IN1 := d_prod, IN2 := DINT#100, OUT => d_quot) DINT_TO_INT(IN := d_quot, OUT => ao_heater_power);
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
  hmi_target_kpa : INT;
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
  running     : BOOL;
  inited      : BOOL;
  fault_trip  : BOOL;
  vfd_active  : BOOL;
  mode_state  : INT;
  next_mode   : INT;
  pres_kpa    : INT;
  sp_kpa      : INT;
  sp_low      : INT;
  sp_high     : INT;
  err_kpa     : INT;
  freq10      : INT;
  d_tmp       : DINT;
  d_prod      : DINT;
  d_quot      : DINT;
  t_add       : TON;
  t_shed      : TON;
  t_dead_up   : TON;
  t_dead_dn   : TON;
END_VAR
LADDER
  (* 首次扫描初始化为 1# 单泵变频模式 *)
  |/inited| MOVE(IN := 1, OUT => mode_state) MOVE(IN := 320, OUT => freq10) (S running) (S inited);
  (* 缺水与热继电器保护故障汇总 *)
  [|sq_tank_low|, |fr_p1_trip|, |fr_p2_trip|] (fault_trip) (hl_alarm);
  (* 供水系统启停自锁 *)
  [|btn_start|, |running|] |/btn_stop| |/fault_trip| (running);
  (* 母管压力 0..27648 换算至 0..1000 kPa *)
  INT_TO_DINT(IN := ai_pressure, OUT => d_tmp) MUL(IN1 := d_tmp, IN2 := DINT#1000, OUT => d_prod) DIV(IN1 := d_prod, IN2 := DINT#27648, OUT => d_quot) DINT_TO_INT(IN := d_quot, OUT => pres_kpa);
  (* 目标水压限幅（200..750 kPa，默认 450 kPa） *)
  MOVE(IN := hmi_target_kpa, OUT => sp_kpa);
  LT(IN1 := sp_kpa, IN2 := 200, OUT) MOVE(IN := 450, OUT => sp_kpa);
  GT(IN1 := sp_kpa, IN2 := 750, OUT) MOVE(IN := 750, OUT => sp_kpa);
  SUB(IN1 := sp_kpa, IN2 := pres_kpa, OUT => err_kpa);
  SUB(IN1 := sp_kpa, IN2 := 25, OUT => sp_low);
  ADD(IN1 := sp_kpa, IN2 := 15, OUT => sp_high);
  (* 比例积分增量频率调节 *)
  |running| GT(IN1 := err_kpa, IN2 := 12, OUT) ADD(IN1 := freq10, IN2 := 14, OUT => freq10);
  |running| GT(IN1 := err_kpa, IN2 := 4, OUT) LE(IN1 := err_kpa, IN2 := 12, OUT) ADD(IN1 := freq10, IN2 := 5, OUT => freq10);
  |running| LT(IN1 := err_kpa, IN2 := -12, OUT) SUB(IN1 := freq10, IN2 := 14, OUT => freq10);
  |running| LT(IN1 := err_kpa, IN2 := -4, OUT) GE(IN1 := err_kpa, IN2 := -12, OUT) SUB(IN1 := freq10, IN2 := 5, OUT => freq10);
  |running| LT(IN1 := freq10, IN2 := 150, OUT) MOVE(IN := 150, OUT => freq10);
  |running| GT(IN1 := freq10, IN2 := 500, OUT) MOVE(IN := 500, OUT => freq10);
  (* 增泵、减泵与接触器切换死区定时器 *)
  |running| EQ(IN1 := mode_state, IN2 := 1, OUT) GE(IN1 := freq10, IN2 := 485, OUT) LT(IN1 := pres_kpa, IN2 := sp_low, OUT) t_add(IN, PT := T#700ms);
  |running| EQ(IN1 := mode_state, IN2 := 2, OUT) t_dead_up(IN, PT := T#250ms);
  |running| EQ(IN1 := mode_state, IN2 := 3, OUT) LE(IN1 := freq10, IN2 := 180, OUT) GT(IN1 := pres_kpa, IN2 := sp_high, OUT) t_shed(IN, PT := T#700ms);
  |running| EQ(IN1 := mode_state, IN2 := 4, OUT) t_dead_dn(IN, PT := T#250ms);
  (* 工变频泵组安全状态切换 *)
  MOVE(IN := mode_state, OUT => next_mode);
  |running| EQ(IN1 := mode_state, IN2 := 1, OUT) |t_add.Q| MOVE(IN := 2, OUT => next_mode);
  |running| EQ(IN1 := mode_state, IN2 := 2, OUT) |t_dead_up.Q| MOVE(IN := 3, OUT => next_mode) MOVE(IN := 320, OUT => freq10);
  |running| EQ(IN1 := mode_state, IN2 := 3, OUT) |t_shed.Q| MOVE(IN := 4, OUT => next_mode);
  |running| EQ(IN1 := mode_state, IN2 := 4, OUT) |t_dead_dn.Q| MOVE(IN := 1, OUT => next_mode) MOVE(IN := 340, OUT => freq10);
  MOVE(IN := next_mode, OUT => mode_state);
  (* 水泵接触器互锁输出与恒压达标灯 *)
  |running| EQ(IN1 := mode_state, IN2 := 1, OUT) (km_p1_vfd);
  |running| EQ(IN1 := mode_state, IN2 := 3, OUT) (km_p1_line) (km_p2_vfd);
  |running| GE(IN1 := err_kpa, IN2 := -45, OUT) LE(IN1 := err_kpa, IN2 := 45, OUT) (hl_const_ok);
  (* 变频器频率给定 AO 线性换算 *)
  [|km_p1_vfd|, |km_p2_vfd|] (vfd_active);
  |vfd_active| INT_TO_DINT(IN := freq10, OUT => d_tmp) MUL(IN1 := d_tmp, IN2 := DINT#27648, OUT => d_prod) DIV(IN1 := d_prod, IN2 := DINT#500, OUT => d_quot) DINT_TO_INT(IN := d_quot, OUT => ao_vfd_freq);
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
  stage      : INT;
  next_stage : INT;
  pass_count : INT;
  t_demag    : TON;
  t_pause    : TON;
  inited     : BOOL;
END_VAR
LADDER
  (* 首次扫描进入电磁吸盘充磁步 1 *)
  |/inited| MOVE(IN := 1, OUT => stage) MOVE(IN := 0, OUT => pass_count) (S inited);
  (* 急停或砂轮停止立即清零停机 *)
  [|btn_estop|, |btn_wheel_stop|] MOVE(IN := 0, OUT => stage) MOVE(IN := 0, OUT => pass_count);
  (* 手动启动进入充磁步 1 *)
  |/btn_estop| |/btn_wheel_stop| EQ(IN1 := stage, IN2 := 0, OUT) [|btn_chuck_mag|, |btn_wheel_start|, |btn_table_start|] MOVE(IN := 1, OUT => stage) MOVE(IN := 0, OUT => pass_count);
  (* 砂轮停转后允许手动退磁 *)
  |/btn_estop| |/btn_wheel_stop| |btn_chuck_demag| |/km_wheel_motor| MOVE(IN := 5, OUT => stage);
  (* 同步本周期目标步号 *)
  MOVE(IN := stage, OUT => next_stage);
  (* 退磁脉冲与循环间歇定时器 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 5, OUT) t_demag(IN, PT := T#400ms);
  |/btn_estop| EQ(IN1 := stage, IN2 := 6, OUT) t_pause(IN, PT := T#400ms);
  (* 步 1→2：欠流继电器 KA 吸合确认吸紧后开始右行磨削 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 1, OUT) |ka_chuck_curr_ok| MOVE(IN := 2, OUT => next_stage) MOVE(IN := 0, OUT => pass_count);
  (* 步 2→3：工作台到达右换向开关 SQ2 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 2, OUT) |ka_chuck_curr_ok| |sq_table_right| MOVE(IN := 3, OUT => next_stage);
  (* 步 3：工作台到达左换向开关 SQ1，往复次数加 1 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 3, OUT) |ka_chuck_curr_ok| |sq_table_left| ADD(IN1 := pass_count, IN2 := 1, OUT => pass_count);
  (* 往复未满 2 次继续右行，满 2 次转退磁准备 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 3, OUT) |ka_chuck_curr_ok| |sq_table_left| LT(IN1 := pass_count, IN2 := 2, OUT) MOVE(IN := 2, OUT => next_stage);
  |/btn_estop| EQ(IN1 := stage, IN2 := 3, OUT) |ka_chuck_curr_ok| |sq_table_left| GE(IN1 := pass_count, IN2 := 2, OUT) MOVE(IN := 4, OUT => next_stage);
  (* 步 4→5→6→1：先停砂轮充磁再脉冲退磁 *)
  |/btn_estop| EQ(IN1 := stage, IN2 := 4, OUT) MOVE(IN := 5, OUT => next_stage);
  |/btn_estop| EQ(IN1 := stage, IN2 := 5, OUT) |t_demag.Q| MOVE(IN := 6, OUT => next_stage);
  |/btn_estop| EQ(IN1 := stage, IN2 := 6, OUT) |t_pause.Q| MOVE(IN := 1, OUT => next_stage) MOVE(IN := 0, OUT => pass_count);
  (* 更新步号 *)
  MOVE(IN := next_stage, OUT => stage);
  (* 电磁吸盘充磁与退磁接触器互锁输出 *)
  |/btn_estop| GE(IN1 := stage, IN2 := 1, OUT) LE(IN1 := stage, IN2 := 3, OUT) (km_chuck_mag);
  |/btn_estop| EQ(IN1 := stage, IN2 := 5, OUT) (km_chuck_demag);
  (* 砂轮主轴与冷却泵（须欠流继电器 KA 硬联锁） *)
  |/btn_estop| |ka_chuck_curr_ok| [EQ(IN1 := stage, IN2 := 2, OUT), EQ(IN1 := stage, IN2 := 3, OUT)] (km_wheel_motor) (km_coolant);
  (* 液压工作台右行与左行电磁阀（欠流硬联锁） *)
  |/btn_estop| |ka_chuck_curr_ok| EQ(IN1 := stage, IN2 := 2, OUT) (yv_table_right);
  |/btn_estop| |ka_chuck_curr_ok| EQ(IN1 := stage, IN2 := 3, OUT) (yv_table_left);
  (* 吸盘吸紧安全指示灯 *)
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
  running   : BOOL;
  step      : INT;
  next_step : INT;
  t_dip_1   : TON;
  t_dip_2   : TON;
  t_dip_3   : TON;
END_VAR
LADDER
  (* 电镀行车启停自锁与急停切断 *)
  [|btn_start|, |running|] |/btn_stop| |/btn_estop| (running);
  (* 同步步号 *)
  MOVE(IN := step, OUT => next_step);
  (* 1# 除油、2# 水洗、3# 电镀槽浸液定时器 *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) t_dip_1(IN, PT := T#400ms);
  |running| EQ(IN1 := step, IN2 := 6, OUT) t_dip_2(IN, PT := T#400ms);
  |running| EQ(IN1 := step, IN2 := 10, OUT) t_dip_3(IN, PT := T#500ms);
  (* 1# 除油槽工艺工步 0→1→2→3→4 *)
  |running| EQ(IN1 := step, IN2 := 0, OUT) |sq_up| |sq_tank_1| MOVE(IN := 1, OUT => next_step);
  |running| EQ(IN1 := step, IN2 := 1, OUT) |sq_down| MOVE(IN := 2, OUT => next_step);
  |running| EQ(IN1 := step, IN2 := 2, OUT) |t_dip_1.Q| MOVE(IN := 3, OUT => next_step);
  |running| EQ(IN1 := step, IN2 := 3, OUT) |sq_up| MOVE(IN := 4, OUT => next_step);
  (* 2# 水洗槽工艺工步 4→5→6→7→8 *)
  |running| EQ(IN1 := step, IN2 := 4, OUT) |sq_up| |sq_tank_2| MOVE(IN := 5, OUT => next_step);
  |running| EQ(IN1 := step, IN2 := 5, OUT) |sq_down| MOVE(IN := 6, OUT => next_step);
  |running| EQ(IN1 := step, IN2 := 6, OUT) |t_dip_2.Q| MOVE(IN := 7, OUT => next_step);
  |running| EQ(IN1 := step, IN2 := 7, OUT) |sq_up| MOVE(IN := 8, OUT => next_step);
  (* 3# 电镀槽工艺工步 8→9→10→11→12→0 *)
  |running| EQ(IN1 := step, IN2 := 8, OUT) |sq_up| |sq_tank_3| MOVE(IN := 9, OUT => next_step);
  |running| EQ(IN1 := step, IN2 := 9, OUT) |sq_down| MOVE(IN := 10, OUT => next_step);
  |running| EQ(IN1 := step, IN2 := 10, OUT) |t_dip_3.Q| MOVE(IN := 11, OUT => next_step);
  |running| EQ(IN1 := step, IN2 := 11, OUT) |sq_up| MOVE(IN := 12, OUT => next_step);
  |running| EQ(IN1 := step, IN2 := 12, OUT) |sq_up| |sq_home| MOVE(IN := 0, OUT => next_step);
  (* 更新步号 *)
  MOVE(IN := next_step, OUT => step);
  (* 行车右行接触器 KM1（高位联锁） *)
  |running| |sq_up| [EQ(IN1 := step, IN2 := 0, OUT) |/sq_tank_1|, EQ(IN1 := step, IN2 := 4, OUT) |/sq_tank_2|, EQ(IN1 := step, IN2 := 8, OUT) |/sq_tank_3|] (km_right);
  (* 行车左行回原位 KM2（高位联锁） *)
  |running| |sq_up| EQ(IN1 := step, IN2 := 12, OUT) |/sq_home| (km_left);
  (* 吊钩下降接触器 KM3 *)
  |running| [EQ(IN1 := step, IN2 := 1, OUT), EQ(IN1 := step, IN2 := 5, OUT), EQ(IN1 := step, IN2 := 9, OUT)] |/sq_down| (km_down);
  (* 吊钩上升接触器 KM4 *)
  |running| [EQ(IN1 := step, IN2 := 0, OUT), EQ(IN1 := step, IN2 := 3, OUT), EQ(IN1 := step, IN2 := 7, OUT), EQ(IN1 := step, IN2 := 11, OUT)] |/sq_up| (km_up);
  (* 运行指示灯 *)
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
  running     : BOOL;
  cur_station : INT;
  tgt_station : INT;
  unloading   : BOOL;
  t_gate      : TON;
END_VAR
LADDER
  (* 小车调度系统启停自锁 *)
  [|btn_start|, |running|] |/btn_stop| (running);
  (* 停机时复位装卸仓门状态 *)
  |btn_stop| (R unloading);
  (* 检测当前工位行程开关 SQ1..SQ4 *)
  |sq_pos_1| MOVE(IN := 1, OUT => cur_station);
  |sq_pos_2| MOVE(IN := 2, OUT => cur_station);
  |sq_pos_3| MOVE(IN := 3, OUT => cur_station);
  |sq_pos_4| MOVE(IN := 4, OUT => cur_station);
  (* 非装卸期间响应 1#~4# 呼叫按钮锁存目标工位 *)
  |/unloading| |sb_call_4| MOVE(IN := 4, OUT => tgt_station);
  |/unloading| |sb_call_3| MOVE(IN := 3, OUT => tgt_station);
  |/unloading| |sb_call_2| MOVE(IN := 2, OUT => tgt_station);
  |/unloading| |sb_call_1| MOVE(IN := 1, OUT => tgt_station);
  (* 到达目标工位后进入装/卸料状态并开启 0.45s 仓门定时 *)
  |running| GT(IN1 := tgt_station, IN2 := 0, OUT) EQ(IN1 := cur_station, IN2 := tgt_station, OUT) (S unloading);
  |running| |unloading| t_gate(IN, PT := T#450ms);
  (* 装/卸料定时完成关闭仓门并清除目标站 *)
  |running| |t_gate.Q| MOVE(IN := 0, OUT => tgt_station) (R unloading);
  (* 比对站号驱动右行 KM1 与左行 KM2（含仓门关闭联锁） *)
  |running| GT(IN1 := tgt_station, IN2 := 0, OUT) |/unloading| LT(IN1 := cur_station, IN2 := tgt_station, OUT) (km_right);
  |running| GT(IN1 := tgt_station, IN2 := 0, OUT) |/unloading| GT(IN1 := cur_station, IN2 := tgt_station, OUT) (km_left);
  (* 1# 站装料仓门阀与 2#~4# 站卸料仓门阀 *)
  |running| |unloading| EQ(IN1 := cur_station, IN2 := 1, OUT) (yv_load_gate);
  |running| |unloading| NE(IN1 := cur_station, IN2 := 1, OUT) (yv_unload_gate);
  (* 行走灯与到位装卸灯输出 *)
  [|km_right|, |km_left|] (lamp_moving);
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
  cur_floor       : INT;
  target_floor    : INT;
  door_state      : INT;
  next_door_state : INT;
  demo_idx        : INT;
  call1           : BOOL;
  call2           : BOOL;
  call3           : BOOL;
  need_dispatch   : BOOL;
  pick_done       : BOOL;
  t_dwell         : TON;
  inited          : BOOL;
END_VAR
LADDER
  (* 首次扫描初始化轿厢位于 1F、首趟前往 2F *)
  |/inited| MOVE(IN := 1, OUT => cur_floor) MOVE(IN := 2, OUT => target_floor) MOVE(IN := 0, OUT => door_state) MOVE(IN := 0, OUT => demo_idx) (S call2) (S inited);
  (* 1F~3F 平层感应位置采样 *)
  |sq_floor_1| MOVE(IN := 1, OUT => cur_floor);
  |sq_floor_2| MOVE(IN := 2, OUT => cur_floor);
  |sq_floor_3| MOVE(IN := 3, OUT => cur_floor);
  (* 内选与厅外呼梯登记 *)
  [|btn_car_f1|, |btn_hall_1u|] (S call1);
  [|btn_car_f2|, |btn_hall_2u|, |btn_hall_2d|] (S call2);
  [|btn_car_f3|, |btn_hall_3d|] (S call3);
  (* 开门驻留 0.6s 定时器 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 2, OUT) t_dwell(IN, PT := T#600ms);
  (* 门机状态同步 *)
  MOVE(IN := door_state, OUT => next_door_state);
  (* 到达目标楼层清除对应呼梯并进入开门态 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) EQ(IN1 := target_floor, IN2 := cur_floor, OUT) EQ(IN1 := cur_floor, IN2 := 1, OUT) (R call1);
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) EQ(IN1 := target_floor, IN2 := cur_floor, OUT) EQ(IN1 := cur_floor, IN2 := 2, OUT) (R call2);
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) EQ(IN1 := target_floor, IN2 := cur_floor, OUT) EQ(IN1 := cur_floor, IN2 := 3, OUT) (R call3);
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) EQ(IN1 := target_floor, IN2 := cur_floor, OUT) MOVE(IN := 1, OUT => next_door_state);
  (* 未闭锁门时优先关门 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) NE(IN1 := target_floor, IN2 := cur_floor, OUT) |/sq_door_closed| MOVE(IN := 3, OUT => next_door_state);
  (* 门全开到位转入驻留态 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 1, OUT) |sq_door_open| MOVE(IN := 2, OUT => next_door_state);
  (* 驻留定时结束且光幕无遮挡转入关门态 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 2, OUT) |t_dwell.Q| |/sq_light_curtain| |/btn_door_open_cmd| MOVE(IN := 3, OUT => next_door_state);
  (* 关门期光幕防夹或手动开门立即重新开门 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 3, OUT) [|sq_light_curtain|, |btn_door_open_cmd|] MOVE(IN := 1, OUT => next_door_state);
  (* 关门锁闭到位触发下一目标楼层调度 *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 3, OUT) |/sq_light_curtain| |/btn_door_open_cmd| |sq_door_closed| (need_dispatch);
  |need_dispatch| MOVE(IN := 0, OUT => next_door_state) (R pick_done);
  |need_dispatch| |/pick_done| |call1| NE(IN1 := cur_floor, IN2 := 1, OUT) MOVE(IN := 1, OUT => target_floor) (S pick_done);
  |need_dispatch| |/pick_done| |call2| NE(IN1 := cur_floor, IN2 := 2, OUT) MOVE(IN := 2, OUT => target_floor) (S pick_done);
  |need_dispatch| |/pick_done| |call3| NE(IN1 := cur_floor, IN2 := 3, OUT) MOVE(IN := 3, OUT => target_floor) (S pick_done);
  (* 无待响应呼梯时按 1→2→3→1 示范巡检 *)
  |need_dispatch| |/pick_done| ADD(IN1 := demo_idx, IN2 := 1, OUT => demo_idx);
  |need_dispatch| |/pick_done| GT(IN1 := demo_idx, IN2 := 2, OUT) MOVE(IN := 0, OUT => demo_idx);
  |need_dispatch| |/pick_done| EQ(IN1 := demo_idx, IN2 := 0, OUT) MOVE(IN := 2, OUT => target_floor) (S call2);
  |need_dispatch| |/pick_done| EQ(IN1 := demo_idx, IN2 := 1, OUT) MOVE(IN := 3, OUT => target_floor) (S call3);
  |need_dispatch| |/pick_done| EQ(IN1 := demo_idx, IN2 := 2, OUT) MOVE(IN := 1, OUT => target_floor) (S call1);
  (* 更新门机状态 *)
  MOVE(IN := next_door_state, OUT => door_state);
  (* 曳引机上行 / 下行与松闸线圈（门锁闭硬联锁） *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) |sq_door_closed| GT(IN1 := target_floor, IN2 := cur_floor, OUT) (km_motor_up) (hl_dir_up);
  |/btn_estop| EQ(IN1 := door_state, IN2 := 0, OUT) |sq_door_closed| LT(IN1 := target_floor, IN2 := cur_floor, OUT) (km_motor_down) (hl_dir_down);
  [|km_motor_up|, |km_motor_down|] (km_brake_release);
  (* 门机开 / 关门驱动（含防夹光幕硬联锁） *)
  |/btn_estop| EQ(IN1 := door_state, IN2 := 1, OUT) (km_door_open);
  |/btn_estop| EQ(IN1 := door_state, IN2 := 3, OUT) |/sq_light_curtain| |/btn_door_open_cmd| (km_door_close);
  (* 楼层灯、呼梯灯与安全报警灯输出 *)
  EQ(IN1 := cur_floor, IN2 := 1, OUT) (hl_floor_1);
  EQ(IN1 := cur_floor, IN2 := 2, OUT) (hl_floor_2);
  EQ(IN1 := cur_floor, IN2 := 3, OUT) (hl_floor_3);
  |call1| (hl_call_1);
  |call2| (hl_call_2);
  |call3| (hl_call_3);
  |btn_estop| (hl_safety_alarm);
END_LADDER
END_PROGRAM
`.trim(),

  /* ------------------------------------------------------------------------ */
  /* A-20: 自动装箱生产线控制实训 (6 DI / 5 DO)                                */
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
  running   : BOOL;
  step      : INT;
  next_step : INT;
  cnt_reset : BOOL;
  c_items   : CTU;
END_VAR
LADDER
  (* 自动装箱线启停与复位自锁 *)
  [|btn_start|, |running|] |/btn_stop| |/btn_reset| (running);
  (* 复位按钮清空工艺步号 *)
  |btn_reset| MOVE(IN := 0, OUT => step);
  (* 非装填步或停机时复位件数计数器 *)
  [|/running|, NE(IN1 := step, IN2 := 1, OUT)] (cnt_reset);
  (* 产品落箱光电上升沿计数（每箱 6 件） *)
  |running| EQ(IN1 := step, IN2 := 1, OUT) |sq_product_drop| c_items(CU, R := cnt_reset, PV := 6);
  (* 同步目标步号 *)
  MOVE(IN := step, OUT => next_step);
  (* 步 0→1：空纸箱到达装填工位停稳 *)
  |running| EQ(IN1 := step, IN2 := 0, OUT) |sq_box_ready| MOVE(IN := 1, OUT => next_step);
  (* 步 1→2：计数器满 6 件后切入满箱放行 *)
  |running| EQ(IN1 := step, IN2 := 1, OUT) |c_items.Q| MOVE(IN := 2, OUT => next_step);
  (* 步 2→0：满箱滑出出口光电完成一箱 *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) |sq_box_exit| MOVE(IN := 0, OUT => next_step);
  (* 更新工艺步号 *)
  MOVE(IN := next_step, OUT => step);
  (* 下层纸箱输送带 KM1（进空箱与送满箱） *)
  |running| [EQ(IN1 := step, IN2 := 0, OUT), EQ(IN1 := step, IN2 := 2, OUT)] (km_box_belt);
  (* 上层产品输送带 KM2（仅空箱停稳装填步运行） *)
  |running| EQ(IN1 := step, IN2 := 1, OUT) (km_prod_belt);
  (* 空箱定位阻挡气缸 YV1 *)
  |running| [EQ(IN1 := step, IN2 := 0, OUT), EQ(IN1 := step, IN2 := 1, OUT)] (yv_box_stopper);
  (* 满箱放行灯与系统运行灯 *)
  |running| EQ(IN1 := step, IN2 := 2, OUT) (lamp_box_full);
  |running| (lamp_run);
END_LADDER
END_PROGRAM
`.trim(),
}
