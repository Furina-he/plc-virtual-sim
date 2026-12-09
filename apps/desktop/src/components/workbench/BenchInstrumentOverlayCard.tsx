import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  BenchMeterId,
  ConstructionMode,
  DmmBlackJack,
  DmmRedJack,
  PlcProject,
  WireInstance,
} from '@plc-sim/core'
import type { MultimeterMode, MultimeterReading } from '@plc-sim/circuit-solver'
import type { KeyboardFocusItem } from '@plc-sim/scene-3d'
import {
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardPlus,
  Crosshair,
  Gauge,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  PlugZap,
  Power,
  Radio,
  RotateCcw,
  Volume2,
  X,
} from 'lucide-react'
import { motion } from 'motion/react'
import { Combobox, type ComboboxOption } from '@/components/Combobox'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useModalHotkeyIsolation } from '@/lib/hotkeys'
import { cn } from '@/lib/utils'
import { useSimTelemetryStore } from '@/store/sim-telemetry-store'
import { validateDmmJacks } from '@/store/workbench-store'
import type { SerializedCircuitSnapshot } from '@/worker/sim-protocol'

export interface DmmRangeDefinition {
  readonly id: MultimeterMode
  readonly label: string
  readonly shortMode: string
  readonly title: string
  readonly dialDeg: number
  readonly fullScale: number
  readonly scaleKind: 'none' | 'linear' | 'log100k' | 'continuity'
  readonly ticks: readonly [string, string, string] | null
}

/**
 * Single source of truth for DMM range descriptions, full-scale spans, and analog bargraph ticks
 * so the rotary dial caption and LCD scale never contradict each other.
 */
export const DMM_RANGES: readonly DmmRangeDefinition[] = [
  {
    id: 'OFF',
    label: 'OFF',
    shortMode: 'OFF',
    title: '仪表关闭电源',
    dialDeg: -64,
    fullScale: 0,
    scaleKind: 'none',
    ticks: null,
  },
  {
    id: 'VAC',
    label: 'V~',
    shortMode: 'AC V',
    title: '交流电压 (True RMS · 0–500 V)',
    dialDeg: -32,
    fullScale: 500,
    scaleKind: 'linear',
    ticks: ['0', '250', '500 V'],
  },
  {
    id: 'VDC',
    label: 'V⎓',
    shortMode: 'DC V',
    title: '直流电压 (0–50 V DC)',
    dialDeg: 0,
    fullScale: 50,
    scaleKind: 'linear',
    ticks: ['0', '25', '50 V'],
  },
  {
    id: 'OHM',
    label: 'Ω',
    shortMode: 'OHM',
    title: '电阻测量 (0–100 kΩ · 严禁带电)',
    dialDeg: 32,
    fullScale: 100_000,
    scaleKind: 'log100k',
    ticks: ['0', '1k', '100 kΩ'],
  },
  {
    id: 'CONT',
    label: '通断',
    shortMode: 'CONT',
    title: '蜂鸣通断 (< 50 Ω 鸣响)',
    dialDeg: 64,
    fullScale: 50,
    scaleKind: 'continuity',
    ticks: ['开路', '50 Ω', '导通'],
  },
]

const DMM_RANGE_BY_ID: Readonly<Record<MultimeterMode, DmmRangeDefinition>> = Object.fromEntries(
  DMM_RANGES.map((r) => [r.id, r]),
) as Record<MultimeterMode, DmmRangeDefinition>

export function formatDeviceDesignator(project: PlcProject, compId: string): string {
  return project.components.find((c) => c.id === compId)?.designator ?? compId.toUpperCase()
}

export function formatWireHumanLabel(project: PlcProject, w: WireInstance): string {
  const fromDes = formatDeviceDesignator(project, w.fromComponentId)
  const toDes = formatDeviceDesignator(project, w.toComponentId)
  const tube = w.labelTube ? ` [${w.labelTube}]` : ''
  return `${fromDes}:${w.fromTerminalId} → ${toDes}:${w.toTerminalId}${tube}`
}

function formatTerminalKeyShort(
  project: PlcProject,
  terminals: readonly KeyboardFocusItem[],
  key: string | null,
): string {
  if (!key) return '表架'
  const hit = terminals.find((t) => t.id === key)
  if (hit) return hit.label
  const [cid, tid] = key.split(':')
  if (!cid || !tid) return key
  return `${formatDeviceDesignator(project, cid)} · ${tid}`
}

export function formatBenchDmmDisplay(
  reading: MultimeterReading | null,
  range: MultimeterMode,
  fuseBlownOverride: boolean,
  jackError: string | null,
): { readonly value: string; readonly unit: string } {
  if (range === 'OFF') return { value: 'OFF', unit: '' }
  if (fuseBlownOverride && (range === 'OHM' || range === 'CONT')) {
    return { value: 'FUSE', unit: 'ERR' }
  }
  if (jackError) {
    return { value: '----', unit: 'CHK' }
  }
  if (!reading) return { value: '---.-', unit: range === 'VAC' ? 'V~' : range === 'VDC' ? 'V' : 'Ω' }
  if (reading.fuseBlown && (range === 'OHM' || range === 'CONT')) {
    return { value: 'FUSE', unit: 'ERR' }
  }
  if (reading.numericValue === null || !Number.isFinite(reading.numericValue)) {
    const clean = reading.displayText.replace(/\s*(V~|V⎓|V|Ω|kΩ|MΩ)\s*$/i, '').trim()
    return { value: clean || 'OL', unit: reading.unit || '' }
  }
  if (range === 'VAC' || range === 'VDC') {
    return { value: reading.numericValue.toFixed(1), unit: range === 'VAC' ? 'V~' : 'V' }
  }
  if (reading.numericValue >= 1000) {
    return { value: (reading.numericValue / 1000).toFixed(2), unit: 'kΩ' }
  }
  return { value: reading.numericValue.toFixed(1), unit: 'Ω' }
}

export interface InstrumentBargraphSpec {
  readonly ratio: number
  readonly ticks: readonly [string, string, string] | null
  /** True when the normal scale is suppressed (OFF, FUSE ERR, or jack mismatch). */
  readonly hidden?: boolean
  readonly faultNote?: string
}

export interface DmmRelReference {
  readonly range: MultimeterMode
  readonly baseNumeric: number
  readonly baseDisplay: string
}

export interface DmmHoldSnapshot {
  readonly value: string
  readonly unit: string
  readonly range: MultimeterMode
  readonly numericValue: number | null
  readonly continuityBeep: boolean
  readonly redProbeKey: string | null
  readonly blackProbeKey: string | null
  readonly relActive: boolean
  readonly relRefText: string | null
  readonly bargraph: InstrumentBargraphSpec
}

export interface ClampHoldSnapshot {
  readonly value: string
  readonly effectiveAmps: number
  readonly wireId: string
  readonly wireLabel?: string
  readonly relActive: boolean
  readonly relRefText: string | null
}

export interface TachoHoldSnapshot {
  readonly rpm: number
  readonly motorId: string
  readonly motorDesignator?: string
  readonly dirLabel: string
}

export interface ResolvedDmmDisplay {
  readonly value: string
  readonly unit: string
  readonly numericValue: number | null
  readonly bargraph: InstrumentBargraphSpec
  readonly displayHold: boolean
  readonly relActive: boolean
  readonly relRefText: string | null
  readonly continuityBeep: boolean
  readonly canRel: boolean
  readonly canLog: boolean
  readonly logRedKey: string | null
  readonly logBlackKey: string | null
  readonly logRange: MultimeterMode
  readonly logDisplayText: string
  readonly logNoteTag: string | null
}

export function formatDmmDeltaDisplay(
  liveNumeric: number,
  ref: DmmRelReference,
): { readonly value: string; readonly unit: string; readonly deltaNumeric: number } {
  const delta = liveNumeric - ref.baseNumeric
  const absVal = Math.abs(delta) < 0.05 ? 0 : Math.abs(delta)
  const sign = absVal === 0 ? '' : delta > 0 ? '+' : '-'
  if (ref.range === 'VAC' || ref.range === 'VDC') {
    return {
      value: `${sign}${absVal.toFixed(1)}`,
      unit: ref.range === 'VAC' ? 'V~' : 'V',
      deltaNumeric: absVal === 0 ? 0 : delta,
    }
  }
  if (absVal >= 1000) {
    return {
      value: `${sign}${(absVal / 1000).toFixed(2)}`,
      unit: 'kΩ',
      deltaNumeric: absVal === 0 ? 0 : delta,
    }
  }
  return {
    value: `${sign}${absVal.toFixed(1)}`,
    unit: 'Ω',
    deltaNumeric: absVal === 0 ? 0 : delta,
  }
}

