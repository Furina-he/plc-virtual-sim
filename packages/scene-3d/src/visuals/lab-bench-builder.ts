import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { scheduleCanvasTextureFontRedraw, SILKSCREEN_MONO_FONT } from './industrial-polish'

type ViewportTheme = 'light' | 'dark'

/**
 * Bundled offline Poly Haven CC0-1.0 pale horizontal oak veneer diffuse map
 * (`washed_grey_oak_veneer`, author: Jenelle van Heerden). Selected after visual
 * comparison against 6 CC0 wood candidates for low-contrast matte lab-bench realism.
 */
export const OFFLINE_BENCH_OAK_TEX_PATH = 'assets/env/washed_grey_oak_veneer_diff_1k.jpg'

type Vec3Tuple = readonly [number, number, number]
type BatchBucket = 'frame' | 'panel' | 'metal' | 'rubber'

function createRoundedBoxGeometry(
  width: number,
  height: number,
  depth: number,
  radius: number,
): THREE.BufferGeometry {
  const bevel = Math.min(radius * 0.35, depth * 0.2, height * 0.2, width * 0.12)
  const hw = Math.max(0.001, width / 2 - bevel)
  const hh = Math.max(0.001, height / 2 - bevel)
  const corner = Math.max(0.0002, Math.min(radius - bevel, hw * 0.48, hh * 0.48))

  const shape = new THREE.Shape()
  shape.moveTo(-hw + corner, -hh)
  shape.lineTo(hw - corner, -hh)
  shape.quadraticCurveTo(hw, -hh, hw, -hh + corner)
  shape.lineTo(hw, hh - corner)
  shape.quadraticCurveTo(hw, hh, hw - corner, hh)
  shape.lineTo(-hw + corner, hh)
  shape.quadraticCurveTo(-hw, hh, -hw, hh - corner)
  shape.lineTo(-hw, -hh + corner)
  shape.quadraticCurveTo(-hw, -hh, -hw + corner, -hh)

  const extrudeDepth = Math.max(0.0005, depth - bevel * 2)
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    steps: 1,
    curveSegments: 3,
    bevelEnabled: bevel > 0.0001,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  })
  geo.translate(0, 0, -extrudeDepth / 2)
  return geo
}

/**
 * Horizontal rounded-corner tabletop (bevelled around X/Z perimeter & top/bottom edges)
 * with clean box-projected UVs in meters so horizontal wood grain runs seamlessly along X.
 */
function createRoundedTabletopGeometry(
  widthX: number,
  thicknessY: number,
  depthZ: number,
  cornerRadius: number,
): THREE.BufferGeometry {
  const geo = createRoundedBoxGeometry(widthX, depthZ, thicknessY, cornerRadius)
  geo.rotateX(Math.PI / 2)
  geo.computeVertexNormals()

  const pos = geo.getAttribute('position')
  const norm = geo.getAttribute('normal')
  const uvs = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const ax = Math.abs(norm.getX(i))
    const ay = Math.abs(norm.getY(i))
    const az = Math.abs(norm.getZ(i))
    if (ay >= ax && ay >= az) {
      // Top / bottom face: grain along X
      uvs[i * 2] = (x + widthX / 2) * 0.72
      uvs[i * 2 + 1] = (z + depthZ / 2) * 0.72
    } else if (az >= ax) {
      // Front / rear face: grain along X
      uvs[i * 2] = (x + widthX / 2) * 0.72
      uvs[i * 2 + 1] = (y + thicknessY / 2) * 0.72
    } else {
      // Left / right edge: grain along Z
      uvs[i * 2] = (z + depthZ / 2) * 0.72
      uvs[i * 2 + 1] = (y + thicknessY / 2) * 0.72
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  return geo
}

class BenchStaticBatch {
  private readonly buckets: Record<BatchBucket, THREE.BufferGeometry[]> = {
    frame: [],
    panel: [],
    metal: [],
    rubber: [],
  }

  add(
    bucket: BatchBucket,
    source: THREE.BufferGeometry,
    colorHex: string,
    position: Vec3Tuple = [0, 0, 0],
    rotation: Vec3Tuple = [0, 0, 0],
  ): void {
    const geo = source.index ? source.toNonIndexed() : source
    if (geo !== source) source.dispose()
    geo.clearGroups()
    if (geo.getAttribute('uv')) geo.deleteAttribute('uv')
    if (geo.getAttribute('uv1')) geo.deleteAttribute('uv1')
    geo.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(position[0], position[1], position[2]),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rotation[0], rotation[1], rotation[2])),
        new THREE.Vector3(1, 1, 1),
      ),
    )
    if (!geo.getAttribute('normal')) geo.computeVertexNormals()
    const c = new THREE.Color(colorHex)
    const count = geo.getAttribute('position').count
    const colors = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      colors[i * 3] = c.r
      colors[i * 3 + 1] = c.g
      colors[i * 3 + 2] = c.b
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    this.buckets[bucket].push(geo)
  }

  box(
    bucket: BatchBucket,
    size: Vec3Tuple,
    position: Vec3Tuple,
    colorHex = '#ffffff',
    rotation: Vec3Tuple = [0, 0, 0],
  ): void {
    this.add(bucket, new THREE.BoxGeometry(size[0], size[1], size[2]), colorHex, position, rotation)
  }

  rounded(
    bucket: BatchBucket,
    size: Vec3Tuple,
    radius: number,
    position: Vec3Tuple,
    colorHex = '#ffffff',
    rotation: Vec3Tuple = [0, 0, 0],
  ): void {
    this.add(
      bucket,
      createRoundedBoxGeometry(size[0], size[1], size[2], radius),
      colorHex,
      position,
      rotation,
    )
  }

  cylinder(
    bucket: BatchBucket,
    radius: number,
    length: number,
    position: Vec3Tuple,
    colorHex = '#ffffff',
    rotation: Vec3Tuple = [0, 0, 0],
    segments = 12,
  ): void {
    this.add(
      bucket,
      new THREE.CylinderGeometry(radius, radius, length, segments),
      colorHex,
      position,
      rotation,
    )
  }

  screw(position: Vec3Tuple, radius = 0.0032, facing: 'z' | 'y' = 'z'): void {
    const rot: Vec3Tuple = facing === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0]
    this.cylinder('metal', radius, 0.0022, position, '#dbe3ea', rot, 10)
  }

  addUnderDrawer(centerX: number, centerY: number, centerZ: number, width = 0.37, height = 0.162, depth = 0.56): void {
    // Rounded powder-coated steel shell
    this.rounded('panel', [width, height, depth], 0.006, [centerX, centerY, centerZ], '#d6dce2')
    // Recessed shadow gap + proud crisp front faceplate
    const frontZ = centerZ + depth / 2
    this.box('frame', [width - 0.008, height - 0.008, 0.004], [centerX, centerY, frontZ + 0.001], '#9ca7b2')
    this.rounded(
      'panel',
      [width - 0.014, height - 0.018, 0.012],
      0.004,
      [centerX, centerY + 0.001, frontZ + 0.007],
      '#f1f3f5',
    )
    // Brushed aluminum U-bar pull handle with twin standoffs
    const handleY = centerY + height * 0.21
    const handleW = Math.min(0.118, width * 0.34)
    this.rounded('metal', [handleW, 0.010, 0.011], 0.003, [centerX, handleY, frontZ + 0.029], '#cfd8e0')
    for (const side of [-1, 1] as const) {
      this.box(
        'metal',
        [0.009, 0.012, 0.019],
        [centerX + side * (handleW / 2 - 0.006), handleY, frontZ + 0.019],
        '#bfc9d2',
      )
    }
    // Round chrome cam-lock cylinder on upper right
    const lockX = centerX + width * 0.355
    const lockY = centerY + height * 0.23
    this.cylinder('metal', 0.0072, 0.0035, [lockX, lockY, frontZ + 0.014], '#dde4ea', [Math.PI / 2, 0, 0], 12)
    this.box('rubber', [0.0016, 0.0065, 0.0012], [lockX, lockY, frontZ + 0.016], '#262b30')
  }

  build(
    parent: THREE.Group,
    prefix: string,
    materials: Record<BatchBucket, THREE.MeshStandardMaterial>,
  ): THREE.BufferGeometry[] {
    const owned: THREE.BufferGeometry[] = []
    for (const bucket of ['frame', 'panel', 'metal', 'rubber'] as const) {
      const list = this.buckets[bucket]
      if (list.length === 0) continue
      const merged = mergeGeometries(list, false)
      for (const g of list) g.dispose()
      if (!merged) continue
      const mesh = new THREE.Mesh(merged, materials[bucket])
      mesh.name = `${prefix}_${bucket}`
      mesh.castShadow = bucket !== 'rubber'
      mesh.receiveShadow = true
      parent.add(mesh)
      owned.push(merged)
    }
    return owned
  }
}

