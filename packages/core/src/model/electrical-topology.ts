import type { WireColor, WireInstance } from './index'
import { MAX_WIRES_PER_TERMINAL, terminalKey } from './electrical-rules'

/**
 * Pure electrical equipotential topology equivalence engine using Disjoint-Set Union (Union-Find).
 *
 * Replaces fragile edge-by-edge `canonicalEdgeKey` matching across guidance, schematics, and
 * kernel troubleshooting verification so electrically equivalent wiring (e.g., self-hold bus
 * permutations, multi-station parallel chains, reversed neutral daisy-chains, or transition
 * `TERMINAL_BLOCK` bridging) is accurately accepted while cross-net shorts and unused-terminal
 * miswires are reliably detected.
 */

export type CircuitWireGroup = 'power' | 'control'

export interface ElectricalTopologyWireLike {
  readonly id: string
  readonly fromComponentId: string
  readonly fromTerminalId: string
  readonly toComponentId: string
  readonly toTerminalId: string
  readonly color?: WireColor
  readonly crossSectionMm2?: number
}

export interface ElectricalTopologyDeviceLike {
  readonly id: string
  readonly kind?: string
  readonly catalogId?: string
  readonly parameters?: Readonly<Record<string, unknown>>
}

export interface ElectricalTopologyOptions<TRef extends ElectricalTopologyWireLike = WireInstance> {
  /** Mounted/circuit devices; `TERMINAL_BLOCK` devices implicitly bridge `id:1 <-> id:2`. */
  readonly devices?: readonly ElectricalTopologyDeviceLike[]
  /** Optional explicit internal conductive terminal pairs `[keyA, keyB]`. */
  readonly internalBridges?: readonly (readonly [string, string])[]
  /** Physical per-terminal wire capacity (defaults to `MAX_WIRES_PER_TERMINAL = 2`). */
  readonly maxWiresPerTerminal?: number
  /** Optional classifier splitting reference edges into power vs control counts. */
  readonly classifyReferenceWire?: (wire: TRef) => CircuitWireGroup
}

export interface MissingWireSuggestion<TRef extends ElectricalTopologyWireLike = WireInstance> {
  readonly id: string
  readonly fromComponentId: string
  readonly fromTerminalId: string
  readonly toComponentId: string
  readonly toTerminalId: string
  readonly fromKey: string
  readonly toKey: string
  readonly circuitGroup: CircuitWireGroup
  readonly color: WireColor
  readonly crossSectionMm2: number
  readonly synthesized: boolean
  readonly referenceWire: TRef
}

export interface TerminalLimitViolation {
  readonly terminalKey: string
  readonly count: number
  readonly limit: number
}

export interface ElectricalTopologyEvaluation<
  TRef extends ElectricalTopologyWireLike = WireInstance,
  TUser extends ElectricalTopologyWireLike = WireInstance,
> {
  /** Whether user wires achieve the exact reference equipotential partition with zero wrong wires or terminal overflows. */
  readonly isEquivalent: boolean
  /** User wires that cross distinct reference nets, connect to unused isolated terminals, or form self-loops. */
  readonly wrongWires: readonly TUser[]
  readonly wrongWireIds: readonly string[]
  readonly wrongWireIdSet: ReadonlySet<string>
  /** Redundant same-net cycle wires inside a 2/2-saturated component that block connecting remaining terminals of that net. */
  readonly saturatedLoopWires: readonly TUser[]
  readonly saturatedLoopWireIds: readonly string[]
  readonly saturatedLoopWireIdSet: ReadonlySet<string>
  /** Number of missing inter-component merges currently blocked by 2/2 terminal saturation (never emitted as illegal suggestions). */
  readonly blockedMissingEdgeCount: number
  /** Valid user wires lying strictly within a single reference equipotential net. */
  readonly validWires: readonly TUser[]
  /** Exactly `N - 1` minus achieved-merges missing edges needed to complete all reference nets, bypassing `2/2` saturated terminals. */
  readonly missingWireSuggestions: readonly MissingWireSuggestion<TRef>[]
  readonly powerMatchedCount: number
  readonly powerTotalCount: number
  readonly controlMatchedCount: number
  readonly controlTotalCount: number
  readonly matchedEdgeCount: number
  readonly totalRequiredEdgeCount: number
  readonly terminalDegree: ReadonlyMap<string, number>
  readonly terminalLimitViolations: readonly TerminalLimitViolation[]
  /** Returns true when two terminal keys are electrically connected by valid user wires (or internal bridges). */
  areTerminalsConnected(keyA: string, keyB: string): boolean
  /** Returns the canonical reference equipotential net ID for a terminal key, or null if unused. */
  getReferenceNetId(key: string): string | null
  /** Returns all valid user wires belonging to the connected component containing `key`. */
  getValidWiresInComponent(key: string): readonly TUser[]
}

