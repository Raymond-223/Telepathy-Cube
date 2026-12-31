#!/usr/bin/env python3
"""Cross-module parameter consistency & path portability checker for Telepathy-Cube.

Verifies that mechanical CAD metrics, C++ core config, unit tests, Web showcases,
and documentation agree on shared Route A limits, and that no hardcoded local
absolute paths remain in repo scripts, JSON metrics, or docs.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ABS_PATH_RE = re.compile(r"[A-Za-z]:[/\\]{1,2}(Users|Blender|Downloads|Program)")


def read_text(rel: str) -> str:
    return (REPO_ROOT / rel).read_text(encoding="utf-8")


def must_match(rel: str, pattern: str, label: str) -> re.Match[str]:
    m = re.search(pattern, read_text(rel), re.MULTILINE)
    if not m:
        raise AssertionError(f"Missing {label} in {rel} (pattern={pattern!r})")
    return m


def main() -> int:
    errors: list[str] = []

    cad = json.loads(read_text("evt/cad/cad_metrics.json"))
    p = cad["parameters"]
    cad_pitch_min = float(p["pitch_soft_min"])
    cad_pitch_max = float(p["pitch_soft_max"])
    cad_yaw_max = float(p["yaw_soft_max"])
    print(f"[CAD]  Pitch=[{cad_pitch_min}, +{cad_pitch_max}] deg  Yaw=±{cad_yaw_max} deg")

    # 1. C++ config.h
    cfg_pmin = float(must_match("libs/pet_core/include/pet/config.h", r"kPitchSoftMinDeg\s*=\s*([-\d.]+)f", "kPitchSoftMinDeg").group(1))
    cfg_pmax = float(must_match("libs/pet_core/include/pet/config.h", r"kPitchSoftMaxDeg\s*=\s*([-\d.]+)f", "kPitchSoftMaxDeg").group(1))
    cfg_ymax = float(must_match("libs/pet_core/include/pet/config.h", r"kYawSoftMaxDeg\s*=\s*([-\d.]+)f", "kYawSoftMaxDeg").group(1))
    cfg_w = int(must_match("libs/pet_core/include/pet/config.h", r"kScreenWidth\s*=\s*(\d+)", "kScreenWidth").group(1))
    cfg_h = int(must_match("libs/pet_core/include/pet/config.h", r"kScreenHeight\s*=\s*(\d+)", "kScreenHeight").group(1))
    print(f"[C++]  Pitch=[{cfg_pmin}, +{cfg_pmax}] deg  Yaw=±{cfg_ymax} deg  Screen={cfg_w}x{cfg_h}")

    if (cfg_pmin, cfg_pmax, cfg_ymax) != (cad_pitch_min, cad_pitch_max, cad_yaw_max):
        errors.append(f"C++ config.h limits ({cfg_pmin}, {cfg_pmax}, {cfg_ymax}) != CAD ({cad_pitch_min}, {cad_pitch_max}, {cad_yaw_max})")
    if (cfg_w, cfg_h) != (466, 466):
        errors.append(f"C++ screen {cfg_w}x{cfg_h} != 466x466")

    # 2. Unit test assertion matches config.h & CAD
    test_pmax = float(must_match("tests/test_pet_core.cpp", r"EXPECT_NEAR\(pet::cfg::kPitchSoftMaxDeg,\s*([-\d.]+)f", "test pitch max").group(1))
    print(f"[TEST] kPitchSoftMaxDeg expected=+{test_pmax} deg")
    if test_pmax != cad_pitch_max:
        errors.append(f"tests/test_pet_core.cpp expects +{test_pmax} != CAD +{cad_pitch_max}")

    # 3. Web showcases
    for js_rel in (
        "showcases/twin_studio/js/constants.js",
        "showcases/interior_showcase/js/constants.js",
    ):
        wpmin = float(must_match(js_rel, r"pitchSoftMin:\s*([-\d.]+)", "pitchSoftMin").group(1))
        wpmax = float(must_match(js_rel, r"pitchSoftMax:\s*([-\d.]+)", "pitchSoftMax").group(1))
        wymax = float(must_match(js_rel, r"yawSoftMax:\s*([-\d.]+)", "yawSoftMax").group(1))
        print(f"[WEB]  {js_rel}: Pitch=[{wpmin}, +{wpmax}] deg  Yaw=±{wymax} deg")
        if (wpmin, wpmax, wymax) != (cad_pitch_min, cad_pitch_max, cad_yaw_max):
            errors.append(f"{js_rel} limits ({wpmin}, {wpmax}, {wymax}) != CAD ({cad_pitch_min}, {cad_pitch_max}, {cad_yaw_max})")

    meta = json.loads(read_text("showcases/interior_showcase/assets/cube_meta.json"))
    mpmin, mpmax = [float(x) for x in meta["pitchLimitsDeg"]]
    mymin, mymax = [float(x) for x in meta["yawLimitsDeg"]]
    print(f"[META] cube_meta.json: Pitch=[{mpmin}, +{mpmax}] deg  Yaw=[{mymin}, +{mymax}] deg")
    if (mpmin, mpmax, mymax) != (cad_pitch_min, cad_pitch_max, cad_yaw_max):
        errors.append(f"cube_meta.json limits ({mpmin}, {mpmax}, {mymax}) != CAD")

    # 4. Key docs agree on +22° and 466x466
    for doc_rel in ("README.md", "docs/ARCHITECTURE.md", "docs/HARDWARE_DFM.md"):
        txt = read_text(doc_rel)
        if "+25°" in txt or "480×480" in txt or "480x480" in txt:
            errors.append(f"{doc_rel} still contains stale +25° or 480x480 spec")
        if "+22" not in txt:
            errors.append(f"{doc_rel} missing +22° pitch limit")

    # 5. Hardcoded absolute local path check across entire repo
    skip_dirs = {".git", "__pycache__", "node_modules"}
    exts = {".py", ".js", ".mjs", ".json", ".md", ".html", ".cpp", ".h", ".txt"}
    abs_hits: list[str] = []
    for path in sorted(REPO_ROOT.rglob("*")):
        if not path.is_file() or any(part in skip_dirs for part in path.parts):
            continue
        if path.name == "package-lock.json" or path.suffix.lower() not in exts:
            continue
        for idx, line in enumerate(path.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
            if ABS_PATH_RE.search(line):
                abs_hits.append(f"{path.relative_to(REPO_ROOT).as_posix()}:{idx}")
    print(f"[PATH] Hardcoded local absolute paths: {len(abs_hits)}")
    if abs_hits:
        errors.append(f"Found hardcoded paths: {abs_hits[:10]}")

    if errors:
        print("\nFAIL:")
        for e in errors:
            print("  -", e)
        return 1
    print("\nPASS: All cross-module limits & path portability checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
