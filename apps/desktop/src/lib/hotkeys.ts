import { useEffect } from 'react'
import {
  HotkeysProvider,
  useHotkeys,
  useHotkeysContext,
  type HotkeyCallback,
  type Options,
} from 'react-hotkeys-hook'

export type HotkeyScope = 'global' | 'workbench-3d' | 'schematic' | 'ladder' | 'modal'

export const INITIAL_HOTKEY_SCOPES: readonly HotkeyScope[] = ['global', 'workbench-3d']

/**
 * Single source of truth for desktop keyboard shortcuts displayed in Tooltips,
 * Kbd badges, and the Command Palette.
 */
export const WORKBENCH_HOTKEY_MAP = {
  commandPalette: { keys: 'mod+k', display: 'Ctrl+K', label: '全局命令面板' },
  undo: { keys: 'mod+z', display: 'Ctrl+Z', label: '撤销' },
  redo: { keys: 'mod+y, mod+shift+z', display: 'Ctrl+Y', label: '重做' },
  toolSelect: { keys: 'v', display: 'V', label: '选择与操控' },
  toolWire: { keys: 'w', display: 'W', label: '布线' },
  toolScrewdriver: { keys: 's', display: 'S', label: '绝缘螺丝刀' },
  toolCutter: { keys: 'x', display: 'X', label: '斜口剪线钳' },
  toolProbe: { keys: 't', display: 'T', label: '低压验电笔' },
  openMeter: { keys: 'm', display: 'M', label: '万用表与检测' },
  quickTighten: { keys: 'e', display: 'E', label: '快捷紧固端子' },
  cameraCabinet: { keys: '1', display: '1', label: '控制柜正视' },
  cameraMotor: { keys: '2', display: '2', label: '电机接线盒' },
  cameraIsland: { keys: '3', display: '3', label: '工艺岛台' },
  cameraRoam: { keys: '4', display: '4', label: '实训室漫游' },
  exitFocusOrCancel: { keys: 'escape', display: 'Esc', label: '取消起点 / 退出聚焦' },
  pediaResetView: { keys: 'r', display: 'R', label: '复位视角' },
  ladderContactOpen: { keys: 'f2', display: 'F2', label: '常开触点' },
  ladderContactClosed: { keys: 'f3', display: 'F3', label: '常闭触点' },
  ladderContactRising: { keys: 'shift+f2', display: 'Shift+F2', label: '上升沿触点' },
  ladderContactFalling: { keys: 'shift+f3', display: 'Shift+F3', label: '下降沿触点' },
  ladderCoilNormal: { keys: 'f6', display: 'F6', label: '普通线圈' },
  ladderCoilSet: { keys: 'shift+f6', display: 'Shift+F6', label: '置位线圈' },
  ladderCoilReset: { keys: 'alt+f6', display: 'Alt+F6', label: '复位线圈' },
  ladderBranch: { keys: 'f7', display: 'F7', label: '并联分支' },
  ladderAddRung: { keys: 'f8', display: 'F8', label: '添加网络' },
  ladderDelete: { keys: 'delete, backspace', display: 'Del', label: '删除元素' },
} as const

export { HotkeysProvider, useHotkeys, useHotkeysContext }

const TEXT_OR_MENU_ROLES = new Set([
  'textbox',
  'searchbox',
  'spinbutton',
  'combobox',
  'option',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
])

function shouldIgnoreHotkeyTarget(
  event: KeyboardEvent,
  enableOnFormTags: Options['enableOnFormTags'],
  enableOnContentEditable: boolean | undefined,
): boolean {
  const target = event.target
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable && !enableOnContentEditable) return true
  if (enableOnFormTags === true) return false

  const tag = target.tagName.toLowerCase()
  const role = (target.getAttribute('role') ?? '').toLowerCase()
  const isFormTag = tag === 'input' || tag === 'textarea' || tag === 'select'
  const isTextOrMenuRole = TEXT_OR_MENU_ROLES.has(role)

  // Note: Radix `ToggleGroup type="single"` renders `<button role="radio">`.
  // `react-hotkeys-hook` v5 includes `"radio"` in its built-in form roles list,
  // which would wrongly suppress 1/2/3/4, V/W/S/X/T, M, Esc, and Ctrl+Z after
  // clicking any toolbar or camera-preset pill. Only real form/text/menu controls
  // suppress scoped hotkeys unless explicitly whitelisted via `enableOnFormTags`.
  if (!isFormTag && !isTextOrMenuRole) return false

  if (Array.isArray(enableOnFormTags)) {
    const allowed = enableOnFormTags.map((t) => String(t).toLowerCase())
    if (allowed.includes(tag) || (role && allowed.includes(role))) {
      return false
    }
  }
  return true
}

