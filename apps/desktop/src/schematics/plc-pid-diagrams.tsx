import type { ReactNode } from 'react'
import type { AutomationSceneDescriptor } from '@plc-sim/training-packs'

export interface PlcPidSceneSpec {
  readonly sceneId: string
  readonly diagramKind:
    | 'seg7'
    | 'assembly_line'
    | 'traffic_cross'
    | 'water_tower'
    | 'quiz_buzzer'
    | 'conveyor_4stage'
    | 'robot_arm'
    | 'liquid_mixer'
    | 'vfd_hmi_rev'
    | 'vfd_hmi_multispeed'
    | 'stage_lights'
    | 'fountain'
    | 'mail_sorter'
    | 'reactor_pid'
    | 'constant_pressure'
    | 'surface_grinder'
    | 'electroplating'
    | 'rail_cart'
    | 'elevator_3f'
    | 'auto_boxing'
  readonly processBadge: string
  readonly inputTags: readonly string[]
  readonly outputTags: readonly string[]
  readonly interlockNote: string
}

export const PLC_PID_SPECS: Readonly<Record<string, PlcPidSceneSpec>> = {
  'A-01': {
    sceneId: 'A-01',
    diagramKind: 'seg7',
    processBadge: '七段译码计数',
    inputTags: ['启停 SB', '复位 RST', '单步 CLK'],
    outputTags: ['段选 a..g', '小数点 dp'],
    interlockNote: '0..9 节拍译码输出',
  },
  'A-02': {
    sceneId: 'A-02',
    diagramKind: 'assembly_line',
    processBadge: '装配流水线',
    inputTags: ['料位光电 S1..S4', '缸位磁性开关'],
    outputTags: ['主皮带 M1', 'A/B落料与压装 YV'],
    interlockNote: '底座到位对准压合分拣',
  },
  'A-03': {
    sceneId: 'A-03',
    diagramKind: 'traffic_cross',
    processBadge: '十字路口交通灯',
    inputTags: ['启停 / 夜间模式', '急停全红'],
    outputTags: ['东西 红/黄/绿', '南北 红/黄/绿'],
    interlockNote: '东西与南北绿灯严格互锁',
  },
  'A-04': {
    sceneId: 'A-04',
    diagramKind: 'water_tower',
    processBadge: '水塔液位联锁',
    inputTags: ['水塔 S1/S2', '蓄水池 S3/S4', '液位 AI'],
    outputTags: ['抽水泵 M1', '补水阀 YV1', '告警灯'],
    interlockNote: '低液位 S4 防干抽保护',
  },
  'A-05': {
    sceneId: 'A-05',
    diagramKind: 'quiz_buzzer',
    processBadge: '四路先手抢答',
    inputTags: ['主持人开始/复位', '1~4# 拍钮'],
    outputTags: ['1~4# 席位灯', '席位号显示', '蜂鸣器'],
    interlockNote: '10ms 级先手自锁互锁',
  },
  'A-06': {
    sceneId: 'A-06',
    diagramKind: 'conveyor_4stage',
    processBadge: '四节级联传送带',
    inputTags: ['启停', '4段光电检测', '故障模拟'],
    outputTags: ['供料电磁阀', 'M4 → M3 → M2 → M1'],
    interlockNote: '逆物流启动 · 顺物流延时停机',
  },
  'A-07': {
    sceneId: 'A-07',
    diagramKind: 'robot_arm',
    processBadge: '二轴气动机械手',
    inputTags: ['上/下/左/右限位 SQ', '左右料台光电'],
    outputTags: ['升降 YV1', '横移 YV2', '夹爪 YV3'],
    interlockNote: '四向行程限位防机械撞击',
  },
  'A-08': {
    sceneId: 'A-08',
    diagramKind: 'liquid_mixer',
    processBadge: '多液配比混合釜',
    inputTags: ['液位 SL1 / SL2 / SL3', '排空检测'],
    outputTags: ['A/B/C 进液阀', '搅拌电机 M1', '排液阀'],
    interlockNote: '分层进液 → 定时搅拌 → 排空',
  },
  'A-09': {
    sceneId: 'A-09',
    diagramKind: 'vfd_hmi_rev',
    processBadge: 'HMI + 变频正反转',
    inputTags: ['HMI 频率/方向', '变频运行反馈'],
    outputTags: ['STF 正转', 'STR 反转', '0..10V 频率 AO'],
    interlockNote: 'STF / STR 互锁与加减速曲线',
  },
  'A-10': {
    sceneId: 'A-10',
    diagramKind: 'vfd_hmi_multispeed',
    processBadge: 'HMI + 变频多段速',
    inputTags: ['HMI 1..7 档位', '急停开关'],
    outputTags: ['STF 启动', 'RH / RM / RL 编码'],
    interlockNote: '三位二进制编码切 7 段速',
  },
  'A-11': {
    sceneId: 'A-11',
    diagramKind: 'stage_lights',
    processBadge: '演艺舞台灯控',
    inputTags: ['启停', '流水 / 对称 / 追光旋钮'],
    outputTags: ['8路聚光射灯 HL1..8', '旋转追光'],
    interlockNote: '移位寄存器与节拍定时器',
  },
  'A-12': {
    sceneId: 'A-12',
    diagramKind: 'fountain',
    processBadge: '三环音乐喷泉',
    inputTags: ['曲目选择', '音频包络 AI'],
    outputTags: ['中心/内/中/外环水阀', '四色水下灯'],
    interlockNote: '水柱高度随包络与水阀联动',
  },
  'A-13': {
    sceneId: 'A-13',
    diagramKind: 'mail_sorter',
    processBadge: '三色包裹高速分拣',
    inputTags: ['三色识别门架', '3组对射光电'],
    outputTags: ['主输送带 M1', '1~3# 斜推分拣气缸'],
    interlockNote: '队列追踪目标码精准推料',
  },
  'A-14': {
    sceneId: 'A-14',
    diagramKind: 'reactor_pid',
    processBadge: '反应釜温压 PID',
    inputTags: ['PT100 温度 AI', '釜压 AI', 'HMI 设定'],
    outputTags: ['电加热管', '冷却水阀 AO', '搅拌/进排阀'],
    interlockNote: '防干烧联锁 · 超温超压告警',
  },
  'A-15': {
    sceneId: 'A-15',
    diagramKind: 'constant_pressure',
    processBadge: '恒压供水 PID 泵组',
    inputTags: ['母管压力 AI', '水箱液位', 'HMI 压力设定'],
    outputTags: ['变频泵 AO', '工/变频切换接触器 KM'],
    interlockNote: '工频/变频接触器硬件互锁',
  },
  'A-16': {
    sceneId: 'A-16',
    diagramKind: 'surface_grinder',
    processBadge: '卧轴平面磨床',
    inputTags: ['吸盘充磁检测', '工作台左右撞块 SQ'],
    outputTags: ['电磁吸盘 YH', '砂轮电机 M1', '液压往复'],
    interlockNote: '吸盘未吸合严禁启动砂轮',
  },
  'A-17': {
    sceneId: 'A-17',
    diagramKind: 'electroplating',
    processBadge: '三槽电镀龙门行车',
    inputTags: ['原位/除油/水洗/电镀 SQ', '上下限位'],
    outputTags: ['行车左/右移', '吊钩升/降', '槽体整流'],
    interlockNote: '定位下降浸镀 → 上升沥液',
  },
  'A-18': {
    sceneId: 'A-18',
    diagramKind: 'rail_cart',
    processBadge: '四工位呼叫送料小车',
    inputTags: ['1~4# 站呼叫钮 SB', '1~4# 到位行程 SQ'],
    outputTags: ['小车左/右行 M1', '装料/卸料仓门'],
    interlockNote: '比对站号自动决策左/右停靠',
  },
  'A-19': {
    sceneId: 'A-19',
    diagramKind: 'elevator_3f',
    processBadge: '三层客梯顺向截车',
    inputTags: ['1~3F 平层感应', '内外呼梯', '防夹光幕'],
    outputTags: ['曳引上/下行', '开关轿门', '楼层呼梯灯'],
    interlockNote: '门锁未闭严禁运行曳引机',
  },
  'A-20': {
    sceneId: 'A-20',
    diagramKind: 'auto_boxing',
    processBadge: '双层自动计数装箱',
    inputTags: ['产品计数光电', '空箱到位光电', '限位'],
    outputTags: ['上层产品带', '下层纸箱带', '阻挡气缸'],
    interlockNote: '空箱停稳 → 满 6 件放行循环',
  },
}

