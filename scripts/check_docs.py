#!/usr/bin/env python3
"""Mechanical doc-gate linter for repositories using docs-spec.

Verifies:
1. Project config (.docs-spec.json, optional) & required docs directory existence.
2. AGENTS.md exists and stays within the line budget (default <= 100 for Lite, <= 150 for Standard).
3. CLAUDE.md (if present) begins with '@AGENTS.md' and avoids rule drift; warns on extra agent entries.
4. No unresolved {{PLACEHOLDER}} tokens remain in active docs (skips non-template tokens in code spans/fences);
   tracks deferred TBD@<phase> markers (supports P0/P3a, Iter-01, M1, Sprint-2, 2026-Q4, 2026-11).
5. No leftover *-template.md files remain in <docs-dir>/specs/, <docs-dir>/adr/, or <docs-dir>/plan/changes/.
6. Concrete repo-relative doc references and Markdown doc links across active docs resolve to real files/dirs.
7. Bidirectional reachability: living specs & configured externalLivingDocs are reachable from AGENTS.md,
   and all ADRs are indexed in <docs-dir>/adr/README.md.
8. Living specs (including externalLivingDocs) have no revision patch-wall banners/changelog sections
   and zero residuals of --ban / --ban-regex / configured bannedTerms / bannedRegex.
9. Optional code-path drift check (--check-code-refs or checkCodeRefs: true in .docs-spec.json).
10. ROADMAP.md (if present) stays within 150 lines.
"""

from __future__ import annotations

import argparse
import json
import re
from collections import deque
from pathlib import Path

CONFIG_FILENAME = ".docs-spec.json"
KNOWN_CONFIG_KEYS = {
    "docsDir",
    "bannedTerms",
    "bannedRegex",
    "externalLivingDocs",
    "checkCodeRefs",
    "maxAgentsLines",
    "maxClaudeLines",
    "maxRoadmapLines",
}

KNOWN_TEMPLATE_PLACEHOLDERS = {
    "PROJECT_NAME",
    "DATE",
    "VERIFY_DATE",
    "ONE_LINE_POSITIONING",
    "PROJECT_COMMANDS",
    "PROJECT_GUARDRAILS",
    "PRODUCT_PURPOSE_AND_AUDIENCE",
    "NON_GOALS",
    "HONEST_BOUNDARIES",
    "ENVIRONMENT_CONSTRAINTS",
    "PHASE_TITLE",
    "PHASE_GOAL",
    "PHASE_TASKS",
    "PHASE_ACCEPTANCE_GATES",
    "ROADMAP_MILESTONES",
    "DOMAIN_GLOSSARY",
    "CONTRACTS_INDEX",
    "CORE_INVARIANTS",
    "FEATURE_DOMAIN_NAME",
    "MODULE_SCOPE",
    "CORE_BEHAVIOR_AND_RULES",
    "EDGE_AND_ERROR_HANDLING",
    "ACCEPTANCE_CRITERIA",
    "TECH_STACK_TABLE",
    "PROJECT_CONVENTIONS",
    "DEFINITION_OF_DONE",
    "PURPOSE_AND_NON_GOALS",
    "TECH_AND_CONVENTIONS",
    "CONTRACTS_AND_BOUNDARIES",
    "CAPABILITIES_AND_AC",
}

PLACEHOLDER_RE = re.compile(r"(?<!\$)\{\{([A-Z][A-Z0-9_]*)\}\}")

PHASE_BODY_PATTERN = (
    r"(?:20\d{2}-Q[1-4]|20\d{2}-(?:0[1-9]|1[0-2])(?!-\d{2}(?![0-9]))|"
    r"(?:Iter|Phase|Sprint)-?\d+[a-z]?|[PMVSR]\d+[a-z]?)"
)
TBD_PHASE_RE = re.compile(rf"(?<![A-Za-z0-9_])TBD@({PHASE_BODY_PATTERN})(?![A-Za-z0-9_])", re.IGNORECASE)
PHASE_TOKEN_RE = re.compile(rf"^{PHASE_BODY_PATTERN}$", re.IGNORECASE)
ARCHIVED_PHASE_RE = re.compile(rf"^({PHASE_BODY_PATTERN})(?:[-_.\s]|$)", re.IGNORECASE)
YQ_RE = re.compile(r"^(20\d{2})-Q([1-4])$", re.IGNORECASE)
YM_RE = re.compile(r"^(20\d{2})-(0[1-9]|1[0-2])$")
NUM_SERIES_RE = re.compile(r"^([A-Za-z]+)-?(\d+)([a-z]?)$")

BACKTICK_PATH_RE = re.compile(r"`([^`\r\n]+)`")
INLINE_CODE_RE = re.compile(r"(`+)([^`\r\n]*?)\1")
MD_LINK_RE = re.compile(r"\[[^\]]*\]\(([^)\s]+)(?:\s+[\"'][^)]*[\"'])?\)")
FENCE_OPEN_RE = re.compile(r"^[ \t]*(`{3,}|~{3,})")
HTML_COMMENT_RE = re.compile(r"<!--.*?-->", re.DOTALL)
ASCII_WORD_RE = re.compile(r"[A-Za-z0-9_]")
LINE_SUFFIX_RE = re.compile(r":\d+(?:-\d+)?$")

