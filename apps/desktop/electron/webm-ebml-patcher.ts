import { closeSync, openSync, readSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs'

/**
 * Pure Node Buffer streaming WebM EBML metadata patcher (zero external dependencies).
 * Fixes Chromium MediaRecorder streaming `.webm` output where Segment has unknown size,
 * Info lacks `Duration`, and trailing `Cues` + leading `SeekHead` are missing.
 *
 * Memory complexity is O(number of clusters) — Cluster payloads are streamed in 64 KiB
 * chunks rather than buffered in RAM, supporting 30+ minute 1080p recordings safely.
 */

export const EBML_ID_EBML = 0x1a45dfa3
export const EBML_ID_SEGMENT = 0x18538067
export const EBML_ID_SEEK_HEAD = 0x114d9b74
export const EBML_ID_SEEK = 0x4dbb
export const EBML_ID_SEEK_ID = 0x53ab
export const EBML_ID_SEEK_POSITION = 0x53ac
export const EBML_ID_INFO = 0x1549a966
export const EBML_ID_TIMESTAMP_SCALE = 0x2ad7b1
export const EBML_ID_DURATION = 0x4489
export const EBML_ID_TRACKS = 0x1654ae6b
export const EBML_ID_TRACK_ENTRY = 0xae
export const EBML_ID_TRACK_NUMBER = 0xd7
export const EBML_ID_TRACK_TYPE = 0x83
export const EBML_ID_CLUSTER = 0x1f43b675
export const EBML_ID_CLUSTER_TIMESTAMP = 0xe7
export const EBML_ID_SIMPLE_BLOCK = 0xa3
export const EBML_ID_BLOCK_GROUP = 0xa0
export const EBML_ID_BLOCK = 0xa1
export const EBML_ID_CUES = 0x1c53bb6b
export const EBML_ID_CUE_POINT = 0xbb
export const EBML_ID_CUE_TIME = 0xb3
export const EBML_ID_CUE_TRACK_POSITIONS = 0xb7
export const EBML_ID_CUE_TRACK = 0xf7
export const EBML_ID_CUE_CLUSTER_POSITION = 0xf1
export const EBML_ID_VOID = 0xec

const SEGMENT_LEVEL_IDS = new Set<number>([
  EBML_ID_SEEK_HEAD,
  EBML_ID_INFO,
  EBML_ID_TRACKS,
  EBML_ID_CLUSTER,
  EBML_ID_CUES,
  0x1254c367, // Tags
  0x1043a770, // Chapters
  0x1941a469, // Attachments
])

const COPY_CHUNK_BYTES = 64 * 1024
const DEFAULT_TIMESTAMP_SCALE_NS = 1_000_000

interface VintReadResult {
  readonly value: number
  readonly length: number
  readonly unknown: boolean
}

export function encodeElementId(id: number): Buffer {
  if (id <= 0xff) return Buffer.from([id])
  if (id <= 0xffff) return Buffer.from([(id >> 8) & 0xff, id & 0xff])
  if (id <= 0xffffff) return Buffer.from([(id >> 16) & 0xff, (id >> 8) & 0xff, id & 0xff])
  return Buffer.from([
    (id >>> 24) & 0xff,
    (id >>> 16) & 0xff,
    (id >>> 8) & 0xff,
    id & 0xff,
  ])
}

export function encodeVintSize(size: number, fixedWidth?: number): Buffer {
  if (!Number.isSafeInteger(size) || size < 0) {
    throw new RangeError(`Invalid EBML VINT size: ${size}`)
  }

  let width = fixedWidth ?? 1
  if (fixedWidth === undefined) {
    // Choose smallest width where value < (2^(7*w) - 1) so all-ones unknown sentinel is never emitted
    const limits = [
      0x7e,
      0x3ffe,
      0x1ffffe,
      0x0ffffffe,
      0x07fffffffe,
      0x03fffffffffe,
      0x01fffffffffffe,
      Number.MAX_SAFE_INTEGER,
    ]
    width = limits.findIndex((limit) => size <= limit) + 1
    if (width <= 0) width = 8
  }

  const out = Buffer.alloc(width)
  let remaining = BigInt(size)
  for (let i = width - 1; i >= 0; i--) {
    out[i] = Number(remaining & 0xffn)
    remaining >>= 8n
  }
  out[0] = (out[0] ?? 0) | (1 << (8 - width))
  return out
}

export function encodeUintPayload(value: number, fixedWidth?: number): Buffer {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`Invalid EBML uint payload: ${value}`)
  }
  if (fixedWidth !== undefined) {
    const out = Buffer.alloc(fixedWidth)
    let rem = BigInt(value)
    for (let i = fixedWidth - 1; i >= 0; i--) {
      out[i] = Number(rem & 0xffn)
      rem >>= 8n
    }
    return out
  }
  if (value === 0) return Buffer.from([0x00])
  const bytes: number[] = []
  let rem = BigInt(value)
  while (rem > 0n) {
    bytes.unshift(Number(rem & 0xffn))
    rem >>= 8n
  }
  return Buffer.from(bytes)
}

