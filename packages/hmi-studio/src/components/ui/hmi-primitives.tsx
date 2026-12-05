import * as React from 'react'
import {
  Checkbox as CheckboxPrimitive,
  Select as SelectPrimitive,
  Slider as SliderPrimitive,
  ToggleGroup as ToggleGroupPrimitive,
} from 'radix-ui'

export interface HmiButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: 'default' | 'primary' | 'danger' | 'ghost'
  readonly size?: 'sm' | 'default'
}

const BUTTON_BASE: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '4px',
  borderRadius: 'var(--radius-sm, 6px)',
  fontFamily:
    "var(--font-sans, 'Noto Sans SC Variable', 'Noto Sans SC', 'Microsoft YaHei UI', sans-serif)",
  fontSize: '12px',
  fontWeight: 500,
  whiteSpace: 'nowrap',
  boxSizing: 'border-box',
  cursor: 'pointer',
}

export const HmiButton = React.forwardRef<HTMLButtonElement, HmiButtonProps>(
  ({ variant = 'default', size = 'sm', style, disabled, type = 'button', ...rest }, ref) => {
    const variantStyle: React.CSSProperties =
      variant === 'primary'
        ? {
            border: '1px solid var(--primary, #007296)',
            background: 'var(--primary, #007296)',
            color: 'var(--primary-foreground, #fafafa)',
            fontWeight: 600,
          }
        : variant === 'danger'
          ? {
              border: '1px solid var(--destructive, #dc2626)',
              background: 'var(--destructive, #dc2626)',
              color: 'var(--destructive-foreground, #fafafa)',
              fontWeight: 600,
            }
          : variant === 'ghost'
            ? {
                border: '1px solid transparent',
                background: 'transparent',
                color: 'var(--foreground, #09090b)',
              }
            : {
                border: '1px solid var(--border, #e4e4e7)',
                background: 'var(--card, #ffffff)',
                color: 'var(--foreground, #09090b)',
              }

    const sizeStyle: React.CSSProperties =
      size === 'sm' ? { height: '26px', padding: '0 10px' } : { height: '30px', padding: '0 12px' }

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        style={{
          ...BUTTON_BASE,
          ...sizeStyle,
          ...variantStyle,
          ...(disabled ? { opacity: 0.65, cursor: 'default' } : {}),
          ...style,
        }}
        {...rest}
      />
    )
  },
)
HmiButton.displayName = 'HmiButton'

export interface HmiToggleGroupProps {
  readonly value: string
  readonly onValueChange: (value: string) => void
  readonly ariaLabel?: string
  readonly children: React.ReactNode
}

export function HmiToggleGroup({
  value,
  onValueChange,
  ariaLabel,
  children,
}: HmiToggleGroupProps) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(next)
      }}
      aria-label={ariaLabel}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px',
        gap: '2px',
        borderRadius: 'var(--radius-sm, 6px)',
        background: 'var(--background, #ffffff)',
        border: '1px solid var(--border, #e4e4e7)',
      }}
    >
      {children}
    </ToggleGroupPrimitive.Root>
  )
}

export interface HmiToggleGroupItemProps {
  readonly value: string
  readonly active: boolean
  readonly children: React.ReactNode
}

export function HmiToggleGroupItem({ value, active, children }: HmiToggleGroupItemProps) {
  return (
    <ToggleGroupPrimitive.Item
      value={value}
      style={{
        ...BUTTON_BASE,
        height: '24px',
        padding: '0 10px',
        border: 'none',
        background: active ? 'var(--primary, #007296)' : 'transparent',
        color: active ? 'var(--primary-foreground, #fafafa)' : 'var(--muted-foreground, #71717a)',
        fontWeight: active ? 600 : 500,
      }}
    >
      {children}
    </ToggleGroupPrimitive.Item>
  )
}

export interface HmiCheckboxProps {
  readonly checked: boolean
  readonly onCheckedChange: (checked: boolean) => void
  readonly ariaLabel: string
}

