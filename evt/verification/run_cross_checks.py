#!/usr/bin/env python3
"""Independent Adversarial Cross-Check Suite for Telepathy-Cube (Route A).

By default reads cad/, ee/, firmware/, dfm/, repo/, evt_check/ without modifying them.
Outputs structured verification results to evt/verification/cross_check_results.json.
The explicit --rerun-dfm option also regenerates the owner-provided DFM metrics.
"""

from __future__ import annotations

import csv
import argparse
import hashlib
import json
import math
import os
import re
import struct
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path
from datetime import datetime, timezone
from typing import Any

import numpy as np

EVT = Path(__file__).resolve().parents[1]
ROOT = EVT.parent
OUT_DIR = EVT / "verification"
CAD_DIR = EVT / "cad"
EE_DIR = EVT / "ee"
FW_DIR = EVT / "firmware"
DFM_DIR = EVT / "dfm"
REPO_DIR = (ROOT / "repo") if (ROOT / "repo").is_dir() else ROOT


def file_digest(path: Path) -> dict[str, Any]:
    return {
        "path": path.relative_to(ROOT).as_posix(),
        "size_bytes": path.stat().st_size,
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
    }


def safe_read_text(path: Path) -> str | None:
    if not path.exists():
        return None
    for enc in ("utf-8-sig", "utf-8", "gbk", "latin-1"):
        try:
            return path.read_text(encoding=enc)
        except Exception:
            continue
    return None


def safe_load_json(path: Path) -> dict[str, Any] | None:
    txt = safe_read_text(path)
    if txt is None:
        return None
    try:
        return json.loads(txt)
    except Exception as exc:
        return {"_parse_error": str(exc)}


# ---------------------------------------------------------------------------
# 1. STL Geometry / Watertight / Manifold / Volume / BBox Audit
# ---------------------------------------------------------------------------

def parse_stl(path: Path) -> np.ndarray:
    """Parse binary or ASCII STL into (N, 3, 3) float64 vertex array."""
    data = path.read_bytes()
    if len(data) >= 84:
        tri_count = struct.unpack_from("<I", data, 80)[0]
        if 84 + tri_count * 50 == len(data):
            tris = np.empty((tri_count, 3, 3), dtype=np.float64)
            for i in range(tri_count):
                off = 84 + i * 50 + 12  # skip normal
                vals = struct.unpack_from("<9f", data, off)
                tris[i] = np.array(vals, dtype=np.float64).reshape(3, 3)
            return tris
    # Fallback ASCII STL
    text = data.decode("utf-8", errors="ignore")
    verts = []
    for m in re.finditer(
        r"vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+"
        r"([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+"
        r"([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)",
        text,
    ):
        verts.append((float(m.group(1)), float(m.group(2)), float(m.group(3))))
    arr = np.array(verts, dtype=np.float64)
    if len(arr) % 3 != 0 or len(arr) == 0:
        return np.empty((0, 3, 3), dtype=np.float64)
    return arr.reshape(-1, 3, 3)


def analyze_stl(path: Path, quant_um: float = 0.1) -> dict[str, Any]:
    tris = parse_stl(path)
    if len(tris) == 0:
        return {"file": path.name, "error": "empty_or_unparseable"}

    # Quantize vertices to microns to weld STL duplicate vertices robustly
    scale = 1000.0 / quant_um  # mm -> quantized int
    q = np.rint(tris * scale).astype(np.int64)
    v0, v1, v2 = tris[:, 0, :], tris[:, 1, :], tris[:, 2, :]

    # Signed volume (mm^3) & surface area (mm^2)
    cross = np.cross(v1 - v0, v2 - v0)
    areas = 0.5 * np.linalg.norm(cross, axis=1)
    signed_vol_mm3 = float(np.sum(np.einsum("ij,ij->i", v0, np.cross(v1, v2))) / 6.0)
    total_area_mm2 = float(np.sum(areas))
    degen_tris = int(np.sum(areas < 1e-8))

    # Undirected and directed edge counts for manifold/watertight/orientation check
    undirected_edges: Counter[tuple[tuple[int, int, int], tuple[int, int, int]]] = Counter()
    directed_edges: Counter[tuple[tuple[int, int, int], tuple[int, int, int]]] = Counter()
    for t in q:
        p = [tuple(t[0].tolist()), tuple(t[1].tolist()), tuple(t[2].tolist())]
        for a, b in ((p[0], p[1]), (p[1], p[2]), (p[2], p[0])):
            if a == b:
                continue
            directed_edges[(a, b)] += 1
            undirected_edges[(a, b) if a < b else (b, a)] += 1

    boundary_edges = sum(1 for c in undirected_edges.values() if c == 1)
    non_manifold_edges = sum(1 for c in undirected_edges.values() if c > 2)
    inconsistent_winding = sum(1 for (a, b), c in directed_edges.items() if directed_edges.get((b, a), 0) != c)

    # Bounding box
    pts = tris.reshape(-1, 3)
    bmin = pts.min(axis=0)
    bmax = pts.max(axis=0)
    dims = bmax - bmin

    # Centroid via tetrahedra (for closed mesh)
    if abs(signed_vol_mm3) > 1e-6:
        t_vols = np.einsum("ij,ij->i", v0, np.cross(v1, v2)) / 6.0
        t_centroids = (v0 + v1 + v2) / 4.0
        centroid = (t_centroids * t_vols[:, None]).sum(axis=0) / signed_vol_mm3
    else:
        centroid = pts.mean(axis=0)

    watertight = (boundary_edges == 0 and non_manifold_edges == 0 and degen_tris == 0 and signed_vol_mm3 != 0.0)
    watertight_strict = watertight and (inconsistent_winding == 0)

    return {
        "file": path.name,
        "triangles": int(len(tris)),
        "degenerate_tris": degen_tris,
        "boundary_edges": int(boundary_edges),
        "non_manifold_edges": int(non_manifold_edges),
        "inconsistent_winding_edges": int(inconsistent_winding),
        "watertight_geom": watertight,
        "watertight_strict": watertight_strict,
        "signed_volume_mm3": round(signed_vol_mm3, 3),
        "volume_cm3": round(abs(signed_vol_mm3) / 1000.0, 4),
        "surface_area_cm2": round(total_area_mm2 / 100.0, 3),
        "bbox_min_mm": [round(float(x), 3) for x in bmin],
        "bbox_max_mm": [round(float(x), 3) for x in bmax],
        "dims_mm": [round(float(x), 3) for x in dims],
        "centroid_mm": [round(float(x), 3) for x in centroid],
        "mass_abs_1p25_g": round(abs(signed_vol_mm3) / 1000.0 * 1.25, 2),
        "mass_steel_7p85_g": round(abs(signed_vol_mm3) / 1000.0 * 7.85, 2),
        "mass_acrylic_1p19_g": round(abs(signed_vol_mm3) / 1000.0 * 1.19, 2),
    }


