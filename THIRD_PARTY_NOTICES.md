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

- **Roboto & Roboto Condensed v2** (via `@fontsource/roboto@4.5.8` and `@fontsource/roboto-condensed@4.5.8`) — Apache-2.0 License (packaging MIT)
- **Hack** (`https://github.com/source-foundry/Hack`) — MIT License (with Bitstream Vera permissive notice)
