import { useEffect, useMemo, useRef, useState } from 'react'
import { UPI_BYTE_LENGTH } from '@plc-sim/core'
import {
  DEFAULT_CABINET_FOCUS_TARGET,
  mountTrainingRoomViewport,
  type TrainingRoomViewportHandle,
} from '@plc-sim/scene-3d'
import {
  AUTOMATION_SCENES,
  DEVICE_PEDIA_FAMILIES,
  ELECTRICAL_LABS,
} from '@plc-sim/training-packs'
import {
  formatDurationClock,
  StreamingRecordingController,
} from '../recorder/recording-controller'
import {
  useWorkbenchStore,
  type ActiveWorkbenchTool,
  type MultimeterRange,
  type RecordingPreset,
  type WirePhaseCode,
  type WorkbenchDrawerTab,
} from '../store/workbench-store'
import {
  IconBack,
  IconCamera,
  IconClipboard,
  IconClose,
  IconCpu,
  IconCube,
  IconCutter,
  IconFolder,
  IconMeter,
  IconMic,
  IconMoon,
  IconPanel,
  IconPause,
  IconPlay,
  IconPointer,
  IconProbe,
  IconSave,
  IconScrewdriver,
  IconStop,
  IconSun,
  IconWire,
  IconWrench,
} from './Icons'

interface ClickRipplePoint {
  readonly id: number
  readonly x: number
  readonly y: number
}

interface WorkbenchShellProps {
  onOpenProjectFile(): Promise<void>
  onSaveProjectFile(): Promise<void>
}

const DRAWER_TABS: readonly { id: WorkbenchDrawerTab; label: string }[] = [
  { id: 'task', label: '任务' },
  { id: 'meter', label: '仪表' },
  { id: 'fault', label: '排故' },
  { id: 'pedia', label: '百科' },
  { id: 'plc', label: 'PLC' },
]

const WIRE_PHASES: readonly { code: WirePhaseCode; label: string; className: string }[] = [
  { code: 'L1', label: 'L1 黄相', className: 'phase-l1' },
  { code: 'L2', label: 'L2 绿相', className: 'phase-l2' },
  { code: 'L3', label: 'L3 红相', className: 'phase-l3' },
  { code: 'N', label: 'N 淡蓝零线', className: 'phase-n' },
  { code: 'PE', label: 'PE 黄绿保护地', className: 'phase-pe' },
]

const METER_RANGES: readonly { id: MultimeterRange; label: string; unit: string; title: string }[] = [
  { id: 'VAC', label: 'V~', unit: 'V~', title: '交流电压' },
  { id: 'VDC', label: 'V⎓', unit: 'V⎓', title: '直流电压' },
  { id: 'OHM', label: 'Ω', unit: 'Ω', title: '电阻断电' },
  { id: 'CONT', label: '通断', unit: 'Ω', title: '蜂鸣通断' },
]

const TOOL_ITEMS: readonly { id: ActiveWorkbenchTool; label: string }[] = [
  { id: 'select', label: '选择' },
  { id: 'wire', label: '布线' },
  { id: 'screwdriver', label: '螺丝刀' },
  { id: 'cutter', label: '剪线钳' },
  { id: 'probe', label: '验电笔' },
]

function renderToolIcon(tool: ActiveWorkbenchTool) {
  switch (tool) {
    case 'select':
      return <IconPointer />
    case 'wire':
      return <IconWire />
    case 'screwdriver':
      return <IconScrewdriver />
    case 'cutter':
      return <IconCutter />
    case 'probe':
      return <IconProbe />
  }
}

function renderRailIcon(tab: WorkbenchDrawerTab) {
  switch (tab) {
    case 'task':
      return <IconClipboard />
    case 'meter':
      return <IconMeter />
    case 'fault':
      return <IconWrench />
    case 'pedia':
      return <IconCube />
    case 'plc':
      return <IconCpu />
  }
}