/**
 * Fallback procedural pale oak wood texture used only while the offline CC0 JPG
 * is decoding or in headless environments without asset HTTP serving.
 */
export function createFallbackOakVeneerTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.fillStyle = '#c8bfb2'
  ctx.fillRect(0, 0, 512, 256)

  for (let y = 0; y < 256; y++) {
    const wave =
      Math.sin(y * 0.14) * 5 +
      Math.sin(y * 0.43 + 1.2) * 3 +
      Math.cos(y * 0.91 + 0.5) * 1.5
    const l = Math.round(196 + wave)
    const r = Math.min(255, l + 5)
    const g = Math.min(255, l - 1)
    const b = Math.max(0, l - 11)
    ctx.fillStyle = `rgb(${r},${g},${b})`
    ctx.fillRect(0, y, 512, 1)
  }

  ctx.globalAlpha = 0.08
  ctx.strokeStyle = '#7c7062'
  for (let i = 0; i < 42; i++) {
    const baseY = (i / 42) * 256
    ctx.beginPath()
    ctx.moveTo(0, baseY)
    for (let x = 0; x <= 512; x += 32) {
      const dy = Math.sin(x * 0.015 + i * 0.8) * 2.2
      ctx.lineTo(x, baseY + dy)
    }
    ctx.lineWidth = 0.8 + (i % 3) * 0.35
    ctx.stroke()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

/**
 * Loads the bundled offline Poly Haven CC0 wood veneer texture safely via `fetch`
 * (zero external requests, honors AbortSignal). Returns `null` if unavailable.
 */
export async function loadOfflineOakVeneerTexture(
  url: string,
  maxAnisotropy: number,
  signal?: AbortSignal,
): Promise<THREE.Texture | null> {
  if (typeof fetch === 'undefined' || typeof createImageBitmap === 'undefined') {
    return null
  }
  try {
    const resp = await fetch(url, { signal, cache: 'force-cache' })
    if (!resp.ok) return null
    const blob = await resp.blob()
    if (signal?.aborted) return null
    const bitmap = await createImageBitmap(blob)
    if (signal?.aborted) {
      bitmap.close()
      return null
    }
    const tex = new THREE.Texture(bitmap)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.RepeatWrapping
    tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy))
    tex.generateMipmaps = true
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.magFilter = THREE.LinearFilter
    tex.needsUpdate = true
    return tex
  } catch {
    return null
  }
}

function drawScrewDot(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, dark: boolean): void {
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fillStyle = dark ? '#475569' : '#94a3b8'
  ctx.fill()
  ctx.lineWidth = 1.4
  ctx.strokeStyle = dark ? '#1e293b' : '#64748b'
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(cx - r * 0.55, cy - r * 0.25)
  ctx.lineTo(cx + r * 0.55, cy + r * 0.25)
  ctx.strokeStyle = dark ? '#0f172a' : '#475569'
  ctx.stroke()
  ctx.restore()
}

