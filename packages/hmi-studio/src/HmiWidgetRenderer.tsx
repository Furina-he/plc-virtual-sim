import type { CSSProperties } from 'react'
import { useState } from 'react'
import type { HmiWidgetConfig } from '@plc-sim/core'
import { HmiButton, HmiSlider } from './components/ui/hmi-primitives'

export interface HmiTrendPoint {
  readonly value: number
  readonly tsMs: number
}

export interface HmiWidgetRendererProps {
  readonly widget: HmiWidgetConfig
  readonly mode: 'design' | 'runtime'
  readonly rawValue: number
  /** Disables runtime operator writes (e.g. while external PLC is disconnected). */
  readonly readOnly?: boolean
  /** Marks displayed feedback as last-valid pre-disconnect values rather than live PLC telemetry. */
  readonly staleOffline?: boolean
  readonly trendSamples?: readonly number[]
  readonly trendPoints?: readonly HmiTrendPoint[]
  readonly externalAlarmMessage?: string | null
  readonly onWriteRegister: (regIndex: number, value: number) => void
  readonly onSwitchScreen: (screenId: string) => void
}

function formatScaledValue(raw: number, scale = 1): string {
  const val = raw * scale
  if (Math.abs(scale) < 1) {
    return val.toFixed(1)
  }
  return String(Math.round(val))
}

