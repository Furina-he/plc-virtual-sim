import { describe, expect, it } from 'vitest'
import { KeyboardFocusRing, type KeyboardFocusItem } from './keyboard-focus'

const SAMPLE_ITEMS: readonly KeyboardFocusItem[] = [
  { id: 'qf1:L1', kind: 'terminal', componentId: 'qf1', terminalId: 'L1', label: 'QF1 · L1', worldPosition: [0, 1.4, -2] },
  { id: 'qf1:T1', kind: 'terminal', componentId: 'qf1', terminalId: 'T1', label: 'QF1 · T1', worldPosition: [0.02, 1.4, -2] },
  { id: 'km1:A1', kind: 'terminal', componentId: 'km1', terminalId: 'A1', label: 'KM1 · A1', worldPosition: [0.1, 1.4, -2] },
]

describe('KeyboardFocusRing accessibility wiring fallback (F-201 / ADR-000 R-12)', () => {
  it('cycles focus with wrap-around and completes start->end terminal wiring on Enter', () => {
    const ring = new KeyboardFocusRing()
    ring.setItems(SAMPLE_ITEMS)
    expect(ring.getActiveItem()?.id).toBe('qf1:L1')

    // First Enter locks start terminal
    const startRes = ring.confirmSelection('wire')
    expect(startRes.type).toBe('wire_start_selected')
    expect(ring.getPendingWireStart()?.id).toBe('qf1:L1')

    // Tab to next terminal and Enter completes wire
    expect(ring.moveNext()?.id).toBe('qf1:T1')
    const wireRes = ring.confirmSelection('wire')
    expect(wireRes.type).toBe('wire_complete')
    if (wireRes.type === 'wire_complete') {
      expect(wireRes.from.id).toBe('qf1:L1')
      expect(wireRes.to.id).toBe('qf1:T1')
    }
    expect(ring.getPendingWireStart()).toBeNull()

    // Shift+Tab wrap-around backwards
    expect(ring.movePrev()?.id).toBe('qf1:L1')
    expect(ring.movePrev()?.id).toBe('km1:A1')
  })

  it('cancels pending terminal on Escape or duplicate Enter, and triggers tool apply in tool mode', () => {
    const ring = new KeyboardFocusRing()
    ring.setItems(SAMPLE_ITEMS)

    ring.confirmSelection('wire')
    expect(ring.cancelPending()).toBe(true)
    expect(ring.cancelPending()).toBe(false)

    ring.confirmSelection('wire')
    expect(ring.confirmSelection('wire').type).toBe('wire_start_canceled')

    const toolRes = ring.confirmSelection('tool')
    expect(toolRes.type).toBe('tool_apply')
  })
})