function createHeaderNameplateTexture(
  title: string,
  subtitle: string,
  leftCode: string,
  rightSpec: string,
  theme: ViewportTheme,
  maxAnisotropy: number,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const w = 1024
  const h = 112
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const dark = theme === 'dark'
  // Subtle matte anodized aluminum / silkscreen plate
  ctx.fillStyle = dark ? '#202932' : '#eceff2'
  ctx.fillRect(0, 0, w, h)

  // Hairline inner perimeter rule
  ctx.strokeStyle = dark ? '#3a4958' : '#b7c2cc'
  ctx.lineWidth = 2
  ctx.strokeRect(10, 10, w - 20, h - 20)

  // Brand teal left accent bar (matches DESIGN.md hue 220 deep teal)
  ctx.fillStyle = dark ? '#22b8cf' : '#0b6e88'
  ctx.fillRect(36, 28, 6, h - 56)

  // Corner mounting screws
  drawScrewDot(ctx, 22, 22, 4.5, dark)
  drawScrewDot(ctx, w - 22, 22, 4.5, dark)
  drawScrewDot(ctx, 22, h - 22, 4.5, dark)
  drawScrewDot(ctx, w - 22, h - 22, 4.5, dark)

  // Left model badge
  ctx.fillStyle = dark ? '#94a3b8' : '#475569'
  ctx.font = '600 17px "JetBrains Mono Variable", "JetBrains Mono", monospace'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(leftCode, 54, h / 2 - 11)
  ctx.fillStyle = dark ? '#64748b' : '#64748b'
  ctx.font = '500 13px "JetBrains Mono Variable", "JetBrains Mono", monospace'
  ctx.fillText('SERIES IV', 54, h / 2 + 14)

  // Right spec tag
  ctx.textAlign = 'right'
  ctx.fillStyle = dark ? '#94a3b8' : '#475569'
  ctx.font = '500 14px "JetBrains Mono Variable", "JetBrains Mono", monospace'
  ctx.fillText(rightSpec, w - 42, h / 2)

  // Centered primary title
  ctx.textAlign = 'center'
  ctx.fillStyle = dark ? '#f1f5f9' : '#0f172a'
  ctx.font = '600 34px "Noto Sans SC Variable", "Microsoft YaHei UI", sans-serif'
  ctx.fillText(title, w / 2, h / 2 - 13)

  // Centered technical subtitle
  ctx.fillStyle = dark ? '#94a3b8' : '#475569'
  ctx.font = '500 14px "JetBrains Mono Variable", "JetBrains Mono", monospace'
  ctx.fillText(subtitle, w / 2, h / 2 + 23)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy))
  tex.needsUpdate = true
  return tex
}

export interface OverheadMeterReading {
  readonly uabV: number
  readonly ubcV: number
  readonly ucaV: number
  readonly powered: boolean
}

