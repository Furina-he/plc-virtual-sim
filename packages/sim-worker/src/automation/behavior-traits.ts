/**
 * Six standardized electromechanical `BehaviorTrait` primitives (`domain-and-contracts.md` §1 & §3.3):
 *   1. ConveyorBelt
 *   2. LinearActuator
 *   3. ProximitySensor
 *   4. FluidThermalTank
 *   5. VisualEmitter
 *   6. SafetyRuleMonitor
 *
 * Pure headless TypeScript (zero DOM / Three.js dependencies) running deterministically
 * inside the 100Hz `SimWorker` loop.
 */

export type BehaviorTraitKind =
  | 'ConveyorBelt'
  | 'LinearActuator'
  | 'ProximitySensor'
  | 'FluidThermalTank'
  | 'VisualEmitter'
  | 'SafetyRuleMonitor'

export interface ConveyorWorkpiece {
  readonly id: number
  positionM: number
  readonly lengthM: number
  readonly label?: string
  piled?: boolean
}

export interface ConveyorSpilledWorkpiece {
  readonly id: number
  readonly xOffsetNorm: number
  readonly yDropM: number
  readonly zOffsetM: number
  readonly tiltRad: number
}

export interface ConveyorBeltSnapshot {
  readonly kind: 'ConveyorBelt'
  readonly id: string
  readonly running: boolean
  readonly direction: -1 | 0 | 1
  readonly speedMps: number
  readonly beltOffsetM: number
  readonly lengthM: number
  readonly itemPositions: readonly number[]
  readonly itemCount: number
  readonly piledCount: number
  readonly spilledItems: readonly ConveyorSpilledWorkpiece[]
  readonly overflowCount: number
  readonly jammed: boolean
}

export class ConveyorBeltTrait {
  readonly kind: BehaviorTraitKind = 'ConveyorBelt'
  readonly id: string
  readonly lengthM: number
  readonly nominalSpeedMps: number
  readonly maxCapacity: number

  running = false
  direction: -1 | 0 | 1 = 1
  speedMps = 0
  beltOffsetM = 0
  jammed = false
  overflowCount = 0
  private nextItemId = 1
  readonly items: ConveyorWorkpiece[] = []
  readonly spilledItems: ConveyorSpilledWorkpiece[] = []

  constructor(options: {
    readonly id: string
    readonly lengthM: number
    readonly nominalSpeedMps: number
    readonly maxCapacity?: number
  }) {
    this.id = options.id
    this.lengthM = options.lengthM
    this.nominalSpeedMps = options.nominalSpeedMps
    this.maxCapacity = options.maxCapacity ?? 6
  }

  reset(): void {
    this.running = false
    this.direction = 1
    this.speedMps = 0
    this.beltOffsetM = 0
    this.jammed = false
    this.overflowCount = 0
    this.items.length = 0
    this.spilledItems.length = 0
    this.nextItemId = 1
  }

  private recordSpill(itemId: number): void {
    const idx = this.spilledItems.length
    const layer = Math.floor(idx / 3)
    const slot = idx % 3
    if (this.spilledItems.length < 12) {
      this.spilledItems.push({
        id: itemId,
        xOffsetNorm: 0.96 + (slot - 1) * 0.08,
        yDropM: -0.055 + layer * 0.032,
        zOffsetM: (slot - 1) * 0.052 + (layer % 2 === 0 ? 0.014 : -0.014),
        tiltRad: (((itemId * 37) % 11) - 5) * 0.08,
      })
    }
  }

  spawnItem(positionM = 0.08, lengthM = 0.22): boolean {
    // Check congestion near entry if stopped or overloaded
    const entryBlocked = this.items.some((it) => Math.abs(it.positionM - positionM) < lengthM * 0.85)
    if (entryBlocked || this.items.length >= this.maxCapacity) {
      this.overflowCount += 1
      this.recordSpill(this.nextItemId++)
      return false
    }
    this.items.push({ id: this.nextItemId++, positionM, lengthM })
    return true
  }