export function encodeFloat64Payload(value: number): Buffer {
  const out = Buffer.alloc(8)
  out.writeDoubleBE(value, 0)
  return out
}

export function makeElement(id: number, payload: Buffer, fixedSizeWidth?: number): Buffer {
  const idBuf = encodeElementId(id)
  const sizeBuf = encodeVintSize(payload.byteLength, fixedSizeWidth)
  return Buffer.concat([idBuf, sizeBuf, payload])
}

function readElementIdFromBuffer(buf: Buffer, offset: number): VintReadResult | null {
  if (offset >= buf.byteLength) return null
  const first = buf[offset] ?? 0
  if (first === 0) return null
  let mask = 0x80
  let length = 1
  while (length <= 4 && (first & mask) === 0) {
    mask >>= 1
    length += 1
  }
  if (length > 4 || offset + length > buf.byteLength) return null
  let value = 0
  for (let i = 0; i < length; i++) {
    value = value * 256 + (buf[offset + i] ?? 0)
  }
  return { value, length, unknown: false }
}

function readVintSizeFromBuffer(buf: Buffer, offset: number): VintReadResult | null {
  if (offset >= buf.byteLength) return null
  const first = buf[offset] ?? 0
  if (first === 0) return null
  let mask = 0x80
  let length = 1
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1
    length += 1
  }
  if (length > 8 || offset + length > buf.byteLength) return null
  const firstVal = first & (mask - 1)
  let allOnes = firstVal === mask - 1
  let acc = BigInt(firstVal)
  for (let i = 1; i < length; i++) {
    const b = buf[offset + i] ?? 0
    if (b !== 0xff) allOnes = false
    acc = (acc << 8n) | BigInt(b)
  }
  return {
    value: allOnes ? -1 : Number(acc),
    length,
    unknown: allOnes,
  }
}

function readUintBE(buf: Buffer, offset: number, length: number): number {
  let acc = 0n
  for (let i = 0; i < length; i++) {
    acc = (acc << 8n) | BigInt(buf[offset + i] ?? 0)
  }
  return Number(acc)
}

function readFloatBE(buf: Buffer, offset: number, length: number): number {
  if (length === 4) return buf.readFloatBE(offset)
  if (length === 8) return buf.readDoubleBE(offset)
  return Number.NaN
}

interface ElementHeader {
  readonly id: number
  readonly headerOffset: number
  readonly dataOffset: number
  readonly size: number | null
}

