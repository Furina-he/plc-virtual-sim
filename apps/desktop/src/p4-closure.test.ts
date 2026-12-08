import { describe, expect, it } from 'vitest'
import { parsePlcAddress } from '@plc-sim/core'
import { createDefaultHmiProjectForScene } from '@plc-sim/hmi-studio'
import {
  BENCHMARK_AUTOMATION_SCENE_IDS,
  getBenchmarkSceneDefinition,
  getOfflineTemplateStSource,
} from '@plc-sim/sim-worker'
import {
  buildPlcOfflineTemplatePackage,
  DEVICE_PEDIA_CATALOG,
  extractAddressesFromTemplateCsv,
  INSTALLED_PEDIA_ASSET_IDS,
  isInternalLadderDialect,
} from '@plc-sim/training-packs'
import {
  buildProjectFromAutomationScene,
  mountedComponentsToViewportVisuals,
} from './labs/lab-layouts'

describe('P4 Full 20-Scene Templates, 38/38 Pedia Coverage & HMI Presets', () => {
  it('installs all 38/38 Device Pedia high-precision CAD models across all 4 families', () => {
    expect(DEVICE_PEDIA_CATALOG).toHaveLength(38)
    expect(INSTALLED_PEDIA_ASSET_IDS.size).toBe(38)
    for (const entry of DEVICE_PEDIA_CATALOG) {
      expect(INSTALLED_PEDIA_ASSET_IDS.has(entry.id), `Missing pedia model: ${entry.id}`).toBe(true)
    }
  })

  it('exports valid Siemens TIA Portal & Mitsubishi GX Works2 offline template packages for all 20 scenes × 2 profiles with 0 address errors', () => {
    expect(BENCHMARK_AUTOMATION_SCENE_IDS).toHaveLength(20)

    for (const sceneId of BENCHMARK_AUTOMATION_SCENE_IDS) {
      const def = getBenchmarkSceneDefinition(sceneId)!
      expect(def).not.toBeNull()

      for (const brand of ['SIEMENS', 'MITSUBISHI'] as const) {
        for (const targetProfile of ['SIMULATOR', 'PHYSICAL_PLC'] as const) {
          const pkg = buildPlcOfflineTemplatePackage({
            sceneId: def.id,
            title: def.title,
            brand,
            targetProfile,
            ports: def.ports,
            hmiBindings: def.hmiBindings,
            demoStSource: getOfflineTemplateStSource(def.id),
          })

          // Extract every logical/device address from exported CSV and validate round-trip through parsePlcAddress()
          const csvAddrs = extractAddressesFromTemplateCsv(brand, pkg.tagTableCsvFile.content)
          expect(csvAddrs).toHaveLength(def.ports.length + def.hmiBindings.length)

          const seenCanonical = new Set<string>()
          for (const rawAddr of csvAddrs) {
            const parsed = parsePlcAddress(brand, rawAddr, { targetProfile })
            expect(
              parsed.ok,
              `${sceneId}/${brand}/${targetProfile} invalid CSV address "${rawAddr}": ${!parsed.ok ? parsed.message : ''}`,
            ).toBe(true)
            if (parsed.ok) {
              // No physical onboard input overwrite warnings in PHYSICAL_PLC template!
              if (targetProfile === 'PHYSICAL_PLC') {
                expect(
                  parsed.address.warnings.filter(
                    (w) => w.code === 'physical_onboard_input_overwrite_risk',
                  ),
                  `${sceneId}/${brand} physical risk on ${rawAddr}`,
                ).toHaveLength(0)
              }
              // No duplicate addresses between DI/DO/AI/AO and HMI registers!
              expect(
                seenCanonical.has(parsed.address.canonical),
                `${sceneId}/${brand}/${targetProfile} duplicate address ${parsed.address.canonical}`,
              ).toBe(false)
              seenCanonical.add(parsed.address.canonical)
            }
          }

          // Program & checklist artifacts must be non-empty, brand-specific, and free of internal LADDER dialect
          expect(isInternalLadderDialect(pkg.programFile.content)).toBe(false)
          expect(pkg.programFile.content).not.toMatch(/\bEND_LADDER\b/)
          if (brand === 'SIEMENS') {
            const safeScene = def.id.replace(/[^A-Za-z0-9_]/g, '_')
            expect(pkg.programFile.filename.endsWith('.scl')).toBe(true)
            expect(pkg.programFile.content).toContain(`FUNCTION_BLOCK "FB_${safeScene}"`)
            expect(pkg.programFile.content).toContain(`DATA_BLOCK "DB_${safeScene}"`)
            expect(pkg.programFile.content).toContain('ORGANIZATION_BLOCK "Main"')
            expect(pkg.programFile.content).toContain(`"DB_${safeScene}"(`)
            // Verify real UNCOMMENTED executable SCL statements inside FUNCTION_BLOCK BEGIN..END_FUNCTION_BLOCK
            const fbMatch = /FUNCTION_BLOCK[\s\S]*?BEGIN([\s\S]*?)END_FUNCTION_BLOCK/.exec(
              pkg.programFile.content,
            )
            expect(fbMatch).not.toBeNull()
            const executableSclLines = (fbMatch?.[1] ?? '')
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter((l) => l.length > 0 && !l.startsWith('//'))
            expect(executableSclLines.some((l) => l.includes(':='))).toBe(true)
            expect(executableSclLines.length).toBeGreaterThanOrEqual(4)
            expect(pkg.setupChecklistFile.content).toContain('PUT/GET')
            expect(pkg.setupChecklistFile.content).toContain('Process image')
            if (targetProfile === 'PHYSICAL_PLC') {
              expect(pkg.setupChecklistFile.content).toContain('%I10.0+')
            }
          } else {
            expect(pkg.programFile.filename.endsWith('.st')).toBe(true)
            expect(pkg.programFile.content).not.toMatch(/(^|\r?\n)\s*LADDER\b/)
            expect(pkg.programFile.content).toContain('PROGRAM Main')
            expect(pkg.programFile.content).toContain('END_PROGRAM')
            const executableStLines = pkg.programFile.content
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter((l) => l.length > 0 && !l.startsWith('(*'))
            expect(executableStLines.some((l) => l.includes(':='))).toBe(true)
            expect(pkg.setupChecklistFile.content).toContain('八进制')
            if (targetProfile === 'PHYSICAL_PLC') {
              expect(pkg.setupChecklistFile.content).toContain('SLMP')
            }
          }
        }
      }
    }
  })

  it('builds dedicated HMI trend-chart presets for A-14 (reactor) and A-15 (constant-pressure water) and mounts valid 3D hardware for all 20 scenes', () => {
    for (const sceneId of ['A-14', 'A-15'] as const) {
      const hmi = createDefaultHmiProjectForScene(sceneId)
      expect(hmi.screens.length).toBeGreaterThanOrEqual(2)
      const allWidgets = hmi.screens.flatMap((s) => s.widgets)
      expect(allWidgets.some((w) => w.kind === 'trend_chart')).toBe(true)
      expect(allWidgets.some((w) => w.kind === 'alarm_banner')).toBe(true)
    }

    for (const sceneId of BENCHMARK_AUTOMATION_SCENE_IDS) {
      const proj = buildProjectFromAutomationScene(sceneId)
      const visuals = mountedComponentsToViewportVisuals(proj.components)
      expect(visuals.length).toBeGreaterThanOrEqual(3)
      expect(visuals.every((v) => v.glbUrl.startsWith('/assets/cabinet/'))).toBe(true)
    }
  })
})
