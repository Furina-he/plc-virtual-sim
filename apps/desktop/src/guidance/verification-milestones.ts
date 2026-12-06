import type { SerializedCircuitSnapshot } from '../worker/sim-protocol'

export interface VerificationMilestoneItem {
  readonly id: string
  readonly label: string
  readonly achieved: boolean
}

export interface VerificationMilestonesState {
  readonly sceneId: string
  readonly items: readonly VerificationMilestoneItem[]
  readonly achievedCount: number
  readonly totalCount: number
  readonly allAchieved: boolean
}

interface MilestoneRule {
  readonly id: string
  readonly label: string
  readonly check: (snap: SerializedCircuitSnapshot, alreadyAchievedIds: ReadonlySet<string>) => boolean
}

function isAnyDefaultOutputActive(snap: SerializedCircuitSnapshot): boolean {
  return (
    Object.values(snap.motors).some((m) => Math.abs(m.rpm) > 30) ||
    Object.values(snap.contactors).some((c) => c.energized) ||
    Object.values(snap.vfds).some((v) => v.outputFreqHz > 1)
  )
}

const SCENE_MILESTONE_RULES: Readonly<Record<string, readonly MilestoneRule[]>> = {
  'E-02': [
    {
      id: 'e02_jog',
      label: '按住 SB1 点动吸合运转',
      check: (snap) =>
        Boolean(snap.switchesPressed['sb1']) &&
        (Boolean(snap.contactors['km1']?.energized) || Math.abs(snap.motors['m1']?.rpm ?? 0) > 30),
    },
  ],
  'E-03': [
    {
      id: 'e03_m1_run',
      label: 'M1 启动运行',
      check: (snap) =>
        Boolean(snap.contactors['km1']?.energized) || Math.abs(snap.motors['m1']?.rpm ?? 0) > 30,
    },
    {
      id: 'e03_m2_seq',
      label: 'M2 顺序启动运行',
      check: (snap) => {
        const m1Active =
          Boolean(snap.contactors['km1']?.energized) || Math.abs(snap.motors['m1']?.rpm ?? 0) > 30
        const m2Active =
          Boolean(snap.contactors['km2']?.energized) || Math.abs(snap.motors['m2']?.rpm ?? 0) > 30
        return m1Active && m2Active
      },
    },
  ],
  'E-04': [
    {
      id: 'e04_station_a',
      label: '甲地 SB12 启动吸合',
      check: (snap) =>
        Boolean(snap.switchesPressed['sb12']) &&
        (Boolean(snap.contactors['km1']?.energized) || Math.abs(snap.motors['m1']?.rpm ?? 0) > 30),
    },
    {
      id: 'e04_station_b',
      label: '乙地 SB22 启动吸合',
      check: (snap) =>
        Boolean(snap.switchesPressed['sb22']) &&
        (Boolean(snap.contactors['km1']?.energized) || Math.abs(snap.motors['m1']?.rpm ?? 0) > 30),
    },
  ],
  'E-05': [
    {
      id: 'e05_forward',
      label: '正转（KM1 吸合 · M1 正转）',
      check: (snap) =>
        Boolean(snap.contactors['km1']?.energized) &&
        !snap.contactors['km2']?.energized &&
        (snap.motors['m1']?.rpm ?? 0) > 30,
    },
    {
      id: 'e05_reverse',
      label: '反转（KM2 吸合 · M1 反转）',
      check: (snap) =>
        Boolean(snap.contactors['km2']?.energized) &&
        !snap.contactors['km1']?.energized &&
        (snap.motors['m1']?.rpm ?? 0) < -30,
    },
  ],
  'E-07': [
    {
      id: 'e07_star',
      label: 'Y 启动（KM+KMY 吸合）',
      check: (snap) =>
        Boolean(snap.contactors['km']?.energized) &&
        Boolean(snap.contactors['kmy']?.energized) &&
        !snap.contactors['kmd']?.energized,
    },
    {
      id: 'e07_delta',
      label: '△ 切换（KM+KM△ 吸合）',
      check: (snap) =>
        Boolean(snap.contactors['km']?.energized) &&
        Boolean(snap.contactors['kmd']?.energized) &&
        !snap.contactors['kmy']?.energized,
    },
  ],
  'E-08': [
    {
      id: 'e08_run',
      label: 'KM1 正常运转',
      check: (snap) =>
        Boolean(snap.contactors['km1']?.energized) &&
        !snap.contactors['km2']?.energized &&
        Math.abs(snap.motors['m1']?.rpm ?? 0) > 30,
    },
    {
      id: 'e08_brake',
      label: 'KM2 直流能耗制动介入',
      check: (snap) => {
        const km2On = Boolean(snap.contactors['km2']?.energized)
        const km1Off = !snap.contactors['km1']?.energized
        const m1 = snap.motors['m1']
        const dcBrakeActive = !m1 || m1.dcBrakeCurrentA > 0.2
        return km2On && km1Off && dcBrakeActive
      },
    },
  ],
}

const DEFAULT_MILESTONE_RULES: readonly MilestoneRule[] = [
  {
    id: 'default_active',
    label: '有效吸合或运转输出',
    check: (snap) => isAnyDefaultOutputActive(snap),
  },
]

function rulesForScene(sceneId: string): readonly MilestoneRule[] {
  return SCENE_MILESTONE_RULES[sceneId] ?? DEFAULT_MILESTONE_RULES
}

export function createInitialVerificationMilestones(sceneId: string): VerificationMilestonesState {
  const rules = rulesForScene(sceneId)
  const items: VerificationMilestoneItem[] = rules.map((r) => ({
    id: r.id,
    label: r.label,
    achieved: false,
  }))
  return {
    sceneId,
    items,
    achievedCount: 0,
    totalCount: items.length,
    allAchieved: false,
  }
}

/**
 * Monotonically advances verification milestones (`false -> true`) under energized,
 * short-circuit-free operation. Returns the exact same `prev` reference when nothing changes.
 */
export function advanceVerificationMilestones(
  prev: VerificationMilestonesState,
  snap: SerializedCircuitSnapshot | null,
): VerificationMilestonesState {
  if (!snap || !snap.mainPowerEnergized || snap.shortCircuitDetected) {
    return prev
  }
  if (prev.allAchieved) {
    return prev
  }

  const rules = rulesForScene(prev.sceneId)
  const alreadyAchieved = new Set<string>()
  for (const item of prev.items) {
    if (item.achieved) alreadyAchieved.add(item.id)
  }

  let changed = false
  const nextItems: VerificationMilestoneItem[] = prev.items.map((item, idx) => {
    if (item.achieved) return item
    const rule = rules[idx]
    if (rule && rule.check(snap, alreadyAchieved)) {
      changed = true
      alreadyAchieved.add(item.id)
      return { ...item, achieved: true }
    }
    return item
  })

  if (!changed) {
    return prev
  }

  const achievedCount = nextItems.filter((item) => item.achieved).length
  return {
    sceneId: prev.sceneId,
    items: nextItems,
    achievedCount,
    totalCount: nextItems.length,
    allAchieved: nextItems.length > 0 && achievedCount >= nextItems.length,
  }
}
