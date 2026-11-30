export const HMI_CANVAS_WIDTH = 800
export const HMI_CANVAS_HEIGHT = 480

export const HMI_WIDGET_KINDS = [
  'momentary_button',
  'toggle_switch',
  'multi_state_lamp',
  'numeric_input',
  'numeric_display',
  'slider',
  'selector_knob',
  'analog_gauge',
  'level_bar',
  'pipe_flow',
  'text_label',
  'trend_chart',
  'alarm_banner',
  'screen_switch_button',
  'group_frame',
] as const

export type HmiWidgetKind = (typeof HMI_WIDGET_KINDS)[number]

export interface HmiWidgetBinding {
  readonly widgetId: string
  readonly kind: HmiWidgetKind
  readonly hmiRegisterIndex: number
  readonly targetPlcAddress?: string
}
