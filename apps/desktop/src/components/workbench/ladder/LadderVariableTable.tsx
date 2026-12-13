import { useMemo, useState } from 'react'
import type { PlcBrand } from '@plc-sim/core'
import type { TagValue } from '@plc-sim/plc-runtime'
import { ChevronLeft, ChevronRight, Info, Plus, Search, X } from 'lucide-react'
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
  formatTiaDisplayAddress,
  lookupWatchValue,
  type LadderVarDirection,
  type LadderVariableRow,
} from './ladder-model'

type VarFilterTab = 'ALL' | LadderVarDirection

const FILTER_TABS: readonly { readonly id: VarFilterTab; readonly label: string }[] = [
  { id: 'ALL', label: '全部' },
  { id: 'INPUT', label: '输入' },
  { id: 'OUTPUT', label: '输出' },
  { id: 'LOCAL', label: '中间变量' },
]

export interface LadderVariableTableProps {
  readonly collapsed: boolean
  readonly onToggleCollapse: () => void
  readonly brand: PlcBrand
  readonly variables: readonly LadderVariableRow[]
  readonly liveWatch: Readonly<Record<string, TagValue>> | null
  readonly onlineRunning: boolean
  readonly readOnly: boolean
  readonly doubleCoilOperands: readonly string[]
  readonly onAddLocalVariable: (
    name: string,
    type: 'BOOL' | 'INT' | 'TON' | 'TOF' | 'CTU',
    comment?: string,
  ) => string | null
  readonly onPickSymbol?: (symbol: string) => void
}

