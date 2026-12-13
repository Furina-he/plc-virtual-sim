import type { BenchmarkAutomationSceneId } from './benchmark-scenes'

/**
 * Authoritative pure IEC 61131-3 ST reference programs for all 20 benchmark scenes (A-01..A-20).
 * Used for:
 *  1. Exporting valid vendor offline templates (Siemens TIA Portal `.scl` & Mitsubishi GX Works2/3 `.st`)
 *     without leaking the built-in soft PLC's internal `LADDER ... END_LADDER` dialect.
 *  2. Regression equivalence baselines for `feature-plc-editor.md` AC-1 (re-exported via `__fixtures__/legacy-st-demos.ts`).
 */
export const OFFLINE_TEMPLATE_ST_PROGRAMS: Readonly<Record<BenchmarkAutomationSceneId, string>> = {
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

IF btn_reset THEN
  running := FALSE;
  digit := 0;
ELSIF btn_stop THEN
  running := FALSE;
ELSIF btn_start THEN
  running := TRUE;
END_IF;

t_step(IN := running AND NOT pulse, PT := T#300ms);
pulse := t_step.Q;
IF pulse THEN
  digit := digit + 1;
  IF digit > 9 THEN
    digit := 0;
  END_IF;
END_IF;

seg_a := FALSE; seg_b := FALSE; seg_c := FALSE; seg_d := FALSE;
seg_e := FALSE; seg_f := FALSE; seg_g := FALSE;
seg_dp := running;

IF running THEN
  CASE digit OF
    0: seg_a := TRUE; seg_b := TRUE; seg_c := TRUE; seg_d := TRUE; seg_e := TRUE; seg_f := TRUE;
    1: seg_b := TRUE; seg_c := TRUE;
    2: seg_a := TRUE; seg_b := TRUE; seg_d := TRUE; seg_e := TRUE; seg_g := TRUE;
    3: seg_a := TRUE; seg_b := TRUE; seg_c := TRUE; seg_d := TRUE; seg_g := TRUE;
    4: seg_b := TRUE; seg_c := TRUE; seg_f := TRUE; seg_g := TRUE;
    5: seg_a := TRUE; seg_c := TRUE; seg_d := TRUE; seg_f := TRUE; seg_g := TRUE;
    6: seg_a := TRUE; seg_c := TRUE; seg_d := TRUE; seg_e := TRUE; seg_f := TRUE; seg_g := TRUE;
    7: seg_a := TRUE; seg_b := TRUE; seg_c := TRUE;
    8: seg_a := TRUE; seg_b := TRUE; seg_c := TRUE; seg_d := TRUE; seg_e := TRUE; seg_f := TRUE; seg_g := TRUE;
    9: seg_a := TRUE; seg_b := TRUE; seg_c := TRUE; seg_d := TRUE; seg_f := TRUE; seg_g := TRUE;
  END_CASE;
END_IF;
END_PROGRAM
`.trim(),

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
  running : BOOL;
  step    : INT;
  t_dwell : TON;
END_VAR

IF btn_reset THEN
  running := FALSE;
  step := 0;
ELSIF btn_stop THEN
  running := FALSE;
ELSIF btn_start THEN
  running := TRUE;
END_IF;

km_belt := FALSE;
yv_base_push := FALSE;
yv_drop_a := FALSE;
yv_drop_b := FALSE;
yv_press_down := FALSE;
yv_sort_eject := FALSE;
lamp_run := running;

IF NOT running THEN
  t_dwell(IN := FALSE, PT := T#350ms);
ELSE
  CASE step OF
    0:
      yv_base_push := TRUE;
      t_dwell(IN := TRUE, PT := T#300ms);
      IF sq_base_entry OR t_dwell.Q THEN
        t_dwell(IN := FALSE, PT := T#300ms);
        step := 1;
      END_IF;
    1:
      km_belt := TRUE;
      IF sq_part_a_pos THEN
        step := 2;
      END_IF;
    2:
      yv_drop_a := TRUE;
      t_dwell(IN := TRUE, PT := T#350ms);
      IF t_dwell.Q THEN
        t_dwell(IN := FALSE, PT := T#350ms);
        step := 3;
      END_IF;
    3:
      km_belt := TRUE;
      IF sq_part_b_pos THEN
        step := 4;
      END_IF;
    4:
      yv_drop_b := TRUE;
      t_dwell(IN := TRUE, PT := T#350ms);
      IF t_dwell.Q THEN
        t_dwell(IN := FALSE, PT := T#350ms);
        step := 5;
      END_IF;
    5:
      km_belt := TRUE;
      IF sq_press_pos THEN
        step := 6;
      END_IF;
    6:
      yv_press_down := TRUE;
      IF sq_press_down THEN
        step := 7;
      END_IF;
    7:
      t_dwell(IN := TRUE, PT := T#450ms);
      IF t_dwell.Q THEN
        t_dwell(IN := FALSE, PT := T#450ms);
        step := 8;
      END_IF;
    8:
      km_belt := TRUE;
      yv_sort_eject := sq_exit_done;
      IF sq_exit_done THEN
        step := 9;
      END_IF;
    9:
      km_belt := TRUE;
      yv_sort_eject := TRUE;
      t_dwell(IN := TRUE, PT := T#350ms);
      IF t_dwell.Q THEN
        t_dwell(IN := FALSE, PT := T#350ms);
        step := 0;
      END_IF;
  END_CASE;
END_IF;
END_PROGRAM
`.trim(),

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
  running   : BOOL;
  phase     : INT;
  t_phase   : TON;
  t_flash   : TON;
  flash_bit : BOOL;
  phase_pt  : TIME;
END_VAR

IF btn_stop THEN
  running := FALSE;
ELSIF btn_start THEN
  running := TRUE;
END_IF;

t_flash(IN := NOT t_flash.Q, PT := T#300ms);
IF t_flash.Q THEN
  flash_bit := NOT flash_bit;
END_IF;

ew_red := FALSE; ew_yellow := FALSE; ew_green := FALSE;
ns_red := FALSE; ns_yellow := FALSE; ns_green := FALSE;
ew_ped_green := FALSE; ns_ped_green := FALSE;

IF btn_emergency_red THEN
  ew_red := TRUE;
  ns_red := TRUE;
ELSIF btn_night_flash THEN
  ew_yellow := flash_bit;
  ns_yellow := flash_bit;
ELSIF running THEN
  CASE phase OF
    0: phase_pt := T#1200ms;
    1: phase_pt := T#400ms;
    2: phase_pt := T#200ms;
    3: phase_pt := T#1200ms;
    4: phase_pt := T#400ms;
    5: phase_pt := T#200ms;
  ELSE
    phase_pt := T#400ms;
  END_CASE;

  t_phase(IN := NOT t_phase.Q, PT := phase_pt);
  IF t_phase.Q THEN
    phase := phase + 1;
    IF phase > 5 THEN
      phase := 0;
    END_IF;
  END_IF;

  CASE phase OF
    0: ew_green := TRUE; ew_ped_green := TRUE; ns_red := TRUE;
    1: ew_yellow := TRUE; ns_red := TRUE;
    2: ew_red := TRUE; ns_red := TRUE;
    3: ns_green := TRUE; ns_ped_green := TRUE; ew_red := TRUE;
    4: ns_yellow := TRUE; ew_red := TRUE;
    5: ew_red := TRUE; ns_red := TRUE;
  END_CASE;
END_IF;
END_PROGRAM
`.trim(),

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

IF btn_stop THEN
  auto_mode := FALSE;
ELSIF btn_auto_start THEN
  auto_mode := TRUE;
END_IF;

lamp_running := auto_mode;
lamp_alarm := auto_mode AND NOT sensor_s4_pool_low;

IF NOT auto_mode THEN
  pump_motor := FALSE;
  inlet_pool_valve := FALSE;
ELSE
  IF NOT sensor_s3_pool_high THEN
    inlet_pool_valve := TRUE;
  ELSE
    inlet_pool_valve := FALSE;
  END_IF;

  IF NOT sensor_s4_pool_low THEN
    pump_motor := FALSE;
  ELSIF sensor_s1_tower_high THEN
    pump_motor := FALSE;
  ELSIF NOT sensor_s2_tower_low THEN
    pump_motor := TRUE;
  END_IF;
END_IF;
END_PROGRAM
`.trim(),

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
  round_open  : BOOL;
  winner_seat : INT;
  foul_latched : BOOL;
  t_buzz      : TON;
END_VAR

IF btn_host_reset THEN
  round_open := FALSE;
  winner_seat := 0;
  foul_latched := FALSE;
ELSIF btn_host_start AND winner_seat = 0 AND NOT foul_latched THEN
  round_open := TRUE;
END_IF;

IF winner_seat = 0 AND NOT foul_latched THEN
  IF btn_team_1 THEN
    winner_seat := 1;
    IF NOT round_open THEN foul_latched := TRUE; END_IF;
  ELSIF btn_team_2 THEN
    winner_seat := 2;
    IF NOT round_open THEN foul_latched := TRUE; END_IF;
  ELSIF btn_team_3 THEN
    winner_seat := 3;
    IF NOT round_open THEN foul_latched := TRUE; END_IF;
  ELSIF btn_team_4 THEN
    winner_seat := 4;
    IF NOT round_open THEN foul_latched := TRUE; END_IF;
  END_IF;
END_IF;

t_buzz(IN := (winner_seat > 0), PT := T#500ms);
lamp_team_1 := (winner_seat = 1) AND NOT foul_latched;
lamp_team_2 := (winner_seat = 2) AND NOT foul_latched;
lamp_team_3 := (winner_seat = 3) AND NOT foul_latched;
lamp_team_4 := (winner_seat = 4) AND NOT foul_latched;
lamp_foul := foul_latched;
buzzer := (winner_seat > 0) AND NOT t_buzz.Q;

bcd_0 := (winner_seat = 1) OR (winner_seat = 3);
bcd_1 := (winner_seat = 2) OR (winner_seat = 3);
bcd_2 := (winner_seat = 4);
END_PROGRAM
`.trim(),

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
  start_req  : BOOL;
  t_m3_on    : TON;
  t_m2_on    : TON;
  t_m1_on    : TON;
  t_feed_on  : TON;
  t_m1_off   : TOF;
  t_m2_off   : TOF;
  t_m3_off   : TOF;
  t_m4_off   : TOF;
  any_fault  : BOOL;
END_VAR

IF btn_stop THEN
  start_req := FALSE;
ELSIF btn_start THEN
  start_req := TRUE;
END_IF;

any_fault := fault_m2_jam OR fault_m3_jam;
alarm_horn := any_fault;

t_m3_on(IN := start_req AND NOT any_fault, PT := T#200ms);
t_m2_on(IN := t_m3_on.Q AND NOT fault_m2_jam, PT := T#200ms);
t_m1_on(IN := t_m2_on.Q, PT := T#200ms);
t_feed_on(IN := t_m1_on.Q, PT := T#200ms);

t_m1_off(IN := t_m1_on.Q AND NOT any_fault, PT := T#300ms);
t_m2_off(IN := t_m2_on.Q AND NOT fault_m2_jam, PT := T#600ms);
t_m3_off(IN := t_m3_on.Q AND NOT fault_m3_jam, PT := T#900ms);
t_m4_off(IN := start_req, PT := T#1200ms);

feeder_run := t_feed_on.Q AND NOT any_fault;
motor_m1   := t_m1_off.Q AND NOT any_fault;
motor_m2   := t_m2_off.Q AND NOT fault_m2_jam;
motor_m3   := t_m3_off.Q AND NOT fault_m3_jam;
motor_m4   := t_m4_off.Q;
END_PROGRAM
`.trim(),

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
  running : BOOL;
  step    : INT;
  t_grip  : TON;
END_VAR

IF btn_stop THEN
  running := FALSE;
ELSIF btn_start THEN
  running := TRUE;
END_IF;

yv_down := FALSE;
yv_up := FALSE;
yv_right := FALSE;
yv_left := FALSE;

IF NOT running THEN
  yv_clamp := FALSE;
  t_grip(IN := FALSE, PT := T#250ms);
ELSE
  CASE step OF
    0:
      yv_clamp := FALSE;
      IF NOT sq_up THEN
        yv_up := TRUE;
      ELSIF NOT sq_left THEN
        yv_left := TRUE;
      ELSIF sq_part_left THEN
        step := 1;
      END_IF;
    1:
      yv_down := NOT sq_down;
      IF sq_down THEN step := 2; END_IF;
    2:
      yv_clamp := TRUE;
      t_grip(IN := TRUE, PT := T#250ms);
      IF t_grip.Q THEN
        t_grip(IN := FALSE, PT := T#250ms);
        step := 3;
      END_IF;
    3:
      yv_clamp := TRUE;
      yv_up := NOT sq_up;
      IF sq_up THEN step := 4; END_IF;
    4:
      yv_clamp := TRUE;
      yv_right := NOT sq_right;
      IF sq_right THEN step := 5; END_IF;
    5:
      yv_clamp := TRUE;
      yv_down := NOT sq_down;
      IF sq_down THEN step := 6; END_IF;
    6:
      yv_clamp := FALSE;
      t_grip(IN := TRUE, PT := T#250ms);
      IF t_grip.Q THEN
        t_grip(IN := FALSE, PT := T#250ms);
        step := 7;
      END_IF;
    7:
      yv_clamp := FALSE;
      yv_up := NOT sq_up;
      IF sq_up THEN step := 8; END_IF;
    8:
      yv_clamp := FALSE;
      yv_left := NOT sq_left;
      IF sq_left THEN step := 0; END_IF;
  END_CASE;
END_IF;
END_PROGRAM
`.trim(),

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
  step_id    : INT;
  t_mix      : TON;
  t_drain    : TON;
  t_pause    : TON;
  running    : BOOL;
  inited     : BOOL;
END_VAR

IF NOT inited THEN
  inited := TRUE;
  running := TRUE;
  step_id := 1;
END_IF;

IF btn_stop THEN
  running := FALSE;
ELSIF btn_start OR btn_reset THEN
  running := TRUE;
  IF step_id = 0 THEN
    step_id := 1;
  END_IF;
END_IF;

yv_liquid_a := FALSE;
yv_liquid_b := FALSE;
yv_liquid_c := FALSE;
km_mixer := FALSE;
yv_drain := FALSE;

t_mix(IN := running AND (step_id = 4), PT := T#1800ms);
t_drain(IN := running AND (step_id = 5) AND (NOT sq_lvl_low), PT := T#700ms);
t_pause(IN := running AND (step_id = 6), PT := T#400ms);

IF running THEN
  IF step_id = 1 THEN
    IF sq_lvl_low THEN
      step_id := 2;
    ELSE
      yv_liquid_a := TRUE;
    END_IF;
  ELSIF step_id = 2 THEN
    IF sq_lvl_mid THEN
      step_id := 3;
    ELSE
      yv_liquid_b := TRUE;
    END_IF;
  ELSIF step_id = 3 THEN
    IF sq_lvl_high THEN
      step_id := 4;
    ELSE
      yv_liquid_c := TRUE;
    END_IF;
  ELSIF step_id = 4 THEN
    IF sq_lvl_low THEN
      km_mixer := TRUE;
    END_IF;
    IF t_mix.Q THEN
      step_id := 5;
    END_IF;
  ELSIF step_id = 5 THEN
    yv_drain := TRUE;
    IF t_drain.Q THEN
      step_id := 6;
    END_IF;
  ELSIF step_id = 6 THEN
    IF t_pause.Q THEN
      step_id := 1;
    END_IF;
  ELSE
    step_id := 1;
  END_IF;
END_IF;
END_PROGRAM
`.trim(),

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
  vfd_stf        : BOOL;
  vfd_str        : BOOL;
  lamp_run       : BOOL;
  ao_freq_ref    : INT;
  hmi_fb_dir     : INT;
  hmi_fb_alarm   : INT;
END_VAR
VAR
  latched_dir : INT;
  clamped_f10 : INT;
  t_demo      : TON;
  demo_stage  : INT;
END_VAR

IF btn_estop OR vfd_fault_in THEN
  latched_dir := 0;
  hmi_fb_alarm := 1;
ELSE
  hmi_fb_alarm := 0;
  IF hmi_cmd_stop <> 0 THEN
    latched_dir := 0;
  ELSIF hmi_cmd_fwd <> 0 AND hmi_cmd_rev = 0 THEN
    latched_dir := 1;
  ELSIF hmi_cmd_rev <> 0 AND hmi_cmd_fwd = 0 THEN
    latched_dir := -1;
  END_IF;

  IF hmi_cmd_stop = 0 AND hmi_cmd_fwd = 0 AND hmi_cmd_rev = 0 THEN
    t_demo(IN := NOT t_demo.Q, PT := T#1200ms);
    IF t_demo.Q THEN
      demo_stage := demo_stage + 1;
      IF demo_stage > 3 THEN
        demo_stage := 0;
      END_IF;
    END_IF;
    IF demo_stage = 0 THEN
      latched_dir := 1;
    ELSIF demo_stage = 1 THEN
      latched_dir := 0;
    ELSIF demo_stage = 2 THEN
      latched_dir := -1;
    ELSE
      latched_dir := 0;
    END_IF;
  END_IF;
END_IF;

clamped_f10 := hmi_target_freq10;
IF clamped_f10 <= 0 THEN
  clamped_f10 := 350;
ELSIF clamped_f10 > 500 THEN
  clamped_f10 := 500;
END_IF;

vfd_stf := latched_dir = 1;
vfd_str := latched_dir = -1;
lamp_run := vfd_stf OR vfd_str;
hmi_fb_dir := latched_dir;

IF lamp_run THEN
  ao_freq_ref := DINT_TO_INT((INT_TO_DINT(clamped_f10) * DINT#27648) / DINT#500);
ELSE
  ao_freq_ref := 0;
END_IF;
END_PROGRAM
`.trim(),

  'A-10': `
PROGRAM Main
VAR_INPUT
  btn_estop     : BOOL;
  vfd_fault_in  : BOOL;
  hmi_step_sel  : INT;
  hmi_auto_demo : INT;
END_VAR
VAR_OUTPUT
  vfd_stf          : BOOL;
  vfd_rh           : BOOL;
  vfd_rm           : BOOL;
  vfd_rl           : BOOL;
  lamp_run         : BOOL;
  hmi_active_step  : INT;
END_VAR
VAR
  eff_step : INT;
  demo_idx : INT;
  t_step   : TON;
END_VAR

IF btn_estop OR vfd_fault_in THEN
  eff_step := 0;
ELSIF hmi_step_sel > 0 AND hmi_step_sel <= 7 THEN
  eff_step := hmi_step_sel;
ELSIF hmi_auto_demo <> 0 THEN
  t_step(IN := NOT t_step.Q, PT := T#700ms);
  IF t_step.Q THEN
    demo_idx := demo_idx + 1;
    IF demo_idx > 4 THEN
      demo_idx := 0;
    END_IF;
  END_IF;
  CASE demo_idx OF
    0: eff_step := 1;
    1: eff_step := 3;
    2: eff_step := 5;
    3: eff_step := 7;
    4: eff_step := 0;
  END_CASE;
ELSE
  eff_step := 0;
END_IF;

hmi_active_step := eff_step;
vfd_stf := eff_step > 0;
lamp_run := vfd_stf;

vfd_rl := (eff_step = 1) OR (eff_step = 3) OR (eff_step = 5) OR (eff_step = 7);
vfd_rm := (eff_step = 2) OR (eff_step = 3) OR (eff_step = 6) OR (eff_step = 7);
vfd_rh := (eff_step = 4) OR (eff_step = 5) OR (eff_step = 6) OR (eff_step = 7);
END_PROGRAM
`.trim(),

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
  running : BOOL;
  beat    : INT;
  t_beat  : TON;
  tick_q  : BOOL;
END_VAR

IF btn_stop THEN
  running := FALSE;
  beat := 0;
ELSIF btn_start THEN
  running := TRUE;
END_IF;

t_beat(IN := running AND NOT tick_q, PT := T#220ms);
tick_q := t_beat.Q;
IF tick_q THEN
  beat := beat + 1;
  IF beat > 7 THEN
    beat := 0;
  END_IF;
END_IF;

spot_1 := FALSE; spot_2 := FALSE; spot_3 := FALSE; spot_4 := FALSE;
spot_5 := FALSE; spot_6 := FALSE; spot_7 := FALSE; spot_8 := FALSE;

IF running THEN
  IF sel_mode_strobe THEN
    IF (beat = 0) OR (beat = 2) OR (beat = 4) OR (beat = 6) THEN
      spot_1 := TRUE; spot_3 := TRUE; spot_5 := TRUE; spot_7 := TRUE;
    ELSE
      spot_2 := TRUE; spot_4 := TRUE; spot_6 := TRUE; spot_8 := TRUE;
    END_IF;
  ELSIF sel_mode_chase THEN
    CASE beat OF
      0, 4: spot_1 := TRUE; spot_8 := TRUE;
      1, 5: spot_2 := TRUE; spot_7 := TRUE;
      2, 6: spot_3 := TRUE; spot_6 := TRUE;
      3, 7: spot_4 := TRUE; spot_5 := TRUE;
    END_CASE;
  ELSE
    CASE beat OF
      0: spot_1 := TRUE; spot_2 := TRUE;
      1: spot_2 := TRUE; spot_3 := TRUE;
      2: spot_3 := TRUE; spot_4 := TRUE;
      3: spot_4 := TRUE; spot_5 := TRUE;
      4: spot_5 := TRUE; spot_6 := TRUE;
      5: spot_6 := TRUE; spot_7 := TRUE;
      6: spot_7 := TRUE; spot_8 := TRUE;
      7: spot_8 := TRUE; spot_1 := TRUE;
    END_CASE;
  END_IF;
END_IF;
END_PROGRAM
`.trim(),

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
  km_pump_main  : BOOL;
  yv_jet_center : BOOL;
  yv_jet_inner  : BOOL;
  yv_jet_mid    : BOOL;
  yv_jet_outer  : BOOL;
  hl_rgb_r      : BOOL;
  hl_rgb_g      : BOOL;
  hl_rgb_b      : BOOL;
  hl_beat_accent: BOOL;
END_VAR
VAR
  running   : BOOL;
  inited    : BOOL;
  stage     : INT;
  t_beat    : TON;
END_VAR

IF NOT inited THEN
  inited := TRUE;
  running := TRUE;
  stage := 0;
END_IF;

IF btn_stop OR sq_pool_low THEN
  running := FALSE;
ELSIF btn_start THEN
  running := TRUE;
END_IF;

km_pump_main := FALSE;
yv_jet_center := FALSE;
yv_jet_inner := FALSE;
yv_jet_mid := FALSE;
yv_jet_outer := FALSE;
hl_rgb_r := FALSE;
hl_rgb_g := FALSE;
hl_rgb_b := FALSE;
hl_beat_accent := FALSE;

t_beat(IN := running AND (NOT t_beat.Q), PT := T#900ms);
IF t_beat.Q THEN
  stage := stage + 1;
  IF stage > 3 THEN
    stage := 0;
  END_IF;
END_IF;

IF running THEN
  km_pump_main := TRUE;
  hl_beat_accent := ai_audio_env > 12000;

  IF sel_mode_a AND (NOT sel_mode_b) THEN
    yv_jet_center := TRUE;
    yv_jet_outer := TRUE;
    hl_rgb_b := TRUE;
    hl_rgb_g := hl_beat_accent;
  ELSIF sel_mode_b AND (NOT sel_mode_a) THEN
    yv_jet_center := TRUE;
    yv_jet_inner := ai_audio_env > 6500;
    yv_jet_mid := ai_audio_env > 13000;
    yv_jet_outer := ai_audio_env > 19000;
    hl_rgb_r := yv_jet_outer;
    hl_rgb_g := yv_jet_mid;
    hl_rgb_b := TRUE;
  ELSE
    IF stage = 0 THEN
      yv_jet_center := TRUE;
      hl_rgb_b := TRUE;
    ELSIF stage = 1 THEN
      yv_jet_center := TRUE;
      yv_jet_inner := TRUE;
      hl_rgb_g := TRUE;
    ELSIF stage = 2 THEN
      yv_jet_inner := TRUE;
      yv_jet_mid := TRUE;
      yv_jet_outer := TRUE;
      hl_rgb_r := TRUE;
      hl_rgb_b := TRUE;
    ELSE
      yv_jet_center := TRUE;
      yv_jet_inner := TRUE;
      yv_jet_mid := TRUE;
      yv_jet_outer := TRUE;
      hl_rgb_r := TRUE;
      hl_rgb_g := TRUE;
      hl_rgb_b := TRUE;
    END_IF;
  END_IF;
END_IF;
END_PROGRAM
`.trim(),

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
  running      : BOOL;
  active_code  : INT;
  prev_scan    : BOOL;
END_VAR

IF btn_stop THEN
  running := FALSE;
ELSIF btn_start THEN
  running := TRUE;
END_IF;

IF sq_belt_end THEN active_code := 0; END_IF;
IF sq_scan_gate AND NOT prev_scan THEN
  active_code := 0;
  IF code_bit_0 THEN active_code := active_code + 1; END_IF;
  IF code_bit_1 THEN active_code := active_code + 2; END_IF;
END_IF;
prev_scan := sq_scan_gate;

km_main_belt := running;
lamp_sorting := running;
yv_push_1 := running AND sq_chute_1 AND (active_code = 1);
yv_push_2 := running AND sq_chute_2 AND (active_code = 2);
yv_push_3 := running AND sq_chute_3 AND (active_code = 3);
END_PROGRAM
`.trim(),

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
  stage         : INT;
  running       : BOOL;
  inited        : BOOL;
  temp10        : INT;
  target10      : INT;
  err10         : INT;
  pwr_pct       : INT;
  t_feed        : TON;
  t_hold        : TON;
  t_discharge   : TON;
END_VAR

IF NOT inited THEN
  inited := TRUE;
  running := TRUE;
  stage := 1;
END_IF;

IF btn_stop THEN
  running := FALSE;
ELSIF btn_start OR (hmi_auto_run <> 0) THEN
  running := TRUE;
END_IF;

temp10 := DINT_TO_INT((INT_TO_DINT(ai_temp) * DINT#2000) / DINT#27648);
target10 := hmi_target_temp10;
IF target10 < 500 THEN
  target10 := 850;
ELSIF target10 > 1300 THEN
  target10 := 1300;
END_IF;

yv_feed := FALSE;
km_agitator := FALSE;
yv_cooling := FALSE;
yv_relief := FALSE;
yv_discharge := FALSE;
ao_heater_power := 0;

t_feed(IN := running AND (stage = 1) AND sq_lvl_min, PT := T#900ms);
t_hold(IN := running AND (stage = 2) AND (temp10 >= (target10 - 20)), PT := T#1400ms);
t_discharge(IN := running AND (stage = 4) AND (NOT sq_lvl_min), PT := T#600ms);

IF sq_overpressure_sw OR (ai_pressure > 19500) THEN
  yv_relief := TRUE;
  yv_cooling := TRUE;
  ao_heater_power := 0;
ELSIF running THEN
  IF stage = 1 THEN
    yv_feed := TRUE;
    IF t_feed.Q THEN
      stage := 2;
    END_IF;
  ELSIF stage = 2 THEN
    IF sq_lvl_min THEN
      km_agitator := TRUE;
      err10 := target10 - temp10;
      IF err10 > 0 THEN
        pwr_pct := err10 * 4;
        IF pwr_pct > 100 THEN
          pwr_pct := 100;
        ELSIF pwr_pct < 20 THEN
          pwr_pct := 20;
        END_IF;
        ao_heater_power := DINT_TO_INT((INT_TO_DINT(pwr_pct) * DINT#27648) / DINT#100);
      ELSE
        ao_heater_power := 0;
        IF err10 < -40 THEN
          yv_cooling := TRUE;
        END_IF;
      END_IF;
    END_IF;
    IF t_hold.Q THEN
      stage := 3;
    END_IF;
  ELSIF stage = 3 THEN
    km_agitator := sq_lvl_min;
    yv_cooling := TRUE;
    IF temp10 <= 520 THEN
      stage := 4;
    END_IF;
  ELSIF stage = 4 THEN
    yv_discharge := TRUE;
    IF t_discharge.Q THEN
      stage := 1;
    END_IF;
  ELSE
    stage := 1;
  END_IF;
END_IF;
END_PROGRAM
`.trim(),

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
  mode_state  : INT;
  pres_kpa    : INT;
  sp_kpa      : INT;
  err_kpa     : INT;
  freq10      : INT;
  t_add       : TON;
  t_shed      : TON;
  t_dead_up   : TON;
  t_dead_dn   : TON;
END_VAR

IF NOT inited THEN
  inited := TRUE;
  running := TRUE;
  mode_state := 1;
  freq10 := 320;
END_IF;

IF btn_stop OR sq_tank_low OR fr_p1_trip OR fr_p2_trip THEN
  running := FALSE;
  hl_alarm := sq_tank_low OR fr_p1_trip OR fr_p2_trip;
ELSIF btn_start THEN
  running := TRUE;
  hl_alarm := FALSE;
  IF mode_state = 0 THEN
    mode_state := 1;
  END_IF;
ELSE
  hl_alarm := FALSE;
END_IF;

pres_kpa := DINT_TO_INT((INT_TO_DINT(ai_pressure) * DINT#1000) / DINT#27648);
sp_kpa := hmi_target_kpa;
IF sp_kpa < 200 THEN
  sp_kpa := 450;
ELSIF sp_kpa > 750 THEN
  sp_kpa := 750;
END_IF;

km_p1_vfd := FALSE;
km_p1_line := FALSE;
km_p2_vfd := FALSE;
km_p2_line := FALSE;
hl_const_ok := FALSE;
ao_vfd_freq := 0;

t_add(IN := running AND (mode_state = 1) AND (freq10 >= 485) AND (pres_kpa < (sp_kpa - 25)), PT := T#700ms);
t_dead_up(IN := running AND (mode_state = 2), PT := T#250ms);
t_shed(IN := running AND (mode_state = 3) AND (freq10 <= 180) AND (pres_kpa > (sp_kpa + 15)), PT := T#700ms);
t_dead_dn(IN := running AND (mode_state = 4), PT := T#250ms);

IF running THEN
  err_kpa := sp_kpa - pres_kpa;
  IF err_kpa > 12 THEN
    freq10 := freq10 + 14;
  ELSIF err_kpa > 4 THEN
    freq10 := freq10 + 5;
  ELSIF err_kpa < -12 THEN
    freq10 := freq10 - 14;
  ELSIF err_kpa < -4 THEN
    freq10 := freq10 - 5;
  END_IF;

  IF freq10 < 150 THEN
    freq10 := 150;
  ELSIF freq10 > 500 THEN
    freq10 := 500;
  END_IF;

  IF mode_state = 1 THEN
    km_p1_vfd := TRUE;
    ao_vfd_freq := DINT_TO_INT((INT_TO_DINT(freq10) * DINT#27648) / DINT#500);
    IF t_add.Q THEN
      mode_state := 2;
    END_IF;
  ELSIF mode_state = 2 THEN
    ao_vfd_freq := 0;
    IF t_dead_up.Q THEN
      mode_state := 3;
      freq10 := 320;
    END_IF;
  ELSIF mode_state = 3 THEN
    km_p1_line := TRUE;
    km_p2_vfd := TRUE;
    ao_vfd_freq := DINT_TO_INT((INT_TO_DINT(freq10) * DINT#27648) / DINT#500);
    IF t_shed.Q THEN
      mode_state := 4;
    END_IF;
  ELSIF mode_state = 4 THEN
    ao_vfd_freq := 0;
    IF t_dead_dn.Q THEN
      mode_state := 1;
      freq10 := 340;
    END_IF;
  ELSE
    mode_state := 1;
  END_IF;

  IF (err_kpa >= -45) AND (err_kpa <= 45) THEN
    hl_const_ok := TRUE;
  END_IF;
END_IF;
END_PROGRAM
`.trim(),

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
  stage       : INT;
  pass_count  : INT;
  t_demag     : TON;
  t_pause     : TON;
  inited      : BOOL;
END_VAR

IF NOT inited THEN
  inited := TRUE;
  stage := 1;
  pass_count := 0;
END_IF;

km_chuck_mag := FALSE;
km_chuck_demag := FALSE;
km_wheel_motor := FALSE;
km_coolant := FALSE;
yv_table_left := FALSE;
yv_table_right := FALSE;
hl_chuck_safe := ka_chuck_curr_ok;

t_demag(IN := (NOT btn_estop) AND (stage = 5), PT := T#400ms);
t_pause(IN := (NOT btn_estop) AND (stage = 6), PT := T#400ms);

IF btn_estop OR btn_wheel_stop THEN
  stage := 0;
  pass_count := 0;
ELSIF btn_chuck_demag AND (NOT km_wheel_motor) THEN
  stage := 5;
ELSIF btn_chuck_mag OR btn_wheel_start OR btn_table_start THEN
  IF stage = 0 THEN
    stage := 1;
    pass_count := 0;
  END_IF;
END_IF;

IF (NOT btn_estop) AND (stage > 0) THEN
  IF stage = 1 THEN
    km_chuck_mag := TRUE;
    IF ka_chuck_curr_ok THEN
      stage := 2;
      pass_count := 0;
    END_IF;
  ELSIF stage = 2 THEN
    km_chuck_mag := TRUE;
    IF ka_chuck_curr_ok THEN
      km_wheel_motor := TRUE;
      km_coolant := TRUE;
      yv_table_right := TRUE;
      IF sq_table_right THEN
        stage := 3;
      END_IF;
    END_IF;
  ELSIF stage = 3 THEN
    km_chuck_mag := TRUE;
    IF ka_chuck_curr_ok THEN
      km_wheel_motor := TRUE;
      km_coolant := TRUE;
      yv_table_left := TRUE;
      IF sq_table_left THEN
        pass_count := pass_count + 1;
        IF pass_count >= 2 THEN
          stage := 4;
        ELSE
          stage := 2;
        END_IF;
      END_IF;
    END_IF;
  ELSIF stage = 4 THEN
    km_chuck_mag := FALSE;
    stage := 5;
  ELSIF stage = 5 THEN
    km_chuck_demag := TRUE;
    IF t_demag.Q THEN
      stage := 6;
    END_IF;
  ELSIF stage = 6 THEN
    IF t_pause.Q THEN
      stage := 1;
      pass_count := 0;
    END_IF;
  END_IF;
END_IF;
END_PROGRAM
`.trim(),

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
  running : BOOL;
  step    : INT;
  t_dip   : TON;
END_VAR

IF btn_estop OR btn_stop THEN
  running := FALSE;
ELSIF btn_start THEN
  running := TRUE;
END_IF;

km_right := FALSE;
km_left := FALSE;
km_down := FALSE;
km_up := FALSE;
lamp_plating := running;

IF NOT running THEN
  t_dip(IN := FALSE, PT := T#400ms);
ELSE
  CASE step OF
    0:
      IF NOT sq_up THEN km_up := TRUE;
      ELSE km_right := NOT sq_tank_1; IF sq_tank_1 THEN step := 1; END_IF;
      END_IF;
    1:
      km_down := NOT sq_down; IF sq_down THEN step := 2; END_IF;
    2:
      t_dip(IN := TRUE, PT := T#400ms);
      IF t_dip.Q THEN t_dip(IN := FALSE, PT := T#400ms); step := 3; END_IF;
    3:
      km_up := NOT sq_up; IF sq_up THEN step := 4; END_IF;
    4:
      km_right := NOT sq_tank_2; IF sq_tank_2 THEN step := 5; END_IF;
    5:
      km_down := NOT sq_down; IF sq_down THEN step := 6; END_IF;
    6:
      t_dip(IN := TRUE, PT := T#400ms);
      IF t_dip.Q THEN t_dip(IN := FALSE, PT := T#400ms); step := 7; END_IF;
    7:
      km_up := NOT sq_up; IF sq_up THEN step := 8; END_IF;
    8:
      km_right := NOT sq_tank_3; IF sq_tank_3 THEN step := 9; END_IF;
    9:
      km_down := NOT sq_down; IF sq_down THEN step := 10; END_IF;
    10:
      t_dip(IN := TRUE, PT := T#500ms);
      IF t_dip.Q THEN t_dip(IN := FALSE, PT := T#500ms); step := 11; END_IF;
    11:
      km_up := NOT sq_up; IF sq_up THEN step := 12; END_IF;
    12:
      km_left := NOT sq_home; IF sq_home THEN step := 0; END_IF;
  END_CASE;
END_IF;
END_PROGRAM
`.trim(),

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

IF btn_stop THEN
  running := FALSE;
  unloading := FALSE;
ELSIF btn_start THEN
  running := TRUE;
END_IF;

IF sq_pos_1 THEN cur_station := 1;
ELSIF sq_pos_2 THEN cur_station := 2;
ELSIF sq_pos_3 THEN cur_station := 3;
ELSIF sq_pos_4 THEN cur_station := 4;
END_IF;

IF NOT unloading THEN
  IF sb_call_1 THEN tgt_station := 1;
  ELSIF sb_call_2 THEN tgt_station := 2;
  ELSIF sb_call_3 THEN tgt_station := 3;
  ELSIF sb_call_4 THEN tgt_station := 4;
  END_IF;
END_IF;

km_right := FALSE;
km_left := FALSE;
yv_load_gate := FALSE;
yv_unload_gate := FALSE;
lamp_alarm := FALSE;

IF running AND tgt_station > 0 THEN
  IF cur_station < tgt_station AND NOT unloading THEN
    km_right := TRUE;
  ELSIF cur_station > tgt_station AND NOT unloading THEN
    km_left := TRUE;
  ELSIF cur_station = tgt_station THEN
    unloading := TRUE;
    IF cur_station = 1 THEN
      yv_load_gate := TRUE;
    ELSE
      yv_unload_gate := TRUE;
    END_IF;
    t_gate(IN := TRUE, PT := T#450ms);
    IF t_gate.Q THEN
      t_gate(IN := FALSE, PT := T#450ms);
      unloading := FALSE;
      tgt_station := 0;
    END_IF;
  END_IF;
ELSE
  t_gate(IN := FALSE, PT := T#450ms);
END_IF;

lamp_moving := km_right OR km_left;
lamp_arrived := unloading;
END_PROGRAM
`.trim(),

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
  cur_floor     : INT;
  target_floor  : INT;
  door_state    : INT;
  demo_idx      : INT;
  call1         : BOOL;
  call2         : BOOL;
  call3         : BOOL;
  t_dwell       : TON;
  inited        : BOOL;
END_VAR

IF NOT inited THEN
  inited := TRUE;
  cur_floor := 1;
  target_floor := 2;
  door_state := 0;
  demo_idx := 0;
  call2 := TRUE;
END_IF;

IF sq_floor_1 THEN
  cur_floor := 1;
ELSIF sq_floor_2 THEN
  cur_floor := 2;
ELSIF sq_floor_3 THEN
  cur_floor := 3;
END_IF;

IF btn_car_f1 OR btn_hall_1u THEN
  call1 := TRUE;
END_IF;
IF btn_car_f2 OR btn_hall_2u OR btn_hall_2d THEN
  call2 := TRUE;
END_IF;
IF btn_car_f3 OR btn_hall_3d THEN
  call3 := TRUE;
END_IF;

km_motor_up := FALSE;
km_motor_down := FALSE;
km_brake_release := FALSE;
km_door_open := FALSE;
km_door_close := FALSE;
hl_dir_up := FALSE;
hl_dir_down := FALSE;
hl_floor_1 := cur_floor = 1;
hl_floor_2 := cur_floor = 2;
hl_floor_3 := cur_floor = 3;
hl_call_1 := call1;
hl_call_2 := call2;
hl_call_3 := call3;
hl_safety_alarm := btn_estop;

t_dwell(IN := (NOT btn_estop) AND (door_state = 2), PT := T#600ms);

IF NOT btn_estop THEN
  IF door_state = 0 THEN
    IF target_floor = cur_floor THEN
      IF cur_floor = 1 THEN
        call1 := FALSE;
      ELSIF cur_floor = 2 THEN
        call2 := FALSE;
      ELSIF cur_floor = 3 THEN
        call3 := FALSE;
      END_IF;
      door_state := 1;
    ELSIF sq_door_closed THEN
      IF target_floor > cur_floor THEN
        km_motor_up := TRUE;
        km_brake_release := TRUE;
        hl_dir_up := TRUE;
      ELSIF target_floor < cur_floor THEN
        km_motor_down := TRUE;
        km_brake_release := TRUE;
        hl_dir_down := TRUE;
      END_IF;
    ELSE
      door_state := 3;
    END_IF;
  ELSIF door_state = 1 THEN
    km_door_open := TRUE;
    IF sq_door_open THEN
      door_state := 2;
    END_IF;
  ELSIF door_state = 2 THEN
    IF t_dwell.Q AND (NOT sq_light_curtain) AND (NOT btn_door_open_cmd) THEN
      door_state := 3;
    END_IF;
  ELSIF door_state = 3 THEN
    IF sq_light_curtain OR btn_door_open_cmd THEN
      door_state := 1;
    ELSE
      km_door_close := TRUE;
      IF sq_door_closed THEN
        door_state := 0;
        IF call1 AND (cur_floor <> 1) THEN
          target_floor := 1;
        ELSIF call2 AND (cur_floor <> 2) THEN
          target_floor := 2;
        ELSIF call3 AND (cur_floor <> 3) THEN
          target_floor := 3;
        ELSE
          demo_idx := demo_idx + 1;
          IF demo_idx > 2 THEN
            demo_idx := 0;
          END_IF;
          IF demo_idx = 0 THEN
            target_floor := 2;
            call2 := TRUE;
          ELSIF demo_idx = 1 THEN
            target_floor := 3;
            call3 := TRUE;
          ELSE
            target_floor := 1;
            call1 := TRUE;
          END_IF;
        END_IF;
      END_IF;
    END_IF;
  END_IF;
END_IF;
END_PROGRAM
`.trim(),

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
  item_cnt  : INT;
  prev_drop : BOOL;
END_VAR

IF btn_reset THEN
  running := FALSE;
  step := 0;
  item_cnt := 0;
ELSIF btn_stop THEN
  running := FALSE;
ELSIF btn_start THEN
  running := TRUE;
END_IF;

km_box_belt := FALSE;
km_prod_belt := FALSE;
yv_box_stopper := FALSE;
lamp_box_full := FALSE;
lamp_run := running;

IF step = 0 AND NOT sq_box_exit THEN
  item_cnt := 0;
ELSIF step = 1 AND sq_product_drop AND NOT prev_drop THEN
  item_cnt := item_cnt + 1;
END_IF;

IF running THEN
  CASE step OF
    0:
      km_box_belt := TRUE;
      yv_box_stopper := TRUE;
      IF sq_box_ready THEN
        step := 1;
      END_IF;
    1:
      yv_box_stopper := TRUE;
      km_prod_belt := TRUE;
      IF item_cnt >= 6 THEN
        km_prod_belt := FALSE;
        step := 2;
      END_IF;
    2:
      lamp_box_full := TRUE;
      km_box_belt := TRUE;
      IF sq_box_exit THEN
        step := 0;
      END_IF;
  END_CASE;
END_IF;
prev_drop := sq_product_drop;
END_PROGRAM
`.trim(),
}

export function getOfflineTemplateStSource(sceneId: BenchmarkAutomationSceneId): string {
  return OFFLINE_TEMPLATE_ST_PROGRAMS[sceneId]
}
