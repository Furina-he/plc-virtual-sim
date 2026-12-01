/**
 * Authoritative registry of production 3D `.glb` assets shipped in the current build (P2b).
 * Remaining entries among the 38 Device Pedia catalog items are explicitly marked unavailable
 * (scheduled for P4 mass production) and are NEVER faked with test fixtures or primitives.
 */

export const INSTALLED_PEDIA_ASSET_IDS: ReadonlySet<string> = new Set([
  'mcb-3p',
  'fuse-rt18',
  'contactor-ac',
  'relay-ka',
  'timer-kt',
  'thermal-relay-fr',
  'push-button-sb',
  'transformer-tc',
  'terminal-block-xt',
  'vfd-general',
  'motor-3ph',
])

export const INSTALLED_CABINET_ASSET_PATHS: Readonly<Record<string, string>> = {
  'source-pwr': 'assets/cabinet/source-pwr.glb',
  'mcb-3p': 'assets/cabinet/mcb-3p.glb',
  'fuse-rt18': 'assets/cabinet/fuse-rt18.glb',
  'fuse-rt18-1p': 'assets/cabinet/fuse-rt18-1p.glb',
  'contactor-ac': 'assets/cabinet/contactor-ac.glb',
  'relay-ka': 'assets/cabinet/relay-ka.glb',
  'timer-kt': 'assets/cabinet/timer-kt.glb',
  'thermal-relay-fr': 'assets/cabinet/thermal-relay-fr.glb',
  'push-button-sb': 'assets/cabinet/push-button-sb.glb',
  'indicator-lamp': 'assets/cabinet/indicator-lamp.glb',
  'transformer-tc': 'assets/cabinet/transformer-tc.glb',
  'rectifier-vc': 'assets/cabinet/rectifier-vc.glb',
  'resistor-r': 'assets/cabinet/resistor-r.glb',
  'terminal-block-xt': 'assets/cabinet/terminal-block-xt.glb',
  'vfd-general': 'assets/cabinet/vfd-general.glb',
  'motor-3ph': 'assets/cabinet/motor-3ph.glb',
}

export const OFFLINE_ENV_HDR_PATH = 'assets/env/studio_small_09_1k.hdr'

export function hasInstalledPediaModel(pediaId: string): boolean {
  return INSTALLED_PEDIA_ASSET_IDS.has(pediaId)
}

export function resolveCabinetGlbPathForEngineKind(
  kind: string,
  fusePoles?: 1 | 3,
): string | null {
  switch (kind) {
    case 'THREE_PHASE_SOURCE':
      return INSTALLED_CABINET_ASSET_PATHS['source-pwr'] ?? null
    case 'MCB_3P':
      return INSTALLED_CABINET_ASSET_PATHS['mcb-3p'] ?? null
    case 'FUSE':
      return (fusePoles ?? 1) === 1
        ? (INSTALLED_CABINET_ASSET_PATHS['fuse-rt18-1p'] ?? null)
        : (INSTALLED_CABINET_ASSET_PATHS['fuse-rt18'] ?? null)
    case 'CONTACTOR':
      return INSTALLED_CABINET_ASSET_PATHS['contactor-ac'] ?? null
    case 'RELAY':
      return INSTALLED_CABINET_ASSET_PATHS['relay-ka'] ?? null
    case 'TIMER_RELAY':
      return INSTALLED_CABINET_ASSET_PATHS['timer-kt'] ?? null
    case 'THERMAL_RELAY':
      return INSTALLED_CABINET_ASSET_PATHS['thermal-relay-fr'] ?? null
    case 'PUSH_BUTTON':
    case 'SELECTOR_SWITCH':
    case 'LIMIT_SWITCH':
      return INSTALLED_CABINET_ASSET_PATHS['push-button-sb'] ?? null
    case 'INDICATOR_LAMP':
      return INSTALLED_CABINET_ASSET_PATHS['indicator-lamp'] ?? null
    case 'TRANSFORMER':
      return INSTALLED_CABINET_ASSET_PATHS['transformer-tc'] ?? null
    case 'BRIDGE_RECTIFIER':
    case 'DC_POWER_SUPPLY':
      return INSTALLED_CABINET_ASSET_PATHS['rectifier-vc'] ?? null
    case 'RESISTOR':
      return INSTALLED_CABINET_ASSET_PATHS['resistor-r'] ?? null
    case 'TERMINAL_BLOCK':
      return INSTALLED_CABINET_ASSET_PATHS['terminal-block-xt'] ?? null
    case 'MOTOR_3P':
      return INSTALLED_CABINET_ASSET_PATHS['motor-3ph'] ?? null
    case 'VFD':
      return INSTALLED_CABINET_ASSET_PATHS['vfd-general'] ?? null
    default:
      return null
  }
}