export function HmiWidgetRenderer({
  widget,
  mode,
  rawValue,
  readOnly = false,
  staleOffline = false,
  trendSamples = [],
  trendPoints,
  externalAlarmMessage,
  onWriteRegister,
  onSwitchScreen,
}: HmiWidgetRendererProps) {
  const [draftText, setDraftText] = useState<string | null>(null)
  const [inputError, setInputError] = useState<string | null>(null)
  const [pressed, setPressed] = useState(false)

  const scale = widget.scale ?? 1
  const minRaw = widget.min ?? 0
  const maxRaw = widget.max ?? 100
  const unit = widget.unit ?? ''
  const interactive = mode === 'runtime' && !readOnly

  const baseBox: CSSProperties = {
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    fontFamily:
      "var(--font-sans, 'Noto Sans SC Variable', 'Noto Sans SC', 'Microsoft YaHei UI', sans-serif)",
    userSelect: 'none',
  }

  switch (widget.kind) {
    case 'group_frame': {
      return (
        <div
          style={{
            ...baseBox,
            border: '1px solid var(--input, #e4e4e7)',
            borderRadius: 'var(--radius-sm, 6px)',
            background: 'color-mix(in srgb, var(--muted, #f4f4f5) 65%, transparent)',
            padding: '4px 8px',
          }}
        >
          <span
            style={{
              fontSize: '12px',
              fontWeight: 700,
              color: 'var(--muted-foreground, #71717a)',
            }}
          >
            {widget.label}
          </span>
        </div>
      )
    }

    case 'text_label': {
      return (
        <div
          style={{
            ...baseBox,
            display: 'flex',
            alignItems: 'center',
            fontSize: '13px',
            fontWeight: 700,
            color: 'var(--foreground, #09090b)',
            padding: '0 4px',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {widget.label}
        </div>
      )
    }

    case 'momentary_button': {
      const active = pressed || rawValue !== 0
      const bg = active
        ? (widget.activeColor ?? 'var(--primary, #007296)')
        : 'var(--card, #ffffff)'
      return (
        <HmiButton
          disabled={!interactive}
          onPointerDown={() => {
            if (!interactive) return
            setPressed(true)
            onWriteRegister(widget.hmiRegisterIndex, 1)
          }}
          onPointerUp={() => {
            if (!interactive) return
            setPressed(false)
            onWriteRegister(widget.hmiRegisterIndex, 0)
          }}
          onPointerLeave={() => {
            if (!interactive || !pressed) return
            setPressed(false)
            onWriteRegister(widget.hmiRegisterIndex, 0)
          }}
          title={widget.label}
          style={{
            ...baseBox,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 6px',
            borderRadius: 'var(--radius-sm, 6px)',
            border: `1px solid ${active ? bg : 'var(--input, #e4e4e7)'}`,
            background: bg,
            color: active ? 'var(--primary-foreground, #fafafa)' : 'var(--foreground, #09090b)',
            fontSize: '12px',
            lineHeight: 1.15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            opacity: 1,
            cursor: interactive ? 'pointer' : 'grab',
          }}
        >
          {widget.label}
        </HmiButton>
      )
    }

    case 'toggle_switch': {
      const isOn = rawValue !== 0
      const onColor = widget.activeColor ?? 'var(--primary, #007296)'
      const useStackedFaceplate = widget.width < 160 && widget.height >= 40
      return (
        <HmiButton
          disabled={!interactive}
          aria-pressed={isOn}
          title={widget.label}
          onClick={() => {
            if (!interactive) return
            onWriteRegister(widget.hmiRegisterIndex, isOn ? 0 : 1)
          }}
          style={{
            ...baseBox,
            display: 'flex',
            flexDirection: useStackedFaceplate ? 'column' : 'row',
            alignItems: 'center',
            justifyContent: useStackedFaceplate ? 'center' : 'space-between',
            gap: useStackedFaceplate ? '2px' : '6px',
            padding: useStackedFaceplate ? '2px 5px' : '0 8px',
            borderRadius: 'var(--radius-sm, 6px)',
            border: `1px solid ${isOn ? onColor : 'var(--input, #e4e4e7)'}`,
            background: isOn ? onColor : 'var(--card, #ffffff)',
            color: isOn ? 'var(--primary-foreground, #fafafa)' : 'var(--foreground, #09090b)',
            fontSize: '12px',
            lineHeight: 1.1,
            fontWeight: 600,
            opacity: staleOffline ? 0.62 : 1,
            filter: staleOffline ? 'saturate(0.35)' : undefined,
            cursor: interactive ? 'pointer' : 'grab',
          }}
        >
          <span
            data-testid={`hmi-toggle-label-${widget.id}`}
            style={{
              maxWidth: '100%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {widget.label}
          </span>
          <span
            data-testid={`hmi-toggle-state-${widget.id}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              fontFamily:
                "var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace)",
              fontSize: '12px',
              fontWeight: 700,
              lineHeight: 1.05,
              padding: useStackedFaceplate ? '1px 6px' : '1px 6px',
              borderRadius: '4px',
              flexShrink: 0,
              background: isOn ? 'var(--card, #ffffff)' : 'var(--muted, #f4f4f5)',
              color: isOn ? 'var(--foreground, #09090b)' : 'var(--muted-foreground, #71717a)',
            }}
          >
            {isOn ? 'ON' : 'OFF'}
          </span>
        </HmiButton>
      )
    }

    case 'multi_state_lamp': {
      const states = widget.lampStates ?? [
        { value: 0, label: '灭 / 待机', color: '#71717a' },
        { value: 1, label: '运行', color: '#15803d' },
      ]
      const matched = states.find((s) => s.value === rawValue) ?? states[0]!
      const dotColor = staleOffline ? '#71717a' : matched.color
      const statusText = staleOffline ? `缓存:${matched.label}` : matched.label
      return (
        <div
          title={staleOffline ? `已断开 · 最后有效读数：${matched.label}` : matched.label}
          style={{
            ...baseBox,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '0 8px',
            borderRadius: 'var(--radius-sm, 6px)',
            border: staleOffline
              ? '1px dashed var(--signal-warn-border, #fcd34d)'
              : '1px solid var(--input, #e4e4e7)',
            background: 'var(--card, #ffffff)',
          }}
        >
          <span
            style={{
              width: '12px',
              height: '12px',
              borderRadius: '50%',
              flexShrink: 0,
              background: dotColor,
              border: '1px solid rgba(9, 9, 11, 0.28)',
            }}
          />
          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1px' }}>
            <span
              style={{
                fontSize: '12px',
                lineHeight: 1.15,
                color: 'var(--muted-foreground, #71717a)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {widget.label}
            </span>
            <span
              style={{
                fontSize: '12px',
                lineHeight: 1.15,
                fontWeight: 700,
                color: staleOffline ? 'var(--muted-foreground, #71717a)' : 'var(--foreground, #09090b)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {statusText}
            </span>
          </div>
        </div>
      )
    }

    case 'numeric_display': {
      return (
        <div
          style={{
            ...baseBox,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '2px 6px',
            overflow: 'hidden',
            borderRadius: 'var(--radius-sm, 6px)',
            background: 'var(--meter-lcd-bg, #18181b)',
            border: staleOffline
              ? '1px dashed var(--signal-warn, #d97706)'
              : '1px solid var(--meter-lcd-border, #3f3f46)',
            color: staleOffline ? '#d4d4d8' : 'var(--meter-lcd-fg, #a7f3d0)',
          }}
        >
          <span
            style={{
              fontSize: '12px',
              lineHeight: 1.15,
              color: staleOffline ? '#fbbf24' : 'var(--meter-lcd-muted, #6ee7b7)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {staleOffline ? `${widget.label} · 缓存` : widget.label}
          </span>
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'flex-end',
              gap: '5px',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span
              style={{
                fontFamily:
                  "var(--font-lcd, var(--font-mono, 'JetBrains Mono Variable', monospace))",
                fontSize: '17px',
                fontWeight: 700,
                letterSpacing: '0.03em',
              }}
            >
              {formatScaledValue(rawValue, scale)}
            </span>
            {unit && (
              <span
                style={{
                  fontFamily:
                    "var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', monospace)",
                  fontSize: '12px',
                }}
              >
                {unit}
              </span>
            )}
          </div>
        </div>
      )
    }

    case 'numeric_input': {
      const displayVal = draftText ?? formatScaledValue(rawValue, scale)
      const minScaled = minRaw * scale
      const maxScaled = maxRaw * scale
      const commit = (text: string): void => {
        const parsed = Number(text)
        if (!Number.isFinite(parsed)) {
          setInputError('请输入有效数字')
          return
        }
        const rawCandidate = Math.round(parsed / scale)
        if (rawCandidate < minRaw || rawCandidate > maxRaw) {
          setInputError(`超限 [${minScaled}..${maxScaled}]`)
          return
        }
        setInputError(null)
        setDraftText(null)
        onWriteRegister(widget.hmiRegisterIndex, rawCandidate)
      }

      return (
        <div
          style={{
            ...baseBox,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '2px 6px',
            overflow: 'hidden',
            borderRadius: 'var(--radius-sm, 6px)',
            background: 'var(--card, #ffffff)',
            border: `1px solid ${inputError ? 'var(--signal-err, #dc2626)' : 'var(--input, #e4e4e7)'}`,
          }}
        >
          <span
            style={{
              fontSize: '12px',
              lineHeight: 1.15,
              color: 'var(--muted-foreground, #71717a)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {widget.label}
            {inputError ? ` · ${inputError}` : ''}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <input
              type="number"
              disabled={!interactive}
              step={(widget.step ?? 1) * scale}
              min={minScaled}
              max={maxScaled}
              value={displayVal}
              aria-label={widget.label}
              onChange={(e) => {
                setDraftText(e.target.value)
                const num = Number(e.target.value)
                if (Number.isFinite(num)) {
                  const raw = Math.round(num / scale)
                  if (raw >= minRaw && raw <= maxRaw) {
                    setInputError(null)
                    onWriteRegister(widget.hmiRegisterIndex, raw)
                  } else {
                    setInputError(`范围 ${minScaled}..${maxScaled}`)
                  }
                }
              }}
              onBlur={(e) => commit(e.target.value)}
              style={{
                width: '100%',
                height: '20px',
                border: '1px solid var(--border, #e4e4e7)',
                borderRadius: '4px',
                padding: '0 4px',
                fontFamily:
                  "var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace)",
                fontSize: '12px',
                background: 'var(--muted, #f4f4f5)',
                color: 'var(--foreground, #09090b)',
              }}
            />
            {unit && (
              <span
                style={{
                  fontSize: '12px',
                  fontFamily:
                    "var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace)",
                  color: 'var(--muted-foreground, #71717a)',
                  flexShrink: 0,
                }}
              >
                {unit}
              </span>
            )}
          </div>
        </div>
      )
    }

    case 'slider': {
      return (
        <div
          style={{
            ...baseBox,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '5px 8px',
            borderRadius: 'var(--radius-sm, 6px)',
            background: 'var(--card, #ffffff)',
            border: '1px solid var(--input, #e4e4e7)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', gap: '4px' }}>
            <span
              style={{
                color: 'var(--muted-foreground, #71717a)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {widget.label}
            </span>
            <span
              style={{
                fontFamily:
                  "var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace)",
                fontWeight: 700,
                color: 'var(--primary, #007296)',
                flexShrink: 0,
              }}
            >
              {formatScaledValue(rawValue, scale)} {unit}
            </span>
          </div>
          <HmiSlider
            disabled={!interactive}
            min={minRaw}
            max={maxRaw}
            step={widget.step ?? 1}
            value={rawValue}
            ariaLabel={widget.label}
            onValueChange={(next) => interactive && onWriteRegister(widget.hmiRegisterIndex, next)}
          />
        </div>
      )
    }

    case 'selector_knob': {
      const options = widget.selectorOptions ?? [
        { value: 0, label: '0' },
        { value: 1, label: '1' },
        { value: 2, label: '2' },
        { value: 3, label: '3' },
      ]
      return (
        <div
          style={{
            ...baseBox,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '5px 8px',
            borderRadius: 'var(--radius-sm, 6px)',
            background: 'var(--card, #ffffff)',
            border: '1px solid var(--input, #e4e4e7)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
            <span style={{ color: 'var(--muted-foreground, #71717a)' }}>{widget.label}</span>
            <span
              style={{
                fontFamily:
                  "var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace)",
                fontWeight: 700,
                color: 'var(--foreground, #09090b)',
              }}
            >
              #{rawValue}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '3px', flexWrap: 'wrap' }}>
            {options.map((opt) => {
              const selected = opt.value === rawValue
              return (
                <HmiButton
                  key={opt.value}
                  disabled={!interactive}
                  aria-pressed={selected}
                  onClick={() => interactive && onWriteRegister(widget.hmiRegisterIndex, opt.value)}
                  style={{
                    flex: '1 1 0',
                    minWidth: '30px',
                    height: '24px',
                    padding: '0 4px',
                    borderRadius: '4px',
                    border: `1px solid ${selected ? 'var(--primary, #007296)' : 'var(--border, #e4e4e7)'}`,
                    background: selected ? 'var(--primary, #007296)' : 'var(--muted, #f4f4f5)',
                    color: selected
                      ? 'var(--primary-foreground, #fafafa)'
                      : 'var(--foreground, #09090b)',
                    fontSize: '12px',
                    fontWeight: selected ? 700 : 500,
                    opacity: 1,
                    cursor: interactive ? 'pointer' : 'grab',
                  }}
                >
                  {opt.label}
                </HmiButton>
              )
            })}
          </div>
        </div>
      )
    }

    case 'analog_gauge': {
      const span = Math.max(1e-6, maxRaw - minRaw)
      const norm = Math.max(0, Math.min(1, (rawValue - minRaw) / span))
      const angleDeg = -130 + norm * 260
      const angleRad = ((angleDeg - 90) * Math.PI) / 180
      const cx = 60
      const cy = 58
      const r = 42
      const nx = cx + Math.cos(angleRad) * (r - 6)
      const ny = cy + Math.sin(angleRad) * (r - 6)

      return (
        <div
          style={{
            ...baseBox,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '5px 6px',
            borderRadius: 'var(--radius-sm, 6px)',
            background: 'var(--card, #ffffff)',
            border: '1px solid var(--input, #e4e4e7)',
          }}
        >
          <span
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--muted-foreground, #71717a)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              maxWidth: '100%',
            }}
          >
            {widget.label}
          </span>
          <svg viewBox="0 0 120 100" style={{ width: '100%', height: '82%' }}>
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill="var(--muted, #f4f4f5)"
              stroke="var(--input, #e4e4e7)"
              strokeWidth="2"
            />
            <path
              d="M 27 83 A 42 42 0 1 1 93 83"
              fill="none"
              stroke="var(--border, #e4e4e7)"
              strokeWidth="5"
              strokeLinecap="round"
            />
            <line
              x1={cx}
              y1={cy}
              x2={nx}
              y2={ny}
              stroke="var(--primary, #007296)"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <circle cx={cx} cy={cy} r="4" fill="var(--foreground, #09090b)" />
            <text
              x={cx}
              y={94}
              textAnchor="middle"
              fontSize="12"
              fontWeight="700"
              fontFamily="var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace)"
              fill="var(--foreground, #09090b)"
            >
              {formatScaledValue(rawValue, scale)} {unit}
            </text>
          </svg>
        </div>
      )
    }

    case 'level_bar': {
      const span = Math.max(1e-6, maxRaw - minRaw)
      const pct = Math.max(0, Math.min(100, ((rawValue - minRaw) / span) * 100))
      const horizontal = widget.width > widget.height * 1.4
      return (
        <div
          style={{
            ...baseBox,
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            padding: '6px 8px',
            borderRadius: 'var(--radius-sm, 6px)',
            background: 'var(--card, #ffffff)',
            border: '1px solid var(--input, #e4e4e7)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', gap: '4px' }}>
            <span
              style={{
                color: 'var(--muted-foreground, #71717a)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {widget.label}
            </span>
            <span
              style={{
                fontFamily:
                  "var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace)",
                fontWeight: 700,
                color: 'var(--foreground, #09090b)',
                flexShrink: 0,
              }}
            >
              {formatScaledValue(rawValue, scale)}
              {unit ? ` ${unit}` : '%'}
            </span>
          </div>
          <div
            style={{
              flex: 1,
              position: 'relative',
              background: 'var(--muted, #f4f4f5)',
              border: '1px solid var(--border, #e4e4e7)',
              borderRadius: '4px',
              overflow: 'hidden',
            }}
          >
            <div
              style={
                horizontal
                  ? {
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      bottom: 0,
                      width: `${pct}%`,
                      background: 'var(--primary, #007296)',
                    }
                  : {
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: 0,
                      height: `${pct}%`,
                      background: 'var(--primary, #007296)',
                    }
              }
            />
          </div>
        </div>
      )
    }

    case 'pipe_flow': {
      const flowing = !staleOffline && rawValue > 0
      return (
        <div
          style={{
            ...baseBox,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '0 8px',
            borderRadius: 'var(--radius-sm, 6px)',
            background: 'var(--card, #ffffff)',
            border: `1px solid ${flowing ? 'var(--primary, #007296)' : 'var(--input, #e4e4e7)'}`,
          }}
        >
          <span
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--muted-foreground, #71717a)',
              whiteSpace: 'nowrap',
            }}
          >
            {widget.label}
          </span>
          <svg viewBox="0 0 120 18" style={{ flex: 1, maxWidth: '140px', height: '16px' }}>
            <rect
              x="0"
              y="3"
              width="120"
              height="12"
              rx="2"
              fill={flowing ? 'var(--accent, #f4f4f5)' : 'var(--muted, #f4f4f5)'}
              stroke={flowing ? 'var(--primary, #007296)' : 'var(--input, #e4e4e7)'}
              strokeWidth="1.2"
            />
            {[16, 44, 72, 100].map((x) => (
              <path
                key={x}
                d={`M ${x} 6 L ${x + 7} 9 L ${x} 12`}
                fill="none"
                stroke={flowing ? 'var(--primary, #007296)' : 'var(--muted-foreground, #71717a)'}
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </svg>
          <span
            style={{
              fontFamily:
                "var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace)",
              fontSize: '12px',
              whiteSpace: 'nowrap',
              color: flowing
                ? 'var(--primary, #007296)'
                : 'var(--muted-foreground, #71717a)',
            }}
          >
            {flowing ? '运行流' : '静止'}
          </span>
        </div>
      )
    }

    case 'trend_chart': {
      const span = Math.max(1e-6, maxRaw - minRaw)
      const nowMs =
        trendPoints && trendPoints.length > 0
          ? trendPoints[trendPoints.length - 1]!.tsMs
          : Date.now()
      const points: readonly HmiTrendPoint[] =
        trendPoints && trendPoints.length > 0
          ? trendPoints
          : trendSamples.length > 0
            ? trendSamples.map((value, i) => ({
                value,
                tsMs: nowMs - (trendSamples.length - 1 - i) * 500,
              }))
            : [{ value: rawValue, tsMs: nowMs }]

      const compactChart = widget.height < 190
      const yPctOf = (raw: number): number => {
        const norm = Math.max(0, Math.min(1, (raw - minRaw) / span))
        return (1 - norm) * 100
      }

      const firstTs = points[0]!.tsMs
      const lastTs = points[points.length - 1]!.tsMs
      const elapsedSec = Math.max(0, (lastTs - firstTs) / 1000)
      const windowSec = Math.max(10, Math.ceil(elapsedSec / 5) * 5)
      const formatRelSec = (secAgo: number): string => {
        if (secAgo <= 0.1) return '现在'
        if (secAgo >= 60) {
          const m = Math.floor(secAgo / 60)
          const s = Math.round(secAgo % 60)
          return s > 0 ? `-${m}m${s}s` : `-${m}m`
        }
        return `-${Math.round(secAgo)}s`
      }

      const polylinePoints =
        points.length === 1
          ? `92.0,${yPctOf(points[0]!.value).toFixed(2)} 100.0,${yPctOf(points[0]!.value).toFixed(2)}`
          : points
              .map((pt, idx) => {
                const ageSec = Math.max(0, (lastTs - pt.tsMs) / 1000)
                const frac =
                  elapsedSec >= 1
                    ? 1 - Math.min(1, ageSec / windowSec)
                    : 0.9 + 0.1 * (idx / Math.max(1, points.length - 1))
                const x = frac * 100
                return `${x.toFixed(2)},${yPctOf(pt.value).toFixed(2)}`
              })
              .join(' ')

      const yTickSteps = compactChart ? [1, 0] : [1, 0.5, 0]
      const xTickFracs = compactChart ? [0, 1] : [0, 0.5, 1]
      const deltaRaw = points.length >= 2 ? points[points.length - 1]!.value - points[0]!.value : 0
      const deltaScaled = deltaRaw * scale
      const deltaSign = deltaScaled > 0 ? '+' : ''
      const deltaStr =
        points.length >= 2 && elapsedSec >= 1
          ? `Δ ${deltaSign}${Math.abs(scale) < 1 ? deltaScaled.toFixed(1) : Math.round(deltaScaled)} ${unit} / ${Math.round(elapsedSec)}s`
          : null

      const hasWarn =
        widget.warnHigh !== undefined &&
        widget.warnHigh >= minRaw &&
        widget.warnHigh <= maxRaw
      const hasAlarm =
        widget.alarmHigh !== undefined &&
        widget.alarmHigh >= minRaw &&
        widget.alarmHigh <= maxRaw
      const warnYPct = hasWarn ? yPctOf(widget.warnHigh!) : 0
      const alarmYPct = hasAlarm ? yPctOf(widget.alarmHigh!) : 0
      const lastYPct = yPctOf(points[points.length - 1]!.value)
      const alarmLabelTopPct = Math.min(72, Math.max(6, alarmYPct + (alarmYPct < 22 ? 5 : -20)))
      const warnLabelTopPct = (() => {
        const rawTop = Math.min(76, Math.max(6, warnYPct + (warnYPct < 22 ? 5 : -20)))
        if (hasAlarm && Math.abs(rawTop - alarmLabelTopPct) < 22) {
          return Math.min(78, alarmLabelTopPct + 24)
        }
        return rawTop
      })()
      const monoFamily =
        "var(--font-mono, 'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace)"

      return (
        <div
          data-testid={`hmi-trend-chart-${widget.id}`}
          style={{
            ...baseBox,
            display: 'flex',
            flexDirection: 'column',
            padding: '5px 8px',
            borderRadius: 'var(--radius-sm, 6px)',
            background: 'var(--bp-bg, #ffffff)',
            border: '1px solid var(--input, #e4e4e7)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '12px',
              gap: '8px',
              marginBottom: '3px',
              flexShrink: 0,
            }}
          >
            <span
              style={{
                fontWeight: 600,
                color: 'var(--muted-foreground, #71717a)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {widget.label}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
              {deltaStr && (
                <span
                  style={{
                    fontFamily: monoFamily,
                    fontSize: '12px',
                    color: 'var(--muted-foreground, #71717a)',
                  }}
                >
                  {deltaStr}
                </span>
              )}
              <span
                style={{
                  fontFamily: monoFamily,
                  fontWeight: 700,
                  color:
                    hasAlarm && rawValue >= widget.alarmHigh!
                      ? 'var(--signal-err, #dc2626)'
                      : hasWarn && rawValue >= widget.warnHigh!
                        ? 'var(--signal-warn, #d97706)'
                        : 'var(--primary, #007296)',
                }}
              >
                {formatScaledValue(rawValue, scale)} {unit}
              </span>
            </span>
          </div>

          {/* HTML-labeled axis + non-scaling vector plot guarantees >= 12px actual CSS text at 1280x720 */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: 'grid',
              gridTemplateColumns: 'auto 1fr',
              gridTemplateRows: '1fr auto',
              columnGap: '6px',
              rowGap: '2px',
            }}
          >
            {/* Y-axis ticks (exact 12px HTML mono text) */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                minWidth: '34px',
              }}
            >
              {yTickSteps.map((frac) => (
                <span
                  key={`y-${frac}`}
                  data-axis-tick="y"
                  style={{
                    fontSize: '12px',
                    lineHeight: 1,
                    fontFamily: monoFamily,
                    color: 'var(--muted-foreground, #71717a)',
                  }}
                >
                  {formatScaledValue(minRaw + span * frac, scale)}
                </span>
              ))}
            </div>

            {/* Vector plot surface + unscaled 12px HTML threshold badges */}
            <div
              style={{
                position: 'relative',
                minHeight: 0,
                border: '1px solid var(--border, #e4e4e7)',
                borderRadius: '2px',
                overflow: 'hidden',
                background: 'var(--bp-bg, #ffffff)',
              }}
            >
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                style={{ width: '100%', height: '100%', display: 'block' }}
                role="img"
                aria-label={`${widget.label}，当前 ${formatScaledValue(rawValue, scale)} ${unit}，量程 ${formatScaledValue(minRaw, scale)} 至 ${formatScaledValue(maxRaw, scale)} ${unit}`}
              >
                {yTickSteps.map((frac) => {
                  const y = (1 - frac) * 100
                  return (
                    <line
                      key={`gy-${frac}`}
                      x1="0"
                      y1={y}
                      x2="100"
                      y2={y}
                      stroke="var(--bp-grid, #e4e4e7)"
                      strokeWidth="1"
                      vectorEffect="non-scaling-stroke"
                    />
                  )
                })}
                {xTickFracs.map((frac) => {
                  const x = frac * 100
                  return (
                    <line
                      key={`gx-${frac}`}
                      x1={x}
                      y1="0"
                      x2={x}
                      y2="100"
                      stroke="var(--bp-grid, #e4e4e7)"
                      strokeWidth="1"
                      strokeDasharray={frac > 0 && frac < 1 ? '3 3' : undefined}
                      vectorEffect="non-scaling-stroke"
                    />
                  )
                })}
                {hasWarn && (
                  <line
                    x1="0"
                    y1={warnYPct}
                    x2="100"
                    y2={warnYPct}
                    stroke="var(--signal-warn, #d97706)"
                    strokeWidth="1.25"
                    strokeDasharray="5 3"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {hasAlarm && (
                  <line
                    x1="0"
                    y1={alarmYPct}
                    x2="100"
                    y2={alarmYPct}
                    stroke="var(--signal-err, #dc2626)"
                    strokeWidth="1.5"
                    strokeDasharray="5 3"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                <polyline
                  fill="none"
                  stroke="var(--primary, #007296)"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                  points={polylinePoints}
                />
              </svg>

              {/* Circular live sample dot */}
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  right: '0px',
                  top: `${lastYPct.toFixed(2)}%`,
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  background: 'var(--primary, #007296)',
                  transform: 'translate(35%, -50%)',
                  pointerEvents: 'none',
                }}
              />

              {hasWarn && (
                <span
                  data-threshold="warn"
                  style={{
                    position: 'absolute',
                    right: '4px',
                    top: `${warnLabelTopPct.toFixed(1)}%`,
                    fontSize: '12px',
                    lineHeight: 1.15,
                    fontFamily: monoFamily,
                    fontWeight: 600,
                    color: 'var(--signal-warn-text, #b45309)',
                    background: 'var(--bp-bg, #ffffff)',
                    padding: '0 3px',
                    borderRadius: '2px',
                    pointerEvents: 'none',
                    whiteSpace: 'nowrap',
                  }}
                >
                  预警 {formatScaledValue(widget.warnHigh!, scale)} {unit}
                </span>
              )}

              {hasAlarm && (
                <span
                  data-threshold="alarm"
                  style={{
                    position: 'absolute',
                    right: '4px',
                    top: `${alarmLabelTopPct.toFixed(1)}%`,
                    fontSize: '12px',
                    lineHeight: 1.15,
                    fontFamily: monoFamily,
                    fontWeight: 700,
                    color: 'var(--signal-err-text, #b91c1c)',
                    background: 'var(--bp-bg, #ffffff)',
                    padding: '0 3px',
                    borderRadius: '2px',
                    pointerEvents: 'none',
                    whiteSpace: 'nowrap',
                  }}
                >
                  报警 {formatScaledValue(widget.alarmHigh!, scale)} {unit}
                </span>
              )}
            </div>

            {/* Bottom-left spacer under Y-axis */}
            <div />

            {/* X-axis relative time ticks (exact 12px HTML mono text) */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              {xTickFracs.map((frac) => (
                <span
                  key={`x-${frac}`}
                  data-axis-tick="x"
                  style={{
                    fontSize: '12px',
                    lineHeight: 1.1,
                    fontFamily: monoFamily,
                    color: 'var(--muted-foreground, #71717a)',
                  }}
                >
                  {formatRelSec(windowSec * (1 - frac))}
                </span>
              ))}
            </div>
          </div>
        </div>
      )
    }

    case 'alarm_banner': {
      const codeKey = String(rawValue)
      const mapped = widget.alarmCodeLabels?.[codeKey]
      const hasAlarm = Boolean(externalAlarmMessage) || rawValue !== 0
      const text =
        externalAlarmMessage ??
        mapped ??
        (rawValue !== 0 ? `活动报警码 #${rawValue}` : `${widget.label}：运行正常，无活动报警`)

      return (
        <div
          style={{
            ...baseBox,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '0 10px',
            borderRadius: 'var(--radius-sm, 6px)',
            border: `1px solid ${hasAlarm ? 'var(--signal-err-border, #f87171)' : 'var(--border, #e4e4e7)'}`,
            background: hasAlarm
              ? 'var(--signal-err-bg, #fee2e2)'
              : 'var(--muted, #f4f4f5)',
            color: hasAlarm
              ? 'var(--signal-err-text, #991b1b)'
              : 'var(--muted-foreground, #71717a)',
            fontSize: '12px',
            fontWeight: hasAlarm ? 700 : 500,
          }}
        >
          <span
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              flexShrink: 0,
              background: hasAlarm ? 'var(--signal-err, #dc2626)' : 'var(--signal-ok, #15803d)',
            }}
          />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {text}
          </span>
        </div>
      )
    }

    case 'screen_switch_button': {
      return (
        <HmiButton
          disabled={!interactive}
          title={widget.label}
          onClick={() => {
            if (interactive && widget.targetScreenId) {
              onSwitchScreen(widget.targetScreenId)
            }
          }}
          style={{
            ...baseBox,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 6px',
            borderRadius: 'var(--radius-sm, 6px)',
            border: '1px solid var(--primary, #007296)',
            background: 'color-mix(in oklch, var(--primary, #007296) 10%, var(--card, #ffffff))',
            color: 'var(--primary, #007296)',
            fontSize: '12px',
            lineHeight: 1.15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            opacity: 1,
            cursor: interactive ? 'pointer' : 'grab',
          }}
        >
          {widget.label}
        </HmiButton>
      )
    }
  }
}
