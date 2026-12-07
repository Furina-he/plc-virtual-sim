import type { CSSProperties } from 'react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon } from 'lucide-react'

const Toaster = ({ theme = 'light', position = 'bottom-right', ...props }: ToasterProps) => {
  return (
    <Sonner
      theme={theme}
      position={position}
      closeButton
      richColors
      offset={{ bottom: 64, right: 14 }}
      mobileOffset={{ bottom: 64, right: 14 }}
      className="toaster group"
      icons={{
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          bottom: '64px',
          right: '14px',
          zIndex: 40,
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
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
