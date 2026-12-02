import {
  ConveyorBeltTrait,
  LinearActuatorTrait,
  ProximitySensorTrait,
  SafetyRuleMonitorTrait,
  VisualEmitterTrait,
} from './behavior-traits'
import type { AutomationSceneRuntime, BenchmarkSceneDefinition } from './benchmark-scenes'

/* ========================================================================== */
/* A-02: 装配流水线控制实训 (9 DI / 7 DO)                                       */
/* ========================================================================== */

const A02_ST_SOURCE = `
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
    0: (* Push base onto belt *)
      yv_base_push := TRUE;
      t_dwell(IN := TRUE, PT := T#300ms);
      IF sq_base_entry OR t_dwell.Q THEN
        t_dwell(IN := FALSE, PT := T#300ms);
        step := 1;
      END_IF;
    1: (* Move to Station A *)
      km_belt := TRUE;
      IF sq_part_a_pos THEN
        step := 2;
      END_IF;
    2: (* Drop Part A *)
      yv_drop_a := TRUE;
      t_dwell(IN := TRUE, PT := T#350ms);
      IF t_dwell.Q THEN
        t_dwell(IN := FALSE, PT := T#350ms);
        step := 3;
      END_IF;
    3: (* Move to Station B *)
      km_belt := TRUE;
      IF sq_part_b_pos THEN
        step := 4;
      END_IF;
    4: (* Drop Part B *)
      yv_drop_b := TRUE;
      t_dwell(IN := TRUE, PT := T#350ms);
      IF t_dwell.Q THEN
        t_dwell(IN := FALSE, PT := T#350ms);
        step := 5;
      END_IF;
    5: (* Move to Press Station *)
      km_belt := TRUE;
      IF sq_press_pos THEN
        step := 6;
      END_IF;
    6: (* Press Down *)
      yv_press_down := TRUE;
      IF sq_press_down THEN
        step := 7;
      END_IF;
    7: (* Retract Press *)
      t_dwell(IN := TRUE, PT := T#450ms);
      IF t_dwell.Q THEN
        t_dwell(IN := FALSE, PT := T#450ms);
        step := 8;
      END_IF;
    8: (* Convey to Exit & Eject *)
      km_belt := TRUE;
      yv_sort_eject := sq_exit_done;
      IF sq_exit_done THEN
        step := 9;
      END_IF;
    9: (* Brief discharge clearance *)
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
`.trim()

