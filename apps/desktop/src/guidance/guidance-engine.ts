import {
  evaluateElectricalTopologyEquivalence,
  isWireFullyTightened,
  terminalKey,
  type MotorBridgeMode,
  type PlcConnectionState,
  type PlcProject,
  type WireColor,
  type WireCrossSectionMm2,
  type WireInstance,
} from '@plc-sim/core'
import {
  buildStandardElectricalLabNetlist,
  buildVfdTestBench,
  type StandardElectricalLabId,
} from '@plc-sim/circuit-solver'
import {
  isBenchmarkAutomationSceneId,
  type TroubleshootingAuditSummary,
} from '@plc-sim/sim-worker'
import { isStandardElectricalLabId } from '../labs/lab-layouts'
import type { AutomationGuidanceSummary } from '../store/sim-telemetry-store'
import type { ElectricalEntryMode, WirePhaseCode } from '../store/workbench-store'
import type { SerializedCircuitSnapshot } from '../worker/sim-protocol'
import {
  advanceVerificationMilestones,
  createInitialVerificationMilestones,
  type VerificationMilestonesState,
} from './verification-milestones'

export type GuidanceMode = 'electrical_practice' | 'troubleshooting_exam' | 'plc_automation'

export interface GuidanceStepItem {
  readonly id: string
  readonly title: string
  readonly detail: string
  readonly status: 'done' | 'active' | 'pending'
  readonly progressText?: string
}

export interface GuidedNextWireHint {
  readonly wireId: string
  readonly fromKey: string
  readonly toKey: string
  readonly fromLabel: string
  readonly toLabel: string
  readonly circuitGroup: 'power' | 'control'
  readonly color: WireColor
  readonly phaseCode: WirePhaseCode
  readonly crossSectionMm2: WireCrossSectionMm2
  readonly reason: string
}

export type HeroActionKind =
  | 'power_off'
  | 'bench_power_off'
  | 'motor_bridge'
  | 'wire'
  | 'wire_remove'
  | 'unfastened'
  | 'power_on'
  | 'measure'
  | 'plc_action'
  | 'complete'

export interface HeroActionPrompt {
  readonly kind: HeroActionKind
  readonly badge: string
  readonly title: string
  readonly detail: string
  readonly tone: 'accent' | 'warn' | 'err' | 'ok'
  readonly ctaLabel?: string
  readonly wireHint?: GuidedNextWireHint
  readonly wrongWireId?: string
  readonly wrongWireLabel?: string
}

export interface GuidanceEvaluation {
  readonly mode: GuidanceMode
  readonly progressScope?: 'commissioning' | 'coding'
  readonly heading: string
  readonly summary: string
  readonly antiSpoilerLocked: boolean
  readonly autonomousHidden: boolean
  readonly heroAction: HeroActionPrompt
  readonly steps: readonly GuidanceStepItem[]
  readonly completedCount: number
  readonly totalCount: number
  readonly nextWireHint: GuidedNextWireHint | null
  readonly wrongWireIds: readonly string[]
  readonly looseWireCount: number
  readonly powerMatchedCount: number
  readonly powerTotalCount: number
  readonly controlMatchedCount: number
  readonly controlTotalCount: number
}

export interface PlcCodingGuidanceStatus {
  readonly mode: 'demo' | 'guided' | 'autonomous'
  readonly blanksFilled: number
  readonly blanksTotal: number
  readonly compileStatus: 'empty' | 'editing' | 'compiled' | 'error'
  readonly errorCount: number
  readonly hasEffectiveInstructions?: boolean
  readonly downloadedSynced: boolean
  readonly selfCheckPassed: boolean
}

export interface GuidanceDiscreteState {
  readonly wires?: readonly WireInstance[]
  readonly benchSupplyOn?: boolean
  readonly upstreamSupplyLive?: boolean
  readonly mainPowerEnergized?: boolean
  readonly shortCircuitDetected?: boolean
  readonly audit?: TroubleshootingAuditSummary | null
  readonly motorBridges?: Readonly<Record<string, MotorBridgeMode>>
  readonly plcBridgeState?: PlcConnectionState
  readonly isMockLoopback?: boolean
  readonly automationSummary?: AutomationGuidanceSummary | null
  readonly builtinPlcProgramSource?: 'demo' | 'student'
}

export interface GuidanceContextInput {
  readonly project: PlcProject
  readonly simSnap?: SerializedCircuitSnapshot | null
  readonly discreteState?: GuidanceDiscreteState
  readonly verificationMilestones?: VerificationMilestonesState | null
  readonly constructionMode: 'strict' | 'fast'
  readonly wirePrepState?: 'raw' | 'stripped' | 'crimped'
  readonly electricalEntryMode?: ElectricalEntryMode
  readonly plcCodingStatus?: PlcCodingGuidanceStatus | null
  readonly show3dIoTags?: boolean
  readonly faultObservedWithPower?: boolean
  readonly schematicOpenedOnce?: boolean
  readonly meterMeasuredOnce?: boolean
  readonly suspectBranchMeasuredOnce?: boolean
  readonly sourceOnlyMeasuredOnce?: boolean
  readonly repairedOnce?: boolean
  readonly ticketSubmittedPassed?: boolean
}

const VALID_CROSS_SECTIONS: readonly WireCrossSectionMm2[] = [0.5, 0.75, 1.0, 1.5, 2.5, 4.0]

function normalizeCrossSectionMm2(val: number): WireCrossSectionMm2 {
  for (const cs of VALID_CROSS_SECTIONS) {
    if (Math.abs(cs - val) < 0.05) return cs
  }
  return val >= 2.0 ? 2.5 : 1.0
}

function wireColorToPhaseCode(color: WireColor): WirePhaseCode {
  switch (color) {
    case 'L1_YELLOW':
      return 'L1'
    case 'L2_GREEN':
      return 'L2'
    case 'L3_RED':
      return 'L3'
    case 'N_LIGHT_BLUE':
      return 'N'
    case 'PE_YELLOW_GREEN':
      return 'PE'
    case 'CTRL_BLACK':
      return 'CTRL_K'
    case 'DC24_BROWN':
      return 'DC24'
    case 'DC0_BLUE':
      return 'DC0'
    default:
      return 'CTRL_R'
  }
}

export function wireColorLabel(
  color: WireColor,
  circuitGroup?: 'power' | 'control',
): string {
  switch (color) {
    case 'L1_YELLOW':
      return 'L1 黄相'
    case 'L2_GREEN':
      return 'L2 绿相'
    case 'L3_RED':
      return 'L3 红相'
    case 'N_LIGHT_BLUE':
      return 'N 淡蓝零线'
    case 'PE_YELLOW_GREEN':
      return 'PE 黄绿地线'
    case 'CTRL_BLACK':
      return circuitGroup === 'power' ? '主回路黑线' : '控制黑线'
    case 'CTRL_RED':
      return '控制红线'
    case 'DC24_BROWN':
      return 'DC24V 棕线'
    case 'DC0_BLUE':
      return 'DC0V 蓝线'
    case 'DC_WHITE':
      return '信号白线'
  }
}

function isThreePhaseSourceComp(comp: PlcProject['components'][number]): boolean {
  return (
    comp.id === 'src' ||
    comp.catalogId === 'power-supply-3p' ||
    comp.parameters?.engineKind === 'THREE_PHASE_SOURCE'
  )
}

