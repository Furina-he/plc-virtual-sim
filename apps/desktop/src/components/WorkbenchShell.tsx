import { useEffect, useRef, useState } from 'react'
import { UPI_BYTE_LENGTH } from '@plc-sim/core'
import {
  DEFAULT_CABINET_FOCUS_TARGET,
  mountTrainingRoomViewport,
  type TrainingRoomViewportHandle,
} from '@plc-sim/scene-3d'
import {
  formatDurationClock,
  StreamingRecordingController,
} from '../recorder/recording-controller'
import { useWorkbenchStore, type RecordingPreset } from '../store/workbench-store'
import {
  IconBack,
  IconCamera,
  IconFolder,
  IconMic,
  IconPanel,
  IconPause,
  IconPlay,
  IconRecord,
  IconSave,
  IconStop,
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

export function WorkbenchShell({ onOpenProjectFile, onSaveProjectFile }: WorkbenchShellProps) {
  const stageHostRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<TrainingRoomViewportHandle | null>(null)
  const recorderRef = useRef<StreamingRecordingController | null>(null)
  const rippleIdRef = useRef(1)

  const [ripples, setRipples] = useState<ClickRipplePoint[]>([])
  const [assetStatus, setAssetStatus] = useState<{ loaded: boolean; terminalCount: number; error?: string }>({
    loaded: false,
    terminalCount: 0,
  })
  const [webglReady, setWebglReady] = useState(true)

  const activeProject = useWorkbenchStore((s) => s.activeProject)
  const activeFilePath = useWorkbenchStore((s) => s.activeFilePath)
  const leftPanelOpen = useWorkbenchStore((s) => s.leftPanelOpen)
  const rightPanelOpen = useWorkbenchStore((s) => s.rightPanelOpen)
  const cameraState = useWorkbenchStore((s) => s.cameraState)
  const focusedAnchor = useWorkbenchStore((s) => s.focusedAnchor)
  const pendingWireStart = useWorkbenchStore((s) => s.pendingWireStart)
  const recordingStatus = useWorkbenchStore((s) => s.recordingStatus)
  const recordingPreset = useWorkbenchStore((s) => s.recordingPreset)
  const micEnabled = useWorkbenchStore((s) => s.micEnabled)
  const clickRippleEnabled = useWorkbenchStore((s) => s.clickRippleEnabled)
  const recordingElapsedMs = useWorkbenchStore((s) => s.recordingElapsedMs)
  const recordingBytes = useWorkbenchStore((s) => s.recordingBytes)
  const notice = useWorkbenchStore((s) => s.notice)

  const returnToLauncher = useWorkbenchStore((s) => s.returnToLauncher)
  const toggleLeftPanel = useWorkbenchStore((s) => s.toggleLeftPanel)
  const toggleRightPanel = useWorkbenchStore((s) => s.toggleRightPanel)
  const setCameraState = useWorkbenchStore((s) => s.setCameraState)
  const setKeyboardFocus = useWorkbenchStore((s) => s.setKeyboardFocus)
  const setRecordingStatus = useWorkbenchStore((s) => s.setRecordingStatus)
  const setRecordingPreset = useWorkbenchStore((s) => s.setRecordingPreset)
  const toggleMic = useWorkbenchStore((s) => s.toggleMic)
  const toggleClickRipple = useWorkbenchStore((s) => s.toggleClickRipple)
  const setRecordingProgress = useWorkbenchStore((s) => s.setRecordingProgress)
  const setNotice = useWorkbenchStore((s) => s.setNotice)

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
      onCameraChange: setCameraState,
      onKeyboardFocusChange: setKeyboardFocus,
      onKeyboardConfirm: (res) => {
        if (res.type === 'wire_complete') {
          setNotice({
            severity: 'ok',
            code: 'keyboard_wire_selected',
            message: `键盘接线选定：${res.from.label} → ${res.to.label}（P2 阶段接入三维走槽导线生成）`,
          })
        }
      },
      onAssetStatus: setAssetStatus,
    })

    viewportRef.current = handle
    setWebglReady(handle.webglAvailable)

    return () => {
      handle.dispose()
      viewportRef.current = null
    }
  }, [setCameraState, setKeyboardFocus, setNotice])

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

  return (
    <div className="workbench-root">
      <header className="workbench-topbar">
        <div className="topbar-group">
          <button
            type="button"
            className="btn"
            onClick={returnToLauncher}
            disabled={isRecordingActive || isFinalizing}
            title="返回启动大厅"
          >
            <IconBack />
            大厅
          </button>
          <span className="project-badge" title={activeProject.name}>
            {activeProject.sceneId} · {activeProject.name}
          </span>
          <span className="topbar-divider" />
          <button type="button" className="btn" onClick={() => void onOpenProjectFile()}>
            <IconFolder />
            打开
          </button>
          <button type="button" className="btn" onClick={() => void onSaveProjectFile()}>
            <IconSave />
            保存
          </button>
          <span className="topbar-divider" />
          <button
            type="button"
            className={`btn ${cameraState.mode === 'focus' ? 'btn-active' : ''}`}
            onClick={handleToggleCameraMode}
          >
            <IconCamera />
            {cameraState.mode === 'fps' ? '工位聚焦' : '退回漫游 (Esc)'}
          </button>
        </div>

        <div className="topbar-group">
          <div className="plc-pill" title="当前未建立外部 PLC 会话">
            <span className="status-dot" style={{ background: 'var(--text-secondary)' }} />
            <span>PLC 未连接</span>
          </div>

          <span className="topbar-divider" />

          {!isRecordingActive && !isFinalizing ? (
            <>
              <select
                aria-label="录屏分辨率档位"
                className="rec-select"
                value={recordingPreset}
                onChange={(e) => setRecordingPreset(e.target.value as RecordingPreset)}
              >
                <option value="1080p30">1080p · 30fps</option>
                <option value="720p24">720p · 24fps</option>
              </select>
              <button
                type="button"
                className={`btn ${micEnabled ? 'btn-active' : ''}`}
                onClick={toggleMic}
                title="录屏麦克风语音混流开关"
              >
                <IconMic />
                {micEnabled ? '语音开' : '静音'}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void handleStartRecording()}
              >
                <IconRecord />
                录屏
              </button>
            </>
          ) : (
            <>
              <div className="rec-timer tabular" aria-live="polite">
                <span
                  className="status-dot"
                  style={{
                    background:
                      recordingStatus === 'paused' ? 'var(--signal-warn)' : 'var(--signal-err)',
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
                className="btn"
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
                className="btn btn-primary"
                disabled={isFinalizing}
                onClick={() => void recorderRef.current?.stopAndSave('completed')}
              >
                <IconStop />
                停止并保存
              </button>
            </>
          )}

          <span className="topbar-divider" />
          <button
            type="button"
            className={`btn ${leftPanelOpen ? 'btn-active' : ''}`}
            onClick={toggleLeftPanel}
            title="切换左侧任务与元件栏"
            aria-label="切换左侧面板"
          >
            <IconPanel />
          </button>
          <button
            type="button"
            className={`btn ${rightPanelOpen ? 'btn-active' : ''}`}
            onClick={toggleRightPanel}
            title="切换右侧检查与遥测栏"
            aria-label="切换右侧面板"
          >
            <IconPanel style={{ transform: 'scaleX(-1)' }} />
          </button>
        </div>
      </header>

      <div className="workbench-main">
        {leftPanelOpen && (
          <aside className="workbench-panel workbench-panel-left" aria-label="任务与元件面板">
            <h2 className="panel-heading">实训任务与配电盘</h2>
            <dl className="kv-list">
              <dt>当前编号</dt>
              <dd className="tabular">{activeProject.sceneId}</dd>
              <dt>接线数据源</dt>
              <dd>
                {activeProject.wiringMode === 'FULL_CABINET_WIRING'
                  ? '3D 柜内导线网表'
                  : '2D 自由 I/O 表'}
              </dd>
              <dt>已装元器件</dt>
              <dd className="tabular">{activeProject.components.length} 件</dd>
              <dt>已布导线</dt>
              <dd className="tabular">{activeProject.wires.length} 根</dd>
            </dl>

            {activeProject.components.length === 0 && (
              <div className="empty-guide">
                导轨装配区已就绪。进入工位聚焦态可检视 35mm DIN 导轨与样例断路器语义端子锚点；完整 36+ 种原厂 CAD 元件抽屉与走槽布线将在 P2 阶段接入。
              </div>
            )}

            <h3 className="panel-heading">交互与无障碍快捷键</h3>
            <dl className="kv-list">
              <dt>漫游移动</dt>
              <dd className="tabular">W / A / S / D</dd>
              <dt>视角环视</dt>
              <dd>右键拖拽</dd>
              <dt>聚焦工位</dt>
              <dd>左键点击配电板</dd>
              <dt>退回漫游</dt>
              <dd className="tabular">Esc</dd>
              <dt>键盘切端子</dt>
              <dd className="tabular">Tab / 方向键</dd>
              <dt>键盘选端子</dt>
              <dd className="tabular">Enter</dd>
            </dl>
          </aside>
        )}

        <section
          className="workbench-stage"
          data-testid="workbench-stage"
          aria-label="三维实训视口"
          onPointerDown={handleStagePointerDown}
        >
          {notice && (
            <div className={`stage-banner stage-banner-${notice.severity}`} role="status">
              <span>{notice.message}</span>
              <button type="button" className="btn" onClick={() => setNotice(null)}>
                关闭
              </button>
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

          {!webglReady && (
            <div className="stage-banner stage-banner-partial" style={{ top: '52px' }}>
              当前渲染环境未启用 WebGL 硬件上下文（无头预览模式），双视角控制器与核心工作台交互仍正常运行。
            </div>
          )}

          <div className="stage-hud-bottom">
            <div className="hud-chip">
              <span>
                相机模式：
                <strong>{cameraState.mode === 'fps' ? '第一视角漫游' : '工位正视聚焦'}</strong>
              </span>
              <span className="topbar-divider" />
              <span className="tabular">
                X {cameraState.position[0].toFixed(2)}m · Y {cameraState.position[1].toFixed(2)}m · Z{' '}
                {cameraState.position[2].toFixed(2)}m
              </span>
            </div>

            {cameraState.mode === 'focus' && focusedAnchor && (
              <div className="hud-chip">
                <span>
                  键盘焦点：<strong>{focusedAnchor.label}</strong>
                </span>
                {pendingWireStart && (
                  <span>（起点：{pendingWireStart.label}，按 Enter 选终点或 Esc 取消）</span>
                )}
              </div>
            )}
          </div>
        </section>

        {rightPanelOpen && (
          <aside className="workbench-panel workbench-panel-right" aria-label="工程与遥测检查栏">
            <h2 className="panel-heading">工程存档与运行遥测</h2>
            <dl className="kv-list">
              <dt>存档版本</dt>
              <dd className="tabular">schema v{activeProject.schemaVersion}</dd>
              <dt>存档路径</dt>
              <dd style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {activeFilePath ?? '未保存草稿'}
              </dd>
              <dt>UPI 交换区</dt>
              <dd className="tabular">{UPI_BYTE_LENGTH} B · SeqLock</dd>
              <dt>样例 GLB 锚点</dt>
              <dd className="tabular">
                {assetStatus.loaded ? `已加载 · ${assetStatus.terminalCount} 端子` : '待加载'}
              </dd>
            </dl>

            <h3 className="panel-heading">录屏选项（★1）</h3>
            <dl className="kv-list">
              <dt>分片周期</dt>
              <dd className="tabular">2000 ms 流式直写</dd>
              <dt>当前已写</dt>
              <dd className="tabular">{(recordingBytes / (1024 * 1024)).toFixed(2)} MiB</dd>
              <dt>点击波纹</dt>
              <dd>
                <button type="button" className="btn" onClick={toggleClickRipple}>
                  {clickRippleEnabled ? '已开启' : '已关闭'}
                </button>
              </dd>
            </dl>
          </aside>
        )}
      </div>
    </div>
  )
}
