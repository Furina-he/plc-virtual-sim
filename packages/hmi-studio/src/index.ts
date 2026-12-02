export * from './presets'
export * from './HmiWidgetRenderer'
export * from './HmiStudioCanvas'

export interface HmiWidgetBinding {
  readonly widgetId: string
  readonly kind: import('./presets').HmiWidgetKind
  readonly hmiRegisterIndex: number
  readonly targetPlcAddress?: string
}
