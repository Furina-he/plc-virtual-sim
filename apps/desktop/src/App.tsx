import { useEffect, useState } from 'react'
import { MotionConfig } from 'motion/react'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { HotkeysProvider, INITIAL_HOTKEY_SCOPES } from '@/lib/hotkeys'
import { dismissAllNotifications, notify } from '@/lib/notify'
import {
  clearLadderSessionDraftsForScope,
  mergeActiveLadderDraftsIntoProject,
} from '@/store/ladder-history'
import { DevicePediaView } from './components/DevicePediaView'
import { LauncherHall } from './components/LauncherHall'
import { LadderPopoutView } from './components/workbench/ladder/LadderPopoutView'
import { SchematicPopoutView } from './components/workbench/SchematicPopoutView'
import { WorkbenchShell } from './components/WorkbenchShell'
import { serializeBenchMetersToProject, useWorkbenchStore } from './store/workbench-store'

export function App() {
  const [runtimeMode, setRuntimeMode] = useState<string>('loading')
  const surface = useWorkbenchStore((s) => s.surface)
  const theme = useWorkbenchStore((s) => s.theme)
  const drawerOpen = useWorkbenchStore((s) => s.drawerOpen)
  const rightDockWidthPx = useWorkbenchStore((s) => s.rightDockWidthPx)
  const activeTool = useWorkbenchStore((s) => s.activeTool)
  const selectedWireId = useWorkbenchStore((s) => s.selectedWireId)
  const bottomDockOpen = useWorkbenchStore((s) => s.bottomDockOpen)
  const activeProject = useWorkbenchStore((s) => s.activeProject)
  const activeFilePath = useWorkbenchStore((s) => s.activeFilePath)
  const loadProject = useWorkbenchStore((s) => s.loadProject)
  const markSaved = useWorkbenchStore((s) => s.markSaved)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.documentElement.removeAttribute('data-font-scale')
    document.documentElement.dataset.desktopShell = window.plcDesktop ? 'electron' : 'browser'
    void window.plcDesktop?.setTitleBarTheme?.(theme)
    try {
      window.localStorage.setItem('plc-sim-theme', theme)
    } catch {
      // Ignore storage errors under strict sandbox policies
    }
  }, [theme])

  // Dismiss stale notifications whenever switching surface or scene (DESIGN.md Principle 1)
  useEffect(() => {
    dismissAllNotifications()
  }, [surface, activeProject.sceneId, activeProject.projectId])

  useEffect(() => {
    if (!window.plcDesktop) {
      setRuntimeMode('browser-preview')
      return
    }
    void useWorkbenchStore.getState().hydrateAutosaveDraft()
    window.plcDesktop
      .getRuntimeInfo()
      .then((info) => {
        setRuntimeMode(info.mode)
        useWorkbenchStore
          .getState()
          .setMachineDisableOnboarding(Boolean(info.disableOnboarding))
      })
      .catch(() => setRuntimeMode('browser-preview'))
  }, [])

  const handleOpenProjectFile = async (): Promise<void> => {
    const api = window.plcDesktop?.project
    if (!api) {
      notify('打开本地工程文件需在桌面端运行。', {
        id: 'desktop-bridge-unavailable',
        severity: 'error',
      })
      return
    }
    const res = await api.open()
    if (res.opened && res.project) {
      loadProject(res.project, res.filePath ?? null)
    } else if (res.error) {
      notify(`无法打开工程文件：${res.error}`, {
        id: 'project-open-failed',
        severity: 'error',
      })
    }
  }

  const handleSaveProjectFile = async (): Promise<void> => {
    const api = window.plcDesktop?.project
    if (!api) {
      notify('保存本地工程文件需在桌面端运行。', {
        id: 'desktop-bridge-unavailable',
        severity: 'error',
      })
      return
    }
    const st = useWorkbenchStore.getState()
    const draftScope = `${st.activeProject.projectId}:${st.projectSessionNonce}`
    const merged = mergeActiveLadderDraftsIntoProject(st.activeProject, draftScope)
    const projectToSave = {
      ...merged.project,
      entryMode: st.electricalEntryMode,
      benchMeters: serializeBenchMetersToProject(st.benchMeters, st.meterRange),
    }
    const res = await api.save(projectToSave, st.activeFilePath ?? undefined)
    if (res.saved && res.filePath && res.project) {
      if (merged.mergedCount > 0) {
        clearLadderSessionDraftsForScope(draftScope)
        st.setLadderDirty(false)
      }
      markSaved(res.filePath, res.project)
      notify(`工程已保存至 ${res.filePath}`, {
        id: 'project-saved',
        severity: 'info',
      })
    } else if (res.error) {
      notify(`保存工程失败：${res.error}`, {
        id: 'project-save-failed',
        severity: 'error',
      })
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <HotkeysProvider initiallyActiveScopes={[...INITIAL_HOTKEY_SCOPES]}>
        <TooltipProvider delayDuration={250}>
          <Toaster
            theme={theme}
            position="bottom-right"
            rightOffsetPx={surface === 'workbench' && drawerOpen ? rightDockWidthPx + 14 : 14}
            bottomOffsetPx={
              surface === 'workbench' &&
              !bottomDockOpen &&
              activeTool === 'wire' &&
              !selectedWireId &&
              !(
                activeProject.sceneId.startsWith('A-') &&
                activeProject.wiringMode === 'SOFT_IO_MAPPING'
              )
                ? 136
                : 74
            }
          />
          {surface === 'schematic-popout' ? (
            <SchematicPopoutView />
          ) : surface === 'ladder-popout' ? (
            <LadderPopoutView />
          ) : surface === 'launcher' ? (
            <LauncherHall runtimeMode={runtimeMode} onOpenProjectFile={handleOpenProjectFile} />
          ) : surface === 'pedia' ? (
            <DevicePediaView />
          ) : (
            <WorkbenchShell
              onOpenProjectFile={handleOpenProjectFile}
              onSaveProjectFile={handleSaveProjectFile}
            />
          )}
        </TooltipProvider>
      </HotkeysProvider>
    </MotionConfig>
  )
}
