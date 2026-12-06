import { describe, expect, it } from 'vitest'
import {
  buildStandardElectricalLabNetlist,
  listDeviceTerminalIds,
  type CircuitComponentKind,
  type CircuitDeviceSpec,
} from '@plc-sim/circuit-solver'
import { ELECTRICAL_LABS, getDevicePediaById } from '@plc-sim/training-packs'

const ENGINE_KIND_BY_PEDIA_ID: Readonly<Record<string, CircuitComponentKind>> = {
  'mcb-3p': 'MCB_3P',
  'fuse-rt18': 'FUSE',
  'contactor-ac': 'CONTACTOR',
  'relay-ka': 'RELAY',
  'timer-kt': 'TIMER_RELAY',
  'thermal-relay-fr': 'THERMAL_RELAY',
  'push-button-sb': 'PUSH_BUTTON',
  'selector-switch-sa': 'SELECTOR_SWITCH',
  'limit-switch-sq': 'LIMIT_SWITCH',
  'psu-24v': 'DC_POWER_SUPPLY',
  'transformer-tc': 'TRANSFORMER',
  'terminal-block-xt': 'TERMINAL_BLOCK',
  'vfd-general': 'VFD',
  'motor-3ph': 'MOTOR_3P',
  'meter-power-3p': 'POWER_METER_3P',
}

const PEDIA_ID_BY_ENGINE_KIND = new Map<CircuitComponentKind, string>(
  Object.entries(ENGINE_KIND_BY_PEDIA_ID).map(([pediaId, kind]) => [kind, pediaId]),
)

// These netlist helpers have no dedicated entry in the first 38-device pedia batch.
const ENGINE_ONLY_TEMPLATE_KINDS: readonly CircuitComponentKind[] = [
  'THREE_PHASE_SOURCE',
  'INDICATOR_LAMP',
  'BRIDGE_RECTIFIER',
  'RESISTOR',
]

describe('device pedia and circuit-engine terminal contract', () => {
  for (const [pediaId, kind] of Object.entries(ENGINE_KIND_BY_PEDIA_ID)) {
    it(`${pediaId} declares exactly the default ${kind} engine terminals and TERM__ anchors`, () => {
      const spec: CircuitDeviceSpec = { id: pediaId, designator: pediaId, kind }
      const engineTerminalIds =
        kind === 'FUSE'
          ? [...new Set([
              ...listDeviceTerminalIds({ ...spec, fusePoles: 1 }),
              ...listDeviceTerminalIds({ ...spec, fusePoles: 3 }),
            ])]
          : listDeviceTerminalIds(spec)
      const entry = getDevicePediaById(pediaId)

      expect(entry, pediaId).toBeDefined()
      expect(entry?.terminals.map((terminal) => terminal.terminalId).sort()).toEqual(
        [...engineTerminalIds].sort(),
      )
      expect(entry?.terminals.map((terminal) => terminal.anchorName).sort()).toEqual(
        engineTerminalIds.map((terminalId) => `TERM__${terminalId}`).sort(),
      )
    })
  }

  for (const { id: labId } of ELECTRICAL_LABS) {
    it(`${labId} uses only engine terminals with matching pedia anchors for catalog devices`, () => {
      const template = buildStandardElectricalLabNetlist(labId)
      const devicesById = new Map(template.devices.map((device) => [device.id, device]))

      for (const wire of template.wires) {
        const endpoints: readonly [string, string][] = [
          [wire.fromComponentId, wire.fromTerminalId],
          [wire.toComponentId, wire.toTerminalId],
        ]
        for (const [componentId, terminalId] of endpoints) {
          const context = `${labId}/${wire.id}/${componentId}:${terminalId}`
          const device = devicesById.get(componentId)!
          expect(device, context).toBeDefined()
          expect(listDeviceTerminalIds(device), context).toContain(terminalId)

          const pediaId = PEDIA_ID_BY_ENGINE_KIND.get(device.kind)
          if (pediaId === undefined) {
            expect(ENGINE_ONLY_TEMPLATE_KINDS, context).toContain(device.kind)
            continue
          }
          const entry = getDevicePediaById(pediaId)
          expect(entry?.terminals.map((terminal) => terminal.terminalId), context).toContain(
            terminalId,
          )
          expect(
            entry?.terminals.find((terminal) => terminal.terminalId === terminalId)?.anchorName,
            context,
          ).toBe(`TERM__${terminalId}`)
        }
      }
    })
  }
})
