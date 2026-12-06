/**
 * Offline 4-View QA Contact-Sheet Atlas Renderer for all 38 Device Pedia `.pedia.glb`
 * assets + key cabinet helper `.glb` assets (`rectifier-vc`, `resistor-r`, `indicator-lamp`, `source-pwr`).
 *
 * Renders each asset in 4 calibrated inspection views:
 *   1. 正面正视 (Front orthographic-like view)
 *   2. 45° 轴测 (Standard studio 45° isometric view)
 *   3. 70% 爆炸拆解 (Real `PART__L*` explosion offsets from `DEVICE_PEDIA_CATALOG`)
 *   4. 端子锚点叠加 (`TERM__*` physical anchor spheres + projected pin labels)
 *
 * Output PNG pages are written strictly to a temporary/caller-specified directory
 * (`--out <dir>`) and never committed into the repository.
 */
import { spawn } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEVICE_PEDIA_CATALOG } from '@plc-sim/training-packs'

interface AtlasTargetItem {
  readonly id: string
  readonly title: string
  readonly gbSymbol: string
  readonly modelUrl: string
  readonly supportsExplosion: boolean
  readonly explosionParts: readonly {
    readonly nodeName: string
    readonly label: string
    readonly explodeOffset: readonly [number, number, number]
  }[]
}

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.hdr': 'application/octet-stream',
  '.png': 'image/png',
}

function parseArgs(argv: readonly string[]): { outDir: string; only: Set<string> | null } {
  let outDir = ''
  let only: Set<string> | null = null
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) {
      outDir = resolve(argv[++i]!)
    } else if (argv[i] === '--only' && argv[i + 1]) {
      only = new Set(
        argv[++i]!
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      )
    }
  }
  if (!outDir) {
    throw new Error('Missing required --out <tempDir> argument (atlas PNGs must stay outside git repo)')
  }
  return { outDir, only }
}

function buildTargetList(only: Set<string> | null): AtlasTargetItem[] {
  const items: AtlasTargetItem[] = DEVICE_PEDIA_CATALOG.map((entry) => ({
    id: entry.id,
    title: entry.name,
    gbSymbol: entry.gbSymbol,
    modelUrl: `/assets/pedia/${entry.id}.pedia.glb`,
    supportsExplosion: entry.supportsExplosion,
    explosionParts: entry.explosionParts.map((p) => ({
      nodeName: p.nodeName,
      label: p.label,
      explodeOffset: p.explodeOffset,
    })),
  }))

  // Also inspect key cabinet-only electrical helpers (E-08 rectifier/resistor, lamps, power distribution block)
  const cabinetHelpers: AtlasTargetItem[] = [
    {
      id: 'rectifier-vc',
      title: '桥式整流模块 (柜内件)',
      gbSymbol: 'VC',
      modelUrl: '/assets/cabinet/rectifier-vc.glb',
      supportsExplosion: false,
      explosionParts: [],
    },
    {
      id: 'resistor-r',
      title: '限流/制动电阻 (柜内件)',
      gbSymbol: 'R',
      modelUrl: '/assets/cabinet/resistor-r.glb',
      supportsExplosion: false,
      explosionParts: [],
    },
    {
      id: 'indicator-lamp',
      title: '面板指示灯 (柜内件)',
      gbSymbol: 'HL',
      modelUrl: '/assets/cabinet/indicator-lamp.glb',
      supportsExplosion: false,
      explosionParts: [],
    },
    {
      id: 'source-pwr',
      title: '三相电源分配块 (柜内件)',
      gbSymbol: 'PWR',
      modelUrl: '/assets/cabinet/source-pwr.glb',
      supportsExplosion: false,
      explosionParts: [],
    },
  ]

  const all = [...items, ...cabinetHelpers]
  return only ? all.filter((it) => only.has(it.id)) : all
}

