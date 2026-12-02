import { resolveDriverIoProfile, type HmiProjectData, type PlcProject } from '@plc-sim/core'
import { createDefaultHmiProjectForScene, HmiStudioCanvas } from '@plc-sim/hmi-studio'
import type { AutomationRuntimeStatus } from '@plc-sim/sim-worker'
import { IconClose } from '../Icons'

export interface HmiWorkbenchModalProps {
  readonly open: boolean
  readonly activeProject: PlcProject
  readonly automation: AutomationRuntimeStatus | null
  readonly onClose: () => void
  readonly onChangeHmiProject: (next: HmiProjectData) => void
  readonly onWriteRegister: (regIndex: number, value: number) => void
}

export function HmiWorkbenchModal(props: HmiWorkbenchModalProps) {
  const { open, activeProject, automation } = props
  if (!open) return null

  const project: HmiProjectData =
    activeProject.hmiProject ?? createDefaultHmiProjectForScene(activeProject.sceneId)
  const brand =
    activeProject.driver === 'BUILTIN_IEC'
      ? (automation?.brand ?? 'SIEMENS')
      : resolveDriverIoProfile(activeProject.driver).brand
  const activeAlarmMessage =
    automation?.sceneSnapshot.safety.activeAlarms[0]?.message ?? null

  return (
    <div className="wb-modal-backdrop" role="dialog" aria-modal="true" aria-label="内置 800x480 工业触摸屏组态器">
      <div className="wb-modal-shell wb-modal-hmi">
        <header className="wb-modal-header">
          <div className="tb-group">
            <span className="row-code mono">{activeProject.sceneId}</span>
            <h2 className="wb-modal-title">内置虚拟工业触摸屏（800×480 · 15 控件双向组态）</h2>
          </div>
          <button type="button" className="btn btn-sm" onClick={props.onClose} aria-label="关闭触摸屏">
            <IconClose />
            关闭
          </button>
        </header>

        <div className="wb-modal-body" style={{ padding: '10px 12px', overflow: 'hidden' }}>
          <HmiStudioCanvas
            project={project}
            brand={brand}
            registers={automation?.hmiRegisters ?? []}
            activeAlarmMessage={activeAlarmMessage}
            initialMode="runtime"
            onChangeProject={props.onChangeHmiProject}
            onWriteRegister={props.onWriteRegister}
            onResetToPreset={() =>
              props.onChangeHmiProject(createDefaultHmiProjectForScene(activeProject.sceneId))
            }
          />
        </div>
      </div>
    </div>
  )
}
