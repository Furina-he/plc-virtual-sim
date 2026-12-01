/// <reference types="vite/client" />
import type { DesktopBridgeApi } from '../electron/preload'

declare global {
  interface Window {
    plcDesktop?: DesktopBridgeApi
  }
}

export {}
