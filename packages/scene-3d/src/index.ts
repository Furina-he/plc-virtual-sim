export const SEMANTIC_ANCHOR_PREFIXES = {
  terminal: 'TERM__',
  dinRailMount: 'MOUNT__DIN35',
  pivot: 'PIVOT__',
  explodePart: 'PART__',
  emissive: 'EMIT__',
} as const

export const ASSET_BUDGETS = {
  cabinetComponentMaxTriangles: 8_000,
  devicePediaMaxTriangles: 22_000,
  sceneMaxTriangles: 200_000,
  sceneMaxVramMiB: 350,
} as const

export type BehaviorTraitKind =
  | 'ConveyorBelt'
  | 'LinearActuator'
  | 'ProximitySensor'
  | 'FluidThermalTank'
  | 'VisualEmitter'
  | 'SafetyRuleMonitor'

export * from './camera/dual-camera'
export * from './interaction/keyboard-focus'
export * from './interaction/picking-rules'
export * from './lighting/offline-pmrem'
export * from './loader/glb-loader'
export * from './visuals/industrial-polish'
export * from './visuals/lab-bench-builder'
export * from './viewport/device-pedia-viewport'
export * from './viewport/training-room-viewport'
export * from './viewport/automation-stage'
export * from './viewport/seven-seg-native'
export * from './viewport/bench-instruments'
