#!/usr/bin/env python3
"""
Mechanical UI Dependency & Anti-Regression Guard for `plc-virtual-sim` (ADR-007 / R6).

Zero-load Python static checker that enforces:
1. Single locked frontend stack (blocks duplicate/conflicting UI, animation, icon, DnD, state libs).
2. Zero native hand-rolled interactive controls (`<button`, `<select`, `<dialog`, `<input type="range"`)
   in desktop business components outside `apps/desktop/src/components/ui/` (unless marked `// ui-allow: <reason>`).
3. Zero `toast.success` calls and zero `.stage-banner` channel residuals anywhere in desktop source.
4. Zero hand-written CSS `@keyframes` or `transition:` in desktop CSS outside `components/ui/`
   (unless marked `/* ui-allow: <reason> */`).
5. Zero direct `addEventListener('keydown'` in desktop React components (use `react-hotkeys-hook` via `lib/hotkeys.ts`,
   unless marked `// ui-allow: <reason>`).
6. Legacy `apps/desktop/src/styles.css` strictly <= 300 lines.
7. `tw-animate-css` utility classes (`animate-in` / `animate-out`) stay strictly inside `components/ui/`.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

FORBIDDEN_EXACT_DEPS = {
    "framer-motion": "Use `motion` (motion/react) instead of legacy `framer-motion` (ADR-007).",
    "react-spring": "Use `motion` for UI transitions (ADR-007).",
    "@react-spring/web": "Use `motion` for UI transitions (ADR-007).",
    "gsap": "Use `motion` for UI transitions (ADR-007).",
    "@tabler/icons-react": "Use `lucide-react` as the single icon library (ADR-007).",
    "react-icons": "Use `lucide-react` as the single icon library (ADR-007).",
    "classnames": "Use `clsx` + `tailwind-merge` via `@/lib/utils` `cn()` (ADR-007).",
    "styled-components": "Use Tailwind CSS v4 + shadcn/ui instead of CSS-in-JS (ADR-007).",
    "react-beautiful-dnd": "Use `@dnd-kit/core` + `@dnd-kit/sortable` (ADR-007).",
    "@hello-pangea/dnd": "Use `@dnd-kit/core` + `@dnd-kit/sortable` (ADR-007).",
    "redux": "Use `zustand` + `zundo` for state management (ADR-007).",
    "@reduxjs/toolkit": "Use `zustand` + `zundo` for state management (ADR-007).",
    "jotai": "Use `zustand` for state management (ADR-007).",
    "recoil": "Use `zustand` for state management (ADR-007).",
    "antd": "Use `shadcn/ui` Nova instead of secondary UI kits (ADR-007).",
    "@tanstack/react-table": "Deferred by ADR-007; requires a new ADR before adding.",
    "react-hook-form": "Deferred by ADR-007; requires a new ADR before adding.",
}

FORBIDDEN_DEP_PREFIXES = (
    ("@radix-ui/react-", "Use unified `radix-ui` package instead of scattered `@radix-ui/react-*` (ADR-007)."),
    ("@emotion/", "Use Tailwind CSS v4 + shadcn/ui instead of CSS-in-JS (ADR-007)."),
    ("@mui/", "Use `shadcn/ui` Nova instead of MUI (ADR-007)."),
    ("@mantine/", "Use `shadcn/ui` Nova instead of Mantine (ADR-007)."),
    ("@heroui/", "Use `shadcn/ui` Nova instead of HeroUI (ADR-007)."),
    ("@chakra-ui/", "Use `shadcn/ui` Nova instead of Chakra UI (ADR-007)."),
)

MAX_LEGACY_STYLES_LINES = 300

RE_UI_ALLOW = re.compile(r"(//|/\*)\s*ui-allow:\s*\S+")
RE_NATIVE_BUTTON = re.compile(r"<button\b")
RE_NATIVE_SELECT = re.compile(r"<select\b")
RE_NATIVE_DIALOG = re.compile(r"<dialog\b")
RE_RANGE_INPUT = re.compile(r"""type\s*=\s*["']range["']""")
RE_TOAST_SUCCESS = re.compile(r"\btoast\.success\s*\(")
RE_STAGE_BANNER = re.compile(r"stage-banner")
RE_RAW_KEYDOWN = re.compile(r"""addEventListener\s*\(\s*["']keydown["']""")
RE_CSS_KEYFRAMES = re.compile(r"@keyframes\b")
RE_CSS_TRANSITION = re.compile(r"\btransition(?:-property|-duration)?\s*:")
RE_TW_ANIMATE_UTILITY = re.compile(r"\b(?:animate-in|animate-out)\b")
RE_NATIVE_HTML5_DND = re.compile(r"\b(?:onDrop|onDragOver)\s*=|\bdataTransfer\b")


def check_package_json_files(root: Path, failures: list[str]) -> int:
    pkg_files: list[Path] = []
    root_pkg = root / "package.json"
    if root_pkg.exists():
        pkg_files.append(root_pkg)
    for sub in ("apps", "packages"):
        base = root / sub
        if base.exists():
            pkg_files.extend(sorted(base.glob("*/package.json")))

    checked = 0
    for pkg_path in pkg_files:
        checked += 1
        data = json.loads(pkg_path.read_text(encoding="utf-8"))
        rel = pkg_path.relative_to(root).as_posix()
        for section in ("dependencies", "devDependencies", "peerDependencies"):
            deps = data.get(section, {})
            if not isinstance(deps, dict):
                continue
            for dep_name in deps:
                if dep_name in FORBIDDEN_EXACT_DEPS:
                    failures.append(
                        f"{rel} [{section}]: forbidden dependency `{dep_name}` — {FORBIDDEN_EXACT_DEPS[dep_name]}"
                    )
                for prefix, reason in FORBIDDEN_DEP_PREFIXES:
                    if dep_name.startswith(prefix):
                        failures.append(
                            f"{rel} [{section}]: forbidden dependency `{dep_name}` — {reason}"
                        )
    return checked


def has_ui_allow(lines: list[str], idx: int) -> bool:
    if RE_UI_ALLOW.search(lines[idx]):
        return True
    if idx > 0 and RE_UI_ALLOW.search(lines[idx - 1]):
        return True
    return False


def check_desktop_sources(root: Path, failures: list[str]) -> tuple[int, int]:
    scan_roots = [
        root / "apps" / "desktop" / "src",
        root / "packages" / "hmi-studio" / "src",
    ]
    if not scan_roots[0].exists():
        failures.append("apps/desktop/src directory not found")
        return 0, 0

    tsx_checked = 0
    css_checked = 0

    for scan_root in scan_roots:
        if not scan_root.exists():
            continue
        for path in sorted(scan_root.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(root).as_posix()
            is_test = path.name.endswith(".test.ts") or path.name.endswith(".test.tsx")
            is_ui_primitive = "/components/ui/" in rel
            is_schematic_domain = rel.startswith("apps/desktop/src/schematics/")

            if path.suffix in (".ts", ".tsx") and not is_test:
                tsx_checked += 1
                text = path.read_text(encoding="utf-8")
                lines = text.splitlines()

                for i, line in enumerate(lines):
                    lineno = i + 1
                    # Global bans (even inside ui/ or lib/)
                    if RE_TOAST_SUCCESS.search(line):
                        failures.append(
                            f"{rel}:{lineno}: `toast.success(...)` is forbidden (DESIGN.md Principle 1)."
                        )
                    if RE_STAGE_BANNER.search(line):
                        failures.append(
                            f"{rel}:{lineno}: `.stage-banner` is deprecated and forbidden (DESIGN.md Principle 1)."
                        )

                    if is_ui_primitive or is_schematic_domain:
                        continue

                    if has_ui_allow(lines, i):
                        continue

                    if path.suffix == ".tsx":
                        if RE_NATIVE_BUTTON.search(line):
                            failures.append(
                                f"{rel}:{lineno}: native `<button>` outside `components/ui/` — use shadcn/Radix Button primitive."
                            )
                        if RE_NATIVE_SELECT.search(line):
                            failures.append(
                                f"{rel}:{lineno}: native `<select>` outside `components/ui/` — use shadcn/Radix Select primitive."
                            )
                        if RE_NATIVE_DIALOG.search(line):
                            failures.append(
                                f"{rel}:{lineno}: native `<dialog>` outside `components/ui/` — use shadcn `<Dialog>` / `<AlertDialog>`."
                            )
                        if RE_RANGE_INPUT.search(line):
                            failures.append(
                                f"{rel}:{lineno}: native `<input type=\"range\">` outside `components/ui/` — use shadcn/Radix Slider primitive."
                            )
                        if RE_NATIVE_HTML5_DND.search(line):
                            failures.append(
                                f"{rel}:{lineno}: native HTML5 drag-and-drop (`onDragStart`/`onDrop`) is forbidden — use `@dnd-kit/core`."
                            )
                        if RE_TW_ANIMATE_UTILITY.search(line):
                            failures.append(
                                f"{rel}:{lineno}: `tw-animate-css` (`animate-in`/`animate-out`) is restricted to `components/ui/`; use `motion`."
                            )

                    if RE_RAW_KEYDOWN.search(line):
                        failures.append(
                            f"{rel}:{lineno}: raw `addEventListener('keydown')` outside `lib/hotkeys.ts` — use `react-hotkeys-hook`."
                        )

            elif path.suffix == ".css":
                css_checked += 1
                text = path.read_text(encoding="utf-8")
                lines = text.splitlines()

                if rel == "apps/desktop/src/styles.css" and len(lines) > MAX_LEGACY_STYLES_LINES:
                    failures.append(
                        f"{rel}: legacy stylesheet has {len(lines)} lines (must be <= {MAX_LEGACY_STYLES_LINES} lines)."
                    )

                for i, line in enumerate(lines):
                    lineno = i + 1
                    if RE_STAGE_BANNER.search(line):
                        failures.append(
                            f"{rel}:{lineno}: `.stage-banner` selector is deprecated and forbidden."
                        )
                    if has_ui_allow(lines, i):
                        continue
                    if RE_CSS_KEYFRAMES.search(line):
                        failures.append(
                            f"{rel}:{lineno}: hand-written CSS `@keyframes` is forbidden — use `motion` for business animations."
                        )
                    if RE_CSS_TRANSITION.search(line):
                        failures.append(
                            f"{rel}:{lineno}: hand-written CSS `transition:` is forbidden — use shadcn components or `motion`."
                        )

    # Also verify hand-rolled SearchableCombobox.tsx has been removed
    legacy_combo = scan_roots[0] / "components" / "ui" / "SearchableCombobox.tsx"
    if legacy_combo.exists():
        failures.append(
            "apps/desktop/src/components/ui/SearchableCombobox.tsx: hand-rolled combobox must be replaced by shadcn Popover + Command."
        )

    return tsx_checked, css_checked


def main() -> int:
    parser = argparse.ArgumentParser(description="Check UI dependency & anti-regression guardrails.")
    parser.add_argument("--root", default=".", help="Repository root path")
    args = parser.parse_args()

    root = Path(args.root).resolve()
    failures: list[str] = []

    pkg_count = check_package_json_files(root, failures)
    tsx_count, css_count = check_desktop_sources(root, failures)

    print(f"UI dependency & component guard report for: {root}")
    print(f"  Checked {pkg_count} package.json, {tsx_count} TS/TSX source(s), {css_count} CSS file(s)")
    if not failures:
        print("  [PASS] 0 FAIL — locked shadcn/ui Nova stack & zero anti-regression violations")
        return 0

    print(f"  [FAIL] {len(failures)} violation(s) found:")
    for item in failures[:80]:
        print(f"    - {item}")
    if len(failures) > 80:
        print(f"    ... and {len(failures) - 80} more")
    return 1


if __name__ == "__main__":
    sys.exit(main())