PATCH_WALL_QUOTE_PATTERNS = (
    # Chinese blockquote revision / override banners
    re.compile(
        r"^\s*>\s*(?:\*\*|\[)?(?:\d{4}[-/.年]\d{1,2}(?:[-/.月]\d{1,2}日?)?\s*)?"
        r"(?:修订|更新|变更|补丁|推翻|废弃|改版|覆盖|作废|说明|注意)"
        r".*(?:推翻|替代|覆盖|作废|已废弃|不再适用|以此为准|以本节为准|以最新为准|以新方案为准|请忽略下文|覆盖下文|覆盖前文)",
        re.IGNORECASE,
    ),
    # Dated or versioned blockquote update banners (ZH / EN)
    re.compile(
        r"^\s*>\s*(?:\*\*|\[)?(?:"
        r"(?:20\d{2}[-/.年]\d{1,2}(?:[-/.月]\d{1,2}日?)?|v\d+(?:\.\d+)+)\s*"
        r"(?:修订|更新|变更|补丁|改版|(?:update|updated|revision|amendment|patch)\b)"
        r"|(?:修订|更新|变更|补丁|(?:update|updated|revision|amendment|patch)\b)\s*[\(\[（]?\s*"
        r"20\d{2}[-/.年]\d{1,2}(?:[-/.月]\d{1,2}日?)?"
        r")",
        re.IGNORECASE,
    ),
    # English blockquote override / supersede banners
    re.compile(
        r"^\s*>\s*(?:\*\*|\[)?(?:update|updated|revision|amendment|patch|notice|note|deprecated|superseded)\b"
        r".*(?:supersedes?|overrides?|replaces?|obsoletes?|deprecated|no longer applies|ignore below)",
        re.IGNORECASE,
    ),
)

PATCH_WALL_HEADING_RE = re.compile(
    r"^\s*#{1,4}\s*(?:\d+[.、)\s]+)?(?:"
    r"修订历史|修订记录|更新日志|更新记录|变更历史|变更记录|版本历史|版本记录|修改记录|改版记录"
    r"|(?:revision\s+history|change\s*log|version\s+history|document\s+history|update\s+log)\b"
    r")",
    re.IGNORECASE,
)

ROOT_DOC_FILES = {"AGENTS.md", "CLAUDE.md", "PRODUCT.md"}
BAD_PATH_CHARS = set("*<>{} ?:\"'|\t")
IGNORED_TOP_DIRS = {
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    "__pycache__",
    ".venv",
    "venv",
    ".mypy_cache",
    ".pytest_cache",
    ".ruff_cache",
    "dist",
    "build",
    "target",
}
EXTENSIONLESS_CODE_NAMES = {
    "Makefile",
    "Dockerfile",
    "Containerfile",
    "Jenkinsfile",
    "Procfile",
    "Justfile",
    "Rakefile",
    "Gemfile",
    "Vagrantfile",
    "BUILD",
    "WORKSPACE",
}
FILE_EXT_RE = re.compile(r"\.[A-Za-z0-9]{1,10}$")

PhaseKey = tuple[str, int, int | str]


def normalize_docs_dir(raw: str) -> str:
    """Validate and normalize --docs-dir (repo-relative POSIX path, default 'docs')."""
    cleaned = raw.strip().replace("\\", "/").strip("/")
    if not cleaned or cleaned == ".":
        raise ValueError("--docs-dir must be a non-empty subdirectory path (e.g. 'docs' or '.specs').")
    if Path(raw).is_absolute() or any(ch in BAD_PATH_CHARS for ch in cleaned):
        raise ValueError(f"Invalid --docs-dir value: {raw!r}")
    parts = Path(cleaned).parts
    if any(part in ("", ".", "..") for part in parts):
        raise ValueError(f"Invalid --docs-dir path traversal: {raw!r}")
    return "/".join(parts)


def strip_leading_dot_slash(raw: str) -> str:
    """Remove leading './' segments without stripping dotfile prefixes like '.specs/'."""
    out = raw
    while out.startswith("./"):
        out = out[2:]
    return out


def normalize_repo_rel_file(raw: str) -> str:
    """Validate and normalize a repo-relative file path from config."""
    cleaned = strip_leading_dot_slash(raw.strip().replace("\\", "/")).rstrip("/")
    if not cleaned or Path(raw).is_absolute() or any(ch in BAD_PATH_CHARS for ch in cleaned):
        raise ValueError(f"Invalid repo-relative file path: {raw!r}")
    parts = Path(cleaned).parts
    if any(part in ("", ".", "..") for part in parts):
        raise ValueError(f"Invalid path traversal in file path: {raw!r}")
    return "/".join(parts)


def strip_html_comments(text: str) -> str:
    """Replace HTML comment contents with spaces while preserving exact line numbers."""
    return HTML_COMMENT_RE.sub(lambda m: re.sub(r"[^\n]", " ", m.group(0)), text)


def classify_markdown_lines(text: str) -> list[tuple[int, str, bool]]:
    """Return (1-based line_no, line, is_prose) preserving line numbers.

    Prose lines have HTML comments replaced with spaces. Fenced code block lines
    are kept verbatim with is_prose=False.
    """
    lines = text.splitlines()
    if not lines:
        return []
    in_prose: list[bool] = []
    masked_prose: list[str] = []
    fence_char = ""
    fence_len = 0
    for line in lines:
        if not fence_char:
            m = FENCE_OPEN_RE.match(line)
            if m:
                marker = m.group(1)
                if marker[0] == "`" and "`" in line[m.end() :]:
                    in_prose.append(True)
                    masked_prose.append(line)
                    continue
                fence_char = marker[0]
                fence_len = len(marker)
                in_prose.append(False)
                masked_prose.append("")
                continue
            in_prose.append(True)
            masked_prose.append(line)
        else:
            in_prose.append(False)
            masked_prose.append("")
            stripped = line.strip()
            if len(stripped) >= fence_len and set(stripped) == {fence_char}:
                fence_char = ""
                fence_len = 0

    cleaned_prose = strip_html_comments("\n".join(masked_prose)).split("\n")
    result: list[tuple[int, str, bool]] = []
    for idx, (orig, prose_line, keep) in enumerate(zip(lines, cleaned_prose, in_prose), start=1):
        result.append((idx, prose_line if keep else orig, keep))
    return result


def strip_fenced_code(text: str) -> list[tuple[int, str]]:
    """Return (1-based line_no, line) outside fenced code blocks and HTML comments."""
    return [(lineno, line) for lineno, line, is_prose in classify_markdown_lines(text) if is_prose]


def strip_inline_code(line: str) -> str:
    """Remove inline backtick spans before scanning Markdown links or prose placeholders."""
    return INLINE_CODE_RE.sub("", line)