def vertical_solid_intervals(tris: np.ndarray, x: float, y: float) -> list[list[float]]:
    """Intersect a vertical line with a closed mesh, using even/odd occupancy."""
    v0, v1, v2 = tris[:, 0], tris[:, 1], tris[:, 2]
    a, b = v1 - v0, v2 - v0
    denom = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]
    mask = np.abs(denom) > 1e-10  # vertical facets are not plane crossings
    a, b, v0, denom = a[mask], b[mask], v0[mask], denom[mask]
    dx, dy = x - v0[:, 0], y - v0[:, 1]
    u = (dx * b[:, 1] - dy * b[:, 0]) / denom
    v = (a[:, 0] * dy - a[:, 1] * dx) / denom
    inside = (u >= -1e-7) & (v >= -1e-7) & (u + v <= 1.0 + 1e-7)
    crossings = sorted((v0[:, 2] + u * a[:, 2] + v * b[:, 2])[inside].tolist())
    distinct = []
    for z in crossings:
        if not distinct or abs(z - distinct[-1]) > 0.0001:
            distinct.append(z)
    if len(distinct) % 2:
        raise ValueError(f"Ambiguous vertical mesh intersections at ({x:.4f}, {y:.4f}): {distinct}")
    return [[round(z0, 5), round(z1, 5)] for z0, z1 in zip(distinct[::2], distinct[1::2])]


def polar_points(radius_mm: float, angles_deg: list[float]) -> list[list[float]]:
    return [[radius_mm * math.cos(math.radians(a)), radius_mm * math.sin(math.radians(a))] for a in angles_deg]


def disk_probe(x: float, y: float, radius_mm: float) -> list[tuple[float, float]]:
    """Sample a center plus two rings to catch partial obstruction of a screw bore."""
    points = [(x, y)]
    for r in (radius_mm / 2, radius_mm):
        for angle in range(0, 360, 30):
            a = math.radians(angle)
            points.append((x + r * math.cos(a), y + r * math.sin(a)))
    return points


def intersects_z(intervals: list[list[float]], lo: float, hi: float) -> bool:
    return any(min(hi, upper) - max(lo, lower) > 0.02 for lower, upper in intervals)


def get_base_interface_spec(params: dict[str, Any]) -> tuple[dict[str, Any], str]:
    """Read the declared base interface. Old reports retain a flagged historical fixture."""
    spec = params.get("base_interface")
    if isinstance(spec, dict):
        return spec, "CAD parameters.base_interface"
    if "base_fastener_radius" in params:
        return {
            "fastener_radius_mm": params["base_fastener_radius"],
            "fastener_angles_deg": params["base_fastener_angles_deg"],
            "fastener_shank_diameter_mm": 2.5,
            "acrylic_probe_diameter_mm": params["base_boss_od"],
            "base_pilot_diameter_mm": params["base_insert_pilot_d"],
            "base_pilot_entry_z_mm": params.get("base_insert_pilot_entry_z", params["steel_t"]),
            "base_pilot_depth_mm": params.get("base_insert_pilot_end_z", 9.2) - params.get("base_insert_pilot_entry_z", params["steel_t"]),
            "base_boss_wall_probe_radius_mm": (params["base_insert_pilot_d"] + params["base_boss_od"]) / 4,
            "screw_head_diameter_mm": params["base_screw_head_d"],
            "screw_clearance_diameter_mm": params["base_screw_clearance_d"],
            "screw_head_top_z_mm": params.get("base_screw_head_top_z"),
            "screw_countersink_end_z_mm": params.get("base_screw_countersink_end_z"),
            "foot_radius_mm": params["foot_radius"],
            "foot_angles_deg": params["foot_angles_deg"],
            "foot_diameter_mm": params["foot_d"],
            "foot_recess_depth_mm": params["foot_recess_depth"],
            "foot_nominal_thickness_mm": params["foot_nominal_thickness"],
        }, "CAD parameters"
    return {
        "fastener_radius_mm": 34.0,
        "fastener_angles_deg": [45, 135, 225, 315],
        "fastener_shank_diameter_mm": 2.5,
        "base_pilot_diameter_mm": 1.9,
        "base_pilot_entry_z_mm": 9.2,
        "base_pilot_depth_mm": 4.0,
        "base_boss_wall_probe_radius_mm": 1.5,
        "foot_radius_mm": 28.0,
        "foot_angles_deg": [90, 210, 330],
        "foot_diameter_mm": 12.0,
        "foot_recess_depth_mm": 0.6,
    }, "Historical layout from pre-correction CAD script (not a current interface declaration)"


