import { useState } from 'react'
import type { PlcBrand } from '@plc-sim/core'
import type { TagValue } from '@plc-sim/plc-runtime'
import { ChevronLeft, ChevronRight, Info, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import {
  formatLiveTagValue,
  lookupWatchValue,
  type LadderVariableRow,
} from './ladder-model'

export interface LadderVariableTableProps {
  readonly collapsed: boolean
  readonly onToggleCollapse: () => void
  readonly brand: PlcBrand
  readonly variables: readonly LadderVariableRow[]
  readonly liveWatch: Readonly<Record<string, TagValue>> | null
  readonly onlineRunning: boolean
  readonly readOnly: boolean
  readonly doubleCoilOperands: readonly string[]
  readonly onAddLocalVariable: (name: string, type: 'BOOL' | 'INT' | 'TON' | 'TOF' | 'CTU') => string | null
  readonly onPickSymbol?: (symbol: string) => void
}

export function LadderVariableTable(props: LadderVariableTableProps) {
  const [addOpen, setAddOpen] = useState(false)
  const [newVarName, setNewVarName] = useState('')
  const [newVarType, setNewVarType] = useState<'BOOL' | 'INT' | 'TON' | 'TOF' | 'CTU'>('BOOL')
  const [addError, setAddError] = useState<string | null>(null)

  const doubleCoilSet = new Set(props.doubleCoilOperands.map((s) => s.toUpperCase()))

  const handleSubmitLocalVar = () => {
    const cleaned = newVarName.trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(cleaned)) {
      setAddError('变量名需以字母或下划线开头，仅含字母/数字/下划线')
      return
    }
    const err = props.onAddLocalVariable(cleaned, newVarType)
    if (err) {
      setAddError(err)
      return
    }
    setNewVarName('')
    setAddError(null)
    setAddOpen(false)
  }

  if (props.collapsed) {
    return (
      <div
        className="flex h-full w-8 shrink-0 flex-col items-center border-r border-border bg-sidebar py-2"
        data-testid="ladder-var-table-collapsed"
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={props.onToggleCollapse}
              aria-label="展开变量表"
              data-testid="ladder-var-table-toggle"
            >
              <ChevronRight className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">展开地址槽位变量表</TooltipContent>
        </Tooltip>
        <span className="mt-2 text-[11px] font-medium text-muted-foreground [writing-mode:vertical-rl]">
          变量表
        </span>
      </div>
    )
  }

  return (
    <aside
      className="flex h-full w-[224px] shrink-0 flex-col border-r border-border bg-sidebar"
      aria-label="地址槽位变量表"
      data-testid="ladder-var-table"
    >
      {/* Header */}
      <div className="flex h-8 shrink-0 items-center justify-between gap-1 border-b border-border px-2">
        <div className="flex min-w-0 items-center gap-1">
          <span className="truncate text-xs font-semibold text-foreground">
            变量表 ({props.variables.length})
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                className="inline-flex size-4 cursor-help items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
                tabIndex={0}
              >
                <Info className="size-3" />
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-72 text-xs leading-relaxed">
              定时器 / 计数器采用 IEC 61131-3 标准形式（TON + PT 时间值），不模拟三菱 OUT T0 K50 写法；局部变量由内置软 PLC 自动分配{props.brand === 'MITSUBISHI' ? '（M100+ / D0+）' : '（M10.0+ / MW20+）'}。
            </TooltipContent>
          </Tooltip>
        </div>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={props.onToggleCollapse}
              aria-label="折叠变量表"
              data-testid="ladder-var-table-toggle"
            >
              <ChevronLeft className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">折叠变量表，让画布占满宽度</TooltipContent>
        </Tooltip>
      </div>

      {/* IEC Timer brand note */}
      <div className="shrink-0 border-b border-border/70 bg-muted/30 px-2 py-1 text-[11px] leading-tight text-muted-foreground">
        IEC 定时器（TON + PT）对照{props.brand === 'MITSUBISHI' ? '三菱 T0 Kx' : '西门子 S7-TON'}
      </div>

      {/* Column headers */}
      <div className="grid shrink-0 grid-cols-[50px_minmax(0,1fr)_36px] gap-1 border-b border-border bg-muted/20 px-2 py-1 text-[11px] font-medium text-muted-foreground">
        <span>地址</span>
        <span>符号 / 接入设备</span>
        <span className="text-right">值</span>
      </div>

      {/* Rows */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="divide-y divide-border/50">
          {props.variables.map((row) => {
            const isDoubleCoil = doubleCoilSet.has(row.symbol.toUpperCase())
            const liveVal = props.onlineRunning
              ? lookupWatchValue(
                  props.liveWatch,
                  row.dataType === 'TON' || row.dataType === 'TOF'
                    ? `${row.symbol}.ET`
                    : row.dataType === 'CTU'
                      ? `${row.symbol}.CV`
                      : row.symbol,
                )
              : undefined
            const liveText = props.onlineRunning
              ? formatLiveTagValue(liveVal, row.dataType)
              : '—'
            const isBitOn = typeof liveVal === 'boolean' && liveVal

            return (
              <div
                key={row.symbol}
                role="button"
                tabIndex={0}
                onClick={() => props.onPickSymbol?.(row.symbol)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    props.onPickSymbol?.(row.symbol)
                  }
                }}
                data-testid={`ladder-var-row-${row.symbol}`}
                className={cn(
                  'grid cursor-pointer grid-cols-[50px_minmax(0,1fr)_36px] items-start gap-1 px-2 py-1.5 text-xs hover:bg-muted/40',
                  isDoubleCoil && 'bg-[var(--signal-warn-bg)]/60',
                )}
              >
                <div className="flex flex-col gap-0.5">
                  <span
                    className={cn(
                      'mono font-semibold leading-tight',
                      row.direction === 'INPUT'
                        ? 'text-primary'
                        : row.direction === 'OUTPUT'
                          ? 'text-[var(--signal-ok-text)]'
                          : 'text-muted-foreground',
                    )}
                  >
                    {row.address}
                  </span>
                  <span className="mono text-[10px] text-muted-foreground">
                    {row.dataType}
                  </span>
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="truncate font-medium text-foreground" title={row.deviceLabel}>
                      {row.deviceLabel}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mono truncate text-[10px] text-muted-foreground">
                      {row.symbol}
                    </span>
                    {row.rebound && (
                      <Badge
                        variant="outline"
                        data-testid={`ladder-var-rebound-${row.symbol}`}
                        className="h-4 border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-1 text-[10px] text-[var(--signal-warn-text)]"
                      >
                        已改绑
                      </Badge>
                    )}
                    {isDoubleCoil && (
                      <Badge
                        variant="outline"
                        className="h-4 border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-1 text-[10px] text-[var(--signal-warn-text)]"
                      >
                        双线圈
                      </Badge>
                    )}
                  </div>
                </div>

                <span
                  className={cn(
                    'mono text-right text-xs font-semibold tabular-nums',
                    isBitOn
                      ? 'text-[var(--signal-run)]'
                      : 'text-muted-foreground',
                  )}
                >
                  {liveText}
                </span>
              </div>
            )
          })}
        </div>
      </ScrollArea>

      {/* Footer: + 局部变量 */}
      <div className="shrink-0 border-t border-border p-1.5">
        <Popover open={addOpen} onOpenChange={setAddOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={props.readOnly}
              className="w-full gap-1 text-xs"
              data-testid="ladder-add-local-var-btn"
            >
              <Plus className="size-3.5" />
              <span>局部变量</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-60 p-3" align="start" side="top">
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-foreground">新增软 PLC 局部变量</p>
              <Input
                value={newVarName}
                onChange={(e) => {
                  setNewVarName(e.target.value)
                  setAddError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleSubmitLocalVar()
                  }
                }}
                placeholder="如 flag_run / step_cnt"
                className="mono h-7 text-xs"
                data-testid="ladder-new-var-name"
              />
              <Select
                value={newVarType}
                onValueChange={(v) =>
                  setNewVarType(v as 'BOOL' | 'INT' | 'TON' | 'TOF' | 'CTU')
                }
              >
                <SelectTrigger className="h-7 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="BOOL" className="text-xs">
                    BOOL（中间继电器 {props.brand === 'MITSUBISHI' ? 'M100+' : 'M10.0+'}）
                  </SelectItem>
                  <SelectItem value="INT" className="text-xs">
                    INT（整数寄存器 {props.brand === 'MITSUBISHI' ? 'D0+' : 'MW20+'}）
                  </SelectItem>
                  <SelectItem value="TON" className="text-xs">
                    TON（接通延时定时器）
                  </SelectItem>
                  <SelectItem value="TOF" className="text-xs">
                    TOF（断开延时定时器）
                  </SelectItem>
                  <SelectItem value="CTU" className="text-xs">
                    CTU（加计数器）
                  </SelectItem>
                </SelectContent>
              </Select>
              {addError && <p className="text-[11px] text-[var(--signal-err-text)]">{addError}</p>}
              <Button
                type="button"
                size="xs"
                onClick={handleSubmitLocalVar}
                data-testid="ladder-new-var-confirm"
              >
                添加并自动分配地址
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </aside>
  )
}
