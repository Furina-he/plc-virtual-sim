import type { MountedComponent, WireInstance } from '@plc-sim/core'
import type { MultimeterMode, MultimeterReading } from '@plc-sim/circuit-solver'

export type MeasurementVerdict = 'unmarked' | 'normal' | 'abnormal'

export interface TroubleshootingMeasurementEntry {
  readonly id: string
  readonly redTerminalKey: string
  readonly blackTerminalKey: string
  readonly pairLabel: string
  readonly mode: MultimeterMode
  readonly modeLabel: string
  readonly displayText: string
  readonly recordedAtIso: string
  readonly verdict: MeasurementVerdict
  /** Optional topology/power snapshot tag so post-repair re-measurements append as distinct rows. */
  readonly topologySignature?: string
  /** True when both probes touched the exact same terminal (self-short; not a branch reading). */
  readonly isSamePoint?: boolean
  /** Human-readable target hint resolved for pre-filling the troubleshooting ticket (never reveals fault answer). */
  readonly suggestedTargetId: string | null
  readonly suggestedTargetLabel: string | null
}

const MODE_LABELS: Readonly<Record<MultimeterMode, string>> = {
  OFF: '关闭',
  VAC: 'V~',
  VDC: 'V⎓',
  OHM: 'Ω',
  CONT: '通断',
}

export function formatTerminalKeyHuman(
  key: string,
  components: readonly MountedComponent[],
): string {
  const [compId, termId] = key.split(':')
  if (!compId) return key
  const comp = components.find((c) => c.id === compId)
  const des = comp?.designator ?? (compId === 'src' ? 'PWR' : compId.toUpperCase())
  return termId ? `${des}:${termId}` : des
}

/**
 * Resolves a neutral suspect target ID from a measured terminal pair so `[带入工单]`
 * pre-selects a valid component or connecting wire in the troubleshooting ticket WITHOUT
 * consulting or leaking any kernel fault truth (`feature-circuit-and-faults.md` F-305).
 */
export function resolveNeutralTargetFromPair(
  redKey: string,
  blackKey: string,
  components: readonly MountedComponent[],
  wires: readonly WireInstance[],
): { readonly targetId: string | null; readonly targetLabel: string | null } {
  const [rComp, rTerm] = redKey.split(':')
  const [bComp, bTerm] = blackKey.split(':')
  if (rComp && rTerm && bComp && bTerm) {
    // Check if there is a direct wire connecting the two measured terminals
    const directWire = wires.find(
      (w) =>
        (w.fromComponentId === rComp &&
          w.fromTerminalId === rTerm &&
          w.toComponentId === bComp &&
          w.toTerminalId === bTerm) ||
        (w.fromComponentId === bComp &&
          w.fromTerminalId === bTerm &&
          w.toComponentId === rComp &&
          w.toTerminalId === rTerm),
    )
    if (directWire) {
      const fromLbl = formatTerminalKeyHuman(`${directWire.fromComponentId}:${directWire.fromTerminalId}`, components)
      const toLbl = formatTerminalKeyHuman(`${directWire.toComponentId}:${directWire.toTerminalId}`, components)
      return {
        targetId: directWire.id,
        targetLabel: `导线：${fromLbl} → ${toLbl}`,
      }
    }
  }

  // Otherwise pick the non-source device (preferring red probe target)
  const candidateCompId =
    rComp && rComp !== 'src' ? rComp : bComp && bComp !== 'src' ? bComp : rComp ?? null
  if (!candidateCompId) return { targetId: null, targetLabel: null }
  const comp = components.find((c) => c.id === candidateCompId)
  return {
    targetId: candidateCompId,
    targetLabel: comp ? comp.designator : candidateCompId.toUpperCase(),
  }
}

const UNMARKED_SETTLE_WINDOW_MS = 1200

