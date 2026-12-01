import type {
  AutomationSceneDescriptor,
  DevicePediaFamilyDescriptor,
  ElectricalLabDescriptor,
} from '@plc-sim/training-packs'

interface ElectricalDiagramProps {
  lab: ElectricalLabDescriptor
}

export function ElectricalSchematicPreview({ lab }: ElectricalDiagramProps) {
  const isStarDelta = lab.id === 'E-07'
  const isReverse = lab.id === 'E-05'
  const isDualMotor = lab.id === 'E-03'
  const isBrake = lab.id === 'E-08'
  const isJog = lab.id === 'E-02'

  return (
    <svg
      className="blueprint-svg"
      viewBox="0 0 360 156"
      role="img"
      aria-label={`${lab.id} 电气控制拓扑示意`}
    >
      <defs>
        <pattern id="bp-grid" width="18" height="18" patternUnits="userSpaceOnUse">
          <path d="M 18 0 L 0 0 0 18" fill="none" stroke="var(--bp-grid)" strokeWidth="0.6" />
        </pattern>
      </defs>
      <rect width="360" height="156" fill="var(--bp-bg)" />
      <rect width="360" height="156" fill="url(#bp-grid)" />

      {/* Three-phase power busbars L1 / L2 / L3 */}
      <line x1="18" y1="20" x2="178" y2="20" stroke="var(--phase-l1)" strokeWidth="1.6" />
      <line x1="18" y1="28" x2="178" y2="28" stroke="var(--phase-l2)" strokeWidth="1.6" />
      <line x1="18" y1="36" x2="178" y2="36" stroke="var(--phase-l3)" strokeWidth="1.6" />
      <text x="20" y="15" className="bp-label">L1 / L2 / L3 · 380V~</text>

      {/* Main circuit branch (left) */}
      <line x1="56" y1="20" x2="56" y2="112" stroke="var(--bp-ink)" strokeWidth="1.2" />
      <line x1="68" y1="28" x2="68" y2="112" stroke="var(--bp-ink)" strokeWidth="1.2" />
      <line x1="80" y1="36" x2="80" y2="112" stroke="var(--bp-ink)" strokeWidth="1.2" />

      {/* QF1 breaker block */}
      <rect x="46" y="44" width="44" height="16" rx="1.5" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.2" />
      <text x="68" y="55" textAnchor="middle" className="bp-code">QF1</text>

      {/* Main contactor(s) */}
      <rect x="46" y="70" width="44" height="16" rx="1.5" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.3" />
      <text x="68" y="81" textAnchor="middle" className="bp-code">
        {isStarDelta ? 'KM' : 'KM1'}
      </text>

      {(isReverse || isDualMotor || isStarDelta || isBrake) && (
        <>
          <line x1="126" y1="20" x2="126" y2="112" stroke="var(--bp-ink)" strokeWidth="1.1" strokeDasharray="3 2" />
          <line x1="138" y1="28" x2="138" y2="112" stroke="var(--bp-ink)" strokeWidth="1.1" strokeDasharray="3 2" />
          <rect x="108" y="70" width="48" height="16" rx="1.5" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.3" />
          <text x="132" y="81" textAnchor="middle" className="bp-code">
            {isStarDelta ? 'KMY/△' : isBrake ? 'KM2·DC' : 'KM2'}
          </text>
        </>
      )}

      {/* FR1 thermal overload */}
      <rect x="52" y="94" width="32" height="12" rx="1.5" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.1" />
      <text x="68" y="103" textAnchor="middle" className="bp-code-sm">FR1</text>

      {/* Motor symbol */}
      <circle cx="68" cy="128" r="15" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
      <text x="68" y="132" textAnchor="middle" className="bp-code">
        {isStarDelta ? 'M1 6T' : 'M1 3~'}
      </text>
      {isDualMotor && (
        <>
          <circle cx="132" cy="128" r="15" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
          <text x="132" y="132" textAnchor="middle" className="bp-code">M2 3~</text>
        </>
      )}
      {isBrake && (
        <>
          <rect x="110" y="114" width="44" height="24" rx="2" fill="var(--bp-node)" stroke="var(--bp-warn)" strokeWidth="1.2" />
          <text x="132" y="129" textAnchor="middle" className="bp-code-sm">TC+VC</text>
        </>
      )}

      {/* Vertical divider between power & control */}
      <line x1="194" y1="14" x2="194" y2="144" stroke="var(--bp-divider)" strokeWidth="1" strokeDasharray="3 3" />

      {/* Control loop schematic (right) */}
      <text x="206" y="15" className="bp-label">控制回路 · 220V~</text>
      <line x1="210" y1="24" x2="342" y2="24" stroke="var(--bp-ink)" strokeWidth="1.2" />
      <line x1="210" y1="138" x2="342" y2="138" stroke="var(--phase-n)" strokeWidth="1.4" />

      {/* Vertical control rail */}
      <line x1="238" y1="24" x2="238" y2="138" stroke="var(--bp-ink)" strokeWidth="1.2" />
      <rect x="220" y="34" width="36" height="15" rx="1.5" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.1" />
      <text x="238" y="45" textAnchor="middle" className="bp-code-sm">FR NC</text>

      <rect x="220" y="57" width="36" height="15" rx="1.5" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.1" />
      <text x="238" y="68" textAnchor="middle" className="bp-code-sm">
        {isJog ? 'SB1' : 'SB1 停'}
      </text>

      {!isJog && (
        <>
          <rect x="220" y="80" width="36" height="15" rx="1.5" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.2" />
          <text x="238" y="91" textAnchor="middle" className="bp-code-sm">SB2 启</text>

          {/* Self-latch parallel branch */}
          <path d="M 238 76 H 294 V 100 H 238" fill="none" stroke="var(--bp-accent)" strokeWidth="1.1" />
          <rect x="274" y="80" width="40" height="15" rx="1.5" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.2" />
          <text x="294" y="91" textAnchor="middle" className="bp-code-sm">
            {isStarDelta ? 'KT 延时' : isReverse ? '互锁 NC' : 'KM 自锁'}
          </text>
        </>
      )}

      {/* Coil */}
      <rect x="218" y="109" width="40" height="18" rx="1.5" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.3" />
      <text x="238" y="121" textAnchor="middle" className="bp-code">
        {isStarDelta ? 'KM/KT' : 'KM1'}
      </text>

      <text x="342" y="133" textAnchor="end" className="bp-code-sm">N</text>
    </svg>
  )
}

