import type { LucideProps } from 'lucide-react'
import {
  ArrowLeft,
  Box,
  Cable,
  Camera,
  Check,
  Circle,
  ClipboardList,
  Cpu,
  FolderOpen,
  Gauge,
  HelpCircle,
  Maximize2,
  Mic,
  Moon,
  MousePointer2,
  PanelRight,
  Pause,
  Play,
  RotateCcw,
  Save,
  Scissors,
  Search,
  Square,
  Sun,
  Tag,
  Wrench,
  X,
  Zap,
} from 'lucide-react'

const S = 14

export const IconBack = (p: LucideProps) => <ArrowLeft size={S} {...p} />
export const IconFolder = (p: LucideProps) => <FolderOpen size={S} {...p} />
export const IconSave = (p: LucideProps) => <Save size={S} {...p} />
export const IconCamera = (p: LucideProps) => <Camera size={S} {...p} />
export const IconRecord = (p: LucideProps) => <Circle size={S} fill="currentColor" {...p} />
export const IconPause = (p: LucideProps) => <Pause size={S} {...p} />
export const IconPlay = (p: LucideProps) => <Play size={S} {...p} />
export const IconStop = (p: LucideProps) => <Square size={S} fill="currentColor" {...p} />
export const IconMic = (p: LucideProps) => <Mic size={S} {...p} />
export const IconPanel = (p: LucideProps) => <PanelRight size={S} {...p} />
export const IconSun = (p: LucideProps) => <Sun size={S} {...p} />
export const IconMoon = (p: LucideProps) => <Moon size={S} {...p} />
export const IconSearch = (p: LucideProps) => <Search size={S} {...p} />
export const IconClose = (p: LucideProps) => <X size={S} {...p} />
export const IconPointer = (p: LucideProps) => <MousePointer2 size={S} {...p} />
export const IconWire = (p: LucideProps) => <Cable size={S} {...p} />
export const IconScrewdriver = (p: LucideProps) => <Wrench size={S} {...p} />
export const IconCutter = (p: LucideProps) => <Scissors size={S} {...p} />
export const IconProbe = (p: LucideProps) => <Zap size={S} {...p} />
export const IconMeter = (p: LucideProps) => <Gauge size={S} {...p} />
export const IconClipboard = (p: LucideProps) => <ClipboardList size={S} {...p} />
export const IconWrench = (p: LucideProps) => <Wrench size={S} {...p} />
export const IconCube = (p: LucideProps) => <Box size={S} {...p} />
export const IconCpu = (p: LucideProps) => <Cpu size={S} {...p} />
export const IconTag = (p: LucideProps) => <Tag size={S} {...p} />
export const IconHelp = (p: LucideProps) => <HelpCircle size={S} {...p} />
export const IconCheck = (p: LucideProps) => <Check size={S} {...p} />
export const IconReset = (p: LucideProps) => <RotateCcw size={S} {...p} />
export const IconBolt = (p: LucideProps) => <Zap size={S} {...p} />
export const IconExpand = (p: LucideProps) => <Maximize2 size={S} {...p} />
export const IconBrandMark = (p: LucideProps) => <Cpu size={16} {...p} />