class DisjointSet {
  private readonly parent = new Map<string, string>()

  ensure(x: string): void {
    if (!this.parent.has(x)) {
      this.parent.set(x, x)
    }
  }

  find(x: string): string {
    const p = this.parent.get(x)
    if (p === undefined) {
      this.parent.set(x, x)
      return x
    }
    if (p === x) return x
    const root = this.find(p)
    this.parent.set(x, root)
    return root
  }

  union(a: string, b: string): boolean {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra === rb) return false
    // Deterministic lexical tie-break keeps root IDs stable across insertion orders
    if (ra < rb) {
      this.parent.set(rb, ra)
    } else {
      this.parent.set(ra, rb)
    }
    return true
  }

  connected(a: string, b: string): boolean {
    if (a === b) return true
    if (!this.parent.has(a) || !this.parent.has(b)) return false
    return this.find(a) === this.find(b)
  }

  clone(): DisjointSet {
    const copy = new DisjointSet()
    for (const [k, v] of this.parent.entries()) {
      copy.parent.set(k, v)
    }
    return copy
  }
}

export function defaultClassifyCircuitWireGroup(wire: ElectricalTopologyWireLike): CircuitWireGroup {
  if (
    wire.color === 'L1_YELLOW' ||
    wire.color === 'L2_GREEN' ||
    wire.color === 'L3_RED' ||
    wire.color === 'PE_YELLOW_GREEN'
  ) {
    return 'power'
  }
  // Aligned with GB/T spec (`feature-circuit-and-faults.md`): 1.5 / 2.5 / 4.0 mm² belong to main power circuits
  // (including KM->FR->M1 load feeders and E-08 dynamic-braking main branches); <= 1.0 mm² are control/signal.
  return (wire.crossSectionMm2 ?? 1.0) >= 1.5 ? 'power' : 'control'
}

function splitTerminalKey(key: string): readonly [string, string] {
  const sep = key.indexOf(':')
  if (sep <= 0) return [key, '']
  return [key.slice(0, sep), key.slice(sep + 1)]
}

function isTerminalBlockDevice(dev: ElectricalTopologyDeviceLike): boolean {
  if (dev.kind === 'TERMINAL_BLOCK') return true
  if (dev.catalogId === 'terminal-block-xt') return true
  if (dev.parameters && dev.parameters.engineKind === 'TERMINAL_BLOCK') return true
  return false
}

function collectInternalBridges(
  devices?: readonly ElectricalTopologyDeviceLike[],
  explicitBridges?: readonly (readonly [string, string])[],
): readonly (readonly [string, string])[] {
  const out: (readonly [string, string])[] = []
  const seen = new Set<string>()
  const pushPair = (a: string, b: string): void => {
    if (!a || !b || a === b) return
    const sig = a < b ? `${a}<->${b}` : `${b}<->${a}`
    if (seen.has(sig)) return
    seen.add(sig)
    out.push([a, b])
  }
  if (devices) {
    for (const d of devices) {
      if (isTerminalBlockDevice(d)) {
        pushPair(terminalKey(d.id, '1'), terminalKey(d.id, '2'))
      }
    }
  }
  if (explicitBridges) {
    for (const [a, b] of explicitBridges) {
      pushPair(a, b)
    }
  }
  return out
}