function readHeaderAt(fd: number, fileSize: number, offset: number): ElementHeader | null {
  if (offset >= fileSize) return null
  const probeLen = Math.min(16, fileSize - offset)
  const probe = Buffer.alloc(probeLen)
  const read = readSync(fd, probe, 0, probeLen, offset)
  if (read <= 0) return null

  const idRes = readElementIdFromBuffer(probe, 0)
  if (!idRes) return null
  const sizeRes = readVintSizeFromBuffer(probe, idRes.length)
  if (!sizeRes) return null

  return {
    id: idRes.value,
    headerOffset: offset,
    dataOffset: offset + idRes.length + sizeRes.length,
    size: sizeRes.unknown ? null : sizeRes.value,
  }
}

function readSlice(fd: number, offset: number, length: number): Buffer {
  const buf = Buffer.alloc(length)
  let filled = 0
  while (filled < length) {
    const n = readSync(fd, buf, filled, length - filled, offset + filled)
    if (n <= 0) break
    filled += n
  }
  return filled === length ? buf : buf.subarray(0, filled)
}

interface ParsedInfo {
  readonly timestampScaleNs: number
  readonly keptChildBuffers: readonly Buffer[]
}

function parseInfoPayload(payload: Buffer): ParsedInfo {
  let timestampScaleNs = DEFAULT_TIMESTAMP_SCALE_NS
  const keptChildBuffers: Buffer[] = []
  let pos = 0
  while (pos < payload.byteLength) {
    const idRes = readElementIdFromBuffer(payload, pos)
    if (!idRes) break
    const sizeRes = readVintSizeFromBuffer(payload, pos + idRes.length)
    if (!sizeRes || sizeRes.unknown) break
    const childStart = pos
    const dataStart = pos + idRes.length + sizeRes.length
    const childEnd = Math.min(payload.byteLength, dataStart + sizeRes.value)

    if (idRes.value === EBML_ID_TIMESTAMP_SCALE && sizeRes.value > 0 && sizeRes.value <= 8) {
      timestampScaleNs = readUintBE(payload, dataStart, sizeRes.value)
    }

    // Strip any stale Duration element; we append a fresh Float64 Duration
    if (idRes.value !== EBML_ID_DURATION) {
      keptChildBuffers.push(payload.subarray(childStart, childEnd))
    }
    pos = childEnd
  }
  return { timestampScaleNs, keptChildBuffers }
}

function extractVideoTrackNumber(tracksPayload: Buffer): number {
  let pos = 0
  while (pos < tracksPayload.byteLength) {
    const idRes = readElementIdFromBuffer(tracksPayload, pos)
    if (!idRes) break
    const sizeRes = readVintSizeFromBuffer(tracksPayload, pos + idRes.length)
    if (!sizeRes || sizeRes.unknown) break
    const dataStart = pos + idRes.length + sizeRes.length
    const end = Math.min(tracksPayload.byteLength, dataStart + sizeRes.value)

    if (idRes.value === EBML_ID_TRACK_ENTRY) {
      let trackNumber: number | null = null
      let trackType: number | null = null
      let inner = dataStart
      while (inner < end) {
        const cId = readElementIdFromBuffer(tracksPayload, inner)
        if (!cId) break
        const cSize = readVintSizeFromBuffer(tracksPayload, inner + cId.length)
        if (!cSize || cSize.unknown) break
        const cData = inner + cId.length + cSize.length
        const cEnd = Math.min(end, cData + cSize.value)
        if (cId.value === EBML_ID_TRACK_NUMBER && cSize.value <= 8) {
          trackNumber = readUintBE(tracksPayload, cData, cSize.value)
        } else if (cId.value === EBML_ID_TRACK_TYPE && cSize.value <= 8) {
          trackType = readUintBE(tracksPayload, cData, cSize.value)
        }
        inner = cEnd
      }
      if (trackType === 1 && trackNumber !== null) {
        return trackNumber
      }
    }
    pos = end
  }
  return 1
}

interface ScannedCluster {
  readonly fileOffset: number
  readonly dataOffset: number
  readonly payloadBytes: number
  readonly byteLength: number
  readonly timestampTicks: number
  readonly maxBlockRelTicks: number
}

