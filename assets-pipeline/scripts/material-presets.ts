import type { Document, Material } from '@gltf-transform/core'

/**
 * Seven authoritative industrial PBR material presets (`DESIGN.md` Section 6.1).
 * Shared single source of truth between `process-assets.ts` (asset pipeline)
 * and `validate-assets.ts` (mechanical CI gate).
 */
export type MaterialPresetId =
  | 'industrial_plastic'
  | 'metal_frame'
  | 'copper_terminal'
  | 'rubber_insulation'
  | 'transparent_cover'
  | 'indicator_emitter'
  | 'nameplate_silkscreen'

export interface MaterialPresetSpec {
  readonly id: MaterialPresetId
  readonly labelZh: string
  readonly roughnessMin: number
  readonly roughnessMax: number
  readonly defaultRoughness: number
  readonly metalnessMin: number
  readonly metalnessMax: number
  readonly defaultMetalness: number
  /** Maximum linear luminance for untextured low-saturation light/white surfaces. */
  readonly maxNeutralLinearLuminance?: number
}

export const MATERIAL_PRESET_SPECS: Readonly<Record<MaterialPresetId, MaterialPresetSpec>> = {
  industrial_plastic: {
    id: 'industrial_plastic',
    labelZh: '工业塑料',
    roughnessMin: 0.65,
    roughnessMax: 0.75,
    defaultRoughness: 0.70,
    metalnessMin: 0.00,
    metalnessMax: 0.00,
    defaultMetalness: 0.00,
    // Prevents QF1 / FU1 / FU2 & white PA66 DIN housings from clipping under key light
    maxNeutralLinearLuminance: 0.40,
  },
  metal_frame: {
    id: 'metal_frame',
    labelZh: '金属机架',
    roughnessMin: 0.35,
    roughnessMax: 0.45,
    defaultRoughness: 0.40,
    metalnessMin: 0.70,
    metalnessMax: 0.85,
    defaultMetalness: 0.78,
  },
  copper_terminal: {
    id: 'copper_terminal',
    labelZh: '铜质端子',
    roughnessMin: 0.25,
    roughnessMax: 0.35,
    defaultRoughness: 0.29,
    metalnessMin: 0.85,
    metalnessMax: 0.95,
    defaultMetalness: 0.90,
  },
  rubber_insulation: {
    id: 'rubber_insulation',
    labelZh: '橡皮绝缘',
    roughnessMin: 0.82,
    roughnessMax: 0.88,
    defaultRoughness: 0.85,
    metalnessMin: 0.00,
    metalnessMax: 0.00,
    defaultMetalness: 0.00,
  },
  transparent_cover: {
    id: 'transparent_cover',
    labelZh: '透明罩 / 镜片',
    roughnessMin: 0.05,
    roughnessMax: 0.15,
    defaultRoughness: 0.10,
    metalnessMin: 0.00,
    metalnessMax: 0.00,
    defaultMetalness: 0.00,
  },
  indicator_emitter: {
    id: 'indicator_emitter',
    labelZh: '指示灯发光体',
    roughnessMin: 0.28,
    roughnessMax: 0.32,
    defaultRoughness: 0.30,
    metalnessMin: 0.00,
    metalnessMax: 0.00,
    defaultMetalness: 0.00,
  },
  nameplate_silkscreen: {
    id: 'nameplate_silkscreen',
    labelZh: '铭牌丝印',
    roughnessMin: 0.60,
    roughnessMax: 0.70,
    defaultRoughness: 0.65,
    metalnessMin: 0.00,
    metalnessMax: 0.00,
    defaultMetalness: 0.00,
  },
} as const

export const VALID_MATERIAL_PRESET_IDS: ReadonlySet<string> = new Set<MaterialPresetId>(
  Object.keys(MATERIAL_PRESET_SPECS) as MaterialPresetId[],
)

export const MATERIAL_PRESET_EXTRA_KEY = 'plcMaterialPreset' as const
export const MATERIAL_PIPELINE_VERSION = 'p7c-v1' as const

export interface ExplicitPresetRule {
  readonly assetStem?: string | RegExp
  readonly materialName: RegExp
  readonly preset: MaterialPresetId
  /** Optional linear baseColor RGBA override (e.g. converting transmission lenses cleanly). */
  readonly baseColorOverride?: readonly [number, number, number, number]
  readonly forceAlphaBlend?: boolean
}

