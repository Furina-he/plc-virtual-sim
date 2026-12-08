import {
  DEVICE_PEDIA_CATALOG,
  ELECTRICAL_LABS,
  hasInstalledPediaModel,
  type DevicePediaEntry,
  type DevicePediaFamilyId,
} from '@plc-sim/training-packs'

export type PediaFamilyFilter = 'all' | DevicePediaFamilyId

export type PediaViewMode =
  | 'ready'
  | 'loading'
  | 'partial'
  | 'unavailable'
  | 'corrupted'

export function filterPediaCatalog(
  family: PediaFamilyFilter,
  query: string,
): readonly DevicePediaEntry[] {
  const q = query.trim().toLowerCase()
  return DEVICE_PEDIA_CATALOG.filter((entry) => {
    if (family !== 'all' && entry.family !== family) return false
    if (!q) return true
    return (
      entry.id.toLowerCase().includes(q) ||
      entry.name.toLowerCase().includes(q) ||
      entry.gbSymbol.toLowerCase().includes(q) ||
      entry.typicalModel.toLowerCase().includes(q) ||
      entry.structureDesc.toLowerCase().includes(q)
    )
  })
}

export function resolvePediaModelUrl(
  entry: DevicePediaEntry,
  overrideUrl?: string,
): string | null {
  if (overrideUrl) return overrideUrl
  if (!hasInstalledPediaModel(entry.id)) return null
  const clean = entry.pediaGlbPath.replace(/^\/+/, '')
  return `/${clean}`
}

export function resolvePediaViewMode(params: {
  readonly entry: DevicePediaEntry
  readonly modelInstalled: boolean
  readonly loadState: 'idle' | 'loading' | 'ready' | 'corrupted'
}): PediaViewMode {
  if (!params.modelInstalled) return 'unavailable'
  if (params.loadState === 'corrupted') return 'corrupted'
  if (params.loadState === 'loading') return 'loading'
  if (!params.entry.supportsExplosion) return 'partial'
  return 'ready'
}

export function findRelatedElectricalLabs(entry: DevicePediaEntry) {
  const sym = entry.gbSymbol.toUpperCase()
  const matched = ELECTRICAL_LABS.filter((lab) => {
    const bom = lab.bomSummary.toUpperCase()
    return (
      bom.includes(sym) ||
      (entry.id === 'motor-3ph' && bom.includes('M1')) ||
      (entry.id === 'mcb-3p' && bom.includes('QF')) ||
      (entry.id === 'fuse-rt18' && bom.includes('FU')) ||
      (entry.id === 'contactor-ac' && bom.includes('KM')) ||
      (entry.id === 'thermal-relay-fr' && bom.includes('FR')) ||
      (entry.id === 'timer-kt' && bom.includes('KT')) ||
      (entry.id === 'push-button-sb' && bom.includes('SB')) ||
      (entry.id === 'transformer-tc' && bom.includes('TC'))
    )
  })
  return matched.slice(0, 4)
}

/**
 * Dense multi-terminal industrial devices (e.g., 16-terminal contactors, 13-terminal VFDs,
 * PLCs) hide 3D terminal pills by default so the inspection viewport stays clean and
 * unobstructed; students toggle `[端子]` on demand to reveal terminal pins.
 */
export function shouldDefaultShowPediaTerminals(
  entry: Pick<DevicePediaEntry, 'terminals'>,
): boolean {
  return entry.terminals.length > 0 && entry.terminals.length <= 6
}

export const DEFAULT_PEDIA_DEVICE_ID = 'contactor-ac'
