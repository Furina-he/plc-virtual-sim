# Third-Party Notices

This repository (`plc-virtual-sim`) integrates or depends on permissive open-source software only (`MIT`, `Apache-2.0`, `BSD`, `ISC`). No `GPL`/`AGPL` code or proprietary commercial PLC DLLs are bundled.

---

## Open-Industry-Project

- **Upstream Repository:** https://github.com/Open-Industry-Project/Open-Industry-Project
- **Pinned Commit:** `69f40e81fa2327f6e209cb395a0c84cacce7e199`
- **Migrated Scope:**
  - `packages/core/src/oip/` — headless math, determinism guard, PRNG, hashing, watch table, motion axis, and IEC direct-address primitives
  - `packages/plc-runtime/src/oip/` — IEC 61131-3 Structured Text & Ladder compiler, type checker, interpreter, WASM/typed scan engine, and `SoftPlc`
- **License:** MIT License

```text
The MIT License (MIT)

Copyright (c) 2024-present, Automation Standard LLC and Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

---

## .NET Sidecar Industrial Protocol Libraries

- **S7netplus** (`https://github.com/S7NetPlus/s7netplus`) — MIT License
- **IoTClient** (`https://github.com/zhaopeiym/IoTClient`) — MIT License

---

## Self-Hosted Technical Typography Assets

Bundled offline in `apps/desktop/src/assets/fonts/` for air-gapped Windows training labs:

- **Arimo** (via `@fontsource/arimo@4.5.11`, Croscore grotesque) — Apache-2.0 License (packaging MIT)
- **Hack** (`https://github.com/source-foundry/Hack`) — MIT License (with Bitstream Vera permissive notice)

---

## Offline 3D Environment Lighting & Industrial CAD Assets (38/38 Device Pedia & 20 Automation Scenes)

All production 3D assets under `assets/` are converted strictly from permissive open-licensed assets (`MIT`, `CC0-1.0`, `CC-BY-3.0`) or manufacturer publicly downloadable free 3D STEP CAD libraries. Every upstream source URL, archive entry path, license, and SHA-256 checksum is registered in `assets-pipeline/sources-manifest.json` and can be reproduced end-to-end via `pnpm --filter @plc-sim/assets-pipeline reproduce` (exact output hashes and triangle counts are recorded in `assets-pipeline/asset-manifest.json`). Modifications applied by `assets-pipeline/scripts/process-assets.ts`: STEP tessellation (via out-of-tree build cache), world-transform baking, unit/axis normalization, triangle decimation (`meshoptimizer`), `KHR_mesh_quantization`, `EXT_meshopt_compression`, texture VRAM optimization, and semantic anchor attachment (`TERM__*`, `MOUNT__DIN35`, `PIVOT__*`, `PART__L*`, `EMIT__*`).

### Poly Haven — Offline PMREM Studio HDRI (`CC0-1.0`)

- **Asset:** `assets/env/studio_small_09_1k.hdr`
- **Upstream Source:** `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/studio_small_09_1k.hdr` (`https://polyhaven.com/a/studio_small_09`)
- **Author:** Sergej Majboroda / Poly Haven
- **License:** CC0 1.0 Universal (Public Domain Dedication)

### FreeCAD Parts Library (`CC-BY-3.0`)

