/**
 * Authoritative registry of production 3D `.glb` assets shipped in the current build (38/38 Device Pedia + cabinet).
 * All models are converted from verified permissive open-licensed assets or manufacturer public 3D STEP CAD libraries.
 */

export const INSTALLED_PEDIA_ASSET_IDS: ReadonlySet<string> = new Set([
  // 1. 低压电器类 (12/12)
  'mcb-3p',
  'fuse-rt18',
  'contactor-ac',
  'relay-ka',
  'timer-kt',
  'thermal-relay-fr',
  'push-button-sb',
  'selector-switch-sa',
  'limit-switch-sq',
  'psu-24v',
  'transformer-tc',
  'terminal-block-xt',
  // 2. 传感器类 (10/10)
  'sensor-inductive',
  'sensor-capacitive',
  'sensor-photo-diffuse',
  'sensor-photo-thru',
  'sensor-photo-retro',
  'sensor-reed-magnetic',
  'sensor-level',
  'sensor-pt100',
  'sensor-pressure',
  'sensor-encoder',
  // 3. 仪器仪表与控制器类 (8/8)
  'meter-dmm',
  'meter-clamp',
  'meter-tachometer',
  'meter-power-3p',
  'vfd-general',
  'plc-s7-1214c',
  'plc-fx3u',
  'hmi-7inch',
  // 4. 执行器类 (8/8)
  'motor-3ph',
  'motor-brake',
  'motor-dc-gear',
  'motor-stepper-drive',
  'cylinder-double',
  'valve-5-2',
  'valve-water',
  'alarm-seg7-beacon',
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
  'selector-switch-sa': 'assets/cabinet/selector-switch-sa.glb',
  'limit-switch-sq': 'assets/cabinet/limit-switch-sq.glb',
  'psu-24v': 'assets/cabinet/psu-24v.glb',
  'indicator-lamp': 'assets/cabinet/indicator-lamp.glb',
  'transformer-tc': 'assets/cabinet/transformer-tc.glb',
  'rectifier-vc': 'assets/cabinet/rectifier-vc.glb',
  'resistor-r': 'assets/cabinet/resistor-r.glb',
  'terminal-block-xt': 'assets/cabinet/terminal-block-xt.glb',
  'sensor-inductive': 'assets/cabinet/sensor-inductive.glb',
  'sensor-capacitive': 'assets/cabinet/sensor-capacitive.glb',
  'sensor-photo-diffuse': 'assets/cabinet/sensor-photo-diffuse.glb',
  'sensor-photo-thru': 'assets/cabinet/sensor-photo-thru.glb',
  'sensor-photo-retro': 'assets/cabinet/sensor-photo-retro.glb',
  'sensor-reed-magnetic': 'assets/cabinet/sensor-reed-magnetic.glb',
  'sensor-level': 'assets/cabinet/sensor-level.glb',
  'sensor-pt100': 'assets/cabinet/sensor-pt100.glb',
  'sensor-pressure': 'assets/cabinet/sensor-pressure.glb',
  'sensor-encoder': 'assets/cabinet/sensor-encoder.glb',
  'meter-dmm': 'assets/cabinet/meter-dmm.glb',
  'meter-clamp': 'assets/cabinet/meter-clamp.glb',
  'meter-tachometer': 'assets/cabinet/meter-tachometer.glb',
  'meter-power-3p': 'assets/cabinet/meter-power-3p.glb',
  'vfd-general': 'assets/cabinet/vfd-general.glb',
  'plc-s7-1214c': 'assets/cabinet/plc-s7-1214c.glb',
  'plc-fx3u': 'assets/cabinet/plc-fx3u.glb',
  'hmi-7inch': 'assets/cabinet/hmi-7inch.glb',
  'motor-3ph': 'assets/cabinet/motor-3ph.glb',
  'motor-brake': 'assets/cabinet/motor-brake.glb',
  'motor-dc-gear': 'assets/cabinet/motor-dc-gear.glb',
  'motor-stepper-drive': 'assets/cabinet/motor-stepper-drive.glb',
  'cylinder-double': 'assets/cabinet/cylinder-double.glb',
  'valve-5-2': 'assets/cabinet/valve-5-2.glb',
  'valve-water': 'assets/cabinet/valve-water.glb',
  'alarm-seg7-beacon': 'assets/cabinet/alarm-seg7-beacon.glb',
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
      return INSTALLED_CABINET_ASSET_PATHS['push-button-sb'] ?? null
    case 'SELECTOR_SWITCH':
      return INSTALLED_CABINET_ASSET_PATHS['selector-switch-sa'] ?? null
    case 'LIMIT_SWITCH':
      return INSTALLED_CABINET_ASSET_PATHS['limit-switch-sq'] ?? null
    case 'INDICATOR_LAMP':
      return INSTALLED_CABINET_ASSET_PATHS['indicator-lamp'] ?? null
    case 'TRANSFORMER':
      return INSTALLED_CABINET_ASSET_PATHS['transformer-tc'] ?? null
    case 'BRIDGE_RECTIFIER':
      return INSTALLED_CABINET_ASSET_PATHS['rectifier-vc'] ?? null
    case 'DC_POWER_SUPPLY':
      return INSTALLED_CABINET_ASSET_PATHS['psu-24v'] ?? null
    case 'RESISTOR':
      return INSTALLED_CABINET_ASSET_PATHS['resistor-r'] ?? null
    case 'TERMINAL_BLOCK':
      return INSTALLED_CABINET_ASSET_PATHS['terminal-block-xt'] ?? null
    case 'MOTOR_3P':
      return INSTALLED_CABINET_ASSET_PATHS['motor-3ph'] ?? null
    case 'VFD':
      return INSTALLED_CABINET_ASSET_PATHS['vfd-general'] ?? null
    case 'POWER_METER_3P':
      return INSTALLED_CABINET_ASSET_PATHS['meter-power-3p'] ?? null
    default:
      return null
  }
}
