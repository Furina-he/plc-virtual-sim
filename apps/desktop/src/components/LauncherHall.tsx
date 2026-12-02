import { useMemo, useState } from 'react'
import { UPI_BYTE_LENGTH } from '@plc-sim/core'
import { isBenchmarkAutomationSceneId } from '@plc-sim/sim-worker'
import {
  AUTOMATION_SCENES,
  DEVICE_PEDIA_CATALOG,
  DEVICE_PEDIA_FAMILIES,
  ELECTRICAL_LABS,
  INSTALLED_PEDIA_ASSET_IDS,
  type AutomationSceneCategory,
} from '@plc-sim/training-packs'
import { useWorkbenchStore } from '../store/workbench-store'
import {
  IconBrandMark,
  IconClipboard,
  IconClose,
  IconCpu,
  IconCube,
  IconFolder,
  IconMoon,
  IconPlay,
  IconSearch,
  IconSun,
} from './Icons'
import {
  ElectricalSchematicPreview,
  PediaExplodePreview,
  PlcTopologyPreview,
} from './SchematicPreview'

type LauncherTab = 'electrical' | 'plc' | 'pedia'
type PlcFilter = 'all' | AutomationSceneCategory

interface LauncherHallProps {
  runtimeMode: string
  onOpenProjectFile(): Promise<void>
}

const PLC_FILTERS: readonly { id: PlcFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'logic', label: '逻辑' },
  { id: 'motion', label: '运动' },
  { id: 'process', label: '过程' },
  { id: 'hmi', label: '含 HMI' },
]

function formatRuntimeModeLabel(mode: string): string {
  switch (mode) {
    case 'standard':
      return '离线桌面端'
    case 'mock':
      return '模拟联调态'
    case 'browser-preview':
      return '浏览器预览'
    default:
      return '初始化中'
  }
}

