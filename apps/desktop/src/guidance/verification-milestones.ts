import type { SerializedCircuitSnapshot } from '../worker/sim-protocol'

export interface VerificationMilestoneItem {
  readonly id: string
  readonly label: string
  readonly achieved: boolean
}

export interface E04RuntimeTracker {
  /** Whether KM1 was energized on the previous valid energized snapshot. */
  readonly prevKm1Energized: boolean
  /** Start button that initiated the current continuous KM1 run from rest. */
  readonly activeRunSource: 'sb12' | 'sb22' | null
  /** Stop button pressed while KM1 was running (handles multi-tick armature release delay). */
  readonly pendingStopSource: 'sb11' | 'sb21' | null
}

const INITIAL_E04_TRACKER: E04RuntimeTracker = {
  prevKm1Energized: false,
  activeRunSource: null,
  pendingStopSource: null,
}

export interface VerificationMilestonesState {
  readonly sceneId: string
  readonly items: readonly VerificationMilestoneItem[]
  readonly achievedCount: number
  readonly totalCount: number
  readonly allAchieved: boolean
  readonly e04Tracker?: E04RuntimeTracker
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

const E04_MILESTONE_DEFINITIONS: readonly { readonly id: string; readonly label: string }[] = [
  { id: 'e04_station_a_start', label: '甲地 SB12 独立启动' },
  { id: 'e04_station_a_stop', label: '甲地 SB11 可靠停机' },
  { id: 'e04_station_b_start', label: '乙地 SB22 独立启动' },
  { id: 'e04_station_b_stop', label: '乙地 SB21 可靠停机' },
]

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
  'E-06': [
    {
      id: 'e06_run',
      label: '启动运行（KM1 吸合 · M1 运转）',
      check: (snap) =>
        Boolean(snap.contactors['km1']?.energized) &&
        Math.abs(snap.motors['m1']?.rpm ?? 0) > 100 &&
        !snap.thermalRelays['fr1']?.tripped,
    },
    {
      id: 'e06_overload_trip',
      label: '过载保护脱扣（FR1 动作）',
      check: (snap, done) =>
        done.has('e06_run') && Boolean(snap.thermalRelays['fr1']?.tripped),
    },
    {
      id: 'e06_stop_and_fault_lamp',
      label: '保护停机与报警（M1 停转 · HL2 亮灯）',
      check: (snap, done) =>
        done.has('e06_overload_trip') &&
        Boolean(snap.thermalRelays['fr1']?.tripped) &&
        !snap.contactors['km1']?.energized &&
        Math.abs(snap.motors['m1']?.rpm ?? 0) < 30 &&
        Boolean(snap.lamps['hl2']?.lit),
    },
    {
      id: 'e06_reset',
      label: '复位恢复待机（FR1 复位 · HL2 熄灭）',
      check: (snap, done) =>
        done.has('e06_stop_and_fault_lamp') &&
        !snap.thermalRelays['fr1']?.tripped &&
        !snap.lamps['hl2']?.lit,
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
  if (sceneId === 'E-04') {
    const items: VerificationMilestoneItem[] = E04_MILESTONE_DEFINITIONS.map((def) => ({
      id: def.id,
      label: def.label,
      achieved: false,
    }))
    return {
      sceneId,
      items,
      achievedCount: 0,
      totalCount: items.length,
      allAchieved: false,
      e04Tracker: INITIAL_E04_TRACKER,
    }
  }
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

function advanceE04TwoStationMilestones(
  prev: VerificationMilestonesState,
  snap: SerializedCircuitSnapshot | null,
): VerificationMilestonesState {
  const prevTracker = prev.e04Tracker ?? INITIAL_E04_TRACKER
  if (!snap || !snap.mainPowerEnergized || snap.shortCircuitDetected) {
    // Power loss or short-circuit clears the in-flight run edge tracker without crediting a stop button
    if (
      prevTracker.prevKm1Energized ||
      prevTracker.activeRunSource !== null ||
      prevTracker.pendingStopSource !== null
    ) {
      return { ...prev, e04Tracker: INITIAL_E04_TRACKER }
    }
    return prev
  }
  if (prev.allAchieved) {
    return prev
  }

  const km1On = Boolean(snap.contactors['km1']?.energized)
  const sb12 = Boolean(snap.switchesPressed['sb12'])
  const sb22 = Boolean(snap.switchesPressed['sb22'])
  const sb11 = Boolean(snap.switchesPressed['sb11'])
  const sb21 = Boolean(snap.switchesPressed['sb21'])

  let nextActiveRunSource = prevTracker.activeRunSource
  let nextPendingStopSource = prevTracker.pendingStopSource
  const newlyAchieved = new Set<string>()

  if (!prevTracker.prevKm1Energized && km1On) {
    // Rising edge OFF -> ON: only the station button pressed from rest proves independent start
    if (sb12 && !sb22) {
      nextActiveRunSource = 'sb12'
      newlyAchieved.add('e04_station_a_start')
    } else if (sb22 && !sb12) {
      nextActiveRunSource = 'sb22'
      newlyAchieved.add('e04_station_b_start')
    } else {
      nextActiveRunSource = null
    }
    nextPendingStopSource = null
  } else if (prevTracker.prevKm1Energized && km1On) {
    // Continuous run: pressing the other station's start button does NOT prove independent start.
    // Record stop button press while energized to handle 15-20 ms armature drop hysteresis.
    if (sb11 && !sb21) {
      nextPendingStopSource = 'sb11'
    } else if (sb21 && !sb11) {
      nextPendingStopSource = 'sb21'
    }
  } else if (prevTracker.prevKm1Energized && !km1On) {
    // Falling edge ON -> OFF: credit the station stop button that actually dropped KM1
    if ((sb11 && !sb21) || (!sb21 && prevTracker.pendingStopSource === 'sb11')) {
      newlyAchieved.add('e04_station_a_stop')
    } else if ((sb21 && !sb11) || (!sb11 && prevTracker.pendingStopSource === 'sb21')) {
      newlyAchieved.add('e04_station_b_stop')
    }
    nextActiveRunSource = null
    nextPendingStopSource = null
  } else {
    nextActiveRunSource = null
    nextPendingStopSource = null
  }

  const trackerChanged =
    prevTracker.prevKm1Energized !== km1On ||
    prevTracker.activeRunSource !== nextActiveRunSource ||
    prevTracker.pendingStopSource !== nextPendingStopSource

  let itemsChanged = false
  const nextItems = prev.items.map((item) => {
    if (!item.achieved && newlyAchieved.has(item.id)) {
      itemsChanged = true
      return { ...item, achieved: true }
    }
    return item
  })

  if (!itemsChanged && !trackerChanged) {
    return prev
  }

  const nextTracker: E04RuntimeTracker = trackerChanged
    ? {
        prevKm1Energized: km1On,
        activeRunSource: nextActiveRunSource,
        pendingStopSource: nextPendingStopSource,
      }
    : prevTracker

  if (!itemsChanged) {
    return { ...prev, e04Tracker: nextTracker }
  }

  const achievedCount = nextItems.filter((item) => item.achieved).length
  return {
    sceneId: prev.sceneId,
    items: nextItems,
    achievedCount,
    totalCount: nextItems.length,
    allAchieved: nextItems.length > 0 && achievedCount >= nextItems.length,
    e04Tracker: nextTracker,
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
  if (prev.sceneId === 'E-04') {
    return advanceE04TwoStationMilestones(prev, snap)
  }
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
