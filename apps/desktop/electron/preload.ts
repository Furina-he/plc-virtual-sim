import { contextBridge, ipcRenderer } from 'electron'

export interface DesktopBridgeApi {
  getRuntimeInfo(): Promise<{
    mode: 'mock' | 'standard'
    origin: string
    sidecarState: { running: boolean; port: number | null; arch: 'x64' | 'mx86' | 'mock' }
  }>
}

const bridge: DesktopBridgeApi = {
  getRuntimeInfo: () => ipcRenderer.invoke('sim:getRuntimeInfo'),
}

contextBridge.exposeInMainWorld('plcDesktop', bridge)
