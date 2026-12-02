import { useMemo, useState } from 'react'
import {
  encryptFaultBundle,
  type FaultDecorator,
  type FaultDecoratorKind,
  type MotorBridgeMode,
  type PlcBrand,
  type PlcConnectionConfig,
  type PlcDriverKind,
  type PlcProject,
  type WireInstance,
} from '@plc-sim/core'
import type {
  MultimeterMode,
  MultimeterReading,
  TroubleshootingDiagnosisItem,
  TroubleshootingScoreReport,
  VfdParameters,
} from '@plc-sim/circuit-solver'
import type { KeyboardFocusItem } from '@plc-sim/scene-3d'
import type { BenchmarkAutomationSceneId, SimSpeedMultiplier } from '@plc-sim/sim-worker'
import {
  DEVICE_PEDIA_CATALOG,
  DEVICE_PEDIA_FAMILIES,
  ELECTRICAL_LABS,
  hasInstalledPediaModel,
} from '@plc-sim/training-packs'
import {
  MOUNTABLE_CABINET_CATALOG,
  resolvePediaIdForCatalogId,
  type MountableCatalogDevice,
} from '../../labs/lab-layouts'
import type { SerializedCircuitSnapshot } from '../../worker/sim-protocol'
import type {
  ActiveWorkbenchTool,
  InlineBannerNotice,
  WorkbenchDrawerTab,
} from '../../store/workbench-store'
import { PlcGatewayTab } from './PlcGatewayTab'

const FAULT_KIND_LABELS: Readonly<Record<FaultDecoratorKind, string>> = {
  OPEN_CIRCUIT: '断线 / 开路 (OPEN_CIRCUIT)',
  LOOSE_TERMINAL: '端子虚接 / 接触不良 (LOOSE_TERMINAL)',
  CONTACT_WELDED: '触点粘连 (CONTACT_WELDED)',
  COIL_BURNED: '线圈烧毁断路 (COIL_BURNED)',
  PARAM_MISCONFIG: '参数整定错误 (PARAM_MISCONFIG)',
}

const METER_RANGES: readonly { id: MultimeterMode; label: string; unit: string; title: string }[] = [
  { id: 'OFF', label: 'OFF', unit: '', title: '关闭' },
  { id: 'VAC', label: 'V~', unit: 'V~', title: '交流电压' },
  { id: 'VDC', label: 'V⎓', unit: 'V⎓', title: '直流电压' },
  { id: 'OHM', label: 'Ω', unit: 'Ω', title: '电阻断电' },
  { id: 'CONT', label: '通断', unit: 'Ω', title: '蜂鸣通断' },
]