function collectUpstreamLiveTerminalKeys(
  project: PlcProject,
  wires: readonly WireInstance[],
): Set<string> {
  const live = new Set<string>()
  const queue: string[] = []
  for (const comp of project.components) {
    if (!isThreePhaseSourceComp(comp)) continue
    for (const termId of ['L1', 'L2', 'L3']) {
      const k = terminalKey(comp.id, termId)
      if (!live.has(k)) {
        live.add(k)
        queue.push(k)
      }
    }
  }
  const adj = new Map<string, string[]>()
  const link = (a: string, b: string): void => {
    const la = adj.get(a)
    if (la) la.push(b)
    else adj.set(a, [b])
    const lb = adj.get(b)
    if (lb) lb.push(a)
    else adj.set(b, [a])
  }
  for (const w of wires) {
    link(terminalKey(w.fromComponentId, w.fromTerminalId), terminalKey(w.toComponentId, w.toTerminalId))
  }
  for (const comp of project.components) {
    if (
      comp.catalogId === 'terminal-block-xt' ||
      comp.parameters?.engineKind === 'TERMINAL_BLOCK'
    ) {
      link(terminalKey(comp.id, '1'), terminalKey(comp.id, '2'))
    }
  }
  while (queue.length > 0) {
    const cur = queue.shift()!
    for (const nxt of adj.get(cur) ?? []) {
      if (!live.has(nxt)) {
        live.add(nxt)
        queue.push(nxt)
      }
    }
  }
  return live
}

/**
 * Checks whether a valid multimeter probe pair only inspected the normal power-source terminals
 * (e.g. PWR:L1 ↔ PWR:N = 220 V) without reaching any downstream circuit component.
 */
export function isSourceOnlyProbePair(
  redKey: string,
  blackKey: string,
  components: readonly PlcProject['components'][number][],
): boolean {
  const rCompId = redKey.split(':')[0] ?? ''
  const bCompId = blackKey.split(':')[0] ?? ''
  if (!rCompId || !bCompId) return false
  const isSrc = (id: string): boolean => {
    const c = components.find((item) => item.id === id)
    return c ? isThreePhaseSourceComp(c) : id === 'src'
  }
  return isSrc(rCompId) && isSrc(bCompId)
}

export type TroubleshootingMeasurementKind = 'invalid' | 'source_normal' | 'suspect_branch'

/**
 * Classifies a multimeter reading as valid troubleshooting diagnostic evidence:
 * - Rejects identical/self-shorting probes (`redKey === blackKey`), missing terminals,
 *   `OFF` range, fuse-blown or error readings.
 * - Requires genuine live voltage (`VAC/VDC`, `|V| >= 100 V`) before crediting
 *   power-source-only probing as "电源正常".
 * - Only credits `suspect_branch` when two distinct terminals include at least one
 *   downstream (non-source) circuit component.
 */
export function classifyTroubleshootingMeasurement(input: {
  readonly redKey: string | null | undefined
  readonly blackKey: string | null | undefined
  readonly reading: {
    readonly mode: string
    readonly numericValue: number | null
    readonly displayText: string
    readonly errorCode?: string
    readonly fuseBlown?: boolean
  }
  readonly components: readonly PlcProject['components'][number][]
}): TroubleshootingMeasurementKind {
  const red = input.redKey?.trim() ?? ''
  const black = input.blackKey?.trim() ?? ''
  if (!red || !black || !red.includes(':') || !black.includes(':') || red === black) {
    return 'invalid'
  }
  const { reading } = input
  const displayText = reading.displayText.trim()
  const isValidReading =
    reading.mode !== 'OFF' &&
    !reading.errorCode &&
    !reading.fuseBlown &&
    Boolean(displayText) &&
    displayText !== '---' &&
    displayText !== 'OFF'
  if (!isValidReading) return 'invalid'

  if (isSourceOnlyProbePair(red, black, input.components)) {
    const isVoltageRange = reading.mode === 'VAC' || reading.mode === 'VDC'
    const hasNormalSupplyVoltage =
      reading.numericValue !== null &&
      Number.isFinite(reading.numericValue) &&
      Math.abs(reading.numericValue) >= 100
    return isVoltageRange && hasNormalSupplyVoltage ? 'source_normal' : 'invalid'
  }
  return 'suspect_branch'
}

interface LabWiringCopy {
  readonly powerTitle: string
  readonly powerDetail: string
  readonly controlTitle: string
  readonly controlDetail: string
  readonly startButtonHint: string
}

function getLabWiringCopy(sceneId: string, isVfdBench: boolean): LabWiringCopy {
  if (isVfdBench) {
    return {
      powerTitle: '搭接三相主动力与变频输出回路',
      powerDetail:
        '选用黄/绿/红相线及主回路黑线，按原理图连接电源 → QF1 → FU1 → UF1 (R/S/T) 及 UF1 (U/V/W) → M1 (U1/V1/W1)。',
      controlTitle: '搭接控制电源保护支路',
      controlDetail: '按原理图连接 QF1 (T1) → FU2 (1) 控制电源熔断器进线支路。',
      startButtonHint: '变频器启动键',
    }
  }
  switch (sceneId) {
    case 'E-01':
      return {
        powerTitle: '搭接三相主动力回路',
        powerDetail:
          '选用黄/绿/红相线及主回路黑线，按原理图连接电源 → QF1 → FU1 → KM1 → FR1 → M1。',
        controlTitle: '搭接自锁控制回路',
        controlDetail: '连接 FU2 → FR1 常闭 → 停止 SB1 → 启动 SB2 与 KM1(13-14) 自锁 → KM1 线圈。',
        startButtonHint: 'SB2',
      }
    case 'E-02':
      return {
        powerTitle: '搭接三相主动力回路',
        powerDetail:
          '选用黄/绿/红相线及主回路黑线，按原理图连接电源 → QF1 → FU1 → KM1 → M1（本课直连电机，无热继电器 FR）。',
        controlTitle: '搭接点动控制回路',
        controlDetail:
          '连接 FU2 → 点动按钮 SB1(3-4 常开) → KM1 线圈(A1-A2) → N 零线（无停止按钮与自锁触点）。',
        startButtonHint: 'SB1',
      }
    case 'E-03':
      return {
        powerTitle: '搭接双电机三相主动力回路',
        powerDetail:
          '按原理图连接电源 → QF1 → FU1 → KM1/FR1 → M1 及 KM2/FR2 → M2 两条主动力支路。',
        controlTitle: '搭接顺序启动控制回路',
        controlDetail: '连接 M1 自锁支路与经 KM1 常开联锁的 M2 顺序启动/停止控制支路。',
        startButtonHint: 'M1 启动 SB2（再按 M2 启动 SB4）',
      }
    case 'E-04':
      return {
        powerTitle: '搭接三相主动力回路',
        powerDetail:
          '选用黄/绿/红相线及主回路黑线，按原理图连接电源 → QF1 → FU1 → KM1 → FR1 → M1。',
        controlTitle: '搭接两地/多地控制回路',
        controlDetail: '两地停止常闭(SB11/SB21)串联、两地启动常开(SB12/SB22)并联并与 KM1 自锁触点配合。',
        startButtonHint: 'SB12 或 SB22',
      }
    case 'E-05':
      return {
        powerTitle: '搭接正反转主动力回路（含换相）',
        powerDetail:
          '按原理图连接 QF1 → FU1 → KM1(正序)/KM2(L1↔L3 换相) → FR1 → M1 主动力回路。',
        controlTitle: '搭接双重联锁控制回路',
        controlDetail: '连接 FU2、FR1 常闭、SB1 停止、复合按钮 SB2/SB3 机械互锁及 KM1/KM2 电气互锁支路。',
        startButtonHint: 'SB2（正转）或 SB3（反转）',
      }
    case 'E-06':
      return {
        powerTitle: '搭接三相主动力回路',
        powerDetail:
          '选用黄/绿/红相线及主回路黑线，按原理图连接电源 → QF1 → FU1 → KM1 → FR1 → M1。',
        controlTitle: '搭接过载保护与指示灯回路',
        controlDetail: '连接 FR1(95-96) 脱扣保护、SB1/SB2 自锁、运行灯 HL1 及 FR1(97-98) 过载指示灯 HL2。',
        startButtonHint: 'SB2',
      }
    case 'E-07':
      return {
        powerTitle: '搭接 Y-△ 六线主动力回路',
        powerDetail:
          '拆下 M1 连片，按原理图连接 KM → FR1 → M1(U1/V1/W1)，以及 KMY 星形短接与 KM△ 三角形至 M1(U2/V2/W2)。',
        controlTitle: '搭接 Y-△ 延时切换控制回路',
        controlDetail: '连接 FU2、FR1、SB1/SB2、KM 自锁、KT 时间继电器延时切换及 KMY/KM△ 互锁触点。',
        startButtonHint: 'SB2',
      }
    case 'E-08':
      return {
        powerTitle: '搭接运行与直流能耗制动主回路',
        powerDetail:
          '按原理图连接 QF1 → FU1 → KM1 → FR1 → M1，以及 KM2 → TC → VC → R → M1(U1/V1) 直流制动支路。',
        controlTitle: '搭接运行与定时制动控制回路',
        controlDetail: '连接运行自锁 KM1、复合停止/制动按钮 SB1、KT 延时断电触点及 KM1/KM2 互锁支路。',
        startButtonHint: 'SB2',
      }
    default:
      return {
        powerTitle: '搭接三相主动力回路',
        powerDetail: '选用黄/绿/红相线及主回路黑线，按本课原理图完成主动力回路接线。',
        controlTitle: '搭接控制回路',
        controlDetail: '按本课原理图连接 FU2 熔断器、按钮、继电器/接触器线圈与辅助触点。',
        startButtonHint: '启动按钮',
      }
  }
}

