import type { DevicePediaEntry } from '@plc-sim/training-packs'

interface DeviceSymbolSvgProps {
  readonly entry: DevicePediaEntry
  readonly actionActive: boolean
}

/**
 * Interactive GB/T 4728 electrical schematic symbol viewer for the 3D Device Pedia.
 * Reflects `[模拟动作]` live state (e.g. coil energized, NO contact closed, NC contact opened,
 * breaker closed/tripped, motor rotor rotating) using calibrated light/dark CSS tokens.
 */
export function DeviceSymbolSvg({ entry, actionActive }: DeviceSymbolSvgProps) {
  const strokeActive = actionActive ? 'var(--accent)' : 'var(--bp-ink)'
  const coilFill = actionActive ? 'var(--accent-soft)' : 'var(--bp-node)'

  const renderSymbolBody = () => {
    switch (entry.id) {
      case 'mcb-3p':
        return (
          <>
            <line x1="50" y1="16" x2="50" y2="42" stroke="var(--bp-ink)" strokeWidth="2" />
            <line x1="110" y1="16" x2="110" y2="42" stroke="var(--bp-ink)" strokeWidth="2" />
            <line x1="170" y1="16" x2="170" y2="42" stroke="var(--bp-ink)" strokeWidth="2" />
            {[50, 110, 170].map((x) => (
              <g key={x}>
                <line
                  x1={x}
                  y1="42"
                  x2={actionActive ? x : x - 14}
                  y2="74"
                  stroke={strokeActive}
                  strokeWidth="2.2"
                />
                <path
                  d={`M ${x - 5} 37 L ${x + 5} 47 M ${x + 5} 37 L ${x - 5} 47`}
                  stroke="var(--bp-ink)"
                  strokeWidth="1.5"
                />
                <line x1={x} y1="74" x2={x} y2="104" stroke="var(--bp-ink)" strokeWidth="2" />
              </g>
            ))}
            <line
              x1="44"
              y1="58"
              x2="174"
              y2="58"
              stroke="var(--bp-accent)"
              strokeDasharray="4 3"
              strokeWidth="1.5"
            />
            <text x="16" y="34" className="bp-code-sm">
              L1/L2/L3
            </text>
            <text x="16" y="98" className="bp-code-sm">
              T1/T2/T3
            </text>
            <text x="192" y="62" className="bp-code">
              QF
            </text>
          </>
        )

      case 'contactor-ac':
      case 'relay-ka':
      case 'timer-kt':
        return (
          <>
            {/* Coil A1-A2 */}
            <line x1="42" y1="18" x2="42" y2="42" stroke={strokeActive} strokeWidth="2" />
            <rect
              x="26"
              y="42"
              width="32"
              height="36"
              fill={coilFill}
              stroke={strokeActive}
              strokeWidth="2"
            />
            {entry.id === 'timer-kt' && (
              <path d="M 26 42 L 42 52 L 26 62" fill="none" stroke={strokeActive} strokeWidth="1.6" />
            )}
            <line x1="42" y1="78" x2="42" y2="102" stroke={strokeActive} strokeWidth="2" />
            <text x="48" y="32" className="bp-code-sm">
              A1
            </text>
            <text x="48" y="96" className="bp-code-sm">
              A2
            </text>
            <text x="33" y="64" className="bp-code">
              {entry.gbSymbol}
            </text>

            {/* NO contact 13-14 */}
            <line x1="120" y1="18" x2="120" y2="46" stroke="var(--bp-ink)" strokeWidth="2" />
            <line
              x1="120"
              y1="74"
              x2={actionActive ? 120 : 107}
              y2="46"
              stroke={strokeActive}
              strokeWidth="2.2"
            />
            <line x1="120" y1="74" x2="120" y2="102" stroke="var(--bp-ink)" strokeWidth="2" />
            <text x="126" y="34" className="bp-code-sm">
              13 (NO)
            </text>
            <text x="126" y="96" className="bp-code-sm">
              14
            </text>

            {/* NC contact 21-22 */}
            <line x1="186" y1="18" x2="186" y2="46" stroke="var(--bp-ink)" strokeWidth="2" />
            <line x1="186" y1="46" x2="178" y2="46" stroke="var(--bp-ink)" strokeWidth="2" />
            <line
              x1="186"
              y1="74"
              x2={actionActive ? 171 : 181}
              y2="46"
              stroke={actionActive ? 'var(--signal-warn)' : 'var(--bp-ink)'}
              strokeWidth="2.2"
            />
            <line x1="186" y1="74" x2="186" y2="102" stroke="var(--bp-ink)" strokeWidth="2" />
            <text x="192" y="34" className="bp-code-sm">
              21 (NC)
            </text>
            <text x="192" y="96" className="bp-code-sm">
              22
            </text>

            <line
              x1="58"
              y1="60"
              x2="184"
              y2="60"
              stroke="var(--bp-divider)"
              strokeDasharray="3 3"
              strokeWidth="1.2"
            />
          </>
        )

      case 'thermal-relay-fr':
        return (
          <>
            {/* Heater element */}
            <line x1="48" y1="16" x2="48" y2="38" stroke="var(--bp-ink)" strokeWidth="2" />
            <polyline
              points="48,38 58,38 58,54 38,54 38,70 48,70"
              fill="none"
              stroke={actionActive ? 'var(--signal-warn)' : 'var(--bp-ink)'}
              strokeWidth="2.2"
            />
            <line x1="48" y1="70" x2="48" y2="104" stroke="var(--bp-ink)" strokeWidth="2" />
            <text x="16" y="60" className="bp-code">
              FR
            </text>

            {/* 95-96 NC trip contact */}
            <line x1="150" y1="18" x2="150" y2="46" stroke="var(--bp-ink)" strokeWidth="2" />
            <line x1="150" y1="46" x2="142" y2="46" stroke="var(--bp-ink)" strokeWidth="2" />
            <line
              x1="150"
              y1="74"
              x2={actionActive ? 134 : 145}
              y2="46"
              stroke={actionActive ? 'var(--signal-err)' : 'var(--bp-ink)'}
              strokeWidth="2.2"
            />
            <line x1="150" y1="74" x2="150" y2="102" stroke="var(--bp-ink)" strokeWidth="2" />
            <text x="158" y="34" className="bp-code-sm">
              95 (NC)
            </text>
            <text x="158" y="96" className="bp-code-sm">
              96
            </text>
          </>
        )

      case 'motor-3ph':
        return (
          <>
            <line x1="80" y1="12" x2="96" y2="34" stroke="var(--bp-ink)" strokeWidth="2" />
            <line x1="115" y1="12" x2="115" y2="30" stroke="var(--bp-ink)" strokeWidth="2" />
            <line x1="150" y1="12" x2="134" y2="34" stroke="var(--bp-ink)" strokeWidth="2" />
            <circle
              cx="115"
              cy="64"
              r="32"
              fill={coilFill}
              stroke={strokeActive}
              strokeWidth="2.4"
            />
            <text x="106" y="62" className="bp-code">
              M
            </text>
            <text x="100" y="79" className="bp-code-sm">
              3 ~
            </text>
            <text x="64" y="22" className="bp-code-sm">
              U1
            </text>
            <text x="119" y="22" className="bp-code-sm">
              V1
            </text>
            <text x="153" y="22" className="bp-code-sm">
              W1
            </text>
            <text x="160" y="68" className="bp-code-sm">
              {actionActive ? '1440 rpm' : '0 rpm'}
            </text>
          </>
        )

      case 'push-button-sb':
        return (
          <>
            <line x1="76" y1="18" x2="76" y2="46" stroke="var(--bp-ink)" strokeWidth="2" />
            <line x1="76" y1="46" x2="68" y2="46" stroke="var(--bp-ink)" strokeWidth="2" />
            <line
              x1="76"
              y1="74"
              x2={actionActive ? 62 : 71}
              y2="46"
              stroke={actionActive ? 'var(--signal-warn)' : 'var(--bp-ink)'}
              strokeWidth="2.2"
            />
            <line x1="76" y1="74" x2="76" y2="102" stroke="var(--bp-ink)" strokeWidth="2" />
            <text x="82" y="34" className="bp-code-sm">
              1-2 NC
            </text>

            <line x1="154" y1="18" x2="154" y2="46" stroke="var(--bp-ink)" strokeWidth="2" />
            <line
              x1="154"
              y1="74"
              x2={actionActive ? 154 : 140}
              y2="46"
              stroke={strokeActive}
              strokeWidth="2.2"
            />
            <line x1="154" y1="74" x2="154" y2="102" stroke="var(--bp-ink)" strokeWidth="2" />
            <text x="160" y="34" className="bp-code-sm">
              3-4 NO
            </text>

            <line
              x1="28"
              y1="60"
              x2="150"
              y2="60"
              stroke="var(--bp-accent)"
              strokeDasharray="3 3"
              strokeWidth="1.5"
            />
            <path d="M 28 50 L 20 50 L 20 70 L 28 70" fill="none" stroke={strokeActive} strokeWidth="2" />
          </>
        )

      case 'fuse-rt18':
        return (
          <>
            <line x1="34" y1="60" x2="196" y2="60" stroke={strokeActive} strokeWidth="2" />
            <rect
              x="82"
              y="46"
              width="66"
              height="28"
              fill={coilFill}
              stroke={strokeActive}
              strokeWidth="2.2"
            />
            <text x="104" y="38" className="bp-code">
              FU
            </text>
            <text x="40" y="52" className="bp-code-sm">
              L1
            </text>
            <text x="176" y="52" className="bp-code-sm">
              T1
            </text>
          </>
        )

      case 'vfd-general':
        return (
          <>
            <rect
              x="66"
              y="22"
              width="98"
              height="76"
              fill={coilFill}
              stroke={strokeActive}
              strokeWidth="2.2"
            />
            <line x1="66" y1="98" x2="164" y2="22" stroke="var(--bp-divider)" strokeWidth="1.5" />
            <text x="80" y="48" className="bp-code-sm">
              AC 3~
            </text>
            <text x="118" y="84" className="bp-code-sm">
              f_out
            </text>
            <text x="20" y="44" className="bp-code-sm">
              R/S/T
            </text>
            <text x="170" y="44" className="bp-code-sm">
              U/V/W
            </text>
            <text x="170" y="84" className="bp-code-sm">
              {actionActive ? '50.0 Hz' : 'STBY'}
            </text>
          </>
        )

      default:
        return (
          <>
            <rect
              x="64"
              y="26"
              width="102"
              height="68"
              fill={coilFill}
              stroke={strokeActive}
              strokeWidth="2.2"
            />
            <line x1="26" y1="60" x2="64" y2="60" stroke="var(--bp-ink)" strokeWidth="2" />
            <line x1="166" y1="60" x2="204" y2="60" stroke="var(--bp-ink)" strokeWidth="2" />
            <text x="115" y="64" textAnchor="middle" className="bp-code">
              {entry.gbSymbol}
            </text>
          </>
        )
    }
  }

  return (
    <svg
      className="pedia-symbol-svg"
      viewBox="0 0 230 120"
      role="img"
      aria-label={`${entry.name} GB/T 4728 电气图形符号`}
    >
      <rect width="230" height="120" fill="var(--bp-bg)" />
      {renderSymbolBody()}
    </svg>
  )
}
