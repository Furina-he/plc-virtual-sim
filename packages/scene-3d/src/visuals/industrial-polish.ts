import * as THREE from 'three'

export type VisualTheme = 'light' | 'dark'

export const SILKSCREEN_MONO_FONT =
  '"JetBrains Mono Variable", "Consolas", ui-monospace, monospace'
export const SILKSCREEN_SANS_FONT =
  '"Noto Sans SC Variable", "Microsoft YaHei UI", system-ui, sans-serif'

export function resolveSilkscreenAnisotropy(maxAnisotropy?: number): number {
  if (typeof maxAnisotropy !== 'number' || !Number.isFinite(maxAnisotropy)) {
    return 4
  }
  return Math.max(1, Math.min(8, Math.floor(maxAnisotropy)))
}

/**
 * Redraws a CanvasTexture once offline `@fontsource-variable/*` fonts settle via
 * `document.fonts.ready`, guarded against texture disposal to prevent stale uploads.
 */
export function scheduleCanvasTextureFontRedraw(
  tex: THREE.CanvasTexture,
  redraw: () => void,
): void {
  if (typeof document === 'undefined') return
  const fontSet = (document as Document & { fonts?: FontFaceSet }).fonts
  if (!fontSet || typeof fontSet.ready?.then !== 'function') return
  let textureDisposed = false
  const onDispose = (): void => {
    textureDisposed = true
  }
  tex.addEventListener('dispose', onDispose)
  void fontSet.ready
    .then(() => {
      if (textureDisposed) return
      redraw()
      tex.needsUpdate = true
    })
    .catch(() => {})
}

const isDomAvailable = (): boolean => typeof document !== 'undefined'

function makeCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
} | null {
  if (!isDomAvailable()) return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  return { canvas, ctx }
}

/**
 * Generates an industrial epoxy workshop floor texture with expansion joints,
 * subtle concrete aggregate speckle, and crisp anti-slip grid tiles.
 */
export function createEpoxyFloorTexture(theme: VisualTheme): THREE.CanvasTexture | null {
  const c = makeCanvas(512, 512)
  if (!c) return null
  const { canvas, ctx } = c

  const base = theme === 'dark' ? '#17222d' : '#d8e1e8'
  const tileAlt = theme === 'dark' ? '#1a2734' : '#dfe7ee'
  const joint = theme === 'dark' ? '#0e1720' : '#b7c5d1'
  const speckA = theme === 'dark' ? 'rgba(255,255,255,0.025)' : 'rgba(20,38,54,0.035)'
  const speckB = theme === 'dark' ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.22)'

  ctx.fillStyle = base
  ctx.fillRect(0, 0, 512, 512)

  // Subtle checkerboard epoxy slab variation (2x2 slabs per tile)
  ctx.fillStyle = tileAlt
  ctx.fillRect(0, 0, 256, 256)
  ctx.fillRect(256, 256, 256, 256)

  // Deterministic micro-speckle for realistic epoxy satin finish
  let seed = 1337
  const nextRand = (): number => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }
  for (let i = 0; i < 1400; i++) {
    const x = nextRand() * 512
    const y = nextRand() * 512
    const r = 0.8 + nextRand() * 1.6
    ctx.fillStyle = i % 2 === 0 ? speckA : speckB
    ctx.fillRect(x, y, r, r)
  }

  // Expansion joints
  ctx.strokeStyle = joint
  ctx.lineWidth = 2
  ctx.strokeRect(1, 1, 510, 510)
  ctx.beginPath()
  ctx.moveTo(256, 0)
  ctx.lineTo(256, 512)
  ctx.moveTo(0, 256)
  ctx.lineTo(512, 256)
  ctx.stroke()

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(7, 6)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/**
 * Generates a realistic RAL 7035 powder-coated perforated mounting backplane texture
 * for the electrical control cabinet.
 */