  step(
    dt: number,
    driveCommand: { readonly run: boolean; readonly reverse?: boolean; readonly speedScale?: number },
    downstream?: ConveyorBeltTrait | null,
  ): { readonly dischargedCount: number; readonly pileupOccurred: boolean } {
    const scale = Math.max(0, Math.min(2, driveCommand.speedScale ?? 1))
    this.running = driveCommand.run && !this.jammed && scale > 0.001
    this.direction = this.running ? (driveCommand.reverse ? -1 : 1) : 0
    this.speedMps = this.running ? this.nominalSpeedMps * scale : 0

    let dischargedCount = 0
    let pileupOccurred = false

    if (this.running) {
      const delta = this.speedMps * dt * this.direction
      this.beltOffsetM = (this.beltOffsetM + delta + this.lengthM) % this.lengthM

      // Process front-most items first so trailing boxes physically stack behind a jammed lead box
      this.items.sort((a, b) => a.positionM - b.positionM)
      for (let i = this.items.length - 1; i >= 0; i--) {
        const item = this.items[i]!
        const nextPos = item.positionM + delta
        const ahead = i + 1 < this.items.length ? this.items[i + 1] : null
        const maxAllowedPos = ahead ? ahead.positionM - item.lengthM * 0.72 : this.lengthM - 0.05

        if (nextPos >= this.lengthM - 0.05) {
          if (downstream) {
            if (!downstream.running || downstream.jammed) {
              // Upstream running into a stopped/jammed downstream belt -> physical pileup & spill!
              // Keep leading crates piled at the transfer lip and spill overflow crates onto the side catch zone
              // instead of silently deleting workpieces.
              const piledAtExit = this.items.filter((it) => it.piled).length
              if (!item.piled && piledAtExit < 2) {
                item.positionM = Math.max(0.05, this.lengthM - 0.05 - piledAtExit * item.lengthM * 0.65)
                item.piled = true
                this.overflowCount += 1
                pileupOccurred = true
              } else if (!item.piled) {
                this.overflowCount += 1
                pileupOccurred = true
                this.recordSpill(item.id)
                this.items.splice(i, 1)
              } else if (this.items.length >= 2 && piledAtExit >= 2 && i === this.items.length - 1) {
                this.overflowCount += 1
                pileupOccurred = true
                this.recordSpill(item.id)
                this.items.splice(i, 1)
              }
            } else {
              const accepted = downstream.spawnItem(0.06, item.lengthM)
              this.items.splice(i, 1)
              if (!accepted) {
                this.overflowCount += 1
                pileupOccurred = true
                this.recordSpill(item.id)
              }
            }
          } else {
            this.items.splice(i, 1)
            dischargedCount += 1
          }
        } else if (nextPos < 0) {
          item.positionM = 0
        } else if (ahead && nextPos > maxAllowedPos) {
          item.positionM = Math.max(0, maxAllowedPos)
          if (ahead.piled) {
            item.piled = true
            pileupOccurred = true
          }
        } else {
          item.positionM = nextPos
          item.piled = false
        }
      }
    }

    return { dischargedCount, pileupOccurred }
  }

  hasItemInWindow(minM: number, maxM: number): boolean {
    return this.items.some((it) => it.positionM >= minM && it.positionM <= maxM)
  }

  snapshot(): ConveyorBeltSnapshot {
    const piledCount = this.items.filter((it) => it.piled).length
    return {
      kind: 'ConveyorBelt',
      id: this.id,
      running: this.running,
      direction: this.direction,
      speedMps: this.speedMps,
      beltOffsetM: this.beltOffsetM,
      lengthM: this.lengthM,
      itemPositions: this.items.map((it) => Number(it.positionM.toFixed(3))),
      itemCount: this.items.length,
      piledCount,
      spilledItems: [...this.spilledItems],
      overflowCount: this.overflowCount,
      jammed: this.jammed,
    }
  }
}

export interface LinearActuatorSnapshot {
  readonly kind: 'LinearActuator'
  readonly id: string
  readonly positionM: number
  readonly normalized01: number
  readonly minM: number
  readonly maxM: number
  readonly atMinLimit: boolean
  readonly atMaxLimit: boolean
  readonly overTravelFault: boolean
}

export class LinearActuatorTrait {
  readonly kind: BehaviorTraitKind = 'LinearActuator'
  readonly id: string
  readonly minM: number
  readonly maxM: number
  readonly speedMps: number

  positionM: number
  overTravelFault = false

  constructor(options: {
    readonly id: string
    readonly minM?: number
    readonly maxM: number
    readonly speedMps: number
    readonly initialPositionM?: number
  }) {
    this.id = options.id
    this.minM = options.minM ?? 0
    this.maxM = options.maxM
    this.speedMps = options.speedMps
    this.positionM = options.initialPositionM ?? this.minM
  }

  reset(initialPositionM = this.minM): void {
    this.positionM = initialPositionM
    this.overTravelFault = false
  }

  step(dt: number, cmd: { readonly extend: boolean; readonly retract: boolean }): void {
    this.overTravelFault = false
    if (cmd.extend && cmd.retract) {
      return
    }
    if (cmd.extend) {
      if (this.positionM >= this.maxM - 1e-4) {
        this.overTravelFault = true
      }
      this.positionM = Math.min(this.maxM, this.positionM + this.speedMps * dt)
    } else if (cmd.retract) {
      if (this.positionM <= this.minM + 1e-4) {
        this.overTravelFault = true
      }
      this.positionM = Math.max(this.minM, this.positionM - this.speedMps * dt)
    }
  }

