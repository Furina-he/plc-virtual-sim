import { describe, expect, it } from 'vitest'
import type { WireColor, WireInstance } from './index'
import {
  areWireTopologiesEquivalent,
  evaluateElectricalTopologyEquivalence,
} from './electrical-topology'

function wire(
  id: string,
  fc: string,
  ft: string,
  tc: string,
  tt: string,
  color: WireColor = 'CTRL_RED',
  crossSectionMm2 = 1.0,
): WireInstance {
  return {
    id,
    fromComponentId: fc,
    fromTerminalId: ft,
    toComponentId: tc,
    toTerminalId: tt,
    color,
    crossSectionMm2,
    ferrule: 'PIN',
    screwTightened: true,
    waypoints: [],
  }
}

describe('electrical-topology Union-Find equivalence (R8a-3)', () => {
  it('accepts electrically equivalent E-01 self-hold permutations with zero wrong wires', () => {
    const refWires = [
      wire('w_p1', 'src', 'L1', 'qf1', 'L1', 'L1_YELLOW', 2.5),
      wire('w_c3', 'sb1', '2', 'sb2', '3', 'CTRL_RED', 1.0),
      wire('w_self_in', 'sb1', '2', 'km1', '13', 'CTRL_RED', 1.0),
      wire('w_c4', 'sb2', '4', 'km1', 'A1', 'CTRL_RED', 1.0),
      wire('w_self_out', 'km1', '14', 'km1', 'A1', 'CTRL_RED', 1.0),
    ]

    // Equivalent student wiring: taps KM1:13 from SB2:3 instead of SB1:2, and KM1:14 to SB2:4 instead of KM1:A1
    const equivUserWires = [
      wire('u_p1', 'qf1', 'L1', 'src', 'L1', 'L1_YELLOW', 2.5),
      wire('u_c3', 'sb1', '2', 'sb2', '3', 'CTRL_RED', 1.0),
      wire('u_self_in', 'sb2', '3', 'km1', '13', 'CTRL_RED', 1.0),
      wire('u_c4', 'sb2', '4', 'km1', 'A1', 'CTRL_RED', 1.0),
      wire('u_self_out', 'km1', '14', 'sb2', '4', 'CTRL_RED', 1.0),
    ]

    const res = evaluateElectricalTopologyEquivalence(refWires, equivUserWires)
    expect(res.isEquivalent).toBe(true)
    expect(res.wrongWires).toEqual([])
    expect(res.missingWireSuggestions).toEqual([])
    expect(res.powerMatchedCount).toBe(1)
    expect(res.powerTotalCount).toBe(1)
    expect(res.controlMatchedCount).toBe(4)
    expect(res.controlTotalCount).toBe(4)
    expect(res.areTerminalsConnected('sb1:2', 'km1:13')).toBe(true)
    expect(res.areTerminalsConnected('km1:14', 'km1:A1')).toBe(true)
    expect(areWireTopologiesEquivalent(refWires, equivUserWires)).toBe(true)
  })

  it('accepts E-04 multi-station parallel start chains & E-07 reversed neutral daisy-chain', () => {
    // E-04 parallel starts common bus: {sb21:2, sb12:3, sb22:3, km1:13}
    const e04Ref = [
      wire('w_c4', 'sb21', '2', 'sb12', '3'),
      wire('w_c5', 'sb12', '3', 'sb22', '3'),
      wire('w_c6', 'sb22', '3', 'km1', '13'),
    ]
    const e04Equiv = [
      wire('u1', 'sb21', '2', 'km1', '13'),
      wire('u2', 'km1', '13', 'sb12', '3'),
      wire('u3', 'sb12', '3', 'sb22', '3'),
    ]
    expect(areWireTopologiesEquivalent(e04Ref, e04Equiv)).toBe(true)

    // E-07 neutral daisy-chain: {src:N, km:A2, kt:A2, kmy:A2, kmd:A2} wired in reverse order
    const e07NeutralRef = [
      wire('w_n1', 'km', 'A2', 'src', 'N', 'N_LIGHT_BLUE', 1.0),
      wire('w_n2', 'kt', 'A2', 'km', 'A2', 'N_LIGHT_BLUE', 1.0),
      wire('w_n3', 'kmy', 'A2', 'kt', 'A2', 'N_LIGHT_BLUE', 1.0),
      wire('w_n4', 'kmd', 'A2', 'kmy', 'A2', 'N_LIGHT_BLUE', 1.0),
    ]
    const e07NeutralRev = [
      wire('u_n1', 'src', 'N', 'kmd', 'A2', 'N_LIGHT_BLUE', 1.0),
      wire('u_n2', 'kmd', 'A2', 'kmy', 'A2', 'N_LIGHT_BLUE', 1.0),
      wire('u_n3', 'kmy', 'A2', 'kt', 'A2', 'N_LIGHT_BLUE', 1.0),
      wire('u_n4', 'kt', 'A2', 'km', 'A2', 'N_LIGHT_BLUE', 1.0),
    ]
    const evalRev = evaluateElectricalTopologyEquivalence(e07NeutralRef, e07NeutralRev)
    expect(evalRev.isEquivalent).toBe(true)
    expect(evalRev.wrongWireIds).toEqual([])
    expect(evalRev.missingWireSuggestions).toEqual([])
    expect(evalRev.controlMatchedCount).toBe(4)
  })

  it('flags cross-net shorts and wires to unused isolated terminals as wrongWires', () => {
    const refWires = [
      wire('w1', 'fu2', '2', 'fr1', '95'),
      wire('w2', 'km1', 'A2', 'src', 'N', 'N_LIGHT_BLUE', 1.0),
    ]
    const userWires = [
      wire('u_ok', 'fu2', '2', 'fr1', '95'),
      wire('u_cross', 'fr1', '95', 'src', 'N'), // crosses two distinct reference nets
      wire('u_unused', 'km1', 'A2', 'km1', '31'), // connects to unused isolated terminal km1:31
    ]

    const res = evaluateElectricalTopologyEquivalence(refWires, userWires)
    expect(res.isEquivalent).toBe(false)
    expect(res.wrongWireIds).toEqual(['u_cross', 'u_unused'])
    expect(res.validWires.map((w) => w.id)).toEqual(['u_ok'])
    expect(res.missingWireSuggestions).toHaveLength(1)
    expect(res.missingWireSuggestions[0]?.fromKey).toBe('km1:A2')
    expect(res.missingWireSuggestions[0]?.toKey).toBe('src:N')
  })

  it('emits exactly N - 1 missing suggestions and bypasses saturated 2/2 hub terminals without deadlock', () => {
    // 4-terminal net {A, B, C, D} whose reference is star-centered at A: A-B, A-C, A-D
    const refStar = [
      wire('r_ab', 'sb1', '2', 'sb2', '3', 'CTRL_RED', 1.0),
      wire('r_ac', 'sb1', '2', 'km1', '13', 'CTRL_RED', 1.0),
      wire('r_ad', 'sb1', '2', 'sb3', '3', 'CTRL_RED', 1.0),
    ]

    // 0 wires -> needs N - 1 = 3 suggestions
    const eval0 = evaluateElectricalTopologyEquivalence(refStar, [])
    expect(eval0.missingWireSuggestions).toHaveLength(3)
    expect(eval0.controlMatchedCount).toBe(0)

    // User connects sb1:2 -> sb2:3 and sb1:2 -> km1:13 -> sb1:2 is now saturated at 2/2!
    // Reference edge r_ad (sb1:2 -> sb3:3) CANNOT be wired because sb1:2 already has 2 wires.
    const partialUser = [
      wire('u1', 'sb1', '2', 'sb2', '3', 'CTRL_RED', 1.0),
      wire('u2', 'sb1', '2', 'km1', '13', 'CTRL_RED', 1.0),
    ]
    const evalPartial = evaluateElectricalTopologyEquivalence(refStar, partialUser)
    expect(evalPartial.wrongWires).toEqual([])
    expect(evalPartial.controlMatchedCount).toBe(2)
    expect(evalPartial.controlTotalCount).toBe(3)
    expect(evalPartial.missingWireSuggestions).toHaveLength(1)

    const suggestion = evalPartial.missingWireSuggestions[0]!
    expect(suggestion.synthesized).toBe(true)
    expect(suggestion.fromKey).not.toBe('sb1:2')
    expect(suggestion.toKey).not.toBe('sb1:2')
    expect([suggestion.fromKey, suggestion.toKey].sort()).toEqual(
      expect.arrayContaining(['sb3:3']),
    )
    expect(suggestion.color).toBe('CTRL_RED')
    expect(suggestion.crossSectionMm2).toBe(1.0)

    // Following the synthesized suggestion completes equivalence and obeys <= 2 wires per terminal!
    const completed = [
      ...partialUser,
      wire(
        'u3',
        suggestion.fromComponentId,
        suggestion.fromTerminalId,
        suggestion.toComponentId,
        suggestion.toTerminalId,
        suggestion.color,
        suggestion.crossSectionMm2,
      ),
    ]
    const evalDone = evaluateElectricalTopologyEquivalence(refStar, completed)
    expect(evalDone.isEquivalent).toBe(true)
    expect(evalDone.terminalLimitViolations).toEqual([])
    expect(evalDone.missingWireSuggestions).toEqual([])
  })

  it('supports TERMINAL_BLOCK 1-2 internal bridging and rejects > 2 wires on a single terminal', () => {
    const refWires = [wire('w1', 'fu2', '2', 'fr1', '95')]
    const devices = [{ id: 'xt1', kind: 'TERMINAL_BLOCK' }]

    // Valid pass-through via XT1 (1-2 internally bridged)
    const bridgedUser = [
      wire('u1', 'fu2', '2', 'xt1', '1'),
      wire('u2', 'xt1', '2', 'fr1', '95'),
    ]
    expect(areWireTopologiesEquivalent(refWires, bridgedUser, { devices })).toBe(true)

    // Without TERMINAL_BLOCK device declaration, xt1:1 / xt1:2 are unused isolated terminals -> rejected
    expect(areWireTopologiesEquivalent(refWires, bridgedUser)).toBe(false)

    // Exceeding 2 wires on a single terminal violates physical installation rule
    const overloadedRef = [
      wire('r1', 'sb1', '2', 'sb2', '3'),
      wire('r2', 'sb2', '3', 'km1', '13'),
      wire('r3', 'km1', '13', 'sb3', '3'),
    ]
    const overloadedUser = [
      wire('u1', 'sb1', '2', 'sb2', '3'),
      wire('u2', 'sb1', '2', 'km1', '13'),
      wire('u3', 'sb1', '2', 'sb3', '3'), // 3rd wire on sb1:2!
    ]
    const resOver = evaluateElectricalTopologyEquivalence(overloadedRef, overloadedUser)
    expect(resOver.terminalLimitViolations).toEqual([
      { terminalKey: 'sb1:2', count: 3, limit: 2 },
    ])
    expect(resOver.isEquivalent).toBe(false)
  })

  it('never suggests a 3rd wire to a 2/2 saturated closed triangle loop and reports saturatedLoopWires (R8 review P2-2)', () => {
    // E-04 4-terminal net: {sb21:2, sb12:3, sb22:3, km1:13}
    const e04Ref = [
      wire('w_c4', 'sb21', '2', 'sb12', '3'),
      wire('w_c5', 'sb12', '3', 'sb22', '3'),
      wire('w_c6', 'sb22', '3', 'km1', '13'),
    ]
    // Student wires a closed triangle among the first 3 terminals (all 3 hit 2/2), leaving km1:13 isolated
    const triangleUser = [
      wire('u1', 'sb21', '2', 'sb12', '3'),
      wire('u2', 'sb12', '3', 'sb22', '3'),
      wire('u3', 'sb22', '3', 'sb21', '2'),
    ]
    const res = evaluateElectricalTopologyEquivalence(e04Ref, triangleUser)
    expect(res.isEquivalent).toBe(false)
    expect(res.wrongWires).toEqual([])
    expect(res.blockedMissingEdgeCount).toBe(1)
    expect(res.controlMatchedCount).toBe(2)
    expect(res.controlTotalCount).toBe(3)
    expect(res.saturatedLoopWires.length).toBeGreaterThanOrEqual(1)
    expect(res.saturatedLoopWireIds).toContain('u3')

    // Hard invariant: NO suggestion may ever touch a terminal already at degree >= 2
    for (const s of res.missingWireSuggestions) {
      expect(res.terminalDegree.get(s.fromKey) ?? 0).toBeLessThan(2)
      expect(res.terminalDegree.get(s.toKey) ?? 0).toBeLessThan(2)
    }
    expect(res.missingWireSuggestions).toEqual([])
  })
})
