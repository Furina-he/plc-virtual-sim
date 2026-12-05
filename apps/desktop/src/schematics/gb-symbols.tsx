import type { ReactNode } from 'react'

export interface CrossRefInfo {
  readonly mainCols?: string
  readonly noCols?: string
  readonly ncCols?: string
}

export interface SymbolRenderContext {
  readonly energized?: boolean
  readonly closed?: boolean
  readonly tripped?: boolean
  readonly faulted?: boolean
  readonly rpm?: number
  readonly freqHz?: number
  readonly active?: boolean
  readonly highlighted?: boolean
  readonly showCurrentFlow?: boolean
}

function strokeFor(ctx: SymbolRenderContext, base = 'var(--bp-ink)'): string {
  if (ctx.tripped || ctx.faulted) return 'var(--signal-err)'
  if (ctx.highlighted) return 'var(--bp-accent)'
  if (ctx.showCurrentFlow && (ctx.energized || ctx.closed || ctx.active)) return 'var(--bp-live)'
  if (ctx.energized || ctx.active) return 'var(--bp-accent)'
  return base
}

/**
 * 3-pole Miniature Circuit Breaker (QF) per GB/T 4728.7
 * Terminals at top (x + dx, y - 24) and bottom (x + dx, y + 24) for dx in [-22, 0, +22]
 */
export function SymbolMcb3P(props: {
  x: number
  y: number
  designator: string
  ctx?: SymbolRenderContext
  poleSpacing?: number
}) {
  const ctx = props.ctx ?? {}
  const sp = props.poleSpacing ?? 22
  const st = strokeFor(ctx)
  const closed = Boolean(ctx.closed)
  const xs = [-sp, 0, sp]

  return (
    <g transform={`translate(${props.x}, ${props.y})`}>
      {xs.map((dx, i) => (
        <g key={i}>
          <line x1={dx} y1={-24} x2={dx} y2={-11} stroke={st} strokeWidth="2" />
          {/* Circuit breaker trip cross symbol (×) */}
          <path
            d={`M ${dx - 3.5} -14.5 L ${dx + 3.5} -7.5 M ${dx + 3.5} -14.5 L ${dx - 3.5} -7.5`}
            stroke={st}
            strokeWidth="1.4"
          />
          {/* Moving blade */}
          <line
            x1={dx}
            y1={12}
            x2={closed ? dx : dx - 9}
            y2={-11}
            stroke={closed && ctx.showCurrentFlow ? 'var(--bp-live)' : st}
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx={dx} cy={12} r="1.8" fill={st} />
          <line x1={dx} y1={12} x2={dx} y2={24} stroke={st} strokeWidth="2" />
        </g>
      ))}
      {/* Mechanical ganging dashed bar */}
      <line
        x1={-sp - 10}
        y1={0}
        x2={sp + 4}
        y2={0}
        stroke="var(--bp-divider)"
        strokeWidth="1.2"
        strokeDasharray="3 2.5"
      />
      {/* Operating toggle notch */}
      <path d={`M ${-sp - 14} -5 L ${-sp - 10} -5 L ${-sp - 10} 5 L ${-sp - 14} 5`} fill="none" stroke={st} strokeWidth="1.3" />
      <text x={-sp - 18} y={4} textAnchor="end" className="gb-desig">
        {props.designator}
      </text>
    </g>
  )
}

/**
 * 3-pole Fuse (FU1) per GB/T 4728.7 (continuous line through rectangle)
 * Terminals at (x + dx, y - 22) and (x + dx, y + 22)
 */
export function SymbolFuse3P(props: {
  x: number
  y: number
  designator: string
  ctx?: SymbolRenderContext
  poleSpacing?: number
}) {
  const ctx = props.ctx ?? {}
  const sp = props.poleSpacing ?? 22
  const st = strokeFor(ctx)
  const xs = [-sp, 0, sp]

  return (
    <g transform={`translate(${props.x}, ${props.y})`}>
      {xs.map((dx, i) => (
        <g key={i}>
          <line x1={dx} y1={-22} x2={dx} y2={22} stroke={st} strokeWidth="1.8" />
          <rect
            x={dx - 4.5}
            y={-12}
            width="9"
            height="24"
            fill="var(--bp-node)"
            stroke={st}
            strokeWidth="1.4"
          />
          <line x1={dx} y1={-12} x2={dx} y2={12} stroke={st} strokeWidth="1.4" />
        </g>
      ))}
      <text x={-sp - 12} y={4} textAnchor="end" className="gb-desig">
        {props.designator}
      </text>
    </g>
  )
}

