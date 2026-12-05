import { useState } from 'react'
import { HelpCircle, X } from 'lucide-react'
import { motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'

export interface WorkbenchOnboardingBannerProps {
  readonly open: boolean
  readonly isAutomationScene: boolean
  readonly onClose: () => void
}

const ELECTRICAL_STEPS = [
  {
    title: '多机位切换与视角操作',
    body: '系统已自动聚焦配电柜工位。在空白处拖拽可微调角度，滚轮专职缩放；按 1/2/3/4 或使用右下角机位胶囊可在「柜面 / 电机 / 岛台 / 漫游」间快速切换。',
  },
  {
    title: '步骤向导与标准原理图联动',
    body: '左侧停靠栏随实际接线实时推进；切至「原理图」页签时面板将自动展宽，可点击图纸两端端子直接接线或弹出独立对照窗。',
  },
  {
    title: '直观 3D 接线与快捷紧固（E 键）',
    body: '按 W 切至布线工具，点击起点端子后可直接在 3D 柜面或快捷落点浮窗点选终点；规范施工档下，悬停未紧固螺钉按 E 键即可拧紧。',
  },
  {
    title: '3D 直点万用表与实训录屏',
    body: '按 M 打开右侧「仪表」页签，在 3D 或原理图端子上左键放红表笔、Shift+左键放黑表笔（测电阻前须断电）；顶栏一键流式录屏保存作业。',
  },
] as const

const AUTOMATION_STEPS = [
  {
    title: '双工位工业实训台视角',
    body: '右侧工业铝型材工艺岛台承载自动化被控设备，左侧为 PLC 控制柜；使用右下角机位按钮或按 1/2/3/4 快速切换观察角度。',
  },
  {
    title: '一键运行与 3D I/O 浮标',
    body: '顶栏提供「运行 / 暂停」与「3D I/O」开关；开启后单击设备旁悬浮地址标签即可在线强制测试输入输出信号。',
  },
  {
    title: '自由 I/O 映射与内置触摸屏',
    body: '顶栏一键打开「I/O 映射」拖拽或编辑西门子/三菱地址（内置真机免覆盖模板），并可打开 7 寸虚拟工业触摸屏组态操控。',
  },
  {
    title: '对接博途 TIA / GX Works2 与实体 PLC',
    body: '右侧「联调」面板支持一键导出博途与三菱离线模板，直连本地仿真器或局域网实体 PLC，断线 60 ms 自动安全急停。',
  },
] as const

export function WorkbenchOnboardingBanner({
  open,
  isAutomationScene,
  onClose,
}: WorkbenchOnboardingBannerProps) {
  const [stepIdx, setStepIdx] = useState(0)
  if (!open) return null

  const steps = isAutomationScene ? AUTOMATION_STEPS : ELECTRICAL_STEPS
  const safeIdx = Math.min(stepIdx, steps.length - 1)
  const current = steps[safeIdx]!

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className="pointer-events-auto absolute top-3 right-3 z-20 w-80"
    >
      <Card className="gap-2 py-2.5 shadow-lg">
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 px-3 py-0">
          <CardTitle className="flex items-center gap-1.5 text-xs font-semibold">
            <HelpCircle className="size-3.5 text-primary" />
            <span>
              快速上手 ({safeIdx + 1}/{steps.length}) · {current.title}
            </span>
          </CardTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={onClose}
            aria-label="关闭新手引导"
          >
            <X className="size-3.5" />
          </Button>
        </CardHeader>
        <CardContent className="px-3 py-0">
          <p className="text-xs leading-relaxed text-muted-foreground">{current.body}</p>
        </CardContent>
        <CardFooter className="flex items-center justify-between px-3 pt-1 pb-0">
          <Button type="button" variant="ghost" size="xs" onClick={onClose}>
            跳过引导
          </Button>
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
