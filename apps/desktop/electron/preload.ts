import { contextBridge, ipcRenderer } from 'electron'
import type { PlcAutoProbeReport, PlcDriverKind, PlcProject, WiringMode } from '@plc-sim/core'

export interface RecorderAppendResult {
  ok: boolean
  code?: 'disk_space_exhausted' | 'session_not_found'
  bytesWritten: number
}

export interface RecorderFinalizeIpcResult {
  saved: boolean
  canceled?: boolean
  filePath?: string
  durationMs?: number
  bytesWritten?: number
  clusterCount?: number
  cueCount?: number
  ebmlPatched?: boolean
  stoppedReason?: 'completed' | 'disk_space_exhausted'
  preservedCachePath?: string
  error?: string
}

export interface ProjectSaveIpcResult {
  saved: boolean
  canceled?: boolean
  filePath?: string
  project?: PlcProject
  error?: string
}

export interface ProjectOpenIpcResult {
  opened: boolean
  canceled?: boolean
  filePath?: string
  project?: PlcProject
  error?: string
}

export interface AutosaveDraftIpcPayload {
  sceneId: string
  title: string
  wiringMode: WiringMode
  entryMode: 'guided' | 'autonomous' | 'demo' | 'troubleshoot'
  plcProgramMode?: 'demo' | 'guided' | 'autonomous'
  wireCount: number
  targetWireCount?: number
  completedSteps: number
  totalSteps: number
  updatedAtIso: string
  filePath?: string | null
  hasSavedLadderProgram?: boolean
  hasCustomParameters?: boolean
  projectSnapshot: PlcProject
}

export type AutosaveDraftSummaryIpc = Omit<AutosaveDraftIpcPayload, 'projectSnapshot'> & {
  modeKey: string
}

export interface AutosaveLoadIpcResult {
  draft: (AutosaveDraftIpcPayload & { schemaVersion: number }) | null
  corrupted?: boolean
  reason?: string
}

export interface SidecarLogEntryIpc {
  timestampIso: string
  stream: 'stdout' | 'stderr'
  line: string
}

export interface SidecarUnexpectedExitIpcEvent {
  arch: 'x64' | 'mx86'
  port: number | null
  code: number | null
  signal: string | null
  timestampIso: string
  recentLogs: SidecarLogEntryIpc[]
}

export interface SidecarStartIpcResult {
  ok: boolean
  endpoint?: {
    port: number
    sessionTokenHex: string
    arch: 'x64' | 'mx86' | 'mock'
  }
  code?: string
  message?: string
}

export interface BlockedNetworkRequestIpcEntry {
  timestampIso: string
  url: string
  resourceType: string
  reason: string
}

export interface Port102ListenerIpcInfo {
  localAddress: string
  localPort: number
  pid: number
  processName?: string | null
  kind: 'none' | 'nettoplcsim' | 's7dos' | 'other' | 'unknown'
  serviceHint?: string | null
}

export interface SidecarEnvProbeIpcReport {
  arch: string
  processArchitecture: string
  osDescription: string
  dotnetVersion: string
  isElevated: boolean
  isMockEnv: boolean
  plcSimAdvancedApiFound: boolean
  plcSimAdvancedApiPath?: string | null
  mxComponentV5X64Registered: boolean
  mxComponentV4X86Registered: boolean
  localhostPort102Listening?: boolean | null
  port102OwnerKind?: 'none' | 'nettoplcsim' | 's7dos' | 'other' | 'unknown' | null
  port102OwnerProcessName?: string | null
  port102OwnerPid?: number | null
  port102ServiceHint?: string | null
  port102Listeners?: Port102ListenerIpcInfo[] | null
  netToPlcSimRunning?: boolean | null
  plcSimProcessRunning?: boolean | null
  localIpv4Addresses?: string[] | null
  timestampIso: string
}

export interface SidecarEnvProbeIpcResult {
  ok: boolean
  code?: string
  message?: string
  report?: SidecarEnvProbeIpcReport
}

export interface SidecarPlcProbeIpcResult {
  ok: boolean
  code?: string
  message?: string
  report?: PlcAutoProbeReport
}

