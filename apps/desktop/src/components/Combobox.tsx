import { useMemo, useState } from 'react'
import { Check, ChevronsUpDown, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export interface ComboboxOption {
  readonly value: string
  readonly label: string
  readonly group?: string
}

export interface ComboboxProps {
  readonly value: string | null
  readonly options: readonly ComboboxOption[]
  readonly placeholder: string
  readonly emptyOptionLabel?: string
  readonly ariaLabel: string
  readonly disabled?: boolean
  readonly className?: string
  readonly onChange: (value: string | null) => void
}

/**
 * Searchable Combobox composed strictly from shadcn/ui Popover + Command + Button.
 */
export function Combobox({
  value,
  options,
  placeholder,
  emptyOptionLabel,
  ariaLabel,
  disabled,
  className,
  onChange,
}: ComboboxProps) {
  const [open, setOpen] = useState(false)

  const selected = useMemo(
    () => (value ? options.find((o) => o.value === value) ?? null : null),
    [options, value],
  )

  const groupedOptions = useMemo(() => {
    const groups = new Map<string, ComboboxOption[]>()
    for (const opt of options) {
      const key = opt.group ?? ''
      const arr = groups.get(key)
      if (arr) arr.push(opt)
      else groups.set(key, [opt])
    }
    return Array.from(groups.entries())
  }, [options])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          disabled={disabled}
          className={cn(
            'h-7 w-full justify-between gap-1.5 px-2 font-normal text-xs',
            !selected && 'text-muted-foreground',
            className,
          )}
        >
          <span className="truncate text-left">
            {selected ? selected.label : emptyOptionLabel || placeholder}
          </span>
          <ChevronsUpDown className="size-3 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[260px] p-0" align="start" sideOffset={4}>
        <Command>
          <CommandInput placeholder={placeholder} className="h-8 text-xs" />
          <CommandList className="max-h-56">
            <CommandEmpty className="py-4 text-xs text-muted-foreground">未找到匹配项</CommandEmpty>
            {emptyOptionLabel && (
              <CommandGroup>
                <CommandItem
                  value={`__clear__ ${emptyOptionLabel}`}
                  onSelect={() => {
                    onChange(null)
                    setOpen(false)
                  }}
                  className="text-xs text-muted-foreground"
                >
                  <X className="size-3.5" />
                  <span>{emptyOptionLabel}</span>
                </CommandItem>
              </CommandGroup>
            )}
            {groupedOptions.map(([groupName, items]) => (
              <CommandGroup key={groupName || '__default__'} heading={groupName || undefined}>
                {items.map((opt) => {
                  const isSelected = opt.value === value
                  return (
                    <CommandItem
                      key={opt.value}
                      value={`${opt.label} ${opt.group ?? ''} ${opt.value}`}
                      onSelect={() => {
                        onChange(opt.value)
                        setOpen(false)
                      }}
                      className="text-xs"
                    >
                      <Check
                        className={cn(
                          'size-3.5 shrink-0 text-primary',
                          isSelected ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                      <span className="truncate">{opt.label}</span>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
