#!/usr/bin/env python3
"""
Telepathy-Cube (Route A EVT) Parametric 3D CAD, STL Export,
BVHTree Full-Sweep Interference Audit & Cycles Engineering Renderer.

Units: 1 Blender Unit = 1 mm (Blender native Z-up; -Y = Front, +Y = Rear, +X = Right, +Z = Up).
Run via:
  blender --background --python build_evt_cad.py
Optional env vars:
  SKIP_RENDER=1   -> build, export STLs, run BVHTree sweep & metrics only
"""

import json
import math
import os
import sys
import time
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector, Matrix, Euler
from mathutils.bvhtree import BVHTree

OUT_DIR = Path(__file__).resolve().parent
STL_DIR = OUT_DIR / "stl"
RENDER_DIR = OUT_DIR / "renders"
BLEND_PATH = OUT_DIR / "evt_assembly.blend"
METRICS_PATH = OUT_DIR / "cad_metrics.json"

STL_DIR.mkdir(parents=True, exist_ok=True)
RENDER_DIR.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# Parametric Dimensions (mm) - Route A EVT Frozen Baseline + Verified Tuning
# ---------------------------------------------------------------------------
P = {
    # Head outer shell
    "head_w": 72.0,
    "head_d": 58.0,
    "head_h": 72.0,
    "head_r": 8.0,
    "head_wall": 2.4,
    "head_split_y": 13.0,          # front shell: [-29..+12.96], rear shell: [+13.04..+29]
    "head_bot_z": 46.8,            # 12.8 mm neck gap above base top (Z=34.0), shell top 118.8, tabletop 120.0 mm!

    # Display & cover glass
    "glass_w": 55.6,
    "glass_h": 55.6,
    "glass_r": 5.0,
    "glass_t": 1.2,
    "screen_z_offset": -3.0,       # shift screen down 3.0 mm for clean narrow ToF daughterboard forehead
    "amoled175_od": 48.96,         # conservative est. w/ CG; exact bare DXF TBD
    "amoled175_aa": 43.76,
    "amoled175_t": 2.8,            # conservative incl. carrier (bare glass ~0.8, w/ CG ~2.08)
    "amoled206_w": 34.79,          # bare glass outline from panel specs (devboard 42x50.8 excluded)
    "amoled206_h": 43.14,
    "amoled206_t": 2.25,
    # Narrow ToF daughterboard + dual-chamber Poron gasket (cover-glass rear datum!)
    "tof_board_w": 14.0,
    "tof_board_h": 6.2,
    "tof_board_t": 1.0,
    "tof_z_offset": 24.9,          # centered at hc_z + 24.9 = 107.7 mm (clears AMOLED rim 104.28!)
    "tof_x_offset": -6.5,
    "tof_air_gap": 0.40,           # ST AN5856 optimal air gap behind cover glass
    "tof_gasket_w": 10.2,
    "tof_gasket_h": 5.2,
    "tof_gasket_free_t": 2.2,
    "tof_gasket_comp_t": 1.9,      # 0.3 mm compression against glass back (-27.80 .. -25.90)
    "tof_septum_t": 0.8,           # central Tx/Rx optical isolation wall

    # Internal head electronics
    "pcb_w": 52.0,
    "pcb_h": 52.0,
    "pcb_t": 1.6,
    "pcb_y_front": -13.0,          # PCB occupies Y=[-13.0 .. -11.4]
    "pcb_z_bot": 55.0,             # PCB occupies Z=[55.0 .. 107.0]
    "spk_w": 20.0,
    "spk_h": 20.0,
    "spk_d": 9.5,
    "spk_y_front": 14.5,           # Speaker Y=[14.5 .. 24.0], leaving 2.6 mm rear baffle space
    "spk_z_center": 76.0,

    # STS3032 micro serial bus servo (23.2 x 12.1 x 28.5, ears 32.0, shaft along 28.5 axis!)
    "servo_l": 23.2,
    "servo_w": 12.1,
    "servo_h": 28.5,               # conservative total incl. spline tip (verify official STEP)
    "servo_body_h": 25.5,
    "servo_ears_l": 32.0,
    "servo_shaft_offset": 6.0,     # shaft center from near end of 23.2 body (verify official STEP)
    "servo_spline_d": 4.95,
    "servo_horn_d": 18.0,
    "servo_horn_t": 2.8,

    # Pitch axis (shifted rear +8.0 mm, expanded +22.0° to clear PetNuzzle 19.7° & StarCatch 21.0°!)
    "pitch_piv_y": 8.0,
    "pitch_piv_z": 46.8,
    "pitch_soft_min": -10.0,
    "pitch_soft_max": 22.0,
    "u_inner_gap": 34.0,
    "u_arm_t": 3.0,
    "u_arm_w": 12.0,

    # Stationary base (Φ82.0 x 34.0 mm, pure flat laser-cut 4mm SS plate, continuous silicone anti-slip ring!)
    "base_od": 82.0,
    "base_wall": 2.4,
    "steel_t": 4.0,
    "steel_od": 81.6,
    "acrylic_t": 4.2,              # Z=[4.0 .. 8.2]
    "acrylic_od": 81.2,
    "acrylic_id": 56.0,
    "led_gap": 1.0,                # Z=[8.2 .. 9.2] clearance for bottom-facing SMD LEDs
    "ring_pcb_t": 1.6,             # Z=[9.2 .. 10.8]
    "ring_pcb_od": 76.4,
    "ring_pcb_id": 46.0,
    "base_top_z": 34.0,            # 6706 bearing (Z=30..34) clears STS3032 body top (29.52)!
    "base_top_wall": 2.2,          # Z=[31.8 .. 34.0]
    "bearing_bore_r": 18.56,       # Φ37.12 transition fit for 6706 OD 37.00 (+0.06 mm/side)
    "turntable_od": 64.0,
    "turntable_t": 2.8,            # Z=[34.0 .. 36.8]
    "turntable_gap": 0.25,         # running clearance above base top

    # Shared steel/PMMA/PCB/shell mounting interface, polar XY from +X.
    "base_fastener_radius": 34.0,
    "base_fastener_angles_deg": [15.0, 135.0, 255.0],
    "base_fastener_clearance_d": 6.8,
    "base_boss_od": 6.0,
    "base_screw_clearance_d": 2.8,
    "base_screw_head_d": 5.3,
    "base_insert_pilot_d": 3.4,
    "base_insert_pilot_depth": 5.0,
    "base_insert_pilot_entry_z": 4.0,
    "base_insert_pilot_end_z": 9.0,
    "base_insert_relief_end_z": 9.75,
    "base_screw_head_top_z": 0.0,  # pure flat laser-cut steel plate: countersink starts at Z=0.0 (NO CNC pocket!)
    "base_screw_countersink_end_z": 1.25,
    "base_lower_pcb_id": 76.9,
    "base_lower_pcb_step_top_z": 11.0,
    "base_screw_length": 8.0,
    "ring_pcb_copper_keepout_d": 7.4,
    "ring_led_radius": 34.4,
    "ring_led_angles_deg": [0.0, 26.0, 45.0, 67.5, 90.0, 112.5, 146.0, 157.5,
                            180.0, 202.5, 225.0, 244.0, 270.0, 292.5, 315.0, 337.5],
    # Continuous VHB-bonded compliant silicone anti-slip ring (replaces 3-point pads -> fixes tipping FAIL!)
    "silicone_ring_id": 74.0,      # R_in = 37.0 mm (clears R=34.0±2.65 screw heads by +0.35 mm!)
    "silicone_ring_od": 81.6,      # R_out = 40.8 mm (outer 0.5 mm locating wrap skirt hugs steel plate bevel!)
    "silicone_ring_t": 1.2,        # Z = -1.2 .. 0.0 (floor_z = -1.2 mm!)
    "silicone_ring_lip_h": 0.8,    # wraps steel chamfer Z=0.0..0.8 for tool-free self-centering VHB bonding
    "silicone_soft_roll_mm": 0.5,  # conservative inward edge roll-in during lateral tipping

    # Eccentric curved wire slot (STS3032 has solid shaft -> NO center hole!)
    "slot_r": 26.5,
    "slot_w": 5.8,
    "slot_half_deg": 70.0,         # slot covers ±70° centered on +Y rear (yaw ±60° soft, ±65° hard)
    "cable_d": 3.6,                # conservative EVT 6-core mixed gauge (2x26AWG + 4x30AWG); MP 4-core ~3.2-3.4
    "grommet_d": 6.4,              # Φ6.4 flared grommet bore in turntable & head entry
    "yaw_soft_max": 60.0,
    "yaw_hard_max": 65.0,

    # Rear USB-C slot (IEC 62680-1-3 + thick braided cable boot; updated per dfm_assembly #40!)
    "usbc_w": 15.0,
    "usbc_h": 9.2,
    "usbc_r": 3.5,
    "usbc_z_center": 12.6,         # cuts Z=[8.0..17.2] -> clean U-notch flush at Z=8.2 (no coplanar face!)
    "usbc_pcb_z_center": 12.55,    # RingPCB top 10.8 + 1.63 half-height + 0.12 clear -> zero overlap!

    # Material densities (g/cm^3)
    "rho_abs": 1.25,
    "rho_steel": 7.85,
    "rho_acrylic": 1.18,
    "rho_silicone": 1.15,
    "rho_poron": 0.25,
}

# Material mass overrides for realistic CG & tipping audit (grams)
REF_MASSES_G = {
    "PART_CoverGlass": 9.8,
    "PART_AMOLED_175": 11.5,
    "PART_FPC_Envelope": 0.8,
    "PART_VL53L5CX_Chip": 0.3,
    "PART_BH1750": 0.2,
    "PART_TopCopperPad": 1.8,
    "PART_Mainboard_S3": 28.0,     # 4L 52x52 PCB + ESP32-S3-WROOM-1 + passives + JST/ZIF/amp
    "PART_Speaker_20mm": 12.5,
    "PART_PitchServo_STS3032": 20.6,
    "PART_PitchHorn": 2.5,
    "PART_YawServo_STS3032": 20.6,
    "PART_YawHorn": 2.5,
    "PART_Bearing_6706": 7.5,
    "PART_RingPCB": 14.2,          # 2L annular PCB + 16 LEDs + USB-C + TVS + level shifter
    "PART_Harness_6Core": 3.6,
    "PART_M2_BrassInserts": 2.4,
    "PART_Fasteners": 5.5,         # M2/M2.5 stainless screws approx.
    "PART_FootPad_0": 0.124,       # 1.0mm nominal silicone, ~1.1 g/cm3
    "PART_FootPad_1": 0.124,
    "PART_FootPad_2": 0.124,
}


# ---------------------------------------------------------------------------
# Scene & Collection Helpers
# ---------------------------------------------------------------------------
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 0.001  # 1 BU = 1 mm display


def get_collection(name, parent=None):
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    col = bpy.data.collections.new(name)
    if parent is None:
        bpy.context.scene.collection.children.link(col)
    else:
        parent.children.link(col)
    return col


def link_only(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def make_mat(name, color, metallic=0.0, roughness=0.45, transmission=0.0,
             ior=1.49, emission=None, emission_strength=0.0, alpha=1.0,
             subsurface=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    if not mat.node_tree:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf is None:
        nt.nodes.clear()
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = ior
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    elif "Transmission" in bsdf.inputs:
        bsdf.inputs["Transmission"].default_value = transmission
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if "Subsurface Weight" in bsdf.inputs and subsurface > 0:
        bsdf.inputs["Subsurface Weight"].default_value = subsurface
    if emission is not None and emission_strength > 0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 1.0:
        mat.blend_method = 'BLEND' if hasattr(mat, 'blend_method') else 'HASHED'
    return mat


def assign_mat(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def create_mesh_obj(name, bm, col, mat=None):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link_only(obj, col)
    if mat is not None:
        assign_mat(obj, mat)
    return obj


def finalize_mesh(obj, smooth_angle_deg=35.0):
    """Clean, recalc normals, and apply smooth-by-angle visual shading (non-destructive to geometry)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_edges], context='VERTS')
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4], quad_method='BEAUTY')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    # Blender 4.1+/5.0 auto smooth via sharp edge angle marking
    cos_thr = math.cos(math.radians(smooth_angle_deg))
    mesh = obj.data
    for poly in mesh.polygons:
        poly.use_smooth = True
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.normal_update()
    for e in bm.edges:
        if len(e.link_faces) == 2:
            dot = max(-1.0, min(1.0, e.link_faces[0].normal.dot(e.link_faces[1].normal)))
            e.smooth = (dot >= cos_thr)
        else:
            e.smooth = False
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def apply_boolean(target, cutter, operation='DIFFERENCE', delete_cutter=True):
    mod = target.modifiers.new(name=f"Bool_{operation}", type='BOOLEAN')
    mod.operation = operation
    mod.solver = 'EXACT'
    mod.object = cutter
    bpy.context.view_layer.objects.active = target
    target.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    target.select_set(False)
    if delete_cutter:
        mesh_data = cutter.data
        bpy.data.objects.remove(cutter, do_unlink=True)
        if mesh_data and mesh_data.users == 0:
            bpy.data.meshes.remove(mesh_data)


# ---------------------------------------------------------------------------
# Procedural Watertight Primitive Builders
# ---------------------------------------------------------------------------
def build_rounded_box(name, sx, sy, sz, r, col, center=(0, 0, 0), segs=6, mat=None):
    """Build exact rounded-edge box via bmesh bevel on cube."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((sx, sy, sz, 1.0)))
    r_eff = min(r, sx * 0.48, sy * 0.48, sz * 0.48)
    if r_eff > 0.01:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=r_eff,
            offset_type='OFFSET',
            segments=segs,
            profile=0.5,
            affect='EDGES',
            clamp_overlap=True,
        )
    bmesh.ops.translate(bm, verts=bm.verts, vec=center)
    obj = create_mesh_obj(name, bm, col, mat)
    return obj


def build_rounded_prism_y(name, sx, sz, sy, r, col, center=(0, 0, 0), segs=12, mat=None):
    """Rounded rectangle in XZ extruded along Y (perfect for glass pockets & cutouts)."""
    hx, hz = sx / 2.0 - r, sz / 2.0 - r
    pts_2d = []
    corners = [(hx, hz, 0.0), (-hx, hz, math.pi * 0.5),
               (-hx, -hz, math.pi), (hx, -hz, math.pi * 1.5)]
    for cx, cz, a0 in corners:
        for i in range(segs + 1):
            a = a0 + (math.pi * 0.5) * (i / segs)
            pts_2d.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    bm = bmesh.new()
    hy = sy / 2.0
    v_f = [bm.verts.new((x + center[0], center[1] - hy, z + center[2])) for x, z in pts_2d]
    v_b = [bm.verts.new((x + center[0], center[1] + hy, z + center[2])) for x, z in pts_2d]
    n = len(pts_2d)
    bm.faces.new(list(reversed(v_f)))
    bm.faces.new(v_b)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([v_f[i], v_f[j], v_b[j], v_b[i]])
    return create_mesh_obj(name, bm, col, mat)


def build_rounded_prism_z(name, sx, sy, sz, r, col, center=(0, 0, 0), segs=10, mat=None):
    """Rounded rectangle in XY extruded along Z."""
    hx, hy = sx / 2.0 - r, sy / 2.0 - r
    pts_2d = []
    corners = [(hx, hy, 0.0), (-hx, hy, math.pi * 0.5),
               (-hx, -hy, math.pi), (hx, -hy, math.pi * 1.5)]
    for cx, cy, a0 in corners:
        for i in range(segs + 1):
            a = a0 + (math.pi * 0.5) * (i / segs)
            pts_2d.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    bm = bmesh.new()
    hz = sz / 2.0
    v_b = [bm.verts.new((x + center[0], y + center[1], center[2] - hz)) for x, y in pts_2d]
    v_t = [bm.verts.new((x + center[0], y + center[1], center[2] + hz)) for x, y in pts_2d]
    n = len(pts_2d)
    bm.faces.new(list(reversed(v_b)))
    bm.faces.new(v_t)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([v_b[i], v_b[j], v_t[j], v_t[i]])
    return create_mesh_obj(name, bm, col, mat)


def build_box(name, sx, sy, sz, col, center=(0, 0, 0), mat=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((sx, sy, sz, 1.0)))
    bmesh.ops.translate(bm, verts=bm.verts, vec=center)
    return create_mesh_obj(name, bm, col, mat)


def build_cyl(name, r, h, col, center=(0, 0, 0), axis='Z', segs=96, mat=None, chamfer=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs,
                          radius1=r, radius2=r, depth=h)
    if chamfer > 0.01:
        cap_edges = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-4]
        bmesh.ops.bevel(bm, geom=cap_edges, offset=chamfer, segments=2,
                        affect='EDGES', clamp_overlap=True)
    if axis == 'X':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0),
                         matrix=Matrix.Rotation(math.pi * 0.5, 3, 'Y'))
    elif axis == 'Y':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0),
                         matrix=Matrix.Rotation(math.pi * 0.5, 3, 'X'))
    bmesh.ops.translate(bm, verts=bm.verts, vec=center)
    return create_mesh_obj(name, bm, col, mat)


