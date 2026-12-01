import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, normalize, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { app, BrowserWindow, ipcMain, protocol, session } from 'electron'
import { createRecorderSession, type RecorderChunkHeader } from './recorder-writer'
import { SidecarSupervisor } from './sidecar-supervisor'

export const APP_SCHEME = 'app'
export const APP_HOST = 'plc-sim'
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`

export const STRICT_CSP = [
  "default-src 'self' app:",
  "script-src 'self' app: 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline' app:",
  "img-src 'self' app: data: blob:",
  "font-src 'self' app:",
  "connect-src 'self' app: ws://127.0.0.1:*",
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
  '.ktx2': 'image/ktx2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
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

let mainWindow: BrowserWindow | null = null
const sidecarSupervisor = new SidecarSupervisor({
  testMode: process.env.PLC_SIM_MODE === 'mock' || process.env.NODE_ENV === 'test',
})

function buildSecurityHeaders(contentType: string): Headers {
  return new Headers({
    'Content-Type': contentType,
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': STRICT_CSP,
  })
}

function registerAppProtocol(rendererDir: string): void {
  const rootDir = resolve(rendererDir)

  protocol.handle(APP_SCHEME, (request) => {
    const url = new URL(request.url)
    if (url.hostname !== APP_HOST) {
      return new Response('Forbidden host', { status: 403 })
    }

    const rawPath = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)
    const candidate = resolve(rootDir, normalize(rawPath).replace(/^[/\\]+/, ''))

    if (!candidate.startsWith(rootDir) || !existsSync(candidate) || statSync(candidate).isDirectory()) {
      return new Response('Not Found', { status: 404 })
    }

    const mime = MIME_TYPES[extname(candidate).toLowerCase()] ?? 'application/octet-stream'
    const body = Readable.toWeb(createReadStream(candidate)) as unknown as BodyInit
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
  ipcMain.handle('sim:getRuntimeInfo', () => ({
    mode: process.env.PLC_SIM_MODE === 'mock' ? 'mock' : 'standard',
    origin: APP_ORIGIN,
    sidecarState: sidecarSupervisor.getStatus(),
  }))

  ipcMain.handle('recorder:createSession', (_evt, header: RecorderChunkHeader) => {
    const rec = createRecorderSession(header)
    return rec.sessionId
  })
}

function createMainWindow(verifyCoi: boolean): BrowserWindow {
  const preloadPath = resolve(__dirname, '../preload/preload.cjs')
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1280,
    minHeight: 720,
    show: !verifyCoi,
    title: '电气控制与PLC应用技术虚拟仿真教学软件',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  })

  if (!verifyCoi && process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadURL(`${APP_ORIGIN}/index.html`)
  }

  return win
}

const isVerifyCoi = process.argv.includes('--verify-coi')

app.whenReady().then(async () => {
  const rendererDir = resolve(__dirname, '../renderer')
  registerAppProtocol(rendererDir)
  registerDevIsolationHeaders()
  registerWindowLockedDisplayCapture()
  registerIpcHandlers()

  mainWindow = createMainWindow(isVerifyCoi)

  if (isVerifyCoi) {
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        const probe = await mainWindow!.webContents.executeJavaScript(`
          (() => {
            let wasmCompileAllowed = false
            try {
              const minimalWasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])
              wasmCompileAllowed = new WebAssembly.Module(minimalWasm) instanceof WebAssembly.Module
            } catch {
              wasmCompileAllowed = false
            }
            return {
              origin: window.location.origin,
              crossOriginIsolated: window.crossOriginIsolated,
              sharedArrayBufferAvailable: typeof SharedArrayBuffer === 'function',
              sabByteLength: typeof SharedArrayBuffer === 'function' ? new SharedArrayBuffer(1024).byteLength : 0,
              wasmCompileAllowed
            }
          })()
        `)
        process.stdout.write(`VERIFY_COI_RESULT=${JSON.stringify(probe)}\n`)
        const ok =
          probe.origin === APP_ORIGIN &&
          probe.crossOriginIsolated === true &&
          probe.sharedArrayBufferAvailable === true &&
          probe.sabByteLength === 1024 &&
          probe.wasmCompileAllowed === true
        app.exit(ok ? 0 : 1)
      } catch (err) {
        process.stderr.write(`VERIFY_COI_ERROR=${String(err)}\n`)
        app.exit(1)
      }
    })
  }
})

app.on('before-quit', () => {
  void sidecarSupervisor.stopAll()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