  get atMinLimit(): boolean {
    return this.positionM <= this.minM + 0.005
  }

  get atMaxLimit(): boolean {
    return this.positionM >= this.maxM - 0.005
  }

  snapshot(): LinearActuatorSnapshot {
    const span = Math.max(1e-6, this.maxM - this.minM)
    return {
      kind: 'LinearActuator',
      id: this.id,
      positionM: Number(this.positionM.toFixed(4)),
      normalized01: Math.max(0, Math.min(1, (this.positionM - this.minM) / span)),
      minM: this.minM,
      maxM: this.maxM,
      atMinLimit: this.atMinLimit,
      atMaxLimit: this.atMaxLimit,
      overTravelFault: this.overTravelFault,
    }
  }
}

export interface ProximitySensorSnapshot {
  readonly kind: 'ProximitySensor'
  readonly id: string
  readonly triggered: boolean
}

export class ProximitySensorTrait {
  readonly kind: BehaviorTraitKind = 'ProximitySensor'
  readonly id: string
  private readonly debounceSeconds: number
  private stableElapsed = 0
  private rawState = false
  triggered = false

  constructor(options: { readonly id: string; readonly debounceSeconds?: number }) {
    this.id = options.id
    this.debounceSeconds = options.debounceSeconds ?? 0
  }

  reset(initial = false): void {
    this.stableElapsed = 0
    this.rawState = initial
    this.triggered = initial
  }

  sample(detected: boolean, dt: number): boolean {
    if (this.debounceSeconds <= 0) {
      this.rawState = detected
      this.triggered = detected
      return this.triggered
    }
    if (detected === this.rawState) {
      this.stableElapsed += dt
      if (this.stableElapsed >= this.debounceSeconds) {
        this.triggered = detected
      }
    } else {
      this.rawState = detected
      this.stableElapsed = 0
    }
    return this.triggered
  }

  snapshot(): ProximitySensorSnapshot {
    return {
      kind: 'ProximitySensor',
      id: this.id,
      triggered: this.triggered,
    }
  }
}

export interface FluidThermalTankSnapshot {
  readonly kind: 'FluidThermalTank'
  readonly id: string
  readonly level01: number
  readonly volumeLiters: number
  readonly capacityLiters: number
  readonly temperatureC: number
  readonly overflowing: boolean
  readonly dryEmpty: boolean
}

export class FluidThermalTankTrait {
  readonly kind: BehaviorTraitKind = 'FluidThermalTank'
  readonly id: string
  readonly capacityLiters: number
  readonly ambientTempC: number
  readonly thermalTimeConstantS: number

  volumeLiters: number
  temperatureC: number
  overflowing = false

  constructor(options: {
    readonly id: string
    readonly capacityLiters: number
    readonly initialLevel01?: number
    readonly ambientTempC?: number
    readonly thermalTimeConstantS?: number
  }) {
    this.id = options.id
    this.capacityLiters = options.capacityLiters
    this.ambientTempC = options.ambientTempC ?? 25
    this.thermalTimeConstantS = options.thermalTimeConstantS ?? 12
    this.volumeLiters = Math.max(0, Math.min(1, options.initialLevel01 ?? 0)) * options.capacityLiters
    this.temperatureC = this.ambientTempC
  }

  reset(initialLevel01 = 0): void {
    this.volumeLiters = Math.max(0, Math.min(1, initialLevel01)) * this.capacityLiters
    this.temperatureC = this.ambientTempC
    this.overflowing = false
  }

  get level01(): number {
    return Math.max(0, Math.min(1, this.volumeLiters / this.capacityLiters))
  }

  step(
    dt: number,
    flows: {
      readonly inflowLps?: number
      readonly outflowLps?: number
      readonly heaterPowerKw?: number
      readonly coolingRateCps?: number
    },
  ): void {
    const netFlow = (flows.inflowLps ?? 0) - (flows.outflowLps ?? 0)
    const nextVol = this.volumeLiters + netFlow * dt
    this.overflowing = nextVol > this.capacityLiters * 1.001
    this.volumeLiters = Math.max(0, Math.min(this.capacityLiters, nextVol))

    // First-order thermal dynamics
    const heatDelta = (flows.heaterPowerKw ?? 0) * 1.4
    const coolDelta = flows.coolingRateCps ?? 0
    const ambientLoss = (this.temperatureC - this.ambientTempC) / Math.max(1, this.thermalTimeConstantS)
    this.temperatureC = Math.max(
      0,
      Math.min(200, this.temperatureC + (heatDelta - coolDelta - ambientLoss) * dt),
    )
  }