function inspectBlockRelativeTimestamp(fd: number, fileSize: number, blockDataOffset: number): number {
  const probeLen = Math.min(12, fileSize - blockDataOffset)
  if (probeLen < 3) return 0
  const buf = readSlice(fd, blockDataOffset, probeLen)
  const trackVint = readVintSizeFromBuffer(buf, 0)
  if (!trackVint || trackVint.length + 2 > buf.byteLength) return 0
  return buf.readInt16BE(trackVint.length)
}

function scanCluster(fd: number, fileSize: number, header: ElementHeader): ScannedCluster {
  const limit = header.size !== null ? Math.min(fileSize, header.dataOffset + header.size) : fileSize
  let cursor = header.dataOffset
  let timestampTicks = 0
  let maxBlockRelTicks = 0

  while (cursor < limit) {
    const child = readHeaderAt(fd, fileSize, cursor)
    if (!child) break

    // For unknown-size clusters, stop immediately at the next Segment-level sibling
    if (header.size === null && SEGMENT_LEVEL_IDS.has(child.id)) {
      return {
        fileOffset: header.headerOffset,
        dataOffset: header.dataOffset,
        payloadBytes: child.headerOffset - header.dataOffset,
        byteLength: child.headerOffset - header.headerOffset,
        timestampTicks,
        maxBlockRelTicks,
      }
    }

    if (child.size === null) break
    const childEnd = Math.min(limit, child.dataOffset + child.size)

    if (child.id === EBML_ID_CLUSTER_TIMESTAMP && child.size > 0 && child.size <= 8) {
      const tsBuf = readSlice(fd, child.dataOffset, child.size)
      timestampTicks = readUintBE(tsBuf, 0, tsBuf.byteLength)
    } else if (child.id === EBML_ID_SIMPLE_BLOCK) {
      const rel = inspectBlockRelativeTimestamp(fd, fileSize, child.dataOffset)
      if (rel > maxBlockRelTicks) maxBlockRelTicks = rel
    } else if (child.id === EBML_ID_BLOCK_GROUP) {
      let inner = child.dataOffset
      while (inner < childEnd) {
        const bgChild = readHeaderAt(fd, fileSize, inner)
        if (!bgChild || bgChild.size === null) break
        if (bgChild.id === EBML_ID_BLOCK) {
          const rel = inspectBlockRelativeTimestamp(fd, fileSize, bgChild.dataOffset)
          if (rel > maxBlockRelTicks) maxBlockRelTicks = rel
        }
        inner = Math.min(childEnd, bgChild.dataOffset + bgChild.size)
      }
    }

    cursor = childEnd
  }

  return {
    fileOffset: header.headerOffset,
    dataOffset: header.dataOffset,
    payloadBytes: cursor - header.dataOffset,
    byteLength: cursor - header.headerOffset,
    timestampTicks,
    maxBlockRelTicks,
  }
}

function buildSeekEntry(targetId: number, segmentRelativePosition: number): Buffer {
  // Fixed 8-byte SeekPosition guarantees SeekHead size is invariant to file size
  const seekIdEl = makeElement(EBML_ID_SEEK_ID, encodeElementId(targetId))
  const seekPosEl = makeElement(
    EBML_ID_SEEK_POSITION,
    encodeUintPayload(segmentRelativePosition, 8),
  )
  return makeElement(EBML_ID_SEEK, Buffer.concat([seekIdEl, seekPosEl]))
}

function buildSeekHead(infoPos: number, tracksPos: number, cuesPos: number): Buffer {
  const payload = Buffer.concat([
    buildSeekEntry(EBML_ID_INFO, infoPos),
    buildSeekEntry(EBML_ID_TRACKS, tracksPos),
    buildSeekEntry(EBML_ID_CUES, cuesPos),
  ])
  return makeElement(EBML_ID_SEEK_HEAD, payload)
}