export function resolveDmmEffectiveDisplay(args: {
  readonly reading: MultimeterReading | null
  readonly range: MultimeterMode
  readonly fuseBlown: boolean
  readonly jackError: string | null
  readonly redProbeKey: string | null
  readonly blackProbeKey: string | null
  readonly holdSnapshot: DmmHoldSnapshot | null
  readonly relRef: DmmRelReference | null
}): ResolvedDmmDisplay {
  const {
    reading,
    range,
    fuseBlown,
    jackError,
    redProbeKey,
    blackProbeKey,
    holdSnapshot,
    relRef,
  } = args

  // Safety alarms (OFF / blown fuse / jack mismatch) always override HOLD/REL immediately
  const liveRaw = formatBenchDmmDisplay(reading, range, fuseBlown, jackError)
  const isBlocked = range === 'OFF' || fuseBlown || Boolean(jackError)
  if (isBlocked) {
    return {
      value: liveRaw.value,
      unit: liveRaw.unit,
      numericValue: null,
      bargraph: computeInstrumentBargraph({
        meterId: 'dmm',
        range,
        reading,
        fuseBlown,
        jackOk: !jackError,
        clampAmps: 0,
        tachoRpm: 0,
      }),
      displayHold: false,
      relActive: false,
      relRefText: null,
      continuityBeep: false,
      canRel: false,
      canLog: false,
      logRedKey: redProbeKey,
      logBlackKey: blackProbeKey,
      logRange: range,
      logDisplayText: '',
      logNoteTag: null,
    }
  }

  if (holdSnapshot && holdSnapshot.range === range) {
    const noteParts: string[] = ['HOLD']
    if (holdSnapshot.relActive) noteParts.push('REL Δ')
    const logDisplay = `${holdSnapshot.value}${holdSnapshot.unit ? ` ${holdSnapshot.unit}` : ''}`
    const canLog =
      Boolean(holdSnapshot.redProbeKey && holdSnapshot.blackProbeKey) &&
      holdSnapshot.value !== '---.-' &&
      holdSnapshot.value !== '----' &&
      holdSnapshot.value !== 'OFF'
    return {
      value: holdSnapshot.value,
      unit: holdSnapshot.unit,
      numericValue: holdSnapshot.numericValue,
      bargraph: holdSnapshot.bargraph,
      displayHold: true,
      relActive: holdSnapshot.relActive,
      relRefText: holdSnapshot.relRefText,
      continuityBeep: holdSnapshot.continuityBeep,
      canRel: false,
      canLog,
      logRedKey: holdSnapshot.redProbeKey,
      logBlackKey: holdSnapshot.blackProbeKey,
      logRange: holdSnapshot.range,
      logDisplayText: logDisplay,
      logNoteTag: noteParts.join(' · '),
    }
  }

  const liveNumeric =
    reading?.numericValue !== null &&
    reading?.numericValue !== undefined &&
    Number.isFinite(reading.numericValue)
      ? reading.numericValue
      : null

  const activeRel = relRef && relRef.range === range ? relRef : null
  if (activeRel && liveNumeric !== null) {
    const deltaRes = formatDmmDeltaDisplay(liveNumeric, activeRel)
    const bargraph = computeInstrumentBargraph({
      meterId: 'dmm',
      range,
      reading: reading ? { ...reading, numericValue: Math.abs(deltaRes.deltaNumeric) } : null,
      fuseBlown: false,
      jackOk: true,
      clampAmps: 0,
      tachoRpm: 0,
    })
    const logDisplay = `${deltaRes.value}${deltaRes.unit ? ` ${deltaRes.unit}` : ''}`
    return {
      value: deltaRes.value,
      unit: deltaRes.unit,
      numericValue: deltaRes.deltaNumeric,
      bargraph,
      displayHold: false,
      relActive: true,
      relRefText: activeRel.baseDisplay,
      continuityBeep: Boolean(reading?.continuityBeep),
      canRel: true,
      canLog: Boolean(redProbeKey && blackProbeKey),
      logRedKey: redProbeKey,
      logBlackKey: blackProbeKey,
      logRange: range,
      logDisplayText: logDisplay,
      logNoteTag: 'REL Δ',
    }
  }

  const bargraph = computeInstrumentBargraph({
    meterId: 'dmm',
    range,
    reading,
    fuseBlown: false,
    jackOk: true,
    clampAmps: 0,
    tachoRpm: 0,
  })
  const logDisplay = `${liveRaw.value}${liveRaw.unit ? ` ${liveRaw.unit}` : ''}`
  const validDisplay =
    Boolean(reading) &&
    liveRaw.value !== '---.-' &&
    liveRaw.value !== '----' &&
    liveRaw.value !== 'OFF'
  return {
    value: liveRaw.value,
    unit: liveRaw.unit,
    numericValue: liveNumeric,
    bargraph,
    displayHold: false,
    relActive: Boolean(activeRel),
    relRefText: activeRel ? activeRel.baseDisplay : null,
    continuityBeep: Boolean(reading?.continuityBeep),
    canRel: liveNumeric !== null,
    canLog: validDisplay && Boolean(redProbeKey && blackProbeKey),
    logRedKey: redProbeKey,
    logBlackKey: blackProbeKey,
    logRange: range,
    logDisplayText: logDisplay,
    logNoteTag: activeRel ? 'REL Δ' : null,
  }
}

export function resolveClampEffectiveDisplay(args: {
  readonly liveAmps: number
  readonly holdSnapshot: ClampHoldSnapshot | null
  readonly relRefAmps: number | null
}): {
  readonly value: string
  readonly effectiveAmps: number
  readonly displayHold: boolean
  readonly relActive: boolean
  readonly relRefText: string | null
  readonly bargraph: InstrumentBargraphSpec
} {
  if (args.holdSnapshot) {
    return {
      value: args.holdSnapshot.value,
      effectiveAmps: args.holdSnapshot.effectiveAmps,
      displayHold: true,
      relActive: args.holdSnapshot.relActive,
      relRefText: args.holdSnapshot.relRefText,
      bargraph: computeInstrumentBargraph({
        meterId: 'clamp',
        range: 'VAC',
        reading: null,
        fuseBlown: false,
        jackOk: true,
        clampAmps: Math.abs(args.holdSnapshot.effectiveAmps),
        tachoRpm: 0,
      }),
    }
  }
  if (args.relRefAmps !== null) {
    const delta = args.liveAmps - args.relRefAmps
    const absVal = Math.abs(delta) < 0.005 ? 0 : Math.abs(delta)
    const sign = absVal === 0 ? '' : delta > 0 ? '+' : '-'
    return {
      value: `${sign}${absVal.toFixed(2)}`,
      effectiveAmps: absVal === 0 ? 0 : delta,
      displayHold: false,
      relActive: true,
      relRefText: `${args.relRefAmps.toFixed(2)} A`,
      bargraph: computeInstrumentBargraph({
        meterId: 'clamp',
        range: 'VAC',
        reading: null,
        fuseBlown: false,
        jackOk: true,
        clampAmps: absVal,
        tachoRpm: 0,
      }),
    }
  }
  return {
    value: args.liveAmps.toFixed(2),
    effectiveAmps: args.liveAmps,
    displayHold: false,
    relActive: false,
    relRefText: null,
    bargraph: computeInstrumentBargraph({
      meterId: 'clamp',
      range: 'VAC',
      reading: null,
      fuseBlown: false,
      jackOk: true,
      clampAmps: Math.abs(args.liveAmps),
      tachoRpm: 0,
    }),
  }
}

export function resolveTachoEffectiveDisplay(args: {
  readonly liveRpm: number
  readonly liveDirLabel: string
  readonly holdSnapshot: TachoHoldSnapshot | null
}): {
  readonly value: string
  readonly effectiveRpm: number
  readonly dirLabel: string
  readonly displayHold: boolean
  readonly bargraph: InstrumentBargraphSpec
} {
  const effectiveRpm = args.holdSnapshot ? args.holdSnapshot.rpm : args.liveRpm
  const dirLabel = args.holdSnapshot ? args.holdSnapshot.dirLabel : args.liveDirLabel
  return {
    value: String(Math.round(Math.abs(effectiveRpm))).padStart(4, '0'),
    effectiveRpm,
    dirLabel,
    displayHold: Boolean(args.holdSnapshot),
    bargraph: computeInstrumentBargraph({
      meterId: 'tacho',
      range: 'VAC',
      reading: null,
      fuseBlown: false,
      jackOk: true,
      clampAmps: 0,
      tachoRpm: Math.abs(effectiveRpm),
    }),
  }
}

export function computeInstrumentBargraph(args: {
  readonly meterId: BenchMeterId
  readonly range: MultimeterMode
  readonly reading: MultimeterReading | null
  readonly fuseBlown: boolean
  readonly jackOk: boolean
  readonly clampAmps: number
  readonly tachoRpm: number
}): InstrumentBargraphSpec {
  if (args.meterId === 'clamp') {
    return {
      ratio: Math.max(0, Math.min(1, args.clampAmps / 20)),
      ticks: ['0', '10', '20 A'],
    }
  }
  if (args.meterId === 'tacho') {
    return {
      ratio: Math.max(0, Math.min(1, args.tachoRpm / 3000)),
      ticks: ['0', '1500', '3000 rpm'],
    }
  }
  if (args.range === 'OFF' || args.fuseBlown || !args.jackOk) {
    return {
      ratio: 0,
      ticks: null,
      hidden: true,
      faultNote: args.fuseBlown
        ? '熔断保护已触发 · 请先断电或移开表笔再更换熔断器'
        : !args.jackOk
          ? '插孔校验未通过 · 请将红笔插入 VΩ、黑笔插入 COM'
          : '仪表已关闭电源',
    }
  }
  const spec = DMM_RANGE_BY_ID[args.range]
  const val = args.reading?.numericValue
  if (spec.scaleKind === 'linear' && spec.fullScale > 0) {
    const r =
      val !== null && val !== undefined && Number.isFinite(val)
        ? Math.abs(val) / spec.fullScale
        : 0
    return { ratio: Math.max(0, Math.min(1, r)), ticks: spec.ticks }
  }
  if (spec.scaleKind === 'continuity') {
    return {
      ratio: args.reading?.continuityBeep ? 1 : 0,
      ticks: spec.ticks,
    }
  }
  if (spec.scaleKind === 'log100k') {
    if (val === null || val === undefined || !Number.isFinite(val)) {
      return { ratio: 0, ticks: spec.ticks }
    }
    const logRatio = Math.log10(Math.max(0, val) + 1) / Math.log10(spec.fullScale + 1)
    return { ratio: Math.max(0, Math.min(1, logRatio)), ticks: spec.ticks }
  }
  return { ratio: 0, ticks: null, hidden: true }
}