export function useScopedHotkey(
  keys: string | readonly string[],
  scope: HotkeyScope,
  callback: HotkeyCallback,
  options: Omit<Options, 'scopes'> = {},
  dependencies?: readonly unknown[],
): void {
  const {
    enableOnFormTags = false,
    enableOnContentEditable = false,
    ignoreEventWhen,
    ...restOptions
  } = options

  useHotkeys(
    keys,
    callback,
    {
      preventDefault: true,
      ...restOptions,
      // Let our targeted `ignoreEventWhen` distinguish real inputs/menus from
      // Radix `<button role="radio">` toggle buttons.
      enableOnFormTags: true,
      enableOnContentEditable,
      ignoreEventWhen: (event) => {
        if (shouldIgnoreHotkeyTarget(event, enableOnFormTags, enableOnContentEditable)) {
          return true
        }
        return Boolean(ignoreEventWhen?.(event))
      },
      scopes: [scope],
    },
    dependencies ? [...dependencies] : undefined,
  )
}

let activeModalIsolationCount = 0
let activeLadderScopeCount = 0
let pendingModalScopeRestoreTimer: ReturnType<typeof setTimeout> | null = null

/**
 * Activates the `ladder` hotkey scope while `LadderEditorView` is focused/active,
 * keeping `F2/F3/F6/Delete/Ctrl+Z/Ctrl+Y` isolated from the 3D workbench scope.
 */
export function useLadderHotkeyScope(active: boolean): void {
  const { enableScope, disableScope } = useHotkeysContext()

  useEffect(() => {
    if (!active) return
    activeLadderScopeCount += 1
    if (activeModalIsolationCount === 0) {
      enableScope('ladder')
    }
    return () => {
      activeLadderScopeCount = Math.max(0, activeLadderScopeCount - 1)
      if (activeLadderScopeCount === 0) {
        disableScope('ladder')
      }
    }
  }, [active, enableScope, disableScope])
}

/**
 * Activates the `modal` hotkey scope and disables `workbench-3d`, `schematic`, & `ladder`
 * while any modal Dialog / AlertDialog / CommandPalette is open.
 *
 * Ref-counted across nested/sibling modals and macrotask-deferred on release so
 * the exact `Escape` keydown event that closes a Radix Dialog finishes bubbling
 * past `document` and `window` before `workbench-3d` re-activates.
 */
export function useModalHotkeyIsolation(modalOpen: boolean): void {
  const { enableScope, disableScope } = useHotkeysContext()

  useEffect(() => {
    if (!modalOpen) return
    if (pendingModalScopeRestoreTimer !== null) {
      clearTimeout(pendingModalScopeRestoreTimer)
      pendingModalScopeRestoreTimer = null
    }
    activeModalIsolationCount += 1
    disableScope('workbench-3d')
    disableScope('schematic')
    disableScope('ladder')
    enableScope('modal')
    return () => {
      activeModalIsolationCount = Math.max(0, activeModalIsolationCount - 1)
      if (activeModalIsolationCount === 0) {
        pendingModalScopeRestoreTimer = setTimeout(() => {
          pendingModalScopeRestoreTimer = null
          if (activeModalIsolationCount === 0) {
            disableScope('modal')
            enableScope('workbench-3d')
            enableScope('schematic')
            if (activeLadderScopeCount > 0) {
              enableScope('ladder')
            }
          }
        }, 0)
      }
    }
  }, [modalOpen, enableScope, disableScope])
}