function buildCues(
  videoTrackNumber: number,
  entries: readonly { readonly timestampTicks: number; readonly clusterRelativePos: number }[],
): Buffer {
  const cuePoints: Buffer[] = []
  for (const entry of entries) {
    const cueTime = makeElement(EBML_ID_CUE_TIME, encodeUintPayload(entry.timestampTicks))
    const cueTrack = makeElement(EBML_ID_CUE_TRACK, encodeUintPayload(videoTrackNumber))
    const cueClusterPos = makeElement(
      EBML_ID_CUE_CLUSTER_POSITION,
      encodeUintPayload(entry.clusterRelativePos),
    )
    const cueTrackPositions = makeElement(
      EBML_ID_CUE_TRACK_POSITIONS,
      Buffer.concat([cueTrack, cueClusterPos]),
    )
    cuePoints.push(makeElement(EBML_ID_CUE_POINT, Buffer.concat([cueTime, cueTrackPositions])))
  }
  return makeElement(EBML_ID_CUES, Buffer.concat(cuePoints))
}

function streamCopyRange(
  inFd: number,
  outFd: number,
  srcOffset: number,
  byteLength: number,
): void {
  const buf = Buffer.allocUnsafe(Math.min(COPY_CHUNK_BYTES, Math.max(1, byteLength)))
  let remaining = byteLength
  let pos = srcOffset
  while (remaining > 0) {
    const toRead = Math.min(buf.byteLength, remaining)
    const n = readSync(inFd, buf, 0, toRead, pos)
    if (n <= 0) break
    let written = 0
    while (written < n) {
      written += writeSync(outFd, buf, written, n - written)
    }
    pos += n
    remaining -= n
  }
}

export interface WebmPatchResult {
  readonly outputPath: string
  readonly durationMs: number
  readonly clusterCount: number
  readonly cueCount: number
  readonly segmentPayloadBytes: number
}

/**
 * Streams `inputPath` into a fully seekable `.webm` at `outputPath` (atomic temp-file + rename
 * when `outputPath === inputPath`) with known Segment size, SeekHead, Info.Duration, and Cues.
 */