interface PrecisionLcdScreenProps {
  readonly tone: 'lcd' | 'tacho' | 'error' | 'warning'
  readonly size: 'compact' | 'large'
  readonly modeLabel: string
  readonly statusTag: string
  readonly showBeepIcon?: boolean
  readonly showHoldBadge?: boolean
  readonly showRelBadge?: boolean
  readonly showPinBadge?: boolean
  readonly value: string
  readonly ghostMask: string
  readonly unit: string
  readonly bargraph: InstrumentBargraphSpec
  readonly footerLeft: string
  readonly footerRight?: string
  readonly testId?: string
}

function PrecisionLcdScreen({
  tone,
  size,
  modeLabel,
  statusTag,
  showBeepIcon = false,
  showHoldBadge = false,
  showRelBadge = false,
  showPinBadge = false,
  value,
  ghostMask,
  unit,
  bargraph,
  footerLeft,
  footerRight,
  testId,
}: PrecisionLcdScreenProps) {
  const segCount = size === 'large' ? 30 : 20
  const litSegs = Math.round(bargraph.ratio * segCount)

  const frameClass =
    tone === 'error'
      ? 'border-[var(--signal-err)] bg-[var(--meter-err-bg)]'
      : tone === 'warning'
        ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)]'
        : tone === 'tacho'
          ? 'border-[var(--meter-tacho-border)] bg-[var(--meter-tacho-bg)]'
          : 'border-[var(--meter-lcd-border)] bg-[var(--meter-lcd-bg)]'

  const fgClass =
    tone === 'error'
      ? 'text-[var(--meter-err-fg)]'
      : tone === 'warning'
        ? 'text-[var(--signal-warn-text)]'
        : tone === 'tacho'
          ? 'text-[var(--meter-tacho-fg)]'
          : 'text-[var(--meter-lcd-fg)]'

  const mutedClass =
    tone === 'error'
      ? 'text-[var(--meter-err-muted)]'
      : tone === 'warning'
        ? 'text-[var(--signal-warn-text)]'
        : tone === 'tacho'
          ? 'text-[var(--meter-tacho-muted)]'
          : 'text-[var(--meter-lcd-muted)]'

  const ghostClass =
    tone === 'tacho'
      ? 'text-[var(--meter-tacho-ghost)]'
      : tone === 'error' || tone === 'warning'
        ? 'text-transparent'
        : 'text-[var(--meter-lcd-ghost)]'

  const barTrackClass =
    tone === 'tacho'
      ? 'bg-[var(--meter-tacho-ghost)]'
      : tone === 'warning'
        ? 'bg-[var(--signal-warn-border)]/35'
        : 'bg-[var(--meter-lcd-bar-track)]'

  const barFillClass =
    tone === 'error'
      ? 'bg-[var(--meter-err-fg)]'
      : tone === 'warning'
        ? 'bg-[var(--signal-warn)]'
        : tone === 'tacho'
          ? 'bg-[var(--meter-tacho-fg)]'
          : 'bg-[var(--meter-lcd-bar-fill)]'

  return (
    <div
      className={cn(
        'flex flex-col gap-1.5 rounded-md border shadow-inner',
        size === 'large' ? 'border-2 px-4 py-3' : 'px-2.5 py-2',
        frameClass,
      )}
    >
      {/* Top LCD Annunciator Strip */}
      <div className="flex items-center justify-between gap-1.5 text-xs">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={cn(
              'mono truncate rounded-sm border px-1.5 py-0.5 text-xs leading-none font-semibold',
              tone === 'error'
                ? 'border-[var(--meter-err-muted)]/50 text-[var(--meter-err-fg)]'
                : tone === 'warning'
                  ? 'border-[var(--signal-warn-border)] text-[var(--signal-warn-text)]'
                  : tone === 'tacho'
                    ? 'border-[var(--meter-tacho-border)] text-[var(--meter-tacho-muted)]'
                    : 'border-[var(--meter-lcd-border)] text-[var(--meter-lcd-fg)]',
            )}
          >
            {modeLabel}
          </span>
          {showHoldBadge && (
            <span
              data-testid="lcd-hold-badge"
              className={cn(
                'mono inline-flex items-center gap-0.5 rounded-sm px-1.5 py-0.5 text-xs leading-none font-bold',
                tone === 'tacho'
                  ? 'bg-[var(--meter-tacho-fg)] text-[var(--meter-tacho-bg)]'
                  : 'bg-[var(--meter-lcd-fg)] text-[var(--meter-lcd-bg)]',
              )}
            >
              <Pause className="size-2.5" />
              <span>HOLD</span>
            </span>
          )}
          {showRelBadge && (
            <span
              data-testid="lcd-rel-badge"
              className={cn(
                'mono inline-flex items-center rounded-sm border px-1.5 py-0.5 text-xs leading-none font-bold',
                tone === 'tacho'
                  ? 'border-[var(--meter-tacho-fg)] text-[var(--meter-tacho-fg)]'
                  : 'border-[var(--meter-lcd-fg)] text-[var(--meter-lcd-fg)]',
              )}
            >
              REL Δ
            </span>
          )}
          {showPinBadge && !showHoldBadge && !showRelBadge && (
            <span
              className={cn(
                'mono inline-flex items-center gap-0.5 rounded-sm border px-1 py-0.5 text-xs leading-none font-semibold',
                tone === 'tacho'
                  ? 'border-[var(--meter-tacho-border)] text-[var(--meter-tacho-muted)]'
                  : 'border-[var(--meter-lcd-border)] text-[var(--meter-lcd-fg)]',
              )}
            >
              <Lock className="size-2.5" />
              <span>夹持</span>
            </span>
          )}
        </div>
        <span className={cn('mono flex shrink-0 items-center gap-1 text-xs font-medium', mutedClass)}>
          {showBeepIcon && <Volume2 className="size-3.5" />}
          <span>{statusTag}</span>
        </span>
      </div>

      {/* Main DSEG7 Readout with Authentic Ghosted 8888.8 Underlay */}
      <div className="flex items-baseline justify-end gap-2 py-0.5" data-testid={testId}>
        <div className="relative inline-grid place-items-end">
          <span
            aria-hidden="true"
            className={cn(
              'lcd-font col-start-1 row-start-1 leading-none tracking-wider select-none',
              size === 'large' ? 'text-5xl' : 'text-[28px]',
              ghostClass,
            )}
          >
            {ghostMask}
          </span>
          <span
            className={cn(
              'lcd-font col-start-1 row-start-1 leading-none tracking-wider',
              size === 'large' ? 'text-5xl' : 'text-[28px]',
              fgClass,
            )}
          >
            {value}
          </span>
        </div>
        {unit && (
          <span
            className={cn(
              'mono shrink-0 font-bold',
              size === 'large' ? 'min-w-[44px] text-lg' : 'min-w-[26px] text-xs',
              mutedClass,
            )}
          >
            {unit}
          </span>
        )}
      </div>

      {/* Live Segmented Analog Bargraph (hidden on FUSE ERR / OFF / Jack mismatch so bogus voltage ticks never show) */}
      {bargraph.hidden || !bargraph.ticks ? (
        <div
          className={cn(
            'mono flex items-center justify-center rounded-xs border border-dashed px-2 py-1 text-xs leading-none opacity-90',
            tone === 'error'
              ? 'border-[var(--meter-err-muted)]/40 text-[var(--meter-err-muted)]'
              : 'border-current/25',
            mutedClass,
          )}
          data-testid="dmm-bargraph-suppressed"
        >
          {bargraph.faultNote ?? '量程刻度已关闭'}
        </div>
      ) : (
        <div className="flex flex-col gap-0.5 pt-0.5" aria-hidden="true" data-testid="dmm-bargraph-scale">
          <div className="flex items-end gap-[2px]">
            {Array.from({ length: segCount }, (_, idx) => {
              const isMajor = idx === 0 || idx === segCount - 1 || idx === Math.floor(segCount / 2) || idx % 5 === 0
              const isLit = idx < litSegs
              return (
                <span
                  key={idx}
                  className={cn(
                    'flex-1 rounded-[1px]',
                    size === 'large' ? (isMajor ? 'h-3' : 'h-2') : isMajor ? 'h-2.5' : 'h-1.5',
                    isLit ? barFillClass : barTrackClass,
                  )}
                />
              )
            })}
          </div>
          <div className={cn('mono flex items-center justify-between text-xs leading-none opacity-85', mutedClass)}>
            <span>{bargraph.ticks[0]}</span>
            <span>{bargraph.ticks[1]}</span>
            <span>{bargraph.ticks[2]}</span>
          </div>
        </div>
      )}

      {/* Bottom Live Connection / Target Strip */}
      <div
        className={cn(
          'mono flex items-center justify-between gap-2 border-t pt-1 text-xs',
          tone === 'tacho'
            ? 'border-[var(--meter-tacho-border)]/70'
            : tone === 'error'
              ? 'border-[var(--meter-err-muted)]/30'
              : tone === 'warning'
                ? 'border-[var(--signal-warn-border)]/60'
                : 'border-[var(--meter-lcd-border)]/80',
          mutedClass,
        )}
      >
        <span className="truncate">{footerLeft}</span>
        {footerRight && <span className="shrink-0 opacity-90">{footerRight}</span>}
      </div>
    </div>
  )
}

interface ShroudedJackBayProps {
  readonly constructionMode: ConstructionMode
  readonly dmmRedJack: DmmRedJack
  readonly dmmBlackJack: DmmBlackJack
  readonly jackOk: boolean
  readonly onSetDmmJacks: (patch: { redJack?: DmmRedJack; blackJack?: DmmBlackJack }) => void
  readonly large?: boolean
}

