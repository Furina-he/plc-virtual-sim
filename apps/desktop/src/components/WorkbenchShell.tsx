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
  IconRecord,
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
  { id: 'VAC', label: 'V~', unit: 'V~', title: '交流电压有效值' },
  { id: 'VDC', label: 'V⎓', unit: 'V⎓', title: '直流电压' },
  { id: 'OHM', label: 'Ω', unit: 'Ω', title: '电阻断电检测' },
  { id: 'CONT', label: '通断', unit: 'Ω', title: '蜂鸣通断挡' },
]

const TOOL_ITEMS: readonly { id: ActiveWorkbenchTool; label: string }[] = [
  { id: 'select', label: '选择' },
  { id: 'wire', label: '布线 1.5mm²' },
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

  const ratingPlateSpec = matchedLab
    ? matchedLab.electricalSpec
    : matchedScene
      ? matchedScene.ioScale
      : activeProject.wiringMode === 'FULL_CABINET_WIRING'
        ? '380V~ 50Hz · DIN 导轨盘'
        : '2D 自由 I/O 表'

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
            message: `已选定导线起止端子：${res.from.label} → ${res.to.label}（三维走槽布线模块接入后自动成线）`,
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

  // Sync dynamic Light/Dark room lighting into Three.js viewport
  useEffect(() => {
    viewportRef.current?.setTheme(theme)
  }, [theme])

  // Auto-recede right drawer on entering Workstation Focus; restore when returning to FPS roaming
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

  const handleSelectTool = (tool: ActiveWorkbenchTool): void => {
    setActiveTool(tool)
    if (tool !== 'select') {
      const label = TOOL_ITEMS.find((t) => t.id === tool)?.label ?? tool
      setNotice({
        severity: 'partial',
        code: 'tool_slot_selected',
        message: `当前工具已切至「${label}」（三维物理拆装与带电检测动作待电路求解模块接入）`,
      })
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
      <header className="workbench-topbar">
        <div className="topbar-group">
          <button
            type="button"
            className="btn btn-chrome"
            onClick={returnToLauncher}
            disabled={isRecordingActive || isFinalizing}
            title="返回启动大厅"
          >
            <IconBack />
            大厅
          </button>

          <div className="rating-plate" title={`${activeProject.sceneId} · ${activeProject.name}`}>
            <span className="rating-plate-code mono">{activeProject.sceneId}</span>
            <span className="rating-plate-title">{activeProject.name}</span>
            <span className="rating-plate-spec tabular">{ratingPlateSpec}</span>
          </div>

          <button
            type="button"
            className="btn btn-chrome"
            onClick={() => void onOpenProjectFile()}
            title="打开本地实训工程"
          >
            <IconFolder />
            打开
          </button>
          <button
            type="button"
            className="btn btn-chrome"
            onClick={() => void onSaveProjectFile()}
            title="保存当前实训工程"
          >
            <IconSave />
            保存
          </button>

          <span className="topbar-divider" />

          <button
            type="button"
            className={`btn ${cameraState.mode === 'focus' ? 'btn-chrome-active' : 'btn-chrome'}`}
            onClick={handleToggleCameraMode}
          >
            <IconCamera />
            {cameraState.mode === 'fps' ? '工位聚焦' : '退回漫游 (Esc)'}
          </button>
        </div>

        <div className="topbar-group">
          <button
            type="button"
            className="plc-pill"
            onClick={() => openDrawerTab('plc')}
            title="当前未建立外部 PLC 会话；点击查看通讯与自由 I/O 状态"
          >
            <span className="status-dot" style={{ background: 'var(--chrome-bar-muted)' }} />
            <span>PLC · 未连接</span>
          </button>

          <span className="topbar-divider" />

          {!isRecordingActive && !isFinalizing ? (
            <>
              <select
                aria-label="录屏分辨率档位"
                className="chrome-select mono"
                value={recordingPreset}
                onChange={(e) => setRecordingPreset(e.target.value as RecordingPreset)}
              >
                <option value="1080p30">1080p·30</option>
                <option value="720p24">720p·24</option>
              </select>
              <button
                type="button"
                className={`btn ${micEnabled ? 'btn-chrome-active' : 'btn-chrome'}`}
                onClick={toggleMic}
                title="录屏麦克风语音混流开关"
              >
                <IconMic />
                {micEnabled ? '语音' : '静音'}
              </button>
              <button
                type="button"
                className="btn btn-rec-start"
                onClick={() => void handleStartRecording()}
              >
                <IconRecord />
                录屏
              </button>
            </>
          ) : (
            <>
              <div
                className={`rec-timer mono ${
                  recordingStatus === 'paused' ? 'rec-timer-paused' : ''
                }`}
                aria-live="polite"
              >
                <span
                  className="status-dot"
                  style={{
                    background:
                      recordingStatus === 'paused' ? 'var(--signal-warn)' : '#ffffff',
                  }}
                />
                <span>
                  {isFinalizing
                    ? '封尾修头中...'
                    : `REC ${formatDurationClock(recordingElapsedMs)}`}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-chrome"
                disabled={isFinalizing}
                onClick={() =>
                  recordingStatus === 'paused'
                    ? recorderRef.current?.resume()
                    : recorderRef.current?.pause()
                }
              >
                {recordingStatus === 'paused' ? <IconPlay /> : <IconPause />}
                {recordingStatus === 'paused' ? '继续' : '暂停'}
              </button>
              <button
                type="button"
                className="btn btn-chrome-teal"
                disabled={isFinalizing}
                onClick={() => void recorderRef.current?.stopAndSave('completed')}
              >
                <IconStop />
                停止保存
              </button>
            </>
          )}

          <span className="topbar-divider" />

          <button
            type="button"
            className="btn btn-chrome"
            onClick={toggleTheme}
            title="切换浅色投影 / 暗色实训主题"
            aria-label="切换明暗主题"
          >
            {theme === 'light' ? <IconSun /> : <IconMoon />}
            {theme === 'light' ? '浅色' : '暗色'}
          </button>

          <button
            type="button"
            className={`btn ${drawerOpen ? 'btn-chrome-teal' : 'btn-chrome'}`}
            onClick={() => {
              autoRecededRef.current = false
              toggleDrawer()
            }}
            title="展开或收起右侧任务、仪表与 PLC 浮动抽屉"
            aria-label="切换右侧工作抽屉"
          >
            <IconPanel />
            抽屉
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
              style={{ top: notice ? '56px' : '12px' }}
            >
              当前环境未启用 WebGL 硬件上下文（无头预览模式），双视角控制器与工作台交互正常运行。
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
            <nav className="edge-drawer-rail" aria-label="快捷工具抽屉栏">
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
            aria-label="实训工具与检查抽屉"
            aria-hidden={!drawerOpen}
          >
            <div className="drawer-header">
              <h2 className="drawer-header-title">
                {drawerTab === 'task' && '任务铭牌与端子检查'}
                {drawerTab === 'meter' && '数字万用表与测量仪表'}
                {drawerTab === 'fault' && '故障排查工单'}
                {drawerTab === 'pedia' && '3D 元器件拆解百科'}
                {drawerTab === 'plc' && 'PLC 虚实网关与自由 I/O'}
              </h2>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  autoRecededRef.current = false
                  setDrawerOpen(false)
                }}
                aria-label="收起抽屉"
                title="收起抽屉让出全部 3D 视口"
              >
                <IconClose />
              </button>
            </div>

            <div className="drawer-tabs" role="tablist" aria-label="抽屉功能切换">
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

            <div className="drawer-body">
              {drawerTab === 'task' && (
                <>
                  <div className="drawer-section">
                    <h3 className="panel-heading">当前实训配电铭牌</h3>
                    <dl className="kv-list">
                      <dt>项目编号</dt>
                      <dd className="mono">{activeProject.sceneId}</dd>
                      <dt>接线数据源</dt>
                      <dd>
                        {activeProject.wiringMode === 'FULL_CABINET_WIRING'
                          ? '3D 柜内导线网表'
                          : '2D 自由 I/O 表'}
                      </dd>
                      <dt>已装元器件</dt>
                      <dd className="tabular">
                        <span className="mono">{activeProject.components.length}</span> 件
                      </dd>
                      <dt>已布导线</dt>
                      <dd className="tabular">
                        <span className="mono">{activeProject.wires.length}</span> 根
                      </dd>
                      <dt>存档路径</dt>
                      <dd title={activeFilePath ?? '未保存草稿'}>
                        {activeFilePath ?? '未保存草稿'}
                      </dd>
                    </dl>
                    {matchedLab && (
                      <div className="slot-note">
                        <strong style={{ color: 'var(--text-primary)' }}>必备元器件：</strong>
                        <span className="tabular">{matchedLab.bomSummary}</span>
                      </div>
                    )}
                  </div>

                  <div className="drawer-section">
                    <h3 className="panel-heading">
                      三维端子定位联动（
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
                                {isFocused ? '当前焦点' : '点击定位'}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    ) : (
                      <div className="slot-note">
                        {assetStatus.error
                          ? `样例资产加载异常：${assetStatus.error}`
                          : '35mm DIN 导轨盘已就绪。加载柜内元器件模型后可在此与三维端子实时交叉定位。'}
                      </div>
                    )}
                  </div>

                  <div className="drawer-section">
                    <h3 className="panel-heading">流式本地录屏</h3>
                    <dl className="kv-list">
                      <dt>分片写入</dt>
                      <dd className="tabular">
                        <span className="mono">2000 ms</span> 流式直写
                      </dd>
                      <dt>本次已写</dt>
                      <dd className="mono">
                        {(recordingBytes / (1024 * 1024)).toFixed(2)} MiB
                      </dd>
                      <dt>点击波纹</dt>
                      <dd>
                        <button type="button" className="btn btn-sm" onClick={toggleClickRipple}>
                          {clickRippleEnabled ? '已开启' : '已关闭'}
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

                    <div className="segmented-row" role="group" aria-label="万用表量程档位">
                      {METER_RANGES.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          className={`btn btn-sm ${meterRange === r.id ? 'btn-primary' : ''}`}
                          onClick={() => setMeterRange(r.id)}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>

                    <dl className="kv-list" style={{ marginTop: '4px' }}>
                      <dt>红表笔测点</dt>
                      <dd className={focusedAnchor ? 'mono' : ''}>
                        {focusedAnchor?.label ?? '未搭接'}
                      </dd>
                      <dt>黑表笔测点</dt>
                      <dd className={pendingWireStart ? 'mono' : ''}>
                        {pendingWireStart?.label ?? '未搭接'}
                      </dd>
                      <dt>带电保护</dt>
                      <dd>电阻档带电自动拦截</dd>
                    </dl>
                  </div>

                  <div className="slot-note">
                    数字万用表、钳形表与光电转速表待命就绪。工频电路求解器接入后，搭接柜内任意两组端子即可读取实时电压有效值、电流与电机转速。
                  </div>
                </>
              )}

              {drawerTab === 'fault' && (
                <>
                  <div className="drawer-section">
                    <h3 className="panel-heading">故障排查工单状态</h3>
                    <dl className="kv-list">
                      <dt>已注入故障</dt>
                      <dd className="tabular">
                        <span className="mono">{activeProject.faults.length}</span> 项
                      </dd>
                      <dt>施工安全档</dt>
                      <dd>{constructionMode === 'strict' ? '规范施工档' : '高效联调档'}</dd>
                      <dt>题包加密</dt>
                      <dd className="mono">AES-256-GCM</dd>
                    </dl>
                  </div>

                  <div className="slot-note">
                    排故工单已就绪，支持隐蔽故障（断芯、虚接、触点熔焊、线圈开路、参数误设）定位提交与安全合规评分。
                  </div>
                </>
              )}

              {drawerTab === 'pedia' && (
                <>
                  <div className="drawer-section">
                    <h3 className="panel-heading">当前样例模型信息</h3>
                    <dl className="kv-list">
                      <dt>预览元件</dt>
                      <dd className="mono">QF1 · 3P 断路器</dd>
                      <dt>解析状态</dt>
                      <dd className="tabular">
                        {assetStatus.loaded ? (
                          <>
                            已就绪 · <span className="mono">{assetStatus.terminalCount}</span> 端子
                          </>
                        ) : (
                          '待加载'
                        )}
                      </dd>
                      <dt>标准百科库</dt>
                      <dd className="tabular">
                        <span className="mono">{DEVICE_PEDIA_FAMILIES.length}</span> 大类 ·{' '}
                        <span className="mono">
                          {DEVICE_PEDIA_FAMILIES.reduce((acc, f) => acc + f.count, 0)}
                        </span>{' '}
                        种
                      </dd>
                    </dl>
                  </div>

                  <div className="slot-note">
                    元器件爆炸拆解滑块、外壳半透明透视与通电动作微动画将在完整元器件模型包导入后启用。
                  </div>

                  <button type="button" className="btn" onClick={returnToLauncher}>
                    返回大厅查看 36 种元器件目录
                  </button>
                </>
              )}

              {drawerTab === 'plc' && (
                <>
                  <div className="drawer-section">
                    <h3 className="panel-heading">PLC 通信会话状态</h3>
                    <dl className="kv-list">
                      <dt>当前连接态</dt>
                      <dd>未连接（空闲待命）</dd>
                      <dt>活动驱动</dt>
                      <dd className="mono">{activeProject.driver}</dd>
                      <dt>过程映像区</dt>
                      <dd className="mono">{UPI_BYTE_LENGTH} B · SeqLock</dd>
                      <dt>已配 I/O</dt>
                      <dd className="tabular">
                        <span className="mono">{activeProject.ioMappings.length}</span> 条
                      </dd>
                      <dt>外联倍速</dt>
                      <dd className="tabular">
                        锁定 <span className="mono">1.0x</span>
                      </dd>
                    </dl>
                  </div>

                  <div className="slot-note">
                    外部 PLC 虚实桥接服务（西门子 S7/PLCSIM、三菱 GX Simulator2 / SLMP）与自由 I/O 改绑工作台待联调模块接入后启用。
                  </div>
                </>
              )}
            </div>
          </aside>

          <div className="stage-bottom-bar">
            <div className="stage-tool-dock" role="toolbar" aria-label="电工实训工具与线色栏">
              {TOOL_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="dock-tool-btn"
                  aria-pressed={activeTool === item.id}
                  onClick={() => handleSelectTool(item.id)}
                >
                  {renderToolIcon(item.id)}
                  <span>{item.label}</span>
                </button>
              ))}

              <span className="surface-divider" />

              <div className="wire-swatch-group" role="group" aria-label="国标相线色标选择">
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
                title="切换规范施工档（需剥线/冷压端头/拧紧）或高效联调档"
              >
                {constructionMode === 'strict' ? '规范施工档' : '高效联调档'}
              </button>
            </div>

            <div className="stage-cam-hud" aria-live="polite">
              <span className="hud-mode-strong">
                {cameraState.mode === 'fps' ? '第一视角漫游' : '工位正视聚焦'}
              </span>
              <span className="surface-divider" />
              <span className="mono">
                X {cameraState.position[0].toFixed(2)}m · Y {cameraState.position[1].toFixed(2)}m ·
                Z {cameraState.position[2].toFixed(2)}m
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
                  <span className="surface-divider" style={{ marginRight: '10px' }} />
                  {cameraState.mode === 'fps' ? 'WASD 漫游 · 点击配电盘聚焦' : 'Tab 切端子 · Enter 选线'}
                </span>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