export const A02_DEF: BenchmarkSceneDefinition = {
  id: 'A-02',
  title: '装配流水线控制实训',
  category: 'motion',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '启动按钮 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '停止按钮 SB2' },
    { portId: 'btn_reset', direction: 'DI', upiChannel: 2, label: '复位按钮 SB3' },
    { portId: 'sq_base_entry', direction: 'DI', upiChannel: 3, label: '底座上料光电 SQ1' },
    { portId: 'sq_part_a_pos', direction: 'DI', upiChannel: 4, label: 'A零件工位光电 SQ2' },
    { portId: 'sq_part_b_pos', direction: 'DI', upiChannel: 5, label: 'B零件工位光电 SQ3' },
    { portId: 'sq_press_pos', direction: 'DI', upiChannel: 6, label: '压装工位光电 SQ4' },
    { portId: 'sq_press_down', direction: 'DI', upiChannel: 7, label: '压装缸下限位 SQ5' },
    { portId: 'sq_exit_done', direction: 'DI', upiChannel: 8, label: '成品滑槽光电 SQ6' },
    { portId: 'km_belt', direction: 'DO', upiChannel: 0, label: '主输送带电机 KM1' },
    { portId: 'yv_base_push', direction: 'DO', upiChannel: 1, label: '底座推缸阀 YV1' },
    { portId: 'yv_drop_a', direction: 'DO', upiChannel: 2, label: 'A料仓落料阀 YV2' },
    { portId: 'yv_drop_b', direction: 'DO', upiChannel: 3, label: 'B料仓落料阀 YV3' },
    { portId: 'yv_press_down', direction: 'DO', upiChannel: 4, label: '压装气缸阀 YV4' },
    { portId: 'yv_sort_eject', direction: 'DO', upiChannel: 5, label: '成品分拣推缸 YV5' },
    { portId: 'lamp_run', direction: 'DO', upiChannel: 6, label: '运行指示灯 HL1' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_start', label: '启动流水线 SB1', kind: 'toggle', defaultValue: true },
    { id: 'btn_stop', label: '停止流水线 SB2', kind: 'momentary', defaultValue: false },
    { id: 'btn_reset', label: '工位清零复位 SB3', kind: 'momentary', defaultValue: false },
  ],
  demoStSource: A02_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    btn_reset: { kind: 'PORT', portId: 'btn_reset' },
    sq_base_entry: { kind: 'PORT', portId: 'sq_base_entry' },
    sq_part_a_pos: { kind: 'PORT', portId: 'sq_part_a_pos' },
    sq_part_b_pos: { kind: 'PORT', portId: 'sq_part_b_pos' },
    sq_press_pos: { kind: 'PORT', portId: 'sq_press_pos' },
    sq_press_down: { kind: 'PORT', portId: 'sq_press_down' },
    sq_exit_done: { kind: 'PORT', portId: 'sq_exit_done' },
  },
  demoStOutputMap: {
    km_belt: { kind: 'PORT', portId: 'km_belt' },
    yv_base_push: { kind: 'PORT', portId: 'yv_base_push' },
    yv_drop_a: { kind: 'PORT', portId: 'yv_drop_a' },
    yv_drop_b: { kind: 'PORT', portId: 'yv_drop_b' },
    yv_press_down: { kind: 'PORT', portId: 'yv_press_down' },
    yv_sort_eject: { kind: 'PORT', portId: 'yv_sort_eject' },
    lamp_run: { kind: 'PORT', portId: 'lamp_run' },
  },
  createRuntime(): AutomationSceneRuntime {
    const belt = new ConveyorBeltTrait({ id: 'assembly_belt', lengthM: 2.0, nominalSpeedMps: 0.65 })
    const pusher = new LinearActuatorTrait({ id: 'base_pusher', maxM: 0.25, speedMps: 1.0 })
    const pressCyl = new LinearActuatorTrait({ id: 'press_cyl', maxM: 0.22, speedMps: 0.85 })
    const sEntry = new ProximitySensorTrait({ id: 'sq_base_entry' })
    const sA = new ProximitySensorTrait({ id: 'sq_part_a_pos' })
    const sB = new ProximitySensorTrait({ id: 'sq_part_b_pos' })
    const sPress = new ProximitySensorTrait({ id: 'sq_press_pos' })
    const sExit = new ProximitySensorTrait({ id: 'sq_exit_done' })
    const emitter = new VisualEmitterTrait({
      id: 'assembly_indicators',
      channelIds: ['km_belt', 'yv_base_push', 'yv_drop_a', 'yv_drop_b', 'yv_press_down', 'yv_sort_eject', 'lamp_run'],
    })
    const safety = new SafetyRuleMonitorTrait('a02_safety')
    const controls: Record<string, number | boolean> = {
      btn_start: true,
      btn_stop: false,
      btn_reset: false,
    }
    let simTime = 0
    let lastTick = 0
    let completedCycles = 0
    let hasPartA = false
    let hasPartB = false
    let pressed = false
    let prevPush = false

    return {
      definition: A02_DEF,
      reset() {
        belt.reset()
        pusher.reset(0)
        pressCyl.reset(0)
        sEntry.reset()
        sA.reset()
        sB.reset()
        sPress.reset()
        sExit.reset()
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        completedCycles = 0
        hasPartA = false
        hasPartB = false
        pressed = false
        prevPush = false
        controls.btn_start = true
        controls.btn_stop = false
        controls.btn_reset = false
      },
      setOperatorControl(id, value) {
        controls[id] = value
      },
      getOperatorControls() {
        return { ...controls }
      },
      step(dt, tick, io) {
        simTime += dt
        lastTick = tick

        const runBelt = Boolean(io.doValues.km_belt)
        const pushBase = Boolean(io.doValues.yv_base_push)
        const dropA = Boolean(io.doValues.yv_drop_a)
        const dropB = Boolean(io.doValues.yv_drop_b)
        const pressDown = Boolean(io.doValues.yv_press_down)
        const sortEject = Boolean(io.doValues.yv_sort_eject)

        pusher.step(dt, { extend: pushBase, retract: !pushBase })
        pressCyl.step(dt, { extend: pressDown, retract: !pressDown })

        // Spawn a workpiece base when base pusher triggers and belt has room near entry
        if (pushBase && !prevPush && belt.items.length === 0) {
          belt.spawnItem(0.12, 0.2)
          hasPartA = false
          hasPartB = false
          pressed = false
        }
        prevPush = pushBase

        const atPress = belt.hasItemInWindow(1.38, 1.56)
        // Safety rule 1: pressing while belt running
        safety.evaluate('press_while_belt_running', runBelt && pressCyl.positionM > 0.04, {
          severity: 'error',
          message: '装配线碰撞告警：压装气缸尚未退回原位时主皮带运行，造成工件卡死！',
          tick,
        })
        // Safety rule 2: pressing without workpiece underneath
        safety.evaluate('press_without_workpiece', pressDown && pressCyl.atMaxLimit && !atPress, {
          severity: 'warn',
          message: '压装空砸预警：压装工位无底座工件时压装气缸下压到位！',
          tick,
        })

        const stepRes = belt.step(dt, { run: runBelt && pressCyl.positionM <= 0.04 }, null)
        if (stepRes.dischargedCount > 0) {
          completedCycles += stepRes.dischargedCount
          hasPartA = false
          hasPartB = false
          pressed = false
        }

        const entryHit = sEntry.sample(belt.hasItemInWindow(0.05, 0.25), dt)
        const aHit = sA.sample(belt.hasItemInWindow(0.5, 0.65), dt)
        const bHit = sB.sample(belt.hasItemInWindow(0.95, 1.1), dt)
        const pressHit = sPress.sample(belt.hasItemInWindow(1.38, 1.56), dt)
        const exitHit = sExit.sample(belt.hasItemInWindow(1.78, 1.98), dt)

        if (aHit && dropA) hasPartA = true
        if (bHit && dropB) hasPartB = true
        if (pressHit && pressCyl.atMaxLimit) pressed = true

        emitter.setChannel('km_belt', runBelt)
        emitter.setChannel('yv_base_push', pushBase)
        emitter.setChannel('yv_drop_a', dropA)
        emitter.setChannel('yv_drop_b', dropB)
        emitter.setChannel('yv_press_down', pressDown)
        emitter.setChannel('yv_sort_eject', sortEject)
        emitter.setChannel('lamp_run', Boolean(io.doValues.lamp_run))

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            btn_reset: Boolean(controls.btn_reset),
            sq_base_entry: entryHit,
            sq_part_a_pos: aHit,
            sq_part_b_pos: bHit,
            sq_press_pos: pressHit,
            sq_press_down: pressCyl.atMaxLimit,
            sq_exit_done: exitHit,
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        return {
          sceneId: 'A-02',
          title: A02_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [belt.snapshot()],
          actuators: [pusher.snapshot(), pressCyl.snapshot()],
          sensors: [sEntry.snapshot(), sA.snapshot(), sB.snapshot(), sPress.snapshot(), sExit.snapshot()],
          tanks: [],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel: pressed
              ? `压装完成待出料 (成品 ${completedCycles} 件)`
              : hasPartB
                ? 'A+B 零件装配就绪 → 赴压装位'
                : hasPartA
                  ? 'A 零件已落位 → 赴 B 料工位'
                  : belt.items.length > 0
                    ? '底座输送中'
                    : '上料待机',
            conveyorDeliveredCount: completedCycles,
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-05: 抢答器控制实训 (6 DI / 9 DO)                                           */
/* ========================================================================== */

const A05_ST_SOURCE = `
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

(* 10ms first-latch priority interlock & premature foul detection *)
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
`.trim()

export const A05_DEF: BenchmarkSceneDefinition = {
  id: 'A-05',
  title: '抢答器控制实训',
  category: 'logic',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_host_start', direction: 'DI', upiChannel: 0, label: '主持人开始钮 SB0' },
    { portId: 'btn_host_reset', direction: 'DI', upiChannel: 1, label: '主持人复位清零 SB5' },
    { portId: 'btn_team_1', direction: 'DI', upiChannel: 2, label: '1# 选手拍钮 SB1' },
    { portId: 'btn_team_2', direction: 'DI', upiChannel: 3, label: '2# 选手拍钮 SB2' },
    { portId: 'btn_team_3', direction: 'DI', upiChannel: 4, label: '3# 选手拍钮 SB3' },
    { portId: 'btn_team_4', direction: 'DI', upiChannel: 5, label: '4# 选手拍钮 SB4' },
    { portId: 'lamp_team_1', direction: 'DO', upiChannel: 0, label: '1# 席位指示灯 HL1' },
    { portId: 'lamp_team_2', direction: 'DO', upiChannel: 1, label: '2# 席位指示灯 HL2' },
    { portId: 'lamp_team_3', direction: 'DO', upiChannel: 2, label: '3# 席位指示灯 HL3' },
    { portId: 'lamp_team_4', direction: 'DO', upiChannel: 3, label: '4# 席位指示灯 HL4' },
    { portId: 'lamp_foul', direction: 'DO', upiChannel: 4, label: '违规抢答红灯 HL5' },
    { portId: 'buzzer', direction: 'DO', upiChannel: 5, label: '声光蜂鸣器 HA' },
    { portId: 'bcd_0', direction: 'DO', upiChannel: 6, label: '席位号数码管 BCD0' },
    { portId: 'bcd_1', direction: 'DO', upiChannel: 7, label: '席位号数码管 BCD1' },
    { portId: 'bcd_2', direction: 'DO', upiChannel: 8, label: '席位号数码管 BCD2' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'auto_contestant_sim', label: '自动示范回合演练', kind: 'toggle', defaultValue: true },
    { id: 'btn_host_start', label: '主持人允许抢答', kind: 'toggle', defaultValue: false },
    { id: 'btn_host_reset', label: '主持人复位清零', kind: 'momentary', defaultValue: false },
    { id: 'btn_team_1', label: '1# 选手拍钮', kind: 'momentary', defaultValue: false },
    { id: 'btn_team_2', label: '2# 选手拍钮', kind: 'momentary', defaultValue: false },
    { id: 'btn_team_3', label: '3# 选手拍钮', kind: 'momentary', defaultValue: false },
    { id: 'btn_team_4', label: '4# 选手拍钮', kind: 'momentary', defaultValue: false },
  ],
  demoStSource: A05_ST_SOURCE,
  demoStInputMap: {
    btn_host_start: { kind: 'PORT', portId: 'btn_host_start' },
    btn_host_reset: { kind: 'PORT', portId: 'btn_host_reset' },
    btn_team_1: { kind: 'PORT', portId: 'btn_team_1' },
    btn_team_2: { kind: 'PORT', portId: 'btn_team_2' },
    btn_team_3: { kind: 'PORT', portId: 'btn_team_3' },
    btn_team_4: { kind: 'PORT', portId: 'btn_team_4' },
  },
  demoStOutputMap: {
    lamp_team_1: { kind: 'PORT', portId: 'lamp_team_1' },
    lamp_team_2: { kind: 'PORT', portId: 'lamp_team_2' },
    lamp_team_3: { kind: 'PORT', portId: 'lamp_team_3' },
    lamp_team_4: { kind: 'PORT', portId: 'lamp_team_4' },
    lamp_foul: { kind: 'PORT', portId: 'lamp_foul' },
    buzzer: { kind: 'PORT', portId: 'buzzer' },
    bcd_0: { kind: 'PORT', portId: 'bcd_0' },
    bcd_1: { kind: 'PORT', portId: 'bcd_1' },
    bcd_2: { kind: 'PORT', portId: 'bcd_2' },
  },
  createRuntime(): AutomationSceneRuntime {
    const emitter = new VisualEmitterTrait({
      id: 'quiz_stage_lamps',
      channelIds: ['lamp_team_1', 'lamp_team_2', 'lamp_team_3', 'lamp_team_4', 'lamp_foul', 'buzzer', 'bcd_0', 'bcd_1', 'bcd_2'],
    })
    const safety = new SafetyRuleMonitorTrait('a05_safety')
    const controls: Record<string, number | boolean> = {
      auto_contestant_sim: true,
      btn_host_start: false,
      btn_host_reset: false,
      btn_team_1: false,
      btn_team_2: false,
      btn_team_3: false,
      btn_team_4: false,
    }
    let simTime = 0
    let lastTick = 0
    let completedCycles = 0
    let roundClock = 0
    let roundIndex = 0
    let hostWindowOpen = false
    let winnerLatchedInRound = false
    let decodedSeat = 0

    return {
      definition: A05_DEF,
      reset() {
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        completedCycles = 0
        roundClock = 0
        roundIndex = 0
        hostWindowOpen = false
        winnerLatchedInRound = false
        decodedSeat = 0
        controls.auto_contestant_sim = true
        controls.btn_host_start = false
        controls.btn_host_reset = false
        controls.btn_team_1 = false
        controls.btn_team_2 = false
        controls.btn_team_3 = false
        controls.btn_team_4 = false
      },
      setOperatorControl(id, value) {
        controls[id] = value
      },
      getOperatorControls() {
        return { ...controls }
      },
      step(dt, tick, io) {
        simTime += dt
        lastTick = tick

        let hostStart = Boolean(controls.btn_host_start)
        let hostReset = Boolean(controls.btn_host_reset)
        let t1 = Boolean(controls.btn_team_1)
        let t2 = Boolean(controls.btn_team_2)
        let t3 = Boolean(controls.btn_team_3)
        let t4 = Boolean(controls.btn_team_4)

        if (Boolean(controls.auto_contestant_sim) && !hostStart && !hostReset && !t1 && !t2 && !t3 && !t4) {
          roundClock += dt
          const seatTarget = (roundIndex % 4) + 1
          if (roundClock < 0.2) {
            hostReset = true
          } else if (roundClock < 0.6) {
            hostStart = true
          } else if (roundClock < 1.1) {
            hostStart = true
            t1 = seatTarget === 1
            t2 = seatTarget === 2
            t3 = seatTarget === 3
            t4 = seatTarget === 4
          } else if (roundClock >= 1.6) {
            roundClock = 0
            roundIndex += 1
          }
        }

        if (hostReset) {
          hostWindowOpen = false
          winnerLatchedInRound = false
        } else if (hostStart) {
          hostWindowOpen = true
        }

        const anyManualBuzz = t1 || t2 || t3 || t4
        const l1 = Boolean(io.doValues.lamp_team_1)
        const l2 = Boolean(io.doValues.lamp_team_2)
        const l3 = Boolean(io.doValues.lamp_team_3)
        const l4 = Boolean(io.doValues.lamp_team_4)
        const foulLamp = Boolean(io.doValues.lamp_foul)
        const buzz = Boolean(io.doValues.buzzer)
        const b0 = Boolean(io.doValues.bcd_0)
        const b1 = Boolean(io.doValues.bcd_1)
        const b2 = Boolean(io.doValues.bcd_2)
        decodedSeat = (b2 ? 4 : 0) + (b1 ? 2 : 0) + (b0 ? 1 : 0)

        const litTeams = (l1 ? 1 : 0) + (l2 ? 1 : 0) + (l3 ? 1 : 0) + (l4 ? 1 : 0)
        safety.evaluate('multi_seat_latch_conflict', litTeams > 1, {
          severity: 'error',
          message: '抢答先手锁存冲突：同一回合同时点亮多组选手席位灯，缺少互锁逻辑！',
          tick,
        })
        safety.evaluate('premature_buzz_violation', (!hostWindowOpen && anyManualBuzz) || foulLamp, {
          severity: 'error',
          message: '违规提前抢答告警：主持人尚未宣布开始前选手提前拍钮！',
          tick,
        })

        if (litTeams === 1 && !foulLamp && decodedSeat >= 1 && decodedSeat <= 4 && !winnerLatchedInRound) {
          winnerLatchedInRound = true
          completedCycles += 1
        }

        emitter.setChannel('lamp_team_1', l1)
        emitter.setChannel('lamp_team_2', l2)
        emitter.setChannel('lamp_team_3', l3)
        emitter.setChannel('lamp_team_4', l4)
        emitter.setChannel('lamp_foul', foulLamp)
        emitter.setChannel('buzzer', buzz)
        emitter.setChannel('bcd_0', b0)
        emitter.setChannel('bcd_1', b1)
        emitter.setChannel('bcd_2', b2)

        return {
          diValues: {
            btn_host_start: hostStart,
            btn_host_reset: hostReset,
            btn_team_1: t1,
            btn_team_2: t2,
            btn_team_3: t3,
            btn_team_4: t4,
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        return {
          sceneId: 'A-05',
          title: A05_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [],
          actuators: [],
          sensors: [],
          tanks: [],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel: emitter.channels.lamp_foul
              ? `违规抢答锁定 (${decodedSeat}# 席位)`
              : decodedSeat > 0
                ? `${decodedSeat}# 选手抢答成功 (完成 ${completedCycles} 轮)`
                : hostWindowOpen
                  ? '等待选手抢答'
                  : '主持人待命',
            decodedDigit: decodedSeat,
            quizWinnerSeat: decodedSeat,
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-07: 机械手控制实训 (8 DI / 5 DO)                                           */
/* ========================================================================== */

const A07_ST_SOURCE = `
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
    0: (* Wait at origin (up + left) with workpiece on left table *)
      yv_clamp := FALSE;
      IF NOT sq_up THEN
        yv_up := TRUE;
      ELSIF NOT sq_left THEN
        yv_left := TRUE;
      ELSIF sq_part_left THEN
        step := 1;
      END_IF;
    1: (* Lower arm at left *)
      yv_down := NOT sq_down;
      IF sq_down THEN step := 2; END_IF;
    2: (* Clamp workpiece *)
      yv_clamp := TRUE;
      t_grip(IN := TRUE, PT := T#250ms);
      IF t_grip.Q THEN
        t_grip(IN := FALSE, PT := T#250ms);
        step := 3;
      END_IF;
    3: (* Lift workpiece *)
      yv_clamp := TRUE;
      yv_up := NOT sq_up;
      IF sq_up THEN step := 4; END_IF;
    4: (* Traverse right *)
      yv_clamp := TRUE;
      yv_right := NOT sq_right;
      IF sq_right THEN step := 5; END_IF;
    5: (* Lower at right table *)
      yv_clamp := TRUE;
      yv_down := NOT sq_down;
      IF sq_down THEN step := 6; END_IF;
    6: (* Release clamp *)
      yv_clamp := FALSE;
      t_grip(IN := TRUE, PT := T#250ms);
      IF t_grip.Q THEN
        t_grip(IN := FALSE, PT := T#250ms);
        step := 7;
      END_IF;
    7: (* Lift back up *)
      yv_clamp := FALSE;
      yv_up := NOT sq_up;
      IF sq_up THEN step := 8; END_IF;
    8: (* Return left to origin *)
      yv_clamp := FALSE;
      yv_left := NOT sq_left;
      IF sq_left THEN step := 0; END_IF;
  END_CASE;
END_IF;
END_PROGRAM
`.trim()

export const A07_DEF: BenchmarkSceneDefinition = {
  id: 'A-07',
  title: '机械手控制实训',
  category: 'motion',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '启动按钮 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '停止按钮 SB2' },
    { portId: 'sq_up', direction: 'DI', upiChannel: 2, label: '上限位开关 SQ1' },
    { portId: 'sq_down', direction: 'DI', upiChannel: 3, label: '下限位开关 SQ2' },
    { portId: 'sq_left', direction: 'DI', upiChannel: 4, label: '左限位开关 SQ3' },
    { portId: 'sq_right', direction: 'DI', upiChannel: 5, label: '右限位开关 SQ4' },
    { portId: 'sq_part_left', direction: 'DI', upiChannel: 6, label: '左料台光电 SQ5' },
    { portId: 'sq_part_right', direction: 'DI', upiChannel: 7, label: '右料台光电 SQ6' },
    { portId: 'yv_down', direction: 'DO', upiChannel: 0, label: '下降电磁阀 YV1' },
    { portId: 'yv_up', direction: 'DO', upiChannel: 1, label: '上升电磁阀 YV2' },
    { portId: 'yv_right', direction: 'DO', upiChannel: 2, label: '右移电磁阀 YV3' },
    { portId: 'yv_left', direction: 'DO', upiChannel: 3, label: '左移电磁阀 YV4' },
    { portId: 'yv_clamp', direction: 'DO', upiChannel: 4, label: '夹爪夹紧阀 YV5' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_start', label: '启动自动搬运 SB1', kind: 'toggle', defaultValue: true },
    { id: 'btn_stop', label: '停止机械手 SB2', kind: 'momentary', defaultValue: false },
  ],
  demoStSource: A07_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    sq_up: { kind: 'PORT', portId: 'sq_up' },
    sq_down: { kind: 'PORT', portId: 'sq_down' },
    sq_left: { kind: 'PORT', portId: 'sq_left' },
    sq_right: { kind: 'PORT', portId: 'sq_right' },
    sq_part_left: { kind: 'PORT', portId: 'sq_part_left' },
    sq_part_right: { kind: 'PORT', portId: 'sq_part_right' },
  },
  demoStOutputMap: {
    yv_down: { kind: 'PORT', portId: 'yv_down' },
    yv_up: { kind: 'PORT', portId: 'yv_up' },
    yv_right: { kind: 'PORT', portId: 'yv_right' },
    yv_left: { kind: 'PORT', portId: 'yv_left' },
    yv_clamp: { kind: 'PORT', portId: 'yv_clamp' },
  },
  createRuntime(): AutomationSceneRuntime {
    const armX = new LinearActuatorTrait({ id: 'arm_x', maxM: 0.8, speedMps: 0.85, initialPositionM: 0 })
    const armZ = new LinearActuatorTrait({ id: 'arm_z', maxM: 0.4, speedMps: 0.75, initialPositionM: 0 })
    const sPartLeft = new ProximitySensorTrait({ id: 'sq_part_left' })
    const sPartRight = new ProximitySensorTrait({ id: 'sq_part_right' })
    const emitter = new VisualEmitterTrait({
      id: 'manipulator_valves',
      channelIds: ['yv_down', 'yv_up', 'yv_right', 'yv_left', 'yv_clamp'],
    })
    const safety = new SafetyRuleMonitorTrait('a07_safety')
    const controls: Record<string, number | boolean> = { btn_start: true, btn_stop: false }

    let simTime = 0
    let lastTick = 0
    let completedCycles = 0
    let partOnLeft = true
    let partInGripper = false
    let partOnRight = false
    let rightClearTimer = 0
    let overtravelTimer = 0

    return {
      definition: A07_DEF,
      reset() {
        armX.reset(0)
        armZ.reset(0)
        sPartLeft.reset(true)
        sPartRight.reset(false)
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        completedCycles = 0
        partOnLeft = true
        partInGripper = false
        partOnRight = false
        rightClearTimer = 0
        overtravelTimer = 0
        controls.btn_start = true
        controls.btn_stop = false
      },
      setOperatorControl(id, value) {
        controls[id] = value
      },
      getOperatorControls() {
        return { ...controls }
      },
      step(dt, tick, io) {
        simTime += dt
        lastTick = tick

        const down = Boolean(io.doValues.yv_down)
        const up = Boolean(io.doValues.yv_up)
        const right = Boolean(io.doValues.yv_right)
        const left = Boolean(io.doValues.yv_left)
        const clamp = Boolean(io.doValues.yv_clamp)

        armZ.step(dt, { extend: down, retract: up })
        armX.step(dt, { extend: right, retract: left })

        if (armX.overTravelFault || armZ.overTravelFault) {
          overtravelTimer += dt
        } else {
          overtravelTimer = 0
        }

        safety.evaluate(
          'manipulator_overtravel_crash',
          overtravelTimer > 0.25 || (down && up) || (left && right),
          {
            severity: 'error',
            message: '机械手越限位撞击告警：到达行程端点后仍持续通电驱动或双向阀互锁冲突！',
            tick,
          },
        )
        safety.evaluate('lateral_move_while_lowered', (left || right) && !armZ.atMinLimit, {
          severity: 'error',
          message: '机械手刮撞料台告警：升降气缸未退回上限位即强行执行左右横移！',
          tick,
        })

        // Pick & place state transitions
        if (armX.atMinLimit && armZ.atMaxLimit && clamp && partOnLeft && !partInGripper) {
          partOnLeft = false
          partInGripper = true
        }
        if (armX.atMaxLimit && armZ.atMaxLimit && !clamp && partInGripper) {
          partInGripper = false
          partOnRight = true
          rightClearTimer = 0.6
          completedCycles += 1
        }
        if (partOnRight) {
          rightClearTimer -= dt
          if (rightClearTimer <= 0) {
            partOnRight = false
            partOnLeft = true
          }
        }

        const pLeft = sPartLeft.sample(partOnLeft, dt)
        const pRight = sPartRight.sample(partOnRight, dt)

        emitter.setChannel('yv_down', down)
        emitter.setChannel('yv_up', up)
        emitter.setChannel('yv_right', right)
        emitter.setChannel('yv_left', left)
        emitter.setChannel('yv_clamp', clamp)

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            sq_up: armZ.atMinLimit,
            sq_down: armZ.atMaxLimit,
            sq_left: armX.atMinLimit,
            sq_right: armX.atMaxLimit,
            sq_part_left: pLeft,
            sq_part_right: pRight,
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        return {
          sceneId: 'A-07',
          title: A07_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [],
          actuators: [armX.snapshot(), armZ.snapshot()],
          sensors: [sPartLeft.snapshot(), sPartRight.snapshot()],
          tanks: [],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel: partInGripper
              ? `夹持工件搬运中 (已搬运 ${completedCycles} 件)`
              : armX.atMinLimit && armZ.atMinLimit
                ? `原位待机 (已搬运 ${completedCycles} 件)`
                : '空载回位中',
            armXNorm: Number((armX.positionM / armX.maxM).toFixed(3)),
            armZNorm: Number((armZ.positionM / armZ.maxM).toFixed(3)),
            armClamped: partInGripper || Boolean(emitter.channels.yv_clamp),
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-11: 舞台灯光控制实训 (4 DI / 8 DO)                                         */
/* ========================================================================== */

const A11_ST_SOURCE = `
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
    (* Symmetric chase inward/outward *)
    CASE beat OF
      0, 4: spot_1 := TRUE; spot_8 := TRUE;
      1, 5: spot_2 := TRUE; spot_7 := TRUE;
      2, 6: spot_3 := TRUE; spot_6 := TRUE;
      3, 7: spot_4 := TRUE; spot_5 := TRUE;
    END_CASE;
  ELSE
    (* Sequential 8-spot shift register flow *)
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
`.trim()

export const A11_DEF: BenchmarkSceneDefinition = {
  id: 'A-11',
  title: '舞台灯光控制实训',
  category: 'logic',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '灯光启动 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '灯光总停 SB2' },
    { portId: 'sel_mode_chase', direction: 'DI', upiChannel: 2, label: '对称追逐旋钮 SA1' },
    { portId: 'sel_mode_strobe', direction: 'DI', upiChannel: 3, label: '交替频闪旋钮 SA2' },
    { portId: 'spot_1', direction: 'DO', upiChannel: 0, label: '1# 红色射灯 HL1' },
    { portId: 'spot_2', direction: 'DO', upiChannel: 1, label: '2# 琥珀射灯 HL2' },
    { portId: 'spot_3', direction: 'DO', upiChannel: 2, label: '3# 翡翠射灯 HL3' },
    { portId: 'spot_4', direction: 'DO', upiChannel: 3, label: '4# 青色追光 HL4' },
    { portId: 'spot_5', direction: 'DO', upiChannel: 4, label: '5# 蔚蓝追光 HL5' },
    { portId: 'spot_6', direction: 'DO', upiChannel: 5, label: '6# 紫罗兰射灯 HL6' },
    { portId: 'spot_7', direction: 'DO', upiChannel: 6, label: '7# 洋红射灯 HL7' },
    { portId: 'spot_8', direction: 'DO', upiChannel: 7, label: '8# 暖白主光 HL8' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_start', label: '启动舞台灯秀 SB1', kind: 'toggle', defaultValue: true },
    { id: 'btn_stop', label: '紧急熄灯总停 SB2', kind: 'momentary', defaultValue: false },
    { id: 'sel_mode_chase', label: '对称追逐模式 SA1', kind: 'toggle', defaultValue: false },
    { id: 'sel_mode_strobe', label: '交替频闪模式 SA2', kind: 'toggle', defaultValue: false },
  ],
  demoStSource: A11_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    sel_mode_chase: { kind: 'PORT', portId: 'sel_mode_chase' },
    sel_mode_strobe: { kind: 'PORT', portId: 'sel_mode_strobe' },
  },
  demoStOutputMap: {
    spot_1: { kind: 'PORT', portId: 'spot_1' },
    spot_2: { kind: 'PORT', portId: 'spot_2' },
    spot_3: { kind: 'PORT', portId: 'spot_3' },
    spot_4: { kind: 'PORT', portId: 'spot_4' },
    spot_5: { kind: 'PORT', portId: 'spot_5' },
    spot_6: { kind: 'PORT', portId: 'spot_6' },
    spot_7: { kind: 'PORT', portId: 'spot_7' },
    spot_8: { kind: 'PORT', portId: 'spot_8' },
  },
  createRuntime(): AutomationSceneRuntime {
    const spotIds = ['spot_1', 'spot_2', 'spot_3', 'spot_4', 'spot_5', 'spot_6', 'spot_7', 'spot_8']
    const emitter = new VisualEmitterTrait({ id: 'stage_lights', channelIds: spotIds })
    const safety = new SafetyRuleMonitorTrait('a11_safety')
    const controls: Record<string, number | boolean> = {
      btn_start: true,
      btn_stop: false,
      sel_mode_chase: false,
      sel_mode_strobe: false,
    }
    let simTime = 0
    let lastTick = 0
    let completedCycles = 0
    let allOnTimer = 0
    const seenMasks = new Set<number>()

    return {
      definition: A11_DEF,
      reset() {
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        completedCycles = 0
        allOnTimer = 0
        seenMasks.clear()
        controls.btn_start = true
        controls.btn_stop = false
        controls.sel_mode_chase = false
        controls.sel_mode_strobe = false
      },
      setOperatorControl(id, value) {
        controls[id] = value
      },
      getOperatorControls() {
        return { ...controls }
      },
      step(dt, tick, io) {
        simTime += dt
        lastTick = tick

        let mask = 0
        let litCount = 0
        spotIds.forEach((id, idx) => {
          const on = Boolean(io.doValues[id])
          emitter.setChannel(id, on)
          if (on) {
            mask |= 1 << idx
            litCount += 1
          }
        })

        if (litCount === 8) allOnTimer += dt
        else allOnTimer = 0

        safety.evaluate('stopped_lights_energized', Boolean(controls.btn_stop) && litCount > 0, {
          severity: 'error',
          message: '舞台灯光急停违章：总停按钮拍下期间仍有射灯回路带电输出！',
          tick,
        })
        safety.evaluate('all_lamps_thermal_overload', allOnTimer > 3.0, {
          severity: 'warn',
          message: '硅箱过载预警：8 路高功率射灯全亮超过 3 秒！',
          tick,
        })

        if (mask > 0) {
          seenMasks.add(mask)
          if (seenMasks.size >= 8) {
            completedCycles += 1
            seenMasks.clear()
          }
        }

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            sel_mode_chase: Boolean(controls.sel_mode_chase),
            sel_mode_strobe: Boolean(controls.sel_mode_strobe),
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        const lit = spotIds.filter((id) => emitter.channels[id]).length
        const modeText = controls.sel_mode_strobe
          ? '频闪模式'
          : controls.sel_mode_chase
            ? '对称追逐'
            : '顺次流水'
        return {
          sceneId: 'A-11',
          title: A11_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [],
          actuators: [],
          sensors: [],
          tanks: [],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel: lit > 0 ? `${modeText} · ${lit}/8 路点亮 (第 ${completedCycles} 轮)` : '灯架熄灭待机',
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-13: 邮件分拣控制实训 (9 DI / 5 DO)                                         */
/* ========================================================================== */

const A13_ST_SOURCE = `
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
  active_code := 0;
ELSIF btn_start THEN
  running := TRUE;
END_IF;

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
`.trim()

export const A13_DEF: BenchmarkSceneDefinition = {
  id: 'A-13',
  title: '邮件分拣控制实训',
  category: 'motion',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '分拣启动 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '分拣停止 SB2' },
    { portId: 'code_bit_0', direction: 'DI', upiChannel: 2, label: '邮编识别位 B0' },
    { portId: 'code_bit_1', direction: 'DI', upiChannel: 3, label: '邮编识别位 B1' },
    { portId: 'sq_scan_gate', direction: 'DI', upiChannel: 4, label: '扫码门架光电 SQ0' },
    { portId: 'sq_chute_1', direction: 'DI', upiChannel: 5, label: '1#格口光电 SQ1' },
    { portId: 'sq_chute_2', direction: 'DI', upiChannel: 6, label: '2#格口光电 SQ2' },
    { portId: 'sq_chute_3', direction: 'DI', upiChannel: 7, label: '3#格口光电 SQ3' },
    { portId: 'sq_belt_end', direction: 'DI', upiChannel: 8, label: '末端防漏检光电 SQ4' },
    { portId: 'km_main_belt', direction: 'DO', upiChannel: 0, label: '主分拣皮带 KM1' },
    { portId: 'yv_push_1', direction: 'DO', upiChannel: 1, label: '1#斜推分流缸 YV1' },
    { portId: 'yv_push_2', direction: 'DO', upiChannel: 2, label: '2#斜推分流缸 YV2' },
    { portId: 'yv_push_3', direction: 'DO', upiChannel: 3, label: '3#斜推分流缸 YV3' },
    { portId: 'lamp_sorting', direction: 'DO', upiChannel: 4, label: '分拣运行灯 HL1' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_start', label: '启动分拣线 SB1', kind: 'toggle', defaultValue: true },
    { id: 'btn_stop', label: '停止分拣线 SB2', kind: 'momentary', defaultValue: false },
  ],
  demoStSource: A13_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    code_bit_0: { kind: 'PORT', portId: 'code_bit_0' },
    code_bit_1: { kind: 'PORT', portId: 'code_bit_1' },
    sq_scan_gate: { kind: 'PORT', portId: 'sq_scan_gate' },
    sq_chute_1: { kind: 'PORT', portId: 'sq_chute_1' },
    sq_chute_2: { kind: 'PORT', portId: 'sq_chute_2' },
    sq_chute_3: { kind: 'PORT', portId: 'sq_chute_3' },
    sq_belt_end: { kind: 'PORT', portId: 'sq_belt_end' },
  },
  demoStOutputMap: {
    km_main_belt: { kind: 'PORT', portId: 'km_main_belt' },
    yv_push_1: { kind: 'PORT', portId: 'yv_push_1' },
    yv_push_2: { kind: 'PORT', portId: 'yv_push_2' },
    yv_push_3: { kind: 'PORT', portId: 'yv_push_3' },
    lamp_sorting: { kind: 'PORT', portId: 'lamp_sorting' },
  },
  createRuntime(): AutomationSceneRuntime {
    const belt = new ConveyorBeltTrait({ id: 'mail_belt', lengthM: 2.4, nominalSpeedMps: 0.9 })
    const p1 = new LinearActuatorTrait({ id: 'pusher_1', maxM: 0.2, speedMps: 1.4 })
    const p2 = new LinearActuatorTrait({ id: 'pusher_2', maxM: 0.2, speedMps: 1.4 })
    const p3 = new LinearActuatorTrait({ id: 'pusher_3', maxM: 0.2, speedMps: 1.4 })
    const sScan = new ProximitySensorTrait({ id: 'sq_scan_gate' })
    const sC1 = new ProximitySensorTrait({ id: 'sq_chute_1' })
    const sC2 = new ProximitySensorTrait({ id: 'sq_chute_2' })
    const sC3 = new ProximitySensorTrait({ id: 'sq_chute_3' })
    const sEnd = new ProximitySensorTrait({ id: 'sq_belt_end' })
    const emitter = new VisualEmitterTrait({
      id: 'mail_sorter_io',
      channelIds: ['km_main_belt', 'yv_push_1', 'yv_push_2', 'yv_push_3', 'lamp_sorting'],
    })
    const safety = new SafetyRuleMonitorTrait('a13_safety')
    const controls: Record<string, number | boolean> = { btn_start: true, btn_stop: false }

    let simTime = 0
    let lastTick = 0
    let completedCycles = 0
    let nextParcelCode = 1
    let currentParcelCode = 0
    let misrouted = false
    const chuteCounts: [number, number, number] = [0, 0, 0]

    return {
      definition: A13_DEF,
      reset() {
        belt.reset()
        p1.reset(0)
        p2.reset(0)
        p3.reset(0)
        sScan.reset()
        sC1.reset()
        sC2.reset()
        sC3.reset()
        sEnd.reset()
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        completedCycles = 0
        nextParcelCode = 1
        currentParcelCode = 0
        misrouted = false
        chuteCounts[0] = 0
        chuteCounts[1] = 0
        chuteCounts[2] = 0
        controls.btn_start = true
        controls.btn_stop = false
      },
      setOperatorControl(id, value) {
        controls[id] = value
      },
      getOperatorControls() {
        return { ...controls }
      },
      step(dt, tick, io) {
        simTime += dt
        lastTick = tick

        const runBelt = Boolean(io.doValues.km_main_belt)
        const push1 = Boolean(io.doValues.yv_push_1)
        const push2 = Boolean(io.doValues.yv_push_2)
        const push3 = Boolean(io.doValues.yv_push_3)

        p1.step(dt, { extend: push1, retract: !push1 })
        p2.step(dt, { extend: push2, retract: !push2 })
        p3.step(dt, { extend: push3, retract: !push3 })

        // Feed one coded parcel at a time cleanly so queue tracking is deterministic
        if (runBelt && belt.items.length === 0) {
          currentParcelCode = nextParcelCode
          nextParcelCode = nextParcelCode >= 3 ? 1 : nextParcelCode + 1
          belt.spawnItem(0.08, 0.18)
        }

        const stepRes = belt.step(dt, { run: runBelt }, null)
        if (stepRes.dischargedCount > 0) {
          misrouted = true
        }

        const scanHit = sScan.sample(belt.hasItemInWindow(0.22, 0.44), dt)
        const c1Hit = sC1.sample(belt.hasItemInWindow(0.88, 1.06), dt)
        const c2Hit = sC2.sample(belt.hasItemInWindow(1.38, 1.56), dt)
        const c3Hit = sC3.sample(belt.hasItemInWindow(1.88, 2.06), dt)
        const endHit = sEnd.sample(belt.hasItemInWindow(2.2, 2.4), dt)

        // Check diversion at chutes 1..3
        const checkDivert = (chuteNum: 1 | 2 | 3, hit: boolean, push: boolean) => {
          if (hit && push && belt.items.length > 0) {
            if (currentParcelCode === chuteNum) {
              chuteCounts[chuteNum - 1]! += 1
              belt.items.length = 0
              misrouted = false
              const minSorted = Math.min(chuteCounts[0], chuteCounts[1], chuteCounts[2])
              if (minSorted > completedCycles) {
                completedCycles = minSorted
              }
            } else {
              misrouted = true
              belt.items.length = 0
            }
          }
        }
        checkDivert(1, c1Hit, push1)
        checkDivert(2, c2Hit, push2)
        checkDivert(3, c3Hit, push3)

        safety.evaluate('mail_misroute_or_jam', misrouted || endHit, {
          severity: 'error',
          message: '邮件分拣错格/漏检告警：包裹被推入错误格口或未分拣滑出输送带末端！',
          tick,
        })

        emitter.setChannel('km_main_belt', runBelt)
        emitter.setChannel('yv_push_1', push1)
        emitter.setChannel('yv_push_2', push2)
        emitter.setChannel('yv_push_3', push3)
        emitter.setChannel('lamp_sorting', Boolean(io.doValues.lamp_sorting))

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            code_bit_0: scanHit && (currentParcelCode & 1) !== 0,
            code_bit_1: scanHit && (currentParcelCode & 2) !== 0,
            sq_scan_gate: scanHit,
            sq_chute_1: c1Hit,
            sq_chute_2: c2Hit,
            sq_chute_3: c3Hit,
            sq_belt_end: endHit,
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        return {
          sceneId: 'A-13',
          title: A13_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [belt.snapshot()],
          actuators: [p1.snapshot(), p2.snapshot(), p3.snapshot()],
          sensors: [sScan.snapshot(), sC1.snapshot(), sC2.snapshot(), sC3.snapshot(), sEnd.snapshot()],
          tanks: [],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel: `分拣计件 [1#=${chuteCounts[0]} / 2#=${chuteCounts[1]} / 3#=${chuteCounts[2]}]`,
            mailSortedCounts: [chuteCounts[0], chuteCounts[1], chuteCounts[2]],
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-17: 电镀槽生产线控制实训 (9 DI / 5 DO)                                     */
/* ========================================================================== */

const A17_ST_SOURCE = `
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
    0: (* Ensure hook is raised at home, then move right to Tank 1 *)
      IF NOT sq_up THEN km_up := TRUE;
      ELSE km_right := NOT sq_tank_1; IF sq_tank_1 THEN step := 1; END_IF;
      END_IF;
    1: (* Tank 1 Degrease Down *)
      km_down := NOT sq_down; IF sq_down THEN step := 2; END_IF;
    2: (* Tank 1 Dwell *)
      t_dip(IN := TRUE, PT := T#400ms);
      IF t_dip.Q THEN t_dip(IN := FALSE, PT := T#400ms); step := 3; END_IF;
    3: (* Tank 1 Lift *)
      km_up := NOT sq_up; IF sq_up THEN step := 4; END_IF;
    4: (* Move right to Tank 2 *)
      km_right := NOT sq_tank_2; IF sq_tank_2 THEN step := 5; END_IF;
    5: (* Tank 2 Rinse Down *)
      km_down := NOT sq_down; IF sq_down THEN step := 6; END_IF;
    6: (* Tank 2 Dwell *)
      t_dip(IN := TRUE, PT := T#400ms);
      IF t_dip.Q THEN t_dip(IN := FALSE, PT := T#400ms); step := 7; END_IF;
    7: (* Tank 2 Lift *)
      km_up := NOT sq_up; IF sq_up THEN step := 8; END_IF;
    8: (* Move right to Tank 3 *)
      km_right := NOT sq_tank_3; IF sq_tank_3 THEN step := 9; END_IF;
    9: (* Tank 3 Electroplate Down *)
      km_down := NOT sq_down; IF sq_down THEN step := 10; END_IF;
    10: (* Tank 3 Plating Dwell *)
      t_dip(IN := TRUE, PT := T#500ms);
      IF t_dip.Q THEN t_dip(IN := FALSE, PT := T#500ms); step := 11; END_IF;
    11: (* Tank 3 Lift & Drain *)
      km_up := NOT sq_up; IF sq_up THEN step := 12; END_IF;
    12: (* Return Left to Home *)
      km_left := NOT sq_home; IF sq_home THEN step := 0; END_IF;
  END_CASE;
END_IF;
END_PROGRAM
`.trim()

export const A17_DEF: BenchmarkSceneDefinition = {
  id: 'A-17',
  title: '电镀槽生产线控制实训',
  category: 'motion',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '启动电镀循环 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '停止循环 SB2' },
    { portId: 'sq_up', direction: 'DI', upiChannel: 2, label: '吊钩上限位 SQ1' },
    { portId: 'sq_down', direction: 'DI', upiChannel: 3, label: '吊钩下限位 SQ2' },
    { portId: 'sq_home', direction: 'DI', upiChannel: 4, label: '原位行程开关 SQ3' },
    { portId: 'sq_tank_1', direction: 'DI', upiChannel: 5, label: '1# 除油槽限位 SQ4' },
    { portId: 'sq_tank_2', direction: 'DI', upiChannel: 6, label: '2# 水洗槽限位 SQ5' },
    { portId: 'sq_tank_3', direction: 'DI', upiChannel: 7, label: '3# 电镀槽限位 SQ6' },
    { portId: 'btn_estop', direction: 'DI', upiChannel: 8, label: '急停按钮 SB0' },
    { portId: 'km_right', direction: 'DO', upiChannel: 0, label: '行车右行 KM1' },
    { portId: 'km_left', direction: 'DO', upiChannel: 1, label: '行车左行 KM2' },
    { portId: 'km_down', direction: 'DO', upiChannel: 2, label: '吊钩下降 KM3' },
    { portId: 'km_up', direction: 'DO', upiChannel: 3, label: '吊钩上升 KM4' },
    { portId: 'lamp_plating', direction: 'DO', upiChannel: 4, label: '电镀运行灯 HL1' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_start', label: '启动自动电镀 SB1', kind: 'toggle', defaultValue: true },
    { id: 'btn_stop', label: '停止行车 SB2', kind: 'momentary', defaultValue: false },
    { id: 'btn_estop', label: '行车急停 SB0', kind: 'toggle', defaultValue: false },
  ],
  demoStSource: A17_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    sq_up: { kind: 'PORT', portId: 'sq_up' },
    sq_down: { kind: 'PORT', portId: 'sq_down' },
    sq_home: { kind: 'PORT', portId: 'sq_home' },
    sq_tank_1: { kind: 'PORT', portId: 'sq_tank_1' },
    sq_tank_2: { kind: 'PORT', portId: 'sq_tank_2' },
    sq_tank_3: { kind: 'PORT', portId: 'sq_tank_3' },
    btn_estop: { kind: 'PORT', portId: 'btn_estop' },
  },
  demoStOutputMap: {
    km_right: { kind: 'PORT', portId: 'km_right' },
    km_left: { kind: 'PORT', portId: 'km_left' },
    km_down: { kind: 'PORT', portId: 'km_down' },
    km_up: { kind: 'PORT', portId: 'km_up' },
    lamp_plating: { kind: 'PORT', portId: 'lamp_plating' },
  },
  createRuntime(): AutomationSceneRuntime {
    const trolleyX = new LinearActuatorTrait({ id: 'trolley_x', maxM: 3.0, speedMps: 1.4, initialPositionM: 0 })
    const hoistZ = new LinearActuatorTrait({ id: 'hoist_z', maxM: 0.6, speedMps: 0.9, initialPositionM: 0 })
    const emitter = new VisualEmitterTrait({
      id: 'plating_gantry_io',
      channelIds: ['km_right', 'km_left', 'km_down', 'km_up', 'lamp_plating'],
    })
    const safety = new SafetyRuleMonitorTrait('a17_safety')
    const controls: Record<string, number | boolean> = { btn_start: true, btn_stop: false, btn_estop: false }

    let simTime = 0
    let lastTick = 0
    let completedCycles = 0
    let dippedMask = 0

    const atPos = (target: number) => Math.abs(trolleyX.positionM - target) <= 0.04

    return {
      definition: A17_DEF,
      reset() {
        trolleyX.reset(0)
        hoistZ.reset(0)
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        completedCycles = 0
        dippedMask = 0
        controls.btn_start = true
        controls.btn_stop = false
        controls.btn_estop = false
      },
      setOperatorControl(id, value) {
        controls[id] = value
      },
      getOperatorControls() {
        return { ...controls }
      },
      step(dt, tick, io) {
        simTime += dt
        lastTick = tick

        const right = Boolean(io.doValues.km_right)
        const left = Boolean(io.doValues.km_left)
        const down = Boolean(io.doValues.km_down)
        const up = Boolean(io.doValues.km_up)

        trolleyX.step(dt, { extend: right, retract: left })
        hoistZ.step(dt, { extend: down, retract: up })

        safety.evaluate('plating_trolley_collision', (right || left) && !hoistZ.atMinLimit, {
          severity: 'error',
          message: '电镀行车撞槽告警：吊钩未升至上限位即驱动行车横移！',
          tick,
        })
        safety.evaluate(
          'plating_dual_coil_conflict',
          (right && left) || (down && up) || (Boolean(controls.btn_estop) && (right || left || down || up)),
          {
            severity: 'error',
            message: '电镀行车互锁/急停违章：双向接触器同时吸合或急停期间未切断动力输出！',
            tick,
          },
        )

        const sqHome = atPos(0)
        const sqT1 = atPos(1.0)
        const sqT2 = atPos(2.0)
        const sqT3 = atPos(3.0)

        if (hoistZ.atMaxLimit) {
          if (sqT1) dippedMask |= 1
          if (sqT2) dippedMask |= 2
          if (sqT3) dippedMask |= 4
        }
        if (sqHome && hoistZ.atMinLimit && dippedMask === 7) {
          completedCycles += 1
          dippedMask = 0
        }

        emitter.setChannel('km_right', right)
        emitter.setChannel('km_left', left)
        emitter.setChannel('km_down', down)
        emitter.setChannel('km_up', up)
        emitter.setChannel('lamp_plating', Boolean(io.doValues.lamp_plating))

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            sq_up: hoistZ.atMinLimit,
            sq_down: hoistZ.atMaxLimit,
            sq_home: sqHome,
            sq_tank_1: sqT1,
            sq_tank_2: sqT2,
            sq_tank_3: sqT3,
            btn_estop: Boolean(controls.btn_estop),
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        const tankIdx = Math.round(trolleyX.positionM)
        const tankNames = ['原位装卸区', '1# 除油槽', '2# 水洗槽', '3# 电镀槽']
        return {
          sceneId: 'A-17',
          title: A17_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [],
          actuators: [trolleyX.snapshot(), hoistZ.snapshot()],
          sensors: [],
          tanks: [],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel: `${tankNames[tankIdx] ?? '运行中'} · ${hoistZ.atMaxLimit ? '浸液处理' : hoistZ.atMinLimit ? '高位横移' : '升降中'} (已完成 ${completedCycles} 槽次)`,
            platingTankIndex: tankIdx,
            armXNorm: Number((trolleyX.positionM / trolleyX.maxM).toFixed(3)),
            armZNorm: Number((hoistZ.positionM / hoistZ.maxM).toFixed(3)),
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-18: 自动送料小车控制实训 (10 DI / 7 DO)                                    */
/* ========================================================================== */

const A18_ST_SOURCE = `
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
`.trim()

export const A18_DEF: BenchmarkSceneDefinition = {
  id: 'A-18',
  title: '自动送料小车控制实训',
  category: 'motion',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '系统启动 SB0' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '系统停止 SB5' },
    { portId: 'sb_call_1', direction: 'DI', upiChannel: 2, label: '1#装料站呼叫 SB1' },
    { portId: 'sb_call_2', direction: 'DI', upiChannel: 3, label: '2#工位呼叫 SB2' },
    { portId: 'sb_call_3', direction: 'DI', upiChannel: 4, label: '3#工位呼叫 SB3' },
    { portId: 'sb_call_4', direction: 'DI', upiChannel: 5, label: '4#工位呼叫 SB4' },
    { portId: 'sq_pos_1', direction: 'DI', upiChannel: 6, label: '1#工位行程开关 SQ1' },
    { portId: 'sq_pos_2', direction: 'DI', upiChannel: 7, label: '2#工位行程开关 SQ2' },
    { portId: 'sq_pos_3', direction: 'DI', upiChannel: 8, label: '3#工位行程开关 SQ3' },
    { portId: 'sq_pos_4', direction: 'DI', upiChannel: 9, label: '4#工位行程开关 SQ4' },
    { portId: 'km_right', direction: 'DO', upiChannel: 0, label: '小车右行接触器 KM1' },
    { portId: 'km_left', direction: 'DO', upiChannel: 1, label: '小车左行接触器 KM2' },
    { portId: 'yv_load_gate', direction: 'DO', upiChannel: 2, label: '装料仓门电磁阀 YV1' },
    { portId: 'yv_unload_gate', direction: 'DO', upiChannel: 3, label: '卸料仓门电磁阀 YV2' },
    { portId: 'lamp_moving', direction: 'DO', upiChannel: 4, label: '运行指示灯 HL1' },
    { portId: 'lamp_arrived', direction: 'DO', upiChannel: 5, label: '到位装卸灯 HL2' },
    { portId: 'lamp_alarm', direction: 'DO', upiChannel: 6, label: '联锁故障灯 HL3' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_start', label: '启动小车调度', kind: 'toggle', defaultValue: true },
    { id: 'btn_stop', label: '急停小车', kind: 'momentary', defaultValue: false },
    { id: 'auto_call_demo', label: '自动巡回呼叫示范', kind: 'toggle', defaultValue: true },
    { id: 'sb_call_1', label: '呼叫 1# 装料站', kind: 'momentary', defaultValue: false },
    { id: 'sb_call_2', label: '呼叫 2# 卸料工位', kind: 'momentary', defaultValue: false },
    { id: 'sb_call_3', label: '呼叫 3# 卸料工位', kind: 'momentary', defaultValue: false },
    { id: 'sb_call_4', label: '呼叫 4# 卸料工位', kind: 'momentary', defaultValue: false },
  ],
  demoStSource: A18_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    sb_call_1: { kind: 'PORT', portId: 'sb_call_1' },
    sb_call_2: { kind: 'PORT', portId: 'sb_call_2' },
    sb_call_3: { kind: 'PORT', portId: 'sb_call_3' },
    sb_call_4: { kind: 'PORT', portId: 'sb_call_4' },
    sq_pos_1: { kind: 'PORT', portId: 'sq_pos_1' },
    sq_pos_2: { kind: 'PORT', portId: 'sq_pos_2' },
    sq_pos_3: { kind: 'PORT', portId: 'sq_pos_3' },
    sq_pos_4: { kind: 'PORT', portId: 'sq_pos_4' },
  },
  demoStOutputMap: {
    km_right: { kind: 'PORT', portId: 'km_right' },
    km_left: { kind: 'PORT', portId: 'km_left' },
    yv_load_gate: { kind: 'PORT', portId: 'yv_load_gate' },
    yv_unload_gate: { kind: 'PORT', portId: 'yv_unload_gate' },
    lamp_moving: { kind: 'PORT', portId: 'lamp_moving' },
    lamp_arrived: { kind: 'PORT', portId: 'lamp_arrived' },
    lamp_alarm: { kind: 'PORT', portId: 'lamp_alarm' },
  },
  createRuntime(): AutomationSceneRuntime {
    const cartX = new LinearActuatorTrait({ id: 'cart_x', maxM: 3.0, speedMps: 1.5, initialPositionM: 0 })
    const emitter = new VisualEmitterTrait({
      id: 'cart_io',
      channelIds: ['km_right', 'km_left', 'yv_load_gate', 'yv_unload_gate', 'lamp_moving', 'lamp_arrived', 'lamp_alarm'],
    })
    const safety = new SafetyRuleMonitorTrait('a18_safety')
    const controls: Record<string, number | boolean> = {
      btn_start: true,
      btn_stop: false,
      auto_call_demo: true,
      sb_call_1: false,
      sb_call_2: false,
      sb_call_3: false,
      sb_call_4: false,
    }
    const callSeq = [3, 1, 4, 2]
    let seqIdx = 0
    let simTime = 0
    let lastTick = 0
    let completedCycles = 0
    let prevGateOpen = false

    const atStation = (idx: number) => Math.abs(cartX.positionM - (idx - 1)) <= 0.04

    return {
      definition: A18_DEF,
      reset() {
        cartX.reset(0)
        emitter.reset()
        safety.reset()
        seqIdx = 0
        simTime = 0
        lastTick = 0
        completedCycles = 0
        prevGateOpen = false
        controls.btn_start = true
        controls.btn_stop = false
        controls.auto_call_demo = true
        controls.sb_call_1 = false
        controls.sb_call_2 = false
        controls.sb_call_3 = false
        controls.sb_call_4 = false
      },
      setOperatorControl(id, value) {
        controls[id] = value
      },
      getOperatorControls() {
        return { ...controls }
      },
      step(dt, tick, io) {
        simTime += dt
        lastTick = tick

        const right = Boolean(io.doValues.km_right)
        const left = Boolean(io.doValues.km_left)
        const loadGate = Boolean(io.doValues.yv_load_gate)
        const unloadGate = Boolean(io.doValues.yv_unload_gate)
        const gateOpen = loadGate || unloadGate

        cartX.step(dt, { extend: right, retract: left })

        safety.evaluate('cart_dual_direction_short', right && left, {
          severity: 'error',
          message: '小车正反转互锁冲突：左行与右行接触器同时吸合造成电源短路！',
          tick,
        })
        safety.evaluate('cart_move_gate_open', (right || left) && gateOpen, {
          severity: 'error',
          message: '小车洒料撞门告警：装/卸料仓门开启状态下强行启动小车行走！',
          tick,
        })

        if (prevGateOpen && !gateOpen) {
          completedCycles += 1
          seqIdx = (seqIdx + 1) % callSeq.length
        }
        prevGateOpen = gateOpen

        let c1 = Boolean(controls.sb_call_1)
        let c2 = Boolean(controls.sb_call_2)
        let c3 = Boolean(controls.sb_call_3)
        let c4 = Boolean(controls.sb_call_4)
        if (Boolean(controls.auto_call_demo) && !c1 && !c2 && !c3 && !c4 && !gateOpen && !right && !left) {
          const desired = callSeq[seqIdx]!
          c1 = desired === 1
          c2 = desired === 2
          c3 = desired === 3
          c4 = desired === 4
        }

        emitter.setChannel('km_right', right)
        emitter.setChannel('km_left', left)
        emitter.setChannel('yv_load_gate', loadGate)
        emitter.setChannel('yv_unload_gate', unloadGate)
        emitter.setChannel('lamp_moving', Boolean(io.doValues.lamp_moving))
        emitter.setChannel('lamp_arrived', Boolean(io.doValues.lamp_arrived))
        emitter.setChannel('lamp_alarm', Boolean(io.doValues.lamp_alarm))

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            sb_call_1: c1,
            sb_call_2: c2,
            sb_call_3: c3,
            sb_call_4: c4,
            sq_pos_1: atStation(1),
            sq_pos_2: atStation(2),
            sq_pos_3: atStation(3),
            sq_pos_4: atStation(4),
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        const station = Math.round(cartX.positionM) + 1
        return {
          sceneId: 'A-18',
          title: A18_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [],
          actuators: [cartX.snapshot()],
          sensors: [],
          tanks: [],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel: emitter.channels.yv_unload_gate
              ? `${station}# 工位卸料中 (完成 ${completedCycles} 趟)`
              : emitter.channels.yv_load_gate
                ? `1# 站装料中 (完成 ${completedCycles} 趟)`
                : emitter.channels.km_right
                  ? `向右驶向目标工位 (当前近 ${station}#)`
                  : emitter.channels.km_left
                    ? `向左驶向目标工位 (当前近 ${station}#)`
                    : `停靠 ${station}# 工位待命`,
            cartStation: station,
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-20: 自动装箱生产线控制实训 (6 DI / 5 DO)                                   */
/* ========================================================================== */

const A20_ST_SOURCE = `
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

IF running THEN
  CASE step OF
    0: (* Convey empty carton into filling zone *)
      km_box_belt := TRUE;
      yv_box_stopper := TRUE;
      IF sq_box_ready THEN
        item_cnt := 0;
        step := 1;
      END_IF;
    1: (* Stop carton belt, hold stopper, run upper product belt until 6 items *)
      yv_box_stopper := TRUE;
      km_prod_belt := TRUE;
      IF sq_product_drop AND NOT prev_drop THEN
        item_cnt := item_cnt + 1;
      END_IF;
      IF item_cnt >= 6 THEN
        step := 2;
      END_IF;
    2: (* Release stopper & convey full box to exit *)
      lamp_box_full := TRUE;
      km_box_belt := TRUE;
      IF sq_box_exit THEN
        step := 0;
        item_cnt := 0;
      END_IF;
  END_CASE;
END_IF;
prev_drop := sq_product_drop;
END_PROGRAM
`.trim()

export const A20_DEF: BenchmarkSceneDefinition = {
  id: 'A-20',
  title: '自动装箱生产线控制实训',
  category: 'motion',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '启动装箱线 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '停止装箱线 SB2' },
    { portId: 'sq_box_ready', direction: 'DI', upiChannel: 2, label: '空纸箱到位光电 SQ1' },
    { portId: 'sq_product_drop', direction: 'DI', upiChannel: 3, label: '产品落箱计数光电 SQ2' },
    { portId: 'sq_box_exit', direction: 'DI', upiChannel: 4, label: '满箱送出光电 SQ3' },
    { portId: 'btn_reset', direction: 'DI', upiChannel: 5, label: '计数清零复位 SB3' },
    { portId: 'km_box_belt', direction: 'DO', upiChannel: 0, label: '下层纸箱输送带 KM1' },
    { portId: 'km_prod_belt', direction: 'DO', upiChannel: 1, label: '上层产品输送带 KM2' },
    { portId: 'yv_box_stopper', direction: 'DO', upiChannel: 2, label: '空箱阻挡定位缸 YV1' },
    { portId: 'lamp_box_full', direction: 'DO', upiChannel: 3, label: '满箱放行指示灯 HL1' },
    { portId: 'lamp_run', direction: 'DO', upiChannel: 4, label: '运行指示灯 HL2' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_start', label: '启动自动装箱 SB1', kind: 'toggle', defaultValue: true },
    { id: 'btn_stop', label: '停止装箱线 SB2', kind: 'momentary', defaultValue: false },
    { id: 'btn_reset', label: '清零复位 SB3', kind: 'momentary', defaultValue: false },
  ],
  demoStSource: A20_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    sq_box_ready: { kind: 'PORT', portId: 'sq_box_ready' },
    sq_product_drop: { kind: 'PORT', portId: 'sq_product_drop' },
    sq_box_exit: { kind: 'PORT', portId: 'sq_box_exit' },
    btn_reset: { kind: 'PORT', portId: 'btn_reset' },
  },
  demoStOutputMap: {
    km_box_belt: { kind: 'PORT', portId: 'km_box_belt' },
    km_prod_belt: { kind: 'PORT', portId: 'km_prod_belt' },
    yv_box_stopper: { kind: 'PORT', portId: 'yv_box_stopper' },
    lamp_box_full: { kind: 'PORT', portId: 'lamp_box_full' },
    lamp_run: { kind: 'PORT', portId: 'lamp_run' },
  },
  createRuntime(): AutomationSceneRuntime {
    const prodBelt = new ConveyorBeltTrait({ id: 'upper_prod_belt', lengthM: 1.2, nominalSpeedMps: 0.95 })
    const boxBelt = new ConveyorBeltTrait({ id: 'lower_box_belt', lengthM: 1.8, nominalSpeedMps: 0.85 })
    const stopper = new LinearActuatorTrait({ id: 'box_stopper', maxM: 0.15, speedMps: 1.5 })
    const sBoxReady = new ProximitySensorTrait({ id: 'sq_box_ready' })
    const sDrop = new ProximitySensorTrait({ id: 'sq_product_drop' })
    const sExit = new ProximitySensorTrait({ id: 'sq_box_exit' })
    const emitter = new VisualEmitterTrait({
      id: 'packing_line_io',
      channelIds: ['km_box_belt', 'km_prod_belt', 'yv_box_stopper', 'lamp_box_full', 'lamp_run'],
    })
    const safety = new SafetyRuleMonitorTrait('a20_safety')
    const controls: Record<string, number | boolean> = { btn_start: true, btn_stop: false, btn_reset: false }

    let simTime = 0
    let lastTick = 0
    let completedCycles = 0
    let itemsInBox = 0
    let prodFeedTimer = 0
    let dropPulseTimer = 0
    let spillOccurred = false

    return {
      definition: A20_DEF,
      reset() {
        prodBelt.reset()
        boxBelt.reset()
        stopper.reset(0)
        sBoxReady.reset()
        sDrop.reset()
        sExit.reset()
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        completedCycles = 0
        itemsInBox = 0
        prodFeedTimer = 0
        dropPulseTimer = 0
        spillOccurred = false
        controls.btn_start = true
        controls.btn_stop = false
        controls.btn_reset = false
      },
      setOperatorControl(id, value) {
        controls[id] = value
      },
      getOperatorControls() {
        return { ...controls }
      },
      step(dt, tick, io) {
        simTime += dt
        lastTick = tick

        const runBox = Boolean(io.doValues.km_box_belt)
        const runProd = Boolean(io.doValues.km_prod_belt)
        const stopCyl = Boolean(io.doValues.yv_box_stopper)

        stopper.step(dt, { extend: stopCyl, retract: !stopCyl })

        // Spawn empty carton if lower belt is empty
        if (runBox && boxBelt.items.length === 0) {
          boxBelt.spawnItem(0.1, 0.28)
          itemsInBox = 0
          spillOccurred = false
        }

        // Move lower carton; clamp at 0.85m filling dock when stopper is extended
        const boxAtDock = boxBelt.hasItemInWindow(0.8, 0.92)
        const boxCanMove = runBox && !(stopCyl && boxAtDock)
        const boxRes = boxBelt.step(dt, { run: boxCanMove }, null)
        if (boxRes.dischargedCount > 0 && itemsInBox >= 6) {
          completedCycles += 1
          itemsInBox = 0
        }

        // Feed upper product items every 0.35s while product belt runs
        if (runProd) {
          prodFeedTimer += dt
          if (prodFeedTimer >= 0.35) {
            prodFeedTimer = 0
            prodBelt.spawnItem(0.08, 0.14)
          }
        }
        const prodRes = prodBelt.step(dt, { run: runProd }, null)
        if (prodRes.dischargedCount > 0) {
          dropPulseTimer = 0.12
          if (boxAtDock && !boxCanMove) {
            itemsInBox += prodRes.dischargedCount
          } else {
            spillOccurred = true
          }
        }
        if (dropPulseTimer > 0) dropPulseTimer = Math.max(0, dropPulseTimer - dt)

        const readyHit = sBoxReady.sample(boxAtDock, dt)
        const dropHit = sDrop.sample(dropPulseTimer > 0, dt)
        const exitHit = sExit.sample(boxBelt.hasItemInWindow(1.56, 1.8), dt)

        safety.evaluate('packing_drop_without_box', spillOccurred, {
          severity: 'error',
          message: '漏装散落告警：下层无空纸箱到位停稳时上层产品从落料口掉出！',
          tick,
        })
        safety.evaluate('packing_box_overflow', itemsInBox > 6, {
          severity: 'error',
          message: '装箱溢出告警：当前纸箱装入件数超过额定 6 件上限！',
          tick,
        })

        emitter.setChannel('km_box_belt', runBox)
        emitter.setChannel('km_prod_belt', runProd)
        emitter.setChannel('yv_box_stopper', stopCyl)
        emitter.setChannel('lamp_box_full', Boolean(io.doValues.lamp_box_full))
        emitter.setChannel('lamp_run', Boolean(io.doValues.lamp_run))

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            sq_box_ready: readyHit,
            sq_product_drop: dropHit,
            sq_box_exit: exitHit,
            btn_reset: Boolean(controls.btn_reset),
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        return {
          sceneId: 'A-20',
          title: A20_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [prodBelt.snapshot(), boxBelt.snapshot()],
          actuators: [stopper.snapshot()],
          sensors: [sBoxReady.snapshot(), sDrop.snapshot(), sExit.snapshot()],
          tanks: [],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel: `当前箱内 ${itemsInBox}/6 件 · 累计满箱 ${completedCycles} 箱`,
            packedBoxCount: completedCycles,
            itemsInCurrentBox: itemsInBox,
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}
