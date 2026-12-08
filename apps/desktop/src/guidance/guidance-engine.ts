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

export interface GuidanceDiscreteState {
  readonly wires?: readonly WireInstance[]
  readonly mainPowerEnergized?: boolean
  readonly shortCircuitDetected?: boolean
  readonly audit?: TroubleshootingAuditSummary | null
  readonly motorBridges?: Readonly<Record<string, MotorBridgeMode>>
  readonly plcBridgeState?: PlcConnectionState
  readonly automationSummary?: AutomationGuidanceSummary | null
}

export interface GuidanceContextInput {
  readonly project: PlcProject
  readonly simSnap?: SerializedCircuitSnapshot | null
  readonly discreteState?: GuidanceDiscreteState
  readonly verificationMilestones?: VerificationMilestonesState | null
  readonly constructionMode: 'strict' | 'fast'
  readonly wirePrepState?: 'raw' | 'stripped' | 'crimped'
  readonly electricalEntryMode?: ElectricalEntryMode
  readonly show3dIoTags?: boolean
  readonly schematicOpenedOnce?: boolean
  readonly meterMeasuredOnce?: boolean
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
    default:
      return 'CTRL_R'
  }
}

export function wireColorLabel(color: WireColor): string {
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
      return '控制黑线'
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
  const shortCircuitDetected = Boolean(
    discrete?.shortCircuitDetected ?? simSnap?.shortCircuitDetected,
  )
  const audit = discrete?.audit ?? simSnap?.audit ?? null

  // 1. PLC Automation Scene Commissioning Guidance (A-01..A-20)
  if (isBenchmarkAutomationSceneId(project.sceneId)) {
    const auto = simSnap?.automation ?? null
    const snap = auto?.sceneSnapshot ?? null
    const autoSummary = discrete?.automationSummary ?? null
    const plcBridgeState = discrete?.plcBridgeState ?? simSnap?.plcBridge.state
    const builtinRunning = autoSummary
      ? autoSummary.builtinPlcRunning
      : Boolean(auto?.builtinPlcRunning)
    const plcRunning = builtinRunning || plcBridgeState === 'PlcRunSynced'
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
    const alarmCount = autoSummary
      ? autoSummary.alarmCount
      : (snap?.safety.activeAlarms.length ?? 0)
    const firstAlarmMessage = autoSummary
      ? autoSummary.firstAlarmMessage
      : (snap?.safety.activeAlarms[0]?.message ?? null)
    const zeroAlarms = alarmCount === 0

    const steps = markStepStatuses([
      {
        id: 'plc_observe_io',
        title: '开启 3D I/O 标签认识现场点位',
        detail: '点击顶栏「3D I/O」在右侧工业岛台上查看传感器与执行器地址，单击标签可在线强制测试。',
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
        title: '启动内置软 PLC 示范或外联控制器',
        detail: '点击顶栏「运行」立即观察标准工艺循环，或在右侧联调面板连接博途 / GX Works2。',
        done: plcRunning,
        progressText: plcRunning ? '运行中' : '待启动',
      },
      {
        id: 'plc_verify_process',
        title: '验证工艺循环与安全联锁',
        detail: '使用底栏操控台或 7 寸 HMI 触摸屏操作启停与工况扰动，确认无安全联锁告警。',
        done: plcRunning && anyMotionOrActive && zeroAlarms,
        progressText: zeroAlarms ? '联锁正常' : `告警 ${alarmCount}`,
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
              title: '启动内置软 PLC 或连接外部 PLC',
              detail: '点击顶栏「运行」体验标准工艺流程，也可打开 I/O 映射表与 7 寸触摸屏联调。',
              tone: 'accent',
              ctaLabel: '打开 I/O 映射表',
            }
          : {
              kind: 'complete',
              badge: '运行中',
              title: `${project.sceneId} 工艺循环运行正常`,
              detail: '可点击 3D I/O 标签进行在线强制测试，或在底栏控制台模拟工况变化。',
              tone: 'ok',
            }

    return {
      mode: 'plc_automation',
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
        done: powerOn || Boolean(input.meterMeasuredOnce) || allFaultsCleared,
      },
      {
        id: 'ts_schematic',
        title: '对照原理图锁定可疑支路',
        detail: '切换至「原理图」核对主回路与控制回路信号路径，规划分段测点。',
        done: Boolean(input.schematicOpenedOnce) || Boolean(input.meterMeasuredOnce) || allFaultsCleared,
      },
      {
        id: 'ts_measure',
        title: '用万用表分段测量端子',
        detail: '切至右侧「仪表」选 V~ 档，点击 3D 或原理图端子放表笔（测 Ω 档前务必拉闸断电！）。',
        done: Boolean(input.meterMeasuredOnce) || allFaultsCleared,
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
        : !allFaultsCleared && !input.meterMeasuredOnce
          ? {
              kind: 'measure',
              badge: '防剧透排故',
              title: '对照原理图，用万用表分段测量',
              detail: '当前存在隐藏故障，已自动隐藏参考连线提示。请打开万用表逐段排查通断与电压。',
              tone: 'warn',
              ctaLabel: '打开万用表',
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
          ? `主回路：用 ${wireColorLabel(firstMissing.color)} (${normalizedCs} mm²) 连接 ${fromLabel} → ${toLabel}`
          : `控制回路：用 ${wireColorLabel(firstMissing.color)} (${normalizedCs} mm²) 连接 ${fromLabel} → ${toLabel}`,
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
  const tightenedDone = wires.length > 0 && looseWireCount === 0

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
    heroAction = {
      kind: 'wire',
      badge: nextWireHint.circuitGroup === 'power' ? '主回路接线' : '控制回路接线',
      title: `${nextWireHint.fromLabel}  →  ${nextWireHint.toLabel}`,
      detail: needsPrepNotice
        ? `${wireColorLabel(nextWireHint.color)} · ${nextWireHint.crossSectionMm2} mm²（规范施工档需先在底栏完成剥线/压接或点「一键预制」，再连线两端）`
        : `${wireColorLabel(nextWireHint.color)} · ${nextWireHint.crossSectionMm2} mm²（备线已就绪，点击 3D 或原理图两端即可连线）`,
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
            : '在右侧「操控」面板或 3D 柜面按下启动按钮（如 SB2），验证接触器吸合与电机运转。'
          : '请先合上总断路器 QF1，随后操作柜面启动按钮验证主控逻辑闭环。',
        tone: 'ok',
        ctaLabel: mainPowerEnergized ? '切至操控面板' : '合上 QF1 上电',
      }
    }
  } else {
    const upstreamLive = Boolean(simSnap?.upstreamSupplyLive)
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

  const isVfdBench =
    project.sceneId === 'VFD-BENCH' ||
    (project.components.some((c) => c.catalogId === 'vfd-general') &&
      !project.components.some((c) => c.catalogId === 'contactor-ac'))

  const verifyStepDetail =
    milestones.totalCount > 1
      ? `需依次验证：${milestones.items.map((m) => (m.achieved ? `✓${m.label}` : m.label)).join(' → ')}`
      : isVfdBench
        ? '合上 QF1 总断路器，在变频器面板设定目标频率并启动运行，验证 M1 平滑起转与调速。'
        : '合上 QF1 总断路器，按启动按钮验证吸合与电机运转。'

  const verifyProgressText = shortCircuitDetected
    ? '短路跳闸'
    : verifiedDone
      ? '闭环通过'
      : milestones.totalCount > 1
        ? `${milestones.achievedCount}/${milestones.totalCount} 工况`
        : '待验机'

  const powerWiringTitle = isVfdBench ? '搭接三相电源至变频器输入回路' : '搭接三相主动力回路'
  const powerWiringDetail = isVfdBench
    ? '选用黄/绿/红相线，按原理图连接电源 → QF1 → FU1 → UF1 (R/S/T) 三相输入端。'
    : project.sceneId === 'E-08'
      ? '选用黄/绿/红相线，按原理图连接电源 → QF1 → FU1 → KM1 → FR1 → M1 与 KM2/TC/VC/R 能耗制动主回路。'
      : '选用黄/绿/红相线，按原理图连接电源 → QF1 → FU1 → KM → FR → M1。'

  const controlWiringTitle = isVfdBench ? '搭接变频器输出至电机及控制电源' : '搭接控制与自锁/联锁回路'
  const controlWiringDetail = isVfdBench
    ? '按原理图连接 UF1 (U/V/W) → M1 (U1/V1/W1) 变频调速输出线及 FU2 控制电源支路。'
    : '连接 FU2、热继常闭、停止/启动按钮、接触器线圈及自锁/互锁触点。'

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
      progressText: looseWireCount > 0 ? `待紧固 ${looseWireCount}` : wires.length > 0 ? '全部紧固' : '待布线',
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
