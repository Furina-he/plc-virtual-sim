import { useMemo, useRef, useState } from 'react'
import { isBenchmarkAutomationSceneId } from '@plc-sim/sim-worker'
import {
  AUTOMATION_SCENES,
  DEVICE_PEDIA_CATALOG,
  DEVICE_PEDIA_FAMILIES,
  ELECTRICAL_LABS,
  INSTALLED_PEDIA_ASSET_IDS,
  PLC_EDITOR_UNAVAILABLE_REASON,
  isPlcEditorOpenScene,
  type AutomationSceneCategory,
  type AutomationSceneDescriptor,
  type DevicePediaEntry,
  type DevicePediaFamilyDescriptor,
  type DevicePediaFamilyId,
  type ElectricalLabDescriptor,
} from '@plc-sim/training-packs'
import {
  Box,
  ChevronDown,
  ClipboardList,
  Clock,
  Compass,
  Cpu,
  Eye,
  FolderOpen,
  Gauge,
  Moon,
  Play,
  RotateCcw,
  Search,
  Sun,
  Wrench,
  X,
} from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useModalHotkeyIsolation } from '@/lib/hotkeys'
import { notify } from '@/lib/notify'
import {
  evaluateOnboardingPolicy,
  markOnboardingSurfaceDone,
  setGlobalOnboardingDisabled,
} from '@/lib/onboarding-policy'
import { cn } from '@/lib/utils'
import {
  makeSceneDraftKey,
  useWorkbenchStore,
  type ElectricalEntryMode,
  type SceneDraftSummary,
} from '@/store/workbench-store'
import { AppTitleBar } from './AppTitleBar'
import { CommandPalette } from './CommandPalette'
import {
  ElectricalSchematicPreview,
  PediaExplodePreview,
  PlcTopologyPreview,
} from './SchematicPreview'

type LauncherModule = 'pedia' | 'electrical' | 'plc'
type ElectricalSubTab = 'all' | 'basic' | 'advanced'
type PlcFilter = 'all' | AutomationSceneCategory
type PediaFilter = 'all' | DevicePediaFamilyId

type PreviewSheetTarget =
  | { readonly kind: 'electrical'; readonly lab: ElectricalLabDescriptor }
  | { readonly kind: 'plc'; readonly scene: AutomationSceneDescriptor }
  | { readonly kind: 'pedia_family'; readonly family: DevicePediaFamilyDescriptor }
  | null

interface LauncherHallProps {
  runtimeMode: string
  onOpenProjectFile(): Promise<void>
}

const ELECTRICAL_STAGE_GROUPS: readonly {
  readonly id: 'basic' | 'advanced'
  readonly label: string
  readonly description: string
  readonly ids: readonly string[]
}[] = [
  {
    id: 'basic',
    label: '第一阶段 · 基础启停与多点控制',
    description: '掌握三相主回路、自锁、点动、顺序启动与多地控制接线规范',
    ids: ['E-01', 'E-02', 'E-03', 'E-04'],
  },
  {
    id: 'advanced',
    label: '第二阶段 · 互锁保护、降压启动与制动',
    description: '掌握双重联锁正反转、过载保护整定、Y-△ 六线降压及直流能耗制动',
    ids: ['E-05', 'E-06', 'E-07', 'E-08'],
  },
]

const PLC_CATEGORY_GROUPS: readonly {
  readonly id: AutomationSceneCategory
  readonly tabLabel: string
  readonly groupTitle: string
}[] = [
  { id: 'logic', tabLabel: '逻辑', groupTitle: '逻辑与顺序控制' },
  { id: 'motion', tabLabel: '运动', groupTitle: '运动机构与自动化产线' },
  { id: 'process', tabLabel: '过程', groupTitle: '流体、热工与过程控制' },
  { id: 'hmi', tabLabel: '含 HMI', groupTitle: '触摸屏与变频器综合联调' },
]

function formatRuntimeModeLabel(mode: string): string {
  switch (mode) {
    case 'standard':
      return '离线教学桌面端'
    case 'mock':
      return '本地模拟联调'
    case 'browser-preview':
      return '浏览器预览'
    default:
      return '离线就绪'
  }
}

function formatEntryModeLabel(mode: ElectricalEntryMode | undefined): string {
  switch (mode) {
    case 'autonomous':
      return '自主接线'
    case 'demo':
      return '标准示范'
    case 'troubleshoot':
      return '排故练手'
    default:
      return '引导接线'
  }
}

function resolvePediaIdFromBomText(bomText: string): string | null {
  const upper = bomText.toUpperCase()
  if (upper.includes('QF')) return 'mcb-3p'
  if (upper.includes('FU')) return 'fuse-rt18'
  if (upper.includes('KM')) return 'contactor-ac'
  if (upper.includes('FR')) return 'thermal-relay-fr'
  if (upper.includes('KT')) return 'timer-kt'
  if (upper.includes('KA')) return 'relay-ka'
  if (upper.includes('SB')) return 'push-button-sb'
  if (upper.includes('SA')) return 'selector-switch-sa'
  if (upper.includes('SQ')) return 'limit-switch-sq'
  if (upper.includes('TC')) return 'transformer-tc'
  if (upper.includes('HL')) return 'alarm-seg7-beacon'
  if (upper.includes('M1') || upper.includes('M2') || bomText.includes('电机')) return 'motor-3ph'
  if (upper.includes('VFD') || bomText.includes('变频器')) return 'vfd-general'
  if (upper.includes('HMI') || bomText.includes('触摸屏')) return 'hmi-7inch'
  return null
}

function resolvePediaDevicesForScene(scene: AutomationSceneDescriptor): readonly DevicePediaEntry[] {
  const ids: string[] = ['plc-s7-1214c', 'plc-fx3u']
  if (scene.includesHmi) ids.push('hmi-7inch', 'vfd-general', 'motor-3ph')
  else if (scene.category === 'motion') ids.push('motor-3ph', 'cylinder-double', 'sensor-photo-diffuse')
  else if (scene.category === 'process') ids.push('sensor-level', 'sensor-pt100', 'valve-water')
  else ids.push('alarm-seg7-beacon', 'push-button-sb', 'contactor-ac')

  return ids
    .map((id) => DEVICE_PEDIA_CATALOG.find((d) => d.id === id))
    .filter((d): d is DevicePediaEntry => Boolean(d))
}

