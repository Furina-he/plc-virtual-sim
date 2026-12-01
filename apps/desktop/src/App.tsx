import { useEffect, useState } from 'react'
import { DevicePediaView } from './components/DevicePediaView'
import { LauncherHall } from './components/LauncherHall'
import { WorkbenchShell } from './components/WorkbenchShell'
import { useWorkbenchStore } from './store/workbench-store'

export function App() {
  const [runtimeMode, setRuntimeMode] = useState<string>('loading')
  const surface = useWorkbenchStore((s) => s.surface)
  const theme = useWorkbenchStore((s) => s.theme)
  const activeProject = useWorkbenchStore((s) => s.activeProject)
  const activeFilePath = useWorkbenchStore((s) => s.activeFilePath)
  const loadProject = useWorkbenchStore((s) => s.loadProject)
  const markSaved = useWorkbenchStore((s) => s.markSaved)
  const setNotice = useWorkbenchStore((s) => s.setNotice)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.dataset.desktopShell = window.plcDesktop ? 'electron' : 'browser'
    void window.plcDesktop?.setTitleBarTheme?.(theme)
    try {
      window.localStorage.setItem('plc-sim-theme', theme)
    } catch {
      // Ignore storage errors under strict sandbox policies
    }
  }, [theme])

  useEffect(() => {
    if (!window.plcDesktop) {
      setRuntimeMode('browser-preview')
      return
    }
    window.plcDesktop
      .getRuntimeInfo()
      .then((info) => setRuntimeMode(info.mode))
      .catch(() => setRuntimeMode('browser-preview'))
  }, [])

  const handleOpenProjectFile = async (): Promise<void> => {
    const api = window.plcDesktop?.project
    if (!api) {
      setNotice({
        severity: 'error',
        code: 'desktop_bridge_unavailable',
        message: '打开本地 .plcproj 文件需在 Electron 桌面端运行。',
      })
      return
    }
    const res = await api.open()
    if (res.opened && res.project) {
      loadProject(res.project, res.filePath ?? null)
    } else if (res.error) {
      setNotice({
        severity: 'error',
        code: 'project_open_failed',
        message: `无法打开工程文件：${res.error}`,
      })
    }
  }

  const handleSaveProjectFile = async (): Promise<void> => {
    const api = window.plcDesktop?.project
    if (!api) {
      setNotice({
        severity: 'error',
        code: 'desktop_bridge_unavailable',
        message: '保存本地 .plcproj 文件需在 Electron 桌面端运行。',
      })
      return
    }
    const res = await api.save(activeProject, activeFilePath ?? undefined)
    if (res.saved && res.filePath && res.project) {
      markSaved(res.filePath, res.project)
    } else if (res.error) {
      setNotice({
        severity: 'error',
        code: 'project_save_failed',
        message: `保存工程失败：${res.error}`,
      })
    }
  }

  if (surface === 'launcher') {
    return (
      <LauncherHall runtimeMode={runtimeMode} onOpenProjectFile={handleOpenProjectFile} />
    )
  }

  if (surface === 'pedia') {
    return <DevicePediaView />
  }

  return (
    <WorkbenchShell
      onOpenProjectFile={handleOpenProjectFile}
      onSaveProjectFile={handleSaveProjectFile}
    />
  )
}
