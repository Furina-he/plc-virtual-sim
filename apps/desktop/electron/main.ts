import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, normalize, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, protocol, session } from 'electron'
import type { PlcProject } from '@plc-sim/core'
import { loadPlcProjectFile, savePlcProjectFile } from './project-storage'
import {
  createRecorderSession,
  type RecorderChunkHeader,
  type RecorderSessionHandle,
} from './recorder-writer'
import {
  resolveSidecarExecutablePath,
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
  '.hdr': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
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

let mainWindow: BrowserWindow | null = null
const activeRecorders = new Map<string, RecorderSessionHandle>()
const sidecarSupervisor = new SidecarSupervisor({
  testMode: process.env.PLC_SIM_MODE === 'mock' || process.env.NODE_ENV === 'test',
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

function resolveStaticAssetFile(rendererRoot: string, rawPath: string): string | null {
  const cleanRel = normalize(rawPath).replace(/^[/\\]+/, '')

  // Map `/assets/<rel>` to production offline `.glb` / `.hdr` assets safely
  if (cleanRel.startsWith('assets/') || cleanRel.startsWith('assets\\')) {
    const assetRel = cleanRel.slice('assets/'.length)
    const candidateRoots = [
      resolve(rendererRoot, 'assets'),
      resolve(rendererRoot, '../../assets'),
      resolve(rendererRoot, '../../../../assets'),
    ]
    for (const root of candidateRoots) {
      const resolved = resolve(root, assetRel)
      if (resolved.startsWith(root) && existsSync(resolved) && !statSync(resolved).isDirectory()) {
        return resolved
      }
    }
    return null
  }

  // Map `/assets-fixtures/<name>` to bundled sample/converted .glb assets safely
  if (cleanRel.startsWith('assets-fixtures/') || cleanRel.startsWith('assets-fixtures\\')) {
    const assetName = cleanRel.slice('assets-fixtures/'.length)
    const candidateRoots = [
      resolve(rendererRoot, '../../assets-fixtures'),
      resolve(rendererRoot, '../../../../assets-pipeline/fixtures'),
      resolve(rendererRoot, '../../../../assets'),
    ]
    for (const root of candidateRoots) {
      const resolved = resolve(root, assetName)
      if (resolved.startsWith(root) && existsSync(resolved) && !statSync(resolved).isDirectory()) {
        return resolved
      }
    }
    return null
  }

  const candidate = resolve(rendererRoot, cleanRel)
  if (!candidate.startsWith(rendererRoot) || !existsSync(candidate) || statSync(candidate).isDirectory()) {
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

  ipcMain.handle(
    'sidecar:start',
    async (
      _evt,
      payload: {
        driver: 'SIEMENS_PLCSIM' | 'SIEMENS_S7_TCP' | 'MITSUBISHI_GX_SIM2' | 'MITSUBISHI_MC_TCP' | 'BUILTIN_IEC'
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
      const exePath = resolveSidecarExecutablePath(arch, [
        process.resourcesPath,
        resolve(__dirname, '../../../..'),
        process.cwd(),
      ])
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

  ipcMain.handle('window:setTitleBarTheme', (_evt, theme: 'light' | 'dark') => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false }
    if (typeof mainWindow.setTitleBarOverlay === 'function') {
      mainWindow.setTitleBarOverlay(
        theme === 'dark'
          ? { color: '#0a2530', symbolColor: '#eaf3f7', height: 40 }
          : { color: '#0f3d4c', symbolColor: '#f3f7fa', height: 40 },
      )
    }
    mainWindow.setBackgroundColor(theme === 'dark' ? '#0d151d' : '#edf2f6')
    return { ok: true }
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
    'recorder:finalizeAndSave',
    async (
      _evt,
      payload: {
        sessionId: string
        durationMs: number
        stoppedReason?: 'completed' | 'disk_space_exhausted'
      },
    ) => {
      const rec = activeRecorders.get(payload.sessionId)
      if (!rec) {
        return { saved: false, error: 'session_not_found' }
      }
      activeRecorders.delete(payload.sessionId)

      try {
        const finalized = await rec.finalize(payload.durationMs, payload.stoppedReason)
        if (!mainWindow || mainWindow.isDestroyed()) {
          rec.cleanup()
          return { saved: false, error: 'window_closed' }
        }

        const dialogRes = await dialog.showSaveDialog(mainWindow, {
          title: '保存实训录屏视频',
          defaultPath: finalized.suggestedFileName,
          filters: [{ name: 'WebM 视频文件', extensions: ['webm'] }],
        })

        if (dialogRes.canceled || !dialogRes.filePath) {
          rec.cleanup()
          return {
            saved: false,
            canceled: true,
            durationMs: finalized.durationMs,
            bytesWritten: finalized.bytesWritten,
            ebmlPatched: finalized.ebmlPatched,
          }
        }

        rec.exportTo(dialogRes.filePath)
        rec.cleanup()
        return {
          saved: true,
          filePath: dialogRes.filePath,
          durationMs: finalized.durationMs,
          bytesWritten: finalized.bytesWritten,
          clusterCount: finalized.clusterCount,
          cueCount: finalized.cueCount,
          ebmlPatched: finalized.ebmlPatched,
          stoppedReason: finalized.stoppedReason,
        }
      } catch (err) {
        rec.cleanup()
        return { saved: false, error: err instanceof Error ? err.message : String(err) }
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
}

function resolveAppIcon(): Electron.NativeImage | undefined {
  const candidates = [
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
      color: '#0f3d4c',
      symbolColor: '#f3f7fa',
      height: 40,
    },
    ...(icon ? { icon } : {}),
    backgroundColor: '#edf2f6',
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

const isVerifyCoi = process.argv.includes('--verify-coi')

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  const rendererDir = resolve(__dirname, '../renderer')
  registerAppProtocol(rendererDir)
  registerDevIsolationHeaders()
  registerWindowLockedDisplayCapture()
  registerIpcHandlers()

  mainWindow = createMainWindow(isVerifyCoi)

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
            const sceneConveyor = await checkGlb('/assets/scenes/conveyor-belt.glb')
            const sceneWaterTower = await checkGlb('/assets/scenes/water-tower.glb')
            const missing404 = await checkGlb('/assets/pedia/does-not-exist-corrupt-test.glb')
            const hdrResp = await fetch('/assets/env/studio_small_09_1k.hdr', { cache: 'force-cache' })
            const hdrBytes = hdrResp.ok ? (await hdrResp.arrayBuffer()).byteLength : 0

            // Measure 20 offline switches after cold warmup so shared CI VM jitter does not turn p95 into p100
            const switchSamples = []
            const urls = [
              '/assets/pedia/contactor-ac.pedia.glb',
              '/assets/pedia/motor-3ph.pedia.glb',
              '/assets/pedia/vfd-general.pedia.glb',
              '/assets/pedia/mcb-3p.pedia.glb',
              '/assets/pedia/terminal-block-xt.pedia.glb',
            ]
            for (const u of urls) {
              await checkGlb(u)
            }
            for (let i = 0; i < 20; i++) {
              const r = await checkGlb(urls[i % urls.length])
              switchSamples.push(r.ms)
            }
            switchSamples.sort((a, b) => a - b)
            const p95Idx = Math.min(switchSamples.length - 1, Math.ceil(switchSamples.length * 0.95) - 1)
            const p95OfflineFetchMs = switchSamples[p95Idx]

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
                sceneConveyor.ok &&
                sceneWaterTower.ok &&
                hdrBytes > 100000,
              missingGlbHandled404: !missing404.ok && missing404.status === 404,
              p95OfflineFetchMs: Math.round(p95OfflineFetchMs * 10) / 10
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
            // Let the idle preload settle (120ms timer in DevicePediaView)
            await new Promise((r) => setTimeout(r, 320))

            const root = document.querySelector('[data-surface="pedia"]')
            const stage = document.querySelector('.pedia-stage')
            const rect = stage ? stage.getBoundingClientRect() : null

            const targetIds = [
              'mcb-3p',
              'motor-3ph',
              'vfd-general',
              'thermal-relay-fr',
              'timer-kt',
              'fuse-rt18',
              'push-button-sb',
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

        const combined = { ...probe, ...pediaProbe }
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
          combined.p95OfflineFetchMs <= 300 &&
          combined.pediaMounted === true &&
          combined.pediaStageWidth >= 640 &&
          combined.pediaScrollWidth <= combined.pediaInnerWidth &&
          combined.pediaSwitchCount >= 8 &&
          combined.p95ClickToFirstFrameMs <= 300
        app.exit(ok ? 0 : 1)
      } catch (err) {
        process.stderr.write(`VERIFY_COI_ERROR=${String(err)}\n`)
        app.exit(1)
      }
    })
  }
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
