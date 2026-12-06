import type { ReactNode } from 'react'
import { Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { useWorkbenchStore } from '@/store/workbench-store'

export interface AppTitleBarProps {
  /** Left-side navigation / title / mode slots (drag-safe children wrapped in app-no-drag). */
  readonly left: ReactNode
  /** Center/right primary actions (strictly <= 9 visible top-bar primary controls total). */
  readonly right?: ReactNode
  /** Show shared light/dark theme toggle (default true). */
  readonly showDisplayToggles?: boolean
  readonly className?: string
}

/**
 * Unified 40px neutral desktop titlebar shared across Launcher, Workbench,
 * 3D Device Pedia, and Independent Schematic Pop-out (`DESIGN.md` Section 1).
 *
 * - Neutral `--sidebar` background with 1px bottom border matching Electron `titleBarOverlay`.
 * - Reserves 148px safe right inset on Electron desktop for native window buttons.
 */
export function AppTitleBar({
  left,
  right,
  showDisplayToggles = true,
  className,
}: AppTitleBarProps) {
  const theme = useWorkbenchStore((s) => s.theme)
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme)

  return (
    <header
      data-testid="app-titlebar"
      className={cn(
        'app-drag-region app-titlebar-safe-end relative z-20 flex h-[40px] w-full shrink-0 items-center gap-2 overflow-clip border-b border-border bg-sidebar px-2.5 text-sidebar-foreground',
        className,
      )}
    >
      <div className="flex min-w-0 shrink items-center gap-1.5">{left}</div>

      <div
        data-testid="titlebar-drag-spacer"
        className="app-drag-region min-w-12 flex-1 self-stretch"
        aria-hidden="true"
      />

      <div className="flex shrink-0 items-center gap-1">
        {right}

        {showDisplayToggles && (
          <>
            {right && <Separator orientation="vertical" className="mx-0.5 h-4" />}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="app-no-drag"
                  onClick={toggleTheme}
                  aria-label={theme === 'light' ? '切换深色实训主题' : '切换浅色投影主题'}
                >
                  {theme === 'light' ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {theme === 'light' ? '切换深色实训主题' : '切换浅色投影主题'}
              </TooltipContent>
            </Tooltip>
          </>
        )}
      </div>
    </header>
  )
}
