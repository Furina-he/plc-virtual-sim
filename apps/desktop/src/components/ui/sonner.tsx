import type { CSSProperties } from 'react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon } from 'lucide-react'

type AppToasterProps = ToasterProps & {
  readonly rightOffsetPx?: number
  readonly bottomOffsetPx?: number
}

const DEFAULT_BOTTOM_OFFSET_PX = 74

const Toaster = ({
  theme = 'light',
  position = 'bottom-right',
  rightOffsetPx = 14,
  bottomOffsetPx = DEFAULT_BOTTOM_OFFSET_PX,
  style,
  ...props
}: AppToasterProps) => {
  const safeBottom = Math.max(DEFAULT_BOTTOM_OFFSET_PX, bottomOffsetPx)
  return (
    <Sonner
      theme={theme}
      position={position}
      closeButton
      richColors
      offset={{ bottom: safeBottom, right: rightOffsetPx }}
      mobileOffset={{ bottom: safeBottom, right: rightOffsetPx }}
      className="toaster group"
      icons={{
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          bottom: `${safeBottom}px`,
          right: `${rightOffsetPx}px`,
          zIndex: 40,
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
          ...style,
        } as CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: 'cn-toast text-xs shadow-md',
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