function createOverheadMeterFasciaController(maxAnisotropy: number): {
  readonly texture: THREE.CanvasTexture | null
  render(theme: ViewportTheme, reading: OverheadMeterReading): void
  dispose(): void
} {
  if (typeof document === 'undefined') {
    return { texture: null, render: () => {}, dispose: () => {} }
  }
  const logicalW = 1024
  const logicalH = 112
  const scale = 1.5
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(logicalW * scale)
  canvas.height = Math.round(logicalH * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) return { texture: null, render: () => {}, dispose: () => {} }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = Math.min(8, Math.max(1, maxAnisotropy))

  let lastSig = ''
  let lastTheme: ViewportTheme = 'light'
  let lastReading: OverheadMeterReading = { uabV: 0, ubcV: 0, ucaV: 0, powered: false }

  const render = (theme: ViewportTheme, reading: OverheadMeterReading): void => {
    lastTheme = theme
    lastReading = reading
    const uab = reading.powered ? reading.uabV.toFixed(1) : '---.-'
    const ubc = reading.powered ? reading.ubcV.toFixed(1) : '---.-'
    const uca = reading.powered ? reading.ucaV.toFixed(1) : '---.-'
    const sig = `${theme}|${reading.powered ? 1 : 0}|${uab}|${ubc}|${uca}`
    if (sig === lastSig) return
    lastSig = sig

    const w = logicalW
    const h = logicalH
    ctx.save()
    ctx.setTransform(scale, 0, 0, scale, 0, 0)

    const dark = theme === 'dark'
    // Matte control fascia background matching `virtual` upper instrument shelf
    ctx.fillStyle = dark ? '#1d242c' : '#e6eaee'
    ctx.fillRect(0, 0, w, h)

    // Subtle bottom/top divider lines
    ctx.fillStyle = dark ? '#2d3743' : '#c5cdd6'
    ctx.fillRect(0, 0, w, 3)
    ctx.fillRect(0, h - 3, w, 3)

    // Module dividers (5 crisp sub-panels across full cabinet width)
    const drawModuleFrame = (x: number, mw: number, label: string): void => {
      ctx.fillStyle = dark ? '#242d37' : '#f4f6f8'
      ctx.fillRect(x, 12, mw, h - 24)
      ctx.strokeStyle = dark ? '#3c4957' : '#b7c1cb'
      ctx.lineWidth = 1.6
      ctx.strokeRect(x, 12, mw, h - 24)
      drawScrewDot(ctx, x + 9, 21, 2.8, dark)
      drawScrewDot(ctx, x + mw - 9, 21, 2.8, dark)
      drawScrewDot(ctx, x + 9, h - 21, 2.8, dark)
      drawScrewDot(ctx, x + mw - 9, h - 21, 2.8, dark)
      ctx.fillStyle = dark ? '#cbd5e1' : '#334155'
      ctx.font = '600 13px "Noto Sans SC Variable", "Microsoft YaHei UI", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, x + mw / 2, 26)
    }

    // 1. Left: Three-Phase Supply Indicator Panel (faceted jewel lenses + chrome collars)
    drawModuleFrame(18, 178, '三相电源指示')
    const phases: readonly { label: string; lit: string; dim: string; cx: number }[] = [
      { label: 'L1', lit: '#facc15', dim: '#4d4623', cx: 60 },
      { label: 'L2', lit: '#22c55e', dim: '#1c3e27', cx: 107 },
      { label: 'L3', lit: '#ef4444', dim: '#482022', cx: 154 },
    ]
    for (const ph of phases) {
      if (reading.powered) {
        const glow = ctx.createRadialGradient(ph.cx, 58, 2, ph.cx, 58, 18)
        glow.addColorStop(0, `${ph.lit}cc`)
        glow.addColorStop(1, `${ph.lit}00`)
        ctx.fillStyle = glow
        ctx.beginPath()
        ctx.arc(ph.cx, 58, 18, 0, Math.PI * 2)
        ctx.fill()
      }
      // Outer metallic bezel collar
      ctx.beginPath()
      ctx.arc(ph.cx, 58, 11.2, 0, Math.PI * 2)
      ctx.fillStyle = dark ? '#475569' : '#94a3b8'
      ctx.fill()
      // Lens body
      ctx.beginPath()
      ctx.arc(ph.cx, 58, 8.8, 0, Math.PI * 2)
      ctx.fillStyle = reading.powered ? ph.lit : ph.dim
      ctx.fill()
      ctx.lineWidth = 1.4
      ctx.strokeStyle = dark ? '#0f172a' : '#475569'
      ctx.stroke()
      // Specular glass highlight dot
      ctx.beginPath()
      ctx.arc(ph.cx - 3, 55, 2.5, 0, Math.PI * 2)
      ctx.fillStyle = reading.powered ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.22)'
      ctx.fill()

      ctx.fillStyle = dark ? '#94a3b8' : '#475569'
      ctx.font = `600 12px ${SILKSCREEN_MONO_FONT}`
      ctx.textAlign = 'center'
      ctx.fillText(ph.label, ph.cx, 83)
    }

    // 2-4. Center: Three Recessed DSEG7 Digital Line Voltmeters (Uab / Ubc / Uca)
    const meters: readonly { x: number; title: string; value: string; num: number; unit: string }[] = [
      { x: 214, title: '交流电压表 · Uab', value: uab, num: reading.powered ? reading.uabV : 0, unit: 'V' },
      { x: 404, title: '交流电压表 · Ubc', value: ubc, num: reading.powered ? reading.ubcV : 0, unit: 'V' },
      { x: 594, title: '交流电压表 · Uca', value: uca, num: reading.powered ? reading.ucaV : 0, unit: 'V' },
    ]
    const dseg7Font = `'DSEG7 Classic', ${SILKSCREEN_MONO_FONT}`
    for (const m of meters) {
      drawModuleFrame(m.x, 174, m.title)
      // Recessed dark LCD window
      const lx = m.x + 16
      const ly = 37
      const lw = 142
      const lh = 44
      ctx.fillStyle = '#0d181c'
      ctx.fillRect(lx, ly, lw, lh)
      ctx.strokeStyle = dark ? '#475569' : '#64748b'
      ctx.lineWidth = 1.8
      ctx.strokeRect(lx, ly, lw, lh)
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)'
      ctx.lineWidth = 1
      ctx.strokeRect(lx + 2, ly + 2, lw - 4, lh - 4)

      // Faint ghosted 888.8 7-segment LCD underlay
      ctx.font = `700 22px ${dseg7Font}`
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = 'rgba(52, 211, 153, 0.11)'
      ctx.fillText('888.8', lx + lw - 26, ly + 18)

      // Live DSEG7 voltage value
      ctx.fillStyle = reading.powered ? '#34d399' : '#466068'
      ctx.fillText(m.value, lx + lw - 26, ly + 18)

      ctx.font = `600 12px ${SILKSCREEN_MONO_FONT}`
      ctx.fillStyle = reading.powered ? '#99f6e4' : '#5f767d'
      ctx.fillText(m.unit, lx + lw - 8, ly + 21)

      // Micro 14-segment voltage bargraph along bottom of LCD window
      const segs = 14
      const litSegs = Math.round(Math.max(0, Math.min(1, m.num / 450)) * segs)
      const bw = lw - 16
      const sw = (bw - (segs - 1) * 2) / segs
      for (let i = 0; i < segs; i++) {
        ctx.fillStyle = i < litSegs ? '#34d399' : 'rgba(52, 211, 153, 0.14)'
        ctx.fillRect(lx + 8 + i * (sw + 2), ly + lh - 8, sw, 4)
      }

      // Bottom micro legend
      ctx.font = `500 10.5px ${SILKSCREEN_MONO_FONT}`
      ctx.textAlign = 'center'
      ctx.fillStyle = '#64748b'
      ctx.fillText('TRUE RMS · 0-500 V', m.x + 87, 91)
    }

    // 5. Right: Frequency / DC Control & Safety Module
    drawModuleFrame(786, 220, '系统状态 · 50 Hz')
    ctx.fillStyle = reading.powered
      ? dark
        ? 'rgba(16, 185, 129, 0.2)'
        : 'rgba(16, 185, 129, 0.14)'
      : dark
        ? 'rgba(100, 116, 139, 0.2)'
        : 'rgba(100, 116, 139, 0.14)'
    ctx.fillRect(806, 41, 180, 26)
    ctx.strokeStyle = reading.powered ? '#10b981' : '#94a3b8'
    ctx.lineWidth = 1.2
    ctx.strokeRect(806, 41, 180, 26)
    ctx.beginPath()
    ctx.arc(822, 54, 4.5, 0, Math.PI * 2)
    ctx.fillStyle = reading.powered ? '#10b981' : '#64748b'
    ctx.fill()
    ctx.fillStyle = reading.powered ? (dark ? '#6ee7b7' : '#047857') : dark ? '#cbd5e1' : '#334155'
    ctx.font = '600 13px "Noto Sans SC Variable", "Microsoft YaHei UI", sans-serif'
    ctx.textAlign = 'left'
    ctx.fillText(reading.powered ? '主回路已上电 · 50.0 Hz' : '已断电 · 可安全接线', 834, 54)

    ctx.fillStyle = dark ? '#94a3b8' : '#64748b'
    ctx.font = '500 11.5px "Noto Sans SC Variable", "Microsoft YaHei UI", sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('操作规程：断电拆装 · 螺钉紧固', 896, 82)

    ctx.restore()
    texture.needsUpdate = true
  }

  scheduleCanvasTextureFontRedraw(texture, () => {
    lastSig = ''
    render(lastTheme, lastReading)
  })

  return {
    texture,
    render,
    dispose: () => texture.dispose(),
  }
}