/**
 * 1-pole Fuse (FU2) oriented vertically or horizontally
 * Horizontal: terminals (x - 20, y) and (x + 20, y)
 * Vertical: terminals (x, y - 20) and (x, y + 20)
 */
export function SymbolFuse1P(props: {
  x: number
  y: number
  designator: string
  orientation?: 'horizontal' | 'vertical'
  ctx?: SymbolRenderContext
}) {
  const ctx = props.ctx ?? {}
  const st = strokeFor(ctx)
  const horiz = props.orientation === 'horizontal'
  return (
    <g transform={`translate(${props.x}, ${props.y})`}>
      {horiz ? (
        <>
          <line x1={-20} y1={0} x2={20} y2={0} stroke={st} strokeWidth="1.5" />
          <rect x={-11} y={-4.5} width="22" height="9" fill="var(--bp-node)" stroke={st} strokeWidth="1.4" />
          <line x1={-11} y1={0} x2={11} y2={0} stroke={st} strokeWidth="1.3" />
          <text x={0} y={-9} textAnchor="middle" className="gb-desig-sm">
            {props.designator}
          </text>
        </>
      ) : (
        <>
          <line x1={0} y1={-20} x2={0} y2={20} stroke={st} strokeWidth="1.5" />
          <rect x={-4.5} y={-11} width="9" height="22" fill="var(--bp-node)" stroke={st} strokeWidth="1.4" />
          <line x1={0} y1={-11} x2={0} y2={11} stroke={st} strokeWidth="1.3" />
          <text x={-10} y={4} textAnchor="end" className="gb-desig-sm">
            {props.designator}
          </text>
        </>
      )}
    </g>
  )
}

/**
 * 3-pole Contactor Main Contacts (KM) per GB/T 4728.7
 * Terminals at top (x + dx, y - 22) and bottom (x + dx, y + 22)
 */
export function SymbolContactorMain3P(props: {
  x: number
  y: number
  designator: string
  ctx?: SymbolRenderContext
  poleSpacing?: number
  labelSide?: 'left' | 'right'
}) {
  const ctx = props.ctx ?? {}
  const sp = props.poleSpacing ?? 22
  const closed = Boolean(ctx.energized || ctx.closed)
  const st = strokeFor(ctx)
  const xs = [-sp, 0, sp]

  return (
    <g transform={`translate(${props.x}, ${props.y})`}>
      {xs.map((dx, i) => (
        <g key={i}>
          <line x1={dx} y1={-22} x2={dx} y2={-10} stroke={st} strokeWidth="2" />
          {/* Contactor semi-circle arc mark */}
          <path
            d={`M ${dx - 3.5} -10 A 3.5 3.5 0 0 1 ${dx + 3.5} -10`}
            fill="none"
            stroke={st}
            strokeWidth="1.2"
          />
          <line
            x1={dx}
            y1={11}
            x2={closed ? dx : dx - 8.5}
            y2={-10}
            stroke={closed && ctx.showCurrentFlow ? 'var(--bp-live)' : st}
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <line x1={dx} y1={11} x2={dx} y2={22} stroke={st} strokeWidth="2" />
        </g>
      ))}
      <line
        x1={-sp - 6}
        y1={0}
        x2={sp + 4}
        y2={0}
        stroke="var(--bp-divider)"
        strokeWidth="1.1"
        strokeDasharray="3 2.5"
      />
      <text
        x={props.labelSide === 'right' ? sp + 10 : -sp - 10}
        y={4}
        textAnchor={props.labelSide === 'right' ? 'start' : 'end'}
        className="gb-desig"
      >
        {props.designator}
      </text>
    </g>
  )
}

/**
 * 3-pole Thermal Overload Heater Element (FR) per GB/T 4728.7
 * Terminals at top (x + dx, y - 22) and bottom (x + dx, y + 22)
 */
