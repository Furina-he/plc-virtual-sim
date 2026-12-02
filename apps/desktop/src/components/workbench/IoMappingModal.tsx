import { useMemo, useState } from 'react'
import {
  deriveCabinetIoMappings,
  detectIoMappingConflicts,
  exportIoMappingsToCsv,
  exportIoMappingsToMarkdown,
  generateDefaultIoTemplate,
  parsePlcAddress,
  resolveDriverIoProfile,
  type IoMappingEntry,
  type PlcBrand,
  type PlcProject,
  type PlcTargetProfile,
  type WiringMode,
} from '@plc-sim/core'
import type { AutomationRuntimeStatus } from '@plc-sim/sim-worker'
import { buildPlcOfflineTemplatePackage } from '@plc-sim/training-packs'
import { IconClose } from '../Icons'

export interface IoMappingModalProps {
  readonly open: boolean
  readonly activeProject: PlcProject
  readonly automation: AutomationRuntimeStatus | null
  readonly onClose: () => void
  readonly onChangeWiringMode: (mode: WiringMode) => void
  readonly onUpdateMappings: (entries: readonly IoMappingEntry[]) => void
  readonly onApplyTemplate: (
    brand: PlcBrand,
    targetProfile: PlcTargetProfile,
    mitsuArea?: 'M' | 'X_EXT',
  ) => void
  readonly onSetForceDigital: (portId: string, enabled: boolean, value: boolean) => void
  readonly onSetForceAnalog: (portId: string, enabled: boolean, rawValue: number) => void
  readonly onNotice: (msg: string, severity?: 'ok' | 'partial' | 'error') => void
}