def normalize_concrete_doc_path(raw: str, docs_dir: str, extra_doc_paths: set[str] | None = None) -> str | None:
    """Return repo-relative doc path if raw looks like a concrete doc reference, else None."""
    candidate = raw.strip().split("#", 1)[0].split("?", 1)[0]
    if not candidate:
        return None
    if candidate.startswith(("http://", "https://", "mailto:", "tel:", "data:", "#")):
        return None
    if any(ch in BAD_PATH_CHARS for ch in candidate):
        return None
    if ".." in Path(candidate).parts:
        return None
    cleaned = strip_leading_dot_slash(candidate).rstrip("/")
    if (
        cleaned in ROOT_DOC_FILES
        or (extra_doc_paths and cleaned in extra_doc_paths)
        or cleaned == docs_dir
        or cleaned.startswith(f"{docs_dir}/")
    ):
        return cleaned
    return None


def extract_code_ref_candidate(raw: str, top_dirs: set[str], docs_dir: str) -> str | None:
    """Return repo-relative code/config path if raw looks like a concrete repo file/dir reference."""
    candidate = raw.strip().split("#", 1)[0].split("?", 1)[0]
    if not candidate:
        return None
    if candidate.startswith(("http://", "https://", "ws://", "wss://", "file://", "mailto:", "tel:", "data:", "#")):
        return None
    if candidate.startswith(("/", "~", "@")):
        return None
    candidate = LINE_SUFFIX_RE.sub("", candidate)
    if candidate.startswith("./"):
        candidate = candidate[2:]
    if not candidate or "/" not in candidate or "..." in candidate:
        return None
    if any(ch in BAD_PATH_CHARS for ch in candidate):
        return None
    parts = Path(candidate).parts
    if not parts or any(p in ("", ".", "..") for p in parts):
        return None
    cleaned = candidate.rstrip("/")
    if cleaned in ROOT_DOC_FILES or cleaned == docs_dir or cleaned.startswith(f"{docs_dir}/"):
        return None
    if parts[0] not in top_dirs:
        return None
    if candidate.endswith("/"):
        return cleaned
    name = parts[-1]
    if name in EXTENSIONLESS_CODE_NAMES or FILE_EXT_RE.search(name):
        return cleaned
    return None


def is_lite_repo(root: Path, docs_dir: str) -> bool:
    """Detect Lite layout (<docs-dir>/spec.md without Standard <docs-dir>/specs/ or PRODUCT.md)."""
    docs_root = root / docs_dir
    return (
        (docs_root / "spec.md").is_file()
        and not (docs_root / "specs").is_dir()
        and not (root / "PRODUCT.md").is_file()
    )


def parse_phase(token: str) -> PhaseKey | None:
    """Parse phase/iteration token into comparable (series, major, minor_or_sub)."""
    stripped = token.strip()
    if not PHASE_TOKEN_RE.match(stripped):
        return None
    m = YQ_RE.match(stripped)
    if m:
        return ("yq", int(m.group(1)), int(m.group(2)))
    m = YM_RE.match(stripped)
    if m:
        return ("ym", int(m.group(1)), int(m.group(2)))
    m = NUM_SERIES_RE.match(stripped)
    if m:
        prefix = m.group(1).lower()
        if prefix == "phase":
            prefix = "p"
        return (prefix, int(m.group(2)), m.group(3).lower())
    return None


def is_phase_due(marker_phase: PhaseKey, closed_phase: PhaseKey) -> bool:
    """Return True if a TBD@<marker_phase> must be resolved when <closed_phase> is closed."""
    m_series, m_major, m_minor = marker_phase
    c_series, c_major, c_minor = closed_phase
    if m_series != c_series:
        return False
    if m_series in ("yq", "ym"):
        return (m_major, int(m_minor)) <= (c_major, int(c_minor))
    if m_major < c_major:
        return True
    if m_major > c_major:
        return False
    c_sub = str(c_minor)
    m_sub = str(m_minor)
    if not c_sub:
        return True
    return bool(m_sub) and m_sub <= c_sub


def collect_archived_phases(root: Path, docs_dir: str) -> list[PhaseKey]:
    archive_dir = root / docs_dir / "plan" / "archive"
    if not archive_dir.is_dir():
        return []
    phases: list[PhaseKey] = []
    for entry in sorted(archive_dir.iterdir()):
        if not (entry.is_dir() or (entry.is_file() and entry.suffix.lower() == ".md")):
            continue
        m = ARCHIVED_PHASE_RE.match(entry.name)
        if m:
            parsed = parse_phase(m.group(1))
            if parsed is not None:
                phases.append(parsed)
    return phases


def compile_ban_term(term: str) -> re.Pattern[str]:
    """Compile a banned term with ASCII word boundaries on ASCII-word edges (CJK-safe)."""
    prefix = r"(?<![A-Za-z0-9_])" if ASCII_WORD_RE.match(term[0]) else ""
    suffix = r"(?![A-Za-z0-9_])" if ASCII_WORD_RE.match(term[-1]) else ""
    return re.compile(prefix + re.escape(term) + suffix, re.IGNORECASE)


def is_superseded_adr(rel_doc: str, text: str, docs_dir: str) -> bool:
    adr_prefix = f"{docs_dir}/adr/"
    adr_readme = f"{docs_dir}/adr/README.md"
    if not (rel_doc.startswith(adr_prefix) and rel_doc != adr_readme):
        return False
    header = "\n".join(text.splitlines()[:15])
    return "superseded" in header.lower()


def is_future_archive_target(rel_doc: str, target_rel: str, docs_dir: str) -> bool:
    """Exempt planned future archive destination (<docs-dir>/plan/archive/...) inside current-phase or changes/."""
    if not target_rel.startswith(f"{docs_dir}/plan/archive/"):
        return False
    return rel_doc == f"{docs_dir}/plan/current-phase.md" or rel_doc.startswith(f"{docs_dir}/plan/changes/")


