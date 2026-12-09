import {
  UpiSeqLockBuffer,
  type CabinetComponentLike,
  type CabinetWireEndpointLike,
  type IoMappingEntry,
  type PlcBrand,
  type PlcTargetProfile,
  type WiringMode,
} from '@plc-sim/core'
import {
  diagnostics as checkLadderDiagnostics,
  readLadder,
  writeLadder,
  isBranch,
  updateLeaf,
  type Diagnostic,
  type Rung,
  type RungElement,
  type RungItem,
} from '@plc-sim/plc-runtime'
import { AutomationSceneCoordinator } from './automation-runner'
import type { BenchmarkAutomationSceneId } from './benchmark-scenes'

export interface GuidedBlankTarget {
  readonly rungIndex: number
  readonly trail: readonly number[]
  readonly expectedKind: 'contact' | 'coil' | 'box'
  readonly blankPinName?: string
}

export interface LadderDiagnosticEntry {
  readonly id: string
  readonly severity: 'error' | 'warning'
  readonly code:
    | 'syntax'
    | 'undefined_operand'
    | 'double_coil'
    | 'type_error'
    | 'unreadable'
    | 'blank_operand'
  readonly rungIndex: number | null
  readonly trail: readonly number[] | null
  readonly elementLabel: string | null
  readonly message: string
}

export interface LadderCompileResult {
  readonly ok: boolean
  readonly diagnostics: readonly LadderDiagnosticEntry[]
  readonly doubleCoilOperands: readonly string[]
  readonly rungCount: number
  readonly instructionCount?: number
  readonly hasUnreadableText: boolean
}

export interface LadderSelfCheckResult {
  readonly status: 'passed' | 'incomplete_cycle' | 'safety_alarm' | 'compile_error'
  readonly passed: boolean
  readonly completedCycles: number
  readonly simTimeSeconds: number
  readonly alarmMessage?: string
  readonly summary: string
  readonly diagnostics?: readonly LadderDiagnosticEntry[]
}

/**
 * Authoritative v1 palette whitelist (`feature-plc-editor.md` §6.1 & AC-2).
 * All 16 open scenes' LD demo programs MUST be expressible strictly within this set.
 */
export const V1_PALETTE_CONTACT_MODES = new Set(['open', 'closed', 'rising', 'falling'])
export const V1_PALETTE_COIL_MODES = new Set(['normal', 'set', 'reset'])
export const V1_PALETTE_FB_TYPES = new Set(['TON', 'TOF', 'CTU'])
export const V1_PALETTE_COMPARE_FUNCS = new Set(['EQ', 'NE', 'GT', 'LT', 'GE', 'LE'])
export const V1_PALETTE_MATH_FUNCS = new Set(['MOVE', 'ADD', 'SUB'])

export interface PaletteAuditViolation {
  readonly rungIndex: number
  readonly trail: readonly number[]
  readonly detail: string
}

/**
 * Verifies every element inside a ladder source conforms to the v1 palette whitelist
 * (`feature-plc-editor.md` §6.1 / AC-2).
 */
export function auditLadderElementsAgainstV1Palette(source: string): PaletteAuditViolation[] {
  const checked = checkLadderDiagnostics(source)
  const routines = readLadder(source, checked)
  if (routines.length === 0) {
    return [{ rungIndex: -1, trail: [], detail: '源码缺少 LADDER ... END_LADDER 段' }]
  }
  const violations: PaletteAuditViolation[] = []
  const routine = routines[0]!
  const varTypes = extractDeclaredVarTypes(source)

  const walk = (rungIndex: number, list: readonly RungElement[], home: number[]): void => {
    list.forEach((el, idx) => {
      const trail = [...home, idx]
      if (isBranch(el)) {
        el.paths.forEach((path, pIdx) => walk(rungIndex, path, [...trail, pIdx]))
        return
      }
      if (el.type === 'contact') {
        if (!V1_PALETTE_CONTACT_MODES.has(el.mode)) {
          violations.push({ rungIndex, trail, detail: `不支持的触点模式: ${el.mode}` })
        }
      } else if (el.type === 'coil') {
        if (!V1_PALETTE_COIL_MODES.has(el.mode)) {
          violations.push({ rungIndex, trail, detail: `不支持的线圈模式: ${el.mode}` })
        }
      } else if (el.type === 'box') {
        const typeName = (
          el.resolved?.type ??
          (el.func ? el.head : varTypes.get(el.head.toUpperCase()) ?? el.head)
        ).toUpperCase()
        if (el.func) {
          if (!V1_PALETTE_COMPARE_FUNCS.has(typeName) && !V1_PALETTE_MATH_FUNCS.has(typeName)) {
            violations.push({ rungIndex, trail, detail: `超出第一版调色板的函数块: ${typeName}` })
          }
        } else if (!V1_PALETTE_FB_TYPES.has(typeName)) {
          violations.push({ rungIndex, trail, detail: `超出第一版调色板的功能块: ${typeName}` })
        }
      }
    })
  }

  routine.rungs.forEach((r, idx) => walk(idx, r.elements, []))
  return violations
}

