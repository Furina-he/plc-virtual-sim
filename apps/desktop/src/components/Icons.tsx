import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

function Svg({ children, ...props }: IconProps) {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  )
}

export function IconBack(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M10 3.5 5.5 8 10 12.5" />
    </Svg>
  )
}

export function IconFolder(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" />
    </Svg>
  )
}

export function IconSave(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 2.5h8l2 2v9H3z" />
      <path d="M5.5 2.5v3h5v-3M5.5 13.5v-4h5v4" />
    </Svg>
  )
}

export function IconCamera(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="2" y="4.5" width="9" height="7" rx="1" />
      <path d="m11 7 3-1.8v5.6L11 9" />
    </Svg>
  )
}

export function IconRecord(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="4.5" fill="currentColor" stroke="none" />
    </Svg>
  )
}

export function IconPause(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5.5 3.5v9M10.5 3.5v9" />
    </Svg>
  )
}

export function IconPlay(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m5 3.5 7 4.5-7 4.5z" fill="currentColor" stroke="none" />
    </Svg>
  )
}

export function IconStop(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor" stroke="none" />
    </Svg>
  )
}

export function IconMic(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="5.5" y="2" width="5" height="7.5" rx="2.5" />
      <path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2" />
    </Svg>
  )
}

export function IconPanel(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="2" y="3" width="12" height="10" rx="1" />
      <path d="M10 3v10" />
    </Svg>
  )
}

export function IconSun(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1" />
    </Svg>
  )
}

export function IconMoon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12.5 9.8A5 5 0 0 1 6.2 3.5a5 5 0 1 0 6.3 6.3Z" />
    </Svg>
  )
}

export function IconSearch(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="7" cy="7" r="4.2" />
      <path d="m10.2 10.2 3.3 3.3" />
    </Svg>
  )
}

export function IconClose(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m4 4 8 8M12 4l-8 8" />
    </Svg>
  )
}

export function IconPointer(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.5 2.5 6.5 13l2-3.8 4.2-1.2-9.2-5.5Z" />
    </Svg>
  )
}

export function IconWire(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="3.5" cy="12" r="1.5" />
      <circle cx="12.5" cy="4" r="1.5" />
      <path d="M5 12h3V4h3" />
    </Svg>
  )
}

export function IconScrewdriver(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m10.5 2.5 3 3-2.2 2.2-3-3 2.2-2.2Z" />
      <path d="m8.3 7.7-5 5M2.5 13.5l1.5-.3.8-.8" />
    </Svg>
  )
}

export function IconCutter(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="4.5" cy="11.5" r="1.8" />
      <circle cx="11.5" cy="11.5" r="1.8" />
      <path d="M5.6 10 11 3M10.4 10 5 3" />
    </Svg>
  )
}

export function IconStripper(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 13 7 8 3 3M13 13 9 8l4-5" />
      <path d="M6.5 8h3" />
    </Svg>
  )
}

export function IconCrimper(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 13.5 6.5 7.5 4.5 3h7l-2 4.5L12 13.5" />
      <path d="M6 7.5h4" />
    </Svg>
  )
}

export function IconProbe(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9.5 2.5 13.5 6.5 7 13H3v-4l6.5-6.5Z" />
      <path d="M8 4l4 4" />
    </Svg>
  )
}

export function IconMeter(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="2" width="10" height="12" rx="1.2" />
      <path d="M5.2 4.5h5.6v3H5.2z" />
      <circle cx="8" cy="10.8" r="1.4" />
    </Svg>
  )
}

export function IconClipboard(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="3" width="10" height="11" rx="1" />
      <path d="M6 2h4v2H6zM5.5 7.5h5M5.5 10.5h3.5" />
    </Svg>
  )
}

export function IconWrench(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M10.8 2.8a3 3 0 0 0-3.7 3.7L3 10.6 5.4 13l4.1-4.1a3 3 0 0 0 3.7-3.7l-1.8 1.8-1.4-1.4 1.8-1.8Z" />
    </Svg>
  )
}

export function IconCube(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 2 13.5 5v6L8 14 2.5 11V5L8 2Z" />
      <path d="M8 8 13.5 5M8 8 2.5 5M8 8v6" />
    </Svg>
  )
}

export function IconCpu(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4.5" y="4.5" width="7" height="7" rx="1" />
      <path d="M6.5 2v2.5M9.5 2v2.5M6.5 11.5V14M9.5 11.5V14M2 6.5h2.5M2 9.5h2.5M11.5 6.5H14M11.5 9.5H14" />
    </Svg>
  )
}

export function IconBrandMark(props: IconProps) {
  return (
    <Svg width={18} height={18} {...props}>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1" />
      <path d="M1.5 6h13M5 9.5h2.5M5 11.5h6M10 9.5h1" />
    </Svg>
  )
}