def audit_base_assembly(stl_dir: Path, params: dict[str, Any]) -> dict[str, Any]:
    """Check sampled shank clearances through exported parts and material around blind pilots."""
    spec, source = get_base_interface_spec(params)
    files = {
        "steel": stl_dir / "07_base_steel_plate.stl",
        "acrylic": stl_dir / "06_acrylic_halo_ring.stl",
        "shell": stl_dir / "05_base_shell.stl",
    }
    if any(not p.exists() for p in files.values()):
        return {"status": "UNKNOWN", "reason": "One or more base STL files are missing"}
    meshes = {key: parse_stl(path) for key, path in files.items()}
    steel_top = float(params["steel_t"])
    acrylic_top = steel_top + float(params["acrylic_t"])
    shank_r = spec["fastener_shank_diameter_mm"] / 2
    acrylic_r = spec.get("acrylic_probe_diameter_mm", spec["fastener_shank_diameter_mm"]) / 2
    pilot_r = spec["base_pilot_diameter_mm"] / 2
    entry = spec["base_pilot_entry_z_mm"]
    bottom = entry + spec["base_pilot_depth_mm"]
    wall_probe = spec["base_boss_wall_probe_radius_mm"]
    centers = polar_points(spec["fastener_radius_mm"], spec["fastener_angles_deg"])
    findings = []
    for x, y in centers:
        try:
            shank = disk_probe(x, y, shank_r)
            acrylic_probe = disk_probe(x, y, acrylic_r)
            pilot = disk_probe(x, y, pilot_r * 0.9)
            steel_hits = [vertical_solid_intervals(meshes["steel"], px, py) for px, py in shank]
            acrylic_hits = [vertical_solid_intervals(meshes["acrylic"], px, py) for px, py in acrylic_probe]
            shell_shank_hits = [vertical_solid_intervals(meshes["shell"], px, py) for px, py in shank]
            shell_pilot_hits = [vertical_solid_intervals(meshes["shell"], px, py) for px, py in pilot]
            wall_points = disk_probe(x, y, wall_probe)[-12:]
            walls = [vertical_solid_intervals(meshes["shell"], px, py) for px, py in wall_points]
            steel_clear = not any(intersects_z(i, 0.0, steel_top) for i in steel_hits)
            acrylic_clear = not any(intersects_z(i, steel_top, acrylic_top) for i in acrylic_hits)
            entry_clear = not any(intersects_z(i, steel_top, entry) for i in shell_shank_hits)
            pilot_clear = not any(intersects_z(i, entry, bottom) for i in shell_pilot_hits)
            # A clear center across an empty shell does not count as a screw boss.
            wall_supported = all(any(lo <= entry + 0.1 and hi >= bottom - 0.1 for lo, hi in i) for i in walls)
            checks = {
                "steel_through_clear": steel_clear,
                "acrylic_through_clear": acrylic_clear,
                "shell_shank_entry_clear": entry_clear,
                "shell_pilot_open": pilot_clear,
                "shell_boss_wall_continuous": wall_supported,
            }
            seat_samples = []
            head_top = spec.get("screw_head_top_z_mm")
            seat_end = spec.get("screw_countersink_end_z_mm")
            if head_top is not None and seat_end is not None:
                # The conical 90-degree seat should taper by 1 mm in Z for each
                # mm reduction in radius. Sample the actual first steel surface.
                head_r = spec["screw_head_diameter_mm"] / 2
                clearance_r = spec["screw_clearance_diameter_mm"] / 2
                for fraction in (0.2, 0.5, 0.8):
                    radius = clearance_r + fraction * (head_r - clearance_r)
                    expected_z = head_top + head_r - radius
                    for px, py in disk_probe(x, y, radius)[-12:]:
                        hit = vertical_solid_intervals(meshes["steel"], px, py)
                        seat_samples.append({"expected_z_mm": round(expected_z, 4), "observed_z_mm": hit[0][0] if hit else None})
                checks["steel_countersink_90deg_profile"] = abs(seat_end - head_top - (head_r - clearance_r)) <= 0.05 and all(
                    sample["observed_z_mm"] is not None and abs(sample["observed_z_mm"] - sample["expected_z_mm"]) <= 0.05 for sample in seat_samples
                )
            findings.append({
                "xy_mm": [round(x, 4), round(y, 4)],
                "centerline_solid_intervals_mm": {
                    "steel": steel_hits[0], "acrylic": acrylic_hits[0], "shell": shell_pilot_hits[0],
                },
                "checks": checks,
                "countersink_samples": seat_samples,
                "status": "PASS" if all(checks.values()) else "FAIL",
            })
        except ValueError as exc:
            findings.append({"xy_mm": [x, y], "status": "UNKNOWN", "reason": str(exc)})
    pad_findings = []
    for x, y in polar_points(spec["foot_radius_mm"], spec["foot_angles_deg"]):
        try:
            expected = spec["foot_recess_depth_mm"]
            # Ignore locations within the intended screw head recess, where a pad
            # masks the fastener hole rather than resting on steel.
            pad_probe = disk_probe(x, y, spec["foot_diameter_mm"] * 0.75 / 2)
            head_r = spec.get("screw_head_diameter_mm", 5.3) / 2
            pad_probe = [(px, py) for px, py in pad_probe if all(math.hypot(px - sx, py - sy) > head_r + 0.3 for sx, sy in centers)]
            actual = [vertical_solid_intervals(meshes["steel"], px, py) for px, py in pad_probe]
            matches = len(actual) >= 6 and all(i and abs(i[0][0] - expected) <= 0.05 for i in actual)
            pad_findings.append({"xy_mm": [round(x, 4), round(y, 4)], "sample_count": len(actual), "sampled_bottom_z_mm": sorted({i[0][0] for i in actual if i}), "status": "PASS" if matches else "FAIL"})
        except ValueError as exc:
            pad_findings.append({"xy_mm": [x, y], "status": "UNKNOWN", "reason": str(exc)})
    statuses = [r["status"] for r in findings + pad_findings]
    status = "FAIL" if "FAIL" in statuses else ("UNKNOWN" if "UNKNOWN" in statuses or not statuses else "PASS")
    if source.startswith("Historical") and status == "PASS":
        status = "UNKNOWN"
    return {
        "status": status,
        "interface_source": source,
        "interface": spec,
        "fasteners": findings,
        "foot_recesses": pad_findings,
        "scope": "Sampled STL geometry only: bore and boss presence, not insertion tolerance, thread strength, PCB hole layout or actual screw fit.",
    }


def polygon_support_margin(points: list[list[float]], cg_xy: list[float]) -> float:
    """Return the signed minimum CG-to-edge distance for CCW support centers."""
    if len(points) < 3:
        raise ValueError("At least three support locations are required")
    pts = sorted(points, key=lambda p: math.atan2(p[1], p[0]))
    distances = []
    for p, q in zip(pts, pts[1:] + pts[:1]):
        dx, dy = q[0] - p[0], q[1] - p[1]
        distances.append((dx * (cg_xy[1] - p[1]) - dy * (cg_xy[0] - p[0])) / math.hypot(dx, dy))
    return min(distances)


