import { useMemo, useState } from 'react'
import {
  resolveDriverIoProfile,
  UPI_BYTE_LENGTH,
  type PlcBrand,
  type PlcConnectionConfig,
  type PlcDriverKind,
  type PlcProject,
} from '@plc-sim/core'
import {
  BENCHMARK_AUTOMATION_SCENE_IDS,
  getBenchmarkSceneDefinition,
  isBenchmarkAutomationSceneId,
  type BenchmarkAutomationSceneId,
  type SimSpeedMultiplier,
} from '@plc-sim/sim-worker'
import { AUTOMATION_SCENES, buildPlcOfflineTemplatePackage } from '@plc-sim/training-packs'
import type { SerializedCircuitSnapshot } from '../../worker/sim-protocol'

function downloadTemplateArtifact(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export interface PlcGatewayTabProps {
  readonly activeProject: PlcProject
  readonly simSnap: SerializedCircuitSnapshot | null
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

const DRIVER_OPTIONS: readonly { id: PlcDriverKind; label: string; hint: string }[] = [
  { id: 'BUILTIN_IEC', label: '内置教学软 PLC (IEC 61131-3 ST)', hint: '零外部软件，开放 1x/2x/5x 加速' },
  { id: 'SIEMENS_PLCSIM', label: '西门子 TIA 仿真 (PLCSIM / NetToPLCSim)', hint: 'S7-1500 Adv 或 S7-1200 G1 桥接' },
  { id: 'SIEMENS_S7_TCP', label: '西门子真实 PLC 以太网 (S7NetPlus)', hint: '实体 S7-1200/1500/200 SMART' },
  { id: 'MITSUBISHI_GX_SIM2', label: '三菱 GX Simulator2 (MX v5 x64 / v4 x86 STA)', hint: '自动探测 64/32 位 MX Component' },
  { id: 'MITSUBISHI_MC_TCP', label: '三菱真实 PLC 以太网 (MC 3E / Modbus TCP)', hint: '实体 FX5U / FX3U-ENET / Q' },
]

function connectionBadge(
  driver: PlcDriverKind,
  state: string,
  builtinRunning: boolean,
  rttUs: number,
): { label: string; tone: 'ok' | 'warn' | 'err' | 'idle' } {
  if (driver === 'BUILTIN_IEC') {
    return builtinRunning
      ? { label: '内置软 PLC 运行中', tone: 'ok' }
      : { label: '内置软 PLC 待命', tone: 'idle' }
  }
  switch (state) {
    case 'PlcRunSynced':
      return { label: `RUN · ${(rttUs / 1000).toFixed(1)} ms`, tone: 'ok' }
    case 'BridgeReady':
      return { label: '已连接 · 等待 CPU 切至 RUN', tone: 'warn' }
    case 'DisconnectedFrozen':
      return { label: '断线急停冻结 (DO/AO=0)', tone: 'err' }
    default:
      return { label: '未连接外部 PLC', tone: 'idle' }
  }
}

export function PlcGatewayTab(props: PlcGatewayTabProps) {
  const { activeProject, simSnap, plcConfig } = props
  const [showSource, setShowSource] = useState(false)
  const [showWatch, setShowWatch] = useState(false)

  const automation = simSnap?.automation ?? null
  const bridge = simSnap?.plcBridge
  const activeDriver = activeProject.driver
  const profile = useMemo(() => resolveDriverIoProfile(activeDriver), [activeDriver])
  const isExternal = activeDriver !== 'BUILTIN_IEC'
  const effectiveSpeed = Math.round((simSnap?.upiHeader.simSpeedPermille ?? 1000) / 1000)

  const sceneDef = automation ? getBenchmarkSceneDefinition(automation.sceneId) : null
  const badge = connectionBadge(
    bridge?.driver ?? activeDriver,
    bridge?.state ?? 'Configured',
    Boolean(automation?.builtinPlcRunning),
    bridge?.lastRttUs ?? simSnap?.upiHeader.sidecarRttUs ?? 0,
  )

  const benchmarkScenes = useMemo(
    () =>
      AUTOMATION_SCENES.filter((s) =>
        (BENCHMARK_AUTOMATION_SCENE_IDS as readonly string[]).includes(s.id),
      ),
    [],
  )

  const watchEntries = useMemo(
    () => Object.entries(automation?.builtinWatch ?? {}).slice(0, 24),
    [automation?.builtinWatch],
  )

  return (
    <>
      {/* 1. Automation Scene Switcher & Quick Entry to I/O + HMI */}
      <div className="drawer-section">
        <h3 className="panel-heading">自动化实训场景与离线模板（20 项全量）</h3>
        <select
          aria-label="切换自动化实训场景"
          className="wb-select"
          value={isBenchmarkAutomationSceneId(activeProject.sceneId) ? activeProject.sceneId : ''}
          onChange={(e) => {
            if (isBenchmarkAutomationSceneId(e.target.value)) {
              props.onSwitchAutomationScene(e.target.value)
            }
          }}
        >
          {!isBenchmarkAutomationSceneId(activeProject.sceneId) && (
            <option value="">当前为电工柜 ({activeProject.sceneId}) · 切至自动化场景...</option>
          )}
          {benchmarkScenes.map((s) => (
            <option key={s.id} value={s.id}>
              {s.id} · {s.title} {s.includesHmi ? '[含 HMI]' : ''}
            </option>
          ))}
        </select>

        <div className="wb-btn-pair">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={props.onOpenIoModal}
          >
            自由 I/O 映射台
          </button>
          <button
            type="button"
            className={`btn btn-sm ${sceneDef?.includesHmi ? 'btn-primary' : ''}`}
            onClick={props.onOpenHmiModal}
          >
            800×480 HMI 屏
          </button>
        </div>

        {automation && sceneDef && (
          <div className="wb-btn-pair" style={{ marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-sm"
              title="一键导出西门子博途 TIA Portal SCL 模板、变量表 CSV 与配置清单"
              onClick={() => {
                const pkg = buildPlcOfflineTemplatePackage({
                  sceneId: sceneDef.id,
                  title: sceneDef.title,
                  brand: 'SIEMENS',
                  targetProfile: profile.brand === 'SIEMENS' ? profile.targetProfile : 'SIMULATOR',
                  ports: sceneDef.ports,
                  hmiBindings: sceneDef.hmiBindings,
                  demoStSource: sceneDef.demoStSource,
                })
                downloadTemplateArtifact(pkg.tagTableCsvFile.filename, pkg.tagTableCsvFile.content, pkg.tagTableCsvFile.mime)
                downloadTemplateArtifact(pkg.programFile.filename, pkg.programFile.content, pkg.programFile.mime)
                downloadTemplateArtifact(pkg.setupChecklistFile.filename, pkg.setupChecklistFile.content, pkg.setupChecklistFile.mime)
              }}
            >
              导出博途 TIA 模板
            </button>
            <button
              type="button"
              className="btn btn-sm"
              title="一键导出三菱 GX Works2/3 ST 模板、八进制软元件注释 CSV 与配置清单"
              onClick={() => {
                const pkg = buildPlcOfflineTemplatePackage({
                  sceneId: sceneDef.id,
                  title: sceneDef.title,
                  brand: 'MITSUBISHI',
                  targetProfile: profile.brand === 'MITSUBISHI' ? profile.targetProfile : 'SIMULATOR',
                  ports: sceneDef.ports,
                  hmiBindings: sceneDef.hmiBindings,
                  demoStSource: sceneDef.demoStSource,
                })
                downloadTemplateArtifact(pkg.tagTableCsvFile.filename, pkg.tagTableCsvFile.content, pkg.tagTableCsvFile.mime)
                downloadTemplateArtifact(pkg.programFile.filename, pkg.programFile.content, pkg.programFile.mime)
                downloadTemplateArtifact(pkg.setupChecklistFile.filename, pkg.setupChecklistFile.content, pkg.setupChecklistFile.mime)
              }}
            >
              导出三菱 GX 模板
            </button>
          </div>
        )}
      </div>

      {/* 2. Honest 3-State PLC Connection & 5-Channel Driver Center */}
      <div className="drawer-section">
        <h3 className="panel-heading">五通道虚实 PLC 通讯中心</h3>

        <div className={`plc-state-strip plc-state-${badge.tone}`} data-testid="plc-connection-status">
          <span className="plc-state-dot" />
          <span className="mono">{badge.label}</span>
        </div>

        <label className="wb-mini-label">
          <span>通讯驱动通道</span>
          <select
            aria-label="PLC 通讯驱动通道"
            className="wb-select"
            value={activeDriver}
            onChange={(e) => props.onSelectDriver(e.target.value as PlcDriverKind)}
          >
            {DRIVER_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        {/* Physical PLC Hardware Overwrite Warning Banner (AC-6) */}
        {profile.isPhysicalPlc && (
          <div className="plc-template-alert" data-testid="physical-plc-template-banner">
            <p style={{ margin: '0 0 5px', fontSize: '11px', lineHeight: 1.4 }}>
              {profile.brand === 'SIEMENS'
                ? '真机防护提示：实体西门子 PLC 会周期清零板载 I0.0~I1.7 及 S7-1200 板载 IW64/IW66，建议一键套用免覆盖真机模板（DI=I10.0+，AI=IW96+）。'
                : '真机防护提示：实体三菱 FX PLC 会周期清零物理 X000~X017，建议虚拟输入偏移至 M100+ 或未插扩展 X100+。'}
            </p>
            <div className="wb-btn-pair">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => props.onApplyRecommendedTemplate(profile.brand, 'PHYSICAL_PLC', 'M')}
              >
                {profile.brand === 'SIEMENS' ? '套用 I10.0+ / IW96+' : '套用 M100+ 模板'}
              </button>
              {profile.brand === 'MITSUBISHI' && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => props.onApplyRecommendedTemplate('MITSUBISHI', 'PHYSICAL_PLC', 'X_EXT')}
                >
                  套用 X100+ 八进制
                </button>
              )}
            </div>
          </div>
        )}

        {/* Driver-specific connection parameters */}
        {(activeDriver === 'SIEMENS_PLCSIM' || activeDriver === 'SIEMENS_S7_TCP') && (
          <div className="wb-device-card">
            {activeDriver === 'SIEMENS_PLCSIM' && (
              <label className="wb-mini-label">
                <span>博途仿真机型通道</span>
                <select
                  className="wb-select"
                  value={plcConfig.plcsimVariant ?? 'S7_1200_G1_NETTOPLCSIM'}
                  onChange={(e) =>
                    props.onUpdatePlcConfig({
                      plcsimVariant: e.target.value as 'S7_1500_ADV' | 'S7_1200_G1_NETTOPLCSIM',
                    })
                  }
                >
                  <option value="S7_1200_G1_NETTOPLCSIM">S7-1200 (G1) · NetToPLCSim 桥接</option>
                  <option value="S7_1500_ADV">S7-1500 / 1200 G2 · PLCSIM Adv 直连</option>
                </select>
              </label>
            )}
            <div className="wb-btn-pair">
              <label className="wb-mini-label">
                <span>目标 IP</span>
                <input
                  type="text"
                  className="wb-text-input mono"
                  value={plcConfig.host ?? (activeDriver === 'SIEMENS_PLCSIM' ? '127.0.0.1' : '192.168.0.1')}
                  onChange={(e) => props.onUpdatePlcConfig({ host: e.target.value })}
                />
              </label>
              <label className="wb-mini-label">
                <span>Rack / Slot</span>
                <input
                  type="text"
                  className="wb-text-input mono"
                  value={`${plcConfig.rack ?? 0}/${plcConfig.slot ?? 1}`}
                  onChange={(e) => {
                    const [r, s] = e.target.value.split('/')
                    props.onUpdatePlcConfig({
                      rack: Number(r) || 0,
                      slot: Number(s) || 1,
                    })
                  }}
                />
              </label>
            </div>
          </div>
        )}

        {activeDriver === 'MITSUBISHI_GX_SIM2' && (
          <div className="wb-device-card">
            <label className="wb-mini-label">
              <span>MX Component 逻辑站号 (Station#)</span>
              <input
                type="number"
                min={1}
                max={1023}
                className="wb-num-input mono"
                value={plcConfig.logicalStationNumber ?? 1}
                onChange={(e) =>
                  props.onUpdatePlcConfig({ logicalStationNumber: Number(e.target.value) || 1 })
                }
              />
            </label>
          </div>
        )}

        {activeDriver === 'MITSUBISHI_MC_TCP' && (
          <div className="wb-device-card">
            <label className="wb-mini-label">
              <span>以太网协议</span>
              <select
                className="wb-select"
                value={plcConfig.mcProtocol ?? 'MC_3E'}
                onChange={(e) =>
                  props.onUpdatePlcConfig({ mcProtocol: e.target.value as 'MC_3E' | 'MODBUS_TCP' })
                }
              >
                <option value="MC_3E">MC 3E (SLMP Binary · 默认 5000)</option>
                <option value="MODBUS_TCP">Modbus TCP (默认 502)</option>
              </select>
            </label>
            <div className="wb-btn-pair">
              <label className="wb-mini-label">
                <span>PLC IP</span>
                <input
                  type="text"
                  className="wb-text-input mono"
                  value={plcConfig.host ?? '192.168.3.39'}
                  onChange={(e) => props.onUpdatePlcConfig({ host: e.target.value })}
                />
              </label>
              <label className="wb-mini-label">
                <span>端口</span>
                <input
                  type="number"
                  className="wb-num-input mono"
                  value={plcConfig.port ?? (plcConfig.mcProtocol === 'MODBUS_TCP' ? 502 : 5000)}
                  onChange={(e) => props.onUpdatePlcConfig({ port: Number(e.target.value) || 5000 })}
                />
              </label>
            </div>
          </div>
        )}

        {isExternal && (
          <>
            <div className="wb-btn-pair">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => void props.onConnectSidecar()}
              >
                连接本地 Sidecar
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void props.onConnectMockExternal(true)}
                title="使用内存态 Loopback Mock Sidecar 联调 20ms 双向通讯，不连接局域网真机"
              >
                Mock 环回联调
              </button>
            </div>

            {(bridge?.state === 'BridgeReady' || bridge?.state === 'PlcRunSynced') && (
              <div className="wb-btn-pair">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void props.onToggleMockCpuRun(bridge.state !== 'PlcRunSynced')}
                >
                  {bridge.state === 'PlcRunSynced' ? '模拟 CPU STOP' : '模拟 CPU RUN'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => void props.onSimulateExternalCrash()}
                >
                  模拟断线急停
                </button>
              </div>
            )}

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void props.onDisconnectToBuiltin()}
            >
              断开并一键切回内置软 PLC
            </button>
          </>
        )}

        {bridge && bridge.diagnosticCode !== 'ok' && (
          <p className="wb-warn-text" style={{ margin: '2px 0 0' }}>
            {bridge.diagnosticMessage}
          </p>
        )}
      </div>

      {/* 3. Simulation Speed Lock & UPI Telemetry */}
      <div className="drawer-section">
        <h3 className="panel-heading">仿真倍速与 UPI 遥测</h3>
        <div className="wb-inline-field">
          <span>仿真倍速</span>
          <div className="segmented-row" role="group" aria-label="仿真倍速选择">
            {([1, 2, 5] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                className="seg-btn mono"
                disabled={isExternal && sp !== 1}
                aria-pressed={effectiveSpeed === sp}
                onClick={() => props.onSetSimSpeed(sp)}
                title={isExternal && sp !== 1 ? '外部 PLC 会话激活期间强制锁死 1.0x 实时速率' : `${sp}.0x 仿真速率`}
              >
                {sp}x
              </button>
            ))}
          </div>
        </div>
        {isExternal && (
          <p style={{ margin: 0, fontSize: '11px', color: 'var(--text-muted)' }}>
            外联 PLC 实时联调期间已强制锁定 1.0x（防止外部定时器漂移）。
          </p>
        )}

        <dl className="kv-list">
          <dt>接线事实源</dt>
          <dd className="mono">
            {activeProject.wiringMode === 'FULL_CABINET_WIRING' ? '3D 柜线 (2D只读)' : '2D 自由 I/O'}
          </dd>
          <dt>会话代次</dt>
          <dd className="mono tabular">Epoch #{bridge?.sessionEpoch ?? 0}</dd>
          <dt>同步往返</dt>
          <dd className="mono tabular">
            {bridge?.lastRttUs ? `${(bridge.lastRttUs / 1000).toFixed(2)} ms (p95 ${(bridge.p95RttUs / 1000).toFixed(2)} ms)` : '---'}
          </dd>
          <dt>过程映像</dt>
          <dd className="mono tabular">
            {UPI_BYTE_LENGTH} B · Tick #{simSnap?.upiHeader.tick ?? 0}
          </dd>
        </dl>
      </div>

      {/* 4. Built-in IEC Soft PLC Demo & Live Scene Controls */}
      {automation && sceneDef && (
        <>
          <div className="drawer-section">
            <h3 className="panel-heading">内置软 PLC 示范与实时工艺</h3>

            <div className="wb-btn-pair">
              <button
                type="button"
                className={`btn btn-sm ${automation.builtinPlcRunning ? 'btn-danger' : 'btn-primary'}`}
                disabled={isExternal}
                onClick={() => props.onToggleBuiltinRun(!automation.builtinPlcRunning)}
              >
                {automation.builtinPlcRunning ? '停止示范扫描' : '启动内置示范'}
              </button>
              <button type="button" className="btn btn-sm" onClick={props.onResetAutomationScene}>
                复位工艺场景
              </button>
            </div>

            <dl className="kv-list">
              <dt>当前阶段</dt>
              <dd>{automation.sceneSnapshot.metrics.phaseLabel}</dd>
              <dt>完成循环</dt>
              <dd className="mono tabular">{automation.sceneSnapshot.metrics.completedCycles} 次</dd>
              {automation.sceneSnapshot.metrics.towerLevelPct !== undefined && (
                <>
                  <dt>{automation.sceneSnapshot.metrics.poolLevelPct !== undefined ? '水塔 / 水池' : '容器液位'}</dt>
                  <dd className="mono tabular">
                    {automation.sceneSnapshot.metrics.towerLevelPct}%
                    {automation.sceneSnapshot.metrics.poolLevelPct !== undefined
                      ? ` / ${automation.sceneSnapshot.metrics.poolLevelPct}%`
                      : ''}
                  </dd>
                </>
              )}
              {automation.sceneSnapshot.metrics.reactorTempC !== undefined && (
                <>
                  <dt>反应釜温压</dt>
                  <dd className="mono tabular">
                    {automation.sceneSnapshot.metrics.reactorTempC.toFixed(1)} ℃ ·{' '}
                    {automation.sceneSnapshot.metrics.reactorPressureMpa?.toFixed(3)} MPa
                  </dd>
                </>
              )}
              {automation.sceneSnapshot.metrics.pipePressureMpa !== undefined && (
                <>
                  <dt>母管压力 / 泵组</dt>
                  <dd className="mono tabular">
                    {automation.sceneSnapshot.metrics.pipePressureMpa.toFixed(3)} MPa ·{' '}
                    {automation.sceneSnapshot.metrics.activePumpCount ?? 0} 泵
                  </dd>
                </>
              )}
              {automation.sceneSnapshot.metrics.elevatorFloor !== undefined && (
                <>
                  <dt>轿厢楼层 / 门位</dt>
                  <dd className="mono tabular">
                    {automation.sceneSnapshot.metrics.elevatorFloor}F · 门开度{' '}
                    {Math.round((automation.sceneSnapshot.metrics.elevatorDoorOpen01 ?? 0) * 100)}%
                  </dd>
                </>
              )}
              {automation.sceneSnapshot.metrics.cartStation !== undefined && (
                <>
                  <dt>小车当前工位</dt>
                  <dd className="mono tabular">{automation.sceneSnapshot.metrics.cartStation}# 工位</dd>
                </>
              )}
              {automation.sceneSnapshot.metrics.packedBoxCount !== undefined && (
                <>
                  <dt>装箱进度</dt>
                  <dd className="mono tabular">
                    已完成 {automation.sceneSnapshot.metrics.packedBoxCount} 箱（当前{' '}
                    {automation.sceneSnapshot.metrics.itemsInCurrentBox ?? 0} 件）
                  </dd>
                </>
              )}
              {automation.sceneSnapshot.metrics.grinderChuckActive !== undefined && (
                <>
                  <dt>电磁吸盘 KA</dt>
                  <dd className="mono">
                    {automation.sceneSnapshot.metrics.grinderChuckActive ? '吸合达标 (SAFE)' : '未充磁 / 欠流'}
                  </dd>
                </>
              )}
              {automation.sceneSnapshot.metrics.mailSortedCounts !== undefined && (
                <>
                  <dt>分拣计数 A/B/C</dt>
                  <dd className="mono tabular">
                    {automation.sceneSnapshot.metrics.mailSortedCounts.join(' / ')}
                  </dd>
                </>
              )}
              {automation.sceneSnapshot.metrics.motorRpm !== undefined && (
                <>
                  <dt>电机转速</dt>
                  <dd className="mono tabular">
                    {automation.sceneSnapshot.metrics.motorRpm} rpm
                    {automation.sceneSnapshot.metrics.vfdOutputFreqHz !== undefined
                      ? ` (${automation.sceneSnapshot.metrics.vfdOutputFreqHz.toFixed(1)} Hz)`
                      : ''}
                  </dd>
                </>
              )}
            </dl>

            {/* SafetyRuleMonitor live status */}
            {automation.sceneSnapshot.safety.activeAlarms.length > 0 ? (
              <div className="plc-alarm-list" data-testid="safety-monitor-alarms">
                {automation.sceneSnapshot.safety.activeAlarms.map((alarm) => (
                  <div key={alarm.ruleId} className="plc-alarm-item">
                    <strong className="mono">{alarm.ruleId}</strong>
                    <span>{alarm.message}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="standby-row">
                <span>SafetyRuleMonitor</span>
                <span style={{ color: 'var(--signal-ok)' }}>零安全告警</span>
              </div>
            )}

            {/* Scene Operator Controls */}
            {sceneDef.operatorControls.length > 0 && (
              <div className="wb-device-card">
                <p className="wb-mini-title">现场按钮与工况干扰</p>
                {sceneDef.operatorControls.map((ctrl) => {
                  const val = automation.sceneSnapshot.operatorControls[ctrl.id] ?? ctrl.defaultValue
                  if (ctrl.kind === 'slider') {
                    return (
                      <label key={ctrl.id} className="wb-slider-row">
                        <span>{ctrl.label}</span>
                        <input
                          type="range"
                          min={ctrl.min ?? 0}
                          max={ctrl.max ?? 100}
                          step={ctrl.step ?? 5}
                          value={Number(val)}
                          onChange={(e) =>
                            props.onSetOperatorControl(ctrl.id, Number(e.target.value))
                          }
                        />
                        <span className="mono tabular">{Number(val)}</span>
                      </label>
                    )
                  }
                  if (ctrl.kind === 'momentary') {
                    return (
                      <button
                        key={ctrl.id}
                        type="button"
                        className={`btn btn-sm ${val ? 'btn-primary' : ''}`}
                        onPointerDown={() => props.onSetOperatorControl(ctrl.id, true)}
                        onPointerUp={() => props.onSetOperatorControl(ctrl.id, false)}
                        onPointerLeave={() => Boolean(val) && props.onSetOperatorControl(ctrl.id, false)}
                      >
                        {ctrl.label}
                      </button>
                    )
                  }
                  return (
                    <label key={ctrl.id} className="wb-op-row" style={{ cursor: 'pointer' }}>
                      <span>{ctrl.label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(val)}
                        onChange={(e) => props.onSetOperatorControl(ctrl.id, e.target.checked)}
                      />
                    </label>
                  )
                })}
              </div>
            )}

            <div className="wb-btn-pair">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowSource((v) => !v)}
              >
                {showSource ? '收起 ST 源码' : '查看示范 ST 源码'}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowWatch((v) => !v)}
              >
                {showWatch ? '收起变量监控' : `在线监控 (${watchEntries.length})`}
              </button>
            </div>

            {showSource && (
              <pre className="plc-st-code mono">{automation.builtinPlcSource}</pre>
            )}

            {showWatch && watchEntries.length > 0 && (
              <div className="wb-compact-list">
                {watchEntries.map(([name, val]) => (
                  <div key={name} className="wb-list-item mono">
                    <span>{name}</span>
                    <span>{String(val)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </>
  )
}
