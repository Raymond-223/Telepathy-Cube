import csv, json, struct
from collections import Counter
from pathlib import Path
import numpy as np

R = Path(__file__).resolve().parents[1]

print("=== 1. INDEPENDENT 10-STL AUDIT ===")
def parse_stl(p):
    data = p.read_bytes()
    n = struct.unpack_from("<I", data, 80)[0]
    tris = np.empty((n, 3, 3), dtype=np.float64)
    for i in range(n):
        tris[i] = np.array(struct.unpack_from("<9f", data, 84 + i * 50 + 12), dtype=np.float64).reshape(3, 3)
    return tris

all_wt = True
for stl in sorted((R / "cad/stl").glob("*.stl")):
    tris = parse_stl(stl)
    v0, v1, v2 = tris[:, 0, :], tris[:, 1, :], tris[:, 2, :]
    areas = 0.5 * np.linalg.norm(np.cross(v1 - v0, v2 - v0), axis=1)
    vol_mm3 = float(np.sum(np.einsum("ij,ij->i", v0, np.cross(v1, v2))) / 6.0)
    q = np.rint(tris * 10000.0).astype(np.int64)
    ue, de = Counter(), Counter()
    for t in q:
        p = [tuple(t[0].tolist()), tuple(t[1].tolist()), tuple(t[2].tolist())]
        for a, b in ((p[0], p[1]), (p[1], p[2]), (p[2], p[0])):
            if a == b:
                continue
            de[(a, b)] += 1
            ue[(a, b) if a < b else (b, a)] += 1
    bd = sum(1 for c in ue.values() if c == 1)
    nm = sum(1 for c in ue.values() if c > 2)
    wd = sum(1 for (a, b), c in de.items() if de.get((b, a), 0) != c)
    deg = int(np.sum(areas < 1e-8))
    wt = (bd == 0 and nm == 0 and wd == 0 and deg == 0 and vol_mm3 > 0)
    all_wt = all_wt and wt
    pts = tris.reshape(-1, 3)
    bmin, bmax = pts.min(axis=0), pts.max(axis=0)
    rho = 7.85 if "steel" in stl.name else (1.18 if "acrylic" in stl.name else (1.15 if "silicone" in stl.name else (0.15 if "poron" in stl.name else 1.25)))
    print(f"{stl.name:30s} tri={len(tris):5d} wt={wt} deg={deg} bd={bd} nm={nm} wd={wd} vol={vol_mm3/1000:6.3f}cm3 m={vol_mm3/1000*rho:6.2f}g Z=[{bmin[2]:.2f},{bmax[2]:.2f}] DXY=[{bmax[0]-bmin[0]:.2f},{bmax[1]-bmin[1]:.2f}]")
print("ALL_10_WATERTIGHT_STRICT:", all_wt)

print("\n=== 2. CAD METRICS & TIPPING ===")
cm = json.loads((R / "cad/cad_metrics.json").read_text(encoding="utf-8"))
print("params:", {k: cm["parameters"].get(k) for k in ("base_od", "base_top_z", "steel_od", "steel_t", "head_bot_z", "pitch_piv_z", "pitch_soft_max", "screen_z_offset", "cable_d", "slot_w", "usbc_w", "usbc_h")})
print("any_moving_overlap:", cm["bvh_interference_audit"]["any_moving_overlap"])
print("sweep_count:", len(cm["bvh_interference_audit"]["sweep_matrix_35_poses"]) if "sweep_matrix_35_poses" in cm["bvh_interference_audit"] else {k: len(v) for k, v in cm["bvh_interference_audit"].items() if isinstance(v, list)})
print("summary_min_clearances_mm:", cm["bvh_interference_audit"]["summary_min_clearances_mm"])
hk = [k for k in cm["bvh_interference_audit"] if "harness" in k][0]
print(hk, "count:", len(cm["bvh_interference_audit"][hk]), "min_R:", min(v["min_bend_radius_mm"] for v in cm["bvh_interference_audit"][hk].values()))
print("internal_count:", len(cm["bvh_interference_audit"]["internal_clearance_neutral"]), "overlaps!=0:", {k: v for k, v in cm["bvh_interference_audit"]["internal_clearance_neutral"].items() if v.get("overlaps", 0) != 0})
print("mass_cg_tipping:", json.dumps(cm["mass_cg_tipping"], ensure_ascii=False))