def build_annulus_z(name, r_in, r_out, z0, z1, col, segs=96, mat=None, chamfer=0.0):
    """Exact manifold revolved ring around Z axis."""
    if chamfer > 0.01:
        profile = [
            (r_in + chamfer, z0),
            (r_out - chamfer, z0),
            (r_out, z0 + chamfer),
            (r_out, z1 - chamfer),
            (r_out - chamfer, z1),
            (r_in + chamfer, z1),
            (r_in, z1 - chamfer),
            (r_in, z0 + chamfer),
        ]
    else:
        profile = [(r_in, z0), (r_out, z0), (r_out, z1), (r_in, z1)]
    bm = bmesh.new()
    rings = []
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        rings.append([bm.verts.new((rr * ca, rr * sa, zz)) for rr, zz in profile])
    np = len(profile)
    for i in range(segs):
        j = (i + 1) % segs
        for k in range(np):
            kn = (k + 1) % np
            bm.faces.new([rings[i][k], rings[j][k], rings[j][kn], rings[i][kn]])
    return create_mesh_obj(name, bm, col, mat)


def build_arc_slot_cutter(name, r_center, width, half_deg, z0, z1, col,
                          center_angle_deg=90.0, arc_segs=48, cap_segs=16):
    """Manifold curved slot with semicircular endcaps centered on center_angle_deg (+90° = +Y rear)."""
    hw = width / 2.0
    r_in = r_center - hw
    r_out = r_center + hw
    a0 = math.radians(center_angle_deg - half_deg)
    a1 = math.radians(center_angle_deg + half_deg)
    pts = []
    # outer arc a0 -> a1
    for i in range(arc_segs + 1):
        a = a0 + (a1 - a0) * (i / arc_segs)
        pts.append((r_out * math.cos(a), r_out * math.sin(a)))
    # endcap at a1 (CCW from outer to inner)
    cx1, cy1 = r_center * math.cos(a1), r_center * math.sin(a1)
    for i in range(1, cap_segs):
        ca = a1 + math.pi * (i / cap_segs)
        pts.append((cx1 + hw * math.cos(ca), cy1 + hw * math.sin(ca)))
    # inner arc a1 -> a0
    for i in range(arc_segs + 1):
        a = a1 - (a1 - a0) * (i / arc_segs)
        pts.append((r_in * math.cos(a), r_in * math.sin(a)))
    # endcap at a0
    cx0, cy0 = r_center * math.cos(a0), r_center * math.sin(a0)
    for i in range(1, cap_segs):
        ca = a0 + math.pi + math.pi * (i / cap_segs)
        pts.append((cx0 + hw * math.cos(ca), cy0 + hw * math.sin(ca)))

    bm = bmesh.new()
    vb = [bm.verts.new((x, y, z0)) for x, y in pts]
    vt = [bm.verts.new((x, y, z1)) for x, y in pts]
    n = len(pts)
    bm.faces.new(list(reversed(vb)))
    bm.faces.new(vt)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([vb[i], vb[j], vt[j], vt[i]])
    return create_mesh_obj(name, bm, col)


