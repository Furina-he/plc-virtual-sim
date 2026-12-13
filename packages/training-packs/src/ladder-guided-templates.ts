import type { SceneSignalPort } from '@plc-sim/core'

export const PLC_EDITOR_OPEN_SCENE_IDS = [
  'A-01',
  'A-02',
  'A-03',
  'A-04',
  'A-05',
  'A-06',
  'A-07',
  'A-08',
  'A-11',
  'A-12',
  'A-13',
  'A-16',
  'A-17',
  'A-18',
  'A-19',
  'A-20',
] as const

export const PLC_EDITOR_PHASE2_SCENE_IDS = ['A-09', 'A-10', 'A-14', 'A-15'] as const

export type PlcEditorOpenSceneId = (typeof PLC_EDITOR_OPEN_SCENE_IDS)[number]
export type PlcEditorPhase2SceneId = (typeof PLC_EDITOR_PHASE2_SCENE_IDS)[number]

/** Authoritative tooltip copy for v1-unavailable scenes (`feature-plc-editor.md` §2). */
export const PLC_EDITOR_UNAVAILABLE_REASON =
  '该场景涉及触摸屏变量与模拟量换算，当前支持标准示范与外部 PLC 联调'

export function isPlcEditorOpenScene(sceneId: string): sceneId is PlcEditorOpenSceneId {
  return (PLC_EDITOR_OPEN_SCENE_IDS as readonly string[]).includes(sceneId)
}

export function isPlcEditorPhase2Scene(sceneId: string): sceneId is PlcEditorPhase2SceneId {
  return (PLC_EDITOR_PHASE2_SCENE_IDS as readonly string[]).includes(sceneId)
}

export interface GuidedBlankSpec {
  readonly id: string
  /** 0-based rung index in the scene's LD demo routine */
  readonly rungIndex: number
  /** Element trail within that rung (`oip/ladderEdit` trail format) */
  readonly trail: readonly number[]
  /** Expected element category for guided-mode type guard */
  readonly expectedKind: 'contact' | 'coil' | 'box'
  /** Expected contact or coil mode when applicable */
  readonly expectedMode?: 'open' | 'closed' | 'rising' | 'falling' | 'normal' | 'set' | 'reset'
  /** Expected box type (e.g. 'TON', 'TOF', 'CTU', 'EQ', 'MOVE') */
  readonly expectedBoxType?: string
  /** Optional pin name to blank on a box (e.g. 'PT' / 'PV'); when omitted on contact/coil, blanks the operand */
  readonly blankPinName?: string
  /** Student-facing engineering hint (never reveals the exact symbol name) */
  readonly hint: string
}

/**
 * 16 open scenes' guided fill-in-the-blank template specs derived directly from the
 * single-source-of-truth `DEMO_LADDER_PROGRAMS` (`feature-plc-editor.md` §3).
 */
