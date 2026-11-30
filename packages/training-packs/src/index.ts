import type { MotorBridgeMode, WiringMode } from '@plc-sim/core'

export interface ElectricalLabDescriptor {
  readonly id: `E-0${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  readonly title: string
  readonly defaultMotorBridge: MotorBridgeMode
}

export interface AutomationSceneDescriptor {
  readonly id: string
  readonly title: string
  readonly defaultWiringMode: WiringMode
}

export const ELECTRICAL_LABS: readonly ElectricalLabDescriptor[] = [
  { id: 'E-01', title: '三相异步电动机点动控制', defaultMotorBridge: 'Y' },
  { id: 'E-02', title: '三相异步电动机长动自锁控制', defaultMotorBridge: 'Y' },
  { id: 'E-03', title: '三相异步电动机点动与长动混合控制', defaultMotorBridge: 'Y' },
  { id: 'E-04', title: '三相异步电动机接触器联锁正反转控制', defaultMotorBridge: 'Y' },
  { id: 'E-05', title: '三相异步电动机双重联锁正反转控制', defaultMotorBridge: 'Y' },
  { id: 'E-06', title: '三相异步电动机两地控制', defaultMotorBridge: 'Y' },
  { id: 'E-07', title: '三相异步电动机 Y-△ 降压启动控制', defaultMotorBridge: 'NONE' },
  { id: 'E-08', title: '两台三相异步电动机顺序启动逆序停止控制', defaultMotorBridge: 'Y' },
]

export const AUTOMATION_SCENES: readonly AutomationSceneDescriptor[] = [
  { id: 'A-01', title: '数码显示控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-02', title: '装配流水线控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-03', title: '十字路口交通灯控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-04', title: '水塔水位控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-05', title: '抢答器控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-06', title: '四节传送带控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-07', title: '机械手控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-08', title: '多种液体混合装置控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-09', title: '基于触摸屏的变频器控制电机正反转实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-10', title: '基于触摸屏的变频器多段速控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-11', title: '舞台灯光控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-12', title: '音乐喷泉控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-13', title: '邮件分拣控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-14', title: '反应釜控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-15', title: '恒压供水控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-16', title: '平面磨床控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-17', title: '电镀槽生产线控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-18', title: '自动送料小车控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-19', title: '三层电梯控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
  { id: 'A-20', title: '自动装箱生产线控制实训', defaultWiringMode: 'SOFT_IO_MAPPING' },
]