export interface WorkbenchInspectorTabsProps {
  readonly drawerTab: WorkbenchDrawerTab
  readonly activeProject: PlcProject
  readonly activeFilePath: string | null
  readonly simSnap: SerializedCircuitSnapshot | null
  readonly terminals: readonly KeyboardFocusItem[]
  readonly focusedAnchor: KeyboardFocusItem | null
  readonly activeTool: ActiveWorkbenchTool
  readonly constructionMode: 'strict' | 'fast'
  readonly meterRange: MultimeterMode
  readonly meterReading: MultimeterReading | null
  readonly redProbeKey: string | null
  readonly blackProbeKey: string | null
  readonly probePinned: boolean
  readonly voltageProbeKey: string | null
  readonly voltageProbeLit: boolean
  readonly clampWireId: string
  readonly clampAmps: number
  readonly tachoMotorId: string
  readonly tachoRpm: number
  readonly pendingMountDevice: MountableCatalogDevice | null
  readonly motorBoxOpenIds: ReadonlySet<string>
  readonly recordingBytes: number
  readonly clickRippleEnabled: boolean
  readonly onToggleClickRipple: () => void
  readonly onSwitchLab: (sceneId: string, includeWires: boolean) => void
  readonly onSetBreakerClosed: (breakerId: string, closed: boolean) => void
  readonly onSetSwitchPressed: (switchId: string, pressed: boolean) => void
  readonly onSetMotorBridge: (motorId: string, bridge: MotorBridgeMode) => void
  readonly onSetMotorLoadTorque: (motorId: string, torqueNm: number) => void
  readonly onToggleMotorBox: (motorId: string) => void
  readonly onSetTimerConfig: (
    timerId: string,
    patch: Partial<{ mode: 'ON_DELAY' | 'OFF_DELAY'; delaySeconds: number }>,
  ) => void
  readonly onSetThermalConfig: (
    relayId: string,
    patch: Partial<{ ratedCurrentAmps: number; resetMode: 'H' | 'A' }>,
  ) => void
  readonly onTriggerThermalTest: (relayId: string) => void
  readonly onResetThermalRelay: (relayId: string) => void
  readonly onSetVfdParams: (vfdId: string, patch: Partial<VfdParameters>) => void
  readonly onSetVfdExternal: (
    vfdId: string,
    inputs: Partial<{ stf: boolean; str: boolean; rh: boolean; rm: boolean; rl: boolean }>,
  ) => void
  readonly onSetVfdPu: (
    vfdId: string,
    cmd: Partial<{ run: boolean; reverse: boolean; freqHz: number }>,
  ) => void
  readonly onSelectMountDevice: (item: MountableCatalogDevice | null) => void
  readonly onQuickAutoMount: (item: MountableCatalogDevice) => void
  readonly onRemoveComponent: (componentId: string) => void
  readonly onTerminalClick: (item: KeyboardFocusItem) => void
  readonly onWireClick: (wireId: string) => void
  readonly onWireHover: (wireId: string | null) => void
  readonly onSetMeterRange: (range: MultimeterMode) => void
  readonly onSetRedProbe: (key: string | null) => void
  readonly onSetBlackProbe: (key: string | null) => void
  readonly onToggleProbePinned: () => void
  readonly onResetMultimeterFuse: () => void
  readonly onSelectClampWire: (wireId: string) => void
  readonly onSelectTachoMotor: (motorId: string) => void
  readonly onVoltageTestTerminal: (key: string) => void
  readonly onInjectRandomFault: () => void
  readonly onUnlockEncryptedExam: (passphrase: string) => Promise<void>
  readonly onRepairFaultTarget: (targetId: string) => Promise<void>
  readonly onSubmitTroubleshootingTicket: (
    diagnoses: readonly TroubleshootingDiagnosisItem[],
  ) => Promise<TroubleshootingScoreReport>
  readonly onExportEncryptedExam: (projectWithBundle: PlcProject) => Promise<void>
  readonly onOpenPedia: (pediaId?: string) => void
  readonly onNotice: (notice: InlineBannerNotice) => void
  // P3 PLC Gateway, Free I/O & Built-in HMI callbacks
  readonly plcConfig: PlcConnectionConfig
  readonly onUpdatePlcConfig: (patch: Partial<PlcConnectionConfig>) => void
  readonly onSelectDriver: (driver: PlcDriverKind) => void
  readonly onSwitchAutomationScene: (sceneId: BenchmarkAutomationSceneId) => void
  readonly onConnectSidecar: () => Promise<void>
  readonly onConnectMockExternal: (cpuRunning: boolean) => Promise<void>
  readonly onToggleMockCpuRun: (running: boolean) => Promise<void>
  readonly onSimulateExternalCrash: () => Promise<void>
  readonly onDisconnectToBuiltin: () => Promise<void>
  readonly onToggleBuiltinRun: (running: boolean) => void
  readonly onResetAutomationScene: () => void
  readonly onSetSimSpeed: (speed: SimSpeedMultiplier) => void
  readonly onSetOperatorControl: (controlId: string, value: number | boolean) => void
  readonly onApplyRecommendedTemplate: (
    brand: PlcBrand,
    profile: 'SIMULATOR' | 'PHYSICAL_PLC',
    mitsuArea?: 'M' | 'X_EXT',
  ) => void
  readonly onOpenIoModal: () => void
  readonly onOpenHmiModal: () => void
}