def audit_support_polygon(params: dict[str, Any], mass: dict[str, Any]) -> dict[str, Any]:
    spec, source = get_base_interface_spec(params)
    ctr = polar_points(spec["foot_radius_mm"], spec["foot_angles_deg"])
    mass_g = mass["total_mass_g"]
    cg = mass["system_cg_mm"]
    protrusion = max(0.0, spec.get("foot_nominal_thickness_mm", spec["foot_recess_depth_mm"]) - spec["foot_recess_depth_mm"])
    top = params["head_bot_z"] + params["head_h"] + protrusion
    center_margin = polygon_support_margin(ctr, cg[:2])
    full_disk_margin = center_margin + spec["foot_diameter_mm"] / 2
    published_margin = mass["effective_tip_radius_worst_mm"]
    def pose_metrics(margin: float) -> dict[str, float]:
        return {
            "margin_mm": round(margin, 3),
            "push_90mm_N": round(mass_g / 1000 * 9.81 * margin / 90, 3),
            "push_neutral_top_N": round(mass_g / 1000 * 9.81 * margin / top, 3),
            "tip_angle_deg": round(math.degrees(math.atan2(margin, cg[2] + protrusion)), 2),
        }
    return {
        "status": "FAIL" if published_margin > full_disk_margin + 0.1 or center_margin <= 0 else ("UNKNOWN" if source.startswith("Historical") else "PASS"),
        "interface_source": source,
        "support_centers_xy_mm": [[round(x, 3), round(y, 3)] for x, y in ctr],
        "neutral_cg_mm": cg,
        "total_mass_g": mass_g,
        "neutral_top_mm": top,
        "foot_protrusion_assumed_mm": protrusion,
        "center_contact_conservative_model": pose_metrics(center_margin),
        "fully_loaded_disk_optimistic_model": pose_metrics(full_disk_margin),
        "published_margin_mm": published_margin,
        "pre_correction_evt_push_gate_comparison": {
            "target_90mm_N": 1.65,
            "target_top_N": 1.30,
            "conservative_model_meets": mass_g / 1000 * 9.81 * center_margin / 90 >= 1.65 and mass_g / 1000 * 9.81 * center_margin / top >= 1.30,
            "optimistic_model_meets": mass_g / 1000 * 9.81 * full_disk_margin / 90 >= 1.65 and mass_g / 1000 * 9.81 * full_disk_margin / top >= 1.30,
            "note": "Comparison to previously documented acceptance targets. A calculation below a target is a design concern, not an EVT bench result.",
        },
        "scope": "Neutral CG only with CAD mass assumptions; pad protrusion, compliance, friction, motion, worst-pose CG and desk contact need EVT measurement. Published margin cannot exceed the neutral full-disk limit.",
    }


def audit_ring_pcb_geometry(params: dict[str, Any]) -> dict[str, Any]:
    """Check annular board outline, fastener envelopes and declared LED body locations."""
    required = ("base_fastener_radius", "base_fastener_angles_deg", "base_fastener_clearance_d",
                "ring_pcb_copper_keepout_d", "ring_led_radius", "ring_led_angles_deg")
    if any(k not in params for k in required):
        return {"status": "UNKNOWN", "reason": "Current board fixture and LED coordinates are not declared"}
    bolt_r = params["base_fastener_radius"]
    bolt_hole_r = params["base_fastener_clearance_d"] / 2
    copper_keepout_r = params["ring_pcb_copper_keepout_d"] / 2
    board_inner = params["ring_pcb_id"] / 2
    board_outer = params["ring_pcb_od"] / 2
    bolt_centers = polar_points(bolt_r, params["base_fastener_angles_deg"])
    led_centers = polar_points(params["ring_led_radius"], params["ring_led_angles_deg"])
    led_body_corner_r = math.hypot(3.2, 2.8) / 2
    closest_led_to_keepout = min(math.dist(bolt, led) for bolt in bolt_centers for led in led_centers) - copper_keepout_r - led_body_corner_r
    clearances = {
        "hole_to_board_outer_edge": board_outer - bolt_r - bolt_hole_r,
        "hole_to_board_inner_edge": bolt_r - bolt_hole_r - board_inner,
        "keepout_to_board_outer_edge": board_outer - bolt_r - copper_keepout_r,
        "keepout_to_board_inner_edge": bolt_r - copper_keepout_r - board_inner,
        "led_body_to_keepout": closest_led_to_keepout,
    }
    return {
        "status": "PASS" if min(clearances.values()) > 0 else "FAIL",
        "nominal_clearances_mm": {k: round(v, 3) for k, v in clearances.items()},
        "scope": "CAD coordinate feasibility only, with a 3.2x2.8 mm LED body circumscribed in XY. No routed PCB, pad geometry, copper clearance rule, connector, manufacturing tolerance or optical uniformity verified.",
    }


def audit_cad() -> dict[str, Any]:
    stl_dir = CAD_DIR / "stl"
    renders_dir = CAD_DIR / "renders"
    res: dict[str, Any] = {
        "exists": CAD_DIR.exists(),
        "metrics_json": safe_load_json(CAD_DIR / "cad_metrics.json"),
        "blend_exists": (CAD_DIR / "evt_assembly.blend").exists(),
        "stl_results": [],
        "renders_found": sorted(p.name for p in renders_dir.glob("*.png")) if renders_dir.exists() else [],
        "summary_md_exists": (CAD_DIR / "CAD_SUMMARY.md").exists(),
    }
    if stl_dir.exists():
        for stl in sorted(stl_dir.glob("*.stl")):
            res["stl_results"].append(analyze_stl(stl))
    # Heuristic steel plate check
    steel_hits = [s for s in res["stl_results"] if any(k in s["file"].lower() for k in ("steel", "plate", "bottom", "weight"))]
    res["steel_plate_candidates"] = steel_hits
    metrics = res["metrics_json"]
    if metrics and "parameters" in metrics:
        res["base_assembly_check"] = audit_base_assembly(stl_dir, metrics["parameters"])
        res["support_polygon_check"] = audit_support_polygon(metrics["parameters"], metrics["mass_cg_tipping"])
        res["ring_pcb_geometry_check"] = audit_ring_pcb_geometry(metrics["parameters"])
    return res


# ---------------------------------------------------------------------------
# 2. EE / BOM / GPIO Audit
# ---------------------------------------------------------------------------

S3_N16R8_FLASH_PINS = set(range(26, 33))     # 26-32 (internal SPI flash)
S3_N16R8_PSRAM_PINS = set(range(33, 38))     # 33-37 (Octal PSRAM)
S3_MISSING_PADS = {22, 23, 24, 25}           # not bonded on ESP32-S3-WROOM-1
S3_USB_PINS = {19, 20}
S3_UART0_PINS = {43, 44}
S3_STRAPPING_PINS = {0, 3, 45, 46}


