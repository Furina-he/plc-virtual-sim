import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, isAbsolute, normalize, relative, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, protocol, session } from 'electron'
import { parsePlcProbeTarget, type PlcProject } from '@plc-sim/core'
import {
  clearAutosaveDraft,
  clearScopedAutosaveDraft,
  listAutosaveDraftSummaries,
  loadAutosaveDraft,
  loadPlcProjectFile,
  loadScopedAutosaveDraft,
  saveAutosaveDraft,
  savePlcProjectFile,
  type AutosaveDraftRecord,
} from './project-storage'
import {
  cleanupVerifyCoiUserDataDir,
  resolveMockPreviewUserDataDir,
  resolveVerifyCoiUserDataDir,
} from './verify-coi-isolation'
import { BlockedNetworkLogBuffer, isOfflineAllowedRequestUrl } from './network-policy'
import {
  buildSuggestedRecordingFileName,
  createRecorderSession,
  type RecorderChunkHeader,
  type RecorderSessionHandle,
} from './recorder-writer'
import {
  resolveSidecarExecutablePath,
  runSidecarEnvProbe,
  runSidecarPlcProbe,
  selectSidecarArchForDriver,
  SidecarSupervisor,
  type SidecarArch,
} from './sidecar-supervisor'

export const APP_SCHEME = 'app'
export const APP_HOST = 'plc-sim'
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`

export const STRICT_CSP = [
  "default-src 'self' app:",
  "script-src 'self' app: 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline' app:",
  "img-src 'self' app: data: blob:",
  "font-src 'self' app:",
  "connect-src 'self' app: blob: ws://127.0.0.1:*",
  "worker-src 'self' app: blob:",
].join('; ')

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.hdr': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
])

// Prevent Chromium background throttling / Win11 EcoQoS from starving the 100Hz SimWorker
// when users switch focus to TIA Portal / GX Works2 during hardware-in-the-loop co-simulation.
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')

const isVerifyCoi = process.argv.includes('--verify-coi')
const isolatedVerifyUserDataDir = resolveVerifyCoiUserDataDir(process.argv) ??
  resolveMockPreviewUserDataDir(process.argv, process.env.PLC_SIM_MODE, app.isPackaged)
if (isolatedVerifyUserDataDir) {
  app.setPath('userData', isolatedVerifyUserDataDir)
  app.setPath('sessionData', isolatedVerifyUserDataDir)
  if (app.getPath('userData') !== isolatedVerifyUserDataDir || app.getPath('sessionData') !== isolatedVerifyUserDataDir) {
    throw new Error('Unable to isolate Electron verification storage')
  }
}

let mainWindow: BrowserWindow | null = null
let schematicWindow: BrowserWindow | null = null
let ladderWindow: BrowserWindow | null = null
let currentWindowTheme: 'light' | 'dark' = 'light'
const activeRecorders = new Map<string, RecorderSessionHandle>()
const blockedNetworkLogs = new BlockedNetworkLogBuffer(100)
const sidecarSupervisor = new SidecarSupervisor({
  testMode: process.env.PLC_SIM_MODE === 'mock' || process.env.NODE_ENV === 'test',
})
sidecarSupervisor.onUnexpectedExit((evt) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('sidecar:unexpectedExit', evt)
  }
})

function buildSecurityHeaders(contentType: string): Headers {
  return new Headers({
    'Content-Type': contentType,
    'Cache-Control': 'public, max-age=3600',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': STRICT_CSP,
  })
}

function isFileInsideRoot(rootDir: string, candidatePath: string): boolean {
  const rel = relative(rootDir, candidatePath)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return false
  return existsSync(candidatePath) && !statSync(candidatePath).isDirectory()
}

function getSidecarSearchRoots(): string[] {
  return [process.resourcesPath, resolve(__dirname, '../../../..'), process.cwd()]
}

function resolveMachineDisableOnboarding(): boolean {
  const envVal = (process.env.PLC_SIM_DISABLE_ONBOARDING ?? '').trim().toLowerCase()
  if (envVal === '1' || envVal === 'true' || envVal === 'yes' || envVal === 'on') {
    return true
  }
  const candidateDirs = [
    process.resourcesPath,
    dirname(process.execPath),
    app.getPath('userData'),
    process.cwd(),
  ]
  for (const dir of candidateDirs) {
    if (!dir) continue
    const policyPath = resolve(dir, 'lab-policy.json')
    try {
      if (existsSync(policyPath) && !statSync(policyPath).isDirectory()) {
        const parsed = JSON.parse(readFileSync(policyPath, 'utf-8')) as Record<string, unknown>
        if (
          parsed &&
          typeof parsed === 'object' &&
          (parsed.disableOnboarding === true ||
            parsed.disable_onboarding === true ||
            parsed.onboarding === false)
        ) {
          return true
        }
      }
    } catch {
      // Ignore unreadable/malformed optional lab policy files
    }
  }
  return false
}

function resolveStaticAssetFile(rendererRoot: string, rawPath: string): string | null {
  const cleanRel = normalize(rawPath).replace(/^[/\\]+/, '')

  // Map `/assets/<rel>` to production offline `.glb` / `.hdr` assets safely
  if (cleanRel.startsWith('assets/') || cleanRel.startsWith('assets\\')) {
    const assetRel = cleanRel.slice('assets/'.length)
    const candidateRoots = [
      resolve(process.resourcesPath, 'assets'),
      resolve(rendererRoot, 'assets'),
      resolve(rendererRoot, '../../assets'),
      resolve(rendererRoot, '../../../../assets'),
    ]
    for (const root of candidateRoots) {
      const resolved = resolve(root, assetRel)
      if (isFileInsideRoot(root, resolved)) {
        return resolved
      }
    }
    return null
  }

  // Map `/assets-fixtures/<name>` to bundled sample/converted .glb assets safely
  if (cleanRel.startsWith('assets-fixtures/') || cleanRel.startsWith('assets-fixtures\\')) {
    const assetName = cleanRel.slice('assets-fixtures/'.length)
    const candidateRoots = [
      resolve(process.resourcesPath, 'assets'),
      resolve(rendererRoot, '../../assets-fixtures'),
      resolve(rendererRoot, '../../../../assets-pipeline/fixtures'),
      resolve(rendererRoot, '../../../../assets'),
    ]
    for (const root of candidateRoots) {
      const resolved = resolve(root, assetName)
      if (isFileInsideRoot(root, resolved)) {
        return resolved
      }
    }
    return null
  }

  const candidate = resolve(rendererRoot, cleanRel)
  if (!isFileInsideRoot(rendererRoot, candidate)) {
    return null
  }
  return candidate
}

function registerAppProtocol(rendererDir: string): void {
  const rootDir = resolve(rendererDir)

  protocol.handle(APP_SCHEME, (request) => {
    const url = new URL(request.url)
    if (url.hostname !== APP_HOST) {
      return new Response('Forbidden host', { status: 403 })
    }

    const rawPath = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)
    const resolvedFile = resolveStaticAssetFile(rootDir, rawPath)
    if (!resolvedFile) {
      return new Response('Not Found', { status: 404 })
    }

    const mime = MIME_TYPES[extname(resolvedFile).toLowerCase()] ?? 'application/octet-stream'
    const body = Readable.toWeb(createReadStream(resolvedFile)) as unknown as BodyInit
    return new Response(body, {
      status: 200,
      headers: buildSecurityHeaders(mime),
    })
  })
}

function registerWindowLockedDisplayCapture(): void {
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      callback({})
      return
    }
    const sourceId = mainWindow.getMediaSourceId()
    callback({
      video: {
        id: sourceId,
        name: mainWindow.getTitle() || 'plc-virtual-sim',
      },
    })
  })
}

function registerOfflineNetworkGuard(): void {
  const devRendererOrigin = process.env.ELECTRON_RENDERER_URL ?? null
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const decision = isOfflineAllowedRequestUrl(details.url, { devRendererOrigin })
    if (!decision.allowed) {
      blockedNetworkLogs.record(details.url, details.resourceType, decision.reason)
      callback({ cancel: true })
      return
    }
    callback({})
  })
}

function registerDevIsolationHeaders(): void {
  if (!process.env.ELECTRON_RENDERER_URL) return
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...(details.responseHeaders ?? {}) }
    headers['Cross-Origin-Opener-Policy'] = ['same-origin']
    headers['Cross-Origin-Embedder-Policy'] = ['require-corp']
    callback({ responseHeaders: headers })
  })
}

function registerIpcHandlers(): void {
  ipcMain.handle('sim:getRuntimeInfo', () => {
    const roots = getSidecarSearchRoots()
    return {
      mode: process.env.PLC_SIM_MODE === 'mock' ? 'mock' : 'standard',
      isolatedPreview: !isVerifyCoi && isolatedVerifyUserDataDir !== null,
      origin: APP_ORIGIN,
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron,
      platform: process.platform,
      arch: process.arch,
      isPackaged: app.isPackaged,
      sidecarBinaries: {
        x64: Boolean(resolveSidecarExecutablePath('x64', roots)),
        mx86: Boolean(resolveSidecarExecutablePath('mx86', roots)),
      },
      sidecarState: sidecarSupervisor.getStatus(),
      offlineGuardActive: true,
      disableOnboarding: resolveMachineDisableOnboarding(),
      blockedNetworkCount: blockedNetworkLogs.getCount(),
      blockedNetworkLogs: blockedNetworkLogs.getEntries().slice(-20),
    }
  })

  ipcMain.handle(
    'sidecar:start',
    async (
      _evt,
      payload: {
        driver:
          | 'SIEMENS_PLCSIM'
          | 'SIEMENS_S7_TCP'
          | 'MITSUBISHI_GX_SIM2'
          | 'MITSUBISHI_MC_TCP'
          | 'GENERIC_MODBUS_TCP'
          | 'BUILTIN_IEC'
        preferMx86?: boolean
      },
    ) => {
      if (process.env.PLC_SIM_MODE === 'mock' || process.env.NODE_ENV === 'test') {
        return {
          ok: false as const,
          code: 'live_plc_hardware_forbidden_in_test_mode' as const,
          message: '当前为 Mock 隔离模式，请使用内置 Loopback Mock 适配器进行闭环联调。',
        }
      }
      const arch: SidecarArch = selectSidecarArchForDriver(payload.driver, payload.preferMx86)
      const exePath = resolveSidecarExecutablePath(arch, getSidecarSearchRoots())
      if (!exePath) {
        return {
          ok: false as const,
          code: 'sidecar_binary_missing' as const,
          message: `未找到本地 Sidecar 可执行文件（${arch}），可先构建 .NET 10 Sidecar 或使用内置软 PLC / Mock 环回联调。`,
        }
      }
      try {
        const endpoint = await sidecarSupervisor.start(exePath, arch)
        return { ok: true as const, endpoint }
      } catch (err) {
        return {
          ok: false as const,
          code: 'sidecar_start_failed' as const,
          message: err instanceof Error ? err.message : String(err),
        }
      }
    },
  )

  ipcMain.handle('sidecar:stop', async () => {
    await sidecarSupervisor.stopAll()
    return { ok: true as const, status: sidecarSupervisor.getStatus() }
  })

  ipcMain.handle('sidecar:status', () => sidecarSupervisor.getStatus())

  ipcMain.handle('sidecar:logs', () => ({
    logs: sidecarSupervisor.getRecentLogs(),
    droppedLines: sidecarSupervisor.getLogBufferStats().droppedLines,
  }))

  ipcMain.handle('sidecar:probeEnv', async (_evt, payload?: { arch?: SidecarArch }) => {
    const isMock = process.env.PLC_SIM_MODE === 'mock' || process.env.NODE_ENV === 'test'
    if (isMock) {
      return {
        ok: false as const,
        code: 'live_plc_hardware_forbidden_in_test_mode' as const,
        message: 'Mock 隔离模式下跳过宿主机驱动探测。',
      }
    }
    const arch: SidecarArch = payload?.arch === 'mx86' ? 'mx86' : 'x64'
    const exePath = resolveSidecarExecutablePath(arch, getSidecarSearchRoots())
    if (!exePath) {
      return {
        ok: false as const,
        code: 'sidecar_binary_missing' as const,
        message: `未找到本地 Sidecar 可执行文件（${arch}）。`,
      }
    }
    try {
      const report = await runSidecarEnvProbe(exePath, { testMode: false })
      return { ok: true as const, report }
    } catch (err) {
      return {
        ok: false as const,
        code: 'sidecar_probe_failed' as const,
        message: err instanceof Error ? err.message : String(err),
      }
    }
  })

  ipcMain.handle('sidecar:probePlc', async (_evt, payload?: { host?: string }) => {
    const isMock = process.env.PLC_SIM_MODE === 'mock' || process.env.NODE_ENV === 'test'
    if (isMock) {
      return {
        ok: false as const,
        code: 'live_plc_hardware_forbidden_in_test_mode' as const,
        message: 'Mock 隔离模式下禁止对局域网 IP 发起 PLC 探测。',
      }
    }
    const parsedTarget = parsePlcProbeTarget(payload?.host ?? '')
    if (!parsedTarget.ok) {
      return {
        ok: false as const,
        code: 'invalid_host' as const,
        message: parsedTarget.message,
      }
    }
    const exePath = resolveSidecarExecutablePath('x64', getSidecarSearchRoots())
    if (!exePath) {
      return {
        ok: false as const,
        code: 'sidecar_binary_missing' as const,
        message: '未找到本地 Sidecar 可执行文件（x64），无法执行自动探测。',
      }
    }
    try {
      const report = await runSidecarPlcProbe(exePath, parsedTarget.normalized, { testMode: false })
      return { ok: true as const, report }
    } catch (err) {
      return {
        ok: false as const,
        code: 'sidecar_plc_probe_failed' as const,
        message: err instanceof Error ? err.message : String(err),
      }
    }
  })

  ipcMain.handle('window:setTitleBarTheme', (_evt, theme: 'light' | 'dark') => {
    currentWindowTheme = theme
    const overlay =
      theme === 'dark'
        ? { color: '#18181b', symbolColor: '#fafafa', height: 40 }
        : { color: '#fafafa', symbolColor: '#09090b', height: 40 }
    const bg = theme === 'dark' ? '#09090b' : '#ffffff'
    for (const win of [mainWindow, schematicWindow]) {
      if (!win || win.isDestroyed()) continue
      if (typeof win.setTitleBarOverlay === 'function') {
        win.setTitleBarOverlay(overlay)
      }
      win.setBackgroundColor(bg)
    }
    return { ok: true }
  })

  // Independent Pop-out GB/T 4728 Schematic Window IPC
  ipcMain.handle(
    'schematic:openPopout',
    (_evt, payload: { sceneId: string; theme?: 'light' | 'dark' }) => {
      const theme = payload.theme ?? currentWindowTheme
      currentWindowTheme = theme
      const nextTitle = `${payload.sceneId} · GB/T 4728 交互电气原理图`
      const overlay =
        theme === 'dark'
          ? { color: '#18181b', symbolColor: '#fafafa', height: 40 }
          : { color: '#fafafa', symbolColor: '#09090b', height: 40 }
      if (schematicWindow && !schematicWindow.isDestroyed()) {
        schematicWindow.setTitle(nextTitle)
        if (typeof schematicWindow.setTitleBarOverlay === 'function') {
          schematicWindow.setTitleBarOverlay(overlay)
        }
        schematicWindow.setBackgroundColor(theme === 'dark' ? '#09090b' : '#ffffff')
        schematicWindow.focus()
        return { ok: true }
      }
      const preloadPath = resolve(__dirname, '../preload/preload.cjs')
      const icon = resolveAppIcon()
      const win = new BrowserWindow({
        width: 1024,
        height: 680,
        minWidth: 760,
        minHeight: 520,
        show: true,
        autoHideMenuBar: true,
        titleBarStyle: 'hidden',
        titleBarOverlay: overlay,
        ...(icon ? { icon } : {}),
        backgroundColor: theme === 'dark' ? '#09090b' : '#ffffff',
        title: nextTitle,
        webPreferences: {
          preload: preloadPath,
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          webSecurity: true,
        },
      })
      win.setMenuBarVisibility(false)
      const q = `?view=schematic-popout&scene=${encodeURIComponent(payload.sceneId)}`
      if (process.env.ELECTRON_RENDERER_URL) {
        void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}${q}`)
      } else {
        void win.loadURL(`${APP_ORIGIN}/index.html${q}`)
      }
      win.on('closed', () => {
        schematicWindow = null
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('schematic:closed')
        }
      })
      schematicWindow = win
      return { ok: true }
    },
  )

  ipcMain.handle('schematic:closePopout', () => {
    if (schematicWindow && !schematicWindow.isDestroyed()) {
      schematicWindow.close()
    }
    schematicWindow = null
    return { ok: true }
  })

  ipcMain.handle('schematic:syncState', (_evt, state: unknown) => {
    if (schematicWindow && !schematicWindow.isDestroyed()) {
      if (state && typeof state === 'object') {
        const s = state as { sceneId?: unknown; theme?: unknown }
        if (typeof s.sceneId === 'string' && s.sceneId) {
          const desiredTitle = `${s.sceneId} · GB/T 4728 交互电气原理图`
          if (schematicWindow.getTitle() !== desiredTitle) {
            schematicWindow.setTitle(desiredTitle)
          }
        }
        if (s.theme === 'dark' || s.theme === 'light') {
          const overlay =
            s.theme === 'dark'
              ? { color: '#18181b', symbolColor: '#fafafa', height: 40 }
              : { color: '#fafafa', symbolColor: '#09090b', height: 40 }
          if (typeof schematicWindow.setTitleBarOverlay === 'function') {
            schematicWindow.setTitleBarOverlay(overlay)
          }
          schematicWindow.setBackgroundColor(s.theme === 'dark' ? '#09090b' : '#ffffff')
        }
      }
      schematicWindow.webContents.send('schematic:state', state)
      return { ok: true }
    }
    return { ok: false }
  })

  ipcMain.handle('schematic:sendAction', (_evt, action: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('schematic:action', action)
      return { ok: true }
    }
    return { ok: false }
  })

  // Independent Pop-out Ladder Diagram Programming Window IPC (`feature-plc-editor.md` §5)
  ipcMain.handle(
    'ladder:openPopout',
    (_evt, payload: { sceneId: string; theme?: 'light' | 'dark' }) => {
      const theme = payload.theme ?? currentWindowTheme
      currentWindowTheme = theme
      const nextTitle = `${payload.sceneId} · 内置梯形图编程窗`
      const overlay =
        theme === 'dark'
          ? { color: '#18181b', symbolColor: '#fafafa', height: 40 }
          : { color: '#fafafa', symbolColor: '#09090b', height: 40 }
      if (ladderWindow && !ladderWindow.isDestroyed()) {
        ladderWindow.setTitle(nextTitle)
        if (typeof ladderWindow.setTitleBarOverlay === 'function') {
          ladderWindow.setTitleBarOverlay(overlay)
        }
        ladderWindow.setBackgroundColor(theme === 'dark' ? '#09090b' : '#ffffff')
        ladderWindow.focus()
        return { ok: true }
      }
      const preloadPath = resolve(__dirname, '../preload/preload.cjs')
      const icon = resolveAppIcon()
      const win = new BrowserWindow({
        width: 1080,
        height: 700,
        minWidth: 780,
        minHeight: 520,
        show: true,
        autoHideMenuBar: true,
        titleBarStyle: 'hidden',
        titleBarOverlay: overlay,
        ...(icon ? { icon } : {}),
        backgroundColor: theme === 'dark' ? '#09090b' : '#ffffff',
        title: nextTitle,
        webPreferences: {
          preload: preloadPath,
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          webSecurity: true,
        },
      })
      win.setMenuBarVisibility(false)
      const q = `?view=ladder-popout&scene=${encodeURIComponent(payload.sceneId)}`
      if (process.env.ELECTRON_RENDERER_URL) {
        void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}${q}`)
      } else {
        void win.loadURL(`${APP_ORIGIN}/index.html${q}`)
      }
      win.on('closed', () => {
        ladderWindow = null
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('ladder:closed')
        }
      })
      ladderWindow = win
      return { ok: true }
    },
  )

  ipcMain.handle('ladder:closePopout', () => {
    if (ladderWindow && !ladderWindow.isDestroyed()) {
      ladderWindow.close()
    }
    ladderWindow = null
    return { ok: true }
  })

  ipcMain.handle('ladder:syncState', (_evt, state: unknown) => {
    if (ladderWindow && !ladderWindow.isDestroyed()) {
      if (state && typeof state === 'object') {
        const s = state as { sceneId?: unknown; theme?: unknown }
        if (typeof s.sceneId === 'string' && s.sceneId) {
          const desiredTitle = `${s.sceneId} · 内置梯形图编程窗`
          if (ladderWindow.getTitle() !== desiredTitle) {
            ladderWindow.setTitle(desiredTitle)
          }
        }
        if (s.theme === 'dark' || s.theme === 'light') {
          const overlay =
            s.theme === 'dark'
              ? { color: '#18181b', symbolColor: '#fafafa', height: 40 }
              : { color: '#fafafa', symbolColor: '#09090b', height: 40 }
          if (typeof ladderWindow.setTitleBarOverlay === 'function') {
            ladderWindow.setTitleBarOverlay(overlay)
          }
          ladderWindow.setBackgroundColor(s.theme === 'dark' ? '#09090b' : '#ffffff')
        }
      }
      ladderWindow.webContents.send('ladder:state', state)
      return { ok: true }
    }
    return { ok: false }
  })

  ipcMain.handle('ladder:sendAction', (_evt, action: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('ladder:action', action)
      return { ok: true }
    }
    return { ok: false }
  })

  // ★(1) Streaming local WebM recorder IPC
  ipcMain.handle('recorder:start', (_evt, header: RecorderChunkHeader) => {
    const cacheDir = header.cacheDir ?? resolve(app.getPath('temp'), 'plc-virtual-sim-recordings')
    const rec = createRecorderSession({ projectName: header.projectName, cacheDir })
    activeRecorders.set(rec.sessionId, rec)
    return { sessionId: rec.sessionId }
  })

  ipcMain.handle(
    'recorder:appendChunk',
    async (_evt, payload: { sessionId: string; chunk: Uint8Array }) => {
      const rec = activeRecorders.get(payload.sessionId)
      if (!rec) {
        return { ok: false as const, code: 'session_not_found' as const, bytesWritten: 0 }
      }
      const bytes = payload.chunk instanceof Uint8Array ? payload.chunk : new Uint8Array(payload.chunk)
      return rec.appendChunk(bytes)
    },
  )

  ipcMain.handle(
    'recorder:pickSavePath',
    async (_evt, payload: { projectName: string }) => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        return { canceled: true as const }
      }
      const dialogRes = await dialog.showSaveDialog(mainWindow, {
        title: '保存实训录屏视频',
        defaultPath: buildSuggestedRecordingFileName(payload.projectName),
        filters: [{ name: 'WebM 视频文件', extensions: ['webm'] }],
      })
      if (dialogRes.canceled || !dialogRes.filePath) {
        return { canceled: true as const }
      }
      return { canceled: false as const, filePath: dialogRes.filePath }
    },
  )

  ipcMain.handle(
    'recorder:finalizeAndSave',
    async (
      _evt,
      payload: {
        sessionId: string
        durationMs: number
        stoppedReason?: 'completed' | 'disk_space_exhausted'
        targetFilePath?: string
      },
    ) => {
      const rec = activeRecorders.get(payload.sessionId)
      if (!rec) {
        return { saved: false, error: 'session_not_found' }
      }

      try {
        let destPath = payload.targetFilePath
        if (!destPath) {
          if (!mainWindow || mainWindow.isDestroyed()) {
            activeRecorders.delete(payload.sessionId)
            rec.cleanup()
            return { saved: false, error: 'window_closed' }
          }
          const dialogRes = await dialog.showSaveDialog(mainWindow, {
            title: '保存实训录屏视频',
            defaultPath: buildSuggestedRecordingFileName('PLC实训录制'),
            filters: [{ name: 'WebM 视频文件', extensions: ['webm'] }],
          })
          if (dialogRes.canceled || !dialogRes.filePath) {
            return {
              saved: false,
              canceled: true,
              durationMs: payload.durationMs,
            }
          }
          destPath = dialogRes.filePath
        }

        const finalized = await rec.finalize(payload.durationMs, payload.stoppedReason)
        rec.exportTo(destPath)
        activeRecorders.delete(payload.sessionId)
        rec.cleanup()
        return {
          saved: true,
          filePath: destPath,
          durationMs: finalized.durationMs,
          bytesWritten: finalized.bytesWritten,
          clusterCount: finalized.clusterCount,
          cueCount: finalized.cueCount,
          ebmlPatched: finalized.ebmlPatched,
          stoppedReason: finalized.stoppedReason,
        }
      } catch (err) {
        // Preserve finalized/temp cache on export failure (e.g. target disk full or permission denied)
        return {
          saved: false,
          preservedCachePath: rec.patchedFilePath || rec.tempFilePath,
          error: err instanceof Error ? err.message : String(err),
        }
      }
    },
  )

  ipcMain.handle('recorder:discard', (_evt, sessionId: string) => {
    const rec = activeRecorders.get(sessionId)
    if (rec) {
      activeRecorders.delete(sessionId)
      rec.cleanup()
    }
    return { ok: true }
  })

  // `.plcproj` atomic save / open IPC
  ipcMain.handle(
    'project:save',
    async (_evt, payload: { filePath?: string; project: PlcProject }) => {
      let targetPath = payload.filePath
      if (!targetPath) {
        if (!mainWindow || mainWindow.isDestroyed()) {
          return { saved: false, error: 'window_closed' }
        }
        const safeName = `${payload.project.name.replace(/[<>:"/\\|?*]/g, '_') || 'untitled'}.plcproj`
        const res = await dialog.showSaveDialog(mainWindow, {
          title: '保存实训工程文件',
          defaultPath: safeName,
          filters: [{ name: 'PLC 虚拟仿真工程 (.plcproj)', extensions: ['plcproj'] }],
        })
        if (res.canceled || !res.filePath) {
          return { saved: false, canceled: true }
        }
        targetPath = res.filePath
      }

      try {
        const saved = savePlcProjectFile(targetPath, payload.project)
        return { saved: true, filePath: targetPath, project: saved }
      } catch (err) {
        return { saved: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  )

  ipcMain.handle('project:open', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { opened: false, error: 'window_closed' }
    }
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '打开实训工程文件',
      properties: ['openFile'],
      filters: [{ name: 'PLC 虚拟仿真工程 (.plcproj)', extensions: ['plcproj'] }],
    })
    if (res.canceled || res.filePaths.length === 0) {
      return { opened: false, canceled: true }
    }
    const filePath = res.filePaths[0]!
    try {
      const project = loadPlcProjectFile(filePath)
      return { opened: true, filePath, project }
    } catch (err) {
      return { opened: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  // Atomic `.autosave.json` session recovery IPC under Electron userData
  ipcMain.handle(
    'autosave:save',
    (_evt, draft: Omit<AutosaveDraftRecord, 'schemaVersion'>) => {
      try {
        const saved = saveAutosaveDraft(app.getPath('userData'), draft)
        return { ok: true, preserved: saved === null }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  )

  ipcMain.handle('autosave:load', () => loadAutosaveDraft(app.getPath('userData')))

  ipcMain.handle('autosave:clear', () => ({
    ok: true,
    cleared: clearAutosaveDraft(app.getPath('userData')),
  }))

  ipcMain.handle('autosave:list', () => ({
    drafts: listAutosaveDraftSummaries(app.getPath('userData')),
  }))

  ipcMain.handle(
    'autosave:loadSlot',
    (_evt, req: { sceneId: string; modeKey: string }) =>
      loadScopedAutosaveDraft(app.getPath('userData'), req.sceneId, req.modeKey),
  )

  ipcMain.handle(
    'autosave:clearSlot',
    (_evt, req: { sceneId: string; modeKey: string }) => ({
      ok: true,
      cleared: clearScopedAutosaveDraft(app.getPath('userData'), req.sceneId, req.modeKey),
    }),
  )
}

function resolveAppIcon(): Electron.NativeImage | undefined {
  const candidates = [
    resolve(process.resourcesPath, 'app-icon.png'),
    resolve(__dirname, '../../electron/app-icon.png'),
    resolve(__dirname, '../electron/app-icon.png'),
  ]
  for (const p of candidates) {
    if (existsSync(p)) {
      const img = nativeImage.createFromPath(p)
      if (!img.isEmpty()) return img
    }
  }
  return undefined
}

function createMainWindow(verifyCoi: boolean): BrowserWindow {
  const preloadPath = resolve(__dirname, '../preload/preload.cjs')
  const icon = resolveAppIcon()
  const win = new BrowserWindow({
    width: verifyCoi ? 1280 : 1440,
    height: verifyCoi ? 720 : 900,
    minWidth: 1280,
    minHeight: 720,
    useContentSize: verifyCoi,
    show: true,
    skipTaskbar: verifyCoi,
    focusable: !verifyCoi,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#fafafa',
      symbolColor: '#09090b',
      height: 40,
    },
    ...(icon ? { icon } : {}),
    backgroundColor: '#ffffff',
    title: '电气控制与PLC应用技术虚拟仿真教学软件',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
    },
  })
  win.setMenuBarVisibility(false)

  if (!verifyCoi && process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    const query = verifyCoi ? '?view=workbench' : ''
    void win.loadURL(`${APP_ORIGIN}/index.html${query}`)
  }

  return win
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  const rendererDir = resolve(__dirname, '../renderer')
  registerAppProtocol(rendererDir)
  registerOfflineNetworkGuard()
  registerDevIsolationHeaders()
  registerWindowLockedDisplayCapture()
  registerIpcHandlers()

  mainWindow = createMainWindow(isVerifyCoi)
  let allowCloseDuringRecording = false
  mainWindow.on('close', (evt) => {
    if (isVerifyCoi || allowCloseDuringRecording || activeRecorders.size === 0 || !mainWindow) {
      return
    }
    evt.preventDefault()
    void dialog
      .showMessageBox(mainWindow, {
        type: 'warning',
        buttons: ['返回继续录制并保存', '放弃录屏并退出'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        title: '正在录屏',
        message: '当前有尚未封尾保存的实训录屏',
        detail:
          '直接关闭窗口会丢弃本次录屏缓存。建议先点击「返回」，在工作台顶栏停止并保存视频后再退出。',
      })
      .then((res) => {
        if (res.response === 1 && mainWindow && !mainWindow.isDestroyed()) {
          allowCloseDuringRecording = true
          mainWindow.close()
        }
      })
  })
  mainWindow.on('closed', () => {
    if (schematicWindow && !schematicWindow.isDestroyed()) {
      schematicWindow.close()
    }
    schematicWindow = null
    if (ladderWindow && !ladderWindow.isDestroyed()) {
      ladderWindow.close()
    }
    ladderWindow = null
    mainWindow = null
  })

  if (isVerifyCoi) {
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        // 1. Measure Workbench COI, SAB, WASM, layout, and offline production .glb / .hdr serving
        const probe = await mainWindow!.webContents.executeJavaScript(`
          (async () => {
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
            let wasmCompileAllowed = false
            try {
              const minimalWasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])
              wasmCompileAllowed = new WebAssembly.Module(minimalWasm) instanceof WebAssembly.Module
            } catch {
              wasmCompileAllowed = false
            }
            const stage = document.querySelector('[data-testid="workbench-stage"]')
            const stageRect = stage ? stage.getBoundingClientRect() : null

            const checkGlb = async (path) => {
              const t0 = performance.now()
              const resp = await fetch(path, { cache: 'force-cache' })
              if (!resp.ok) return { ok: false, status: resp.status, ms: performance.now() - t0 }
              const buf = await resp.arrayBuffer()
              const magic = buf.byteLength >= 4 ? new DataView(buf).getUint32(0, true) : 0
              return { ok: magic === 0x46546c67, status: resp.status, bytes: buf.byteLength, ms: performance.now() - t0 }
            }

            const cabinetMcb = await checkGlb('/assets/cabinet/mcb-3p.glb')
            const pediaKm = await checkGlb('/assets/pedia/contactor-ac.pedia.glb')
            const pediaMotor = await checkGlb('/assets/pedia/motor-3ph.pedia.glb')
            const pediaVfd = await checkGlb('/assets/pedia/vfd-general.pedia.glb')
            const pediaXt = await checkGlb('/assets/pedia/terminal-block-xt.pedia.glb')
            const pediaPlc = await checkGlb('/assets/pedia/plc-s7-1214c.pedia.glb')
            const pediaSensor = await checkGlb('/assets/pedia/sensor-inductive.pedia.glb')
            const sceneConveyor = await checkGlb('/assets/scenes/conveyor-belt.glb')
            const sceneWaterTower = await checkGlb('/assets/scenes/water-tower.glb')
            const sceneRobot = await checkGlb('/assets/scenes/robot-arm-6axis.glb')
            const sceneReactor = await checkGlb('/assets/scenes/reactor-vessel.glb')
            const sceneElevator = await checkGlb('/assets/scenes/elevator-cabin.glb')
            const missing404 = await checkGlb('/assets/pedia/does-not-exist-corrupt-test.glb')
            const hdrResp = await fetch('/assets/env/studio_small_09_1k.hdr', { cache: 'force-cache' })
            const hdrBytes = hdrResp.ok ? (await hdrResp.arrayBuffer()).byteLength : 0

            return {
              origin: window.location.origin,
              crossOriginIsolated: window.crossOriginIsolated,
              sharedArrayBufferAvailable: typeof SharedArrayBuffer === 'function',
              sabByteLength: typeof SharedArrayBuffer === 'function' ? new SharedArrayBuffer(1024).byteLength : 0,
              wasmCompileAllowed,
              innerWidth: window.innerWidth,
              scrollWidth: document.documentElement.scrollWidth,
              workbenchStageWidth: stageRect ? Math.round(stageRect.width) : 0,
              assetsOk:
                cabinetMcb.ok &&
                pediaKm.ok &&
                pediaMotor.ok &&
                pediaVfd.ok &&
                pediaXt.ok &&
                pediaPlc.ok &&
                pediaSensor.ok &&
                sceneConveyor.ok &&
                sceneWaterTower.ok &&
                sceneRobot.ok &&
                sceneReactor.ok &&
                sceneElevator.ok &&
                hdrBytes > 100000,
              missingGlbHandled404: !missing404.ok && missing404.status === 404,
            }
          })()
        `)

        // 2. Verify 3D Device Pedia 1280x720 zero-overflow, >= 640px stage gate, and REAL
        // click-to-first-rendered-frame switch latency p95 <= 300ms (feature-device-pedia.md AC-3)
        await mainWindow!.loadURL(`${APP_ORIGIN}/index.html?view=pedia`)
        const pediaProbe = await mainWindow!.webContents.executeJavaScript(`
          (async () => {
            const waitForReady = (targetId, timeoutMs = 4000) =>
              new Promise((resolve, reject) => {
                const start = performance.now()
                let settled = false
                let observer = null
                let timer = null
                const cleanup = () => {
                  if (observer) observer.disconnect()
                  if (timer) clearTimeout(timer)
                }
                const check = () => {
                  if (settled) return
                  const root = document.querySelector('[data-surface="pedia"]')
                  if (
                    root &&
                    root.dataset.loadState === 'ready' &&
                    (!targetId || root.dataset.loadedDeviceId === targetId)
                  ) {
                    settled = true
                    cleanup()
                    requestAnimationFrame(() => resolve(performance.now() - start))
                  }
                }
                observer = new MutationObserver(check)
                observer.observe(document.body, {
                  subtree: true,
                  childList: true,
                  attributes: true,
                  attributeFilter: ['data-load-state', 'data-loaded-device-id'],
                })
                timer = setTimeout(() => {
                  if (settled) return
                  settled = true
                  cleanup()
                  const root = document.querySelector('[data-surface="pedia"]')
                  reject(
                    new Error(
                      'pedia_wait_timeout:' + (targetId || 'initial') + ':' + (root?.dataset.loadState || 'none'),
                    ),
                  )
                }, timeoutMs)
                check()
              })

            await waitForReady(null, 5000)
            // Let the idle preload warm the offline 38-model cache cleanly
            await new Promise((r) => setTimeout(r, 900))

            const root = document.querySelector('[data-surface="pedia"]')
            const stage = document.querySelector('.pedia-stage')
            const rect = stage ? stage.getBoundingClientRect() : null

            const targetIds = [
              'mcb-3p',
              'selector-switch-sa',
              'sensor-inductive',
              'sensor-pressure',
              'meter-dmm',
              'plc-s7-1214c',
              'hmi-7inch',
              'motor-3ph',
              'vfd-general',
              'cylinder-double',
              'valve-5-2',
              'alarm-seg7-beacon',
              'contactor-ac',
            ]
            const clickToFrameSamples = []
            for (let i = 0; i < 20; i++) {
              const id = targetIds[i % targetIds.length]
              const btn = document.querySelector('.pedia-catalog-item[data-device-id="' + id + '"]')
              if (!btn) continue
              const t0 = performance.now()
              btn.click()
              await waitForReady(id, 4000)
              clickToFrameSamples.push(performance.now() - t0)
            }
            clickToFrameSamples.sort((a, b) => a - b)
            const p95Idx = Math.min(
              clickToFrameSamples.length - 1,
              Math.ceil(clickToFrameSamples.length * 0.95) - 1,
            )
            const p95ClickToFirstFrameMs = clickToFrameSamples.length > 0 ? clickToFrameSamples[p95Idx] : 9999

            return {
              pediaMounted: Boolean(root),
              pediaStageWidth: rect ? Math.round(rect.width) : 0,
              pediaInnerWidth: window.innerWidth,
              pediaScrollWidth: document.documentElement.scrollWidth,
              pediaSwitchCount: clickToFrameSamples.length,
              p95ClickToFirstFrameMs: Math.round(p95ClickToFirstFrameMs * 10) / 10,
            }
          })()
        `)

        const sidecarRoots = getSidecarSearchRoots()
        const sidecarX64Found = Boolean(resolveSidecarExecutablePath('x64', sidecarRoots))
        const sidecarMx86Found = Boolean(resolveSidecarExecutablePath('mx86', sidecarRoots))
        const combined = {
          ...probe,
          ...pediaProbe,
          isPackaged: app.isPackaged,
          sidecarX64Found,
          sidecarMx86Found,
        }
        process.stdout.write(`VERIFY_COI_RESULT=${JSON.stringify(combined)}\n`)
        const ok =
          combined.origin === APP_ORIGIN &&
          combined.crossOriginIsolated === true &&
          combined.sharedArrayBufferAvailable === true &&
          combined.sabByteLength === 1024 &&
          combined.wasmCompileAllowed === true &&
          combined.workbenchStageWidth >= 640 &&
          combined.scrollWidth <= combined.innerWidth &&
          combined.assetsOk === true &&
          combined.missingGlbHandled404 === true &&
          combined.pediaMounted === true &&
          combined.pediaStageWidth >= 640 &&
          combined.pediaScrollWidth <= combined.pediaInnerWidth &&
          combined.pediaSwitchCount >= 8 &&
          combined.p95ClickToFirstFrameMs <= 300 &&
          (!app.isPackaged || (sidecarX64Found && sidecarMx86Found))
        cleanupVerifyCoiUserDataDir(isolatedVerifyUserDataDir)
        app.exit(ok ? 0 : 1)
      } catch (err) {
        process.stderr.write(`VERIFY_COI_ERROR=${String(err)}\n`)
        cleanupVerifyCoiUserDataDir(isolatedVerifyUserDataDir)
        app.exit(1)
      }
    })
  }
})

app.on('will-quit', () => {
  cleanupVerifyCoiUserDataDir(isolatedVerifyUserDataDir)
})

app.on('before-quit', () => {
  for (const rec of activeRecorders.values()) {
    rec.cleanup()
  }
  activeRecorders.clear()
  void sidecarSupervisor.stopAll()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