export function LadderVariableTable(props: LadderVariableTableProps) {
  const [addOpen, setAddOpen] = useState(false)
  const [newVarName, setNewVarName] = useState('')
  const [newVarType, setNewVarType] = useState<'BOOL' | 'INT' | 'TON' | 'TOF' | 'CTU'>('BOOL')
  const [newVarComment, setNewVarComment] = useState('')
  const [addError, setAddError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [dirFilter, setDirFilter] = useState<VarFilterTab>('ALL')

  const doubleCoilSet = useMemo(
    () => new Set(props.doubleCoilOperands.map((s) => s.toUpperCase())),
    [props.doubleCoilOperands],
  )

  const filteredVariables = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return props.variables.filter((row) => {
      if (dirFilter !== 'ALL' && row.direction !== dirFilter) return false
      if (!q) return true
      const tiaAddr = formatTiaDisplayAddress(row.address, props.brand).toLowerCase()
      return (
        row.symbol.toLowerCase().includes(q) ||
        row.address.toLowerCase().includes(q) ||
        tiaAddr.includes(q) ||
        row.deviceLabel.toLowerCase().includes(q) ||
        row.dataType.toLowerCase().includes(q)
      )
    })
  }, [props.variables, props.brand, dirFilter, searchQuery])

  const countsByDir = useMemo(() => {
    let input = 0
    let output = 0
    let local = 0
    for (const v of props.variables) {
      if (v.direction === 'INPUT') input += 1
      else if (v.direction === 'OUTPUT') output += 1
      else local += 1
    }
    return { ALL: props.variables.length, INPUT: input, OUTPUT: output, LOCAL: local }
  }, [props.variables])

  const handleSubmitLocalVar = () => {
    const cleaned = newVarName.trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(cleaned)) {
      setAddError('变量名需以字母或下划线开头，仅含字母/数字/下划线')
      return
    }
    const cleanedComment = newVarComment.trim()
    const err = props.onAddLocalVariable(
      cleaned,
      newVarType,
      cleanedComment.length > 0 ? cleanedComment : undefined,
    )
    if (err) {
      setAddError(err)
      return
    }
    setNewVarName('')
    setNewVarComment('')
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
        <span className="mt-2 text-xs font-medium text-muted-foreground [writing-mode:vertical-rl]">
          变量表
        </span>
      </div>
    )
  }

  return (
    <aside
      className="flex h-full w-[252px] shrink-0 flex-col border-r border-border bg-sidebar"
      aria-label="地址槽位变量表"
      data-testid="ladder-var-table"
    >
      {/* Header */}
      <div className="flex h-8 shrink-0 items-center justify-between gap-1 border-b border-border px-2">
        <div className="flex min-w-0 items-center gap-1">
          <span className="truncate text-xs font-semibold text-foreground">
            PLC 变量表 ({filteredVariables.length}/{props.variables.length})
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
              定时器 / 计数器采用 IEC 61131-3 标准形式（TON + PT 时间值）；局部变量自动分配软 PLC 地址
              {props.brand === 'MITSUBISHI' ? '（M100+ / D0+）' : '（%M10.0+ / %MW20+）'}
              ，行尾 (* 注释 *) 自动同步显示为中文用途。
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

      {/* Search & Category Filter */}
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-border/80 bg-muted/20 p-1.5">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2 size-3 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索地址 / 符号 / 中文用途…"
            className="h-6 pr-6 pl-6 text-xs"
            aria-label="搜索变量表"
            data-testid="ladder-var-search"
          />
          {searchQuery && (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={() => setSearchQuery('')}
              aria-label="清除搜索"
              className="absolute right-0.5 size-5"
            >
              <X className="size-3" />
            </Button>
          )}
        </div>

        <div
          className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.45fr)] gap-0.5"
          role="group"
          aria-label="变量分区筛选"
          data-testid="ladder-var-filter-bar"
        >
          {FILTER_TABS.map((tab) => {
            const active = dirFilter === tab.id
            return (
              <Button
                key={tab.id}
                type="button"
                size="xs"
                variant={active ? 'secondary' : 'ghost'}
                onClick={() => setDirFilter(tab.id)}
                data-testid={`ladder-var-filter-${tab.id.toLowerCase()}`}
                className={cn(
                  'h-5 px-1 text-xs font-medium',
                  active ? 'text-foreground shadow-2xs' : 'text-muted-foreground',
                )}
              >
                <span className="truncate">
                  {tab.label}
                  <span className="ml-0.5 opacity-65">{countsByDir[tab.id]}</span>
                </span>
              </Button>
            )
          })}
        </div>
      </div>

      {/* Column headers */}
      <div className="grid shrink-0 grid-cols-[58px_minmax(0,1fr)_38px] gap-1 border-b border-border bg-muted/25 px-2 py-1 text-xs font-medium text-muted-foreground">
        <span>地址</span>
        <span>中文用途 / 符号</span>
        <span className="text-right">实时</span>
      </div>

      {/* Rows */}
      <ScrollArea className="min-h-0 flex-1">
        <div className="divide-y divide-border/50">
          {filteredVariables.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-muted-foreground">
              无匹配变量
            </div>
          ) : (
            filteredVariables.map((row) => {
              const isDoubleCoil = doubleCoilSet.has(row.symbol.toUpperCase())
              const displayAddr = formatTiaDisplayAddress(row.address, props.brand)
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
                <Tooltip key={row.symbol}>
                  <TooltipTrigger asChild>
                    <div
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
                        'grid cursor-pointer grid-cols-[58px_minmax(0,1fr)_minmax(38px,max-content)] items-start gap-1 px-2 py-1.5 text-xs hover:bg-muted/45',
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
                          {displayAddr}
                        </span>
                        <span className="mono text-xs text-muted-foreground">
                          {row.dataType}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="truncate font-medium text-foreground">
                            {row.deviceLabel}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="mono truncate text-xs text-muted-foreground">
                            {row.symbol}
                          </span>
                          {row.isHmiRegister && (
                            <Badge
                              variant="outline"
                              className="h-4 border-primary/40 bg-primary/10 px-1 text-xs text-primary"
                            >
                              HMI
                            </Badge>
                          )}
                          {row.rebound && (
                            <Badge
                              variant="outline"
                              data-testid={`ladder-var-rebound-${row.symbol}`}
                              className="h-4 border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-1 text-xs text-[var(--signal-warn-text)]"
                            >
                              已改绑
                            </Badge>
                          )}
                          {isDoubleCoil && (
                            <Badge
                              variant="outline"
                              className="h-4 border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-1 text-xs text-[var(--signal-warn-text)]"
                            >
                              双线圈
                            </Badge>
                          )}
                        </div>
                      </div>

                      <span
                        className={cn(
                          'mono text-right text-xs font-semibold tabular-nums whitespace-nowrap',
                          isBitOn ? 'text-[var(--signal-run)]' : 'text-muted-foreground',
                        )}
                      >
                        {liveText}
                      </span>
                    </div>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="max-w-64 text-xs leading-relaxed">
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="mono font-semibold text-foreground">{displayAddr}</span>
                        <span className="mono text-xs text-muted-foreground">{row.dataType}</span>
                      </div>
                      <span className="font-medium text-foreground">{row.deviceLabel}</span>
                      <span className="mono text-xs text-muted-foreground">
                        符号：{row.symbol}
                      </span>
                      {props.onlineRunning && (
                        <span className="mono text-xs text-[var(--signal-ok-text)]">
                          当前值：{liveText}
                        </span>
                      )}
                    </div>
                  </TooltipContent>
                </Tooltip>
              )
            })
          )}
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
          <PopoverContent className="w-64 p-3" align="start" side="top">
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
                placeholder="英文符号，如 flag_run / step_cnt"
                className="mono h-7 text-xs"
                data-testid="ladder-new-var-name"
              />
              <Input
                value={newVarComment}
                onChange={(e) => setNewVarComment(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleSubmitLocalVar()
                  }
                }}
                placeholder="中文用途备注（选填），如 自动运行标志"
                className="h-7 text-xs"
                data-testid="ladder-new-var-comment"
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
                    BOOL（中间继电器 {props.brand === 'MITSUBISHI' ? 'M100+' : '%M10.0+'}）
                  </SelectItem>
                  <SelectItem value="INT" className="text-xs">
                    INT（整数寄存器 {props.brand === 'MITSUBISHI' ? 'D0+' : '%MW20+'}）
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
              {addError && <p className="text-xs text-[var(--signal-err-text)]">{addError}</p>}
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
