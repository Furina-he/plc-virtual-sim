import { describe, expect, it } from 'vitest'
import {
  CURRENT_PLCPROJ_SCHEMA_VERSION,
  migratePlcProject,
  type PlcProject,
} from '@plc-sim/core'
import {
  createDefaultHmiProjectForScene,
  createDefaultWidget,
  deserializeHmiProject,
  HMI_CANVAS_HEIGHT,
  HMI_CANVAS_WIDTH,
  HMI_WIDGET_CATALOG,
  HMI_WIDGET_KINDS,
  serializeHmiProject,
} from './index'

describe('Built-in 800x480 15-widget Industrial HMI Studio (F-403 / AC-5)', () => {
  it('provides all 15 standardized widget kinds and binds each cleanly to UPI.HMI_Registers', () => {
    expect(HMI_WIDGET_KINDS).toHaveLength(15)
    expect(HMI_WIDGET_CATALOG).toHaveLength(15)

    const widgets = HMI_WIDGET_KINDS.map((kind, idx) =>
      createDefaultWidget(kind, {
        id: `w_test_${idx}`,
        hmiRegisterIndex: idx,
        targetPlcAddress: `MW${20 + idx * 2}`,
      }),
    )

    expect(new Set(widgets.map((w) => w.kind)).size).toBe(15)
    for (let i = 0; i < widgets.length; i++) {
      expect(widgets[i]?.hmiRegisterIndex).toBe(i)
      expect(widgets[i]?.targetPlcAddress).toBe(`MW${20 + i * 2}`)
    }

    const customProject = {
      canvasWidth: HMI_CANVAS_WIDTH,
      canvasHeight: HMI_CANVAS_HEIGHT,
      activeScreenId: 'all15',
      screens: [{ id: 'all15', name: '全15控件验证屏', widgets }],
    }
    const json = serializeHmiProject(customProject)
    const restored = deserializeHmiProject(json)
    expect(restored.canvasWidth).toBe(800)
    expect(restored.canvasHeight).toBe(480)
    expect(restored.screens[0]?.widgets).toHaveLength(15)
  })

  it('ships dual-screen A-09 and A-10 HMI presets with lossless .plcproj roundtrip serialization', () => {
    for (const sceneId of ['A-09', 'A-10'] as const) {
      const hmi = createDefaultHmiProjectForScene(sceneId)
      expect(hmi.canvasWidth).toBe(800)
      expect(hmi.canvasHeight).toBe(480)
      expect(hmi.screens.length).toBeGreaterThanOrEqual(2)

      const allWidgets = hmi.screens.flatMap((s) => s.widgets)
      expect(allWidgets.some((w) => w.kind === 'trend_chart')).toBe(true)
      expect(allWidgets.some((w) => w.kind === 'analog_gauge')).toBe(true)
      expect(allWidgets.some((w) => w.kind === 'alarm_banner')).toBe(true)
      expect(allWidgets.some((w) => w.kind === 'screen_switch_button')).toBe(true)

      const project: PlcProject = {
        schemaVersion: CURRENT_PLCPROJ_SCHEMA_VERSION,
        projectId: `proj-${sceneId.toLowerCase()}`,
        name: `${sceneId} HMI 序列化测试`,
        sceneId,
        wiringMode: 'SOFT_IO_MAPPING',
        driver: 'BUILTIN_IEC',
        components: [],
        wires: [],
        ioMappings: [],
        faults: [],
        hmiProject: hmi,
      }

      const restored = migratePlcProject(JSON.parse(JSON.stringify(project)))
      expect(restored.hmiProject).toEqual(hmi)
    }
  })

  it('R7 P2-3: A-09 STF/STR toggle buttons have non-overlapping stacked-faceplate geometry preventing label truncation', () => {
    const hmi = createDefaultHmiProjectForScene('A-09')
    const main = hmi.screens[0]!
    const fwd = main.widgets.find((w) => w.id === 'w_a09_fwd')
    const rev = main.widgets.find((w) => w.id === 'w_a09_rev')
    const stop = main.widgets.find((w) => w.id === 'w_a09_stop')
    const grp = main.widgets.find((w) => w.id === 'w_a09_grp_cmd')

    expect(fwd).toBeDefined()
    expect(rev).toBeDefined()
    expect(stop).toBeDefined()
    expect(grp).toBeDefined()

    expect(fwd!.label).toBe('正转 STF')
    expect(rev!.label).toBe('反转 STR')
    expect(fwd!.width).toBeGreaterThanOrEqual(116)
    expect(rev!.width).toBeGreaterThanOrEqual(116)
    expect(fwd!.height).toBeGreaterThanOrEqual(46)
    expect(rev!.height).toBeGreaterThanOrEqual(46)
    // Non-overlapping horizontal placement inside the command group frame
    expect(fwd!.x + fwd!.width).toBeLessThan(rev!.x)
    expect(rev!.x + rev!.width).toBeLessThan(stop!.x)
    expect(stop!.x + stop!.width).toBeLessThanOrEqual(grp!.x + grp!.width)
  })
})
