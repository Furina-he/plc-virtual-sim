import { Worker } from 'node:worker_threads'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  applyForceMask,
  getBit,
  scaleMitsubishiRawToNormalized,
  scaleNormalizedToMitsubishiRaw,
  scaleNormalizedToSiemensRaw,
  scaleSiemensRawToNormalized,
  setBit,
  UPI_AI_BYTES,
  UPI_AI_OFFSET,
  UPI_AO_BYTES,
  UPI_AO_OFFSET,
  UPI_BYTE_LENGTH,
  UPI_DI_BYTES,
  UPI_DI_OFFSET,
  UPI_DO_BYTES,
  UPI_DO_OFFSET,
  UPI_FORCE_BYTES,
  UPI_FORCE_OFFSET,
  UPI_HMI_BYTES,
  UPI_HMI_OFFSET,
  UPI_TELEMETRY_BYTES,
  UPI_TELEMETRY_OFFSET,
  UpiSeqLockBuffer,
} from './layout'

describe('UPI 1024B layout & SeqLock', () => {
  it('sums all non-overlapping regions to exactly 1024 bytes', () => {
    expect(UPI_DI_OFFSET).toBe(0x000)
    expect(UPI_DO_OFFSET).toBe(UPI_DI_OFFSET + UPI_DI_BYTES)
    expect(UPI_FORCE_OFFSET).toBe(UPI_DO_OFFSET + UPI_DO_BYTES)
    expect(UPI_AI_OFFSET).toBe(UPI_FORCE_OFFSET + UPI_FORCE_BYTES)
    expect(UPI_AO_OFFSET).toBe(UPI_AI_OFFSET + UPI_AI_BYTES)
    expect(UPI_HMI_OFFSET).toBe(UPI_AO_OFFSET + UPI_AO_BYTES)
    expect(UPI_TELEMETRY_OFFSET).toBe(UPI_HMI_OFFSET + UPI_HMI_BYTES)
    expect(UPI_TELEMETRY_OFFSET + UPI_TELEMETRY_BYTES).toBe(UPI_BYTE_LENGTH)
    expect(UPI_BYTE_LENGTH).toBe(1024)
  })

  it('rejects SharedArrayBuffers whose size is not 1024 bytes', () => {
    expect(() => new UpiSeqLockBuffer(new SharedArrayBuffer(512))).toThrow(RangeError)
  })

  it('writes and reads DI/DO/AI/AO/HMI/Telemetry atomically with even seqGeneration', () => {
    const upi = new UpiSeqLockBuffer()
    expect(upi.getSeqGeneration()).toBe(0)

    const seq = upi.writeFrame((w) => {
      // During writeFrame, seqGeneration must be odd
      expect(upi.getSeqGeneration() & 1).toBe(1)
      w.setDiBit(0, true)
      w.setDiBit(255, true)
      w.setDoBit(13, true)
      w.setForceDi(5, true, true)
      w.setForceDo(7, true, false)
      w.setAi(0, 27_648)
      w.setAo(63, -4_000)
      w.setHmiRegister(287, 12_345)
      w.setTick(99)
      w.setSolverTimeUs(412)
      w.setSidecarRttUs(1850)
      w.setSimSpeedPermille(1000)
      w.setStatusFlags(0b10)
    })

    expect(seq).toBe(2)
    const snap = upi.readSnapshot()
    expect(snap.telemetry.seqGeneration).toBe(2)
    expect(snap.telemetry.tick).toBe(99)
    expect(snap.telemetry.solverTimeUs).toBe(412)
    expect(snap.telemetry.sidecarRttUs).toBe(1850)
    expect(snap.telemetry.simSpeedPermille).toBe(1000)
    expect(snap.telemetry.statusAndFaultFlags).toBe(0b10)
    expect(getBit(snap.di, 0)).toBe(true)
    expect(getBit(snap.di, 255)).toBe(true)
    expect(getBit(snap.do, 13)).toBe(true)
    expect(getBit(snap.forceDiMask, 5)).toBe(true)
    expect(getBit(snap.forceDiVal, 5)).toBe(true)
    expect(getBit(snap.forceDoMask, 7)).toBe(true)
    expect(getBit(snap.forceDoVal, 7)).toBe(false)
    expect(snap.ai[0]).toBe(27_648)
    expect(snap.ao[63]).toBe(-4_000)
    expect(snap.hmi[287]).toBe(12_345)
  })

  it('applies 128-bit force overrides without altering bits 128..255', () => {
    const raw = new Uint8Array(UPI_DI_BYTES)
    const mask = new Uint8Array(16)
    const val = new Uint8Array(16)
    setBit(raw, 2, true)
    setBit(raw, 200, true)
    // Force bit 2 -> 0, bit 3 -> 1
    setBit(mask, 2, true)
    setBit(val, 2, false)
    setBit(mask, 3, true)
    setBit(val, 3, true)

    const effective = applyForceMask(raw, mask, val)
    expect(getBit(effective, 2)).toBe(false)
    expect(getBit(effective, 3)).toBe(true)
    expect(getBit(effective, 200)).toBe(true)
  })

  it('scales analog channels for Siemens 0..27648 and Mitsubishi 0..4000', () => {
    expect(scaleNormalizedToSiemensRaw(0.5)).toBe(13_824)
    expect(scaleSiemensRawToNormalized(27_648)).toBe(1)
    expect(scaleNormalizedToMitsubishiRaw(0.25)).toBe(1_000)
    expect(scaleMitsubishiRawToNormalized(4_000)).toBe(1)
  })

  it('guarantees zero torn reads under concurrent multi-threaded UpiSeqLockBuffer.writeFrame stress', async () => {
    const sab = new SharedArrayBuffer(UPI_BYTE_LENGTH)
    const reader = new UpiSeqLockBuffer(sab)
    const layoutUrl = new URL('./layout.ts', import.meta.url).href

    // Worker imports and executes the REAL UpiSeqLockBuffer.writeFrame implementation
    // writing paired coherent invariants across DO[0..1], AI[0], AO[63], HMI[287], and tick.
    const workerCode = `
      const { parentPort, workerData } = require('node:worker_threads');
      (async () => {
        parentPort.postMessage('worker-started');
        const { UpiSeqLockBuffer } = await import(workerData.layoutUrl);
        parentPort.postMessage('layout-imported');
        const upi = new UpiSeqLockBuffer(workerData.sab);
        for (let i = 1; i <= 25000; i++) {
          const odd = (i & 1) === 1;
          const val = i & 0x3fff;
          upi.writeFrame((w) => {
            w.setDoBit(0, odd);
            w.setDoBit(1, !odd);
            w.setAi(0, val);
            w.setAo(63, -val);
            w.setHmiRegister(287, val);
            w.setTick(i);
          });
        }
        parentPort.postMessage('frames-written');
      })().catch((err) => {
        console.error(err);
        process.exit(1);
      });
    `

    const startedAt = performance.now()
    const lifecycle: { phase: string; elapsedMs: number }[] = []
    const worker = new Worker(workerCode, {
      eval: true,
      execArgv: ['--experimental-strip-types', '--disable-warning=ExperimentalWarning'],
      workerData: { sab, layoutUrl },
    })
    const recordPhase = (phase: string): void => {
      lifecycle.push({ phase, elapsedMs: Math.round(performance.now() - startedAt) })
    }
    worker.once('online', () => recordPhase('online'))
    worker.on('message', (phase: string) => recordPhase(phase))
    worker.once('error', (error) => recordPhase(`error: ${error.message}`))
    worker.once('exit', (code) => recordPhase(`exit: ${code}`))
    let snapshotsChecked = 0
    let tornReads = 0

    let done = false
    onTestFinished(() => {
      console.info('UPI stress lifecycle', JSON.stringify({
        lifecycle,
        elapsedMs: Math.round(performance.now() - startedAt),
        done,
        snapshotsChecked,
        tornReads,
        seqGeneration: reader.getSeqGeneration(),
      }))
    })
    const workerDone = new Promise<void>((resolve, reject) => {
      worker.once('exit', (code) => {
        done = true
        if (code === 0) resolve()
        else reject(new Error(`Worker exited with ${code}`))
      })
      worker.once('error', reject)
    })

    while (!done) {
      const snap = reader.readSnapshot()
      if (snap.telemetry.tick > 0) {
        snapshotsChecked += 1
        const km1 = getBit(snap.do, 0)
        const km2 = getBit(snap.do, 1)
        const expectedVal = snap.telemetry.tick & 0x3fff
        if (km1 === km2 || snap.ai[0] !== expectedVal || snap.ao[63] !== -expectedVal || snap.hmi[287] !== expectedVal) {
          tornReads += 1
        }
      }
      if (snapshotsChecked % 50 === 0) {
        await new Promise((r) => setImmediate(r))
      }
    }

    await workerDone
    const finalSnap = reader.readSnapshot()
    expect(finalSnap.telemetry.tick).toBe(25_000)
    expect(finalSnap.telemetry.seqGeneration).toBe(50_000)
    expect(tornReads).toBe(0)
    expect(snapshotsChecked).toBeGreaterThan(0)
  })
})
