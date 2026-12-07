import { useMemo, useState } from 'react'
import type { PlcBrand } from '@plc-sim/core'
import { operandProblem } from '@plc-sim/plc-runtime'
import { Check, CornerDownLeft } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { validateBrandAddressInput, type LadderVariableRow } from './ladder-model'

export interface LadderOperandPickerProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly value: string
  readonly brand: PlcBrand
  readonly variables: readonly LadderVariableRow[]
  /** `'bool'` for contacts/coils, `'int'` for compare/math, `'time'` for TON/TOF PT, `'any'` for generic pins */
  readonly valueKind: 'bool' | 'int' | 'time' | 'any'
  /** True when target must be a writable variable (coil / OUT pin / contact place), false when literals allowed */
  readonly requirePlace: boolean
  readonly disabled?: boolean
  readonly hint?: string
  readonly onSelect: (nextValue: string) => void
  readonly children: React.ReactNode
}

const TIME_PRESETS = ['T#200ms', 'T#300ms', 'T#400ms', 'T#500ms', 'T#600ms', 'T#1s', 'T#1500ms', 'T#2s']

interface PickerOption {
  readonly value: string
  readonly searchText: string
  readonly address: string
  readonly deviceLabel: string
  readonly dataType: string
  readonly direction: 'INPUT' | 'OUTPUT' | 'LOCAL'
  readonly rebound: boolean
}