function getReferenceWiresForScene(sceneId: string): readonly WireInstance[] {
  if (isStandardElectricalLabId(sceneId)) {
    return buildStandardElectricalLabNetlist(sceneId as StandardElectricalLabId).wires
  }
  if (sceneId === 'VFD-BENCH') {
    return buildVfdTestBench().wires
  }
  return []
}

function formatTerminalLabel(project: PlcProject, compId: string, termId: string): string {
  const comp = project.components.find((c) => c.id === compId)
  const des = comp?.designator ?? compId.toUpperCase()
  return `${des}:${termId}`
}

function markStepStatuses(
  rawSteps: readonly {
    readonly id: string
    readonly title: string
    readonly detail: string
    readonly done: boolean
    readonly progressText?: string
  }[],
): GuidanceStepItem[] {
  let activeAssigned = false
  return rawSteps.map((s) => {
    if (s.done) {
      return {
        id: s.id,
        title: s.title,
        detail: s.detail,
        status: 'done',
        progressText: s.progressText,
      }
    }
    if (!activeAssigned) {
      activeAssigned = true
      return {
        id: s.id,
        title: s.title,
        detail: s.detail,
        status: 'active',
        progressText: s.progressText,
      }
    }
    return {
      id: s.id,
      title: s.title,
      detail: s.detail,
      status: 'pending',
      progressText: s.progressText,
    }
  })
}

/**
 * Evaluates live Turn-by-Turn Hero Action + step directory for electrical practice,
 * autonomous wiring, anti-spoiler troubleshooting exam, and PLC automation commissioning.
 */
