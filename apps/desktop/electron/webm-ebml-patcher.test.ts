import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildSuggestedRecordingFileName,
  createRecorderSession,
  MIN_FREE_DISK_BYTES,
} from './recorder-writer'
import {
  EBML_ID_CLUSTER,
  EBML_ID_CLUSTER_TIMESTAMP,
  EBML_ID_CUES,
  EBML_ID_EBML,
  EBML_ID_INFO,
  EBML_ID_SEGMENT,
  EBML_ID_SIMPLE_BLOCK,
  EBML_ID_TIMESTAMP_SCALE,
  EBML_ID_TRACK_ENTRY,
  EBML_ID_TRACK_NUMBER,
  EBML_ID_TRACK_TYPE,
  EBML_ID_TRACKS,
  encodeElementId,
  encodeUintPayload,
  inspectWebmMetadata,
  makeElement,
  patchWebmEbmlMetadata,
} from './webm-ebml-patcher'

const UNKNOWN_VINT_8 = Buffer.from([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])

function makeSimpleBlock(trackNumber: number, relativeTimestampMs: number, payloadByte: number): Buffer {
  const blockBody = Buffer.alloc(6)
  blockBody[0] = 0x80 | trackNumber // 1-byte VINT track number
  blockBody.writeInt16BE(relativeTimestampMs, 1)
  blockBody[3] = 0x80 // keyframe flag
  blockBody[4] = payloadByte
  blockBody[5] = payloadByte ^ 0xff
  return makeElement(EBML_ID_SIMPLE_BLOCK, blockBody)
}