function renderProcessGlyph(kind: PlcPidSceneSpec['diagramKind']): ReactNode {
  switch (kind) {
    case 'seg7':
      return (
        <g transform="translate(132, 24)">
          <rect x="0" y="0" width="96" height="84" rx="4" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
          {/* 7-segment figure "8" */}
          <g transform="translate(34, 14)" stroke="var(--bp-accent)" strokeWidth="4" strokeLinecap="round">
            <line x1="4" y1="2" x2="24" y2="2" />
            <line x1="27" y1="5" x2="27" y2="25" />
            <line x1="27" y1="31" x2="27" y2="51" />
            <line x1="4" y1="54" x2="24" y2="54" />
            <line x1="1" y1="31" x2="1" y2="51" />
            <line x1="1" y1="5" x2="1" y2="25" />
            <line x1="4" y1="28" x2="24" y2="28" />
          </g>
          <circle cx="72" cy="68" r="2.6" fill="var(--bp-warn)" />
          <text x="48" y="80" textAnchor="middle" className="bp-label">a b c d e f g · dp</text>
        </g>
      )

    case 'assembly_line':
      return (
        <g transform="translate(114, 24)">
          {/* Conveyor bed */}
          <rect x="6" y="58" width="124" height="14" rx="7" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
          <circle cx="15" cy="65" r="4" fill="var(--bp-accent)" />
          <circle cx="121" cy="65" r="4" fill="var(--bp-accent)" />
          {/* Hopper A, B and Press cylinder */}
          <polygon points="22,12 42,12 36,34 28,34" fill="var(--bp-coil)" stroke="var(--bp-ink)" strokeWidth="1.1" />
          <polygon points="56,12 76,12 70,34 62,34" fill="var(--bp-coil)" stroke="var(--bp-ink)" strokeWidth="1.1" />
          <rect x="92" y="10" width="18" height="24" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.3" />
          <line x1="101" y1="34" x2="101" y2="52" stroke="var(--bp-accent)" strokeWidth="2.4" />
          {/* Workpieces */}
          <rect x="24" y="48" width="16" height="9" fill="var(--bp-warn)" stroke="var(--bp-ink)" strokeWidth="1" />
          <rect x="60" y="48" width="16" height="9" fill="var(--bp-warn)" stroke="var(--bp-ink)" strokeWidth="1" />
          <rect x="94" y="48" width="14" height="9" fill="var(--bp-live)" stroke="var(--bp-ink)" strokeWidth="1" />
          <text x="32" y="9" textAnchor="middle" className="bp-code-sm">A仓</text>
          <text x="66" y="9" textAnchor="middle" className="bp-code-sm">B仓</text>
          <text x="101" y="8" textAnchor="middle" className="bp-code-sm">压装</text>
        </g>
      )

    case 'traffic_cross':
      return (
        <g transform="translate(120, 20)">
          {/* Cross roads */}
          <path d="M 44 4 H 80 V 32 H 124 V 60 H 80 V 88 H 44 V 60 H 0 V 32 H 44 Z" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.2" />
          <line x1="62" y1="8" x2="62" y2="84" stroke="var(--bp-divider)" strokeDasharray="3 3" strokeWidth="1" />
          <line x1="6" y1="46" x2="118" y2="46" stroke="var(--bp-divider)" strokeDasharray="3 3" strokeWidth="1" />
          {/* NS & EW signal pods */}
          <rect x="86" y="10" width="28" height="14" rx="3" fill="var(--bp-bg)" stroke="var(--bp-ink)" strokeWidth="1" />
          <circle cx="93" cy="17" r="3" fill="var(--signal-err)" />
          <circle cx="100" cy="17" r="3" fill="var(--signal-warn)" />
          <circle cx="107" cy="17" r="3" fill="var(--signal-ok)" />
          <rect x="10" y="68" width="28" height="14" rx="3" fill="var(--bp-bg)" stroke="var(--bp-ink)" strokeWidth="1" />
          <circle cx="17" cy="75" r="3" fill="var(--signal-ok)" />
          <circle cx="24" cy="75" r="3" fill="var(--signal-warn)" />
          <circle cx="31" cy="75" r="3" fill="var(--signal-err)" />
          <text x="100" y="8" textAnchor="middle" className="bp-code-sm">南北</text>
          <text x="24" y="65" textAnchor="middle" className="bp-code-sm">东西</text>
        </g>
      )

    case 'water_tower':
      return (
        <g transform="translate(114, 18)">
          {/* Lower reservoir */}
          <rect x="6" y="54" width="46" height="32" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.2" />
          <rect x="8" y="68" width="42" height="16" fill="var(--bp-coil)" />
          <text x="29" y="81" textAnchor="middle" className="bp-code-sm">S3/S4</text>
          {/* Pump M1 */}
          <circle cx="70" cy="72" r="11" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.5" />
          <text x="70" y="75" textAnchor="middle" className="bp-code-sm">M1</text>
          {/* Pipe up to tower */}
          <path d="M 52 72 L 59 72 M 81 72 L 90 72 L 90 26 L 98 26" fill="none" stroke="var(--bp-accent)" strokeWidth="1.6" />
          {/* Elevated water tower */}
          <rect x="98" y="10" width="38" height="40" rx="2" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
          <rect x="100" y="24" width="34" height="24" fill="var(--bp-coil)" />
          <line x1="104" y1="50" x2="100" y2="86" stroke="var(--bp-ink)" strokeWidth="1.3" />
          <line x1="130" y1="50" x2="134" y2="86" stroke="var(--bp-ink)" strokeWidth="1.3" />
          <text x="117" y="22" textAnchor="middle" className="bp-code-sm">S1/S2</text>
        </g>
      )

    case 'quiz_buzzer':
      return (
        <g transform="translate(116, 20)">
          <rect x="34" y="4" width="60" height="24" rx="3" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.3" />
          <text x="64" y="20" textAnchor="middle" className="bp-code-sm">主持人台</text>
          {[0, 1, 2, 3].map((i) => (
            <g key={i} transform={`translate(${10 + i * 30}, 44)`}>
              <line x1="12" y1="-16" x2="12" y2="0" stroke="var(--bp-divider)" strokeWidth="1.1" />
              <rect x="0" y="0" width="24" height="34" rx="3" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.2" />
              <circle cx="12" cy="12" r="5" fill={i === 0 ? 'var(--bp-accent)' : 'var(--bp-bg)'} stroke="var(--bp-ink)" strokeWidth="1" />
              <text x="12" y="29" textAnchor="middle" className="bp-code-sm">{i + 1}#</text>
            </g>
          ))}
        </g>
      )

    case 'conveyor_4stage':
      return (
        <g transform="translate(110, 22)">
          {[0, 1, 2, 3].map((i) => {
            const x = 6 + i * 32
            const y = 14 + i * 16
            return (
              <g key={i}>
                <rect x={x} y={y} width="34" height="10" rx="5" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.3" />
                <text x={x + 17} y={y - 3} textAnchor="middle" className="bp-code-sm">M{i + 1}</text>
                {i < 3 && (
                  <path d={`M ${x + 30} ${y + 10} L ${x + 36} ${y + 16}`} stroke="var(--bp-warn)" strokeWidth="1.2" strokeDasharray="2 2" />
                )}
              </g>
            )
          })}
          <text x="72" y="84" textAnchor="middle" className="bp-label">启: M4→M1 · 停: M1→M4</text>
        </g>
      )

    case 'robot_arm':
      return (
        <g transform="translate(114, 18)">
          {/* Horizontal gantry rail */}
          <line x1="12" y1="16" x2="124" y2="16" stroke="var(--bp-ink)" strokeWidth="3" />
          {/* Carriage */}
          <rect x="52" y="10" width="28" height="14" rx="2" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.3" />
          {/* Vertical lift rod */}
          <line x1="66" y1="24" x2="66" y2="54" stroke="var(--bp-accent)" strokeWidth="3" />
          {/* Gripper claws */}
          <path d="M 56 54 H 76 M 56 54 L 54 66 M 76 54 L 78 66" fill="none" stroke="var(--bp-ink)" strokeWidth="1.8" />
          {/* Left & Right worktables */}
          <rect x="8" y="68" width="34" height="16" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.2" />
          <rect x="92" y="68" width="34" height="16" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.2" />
          <text x="25" y="79" textAnchor="middle" className="bp-code-sm">A料台</text>
          <text x="109" y="79" textAnchor="middle" className="bp-code-sm">B料台</text>
        </g>
      )

    case 'liquid_mixer':
      return (
        <g transform="translate(116, 16)">
          {/* 3 inlet valves A/B/C */}
          {['A', 'B', 'C'].map((v, idx) => (
            <g key={v} transform={`translate(${24 + idx * 38}, 0)`}>
              <line x1="0" y1="0" x2="0" y2="20" stroke="var(--bp-ink)" strokeWidth="1.4" />
              <polygon points="-6,6 6,6 0,13" fill="var(--bp-accent)" />
              <text x="0" y="-2" textAnchor="middle" className="bp-code-sm">{v}</text>
            </g>
          ))}
          {/* Mixing tank */}
          <path d="M 16 20 H 108 V 68 L 68 82 H 56 L 16 68 Z" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.4" />
          <path d="M 18 42 H 106 V 67 L 68 80 H 56 L 18 67 Z" fill="var(--bp-coil)" />
          {/* Agitator */}
          <line x1="62" y1="14" x2="62" y2="64" stroke="var(--bp-accent)" strokeWidth="1.8" />
          <line x1="44" y1="62" x2="80" y2="62" stroke="var(--bp-accent)" strokeWidth="2.4" />
          <text x="98" y="34" textAnchor="end" className="bp-code-sm">SL1</text>
          <text x="98" y="50" textAnchor="end" className="bp-code-sm">SL2</text>
          <text x="98" y="66" textAnchor="end" className="bp-code-sm">SL3</text>
        </g>
      )

    case 'vfd_hmi_rev':
    case 'vfd_hmi_multispeed':
      return (
        <g transform="translate(106, 20)">
          {/* HMI panel */}
          <rect x="4" y="14" width="42" height="48" rx="3" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.4" />
          <rect x="9" y="20" width="32" height="24" fill="var(--bp-coil)" stroke="var(--bp-divider)" strokeWidth="0.9" />
          <text x="25" y="35" textAnchor="middle" className="bp-code-sm">HMI</text>
          <text x="25" y="56" textAnchor="middle" className="bp-label">
            {kind === 'vfd_hmi_rev' ? '正/反转' : '7段速'}
          </text>
          {/* VFD box */}
          <line x1="46" y1="38" x2="62" y2="38" stroke="var(--bp-accent)" strokeWidth="1.5" />
          <rect x="62" y="16" width="42" height="44" rx="2" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.4" />
          <line x1="62" y1="60" x2="104" y2="16" stroke="var(--bp-divider)" strokeWidth="1" />
          <text x="83" y="42" textAnchor="middle" className="bp-code-sm">VFD</text>
          {/* Motor */}
          <line x1="104" y1="38" x2="118" y2="38" stroke="var(--bp-ink)" strokeWidth="1.6" />
          <circle cx="132" cy="38" r="15" fill="var(--bp-node)" stroke="var(--bp-live)" strokeWidth="1.5" />
          <text x="132" y="42" textAnchor="middle" className="bp-code-sm">M 3~</text>
          <text x="74" y="80" textAnchor="middle" className="bp-label">
            {kind === 'vfd_hmi_rev' ? 'STF / STR + 0..10V AO' : 'STF + RH / RM / RL 编码'}
          </text>
        </g>
      )

    case 'stage_lights':
      return (
        <g transform="translate(110, 22)">
          <line x1="8" y1="14" x2="132" y2="14" stroke="var(--bp-ink)" strokeWidth="3" />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
            const cx = 16 + i * 15.5
            const col = i % 3 === 0 ? 'var(--bp-accent)' : i % 3 === 1 ? 'var(--bp-warn)' : 'var(--bp-live)'
            return (
              <g key={i}>
                <circle cx={cx} cy="22" r="4.5" fill={col} stroke="var(--bp-ink)" strokeWidth="0.9" />
                <polygon points={`${cx},26 ${cx - 7},72 ${cx + 7},72`} fill={col} opacity="0.22" />
              </g>
            )
          })}
          <line x1="6" y1="74" x2="134" y2="74" stroke="var(--bp-ink)" strokeWidth="2" />
        </g>
      )

    case 'fountain':
      return (
        <g transform="translate(114, 18)">
          {/* Parabolic water jets */}
          <path d="M 66 64 Q 66 8 66 12" stroke="var(--bp-accent)" strokeWidth="2.4" fill="none" />
          <path d="M 66 64 Q 44 18 32 64" stroke="var(--bp-accent)" strokeWidth="1.6" fill="none" />
          <path d="M 66 64 Q 88 18 100 64" stroke="var(--bp-accent)" strokeWidth="1.6" fill="none" />
          <path d="M 66 64 Q 26 28 14 64" stroke="var(--bp-live)" strokeWidth="1.3" fill="none" />
          <path d="M 66 64 Q 106 28 118 64" stroke="var(--bp-live)" strokeWidth="1.3" fill="none" />
          {/* Basin */}
          <ellipse cx="66" cy="70" rx="58" ry="12" fill="var(--bp-coil)" stroke="var(--bp-ink)" strokeWidth="1.4" />
          <text x="66" y="74" textAnchor="middle" className="bp-code-sm">内/中/外三环 + 主阀</text>
        </g>
      )

    case 'mail_sorter':
      return (
        <g transform="translate(110, 20)">
          {/* Main conveyor */}
          <rect x="6" y="24" width="128" height="16" rx="4" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
          {/* Barcode reader arch */}
          <rect x="16" y="8" width="18" height="16" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.2" />
          <text x="25" y="19" textAnchor="middle" className="bp-code-sm">识别</text>
          {/* 3 diverter chutes */}
          {[0, 1, 2].map((i) => (
            <g key={i} transform={`translate(${50 + i * 28}, 40)`}>
              <line x1="8" y1="0" x2="14" y2="28" stroke="var(--bp-accent)" strokeWidth="1.6" />
              <rect x="2" y="28" width="22" height="14" rx="2" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1" />
              <text x="13" y="38" textAnchor="middle" className="bp-code-sm">{i + 1}#</text>
            </g>
          ))}
        </g>
      )

    case 'reactor_pid':
      return (
        <g transform="translate(114, 18)">
          {/* Jacketed vessel */}
          <rect x="34" y="14" width="56" height="58" rx="14" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.5" />
          <rect x="42" y="20" width="40" height="44" rx="8" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.2" />
          <line x1="62" y1="6" x2="62" y2="54" stroke="var(--bp-ink)" strokeWidth="1.6" />
          <line x1="50" y1="52" x2="74" y2="52" stroke="var(--bp-ink)" strokeWidth="2.2" />
          {/* PT100 & P transmitter */}
          <circle cx="16" cy="30" r="10" fill="var(--bp-node)" stroke="var(--bp-warn)" strokeWidth="1.2" />
          <text x="16" y="33" textAnchor="middle" className="bp-code-sm">TT</text>
          <circle cx="110" cy="30" r="10" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.2" />
          <text x="110" y="33" textAnchor="middle" className="bp-code-sm">PT</text>
          <line x1="26" y1="30" x2="42" y2="30" stroke="var(--bp-warn)" strokeWidth="1.2" />
          <line x1="82" y1="30" x2="100" y2="30" stroke="var(--bp-accent)" strokeWidth="1.2" />
          <text x="62" y="84" textAnchor="middle" className="bp-label">PID 恒温 · 冷却水阀 AO</text>
        </g>
      )

    case 'constant_pressure':
      return (
        <g transform="translate(110, 18)">
          {/* Tank */}
          <rect x="6" y="24" width="26" height="44" fill="var(--bp-coil)" stroke="var(--bp-ink)" strokeWidth="1.2" />
          {/* Dual parallel pumps */}
          <circle cx="62" cy="32" r="10" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.4" />
          <text x="62" y="35" textAnchor="middle" className="bp-code-sm">P1</text>
          <circle cx="62" cy="60" r="10" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
          <text x="62" y="63" textAnchor="middle" className="bp-code-sm">P2</text>
          <path d="M 32 32 L 52 32 M 32 60 L 52 60 M 72 32 L 94 32 L 94 60 L 72 60 M 94 46 L 128 46" fill="none" stroke="var(--bp-ink)" strokeWidth="1.5" />
          {/* Pressure sensor */}
          <circle cx="112" cy="24" r="10" fill="var(--bp-node)" stroke="var(--bp-live)" strokeWidth="1.3" />
          <text x="112" y="27" textAnchor="middle" className="bp-code-sm">PT</text>
          <line x1="112" y1="34" x2="112" y2="46" stroke="var(--bp-live)" strokeWidth="1.3" />
          <text x="72" y="84" textAnchor="middle" className="bp-label">PID 恒压 · 工/变频互锁</text>
        </g>
      )

    case 'surface_grinder':
      return (
        <g transform="translate(112, 18)">
          {/* Grinding wheel */}
          <circle cx="66" cy="24" r="16" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.6" />
          <circle cx="66" cy="24" r="4" fill="var(--bp-accent)" />
          {/* Magnetic chuck + reciprocating table */}
          <rect x="26" y="44" width="80" height="10" fill="var(--bp-coil)" stroke="var(--bp-warn)" strokeWidth="1.3" />
          <text x="66" y="52" textAnchor="middle" className="bp-code-sm">电磁吸盘 YH</text>
          <rect x="14" y="56" width="104" height="14" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
          <text x="22" y="82" className="bp-code-sm">SQ左</text>
          <text x="94" y="82" className="bp-code-sm">SQ右</text>
        </g>
      )

    case 'electroplating':
      return (
        <g transform="translate(110, 18)">
          <line x1="8" y1="12" x2="132" y2="12" stroke="var(--bp-ink)" strokeWidth="2.6" />
          <rect x="48" y="8" width="22" height="10" fill="var(--bp-accent)" />
          <line x1="59" y1="18" x2="59" y2="38" stroke="var(--bp-accent)" strokeWidth="1.8" />
          <path d="M 54 38 Q 59 46 64 38" fill="none" stroke="var(--bp-ink)" strokeWidth="1.6" />
          {['除油', '水洗', '电镀'].map((name, i) => (
            <g key={name} transform={`translate(${12 + i * 42}, 50)`}>
              <rect x="0" y="0" width="34" height="28" fill="var(--bp-coil)" stroke="var(--bp-ink)" strokeWidth="1.2" />
              <text x="17" y="18" textAnchor="middle" className="bp-code-sm">{name}</text>
            </g>
          ))}
        </g>
      )

    case 'rail_cart':
      return (
        <g transform="translate(110, 20)">
          <line x1="8" y1="58" x2="132" y2="58" stroke="var(--bp-ink)" strokeWidth="2.4" />
          {[1, 2, 3, 4].map((st, idx) => (
            <g key={st} transform={`translate(${16 + idx * 34}, 60)`}>
              <line x1="0" y1="0" x2="0" y2="8" stroke="var(--bp-accent)" strokeWidth="1.4" />
              <text x="0" y="20" textAnchor="middle" className="bp-code-sm">{st}#</text>
            </g>
          ))}
          {/* Rail cart */}
          <rect x="44" y="30" width="38" height="22" rx="3" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.5" />
          <circle cx="52" cy="55" r="4" fill="var(--bp-ink)" />
          <circle cx="74" cy="55" r="4" fill="var(--bp-ink)" />
          <text x="63" y="44" textAnchor="middle" className="bp-code-sm">小车</text>
        </g>
      )

    case 'elevator_3f':
      return (
        <g transform="translate(118, 14)">
          {/* 3-floor shaft */}
          <rect x="34" y="4" width="52" height="84" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.4" />
          <line x1="34" y1="32" x2="86" y2="32" stroke="var(--bp-divider)" strokeDasharray="3 2" />
          <line x1="34" y1="60" x2="86" y2="60" stroke="var(--bp-divider)" strokeDasharray="3 2" />
          {/* Cabin at 2F */}
          <rect x="42" y="36" width="36" height="22" rx="2" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.5" />
          <line x1="60" y1="4" x2="60" y2="36" stroke="var(--bp-ink)" strokeWidth="1.3" />
          <text x="20" y="22" textAnchor="end" className="bp-code-sm">3F</text>
          <text x="20" y="50" textAnchor="end" className="bp-code-sm">2F</text>
          <text x="20" y="78" textAnchor="end" className="bp-code-sm">1F</text>
          <text x="94" y="50" className="bp-code-sm">光幕/门锁</text>
        </g>
      )

    case 'auto_boxing':
      return (
        <g transform="translate(110, 18)">
          {/* Upper product belt */}
          <rect x="6" y="16" width="66" height="10" rx="5" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.3" />
          <rect x="18" y="7" width="10" height="8" fill="var(--bp-warn)" />
          <rect x="36" y="7" width="10" height="8" fill="var(--bp-warn)" />
          {/* Falling item */}
          <rect x="74" y="30" width="10" height="8" fill="var(--bp-warn)" stroke="var(--bp-ink)" strokeWidth="0.9" />
          {/* Lower carton belt */}
          <rect x="28" y="60" width="104" height="12" rx="6" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
          <rect x="66" y="42" width="26" height="17" fill="var(--bp-coil)" stroke="var(--bp-ink)" strokeWidth="1.2" />
          <text x="79" y="54" textAnchor="middle" className="bp-code-sm">6件</text>
          {/* Stopper cylinder */}
          <line x1="98" y1="42" x2="98" y2="60" stroke="var(--signal-err)" strokeWidth="2.4" />
        </g>
      )
  }
}

