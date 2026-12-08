#!/usr/bin/env python3
"""
Static compliance, architecture & completeness audit for Windows offline release bundles.

Verifies:
1. Zero proprietary Siemens / Mitsubishi commercial DLLs or installers anywhere in `release/`.
2. Both self-contained .NET 10 Sidecar executables exist under `resources/sidecar/`:
   - `plc-bridge-x64.exe` has PE machine header 0x8664 (AMD64 / x64)
   - `plc-bridge-mx86.exe` has PE machine header 0x014c (I386 / x86)
3. Offline 3D assets under `resources/assets/` match repository `assets/` file-for-file.
4. Mandatory notices & handoff docs exist (`THIRD_PARTY_NOTICES.md`, `HIL-AGENT-RUNBOOK.md`, `app-icon.png`).
5. Zero stray TypeScript/C# source files or debug symbol dumps (`.pdb`) leaked into unpacked app.
6. Release artifacts (NSIS setup `.exe` + portable `.zip`) exist unless `--dir-only` is passed.
"""

from __future__ import annotations

import argparse
import fnmatch
import json
import struct
import sys
from pathlib import Path

FORBIDDEN_PROPRIETARY_PATTERNS = (
    "*s7online*",
    "*s7dos*",
    "*s7prosim*",
    "*siemens.simatic*",
    "*actutltype*",
    "*actprogtype*",
    "*mxcomponent*",
    "*melsec*",
    "*gxworks*",
    "*gxsimulator*",
    "*nettoplcsim*",
)

FORBIDDEN_LEAKED_SUFFIXES = (".ts", ".tsx", ".cs", ".csproj", ".sln", ".pdb")

PE_MACHINE_I386 = 0x014C
PE_MACHINE_AMD64 = 0x8664