export interface CabinetBenchHandle {
  readonly group: THREE.Group
  readonly topMesh: THREE.Mesh
  readonly woodMaterial: THREE.MeshStandardMaterial
  readonly motorPadMaterial: THREE.MeshStandardMaterial
  applyTheme(theme: ViewportTheme): void
  updateVoltages(reading: OverheadMeterReading): void
  setWoodTexture(tex: THREE.Texture): void
  dispose(): void
}

/**
 * Builds the left-bay Electrical & PLC Control Training Bench sharing the structural
 * precision & drawer/header form language of sister repo `Furina-he/virtual`, upgraded
 * with a CC0 pale oak veneer desktop and live 3-phase digital voltmeter fascia.
 *
 * Physical mounting invariants preserved verbatim:
 * - Tabletop top surface: `Y = 0.851 m` (motor feet + benchtop instruments stay flush)
 * - Backplane surface: `Z = -2.06 m`, DIN35 rails at `Y = 1.58 m / 1.24 m`
 * - Wire ducts fit cleanly below `Y = 1.94 m`; meter fascia sits at `Y = 1.98..2.09 m`
 */
export function buildCabinetTrainingBench(
  initialTheme: ViewportTheme,
  fallbackWoodTex: THREE.Texture | null,
  maxAnisotropy: number,
): CabinetBenchHandle {
  const group = new THREE.Group()
  group.name = 'PrecisionCabinetBench'

  const ownedGeos: THREE.BufferGeometry[] = []
  const ownedMats: THREE.Material[] = []
  const ownedTex: THREE.Texture[] = []

  const materials: Record<BatchBucket, THREE.MeshStandardMaterial> = {
    frame: new THREE.MeshStandardMaterial({
      color: '#485662',
      vertexColors: true,
      roughness: 0.54,
      metalness: 0.24,
    }),
    panel: new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.66,
      metalness: 0.08,
    }),
    metal: new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.30,
      metalness: 0.78,
    }),
    rubber: new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02,
    }),
  }
  ownedMats.push(materials.frame, materials.panel, materials.metal, materials.rubber)

  // Bevelled pale oak veneer desktop (top strictly at Y = 0.851m)
  const woodMaterial = new THREE.MeshStandardMaterial({
    color: '#efeae2',
    map: fallbackWoodTex ?? undefined,
    roughness: 0.78,
    metalness: 0.02,
  })
  ownedMats.push(woodMaterial)

  const topGeo = createRoundedTabletopGeometry(1.78, 0.038, 0.72, 0.011)
  ownedGeos.push(topGeo)
  const topMesh = new THREE.Mesh(topGeo, woodMaterial)
  topMesh.name = 'CabinetBench_WoodTop'
  topMesh.position.set(0, 0.832, -1.78) // 0.832 + 0.019 = 0.851m exact!
  topMesh.castShadow = true
  topMesh.receiveShadow = true
  group.add(topMesh)

  // Motor anti-vibration bevelled rubber pad (flush on Y = 0.851m -> top Y = 0.857m)
  const motorPadMaterial = new THREE.MeshStandardMaterial({
    color: '#4e5b67',
    roughness: 0.88,
    metalness: 0.02,
  })
  ownedMats.push(motorPadMaterial)
  const motorPadGeo = createRoundedTabletopGeometry(0.44, 0.006, 0.29, 0.008)
  ownedGeos.push(motorPadGeo)
  const motorPad = new THREE.Mesh(motorPadGeo, motorPadMaterial)
  motorPad.name = 'CabinetBench_MotorPad'
  motorPad.position.set(0, 0.854, -1.76)
  motorPad.receiveShadow = true
  group.add(motorPad)

  // Batched static steel frame, legs, rubber feet, twin drawers, upper columns, header canopy
  const batch = new BenchStaticBatch()

  // Front & side light ABS tabletop edge inlay stripe (mirrors `virtual` bench worktop lip)
  batch.box('panel', [1.74, 0.008, 0.004], [0, 0.828, -1.419], '#f2f3f4')

  // Heavy under-desk welded steel chassis skirt
  batch.box('frame', [1.71, 0.044, 0.65], [0, 0.791, -1.78], '#c4ccd4')

  // 4 heavy 54x54mm steel legs + rounded rubber leveling feet resting cleanly on Y = 0
  for (const x of [-0.79, 0.79] as const) {
    for (const z of [-2.05, -1.51] as const) {
      batch.box('frame', [0.054, 0.742, 0.054], [x, 0.404, z], '#ffffff')
      batch.rounded('rubber', [0.068, 0.036, 0.068], 0.007, [x, 0.018, z], '#22272c')
    }
    // Side lower tie beam & upper support bearer
    batch.box('frame', [0.044, 0.052, 0.56], [x, 0.20, -1.78], '#f0f3f6')
    batch.box('frame', [0.044, 0.052, 0.62], [x, 0.766, -1.78], '#f0f3f6')
  }
  // Rear upper & lower crossbeams + recessed front lower tie rail
  batch.box('frame', [1.58, 0.064, 0.036], [0, 0.732, -2.065], '#e8edf2')
  batch.box('frame', [1.58, 0.044, 0.036], [0, 0.20, -2.05], '#e8edf2')
  batch.box('frame', [1.52, 0.032, 0.032], [0, 0.20, -1.62], '#e8edf2')
  // Recessed lower storage tray shelf
  batch.rounded('panel', [1.48, 0.020, 0.41], 0.004, [0, 0.222, -1.835], '#cfd6dd')

  // Twin symmetrical under-bench tool drawers (virtual-family signature silhouette!)
  batch.addUnderDrawer(-0.545, 0.688, -1.76, 0.37, 0.162, 0.56)
  batch.addUnderDrawer(0.545, 0.688, -1.76, 0.37, 0.162, 0.56)

  // Motor pad corner hex bolts
  for (const bx of [-0.195, 0.195] as const) {
    for (const bz of [-1.88, -1.64] as const) {
      batch.screw([bx, 0.858, bz], 0.0045, 'y')
    }
  }

  // Upper recessed training enclosure (wraps backplane Y = 0.851..1.98m, Z = -2.06m without clipping)
  // Rear outer steel shell
  batch.box('frame', [1.62, 1.38, 0.038], [0, 1.54, -2.105], '#e6ebf0')
  // Left & right rounded heavy vertical frame columns (Y = 0.851..2.235m)
  for (const x of [-0.79, 0.79] as const) {
    batch.rounded('frame', [0.062, 1.385, 0.245], 0.008, [x, 1.543, -1.99], '#ffffff')
    // Subtle front anodized vertical trim strip
    batch.box('metal', [0.008, 1.28, 0.006], [x > 0 ? x - 0.026 : x + 0.026, 1.51, -1.869], '#d0d9e1')
    // Side ventilation louvers near top/bottom of side columns
    const sideX = x > 0 ? x + 0.0315 : x - 0.0315
    for (let i = 0; i < 6; i++) {
      batch.box('rubber', [0.002, 0.008, 0.075], [sideX, 1.02 + i * 0.022, -1.99], '#252c33')
      batch.box('rubber', [0.002, 0.008, 0.075], [sideX, 1.88 + i * 0.022, -1.99], '#252c33')
    }
  }

  // Bottom steel sill strip flush on oak desktop
  batch.box('frame', [1.54, 0.028, 0.21], [0, 0.865, -2.00], '#d8e0e7')
  // Brushed aluminum horizontal hanging channel bars (bottom of backplane + below/above instrument fascia)
  for (const ry of [0.878, 1.974, 2.118] as const) {
    batch.box('metal', [1.518, 0.016, 0.034], [0, ry, -1.93], '#d5dde5')
    batch.box('rubber', [1.518, 0.004, 0.005], [0, ry + 0.004, -1.912], '#272d34')
    for (let i = 0; i < 8; i++) {
      batch.screw([-0.66 + i * (1.32 / 7), ry, -1.912], 0.0028, 'z')
    }
  }

  // Inner backing box behind the overhead 3-phase voltage meter fascia (Y = 1.98..2.112m)
  batch.box('panel', [1.52, 0.132, 0.14], [0, 2.046, -2.015], '#e4e8ec')

  // Top crowned header canopy beam (Y = 2.12..2.238m)
  batch.rounded('frame', [1.65, 0.122, 0.268], 0.008, [0, 2.182, -1.982], '#ffffff')
  // Overhead LED work-light fixture bar tucked under meter fascia (illuminates DIN35 panel cleanly)
  batch.box('frame', [1.04, 0.016, 0.034], [0, 1.964, -1.93], '#cdd5dd')

  ownedGeos.push(...batch.build(group, 'CabinetBench', materials))

  // Glowing overhead LED work-light diffuser strip
  const ledDiffuserMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: '#e4f6ff',
    emissiveIntensity: 1.25,
    roughness: 0.25,
  })
  ownedMats.push(ledDiffuserMat)
  const ledGeo = new THREE.BoxGeometry(0.98, 0.007, 0.020)
  ownedGeos.push(ledGeo)
  const ledMesh = new THREE.Mesh(ledGeo, ledDiffuserMat)
  ledMesh.position.set(0, 1.954, -1.93)
  group.add(ledMesh)

  // Top silkscreen header nameplate (`电气控制与 PLC 综合实训台`)
  const headerTexLight = createHeaderNameplateTexture(
    '电气控制与 PLC 综合实训台',
    'ELECTRICAL CONTROL & PLC TRAINING BENCH · AC 380 V / 50 Hz · DC 24 V',
    'PLC-SIM',
    'GB/T 4728 · IEC 61131-3',
    'light',
    maxAnisotropy,
  )
  const headerTexDark = createHeaderNameplateTexture(
    '电气控制与 PLC 综合实训台',
    'ELECTRICAL CONTROL & PLC TRAINING BENCH · AC 380 V / 50 Hz · DC 24 V',
    'PLC-SIM',
    'GB/T 4728 · IEC 61131-3',
    'dark',
    maxAnisotropy,
  )
  if (headerTexLight) ownedTex.push(headerTexLight)
  if (headerTexDark) ownedTex.push(headerTexDark)

  const headerPlateMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: (initialTheme === 'dark' ? headerTexDark : headerTexLight) ?? undefined,
    roughness: 0.62,
    metalness: 0.06,
  })
  ownedMats.push(headerPlateMat)
  const headerPlateGeo = new THREE.PlaneGeometry(1.50, 0.098)
  ownedGeos.push(headerPlateGeo)
  const headerPlate = new THREE.Mesh(headerPlateGeo, headerPlateMat)
  headerPlate.name = 'CabinetBench_HeaderNameplate'
  headerPlate.position.set(0, 2.182, -1.846)
  group.add(headerPlate)

  // Live 3-phase digital voltmeter fascia directly beneath the header canopy
  const fasciaCtrl = createOverheadMeterFasciaController(maxAnisotropy)
  const fasciaMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: fasciaCtrl.texture ?? undefined,
    roughness: 0.56,
    metalness: 0.05,
  })
  ownedMats.push(fasciaMat)
  const fasciaGeo = new THREE.PlaneGeometry(1.50, 0.126)
  ownedGeos.push(fasciaGeo)
  const fasciaMesh = new THREE.Mesh(fasciaGeo, fasciaMat)
  fasciaMesh.name = 'CabinetBench_LiveMeterFascia'
  fasciaMesh.position.set(0, 2.046, -1.943)
  group.add(fasciaMesh)

  let activeTheme: ViewportTheme = initialTheme
  let lastReading: OverheadMeterReading = { uabV: 0, ubcV: 0, ucaV: 0, powered: false }

  const applyTheme = (theme: ViewportTheme): void => {
    activeTheme = theme
    if (theme === 'dark') {
      materials.frame.color.set('#333e49')
      materials.panel.color.set('#47525e')
      materials.metal.color.set('#b8c4cf')
      materials.rubber.color.set('#22272d')
      woodMaterial.color.set('#6d655c')
      motorPadMaterial.color.set('#27313b')
      ledDiffuserMat.emissiveIntensity = 0.85
      headerPlateMat.map = headerTexDark ?? headerTexLight ?? null
    } else {
      materials.frame.color.set('#41505d')
      materials.panel.color.set('#f4f6f8')
      materials.metal.color.set('#dde4eb')
      materials.rubber.color.set('#2b3138')
      woodMaterial.color.set('#f0ebe3')
      motorPadMaterial.color.set('#556370')
      ledDiffuserMat.emissiveIntensity = 1.25
      headerPlateMat.map = headerTexLight ?? null
    }
    headerPlateMat.needsUpdate = true
    fasciaCtrl.render(activeTheme, lastReading)
  }

  applyTheme(initialTheme)

  return {
    group,
    topMesh,
    woodMaterial,
    motorPadMaterial,
    applyTheme,
    updateVoltages(reading: OverheadMeterReading) {
      lastReading = reading
      fasciaCtrl.render(activeTheme, reading)
    },
    setWoodTexture(tex: THREE.Texture) {
      woodMaterial.map = tex
      woodMaterial.needsUpdate = true
    },
    dispose() {
      for (const g of ownedGeos) g.dispose()
      for (const m of ownedMats) m.dispose()
      for (const t of ownedTex) t.dispose()
      fasciaCtrl.dispose()
    },
  }
}