def audit_gpio_markdown(md_path: Path) -> dict[str, Any]:
    text = safe_read_text(md_path)
    if text is None:
        return {"exists": False}

    # Parse markdown table rows starting with | `GPIOx` or | GPIO x or | x |
    assignments: dict[int, list[str]] = defaultdict(list)
    row_pattern = re.compile(
        r"^\|\s*(?:\*\*)?`?(?:GPIO\s*)?(\d{1,2})`?(?:\*\*)?\s*\|([^|\n]+)\|([^|\n]*)\|?",
        re.IGNORECASE | re.MULTILINE,
    )
    for m in row_pattern.finditer(text):
        gpio = int(m.group(1))
        if gpio > 48:
            continue
        col1 = m.group(2).strip()
        col2 = m.group(3).strip()
        if re.match(r"^-+$", col1):
            continue
        # Heuristic: skip non-pinout tables where col1 is just numbers or price
        combined = f"{col1} | {col2}"
        assignments[gpio].append(combined)

    conflicts = []
    warnings = []
    for g, uses in sorted(assignments.items()):
        active_uses = [
            u for u in uses
            if not re.search(r"(禁止|禁用|不可用|保留不用|空闲|备用|未用|NC|Spare|Free|Reserved|Flash|PSRAM|不使用|留空|N/A|未接|悬空|DNC)", u, re.IGNORECASE)
            or re.search(r"(?=.*(?:分配|使用|连接|接|QSPI|I2C|I2S|UART|LED|Touch|TE|RST|XSHUT|INT|PWM))", u, re.IGNORECASE)
        ]
        # More careful manual review will also inspect the table directly
        if g in S3_FLASH_OR_MISSING_SET():
            conflicts.append({"gpio": g, "reason": "Flash/missing pad on N16R8", "rows": uses})
        if g in S3_N16R8_PSRAM_PINS:
            conflicts.append({"gpio": g, "reason": "Octal PSRAM pin (33-37) on N16R8", "rows": uses})
        if g in S3_STRAPPING_PINS:
            warnings.append({"gpio": g, "reason": "strapping pin", "rows": uses})
        if g in S3_USB_PINS:
            warnings.append({"gpio": g, "reason": "USB D-/D+ pin", "rows": uses})
        if g in S3_UART0_PINS:
            warnings.append({"gpio": g, "reason": "UART0 log/boot pin", "rows": uses})
        if len(uses) > 1:
            warnings.append({"gpio": g, "reason": f"appears in {len(uses)} table rows (manual check)", "rows": uses})

    return {
        "exists": True,
        "parsed_gpio_count": len(assignments),
        "flag_flash_psram_rows_to_verify": conflicts,
        "flag_special_or_multi_rows_to_verify": warnings,
        "raw_table_rows_sample_keys": sorted(assignments.keys()),
    }


def S3_FLASH_OR_MISSING_SET() -> set[int]:
    return S3_N16R8_FLASH_PINS | S3_MISSING_PADS


def audit_bom_csv(csv_path: Path) -> dict[str, Any]:
    text = safe_read_text(csv_path)
    if text is None:
        return {"exists": False}
    reader = csv.DictReader(text.splitlines())
    rows = list(reader)
    return {
        "exists": True,
        "headers": reader.fieldnames,
        "row_count": len(rows),
        "rows_preview": rows[:5],
        "raw_note": "Exact column-mapped arithmetic check executed in dedicated pass once header names are inspected.",
    }


def audit_head_supply(metrics: dict[str, Any]) -> dict[str, Any]:
    """Recompute nominal head terminal voltage and compare to the existing EVT target."""
    try:
        scenarios = metrics["power_budget"]["scenarios"]
        drop = metrics["power_budget"]["voltage_drop_and_caps"]
        peak_a = scenarios["Peak_Normal_Dynamic"]["i_5v_total_ma"] / 1000
        stall_a = scenarios["Fault_Dual_Stall"]["i_5v_total_ma"] / 1000
        common_r = sum(drop[k] for k in ("r_cable_rt_ohm", "r_usbc_conn_ohm", "r_ptc_ohm", "r_pcb_ohm"))
        head_r = drop["r_harness_28awg_rt_ohm"]
        proposed_common_r = drop["proposed_low_resistance_path"]["common_ohm"]
        proposed_head_r = drop["proposed_low_resistance_path"]["head_harness_ohm"]
    except (KeyError, TypeError):
        return {"status": "UNKNOWN", "reason": "EE snapshot lacks required current and resistance assumptions"}
    # Base current bypasses the head harness. Match the documented equal-servo
    # peak split, plus a sensitivity case where more current flows in the pitch branch.
    def model(total: float, base: float, common: float, head: float) -> dict[str, Any]:
        voltage = 5.0 - total * common - (total - base) * head
        return {"total_current_A": round(total, 3), "head_current_A": round(total - base, 3),
                "voltage_V": round(voltage, 3), "meets_4p5V_target": voltage >= 4.5}
    normal = model(peak_a, 0.45 + 0.45, common_r, head_r)
    stall = model(stall_a, 0.45 + 0.95, common_r, head_r)
    proposed = model(peak_a, 0.45 + 0.45, proposed_common_r, proposed_head_r)
    sensitivity = model(peak_a, 0.45, proposed_common_r, proposed_head_r)
    agrees = all(abs(a - b) <= 0.002 for a, b in (
        (normal["voltage_V"], drop["v_head_at_peak_normal_v"]),
        (stall["voltage_V"], drop["v_head_at_dual_stall_v"]),
        (proposed["voltage_V"], drop["proposed_low_resistance_path"]["v_head_at_peak_normal_v"]),
    ))
    return {
        "status": "PASS" if agrees else "FAIL",
        "status_scope": "Equation consistency only; model acceptance per scenario is shown separately.",
        "original_peak": normal,
        "original_double_stall": stall,
        "proposed_low_resistance_peak": proposed,
        "proposed_pitch_heavy_sensitivity": sensitivity,
        "dual_stall_exceeds_3A_rated_source": stall_a > 3.0,
        "scope": "Assumes ideal 5.0 V input and fixed path resistances. No source tolerance, temperature, inrush, transient, actual cable resistance or bench verification.",
    }


def audit_ee() -> dict[str, Any]:
    metrics = safe_load_json(EE_DIR / "ee_metrics.json")
    return {
        "exists": EE_DIR.exists(),
        "files": sorted(p.name for p in EE_DIR.iterdir()) if EE_DIR.exists() else [],
        "ee_metrics_json": metrics,
        "gpio_check": audit_gpio_markdown(EE_DIR / "PINOUT_AND_BUS.md"),
        "bom_csv": audit_bom_csv(EE_DIR / "BOM_EVT_AND_MP.csv"),
        "head_supply_check": audit_head_supply(metrics or {}),
    }


# ---------------------------------------------------------------------------
# 3. FW / Repo Line Reference & CO5300 Bandwidth Audit
# ---------------------------------------------------------------------------

