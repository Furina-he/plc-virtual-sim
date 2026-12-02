import { describe, expect, it } from 'vitest'
import {
  encryptFaultBundle,
  migratePlcProject,
  type FaultDecorator,
  type PlcProject,
  type WireInstance,
} from '@plc-sim/core'
import { DEVICE_PEDIA_CATALOG, hasInstalledPediaModel } from '@plc-sim/training-packs'
import {
  buildMountedComponentForCatalogPlacement,
  buildProjectFromStandardLab,
  MOUNTABLE_CABINET_CATALOG,
  mountedComponentsToDeviceSpecs,
  mountedComponentsToViewportVisuals,
  STANDARD_LAB_IDS,
  syncComponentBridgeAndParams,
} from './labs/lab-layouts'
import {
  filterPediaCatalog,
  resolvePediaModelUrl,
  resolvePediaViewMode,
} from './pedia/pedia-helpers'
import { useWorkbenchStore } from './store/workbench-store'
import { SimWorkerClient } from './worker/sim-client'

describe('P2b Workbench Closure & SimWorkerClient E2E', () => {
  it('builds valid 3D cabinet visuals for all E-01..E-08 labs and VFD-BENCH with lossless .plcproj roundtrip', () => {
    for (const labId of [...STANDARD_LAB_IDS, 'VFD-BENCH']) {
      const { project, circuitInit } = buildProjectFromStandardLab(labId, {
        includeReferenceWires: true,
      })
      const visuals = mountedComponentsToViewportVisuals(project.components)
      expect(visuals.length).toBe(project.components.length)
      expect(visuals.every((v) => v.glbUrl.startsWith('/assets/cabinet/'))).toBe(true)

      // Mutate bridge + loose wire + extra DIN device and roundtrip through JSON + migratePlcProject
      const extraKa = buildMountedComponentForCatalogPlacement({
        item: MOUNTABLE_CABINET_CATALOG.find((c) => c.catalogId === 'relay-ka')!,
        existing: project.components,
        position: [0.45, 1.24, -2.04],
      })
      const mutated: PlcProject = {
        ...project,
        components: [
          ...syncComponentBridgeAndParams(project.components, 'm1', { motorBridge: 'DELTA' }),
          extraKa.mounted,
        ],
        wires: [
          ...project.wires,
          {
            id: 'w_loose_test',
            fromComponentId: extraKa.mounted.id,
            fromTerminalId: '13',
            toComponentId: extraKa.mounted.id,
            toTerminalId: '14',
            color: 'CTRL_RED',
            crossSectionMm2: 1.0,
            ferrule: 'PIN',
            screwTightened: false,
            labelTube: 'L101',
            waypoints: [],
          },
        ],
      }

      const parsed = migratePlcProject(JSON.parse(JSON.stringify(mutated)))
      expect(parsed.components.length).toBe(mutated.components.length)
      expect(parsed.wires.find((w) => w.id === 'w_loose_test')?.screwTightened).toBe(false)
      expect(parsed.wires.find((w) => w.id === 'w_loose_test')?.labelTube).toBe('L101')

      const reconstructedDevices = mountedComponentsToDeviceSpecs(parsed.components)
      expect(reconstructedDevices.length).toBe(circuitInit.devices.length + 1)
      const motor = reconstructedDevices.find((d) => d.id === 'm1')
      if (motor) {
        expect(motor.motorBridge).toBe('DELTA')
      }
    }
  })

  it('enforces strict construction mode loose-terminal voltage drop, screwdriver tightening, and live safety blocks', async () => {
    const client = new SimWorkerClient()
    try {
      const { circuitInit } = buildProjectFromStandardLab('E-01', { includeReferenceWires: true })
      // Remove sb2->km1:A1 wire and re-add it in strict mode so it starts unfastened
      const baseWires = circuitInit.wires.filter((w) => w.id !== 'w_e01_c4')
      const targetWire = circuitInit.wires.find((w) => w.id === 'w_e01_c4')!

      await client.loadCircuit({
        devices: circuitInit.devices,
        wires: baseWires,
        constructionMode: 'strict',
      })

      // Live wiring MUST be blocked while QF1 is closed
      const liveAttempt = await client.addWire(targetWire)
      expect(liveAttempt.ok).toBe(false)
      if (!liveAttempt.ok) {
        expect(liveAttempt.code).toBe('live_wiring_forbidden')
      }

      // Live motor bridge change MUST be blocked while QF1 is closed
      const liveBridge = await client.setMotorBridge('m1', 'DELTA')
      expect(liveBridge.ok).toBe(false)

      // Power off -> add wire -> starts unfastened in strict mode
      await client.setBreakerClosed('qf1', false)
      const addRes = await client.addWire({ ...targetWire, screwTightened: true })
      expect(addRes.ok).toBe(true)
      if (addRes.ok) {
        expect(addRes.value.screwTightened).toBe(false)
      }

      // Removing wire in strict mode with wrong tool must fail, cutter must succeed
      const wrongToolDel = await client.removeWire(targetWire.id, 'select')
      expect(wrongToolDel.ok).toBe(false)

      // Tighten ONLY one end (km1:A1) with screwdriver -> other end (sb2:4) MUST remain unfastened
      const tightWrong = await client.tightenTerminal('km1', 'A1', 'select')
      expect(tightWrong.ok).toBe(false)
      const tightEnd1 = await client.tightenTerminal('km1', 'A1', 'screwdriver')
      expect(tightEnd1.ok).toBe(true)
      if (tightEnd1.ok) {
        expect(tightEnd1.value.tightenedCount).toBe(1)
        const wAfter1 = tightEnd1.value.wires.find((w) => w.id === targetWire.id)
        expect(wAfter1?.screwTightened).toBe(false)
      }

      // Live tightening on the remaining end MUST be rejected while QF1 is closed
      await client.setBreakerClosed('qf1', true)
      const liveTighten = await client.tightenTerminal('sb2', '4', 'screwdriver')
      expect(liveTighten.ok).toBe(false)
      if (!liveTighten.ok) {
        expect(liveTighten.code).toBe('live_wiring_forbidden')
      }

      // Power off -> tighten second end (sb2:4) -> now full wire is tightened
      await client.setBreakerClosed('qf1', false)
      const tightEnd2 = await client.tightenTerminal('sb2', '4', 'screwdriver')
      expect(tightEnd2.ok).toBe(true)
      if (tightEnd2.ok) {
        const wAfter2 = tightEnd2.value.wires.find((w) => w.id === targetWire.id)
        expect(wAfter2?.screwTightened).toBe(true)
      }

      // Power on & press SB2 -> verify live DMM resistance blows fuse and resets cleanly
      await client.setBreakerClosed('qf1', true)
      const liveOhm = await client.measureMultimeter('OHM', 'qf1:T1', 'src:N')
      expect(liveOhm.fuseBlown).toBe(true)
      expect(liveOhm.errorCode).toBe('live_resistance_measure')
      await client.resetMultimeterFuse()
      const liveVac = await client.measureMultimeter('VAC', 'qf1:T1', 'src:N')
      expect(liveVac.fuseBlown).toBe(false)
      expect(liveVac.numericValue).not.toBeNull()
      expect(liveVac.numericValue!).toBeGreaterThan(200)
    } finally {
      client.dispose()
    }
  })

  it('unlocks encrypted exam faults strictly inside worker, audits repair, and grades ticket accurately', async () => {
    const client = new SimWorkerClient()
    try {
      const { circuitInit } = buildProjectFromStandardLab('E-01', { includeReferenceWires: true })
      const secretFaults: FaultDecorator[] = [
        { id: 'exam_1', targetId: 'w_e01_c1', kind: 'OPEN_CIRCUIT' },
      ]
      const bundle = await encryptFaultBundle(secretFaults, 'teacher-2026')

      // Wrong passphrase rejected cleanly
      const badUnlock = await client.loadEncryptedExamBundle(
        { devices: circuitInit.devices, wires: circuitInit.wires, constructionMode: 'fast' },
        bundle,
        'wrong-pass',
      )
      expect(badUnlock.ok).toBe(false)

      // Correct passphrase unlocks inside SimWorker without returning plaintext targets
      const okUnlock = await client.loadEncryptedExamBundle(
        { devices: circuitInit.devices, wires: circuitInit.wires, constructionMode: 'fast' },
        bundle,
        'teacher-2026',
      )
      expect(okUnlock.ok).toBe(true)
      if (okUnlock.ok) {
        expect(okUnlock.faultCount).toBe(1)
      }

      // Live repair must be blocked & audited
      const liveRepair = await client.repairFaultTarget('w_e01_c1')
      expect(liveRepair.ok).toBe(false)

      // Power off -> repair faulty target -> power on -> live verification measurement
      await client.setBreakerClosed('qf1', false)
      const goodRepair = await client.repairFaultTarget('w_e01_c1')
      expect(goodRepair.ok).toBe(true)
      if (goodRepair.ok) {
        expect(goodRepair.value.repairedCount).toBe(1)
        expect(goodRepair.value.misreplacedHealthy).toBe(false)
      }

      await client.setBreakerClosed('qf1', true)
      const verifyVac = await client.measureMultimeter('VAC', 'fu2:2', 'src:N')
      expect(verifyVac.numericValue!).toBeGreaterThan(200)

      // Submit ONLY diagnoses[] to kernel; live repair violation deducts safety penalty honestly
      const report = await client.submitTroubleshootingTicket([
        { targetId: 'w_e01_c1', kind: 'OPEN_CIRCUIT' },
      ])
      expect(report.hitCount).toBe(1)
      expect(report.totalFaults).toBe(1)
      expect(report.safetyViolationPenalty).toBeGreaterThan(0)
      expect(report.score).toBeLessThan(100)
    } finally {
      client.dispose()
    }
  })

  it('adds and removes DIN35 components with active-wire guards and runs VFD-BENCH parameter tuning', async () => {
    const client = new SimWorkerClient()
    try {
      const { circuitInit } = buildProjectFromStandardLab('VFD-BENCH', {
        includeReferenceWires: true,
      })
      await client.loadCircuit({ ...circuitInit, constructionMode: 'fast' })

      await client.setVfdParameters('vfd1', { P1: 50, P4: 45, P7: 1.0, P79: 2 })
      await client.setVfdExternalInputs('vfd1', { stf: true, rh: true })

      // Power off -> add extra relay -> wire it -> verify active wire blocks component removal
      await client.setBreakerClosed('qf1', false)
      const addKa = await client.addComponent({
        id: 'ka_extra',
        designator: 'KA9',
        kind: 'RELAY',
        ratedVoltageV: 220,
      })
      expect(addKa.ok).toBe(true)

      const tempWire: WireInstance = {
        id: 'w_ka_temp',
        fromComponentId: 'ka_extra',
        fromTerminalId: 'A2',
        toComponentId: 'src',
        toTerminalId: 'N',
        color: 'N_LIGHT_BLUE',
        crossSectionMm2: 1.0,
        ferrule: 'PIN',
        screwTightened: true,
        waypoints: [],
      }
      expect((await client.addWire(tempWire)).ok).toBe(true)

      const blockedRemove = await client.removeComponent('ka_extra')
      expect(blockedRemove.ok).toBe(false)
      if (!blockedRemove.ok) {
        expect(blockedRemove.code).toBe('component_has_active_wires')
      }

      expect((await client.removeWire('w_ka_temp', 'cutter')).ok).toBe(true)
      expect((await client.removeComponent('ka_extra')).ok).toBe(true)
    } finally {
      client.dispose()
    }
  })

  it('Review B1: locked encrypted exam scores 0 (cannot pass empty) and active teacher exam blocks practice overwrite', async () => {
    const client = new SimWorkerClient()
    try {
      const { circuitInit } = buildProjectFromStandardLab('E-01', { includeReferenceWires: true })
      const secretFaults: FaultDecorator[] = [
        { id: 'exam_secret', targetId: 'w_e01_c1', kind: 'OPEN_CIRCUIT' },
      ]
      const bundle = await encryptFaultBundle(secretFaults, 'prof-secret')

      // Load circuit while encrypted exam is still locked (0 faults in circuit)
      await client.loadCircuit(
        {
          devices: circuitInit.devices,
          wires: circuitInit.wires,
          constructionMode: 'fast',
        },
        true,
      )
      await client.measureMultimeter('VAC', 'fu2:2', 'src:N')

      // Submitting an empty diagnosis while locked MUST NOT score 100 or pass!
      const lockedReport = await client.submitTroubleshootingTicket([])
      expect(lockedReport.score).toBe(0)
      expect(lockedReport.passed).toBe(false)
      expect(lockedReport.totalFaults).toBe(0)

      // Unlock the teacher exam
      const unlocked = await client.loadEncryptedExamBundle(
        { devices: circuitInit.devices, wires: circuitInit.wires, constructionMode: 'fast' },
        bundle,
        'prof-secret',
      )
      expect(unlocked.ok).toBe(true)

      // Trigger a safety violation, then attempt to overwrite exam with a random practice fault
      expect((await client.repairFaultTarget('w_e01_c1')).ok).toBe(false)
      await client.injectRandomPracticeFault()

      // Original teacher exam fault + safety violation penalty MUST still be enforced!
      await client.setBreakerClosed('qf1', false)
      const rep = await client.repairFaultTarget('w_e01_c1')
      expect(rep.ok).toBe(true)
      if (rep.ok) {
        expect(rep.value.repairedCount).toBe(1)
      }
      await client.setBreakerClosed('qf1', true)
      await client.measureMultimeter('VAC', 'fu2:2', 'src:N')
      const finalReport = await client.submitTroubleshootingTicket([
        { targetId: 'w_e01_c1', kind: 'OPEN_CIRCUIT' },
      ])
      expect(finalReport.hitCount).toBe(1)
      expect(finalReport.safetyViolationPenalty).toBeGreaterThan(0)
    } finally {
      client.dispose()
    }
  })

  it('Review B4: FREE-CABINET starts empty (not pre-wired E-01) and markSaved does not bump projectSessionNonce', () => {
    const { project, circuitInit } = buildProjectFromStandardLab('FREE-CABINET', {
      includeReferenceWires: true,
    })
    expect(project.sceneId).toBe('FREE-CABINET')
    expect(project.wires).toHaveLength(0)
    expect(project.components).toHaveLength(1)
    expect(project.components[0]?.catalogId).toBe('source-pwr')
    expect(circuitInit.wires).toHaveLength(0)

    const store = useWorkbenchStore.getState()
    store.openScene('E-01')
    const nonceAfterOpen = useWorkbenchStore.getState().projectSessionNonce
    useWorkbenchStore.getState().markSaved('D:/temp/first-save.plcproj')
    expect(useWorkbenchStore.getState().activeFilePath).toBe('D:/temp/first-save.plcproj')
    expect(useWorkbenchStore.getState().projectSessionNonce).toBe(nonceAfterOpen)
  })
})

