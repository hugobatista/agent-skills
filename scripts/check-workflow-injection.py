#!/usr/bin/env python3
"""Fail if a workflow interpolates untrusted context inside a run block."""

from __future__ import annotations

import re
import sys
from pathlib import Path

_BAD = re.compile(
    r"\$\{\{\s*("
    r"inputs\.|"
    r"github\.event\.|"
    r"steps\.[^.]+\.outputs\.|"
    r"github\.head_ref"
    r")"
)
_RUN = re.compile(r"^(\s*)run:\s*(.*)$")


def check(path: Path) -> list[tuple[int, str]]:
    lines = path.read_text(encoding="utf-8").splitlines()
    errors: list[tuple[int, str]] = []
    i = 0
    while i < len(lines):
        match = _RUN.match(lines[i])
        if not match:
            i += 1
            continue
        indent = len(match.group(1))
        inline = match.group(2).strip()
        if inline and not inline.startswith(("|", ">")):
            if _BAD.search(inline):
                errors.append((i + 1, inline))
            i += 1
            continue
        i += 1
        while i < len(lines):
            line = lines[i]
            stripped = line.strip()
            if stripped and len(line) - len(line.lstrip()) <= indent:
                break
            if _BAD.search(line):
                errors.append((i + 1, stripped))
            i += 1
    return errors


def main(argv: list[str]) -> int:
    status = 0
    for name in argv:
        for line, text in check(Path(name)):
            print(f"{name}:{line}: unsafe expression in run: {text}")
            status = 1
    return status


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