export function evaluateWorkbenchGuidance(input: GuidanceContextInput): GuidanceEvaluation {
  const { project, constructionMode } = input
  const simSnap = input.simSnap ?? null
  const discrete = input.discreteState
  const entryMode: ElectricalEntryMode = input.electricalEntryMode ?? 'guided'
  const wires = discrete?.wires ?? simSnap?.wireInstances ?? project.wires
  const looseWireCount = wires.filter((w) => !isWireFullyTightened(w)).length
  const mainPowerEnergized = Boolean(discrete?.mainPowerEnergized ?? simSnap?.mainPowerEnergized)
  const upstreamSupplyLive = Boolean(discrete?.upstreamSupplyLive ?? simSnap?.upstreamSupplyLive)
  const shortCircuitDetected = Boolean(
    discrete?.shortCircuitDetected ?? simSnap?.shortCircuitDetected,
  )
  const audit = discrete?.audit ?? simSnap?.audit ?? null

  // 1. PLC Automation Scene Commissioning / Coding Guidance (A-01..A-20)
  if (isBenchmarkAutomationSceneId(project.sceneId)) {
    const auto = simSnap?.automation ?? null
    const snap = auto?.sceneSnapshot ?? null
    const autoSummary = discrete?.automationSummary ?? null
    const plcBridgeState = discrete?.plcBridgeState ?? simSnap?.plcBridge.state
    const isExternalSynced = plcBridgeState === 'PlcRunSynced'
    const builtinRunning = autoSummary
      ? autoSummary.builtinPlcRunning
      : Boolean(auto?.builtinPlcRunning)
    const programSource: 'demo' | 'student' =
      discrete?.builtinPlcProgramSource ??
      auto?.builtinPlcProgramSource ??
      'demo'
    const plcRunning = builtinRunning || isExternalSynced
    const hasMappings = project.ioMappings.length > 0
    const anyMotionOrActive = autoSummary
      ? autoSummary.anyMotionOrActive
      : Boolean(
          snap &&
            (snap.conveyors.some((c) => Math.abs(c.speedMps) > 0.01) ||
              snap.emitters.some((e) => Object.values(e.channels).some(Boolean)) ||
              snap.sensors.some((s) => s.triggered) ||
              snap.metrics.completedCycles > 0),
        )
    const completedCycles = autoSummary
      ? (autoSummary.completedCycles ?? 0)
      : (snap?.metrics.completedCycles ?? 0)
    const processCycleVerified = completedCycles >= 1
    const alarmCount = autoSummary
      ? autoSummary.alarmCount
      : (snap?.safety.activeAlarms.length ?? 0)
    const firstAlarmMessage = autoSummary
      ? autoSummary.firstAlarmMessage
      : (snap?.safety.activeAlarms[0]?.message ?? null)
    const zeroAlarms = alarmCount === 0
    const coding = input.plcCodingStatus ?? null

    // Guided / Autonomous LD coding mode: completion MUST reflect the student's own program & self-check,
    // never the standard demo program or an external PLC commissioning link running in the background!
    if (coding && (coding.mode === 'guided' || coding.mode === 'autonomous') && !isExternalSynced) {
      const isGuided = coding.mode === 'guided'
      const hasInstructions =
        coding.hasEffectiveInstructions ?? coding.compileStatus !== 'empty'
      const editDone = isGuided
        ? coding.blanksTotal > 0
          ? coding.blanksFilled >= coding.blanksTotal
          : hasInstructions && coding.compileStatus === 'compiled'
        : hasInstructions
      const compileDone =
        hasInstructions && coding.compileStatus === 'compiled' && coding.errorCount === 0
      const studentDownloadedSynced =
        compileDone && programSource === 'student' && coding.downloadedSynced
      const studentRunningSynced = builtinRunning && studentDownloadedSynced
      const downloadDone = studentDownloadedSynced
      const selfCheckDone = compileDone && coding.selfCheckPassed
      const demoRunningDuringCoding = builtinRunning && programSource === 'demo'

      const steps = markStepStatuses([
        {
          id: 'plc_code_edit',
          title: isGuided ? '完成梯形图引导填空' : '编写梯形图控制网络',
          detail: isGuided
            ? '在底部「梯形图」编辑器中点击虚线高亮的「? 待填」槽位，填入正确操作数或定时参数。'
            : '从调色板拖入或按快捷键插入触点、线圈与定时器，构建完整控制逻辑。',
          done: editDone,
          progressText: isGuided
            ? coding.blanksTotal > 0
              ? `填空 ${coding.blanksFilled}/${coding.blanksTotal}`
              : hasInstructions
                ? '已就绪'
                : '待编写'
            : hasInstructions
              ? '已编写'
              : '待添加指令',
        },
        {
          id: 'plc_code_compile',
          title: '通过梯形图语法与地址编译',
          detail: '修正标红的未定义地址、缺失操作数或语法诊断错误，直至状态栏显示「已编译」。',
          done: compileDone,
          progressText:
            coding.errorCount > 0
              ? `错误 ${coding.errorCount}`
              : compileDone
                ? '已编译'
                : hasInstructions
                  ? '待编译'
                  : '待添加指令',
        },
        {
          id: 'plc_code_download',
          title: '下载并运行我的程序',
          detail: '点击梯形图工具条「下载并运行我的程序」，将你的草稿写入内置软 PLC 驱动 3D 场景。',
          done: downloadDone,
          progressText: studentRunningSynced
            ? '我的程序运行中'
            : studentDownloadedSynced
              ? '已下载（待运行）'
              : demoRunningDuringCoding
                ? '当前为标准示范'
                : builtinRunning && programSource === 'student' && !coding.downloadedSynced
                  ? '草稿未下载'
                  : '待下载',
        },
        {
          id: 'plc_code_self_check',
          title: '通过我的程序运行自检',
          detail: '点击梯形图工具条「运行自检」，验证你的程序在无安全告警下完成完整工艺循环。',
          done: selfCheckDone,
          progressText: selfCheckDone ? '自检通过' : '待自检',
        },
      ])

      const completedCount = steps.filter((s) => s.status === 'done').length
      const allCodingDone = downloadDone && selfCheckDone
      const heroAction: HeroActionPrompt = allCodingDone
        ? {
            kind: 'complete',
            badge: '编程自检通过',
            title: `${project.sceneId} 我的程序已通过自检`,
            detail: '你的梯形图草稿已下载运行并通过工艺循环与安全联锁自动校验，可继续在线监控或保存工程。',
            tone: 'ok',
          }
        : alarmCount > 0 && programSource === 'student'
          ? {
              kind: 'plc_action',
              badge: '安全联锁告警',
              title: `我的程序触发 ${alarmCount} 项联锁告警`,
              detail: firstAlarmMessage ?? '请检查梯形图互锁与限位条件，修改后重新下载。',
              tone: 'err',
              ctaLabel: '查看监控面板',
            }
          : demoRunningDuringCoding
            ? {
                kind: 'plc_action',
                badge: '当前为标准示范',
                title: '3D 正在演示标准示范（非你的程序）',
                detail:
                  coding.errorCount > 0
                    ? `你的草稿尚有 ${coding.errorCount} 处编译错误${isGuided && coding.blanksTotal > 0 ? `（填空 ${coding.blanksFilled}/${coding.blanksTotal}）` : ''}；标准示范不会计入编程完成度，请在编辑器完成后点「下载并运行我的程序」。`
                    : '标准示范仅供观察参考，不会计入编程完成度；请在梯形图编辑器点「下载并运行我的程序」并执行「运行自检」。',
                tone: 'warn',
                ctaLabel: '打开梯形图编辑器',
              }
            : !editDone
              ? {
                  kind: 'plc_action',
                  badge: isGuided ? `引导填空 ${coding.blanksFilled}/${coding.blanksTotal}` : '自主编程',
                  title: isGuided
                    ? `还有 ${Math.max(1, coding.blanksTotal - coding.blanksFilled)} 处填空待完成`
                    : '请先在梯形图编辑器编写控制网络',
                  detail: '完成梯形图编辑并通过编译后，再点击「下载并运行我的程序」驱动 3D 场景。',
                  tone: 'accent',
                  ctaLabel: '打开梯形图编辑器',
                }
              : !compileDone
                ? {
                    kind: 'plc_action',
                    badge: coding.errorCount > 0 ? `编译错误 (${coding.errorCount})` : '等待编译',
                    title:
                      coding.errorCount > 0
                        ? `请先修复 ${coding.errorCount} 处梯形图错误`
                        : '正在校验梯形图草稿…',
                    detail: '点击底部编辑器中的错误诊断项可定位对应元素，编译通过后方可下载运行。',
                    tone: 'warn',
                    ctaLabel: '打开梯形图编辑器',
                  }
                : !downloadDone
                  ? {
                      kind: 'plc_action',
                      badge: selfCheckDone ? '自检通过 · 待下载' : '待下载运行',
                      title: selfCheckDone
                        ? '自检已通过，请下载并运行我的程序'
                        : '草稿已编译，请下载并运行我的程序',
                      detail: '点击梯形图编辑器中的「下载并运行我的程序」，将你的程序写入软 PLC 并观察 3D 动作。',
                      tone: 'accent',
                      ctaLabel: '打开梯形图编辑器',
                    }
                  : {
                      kind: 'plc_action',
                      badge: '待运行自检',
                      title: '我的程序已下载，请执行运行自检',
                      detail: '点击梯形图编辑器中的「运行自检」，验证工艺循环与零安全告警后即可完成本课。',
                      tone: 'accent',
                      ctaLabel: '打开梯形图编辑器',
                    }

      return {
        mode: 'plc_automation',
        progressScope: 'coding',
        heading: `${project.sceneId} ${isGuided ? '引导编程' : '自主编程'}向导`,
        summary: heroAction.detail,
        antiSpoilerLocked: false,
        autonomousHidden: false,
        heroAction,
        steps,
        completedCount,
        totalCount: steps.length,
        nextWireHint: null,
        wrongWireIds: [],
        looseWireCount,
        powerMatchedCount: 0,
        powerTotalCount: 0,
        controlMatchedCount: 0,
        controlTotalCount: 0,
      }
    }

    const activeSourceLabel = isExternalSynced
      ? input.discreteState?.isMockLoopback
        ? '本地环回'
        : '外部 PLC'
      : programSource === 'student'
        ? '我的程序'
        : '标准示范'

    const steps = markStepStatuses([
      {
        id: 'plc_observe_io',
        title: '开启 3D I/O 标签认识现场点位',
        detail: '点击视口栏「3D I/O」在右侧工业岛台上查看传感器与执行器地址，单击标签可在线强制测试。',
        done: Boolean(input.show3dIoTags) || plcRunning,
      },
      {
        id: 'plc_verify_mapping',
        title: '核对自由 I/O 地址映射表',
        detail: '打开「I/O 映射」确认输入/输出地址合法，连接实体真机时建议套用免覆盖模板。',
        done: hasMappings,
        progressText: `${project.ioMappings.length} 点位`,
      },
      {
        id: 'plc_start_controller',
        title: '运行标准示范或连接外部 PLC',
        detail: '点击顶栏「运行标准示范」观察参考工艺循环，或在右侧联调面板连接博途 / GX Works2。',
        done: plcRunning,
        progressText: plcRunning ? `${activeSourceLabel}运行中` : '待启动',
      },
      {
        id: 'plc_verify_process',
        title: '验证工艺循环与安全联锁',
        detail: '使用底栏操控台或 7 寸 HMI 触摸屏启动工艺并完成至少 1 次完整循环，确认无安全联锁告警。',
        done: plcRunning && processCycleVerified && zeroAlarms,
        progressText: !zeroAlarms
          ? `告警 ${alarmCount}`
          : processCycleVerified
            ? '循环已验证'
            : '待完成 1 次循环',
      },
    ])

    const completedCount = steps.filter((s) => s.status === 'done').length
    const heroAction: HeroActionPrompt =
      alarmCount > 0
        ? {
            kind: 'plc_action',
            badge: '安全联锁告警',
            title: `检测到 ${alarmCount} 项工艺安全告警`,
            detail: firstAlarmMessage ?? '请检查限位与互锁条件并复位场景。',
            tone: 'err',
            ctaLabel: '查看监控面板',
          }
        : !plcRunning
          ? {
              kind: 'plc_action',
              badge: '联调第一步',
              title: '运行标准示范或连接外部 PLC',
              detail: '点击顶栏「运行标准示范」观察参考工艺流程，也可打开梯形图编写程序或连接外部 PLC。',
              tone: 'accent',
              ctaLabel: '打开 I/O 映射表',
            }
          : !processCycleVerified
            ? {
                kind: 'plc_action',
                badge: `${activeSourceLabel}已连接`,
                title: '请启动工艺并完成至少 1 次完整循环',
                detail: '当前控制器已联机但尚未完成工艺循环；请使用底栏操控台、3D I/O 浮标或 HMI 启动设备完成至少 1 次完整周期。',
                tone: 'accent',
              }
            : {
                kind: 'complete',
                badge: `${activeSourceLabel}运行中`,
                title: `${project.sceneId} ${activeSourceLabel}工艺循环运行正常`,
                detail: '已完成工艺循环且无安全联锁告警，可继续点击 3D I/O 标签进行在线强制测试。',
                tone: 'ok',
              }

    return {
      mode: 'plc_automation',
      progressScope: 'commissioning',
      heading: `${project.sceneId} PLC 联调向导`,
      summary: heroAction.detail,
      antiSpoilerLocked: false,
      autonomousHidden: false,
      heroAction,
      steps,
      completedCount,
      totalCount: steps.length,
      nextWireHint: null,
      wrongWireIds: [],
      looseWireCount,
      powerMatchedCount: 0,
      powerTotalCount: 0,
      controlMatchedCount: 0,
      controlTotalCount: 0,
    }
  }

  // 2. Troubleshooting / Encrypted Exam Anti-Spoiler Guidance
  const activeFaultCount = audit?.totalFaultCount ?? 0
  const isExamOrFaultMode =
    Boolean(audit?.hasActiveAssessment) || activeFaultCount > 0 || Boolean(project.encryptedFaults)
  if (isExamOrFaultMode) {
    const examLocked =
      Boolean(audit?.examLocked) ||
      (Boolean(project.encryptedFaults) && !audit?.hasActiveAssessment)
    const remainingFaultCount =
      audit?.remainingFaultCount !== undefined ? audit.remainingFaultCount : activeFaultCount
    const repairedFaultCount = Math.max(0, activeFaultCount - remainingFaultCount)
    // Strict kernel-backed repair gate (R8a-2): NEVER mark `ts_repair` done before all faults are cleared!
    const allFaultsCleared = Boolean(audit?.allFaultsCleared)
    const hasPostRepairMeasurement = Boolean(audit?.hasPostRepairMeasurement)
    const powerOn = mainPowerEnergized
    const faultObserved =
      powerOn || Boolean(input.faultObservedWithPower) || allFaultsCleared || repairedFaultCount > 0
    const schematicChecked = Boolean(input.schematicOpenedOnce) || allFaultsCleared
    const suspectMeasured =
      typeof input.suspectBranchMeasuredOnce === 'boolean'
        ? input.suspectBranchMeasuredOnce
        : Boolean(input.meterMeasuredOnce) && !input.sourceOnlyMeasuredOnce
    const sourceOnlyMeasured = Boolean(input.sourceOnlyMeasuredOnce) && !suspectMeasured
    const repairProgressText = examLocked
      ? '待解锁'
      : allFaultsCleared
        ? hasPostRepairMeasurement
          ? '已修全清'
          : '已修复待复测'
        : repairedFaultCount > 0 && activeFaultCount > 1
          ? `已修 ${repairedFaultCount}/${activeFaultCount} 处`
          : `共 ${activeFaultCount || '?'} 处`

    const steps = markStepStatuses([
      {
        id: 'ts_observe',
        title: '合闸上电观察电路异常现象',
        detail: '合上总断路器 QF1 并操作启动按钮，记录接触器吸合与电机运转异常（考核态隐藏接线提示）。',
        done: faultObserved,
        progressText: faultObserved ? '已上电观察' : 'QF1 未合闸',
      },
      {
        id: 'ts_schematic',
        title: '对照原理图锁定可疑支路',
        detail: '打开底部「原理图」核对主回路与控制回路信号路径，规划分段测点。',
        done: schematicChecked,
        progressText: schematicChecked ? '已查阅' : '待查图',
      },
      {
        id: 'ts_measure',
        title: '用万用表测量可疑支路定位故障',
        detail: '仅测得电源端正常电压不足以定位故障；请分段测量下游控制/主回路端子（测 Ω 档前务必拉闸断电）。',
        done: suspectMeasured || allFaultsCleared || repairedFaultCount > 0,
        progressText:
          suspectMeasured || allFaultsCleared || repairedFaultCount > 0
            ? '已测支路'
            : sourceOnlyMeasured
              ? '仅测电源'
              : '待测量',
      },
      {
        id: 'ts_repair',
        title: '拉闸断电并修复故障点',
        detail:
          repairedFaultCount > 0 && !allFaultsCleared
            ? `已修复 ${repairedFaultCount}/${activeFaultCount} 处，请继续排查并断电修复剩余 ${remainingFaultCount} 处故障。`
            : '拉下 QF1 断电后，在「排故」页签选择故障目标执行断电修复，避免误拆健康器件。',
        done: allFaultsCleared,
        progressText: repairProgressText,
      },
      {
        id: 'ts_verify_submit',
        title: '合闸复测并提交排故工单',
        detail:
          allFaultsCleared && !hasPostRepairMeasurement
            ? '故障已清除，请合上 QF1 总闸并用万用表 V~/V⎓ 档复测确认恢复正常，随后提交工单。'
            : '重新合闸验证电路恢复正常并用仪表复测，随后提交工单获取自动评分。',
        done: Boolean(input.ticketSubmittedPassed),
        progressText: input.ticketSubmittedPassed
          ? '已通过'
          : allFaultsCleared && hasPostRepairMeasurement
            ? '可提交工单'
            : allFaultsCleared
              ? '待合闸复测'
              : '待修复',
      },
    ])
    const completedCount = steps.filter((s) => s.status === 'done').length
    const heroAction: HeroActionPrompt = input.ticketSubmittedPassed
      ? {
          kind: 'complete',
          badge: '排故通过',
          title: '排故考核已达标通过',
          detail: '电路故障已定位修复并通过上电复测验证。',
          tone: 'ok',
        }
      : examLocked
        ? {
            kind: 'measure',
            badge: '加密考核',
            title: '请先输入教师口令解锁考题',
            detail: '当前载入了教师加密考核包，请在右侧「排故」面板输入考核口令解锁隐藏故障。',
            tone: 'warn',
            ctaLabel: '前往排故面板',
          }
        : !allFaultsCleared && !faultObserved
          ? {
              kind: 'power_on',
              badge: sourceOnlyMeasured ? '电源正常 · 待观察现象' : '排故第一步',
              title: sourceOnlyMeasured
                ? '进线电源已测，请先合闸观察故障现象'
                : '合上 QF1 总闸并观察故障现象',
              detail: sourceOnlyMeasured
                ? '仅测得电源端电压尚不能判断下游故障点；请先合上 QF1 并操作按钮观察异常现象，或对照原理图继续测量可疑支路。'
                : '当前存在隐藏故障，已自动隐藏参考连线提示。请先合上 QF1 并试按启动按钮记录异常现象。',
              tone: 'warn',
              ctaLabel: '合上 QF1 上电',
            }
          : !allFaultsCleared && !suspectMeasured && repairedFaultCount === 0
            ? {
                kind: 'measure',
                badge: sourceOnlyMeasured ? '继续定位支路' : '防剧透排故',
                title: sourceOnlyMeasured
                  ? '电源进线电压正常，请测量可疑支路'
                  : !schematicChecked
                    ? '打开原理图锁定可疑支路并分段测量'
                    : '用万用表分段测量可疑支路端子',
                detail: sourceOnlyMeasured
                  ? '已确认电源进线电压正常，请对照原理图将红表笔移至下游熔断器、按钮、热继或接触器线圈端子逐段定位故障点。'
                  : '请结合原理图用万用表逐段测量下游主/控回路端子电压或断电通断，定位异常区段。',
                tone: 'warn',
                ctaLabel: !schematicChecked && !sourceOnlyMeasured ? '查看原理图' : '打开万用表',
              }
            : !allFaultsCleared
              ? {
                  kind: 'measure',
                  badge:
                    repairedFaultCount > 0 && activeFaultCount > 1
                      ? `部分修复 (${repairedFaultCount}/${activeFaultCount})`
                      : '断电修复',
                  title:
                    repairedFaultCount > 0 && activeFaultCount > 1
                      ? `仍有 ${remainingFaultCount} 处故障待断电修复`
                      : '拉闸断电并修复定位到的故障点',
                  detail: '先断开 QF1 总闸，再在「排故」面板选择疑似故障目标并执行断电修复。',
                  tone: 'accent',
                  ctaLabel: '前往排故面板',
                }
              : !hasPostRepairMeasurement
                ? {
                    kind: 'power_on',
                    badge: '合闸复测',
                    title: powerOn ? '请用万用表合闸复测验证' : '合上 QF1 总闸并复测验证',
                    detail: powerOn
                      ? '故障已全部清除，请用万用表 V~/V⎓ 档测量验证回路电压正常，再提交排故工单。'
                      : '全部故障已清除，请先合上 QF1 总闸并用万用表复测电压，再提交排故工单。',
                    tone: 'accent',
                    ctaLabel: powerOn ? '打开万用表复测' : '合上 QF1 上电',
                  }
                : {
                    kind: 'power_on',
                    badge: '提交工单',
                    title: '已完成合闸复测，请提交排故工单',
                    detail: '故障已清除且修复后复测证据已就绪，请在右侧「排故」面板提交诊断工单评分。',
                    tone: 'ok',
                    ctaLabel: '提交工单',
                  }

    return {
      mode: 'troubleshooting_exam',
      heading: '排故考核向导（防剧透）',
      summary: '当前存在隐藏故障，已自动隐藏连线提示，请结合原理图与万用表分段定位。',
      antiSpoilerLocked: true,
      autonomousHidden: false,
      heroAction,
      steps,
      completedCount,
      totalCount: steps.length,
      nextWireHint: null,
      wrongWireIds: [],
      looseWireCount,
      powerMatchedCount: 0,
      powerTotalCount: 0,
      controlMatchedCount: 0,
      controlTotalCount: 0,
    }
  }

  // 3. Electrical Practice Guidance (E-01..E-08, VFD-BENCH, FREE-CABINET)
  const refWires = getReferenceWiresForScene(project.sceneId)
  const isAutonomous = entryMode === 'autonomous'
  const topo =
    refWires.length > 0
      ? evaluateElectricalTopologyEquivalence(refWires, wires, {
          devices: project.components,
        })
      : null

  const wrongWires: readonly WireInstance[] = topo ? topo.wrongWires : []
  const saturatedLoopWires: readonly WireInstance[] = topo ? topo.saturatedLoopWires : []
  const powerMatchedCount = topo ? topo.powerMatchedCount : 0
  const powerTotalCount = topo ? topo.powerTotalCount : 0
  const controlMatchedCount = topo ? topo.controlMatchedCount : 0
  const controlTotalCount = topo ? topo.controlTotalCount : 0

  const firstMissing =
    isAutonomous || saturatedLoopWires.length > 0
      ? null
      : (topo?.missingWireSuggestions[0] ?? null)

  let nextWireHint: GuidedNextWireHint | null = null
  if (firstMissing) {
    const fromLabel = formatTerminalLabel(
      project,
      firstMissing.fromComponentId,
      firstMissing.fromTerminalId,
    )
    const toLabel = formatTerminalLabel(
      project,
      firstMissing.toComponentId,
      firstMissing.toTerminalId,
    )
    const group = firstMissing.circuitGroup
    const normalizedCs = normalizeCrossSectionMm2(firstMissing.crossSectionMm2)
    nextWireHint = {
      wireId: firstMissing.id,
      fromKey: firstMissing.fromKey,
      toKey: firstMissing.toKey,
      fromLabel,
      toLabel,
      circuitGroup: group,
      color: firstMissing.color,
      phaseCode: wireColorToPhaseCode(firstMissing.color),
      crossSectionMm2: normalizedCs,
      reason:
        group === 'power'
          ? `主回路：用 ${wireColorLabel(firstMissing.color, 'power')} (${normalizedCs} mm²) 连接 ${fromLabel} → ${toLabel}`
          : `控制回路：用 ${wireColorLabel(firstMissing.color, 'control')} (${normalizedCs} mm²) 连接 ${fromLabel} → ${toLabel}`,
    }
  }

  const m1Bridge =
    discrete?.motorBridges?.['m1'] ??
    simSnap?.motors['m1']?.bridge ??
    project.components.find((c) => c.id === 'm1')?.motorBridge
  const bridgeReady =
    project.sceneId === 'E-07'
      ? !m1Bridge || m1Bridge === 'NONE'
      : !m1Bridge || m1Bridge === 'Y' || m1Bridge === 'DELTA'
  const componentsReady = project.components.length >= 2 && bridgeReady
  const powerDone = topo ? powerMatchedCount >= powerTotalCount : wires.length >= 3
  const controlDone = topo ? controlMatchedCount >= controlTotalCount : wires.length >= 6
  // Step 4 ("紧固全部接线螺钉") is only completed once ALL required power/control wires are matched with zero wrong/loose wires,
  // preventing `1/5 -> 2/5 -> 1/5` oscillation while the student is still mid-wiring.
  const allWiresMatched = powerDone && controlDone && wrongWires.length === 0 && wires.length > 0
  const tightenedDone = allWiresMatched && looseWireCount === 0

  // Multi-condition verification milestone latch (R8a-3): preserves verified state on jog release/stop
  const providedMilestones =
    input.verificationMilestones && input.verificationMilestones.sceneId === project.sceneId
      ? input.verificationMilestones
      : createInitialVerificationMilestones(project.sceneId)
  const milestones = advanceVerificationMilestones(providedMilestones, simSnap)
  const liveOutputActive = Boolean(
    mainPowerEnergized &&
      !shortCircuitDetected &&
      (milestones.achievedCount > 0 ||
        (simSnap &&
          (Object.values(simSnap.motors).some((m) => Math.abs(m.rpm) > 30) ||
            Object.values(simSnap.contactors).some((c) => c.energized) ||
            Object.values(simSnap.vfds).some((v) => v.outputFreqHz > 1)))),
  )
  const verifiedDone = milestones.allAchieved

  const wrongWireIds = isAutonomous
    ? []
    : [...wrongWires.map((w) => w.id), ...saturatedLoopWires.map((w) => w.id)]
  const hasAnyWrongWire = wrongWires.length > 0
  const firstWrong = !isAutonomous ? wrongWires[0] : undefined
  const firstWrongLabel = firstWrong
    ? `${formatTerminalLabel(project, firstWrong.fromComponentId, firstWrong.fromTerminalId)} → ${formatTerminalLabel(project, firstWrong.toComponentId, firstWrong.toTerminalId)}`
    : undefined
  const firstSaturatedLoop = !isAutonomous ? saturatedLoopWires[0] : undefined
  const firstSaturatedLoopLabel = firstSaturatedLoop
    ? `${formatTerminalLabel(project, firstSaturatedLoop.fromComponentId, firstSaturatedLoop.fromTerminalId)} → ${formatTerminalLabel(project, firstSaturatedLoop.toComponentId, firstSaturatedLoop.toTerminalId)}`
    : undefined

  // Autonomous mode with zero wrong wires & energized active operation must NOT falsely warn "power off first"
  const autonomousRunningCleanly =
    isAutonomous && !hasAnyWrongWire && (verifiedDone || liveOutputActive)

  const isVfdBench =
    project.sceneId === 'VFD-BENCH' ||
    (project.components.some((c) => c.catalogId === 'vfd-general') &&
      !project.components.some((c) => c.catalogId === 'contactor-ac'))
  const labCopy = getLabWiringCopy(project.sceneId, isVfdBench)

  // Detect whether the next wiring/removal/tightening action touches an energized upstream terminal
  // while `QF1` is open but the bench main supply is still ON.
  const upstreamLiveKeys = upstreamSupplyLive
    ? collectUpstreamLiveTerminalKeys(project, wires)
    : null
  const pendingUpstreamLiveLabel = (() => {
    if (!upstreamLiveKeys || mainPowerEnergized) return null
    if (firstWrong && firstWrongLabel) {
      const a = terminalKey(firstWrong.fromComponentId, firstWrong.fromTerminalId)
      const b = terminalKey(firstWrong.toComponentId, firstWrong.toTerminalId)
      if (upstreamLiveKeys.has(a) || upstreamLiveKeys.has(b)) return firstWrongLabel
    }
    if (firstSaturatedLoop && firstSaturatedLoopLabel) {
      const a = terminalKey(firstSaturatedLoop.fromComponentId, firstSaturatedLoop.fromTerminalId)
      const b = terminalKey(firstSaturatedLoop.toComponentId, firstSaturatedLoop.toTerminalId)
      if (upstreamLiveKeys.has(a) || upstreamLiveKeys.has(b)) return firstSaturatedLoopLabel
    }
    if (nextWireHint) {
      if (upstreamLiveKeys.has(nextWireHint.fromKey) || upstreamLiveKeys.has(nextWireHint.toKey)) {
        return `${nextWireHint.fromLabel} → ${nextWireHint.toLabel}`
      }
    }
    if (looseWireCount > 0 && !nextWireHint) {
      const looseUpstream = wires.find(
        (w) =>
          !isWireFullyTightened(w) &&
          (upstreamLiveKeys.has(terminalKey(w.fromComponentId, w.fromTerminalId)) ||
            upstreamLiveKeys.has(terminalKey(w.toComponentId, w.toTerminalId))),
      )
      if (looseUpstream) {
        return `${formatTerminalLabel(project, looseUpstream.fromComponentId, looseUpstream.fromTerminalId)} → ${formatTerminalLabel(project, looseUpstream.toComponentId, looseUpstream.toTerminalId)}`
      }
    }
    return null
  })()

  // Build deterministic Turn-by-Turn Hero Action
  let heroAction: HeroActionPrompt
  if (shortCircuitDetected) {
    heroAction = {
      kind: 'power_off',
      badge: '短路保护脱扣',
      title: '检测到相间短路，QF1 已保护跳闸',
      detail: '请检查正反转/星三角主回路相序与互锁接线，排除短路后再合闸。',
      tone: 'err',
      ctaLabel: '查原理图核对',
    }
  } else if (
    mainPowerEnergized &&
    !autonomousRunningCleanly &&
    (!powerDone || !controlDone || wrongWireIds.length > 0)
  ) {
    heroAction = {
      kind: 'power_off',
      badge: '安全先决条件',
      title: '先拉闸断电（QF1 分闸）再接线',
      detail: '合闸带电状态下严禁增删导线或紧固螺钉，请先切断总电源。',
      tone: 'err',
      ctaLabel: '立即拉闸断电',
    }
  } else if (pendingUpstreamLiveLabel) {
    heroAction = {
      kind: 'bench_power_off',
      badge: '上游进线带电',
      title: 'QF1 已分闸，进线侧仍带电',
      detail: `下一步涉及带电上游端子（${pendingUpstreamLiveLabel}）。QF1 分闸仅隔离下口，进线侧仍有 220/380 V 电压，请先切断实训台总电源；断电后自动恢复原接线步骤。`,
      tone: 'err',
      ctaLabel: '切断实训台总电源',
    }
  } else if (!bridgeReady) {
    heroAction = {
      kind: 'motor_bridge',
      badge: '电机接线准备',
      title: '先拆下 M1 电机短接连片（六线引出）',
      detail: 'Y-△ 降压启动要求 U1/V1/W1 与 U2/V2/W2 独立引出，请将 M1 连片设为「无连片」。',
      tone: 'warn',
      ctaLabel: '设为无连片',
    }
  } else if (firstWrong && firstWrongLabel) {
    heroAction = {
      kind: 'wire_remove',
      badge: `错线告警 (${wrongWires.length})`,
      title: `拆除多余或接错导线：${firstWrongLabel}`,
      detail: '该导线跨越了不同参考网络或接入未使用端子（已在 3D 与原理图标红），请先用剪线钳拆除。',
      tone: 'err',
      ctaLabel: '定位并拆除错线',
      wrongWireId: firstWrong.id,
      wrongWireLabel: firstWrongLabel,
    }
  } else if (firstSaturatedLoop && firstSaturatedLoopLabel) {
    heroAction = {
      kind: 'wire_remove',
      badge: '端子孔位已满 (2/2)',
      title: `先拆除同网多余环路导线：${firstSaturatedLoopLabel}`,
      detail:
        '同电位端子形成闭环导致孔位全部占满（单端子最多压接 2 根导线），无法接入剩余端子；请先用剪线钳拆除该多余环路导线腾出接线孔。',
      tone: 'warn',
      ctaLabel: '定位并拆除环路导线',
      wrongWireId: firstSaturatedLoop.id,
      wrongWireLabel: firstSaturatedLoopLabel,
    }
  } else if (nextWireHint) {
    const needsPrepNotice =
      input.constructionMode === 'strict' && input.wirePrepState !== 'crimped'
    const colorText = wireColorLabel(nextWireHint.color, nextWireHint.circuitGroup)
    heroAction = {
      kind: 'wire',
      badge: nextWireHint.circuitGroup === 'power' ? '主回路接线' : '控制回路接线',
      title: `${nextWireHint.fromLabel}  →  ${nextWireHint.toLabel}`,
      detail: needsPrepNotice
        ? `${colorText} · ${nextWireHint.crossSectionMm2} mm²（规范施工档需先在底栏完成剥线/压接或点「一键预制」，再连线两端）`
        : `${colorText} · ${nextWireHint.crossSectionMm2} mm²（备线已就绪，点击 3D 或原理图两端即可连线）`,
      tone: 'accent',
      ctaLabel: '3D 高亮两端',
      wireHint: nextWireHint,
    }
  } else if (looseWireCount > 0) {
    heroAction = {
      kind: 'unfastened',
      badge: '工艺紧固',
      title: `还有 ${looseWireCount} 根导线螺钉未紧固`,
      detail: '悬停 3D 琥珀色外凸螺钉按 E 键，或切换「螺丝刀」点击紧固，防止虚接发热。',
      tone: 'warn',
      ctaLabel: '切至螺丝刀',
    }
  } else if (isAutonomous && wires.length === 0) {
    heroAction = {
      kind: 'measure',
      badge: '自主接线态',
      title: '请对照原理图自主完成装调接线',
      detail: '当前为自主练习模式，不提供逐根连线提示；可随时切至「原理图」对照 GB/T 4728 图纸。',
      tone: 'accent',
      ctaLabel: '查看原理图',
    }
  } else if (!verifiedDone) {
    const nextPendingMilestone = milestones.items.find((m) => !m.achieved)
    if (mainPowerEnergized && milestones.totalCount > 1 && milestones.achievedCount > 0 && nextPendingMilestone) {
      heroAction = {
        kind: 'power_on',
        badge: `验机进度 (${milestones.achievedCount}/${milestones.totalCount})`,
        title: `继续验证：${nextPendingMilestone.label}`,
        detail: '前期工况已锁存记录，请操作柜面按钮完成剩余工况闭环验证。',
        tone: 'accent',
        ctaLabel: '切至操控面板',
      }
    } else {
      heroAction = {
        kind: 'power_on',
        badge: '通电验机',
        title: mainPowerEnergized
          ? '已上电，请按启动按钮检验回路'
          : '接线已就绪，合上 QF1 总闸验机',
        detail: mainPowerEnergized
          ? milestones.totalCount > 1
            ? `请依次验证：${milestones.items.map((m) => m.label).join('、')}。`
            : `在右侧「操控」面板或 3D 柜面按下 ${labCopy.startButtonHint}，验证接触器吸合与电机运转。`
          : '请先合上总断路器 QF1，随后操作柜面启动按钮验证主控逻辑闭环。',
        tone: 'ok',
        ctaLabel: mainPowerEnergized ? '切至操控面板' : '合上 QF1 上电',
      }
    }
  } else {
    const upstreamLive = upstreamSupplyLive
    heroAction = mainPowerEnergized
      ? {
          kind: 'complete',
          badge: '验机通过',
          title: '电路已闭环正常运行',
          detail: '可开启原理图「电流流向」观察带电路径，或切至「排故」面板练手隐藏故障排查。',
          tone: 'ok',
          ctaLabel: '去排故练手',
        }
      : {
          kind: 'complete',
          badge: '已完成验机（历史成绩）',
          title: upstreamLive
            ? '本课验机已通过（QF1 已分闸 · 上游进线带电）'
            : '本课验机已通过（当前已断电）',
          detail: upstreamLive
            ? '历史验机通过记录已保留；注意 QF1 上游进线仍带电 220/380 V，如需拆改进线请先切断实训台总电源。'
            : '历史验机通过记录已保留；如需继续测试或进入排故考核，可随时重新上电或切至「排故」面板。',
          tone: upstreamLive ? 'warn' : 'ok',
          ctaLabel: '去排故练手',
        }
  }

  const verifyStepDetail =
    milestones.totalCount > 1
      ? `需依次验证：${milestones.items.map((m) => (m.achieved ? `✓${m.label}` : m.label)).join(' → ')}`
      : isVfdBench
        ? '合上 QF1 总断路器，在变频器面板设定目标频率并启动运行，验证 M1 平滑起转与调速。'
        : `合上 QF1 总断路器，按 ${labCopy.startButtonHint} 验证吸合与电机运转。`

  const verifyProgressText = shortCircuitDetected
    ? '短路跳闸'
    : verifiedDone
      ? '闭环通过'
      : milestones.totalCount > 1
        ? `${milestones.achievedCount}/${milestones.totalCount} 工况`
        : '待验机'

  const powerWiringTitle = labCopy.powerTitle
  const powerWiringDetail = labCopy.powerDetail

  const controlWiringTitle = labCopy.controlTitle
  const controlWiringDetail = labCopy.controlDetail

  const steps = markStepStatuses([
    {
      id: 'el_check_layout',
      title: project.sceneId === 'E-07' ? '确认器件与拆下电机短接连片' : '核对导轨元器件与电机连片',
      detail:
        project.sceneId === 'E-07'
          ? 'Y-△ 降压实训需将 M1 连片设为「无连片（六线引出）」。'
          : isVfdBench
            ? '确认 QF1、FU1、UF1 变频器与 M1 已就位，核对电机铭牌与连片接法。'
            : '检查配电柜器件已就位，可切至电机机位查看接线盒。',
      done: componentsReady,
      progressText: `${project.components.length} 件`,
    },
    {
      id: 'el_power_wiring',
      title: powerWiringTitle,
      detail: powerWiringDetail,
      done: powerDone,
      progressText: powerTotalCount > 0 ? `${powerMatchedCount}/${powerTotalCount}` : undefined,
    },
    {
      id: 'el_control_wiring',
      title: controlWiringTitle,
      detail: controlWiringDetail,
      done: controlDone,
      progressText: controlTotalCount > 0 ? `${controlMatchedCount}/${controlTotalCount}` : undefined,
    },
    {
      id: 'el_tighten_screws',
      title: '紧固全部接线螺钉（防虚接）',
      detail:
        constructionMode === 'strict'
          ? '规范施工档下，悬停琥珀色外凸螺钉按 E 键或用螺丝刀点击紧固。'
          : '高效联调档下，接线时已自动完成螺钉紧固。',
      done: tightenedDone,
      progressText:
        wires.length === 0
          ? '待布线'
          : looseWireCount > 0
            ? `松动 ${looseWireCount} 处`
            : allWiresMatched
              ? '全部紧固'
              : `已紧 ${wires.length} 根`,
    },
    {
      id: 'el_power_verify',
      title: isVfdBench ? '合闸上电并操作变频器调速验机' : '合闸上电并操作按钮验机',
      detail: verifyStepDetail,
      done: verifiedDone,
      progressText: verifyProgressText,
    },
  ])

  const completedCount = steps.filter((s) => s.status === 'done').length
  return {
    mode: 'electrical_practice',
    heading: `${project.sceneId} 实训向导`,
    summary:
      looseWireCount > 0
        ? `有 ${looseWireCount} 根导线端子未紧固，悬停琥珀色螺钉按 E 可快速拧紧。`
        : nextWireHint
          ? `下一建议连线：${nextWireHint.fromLabel} → ${nextWireHint.toLabel}`
          : verifiedDone
            ? mainPowerEnergized
              ? '回路已成功运行，可观察原理图带电路径或切至「排故」练手。'
              : '已完成本课验机（当前已断电），可随时重新合闸或切至「排故」练手。'
            : heroAction.title,
    antiSpoilerLocked: false,
    autonomousHidden: isAutonomous,
    heroAction,
    steps,
    completedCount,
    totalCount: steps.length,
    nextWireHint,
    wrongWireIds,
    looseWireCount,
    powerMatchedCount,
    powerTotalCount,
    controlMatchedCount,
    controlTotalCount,
  }
}