export interface DesktopBridgeApi {
  getRuntimeInfo(): Promise<{
    mode: 'mock' | 'standard'
    isolatedPreview?: boolean
    origin: string
    appVersion?: string
    electronVersion?: string
    platform?: string
    arch?: string
    isPackaged?: boolean
    sidecarBinaries?: { x64: boolean; mx86: boolean }
    sidecarState: { running: boolean; port: number | null; arch: 'x64' | 'mx86' | 'mock' }
    offlineGuardActive?: boolean
    disableOnboarding?: boolean
    blockedNetworkCount?: number
    blockedNetworkLogs?: BlockedNetworkRequestIpcEntry[]
  }>
  setTitleBarTheme(theme: 'light' | 'dark'): Promise<{ ok: boolean }>
  sidecar: {
    start(driver: PlcDriverKind, preferMx86?: boolean): Promise<SidecarStartIpcResult>
    stop(): Promise<{
      ok: boolean
      status: { running: boolean; port: number | null; arch: 'x64' | 'mx86' | 'mock' }
    }>
    status(): Promise<{ running: boolean; port: number | null; arch: 'x64' | 'mx86' | 'mock' }>
    getLogs?(): Promise<{ logs: SidecarLogEntryIpc[]; droppedLines: number }>
    probeEnv?(arch?: 'x64' | 'mx86'): Promise<SidecarEnvProbeIpcResult>
    probePlc?(host: string): Promise<SidecarPlcProbeIpcResult>
    onUnexpectedExit?(listener: (event: SidecarUnexpectedExitIpcEvent) => void): () => void
  }
  recorder: {
    start(projectName: string): Promise<{ sessionId: string }>
    appendChunk(sessionId: string, chunk: Uint8Array): Promise<RecorderAppendResult>
    pickSavePath(projectName: string): Promise<{ canceled: boolean; filePath?: string }>
    finalizeAndSave(
      sessionId: string,
      durationMs: number,
      stoppedReason?: 'completed' | 'disk_space_exhausted',
      targetFilePath?: string,
    ): Promise<RecorderFinalizeIpcResult>
    discard(sessionId: string): Promise<{ ok: boolean }>
  }
  project: {
    save(project: PlcProject, filePath?: string): Promise<ProjectSaveIpcResult>
    open(): Promise<ProjectOpenIpcResult>
  }
  autosave?: {
    save(draft: AutosaveDraftIpcPayload): Promise<{ ok: boolean; preserved?: boolean; error?: string }>
    load(): Promise<AutosaveLoadIpcResult>
    clear(): Promise<{ ok: boolean; cleared: boolean }>
    list?(): Promise<{ drafts: AutosaveDraftSummaryIpc[] }>
    loadSlot?(sceneId: string, modeKey: string): Promise<AutosaveLoadIpcResult>
    clearSlot?(sceneId: string, modeKey: string): Promise<{ ok: boolean; cleared: boolean }>
  }
  schematic: {
    openPopout(sceneId: string, theme: 'light' | 'dark'): Promise<{ ok: boolean }>
    closePopout(): Promise<{ ok: boolean }>
    syncState(state: unknown): Promise<{ ok: boolean }>
    sendAction(action: unknown): Promise<{ ok: boolean }>
    onState(listener: (state: unknown) => void): () => void
    onAction(listener: (action: unknown) => void): () => void
    onClosed(listener: () => void): () => void
  }
  ladder: {
    openPopout(sceneId: string, theme: 'light' | 'dark'): Promise<{ ok: boolean }>
    closePopout(): Promise<{ ok: boolean }>
    syncState(state: unknown): Promise<{ ok: boolean }>
    sendAction(action: unknown): Promise<{ ok: boolean }>
    onState(listener: (state: unknown) => void): () => void
    onAction(listener: (action: unknown) => void): () => void
    onClosed(listener: () => void): () => void
  }
}

