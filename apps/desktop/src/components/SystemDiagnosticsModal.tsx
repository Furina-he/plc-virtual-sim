import { useEffect, useState } from 'react'
import { UPI_BYTE_LENGTH } from '@plc-sim/core'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import { useModalHotkeyIsolation } from '@/lib/hotkeys'
import { useSimTelemetryStore } from '@/store/sim-telemetry-store'
import type { SerializedCircuitSnapshot } from '@/worker/sim-protocol'

export interface SystemDiagnosticsModalProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly runtimeMode: string
  readonly simSnap?: SerializedCircuitSnapshot | null
  readonly webglReady?: boolean
}

export function SystemDiagnosticsModal(props: SystemDiagnosticsModalProps) {
  useModalHotkeyIsolation(props.open)
  const storeSnap = useSimTelemetryStore((s) =>
    props.open && props.simSnap === undefined ? s.uiSnapshot : null,
  )
  const simSnap = props.simSnap !== undefined ? props.simSnap : storeSnap

  const coi = typeof window !== 'undefined' ? window.crossOriginIsolated : false
  const hasSab = typeof SharedArrayBuffer === 'function'
  const origin = typeof window !== 'undefined' ? window.location.origin : 'n/a'
  const bridge = simSnap?.plcBridge

  const [offlineGuardInfo, setOfflineGuardInfo] = useState<{
    readonly active: boolean
    readonly blockedCount: number
    readonly lastBlockedUrl: string | null
  } | null>(null)

  useEffect(() => {
    if (!props.open || typeof window === 'undefined' || !window.plcDesktop) return
    let active = true
    void window.plcDesktop
      .getRuntimeInfo()
      .then((info) => {
        if (!active) return
        const logs = info.blockedNetworkLogs ?? []
        setOfflineGuardInfo({
          active: info.offlineGuardActive !== false,
          blockedCount: info.blockedNetworkCount ?? 0,
          lastBlockedUrl: logs.length > 0 ? logs[logs.length - 1]!.url : null,
        })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [props.open])

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[460px]" aria-label="关于与系统诊断">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">关于与系统诊断</DialogTitle>
          <DialogDescription className="text-xs">
            平台运行环境、共享内存隔离及仿真引擎诊断遥测
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <h3 className="text-xs font-semibold text-muted-foreground">平台信息</h3>
            <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-y-1 rounded-md border border-border bg-muted/30 p-2.5 text-xs">
              <dt className="text-muted-foreground">软件名称</dt>
              <dd className="text-foreground">电气控制与 PLC 应用技术虚拟仿真教学软件</dd>
              <dt className="text-muted-foreground">运行环境</dt>
              <dd className="mono text-foreground">{props.runtimeMode}</dd>
              <dt className="text-muted-foreground">桌面协议源</dt>
              <dd className="mono truncate text-foreground">{origin}</dd>
            </dl>
          </div>

          <Separator />

          <div className="flex flex-col gap-1.5">
            <h3 className="text-xs font-semibold text-muted-foreground">
              核心引擎与内存隔离状态
            </h3>
            <dl className="grid grid-cols-[104px_minmax(0,1fr)] gap-y-1 rounded-md border border-border bg-muted/30 p-2.5 text-xs">
              <dt className="text-muted-foreground">跨源隔离 (COI)</dt>
              <dd className="mono text-foreground">
                {coi ? '已启用 (COOP + COEP)' : '未启用'}
              </dd>
              <dt className="text-muted-foreground">共享内存 (SAB)</dt>
              <dd className="mono text-foreground">
                {hasSab ? `可用 · UPI ${UPI_BYTE_LENGTH} B` : '不可用'}
              </dd>
              <dt className="text-muted-foreground">WebGL 硬件渲染</dt>
              <dd className="mono text-foreground">
                {props.webglReady === false ? '无头降级' : '正常'}
              </dd>
              {offlineGuardInfo && (
                <>
                  <dt className="text-muted-foreground">离线外网拦截</dt>
                  <dd className="mono tabular text-foreground">
                    {offlineGuardInfo.active
                      ? `已启用 · 阻断 ${offlineGuardInfo.blockedCount} 次`
                      : '未启用'}
                  </dd>
                </>
              )}
              {simSnap && (
                <>
                  <dt className="text-muted-foreground">仿真计算周期</dt>
                  <dd className="mono tabular text-foreground">
                    100 Hz · Tick #{simSnap.upiHeader.tick}
                  </dd>
                  <dt className="text-muted-foreground">外联桥接代次</dt>
                  <dd className="mono tabular text-foreground">
                    Epoch #{bridge?.sessionEpoch ?? 0} · RTT{' '}
                    {bridge?.lastRttUs ? `${(bridge.lastRttUs / 1000).toFixed(2)} ms` : '—'}
                  </dd>
                </>
              )}
            </dl>
          </div>

          <Separator />

          <div className="flex flex-col gap-1">
            <h3 className="text-xs font-semibold text-muted-foreground">
              离线资产与开源许可声明
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              本平台所有三维元器件模型、物理/电路计算引擎与离线字体均已完整离线打包，零云端依赖；全部开源依赖及模型来源均登记于仓库
              THIRD_PARTY_NOTICES.md。
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
