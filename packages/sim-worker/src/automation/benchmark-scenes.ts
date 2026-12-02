import type { SceneSignalPort } from '@plc-sim/core'
import {
  ConveyorBeltTrait,
  FluidThermalTankTrait,
  LinearActuatorTrait,
  ProximitySensorTrait,
  SafetyRuleMonitorTrait,
  VisualEmitterTrait,
  type ConveyorBeltSnapshot,
  type FluidThermalTankSnapshot,
  type LinearActuatorSnapshot,
  type ProximitySensorSnapshot,
  type SafetyRuleMonitorSnapshot,
  type VisualEmitterSnapshot,
} from './behavior-traits'

import {
  A02_DEF,
  A05_DEF,
  A07_DEF,
  A11_DEF,
  A13_DEF,
  A17_DEF,
  A18_DEF,
  A20_DEF,
} from './scenes-logic-motion'
import {
  A08_DEF,
  A12_DEF,
  A14_DEF,
  A15_DEF,
  A16_DEF,
  A19_DEF,
} from './scenes-process-interlock'

export type BenchmarkAutomationSceneId =
  | 'A-01'
  | 'A-02'
  | 'A-03'
  | 'A-04'
  | 'A-05'
  | 'A-06'
  | 'A-07'
  | 'A-08'
  | 'A-09'
  | 'A-10'
  | 'A-11'
  | 'A-12'
  | 'A-13'
  | 'A-14'
  | 'A-15'
  | 'A-16'
  | 'A-17'
  | 'A-18'
  | 'A-19'
  | 'A-20'

export type AutomationSceneId = BenchmarkAutomationSceneId

export const BENCHMARK_AUTOMATION_SCENE_IDS: readonly BenchmarkAutomationSceneId[] = [
  'A-01',
  'A-02',
  'A-03',
  'A-04',
  'A-05',
  'A-06',
  'A-07',
  'A-08',
  'A-09',
  'A-10',
  'A-11',
  'A-12',
  'A-13',
  'A-14',
  'A-15',
  'A-16',
  'A-17',
  'A-18',
  'A-19',
  'A-20',
]

export function isBenchmarkAutomationSceneId(id: string): id is BenchmarkAutomationSceneId {
  return (BENCHMARK_AUTOMATION_SCENE_IDS as readonly string[]).includes(id)
}

export interface HmiRegisterBindingSpec {
  readonly regIndex: number
  readonly name: string
  readonly siemensAddress: string
  readonly mitsubishiAddress: string
  readonly direction: 'HMI_TO_PLC' | 'PLC_TO_HMI' | 'BIDIRECTIONAL'
  readonly unit?: string
}

export interface SceneOperatorControlSpec {
  readonly id: string
  readonly label: string
  readonly kind: 'momentary' | 'toggle' | 'slider'
  readonly min?: number
  readonly max?: number
  readonly step?: number
  readonly defaultValue: number | boolean
}

export interface TrafficVehicleState {
  readonly id: string
  readonly axis: 'EW' | 'NS'
  readonly pos: number // -1 .. +1 normalized along road
  readonly stopped: boolean
}

export interface AutomationSceneMetrics {
  readonly completedCycles: number
  readonly phaseLabel: string
  readonly decodedDigit?: number | null
  readonly trafficPhase?: string
  readonly vehicles?: readonly TrafficVehicleState[]
  readonly towerLevelPct?: number
  readonly poolLevelPct?: number
  readonly pumpRunning?: boolean
  readonly conveyorDeliveredCount?: number
  readonly motorRpm?: number
  readonly motorDirection?: -1 | 0 | 1
  readonly vfdOutputFreqHz?: number
  readonly vfdTargetFreqHz?: number
  readonly activeSpeedStep?: number
  readonly quizWinnerSeat?: number
  readonly armXNorm?: number
  readonly armZNorm?: number
  readonly armClamped?: boolean
  readonly mailSortedCounts?: readonly [number, number, number]
  readonly platingTankIndex?: number
  readonly cartStation?: number
  readonly packedBoxCount?: number
  readonly itemsInCurrentBox?: number
  readonly mixColorHex?: string
  readonly fountainJets?: readonly [number, number, number, number]
  readonly reactorTempC?: number
  readonly reactorPressureMpa?: number
  readonly reactorHeaterPct?: number
  readonly pipePressureMpa?: number
  readonly activePumpCount?: number
  readonly grinderChuckActive?: boolean
  readonly grinderWheelRunning?: boolean
  readonly grinderTableNorm?: number
  readonly elevatorFloor?: number
  readonly elevatorDoorOpen01?: number
}

export interface AutomationSceneSnapshot {
  readonly sceneId: BenchmarkAutomationSceneId
  readonly title: string
  readonly tick: number
  readonly simTimeSeconds: number
  readonly conveyors: readonly ConveyorBeltSnapshot[]
  readonly actuators: readonly LinearActuatorSnapshot[]
  readonly sensors: readonly ProximitySensorSnapshot[]
  readonly tanks: readonly FluidThermalTankSnapshot[]
  readonly emitters: readonly VisualEmitterSnapshot[]
  readonly safety: SafetyRuleMonitorSnapshot
  readonly metrics: AutomationSceneMetrics
  readonly operatorControls: Readonly<Record<string, number | boolean>>
}

export interface AutomationSceneStepIo {
  /** Outputs coming from PLC (after Force overrides) keyed by SceneSignalPort.portId */
  readonly doValues: Readonly<Record<string, boolean>>
  readonly aoNormalized: Readonly<Record<string, number>> // 0..1
  /** HMI registers buffer (288 x Int16) */
  readonly hmiRegisters: Int16Array
}

export interface AutomationSceneStepOutput {
  /** Sensor/button inputs to feed to PLC keyed by SceneSignalPort.portId */
  readonly diValues: Record<string, boolean>
  readonly aiNormalized: Record<string, number> // 0..1
  /** Optional physical feedback writes into HMI registers (e.g. actual motor rpm) */
  readonly hmiFeedbackWrites?: ReadonlyArray<{ readonly regIndex: number; readonly value: number }>
}

export interface AutomationSceneRuntime {
  readonly definition: BenchmarkSceneDefinition
  reset(): void
  setOperatorControl(controlId: string, value: number | boolean): void
  getOperatorControls(): Readonly<Record<string, number | boolean>>
  step(dt: number, tick: number, io: AutomationSceneStepIo): AutomationSceneStepOutput
  snapshot(): AutomationSceneSnapshot
}

export interface BenchmarkSceneDefinition {
  readonly id: BenchmarkAutomationSceneId
  readonly title: string
  readonly category: 'logic' | 'motion' | 'process' | 'hmi'
  readonly includesHmi: boolean
  readonly hasAnalog: boolean
  readonly ports: readonly SceneSignalPort[]
  readonly hmiBindings: readonly HmiRegisterBindingSpec[]
  readonly operatorControls: readonly SceneOperatorControlSpec[]
  readonly demoStSource: string
  /** Maps ST program VAR_INPUT / VAR_OUTPUT names to SceneSignalPort.portId or HMI register index */
  readonly demoStInputMap: Readonly<
    Record<string, { readonly kind: 'PORT'; readonly portId: string } | { readonly kind: 'HMI'; readonly regIndex: number }>
  >
  readonly demoStOutputMap: Readonly<
    Record<string, { readonly kind: 'PORT'; readonly portId: string } | { readonly kind: 'HMI'; readonly regIndex: number }>
  >
  createRuntime(): AutomationSceneRuntime
}