export const GUIDED_LADDER_TEMPLATES: Readonly<Record<PlcEditorOpenSceneId, readonly GuidedBlankSpec[]>> = {
  'A-01': [
    {
      id: 'a01-latch',
      rungIndex: 0,
      trail: [0, 1, 0],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全启动回路的常开自锁保持触点',
    },
    {
      id: 'a01-timer-pt',
      rungIndex: 2,
      trail: [2],
      expectedKind: 'box',
      expectedBoxType: 'TON',
      blankPinName: 'PT',
      hint: '填写数码管节拍脉冲定时时间（如 T#300ms）',
    },
    {
      id: 'a01-seg-dp',
      rungIndex: 12,
      trail: [1],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全运行状态小数点输出线圈',
    },
  ],
  'A-02': [
    {
      id: 'a02-latch',
      rungIndex: 0,
      trail: [0, 1, 0],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全流水线启动自锁常开触点',
    },
    {
      id: 'a02-part-a-sensor',
      rungIndex: 9,
      trail: [2],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全到达 A 零件工位时的光电触发触点',
    },
    {
      id: 'a02-belt-coil',
      rungIndex: 19,
      trail: [2],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全主输送带电机驱动线圈',
    },
  ],
  'A-03': [
    {
      id: 'a03-latch',
      rungIndex: 0,
      trail: [0, 1, 0],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全交通灯控制器自锁触点',
    },
    {
      id: 'a03-emg-nc',
      rungIndex: 1,
      trail: [1],
      expectedKind: 'contact',
      expectedMode: 'closed',
      hint: '补全应急全红优先切断常闭联锁触点',
    },
    {
      id: 'a03-green-pt',
      rungIndex: 4,
      trail: [2],
      expectedKind: 'box',
      expectedBoxType: 'TON',
      blankPinName: 'PT',
      hint: '填写东西/南北绿灯相位定时时长（如 T#1200ms）',
    },
    {
      id: 'a03-ew-green',
      rungIndex: 9,
      trail: [2, 0, 0],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全东西向绿灯输出线圈',
    },
  ],
  'A-04': [
    {
      id: 'a04-latch',
      rungIndex: 0,
      trail: [0, 1, 0],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全自动水位模式自锁触点',
    },
    {
      id: 'a04-dry-interlock',
      rungIndex: 2,
      trail: [3],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全蓄水池有水防干抽联锁常开触点',
    },
    {
      id: 'a04-pump-coil',
      rungIndex: 2,
      trail: [4],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全抽水泵电机输出线圈',
    },
  ],
  'A-05': [
    {
      id: 'a05-open-set',
      rungIndex: 1,
      trail: [4],
      expectedKind: 'coil',
      expectedMode: 'set',
      hint: '补全主持人开始后置位本轮抢答允许标志的置位线圈',
    },
    {
      id: 'a05-foul-nc',
      rungIndex: 6,
      trail: [1],
      expectedKind: 'contact',
      expectedMode: 'closed',
      hint: '补全“未到开始窗口”常闭检测触点以判定违规抢答',
    },
    {
      id: 'a05-lamp1',
      rungIndex: 8,
      trail: [2],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全 1# 选手合法抢答指示灯输出线圈',
    },
  ],
  'A-06': [
    {
      id: 'a06-latch',
      rungIndex: 0,
      trail: [0, 1, 0],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全产线启动自锁保持触点',
    },
    {
      id: 'a06-m3-on-pt',
      rungIndex: 2,
      trail: [2],
      expectedKind: 'box',
      expectedBoxType: 'TON',
      blankPinName: 'PT',
      hint: '填写逆物流启动 M3 延时设定值（如 T#200ms）',
    },
    {
      id: 'a06-feeder-coil',
      rungIndex: 10,
      trail: [2],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全上游供料器驱动输出线圈',
    },
    {
      id: 'a06-m4-coil',
      rungIndex: 14,
      trail: [1],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全末端 4# 传送带电机输出线圈',
    },
  ],
  'A-07': [
    {
      id: 'a07-latch',
      rungIndex: 0,
      trail: [0, 1, 0],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全机械手自动搬运自锁触点',
    },
    {
      id: 'a07-grip-pt',
      rungIndex: 2,
      trail: [2],
      expectedKind: 'box',
      expectedBoxType: 'TON',
      blankPinName: 'PT',
      hint: '填写气动夹爪夹紧确认延时（如 T#250ms）',
    },
    {
      id: 'a07-down-limit',
      rungIndex: 15,
      trail: [2],
      expectedKind: 'contact',
      expectedMode: 'closed',
      hint: '补全下限位常闭防越程限位保护触点',
    },
    {
      id: 'a07-up-interlock',
      rungIndex: 17,
      trail: [2],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全右移前须确认机械手位于上限位的安全联锁触点',
    },
  ],
  'A-08': [
    {
      id: 'a08-mix-pt',
      rungIndex: 4,
      trail: [2],
      expectedKind: 'box',
      expectedBoxType: 'TON',
      blankPinName: 'PT',
      hint: '填写混合搅拌定时时长（如 T#1800ms）',
    },
    {
      id: 'a08-valve-a',
      rungIndex: 14,
      trail: [3],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全 A 液进料电磁阀输出线圈',
    },
    {
      id: 'a08-mixer-interlock',
      rungIndex: 17,
      trail: [2],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全搅拌电机防干转低液位保护触点',
    },
  ],
  'A-11': [
    {
      id: 'a11-latch',
      rungIndex: 0,
      trail: [0, 1, 0],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全舞台灯光总启停自锁触点',
    },
    {
      id: 'a11-beat-pt',
      rungIndex: 2,
      trail: [2],
      expectedKind: 'box',
      expectedBoxType: 'TON',
      blankPinName: 'PT',
      hint: '填写灯光节拍定时时间（如 T#220ms）',
    },
    {
      id: 'a11-spot1',
      rungIndex: 10,
      trail: [1],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全 1# 彩色射灯输出线圈',
    },
  ],
  'A-12': [
    {
      id: 'a12-pool-interlock',
      rungIndex: 1,
      trail: [2],
      expectedKind: 'contact',
      expectedMode: 'closed',
      hint: '补全水池欠水位防干转切断常闭联锁触点',
    },
    {
      id: 'a12-beat-pt',
      rungIndex: 2,
      trail: [2],
      expectedKind: 'box',
      expectedBoxType: 'TON',
      blankPinName: 'PT',
      hint: '填写水型节拍切换定时时间（如 T#900ms）',
    },
    {
      id: 'a12-pump',
      rungIndex: 8,
      trail: [1],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全喷泉主水泵接触器输出线圈',
    },
  ],
  'A-13': [
    {
      id: 'a13-latch',
      rungIndex: 0,
      trail: [0, 1, 0],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全邮件分拣线启停自锁触点',
    },
    {
      id: 'a13-scan-edge',
      rungIndex: 2,
      trail: [0],
      expectedKind: 'contact',
      expectedMode: 'rising',
      hint: '补全扫码门架光电上升沿采样触点',
    },
    {
      id: 'a13-belt',
      rungIndex: 6,
      trail: [1, 0, 0],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全主分拣输送带电机线圈',
    },
    {
      id: 'a13-push1',
      rungIndex: 7,
      trail: [3],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全 1# 分流格口斜推气缸线圈',
    },
  ],
  'A-16': [
    {
      id: 'a16-demag-pt',
      rungIndex: 5,
      trail: [2],
      expectedKind: 'box',
      expectedBoxType: 'TON',
      blankPinName: 'PT',
      hint: '填写电磁吸盘脉冲退磁定时时间（如 T#400ms）',
    },
    {
      id: 'a16-chuck-mag',
      rungIndex: 16,
      trail: [3],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全电磁吸盘充磁接触器线圈',
    },
    {
      id: 'a16-ka-interlock',
      rungIndex: 18,
      trail: [1],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全砂轮主轴启动前的欠流继电器吸紧硬联锁触点',
    },
  ],
  'A-17': [
    {
      id: 'a17-estop-nc',
      rungIndex: 0,
      trail: [2],
      expectedKind: 'contact',
      expectedMode: 'closed',
      hint: '补全行车急停切断常闭安全触点',
    },
    {
      id: 'a17-dip1-pt',
      rungIndex: 2,
      trail: [2],
      expectedKind: 'box',
      expectedBoxType: 'TON',
      blankPinName: 'PT',
      hint: '填写 1# 除油槽浸液定时时长（如 T#400ms）',
    },
    {
      id: 'a17-up-interlock',
      rungIndex: 19,
      trail: [1],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全行车右行横移前的高位限位保护触点',
    },
  ],
  'A-18': [
    {
      id: 'a18-latch',
      rungIndex: 0,
      trail: [0, 1, 0],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全送料小车调度启停自锁触点',
    },
    {
      id: 'a18-gate-pt',
      rungIndex: 11,
      trail: [2],
      expectedKind: 'box',
      expectedBoxType: 'TON',
      blankPinName: 'PT',
      hint: '填写装卸料仓门开启定时时长（如 T#450ms）',
    },
    {
      id: 'a18-right-coil',
      rungIndex: 13,
      trail: [4],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全小车右行接触器输出线圈',
    },
    {
      id: 'a18-left-coil',
      rungIndex: 14,
      trail: [4],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全小车左行接触器输出线圈',
    },
  ],
  'A-19': [
    {
      id: 'a19-dwell-pt',
      rungIndex: 7,
      trail: [2],
      expectedKind: 'box',
      expectedBoxType: 'TON',
      blankPinName: 'PT',
      hint: '填写平层开门驻留定时时长（如 T#600ms）',
    },
    {
      id: 'a19-door-lock',
      rungIndex: 28,
      trail: [2],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全曳引机上行前的轿门锁闭安全联锁触点',
    },
    {
      id: 'a19-curtain-nc',
      rungIndex: 32,
      trail: [2],
      expectedKind: 'contact',
      expectedMode: 'closed',
      hint: '补全关门防夹光幕常闭联锁触点',
    },
  ],
  'A-20': [
    {
      id: 'a20-latch',
      rungIndex: 0,
      trail: [0, 1, 0],
      expectedKind: 'contact',
      expectedMode: 'open',
      hint: '补全自动装箱线启停自锁触点',
    },
    {
      id: 'a20-ctu-pv',
      rungIndex: 4,
      trail: [3],
      expectedKind: 'box',
      expectedBoxType: 'CTU',
      blankPinName: 'PV',
      hint: '填写每箱装箱计件目标数（每箱 6 件）',
    },
    {
      id: 'a20-prod-belt',
      rungIndex: 9,
      trail: [2],
      expectedKind: 'coil',
      expectedMode: 'normal',
      hint: '补全上层产品输送带电机输出线圈',
    },
  ],
}