export function HmiCheckbox({ checked, onCheckedChange, ariaLabel }: HmiCheckboxProps) {
  return (
    <CheckboxPrimitive.Root
      checked={checked}
      onCheckedChange={(v) => onCheckedChange(Boolean(v))}
      aria-label={ariaLabel}
      style={{
        width: '16px',
        height: '16px',
        borderRadius: '4px',
        border: `1px solid ${checked ? 'var(--primary, #007296)' : 'var(--input, #e4e4e7)'}`,
        background: checked ? 'var(--primary, #007296)' : 'var(--card, #ffffff)',
        color: 'var(--primary-foreground, #fafafa)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 0,
        cursor: 'pointer',
        flexShrink: 0,
      }}
    >
      <CheckboxPrimitive.Indicator style={{ fontSize: '12px', lineHeight: 1, fontWeight: 700 }}>
        ✓
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export interface HmiSelectOption {
  readonly value: string
  readonly label: string
}

export interface HmiSelectProps {
  readonly value: string
  readonly options: readonly HmiSelectOption[]
  readonly placeholder?: string
  readonly ariaLabel?: string
  readonly onValueChange: (value: string) => void
}

export function HmiSelect({
  value,
  options,
  placeholder = '请选择',
  ariaLabel,
  onValueChange,
}: HmiSelectProps) {
  return (
    <SelectPrimitive.Root value={value} onValueChange={onValueChange}>
      <SelectPrimitive.Trigger
        aria-label={ariaLabel}
        style={{
          width: '100%',
          height: '28px',
          padding: '0 8px',
          borderRadius: 'var(--radius-sm, 6px)',
          border: '1px solid var(--input, #e4e4e7)',
          background: 'var(--card, #ffffff)',
          color: 'var(--foreground, #09090b)',
          fontFamily:
            "var(--font-sans, 'Noto Sans SC Variable', 'Noto Sans SC', 'Microsoft YaHei UI', sans-serif)",
          fontSize: '12px',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          cursor: 'pointer',
          boxSizing: 'border-box',
        }}
      >
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon style={{ fontSize: '12px', color: 'var(--muted-foreground, #71717a)' }}>
          ▾
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          style={{
            zIndex: 80,
            minWidth: 'var(--radix-select-trigger-width)',
            maxHeight: '200px',
            overflowY: 'auto',
            borderRadius: 'var(--radius-md, 8px)',
            border: '1px solid var(--border, #e4e4e7)',
            background: 'var(--popover, #ffffff)',
            color: 'var(--popover-foreground, #09090b)',
            boxShadow: '0 6px 18px rgba(9, 9, 11, 0.14)',
            padding: '3px',
          }}
        >
          <SelectPrimitive.Viewport>
            {options.map((opt) => (
              <SelectPrimitive.Item
                key={opt.value}
                value={opt.value}
                style={{
                  fontSize: '12px',
                  padding: '5px 8px',
                  borderRadius: '4px',
                  cursor: 'pointer',
                  outline: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  background: opt.value === value ? 'var(--accent, #f4f4f5)' : 'transparent',
                  color:
                    opt.value === value
                      ? 'var(--accent-foreground, #18181b)'
                      : 'var(--popover-foreground, #09090b)',
                }}
              >
                <SelectPrimitive.ItemText>{opt.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator>✓</SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}

export interface HmiSliderProps {
  readonly value: number
  readonly min: number
  readonly max: number
  readonly step?: number
  readonly disabled?: boolean
  readonly ariaLabel: string
  readonly onValueChange: (value: number) => void
}

export function HmiSlider({
  value,
  min,
  max,
  step = 1,
  disabled = false,
  ariaLabel,
  onValueChange,
}: HmiSliderProps) {
  const clamped = Math.max(min, Math.min(max, value))
  return (
    <SliderPrimitive.Root
      value={[clamped]}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      aria-label={ariaLabel}
      onValueChange={(vals) => {
        if (vals[0] !== undefined) onValueChange(vals[0])
      }}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        width: '100%',
        height: '18px',
        touchAction: 'none',
        userSelect: 'none',
        cursor: disabled ? 'move' : 'pointer',
      }}
    >
      <SliderPrimitive.Track
        style={{
          position: 'relative',
          flexGrow: 1,
          height: '5px',
          borderRadius: '999px',
          background: 'var(--muted, #f4f4f5)',
          border: '1px solid var(--border, #e4e4e7)',
          overflow: 'hidden',
        }}
      >
        <SliderPrimitive.Range
          style={{
            position: 'absolute',
            height: '100%',
            background: 'var(--primary, #007296)',
          }}
        />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        style={{
          display: 'block',
          width: '13px',
          height: '13px',
          borderRadius: '50%',
          background: 'var(--card, #ffffff)',
          border: '2px solid var(--primary, #007296)',
          outline: 'none',
        }}
      />
    </SliderPrimitive.Root>
  )
}
