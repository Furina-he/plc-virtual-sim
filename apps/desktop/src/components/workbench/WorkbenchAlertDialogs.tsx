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
import { Button } from '@/components/ui/button'
import type { ElectricalEntryMode } from '@/store/workbench-store'

export type PendingWorkbenchAlert =
  | {
      readonly kind: 'live_mode_switch'
      readonly sceneId: string
      readonly mode: ElectricalEntryMode
      readonly isSameScene: boolean
    }
  | {
      readonly kind: 'live_clear_wires'
    }
  | {
      readonly kind: 'cross_scene_switch'
      readonly sceneId: string
      readonly mode: ElectricalEntryMode
      readonly wireCount: number
    }
  | {
      readonly kind: 'same_scene_mode_wires'
      readonly sceneId: string
      readonly mode: ElectricalEntryMode
      readonly wireCount: number
    }
  | {
      readonly kind: 'recording_leave'
      readonly destination: 'launcher' | 'pedia'
      readonly pediaDeviceId?: string
    }
  | {
      readonly kind: 'ladder_leave'
      readonly destination: 'launcher' | 'pedia'
      readonly pediaDeviceId?: string
    }

export interface WorkbenchAlertDialogsProps {
  readonly pendingAlert: PendingWorkbenchAlert | null
  readonly onDismiss: () => void
  readonly onPowerOffAndSwitch: (sceneId: string, mode: ElectricalEntryMode) => void
  readonly onPowerOffAndClearWires: () => void
  readonly onConfirmCrossSceneSwitch: (sceneId: string, mode: ElectricalEntryMode) => void
  readonly onConfirmSameSceneSwitch?: (
    sceneId: string,
    mode: ElectricalEntryMode,
    preserveWires: boolean,
  ) => void
  readonly onStopRecordingAndLeave: (destination: 'launcher' | 'pedia', pediaDeviceId?: string) => void
  readonly onSaveLadderAndLeave?: (destination: 'launcher' | 'pedia', pediaDeviceId?: string) => void
  readonly onDiscardLadderAndLeave?: (destination: 'launcher' | 'pedia', pediaDeviceId?: string) => void
}

/**
 * Preventive AlertDialogs providing one-click recovery paths (`DESIGN.md` Principles 2 & 6).
 *
 * - Offline same-scene mode switches and wire clearing NEVER trigger a modal (execute directly + undo).
 * - Live-power switches offer `[拉闸断电并切换]` directly.
 * - Leaving during active recording offers `[停止保存并返回]` / `[继续录屏]`.
 */
export function WorkbenchAlertDialogs(props: WorkbenchAlertDialogsProps) {
  const { pendingAlert } = props

  return (
    <AlertDialog
      open={Boolean(pendingAlert)}
      onOpenChange={(open) => {
        if (!open) props.onDismiss()
      }}
    >
      <AlertDialogContent>
        {pendingAlert?.kind === 'live_mode_switch' && (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>配电柜处于合闸带电状态</AlertDialogTitle>
              <AlertDialogDescription>
                安全规程禁止在通电状态下更换导线或重置模式。是否立即断开总断路器并完成切换？
                {pendingAlert.isSameScene ? '（切换后仍可按 Ctrl+Z 撤销恢复原接线）' : ''}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>保持当前状态</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  props.onDismiss()
                  props.onPowerOffAndSwitch(pendingAlert.sceneId, pendingAlert.mode)
                }}
              >
                拉闸断电并切换
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        )}

        {pendingAlert?.kind === 'live_clear_wires' && (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>配电柜处于合闸带电状态</AlertDialogTitle>
              <AlertDialogDescription>
                安全规程禁止带电拆线。是否立即拉闸断电并清空全部导线？（清空后按 Ctrl+Z 可撤销恢复）
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  props.onDismiss()
                  props.onPowerOffAndClearWires()
                }}
              >
                拉闸断电并清空
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        )}

        {pendingAlert?.kind === 'cross_scene_switch' && (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>确认切换至其他实训项目？</AlertDialogTitle>
              <AlertDialogDescription>
                当前配电柜已有 {pendingAlert.wireCount} 根已连接导线。切换至 {pendingAlert.sceneId}{' '}
                将开启新的实训会话，如需保留当前接线请先保存工程文件。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  props.onDismiss()
                  props.onConfirmCrossSceneSwitch(pendingAlert.sceneId, pendingAlert.mode)
                }}
              >
                确认切换实训
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        )}

        {pendingAlert?.kind === 'same_scene_mode_wires' && (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>
                切至{pendingAlert.mode === 'guided' ? '引导接线' : '自主接线'}前如何处理已有导线？
              </AlertDialogTitle>
              <AlertDialogDescription>
                当前配电柜已有 {pendingAlert.wireCount} 根导线。您可以保留已有接线继续
                {pendingAlert.mode === 'guided' ? '按步骤核对/补线' : '自主调整'}
                ，或清空导线从空白配电柜重新开始（清空后仍可按 Ctrl+Z 撤销）。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  props.onDismiss()
                  props.onConfirmSameSceneSwitch?.(pendingAlert.sceneId, pendingAlert.mode, false)
                }}
              >
                清空导线重来
              </Button>
              <AlertDialogAction
                onClick={() => {
                  props.onDismiss()
                  props.onConfirmSameSceneSwitch?.(pendingAlert.sceneId, pendingAlert.mode, true)
                }}
              >
                保留已有导线切换
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        )}

        {pendingAlert?.kind === 'recording_leave' && (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>当前正在录屏中</AlertDialogTitle>
              <AlertDialogDescription>
                离开工作台将中断当前录屏采集。您可以立即停止并保存已录制视频后再
                {pendingAlert.destination === 'pedia' ? '进入 3D 百科' : '返回实训大厅'}
                ，或留在当前界面继续录屏。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>继续录屏</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  props.onDismiss()
                  props.onStopRecordingAndLeave(
                    pendingAlert.destination,
                    pendingAlert.pediaDeviceId,
                  )
                }}
              >
                {pendingAlert.destination === 'pedia' ? '停止保存并进入百科' : '停止保存并返回'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        )}
        {pendingAlert?.kind === 'ladder_leave' && (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>梯形图存在未保存改动</AlertDialogTitle>
              <AlertDialogDescription>
                当前梯形图程序有尚未写入工程的修改。离开后当前场景将恢复标准示范程序，是否先保存到工程再离开？
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  props.onDismiss()
                  props.onDiscardLadderAndLeave?.(
                    pendingAlert.destination,
                    pendingAlert.pediaDeviceId,
                  )
                }}
              >
                放弃改动
              </Button>
              <AlertDialogAction
                onClick={() => {
                  props.onDismiss()
                  props.onSaveLadderAndLeave?.(
                    pendingAlert.destination,
                    pendingAlert.pediaDeviceId,
                  )
                }}
              >
                保存到工程并离开
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}