function buildSyntheticStreamingWebm(useUnknownClusterSizes: boolean): Buffer {
  // EBML Header (DocType = "webm")
  const docType = makeElement(0x4282, Buffer.from('webm', 'ascii'))
  const ebml = makeElement(EBML_ID_EBML, docType)

  // Info WITHOUT Duration (just like Chromium MediaRecorder streaming output)
  const info = makeElement(
    EBML_ID_INFO,
    makeElement(EBML_ID_TIMESTAMP_SCALE, encodeUintPayload(1_000_000)),
  )

  // Tracks: Video track #1 + Audio track #2
  const videoTrack = makeElement(
    EBML_ID_TRACK_ENTRY,
    Buffer.concat([
      makeElement(EBML_ID_TRACK_NUMBER, encodeUintPayload(1)),
      makeElement(EBML_ID_TRACK_TYPE, encodeUintPayload(1)),
    ]),
  )
  const audioTrack = makeElement(
    EBML_ID_TRACK_ENTRY,
    Buffer.concat([
      makeElement(EBML_ID_TRACK_NUMBER, encodeUintPayload(2)),
      makeElement(EBML_ID_TRACK_TYPE, encodeUintPayload(2)),
    ]),
  )
  const tracks = makeElement(EBML_ID_TRACKS, Buffer.concat([videoTrack, audioTrack]))

  // Three clusters at 0ms, 2000ms, 4000ms (last block at +1500ms => 5500ms total media span)
  const buildCluster = (tsMs: number, blockRelMs: number, tag: number): Buffer => {
    const payload = Buffer.concat([
      makeElement(EBML_ID_CLUSTER_TIMESTAMP, encodeUintPayload(tsMs)),
      makeSimpleBlock(1, 0, tag),
      makeSimpleBlock(1, blockRelMs, tag + 1),
    ])
    if (useUnknownClusterSizes) {
      return Buffer.concat([encodeElementId(EBML_ID_CLUSTER), UNKNOWN_VINT_8, payload])
    }
    return makeElement(EBML_ID_CLUSTER, payload)
  }

  const c0 = buildCluster(0, 1200, 0x11)
  const c1 = buildCluster(2000, 1400, 0x22)
  const c2 = buildCluster(4000, 1500, 0x33)

  // Unknown-size Segment header, no SeekHead, no Cues
  const segmentHeader = Buffer.concat([encodeElementId(EBML_ID_SEGMENT), UNKNOWN_VINT_8])
  return Buffer.concat([ebml, segmentHeader, info, tracks, c0, c1, c2])
}

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('★(1) WebM EBML Duration/Cues patcher & streaming recorder-writer', () => {
  it('patches unknown-size Segment & unknown-size Clusters with exact Duration, SeekHead, and Cues', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plc-webm-test-'))
    tempDirs.push(dir)
    const inputPath = join(dir, 'raw.part.webm')
    const outputPath = join(dir, 'patched.webm')

    const rawWebm = buildSyntheticStreamingWebm(true)
    writeFileSync(inputPath, rawWebm)

    // Before patching: Segment size is unknown and Duration is NaN
    const before = inspectWebmMetadata(inputPath)
    expect(before.segmentSizeKnown).toBe(false)
    expect(Number.isNaN(before.durationMs)).toBe(true)

    const patchRes = patchWebmEbmlMetadata(inputPath, outputPath, 5533)
    expect(patchRes.clusterCount).toBe(3)
    expect(patchRes.cueCount).toBe(3)
    expect(patchRes.durationMs).toBe(5533)

    // Independent verification of the patched container
    const after = inspectWebmMetadata(outputPath)
    expect(after.segmentSizeKnown).toBe(true)
    expect(after.segmentPayloadBytes).toBe(patchRes.segmentPayloadBytes)
    expect(Number.isFinite(after.durationMs)).toBe(true)
    expect(Math.abs(after.durationMs - 5533)).toBeLessThanOrEqual(1500)

    // SeekHead must index Info, Tracks, and Cues in order
    expect(after.seekTargets[EBML_ID_INFO]).toBeGreaterThan(0)
    expect(after.seekTargets[EBML_ID_TRACKS]).toBeGreaterThan(after.seekTargets[EBML_ID_INFO]!)
    expect(after.seekTargets[EBML_ID_CUES]).toBeGreaterThan(after.seekTargets[EBML_ID_TRACKS]!)

    // Every CuePoint must point byte-accurately to a Cluster magic header (0x1F43B675)
    expect(after.cueEntries.map((c) => c.cueTimeTicks)).toEqual([0, 2000, 4000])
    expect(after.cueEntries.every((c) => c.hitsClusterMagic)).toBe(true)
  })

  it('streams chunks through recorder-writer, handles low-disk stop safely, and preserves recorded data', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plc-rec-test-'))
    tempDirs.push(dir)
    const rawWebm = buildSyntheticStreamingWebm(false)

    let simulatedFreeBytes = MIN_FREE_DISK_BYTES * 4
    const session = createRecorderSession(
      { projectName: 'E-02: 自锁控制 / 实训', cacheDir: dir },
      { getFreeDiskBytes: () => simulatedFreeBytes },
    )

    // Stream full valid WebM in two chunks
    const mid = Math.floor(rawWebm.byteLength / 2)
    const r1 = await session.appendChunk(rawWebm.subarray(0, mid))
    expect(r1.ok).toBe(true)
    const r2 = await session.appendChunk(rawWebm.subarray(mid))
    expect(r2.ok).toBe(true)

    // Simulate disk dropping below 100 MiB threshold
    simulatedFreeBytes = 50 * 1024 * 1024
    const r3 = await session.appendChunk(Buffer.from([1, 2, 3, 4]))
    expect(r3.ok).toBe(false)
    if (!r3.ok) {
      expect(r3.code).toBe('disk_space_exhausted')
    }

    // Auto-finalize preserves previously written valid footage with patched EBML metadata
    const fin = await session.finalize(5550, 'disk_space_exhausted')
    expect(fin.ebmlPatched).toBe(true)
    expect(fin.stoppedReason).toBe('disk_space_exhausted')
    expect(fin.cueCount).toBe(3)

    const exportedPath = join(dir, 'exported.webm')
    session.exportTo(exportedPath)
    const meta = inspectWebmMetadata(exportedPath)
    expect(Number.isFinite(meta.durationMs)).toBe(true)
    expect(meta.cueEntries).toHaveLength(3)
    expect(meta.cueEntries.every((c) => c.hitsClusterMagic)).toBe(true)

    session.cleanup()
  })

  it('formats suggested recording filenames cleanly without invalid Windows characters', () => {
    const name = buildSuggestedRecordingFileName(
      'E-04: 正反转/互锁*实训',
      new Date(2026, 11, 1, 9, 5, 7),
    )
    expect(name).toBe('E-04__正反转_互锁_实训_20261201_090507.webm')
  })
})
