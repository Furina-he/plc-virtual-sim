import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, normalize, resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

const ASSET_MIME_MAP: Record<string, string> = {
  '.glb': 'model/gltf-binary',
  '.hdr': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
}

function serveOfflineAssetsPlugin(): Plugin {
  const repoAssetsRoot = resolve(__dirname, '../../assets')
  const fixtureRoot = resolve(__dirname, '../../assets-pipeline/fixtures')
  return {
    name: 'plc-sim-offline-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = (req.url ?? '').split('?')[0] ?? ''
        let rootDir: string | null = null
        let relPath = ''
        if (rawUrl.startsWith('/assets/')) {
          rootDir = repoAssetsRoot
          relPath = decodeURIComponent(rawUrl.slice('/assets/'.length))
        } else if (rawUrl.startsWith('/assets-fixtures/')) {
          rootDir = fixtureRoot
          relPath = decodeURIComponent(rawUrl.slice('/assets-fixtures/'.length))
        }
        if (!rootDir) return next()
        const clean = normalize(relPath).replace(/^[/\\]+/, '')
        const candidate = resolve(rootDir, clean)
        if (!candidate.startsWith(rootDir) || !existsSync(candidate) || statSync(candidate).isDirectory()) {
          return next()
        }
        res.setHeader(
          'Content-Type',
          ASSET_MIME_MAP[extname(candidate).toLowerCase()] ?? 'application/octet-stream',
        )
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
        createReadStream(candidate).pipe(res)
      })
    },
  }
}

export default defineConfig({
  main: {
    build: {
      outDir: 'out/main',
      externalizeDeps: {
        exclude: [
          '@plc-sim/core',
          '@plc-sim/circuit-solver',
          '@plc-sim/plc-runtime',
          '@plc-sim/sim-worker',
          '@plc-sim/scene-3d',
          '@plc-sim/hmi-studio',
          '@plc-sim/training-packs',
        ],
      },
      rollupOptions: {
        input: {
          main: resolve(__dirname, 'electron/main.ts'),
        },
      },
    },
  },
  preload: {
    build: {
      outDir: 'out/preload',
      rollupOptions: {
        input: {
          preload: resolve(__dirname, 'electron/preload.ts'),
        },
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs',
        },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src'),
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src'),
      },
    },
    worker: {
      format: 'es',
    },
    build: {
      outDir: resolve(__dirname, 'out/renderer'),
      assetsInlineLimit: 0,
      rollupOptions: {
        input: resolve(__dirname, 'src/index.html'),
      },
    },
    server: {
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
    },
    plugins: [tailwindcss(), react(), serveOfflineAssetsPlugin()],
  },
})
