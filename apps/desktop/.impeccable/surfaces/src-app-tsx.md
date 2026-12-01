---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: ["src/components/LauncherHall.tsx","src/components/WorkbenchShell.tsx"]
---

# Surface Brief: Launcher Hall & 3D Training Workbench

- **Scope & Mode:** Desktop Operate surface (`apps/desktop/src/App.tsx`, `LauncherHall.tsx`, `WorkbenchShell.tsx`) for `1440×900` primary and `1280×720` lab-monitor floor.
- **Audience & Scene:** Vocational/university electrical & PLC instructors projecting in bright overhead-lit classrooms and students operating Windows lab PCs offline.
- **Job & Proof:** Pick a curriculum lab (`E-01..E-08`, `A-01..A-20`, `3.2.1 ▲` Device Pedia, or `.plcproj`), enter a full-viewport 3D control cabinet with on-demand tools (`★4`), floating multimeter/fault/I-O drawers, dual-camera navigation, and permanent `★(1)` streaming recording.
- **Constraints:** Light classroom/projector theme default + Dark lab toggle; 3D cabinet dominates viewport (`data-testid="workbench-stage"` `>= 640px`, zero horizontal overflow at `1280×720`); zero fabricated PLC connection states; P2/P3 drawers clearly scoped as prepared slots without fake live metrics.
- **Signature Interaction & Motion:** Entering Workstation Focus smoothly (`250ms` exponential ease-out, `0ms` under reduced-motion) auto-recedes non-essential edge drawers so the 3D cabinet and `TERM__*` ring own the stage, while keyboard/pointer terminal selection cross-highlights the 3D anchor and inspector coordinate row simultaneously.

## Direction contract

- **THESIS:** Anchor classroom-projector legibility with a deep petroleum-teal rating-plate topbar (`#0f3d4c`), ceramic-white (`#ffffff`) floating specimen drawers, and hairline `1px` technical rules around a dominant daylight 3D workshop (`#edf2f6`), refusing the generic dark-mode grey-plus-blue CAD shell that washes out on classroom projectors and pinches the 3D viewport between two permanent sidebars.
- **OWN-WORLD:** Industrial Catalog & Rating Plate (Siemens/Schneider component datasheet & switchgear nameplate lineage): committed `#0f3d4c` petroleum-teal header bar, crisp `#ffffff` specimen panels on `#edf2f6` light workshop ground (with a dedicated `#0c131a` / `#131e28` Dark Lab toggle), `#00798c` technical teal active accent, `#d97706` live/focus amber, `#dc2626` recording/short-circuit crimson, `#15803d` synced emerald, GB/T phase color swatches (L1/L2/L3/N/PE), and strict tabular monospace (`Cascadia Mono`/`Consolas`) exclusively on electrical/PLC readings and addresses (`V`, `A`, `RPM`, `I0.0/X000`, `00:00:00`).
- **STORY:** Instructors and students immediately recognize a credible, bright industrial electrical training bench—launch any of the 8 electrical labs or 20 PLC scenes in one click, inspect an unobstructed 3D DIN-rail cabinet, summon tools or instruments on demand, and trust honest three-state PLC & recording indicators.
- **FIRST VIEWPORT:** Launcher Hall pairs a `56px` `#0f3d4c` rating-plate topbar (brand plate, `.plcproj` open, new free-cabinet primary action, Light/Dark toggle) over a clean left curriculum rail (`224px`) and high-contrast porcelain-white tabular curriculum catalog (`E-01..E-08`, `A-01..A-20`, `3.2.1 ▲` Pedia) with a `32px` honest runtime status footer. Workbench mounts a `48px` `#0f3d4c` topbar (back, white project rating plate, save/open, Workstation Focus toggle, flat 3-state PLC badge, permanent `★(1)` recorder bar, theme switch) above a full-bleed `100%`-width daylight 3D stage (`88%+` clear viewport), bottom-left floating `★(4)` tool & construction-mode dock, bottom-right compact camera/anchor coordinate HUD, and a single on-demand `304px` porcelain-white right slide-over drawer switching cleanly between Task/Components, Multimeter (`▲5`), Fault Ticket (`▲8`), Pedia (`▲3.2.1`), and PLC/I-O (`P3`).
- **FORM:** Industrial Catalog & Rating Plate (`#3` of 7 grounded candidates, raised with tabular-numeric lock, focus auto-recede, 3D-to-table terminal cross-highlight, and flat honest 3-state indicators), `seed:e7efae6de5d2e979`.
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