function buildAtlasHtml(targets: readonly AtlasTargetItem[]): string {
  const targetsJson = JSON.stringify(targets)
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>Pedia 4-View QA Atlas Renderer</title>
<script type="importmap">
{
  "imports": {
    "three": "/vendor/three/build/three.module.js",
    "three/addons/": "/vendor/three/examples/jsm/",
    "meshopt": "/vendor/meshopt/meshopt_decoder.mjs"
  }
}
</script>
</head>
<body style="margin:0;background:#f4f4f5;font-family:system-ui,-apple-system,sans-serif;">
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { MeshoptDecoder } from 'meshopt';

const TARGETS = ${targetsJson};
const TILE_W = 360;
const TILE_H = 260;
const HEADER_H = 34;
const ROW_H = HEADER_H + TILE_H;
const ROWS_PER_PAGE = 6;
const PAGE_W = TILE_W * 4;

window.__ATLAS_READY = false;
window.__ATLAS_ERROR = null;
window.__ATLAS_PAGES = [];
window.__ATLAS_METRICS = [];

async function run() {
  await MeshoptDecoder.ready;

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(TILE_W, TILE_H);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#eef2f6');

  const pmrem = new THREE.PMREMGenerator(renderer);
  try {
    const hdr = await new RGBELoader().loadAsync('/assets/env/studio_small_09_1k.hdr');
    scene.environment = pmrem.fromEquirectangular(hdr).texture;
    scene.environmentIntensity = 0.78;
    hdr.dispose();
  } catch (e) {
    console.warn('HDR load fallback:', e);
  }
  pmrem.dispose();

  const ambient = new THREE.AmbientLight('#ffffff', 0.32);
  const hemi = new THREE.HemisphereLight('#ffffff', '#cbd5e1', 0.52);
  const key = new THREE.DirectionalLight('#fffdf8', 1.65);
  key.position.set(1.2, 2.0, 1.6);
  const fill = new THREE.DirectionalLight('#dbeafe', 0.6);
  fill.position.set(-1.4, 0.8, 1.2);
  const rim = new THREE.DirectionalLight('#bae6fd', 0.75);
  rim.position.set(-1.0, 1.2, -1.5);
  scene.add(ambient, hemi, key, fill, rim);

  const grid = new THREE.GridHelper(0.6, 12, '#94a3b8', '#cbd5e1');
  grid.position.y = -0.17;
  scene.add(grid);

  const camera = new THREE.PerspectiveCamera(36, TILE_W / TILE_H, 0.01, 20);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const stageGroup = new THREE.Group();
  scene.add(stageGroup);

  const markerGeo = new THREE.SphereGeometry(0.0065, 12, 10);
  const markerMat = new THREE.MeshBasicMaterial({ color: '#0284c7', depthTest: false });
  const viewTitles = ['正面正视 (Front)', '45° 轴测 (Iso)', '70% 爆炸拆解', 'TERM__* 端子锚点'];

  const totalPages = Math.ceil(TARGETS.length / ROWS_PER_PAGE);

  for (let p = 0; p < totalPages; p++) {
    const slice = TARGETS.slice(p * ROWS_PER_PAGE, (p + 1) * ROWS_PER_PAGE);
    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = PAGE_W;
    pageCanvas.height = slice.length * ROW_H + 28;
    const ctx = pageCanvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);

    // Top column header bar
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, 0, PAGE_W, 28);
    ctx.fillStyle = '#fafafa';
    ctx.font = 'bold 13px sans-serif';
    ctx.textBaseline = 'middle';
    for (let col = 0; col < 4; col++) {
      ctx.fillText(viewTitles[col], col * TILE_W + 12, 14);
    }

    for (let rowIdx = 0; rowIdx < slice.length; rowIdx++) {
      const item = slice[rowIdx];
      const yBase = 28 + rowIdx * ROW_H;

      // Clear previous stage
      while (stageGroup.children.length > 0) {
        const ch = stageGroup.children[0];
        stageGroup.remove(ch);
      }

      let loadErr = null;
      let gltf = null;
      try {
        gltf = await loader.loadAsync(item.modelUrl);
      } catch (err) {
        loadErr = String(err);
      }

      if (!gltf) {
        ctx.fillStyle = '#fef2f2';
        ctx.fillRect(0, yBase, PAGE_W, ROW_H);
        ctx.fillStyle = '#b91c1c';
        ctx.font = 'bold 14px monospace';
        ctx.fillText(item.id + ' LOAD FAILED: ' + loadErr, 12, yBase + 24);
        window.__ATLAS_METRICS.push({ id: item.id, error: loadErr });
        continue;
      }

      const root = gltf.scene;
      root.updateMatrixWorld(true);
      const rawBox = new THREE.Box3().setFromObject(root);
      const rawSize = rawBox.getSize(new THREE.Vector3());
      const rawCenter = rawBox.getCenter(new THREE.Vector3());
      const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.005);
      const scale = 0.28 / maxDim;

      const wrapper = new THREE.Group();
      wrapper.scale.setScalar(scale);
      root.position.set(-rawCenter.x, -rawCenter.y, -rawCenter.z);
      wrapper.add(root);
      stageGroup.add(wrapper);
      grid.position.y = -(rawSize.y * scale) / 2 - 0.005;

      // Index anchors & stats
      const parts = new Map();
      const terminals = [];
      let triCount = 0;
      let meshCount = 0;
      let matColors = [];
      root.traverse((obj) => {
        if (obj.name.startsWith('PART__')) parts.set(obj.name, { obj, rest: obj.position.clone() });
        if (obj.name.startsWith('TERM__')) terminals.push(obj);
        if (obj.isMesh && obj.geometry) {
          meshCount += 1;
          const idx = obj.geometry.getIndex();
          const pos = obj.geometry.getAttribute('position');
          triCount += Math.floor((idx ? idx.count : pos ? pos.count : 0) / 3);
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m && m.color) {
              matColors.push('#' + m.color.getHexString() + (m.transparent ? '(T)' : ''));
            }
          }
        }
      });

      const uniqueColors = [...new Set(matColors)].slice(0, 6);
      window.__ATLAS_METRICS.push({
        id: item.id,
        tris: triCount,
        meshes: meshCount,
        parts: parts.size,
        terminals: terminals.length,
        sizeMm: [
          Math.round(rawSize.x * 1000),
          Math.round(rawSize.y * 1000),
          Math.round(rawSize.z * 1000),
        ],
        colors: uniqueColors,
      });

      // Row title banner
      ctx.fillStyle = '#e4e4e7';
      ctx.fillRect(0, yBase, PAGE_W, HEADER_H);
      ctx.fillStyle = '#09090b';
      ctx.font = 'bold 13px monospace';
      const dimStr = Math.round(rawSize.x * 1000) + '×' + Math.round(rawSize.y * 1000) + '×' + Math.round(rawSize.z * 1000) + 'mm';
      ctx.fillText(
        item.id + '  [' + item.gbSymbol + ']  ' + item.title + '   |  ' + triCount + ' tris · ' + parts.size + ' parts · ' + terminals.length + ' terms · ' + dimStr,
        12,
        yBase + 17,
      );

      const renderTile = (colIdx, az, el, dist, explodeRatio, showTermOverlay) => {
        // Apply explosion
        for (const pSpec of item.explosionParts) {
          const hit = parts.get(pSpec.nodeName);
          if (!hit) continue;
          const t = item.supportsExplosion ? explodeRatio : 0;
          hit.obj.position.set(
            hit.rest.x + pSpec.explodeOffset[0] * t,
            hit.rest.y + pSpec.explodeOffset[1] * t,
            hit.rest.z + pSpec.explodeOffset[2] * t,
          );
        }

        const tempMarkers = [];
        if (showTermOverlay) {
          wrapper.updateMatrixWorld(true);
          for (const tObj of terminals) {
            const wp = new THREE.Vector3();
            tObj.getWorldPosition(wp);
            const m = new THREE.Mesh(markerGeo, markerMat);
            m.position.copy(wp);
            m.renderOrder = 999;
            scene.add(m);
            tempMarkers.push({ mesh: m, wp, name: tObj.name.replace(/^TERM__/, '') });
          }
        }

        const cosE = Math.cos(el);
        camera.position.set(
          Math.sin(az) * cosE * dist,
          Math.sin(el) * dist,
          Math.cos(az) * cosE * dist,
        );
        camera.lookAt(0, 0, 0);
        renderer.render(scene, camera);

        const x0 = colIdx * TILE_W;
        const y0 = yBase + HEADER_H;
        ctx.drawImage(renderer.domElement, x0, y0, TILE_W, TILE_H);

        // Draw 2D pin labels for TERM__* overlay tile
        if (showTermOverlay) {
          camera.updateMatrixWorld(true);
          ctx.font = 'bold 10px monospace';
          for (const tm of tempMarkers) {
            const proj = tm.wp.clone().project(camera);
            if (proj.z >= -1 && proj.z <= 1) {
              const sx = x0 + (proj.x * 0.5 + 0.5) * TILE_W;
              const sy = y0 + (-proj.y * 0.5 + 0.5) * TILE_H;
              const tw = ctx.measureText(tm.name).width + 6;
              ctx.fillStyle = 'rgba(9, 9, 11, 0.82)';
              ctx.fillRect(sx - tw / 2, sy - 14, tw, 13);
              ctx.fillStyle = '#38bdf8';
              ctx.fillText(tm.name, sx - tw / 2 + 3, sy - 7);
            }
            scene.remove(tm.mesh);
          }
        }

        // Subtle tile border
        ctx.strokeStyle = '#d4d4d8';
        ctx.lineWidth = 1;
        ctx.strokeRect(x0 + 0.5, y0 + 0.5, TILE_W - 1, TILE_H - 1);

        if (colIdx === 2 && !item.supportsExplosion) {
          ctx.fillStyle = 'rgba(24,24,27,0.82)';
          ctx.fillRect(x0 + 8, y0 + TILE_H - 26, 200, 18);
          ctx.fillStyle = '#fafafa';
          ctx.font = '11px sans-serif';
          ctx.fillText('一体式 (supportsExplosion=false)', x0 + 12, y0 + TILE_H - 17);
        }
      };

      // View 1: Front
      renderTile(0, 0.0, 0.08, 0.62, 0, false);
      // View 2: 45 deg Iso
      renderTile(1, 0.62, 0.38, 0.68, 0, false);
      // View 3: 70% Exploded
      renderTile(2, 0.62, 0.38, item.supportsExplosion ? 0.88 : 0.68, 0.7, false);
      // View 4: TERM__* overlay (front-angled)
      renderTile(3, 0.25, 0.16, 0.64, 0, true);
    }

    window.__ATLAS_PAGES.push({
      filename: 'qa_atlas_page_' + String(p + 1).padStart(2, '0') + '.png',
      dataUrl: pageCanvas.toDataURL('image/png'),
    });
  }

  renderer.dispose();
  window.__ATLAS_READY = true;
}

