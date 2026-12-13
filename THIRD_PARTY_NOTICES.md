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

Bundled offline in `apps/desktop` (via `@fontsource-variable/*` and `apps/desktop/src/assets/fonts/`) for air-gapped Windows training labs:

- **Noto Sans SC Variable** (via `@fontsource-variable/noto-sans-sc@5.3.1`, `https://github.com/notofonts/noto-cjk`) — SIL Open Font License 1.1 (`SIL OFL 1.1`)
- **JetBrains Mono Variable** (via `@fontsource-variable/jetbrains-mono@5.3.0`, `https://github.com/JetBrains/JetBrainsMono`) — SIL Open Font License 1.1 (`SIL OFL 1.1`)
- **DSEG7 Classic** (via `dseg@0.46.0`, `https://github.com/keshikan/DSEG`, bundled as `dseg7-classic-regular.woff2` / `dseg7-classic-bold.woff2`) — SIL Open Font License 1.1 (`SIL OFL 1.1`)

---

## Desktop Workbench UI & Interaction Primitives

Bundled offline in `apps/desktop` under permissive open-source licenses (`MIT` / `Apache-2.0` / `ISC`):

- **tailwindcss** & **@tailwindcss/vite** (`^4.3.5`, `https://tailwindcss.com`) — MIT License
- **shadcn/ui** (Nova · Radix style component source copied into `apps/desktop/src/components/ui/`, `https://ui.shadcn.com`) — MIT License
- **class-variance-authority** (`^0.7.1`, `https://github.com/joe-bell/cva`) — Apache-2.0 License
- **clsx** (`^2.1.1`, `https://github.com/lukeed/clsx`) — MIT License
- **tailwind-merge** (`^3.7.3`, `https://github.com/dcastil/tailwind-merge`) — MIT License
- **tw-animate-css** (`^1.4.0`, `https://github.com/Wombosvideo/tw-animate-css`) — MIT License
- **motion** (`^15.0.1`, `https://motion.dev`) — MIT License
- **@dnd-kit/core** (`^6.3.1`) & **@dnd-kit/sortable** (`^10.0.0`, `https://dndkit.com`) — MIT License
- **react-hotkeys-hook** (`^5.4.0`, `https://github.com/JohannesKlauss/react-hotkeys-hook`) — MIT License
- **react-resizable-panels** (`^4.27.0`, `https://github.com/bvaughn/react-resizable-panels`) — MIT License
- **zundo** (`^2.3.0`, `https://github.com/charkour/zundo`) — MIT License
- **cmdk** (`^1.1.1`, `https://github.com/pacocoursey/cmdk`) — MIT License
- **sonner** (`^2.0.8`, `https://github.com/emilkowalski/sonner`) — MIT License
- **lucide-react** (`^1.87.0`, `https://lucide.dev`) — ISC License (portions derived from Feather Icons under MIT License)
- **radix-ui** (`^1.8.1`, `https://github.com/radix-ui/primitives`) — MIT License

### Lucide Icons Full License Text (`ISC License` + Feather `MIT License`)

```text
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The MIT License (MIT) (for Feather-derived icons in Lucide)

Copyright (c) 2013-present Cole Bemis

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
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## Offline 3D Environment Lighting & Industrial CAD Assets (38/38 Device Pedia & 20 Automation Scenes)

All production 3D assets under `assets/` are converted strictly from permissive open-licensed assets (`MIT`, `CC0-1.0`, `CC-BY-3.0`) or manufacturer publicly downloadable free 3D STEP CAD libraries. Every upstream source URL, archive entry path, license, and SHA-256 checksum is registered in `assets-pipeline/sources-manifest.json` and can be reproduced end-to-end via `pnpm --filter @plc-sim/assets-pipeline reproduce` (exact output hashes and triangle counts are recorded in `assets-pipeline/asset-manifest.json`). Modifications applied by `assets-pipeline/scripts/process-assets.ts`: STEP tessellation (via out-of-tree build cache), world-transform baking, unit/axis normalization, triangle decimation (`meshoptimizer`), `KHR_mesh_quantization`, `EXT_meshopt_compression`, texture VRAM optimization, seven-preset industrial PBR material calibration (`DESIGN.md` §6.1, `KHR_materials_transmission` stripped, white industrial plastic linear reflectance capped, `source-pwr.glb` enclosure wall seal), and semantic anchor attachment (`TERM__*`, `MOUNT__DIN35`, `PIVOT__*`, `PART__L*`, `EMIT__*`).

- **Material Pipeline Calibration Stamp:** `p7c-v1` (`2026-12-08`, 107/107 production `.glb` assets calibrated via `assets-pipeline/scripts/material-presets.ts` and verified by `pnpm validate:assets`).

### Poly Haven — Offline PMREM Studio HDRI (`CC0-1.0`)

- **Asset:** `assets/env/studio_small_09_1k.hdr`
- **Upstream Source:** `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/studio_small_09_1k.hdr` (`https://polyhaven.com/a/studio_small_09`)
- **Author:** Sergej Majboroda / Poly Haven
- **License:** CC0 1.0 Universal (Public Domain Dedication)