function ShroudedJackBay({
  constructionMode,
  dmmRedJack,
  dmmBlackJack,
  jackOk,
  onSetDmmJacks,
  large = false,
}: ShroudedJackBayProps) {
  const ports: readonly {
    id: 'A10' | 'COM' | 'V_OHM'
    label: string
    sub: string
    plugged: boolean
    ringVar: string
    danger?: boolean
    onClick: () => void
  }[] = [
    {
      id: 'A10',
      label: '10A',
      sub: dmmRedJack === 'A10' ? '红笔' : '未插',
      plugged: dmmRedJack === 'A10',
      ringVar: 'var(--meter-jack-amber)',
      danger: dmmRedJack === 'A10',
      onClick: () => onSetDmmJacks({ redJack: dmmRedJack === 'A10' ? 'UNPLUGGED' : 'A10' }),
    },
    {
      id: 'COM',
      label: 'COM',
      sub: dmmBlackJack === 'COM' ? '黑笔' : '未插',
      plugged: dmmBlackJack === 'COM',
      ringVar: 'var(--meter-jack-com)',
      onClick: () => onSetDmmJacks({ blackJack: dmmBlackJack === 'COM' ? 'UNPLUGGED' : 'COM' }),
    },
    {
      id: 'V_OHM',
      label: 'VΩ',
      sub: dmmRedJack === 'V_OHM' ? '红笔' : '未插',
      plugged: dmmRedJack === 'V_OHM',
      ringVar: 'var(--meter-jack-red)',
      onClick: () => onSetDmmJacks({ redJack: dmmRedJack === 'V_OHM' ? 'UNPLUGGED' : 'V_OHM' }),
    },
  ]

  return (
    <div
      className="flex flex-col gap-1.5 rounded-md border border-border bg-[var(--meter-bezel-bg)] p-2"
      data-testid="dmm-jack-bar"
    >
      <div className="flex items-center justify-between gap-1 text-xs">
        <span className="font-medium text-muted-foreground">
          插孔（{constructionMode === 'strict' ? '规范校验' : '自动就绪'}）
        </span>
        {!jackOk ? (
          <Button
            type="button"
            size="xs"
            variant="default"
            className="h-5 gap-1 px-1.5 text-xs"
            onClick={() => onSetDmmJacks({ redJack: 'V_OHM', blackJack: 'COM' })}
          >
            <PlugZap className="size-3" />
            <span>正确插接</span>
          </Button>
        ) : (
          <span className="mono text-xs text-muted-foreground">CAT III 600V</span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {ports.map((port) => (
          <Button
            key={port.id}
            type="button"
            size="xs"
            variant={port.danger ? 'destructive' : port.plugged ? 'secondary' : 'outline'}
            aria-pressed={port.plugged}
            className={cn(
              'mono flex flex-col items-center justify-center gap-1 px-1 text-xs',
              large ? 'h-14 py-1.5' : 'h-11 py-1',
            )}
            onClick={port.onClick}
          >
            <span className="flex items-center gap-1.5">
              {/* Physical shrouded banana socket visual */}
              <span
                aria-hidden="true"
                className="inline-flex size-4 shrink-0 items-center justify-center rounded-full border-2 bg-background"
                style={{ borderColor: port.ringVar }}
              >
                <span
                  className="size-2 rounded-full"
                  style={{
                    backgroundColor: port.plugged ? port.ringVar : 'transparent',
                  }}
                />
              </span>
              <span className="font-semibold">{port.label}</span>
            </span>
            <span className="text-xs leading-none opacity-80">{port.sub}</span>
          </Button>
        ))}
      </div>
    </div>
  )
}

interface PrecisionRotaryDialProps {
  readonly meterRange: MultimeterMode
  readonly onSetMeterRange: (range: MultimeterMode) => void
}

function PrecisionRotaryDial({ meterRange, onSetMeterRange }: PrecisionRotaryDialProps) {
  const activeSpec = DMM_RANGES.find((r) => r.id === meterRange) ?? DMM_RANGES[1]!
  const stopPositions: readonly { id: MultimeterMode; left: string; top: string }[] = [
    { id: 'OFF', left: '14%', top: '34%' },
    { id: 'VAC', left: '28%', top: '10%' },
    { id: 'VDC', left: '50%', top: '4%' },
    { id: 'OHM', left: '72%', top: '10%' },
    { id: 'CONT', left: '86%', top: '34%' },
  ]

  return (
    <div className="flex flex-col items-center justify-between gap-2 rounded-md border border-border bg-[var(--meter-bezel-bg)] p-2.5">
      <div className="flex w-full items-center justify-between text-xs">
        <span className="font-medium text-foreground">量程拨盘</span>
        <span className="mono text-xs font-semibold text-primary">{activeSpec.shortMode}</span>
      </div>

      <div className="relative h-[168px] w-[196px]">
        {/* Precision SVG Dial Faceplate & Smoothly Rotating Pointer Knob */}
        <svg
          viewBox="0 0 196 168"
          className="pointer-events-none h-full w-full"
          aria-hidden="true"
        >
          {/* Outer detent track */}
          <circle
            cx="98"
            cy="104"
            r="52"
            fill="none"
            stroke="var(--border)"
            strokeWidth="2"
          />
          {/* Color-coded function arc segments along upper dial rim */}
          <path
            d="M 55 75 A 52 52 0 0 1 82 54"
            fill="none"
            stroke="var(--meter-jack-amber)"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M 88 53 A 52 52 0 0 1 108 53"
            fill="none"
            stroke="var(--primary)"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M 114 54 A 52 52 0 0 1 141 75"
            fill="none"
            stroke="var(--signal-ok)"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          {/* 5 Radial Detent Ticks */}
          {DMM_RANGES.map((r) => {
            const rad = ((r.dialDeg - 90) * Math.PI) / 180
            const x1 = 98 + Math.cos(rad) * 44
            const y1 = 104 + Math.sin(rad) * 44
            const x2 = 98 + Math.cos(rad) * 54
            const y2 = 104 + Math.sin(rad) * 54
            const isAct = r.id === meterRange
            return (
              <line
                key={r.id}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={isAct ? 'var(--primary)' : 'var(--muted-foreground)'}
                strokeWidth={isAct ? 3 : 1.6}
                strokeLinecap="round"
              />
            )
          })}

          {/* Machined Rotary Knob Body */}
          <circle
            cx="98"
            cy="104"
            r="38"
            fill="var(--card)"
            stroke="var(--border)"
            strokeWidth="2"
          />
          <circle
            cx="98"
            cy="104"
            r="32"
            fill="var(--muted)"
            stroke="var(--border)"
            strokeWidth="1"
          />

          {/* Smoothly Rotating Pointer Ridge centered at knob origin (0,0) */}
          <g transform="translate(98, 104)">
            <motion.g
              initial={false}
              animate={{ rotate: activeSpec.dialDeg }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            >
              <rect
                x="-6"
                y="-35"
                width="12"
                height="68"
                rx="6"
                fill="var(--foreground)"
                opacity="0.16"
              />
              <rect
                x="-4"
                y="-34"
                width="8"
                height="64"
                rx="4"
                fill="var(--card)"
                stroke="var(--border)"
                strokeWidth="1.2"
              />
              <polygon points="0,-34 -5,-23 5,-23" fill="var(--primary)" />
              <circle cx="0" cy="0" r="5" fill="var(--border)" />
            </motion.g>
          </g>
        </svg>

        {/* Accessible shadcn Button Stop Targets around Dial Perimeter */}
        {stopPositions.map((pos) => {
          const spec = DMM_RANGES.find((r) => r.id === pos.id)!
          const active = meterRange === spec.id
          return (
            <Tooltip key={spec.id}>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant={active ? 'default' : 'outline'}
                  aria-pressed={active}
                  className="mono absolute h-6 min-w-[34px] -translate-x-1/2 -translate-y-1/2 px-1.5 text-xs font-semibold"
                  style={{ left: pos.left, top: pos.top }}
                  onClick={() => onSetMeterRange(spec.id)}
                >
                  {spec.label}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">{spec.title}</TooltipContent>
            </Tooltip>
          )
        })}
      </div>

      <span className="text-center text-xs text-muted-foreground">{activeSpec.title}</span>
    </div>
  )
}

export interface BenchInstrumentOverlayCardProps {
  readonly activeMeterId: BenchMeterId
  readonly collapsed: boolean
  readonly zoomModalOpen: boolean
  readonly activeProject: PlcProject
  readonly wires: readonly WireInstance[]
  readonly simSnap?: SerializedCircuitSnapshot | null
  readonly constructionMode: ConstructionMode
  readonly terminals: readonly KeyboardFocusItem[]
  readonly focusedAnchor: KeyboardFocusItem | null
  readonly meterRange: MultimeterMode
  readonly meterReading: MultimeterReading | null
  readonly dmmRedJack: DmmRedJack
  readonly dmmBlackJack: DmmBlackJack
  readonly redProbeKey: string | null
  readonly blackProbeKey: string | null
  readonly probePinned: boolean
  readonly clampWireId: string
  readonly tachoMotorId: string
  readonly isTroubleshootingMode?: boolean
  readonly dmmHold?: DmmHoldSnapshot | null
  readonly dmmRelRef?: DmmRelReference | null
  readonly clampHold?: ClampHoldSnapshot | null
  readonly clampRelRef?: number | null
  readonly tachoHold?: TachoHoldSnapshot | null
  readonly onSwitchMeter: (meterId: BenchMeterId) => void
  readonly onToggleCollapsed: () => void
  readonly onSetZoomModalOpen: (open: boolean) => void
  readonly onClose: () => void
  readonly onFocus3dMeter: (meterId: BenchMeterId) => void
  readonly onReturnProbesToHolster: () => void
  readonly onPowerOffAll: () => void
  readonly onSetMeterRange: (range: MultimeterMode) => void
  readonly onSetDmmJacks: (patch: { redJack?: DmmRedJack; blackJack?: DmmBlackJack }) => void
  readonly onSetRedProbe: (key: string | null) => void
  readonly onSetBlackProbe: (key: string | null) => void
  readonly onToggleProbePinned: () => void
  readonly onToggleDmmHold?: () => void
  readonly onToggleDmmRel?: () => void
  readonly onManualLogDmm?: () => void
  readonly onToggleClampHold?: () => void
  readonly onToggleClampRel?: () => void
  readonly onToggleTachoHold?: () => void
  readonly onResetMultimeterFuse: () => void
  readonly onSelectClampWire: (wireId: string) => void
  readonly onSelectTachoMotor: (motorId: string) => void
}

/**
 * Scheme B Diegetic 3D Bench Instrument Synchronized Corner Readout Card (`ADR-009` / `R9c`).
 *
 * Anchored top-right directly beneath the single-row 3D toolbar (leaving bottom-right clear for `sonner`).
 */
export function BenchInstrumentOverlayCard(props: BenchInstrumentOverlayCardProps) {
  const [fallbackOpen, setFallbackOpen] = useState(false)
  const [justLogged, setJustLogged] = useState(false)
  const logConfirmTimerRef = useRef<number | null>(null)
  const storeSnap = useSimTelemetryStore((s) => (props.simSnap === undefined ? s.uiSnapshot : null))
  const simSnap = props.simSnap !== undefined ? props.simSnap : storeSnap

  useModalHotkeyIsolation(props.zoomModalOpen)

  useEffect(
    () => () => {
      if (logConfirmTimerRef.current !== null) {
        window.clearTimeout(logConfirmTimerRef.current)
      }
    },
    [],
  )

  const triggerManualLog = () => {
    if (!props.onManualLogDmm) return
    props.onManualLogDmm()
    setJustLogged(true)
    if (logConfirmTimerRef.current !== null) {
      window.clearTimeout(logConfirmTimerRef.current)
    }
    logConfirmTimerRef.current = window.setTimeout(() => {
      setJustLogged(false)
      logConfirmTimerRef.current = null
    }, 1500)
  }

  const jackCheck = validateDmmJacks(
    props.constructionMode,
    props.meterRange,
    props.dmmRedJack,
    props.dmmBlackJack,
  )
  const fuseBlown = Boolean(props.meterReading?.fuseBlown || simSnap?.audit.multimeterFuseBlown)
  const isMainPowerLive = Boolean(simSnap?.mainPowerEnergized)
  const isUpstreamSupplyLive = Boolean(simSnap?.upstreamSupplyLive)
  const isAnyPowerLive = isMainPowerLive || isUpstreamSupplyLive
  const dmmPowerStatusLabel = isMainPowerLive
    ? 'QF1 合闸带电'
    : isUpstreamSupplyLive
      ? '上游进线带电 (QF1 分闸)'
      : '已断电安全'
  const dmmPowerOffBtnLabel =
    !isMainPowerLive && isUpstreamSupplyLive ? '切断台面总电源' : '立即拉闸断电'
  const dmmEffective = resolveDmmEffectiveDisplay({
    reading: props.meterReading,
    range: props.meterRange,
    fuseBlown,
    jackError: jackCheck.ok ? null : (jackCheck.message ?? '插孔未就绪'),
    redProbeKey: props.redProbeKey,
    blackProbeKey: props.blackProbeKey,
    holdSnapshot: props.dmmHold ?? null,
    relRef: props.dmmRelRef ?? null,
  })
  const clampAmpsLive = props.clampWireId ? (simSnap?.wires[props.clampWireId]?.currentRmsA ?? 0) : 0
  const clampEffective = resolveClampEffectiveDisplay({
    liveAmps: clampAmpsLive,
    holdSnapshot: props.clampHold ?? null,
    relRefAmps: props.clampRelRef ?? null,
  })
  const effectiveClampWireId = clampEffective.displayHold
    ? (props.clampHold?.wireId ?? '')
    : props.clampWireId
  const clampedWireObj = effectiveClampWireId
    ? props.wires.find((w) => w.id === effectiveClampWireId) ?? null
    : null
  const motors = Object.values(simSnap?.motors ?? {})
  const activeMotor = simSnap?.motors[props.tachoMotorId] ?? motors[0] ?? null
  const tachoRpmLive = Math.round(Math.abs(activeMotor?.rpm ?? 0))
  const motorDirLive =
    !activeMotor || Math.abs(activeMotor.rpm) < 1
      ? '停转'
      : activeMotor.rpm > 0
        ? '正转'
        : '反转'
  const tachoEffective = resolveTachoEffectiveDisplay({
    liveRpm: tachoRpmLive,
    liveDirLabel: motorDirLive,
    holdSnapshot: props.tachoHold ?? null,
  })
  const effectiveTachoMotorId = tachoEffective.displayHold
    ? (props.tachoHold?.motorId ?? '')
    : (activeMotor?.id ?? '')

  const terminalOptions: readonly ComboboxOption[] = useMemo(
    () =>
      props.terminals.map((t) => ({
        value: t.id,
        label: t.label,
        group: formatDeviceDesignator(props.activeProject, t.componentId),
      })),
    [props.terminals, props.activeProject],
  )

  const wireOptions: readonly ComboboxOption[] = useMemo(
    () =>
      props.wires.map((w) => ({
        value: w.id,
        label: formatWireHumanLabel(props.activeProject, w),
        group: w.crossSectionMm2 >= 1.5 ? '主回路导线' : '控制回路导线',
      })),
    [props.wires, props.activeProject],
  )

  const summaryBadgeText =
    props.activeMeterId === 'dmm'
      ? `${dmmEffective.value}${dmmEffective.unit ? ` ${dmmEffective.unit}` : ''}`
      : props.activeMeterId === 'clamp'
        ? `${clampEffective.value} A`
        : `${tachoEffective.effectiveRpm} rpm`

  const hasNeutralRef = props.terminals.some((t) => t.id.endsWith(':N') || t.id.endsWith(':PE'))

  const handleClampBlackToNeutral = () => {
    const refTerm =
      props.terminals.find((t) => t.id.endsWith(':N')) ??
      props.terminals.find((t) => t.id.endsWith(':PE'))
    if (refTerm) props.onSetBlackProbe(refTerm.id)
  }

  const effectiveRedKey = dmmEffective.displayHold ? dmmEffective.logRedKey : props.redProbeKey
  const effectiveBlackKey = dmmEffective.displayHold ? dmmEffective.logBlackKey : props.blackProbeKey
  const redLabel = formatTerminalKeyShort(props.activeProject, props.terminals, effectiveRedKey)
  const blackLabel = formatTerminalKeyShort(props.activeProject, props.terminals, effectiveBlackKey)
  const isLiveProbeConnectedOnResistance =
    isAnyPowerLive &&
    (props.meterRange === 'OHM' || props.meterRange === 'CONT') &&
    Boolean(props.redProbeKey && props.blackProbeKey)
  const fuseReplaceBlockedReason = isLiveProbeConnectedOnResistance
    ? '带电测点仍接入电阻/通断档，请先切断总电源、放回表笔或旋离电阻档后再更换熔断器'
    : null
  const dmmProbeFooter =
    effectiveRedKey || effectiveBlackKey
      ? `红 ${redLabel} ↔ 黑 ${blackLabel}`
      : '表笔在架 · 点击 3D 端子搭接'
  const dmmFooterRight = dmmEffective.relRefText
    ? `基准 ${dmmEffective.relRefText}`
    : dmmEffective.displayHold
      ? '读数已冻结'
      : isUpstreamSupplyLive && !isMainPowerLive
        ? '上游进线带电'
        : undefined

  const dmmModeLabel =
    props.meterRange === 'VAC'
      ? 'AC TRUE RMS'
      : props.meterRange === 'VDC'
        ? 'DC VOLT'
        : props.meterRange === 'OHM'
          ? 'OHM Ω'
          : props.meterRange === 'CONT'
            ? 'CONT )))'
            : 'POWER OFF'

  const dmmStatusTag = fuseBlown
    ? '熔断保护'
    : !jackCheck.ok
      ? 'CHK JACK'
      : dmmEffective.continuityBeep
        ? '蜂鸣导通'
        : props.meterRange === 'OFF'
          ? '待机'
          : 'AUTO'

  const dmmTone: PrecisionLcdScreenProps['tone'] = fuseBlown
    ? 'error'
    : !jackCheck.ok
      ? 'warning'
      : 'lcd'

  const clampWireLabel = clampEffective.displayHold
    ? props.clampHold?.wireLabel ||
      (clampedWireObj
        ? formatWireHumanLabel(props.activeProject, clampedWireObj)
        : '未卡夹导线（冻结）')
    : clampedWireObj
      ? formatWireHumanLabel(props.activeProject, clampedWireObj)
      : '未卡夹导线 · 拖至 3D 导线测流'

  const tachoMotorDesignator = tachoEffective.displayHold
    ? props.tachoHold?.motorDesignator ||
      (effectiveTachoMotorId
        ? formatDeviceDesignator(props.activeProject, effectiveTachoMotorId)
        : '待对准')
    : activeMotor
      ? formatDeviceDesignator(props.activeProject, activeMotor.id)
      : '待对准'
  const hasEffectiveTachoMotor = Boolean(effectiveTachoMotorId)
  const logBtnLabel = justLogged
    ? '已记入'
    : props.isTroubleshootingMode
      ? '记入排故'
      : '记录读数'

  return (
    <>
      <motion.div
        initial={{ opacity: 0, x: 12 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 10 }}
        transition={{ duration: 0.16, ease: 'easeOut' }}
        className="pointer-events-auto absolute top-2.5 right-2.5 z-20"
        data-testid="bench-instrument-card"
        role="region"
        aria-label="3D 台面仪器同步读数卡"
      >
        {props.collapsed ? (
          <div className="flex items-center gap-1 rounded-md border border-border bg-card/95 px-2 py-1 shadow-md">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="h-6 gap-1.5 px-1.5 text-xs"
              onClick={props.onToggleCollapsed}
            >
              <Gauge className="size-3.5 text-primary" />
              <span className="lcd-font text-sm">{summaryBadgeText}</span>
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="放大仪器读数窗"
              onClick={() => props.onSetZoomModalOpen(true)}
            >
              <Maximize2 className="size-3" />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="收起仪器同步读数卡"
              onClick={props.onClose}
            >
              <X className="size-3" />
            </Button>
          </div>
        ) : (
          <Card className="w-[286px] gap-2 border-border bg-card/95 py-2 shadow-lg">
            {/* Compact Header: 3D Meter Switcher + Actions */}
            <div className="flex items-center justify-between gap-1 px-2.5">
              <ToggleGroup
                type="single"
                size="sm"
                variant="outline"
                spacing={0}
                value={props.activeMeterId}
                onValueChange={(v) => {
                  if (v === 'dmm' || v === 'clamp' || v === 'tacho') props.onSwitchMeter(v)
                }}
              >
                <ToggleGroupItem
                  value="dmm"
                  className="h-6 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  万用表
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="clamp"
                  className="h-6 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  钳表
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="tacho"
                  className="h-6 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  转速
                </ToggleGroupItem>
              </ToggleGroup>

              <div className="flex items-center gap-0.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="拉近 3D 仪表表身"
                      onClick={() => props.onFocus3dMeter(props.activeMeterId)}
                    >
                      <Crosshair className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">拉近观察 3D 实体仪表</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="打开放大读数窗"
                      onClick={() => props.onSetZoomModalOpen(true)}
                    >
                      <Maximize2 className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">大屏旋钮读数窗（适合投影）</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="折叠读数卡"
                      onClick={props.onToggleCollapsed}
                    >
                      <Minimize2 className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">折叠为角落迷你读数条</TooltipContent>
                </Tooltip>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="关闭读数卡"
                  onClick={props.onClose}
                >
                  <X className="size-3.5" />
                </Button>
              </div>
            </div>

            <CardContent className="flex flex-col gap-2 px-2.5 py-0">
              {/* 1. Digital Multimeter Live Sync */}
              {props.activeMeterId === 'dmm' && (
                <>
                  <PrecisionLcdScreen
                    tone={dmmTone}
                    size="compact"
                    modeLabel={dmmModeLabel}
                    statusTag={dmmStatusTag}
                    showBeepIcon={dmmEffective.continuityBeep}
                    showHoldBadge={dmmEffective.displayHold}
                    showRelBadge={dmmEffective.relActive}
                    showPinBadge={props.probePinned}
                    value={dmmEffective.value}
                    ghostMask="8888.8"
                    unit={dmmEffective.unit}
                    bargraph={dmmEffective.bargraph}
                    footerLeft={dmmProbeFooter}
                    footerRight={dmmFooterRight}
                    testId="dmm-lcd-value"
                  />

                  {/* Blown Fuse Inline Recovery */}
                  {fuseBlown && (
                    <div
                      className="grid grid-cols-2 gap-1.5"
                      data-testid="dmm-fuse-recovery-actions"
                    >
                      <Button
                        type="button"
                        size="xs"
                        variant="destructive"
                        disabled={!isAnyPowerLive}
                        className="gap-1 text-xs"
                        onClick={props.onPowerOffAll}
                      >
                        <Power className="size-3" />
                        <span>{dmmPowerOffBtnLabel}</span>
                      </Button>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex">
                            <Button
                              type="button"
                              size="xs"
                              variant="default"
                              disabled={isLiveProbeConnectedOnResistance}
                              data-testid="dmm-compact-replace-fuse-btn"
                              className="w-full gap-1 text-xs"
                              onClick={props.onResetMultimeterFuse}
                            >
                              <RotateCcw className="size-3" />
                              <span>更换熔断器</span>
                            </Button>
                          </span>
                        </TooltipTrigger>
                        {fuseReplaceBlockedReason && (
                          <TooltipContent side="top" className="max-w-56 text-xs">
                            {fuseReplaceBlockedReason}
                          </TooltipContent>
                        )}
                      </Tooltip>
                    </div>
                  )}

                  {/* Physical Shrouded Banana Jack Socket Panel */}
                  <ShroudedJackBay
                    constructionMode={props.constructionMode}
                    dmmRedJack={props.dmmRedJack}
                    dmmBlackJack={props.dmmBlackJack}
                    jackOk={jackCheck.ok}
                    onSetDmmJacks={props.onSetDmmJacks}
                  />

                  {/* Rotary Range Selector */}
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    spacing={0}
                    value={props.meterRange}
                    onValueChange={(v) => {
                      if (v) props.onSetMeterRange(v as MultimeterMode)
                    }}
                    aria-label="3D 万用表量程"
                    className="w-full"
                  >
                    {DMM_RANGES.map((r) => (
                      <ToggleGroupItem
                        key={r.id}
                        value={r.id}
                        title={r.title}
                        className="mono h-7 flex-1 px-1 text-xs font-medium data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                      >
                        {r.label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>

                  {/* Instrument Softkeys: HOLD / REL Δ / One-Click Log */}
                  {(props.onToggleDmmHold || props.onToggleDmmRel || props.onManualLogDmm) && (
                    <div className="grid grid-cols-3 gap-1" data-testid="dmm-softkey-bar">
                      {props.onToggleDmmHold && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              size="xs"
                              variant={dmmEffective.displayHold ? 'default' : 'outline'}
                              aria-pressed={dmmEffective.displayHold}
                              disabled={props.meterRange === 'OFF' || fuseBlown || !jackCheck.ok}
                              className="mono h-6 gap-1 px-1.5 text-xs font-semibold"
                              data-testid="dmm-hold-btn"
                              onClick={props.onToggleDmmHold}
                            >
                              <Pause className="size-3" />
                              <span>HOLD</span>
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="bottom">
                            {dmmEffective.displayHold
                              ? '解除读数保持，恢复实时刷新'
                              : '冻结当前 LCD 读数，移开表笔后仍保留显示'}
                          </TooltipContent>
                        </Tooltip>
                      )}
                      {props.onToggleDmmRel && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              size="xs"
                              variant={dmmEffective.relActive ? 'default' : 'outline'}
                              aria-pressed={dmmEffective.relActive}
                              disabled={
                                dmmEffective.displayHold ||
                                (!dmmEffective.relActive && !dmmEffective.canRel)
                              }
                              className="mono h-6 px-1.5 text-xs font-semibold"
                              data-testid="dmm-rel-btn"
                              onClick={props.onToggleDmmRel}
                            >
                              REL Δ
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="bottom">
                            {dmmEffective.relActive
                              ? '退出相对值模式，恢复绝对读数'
                              : '以当前数值为基准归零，直读电压降 ΔV 或接触电阻差 ΔΩ'}
                          </TooltipContent>
                        </Tooltip>
                      )}
                      {props.onManualLogDmm && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              size="xs"
                              variant={justLogged ? 'secondary' : 'outline'}
                              disabled={!dmmEffective.canLog}
                              className="h-6 gap-1 px-1.5 text-xs"
                              data-testid="dmm-log-btn"
                              onClick={triggerManualLog}
                            >
                              {justLogged ? (
                                <Check className="size-3 text-[var(--signal-ok)]" />
                              ) : (
                                <ClipboardPlus className="size-3" />
                              )}
                              <span>{logBtnLabel}</span>
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="bottom">
                            将当前读数（含 HOLD / REL Δ）记入左侧测量笔记
                          </TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                  )}

                  {/* Quick Actions */}
                  <div className="flex flex-wrap gap-1">
                    {hasNeutralRef && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="h-6 flex-1 text-xs"
                        onClick={handleClampBlackToNeutral}
                      >
                        黑笔夹 N
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="xs"
                      variant={props.probePinned ? 'default' : 'outline'}
                      className="h-6 flex-1 text-xs"
                      onClick={props.onToggleProbePinned}
                    >
                      {props.probePinned ? '已夹持' : '夹持锁'}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="h-6 flex-1 text-xs"
                      onClick={props.onReturnProbesToHolster}
                    >
                      放回表架
                    </Button>
                  </div>

                  {/* Accessible Collapsible Combobox / Keyboard Fallback */}
                  <Collapsible open={fallbackOpen} onOpenChange={setFallbackOpen}>
                    <CollapsibleTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-6 w-full justify-between px-1 text-xs text-muted-foreground hover:text-foreground"
                      >
                        <span className="flex items-center gap-1">
                          {fallbackOpen ? (
                            <ChevronDown className="size-3" />
                          ) : (
                            <ChevronRight className="size-3" />
                          )}
                          <span>表笔测点检索（键盘退路）</span>
                        </span>
                        <Badge variant="outline" className="mono h-4 px-1 text-xs">
                          {props.redProbeKey ? '红' : '—'}/{props.blackProbeKey ? '黑' : '—'}
                        </Badge>
                      </Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent className="flex flex-col gap-1.5 pt-1.5">
                      <Combobox
                        ariaLabel="红表笔端子"
                        value={props.redProbeKey}
                        options={terminalOptions}
                        placeholder="红表笔 (+) · 点或拖至 3D 端子"
                        emptyOptionLabel="放回表架"
                        onChange={props.onSetRedProbe}
                      />
                      <Combobox
                        ariaLabel="黑表笔端子"
                        value={props.blackProbeKey}
                        options={terminalOptions}
                        placeholder="黑表笔 (COM) · Shift+点端子"
                        emptyOptionLabel="放回表架"
                        onChange={props.onSetBlackProbe}
                      />
                      <div className="grid grid-cols-2 gap-1">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={!props.focusedAnchor}
                          onClick={() =>
                            props.focusedAnchor && props.onSetRedProbe(props.focusedAnchor.id)
                          }
                        >
                          焦点→红笔
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={!props.focusedAnchor}
                          onClick={() =>
                            props.focusedAnchor && props.onSetBlackProbe(props.focusedAnchor.id)
                          }
                        >
                          焦点→黑笔
                        </Button>
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                </>
              )}

              {/* 2. 3D Clamp Ammeter */}
              {props.activeMeterId === 'clamp' && (
                <>
                  <PrecisionLcdScreen
                    tone="lcd"
                    size="compact"
                    modeLabel="AC TRUE RMS"
                    statusTag={
                      clampEffective.displayHold
                        ? effectiveClampWireId
                          ? 'HOLD 冻结'
                          : 'HOLD 待测'
                        : props.clampWireId
                          ? '已卡夹'
                          : '待卡测'
                    }
                    showHoldBadge={clampEffective.displayHold}
                    showRelBadge={clampEffective.relActive}
                    value={clampEffective.value}
                    ghostMask="88.88"
                    unit="A"
                    bargraph={clampEffective.bargraph}
                    footerLeft={clampWireLabel}
                    footerRight={
                      clampEffective.relRefText
                        ? `基准 ${clampEffective.relRefText}`
                        : '50 Hz'
                    }
                    testId="clamp-lcd-value"
                  />
                  {(props.onToggleClampHold || props.onToggleClampRel) && (
                    <div className="grid grid-cols-2 gap-1">
                      {props.onToggleClampHold && (
                        <Button
                          type="button"
                          size="xs"
                          variant={clampEffective.displayHold ? 'default' : 'outline'}
                          aria-pressed={clampEffective.displayHold}
                          className="mono h-6 gap-1 text-xs font-semibold"
                          data-testid="clamp-hold-btn"
                          onClick={props.onToggleClampHold}
                        >
                          <Pause className="size-3" />
                          <span>HOLD</span>
                        </Button>
                      )}
                      {props.onToggleClampRel && (
                        <Button
                          type="button"
                          size="xs"
                          variant={clampEffective.relActive ? 'default' : 'outline'}
                          aria-pressed={clampEffective.relActive}
                          disabled={clampEffective.displayHold}
                          className="mono h-6 text-xs font-semibold"
                          data-testid="clamp-rel-btn"
                          onClick={props.onToggleClampRel}
                        >
                          REL Δ
                        </Button>
                      )}
                    </div>
                  )}
                  <Combobox
                    ariaLabel="钳形表卡测导线"
                    value={props.clampWireId || null}
                    options={wireOptions}
                    placeholder="拖拽 3D 钳表到导线或搜索..."
                    emptyOptionLabel="松开钳口放回台面"
                    onChange={(v) => props.onSelectClampWire(v ?? '')}
                  />
                  <p className="text-xs text-muted-foreground">
                    拖动台面 3D 钳表靠近单根导线张口卡夹，或单击任意 3D 导线测流。
                  </p>
                </>
              )}

              {/* 3. 3D Optical Tachometer */}
              {props.activeMeterId === 'tacho' && (
                <>
                  <PrecisionLcdScreen
                    tone="tacho"
                    size="compact"
                    modeLabel={`LASER · ${tachoMotorDesignator}`}
                    statusTag={tachoEffective.dirLabel}
                    showHoldBadge={tachoEffective.displayHold}
                    value={tachoEffective.value}
                    ghostMask="8888"
                    unit="rpm"
                    bargraph={tachoEffective.bargraph}
                    footerLeft={
                      hasEffectiveTachoMotor
                        ? tachoEffective.displayHold
                          ? `${tachoMotorDesignator} 采样已冻结`
                          : `${tachoMotorDesignator} 反射条光电锁频`
                        : '待选择目标电机'
                    }
                    footerRight={tachoEffective.displayHold ? '读数已冻结' : '同步 1500'}
                    testId="tacho-lcd-value"
                  />
                  <div className="flex flex-wrap gap-1">
                    {props.onToggleTachoHold && (
                      <Button
                        type="button"
                        size="xs"
                        variant={tachoEffective.displayHold ? 'default' : 'outline'}
                        aria-pressed={tachoEffective.displayHold}
                        className="mono h-6 gap-1 px-2 text-xs font-semibold"
                        data-testid="tacho-hold-btn"
                        onClick={props.onToggleTachoHold}
                      >
                        <Pause className="size-3" />
                        <span>HOLD</span>
                      </Button>
                    )}
                    {motors.map((m) => (
                      <Button
                        key={m.id}
                        type="button"
                        size="xs"
                        variant={props.tachoMotorId === m.id ? 'default' : 'outline'}
                        className="mono h-6 flex-1 text-xs"
                        onClick={() => props.onSelectTachoMotor(m.id)}
                      >
                        对准 {formatDeviceDesignator(props.activeProject, m.id)}
                      </Button>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    3D 激光束实时锁定电机轴端反射条测速（支持 E-03 双电机切换）。
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        )}
      </motion.div>

      {/* Enlarged Realistic Projection Instrument Dialog (Classroom / Far-View Readout) */}
      <Dialog open={props.zoomModalOpen} onOpenChange={props.onSetZoomModalOpen}>
        <DialogContent className="max-w-xl sm:max-w-xl" data-testid="bench-instrument-zoom-dialog">
          <DialogHeader className="gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
              <DialogTitle className="flex items-center gap-2 text-base">
                <Gauge className="size-4 text-primary" />
                <span>
                  {props.activeMeterId === 'dmm'
                    ? '台式数字万用表 · 精密读数窗'
                    : props.activeMeterId === 'clamp'
                      ? '钳形电流表 · 精密读数窗'
                      : '激光光电转速表 · 精密读数窗'}
                </span>
              </DialogTitle>
              <ToggleGroup
                type="single"
                size="sm"
                variant="outline"
                spacing={0}
                value={props.activeMeterId}
                onValueChange={(v) => {
                  if (v === 'dmm' || v === 'clamp' || v === 'tacho') props.onSwitchMeter(v)
                }}
              >
                <ToggleGroupItem
                  value="dmm"
                  className="h-7 px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  万用表
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="clamp"
                  className="h-7 px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  钳形表
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="tacho"
                  className="h-7 px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  转速表
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
            <DialogDescription className="text-xs">
              与 3D 实训台实体仪器实时双向同步，支持教室投影远距读数、精细拨档与插孔规范校验。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            {/* Giant Precision LCD / LED Panel */}
            {props.activeMeterId === 'dmm' && (
              <PrecisionLcdScreen
                tone={dmmTone}
                size="large"
                modeLabel={dmmModeLabel}
                statusTag={
                  fuseBlown
                    ? '200 mA 熔断保护 · 严禁带电测阻'
                    : !jackCheck.ok
                      ? (jackCheck.message ?? '插孔未就绪')
                      : dmmEffective.continuityBeep
                        ? '蜂鸣导通 (< 50 Ω)'
                        : 'AUTO RANGE · CAT III 600V'
                }
                showBeepIcon={dmmEffective.continuityBeep}
                showHoldBadge={dmmEffective.displayHold}
                showRelBadge={dmmEffective.relActive}
                showPinBadge={props.probePinned}
                value={dmmEffective.value}
                ghostMask="8888.8"
                unit={dmmEffective.unit}
                bargraph={dmmEffective.bargraph}
                footerLeft={dmmProbeFooter}
                footerRight={
                  dmmEffective.relRefText
                    ? `基准 ${dmmEffective.relRefText} · ${dmmPowerStatusLabel}`
                    : dmmPowerStatusLabel
                }
              />
            )}

            {props.activeMeterId === 'clamp' && (
              <PrecisionLcdScreen
                tone="lcd"
                size="large"
                modeLabel="AC TRUE RMS · 400A"
                statusTag={
                  clampEffective.displayHold
                    ? effectiveClampWireId
                      ? 'HOLD 采样已冻结'
                      : 'HOLD 待卡测'
                    : props.clampWireId
                      ? '钳口已闭合卡测'
                      : '待卡夹导线'
                }
                showHoldBadge={clampEffective.displayHold}
                showRelBadge={clampEffective.relActive}
                value={clampEffective.value}
                ghostMask="88.88"
                unit="A"
                bargraph={clampEffective.bargraph}
                footerLeft={clampWireLabel}
                footerRight={
                  clampEffective.relRefText
                    ? `基准 ${clampEffective.relRefText} · 50.0 Hz`
                    : '50.0 Hz · CAT III 600V'
                }
              />
            )}

            {props.activeMeterId === 'tacho' && (
              <PrecisionLcdScreen
                tone="tacho"
                size="large"
                modeLabel={`OPTICAL LASER · ${tachoMotorDesignator}`}
                statusTag={
                  hasEffectiveTachoMotor
                    ? tachoEffective.displayHold
                      ? `已冻结 (${tachoMotorDesignator}) · ${tachoEffective.dirLabel}`
                      : `已锁定 · ${tachoEffective.dirLabel}`
                    : '待对准电机轴'
                }
                showHoldBadge={tachoEffective.displayHold}
                value={tachoEffective.value}
                ghostMask="8888"
                unit="rpm"
                bargraph={tachoEffective.bargraph}
                footerLeft={
                  hasEffectiveTachoMotor
                    ? tachoEffective.displayHold
                      ? `冻结采样对象 ${tachoMotorDesignator} · 反射条光电脉冲计数`
                      : `目标电机 ${tachoMotorDesignator} · 反射条光电脉冲计数`
                    : '请在下方选择目标电机'
                }
                footerRight={tachoEffective.displayHold ? 'HOLD 读数保持' : '4 极同步 1500 rpm'}
              />
            )}

            {/* DMM Enlarged Faceplate Controls: Softkeys + Left Rotary Dial + Right Jack Bay & Probes */}
            {props.activeMeterId === 'dmm' && (
              <>
                {(props.onToggleDmmHold || props.onToggleDmmRel || props.onManualLogDmm) && (
                  <div className="grid grid-cols-3 gap-2">
                    {props.onToggleDmmHold && (
                      <Button
                        type="button"
                        size="sm"
                        variant={dmmEffective.displayHold ? 'default' : 'outline'}
                        aria-pressed={dmmEffective.displayHold}
                        disabled={props.meterRange === 'OFF' || fuseBlown || !jackCheck.ok}
                        className="mono gap-1.5 text-xs font-semibold"
                        data-testid="dmm-zoom-hold-btn"
                        onClick={props.onToggleDmmHold}
                      >
                        <Pause className="size-3.5" />
                        <span>{dmmEffective.displayHold ? 'HOLD 已冻结' : 'HOLD 保持'}</span>
                      </Button>
                    )}
                    {props.onToggleDmmRel && (
                      <Button
                        type="button"
                        size="sm"
                        variant={dmmEffective.relActive ? 'default' : 'outline'}
                        aria-pressed={dmmEffective.relActive}
                        disabled={
                          dmmEffective.displayHold ||
                          (!dmmEffective.relActive && !dmmEffective.canRel)
                        }
                        className="mono text-xs font-semibold"
                        data-testid="dmm-zoom-rel-btn"
                        onClick={props.onToggleDmmRel}
                      >
                        {dmmEffective.relActive ? 'REL Δ 已启用' : 'REL Δ 相对归零'}
                      </Button>
                    )}
                    {props.onManualLogDmm && (
                      <Button
                        type="button"
                        size="sm"
                        variant={justLogged ? 'secondary' : 'outline'}
                        disabled={!dmmEffective.canLog}
                        className="gap-1.5 text-xs"
                        data-testid="dmm-zoom-log-btn"
                        onClick={triggerManualLog}
                      >
                        {justLogged ? (
                          <Check className="size-3.5 text-[var(--signal-ok)]" />
                        ) : (
                          <ClipboardPlus className="size-3.5" />
                        )}
                        <span>{logBtnLabel}</span>
                      </Button>
                    )}
                  </div>
                )}
                {fuseBlown && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={!isAnyPowerLive}
                      className="gap-1.5"
                      onClick={props.onPowerOffAll}
                    >
                      <Power className="size-4" />
                      <span>{dmmPowerOffBtnLabel}</span>
                    </Button>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="inline-flex">
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            disabled={isLiveProbeConnectedOnResistance}
                            data-testid="dmm-zoom-replace-fuse-btn"
                            className="w-full gap-1.5"
                            onClick={props.onResetMultimeterFuse}
                          >
                            <RotateCcw className="size-4" />
                            <span>更换熔断器</span>
                          </Button>
                        </span>
                      </TooltipTrigger>
                      {fuseReplaceBlockedReason && (
                        <TooltipContent side="top" className="max-w-64 text-xs">
                          {fuseReplaceBlockedReason}
                        </TooltipContent>
                      )}
                    </Tooltip>
                  </div>
                )}

                <div className="grid grid-cols-[216px_1fr] gap-3">
                  <PrecisionRotaryDial
                    meterRange={props.meterRange}
                    onSetMeterRange={props.onSetMeterRange}
                  />

                  <div className="flex flex-col justify-between gap-2.5">
                    <ShroudedJackBay
                      constructionMode={props.constructionMode}
                      dmmRedJack={props.dmmRedJack}
                      dmmBlackJack={props.dmmBlackJack}
                      jackOk={jackCheck.ok}
                      onSetDmmJacks={props.onSetDmmJacks}
                      large
                    />

                    <div className="flex flex-col gap-2 rounded-md border border-border bg-card p-2.5">
                      <div className="flex flex-col gap-1">
                        <span className="text-xs font-medium text-muted-foreground">红表笔 (+) 测点</span>
                        <Combobox
                          ariaLabel="弹窗红表笔端子"
                          value={props.redProbeKey}
                          options={terminalOptions}
                          placeholder="选择红表笔测点"
                          emptyOptionLabel="放回表架"
                          onChange={props.onSetRedProbe}
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-xs font-medium text-muted-foreground">黑表笔 (COM) 测点</span>
                        <Combobox
                          ariaLabel="弹窗黑表笔端子"
                          value={props.blackProbeKey}
                          options={terminalOptions}
                          placeholder="选择黑表笔测点"
                          emptyOptionLabel="放回表架"
                          onChange={props.onSetBlackProbe}
                        />
                      </div>
                      <div className="flex gap-1.5 pt-0.5">
                        {hasNeutralRef && (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            className="h-7 flex-1 text-xs"
                            onClick={handleClampBlackToNeutral}
                          >
                            黑笔夹 N
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="xs"
                          variant={props.probePinned ? 'default' : 'outline'}
                          className="h-7 flex-1 text-xs"
                          onClick={props.onToggleProbePinned}
                        >
                          {props.probePinned ? '已夹持' : '夹持锁'}
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="h-7 flex-1 text-xs"
                          onClick={props.onReturnProbesToHolster}
                        >
                          放回表架
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* Clamp Ammeter Enlarged Controls */}
            {props.activeMeterId === 'clamp' && (
              <div className="flex flex-col gap-2.5 rounded-md border border-border bg-[var(--meter-bezel-bg)] p-3">
                {(props.onToggleClampHold || props.onToggleClampRel) && (
                  <div className="grid grid-cols-2 gap-2">
                    {props.onToggleClampHold && (
                      <Button
                        type="button"
                        size="sm"
                        variant={clampEffective.displayHold ? 'default' : 'outline'}
                        aria-pressed={clampEffective.displayHold}
                        className="mono gap-1.5 text-xs font-semibold"
                        onClick={props.onToggleClampHold}
                      >
                        <Pause className="size-3.5" />
                        <span>{clampEffective.displayHold ? 'HOLD 已冻结' : 'HOLD 保持'}</span>
                      </Button>
                    )}
                    {props.onToggleClampRel && (
                      <Button
                        type="button"
                        size="sm"
                        variant={clampEffective.relActive ? 'default' : 'outline'}
                        aria-pressed={clampEffective.relActive}
                        disabled={clampEffective.displayHold}
                        className="mono text-xs font-semibold"
                        onClick={props.onToggleClampRel}
                      >
                        {clampEffective.relActive ? 'REL Δ 已启用' : 'REL Δ 相对归零'}
                      </Button>
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">选择被测单根导线</span>
                  {clampedWireObj && (
                    <Badge variant="outline" className="mono text-xs">
                      {clampedWireObj.crossSectionMm2.toFixed(1)} mm² ·{' '}
                      {clampedWireObj.crossSectionMm2 >= 1.5 ? '主回路' : '控制回路'}
                    </Badge>
                  )}
                </div>
                <Combobox
                  ariaLabel="弹窗钳形表卡测导线"
                  value={props.clampWireId || null}
                  options={wireOptions}
                  placeholder="选择单根导线闭合钳口测流..."
                  emptyOptionLabel="松开钳口放回台面"
                  onChange={(v) => props.onSelectClampWire(v ?? '')}
                />
                <Separator />
                <p className="text-xs text-muted-foreground">
                  钳形电流表仅夹测单根相线或支路导线以读取工频有效值（同时夹两根往返线会因磁场抵消显示近零）。
                </p>
              </div>
            )}

            {/* Tachometer Enlarged Controls */}
            {props.activeMeterId === 'tacho' && (
              <div className="flex flex-col gap-2.5 rounded-md border border-border bg-[var(--meter-bezel-bg)] p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-foreground">
                    <Radio className="size-3.5 text-primary" />
                    <span>激光对准目标电机</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {props.onToggleTachoHold && (
                      <Button
                        type="button"
                        size="xs"
                        variant={tachoEffective.displayHold ? 'default' : 'outline'}
                        aria-pressed={tachoEffective.displayHold}
                        className="mono h-6 gap-1 px-2 text-xs font-semibold"
                        onClick={props.onToggleTachoHold}
                      >
                        <Pause className="size-3" />
                        <span>HOLD</span>
                      </Button>
                    )}
                    <Badge variant="outline" className="mono text-xs">
                      转向：{tachoEffective.dirLabel}
                    </Badge>
                  </div>
                </div>
                {motors.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {motors.map((m) => (
                      <Button
                        key={m.id}
                        type="button"
                        size="sm"
                        variant={props.tachoMotorId === m.id ? 'default' : 'outline'}
                        className="mono flex-1 text-xs"
                        onClick={() => props.onSelectTachoMotor(m.id)}
                      >
                        对准 {formatDeviceDesignator(props.activeProject, m.id)}（
                        {Math.round(Math.abs(m.rpm))} rpm）
                      </Button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">当前场景暂无可测速的三相异步电机。</p>
                )}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
