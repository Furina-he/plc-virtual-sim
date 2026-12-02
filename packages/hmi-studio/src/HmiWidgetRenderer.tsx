import type { CSSProperties } from 'react'
import { useState } from 'react'
import type { HmiWidgetConfig } from '@plc-sim/core'

export interface HmiWidgetRendererProps {
  readonly widget: HmiWidgetConfig
  readonly mode: 'design' | 'runtime'
  readonly rawValue: number
  readonly trendSamples?: readonly number[]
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
  trendSamples = [],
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
  const interactive = mode === 'runtime'

  const baseBox: CSSProperties = {
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    fontFamily: "var(--font-ui, 'Arimo', 'Microsoft YaHei UI', sans-serif)",
    userSelect: 'none',
  }

  switch (widget.kind) {
    case 'group_frame': {
      return (
        <div
          style={{
            ...baseBox,
            border: '1px solid var(--border-strong, #b4c3cf)',
            borderRadius: '3px',
            background: 'color-mix(in srgb, var(--bg-subtle, #f3f6f9) 65%, transparent)',
            padding: '4px 8px',
          }}
        >
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--text-secondary, #485b6d)',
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
            color: 'var(--text-primary, #14202b)',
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
        ? (widget.activeColor ?? 'var(--accent, #00798c)')
        : 'var(--bg-surface, #ffffff)'
      return (
        <button
          type="button"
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
          style={{
            ...baseBox,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '3px',
            border: `1px solid ${active ? bg : 'var(--border-strong, #b4c3cf)'}`,
            background: bg,
            color: active ? '#ffffff' : 'var(--text-primary, #14202b)',
            fontSize: '12px',
            fontWeight: 600,
            cursor: interactive ? 'pointer' : 'move',
          }}
        >
          {widget.label}
        </button>
      )
    }

    case 'toggle_switch': {
      const isOn = rawValue !== 0
      const onColor = widget.activeColor ?? 'var(--accent, #00798c)'
      return (
        <button
          type="button"
          disabled={!interactive}
          aria-pressed={isOn}
          onClick={() => {
            if (!interactive) return
            onWriteRegister(widget.hmiRegisterIndex, isOn ? 0 : 1)
          }}
          style={{
            ...baseBox,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '6px',
            padding: '0 10px',
            borderRadius: '3px',
            border: `1px solid ${isOn ? onColor : 'var(--border-strong, #b4c3cf)'}`,
            background: isOn ? onColor : 'var(--bg-surface, #ffffff)',
            color: isOn ? '#ffffff' : 'var(--text-primary, #14202b)',
            fontSize: '12px',
            fontWeight: 600,
            cursor: interactive ? 'pointer' : 'move',
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {widget.label}
          </span>
          <span
            style={{
              fontFamily: "var(--font-mono, 'Hack', monospace)",
              fontSize: '11px',
              padding: '1px 5px',
              borderRadius: '2px',
              background: isOn ? 'rgba(255,255,255,0.22)' : 'var(--bg-subtle, #f3f6f9)',
              color: isOn ? '#ffffff' : 'var(--text-muted, #607486)',
            }}
          >
            {isOn ? 'ON' : 'OFF'}
          </span>
        </button>
      )
    }

    case 'multi_state_lamp': {
      const states = widget.lampStates ?? [
        { value: 0, label: '灭 / 待机', color: '#607486' },
        { value: 1, label: '运行', color: '#15803d' },
      ]
      const matched = states.find((s) => s.value === rawValue) ?? states[0]!
      return (
        <div
          style={{
            ...baseBox,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '0 10px',
            borderRadius: '3px',
            border: '1px solid var(--border-strong, #b4c3cf)',
            background: 'var(--bg-surface, #ffffff)',
          }}
        >
          <span
            style={{
              width: '12px',
              height: '12px',
              borderRadius: '50%',
              flexShrink: 0,
              background: matched.color,
              border: '1px solid rgba(20, 32, 43, 0.25)',
            }}
          />
          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted, #607486)' }}>
              {widget.label}
            </span>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 700,
                color: 'var(--text-primary, #14202b)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {matched.label}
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
            padding: '5px 8px',
            borderRadius: '2px',
            background: 'var(--meter-lcd-bg, #0f2933)',
            border: '1px solid var(--meter-lcd-border, #1e4250)',
            color: 'var(--meter-lcd-fg, #a7f3d0)',
          }}
        >
          <span style={{ fontSize: '11px', color: 'var(--meter-lcd-muted, #84d6c4)' }}>
            {widget.label}
          </span>
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'flex-end',
              gap: '4px',
              fontFamily: "var(--font-mono, 'Hack', monospace)",
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span style={{ fontSize: '18px', fontWeight: 700 }}>
              {formatScaledValue(rawValue, scale)}
            </span>
            {unit && <span style={{ fontSize: '11px' }}>{unit}</span>}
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
            padding: '4px 7px',
            borderRadius: '3px',
            background: 'var(--bg-surface, #ffffff)',
            border: `1px solid ${inputError ? 'var(--signal-err, #dc2626)' : 'var(--border-strong, #b4c3cf)'}`,
          }}
        >
          <span style={{ fontSize: '11px', color: 'var(--text-secondary, #485b6d)' }}>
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
                height: '22px',
                border: '1px solid var(--border, #d5dfe7)',
                borderRadius: '2px',
                padding: '0 4px',
                fontFamily: "var(--font-mono, 'Hack', monospace)",
                fontSize: '12px',
                background: 'var(--bg-subtle, #f3f6f9)',
                color: 'var(--text-primary, #14202b)',
              }}
            />
            {unit && (
              <span
                style={{
                  fontSize: '11px',
                  fontFamily: "var(--font-mono, 'Hack', monospace)",
                  color: 'var(--text-muted, #607486)',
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
            borderRadius: '3px',
            background: 'var(--bg-surface, #ffffff)',
            border: '1px solid var(--border-strong, #b4c3cf)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
            <span style={{ color: 'var(--text-secondary, #485b6d)' }}>{widget.label}</span>
            <span
              style={{
                fontFamily: "var(--font-mono, 'Hack', monospace)",
                fontWeight: 700,
                color: 'var(--accent-fg, #005f6e)',
              }}
            >
              {formatScaledValue(rawValue, scale)} {unit}
            </span>
          </div>
          <input
            type="range"
            disabled={!interactive}
            min={minRaw}
            max={maxRaw}
            step={widget.step ?? 1}
            value={Math.max(minRaw, Math.min(maxRaw, rawValue))}
            aria-label={widget.label}
            onChange={(e) => interactive && onWriteRegister(widget.hmiRegisterIndex, Number(e.target.value))}
            style={{ width: '100%', accentColor: 'var(--accent, #00798c)', cursor: interactive ? 'pointer' : 'move' }}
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
            borderRadius: '3px',
            background: 'var(--bg-surface, #ffffff)',
            border: '1px solid var(--border-strong, #b4c3cf)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
            <span style={{ color: 'var(--text-secondary, #485b6d)' }}>{widget.label}</span>
            <span style={{ fontFamily: "var(--font-mono, 'Hack', monospace)", fontWeight: 700 }}>
              #{rawValue}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '3px', flexWrap: 'wrap' }}>
            {options.map((opt) => {
              const selected = opt.value === rawValue
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={!interactive}
                  aria-pressed={selected}
                  onClick={() => interactive && onWriteRegister(widget.hmiRegisterIndex, opt.value)}
                  style={{
                    flex: '1 1 0',
                    minWidth: '34px',
                    height: '24px',
                    borderRadius: '2px',
                    border: `1px solid ${selected ? 'var(--accent, #00798c)' : 'var(--border, #d5dfe7)'}`,
                    background: selected ? 'var(--accent, #00798c)' : 'var(--bg-subtle, #f3f6f9)',
                    color: selected ? '#ffffff' : 'var(--text-primary, #14202b)',
                    fontSize: '11px',
                    fontWeight: selected ? 700 : 500,
                    cursor: interactive ? 'pointer' : 'move',
                  }}
                >
                  {opt.label}
                </button>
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
            borderRadius: '3px',
            background: 'var(--bg-surface, #ffffff)',
            border: '1px solid var(--border-strong, #b4c3cf)',
          }}
        >
          <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary, #485b6d)' }}>
            {widget.label}
          </span>
          <svg viewBox="0 0 120 100" style={{ width: '100%', height: '82%' }}>
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill="var(--bg-subtle, #f3f6f9)"
              stroke="var(--border-strong, #b4c3cf)"
              strokeWidth="2"
            />
            <path
              d="M 27 83 A 42 42 0 1 1 93 83"
              fill="none"
              stroke="var(--border, #d5dfe7)"
              strokeWidth="5"
              strokeLinecap="round"
            />
            <line
              x1={cx}
              y1={cy}
              x2={nx}
              y2={ny}
              stroke="var(--accent, #00798c)"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <circle cx={cx} cy={cy} r="4" fill="var(--text-primary, #14202b)" />
            <text
              x={cx}
              y={94}
              textAnchor="middle"
              fontSize="12"
              fontWeight="700"
              fontFamily="Hack, Consolas, monospace"
              fill="var(--text-primary, #14202b)"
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
            borderRadius: '3px',
            background: 'var(--bg-surface, #ffffff)',
            border: '1px solid var(--border-strong, #b4c3cf)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
            <span style={{ color: 'var(--text-secondary, #485b6d)' }}>{widget.label}</span>
            <span style={{ fontFamily: "var(--font-mono, 'Hack', monospace)", fontWeight: 700 }}>
              {formatScaledValue(rawValue, scale)}
              {unit ? ` ${unit}` : '%'}
            </span>
          </div>
          <div
            style={{
              flex: 1,
              position: 'relative',
              background: 'var(--bg-subtle, #f3f6f9)',
              border: '1px solid var(--border, #d5dfe7)',
              borderRadius: '2px',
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
                      background: 'var(--accent, #00798c)',
                    }
                  : {
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: 0,
                      height: `${pct}%`,
                      background: 'var(--accent, #00798c)',
                    }
              }
            />
          </div>
        </div>
      )
    }

    case 'pipe_flow': {
      const flowing = rawValue > 0
      return (
        <div
          style={{
            ...baseBox,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '0 10px',
            borderRadius: '3px',
            background: 'var(--bg-surface, #ffffff)',
            border: `1px solid ${flowing ? 'var(--accent, #00798c)' : 'var(--border-strong, #b4c3cf)'}`,
          }}
        >
          <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary, #485b6d)' }}>
            {widget.label}
          </span>
          <svg viewBox="0 0 120 18" style={{ flex: 1, maxWidth: '140px', height: '16px' }}>
            <rect
              x="0"
              y="3"
              width="120"
              height="12"
              rx="2"
              fill={flowing ? 'var(--accent-soft, #e3f3f6)' : 'var(--bg-subtle, #f3f6f9)'}
              stroke={flowing ? 'var(--accent, #00798c)' : 'var(--border-strong, #b4c3cf)'}
              strokeWidth="1.2"
            />
            {[16, 44, 72, 100].map((x) => (
              <path
                key={x}
                d={`M ${x} 6 L ${x + 7} 9 L ${x} 12`}
                fill="none"
                stroke={flowing ? 'var(--accent, #00798c)' : 'var(--text-muted, #607486)'}
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </svg>
          <span
            style={{
              fontFamily: "var(--font-mono, 'Hack', monospace)",
              fontSize: '11px',
              color: flowing ? 'var(--accent-fg, #005f6e)' : 'var(--text-muted, #607486)',
            }}
          >
            {flowing ? '运行流' : '静止'}
          </span>
        </div>
      )
    }

    case 'trend_chart': {
      const span = Math.max(1e-6, maxRaw - minRaw)
      const pts = trendSamples.length > 0 ? trendSamples : [rawValue]
      const count = Math.max(2, pts.length)
      const polylinePoints = pts
        .map((val, idx) => {
          const x = (idx / (count - 1)) * 280 + 10
          const norm = Math.max(0, Math.min(1, (val - minRaw) / span))
          const y = 92 - norm * 78
          return `${x.toFixed(1)},${y.toFixed(1)}`
        })
        .join(' ')

      return (
        <div
          style={{
            ...baseBox,
            display: 'flex',
            flexDirection: 'column',
            padding: '5px 8px',
            borderRadius: '3px',
            background: 'var(--bp-bg, #ffffff)',
            border: '1px solid var(--border-strong, #b4c3cf)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
            <span style={{ fontWeight: 600, color: 'var(--text-secondary, #485b6d)' }}>
              {widget.label}
            </span>
            <span
              style={{
                fontFamily: "var(--font-mono, 'Hack', monospace)",
                fontWeight: 700,
                color: 'var(--accent-fg, #005f6e)',
              }}
            >
              {formatScaledValue(rawValue, scale)} {unit}
            </span>
          </div>
          <svg viewBox="0 0 300 104" style={{ flex: 1, width: '100%' }}>
            {[14, 40, 66, 92].map((y) => (
              <line
                key={y}
                x1="10"
                y1={y}
                x2="290"
                y2={y}
                stroke="var(--bp-grid, #e5edf3)"
                strokeWidth="1"
              />
            ))}
            <rect
              x="10"
              y="14"
              width="280"
              height="78"
              fill="none"
              stroke="var(--border, #d5dfe7)"
              strokeWidth="1"
            />
            <polyline
              fill="none"
              stroke="var(--accent, #00798c)"
              strokeWidth="2"
              strokeLinejoin="round"
              points={polylinePoints}
            />
          </svg>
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
            borderRadius: '3px',
            border: `1px solid ${hasAlarm ? 'var(--signal-err-border, #f87171)' : 'var(--border, #d5dfe7)'}`,
            background: hasAlarm
              ? 'var(--signal-err-bg, #fee2e2)'
              : 'var(--bg-subtle, #f3f6f9)',
            color: hasAlarm
              ? 'var(--signal-err-text, #991b1b)'
              : 'var(--text-secondary, #485b6d)',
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
        <button
          type="button"
          disabled={!interactive}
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
            borderRadius: '3px',
            border: '1px solid var(--accent, #00798c)',
            background: 'var(--accent-soft, #e3f3f6)',
            color: 'var(--accent-fg, #005f6e)',
            fontSize: '12px',
            fontWeight: 600,
            cursor: interactive ? 'pointer' : 'move',
          }}
        >
          {widget.label}
        </button>
      )
    }
  }
}