def audit_repo_refs(md_paths: list[Path]) -> dict[str, Any]:
    checked = []
    missing_files = []
    out_of_range = []
    # Match patterns like pet_engine.cpp:123 or libs/pet_core/include/pet/config.h:24 or file.cpp:10-20
    pat = re.compile(r"([A-Za-z0-9_./\-]+\.(?:cpp|cc|c|h|hpp|cmake|txt|defaults)):(\d+)(?:\s*[-–]\s*(\d+))?", re.IGNORECASE)

    # Index repo filenames
    file_index: dict[str, list[Path]] = defaultdict(list)
    for p in REPO_DIR.rglob("*"):
        parts = p.relative_to(REPO_DIR).parts
        if p.is_file() and not any(part == ".git" or part.startswith("build") for part in parts):
            file_index[p.name.lower()].append(p)

    for md in md_paths:
        txt = safe_read_text(md)
        if not txt:
            continue
        for m in pat.finditer(txt):
            ref = m.group(1).replace("\\", "/")
            l1 = int(m.group(2))
            l2 = int(m.group(3)) if m.group(3) else l1
            cand = REPO_DIR / ref
            if not cand.exists():
                basename = Path(ref).name.lower()
                matches = file_index.get(basename, [])
                # Prefer suffix match
                suffix_matches = [mp for mp in matches if str(mp).replace("\\", "/").lower().endswith(ref.lower())]
                if suffix_matches:
                    cand = suffix_matches[0]
                elif len(matches) == 1:
                    cand = matches[0]
                else:
                    missing_files.append({"doc": md.name, "ref": f"{ref}:{l1}-{l2}", "candidates": [str(x.relative_to(REPO_DIR)) for x in matches]})
                    continue
            lines = safe_read_text(cand).splitlines() if cand.exists() else []
            n_lines = len(lines)
            ok = (1 <= l1 <= n_lines) and (l1 <= l2 <= n_lines)
            entry = {
                "doc": md.name,
                "ref": f"{ref}:{l1}" + (f"-{l2}" if l2 != l1 else ""),
                "resolved": str(cand.relative_to(REPO_DIR)).replace("\\", "/"),
                "file_lines": n_lines,
                "in_range": ok,
            }
            checked.append(entry)
            if not ok:
                out_of_range.append(entry)

    return {
        "total_refs_checked": len(checked),
        "missing_file_refs": missing_files,
        "out_of_range_refs": out_of_range,
        "sample_ok_count": sum(1 for c in checked if c["in_range"]),
        "scope": "Checks path existence and line-number range only. Source edits may invalidate the meaning of in-range historical anchors.",
    }


def audit_repo_config() -> dict[str, Any]:
    """Read route-target declaration and core mechanical limits from source."""
    cfg_path = REPO_DIR / "libs/pet_core/include/pet/config.h"
    cfg_text = safe_read_text(cfg_path) or ""
    constants = {}
    for name in ("kScreenWidth", "kScreenHeight", "kPitchSoftMinDeg", "kPitchSoftMaxDeg", "kYawSoftMinDeg", "kYawSoftMaxDeg"):
        constants[name] = [float(v) for v in re.findall(rf"\b{name}\s*=\s*([-+]?\d+(?:\.\d+)?)", cfg_text)]
    sdkconfigs = {}
    for path in sorted((REPO_DIR / "apps").glob("firmware_*/sdkconfig.defaults")):
        doc = safe_read_text(path) or ""
        targets = re.findall(r'^CONFIG_IDF_TARGET="([^"]+)"', doc, re.MULTILINE)
        sdkconfigs[path.relative_to(REPO_DIR).as_posix()] = targets
    s3_app = REPO_DIR / "apps/firmware_esp32s3"
    s3_cmake = safe_read_text(s3_app / "CMakeLists.txt") or ""
    s3_declared = any("esp32s3" in t for t in sdkconfigs.values()) or bool(re.search(r"IDF_TARGET\s+\"?esp32s3\b", s3_cmake))
    return {
        "constants_observed": constants,
        "sdkconfig_targets": sdkconfigs,
        "route_a_s3_declared": s3_declared,
        "route_a_s3_app_exists": s3_app.exists(),
        "scope": "Source inspection only: conditional constants and build-time configurations may require compilation. No HAL, board or firmware behavior verified.",
    }


def compute_co5300_qspi_ceilings() -> dict[str, Any]:
    """Independent first-principles QSPI throughput math for CO5300 RGB565."""
    out = {}
    configs = [
        ("466x466_RGB565_full", 466 * 466 * 2, 466 * 466),
        ("466x466_RGB565_circle_masked", int(math.pi * (466 / 2) ** 2) * 2, int(math.pi * (466 / 2) ** 2)),
        ("410x502_RGB565_rect", 410 * 502 * 2, 410 * 502),
        ("410x410_RGB565_square", 410 * 410 * 2, 410 * 410),
    ]
    for name, frame_bytes, pixels in configs:
        rates = {}
        for fclk_mhz in (40.0, 80.0):
            # 4-bit QSPI = 0.5 byte per clock cycle
            raw_mbps = fclk_mhz * 4.0 / 8.0  # MB/s
            raw_fps = (raw_mbps * 1e6) / frame_bytes
            # Practical effective efficiency ~82-88% (DMA descriptor gaps, CMD/ADDR, DC flip, TE wait)
            eff_85_fps = raw_fps * 0.85
            eff_75_fps = raw_fps * 0.75
            # TE quantized at 60 Hz panel refresh: floor to 60/k
            te_60_max = next((r for r in (60, 30, 20, 15, 12, 10) if r <= eff_85_fps), 0)
            rates[f"{int(fclk_mhz)}MHz"] = {
                "raw_MB_per_s": round(raw_mbps, 2),
                "frame_KB_1024": round(frame_bytes / 1024.0, 2),
                "wire_time_raw_ms": round(frame_bytes / (raw_mbps * 1e6) * 1000.0, 2),
                "raw_fps_ceiling": round(raw_fps, 2),
                "eff_85pct_fps": round(eff_85_fps, 2),
                "eff_75pct_fps": round(eff_75_fps, 2),
                "te_60hz_quantized_fps_at_85pct": te_60_max,
            }
        out[name] = {"bytes": frame_bytes, "pixels": pixels, "rates": rates}
    return out


def audit_fw() -> dict[str, Any]:
    md_files = [
        FW_DIR / "FW_MIGRATION_ESP32S3.md",
        FW_DIR / "REPO_FIX_PATCH_PLAN.md",
        FW_DIR / "UX_AND_PERF_SIM.md",
        FW_DIR / "EVT_BRINGUP_BENCH_PROTOCOL.md",
    ]
    return {
        "exists": FW_DIR.exists(),
        "files": sorted(p.name for p in FW_DIR.iterdir()) if FW_DIR.exists() else [],
        "fw_perf_metrics_json": safe_load_json(FW_DIR / "fw_perf_metrics.json"),
        "repo_ref_check": audit_repo_refs([p for p in md_files if p.exists()]),
        "repo_config_check": audit_repo_config(),
        "independent_qspi_ceilings": compute_co5300_qspi_ceilings(),
    }


# ---------------------------------------------------------------------------
# 4. DFM Audit
# ---------------------------------------------------------------------------