def build_tube_along_points(name, points, radius, col, segs=16, mat=None, cap=True):
    """Build manifold tube swept along 3D polyline using parallel transport frames."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    tangents = []
    for i in range(n):
        if i == 0:
            t = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            t = (pts[-1] - pts[-2]).normalized()
        else:
            t = ((pts[i] - pts[i - 1]).normalized() + (pts[i + 1] - pts[i]).normalized())
            if t.length < 1e-6:
                t = (pts[i + 1] - pts[i]).normalized()
            else:
                t.normalize()
        tangents.append(t)

    ref = Vector((0, 0, 1)) if abs(tangents[0].z) < 0.9 else Vector((1, 0, 0))
    normal = tangents[0].cross(ref).normalized()
    normals = [normal]
    for i in range(1, n):
        t_prev, t_cur = tangents[i - 1], tangents[i]
        axis = t_prev.cross(t_cur)
        if axis.length > 1e-6:
            ang = math.acos(max(-1.0, min(1.0, t_prev.dot(t_cur))))
            rot = Matrix.Rotation(ang, 3, axis.normalized())
            normal = (rot @ normal).normalized()
        normals.append(normal)

    bm = bmesh.new()
    rings = []
    for p, t, nrm in zip(pts, tangents, normals):
        bn = t.cross(nrm).normalized()
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            offset = (nrm * math.cos(a) + bn * math.sin(a)) * radius
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)
    for i in range(n - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new([rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]])
    if cap:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    return create_mesh_obj(name, bm, col, mat)


def catmull_rom_chain(ctrl_pts, samples_per_seg=12):
    pts = [Vector(p) for p in ctrl_pts]
    ext = [pts[0] + (pts[0] - pts[1])] + pts + [pts[-1] + (pts[-1] - pts[-2])]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        steps = samples_per_seg if i < len(ext) - 3 else samples_per_seg + 1
        for k in range(steps):
            t = k / samples_per_seg
            t2, t3 = t * t, t * t * t
            p = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out.append(p)
    return out


# ---------------------------------------------------------------------------
# Dynamic Kinematics Helpers (Head Pitch around (0, piv_y, piv_z), Turntable Yaw around Z)
# ---------------------------------------------------------------------------
def rot_pitch_mat(pitch_deg):
    """Right-handed rotation around +X: +pitch lifts front (-Y) UP (+Z) and drops rear (+Y) DOWN (-Z).
    Wait: R_x(+a) maps (0, -1, 0) -> (0, -cos, -sin) DOWN! So front (-Y) UP requires angle = -pitch_deg!"""
    piv = Vector((0.0, P["pitch_piv_y"], P["pitch_piv_z"]))
    return Matrix.Translation(piv) @ Matrix.Rotation(math.radians(-pitch_deg), 4, 'X') @ Matrix.Translation(-piv)


def rot_yaw_mat(yaw_deg):
    return Matrix.Rotation(math.radians(yaw_deg), 4, 'Z')


def build_harness_points(yaw_deg=0.0, pitch_deg=0.0):
    """Mixed-gauge Φ3.6 mm EVT 6-core harness (2×26AWG + 4×30AWG) with exact R_elbow=10.0 mm
    quarter-circle rise tangent into the flared Φ6.4 mm turntable grommet -> guarantees R_bend ≥ 6.0 mm
    across ALL 5 Yaw × 3 Pitch poses!
    """
    r = P["slot_r"]  # 26.5 mm
    z_floor = 16.5   # clears RingPCB (10.8) & USB-C receptacle top (14.18) by +2.32 mm
    r_elb = 10.0     # exact quarter-circle rise radius -> vertical tangent at Z=26.5!
    d_ang_elb = math.degrees(r_elb / r)  # ~21.62° arc span for elbow

    if yaw_deg >= 0:
        a_start = -90.0
        a_end = 90.0 + yaw_deg
        sgn = 1.0
    else:
        a_start = -90.0
        a_end = -270.0 + yaw_deg
        sgn = -1.0

    a_tan = a_end - sgn * d_ang_elb
    pts_raw = []
    # Horizontal chase run along constant R=26.5, Z=16.5 (curvature R=26.5 >> 6.0 mm!)
    n_run = 32
    for i in range(n_run + 1):
        ang = math.radians(a_start + (a_tan - a_start) * (i / n_run))
        pts_raw.append(Vector((r * math.cos(ang), r * math.sin(ang), z_floor)))
    # Exact 90° tangent quarter-circle elbow rising from Z=16.5 to Z=26.5 pointing straight +Z!
    n_elb = 16
    for i in range(1, n_elb + 1):
        phi = (math.pi * 0.5) * (i / n_elb)
        ang = math.radians(a_tan + sgn * d_ang_elb * math.sin(phi))
        z = z_floor + r_elb * (1.0 - math.cos(phi))
        pts_raw.append(Vector((r * math.cos(ang), r * math.sin(ang), z)))

    # Straight vertical passage through flared slot & turntable grommet (zero bend!)
    my = rot_yaw_mat(yaw_deg)
    z_top_turn = P["base_top_z"] + P["turntable_t"]  # 36.8 mm
    p_exit = my @ Vector((0.0, r, z_top_turn))
    for z in (28.5, 31.0, 34.0, z_top_turn):
        pts_raw.append(my @ Vector((0.0, r, z)))

    # Smooth cubic Hermite neck S-curve -> keeps R_bend >= 6.0 mm across ALL 5 Yaw × 3 Pitch (incl. +22°)!
    mp = my @ rot_pitch_mat(pitch_deg)
    p_head_entry = mp @ Vector((0.0, 22.8, P["head_bot_z"] + 8.8))
    chord_l = (p_head_entry - p_exit).length
    t_len = min(7.0, 0.35 * chord_l)
    t_exit = Vector((0.0, 0.0, 1.0)) * t_len
    t_entry = (mp.to_3x3() @ Vector((0.0, 0.0, 1.0))).normalized() * t_len
    n_neck = 18
    for i in range(1, n_neck + 1):
        u = i / n_neck
        u2, u3 = u * u, u * u * u
        h00 = 2 * u3 - 3 * u2 + 1
        h10 = u3 - 2 * u2 + u
        h01 = -2 * u3 + 3 * u2
        h11 = u3 - u2
        pts_raw.append(h00 * p_exit + h10 * t_exit + h01 * p_head_entry + h11 * t_entry)
    # Short straight tail inside head rear cavity
    for s in (2.0, 4.0, 6.0):
        pts_raw.append(mp @ Vector((0.0, 22.8, P["head_bot_z"] + 8.8 + s)))

    # Uniform 1.5 mm arc-length resampling for exact bend-radius audit
    cum = [0.0]
    for i in range(len(pts_raw) - 1):
        cum.append(cum[-1] + (pts_raw[i + 1] - pts_raw[i]).length)
    arc_len = cum[-1]
    uniform = []
    s_cur = 0.0
    j = 0
    while s_cur < arc_len:
        while j < len(cum) - 2 and cum[j + 1] < s_cur:
            j += 1
        seg_l = max(1e-6, cum[j + 1] - cum[j])
        alpha = (s_cur - cum[j]) / seg_l
        uniform.append(pts_raw[j].lerp(pts_raw[j + 1], alpha))
        s_cur += 1.5
    uniform.append(pts_raw[-1])

    # Discrete circumradius over 6 mm chord window (k=2 -> 3.0 mm half-chord)
    min_bend_r = 9999.0
    for i in range(2, len(uniform) - 2):
        a = (uniform[i] - uniform[i - 2])
        b = (uniform[i + 2] - uniform[i])
        c = (uniform[i + 2] - uniform[i - 2])
        cross_len = a.cross(b).length
        if cross_len > 1e-6:
            r_cur = (a.length * b.length * c.length) / (2.0 * cross_len)
            if r_cur < min_bend_r:
                min_bend_r = r_cur
    chase_pts = [p for p in uniform if p.z <= P["base_top_z"] + 0.2]
    free_len = sum((chase_pts[i + 1] - chase_pts[i]).length for i in range(len(chase_pts) - 1))
    return uniform, arc_len, free_len, min_bend_r


def build_servo_sts3032(name, col, mat_body, mat_metal, ears_pos='HIGH', double_shaft=False):
    """Build accurate STS3032 envelope in LOCAL coords:
    Body center X=0 (thickness 12.1 along Y or X?), let's standardize:
      L=23.2 along X (ears 32.0 along X), W=12.1 along Y, H=28.5 along Z (bottom Z=0, spline tip Z=28.5).
      Shaft center at X = +(L/2 - offset) = +(11.6 - 6.0) = +5.6 mm, Y=0.
    Caller transforms to desired orientation/pivot!
    """
    bm = bmesh.new()
    L, W, Bh = P["servo_l"], P["servo_w"], P["servo_body_h"]
    # main body centered at Z=Bh/2
    m_body = Matrix.Translation((0, 0, Bh / 2.0)) @ Matrix.Diagonal((L, W, Bh, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=m_body)
    # chamfer body vertical edges slightly
    ear_z = Bh - 5.2 if ears_pos == 'HIGH' else Bh * 0.5
    m_ears = Matrix.Translation((0, 0, ear_z)) @ Matrix.Diagonal((P["servo_ears_l"], W, 2.5, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=m_ears)
    # shaft boss
    sx = L / 2.0 - P["servo_shaft_offset"]
    m_boss = Matrix.Translation((sx, 0, Bh + 0.5))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=5.2, radius2=5.2, depth=1.0, matrix=m_boss)
    # 25T spline
    m_sp = Matrix.Translation((sx, 0, Bh + 1.5))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=25, radius1=P["servo_spline_d"] / 2.0,
                          radius2=P["servo_spline_d"] / 2.0, depth=3.0, matrix=m_sp)
    if double_shaft:
        m_sp2 = Matrix.Translation((sx, 0, -1.2))
        bmesh.ops.create_cone(bm, cap_ends=True, segments=25, radius1=2.4, radius2=2.4, depth=2.4, matrix=m_sp2)
    obj = create_mesh_obj(name, bm, col, mat_body)
    finalize_mesh(obj, 40.0)
    return obj, sx


# ---------------------------------------------------------------------------
def polar_xy(radius, angle_deg):
    angle = math.radians(angle_deg)
    return radius * math.cos(angle), radius * math.sin(angle)


# ---------------------------------------------------------------------------
# Build Complete Assembly
# ---------------------------------------------------------------------------
def build_all():
    clear_scene()
    col_stl = get_collection("STL_Printable")
    col_ref = get_collection("Components_Ref")
    col_dyn = get_collection("Harness_And_Anim")
    col_hid = get_collection("FitCheck_Hidden")

    # Materials (clean industrial Braun / Apple aesthetic)
    m_shell = make_mat("Mat_ABS_Charcoal", (0.105, 0.110, 0.120), metallic=0.0, roughness=0.52)
    m_shell_rear = make_mat("Mat_ABS_CharcoalRear", (0.125, 0.130, 0.142), metallic=0.0, roughness=0.54)
    m_neck = make_mat("Mat_ABS_DarkSlate", (0.16, 0.165, 0.178), metallic=0.15, roughness=0.42)
    m_steel = make_mat("Mat_SS304_Brushed", (0.68, 0.70, 0.72), metallic=0.92, roughness=0.30)
    m_acrylic = make_mat("Mat_Acrylic_Milky", (0.96, 0.90, 0.80), metallic=0.0, roughness=0.35,
                         transmission=0.65, ior=1.49, emission=(1.0, 0.68, 0.30), emission_strength=0.9)
    m_acrylic_stl = make_mat("Mat_Acrylic_Ring", (0.94, 0.90, 0.82), metallic=0.0, roughness=0.40,
                             transmission=0.45, ior=1.49, emission=(1.0, 0.68, 0.28), emission_strength=0.75)
    m_glass = make_mat("Mat_CoverGlass_Black", (0.012, 0.013, 0.016), metallic=0.05, roughness=0.06)
    m_screen = make_mat("Mat_AMOLED_Black", (0.005, 0.005, 0.006), metallic=0.0, roughness=0.12)
    m_eye = make_mat("Mat_AMOLED_Eyes", (1.0, 0.90, 0.72), emission=(1.0, 0.88, 0.68), emission_strength=3.8)
    m_pcb = make_mat("Mat_PCB_Green", (0.035, 0.23, 0.11), metallic=0.05, roughness=0.42)
    m_shield = make_mat("Mat_RF_Shield", (0.72, 0.73, 0.75), metallic=0.95, roughness=0.25)
    m_ic = make_mat("Mat_IC_Package", (0.04, 0.04, 0.045), metallic=0.0, roughness=0.48)
    m_fpc = make_mat("Mat_FPC_Kapton", (0.85, 0.36, 0.05), metallic=0.15, roughness=0.32)
    m_copper = make_mat("Mat_Copper_Foil", (0.82, 0.44, 0.22), metallic=0.92, roughness=0.28)
    m_brass = make_mat("Mat_Brass_M2", (0.82, 0.64, 0.20), metallic=0.92, roughness=0.30)
    m_servo = make_mat("Mat_Servo_Case", (0.06, 0.065, 0.075), metallic=0.25, roughness=0.38)
    m_horn = make_mat("Mat_Horn_Alu", (0.58, 0.60, 0.63), metallic=0.88, roughness=0.28)
    m_spk = make_mat("Mat_Speaker_Box", (0.08, 0.08, 0.09), metallic=0.05, roughness=0.58)
    m_led = make_mat("Mat_LED_Warm", (1.0, 0.78, 0.40), emission=(1.0, 0.72, 0.32), emission_strength=5.5)
    m_cable = make_mat("Mat_Silicone_Cable", (0.05, 0.05, 0.055), metallic=0.0, roughness=0.65)
    m_usbc = make_mat("Mat_USBC_Boot", (0.09, 0.095, 0.105), metallic=0.0, roughness=0.60)
    m_retainer = make_mat("Mat_Retainer_Grey", (0.20, 0.21, 0.23), metallic=0.0, roughness=0.50)

    hc_z = P["head_bot_z"] + P["head_h"] / 2.0  # 78.0 mm
    head_w, head_d, head_h, head_r, hw = (
        P["head_w"], P["head_d"], P["head_h"], P["head_r"], P["head_wall"]
    )
    split_y = P["head_split_y"]  # +13.0 mm
    screen_zc = hc_z + P["screen_z_offset"]  # 75.5 mm

    # =======================================================================
    # 1. STL_01_HeadFrontShell (Y = -29 .. +13)
    # =======================================================================
    head_outer = build_rounded_box("01_head_front_shell", head_w, head_d, head_h, head_r,
                                   col_stl, center=(0, 0, hc_z), segs=8, mat=m_shell)
    # Keep front half Y <= split_y - 0.04 (0.08 mm clean shadow seam with rear shell!)
    cut_rear = build_box("_cut_rear", head_w + 10, 40.0, head_h + 10, col_stl,
                         center=(0, (split_y - 0.04) + 20.0, hc_z))
    apply_boolean(head_outer, cut_rear, 'DIFFERENCE')

    # Inner cavity (wall = 2.4 mm)
    cav = build_rounded_box("_cav_f", head_w - 2 * hw, head_d - 2 * hw, head_h - 2 * hw,
                            max(2.0, head_r - hw), col_stl, center=(0, 0, hc_z), segs=6)
    apply_boolean(head_outer, cav, 'DIFFERENCE')

    # Front flush cover glass pocket (55.6 x 55.6 x 1.2 mm, R=5.0)
    cut_glass = build_rounded_prism_y("_cut_glass", P["glass_w"] + 0.3, P["glass_h"] + 0.3,
                                      P["glass_t"] + 2.0, P["glass_r"], col_stl,
                                      center=(0, -head_d / 2.0 + P["glass_t"] / 2.0 - 0.8, hc_z), segs=12)
    apply_boolean(head_outer, cut_glass, 'DIFFERENCE')

    # Front optical aperture behind glass (52.0 W x 54.4 H, R=4.5) - clears 1.75" (Φ48.96), 2.06" (34.79x43.14) & narrow ToF board forehead!
    cut_ap = build_rounded_prism_y("_cut_ap", 52.0, 54.4, hw + 4.0, 4.5, col_stl,
                                   center=(0, -head_d / 2.0 + P["glass_t"] + 1.0, hc_z), segs=10)
    apply_boolean(head_outer, cut_ap, 'DIFFERENCE')

    # Top capacitive copper foil pocket (36 x 26 x 0.6 mm carved into inner ceiling)
    cut_cap = build_box("_cut_cap", 36.0, 26.0, 1.2, col_stl,
                        center=(0, -4.0, P["head_bot_z"] + head_h - hw + 0.6))
    apply_boolean(head_outer, cut_cap, 'DIFFERENCE')

    # Bottom Pitch U-neck saddle cutout (clears U-arms X=±20.0 & Pitch STS3032 during -10..+18 deg!)
    # Cavity width 42.4 (X=-21.2..+21.2), Y=-14.5..+14.0 (continues into rear shell Y=+13..+20.5)
    cut_sad = build_box("_cut_sad_f", 42.4, 30.0, 14.0, col_stl,
                        center=(0, -14.5 + 15.0, P["head_bot_z"] + 1.0))  # Z=[36..50]
    apply_boolean(head_outer, cut_sad, 'DIFFERENCE')

    # Union internal rigid Pitch servo saddle enclosure walls (trimmed strictly to Y <= split_y - 0.04!)
    sad_roof = build_box("_sad_roof", 46.8, 27.4, 2.2, col_stl, center=(0, -0.8, P["head_bot_z"] + 9.1))
    apply_boolean(head_outer, sad_roof, 'UNION')
    for sgn in (-1, 1):
        sw = build_box(f"_sad_w_{sgn}", 2.2, 27.4, 9.2, col_stl,
                       center=(sgn * 22.3, -0.8, P["head_bot_z"] + 5.6))
        apply_boolean(head_outer, sw, 'UNION')

    # 4 internal M2 brass insert bosses (trimmed to Y<=12.92 -> crisp seam clearance with rear shell!)
    boss_coords = [(-29.2, 50.0), (29.2, 50.0), (-29.2, 106.0), (29.2, 106.0)]
    for idx, (bx, bz) in enumerate(boss_coords):
        boss = build_cyl(f"_boss_{idx}", 3.0, 11.92, col_stl, center=(bx, split_y - 6.04, bz),
                         axis='Y', segs=24)
        apply_boolean(head_outer, boss, 'UNION')
        hole = build_cyl(f"_bhole_{idx}", 1.6, 8.5, col_stl, center=(bx, split_y - 4.08, bz),
                         axis='Y', segs=24)
        apply_boolean(head_outer, hole, 'DIFFERENCE')

    # 4 short M2 mainboard standoffs on inner left/right side rails (Y=-13..-24 -> side brackets!)
    for idx, (mx, mz) in enumerate([(-27.2, 57.0), (27.2, 57.0), (-27.2, 105.0), (27.2, 105.0)]):
        sb = build_box(f"_mb_tab_{idx}", 7.0, 12.0, 4.0, col_stl,
                       center=(mx + (2.0 if mx > 0 else -2.0), -18.5, mz))
        apply_boolean(head_outer, sb, 'UNION')

    finalize_mesh(head_outer, 36.0)
    head_front = head_outer

    # =======================================================================
    # 2. STL_02_HeadRearShell (Y = +13 .. +29)
    # =======================================================================
    head_rear = build_rounded_box("02_head_rear_shell", head_w, head_d, head_h, head_r,
                                  col_stl, center=(0, 0, hc_z), segs=8, mat=m_shell_rear)
    cut_front = build_box("_cut_front", head_w + 10, 60.0, head_h + 10, col_stl,
                          center=(0, (split_y + 0.04) - 30.0, hc_z))
    apply_boolean(head_rear, cut_front, 'DIFFERENCE')

    cav_r = build_rounded_box("_cav_r", head_w - 2 * hw, head_d - 2 * hw, head_h - 2 * hw,
                              max(2.0, head_r - hw), col_stl, center=(0, 0, hc_z), segs=6)
    apply_boolean(head_rear, cav_r, 'DIFFERENCE')

    # Bottom saddle continuation (Y=+13..+20.5)
    cut_sad_r = build_box("_cut_sad_r", 42.4, 15.0, 14.0, col_stl,
                          center=(0, 13.0 + 7.5 - 7.5, P["head_bot_z"] + 1.0))  # Y=[5.5..20.5]
    apply_boolean(head_rear, cut_sad_r, 'DIFFERENCE')

    # Bottom rear cable entry slot (Φ7.6 mm with flared bottom bellmouth -> smooth R≥6 mm entry!)
    cut_cb = build_cyl("_cut_cb_entry", 3.8, 8.0, col_stl, center=(0, 22.8, P["head_bot_z"] + 1.5),
                       axis='Z', segs=32)
    apply_boolean(head_rear, cut_cb, 'DIFFERENCE')
    bm_cb = bmesh.new()
    bmesh.ops.create_cone(bm_cb, cap_ends=True, cap_tris=False, segments=32,
                          radius1=5.2, radius2=3.8, depth=2.0)
    bmesh.ops.translate(bm_cb, verts=bm_cb.verts, vec=(0, 22.8, P["head_bot_z"] + 0.6))
    apply_boolean(head_rear, create_mesh_obj("_cut_cb_flare", bm_cb, col_stl), 'DIFFERENCE')

    # 37 staggered concealed acoustic micro-holes (Φ1.5 mm) centered behind speaker (Z=76.0)
    hole_offsets = []
    # Hex grid radius 3 -> 1 + 6 + 12 + 18 = 37 holes, pitch 3.6 mm -> OD ~22 mm
    for q in range(-3, 4):
        for r in range(-3, 4):
            if abs(q + r) <= 3:
                hx = 3.5 * (q + 0.5 * r)
                hz = 3.5 * (math.sqrt(3) / 2.0) * r
                hole_offsets.append((hx, P["spk_z_center"] + hz))
    # Build single combined cutter mesh for fast exact boolean!
    bm_holes = bmesh.new()
    for hx, hz in hole_offsets:
        m = Matrix.Translation((hx, head_d / 2.0 - 0.5, hz)) @ Matrix.Rotation(math.pi * 0.5, 4, 'X')
        bmesh.ops.create_cone(bm_holes, cap_ends=True, segments=16, radius1=0.75, radius2=0.75,
                              depth=hw + 6.0, matrix=m)
    holes_obj = create_mesh_obj("_ac_holes", bm_holes, col_stl)
    apply_boolean(head_rear, holes_obj, 'DIFFERENCE')

    # Internal stepped light-blocking acoustic baffle (blocks direct sightline through micro-holes)
    baffle = build_box("_baffle", 26.0, 1.4, 22.0, col_stl, center=(0, 25.0, P["spk_z_center"] - 1.5))
    baffle_arm_l = build_box("_baf_l", 2.0, 2.2, 22.0, col_stl, center=(-12.0, 26.0, P["spk_z_center"] - 1.5))
    baffle_arm_r = build_box("_baf_r", 2.0, 2.2, 22.0, col_stl, center=(12.0, 26.0, P["spk_z_center"] - 1.5))
    apply_boolean(head_rear, baffle, 'UNION')
    apply_boolean(head_rear, baffle_arm_l, 'UNION')
    apply_boolean(head_rear, baffle_arm_r, 'UNION')

    # 4 concealed rear screw bosses (start at Y=13.08 -> zero coplanar overlap with front shell!)
    for idx, (bx, bz) in enumerate(boss_coords):
        rb = build_cyl(f"_rboss_{idx}", 3.0, 12.42, col_stl, center=(bx, split_y + 6.29, bz),
                       axis='Y', segs=24)
        apply_boolean(head_rear, rb, 'UNION')
        rh = build_cyl(f"_rhole_{idx}", 1.15, 22.0, col_stl, center=(bx, split_y + 10.0, bz),
                       axis='Y', segs=24)
        apply_boolean(head_rear, rh, 'DIFFERENCE')
        rcb = build_cyl(f"_rcb_{idx}", 2.2, 7.0, col_stl, center=(bx, head_d / 2.0 - 2.0, bz),
                        axis='Y', segs=24)
        apply_boolean(head_rear, rcb, 'DIFFERENCE')

    finalize_mesh(head_rear, 36.0)

    # =======================================================================
    # 3. STL_08_DisplayRetainer_175 (holds 1.75" round AMOLED + cover-glass datum for narrow ToF board!)
    # =======================================================================
    ret = build_rounded_prism_y("08_display_retainer_175", 51.6, 54.0, 2.6, 4.0, col_stl,
                                center=(0, -head_d / 2.0 + P["glass_t"] + 1.5, hc_z), segs=10, mat=m_retainer)
    # Center circular pocket for Φ48.96 AMOLED outline (shifted down 3.0 mm!)
    cut_circ = build_cyl("_cut_ret_c", P["amoled175_od"] / 2.0 + 0.25, 6.0, col_stl,
                         center=(0, -head_d / 2.0 + P["glass_t"] + 1.5, screen_zc), axis='Y', segs=64)
    apply_boolean(ret, cut_circ, 'DIFFERENCE')
    # Upper forehead sensor cutouts aligned to cover-glass datum: 8.5 x 5.0 mm optical window + 10.4 x 5.4 Poron gasket recess!
    tof_zc = hc_z + P["tof_z_offset"]
    cut_tof = build_box("_cut_ret_tof", 8.5, 6.0, 5.0, col_stl,
                        center=(P["tof_x_offset"], -head_d / 2.0 + P["glass_t"] + 1.5, tof_zc))
    cut_tof_gasket = build_box("_cut_ret_tof_g", P["tof_gasket_w"] + 0.2, 1.0, P["tof_gasket_h"] + 0.2, col_stl,
                               center=(P["tof_x_offset"], -head_d / 2.0 + P["glass_t"] + 0.5, tof_zc))
    cut_als = build_box("_cut_ret_als", 4.4, 6.0, 3.2, col_stl,
                        center=(6.5, -head_d / 2.0 + P["glass_t"] + 1.5, tof_zc))
    apply_boolean(ret, cut_tof, 'DIFFERENCE')
    apply_boolean(ret, cut_tof_gasket, 'DIFFERENCE')
    apply_boolean(ret, cut_als, 'DIFFERENCE')
    # Bottom FPC exit notch
    cut_fpc = build_box("_cut_ret_fpc", 18.0, 6.0, 4.0, col_stl,
                        center=(0.0, -head_d / 2.0 + P["glass_t"] + 1.5, hc_z - 26.0))
    apply_boolean(ret, cut_fpc, 'DIFFERENCE')
    finalize_mesh(ret, 36.0)

    # =======================================================================
    # 4. STL_03_NeckUBracket (turntable Z=36.8, pitch pivot at 0,+8,46)
    # =======================================================================
    piv_y, piv_z = P["pitch_piv_y"], P["pitch_piv_z"]
    zt = P["base_top_z"] + P["turntable_t"]  # 36.8 mm
    inner_x = P["u_inner_gap"] / 2.0  # 17.0 mm
    arm_t = P["u_arm_t"]              # 3.0 mm
    arm_w = P["u_arm_w"]              # 12.0 mm
    # Twin side L-feet cleared strictly outside PitchServo body (|X| >= 13.8 > 12.75!) + low 1.2 mm tie!
    neck = build_rounded_prism_z("03_neck_u_bracket", 8.0, arm_w + 6.0, 2.4, 2.0,
                                 col_stl, center=(-17.8, piv_y, zt + 1.2), segs=6, mat=m_neck)
    rfoot = build_rounded_prism_z("_rfoot", 8.0, arm_w + 6.0, 2.4, 2.0,
                                  col_stl, center=(+17.8, piv_y, zt + 1.2), segs=6)
    apply_boolean(neck, rfoot, 'UNION')
    # Front-offset cross-tie (inset Z=36.85..38.40, Y=0.3..3.3 -> zero coplanar face with L-feet, clears PitchServo across -10°..+22°!)
    tie = build_box("_utie", P["u_inner_gap"] + 2 * arm_t - 4.0, 3.0, 1.55, col_stl, center=(0, 1.8, zt + 0.825))
    apply_boolean(neck, tie, 'UNION')
    for sgn in (-1, 1):
        ax = sgn * (inner_x + arm_t / 2.0)
        arm = build_box(f"_uarm_{sgn}", arm_t, arm_w, piv_z - zt, col_stl,
                        center=(ax, piv_y, (zt + piv_z) / 2.0))
        apply_boolean(neck, arm, 'UNION')
        cap = build_cyl(f"_ucap_{sgn}", arm_w / 2.0, arm_t, col_stl,
                        center=(ax, piv_y, piv_z), axis='X', segs=36)
        apply_boolean(neck, cap, 'UNION')
        sh = build_cyl(f"_ush_{sgn}", 2.6, arm_t + 3.0, col_stl,
                       center=(ax, piv_y, piv_z), axis='X', segs=28)
        apply_boolean(neck, sh, 'DIFFERENCE')
    for mx, my in [(-16.8, piv_y - 5.5), (16.8, piv_y - 5.5), (-16.8, piv_y + 5.5), (16.8, piv_y + 5.5)]:
        bh = build_cyl(f"_nbh_{mx}_{my}", 1.15, 6.0, col_stl, center=(mx, my, zt + 1.2), axis='Z', segs=20)
        apply_boolean(neck, bh, 'DIFFERENCE')
    finalize_mesh(neck, 35.0)

    # =======================================================================
    # 5. STL_04_YawTurntable (nominal Z=34.25..36.8, OD Φ64.0, plus lower hub)
    # =======================================================================
    tt_z0 = P["base_top_z"] + P["turntable_gap"]  # 34.25 mm including running gap
    tt = build_cyl("04_yaw_turntable", P["turntable_od"] / 2.0, P["turntable_t"] - P["turntable_gap"],
                   col_stl, center=(0, 0, (tt_z0 + zt) / 2.0), axis='Z', segs=96, mat=m_neck, chamfer=0.45)
    # Lower guide flange stepping down into 6706 bearing bore (ID 30 / OD 37, Z=30.0..34.0 -> r_flange=14.8, Z_bot=30.05!)
    # Clears Yaw STS3032 body top (Z=29.52) by +0.53 mm and bearing ID (R=15.0) by +0.20 mm!
    flange = build_cyl("_tt_flange", 14.8, 4.4, col_stl, center=(0, 0, tt_z0 - 2.0), axis='Z', segs=72)
    apply_boolean(tt, flange, 'UNION')
    # Horn pocket recess underneath flange for STS3032 25T horn (Z=30.05..33.3, R=9.3 -> clears horn Z=30.0..32.8!)
    hp = build_cyl("_tt_hp", 9.3, 3.6, col_stl, center=(0, 0, 31.5), axis='Z', segs=48)
    apply_boolean(tt, hp, 'DIFFERENCE')
    # Center M2.3 screw access hole
    cs = build_cyl("_tt_cs", 1.5, 10.0, col_stl, center=(0, 0, tt_z0), axis='Z', segs=24)
    apply_boolean(tt, cs, 'DIFFERENCE')
    # Hard-stop lug at R=21.2 mm, front -Y (angle -90 deg), drops Z=33.2..34.8 inside BaseShell's ±70.4° groove (floor 32.9)!
    lug = build_box("_tt_lug", 4.0, 4.0, 1.6, col_stl, center=(0, -21.2, P["base_top_z"]))
    apply_boolean(tt, lug, 'UNION')
    # Rear cable grommet pass-through hole (Φ6.4 mm with R≥6 mm flared bottom bellmouth!)
    gh = build_cyl("_tt_grom", P["grommet_d"] / 2.0, 8.0, col_stl, center=(0, P["slot_r"], tt_z0 + 1.0), axis='Z', segs=36)
    apply_boolean(tt, gh, 'DIFFERENCE')
    bm_gf = bmesh.new()
    bmesh.ops.create_cone(bm_gf, cap_ends=True, cap_tris=False, segments=36,
                          radius1=4.8, radius2=P["grommet_d"] / 2.0, depth=1.6)
    bmesh.ops.translate(bm_gf, verts=bm_gf.verts, vec=(0, P["slot_r"], tt_z0 + 0.6))
    apply_boolean(tt, create_mesh_obj("_tt_grom_flare", bm_gf, col_stl), 'DIFFERENCE')
    finalize_mesh(tt, 35.0)

    # =======================================================================
    # 6. STL_05_BaseShell (stationary Φ80 x 34, skirt Z=8.2..34, bosses Z=4..18)
    # =======================================================================
    # Single manifold revolved profile -> ZERO coplanar edges!
    # Bearing 6706 (OD 37.0/R=18.5, ID 30.0/R=15.0, H=4.0) seats at Z=30.0..34.0 ABOVE Yaw STS3032 body top (29.52)!
    # Bore R=18.6 (+0.10 mm clear), shelf Z=29.95 (+0.43 mm above servo body top!) -> ZERO overlaps!
    r_out = P["base_od"] / 2.0        # 41.0 (Φ82.0!)
    r_in = r_out - P["base_wall"]     # 38.6
    ch = 0.6
    zt_b = P["base_top_z"]            # 34.0
    r_pcb = P["base_lower_pcb_id"] / 2
    r_bore = P["bearing_bore_r"]      # 18.56 mm (Φ37.12 transition fit for 6706 OD 37.00!)
    prof_base = [
        (r_pcb, 8.2),
        (r_out - ch, 8.2),
        (r_out, 8.2 + ch),
        (r_out, zt_b - ch),
        (r_out - ch, zt_b),
        (r_bore, zt_b),
        (r_bore, 29.95),
        (15.2, 29.95),
        (15.2, 29.8),
        (20.6, 29.8),
        (20.6, zt_b - P["base_top_wall"]),
        (r_in, zt_b - P["base_top_wall"]),
        (r_in, P["base_lower_pcb_step_top_z"] + 0.8),
        (r_pcb, P["base_lower_pcb_step_top_z"]),
    ]
    bm_b = bmesh.new()
    segs_b = 96
    rings_b = []
    for i in range(segs_b):
        a = 2.0 * math.pi * i / segs_b
        ca, sa = math.cos(a), math.sin(a)
        rings_b.append([bm_b.verts.new((rr * ca, rr * sa, zz)) for rr, zz in prof_base])
    np_b = len(prof_base)
    for i in range(segs_b):
        j = (i + 1) % segs_b
        for k in range(np_b):
            kn = (k + 1) % np_b
            bm_b.faces.new([rings_b[i][k], rings_b[j][k], rings_b[j][kn], rings_b[i][kn]])
    base = create_mesh_obj("05_base_shell", bm_b, col_stl, m_shell)

    # Flared bottom lip chamfer cutter on curved slot to prevent wire abrasion!
    slot_cut = build_arc_slot_cutter("_slot_cut", P["slot_r"], P["slot_w"], P["slot_half_deg"],
                                     zt_b - P["base_top_wall"] - 0.6, zt_b + 0.8, col_stl, center_angle_deg=90.0)
    apply_boolean(base, slot_cut, 'DIFFERENCE')
    slot_flare = build_arc_slot_cutter("_slot_flare", P["slot_r"], P["slot_w"] + 2.4, P["slot_half_deg"] + 1.5,
                                       zt_b - P["base_top_wall"] - 0.6, zt_b - P["base_top_wall"] + 0.65,
                                       col_stl, center_angle_deg=90.0)
    apply_boolean(base, slot_flare, 'DIFFERENCE')

    # Recessed hard-stop track groove in top deck (R=21.2, W=4.8, ±70.4° centered at -Y front = -90°, floor Z=32.9!)
    stop_groove = build_arc_slot_cutter("_stop_groove", 21.2, 4.8, 70.4,
                                        zt_b - 1.1, zt_b + 0.6, col_stl, center_angle_deg=-90.0)
    apply_boolean(base, stop_groove, 'DIFFERENCE')

    usbc_cut = build_rounded_prism_y("_usbc_cut", P["usbc_w"], P["usbc_h"], 12.0, P["usbc_r"], col_stl,
                                     center=(0, r_out - 1.2, P["usbc_z_center"]), segs=12)
    apply_boolean(base, usbc_cut, 'DIFFERENCE')

    # Three through-bosses carry steel clamp force directly into the ABS shell.
    # PCB/PMMA surround the sleeve with radial clearance, so neither is a structural washer.
    for idx, deg in enumerate(P["base_fastener_angles_deg"]):
        bx, by = polar_xy(P["base_fastener_radius"], deg)
        pillar = build_cyl(f"_pstand_{idx}", P["base_boss_od"] / 2.0, 14.0, col_stl,
                           center=(bx, by, P["steel_t"] + 7.0), segs=48)
        # Radial rib connects pillar cleanly to Φ82 inner wall (r_in=38.6).
        rib = build_box(f"_pstand_rib_{idx}", 7.4, 4.0, 7.0, col_stl, center=(0, 0, 14.4))
        rib.location = (*polar_xy(36.5, deg), 0.0)
        rib.rotation_euler.z = math.radians(deg)
        bpy.context.view_layer.update()
        apply_boolean(base, rib, 'UNION')
        apply_boolean(base, pillar, 'UNION')
        # Provisional blind heat-set insert bore, opening at underside Z=4.
        depth = P["base_insert_pilot_depth"]
        pilot = build_cyl(f"_insert_pilot_{idx}", P["base_insert_pilot_d"] / 2.0, depth + 0.2, col_stl,
                          center=(bx, by, P["steel_t"] + (depth - 0.2) / 2.0), segs=48)
        apply_boolean(base, pilot, 'DIFFERENCE')
        relief = build_cyl(f"_insert_relief_{idx}", P["base_screw_clearance_d"] / 2, 1.0, col_stl,
                           center=(bx, by, P["steel_t"] + depth + 0.25), segs=48)
        apply_boolean(base, relief, 'DIFFERENCE')

    # Yaw servo upper mounting pillars: left (-20.8) clears bearing OD R=18.5 (-18.8 < -18.5) & servo body (-17.2) & ear top (25.57)!
    pil_l = build_box("_ypil_l", 4.0, 12.1, 6.4, col_stl, center=(-20.8, 0.0, 29.0))
    apply_boolean(base, pil_l, 'UNION')
    # Right ear (+7.6) hangs from inner deck edge (X=19.1..23.1, clears bearing R=18.5 & bore R=18.68!)
    pil_r_top = build_box("_ypil_r_t", 4.0, 12.1, 2.8, col_stl, center=(21.1, 0.0, 30.8))
    apply_boolean(base, pil_r_top, 'UNION')
    pil_r_arm = build_box("_ypil_r_a", 15.0, 12.1, 1.8, col_stl, center=(14.8, 0.0, 28.6))
    apply_boolean(base, pil_r_arm, 'UNION')
    pil_r_drop = build_box("_ypil_r_d", 4.6, 12.1, 2.4, col_stl, center=(8.8, 0.0, 27.0))
    apply_boolean(base, pil_r_drop, 'UNION')

    finalize_mesh(base, 35.0)

    # =======================================================================
    # 7. STL_06_AcrylicHaloRing (Z = 4.0 .. 8.2 mm, OD Φ79.2, ID Φ56.0)
    # =======================================================================
    acrylic = build_annulus_z("06_acrylic_halo_ring", P["acrylic_id"] / 2.0, P["acrylic_od"] / 2.0,
                              P["steel_t"], P["steel_t"] + P["acrylic_t"],
                              col_stl, segs=96, mat=m_acrylic_stl, chamfer=0.4)
    # Top light-mixing channel groove for 16 downward SMD LEDs (R=32.5..36.5, Z=7.0..8.2)
    groove = build_annulus_z("_led_groove", 32.2, 36.6, 7.0, 8.6, col_stl, segs=96)
    apply_boolean(acrylic, groove, 'DIFFERENCE')
    for idx, deg in enumerate(P["base_fastener_angles_deg"]):
        x, y = polar_xy(P["base_fastener_radius"], deg)
        hole = build_cyl(f"_acrylic_boss_clr_{idx}", P["base_fastener_clearance_d"] / 2, 6.0, col_stl,
                         center=(x, y, 6.1), segs=48)
        apply_boolean(acrylic, hole, 'DIFFERENCE')
    finalize_mesh(acrylic, 35.0)

    # =======================================================================
    # 8. STL_07_BaseSteelPlate (PURE FLAT laser-cut 4.0 mm 304 SS, OD Φ81.6, ZERO CNC pocket milling!)
    # =======================================================================
    steel = build_cyl("07_base_steel_plate", P["steel_od"] / 2.0, P["steel_t"],
                      col_stl, center=(0, 0, P["steel_t"] / 2.0), axis='Z', segs=96, mat=m_steel, chamfer=0.45)
    # 3× M2.5 countersunk through-holes starting directly at Z=0.0 (NO CNC shallow foot pockets!)
    for idx, deg in enumerate(P["base_fastener_angles_deg"]):
        hx, hy = polar_xy(P["base_fastener_radius"], deg)
        h = build_cyl(f"_sh_{idx}", P["base_screw_clearance_d"] / 2, 8.0, col_stl,
                      center=(hx, hy, 2.0), segs=48)
        apply_boolean(steel, h, 'DIFFERENCE')
        cs_r = P["base_screw_head_d"] / 2
        sh_r = P["base_screw_clearance_d"] / 2
        z0 = -0.15
        z1 = cs_r - sh_r + 0.15
        bm_cs = bmesh.new()
        bmesh.ops.create_cone(bm_cs, cap_ends=True, cap_tris=False, segments=48,
                              radius1=cs_r + 0.15, radius2=sh_r - 0.15, depth=z1 - z0)
        bmesh.ops.translate(bm_cs, verts=bm_cs.verts, vec=(hx, hy, (z0 + z1) / 2))
        cs = create_mesh_obj(f"_scs_{idx}", bm_cs, col_stl)
        apply_boolean(steel, cs, 'DIFFERENCE')
    finalize_mesh(steel, 35.0)

    # =======================================================================
    # 8b. STL_09_SiliconeFootRing (continuous VHB compliant anti-slip ring w/ self-centering lip!)
    # =======================================================================
    m_sil = make_mat("Mat_Silicone_Ring", (0.045, 0.048, 0.052), roughness=0.78)
    r_si_in = P["silicone_ring_id"] / 2.0    # 37.0 mm (clears screw heads R=31.35..36.65!)
    r_si_out = P["silicone_ring_od"] / 2.0   # 40.8 mm
    z_si_b = -P["silicone_ring_t"]           # -1.2 mm (tabletop plane!)
    z_lip = P["silicone_ring_lip_h"]         # +0.8 mm outer locating lip hugs steel bevel!
    # Explicit 0.06 mm 3M VHB bondline gap (Z_top=-0.06, lip inner R=40.86) -> zero mesh overlap with steel plate!
    prof_si = [
        (r_si_in, z_si_b),
        (r_si_out + 0.56, z_si_b),
        (r_si_out + 0.56, z_lip),
        (r_si_out + 0.06, z_lip),
        (r_si_out + 0.06, -0.06),
        (r_si_in, -0.06),
    ]
    bm_si = bmesh.new()
    segs_si = 96
    rings_si = []
    for i in range(segs_si):
        a = 2.0 * math.pi * i / segs_si
        ca, sa = math.cos(a), math.sin(a)
        rings_si.append([bm_si.verts.new((rr * ca, rr * sa, zz)) for rr, zz in prof_si])
    np_si = len(prof_si)
    for i in range(segs_si):
        j = (i + 1) % segs_si
        for k in range(np_si):
            kn = (k + 1) % np_si
            bm_si.faces.new([rings_si[i][k], rings_si[j][k], rings_si[j][kn], rings_si[i][kn]])
    sil_ring = create_mesh_obj("09_silicone_foot_ring", bm_si, col_stl, m_sil)
    finalize_mesh(sil_ring, 35.0)

    # Authentic ST AN5856 dual-chamber Poron gasket:
    # - Rear 1.50 mm surrounds chip body (6.8x3.4 pocket clears 6.4x3.0 chip!)
    # - Front 0.38 mm has two 2.8x2.8 optical windows separated by 0.8 mm central septum wall!
    m_poron = make_mat("Mat_Poron_Black", (0.03, 0.03, 0.035), roughness=0.92)
    tof_zc = hc_z + P["tof_z_offset"]
    y_g0 = -head_d / 2.0 + P["glass_t"]             # -27.80 (cover glass rear datum)
    g_yc = y_g0 + P["tof_gasket_comp_t"] / 2.0      # -26.85 (spans -27.80 .. -25.90)
    gasket = build_box("10_tof_poron_gasket", P["tof_gasket_w"], P["tof_gasket_comp_t"], P["tof_gasket_h"],
                       col_stl, center=(P["tof_x_offset"], g_yc, tof_zc), mat=m_poron)
    # Rear chip surround pocket (Y = -27.42 .. -25.90 -> 0.02 mm front gap to chip face at -27.40!)
    rear_pocket = build_box("_tof_rp", 6.8, 1.8, 3.4, col_stl,
                            center=(P["tof_x_offset"], y_g0 + 0.38 + 0.90, tof_zc))
    apply_boolean(gasket, rear_pocket, 'DIFFERENCE')
    # Front twin optical apertures separated by 0.8 mm septum wall (Y = -27.80 .. -27.42!)
    for sgn in (-1, 1):
        cx_off = sgn * (P["tof_septum_t"] / 2.0 + 1.4)
        cc = build_box(f"_tof_cav_{sgn}", 2.8, 1.2, 2.8, col_stl,
                       center=(P["tof_x_offset"] + cx_off, y_g0 + 0.10, tof_zc))
        apply_boolean(gasket, cc, 'DIFFERENCE')
    finalize_mesh(gasket, 35.0)

    # =======================================================================
    # 9. Internal Components / Collision Envelopes (Components_Ref)
    # =======================================================================
    # Cover glass (55.6 x 55.6 x 1.2 mm flush at Y=-29.0..-27.8)
    glass = build_rounded_prism_y("PART_CoverGlass", P["glass_w"], P["glass_h"], P["glass_t"],
                                  P["glass_r"], col_ref, center=(0, -head_d / 2.0 + P["glass_t"] / 2.0, hc_z),
                                  segs=12, mat=m_glass)
    finalize_mesh(glass, 30.0)

    # 1.75" Round AMOLED bare panel + carrier (Φ48.96 x 2.8 mm, shifted down 2.5 mm)
    amoled = build_cyl("PART_AMOLED_175", P["amoled175_od"] / 2.0, P["amoled175_t"], col_ref,
                       center=(0, -head_d / 2.0 + P["glass_t"] + 0.2 + P["amoled175_t"] / 2.0, screen_zc),
                       axis='Y', segs=72, mat=m_screen)
    finalize_mesh(amoled, 35.0)

    # Cute minimal glowing eyes flush just in front of smoked glass face so they shine clearly in hero view!
    eye_y = -head_d / 2.0 - 0.08
    for sgn in (-1, 1):
        eye = build_rounded_prism_y(f"PART_Eye_{sgn}", 6.4, 9.2, 0.16, 3.1, col_ref,
                                    center=(sgn * 8.4, eye_y, screen_zc + 1.2), segs=10, mat=m_eye)
        finalize_mesh(eye, 35.0)

    # Orange Kapton S-bend FPC envelope (connects bottom of AMOLED to Mainboard ZIF!)
    fpc_pts = catmull_rom_chain([
        (0.0, -24.8, screen_zc - 19.0),
        (0.0, -22.2, screen_zc - 22.8),
        (0.0, -18.8, screen_zc - 20.0),
        (0.0, -16.8, screen_zc - 11.5),
        (0.0, -13.1, screen_zc - 10.0),
    ], samples_per_seg=8)
    # Build ribbon strip (14 mm wide x 0.35 mm thick)
    bm_fpc = bmesh.new()
    prev_ring = None
    for i, p in enumerate(fpc_pts):
        t = (fpc_pts[min(i + 1, len(fpc_pts) - 1)] - fpc_pts[max(i - 1, 0)]).normalized()
        up = Vector((1, 0, 0)).cross(t).normalized()
        hw_f, ht_f = 7.0, 0.18
        ring = [
            bm_fpc.verts.new(p + Vector((-hw_f, 0, 0)) + up * ht_f),
            bm_fpc.verts.new(p + Vector((hw_f, 0, 0)) + up * ht_f),
            bm_fpc.verts.new(p + Vector((hw_f, 0, 0)) - up * ht_f),
            bm_fpc.verts.new(p + Vector((-hw_f, 0, 0)) - up * ht_f),
        ]
        if prev_ring is not None:
            for k in range(4):
                kn = (k + 1) % 4
                bm_fpc.faces.new([prev_ring[k], prev_ring[kn], ring[kn], ring[k]])
        else:
            bm_fpc.faces.new(list(reversed(ring)))
        prev_ring = ring
    bm_fpc.faces.new(prev_ring)
    fpc = create_mesh_obj("PART_FPC_Envelope", bm_fpc, col_ref, m_fpc)
    finalize_mesh(fpc, 35.0)

    # VL53L5CX narrow daughterboard (14.0x6.2x1.0 mm) + bare chip (6.4x3.0x1.5) + SH1.0-6P rear connector
    # Mounted straight behind cover-glass + compressed Poron gasket (2-layer datum!)
    tof_zc = hc_z + P["tof_z_offset"]
    y_tof_chip_c = -head_d / 2.0 + P["glass_t"] + P["tof_air_gap"] + 0.75
    tof_chip = build_box("PART_VL53L5CX_Chip", 6.4, 1.5, 3.0, col_ref,
                         center=(P["tof_x_offset"], y_tof_chip_c, tof_zc), mat=m_ic)
    y_tof_pcb_c = -head_d / 2.0 + P["glass_t"] + P["tof_gasket_comp_t"] + P["tof_board_t"] / 2.0 + 0.02
    tof_pcb = build_box("PART_VL53L5CX_Board", P["tof_board_w"], P["tof_board_t"], P["tof_board_h"], col_ref,
                        center=(P["tof_x_offset"], y_tof_pcb_c, tof_zc), mat=m_pcb)
    tof_conn = build_box("PART_VL53L5CX_SH10", 8.0, 2.2, 2.8, col_ref,
                         center=(P["tof_x_offset"], y_tof_pcb_c + P["tof_board_t"] / 2.0 + 1.12, tof_zc), mat=m_horn)
    als_chip = build_box("PART_BH1750", 3.0, 1.0, 2.0, col_ref,
                         center=(6.5, -head_d / 2.0 + P["glass_t"] + 1.0 + 0.5, tof_zc), mat=m_ic)

    # Hidden fit-check envelope: 2.06" rect AMOLED (old 20x15 EVT breakout REMOVED in !)
    a206 = build_box("REF_AMOLED_206_Bare", P["amoled206_w"], P["amoled206_t"], P["amoled206_h"],
                     col_hid, center=(0, -head_d / 2.0 + P["glass_t"] + 0.2 + P["amoled206_t"] / 2.0, screen_zc),
                     mat=m_fpc)
    a206.hide_render = True

    # Top capacitive copper foil pad
    cu_pad = build_box("PART_TopCopperPad", 35.0, 25.0, 0.25, col_ref,
                       center=(0, -4.0, P["head_bot_z"] + head_h - hw + 0.15), mat=m_copper)

    # 4L ESP32-S3 Mainboard (52 x 52 x 1.6) + Front Shield + Rear Component Envelope
    pcb_yc = P["pcb_y_front"] + P["pcb_t"] / 2.0  # -12.2
    pcb_zc = P["pcb_z_bot"] + P["pcb_h"] / 2.0    # 81.0
    mb = build_box("PART_Mainboard_S3", P["pcb_w"], P["pcb_t"], P["pcb_h"], col_ref,
                   center=(0, pcb_yc, pcb_zc), mat=m_pcb)
    # ESP32-S3-WROOM-1 RF shield can on front (-Y) face
    s3_can = build_box("PART_ESP32S3_Can", 18.0, 3.2, 25.5, col_ref,
                       center=(0.0, P["pcb_y_front"] - 1.6, pcb_zc + 4.0), mat=m_shield)
    # Rear SMD / JST / ZIF envelope (kept detailed visually + envelope clean)
    rear_env = build_box("PART_Mainboard_RearEnv", 42.0, 4.8, 42.0, col_ref,
                         center=(0.0, P["pcb_y_front"] + P["pcb_t"] + 2.4, pcb_zc), mat=m_ic)
    rear_env.hide_render = True  # use clean visual sub-chips for render, envelope for BVHTree!
    # Visual chips on mainboard rear for crisp cutaway
    bm_chips = bmesh.new()
    for (cx, cz, sx, sz, sy) in [
        (0.0, 62.0, 14.0, 6.0, 4.6),   # 6-pin JST socket
        (0.0, 74.0, 15.0, 4.2, 2.2),   # ZIF connector
        (-12.0, 88.0, 4.5, 4.5, 1.8),  # MAX98357A amp
        (12.0, 88.0, 4.0, 4.0, 1.4),   # ICM-42688-P IMU area
        (11.0, 74.0, 5.5, 5.5, 3.0),   # Buck inductor
        (-13.0, 70.0, 4.2, 4.2, 4.6),  # Bulk cap
        (13.0, 63.0, 4.2, 4.2, 4.6),   # Bulk cap
    ]:
        m = Matrix.Translation((cx, P["pcb_y_front"] + P["pcb_t"] + sy / 2.0, cz)) @ Matrix.Diagonal((sx, sy, sz, 1.0))
        bmesh.ops.create_cube(bm_chips, size=1.0, matrix=m)
    create_mesh_obj("VIS_Mainboard_Components", bm_chips, col_ref, m_ic)

    # 20 mm Micro Cavity Speaker (20 x 20 x 9.5 mm)
    spk = build_rounded_box("PART_Speaker_20mm", P["spk_w"], P["spk_d"], P["spk_h"], 1.5,
                            col_ref, center=(0, P["spk_y_front"] + P["spk_d"] / 2.0, P["spk_z_center"]),
                            segs=4, mat=m_spk)
    spk_cone = build_cyl("VIS_Speaker_Cone", 7.2, 1.2, col_ref,
                         center=(0, P["spk_y_front"] - 0.1, P["spk_z_center"]), axis='Y', segs=36, mat=m_neck)

    # 4× M2 knurled brass heat-set inserts inside front shell bosses
    for idx, (bx, bz) in enumerate(boss_coords):
        ins = build_annulus_z(f"PART_M2_Insert_{idx}", 1.0, 1.75, -2.0, 2.0, col_ref, segs=24, mat=m_brass)
        ins.rotation_euler = (math.pi * 0.5, 0.0, 0.0)
        ins.location = (bx, split_y - 2.0, bz)

    # Pitch STS3032 (fixed inside HEAD saddle, shaft axis along X, spline facing +X right, shorter end facing +Y rear!)
    p_servo, p_sx = build_servo_sts3032("PART_PitchServo_STS3032", col_ref, m_servo, m_horn,
                                        ears_pos='MID', double_shaft=True)
    # Local servo: shaft at (+5.6, 0, Z), axis +Z, L along X, W along Y.
    # Rotate so shaft points +X (RotY(+90)), near end faces +Y rear (RotX(-90) around shaft -> L maps to -Y!):
    # Let's compose carefully: want local +Z (shaft) -> world +X; local +X (shaft end) -> world +Y!
    m_ps = Matrix((
        (0.0, 0.0, 1.0, -P["servo_body_h"] / 2.0),   # wait: X center = 0 (body -12.75..+12.75, spline +15.75!)
        (1.0, 0.0, 0.0, piv_y - p_sx),               # local X=+5.6 maps to world Y=piv_y=+8.0!
        (0.0, 1.0, 0.0, piv_z),                      # local Y maps to world Z=42.0!
        (0.0, 0.0, 0.0, 1.0),
    ))
    p_servo.matrix_world = m_ps
    bpy.context.view_layer.objects.active = p_servo
    p_servo.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    p_servo.select_set(False)

    # Pitch 25T metal horn (+X side inside U-arm!)
    p_horn = build_cyl("PART_PitchHorn", P["servo_horn_d"] / 2.0, P["servo_horn_t"], col_ref,
                       center=(inner_x - P["servo_horn_t"] / 2.0 - 0.1, piv_y, piv_z), axis='X', segs=36, mat=m_horn)

    # Yaw STS3032 (upright direct-drive seated directly on flat 4.0 mm steel plate! body top Z=29.52, spline top Z=32.52!)
    y_servo, y_sx = build_servo_sts3032("PART_YawServo_STS3032", col_ref, m_servo, m_horn,
                                        ears_pos='HIGH', double_shaft=False)
    y_servo.location = (-y_sx, 0.0, P["steel_t"] + 0.02)
    bpy.context.view_layer.objects.active = y_servo
    y_servo.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    y_servo.select_set(False)

    # Yaw 25T metal horn (engaging spline Z=30.0..32.8 -> clears servo body top 29.52 by +0.48 mm!)
    y_horn = build_cyl("PART_YawHorn", P["servo_horn_d"] / 2.0, P["servo_horn_t"], col_ref,
                       center=(0.0, 0.0, 31.4), axis='Z', segs=36, mat=m_horn)

    # Thin-section bearing 6706 (OD 37, ID 30, H 4.0) at Z=30.0..34.0 (COMPLETELY ABOVE servo body top 29.52!)
    bearing = build_annulus_z("PART_Bearing_6706", 15.0, 18.5, 30.0, 34.0, col_ref, segs=64, mat=m_shield, chamfer=0.2)

    # 2L Circular Ring PCB (ID Φ46.0, OD Φ76.4, Z=9.2..10.8) + 16 downward SMD LEDs + rear USB-C!
    ring_pcb = build_annulus_z("PART_RingPCB", P["ring_pcb_id"] / 2.0, P["ring_pcb_od"] / 2.0,
                               9.2, 10.8, col_ref, segs=96, mat=m_pcb)
    for idx, deg in enumerate(P["base_fastener_angles_deg"]):
        x, y = polar_xy(P["base_fastener_radius"], deg)
        hole = build_cyl(f"_pcb_boss_clr_{idx}", P["base_fastener_clearance_d"] / 2, 4.0, col_ref,
                         center=(x, y, 10.0), segs=48)
        apply_boolean(ring_pcb, hole, 'DIFFERENCE')
    finalize_mesh(ring_pcb)
    bm_leds = bmesh.new()
    for deg in P["ring_led_angles_deg"]:
        a = math.radians(deg)
        lx, ly = polar_xy(P["ring_led_radius"], deg)
        m = Matrix.Translation((lx, ly, 9.2 - 1.78 / 2)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Diagonal((2.8, 3.2, 1.78, 1.0))
        bmesh.ops.create_cube(bm_leds, size=1.0, matrix=m)
    leds = create_mesh_obj("VIS_Ring_16_LEDs", bm_leds, col_ref, m_led)

    # Rear USB-C receptacle on RingPCB (+Y)
    usbc_rcp = build_rounded_prism_y("PART_USBC_Receptacle", 8.94, 3.26, 7.35, 1.1, col_ref,
                                     center=(0.0, 35.8, P["usbc_pcb_z_center"]), segs=8, mat=m_shield)
    # Braided USB-C plug boot (13.6 x 7.8 mm worst-case thick braided overmold) + tail exiting rear (+Y)
    usbc_boot = build_rounded_prism_y("PART_USBC_Plug_Ref", 13.6, 7.8, 22.0, 2.8, col_ref,
                                      center=(0.0, 49.0, P["usbc_pcb_z_center"]), segs=8, mat=m_usbc)
    cb_tail = build_tube_along_points("VIS_USBC_Cable", [
        (0, 59.0, P["usbc_pcb_z_center"]),
        (0, 68.0, 9.5),
        (0, 82.0, 4.2),
        (0, 105.0, 2.2),
        (0, 130.0, 2.2),
    ], 2.1, col_ref, segs=16, mat=m_cable)

    # Neutral pose 6-core Φ2.8 mm harness (dynamically rebuilt per angle in BVHTree sweep!)
    h_pts, h_len, h_free, h_rmin = build_harness_points(0.0, 0.0)
    harness = build_tube_along_points("PART_Harness_6Core", h_pts, P["cable_d"] / 2.0,
                                      col_dyn, segs=16, mat=m_cable)
    finalize_mesh(harness, 40.0)

    # Save group references for kinematics & audits
    groups = {
        "base_static": [base, acrylic, steel, sil_ring, ring_pcb, y_servo, bearing, usbc_rcp, usbc_boot],
        "yaw_group": [tt, neck, y_horn],
        "head_group": [head_front, head_rear, ret, glass, amoled, fpc, tof_chip, tof_pcb, tof_conn,
                       gasket, als_chip, cu_pad, mb, s3_can, rear_env, spk, p_servo, p_horn],
        "harness": harness,
    }
    return groups


# ---------------------------------------------------------------------------
# Watertight / Manifold / Wall Thickness / Mass & CG Audits
# ---------------------------------------------------------------------------
def bmesh_signed_volume_and_centroid(bm):
    """Exact tetrahedron signed volume & centroid (mm^3, mm)."""
    bm_tri = bm.copy()
    bmesh.ops.triangulate(bm_tri, faces=bm_tri.faces)
    vol = 0.0
    cx = cy = cz = 0.0
    for f in bm_tri.faces:
        v0, v1, v2 = f.verts[0].co, f.verts[1].co, f.verts[2].co
        dv = v0.dot(v1.cross(v2)) / 6.0
        vol += dv
        cx += dv * (v0.x + v1.x + v2.x) * 0.25
        cy += dv * (v0.y + v1.y + v2.y) * 0.25
        cz += dv * (v0.z + v1.z + v2.z) * 0.25
    bm_tri.free()
    if abs(vol) < 1e-6:
        return 0.0, (0.0, 0.0, 0.0)
    return vol, (cx / vol, cy / vol, cz / vol)


def estimate_min_wall_mm(obj, sample_target=450):
    """Inward ray-cast sampling from face centers (excludes tiny chamfer/boss edges < 0.35 mm noise)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    bvh = BVHTree.FromBMesh(bm)
    faces = list(bm.faces)
    step = max(1, len(faces) // sample_target)
    dists = []
    for f in faces[::step]:
        if f.calc_area() < 1.2:
            continue
        n = f.normal
        c = f.calc_center_median()
        origin = c - n * 0.02
        hit, hit_n, _, dist = bvh.ray_cast(origin, -n, 40.0)
        if hit is not None and dist > 0.35:
            # true opposing wall faces opposite direction!
            if hit_n.dot(n) < -0.5:
                dists.append(dist)
    bm.free()
    if not dists:
        return None, None
    dists.sort()
    p5 = dists[max(0, int(len(dists) * 0.05))]
    med = dists[len(dists) // 2]
    return round(p5, 2), round(med, 2)


def export_and_audit_stls():
    col_stl = bpy.data.collections["STL_Printable"]
    results = {}
    for obj in sorted(col_stl.objects, key=lambda o: o.name):
        if obj.type != 'MESH':
            continue
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.normal_update()
        non_manifold = sum(1 for e in bm.edges if not e.is_manifold)
        boundary = sum(1 for e in bm.edges if e.is_boundary)
        vol_mm3, cent = bmesh_signed_volume_and_centroid(bm)
        # bounding box
        xs = [v.co.x for v in bm.verts]
        ys = [v.co.y for v in bm.verts]
        zs = [v.co.z for v in bm.verts]
        bm.free()

        p5_wall, med_wall = estimate_min_wall_mm(obj)
        # Export binary STL in mm
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        stl_path = STL_DIR / f"{obj.name}.stl"
        bpy.ops.wm.stl_export(filepath=str(stl_path), export_selected_objects=True, ascii_format=False)
        obj.select_set(False)

        # Density mapping
        if "steel" in obj.name:
            rho = P["rho_steel"]
        elif "acrylic" in obj.name:
            rho = P["rho_acrylic"]
        elif "silicone" in obj.name:
            rho = P["rho_silicone"]
        elif "poron" in obj.name:
            rho = P["rho_poron"]
        else:
            rho = P["rho_abs"]
        mass_g = abs(vol_mm3) / 1000.0 * rho

        results[obj.name] = {
            "stl_path": stl_path.relative_to(OUT_DIR).as_posix(),
            "stl_bytes": stl_path.stat().st_size,
            "watertight": (non_manifold == 0 and boundary == 0 and vol_mm3 > 0),
            "non_manifold_edges": non_manifold,
            "boundary_edges": boundary,
            "volume_cm3": round(abs(vol_mm3) / 1000.0, 3),
            "signed_vol_positive": vol_mm3 > 0,
            "centroid_mm": [round(c, 2) for c in cent],
            "bbox_mm": {
                "x": [round(min(xs), 2), round(max(xs), 2)],
                "y": [round(min(ys), 2), round(max(ys), 2)],
                "z": [round(min(zs), 2), round(max(zs), 2)],
                "size": [round(max(xs) - min(xs), 2), round(max(ys) - min(ys), 2), round(max(zs) - min(zs), 2)],
            },
            "wall_p5_mm": p5_wall,
            "wall_median_mm": med_wall,
            "density_g_cm3": rho,
            "mass_g": round(mass_g, 2),
        }
    return results


# ---------------------------------------------------------------------------
# True 3D BVHTree Full-Sweep Interference Verification
# ---------------------------------------------------------------------------
def build_bvh_transformed(obj, mat=None):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    if mat is not None:
        bmesh.ops.transform(bm, matrix=mat, verts=bm.verts)
    else:
        bmesh.ops.transform(bm, matrix=obj.matrix_world, verts=bm.verts)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bvh = BVHTree.FromBMesh(bm)
    verts_world = [v.co.copy() for v in bm.verts]
    bm.free()
    return bvh, verts_world


def min_distance_pair(bvh_a, verts_a, bvh_b, verts_b):
    """Exact triangle-overlap check + bidirectional vertex-to-BVH nearest distance (mm)."""
    overlaps = bvh_a.overlap(bvh_b)
    if overlaps:
        return -1.0, len(overlaps)
    best = 1e9
    step_a = max(1, len(verts_a) // 600)
    for v in verts_a[::step_a]:
        loc, _, _, d = bvh_b.find_nearest(v, best)
        if loc is not None and d < best:
            best = d
    step_b = max(1, len(verts_b) // 600)
    for v in verts_b[::step_b]:
        loc, _, _, d = bvh_a.find_nearest(v, best)
        if loc is not None and d < best:
            best = d
    return best, 0


def run_bvh_sweep(groups):
    base_map = {o.name: build_bvh_transformed(o) for o in groups["base_static"]}
    yaw_names = [o.name for o in groups["yaw_group"]]
    head_names = [o.name for o in groups["head_group"]]

    # Critical pairs to test:
    # 1. Head exterior shells vs Base top/USB-C/static (Pitch x Yaw)
    # 2. Head shell (incl. saddle pocket!) vs Neck U-bracket & Yaw turntable (Pitch!)
    # 3. Yaw turntable & hard-stop lug vs Base shell & Bearing (Yaw ±60° and ±65°!)
    # 4. Internal head components clearance check (at neutral 0,0)
    # 5. Dynamic 6-core harness vs Base shell, Yaw servo, RingPCB (Yaw ±60°, ±65°)

    yaw_angles = [-65.0, -60.0, 0.0, 60.0, 65.0]
    pitch_angles = [-10.0, 0.0, 7.0, 17.5, 19.7, 21.0, 22.0]

    sweep_results = []
    worst_head_base = 1e9
    worst_head_neck = 1e9
    worst_pservo_neck = 1e9
    worst_tt_base = 1e9
    worst_cable = 1e9
    worst_bend_r = 1e9
    any_overlap = False
    cable_stats = {}

    head_ext = [o for o in groups["head_group"] if o.name in ("01_head_front_shell", "02_head_rear_shell")]
    base_check = [o for o in groups["base_static"] if o.name in ("05_base_shell", "06_acrylic_halo_ring", "PART_USBC_Plug_Ref")]

    for yaw in yaw_angles:
        my = rot_yaw_mat(yaw)
        bvh_tt, v_tt = build_bvh_transformed(bpy.data.objects["04_yaw_turntable"], my)
        bvh_bs, v_bs = base_map["05_base_shell"]
        d_tt, ov_tt = min_distance_pair(bvh_tt, v_tt, bvh_bs, v_bs)
        worst_tt_base = min(worst_tt_base, d_tt)
        if ov_tt > 0:
            any_overlap = True

        # Cable dynamic test for this yaw across Pitch ∈ [-10, 0, +22]!
        for cpitch in (-10.0, 0.0, 22.0):
            c_pts, c_arc, c_free, c_rmin = build_harness_points(yaw, cpitch)
            worst_bend_r = min(worst_bend_r, c_rmin)
            tmp_c = build_tube_along_points("_tmp_harness", c_pts, P["cable_d"] / 2.0,
                                            bpy.data.collections["FitCheck_Hidden"], segs=12)
            bvh_c, v_c = build_bvh_transformed(tmp_c)
            min_cb_d = 1e9
            cb_detail = {}
            for check_n in ("PART_YawServo_STS3032", "PART_RingPCB", "PART_USBC_Receptacle"):
                bc, vc = base_map[check_n]
                dc, ovc = min_distance_pair(bvh_c, v_c, bc, vc)
                cb_detail[check_n] = {"min_mm": round(dc, 2), "overlaps": ovc}
                min_cb_d = min(min_cb_d, dc)
                if ovc > 0:
                    any_overlap = True
            bpy.data.objects.remove(tmp_c, do_unlink=True)
            worst_cable = min(worst_cable, min_cb_d)
            cable_stats[f"yaw_{yaw:+.0f}_pitch_{cpitch:+.0f}"] = {
                "total_arc_mm": round(c_arc, 1),
                "base_free_len_mm": round(c_free, 1),
                "min_bend_radius_mm": round(c_rmin, 2),
                "passes_R_ge_6mm": c_rmin >= 6.0,
                "min_clearance_mm": round(min_cb_d, 2),
                "parts": cb_detail,
            }

        bvh_neck, v_neck = build_bvh_transformed(bpy.data.objects["03_neck_u_bracket"], my)
        for pitch in pitch_angles:
            mp = my @ rot_pitch_mat(pitch)
            hb_min = 1e9
            hb_ov = 0
            hn_min = 1e9
            hn_ov = 0
            for ho in head_ext:
                bh, vh = build_bvh_transformed(ho, mp)
                for bo in base_check:
                    bb, vb = base_map[bo.name]
                    d, ov = min_distance_pair(bh, vh, bb, vb)
                    hb_min = min(hb_min, d)
                    hb_ov += ov
                dn, ovn = min_distance_pair(bh, vh, bvh_neck, v_neck)
                hn_min = min(hn_min, dn)
                hn_ov += ovn

            # Also check PitchServo vs U-neck bracket dynamically at EVERY pose!
            bps, vps = build_bvh_transformed(bpy.data.objects["PART_PitchServo_STS3032"], mp)
            dpn, ovpn = min_distance_pair(bps, vps, bvh_neck, v_neck)
            worst_pservo_neck = min(worst_pservo_neck, dpn)
            if ovpn > 0:
                any_overlap = True

            # Head lowest world Z check at this pitch
            h_min_z = 1e9
            for ho in head_ext:
                for v in ho.data.vertices:
                    wz = (mp @ v.co).z
                    if wz < h_min_z:
                        h_min_z = wz

            worst_head_base = min(worst_head_base, hb_min)
            worst_head_neck = min(worst_head_neck, hn_min)
            if hb_ov > 0 or hn_ov > 0:
                any_overlap = True

            sweep_results.append({
                "yaw_deg": yaw,
                "pitch_deg": pitch,
                "head_min_world_z_mm": round(h_min_z, 2),
                "head_to_base_top_z_mm": round(h_min_z - P["base_top_z"], 2),
                "bvh_head_vs_base_mm": round(hb_min, 2),
                "head_vs_base_overlaps": hb_ov,
                "bvh_head_vs_neck_mm": round(hn_min, 2),
                "head_vs_neck_overlaps": hn_ov,
                "bvh_pitch_servo_vs_neck_mm": round(dpn, 2),
                "pitch_servo_vs_neck_overlaps": ovpn,
                "turntable_vs_base_mm": round(d_tt, 2),
                "turntable_vs_base_overlaps": ov_tt,
            })

    # Internal neutral clearance checks (no pitch/yaw motion)
    internal_pairs = [
        ("PART_AMOLED_175", "PART_Mainboard_S3"),
        ("PART_ESP32S3_Can", "PART_AMOLED_175"),
        ("PART_Mainboard_RearEnv", "PART_Speaker_20mm"),
        ("PART_Mainboard_S3", "PART_PitchServo_STS3032"),
        ("PART_Speaker_20mm", "PART_PitchServo_STS3032"),
        ("PART_Speaker_20mm", "02_head_rear_shell"),
        ("PART_AMOLED_175", "PART_VL53L5CX_Chip"),
        ("PART_AMOLED_175", "PART_VL53L5CX_Board"),
        ("PART_VL53L5CX_Board", "01_head_front_shell"),
        ("PART_VL53L5CX_Board", "PART_Mainboard_S3"),
        ("PART_VL53L5CX_SH10", "PART_ESP32S3_Can"),
        ("10_tof_poron_gasket", "PART_AMOLED_175"),
        ("10_tof_poron_gasket", "PART_VL53L5CX_Chip"),
        ("09_silicone_foot_ring", "07_base_steel_plate"),
        ("PART_PitchServo_STS3032", "01_head_front_shell"),
        ("PART_PitchServo_STS3032", "03_neck_u_bracket"),
        ("PART_YawServo_STS3032", "PART_RingPCB"),
        ("PART_YawServo_STS3032", "06_acrylic_halo_ring"),
        ("PART_YawServo_STS3032", "PART_Bearing_6706"),
        ("PART_YawServo_STS3032", "04_yaw_turntable"),
        ("PART_YawServo_STS3032", "05_base_shell"),
        ("PART_Bearing_6706", "05_base_shell"),
        ("PART_Bearing_6706", "04_yaw_turntable"),
        ("PART_YawHorn", "PART_Bearing_6706"),
        ("PART_RingPCB", "PART_USBC_Receptacle"),
        ("PART_RingPCB", "05_base_shell"),
        ("VIS_Ring_16_LEDs", "05_base_shell"),
        ("VIS_Ring_16_LEDs", "06_acrylic_halo_ring"),
        ("01_head_front_shell", "02_head_rear_shell"),
    ]
    internal_audit = {}
    for a_n, b_n in internal_pairs:
        oa, ob = bpy.data.objects.get(a_n), bpy.data.objects.get(b_n)
        if oa and ob:
            ba, va = build_bvh_transformed(oa)
            bb, vb = build_bvh_transformed(ob)
            d, ov = min_distance_pair(ba, va, bb, vb)
            internal_audit[f"{a_n}__vs__{b_n}"] = {"min_mm": round(d, 2), "overlaps": ov}

    # Check 2.06" rectangular AMOLED fit vs 1.75" cavity (20x15 EVT breakout replaced by narrow ToF daughterboard!)
    fit_check = {}
    o206 = bpy.data.objects["REF_AMOLED_206_Bare"]
    b206, v206 = build_bvh_transformed(o206)
    for tgt in ("01_head_front_shell", "PART_CoverGlass", "PART_VL53L5CX_Chip", "PART_VL53L5CX_Board", "PART_Mainboard_S3"):
        bt, vt = build_bvh_transformed(bpy.data.objects[tgt])
        d, ov = min_distance_pair(b206, v206, bt, vt)
        fit_check[f"AMOLED_206_vs_{tgt}"] = {"min_mm": round(d, 2), "overlaps": ov}

    return {
        "any_moving_overlap": any_overlap,
        "summary_min_clearances_mm": {
            "head_vs_base_min_mm": round(worst_head_base, 2),
            "head_vs_neck_min_mm": round(worst_head_neck, 2),
            "pitch_servo_vs_neck_min_mm": round(worst_pservo_neck, 2),
            "turntable_vs_base_min_mm": round(worst_tt_base, 2),
            "harness_vs_base_internals_min_mm": round(worst_cable, 2),
            "harness_min_bend_radius_mm": round(worst_bend_r, 2),
            "harness_passes_R_ge_6mm": worst_bend_r >= 6.0,
        },
        "sweep_matrix_35_poses": sweep_results,
        "harness_by_yaw_pitch": cable_stats,
        "internal_clearance_neutral": internal_audit,
        "alternate_component_fit_check": fit_check,
    }


# ---------------------------------------------------------------------------
# True Mass / CG / Tipping Torque from 3D STL Volumes + Real Part Weights
# ---------------------------------------------------------------------------
def compute_mass_and_tipping(stl_metrics):
    items = []
    for name, info in stl_metrics.items():
        items.append((name, info["mass_g"], info["centroid_mm"]))

    # Approximate centroids for fixed reference parts from object bbox centers
    def obj_center(obj_name):
        o = bpy.data.objects.get(obj_name)
        if not o:
            return [0.0, 0.0, 50.0]
        pts = [o.matrix_world @ Vector(b) for b in o.bound_box]
        c = sum(pts, Vector((0, 0, 0))) / 8.0
        return [round(c.x, 2), round(c.y, 2), round(c.z, 2)]

    for name, g in REF_MASSES_G.items():
        c = obj_center(name) if name in bpy.data.objects else [0.0, 0.0, 75.0 if "Insert" in name else 40.0]
        items.append((name, g, c))

    total_g = sum(g for _, g, _ in items)
    cg_x = sum(g * c[0] for _, g, c in items) / total_g
    cg_y = sum(g * c[1] for _, g, c in items) / total_g
    cg_z = sum(g * c[2] for _, g, c in items) / total_g

    # Continuous compliant VHB silicone anti-slip ring (R_in=37.0 .. R_out=40.8 mm, t=1.2 mm, floor_z=-1.2 mm)
    r_outer_ring = P["silicone_ring_od"] / 2.0
    r_soft_roll = P["silicone_soft_roll_mm"]
    r_contact_cons = r_outer_ring - r_soft_roll  # 40.3 mm conservative inward edge roll-in
    floor_z = -P["silicone_ring_t"]              # -1.2 mm
    top_height = P["head_bot_z"] + P["head_h"] - floor_z
    w_n = total_g / 1000.0 * 9.81

    # Head-only CG & pitch torque across [-10, 0, +7, +17.5, +19.7, +21, +22]
    head_part_keys = {"01_head_front_shell", "02_head_rear_shell", "08_display_retainer_175",
                      "10_tof_poron_gasket", "PART_CoverGlass", "PART_AMOLED_175", "PART_FPC_Envelope",
                      "PART_VL53L5CX_Chip", "PART_VL53L5CX_Board", "PART_BH1750", "PART_TopCopperPad",
                      "PART_Mainboard_S3", "PART_Speaker_20mm", "PART_PitchServo_STS3032", "PART_M2_BrassInserts"}
    head_g = sum(g for n, g, _ in items if n in head_part_keys)
    hcg_y = sum(g * c[1] for n, g, c in items if n in head_part_keys) / head_g
    hcg_z = sum(g * c[2] for n, g, c in items if n in head_part_keys) / head_g

    # Compute worst-case system CG shift under Pitch = -10 deg (forward!) and +22 deg (rearward!)
    worst_cg_r_off = math.hypot(cg_x, cg_y)
    cg_by_pitch = {}
    max_tau_kgcm = 0.0
    tau_by_angle = {}
    for p_deg in (-10.0, 0.0, 7.0, 17.5, 19.7, 21.0, 22.0):
        mp = rot_pitch_mat(p_deg)
        c_rot = mp @ Vector((0.0, hcg_y, hcg_z))
        dy_cm = (c_rot.y - P["pitch_piv_y"]) / 10.0
        tau_kgcm = (head_g / 1000.0) * abs(dy_cm)
        tau_by_angle[f"pitch_{p_deg:+.1f}"] = round(tau_kgcm, 3)
        max_tau_kgcm = max(max_tau_kgcm, tau_kgcm)
        # System CG Y shift when head moves from 0 to p_deg
        sys_y_p = cg_y + (head_g / total_g) * (c_rot.y - hcg_y)
        sys_r_p = math.hypot(cg_x, sys_y_p)
        worst_cg_r_off = max(worst_cg_r_off, sys_r_p)
        cg_by_pitch[f"pitch_{p_deg:+.1f}"] = round(sys_y_p, 2)

    r_nom = r_contact_cons
    r_min = r_contact_cons - worst_cg_r_off
    r_min_0p8 = (r_outer_ring - 0.8) - worst_cg_r_off
    tip_angle_nom = math.degrees(math.atan2(r_nom, cg_z - floor_z))
    tip_angle_worst = math.degrees(math.atan2(r_min, cg_z - floor_z))
    f_tip_90mm_n = w_n * r_min / 90.0
    f_tip_top_n = w_n * r_min / top_height
    f_tip_90_0p8 = w_n * r_min_0p8 / 90.0
    f_tip_top_0p8 = w_n * r_min_0p8 / top_height

    return {
        "total_mass_g": round(total_g, 1),
        "steel_plate_mass_g": round(stl_metrics["07_base_steel_plate"]["mass_g"], 1),
        "silicone_ring_mass_g": round(stl_metrics["09_silicone_foot_ring"]["mass_g"], 1),
        "head_mass_g": round(head_g, 1),
        "head_cg_mm": [0.0, round(hcg_y, 2), round(hcg_z, 2)],
        "system_cg_mm": [round(cg_x, 2), round(cg_y, 2), round(cg_z, 2)],
        "system_cg_y_by_pitch_mm": cg_by_pitch,
        "support_model": "continuous VHB silicone ring R_in=37.0..R_out=40.8 mm, -0.5 mm soft edge roll-in + worst pitch CG shift",
        "floor_z_mm": round(floor_z, 2),
        "tabletop_total_height_mm": round(top_height, 2),
        "ring_outer_radius_mm": round(r_outer_ring, 2),
        "ring_mid_radius_friction_mm": round((P["silicone_ring_id"] / 2.0 + r_outer_ring) / 2.0, 2),
        "support_nominal_inradius_mm": round(r_nom, 2),
        "effective_tip_radius_worst_mm": round(r_min, 2),
        "worst_roll_0p8mm_push_90mm_N": round(f_tip_90_0p8, 2),
        "worst_roll_0p8mm_push_top_N": round(f_tip_top_0p8, 2),
        "passes_1p65N_at_90mm": f_tip_90mm_n >= 1.65,
        "passes_1p30N_at_top": f_tip_top_n >= 1.30,
        "static_tip_angle_nominal_deg": round(tip_angle_nom, 1),
        "static_tip_angle_worst_deg": round(tip_angle_worst, 1),
        "max_lateral_push_at_90mm_N": round(f_tip_90mm_n, 2),
        "max_lateral_push_at_90mm_gf": round(f_tip_90mm_n / 9.81 * 1000.0, 0),
        f"max_lateral_push_at_top_{int(round(top_height))}mm_N": round(f_tip_top_n, 2),
        f"max_lateral_push_at_top_{int(round(top_height))}mm_gf": round(f_tip_top_n / 9.81 * 1000.0, 0),
        "pitch_static_torque_kgcm": tau_by_angle,
        "pitch_max_static_torque_kgcm": round(max_tau_kgcm, 3),
        "sts3032_rated_load_pct_4p8V": round((max_tau_kgcm / 1.15) * 100.0, 1),
        "sts3032_stall_load_pct_4p8V": round((max_tau_kgcm / 3.5) * 100.0, 1),
    }


# ---------------------------------------------------------------------------
# Cycles Engineering Render Studio & 5 High-Res Views
# ---------------------------------------------------------------------------
def setup_cycles(res_x=1280, res_y=800, samples=48):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception:
        pass
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'AgX'
    try:
        scene.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        pass
    scene.view_settings.exposure = 0.25


def setup_studio_lights():
    col_l = get_collection("Studio_Rig")
    # Clean background gradient world
    world = bpy.data.worlds.new("CAD_Studio")
    bpy.context.scene.world = world
    if not world.node_tree:
        world.use_nodes = True
    nt = world.node_tree
    bg = next((n for n in nt.nodes if n.type == 'BACKGROUND'), None)
    if bg is None:
        nt.nodes.clear()
        bg = nt.nodes.new("ShaderNodeBackground")
        wout = nt.nodes.new("ShaderNodeOutputWorld")
        nt.links.new(bg.outputs["Background"], wout.inputs["Surface"])
    bg.inputs["Color"].default_value = (0.14, 0.145, 0.16, 1.0)
    bg.inputs["Strength"].default_value = 0.65

    # Matte studio floor beneath protruding foot pads
    m_floor = make_mat("Mat_StudioFloor", (0.28, 0.27, 0.25), roughness=0.72)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=2400.0)
    floor = create_mesh_obj("STUDIO_Floor", bm, col_l, m_floor)
    floor.location = (0, 0, -P["silicone_ring_t"] - 0.01)

    # Area lights (in mm scale -> powers scale ~1000^2? Wait: Blender lights in mm scene with area size in mm!)
    # Use energy tuned explicitly for 1 BU = 1 mm!
    def add_area(name, loc, target, energy, size, color):
        ld = bpy.data.lights.new(name=name, type='AREA')
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name=name, object_data=ld)
        link_only(lo, col_l)
        lo.location = loc
        direction = Vector(target) - Vector(loc)
        lo.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
        return lo

    # Warm key front-left, cool fill right, crisp rim behind
    add_area("Key", (-210, -240, 260), (0, 0, 58), 1.8e6, 200.0, (1.0, 0.96, 0.90))
    add_area("Fill", (240, -140, 140), (0, 0, 55), 0.7e6, 260.0, (0.82, 0.89, 1.0))
    add_area("Rim", (110, 260, 210), (0, 0, 62), 1.5e6, 180.0, (0.94, 0.97, 1.0))
    # Subtle soft floor halo bounce under acrylic ring
    pd = bpy.data.lights.new("HaloBounce", type='POINT')
    pd.energy = 8500.0
    pd.shadow_soft_size = 36.0
    pd.color = (1.0, 0.68, 0.28)
    po = bpy.data.objects.new("HaloBounce", pd)
    link_only(po, col_l)
    po.location = (0, 0, 5.5)


def make_camera(name, loc, target, lens=55.0, ortho_scale=None):
    col_l = get_collection("Studio_Rig")
    cd = bpy.data.cameras.new(name)
    if ortho_scale is not None:
        cd.type = 'ORTHO'
        cd.ortho_scale = ortho_scale
    else:
        cd.type = 'PERSP'
        cd.lens = lens
    cd.clip_start = 1.0
    cd.clip_end = 5000.0
    co = bpy.data.objects.new(name, cd)
    link_only(co, col_l)
    co.location = loc
    co.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.camera = co
    return co


def render_to(filename):
    bpy.context.scene.render.filepath = str(RENDER_DIR / filename)
    bpy.ops.render.render(write_still=True)


def set_cutaway_half_x(enabled=True, cut_x=0.0):
    """Add/remove clean half-cutaway boolean on outer shells for cutaway/bottom views."""
    targets = [
        "01_head_front_shell", "02_head_rear_shell", "08_display_retainer_175",
        "05_base_shell", "06_acrylic_halo_ring", "04_yaw_turntable",
        "PART_CoverGlass", "PART_AMOLED_175", "PART_RingPCB",
    ]
    col_tmp = get_collection("Cutaway_Temp")
    if enabled:
        cutter = build_box("_CUT_HALF_X", 120.0, 200.0, 200.0, col_tmp, center=(cut_x + 60.0, 0.0, 60.0))
        cutter.hide_render = True
        cutter.display_type = 'WIRE'
        for n in targets:
            o = bpy.data.objects.get(n)
            if o:
                mod = o.modifiers.new("VIEW_CUT", 'BOOLEAN')
                mod.operation = 'DIFFERENCE'
                mod.solver = 'EXACT'
                mod.object = cutter
    else:
        for n in targets:
            o = bpy.data.objects.get(n)
            if o and "VIEW_CUT" in o.modifiers:
                o.modifiers.remove(o.modifiers["VIEW_CUT"])
        for o in list(col_tmp.objects):
            bpy.data.objects.remove(o, do_unlink=True)


def render_all_views(groups):
    setup_studio_lights()
    setup_cycles(1280, 800, samples=44)

    # 1. Hero proportion (72x72x58 + 12mm neck + Φ80x34)
    bpy.data.objects["STUDIO_Floor"].hide_render = False
    make_camera("Cam_Hero", (-185, -285, 118), (0, 2, 56), lens=46.0)
    render_to("04_hero_proportion.jpg")

    # 2. Cutaway Side (right side +X half sliced cleanly to reveal FULL stack from steel plate to copper pad!)
    set_cutaway_half_x(True, cut_x=0.5)
    # Hide floating brass inserts & front eye glow on sliced view
    for n in ("PART_M2_Insert_0", "PART_M2_Insert_1", "PART_M2_Insert_2", "PART_M2_Insert_3", "PART_Eye_-1", "PART_Eye_1"):
        if n in bpy.data.objects:
            bpy.data.objects[n].hide_render = True
    make_camera("Cam_Cutaway", (320, -45, 62), (0, 4, 58), ortho_scale=178.0)
    bpy.data.objects["Fill"].location = (240, -40, 105)
    bpy.data.objects["Fill"].data.energy = 1.9e6
    render_to("01_cutaway_side.jpg")
    for n in ("PART_M2_Insert_0", "PART_M2_Insert_1", "PART_M2_Insert_2", "PART_M2_Insert_3", "PART_Eye_-1", "PART_Eye_1"):
        if n in bpy.data.objects:
            bpy.data.objects[n].hide_render = False
    set_cutaway_half_x(False)

    # 3. Pitch Envelope (-10° / 0° / +22° side-by-side WITH harness drawn on ALL 3 poses!)
    bpy.data.objects["Fill"].data.energy = 0.8e6
    for n in ("PART_USBC_Plug_Ref", "VIS_USBC_Cable", "PART_Eye_-1", "PART_Eye_1"):
        if n in bpy.data.objects:
            bpy.data.objects[n].hide_render = True
    col_env = get_collection("Env_Temp")
    m_ghost_dn = make_mat("Mat_Ghost_Down", (0.20, 0.55, 0.92), roughness=0.4)
    m_ghost_up = make_mat("Mat_Ghost_Up", (0.95, 0.45, 0.16), roughness=0.4)
    m_env_cb = make_mat("Mat_Env_Cable", (0.05, 0.05, 0.055), roughness=0.6)
    offsets = [(-112.0, -10.0, m_ghost_dn), (0.0, 0.0, None), (+112.0, +22.0, m_ghost_up)]
    clones_to_clean = []
    for y_off, p_deg, gmat in offsets:
        shift = Matrix.Translation((0, y_off, 0))
        mp = shift @ rot_pitch_mat(p_deg)
        for src_name in ("05_base_shell", "06_acrylic_halo_ring", "07_base_steel_plate", "09_silicone_foot_ring", "04_yaw_turntable", "03_neck_u_bracket"):
            if y_off == 0.0:
                continue
            src = bpy.data.objects[src_name]
            c = src.copy()
            c.data = src.data.copy()
            link_only(c, col_env)
            c.matrix_world = shift @ src.matrix_world
            clones_to_clean.append(c)
        for src_name in ("01_head_front_shell", "02_head_rear_shell", "PART_CoverGlass", "PART_AMOLED_175"):
            if y_off == 0.0:
                continue
            src = bpy.data.objects[src_name]
            c = src.copy()
            c.data = src.data.copy()
            link_only(c, col_env)
            c.matrix_world = mp @ src.matrix_world
            if gmat and src_name in ("01_head_front_shell", "02_head_rear_shell"):
                assign_mat(c, gmat)
            clones_to_clean.append(c)
        # Draw dynamic 6-core harness on side poses (-10° and +22°; neutral 0° already has PART_Harness_6Core!)
        if y_off != 0.0:
            cpts, *_ = build_harness_points(0.0, p_deg)
            vis_pts = [p + Vector((0, y_off, 0)) for p in cpts if p.z >= P["base_top_z"]]
            cb_obj = build_tube_along_points(f"ENV_CB_{p_deg:+.0f}", vis_pts, P["cable_d"] / 2.0, col_env, segs=12, mat=m_env_cb)
            clones_to_clean.append(cb_obj)
    make_camera("Cam_Env", (445, 0, 58), (0, 0, 58), ortho_scale=358.0)
    render_to("02_pitch_envelope.jpg")
    for c in clones_to_clean:
        md = c.data
        bpy.data.objects.remove(c, do_unlink=True)
        if md and md.users == 0:
            bpy.data.meshes.remove(md)
    for n in ("PART_USBC_Plug_Ref", "VIS_USBC_Cable", "PART_Eye_-1", "PART_Eye_1"):
        if n in bpy.data.objects:
            bpy.data.objects[n].hide_render = False

    # 4. Exploded DFA View (spread cleanly along Z & Y so every printable + EE part reads clearly!)
    saved_locs = {}
    explode_map = {
        "PART_CoverGlass": (0, -64, 6),
        "08_display_retainer_175": (0, -36, 6),
        "PART_AMOLED_175": (0, -50, 6),
        "PART_Eye_-1": (0, -64, 6),
        "PART_Eye_1": (0, -64, 6),
        "PART_VL53L5CX_Chip": (0, -34, 12),
        "PART_VL53L5CX_Board": (0, -26, 12),
        "PART_VL53L5CX_SH10": (0, -20, 12),
        "10_tof_poron_gasket": (0, -40, 12),
        "PART_BH1750": (0, -34, 12),
        "PART_FPC_Envelope": (0, -24, 6),
        "01_head_front_shell": (0, -8, 12),
        "PART_M2_Insert_0": (0, 12, 12),
        "PART_M2_Insert_1": (0, 12, 12),
        "PART_M2_Insert_2": (0, 12, 12),
        "PART_M2_Insert_3": (0, 12, 12),
        "PART_TopCopperPad": (0, -6, 32),
        "PART_Mainboard_S3": (0, 10, 12),
        "PART_ESP32S3_Can": (0, 10, 12),
        "VIS_Mainboard_Components": (0, 10, 12),
        "PART_Speaker_20mm": (0, 28, 12),
        "VIS_Speaker_Cone": (0, 28, 12),
        "02_head_rear_shell": (0, 48, 12),
        "PART_PitchServo_STS3032": (0, 0, -2),
        "PART_PitchHorn": (8, 0, -2),
        "03_neck_u_bracket": (0, 0, -10),
        "04_yaw_turntable": (0, 0, -18),
        "PART_Bearing_6706": (0, 0, -23),
        "05_base_shell": (0, 0, -28),
        "PART_YawServo_STS3032": (0, 0, -32),
        "PART_YawHorn": (0, 0, -25),
        "PART_RingPCB": (0, 0, -44),
        "VIS_Ring_16_LEDs": (0, 0, -44),
        "PART_USBC_Receptacle": (0, 0, -44),
        "PART_USBC_Plug_Ref": (0, 20, -44),
        "VIS_USBC_Cable": (0, 20, -44),
        "06_acrylic_halo_ring": (0, 0, -56),
        "07_base_steel_plate": (0, 0, -70),
        "09_silicone_foot_ring": (0, 0, -82),
        "PART_Harness_6Core": (0, 0, -28),
    }
    for n, off in explode_map.items():
        o = bpy.data.objects.get(n)
        if o:
            saved_locs[n] = o.location.copy()
            o.location = o.location + Vector(off)
    bpy.data.objects["STUDIO_Floor"].hide_render = True
    bpy.data.objects["HaloBounce"].hide_render = True
    make_camera("Cam_Exploded", (-280, -335, 165), (0, 4, 28), lens=38.0)
    render_to("03_exploded_dfa.jpg")
    for n, loc in saved_locs.items():
        bpy.data.objects[n].location = loc
    bpy.data.objects["STUDIO_Floor"].hide_render = False
    bpy.data.objects["HaloBounce"].hide_render = False

    # 5. Base Eccentric Slot & ±60° Harness Top-Down Cutaway View!
    hide_names = [o.name for o in groups["head_group"]] + [
        "03_neck_u_bracket", "04_yaw_turntable", "PART_Eye_-1", "PART_Eye_1",
        "VIS_Mainboard_Components", "VIS_Speaker_Cone",
        "PART_M2_Insert_0", "PART_M2_Insert_1", "PART_M2_Insert_2", "PART_M2_Insert_3",
    ]
    saved_h = {}
    for n in hide_names:
        o = bpy.data.objects.get(n)
        if o:
            saved_h[n] = o.hide_render
            o.hide_render = True
    col_cb = get_collection("Cable_Overlay")
    m_c_neg = make_mat("Mat_Cb_Neg60", (0.15, 0.55, 0.95), roughness=0.35, emission=(0.15, 0.55, 0.95), emission_strength=0.6)
    m_c_pos = make_mat("Mat_Cb_Pos60", (0.98, 0.45, 0.12), roughness=0.35, emission=(0.98, 0.45, 0.12), emission_strength=0.6)
    m_c_zer = make_mat("Mat_Cb_Zero", (0.20, 0.90, 0.45), roughness=0.35, emission=(0.20, 0.90, 0.45), emission_strength=0.6)
    for ydeg, cm in [(-60.0, m_c_neg), (0.0, m_c_zer), (+60.0, m_c_pos)]:
        pts, *_ = build_harness_points(ydeg, 0.0)
        chase_only = [p for p in pts if p.z <= 34.0]
        build_tube_along_points(f"OV_Cable_{ydeg:+.0f}", chase_only, P["cable_d"] / 2.0, col_cb, segs=12, mat=cm)
    bpy.data.objects["PART_Harness_6Core"].hide_render = True

    base_obj = bpy.data.objects["05_base_shell"]
    orig_base_mat = base_obj.data.materials[0]
    m_base_xray = make_mat("Mat_Base_Semi", (0.25, 0.27, 0.30), roughness=0.35, alpha=0.55)
    assign_mat(base_obj, m_base_xray)
    make_camera("Cam_BaseSlot", (0.0, -40.0, 185.0), (0.0, 0.0, 18.0), lens=44.0)
    render_to("05_base_bottom_slot.jpg")

    # Restore clean state before saving .blend
    assign_mat(base_obj, orig_base_mat)
    bpy.data.objects["PART_Harness_6Core"].hide_render = False
    for o in list(col_cb.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for n, h in saved_h.items():
        bpy.data.objects[n].hide_render = h


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    t0 = time.time()
    print("[mech_cad] Building Telepathy-Cube Route A assembly...")
    groups = build_all()

    print("[mech_cad] Exporting & auditing STLs...")
    stl_metrics = export_and_audit_stls()
    all_wt = all(v["watertight"] for v in stl_metrics.values())
    print(f"[mech_cad] Exported {len(stl_metrics)} STLs | ALL_WATERTIGHT={all_wt}")
    for k, v in stl_metrics.items():
        print(f"  {k:26s} wt={str(v['watertight']):5s} nm={v['non_manifold_edges']} bd={v['boundary_edges']} "
              f"vol={v['volume_cm3']:6.2f}cm3 m={v['mass_g']:6.1f}g wall(p5/med)={v['wall_p5_mm']}/{v['wall_median_mm']}mm")

    print("[mech_cad] Running real 3D BVHTree sweep (5 Yaw x 5 Pitch = 25 poses + cable + internal)...")
    bvh_metrics = run_bvh_sweep(groups)
    print(f"[mech_cad] BVH sweep done | any_moving_overlap={bvh_metrics['any_moving_overlap']} | "
          f"min={bvh_metrics['summary_min_clearances_mm']}")

    print("[mech_cad] Computing real mass / CG / tipping torque / Pitch static torque...")
    mass_metrics = compute_mass_and_tipping(stl_metrics)
    print(f"[mech_cad] Total mass={mass_metrics['total_mass_g']}g, CG_Z={mass_metrics['system_cg_mm'][2]}mm, "
          f"tip_angle_worst={mass_metrics['static_tip_angle_worst_deg']}deg, "
          f"F_tip@90mm={mass_metrics['max_lateral_push_at_90mm_N']}N ({mass_metrics['max_lateral_push_at_90mm_gf']}gf)")

    # Restore neutral view camera & save .blend
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))

    if os.environ.get("SKIP_RENDER", "0") != "1":
        print("[mech_cad] Rendering 5 Cycles HD engineering shots...")
        render_all_views(groups)
        make_camera("Cam_Hero", (-165, -245, 118), (0, 2, 54), lens=52.0)
        bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))

    metrics = {
        "project": "Telepathy-Cube Route A (EVT Order-Ready)",
        "units": "mm (1 BU = 1 mm, Z-up, -Y front, +Y rear)",
        "parameters": P,
        "reference_masses_g": REF_MASSES_G,
        "stl_audit": stl_metrics,
        "all_stls_watertight": all_wt,
        "bvh_interference_audit": bvh_metrics,
        "mass_cg_tipping": mass_metrics,
        "elapsed_s": round(time.time() - t0, 1),
        "open_vendor_confirmations": [
            "1.75\" AMOLED bare panel exact DXF / FPC exit / mounting carrier thickness (modeled conservatively as Φ48.96 x 2.8 mm)",
            "Feetech STS3032 official STEP: exact case height vs spline tip height split (modeled conservatively as 25.5 body + 3.0 spline = 28.5 mm), shaft offset (modeled 6.0 mm from end), ear hole pitch",
            "VL53L5CX narrow daughterboard (14.0x6.2x1.0 mm) + dual-chamber Poron gasket (compressed 0.3 mm to 1.90 mm) prototype sample confirmation",
            "2.06\" rectangular AMOLED (34.79x43.14x2.25 mm) fits inside front cavity behind 52x54.4 aperture with custom retainer 08_display_retainer_206 (Waveshare devboard 42x50.8 mm MUST NOT be installed directly)",
            "6706 thin-section bearing (OD37/ID30/H4) transition fit in R=18.56 mm (Φ37.12) bore after FDM/MJF shrinkage requires EVT coupon test",
            "Continuous VHB silicone anti-slip ring (R_in=37.0..R_out=40.8 mm, t=1.2 mm) Shore hardness & actual roll-in measured on desk push test",
            "Thin-wall silicone harness (2x26AWG+4x30AWG, OD<=3.6 mm) 10,000-cycle fatigue test across R>=6 mm flared grommet",
        ],
    }
    METRICS_PATH.write_text(json.dumps(metrics, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[mech_cad] DONE in {metrics['elapsed_s']}s -> {METRICS_PATH}")


if __name__ == "__main__":
    main()