export interface IslandBenchHandle {
  readonly group: THREE.Group
  readonly woodTop: THREE.Mesh
  readonly deckMesh: THREE.Mesh
  readonly woodMaterial: THREE.MeshStandardMaterial
  readonly deckMaterial: THREE.MeshStandardMaterial
  applyTheme(theme: ViewportTheme): void
  setWoodTexture(tex: THREE.Texture): void
  dispose(): void
}

/**
 * Builds the right-bay PLC Automation Process Island Bench matching the exact
 * `virtual`-family form language of the left cabinet bench:
 * - Bevelled pale oak veneer outer frame + brushed anodized aluminum edge trim
 * - Inset matte low-contrast tooling deck whose top sits STRICTLY at `Y = 0.860 m`
 *   (preserving all 20 automation scene placements & anti-under-table camera bounds)
 * - Heavy slate-gray steel legs, rubber leveling feet, twin front tool drawers,
 *   recessed lower shelf, and low-profile rear aluminum guard rail with silkscreen plate.
 */
export function buildAutomationIslandBench(
  initialTheme: ViewportTheme,
  fallbackWoodTex: THREE.Texture | null,
  maxAnisotropy: number,
): IslandBenchHandle {
  const group = new THREE.Group()
  group.name = 'PrecisionIslandBench'

  const cx = 2.35
  const cz = -1.59
  const ownedGeos: THREE.BufferGeometry[] = []
  const ownedMats: THREE.Material[] = []
  const ownedTex: THREE.Texture[] = []

  const materials: Record<BatchBucket, THREE.MeshStandardMaterial> = {
    frame: new THREE.MeshStandardMaterial({
      color: '#41505d',
      vertexColors: true,
      roughness: 0.54,
      metalness: 0.24,
    }),
    panel: new THREE.MeshStandardMaterial({
      color: '#f4f6f8',
      vertexColors: true,
      roughness: 0.66,
      metalness: 0.08,
    }),
    metal: new THREE.MeshStandardMaterial({
      color: '#dde4eb',
      vertexColors: true,
      roughness: 0.30,
      metalness: 0.78,
    }),
    rubber: new THREE.MeshStandardMaterial({
      color: '#2b3138',
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02,
    }),
  }
  ownedMats.push(materials.frame, materials.panel, materials.metal, materials.rubber)

  // Outer bevelled pale oak veneer tabletop (top at Y = 0.858m, 2mm step up to inset ESD mat at Y = 0.860m)
  const woodMaterial = new THREE.MeshStandardMaterial({
    color: '#f0ebe3',
    map: fallbackWoodTex ?? undefined,
    roughness: 0.78,
    metalness: 0.02,
  })
  ownedMats.push(woodMaterial)

  const woodTopGeo = createRoundedTabletopGeometry(1.98, 0.038, 1.08, 0.012)
  ownedGeos.push(woodTopGeo)
  const woodTop = new THREE.Mesh(woodTopGeo, woodMaterial)
  woodTop.name = 'IslandBench_WoodTop'
  woodTop.position.set(cx, 0.839, cz) // 0.839 + 0.019 = 0.858m
  woodTop.castShadow = true
  woodTop.receiveShadow = true
  group.add(woodTop)

  // Inset low-contrast matte ESD tooling plate (top STRICTLY at Y = 0.860m!)
  const deckMaterial = new THREE.MeshStandardMaterial({
    color: '#cfd6de',
    roughness: 0.86,
    metalness: 0.02,
  })
  ownedMats.push(deckMaterial)

  const deckGeo = createRoundedTabletopGeometry(1.80, 0.004, 0.90, 0.008)
  ownedGeos.push(deckGeo)
  const deckMesh = new THREE.Mesh(deckGeo, deckMaterial)
  deckMesh.name = 'IslandBench_ToolingDeck'
  deckMesh.position.set(cx, 0.858, cz) // 0.858 + 0.002 = 0.860m exact!
  deckMesh.receiveShadow = true
  group.add(deckMesh)

  const batch = new BenchStaticBatch()

  // Crisp perimeter light front edge inlay + brushed aluminum trim bars around the tabletop perimeter
  batch.box('metal', [1.94, 0.008, 0.004], [cx, 0.836, cz + 0.541], '#dce3ea')
  batch.box('metal', [1.94, 0.008, 0.004], [cx, 0.836, cz - 0.541], '#dce3ea')
  batch.box('metal', [0.004, 0.008, 1.04], [cx - 0.991, 0.836, cz], '#dce3ea')
  batch.box('metal', [0.004, 0.008, 1.04], [cx + 0.991, 0.836, cz], '#dce3ea')

  // Thin chamfered aluminum framing strips outlining the central ESD tooling deck
  batch.box('metal', [1.808, 0.0032, 0.007], [cx, 0.8584, cz + 0.453], '#c7d1db')
  batch.box('metal', [1.808, 0.0032, 0.007], [cx, 0.8584, cz - 0.453], '#c7d1db')
  batch.box('metal', [0.007, 0.0032, 0.912], [cx - 0.903, 0.8584, cz], '#c7d1db')
  batch.box('metal', [0.007, 0.0032, 0.912], [cx + 0.903, 0.8584, cz], '#c7d1db')
  // 8 recessed stainless fasteners around the tooling deck edge
  for (const fx of [cx - 0.87, cx, cx + 0.87] as const) {
    batch.screw([fx, 0.8602, cz + 0.43], 0.0038, 'y')
    batch.screw([fx, 0.8602, cz - 0.43], 0.0038, 'y')
  }

  // Heavy under-deck steel skirt chassis
  batch.box('frame', [1.90, 0.046, 0.98], [cx, 0.797, cz], '#c4ccd4')

  // 4 heavy 54x54mm slate steel legs + rounded rubber leveling feet resting on Y = 0
  for (const lx of [cx - 0.88, cx + 0.88] as const) {
    for (const lz of [cz - 0.45, cz + 0.45] as const) {
      batch.box('frame', [0.054, 0.748, 0.054], [lx, 0.408, lz], '#ffffff')
      batch.rounded('rubber', [0.068, 0.036, 0.068], 0.007, [lx, 0.018, lz], '#22272c')
    }
    batch.box('frame', [0.044, 0.050, 0.92], [lx, 0.20, cz], '#eef2f5')
    batch.box('frame', [0.044, 0.050, 0.92], [lx, 0.772, cz], '#eef2f5')
  }
  batch.box('frame', [1.76, 0.046, 0.040], [cx, 0.20, cz - 0.45], '#e8edf2')
  batch.box('frame', [1.76, 0.040, 0.036], [cx, 0.20, cz + 0.34], '#e8edf2')
  batch.box('frame', [1.76, 0.060, 0.036], [cx, 0.742, cz - 0.45], '#e8edf2')
  // Lower storage shelf
  batch.rounded('panel', [1.70, 0.022, 0.72], 0.004, [cx, 0.223, cz - 0.06], '#cfd6dd')

  // Twin symmetrical under-bench front drawers (facing +Z, echoing left cabinet bench!)
  batch.addUnderDrawer(cx - 0.56, 0.692, cz + 0.14, 0.40, 0.162, 0.62)
  batch.addUnderDrawer(cx + 0.56, 0.692, cz + 0.14, 0.40, 0.162, 0.62)

  // Low-profile rear anodized aluminum 40x40 guard rail + nameplate holder (stays below Y = 1.03m so zero 360° obstruction)
  // Twin inner posts at cx ± 0.58 frame the 1.10m centered nameplate cleanly without splitting the lettering.
  const railZ = cz - 0.505
  for (const gx of [cx - 0.90, cx - 0.58, cx + 0.58, cx + 0.90] as const) {
    batch.rounded('metal', [0.030, 0.168, 0.030], 0.004, [gx, 0.942, railZ], '#cbd5df')
    batch.box('rubber', [0.032, 0.008, 0.032], [gx, 1.028, railZ], '#22272c')
    batch.box('frame', [0.044, 0.010, 0.044], [gx, 0.863, railZ], '#9ba7b4')
  }
  batch.rounded('metal', [1.84, 0.028, 0.024], 0.003, [cx, 1.008, railZ], '#d6dfe7')
  batch.box('frame', [1.14, 0.072, 0.016], [cx, 0.958, railZ + 0.004], '#e2e8ee')

  ownedGeos.push(...batch.build(group, 'IslandBench', materials))

  // Low rear rail silkscreen nameplate (sits proudly in front of its backing bar)
  const plateLight = createHeaderNameplateTexture(
    'PLC 自动化工艺实训岛台',
    'AUTOMATION PROCESS BAY · DC 24 V I/O · IEC 61131-3',
    'BAY-02',
    '20 SCENES',
    'light',
    maxAnisotropy,
  )
  const plateDark = createHeaderNameplateTexture(
    'PLC 自动化工艺实训岛台',
    'AUTOMATION PROCESS BAY · DC 24 V I/O · IEC 61131-3',
    'BAY-02',
    '20 SCENES',
    'dark',
    maxAnisotropy,
  )
  if (plateLight) ownedTex.push(plateLight)
  if (plateDark) ownedTex.push(plateDark)

  const plateMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: (initialTheme === 'dark' ? plateDark : plateLight) ?? undefined,
    roughness: 0.62,
    metalness: 0.06,
  })
  ownedMats.push(plateMat)
  const plateGeo = new THREE.PlaneGeometry(1.10, 0.064)
  ownedGeos.push(plateGeo)
  const plateMesh = new THREE.Mesh(plateGeo, plateMat)
  plateMesh.name = 'IslandBench_RearNameplate'
  plateMesh.position.set(cx, 0.958, railZ + 0.0135)
  group.add(plateMesh)

  const applyTheme = (theme: ViewportTheme): void => {
    if (theme === 'dark') {
      materials.frame.color.set('#333e49')
      materials.panel.color.set('#47525e')
      materials.metal.color.set('#b8c4cf')
      materials.rubber.color.set('#22272d')
      woodMaterial.color.set('#6d655c')
      deckMaterial.color.set('#2b333c')
      plateMat.map = plateDark ?? plateLight ?? null
    } else {
      materials.frame.color.set('#41505d')
      materials.panel.color.set('#f4f6f8')
      materials.metal.color.set('#dde4eb')
      materials.rubber.color.set('#2b3138')
      woodMaterial.color.set('#f0ebe3')
      deckMaterial.color.set('#d2d9e0')
      plateMat.map = plateLight ?? null
    }
    plateMat.needsUpdate = true
  }

  applyTheme(initialTheme)

  return {
    group,
    woodTop,
    deckMesh,
    woodMaterial,
    deckMaterial,
    applyTheme,
    setWoodTexture(tex: THREE.Texture) {
      woodMaterial.map = tex
      woodMaterial.needsUpdate = true
    },
    dispose() {
      for (const g of ownedGeos) g.dispose()
      for (const m of ownedMats) m.dispose()
      for (const t of ownedTex) t.dispose()
    },
  }
}