/**
 * Explicit asset / material name -> preset mapping table (`DESIGN.md` Section 6.1).
 * Evaluated top-to-bottom before physical fallback heuristics.
 */
export const EXPLICIT_MATERIAL_PRESET_RULES: readonly ExplicitPresetRule[] = [
  {
    assetStem: /^fuse-rt18(?:-1p)?$/,
    materialName: /^fuse_link_logo_crimson$/i,
    preset: 'nameplate_silkscreen',
  },
  // Transparent lenses that previously used KHR_materials_transmission (stripped cleanly)
  {
    assetStem: /^traffic-(car|taxi)$/,
    materialName: /^clearlens$/i,
    preset: 'transparent_cover',
    baseColorOverride: [0.68, 0.74, 0.80, 0.42],
    forceAlphaBlend: true,
  },
  {
    assetStem: /^traffic-(car|taxi)$/,
    materialName: /^redlens$/i,
    preset: 'transparent_cover',
    baseColorOverride: [0.68, 0.06, 0.06, 0.72],
    forceAlphaBlend: true,
  },
  // Explicit device-specific transparent dust covers, pilot domes & LED windows
  { materialName: /^relay_clear_cover$/i, preset: 'transparent_cover', forceAlphaBlend: true },
  { materialName: /^pilot_lamp_emerald$/i, preset: 'transparent_cover', forceAlphaBlend: true },
  { materialName: /^beacon_lens_/i, preset: 'transparent_cover', forceAlphaBlend: true },
  { materialName: /^tach_led_window$/i, preset: 'transparent_cover', forceAlphaBlend: true },
  {
    assetStem: 'tool-voltage-pen',
    materialName: /orange|amber|polymer/i,
    preset: 'transparent_cover',
    forceAlphaBlend: true,
  },
  {
    assetStem: 'shaft-structure',
    materialName: /^concrete$/i,
    preset: 'transparent_cover',
    baseColorOverride: [0.64, 0.76, 0.86, 0.22],
    forceAlphaBlend: true,
  },
  {
    assetStem: 'stage-deck',
    materialName: /plywood|deck/i,
    preset: 'industrial_plastic',
    baseColorOverride: [0.032, 0.036, 0.044, 1.0],
  },
  {
    assetStem: 'gantry-frame',
    materialName: /truss|steel|alum/i,
    preset: 'metal_frame',
  },
  {
    assetStem: 'fountain-basin',
    materialName: /pool water/i,
    preset: 'transparent_cover',
    baseColorOverride: [0.12, 0.50, 0.72, 0.50],
    forceAlphaBlend: true,
  },
  {
    assetStem: 'fountain-basin',
    materialName: /pool light glow/i,
    preset: 'indicator_emitter',
  },
  {
    assetStem: 'fountain-basin',
    materialName: /coping|mosaic|concrete|plastic|gap/i,
    preset: 'industrial_plastic',
  },
  {
    assetStem: 'water-pump',
    materialName: /pump_|motor_|stub_|base_frame|steel/i,
    preset: 'metal_frame',
  },
  {
    assetStem: 'water-pump',
    materialName: /concrete|plinth/i,
    preset: 'industrial_plastic',
  },
  {
    assetStem: 'plating-tank',
    materialName: /vat|metal|trough|stainless/i,
    preset: 'metal_frame',
  },
  {
    assetStem: 'plating-basket',
    materialName: /steel|powdercoat|bronze|wire/i,
    preset: 'metal_frame',
  },
  {
    assetStem: 'optical-scanner',
    materialName: /scan window|dark red glass/i,
    preset: 'transparent_cover',
    baseColorOverride: [0.58, 0.04, 0.04, 0.78],
    forceAlphaBlend: true,
  },
  {
    assetStem: 'metal-workpiece',
    materialName: /.*/,
    preset: 'metal_frame',
  },
  {
    assetStem: 'rail-track',
    materialName: /concrete|sleeper/i,
    preset: 'industrial_plastic',
  },
  {
    assetStem: 'rail-track',
    materialName: /rubber/i,
    preset: 'rubber_insulation',
  },
  {
    assetStem: 'rail-track',
    materialName: /steel|iron/i,
    preset: 'metal_frame',
  },
  {
    assetStem: 'transfer-cart',
    materialName: /red|iron|steel|brass/i,
    preset: 'metal_frame',
  },
  {
    assetStem: 'buzzer-podium',
    materialName: /.*/,
    preset: 'industrial_plastic',
  },
  {
    assetStem: 'sorting-bin',
    materialName: /.*/,
    preset: 'industrial_plastic',
  },
  // Generic transparent glass / window / lens names
  { materialName: /(glass|window|lens|visor|clear_?cover|windshield|transparent)/i, preset: 'transparent_cover' },

  // Indicator emitters & LEDs
  { materialName: /^(emit__|led_|indicator_|lamp_emit|beacon_emit)/i, preset: 'indicator_emitter' },

  // Copper / brass terminals, leads & pins
  { materialName: /^relay_copper_pin$/i, preset: 'copper_terminal' },
  { materialName: /(copper|brass|bronze|gold|cu_|busbar)/i, preset: 'copper_terminal' },

  // Rubber insulation, tires, conveyor belts, seals, cable jackets
  { materialName: /(rubber|tire|tyre|belt|gasket|seal|hose|cable|wire|grip|boot|insul|mat_black_rubber|level_lead_insul)/i, preset: 'rubber_insulation' },
  { assetStem: 'conveyor-belt', materialName: /belt|dark|black/i, preset: 'rubber_insulation' },

  // Silkscreens, displays, screens, labels & logos
  { materialName: /(screen|display|lcd|label|logo|decal|silkscreen|sticker|sign|dial_face)/i, preset: 'nameplate_silkscreen' },
  { materialName: /^motor_nameplate$/i, preset: 'metal_frame' },

  // Explicit metallic hardware / shafts / housings / brackets
  {
    materialName: /^(motor_steel_shaft|beacon_stalk_alu|fx_din_metal|hmi_clamp_steel|tach_terminal_steel|tach_clamp_collar|valve_alu_body|pt100_stainless|rectifier_tinned_leads|cap_hex_nut|level_ss_float|level_ss_stem)$/i,
    preset: 'metal_frame',
  },
  {
    assetStem: 'surface-grinder',
    materialName: /^(dark_blue|dark_green|clear_grey|metal)$/i,
    preset: 'metal_frame',
  },
  {
    assetStem: 'surface-grinder',
    materialName: /^(split\.18|black|dark_grey|orange)/i,
    preset: 'industrial_plastic',
  },
  { materialName: /(steel|alum|alu_|iron|chrome|nickel|zinc|metal|galvan|stainless|titanium|shaft|rail|truss|gantry|bracket|screw|bolt|flange)/i, preset: 'metal_frame' },
  { materialName: /^motor_cast_enamel$/i, preset: 'metal_frame' },

  // Explicit industrial plastic DIN enclosures & device casings
  {
    materialName: /^(s7_|fx_charcoal|fx_slate|fx_accent|hmi_charcoal|hmi_rear|tach_front|tach_din|tach_setting|tach_rear|valve_solenoid|photo_diffuse|terminal_pa66|relay_test_latch|beacon_housing|rectifier_epoxy|motor_dark_trim|pt100_anodized|source_pwr_seal|cap_pbt_body)/i,
    preset: 'industrial_plastic',
  },
  { materialName: /(plastic|pa66|abs|poly|epoxy|housing|shell|bezel|cover|cap|body|casing|crate|carton|cardboard|box|wood|road|asphalt|concrete)/i, preset: 'industrial_plastic' },
]

