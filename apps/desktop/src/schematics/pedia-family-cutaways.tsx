import type { DevicePediaFamilyDescriptor } from '@plc-sim/training-packs'

export interface PediaCutawaySpec {
  readonly familyId: DevicePediaFamilyDescriptor['id']
  readonly title: string
  readonly layers: readonly [string, string, string, string]
}

export const PEDIA_CUTAWAY_SPECS: Readonly<Record<DevicePediaFamilyDescriptor['id'], PediaCutawaySpec>> = {
  'low-voltage': {
    familyId: 'low-voltage',
    title: '低压开关电磁灭弧拆解剖视',
    layers: ['阻燃面盖', '灭弧栅片', '电磁铁/线圈', 'DIN35 基座'],
  },
  sensors: {
    familyId: 'sensors',
    title: '工业传感器检测探头剖视',
    layers: ['感应端面/透镜', '振荡/光敏芯', '调理与比较电路', '金属外壳与引线'],
  },
  instruments: {
    familyId: 'instruments',
    title: '仪表与 PLC 控制器内部架构',
    layers: ['显示面板/接口', '核心 MCU/FPGA', '隔离采样与通信', '电源与导轨背板'],
  },
  actuators: {
    familyId: 'actuators',
    title: '电机与气动执行器传动剖视',
    layers: ['前端盖/活塞杆', '定子绕组/缸筒', '转子/电磁阀芯', '接线盒与底座'],
  },
}