print("\n=== 3. EE BOM 34-ROW AUDIT ===")
rows = list(csv.DictReader((R / "ee/BOM_EVT_AND_MP.csv").open(encoding="utf-8-sig")))
print("rows:", len(rows))
raw = {c: sum(float(r["Qty_Per_Unit"]) * float(r[c]) for r in rows) for c in ("Unit_EVT_CNY", "Unit_MP1k_CNY", "Unit_MP10k_CNY")}
s02 = {c: sum(float(r["Qty_Per_Unit"]) * float(r[c]) for r in rows if r["Item_ID"] == "S02") for c in ("Unit_EVT_CNY", "Unit_MP1k_CNY", "Unit_MP10k_CNY")}
em = json.loads((R / "ee/ee_metrics.json").read_text(encoding="utf-8"))
bs = em["bom_summary"]["summary"]
print("raw:", {k: round(v, 2) for k, v in raw.items()})
print("CHK EVT/1k/10k ex-tax:", round(raw["Unit_EVT_CNY"] * 1.08, 2), round((raw["Unit_MP1k_CNY"] - s02["Unit_MP1k_CNY"]) * 1.06 + s02["Unit_MP1k_CNY"], 2), round((raw["Unit_MP10k_CNY"] - s02["Unit_MP10k_CNY"]) * 1.05 + s02["Unit_MP10k_CNY"], 2))
print("JSON ex-tax:", bs["evt"]["total_ex_tax_cny"], bs["mp1k"]["total_ex_tax_cny"], bs["mp10k"]["total_ex_tax_cny"])
print("JSON inc-tax:", bs["evt"]["total_inc_tax_cny"], bs["mp1k"]["total_inc_tax_cny"], bs["mp10k"]["total_inc_tax_cny"])
print("EE gpio conflicts:", em["gpio_audit"]["conflicts"], "used/clean:", em["gpio_audit"]["clean_gpios_used"], "/", em["gpio_audit"]["clean_gpios_total"])
print("EE power drops keys:", [k for k in em.keys() if "volt" in k or "drop" in k or "cable" in k or "wire" in k])
for k in ("voltage_drop", "voltage_drop_v33", "cable_drop", "harness_od_calc"):
    if k in em:
        print(f"  {k}:", json.dumps(em[k], ensure_ascii=False)[:350])

print("\n=== 4. DFM 11-CHAIN CHECK ===")
dm = json.loads((R / "dfm/dfm_metrics.json").read_text(encoding="utf-8"))
for k, v in dm["summary_flags"].items():
    print(f"  {k:22s}: EVT={v['evt_rss']:4s}({v['evt_cpk']:5.2f}) | MP={v['mp_rss']:4s}({v['mp_cpk']:5.2f})")
print("DFM NRE:", {k: dm["nre_estimates_rmb"][k] for k in ("low", "mid", "high")})

print("\n=== 5. FW CHECK ===")
fm = json.loads((R / "firmware/fw_perf_metrics.json").read_text(encoding="utf-8"))
kc = fm["kinematics_and_clip"]
print("FW kc keys:", list(kc.keys()))
for pk in ("pitch_checks_vs_22deg", "pitch_checks_vs_limit", "pitch_checks_vs_18deg"):
    if pk in kc:
        print(pk, {k: (v.get("max_deg"), v.get("pct_time_clipped_hi")) for k, v in kc[pk].items() if any(w in k for w in ("Nuzzle", "Star", "Bubbles"))})
print("FW compliance:", json.dumps(kc.get("compliance_vs_sts3032", {}), ensure_ascii=False)[:350])