const METALLIC_HEAVY_STEMS: ReadonlySet<string> = new Set([
  'sensor-inductive',
  'sensor-capacitive',
  'sensor-level',
  'sensor-pt100',
  'sensor-pressure',
  'sensor-encoder',
  'cylinder-double',
  'valve-5-2',
  'valve-water',
  'mixing-tank',
  'reactor-vessel',
  'gantry-frame',
  'shaft-structure',
  'feed-hopper',
  'water-tower',
  'water-reservoir',
  'water-pump',
  'surface-grinder',
  'pneumatic-pusher',
  'transfer-cart',
  'plating-tank',
  'plating-basket',
  'plating-hoist',
  'rail-track',
  'metal-workpiece',
])

const RUBBER_HEAVY_NAME_STEMS: ReadonlySet<string> = new Set([
  'traffic-car',
  'traffic-taxi',
  'traffic-intersection',
  'conveyor-belt',
])

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

export function linearLuminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function colorSaturation(r: number, g: number, b: number): number {
  const maxC = Math.max(r, g, b)
  const minC = Math.min(r, g, b)
  return maxC > 1e-4 ? (maxC - minC) / maxC : 0
}

/**
 * Classifies a glTF `Material` into one of the 7 canonical industrial presets.
 */
export function resolveMaterialPreset(
  assetStem: string,
  mat: Material,
): { readonly preset: MaterialPresetId; readonly matchedRule?: ExplicitPresetRule } {
  const name = mat.getName().trim()
  const base = mat.getBaseColorFactor()
  const [r, g, b, a] = [base[0]!, base[1]!, base[2]!, base[3]!]
  const emissive = mat.getEmissiveFactor()
  const emissivePeak = Math.max(emissive[0]!, emissive[1]!, emissive[2]!)
  const metallic = mat.getMetallicFactor()
  const hasTransmission = Boolean(mat.getExtension('KHR_materials_transmission'))
  const hasBaseTex = Boolean(mat.getBaseColorTexture())

  // 1. Explicit asset/material name rules
  for (const rule of EXPLICIT_MATERIAL_PRESET_RULES) {
    if (rule.assetStem !== undefined) {
      const ok =
        typeof rule.assetStem === 'string'
          ? rule.assetStem === assetStem
          : rule.assetStem.test(assetStem)
      if (!ok) continue
    }
    if (name && rule.materialName.test(name)) {
      return { preset: rule.preset, matchedRule: rule }
    }
  }

  // 2. Physical transmission or translucency -> transparent_cover
  if (hasTransmission || a < 0.94 || mat.getAlphaMode() === 'BLEND') {
    return { preset: 'transparent_cover' }
  }

  // 3. Emissive indicator material -> indicator_emitter
  if (emissivePeak > 0.15) {
    return { preset: 'indicator_emitter' }
  }

  // 4. Copper / brass warm high-metalness conductors -> copper_terminal
  const isWarmCopperHue = r > 0.36 && g > 0.12 && b < 0.28 && r > g * 1.08 && g > b * 1.15
  if (isWarmCopperHue && metallic >= 0.45) {
    return { preset: 'copper_terminal' }
  }

  // 5. General metallic hardware / brushed aluminum / stainless steel -> metal_frame
  if (metallic >= 0.34) {
    return { preset: 'metal_frame' }
  }

  // 6. Textured industrial graphics / instrument faces / decals -> nameplate_silkscreen
  if (hasBaseTex) {
    return { preset: 'nameplate_silkscreen' }
  }

  // 7. Dark rubberized surfaces on tire/conveyor/road assets -> rubber_insulation
  const lum = linearLuminance(r, g, b)
  const sat = colorSaturation(r, g, b)
  if (RUBBER_HEAVY_NAME_STEMS.has(assetStem) && lum < 0.08 && sat < 0.15) {
    return { preset: 'rubber_insulation' }
  }

  // 8. Neutral metallic-equipment bodies -> metal_frame
  if (METALLIC_HEAVY_STEMS.has(assetStem) && sat < 0.16 && lum >= 0.18) {
    return { preset: 'metal_frame' }
  }

  // 9. Default engineering enclosure polymer -> industrial_plastic
  return { preset: 'industrial_plastic' }
}

