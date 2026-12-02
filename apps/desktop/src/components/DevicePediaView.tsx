import { useEffect, useMemo, useRef, useState } from 'react'
import {
  mountDevicePediaViewport,
  preloadGlbAssets,
  type DevicePediaViewportHandle,
  type PediaLoadStatus,
  type ProjectedPediaLabel,
} from '@plc-sim/scene-3d'
import {
  DEVICE_PEDIA_CATALOG,
  DEVICE_PEDIA_FAMILIES,
  hasInstalledPediaModel,
  INSTALLED_PEDIA_ASSET_IDS,
  OFFLINE_ENV_HDR_PATH,
  type DevicePediaEntry,
} from '@plc-sim/training-packs'
import {
  DEFAULT_PEDIA_DEVICE_ID,
  filterPediaCatalog,
  findRelatedElectricalLabs,
  resolvePediaModelUrl,
  resolvePediaViewMode,
  type PediaFamilyFilter,
} from '../pedia/pedia-helpers'
import { useWorkbenchStore } from '../store/workbench-store'
import { DeviceSymbolSvg } from './DeviceSymbolSvg'
import {
  IconBack,
  IconClose,
  IconCube,
  IconMoon,
  IconPlay,
  IconSearch,
  IconSun,
} from './Icons'

type KnowledgeTab = 'structure' | 'specs' | 'application'

const FAMILY_FILTERS: readonly { id: PediaFamilyFilter; label: string }[] = [
  { id: 'all', label: `全部 ${DEVICE_PEDIA_CATALOG.length}` },
  ...DEVICE_PEDIA_FAMILIES.map((f) => ({ id: f.id as PediaFamilyFilter, label: f.name.replace(/类$/, '') })),
]