/**
 * Appends or refreshes an automatic multimeter measurement entry for troubleshooting mode.
 * Ignores OFF mode, missing probes, or fuse-blown error states.
 *
 * Anti-confusion guarantees:
 *  - Identical consecutive `(redKey, blackKey, mode, displayText, topologySignature)` polls
 *    at 10 Hz are deduplicated without spamming rows.
 *  - Once an entry is labeled (`normal` / `abnormal`), OR the circuit topology/power state
 *    changes, OR the reading changes after the initial settle window (1200 ms), a NEW
 *    `unmarked` row is prepended so pre-repair and post-repair readings never overwrite
 *    each other or inherit stale verdicts.
 */
export function appendMeasurementLog(
  prev: readonly TroubleshootingMeasurementEntry[],
  sample: {
    readonly redKey: string | null
    readonly blackKey: string | null
    readonly reading: MultimeterReading | null
    readonly components: readonly MountedComponent[]
    readonly wires: readonly WireInstance[]
    readonly topologySignature?: string
    readonly nowIso?: string
  },
): readonly TroubleshootingMeasurementEntry[] {
  const { redKey, blackKey, reading, components, wires } = sample
  if (!redKey || !blackKey || !reading) return prev
  if (reading.mode === 'OFF' || reading.fuseBlown || reading.errorCode) return prev

  const displayText = reading.displayText.trim()
  if (!displayText || displayText === '---' || displayText === 'OFF') return prev

  const nowIso = sample.nowIso ?? new Date().toISOString()
  const nowMs = Date.parse(nowIso)
  const head = prev[0]
  if (
    head &&
    head.redTerminalKey === redKey &&
    head.blackTerminalKey === blackKey &&
    head.mode === reading.mode
  ) {
    const sameTopology =
      (head.topologySignature ?? '') === (sample.topologySignature ?? '')
    if (head.displayText === displayText && sameTopology) {
      return prev
    }
    const headMs = Date.parse(head.recordedAtIso)
    const withinSettleWindow =
      Number.isFinite(nowMs) &&
      Number.isFinite(headMs) &&
      Math.abs(nowMs - headMs) <= UNMARKED_SETTLE_WINDOW_MS
    if (head.verdict === 'unmarked' && sameTopology && withinSettleWindow) {
      const updated: TroubleshootingMeasurementEntry = {
        ...head,
        displayText,
        recordedAtIso: nowIso,
      }
      return [updated, ...prev.slice(1)]
    }
  }

  const isSamePoint = redKey === blackKey
  const redHuman = formatTerminalKeyHuman(redKey, components)
  const blackHuman = formatTerminalKeyHuman(blackKey, components)
  const suggested = isSamePoint
    ? { targetId: null, targetLabel: null }
    : resolveNeutralTargetFromPair(redKey, blackKey, components, wires)
  const next: TroubleshootingMeasurementEntry = {
    id: `meas-${Number.isFinite(nowMs) ? nowMs : Date.now()}-${prev.length + 1}`,
    redTerminalKey: redKey,
    blackTerminalKey: blackKey,
    pairLabel: `${redHuman} ↔ ${blackHuman}`,
    mode: reading.mode,
    modeLabel: MODE_LABELS[reading.mode] ?? reading.mode,
    displayText,
    recordedAtIso: nowIso,
    verdict: 'unmarked',
    ...(sample.topologySignature !== undefined
      ? { topologySignature: sample.topologySignature }
      : {}),
    ...(isSamePoint ? { isSamePoint: true } : {}),
    suggestedTargetId: suggested.targetId,
    suggestedTargetLabel: suggested.targetLabel,
  }

  return [next, ...prev].slice(0, 30)
}

/**
 * Appends an explicit student-triggered measurement log entry (supports frozen `HOLD`
 * and `REL Δ` readings, even after probes have been lifted off the cabinet terminals).
 * Strictly neutral — never inspects or leaks kernel fault truth.
 */
