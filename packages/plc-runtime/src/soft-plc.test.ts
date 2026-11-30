import { describe, expect, it } from 'vitest'
import { SoftPlc } from './index'

describe('Migrated OIP IEC 61131-3 SoftPlc runtime', () => {
  it('compiles and scans a motor latch + TON start-delay ST program accurately', () => {
    const stProgram = `
PROGRAM Main
VAR_INPUT
  SB_Start : BOOL;
  SB_Stop  : BOOL;
END_VAR
VAR_OUTPUT
  KM_Run   : BOOL;
  KM_Delta : BOOL;
END_VAR
VAR
  T_StarDelta : TON;
END_VAR

KM_Run := (SB_Start OR KM_Run) AND NOT SB_Stop;
T_StarDelta(IN := KM_Run, PT := T#50ms);
KM_Delta := T_StarDelta.Q;
END_PROGRAM
`
    const plc = new SoftPlc(stProgram)

    // Initial idle
    let out = plc.step({ SB_Start: false, SB_Stop: false }, 0.01)
    expect(out.v.KM_Run).toBe(false)
    expect(out.v.KM_Delta).toBe(false)

    // Press start button -> KM_Run latches; TON starts counting
    out = plc.step({ SB_Start: true, SB_Stop: false }, 0.01)
    expect(out.v.KM_Run).toBe(true)
    expect(out.v.KM_Delta).toBe(false)

    // Release start button -> stays latched; advance 50ms in 10ms scans
    for (let i = 0; i < 5; i++) {
      out = plc.step({ SB_Start: false, SB_Stop: false }, 0.01)
    }
    expect(out.v.KM_Run).toBe(true)
    expect(out.v.KM_Delta).toBe(true)

    // Press stop -> drops both outputs immediately
    out = plc.step({ SB_Start: false, SB_Stop: true }, 0.01)
    expect(out.v.KM_Run).toBe(false)
    expect(out.v.KM_Delta).toBe(false)
  })
})
