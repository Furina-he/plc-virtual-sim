import { useMemo, useState } from 'react'
import { UPI_BYTE_LENGTH } from '@plc-sim/core'
import {
  AUTOMATION_SCENES,
  DEVICE_PEDIA_FAMILIES,
  ELECTRICAL_LABS,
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

  const theme = useWorkbenchStore((s) => s.theme)
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme)
  const openScene = useWorkbenchStore((s) => s.openScene)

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
      if (plcFilter !== 'all' && scene.category !== plcFilter) return false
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

  const totalPediaCount = DEVICE_PEDIA_FAMILIES.reduce((sum, f) => sum + f.count, 0)

  const clearFilters = (): void => {
    setQuery('')
    setPlcFilter('all')
  }

  return (
    <div className="launcher-root">
      <header className="launcher-header">
        <div className="launcher-brand">
          <div className="brand-plate">
            <IconBrandMark className="brand-plate-icon" />
            <h1 className="launcher-title">电气控制与 PLC 应用技术虚拟仿真教学平台</h1>
          </div>
          <span className="launcher-spec-tag">
            离线三维配电装调排故 · 西门子 / 三菱虚实联调
          </span>
        </div>

        <div className="topbar-group">
          <button
            type="button"
            className="btn btn-chrome"
            onClick={toggleTheme}
            title="切换教室白天投影浅色主题或实训室暗色主题"
          >
            {theme === 'light' ? <IconSun /> : <IconMoon />}
            {theme === 'light' ? '浅色投影' : '暗色实训'}
          </button>
          <span className="topbar-divider" />
          <button
            type="button"
            className="btn btn-chrome"
            onClick={() => void onOpenProjectFile()}
          >
            <IconFolder />
            打开工程
          </button>
          <button
            type="button"
            className="btn btn-chrome-teal"
            onClick={() => openScene('FREE-CABINET', '自由配电柜装调', 'FULL_CABINET_WIRING')}
          >
            <IconPlay />
            新建自由装调
          </button>
        </div>
      </header>

      <div className="launcher-body">
        <aside className="launcher-rail" aria-label="实训课程与规范索引">
          <nav className="launcher-nav" aria-label="实训模块导航">
            <button
              type="button"
              className="nav-item"
              aria-selected={tab === 'electrical'}
              onClick={() => {
                setTab('electrical')
                setQuery('')
              }}
            >
              <span className="nav-item-label">
                <IconClipboard />
                <span>电工配电与排故实训</span>
              </span>
              <span className="nav-count mono">{ELECTRICAL_LABS.length}</span>
            </button>

            <button
              type="button"
              className="nav-item"
              aria-selected={tab === 'plc'}
              onClick={() => {
                setTab('plc')
                setQuery('')
              }}
            >
              <span className="nav-item-label">
                <IconCpu />
                <span>PLC 自动化场景联调</span>
              </span>
              <span className="nav-count mono">{AUTOMATION_SCENES.length}</span>
            </button>

            <button
              type="button"
              className="nav-item"
              aria-selected={tab === 'pedia'}
              onClick={() => {
                setTab('pedia')
                setQuery('')
              }}
            >
              <span className="nav-item-label">
                <IconCube />
                <span>3D 元器件拆解百科</span>
              </span>
              <span className="nav-count mono">{totalPediaCount}</span>
            </button>
          </nav>

          <div className="rail-reference">
            <div>
              <h2 className="rail-ref-heading">国标导线相色基准（GB/T）</h2>
              <div className="phase-legend-grid" style={{ marginTop: '8px' }}>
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

            <div style={{ paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
              <h2 className="rail-ref-heading">工作台常用操作</h2>
              <dl className="kv-list" style={{ marginTop: '6px' }}>
                <dt>第一视角漫游</dt>
                <dd className="mono">W A S D</dd>
                <dt>聚焦配电工位</dt>
                <dd>点击配电盘</dd>
                <dt>端子键盘切换</dt>
                <dd className="mono">Tab / Enter</dd>
                <dt>退回漫游视角</dt>
                <dd className="mono">Esc</dd>
              </dl>
            </div>
          </div>
        </aside>

        <main className="launcher-content">
          {tab === 'electrical' && (
            <section className="catalog-sheet">
              <div className="catalog-head">
                <div>
                  <h2 className="catalog-title">三相异步电动机继电控制与排故实训（E-01 ~ E-08）</h2>
                  <p className="catalog-subtitle">
                    35mm DIN 导轨三维装配、工频电路求解与万用表分段排故实训目录
                  </p>
                </div>
                <div className="catalog-controls">
                  <label className="search-box">
                    <IconSearch className="search-box-icon" />
                    <input
                      type="text"
                      className="search-input"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="检索编号、名称或元器件..."
                      aria-label="检索电工实训项目"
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

              {filteredElectrical.length === 0 ? (
                <div className="empty-state">
                  <span>未找到匹配「{query}」的电工实训项目。</span>
                  <button type="button" className="btn" onClick={clearFilters}>
                    清空筛选
                  </button>
                </div>
              ) : (
                <table className="curriculum-table">
                  <thead>
                    <tr>
                      <th style={{ width: '82px' }}>编号</th>
                      <th>实训项目名称</th>
                      <th>核心元器件清单</th>
                      <th style={{ width: '158px' }}>电机默认连片</th>
                      <th style={{ width: '108px' }}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredElectrical.map((lab) => (
                      <tr key={lab.id}>
                        <td>
                          <span className="code-chip mono">{lab.id}</span>
                        </td>
                        <td style={{ fontWeight: 600 }}>{lab.title}</td>
                        <td className="bom-cell tabular">{lab.bomSummary}</td>
                        <td>
                          <span
                            className={`spec-pill ${
                              lab.defaultMotorBridge === 'NONE' ? 'spec-pill-warn' : ''
                            }`}
                          >
                            {lab.defaultMotorBridge === 'NONE'
                              ? '无连片（六线引出）'
                              : '星形短接（Y）'}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => openScene(lab.id, lab.title, 'FULL_CABINET_WIRING')}
                          >
                            进入实训
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {tab === 'plc' && (
            <section className="catalog-sheet">
              <div className="catalog-head">
                <div>
                  <h2 className="catalog-title">PLC 自动应用场景仿真模块（A-01 ~ A-20）</h2>
                  <p className="catalog-subtitle">
                    支持内置软 PLC 示范运行与西门子博途 / 三菱 GX Works2 虚实自由 I/O 联调
                  </p>
                </div>
                <div className="catalog-controls">
                  <div className="filter-bar" role="group" aria-label="场景工艺分类筛选">
                    {PLC_FILTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={`btn btn-sm ${plcFilter === f.id ? 'btn-active' : ''}`}
                        onClick={() => setPlcFilter(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <label className="search-box">
                    <IconSearch className="search-box-icon" />
                    <input
                      type="text"
                      className="search-input"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="检索编号、场景或点位..."
                      aria-label="检索 PLC 自动化场景"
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

              {filteredPlc.length === 0 ? (
                <div className="empty-state">
                  <span>当前筛选条件下暂无匹配的自动化实训场景。</span>
                  <button type="button" className="btn" onClick={clearFilters}>
                    恢复全部 20 项场景
                  </button>
                </div>
              ) : (
                <table className="curriculum-table">
                  <thead>
                    <tr>
                      <th style={{ width: '82px' }}>编号</th>
                      <th>自动化实训场景</th>
                      <th style={{ width: '176px' }}>典型点位规模</th>
                      <th style={{ width: '148px' }}>默认模式 / 组态</th>
                      <th style={{ width: '108px' }}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPlc.map((scene) => (
                      <tr key={scene.id}>
                        <td>
                          <span className="code-chip mono">{scene.id}</span>
                        </td>
                        <td style={{ fontWeight: 600 }}>{scene.title}</td>
                        <td className="mono bom-cell">{scene.ioScale}</td>
                        <td>
                          <span
                            className={`spec-pill ${scene.includesHmi ? 'spec-pill-accent' : ''}`}
                          >
                            {scene.includesHmi ? '2D I/O + 内置 HMI' : '2D 自由 I/O 映射'}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() =>
                              openScene(scene.id, scene.title, scene.defaultWiringMode)
                            }
                          >
                            进入场景
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {tab === 'pedia' && (
            <section className="catalog-sheet">
              <div className="catalog-head">
                <div>
                  <h2 className="catalog-title">3D 工业元器件拆解认知模块</h2>
                  <p className="catalog-subtitle">
                    首批四大工业元器件家族共 <span className="tabular">{totalPediaCount}</span>{' '}
                    种标准型号，支持爆炸拆解与端子引脚标注
                  </p>
                </div>
                <div className="catalog-controls">
                  <label className="search-box">
                    <IconSearch className="search-box-icon" />
                    <input
                      type="text"
                      className="search-input"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="检索元件家族、符号或名称..."
                      aria-label="检索元器件百科"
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

              {filteredPedia.length === 0 ? (
                <div className="empty-state">
                  <span>未找到匹配「{query}」的元器件类别。</span>
                  <button type="button" className="btn" onClick={clearFilters}>
                    清空筛选
                  </button>
                </div>
              ) : (
                <table className="curriculum-table">
                  <thead>
                    <tr>
                      <th style={{ width: '160px' }}>元器件家族</th>
                      <th style={{ width: '92px' }}>首批数量</th>
                      <th style={{ width: '220px' }}>国标符号 / 型号代表</th>
                      <th>覆盖清单概要</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPedia.map((fam) => (
                      <tr key={fam.id}>
                        <td style={{ fontWeight: 600 }}>{fam.name}</td>
                        <td>
                          <span className="code-chip tabular">
                            <span className="mono">{fam.count}</span>&nbsp;种
                          </span>
                        </td>
                        <td className="mono bom-cell">{fam.codeExamples}</td>
                        <td className="bom-cell">{fam.devicesSummary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              <div className="pedia-preview-bar">
                <p className="pedia-preview-note">
                  当前工作台已内置样例三极断路器（<span className="mono">QF1</span>
                  ）三维模型与端子定位交互；全量 <span className="tabular">36</span>{' '}
                  种工业元器件拆解模型与动作仿真包正在持续装库中。
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    openScene('PEDIA-PREVIEW', '元器件 3D 视口预览', 'FULL_CABINET_WIRING')
                  }
                >
                  <IconCube />
                  进入 3D 视口预览
                </button>
              </div>
            </section>
          )}
        </main>
      </div>

      <footer className="launcher-footer">
        <div className="topbar-group">
          <span>
            离线域：
            <span className="mono">
              {typeof window !== 'undefined' ? window.location.origin : 'n/a'}
            </span>
          </span>
          <span className="surface-divider" />
          <span>
            跨域隔离：<span className="mono">{coi ? 'COI=true' : 'COI=false'}</span>
          </span>
          <span className="surface-divider" />
          <span>
            过程映像：
            <span className="mono">{hasSab ? `SAB ${UPI_BYTE_LENGTH}B` : 'unavailable'}</span>
          </span>
        </div>
        <span>运行环境：{formatRuntimeModeLabel(runtimeMode)}</span>
      </footer>
    </div>
  )
}