def is_doc_target(
    doc: Path,
    resolved: Path,
    raw_href: str,
    root: Path,
    docs_dir: str,
    extra_doc_paths: set[str] | None = None,
) -> bool:
    """Return True if a Markdown link targets documentation (avoids false positives on planned src/ links or fn[T](x))."""
    if doc == root / docs_dir / "adr" / "README.md":
        return raw_href.lower().endswith(".md") or "/" in raw_href
    if not (raw_href.lower().endswith(".md") or raw_href.endswith("/") or "/" in raw_href):
        return False
    try:
        rel = resolved.relative_to(root).as_posix()
    except ValueError:
        return raw_href.lower().endswith(".md")
    return (
        rel in ROOT_DOC_FILES
        or (extra_doc_paths is not None and rel in extra_doc_paths)
        or rel == docs_dir
        or rel.startswith(f"{docs_dir}/")
        or rel.lower().endswith(".md")
    )


def collect_active_docs(root: Path, docs_dir: str, extra_doc_paths: list[str] | None = None) -> list[Path]:
    """Collect active (non-archive) docs-spec markdown files plus configured externalLivingDocs."""
    seen: set[Path] = set()
    files: list[Path] = []

    def add_file(p: Path) -> None:
        resolved = p.resolve()
        if p.is_file() and resolved not in seen:
            seen.add(resolved)
            files.append(p)

    for name in ("AGENTS.md", "PRODUCT.md"):
        add_file(root / name)

    docs_root = root / docs_dir
    archive_prefix = f"{docs_dir}/plan/archive/"
    if docs_root.is_dir():
        for p in sorted(docs_root.rglob("*.md")):
            rel = p.relative_to(root).as_posix()
            if rel.startswith(archive_prefix):
                continue
            add_file(p)

    for ext in extra_doc_paths or []:
        add_file(root / ext)

    return files


def collect_living_specs(root: Path, docs_dir: str, extra_doc_paths: list[str] | None = None) -> list[Path]:
    """Collect living spec files that must only describe current truth (exclude ADR & plan)."""
    seen: set[Path] = set()
    specs: list[Path] = []

    def add_file(p: Path) -> None:
        resolved = p.resolve()
        if p.is_file() and resolved not in seen:
            seen.add(resolved)
            specs.append(p)

    for name in ("AGENTS.md", "PRODUCT.md"):
        add_file(root / name)
    docs_root = root / docs_dir
    add_file(docs_root / "spec.md")
    specs_dir = docs_root / "specs"
    if specs_dir.is_dir():
        for p in sorted(specs_dir.rglob("*.md")):
            add_file(p)
    for ext in extra_doc_paths or []:
        add_file(root / ext)
    return specs


def load_json_config(path: Path, root: Path, fails: list[str], warns: list[str]) -> dict[str, object]:
    """Load and validate a .docs-spec.json config file."""
    rel = path.relative_to(root).as_posix()
    try:
        raw_text = path.read_text(encoding="utf-8-sig")
        data = json.loads(raw_text)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        fails.append(f"Invalid config file {rel}: {exc}")
        return {}
    if not isinstance(data, dict):
        fails.append(f"Config file {rel} must contain a JSON object")
        return {}
    unknown = sorted(set(data.keys()) - KNOWN_CONFIG_KEYS)
    if unknown:
        warns.append(f"Unknown key(s) in {rel}: {', '.join(unknown)}")
    return data


def read_str_list(cfg: dict[str, object], key: str, cfg_rel: str, fails: list[str]) -> list[str]:
    val = cfg.get(key)
    if val is None:
        return []
    if not isinstance(val, list) or not all(isinstance(x, str) for x in val):
        fails.append(f"Config '{key}' in {cfg_rel} must be a list of strings")
        return []
    return [x.strip() for x in val if x.strip()]


def read_optional_int(cfg: dict[str, object], key: str, cfg_rel: str, fails: list[str]) -> int | None:
    val = cfg.get(key)
    if val is None:
        return None
    if isinstance(val, bool) or not isinstance(val, int) or val <= 0:
        fails.append(f"Config '{key}' in {cfg_rel} must be a positive integer")
        return None
    return val