export function LauncherHall({ runtimeMode, onOpenProjectFile }: LauncherHallProps) {
  const [moduleTab, setModuleTab] = useState<LauncherModule>('electrical')
  const [electricalSubTab, setElectricalSubTab] = useState<ElectricalSubTab>('all')
  const [plcFilter, setPlcFilter] = useState<PlcFilter>('all')
  const [pediaFilter, setPediaFilter] = useState<PediaFilter>('all')
  const [query, setQuery] = useState('')
  const [onboardingNonce, setOnboardingNonce] = useState(0)
  const [previewTarget, setPreviewTarget] = useState<PreviewSheetTarget>(null)
  const [pendingRestart, setPendingRestart] = useState<{
    sceneId: string
    mode: ElectricalEntryMode
    onCleared: () => void
  } | null>(null)
  const lastPreviewTriggerRef = useRef<HTMLElement | null>(null)
  const previewFocusAnchorRef = useRef<HTMLDivElement | null>(null)

  const openPreviewTarget = (
    target: NonNullable<PreviewSheetTarget>,
    triggerEl?: HTMLElement | null,
  ): void => {
    if (triggerEl instanceof HTMLElement) {
      lastPreviewTriggerRef.current = triggerEl
    } else if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      lastPreviewTriggerRef.current = document.activeElement
    }
    setPreviewTarget(target)
  }

  const theme = useWorkbenchStore((s) => s.theme)
  const machineDisableOnboarding = useWorkbenchStore((s) => s.machineDisableOnboarding)
  const recentSession = useWorkbenchStore((s) => s.recentSession)
  const sceneDraftsByKey = useWorkbenchStore((s) => s.sceneDraftsByKey)
  const resumeSceneDraft = useWorkbenchStore((s) => s.resumeSceneDraft)
  const clearSceneDraft = useWorkbenchStore((s) => s.clearSceneDraft)
  const commandPaletteOpen = useWorkbenchStore((s) => s.commandPaletteOpen)
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme)
  const setCommandPaletteOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen)
  const openScene = useWorkbenchStore((s) => s.openScene)
  const resumeRecentSession = useWorkbenchStore((s) => s.resumeRecentSession)
  const openPedia = useWorkbenchStore((s) => s.openPedia)

  const sheetOpen = previewTarget !== null
  useModalHotkeyIsolation(sheetOpen || pendingRestart !== null)

  const onboardingPolicy = useMemo(
    () => evaluateOnboardingPolicy({ machineDisableOnboarding }),
    [machineDisableOnboarding, onboardingNonce],
  )
  const dismissLauncherOnboarding = () => {
    markOnboardingSurfaceDone('launcher')
    setOnboardingNonce((v) => v + 1)
  }
  const disableAllOnboarding = () => {
    setGlobalOnboardingDisabled(true)
    setOnboardingNonce((v) => v + 1)
  }

  const trimmedQuery = query.trim()
  const queryTokens = useMemo(
    () =>
      trimmedQuery
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    [trimmedQuery],
  )

  const globalSearchResults = useMemo(() => {
    if (queryTokens.length === 0) {
      return {
        labs: [] as ElectricalLabDescriptor[],
        scenes: [] as AutomationSceneDescriptor[],
        devices: [] as DevicePediaEntry[],
      }
    }
    const matches = (haystack: string) => {
      const lower = haystack.toLowerCase()
      return queryTokens.every((tok) => lower.includes(tok))
    }
    return {
      labs: ELECTRICAL_LABS.filter((lab) =>
        matches(`${lab.id} ${lab.title} ${lab.bomSummary} ${lab.electricalSpec}`),
      ),
      scenes: AUTOMATION_SCENES.filter((sc) =>
        matches(
          `${sc.id} ${sc.title} ${sc.ioScale} ${sc.mechanismSummary} ${sc.includesHmi ? 'hmi 触摸屏' : ''}`,
        ),
      ),
      devices: DEVICE_PEDIA_CATALOG.filter((d) =>
        matches(`${d.gbSymbol} ${d.name} ${d.typicalModel} ${d.structureDesc}`),
      ),
    }
  }, [queryTokens])

  const totalSearchMatches =
    globalSearchResults.labs.length +
    globalSearchResults.scenes.length +
    globalSearchResults.devices.length

  const totalPediaCount = DEVICE_PEDIA_CATALOG.length

  const confirmRestart = async () => {
    if (!pendingRestart) return
    try {
      await clearSceneDraft(pendingRestart.sceneId, pendingRestart.mode)
    } catch {
      notify('草稿清理失败，未重新开始。请检查存储空间和写入权限后重试。', {
        id: 'restart-draft-failed', severity: 'error',
      })
      return
    }
    pendingRestart.onCleared()
  }
  const restartLabel = pendingRestart?.sceneId.startsWith('A-') && pendingRestart.mode !== 'demo'
    ? pendingRestart.mode === 'guided' ? '引导编程' : '自主编程'
    : formatEntryModeLabel(pendingRestart?.mode)

  const launchElectrical = (
    labId: string,
    title: string,
    mode: ElectricalEntryMode,
    options?: { readonly fresh?: boolean },
  ) => {
    setPreviewTarget(null)
    if (options?.fresh) {
      setPendingRestart({
        sceneId: labId, mode,
        onCleared: () => openScene(labId, title, 'FULL_CABINET_WIRING', mode),
      })
      return
    }
    const existing = sceneDraftsByKey[makeSceneDraftKey(labId, mode)]
    if (
      existing &&
      (mode === 'guided' || mode === 'autonomous') &&
      (existing.wireCount > 0 || existing.completedSteps > 1 || Boolean(existing.hasCustomParameters))
    ) {
      void resumeSceneDraft(labId, mode, {
        title,
        wiringMode: 'FULL_CABINET_WIRING',
        entryMode: mode,
      })
      return
    }
    openScene(labId, title, 'FULL_CABINET_WIRING', mode)
  }

  const launchPlc = (
    scene: AutomationSceneDescriptor,
    mode: 'demo' | 'guided' | 'autonomous',
    options?: { readonly openLadderCoding?: boolean; readonly fresh?: boolean },
  ) => {
    setPreviewTarget(null)
    const openLadderCoding = options?.openLadderCoding ?? mode !== 'demo'
    if (options?.fresh) {
      setPendingRestart({
        sceneId: scene.id, mode,
        onCleared: () => openScene(scene.id, scene.title, scene.defaultWiringMode, mode, {
          plcMode: mode, openLadderCoding,
        }),
      })
      return
    }
    // Always restore any existing saved draft for `(scene.id, mode)` — including customized
    // commissioning/demo drafts (e.g. Siemens/Mitsubishi physical PLC template or HMI presets)
    // unless the user explicitly chose "重新开始".
    void resumeSceneDraft(scene.id, mode, {
      title: scene.title,
      wiringMode: scene.defaultWiringMode,
      entryMode: mode === 'demo' ? 'guided' : mode,
      plcMode: mode,
      openLadderCoding,
    })
  }

  const getResumableElectricalDraft = (
    labId: string,
    mode: ElectricalEntryMode,
  ): SceneDraftSummary | null => {
    const d = sceneDraftsByKey[makeSceneDraftKey(labId, mode)]
    if (!d) return null
    if (mode === 'guided' || mode === 'autonomous') {
      return d.wireCount > 0 || d.completedSteps > 1 || Boolean(d.hasCustomParameters) ? d : null
    }
    return d.completedSteps > 0 || Boolean(d.hasCustomParameters) ? d : null
  }

  const getPrimaryElectricalDraft = (labId: string): SceneDraftSummary | null => {
    const guided = getResumableElectricalDraft(labId, 'guided')
    if (guided) return guided
    return getResumableElectricalDraft(labId, 'autonomous')
  }

  const formatWireFraction = (draft: SceneDraftSummary): string => {
    if (draft.wireCount === 0 && draft.hasCustomParameters) {
      return '已调参数'
    }
    return draft.targetWireCount && draft.targetWireCount > 0
      ? `${draft.wireCount}/${draft.targetWireCount}`
      : `${draft.wireCount} 根`
  }

  const getPrimaryPlcDraft = (sceneId: string): SceneDraftSummary | null => {
    const guided = sceneDraftsByKey[makeSceneDraftKey(sceneId, 'guided')]
    const auto = sceneDraftsByKey[makeSceneDraftKey(sceneId, 'autonomous')]
    const demo = sceneDraftsByKey[makeSceneDraftKey(sceneId, 'demo')]
    const candidates = [guided, auto].filter(
      (d): d is SceneDraftSummary =>
        Boolean(d && (d.hasSavedLadderProgram || d.completedSteps > 0)),
    )
    if (candidates.length > 0) {
      candidates.sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso))
      if (recentSession?.sceneId === sceneId && candidates[0]?.updatedAtIso === recentSession.updatedAtIso) {
        const active = candidates.find((item) => item.modeKey === recentSession.plcProgramMode && item.updatedAtIso === recentSession.updatedAtIso)
        if (active) return active
      }
      return candidates[0]!
    }
    return demo && (demo.completedSteps > 0 || Boolean(demo.hasCustomParameters)) ? demo : null
  }

  const isDraftMeaningful = (d: {
    readonly sceneId: string
    readonly wireCount: number
    readonly completedSteps: number
    readonly plcProgramMode?: string
    readonly hasSavedLadderProgram?: boolean
    readonly hasCustomParameters?: boolean
  }): boolean =>
    d.sceneId.startsWith('A-')
      ? Boolean(
          d.hasSavedLadderProgram ||
            d.completedSteps > 0 ||
            d.hasCustomParameters ||
            (d.plcProgramMode && d.plcProgramMode !== 'demo'),
        )
      : d.wireCount > 0 || d.completedSteps > 1 || Boolean(d.hasCustomParameters)

  const bannerSession = useMemo(() => {
    if (recentSession && isDraftMeaningful(recentSession)) {
      return { kind: 'recent' as const, item: recentSession }
    }
    const candidates = Object.values(sceneDraftsByKey).filter(isDraftMeaningful)
    if (candidates.length === 0) return null
    candidates.sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso))
    return { kind: 'draft' as const, item: candidates[0]! }
  }, [recentSession, sceneDraftsByKey])

  const hasAnyResumableDraft = bannerSession !== null

  const firstVisitHeroActive = onboardingPolicy.showLauncherCard && !hasAnyResumableDraft

  const renderElectricalRow = (lab: ElectricalLabDescriptor) => {
    const guidedDraft = getResumableElectricalDraft(lab.id, 'guided')
    const autoDraft = getResumableElectricalDraft(lab.id, 'autonomous')
    const primaryDraft = getPrimaryElectricalDraft(lab.id)
    const primaryMode: ElectricalEntryMode = primaryDraft?.entryMode ?? 'guided'
    const primaryLabel = primaryDraft
      ? primaryDraft.entryMode === 'autonomous'
        ? `继续自主接线 · ${formatWireFraction(primaryDraft)}`
        : `继续上次接线 · ${formatWireFraction(primaryDraft)}`
      : '引导接线'
    const progressText = primaryDraft
      ? `进度 ${primaryDraft.completedSteps}/${primaryDraft.totalSteps}`
      : '未开始'
    const emphasizeRowPrimary = !firstVisitHeroActive

    return (
      <div
        key={lab.id}
        data-home-project={lab.id}
        className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-muted/40"
      >
        <div
          role="button"
          tabIndex={0}
          onClick={(e) => openPreviewTarget({ kind: 'electrical', lab }, e.currentTarget)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              openPreviewTarget({ kind: 'electrical', lab }, e.currentTarget)
            }
          }}
          className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-2.5 text-left outline-none focus-visible:underline"
        >
          <span className="mono w-11 shrink-0 text-xs font-semibold text-primary">{lab.id}</span>
          <span className="min-w-0 truncate text-sm font-medium text-foreground">{lab.title}</span>
          <Badge
            variant="outline"
            className={cn(
              'rounded-sm text-xs font-normal',
              lab.defaultMotorBridge === 'NONE' &&
                'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-[var(--signal-warn-text)]',
            )}
          >
            {lab.defaultMotorBridge === 'NONE' ? '无连片（六线）' : '星形 (Y)'}
          </Badge>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <span className="mono mr-1 text-xs text-muted-foreground">{progressText}</span>

          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={(e) => openPreviewTarget({ kind: 'electrical', lab }, e.currentTarget)}
            className="gap-1 text-xs"
          >
            <Eye className="size-3.5" />
            <span>预览</span>
          </Button>

          <Button
            type="button"
            size="sm"
            variant={emphasizeRowPrimary ? 'default' : 'outline'}
            data-testid={`launcher-row-primary-${lab.id}`}
            onClick={() => launchElectrical(lab.id, lab.title, primaryMode)}
            className="text-xs"
          >
            {primaryLabel}
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`${lab.id} 更多练习模式`}
                data-testid={`launcher-row-modes-${lab.id}`}
                className="gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <span>模式</span>
                <ChevronDown className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {primaryDraft && (
                <>
                  <DropdownMenuItem
                    onSelect={() =>
                      launchElectrical(lab.id, lab.title, primaryMode, { fresh: true })
                    }
                    className="gap-2 text-xs"
                  >
                    <RotateCcw className="size-3.5" />
                    <span>重新开始（清空草稿）</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem
                onSelect={() => launchElectrical(lab.id, lab.title, 'guided')}
                className="text-xs"
              >
                {guidedDraft
                  ? `继续引导接线 · ${formatWireFraction(guidedDraft)}`
                  : '引导接线（空线断电）'}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => launchElectrical(lab.id, lab.title, 'autonomous')}
                className="text-xs"
              >
                {autoDraft
                  ? `继续自主接线 · ${formatWireFraction(autoDraft)}`
                  : '自主接线（无逐线提示）'}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => launchElectrical(lab.id, lab.title, 'demo')}
                className="text-xs"
              >
                标准示范（满线验机）
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => launchElectrical(lab.id, lab.title, 'troubleshoot')}
                className="text-xs"
              >
                排故练手（隐藏故障）
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    )
  }

  const renderPlcRow = (scene: AutomationSceneDescriptor) => {
    const draft = getPrimaryPlcDraft(scene.id)
    const isCodingDraft = Boolean(
      draft && (draft.modeKey === 'guided' || draft.modeKey === 'autonomous'),
    )
    const progressText = draft
      ? `${draft.modeKey === 'guided' ? '引导编程' : draft.modeKey === 'autonomous' ? '自主编程' : '联调'} ${draft.completedSteps}/${draft.totalSteps}`
      : '未开始'
    const codingOpen = isPlcEditorOpenScene(scene.id)
    return (
      <div
        key={scene.id}
        data-home-project={scene.id}
        className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-muted/40"
      >
        <div
          role="button"
          tabIndex={0}
          onClick={(e) => openPreviewTarget({ kind: 'plc', scene }, e.currentTarget)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              openPreviewTarget({ kind: 'plc', scene }, e.currentTarget)
            }
          }}
          className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-2.5 text-left outline-none focus-visible:underline"
        >
          <span className="mono w-11 shrink-0 text-xs font-semibold text-primary">{scene.id}</span>
          <span className="min-w-0 truncate text-sm font-medium text-foreground">{scene.title}</span>
          <Badge variant="outline" className="mono rounded-sm text-xs font-normal">
            {scene.ioScale}
          </Badge>
          {scene.includesHmi && (
            <Badge
              variant="secondary"
              className="rounded-sm bg-primary/12 text-xs font-medium text-primary"
            >
              含 HMI
            </Badge>
          )}
          {scene.hasAnalog && (
            <Badge variant="secondary" className="rounded-sm text-xs font-normal">
              AI/AO
            </Badge>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="mono mr-1 text-xs text-muted-foreground">{progressText}</span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={(e) => openPreviewTarget({ kind: 'plc', scene }, e.currentTarget)}
            className="gap-1 text-xs"
          >
            <Eye className="size-3.5" />
            <span>预览</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="default"
            onClick={() => {
              if (draft && isCodingDraft) {
                const mode = draft.modeKey as 'guided' | 'autonomous'
                void resumeSceneDraft(scene.id, mode, {
                  title: scene.title,
                  wiringMode: scene.defaultWiringMode,
                  entryMode: mode,
                  plcMode: mode,
                  openLadderCoding: true,
                })
                return
              }
              launchPlc(scene, 'demo', { openLadderCoding: false })
            }}
            className="text-xs"
          >
            {isCodingDraft ? '继续上次编程' : draft ? '继续实训' : '进入实训'}
          </Button>
          {codingOpen && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={`${scene.id} 更多模式`}
                  className="gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <span>模式</span>
                  <ChevronDown className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {draft && (
                  <>
                    <DropdownMenuItem
                      onSelect={() => {
                        const mode = (
                          draft.modeKey === 'guided' || draft.modeKey === 'autonomous'
                            ? draft.modeKey
                            : 'demo'
                        ) as 'demo' | 'guided' | 'autonomous'
                        launchPlc(scene, mode, {
                          openLadderCoding: mode !== 'demo',
                          fresh: true,
                        })
                      }}
                      className="gap-2 text-xs"
                    >
                      <RotateCcw className="size-3.5" />
                      <span>重新开始（清空草稿）</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem
                  onSelect={() => launchPlc(scene, 'demo', { openLadderCoding: true })}
                  className="text-xs"
                >
                  标准示范（只读）
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => launchPlc(scene, 'guided', { openLadderCoding: true })}
                  className="text-xs"
                >
                  {sceneDraftsByKey[makeSceneDraftKey(scene.id, 'guided')]?.hasSavedLadderProgram
                    ? '继续引导编程（已暂存）'
                    : '引导编程（填空）'}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => launchPlc(scene, 'autonomous', { openLadderCoding: true })}
                  className="text-xs"
                >
                  {sceneDraftsByKey[makeSceneDraftKey(scene.id, 'autonomous')]?.hasSavedLadderProgram
                    ? '继续自主编程（已暂存）'
                    : '自主编程（从零构建）'}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
    )
  }

  const renderPediaDeviceRow = (entry: DevicePediaEntry) => {
    const installed = INSTALLED_PEDIA_ASSET_IDS.has(entry.id)
    return (
      <div
        key={entry.id}
        data-home-device={entry.id}
        className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-muted/40"
      >
        <div
          role="button"
          tabIndex={0}
          onClick={() => openPedia(entry.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              openPedia(entry.id)
            }
          }}
          className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-2.5 text-left outline-none focus-visible:underline"
        >
          <Badge variant="secondary" className="mono w-14 shrink-0 justify-center rounded-sm text-xs">
            {entry.gbSymbol}
          </Badge>
          <span className="min-w-0 truncate text-sm font-medium text-foreground">{entry.name}</span>
          <span className="mono hidden truncate text-xs text-muted-foreground md:inline">
            {entry.typicalModel}
          </span>
          {entry.supportsExplosion && (
            <Badge variant="outline" className="rounded-sm text-xs font-normal">
              可爆炸拆解
            </Badge>
          )}
          {!installed && (
            <Badge variant="outline" className="rounded-sm text-xs text-muted-foreground">
              仅图谱
            </Badge>
          )}
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => openPedia(entry.id)}
          className="gap-1.5 text-xs"
        >
          <Box className="size-3.5" />
          <span>3D 拆解</span>
        </Button>
      </div>
    )
  }

  const visibleElectricalGroups = useMemo(() => {
    if (electricalSubTab === 'all') return ELECTRICAL_STAGE_GROUPS
    return ELECTRICAL_STAGE_GROUPS.filter((g) => g.id === electricalSubTab)
  }, [electricalSubTab])

  const visiblePlcGroups = useMemo(() => {
    if (plcFilter === 'all') {
      return PLC_CATEGORY_GROUPS.map((g) => ({
        ...g,
        items: AUTOMATION_SCENES.filter((s) => s.category === g.id),
      }))
    }
    if (plcFilter === 'hmi') {
      return [
        {
          id: 'hmi' as const,
          tabLabel: '含 HMI',
          groupTitle: '含 7 寸工业触摸屏综合联调场景',
          items: AUTOMATION_SCENES.filter((s) => s.includesHmi),
        },
      ]
    }
    const meta = PLC_CATEGORY_GROUPS.find((g) => g.id === plcFilter)!
    return [
      {
        ...meta,
        items: AUTOMATION_SCENES.filter((s) => s.category === plcFilter),
      },
    ]
  }, [plcFilter])

  const visiblePediaFamilies = useMemo(() => {
    if (pediaFilter === 'all') return DEVICE_PEDIA_FAMILIES
    return DEVICE_PEDIA_FAMILIES.filter((f) => f.id === pediaFilter)
  }, [pediaFilter])

  return (
    <div
      className="flex h-full w-full flex-col overflow-clip bg-background text-foreground"
      data-page="launcher"
    >
      {/* Unified 40px Neutral Frameless Titlebar */}
      <AppTitleBar
        showDisplayToggles={false}
        left={
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground">
              <Cpu className="size-3.5" />
            </span>
            <span className="truncate text-sm font-semibold tracking-tight text-foreground">
              电气控制与 PLC 虚拟仿真教学平台
            </span>
            <Separator orientation="vertical" className="hidden h-4 md:block" />
            <span className="hidden truncate text-xs text-muted-foreground md:inline">
              {formatRuntimeModeLabel(runtimeMode)} · 三维低压配电装调排故与虚实 PLC 联调
            </span>
          </div>
        }
      />

      {/* Two-Column Curriculum Outline Shell (192px Left Rail + Wide Right Main Area) */}
      <div className="flex min-h-0 flex-1 overflow-clip">
        {/* Left Narrow Navigation Rail (192px) */}
        <aside
          aria-label="主导航"
          className="flex w-48 shrink-0 flex-col border-r border-border bg-sidebar p-3"
        >
          <div className="flex items-center justify-between px-2 pb-2">
            <span className="text-xs font-semibold text-muted-foreground">实训课程导航</span>
          </div>

          <nav className="flex flex-1 flex-col gap-1" aria-label="核心模块">
            <Button
              type="button"
              variant={moduleTab === 'pedia' ? 'secondary' : 'ghost'}
              size="sm"
              aria-current={moduleTab === 'pedia' ? 'page' : undefined}
              onClick={() => {
                setModuleTab('pedia')
                setQuery('')
              }}
              className={cn(
                'h-8 w-full justify-between px-2.5 text-xs font-medium',
                moduleTab === 'pedia' && 'bg-primary/10 text-primary hover:bg-primary/15',
              )}
            >
              <span className="flex items-center gap-2 truncate">
                <Box className="size-3.5 shrink-0" />
                <span className="truncate">3D 元器件百科</span>
              </span>
              <span className="mono text-xs text-muted-foreground">{totalPediaCount}</span>
            </Button>

            <Button
              type="button"
              variant={moduleTab === 'electrical' ? 'secondary' : 'ghost'}
              size="sm"
              aria-current={moduleTab === 'electrical' ? 'page' : undefined}
              onClick={() => {
                setModuleTab('electrical')
                setQuery('')
              }}
              className={cn(
                'h-8 w-full justify-between px-2.5 text-xs font-medium',
                moduleTab === 'electrical' && 'bg-primary/10 text-primary hover:bg-primary/15',
              )}
            >
              <span className="flex items-center gap-2 truncate">
                <ClipboardList className="size-3.5 shrink-0" />
                <span className="truncate">基础电气控制</span>
              </span>
              <span className="mono text-xs text-muted-foreground">{ELECTRICAL_LABS.length}</span>
            </Button>

            <Button
              type="button"
              variant={moduleTab === 'plc' ? 'secondary' : 'ghost'}
              size="sm"
              aria-current={moduleTab === 'plc' ? 'page' : undefined}
              onClick={() => {
                setModuleTab('plc')
                setQuery('')
              }}
              className={cn(
                'h-8 w-full justify-between px-2.5 text-xs font-medium',
                moduleTab === 'plc' && 'bg-primary/10 text-primary hover:bg-primary/15',
              )}
            >
              <span className="flex items-center gap-2 truncate">
                <Cpu className="size-3.5 shrink-0" />
                <span className="truncate">PLC 自动化场景</span>
              </span>
              <span className="mono text-xs text-muted-foreground">{AUTOMATION_SCENES.length}</span>
            </Button>

            <Separator className="my-2" />

            <p className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">快捷工位与存档</p>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                void resumeSceneDraft('FREE-CABINET', 'autonomous', {
                  title: '自由配电柜装调',
                  wiringMode: 'FULL_CABINET_WIRING',
                  entryMode: 'autonomous',
                })
              }
              className="h-8 w-full justify-start gap-2 px-2.5 text-xs font-normal"
            >
              <Wrench className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">自由配电柜</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                void resumeSceneDraft('VFD-BENCH', 'guided', {
                  title: '通用变频器多段速与加减速调试台',
                  wiringMode: 'FULL_CABINET_WIRING',
                  entryMode: 'guided',
                })
              }
              className="h-8 w-full justify-start gap-2 px-2.5 text-xs font-normal"
            >
              <Gauge className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">变频器独立调试台</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void onOpenProjectFile()}
              className="h-8 w-full justify-start gap-2 px-2.5 text-xs font-normal"
            >
              <FolderOpen className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">打开工程与考卷</span>
            </Button>
          </nav>

          {/* Bottom Fixed Theme Toggle */}
          <div className="mt-auto flex flex-col gap-1 border-t border-border pt-2.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={toggleTheme}
              className="h-8 w-full justify-start gap-2 px-2.5 text-xs"
            >
              {theme === 'light' ? (
                <Sun className="size-3.5 shrink-0" />
              ) : (
                <Moon className="size-3.5 shrink-0" />
              )}
              <span className="truncate">{theme === 'light' ? '浅色投影主题' : '深色实训主题'}</span>
            </Button>
          </div>
        </aside>

        {/* Right Wide Main Area */}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-clip bg-background">
          <ScrollArea className="min-h-0 flex-1">
            <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-4 p-4 lg:p-5">
              {/* First-Launch Single Clear Entry Card (shown before any local draft; zero duplicate E-01 buttons) */}
              {onboardingPolicy.showLauncherCard && !hasAnyResumableDraft && (
                <Card
                  data-testid="launcher-onboarding-card"
                  className="gap-2.5 border-primary/25 bg-card py-3 shadow-none"
                >
                  <CardContent className="flex flex-col gap-2.5 px-4 py-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Compass className="size-4 text-primary" />
                        <span className="text-sm font-semibold text-foreground">
                          首次上手 · 推荐从第一课开始
                        </span>
                        <Badge variant="secondary" className="h-5 rounded-sm px-1.5 text-xs font-normal">
                          三步路线
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={dismissLauncherOnboarding}
                          data-testid="launcher-onboarding-skip"
                          className="text-xs text-muted-foreground"
                        >
                          跳过导览
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={disableAllOnboarding}
                          data-testid="launcher-onboarding-disable-all"
                          className="text-xs text-muted-foreground"
                        >
                          不再提示
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-border bg-muted/25 px-3.5 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-foreground">
                          <span className="mono font-semibold text-primary">E-01</span>{' '}
                          {ELECTRICAL_LABS[0]!.title}（引导接线）
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          1. 拆解百科认识器件 → 2. 按步 3D 接线与万用表排故 → 3. PLC 梯形图编程与虚实联调
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            dismissLauncherOnboarding()
                            setModuleTab('pedia')
                            setQuery('')
                          }}
                          className="text-xs"
                        >
                          先看 3D 百科
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="default"
                          data-testid="launcher-start-first-lesson"
                          onClick={() => {
                            dismissLauncherOnboarding()
                            launchElectrical(
                              ELECTRICAL_LABS[0]!.id,
                              ELECTRICAL_LABS[0]!.title,
                              'guided',
                            )
                          }}
                          className="gap-1.5 text-xs font-semibold"
                        >
                          <Play className="size-3.5" />
                          <span>开始第一课</span>
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Top Row: Continue Recent Training Card (ONLY shown once a real resumable draft exists) */}
              {bannerSession && (
                <section
                  aria-label="继续上次实训"
                  data-testid="launcher-resume-bar"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Clock className="size-4 shrink-0 text-primary" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-medium text-foreground">
                          继续上次实训：
                          <span className="mono font-semibold text-primary">
                            {bannerSession.item.sceneId}
                          </span>{' '}
                          {bannerSession.item.title}
                        </p>
                        {!bannerSession.item.sceneId.startsWith('A-') ? (
                          <Badge variant="secondary" className="rounded-sm text-xs font-normal">
                            {formatEntryModeLabel(bannerSession.item.entryMode)}
                          </Badge>
                        ) : bannerSession.item.plcProgramMode &&
                          bannerSession.item.plcProgramMode !== 'demo' ? (
                          <Badge variant="secondary" className="rounded-sm text-xs font-normal">
                            {bannerSession.item.plcProgramMode === 'guided'
                              ? '引导编程'
                              : '自主编程'}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="mono mt-0.5 text-xs text-muted-foreground">
                        已完成 {bannerSession.item.completedSteps}/{bannerSession.item.totalSteps} 步
                        {bannerSession.item.wireCount > 0
                          ? bannerSession.item.targetWireCount &&
                            bannerSession.item.targetWireCount > 0
                            ? ` · ${bannerSession.item.wireCount}/${bannerSession.item.targetWireCount} 根导线`
                            : ` · ${bannerSession.item.wireCount} 根导线`
                          : ''}
                        {' · '}更新于{' '}
                        {new Date(bannerSession.item.updatedAtIso).toLocaleString('zh-CN', {
                          hour12: false,
                        })}
                      </p>
                    </div>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      if (bannerSession.kind === 'recent') {
                        void resumeRecentSession()
                      } else {
                        const d = bannerSession.item
                        void resumeSceneDraft(d.sceneId, d.modeKey, {
                          title: d.title,
                          wiringMode: d.wiringMode,
                          entryMode: d.entryMode,
                          plcMode: d.plcProgramMode,
                          openLadderCoding:
                            d.sceneId.startsWith('A-') &&
                            Boolean(d.plcProgramMode && d.plcProgramMode !== 'demo'),
                        })
                      }
                    }}
                    className="gap-1.5 text-xs"
                  >
                    <Play className="size-3.5" />
                    <span>继续实训</span>
                  </Button>
                </section>
              )}

              {/* Same-Row Module Line Tabs + Front-and-Center Live Search Input */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2">
                {moduleTab === 'electrical' && (
                  <Tabs
                    value={electricalSubTab}
                    onValueChange={(v) => {
                      setElectricalSubTab(v as ElectricalSubTab)
                      if (trimmedQuery) setQuery('')
                    }}
                  >
                    <TabsList variant="line" className="border-b-0">
                      <TabsTrigger value="all" className="flex-none px-3 text-sm">
                        全部电工实训 ({ELECTRICAL_LABS.length})
                      </TabsTrigger>
                      <TabsTrigger value="basic" className="flex-none px-3 text-sm">
                        基础启停与多点 (4)
                      </TabsTrigger>
                      <TabsTrigger value="advanced" className="flex-none px-3 text-sm">
                        互锁保护与制动 (4)
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                )}

                {moduleTab === 'plc' && (
                  <Tabs
                    value={plcFilter}
                    onValueChange={(v) => {
                      setPlcFilter(v as PlcFilter)
                      if (trimmedQuery) setQuery('')
                    }}
                  >
                    <TabsList variant="line" className="border-b-0">
                      <TabsTrigger value="all" className="flex-none px-3 text-sm">
                        全部 ({AUTOMATION_SCENES.length})
                      </TabsTrigger>
                      {PLC_CATEGORY_GROUPS.map((g) => (
                        <TabsTrigger key={g.id} value={g.id} className="flex-none px-3 text-sm">
                          {g.tabLabel}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                )}

                {moduleTab === 'pedia' && (
                  <Tabs
                    value={pediaFilter}
                    onValueChange={(v) => {
                      setPediaFilter(v as PediaFilter)
                      if (trimmedQuery) setQuery('')
                    }}
                  >
                    <TabsList variant="line" className="border-b-0">
                      <TabsTrigger value="all" className="flex-none px-3 text-sm">
                        全部 ({totalPediaCount})
                      </TabsTrigger>
                      {DEVICE_PEDIA_FAMILIES.map((f) => (
                        <TabsTrigger key={f.id} value={f.id} className="flex-none px-3 text-sm">
                          {f.name.replace(/类$/, '')} ({f.count})
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                )}

                {/* Search Input with Built-In Ctrl+K Kbd Hint & Clear Button */}
                <div className="relative w-full max-w-sm min-w-56 sm:w-72">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="text"
                    data-home-search
                    aria-label="搜索实训项目或元器件"
                    placeholder="搜索编号、名称、元件或工艺..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && query) {
                        e.stopPropagation()
                        setQuery('')
                      }
                    }}
                    className="h-8 pr-16 pl-8 text-xs"
                  />
                  {query ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="清空搜索"
                      onClick={() => setQuery('')}
                      className="absolute top-1/2 right-1.5 size-6 -translate-y-1/2"
                    >
                      <X className="size-3.5" />
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-label="打开全局命令面板"
                      onClick={() => setCommandPaletteOpen(true)}
                      className="absolute top-1/2 right-1 h-6 -translate-y-1/2 px-1"
                    >
                      <Kbd>Ctrl+K</Kbd>
                    </Button>
                  )}
                </div>
              </div>

              {/* Search Results Mode vs Grouped Curriculum Outline */}
              {trimmedQuery ? (
                <div className="flex flex-col gap-4" data-home-search-results>
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      全库匹配到{' '}
                      <strong className="mono font-semibold text-foreground">
                        {totalSearchMatches}
                      </strong>{' '}
                      项实训课题与元器件
                    </span>
                    <Button type="button" size="xs" variant="ghost" onClick={() => setQuery('')}>
                      清空搜索并返回分类
                    </Button>
                  </div>

                  {totalSearchMatches === 0 ? (
                    <Empty className="rounded-md border border-border py-12">
                      <EmptyHeader>
                        <EmptyTitle className="text-sm">未找到包含「{trimmedQuery}」的条目</EmptyTitle>
                        <EmptyDescription className="text-xs">
                          可尝试输入课题编号（如 E-05、A-09）、元器件代号（KM、FR）或关键词（变频器、电梯）。
                        </EmptyDescription>
                      </EmptyHeader>
                      <EmptyContent>
                        <Button type="button" size="sm" variant="outline" onClick={() => setQuery('')}>
                          清空搜索词
                        </Button>
                      </EmptyContent>
                    </Empty>
                  ) : (
                    <>
                      {globalSearchResults.labs.length > 0 && (
                        <section className="space-y-2">
                          <h2 className="text-sm font-medium text-foreground">
                            基础电气控制 ({globalSearchResults.labs.length})
                          </h2>
                          <div className="divide-y divide-border rounded-md border border-border bg-card">
                            {globalSearchResults.labs.map(renderElectricalRow)}
                          </div>
                        </section>
                      )}

                      {globalSearchResults.scenes.length > 0 && (
                        <section className="space-y-2">
                          <h2 className="text-sm font-medium text-foreground">
                            PLC 自动化场景 ({globalSearchResults.scenes.length})
                          </h2>
                          <div className="divide-y divide-border rounded-md border border-border bg-card">
                            {globalSearchResults.scenes.map(renderPlcRow)}
                          </div>
                        </section>
                      )}

                      {globalSearchResults.devices.length > 0 && (
                        <section className="space-y-2">
                          <h2 className="text-sm font-medium text-foreground">
                            3D 元器件拆解百科 ({globalSearchResults.devices.length})
                          </h2>
                          <div className="divide-y divide-border rounded-md border border-border bg-card">
                            {globalSearchResults.devices.map(renderPediaDeviceRow)}
                          </div>
                        </section>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <>
                  {moduleTab === 'electrical' && (
                    <div className="flex flex-col gap-5">
                      <p className="text-xs text-muted-foreground">
                        三相异步电动机继电控制与排故（E-01 ~ E-08）：点击课题名称或「预览」可查阅标准
                        GB/T 4728 矢量原理图与必备 BOM，默认以断电空线引导模式进入实训。
                      </p>
                      {visibleElectricalGroups.map((grp) => {
                        const labs = ELECTRICAL_LABS.filter((l) => grp.ids.includes(l.id))
                        return (
                          <section key={grp.id} className="space-y-2">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <h2 className="text-sm font-medium text-foreground">{grp.label}</h2>
                              <span className="text-xs text-muted-foreground">{grp.description}</span>
                            </div>
                            <div className="divide-y divide-border rounded-md border border-border bg-card">
                              {labs.map(renderElectricalRow)}
                            </div>
                          </section>
                        )
                      })}
                    </div>
                  )}

                  {moduleTab === 'plc' && (
                    <div className="flex flex-col gap-5">
                      <p className="text-xs text-muted-foreground">
                        PLC 自动应用场景仿真（A-01 ~ A-20）：支持内置教学软 PLC 一键示范，以及西门子博途
                        TIA Portal / 三菱 GX Works2 与局域网实体 PLC 虚实联调。
                      </p>
                      {visiblePlcGroups.map((grp) => (
                        <section key={grp.id} className="space-y-2">
                          <div className="flex items-baseline justify-between gap-2">
                            <h2 className="text-sm font-medium text-foreground">{grp.groupTitle}</h2>
                            <span className="mono text-xs text-muted-foreground">
                              {grp.items.length} 项场景
                            </span>
                          </div>
                          <div className="divide-y divide-border rounded-md border border-border bg-card">
                            {grp.items.map(renderPlcRow)}
                          </div>
                        </section>
                      ))}
                    </div>
                  )}

                  {moduleTab === 'pedia' && (
                    <div className="flex flex-col gap-5">
                      <p className="text-xs text-muted-foreground">
                        覆盖低压电器、工业传感器、仪器仪表与执行器共 {totalPediaCount}{' '}
                        种标准元器件，支持 360° 检视、外壳透视、0%–100% 爆炸拆解与 GB/T 4728 符号对照。
                      </p>
                      {visiblePediaFamilies.map((fam) => {
                        const items = DEVICE_PEDIA_CATALOG.filter((d) => d.family === fam.id)
                        return (
                          <section key={fam.id} className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <h2 className="text-sm font-medium text-foreground">{fam.name}</h2>
                                <Badge variant="secondary" className="mono rounded-sm text-xs">
                                  {fam.count} 种
                                </Badge>
                              </div>
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                onClick={(e) =>
                                  openPreviewTarget(
                                    { kind: 'pedia_family', family: fam },
                                    e.currentTarget,
                                  )
                                }
                                className="gap-1 text-xs"
                              >
                                <Eye className="size-3.5" />
                                <span>家族剖面预览</span>
                              </Button>
                            </div>
                            <div className="divide-y divide-border rounded-md border border-border bg-card">
                              {items.map(renderPediaDeviceRow)}
                            </div>
                          </section>
                        )
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </ScrollArea>
        </main>
      </div>

      {/* On-Demand Right Sheet Drawer: GB/T 4728 Schematic / P&ID / Cutaway + BOM (click -> 3D Pedia) */}
      <Sheet open={sheetOpen} onOpenChange={(nextOpen) => !nextOpen && setPreviewTarget(null)}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 p-0 sm:max-w-[500px]"
          data-testid="launcher-preview-sheet"
          onOpenAutoFocus={(event) => {
            // Focus non-tooltipped sheet container instead of the first BOM TooltipTrigger
            // so opening via keyboard does not pop a tooltip requiring two Escapes to close.
            event.preventDefault()
            previewFocusAnchorRef.current?.focus()
          }}
          onCloseAutoFocus={(event) => {
            const trigger = lastPreviewTriggerRef.current
            if (trigger && trigger.isConnected) {
              event.preventDefault()
              trigger.focus()
            }
          }}
        >
          <div
            ref={previewFocusAnchorRef}
            tabIndex={-1}
            className="flex min-h-0 flex-1 flex-col overflow-clip outline-none"
          >
          {previewTarget?.kind === 'electrical' && (
            <>
              <SheetHeader className="border-b border-border px-5 py-4">
                <div className="flex items-center gap-2 pr-8">
                  <Badge variant="default" className="mono rounded-sm text-xs">
                    {previewTarget.lab.id}
                  </Badge>
                  <SheetTitle className="truncate text-base font-medium">
                    {previewTarget.lab.title}
                  </SheetTitle>
                </div>
                <SheetDescription className="tabular text-xs">
                  {previewTarget.lab.electricalSpec} · 断电空线安全起始态
                </SheetDescription>
              </SheetHeader>

              <ScrollArea className="min-h-0 flex-1">
                <div className="flex flex-col gap-4 p-5">
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">
                      GB/T 4728 标准电气原理图预览
                    </p>
                    <div className="overflow-hidden rounded-md border border-border bg-[var(--bp-bg)] p-1">
                      <ElectricalSchematicPreview lab={previewTarget.lab} />
                    </div>
                  </div>

                  <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-y-2 rounded-md border border-border bg-muted/30 p-3 text-xs">
                    <dt className="text-muted-foreground">实训方式</dt>
                    <dd className="text-foreground">3D 柜面 + 底部宽幅原理图双向接线</dd>
                    <dt className="text-muted-foreground">默认电机连片</dt>
                    <dd className="text-foreground">
                      {previewTarget.lab.defaultMotorBridge === 'NONE'
                        ? '无连片（六线引出）'
                        : '星形短接（Y）'}
                    </dd>
                    <dt className="text-muted-foreground">当前进度</dt>
                    <dd className="mono text-foreground">
                      {(() => {
                        const d = getPrimaryElectricalDraft(previewTarget.lab.id)
                        return d
                          ? `${formatEntryModeLabel(d.entryMode)} · 已接 ${formatWireFraction(d)}（${d.completedSteps}/${d.totalSteps} 步）`
                          : '未开始'
                      })()}
                    </dd>
                  </dl>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-muted-foreground">
                        必备元器件 BOM（点击可直达 3D 拆解百科）
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {previewTarget.lab.bomItems.map((item) => {
                        const pediaId = resolvePediaIdFromBomText(item)
                        if (!pediaId) {
                          return (
                            <Badge key={item} variant="secondary" className="rounded-sm text-xs font-normal">
                              {item}
                            </Badge>
                          )
                        }
                        return (
                          <Tooltip key={item}>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                onClick={() => {
                                  setPreviewTarget(null)
                                  openPedia(pediaId)
                                }}
                                className="h-6 gap-1 rounded-sm px-2 text-xs font-normal"
                              >
                                <Box className="size-3 text-primary" />
                                <span>{item}</span>
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent side="top">点击进入 3D 百科拆解查看结构与端子</TooltipContent>
                          </Tooltip>
                        )
                      })}
                    </div>
                  </div>

                  <Separator />

                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">闭环验机核心要点</p>
                    <p className="text-sm leading-relaxed text-foreground">
                      {previewTarget.lab.verificationRule}
                    </p>
                  </div>
                </div>
              </ScrollArea>

              <SheetFooter className="border-t border-border bg-sidebar px-5 py-3.5">
                {(() => {
                  const guidedDraft = getResumableElectricalDraft(previewTarget.lab.id, 'guided')
                  return (
                    <div className="flex w-full gap-2">
                      <Button
                        type="button"
                        size="default"
                        className="flex-1 gap-1.5 text-xs font-semibold"
                        onClick={() =>
                          launchElectrical(previewTarget.lab.id, previewTarget.lab.title, 'guided')
                        }
                      >
                        <Play className="size-3.5" />
                        <span>
                          {guidedDraft
                            ? `继续上次接线 · ${formatWireFraction(guidedDraft)}`
                            : '进入引导接线（空线断电）'}
                        </span>
                      </Button>
                      {guidedDraft && (
                        <Button
                          type="button"
                          size="default"
                          variant="outline"
                          className="gap-1 text-xs"
                          onClick={() =>
                            launchElectrical(
                              previewTarget.lab.id,
                              previewTarget.lab.title,
                              'guided',
                              { fresh: true },
                            )
                          }
                        >
                          <RotateCcw className="size-3.5" />
                          <span>重新开始</span>
                        </Button>
                      )}
                    </div>
                  )
                })()}
                <div className="grid w-full grid-cols-3 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-xs"
                    onClick={() =>
                      launchElectrical(previewTarget.lab.id, previewTarget.lab.title, 'autonomous')
                    }
                  >
                    自主接线
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-xs"
                    onClick={() =>
                      launchElectrical(previewTarget.lab.id, previewTarget.lab.title, 'demo')
                    }
                  >
                    标准示范
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-xs"
                    onClick={() =>
                      launchElectrical(
                        previewTarget.lab.id,
                        previewTarget.lab.title,
                        'troubleshoot',
                      )
                    }
                  >
                    排故练手
                  </Button>
                </div>
              </SheetFooter>
            </>
          )}

          {previewTarget?.kind === 'plc' && (
            <>
              <SheetHeader className="border-b border-border px-5 py-4">
                <div className="flex items-center gap-2 pr-8">
                  <Badge variant="default" className="mono rounded-sm text-xs">
                    {previewTarget.scene.id}
                  </Badge>
                  <SheetTitle className="truncate text-base font-medium">
                    {previewTarget.scene.title}
                  </SheetTitle>
                </div>
                <SheetDescription className="mono text-xs">
                  {previewTarget.scene.ioScale} · 跨品牌自由 I/O 映射
                </SheetDescription>
              </SheetHeader>

              <ScrollArea className="min-h-0 flex-1">
                <div className="flex flex-col gap-4 p-5">
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">
                      P&amp;ID 工艺流程与 I/O 拓扑简图
                    </p>
                    <div className="overflow-hidden rounded-md border border-border bg-[var(--bp-bg)]">
                      <PlcTopologyPreview scene={previewTarget.scene} />
                    </div>
                  </div>

                  <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-y-2 rounded-md border border-border bg-muted/30 p-3 text-xs">
                    <dt className="text-muted-foreground">内置触摸屏</dt>
                    <dd className="text-foreground">
                      {previewTarget.scene.includesHmi ? '含 7 寸组态触摸屏' : '无独立触摸屏'}
                    </dd>
                    <dt className="text-muted-foreground">模拟量通道</dt>
                    <dd className="text-foreground">
                      {previewTarget.scene.hasAnalog ? '含 AI / AO 连续量' : '开关量 DI / DO'}
                    </dd>
                    <dt className="text-muted-foreground">支持控制器</dt>
                    <dd className="text-foreground">内置软 PLC / 西门子 / 三菱</dd>
                    <dt className="text-muted-foreground">示范与模板</dt>
                    <dd className="text-foreground">
                      {isBenchmarkAutomationSceneId(previewTarget.scene.id)
                        ? '含内置示范程序与离线模板'
                        : '标准配置'}
                    </dd>
                  </dl>

                  <div className="space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">
                      关联核心器件（点击直达 3D 拆解百科）
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {resolvePediaDevicesForScene(previewTarget.scene).map((dev) => (
                        <Button
                          key={dev.id}
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            setPreviewTarget(null)
                            openPedia(dev.id)
                          }}
                          className="h-6 gap-1 rounded-sm px-2 text-xs font-normal"
                        >
                          <Box className="size-3 text-primary" />
                          <span>
                            {dev.gbSymbol} · {dev.name}
                          </span>
                        </Button>
                      ))}
                    </div>
                  </div>

                  <Separator />

                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">三维机构与传感配置</p>
                    <p className="text-sm leading-relaxed text-foreground">
                      {previewTarget.scene.mechanismSummary}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">工艺与安全联锁要点</p>
                    <p className="text-sm leading-relaxed text-foreground">
                      {previewTarget.scene.safetyRule}
                    </p>
                  </div>
                </div>
              </ScrollArea>

              <SheetFooter className="flex-col gap-2 border-t border-border bg-sidebar px-5 py-3.5">
                {(() => {
                  const sc = previewTarget.scene
                  const scDraft = getPrimaryPlcDraft(sc.id)
                  const isCoding = Boolean(
                    scDraft && (scDraft.modeKey === 'guided' || scDraft.modeKey === 'autonomous'),
                  )
                  return (
                    <div className="flex w-full gap-2">
                      <Button
                        type="button"
                        size="default"
                        className="flex-1 gap-1.5 text-xs font-semibold"
                        data-testid="plc-sheet-enter-primary"
                        onClick={() => {
                          if (scDraft && isCoding) {
                            launchPlc(sc, scDraft.modeKey as 'guided' | 'autonomous', {
                              openLadderCoding: true,
                            })
                          } else {
                            launchPlc(sc, 'demo', { openLadderCoding: false })
                          }
                        }}
                      >
                        <Play className="size-3.5" />
                        <span>{isCoding ? '继续上次编程' : scDraft ? '继续实训' : '进入实训'}</span>
                      </Button>
                      {scDraft && (
                        <Button
                          type="button"
                          size="default"
                          variant="outline"
                          className="gap-1 text-xs"
                          onClick={() => {
                            const resetMode = (
                              isCoding ? scDraft.modeKey : 'demo'
                            ) as 'demo' | 'guided' | 'autonomous'
                            launchPlc(sc, resetMode, {
                              openLadderCoding: resetMode !== 'demo',
                              fresh: true,
                            })
                          }}
                        >
                          <RotateCcw className="size-3.5" />
                          <span>重新开始</span>
                        </Button>
                      )}
                    </div>
                  )
                })()}
                <div className="grid w-full grid-cols-3 gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-xs"
                    data-testid="plc-sheet-mode-demo"
                    onClick={() =>
                      launchPlc(previewTarget.scene, 'demo', { openLadderCoding: true })
                    }
                  >
                    标准示范
                  </Button>
                  {isPlcEditorOpenScene(previewTarget.scene.id) ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="text-xs"
                        data-testid="plc-sheet-mode-guided"
                        onClick={() =>
                          launchPlc(previewTarget.scene, 'guided', { openLadderCoding: true })
                        }
                      >
                        引导编程
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="text-xs"
                        data-testid="plc-sheet-mode-autonomous"
                        onClick={() =>
                          launchPlc(previewTarget.scene, 'autonomous', { openLadderCoding: true })
                        }
                      >
                        自主编程
                      </Button>
                    </>
                  ) : (
                    <>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex w-full" tabIndex={0}>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled
                              className="pointer-events-none w-full text-xs"
                              data-testid="plc-sheet-mode-guided"
                            >
                              引导编程
                            </Button>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-64 text-xs">
                          {PLC_EDITOR_UNAVAILABLE_REASON}
                        </TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex w-full" tabIndex={0}>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled
                              className="pointer-events-none w-full text-xs"
                              data-testid="plc-sheet-mode-autonomous"
                            >
                              自主编程
                            </Button>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-64 text-xs">
                          {PLC_EDITOR_UNAVAILABLE_REASON}
                        </TooltipContent>
                      </Tooltip>
                    </>
                  )}
                </div>
              </SheetFooter>
            </>
          )}

          {previewTarget?.kind === 'pedia_family' && (
            <>
              <SheetHeader className="border-b border-border px-5 py-4">
                <div className="flex items-center gap-2 pr-8">
                  <Badge variant="default" className="mono rounded-sm text-xs">
                    {previewTarget.family.count} 种
                  </Badge>
                  <SheetTitle className="truncate text-base font-medium">
                    {previewTarget.family.name}
                  </SheetTitle>
                </div>
                <SheetDescription className="mono text-xs">
                  {previewTarget.family.codeExamples}
                </SheetDescription>
              </SheetHeader>

              <ScrollArea className="min-h-0 flex-1">
                <div className="flex flex-col gap-4 p-5">
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">家族内部结构剖面示意</p>
                    <div className="overflow-hidden rounded-md border border-border bg-[var(--bp-bg)]">
                      <PediaExplodePreview family={previewTarget.family} />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">包含标准器件（点击直跳 3D 拆解）</p>
                    <div className="flex flex-wrap gap-1.5">
                      {DEVICE_PEDIA_CATALOG.filter((d) => d.family === previewTarget.family.id).map(
                        (dev) => (
                          <Button
                            key={dev.id}
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => {
                              setPreviewTarget(null)
                              openPedia(dev.id)
                            }}
                            className="h-6 gap-1 rounded-sm px-2 text-xs font-normal"
                          >
                            <span className="mono font-semibold text-primary">{dev.gbSymbol}</span>
                            <span>{dev.name}</span>
                          </Button>
                        ),
                      )}
                    </div>
                  </div>
                </div>
              </ScrollArea>

              <SheetFooter className="border-t border-border bg-sidebar px-5 py-3.5">
                <Button
                  type="button"
                  size="default"
                  className="w-full gap-1.5 text-xs font-semibold"
                  onClick={() => {
                    const first =
                      DEVICE_PEDIA_CATALOG.find(
                        (d) =>
                          d.family === previewTarget.family.id &&
                          INSTALLED_PEDIA_ASSET_IDS.has(d.id),
                      ) ?? DEVICE_PEDIA_CATALOG[0]
                    setPreviewTarget(null)
                    openPedia(first?.id ?? 'contactor-ac')
                  }}
                >
                  <Box className="size-3.5" />
                  <span>进入 3D 元器件拆解百科</span>
                </Button>
              </SheetFooter>
            </>
          )}
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={pendingRestart !== null} onOpenChange={(open) => !open && setPendingRestart(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>重新开始 {pendingRestart?.sceneId} 的{restartLabel}？</AlertDialogTitle>
            <AlertDialogDescription>
              将清空本模式的草稿和进度，此操作无法撤销。其他模式的草稿和另存的工程文件会保留。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmRestart}>清空并重新开始</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        isWorkbench={false}
        theme={theme}
        onOpenElectricalLab={(id) => {
          const lab = ELECTRICAL_LABS.find((l) => l.id === id)
          launchElectrical(id, lab?.title ?? '通用变频器调试台', 'guided')
        }}
        onOpenAutomationScene={(id) => {
          const sc = AUTOMATION_SCENES.find((s) => s.id === id)
          if (sc) {
            const scDraft = getPrimaryPlcDraft(sc.id)
            if (scDraft && (scDraft.modeKey === 'guided' || scDraft.modeKey === 'autonomous')) {
              launchPlc(sc, scDraft.modeKey, { openLadderCoding: true })
            } else {
              launchPlc(sc, 'demo', { openLadderCoding: false })
            }
          } else {
            openScene(id, id, 'SOFT_IO_MAPPING')
          }
        }}
        onOpenPediaDevice={(id) => openPedia(id)}
        onToggleTheme={toggleTheme}
      />
    </div>
  )
}
