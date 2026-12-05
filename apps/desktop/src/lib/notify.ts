import { toast, type ExternalToast } from 'sonner'

export type NotifySeverity = 'info' | 'warning' | 'error'

export interface NotifyAction {
  readonly label: string
  readonly onClick: () => void
}

export interface NotifyOptions {
  /** Stable deduplication id; identical active ids update in-place rather than stacking. */
  readonly id?: string
  readonly severity?: NotifySeverity
  readonly description?: string
  readonly duration?: number
  readonly action?: NotifyAction
}

/**
 * Tracks edge-triggered alert states so periodic 100Hz simulation snapshots
 * emit at most one toast per rising edge instead of spamming on every tick.
 */
const activeEdgeKeys = new Set<string>()

/**
 * Single notification gateway for the desktop application (`DESIGN.md` Principle 1).
 *
 * - Positioned at `bottom-right` (via `<Toaster>` in `App.tsx`) to keep the 40px titlebar clear.
 * - Intentionally omits green `success` toasts: direct manipulation feedback lives on the
 *   3D object, schematic, or inspector panel itself.
 */
export function notify(message: string, options: NotifyOptions = {}): string | number {
  const { id, severity = 'info', description, duration, action } = options
  const toastOpts: ExternalToast = {
    ...(id ? { id } : {}),
    ...(description ? { description } : {}),
    ...(duration !== undefined ? { duration } : { duration: severity === 'error' ? 6000 : 4000 }),
    ...(action
      ? {
          action: {
            label: action.label,
            onClick: action.onClick,
          },
        }
      : {}),
  }

  switch (severity) {
    case 'error':
      return toast.error(message, toastOpts)
    case 'warning':
      return toast.warning(message, toastOpts)
    default:
      return toast.info(message, toastOpts)
  }
}

/**
 * Emits a notification strictly on a `false -> true` edge for `edgeKey`.
 * When `conditionActive` returns to `false`, the edge latch resets and any toast
 * with the same id is dismissed cleanly.
 */
export function notifyOnRisingEdge(
  edgeKey: string,
  conditionActive: boolean,
  message: string,
  options: Omit<NotifyOptions, 'id'> = {},
): boolean {
  if (!conditionActive) {
    if (activeEdgeKeys.delete(edgeKey)) {
      toast.dismiss(edgeKey)
    }
    return false
  }
  if (activeEdgeKeys.has(edgeKey)) {
    return false
  }
  activeEdgeKeys.add(edgeKey)
  notify(message, { ...options, id: edgeKey })
  return true
}

/** Resets a specific edge latch without disturbing other notifications. */
export function resetNotifyEdge(edgeKey: string): void {
  activeEdgeKeys.delete(edgeKey)
  toast.dismiss(edgeKey)
}

/** Dismisses all active notifications and resets edge latches (called on scene / surface switch). */
export function dismissAllNotifications(): void {
  activeEdgeKeys.clear()
  toast.dismiss()
}

/** Dismisses a single notification by id. */
export function dismissNotification(id: string | number): void {
  if (typeof id === 'string') {
    activeEdgeKeys.delete(id)
  }
  toast.dismiss(id)
}
