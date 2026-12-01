import { useState } from 'react'
import { UPI_BYTE_LENGTH } from '@plc-sim/core'
import { AUTOMATION_SCENES, ELECTRICAL_LABS } from '@plc-sim/training-packs'
import { useWorkbenchStore } from '../store/workbench-store'
import { IconFolder, IconPlay } from './Icons'

type LauncherTab = 'electrical' | 'plc' | 'pedia'

interface LauncherHallProps {
  runtimeMode: string
  onOpenProjectFile(): Promise<void>
}

export function LauncherHall({ runtimeMode, onOpenProjectFile }: LauncherHallProps) {
  const [tab, setTab] = useState<LauncherTab>('electrical')
  const openScene = useWorkbenchStore((s) => s.openScene)
  const coi = typeof window !== 'undefined' ? window.crossOriginIsolated : false
  const hasSab = typeof SharedArrayBuffer === 'function'

  return (
    <div className="launcher-root">
      <header className="launcher-header">
        <div>
          <h1 className="launcher-title">电气控制与 PLC 应用技术虚拟仿真教学平台</h1>
          <p className="launcher-sub">
            离线三维配电装调排故与西门子 / 三菱 PLC 虚实联调实训环境
          </p>
        </div>
        <div className="topbar-group">
          <button type="button" className="btn" onClick={() => void onOpenProjectFile()}>
            <IconFolder />
            打开 .plcproj 工程
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => openScene('FREE-CABINET', '自由配电柜装调', 'FULL_CABINET_WIRING')}
          >
            <IconPlay />
            新建自由装调
          </button>
        </div>
      </header>

      <div className="launcher-body">
        <nav className="launcher-nav" aria-label="实训模块导航">
          <button
            type="button"
            className="nav-item"
            aria-selected={tab === 'electrical'}
            onClick={() => setTab('electrical')}
          >
            <span>电工配电与排故实训</span>
            <span className="tabular">{ELECTRICAL_LABS.length}</span>
          </button>
          <button
            type="button"
            className="nav-item"
            aria-selected={tab === 'plc'}
            onClick={() => setTab('plc')}
          >
            <span>PLC 自动化场景联调</span>
            <span className="tabular">{AUTOMATION_SCENES.length}</span>
          </button>
          <button
            type="button"
            className="nav-item"
            aria-selected={tab === 'pedia'}
            onClick={() => setTab('pedia')}
          >
            <span>3D 元器件拆解百科</span>
            <span className="tabular">36+</span>
          </button>
        </nav>

        <main className="launcher-content">
          {tab === 'electrical' && (
            <section>
              <h2 className="panel-heading">三相异步电动机继电控制与排故实训（E-01 ~ E-08）</h2>
              <table className="curriculum-table">
                <thead>
                  <tr>
                    <th style={{ width: '76px' }}>编号</th>
                    <th>实训项目名称</th>
                    <th style={{ width: '130px' }}>电机默认连片</th>
                    <th style={{ width: '120px' }}>接线模式</th>
                    <th style={{ width: '100px' }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {ELECTRICAL_LABS.map((lab) => (
                    <tr key={lab.id}>
                      <td className="tabular">{lab.id}</td>
                      <td>{lab.title}</td>
                      <td className="tabular">
                        {lab.defaultMotorBridge === 'NONE' ? '无连片（六线引出）' : '星形短接（Y）'}
                      </td>
                      <td>三维配电接线</td>
                      <td>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => openScene(lab.id, lab.title, 'FULL_CABINET_WIRING')}
                        >
                          进入实训
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {tab === 'plc' && (
            <section>
              <h2 className="panel-heading">PLC 自动应用场景仿真模块（A-01 ~ A-20）</h2>
              <table className="curriculum-table">
                <thead>
                  <tr>
                    <th style={{ width: '76px' }}>编号</th>
                    <th>自动化实训场景</th>
                    <th style={{ width: '150px' }}>默认数据源模式</th>
                    <th style={{ width: '100px' }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {AUTOMATION_SCENES.map((scene) => (
                    <tr key={scene.id}>
                      <td className="tabular">{scene.id}</td>
                      <td>{scene.title}</td>
                      <td>2D 自由 I/O 映射</td>
                      <td>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => openScene(scene.id, scene.title, scene.defaultWiringMode)}
                        >
                          进入场景
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {tab === 'pedia' && (
            <section>
              <h2 className="panel-heading">3D 工业元器件拆解认知模块（3.2.1 ▲）</h2>
              <div className="empty-guide" style={{ marginTop: '12px', maxWidth: '640px' }}>
                <p style={{ margin: '0 0 8px', color: 'var(--text-primary)', fontWeight: 600 }}>
                  元器件爆炸视图与原理演示（将于 P2 阶段导入 36+ 种原厂 CAD 转换 `.glb` 模型）
                </p>
                <p style={{ margin: '0 0 12px' }}>
                  当前已就绪 `app://` 离线渲染底座、Meshopt 解码管线及语义锚点校验器，可先进入三维工作台预览样例断路器 `sample-breaker-qf1.glb` 的聚焦拾取与键盘端子遍历交互。
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => openScene('PEDIA-PREVIEW', '元器件 3D 视口预览', 'FULL_CABINET_WIRING')}
                >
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
            离线特权域：<code className="tabular">{typeof window !== 'undefined' ? window.location.origin : 'n/a'}</code>
          </span>
          <span className="topbar-divider" />
          <span>
            跨域隔离：<code className="tabular">{coi ? 'COI=true' : 'COI=false'}</code>
          </span>
          <span className="topbar-divider" />
          <span>
            共享过程映像：<code className="tabular">{hasSab ? `SAB ${UPI_BYTE_LENGTH}B` : 'unavailable'}</code>
          </span>
        </div>
        <span className="tabular">运行模式：{runtimeMode}</span>
      </footer>
    </div>
  )
}
