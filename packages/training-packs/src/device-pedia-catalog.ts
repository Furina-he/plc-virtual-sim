import type { Vec3 } from '@plc-sim/core'

export type DevicePediaFamilyId = 'low-voltage' | 'sensors' | 'instruments' | 'actuators'

export interface DeviceSpecRow {
  readonly label: string
  readonly value: string
}

export interface DeviceTerminalMeta {
  readonly anchorName: `TERM__${string}`
  readonly terminalId: string
  readonly label: string
  readonly ratedCurrentAmps: number
  /** Optional variant tag when a single catalog item covers multiple physical forms (e.g. `3P` / `1P` fuse). */
  readonly variant?: string
}

export interface DevicePediaModelVariant {
  readonly id: string
  readonly label: string
  readonly shortLabel: string
  readonly modelGlbPath: string
  readonly terminalIds: readonly string[]
  readonly supportsExplosion: boolean
  readonly supportsActionPreview: boolean
  /** Optional variant-specific structural description (falls back to entry.structureDesc). */
  readonly structureDesc?: string
  /** Optional variant-specific explosion part labels/offsets (falls back to entry.explosionParts). */
  readonly explosionParts?: readonly DeviceExplosionPartMeta[]
}

export interface DeviceExplosionPartMeta {
  readonly nodeName: `PART__L${number}_${string}`
  readonly depth: number
  readonly label: string
  readonly explodeOffset: Vec3
}

export interface DevicePediaEntry {
  readonly id: string
  readonly family: DevicePediaFamilyId
  readonly name: string
  readonly gbSymbol: string
  readonly typicalModel: string
  readonly structureDesc: string
  readonly specsTable: readonly DeviceSpecRow[]
  readonly applicationScope: string
  readonly terminals: readonly DeviceTerminalMeta[]
  readonly modelVariants?: readonly DevicePediaModelVariant[]
  readonly supportsExplosion: boolean
  readonly explosionParts: readonly DeviceExplosionPartMeta[]
  readonly supportsActionPreview: boolean
  readonly actionLabel?: string
  readonly cabinetGlbPath: string
  readonly pediaGlbPath: string
}

function t(
  terminalId: string,
  label: string,
  ratedCurrentAmps = 16,
  variant?: string,
): DeviceTerminalMeta {
  return {
    anchorName: `TERM__${terminalId}`,
    terminalId,
    label,
    ratedCurrentAmps,
    ...(variant ? { variant } : {}),
  }
}

function p(
  depth: number,
  slug: string,
  label: string,
  explodeOffset: Vec3,
): DeviceExplosionPartMeta {
  return {
    nodeName: `PART__L${depth}_${slug}`,
    depth,
    label,
    explodeOffset,
  }
}

/**
 * Authoritative 3D Device Pedia catalog covering all 4 families (38 industrial devices).
 * Aligned with docs/specs/feature-device-pedia.md F-101 / AC-1 / AC-2.
 */