/** Extracts `name -> TYPE` map from VAR / VAR_INPUT / VAR_OUTPUT sections of an IEC POU. */
export function extractDeclaredVarTypes(source: string): Map<string, string> {
  const map = new Map<string, string>()
  const re = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?::=[^;]*)?;/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(source)) !== null) {
    map.set(m[1]!.toUpperCase(), m[2]!.toUpperCase())
  }
  return map
}

/**
 * Derives a guided fill-in-the-blank LD source from the single-source-of-truth demo program
 * by replacing specified blank targets with `?` placeholders (`feature-plc-editor.md` §3).
 */
export function deriveGuidedLadderSource(
  demoSource: string,
  blanks: readonly GuidedBlankTarget[],
): string {
  const checked = checkLadderDiagnostics(demoSource)
  const routines = readLadder(demoSource, checked)
  if (routines.length === 0) return demoSource
  let rungs: Rung[] = routines[0]!.rungs

  for (const blank of blanks) {
    rungs = updateLeaf(rungs, { rung: blank.rungIndex, trail: [...blank.trail] }, (leaf: RungItem) => {
      if (leaf.type === 'contact' || leaf.type === 'coil') {
        leaf.operand = '?'
      } else if (leaf.type === 'box') {
        if (blank.blankPinName) {
          const targetPin = leaf.pins.find(
            (p) => p.name.toUpperCase() === blank.blankPinName!.toUpperCase(),
          )
          if (targetPin) {
            targetPin.value = '?'
          }
        } else {
          leaf.head = '?'
        }
      }
    })
  }

  return writeLadder(demoSource, 0, rungs)
}

function describeElementChinese(el: RungItem | null): string | null {
  if (!el) return null
  if (el.type === 'contact') {
    return `触点 ${el.operand || '?'}`
  }
  if (el.type === 'coil') {
    return `线圈 ${el.operand || '?'}`
  }
  return `功能块 ${el.head || '?'}`
}

function getLeafAtTrail(rung: Rung | undefined, trail: readonly number[] | null): RungItem | null {
  if (!rung || !trail || trail.length === 0) return null
  let series: readonly RungElement[] = rung.elements
  for (let i = 0; i + 1 < trail.length; i += 2) {
    const el = series[trail[i]!]
    if (!el || !isBranch(el)) return null
    const path = el.paths[trail[i + 1]!]
    if (!path) return null
    series = path
  }
  const target = series[trail[trail.length - 1]!]
  if (!target || isBranch(target)) return null
  return target
}

function translateDiagnosticToChinese(
  diag: Diagnostic,
  rungIndex: number | null,
  elLabel: string | null,
): { readonly code: LadderDiagnosticEntry['code']; readonly message: string } {
  const raw = diag.message
  const lower = raw.toLowerCase()
  const prefix =
    rungIndex !== null
      ? `[网络 ${rungIndex + 1}${elLabel ? ` · ${elLabel}` : ''}]：`
      : '[程序声明]：'

  if (raw.includes('?') || lower.includes('blank') || lower.includes('not named')) {
    return { code: 'blank_operand', message: `${prefix}存在未填写的操作数 "?"` }
  }
  if (
    lower.includes('unknown') ||
    lower.includes('undeclared') ||
    lower.includes('not declared') ||
    lower.includes('not defined') ||
    lower.includes('undefined')
  ) {
    return { code: 'undefined_operand', message: `${prefix}地址或符号未定义` }
  }
  if (lower.includes('type') || lower.includes('bool') || lower.includes('int') || lower.includes('time')) {
    return { code: 'type_error', message: `${prefix}数据类型不匹配（${raw}）` }
  }
  return { code: 'syntax', message: `${prefix}${raw}` }
}

