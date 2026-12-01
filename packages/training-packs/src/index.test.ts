import { describe, expect, it } from 'vitest'
import { AUTOMATION_SCENES, DEVICE_PEDIA_FAMILIES, ELECTRICAL_LABS } from './index'

describe('training-packs authoritative curriculum catalog', () => {
  it('matches the 8 electrical labs E-01..E-08 from feature-circuit-and-faults.md', () => {
    expect(ELECTRICAL_LABS).toHaveLength(8)
    expect(ELECTRICAL_LABS.map((l) => l.id)).toEqual([
      'E-01',
      'E-02',
      'E-03',
      'E-04',
      'E-05',
      'E-06',
      'E-07',
      'E-08',
    ])
    expect(ELECTRICAL_LABS[0]?.title).toContain('自锁')
    expect(ELECTRICAL_LABS[1]?.title).toContain('点动')
    expect(ELECTRICAL_LABS[2]?.title).toContain('顺序启动')
    expect(ELECTRICAL_LABS[3]?.title).toContain('两地与多地')
    expect(ELECTRICAL_LABS[4]?.title).toContain('联锁正反转')
    expect(ELECTRICAL_LABS[5]?.title).toContain('过载保护自锁')
    expect(ELECTRICAL_LABS[6]?.title).toContain('Y-△')
    expect(ELECTRICAL_LABS[6]?.defaultMotorBridge).toBe('NONE')
    expect(ELECTRICAL_LABS[7]?.title).toContain('能耗制动')
  })

  it('contains all 20 automation scenes A-01..A-20 with HMI flags on A-09 and A-10', () => {
    expect(AUTOMATION_SCENES).toHaveLength(20)
    const uniqueIds = new Set(AUTOMATION_SCENES.map((s) => s.id))
    expect(uniqueIds.size).toBe(20)
    expect(AUTOMATION_SCENES.filter((s) => s.includesHmi).map((s) => s.id)).toEqual([
      'A-09',
      'A-10',
    ])
  })

  it('declares 4 device pedia families summing to 36 baseline components', () => {
    expect(DEVICE_PEDIA_FAMILIES).toHaveLength(4)
    const total = DEVICE_PEDIA_FAMILIES.reduce((acc, f) => acc + f.count, 0)
    expect(total).toBe(36)
  })
})
