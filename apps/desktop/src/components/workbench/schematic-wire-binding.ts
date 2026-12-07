import {
  terminalKey,
  type ElectricalTopologyEvaluation,
  type ElectricalTopologyWireLike,
  type WireInstance,
} from '@plc-sim/core'

export interface SchematicTemplateEdgeLike {
  readonly refWireId: string
  readonly fromKey: string
  readonly toKey: string
}

export interface SchematicWireBindingResult {
  readonly resolvedTemplateWireMap: ReadonlyMap<string, WireInstance>
  readonly claimedWireIdSet: ReadonlySet<string>
}

function canonicalEdgeKey(a: string, b: string): string {
  return a < b ? `${a}<->${b}` : `${b}<->${a}`
}

interface AdjEdge {
  readonly to: string
  readonly wire: WireInstance | null
}

function buildAdjacency(
  wires: readonly WireInstance[],
  internalBridges: readonly (readonly [string, string])[],
): Map<string, AdjEdge[]> {
  const adj = new Map<string, AdjEdge[]>()
  const add = (u: string, v: string, wire: WireInstance | null): void => {
    let listU = adj.get(u)
    if (!listU) {
      listU = []
      adj.set(u, listU)
    }
    listU.push({ to: v, wire })
    let listV = adj.get(v)
    if (!listV) {
      listV = []
      adj.set(v, listV)
    }
    listV.push({ to: u, wire })
  }
  for (const w of wires) {
    const fk = terminalKey(w.fromComponentId, w.fromTerminalId)
    const tk = terminalKey(w.toComponentId, w.toTerminalId)
    if (fk !== tk) add(fk, tk, w)
  }
  for (const [a, b] of internalBridges) {
    if (a !== b) add(a, b, null)
  }
  return adj
}

function bfsDistances(
  start: string,
  adj: ReadonlyMap<string, readonly AdjEdge[]>,
  excludedWireId?: string,
): Map<string, number> {
  const dist = new Map<string, number>()
  dist.set(start, 0)
  const queue: string[] = [start]
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!
    const d = dist.get(cur)!
    const edges = adj.get(cur)
    if (!edges) continue
    for (const edge of edges) {
      if (excludedWireId && edge.wire?.id === excludedWireId) continue
      if (!dist.has(edge.to)) {
        dist.set(edge.to, d + 1)
        queue.push(edge.to)
      }
    }
  }
  return dist
}

/**
 * Finds real user wires lying strictly on a shortest simple path connecting `fromKey` and `toKey`
 * inside their valid equipotential component. Off-path side branches are strictly excluded so
 * removing a bound wire from the schematic can never destroy an unrelated branch while leaving
 * `fromKey` and `toKey` connected.
 *
 * Ordering priority:
 *   1. True cut-edges whose removal immediately disconnects `fromKey` from `toKey`
 *   2. Edges directly touching `fromKey` or `toKey`
 *   3. Remaining shortest-path edges
 */
export function findPathWireCandidates(
  fromKey: string,
  toKey: string,
  componentWires: readonly WireInstance[],
  internalBridges: readonly (readonly [string, string])[] = [],
): WireInstance[] {
  if (fromKey === toKey || componentWires.length === 0) return []
  const adj = buildAdjacency(componentWires, internalBridges)
  const distFrom = bfsDistances(fromKey, adj)
  const shortestLen = distFrom.get(toKey)
  if (shortestLen === undefined) return []
  const distTo = bfsDistances(toKey, adj)

  const onShortestPath: WireInstance[] = []
  for (const w of componentWires) {
    const u = terminalKey(w.fromComponentId, w.fromTerminalId)
    const v = terminalKey(w.toComponentId, w.toTerminalId)
    const du = distFrom.get(u)
    const dv = distFrom.get(v)
    const rdu = distTo.get(u)
    const rdv = distTo.get(v)
    const liesOnShortest =
      (du !== undefined && rdv !== undefined && du + 1 + rdv === shortestLen) ||
      (dv !== undefined && rdu !== undefined && dv + 1 + rdu === shortestLen)
    if (liesOnShortest) {
      onShortestPath.push(w)
    }
  }
  if (onShortestPath.length === 0) return []

  const scored = onShortestPath.map((w, idx) => {
    const u = terminalKey(w.fromComponentId, w.fromTerminalId)
    const v = terminalKey(w.toComponentId, w.toTerminalId)
    const distWithout = bfsDistances(fromKey, adj, w.id)
    const disconnectsEndpoints = !distWithout.has(toKey)
    const touchesEndpoint = u === fromKey || u === toKey || v === fromKey || v === toKey
    return { w, disconnectsEndpoints, touchesEndpoint, idx }
  })

  scored.sort((a, b) => {
    if (a.disconnectsEndpoints !== b.disconnectsEndpoints) {
      return a.disconnectsEndpoints ? -1 : 1
    }
    if (a.touchesEndpoint !== b.touchesEndpoint) {
      return a.touchesEndpoint ? -1 : 1
    }
    return a.idx - b.idx
  })

  return scored.map((entry) => entry.w)
}