export function PlcPidDiagram({ scene }: { readonly scene: AutomationSceneDescriptor }) {
  const spec = PLC_PID_SPECS[scene.id] ?? PLC_PID_SPECS['A-06']!
  return (
    <svg
      className="blueprint-svg"
      viewBox="0 0 360 156"
      role="img"
      aria-label={`${scene.id} ${spec.processBadge} 工艺流程与 I/O 拓扑图`}
    >
      <defs>
        <pattern id={`pid-grid-${scene.id}`} width="18" height="18" patternUnits="userSpaceOnUse">
          <path d="M 18 0 L 0 0 0 18" fill="none" stroke="var(--bp-grid)" strokeWidth="0.6" />
        </pattern>
      </defs>
      <rect width="360" height="156" fill="var(--bp-bg)" />
      <rect width="360" height="156" fill={`url(#pid-grid-${scene.id})`} />

      {/* Header strip */}
      <text x="12" y="15" className="bp-label">
        {scene.id} · {spec.processBadge}
      </text>
      <text x="348" y="15" textAnchor="end" className="bp-code-sm">
        {scene.ioScale}
      </text>

      {/* Left: Input Sensors Column */}
      <rect x="10" y="24" width="90" height="88" rx="3" fill="var(--bp-node)" stroke="var(--bp-divider)" strokeWidth="1" />
      <text x="55" y="38" textAnchor="middle" className="bp-code-sm">现场输入</text>
      {spec.inputTags.slice(0, 3).map((tag, idx) => (
        <text key={tag} x="16" y={56 + idx * 17} className="bp-label">
          · {tag}
        </text>
      ))}

      {/* Center: Scene-specific industrial P&ID graphic */}
      {renderProcessGlyph(spec.diagramKind)}

      {/* Right: Output Actuators Column */}
      <rect x="260" y="24" width="90" height="88" rx="3" fill="var(--bp-node)" stroke="var(--bp-divider)" strokeWidth="1" />
      <text x="305" y="38" textAnchor="middle" className="bp-code-sm">执行输出</text>
      {spec.outputTags.slice(0, 3).map((tag, idx) => (
        <text key={tag} x="266" y={56 + idx * 17} className="bp-label">
          · {tag}
        </text>
      ))}

      {/* Bottom interlock & HMI summary strip */}
      <rect
        x="10"
        y="122"
        width="340"
        height="24"
        rx="2"
        fill="var(--bp-node)"
        stroke={scene.includesHmi ? 'var(--bp-accent)' : 'var(--bp-divider)'}
        strokeWidth="1.1"
      />
      <text x="18" y="138" className="bp-code-sm">
        {spec.interlockNote}
      </text>
      <text x="342" y="138" textAnchor="end" className="bp-label">
        {scene.includesHmi ? '含 7 寸工业触摸屏 + 自由 I/O' : '支持西门子 / 三菱自由 I/O'}
      </text>
    </svg>
  )
}
