import type { DevicePediaEntry } from '@plc-sim/training-packs'
import {
  SymbolCoil,
  SymbolContactorMain3P,
  SymbolControlContact,
  SymbolFuse1P,
  SymbolIndicatorLamp,
  SymbolMcb3P,
  SymbolMotor3P,
  SymbolThermalHeater3P,
  SymbolTransformer,
  SymbolVfd,
} from '../schematics/gb-symbols'

interface DeviceSymbolSvgProps {
  readonly entry: DevicePediaEntry
  readonly actionActive: boolean
}

/**
 * Interactive GB/T 4728 electrical schematic symbol viewer for the 3D Device Pedia.
 * Reuses the shared GB/T 4728 SVG symbol primitives from `src/schematics/gb-symbols.tsx`
 * so the 3D Device Pedia and Workbench Schematic stay 100% consistent in visual grammar.
 */
export function DeviceSymbolSvg({ entry, actionActive }: DeviceSymbolSvgProps) {
  const strokeActive = actionActive ? 'var(--bp-live)' : 'var(--bp-ink)'
  const coilFill = actionActive ? 'var(--bp-coil)' : 'var(--bp-node)'
  const liveCtx = {
    energized: actionActive,
    closed: actionActive,
    active: actionActive,
    showCurrentFlow: actionActive,
  }

  const renderSymbolBody = () => {
    switch (entry.id) {
      case 'mcb-3p':
        return (
          <g transform="translate(0, 2)">
            <SymbolMcb3P x={115} y={58} designator="QF" poleSpacing={28} ctx={liveCtx} />
            <text x="166" y="34" className="bp-code-sm">L1/L2/L3</text>
            <text x="166" y="92" className="bp-code-sm">T1/T2/T3</text>
          </g>
        )

      case 'contactor-ac':
        return (
          <g data-symbol-kind="contactor-ac-full">
            <SymbolCoil x={28} y={58} designator="KM" ctx={liveCtx} />
            <text x="38" y="42" className="bp-code-sm">A1</text>
            <text x="38" y="80" className="bp-code-sm">A2</text>

            <SymbolContactorMain3P
              x={104}
              y={58}
              designator=""
              poleSpacing={14}
              ctx={liveCtx}
            />
            <text x="90" y="30" textAnchor="middle" className="bp-code-sm">1</text>
            <text x="104" y="30" textAnchor="middle" className="bp-code-sm">3</text>
            <text x="118" y="30" textAnchor="middle" className="bp-code-sm">5</text>
            <text x="90" y="92" textAnchor="middle" className="bp-code-sm">2</text>
            <text x="104" y="92" textAnchor="middle" className="bp-code-sm">4</text>
            <text x="118" y="92" textAnchor="middle" className="bp-code-sm">6</text>
            <text x="104" y="108" textAnchor="middle" className="bp-code-sm">主触头</text>

            <SymbolControlContact
              x={160}
              y={58}
              designator="NO"
              contactType="NO"
              variant="aux"
              labelSide="right"
              ctx={liveCtx}
            />
            <text x="163" y="36" className="bp-code-sm">13</text>
            <text x="163" y="88" className="bp-code-sm">14</text>

            <SymbolControlContact
              x={204}
              y={58}
              designator="NC"
              contactType="NC"
              variant="aux"
              labelSide="right"
              ctx={liveCtx}
            />
            <text x="207" y="36" className="bp-code-sm">21</text>
            <text x="207" y="88" className="bp-code-sm">22</text>

            <line
              x1="44"
              y1="58"
              x2="198"
              y2="58"
              stroke="var(--bp-divider)"
              strokeDasharray="3 3"
              strokeWidth="1.1"
            />
          </g>
        )

      case 'relay-ka':
      case 'timer-kt':
        return (
          <g>
            <SymbolCoil
              x={48}
              y={58}
              designator={entry.gbSymbol}
              isTimer={entry.id === 'timer-kt'}
              ctx={liveCtx}
            />
            <text x="58" y="42" className="bp-code-sm">A1</text>
            <text x="58" y="80" className="bp-code-sm">A2</text>

            <SymbolControlContact
              x={124}
              y={58}
              designator="NO"
              contactType="NO"
              variant={entry.id === 'timer-kt' ? 'timer_on_no' : 'aux'}
              labelSide="right"
              ctx={liveCtx}
            />
            <text x="128" y="36" className="bp-code-sm">13</text>
            <text x="128" y="88" className="bp-code-sm">14</text>

            <SymbolControlContact
              x={186}
              y={58}
              designator="NC"
              contactType="NC"
              variant={entry.id === 'timer-kt' ? 'timer_on_nc' : 'aux'}
              labelSide="right"
              ctx={liveCtx}
            />
            <text x="190" y="36" className="bp-code-sm">21</text>
            <text x="190" y="88" className="bp-code-sm">22</text>

            <line
              x1="64"
              y1="58"
              x2="180"
              y2="58"
              stroke="var(--bp-divider)"
              strokeDasharray="3 3"
              strokeWidth="1.1"
            />
          </g>
        )

      case 'thermal-relay-fr':
        return (
          <g>
            <SymbolThermalHeater3P
              x={68}
              y={58}
              designator="FR"
              poleSpacing={16}
              ctx={{ tripped: actionActive, showCurrentFlow: actionActive }}
            />
            <SymbolControlContact
              x={168}
              y={58}
              designator="95-96"
              contactType="NC"
              variant="thermal"
              labelSide="right"
              ctx={{ tripped: actionActive, active: actionActive }}
            />
          </g>
        )

      case 'motor-3ph':
        return (
          <g>
            <SymbolMotor3P
              x={115}
              y={54}
              designator="M"
              poleSpacing={22}
              ctx={{ rpm: actionActive ? 1440 : 0, active: actionActive, showCurrentFlow: actionActive }}
            />
            <text x="64" y="24" className="bp-code-sm">U1</text>
            <text x="119" y="24" className="bp-code-sm">V1</text>
            <text x="148" y="24" className="bp-code-sm">W1</text>
          </g>
        )

      case 'push-button-sb':
        return (
          <g>
            <SymbolControlContact
              x={76}
              y={58}
              designator="1-2 NC"
              contactType="NC"
              variant="push"
              labelSide="right"
              ctx={liveCtx}
            />
            <SymbolControlContact
              x={162}
              y={58}
              designator="3-4 NO"
              contactType="NO"
              variant="push"
              labelSide="right"
              ctx={liveCtx}
            />
          </g>
        )

      case 'fuse-rt18':
        return (
          <g transform="scale(1.4) translate(-34, -18)">
            <SymbolFuse1P x={116} y={60} designator="FU" orientation="horizontal" ctx={liveCtx} />
          </g>
        )

      case 'vfd-general':
        return (
          <g>
            <SymbolVfd
              x={115}
              y={60}
              designator="UF1"
              ctx={{ freqHz: actionActive ? 50.0 : 0, active: actionActive, showCurrentFlow: actionActive }}
            />
          </g>
        )

      case 'selector-switch-sa':
      case 'limit-switch-sq':
        return (
          <>
            <line x1="56" y1="60" x2="94" y2="60" stroke="var(--bp-ink)" strokeWidth="2" />
            <line
              x1="94"
              y1="60"
              x2={actionActive ? 142 : 136}
              y2={actionActive ? 60 : 40}
              stroke={strokeActive}
              strokeWidth="2.4"
            />
            <line x1="142" y1="60" x2="180" y2="60" stroke="var(--bp-ink)" strokeWidth="2" />
            {entry.id === 'limit-switch-sq' ? (
              <circle cx="115" cy={actionActive ? 45 : 32} r="7" fill={coilFill} stroke={strokeActive} strokeWidth="2" />
            ) : (
              <path d="M 105 32 L 125 32 M 115 32 L 115 50" stroke={strokeActive} strokeWidth="2" />
            )}
            <text x="115" y="92" textAnchor="middle" className="bp-code">
              {entry.gbSymbol}
            </text>
          </>
        )

      case 'indicator-lamp':
      case 'alarm-seg7-beacon':
        return (
          <g transform="scale(1.3) translate(-28, -14)">
            <SymbolIndicatorLamp x={115} y={56} designator={entry.gbSymbol} ctx={liveCtx} />
          </g>
        )

      case 'transformer-tc':
      case 'psu-24v':
        return (
          <g transform="scale(1.25) translate(-22, -12)">
            <SymbolTransformer x={115} y={58} designator={entry.gbSymbol} ctx={liveCtx} />
            <text x="150" y="60" className="bp-code-sm">
              {entry.id === 'psu-24v' ? '24 V DC' : 'SEC'}
            </text>
          </g>
        )

      case 'terminal-block-xt':
        return (
          <>
            {[55, 95, 135, 175].map((x, idx) => (
              <g key={x}>
                <line x1={x} y1="20" x2={x} y2="52" stroke="var(--bp-ink)" strokeWidth="2" />
                <circle cx={x} cy="60" r="8" fill={coilFill} stroke={strokeActive} strokeWidth="2.2" />
                <line x1={x} y1="68" x2={x} y2="100" stroke="var(--bp-ink)" strokeWidth="2" />
                <text x={x} y="16" textAnchor="middle" className="bp-code-sm">
                  {idx + 1}
                </text>
              </g>
            ))}
            <text x="115" y="114" textAnchor="middle" className="bp-code-sm">
              XT
            </text>
          </>
        )

      case 'motor-brake':
      case 'motor-dc':
      case 'motor-stepper':
        return (
          <>
            <line x1="78" y1="14" x2="96" y2="36" stroke="var(--bp-ink)" strokeWidth="2" />
            <line x1="152" y1="14" x2="134" y2="36" stroke="var(--bp-ink)" strokeWidth="2" />
            <circle cx="115" cy="64" r="30" fill={coilFill} stroke={strokeActive} strokeWidth="2.4" />
            <text x="115" y="61" textAnchor="middle" className="bp-code">
              {entry.gbSymbol}
            </text>
            <text x="115" y="79" textAnchor="middle" className="bp-code-sm">
              {entry.id === 'motor-dc' ? 'DC =' : entry.id === 'motor-stepper' ? 'STEP' : '3~+YB'}
            </text>
          </>
        )

      case 'cylinder-double':
      case 'valve-5-2':
      case 'valve-water':
        return (
          <>
            <rect x="64" y="34" width="102" height="44" fill={coilFill} stroke={strokeActive} strokeWidth="2.2" />
            {entry.id === 'cylinder-double' ? (
              <>
                <line x1={actionActive ? 132 : 96} y1="34" x2={actionActive ? 132 : 96} y2="78" stroke={strokeActive} strokeWidth="2.4" />
                <line x1={actionActive ? 132 : 96} y1="56" x2={actionActive ? 204 : 182} y2="56" stroke={strokeActive} strokeWidth="3" />
              </>
            ) : (
              <>
                <line x1="115" y1="34" x2="115" y2="78" stroke="var(--bp-ink)" strokeWidth="1.6" />
                <path d="M 80 68 L 98 44 M 132 44 L 150 68" stroke={strokeActive} strokeWidth="2" />
              </>
            )}
            <text x="115" y="102" textAnchor="middle" className="bp-code">
              {entry.gbSymbol} ({actionActive ? '动作' : '待机'})
            </text>
          </>
        )

      default:
        return (
          <>
            <rect
              x="60"
              y="24"
              width="110"
              height="68"
              rx={entry.family === 'sensors' ? 14 : 2}
              fill={coilFill}
              stroke={strokeActive}
              strokeWidth="2.2"
            />
            <line x1="22" y1="58" x2="60" y2="58" stroke="var(--bp-ink)" strokeWidth="2" />
            <line x1="170" y1="58" x2="208" y2="58" stroke="var(--bp-ink)" strokeWidth="2" />
            <text x="115" y="56" textAnchor="middle" className="bp-code">
              {entry.gbSymbol}
            </text>
            <text x="115" y="75" textAnchor="middle" className="bp-code-sm">
              {entry.family === 'sensors'
                ? actionActive
                  ? '检测触发'
                  : '待检测'
                : entry.family === 'instruments'
                  ? actionActive
                    ? '运行读数'
                    : '就绪'
                  : entry.typicalModel.split(' ')[0]}
            </text>
          </>
        )
    }
  }

  return (
    <svg
      className="block h-auto w-full"
      viewBox="0 0 230 120"
      role="img"
      aria-label={`${entry.name} GB/T 4728 电气图形符号`}
    >
      <rect width="230" height="120" fill="var(--bp-bg)" />
      {renderSymbolBody()}
    </svg>
  )
}