/**
 * Strips forbidden `KHR_materials_transmission` (and coupled volume/ior/specular extensions
 * that trigger extra FBO passes), writes `extras.plcMaterialPreset`, clamps roughness &
 * metalness strictly inside preset intervals, and caps white industrial plastic reflectance
 * to prevent strong-key-light blowout on `QF1 / FU1 / FU2` in Light and Dark themes.
 */
export function applyMaterialPresetsToDocument(
  doc: Document,
  assetStem: string,
): { readonly total: number; readonly strippedTransmission: number; readonly counts: Record<MaterialPresetId, number> } {
  const counts: Record<MaterialPresetId, number> = {
    industrial_plastic: 0,
    metal_frame: 0,
    copper_terminal: 0,
    rubber_insulation: 0,
    transparent_cover: 0,
    indicator_emitter: 0,
    nameplate_silkscreen: 0,
  }
  let strippedTransmission = 0
  let total = 0

  for (const mat of doc.getRoot().listMaterials()) {
    total += 1
    const hadTrans = Boolean(mat.getExtension('KHR_materials_transmission'))
    if (hadTrans) {
      mat.setExtension('KHR_materials_transmission', null)
      mat.setExtension('KHR_materials_volume', null)
      mat.setExtension('KHR_materials_ior', null)
      strippedTransmission += 1
    }

    const { preset, matchedRule } = resolveMaterialPreset(assetStem, mat)
    const spec = MATERIAL_PRESET_SPECS[preset]
    counts[preset] += 1

    if (matchedRule?.baseColorOverride) {
      mat.setBaseColorFactor([...matchedRule.baseColorOverride])
    } else if (hadTrans && mat.getBaseColorFactor()[3]! >= 0.95) {
      const f = mat.getBaseColorFactor()
      mat.setBaseColorFactor([f[0]!, f[1]!, f[2]!, 0.45])
      mat.setAlphaMode('BLEND')
      mat.setDoubleSided(true)
    }

    if (matchedRule?.forceAlphaBlend) {
      mat.setAlphaMode('BLEND')
      mat.setDoubleSided(true)
    }

    // Clamp white / pale neutral industrial plastic linear reflectance so DIN housings
    // (QF1 / FU1 / FU2) never blow out to solid white in studio key lighting or dark theme.
    if (
      preset === 'industrial_plastic' &&
      !mat.getBaseColorTexture() &&
      spec.maxNeutralLinearLuminance !== undefined
    ) {
      const f = mat.getBaseColorFactor()
      const r = f[0]!, g = f[1]!, b = f[2]!, a = f[3]!
      const sat = colorSaturation(r, g, b)
      const lum = linearLuminance(r, g, b)
      // Cap neutral white/light-gray PA66 cleanly to matte RAL 7035 (~0.35 linear lum -> sRGB ~#9da5ad)
      if (sat < 0.22 && lum > 0.36) {
        const targetLum = 0.35
        const scale = targetLum / lum
        mat.setBaseColorFactor([
          clamp(r * scale, 0, 1),
          clamp(g * scale, 0, 1),
          clamp(b * scale, 0, 1),
          a,
        ])
      } else if (lum > 0.58) {
        // Also gently tame neon/fluorescent saturated CAD raw colors (e.g. [0,1,0] or [1,1,0.2])
        const scale = 0.56 / lum
        mat.setBaseColorFactor([
          clamp(r * scale, 0, 1),
          clamp(g * scale, 0, 1),
          clamp(b * scale, 0, 1),
          a,
        ])
      }
    }

    // Preserve slight per-material roughness variation inside the canonical preset interval
    const curRough = mat.getRoughnessFactor()
    const nextRough = Number.isFinite(curRough)
      ? clamp(curRough, spec.roughnessMin, spec.roughnessMax)
      : spec.defaultRoughness
    const curMetal = mat.getMetallicFactor()
    const nextMetal = Number.isFinite(curMetal)
      ? clamp(curMetal, spec.metalnessMin, spec.metalnessMax)
      : spec.defaultMetalness

    mat.setRoughnessFactor(Math.round(nextRough * 1000) / 1000)
    mat.setMetallicFactor(Math.round(nextMetal * 1000) / 1000)

    const prevExtras = (mat.getExtras() ?? {}) as Record<string, unknown>
    mat.setExtras({
      ...prevExtras,
      [MATERIAL_PRESET_EXTRA_KEY]: preset,
    })
  }

  return { total, strippedTransmission, counts }
}

/**
 * Checks whether any unused `KHR_materials_transmission` extension object remains at document root
 * and disposes it so the exported GLB declares zero `extensionsUsed` entries for transmission.
 */
export function purgeTransmissionDocumentExtension(doc: Document): void {
  for (const ext of doc.getRoot().listExtensionsUsed()) {
    const name = ext.extensionName
    if (
      name === 'KHR_materials_transmission' ||
      name === 'KHR_materials_volume' ||
      name === 'KHR_materials_ior'
    ) {
      ext.dispose()
    }
  }
}

export function collectReferencedMaterials(doc: Document): Material[] {
  const seen = new Set<Material>()
  for (const scene of doc.getRoot().listScenes()) {
    const visit = (node: ReturnType<typeof scene.listChildren>[number]): void => {
      const mesh = node.getMesh()
      if (mesh) {
        for (const prim of mesh.listPrimitives()) {
          const mat = prim.getMaterial()
          if (mat) seen.add(mat)
        }
      }
      for (const child of node.listChildren()) visit(child)
    }
    for (const root of scene.listChildren()) visit(root)
  }
  return [...seen]
}