export function SymbolThermalHeater3P(props: {
  x: number
  y: number
  designator: string
  ctx?: SymbolRenderContext
  poleSpacing?: number
}) {
  const ctx = props.ctx ?? {}
  const sp = props.poleSpacing ?? 22
  const st = strokeFor(ctx)
  const xs = [-sp, 0, sp]

  return (
    <g transform={`translate(${props.x}, ${props.y})`}>
      {xs.map((dx, i) => (
        <g key={i}>
          <line x1={dx} y1={-22} x2={dx} y2={-11} stroke={st} strokeWidth="2" />
          <polyline
            points={`${dx},-11 ${dx + 5.5},-11 ${dx + 5.5},-3 ${dx - 5.5},-3 ${dx - 5.5},5 ${dx + 5.5},5 ${dx + 5.5},11 ${dx},11`}
            fill="none"
            stroke={ctx.tripped ? 'var(--signal-err)' : st}
            strokeWidth="1.7"
            strokeLinejoin="miter"
          />
          <line x1={dx} y1={11} x2={dx} y2={22} stroke={st} strokeWidth="2" />
        </g>
      ))}
      <text x={-sp - 11} y={4} textAnchor="end" className="gb-desig">
        {props.designator}
      </text>
    </g>
  )
}

/**
 * Vertical NO or NC Contact in Control Circuit (KM aux, FR 95-96/97-98, SB push button, KT delayed)
 * Terminals at top (x, y - 18) and bottom (x, y + 18)
 */