def has_generic_feature_route(agents_text: str, docs_dir: str) -> bool:
    """Return True if AGENTS.md contains a generic feature-*.md / feature-<...>.md routing pattern."""
    escaped = re.escape(docs_dir)
    pattern = re.compile(rf"{escaped}/specs/feature-(?:\*|<[^>\r\n]+>)\.md")
    for _lineno, line in strip_fenced_code(agents_text):
        if pattern.search(line):
            return True
    return False


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Mechanical doc-gate linter for docs-spec repositories.")
    parser.add_argument("--root", "-r", default=".", help="Repository root directory (default: .)")
    parser.add_argument(
        "--docs-dir",
        default=None,
        help="Repo-relative directory for spec/plan/adr docs (defaults to .docs-spec.json 'docsDir' or 'docs')",
    )
    parser.add_argument(
        "--max-agents-lines",
        type=int,
        default=None,
        help="Max allowed lines for AGENTS.md (default: 100 for Lite, 150 for Standard)",
    )
    parser.add_argument(
        "--max-claude-lines",
        type=int,
        default=None,
        help="Max allowed lines for CLAUDE.md when extra Claude-specific lines exist (default: 20)",
    )
    parser.add_argument(
        "--max-roadmap-lines",
        type=int,
        default=None,
        help="Max recommended lines for ROADMAP.md (default: 150)",
    )
    parser.add_argument(
        "--phase",
        default="",
        help="Current/closing phase or iteration (e.g. P0, P3a, Iter-01, M1, 2026-Q4); any due TBD@<phase> fails",
    )
    parser.add_argument(
        "--ban",
        action="append",
        default=[],
        help="Deprecated term that must have 0 occurrences in living specs (ASCII word-boundary aware; repeatable or comma-separated)",
    )
    parser.add_argument(
        "--ban-regex",
        action="append",
        default=[],
        help="Deprecated regex pattern that must have 0 matches in living specs (repeatable, case-insensitive)",
    )
    parser.add_argument(
        "--check-code-refs",
        action="store_true",
        help="Verify concrete repo code/config paths referenced in living specs exist on disk (also configurable via checkCodeRefs)",
    )
    parser.add_argument("--allow-placeholders", action="store_true", help="Skip unresolved {{...}} placeholder check")
    parser.add_argument("--strict-warnings", action="store_true", help="Fail with non-zero exit code if warnings exist")
    args = parser.parse_args(argv)

    root = Path(args.root).resolve()
    fails: list[str] = []
    warns: list[str] = []
    passes: list[str] = []

    # 0. Load optional project config (.docs-spec.json at root, or fallback inside <docs-dir>/)
    config: dict[str, object] = {}
    config_rel: str | None = None
    root_cfg_path = root / CONFIG_FILENAME
    if root_cfg_path.is_file():
        config = load_json_config(root_cfg_path, root, fails, warns)
        config_rel = CONFIG_FILENAME

    raw_docs_dir: str | None = args.docs_dir
    if raw_docs_dir is None:
        cfg_docs_dir = config.get("docsDir")
        if cfg_docs_dir is not None:
            if isinstance(cfg_docs_dir, str):
                raw_docs_dir = cfg_docs_dir
            else:
                fails.append(f"Config 'docsDir' in {CONFIG_FILENAME} must be a string")
    if raw_docs_dir is None:
        raw_docs_dir = "docs"

    try:
        docs_dir = normalize_docs_dir(raw_docs_dir)
    except ValueError as exc:
        if args.docs_dir is not None:
            parser.error(str(exc))
        fails.append(f"Invalid 'docsDir' in {CONFIG_FILENAME}: {exc}")
        docs_dir = "docs"

    if config_rel is None:
        nested_cfg_path = root / docs_dir / CONFIG_FILENAME
        if nested_cfg_path.is_file():
            config = load_json_config(nested_cfg_path, root, fails, warns)
            config_rel = f"{docs_dir}/{CONFIG_FILENAME}"

    if config_rel is not None:
        passes.append(f"Loaded project config: {config_rel}")

    closed_phase: PhaseKey | None = None
    if args.phase.strip():
        closed_phase = parse_phase(args.phase.strip())
        if closed_phase is None:
            parser.error(
                f"Invalid --phase value {args.phase!r}; expected format like P0, P3a, Iter-01, M1, Sprint-2, 2026-Q4, or 2026-11."
            )

    # Validate configured externalLivingDocs
    external_living_docs: list[str] = []
    if config_rel is not None:
        for raw_ext in read_str_list(config, "externalLivingDocs", config_rel, fails):
            try:
                norm_ext = normalize_repo_rel_file(raw_ext)
            except ValueError as exc:
                fails.append(f"Invalid 'externalLivingDocs' entry in {config_rel}: {exc}")
                continue
            if not (root / norm_ext).is_file():
                fails.append(f"Configured externalLivingDoc not found: {norm_ext}")
            else:
                external_living_docs.append(norm_ext)
    extra_doc_set = set(external_living_docs)

    # Merge banned terms / regex from CLI + config
    ban_matchers: list[tuple[str, re.Pattern[str]]] = []
    seen_ban_terms: set[str] = set()
    all_ban_inputs = list(args.ban)
    if config_rel is not None:
        all_ban_inputs.extend(read_str_list(config, "bannedTerms", config_rel, fails))
    for item in all_ban_inputs:
        for part in item.split(","):
            term = part.strip()
            if term and term.lower() not in seen_ban_terms:
                seen_ban_terms.add(term.lower())
                ban_matchers.append((term, compile_ban_term(term)))

    all_ban_regex = list(args.ban_regex)
    if config_rel is not None:
        all_ban_regex.extend(read_str_list(config, "bannedRegex", config_rel, fails))
    seen_ban_regex: set[str] = set()
    for pattern_str in all_ban_regex:
        if not pattern_str or pattern_str in seen_ban_regex:
            continue
        seen_ban_regex.add(pattern_str)
        try:
            ban_matchers.append((f"/{pattern_str}/", re.compile(pattern_str, re.IGNORECASE)))
        except re.error as exc:
            if pattern_str in args.ban_regex:
                parser.error(f"Invalid --ban-regex pattern {pattern_str!r}: {exc}")
            fails.append(f"Invalid 'bannedRegex' pattern {pattern_str!r} in {config_rel}: {exc}")

    cfg_check_code_refs = False
    if config_rel is not None and "checkCodeRefs" in config:
        val = config.get("checkCodeRefs")
        if isinstance(val, bool):
            cfg_check_code_refs = val
        else:
            fails.append(f"Config 'checkCodeRefs' in {config_rel} must be a boolean")
    check_code_refs = bool(args.check_code_refs or cfg_check_code_refs)

    cfg_max_agents = read_optional_int(config, "maxAgentsLines", config_rel, fails) if config_rel else None
    cfg_max_claude = read_optional_int(config, "maxClaudeLines", config_rel, fails) if config_rel else None
    cfg_max_roadmap = read_optional_int(config, "maxRoadmapLines", config_rel, fails) if config_rel else None

    max_claude_lines = args.max_claude_lines if args.max_claude_lines is not None else (cfg_max_claude or 20)
    max_roadmap_lines = args.max_roadmap_lines if args.max_roadmap_lines is not None else (cfg_max_roadmap or 150)

    text_cache: dict[Path, str | None] = {}
    decode_errors_reported: set[Path] = set()

    def read_doc(path: Path) -> str | None:
        if path in text_cache:
            return text_cache[path]
        try:
            content = path.read_text(encoding="utf-8-sig")
            text_cache[path] = content
            return content
        except UnicodeDecodeError as exc:
            text_cache[path] = None
            if path not in decode_errors_reported:
                decode_errors_reported.add(path)
                rel = path.relative_to(root).as_posix()
                fails.append(f"Invalid UTF-8 encoding in {rel}: {exc}")
            return None

    # Verify docs_dir exists to prevent silent false-pass when custom --docs-dir is forgotten
    docs_root = root / docs_dir
    if not docs_root.is_dir():
        fails.append(
            f"Docs directory not found: {docs_dir}/ (pass --docs-dir or set 'docsDir' in {CONFIG_FILENAME})"
        )

    lite_mode = is_lite_repo(root, docs_dir)
    mode_tag = "Lite" if lite_mode else "Standard"
    default_agents_limit = 100 if lite_mode else 150
    max_agents_lines = (
        args.max_agents_lines
        if args.max_agents_lines is not None
        else (cfg_max_agents if cfg_max_agents is not None else default_agents_limit)
    )

    # 1. AGENTS.md existence and line budget
    agents_md = root / "AGENTS.md"
    agents_text: str | None = None
    if not agents_md.is_file():
        fails.append("Missing required entrypoint: AGENTS.md")
    else:
        agents_text = read_doc(agents_md)
        if agents_text is not None:
            line_count = len(agents_text.splitlines())
            if line_count > max_agents_lines:
                fails.append(f"AGENTS.md has {line_count} lines (limit: {max_agents_lines} for {mode_tag})")
            else:
                passes.append(f"AGENTS.md line budget OK ({line_count}/{max_agents_lines}, {mode_tag})")

    # 2. CLAUDE.md delegation & multi-entry drift detection
    claude_md = root / "CLAUDE.md"
    if claude_md.is_file():
        claude_text = read_doc(claude_md)
        if claude_text is not None:
            claude_lines = claude_text.splitlines()
            non_empty = [line.strip() for line in claude_lines if line.strip()]
            if not non_empty or non_empty[0] != "@AGENTS.md":
                first_preview = non_empty[0][:60] if non_empty else ""
                fails.append(f"CLAUDE.md must begin with '@AGENTS.md' (found: {first_preview!r})")
            elif len(non_empty) == 1:
                passes.append("CLAUDE.md cleanly delegates to @AGENTS.md")
            elif len(claude_lines) <= max_claude_lines:
                warns.append(
                    f"CLAUDE.md has {len(claude_lines)} lines beyond '@AGENTS.md' "
                    f"(keep strictly Claude-specific and <= {max_claude_lines} lines to avoid rule drift)"
                )
            else:
                fails.append(
                    f"CLAUDE.md has {len(claude_lines)} lines (limit: {max_claude_lines}; "
                    "move shared project rules into AGENTS.md)"
                )
    else:
        warns.append("CLAUDE.md not found (create single-line '@AGENTS.md' if Claude Code is used)")

    extra_entries = []
    for rel in ("GEMINI.md", ".cursorrules", ".windsurfrules", ".clinerules", ".github/copilot-instructions.md"):
        if (root / rel).is_file():
            extra_entries.append(rel)
    if (root / ".cursor" / "rules").is_dir():
        extra_entries.append(".cursor/rules/")
    if extra_entries:
        warns.append("Additional agent rule entrypoints present (check for rule drift): " + ", ".join(extra_entries))

    # 3. Unresolved {{...}} placeholders & deferred TBD@<phase> markers across active docs
    active_docs = collect_active_docs(root, docs_dir, external_living_docs)
    if not args.allow_placeholders:
        placeholder_hits: list[str] = []
        for doc in active_docs:
            text = read_doc(doc)
            if text is None:
                continue
            rel = doc.relative_to(root).as_posix()
            for lineno, line, is_prose in classify_markdown_lines(text):
                found: list[str] = []
                if is_prose:
                    # Any {{UPPER_CASE}} in prose outside inline code spans
                    for m in PLACEHOLDER_RE.finditer(strip_inline_code(line)):
                        found.append(f"{{{{{m.group(1)}}}}}")
                    # Inside inline code spans, only flag known docs-spec template placeholders
                    for code_m in INLINE_CODE_RE.finditer(line):
                        for m in PLACEHOLDER_RE.finditer(code_m.group(2)):
                            if m.group(1) in KNOWN_TEMPLATE_PLACEHOLDERS:
                                found.append(f"{{{{{m.group(1)}}}}}")
                else:
                    # Inside fenced code blocks, only flag known docs-spec template placeholders (e.g. {{PROJECT_COMMANDS}})
                    for m in PLACEHOLDER_RE.finditer(line):
                        if m.group(1) in KNOWN_TEMPLATE_PLACEHOLDERS:
                            found.append(f"{{{{{m.group(1)}}}}}")
                if found:
                    placeholder_hits.append(f"{rel}:{lineno} ({', '.join(found)})")
        if placeholder_hits:
            sample = ", ".join(placeholder_hits[:8])
            suffix = f" (+{len(placeholder_hits) - 8} more)" if len(placeholder_hits) > 8 else ""
            fails.append(f"Unresolved placeholders found: {sample}{suffix}")
        else:
            passes.append(f"Zero unresolved {{{{...}}}} placeholders across {len(active_docs)} active doc(s)")

    closed_phases = collect_archived_phases(root, docs_dir)
    if closed_phase is not None:
        closed_phases.append(closed_phase)

    due_tbd_hits: list[str] = []
    pending_tbd_hits: list[str] = []
    for doc in active_docs:
        text = read_doc(doc)
        if text is None:
            continue
        rel = doc.relative_to(root).as_posix()
        for lineno, line in enumerate(strip_html_comments(text).splitlines(), start=1):
            for m in TBD_PHASE_RE.finditer(line):
                phase_label = m.group(1)
                parsed = parse_phase(phase_label)
                if parsed is None:
                    continue
                hit = f"{rel}:{lineno} (TBD@{phase_label})"
                if any(is_phase_due(parsed, cp) for cp in closed_phases):
                    due_tbd_hits.append(hit)
                else:
                    pending_tbd_hits.append(hit)
    if due_tbd_hits:
        sample = ", ".join(due_tbd_hits[:8])
        suffix = f" (+{len(due_tbd_hits) - 8} more)" if len(due_tbd_hits) > 8 else ""
        fails.append(f"Overdue/due TBD@<phase> marker(s) must be resolved: {sample}{suffix}")
    if pending_tbd_hits:
        sample = ", ".join(pending_tbd_hits[:8])
        suffix = f" (+{len(pending_tbd_hits) - 8} more)" if len(pending_tbd_hits) > 8 else ""
        warns.append(f"Deferred TBD@<phase> marker(s) pending future phase: {sample}{suffix}")

    # 4. Leftover *-template.md files
    leftover_templates: list[str] = []
    for subdir in (f"{docs_dir}/specs", f"{docs_dir}/adr", f"{docs_dir}/plan/changes"):
        d = root / subdir
        if d.is_dir():
            for p in sorted(d.rglob("*-template.md")):
                leftover_templates.append(p.relative_to(root).as_posix())
    if leftover_templates:
        fails.append("Leftover template file(s) should be replaced or removed: " + ", ".join(leftover_templates))
    else:
        passes.append(f"No leftover *-template.md files in {docs_dir}/specs/, {docs_dir}/adr/, or {docs_dir}/plan/changes/")

    # 5. Cross-document reference & Markdown link verification + reachability graph
    broken_refs: list[str] = []
    checked_ref_docs = 0
    doc_edges: dict[str, set[str]] = {}
    adr_prefix = f"{docs_dir}/adr/"
    adr_readme_rel = f"{docs_dir}/adr/README.md"
    for doc in active_docs:
        text = read_doc(doc)
        if text is None:
            continue
        rel_doc = doc.relative_to(root).as_posix()
        if is_superseded_adr(rel_doc, text, docs_dir):
            continue
        checked_ref_docs += 1
        is_individual_adr = rel_doc.startswith(adr_prefix) and rel_doc != adr_readme_rel
        edges = doc_edges.setdefault(rel_doc, set())

        for lineno, line in strip_fenced_code(text):
            # 5a. Concrete repo-relative doc paths in backticks (skip historical individual ADRs)
            if not is_individual_adr:
                for match in BACKTICK_PATH_RE.finditer(line):
                    raw = match.group(1)
                    norm = normalize_concrete_doc_path(raw, docs_dir, extra_doc_set)
                    if norm is None or is_future_archive_target(rel_doc, norm, docs_dir):
                        continue
                    target_path = root / norm
                    if not target_path.exists():
                        broken_refs.append(f"{rel_doc}:{lineno} -> `{raw}`")
                    elif target_path.is_file():
                        edges.add(norm)

            # 5b. Local Markdown doc links (strip inline code spans first)
            clean_line = strip_inline_code(line)
            for match in MD_LINK_RE.finditer(clean_line):
                raw_href = match.group(1)
                href = raw_href.split("#", 1)[0].split("?", 1)[0]
                if not href or href.startswith(("http://", "https://", "mailto:", "tel:", "data:", "#")):
                    continue
                if any(ch in BAD_PATH_CHARS for ch in href):
                    continue
                resolved = (root / href.lstrip("/")).resolve() if href.startswith("/") else (doc.parent / href).resolve()
                if not is_doc_target(doc, resolved, href, root, docs_dir, extra_doc_set):
                    continue
                try:
                    target_rel = resolved.relative_to(root).as_posix()
                except ValueError:
                    target_rel = ""
                if target_rel and is_future_archive_target(rel_doc, target_rel, docs_dir):
                    continue
                if not resolved.exists():
                    broken_refs.append(f"{rel_doc}:{lineno} -> ({raw_href})")
                elif target_rel and resolved.is_file():
                    edges.add(target_rel)

    if broken_refs:
        sample = ", ".join(broken_refs[:10])
        suffix = f" (+{len(broken_refs) - 10} more)" if len(broken_refs) > 10 else ""
        fails.append(f"Broken doc reference(s): {sample}{suffix}")
    else:
        passes.append(f"All doc references and Markdown links resolve across {checked_ref_docs} active doc(s)")

    # 5c. Bidirectional reachability (orphan specs & unrouted externalLivingDocs)
    living_specs = collect_living_specs(root, docs_dir, external_living_docs)
    living_spec_rels = {p.relative_to(root).as_posix() for p in living_specs}
    if agents_text is not None:
        reachable: set[str] = {"AGENTS.md"}
        queue: deque[str] = deque(["AGENTS.md"])
        while queue:
            curr = queue.popleft()
            for nxt in doc_edges.get(curr, set()):
                if nxt not in reachable and nxt in living_spec_rels:
                    reachable.add(nxt)
                    queue.append(nxt)

        generic_feature_route = has_generic_feature_route(agents_text, docs_dir)
        orphan_specs: list[str] = []
        generic_only_features: list[str] = []
        unrouted_external: list[str] = []

        specs_dir = root / docs_dir / "specs"
        checked_specs_count = 0
        if specs_dir.is_dir():
            for p in sorted(specs_dir.rglob("*.md")):
                if p.name.endswith("-template.md"):
                    continue
                checked_specs_count += 1
                rel = p.relative_to(root).as_posix()
                if rel in reachable:
                    continue
                if p.name.startswith("feature-") and generic_feature_route:
                    generic_only_features.append(rel)
                else:
                    orphan_specs.append(rel)

        for ext_rel in external_living_docs:
            checked_specs_count += 1
            if ext_rel not in reachable:
                unrouted_external.append(ext_rel)

        if orphan_specs:
            warns.append("Orphan living spec(s) not reachable from AGENTS.md: " + ", ".join(orphan_specs))
        if generic_only_features:
            warns.append(
                "Feature spec(s) matched only by generic pattern in AGENTS.md (list explicitly for reliable routing): "
                + ", ".join(generic_only_features)
            )
        if unrouted_external:
            warns.append("Configured externalLivingDoc(s) not referenced in AGENTS.md: " + ", ".join(unrouted_external))
        if checked_specs_count > 0 and not (orphan_specs or generic_only_features or unrouted_external):
            passes.append(f"All {checked_specs_count} living spec(s) explicitly reachable from AGENTS.md")

    # 5d. ADR index completeness (<docs-dir>/adr/README.md)
    adr_dir = root / docs_dir / "adr"
    if adr_dir.is_dir():
        adr_files = [
            p
            for p in sorted(adr_dir.glob("*.md"))
            if p.name != "README.md" and not p.name.endswith("-template.md")
        ]
        if adr_files:
            adr_readme = adr_dir / "README.md"
            if not adr_readme.is_file():
                warns.append(f"ADR file(s) exist without {docs_dir}/adr/README.md index")
            else:
                adr_readme_text = read_doc(adr_readme)
                if adr_readme_text is not None:
                    stripped_readme = strip_html_comments(adr_readme_text)
                    unindexed = [p.name for p in adr_files if p.name not in stripped_readme]
                    if unindexed:
                        warns.append(
                            f"Unindexed ADR(s) missing from {docs_dir}/adr/README.md: " + ", ".join(unindexed)
                        )
                    else:
                        passes.append(f"All {len(adr_files)} ADR(s) indexed in {docs_dir}/adr/README.md")

    # 5e. Active parallel change proposals status (Pattern 7 — OpenSpec-style changes/)
    changes_dir = root / docs_dir / "plan" / "changes"
    if changes_dir.is_dir():
        active_changes = sorted(
            d.name for d in changes_dir.iterdir() if d.is_dir() and any(d.rglob("*.md"))
        )
        if active_changes:
            passes.append(f"Active parallel change proposal(s) checked: {', '.join(active_changes)}")

    # 6. Anti-rot checks on living specs (patch-wall / changelog warning + banned terms)
    patch_wall_hits: list[str] = []
    for spec in living_specs:
        text = read_doc(spec)
        if text is None:
            continue
        rel = spec.relative_to(root).as_posix()
        for lineno, line in strip_fenced_code(text):
            if lineno <= 40 and any(pat.search(line) for pat in PATCH_WALL_QUOTE_PATTERNS):
                patch_wall_hits.append(f"{rel}:{lineno}")
            elif PATCH_WALL_HEADING_RE.search(line):
                patch_wall_hits.append(f"{rel}:{lineno}")
    if patch_wall_hits:
        sample = ", ".join(patch_wall_hits[:8])
        suffix = f" (+{len(patch_wall_hits) - 8} more)" if len(patch_wall_hits) > 8 else ""
        warns.append(f"Possible revision patch wall / changelog detected in living specs: {sample}{suffix}")

    if ban_matchers:
        ban_hits: list[str] = []
        for spec in living_specs:
            text = read_doc(spec)
            if text is None:
                continue
            rel = spec.relative_to(root).as_posix()
            for lineno, line in enumerate(text.splitlines(), start=1):
                for label, pattern in ban_matchers:
                    if pattern.search(line):
                        ban_hits.append(f"{rel}:{lineno} matched '{label}'")
        if ban_hits:
            sample = ", ".join(ban_hits[:8])
            suffix = f" (+{len(ban_hits) - 8} more)" if len(ban_hits) > 8 else ""
            fails.append(f"Deprecated term residual(s) in living specs: {sample}{suffix}")
        else:
            labels = [label for label, _ in ban_matchers]
            passes.append(f"Zero deprecated term residuals for {labels}")

    # 6b. Optional code/config reference drift detection (--check-code-refs / checkCodeRefs)
    if check_code_refs:
        top_dirs = {
            entry.name
            for entry in root.iterdir()
            if entry.is_dir() and entry.name not in IGNORED_TOP_DIRS
        }
        broken_code_refs: list[str] = []
        checked_code_refs = 0
        for spec in living_specs:
            text = read_doc(spec)
            if text is None:
                continue
            rel_spec = spec.relative_to(root).as_posix()
            for lineno, line in strip_fenced_code(text):
                if TBD_PHASE_RE.search(line):
                    continue
                for match in BACKTICK_PATH_RE.finditer(line):
                    raw = match.group(1)
                    cand = extract_code_ref_candidate(raw, top_dirs, docs_dir)
                    if cand is None:
                        continue
                    checked_code_refs += 1
                    if not (root / cand).exists():
                        broken_code_refs.append(f"{rel_spec}:{lineno} -> `{raw}`")
                clean_line = strip_inline_code(line)
                for match in MD_LINK_RE.finditer(clean_line):
                    raw_href = match.group(1)
                    cand = extract_code_ref_candidate(raw_href, top_dirs, docs_dir)
                    if cand is None:
                        continue
                    checked_code_refs += 1
                    if not (root / cand).exists():
                        broken_code_refs.append(f"{rel_spec}:{lineno} -> ({raw_href})")
        if broken_code_refs:
            sample = ", ".join(broken_code_refs[:10])
            suffix = f" (+{len(broken_code_refs) - 10} more)" if len(broken_code_refs) > 10 else ""
            fails.append(f"Broken code reference(s) in living specs: {sample}{suffix}")
        else:
            passes.append(f"All code references in living specs resolve ({checked_code_refs} checked)")

    # 7. ROADMAP.md line budget
    roadmap = root / docs_dir / "plan" / "ROADMAP.md"
    if roadmap.is_file():
        roadmap_text = read_doc(roadmap)
        if roadmap_text is not None:
            roadmap_lines = len(roadmap_text.splitlines())
            if roadmap_lines > max_roadmap_lines:
                warns.append(
                    f"{docs_dir}/plan/ROADMAP.md has {roadmap_lines} lines (recommended <= {max_roadmap_lines})"
                )
            else:
                passes.append(f"ROADMAP.md line budget OK ({roadmap_lines}/{max_roadmap_lines})")

    # Report
    print(f"docs-spec check report for: {root}")
    for msg in passes:
        print(f"  [PASS] {msg}")
    for msg in warns:
        print(f"  [WARN] {msg}")
    for msg in fails:
        print(f"  [FAIL] {msg}")

    if fails or (args.strict_warnings and warns):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