export function patchWebmEbmlMetadata(
  inputPath: string,
  outputPath: string,
  fallbackDurationMs: number,
): WebmPatchResult {
  const fileSize = statSync(inputPath).size
  const inFd = openSync(inputPath, 'r')

  try {
    const ebmlHeader = readHeaderAt(inFd, fileSize, 0)
    if (!ebmlHeader || ebmlHeader.id !== EBML_ID_EBML || ebmlHeader.size === null) {
      throw new Error('webm_invalid_ebml_header')
    }
    const ebmlEnd = ebmlHeader.dataOffset + ebmlHeader.size
    const ebmlRaw = readSlice(inFd, 0, ebmlEnd)

    const segHeader = readHeaderAt(inFd, fileSize, ebmlEnd)
    if (!segHeader || segHeader.id !== EBML_ID_SEGMENT) {
      throw new Error('webm_missing_segment_element')
    }

    const segLimit =
      segHeader.size !== null ? Math.min(fileSize, segHeader.dataOffset + segHeader.size) : fileSize

    let parsedInfo: ParsedInfo = {
      timestampScaleNs: DEFAULT_TIMESTAMP_SCALE_NS,
      keptChildBuffers: [
        makeElement(EBML_ID_TIMESTAMP_SCALE, encodeUintPayload(DEFAULT_TIMESTAMP_SCALE_NS)),
      ],
    }
    let tracksElement: Buffer | null = null
    let videoTrackNumber = 1
    const clusters: ScannedCluster[] = []

    let cursor = segHeader.dataOffset
    while (cursor < segLimit) {
      const el = readHeaderAt(inFd, fileSize, cursor)
      if (!el) break

      if (el.id === EBML_ID_INFO && el.size !== null) {
        const infoPayload = readSlice(inFd, el.dataOffset, el.size)
        parsedInfo = parseInfoPayload(infoPayload)
        cursor = el.dataOffset + el.size
      } else if (el.id === EBML_ID_TRACKS && el.size !== null) {
        const tracksPayload = readSlice(inFd, el.dataOffset, el.size)
        videoTrackNumber = extractVideoTrackNumber(tracksPayload)
        tracksElement = makeElement(EBML_ID_TRACKS, tracksPayload)
        cursor = el.dataOffset + el.size
      } else if (el.id === EBML_ID_CLUSTER) {
        const scanned = scanCluster(inFd, segLimit, el)
        clusters.push(scanned)
        cursor = scanned.fileOffset + scanned.byteLength
      } else if (el.size !== null) {
        cursor = el.dataOffset + el.size
      } else {
        break
      }
    }

    if (!tracksElement) {
      tracksElement = makeElement(EBML_ID_TRACKS, Buffer.alloc(0))
    }

    // Compute accurate total duration in TimestampScale ticks
    let maxClusterEndTicks = 0
    for (const c of clusters) {
      const endTicks = c.timestampTicks + Math.max(0, c.maxBlockRelTicks)
      if (endTicks > maxClusterEndTicks) maxClusterEndTicks = endTicks
    }
    const computedMs = (maxClusterEndTicks * parsedInfo.timestampScaleNs) / 1_000_000
    const safeFallbackMs = Number.isFinite(fallbackDurationMs) && fallbackDurationMs > 0
      ? fallbackDurationMs
      : 0
    const finalDurationMs =
      computedMs > 0
        ? safeFallbackMs > computedMs && safeFallbackMs - computedMs <= 2000
          ? safeFallbackMs
          : Math.max(computedMs, safeFallbackMs > 0 && clusters.length <= 1 ? safeFallbackMs : computedMs)
        : safeFallbackMs
    const durationTicks = (finalDurationMs * 1_000_000) / parsedInfo.timestampScaleNs

    const infoPayload = Buffer.concat([
      ...parsedInfo.keptChildBuffers,
      makeElement(EBML_ID_DURATION, encodeFloat64Payload(durationTicks)),
    ])
    const infoElement = makeElement(EBML_ID_INFO, infoPayload)

    // SeekHead has constant byte length thanks to fixed 8-byte SeekPosition fields
    const dummySeekHead = buildSeekHead(0, 0, 0)
    const infoPos = dummySeekHead.byteLength
    const tracksPos = infoPos + infoElement.byteLength
    const clustersStartPos = tracksPos + tracksElement.byteLength

    let clusterRelCursor = clustersStartPos
    const cueEntries: { timestampTicks: number; clusterRelativePos: number }[] = []
    const rewrittenClusterHeaders: Buffer[] = []
    for (const c of clusters) {
      const clusterHeaderBuf = Buffer.concat([
        encodeElementId(EBML_ID_CLUSTER),
        encodeVintSize(c.payloadBytes),
      ])
      rewrittenClusterHeaders.push(clusterHeaderBuf)
      cueEntries.push({
        timestampTicks: c.timestampTicks,
        clusterRelativePos: clusterRelCursor,
      })
      clusterRelCursor += clusterHeaderBuf.byteLength + c.payloadBytes
    }

    const cuesPos = clusterRelCursor
    const cuesElement = buildCues(videoTrackNumber, cueEntries)
    const seekHeadElement = buildSeekHead(infoPos, tracksPos, cuesPos)
    const segmentPayloadBytes = cuesPos + cuesElement.byteLength

    const writeTargetPath =
      outputPath === inputPath ? `${outputPath}.patching.tmp` : outputPath
    const outFd = openSync(writeTargetPath, 'w')

    try {
      const segHeaderBuf = Buffer.concat([
        encodeElementId(EBML_ID_SEGMENT),
        encodeVintSize(segmentPayloadBytes, 8),
      ])
      writeSync(outFd, ebmlRaw)
      writeSync(outFd, segHeaderBuf)
      writeSync(outFd, seekHeadElement)
      writeSync(outFd, infoElement)
      writeSync(outFd, tracksElement)

      for (let i = 0; i < clusters.length; i++) {
        const c = clusters[i]!
        writeSync(outFd, rewrittenClusterHeaders[i]!)
        streamCopyRange(inFd, outFd, c.dataOffset, c.payloadBytes)
      }

      writeSync(outFd, cuesElement)
    } catch (err) {
      closeSync(outFd)
      try {
        unlinkSync(writeTargetPath)
      } catch {
        // ignore cleanup error
      }
      throw err
    }

    closeSync(outFd)

    if (writeTargetPath !== outputPath) {
      closeSync(inFd)
      renameSync(writeTargetPath, outputPath)
      return {
        outputPath,
        durationMs: finalDurationMs,
        clusterCount: clusters.length,
        cueCount: cueEntries.length,
        segmentPayloadBytes,
      }
    }

    return {
      outputPath,
      durationMs: finalDurationMs,
      clusterCount: clusters.length,
      cueCount: cueEntries.length,
      segmentPayloadBytes,
    }
  } finally {
    try {
      closeSync(inFd)
    } catch {
      // already closed in in-place rename path
    }
  }
}