run().catch((err) => {
  window.__ATLAS_ERROR = String(err && err.stack ? err.stack : err);
  window.__ATLAS_READY = true;
});
</script>
</body>
</html>`
}

async function main(): Promise<void> {
  const { outDir, only } = parseArgs(process.argv.slice(2))
  mkdirSync(outDir, { recursive: true })

  const scriptDir = resolve(fileURLToPath(new URL('.', import.meta.url)))
  const repoRoot = resolve(scriptDir, '../..')
  const assetsRoot = resolve(repoRoot, 'assets')
  const threeRoot = resolve(repoRoot, 'packages/scene-3d/node_modules/three')
  const meshoptRoot = resolve(repoRoot, 'packages/scene-3d/node_modules/meshoptimizer')

  const targets = buildTargetList(only)
  const html = buildAtlasHtml(targets)

  const server = createServer((req, res) => {
    const rawUrl = (req.url ?? '/').split('?')[0] ?? '/'
    if (rawUrl === '/' || rawUrl === '/atlas.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(html)
      return
    }

    let rootDir: string | null = null
    let rel = ''
    if (rawUrl.startsWith('/assets/')) {
      rootDir = assetsRoot
      rel = decodeURIComponent(rawUrl.slice('/assets/'.length))
    } else if (rawUrl.startsWith('/vendor/three/')) {
      rootDir = threeRoot
      rel = decodeURIComponent(rawUrl.slice('/vendor/three/'.length))
    } else if (rawUrl.startsWith('/vendor/meshopt/')) {
      rootDir = meshoptRoot
      rel = decodeURIComponent(rawUrl.slice('/vendor/meshopt/'.length))
    }

    if (!rootDir) {
      res.writeHead(404)
      res.end('Not Found')
      return
    }

    const clean = normalize(rel).replace(/^[/\\]+/, '')
    const candidate = resolve(rootDir, clean)
    if (!candidate.startsWith(rootDir) || !existsSync(candidate) || statSync(candidate).isDirectory()) {
      res.writeHead(404)
      res.end('Not Found')
      return
    }

    const mime = MIME_MAP[extname(candidate).toLowerCase()] ?? 'application/octet-stream'
    res.writeHead(200, { 'Content-Type': mime })
    createReadStream(candidate).pipe(res)
  })

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', () => resolveListen()))
  const addr = server.address()
  if (!addr || typeof addr === 'string') {
    server.close()
    throw new Error('Failed to bind ephemeral HTTP server for QA atlas renderer')
  }
  const url = `http://127.0.0.1:${addr.port}/atlas.html`
  console.log(`[qa-atlas] Rendering ${targets.length} models at ${url} -> ${outDir}`)

  const pyCode = [
    'import base64, json, sys',
    'from pathlib import Path',
    'from playwright.sync_api import sync_playwright',
    'url, out_dir = sys.argv[1], Path(sys.argv[2])',
    'with sync_playwright() as p:',
    '    b = p.chromium.launch(headless=True, args=["--enable-webgl","--ignore-gpu-blocklist","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"])',
    '    page = b.new_page(viewport={"width": 600, "height": 400})',
    '    page.on("pageerror", lambda e: print("[browser-pageerror]", e, file=sys.stderr))',
    '    page.goto(url, wait_until="domcontentloaded", timeout=30000)',
    '    page.wait_for_function("() => window.__ATLAS_READY === true", timeout=180000)',
    '    err = page.evaluate("() => window.__ATLAS_ERROR")',
    '    if err:',
    '        print("[atlas-error]", err, file=sys.stderr)',
    '        sys.exit(1)',
    '    pages = page.evaluate("() => window.__ATLAS_PAGES")',
    '    metrics = page.evaluate("() => window.__ATLAS_METRICS")',
    '    for pg in pages:',
    '        raw = base64.b64decode(pg["dataUrl"].split(",", 1)[1])',
    '        (out_dir / pg["filename"]).write_bytes(raw)',
    '        print("[qa-atlas] saved", pg["filename"], len(raw), "bytes")',
    '    (out_dir / "qa_atlas_metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=2), encoding="utf-8")',
    '    b.close()',
  ].join('\n')

  try {
    await new Promise<void>((resolveProc, rejectProc) => {
      const child = spawn('python', ['-c', pyCode, url, outDir], { stdio: 'inherit' })
      child.once('error', rejectProc)
      child.once('exit', (code) => {
        if (code === 0) resolveProc()
        else rejectProc(new Error(`qa-atlas python playwright exited with code ${String(code)}`))
      })
    })
  } finally {
    server.close()
  }
}

void main().catch((err) => {
  console.error('[qa-atlas] ERROR:', err)
  process.exitCode = 1
})