export function LadderOperandPicker(props: LadderOperandPickerProps) {
  const [search, setSearch] = useState('')
  const [literalInput, setLiteralInput] = useState('')
  const [inputError, setInputError] = useState<string | null>(null)

  const options = useMemo<readonly PickerOption[]>(() => {
    const out: PickerOption[] = []
    for (const row of props.variables) {
      const upperType = row.dataType.toUpperCase()
      const isTimerOrCounter = upperType === 'TON' || upperType === 'TOF' || upperType === 'TP' || upperType === 'CTU'

      if (props.valueKind === 'bool') {
        if (upperType === 'BOOL') {
          out.push({
            value: row.symbol,
            searchText: `${row.address} ${row.symbol} ${row.deviceLabel} ${row.direction}`,
            address: row.address,
            deviceLabel: row.deviceLabel,
            dataType: row.dataType,
            direction: row.direction,
            rebound: row.rebound,
          })
        } else if (isTimerOrCounter) {
          out.push({
            value: `${row.symbol}.Q`,
            searchText: `${row.address}.Q ${row.symbol}.Q ${row.symbol} 输出完成位`,
            address: `${row.address}.Q`,
            deviceLabel: `${row.symbol} 完成输出位`,
            dataType: 'BOOL',
            direction: 'LOCAL',
            rebound: false,
          })
        }
      } else if (props.valueKind === 'int') {
        if (upperType === 'INT' || upperType === 'DINT') {
          out.push({
            value: row.symbol,
            searchText: `${row.address} ${row.symbol} ${row.deviceLabel}`,
            address: row.address,
            deviceLabel: row.deviceLabel,
            dataType: row.dataType,
            direction: row.direction,
            rebound: row.rebound,
          })
        } else if (upperType === 'CTU') {
          out.push({
            value: `${row.symbol}.CV`,
            searchText: `${row.address}.CV ${row.symbol}.CV 计数值`,
            address: `${row.address}.CV`,
            deviceLabel: `${row.symbol} 当前计数值`,
            dataType: 'INT',
            direction: 'LOCAL',
            rebound: false,
          })
        }
      } else if (props.valueKind === 'any') {
        out.push({
          value: row.symbol,
          searchText: `${row.address} ${row.symbol} ${row.deviceLabel}`,
          address: row.address,
          deviceLabel: row.deviceLabel,
          dataType: row.dataType,
          direction: row.direction,
          rebound: row.rebound,
        })
      }
    }
    return out
  }, [props.variables, props.valueKind])

  const handleCommitManual = (raw: string) => {
    const trimmed = raw.trim()
    if (!trimmed) return

    // If user entered a brand address directly (e.g. I0.0 / X000 / Q0.0), resolve to the matching symbol or validate octal
    const looksLikePlcAddr = /^[IQMXYD][0-9]+(?:\.[0-7])?$/i.test(trimmed)
    if (looksLikePlcAddr && props.valueKind !== 'time') {
      const addrCheck = validateBrandAddressInput(props.brand, trimmed)
      if (!addrCheck.ok) {
        setInputError(addrCheck.message)
        return
      }
      const matched = options.find(
        (opt) => opt.address.toUpperCase() === addrCheck.canonical.toUpperCase(),
      )
      if (matched) {
        setInputError(null)
        props.onSelect(matched.value)
        props.onOpenChange(false)
        return
      }
    }

    if (props.valueKind === 'time') {
      const normalized = /^\d+(?:\.\d+)?(?:ms|s)$/i.test(trimmed) ? `T#${trimmed}` : trimmed
      const problem = operandProblem(normalized, false)
      if (problem) {
        setInputError('时间常量格式应为 T#300ms 或 T#1s')
        return
      }
      setInputError(null)
      props.onSelect(normalized)
      props.onOpenChange(false)
      return
    }

    const problem = operandProblem(trimmed, props.requirePlace)
    if (problem) {
      setInputError(props.requirePlace ? '请输入有效的变量符号（或从下方列表选择）' : '请输入有效的常数或变量名')
      return
    }

    setInputError(null)
    props.onSelect(trimmed)
    props.onOpenChange(false)
  }

  return (
    <Popover
      open={props.open && !props.disabled}
      onOpenChange={(next) => {
        if (next) {
          setSearch('')
          setLiteralInput(props.value === '?' ? '' : props.value)
          setInputError(null)
        }
        props.onOpenChange(next)
      }}
    >
      <PopoverTrigger asChild>{props.children}</PopoverTrigger>
      <PopoverContent
        className="w-72 p-0"
        align="start"
        sideOffset={4}
        data-testid="ladder-operand-picker"
      >
        {props.hint && (
          <div className="border-b border-border bg-primary/5 px-2.5 py-1.5 text-xs text-foreground">
            <span className="font-medium text-primary">填空提示：</span>
            {props.hint}
          </div>
        )}

        {props.valueKind === 'time' ? (
          <div className="flex flex-col gap-2 p-2.5">
            <p className="text-xs font-medium text-muted-foreground">定时预设值（IEC 时间格式）</p>
            <div className="flex items-center gap-1.5">
              <Input
                value={literalInput}
                onChange={(e) => {
                  setLiteralInput(e.target.value)
                  setInputError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleCommitManual(literalInput)
                  }
                }}
                placeholder="如 T#300ms 或 T#1s"
                className="mono h-7 text-xs"
                data-testid="ladder-time-input"
              />
              <Button
                type="button"
                size="xs"
                onClick={() => handleCommitManual(literalInput)}
                className="shrink-0 gap-1"
              >
                <CornerDownLeft className="size-3" />
                <span>确认</span>
              </Button>
            </div>
            {inputError && <p className="text-xs text-[var(--signal-err-text)]">{inputError}</p>}
            <div className="flex flex-wrap gap-1">
              {TIME_PRESETS.map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  size="xs"
                  variant={props.value.toUpperCase() === preset.toUpperCase() ? 'default' : 'outline'}
                  className="mono h-6 px-1.5 text-xs"
                  onClick={() => {
                    props.onSelect(preset)
                    props.onOpenChange(false)
                  }}
                >
                  {preset}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <Command shouldFilter>
            <CommandInput
              value={search}
              onValueChange={(v) => {
                setSearch(v)
                setInputError(null)
              }}
              placeholder={
                props.brand === 'MITSUBISHI'
                  ? '按地址(X000/Y000)、符号或设备名搜索…'
                  : '按地址(I0.0/Q0.0)、符号或设备名搜索…'
              }
              className="h-8 text-xs"
            />
            <CommandList className="max-h-52">
              <CommandEmpty className="py-3 text-center text-xs text-muted-foreground">
                未匹配到已声明变量
              </CommandEmpty>
              <CommandGroup heading="地址槽位与变量">
                {options.map((opt) => (
                  <CommandItem
                    key={opt.value}
                    value={opt.searchText}
                    onSelect={() => {
                      props.onSelect(opt.value)
                      props.onOpenChange(false)
                    }}
                    className="flex items-center justify-between gap-2 py-1.5 text-xs"
                    data-testid={`operand-opt-${opt.value}`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Check
                        className={cn(
                          'size-3 shrink-0',
                          props.value.toUpperCase() === opt.value.toUpperCase()
                            ? 'opacity-100 text-primary'
                            : 'opacity-0',
                        )}
                      />
                      <span className="mono w-12 shrink-0 font-semibold text-primary">
                        {opt.address}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-medium text-foreground">
                          {opt.deviceLabel}
                        </div>
                        <div className="mono truncate text-[11px] text-muted-foreground">
                          {opt.value}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {opt.rebound && (
                        <Badge
                          variant="outline"
                          className="h-4 border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-1 text-[10px] text-[var(--signal-warn-text)]"
                        >
                          已改绑
                        </Badge>
                      )}
                      <Badge variant="secondary" className="mono h-4 px-1 text-[10px]">
                        {opt.direction === 'INPUT' ? 'IN' : opt.direction === 'OUTPUT' ? 'OUT' : '局部'}
                      </Badge>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>

            {(!props.requirePlace || search.trim().length > 0) && (
              <div className="border-t border-border p-2">
                <div className="flex items-center gap-1.5">
                  <Input
                    value={literalInput}
                    onChange={(e) => {
                      setLiteralInput(e.target.value)
                      setInputError(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        handleCommitManual(literalInput || search)
                      }
                    }}
                    placeholder={
                      props.requirePlace ? '直接输入地址或符号回车' : '输入整数常数（如 0、6）或变量'
                    }
                    className="mono h-7 text-xs"
                    data-testid="ladder-manual-operand-input"
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    onClick={() => handleCommitManual(literalInput || search)}
                  >
                    应用
                  </Button>
                </div>
                {inputError && (
                  <p className="mt-1 text-[11px] text-[var(--signal-err-text)]">{inputError}</p>
                )}
              </div>
            )}
          </Command>
        )}
      </PopoverContent>
    </Popover>
  )
}
