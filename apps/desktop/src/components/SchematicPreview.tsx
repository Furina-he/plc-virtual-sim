import type {
  AutomationSceneDescriptor,
  DevicePediaFamilyDescriptor,
  ElectricalLabDescriptor,
} from '@plc-sim/training-packs'
import { PediaFamilyCutaway } from '../schematics/pedia-family-cutaways'
import { PlcPidDiagram } from '../schematics/plc-pid-diagrams'
import { InteractiveSchematicView } from './workbench/InteractiveSchematicView'

interface ElectricalDiagramProps {
  lab: ElectricalLabDescriptor
}

export function ElectricalSchematicPreview({ lab }: ElectricalDiagramProps) {
  return (
    <InteractiveSchematicView
      sceneId={lab.id}
      wires={[]}
      simSnap={null}
      showCurrentFlow={false}
      interactive={false}
      compact
    />
  )
}

interface PlcDiagramProps {
  scene: AutomationSceneDescriptor
}

export function PlcTopologyPreview({ scene }: PlcDiagramProps) {
  return <PlcPidDiagram scene={scene} />
}

interface PediaDiagramProps {
  family: DevicePediaFamilyDescriptor
}

export function PediaExplodePreview({ family }: PediaDiagramProps) {
  return <PediaFamilyCutaway family={family} />
}
