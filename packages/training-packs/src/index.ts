import type { MotorBridgeMode, WiringMode } from '@plc-sim/core'

export interface ElectricalLabDescriptor {
  readonly id: `E-0${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  readonly title: string
  readonly bomSummary: string
  readonly electricalSpec: string
  readonly defaultMotorBridge: MotorBridgeMode
}

export type AutomationSceneCategory = 'logic' | 'motion' | 'process' | 'hmi'

export interface AutomationSceneDescriptor {
  readonly id: string
  readonly title: string
  readonly ioScale: string
  readonly category: AutomationSceneCategory
  readonly includesHmi: boolean
  readonly defaultWiringMode: WiringMode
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
    electricalSpec: '380V~ 50Hz · 星形短接 (Y)',
    defaultMotorBridge: 'Y',
  },
  {
    id: 'E-02',
    title: '三相异步电动机点动控制实训',
    bomSummary: 'QF1, FU1/2, KM1, SB1(NO), M1',
    electricalSpec: '380V~ 50Hz · 星形短接 (Y)',
    defaultMotorBridge: 'Y',
  },
  {
    id: 'E-03',
    title: '三相异步电动机顺序启动控制实训',
    bomSummary: 'QF1, FU, KM1, KM2, FR1/2, SB1~4, M1, M2',
    electricalSpec: '380V~ 50Hz · 双机星形 (Y)',
    defaultMotorBridge: 'Y',
  },
  {
    id: 'E-04',
    title: '三相异步电动机两地与多地控制实训',
    bomSummary: 'QF1, FU, KM1, FR1, 甲地SB11/12, 乙地SB21/22, M1',
    electricalSpec: '380V~ 50Hz · 星形短接 (Y)',
    defaultMotorBridge: 'Y',
  },
  {
    id: 'E-05',
    title: '三相异步电动机联锁正反转控制实训',
    bomSummary: 'QF1, FU, KM1(正), KM2(反), FR1, SB1, 复合SB2/3, M1',
    electricalSpec: '380V~ 50Hz · 双重联锁',
    defaultMotorBridge: 'Y',
  },
  {
    id: 'E-06',
    title: '三相异步电动机过载保护自锁控制实训',
    bomSummary: 'QF1, FU, KM1, FR1(机械负载), SB1/2, HL1/2, M1',
    electricalSpec: '380V~ 50Hz · 反时限过载',
    defaultMotorBridge: 'Y',
  },
  {
    id: 'E-07',
    title: '三相异步电动机 Y-△ 点动/降压切换控制实训',
    bomSummary: 'QF1, FU, KM, KMY, KM△, KT, FR1, SB1/2, 六端M1',
    electricalSpec: '380V~ 50Hz · 六线引出',
    defaultMotorBridge: 'NONE',
  },
  {
    id: 'E-08',
    title: '三相异步电动机能耗制动实训',
    bomSummary: 'QF1, FU, KM1, KM2, TC, 整流桥VC, 电阻R, KT, M1',
    electricalSpec: '380V~ / 直流制动',
    defaultMotorBridge: 'Y',
  },
]

export const AUTOMATION_SCENES: readonly AutomationSceneDescriptor[] = [
  {
    id: 'A-01',
    title: '数码显示控制实训',
    ioScale: '3 DI / 8 DO',
    category: 'logic',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-02',
    title: '装配流水线控制实训',
    ioScale: '9 DI / 7 DO',
    category: 'motion',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-03',
    title: '十字路口交通灯控制实训',
    ioScale: '4 DI / 8 DO',
    category: 'logic',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-04',
    title: '水塔水位控制实训',
    ioScale: '6 DI, 1 AI / 4 DO',
    category: 'process',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-05',
    title: '抢答器控制实训',
    ioScale: '6 DI / 9 DO',
    category: 'logic',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-06',
    title: '四节传送带控制实训',
    ioScale: '8 DI / 6 DO',
    category: 'motion',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-07',
    title: '机械手控制实训',
    ioScale: '8 DI / 5 DO',
    category: 'motion',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-08',
    title: '多种液体混合装置控制实训',
    ioScale: '6 DI / 5 DO',
    category: 'process',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-09',
    title: '基于触摸屏的变频器控制电机正反转实训',
    ioScale: '2 DI + HMI / 3 DO, 1 AO',
    category: 'hmi',
    includesHmi: true,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-10',
    title: '基于触摸屏的变频器多段速控制实训',
    ioScale: '2 DI + HMI / 5 DO',
    category: 'hmi',
    includesHmi: true,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-11',
    title: '舞台灯光控制实训',
    ioScale: '4 DI / 8 DO',
    category: 'logic',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-12',
    title: '音乐喷泉控制实训',
    ioScale: '5 DI, 1 AI / 9 DO',
    category: 'process',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-13',
    title: '邮件分拣控制实训',
    ioScale: '9 DI / 5 DO',
    category: 'motion',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-14',
    title: '反应釜控制实训',
    ioScale: '4 DI, 2 AI / 5 DO, 1 AO',
    category: 'process',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-15',
    title: '恒压供水控制实训',
    ioScale: '5 DI, 1 AI / 6 DO, 1 AO',
    category: 'process',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-16',
    title: '平面磨床控制实训',
    ioScale: '9 DI / 7 DO',
    category: 'motion',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-17',
    title: '电镀槽生产线控制实训',
    ioScale: '9 DI / 5 DO',
    category: 'motion',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-18',
    title: '自动送料小车控制实训',
    ioScale: '10 DI / 7 DO',
    category: 'motion',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-19',
    title: '三层电梯控制实训',
    ioScale: '15 DI / 14 DO',
    category: 'motion',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
  {
    id: 'A-20',
    title: '自动装箱生产线控制实训',
    ioScale: '6 DI / 5 DO',
    category: 'motion',
    includesHmi: false,
    defaultWiringMode: 'SOFT_IO_MAPPING',
  },
]

export const DEVICE_PEDIA_FAMILIES: readonly DevicePediaFamilyDescriptor[] = [
  {
    id: 'low-voltage',
    name: '低压电器类',
    count: 12,
    codeExamples: 'QF · FU · KM · KA · KT · FR · SB · SQ · XT',
    devicesSummary: '三极断路器、熔断器、交流接触器、中间/时间/热过载继电器、按钮与行程开关、开关电源、控制变压器及端子排',
  },
  {
    id: 'sensors',
    name: '传感器类',
    count: 10,
    codeExamples: 'SQ · SL · PT100 · BP · ENC',
    devicesSummary: '电感/电容接近开关、漫反射/对射/镜反光电开关、磁性开关、液位探头、PT100 温度与扩散硅压力变送器、旋转编码器',
  },
  {
    id: 'instruments',
    name: '仪器仪表与控制器类',
    count: 6,
    codeExamples: 'DMM · CLAMP · VFD · S7-1200 · FX3U · HMI',
    devicesSummary: '数字万用表、数字钳形表、光电转速表、三相智能电量表、通用变频器、西门子/三菱 PLC 主机及 7 寸触摸屏',
  },
  {
    id: 'actuators',
    name: '执行器类',
    count: 8,
    codeExamples: 'M · YV · LED · HA',
    devicesSummary: '六柱三相异步电动机、电磁抱闸电机、直流减速电机、步进驱动、双作用气缸、电磁换向阀/水阀及声光数码报警器',
  },
]