export function WorkbenchInspectorTabs(props: WorkbenchInspectorTabsProps) {
  const {
    drawerTab,
    activeProject,
    activeFilePath,
    simSnap,
    terminals,
    focusedAnchor,
    constructionMode,
    meterRange,
    meterReading,
  } = props

  const [termFilter, setTermFilter] = useState('')
  const [selectedMountId, setSelectedMountId] = useState(MOUNTABLE_CABINET_CATALOG[3]!.catalogId)

  // Troubleshooting tab state (answers NEVER live in React state!)
  const [examPassphrase, setExamPassphrase] = useState('')
  const [suspectTargetId, setSuspectTargetId] = useState('')
  const [suspectKind, setSuspectKind] = useState<FaultDecoratorKind>('OPEN_CIRCUIT')
  const [diagnoses, setDiagnoses] = useState<TroubleshootingDiagnosisItem[]>([])
  const [scoreReport, setScoreReport] = useState<TroubleshootingScoreReport | null>(null)

  // Teacher exam authoring state
  const [teacherFaults, setTeacherFaults] = useState<FaultDecorator[]>([])
  const [teacherTargetId, setTeacherTargetId] = useState('')
  const [teacherKind, setTeacherKind] = useState<FaultDecoratorKind>('OPEN_CIRCUIT')
  const [teacherPassphrase, setTeacherPassphrase] = useState('')

  const filteredTerminals = useMemo(() => {
    const q = termFilter.trim().toLowerCase()
    if (!q) return terminals
    return terminals.filter((t) => t.label.toLowerCase().includes(q) || t.id.toLowerCase().includes(q))
  }, [terminals, termFilter])

  const suspectTargetOptions = useMemo(() => {
    const opts: { id: string; label: string }[] = []
    for (const w of simSnap?.wireInstances ?? activeProject.wires) {
      opts.push({
        id: w.id,
        label: `导线 ${w.id} (${w.fromComponentId}:${w.fromTerminalId}→${w.toComponentId}:${w.toTerminalId})`,
      })
    }
    for (const d of simSnap?.devices ?? []) {
      if (d.kind === 'THREE_PHASE_SOURCE') continue
      opts.push({ id: d.id, label: `元器件 ${d.designator} (${d.id})` })
      if (d.kind === 'CONTACTOR' || d.kind === 'RELAY' || d.kind === 'TIMER_RELAY') {
        opts.push({ id: `${d.id}:A1`, label: `端子 ${d.designator}:A1` })
        opts.push({ id: `${d.id}:13-14`, label: `触点 ${d.designator}:13-14` })
        opts.push({ id: `${d.id}:21-22`, label: `触点 ${d.designator}:21-22` })
      }
      if (d.kind === 'THERMAL_RELAY') {
        opts.push({ id: `${d.id}:95-96`, label: `常闭触点 ${d.designator}:95-96` })
      }
    }
    return opts
  }, [simSnap?.wireInstances, simSnap?.devices, activeProject.wires])

  const effectiveSuspectTarget = suspectTargetId || suspectTargetOptions[0]?.id || ''
  const effectiveTeacherTarget = teacherTargetId || suspectTargetOptions[0]?.id || ''

  const wiresList: readonly WireInstance[] = simSnap?.wireInstances ?? activeProject.wires
  const breakers = Object.values(simSnap?.breakers ?? {})
  const motors = Object.values(simSnap?.motors ?? {})
  const timers = Object.values(simSnap?.timers ?? {})
  const thermals = Object.values(simSnap?.thermalRelays ?? {})
  const vfds = Object.values(simSnap?.vfds ?? {})
  const contactors = Object.values(simSnap?.contactors ?? {})
  const lamps = Object.values(simSnap?.lamps ?? {})
  const switches = (simSnap?.devices ?? []).filter(
    (d) => d.kind === 'PUSH_BUTTON' || d.kind === 'SELECTOR_SWITCH' || d.kind === 'LIMIT_SWITCH',
  )

  const handleAddDiagnosis = (): void => {
    if (!effectiveSuspectTarget) return
    setDiagnoses((prev) => [
      ...prev,
      { targetId: effectiveSuspectTarget, kind: suspectKind },
    ])
  }

  const handleSubmitTicket = async (): Promise<void> => {
    const report = await props.onSubmitTroubleshootingTicket(diagnoses)
    setScoreReport(report)
  }

  const handleExportExam = async (): Promise<void> => {
    if (teacherFaults.length === 0) {
      props.onNotice({
        severity: 'error',
        code: 'exam_no_faults',
        message: '请至少添加 1 个考核故障后再导出加密工程。',
      })
      return
    }
    if (teacherPassphrase.trim().length < 4) {
      props.onNotice({
        severity: 'error',
        code: 'exam_passphrase_short',
        message: '考核口令长度至少为 4 位。',
      })
      return
    }
    const encryptedFaults = await encryptFaultBundle(teacherFaults, teacherPassphrase.trim())
    const examProject: PlcProject = {
      ...activeProject,
      name: `${activeProject.name} [加密考核包]`,
      wires: [...wiresList],
      faults: [],
      encryptedFaults,
    }
    await props.onExportEncryptedExam(examProject)
  }

  if (drawerTab === 'task') {
    const selectedMountItem =
      MOUNTABLE_CABINET_CATALOG.find((c) => c.catalogId === selectedMountId) ??
      MOUNTABLE_CABINET_CATALOG[0]!

    return (
      <>
        {/* 1. Lab Switcher & Reference Wiring */}
        <div className="drawer-section">
          <h3 className="panel-heading">实训项目与接线模板</h3>
          <div className="wb-row-gap">
            <select
              aria-label="切换电气实训项目"
              className="wb-select"
              value={activeProject.sceneId}
              onChange={(e) => props.onSwitchLab(e.target.value, true)}
            >
              {ELECTRICAL_LABS.map((lab) => (
                <option key={lab.id} value={lab.id}>
                  {lab.id} · {lab.title}
                </option>
              ))}
              <option value="VFD-BENCH">VFD-BENCH · 通用变频器多段速调试台</option>
            </select>
          </div>
          <div className="wb-btn-pair">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => props.onSwitchLab(activeProject.sceneId, false)}
            >
              清空导线自主接线
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => props.onSwitchLab(activeProject.sceneId, true)}
            >
              载入标准接线
            </button>
          </div>
          <dl className="kv-list">
            <dt>电源状态</dt>
            <dd className="mono">
              {simSnap?.mainPowerEnergized ? '合闸带电 (380/220V)' : '已断电安全'}
            </dd>
            <dt>元件 / 导线</dt>
            <dd className="tabular mono">
              {activeProject.components.length} 件 / {wiresList.length} 根
            </dd>
            <dt>存档</dt>
            <dd title={activeFilePath ?? '未保存草稿'}>{activeFilePath ?? '未保存草稿'}</dd>
          </dl>
        </div>

        {/* 2. Live Cabinet Operators (QF / SB / KM / HL / M1) */}
        <div className="drawer-section">
          <h3 className="panel-heading">柜面操控与运行状态</h3>
          {breakers.map((b) => (
            <div key={b.id} className="wb-op-row">
              <span className="mono wb-op-label">
                {b.id.toUpperCase()} {b.tripped ? '(脱扣!)' : b.closed ? '合闸' : '分闸'}
              </span>
              <button
                type="button"
                className={`btn btn-sm ${b.closed ? 'btn-danger' : 'btn-primary'}`}
                onClick={() => props.onSetBreakerClosed(b.id, !b.closed)}
              >
                {b.closed ? '拉闸断电' : '合闸上电'}
              </button>
            </div>
          ))}

          {switches.length > 0 && (
            <div className="wb-sb-grid">
              {switches.map((sw) => {
                const pressed = Boolean(simSnap?.switchesPressed[sw.id])
                return (
                  <button
                    key={sw.id}
                    type="button"
                    className={`wb-sb-btn mono ${pressed ? 'wb-sb-pressed' : ''}`}
                    onPointerDown={() => props.onSetSwitchPressed(sw.id, true)}
                    onPointerUp={() => props.onSetSwitchPressed(sw.id, false)}
                    onPointerLeave={() => pressed && props.onSetSwitchPressed(sw.id, false)}
                    title={`按住触发 ${sw.designator}（常闭断开 / 常开闭合）`}
                  >
                    {sw.designator} {pressed ? '●' : '○'}
                  </button>
                )
              })}
            </div>
          )}

          {(contactors.length > 0 || lamps.length > 0) && (
            <div className="wb-chip-wrap">
              {contactors.map((km) => (
                <span
                  key={km.id}
                  className={`wb-status-chip mono ${km.energized ? 'wb-chip-on' : ''}`}
                >
                  {km.id.toUpperCase()} {km.energized ? '吸合' : '释放'} ({Math.round(km.coilVoltageV)}V)
                </span>
              ))}
              {lamps.map((hl) => (
                <span
                  key={hl.id}
                  className={`wb-status-chip mono ${hl.lit ? 'wb-chip-on' : ''}`}
                >
                  {hl.id.toUpperCase()} {hl.lit ? '亮灯' : '灭'}
                </span>
              ))}
            </div>
          )}

          {motors.map((m) => (
            <div key={m.id} className="wb-device-card">
              <div className="wb-op-row">
                <span className="mono wb-op-label">
                  {m.id.toUpperCase()} · {Math.round(m.rpm)} rpm{' '}
                  {m.direction === 1 ? '正转' : m.direction === -1 ? '反转' : '停转'}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => props.onToggleMotorBox(m.id)}
                >
                  {props.motorBoxOpenIds.has(m.id) ? '合盖' : '开接线盒'}
                </button>
              </div>
              {m.phaseLossDetected && (
                <p className="wb-warn-text">警告：检测到缺相堵转！请立即断电排查主回路。</p>
              )}
              <div className="wb-inline-field">
                <span>连片</span>
                <div className="segmented-row">
                  {(['Y', 'DELTA', 'NONE'] as const).map((br) => (
                    <button
                      key={br}
                      type="button"
                      className="seg-btn"
                      aria-pressed={m.bridge === br}
                      onClick={() => props.onSetMotorBridge(m.id, br)}
                    >
                      {br === 'Y' ? 'Y 星' : br === 'DELTA' ? '△ 角' : '无连片'}
                    </button>
                  ))}
                </div>
              </div>
              <label className="wb-slider-row">
                <span>负载转矩</span>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={0.5}
                  value={m.loadTorqueNm}
                  onChange={(e) => props.onSetMotorLoadTorque(m.id, Number(e.target.value))}
                />
                <span className="mono tabular">{m.loadTorqueNm.toFixed(1)} N·m</span>
              </label>
            </div>
          ))}
        </div>

        {/* 3. Device Parameters (VFD / KT / FR) */}
        {(vfds.length > 0 || timers.length > 0 || thermals.length > 0) && (
          <div className="drawer-section">
            <h3 className="panel-heading">器件参数整定（VFD / KT / FR）</h3>

            {timers.map((kt) => (
              <div key={kt.id} className="wb-device-card">
                <div className="wb-op-row">
                  <span className="mono wb-op-label">
                    {kt.id.toUpperCase()} · {kt.elapsedSeconds.toFixed(1)}/{kt.delaySeconds.toFixed(1)}s
                  </span>
                  <span className={`wb-status-chip mono ${kt.upIndicatorOn ? 'wb-chip-on' : ''}`}>
                    UP {kt.upIndicatorOn ? 'ON' : 'OFF'}
                  </span>
                </div>
                <div className="wb-btn-pair">
                  <select
                    aria-label={`${kt.id} 延时模式`}
                    className="wb-select"
                    value={kt.mode}
                    onChange={(e) =>
                      props.onSetTimerConfig(kt.id, {
                        mode: e.target.value as 'ON_DELAY' | 'OFF_DELAY',
                      })
                    }
                  >
                    <option value="ON_DELAY">通电延时</option>
                    <option value="OFF_DELAY">断电延时</option>
                  </select>
                  <input
                    type="number"
                    min={0.5}
                    max={60}
                    step={0.5}
                    className="wb-num-input mono"
                    value={kt.delaySeconds}
                    aria-label={`${kt.id} 延时秒数`}
                    onChange={(e) =>
                      props.onSetTimerConfig(kt.id, { delaySeconds: Number(e.target.value) || 1 })
                    }
                  />
                </div>
              </div>
            ))}

            {thermals.map((fr) => (
              <div key={fr.id} className="wb-device-card">
                <div className="wb-op-row">
                  <span className="mono wb-op-label">
                    {fr.id.toUpperCase()} · 热积累 {Math.min(100, Math.round(fr.heatRatio * 100))}%
                  </span>
                  <span className={`wb-status-chip mono ${fr.tripped ? 'wb-chip-err' : ''}`}>
                    {fr.tripped ? '已脱扣' : '正常'}
                  </span>
                </div>
                <div className="wb-btn-pair">
                  <label className="wb-mini-label">
                    <span>I_set(A)</span>
                    <input
                      type="number"
                      min={0.5}
                      max={32}
                      step={0.5}
                      className="wb-num-input mono"
                      value={fr.ratedCurrentAmps}
                      onChange={(e) =>
                        props.onSetThermalConfig(fr.id, {
                          ratedCurrentAmps: Number(e.target.value) || 4.5,
                        })
                      }
                    />
                  </label>
                  <select
                    aria-label={`${fr.id} 复位模式`}
                    className="wb-select"
                    value={fr.resetMode}
                    onChange={(e) =>
                      props.onSetThermalConfig(fr.id, { resetMode: e.target.value as 'H' | 'A' })
                    }
                  >
                    <option value="H">H 手动复位</option>
                    <option value="A">A 自动复位</option>
                  </select>
                </div>
                <div className="wb-btn-pair">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => props.onTriggerThermalTest(fr.id)}
                  >
                    TEST 拨钮
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => props.onResetThermalRelay(fr.id)}
                  >
                    RESET 复位
                  </button>
                </div>
              </div>
            ))}

            {vfds.map((vfd) => (
              <div key={vfd.id} className="wb-device-card">
                <div className="wb-op-row">
                  <span className="mono wb-op-label">
                    {vfd.id.toUpperCase()} · {vfd.outputFreqHz.toFixed(1)} Hz
                  </span>
                  <span className={`wb-status-chip mono ${vfd.powered ? 'wb-chip-on' : ''}`}>
                    {vfd.powered ? '上电就绪' : '待机'}
                  </span>
                </div>
                <div className="wb-vfd-grid">
                  {(['P1', 'P2', 'P4', 'P5', 'P6', 'P7', 'P8'] as const).map((k) => (
                    <label key={k} className="wb-mini-label">
                      <span className="mono">{k}</span>
                      <input
                        type="number"
                        step={k === 'P7' || k === 'P8' ? 0.5 : 1}
                        className="wb-num-input mono"
                        value={vfd.params[k]}
                        onChange={(e) =>
                          props.onSetVfdParams(vfd.id, { [k]: Number(e.target.value) || 0 })
                        }
                      />
                    </label>
                  ))}
                  <label className="wb-mini-label">
                    <span className="mono">P79</span>
                    <select
                      className="wb-select mono"
                      value={vfd.params.P79}
                      onChange={(e) =>
                        props.onSetVfdParams(vfd.id, {
                          P79: Number(e.target.value) as 0 | 1 | 2 | 3,
                        })
                      }
                    >
                      <option value={0}>0 PU/EXT</option>
                      <option value={1}>1 PU</option>
                      <option value={2}>2 EXT</option>
                      <option value={3}>3 组合</option>
                    </select>
                  </label>
                </div>
                <div className="wb-btn-pair">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => props.onSetVfdPu(vfd.id, { run: true, reverse: false })}
                  >
                    PU 启动
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => props.onSetVfdPu(vfd.id, { run: false })}
                  >
                    PU 停机
                  </button>
                </div>
                <div className="wb-sb-grid">
                  {(
                    [
                      ['stf', 'STF'],
                      ['str', 'STR'],
                      ['rh', 'RH'],
                      ['rm', 'RM'],
                      ['rl', 'RL'],
                    ] as const
                  ).map(([field, label]) => (
                    <button
                      key={field}
                      type="button"
                      className="btn btn-sm mono"
                      onPointerDown={() => props.onSetVfdExternal(vfd.id, { [field]: true })}
                      onPointerUp={() => props.onSetVfdExternal(vfd.id, { [field]: false })}
                      title={`按住闭合外部端子 ${label}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 4. DIN35 Rail Assembly */}
        <div className="drawer-section">
          <h3 className="panel-heading">DIN35 导轨装调（5mm 步进防重叠）</h3>
          <div className="wb-row-gap">
            <select
              aria-label="选择待安装元器件"
              className="wb-select"
              value={selectedMountId}
              onChange={(e) => setSelectedMountId(e.target.value)}
            >
              {MOUNTABLE_CABINET_CATALOG.map((item) => (
                <option key={item.catalogId} value={item.catalogId}>
                  {item.name} ({Math.round(item.widthM * 1000)}mm)
                </option>
              ))}
            </select>
          </div>
          <div className="wb-btn-pair">
            <button
              type="button"
              className={`btn btn-sm ${props.pendingMountDevice ? 'btn-primary' : ''}`}
              onClick={() =>
                props.onSelectMountDevice(props.pendingMountDevice ? null : selectedMountItem)
              }
            >
              {props.pendingMountDevice ? '取消 3D 落位' : '3D 导轨选点落位'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => props.onQuickAutoMount(selectedMountItem)}
            >
              自动空位安装
            </button>
          </div>
          <div className="wb-compact-list">
            {activeProject.components
              .filter((c) => c.id !== 'src')
              .map((c) => (
                <div key={c.id} className="wb-list-item">
                  <span className="mono">
                    {c.designator} · {c.catalogId}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => props.onRemoveComponent(c.id)}
                    title="断电且无关联导线时可卸下"
                  >
                    拆卸
                  </button>
                </div>
              ))}
          </div>
        </div>

        {/* 5. Bidirectional Terminals & Active Wires */}
        <div className="drawer-section">
          <h3 className="panel-heading">
            三维端子定位（<span className="mono">{terminals.length}</span>）
          </h3>
          <input
            type="text"
            className="wb-text-input"
            placeholder="过滤端子如 KM1 / A1 / U1..."
            value={termFilter}
            onChange={(e) => setTermFilter(e.target.value)}
          />
          <div className="anchor-row-list">
            {filteredTerminals.slice(0, 48).map((item) => {
              const isFocused = focusedAnchor?.id === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`anchor-row-btn ${isFocused ? 'anchor-row-active' : ''}`}
                  onClick={() => props.onTerminalClick(item)}
                >
                  <span className="mono">{item.label}</span>
                  <span style={{ fontSize: '11px' }}>
                    {props.activeTool === 'wire'
                      ? '接线'
                      : props.activeTool === 'screwdriver'
                        ? '紧固'
                        : props.activeTool === 'probe'
                          ? '验电'
                          : isFocused
                            ? '焦点'
                            : '定位'}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="drawer-section">
          <h3 className="panel-heading">
            柜内导线清单（<span className="mono">{wiresList.length}</span>）
          </h3>
          <div className="wb-compact-list">
            {wiresList.map((w) => {
              const tel = simSnap?.wires[w.id]
              return (
                <div
                  key={w.id}
                  className="wb-list-item"
                  onMouseEnter={() => props.onWireHover(w.id)}
                  onMouseLeave={() => props.onWireHover(null)}
                >
                  <span className="mono wb-wire-label" title={w.labelTube || w.id}>
                    {w.fromComponentId}:{w.fromTerminalId}→{w.toComponentId}:{w.toTerminalId}
                    {w.labelTube ? ` [${w.labelTube}]` : ''}
                  </span>
                  <div className="wb-wire-badges">
                    {!w.screwTightened && (
                      <span className="wb-badge-warn" title="规范施工档下须用螺丝刀紧固端子">
                        未紧固
                      </span>
                    )}
                    {tel?.overcurrent && <span className="wb-badge-err">过流</span>}
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => props.onWireClick(w.id)}
                      title="使用剪线钳拆除此导线"
                    >
                      拆线
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="drawer-section">
          <h3 className="panel-heading">录屏设置</h3>
          <dl className="kv-list">
            <dt>写入周期</dt>
            <dd className="mono">2000 ms</dd>
            <dt>已写体积</dt>
            <dd className="mono">{(props.recordingBytes / (1024 * 1024)).toFixed(2)} MiB</dd>
            <dt>点击波纹</dt>
            <dd>
              <button type="button" className="btn btn-sm" onClick={props.onToggleClickRipple}>
                {props.clickRippleEnabled ? '开启' : '关闭'}
              </button>
            </dd>
          </dl>
        </div>
      </>
    )
  }

  if (drawerTab === 'meter') {
    const activeMeterMeta = METER_RANGES.find((r) => r.id === meterRange) ?? METER_RANGES[1]!
    const fuseBlown = Boolean(meterReading?.fuseBlown || simSnap?.audit.multimeterFuseBlown)
    return (
      <>
        <div className="drawer-section">
          <h3 className="panel-heading">数字万用表（DMM）</h3>
          <div className={`meter-lcd ${fuseBlown ? 'meter-lcd-err' : ''}`}>
            <span className="meter-lcd-mode">
              {fuseBlown
                ? '熔断保护 · 禁止带电测电阻'
                : `${activeMeterMeta.title}${meterReading?.continuityBeep ? ' · 蜂鸣导通' : ''}`}
            </span>
            <span className="meter-lcd-val mono" data-testid="dmm-lcd-value">
              {meterReading?.displayText ?? (meterRange === 'OFF' ? 'OFF' : '---.-')}
            </span>
          </div>

          {fuseBlown && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={props.onResetMultimeterFuse}
            >
              更换万用表熔断器并复位
            </button>
          )}

          <div className="segmented-row" role="group" aria-label="万用表量程">
            {METER_RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                className="seg-btn"
                aria-pressed={meterRange === r.id}
                onClick={() => props.onSetMeterRange(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>

          <div className="wb-probe-grid">
            <label className="wb-mini-label">
              <span>红表笔 (+)</span>
              <select
                aria-label="红表笔端子"
                className="wb-select mono"
                value={props.redProbeKey ?? ''}
                onChange={(e) => props.onSetRedProbe(e.target.value || null)}
              >
                <option value="">未搭接</option>
                {terminals.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="wb-mini-label">
              <span>黑表笔 (COM)</span>
              <select
                aria-label="黑表笔端子"
                className="wb-select mono"
                value={props.blackProbeKey ?? ''}
                onChange={(e) => props.onSetBlackProbe(e.target.value || null)}
              >
                <option value="">未搭接</option>
                {terminals.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="wb-btn-pair">
            <button
              type="button"
              className="btn btn-sm"
              disabled={!focusedAnchor}
              onClick={() => focusedAnchor && props.onSetRedProbe(focusedAnchor.id)}
            >
              焦点→红笔
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!focusedAnchor}
              onClick={() => focusedAnchor && props.onSetBlackProbe(focusedAnchor.id)}
            >
              焦点→黑笔
            </button>
            <button
              type="button"
              className={`btn btn-sm ${props.probePinned ? 'btn-primary' : ''}`}
              onClick={props.onToggleProbePinned}
            >
              {props.probePinned ? '已夹持' : '夹持锁定'}
            </button>
          </div>
        </div>

        <div className="drawer-section">
          <h3 className="panel-heading">钳形电流表 / 转速表 / 验电笔</h3>
          <label className="wb-mini-label">
            <span>钳形表卡测导线</span>
            <select
              aria-label="钳形表导线选择"
              className="wb-select mono"
              value={props.clampWireId}
              onChange={(e) => props.onSelectClampWire(e.target.value)}
            >
              <option value="">选择导线...</option>
              {wiresList.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.fromComponentId}:{w.fromTerminalId}→{w.toComponentId}:{w.toTerminalId}
                </option>
              ))}
            </select>
          </label>
          <dl className="kv-list">
            <dt>钳表有效值</dt>
            <dd className="mono tabular">{props.clampAmps.toFixed(2)} A</dd>
          </dl>

          <label className="wb-mini-label">
            <span>光电转速表目标电机</span>
            <select
              aria-label="转速表电机选择"
              className="wb-select mono"
              value={props.tachoMotorId}
              onChange={(e) => props.onSelectTachoMotor(e.target.value)}
            >
              {motors.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          <dl className="kv-list">
            <dt>实测转速</dt>
            <dd className="mono tabular">{Math.round(props.tachoRpm)} rpm</dd>
            <dt>验电笔氖管</dt>
            <dd className="mono">
              {props.voltageProbeKey
                ? `${props.voltageProbeKey} · ${props.voltageProbeLit ? '亮灯 (≥50V)' : '熄灭'}`
                : '选用验电笔点击端子'}
            </dd>
          </dl>
          {focusedAnchor && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => props.onVoltageTestTerminal(focusedAnchor.id)}
            >
              验电笔测试焦点端子 ({focusedAnchor.label})
            </button>
          )}
        </div>
      </>
    )
  }

  if (drawerTab === 'fault') {
    const audit = simSnap?.audit
    return (
      <>
        <div className="drawer-section">
          <h3 className="panel-heading">实训与考核排故</h3>
          <dl className="kv-list">
            <dt>考核题数</dt>
            <dd className="mono tabular">{audit?.totalFaultCount ?? 0} 处（答案隔离于 Worker）</dd>
            <dt>作业规范</dt>
            <dd>{constructionMode === 'strict' ? '规范施工档' : '高效联调档'}</dd>
            <dt>安全违章</dt>
            <dd className="mono tabular">{audit?.liveSafetyViolationCount ?? 0} 次</dd>
            <dt>带电复测</dt>
            <dd>{audit?.hasPostEditMeasurement ? '已完成验证测量' : '修复后须带电测量验证'}</dd>
          </dl>

          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={audit ? !audit.canInjectPracticeFault : Boolean(activeProject.encryptedFaults)}
            title={
              audit && !audit.canInjectPracticeFault
                ? '教师加密考核会话进行中，禁止随机练习覆盖考题或清空违章'
                : undefined
            }
            onClick={props.onInjectRandomFault}
          >
            {audit && !audit.canInjectPracticeFault
              ? '教师考核已锁定（禁止练习覆盖）'
              : '随机注入 1 处实训隐藏故障'}
          </button>

          {activeProject.encryptedFaults && (
            <div className="wb-device-card">
              <p className="wb-mini-title">检测到加密考核包（PBKDF2 + AES-256-GCM）</p>
              <div className="wb-btn-pair">
                <input
                  type="password"
                  className="wb-text-input"
                  placeholder="输入教师考核口令"
                  value={examPassphrase}
                  onChange={(e) => setExamPassphrase(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => void props.onUnlockEncryptedExam(examPassphrase)}
                >
                  解锁
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="drawer-section">
          <h3 className="panel-heading">学生排故工单与断电修复</h3>
          <label className="wb-mini-label">
            <span>疑似故障点</span>
            <select
              aria-label="疑似故障目标"
              className="wb-select mono"
              value={effectiveSuspectTarget}
              onChange={(e) => setSuspectTargetId(e.target.value)}
            >
              {suspectTargetOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="wb-mini-label">
            <span>故障类型判定</span>
            <select
              aria-label="故障类型判定"
              className="wb-select"
              value={suspectKind}
              onChange={(e) => setSuspectKind(e.target.value as FaultDecoratorKind)}
            >
              {(Object.keys(FAULT_KIND_LABELS) as FaultDecoratorKind[]).map((k) => (
                <option key={k} value={k}>
                  {FAULT_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>

          <div className="wb-btn-pair">
            <button type="button" className="btn btn-sm" onClick={handleAddDiagnosis}>
              加入诊断清单
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                effectiveSuspectTarget && void props.onRepairFaultTarget(effectiveSuspectTarget)
              }
            >
              断电修复该目标
            </button>
          </div>

          {diagnoses.length > 0 && (
            <div className="wb-compact-list">
              {diagnoses.map((d, idx) => (
                <div key={`${d.targetId}-${d.kind}-${idx}`} className="wb-list-item">
                  <span className="mono">
                    {d.targetId} · {d.kind}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setDiagnoses((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    删
                  </button>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={!audit?.canSubmitTicket}
            onClick={() => void handleSubmitTicket()}
          >
            {audit?.examLocked
              ? '请先输入教师口令解锁考核题包'
              : !audit?.canSubmitTicket
                ? '当前无待排查故障（请先注入或解锁）'
                : '提交排故工单（Kernel 权威评分）'}
          </button>

          {scoreReport && (
            <div className="wb-score-card" data-testid="troubleshooting-score-card">
              <div className="wb-op-row">
                <strong className="mono">得分 {scoreReport.score} / 100</strong>
                <span className={scoreReport.passed ? 'wb-badge-ok' : 'wb-badge-err'}>
                  {scoreReport.passed ? '通过' : '未通过'}
                </span>
              </div>
              <dl className="kv-list">
                <dt>定位命中</dt>
                <dd className="mono">
                  {scoreReport.hitCount}/{scoreReport.totalFaults} ({Math.round(scoreReport.hitRate * 100)}%)
                </dd>
                <dt>误换扣分</dt>
                <dd className="mono">-{scoreReport.misreplacedPenalty}</dd>
                <dt>违章扣分</dt>
                <dd className="mono">-{scoreReport.safetyViolationPenalty}</dd>
              </dl>
            </div>
          )}
        </div>

        <details className="drawer-section wb-teacher-box">
          <summary className="panel-heading">教师加密考卷出题（PBKDF2+AES-256-GCM）</summary>
          <div className="wb-row-gap" style={{ marginTop: '6px' }}>
            <select
              aria-label="教师设障目标"
              className="wb-select mono"
              value={effectiveTeacherTarget}
              onChange={(e) => setTeacherTargetId(e.target.value)}
            >
              {suspectTargetOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <select
              aria-label="教师设障类型"
              className="wb-select"
              value={teacherKind}
              onChange={(e) => setTeacherKind(e.target.value as FaultDecoratorKind)}
            >
              {(Object.keys(FAULT_KIND_LABELS) as FaultDecoratorKind[]).map((k) => (
                <option key={k} value={k}>
                  {FAULT_KIND_LABELS[k]}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                if (!effectiveTeacherTarget) return
                setTeacherFaults((prev) => [
                  ...prev,
                  {
                    id: `exam_f_${prev.length + 1}`,
                    targetId: effectiveTeacherTarget,
                    kind: teacherKind,
                  },
                ])
              }}
            >
              添加考核故障（已设 {teacherFaults.length} 项）
            </button>
            <input
              type="password"
              className="wb-text-input"
              placeholder="设置加密考核口令 (≥4位)"
              value={teacherPassphrase}
              onChange={(e) => setTeacherPassphrase(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => void handleExportExam()}
            >
              导出加密考核 .plcproj
            </button>
          </div>
        </details>
      </>
    )
  }

  if (drawerTab === 'pedia') {
    const mountedPediaIds = Array.from(
      new Set(activeProject.components.map((c) => resolvePediaIdForCatalogId(c.catalogId))),
    )
    const mountedEntries = mountedPediaIds
      .map((id) => DEVICE_PEDIA_CATALOG.find((e) => e.id === id))
      .filter((e): e is NonNullable<typeof e> => Boolean(e))

    return (
      <>
        <div className="drawer-section">
          <h3 className="panel-heading">当前实训柜元器件拆解</h3>
          <div className="wb-compact-list">
            {mountedEntries.map((entry) => (
              <div key={entry.id} className="wb-list-item">
                <span>
                  <strong className="mono">{entry.gbSymbol}</strong> · {entry.name}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => props.onOpenPedia(entry.id)}
                >
                  {hasInstalledPediaModel(entry.id) ? '3D 拆解' : '查阅'}
                </button>
              </div>
            ))}
          </div>
          <dl className="kv-list" style={{ marginTop: '6px' }}>
            <dt>百科总量</dt>
            <dd className="tabular mono">
              {DEVICE_PEDIA_FAMILIES.length} 大类 · {DEVICE_PEDIA_CATALOG.length} 种
            </dd>
          </dl>
        </div>
        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => props.onOpenPedia(mountedEntries[0]?.id ?? 'contactor-ac')}
        >
          打开 3D 元器件拆解百科
        </button>
      </>
    )
  }

  // PLC tab (P3 Gateway, Free I/O, Built-in Soft PLC & HMI launcher)
  return (
    <PlcGatewayTab
      activeProject={activeProject}
      simSnap={simSnap}
      plcConfig={props.plcConfig}
      onUpdatePlcConfig={props.onUpdatePlcConfig}
      onSelectDriver={props.onSelectDriver}
      onSwitchAutomationScene={props.onSwitchAutomationScene}
      onConnectSidecar={props.onConnectSidecar}
      onConnectMockExternal={props.onConnectMockExternal}
      onToggleMockCpuRun={props.onToggleMockCpuRun}
      onSimulateExternalCrash={props.onSimulateExternalCrash}
      onDisconnectToBuiltin={props.onDisconnectToBuiltin}
      onToggleBuiltinRun={props.onToggleBuiltinRun}
      onResetAutomationScene={props.onResetAutomationScene}
      onSetSimSpeed={props.onSetSimSpeed}
      onSetOperatorControl={props.onSetOperatorControl}
      onApplyRecommendedTemplate={props.onApplyRecommendedTemplate}
      onOpenIoModal={props.onOpenIoModal}
      onOpenHmiModal={props.onOpenHmiModal}
    />
  )
}