describe('3D Device Pedia catalog, degradation & recovery helpers', () => {
  it('covers all 38 catalog entries across 4 families with empty-search & partial/unavailable/corrupted states', () => {
    expect(DEVICE_PEDIA_CATALOG.length).toBe(38)
    expect(filterPediaCatalog('all', '').length).toBe(38)
    expect(filterPediaCatalog('low-voltage', '接触器').some((e) => e.id === 'contactor-ac')).toBe(true)
    expect(filterPediaCatalog('all', '不存在的元器件XYZ').length).toBe(0)

    const xt = DEVICE_PEDIA_CATALOG.find((e) => e.id === 'terminal-block-xt')!
    expect(xt.supportsExplosion).toBe(false)
    expect(hasInstalledPediaModel(xt.id)).toBe(true)
    expect(
      resolvePediaViewMode({ entry: xt, modelInstalled: true, loadState: 'ready' }),
    ).toBe('partial')

    const km = DEVICE_PEDIA_CATALOG.find((e) => e.id === 'contactor-ac')!
    expect(resolvePediaModelUrl(km)).toBe('/assets/pedia/contactor-ac.pedia.glb')
    expect(
      resolvePediaViewMode({ entry: km, modelInstalled: true, loadState: 'corrupted' }),
    ).toBe('corrupted')
    expect(
      resolvePediaViewMode({ entry: km, modelInstalled: true, loadState: 'ready' }),
    ).toBe('ready')

    // All 38/38 Pedia models are now installed in production, while the unavailable view guard remains intact
    expect(DEVICE_PEDIA_CATALOG.every((e) => hasInstalledPediaModel(e.id))).toBe(true)
    expect(
      resolvePediaViewMode({ entry: km, modelInstalled: false, loadState: 'idle' }),
    ).toBe('unavailable')
  })
})