def read_pe_machine(exe_path: Path) -> int | None:
    try:
        data = exe_path.read_bytes()
        if len(data) < 0x40 or data[:2] != b"MZ":
            return None
        pe_offset = struct.unpack_from("<I", data, 0x3C)[0]
        if pe_offset + 6 > len(data) or data[pe_offset : pe_offset + 4] != b"PE\x00\x00":
            return None
        return struct.unpack_from("<H", data, pe_offset + 4)[0]
    except OSError:
        return None


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit packaged Windows offline release bundle.")
    parser.add_argument("--root", default=".", help="Repository root path")
    parser.add_argument(
        "--unpacked-dir",
        default="release/win-unpacked",
        help="Path to electron-builder win-unpacked directory relative to root",
    )
    parser.add_argument("--dir-only", action="store_true", help="Skip checking installer .exe / portable .zip")
    parser.add_argument("--json", action="store_true", help="Print JSON summary")
    args = parser.parse_args()

    root = Path(args.root).resolve()
    release_dir = root / "release"
    unpacked_dir = root / args.unpacked_dir
    resources_dir = unpacked_dir / "resources"

    failures: list[str] = []
    checks: dict[str, object] = {}

    if not unpacked_dir.is_dir():
        failures.append(f"Missing unpacked release directory: {unpacked_dir}")
    else:
        main_exe = unpacked_dir / "plc-virtual-sim.exe"
        if not main_exe.is_file():
            failures.append(f"Missing main Electron executable: {main_exe}")
        else:
            main_machine = read_pe_machine(main_exe)
            checks["mainExeMachine"] = hex(main_machine) if main_machine is not None else None
            if main_machine != PE_MACHINE_AMD64:
                failures.append(f"Main executable is not x64 AMD64 (got {checks['mainExeMachine']})")

        # 1. Proprietary DLL & source/symbol leak scan across win-unpacked
        proprietary_hits: list[str] = []
        leaked_files: list[str] = []
        total_files = 0
        for p in sorted(unpacked_dir.rglob("*")):
            if not p.is_file():
                continue
            total_files += 1
            rel = p.relative_to(unpacked_dir).as_posix()
            lower_name = p.name.lower()
            for pat in FORBIDDEN_PROPRIETARY_PATTERNS:
                if fnmatch.fnmatch(lower_name, pat):
                    proprietary_hits.append(rel)
                    break
            if lower_name.endswith(FORBIDDEN_LEAKED_SUFFIXES):
                leaked_files.append(rel)

        checks["scannedUnpackedFiles"] = total_files
        checks["proprietaryDllHits"] = proprietary_hits
        checks["leakedSourceOrSymbolFiles"] = leaked_files
        if proprietary_hits:
            failures.append(f"Proprietary commercial PLC binaries/files detected: {proprietary_hits[:10]}")
        if leaked_files:
            failures.append(f"Unexpected source/PDB files leaked into bundle: {leaked_files[:10]}")

        # 2. Dual Sidecar binaries & PE architectures
        sidecar_dir = resources_dir / "sidecar"
        x64_exe = sidecar_dir / "plc-bridge-x64.exe"
        mx86_exe = sidecar_dir / "plc-bridge-mx86.exe"

        x64_machine = read_pe_machine(x64_exe) if x64_exe.is_file() else None
        mx86_machine = read_pe_machine(mx86_exe) if mx86_exe.is_file() else None
        checks["sidecarX64"] = {
            "exists": x64_exe.is_file(),
            "bytes": x64_exe.stat().st_size if x64_exe.is_file() else 0,
            "peMachine": hex(x64_machine) if x64_machine is not None else None,
        }
        checks["sidecarMx86"] = {
            "exists": mx86_exe.is_file(),
            "bytes": mx86_exe.stat().st_size if mx86_exe.is_file() else 0,
            "peMachine": hex(mx86_machine) if mx86_machine is not None else None,
        }
        if not x64_exe.is_file():
            failures.append("Missing resources/sidecar/plc-bridge-x64.exe")
        elif x64_machine != PE_MACHINE_AMD64:
            failures.append(f"plc-bridge-x64.exe must be PE AMD64 (0x8664), got {hex(x64_machine or 0)}")

        if not mx86_exe.is_file():
            failures.append("Missing resources/sidecar/plc-bridge-mx86.exe")
        elif mx86_machine != PE_MACHINE_I386:
            failures.append(f"plc-bridge-mx86.exe must be PE I386 x86 (0x014c), got {hex(mx86_machine or 0)}")

        # 3. Offline assets parity check against repo assets/
        repo_assets_dir = root / "assets"
        bundled_assets_dir = resources_dir / "assets"
        expected_assets = sorted(
            p.relative_to(repo_assets_dir).as_posix()
            for p in repo_assets_dir.rglob("*")
            if p.is_file()
        )
        bundled_assets = (
            sorted(
                p.relative_to(bundled_assets_dir).as_posix()
                for p in bundled_assets_dir.rglob("*")
                if p.is_file()
            )
            if bundled_assets_dir.is_dir()
            else []
        )
        missing_assets = sorted(set(expected_assets) - set(bundled_assets))
        checks["expectedAssetCount"] = len(expected_assets)
        checks["bundledAssetCount"] = len(bundled_assets)
        checks["missingAssetCount"] = len(missing_assets)
        if missing_assets:
            failures.append(f"Missing {len(missing_assets)} offline assets in resources/assets: {missing_assets[:8]}")

        # 4. Mandatory extra resources + embedded full license body verification
        for rel_req in ("THIRD_PARTY_NOTICES.md", "HIL-AGENT-RUNBOOK.md", "app-icon.png", "app.asar"):
            req_path = resources_dir / rel_req
            if not req_path.is_file() or req_path.stat().st_size == 0:
                failures.append(f"Missing required packaged resource: resources/{rel_req}")

        notices_path = resources_dir / "THIRD_PARTY_NOTICES.md"
        if notices_path.is_file():
            notices_text = notices_path.read_text(encoding="utf-8", errors="ignore")
            required_license_markers = (
                "The MIT License (MIT)",
                "ISC License",
                "Permission to use, copy, modify, and/or distribute this software",
                "SIL Open Font License 1.1",
            )
            missing_markers = [m for m in required_license_markers if m not in notices_text]
            checks["noticesLicenseMarkersOk"] = len(missing_markers) == 0
            if missing_markers:
                failures.append(
                    f"resources/THIRD_PARTY_NOTICES.md missing required full license text markers: {missing_markers}"
                )

    # 5. Release installer + portable ZIP check
    if not args.dir_only:
        setup_exes = sorted(p.name for p in release_dir.glob("*-setup.exe")) if release_dir.is_dir() else []
        portable_zips = sorted(p.name for p in release_dir.glob("*-portable.zip")) if release_dir.is_dir() else []
        checks["setupInstallers"] = setup_exes
        checks["portableZips"] = portable_zips
        if not setup_exes:
            failures.append("No NSIS installer (*-setup.exe) found in release/")
        if not portable_zips:
            failures.append("No portable archive (*-portable.zip) found in release/")

    report = {
        "ok": len(failures) == 0,
        "checks": checks,
        "failures": failures,
    }
    if args.json:
        print(json.dumps(report, indent=2, ensure_ascii=False))
    else:
        print(f"Release Bundle Compliance Audit: {unpacked_dir}")
        print(f"  Assets: {checks.get('bundledAssetCount', 0)}/{checks.get('expectedAssetCount', 0)} bundled")
        print(f"  Sidecar x64 : {checks.get('sidecarX64')}")
        print(f"  Sidecar mx86: {checks.get('sidecarMx86')}")
        if not args.dir_only:
            print(f"  Installers  : {checks.get('setupInstallers')}")
            print(f"  Portable ZIP: {checks.get('portableZips')}")
        if failures:
            print(f"  [FAIL] {len(failures)} audit failure(s):")
            for item in failures:
                print(f"    - {item}")
        else:
            print("  [PASS] 0 proprietary PLC DLLs, PE x64+x86 verified, assets & notices complete")

    return 0 if not failures else 1


if __name__ == "__main__":
    sys.exit(main())