export function WorkbenchShell({ onOpenProjectFile, onSaveProjectFile }: WorkbenchShellProps) {
  const stageHostRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<TrainingRoomViewportHandle | null>(null)
  const recorderRef = useRef<StreamingRecordingController | null>(null)
  const rippleIdRef = useRef(1)
  const prevCameraModeRef = useRef<'fps' | 'focus'>('fps')
  const autoRecededRef = useRef(false)

  const [ripples, setRipples] = useState<ClickRipplePoint[]>([])
  const [assetStatus, setAssetStatus] = useState<{
    loaded: boolean
    terminalCount: number
    error?: string
  }>({
    loaded: false,
    terminalCount: 0,
  })
  const [webglReady, setWebglReady] = useState(true)

  const theme = useWorkbenchStore((s) => s.theme)
  const activeProject = useWorkbenchStore((s) => s.activeProject)
  const activeFilePath = useWorkbenchStore((s) => s.activeFilePath)
  const drawerOpen = useWorkbenchStore((s) => s.drawerOpen)
  const drawerTab = useWorkbenchStore((s) => s.drawerTab)
  const activeTool = useWorkbenchStore((s) => s.activeTool)
  const wirePhase = useWorkbenchStore((s) => s.wirePhase)
  const constructionMode = useWorkbenchStore((s) => s.constructionMode)
  const meterRange = useWorkbenchStore((s) => s.meterRange)
  const cameraState = useWorkbenchStore((s) => s.cameraState)
  const terminals = useWorkbenchStore((s) => s.terminals)
  const focusedAnchor = useWorkbenchStore((s) => s.focusedAnchor)
  const pendingWireStart = useWorkbenchStore((s) => s.pendingWireStart)
  const recordingStatus = useWorkbenchStore((s) => s.recordingStatus)
  const recordingPreset = useWorkbenchStore((s) => s.recordingPreset)
  const micEnabled = useWorkbenchStore((s) => s.micEnabled)
  const clickRippleEnabled = useWorkbenchStore((s) => s.clickRippleEnabled)
  const recordingElapsedMs = useWorkbenchStore((s) => s.recordingElapsedMs)
  const recordingBytes = useWorkbenchStore((s) => s.recordingBytes)
  const notice = useWorkbenchStore((s) => s.notice)

  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme)
  const returnToLauncher = useWorkbenchStore((s) => s.returnToLauncher)
  const setDrawerOpen = useWorkbenchStore((s) => s.setDrawerOpen)
  const toggleDrawer = useWorkbenchStore((s) => s.toggleDrawer)
  const openDrawerTab = useWorkbenchStore((s) => s.openDrawerTab)
  const setActiveTool = useWorkbenchStore((s) => s.setActiveTool)
  const setWirePhase = useWorkbenchStore((s) => s.setWirePhase)
  const setConstructionMode = useWorkbenchStore((s) => s.setConstructionMode)
  const setMeterRange = useWorkbenchStore((s) => s.setMeterRange)
  const setCameraState = useWorkbenchStore((s) => s.setCameraState)
  const setTerminals = useWorkbenchStore((s) => s.setTerminals)
  const setKeyboardFocus = useWorkbenchStore((s) => s.setKeyboardFocus)
  const setRecordingStatus = useWorkbenchStore((s) => s.setRecordingStatus)
  const setRecordingPreset = useWorkbenchStore((s) => s.setRecordingPreset)
  const toggleMic = useWorkbenchStore((s) => s.toggleMic)
  const toggleClickRipple = useWorkbenchStore((s) => s.toggleClickRipple)
  const setRecordingProgress = useWorkbenchStore((s) => s.setRecordingProgress)
  const setNotice = useWorkbenchStore((s) => s.setNotice)

  const matchedLab = useMemo(
    () => ELECTRICAL_LABS.find((l) => l.id === activeProject.sceneId) ?? null,
    [activeProject.sceneId],
  )
  const matchedScene = useMemo(
    () => AUTOMATION_SCENES.find((sc) => sc.id === activeProject.sceneId) ?? null,
    [activeProject.sceneId],
  )

  useEffect(() => {
    const ctrl = new StreamingRecordingController({
      onStatusChange: setRecordingStatus,
      onProgress: setRecordingProgress,
      onNotice: setNotice,
    })
    recorderRef.current = ctrl
    return () => {
      ctrl.dispose()
      recorderRef.current = null
    }
  }, [setNotice, setRecordingProgress, setRecordingStatus])

  useEffect(() => {
    const container = stageHostRef.current
    if (!container) return

    const sampleAssetUrl =
      window.location.protocol === 'app:'
        ? `${window.location.origin}/assets-fixtures/sample-breaker-qf1.glb`
        : undefined

    const handle = mountTrainingRoomViewport({
      container,
      sampleAssetUrl,
      theme: useWorkbenchStore.getState().theme,
      onCameraChange: setCameraState,
      onKeyboardFocusChange: setKeyboardFocus,
      onTerminalListChange: setTerminals,
      onKeyboardConfirm: (res) => {
        if (res.type === 'wire_complete') {
          setNotice({
            severity: 'ok',
            code: 'keyboard_wire_selected',
            message: `已选定端子对：${res.from.label} → ${res.to.label}`,
          })
        }
      },
      onAssetStatus: setAssetStatus,
    })

    viewportRef.current = handle
    setWebglReady(handle.webglAvailable)

    if (new URLSearchParams(window.location.search).get('focus') === '1') {
      handle.enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
    }

    return () => {
      handle.dispose()
      viewportRef.current = null
    }
  }, [setCameraState, setKeyboardFocus, setNotice, setTerminals])

  useEffect(() => {
    viewportRef.current?.setTheme(theme)
  }, [theme])

  useEffect(() => {
    const prev = prevCameraModeRef.current
    if (prev === 'fps' && cameraState.mode === 'focus') {
      if (useWorkbenchStore.getState().drawerOpen) {
        autoRecededRef.current = true
        setDrawerOpen(false)
      }
    } else if (prev === 'focus' && cameraState.mode === 'fps') {
      if (autoRecededRef.current) {
        autoRecededRef.current = false
        setDrawerOpen(true)
      }
    }
    prevCameraModeRef.current = cameraState.mode
  }, [cameraState.mode, setDrawerOpen])

  const handleToggleCameraMode = (): void => {
    const vp = viewportRef.current
    if (!vp) return
    if (cameraState.mode === 'fps') {
      vp.enterWorkstationFocus(DEFAULT_CABINET_FOCUS_TARGET)
    } else {
      vp.exitWorkstationFocus()
    }
  }

  const handleStartRecording = async (): Promise<void> => {
    try {
      await recorderRef.current?.start({
        projectName: activeProject.name,
        preset: recordingPreset,
        micEnabled,
      })
    } catch (err) {
      setNotice({
        severity: 'error',
        code: 'recording_start_failed',
        message: `无法启动录屏：${err instanceof Error ? err.message : String(err)}`,
      })
      setRecordingStatus('idle')
    }
  }

  const handleStagePointerDown = (evt: React.PointerEvent<HTMLDivElement>): void => {
    if (!clickRippleEnabled || recordingStatus !== 'recording') return
    const rect = evt.currentTarget.getBoundingClientRect()
    const id = rippleIdRef.current++
    const x = evt.clientX - rect.left
    const y = evt.clientY - rect.top
    setRipples((prev) => [...prev.slice(-6), { id, x, y }])
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id))
    }, 450)
  }

  const isRecordingActive = recordingStatus === 'recording' || recordingStatus === 'paused'
  const isFinalizing = recordingStatus === 'finalizing'
  const activeMeterMeta = METER_RANGES.find((r) => r.id === meterRange) ?? METER_RANGES[0]!

  return (
    <div className="workbench-root">
      <header className="titlebar">
        <div className="tb-group">
          <button
            type="button"
            className="tb-btn"
            onClick={returnToLauncher}
            disabled={isRecordingActive || isFinalizing}
            title="返回实训大厅"
          >
            <IconBack />
            大厅
          </button>

          <span className="tb-divider" />

          <div className="tb-project" title={`${activeProject.sceneId} · ${activeProject.name}`}>
            <span className="tb-code mono">{activeProject.sceneId}</span>
            <span className="tb-project-name">{activeProject.name}</span>
          </div>

          <span className="tb-divider" />

          <button
            type="button"
            className="tb-btn"
            onClick={() => void onOpenProjectFile()}
            title="打开本地实训工程"
          >
            <IconFolder />
            打开
          </button>
          <button
            type="button"
            className="tb-btn"
            onClick={() => void onSaveProjectFile()}
            title="保存当前实训工程"
          >
            <IconSave />
            保存
          </button>

          <span className="tb-divider" />

          <button
            type="button"
            className={`tb-btn ${cameraState.mode === 'focus' ? 'tb-btn-warn' : ''}`}
            onClick={handleToggleCameraMode}
          >
            <IconCamera />
            {cameraState.mode === 'fps' ? '工位聚焦' : '退回漫游 (Esc)'}
          </button>
        </div>

        <div className="tb-group">
          <button
            type="button"
            className="tb-btn"
            onClick={() => openDrawerTab('plc')}
            title="外部 PLC 通讯与自由 I/O 状态"
          >
            <span className="status-dot" style={{ background: 'var(--chrome-bar-muted)' }} />
            <span>PLC 未连接</span>
          </button>

          <span className="tb-divider" />

          {!isRecordingActive && !isFinalizing ? (
            <>
              <select
                aria-label="录屏分辨率档位"
                className="tb-select mono"
                value={recordingPreset}
                onChange={(e) => setRecordingPreset(e.target.value as RecordingPreset)}
              >
                <option value="1080p30">1080p·30</option>
                <option value="720p24">720p·24</option>
              </select>
              <button
                type="button"
                className={`tb-btn tb-btn-icon ${micEnabled ? 'tb-btn-warn' : ''}`}
                onClick={toggleMic}
                title={micEnabled ? '麦克风已开启，点击静音' : '麦克风静音，点击开启语音混流'}
                aria-label="切换录屏麦克风"
              >
                <IconMic />
              </button>
              <button
                type="button"
                className="tb-btn"
                onClick={() => void handleStartRecording()}
                title="开始流式本地录屏"
              >
                <span className="rec-dot-idle" />
                录屏
              </button>
            </>
          ) : (
            <>
              <div
                className={`rec-live-pill mono ${
                  recordingStatus === 'paused' ? 'rec-live-pill-paused' : ''
                }`}
                aria-live="polite"
              >
                <span
                  className="status-dot"
                  style={{
                    background: recordingStatus === 'paused' ? 'var(--signal-warn)' : '#ffffff',
                  }}
                />
                <span>
                  {isFinalizing
                    ? '修头中...'
                    : `REC ${formatDurationClock(recordingElapsedMs)}`}
                </span>
              </div>
              <button
                type="button"
                className="tb-btn tb-btn-icon"
                disabled={isFinalizing}
                title={recordingStatus === 'paused' ? '继续录屏' : '暂停录屏'}
                aria-label={recordingStatus === 'paused' ? '继续录屏' : '暂停录屏'}
                onClick={() =>
                  recordingStatus === 'paused'
                    ? recorderRef.current?.resume()
                    : recorderRef.current?.pause()
                }
              >
                {recordingStatus === 'paused' ? <IconPlay /> : <IconPause />}
              </button>
              <button
                type="button"
                className="tb-btn tb-btn-accent"
                disabled={isFinalizing}
                onClick={() => void recorderRef.current?.stopAndSave('completed')}
              >
                <IconStop />
                停止保存
              </button>
            </>
          )}

          <span className="tb-divider" />

          <button
            type="button"
            className="tb-btn tb-btn-icon"
            onClick={toggleTheme}
            title={theme === 'light' ? '切换暗色实训主题' : '切换浅色投影主题'}
            aria-label="切换明暗主题"
          >
            {theme === 'light' ? <IconSun /> : <IconMoon />}
          </button>

          <button
            type="button"
            className={`tb-btn tb-btn-icon ${drawerOpen ? 'tb-btn-active' : ''}`}
            onClick={() => {
              autoRecededRef.current = false
              toggleDrawer()
            }}
            title="展开或收起右侧检查面板"
            aria-label="切换右侧检查面板"
          >
            <IconPanel />
          </button>
        </div>
      </header>

      <div className="workbench-main">
        <section
          className="workbench-stage"
          data-testid="workbench-stage"
          aria-label="三维实训视口"
          onPointerDown={handleStagePointerDown}
        >
          {notice && (
            <div className={`stage-banner stage-banner-${notice.severity}`} role="status">
              <span>{notice.message}</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setNotice(null)}
                aria-label="关闭提示"
              >
                <IconClose />
              </button>
            </div>
          )}

          {!webglReady && (
            <div
              className="stage-banner stage-banner-partial"
              style={{ top: notice ? '52px' : '10px' }}
            >
              当前未启用 WebGL 硬件上下文（无头预览模式）。
            </div>
          )}

          <div ref={stageHostRef} className="stage-canvas-host" />

          {ripples.map((r) => (
            <span
              key={r.id}
              className="click-ripple"
              style={{ left: `${r.x}px`, top: `${r.y}px` }}
            />
          ))}

          {!drawerOpen && (
            <nav className="edge-drawer-rail" aria-label="右侧面板快捷栏">
              {DRAWER_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="edge-rail-btn"
                  onClick={() => {
                    autoRecededRef.current = false
                    openDrawerTab(t.id)
                  }}
                >
                  {renderRailIcon(t.id)}
                  <span>{t.label}</span>
                </button>
              ))}
            </nav>
          )}

          <aside
            className={`workbench-drawer ${drawerOpen ? '' : 'workbench-drawer-hidden'}`}
            aria-label="实训工具与检查面板"
            aria-hidden={!drawerOpen}
          >
            <div className="drawer-tabbar">
              <div className="drawer-tabs" role="tablist" aria-label="检查面板页签">
                {DRAWER_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    className="dtab"
                    aria-selected={drawerTab === t.id}
                    onClick={() => openDrawerTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="drawer-close-btn"
                onClick={() => {
                  autoRecededRef.current = false
                  setDrawerOpen(false)
                }}
                aria-label="收起检查面板"
                title="收起面板"
              >
                <IconClose />
              </button>
            </div>

            <div className="drawer-body">
              {drawerTab === 'task' && (
                <>
                  <div className="drawer-section">
                    <h3 className="panel-heading">工程与配电规格</h3>
                    <dl className="kv-list">
                      <dt>编号</dt>
                      <dd className="mono">{activeProject.sceneId}</dd>
                      <dt>数据源</dt>
                      <dd>
                        {activeProject.wiringMode === 'FULL_CABINET_WIRING'
                          ? '3D 柜内导线网表'
                          : '2D 自由 I/O 表'}
                      </dd>
                      {matchedLab && (
                        <>
                          <dt>电机连片</dt>
                          <dd>
                            {matchedLab.defaultMotorBridge === 'NONE'
                              ? '无连片（六线引出）'
                              : '星形短接（Y）'}
                          </dd>
                        </>
                      )}
                      {matchedScene && (
                        <>
                          <dt>点位规模</dt>
                          <dd className="mono">{matchedScene.ioScale}</dd>
                        </>
                      )}
                      <dt>元件 / 导线</dt>
                      <dd className="tabular">
                        <span className="mono">{activeProject.components.length}</span> 件 /{' '}
                        <span className="mono">{activeProject.wires.length}</span> 根
                      </dd>
                      <dt>存档</dt>
                      <dd title={activeFilePath ?? '未保存草稿'}>
                        {activeFilePath ?? '未保存草稿'}
                      </dd>
                    </dl>
                  </div>

                  <div className="drawer-section">
                    <h3 className="panel-heading">
                      三维端子定位（
                      <span className="mono">
                        {assetStatus.loaded ? `${assetStatus.terminalCount}` : '0'}
                      </span>
                      ）
                    </h3>
                    {terminals.length > 0 ? (
                      <div className="anchor-row-list">
                        {terminals.map((item) => {
                          const isFocused = focusedAnchor?.id === item.id
                          return (
                            <button
                              key={item.id}
                              type="button"
                              className={`anchor-row-btn ${isFocused ? 'anchor-row-active' : ''}`}
                              onClick={() => viewportRef.current?.focusAnchorById(item.id)}
                            >
                              <span className="mono">{item.label}</span>
                              <span style={{ fontSize: '11px' }}>
                                {isFocused ? '焦点' : '定位'}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    ) : (
                      <div className="standby-row">
                        <span>{assetStatus.error ? `加载异常` : '未检测到端子节点'}</span>
                      </div>
                    )}
                  </div>

                  <div className="drawer-section">
                    <h3 className="panel-heading">录屏设置</h3>
                    <dl className="kv-list">
                      <dt>写入周期</dt>
                      <dd className="mono">2000 ms</dd>
                      <dt>已写体积</dt>
                      <dd className="mono">
                        {(recordingBytes / (1024 * 1024)).toFixed(2)} MiB
                      </dd>
                      <dt>点击波纹</dt>
                      <dd>
                        <button type="button" className="btn btn-sm" onClick={toggleClickRipple}>
                          {clickRippleEnabled ? '开启' : '关闭'}
                        </button>
                      </dd>
                    </dl>
                  </div>
                </>
              )}

              {drawerTab === 'meter' && (
                <>
                  <div className="drawer-section">
                    <div className="meter-lcd">
                      <span className="meter-lcd-mode">{activeMeterMeta.title}</span>
                      <span className="meter-lcd-val mono">---.- {activeMeterMeta.unit}</span>
                    </div>

                    <div className="segmented-row" role="group" aria-label="万用表量程">
                      {METER_RANGES.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          className="seg-btn"
                          aria-pressed={meterRange === r.id}
                          onClick={() => setMeterRange(r.id)}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>

                    <dl className="kv-list" style={{ marginTop: '2px' }}>
                      <dt>红表笔</dt>
                      <dd className={focusedAnchor ? 'mono' : ''}>
                        {focusedAnchor?.label ?? '未搭接'}
                      </dd>
                      <dt>黑表笔</dt>
                      <dd className={pendingWireStart ? 'mono' : ''}>
                        {pendingWireStart?.label ?? '未搭接'}
                      </dd>
                      <dt>保护机制</dt>
                      <dd>电阻档带电拦截</dd>
                    </dl>
                  </div>

                  <div className="standby-row">
                    <span>测量引擎</span>
                    <span>待机（未上电求解）</span>
                  </div>
                </>
              )}

              {drawerTab === 'fault' && (
                <>
                  <div className="drawer-section">
                    <h3 className="panel-heading">排故工单</h3>
                    <dl className="kv-list">
                      <dt>已注入故障</dt>
                      <dd className="tabular">
                        <span className="mono">{activeProject.faults.length}</span> 项
                      </dd>
                      <dt>作业规范</dt>
                      <dd>{constructionMode === 'strict' ? '规范施工档' : '高效联调档'}</dd>
                      <dt>考核题包</dt>
                      <dd className="mono">AES-256-GCM</dd>
                    </dl>
                  </div>
                  <div className="standby-row">
                    <span>排故状态</span>
                    <span>待机（无活动故障）</span>
                  </div>
                </>
              )}

              {drawerTab === 'pedia' && (
                <>
                  <div className="drawer-section">
                    <h3 className="panel-heading">当前元器件模型</h3>
                    <dl className="kv-list">
                      <dt>样例型号</dt>
                      <dd className="mono">QF1 · 3P 断路器</dd>
                      <dt>语义锚点</dt>
                      <dd className="tabular">
                        {assetStatus.loaded ? (
                          <>
                            <span className="mono">{assetStatus.terminalCount}</span> 端子
                          </>
                        ) : (
                          '未加载'
                        )}
                      </dd>
                      <dt>标准库规模</dt>
                      <dd className="tabular">
                        <span className="mono">{DEVICE_PEDIA_FAMILIES.length}</span> 类 ·{' '}
                        <span className="mono">
                          {DEVICE_PEDIA_FAMILIES.reduce((acc, f) => acc + f.count, 0)}
                        </span>{' '}
                        种
                      </dd>
                    </dl>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={returnToLauncher}>
                    打开元器件目录
                  </button>
                </>
              )}

              {drawerTab === 'plc' && (
                <>
                  <div className="drawer-section">
                    <h3 className="panel-heading">PLC 通信与映射</h3>
                    <dl className="kv-list">
                      <dt>连接状态</dt>
                      <dd>未连接</dd>
                      <dt>默认驱动</dt>
                      <dd className="mono">{activeProject.driver}</dd>
                      <dt>过程映像</dt>
                      <dd className="mono">{UPI_BYTE_LENGTH} B · SeqLock</dd>
                      <dt>I/O 映射</dt>
                      <dd className="tabular">
                        <span className="mono">{activeProject.ioMappings.length}</span> 条
                      </dd>
                      <dt>外联倍速</dt>
                      <dd className="mono">1.0x</dd>
                    </dl>
                  </div>
                  <div className="standby-row">
                    <span>桥接网关</span>
                    <span>空闲待命</span>
                  </div>
                </>
              )}
            </div>
          </aside>

          <div className="stage-bottom-bar">
            <div className="stage-tool-dock" role="toolbar" aria-label="电工实训工具栏">
              {TOOL_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="dock-tool-btn"
                  aria-pressed={activeTool === item.id}
                  onClick={() => setActiveTool(item.id)}
                >
                  {renderToolIcon(item.id)}
                  <span>{item.label}</span>
                </button>
              ))}

              <span className="surface-divider" />

              <div className="wire-swatch-group" role="group" aria-label="国标相线色标">
                {WIRE_PHASES.map((ph) => (
                  <button
                    key={ph.code}
                    type="button"
                    className="wire-swatch-btn"
                    aria-pressed={wirePhase === ph.code}
                    aria-label={ph.label}
                    title={ph.label}
                    onClick={() => {
                      setWirePhase(ph.code)
                      setActiveTool('wire')
                    }}
                  >
                    <span className={`phase-swatch ${ph.className}`} />
                  </button>
                ))}
              </div>

              <span className="surface-divider" />

              <button
                type="button"
                className="dock-mode-btn"
                aria-pressed={constructionMode === 'strict'}
                onClick={() =>
                  setConstructionMode(constructionMode === 'strict' ? 'fast' : 'strict')
                }
                title="切换规范施工档或高效联调档"
              >
                {constructionMode === 'strict' ? '规范施工' : '高效联调'}
              </button>
            </div>

            <div className="stage-cam-hud" aria-live="polite">
              <span className="hud-mode-strong">
                {cameraState.mode === 'fps' ? '漫游' : '工位聚焦'}
              </span>
              <span className="surface-divider" />
              <span className="mono">
                X {cameraState.position[0].toFixed(2)} · Y {cameraState.position[1].toFixed(2)} ·
                Z {cameraState.position[2].toFixed(2)}
              </span>
              {cameraState.mode === 'focus' && focusedAnchor ? (
                <>
                  <span className="surface-divider" />
                  <span className="hud-focus-pill mono">
                    {focusedAnchor.label}
                    {pendingWireStart ? ` ← ${pendingWireStart.label}` : ''}
                  </span>
                </>
              ) : (
                <span className="hud-coords-extra">
                  <span className="surface-divider" style={{ marginRight: '8px' }} />
                  {cameraState.mode === 'fps' ? 'WASD 移动 · 点击聚焦' : 'Tab 切端子 · Enter 选线'}
                </span>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