export function getGuidedLadderBlanks(sceneId: string): readonly GuidedBlankSpec[] {
  if (!isPlcEditorOpenScene(sceneId)) return []
  return GUIDED_LADDER_TEMPLATES[sceneId]
}

export function sameTrail(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}

export function findGuidedBlankSpec(
  sceneId: string,
  rungIndex: number,
  trail: readonly number[],
): GuidedBlankSpec | null {
  const blanks = getGuidedLadderBlanks(sceneId)
  return blanks.find((b) => b.rungIndex === rungIndex && sameTrail(b.trail, trail)) ?? null
}

/**
 * Generates an empty autonomous-mode LD starter program declaring the scene's
 * `VAR_INPUT` and `VAR_OUTPUT` symbols so students can immediately insert contacts/coils
 * from the palette or press F2 without writing boilerplate declarations.
 */
export function buildAutonomousStarterSourceFromPorts(
  ports: readonly SceneSignalPort[],
): string {
  const inputs = ports.filter((p) => p.direction === 'DI' || p.direction === 'AI')
  const outputs = ports.filter((p) => p.direction === 'DO' || p.direction === 'AO')
  const lines: string[] = ['PROGRAM Main', 'VAR_INPUT']
  for (const p of inputs) {
    lines.push(`  ${p.portId} : ${p.direction === 'AI' ? 'INT' : 'BOOL'};`)
  }
  lines.push('END_VAR', 'VAR_OUTPUT')
  for (const p of outputs) {
    lines.push(`  ${p.portId} : ${p.direction === 'AO' ? 'INT' : 'BOOL'};`)
  }
  lines.push('END_VAR', 'VAR', 'END_VAR', 'LADDER', 'END_LADDER', 'END_PROGRAM')
  return lines.join('\n')
}