export function LauncherHall({ runtimeMode, onOpenProjectFile }: LauncherHallProps) {
  const [tab, setTab] = useState<LauncherTab>('electrical')
  const [query, setQuery] = useState('')
  const [plcFilter, setPlcFilter] = useState<PlcFilter>('all')
  const [selectedLabId, setSelectedLabId] = useState<string>(ELECTRICAL_LABS[0]!.id)
  const [selectedSceneId, setSelectedSceneId] = useState<string>(AUTOMATION_SCENES[0]!.id)
  const [selectedFamilyId, setSelectedFamilyId] = useState<string>(DEVICE_PEDIA_FAMILIES[0]!.id)

  const theme = useWorkbenchStore((s) => s.theme)
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme)
  const openScene = useWorkbenchStore((s) => s.openScene)
  const openPedia = useWorkbenchStore((s) => s.openPedia)

  const coi = typeof window !== 'undefined' ? window.crossOriginIsolated : false
  const hasSab = typeof SharedArrayBuffer === 'function'
  const normalizedQuery = query.trim().toLowerCase()

  const filteredElectrical = useMemo(() => {
    if (!normalizedQuery) return ELECTRICAL_LABS
    return ELECTRICAL_LABS.filter(
      (lab) =>
        lab.id.toLowerCase().includes(normalizedQuery) ||
        lab.title.toLowerCase().includes(normalizedQuery) ||
        lab.bomSummary.toLowerCase().includes(normalizedQuery),
    )
  }, [normalizedQuery])

  const filteredPlc = useMemo(() => {
    return AUTOMATION_SCENES.filter((scene) => {
      if (plcFilter === 'hmi') {
        if (!scene.includesHmi) return false
      } else if (plcFilter !== 'all' && scene.category !== plcFilter) {
        return false
      }
      if (!normalizedQuery) return true
      return (
        scene.id.toLowerCase().includes(normalizedQuery) ||
        scene.title.toLowerCase().includes(normalizedQuery) ||
        scene.ioScale.toLowerCase().includes(normalizedQuery)
      )
    })
  }, [normalizedQuery, plcFilter])

  const filteredPedia = useMemo(() => {
    if (!normalizedQuery) return DEVICE_PEDIA_FAMILIES
    return DEVICE_PEDIA_FAMILIES.filter(
      (fam) =>
        fam.name.toLowerCase().includes(normalizedQuery) ||
        fam.codeExamples.toLowerCase().includes(normalizedQuery) ||
        fam.devicesSummary.toLowerCase().includes(normalizedQuery),
    )
  }, [normalizedQuery])

  const activeLab =
    filteredElectrical.find((l) => l.id === selectedLabId) ??
    filteredElectrical[0] ??
    ELECTRICAL_LABS[0]!
  const activeScene =
    filteredPlc.find((s) => s.id === selectedSceneId) ??
    filteredPlc[0] ??
    AUTOMATION_SCENES[0]!
  const activeFamily =
    filteredPedia.find((f) => f.id === selectedFamilyId) ??
    filteredPedia[0] ??
    DEVICE_PEDIA_FAMILIES[0]!

  const totalPediaCount = DEVICE_PEDIA_FAMILIES.reduce((sum, f) => sum + f.count, 0)

  const clearFilters = (): void => {
    setQuery('')
    setPlcFilter('all')
  }

  return (
    <div className="launcher-root">
      <header className="titlebar">
        <div className="tb-group">
          <div className="tb-brand">
            <IconBrandMark className="tb-brand-icon" />
            <span className="tb-brand-name">电气控制与 PLC 虚拟仿真教学平台</span>
          </div>
          <span className="tb-divider" />
          <span className="tb-brand-sub">离线三维配电装调 · 西门子 / 三菱虚实联调</span>
        </div>

        <div className="tb-group">
          <button
            type="button"
            className="tb-btn"
            onClick={() => void onOpenProjectFile()}
            title="打开本地 .plcproj 实训工程"
          >
            <IconFolder />
            打开工程
          </button>
          <button
            type="button"
            className="tb-btn tb-btn-accent"
            onClick={() => openScene('FREE-CABINET', '自由配电柜装调', 'FULL_CABINET_WIRING')}
          >
            <IconPlay />
            新建自由装调
          </button>
          <span className="tb-divider" />
          <button
            type="button"
            className="tb-btn tb-btn-icon"
            onClick={toggleTheme}
            title={theme === 'light' ? '当前浅色投影主题，点击切换暗色实训' : '当前暗色实训主题，点击切换浅色投影'}
            aria-label="切换明暗主题"
          >
            {theme === 'light' ? <IconSun /> : <IconMoon />}
          </button>
        </div>
      </header>

      <div className="launcher-grid">
        {/* Pane 1: Left Navigation & Reference Rail */}
        <aside className="portal-rail" aria-label="实训模块导航">
          <nav className="rail-section" aria-label="课程库分类">
            <p className="rail-section-title">实训课程库</p>
            <button
              type="button"
              className="rail-row"
              aria-selected={tab === 'electrical'}
              onClick={() => {
                setTab('electrical')
                setQuery('')
              }}
            >
              <span className="rail-row-label">
                <IconClipboard />
                <span>电工配电与排故</span>
              </span>
              <span className="rail-row-count mono">{ELECTRICAL_LABS.length}</span>
            </button>

            <button
              type="button"
              className="rail-row"
              aria-selected={tab === 'plc'}
              onClick={() => {
                setTab('plc')
                setQuery('')
              }}
            >
              <span className="rail-row-label">
                <IconCpu />
                <span>PLC 自动化场景</span>
              </span>
              <span className="rail-row-count mono">{AUTOMATION_SCENES.length}</span>
            </button>

            <button
              type="button"
              className="rail-row"
              aria-selected={tab === 'pedia'}
              onClick={() => {
                setTab('pedia')
                setQuery('')
              }}
            >
              <span className="rail-row-label">
                <IconCube />
                <span>3D 元器件百科</span>
              </span>
              <span className="rail-row-count mono">{totalPediaCount}</span>
            </button>
          </nav>

          <div className="rail-section">
            <p className="rail-section-title">快捷工作区</p>
            <button
              type="button"
              className="rail-row"
              onClick={() => openScene('FREE-CABINET', '自由配电柜装调', 'FULL_CABINET_WIRING')}
            >
              <span className="rail-row-label">
                <IconPlay />
                <span>空白自由配电柜</span>
              </span>
            </button>
            <button
              type="button"
              className="rail-row"
              onClick={() => void onOpenProjectFile()}
            >
              <span className="rail-row-label">
                <IconFolder />
                <span>打开 .plcproj 存档</span>
              </span>
            </button>
          </div>

          <div className="rail-section">
            <p className="rail-section-title">国标导线相色（GB/T）</p>
            <div className="phase-legend-grid">
              <span className="phase-legend-item">
                <span className="phase-swatch phase-l1" />
                <span className="mono">L1</span> 黄相
              </span>
              <span className="phase-legend-item">
                <span className="phase-swatch phase-l2" />
                <span className="mono">L2</span> 绿相
              </span>
              <span className="phase-legend-item">
                <span className="phase-swatch phase-l3" />
                <span className="mono">L3</span> 红相
              </span>
              <span className="phase-legend-item">
                <span className="phase-swatch phase-n" />
                <span className="mono">N</span> 淡蓝
              </span>
              <span className="phase-legend-item">
                <span className="phase-swatch phase-pe" />
                <span className="mono">PE</span> 黄绿
              </span>
            </div>
          </div>
        </aside>

        {/* Pane 2: Center Dense Curriculum Browser */}
        <main className="portal-browser">
          <div className="browser-toolbar">
            <h1 className="browser-heading">
              {tab === 'electrical' && '三相异步电动机继电控制与排故（E-01 ~ E-08）'}
              {tab === 'plc' && 'PLC 自动应用场景仿真（A-01 ~ A-20）'}
              {tab === 'pedia' && '3D 工业元器件拆解认知库'}
            </h1>

            <div className="browser-tools">
              {tab === 'plc' && (
                <div className="filter-tabs" role="group" aria-label="场景工艺分类筛选">
                  {PLC_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className="filter-tab"
                      aria-pressed={plcFilter === f.id}
                      onClick={() => setPlcFilter(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}

              <label className="search-box">
                <IconSearch className="search-box-icon" />
                <input
                  type="text"
                  className="search-input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="检索编号、名称或元件..."
                  aria-label="检索实训目录"
                />
                {query && (
                  <button
                    type="button"
                    className="search-clear"
                    onClick={() => setQuery('')}
                    aria-label="清空检索词"
                  >
                    <IconClose />
                  </button>
                )}
              </label>
            </div>
          </div>

          <div className="browser-list" role="listbox" aria-label="实训项目列表">
            {tab === 'electrical' && (
              <>
                <div className="browser-list-head">
                  <span>编号</span>
                  <span>实训项目与核心清单</span>
                  <span>电机默认连片</span>
                </div>
                {filteredElectrical.length === 0 ? (
                  <div className="empty-state">
                    <span>未找到匹配「{query}」的电工实训项目。</span>
                    <button type="button" className="btn btn-sm" onClick={clearFilters}>
                      清空筛选
                    </button>
                  </div>
                ) : (
                  filteredElectrical.map((lab) => (
                    <button
                      key={lab.id}
                      type="button"
                      role="option"
                      className="catalog-row"
                      aria-selected={activeLab.id === lab.id}
                      onClick={() => setSelectedLabId(lab.id)}
                      onDoubleClick={() => openScene(lab.id, lab.title, 'FULL_CABINET_WIRING')}
                    >
                      <span className="row-code mono">{lab.id}</span>
                      <span className="row-title-block">
                        <span className="row-title">{lab.title}</span>
                        <span className="row-sub tabular">{lab.bomSummary}</span>
                      </span>
                      <span
                        className={`row-meta ${
                          lab.defaultMotorBridge === 'NONE' ? 'row-meta-warn' : ''
                        }`}
                      >
                        {lab.defaultMotorBridge === 'NONE' ? '无连片（六线引出）' : '星形短接（Y）'}
                      </span>
                    </button>
                  ))
                )}
              </>
            )}

            {tab === 'plc' && (
              <>
                <div className="browser-list-head">
                  <span>编号</span>
                  <span>自动化实训场景</span>
                  <span>典型点位规模</span>
                </div>
                {filteredPlc.length === 0 ? (
                  <div className="empty-state">
                    <span>当前筛选条件下暂无匹配的自动化场景。</span>
                    <button type="button" className="btn btn-sm" onClick={clearFilters}>
                      恢复全部 20 项
                    </button>
                  </div>
                ) : (
                  filteredPlc.map((scene) => (
                    <button
                      key={scene.id}
                      type="button"
                      role="option"
                      className="catalog-row"
                      aria-selected={activeScene.id === scene.id}
                      onClick={() => setSelectedSceneId(scene.id)}
                      onDoubleClick={() =>
                        openScene(scene.id, scene.title, scene.defaultWiringMode)
                      }
                    >
                      <span className="row-code mono">{scene.id}</span>
                      <span className="row-title-block">
                        <span className="row-title">{scene.title}</span>
                        <span className="row-sub">{scene.mechanismSummary}</span>
                      </span>
                      <span
                        className={`row-meta mono ${scene.includesHmi ? 'row-meta-accent' : ''}`}
                      >
                        {scene.ioScale}
                      </span>
                    </button>
                  ))
                )}
              </>
            )}

            {tab === 'pedia' && (
              <>
                <div className="browser-list-head">
                  <span>数量</span>
                  <span>工业元器件家族与符号</span>
                  <span>典型代表</span>
                </div>
                {filteredPedia.length === 0 ? (
                  <div className="empty-state">
                    <span>未找到匹配「{query}」的元器件分类。</span>
                    <button type="button" className="btn btn-sm" onClick={clearFilters}>
                      清空筛选
                    </button>
                  </div>
                ) : (
                  filteredPedia.map((fam) => (
                    <button
                      key={fam.id}
                      type="button"
                      role="option"
                      className="catalog-row"
                      aria-selected={activeFamily.id === fam.id}
                      onClick={() => setSelectedFamilyId(fam.id)}
                      onDoubleClick={() => {
                        const firstInFamily =
                          DEVICE_PEDIA_CATALOG.find(
                            (d) => d.family === fam.id && INSTALLED_PEDIA_ASSET_IDS.has(d.id),
                          ) ?? DEVICE_PEDIA_CATALOG.find((d) => d.family === fam.id)
                        openPedia(firstInFamily?.id ?? 'contactor-ac')
                      }}
                    >
                      <span className="row-code mono">{fam.count}</span>
                      <span className="row-title-block">
                        <span className="row-title">{fam.name}</span>
                        <span className="row-sub">{fam.devicesSummary}</span>
                      </span>
                      <span className="row-meta mono">{fam.codeExamples.split(' · ').slice(0, 3).join(' · ')}</span>
                    </button>
                  ))
                )}
              </>
            )}
          </div>
        </main>

        {/* Pane 3: Right Technical Preview & Launch Inspector */}
        <aside className="portal-inspector" aria-label="实训规格与原理预览">
          {tab === 'electrical' && (
            <>
              <div className="inspector-scroll">
                <div className="inspector-head">
                  <div className="inspector-title-row">
                    <span className="inspector-code mono">{activeLab.id}</span>
                    <h2 className="inspector-title">{activeLab.title}</h2>
                  </div>
                  <p className="inspector-spec-line tabular">{activeLab.electricalSpec}</p>
                </div>

                <div className="blueprint-frame">
                  <ElectricalSchematicPreview lab={activeLab} />
                </div>

                <div className="inspector-section">
                  <p className="inspector-label">电气与装调参数</p>
                  <dl className="kv-list">
                    <dt>接线数据源</dt>
                    <dd>3D 柜内导线网表</dd>
                    <dt>默认电机连片</dt>
                    <dd>
                      {activeLab.defaultMotorBridge === 'NONE'
                        ? '无连片（六线引出）'
                        : '星形短接（Y）'}
                    </dd>
                    <dt>仿真求解频率</dt>
                    <dd className="mono">100 Hz · MNA</dd>
                  </dl>
                </div>

                <div className="inspector-section">
                  <p className="inspector-label">必备元器件清单</p>
                  <div className="bom-tag-wrap">
                    {activeLab.bomItems.map((item) => (
                      <span key={item} className="bom-tag tabular">
                        {item}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="inspector-section">
                  <p className="inspector-label">闭环验证要点</p>
                  <p className="inspector-rule">{activeLab.verificationRule}</p>
                </div>
              </div>

              <div className="inspector-footer">
                <button
                  type="button"
                  className="btn btn-primary btn-launch"
                  onClick={() => openScene(activeLab.id, activeLab.title, 'FULL_CABINET_WIRING')}
                >
                  <IconPlay />
                  进入 {activeLab.id} 实训工位
                </button>
                <p className="inspector-hint">双击左侧任意实训行可直接打开工作台</p>
              </div>
            </>
          )}

          {tab === 'plc' && (
            <>
              <div className="inspector-scroll">
                <div className="inspector-head">
                  <div className="inspector-title-row">
                    <span className="inspector-code mono">{activeScene.id}</span>
                    <h2 className="inspector-title">{activeScene.title}</h2>
                  </div>
                  <p className="inspector-spec-line mono">{activeScene.ioScale}</p>
                </div>

                <div className="blueprint-frame">
                  <PlcTopologyPreview scene={activeScene} />
                </div>

                <div className="inspector-section">
                  <p className="inspector-label">联调与组态规格</p>
                  <dl className="kv-list">
                    <dt>I/O 数据源</dt>
                    <dd>2D 自由 I/O 映射表</dd>
                    <dt>内置触摸屏</dt>
                    <dd>{activeScene.includesHmi ? '含 7 寸组态 HMI' : '无独立 HMI'}</dd>
                    <dt>模拟量通道</dt>
                    <dd>{activeScene.hasAnalog ? '含 AI / AO 连续量' : '纯开关量 DI / DO'}</dd>
                    <dt>支持控制器</dt>
                    <dd>内置软 PLC / 西门子 / 三菱</dd>
                    <dt>实装状态</dt>
                    <dd>
                      {isBenchmarkAutomationSceneId(activeScene.id)
                        ? '已实装（含内置 ST 示范与离线模板）'
                        : '待接入'}
                    </dd>
                  </dl>
                </div>

                <div className="inspector-section">
                  <p className="inspector-label">三维机构与传感配置</p>
                  <p className="inspector-rule">{activeScene.mechanismSummary}</p>
                </div>

                <div className="inspector-section">
                  <p className="inspector-label">工艺与安全联锁</p>
                  <p className="inspector-rule">{activeScene.safetyRule}</p>
                </div>
              </div>

              <div className="inspector-footer">
                <button
                  type="button"
                  className="btn btn-primary btn-launch"
                  onClick={() =>
                    openScene(activeScene.id, activeScene.title, activeScene.defaultWiringMode)
                  }
                >
                  <IconPlay />
                  进入 {activeScene.id} 自动化场景
                </button>
                <p className="inspector-hint">双击左侧场景行可直接打开工作台</p>
              </div>
            </>
          )}

          {tab === 'pedia' && (
            <>
              <div className="inspector-scroll">
                <div className="inspector-head">
                  <div className="inspector-title-row">
                    <span className="inspector-code mono">{activeFamily.count} 种</span>
                    <h2 className="inspector-title">{activeFamily.name}</h2>
                  </div>
                  <p className="inspector-spec-line mono">{activeFamily.codeExamples}</p>
                </div>

                <div className="blueprint-frame">
                  <PediaExplodePreview family={activeFamily} />
                </div>

                <div className="inspector-section">
                  <p className="inspector-label">覆盖元器件清单</p>
                  <p className="inspector-rule">{activeFamily.devicesSummary}</p>
                </div>

                <div className="inspector-section">
                  <p className="inspector-label">交互检视能力</p>
                  <dl className="kv-list">
                    <dt>结构拆解</dt>
                    <dd className="tabular">0% ~ 100% 轴向爆炸</dd>
                    <dt>外壳透视</dt>
                    <dd>半透明内部铁芯/触点</dd>
                    <dt>当前入库</dt>
                    <dd className="mono tabular">
                      {INSTALLED_PEDIA_ASSET_IDS.size} / {DEVICE_PEDIA_CATALOG.length} 高精 CAD 模型
                    </dd>
                  </dl>
                </div>
              </div>

              <div className="inspector-footer">
                <button
                  type="button"
                  className="btn btn-primary btn-launch"
                  onClick={() => openPedia('contactor-ac')}
                >
                  <IconCube />
                  进入 3D 元器件拆解百科
                </button>
                <p className="inspector-hint">
                  全量 {INSTALLED_PEDIA_ASSET_IDS.size}/{DEVICE_PEDIA_CATALOG.length} 种高精 CAD 元器件已入库，支持爆炸拆解与透视检视
                </p>
              </div>
            </>
          )}
        </aside>
      </div>

      <footer className="statusbar">
        <div className="statusbar-group">
          <span className="mono">
            {typeof window !== 'undefined' ? window.location.origin : 'n/a'}
          </span>
          <span className="surface-divider" />
          <span className="mono">{coi ? 'COI' : 'NO-COI'}</span>
          <span className="surface-divider" />
          <span className="mono">{hasSab ? `UPI ${UPI_BYTE_LENGTH}B` : 'NO-SAB'}</span>
        </div>
        <span>{formatRuntimeModeLabel(runtimeMode)}</span>
      </footer>
    </div>
  )
}