def audit_dfm(rerun_dfm: bool = False) -> dict[str, Any]:
    script = DFM_DIR / "verify_tolerance_rss.py"
    rerun = None
    if script.exists() and rerun_dfm:
        try:
            proc = subprocess.run(
                [sys.executable, str(script)],
                cwd=str(DFM_DIR),
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                env={**os.environ, "PYTHONIOENCODING": "utf-8"},
                timeout=30,
            )
            rerun = {
                "returncode": proc.returncode,
                "stdout_tail": proc.stdout[-4000:],
                "stderr_tail": proc.stderr[-2000:],
            }
        except Exception as exc:
            rerun = {"error": str(exc)}
    return {
        "exists": DFM_DIR.exists(),
        "files": sorted(p.name for p in DFM_DIR.iterdir()) if DFM_DIR.exists() else [],
        "dfm_metrics_json": safe_load_json(DFM_DIR / "dfm_metrics.json"),
        "verify_tolerance_rss_rerun": rerun or {"status": "NOT_RUN", "reason": "DFM snapshot read without rewriting its owner-generated JSON. Use --rerun-dfm to regenerate."},
    }


def cross_check_baseline(report: dict[str, Any]) -> dict[str, Any]:
    """Compare actual exported dimensions and owner-generated baselines across teams."""
    cad = report["cad"]["metrics_json"]
    if not cad or "parameters" not in cad:
        return {"status": "UNKNOWN", "comparisons": [], "reason": "CAD metrics unavailable"}
    p = cad["parameters"]
    m = cad["mass_cg_tipping"]
    comparisons = []
    def compare(section: str, field: str, expected: Any, observed: Any, tolerance: float = 0.05) -> None:
        if observed is None:
            status = "UNKNOWN"
        elif isinstance(expected, (float, int)) and not isinstance(expected, bool):
            status = "PASS" if isinstance(observed, (float, int)) and abs(expected - observed) <= tolerance else "FAIL"
        elif isinstance(expected, list):
            status = "PASS" if isinstance(observed, list) and len(expected) == len(observed) and all(isinstance(y, (float, int)) and abs(x - y) <= tolerance for x, y in zip(expected, observed)) else "FAIL"
        else:
            status = "PASS" if expected == observed else "FAIL"
        comparisons.append({"source": section, "field": field, "cad_expected": expected, "observed": observed, "status": status})
    top_z = p["head_bot_z"] + p["head_h"]
    neck = p["head_bot_z"] - p["base_top_z"]
    stl = {r["file"]: r for r in report["cad"]["stl_results"]}
    for name in ("01_head_front_shell.stl", "02_head_rear_shell.stl"):
        r = stl.get(name, {})
        compare(name, "head_bottom_z", p["head_bot_z"], (r.get("bbox_min_mm") or [None]*3)[2])
        compare(name, "head_top_z", top_z, (r.get("bbox_max_mm") or [None]*3)[2])
    r = stl.get("05_base_shell.stl", {})
    compare("05_base_shell.stl", "base_top_z", p["base_top_z"], (r.get("bbox_max_mm") or [None]*3)[2])
    compare("05_base_shell.stl", "base_outer_diameter", p["base_od"], (r.get("dims_mm") or [None]*3)[0])
    r = stl.get("07_base_steel_plate.stl", {})
    compare("07_base_steel_plate.stl", "steel_thickness", p["steel_t"], (r.get("dims_mm") or [None]*3)[2])
    compare("07_base_steel_plate.stl", "steel_od", p["steel_od"], (r.get("dims_mm") or [None]*3)[0])
    compare("07_base_steel_plate.stl", "steel_mass_g", m["steel_plate_mass_g"], r.get("mass_steel_7p85_g"), 0.15)
    dfm = (report["dfm"]["dfm_metrics_json"] or {}).get("baseline_assumptions_mm", {})
    dfm_expected = {
        "cube_w": p["head_w"], "cube_h": p["head_h"], "cube_d": p["head_d"],
        "fillet_r": p["head_r"], "wall": p["head_wall"],
        "glass_w": p["glass_w"], "glass_h": p["glass_h"], "glass_r": p["glass_r"], "glass_t": p["glass_t"],
        "amoled_cad_env_t": p["amoled175_t"],
        "base_d": p["base_od"], "base_h": p["base_top_z"],
        "steel_od": p["steel_od"], "steel_t": p["steel_t"],
        "steel_plate_stl_g": m["steel_plate_mass_g"], "total_mass_stl_g": m["total_mass_g"],
        "ring_acrylic_id_od": [p["acrylic_id"], p["acrylic_od"]],
        "ring_pcb_id_od": [p["ring_pcb_id"], p["ring_pcb_od"]],
        "usbc_center_z": p["usbc_z_center"],
        "usbc_pocket_cad_mm": [p["usbc_w"], p["usbc_h"], p["usbc_r"]],
        "pitch_rear_offset_mm": p["pitch_piv_y"], "neck_clearance_stl_mm": neck,
        "total_height_stl_mm": top_z, "yaw_slot_r_mm": p["slot_r"],
        "yaw_slot_w_mm": p["slot_w"], "harness_od_mm": p["cable_d"],
    }
    if "base_fastener_radius" in p:
        dfm_expected.update({
            "fastener_r_mm": p["base_fastener_radius"], "fastener_angles_deg": p["base_fastener_angles_deg"],
            "foot_r_mm": p["foot_radius"], "foot_angles_deg": p["foot_angles_deg"],
        })
    for k, v in dfm_expected.items():
        compare("DFM baseline", k, v, dfm.get(k), tolerance=0.15 if k.endswith("_g") else 0.05)
    ee = (report["ee"]["ee_metrics_json"] or {}).get("assumed_geometry_mm", {})
    ee_expected = {
        "cube": [p["head_w"], p["head_h"], p["head_d"]],
        "base_d": p["base_od"], "base_h": p["base_top_z"], "total_height": top_z,
        "pitch_pivot_rear_offset_mm": p["pitch_piv_y"], "pitch_pivot_z_mm": p["pitch_piv_z"],
        "neck_clearance_mm": neck, "steel_plate_t": p["steel_t"],
        "ring_pcb_id_od_mm": [p["ring_pcb_id"], p["ring_pcb_od"]],
        "acrylic_id_od_mm": [p["acrylic_id"], p["acrylic_od"]],
        "usbc_center_z_mm": p["usbc_z_center"],
    }
    for k, v in ee_expected.items():
        compare("EE baseline", k, v, ee.get(k))
    ee_ring = (report["ee"]["ee_metrics_json"] or {}).get("ring_pcb_geometry_check", {})
    if "base_fastener_radius" in p:
        for k, v in {
            "fastener_center_radius_mm": p["base_fastener_radius"], "fastener_angles_deg": p["base_fastener_angles_deg"],
            "fastener_clearance_d_mm": p["base_fastener_clearance_d"], "fastener_copper_keepout_d_mm": p["ring_pcb_copper_keepout_d"],
            "led_circle_r_mm": p["ring_led_radius"], "led_angles_deg": p["ring_led_angles_deg"],
            "usbc_top_mount_center_z_mm": p["usbc_pcb_z_center"],
        }.items():
            compare("EE board interface", k, v, ee_ring.get(k))
    fw = report["fw"]["fw_perf_metrics_json"] or {}
    fw_base = fw.get("meta", {}).get("mech_baseline_ref", {})
    fw_base = fw_base if isinstance(fw_base, dict) else {}
    for k, v in {
        "base_od_mm": p["base_od"], "base_h_mm": p["base_top_z"],
        "ring_pcb_id_od_mm": [p["ring_pcb_id"], p["ring_pcb_od"]],
        "acrylic_id_od_mm": [p["acrylic_id"], p["acrylic_od"]],
        "pitch_pivot_z_mm": p["pitch_piv_z"], "pitch_pivot_y_mm": p["pitch_piv_y"],
        "neck_gap_mm": neck, "total_height_mm": top_z,
    }.items():
        compare("FW geometry baseline", k, v, fw_base.get(k))
    compliance = fw.get("kinematics_and_clip", {}).get("compliance_vs_sts3032", {})
    for k, v in {
        "cad_stl_robot_mass_g": m["total_mass_g"],
        "cad_stl_steel_plate_g": m["steel_plate_mass_g"],
        "cad_effective_tip_radius_worst_mm": m["effective_tip_radius_worst_mm"],
        "cad_tip_force_N_at_90mm": m["max_lateral_push_at_90mm_N"],
        "cad_tip_force_N_at_top": m["max_lateral_push_at_top_118mm_N"],
        "cad_top_shell_z_mm": top_z,
        "cad_tabletop_height_mm": m.get("tabletop_total_height_mm", top_z),
    }.items():
        compare("FW model", k, v, compliance.get(k), tolerance=0.15 if k.endswith("_g") else 0.05)
    compare("FW target declaration", "esp32s3", True, report["fw"]["repo_config_check"]["route_a_s3_declared"])
    for name, value in {
        "kPitchSoftMinDeg": p["pitch_soft_min"], "kPitchSoftMaxDeg": p["pitch_soft_max"],
        "kYawSoftMinDeg": -p["yaw_soft_max"], "kYawSoftMaxDeg": p["yaw_soft_max"],
    }.items():
        obs = report["fw"]["repo_config_check"]["constants_observed"][name]
        compare("FW core constants", name, [value], obs or None)
    # Legacy desktop and target dimensions may be conditional; record explicit evidence
    # without claiming the route-specific preprocessor selection has been compiled.
    cfg = report["fw"]["repo_config_check"]["constants_observed"]
    compare("FW core constants", "466x466 declared as possible size", True,
            466 in cfg["kScreenWidth"] and 466 in cfg["kScreenHeight"])
    counts = dict(Counter(c["status"] for c in comparisons))
    return {
        "status": "FAIL" if counts.get("FAIL") else ("UNKNOWN" if counts.get("UNKNOWN") else "PASS"),
        "counts": counts,
        "comparisons": comparisons,
    }