interface RefEdgeEntry<TRef extends ElectricalTopologyWireLike> {
  readonly wire: TRef
  readonly fromKey: string
  readonly toKey: string
  readonly group: CircuitWireGroup
  readonly orderIndex: number
}

/**
 * Evaluates user wiring against a reference wire set using equipotential Union-Find.
 */
export function evaluateElectricalTopologyEquivalence<
  TRef extends ElectricalTopologyWireLike = WireInstance,
  TUser extends ElectricalTopologyWireLike = WireInstance,
>(
  referenceWires: readonly TRef[],
  userWires: readonly TUser[],
  options: ElectricalTopologyOptions<TRef> = {},
): ElectricalTopologyEvaluation<TRef, TUser> {
  const maxWiresPerTerminal = options.maxWiresPerTerminal ?? MAX_WIRES_PER_TERMINAL
  const classify = options.classifyReferenceWire ?? defaultClassifyCircuitWireGroup
  const internalBridges = collectInternalBridges(options.devices, options.internalBridges)
  const bridgeTerminalSet = new Set<string>()
  for (const [a, b] of internalBridges) {
    bridgeTerminalSet.add(a)
    bridgeTerminalSet.add(b)
  }

  // 1. Build reference equipotential partition (`refDsu`) from `referenceWires` + `internalBridges`
  const refDsu = new DisjointSet()
  for (const [a, b] of internalBridges) {
    refDsu.union(a, b)
  }

  const refEndpointOrder: string[] = []
  const refEndpointSet = new Set<string>()
  const rawRefEdges: RefEdgeEntry<TRef>[] = []

  const touchRefEndpoint = (key: string): void => {
    if (!refEndpointSet.has(key)) {
      refEndpointSet.add(key)
      refEndpointOrder.push(key)
    }
    refDsu.ensure(key)
  }

  referenceWires.forEach((wire, idx) => {
    const fromKey = terminalKey(wire.fromComponentId, wire.fromTerminalId)
    const toKey = terminalKey(wire.toComponentId, wire.toTerminalId)
    if (fromKey === toKey) return
    touchRefEndpoint(fromKey)
    touchRefEndpoint(toKey)
    refDsu.union(fromKey, toKey)
    rawRefEdges.push({
      wire,
      fromKey,
      toKey,
      group: classify(wire),
      orderIndex: idx,
    })
  })

  // Map every terminal belonging to an active reference net (including bridged TB mates)
  const refNetByTerminal = new Map<string, string>()
  const refNetOrder: string[] = []
  const refNetTerminals = new Map<string, string[]>()

  const registerNetTerminal = (key: string): void => {
    const netId = refDsu.find(key)
    if (!refNetByTerminal.has(key)) {
      refNetByTerminal.set(key, netId)
      let list = refNetTerminals.get(netId)
      if (!list) {
        list = []
        refNetTerminals.set(netId, list)
        refNetOrder.push(netId)
      }
      list.push(key)
    }
  }

  for (const key of refEndpointOrder) {
    registerNetTerminal(key)
  }
  for (const [a, b] of internalBridges) {
    if (refNetByTerminal.has(a) && !refNetByTerminal.has(b)) {
      refNetByTerminal.set(b, refNetByTerminal.get(a)!)
    } else if (refNetByTerminal.has(b) && !refNetByTerminal.has(a)) {
      refNetByTerminal.set(a, refNetByTerminal.get(b)!)
    }
  }

  // Extract spanning-tree reference edges per net (power edges prioritized before control edges)
  const refTreeDsu = new DisjointSet()
  for (const [a, b] of internalBridges) {
    refTreeDsu.union(a, b)
  }
  const orderedRefEdges = [...rawRefEdges].sort((a, b) => {
    if (a.group !== b.group) return a.group === 'power' ? -1 : 1
    return a.orderIndex - b.orderIndex
  })
  const spanningRefEdgesByNet = new Map<string, RefEdgeEntry<TRef>[]>()
  let powerTotalCount = 0
  let controlTotalCount = 0

  for (const edge of orderedRefEdges) {
    if (refTreeDsu.union(edge.fromKey, edge.toKey)) {
      const netId = refNetByTerminal.get(edge.fromKey)!
      let list = spanningRefEdgesByNet.get(netId)
      if (!list) {
        list = []
        spanningRefEdgesByNet.set(netId, list)
      }
      list.push(edge)
      if (edge.group === 'power') powerTotalCount += 1
      else controlTotalCount += 1
    }
  }

  // 2. Count per-terminal wire degrees and partition user wires into valid vs wrong
  const terminalDegree = new Map<string, number>()
  const bumpDegree = (key: string): void => {
    terminalDegree.set(key, (terminalDegree.get(key) ?? 0) + 1)
  }
  for (const w of userWires) {
    bumpDegree(terminalKey(w.fromComponentId, w.fromTerminalId))
    bumpDegree(terminalKey(w.toComponentId, w.toTerminalId))
  }

  const terminalLimitViolations: TerminalLimitViolation[] = []
  for (const [key, count] of terminalDegree.entries()) {
    if (count > maxWiresPerTerminal) {
      terminalLimitViolations.push({ terminalKey: key, count, limit: maxWiresPerTerminal })
    }
  }

  const wrongWires: TUser[] = []
  const validWires: TUser[] = []
  const bridgeCandidateWires: TUser[] = []

  for (const w of userWires) {
    const u = terminalKey(w.fromComponentId, w.fromTerminalId)
    const v = terminalKey(w.toComponentId, w.toTerminalId)
    if (u === v) {
      wrongWires.push(w)
      continue
    }
    const netU = refNetByTerminal.get(u)
    const netV = refNetByTerminal.get(v)
    if (netU !== undefined && netV !== undefined) {
      if (netU === netV) {
        validWires.push(w)
      } else {
        wrongWires.push(w)
      }
      continue
    }
    const uAllowed = netU !== undefined || bridgeTerminalSet.has(u)
    const vAllowed = netV !== undefined || bridgeTerminalSet.has(v)
    if (!uAllowed || !vAllowed) {
      wrongWires.push(w)
      continue
    }
    bridgeCandidateWires.push(w)
  }

  // Validate transition TERMINAL_BLOCK wires that are not explicitly listed in `referenceWires`:
  // allowed iff their bridged component touches exactly one reference net (never crossing two nets).
  if (bridgeCandidateWires.length > 0) {
    const tbDsu = new DisjointSet()
    for (const [a, b] of internalBridges) {
      tbDsu.union(a, b)
    }
    for (const w of bridgeCandidateWires) {
      tbDsu.union(
        terminalKey(w.fromComponentId, w.fromTerminalId),
        terminalKey(w.toComponentId, w.toTerminalId),
      )
    }
    const touchedNetsByRoot = new Map<string, Set<string>>()
    for (const w of bridgeCandidateWires) {
      const u = terminalKey(w.fromComponentId, w.fromTerminalId)
      const v = terminalKey(w.toComponentId, w.toTerminalId)
      const root = tbDsu.find(u)
      let nets = touchedNetsByRoot.get(root)
      if (!nets) {
        nets = new Set<string>()
        touchedNetsByRoot.set(root, nets)
      }
      const nu = refNetByTerminal.get(u)
      const nv = refNetByTerminal.get(v)
      if (nu !== undefined) nets.add(nu)
      if (nv !== undefined) nets.add(nv)
    }
    for (const w of bridgeCandidateWires) {
      const root = tbDsu.find(terminalKey(w.fromComponentId, w.fromTerminalId))
      const touched = touchedNetsByRoot.get(root)
      if (touched && touched.size === 1) {
        validWires.push(w)
      } else {
        wrongWires.push(w)
      }
    }
  }

  // 3. Build valid user equipotential graph (`validUserDsu`) and valid-only terminal degrees
  const validUserDsu = new DisjointSet()
  for (const [a, b] of internalBridges) {
    validUserDsu.union(a, b)
  }
  const validDegree = new Map<string, number>()
  for (const w of validWires) {
    const u = terminalKey(w.fromComponentId, w.fromTerminalId)
    const v = terminalKey(w.toComponentId, w.toTerminalId)
    validUserDsu.union(u, v)
    validDegree.set(u, (validDegree.get(u) ?? 0) + 1)
    validDegree.set(v, (validDegree.get(v) ?? 0) + 1)
  }

  // Index valid wires by connected component root for schematic loose-wire inspection
  const validWiresByCompRoot = new Map<string, TUser[]>()
  for (const w of validWires) {
    const root = validUserDsu.find(terminalKey(w.fromComponentId, w.fromTerminalId))
    let list = validWiresByCompRoot.get(root)
    if (!list) {
      list = []
      validWiresByCompRoot.set(root, list)
    }
    list.push(w)
  }

  // 4. Compute exact `N - 1` missing wire suggestions per reference net, NEVER recommending a 3rd wire
  // onto a terminal already at `maxWiresPerTerminal` (2/2). When a closed same-net loop saturates every
  // terminal in a disconnected component, report the redundant cycle wire(s) in `saturatedLoopWires`.
  const planDsu = validUserDsu.clone()
  const planDegree = new Map<string, number>(terminalDegree)
  const missingWireSuggestions: MissingWireSuggestion<TRef>[] = []
  const saturatedLoopWires: TUser[] = []
  const saturatedLoopSeenIds = new Set<string>()
  let blockedPowerCount = 0
  let blockedControlCount = 0

  const countNetComponents = (terminals: readonly string[]): number => {
    const roots = new Set<string>()
    for (const t of terminals) {
      roots.add(planDsu.find(t))
    }
    return roots.size
  }

  const collectRedundantCycleWiresForSaturatedComponents = (netTerms: readonly string[]): void => {
    const compRoots = new Set<string>()
    for (const t of netTerms) {
      compRoots.add(validUserDsu.find(t))
    }
    for (const compRoot of compRoots) {
      const compTerms = netTerms.filter((t) => validUserDsu.find(t) === compRoot)
      const hasOpenTerminal = compTerms.some(
        (t) => (terminalDegree.get(t) ?? 0) < maxWiresPerTerminal,
      )
      if (hasOpenTerminal) continue
      const compWires = validWiresByCompRoot.get(compRoot) ?? []
      if (compWires.length === 0) continue

      const treeDsu = new DisjointSet()
      for (const [a, b] of internalBridges) {
        treeDsu.union(a, b)
      }
      for (const w of compWires) {
        const u = terminalKey(w.fromComponentId, w.fromTerminalId)
        const v = terminalKey(w.toComponentId, w.toTerminalId)
        if (!treeDsu.union(u, v)) {
          if (!saturatedLoopSeenIds.has(w.id)) {
            saturatedLoopSeenIds.add(w.id)
            saturatedLoopWires.push(w)
          }
        }
      }
    }
  }

  for (const netId of refNetOrder) {
    const netTerms = refNetTerminals.get(netId) ?? []
    const netEdges = spanningRefEdgesByNet.get(netId) ?? []
    if (netTerms.length <= 1 || netEdges.length === 0) continue

    while (countNetComponents(netTerms) > 1) {
      // Priority 1: reference edge crossing two distinct components with both endpoints < maxWiresPerTerminal
      let chosenRef: RefEdgeEntry<TRef> | null = null
      for (const re of netEdges) {
        if (planDsu.connected(re.fromKey, re.toKey)) continue
        const degFrom = planDegree.get(re.fromKey) ?? 0
        const degTo = planDegree.get(re.toKey) ?? 0
        if (degFrom < maxWiresPerTerminal && degTo < maxWiresPerTerminal) {
          chosenRef = re
          break
        }
      }

      if (chosenRef) {
        missingWireSuggestions.push({
          id: chosenRef.wire.id,
          fromComponentId: chosenRef.wire.fromComponentId,
          fromTerminalId: chosenRef.wire.fromTerminalId,
          toComponentId: chosenRef.wire.toComponentId,
          toTerminalId: chosenRef.wire.toTerminalId,
          fromKey: chosenRef.fromKey,
          toKey: chosenRef.toKey,
          circuitGroup: chosenRef.group,
          color: chosenRef.wire.color ?? (chosenRef.group === 'power' ? 'CTRL_BLACK' : 'CTRL_RED'),
          crossSectionMm2:
            chosenRef.wire.crossSectionMm2 ?? (chosenRef.group === 'power' ? 1.5 : 1.0),
          synthesized: false,
          referenceWire: chosenRef.wire,
        })
        planDsu.union(chosenRef.fromKey, chosenRef.toKey)
        planDegree.set(chosenRef.fromKey, (planDegree.get(chosenRef.fromKey) ?? 0) + 1)
        planDegree.set(chosenRef.toKey, (planDegree.get(chosenRef.toKey) ?? 0) + 1)
        continue
      }

      // Priority 2: a hub terminal is already saturated (2/2) by equivalent wiring -> synthesize
      // an equivalent edge strictly between unsaturated (< 2) terminals across two distinct components.
      const templateEdge = netEdges.find((re) => !planDsu.connected(re.fromKey, re.toKey)) ?? netEdges[0]!
      const compFromRoot = planDsu.find(templateEdge.fromKey)
      const compToRoot = planDsu.find(templateEdge.toKey)

      const pickBestOpenInComponent = (compRoot: string, preferredKey?: string): string | null => {
        if (preferredKey && (planDegree.get(preferredKey) ?? 0) < maxWiresPerTerminal) {
          return preferredKey
        }
        let bestKey: string | null = null
        let bestDeg = Infinity
        for (const t of netTerms) {
          if (planDsu.find(t) !== compRoot) continue
          const deg = planDegree.get(t) ?? 0
          if (deg < maxWiresPerTerminal && deg < bestDeg) {
            bestDeg = deg
            bestKey = t
          }
        }
        return bestKey
      }

      let fromPick = pickBestOpenInComponent(compFromRoot, templateEdge.fromKey)
      let toPick = pickBestOpenInComponent(compToRoot, templateEdge.toKey)

      if (!fromPick || !toPick) {
        // Fallback across any two distinct components of this net that still have open (< 2) terminals
        const openByComp: { root: string; key: string }[] = []
        const seenComp = new Set<string>()
        for (const t of netTerms) {
          const r = planDsu.find(t)
          if (seenComp.has(r)) continue
          seenComp.add(r)
          const cand = pickBestOpenInComponent(r)
          if (cand) openByComp.push({ root: r, key: cand })
        }
        if (openByComp.length >= 2) {
          fromPick = openByComp[0]!.key
          toPick = openByComp[1]!.key
        } else {
          // At least one disconnected component is 100% saturated (2/2 on every terminal, e.g. closed loop).
          // NEVER emit an illegal 3rd-wire suggestion; surface redundant loop wire(s) to disconnect first.
          const remainingMerges = Math.max(1, countNetComponents(netTerms) - 1)
          if (templateEdge.group === 'power') blockedPowerCount += remainingMerges
          else blockedControlCount += remainingMerges
          collectRedundantCycleWiresForSaturatedComponents(netTerms)
          break
        }
      }

      const [fromComponentId, fromTerminalId] = splitTerminalKey(fromPick)
      const [toComponentId, toTerminalId] = splitTerminalKey(toPick)
      missingWireSuggestions.push({
        id: `synth_${templateEdge.wire.id}_${fromPick}_${toPick}`,
        fromComponentId,
        fromTerminalId,
        toComponentId,
        toTerminalId,
        fromKey: fromPick,
        toKey: toPick,
        circuitGroup: templateEdge.group,
        color:
          templateEdge.wire.color ?? (templateEdge.group === 'power' ? 'CTRL_BLACK' : 'CTRL_RED'),
        crossSectionMm2:
          templateEdge.wire.crossSectionMm2 ?? (templateEdge.group === 'power' ? 1.5 : 1.0),
        synthesized: true,
        referenceWire: templateEdge.wire,
      })
      planDsu.union(fromPick, toPick)
      planDegree.set(fromPick, (planDegree.get(fromPick) ?? 0) + 1)
      planDegree.set(toPick, (planDegree.get(toPick) ?? 0) + 1)
    }
  }

  // Keep power suggestions ahead of control suggestions (preserving net order within each group)
  missingWireSuggestions.sort((a, b) => {
    if (a.circuitGroup === b.circuitGroup) return 0
    return a.circuitGroup === 'power' ? -1 : 1
  })

  let missingPowerCount = blockedPowerCount
  let missingControlCount = blockedControlCount
  for (const s of missingWireSuggestions) {
    if (s.circuitGroup === 'power') missingPowerCount += 1
    else missingControlCount += 1
  }

  const powerMatchedCount = Math.max(0, powerTotalCount - missingPowerCount)
  const controlMatchedCount = Math.max(0, controlTotalCount - missingControlCount)
  const matchedEdgeCount = powerMatchedCount + controlMatchedCount
  const totalRequiredEdgeCount = powerTotalCount + controlTotalCount

  const wrongWireIds = wrongWires.map((w) => w.id)
  const wrongWireIdSet = new Set(wrongWireIds)
  const saturatedLoopWireIds = saturatedLoopWires.map((w) => w.id)
  const saturatedLoopWireIdSet = new Set(saturatedLoopWireIds)
  const blockedMissingEdgeCount = blockedPowerCount + blockedControlCount

  const isEquivalent =
    wrongWires.length === 0 &&
    missingWireSuggestions.length === 0 &&
    blockedMissingEdgeCount === 0 &&
    terminalLimitViolations.length === 0

  return {
    isEquivalent,
    wrongWires,
    wrongWireIds,
    wrongWireIdSet,
    saturatedLoopWires,
    saturatedLoopWireIds,
    saturatedLoopWireIdSet,
    blockedMissingEdgeCount,
    validWires,
    missingWireSuggestions,
    powerMatchedCount,
    powerTotalCount,
    controlMatchedCount,
    controlTotalCount,
    matchedEdgeCount,
    totalRequiredEdgeCount,
    terminalDegree,
    terminalLimitViolations,
    areTerminalsConnected(keyA, keyB) {
      if (keyA === keyB) return true
      return validUserDsu.connected(keyA, keyB)
    },
    getReferenceNetId(key) {
      return refNetByTerminal.get(key) ?? null
    },
    getValidWiresInComponent(key) {
      if (!validDegree.has(key) && !bridgeTerminalSet.has(key)) return []
      const root = validUserDsu.find(key)
      return validWiresByCompRoot.get(root) ?? []
    },
  }
}

/**
 * Returns true iff `userWires` is electrically equivalent to `referenceWires` under equipotential
 * Union-Find (with optional `TERMINAL_BLOCK` `1-2` internal bridging) and obeys physical `<= 2`
 * wires per screw terminal.
 */
export function areWireTopologiesEquivalent<
  TRef extends ElectricalTopologyWireLike = WireInstance,
  TUser extends ElectricalTopologyWireLike = WireInstance,
>(
  referenceWires: readonly TRef[],
  userWires: readonly TUser[],
  options: ElectricalTopologyOptions<TRef> = {},
): boolean {
  return evaluateElectricalTopologyEquivalence(referenceWires, userWires, options).isEquivalent
}
