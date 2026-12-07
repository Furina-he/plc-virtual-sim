export const ONBOARDING_STORAGE_KEYS = {
  launcherDone: 'plc-sim-onboarding-launcher-done-v1',
  electricalDone: 'plc-sim-onboarding-electrical-done-v1',
  automationDone: 'plc-sim-onboarding-automation-done-v1',
  globalDisabled: 'plc-sim-onboarding-disabled-v1',
} as const

export type OnboardingSurfaceKind = 'launcher' | 'electrical' | 'automation'

export interface OnboardingPolicySnapshot {
  readonly globallyDisabled: boolean
  readonly disabledByMachineConfig: boolean
  readonly showLauncherCard: boolean
  readonly showElectricalBanner: boolean
  readonly showAutomationBanner: boolean
}

export interface EvaluateOnboardingOptions {
  /** Machine / installer-level override (`lab-policy.json` or `PLC_SIM_DISABLE_ONBOARDING=1`) for restore-card labs. */
  readonly machineDisableOnboarding?: boolean
  /** Optional URL search string (e.g. `?onboarding=off` or `?onboarding=on`). */
  readonly search?: string
  /** Optional Storage implementation (defaults to `window.localStorage`). */
  readonly storage?: Pick<Storage, 'getItem'> | null
}

function safeGet(storage: Pick<Storage, 'getItem'> | null | undefined, key: string): string | null {
  if (!storage) return null
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

/**
 * Evaluates the single non-intrusive onboarding policy (`ADR-010` / `feature-workbench-and-tools.md` F-205):
 * - Machine/config-level `disableOnboarding` ALWAYS suppresses all onboarding (adapts to restore-card lab PCs
 *   where `localStorage` is wiped on every reboot).
 * - URL `?onboarding=off` suppresses all onboarding; `?onboarding=on` forces preview when not machine-disabled.
 * - Otherwise shows Launcher 3-step card once, and `WorkbenchOnboardingBanner` once per workbench type
 *   (`electrical` vs `automation`), dismissible anytime.
 */
export function evaluateOnboardingPolicy(
  options: EvaluateOnboardingOptions = {},
): OnboardingPolicySnapshot {
  const storage =
    options.storage !== undefined
      ? options.storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null
  const search =
    options.search !== undefined
      ? options.search
      : typeof window !== 'undefined'
        ? window.location.search
        : ''

  const params = new URLSearchParams(search)
  const queryFlag = params.get('onboarding')?.toLowerCase()

  if (options.machineDisableOnboarding) {
    return {
      globallyDisabled: true,
      disabledByMachineConfig: true,
      showLauncherCard: false,
      showElectricalBanner: false,
      showAutomationBanner: false,
    }
  }

  if (queryFlag === 'off' || queryFlag === '0' || queryFlag === 'false') {
    return {
      globallyDisabled: true,
      disabledByMachineConfig: false,
      showLauncherCard: false,
      showElectricalBanner: false,
      showAutomationBanner: false,
    }
  }

  if (queryFlag === 'on' || queryFlag === '1' || queryFlag === 'true') {
    return {
      globallyDisabled: false,
      disabledByMachineConfig: false,
      showLauncherCard: true,
      showElectricalBanner: true,
      showAutomationBanner: true,
    }
  }

  const localGlobalOff = safeGet(storage, ONBOARDING_STORAGE_KEYS.globalDisabled) === '1'
  if (localGlobalOff) {
    return {
      globallyDisabled: true,
      disabledByMachineConfig: false,
      showLauncherCard: false,
      showElectricalBanner: false,
      showAutomationBanner: false,
    }
  }

  const launcherDone = safeGet(storage, ONBOARDING_STORAGE_KEYS.launcherDone) === '1'
  const electricalDone = safeGet(storage, ONBOARDING_STORAGE_KEYS.electricalDone) === '1'
  const automationDone = safeGet(storage, ONBOARDING_STORAGE_KEYS.automationDone) === '1'

  return {
    globallyDisabled: false,
    disabledByMachineConfig: false,
    showLauncherCard: !launcherDone,
    showElectricalBanner: !electricalDone,
    showAutomationBanner: !automationDone,
  }
}

export function markOnboardingSurfaceDone(
  kind: OnboardingSurfaceKind,
  storage: Pick<Storage, 'setItem'> | null | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : null,
): void {
  if (!storage) return
  const key =
    kind === 'launcher'
      ? ONBOARDING_STORAGE_KEYS.launcherDone
      : kind === 'electrical'
        ? ONBOARDING_STORAGE_KEYS.electricalDone
        : ONBOARDING_STORAGE_KEYS.automationDone
  try {
    storage.setItem(key, '1')
  } catch {
    // Ignore storage errors
  }
}

export function parseLabPolicyJson(raw: string): { readonly disableOnboarding: boolean } {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>
      return {
        disableOnboarding:
          obj.disableOnboarding === true ||
          obj.disable_onboarding === true ||
          obj.onboarding === false,
      }
    }
  } catch {
    // Ignore malformed JSON policy files
  }
  return { disableOnboarding: false }
}

export function resolveMachineOnboardingDisabled(input: {
  readonly envValue?: string | undefined
  readonly policyFileContents?: readonly string[]
}): boolean {
  const envNorm = (input.envValue ?? '').trim().toLowerCase()
  if (envNorm === '1' || envNorm === 'true' || envNorm === 'yes' || envNorm === 'on') {
    return true
  }
  if (input.policyFileContents) {
    for (const raw of input.policyFileContents) {
      if (parseLabPolicyJson(raw).disableOnboarding) return true
    }
  }
  return false
}

export function setGlobalOnboardingDisabled(
  disabled: boolean,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : null,
): void {
  if (!storage) return
  try {
    if (disabled) {
      storage.setItem(ONBOARDING_STORAGE_KEYS.globalDisabled, '1')
    } else {
      storage.removeItem(ONBOARDING_STORAGE_KEYS.globalDisabled)
    }
  } catch {
    // Ignore storage errors
  }
}
