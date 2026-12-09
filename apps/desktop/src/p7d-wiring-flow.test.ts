import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { evaluateWorkbenchGuidance } from './guidance/guidance-engine'
import { buildProjectFromStandardLab } from './labs/lab-layouts'
import { QUICK_TARGET_AUTO_OPEN_KEY, SHOW_3D_CONTROL_HINT_KEY, useWorkbenchStore } from './store/workbench-store'

describe('Phase P7d — 3D wiring UI flow & contextual micro-hints regressions', () => {
  it('honestly informs students about strict-mode wire prep prerequisite before crimping and updates once ready', () => {
    const { project } = buildProjectFromStandardLab('E-01', { includeReferenceWires: false })

    const unprepped = evaluateWorkbenchGuidance({
      project,
      constructionMode: 'strict',
      wirePrepState: 'raw',
      electricalEntryMode: 'guided',
    })
    expect(unprepped.heroAction.kind).toBe('wire')
    expect(unprepped.heroAction.detail).toContain('一键预制')
    expect(unprepped.heroAction.detail).toContain('规范施工档')

    const prepped = evaluateWorkbenchGuidance({
      project,
      constructionMode: 'strict',
      wirePrepState: 'crimped',
      electricalEntryMode: 'guided',
    })
    expect(prepped.heroAction.kind).toBe('wire')
    expect(prepped.heroAction.detail).toContain('备线已就绪')
  })

  it('defaults quickTargetAutoOpen to compact capsule (false) and show3dControlHint to true with toggleable setters', () => {
    expect(QUICK_TARGET_AUTO_OPEN_KEY).toBe('plc-sim-quick-target-full-auto-open-v2')
    expect(SHOW_3D_CONTROL_HINT_KEY).toBe('plc-sim-show-3d-control-hint-v1')

    const store = useWorkbenchStore.getState()
    expect(store.quickTargetAutoOpen).toBe(false)
    expect(store.show3dControlHint).toBe(true)

    store.setShow3dControlHint(false)
    expect(useWorkbenchStore.getState().show3dControlHint).toBe(false)
    store.setShow3dControlHint(true)
    expect(useWorkbenchStore.getState().show3dControlHint).toBe(true)
  })

  it('fixes SRC label leak, preserves start terminal on strict prep block, removes redundant left-dock schematic button, and wires single-bench mode', () => {
    const shellSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/WorkbenchShell.tsx'),
      'utf-8',
    )
    // No raw componentId fallback before designator lookup in onTerminalPick
    expect(shellSrc).toContain('evt.designator ??')
    expect(shellSrc).toContain('activeProject.components.find((c) => c.id === evt.componentId)?.designator')
    // Strict wire prep keeps prep strip visible while wireStartTerm is active and returns Promise<boolean>
    expect(shellSrc).toContain('showWirePrepStrip={activeTool === \'wire\' && !selectedWireObj}')
    expect(shellSrc).toContain('if (added && !keepStart) setWireStartTerm(null)')
    expect(shellSrc).toContain('if (added && !continuousWiring) setWireStartTerm(null)')
    // Single-bench bay mode & tight framing + focusTerminalPair wired
    expect(shellSrc).toContain('resolveStageBayMode(activeProject.sceneId, activeProject.wiringMode)')
    expect(shellSrc).toContain('vp.focusCabinetContent?.()')
    expect(shellSrc).toContain('viewportRef.current?.focusTerminalPair')
    // Redundant left-dock header schematic button removed
    expect(shellSrc).not.toContain('在底部宽幅坞展开/收起 GB/T 4728 交互原理图')
  })

  it('fixes start-terminal tooltip, non-occluding compact target dock, Escape in filter input, 3D I/O tag truncation, Toaster offset & Fit-to-View schematic', () => {
    const dockSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/workbench/QuickTargetWiringDock.tsx'),
      'utf-8',
    )
    expect(dockSrc).toContain('data-testid="quick-target-inline-prep"')
    expect(dockSrc).toContain('data-testid="quick-target-recommended-btn"')
    expect(dockSrc).toContain("if (e.key === 'Escape')")

    const overlaysSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/workbench/WorkbenchStageOverlays.tsx'),
      'utf-8',
    )
    expect(overlaysSrc).toContain('已选起点 · 点击终点或按 Esc 取消')
    expect(overlaysSrc).toContain('data-testid="stage-3d-control-hint"')
    expect(overlaysSrc).toContain('左拖平移 · 右拖旋转 · 滚轮缩放 · 双击聚焦')
    expect(overlaysSrc).toContain('WASD 移动 · 右拖环视 · Esc 退回')
    expect(overlaysSrc).not.toContain('max-w-[78px] truncate')
    expect(overlaysSrc).not.toContain('max-w-[270px]')

    const pediaSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/DevicePediaView.tsx'),
      'utf-8',
    )
    expect(pediaSrc).toContain('data-testid="pedia-3d-control-hint"')
    expect(pediaSrc).toContain('左拖旋转 · 右拖平移 · 滚轮缩放')

    const sonnerSrc = fs.readFileSync(path.resolve(__dirname, 'components/ui/sonner.tsx'), 'utf-8')
    const bottomOffsetMatch = sonnerSrc.match(
      /(?:DEFAULT_BOTTOM_OFFSET_PX\s*=\s*|offset=\{\{\s*bottom:\s*)(\d+)/,
    )
    expect(bottomOffsetMatch).not.toBeNull()
    expect(Number(bottomOffsetMatch![1])).toBeGreaterThanOrEqual(64)
    expect(sonnerSrc).toContain('bottomOffsetPx')
    expect(sonnerSrc).toContain('right: rightOffsetPx')
    expect(sonnerSrc).toContain('zIndex: 40')

    const bottomDockSrc = fs.readFileSync(
      path.resolve(__dirname, 'components/workbench/WorkbenchBottomDock.tsx'),
      'utf-8',
    )
    expect(bottomDockSrc).toMatch(/defaultFitMode="contain"/)
  })
})