interface PlcDiagramProps {
  scene: AutomationSceneDescriptor
}

export function PlcTopologyPreview({ scene }: PlcDiagramProps) {
  return (
    <svg
      className="blueprint-svg"
      viewBox="0 0 360 156"
      role="img"
      aria-label={`${scene.id} PLC 虚实信号架构示意`}
    >
      <defs>
        <pattern id="bp-grid-plc" width="18" height="18" patternUnits="userSpaceOnUse">
          <path d="M 18 0 L 0 0 0 18" fill="none" stroke="var(--bp-grid)" strokeWidth="0.6" />
        </pattern>
      </defs>
      <rect width="360" height="156" fill="var(--bp-bg)" />
      <rect width="360" height="156" fill="url(#bp-grid-plc)" />

      {/* Sensor Input Block */}
      <rect x="16" y="34" width="84" height="58" rx="2" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.2" />
      <text x="58" y="54" textAnchor="middle" className="bp-code">现场输入</text>
      <text x="58" y="72" textAnchor="middle" className="bp-code-sm">
        {scene.hasAnalog ? 'DI + AI 采样' : 'DI 开关量'}
      </text>

      {/* Center PLC / UPI Engine Block */}
      <rect x="134" y="24" width="92" height="78" rx="2" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.4" />
      <text x="180" y="47" textAnchor="middle" className="bp-code">PLC 扫描核</text>
      <text x="180" y="65" textAnchor="middle" className="bp-code-sm">UPI 1024B</text>
      <text x="180" y="83" textAnchor="middle" className="bp-code-sm">100Hz SeqLock</text>

      {/* Actuator Output Block */}
      <rect x="260" y="34" width="84" height="58" rx="2" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.2" />
      <text x="302" y="54" textAnchor="middle" className="bp-code">3D 执行机构</text>
      <text x="302" y="72" textAnchor="middle" className="bp-code-sm">
        {scene.hasAnalog ? 'DO + AO 驱动' : 'DO 驱动'}
      </text>

      {/* Signal Flow Arrows */}
      <line x1="100" y1="63" x2="132" y2="63" stroke="var(--bp-accent)" strokeWidth="1.5" />
      <polygon points="134,63 127,59 127,67" fill="var(--bp-accent)" />

      <line x1="226" y1="63" x2="258" y2="63" stroke="var(--bp-accent)" strokeWidth="1.5" />
      <polygon points="260,63 253,59 253,67" fill="var(--bp-accent)" />

      {/* Bottom Channel Bar: HMI or Free I/O */}
      <rect
        x="16"
        y="114"
        width="328"
        height="26"
        rx="2"
        fill="var(--bp-node)"
        stroke={scene.includesHmi ? 'var(--bp-accent)' : 'var(--bp-divider)'}
        strokeWidth="1.2"
      />
      <text x="28" y="131" className="bp-code-sm">
        {scene.includesHmi ? '双向 HMI 触摸屏寄存器 + 自由 I/O 表' : '2D 自由 I/O 映射表（西门子 S7 / 三菱八进制）'}
      </text>
      <text x="334" y="131" textAnchor="end" className="bp-code">
        {scene.ioScale}
      </text>
    </svg>
  )
}

