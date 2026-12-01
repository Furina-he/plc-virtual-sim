import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  CURRENT_PLCPROJ_SCHEMA_VERSION,
  migratePlcProject,
  PlcProjectSchema,
  type PlcProject,
  type WiringMode,
} from '@plc-sim/core'

/**
 * Atomic `.plcproj` persistence backed by `@plc-sim/core` Zod schema validation
 * and forward migration chain (`schemaVersion`).
 */

export function createStarterPlcProject(
  sceneId: string,
  name: string,
  wiringMode: WiringMode = 'SOFT_IO_MAPPING',
): PlcProject {
  return PlcProjectSchema.parse({
    schemaVersion: CURRENT_PLCPROJ_SCHEMA_VERSION,
    projectId: randomUUID(),
    name,
    sceneId,
    wiringMode,
    driver: 'BUILTIN_IEC',
    components: [],
    wires: [],
    ioMappings: [],
    faults: [],
  })
}

export function savePlcProjectFile(filePath: string, project: PlcProject): PlcProject {
  const validated = PlcProjectSchema.parse(project)
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true })

  const tmpPath = `${filePath}.${randomUUID()}.tmp`
  const payload = `${JSON.stringify(validated, null, 2)}\n`
  try {
    writeFileSync(tmpPath, payload, 'utf-8')
    renameSync(tmpPath, filePath)
    return validated
  } catch (err) {
    try {
      unlinkSync(tmpPath)
    } catch {
      // ignore cleanup error
    }
    throw err
  }
}

export function loadPlcProjectFile(filePath: string): PlcProject {
  const rawText = readFileSync(filePath, 'utf-8')
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    throw new Error('plcproj_invalid_json')
  }
  return migratePlcProject(parsed)
}