function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function IoMappingModal(props: IoMappingModalProps) {
  const { open, activeProject, automation } = props
  const driverProfile = resolveDriverIoProfile(activeProject.driver)
  const [brandOverride, setBrandOverride] = useState<PlcBrand | null>(null)
  const [profileOverride, setProfileOverride] = useState<PlcTargetProfile | null>(null)

  const brand: PlcBrand =
    activeProject.driver === 'BUILTIN_IEC'
      ? (brandOverride ?? automation?.brand ?? 'SIEMENS')
      : driverProfile.brand
  const targetProfile: PlcTargetProfile =
    activeProject.driver === 'BUILTIN_IEC'
      ? (profileOverride ?? automation?.targetProfile ?? 'SIMULATOR')
      : driverProfile.targetProfile

  const isReadOnlyCabinet = activeProject.wiringMode === 'FULL_CABINET_WIRING'

  // Single source of truth for FULL_CABINET_WIRING: derive read-only rows strictly from 3D wires
  const derivedCabinetRows = useMemo(
    () =>
      deriveCabinetIoMappings({
        wires: activeProject.wires,
        components: activeProject.components,
        brand,
      }),
    [activeProject.wires, activeProject.components, brand],
  )

  const ports = automation?.ports ?? []
  const mappingByPort = useMemo(
    () => new Map((automation?.ioMappings ?? activeProject.ioMappings).map((m) => [m.portId, m.plcAddress])),
    [automation?.ioMappings, activeProject.ioMappings],
  )

  const conflicts = useMemo(() => {
    if (isReadOnlyCabinet) return []
    const items = ports.map((p) => ({
      portId: p.portId,
      kind: p.direction,
      plcAddress: mappingByPort.get(p.portId) ?? '',
    }))
    return detectIoMappingConflicts(items, brand)
  }, [isReadOnlyCabinet, ports, mappingByPort, brand])

  const conflictPortIds = useMemo(() => {
    const s = new Set<string>()
    for (const c of conflicts) {
      for (const pid of c.portIds) s.add(pid)
    }
    return s
  }, [conflicts])

  if (!open) return null

  const handleEditAddress = (portId: string, nextAddress: string): void => {
    if (isReadOnlyCabinet) return
    const nextList: IoMappingEntry[] = ports.map((p) => ({
      portId: p.portId,
      plcAddress: p.portId === portId ? nextAddress : (mappingByPort.get(p.portId) ?? ''),
    }))
    props.onUpdateMappings(nextList)
  }

  const handleExport = (format: 'csv' | 'md'): void => {
    const rows = isReadOnlyCabinet
      ? derivedCabinetRows.map((r) => ({
          portId: r.portId,
          label: r.label,
          direction: r.direction,
          plcAddress: r.plcAddress,
          comment: `3D 导线 ${r.wireId}`,
        }))
      : ports.map((p) => ({
          portId: p.portId,
          label: p.label,
          direction: p.direction,
          plcAddress: mappingByPort.get(p.portId) ?? '',
          upiChannel: p.upiChannel,
        }))

    if (format === 'csv') {
      downloadText(`${activeProject.sceneId.toLowerCase()}-io-map.csv`, exportIoMappingsToCsv(rows), 'text/csv;charset=utf-8')
      props.onNotice('已导出 CSV 格式 I/O 分配表。', 'ok')
    } else {
      downloadText(
        `${activeProject.sceneId.toLowerCase()}-io-map.md`,
        exportIoMappingsToMarkdown(rows, {
          sceneId: activeProject.sceneId,
          title: activeProject.name,
          brand,
        }),
        'text/markdown;charset=utf-8',
      )
      props.onNotice('已导出 Markdown 格式 I/O 分配表。', 'ok')
    }
  }

  const handleExportTemplatePackage = (targetBrand: PlcBrand): void => {
    if (!automation || ports.length === 0) {
      props.onNotice('当前场景无自动化 I/O 端口可导出。', 'partial')
      return
    }
    const pkg = buildPlcOfflineTemplatePackage({
      sceneId: automation.sceneId,
      title: activeProject.name,
      brand: targetBrand,
      targetProfile,
      ports,
      hmiBindings: automation.hmiBindings,
      demoStSource: automation.builtinPlcSource,
    })
    downloadText(pkg.tagTableCsvFile.filename, pkg.tagTableCsvFile.content, pkg.tagTableCsvFile.mime)
    downloadText(pkg.programFile.filename, pkg.programFile.content, pkg.programFile.mime)
    downloadText(pkg.setupChecklistFile.filename, pkg.setupChecklistFile.content, pkg.setupChecklistFile.mime)
    props.onNotice(
      `已导出 ${targetBrand === 'SIEMENS' ? '西门子 TIA Portal' : '三菱 GX Works2/3'} 离线工程模板包（${pkg.rows.length} 项校验通过）。`,
      'ok',
    )
  }

  return (
    <div className="wb-modal-backdrop" role="dialog" aria-modal="true" aria-label="跨品牌自由 I/O 映射工作台">
      <div className="wb-modal-shell wb-modal-io">
        <header className="wb-modal-header">
          <div className="tb-group">
            <span className="row-code mono">{activeProject.sceneId}</span>
            <h2 className="wb-modal-title">跨品牌自由 I/O 映射与在线 Force 工作台</h2>
          </div>
          <button type="button" className="btn btn-sm" onClick={props.onClose} aria-label="关闭窗口">
            <IconClose />
            关闭
          </button>
        </header>

        <div className="wb-modal-toolbar">
          <div className="tb-group" style={{ flexWrap: 'wrap' }}>
            <div className="segmented-row" role="group" aria-label="接线事实源模式">
              <button
                type="button"
                className="seg-btn"
                aria-pressed={activeProject.wiringMode === 'SOFT_IO_MAPPING'}
                onClick={() => props.onChangeWiringMode('SOFT_IO_MAPPING')}
              >
                SOFT_IO_MAPPING (自由编辑)
              </button>
              <button
                type="button"
                className="seg-btn"
                aria-pressed={activeProject.wiringMode === 'FULL_CABINET_WIRING'}
                onClick={() => props.onChangeWiringMode('FULL_CABINET_WIRING')}
              >
                FULL_CABINET_WIRING (3D 导线派生只读)
              </button>
            </div>

            {activeProject.driver === 'BUILTIN_IEC' && (
              <div className="segmented-row" role="group" aria-label="地址语法品牌">
                <button
                  type="button"
                  className="seg-btn"
                  aria-pressed={brand === 'SIEMENS'}
                  onClick={() => {
                    setBrandOverride('SIEMENS')
                    props.onApplyTemplate('SIEMENS', targetProfile)
                  }}
                >
                  西门子 S7
                </button>
                <button
                  type="button"
                  className="seg-btn"
                  aria-pressed={brand === 'MITSUBISHI'}
                  onClick={() => {
                    setBrandOverride('MITSUBISHI')
                    props.onApplyTemplate('MITSUBISHI', targetProfile)
                  }}
                >
                  三菱 FX 八进制
                </button>
              </div>
            )}
          </div>

          <div className="tb-group" style={{ flexWrap: 'wrap' }}>
            {!isReadOnlyCabinet && (
              <>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setProfileOverride('SIMULATOR')
                    props.onApplyTemplate(brand, 'SIMULATOR')
                  }}
                >
                  仿真器模板 ({brand === 'SIEMENS' ? 'I0.0+/IW64+' : 'X000+/D100+'})
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    setProfileOverride('PHYSICAL_PLC')
                    props.onApplyTemplate(brand, 'PHYSICAL_PLC', 'M')
                  }}
                >
                  真机免覆盖模板 ({brand === 'SIEMENS' ? 'I10.0+/IW96+' : 'M100+'})
                </button>
                {brand === 'MITSUBISHI' && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setProfileOverride('PHYSICAL_PLC')
                      props.onApplyTemplate('MITSUBISHI', 'PHYSICAL_PLC', 'X_EXT')
                    }}
                  >
                    真机 X100+ 八进制
                  </button>
                )}
              </>
            )}
            <button type="button" className="btn btn-sm" onClick={() => handleExport('csv')}>
              导出 CSV
            </button>
            <button type="button" className="btn btn-sm" onClick={() => handleExport('md')}>
              导出 Markdown
            </button>
            {automation && (
              <>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleExportTemplatePackage('SIEMENS')}
                >
                  导出 TIA 模板包
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleExportTemplatePackage('MITSUBISHI')}
                >
                  导出 GX Works2 模板包
                </button>
              </>
            )}
          </div>
        </div>

        {isReadOnlyCabinet && (
          <div className="plc-template-alert" style={{ margin: '0 12px' }} data-testid="io-readonly-banner">
            当前处于 <strong>FULL_CABINET_WIRING（全配电装调）</strong> 单一事实源模式：2D I/O 表已锁定为只读派生视图，实时跟随三维控制柜中接入虚拟 PLC 端子的实体导线网表刷新，禁止双源并写。
          </div>
        )}

        {conflicts.length > 0 && !isReadOnlyCabinet && (
          <div className="plc-template-alert" style={{ margin: '0 12px' }} data-testid="io-conflict-banner">
            检测到 {conflicts.length} 处重复地址绑定冲突：
            {conflicts.map((c) => `${c.plcAddress} (${c.portIds.join(' / ')})`).join('；')}
          </div>
        )}

        <div className="wb-modal-body">
          {isReadOnlyCabinet ? (
            <table className="io-table">
              <thead>
                <tr>
                  <th>3D 导线 ID</th>
                  <th>现场元件端子</th>
                  <th>方向</th>
                  <th>PLC 派生地址 (只读)</th>
                  <th>PLC 模块端子</th>
                </tr>
              </thead>
              <tbody>
                {derivedCabinetRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '18px' }}>
                      当前三维配电柜尚未检测到连接至虚拟 PLC 模块端子的实体导线（向 PLC 端子接线后将在此自动派生刷新）。
                    </td>
                  </tr>
                ) : (
                  derivedCabinetRows.map((row) => (
                    <tr key={row.wireId}>
                      <td className="mono">{row.wireId}</td>
                      <td>{row.label}</td>
                      <td className="mono">{row.direction}</td>
                      <td>
                        <input
                          type="text"
                          readOnly
                          className="wb-text-input mono io-addr-readonly"
                          value={row.plcAddress}
                          aria-label={`只读派生地址 ${row.portId}`}
                        />
                      </td>
                      <td className="mono">
                        {row.plcComponentId}:{row.plcTerminalId}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="io-table">
              <thead>
                <tr>
                  <th>端口 ID</th>
                  <th>工艺信号名称</th>
                  <th>方向</th>
                  <th>PLC 地址 ({brand === 'SIEMENS' ? '西门子' : '三菱八进制'})</th>
                  <th>实时状态</th>
                  <th>在线 Force 覆盖</th>
                </tr>
              </thead>
              <tbody>
                {ports.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '18px' }}>
                      请先在左侧/大厅加载自动化场景（A-01 ~ A-20）以配置自由 I/O 点位。
                    </td>
                  </tr>
                ) : (
                  ports.map((port) => {
                    const rawAddr = mappingByPort.get(port.portId) ?? ''
                    const parsed = parsePlcAddress(brand, rawAddr, { targetProfile })
                    const hasConflict = conflictPortIds.has(port.portId)
                    const isDigital = port.direction === 'DI' || port.direction === 'DO'
                    const liveDigital =
                      port.direction === 'DI'
                        ? Boolean(automation?.diPortValues[port.portId])
                        : Boolean(automation?.doPortValues[port.portId])
                    const liveAnalog =
                      port.direction === 'AI'
                        ? (automation?.aiPortRaw[port.portId] ?? 0)
                        : (automation?.aoPortRaw[port.portId] ?? 0)
                    const forceDig =
                      port.direction === 'DI'
                        ? automation?.forceDiPorts[port.portId]
                        : automation?.forceDoPorts[port.portId]
                    const forceAna = automation?.forceAnalogPorts[port.portId]

                    return (
                      <tr key={port.portId} className={hasConflict ? 'io-row-conflict' : undefined}>
                        <td className="mono">{port.portId}</td>
                        <td>{port.label}</td>
                        <td className="mono">{port.direction}</td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                            <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                              <input
                                type="text"
                                readOnly={isReadOnlyCabinet}
                                aria-label={`${port.portId} PLC 地址`}
                                className={`wb-text-input mono ${
                                  !parsed.ok
                                    ? 'io-input-error'
                                    : hasConflict || parsed.address.warnings.length > 0
                                      ? 'io-input-warn'
                                      : ''
                                }`}
                                value={rawAddr}
                                onChange={(e) => handleEditAddress(port.portId, e.target.value)}
                              />
                              {!parsed.ok && parsed.suggestion && (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => handleEditAddress(port.portId, parsed.suggestion!)}
                                  title={`一键修正为合法地址 ${parsed.suggestion}`}
                                >
                                  改为 {parsed.suggestion}
                                </button>
                              )}
                            </div>
                            {!parsed.ok && (
                              <span className="io-msg-err">{parsed.message}</span>
                            )}
                            {parsed.ok &&
                              parsed.address.warnings.map((w) => (
                                <span key={w.code} className="io-msg-warn">
                                  {w.message}
                                </span>
                              ))}
                          </div>
                        </td>
                        <td className="mono tabular">
                          {isDigital ? (
                            <span className={liveDigital ? 'wb-badge-ok' : 'wb-status-chip'}>
                              {liveDigital ? '1 (ON)' : '0 (OFF)'}
                            </span>
                          ) : (
                            <span>{liveAnalog}</span>
                          )}
                        </td>
                        <td>
                          {isDigital ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '11px' }}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(forceDig?.enabled)}
                                  onChange={(e) =>
                                    props.onSetForceDigital(
                                      port.portId,
                                      e.target.checked,
                                      Boolean(forceDig?.value ?? liveDigital),
                                    )
                                  }
                                />
                                Force
                              </label>
                              <button
                                type="button"
                                className="btn btn-sm mono"
                                disabled={!forceDig?.enabled}
                                onClick={() =>
                                  props.onSetForceDigital(
                                    port.portId,
                                    true,
                                    !Boolean(forceDig?.value),
                                  )
                                }
                              >
                                置 {forceDig?.value ? '0' : '1'}
                              </button>
                            </div>
                          ) : (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <input
                                type="checkbox"
                                checked={Boolean(forceAna?.enabled)}
                                onChange={(e) =>
                                  props.onSetForceAnalog(
                                    port.portId,
                                    e.target.checked,
                                    forceAna?.rawValue ?? liveAnalog,
                                  )
                                }
                              />
                              <input
                                type="number"
                                className="wb-num-input mono"
                                style={{ width: '76px' }}
                                disabled={!forceAna?.enabled}
                                value={forceAna?.rawValue ?? liveAnalog}
                                onChange={(e) =>
                                  props.onSetForceAnalog(
                                    port.portId,
                                    true,
                                    Number(e.target.value) || 0,
                                  )
                                }
                              />
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          )}
        </div>

        <footer className="wb-modal-footer">
          <span className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            共 {isReadOnlyCabinet ? derivedCabinetRows.length : ports.length} 条点位 · 模板基准：
            {brand === 'SIEMENS' ? '西门子 S7' : '三菱 FX 八进制'} ({targetProfile === 'PHYSICAL_PLC' ? '实体真机免覆盖' : '仿真器'})
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              if (!isReadOnlyCabinet && ports.length > 0) {
                const tpl = generateDefaultIoTemplate(
                  brand,
                  targetProfile,
                  ports.map((p) => ({ portId: p.portId, kind: p.direction, upiChannel: p.upiChannel })),
                )
                props.onUpdateMappings(tpl.map((t) => ({ portId: t.portId, plcAddress: t.plcAddress })))
                props.onNotice('已重置为当前品牌与目标环境的默认 I/O 地址表。', 'ok')
              }
            }}
            disabled={isReadOnlyCabinet}
          >
            恢复默认分配
          </button>
        </footer>
      </div>
    </div>
  )
}