def main() -> None:
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--rerun-dfm", action="store_true", help="Regenerate DFM owner metrics before audit (writes dfm/dfm_metrics.json).")
    cli.add_argument("--strict", action="store_true", help="Exit nonzero if an independent core check fails or is unknown.")
    args = cli.parse_args()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    report = {
        "generated_utc": datetime.now(timezone.utc).isoformat(),
        "cad": audit_cad(),
        "ee": audit_ee(),
        "fw": audit_fw(),
        "dfm": audit_dfm(args.rerun_dfm),
    }
    report["cross_team_baseline"] = cross_check_baseline(report)
    paths = [Path(__file__), CAD_DIR / "cad_metrics.json", CAD_DIR / "build_evt_cad.py",
             EE_DIR / "ee_metrics.json", EE_DIR / "verify_ee_budget.py", EE_DIR / "BOM_EVT_AND_MP.csv",
             EE_DIR / "PINOUT_AND_BUS.md", FW_DIR / "fw_perf_metrics.json", FW_DIR / "sim_ux_metrics.py",
             DFM_DIR / "dfm_metrics.json", DFM_DIR / "verify_tolerance_rss.py",
             REPO_DIR / "libs/pet_core/include/pet/config.h"]
    paths.extend(sorted((CAD_DIR / "stl").glob("*.stl")))
    paths.extend(sorted((REPO_DIR / "apps").glob("firmware_*/sdkconfig.defaults")))
    report["input_fingerprints"] = [file_digest(p) for p in paths if p.exists()]
    out_path = OUT_DIR / "cross_check_results.json"
    out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {out_path}")
    for k in ("cad", "ee", "fw", "dfm"):
        print(f"  [{k}] exists={report[k]['exists']}")
    print("CAD STLs:", len(report["cad"]["stl_results"]), "Renders:", report["cad"]["renders_found"])
    print("EE files:", report["ee"]["files"])
    print("FW files:", report["fw"]["files"])
    print("DFM files:", report["dfm"]["files"])
    print("Base assembly:", report["cad"].get("base_assembly_check", {}).get("status", "UNKNOWN"))
    print("Support polygon:", report["cad"].get("support_polygon_check", {}).get("status", "UNKNOWN"))
    print("Ring PCB nominal geometry:", report["cad"].get("ring_pcb_geometry_check", {}).get("status", "UNKNOWN"))
    print("Pre-correction EVT force targets met (model):", report["cad"].get("support_polygon_check", {}).get("pre_correction_evt_push_gate_comparison", {}).get("conservative_model_meets", "UNKNOWN"))
    print("Head supply original peak 4.5V target met (model):", report["ee"]["head_supply_check"].get("original_peak", {}).get("meets_4p5V_target", "UNKNOWN"))
    print("Cross-team baseline:", report["cross_team_baseline"].get("counts", {}))
    stls = report["cad"]["stl_results"]
    check_statuses = [report["cad"].get("base_assembly_check", {}).get("status"),
                      report["cad"].get("support_polygon_check", {}).get("status"),
                      report["cad"].get("ring_pcb_geometry_check", {}).get("status"),
                      report["ee"]["head_supply_check"]["status"],
                      report["cross_team_baseline"]["status"]]
    if args.strict and (len(stls) != 8 or any(not s.get("watertight_strict") for s in stls) or any(s != "PASS" for s in check_statuses)):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