  snapshot(): FluidThermalTankSnapshot {
    return {
      kind: 'FluidThermalTank',
      id: this.id,
      level01: Number(this.level01.toFixed(4)),
      volumeLiters: Number(this.volumeLiters.toFixed(2)),
      capacityLiters: this.capacityLiters,
      temperatureC: Number(this.temperatureC.toFixed(2)),
      overflowing: this.overflowing,
      dryEmpty: this.level01 <= 0.02,
    }
  }
}

export interface VisualEmitterSnapshot {
  readonly kind: 'VisualEmitter'
  readonly id: string
  readonly channels: Readonly<Record<string, boolean>>
  readonly decodedDigit?: number | null
}

const SEVEN_SEG_TABLE: readonly [number, number][] = [
  [0b0111111, 0], // a b c d e f
  [0b0000110, 1], // b c
  [0b1011011, 2], // a b d e g
  [0b1001111, 3], // a b c d g
  [0b1100110, 4], // b c f g
  [0b1101101, 5], // a c d f g
  [0b1111101, 6], // a c d e f g
  [0b0000111, 7], // a b c
  [0b1111111, 8], // a..g
  [0b1101111, 9], // a b c d f g
]

export class VisualEmitterTrait {
  readonly kind: BehaviorTraitKind = 'VisualEmitter'
  readonly id: string
  readonly channels: Record<string, boolean> = {}

  constructor(options: { readonly id: string; readonly channelIds: readonly string[] }) {
    this.id = options.id
    for (const ch of options.channelIds) {
      this.channels[ch] = false
    }
  }

  reset(): void {
    for (const key of Object.keys(this.channels)) {
      this.channels[key] = false
    }
  }

  setChannel(channelId: string, lit: boolean): void {
    this.channels[channelId] = lit
  }

  decodeSevenSegmentDigit(): number | null {
    const bitmask =
      (this.channels.a ? 1 << 0 : 0) |
      (this.channels.b ? 1 << 1 : 0) |
      (this.channels.c ? 1 << 2 : 0) |
      (this.channels.d ? 1 << 3 : 0) |
      (this.channels.e ? 1 << 4 : 0) |
      (this.channels.f ? 1 << 5 : 0) |
      (this.channels.g ? 1 << 6 : 0)
    for (const [pattern, digit] of SEVEN_SEG_TABLE) {
      if (pattern === bitmask) return digit
    }
    return null
  }

  snapshot(includeSevenSegDecode = false): VisualEmitterSnapshot {
    return {
      kind: 'VisualEmitter',
      id: this.id,
      channels: { ...this.channels },
      decodedDigit: includeSevenSegDecode ? this.decodeSevenSegmentDigit() : undefined,
    }
  }
}

export interface SafetyAlarmEntry {
  readonly ruleId: string
  readonly severity: 'warn' | 'error'
  readonly message: string
  readonly tick: number
  readonly active: boolean
}

export interface SafetyRuleMonitorSnapshot {
  readonly kind: 'SafetyRuleMonitor'
  readonly id: string
  readonly activeAlarms: readonly SafetyAlarmEntry[]
  readonly totalTriggeredCount: number
}

export class SafetyRuleMonitorTrait {
  readonly kind: BehaviorTraitKind = 'SafetyRuleMonitor'
  readonly id: string
  private readonly activeByRule = new Map<string, SafetyAlarmEntry>()
  private totalCount = 0

  constructor(id: string) {
    this.id = id
  }

  reset(): void {
    this.activeByRule.clear()
    this.totalCount = 0
  }

  evaluate(
    ruleId: string,
    violated: boolean,
    params: { readonly severity: 'warn' | 'error'; readonly message: string; readonly tick: number },
  ): void {
    if (violated) {
      if (!this.activeByRule.has(ruleId)) {
        this.totalCount += 1
        this.activeByRule.set(ruleId, {
          ruleId,
          severity: params.severity,
          message: params.message,
          tick: params.tick,
          active: true,
        })
      }
    } else {
      this.activeByRule.delete(ruleId)
    }
  }

  get hasActiveAlarms(): boolean {
    return this.activeByRule.size > 0
  }

  snapshot(): SafetyRuleMonitorSnapshot {
    return {
      kind: 'SafetyRuleMonitor',
      id: this.id,
      activeAlarms: Array.from(this.activeByRule.values()),
      totalTriggeredCount: this.totalCount,
    }
  }
}