const bridge: DesktopBridgeApi = {
  getRuntimeInfo: () => ipcRenderer.invoke('sim:getRuntimeInfo'),
  setTitleBarTheme: (theme) => ipcRenderer.invoke('window:setTitleBarTheme', theme),
  sidecar: {
    start: (driver, preferMx86) => ipcRenderer.invoke('sidecar:start', { driver, preferMx86 }),
    stop: () => ipcRenderer.invoke('sidecar:stop'),
    status: () => ipcRenderer.invoke('sidecar:status'),
    getLogs: () => ipcRenderer.invoke('sidecar:logs'),
    probeEnv: (arch) => ipcRenderer.invoke('sidecar:probeEnv', { arch }),
    probePlc: (host) => ipcRenderer.invoke('sidecar:probePlc', { host }),
    onUnexpectedExit: (listener) => {
      const handler = (_evt: Electron.IpcRendererEvent, payload: SidecarUnexpectedExitIpcEvent) =>
        listener(payload)
      ipcRenderer.on('sidecar:unexpectedExit', handler)
      return () => ipcRenderer.removeListener('sidecar:unexpectedExit', handler)
    },
  },
  recorder: {
    start: (projectName) => ipcRenderer.invoke('recorder:start', { projectName }),
    appendChunk: (sessionId, chunk) =>
      ipcRenderer.invoke('recorder:appendChunk', { sessionId, chunk }),
    pickSavePath: (projectName) => ipcRenderer.invoke('recorder:pickSavePath', { projectName }),
    finalizeAndSave: (sessionId, durationMs, stoppedReason, targetFilePath) =>
      ipcRenderer.invoke('recorder:finalizeAndSave', {
        sessionId,
        durationMs,
        stoppedReason,
        targetFilePath,
      }),
    discard: (sessionId) => ipcRenderer.invoke('recorder:discard', sessionId),
  },
  project: {
    save: (project, filePath) => ipcRenderer.invoke('project:save', { project, filePath }),
    open: () => ipcRenderer.invoke('project:open'),
  },
  autosave: {
    save: (draft) => ipcRenderer.invoke('autosave:save', draft),
    load: () => ipcRenderer.invoke('autosave:load'),
    clear: () => ipcRenderer.invoke('autosave:clear'),
    list: () => ipcRenderer.invoke('autosave:list'),
    loadSlot: (sceneId, modeKey) => ipcRenderer.invoke('autosave:loadSlot', { sceneId, modeKey }),
    clearSlot: (sceneId, modeKey) => ipcRenderer.invoke('autosave:clearSlot', { sceneId, modeKey }),
  },
  schematic: {
    openPopout: (sceneId, theme) => ipcRenderer.invoke('schematic:openPopout', { sceneId, theme }),
    closePopout: () => ipcRenderer.invoke('schematic:closePopout'),
    syncState: (state) => ipcRenderer.invoke('schematic:syncState', state),
    sendAction: (action) => ipcRenderer.invoke('schematic:sendAction', action),
    onState: (listener) => {
      const handler = (_evt: Electron.IpcRendererEvent, payload: unknown) => listener(payload)
      ipcRenderer.on('schematic:state', handler)
      return () => ipcRenderer.removeListener('schematic:state', handler)
    },
    onAction: (listener) => {
      const handler = (_evt: Electron.IpcRendererEvent, payload: unknown) => listener(payload)
      ipcRenderer.on('schematic:action', handler)
      return () => ipcRenderer.removeListener('schematic:action', handler)
    },
    onClosed: (listener) => {
      const handler = () => listener()
      ipcRenderer.on('schematic:closed', handler)
      return () => ipcRenderer.removeListener('schematic:closed', handler)
    },
  },
  ladder: {
    openPopout: (sceneId, theme) => ipcRenderer.invoke('ladder:openPopout', { sceneId, theme }),
    closePopout: () => ipcRenderer.invoke('ladder:closePopout'),
    syncState: (state) => ipcRenderer.invoke('ladder:syncState', state),
    sendAction: (action) => ipcRenderer.invoke('ladder:sendAction', action),
    onState: (listener) => {
      const handler = (_evt: Electron.IpcRendererEvent, payload: unknown) => listener(payload)
      ipcRenderer.on('ladder:state', handler)
      return () => ipcRenderer.removeListener('ladder:state', handler)
    },
    onAction: (listener) => {
      const handler = (_evt: Electron.IpcRendererEvent, payload: unknown) => listener(payload)
      ipcRenderer.on('ladder:action', handler)
      return () => ipcRenderer.removeListener('ladder:action', handler)
    },
    onClosed: (listener) => {
      const handler = () => listener()
      ipcRenderer.on('ladder:closed', handler)
      return () => ipcRenderer.removeListener('ladder:closed', handler)
    },
  },
}

contextBridge.exposeInMainWorld('plcDesktop', bridge)
