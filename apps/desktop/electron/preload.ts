import { contextBridge, ipcRenderer } from 'electron'
import type { PlcProject } from '@plc-sim/core'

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

export interface DesktopBridgeApi {
  getRuntimeInfo(): Promise<{
    mode: 'mock' | 'standard'
    origin: string
    sidecarState: { running: boolean; port: number | null; arch: 'x64' | 'mx86' | 'mock' }
  }>
  setTitleBarTheme(theme: 'light' | 'dark'): Promise<{ ok: boolean }>
  recorder: {
    start(projectName: string): Promise<{ sessionId: string }>
    appendChunk(sessionId: string, chunk: Uint8Array): Promise<RecorderAppendResult>
    finalizeAndSave(
      sessionId: string,
      durationMs: number,
      stoppedReason?: 'completed' | 'disk_space_exhausted',
    ): Promise<RecorderFinalizeIpcResult>
    discard(sessionId: string): Promise<{ ok: boolean }>
  }
  project: {
    save(project: PlcProject, filePath?: string): Promise<ProjectSaveIpcResult>
    open(): Promise<ProjectOpenIpcResult>
  }
}

const bridge: DesktopBridgeApi = {
  getRuntimeInfo: () => ipcRenderer.invoke('sim:getRuntimeInfo'),
  setTitleBarTheme: (theme) => ipcRenderer.invoke('window:setTitleBarTheme', theme),
  recorder: {
    start: (projectName) => ipcRenderer.invoke('recorder:start', { projectName }),
    appendChunk: (sessionId, chunk) =>
      ipcRenderer.invoke('recorder:appendChunk', { sessionId, chunk }),
    finalizeAndSave: (sessionId, durationMs, stoppedReason) =>
      ipcRenderer.invoke('recorder:finalizeAndSave', { sessionId, durationMs, stoppedReason }),
    discard: (sessionId) => ipcRenderer.invoke('recorder:discard', sessionId),
  },
  project: {
    save: (project, filePath) => ipcRenderer.invoke('project:save', { project, filePath }),
    open: () => ipcRenderer.invoke('project:open'),
  },
}

contextBridge.exposeInMainWorld('plcDesktop', bridge)