/* ========================================================================== */
/* A-01: 数码显示控制实训 (3 DI / 8 DO)                                         */
/* ========================================================================== */

const A01_ST_SOURCE = `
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
`.trim()

const A01_DEF: BenchmarkSceneDefinition = {
  id: 'A-01',
  title: '数码显示控制实训',
  category: 'logic',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '启动按钮 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '停止按钮 SB2' },
    { portId: 'btn_reset', direction: 'DI', upiChannel: 2, label: '清零复位 SB3' },
    { portId: 'seg_a', direction: 'DO', upiChannel: 0, label: '数码管段 a' },
    { portId: 'seg_b', direction: 'DO', upiChannel: 1, label: '数码管段 b' },
    { portId: 'seg_c', direction: 'DO', upiChannel: 2, label: '数码管段 c' },
    { portId: 'seg_d', direction: 'DO', upiChannel: 3, label: '数码管段 d' },
    { portId: 'seg_e', direction: 'DO', upiChannel: 4, label: '数码管段 e' },
    { portId: 'seg_f', direction: 'DO', upiChannel: 5, label: '数码管段 f' },
    { portId: 'seg_g', direction: 'DO', upiChannel: 6, label: '数码管段 g' },
    { portId: 'seg_dp', direction: 'DO', upiChannel: 7, label: '小数点 dp' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_start', label: '启动计数 SB1', kind: 'toggle', defaultValue: true },
    { id: 'btn_stop', label: '停止计数 SB2', kind: 'momentary', defaultValue: false },
    { id: 'btn_reset', label: '清零复位 SB3', kind: 'momentary', defaultValue: false },
  ],
  demoStSource: A01_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    btn_reset: { kind: 'PORT', portId: 'btn_reset' },
  },
  demoStOutputMap: {
    seg_a: { kind: 'PORT', portId: 'seg_a' },
    seg_b: { kind: 'PORT', portId: 'seg_b' },
    seg_c: { kind: 'PORT', portId: 'seg_c' },
    seg_d: { kind: 'PORT', portId: 'seg_d' },
    seg_e: { kind: 'PORT', portId: 'seg_e' },
    seg_f: { kind: 'PORT', portId: 'seg_f' },
    seg_g: { kind: 'PORT', portId: 'seg_g' },
    seg_dp: { kind: 'PORT', portId: 'seg_dp' },
  },
  createRuntime(): AutomationSceneRuntime {
    const emitter = new VisualEmitterTrait({
      id: 'seven_seg_display',
      channelIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'],
    })
    const safety = new SafetyRuleMonitorTrait('a01_safety')
    const controls: Record<string, number | boolean> = {
      btn_start: true,
      btn_stop: false,
      btn_reset: false,
    }
    let simTime = 0
    let lastTick = 0
    let completedCycles = 0
    let prevDigit: number | null = null
    const seenDigits = new Set<number>()

    return {
      definition: A01_DEF,
      reset() {
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        completedCycles = 0
        prevDigit = null
        seenDigits.clear()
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

        emitter.setChannel('a', Boolean(io.doValues.seg_a))
        emitter.setChannel('b', Boolean(io.doValues.seg_b))
        emitter.setChannel('c', Boolean(io.doValues.seg_c))
        emitter.setChannel('d', Boolean(io.doValues.seg_d))
        emitter.setChannel('e', Boolean(io.doValues.seg_e))
        emitter.setChannel('f', Boolean(io.doValues.seg_f))
        emitter.setChannel('g', Boolean(io.doValues.seg_g))
        emitter.setChannel('dp', Boolean(io.doValues.seg_dp))

        const decoded = emitter.decodeSevenSegmentDigit()
        const anySeg = Boolean(
          emitter.channels.a ||
            emitter.channels.b ||
            emitter.channels.c ||
            emitter.channels.d ||
            emitter.channels.e ||
            emitter.channels.f ||
            emitter.channels.g,
        )
        safety.evaluate('invalid_segment_pattern', anySeg && decoded === null, {
          severity: 'warn',
          message: '七段数码管译码异常：当前段选组合不对应 0..9 合法数字。',
          tick,
        })

        if (decoded !== null) {
          seenDigits.add(decoded)
          if (prevDigit === 9 && decoded === 0 && seenDigits.size >= 10) {
            completedCycles += 1
            seenDigits.clear()
            seenDigits.add(0)
          }
          prevDigit = decoded
        }

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            btn_reset: Boolean(controls.btn_reset),
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        const digit = emitter.decodeSevenSegmentDigit()
        return {
          sceneId: 'A-01',
          title: A01_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [],
          actuators: [],
          sensors: [],
          tanks: [],
          emitters: [emitter.snapshot(true)],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel: digit !== null ? `显示数字 ${digit}` : '熄灭待机',
            decodedDigit: digit,
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-03: 十字路口交通灯控制实训 (4 DI / 8 DO)                                    */
/* ========================================================================== */

const A03_ST_SOURCE = `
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
    0: phase_pt := T#1200ms; (* EW Green, NS Red *)
    1: phase_pt := T#400ms;  (* EW Yellow, NS Red *)
    2: phase_pt := T#200ms;  (* All Red Clearance *)
    3: phase_pt := T#1200ms; (* NS Green, EW Red *)
    4: phase_pt := T#400ms;  (* NS Yellow, EW Red *)
    5: phase_pt := T#200ms;  (* All Red Clearance *)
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
`.trim()

const A03_DEF: BenchmarkSceneDefinition = {
  id: 'A-03',
  title: '十字路口交通灯控制实训',
  category: 'logic',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '系统启动 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '系统停止 SB2' },
    { portId: 'btn_night_flash', direction: 'DI', upiChannel: 2, label: '夜间黄闪开关' },
    { portId: 'btn_emergency_red', direction: 'DI', upiChannel: 3, label: '全红应急开关' },
    { portId: 'ew_red', direction: 'DO', upiChannel: 0, label: '东西向红灯' },
    { portId: 'ew_yellow', direction: 'DO', upiChannel: 1, label: '东西向黄灯' },
    { portId: 'ew_green', direction: 'DO', upiChannel: 2, label: '东西向绿灯' },
    { portId: 'ns_red', direction: 'DO', upiChannel: 3, label: '南北向红灯' },
    { portId: 'ns_yellow', direction: 'DO', upiChannel: 4, label: '南北向黄灯' },
    { portId: 'ns_green', direction: 'DO', upiChannel: 5, label: '南北向绿灯' },
    { portId: 'ew_ped_green', direction: 'DO', upiChannel: 6, label: '东西人行绿灯' },
    { portId: 'ns_ped_green', direction: 'DO', upiChannel: 7, label: '南北人行绿灯' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_start', label: '启动路口控制', kind: 'toggle', defaultValue: true },
    { id: 'btn_stop', label: '停止运行', kind: 'momentary', defaultValue: false },
    { id: 'btn_night_flash', label: '夜间黄闪模式', kind: 'toggle', defaultValue: false },
    { id: 'btn_emergency_red', label: '全红应急清空', kind: 'toggle', defaultValue: false },
  ],
  demoStSource: A03_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    btn_night_flash: { kind: 'PORT', portId: 'btn_night_flash' },
    btn_emergency_red: { kind: 'PORT', portId: 'btn_emergency_red' },
  },
  demoStOutputMap: {
    ew_red: { kind: 'PORT', portId: 'ew_red' },
    ew_yellow: { kind: 'PORT', portId: 'ew_yellow' },
    ew_green: { kind: 'PORT', portId: 'ew_green' },
    ns_red: { kind: 'PORT', portId: 'ns_red' },
    ns_yellow: { kind: 'PORT', portId: 'ns_yellow' },
    ns_green: { kind: 'PORT', portId: 'ns_green' },
    ew_ped_green: { kind: 'PORT', portId: 'ew_ped_green' },
    ns_ped_green: { kind: 'PORT', portId: 'ns_ped_green' },
  },
  createRuntime(): AutomationSceneRuntime {
    const emitter = new VisualEmitterTrait({
      id: 'traffic_lights',
      channelIds: [
        'ew_red',
        'ew_yellow',
        'ew_green',
        'ns_red',
        'ns_yellow',
        'ns_green',
        'ew_ped_green',
        'ns_ped_green',
      ],
    })
    const safety = new SafetyRuleMonitorTrait('a03_safety')
    const controls: Record<string, number | boolean> = {
      btn_start: true,
      btn_stop: false,
      btn_night_flash: false,
      btn_emergency_red: false,
    }
    const vehicles: { id: string; axis: 'EW' | 'NS'; pos: number; stopped: boolean }[] = [
      { id: 'car_ew_1', axis: 'EW', pos: -0.75, stopped: false },
      { id: 'car_ew_2', axis: 'EW', pos: -0.38, stopped: false },
      { id: 'car_ns_1', axis: 'NS', pos: -0.75, stopped: false },
      { id: 'car_ns_2', axis: 'NS', pos: -0.38, stopped: false },
    ]
    let simTime = 0
    let lastTick = 0
    let sawEwGreen = false
    let sawNsGreen = false
    let completedCycles = 0

    return {
      definition: A03_DEF,
      reset() {
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        sawEwGreen = false
        sawNsGreen = false
        completedCycles = 0
        vehicles[0]!.pos = -0.75
        vehicles[1]!.pos = -0.38
        vehicles[2]!.pos = -0.75
        vehicles[3]!.pos = -0.38
        controls.btn_start = true
        controls.btn_stop = false
        controls.btn_night_flash = false
        controls.btn_emergency_red = false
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

        const ewR = Boolean(io.doValues.ew_red)
        const ewY = Boolean(io.doValues.ew_yellow)
        const ewG = Boolean(io.doValues.ew_green)
        const nsR = Boolean(io.doValues.ns_red)
        const nsY = Boolean(io.doValues.ns_yellow)
        const nsG = Boolean(io.doValues.ns_green)

        emitter.setChannel('ew_red', ewR)
        emitter.setChannel('ew_yellow', ewY)
        emitter.setChannel('ew_green', ewG)
        emitter.setChannel('ns_red', nsR)
        emitter.setChannel('ns_yellow', nsY)
        emitter.setChannel('ns_green', nsG)
        emitter.setChannel('ew_ped_green', Boolean(io.doValues.ew_ped_green))
        emitter.setChannel('ns_ped_green', Boolean(io.doValues.ns_ped_green))

        // Hard safety interlock: EW green & NS green lit simultaneously -> collision!
        const dualGreen = ewG && nsG
        safety.evaluate('traffic_dual_green_collision', dualGreen, {
          severity: 'error',
          message: '严重事故告警：东西向与南北向绿灯同时点亮，路口发生车辆碰撞冲突！',
          tick,
        })

        // Advance vehicles respecting stop line at pos = -0.25
        for (const v of vehicles) {
          const green = v.axis === 'EW' ? ewG : nsG
          const beforeStopLine = v.pos >= -0.32 && v.pos <= -0.2
          if (!green && beforeStopLine) {
            v.stopped = true
          } else {
            v.stopped = false
            v.pos += 0.45 * dt
            if (v.pos > 1.0) v.pos = -1.0
          }
        }

        if (ewG && !nsG) {
          if (sawEwGreen && sawNsGreen) {
            completedCycles += 1
            sawNsGreen = false
          }
          sawEwGreen = true
        }
        if (nsG && !ewG && sawEwGreen) {
          sawNsGreen = true
        }

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            btn_night_flash: Boolean(controls.btn_night_flash),
            btn_emergency_red: Boolean(controls.btn_emergency_red),
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        const phaseLabel =
          emitter.channels.ew_green && emitter.channels.ns_green
            ? '冲突告警：双绿同亮'
            : emitter.channels.ew_green
              ? '东西绿灯放行 / 南北红灯'
              : emitter.channels.ew_yellow
                ? '东西黄灯清口 / 南北红灯'
                : emitter.channels.ns_green
                  ? '南北绿灯放行 / 东西红灯'
                  : emitter.channels.ns_yellow
                    ? '南北黄灯清口 / 东西红灯'
                    : emitter.channels.ew_red && emitter.channels.ns_red
                      ? '全红安全清口'
                      : '待机'
        return {
          sceneId: 'A-03',
          title: A03_DEF.title,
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
            phaseLabel,
            trafficPhase: phaseLabel,
            vehicles: vehicles.map((v) => ({ ...v, pos: Number(v.pos.toFixed(3)) })),
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-04: 水塔水位控制实训 (6 DI, 1 AI / 4 DO)                                   */
/* ========================================================================== */

const A04_ST_SOURCE = `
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
  (* Pool refill hysteresis: open below S3, keep filling until S3 reached *)
  IF NOT sensor_s3_pool_high THEN
    inlet_pool_valve := TRUE;
  ELSE
    inlet_pool_valve := FALSE;
  END_IF;

  (* Pump interlock: NEVER run when pool below S4 (dry-run protection) *)
  IF NOT sensor_s4_pool_low THEN
    pump_motor := FALSE;
  ELSIF sensor_s1_tower_high THEN
    pump_motor := FALSE;
  ELSIF NOT sensor_s2_tower_low THEN
    pump_motor := TRUE;
  END_IF;
END_IF;
END_PROGRAM
`.trim()

const A04_DEF: BenchmarkSceneDefinition = {
  id: 'A-04',
  title: '水塔水位控制实训',
  category: 'process',
  includesHmi: false,
  hasAnalog: true,
  ports: [
    { portId: 'btn_auto_start', direction: 'DI', upiChannel: 0, label: '自动启泵控制 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '系统停机 SB2' },
    { portId: 'sensor_s1_tower_high', direction: 'DI', upiChannel: 2, label: '水塔高液位探头 S1' },
    { portId: 'sensor_s2_tower_low', direction: 'DI', upiChannel: 3, label: '水塔低液位探头 S2' },
    { portId: 'sensor_s3_pool_high', direction: 'DI', upiChannel: 4, label: '水池高液位探头 S3' },
    { portId: 'sensor_s4_pool_low', direction: 'DI', upiChannel: 5, label: '水池低液位探头 S4' },
    { portId: 'ai_tower_level', direction: 'AI', upiChannel: 0, label: '水塔液位变送器 AI0' },
    { portId: 'pump_motor', direction: 'DO', upiChannel: 0, label: '抽水泵接触器 KM1' },
    { portId: 'inlet_pool_valve', direction: 'DO', upiChannel: 1, label: '蓄水池进水阀 YV1' },
    { portId: 'lamp_running', direction: 'DO', upiChannel: 2, label: '自动运行指示灯 HL1' },
    { portId: 'lamp_alarm', direction: 'DO', upiChannel: 3, label: '缺水告警指示灯 HL2' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_auto_start', label: '自动水位运行', kind: 'toggle', defaultValue: true },
    { id: 'btn_stop', label: '停止系统', kind: 'momentary', defaultValue: false },
    { id: 'drain_valve_pct', label: '用水排水负载 (%)', kind: 'slider', min: 0, max: 100, step: 5, defaultValue: 35 },
    { id: 'force_pool_dry', label: '模拟蓄水池缺水 (<S4)', kind: 'toggle', defaultValue: false },
  ],
  demoStSource: A04_ST_SOURCE,
  demoStInputMap: {
    btn_auto_start: { kind: 'PORT', portId: 'btn_auto_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    sensor_s1_tower_high: { kind: 'PORT', portId: 'sensor_s1_tower_high' },
    sensor_s2_tower_low: { kind: 'PORT', portId: 'sensor_s2_tower_low' },
    sensor_s3_pool_high: { kind: 'PORT', portId: 'sensor_s3_pool_high' },
    sensor_s4_pool_low: { kind: 'PORT', portId: 'sensor_s4_pool_low' },
    ai_tower_level: { kind: 'PORT', portId: 'ai_tower_level' },
  },
  demoStOutputMap: {
    pump_motor: { kind: 'PORT', portId: 'pump_motor' },
    inlet_pool_valve: { kind: 'PORT', portId: 'inlet_pool_valve' },
    lamp_running: { kind: 'PORT', portId: 'lamp_running' },
    lamp_alarm: { kind: 'PORT', portId: 'lamp_alarm' },
  },
  createRuntime(): AutomationSceneRuntime {
    const poolTank = new FluidThermalTankTrait({
      id: 'ground_pool',
      capacityLiters: 100,
      initialLevel01: 0.72,
    })
    const towerTank = new FluidThermalTankTrait({
      id: 'high_water_tower',
      capacityLiters: 100,
      initialLevel01: 0.24,
    })
    const s1 = new ProximitySensorTrait({ id: 'sensor_s1_tower_high' })
    const s2 = new ProximitySensorTrait({ id: 'sensor_s2_tower_low' })
    const s3 = new ProximitySensorTrait({ id: 'sensor_s3_pool_high' })
    const s4 = new ProximitySensorTrait({ id: 'sensor_s4_pool_low' })
    const emitter = new VisualEmitterTrait({
      id: 'water_tower_panel',
      channelIds: ['pump_motor', 'inlet_pool_valve', 'lamp_running', 'lamp_alarm'],
    })
    const safety = new SafetyRuleMonitorTrait('a04_safety')
    const controls: Record<string, number | boolean> = {
      btn_auto_start: true,
      btn_stop: false,
      drain_valve_pct: 50,
      force_pool_dry: false,
    }

    let simTime = 0
    let lastTick = 0
    let completedCycles = 0
    let wasBelowLow = true
    let reachedHigh = false

    return {
      definition: A04_DEF,
      reset() {
        poolTank.reset(0.72)
        towerTank.reset(0.24)
        s1.reset(false)
        s2.reset(false)
        s3.reset(false)
        s4.reset(true)
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        completedCycles = 0
        wasBelowLow = true
        reachedHigh = false
        controls.btn_auto_start = true
        controls.btn_stop = false
        controls.drain_valve_pct = 50
        controls.force_pool_dry = false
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

        if (controls.force_pool_dry) {
          poolTank.volumeLiters = Math.min(poolTank.volumeLiters, poolTank.capacityLiters * 0.1)
        }

        const pumpOn = Boolean(io.doValues.pump_motor)
        const inletOn = Boolean(io.doValues.inlet_pool_valve) && !controls.force_pool_dry
        const drainRate = (Number(controls.drain_valve_pct) || 0) * 0.22 // up to 22 L/s

        // Pool S4 threshold = 20%, S3 threshold = 85%; Tower S2 = 30%, S1 = 85%
        const poolHasWater = poolTank.level01 >= 0.2
        const effectivePumpFlow = pumpOn && poolHasWater ? 34 : 0

        poolTank.step(dt, {
          inflowLps: inletOn ? 42 : 0,
          outflowLps: effectivePumpFlow,
        })
        towerTank.step(dt, {
          inflowLps: effectivePumpFlow,
          outflowLps: drainRate,
        })

        const s1Val = s1.sample(towerTank.level01 >= 0.85, dt)
        const s2Val = s2.sample(towerTank.level01 >= 0.3, dt)
        const s3Val = s3.sample(poolTank.level01 >= 0.85, dt)
        const s4Val = s4.sample(poolTank.level01 >= 0.2, dt)

        emitter.setChannel('pump_motor', pumpOn)
        emitter.setChannel('inlet_pool_valve', inletOn)
        emitter.setChannel('lamp_running', Boolean(io.doValues.lamp_running))
        emitter.setChannel('lamp_alarm', Boolean(io.doValues.lamp_alarm))

        // Safety rules: dry-run overheat if pump runs while pool < S4; tower overflow
        safety.evaluate('pump_dry_run_overheat', pumpOn && !s4Val, {
          severity: 'error',
          message: '水泵干抽过热告警：蓄水池液位低于 S4 时禁止启动抽水泵！',
          tick,
        })
        safety.evaluate('tower_overflow', towerTank.overflowing, {
          severity: 'warn',
          message: '水塔溢流告警：液位已超过 S1 上限仍持续抽水。',
          tick,
        })

        // Strict full-cycle counter: requires low (< S2) -> fill to high (>= S1) -> drain back below S2.
        // Never double-counts half-cycles on first high-level arrival.
        if (!s2Val) {
          if (reachedHigh) {
            completedCycles += 1
            reachedHigh = false
          }
          wasBelowLow = true
        }
        if (s1Val && wasBelowLow && !reachedHigh) {
          reachedHigh = true
          wasBelowLow = false
        }

        return {
          diValues: {
            btn_auto_start: Boolean(controls.btn_auto_start),
            btn_stop: Boolean(controls.btn_stop),
            sensor_s1_tower_high: s1Val,
            sensor_s2_tower_low: s2Val,
            sensor_s3_pool_high: s3Val,
            sensor_s4_pool_low: s4Val,
          },
          aiNormalized: {
            ai_tower_level: towerTank.level01,
          },
        }
      },
      snapshot() {
        return {
          sceneId: 'A-04',
          title: A04_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [],
          actuators: [],
          sensors: [s1.snapshot(), s2.snapshot(), s3.snapshot(), s4.snapshot()],
          tanks: [poolTank.snapshot(), towerTank.snapshot()],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel: emitter.channels.pump_motor
              ? '水泵抽水补液中'
              : towerTank.level01 >= 0.85
                ? '水塔满位待机'
                : '恒位监控中',
            towerLevelPct: Math.round(towerTank.level01 * 100),
            poolLevelPct: Math.round(poolTank.level01 * 100),
            pumpRunning: emitter.channels.pump_motor,
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-06: 四节传送带控制实训 (8 DI / 6 DO)                                       */
/* ========================================================================== */

const A06_ST_SOURCE = `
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

(* Reverse-flow startup: M4 -> M3 -> M2 -> M1 -> Feeder *)
t_m3_on(IN := start_req AND NOT any_fault, PT := T#200ms);
t_m2_on(IN := t_m3_on.Q AND NOT fault_m2_jam, PT := T#200ms);
t_m1_on(IN := t_m2_on.Q, PT := T#200ms);
t_feed_on(IN := t_m1_on.Q, PT := T#200ms);

(* Forward-flow delayed shutdown: Feeder -> M1 -> M2 -> M3 -> M4 *)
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
`.trim()

const A06_DEF: BenchmarkSceneDefinition = {
  id: 'A-06',
  title: '四节传送带控制实训',
  category: 'motion',
  includesHmi: false,
  hasAnalog: false,
  ports: [
    { portId: 'btn_start', direction: 'DI', upiChannel: 0, label: '产线启动 SB1' },
    { portId: 'btn_stop', direction: 'DI', upiChannel: 1, label: '顺停停机 SB2' },
    { portId: 'sensor_m1_load', direction: 'DI', upiChannel: 2, label: 'M1 段物料光电' },
    { portId: 'sensor_m2_load', direction: 'DI', upiChannel: 3, label: 'M2 段物料光电' },
    { portId: 'sensor_m3_load', direction: 'DI', upiChannel: 4, label: 'M3 段物料光电' },
    { portId: 'sensor_m4_load', direction: 'DI', upiChannel: 5, label: 'M4 段物料光电' },
    { portId: 'fault_m2_jam', direction: 'DI', upiChannel: 6, label: 'M2 模拟故障堵料' },
    { portId: 'fault_m3_jam', direction: 'DI', upiChannel: 7, label: 'M3 模拟故障堵料' },
    { portId: 'motor_m1', direction: 'DO', upiChannel: 0, label: '1# 传送带电机 M1' },
    { portId: 'motor_m2', direction: 'DO', upiChannel: 1, label: '2# 传送带电机 M2' },
    { portId: 'motor_m3', direction: 'DO', upiChannel: 2, label: '3# 传送带电机 M3' },
    { portId: 'motor_m4', direction: 'DO', upiChannel: 3, label: '4# 传送带电机 M4' },
    { portId: 'feeder_run', direction: 'DO', upiChannel: 4, label: '上游供料器驱动' },
    { portId: 'alarm_horn', direction: 'DO', upiChannel: 5, label: '故障声光报警器' },
  ],
  hmiBindings: [],
  operatorControls: [
    { id: 'btn_start', label: '启动产线 (M4→M1)', kind: 'toggle', defaultValue: true },
    { id: 'btn_stop', label: '顺停产线 (M1→M4)', kind: 'momentary', defaultValue: false },
    { id: 'fault_m2_jam', label: '模拟 M2 堵料故障', kind: 'toggle', defaultValue: false },
    { id: 'fault_m3_jam', label: '模拟 M3 堵料故障', kind: 'toggle', defaultValue: false },
  ],
  demoStSource: A06_ST_SOURCE,
  demoStInputMap: {
    btn_start: { kind: 'PORT', portId: 'btn_start' },
    btn_stop: { kind: 'PORT', portId: 'btn_stop' },
    sensor_m1_load: { kind: 'PORT', portId: 'sensor_m1_load' },
    sensor_m2_load: { kind: 'PORT', portId: 'sensor_m2_load' },
    sensor_m3_load: { kind: 'PORT', portId: 'sensor_m3_load' },
    sensor_m4_load: { kind: 'PORT', portId: 'sensor_m4_load' },
    fault_m2_jam: { kind: 'PORT', portId: 'fault_m2_jam' },
    fault_m3_jam: { kind: 'PORT', portId: 'fault_m3_jam' },
  },
  demoStOutputMap: {
    motor_m1: { kind: 'PORT', portId: 'motor_m1' },
    motor_m2: { kind: 'PORT', portId: 'motor_m2' },
    motor_m3: { kind: 'PORT', portId: 'motor_m3' },
    motor_m4: { kind: 'PORT', portId: 'motor_m4' },
    feeder_run: { kind: 'PORT', portId: 'feeder_run' },
    alarm_horn: { kind: 'PORT', portId: 'alarm_horn' },
  },
  createRuntime(): AutomationSceneRuntime {
    const m1 = new ConveyorBeltTrait({ id: 'conveyor_m1', lengthM: 1.0, nominalSpeedMps: 1.0 })
    const m2 = new ConveyorBeltTrait({ id: 'conveyor_m2', lengthM: 1.0, nominalSpeedMps: 1.0 })
    const m3 = new ConveyorBeltTrait({ id: 'conveyor_m3', lengthM: 1.0, nominalSpeedMps: 1.0 })
    const m4 = new ConveyorBeltTrait({ id: 'conveyor_m4', lengthM: 1.0, nominalSpeedMps: 1.0 })
    const s1 = new ProximitySensorTrait({ id: 'sensor_m1_load' })
    const s2 = new ProximitySensorTrait({ id: 'sensor_m2_load' })
    const s3 = new ProximitySensorTrait({ id: 'sensor_m3_load' })
    const s4 = new ProximitySensorTrait({ id: 'sensor_m4_load' })
    const emitter = new VisualEmitterTrait({
      id: 'conveyor_panel',
      channelIds: ['feeder_run', 'alarm_horn'],
    })
    const safety = new SafetyRuleMonitorTrait('a06_safety')
    const controls: Record<string, number | boolean> = {
      btn_start: true,
      btn_stop: false,
      fault_m2_jam: false,
      fault_m3_jam: false,
    }

    let simTime = 0
    let lastTick = 0
    let feederTimer = 0
    let deliveredCount = 0

    return {
      definition: A06_DEF,
      reset() {
        m1.reset()
        m2.reset()
        m3.reset()
        m4.reset()
        s1.reset()
        s2.reset()
        s3.reset()
        s4.reset()
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        feederTimer = 0
        deliveredCount = 0
        controls.btn_start = true
        controls.btn_stop = false
        controls.fault_m2_jam = false
        controls.fault_m3_jam = false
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

        m2.jammed = Boolean(controls.fault_m2_jam)
        m3.jammed = Boolean(controls.fault_m3_jam)

        const runM1 = Boolean(io.doValues.motor_m1)
        const runM2 = Boolean(io.doValues.motor_m2)
        const runM3 = Boolean(io.doValues.motor_m3)
        const runM4 = Boolean(io.doValues.motor_m4)
        const runFeeder = Boolean(io.doValues.feeder_run)

        // Step downstream -> upstream so belt handoffs happen cleanly within one tick
        const r4 = m4.step(dt, { run: runM4 }, null)
        const r3 = m3.step(dt, { run: runM3 }, m4)
        const r2 = m2.step(dt, { run: runM2 }, m3)
        const r1 = m1.step(dt, { run: runM1 }, m2)
        deliveredCount += r4.dischargedCount

        let feederPileup = false
        if (runFeeder) {
          feederTimer += dt
          if (feederTimer >= 0.75) {
            feederTimer = 0
            if (!m1.running) {
              feederPileup = true
              m1.overflowCount += 1
            } else {
              const ok = m1.spawnItem(0.08, 0.2)
              if (!ok) feederPileup = true
            }
          }
        } else {
          feederTimer = 0
        }

        const reverseSequenceViolation =
          (runM1 && !runM2) || (runM2 && !runM3) || (runM3 && !runM4) || (runFeeder && !runM1)
        const anyPileup =
          feederPileup || r1.pileupOccurred || r2.pileupOccurred || r3.pileupOccurred

        safety.evaluate('conveyor_pileup_overflow', anyPileup || reverseSequenceViolation, {
          severity: 'error',
          message: anyPileup
            ? '传送带堆料掉落告警：下游皮带停转导致物料物理堆积溢出！'
            : '启停顺序联锁告警：须逆物流启动（M4→M1）、顺物流停机（M1→M4），禁止上游运行而下游停止！',
          tick,
        })

        emitter.setChannel('feeder_run', runFeeder)
        emitter.setChannel('alarm_horn', Boolean(io.doValues.alarm_horn))

        return {
          diValues: {
            btn_start: Boolean(controls.btn_start),
            btn_stop: Boolean(controls.btn_stop),
            sensor_m1_load: s1.sample(m1.items.length > 0, dt),
            sensor_m2_load: s2.sample(m2.items.length > 0, dt),
            sensor_m3_load: s3.sample(m3.items.length > 0, dt),
            sensor_m4_load: s4.sample(m4.items.length > 0, dt),
            fault_m2_jam: Boolean(controls.fault_m2_jam),
            fault_m3_jam: Boolean(controls.fault_m3_jam),
          },
          aiNormalized: {},
        }
      },
      snapshot() {
        const activeList = [
          m1.running ? 'M1' : null,
          m2.running ? 'M2' : null,
          m3.running ? 'M3' : null,
          m4.running ? 'M4' : null,
        ].filter(Boolean)
        return {
          sceneId: 'A-06',
          title: A06_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [m1.snapshot(), m2.snapshot(), m3.snapshot(), m4.snapshot()],
          actuators: [],
          sensors: [s1.snapshot(), s2.snapshot(), s3.snapshot(), s4.snapshot()],
          tanks: [],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles: deliveredCount,
            conveyorDeliveredCount: deliveredCount,
            phaseLabel: activeList.length > 0 ? `运行中: ${activeList.join('+')}` : '产线待机',
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-09: 基于触摸屏的变频器控制电机正反转实训 (2 DI + HMI / 3 DO, 1 AO)         */
/* ========================================================================== */

const A09_ST_SOURCE = `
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

  (* Built-in auto demo reversal cycle when no explicit stop pressed *)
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
  clamped_f10 := 350; (* Default 35.0 Hz for demo *)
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
`.trim()

const A09_DEF: BenchmarkSceneDefinition = {
  id: 'A-09',
  title: '基于触摸屏的变频器控制电机正反转实训',
  category: 'hmi',
  includesHmi: true,
  hasAnalog: true,
  ports: [
    { portId: 'btn_estop', direction: 'DI', upiChannel: 0, label: '急停按钮 SB0 (常开触发)' },
    { portId: 'vfd_fault_in', direction: 'DI', upiChannel: 1, label: '变频器故障输出接点' },
    { portId: 'vfd_stf', direction: 'DO', upiChannel: 0, label: '变频器正转端子 STF' },
    { portId: 'vfd_str', direction: 'DO', upiChannel: 1, label: '变频器反转端子 STR' },
    { portId: 'lamp_run', direction: 'DO', upiChannel: 2, label: '变频运行指示灯 HL1' },
    { portId: 'ao_freq_ref', direction: 'AO', upiChannel: 0, label: '变频器频率给定 0..10V' },
  ],
  hmiBindings: [
    { regIndex: 0, name: '正转启动指令', siemensAddress: 'MW20', mitsubishiAddress: 'D100', direction: 'HMI_TO_PLC' },
    { regIndex: 1, name: '反转启动指令', siemensAddress: 'MW22', mitsubishiAddress: 'D101', direction: 'HMI_TO_PLC' },
    { regIndex: 2, name: '停机指令', siemensAddress: 'MW24', mitsubishiAddress: 'D102', direction: 'HMI_TO_PLC' },
    { regIndex: 3, name: '目标频率给定 (0.1Hz)', siemensAddress: 'MW26', mitsubishiAddress: 'D103', direction: 'HMI_TO_PLC', unit: '0.1Hz' },
    { regIndex: 10, name: '实际输出频率 (0.1Hz)', siemensAddress: 'MW40', mitsubishiAddress: 'D110', direction: 'PLC_TO_HMI', unit: '0.1Hz' },
    { regIndex: 11, name: '电机实测转速 (rpm)', siemensAddress: 'MW42', mitsubishiAddress: 'D111', direction: 'PLC_TO_HMI', unit: 'rpm' },
    { regIndex: 12, name: '电机运行方向 (-1/0/+1)', siemensAddress: 'MW44', mitsubishiAddress: 'D112', direction: 'PLC_TO_HMI' },
    { regIndex: 13, name: '变频器报警码', siemensAddress: 'MW46', mitsubishiAddress: 'D113', direction: 'PLC_TO_HMI' },
  ],
  operatorControls: [
    { id: 'btn_estop', label: '急停拍下 SB0', kind: 'toggle', defaultValue: false },
    { id: 'vfd_fault_in', label: '模拟变频器故障', kind: 'toggle', defaultValue: false },
  ],
  demoStSource: A09_ST_SOURCE,
  demoStInputMap: {
    btn_estop: { kind: 'PORT', portId: 'btn_estop' },
    vfd_fault_in: { kind: 'PORT', portId: 'vfd_fault_in' },
    hmi_cmd_fwd: { kind: 'HMI', regIndex: 0 },
    hmi_cmd_rev: { kind: 'HMI', regIndex: 1 },
    hmi_cmd_stop: { kind: 'HMI', regIndex: 2 },
    hmi_target_freq10: { kind: 'HMI', regIndex: 3 },
  },
  demoStOutputMap: {
    vfd_stf: { kind: 'PORT', portId: 'vfd_stf' },
    vfd_str: { kind: 'PORT', portId: 'vfd_str' },
    lamp_run: { kind: 'PORT', portId: 'lamp_run' },
    ao_freq_ref: { kind: 'PORT', portId: 'ao_freq_ref' },
    hmi_fb_dir: { kind: 'HMI', regIndex: 12 },
    hmi_fb_alarm: { kind: 'HMI', regIndex: 13 },
  },
  createRuntime(): AutomationSceneRuntime {
    const emitter = new VisualEmitterTrait({
      id: 'vfd_panel_a09',
      channelIds: ['vfd_stf', 'vfd_str', 'lamp_run'],
    })
    const safety = new SafetyRuleMonitorTrait('a09_safety')
    const controls: Record<string, number | boolean> = {
      btn_estop: false,
      vfd_fault_in: false,
    }
    let simTime = 0
    let lastTick = 0
    let outputFreqHz = 0
    let signedRpm = 0
    let targetFreqHz = 0
    let sawFwd = false
    let sawRev = false
    let completedCycles = 0

    return {
      definition: A09_DEF,
      reset() {
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        outputFreqHz = 0
        signedRpm = 0
        targetFreqHz = 0
        sawFwd = false
        sawRev = false
        completedCycles = 0
        controls.btn_estop = false
        controls.vfd_fault_in = false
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

        const stf = Boolean(io.doValues.vfd_stf)
        const str = Boolean(io.doValues.vfd_str)
        const conflict = stf && str
        const estopViolation = Boolean(controls.btn_estop) && (stf || str)

        safety.evaluate('vfd_fwd_rev_interlock_conflict', conflict, {
          severity: 'error',
          message: '变频器正反转互锁冲突：STF 与 STR 不得同时置位！',
          tick,
        })
        safety.evaluate('estop_run_violation', estopViolation, {
          severity: 'error',
          message: '急停安全联锁违章：急停按钮触发期间禁止输出正反转启动命令！',
          tick,
        })

        const aoNorm = Math.max(0, Math.min(1, io.aoNormalized.ao_freq_ref ?? 0))
        targetFreqHz = aoNorm * 50

        const desiredSignedFreq =
          conflict || controls.btn_estop || controls.vfd_fault_in
            ? 0
            : stf
              ? targetFreqHz
              : str
                ? -targetFreqHz
                : 0

        // Smooth VFD accel/decel ramp (100 Hz/s -> 0..50Hz in 0.5s)
        const maxDelta = 100 * dt
        const diff = desiredSignedFreq - outputFreqHz
        if (Math.abs(diff) <= maxDelta) {
          outputFreqHz = desiredSignedFreq
        } else {
          outputFreqHz += Math.sign(diff) * maxDelta
        }

        // 4-pole induction motor rated ~1450 rpm @ 50Hz => 29 rpm/Hz
        signedRpm = outputFreqHz * 29

        if (outputFreqHz > 10) sawFwd = true
        if (outputFreqHz < -10 && sawFwd) {
          sawRev = true
          completedCycles += 1
          sawFwd = false
          sawRev = false
        }
        void sawRev

        emitter.setChannel('vfd_stf', stf)
        emitter.setChannel('vfd_str', str)
        emitter.setChannel('lamp_run', Boolean(io.doValues.lamp_run))

        const absFreqTenth = Math.round(Math.abs(outputFreqHz) * 10)
        const absRpm = Math.round(Math.abs(signedRpm))
        const dir: -1 | 0 | 1 = outputFreqHz > 0.5 ? 1 : outputFreqHz < -0.5 ? -1 : 0

        return {
          diValues: {
            btn_estop: Boolean(controls.btn_estop),
            vfd_fault_in: Boolean(controls.vfd_fault_in),
          },
          aiNormalized: {},
          hmiFeedbackWrites: [
            { regIndex: 10, value: absFreqTenth },
            { regIndex: 11, value: absRpm },
            { regIndex: 12, value: dir },
            { regIndex: 13, value: safety.hasActiveAlarms ? 2 : controls.btn_estop ? 1 : 0 },
          ],
        }
      },
      snapshot() {
        const dir: -1 | 0 | 1 = outputFreqHz > 0.5 ? 1 : outputFreqHz < -0.5 ? -1 : 0
        return {
          sceneId: 'A-09',
          title: A09_DEF.title,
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
            phaseLabel:
              dir === 1
                ? `正转运行 ${Math.abs(outputFreqHz).toFixed(1)} Hz`
                : dir === -1
                  ? `反转运行 ${Math.abs(outputFreqHz).toFixed(1)} Hz`
                  : '变频停机待命',
            motorRpm: Math.round(Math.abs(signedRpm)),
            motorDirection: dir,
            vfdOutputFreqHz: Number(Math.abs(outputFreqHz).toFixed(2)),
            vfdTargetFreqHz: Number(targetFreqHz.toFixed(2)),
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

/* ========================================================================== */
/* A-10: 基于触摸屏的变频器多段速控制实训 (2 DI + HMI / 5 DO)                   */
/* ========================================================================== */

const A10_ST_SOURCE = `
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

(* 3-bit binary encoding on RH / RM / RL for 1..7 multi-speed levels *)
vfd_rl := (eff_step = 1) OR (eff_step = 3) OR (eff_step = 5) OR (eff_step = 7);
vfd_rm := (eff_step = 2) OR (eff_step = 3) OR (eff_step = 6) OR (eff_step = 7);
vfd_rh := (eff_step = 4) OR (eff_step = 5) OR (eff_step = 6) OR (eff_step = 7);
END_PROGRAM
`.trim()

const MULTI_SPEED_HZ: readonly number[] = [0, 10, 18, 25, 32, 38, 44, 50]

const A10_DEF: BenchmarkSceneDefinition = {
  id: 'A-10',
  title: '基于触摸屏的变频器多段速控制实训',
  category: 'hmi',
  includesHmi: true,
  hasAnalog: false,
  ports: [
    { portId: 'btn_estop', direction: 'DI', upiChannel: 0, label: '急停按钮 SB0' },
    { portId: 'vfd_fault_in', direction: 'DI', upiChannel: 1, label: '变频器故障接点' },
    { portId: 'vfd_stf', direction: 'DO', upiChannel: 0, label: '变频器启动端子 STF' },
    { portId: 'vfd_rh', direction: 'DO', upiChannel: 1, label: '高速段端子 RH (P4)' },
    { portId: 'vfd_rm', direction: 'DO', upiChannel: 2, label: '中速段端子 RM (P5)' },
    { portId: 'vfd_rl', direction: 'DO', upiChannel: 3, label: '低速段端子 RL (P6)' },
    { portId: 'lamp_run', direction: 'DO', upiChannel: 4, label: '运行指示灯 HL1' },
  ],
  hmiBindings: [
    { regIndex: 0, name: '目标多段速档位 (0..7)', siemensAddress: 'MW20', mitsubishiAddress: 'D100', direction: 'HMI_TO_PLC' },
    { regIndex: 1, name: '自动阶梯循环开关 (0/1)', siemensAddress: 'MW22', mitsubishiAddress: 'D101', direction: 'HMI_TO_PLC' },
    { regIndex: 10, name: '变频器输出频率 (0.1Hz)', siemensAddress: 'MW40', mitsubishiAddress: 'D110', direction: 'PLC_TO_HMI', unit: '0.1Hz' },
    { regIndex: 11, name: '皮带电机转速 (rpm)', siemensAddress: 'MW42', mitsubishiAddress: 'D111', direction: 'PLC_TO_HMI', unit: 'rpm' },
    { regIndex: 12, name: '当前运行档位 (0..7)', siemensAddress: 'MW44', mitsubishiAddress: 'D112', direction: 'PLC_TO_HMI' },
  ],
  operatorControls: [
    { id: 'btn_estop', label: '急停拍下 SB0', kind: 'toggle', defaultValue: false },
    { id: 'vfd_fault_in', label: '模拟变频器故障', kind: 'toggle', defaultValue: false },
  ],
  demoStSource: A10_ST_SOURCE,
  demoStInputMap: {
    btn_estop: { kind: 'PORT', portId: 'btn_estop' },
    vfd_fault_in: { kind: 'PORT', portId: 'vfd_fault_in' },
    hmi_step_sel: { kind: 'HMI', regIndex: 0 },
    hmi_auto_demo: { kind: 'HMI', regIndex: 1 },
  },
  demoStOutputMap: {
    vfd_stf: { kind: 'PORT', portId: 'vfd_stf' },
    vfd_rh: { kind: 'PORT', portId: 'vfd_rh' },
    vfd_rm: { kind: 'PORT', portId: 'vfd_rm' },
    vfd_rl: { kind: 'PORT', portId: 'vfd_rl' },
    lamp_run: { kind: 'PORT', portId: 'lamp_run' },
    hmi_active_step: { kind: 'HMI', regIndex: 12 },
  },
  createRuntime(): AutomationSceneRuntime {
    const belt = new ConveyorBeltTrait({ id: 'load_belt_a10', lengthM: 1.2, nominalSpeedMps: 1.0 })
    const actuator = new LinearActuatorTrait({ id: 'tensioner_a10', maxM: 0.1, speedMps: 0.05 })
    const emitter = new VisualEmitterTrait({
      id: 'vfd_panel_a10',
      channelIds: ['vfd_stf', 'vfd_rh', 'vfd_rm', 'vfd_rl', 'lamp_run'],
    })
    const safety = new SafetyRuleMonitorTrait('a10_safety')
    const controls: Record<string, number | boolean> = {
      btn_estop: false,
      vfd_fault_in: false,
    }

    let simTime = 0
    let lastTick = 0
    let outputFreqHz = 0
    let activeStep = 0
    let completedCycles = 0
    const seenSteps = new Set<number>()

    return {
      definition: A10_DEF,
      reset() {
        belt.reset()
        actuator.reset(0.05)
        emitter.reset()
        safety.reset()
        simTime = 0
        lastTick = 0
        outputFreqHz = 0
        activeStep = 0
        completedCycles = 0
        seenSteps.clear()
        controls.btn_estop = false
        controls.vfd_fault_in = false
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

        const stf = Boolean(io.doValues.vfd_stf)
        const rh = Boolean(io.doValues.vfd_rh)
        const rm = Boolean(io.doValues.vfd_rm)
        const rl = Boolean(io.doValues.vfd_rl)

        safety.evaluate('estop_run_violation', Boolean(controls.btn_estop) && stf, {
          severity: 'error',
          message: '急停安全联锁违章：急停按钮拍下期间禁止保持 STF 启动信号！',
          tick,
        })

        const encodedStep = (rh ? 4 : 0) + (rm ? 2 : 0) + (rl ? 1 : 0)
        activeStep = stf && !controls.btn_estop && !controls.vfd_fault_in ? encodedStep : 0
        const targetHz = MULTI_SPEED_HZ[activeStep] ?? 0

        const maxDelta = 120 * dt
        const diff = targetHz - outputFreqHz
        if (Math.abs(diff) <= maxDelta) {
          outputFreqHz = targetHz
        } else {
          outputFreqHz += Math.sign(diff) * maxDelta
        }

        const rpm = Math.round(outputFreqHz * 29)
        belt.step(dt, { run: outputFreqHz > 0.5, speedScale: outputFreqHz / 50 }, null)

        if (activeStep > 0) {
          seenSteps.add(activeStep)
        } else if (seenSteps.size >= 3) {
          completedCycles += 1
          seenSteps.clear()
        }

        emitter.setChannel('vfd_stf', stf)
        emitter.setChannel('vfd_rh', rh)
        emitter.setChannel('vfd_rm', rm)
        emitter.setChannel('vfd_rl', rl)
        emitter.setChannel('lamp_run', Boolean(io.doValues.lamp_run))

        return {
          diValues: {
            btn_estop: Boolean(controls.btn_estop),
            vfd_fault_in: Boolean(controls.vfd_fault_in),
          },
          aiNormalized: {},
          hmiFeedbackWrites: [
            { regIndex: 10, value: Math.round(outputFreqHz * 10) },
            { regIndex: 11, value: rpm },
            { regIndex: 12, value: activeStep },
          ],
        }
      },
      snapshot() {
        const rpm = Math.round(outputFreqHz * 29)
        return {
          sceneId: 'A-10',
          title: A10_DEF.title,
          tick: lastTick,
          simTimeSeconds: Number(simTime.toFixed(2)),
          conveyors: [belt.snapshot()],
          actuators: [actuator.snapshot()],
          sensors: [],
          tanks: [],
          emitters: [emitter.snapshot()],
          safety: safety.snapshot(),
          metrics: {
            completedCycles,
            phaseLabel:
              activeStep > 0
                ? `${activeStep} 档速运行 (${outputFreqHz.toFixed(1)} Hz / ${rpm} rpm)`
                : '多段速待机 (0 档)',
            motorRpm: rpm,
            motorDirection: outputFreqHz > 0.5 ? 1 : 0,
            vfdOutputFreqHz: Number(outputFreqHz.toFixed(2)),
            vfdTargetFreqHz: MULTI_SPEED_HZ[activeStep] ?? 0,
            activeSpeedStep: activeStep,
          },
          operatorControls: { ...controls },
        }
      },
    }
  },
}

export const BENCHMARK_SCENE_REGISTRY: Readonly<
  Record<BenchmarkAutomationSceneId, BenchmarkSceneDefinition>
> = {
  'A-01': A01_DEF,
  'A-02': A02_DEF,
  'A-03': A03_DEF,
  'A-04': A04_DEF,
  'A-05': A05_DEF,
  'A-06': A06_DEF,
  'A-07': A07_DEF,
  'A-08': A08_DEF,
  'A-09': A09_DEF,
  'A-10': A10_DEF,
  'A-11': A11_DEF,
  'A-12': A12_DEF,
  'A-13': A13_DEF,
  'A-14': A14_DEF,
  'A-15': A15_DEF,
  'A-16': A16_DEF,
  'A-17': A17_DEF,
  'A-18': A18_DEF,
  'A-19': A19_DEF,
  'A-20': A20_DEF,
}

export function getBenchmarkSceneDefinition(
  sceneId: string,
): BenchmarkSceneDefinition | null {
  return isBenchmarkAutomationSceneId(sceneId) ? BENCHMARK_SCENE_REGISTRY[sceneId] : null
}