interface PediaDiagramProps {
  family: DevicePediaFamilyDescriptor
}

export function PediaExplodePreview({ family }: PediaDiagramProps) {
  return (
    <svg
      className="blueprint-svg"
      viewBox="0 0 360 156"
      role="img"
      aria-label={`${family.name} 三维爆炸层级示意`}
    >
      <defs>
        <pattern id="bp-grid-pedia" width="18" height="18" patternUnits="userSpaceOnUse">
          <path d="M 18 0 L 0 0 0 18" fill="none" stroke="var(--bp-grid)" strokeWidth="0.6" />
        </pattern>
      </defs>
      <rect width="360" height="156" fill="var(--bp-bg)" />
      <rect width="360" height="156" fill="url(#bp-grid-pedia)" />

      {/* Explode axis */}
      <line x1="32" y1="78" x2="328" y2="78" stroke="var(--bp-divider)" strokeWidth="1.1" strokeDasharray="4 3" />

      {/* 4 structural explode layers */}
      <rect x="34" y="42" width="58" height="72" rx="2" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.2" />
      <text x="63" y="74" textAnchor="middle" className="bp-code-sm">绝缘外壳</text>
      <text x="63" y="92" textAnchor="middle" className="bp-label">L0</text>

      <rect x="114" y="48" width="58" height="60" rx="2" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.3" />
      <text x="143" y="74" textAnchor="middle" className="bp-code-sm">灭弧/触点</text>
      <text x="143" y="92" textAnchor="middle" className="bp-label">L1</text>

      <rect x="194" y="48" width="58" height="60" rx="2" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.3" />
      <text x="223" y="74" textAnchor="middle" className="bp-code-sm">核心驱动</text>
      <text x="223" y="92" textAnchor="middle" className="bp-label">L2</text>

      <rect x="274" y="42" width="58" height="72" rx="2" fill="var(--bp-node)" stroke="var(--bp-warn)" strokeWidth="1.2" />
      <text x="303" y="74" textAnchor="middle" className="bp-code-sm">端子基座</text>
      <text x="303" y="92" textAnchor="middle" className="bp-label">L3</text>

      <text x="18" y="20" className="bp-label">
        0%..100% 轴向爆炸拆解层级 · {family.name}（{family.count} 种）
      </text>
    </svg>
  )
}