export function DevicePediaView() {
  const theme = useWorkbenchStore((s) => s.theme)
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme)
  const selectedPediaId = useWorkbenchStore((s) => s.selectedPediaId)
  const setSelectedPediaId = useWorkbenchStore((s) => s.setSelectedPediaId)
  const returnToLauncher = useWorkbenchStore((s) => s.returnToLauncher)
  const openScene = useWorkbenchStore((s) => s.openScene)

  const [familyFilter, setFamilyFilter] = useState<PediaFamilyFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [knowledgeTab, setKnowledgeTab] = useState<KnowledgeTab>('structure')
  const [explosionPct, setExplosionPct] = useState(0)
  const [xrayEnabled, setXrayEnabled] = useState(false)
  const [showTerminals, setShowTerminals] = useState(true)
  const [actionPreview, setActionPreview] = useState(false)
  const [reloadNonce, setReloadNonce] = useState(0)

  const [loadStatus, setLoadStatus] = useState<PediaLoadStatus>({
    state: 'idle',
    deviceId: null,
    progress: 0,
    triangleCount: 0,
    loadDurationMs: 0,
    actualExplosionPartCount: 0,
    terminalAnchorCount: 0,
    pivotCount: 0,
  })
  const [overlays, setOverlays] = useState<readonly ProjectedPediaLabel[]>([])

  const viewportContainerRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<DevicePediaViewportHandle | null>(null)

  const filteredEntries = useMemo(
    () => filterPediaCatalog(familyFilter, searchQuery),
    [familyFilter, searchQuery],
  )

  const activeEntry: DevicePediaEntry = useMemo(() => {
    return (
      DEVICE_PEDIA_CATALOG.find((e) => e.id === selectedPediaId) ??
      DEVICE_PEDIA_CATALOG.find((e) => e.id === DEFAULT_PEDIA_DEVICE_ID) ??
      DEVICE_PEDIA_CATALOG[0]!
    )
  }, [selectedPediaId])

  const modelInstalled = hasInstalledPediaModel(activeEntry.id)
  const viewMode = resolvePediaViewMode({
    entry: activeEntry,
    modelInstalled,
    loadState: loadStatus.state,
  })
  const relatedLabs = useMemo(() => findRelatedElectricalLabs(activeEntry), [activeEntry])

  // Mount dedicated 3D Device Pedia viewport once
  useEffect(() => {
    const container = viewportContainerRef.current
    if (!container) return

    const handle = mountDevicePediaViewport({
      container,
      envHdrUrl: `/${OFFLINE_ENV_HDR_PATH}`,
      theme: useWorkbenchStore.getState().theme,
      onLoadStatus: (st) => setLoadStatus(st),
      onOverlayUpdate: (labels) => setOverlays(labels),
    })
    viewportRef.current = handle

    // Warm offline template cache for all installed pedia `.glb` models gently in idle time
    const installedUrls = DEVICE_PEDIA_CATALOG.filter((e) => hasInstalledPediaModel(e.id)).map(
      (e) => `/${e.pediaGlbPath.replace(/^\/+/, '')}`,
    )
    const preloadAbort = new AbortController()
    const preloadTimer = window.setTimeout(() => {
      void preloadGlbAssets(installedUrls, preloadAbort.signal)
    }, 120)

    return () => {
      window.clearTimeout(preloadTimer)
      preloadAbort.abort()
      handle.dispose()
      viewportRef.current = null
    }
  }, [])

  // Sync light/dark theme to 3D viewport
  useEffect(() => {
    viewportRef.current?.setTheme(theme)
  }, [theme])

  // Load selected device model (or clear cleanly for P4-pending entries)
  useEffect(() => {
    const vp = viewportRef.current
    if (!vp) return

    setExplosionPct(0)
    setActionPreview(false)
    vp.setExplosion(0)
    vp.setActionPreview(false)
    vp.resetView()

    const url = resolvePediaModelUrl(activeEntry)
    if (!url) {
      vp.clearDevice()
      return
    }

    void vp.loadDevice({
      deviceId: activeEntry.id,
      modelUrl: url,
      supportsExplosion: activeEntry.supportsExplosion,
      explosionParts: activeEntry.explosionParts,
      terminals: activeEntry.terminals,
      bypassCache: reloadNonce > 0,
    })
  }, [activeEntry, reloadNonce])

  // Sync inspection controls to 3D viewport
  useEffect(() => {
    viewportRef.current?.setExplosion(activeEntry.supportsExplosion ? explosionPct / 100 : 0)
  }, [explosionPct, activeEntry.supportsExplosion])

  useEffect(() => {
    viewportRef.current?.setXray(xrayEnabled)
  }, [xrayEnabled])

  useEffect(() => {
    viewportRef.current?.setShowTerminals(showTerminals)
  }, [showTerminals])

  useEffect(() => {
    viewportRef.current?.setActionPreview(actionPreview)
  }, [actionPreview])

  const handleSelectDevice = (entry: DevicePediaEntry): void => {
    setReloadNonce(0)
    setSelectedPediaId(entry.id)
  }

  const handleClearSearch = (): void => {
    setFamilyFilter('all')
    setSearchQuery('')
  }

  return (
    <div
      className="pedia-root"
      data-surface="pedia"
      data-view-mode={viewMode}
      data-load-state={loadStatus.state}
      data-loaded-device-id={loadStatus.deviceId ?? ''}
    >
      <header className="chrome-bar">
        <div className="chrome-left">
          <button
            type="button"
            className="chrome-btn"
            onClick={returnToLauncher}
            title="返回实训大厅"
          >
            <IconBack />
            大厅
          </button>
          <span className="chrome-divider" />
          <span className="chrome-brand">
            <IconCube />
            <span>3D 元器件拆解百科</span>
          </span>
          <span className="chrome-code mono">
            {INSTALLED_PEDIA_ASSET_IDS.size}/{DEVICE_PEDIA_CATALOG.length} 已入库
          </span>
        </div>

        <div className="chrome-right">
          <button
            type="button"
            className="chrome-btn"
            onClick={() => openScene('E-01', '三相异步电动机点动与自锁控制', 'FULL_CABINET_WIRING')}
          >
            <IconPlay />
            进入实训工作台
          </button>
          <button
            type="button"
            className="chrome-btn chrome-icon-btn"
            onClick={toggleTheme}
            aria-label={theme === 'light' ? '切换深色实验主题' : '切换亮色教室主题'}
            title={theme === 'light' ? '切换深色实验主题' : '切换亮色教室主题'}
          >
            {theme === 'light' ? <IconMoon /> : <IconSun />}
          </button>
        </div>
      </header>

      <div className="pedia-body">
        {/* Left Catalog Rail (244px) */}
        <aside className="pedia-catalog-rail" aria-label="元器件分类目录">
          <div className="pedia-search-wrap">
            <IconSearch />
            <input
              type="text"
              className="pedia-search-input"
              placeholder="检索名称 / GB 代号 / 型号"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="pedia-clear-btn"
                aria-label="清空搜索"
                onClick={() => setSearchQuery('')}
              >
                <IconClose />
              </button>
            )}
          </div>

          <div className="pedia-family-pills" role="tablist" aria-label="元器件大类筛选">
            {FAMILY_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={familyFilter === f.id}
                className={`pedia-pill ${familyFilter === f.id ? 'pedia-pill-active' : ''}`}
                onClick={() => setFamilyFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="pedia-catalog-list" role="listbox" aria-label="元器件列表">
            {filteredEntries.length === 0 ? (
              <div className="pedia-empty-box" data-testid="pedia-empty-state">
                <p className="pedia-empty-title">未找到匹配的元器件</p>
                <p className="pedia-empty-desc">右侧 3D 视口已保留上次检视的模型，可随时清空筛选恢复目录。</p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleClearSearch}
                >
                  清空筛选
                </button>
              </div>
            ) : (
              filteredEntries.map((entry) => {
                const installed = hasInstalledPediaModel(entry.id)
                const selected = entry.id === activeEntry.id
                return (
                  <button
                    key={entry.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    data-device-id={entry.id}
                    className={`pedia-catalog-item ${selected ? 'pedia-catalog-item-active' : ''}`}
                    onClick={() => handleSelectDevice(entry)}
                  >
                    <div className="pedia-item-top">
                      <span className="pedia-item-sym mono">{entry.gbSymbol}</span>
                      <span className="pedia-item-name">{entry.name}</span>
                      <span
                        className={`pedia-badge mono ${installed ? 'pedia-badge-ready' : 'pedia-badge-p4'}`}
                      >
                        {installed ? '3D' : '待装'}
                      </span>
                    </div>
                    <span className="pedia-item-model mono">{entry.typicalModel}</span>
                  </button>
                )
              })
            )}
          </div>
        </aside>

        {/* Center 3D Inspection Stage (>= 640px net width at 1280x720) */}
        <section className="pedia-stage" aria-label="3D 元器件检视区">
          <div ref={viewportContainerRef} className="stage-canvas-host" />

          {/* 2D Projected Leader Lines + Part Callouts + Terminal Labels */}
          {viewMode !== 'unavailable' && viewMode !== 'corrupted' && overlays.length > 0 && (
            <div className="pedia-overlay-layer" aria-hidden="true">
              <svg className="pedia-leader-svg">
                {overlays
                  .filter((o) => o.visible && o.kind === 'part')
                  .map((o) => (
                    <g key={o.id}>
                      <line
                        x1={o.anchorX}
                        y1={o.anchorY}
                        x2={o.labelX}
                        y2={o.labelY}
                        className="pedia-leader-line"
                      />
                      <circle cx={o.anchorX} cy={o.anchorY} r={3} className="pedia-leader-dot" />
                    </g>
                  ))}
              </svg>
              {overlays
                .filter((o) => o.visible)
                .map((o) =>
                  o.kind === 'part' ? (
                    <div
                      key={o.id}
                      className="pedia-part-tag"
                      style={{ left: `${o.labelX}px`, top: `${o.labelY}px` }}
                    >
                      <span className="mono pedia-part-level">{o.subtext}</span>
                      <span>{o.text}</span>
                    </div>
                  ) : (
                    <div
                      key={o.id}
                      className="pedia-term-tag mono"
                      style={{ left: `${o.labelX}px`, top: `${o.labelY}px` }}
                      title={o.subtext}
                    >
                      {o.text}
                    </div>
                  ),
                )}
            </div>
          )}

          {/* Top-Left Non-Blocking Telemetry / Loading Status */}
          <div className="pedia-stage-hud">
            <span className="mono pedia-hud-chip">
              {activeEntry.gbSymbol} · {activeEntry.name}
            </span>
            {loadStatus.state === 'loading' && (
              <span className="mono pedia-hud-chip pedia-hud-loading">
                加载模型 {Math.round(loadStatus.progress * 100)}%
              </span>
            )}
            {loadStatus.state === 'ready' && modelInstalled && (
              <span className="mono pedia-hud-chip">
                {loadStatus.triangleCount.toLocaleString()} tris · {Math.round(loadStatus.loadDurationMs)}ms ·{' '}
                {loadStatus.terminalAnchorCount} 端子
              </span>
            )}
            {viewMode === 'partial' && (
              <span className="pedia-hud-chip pedia-hud-partial">一体式结构 · 无爆炸层级</span>
            )}
          </div>

          {/* Corrupted / Missing GLB Inline Recovery Banner */}
          {viewMode === 'corrupted' && (
            <div className="pedia-state-card pedia-state-error" role="alert">
              <p className="pedia-state-title mono">asset_corrupted · 模型加载异常</p>
              <p className="pedia-state-desc">
                元器件「{activeEntry.name}」的离线模型文件读取或解析失败（{loadStatus.errorDetail ?? '未知错误'}）。可尝试重新加载或点击左侧切换其他元器件恢复视口。
              </p>
              <div className="pedia-state-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setReloadNonce((n) => n + 1)}
                >
                  重试加载
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setSelectedPediaId(DEFAULT_PEDIA_DEVICE_ID)}
                >
                  切回交流接触器
                </button>
              </div>
            </div>
          )}

          {/* Honest Unavailable Notice when model asset is absent */}
          {viewMode === 'unavailable' && (
            <div className="pedia-state-card" role="status">
              <p className="pedia-state-title">
                {activeEntry.gbSymbol} · {activeEntry.name}（高精 CAD 模型未安装）
              </p>
              <p className="pedia-state-desc">
                P2b 首批已入库 11 种核心低压配电、变频器与电机 CAD 模型；本元器件的右侧结构原理、GB 电气图形符号、铭牌参数与端子定义已完整开放查阅。
              </p>
              <div className="pedia-state-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setSelectedPediaId('contactor-ac')}
                >
                  检视交流接触器 KM
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setSelectedPediaId('motor-3ph')}
                >
                  检视三相异步电动机 M
                </button>
              </div>
            </div>
          )}

          {/* Bottom Floating CAD Inspection Bar */}
          {modelInstalled && viewMode !== 'corrupted' && (
            <div className="pedia-control-dock" aria-label="3D 检视控制条">
              {activeEntry.supportsExplosion ? (
                <label className="pedia-explode-control">
                  <span>爆炸视图</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={explosionPct}
                    onChange={(e) => setExplosionPct(Number(e.target.value))}
                    aria-label="爆炸视图滑块"
                  />
                  <span className="mono tabular pedia-explode-val">{explosionPct}%</span>
                </label>
              ) : (
                <span className="pedia-partial-pill" data-testid="pedia-partial-badge">
                  一体式结构元件（无爆炸层级）
                </span>
              )}

              <span className="dock-sep" />

              <button
                type="button"
                className={`dock-chip ${xrayEnabled ? 'dock-chip-active' : ''}`}
                onClick={() => setXrayEnabled((v) => !v)}
              >
                外壳透视
              </button>
              <button
                type="button"
                className={`dock-chip ${showTerminals ? 'dock-chip-active' : ''}`}
                onClick={() => setShowTerminals((v) => !v)}
              >
                端子标注
              </button>
              {activeEntry.supportsActionPreview && (
                <button
                  type="button"
                  className={`dock-chip ${actionPreview ? 'dock-chip-active' : ''}`}
                  onClick={() => setActionPreview((v) => !v)}
                  title={activeEntry.actionLabel ?? '模拟典型机构动作'}
                >
                  {actionPreview ? '停止模拟动作' : '模拟动作'}
                </button>
              )}
              <button
                type="button"
                className="dock-chip"
                onClick={() => viewportRef.current?.resetView()}
                title="快捷键 R 或双击画布复位视角"
              >
                复位视角 R
              </button>
            </div>
          )}
        </section>

        {/* Right 3-Tab Knowledge Panel (298px) */}
        <aside className="pedia-knowledge-panel" aria-label="元器件知识面板">
          <div className="pedia-kp-header">
            <div className="pedia-kp-title-row">
              <span className="inspector-code mono">{activeEntry.gbSymbol}</span>
              <h2 className="pedia-kp-title">{activeEntry.name}</h2>
            </div>
            <p className="pedia-kp-model mono">{activeEntry.typicalModel}</p>
          </div>

          <div className="pedia-kp-tabs" role="tablist" aria-label="知识卡片标签页">
            <button
              type="button"
              role="tab"
              aria-selected={knowledgeTab === 'structure'}
              className={`dtab ${knowledgeTab === 'structure' ? 'dtab-active' : ''}`}
              onClick={() => setKnowledgeTab('structure')}
            >
              结构与原理
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={knowledgeTab === 'specs'}
              className={`dtab ${knowledgeTab === 'specs' ? 'dtab-active' : ''}`}
              onClick={() => setKnowledgeTab('specs')}
            >
              技术参数
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={knowledgeTab === 'application'}
              className={`dtab ${knowledgeTab === 'application' ? 'dtab-active' : ''}`}
              onClick={() => setKnowledgeTab('application')}
            >
              应用场景
            </button>
          </div>

          <div className="pedia-kp-scroll">
            {knowledgeTab === 'structure' && (
              <>
                <div className="inspector-section">
                  <p className="inspector-label">GB/T 4728 电气图形符号</p>
                  <div className="blueprint-frame">
                    <DeviceSymbolSvg entry={activeEntry} actionActive={actionPreview} />
                  </div>
                  {activeEntry.supportsActionPreview && (
                    <p className="pedia-kp-hint">
                      当前动作：{activeEntry.actionLabel ?? '典型机构动作'}（
                      {actionPreview ? '动作中' : '静态复位'}）
                    </p>
                  )}
                </div>

                <div className="inspector-section">
                  <p className="inspector-label">结构组成与工作原理</p>
                  <p className="inspector-rule">{activeEntry.structureDesc}</p>
                </div>

                <div className="inspector-section">
                  <p className="inspector-label">
                    内部爆炸拆解层级（{activeEntry.explosionParts.length} 层）
                  </p>
                  {activeEntry.supportsExplosion && activeEntry.explosionParts.length > 0 ? (
                    <ul className="pedia-part-list">
                      {activeEntry.explosionParts.map((part) => (
                        <li key={part.nodeName} className="pedia-part-row">
                          <span className="mono pedia-part-depth">L{part.depth}</span>
                          <span>{part.label}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="pedia-kp-hint">
                      一体式封装元器件，内部无独立可拆解层级，支持 360° 检视与端子定位。
                    </p>
                  )}
                </div>
              </>
            )}

            {knowledgeTab === 'specs' && (
              <>
                <div className="inspector-section">
                  <p className="inspector-label">典型铭牌与额定技术参数</p>
                  <dl className="kv-list">
                    {activeEntry.specsTable.map((row) => (
                      <div key={row.label} className="pedia-kv-pair">
                        <dt>{row.label}</dt>
                        <dd className="mono tabular">{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>

                <div className="inspector-section">
                  <p className="inspector-label">
                    端子排与额定载流（{activeEntry.terminals.length} 端子）
                  </p>
                  <div className="pedia-term-table">
                    {activeEntry.terminals.map((term) => (
                      <div key={term.anchorName} className="pedia-term-row">
                        <span className="mono pedia-term-id">{term.terminalId}</span>
                        <span className="pedia-term-desc">{term.label}</span>
                        <span className="mono tabular pedia-term-amp">{term.ratedCurrentAmps}A</span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {knowledgeTab === 'application' && (
              <>
                <div className="inspector-section">
                  <p className="inspector-label">工程应用与选型规范</p>
                  <p className="inspector-rule">{activeEntry.applicationScope}</p>
                </div>

                <div className="inspector-section">
                  <p className="inspector-label">关联电气实训项目</p>
                  {relatedLabs.length > 0 ? (
                    <div className="pedia-lab-links">
                      {relatedLabs.map((lab) => (
                        <button
                          key={lab.id}
                          type="button"
                          className="pedia-lab-btn"
                          onClick={() => openScene(lab.id, lab.title, 'FULL_CABINET_WIRING')}
                        >
                          <span className="mono pedia-lab-code">{lab.id}</span>
                          <span className="pedia-lab-title">{lab.title}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="pedia-kp-hint">
                      可在实训工作台自由装调模式中选用本类器件开展综合控制接线。
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
