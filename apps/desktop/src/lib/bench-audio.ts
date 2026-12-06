/**
 * Pure offline procedural Web Audio industrial sound effects (ADR-009 / R9c).
 * Zero network requests, zero external audio assets, graceful no-op in headless/jsdom.
 */

const AUDIO_MUTED_STORAGE_KEY = 'plc-sim-audio-muted-v1'

class BenchAudioController {
  private ctx: AudioContext | null = null
  private muted = false
  private beepOsc: OscillatorNode | null = null
  private beepGain: GainNode | null = null
  private beepActive = false

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        this.muted = window.localStorage.getItem(AUDIO_MUTED_STORAGE_KEY) === '1'
      } catch {
        this.muted = false
      }
    }
  }

  isMuted(): boolean {
    return this.muted
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(AUDIO_MUTED_STORAGE_KEY, muted ? '1' : '0')
      } catch {
        // Ignore sandbox storage errors
      }
    }
    if (muted) {
      this.stopContinuityBeepInternal()
    } else if (this.beepActive) {
      this.startContinuityBeepInternal()
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    try {
      if (!this.ctx) {
        this.ctx = new AudioCtx()
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {})
      }
      return this.ctx
    } catch {
      return null
    }
  }

  /** Crisp rotary detent click for DMM range dial & selector switches. */
  playDialClick(): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(1650, now)
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.022)
    gain.gain.setValueAtTime(0.11, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.024)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.026)
  }

  /** Short metallic torque-ratchet click when tightening a terminal screw. */
  playScrewTighten(): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.032
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'square'
      osc.frequency.setValueAtTime(i === 0 ? 1150 : 1520, t)
      osc.frequency.exponentialRampToValueAtTime(640, t + 0.024)
      gain.gain.setValueAtTime(0.06, t)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.026)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 0.028)
    }
  }

  /** Sharp diagonal-cutter snip transient when removing or stripping a wire. */
  playWireCut(): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * 0.035))
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.pow(1 - i / bufferSize, 2.2)
      data[i] = (Math.random() * 2 - 1) * env
    }
    const noise = ctx.createBufferSource()
    noise.buffer = buffer
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(2400, now)
    filter.Q.setValueAtTime(1.8, now)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.16, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035)
    noise.connect(filter)
    filter.connect(gain)
    gain.connect(ctx.destination)
    noise.start(now)
  }

  /** Solid tactile pushbutton / breaker rocker mechanical click. */
  playSwitchClick(heavy = false): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(heavy ? 320 : 620, now)
    osc.frequency.exponentialRampToValueAtTime(heavy ? 95 : 190, now + 0.036)
    gain.gain.setValueAtTime(heavy ? 0.16 : 0.09, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.042)
  }

  /** Brief electrical arc crackle when blowing the DMM fuse under live resistance test. */
  playFuseBlownSpark(): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const duration = 0.22
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * duration))
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < bufferSize; i++) {
      const decay = Math.pow(1 - i / bufferSize, 1.5)
      const pop = i < bufferSize * 0.15 ? 1.4 : 0.7
      data[i] = (Math.random() * 2 - 1) * decay * pop
    }
    const src = ctx.createBufferSource()
    src.buffer = buffer
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.setValueAtTime(900, now)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.22, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration)
    src.connect(hp)
    hp.connect(gain)
    gain.connect(ctx.destination)
    src.start(now)
  }

  /** Continuous 2.4 kHz multimeter continuity buzzer (auto-silenced on mute or release). */
  setContinuityBeep(active: boolean): void {
    this.beepActive = active
    if (!active || this.muted) {
      this.stopContinuityBeepInternal()
      return
    }
    this.startContinuityBeepInternal()
  }

  private startContinuityBeepInternal(): void {
    if (this.beepOsc) return
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(2420, now)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.065, now + 0.015)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    this.beepOsc = osc
    this.beepGain = gain
  }

  private stopContinuityBeepInternal(): void {
    if (!this.beepOsc || !this.beepGain) return
    const osc = this.beepOsc
    const gain = this.beepGain
    this.beepOsc = null
    this.beepGain = null
    try {
      const ctx = this.ctx
      if (ctx) {
        const now = ctx.currentTime
        gain.gain.cancelScheduledValues(now)
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now)
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02)
        osc.stop(now + 0.025)
      } else {
        osc.stop()
      }
    } catch {
      // Ignore already-stopped oscillator
    }
  }
}

export const benchAudio = new BenchAudioController()