export function SymbolControlContact(props: {
  x: number
  y: number
  designator: string
  contactType: 'NO' | 'NC'
  variant?: 'aux' | 'push' | 'thermal' | 'timer_on_nc' | 'timer_on_no'
  ctx?: SymbolRenderContext
  labelSide?: 'left' | 'right'
}) {
  const ctx = props.ctx ?? {}
  const active = Boolean(ctx.active || ctx.energized || ctx.tripped)
  const isClosed = props.contactType === 'NC' ? !active : active
  const st = strokeFor(ctx)
  const labelSide = props.labelSide ?? 'left'
  const labelX = labelSide === 'right' ? 12 : -13
  const labelAnchor = labelSide === 'right' ? 'start' : 'end'

  const renderActuator = (): ReactNode => {
    if (props.variant === 'push') {
      return (
        <g>
          <line x1={-15} y1={0} x2={-4} y2={0} stroke="var(--bp-divider)" strokeWidth="1.1" strokeDasharray="2.5 2" />
          <path d="M -15 -6 L -19 -6 L -19 6 L -15 6" fill="none" stroke={st} strokeWidth="1.3" />
        </g>
      )
    }
    if (props.variant === 'thermal') {
      return (
        <g>
          <line x1={-12} y1={0} x2={-4} y2={0} stroke="var(--bp-divider)" strokeWidth="1.1" strokeDasharray="2 2" />
          <polyline
            points="-18,-7 -13,-7 -13,0 -18,0 -18,7 -13,7"
            fill="none"
            stroke={ctx.tripped ? 'var(--signal-err)' : st}
            strokeWidth="1.3"
          />
        </g>
      )
    }
    if (props.variant === 'timer_on_nc' || props.variant === 'timer_on_no') {
      // GB/T 4728 umbrella/parabolic time-delay symbol pointing in direction of delayed motion
      const arcPath =
        props.variant === 'timer_on_nc'
          ? 'M -15 -6 Q -9 0 -15 6'
          : 'M -11 -6 Q -17 0 -11 6'
      return (
        <g>
          <line x1={-12} y1={0} x2={-3} y2={0} stroke={st} strokeWidth="1.1" />
          <path d={arcPath} fill="none" stroke={st} strokeWidth="1.4" />
        </g>
      )
    }
    return null
  }

  return (
    <g transform={`translate(${props.x}, ${props.y})`}>
      {/* Top lead */}
      <line x1={0} y1={-18} x2={0} y2={-9} stroke={st} strokeWidth="1.5" />
      {/* NC fixed lug */}
      {props.contactType === 'NC' && (
        <line x1={0} y1={-9} x2={6} y2={-9} stroke={st} strokeWidth="1.6" />
      )}
      {/* Moving blade */}
      {props.contactType === 'NO' ? (
        <line
          x1={0}
          y1={9}
          x2={isClosed ? 0 : -8}
          y2={-9}
          stroke={isClosed && ctx.showCurrentFlow ? 'var(--bp-live)' : st}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      ) : (
        <line
          x1={0}
          y1={9}
          x2={isClosed ? 3.5 : -7}
          y2={-10}
          stroke={isClosed && ctx.showCurrentFlow ? 'var(--bp-live)' : st}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}
      {/* Bottom lead */}
      <line x1={0} y1={9} x2={0} y2={18} stroke={st} strokeWidth="1.5" />
      {renderActuator()}
      <text
        x={props.variant && labelSide === 'left' ? -22 : labelX}
        y={4}
        textAnchor={labelAnchor}
        className="gb-desig-sm"
      >
        {props.designator}
      </text>
    </g>
  )
}

/**
 * Electromagnetic Coil (KM / KA / KT) with EPLAN-style Contact Cross-Reference Table
 * Terminals at top (x, y - 18) for A1 and bottom (x, y + 18) for A2
 */
export function SymbolCoil(props: {
  x: number
  y: number
  designator: string
  isTimer?: boolean
  crossRef?: CrossRefInfo
  ctx?: SymbolRenderContext
}) {
  const ctx = props.ctx ?? {}
  const st = strokeFor(ctx)
  const fill = ctx.energized ? 'var(--bp-coil)' : 'var(--bp-node)'
  const cr = props.crossRef

  return (
    <g transform={`translate(${props.x}, ${props.y})`}>
      <line x1={0} y1={-18} x2={0} y2={-10} stroke={st} strokeWidth="1.5" />
      <rect x={-16} y={-10} width="32" height="20" fill={fill} stroke={st} strokeWidth="1.6" />
      {props.isTimer && (
        <>
          <line x1={-8} y1={-10} x2={-8} y2={10} stroke={st} strokeWidth="1.3" />
          <line x1={-16} y1={-10} x2={-8} y2={10} stroke={st} strokeWidth="1.1" />
          <line x1={-8} y1={-10} x2={-16} y2={10} stroke={st} strokeWidth="1.1" />
        </>
      )}
      <line x1={0} y1={10} x2={0} y2={18} stroke={st} strokeWidth="1.5" />
      <text x={props.isTimer ? 4 : 0} y={3.5} textAnchor="middle" className="gb-desig-sm">
        {props.designator}
      </text>

      {/* EPLAN-style contact cross-reference table below neutral line */}
      {cr && (
        <g transform="translate(0, 34)" className="gb-crossref">
          <rect
            x={-26}
            y={0}
            width="52"
            height="34"
            fill="var(--bp-bg)"
            stroke="var(--bp-divider)"
            strokeWidth="0.8"
          />
          <line x1={-26} y1={11} x2={26} y2={11} stroke="var(--bp-divider)" strokeWidth="0.7" />
          <line x1={-8} y1={0} x2={-8} y2={34} stroke="var(--bp-divider)" strokeWidth="0.7" />
          <line x1={9} y1={0} x2={9} y2={34} stroke="var(--bp-divider)" strokeWidth="0.7" />
          <text x={-17} y={8.5} textAnchor="middle" className="gb-xref-hdr">主</text>
          <text x={0.5} y={8.5} textAnchor="middle" className="gb-xref-hdr">常开</text>
          <text x={17.5} y={8.5} textAnchor="middle" className="gb-xref-hdr">常闭</text>
          <text x={-17} y={24} textAnchor="middle" className="gb-xref-val">{cr.mainCols ?? '—'}</text>
          <text x={0.5} y={24} textAnchor="middle" className="gb-xref-val">{cr.noCols ?? '—'}</text>
          <text x={17.5} y={24} textAnchor="middle" className="gb-xref-val">{cr.ncCols ?? '—'}</text>
        </g>
      )}
    </g>
  )
}

/**
 * Indicator Lamp (HL) per GB/T 4728.8
 * Terminals at top (x, y - 18) for X1 and bottom (x, y + 18) for X2
 */
export function SymbolIndicatorLamp(props: {
  x: number
  y: number
  designator: string
  colorTone?: 'green' | 'amber'
  ctx?: SymbolRenderContext
}) {
  const ctx = props.ctx ?? {}
  const st = strokeFor(ctx)
  const fill = ctx.energized
    ? props.colorTone === 'amber'
      ? 'var(--signal-warn-bg)'
      : 'var(--signal-ok-bg)'
    : 'var(--bp-node)'
  const activeStroke = ctx.energized
    ? props.colorTone === 'amber'
      ? 'var(--signal-warn)'
      : 'var(--signal-ok)'
    : st

  return (
    <g transform={`translate(${props.x}, ${props.y})`}>
      <line x1={0} y1={-18} x2={0} y2={-11} stroke={st} strokeWidth="1.5" />
      <circle cx={0} cy={0} r="11" fill={fill} stroke={activeStroke} strokeWidth="1.6" />
      <line x1={-7.5} y1={-7.5} x2={7.5} y2={7.5} stroke={activeStroke} strokeWidth="1.3" />
      <line x1={7.5} y1={-7.5} x2={-7.5} y2={7.5} stroke={activeStroke} strokeWidth="1.3" />
      <line x1={0} y1={11} x2={0} y2={18} stroke={st} strokeWidth="1.5" />
      <text x={-15} y={4} textAnchor="end" className="gb-desig-sm">
        {props.designator}
      </text>
    </g>
  )
}

/**
 * Three-Phase Induction Motor (M 3~), 3-terminal or 6-terminal (Y-Δ)
 * Top terminals: U1 (-22, -34), V1 (0, -34), W1 (+22, -34)
 * Bottom terminals (if sixTerminal): U2 (-22, +34), V2 (0, +34), W2 (+22, +34)
 */
export function SymbolMotor3P(props: {
  x: number
  y: number
  designator: string
  sixTerminal?: boolean
  poleSpacing?: number
  ctx?: SymbolRenderContext
}) {
  const ctx = props.ctx ?? {}
  const sp = props.poleSpacing ?? 22
  const running = Math.abs(ctx.rpm ?? 0) > 20 || Boolean(ctx.active)
  const st = running ? 'var(--bp-live)' : strokeFor(ctx)
  const fill = running ? 'var(--signal-ok-bg)' : 'var(--bp-node)'

  return (
    <g transform={`translate(${props.x}, ${props.y})`}>
      <line x1={-sp} y1={-34} x2={-11} y2={-21} stroke={st} strokeWidth="1.8" />
      <line x1={0} y1={-34} x2={0} y2={-24} stroke={st} strokeWidth="1.8" />
      <line x1={sp} y1={-34} x2={11} y2={-21} stroke={st} strokeWidth="1.8" />
      {props.sixTerminal && (
        <>
          <line x1={-sp} y1={34} x2={-11} y2={21} stroke={st} strokeWidth="1.8" />
          <line x1={0} y1={34} x2={0} y2={24} stroke={st} strokeWidth="1.8" />
          <line x1={sp} y1={34} x2={11} y2={21} stroke={st} strokeWidth="1.8" />
        </>
      )}
      <circle cx={0} cy={0} r="24" fill={fill} stroke={st} strokeWidth="2" />
      <text x={0} y={-2} textAnchor="middle" className="gb-motor-title">
        {props.designator}
      </text>
      <text x={0} y={10} textAnchor="middle" className="gb-motor-sub">
        3 ~
      </text>
      {ctx.rpm !== undefined && (
        <text x={0} y={props.sixTerminal ? 49 : 38} textAnchor="middle" className="gb-rpm-readout">
          {Math.round(ctx.rpm)} rpm
        </text>
      )}
    </g>
  )
}

/**
 * Single-Phase Step-Down Transformer (TC) per GB/T 4728.6
 * Primary terminals: P1 (-16, -24), P2 (+16, -24)
 * Secondary terminals: S1 (-16, +24), S2 (+16, +24)
 */
export function SymbolTransformer(props: {
  x: number
  y: number
  designator: string
  ctx?: SymbolRenderContext
}) {
  const ctx = props.ctx ?? {}
  const st = strokeFor(ctx)
  return (
    <g transform={`translate(${props.x}, ${props.y})`}>
      <line x1={-16} y1={-24} x2={-16} y2={-10} stroke={st} strokeWidth="1.6" />
      <line x1={16} y1={-24} x2={16} y2={-10} stroke={st} strokeWidth="1.6" />
      <circle cx={0} cy={-7} r="13" fill="var(--bp-node)" stroke={st} strokeWidth="1.6" />
      <circle cx={0} cy={7} r="13" fill="none" stroke={st} strokeWidth="1.6" />
      <line x1={-16} y1={10} x2={-16} y2={24} stroke={st} strokeWidth="1.6" />
      <line x1={16} y1={10} x2={16} y2={24} stroke={st} strokeWidth="1.6" />
      <text x={-22} y={4} textAnchor="end" className="gb-desig-sm">
        {props.designator}
      </text>
    </g>
  )
}

/**
 * Single-Phase Bridge Rectifier (VC) per GB/T 4728.6
 * Top terminals: AC1 (-16, -22), AC2 (+16, -22)
 * Bottom terminals: DC_POS (-16, +22), DC_NEG (+16, +22)
 */
export function SymbolBridgeRectifier(props: {
  x: number
  y: number
  designator: string
  ctx?: SymbolRenderContext
}) {
  const ctx = props.ctx ?? {}
  const st = strokeFor(ctx)
  return (
    <g transform={`translate(${props.x}, ${props.y})`}>
      <line x1={-16} y1={-22} x2={-10} y2={-10} stroke={st} strokeWidth="1.5" />
      <line x1={16} y1={-22} x2={10} y2={-10} stroke={st} strokeWidth="1.5" />
      <polygon
        points="0,-16 18,0 0,16 -18,0"
        fill="var(--bp-node)"
        stroke={st}
        strokeWidth="1.6"
      />
      {/* Diode inside diamond */}
      <polygon points="-5,-4 5,0 -5,4" fill={st} />
      <line x1={5} y1={-5} x2={5} y2={5} stroke={st} strokeWidth="1.5" />
      <line x1={-16} y1={22} x2={-10} y2={10} stroke={st} strokeWidth="1.5" />
      <line x1={16} y1={22} x2={10} y2={10} stroke={st} strokeWidth="1.5" />
      <text x={-22} y={4} textAnchor="end" className="gb-desig-sm">
        {props.designator}
      </text>
      <text x={-16} y={19} textAnchor="end" className="gb-term-micro">+</text>
      <text x={20} y={19} textAnchor="start" className="gb-term-micro">−</text>
    </g>
  )
}

/**
 * Braking / Current-Limiting Resistor (R) per GB/T 4728.4
 * Vertical terminals: 1 (0, -20), 2 (0, +20)
 */
export function SymbolResistor(props: {
  x: number
  y: number
  designator: string
  ctx?: SymbolRenderContext
}) {
  const ctx = props.ctx ?? {}
  const st = strokeFor(ctx)
  return (
    <g transform={`translate(${props.x}, ${props.y})`}>
      <line x1={0} y1={-20} x2={0} y2={-11} stroke={st} strokeWidth="1.6" />
      <rect x={-5.5} y={-11} width="11" height="22" fill="var(--bp-node)" stroke={st} strokeWidth="1.6" />
      <line x1={0} y1={11} x2={0} y2={20} stroke={st} strokeWidth="1.6" />
      <text x={-10} y={4} textAnchor="end" className="gb-desig-sm">
        {props.designator}
      </text>
    </g>
  )
}

/**
 * Variable Frequency Drive (UF1 / VFD) per GB/T 4728.6
 * Top terminals: R (-26, -34), S (0, -34), T (+26, -34)
 * Bottom terminals: U (-26, +34), V (0, +34), W (+26, +34)
 */
export function SymbolVfd(props: {
  x: number
  y: number
  designator: string
  ctx?: SymbolRenderContext
}) {
  const ctx = props.ctx ?? {}
  const active = (ctx.freqHz ?? 0) > 0.2 || Boolean(ctx.active)
  const st = active ? 'var(--bp-live)' : strokeFor(ctx)
  const fill = active ? 'var(--signal-ok-bg)' : 'var(--bp-node)'
  return (
    <g transform={`translate(${props.x}, ${props.y})`}>
      {[-26, 0, 26].map((dx, i) => (
        <g key={i}>
          <line x1={dx} y1={-34} x2={dx} y2={-24} stroke={st} strokeWidth="1.9" />
          <line x1={dx} y1={24} x2={dx} y2={34} stroke={st} strokeWidth="1.9" />
        </g>
      ))}
      <rect x={-42} y={-24} width="84" height="48" fill={fill} stroke={st} strokeWidth="1.9" />
      <line x1={-42} y1={24} x2={42} y2={-24} stroke="var(--bp-divider)" strokeWidth="1.1" />
      <text x={-20} y={-6} textAnchor="middle" className="gb-desig-sm">3~</text>
      <text x={18} y={14} textAnchor="middle" className="gb-desig-sm">
        {ctx.freqHz !== undefined ? `${ctx.freqHz.toFixed(1)} Hz` : 'f_out'}
      </text>
      <text x={-48} y={4} textAnchor="end" className="gb-desig">
        {props.designator}
      </text>
    </g>
  )
}