/**
 * Resolves clickable physical user wire bindings for schematic template edges:
 *   - Pass 1: exact endpoint-to-endpoint matches.
 *   - Pass 2: maximum bipartite matching (Kuhn's augmenting-path algorithm) between remaining
 *     equipotentially connected template edges and unclaimed real wires lying STRICTLY on each
 *     edge's connecting path (Brualdi's spanning-tree bijection theorem guarantees a 1-to-1
 *     cut-edge assignment for every valid equivalent tree topology).
 */
export function resolveSchematicTemplateWireBindings<
  TRef extends ElectricalTopologyWireLike,
>(
  templateWires: readonly SchematicTemplateEdgeLike[],
  userWires: readonly WireInstance[],
  topologyEval: ElectricalTopologyEvaluation<TRef, WireInstance>,
  internalBridges: readonly (readonly [string, string])[] = [],
): SchematicWireBindingResult {
  const wiredEdgeMap = new Map<string, WireInstance>()
  for (const w of userWires) {
    const k = canonicalEdgeKey(
      terminalKey(w.fromComponentId, w.fromTerminalId),
      terminalKey(w.toComponentId, w.toTerminalId),
    )
    wiredEdgeMap.set(k, w)
  }

  const byRefId = new Map<string, WireInstance>()
  const claimed = new Set<string>()

  // Pass 1: exact template-edge matches first
  for (const rw of templateWires) {
    const exact = wiredEdgeMap.get(canonicalEdgeKey(rw.fromKey, rw.toKey))
    if (exact) {
      byRefId.set(rw.refWireId, exact)
      claimed.add(exact.id)
    }
  }

  // Pass 2: collect on-path candidates for equivalent connected template edges
  interface PendingBinding {
    readonly rw: SchematicTemplateEdgeLike
    readonly allPathWires: readonly WireInstance[]
    readonly unclaimedPathWires: readonly WireInstance[]
  }
  const pending: PendingBinding[] = []
  for (const rw of templateWires) {
    if (byRefId.has(rw.refWireId)) continue
    if (!topologyEval.areTerminalsConnected(rw.fromKey, rw.toKey)) continue
    const compWires = topologyEval.getValidWiresInComponent(rw.fromKey)
    if (compWires.length === 0) continue
    const allPathWires = findPathWireCandidates(rw.fromKey, rw.toKey, compWires, internalBridges)
    if (allPathWires.length === 0) continue
    const unclaimedPathWires = allPathWires.filter((w) => !claimed.has(w.id))
    pending.push({ rw, allPathWires, unclaimedPathWires })
  }

  // Most-constrained edges first for deterministic, natural 1-to-1 matching
  pending.sort((a, b) => a.unclaimedPathWires.length - b.unclaimedPathWires.length)

  // Kuhn's augmenting-path maximum bipartite matching (template edge index -> unclaimed wire id)
  const wireOwner = new Map<string, number>()
  const wireById = new Map<string, WireInstance>()
  for (const p of pending) {
    for (const w of p.unclaimedPathWires) {
      wireById.set(w.id, w)
    }
  }

  const tryAugment = (edgeIdx: number, visitedWires: Set<string>): boolean => {
    const candidates = pending[edgeIdx]!.unclaimedPathWires
    for (const w of candidates) {
      if (visitedWires.has(w.id)) continue
      visitedWires.add(w.id)
      const prevOwner = wireOwner.get(w.id)
      if (prevOwner === undefined || tryAugment(prevOwner, visitedWires)) {
        wireOwner.set(w.id, edgeIdx)
        return true
      }
    }
    return false
  }

  for (let i = 0; i < pending.length; i++) {
    if (pending[i]!.unclaimedPathWires.length > 0) {
      tryAugment(i, new Set<string>())
    }
  }

  // Apply 1-to-1 matched unclaimed on-path wires
  const matchedPendingIdx = new Set<number>()
  for (const [wireId, edgeIdx] of wireOwner.entries()) {
    const w = wireById.get(wireId)
    const p = pending[edgeIdx]
    if (w && p) {
      byRefId.set(p.rw.refWireId, w)
      claimed.add(w.id)
      matchedPendingIdx.add(edgeIdx)
    }
  }

  // Fallback for any remaining connected edge whose path wires were all already claimed:
  // ONLY bind to a wire strictly on its connecting path (never an off-path branch).
  for (let i = 0; i < pending.length; i++) {
    if (matchedPendingIdx.has(i)) continue
    const p = pending[i]!
    const fallback = p.allPathWires[0]
    if (fallback) {
      byRefId.set(p.rw.refWireId, fallback)
      claimed.add(fallback.id)
    }
  }

  return { resolvedTemplateWireMap: byRefId, claimedWireIdSet: claimed }
}
