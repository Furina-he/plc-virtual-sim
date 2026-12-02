import { describe, expect, it } from 'vitest'
import {
  AUTOMATION_SCENES,
  DEVICE_PEDIA_CATALOG,
  DEVICE_PEDIA_FAMILIES,
  ELECTRICAL_LABS,
} from './index'

const VALID_TERM_RE = /^TERM__[A-Za-z0-9_]+$/
const VALID_PART_RE = /^PART__L\d+_[A-Za-z0-9_]+$/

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

  it('contains all 20 automation scenes A-01..A-20 with HMI flags on A-09, A-10, A-14 and A-15', () => {
    expect(AUTOMATION_SCENES).toHaveLength(20)
    const uniqueIds = new Set(AUTOMATION_SCENES.map((s) => s.id))
    expect(uniqueIds.size).toBe(20)
    expect(AUTOMATION_SCENES.filter((s) => s.includesHmi).map((s) => s.id)).toEqual([
      'A-09',
      'A-10',
      'A-14',
      'A-15',
    ])
  })

  it('declares exactly 38 complete entries across the 12/10/8/8 device pedia families (feature-device-pedia AC-1)', () => {
    expect(DEVICE_PEDIA_CATALOG).toHaveLength(38)
    expect(DEVICE_PEDIA_FAMILIES.map((f) => ({ id: f.id, count: f.count }))).toEqual([
      { id: 'low-voltage', count: 12 },
      { id: 'sensors', count: 10 },
      { id: 'instruments', count: 8 },
      { id: 'actuators', count: 8 },
    ])
    for (const family of DEVICE_PEDIA_FAMILIES) {
      expect(DEVICE_PEDIA_CATALOG.filter((entry) => entry.family === family.id)).toHaveLength(
        family.count,
      )
    }
    const totalFromFamilies = DEVICE_PEDIA_FAMILIES.reduce((acc, f) => acc + f.count, 0)
    expect(totalFromFamilies).toBe(DEVICE_PEDIA_CATALOG.length)

    const seenIds = new Set<string>()
    for (const entry of DEVICE_PEDIA_CATALOG) {
      expect(seenIds.has(entry.id)).toBe(false)
      seenIds.add(entry.id)

      expect(entry.name.trim().length).toBeGreaterThan(0)
      expect(entry.gbSymbol.trim().length).toBeGreaterThan(0)
      expect(entry.structureDesc.trim().length).toBeGreaterThan(10)
      expect(entry.applicationScope.trim().length).toBeGreaterThan(10)
      expect(entry.specsTable.length).toBeGreaterThanOrEqual(4)
      for (const row of entry.specsTable) {
        expect(row.label.trim().length).toBeGreaterThan(0)
        expect(row.value.trim().length).toBeGreaterThan(0)
      }

      expect(entry.terminals.length).toBeGreaterThanOrEqual(1)
      const seenTerminalIds = new Set<string>()
      for (const term of entry.terminals) {
        expect(seenTerminalIds.has(term.terminalId)).toBe(false)
        seenTerminalIds.add(term.terminalId)
        expect(VALID_TERM_RE.test(term.anchorName)).toBe(true)
        expect(term.anchorName).toBe(`TERM__${term.terminalId}`)
        expect(term.ratedCurrentAmps).toBeGreaterThan(0)
      }

      if (entry.supportsExplosion) {
        expect(entry.explosionParts.length).toBeGreaterThanOrEqual(3)
        for (const part of entry.explosionParts) {
          expect(VALID_PART_RE.test(part.nodeName)).toBe(true)
          expect(part.label.trim().length).toBeGreaterThan(0)
        }
      }
    }

    // Verify default entry (`contactor-ac`) and non-explodable partial entry (`terminal-block-xt`)
    expect(DEVICE_PEDIA_CATALOG.some((e) => e.id === 'contactor-ac' && e.supportsExplosion)).toBe(
      true,
    )
    expect(
      DEVICE_PEDIA_CATALOG.some((e) => e.id === 'terminal-block-xt' && !e.supportsExplosion),
    ).toBe(true)
  })
})