export function createPerforatedBackplaneTexture(theme: VisualTheme): THREE.CanvasTexture | null {
  const c = makeCanvas(256, 256)
  if (!c) return null
  const { canvas, ctx } = c

  ctx.fillStyle = theme === 'dark' ? '#243546' : '#e6edf2'
  ctx.fillRect(0, 0, 256, 256)

  // Subtle powder-coat metallic grain
  ctx.strokeStyle = theme === 'dark' ? 'rgba(255,255,255,0.035)' : 'rgba(15,45,65,0.04)'
  ctx.lineWidth = 1
  for (let y = 0; y < 256; y += 32) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(256, y)
    ctx.stroke()
  }
  for (let x = 0; x < 256; x += 32) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, 256)
    ctx.stroke()
  }

  // Industrial mounting perforation dots (16px pitch)
  const holeColor = theme === 'dark' ? '#14202b' : '#b8c7d4'
  const highlightColor = theme === 'dark' ? 'rgba(190,220,240,0.08)' : 'rgba(255,255,255,0.55)'
  for (let y = 8; y < 256; y += 16) {
    for (let x = 8; x < 256; x += 16) {
      ctx.fillStyle = highlightColor
      ctx.beginPath()
      ctx.arc(x + 0.7, y + 0.7, 2.1, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = holeColor
      ctx.beginPath()
      ctx.arc(x, y, 1.9, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(5, 4)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/**
 * Generates an anodized 40x40 T-slot aluminum extrusion profile texture
 * (inspired by real industrial workbench frames and Open-Industry-Project framing).
 */
export function createAluminumExtrusionTexture(theme: VisualTheme): THREE.CanvasTexture | null {
  const c = makeCanvas(128, 256)
  if (!c) return null
  const { canvas, ctx } = c

  const grad = ctx.createLinearGradient(0, 0, 128, 0)
  if (theme === 'dark') {
    grad.addColorStop(0, '#4b5f71')
    grad.addColorStop(0.24, '#70879b')
    grad.addColorStop(0.42, '#5a7084')
    grad.addColorStop(0.5, '#1b2631')
    grad.addColorStop(0.58, '#5a7084')
    grad.addColorStop(0.76, '#70879b')
    grad.addColorStop(1, '#435769')
  } else {
    grad.addColorStop(0, '#96a8b8')
    grad.addColorStop(0.24, '#cdd8e2')
    grad.addColorStop(0.42, '#aebfcd')
    grad.addColorStop(0.5, '#586c7e')
    grad.addColorStop(0.58, '#aebfcd')
    grad.addColorStop(0.76, '#cdd8e2')
    grad.addColorStop(1, '#8c9fb0')
  }
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 128, 256)

  // Center T-slot groove shadow
  ctx.fillStyle = theme === 'dark' ? '#121b24' : '#4a5d6e'
  ctx.fillRect(54, 0, 20, 256)
  ctx.fillStyle = theme === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.5)'
  ctx.fillRect(51, 0, 3, 256)
  ctx.fillRect(74, 0, 3, 256)

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(1, 3)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Generates an ESD anti-static industrial workbench mat texture.
 */
export function createEsdBenchMatTexture(theme: VisualTheme): THREE.CanvasTexture | null {
  const c = makeCanvas(512, 256)
  if (!c) return null
  const { canvas, ctx } = c

  ctx.fillStyle = theme === 'dark' ? '#1c313c' : '#9fb4c2'
  ctx.fillRect(0, 0, 512, 256)

  // Inner ESD mat zone
  ctx.fillStyle = theme === 'dark' ? '#233c48' : '#b7cad6'
  ctx.fillRect(10, 10, 492, 236)

  // Subtle calibration grid on ESD mat
  ctx.strokeStyle = theme === 'dark' ? 'rgba(130,210,226,0.08)' : 'rgba(15,61,76,0.09)'
  ctx.lineWidth = 1
  for (let x = 24; x < 492; x += 24) {
    ctx.beginPath()
    ctx.moveTo(x, 14)
    ctx.lineTo(x, 242)
    ctx.stroke()
  }
  for (let y = 24; y < 242; y += 24) {
    ctx.beginPath()
    ctx.moveTo(14, y)
    ctx.lineTo(498, y)
    ctx.stroke()
  }

  // Front edge bevel stripe
  ctx.fillStyle = theme === 'dark' ? '#0f222c' : '#586d7e'
  ctx.fillRect(0, 248, 512, 8)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/**
 * Generates a yellow/black industrial floor hazard safety border stripe texture.
 */
export function createSafetyStripeTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(128, 32)
  if (!c) return null
  const { canvas, ctx } = c

  ctx.fillStyle = '#eab308'
  ctx.fillRect(0, 0, 128, 32)
  ctx.fillStyle = '#1e293b'
  for (let x = -32; x < 160; x += 32) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x + 14, 0)
    ctx.lineTo(x + 30, 32)
    ctx.lineTo(x + 16, 32)
    ctx.closePath()
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.repeat.set(16, 1)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Generates a smooth radial soft contact-shadow texture so benches, islands,
 * motors, and Pedia pedestals sit grounded without harsh rectangular shadow planes.
 */
export function createRadialContactShadowTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(256, 256)
  if (!c) return null
  const { canvas, ctx } = c

  const grad = ctx.createRadialGradient(128, 128, 22, 128, 128, 124)
  grad.addColorStop(0, 'rgba(10, 24, 36, 0.85)')
  grad.addColorStop(0.58, 'rgba(10, 24, 36, 0.42)')
  grad.addColorStop(0.84, 'rgba(10, 24, 36, 0.12)')
  grad.addColorStop(1, 'rgba(10, 24, 36, 0.0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 256, 256)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Generates a soft rounded-rectangle ambient-occlusion contact shadow texture mounted
 * flush on the perforated cabinet backplane directly behind each DIN35 component
 * (`DESIGN.md` §6.2 — zero post-processing / SSAO).
 */
export function createSoftBackplaneShadowTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(128, 128)
  if (!c) return null
  const { canvas, ctx } = c

  ctx.clearRect(0, 0, 128, 128)
  // Layer soft inset rounded rectangles with radial feathering for natural box contact AO
  const layers = [
    { pad: 6, r: 22, alpha: 0.09 },
    { pad: 12, r: 18, alpha: 0.14 },
    { pad: 18, r: 14, alpha: 0.20 },
    { pad: 24, r: 10, alpha: 0.28 },
    { pad: 30, r: 8, alpha: 0.34 },
  ]
  for (const l of layers) {
    const x = l.pad
    const y = l.pad
    const w = 128 - l.pad * 2
    const h = 128 - l.pad * 2
    const rad = l.r
    ctx.fillStyle = `rgba(8, 16, 26, ${l.alpha})`
    ctx.beginPath()
    ctx.moveTo(x + rad, y)
    ctx.lineTo(x + w - rad, y)
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad)
    ctx.lineTo(x + w, y + h - rad)
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h)
    ctx.lineTo(x + rad, y + h)
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad)
    ctx.lineTo(x, y + rad)
    ctx.quadraticCurveTo(x, y, x + rad, y)
    ctx.closePath()
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Generates a smooth radial white additive glow sprite texture shared across all
 * lit `EMIT__*` indicators and automation signal LEDs (`DESIGN.md` §6.2 — zero Bloom).
 */
export function createIndicatorGlowTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(128, 128)
  if (!c) return null
  const { canvas, ctx } = c

  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62)
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.96)')
  grad.addColorStop(0.18, 'rgba(255, 255, 255, 0.72)')
  grad.addColorStop(0.42, 'rgba(255, 255, 255, 0.28)')
  grad.addColorStop(0.72, 'rgba(255, 255, 255, 0.08)')
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 128, 128)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Generates a high-DPI industrial faceplate silkscreen decal (brand strip, model code,
 * designator badge, IEC symbol micro-mark, and top/bottom terminal numbering) for DIN devices.
 */
