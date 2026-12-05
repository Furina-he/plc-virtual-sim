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
  borderRadius: '4px',
  fontFamily: "var(--font-sans, 'Inter', 'Microsoft YaHei UI', sans-serif)",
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
            border: '1px solid var(--primary, #00798c)',
            background: 'var(--primary, #00798c)',
            color: 'var(--primary-foreground, #ffffff)',
            fontWeight: 600,
          }
        : variant === 'danger'
          ? {
              border: '1px solid var(--destructive, #dc2626)',
              background: 'var(--destructive, #dc2626)',
              color: 'var(--destructive-foreground, #ffffff)',
              fontWeight: 600,
            }
          : variant === 'ghost'
            ? {
                border: '1px solid transparent',
                background: 'transparent',
                color: 'var(--foreground, #0f172a)',
              }
            : {
                border: '1px solid var(--border, #d4dee7)',
                background: 'var(--card, #ffffff)',
                color: 'var(--foreground, #0f172a)',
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
        borderRadius: '4px',
        background: 'var(--background, #f1f5f9)',
        border: '1px solid var(--border, #d4dee7)',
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
        background: active ? 'var(--primary, #00798c)' : 'transparent',
        color: active ? 'var(--primary-foreground, #ffffff)' : 'var(--muted-foreground, #526375)',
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
        width: '15px',
        height: '15px',
        borderRadius: '3px',
        border: `1px solid ${checked ? 'var(--primary, #00798c)' : 'var(--input, #c6d3df)'}`,
        background: checked ? 'var(--primary, #00798c)' : 'var(--card, #ffffff)',
        color: 'var(--primary-foreground, #ffffff)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 0,
        cursor: 'pointer',
        flexShrink: 0,
      }}
    >
      <CheckboxPrimitive.Indicator style={{ fontSize: '10px', lineHeight: 1, fontWeight: 700 }}>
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
          height: '26px',
          padding: '0 8px',
          borderRadius: '4px',
          border: '1px solid var(--input, #c6d3df)',
          background: 'var(--card, #ffffff)',
          color: 'var(--foreground, #0f172a)',
          fontFamily: "var(--font-sans, 'Inter', 'Microsoft YaHei UI', sans-serif)",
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
        <SelectPrimitive.Icon style={{ fontSize: '10px', color: 'var(--muted-foreground, #526375)' }}>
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
            borderRadius: '4px',
            border: '1px solid var(--border, #d4dee7)',
            background: 'var(--popover, #ffffff)',
            color: 'var(--popover-foreground, #0f172a)',
            boxShadow: '0 6px 18px rgba(15, 23, 42, 0.14)',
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
                  borderRadius: '3px',
                  cursor: 'pointer',
                  outline: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  background: opt.value === value ? 'var(--accent, #e4f2f5)' : 'transparent',
                  color:
                    opt.value === value
                      ? 'var(--accent-foreground, #005b69)'
                      : 'var(--popover-foreground, #0f172a)',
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
          background: 'var(--muted, #eef2f6)',
          border: '1px solid var(--border, #d4dee7)',
          overflow: 'hidden',
        }}
      >
        <SliderPrimitive.Range
          style={{
            position: 'absolute',
            height: '100%',
            background: 'var(--primary, #00798c)',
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
          border: '2px solid var(--primary, #00798c)',
          outline: 'none',
        }}
      />
    </SliderPrimitive.Root>
  )
}