- **Upstream Repository:** `https://github.com/FreeCAD/FreeCAD-library` (pinned commit `abe9eaf5243196137c68b25dda740b30dae6a423`)
- **License:** Creative Commons Attribution 3.0 Unported (`CC-BY-3.0`, https://creativecommons.org/licenses/by/3.0/)
- **Converted Assets:**
  - `assets/cabinet/rectifier-vc.glb` — derived from `Electrical Parts/Power Supplies/Switching power supply/Switching power supply.step`
  - `assets/cabinet/resistor-r.glb` — derived from `Electronics Parts/Resistors/Resistencia generica.step`
  - `assets/cabinet/sensor-encoder.glb`, `assets/pedia/sensor-encoder.pedia.glb` — derived from `Electronics Parts/Rotatory encoders/rotatory-encoder.step`
  - `assets/cabinet/motor-stepper-drive.glb`, `assets/pedia/motor-stepper-drive.pedia.glb` — derived from `Electrical Parts/Motors/Stepper/NEMA/NEMA_23_with_connector.step`
  - `assets/scenes/seven-seg-display.glb` — derived from `Electronics Parts/Displays/Display 7 segmentos/Archivos/Display 7 segmentos.step`
- **Attribution Notice:** Derived from `FreeCAD-library` community contributions under `CC-BY-3.0`; no endorsement by the FreeCAD project or contributors is implied.

### kit-cidade-lowpoly (`CC0-1.0`)

- **Upstream Repository:** `https://github.com/kayquer/kit-cidade-lowpoly` (pinned commit `d9de7e25d476d8b8572971840b129c28a68e9cf7`)
- **License:** CC0 1.0 Universal (Public Domain Dedication)
- **Converted Scene Assets:**
  - `assets/scenes/traffic-light.glb` (`models/mobiliario/semaforo.glb`)
  - `assets/scenes/traffic-intersection.glb` (`models/ruas/asfalto_cruzamento.glb`)
  - `assets/scenes/traffic-car.glb` (`models/veiculos/carro.glb`)
  - `assets/scenes/traffic-taxi.glb` (`models/veiculos/taxi.glb`)
  - `assets/scenes/water-tower.glb` (`models/agua/caixa_dagua.glb`)
  - `assets/scenes/water-reservoir.glb` (`models/agua/reservatorio.glb`)
  - `assets/scenes/water-pump.glb` (`models/agua/bomba_agua.glb`)

### Kenney — Factory Kit 3.0 (`CC0-1.0`)

- **Author:** Kenney (`https://www.kenney.nl`)
- **Pinned Mirror:** `https://github.com/levinzonr/godot-asset-placer` (MIT repo, pinned commit `854c0b8b2ad7cbf1673e25f4d49d100530ff907c`, `demo/assets/kenney_factory_kit/License.txt` verifies `CC0-1.0`)
- **License:** CC0 1.0 Universal (Public Domain Dedication)
- **Converted Scene Assets:**
  - `assets/scenes/conveyor-belt.glb` (`conveyor-long-stripe-sides.glb`)
  - `assets/scenes/workpiece-crate.glb` (`box-large.glb`)
  - `assets/scenes/pneumatic-pusher.glb` (`piston-round.glb`)
  - `assets/scenes/optical-scanner.glb` (`scanner-high.glb`)
  - `assets/scenes/feed-hopper.glb` (`hopper-high-round.glb`)
  - `assets/scenes/buzzer-podium.glb` (`button-floor-round.glb`)
  - `assets/scenes/shaft-structure.glb` (`structure-tall.glb`)

### Open-Industry-Project 3D Equipment (`MIT`)

- **Upstream Repository:** `https://github.com/Open-Industry-Project/Open-Industry-Project` (pinned commit `69f40e81fa2327f6e209cb395a0c84cacce7e199`)
- **License:** MIT License
- **Converted Scene Assets:**
  - `assets/scenes/gantry-frame.glb` (`public/models/Gantry.glb`)

### Innerscene 3D Parts Library (`CC0-1.0`)

- **Upstream Portal:** `https://www.innerscene.com/tools/library/3d-parts`
- **License:** CC0 1.0 Universal (Public Domain Dedication)
- **Converted Device & Scene Assets:**
  - `assets/cabinet/meter-dmm.glb`, `assets/pedia/meter-dmm.pedia.glb` (`meter-hand-multimeter-adf942f0`)
  - `assets/cabinet/meter-clamp.glb`, `assets/pedia/meter-clamp.pedia.glb` (`clamp-meter-54655161`)
  - `assets/cabinet/meter-tachometer.glb`, `assets/pedia/meter-tachometer.pedia.glb` (`scan-grip-barcode-scanner-fc41ed60`)
  - `assets/cabinet/motor-brake.glb`, `assets/pedia/motor-brake.pedia.glb` (`helical-gearmotor-97d45939`)
  - `assets/cabinet/motor-dc-gear.glb`, `assets/pedia/motor-dc-gear.pedia.glb` (`planetary-gearmotor-0fd52f8b`)
  - `assets/cabinet/cylinder-double.glb`, `assets/pedia/cylinder-double.pedia.glb` (`iso-15552-pneumatic-cylinder-32-mm-bore-x-100-mm-stroke-3fe539f9`)
  - `assets/scenes/robot-arm-6axis.glb` (`6-axis-robot-small-7-kg-700-mm-reach-working-pose-edded341`)
  - `assets/scenes/mixing-tank.glb` (`stainless-mixing-tank-with-top-agitator-500-l-ee13bdb0`)
  - `assets/scenes/reactor-vessel.glb` (`stirred-jacketed-reactor-tank-with-agitator-drive-fb2751b8`)
  - `assets/scenes/elevator-cabin.glb` (`elevator-cabin-open-doors-771cde9a`)
  - `assets/scenes/surface-grinder.glb` (`knee-type-vertical-milling-machine-d06e22f9`)
  - `assets/scenes/stage-spotlight.glb` (`par-64-can-on-hook-clamp-75e29e28`)
  - `assets/scenes/stage-moving-head.glb` (`moving-head-wash-with-led-cells-fb34dee4`)
  - `assets/scenes/transfer-cart.glb` (`roll-platform-platform-cart-8c87f71c`)
  - `assets/scenes/cardboard-carton.glb` (`cardboard-box-open-c4bba03d`)

### Manufacturer Public Free 3D Product CAD Models

The following production `.glb` models are converted from official manufacturer publicly downloadable product STEP CAD files for educational simulation purposes (trademarks belong to their respective owners; no endorsement is implied):

1. **ETI Elektroelement d.o.o.** (`https://www.etigroup.eu`, `https://storage-api-pim.etigroup.eu/product_db/idents/...`)
   - `assets/cabinet/mcb-3p.glb`, `assets/pedia/mcb-3p.pedia.glb` — ETIMAT 6 3p MCB (`002145510_3DFile.stp`)
   - `assets/cabinet/fuse-rt18.glb`, `assets/pedia/fuse-rt18.pedia.glb` — EFH 10 3p DIN Fuse Disconnector (`002540203_3DFile.stp`)
   - `assets/cabinet/fuse-rt18-1p.glb` — EFH 10 1p DIN Fuse Disconnector (`002540201_3DFile.stp`)
   - `assets/cabinet/contactor-ac.glb`, `assets/pedia/contactor-ac.pedia.glb` — ETICON CEC AC Motor Contactor (`004641051_3DFile.stp`)
   - `assets/cabinet/thermal-relay-fr.glb`, `assets/pedia/thermal-relay-fr.pedia.glb` — ETICON RE17D Thermal Overload Relay (`004641400_3DFile.stp`)
   - `assets/cabinet/timer-kt.glb`, `assets/pedia/timer-kt.pedia.glb` — CRM-2H UNI Time Relay (`002470003_3DFile.stp`)
   - `assets/cabinet/relay-ka.glb`, `assets/pedia/relay-ka.pedia.glb` — ETIREL RERM3 Industrial Relay (`002473062_3DFile.stp`)
   - `assets/cabinet/push-button-sb.glb`, `assets/pedia/push-button-sb.pedia.glb` — ETISIG NSE-PB2I 22mm Push Button (`004774073_3DFile.stp`)
   - `assets/cabinet/psu-24v.glb`, `assets/pedia/psu-24v.pedia.glb` — PS-24-12 DIN35 24VDC Power Supply (`002470132_3DFile.stp`)
   - `assets/cabinet/meter-power-3p.glb`, `assets/pedia/meter-power-3p.pedia.glb` — 3MEM65-BMB-MID 3-Phase Smart Power Meter (`004657216_3DFile.stp`)
   - `assets/cabinet/transformer-tc.glb`, `assets/pedia/transformer-tc.pedia.glb` — EVESYS ZT 8/12 DIN Transformer (`002411006_3DFile.stp`)
   - `assets/cabinet/source-pwr.glb` — ETIBOX EDB-411 4-Pole Power Distribution Block (`001102304_3DFile.stp`)
2. **Electro Adda S.p.A.** (`https://configuratorv3.electroadda.com/c/dir_C.php`)
   - `assets/cabinet/motor-3ph.glb`, `assets/pedia/motor-3ph.pedia.glb` — CA100L B3 IC411 Three-Phase Squirrel-Cage Induction Motor (`CA100L-B3-IC411-2-4-6-8-TB TOP.STEP`)
3. **Lenze SE** (`https://download.lenze.com/AKB/German/201700151/smv_cad_3d_step_G1-J1.zip`)
   - `assets/cabinet/vfd-general.glb`, `assets/pedia/vfd-general.pedia.glb` — SMVector (SMV) Series Frequency Inverter Drive, Frame G1 (`smv_cad_3d_step_G1.zip -> g1.step`)
4. **Sprecher + Schuh / Auer Signaling (Rockwell Automation)** (`https://api.sprecherschuh.com/library/autocad/`)
   - `assets/cabinet/indicator-lamp.glb` — D7-P 22mm Pilot Indicator Lamp (`D7_-P_3d.stp`)
   - `assets/cabinet/selector-switch-sa.glb`, `assets/pedia/selector-switch-sa.pedia.glb` — D7-S 22mm Selector Switch (`D7_-S_3d.stp`)
   - `assets/cabinet/terminal-block-xt.glb`, `assets/pedia/terminal-block-xt.pedia.glb` — V7-W4 DIN35 Screw-Clamp Terminal Block (`V7-W4_3d.STP`)
   - `assets/cabinet/alarm-seg7-beacon.glb`, `assets/pedia/alarm-seg7-beacon.pedia.glb` — Auer ZMR-4ZDC-ZDE Multi-Tier LED Signal Tower with Piezo Buzzer (`ZMR-4ZDC-ZDE_3d.stp`)
5. **Rockwell Automation / Allen-Bradley (via NHP Public PIM)** (`https://www.nhpnz.co.nz/public/assets/pim/Original/10050/`)
   - `assets/cabinet/limit-switch-sq.glb`, `assets/pedia/limit-switch-sq.pedia.glb` — 802T-AP Heavy-Duty Roller-Lever Limit Switch (`802T-AP.STEP`)
   - `assets/cabinet/sensor-photo-diffuse.glb`, `assets/pedia/sensor-photo-diffuse.pedia.glb` — 42CM Diffuse Photoelectric Sensor (`42cm_qd.stp`)
   - `assets/cabinet/sensor-photo-retro.glb`, `assets/pedia/sensor-photo-retro.pedia.glb` — 42EF Polarized Retroreflective Photoelectric Sensor (`42ef_ac.stp`)
   - `assets/cabinet/sensor-pressure.glb`, `assets/pedia/sensor-pressure.pedia.glb` — 836P Solid-State Industrial Pressure Transmitter (`836P-D with 1-4 NPT Female.stp`)
6. **Micro-Epsilon Messtechnik GmbH** (`https://www.micro-epsilon.com/service/download/cad-files/`)
   - `assets/cabinet/sensor-inductive.glb`, `assets/pedia/sensor-inductive.pedia.glb` — mainSENSOR MDS-45-M12-CA (`MDS-45-M12-CA.stp`)
   - `assets/cabinet/sensor-capacitive.glb`, `assets/pedia/sensor-capacitive.pedia.glb` — mainSENSOR MDS-45-M18-SA (`MDS-45-M18-SA.stp`)
   - `assets/cabinet/sensor-photo-thru.glb`, `assets/pedia/sensor-photo-thru.pedia.glb` — optoCONTROL 2700 Thru-Beam Sensor Pair (`optoCONTROL-2700.STEP`)
   - `assets/cabinet/sensor-reed-magnetic.glb`, `assets/pedia/sensor-reed-magnetic.pedia.glb` — mainSENSOR MDS-40-MK Magnetic Position Switch (`MDS_40_MK_SA8_I.stp`)
   - `assets/cabinet/sensor-level.glb`, `assets/pedia/sensor-level.pedia.glb` — induSENSOR EDS-100 Stainless Immersion Probe (`EDS-100-F-SRB_mit_Rohr.stp`)
   - `assets/cabinet/sensor-pt100.glb`, `assets/pedia/sensor-pt100.pedia.glb` — thermoMETER CT Temperature Sensor Probe (`CT-sensor.STEP`)
7. **Siemens AG (Public Product 3D CAD)**
   - `assets/cabinet/plc-s7-1214c.glb`, `assets/pedia/plc-s7-1214c.pedia.glb` — SIMATIC S7-1200 CPU 1214C (`6ES7214-1BH50-0XB0-3d-model.stp`)
8. **Mitsubishi Electric Corporation (FA Official CAD Library)** (`https://dl.mitsubishielectric.com/dl/fa/cad/`)
   - `assets/cabinet/plc-fx3u.glb`, `assets/pedia/plc-fx3u.pedia.glb` — MELSEC iQ-F FX5U-32M Compact PLC (`fx5u-32m_a_stp.zip -> fx5u-32m_a.stp`)
   - `assets/cabinet/hmi-7inch.glb`, `assets/pedia/hmi-7inch.pedia.glb` — GOT2000 GT2107-W 7-inch HMI (`gt2107w_a_stp.zip -> gt2107w_a.stp`)
9. **STC Valve (Sizto Tech Corporation)** (`https://www.stcvalve.com/Drawings/`)
   - `assets/cabinet/valve-5-2.glb`, `assets/pedia/valve-5-2.pedia.glb` — J4V210-08 5/2-Way Pneumatic Solenoid Valve (`J4V210-08-D.STEP`)
   - `assets/cabinet/valve-water.glb`, `assets/pedia/valve-water.pedia.glb` — 2P160-1/2 Direct-Acting Solenoid Water Valve (`2P160-1-2.STEP`)