export interface DeviceFaceplateSpec {
  readonly designator: string
  readonly engineKind: string
  readonly catalogId: string
  readonly widthM: number
  readonly heightM: number
  readonly maxAnisotropy?: number
}

function resolveFaceplateMeta(engineKind: string, catalogId: string): {
  readonly accent: string
  readonly bg: string
  readonly ink: string
  readonly modelCode: string
  readonly topPins: string
  readonly botPins: string
} {
  if (catalogId.startsWith('plc-s7')) {
    return {
      accent: '#009999',
      bg: '#232c35',
      ink: '#eef5f9',
      modelCode: 'SIMATIC S7-1214C',
      topPins: 'L+ M  I0.0..I0.7',
      botPins: 'Q0.0..Q0.7  24V',
    }
  }
  if (catalogId.startsWith('plc-fx')) {
    return {
      accent: '#cc1f2b',
      bg: '#283038',
      ink: '#f1f5f9',
      modelCode: 'MELSEC FX5U-32M',
      topPins: 'X000..X007  S/S',
      botPins: 'Y000..Y007  COM',
    }
  }
  switch (engineKind) {
    case 'MCB_3P':
      return {
        accent: '#006d7d',
        bg: '#d7dfe6',
        ink: '#020617',
        modelCode: 'DZ47-63  C16',
        topPins: '1/L1   3/L2   5/L3',
        botPins: '2/T1   4/T2   6/T3',
      }
    case 'FUSE':
      return {
        accent: '#b45309',
        bg: '#d9dfe5',
        ink: '#020617',
        modelCode: 'RT18-32X  10×38',
        topPins: '1   3   5',
        botPins: '2   4   6',
      }
    case 'CONTACTOR':
      return {
        accent: '#0f3d4c',
        bg: '#232e38',
        ink: '#eef5f8',
        modelCode: 'CJX2-1810  A1/A2 220V~',
        topPins: '1/L1  3/L2  5/L3  13NO 21NC',
        botPins: '2/T1  4/T2  6/T3  14NO 22NC',
      }
    case 'POWER_METER_3P':
      return {
        accent: '#0284c7',
        bg: '#162432',
        ink: '#e6f7fa',
        modelCode: 'PD194Z-9S4  3~ 380V',
        topPins: 'UA      UC',
        botPins: 'UB      UN',
      }
    case 'THERMAL_RELAY':
      return {
        accent: '#b91c1c',
        bg: '#222b34',
        ink: '#eef4f8',
        modelCode: 'JR36-20  4.5~7A',
        topPins: '2/T1  4/T2  6/T3',
        botPins: '95NC 96 | 97NO 98',
      }
    case 'TIMER_RELAY':
      return {
        accent: '#0369a1',
        bg: '#d6dfe6',
        ink: '#020617',
        modelCode: 'JSZ3A  A1/A2 ON/OFF',
        topPins: 'A1  A2  13  14  21  22',
        botPins: '55NC 56 | 67NO 68',
      }
    case 'RELAY':
      return {
        accent: '#006d7d',
        bg: '#d6dfe6',
        ink: '#020617',
        modelCode: 'MY4N-J  AC220V',
        topPins: '13  14  21  22',
        botPins: 'A1  A2  43  44',
      }
    case 'VFD':
      return {
        accent: '#0369a1',
        bg: '#162432',
        ink: '#e6f7fa',
        modelCode: 'SMV-G1  2.2kW 3~',
        topPins: 'R/L1  S/L2  T/L3',
        botPins: 'U  V  W | STF STR',
      }
    case 'DC_POWER_SUPPLY':
      return {
        accent: '#15803d',
        bg: '#d7dfe6',
        ink: '#020617',
        modelCode: 'DR-120-24  24V⎓',
        topPins: 'L   N   PE',
        botPins: '+V   +V   -V   -V',
      }
    case 'BRIDGE_RECTIFIER':
      return {
        accent: '#15803d',
        bg: '#d7dfe6',
        ink: '#020617',
        modelCode: 'BRIDGE-30A  AC/DC',
        topPins: 'AC1 (~)   AC2 (~)',
        botPins: '+DC         -DC',
      }
    case 'TRANSFORMER':
      return {
        accent: '#b45309',
        bg: '#26323d',
        ink: '#f1f5f9',
        modelCode: 'BK-100VA  380/24V',
        topPins: 'P1 (380V)   P2',
        botPins: 'S1 (24V~)   S2',
      }
    case 'THREE_PHASE_SOURCE':
      return {
        accent: '#dc2626',
        bg: '#1c2733',
        ink: '#f8fafc',
        modelCode: '3~ AC 380V 50Hz',
        topPins: 'L1    L2    L3',
        botPins: 'N          PE',
      }
    default:
      return {
        accent: '#00798c',
        bg: '#d7dfe6',
        ink: '#020617',
        modelCode: catalogId.toUpperCase(),
        topPins: '',
        botPins: '',
      }
  }
}