export const DEVICE_PEDIA_CATALOG: readonly DevicePediaEntry[] = [
  /* ======================================================================== */
  /* 1. 低压电器类（12 种）                                                   */
  /* ======================================================================== */
  {
    id: 'mcb-3p',
    family: 'low-voltage',
    name: '三极微型断路器',
    gbSymbol: 'QF',
    typicalModel: 'DZ47-63 3P C16',
    structureDesc:
      '由阻燃绝缘外壳、操作手柄联动机构、双金属片热脱扣器、电磁瞬时脱扣线圈与金属栅片灭弧室组成，支持 35mm DIN 导轨卡装。',
    specsTable: [
      { label: '额定工作电压', value: 'AC 380/400V 50Hz' },
      { label: '额定电流 In', value: '16A（C 型脱扣曲线）' },
      { label: '瞬时电磁脱扣', value: '5~10 × In' },
      { label: '分断能力 Icn', value: '6 kA' },
      { label: '安装宽度', value: '54 mm（3 模数 DIN35）' },
    ],
    applicationScope:
      '作为低压配电柜三相主进线总开关，承担过载反时限保护、相间短路瞬时分断及检修电源物理隔离任务。',
    terminals: [
      t('L1', 'L1 进线相', 32),
      t('L2', 'L2 进线相', 32),
      t('L3', 'L3 进线相', 32),
      t('T1', 'T1 出线相', 32),
      t('T2', 'T2 出线相', 32),
      t('T3', 'T3 出线相', 32),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'BASE_DIN', '绝缘基座与 DIN35 卡扣', [0, 0, -0.04]),
      p(1, 'ARC_CHUTE', '栅片灭弧室与静触头', [0, 0, 0]),
      p(2, 'TRIP_UNIT', '热磁脱扣机构与操作手柄', [0, 0.02, 0.04]),
      p(3, 'FRONT_COVER', '前盖板与铭牌视窗', [0, 0, 0.08]),
    ],
    supportsActionPreview: true,
    actionLabel: '合闸 / 瞬时脱扣动作',
    cabinetGlbPath: 'assets/cabinet/mcb-3p.glb',
    pediaGlbPath: 'assets/pedia/mcb-3p.pedia.glb',
  },
  {
    id: 'fuse-rt18',
    family: 'low-voltage',
    name: '熔断器及导轨底座',
    gbSymbol: 'FU',
    typicalModel: 'RT18-32X 3P/1P',
    structureDesc:
      '实物由导轨绝缘底座、上下铜质接线夹排、6 颗端子紧固螺钉及 3 支内置 CH10×38（RO15）gG 石英砂灭弧陶瓷熔芯装配构成，拔插熔芯时与带电铜排物理隔离。点击「爆炸拆解」「外壳透视」或「模拟动作」可直观观察陶瓷熔芯与底座腔体的嵌套配合。',
    specsTable: [
      { label: '额定电压', value: 'AC 500V / DC 250V' },
      { label: '熔芯规格', value: 'RO15 / CH10×38（10×38mm）6A / 10A / 20A' },
      { label: '额定分断能力', value: '50 kA' },
      { label: '熔断特性', value: 'gG 全范围通用保护' },
    ],
    applicationScope:
      '串联于主回路三相（3P：L1/L2/L3–T1/T2/T3）及控制回路单相（1P 独立底座：1–2）分支前端，为变频器、接触器线圈、变压器及线路提供低成本短路后备保护。',
    terminals: [
      t('1', '1P 熔断器进线', 10, '1P'),
      t('2', '1P 熔断器出线', 10, '1P'),
      t('L1', '3P L1 进线相', 20, '3P'),
      t('T1', '3P T1 出线相', 20, '3P'),
      t('L2', '3P L2 进线相', 20, '3P'),
      t('T2', '3P T2 出线相', 20, '3P'),
      t('L3', '3P L3 进线相', 20, '3P'),
      t('T3', '3P T3 出线相', 20, '3P'),
    ],
    modelVariants: [
      {
        id: '3P',
        label: '3P 三极主回路 (L1–T3)',
        shortLabel: '3P',
        modelGlbPath: 'assets/pedia/fuse-rt18.pedia.glb',
        terminalIds: ['L1', 'T1', 'L2', 'T2', 'L3', 'T3'],
        supportsExplosion: true,
        supportsActionPreview: true,
      },
      {
        id: '1P',
        label: '1P 单极控制回路 (1–2)',
        shortLabel: '1P',
        modelGlbPath: 'assets/pedia/fuse-rt18-1p.pedia.glb',
        terminalIds: ['1', '2'],
        supportsExplosion: true,
        supportsActionPreview: true,
        structureDesc:
          '实物由单极导轨绝缘底座（18 mm 模数）、上下 2 组铜质接线夹排、2 颗端子紧固螺钉及 1 支内置 CH10×38（RO15）gG 石英砂灭弧陶瓷熔芯装配构成，专用于控制回路单相保护，拔插熔芯时与带电铜排物理隔离。点击「爆炸拆解」「外壳透视」或「模拟动作」可直观观察单支陶瓷熔芯与底座腔体的嵌套配合。',
        explosionParts: [
          p(0, 'HOLDER_BASE', '绝缘壳体与导轨底座', [0, 0, -0.018]),
          p(1, 'CONTACT_CLAMPS', '铜质接线夹与导电排', [0, 0.004, 0.014]),
          p(2, 'TERMINAL_SCREWS', '上下端子紧固螺钉', [0, 0.006, 0.032]),
          p(3, 'CERAMIC_FUSE_LINK', '陶瓷熔芯 ×1', [0, 0.006, 0.078]),
        ],
      },
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'HOLDER_BASE', '绝缘壳体与导轨底座', [0, 0, -0.018]),
      p(1, 'CONTACT_CLAMPS', '铜质接线夹与导电排', [0, 0.004, 0.014]),
      p(2, 'TERMINAL_SCREWS', '上下端子紧固螺钉', [0, 0.006, 0.032]),
      p(3, 'CERAMIC_FUSE_LINK', '陶瓷熔芯 ×3', [0, 0.006, 0.078]),
    ],
    supportsActionPreview: true,
    actionLabel: '拔出 / 插入陶瓷熔芯',
    cabinetGlbPath: 'assets/cabinet/fuse-rt18.glb',
    pediaGlbPath: 'assets/pedia/fuse-rt18.pedia.glb',
  },
  {
    id: 'contactor-ac',
    family: 'low-voltage',
    name: '交流接触器（含辅助触头组）',
    gbSymbol: 'KM',
    typicalModel: 'CJX2-1810 / LC1D18',
    structureDesc:
      '由 E 型硅钢片静铁芯、短路环、AC220V 电磁线圈、反力弹簧、动铁芯衔铁架、三对主触头灭弧罩及常开/常闭辅助触头构成。',
    specsTable: [
      { label: '主触头额定电流 Ie', value: '18A（AC-3 380V / 7.5kW）' },
      { label: '线圈额定电压 Us', value: 'AC 220V 50Hz' },
      { label: '吸合 / 释放阈值', value: '85% Us 吸合 / 35% Us 释放' },
      { label: '机械动作时间', value: '15 ~ 20 ms' },
      { label: '辅助触点配置', value: '2NO (13-14,43-44) + 2NC (21-22,31-32)' },
    ],
    applicationScope:
      '广泛用于三相异步电动机频繁启停、自锁保持、正反转主回路换相、Y-△切换与能耗制动控制。',
    terminals: [
      t('1', '主触头 L1', 25),
      t('2', '主触头 T1', 25),
      t('3', '主触头 L2', 25),
      t('4', '主触头 T2', 25),
      t('5', '主触头 L3', 25),
      t('6', '主触头 T3', 25),
      t('13', '辅助常开 13', 10),
      t('14', '辅助常开 14', 10),
      t('21', '辅助常闭 21', 10),
      t('22', '辅助常闭 22', 10),
      t('31', '辅助常闭 31', 10),
      t('32', '辅助常闭 32', 10),
      t('43', '辅助常开 43', 10),
      t('44', '辅助常开 44', 10),
      t('A1', '电磁线圈 A1', 2),
      t('A2', '电磁线圈 A2', 2),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'STATIC_CORE', '底壳、E 型静铁芯与短路环', [0, 0, -0.05]),
      p(1, 'COIL_BOBBIN', '电磁励磁线圈与骨架', [0, 0, -0.01]),
      p(2, 'ARMATURE_BRIDGE', '动铁芯衔铁与触桥支架', [0, 0, 0.03]),
      p(3, 'ARC_HOOD', '上盖灭弧罩与辅助触头块', [0, 0, 0.08]),
    ],
    supportsActionPreview: true,
    actionLabel: '线圈得电衔铁吸合',
    cabinetGlbPath: 'assets/cabinet/contactor-ac.glb',
    pediaGlbPath: 'assets/pedia/contactor-ac.pedia.glb',
  },
  {
    id: 'relay-ka',
    family: 'low-voltage',
    name: '中间继电器及插座',
    gbSymbol: 'KA',
    typicalModel: '通用 2NO+2NC AC220V / DC24V',
    structureDesc:
      '采用防尘罩、微型电磁线圈、两组常开与两组常闭镀银触点簧片及导轨螺钉接线座，内置吸合状态指示灯。',
    specsTable: [
      { label: '线圈规格', value: 'DC 24V / AC 220V' },
      { label: '触点容量', value: '5A 250VAC / 30VDC' },
      { label: '触点形式', value: '2NO (13-14,43-44) + 2NC (21-22,31-32)' },
      { label: '电气寿命', value: '≥ 2 × 10⁵ 次' },
    ],
    applicationScope:
      '在控制回路中扩展触点数量、实现 24VDC PLC 输出到 220VAC 强电接触器线圈的电气隔离与逻辑中转。',
    terminals: [
      t('A1', '线圈正/火 A1', 1),
      t('A2', '线圈负/零 A2', 1),
      t('13', '常开触点 13', 5),
      t('14', '常开触点 14', 5),
      t('21', '常闭触点 21', 5),
      t('22', '常闭触点 22', 5),
      t('31', '常闭触点 31', 5),
      t('32', '常闭触点 32', 5),
      t('43', '常开触点 43', 5),
      t('44', '常开触点 44', 5),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'SOCKET_BASE', '导轨螺钉接线座', [0, 0, -0.04]),
      p(1, 'COIL_CORE', '微型磁路与线圈组件', [0, 0, 0]),
      p(2, 'LEAF_CONTACTS', '两常开与两常闭动静簧片', [0, 0.015, 0.03]),
      p(3, 'CLEAR_SHELL', '透明防尘外罩', [0, 0, 0.07]),
    ],
    supportsActionPreview: true,
    actionLabel: '触点切换与 LED 点亮',
    cabinetGlbPath: 'assets/cabinet/relay-ka.glb',
    pediaGlbPath: 'assets/pedia/relay-ka.pedia.glb',
  },
  {
    id: 'timer-kt',
    family: 'low-voltage',
    name: '数显通/断电延时时间继电器',
    gbSymbol: 'KT',
    typicalModel: 'JS14P / DH48S-S',
    structureDesc:
      '由微处理器晶振计时主板、刻度/拨码设定面板、PW 电源灯、UP 定时到达指示灯及输出电磁继电器触点组成。',
    specsTable: [
      { label: '工作电源', value: 'AC 220V 50Hz / DC 24V' },
      { label: '定时范围', value: '0.1s ~ 600s 可调' },
      { label: '工作模式', value: '通电延时 (ON) / 断电延时 (OFF)' },
      { label: '重复误差', value: '≤ ±0.3%' },
    ],
    applicationScope:
      '核心用于 Y-△ 降压启动自动延时切换、能耗制动定时断电、多台电机顺序启停等时间控制场合。',
    terminals: [
      t('A1', '电源端 A1', 1),
      t('A2', '电源端 A2', 1),
      t('13', '瞬时常开 13', 5),
      t('14', '瞬时常开 14', 5),
      t('21', '瞬时常闭 21', 5),
      t('22', '瞬时常闭 22', 5),
      t('55', '延时常闭 55', 5),
      t('56', '延时常闭 56', 5),
      t('67', '延时常开 67', 5),
      t('68', '延时常开 68', 5),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'BASE_SOCKET', '8 脚导轨底座', [0, 0, -0.04]),
      p(1, 'TIMER_PCB', '晶振计时主板与输出继电器', [0, 0, 0]),
      p(2, 'DIAL_FACE', '刻度设定旋钮与 UP/PW 面板', [0, 0, 0.05]),
    ],
    supportsActionPreview: true,
    actionLabel: '倒计时到达触点翻转',
    cabinetGlbPath: 'assets/cabinet/timer-kt.glb',
    pediaGlbPath: 'assets/pedia/timer-kt.pedia.glb',
  },
  {
    id: 'thermal-relay-fr',
    family: 'low-voltage',
    name: '热过载继电器',
    gbSymbol: 'FR',
    typicalModel: 'JR36-20 / LRD12',
    structureDesc:
      '内置三相主回路双金属片发热元件、断相差动导板、整定电流凸轮旋钮、手/自动复位切换键（H/A）、TEST 脱扣测试拨杆及 95-96/97-98 辅助触点。',
    specsTable: [
      { label: '电流整定范围', value: '4.0 ~ 6.0A 连续可调' },
      { label: '脱扣级别', value: 'IEC Class 10A 反时限' },
      { label: '缺相保护', value: '内置差动导板加速脱扣' },
      { label: '辅助触点', value: '1NC (95-96) + 1NO (97-98)' },
    ],
    applicationScope:
      '串接在交流接触器出线侧与电机定子之间，对电机长期过载、机械堵转及三相缺相运行实施热记忆反时限保护。',
    terminals: [
      t('1', '主热元件进 1', 20),
      t('2', '主热元件出 2', 20),
      t('3', '主热元件进 3', 20),
      t('4', '主热元件出 4', 20),
      t('5', '主热元件进 5', 20),
      t('6', '主热元件出 6', 20),
      t('95', '过载常闭 95', 5),
      t('96', '过载常闭 96', 5),
      t('97', '报警常开 97', 5),
      t('98', '报警常开 98', 5),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'HEATER_BASE', '三相热元件与接线底壳', [0, 0, -0.04]),
      p(1, 'BIMETAL_DIFF', '双金属片与缺相差动导板', [0, 0, 0]),
      p(2, 'TRIP_CONTACTS', '95-96/97-98 速动触点块', [0, 0.015, 0.03]),
      p(3, 'DIAL_COVER', '整定旋钮、TEST 杆与 RESET 罩', [0, 0, 0.07]),
    ],
    supportsActionPreview: true,
    actionLabel: '双金属片弯曲脱扣',
    cabinetGlbPath: 'assets/cabinet/thermal-relay-fr.glb',
    pediaGlbPath: 'assets/pedia/thermal-relay-fr.pedia.glb',
  },
  {
    id: 'push-button-sb',
    family: 'low-voltage',
    name: '控制按钮组（急停 / 常开 / 常闭 / 复合）',
    gbSymbol: 'SB',
    typicalModel: 'LA38-11 / XB2-BA',
    structureDesc:
      '包含 Φ22mm 面板开孔固定环、红/绿/蘑菇头按帽、复位弹簧及可叠装式 1NO (3-4) + 1NC (1-2) 复合触点模块。',
    specsTable: [
      { label: '额定绝缘电压', value: 'AC 660V' },
      { label: '约定发热电流 Ith', value: '10A' },
      { label: '触点组合', value: '1NC (1-2) + 1NO (3-4) 复合先断后合' },
      { label: '安装孔径', value: 'Φ22 mm' },
    ],
    applicationScope:
      '安装于配电柜门板或操作盒，用于电机手动启动（绿 NO）、停机/急停（红 NC）及正反转按钮机械互锁（复合按钮）。',
    terminals: [
      t('1', '常闭进 1', 10),
      t('2', '常闭出 2', 10),
      t('3', '常开进 3', 10),
      t('4', '常开出 4', 10),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'CONTACT_BLOCK', '1NO+1NC 双层触点座', [0, 0, -0.04]),
      p(1, 'SPRING_PLUNGER', '复位弹簧与推杆支架', [0, 0, 0]),
      p(2, 'BUTTON_CAP', '面板锁环与按帽', [0, 0, 0.05]),
    ],
    supportsActionPreview: true,
    actionLabel: '按下先断常闭后合常开',
    cabinetGlbPath: 'assets/cabinet/push-button-sb.glb',
    pediaGlbPath: 'assets/pedia/push-button-sb.pedia.glb',
  },
  {
    id: 'selector-switch-sa',
    family: 'low-voltage',
    name: '旋钮选择开关',
    gbSymbol: 'SA',
    typicalModel: 'LA38-11X/2（二档/三档自锁）',
    structureDesc:
      '由长柄/短柄操作旋钮、凸轮棘轮定位器与常开/常闭触点模块组成，旋转至对应档位后保持机械自锁。',
    specsTable: [
      { label: '档位形式', value: '二档保持 / 三档中位回零' },
      { label: '额定电流 Ith', value: '10A（AC 380V）' },
      { label: '触点配置', value: '1NO + 1NC' },
      { label: '防护等级', value: 'IP65（柜门正面）' },
      { label: '结构形态', value: '一体式密封结构（支持三轴剖切检视）' },
    ],
    applicationScope:
      '用于控制柜「手动 / 自动」工况切换、本地 / 远程控制权选择及照明/风机常闭保持控制。',
    terminals: [
      t('1', '常闭端 1', 10),
      t('2', '常闭端 2', 10),
      t('3', '常开端 3', 10),
      t('4', '常开端 4', 10),
    ],
    supportsExplosion: false,
    explosionParts: [],
    supportsActionPreview: true,
    actionLabel: '档位旋转切换',
    cabinetGlbPath: 'assets/cabinet/selector-switch-sa.glb',
    pediaGlbPath: 'assets/pedia/selector-switch-sa.pedia.glb',
  },
  {
    id: 'limit-switch-sq',
    family: 'low-voltage',
    name: '滚轮行程限位开关',
    gbSymbol: 'SQ',
    typicalModel: 'ME-8108 / LX19-111',
    structureDesc:
      '采用压铸铝防尘壳体、可调长度金属摆杆与耐磨滚轮、内部速动微动开关芯及电缆防水格兰头。',
    specsTable: [
      { label: '触点容量', value: '5A 250VAC / 0.4A 115VDC' },
      { label: '触点形式', value: '1NO + 1NC 速动微动开关' },
      { label: '动作行程', value: '摆杆偏转 20° 动作' },
      { label: '防护等级', value: 'IP66' },
    ],
    applicationScope:
      '安装于运料小车、行车、平面磨床及升降机械手轨道端点，实现机械到位检测与终端超程硬限位保护。',
    terminals: [
      t('1', '常闭 1', 5),
      t('2', '常闭 2', 5),
      t('3', '常开 3', 5),
      t('4', '常开 4', 5),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'CAST_HOUSING', '铝合金密封底壳', [0, 0, -0.03]),
      p(1, 'SNAP_SWITCH', '内部速动微动开关芯', [0, 0, 0.01]),
      p(2, 'ROLLER_ARM', '可调滚轮摆臂组件', [0, 0.035, 0.04]),
    ],
    supportsActionPreview: true,
    actionLabel: '撞块拨动摆臂触发',
    cabinetGlbPath: 'assets/cabinet/limit-switch-sq.glb',
    pediaGlbPath: 'assets/pedia/limit-switch-sq.pedia.glb',
  },
  {
    id: 'psu-24v',
    family: 'low-voltage',
    name: '导轨开关电源（220VAC / 24VDC）',
    gbSymbol: 'VC',
    typicalModel: 'MDR-60-24 / NDR-120-24',
    structureDesc:
      '由网孔散热金属外壳、EMI 滤波整流输入级、高频开关变压器、稳压微调电位器（+V ADJ）、DC OK 指示灯与防误触螺钉端子组成。',
    specsTable: [
      { label: '输入电压', value: 'AC 100~240V 50/60Hz' },
      { label: '输出规格', value: 'DC 24V / 5.0A（120W）' },
      { label: '纹波与噪声', value: '≤ 120 mVp-p' },
      { label: '保护机制', value: '短路 / 过载 / 过压自动恢复' },
    ],
    applicationScope:
      '为柜内 PLC 扩展模块、传感器供电母排、24V 中间继电器线圈、电磁阀及 7 寸触摸屏提供稳定直流电源。',
    terminals: [
      t('L', '交流火线 L', 5),
      t('N', '交流零线 N', 5),
      t('DC_POS', '直流输出 +24V', 10),
      t('DC_NEG', '直流公共 0V', 10),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'BACK_CLIP', '金属背壳与 DIN35 滑扣', [0, 0, -0.04]),
      p(1, 'SMPS_PCB', '高频开关电源主板与变压器', [0, 0, 0]),
      p(2, 'VENT_SHROUD', '网孔散热罩与微调面板', [0, 0, 0.05]),
    ],
    supportsActionPreview: true,
    actionLabel: '上电 DC OK 指示预览',
    cabinetGlbPath: 'assets/cabinet/psu-24v.glb',
    pediaGlbPath: 'assets/pedia/psu-24v.pedia.glb',
  },
  {
    id: 'transformer-tc',
    family: 'low-voltage',
    name: '单相控制变压器',
    gbSymbol: 'TC',
    typicalModel: 'BK-100VA（380V / 36V·24V）',
    structureDesc:
      '由冷轧硅钢片叠装铁芯、浸漆绝缘初级/次级铜线绕组、安装底脚与顶部防触电安全接线排组成，实现初/次级电气隔离。',
    specsTable: [
      { label: '额定容量', value: '100 VA' },
      { label: '初级额定电压', value: 'AC 380V / 220V 50Hz' },
      { label: '次级抽头电压', value: 'AC 36V / 24V / 6.3V' },
      { label: '绝缘耐压', value: '2500V / 1 min 电气隔离' },
    ],
    applicationScope:
      '用于三相异步电动机能耗制动低压交流降压供电、机床安全照明（24V/36V）及强弱电隔离控制回路。',
    terminals: [
      t('P1', '初级端 P1 (380V)', 5),
      t('P2', '初级端 P2 (0V)', 5),
      t('S1', '次级端 S1 (36V)', 10),
      t('S2', '次级端 S2 (0V)', 10),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'MOUNT_BRACKET', '金属安装底脚', [0, -0.04, 0]),
      p(1, 'LAMINATED_CORE', 'E/I 硅钢片铁芯叠片', [0, 0, 0]),
      p(2, 'COPPER_WINDINGS', '初/次级隔离漆包绕组', [0, 0, 0.045]),
      p(3, 'TERM_STRIP', '顶部安全接线端子排', [0, 0.045, 0]),
    ],
    supportsActionPreview: false,
    cabinetGlbPath: 'assets/cabinet/transformer-tc.glb',
    pediaGlbPath: 'assets/pedia/transformer-tc.pedia.glb',
  },
  {
    id: 'terminal-block-xt',
    family: 'low-voltage',
    name: '导轨组合接线端子排',
    gbSymbol: 'XT',
    typicalModel: 'UK-2.5B（灰色 / 蓝 / 黄绿地）',
    structureDesc:
      '一体式尼龙 PA66 阻燃绝缘壳体内嵌黄铜导电框与压线螺钉，配套端板与固定件卡装于 DIN35 导轨，用于柜内外过渡分线。',
    specsTable: [
      { label: '额定电压 / 电流', value: '800V / 24A' },
      { label: '适配线径', value: '0.2 ~ 2.5 mm²（单孔 ≤ 2 线）' },
      { label: '单体厚度', value: '6.2 mm' },
      { label: '结构形态', value: '一体式结构元件' },
    ],
    applicationScope:
      '作为控制柜内部线路与柜外按钮箱/电机/传感器电缆的规范分界过渡点，解决单端子超过 2 根导线压接难题。',
    terminals: [t('1', '进线侧 1', 24), t('2', '出线侧 2', 24)],
    supportsExplosion: false,
    explosionParts: [],
    supportsActionPreview: false,
    cabinetGlbPath: 'assets/cabinet/terminal-block-xt.glb',
    pediaGlbPath: 'assets/pedia/terminal-block-xt.pedia.glb',
  },

  /* ======================================================================== */
  /* 2. 传感器类（10 种）                                                     */
  /* ======================================================================== */
  {
    id: 'sensor-inductive',
    family: 'sensors',
    name: '电感式接近开关',
    gbSymbol: 'SQ',
    typicalModel: 'LJ12A3-4-Z/BX（M12 NPN-NO）',
    structureDesc:
      '由 M12 镀镍铜螺纹筒体、前端铁氧体高频振荡线圈、检波整形电路板、晶体管开关输出级与尾部动作 LED 环组成。',
    specsTable: [
      { label: '供电电压', value: 'DC 10 ~ 30V（标准 24V）' },
      { label: '检测距离与对象', value: '4 mm（仅检测金属导体）' },
      { label: '输出极性', value: '三线制 NPN / PNP 常开' },
      { label: '响应频率', value: '500 Hz' },
    ],
    applicationScope:
      '非接触式检测金属工件到位、齿轮测速计数与气动滑台金属挡片限位。',
    terminals: [
      t('BN', '棕线 +24V', 1),
      t('BU', '蓝线 0V', 1),
      t('BK', '黑线 OUT 信号', 1),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'THREAD_SHELL', 'M12 镀镍铜螺纹外壳与螺母', [0, 0, -0.03]),
      p(1, 'FERRITE_COIL', '前端高频振荡铁氧体磁芯', [0, 0, 0.04]),
      p(2, 'SIGNAL_PCB', '检波放大与输出 LED 电路板', [0, 0, 0]),
    ],
    supportsActionPreview: true,
    actionLabel: '金属靠近 LED 触发',
    cabinetGlbPath: 'assets/cabinet/sensor-inductive.glb',
    pediaGlbPath: 'assets/pedia/sensor-inductive.pedia.glb',
  },
  {
    id: 'sensor-capacitive',
    family: 'sensors',
    name: '电容式接近开关',
    gbSymbol: 'SQ',
    typicalModel: 'CT1-00-2H（M30 螺纹圆柱型 · M12 快插）',
    structureDesc:
      'M30 螺纹圆柱形 PBT 绝缘壳体配双六角锁紧螺母与尾部 M12 四芯快插接头，前端电容感应面利用介电常数变化稳定响应金属、塑料、玻璃、液体及粉体目标。',
    specsTable: [
      { label: '外形规格', value: 'M30×1.5 圆柱螺纹 · M12 四芯快插' },
      { label: '供电电压', value: 'DC 10 ~ 30V' },
      { label: '检测距离', value: '2 ~ 25 mm 可调' },
      { label: '检测对象', value: '金属 / 非金属 / 隔瓶液位' },
      { label: '结构形态', value: '一体式 IP67 灌封壳体与外置锁紧螺母（支持三轴剖切检视）' },
    ],
    applicationScope:
      '适用于纸箱装箱计数、塑料料仓料位检测及透明容器外壁非接触液位感知。',
    terminals: [
      t('BN', '棕线 +24V', 1),
      t('BU', '蓝线 0V', 1),
      t('BK', '黑线 OUT 信号', 1),
    ],
    supportsExplosion: false,
    explosionParts: [],
    supportsActionPreview: true,
    actionLabel: '非金属触发响应',
    cabinetGlbPath: 'assets/cabinet/sensor-capacitive.glb',
    pediaGlbPath: 'assets/pedia/sensor-capacitive.pedia.glb',
  },
  {
    id: 'sensor-photo-diffuse',
    family: 'sensors',
    name: '漫反射光电传感器',
    gbSymbol: 'SQ',
    typicalModel: 'E3Z-D61（检测距离 100mm）',
    structureDesc:
      '紧凑方形工程塑料壳体内集成红外发射 LED、光学聚光透镜、光电接收管及 L-ON/D-ON 切换开关。',
    specsTable: [
      { label: '供电电压', value: 'DC 12 ~ 24V' },
      { label: '检出距离', value: '5 ~ 100 mm（白纸基准）' },
      { label: '响应时间', value: '≤ 1 ms' },
      { label: '防护等级', value: 'IP67' },
      { label: '结构形态', value: '一体式 IP67 灌封壳体（支持三轴剖切检视）' },
    ],
    applicationScope:
      '安装于装配流水线和分拣皮带单侧，无需反光板即可检测工件或托盘经过。',
    terminals: [
      t('BN', '棕线 +24V', 1),
      t('BU', '蓝线 0V', 1),
      t('BK', '黑线 OUT', 1),
    ],
    supportsExplosion: false,
    explosionParts: [],
    supportsActionPreview: true,
    actionLabel: '光束反射触发演示',
    cabinetGlbPath: 'assets/cabinet/sensor-photo-diffuse.glb',
    pediaGlbPath: 'assets/pedia/sensor-photo-diffuse.pedia.glb',
  },
  {
    id: 'sensor-photo-thru',
    family: 'sensors',
    name: '对射式光电传感器',
    gbSymbol: 'SQ',
    typicalModel: 'E3Z-T61（发射+接收对管）',
    structureDesc:
      '由独立发射端与接收端成对组成，光线直射跨越通道，抗工件颜色反光率干扰能力最强。',
    specsTable: [
      { label: '供电电压', value: 'DC 12 ~ 24V' },
      { label: '对射距离', value: '0 ~ 15 m' },
      { label: '最小检测物', value: 'Φ12 mm 不透明物体' },
      { label: '响应时间', value: '≤ 1 ms' },
    ],
    applicationScope:
      '广泛用于高速传送带计数、邮件分拣格口过包检测及电梯门防夹安全光幕。',
    terminals: [
      t('TX_V', '发射端 +24V', 1),
      t('TX_G', '发射端 0V', 1),
      t('RX_V', '接收端 +24V', 1),
      t('RX_G', '接收端 0V', 1),
      t('RX_OUT', '接收端 OUT', 1),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'EMITTER_UNIT', '独立红外发射器', [-0.04, 0, 0]),
      p(1, 'OPTIC_CORE', '调制脉冲收发光学芯', [0, 0.03, 0]),
      p(2, 'RECEIVER_UNIT', '独立光电接收器', [0.04, 0, 0]),
    ],
    supportsActionPreview: true,
    actionLabel: '遮断光束输出翻转',
    cabinetGlbPath: 'assets/cabinet/sensor-photo-thru.glb',
    pediaGlbPath: 'assets/pedia/sensor-photo-thru.pedia.glb',
  },
  {
    id: 'sensor-photo-retro',
    family: 'sensors',
    name: '镜面反射光电传感器',
    gbSymbol: 'SQ',
    typicalModel: 'E3Z-R61（带偏振反光板）',
    structureDesc:
      '采用内置偏振滤光片收发一体头配合角锥棱镜反光板，可可靠区分高反光金属表面与反光板回光。',
    specsTable: [
      { label: '供电电压', value: 'DC 12 ~ 24V' },
      { label: '检测距离', value: '0.1 ~ 4 m（配 E39-R1S 反光板）' },
      { label: '抗镜面误判', value: 'MSR 偏振滤光技术' },
      { label: '输出方式', value: 'NPN / PNP 可选' },
    ],
    applicationScope:
      '仅需单侧布线即可实现中长距离传送带通道过物与金属瓶罐检测。',
    terminals: [
      t('BN', '棕线 +24V', 1),
      t('BU', '蓝线 0V', 1),
      t('BK', '黑线 OUT', 1),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'SENSOR_HEAD', '偏振收发一体传感器', [-0.035, 0, 0]),
      p(1, 'POLAR_FILTER', '偏振光学滤镜组', [0, 0.025, 0.02]),
      p(2, 'REFLECTOR', '角锥棱镜反光板', [0.04, 0, 0]),
    ],
    supportsActionPreview: true,
    actionLabel: '反射光路遮断演示',
    cabinetGlbPath: 'assets/cabinet/sensor-photo-retro.glb',
    pediaGlbPath: 'assets/pedia/sensor-photo-retro.pedia.glb',
  },
  {
    id: 'sensor-reed-magnetic',
    family: 'sensors',
    name: '气缸磁性舌簧开关',
    gbSymbol: 'SQ',
    typicalModel: 'CS1-F / D-A93',
    structureDesc:
      '微型树脂封装体卡装于铝制气缸沟槽内，内部密封玻璃管舌簧触点在气缸内置磁环靠近时吸合并点亮红灯。',
    specsTable: [
      { label: '工作电压', value: 'DC/AC 5 ~ 240V（典型 24VDC）' },
      { label: '最大开关电流', value: '100 mA' },
      { label: '安装方式', value: '气缸 C 型槽 / 抱箍安装' },
      { label: '响应时间', value: '≤ 1.2 ms' },
    ],
    applicationScope:
      '配套双作用标准气缸使用，向 PLC 实时反馈气缸缩回原位与伸出到位两端的行程信号。',
    terminals: [
      t('BN', '棕线信号/电源', 0.5),
      t('BU', '蓝线公共端', 0.5),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'RAIL_CLAMP', '气缸沟槽定位卡座', [0, -0.02, 0]),
      p(1, 'REED_TUBE', '玻璃密封磁簧管与串联 LED', [0, 0, 0]),
      p(2, 'EPOXY_BODY', '树脂封装外壳', [0, 0.025, 0]),
    ],
    supportsActionPreview: true,
    actionLabel: '磁环滑过触点闭合',
    cabinetGlbPath: 'assets/cabinet/sensor-reed-magnetic.glb',
    pediaGlbPath: 'assets/pedia/sensor-reed-magnetic.pedia.glb',
  },
  {
    id: 'sensor-level',
    family: 'sensors',
    name: '导杆浮球式液位开关',
    gbSymbol: 'SL',
    typicalModel: 'FLS-VL-400 / UQK 顶装立式 316L 浮球开关',
    structureDesc:
      '由顶装六角过程螺纹、316L 不锈钢中心导杆（内置密封磁簧开关）、下限位挡圈卡环、可沿导杆自由升降的 316L 磁性浮球与耐油引出导线组成。',
    specsTable: [
      { label: '安装方式', value: '容器顶装立式（1/2" NPT 外螺纹）' },
      { label: '接液材质', value: '316L 不锈钢浮球与中心导杆' },
      { label: '输出触点', value: 'SPST 磁簧开关（倒装浮球可切换 NO/NC）' },
      { label: '工作电压', value: 'DC 24V / AC 220V（配 PLC 数字量输入）' },
    ],
    applicationScope:
      '应用于水塔水位上下限联动控制、多液体混合罐 S1~S3 液位分档及水泵防干抽保护。',
    terminals: [
      t('V_POS', '公共引线 COM (+24V)', 0.5),
      t('AI_OUT', '开关输出引线 OUT', 0.5),
      t('COM', '屏蔽 / 接地端 PE', 0.5),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'BOTTOM_STOP', '下限位卡环与挡圈', [0, -0.042, 0]),
      p(1, 'FLOAT_BOB', '316L 不锈钢磁性浮球', [0, -0.008, 0.035]),
      p(2, 'STEM_LEADS', '中心导杆、安装六角螺母与干簧引线', [0, 0.042, 0]),
    ],
    supportsActionPreview: true,
    actionLabel: '浮球随液面升降',
    cabinetGlbPath: 'assets/cabinet/sensor-level.glb',
    pediaGlbPath: 'assets/pedia/sensor-level.pedia.glb',
  },
  {
    id: 'sensor-pt100',
    family: 'sensors',
    name: 'PT100 工业铂热电阻探头',
    gbSymbol: 'BT',
    typicalModel: 'RTD1-50N-100-H（316L 不锈钢 · M12 快插）',
    structureDesc:
      '由 Ø6mm 316L 不锈钢一体焊接感温护套（100mm 插入深度）、1/2" NPT 六角过程安装螺纹及尾部四芯 M12 工业快插接头组成，内部密封 A 级 Pt100 铂电阻元件（0℃ 时 100.0Ω）。',
    specsTable: [
      { label: '分度号与精度', value: 'Pt100 Class A（0℃ = 100.0Ω）' },
      { label: '测温量程', value: '-50 ~ +200 ℃（接 PLC RTD/变送器）' },
      { label: '过程接口', value: '1/2" NPT 六角螺纹 · Ø6×100mm 316L 护套' },
      { label: '电气接口', value: 'M12 四芯工业快插（三线/四线制抗线阻误差）' },
      { label: '结构形态', value: '一体式不锈钢焊接密封封装（支持三轴剖切检视）' },
    ],
    applicationScope:
      '安装于反应釜夹套与工业温控管路，向 PLC 模拟量/热电阻模块反馈实时温度构成 PID 恒温闭环。',
    terminals: [
      t('V_POS', '激励/信号端 A（红）', 0.5),
      t('I_OUT', '补偿/信号端 B/b（白）', 0.5),
    ],
    supportsExplosion: false,
    explosionParts: [],
    supportsActionPreview: false,
    cabinetGlbPath: 'assets/cabinet/sensor-pt100.glb',
    pediaGlbPath: 'assets/pedia/sensor-pt100.pedia.glb',
  },
  {
    id: 'sensor-pressure',
    family: 'sensors',
    name: '扩散硅压力变送器',
    gbSymbol: 'BP',
    typicalModel: 'MBS3000（0~1.0 MPa）',
    structureDesc:
      '采用 M20×1.5 不锈钢过程接口、充油隔离扩散硅压阻芯片、温补放大电路与赫斯曼防水插件构成。',
    specsTable: [
      { label: '量程范围', value: '0 ~ 1.0 MPa 表压' },
      { label: '供电电压', value: 'DC 24V' },
      { label: '标准输出', value: '4 ~ 20 mA / 0 ~ 10V' },
      { label: '综合精度', value: '±0.25% FS' },
      { label: '结构形态', value: '一体式不锈钢焊接芯体（支持三轴剖切检视）' },
    ],
    applicationScope:
      '安装于恒压供水母管与反应釜顶盖，实时采集管道水压/釜内气压驱动 PLC PID 变频调速及超压联锁。',
    terminals: [
      t('V_POS', '电源正 +24V', 0.5),
      t('OUT', '压力模拟输出', 0.5),
      t('GND', '参考地 0V', 0.5),
    ],
    supportsExplosion: false,
    explosionParts: [],
    supportsActionPreview: false,
    cabinetGlbPath: 'assets/cabinet/sensor-pressure.glb',
    pediaGlbPath: 'assets/pedia/sensor-pressure.pedia.glb',
  },
  {
    id: 'sensor-encoder',
    family: 'sensors',
    name: '增量式旋转编码器',
    gbSymbol: 'ENC',
    typicalModel: 'E6B2-CWZ6C 1000P/R',
    structureDesc:
      '由精密不锈钢转轴、高分辨率光栅码盘、红外光电读数头与 A/B 正交及 Z 零位脉冲整形输出电路构成。',
    specsTable: [
      { label: '分辨率', value: '1000 P/R（四倍频 4000 脉冲/圈）' },
      { label: '输出相序', value: 'A 相、B 相（90° 正交）、Z 相零位' },
      { label: '供电电压', value: 'DC 5 ~ 24V' },
      { label: '最高响应频率', value: '100 kHz' },
    ],
    applicationScope:
      '通过弹性联轴器同轴安装于传送带主轴或电梯曳引机，向 PLC 高速计数器反馈位移长度与正反转转速。',
    terminals: [
      t('VCC', '电源 +24V', 0.5),
      t('GND', '地线 0V', 0.5),
      t('PHA', 'A 相脉冲', 0.5),
      t('PHB', 'B 相脉冲', 0.5),
      t('PHZ', 'Z 相零位', 0.5),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'SHAFT_FLANGE', '精密轴承法兰与输入转轴', [0, 0, -0.04]),
      p(1, 'CODE_WHEEL', '玻璃光栅码盘与读数头', [0, 0, 0]),
      p(2, 'ALUM_CAP', '铝合金后盖与屏蔽出线', [0, 0, 0.045]),
    ],
    supportsActionPreview: true,
    actionLabel: '转轴旋转输出正交脉冲',
    cabinetGlbPath: 'assets/cabinet/sensor-encoder.glb',
    pediaGlbPath: 'assets/pedia/sensor-encoder.pedia.glb',
  },

  /* ======================================================================== */
  /* 3. 仪器仪表与控制器类（8 种）                                            */
  /* ======================================================================== */
  {
    id: 'meter-dmm',
    family: 'instruments',
    name: '数字万用表',
    gbSymbol: 'DMM',
    typicalModel: 'UT61E+ 真有效值',
    structureDesc:
      '由高对比度背光液晶屏、档位旋转波段开关、内部陶瓷保险丝与精密分压采样主板及红/黑绝缘表笔插孔构成。',
    specsTable: [
      { label: '交流/直流电压', value: '0 ~ 1000V 真有效值 (True RMS)' },
      { label: '电阻 / 通断档', value: '0 ~ 20MΩ（< 50Ω 蜂鸣报警）' },
      { label: '安全等级', value: 'CAT III 1000V / 电阻档带电拦截' },
      { label: '显示位数', value: '22,000 字液晶显示' },
    ],
    applicationScope:
      '电工装调与排故核心仪表，用于带电电压分段法定位断路/虚接故障点以及断电电阻通断查线。',
    terminals: [
      t('V_OHM', '红表笔 V/Ω 孔', 1),
      t('COM', '黑表笔 COM 公共孔', 1),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'REAR_HOLSTER', '防摔硅胶护套与后盖电池仓', [0, 0, -0.04]),
      p(1, 'ADC_PCB', '真有效值采样板与双陶瓷保险丝', [0, 0, 0]),
      p(2, 'FRONT_LCD', '液晶面板与旋转波段拨盘', [0, 0, 0.05]),
    ],
    supportsActionPreview: true,
    actionLabel: '旋转波段切换档位',
    cabinetGlbPath: 'assets/cabinet/meter-dmm.glb',
    pediaGlbPath: 'assets/pedia/meter-dmm.pedia.glb',
  },
  {
    id: 'meter-clamp',
    family: 'instruments',
    name: '数字钳形电流表',
    gbSymbol: 'CLAMP',
    typicalModel: 'UT210E 交直流钳表',
    structureDesc:
      '前端配置可按压张合的霍尔/互感硅钢片钳口，免断线套入单根相线即可读取交直流有效电流。',
    specsTable: [
      { label: '电流量程', value: 'AC/DC 0 ~ 100A' },
      { label: '钳口开口尺寸', value: '17 mm' },
      { label: '测量方式', value: '非接触套入单根导线' },
      { label: '分辨率', value: '0.01 A' },
    ],
    applicationScope:
      '用于在线检测三相异步电动机启动冲击电流、三相电流平衡度、缺相堵转大电流及直流能耗制动电流。',
    terminals: [t('JAW', '电磁感应钳口', 100)],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'BODY_SHELL', '手持绝缘壳体与扳机', [0, -0.02, -0.03]),
      p(1, 'HALL_JAW', '闭合铁芯钳口与霍尔探头', [0, 0.04, 0]),
      p(2, 'LCD_BOARD', '测量主板与液晶显示窗', [0, 0, 0.04]),
    ],
    supportsActionPreview: true,
    actionLabel: '扳机张合钳口',
    cabinetGlbPath: 'assets/cabinet/meter-clamp.glb',
    pediaGlbPath: 'assets/pedia/meter-clamp.pedia.glb',
  },
  {
    id: 'meter-tachometer',
    family: 'instruments',
    name: '工业数字转速表',
    gbSymbol: 'TACH',
    typicalModel: 'Kübler Codix 542 工业电子转速表（1/8 DIN）',
    structureDesc:
      '基于德国 Kübler Codix 542 工业数字转速表原厂结构：前部为 6 位高亮 LED 数码管显示窗与参数设定按键，中部为 96×48 mm 标准 1/8 DIN 盘装表壳、面板卡箍与高频测周计数模块，后部为可插拔螺钉接线端子（支持光电/接近/编码器脉冲输入）。',
    specsTable: [
      { label: '显示范围', value: '6 位 LED（0.001 ~ 999,999 RPM / Hz）' },
      { label: '脉冲频率上限', value: '最高 60 kHz（NPN / PNP 脉冲输入）' },
      { label: '测量精度', value: '< 0.1%（自动测周算法，0.05 s 响应）' },
      { label: '安装规格', value: '96 × 48 mm（1/8 DIN 柜门嵌入式）' },
    ],
    applicationScope:
      '接入光电反光传感器、霍尔探头或旋转编码器脉冲信号，实时监测三相异步电动机额定转速、变频多段速阶梯转速及能耗制动减速过程。',
    terminals: [t('LASER', '光电/编码器脉冲输入', 0.1)],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'REAR_TERMINAL', '后置脉冲输入接线端子与锁紧螺钉', [0, 0, -0.055]),
      p(1, 'COUNT_HOUSING', '1/8 DIN 表体、安装卡箍与测周计数单元', [0, 0, 0]),
      p(2, 'FRONT_DISPLAY', '6 位 LED 转速显示窗与面板设定按键', [0, 0, 0.055]),
    ],
    supportsActionPreview: true,
    actionLabel: '测速脉冲计数与 LED 显示预览',
    cabinetGlbPath: 'assets/cabinet/meter-tachometer.glb',
    pediaGlbPath: 'assets/pedia/meter-tachometer.pedia.glb',
  },
  {
    id: 'meter-power-3p',
    family: 'instruments',
    name: '三相智能电量表',
    gbSymbol: 'PQM',
    typicalModel: 'PD194Z-9S4（柜门嵌入式）',
    structureDesc:
      '96×96mm 柜门嵌入式仪表，三排高亮数码管同步显示三相线电压、相电流、有功功率与功率因数，带 RS485 Modbus 接口。',
    specsTable: [
      { label: '电压输入', value: '三相三线 / 三相四线 AC 380V' },
      { label: '电流输入', value: '互感器二次 5A / 直接接入' },
      { label: '测量精度', value: '0.5 级' },
      { label: '通讯接口', value: 'RS485 Modbus-RTU' },
    ],
    applicationScope:
      '嵌入配电柜门板，实时监控进线三相电压是否缺相、主负载总电流及配电柜电能参数。',
    terminals: [
      t('UA', '电压输入 UA', 2),
      t('UB', '电压输入 UB', 2),
      t('UC', '电压输入 UC', 2),
      t('UN', '电压公共 UN', 2),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'REAR_TERMS', '后置采样端子与 RS485 接口', [0, 0, -0.04]),
      p(1, 'METERING_PCB', '电量计量芯片主板', [0, 0, 0]),
      p(2, 'PANEL_BEZEL', '三排 LED 数码显示面板', [0, 0, 0.045]),
    ],
    supportsActionPreview: false,
    cabinetGlbPath: 'assets/cabinet/meter-power-3p.glb',
    pediaGlbPath: 'assets/pedia/meter-power-3p.pedia.glb',
  },
  {
    id: 'vfd-general',
    family: 'instruments',
    name: '通用工业变频器（含可拆卸 PU 面板）',
    gbSymbol: 'UF',
    typicalModel: 'Lenze SMV G1 / 通用 2.2kW 矢量变频器',
    structureDesc:
      '基于 Lenze SMVector (SMV) 矢量变频器三维原厂结构：包含后置压铸铝散热器与导轨安装背板、工业防护主壳体与功率腔外壳、下置强弱电端子护盖与进出线仓，以及前部可拆卸操作面板与 LED 状态显示窗。',
    specsTable: [
      { label: '电源与输出', value: '三相 380V 输入 / 0~120Hz 变频输出' },
      { label: '适配电机功率', value: '2.2 kW' },
      { label: '关键可调参数', value: 'P1/P2 上下限、P4~P6 多段速、P7/P8 加减速、P79 模式' },
      { label: '控制端子', value: 'STF / STR / RH / RM / RL / SD / 0-10V' },
    ],
    applicationScope:
      '用于三相异步电动机无级平滑调速、软启动、多段速控制及配合触摸屏与 PLC 实现恒压供水 PID 闭环。',
    terminals: [
      t('R', '进线 R/L1', 16),
      t('S', '进线 S/L2', 16),
      t('T', '进线 T/L3', 16),
      t('U', '出线 U', 16),
      t('V', '出线 V', 16),
      t('W', '出线 W', 16),
      t('STF', '正转命令 STF', 1),
      t('STR', '反转命令 STR', 1),
      t('RH', '高速 RH', 1),
      t('RM', '中速 RM', 1),
      t('RL', '低速 RL', 1),
      t('SD', '公共端 SD', 1),
      t('AI_10V', '0-10V 模拟给定', 1),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'HEATSINK_CHASSIS', '压铸铝散热器与安装背板', [0, 0, -0.06]),
      p(1, 'DRIVE_HOUSING', '变频器主壳体与功率腔外壳', [0, 0, -0.01]),
      p(2, 'TERMINAL_BAY', '下置端子护盖与强弱电进出线仓', [0, -0.02, 0.045]),
      p(3, 'PU_KEYPAD', '前部可拆卸操作面板与 LED 显示窗', [0, 0.015, 0.095]),
    ],
    supportsActionPreview: true,
    actionLabel: '拆卸 PU 面板并预览频率爬坡',
    cabinetGlbPath: 'assets/cabinet/vfd-general.glb',
    pediaGlbPath: 'assets/pedia/vfd-general.pedia.glb',
  },
  {
    id: 'plc-s7-1214c',
    family: 'instruments',
    name: '西门子 S7-1214C PLC 主机',
    gbSymbol: 'PLC',
    typicalModel: 'CPU 1214C DC/DC/RLY',
    structureDesc:
      '模块化导轨紧凑型控制器，配备 PROFINET 以太网口、RUN/STOP/ERROR 三色状态灯、可掀开式上下端子翻盖及右侧信号模块总线接口。',
    specsTable: [
      { label: '板载 I/O 点数', value: '14 DI / 10 DO / 2 AI（0~10V）' },
      { label: '编址体系', value: '字节.位十进制（I0.0~I0.7、Q0.0、MW、DB）' },
      { label: '通讯协议', value: 'PROFINET / S7 ISO-on-TCP (Port 102)' },
      { label: '模拟量满量程', value: '0 ~ 27648' },
    ],
    applicationScope:
      '对接西门子博途 TIA Portal / PLCSIM 或局域网真机，承担 20 项经典自动化产线与过程控制核心逻辑运算。',
    terminals: [
      t('L_PLUS', '电源 L+ (24V)', 5),
      t('M', '电源 M (0V)', 5),
      t('I0_0', '数字输入 I0.0', 0.5),
      t('I0_1', '数字输入 I0.1', 0.5),
      t('Q0_0', '数字输出 Q0.0', 2),
      t('Q0_1', '数字输出 Q0.1', 2),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'BACKPLANE_CASE', '后壳导轨卡座与背板总线', [0, 0, -0.04]),
      p(1, 'CPU_PCB', 'ARM 工业处理器与隔离 I/O 主板', [0, 0, 0]),
      p(2, 'FRONT_DOORS', '上下端子翻盖与 RUN/STOP 指示面', [0, 0, 0.055]),
    ],
    supportsActionPreview: true,
    actionLabel: '掀开端子翻盖与 RUN 状态切换',
    cabinetGlbPath: 'assets/cabinet/plc-s7-1214c.glb',
    pediaGlbPath: 'assets/pedia/plc-s7-1214c.pedia.glb',
  },
  {
    id: 'plc-fx3u',
    family: 'instruments',
    name: '三菱 FX3U / FX5U PLC 主机',
    gbSymbol: 'PLC',
    typicalModel: 'FX3U-32MR / FX5U-32MT',
    structureDesc:
      '经典一体式小型 PLC，上排为 X000~X017 八进制输入端子排与 LED 阵列，下排为 Y000~Y017 继电器/晶体管输出排，左侧带 RUN/STOP 拨动开关与通讯口。',
    specsTable: [
      { label: '板载 I/O 点数', value: '16 DI (X) / 16 DO (Y)' },
      { label: '编址体系', value: 'X/Y 纯八进制（无 8/9），M/D 十进制' },
      { label: '通讯方式', value: 'MX Component / MC 3E SLMP TCP' },
      { label: '模拟量满量程', value: '0 ~ 4000（FX3U 扩展模块）' },
    ],
    applicationScope:
      '对接三菱 GX Works2（GX Simulator2）及局域网 MC 协议真机，支撑国内机电高职常规 PLC 实训与技能大赛。',
    terminals: [
      t('L', '电源 AC L', 5),
      t('N', '电源 AC N', 5),
      t('X000', '八进制输入 X000', 0.5),
      t('X001', '八进制输入 X001', 0.5),
      t('Y000', '八进制输出 Y000', 2),
      t('Y001', '八进制输出 Y001', 2),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'MAIN_CHASSIS', '底壳与电源隔离模块', [0, 0, -0.04]),
      p(1, 'LOGIC_BOARD', 'CPU 逻辑主板与光电耦合阵列', [0, 0, 0]),
      p(2, 'TOP_SHROUD', '端子护盖与 RUN/STOP 拨钮面板', [0, 0, 0.055]),
    ],
    supportsActionPreview: true,
    actionLabel: '切换 RUN/STOP 拨钮与 IO 灯扫描',
    cabinetGlbPath: 'assets/cabinet/plc-fx3u.glb',
    pediaGlbPath: 'assets/pedia/plc-fx3u.pedia.glb',
  },
  {
    id: 'hmi-7inch',
    family: 'instruments',
    name: '7 寸工业触摸屏（HMI）',
    gbSymbol: 'HMI',
    typicalModel: 'KTP700 / GT2107 7" TFT',
    structureDesc:
      '800×480 高亮宽温工业电阻/电容屏，铝合金防水前框配柜门压紧卡扣，背部提供 DC24V 电源接口与以太网/RS485 通讯口。',
    specsTable: [
      { label: '屏幕尺寸与分辨率', value: '7.0 寸 TFT（800 × 480）' },
      { label: '供电电源', value: 'DC 24V ±20%' },
      { label: '寄存器通道', value: '双向映射 PLC MW / DB / D 寄存器' },
      { label: '前框防护等级', value: 'IP65' },
    ],
    applicationScope:
      '用于人机交互组态画面设计，实现变频器正反转/多段速给定、温度压力实时趋势曲线与故障报警列表监视。',
    terminals: [
      t('DC24', '电源 +24V', 2),
      t('DC0', '电源 0V', 2),
      t('ETH', '工业以太网口', 0.5),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'REAR_COVER', '阻燃后壳与通讯电源接口', [0, 0, -0.04]),
      p(1, 'HMI_MAINBOARD', '嵌入式组态主板', [0, 0, 0]),
      p(2, 'TFT_BEZEL', '7 寸液晶触摸模组与密封前框', [0, 0, 0.045]),
    ],
    supportsActionPreview: true,
    actionLabel: '点亮组态主画面预览',
    cabinetGlbPath: 'assets/cabinet/hmi-7inch.glb',
    pediaGlbPath: 'assets/pedia/hmi-7inch.pedia.glb',
  },

  /* ======================================================================== */
  /* 4. 执行器类（8 种）                                                      */
  /* ======================================================================== */
  {
    id: 'motor-3ph',
    family: 'actuators',
    name: '三相异步电动机（六柱接线盒）',
    gbSymbol: 'M',
    typicalModel: 'YE3-100L1-4（2.2kW 380V）',
    structureDesc:
      '由带散热筋铸铁机座、三相定子硅钢冲片与漆包绕组、铝铸笼型转子、前后轴承端盖、尾置散热风扇及顶置六柱（U1/V1/W1、W2/U2/V2）可拆连片接线盒构成。',
    specsTable: [
      { label: '额定功率与电压', value: '2.2 kW / 380V 50Hz（Y 或 △）' },
      { label: '极数与额定转速', value: '4 极 / 1440 RPM（同步 1500 RPM）' },
      { label: '额定电流', value: '4.5 A（Y）/ 7.8 A（△）' },
      { label: '接线盒柱脚', value: '六柱 U1/V1/W1/W2/U2/V2 可切换 Y/△/无连片' },
    ],
    applicationScope:
      '全部 8 项基础电工控制实训及传送带、水泵、磨床砂轮等工业产线最核心的旋转动力执行器。',
    terminals: [
      t('U1', '定子 U1 首端', 16),
      t('V1', '定子 V1 首端', 16),
      t('W1', '定子 W1 首端', 16),
      t('U2', '定子 U2 尾端', 16),
      t('V2', '定子 V2 尾端', 16),
      t('W2', '定子 W2 尾端', 16),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'STATOR_FRAME', '铸铁散热机座与三相定子绕组', [0, 0, 0]),
      p(1, 'ROTOR_SHAFT', '笼型转子铁芯与输出主轴', [0, 0, 0.14]),
      p(2, 'FAN_COWL', '尾部散热风扇与风罩', [0, 0, -0.14]),
      p(3, 'TERMINAL_BOX', '顶置六柱接线盒与 Y/△ 铜连片', [0, 0.11, 0]),
    ],
    supportsActionPreview: true,
    actionLabel: '转子旋转与接线盒开盖',
    cabinetGlbPath: 'assets/cabinet/motor-3ph.glb',
    pediaGlbPath: 'assets/pedia/motor-3ph.pedia.glb',
  },
  {
    id: 'motor-brake',
    family: 'actuators',
    name: '电磁抱闸三相电动机',
    gbSymbol: 'MB',
    typicalModel: 'YEJ2-90L-4（失电弹簧制动）',
    structureDesc:
      '在三相异步电动机尾端集成直流电磁失电抱闸盘、制动弹簧与摩擦片：通电吸合释放转轴，断电瞬间弹簧顶紧摩擦盘实现防溜车机械驻停。',
    specsTable: [
      { label: '额定功率', value: '1.5 kW / AC 380V 50Hz' },
      { label: '抱闸线圈电源', value: 'DC 99V（内置半波整流模块）' },
      { label: '制动力矩', value: '15 N·m（断电自动抱死）' },
      { label: '制动响应时间', value: '≤ 0.12 s' },
    ],
    applicationScope:
      '专门用于三层电梯曳引机、电镀行车起升机构等重力垂直负载场合，断电自动锁死防止坠落。',
    terminals: [
      t('U1', '电机 U1', 16),
      t('V1', '电机 V1', 16),
      t('W1', '电机 W1', 16),
      t('B1', '抱闸整流 B1', 2),
      t('B2', '抱闸整流 B2', 2),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'MOTOR_STATOR', '主机定子与机座', [0, 0, 0]),
      p(1, 'ROTOR_CORE', '转子轴组件', [0.11, 0, 0]),
      p(2, 'BRAKE_DISC', '失电电磁抱闸线圈与摩擦制动盘', [-0.08, 0, 0]),
      p(3, 'REAR_COVER', '后端防护罩', [-0.15, 0, 0]),
    ],
    supportsActionPreview: true,
    actionLabel: '抱闸吸合释放转轴',
    cabinetGlbPath: 'assets/cabinet/motor-brake.glb',
    pediaGlbPath: 'assets/pedia/motor-brake.pedia.glb',
  },
  {
    id: 'motor-dc-gear',
    family: 'actuators',
    name: '直流减速电机',
    gbSymbol: 'MD',
    typicalModel: '5D60-24GU（24V 60W 1:30）',
    structureDesc:
      '由永磁直流有刷电机本体与多级斜齿轮减速箱直连而成，对调正负极性即可换向，调压/PWM 可平滑调速。',
    specsTable: [
      { label: '额定电压', value: 'DC 24V' },
      { label: '额定功率', value: '60 W' },
      { label: '减速比 / 输出转速', value: '1:30 / 60 RPM' },
      { label: '额定输出转矩', value: '7.5 N·m' },
    ],
    applicationScope:
      '用于自动送料小车驱动轮、装卸料仓门及小型轻载分拣带低速大扭矩执行机构。',
    terminals: [
      t('M_POS', '电枢正极 M+', 5),
      t('M_NEG', '电枢负极 M-', 5),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'DC_STATOR', '永磁直流电机后壳与碳刷架', [-0.08, 0, 0]),
      p(1, 'ARMATURE', '电枢绕组与换向器', [0, 0, 0]),
      p(2, 'GEARBOX', '多级齿轮减速箱与输出轴', [0.09, 0, 0]),
    ],
    supportsActionPreview: true,
    actionLabel: '齿轮减速轴旋转',
    cabinetGlbPath: 'assets/cabinet/motor-dc-gear.glb',
    pediaGlbPath: 'assets/pedia/motor-dc-gear.pedia.glb',
  },
  {
    id: 'motor-stepper-drive',
    family: 'actuators',
    name: '两相混合式步进电机及驱动器',
    gbSymbol: 'MS',
    typicalModel: '57BYG250 + DM542 细分驱动',
    structureDesc:
      '包含 57 机座两相混合式齿极转子步进电机与数字微步细分驱动器（接收 PUL 脉冲与 DIR 方向信号实现精准开环定位）。',
    specsTable: [
      { label: '基本步距角', value: '1.8°（200 步/圈，最高 128 细分）' },
      { label: '保持转矩', value: '2.2 N·m' },
      { label: '驱动电源', value: 'DC 24 ~ 48V' },
      { label: '控制接口', value: 'PUL+ / PUL- / DIR+ / DIR- / ENA' },
    ],
    applicationScope:
      '应用于机械手精密横移滑台、定长分度送料及多工位精确停靠定位任务。',
    terminals: [
      t('PUL_P', '脉冲输入 PUL+', 0.5),
      t('DIR_P', '方向输入 DIR+', 0.5),
      t('A_P', '电机 A+ 相', 4),
      t('A_N', '电机 A- 相', 4),
      t('B_P', '电机 B+ 相', 4),
      t('B_N', '电机 B- 相', 4),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'DRIVER_BOX', '微步细分驱动器与拨码开关', [-0.06, 0, 0]),
      p(1, 'STEPPER_STATOR', '八极定子与两相励磁绕组', [0.05, 0, 0]),
      p(2, 'TOOTHED_ROTOR', '永磁多齿转子与轴', [0.05, 0, 0.08]),
    ],
    supportsActionPreview: true,
    actionLabel: '定步距脉冲分度旋转',
    cabinetGlbPath: 'assets/cabinet/motor-stepper-drive.glb',
    pediaGlbPath: 'assets/pedia/motor-stepper-drive.pedia.glb',
  },
  {
    id: 'cylinder-double',
    family: 'actuators',
    name: '双作用标准气缸',
    gbSymbol: 'CY',
    typicalModel: 'SC32×100S（带内置磁环）',
    structureDesc:
      '由阳极氧化铝合金缸筒、带永磁环活塞、前后气缓冲端盖、拉杆螺栓与镀硬铬活塞杆组成，两腔交替进排气驱动双向直线运动。',
    specsTable: [
      { label: '缸径 × 行程', value: 'Φ32 mm × 100 mm' },
      { label: '工作气压', value: '0.15 ~ 0.8 MPa（标准 0.5 MPa）' },
      { label: '理论推力 (0.5MPa)', value: '402 N（伸出）/ 340 N（缩回）' },
      { label: '位置检测', value: '内置磁环适配磁性开关' },
    ],
    applicationScope:
      '装配流水线推料/压装、邮件分拣斜推分流、自动装箱阻挡定位及气动机械手升降伸缩核心执行器。',
    terminals: [
      t('PORT_A', '无杆腔气口 A', 0.1),
      t('PORT_B', '有杆腔气口 B', 0.1),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'REAR_CAP', '后端盖与气缓冲调节阀', [0, 0, -0.08]),
      p(1, 'ALUM_BARREL', '铝合金缸筒与拉杆', [0, 0, 0]),
      p(2, 'MAG_PISTON', '带永磁环密封活塞与活塞杆', [0, 0, 0.14]),
      p(3, 'FRONT_CAP', '前端盖与防尘导向套', [0, 0, 0.065]),
    ],
    supportsActionPreview: true,
    actionLabel: '活塞杆伸出与缩回',
    cabinetGlbPath: 'assets/cabinet/cylinder-double.glb',
    pediaGlbPath: 'assets/pedia/cylinder-double.pedia.glb',
  },
  {
    id: 'valve-5-2',
    family: 'actuators',
    name: '二位五通电磁换向阀',
    gbSymbol: 'YV',
    typicalModel: '4V210-08（DC24V 单/双电控）',
    structureDesc:
      '包含精密加工五气口铝阀体（P/A/B/R/S）、先导电磁线圈与手动应急测试按钮、内部滑阀芯与复位弹簧。',
    specsTable: [
      { label: '阀体机能', value: '二位五通先导滑阀式' },
      { label: '电磁线圈电压', value: 'DC 24V / 3.0W' },
      { label: '使用压力范围', value: '0.15 ~ 0.8 MPa' },
      { label: '最高换向频率', value: '5 次/秒' },
    ],
    applicationScope:
      '受 PLC 数字输出 DO 控制，切换压缩空气流向以驱动双作用气缸伸出、缩回或双电控掉电保持。',
    terminals: [
      t('COIL_POS', '电磁线圈 +24V', 1),
      t('COIL_NEG', '电磁线圈 0V', 1),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'VALVE_BODY', '五口铝合金主阀体（P/A/B/R/S）', [0, -0.02, 0]),
      p(1, 'SPOOL_CORE', '精密滑阀芯与 O 型密封圈', [0, 0.02, 0]),
      p(2, 'SOLENOID_COIL', 'DC24V 先导电磁头与手动试钮', [0.06, 0.01, 0]),
    ],
    supportsActionPreview: true,
    actionLabel: '滑阀芯换向切换气路',
    cabinetGlbPath: 'assets/cabinet/valve-5-2.glb',
    pediaGlbPath: 'assets/pedia/valve-5-2.pedia.glb',
  },
  {
    id: 'valve-water',
    family: 'actuators',
    name: '管道直动式电磁水阀',
    gbSymbol: 'YV',
    typicalModel: '2W-160-15（DN15 常闭型）',
    structureDesc:
      '采用锻造黄铜阀体、耐水耐温丁腈/氟橡胶隔膜、不锈钢动铁芯及环氧树脂防水封装线圈，通电开启过流、断电严密关闭。',
    specsTable: [
      { label: '公称通径', value: 'DN15（G1/2 内螺纹）' },
      { label: '线圈电源', value: 'DC 24V / AC 220V' },
      { label: '工作压差', value: '0 ~ 0.7 MPa（零压差可启）' },
      { label: '常态类型', value: '常闭型（断电截断）' },
    ],
    applicationScope:
      '控制水塔排水、多液体混合装置 A/B/C 三色进液与排液、音乐喷泉环路水柱及反应釜冷却水通断。',
    terminals: [
      t('COIL_1', '线圈端 1', 2),
      t('COIL_2', '线圈端 2', 2),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'BRASS_BODY', '锻造黄铜流体阀体', [0, -0.035, 0]),
      p(1, 'DIAPHRAGM', '耐压橡胶隔膜与复位弹簧', [0, 0, 0]),
      p(2, 'WATERPROOF_COIL', '防水封装电磁线圈与动芯', [0, 0.045, 0]),
    ],
    supportsActionPreview: true,
    actionLabel: '铁芯吸起隔膜开阀',
    cabinetGlbPath: 'assets/cabinet/valve-water.glb',
    pediaGlbPath: 'assets/pedia/valve-water.pedia.glb',
  },
  {
    id: 'alarm-seg7-beacon',
    family: 'actuators',
    name: '七段数码管与三色声光报警器',
    gbSymbol: 'HA',
    typicalModel: 'LED-7SEG + LTA-505TJ',
    structureDesc:
      '集合 8 段高亮度共阴/共阳 LED 译码数码显示模组与红/黄/绿三色塔灯、85dB 压电蜂鸣器，用于数字计数与工艺越限声光告警。',
    specsTable: [
      { label: '工作电源', value: 'DC 24V' },
      { label: '数码管段选', value: 'a~g + dp（8 路独立 DO）' },
      { label: '报警声压', value: '≥ 85 dB @ 1m' },
      { label: '灯色分层', value: '红（故障）/ 黄（待机）/ 绿（运行）' },
    ],
    applicationScope:
      '应用于数码显示计数、抢答器席位号与违规蜂鸣报警、交通灯倒计时及产线安全联锁急停声光警示。',
    terminals: [
      t('COM', '公共端 COM', 2),
      t('RED', '红灯告警', 0.5),
      t('AMBER', '黄灯警示', 0.5),
      t('GREEN', '绿灯运行', 0.5),
      t('BUZZ', '蜂鸣器端', 0.5),
    ],
    supportsExplosion: true,
    explosionParts: [
      p(0, 'MOUNT_POLE', '底脚立柱与接线端', [0, -0.05, 0]),
      p(1, 'LED_DRIVER', '高亮 LED 驱动与蜂鸣芯', [0, 0, 0]),
      p(2, 'PRISM_LENS', '三色透光棱镜灯罩', [0, 0.05, 0]),
    ],
    supportsActionPreview: true,
    actionLabel: '三色灯与蜂鸣声光预览',
    cabinetGlbPath: 'assets/cabinet/alarm-seg7-beacon.glb',
    pediaGlbPath: 'assets/pedia/alarm-seg7-beacon.pedia.glb',
  },
]

export function getDevicePediaById(id: string): DevicePediaEntry | undefined {
  return DEVICE_PEDIA_CATALOG.find((item) => item.id === id)
}

export function listDevicePediaByFamily(family: DevicePediaFamilyId): DevicePediaEntry[] {
  return DEVICE_PEDIA_CATALOG.filter((item) => item.family === family)
}
