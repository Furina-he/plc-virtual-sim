import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, HelpCircle, X } from 'lucide-react'
import { motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'

export interface WorkbenchOnboardingBannerProps {
  readonly open: boolean
  readonly isAutomationScene: boolean
  readonly avoidTopRight?: boolean
  /** When true (e.g. bottom ladder/schematic dock open or short 3D strip), auto-minimizes to a non-occluding corner pill. */
  readonly compactViewport?: boolean
  readonly onClose: () => void
  readonly onDisableAll?: () => void
}

const ELECTRICAL_STEPS = [
  {
    title: '3D 视角与单台聚焦',
    body: '左键空白拖拽平移视角、右键拖拽旋转观察、滚轮沿光标缩放；按 1/2/3/4 或点视口上方工具栏机位按钮可在柜面与电机间切换。',
  },
  {
    title: '步骤向导与智能接线',
    body: '左侧停靠栏随接线实时推进；引导接线步骤下直接点选端子即可拉线，也可按 W 切至布线工具；悬停未紧固端子按 E 快捷拧紧。',
  },
  {
    title: '台面 3D 万用表与排故记录',
    body: '按 M 呼出台面数字万用表，左键红表笔 / Shift+左键黑表笔（测电阻前须断电）；排故模式左栏会自动记录每次测量读数供带入工单。',
  },
  {
    title: '交互原理图与流式录屏',
    body: '底栏一键展开 GB/T 4728 交互原理图或弹出独立副窗；顶栏可随时启动离线流式录屏保存实训作业。',
  },
] as const

const AUTOMATION_STEPS = [
  {
    title: '工艺岛台与 3D I/O 浮标',
    body: '默认纯净呈现当前自动化工艺台；左键平移、右键 360° 环绕观察；开启顶栏「3D I/O」后点击悬浮地址标签即可在线强制信号。',
  },
  {
    title: '内置可视化梯形图编程',
    body: '切至顶栏「编程专注」或展开底栏「梯形图」即可零外部环境查看示范 LD、完成引导填空或自主编程并运行自检。',
  },
  {
    title: '自由 I/O 映射与任务向导',
    body: '打开顶栏「I/O 映射」可开启顶部「任务向导」按三步完成绑定，并一键切换西门子 / 三菱真机防清零偏移模板。',
  },
  {
    title: '虚实联调与断线安全冻结',
    body: '右侧「联调」面板支持直连西门子博途 / 三菱 GX Works2 与实体 PLC，状态栏实时显示同步延迟，断线自动安全急停并支持查看原因。',
  },
] as const

export function WorkbenchOnboardingBanner({
  open,
  isAutomationScene,
  avoidTopRight = false,
  compactViewport = false,
  onClose,
  onDisableAll,
}: WorkbenchOnboardingBannerProps) {
  const [stepIdx, setStepIdx] = useState(0)
  const [expandedInCompact, setExpandedInCompact] = useState(false)

  useEffect(() => {
    if (!compactViewport) {
      setExpandedInCompact(false)
    }
  }, [compactViewport])

  if (!open) return null

  const steps = isAutomationScene ? AUTOMATION_STEPS : ELECTRICAL_STEPS
  const safeIdx = Math.min(stepIdx, steps.length - 1)
  const current = steps[safeIdx]!

  if (compactViewport && !expandedInCompact) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.14, ease: 'easeOut' }}
        data-testid="workbench-onboarding-banner"
        data-onboarding-kind={isAutomationScene ? 'automation' : 'electrical'}
        data-minimized="true"
        className="pointer-events-auto absolute bottom-2.5 left-2.5 z-20 flex items-center gap-0.5 rounded-md border border-border bg-card/92 p-0.5 shadow-md backdrop-blur-xs"
      >
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => setExpandedInCompact(true)}
          data-testid="workbench-onboarding-expand"
          className="h-6 gap-1.5 px-2 text-xs font-medium text-foreground"
        >
          <HelpCircle className="size-3.5 text-primary" />
          <span>
            快速上手 ({safeIdx + 1}/{steps.length})
          </span>
          <ChevronUp className="size-3 text-muted-foreground" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={onClose}
          aria-label="关闭新手引导"
          className="size-6 text-muted-foreground hover:text-foreground"
        >
          <X className="size-3" />
        </Button>
      </motion.div>
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      data-testid="workbench-onboarding-banner"
      data-onboarding-kind={isAutomationScene ? 'automation' : 'electrical'}
      data-minimized="false"
      className={
        avoidTopRight
          ? 'pointer-events-auto absolute bottom-10 left-3 z-20 w-80'
          : 'pointer-events-auto absolute bottom-10 right-3 z-20 w-80'
      }
    >
      <Card className="gap-2 py-2.5 shadow-lg">
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 px-3 py-0">
          <CardTitle className="flex items-center gap-1.5 text-xs font-semibold">
            <HelpCircle className="size-3.5 text-primary" />
            <span>
              快速上手 ({safeIdx + 1}/{steps.length}) · {current.title}
            </span>
          </CardTitle>
          <div className="flex items-center gap-0.5">
            {compactViewport && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => setExpandedInCompact(false)}
                aria-label="收起为角标"
              >
                <ChevronDown className="size-3.5" />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={onClose}
              aria-label="关闭新手引导"
            >
              <X className="size-3.5" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="px-3 py-0">
          <p className="text-xs leading-relaxed text-muted-foreground">{current.body}</p>
        </CardContent>
        <CardFooter className="flex items-center justify-between px-3 pt-1 pb-0">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onClose}
              data-testid="workbench-onboarding-skip"
            >
              跳过引导
            </Button>
            {onDisableAll && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={onDisableAll}
                data-testid="workbench-onboarding-disable-all"
                className="text-muted-foreground"
              >
                不再提示
              </Button>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {safeIdx > 0 && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setStepIdx(safeIdx - 1)}
              >
                上一步
              </Button>
            )}
            {safeIdx < steps.length - 1 ? (
              <Button
                type="button"
                variant="default"
                size="xs"
                onClick={() => setStepIdx(safeIdx + 1)}
              >
                下一步
              </Button>
            ) : (
              <Button type="button" variant="default" size="xs" onClick={onClose}>
                开始实训
              </Button>
            )}
          </div>
        </CardFooter>
      </Card>
    </motion.div>
  )
}