export function createDeviceFaceplateMesh(spec: DeviceFaceplateSpec): THREE.Mesh | null {
  // Only apply flush front silkscreen plates on rectangular DIN/panel modules;
  // leave open PCB/axial/cylindrical devices unobstructed so genuine 3D hardware shows cleanly.
  if (
    spec.engineKind === 'MOTOR_3P' ||
    spec.engineKind === 'PUSH_BUTTON' ||
    spec.engineKind === 'SELECTOR_SWITCH' ||
    spec.engineKind === 'INDICATOR_LAMP' ||
    spec.engineKind === 'LIMIT_SWITCH' ||
    spec.engineKind === 'TERMINAL_BLOCK' ||
    spec.engineKind === 'BRIDGE_RECTIFIER' ||
    spec.engineKind === 'RESISTOR'
  ) {
    return null
  }
  // 2x HiDPI canvas (512x320) for razor-sharp industrial silkscreen typography
  const c = makeCanvas(512, 320)
  if (!c) return null
  const { canvas, ctx } = c
  const meta = resolveFaceplateMeta(spec.engineKind, spec.catalogId)

  const paintFaceplate = (): void => {
    ctx.save()
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.clearRect(0, 0, 256, 160)

    // Plate background with chamfered metallic border
    ctx.fillStyle = meta.bg
    ctx.fillRect(0, 0, 256, 160)
    ctx.strokeStyle = 'rgba(120, 145, 165, 0.55)'
    ctx.lineWidth = 4
    ctx.strokeRect(2, 2, 252, 156)

    // Brand top accent bar
    ctx.fillStyle = meta.accent
    ctx.fillRect(4, 4, 248, 28)

    // Designator pill on accent bar
    ctx.fillStyle = '#ffffff'
    ctx.font = `700 17px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(spec.designator, 12, 19)

    // IEC certification mark on right
    ctx.fillStyle = 'rgba(255,255,255,0.88)'
    ctx.font = `600 11px ${SILKSCREEN_MONO_FONT}`
    ctx.textAlign = 'right'
    ctx.fillText('IEC 60947', 244, 19)

    // Top terminal silkscreen (high >= 4.5:1 physical ink contrast across both themes)
    const isLightPlate =
      meta.bg === '#d7dfe6' || meta.bg === '#d6dfe6' || meta.bg === '#d9dfe5'
    const drawCrispText = (text: string, x: number, y: number, font: string, maxWidth = 236): void => {
      ctx.font = font
      ctx.textAlign = 'center'
      ctx.fillStyle = meta.ink
      if (isLightPlate) {
        ctx.strokeStyle = meta.ink
        ctx.lineWidth = 0.75
        ctx.lineJoin = 'round'
        ctx.strokeText(text, x, y, maxWidth)
      }
      ctx.fillText(text, x, y, maxWidth)
    }

    if (meta.topPins) {
      drawCrispText(meta.topPins, 128, 52, `800 14px ${SILKSCREEN_MONO_FONT}`)
    }

    // Center model nameplate box
    ctx.fillStyle = isLightPlate ? 'rgba(15, 23, 42, 0.04)' : 'rgba(255, 255, 255, 0.08)'
    ctx.fillRect(14, 68, 228, 42)
    ctx.strokeStyle = meta.accent
    ctx.lineWidth = 2
    ctx.strokeRect(14, 68, 228, 42)

    drawCrispText(meta.modelCode, 128, 90, `800 17px ${SILKSCREEN_MONO_FONT}`, 218)

    // Bottom terminal silkscreen
    if (meta.botPins) {
      drawCrispText(meta.botPins, 128, 134, `800 14px ${SILKSCREEN_MONO_FONT}`)
    }

    ctx.restore()
  }

  paintFaceplate()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = resolveSilkscreenAnisotropy(spec.maxAnisotropy)
  scheduleCanvasTextureFontRedraw(tex, paintFaceplate)

  const plateW = Math.min(spec.widthM * 0.84, 0.092)
  const plateH = Math.min(spec.heightM * 0.34, 0.044)
  const geo = new THREE.PlaneGeometry(plateW, plateH)
  // Conforms strictly to `nameplate_silkscreen` preset (`DESIGN.md` §6.1: roughness 0.60–0.70, metalness 0.00)
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.70,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = `Faceplate_${spec.designator}`
  return mesh
}

/**
 * Adds ultra-subtle CAD crease edge lines (SolidWorks / Siemens NX style) to industrial
 * cabinet and pedia meshes so light enclosures retain razor-sharp readable silhouettes.
 * Returns the created line materials so callers can update opacity/color on theme changes.
 */
export function attachSubtleCadEdges(
  root: THREE.Object3D,
  theme: VisualTheme,
  options: { readonly thresholdAngle?: number; readonly maxMeshTris?: number } = {},
): THREE.LineBasicMaterial[] {
  const threshold = options.thresholdAngle ?? 36
  const maxTris = options.maxMeshTris ?? 14_000
  const lineMat = new THREE.LineBasicMaterial({
    color: theme === 'dark' ? '#8db7d4' : '#162c3d',
    transparent: true,
    opacity: theme === 'dark' ? 0.2 : 0.24,
    depthWrite: false,
  })

  const meshes: THREE.Mesh[] = []
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry && !obj.name.startsWith('Faceplate_')) {
      meshes.push(obj)
    }
  })

  let attachedAny = false
  for (const mesh of meshes) {
    const idx = mesh.geometry.getIndex()
    const pos = mesh.geometry.getAttribute('position')
    const triCount = Math.floor((idx ? idx.count : pos ? pos.count : 0) / 3)
    if (triCount <= 0 || triCount > maxTris) continue
    const edgesGeo = new THREE.EdgesGeometry(mesh.geometry, threshold)
    if (edgesGeo.attributes.position && edgesGeo.attributes.position.count > 0) {
      const segs = new THREE.LineSegments(edgesGeo, lineMat)
      segs.name = 'CadCreaseOverlay'
      segs.raycast = () => {} // Never interfere with picking raycasts
      mesh.add(segs)
      attachedAny = true
    } else {
      edgesGeo.dispose()
    }
  }

  if (!attachedAny) {
    lineMat.dispose()
    return []
  }
  return [lineMat]
}

export function updateCadEdgeTheme(mats: readonly THREE.LineBasicMaterial[], theme: VisualTheme): void {
  for (const m of mats) {
    m.color.set(theme === 'dark' ? '#8db7d4' : '#162c3d')
    m.opacity = theme === 'dark' ? 0.2 : 0.24
  }
}

/**
 * Shared geometries & materials for physical 3D recessed nickel-plated terminal screw posts
 * rendered at every `TERM__*` anchor on cabinet devices.
 */
export interface SharedTerminalPostAssets {
  readonly collarGeo: THREE.CylinderGeometry
  readonly screwGeo: THREE.CylinderGeometry
  readonly slotGeo: THREE.BoxGeometry
  readonly collarMat: THREE.MeshStandardMaterial
  readonly screwTightMat: THREE.MeshStandardMaterial
  readonly screwLooseMat: THREE.MeshStandardMaterial
  readonly slotMat: THREE.MeshStandardMaterial
  dispose(): void
}

export function createSharedTerminalPostAssets(): SharedTerminalPostAssets {
  const collarGeo = new THREE.CylinderGeometry(0.0038, 0.0042, 0.0034, 12)
  collarGeo.rotateX(Math.PI / 2)
  const screwGeo = new THREE.CylinderGeometry(0.0029, 0.0029, 0.0032, 12)
  screwGeo.rotateX(Math.PI / 2)
  const slotGeo = new THREE.BoxGeometry(0.0042, 0.0007, 0.0008)

  const collarMat = new THREE.MeshStandardMaterial({
    color: '#324454',
    roughness: 0.55,
    metalness: 0.25,
  })
  const screwTightMat = new THREE.MeshStandardMaterial({
    color: '#c9d5df',
    roughness: 0.26,
    metalness: 0.86,
  })
  const screwLooseMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    emissive: '#b45309',
    emissiveIntensity: 0.35,
    roughness: 0.32,
    metalness: 0.72,
  })
  const slotMat = new THREE.MeshStandardMaterial({
    color: '#16222c',
    roughness: 0.75,
    metalness: 0.2,
  })

  return {
    collarGeo,
    screwGeo,
    slotGeo,
    collarMat,
    screwTightMat,
    screwLooseMat,
    slotMat,
    dispose: () => {
      collarGeo.dispose()
      screwGeo.dispose()
      slotGeo.dispose()
      collarMat.dispose()
      screwTightMat.dispose()
      screwLooseMat.dispose()
      slotMat.dispose()
    },
  }
}

export interface TerminalPostHandle {
  readonly group: THREE.Group
  readonly screwAssembly: THREE.Group
  readonly screwMesh: THREE.Mesh
  setLoose(loose: boolean): void
}

export function createTerminalPostInstance(assets: SharedTerminalPostAssets): TerminalPostHandle {
  const group = new THREE.Group()
  group.name = 'PhysicalTerminalScrewPost'

  const collar = new THREE.Mesh(assets.collarGeo, assets.collarMat)
  collar.position.z = 0.0006
  collar.raycast = () => {}
  group.add(collar)

  const screwAssembly = new THREE.Group()
  const screwMesh = new THREE.Mesh(assets.screwGeo, assets.screwTightMat)
  screwMesh.position.z = 0.0018
  screwMesh.raycast = () => {}
  const slot = new THREE.Mesh(assets.slotGeo, assets.slotMat)
  slot.position.z = 0.0035
  slot.raycast = () => {}
  screwAssembly.add(screwMesh, slot)
  group.add(screwAssembly)

  return {
    group,
    screwAssembly,
    screwMesh,
    setLoose: (loose: boolean) => {
      // Back out screw visibly by 2.4mm and swap to amber highlight when unfastened
      screwAssembly.position.z = loose ? 0.0024 : 0
      screwAssembly.rotation.z = loose ? 0.65 : 0
      screwMesh.material = loose ? assets.screwLooseMat : assets.screwTightMat
    },
  }
}
