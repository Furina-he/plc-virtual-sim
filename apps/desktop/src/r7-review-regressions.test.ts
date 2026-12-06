import { describe, expect, it } from 'vitest'
import { validatePlcAddressForPort } from '@plc-sim/core'
import { computeSchematicSvgDimensions } from './components/workbench/InteractiveSchematicView'
import {
  buildTerminalSlots,
  resolveIoCardPlcStatus,
} from './components/workbench/IoMappingModal'
import { useWorkbenchStore } from './store/workbench-store'

describe('Phase R7 review regressions (P1/P2)', () => {
  it('P1-1 & P2-4: terminal slots canonicalize %I0.0 into I0.0 and port validator rejects IW64 on DI', () => {
    const slots = buildTerminalSlots('SIEMENS', 'SIMULATOR', ['%I0.0', 'I0.1', 'IW64'])
    expect(slots.inputs).toContain('I0.0')
    expect(slots.inputs).not.toContain('%I0.0')
    expect(slots.inputs.filter((a) => a === 'I0.0')).toHaveLength(1)

    const invalidDrop = validatePlcAddressForPort('SIEMENS', 'DI', 'IW64', {
      targetProfile: 'SIMULATOR',
    })
    expect(invalidDrop.ok).toBe(false)

    const validCanonical = validatePlcAddressForPort('SIEMENS', 'DI', '%I0.0', {
      targetProfile: 'SIMULATOR',
    })
    expect(validCanonical.ok).toBe(true)
    if (validCanonical.ok) {
      expect(validCanonical.address.canonical).toBe('I0.0')
    }
  })

  it('P1-2: switching to meter_fault preset or meter dock/drawer exits active wire tool into select', () => {
    const store = useWorkbenchStore.getState()
    store.openScene('E-01', '三相异步电动机点动与自锁控制', 'FULL_CABINET_WIRING', 'guided')
    expect(useWorkbenchStore.getState().activeTool).toBe('wire')

    // Switching from guided wiring preset to meter_fault must switch activeTool off 'wire'
    store.applyLayoutPreset('meter_fault')
    expect(useWorkbenchStore.getState().bottomDockOpen).toBe(true)
    expect(useWorkbenchStore.getState().bottomDockTab).toBe('meter')
    expect(useWorkbenchStore.getState().activeTool).toBe('select')

    // Returning to wiring preset in guided mode restores 'wire'
    store.applyLayoutPreset('wiring')
    expect(useWorkbenchStore.getState().activeTool).toBe('wire')

    // Directly opening bottom meter dock or right meter drawer also exits 'wire'
    store.openBottomDockTab('meter')
    expect(useWorkbenchStore.getState().activeTool).toBe('select')

    store.setActiveTool('wire')
    store.openDrawerTab('meter')
    expect(useWorkbenchStore.getState().activeTool).toBe('select')

    // Voltage probe tool ('probe') is preserved when opening meter drawer
    store.setActiveTool('probe')
    store.openDrawerTab('meter')
    expect(useWorkbenchStore.getState().activeTool).toBe('probe')
  })

  it('P1-3: I/O terminal card reflects external synced RUN/FAULT/STOP status even when builtin PLC is off', () => {
    expect(
      resolveIoCardPlcStatus({
        driver: 'SIEMENS_PLCSIM',
        bridgeState: 'PlcRunSynced',
        builtinPlcRunning: false,
      }),
    ).toMatchObject({ state: 'run', label: 'RUN' })

    expect(
      resolveIoCardPlcStatus({
        driver: 'MITSUBISHI_MC_TCP',
        bridgeState: 'PlcRunSynced',
        builtinPlcRunning: false,
      }),
    ).toMatchObject({ state: 'run', label: 'RUN' })

    expect(
      resolveIoCardPlcStatus({
        driver: 'SIEMENS_S7_TCP',
        bridgeState: 'BridgeReady',
        builtinPlcRunning: false,
      }),
    ).toMatchObject({ state: 'stop', label: 'STOP' })

    expect(
      resolveIoCardPlcStatus({
        driver: 'SIEMENS_S7_TCP',
        bridgeState: 'DisconnectedFrozen',
        builtinPlcRunning: false,
      }),
    ).toMatchObject({ state: 'fault', label: 'FAULT' })

    expect(
      resolveIoCardPlcStatus({
        driver: 'BUILTIN_IEC',
        bridgeState: 'Configured',
        builtinPlcRunning: true,
      }),
    ).toMatchObject({ state: 'run', label: 'RUN' })

    expect(
      resolveIoCardPlcStatus({
        driver: 'BUILTIN_IEC',
        bridgeState: 'Configured',
        builtinPlcRunning: false,
      }),
    ).toMatchObject({ state: 'stop', label: 'STOP' })
  })

  it('P2-1: bottom dock schematic defaults to legible fit-width scale keeping terminal labels >= 12px', () => {
    // Wide-short bottom dock in E-01 (1038px wide x 180px tall)
    const dockMetrics = computeSchematicSvgDimensions({
      containerWidth: 1038,
      containerHeight: 180,
      viewBoxWidth: 960,
      viewBoxHeight: 560,
      fitMode: 'auto',
      zoom: 1,
    })
    expect(dockMetrics.effectiveFitMode).toBe('width')
    expect(dockMetrics.renderedWidth).toBeGreaterThanOrEqual(1018)
    // `.gb-term-num` base SVG font-size is 11.5px -> effective screen size >= 12px
    expect(11.5 * dockMetrics.scale).toBeGreaterThanOrEqual(12)

    // Narrower dock with both sidebars open (772px wide x 180px tall) still holds >= 12px floor
    const narrowDockMetrics = computeSchematicSvgDimensions({
      containerWidth: 772,
      containerHeight: 180,
      viewBoxWidth: 960,
      viewBoxHeight: 560,
      fitMode: 'auto',
      zoom: 1,
    })
    expect(narrowDockMetrics.effectiveFitMode).toBe('width')
    expect(11.5 * narrowDockMetrics.scale).toBeGreaterThanOrEqual(12)

    // Full popout window (1280px x 620px) defaults to full-diagram contain
    const popoutMetrics = computeSchematicSvgDimensions({
      containerWidth: 1280,
      containerHeight: 620,
      viewBoxWidth: 960,
      viewBoxHeight: 560,
      fitMode: 'auto',
      zoom: 1,
    })
    expect(popoutMetrics.effectiveFitMode).toBe('contain')
    expect(popoutMetrics.renderedHeight).toBeLessThanOrEqual(620)
  })
})