export interface InspectedWebmMetadata {
  readonly segmentSizeKnown: boolean
  readonly segmentPayloadBytes: number | null
  readonly timestampScaleNs: number
  readonly durationMs: number
  readonly seekTargets: Readonly<Record<number, number>>
  readonly cueEntries: readonly { readonly cueTimeTicks: number; readonly clusterPos: number; readonly hitsClusterMagic: boolean }[]
}

/**
 * Independent EBML inspector verifying Segment finite size, SeekHead pointers,
 * finite Info.Duration, and exact Cues -> Cluster magic byte alignment.
 */
export function inspectWebmMetadata(filePath: string): InspectedWebmMetadata {
  const fileSize = statSync(filePath).size
  const fd = openSync(filePath, 'r')
  try {
    const ebml = readHeaderAt(fd, fileSize, 0)
    if (!ebml || ebml.id !== EBML_ID_EBML || ebml.size === null) {
      throw new Error('webm_invalid_ebml_header')
    }
    const seg = readHeaderAt(fd, fileSize, ebml.dataOffset + ebml.size)
    if (!seg || seg.id !== EBML_ID_SEGMENT) {
      throw new Error('webm_missing_segment_element')
    }

    const segDataStart = seg.dataOffset
    const segLimit = seg.size !== null ? Math.min(fileSize, segDataStart + seg.size) : fileSize
    let timestampScaleNs = DEFAULT_TIMESTAMP_SCALE_NS
    let rawDurationTicks = Number.NaN
    const seekTargets: Record<number, number> = {}
    const cueEntries: { cueTimeTicks: number; clusterPos: number; hitsClusterMagic: boolean }[] = []

    let cursor = segDataStart
    while (cursor < segLimit) {
      const el = readHeaderAt(fd, fileSize, cursor)
      if (!el || el.size === null) break

      if (el.id === EBML_ID_SEEK_HEAD) {
        const buf = readSlice(fd, el.dataOffset, el.size)
        let p = 0
        while (p < buf.byteLength) {
          const sId = readElementIdFromBuffer(buf, p)
          if (!sId) break
          const sSize = readVintSizeFromBuffer(buf, p + sId.length)
          if (!sSize || sSize.unknown) break
          const sData = p + sId.length + sSize.length
          const sEnd = Math.min(buf.byteLength, sData + sSize.value)
          if (sId.value === EBML_ID_SEEK) {
            let targetId: number | null = null
            let targetPos: number | null = null
            let inner = sData
            while (inner < sEnd) {
              const cId = readElementIdFromBuffer(buf, inner)
              if (!cId) break
              const cSize = readVintSizeFromBuffer(buf, inner + cId.length)
              if (!cSize || cSize.unknown) break
              const cData = inner + cId.length + cSize.length
              const cEnd = Math.min(sEnd, cData + cSize.value)
              if (cId.value === EBML_ID_SEEK_ID) {
                targetId = readUintBE(buf, cData, cSize.value)
              } else if (cId.value === EBML_ID_SEEK_POSITION) {
                targetPos = readUintBE(buf, cData, cSize.value)
              }
              inner = cEnd
            }
            if (targetId !== null && targetPos !== null) {
              seekTargets[targetId] = targetPos
            }
          }
          p = sEnd
        }
      } else if (el.id === EBML_ID_INFO) {
        const buf = readSlice(fd, el.dataOffset, el.size)
        let p = 0
        while (p < buf.byteLength) {
          const cId = readElementIdFromBuffer(buf, p)
          if (!cId) break
          const cSize = readVintSizeFromBuffer(buf, p + cId.length)
          if (!cSize || cSize.unknown) break
          const cData = p + cId.length + cSize.length
          const cEnd = Math.min(buf.byteLength, cData + cSize.value)
          if (cId.value === EBML_ID_TIMESTAMP_SCALE) {
            timestampScaleNs = readUintBE(buf, cData, cSize.value)
          } else if (cId.value === EBML_ID_DURATION) {
            rawDurationTicks = readFloatBE(buf, cData, cSize.value)
          }
          p = cEnd
        }
      } else if (el.id === EBML_ID_CUES) {
        const buf = readSlice(fd, el.dataOffset, el.size)
        let p = 0
        while (p < buf.byteLength) {
          const cId = readElementIdFromBuffer(buf, p)
          if (!cId) break
          const cSize = readVintSizeFromBuffer(buf, p + cId.length)
          if (!cSize || cSize.unknown) break
          const cData = p + cId.length + cSize.length
          const cEnd = Math.min(buf.byteLength, cData + cSize.value)
          if (cId.value === EBML_ID_CUE_POINT) {
            let cueTimeTicks = 0
            let clusterPos = -1
            let inner = cData
            while (inner < cEnd) {
              const pId = readElementIdFromBuffer(buf, inner)
              if (!pId) break
              const pSize = readVintSizeFromBuffer(buf, inner + pId.length)
              if (!pSize || pSize.unknown) break
              const pData = inner + pId.length + pSize.length
              const pEnd = Math.min(cEnd, pData + pSize.value)
              if (pId.value === EBML_ID_CUE_TIME) {
                cueTimeTicks = readUintBE(buf, pData, pSize.value)
              } else if (pId.value === EBML_ID_CUE_TRACK_POSITIONS) {
                let tp = pData
                while (tp < pEnd) {
                  const tId = readElementIdFromBuffer(buf, tp)
                  if (!tId) break
                  const tSize = readVintSizeFromBuffer(buf, tp + tId.length)
                  if (!tSize || tSize.unknown) break
                  const tData = tp + tId.length + tSize.length
                  const tEnd = Math.min(pEnd, tData + tSize.value)
                  if (tId.value === EBML_ID_CUE_CLUSTER_POSITION) {
                    clusterPos = readUintBE(buf, tData, tSize.value)
                  }
                  tp = tEnd
                }
              }
              inner = pEnd
            }
            const targetHeader =
              clusterPos >= 0 ? readHeaderAt(fd, fileSize, segDataStart + clusterPos) : null
            cueEntries.push({
              cueTimeTicks,
              clusterPos,
              hitsClusterMagic: targetHeader?.id === EBML_ID_CLUSTER,
            })
          }
          p = cEnd
        }
      }

      cursor = el.dataOffset + el.size
    }

    const durationMs = Number.isFinite(rawDurationTicks)
      ? (rawDurationTicks * timestampScaleNs) / 1_000_000
      : Number.NaN

    return {
      segmentSizeKnown: seg.size !== null,
      segmentPayloadBytes: seg.size,
      timestampScaleNs,
      durationMs,
      seekTargets,
      cueEntries,
    }
  } finally {
    closeSync(fd)
  }
}
