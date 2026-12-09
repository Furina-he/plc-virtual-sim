import type { MotorBridgeMode, WiringMode } from '@plc-sim/core'
import { DEVICE_PEDIA_CATALOG } from './device-pedia-catalog'

export * from './device-pedia-catalog'
export * from './asset-registry'
export * from './plc-templates'
export * from './ladder-guided-templates'

export interface ElectricalLabDescriptor {
  readonly id: `E-0${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  readonly title: string
  readonly bomSummary: string
  readonly bomItems: readonly string[]
  readonly electricalSpec: string
  readonly defaultMotorBridge: MotorBridgeMode
  readonly verificationRule: string
}

export type AutomationSceneCategory = 'logic' | 'motion' | 'process' | 'hmi'

export interface AutomationSceneDescriptor {
  readonly id: string
  readonly title: string
  readonly ioScale: string
  readonly category: AutomationSceneCategory
  readonly includesHmi: boolean
  readonly hasAnalog: boolean
  readonly defaultWiringMode: WiringMode
  readonly mechanismSummary: string
  readonly safetyRule: string
}

export interface DevicePediaFamilyDescriptor {
  readonly id: 'low-voltage' | 'sensors' | 'instruments' | 'actuators'
  readonly name: string
  readonly count: number
  readonly codeExamples: string
  readonly devicesSummary: string
}

export const ELECTRICAL_LABS: readonly ElectricalLabDescriptor[] = [
  {
    id: 'E-01',
    title: '三相异步电动机自锁控制实训',
    bomSummary: 'QF1, FU1/2, KM1, FR1, SB1(NC), SB2(NO), M1',
    bomItems: ['QF1 断路器', 'FU1/2 熔断器', 'KM1 接触器', 'FR1 热继电器', 'SB1 停止', 'SB2 启动', 'M1 电机'],
    electricalSpec: '380V~ 50Hz · 星形短接 (Y)',
    defaultMotorBridge: 'Y',
    verificationRule: '点按 SB2 松手后经 KM1(13-14) 保持吸合运转；按 SB1 或断电重上电不自启。',
  },
  {
    id: 'E-02',
    title: '三相异步电动机点动控制实训',
    bomSummary: 'QF1, FU1/2, KM1, SB1(NO), M1',
    bomItems: ['QF1 断路器', 'FU1/2 熔断器', 'KM1 接触器', 'SB1 点动', 'M1 电机'],
    electricalSpec: '380V~ 50Hz · 星形短接 (Y)',
    defaultMotorBridge: 'Y',
    verificationRule: '按住 SB1 期间电机加速运转，松开后 KM1 释放，电机按转动惯量自由减速停转。',
  },
  {
    id: 'E-03',
    title: '三相异步电动机顺序启动控制实训',
    bomSummary: 'QF1, FU, KM1, KM2, FR1/2, SB1~4, M1, M2',
    bomItems: ['QF1 断路器', 'FU 熔断器', 'KM1/KM2 接触器', 'FR1/2 热继电器', 'SB1~4 按钮', 'M1/M2 电机'],
    electricalSpec: '380V~ 50Hz · 双机星形 (Y)',
    defaultMotorBridge: 'Y',
    verificationRule: 'M1 未运行时按 M2 启动无效；M1 运行后经 KM1 常开触点闭合才允许 M2 启动。',
  },
  {
    id: 'E-04',
    title: '三相异步电动机两地与多地控制实训',
    bomSummary: 'QF1, FU, KM1, FR1, 甲地SB11/12, 乙地SB21/22, M1',
    bomItems: ['QF1 断路器', 'FU 熔断器', 'KM1 接触器', 'FR1 热继电器', '甲地 SB11/12', '乙地 SB21/22', 'M1 电机'],
    electricalSpec: '380V~ 50Hz · 星形短接 (Y)',
    defaultMotorBridge: 'Y',
    verificationRule: '两地停止常闭串联、两地启动常开并联；任一工位均可独立启停电机。',
  },
  {
    id: 'E-05',
    title: '三相异步电动机联锁正反转控制实训',
    bomSummary: 'QF1, FU, KM1(正), KM2(反), FR1, SB1, 复合SB2/3, M1',
    bomItems: ['QF1 断路器', 'FU 熔断器', 'KM1 正转', 'KM2 反转', 'FR1 热继电器', '复合按钮 SB2/3', 'M1 电机'],
    electricalSpec: '380V~ 50Hz · 双重联锁',
    defaultMotorBridge: 'Y',
    verificationRule: '主回路换相正反转，按钮+接触器双重互锁；若 KM1/KM2 同吸立即触发相间短路跳闸。',
  },
  {
    id: 'E-06',
    title: '三相异步电动机过载保护自锁控制实训',
    bomSummary: 'QF1, FU, KM1, FR1(机械负载), SB1/2, HL1/2, M1',
    bomItems: ['QF1 断路器', 'FU 熔断器', 'KM1 接触器', 'FR1 热继电器', 'SB1/2 按钮', 'HL1/2 指示灯', 'M1 负载电机'],
    electricalSpec: '380V~ 50Hz · 反时限过载',
    defaultMotorBridge: 'Y',
    verificationRule: '轴负载超 1.3×整定电流后反时限延时脱扣停机并点亮过载灯，未手动复位不可重启。',
  },
  {
    id: 'E-07',
    title: '三相异步电动机 Y-△ 点动/降压切换控制实训',
    bomSummary: 'QF1, FU, KM, KMY, KM△, KT, FR1, SB1/2, 六端M1',
    bomItems: ['QF1 断路器', 'KM 主接触器', 'KMY 星形', 'KM△ 三角形', 'KT 时间继电器', 'FR1 热继电器', '六柱电机 M1'],
    electricalSpec: '380V~ 50Hz · 六线引出',
    defaultMotorBridge: 'NONE',
    verificationRule: '拆除连片六线引出；先 KM+KMY 220V 星形降压启动，延时切至 KM+KM△ 380V 运行。',
  },
  {
    id: 'E-08',
    title: '三相异步电动机能耗制动实训',
    bomSummary: 'QF1, FU1/2, KM1, KM2, FR1, SB1/2, TC, 整流桥VC, 电阻R, KT, M1',
    bomItems: [
      'QF1 断路器',
      'FU1/2 熔断器',
      'KM1 运行',
      'KM2 制动',
      'FR1 热继电器',
      'SB1/2 按钮',
      'TC 变压器',
      'VC 整流桥',
      'R 限流电阻',
      'KT 定时',
      'M1 电机',
    ],
    electricalSpec: '380V~ / 直流制动',
    defaultMotorBridge: 'Y',
    verificationRule: '停机断 KM1 并合 KM2 注入直流电流，1.5s 内快速抱死停转后由 KT 自动切断直流。',
  },
]

export const AUTOMATION_SCENES: readonly AutomationSceneDescriptor[] = [
  {
    id: 'A-01',
    title: '数码显示控制实训',
    ioScale: '3 DI / 8 DO',
    category: 'logic',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '操作立屏、七段共阴/共阳 LED 数码管（a..g, dp）、启停复位钮',
    safetyRule: '验证 0..9 循环计数与段选译码逻辑。',
  },
  {
    id: 'A-02',
    title: '装配流水线控制实训',
    ioScale: '9 DI / 7 DO',
    category: 'motion',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '传送带、底座推缸、A/B 落料仓、压装气缸、分拣光电传感器组',
    safetyRule: '刚体驱动底座传输，零件落位对准压合进入成品滑槽。',
  },
  {
    id: 'A-03',
    title: '十字路口交通灯控制实训',
    ioScale: '4 DI / 8 DO',
    category: 'logic',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '双向四车道十字路口、东西南北红黄绿灯杆、倒计时牌、车流与行人',
    safetyRule: '东西与南北绿灯同亮时触发路口交通冲突碰撞告警。',
  },
  {
    id: 'A-04',
    title: '水塔水位控制实训',
    ioScale: '6 DI, 1 AI / 4 DO',
    category: 'process',
    includesHmi: false,
    hasAnalog: true,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '蓄水池、抽水泵、透明高位水塔、S1..S4 四级液位探头、排水阀',
    safetyRule: '蓄水池低于 S4 仍启泵将触发水泵干抽过热告警。',
  },
  {
    id: 'A-05',
    title: '抢答器控制实训',
    ioScale: '6 DI / 9 DO',
    category: 'logic',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '主持人台、4 组选手拍钮与席位灯、中央席位号数码管、蜂鸣器',
    safetyRule: '10ms 级先手锁存互锁；主持人未按开始提前抢答触发违规报警。',
  },
  {
    id: 'A-06',
    title: '四节传送带控制实训',
    ioScale: '8 DI / 6 DO',
    category: 'motion',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '阶梯串联 M1→M4 四级皮带、供料器、各段光电传感器与故障按钮',
    safetyRule: '逆物流启动（M4→M1）、顺物流延时停机；顺序写反将造成箱体物理堆料掉落。',
  },
  {
    id: 'A-07',
    title: '机械手控制实训',
    ioScale: '8 DI / 5 DO',
    category: 'motion',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '升降气缸、横移滑台、气动夹爪、四向限位 SQ 与左右料台光电',
    safetyRule: '步进顺控搬运；越行程限位驱动将触发机械撞击告警。',
  },
  {
    id: 'A-08',
    title: '多种液体混合装置控制实训',
    ioScale: '6 DI / 5 DO',
    category: 'process',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '透明混合罐、A/B/C 三色进液阀、液位探头 SL1..3、搅拌桨与排液阀',
    safetyRule: '实时积分液位上升与液体混色渐变，定时搅拌后排空循环。',
  },
  {
    id: 'A-09',
    title: '基于触摸屏的变频器控制电机正反转实训',
    ioScale: '2 DI + HMI / 3 DO, 1 AO',
    category: 'hmi',
    includesHmi: true,
    hasAnalog: true,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: 'PLC + 通用变频器 + 带测速盘三相电机 + 内置虚拟工业触摸屏',
    safetyRule: '触摸屏设定正反转与目标频率，经 PLC 互锁驱动 STF/STR 与 0..10V 模拟给定。',
  },
  {
    id: 'A-10',
    title: '基于触摸屏的变频器多段速控制实训',
    ioScale: '2 DI + HMI / 5 DO',
    category: 'hmi',
    includesHmi: true,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: 'PLC + 通用变频器（P4/P5/P6）+ 皮带负载电机 + 内置工业触摸屏',
    safetyRule: '触摸屏切换 1..7 档速编码驱动 RH/RM/RL，趋势图实时绘制阶梯转速曲线。',
  },
  {
    id: 'A-11',
    title: '舞台灯光控制实训',
    ioScale: '4 DI / 8 DO',
    category: 'logic',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '演艺舞台灯架、8 路彩色聚光射灯、旋转追光灯、模式旋钮',
    safetyRule: '按 PLC 移位与定时节拍实现流水、对称追逐与频闪灯光效果。',
  },
  {
    id: 'A-12',
    title: '音乐喷泉控制实训',
    ioScale: '5 DI, 1 AI / 9 DO',
    category: 'process',
    includesHmi: false,
    hasAnalog: true,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '景观水池、内中外三环喷嘴、中心高射主阀、水下四色灯与节拍信号',
    safetyRule: '水柱粒子抛物线高度与水下灯光随水阀组合及音频包络动态起伏。',
  },
  {
    id: 'A-13',
    title: '邮件分拣控制实训',
    ioScale: '9 DI / 5 DO',
    category: 'motion',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '主输送带、三色编码识别门架、3 组对射光电与斜推分流气缸格口',
    safetyRule: '高速队列跟踪不同目标码包裹并精准推入对应分流格口计数。',
  },
  {
    id: 'A-14',
    title: '反应釜控制实训',
    ioScale: '4 DI, 2 AI + HMI / 5 DO, 1 AO',
    category: 'process',
    includesHmi: true,
    hasAnalog: true,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '夹套反应釜、进排料阀、电加热管、冷却水阀、搅拌机、PT100 与压力 AI',
    safetyRule: '一阶热工方程驱动，支持 PID 恒温调节、HMI 温压曲线与防干烧/超温超压告警。',
  },
  {
    id: 'A-15',
    title: '恒压供水控制实训',
    ioScale: '5 DI, 1 AI + HMI / 6 DO, 1 AO',
    category: 'process',
    includesHmi: true,
    hasAnalog: true,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '储水箱、并联水泵组、工变频投切接触器、母管压力变送器与干扰阀',
    safetyRule: '响应模拟用水量突变，验证 PLC PID 变频调速、HMI 水压趋势与工变频互锁防短路。',
  },
  {
    id: 'A-16',
    title: '平面磨床控制实训',
    ioScale: '9 DI / 7 DO',
    category: 'motion',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '卧轴矩台平面磨床、砂轮头、液压往复工作台、左右撞块与电磁吸盘',
    safetyRule: '安全硬联锁：电磁吸盘未充磁吸合即启动砂轮或工作台，触发安全事故告警。',
  },
  {
    id: 'A-17',
    title: '电镀槽生产线控制实训',
    ioScale: '9 DI / 5 DO',
    category: 'motion',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '门式吊钩行车、上下限位、原位及除油/水洗/电镀三槽行程开关 SQ',
    safetyRule: '多工位行车自动横移定位、下降定时浸镀与上升悬停沥液循环。',
  },
  {
    id: 'A-18',
    title: '自动送料小车控制实训',
    ioScale: '10 DI / 7 DO',
    category: 'motion',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '轨道运料小车、装卸料仓门、1#~4# 呼叫按钮 SB1..4 与到位行程开关',
    safetyRule: '比对当前站号与呼叫站号自动决策左/右运行并精准停靠卸料。',
  },
  {
    id: 'A-19',
    title: '三层电梯控制实训',
    ioScale: '15 DI / 14 DO',
    category: 'motion',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '三层透明井道轿厢、联动轿门、防夹光幕、平层感应与内外呼梯盘',
    safetyRule: '顺向截车、自动平层；轿门未关严启动曳引机触发井道安全急停告警。',
  },
  {
    id: 'A-20',
    title: '自动装箱生产线控制实训',
    ioScale: '6 DI / 5 DO',
    category: 'motion',
    includesHmi: false,
    hasAnalog: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
    mechanismSummary: '上层产品计数输送带、落料口、下层纸箱定位输送带与阻挡气缸',
    safetyRule: '空箱到位阻挡停稳 → 上层产品逐件落箱计满 6 件 → 停上带放行满箱循环。',
  },
]

export const DEVICE_PEDIA_FAMILIES: readonly DevicePediaFamilyDescriptor[] = [
  {
    id: 'low-voltage',
    name: '低压电器类',
    count: DEVICE_PEDIA_CATALOG.filter((d) => d.family === 'low-voltage').length,
    codeExamples: 'QF · FU · KM · KA · KT · FR · SB · SQ · XT',
    devicesSummary: '三极断路器、熔断器、交流接触器、中间/时间/热过载继电器、按钮与行程开关、开关电源、控制变压器及端子排',
  },
  {
    id: 'sensors',
    name: '传感器类',
    count: DEVICE_PEDIA_CATALOG.filter((d) => d.family === 'sensors').length,
    codeExamples: 'SQ · SL · PT100 · BP · ENC',
    devicesSummary: '电感/电容接近开关、漫反射/对射/镜反光电开关、磁性开关、液位探头、PT100 温度与扩散硅压力变送器、旋转编码器',
  },
  {
    id: 'instruments',
    name: '仪器仪表与控制器类',
    count: DEVICE_PEDIA_CATALOG.filter((d) => d.family === 'instruments').length,
    codeExamples: 'DMM · CLAMP · VFD · S7-1200 · FX3U · HMI',
    devicesSummary: '数字万用表、数字钳形表、光电转速表、三相智能电量表、通用变频器、西门子/三菱 PLC 主机及 7 寸触摸屏',
  },
  {
    id: 'actuators',
    name: '执行器类',
    count: DEVICE_PEDIA_CATALOG.filter((d) => d.family === 'actuators').length,
    codeExamples: 'M · YV · LED · HA',
    devicesSummary: '六柱三相异步电动机、电磁抱闸电机、直流减速电机、步进驱动、双作用气缸、电磁换向阀/水阀及声光数码报警器',
  },
]
