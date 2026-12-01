/**
 * Pure keyboard accessibility focus ring for workstation focus mode (F-201 / ADR-000 R-12).
 * Enables `Tab` / `Shift+Tab` / arrow navigation across visible components and `TERM__*`
 * anchors, plus `Enter` to pick start/end terminals for wiring or apply the active tool.
 */

export interface KeyboardFocusItem {
  readonly id: string
  readonly kind: 'component' | 'terminal'
  readonly componentId: string
  readonly terminalId?: string
  readonly label: string
  readonly worldPosition: readonly [number, number, number]
}

export type KeyboardInteractionMode = 'wire' | 'tool'

export type KeyboardConfirmResult =
  | { readonly type: 'none' }
  | { readonly type: 'wire_start_selected'; readonly from: KeyboardFocusItem }
  | { readonly type: 'wire_start_canceled' }
  | { readonly type: 'wire_complete'; readonly from: KeyboardFocusItem; readonly to: KeyboardFocusItem }
  | { readonly type: 'tool_apply'; readonly target: KeyboardFocusItem }

export class KeyboardFocusRing {
  private items: readonly KeyboardFocusItem[] = []
  private activeIndex = -1
  private pendingWireStart: KeyboardFocusItem | null = null

  setItems(items: readonly KeyboardFocusItem[]): void {
    const prevId = this.getActiveItem()?.id
    this.items = [...items]
    if (this.items.length === 0) {
      this.activeIndex = -1
      this.pendingWireStart = null
      return
    }
    const preserved = prevId ? this.items.findIndex((item) => item.id === prevId) : -1
    this.activeIndex = preserved >= 0 ? preserved : 0
    if (this.pendingWireStart && !this.items.some((i) => i.id === this.pendingWireStart?.id)) {
      this.pendingWireStart = null
    }
  }

  getItems(): readonly KeyboardFocusItem[] {
    return this.items
  }

  getActiveItem(): KeyboardFocusItem | null {
    if (this.activeIndex < 0 || this.activeIndex >= this.items.length) return null
    return this.items[this.activeIndex] ?? null
  }

  selectById(id: string): KeyboardFocusItem | null {
    const idx = this.items.findIndex((item) => item.id === id)
    if (idx < 0) return null
    this.activeIndex = idx
    return this.getActiveItem()
  }

  getPendingWireStart(): KeyboardFocusItem | null {
    return this.pendingWireStart
  }

  moveNext(): KeyboardFocusItem | null {
    if (this.items.length === 0) return null
    this.activeIndex = (this.activeIndex + 1) % this.items.length
    return this.getActiveItem()
  }

  movePrev(): KeyboardFocusItem | null {
    if (this.items.length === 0) return null
    this.activeIndex =
      this.activeIndex <= 0 ? this.items.length - 1 : (this.activeIndex - 1) % this.items.length
    return this.getActiveItem()
  }

  confirmSelection(mode: KeyboardInteractionMode): KeyboardConfirmResult {
    const current = this.getActiveItem()
    if (!current) return { type: 'none' }

    if (mode === 'tool') {
      return { type: 'tool_apply', target: current }
    }

    if (current.kind !== 'terminal') {
      return { type: 'none' }
    }

    if (!this.pendingWireStart) {
      this.pendingWireStart = current
      return { type: 'wire_start_selected', from: current }
    }

    if (this.pendingWireStart.id === current.id) {
      this.pendingWireStart = null
      return { type: 'wire_start_canceled' }
    }

    const from = this.pendingWireStart
    this.pendingWireStart = null
    return { type: 'wire_complete', from, to: current }
  }

  /**
   * Cancels a pending start terminal if one is selected; returns true if consumed,
   * false if nothing was pending (caller may then exit focus mode on Escape).
   */
  cancelPending(): boolean {
    if (!this.pendingWireStart) return false
    this.pendingWireStart = null
    return true
  }
}
