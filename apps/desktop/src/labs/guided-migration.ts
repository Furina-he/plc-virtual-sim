import { GUIDED_TEMPLATE_VERSION, hashText, resolveSavedLadderSourceForMode, type PlcProject } from '@plc-sim/core'
import { elementAt, isBranch, printRung, readLadder, updateLeaf, writeLadder, type Rung, type RungItem } from '@plc-sim/plc-runtime'
import { DEMO_LADDER_PROGRAMS, deriveGuidedLadderSource } from '@plc-sim/sim-worker'
import { getGuidedLadderBlanks, isPlcEditorOpenScene, type GuidedBlankSpec, type PlcEditorOpenSceneId } from '@plc-sim/training-packs'

const legacySlots: Record<string, Pick<GuidedBlankSpec, 'rungIndex' | 'trail'>> = {
  'a03-ew-green': { rungIndex: 9, trail: [2] },
  'a13-belt': { rungIndex: 6, trail: [1] },
  'a20-ctu-pv': { rungIndex: 3, trail: [3] },
  'a20-prod-belt': { rungIndex: 10, trail: [2] },
}

const PACKING_V014_BLANK_RUNG_HASH = '879:o4l313xob9'

function serialOutputs(rung: Rung): string {
  const last = rung.elements.at(-1)
  if (!isBranch(last) || !last.paths.every((path) => path.length === 1 && path[0]?.type === 'coil')) return printRung(rung)
  return printRung({ ...rung, elements: [...rung.elements.slice(0, -1), ...last.paths.flat()] })
}

export function restoreGuidedSource(sceneId: PlcEditorOpenSceneId, saved: string, version?: number) {
  const demo = DEMO_LADDER_PROGRAMS[sceneId]
  const blanks = getGuidedLadderBlanks(sceneId)
  const empty = deriveGuidedLadderSource(demo, blanks)
  const failed = { source: empty, backup: saved }
  try {
    const routines = readLadder(saved)
    const routine = routines[0]
    if (routines.length !== 1 || !routine || routine.unreadable.length || (version ?? 1) > GUIDED_TEMPLATE_VERSION) return failed
    if (saved === demo || saved === empty) return { source: saved, backup: undefined }
    let rungs = readLadder(empty)[0]!.rungs
    const legacyVersion = (version ?? 1) < GUIDED_TEMPLATE_VERSION
    const oldPacking = legacyVersion && sceneId === 'A-20' && routine.rungs.length === 14
    if (oldPacking) {
      const masked = deriveGuidedLadderSource(saved, blanks.map((blank) => ({ ...blank, ...legacySlots[blank.id] })))
      const structure = readLadder(masked)[0]!.rungs.map(printRung).join('\n')
      if (hashText(structure) !== PACKING_V014_BLANK_RUNG_HASH) return failed
    }
    if (!oldPacking && routine.rungs.length !== rungs.length) return failed
    let remainingBlanks = 0
    for (const blank of blanks) {
      const target = { rung: blank.rungIndex, trail: [...blank.trail] }
      const legacy = legacySlots[blank.id]
      const useLegacy = legacyVersion && legacy && (oldPacking || (sceneId !== 'A-20' && !elementAt(routine.rungs, target)))
      const origin = useLegacy ? { rung: legacy.rungIndex, trail: [...legacy.trail] } : target
      const answer = elementAt(routine.rungs, origin)
      if (!answer || isBranch(answer) || answer.type !== blank.expectedKind) return failed
      if (answer.type !== 'box' && answer.mode !== blank.expectedMode) return failed
      const destination = elementAt(rungs, target)
      if (!destination || isBranch(destination) || destination.type !== answer.type) return failed
      if (answer.type === 'box' && (destination.type !== 'box' || answer.head !== destination.head)) return failed
      const value = answer.type === 'box'
        ? answer.pins.find((pin) => pin.name.toUpperCase() === blank.blankPinName)?.value
        : answer.operand
      if (!value) return failed
      if (value === '?') remainingBlanks++
      rungs = updateLeaf(rungs, target, (leaf: RungItem) => {
        if (leaf.type === 'box') leaf.pins.find((pin) => pin.name.toUpperCase() === blank.blankPinName)!.value = value
        else leaf.operand = value
      })
    }
    if (routine.rungs.map(printRung).join(' ').split('?').length - 1 !== remainingBlanks) return failed
    if (!oldPacking && routine.rungs.some((rung, index) => {
      if (printRung(rung) === printRung(rungs[index]!)) return false
      if (sceneId === 'A-13' && index === 1) return printRung(rung) !== '|btn_stop| MOVE(IN := 0, OUT => active_code)'
      if (!legacyVersion) return true
      if (sceneId === 'A-20' && index === 3) return !printRung(rung).endsWith(' (cnt_reset)')
      if (sceneId === 'A-20' && index === 4) return !printRung(rung).includes('|step_fill_count| |sq_product_drop| c_items(')
      return serialOutputs(rung) !== serialOutputs(rungs[index]!)
    })) return failed
    const source = writeLadder(demo, 0, rungs)
    return { source, backup: undefined }
  } catch {
    return failed
  }
}

export function migrateGuidedPrograms(project: PlcProject): PlcProject {
  if (!project.plcPrograms) return project
  const programs = { ...project.plcPrograms }
  let changed = false
  for (const [sceneId, record] of Object.entries(programs)) {
    const saved = resolveSavedLadderSourceForMode(record, 'guided')
    if (!saved || !isPlcEditorOpenScene(sceneId)) continue
    const restored = restoreGuidedSource(sceneId, saved, record.guidedTemplateVersion)
    if (saved === restored.source && record.guidedTemplateVersion === GUIDED_TEMPLATE_VERSION) continue
    programs[sceneId] = {
      ...record,
      ...(record.mode === 'guided' ? { source: restored.source } : {}),
      byMode: { ...record.byMode, guided: restored.source },
      guidedTemplateVersion: GUIDED_TEMPLATE_VERSION,
      ...(restored.backup ? { guidedBackup: restored.backup } : {}),
      ...(saved !== restored.source ? { progressByMode: { ...record.progressByMode, guided: {} } } : {}),
    }
    changed = true
  }
  return changed ? { ...project, plcPrograms: programs } : project
}
