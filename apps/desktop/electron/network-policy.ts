/**
 * Offline External Network Hard-Block Policy (R8b-1).
 * Pure URL allowlist & bounded blocked-request audit log shared by Electron main
 * `session.defaultSession.webRequest.onBeforeRequest` and headless unit tests.
 */

export interface OfflineRequestPolicyOptions {
  /** Development renderer origin from `process.env.ELECTRON_RENDERER_URL`, or null in production. */
  readonly devRendererOrigin?: string | null
}

export interface OfflineRequestDecision {
  readonly allowed: boolean
  readonly reason: string
}

export interface BlockedNetworkRequestEntry {
  readonly timestampIso: string
  readonly url: string
  readonly resourceType: string
  readonly reason: string
}

const ALLOWED_LOCAL_SCHEMES = new Set(['data:', 'blob:', 'devtools:'])

export function isOfflineAllowedRequestUrl(
  rawUrl: string,
  options: OfflineRequestPolicyOptions = {},
): OfflineRequestDecision {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return { allowed: false, reason: 'blocked_invalid_url' }
  }

  const protocol = parsed.protocol.toLowerCase()
  const host = parsed.hostname.toLowerCase()

  if (ALLOWED_LOCAL_SCHEMES.has(protocol)) {
    return { allowed: true, reason: 'allowed_local_scheme' }
  }

  if (protocol === 'app:') {
    if (host === 'plc-sim') {
      return { allowed: true, reason: 'allowed_app_origin' }
    }
    return { allowed: false, reason: 'blocked_unknown_app_host' }
  }

  if (protocol === 'ws:') {
    if (host === '127.0.0.1') {
      return { allowed: true, reason: 'allowed_loopback_ws' }
    }
    if (options.devRendererOrigin && host === 'localhost') {
      return { allowed: true, reason: 'allowed_dev_localhost_ws' }
    }
    return { allowed: false, reason: 'blocked_external_ws' }
  }

  if (protocol === 'http:') {
    if (host === '127.0.0.1') {
      return { allowed: true, reason: 'allowed_loopback_http' }
    }
    if (options.devRendererOrigin) {
      try {
        const devUrl = new URL(options.devRendererOrigin)
        if (
          host === 'localhost' &&
          devUrl.protocol.toLowerCase() === 'http:' &&
          devUrl.hostname.toLowerCase() === 'localhost' &&
          (devUrl.port === '' || parsed.port === devUrl.port)
        ) {
          return { allowed: true, reason: 'allowed_dev_renderer_http' }
        }
      } catch {
        // Malformed devRendererOrigin falls through to deny
      }
    }
    return { allowed: false, reason: 'blocked_external_http' }
  }

  if (protocol === 'https:') {
    return { allowed: false, reason: 'blocked_external_https' }
  }

  if (protocol === 'wss:') {
    return { allowed: false, reason: 'blocked_external_wss' }
  }

  return { allowed: false, reason: `blocked_disallowed_scheme:${protocol}` }
}

export class BlockedNetworkLogBuffer {
  private readonly maxEntries: number
  private readonly entries: BlockedNetworkRequestEntry[] = []
  private totalBlockedCount = 0

  constructor(maxEntries = 100) {
    this.maxEntries = Math.max(1, maxEntries)
  }

  record(url: string, resourceType: string, reason: string): BlockedNetworkRequestEntry {
    const entry: BlockedNetworkRequestEntry = {
      timestampIso: new Date().toISOString(),
      url,
      resourceType,
      reason,
    }
    this.totalBlockedCount += 1
    this.entries.push(entry)
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries)
    }
    return entry
  }

  getCount(): number {
    return this.totalBlockedCount
  }

  getEntries(): readonly BlockedNetworkRequestEntry[] {
    return [...this.entries]
  }

  clear(): void {
    this.entries.length = 0
    this.totalBlockedCount = 0
  }
}
