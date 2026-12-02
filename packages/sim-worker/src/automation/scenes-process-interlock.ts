import {
  FluidThermalTankTrait,
  LinearActuatorTrait,
  SafetyRuleMonitorTrait,
  VisualEmitterTrait,
} from './behavior-traits'
import type { AutomationSceneRuntime, BenchmarkSceneDefinition } from './benchmark-scenes'

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    clamp(Math.round(n), 0, 255)
      .toString(16)
      .padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

/* ========================================================================== */
/* A-08: 多种液体混合 (6 DI / 5 DO)                                            */
/* ========================================================================== */

const A08_ST_SOURCE = `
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
`.trim()

export const A08_DEF: BenchmarkSceneDefinition = {
  id: 'A-08',
  title: '多种液体混合',
  category: 'process',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '配料启动按钮 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '紧急停止按钮 SB0' },
    { portId: 'sq_lvl_low', direction: 'DI', upiChannel: 2, label: '低液位电极 SL1 (≥28%)' },
    { portId: 'sq_lvl_mid', direction: 'DI', upiChannel: 3, label: '中液位电极 SL2 (≥60%)' },
    { portId: 'sq_lvl_high', direction: 'DI', upiChannel: 4, label: '高液位电极 SL3 (≥88%)' },
    { portId: 'btn_reset', direction: 'DI', upiChannel: 5, label: '批次复位按钮 SB2' },
    { portId: 'yv_liquid_a', direction: 'DO', upiChannel: 0, label: 'A 液进料电磁阀 YV1' },
    { portId: 'yv_liquid_b', direction: 'DO', upiChannel: 1, label: 'B 液进料电磁阀 YV2' },
    { portId: 'yv_liquid_c', direction: 'DO', upiChannel: 2, label: 'C 液进料电磁阀 YV3' },
    { portId: 'km_mixer', direction: 'DO', upiChannel: 3, label: '搅拌电机接触器 KM1' },
    { portId: 'yv_drain', direction: 'DO', upiChannel: 4, label: '放料排放电磁阀 YV4' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_start', label: '启动混料 SB1', kind: 'momentary', defaultValue: false },
    { id: 'btn_stop', label: '停止 SB0', kind: 'toggle', defaultValue: false },
    { id: 'btn_reset', label: '复位 SB2', kind: 'momentary', defaultValue: false },
  ],
  demoStSource: A08_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    sq_lvl_low: { kind: 'PORT', portId: 'sq_lvl_low' },
    sq_lvl_mid: { kind: 'PORT', portId: 'sq_lvl_mid' },
    sq_lvl_high: { kind: 'PORT', portId: 'sq_lvl_high' },
    btn_reset: { kind: 'PORT', portId: 'btn_reset' },
  },
  demoStOutputMap: {
    yv_liquid_a: { kind: 'PORT', portId: 'yv_liquid_a' },
    yv_liquid_b: { kind: 'PORT', portId: 'yv_liquid_b' },
    yv_liquid_c: { kind: 'PORT', portId: 'yv_liquid_c' },
    km_mixer: { kind: 'PORT', portId: 'km_mixer' },
    yv_drain: { kind: 'PORT', portId: 'yv_drain' },
  },
  createRuntime(): AutomationSceneRuntime {
    const tank = new FluidThermalTankTrait({
      id: 'mixing_tank',
      capacityLiters: 100,
      initialLevelLiters: 0,
      initialTempC: 24,
      ambientTempC: 24,
    })
    const emitter = new VisualEmitterTrait({
      id: 'a08_panel',
      channelIds: ['yv_liquid_a', 'yv_liquid_b', 'yv_liquid_c', 'km_mixer', 'yv_drain'],
    })
    const safety = new SafetyRuleMonitorTrait('a08_safety')
    const controls: Record<string, number | boolean> = {
      btn_start: false,
      btn_stop: false,
      btn_reset: false,
    }
    let simTime = 0
    let lastTick = 0
    let volA = 0
    let volB = 0
    let volC = 0
    let reachedHigh = false
    let mixedCurrentBatch = false
    let completedCycles = 0

    const computeMixHex = (): string => {
      const total = volA + volB + volC
      if (total <= 0.5) return '#38bdf8'
      // A: cobalt blue (#2563eb), B: amber (#f59e0b), C: emerald (#10b981)
      const r = (volA * 37 + volB * 245 + volC * 16) / total
      const g = (volA * 99 + volB * 158 + volC * 185) / total
      const b = (volA * 235 + volB * 11 + volC * 129) / total
      return rgbToHex(r, g, b)
    }

    return {
      definition: A08_DEF,
      reset() {
        tank.reset()
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        volA = 0
        volB = 0
        volC = 0
        reachedHigh = false
        mixedCurrentBatch = false
        completedCycles = 0
        controls.btn_start = false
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

        const yvA = Boolean(io.doValues.yv_liquid_a)
        const yvB = Boolean(io.doValues.yv_liquid_b)
        const yvC = Boolean(io.doValues.yv_liquid_c)
        const mixer = Boolean(io.doValues.km_mixer)
        const drain = Boolean(io.doValues.yv_drain)

        const anyInlet = yvA || yvB || yvC
        const inflowRate = (yvA ? 26 : 0) + (yvB ? 26 : 0) + (yvC ? 26 : 0)
        const outflowRate = drain ? 42 : 0

        if (yvA && tank.levelLiters < 100) volA += 26 * dt
        if (yvB && tank.levelLiters < 100) volB += 26 * dt
        if (yvC && tank.levelLiters < 100) volC += 26 * dt

        tank.step(dt, {
          inflowLitersPerSec: inflowRate,
          outflowLitersPerSec: outflowRate,
          heaterKw: mixer ? 0.5 : 0,
        })

        // Scale stored species proportionally on drain
        const currentL = tank.levelLiters
        const speciesSum = volA + volB + volC
        if (currentL <= 0.1) {
          volA = 0
          volB = 0
          volC = 0
        } else if (speciesSum > 0.1) {
          const ratio = currentL / speciesSum
          volA *= ratio
          volB *= ratio
          volC *= ratio
        }

        const overflow = currentL >= 99.5 && anyInlet
        const dryMix = mixer && currentL < 10
        const inletDrainConflict = anyInlet && drain

        safety.evaluate('mix_tank_overflow', overflow, {
          severity: 'error',
          message: '混料罐溢流告警：液位已达上限，进料电磁阀未及时关闭！',
          tick,
        })
        safety.evaluate('mixer_dry_run', dryMix, {
          severity: 'error',
          message: '搅拌电机干转故障：液位低于安全搅拌线禁止启动搅拌桨！',
          tick,
        })
        safety.evaluate('mix_inlet_drain_conflict', inletDrainConflict, {
          severity: 'warning',
          message: '进料阀与排料阀同时开启，存在跑料风险！',
          tick,
        })

        const sqLow = currentL >= 28
        const sqMid = currentL >= 60
        const sqHigh = currentL >= 88
        if (sqHigh) reachedHigh = true
        if (mixer && reachedHigh) mixedCurrentBatch = true
        if (mixedCurrentBatch && drain && currentL <= 2) {
          completedCycles += 1
          reachedHigh = false
          mixedCurrentBatch = false
        }

        emitter.setChannel('yv_liquid_a', yvA)
        emitter.setChannel('yv_liquid_b', yvB)
        emitter.setChannel('yv_liquid_c', yvC)
        emitter.setChannel('km_mixer', mixer)
        emitter.setChannel('yv_drain', drain)

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            sq_lvl_low: sqLow,
            sq_lvl_mid: sqMid,
            sq_lvl_high: sqHigh,
            btn_reset: Boolean(controls.btn_reset),
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        const levelPct = Number(tank.levelLiters.toFixed(1))
        const mixHex = computeMixHex()
        const phaseLabel = emitter.getChannel('yv_liquid_a')
          ? '注入 A 液'
          : emitter.getChannel('yv_liquid_b')
            ? '注入 B 液'
            : emitter.getChannel('yv_liquid_c')
              ? '注入 C 液'
              : emitter.getChannel('km_mixer')
                ? '多液搅拌均化中'
                : emitter.getChannel('yv_drain')
                  ? '成品放料排空'
                  : '配料罐待机'
        return {
          sceneId: 'A-08',
          title: A08_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [],
          actuators: [],
          sensors: [],
          tanks: [tank.snapshot()],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel,
            towerLevelPct: levelPct,
            mixColorHex: mixHex,
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-12: 音乐喷泉 (5 DI, 1 AI / 9 DO)                                          */
/* ========================================================================== */

const A12_ST_SOURCE = `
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
    (* Crown static blossom *)
    yv_jet_center := TRUE;
    yv_jet_outer := TRUE;
    hl_rgb_b := TRUE;
    hl_rgb_g := hl_beat_accent;
  ELSIF sel_mode_b AND (NOT sel_mode_a) THEN
    (* Audio-level responsive fountain *)
    yv_jet_center := TRUE;
    yv_jet_inner := ai_audio_env > 6500;
    yv_jet_mid := ai_audio_env > 13000;
    yv_jet_outer := ai_audio_env > 19000;
    hl_rgb_r := yv_jet_outer;
    hl_rgb_g := yv_jet_mid;
    hl_rgb_b := TRUE;
  ELSE
    (* Automatic 4-beat symphony ripple *)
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
`.trim()

export const A12_DEF: BenchmarkSceneDefinition = {
  id: 'A-12',
  title: '音乐喷泉',
  category: 'process',
  includesHmi: false,
  hasAnalog: true,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '喷泉启动按钮 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '喷泉停止按钮 SB0' },
    { portId: 'sel_mode_a', direction: 'DI', upiChannel: 2, label: '水型选择位 A (皇冠水型)' },
    { portId: 'sel_mode_b', direction: 'DI', upiChannel: 3, label: '水型选择位 B (律动声控)' },
    { portId: 'sq_pool_low', direction: 'DI', upiChannel: 4, label: '水池欠水位开关 SL0' },
    { portId: 'ai_audio_env', direction: 'AI', upiChannel: 0, label: '音频节奏包络输入 0..10V' },
    { portId: 'km_pump_main', direction: 'DO', upiChannel: 0, label: '喷泉主水泵接触器 KM1' },
    { portId: 'yv_jet_center', direction: 'DO', upiChannel: 1, label: '中心主喷嘴电磁阀 YV1' },
    { portId: 'yv_jet_inner', direction: 'DO', upiChannel: 2, label: '内环喷嘴电磁阀 YV2' },
    { portId: 'yv_jet_mid', direction: 'DO', upiChannel: 3, label: '中环喷嘴电磁阀 YV3' },
    { portId: 'yv_jet_outer', direction: 'DO', upiChannel: 4, label: '外环花篮喷嘴阀 YV4' },
    { portId: 'hl_rgb_r', direction: 'DO', upiChannel: 5, label: '水下彩色射灯-红' },
    { portId: 'hl_rgb_g', direction: 'DO', upiChannel: 6, label: '水下彩色射灯-绿' },
    { portId: 'hl_rgb_b', direction: 'DO', upiChannel: 7, label: '水下彩色射灯-蓝' },
    { portId: 'hl_beat_accent', direction: 'DO', upiChannel: 8, label: '强拍频闪追光灯' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_start', label: '启动喷泉 SB1', kind: 'momentary', defaultValue: false },
    { id: 'btn_stop', label: '停止喷泉 SB0', kind: 'toggle', defaultValue: false },
    { id: 'sel_mode_a', label: '皇冠水型模式', kind: 'toggle', defaultValue: false },
    { id: 'sel_mode_b', label: '声控律动模式', kind: 'toggle', defaultValue: false },
    { id: 'low_pool_fault', label: '模拟水池缺水故障', kind: 'toggle', defaultValue: false },
  ],
  demoStSource: A12_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    sel_mode_a: { kind: 'PORT', portId: 'sel_mode_a' },
    sel_mode_b: { kind: 'PORT', portId: 'sel_mode_b' },
    sq_pool_low: { kind: 'PORT', portId: 'sq_pool_low' },
    ai_audio_env: { kind: 'PORT', portId: 'ai_audio_env' },
  },
  demoStOutputMap: {
    km_pump_main: { kind: 'PORT', portId: 'km_pump_main' },
    yv_jet_center: { kind: 'PORT', portId: 'yv_jet_center' },
    yv_jet_inner: { kind: 'PORT', portId: 'yv_jet_inner' },
    yv_jet_mid: { kind: 'PORT', portId: 'yv_jet_mid' },
    yv_jet_outer: { kind: 'PORT', portId: 'yv_jet_outer' },
    hl_rgb_r: { kind: 'PORT', portId: 'hl_rgb_r' },
    hl_rgb_g: { kind: 'PORT', portId: 'hl_rgb_g' },
    hl_rgb_b: { kind: 'PORT', portId: 'hl_rgb_b' },
    hl_beat_accent: { kind: 'PORT', portId: 'hl_beat_accent' },
  },
  createRuntime(): AutomationSceneRuntime {
    const pool = new FluidThermalTankTrait({
      id: 'fountain_pool',
      capacityLiters: 100,
      initialLevelLiters: 82,
      initialTempC: 20,
      ambientTempC: 20,
    })
    const emitter = new VisualEmitterTrait({
      id: 'fountain_lights',
      channelIds: [
        'km_pump_main',
        'yv_jet_center',
        'yv_jet_inner',
        'yv_jet_mid',
        'yv_jet_outer',
        'hl_rgb_r',
        'hl_rgb_g',
        'hl_rgb_b',
        'hl_beat_accent',
      ],
    })
    const safety = new SafetyRuleMonitorTrait('a12_safety')
    const controls: Record<string, number | boolean> = {
      btn_start: false,
      btn_stop: false,
      sel_mode_a: false,
      sel_mode_b: false,
      low_pool_fault: false,
    }
    let simTime = 0
    let lastTick = 0
    let jets: [number, number, number, number] = [0, 0, 0, 0]
    let deadheadTimer = 0
    let seenFullBlossom = false
    let completedCycles = 0

    return {
      definition: A12_DEF,
      reset() {
        pool.reset()
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        jets = [0, 0, 0, 0]
        deadheadTimer = 0
        seenFullBlossom = false
        completedCycles = 0
        controls.btn_start = false
        controls.btn_stop = false
        controls.sel_mode_a = false
        controls.sel_mode_b = false
        controls.low_pool_fault = false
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

        const pump = Boolean(io.doValues.km_pump_main)
        const v0 = Boolean(io.doValues.yv_jet_center)
        const v1 = Boolean(io.doValues.yv_jet_inner)
        const v2 = Boolean(io.doValues.yv_jet_mid)
        const v3 = Boolean(io.doValues.yv_jet_outer)
        const lowFault = Boolean(controls.low_pool_fault)

        // Maintain healthy 82L unless operator injects low-pool fault
        if (lowFault) {
          pool.step(dt, { outflowLitersPerSec: 120, inflowLitersPerSec: 0 })
        } else {
          const refill = pool.levelLiters < 82 ? (82 - pool.levelLiters) * 4 : 0
          pool.step(dt, { inflowLitersPerSec: refill, outflowLitersPerSec: 0 })
        }

        const poolLow = pool.levelLiters < 15 || lowFault
        const anyNozzle = v0 || v1 || v2 || v3
        if (pump && !anyNozzle) {
          deadheadTimer += dt
        } else {
          deadheadTimer = 0
        }

        safety.evaluate('fountain_dry_pump', pump && poolLow, {
          severity: 'error',
          message: '喷泉主泵干转保护：水池缺水严禁启动主水泵！',
          tick,
        })
        safety.evaluate('fountain_pump_deadhead', deadheadTimer > 0.6, {
          severity: 'warning',
          message: '喷泉主泵闷泵憋压警告：全部喷嘴关闭超过 0.6s 仍开启主泵！',
          tick,
        })

        // Synthetic musical beat envelope (0.15..0.95)
        const audioEnv = clamp(
          0.5 + 0.35 * Math.sin(simTime * 3.8) + 0.15 * Math.sin(simTime * 8.4),
          0.08,
          0.98,
        )
        const gain = pump && !poolLow ? 0.55 + 0.45 * audioEnv : 0
        const targets: [number, number, number, number] = [
          v0 ? gain : 0,
          v1 ? gain * 0.88 : 0,
          v2 ? gain * 0.76 : 0,
          v3 ? gain * 0.68 : 0,
        ]
        for (let i = 0; i < 4; i++) {
          const delta = (targets[i]! - jets[i]!) * Math.min(1, dt * 8)
          jets[i] = Number(clamp(jets[i]! + delta, 0, 1).toFixed(3))
        }

        if (pump && v0 && v1 && v2 && v3) {
          seenFullBlossom = true
        } else if (seenFullBlossom && pump && v0 && !v1 && !v2 && !v3) {
          completedCycles += 1
          seenFullBlossom = false
        }

        emitter.setChannel('km_pump_main', pump)
        emitter.setChannel('yv_jet_center', v0)
        emitter.setChannel('yv_jet_inner', v1)
        emitter.setChannel('yv_jet_mid', v2)
        emitter.setChannel('yv_jet_outer', v3)
        emitter.setChannel('hl_rgb_r', Boolean(io.doValues.hl_rgb_r))
        emitter.setChannel('hl_rgb_g', Boolean(io.doValues.hl_rgb_g))
        emitter.setChannel('hl_rgb_b', Boolean(io.doValues.hl_rgb_b))
        emitter.setChannel('hl_beat_accent', Boolean(io.doValues.hl_beat_accent))

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            sel_mode_a: Boolean(controls.sel_mode_a),
            sel_mode_b: Boolean(controls.sel_mode_b),
            sq_pool_low: poolLow,
          },
          aiNormalized: {
            ai_audio_env: audioEnv,
          },
        }
      },
      snapshot() {
        const activeCount = [0, 1, 2, 3].filter((i) => jets[i]! > 0.1).length
        return {
          sceneId: 'A-12',
          title: A12_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [],
          actuators: [],
          sensors: [],
          tanks: [pool.snapshot()],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel: emitter.getChannel('km_pump_main')
              ? `喷泉演出中 (${activeCount} 组水柱联动)`
              : '喷泉待机',
            poolLevelPct: Number(pool.levelLiters.toFixed(1)),
            pumpRunning: emitter.getChannel('km_pump_main'),
            fountainJets: [jets[0], jets[1], jets[2], jets[3]],
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-14: 反应釜控制 (4 DI, 2 AI + HMI / 5 DO, 1 AO)                            */
/* ========================================================================== */

const A14_ST_SOURCE = `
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

(* Convert Siemens raw 0..27648 to 0..2000 (0.1 deg C) *)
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
    (* Feed raw material *)
    yv_feed := TRUE;
    IF t_feed.Q THEN
      stage := 2;
    END_IF;
  ELSIF stage = 2 THEN
    (* Agitate + proportional PID heating to target temperature & hold *)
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
    (* Cooling jacket down to safe discharge temperature <= 52.0 C *)
    km_agitator := sq_lvl_min;
    yv_cooling := TRUE;
    IF temp10 <= 520 THEN
      stage := 4;
    END_IF;
  ELSIF stage = 4 THEN
    (* Discharge finished batch *)
    yv_discharge := TRUE;
    IF t_discharge.Q THEN
      stage := 1;
    END_IF;
  ELSE
    stage := 1;
  END_IF;
END_IF;
END_PROGRAM
`.trim()

export const A14_DEF: BenchmarkSceneDefinition = {
  id: 'A-14',
  title: '反应釜控制',
  category: 'process',
  includesHmi: true,
  hasAnalog: true,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '批次启动按钮 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '紧急停机按钮 SB0' },
    { portId: 'sq_lvl_min', direction: 'DI', upiChannel: 2, label: '防干烧最低液位开关 SL1' },
    { portId: 'sq_overpressure_sw', direction: 'DI', upiChannel: 3, label: '釜顶超压机械保护开关 SP1' },
    { portId: 'ai_temp', direction: 'AI', upiChannel: 0, label: 'PT100 反应釜温度变送器 (0..200℃)' },
    { portId: 'ai_pressure', direction: 'AI', upiChannel: 1, label: '釜内压力变送器 (0..1.0MPa)' },
    { portId: 'yv_feed', direction: 'DO', upiChannel: 0, label: '原料进料阀 YV1' },
    { portId: 'km_agitator', direction: 'DO', upiChannel: 1, label: '反应釜搅拌电机 KM1' },
    { portId: 'yv_cooling', direction: 'DO', upiChannel: 2, label: '夹套冷却水阀 YV2' },
    { portId: 'yv_relief', direction: 'DO', upiChannel: 3, label: '顶部安全泄压阀 YV3' },
    { portId: 'yv_discharge', direction: 'DO', upiChannel: 4, label: '釜底出料阀 YV4' },
    { portId: 'ao_heater_power', direction: 'AO', upiChannel: 0, label: '电加热调功器 SCR 0..100%' },
  ],
  hmiBindings: [
    { regIndex: 0, name: '目标反应温度 (0.1℃)', siemensAddress: 'MW20', mitsubishiAddress: 'D300', direction: 'HMI_TO_PLC', unit: '0.1℃' },
    { regIndex: 1, name: '自动批次使能 (0/1)', siemensAddress: 'MW22', mitsubishiAddress: 'D301', direction: 'HMI_TO_PLC' },
    { regIndex: 10, name: '釜内实测温度 (0.1℃)', siemensAddress: 'MW40', mitsubishiAddress: 'D310', direction: 'PLC_TO_HMI', unit: '0.1℃' },
    { regIndex: 11, name: '釜内实测压力 (kPa)', siemensAddress: 'MW42', mitsubishiAddress: 'D311', direction: 'PLC_TO_HMI', unit: 'kPa' },
    { regIndex: 12, name: '加热功率输出 (%)', siemensAddress: 'MW44', mitsubishiAddress: 'D312', direction: 'PLC_TO_HMI', unit: '%' },
    { regIndex: 13, name: '釜内液位百分比 (%)', siemensAddress: 'MW46', mitsubishiAddress: 'D313', direction: 'PLC_TO_HMI', unit: '%' },
    { regIndex: 14, name: '反应釜安全报警码', siemensAddress: 'MW48', mitsubishiAddress: 'D314', direction: 'PLC_TO_HMI' },
  ],
  operatorControls: [
    { id: 'btn_start', label: '启动批次 SB1', kind: 'momentary', defaultValue: false },
    { id: 'btn_stop', label: '急停 SB0', kind: 'toggle', defaultValue: false },
    { id: 'inject_overpressure', label: '模拟釜内超压干扰', kind: 'toggle', defaultValue: false },
  ],
  demoStSource: A14_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    sq_lvl_min: { kind: 'PORT', portId: 'sq_lvl_min' },
    sq_overpressure_sw: { kind: 'PORT', portId: 'sq_overpressure_sw' },
    ai_temp: { kind: 'PORT', portId: 'ai_temp' },
    ai_pressure: { kind: 'PORT', portId: 'ai_pressure' },
    hmi_target_temp10: { kind: 'HMI', regIndex: 0 },
    hmi_auto_run: { kind: 'HMI', regIndex: 1 },
  },
  demoStOutputMap: {
    yv_feed: { kind: 'PORT', portId: 'yv_feed' },
    km_agitator: { kind: 'PORT', portId: 'km_agitator' },
    yv_cooling: { kind: 'PORT', portId: 'yv_cooling' },
    yv_relief: { kind: 'PORT', portId: 'yv_relief' },
    yv_discharge: { kind: 'PORT', portId: 'yv_discharge' },
    ao_heater_power: { kind: 'PORT', portId: 'ao_heater_power' },
  },
  createRuntime(): AutomationSceneRuntime {
    const vessel = new FluidThermalTankTrait({
      id: 'reactor_vessel',
      capacityLiters: 100,
      initialLevelLiters: 0,
      initialTempC: 25,
      ambientTempC: 25,
    })
    const emitter = new VisualEmitterTrait({
      id: 'reactor_panel',
      channelIds: ['yv_feed', 'km_agitator', 'yv_cooling', 'yv_relief', 'yv_discharge'],
    })
    const safety = new SafetyRuleMonitorTrait('a14_safety')
    const controls: Record<string, number | boolean> = {
      btn_start: false,
      btn_stop: false,
      inject_overpressure: false,
    }
    let simTime = 0
    let lastTick = 0
    let tempC = 25
    let pressureMpa = 0.1
    let heaterPct = 0
    let reachedReactionTemp = false
    let completedCycles = 0

    return {
      definition: A14_DEF,
      reset() {
        vessel.reset()
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        tempC = 25
        pressureMpa = 0.1
        heaterPct = 0
        reachedReactionTemp = false
        completedCycles = 0
        controls.btn_start = false
        controls.btn_stop = false
        controls.inject_overpressure = false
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

        const feed = Boolean(io.doValues.yv_feed)
        const agitator = Boolean(io.doValues.km_agitator)
        const cooling = Boolean(io.doValues.yv_cooling)
        const relief = Boolean(io.doValues.yv_relief)
        const discharge = Boolean(io.doValues.yv_discharge)
        const heaterNorm = clamp(io.aoNormalized.ao_heater_power ?? 0, 0, 1)
        heaterPct = Number((heaterNorm * 100).toFixed(1))

        vessel.step(dt, {
          inflowLitersPerSec: feed ? 38 : 0,
          outflowLitersPerSec: discharge ? 45 : 0,
          heaterKw: 0,
        })

        // Responsive first-order thermal & vapor-pressure kinetics
        const heatRate = vessel.levelLiters >= 20 ? heaterNorm * 32 : heaterNorm * 65
        const coolRate = cooling ? 34 : 0
        const ambientLoss = (tempC - 25) * 0.08
        const feedCooling = feed && vessel.levelLiters > 5 ? (tempC - 25) * 0.5 : 0
        tempC = clamp(tempC + (heatRate - coolRate - ambientLoss - feedCooling) * dt, 20, 195)

        const equilibriumP =
          0.1 +
          Math.max(0, tempC - 25) * 0.0052 +
          (controls.inject_overpressure ? 0.45 : 0)
        const reliefDrop = relief ? 0.55 : 0
        pressureMpa = clamp(
          pressureMpa + ((equilibriumP - pressureMpa) * 2.4 - reliefDrop) * dt,
          0.08,
          0.98,
        )

        const dryHeat = heaterPct > 5 && vessel.levelLiters < 20
        const overTempOrPress = tempC > 145 || pressureMpa > 0.78

        safety.evaluate('reactor_dry_heat', dryHeat, {
          severity: 'error',
          message: '反应釜干烧安全联锁：釜内液位低于 20% 严禁开启电加热调功器！',
          tick,
        })
        safety.evaluate('reactor_overtemp_overpressure', overTempOrPress, {
          severity: 'error',
          message: '反应釜超温超压告警：温度超 145℃ 或压力超 0.78 MPa，须立即泄压冷却！',
          tick,
        })

        const sqLvlMin = vessel.levelLiters >= 25
        const sqOverPress = pressureMpa >= 0.72

        if (tempC >= 80 && sqLvlMin) {
          reachedReactionTemp = true
        }
        if (reachedReactionTemp && discharge && vessel.levelLiters <= 4) {
          completedCycles += 1
          reachedReactionTemp = false
        }

        emitter.setChannel('yv_feed', feed)
        emitter.setChannel('km_agitator', agitator)
        emitter.setChannel('yv_cooling', cooling)
        emitter.setChannel('yv_relief', relief)
        emitter.setChannel('yv_discharge', discharge)

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            sq_lvl_min: sqLvlMin,
            sq_overpressure_sw: sqOverPress,
          },
          aiNormalized: {
            ai_temp: clamp(tempC / 200, 0, 1),
            ai_pressure: clamp(pressureMpa / 1.0, 0, 1),
          },
          hmiFeedbackWrites: [
            { regIndex: 10, value: Math.round(tempC * 10) },
            { regIndex: 11, value: Math.round(pressureMpa * 1000) },
            { regIndex: 12, value: Math.round(heaterPct) },
            { regIndex: 13, value: Math.round(vessel.levelLiters) },
            { regIndex: 14, value: safety.hasActiveAlarms ? (dryHeat ? 1 : 2) : 0 },
          ],
        }
      },
      snapshot() {
        const phaseLabel = emitter.getChannel('yv_feed')
          ? `投料进液 (${vessel.levelLiters.toFixed(0)}%)`
          : emitter.getChannel('yv_cooling')
            ? `夹套冷却中 (${tempC.toFixed(1)}℃)`
            : emitter.getChannel('yv_discharge')
              ? `成品出料 (${vessel.levelLiters.toFixed(0)}%)`
              : heaterPct > 1
                ? `PID 升温保温 (${tempC.toFixed(1)}℃ / ${pressureMpa.toFixed(2)}MPa)`
                : `反应釜待机 (${tempC.toFixed(1)}℃)`
        return {
          sceneId: 'A-14',
          title: A14_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [],
          actuators: [],
          sensors: [],
          tanks: [
            {
              ...vessel.snapshot(),
              temperatureC: Number(tempC.toFixed(1)),
              heaterKw: Number(((heaterPct / 100) * 18).toFixed(1)),
            },
          ],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel,
            towerLevelPct: Number(vessel.levelLiters.toFixed(1)),
            reactorTempC: Number(tempC.toFixed(1)),
            reactorPressureMpa: Number(pressureMpa.toFixed(3)),
            reactorHeaterPct: heaterPct,
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-15: 恒压供水 (5 DI, 1 AI + HMI / 6 DO, 1 AO)                              */
/* ========================================================================== */

const A15_ST_SOURCE = `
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
  mode_state  : INT; (* 1=P1_VFD, 2=DEADTIME_UP, 3=P1_LINE+P2_VFD, 4=DEADTIME_DOWN *)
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

(* Convert Siemens raw 0..27648 to 0..1000 kPa *)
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
  (* Proportional + integral-like incremental adjustment *)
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
    (* Safe contactor dead-time before switching P1 to Line + P2 to VFD *)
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
    (* Safe contactor dead-time before shedding back to P1 VFD *)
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
`.trim()

export const A15_DEF: BenchmarkSceneDefinition = {
  id: 'A-15',
  title: '恒压供水',
  category: 'process',
  includesHmi: true,
  hasAnalog: true,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '供水系统启动 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '供水系统停机 SB0' },
    { portId: 'sq_tank_low', direction: 'DI', upiChannel: 2, label: '吸水池缺水液位开关 SL0' },
    { portId: 'fr_p1_trip', direction: 'DI', upiChannel: 3, label: '1# 水泵热继电器 FR1 动作' },
    { portId: 'fr_p2_trip', direction: 'DI', upiChannel: 4, label: '2# 水泵热继电器 FR2 动作' },
    { portId: 'ai_pressure', direction: 'AI', upiChannel: 0, label: '母管远传压力变送器 (0..1.0MPa)' },
    { portId: 'km_p1_vfd', direction: 'DO', upiChannel: 0, label: '1# 泵变频接触器 KM1' },
    { portId: 'km_p1_line', direction: 'DO', upiChannel: 1, label: '1# 泵工频接触器 KM2' },
    { portId: 'km_p2_vfd', direction: 'DO', upiChannel: 2, label: '2# 泵变频接触器 KM3' },
    { portId: 'km_p2_line', direction: 'DO', upiChannel: 3, label: '2# 泵工频接触器 KM4' },
    { portId: 'hl_const_ok', direction: 'DO', upiChannel: 4, label: '恒压达标指示灯 HL1' },
    { portId: 'hl_alarm', direction: 'DO', upiChannel: 5, label: '缺水/过载报警灯 HL2' },
    { portId: 'ao_vfd_freq', direction: 'AO', upiChannel: 0, label: '变频器频率给定 0..50Hz' },
  ],
  hmiBindings: [
    { regIndex: 0, name: '目标母管水压 (kPa)', siemensAddress: 'MW20', mitsubishiAddress: 'D300', direction: 'HMI_TO_PLC', unit: 'kPa' },
    { regIndex: 1, name: '用水负荷干扰 (%)', siemensAddress: 'MW22', mitsubishiAddress: 'D301', direction: 'HMI_TO_PLC', unit: '%' },
    { regIndex: 10, name: '实测母管水压 (kPa)', siemensAddress: 'MW40', mitsubishiAddress: 'D310', direction: 'PLC_TO_HMI', unit: 'kPa' },
    { regIndex: 11, name: '变频器输出频率 (0.1Hz)', siemensAddress: 'MW42', mitsubishiAddress: 'D311', direction: 'PLC_TO_HMI', unit: '0.1Hz' },
    { regIndex: 12, name: '在线投入泵台数 (0/1/2)', siemensAddress: 'MW44', mitsubishiAddress: 'D312', direction: 'PLC_TO_HMI' },
    { regIndex: 13, name: '供水系统报警码', siemensAddress: 'MW46', mitsubishiAddress: 'D313', direction: 'PLC_TO_HMI' },
  ],
  operatorControls: [
    { id: 'btn_start', label: '启动供水 SB1', kind: 'momentary', defaultValue: false },
    { id: 'btn_stop', label: '停机 SB0', kind: 'toggle', defaultValue: false },
    { id: 'sq_tank_low', label: '模拟水池缺水', kind: 'toggle', defaultValue: false },
    { id: 'fr_p1_trip', label: '模拟 1# 泵热保护', kind: 'toggle', defaultValue: false },
  ],
  demoStSource: A15_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    sq_tank_low: { kind: 'PORT', portId: 'sq_tank_low' },
    fr_p1_trip: { kind: 'PORT', portId: 'fr_p1_trip' },
    fr_p2_trip: { kind: 'PORT', portId: 'fr_p2_trip' },
    ai_pressure: { kind: 'PORT', portId: 'ai_pressure' },
    hmi_target_kpa: { kind: 'HMI', regIndex: 0 },
  },
  demoStOutputMap: {
    km_p1_vfd: { kind: 'PORT', portId: 'km_p1_vfd' },
    km_p1_line: { kind: 'PORT', portId: 'km_p1_line' },
    km_p2_vfd: { kind: 'PORT', portId: 'km_p2_vfd' },
    km_p2_line: { kind: 'PORT', portId: 'km_p2_line' },
    hl_const_ok: { kind: 'PORT', portId: 'hl_const_ok' },
    hl_alarm: { kind: 'PORT', portId: 'hl_alarm' },
    ao_vfd_freq: { kind: 'PORT', portId: 'ao_vfd_freq' },
  },
  createRuntime(): AutomationSceneRuntime {
    const supplyTank = new FluidThermalTankTrait({
      id: 'water_supply_tank',
      capacityLiters: 100,
      initialLevelLiters: 85,
      initialTempC: 18,
      ambientTempC: 18,
    })
    const emitter = new VisualEmitterTrait({
      id: 'a15_panel',
      channelIds: ['km_p1_vfd', 'km_p1_line', 'km_p2_vfd', 'km_p2_line', 'hl_const_ok', 'hl_alarm'],
    })
    const safety = new SafetyRuleMonitorTrait('a15_safety')
    const controls: Record<string, number | boolean> = {
      btn_start: false,
      btn_stop: false,
      sq_tank_low: false,
      fr_p1_trip: false,
    }
    let simTime = 0
    let lastTick = 0
    let pipePressureMpa = 0.2
    let vfdFreqHz = 0
    let activePumps = 0
    let sawDualPumpPeak = false
    let completedCycles = 0

    return {
      definition: A15_DEF,
      reset() {
        supplyTank.reset()
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        pipePressureMpa = 0.2
        vfdFreqHz = 0
        activePumps = 0
        sawDualPumpPeak = false
        completedCycles = 0
        controls.btn_start = false
        controls.btn_stop = false
        controls.sq_tank_low = false
        controls.fr_p1_trip = false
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

        const p1Vfd = Boolean(io.doValues.km_p1_vfd)
        const p1Line = Boolean(io.doValues.km_p1_line)
        const p2Vfd = Boolean(io.doValues.km_p2_vfd)
        const p2Line = Boolean(io.doValues.km_p2_line)
        const tankLow = Boolean(controls.sq_tank_low)

        const vfdLineShort = (p1Vfd && p1Line) || (p2Vfd && p2Line)
        const vfdDualPump = p1Vfd && p2Vfd
        const anyPump = p1Vfd || p1Line || p2Vfd || p2Line
        const dryRun = tankLow && anyPump

        safety.evaluate('water_pump_vfd_line_short', vfdLineShort, {
          severity: 'error',
          message: '工变频接触器短路违章：严禁同一台水泵的变频接触器与工频接触器同时吸合！',
          tick,
        })
        safety.evaluate('water_vfd_dual_pump_conflict', vfdDualPump, {
          severity: 'error',
          message: '变频器双泵并发冲突：单台变频器同一时刻仅允许挂接一台水泵！',
          tick,
        })
        safety.evaluate('water_supply_dry_run', dryRun, {
          severity: 'error',
          message: '供水池缺水干转保护：吸水池液位低时严禁水泵空抽运行！',
          tick,
        })

        const targetFreq = clamp(io.aoNormalized.ao_vfd_freq ?? 0, 0, 1) * 50
        const hasVfdPump = (p1Vfd || p2Vfd) && !vfdLineShort && !vfdDualPump && !tankLow
        const desiredFreq = hasVfdPump ? targetFreq : 0
        const maxRamp = 120 * dt
        const fDiff = desiredFreq - vfdFreqHz
        vfdFreqHz = Math.abs(fDiff) <= maxRamp ? desiredFreq : vfdFreqHz + Math.sign(fDiff) * maxRamp

        const lineCount = (!vfdLineShort && !tankLow ? (p1Line ? 1 : 0) + (p2Line ? 1 : 0) : 0)
        const vfdCount = hasVfdPump ? 1 : 0
        activePumps = lineCount + vfdCount

        // Demand disturbance: oscillates smoothly between peak (84%) and valley (26%) every 9s unless HMI overrides > 0
        const hmiDemand = io.hmiRegisters[1] ?? 0
        const demandNorm =
          hmiDemand > 0 && hmiDemand !== 35
            ? clamp(hmiDemand / 100, 0.1, 1)
            : clamp(0.55 + 0.34 * Math.sin((simTime - 1.2) * 0.72), 0.2, 0.9)

        const supplyHeadMpa = lineCount * 0.42 + (hasVfdPump ? (vfdFreqHz / 50) * 0.56 : 0)
        const demandDropMpa = demandNorm * 0.36
        const targetPipeMpa = clamp(supplyHeadMpa - demandDropMpa, 0.02, 0.92)
        pipePressureMpa = clamp(pipePressureMpa + (targetPipeMpa - pipePressureMpa) * Math.min(1, dt * 4.5), 0.02, 0.95)

        if (activePumps >= 2) {
          sawDualPumpPeak = true
        } else if (sawDualPumpPeak && activePumps === 1 && p1Vfd) {
          completedCycles += 1
          sawDualPumpPeak = false
        }

        emitter.setChannel('km_p1_vfd', p1Vfd)
        emitter.setChannel('km_p1_line', p1Line)
        emitter.setChannel('km_p2_vfd', p2Vfd)
        emitter.setChannel('km_p2_line', p2Line)
        emitter.setChannel('hl_const_ok', Boolean(io.doValues.hl_const_ok))
        emitter.setChannel('hl_alarm', Boolean(io.doValues.hl_alarm) || safety.hasActiveAlarms)

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            sq_tank_low: tankLow,
            fr_p1_trip: Boolean(controls.fr_p1_trip),
            fr_p2_trip: false,
          },
          aiNormalized: {
            ai_pressure: clamp(pipePressureMpa / 1.0, 0, 1),
          },
          hmiFeedbackWrites: [
            { regIndex: 10, value: Math.round(pipePressureMpa * 1000) },
            { regIndex: 11, value: Math.round(vfdFreqHz * 10) },
            { regIndex: 12, value: activePumps },
            { regIndex: 13, value: safety.hasActiveAlarms ? 2 : tankLow ? 1 : 0 },
          ],
        }
      },
      snapshot() {
        const modeDesc =
          emitter.getChannel('km_p1_line') && emitter.getChannel('km_p2_vfd')
            ? `1#工频 + 2#变频 (${vfdFreqHz.toFixed(1)}Hz)`
            : emitter.getChannel('km_p1_vfd')
              ? `1#单泵变频 (${vfdFreqHz.toFixed(1)}Hz)`
              : activePumps === 0
                ? '工变频切换死区 / 停机'
                : `${activePumps} 泵运行`
        return {
          sceneId: 'A-15',
          title: A15_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [],
          actuators: [],
          sensors: [],
          tanks: [supplyTank.snapshot()],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel: `${modeDesc} · ${pipePressureMpa.toFixed(3)} MPa`,
            pipePressureMpa: Number(pipePressureMpa.toFixed(3)),
            activePumpCount: activePumps,
            vfdOutputFreqHz: Number(vfdFreqHz.toFixed(2)),
            pumpRunning: activePumps > 0,
            motorRpm: Math.round(vfdFreqHz * 29),
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-16: 平面磨床控制 (9 DI / 7 DO) — 电磁吸盘欠流硬联锁                         */
/* ========================================================================== */

const A16_ST_SOURCE = `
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
    (* Step 1: Energize electromagnetic chuck first and wait for KA under-current relay *)
    km_chuck_mag := TRUE;
    IF ka_chuck_curr_ok THEN
      stage := 2;
      pass_count := 0;
    END_IF;
  ELSIF stage = 2 THEN
    (* Step 2: Move table right while grinding *)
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
    (* Step 3: Move table left while grinding *)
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
    (* Step 4: Stop wheel & table before demagnetization *)
    km_chuck_mag := FALSE;
    stage := 5;
  ELSIF stage = 5 THEN
    (* Step 5: Pulse reverse demagnetization *)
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
`.trim()

export const A16_DEF: BenchmarkSceneDefinition = {
  id: 'A-16',
  title: '平面磨床控制',
  category: 'process',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_estop', direction: 'DI', upiChannel: 0, label: '总急停按钮 SB0' },
    { portId: 'btn_chuck_mag', direction: 'DI', upiChannel: 1, label: '电磁吸盘充磁按钮 SB1' },
    { portId: 'btn_chuck_demag', direction: 'DI', upiChannel: 2, label: '电磁吸盘退磁按钮 SB2' },
    { portId: 'ka_chuck_curr_ok', direction: 'DI', upiChannel: 3, label: '吸盘欠流继电器 KA (吸合=正常)' },
    { portId: 'btn_wheel_start', direction: 'DI', upiChannel: 4, label: '砂轮电机启动 SB3' },
    { portId: 'btn_wheel_stop', direction: 'DI', upiChannel: 5, label: '砂轮电机停止 SB4' },
    { portId: 'btn_table_start', direction: 'DI', upiChannel: 6, label: '液压往复工作台启动 SB5' },
    { portId: 'sq_table_left', direction: 'DI', upiChannel: 7, label: '工作台左换向行程开关 SQ1' },
    { portId: 'sq_table_right', direction: 'DI', upiChannel: 8, label: '工作台右换向行程开关 SQ2' },
    { portId: 'km_chuck_mag', direction: 'DO', upiChannel: 0, label: '电磁吸盘充磁接触器 KM1' },
    { portId: 'km_chuck_demag', direction: 'DO', upiChannel: 1, label: '电磁吸盘退磁接触器 KM2' },
    { portId: 'km_wheel_motor', direction: 'DO', upiChannel: 2, label: '砂轮主轴电机 KM3' },
    { portId: 'km_coolant', direction: 'DO', upiChannel: 3, label: '冷却液泵接触器 KM4' },
    { portId: 'yv_table_left', direction: 'DO', upiChannel: 4, label: '工作台左行电磁阀 YV1' },
    { portId: 'yv_table_right', direction: 'DO', upiChannel: 5, label: '工作台右行电磁阀 YV2' },
    { portId: 'hl_chuck_safe', direction: 'DO', upiChannel: 6, label: '吸盘吸紧安全指示灯 HL1' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_estop', label: '急停 SB0', kind: 'toggle', defaultValue: false },
    { id: 'btn_chuck_mag', label: '吸盘充磁 SB1', kind: 'momentary', defaultValue: false },
    { id: 'btn_chuck_demag', label: '吸盘退磁 SB2', kind: 'momentary', defaultValue: false },
    { id: 'chuck_coil_fault', label: '模拟吸盘欠流/断线故障', kind: 'toggle', defaultValue: false },
  ],
  demoStSource: A16_ST_SOURCE,
  demoStInputMap: {
    btn_estop: { kind: 'PORT', portId: 'btn_estop' },
    btn_chuck_mag: { kind: 'PORT', portId: 'btn_chuck_mag' },
    btn_chuck_demag: { kind: 'PORT', portId: 'btn_chuck_demag' },
    ka_chuck_curr_ok: { kind: 'PORT', portId: 'ka_chuck_curr_ok' },
    btn_wheel_start: { kind: 'PORT', portId: 'btn_wheel_start' },
    btn_wheel_stop: { kind: 'PORT', portId: 'btn_wheel_stop' },
    btn_table_start: { kind: 'PORT', portId: 'btn_table_start' },
    sq_table_left: { kind: 'PORT', portId: 'sq_table_left' },
    sq_table_right: { kind: 'PORT', portId: 'sq_table_right' },
  },
  demoStOutputMap: {
    km_chuck_mag: { kind: 'PORT', portId: 'km_chuck_mag' },
    km_chuck_demag: { kind: 'PORT', portId: 'km_chuck_demag' },
    km_wheel_motor: { kind: 'PORT', portId: 'km_wheel_motor' },
    km_coolant: { kind: 'PORT', portId: 'km_coolant' },
    yv_table_left: { kind: 'PORT', portId: 'yv_table_left' },
    yv_table_right: { kind: 'PORT', portId: 'yv_table_right' },
    hl_chuck_safe: { kind: 'PORT', portId: 'hl_chuck_safe' },
  },
  createRuntime(): AutomationSceneRuntime {
    const table = new LinearActuatorTrait({
      id: 'grinder_table',
      min: 0,
      max: 1.0,
      initial: 0,
      speedUnitsPerSec: 0.95,
    })
    const emitter = new VisualEmitterTrait({
      id: 'grinder_panel',
      channelIds: [
        'km_chuck_mag',
        'km_chuck_demag',
        'km_wheel_motor',
        'km_coolant',
        'yv_table_left',
        'yv_table_right',
        'hl_chuck_safe',
      ],
    })
    const safety = new SafetyRuleMonitorTrait('a16_safety')
    const controls: Record<string, number | boolean> = {
      btn_estop: false,
      btn_chuck_mag: false,
      btn_chuck_demag: false,
      chuck_coil_fault: false,
    }
    let simTime = 0
    let lastTick = 0
    let chuckFlux = 0
    let wheelRpm = 0
    let groundCycleArmed = false
    let completedCycles = 0

    return {
      definition: A16_DEF,
      reset() {
        table.reset()
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        chuckFlux = 0
        wheelRpm = 0
        groundCycleArmed = false
        completedCycles = 0
        controls.btn_estop = false
        controls.btn_chuck_mag = false
        controls.btn_chuck_demag = false
        controls.chuck_coil_fault = false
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

        const mag = Boolean(io.doValues.km_chuck_mag)
        const demag = Boolean(io.doValues.km_chuck_demag)
        const wheel = Boolean(io.doValues.km_wheel_motor)
        const coolant = Boolean(io.doValues.km_coolant)
        const tblLeft = Boolean(io.doValues.yv_table_left)
        const tblRight = Boolean(io.doValues.yv_table_right)
        const coilFault = Boolean(controls.chuck_coil_fault)

        const chuckShort = mag && demag
        const valveConflict = tblLeft && tblRight

        if (mag && !demag && !coilFault) {
          chuckFlux = clamp(chuckFlux + dt * 5.0, 0, 1)
        } else {
          chuckFlux = clamp(chuckFlux - dt * 6.5, 0, 1)
        }
        const kaChuckCurrOk = !coilFault && chuckFlux >= 0.75

        // Critical hard interlock: wheel or table running without valid electromagnetic chuck current!
        const undercurrentEject = (wheel || tblLeft || tblRight) && !kaChuckCurrOk

        safety.evaluate('grinder_chuck_undercurrent_eject', undercurrentEject, {
          severity: 'error',
          message: '电磁吸盘欠流硬联锁告警：吸盘未充磁或欠流继电器 KA 断开期间严禁启动砂轮/工作台！',
          tick,
        })
        safety.evaluate('grinder_chuck_coil_short', chuckShort, {
          severity: 'error',
          message: '吸盘充退磁接触器互锁冲突：KM1 与 KM2 不得同时闭合！',
          tick,
        })
        safety.evaluate('grinder_table_dual_valve', valveConflict, {
          severity: 'error',
          message: '工作台液压换向阀冲突：YV1 左行与 YV2 右行不得同时通电！',
          tick,
        })

        // Physical table motion only when safe
        if (!valveConflict && !undercurrentEject) {
          const dir: -1 | 0 | 1 = tblRight ? 1 : tblLeft ? -1 : 0
          table.step(dt, dir)
        }
        const targetRpm = wheel && !undercurrentEject ? 2880 : 0
        wheelRpm += (targetRpm - wheelRpm) * Math.min(1, dt * 8)

        if (wheel && kaChuckCurrOk && table.position > 0.85) {
          groundCycleArmed = true
        }
        if (groundCycleArmed && demag && !wheel) {
          completedCycles += 1
          groundCycleArmed = false
        }

        emitter.setChannel('km_chuck_mag', mag)
        emitter.setChannel('km_chuck_demag', demag)
        emitter.setChannel('km_wheel_motor', wheel)
        emitter.setChannel('km_coolant', coolant)
        emitter.setChannel('yv_table_left', tblLeft)
        emitter.setChannel('yv_table_right', tblRight)
        emitter.setChannel('hl_chuck_safe', Boolean(io.doValues.hl_chuck_safe))

        return {
          diValues: {
            btn_estop: Boolean(controls.btn_estop),
            btn_chuck_mag: Boolean(controls.btn_chuck_mag),
            btn_chuck_demag: Boolean(controls.btn_chuck_demag),
            ka_chuck_curr_ok: kaChuckCurrOk,
            btn_wheel_start: false,
            btn_wheel_stop: false,
            btn_table_start: false,
            sq_table_left: table.position <= 0.03,
            sq_table_right: table.position >= 0.97,
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        const kaOk = chuckFlux >= 0.75 && !controls.chuck_coil_fault
        const phaseLabel = safety.hasActiveAlarms
          ? '硬联锁保护急停'
          : emitter.getChannel('km_wheel_motor')
            ? `磨削往复加工 (${Math.round(wheelRpm)} rpm)`
            : emitter.getChannel('km_chuck_demag')
              ? '工件反向退磁松夹'
              : emitter.getChannel('km_chuck_mag')
                ? kaOk
                  ? '电磁吸盘充磁达标'
                  : '吸盘建磁中...'
                : '平面磨床待机'
        return {
          sceneId: 'A-16',
          title: A16_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [],
          actuators: [table.snapshot()],
          sensors: [],
          tanks: [],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel,
            motorRpm: Math.round(wheelRpm),
            grinderChuckActive: kaOk,
            grinderWheelRunning: emitter.getChannel('km_wheel_motor'),
            grinderTableNorm: Number(table.position.toFixed(3)),
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-19: 三层电梯 (15 DI / 14 DO) — 开门启梯急停 + 光幕防夹联锁                  */
/* ========================================================================== */

const A19_ST_SOURCE = `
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
  door_state    : INT; (* 0=CLOSED_READY, 1=OPENING, 2=DWELL, 3=CLOSING *)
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
    (* Door closed: dispatch toward target floor *)
    IF target_floor = cur_floor THEN
      (* Arrived! Clear call for current floor and open door *)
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
      (* Door somehow not closed before departure: close door first if curtain clear *)
      door_state := 3;
    END_IF;
  ELSIF door_state = 1 THEN
    (* Opening door *)
    km_door_open := TRUE;
    IF sq_door_open THEN
      door_state := 2;
    END_IF;
  ELSIF door_state = 2 THEN
    (* Dwelling at floor with door open *)
    IF t_dwell.Q AND (NOT sq_light_curtain) AND (NOT btn_door_open_cmd) THEN
      door_state := 3;
    END_IF;
  ELSIF door_state = 3 THEN
    (* Closing door with immediate light-curtain anti-pinch reopen *)
    IF sq_light_curtain OR btn_door_open_cmd THEN
      door_state := 1;
    ELSE
      km_door_close := TRUE;
      IF sq_door_closed THEN
        door_state := 0;
        (* Pick next call, or advance automatic 3-floor demo sequence 1 -> 2 -> 3 -> 1 *)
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
`.trim()

export const A19_DEF: BenchmarkSceneDefinition = {
  id: 'A-19',
  title: '三层电梯',
  category: 'process',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_estop', direction: 'DI', upiChannel: 0, label: '轿厢急停按钮 SB0' },
    { portId: 'sq_floor_1', direction: 'DI', upiChannel: 1, label: '1F 平层磁感应开关 SQ1' },
    { portId: 'sq_floor_2', direction: 'DI', upiChannel: 2, label: '2F 平层磁感应开关 SQ2' },
    { portId: 'sq_floor_3', direction: 'DI', upiChannel: 3, label: '3F 平层磁感应开关 SQ3' },
    { portId: 'sq_door_closed', direction: 'DI', upiChannel: 4, label: '门锁闭到位安全开关 SQ4' },
    { portId: 'sq_door_open', direction: 'DI', upiChannel: 5, label: '门全开到位开关 SQ5' },
    { portId: 'sq_light_curtain', direction: 'DI', upiChannel: 6, label: '红外光幕防夹感应器 SQ6' },
    { portId: 'btn_car_f1', direction: 'DI', upiChannel: 7, label: '轿厢内选 1F 按钮' },
    { portId: 'btn_car_f2', direction: 'DI', upiChannel: 8, label: '轿厢内选 2F 按钮' },
    { portId: 'btn_car_f3', direction: 'DI', upiChannel: 9, label: '轿厢内选 3F 按钮' },
    { portId: 'btn_hall_1u', direction: 'DI', upiChannel: 10, label: '1F 外呼上行按钮' },
    { portId: 'btn_hall_2u', direction: 'DI', upiChannel: 11, label: '2F 外呼上行按钮' },
    { portId: 'btn_hall_2d', direction: 'DI', upiChannel: 12, label: '2F 外呼下行按钮' },
    { portId: 'btn_hall_3d', direction: 'DI', upiChannel: 13, label: '3F 外呼下行按钮' },
    { portId: 'btn_door_open_cmd', direction: 'DI', upiChannel: 14, label: '轿厢手动开门按钮' },
    { portId: 'km_motor_up', direction: 'DO', upiChannel: 0, label: '曳引机上行接触器 KM1' },
    { portId: 'km_motor_down', direction: 'DO', upiChannel: 1, label: '曳引机下行接触器 KM2' },
    { portId: 'km_brake_release', direction: 'DO', upiChannel: 2, label: '电磁抱闸松闸线圈 YB1' },
    { portId: 'km_door_open', direction: 'DO', upiChannel: 3, label: '门机开门驱动 KM3' },
    { portId: 'km_door_close', direction: 'DO', upiChannel: 4, label: '门机关门驱动 KM4' },
    { portId: 'hl_floor_1', direction: 'DO', upiChannel: 5, label: '1F 楼层显示灯' },
    { portId: 'hl_floor_2', direction: 'DO', upiChannel: 6, label: '2F 楼层显示灯' },
    { portId: 'hl_floor_3', direction: 'DO', upiChannel: 7, label: '3F 楼层显示灯' },
    { portId: 'hl_dir_up', direction: 'DO', upiChannel: 8, label: '上行方向箭头灯' },
    { portId: 'hl_dir_down', direction: 'DO', upiChannel: 9, label: '下行方向箭头灯' },
    { portId: 'hl_call_1', direction: 'DO', upiChannel: 10, label: '1F 呼梯登记灯' },
    { portId: 'hl_call_2', direction: 'DO', upiChannel: 11, label: '2F 呼梯登记灯' },
    { portId: 'hl_call_3', direction: 'DO', upiChannel: 12, label: '3F 呼梯登记灯' },
    { portId: 'hl_safety_alarm', direction: 'DO', upiChannel: 13, label: '安全回路故障报警灯' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_estop', label: '急停 SB0', kind: 'toggle', defaultValue: false },
    { id: 'btn_car_f1', label: '内选 1F', kind: 'momentary', defaultValue: false },
    { id: 'btn_car_f2', label: '内选 2F', kind: 'momentary', defaultValue: false },
    { id: 'btn_car_f3', label: '内选 3F', kind: 'momentary', defaultValue: false },
    { id: 'sq_light_curtain', label: '遮挡防夹光幕 SQ6', kind: 'toggle', defaultValue: false },
  ],
  demoStSource: A19_ST_SOURCE,
  demoStInputMap: {
    btn_estop: { kind: 'PORT', portId: 'btn_estop' },
    sq_floor_1: { kind: 'PORT', portId: 'sq_floor_1' },
    sq_floor_2: { kind: 'PORT', portId: 'sq_floor_2' },
    sq_floor_3: { kind: 'PORT', portId: 'sq_floor_3' },
    sq_door_closed: { kind: 'PORT', portId: 'sq_door_closed' },
    sq_door_open: { kind: 'PORT', portId: 'sq_door_open' },
    sq_light_curtain: { kind: 'PORT', portId: 'sq_light_curtain' },
    btn_car_f1: { kind: 'PORT', portId: 'btn_car_f1' },
    btn_car_f2: { kind: 'PORT', portId: 'btn_car_f2' },
    btn_car_f3: { kind: 'PORT', portId: 'btn_car_f3' },
    btn_hall_1u: { kind: 'PORT', portId: 'btn_hall_1u' },
    btn_hall_2u: { kind: 'PORT', portId: 'btn_hall_2u' },
    btn_hall_2d: { kind: 'PORT', portId: 'btn_hall_2d' },
    btn_hall_3d: { kind: 'PORT', portId: 'btn_hall_3d' },
    btn_door_open_cmd: { kind: 'PORT', portId: 'btn_door_open_cmd' },
  },
  demoStOutputMap: {
    km_motor_up: { kind: 'PORT', portId: 'km_motor_up' },
    km_motor_down: { kind: 'PORT', portId: 'km_motor_down' },
    km_brake_release: { kind: 'PORT', portId: 'km_brake_release' },
    km_door_open: { kind: 'PORT', portId: 'km_door_open' },
    km_door_close: { kind: 'PORT', portId: 'km_door_close' },
    hl_floor_1: { kind: 'PORT', portId: 'hl_floor_1' },
    hl_floor_2: { kind: 'PORT', portId: 'hl_floor_2' },
    hl_floor_3: { kind: 'PORT', portId: 'hl_floor_3' },
    hl_dir_up: { kind: 'PORT', portId: 'hl_dir_up' },
    hl_dir_down: { kind: 'PORT', portId: 'hl_dir_down' },
    hl_call_1: { kind: 'PORT', portId: 'hl_call_1' },
    hl_call_2: { kind: 'PORT', portId: 'hl_call_2' },
    hl_call_3: { kind: 'PORT', portId: 'hl_call_3' },
    hl_safety_alarm: { kind: 'PORT', portId: 'hl_safety_alarm' },
  },
  createRuntime(): AutomationSceneRuntime {
    const car = new LinearActuatorTrait({
      id: 'elevator_car',
      min: 0,
      max: 6.0,
      initial: 0,
      speedUnitsPerSec: 2.3,
    })
    const door = new LinearActuatorTrait({
      id: 'elevator_door',
      min: 0,
      max: 1.0,
      initial: 0,
      speedUnitsPerSec: 1.8,
    })
    const emitter = new VisualEmitterTrait({
      id: 'elevator_panel',
      channelIds: [
        'km_motor_up',
        'km_motor_down',
        'km_door_open',
        'km_door_close',
        'hl_floor_1',
        'hl_floor_2',
        'hl_floor_3',
        'hl_dir_up',
        'hl_dir_down',
        'hl_safety_alarm',
      ],
    })
    const safety = new SafetyRuleMonitorTrait('a19_safety')
    const controls: Record<string, number | boolean> = {
      btn_estop: false,
      btn_car_f1: false,
      btn_car_f2: false,
      btn_car_f3: false,
      sq_light_curtain: false,
    }
    let simTime = 0
    let lastTick = 0
    let visitedTopFloor = false
    let completedCycles = 0

    return {
      definition: A19_DEF,
      reset() {
        car.reset()
        door.reset()
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        visitedTopFloor = false
        completedCycles = 0
        controls.btn_estop = false
        controls.btn_car_f1 = false
        controls.btn_car_f2 = false
        controls.btn_car_f3 = false
        controls.sq_light_curtain = false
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

        const up = Boolean(io.doValues.km_motor_up)
        const down = Boolean(io.doValues.km_motor_down)
        const brakeRelease = Boolean(io.doValues.km_brake_release)
        const doorOpenCmd = Boolean(io.doValues.km_door_open)
        const doorCloseCmd = Boolean(io.doValues.km_door_close)
        const lightCurtain = Boolean(controls.sq_light_curtain)

        const sqDoorClosed = door.position <= 0.03
        const sqDoorOpen = door.position >= 0.97

        // Critical safety interlocks
        const doorOpenTraction = (up || down || brakeRelease) && !sqDoorClosed
        const curtainCloseViolation = doorCloseCmd && lightCurtain
        const dualConflict = (up && down) || (doorOpenCmd && doorCloseCmd)

        safety.evaluate('elevator_door_open_traction', doorOpenTraction, {
          severity: 'error',
          message: '电梯开门启梯硬联锁急停：轿厢门锁未闭严禁松闸或启动曳引机！',
          tick,
        })
        safety.evaluate('elevator_curtain_close_violation', curtainCloseViolation, {
          severity: 'error',
          message: '电梯光幕防夹保护告警：防夹光幕触发期间禁止输出关门驱动信号！',
          tick,
        })
        safety.evaluate('elevator_dual_direction_conflict', dualConflict, {
          severity: 'error',
          message: '电梯驱动方向互锁冲突：上/下行或开/关门接触器不得同时吸合！',
          tick,
        })

        // Door actuator runs if no door conflict & not violating light curtain
        if (!dualConflict && !curtainCloseViolation) {
          const doorDir: -1 | 0 | 1 = doorOpenCmd ? 1 : doorCloseCmd ? -1 : 0
          door.step(dt, doorDir)
        }

        // Car traction moves ONLY when door is closed and no traction safety alarm
        if (!doorOpenTraction && !dualConflict && sqDoorClosed) {
          const carDir: -1 | 0 | 1 = up ? 1 : down ? -1 : 0
          car.step(dt, carDir)
        }

        const sqF1 = Math.abs(car.position - 0.0) <= 0.14
        const sqF2 = Math.abs(car.position - 3.0) <= 0.14
        const sqF3 = Math.abs(car.position - 6.0) <= 0.14

        if (sqF3 && door.position >= 0.9) {
          visitedTopFloor = true
        }
        if (visitedTopFloor && sqF1 && door.position >= 0.9) {
          completedCycles += 1
          visitedTopFloor = false
        }

        emitter.setChannel('km_motor_up', up)
        emitter.setChannel('km_motor_down', down)
        emitter.setChannel('km_door_open', doorOpenCmd)
        emitter.setChannel('km_door_close', doorCloseCmd)
        emitter.setChannel('hl_floor_1', Boolean(io.doValues.hl_floor_1))
        emitter.setChannel('hl_floor_2', Boolean(io.doValues.hl_floor_2))
        emitter.setChannel('hl_floor_3', Boolean(io.doValues.hl_floor_3))
        emitter.setChannel('hl_dir_up', Boolean(io.doValues.hl_dir_up))
        emitter.setChannel('hl_dir_down', Boolean(io.doValues.hl_dir_down))
        emitter.setChannel('hl_safety_alarm', Boolean(io.doValues.hl_safety_alarm) || safety.hasActiveAlarms)

        return {
          diValues: {
            btn_estop: Boolean(controls.btn_estop),
            sq_floor_1: sqF1,
            sq_floor_2: sqF2,
            sq_floor_3: sqF3,
            sq_door_closed: door.position <= 0.03,
            sq_door_open: door.position >= 0.97,
            sq_light_curtain: lightCurtain,
            btn_car_f1: Boolean(controls.btn_car_f1),
            btn_car_f2: Boolean(controls.btn_car_f2),
            btn_car_f3: Boolean(controls.btn_car_f3),
            btn_hall_1u: false,
            btn_hall_2u: false,
            btn_hall_2d: false,
            btn_hall_3d: false,
            btn_door_open_cmd: false,
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        const floor = car.position < 1.5 ? 1 : car.position < 4.5 ? 2 : 3
        const phaseLabel = safety.hasActiveAlarms
          ? '电梯安全回路急停'
          : emitter.getChannel('km_motor_up')
            ? `${floor}F 上行中`
            : emitter.getChannel('km_motor_down')
              ? `${floor}F 下行中`
              : door.position > 0.1
                ? `${floor}F 开门上下客`
                : `${floor}F 关门平层待命`
        return {
          sceneId: 'A-19',
          title: A19_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [],
          actuators: [car.snapshot(), door.snapshot()],
          sensors: [],
          tanks: [],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel,
            elevatorFloor: floor,
            elevatorDoorOpen01: Number(door.position.toFixed(3)),
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}