/**
 * Compiles LD source via `parseAndCheck` + `readLadder`, producing Chinese inline diagnostics
 * with exact rung/element trails plus double-coil warnings (`feature-plc-editor.md` §4 & §7).
 */
export function compileAndDiagnoseLadder(source: string): LadderCompileResult {
  const checked = checkLadderDiagnostics(source)
  const routines = readLadder(source, checked)
  const diagnostics: LadderDiagnosticEntry[] = []
  let seq = 0

  if (routines.length === 0) {
    if (checked.length > 0) {
      for (const d of checked) {
        const translated = translateDiagnosticToChinese(d, null, null)
        diagnostics.push({
          id: `diag-${++seq}`,
          severity: 'error',
          code: translated.code,
          rungIndex: null,
          trail: null,
          elementLabel: null,
          message: translated.message,
        })
      }
    } else {
      diagnostics.push({
        id: `diag-${++seq}`,
        severity: 'error',
        code: 'unreadable',
        rungIndex: null,
        trail: null,
        elementLabel: null,
        message: '[程序结构]：未找到有效的 LADDER ... END_LADDER 段',
      })
    }
    return {
      ok: false,
      diagnostics,
      doubleCoilOperands: [],
      rungCount: 0,
      instructionCount: 0,
      hasUnreadableText: true,
    }
  }

  const routine = routines[0]!
  const hasUnreadableText = routine.unreadable.length > 0

  for (const d of routine.unreadable) {
    diagnostics.push({
      id: `diag-${++seq}`,
      severity: 'error',
      code: 'unreadable',
      rungIndex: null,
      trail: null,
      elementLabel: null,
      message: `[梯形图语法]：${d.message}`,
    })
  }

  // Track which diagnostics were mapped to rungs so global declaration errors aren't lost
  const mappedOffsets = new Set<string>()
  for (let rIdx = 0; rIdx < routine.rungs.length; rIdx++) {
    const rung = routine.rungs[rIdx]!
    const probs = routine.rungProblems[rIdx] ?? []
    const trails = routine.rungProblemTrails[rIdx] ?? []
    for (let k = 0; k < probs.length; k++) {
      const d = probs[k]!
      const trail = trails[k] ?? null
      const leaf = getLeafAtTrail(rung, trail)
      const label = describeElementChinese(leaf)
      const translated = translateDiagnosticToChinese(d, rIdx, label)
      mappedOffsets.add(`${d.pos.offset}:${d.message}`)
      diagnostics.push({
        id: `diag-${++seq}`,
        severity: 'error',
        code: translated.code,
        rungIndex: rIdx,
        trail,
        elementLabel: label,
        message: translated.message,
      })
    }
  }

  // Catch any declaration / non-ladder errors from parseAndCheck
  for (const d of checked) {
    const key = `${d.pos.offset}:${d.message}`
    if (mappedOffsets.has(key)) continue
    if (d.pos.offset >= routine.start && d.pos.offset < routine.end) continue
    const translated = translateDiagnosticToChinese(d, null, null)
    diagnostics.push({
      id: `diag-${++seq}`,
      severity: 'error',
      code: translated.code,
      rungIndex: null,
      trail: null,
      elementLabel: null,
      message: translated.message,
    })
  }

  // Walk rungs for blank '?' operands (if parser allowed them), valid instructions, and double-coil conflicts
  const normalCoilHits = new Map<string, Array<{ rungIndex: number; trail: number[]; operand: string }>>()
  const blankVisited = new Set<string>()
  let instructionCount = 0

  const walkRung = (rIdx: number, list: readonly RungElement[], home: number[]): void => {
    list.forEach((el, idx) => {
      const trail = [...home, idx]
      if (isBranch(el)) {
        el.paths.forEach((path, pIdx) => walkRung(rIdx, path, [...trail, pIdx]))
        return
      }
      instructionCount += 1
      if (el.type === 'contact') {
        if (!el.operand.trim() || el.operand.trim() === '?') {
          const key = `${rIdx}:${trail.join('.')}`
          if (!blankVisited.has(key)) {
            blankVisited.add(key)
            const alreadyMarked = diagnostics.some(
              (d) => d.rungIndex === rIdx && d.trail?.join('.') === trail.join('.'),
            )
            if (!alreadyMarked) {
              diagnostics.push({
                id: `diag-${++seq}`,
                severity: 'error',
                code: 'blank_operand',
                rungIndex: rIdx,
                trail,
                elementLabel: '触点 ?',
                message: `[网络 ${rIdx + 1} · 触点 ?]：请填写触点操作数`,
              })
            }
          }
        }
      } else if (el.type === 'coil') {
        const op = el.operand.trim()
        if (!op || op === '?') {
          const alreadyMarked = diagnostics.some(
            (d) => d.rungIndex === rIdx && d.trail?.join('.') === trail.join('.'),
          )
          if (!alreadyMarked) {
            diagnostics.push({
              id: `diag-${++seq}`,
              severity: 'error',
              code: 'blank_operand',
              rungIndex: rIdx,
              trail,
              elementLabel: '线圈 ?',
              message: `[网络 ${rIdx + 1} · 线圈 ?]：请填写线圈操作数`,
            })
          }
        } else if (el.mode === 'normal') {
          const normKey = op.toUpperCase()
          const arr = normalCoilHits.get(normKey) ?? []
          arr.push({ rungIndex: rIdx, trail, operand: op })
          normalCoilHits.set(normKey, arr)
        }
      } else if (el.type === 'box') {
        const hasBlank =
          !el.head.trim() ||
          el.head.trim() === '?' ||
          el.pins.some((p) => p.value !== null && (!p.value.trim() || p.value.trim() === '?'))
        if (hasBlank) {
          const alreadyMarked = diagnostics.some(
            (d) => d.rungIndex === rIdx && d.trail?.join('.') === trail.join('.'),
          )
          if (!alreadyMarked) {
            diagnostics.push({
              id: `diag-${++seq}`,
              severity: 'error',
              code: 'blank_operand',
              rungIndex: rIdx,
              trail,
              elementLabel: `功能块 ${el.head || '?'}`,
              message: `[网络 ${rIdx + 1} · 功能块 ${el.head || '?'}]：存在未填写的参数 "?"`,
            })
          }
        }
      }
    })
  }

  routine.rungs.forEach((r, rIdx) => walkRung(rIdx, r.elements, []))

  const doubleCoilOperands: string[] = []
  for (const hits of normalCoilHits.values()) {
    if (hits.length > 1) {
      doubleCoilOperands.push(hits[0]!.operand)
      for (const hit of hits) {
        diagnostics.push({
          id: `diag-${++seq}`,
          severity: 'warning',
          code: 'double_coil',
          rungIndex: hit.rungIndex,
          trail: hit.trail,
          elementLabel: `线圈 ${hit.operand}`,
          message: `[网络 ${hit.rungIndex + 1} · 线圈 ${hit.operand}]：双线圈警告（同一输出在多个网络被普通线圈重复驱动）`,
        })
      }
    }
  }

  const hasError = diagnostics.some((d) => d.severity === 'error')
  return {
    ok: !hasError,
    diagnostics,
    doubleCoilOperands,
    rungCount: routine.rungs.length,
    instructionCount,
    hasUnreadableText,
  }
}