export function PediaFamilyCutaway({ family }: { readonly family: DevicePediaFamilyDescriptor }) {
  const spec = PEDIA_CUTAWAY_SPECS[family.id]

  const renderGlyph = () => {
    switch (family.id) {
      case 'low-voltage':
        return (
          <g transform="translate(0, 8)">
            <line x1="26" y1="74" x2="334" y2="74" stroke="var(--bp-divider)" strokeDasharray="4 3" strokeWidth="1" />
            {/* Faceplate */}
            <rect x="26" y="42" width="54" height="64" rx="3" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
            <rect x="38" y="54" width="30" height="16" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1" />
            {/* Arc chute fins */}
            <g transform="translate(104, 44)">
              <rect x="0" y="0" width="56" height="60" rx="2" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.3" />
              {[10, 20, 30, 40, 50].map((y) => (
                <line key={y} x1="8" y1={y} x2="48" y2={y} stroke="var(--bp-accent)" strokeWidth="1.6" />
              ))}
            </g>
            {/* E-core coil */}
            <g transform="translate(184, 44)">
              <rect x="0" y="0" width="58" height="60" rx="2" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.3" />
              <path d="M 10 14 H 48 V 46 H 10 M 10 30 H 38" fill="none" stroke="var(--bp-ink)" strokeWidth="2.2" />
            </g>
            {/* Base + DIN clip */}
            <g transform="translate(266, 40)">
              <rect x="0" y="0" width="60" height="68" rx="2" fill="var(--bp-node)" stroke="var(--bp-warn)" strokeWidth="1.3" />
              <path d="M 16 14 V 54 M 30 14 V 54 M 44 14 V 54" stroke="var(--bp-divider)" strokeWidth="1.5" />
            </g>
          </g>
        )

      case 'sensors':
        return (
          <g transform="translate(0, 8)">
            <line x1="22" y1="74" x2="338" y2="74" stroke="var(--bp-divider)" strokeDasharray="4 3" strokeWidth="1" />
            {/* Sensing cone / waves */}
            <path d="M 28 56 Q 16 74 28 92 M 40 62 Q 32 74 40 86" fill="none" stroke="var(--bp-accent)" strokeWidth="1.6" />
            {/* Probe tip */}
            <rect x="48" y="54" width="44" height="40" rx="4" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.4" />
            {/* Sensing core */}
            <rect x="114" y="50" width="60" height="48" rx="3" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
            <circle cx="144" cy="74" r="13" fill="none" stroke="var(--bp-accent)" strokeWidth="1.5" strokeDasharray="3 2" />
            {/* Signal conditioning PCB */}
            <rect x="196" y="52" width="62" height="44" rx="2" fill="var(--bp-node)" stroke="var(--bp-live)" strokeWidth="1.3" />
            <polyline points="204,74 214,74 220,62 228,86 234,74 250,74" fill="none" stroke="var(--bp-live)" strokeWidth="1.5" />
            {/* Threaded body & 3-wire cable */}
            <rect x="278" y="56" width="38" height="36" rx="2" fill="var(--bp-node)" stroke="var(--bp-warn)" strokeWidth="1.3" />
            <line x1="316" y1="64" x2="338" y2="64" stroke="var(--phase-l3)" strokeWidth="1.8" />
            <line x1="316" y1="74" x2="338" y2="74" stroke="var(--bp-ink)" strokeWidth="1.8" />
            <line x1="316" y1="84" x2="338" y2="84" stroke="var(--phase-n)" strokeWidth="1.8" />
          </g>
        )

      case 'instruments':
        return (
          <g transform="translate(0, 8)">
            {/* Display bezel */}
            <rect x="24" y="42" width="64" height="64" rx="4" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
            <rect x="32" y="50" width="48" height="22" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.1" />
            <text x="56" y="65" textAnchor="middle" className="bp-code-sm">380.0</text>
            {/* MCU core board */}
            <rect x="110" y="46" width="62" height="56" rx="2" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.3" />
            <rect x="128" y="60" width="26" height="26" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.2" />
            {/* Isolated I/O + comms */}
            <rect x="194" y="46" width="62" height="56" rx="2" fill="var(--bp-node)" stroke="var(--bp-live)" strokeWidth="1.3" />
            <line x1="204" y1="62" x2="246" y2="62" stroke="var(--bp-live)" strokeWidth="1.4" />
            <line x1="204" y1="74" x2="246" y2="74" stroke="var(--bp-accent)" strokeWidth="1.4" />
            <line x1="204" y1="86" x2="246" y2="86" stroke="var(--bp-warn)" strokeWidth="1.4" />
            {/* Backplane */}
            <rect x="278" y="42" width="56" height="64" rx="2" fill="var(--bp-node)" stroke="var(--bp-warn)" strokeWidth="1.3" />
            <rect x="292" y="54" width="28" height="40" fill="none" stroke="var(--bp-divider)" strokeWidth="1.4" />
          </g>
        )

      case 'actuators':
        return (
          <g transform="translate(0, 8)">
            <line x1="18" y1="74" x2="342" y2="74" stroke="var(--bp-divider)" strokeDasharray="4 3" strokeWidth="1" />
            {/* Shaft + Front Endbell */}
            <line x1="20" y1="74" x2="54" y2="74" stroke="var(--bp-accent)" strokeWidth="4" />
            <path d="M 54 46 H 74 V 102 H 54 Q 44 74 54 46 Z" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
            {/* Stator housing with cooling fins */}
            <g transform="translate(98, 44)">
              <rect x="0" y="0" width="76" height="60" rx="3" fill="var(--bp-node)" stroke="var(--bp-accent)" strokeWidth="1.4" />
              {[10, 20, 30, 40, 50].map((y) => (
                <line key={y} x1="6" y1={y} x2="70" y2={y} stroke="var(--bp-divider)" strokeWidth="1.2" />
              ))}
            </g>
            {/* Squirrel-cage rotor */}
            <g transform="translate(196, 52)">
              <rect x="0" y="0" width="58" height="44" rx="4" fill="var(--bp-coil)" stroke="var(--bp-accent)" strokeWidth="1.4" />
              <line x1="10" y1="4" x2="48" y2="40" stroke="var(--bp-ink)" strokeWidth="1.3" />
              <line x1="10" y1="40" x2="48" y2="4" stroke="var(--bp-ink)" strokeWidth="1.3" />
            </g>
            {/* Terminal box + rear shield */}
            <g transform="translate(276, 46)">
              <rect x="6" y="-12" width="32" height="14" rx="2" fill="var(--bp-node)" stroke="var(--bp-warn)" strokeWidth="1.2" />
              <rect x="0" y="2" width="48" height="54" rx="4" fill="var(--bp-node)" stroke="var(--bp-ink)" strokeWidth="1.3" />
            </g>
          </g>
        )
    }
  }

  return (
    <svg
      className="blueprint-svg"
      viewBox="0 0 360 156"
      role="img"
      aria-label={`${family.name} ${spec.title}`}
    >
      <defs>
        <pattern id={`cutaway-grid-${family.id}`} width="18" height="18" patternUnits="userSpaceOnUse">
          <path d="M 18 0 L 0 0 0 18" fill="none" stroke="var(--bp-grid)" strokeWidth="0.6" />
        </pattern>
      </defs>
      <rect width="360" height="156" fill="var(--bp-bg)" />
      <rect width="360" height="156" fill={`url(#cutaway-grid-${family.id})`} />
      <text x="14" y="18" className="bp-label">
        {spec.title} · {family.name}（{family.count} 种）
      </text>
      {renderGlyph()}
      {/* Bottom 4 layer labels */}
      {spec.layers.map((layer, idx) => (
        <text key={layer} x={56 + idx * 82} y="142" textAnchor="middle" className="bp-code-sm">
          {layer}
        </text>
      ))}
    </svg>
  )
}
