import { terminalKey, type PlcProject, type WireColor, type WireCrossSectionMm2, type WireInstance } from '@plc-sim/core'
import {
  buildStandardElectricalLabNetlist,
  buildVfdTestBench,
  type StandardElectricalLabId,
} from '@plc-sim/circuit-solver'
import { isBenchmarkAutomationSceneId } from '@plc-sim/sim-worker'
import { isStandardElectricalLabId } from '../labs/lab-layouts'
import type { ElectricalEntryMode, WirePhaseCode } from '../store/workbench-store'
import type { SerializedCircuitSnapshot } from '../worker/sim-protocol'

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

export interface GuidanceContextInput {
  readonly project: PlcProject
  readonly simSnap: SerializedCircuitSnapshot | null
  readonly constructionMode: 'strict' | 'fast'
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

function canonicalEdgeKey(a: string, b: string): string {
  return a < b ? `${a}<->${b}` : `${b}<->${a}`
}

function isPowerWire(w: WireInstance): boolean {
  if (
    w.color === 'L1_YELLOW' ||
    w.color === 'L2_GREEN' ||
    w.color === 'L3_RED' ||
    w.color === 'PE_YELLOW_GREEN'
  ) {
    return true
  }
  return w.crossSectionMm2 >= 2.0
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
  const { project, simSnap, constructionMode } = input
  const entryMode: ElectricalEntryMode = input.electricalEntryMode ?? 'guided'
  const wires = simSnap?.wireInstances ?? project.wires
  const looseWireCount = wires.filter((w) => !w.screwTightened).length

  // 1. PLC Automation Scene Commissioning Guidance (A-01..A-20)
  if (isBenchmarkAutomationSceneId(project.sceneId)) {
    const auto = simSnap?.automation ?? null
    const snap = auto?.sceneSnapshot ?? null
    const plcRunning =
      Boolean(auto?.builtinPlcRunning) || simSnap?.plcBridge.state === 'PlcRunSynced'
    const hasMappings = project.ioMappings.length > 0
    const anyMotionOrActive = Boolean(
      snap &&
        (snap.conveyors.some((c) => Math.abs(c.speedMps) > 0.01) ||
          snap.emitters.some((e) => Object.values(e.channels).some(Boolean)) ||
          snap.sensors.some((s) => s.triggered) ||
          snap.metrics.completedCycles > 0),
    )
    const alarmCount = snap?.safety.activeAlarms.length ?? 0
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
            detail: snap?.safety.activeAlarms[0]?.message ?? '请检查限位与互锁条件并复位场景。',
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
  const activeFaultCount = simSnap?.audit.totalFaultCount ?? 0
  const isExamOrFaultMode = activeFaultCount > 0 || Boolean(project.encryptedFaults)
  if (isExamOrFaultMode) {
    const repaired = Boolean(input.repairedOnce) || Boolean(simSnap?.audit.hasPostEditMeasurement)
    const powerOn = Boolean(simSnap?.mainPowerEnergized)
    const steps = markStepStatuses([
      {
        id: 'ts_observe',
        title: '合闸上电观察电路异常现象',
        detail: '合上总断路器 QF1 并操作启动按钮，记录接触器吸合与电机运转异常（考核态隐藏接线提示）。',
        done: powerOn || repaired,
      },
      {
        id: 'ts_schematic',
        title: '对照原理图锁定可疑支路',
        detail: '切换至「原理图」核对主回路与控制回路信号路径，规划分段测点。',
        done: Boolean(input.schematicOpenedOnce) || Boolean(input.meterMeasuredOnce),
      },
      {
        id: 'ts_measure',
        title: '用万用表分段测量端子',
        detail: '切至右侧「仪表」选 V~ 档，点击 3D 或原理图端子放表笔（测 Ω 档前务必拉闸断电！）。',
        done: Boolean(input.meterMeasuredOnce),
      },
      {
        id: 'ts_repair',
        title: '拉闸断电并修复故障点',
        detail: '拉下 QF1 断电后，在「排故」页签选择故障目标执行断电修复，避免误拆健康器件。',
        done: repaired,
        progressText: repaired ? '已修复待复测' : `共 ${activeFaultCount || '?'} 处`,
      },
      {
        id: 'ts_verify_submit',
        title: '合闸复测并提交排故工单',
        detail: '重新合闸验证电路恢复正常并用仪表复测，随后提交工单获取自动评分。',
        done: Boolean(input.ticketSubmittedPassed),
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
      : !input.meterMeasuredOnce
        ? {
            kind: 'measure',
            badge: '防剧透排故',
            title: '对照原理图，用万用表分段测量',
            detail: '当前存在隐藏故障，已自动隐藏参考连线提示。请打开万用表逐段排查通断与电压。',
            tone: 'warn',
            ctaLabel: '打开万用表',
          }
        : !repaired
          ? {
              kind: 'measure',
              badge: '断电修复',
              title: '拉闸断电并修复定位到的故障点',
              detail: '先断开 QF1 总闸，再在「排故」面板选择疑似故障目标并执行断电修复。',
              tone: 'accent',
              ctaLabel: '前往排故面板',
            }
          : {
              kind: 'power_on',
              badge: '复测提交',
              title: '合闸复测后提交排故工单',
              detail: '完成修复后需重新合闸测量验证，随后在排故面板提交诊断工单。',
              tone: 'accent',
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
  const refEdgeSet = new Set<string>()
  for (const w of refWires) {
    refEdgeSet.add(
      canonicalEdgeKey(
        terminalKey(w.fromComponentId, w.fromTerminalId),
        terminalKey(w.toComponentId, w.toTerminalId),
      ),
    )
  }

  const currentEdgeSet = new Set<string>()
  const wrongWires: WireInstance[] = []
  for (const w of wires) {
    const ek = canonicalEdgeKey(
      terminalKey(w.fromComponentId, w.fromTerminalId),
      terminalKey(w.toComponentId, w.toTerminalId),
    )
    currentEdgeSet.add(ek)
    if (refWires.length > 0 && !refEdgeSet.has(ek)) {
      wrongWires.push(w)
    }
  }

  const refPower = refWires.filter(isPowerWire)
  const refControl = refWires.filter((w) => !isPowerWire(w))
  const matchedPower = refPower.filter((w) =>
    currentEdgeSet.has(
      canonicalEdgeKey(
        terminalKey(w.fromComponentId, w.fromTerminalId),
        terminalKey(w.toComponentId, w.toTerminalId),
      ),
    ),
  )
  const matchedControl = refControl.filter((w) =>
    currentEdgeSet.has(
      canonicalEdgeKey(
        terminalKey(w.fromComponentId, w.fromTerminalId),
        terminalKey(w.toComponentId, w.toTerminalId),
      ),
    ),
  )

  const missingWire = isAutonomous
    ? null
    : (refPower.find(
        (w) =>
          !currentEdgeSet.has(
            canonicalEdgeKey(
              terminalKey(w.fromComponentId, w.fromTerminalId),
              terminalKey(w.toComponentId, w.toTerminalId),
            ),
          ),
      ) ??
      refControl.find(
        (w) =>
          !currentEdgeSet.has(
            canonicalEdgeKey(
              terminalKey(w.fromComponentId, w.fromTerminalId),
              terminalKey(w.toComponentId, w.toTerminalId),
            ),
          ),
      ) ??
      null)

  let nextWireHint: GuidedNextWireHint | null = null
  if (missingWire) {
    const fromKey = terminalKey(missingWire.fromComponentId, missingWire.fromTerminalId)
    const toKey = terminalKey(missingWire.toComponentId, missingWire.toTerminalId)
    const fromLabel = formatTerminalLabel(
      project,
      missingWire.fromComponentId,
      missingWire.fromTerminalId,
    )
    const toLabel = formatTerminalLabel(project, missingWire.toComponentId, missingWire.toTerminalId)
    const group = isPowerWire(missingWire) ? 'power' : 'control'
    nextWireHint = {
      wireId: missingWire.id,
      fromKey,
      toKey,
      fromLabel,
      toLabel,
      circuitGroup: group,
      color: missingWire.color,
      phaseCode: wireColorToPhaseCode(missingWire.color),
      crossSectionMm2: normalizeCrossSectionMm2(missingWire.crossSectionMm2),
      reason:
        group === 'power'
          ? `主回路：用 ${wireColorLabel(missingWire.color)} (${missingWire.crossSectionMm2} mm²) 连接 ${fromLabel} → ${toLabel}`
          : `控制回路：用 ${wireColorLabel(missingWire.color)} (${missingWire.crossSectionMm2} mm²) 连接 ${fromLabel} → ${toLabel}`,
    }
  }

  const m1 = simSnap?.motors['m1']
  const bridgeReady =
    project.sceneId === 'E-07'
      ? !m1 || m1.bridge === 'NONE'
      : !m1 || m1.bridge === 'Y' || m1.bridge === 'DELTA'
  const componentsReady = project.components.length >= 2 && bridgeReady
  const powerDone = refPower.length > 0 ? matchedPower.length >= refPower.length : wires.length >= 3
  const controlDone =
    refControl.length > 0 ? matchedControl.length >= refControl.length : wires.length >= 6
  const tightenedDone = wires.length > 0 && looseWireCount === 0
  const energizedAndActive = Boolean(
    simSnap?.mainPowerEnergized &&
      !simSnap.shortCircuitDetected &&
      (Object.values(simSnap.motors).some((m) => Math.abs(m.rpm) > 30) ||
        Object.values(simSnap.contactors).some((c) => c.energized) ||
        Object.values(simSnap.vfds).some((v) => v.outputFreqHz > 1)),
  )

  const wrongWireIds = isAutonomous ? [] : wrongWires.map((w) => w.id)
  const firstWrong = !isAutonomous ? wrongWires[0] : undefined
  const firstWrongLabel = firstWrong
    ? `${formatTerminalLabel(project, firstWrong.fromComponentId, firstWrong.fromTerminalId)} → ${formatTerminalLabel(project, firstWrong.toComponentId, firstWrong.toTerminalId)}`
    : undefined

  // Build deterministic Turn-by-Turn Hero Action
  let heroAction: HeroActionPrompt
  if (simSnap?.shortCircuitDetected) {
    heroAction = {
      kind: 'power_off',
      badge: '短路保护脱扣',
      title: '检测到相间短路，QF1 已保护跳闸',
      detail: '请检查正反转/星三角主回路相序与互锁接线，排除短路后再合闸。',
      tone: 'err',
      ctaLabel: '查原理图核对',
    }
  } else if (simSnap?.mainPowerEnergized && (!powerDone || !controlDone || wrongWireIds.length > 0)) {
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
      badge: `错线告警 (${wrongWireIds.length})`,
      title: `拆除多余或接错导线：${firstWrongLabel}`,
      detail: '该导线不在当前标准原理图回路中（已在 3D 与原理图标红），请先用剪线钳拆除。',
      tone: 'err',
      ctaLabel: '定位并拆除错线',
      wrongWireId: firstWrong.id,
      wrongWireLabel: firstWrongLabel,
    }
  } else if (nextWireHint) {
    heroAction = {
      kind: 'wire',
      badge: nextWireHint.circuitGroup === 'power' ? '主回路接线' : '控制回路接线',
      title: `${nextWireHint.fromLabel}  →  ${nextWireHint.toLabel}`,
      detail: `${wireColorLabel(nextWireHint.color)} · ${nextWireHint.crossSectionMm2} mm²（点击 3D 或原理图两端即可连线）`,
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
  } else if (!energizedAndActive) {
    heroAction = {
      kind: 'power_on',
      badge: '通电验机',
      title: simSnap?.mainPowerEnergized
        ? '已上电，请按启动按钮检验回路'
        : '接线已就绪，合上 QF1 总闸验机',
      detail: simSnap?.mainPowerEnergized
        ? '在右侧「操控」面板或 3D 柜面按下启动按钮（如 SB2），验证接触器吸合与电机运转。'
        : '请先合上总断路器 QF1，随后操作柜面启动按钮验证主控逻辑闭环。',
      tone: 'ok',
      ctaLabel: simSnap?.mainPowerEnergized ? '切至操控面板' : '合上 QF1 上电',
    }
  } else {
    heroAction = {
      kind: 'complete',
      badge: '验机通过',
      title: '电路已闭环正常运行',
      detail: '可开启原理图「电流流向」观察带电路径，或切至「排故」面板练手隐藏故障排查。',
      tone: 'ok',
      ctaLabel: '去排故练手',
    }
  }

  const steps = markStepStatuses([
    {
      id: 'el_check_layout',
      title: project.sceneId === 'E-07' ? '确认器件与拆下电机短接连片' : '核对导轨元器件与电机连片',
      detail:
        project.sceneId === 'E-07'
          ? 'Y-△ 降压实训需将 M1 连片设为「无连片（六线引出）」。'
          : '检查配电柜器件已就位，可切至电机机位查看接线盒。',
      done: componentsReady,
      progressText: `${project.components.length} 件`,
    },
    {
      id: 'el_power_wiring',
      title: '搭接三相主动力回路',
      detail: '选用黄/绿/红相线，按原理图连接电源 → QF1 → FU1 → KM → FR → M1。',
      done: powerDone,
      progressText: refPower.length > 0 ? `${matchedPower.length}/${refPower.length}` : undefined,
    },
    {
      id: 'el_control_wiring',
      title: '搭接控制与自锁/联锁回路',
      detail: '连接 FU2、热继常闭、停止/启动按钮、接触器线圈及自锁/互锁触点。',
      done: controlDone,
      progressText: refControl.length > 0 ? `${matchedControl.length}/${refControl.length}` : undefined,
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
      title: '合闸上电并操作按钮验机',
      detail: '合上 QF1 总断路器，按启动按钮验证吸合与电机运转。',
      done: energizedAndActive,
      progressText: simSnap?.shortCircuitDetected
        ? '短路跳闸'
        : energizedAndActive
          ? '闭环通过'
          : '待验机',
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
          : energizedAndActive
            ? '回路已成功运行，可观察原理图带电路径或切至「排故」练手。'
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
    powerMatchedCount: matchedPower.length,
    powerTotalCount: refPower.length,
    controlMatchedCount: matchedControl.length,
    controlTotalCount: refControl.length,
  }
}