/**
 * Headless self-check evaluator (`feature-plc-editor.md` §7 & AC-6):
 * Resets a clean isolated scene instance, downloads the student's LD source, runs the
 * standard scripted sequence at 100Hz, and verifies `metrics.completedCycles >= 1`
 * with `0` safety interlock alarms — NEVER leaking any reference solution.
 */
export function runLadderSelfCheck(params: {
  readonly sceneId: BenchmarkAutomationSceneId
  readonly source: string
  readonly brand?: PlcBrand
  readonly targetProfile?: PlcTargetProfile
  readonly wiringMode?: WiringMode
  readonly ioMappings?: readonly IoMappingEntry[]
  readonly cabinetWires?: readonly CabinetWireEndpointLike[]
  readonly cabinetComponents?: readonly CabinetComponentLike[]
  readonly maxSteps?: number
}): LadderSelfCheckResult {
  const compile = compileAndDiagnoseLadder(params.source)
  if (!compile.ok) {
    return {
      status: 'compile_error',
      passed: false,
      completedCycles: 0,
      simTimeSeconds: 0,
      summary: '编译未通过：请先修复标红元素的语法或未定义操作数错误。',
      diagnostics: compile.diagnostics,
    }
  }

  const upi = new UpiSeqLockBuffer()
  const coord = new AutomationSceneCoordinator(upi)
  coord.loadScene(params.sceneId, {
    brand: params.brand ?? 'SIEMENS',
    targetProfile: params.targetProfile ?? 'SIMULATOR',
    wiringMode: params.wiringMode ?? 'SOFT_IO_MAPPING',
    ioMappings: params.ioMappings,
    preserveEmptyIoMappings: params.ioMappings !== undefined,
    cabinetWires: params.cabinetWires,
    cabinetComponents: params.cabinetComponents,
    autoStartBuiltinDemo: false,
  })
  const loaded = coord.loadCustomStSource(params.source)
  if (!loaded.ok) {
    return {
      status: 'compile_error',
      passed: false,
      completedCycles: 0,
      simTimeSeconds: 0,
      summary: `编译未通过：${loaded.error}`,
      diagnostics: compile.diagnostics,
    }
  }

  coord.setBuiltinPlcRunning(true)
  const maxSteps = params.maxSteps ?? 2600
  let lastSnap = coord.step(0.01, 1, false)
  let firstCycleTick: number | null = null

  for (let tick = 1; tick <= maxSteps; tick++) {
    if (tick > 1) {
      lastSnap = coord.step(0.01, tick, false)
    }
    if (!lastSnap) break

    if (lastSnap.safety.totalTriggeredCount > 0 || lastSnap.safety.activeAlarms.length > 0) {
      const alarm = lastSnap.safety.activeAlarms[0]
      const alarmMessage = alarm?.message ?? '工艺安全联锁越限告警'
      return {
        status: 'safety_alarm',
        passed: false,
        completedCycles: lastSnap.metrics.completedCycles,
        simTimeSeconds: lastSnap.simTimeSeconds,
        alarmMessage,
        summary: `触发安全联锁：${alarmMessage}`,
      }
    }

    if (lastSnap.metrics.completedCycles >= 1) {
      if (firstCycleTick === null) {
        firstCycleTick = tick
      }
      // Run an extra 0.5s tail check after completing 1st cycle to catch delayed interlock violations
      if (tick >= Math.max(150, firstCycleTick + 50)) {
        return {
          status: 'passed',
          passed: true,
          completedCycles: lastSnap.metrics.completedCycles,
          simTimeSeconds: lastSnap.simTimeSeconds,
          summary: `自检通过：已在 ${lastSnap.simTimeSeconds.toFixed(1)}s 内完成 ${lastSnap.metrics.completedCycles} 个工艺循环，安全联锁 0 告警。`,
        }
      }
    }
  }

  const finalCycles = lastSnap?.metrics.completedCycles ?? 0
  const finalTime = lastSnap?.simTimeSeconds ?? 0
  if (finalCycles >= 1 && (lastSnap?.safety.totalTriggeredCount ?? 0) === 0) {
    return {
      status: 'passed',
      passed: true,
      completedCycles: finalCycles,
      simTimeSeconds: finalTime,
      summary: `自检通过：已在 ${finalTime.toFixed(1)}s 内完成 ${finalCycles} 个工艺循环，安全联锁 0 告警。`,
    }
  }

  return {
    status: 'incomplete_cycle',
    passed: false,
    completedCycles: finalCycles,
    simTimeSeconds: finalTime,
    summary: '未完成工艺循环：在限定时间内未完成有效工艺循环，请检查启停自锁、定时/计数参数及输出驱动条件。',
  }
}