export function appendManualDmmMeasurementLog(
  prev: readonly TroubleshootingMeasurementEntry[],
  sample: {
    readonly redKey: string | null
    readonly blackKey: string | null
    readonly mode: MultimeterMode
    readonly displayText: string
    readonly noteTag?: string | null
    readonly components: readonly MountedComponent[]
    readonly wires: readonly WireInstance[]
    readonly topologySignature?: string
    readonly nowIso?: string
  },
): readonly TroubleshootingMeasurementEntry[] {
  const { redKey, blackKey, mode, components, wires } = sample
  if (mode === 'OFF' || !redKey || !blackKey) return prev
  const displayText = sample.displayText.trim()
  if (
    !displayText ||
    displayText === '---' ||
    displayText === '---.-' ||
    displayText === '----' ||
    displayText === 'OFF' ||
    displayText.startsWith('FUSE')
  ) {
    return prev
  }

  const nowIso = sample.nowIso ?? new Date().toISOString()
  const nowMs = Date.parse(nowIso)
  const isSamePoint = redKey === blackKey
  const redHuman = formatTerminalKeyHuman(redKey, components)
  const blackHuman = formatTerminalKeyHuman(blackKey, components)
  const suggested = isSamePoint
    ? { targetId: null, targetLabel: null }
    : resolveNeutralTargetFromPair(redKey, blackKey, components, wires)
  const baseModeLabel = MODE_LABELS[mode] ?? mode
  const modeLabel = sample.noteTag ? `${baseModeLabel} · ${sample.noteTag}` : baseModeLabel
  const incomingTopo = sample.topologySignature ?? ''

  // Merge into an existing identical reading (e.g. auto-sampled row) instead of duplicating cards.
  // Normalize AC/DC wave glyphs (`0.0 V` vs `0.0 V~` / `0.0 V⎓`) so auto-sampled and manual formats match.
  const normalizeReadingText = (raw: string): string =>
    raw
      .replace(/[~\u2393]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  const normDisplay = normalizeReadingText(displayText)
  const dupIdx = prev.findIndex(
    (entry) =>
      entry.redTerminalKey === redKey &&
      entry.blackTerminalKey === blackKey &&
      entry.mode === mode &&
      normalizeReadingText(entry.displayText) === normDisplay &&
      (entry.topologySignature ?? '') === incomingTopo &&
      (!sample.noteTag || entry.modeLabel === modeLabel || entry.modeLabel === baseModeLabel),
  )
  if (dupIdx >= 0) {
    const existing = prev[dupIdx]!
    const merged: TroubleshootingMeasurementEntry = {
      ...existing,
      modeLabel,
      recordedAtIso: nowIso,
      ...(isSamePoint ? { isSamePoint: true, suggestedTargetId: null, suggestedTargetLabel: null } : {}),
    }
    const rest = [...prev.slice(0, dupIdx), ...prev.slice(dupIdx + 1)]
    return [merged, ...rest]
  }

  const next: TroubleshootingMeasurementEntry = {
    id: `meas-man-${Number.isFinite(nowMs) ? nowMs : Date.now()}-${prev.length + 1}`,
    redTerminalKey: redKey,
    blackTerminalKey: blackKey,
    pairLabel: `${redHuman} ↔ ${blackHuman}`,
    mode,
    modeLabel,
    displayText,
    recordedAtIso: nowIso,
    verdict: 'unmarked',
    ...(sample.topologySignature !== undefined
      ? { topologySignature: sample.topologySignature }
      : {}),
    ...(isSamePoint ? { isSamePoint: true } : {}),
    suggestedTargetId: suggested.targetId,
    suggestedTargetLabel: suggested.targetLabel,
  }

  return [next, ...prev].slice(0, 30)
}

export function setMeasurementEntryVerdict(
  entries: readonly TroubleshootingMeasurementEntry[],
  entryId: string,
  verdict: MeasurementVerdict,
): readonly TroubleshootingMeasurementEntry[] {
  return entries.map((e) => (e.id === entryId ? { ...e, verdict } : e))
}
