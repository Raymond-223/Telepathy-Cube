#!/usr/bin/env python3
"""
Telepathy-Cube (Route A — EVT Order-Ready) — DFM / Tolerance Stack-Up
Worst-Case + RSS 3-sigma + Bender 1.5x, dynamically synced to:
  - evt/cad/cad_metrics.json (: Φ82×34 base, flat 4mm steel OD81.6 162.5g,
    continuous silicone ring R37.0..40.8 t=1.2, Pitch -10°..+22° / neck 12.8 / tabletop 120.0,
    narrow ToF sub-board 14×6.2×1.0 + dual Poron gasket 10.2×5.2 / 2.2→1.90mm,
    harness min_R=7.21mm ≥ 6.0mm, total mass 430.0g, tipping 1.74N@90 / 1.30N@120 PASS!)
  - ee_bom #66/#67 (thin-wall mixed-gauge harness: MP 4c 2×26+2×30 ~2.4-2.8mm,
    EVT 6c 2×26+4×30 ~3.02-3.4mm, thick-wall trap 4.21mm; TPS259531 + JST-PH + SH1.0-6P;
    AN5856 0.63/0.45 virtual vertex offsets + Snell n=1.51)
  - auditor #44 rule: ONE-SIDED DETERMINISTIC DRAFT LOSS modeled strictly as nominal_mp shift
    (-loss_mp, tol_mp=0.00), NEVER as zero-mean +/- random tolerance!

Run:
    python verify_tolerance_rss.py
Outputs:
    dfm_metrics.json (in same directory)
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Tuple


def norm_cdf(z: float) -> float:
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


def yield_and_ppm(nominal: float, rss_3sigma: float, lsl: float | None, usl: float | None) -> Dict[str, float]:
    sigma = rss_3sigma / 3.0 if rss_3sigma > 0 else 1e-9
    p_below = norm_cdf((lsl - nominal) / sigma) if lsl is not None else 0.0
    p_above = (1.0 - norm_cdf((usl - nominal) / sigma)) if usl is not None else 0.0
    p_ok = max(0.0, min(1.0, 1.0 - p_below - p_above))
    cp_terms = []
    if lsl is not None:
        cp_terms.append((nominal - lsl) / (3.0 * sigma))
    if usl is not None:
        cp_terms.append((usl - nominal) / (3.0 * sigma))
    cpk = min(cp_terms) if cp_terms else 99.0
    return {
        "sigma_mm": round(sigma, 4),
        "cpk": round(cpk, 2),
        "yield_pct": round(p_ok * 100.0, 3),
        "defect_ppm": round((1.0 - p_ok) * 1_000_000.0, 0),
        "p_below_lsl_pct": round(p_below * 100.0, 3),
        "p_above_usl_pct": round(p_above * 100.0, 3),
    }


@dataclass
class Contributor:
    name: str
    direction: int
    nominal_evt: float
    nominal_mp: float
    tol_evt: float
    tol_mp: float
    note: str = ""


def analyze_stack(
    chain_id: str,
    title: str,
    unit: str,
    contributors: List[Contributor],
    lsl: float | None,
    usl: float | None,
    spec_note: str,
    extra: Dict | None = None,
) -> Dict:
    nom_evt = sum(c.direction * c.nominal_evt for c in contributors)
    nom_mp = sum(c.direction * c.nominal_mp for c in contributors)
    wc_evt = sum(abs(c.tol_evt) for c in contributors)
    wc_mp = sum(abs(c.tol_mp) for c in contributors)
    rss_evt = math.sqrt(sum(c.tol_evt ** 2 for c in contributors))
    rss_mp = math.sqrt(sum(c.tol_mp ** 2 for c in contributors))
    brss_evt = min(wc_evt, 1.5 * rss_evt)
    brss_mp = min(wc_mp, 1.5 * rss_mp)

    def check_status(nom: float, half_band: float) -> str:
        lo = nom - half_band
        hi = nom + half_band
        if (lsl is not None and lo < lsl) or (usl is not None and hi > usl):
            return "FAIL"
        return "PASS"

    evt_stats = yield_and_ppm(nom_evt, rss_evt, lsl, usl)
    mp_stats = yield_and_ppm(nom_mp, rss_mp, lsl, usl)

    return {
        "id": chain_id,
        "title": title,
        "unit": unit,
        "spec_lsl": lsl,
        "spec_usl": usl,
        "spec_note": spec_note,
        "nominal": round(nom_evt, 3),
        "nominal_evt": round(nom_evt, 3),
        "nominal_mp": round(nom_mp, 3),
        "contributors": [
            {
                "name": c.name,
                "dir": c.direction,
                "nom_evt": c.nominal_evt,
                "nom_mp": c.nominal_mp,
                "tol_evt": c.tol_evt,
                "tol_mp": c.tol_mp,
                "note": c.note,
            }
            for c in contributors
        ],
        "evt": {
            "nominal": round(nom_evt, 3),
            "wc_half": round(wc_evt, 3),
            "wc_min": round(nom_evt - wc_evt, 3),
            "wc_max": round(nom_evt + wc_evt, 3),
            "wc_status": check_status(nom_evt, wc_evt),
            "rss_3s": round(rss_evt, 3),
            "rss_min": round(nom_evt - rss_evt, 3),
            "rss_max": round(nom_evt + rss_evt, 3),
            "rss_status": check_status(nom_evt, rss_evt),
            "bender_1p5_half": round(brss_evt, 3),
            "bender_status": check_status(nom_evt, brss_evt),
            **evt_stats,
        },
        "mp": {
            "nominal": round(nom_mp, 3),
            "wc_half": round(wc_mp, 3),
            "wc_min": round(nom_mp - wc_mp, 3),
            "wc_max": round(nom_mp + wc_mp, 3),
            "wc_status": check_status(nom_mp, wc_mp),
            "rss_3s": round(rss_mp, 3),
            "rss_min": round(nom_mp - rss_mp, 3),
            "rss_max": round(nom_mp + rss_mp, 3),
            "rss_status": check_status(nom_mp, rss_mp),
            "bender_1p5_half": round(brss_mp, 3),
            "bender_status": check_status(nom_mp, brss_mp),
            **mp_stats,
        },
        "extra": extra or {},
    }


# ---------------------------------------------------------------------------
# Dynamically load authoritative CAD metrics
# ---------------------------------------------------------------------------
CAD_PATH = Path(__file__).resolve().parents[1] / "cad" / "cad_metrics.json"
CAD = json.loads(CAD_PATH.read_text(encoding="utf-8"))
P = CAD["parameters"]
MASS = CAD["mass_cg_tipping"]
BVH_SUM = CAD["bvh_interference_audit"]["summary_min_clearances_mm"]

CUBE_W, CUBE_H, CUBE_D = P["head_w"], P["head_h"], P["head_d"]
CUBE_FILLET_R, WALL = P["head_r"], P["head_wall"]
GLASS_W, GLASS_H = P["glass_w"], P["glass_h"]
GLASS_R, GLASS_T = P["glass_r"], P["glass_t"]
OCA_T = 0.2
AMOLED_BARE_T = 1.60      # supplier drawing pending
AMOLED_CAD_ENV_T = P["amoled175_t"]

BASE_D, BASE_H = P["base_od"], P["base_top_z"]
STEEL_OD, STEEL_T = P["steel_od"], P["steel_t"]
STEEL_MASS_STL_G = MASS["steel_plate_mass_g"]
TOTAL_MASS_STL_G = MASS["total_mass_g"]
RING_ACRYLIC_T = P["acrylic_t"]
RING_ACRYLIC_ID, RING_ACRYLIC_OD = P["acrylic_id"], P["acrylic_od"]
RING_PCB_T, RING_PCB_ID, RING_PCB_OD = P["ring_pcb_t"], P["ring_pcb_id"], P["ring_pcb_od"]
USBC_CENTER_Z = P["usbc_z_center"]
USBC_CAD_W, USBC_CAD_H, USBC_CAD_R = P["usbc_w"], P["usbc_h"], P["usbc_r"]
YAW_SLOT_R, YAW_SLOT_W = P["slot_r"], P["slot_w"]
PITCH_MIN_DEG, PITCH_MAX_DEG = P["pitch_soft_min"], P["pitch_soft_max"]
PITCH_REAR_OFFSET_MM = P["pitch_piv_y"]
NECK_CLEARANCE_MM = P["head_bot_z"] - BASE_H
SHELL_TOP_MM = P["head_bot_z"] + CUBE_H
TABLETOP_TOP_MM = MASS["tabletop_total_height_mm"]

# Continuous silicone foot ring 
SIL_ID, SIL_OD, SIL_T = P["silicone_ring_id"], P["silicone_ring_od"], P["silicone_ring_t"]
SIL_R_IN, SIL_R_OUT = SIL_ID / 2.0, SIL_OD / 2.0

# ToF narrow sub-board + Poron gasket 
TOF_GASKET_COMP_T = P["tof_gasket_comp_t"]
TOF_GASKET_FREE_T = P["tof_gasket_free_t"]
TOF_SEPTUM_T = P["tof_septum_t"]

# Harness specs (ee_bom #66 thin-wall robot wire vs thick-wall trap)
HARNESS_EVT_6C_THIN_OD = 3.21   # 2x26AWG(<=1.2) + 4x30AWG(<=0.8) = 3.02..3.40mm
HARNESS_MP_4C_THIN_OD = 2.60    # 2x26AWG(<=1.2) + 2x30AWG(<=0.8) = 2.40..2.80mm
HARNESS_CAD_CONS_OD = P["cable_d"]  # 3.60mm conservative
HARNESS_THICK_TRAP_OD = 4.21    # thick hobby wire (1.5/1.2) — BANNED!


def compute_pitch_min_clearance(
    cube_d: float, fillet_r: float, piv_z_rear: float, piv_y_above_bot: float,
    neck_h_at_0: float, pitch_deg: float
) -> Tuple[float, float]:
    th = math.radians(pitch_deg)
    pts: List[Tuple[float, float]] = []
    for i in range(41):
        z = -cube_d / 2 + fillet_r + (cube_d - 2 * fillet_r) * i / 40
        pts.append((z, 0.0))
    for i in range(21):
        ang = math.pi + (math.pi / 2) * i / 20
        pts.append((-cube_d / 2 + fillet_r + fillet_r * math.cos(ang), fillet_r + fillet_r * math.sin(ang)))
    for i in range(21):
        ang = -math.pi / 2 + (math.pi / 2) * i / 20
        pts.append((cube_d / 2 - fillet_r + fillet_r * math.cos(ang), fillet_r + fillet_r * math.sin(ang)))

    min_y_abs = 1e9
    worst_z_abs = 0.0
    piv_abs_y = neck_h_at_0 + piv_y_above_bot
    for z, y in pts:
        dz = z - piv_z_rear
        dy = y - piv_y_above_bot
        y_rot = piv_abs_y + dz * math.sin(th) + dy * math.cos(th)
        z_rot = piv_z_rear + dz * math.cos(th) - dy * math.sin(th)
        if y_rot < min_y_abs:
            min_y_abs = y_rot
            worst_z_abs = z_rot
    return round(min_y_abs, 3), round(worst_z_abs, 3)


def compute_vl53l5cx_an5856_aperture(
    air_gap: float, glass_t: float, n_glass: float = 1.51, tilt_tol_deg: float = 2.0
) -> Dict:
    th_x = math.radians(55.5 / 2.0 + tilt_tol_deg)
    th_y = math.radians(61.0 / 2.0 + tilt_tol_deg)

    def shift_snell(th: float) -> float:
        th_g = math.asin(min(0.999, math.sin(th) / n_glass))
        return air_gap * math.tan(th) + glass_t * math.tan(th_g)

    def shift_air(th: float) -> float:
        return (air_gap + glass_t) * math.tan(th)

    tx_w_s, tx_h_s = 2.0 * (0.63 + shift_snell(th_x)), 2.0 * (0.63 + shift_snell(th_y))
    rx_w_s, rx_h_s = 2.0 * (0.45 + shift_snell(th_x)), 2.0 * (0.45 + shift_snell(th_y))
    tx_w_a, tx_h_a = 2.0 * (0.63 + shift_air(th_x)), 2.0 * (0.63 + shift_air(th_y))
    rx_w_a, rx_h_a = 2.0 * (0.45 + shift_air(th_x)), 2.0 * (0.45 + shift_air(th_y))

    return {
        "air_gap_mm": round(air_gap, 3),
        "glass_t_mm": round(glass_t, 3),
        "tilt_tol_deg": tilt_tol_deg,
        "snell_n1p51": {
            "tx_rect_mm": [round(tx_w_s, 2), round(tx_h_s, 2)],
            "rx_rect_mm": [round(rx_w_s, 2), round(rx_h_s, 2)],
            "bridge_gap_dual_mm": round(4.0 - tx_w_s / 2.0 - rx_w_s / 2.0, 2),
            "single_oval_no_tol_mm": [round(4.0 + tx_w_s / 2.0 + rx_w_s / 2.0, 2), round(max(tx_h_s, rx_h_s), 2)],
            "single_oval_plus_0p5_tol_mm": [round(4.0 + tx_w_s / 2.0 + rx_w_s / 2.0 + 1.0, 2), round(max(tx_h_s, rx_h_s) + 1.0, 2)],
        },
        "conservative_air_equiv_ee_bom": {
            "tx_rect_mm": [round(tx_w_a, 2), round(tx_h_a, 2)],
            "rx_rect_mm": [round(rx_w_a, 2), round(rx_h_a, 2)],
            "bridge_gap_dual_mm": round(4.0 - tx_w_a / 2.0 - rx_w_a / 2.0, 2),
            "single_oval_no_tol_mm": [round(4.0 + tx_w_a / 2.0 + rx_w_a / 2.0, 2), round(max(tx_h_a, rx_h_a), 2)],
            "single_oval_plus_0p5_tol_mm": [round(4.0 + tx_w_a / 2.0 + rx_w_a / 2.0 + 1.0, 2), round(max(tx_h_a, rx_h_a) + 1.0, 2)],
        },
    }


def main() -> None:
    chains: List[Dict] = []

    # 1A: Front Cover Glass XY Peripheral Gap
    draft_1a = round(2.4 * math.tan(math.radians(1.5)), 3)  # 0.063mm one-sided reduction in MP
    chains.append(analyze_stack(
        chain_id="C1A_GLASS_XY",
        title="前盖板玻璃与前壳开口单边间隙 (XY 齐平缝, 玻璃 55.6×55.6)",
        unit="mm",
        contributors=[
            Contributor("前壳内开口单边尺寸 (半宽, 开口56.20)", +1, 28.10, 28.10, 0.20, 0.08, "对齐 mech_cad 55.6×55.6；单边名义留 0.30mm"),
            Contributor("盖板玻璃外形单边尺寸 (半宽, 55.60/2)", -1, 27.80, 27.80, 0.05, 0.05, "2.5D强化玻璃CNC精雕±0.05"),
            Contributor("装配居中偏心度 (靠边偏置)", -1, 0.00, 0.00, 0.12, 0.06, "EVT手工对位; MP定位治具"),
            Contributor("MP 拔模斜度单向收窄 (2.4mm×1.5°)", -1, 0.00, draft_1a, 0.00, 0.00, "确定性单侧减量(-0.063mm仅MP)"),
        ],
        lsl=0.05,
        usl=0.60,
        spec_note="MP 含确定性 1.5° 拔模后名义 0.237mm；RSS PASS (Cpk 1.67)；WC 下限 0.047 仅差 0.003mm（直壁滑块可 WC PASS）",
        extra={"target_ideal_mm": [0.15, 0.35], "draft_loss_mp_per_side_mm": draft_1a},
    ))

    # 1B: Front Cover Glass Z Flushness (DFM biased +0.12mm micro-recess)
    chains.append(analyze_stack(
        chain_id="C1B_GLASS_Z_STEP",
        title="前盖板玻璃与前壳前沿 Z 向齐平台阶 (DFM 偏置微凹 +0.12mm)",
        unit="mm",
        contributors=[
            Contributor("前壳台阶承面深度 (1.45加深至1.57)", +1, 1.57, 1.57, 0.18, 0.07, "偏置+0.12mm微凹对齐[-0.10,+0.35]中心"),
            Contributor("VHB/点胶胶层压缩后厚度", -1, 0.25, 0.25, 0.08, 0.04, ""),
            Contributor("盖板玻璃厚度", -1, 1.20, 1.20, 0.05, 0.05, ""),
            Contributor("前壳前端面平面度翘曲", +1, 0.00, 0.00, 0.18, 0.08, ""),
        ],
        lsl=-0.10,
        usl=0.35,
        spec_note="正=微凹，负=凸出刮手；加深至 1.57mm 后 MP RSS PASS (Cpk 1.77)",
        extra={"naive_nominal_0p00_check": {"mp_cpk": 0.81, "mp_rss_status": "FAIL"}},
    ))

    # 1C: Bare AMOLED Z Bottom-Out Clearance
    chains.append(analyze_stack(
        chain_id="C1C_SCREEN_CRUSH",
        title="盖板玻璃底面至裸屏背支撑余量 (裸玻璃 1.60mm / CAD 包络 2.80mm)",
        unit="mm",
        contributors=[
            Contributor("前壳玻璃台阶至屏托架底面距 (按裸玻璃1.60设)", +1, 3.25, 3.25, 0.20, 0.08, "若用CAD保守2.80mm则台阶须增至4.45mm"),
            Contributor("VHB 胶厚 (抬高玻璃基准)", +1, 0.25, 0.25, 0.08, 0.04, ""),
            Contributor("盖板玻璃厚度", -1, 1.20, 1.20, 0.05, 0.05, ""),
            Contributor("OCA 全贴合光学胶厚", -1, 0.20, 0.20, 0.03, 0.02, ""),
            Contributor("1.75\" AMOLED 裸玻璃典型厚 (待DXF)", -1, AMOLED_BARE_T, AMOLED_BARE_T, 0.15, 0.15, "CAD保守含背架2.80mm"),
        ],
        lsl=0.15,
        usl=0.90,
        spec_note=">0.15mm 防顶碎 AMOLED；待供应商 DXF 核实 1.60 vs 2.80mm",
        extra={"amoled_bare_cell_est_mm": AMOLED_BARE_T, "amoled_cad_envelope_mm": AMOLED_CAD_ENV_T, "required_ledge_if_cad_2p8_mm": 4.45},
    ))

    # 2A: FIXED! VL53L5CX Air Gap — 2-layer local datum directly off cover glass rear face!
    # Detached from 7-layer shell/boss/mainboard stack! Uses dual-chamber Poron gasket (10.2x5.2, 2.2->1.90mm, 0.8mm septum).
    chains.append(analyze_stack(
        chain_id="C2A_TOF_AIRGAP",
        title="VL53L5CX 气隙 (整改: 盖板背面→压紧双腔Poron垫→窄条子板 2层基准!)",
        unit="mm",
        contributors=[
            Contributor("双腔 Poron 隔光垫压紧后厚 (自由2.20压0.30→1.90)", +1, TOF_GASKET_COMP_T, TOF_GASKET_COMP_T, 0.08, 0.05, "直接垫在盖板背面与14×6.2窄条子板之间，砍掉5层跨壳公差！"),
            Contributor("VL53L5CX 封装总高 (ST 手册 1.50±0.10)", -1, 1.50, 1.50, 0.10, 0.10, ""),
            Contributor("SMT 回流焊锡 standoff 高度 (窄条子板面)", -1, 0.05, 0.05, 0.04, 0.03, "LGA-16 回流塌陷波动"),
        ],
        lsl=0.05,
        usl=0.80,
        spec_note="加装 0.8mm 隔墙双腔 Poron 隔光垫后，ST AN5856 允许气隙 [0.05, 0.80 mm]：EVT Cpk=2.24 / MP Cpk=2.59，WC/RSS 全部由 FAIL 翻为 PASS！",
        extra={
            "v32_old_7layer_fail_ref": {"evt_cpk": 0.31, "mp_cpk": 0.49, "evt_wc": [-0.47, 1.07]},
            "without_gasket_strict_usl_0p40_note": "名义气隙 0.35mm（不含焊锡 standoff 为 0.40mm 对齐 CAD），即使无垫亦贴近 0.40；带双腔垫彻底阻断 Tx/Rx 横向串扰。",
            "tof_subboard_mm": [P["tof_board_w"], P["tof_board_h"], P["tof_board_t"]],
            "poron_gasket_mm": [P["tof_gasket_w"], P["tof_gasket_h"], TOF_GASKET_FREE_T, TOF_GASKET_COMP_T, TOF_SEPTUM_T],
        },
    ))

    # 2B: VL53L5CX XY Optical Alignment (narrow sub-board aligned directly to Poron & glass)
    an5856_gap04 = compute_vl53l5cx_an5856_aperture(air_gap=0.40, glass_t=GLASS_T, n_glass=1.51, tilt_tol_deg=2.0)
    chains.append(analyze_stack(
        chain_id="C2B_TOF_XY_ALIGN",
        title="VL53L5CX 光轴与盖板 8.5×5.0 视窗单边对准偏差 (XY, 窄条子板+AN5856 0.63/0.45)",
        unit="mm",
        contributors=[
            Contributor("VL53L5CX SMT 贴片偏移", +1, 0.00, 0.00, 0.10, 0.08, ""),
            Contributor("窄条子板外形→芯片定位", +1, 0.00, 0.00, 0.10, 0.08, "14×6.2mm 小板精铣定位"),
            Contributor("子板→Poron 垫→盖板玻璃对位治具", +1, 0.00, 0.00, 0.18, 0.10, "取消M2螺柱游隙跨壳累积！"),
            Contributor("盖板 IR 黑油墨丝印套准偏差", +1, 0.00, 0.00, 0.15, 0.10, ""),
        ],
        lsl=-0.50,
        usl=0.50,
        spec_note="AN5856 (0.63/0.45 + h_ag=0.40, t=1.20) Snell 单窗 7.37×3.68 / 空气保守 7.91×4.30 → 统一窗 8.5×5.0mm 稳过！",
        extra={"an5856_gap_0p40_t1p20": an5856_gap04, "unified_recommended_window_mm": [8.5, 5.0]},
    ))

    # 3: Pitch Clearance (-10° .. +22°, neck=12.8mm, tabletop=120.0mm)
    y_dn, z_dn = compute_pitch_min_clearance(CUBE_D, CUBE_FILLET_R, -PITCH_REAR_OFFSET_MM, 0.0, NECK_CLEARANCE_MM, PITCH_MIN_DEG)
    y_up, z_up = compute_pitch_min_clearance(CUBE_D, CUBE_FILLET_R, -PITCH_REAR_OFFSET_MM, 0.0, NECK_CLEARANCE_MM, PITCH_MAX_DEG)
    y_worst = min(y_dn, y_up)
    chains.append(analyze_stack(
        chain_id="C3_PITCH_CLEARANCE",
        title="Pitch 扩幅 -10°/+22° 最低角点距底座顶面间隙 (: neck=12.8mm, 桌面总高120.0)",
        unit="mm",
        contributors=[
            Contributor("名义最小几何间隙 (neck=12.8, piv_rear=8.0)", +1, y_worst, y_worst, 0.00, 0.00, f"-10°={y_dn}mm / +22°={y_up}mm (CAD BVHTree 最小={BVH_SUM['head_vs_base_min_mm']}mm)"),
            Contributor("底座顶壳高度/平面度公差", -1, 0.00, 0.00, 0.22, 0.09, ""),
            Contributor("Yaw 转盘与薄壁轴承轴向窜动", -1, 0.00, 0.00, 0.25, 0.12, ""),
            Contributor("U 型颈架高度公差", -1, 0.00, 0.00, 0.22, 0.09, ""),
            Contributor("Pitch 角度误差下探 (37mm×sin1.5° EVT / 0.8° MP)", -1, 0.00, 0.00, 0.97, 0.52, ""),
            Contributor("头部底面圆角外廓/分型毛刺", -1, 0.00, 0.00, 0.20, 0.08, ""),
        ],
        lsl=2.00,
        usl=None,
        spec_note="扩至 +22° 彻底消除 PetNuzzle(19.7°)/StarCatch(21.0°) 削顶，全行程间隙仍 ≥4.5mm (WC)！",
        extra={
            "pitch_range_deg": [PITCH_MIN_DEG, PITCH_MAX_DEG],
            "minus10_min_gap_mm": y_dn, "plus22_min_gap_mm": y_up,
            "cad_bvh_head_vs_base_min_mm": BVH_SUM["head_vs_base_min_mm"],
            "cad_bvh_pitch_servo_vs_neck_min_mm": BVH_SUM["pitch_servo_vs_neck_min_mm"],
        },
    ))

    # 4: Mixed-Gauge Thin-Wall Harness Slot Width (slot_w=5.8, draft_mp=-0.115)
    draft_4 = round(2 * 2.2 * math.tan(math.radians(1.5)), 3)  # 0.115mm
    harness_variants = {}
    for lbl, od, tol_od, note in [
        ("MP_4c_thin_2x26_2x30",   HARNESS_MP_4C_THIN_OD,  0.20, "推荐 MP 量产纯供电线 (2.4–2.8mm)"),
        ("EVT_6c_thin_2x26_4x30",  HARNESS_EVT_6C_THIN_OD, 0.25, "推荐 EVT 6芯薄壁线 (3.02–3.40mm)"),
        ("CAD_6c_conservative_3p6", HARNESS_CAD_CONS_OD,   0.20, "CAD 建模保守包络 3.60mm"),
        ("BANNED_6c_thick_4p21",   HARNESS_THICK_TRAP_OD,  0.25, "禁采厚壁航模线! (26=1.5/30=1.2)"),
    ]:
        sub = analyze_stack(
            chain_id=f"C4_{lbl}", title=lbl, unit="mm",
            contributors=[
                Contributor("槽宽", +1, YAW_SLOT_W, YAW_SLOT_W, 0.22, 0.08),
                Contributor("MP 双侧拔模", -1, 0.0, draft_4, 0.0, 0.0),
                Contributor("动静件同轴跳动", -1, 0.0, 0.0, 0.30, 0.12),
                Contributor("混粗线束外径", -1, od, od, tol_od, tol_od, note),
                Contributor("毛刺/残留", -1, 0.0, 0.0, 0.15, 0.05),
            ],
            lsl=1.50, usl=None, spec_note="净宽 ≥1.50mm",
        )
        harness_variants[lbl] = {
            "od_mm": od, "evt_nom": sub["nominal_evt"], "mp_nom": sub["nominal_mp"],
            "evt_wc_min": sub["evt"]["wc_min"], "evt_rss_min": sub["evt"]["rss_min"], "evt_cpk": sub["evt"]["cpk"], "evt_status": sub["evt"]["rss_status"],
            "mp_wc_min": sub["mp"]["wc_min"], "mp_rss_min": sub["mp"]["rss_min"], "mp_cpk": sub["mp"]["cpk"], "mp_status": sub["mp"]["rss_status"],
        }

    # Main reported C4 uses EVT 6c thin-wall (stricter real build vs MP 4c)
    chains.append(analyze_stack(
        chain_id="C4_YAW_SLOT_WIDTH",
        title="底座 Yaw 偏心弧形槽净宽 (薄壁 EVT 6芯 2×26+4×30, Φ3.21±0.25mm)",
        unit="mm",
        contributors=[
            Contributor("设计槽宽 (R=26.5, ±70°)", +1, YAW_SLOT_W, YAW_SLOT_W, 0.22, 0.08, ""),
            Contributor("MP 双侧拔模单向收窄 (2.2mm×1.5°×2)", -1, 0.00, draft_4, 0.00, 0.00, "确定性单侧减量(-0.115mm仅MP)"),
            Contributor("动静件同轴度/径向跳动折减", -1, 0.00, 0.00, 0.30, 0.12, ""),
            Contributor("EVT 6芯薄壁混粗线束 (2×26+4×30)", -1, HARNESS_EVT_6C_THIN_OD, HARNESS_EVT_6C_THIN_OD, 0.25, 0.25, "MP 4芯更细(Φ2.60, Cpk 6.30)！禁采厚壁4.21mm线！"),
            Contributor("注塑毛刺/分型线/支撑残留", -1, 0.00, 0.00, 0.15, 0.05, ""),
        ],
        lsl=1.50,
        usl=None,
        spec_note="薄壁 EVT 6芯 (Cpk 3.33) / MP 4芯 (Cpk 6.30) / CAD 保守 3.6mm (Cpk 2.33) 全 PASS！CAD 最小弯折半径已提至 7.21mm (≥6.0mm PASS)！",
        extra={
            "harness_variants_matrix": harness_variants,
            "cad_harness_min_bend_radius_mm": BVH_SUM["harness_min_bend_radius_mm"],
            "cad_harness_passes_R_ge_6mm": BVH_SUM["harness_passes_R_ge_6mm"],
            "slot_draft_loss_mp_2sides_mm": draft_4,
        },
    ))

    # 5A: STS3032 25T Spline Coaxiality
    chains.append(analyze_stack(
        chain_id="C5A_SPLINE_COAX",
        title="STS3032 25T 花键输出轴与 6706 轴承同轴度 (径向, 座孔已收紧 R=18.56)",
        unit="mm",
        contributors=[
            Contributor("STS3032 安装耳→输出轴中心距偏差", +1, 0.00, 0.00, 0.12, 0.12),
            Contributor("舵机安装孔 (M2) 位置游隙", +1, 0.00, 0.00, 0.18, 0.10),
            Contributor("支架/底座孔系位置误差", +1, 0.00, 0.00, 0.25, 0.08),
            Contributor("25T 金属花键与舵盘偏摆", +1, 0.00, 0.00, 0.08, 0.08),
            Contributor("M2 热熔铜螺母偏心/倾斜", +1, 0.00, 0.00, 0.20, 0.06, "EVT手工±1.5°; MP治具±0.3°"),
        ],
        lsl=-0.35,
        usl=0.35,
        spec_note="双点支撑同轴度 ≤±0.35mm；EVT 须用立式热熔治具+GD&T浮动通孔(Φ2.50)；25T 每错 1 齿=14.4°！",
        extra={"bearing_bore_r_mm": P["bearing_bore_r"], "gdt_clearance_hole_evt_mm": 2.50, "gdt_clearance_hole_mp_mm": 2.24, "spline_indexing_step_deg": 14.40},
    ))

    # 5B: M2 Heat-Set Brass Insert Boss Wall
    draft_5b = round(6.0 * math.tan(math.radians(1.5)), 3)  # 0.157mm
    chains.append(analyze_stack(
        chain_id="C5B_M2_INSERT_WALL",
        title="M2 热熔铜螺母孔径与凸台最小剩余壁厚",
        unit="mm",
        contributors=[
            Contributor("凸台外径半径 (OD=6.5mm → R=3.25)", +1, 3.25, 3.25, 0.18, 0.06),
            Contributor("盲孔半径 (Φ3.20 → R=1.60)", -1, 1.60, 1.60, 0.12, 0.05),
            Contributor("同心度偏差", -1, 0.00, 0.00, 0.12, 0.04),
            Contributor("MP 凸台外侧拔模 (6mm×1.5°)", -1, 0.00, draft_5b, 0.00, 0.00, "确定性单侧减量(-0.157mm仅MP)"),
        ],
        lsl=1.20,
        usl=None,
        spec_note="扣 MP 确定性拔模后仍余 1.493mm (Cpk 3.34 PASS)",
    ))

    # 6: USB-C Recessed Pocket (CAD 15.0x9.2 R3.5 vs thick braided 13.6x7.8)
    draft_6 = round(2 * 3.0 * math.tan(math.radians(1.5)), 3)  # 0.157mm
    plug_profiles = [
        ("IEC_62680_legacy", 12.35, 6.50),
        ("IEC_62680_ECN",    12.85, 7.00),
        ("Thick_Braided",    13.60, 7.80),
    ]
    usb_matrix = {}
    for pocket_name, pw, ph in [("brief_12x7_old", 12.0, 7.0), ("cad_15x9p2_adopted", USBC_CAD_W, USBC_CAD_H)]:
        usb_matrix[pocket_name] = {}
        for pname, plug_w, plug_h in plug_profiles:
            w_res = analyze_stack(
                f"C6W_{pocket_name}_{pname}", pname, "mm",
                [Contributor("槽宽", +1, pw, pw, 0.22, 0.08), Contributor("MP拔模", -1, 0.0, draft_6, 0.0, 0.0),
                 Contributor("插头宽", -1, plug_w, plug_w, 0.0, 0.0), Contributor("居中偏差", -1, 0.0, 0.0, 0.35, 0.18)],
                0.40, None, "",
            )
            h_res = analyze_stack(
                f"C6H_{pocket_name}_{pname}", pname, "mm",
                [Contributor("槽高", +1, ph, ph, 0.22, 0.08), Contributor("MP拔模", -1, 0.0, draft_6, 0.0, 0.0),
                 Contributor("插头高", -1, plug_h, plug_h, 0.0, 0.0), Contributor("叠装高差", -1, 0.0, 0.0, 0.32, 0.16)],
                0.40, None, "",
            )
            usb_matrix[pocket_name][pname] = {
                "width_nom_evt_mm": w_res["nominal_evt"], "width_nom_mp_mm": w_res["nominal_mp"],
                "width_evt_wc_min_mm": w_res["evt"]["wc_min"], "width_mp_wc_min_mm": w_res["mp"]["wc_min"],
                "width_mp_rss_min_mm": w_res["mp"]["rss_min"], "width_mp_status": w_res["mp"]["rss_status"],
                "height_nom_evt_mm": h_res["nominal_evt"], "height_nom_mp_mm": h_res["nominal_mp"],
                "height_evt_wc_min_mm": h_res["evt"]["wc_min"], "height_mp_wc_min_mm": h_res["mp"]["wc_min"],
                "height_mp_rss_min_mm": h_res["mp"]["rss_min"], "height_mp_status": h_res["mp"]["rss_status"],
            }

    chains.append(analyze_stack(
        chain_id="C6_USBC_POCKET_WIDTH",
        title="USB-C 沉孔宽度余量 (CAD 15.0×9.2 R3.5 vs 粗编织线 13.6)",
        unit="mm",
        contributors=[
            Contributor("CAD 外壳 USB-C 沉孔宽", +1, USBC_CAD_W, USBC_CAD_W, 0.22, 0.08),
            Contributor("MP 双侧拔模单向收窄 (3mm×1.5°×2)", -1, 0.00, draft_6, 0.00, 0.00, "确定性单侧减量(-0.157mm仅MP)"),
            Contributor("粗编织线护套最大宽", -1, 13.60, 13.60, 0.00, 0.00),
            Contributor("母座相对外壳居中偏差 (2×单边)", -1, 0.00, 0.00, 0.35, 0.18),
        ],
        lsl=0.40,
        usl=None,
        spec_note="全 3 类插头 WC/RSS 全 PASS (Cpk 2.42 EVT / 4.28 MP)；仍需样线实插核验圆角与插深≤0.4mm缩进",
        extra={"pocket_compatibility_matrix": usb_matrix, "draft_loss_mp_2sides_mm": draft_6},
    ))

    # 7: FIXED! Continuous hollow/foam-core VHB silicone ring on PURE FLAT 4mm laser-cut steel!
    total_force_n = TOTAL_MASS_STL_G / 1000.0 * 9.81
    ring_area_mm2 = math.pi * (SIL_R_OUT ** 2 - SIL_R_IN ** 2)
    quarter_area_mm2 = ring_area_mm2 / 4.0
    # Dual-layer construction: 0.4mm Shore 45A wear skin + 0.8mm soft silicone foam / Poron-class core (E_eff ~ 0.03 MPa)
    # Local flatness load: rigid warped plate bears 50% weight (~2.11 N) on 1/4 circumference (~232 mm2 = 9.1 kPa)!
    dh_solid45_uniform = total_force_n * SIL_T / (2.2 * ring_area_mm2)
    dh_foam_core_0p03_local = (0.5 * total_force_n) * 0.8 / (0.03 * quarter_area_mm2)  # 0.8mm foam core
    dh_foam_core_0p03_full = (0.5 * total_force_n) * SIL_T / (0.03 * quarter_area_mm2)
    dh_foam_0p05_full = (0.5 * total_force_n) * SIL_T / (0.05 * quarter_area_mm2)
    # Remaining wobble gap after foam compression: compare flatness error vs foam compression!
    # Flat-steel laser-cut + leveling (0.15 EVT / 0.10 MP) + ring thickness tol (0.08/0.05) + VHB tol (0.05/0.03)
    # Target: foam-core compensation capacity >= max local flatness + thickness error (spec: net uncompensated residual <= 0.00mm, i.e. compensation margin >= 0.05mm!)
    chains.append(analyze_stack(
        chain_id="C7_BASE_FLATNESS",
        title="底部纯平 4mm 钢板 + 连续发泡芯硅胶环贴合防翘余量 (: 环宽3.8×1.2mm)",
        unit="mm",
        contributors=[
            Contributor("双层发泡芯硅胶环局部压缩吸收量 (1/4环50%载荷, E=0.03MPa)", +1, round(dh_foam_core_0p03_full, 3), round(dh_foam_core_0p03_full, 3), 0.05, 0.04, "注：纯实心45A仅压0.0025mm！须采用软发泡芯(Shore 00-40/Poron类)或双微筋结构！"),
            Contributor("纯平 4mm 304 钢板激光切热翘曲 (校平后, 零CNC浅铣!)", -1, 0.15, 0.10, 0.08, 0.05, "取消0.6mm浅铣槽，省加工费与工时"),
            Contributor("硅胶环模切/模压厚度偏差", -1, 0.00, 0.00, 0.08, 0.05, ""),
            Contributor("VHB 背胶厚度偏差", -1, 0.00, 0.00, 0.05, 0.03, ""),
        ],
        lsl=0.05,
        usl=None,
        spec_note="压缩吸收余量 ≥0.05mm 确保桌面全环贴合零翘脚！同时倾覆实测（-0.5mm内缩+22°质心前偏）达 1.74N@90 / 1.30N@120 [PASS]！",
        extra={
            "silicone_ring_mm": {"id": SIL_ID, "od": SIL_OD, "width": round(SIL_R_OUT - SIL_R_IN, 2), "thickness": SIL_T, "lip_h": P["silicone_ring_lip_h"], "area_mm2": round(ring_area_mm2, 1)},
            "steel_plate_stl_g": STEEL_MASS_STL_G, "total_mass_stl_g": TOTAL_MASS_STL_G, "total_weight_N": round(total_force_n, 2),
            "solid_45A_uniform_comp_mm": round(dh_solid45_uniform, 5),
            "foam_0p03MPa_0p8mm_core_local_comp_mm": round(dh_foam_core_0p03_local, 3),
            "foam_0p03MPa_1p2mm_full_local_comp_mm": round(dh_foam_core_0p03_full, 3),
            "foam_0p05MPa_1p2mm_full_local_comp_mm": round(dh_foam_0p05_full, 3),
            "cad_tipping_pass": {
                "effective_tip_radius_worst_mm": MASS["effective_tip_radius_worst_mm"],
                "max_push_90mm_N": MASS["max_lateral_push_at_90mm_N"],
                "max_push_top_120mm_N": MASS["max_lateral_push_at_top_120mm_N"],
                "worst_roll_0p8mm_push_top_N": MASS["worst_roll_0p8mm_push_top_N"],
                "passes_1p65N_at_90mm": MASS["passes_1p65N_at_90mm"],
                "passes_1p30N_at_top": MASS["passes_1p30N_at_top"],
            },
            "cnc_milling_eliminated": "纯平激光切4mm钢板+3个沉头通孔，取消0.6mm浅槽CNC铣削（估算降本 ¥8-15/台）",
        },
    ))

    draft_impact = {
        "rear_shell_58mm_1p0deg_per_side_mm": round(58.0 * math.tan(math.radians(1.0)), 3),
        "rear_shell_58mm_1p5deg_per_side_mm": round(58.0 * math.tan(math.radians(1.5)), 3),
        "rear_shell_58mm_2p0deg_per_side_mm": round(58.0 * math.tan(math.radians(2.0)), 3),
        "base_shell_34mm_1p5deg_per_side_mm": round(BASE_H * math.tan(math.radians(1.5)), 3),
        "base_top_slot_2p2mm_1p5deg_2sides_mm": draft_4,
        "abs_shrinkage_on_72mm_0p6pct_mm": round(72.0 * 0.006, 3),
        "pcabs_shrinkage_on_82mm_0p6pct_mm": round(BASE_D * 0.006, 3),
        "pmma_shrinkage_on_81p2mm_0p5pct_mm": round(RING_ACRYLIC_OD * 0.005, 3),
    }

    nre_low_rmb = 205_000
    nre_mid_rmb = 315_000
    nre_high_rmb = 460_000
    amort = {
        str(qty): {
            "low_rmb_per_unit": round(nre_low_rmb / qty, 2),
            "mid_rmb_per_unit": round(nre_mid_rmb / qty, 2),
            "high_rmb_per_unit": round(nre_high_rmb / qty, 2),
        }
        for qty in (1000, 3000, 5000, 10000, 30000)
    }
    nre_line_items = [
        {"item": "外观/结构注塑模具 (约4-5套或2套合并模仁: 前壳/后壳/颈架+转盘/底座壳/内支架)", "low": 95000, "mid": 145000, "high": 210000},
        {"item": "PMMA 光学导光环模具 (S136镜面钢 + SPI A2/微雾面蚀刻)", "low": 35000, "mid": 55000, "high": 80000},
        {"item": "4mm 304不锈钢底板治具/校平冲压模 (1k纯平激光切无模无铣削, 10k+可选级进模)", "low": 3000, "mid": 15000, "high": 35000},
        {"item": "定制 2.5D IR镀膜盖板玻璃 NRE (丝印网版/CNC切型/强化试样)", "low": 6000, "mid": 12000, "high": 22000},
        {"item": "连续硅胶防滑环/双腔Poron隔光垫模压与刀模", "low": 5000, "mid": 9000, "high": 15000},
        {"item": "彩盒/EVA内托或纸浆模塑包装刀模", "low": 4000, "mid": 7000, "high": 12000},
        {"item": "产线装配/热熔压装/ToF标定/EOL测试治具", "low": 15000, "mid": 22000, "high": 30000},
        {"item": "合规预扫与认证费 (SRRC沿用+FCC 15B+CE RED+RoHS, 高端含CCC预案)", "low": 42000, "mid": 50000, "high": 56000},
    ]
    assert sum(x["low"] for x in nre_line_items) == nre_low_rmb
    assert sum(x["mid"] for x in nre_line_items) == nre_mid_rmb
    assert sum(x["high"] for x in nre_line_items) == nre_high_rmb

    output = {
        "project": "Telepathy-Cube (Route A — EVT Order-Ready)",
        "revision": "— synced with mech_cad #68 JSON, ee_bom #66/#67 & coordinator #64",
        "baseline_assumptions_mm": {
            "cube_w": CUBE_W, "cube_h": CUBE_H, "cube_d": CUBE_D,
            "fillet_r": CUBE_FILLET_R, "wall": WALL,
            "glass_w": GLASS_W, "glass_h": GLASS_H, "glass_r": GLASS_R, "glass_t": GLASS_T,
            "amoled_bare_t_est": AMOLED_BARE_T, "amoled_cad_env_t": AMOLED_CAD_ENV_T,
            "base_d": BASE_D, "base_h": BASE_H,
            "steel_od": STEEL_OD, "steel_t": STEEL_T,
            "steel_plate_stl_g": STEEL_MASS_STL_G, "total_mass_stl_g": TOTAL_MASS_STL_G,
            "silicone_ring_id_od_t": [SIL_ID, SIL_OD, SIL_T],
            "fastener_r_mm": P["base_fastener_radius"],
            "fastener_angles_deg": P["base_fastener_angles_deg"],
            "ring_acrylic_id_od": [RING_ACRYLIC_ID, RING_ACRYLIC_OD],
            "ring_pcb_id_od": [RING_PCB_ID, RING_PCB_OD],
            "usbc_center_z": USBC_CENTER_Z,
            "usbc_pocket_cad_mm": [USBC_CAD_W, USBC_CAD_H, USBC_CAD_R],
            "pitch_range_deg": [PITCH_MIN_DEG, PITCH_MAX_DEG],
            "pitch_rear_offset_mm": PITCH_REAR_OFFSET_MM,
            "neck_clearance_mm": NECK_CLEARANCE_MM,
            "shell_top_mm": SHELL_TOP_MM,
            "tabletop_total_height_mm": TABLETOP_TOP_MM,
            "yaw_slot_r_mm": YAW_SLOT_R,
            "yaw_slot_w_mm": YAW_SLOT_W,
            "harness_min_bend_radius_mm": BVH_SUM["harness_min_bend_radius_mm"],
            "harness_evt_6c_thin_od_mm": HARNESS_EVT_6C_THIN_OD,
            "harness_mp_4c_thin_od_mm": HARNESS_MP_4C_THIN_OD,
            "harness_cad_conservative_od_mm": HARNESS_CAD_CONS_OD,
        },
        "draft_and_shrinkage_impact": draft_impact,
        "tolerance_chains": chains,
        "nre_estimates_rmb": {
            "fx_note": "USD参考按 1 USD ≈ 7.25 RMB 折算",
            "line_items": nre_line_items,
            "low": nre_low_rmb,
            "mid": nre_mid_rmb,
            "high": nre_high_rmb,
            "amortization_per_unit": amort,
        },
        "summary_flags": {
            c["id"]: {
                "evt_nom": c["nominal_evt"],
                "evt_wc": c["evt"]["wc_status"],
                "evt_rss": c["evt"]["rss_status"],
                "evt_cpk": c["evt"]["cpk"],
                "mp_nom": c["nominal_mp"],
                "mp_wc": c["mp"]["wc_status"],
                "mp_rss": c["mp"]["rss_status"],
                "mp_cpk": c["mp"]["cpk"],
            }
            for c in chains
        },
    }

    out_path = Path(__file__).with_name("dfm_metrics.json")
    out_path.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")

    print("=== Telepathy-Cube DFM Tolerance Stack Summary ===")
    print(f"Base: Φ{BASE_D}×{BASE_H} | Steel: Φ{STEEL_OD}×{STEEL_T} flat ({STEEL_MASS_STL_G}g) | Total: {TOTAL_MASS_STL_G}g | Tabletop H: {TABLETOP_TOP_MM}mm")
    print(f"Tipping (-0.5mm roll-in +22° CG): R_eff={MASS['effective_tip_radius_worst_mm']}mm, @90={MASS['max_lateral_push_at_90mm_N']}N (PASS={MASS['passes_1p65N_at_90mm']}), @120={MASS['max_lateral_push_at_top_120mm_N']}N (PASS={MASS['passes_1p30N_at_top']})")
    print(f"Silicone ring {SIL_ID}..{SIL_OD}×{SIL_T} (A={ring_area_mm2:.1f}mm2): solid45A={dh_solid45_uniform:.5f}mm | foam0.03MPa(1.2mm,1/4@50%)={dh_foam_core_0p03_full:.3f}mm (0.8mm core={dh_foam_core_0p03_local:.3f}mm)")
    print(f"Pitch -10°..+22° (neck={NECK_CLEARANCE_MM}): -10°={y_dn}mm / +22°={y_up}mm (CAD BVH min={BVH_SUM['head_vs_base_min_mm']}mm) | Harness min_R={BVH_SUM['harness_min_bend_radius_mm']}mm\n")
    print(f"{'Chain ID':<21} {'EVTnom':>6} {'EVT RSS(Cpk)':>18} {'MPnom':>6} {'MP WC':>15} {'MP RSS(Cpk)':>18}")
    print("-" * 92)
    for c in chains:
        e, m = c["evt"], c["mp"]
        print(
            f"{c['id']:<21} {e['nominal']:>6.3f} "
            f"[{e['rss_min']:>5.2f},{e['rss_max']:>5.2f}]{e['rss_status'][0]}({e['cpk']:>4.2f}) "
            f"{m['nominal']:>6.3f} "
            f"[{m['wc_min']:>5.2f},{m['wc_max']:>5.2f}]{m['wc_status'][0]} "
            f"[{m['rss_min']:>5.2f},{m['rss_max']:>5.2f}]{m['rss_status'][0]}({m['cpk']:>4.2f})"
        )
    print("\nHarness variants:")
    for k, v in harness_variants.items():
        print(f"  {k:<25}: OD={v['od_mm']:.2f} | EVT_RSS_min={v['evt_rss_min']:.2f}({v['evt_status']}, Cpk={v['evt_cpk']}) | MP_RSS_min={v['mp_rss_min']:.2f}({v['mp_status']}, Cpk={v['mp_cpk']})")
    print(f"\nSaved: {out_path}")


if __name__ == "__main__":
    main()