### Poly Haven — Offline Lab Bench Wood Veneer Texture (`CC0-1.0`)

- **Asset:** `assets/env/washed_grey_oak_veneer_diff_1k.jpg`
- **Upstream Source:** `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/washed_grey_oak_veneer/washed_grey_oak_veneer_diff_1k.jpg` (`https://polyhaven.com/a/washed_grey_oak_veneer`)
- **Author:** Jenelle van Heerden / Poly Haven
- **License:** CC0 1.0 Universal (Public Domain Dedication)
- **Notes:** Unmodified 1K sRGB diffuse map used on the dual-bay bevelled training bench tops (`packages/scene-3d/src/visuals/lab-bench-builder.ts`). The industrial training bench structural proportion & dual-drawer/header form language is shared with team sister repository `Furina-he/virtual` under project-owner cross-repo authorization (`docs/adr/006-schematic-and-workbench-ux-overhaul.md`).

### FreeCAD Parts Library (`CC-BY-3.0`)

- **Upstream Repository:** `https://github.com/FreeCAD/FreeCAD-library` (pinned commit `abe9eaf5243196137c68b25dda740b30dae6a423`)
- **License:** Creative Commons Attribution 3.0 Unported (`CC-BY-3.0`, https://creativecommons.org/licenses/by/3.0/)
- **Converted Assets:**
  - `assets/cabinet/rectifier-vc.glb` — derived from `Electronics Parts/Semiconductors/BridgeRectifierB80C5000.FCStd` (`B80C5000` single-phase silicon diode bridge rectifier)
  - `assets/cabinet/resistor-r.glb` — derived from `Electronics Parts/Resistors/Resistencia generica.step`
  - `assets/cabinet/sensor-encoder.glb`, `assets/pedia/sensor-encoder.pedia.glb` — derived from `Electronics Parts/Rotatory encoders/rotatory-encoder.step`
  - `assets/cabinet/motor-stepper-drive.glb`, `assets/pedia/motor-stepper-drive.pedia.glb` — derived from `Electrical Parts/Motors/Stepper/NEMA/NEMA_23_with_connector.step`
  - `assets/scenes/seven-seg-display.glb` — derived from `Electronics Parts/Displays/Display 7 segmentos/Archivos/Display 7 segmentos.step`
- **Attribution Notice:** Derived from `FreeCAD-library` community contributions under `CC-BY-3.0`; no endorsement by the FreeCAD project or contributors is implied.

### Innerscene 3D Parts Library (`CC0-1.0`)

- **Upstream Portal:** `https://www.innerscene.com/tools/library/3d-parts`
- **License:** CC0 1.0 Universal (Public Domain Dedication)
- **Converted Device & Scene Assets:**
  - `assets/scenes/gantry-frame.glb` (`lighting-truss-8-m-with-moving-heads-and-par-cans-generic-8e392911`, static fixture nodes stripped to produce pure aluminum box-truss portal frame)
  - `assets/scenes/stage-deck.glb` (`modular-stage-riser-2-x-1-m-400-mm-high-7145760e`, matte-black anti-slip modular stage riser deck)
  - `assets/cabinet/meter-dmm.glb`, `assets/pedia/meter-dmm.pedia.glb` (`meter-hand-multimeter-adf942f0`)
  - `assets/cabinet/meter-clamp.glb`, `assets/pedia/meter-clamp.pedia.glb` (`clamp-meter-54655161`)
  - `assets/cabinet/tool-voltage-pen.glb` (`driver-hand-screwdriver-61ecc731`, electrician translucent-amber voltage test pen)
  - `assets/cabinet/motor-brake.glb`, `assets/pedia/motor-brake.pedia.glb` (`helical-gearmotor-97d45939`)
  - `assets/cabinet/motor-dc-gear.glb`, `assets/pedia/motor-dc-gear.pedia.glb` (`planetary-gearmotor-0fd52f8b`)
  - `assets/cabinet/cylinder-double.glb`, `assets/pedia/cylinder-double.pedia.glb` (`iso-15552-pneumatic-cylinder-32-mm-bore-x-100-mm-stroke-3fe539f9`)
  - `assets/scenes/conveyor-belt.glb` (`flat-belt-conveyor-1500-mm-belt-500-mm-end-drive-2f36b525`)
  - `assets/scenes/workpiece-crate.glb` (`carry-tote-storage-bin-66182ec7`)
  - `assets/scenes/pneumatic-pusher.glb` (`iso-15552-tie-rod-pneumatic-cylinder-63-mm-bore-x-160-mm-str-de99225a`)
  - `assets/scenes/optical-scanner.glb` (`fixed-mount-scanner-over-a-conveyor-08fcf5e5`, embedded conveyor & parcel nodes stripped to produce narrow overhead optical vision scanner portal)
  - `assets/scenes/feed-hopper.glb` (`pellet-hopper-23a01c7f`)
  - `assets/scenes/buzzer-podium.glb` (`exhibition-podium-with-sloped-top-6df979fc`, sloped-top contestant quiz podium desk)
  - `assets/scenes/fountain-basin.glb` (`round-swimming-pool-with-built-in-seating-ledge-eebda501`, open circular stone-coped mosaic fountain basin)
  - `assets/scenes/plating-tank.glb` (`low-poly-farm-water-trough-95273a8a`, open-top rectangular industrial electroplating vat)
  - `assets/scenes/plating-basket.glb` (`grid-carry-basket-6e6f3064`, open steel wire electroplating dipping basket)
  - `assets/scenes/plating-hoist.glb` (`electric-hoist-on-beam-trolley-9b98505c`, electric chain hoist on beam trolley)
  - `assets/scenes/rail-track.glb` (`rail-track-section-10-m-60231487`, twin steel industrial rail track on sleepers)
  - `assets/scenes/sorting-bin.glb` (`stack-bin-storage-bin-31047c8f`, open-front parcel sorting bin)
  - `assets/scenes/sorting-chute.glb` (`aluminium-u-channel-100-x-50-x-5-mm-1-m-15b57dfa`, shortened aluminium U section)
  - `assets/scenes/process-tube.glb` (`aluminium-round-tube-10-mm-outside-diameter-1-mm-wall-1-m-18d60b9e`, stock tube for the fountain manifold, jets and reactor connections)
  - `assets/scenes/parallel-gripper.glb` (`six-axis-industrial-robot-with-gripper-79975a18`, isolated tool flange with independently moving jaws)
  - `assets/scenes/metal-workpiece.glb` (`machined-test-part-nist-ftc-06-step-5a9cf56e`, NIST FTC-06 machined steel workpiece billet)
  - `assets/scenes/shaft-structure.glb` (`elevator-shaft-section-machine-room-less-cutaway-92237b38`, static car & closed landing doors stripped and walls glazed for cutaway 3-floor inspection)
  - `assets/scenes/water-tower.glb` (`silo-with-legs-a52efa8a`)
  - `assets/scenes/water-reservoir.glb` (`buffer-tank-2000-l-insulated-generic-314cb1f6`)
  - `assets/scenes/water-pump.glb` (`end-suction-chilled-water-pump-on-inertia-base-generic-a285fe62`)
  - `assets/scenes/traffic-light.glb` (`vertical-traffic-light-43d1737b`)
  - `assets/scenes/traffic-intersection.glb` (`four-way-road-intersection-cb4fe8f9`)
  - `assets/scenes/traffic-car.glb` (`generic-electric-hatchback-6f7e33fa`)
  - `assets/scenes/traffic-taxi.glb` (`generic-city-taxi-with-taxi-roof-sign-394afe2b`)
  - `assets/scenes/robot-arm-6axis.glb` (`6-axis-robot-small-7-kg-700-mm-reach-working-pose-edded341`)
  - `assets/scenes/mixing-tank.glb` (`stainless-mixing-tank-with-top-agitator-500-l-ee13bdb0`)
  - `assets/scenes/reactor-vessel.glb` (`stirred-jacketed-reactor-tank-with-agitator-drive-fb2751b8`)
  - `assets/scenes/elevator-cabin.glb` (`elevator-cabin-open-doors-771cde9a`)
  - `assets/scenes/stage-spotlight.glb` (`par-64-can-on-hook-clamp-75e29e28`)
  - `assets/scenes/stage-moving-head.glb` (`moving-head-wash-with-led-cells-fb34dee4`)
  - `assets/scenes/transfer-cart.glb` (`freight-wagon-764e8b2c`, open-top steel industrial rail hopper transfer car with flanged bogies)
  - `assets/scenes/cardboard-carton.glb` (`cardboard-box-open-c4bba03d`)

### Sketchfab / Objaverse 3D Model Attribution (`CC-BY-4.0`)

- **Surface Grinding Machine** by `vramstudio` (`https://sketchfab.com/3d-models/surface-grinding-machine-fd182358e11143149ffd5a699788fda5`, archived via `allenai/objaverse` `glbs/000-008/fd182358e11143149ffd5a699788fda5.glb`)
  - License: Creative Commons Attribution 4.0 International (`CC-BY-4.0`, `https://creativecommons.org/licenses/by/4.0/`)
  - Usage & modifications: `assets/scenes/surface-grinder.glb` — re-oriented upright (`rotX180`), scaled to training stage height (`0.44 m`), meshopt-compressed, and PBR-calibrated to `plc-virtual-sim` industrial material presets.

### Manufacturer Public Free 3D Product CAD Models

The following production `.glb` models are converted from official manufacturer publicly downloadable product STEP CAD files for educational simulation purposes (trademarks belong to their respective owners; no endorsement is implied):

1. **ETI Elektroelement d.o.o.** (`https://www.etigroup.eu`, `https://storage-api-pim.etigroup.eu/product_db/idents/...`)
   - `assets/cabinet/mcb-3p.glb`, `assets/pedia/mcb-3p.pedia.glb` — ETIMAT 6 3p MCB (`002145510_3DFile.stp`)
   - `assets/cabinet/fuse-rt18.glb`, `assets/pedia/fuse-rt18.pedia.glb` — EFD 10 3p DIN Fuse Disconnector (`002540004_3DFile.stp`), with 3× CH 10x38 gG 10A 500V Cylindrical Ceramic Fuse-Links (`002620007_3DFile.stp`) assembled into the pedia explosion asset
   - `assets/cabinet/fuse-rt18-1p.glb`, `assets/pedia/fuse-rt18-1p.pedia.glb` — EFH 10 1p DIN Fuse Disconnector (`002540201_3DFile.stp`), with 1× CH 10x38 gG 10A 500V Cylindrical Ceramic Fuse-Link (`002620007_3DFile.stp`) assembled into the 1P pedia explosion asset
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
   - `assets/cabinet/sensor-photo-thru.glb`, `assets/pedia/sensor-photo-thru.pedia.glb` — optoCONTROL 2700 Thru-Beam Sensor Pair (`optoCONTROL-2700.STEP`)
   - `assets/cabinet/sensor-reed-magnetic.glb`, `assets/pedia/sensor-reed-magnetic.pedia.glb` — mainSENSOR MDS-40-MK Magnetic Position Switch (`MDS_40_MK_SA8_I.stp`)
7. **AutomationDirect / ProSense (Public Product 3D CAD)** (`https://cdn.automationdirect.com/static/drawings/3d/step/`)
   - `assets/cabinet/sensor-capacitive.glb`, `assets/pedia/sensor-capacitive.pedia.glb` — CT1-00-2H M30 Tubular Capacitive Proximity Sensor (`CT1-00-2H.STEP`)
   - `assets/cabinet/sensor-level.glb`, `assets/pedia/sensor-level.pedia.glb` — ProSense FLS-VL-400 Vertical Top-Mount 316L Stainless Float Liquid Level Switch (`FLS-VL-400.STEP`)
   - `assets/cabinet/sensor-pt100.glb`, `assets/pedia/sensor-pt100.pedia.glb` — ProSense RTD1-50N-100-H 316L Stainless Pt100 Immersion RTD Probe (`RTD1-50N-100-H.STEP`)
8. **Fritz Kübler GmbH (Public Product 3D CAD)** (`https://www.kuebler.com/en/products/evaluation/process-devices/product-finder/product-details/542`)
   - `assets/cabinet/meter-tachometer.glb`, `assets/pedia/meter-tachometer.pedia.glb` — Codix 542 (`6.542.012.300`) Industrial Electronic Digital Tachometer (`6.54X.012.XX0.STEP`)
9. **Siemens AG (Public Product 3D CAD)**
   - `assets/cabinet/plc-s7-1214c.glb`, `assets/pedia/plc-s7-1214c.pedia.glb` — SIMATIC S7-1200 CPU 1214C (`6ES7214-1BH50-0XB0-3d-model.stp`)
10. **Mitsubishi Electric Corporation (FA Official CAD Library)** (`https://dl.mitsubishielectric.com/dl/fa/cad/`)
    - `assets/cabinet/plc-fx3u.glb`, `assets/pedia/plc-fx3u.pedia.glb` — MELSEC iQ-F FX5U-32M Compact PLC (`fx5u-32m_a_stp.zip -> fx5u-32m_a.stp`)
    - `assets/cabinet/hmi-7inch.glb`, `assets/pedia/hmi-7inch.pedia.glb` — GOT2000 GT2107-W 7-inch HMI (`gt2107w_a_stp.zip -> gt2107w_a.stp`)
11. **STC Valve (Sizto Tech Corporation)** (`https://www.stcvalve.com/Drawings/`)
    - `assets/cabinet/valve-5-2.glb`, `assets/pedia/valve-5-2.pedia.glb` — J4V210-08 5/2-Way Pneumatic Solenoid Valve (`J4V210-08-D.STEP`)
    - `assets/cabinet/valve-water.glb`, `assets/pedia/valve-water.pedia.glb` — 2P160-1/2 Direct-Acting Solenoid Water Valve (`2P160-1/2.STEP`)
