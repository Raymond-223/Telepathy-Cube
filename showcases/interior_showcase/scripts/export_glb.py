#!/usr/bin/env python3
"""Export Telepathy-Cube CAD assembly to 1:1 metric PBR GLB for interior_showcase.
Origin = bottom center of 09_silicone_foot_ring at (0,0,0).
Blender Z-up -> glTF Y-up (+Z forward in Three.js after checking front side).
"""
import os
import json
import bpy
from mathutils import Vector

from pathlib import Path

SHOWCASE_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = SHOWCASE_DIR.parents[1]
SRC_BLEND = str(REPO_ROOT / "evt" / "cad" / "evt_assembly.blend")
OUT_GLB = str(SHOWCASE_DIR / "assets" / "telepathy_cube.glb")
META_JSON = str(SHOWCASE_DIR / "assets" / "cube_meta.json")

bpy.ops.wm.open_mainfile(filepath=SRC_BLEND)

# Inspect front side from CoverGlass Y coordinate
cg = bpy.data.objects.get("PART_CoverGlass")
cg_bbox = [cg.matrix_world @ Vector(c) for c in cg.bound_box]
cg_y = sum(v.y for v in cg_bbox) / 8.0
print(f"PART_CoverGlass center Y (Blender Z-up) = {cg_y:.3f} mm")

# Compute exact bottom Z of silicone foot ring
foot = bpy.data.objects.get("09_silicone_foot_ring")
foot_bbox = [foot.matrix_world @ Vector(c) for c in foot.bound_box]
floor_z_mm = min(v.z for v in foot_bbox)
print(f"09_silicone_foot_ring floor_z = {floor_z_mm:.4f} mm")

# Remove non-product helper / ref / studio objects
drop_names = {
    "STUDIO_Floor", "REF_AMOLED_206_Bare", "PART_USBC_Plug_Ref",
    "PART_Eye_-1", "PART_Eye_1", "VIS_USBC_Cable",
}
for obj in list(bpy.data.objects):
    if obj.type in ("CAMERA", "LIGHT") or obj.name in drop_names:
        bpy.data.objects.remove(obj, do_unlink=True)

# Material builder helper (Blender 5.0.1 safe Principled BSDF)
def make_pbr_mat(name, base_rgba, metallic=0.0, roughness=0.45,
                 transmission=0.0, ior=1.5, coat=0.0, coat_rough=0.05,
                 emission_rgba=None, emission_strength=0.0, alpha=1.0,
                 bump_scale=0.0, bump_strength=0.0):
    if name in bpy.data.materials:
        mat = bpy.data.materials[name]
    else:
        mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (400, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (100, 0)
    bsdf.inputs["Base Color"].default_value = base_rgba
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = ior
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = coat_rough
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if emission_rgba is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emission_rgba
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if bump_strength > 0.0 and bump_scale > 0.0:
        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = bump_scale
        noise.inputs["Detail"].default_value = 6.0
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.001
        nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat

# Rich, realistic Braun/Apple product PBR materials
m_shell = make_pbr_mat("PBR_ShellCharcoal", (0.045, 0.048, 0.055, 1.0), metallic=0.05, roughness=0.52, coat=0.12, coat_rough=0.35)
m_shell_inner = make_pbr_mat("PBR_ShellInner", (0.032, 0.034, 0.038, 1.0), metallic=0.0, roughness=0.62)
m_neck = make_pbr_mat("PBR_NeckAnodized", (0.075, 0.080, 0.088, 1.0), metallic=0.72, roughness=0.34)
m_steel = make_pbr_mat("PBR_SteelBrushed", (0.76, 0.77, 0.79, 1.0), metallic=0.96, roughness=0.26)
m_bearing = make_pbr_mat("PBR_BearingChrome", (0.86, 0.87, 0.89, 1.0), metallic=1.0, roughness=0.14)
m_glass = make_pbr_mat("PBR_CoverGlass", (0.008, 0.009, 0.012, 1.0), metallic=0.05, roughness=0.04, coat=1.0, coat_rough=0.02, alpha=0.88)
m_glass.blend_method = "BLEND" if hasattr(m_glass, "blend_method") else "HASHED"
m_halo = make_pbr_mat("PBR_HaloAcrylic", (0.98, 0.90, 0.76, 1.0), metallic=0.0, roughness=0.28, emission_rgba=(1.0, 0.78, 0.48, 1.0), emission_strength=2.2)
m_silicone = make_pbr_mat("PBR_SiliconeFoot", (0.025, 0.026, 0.028, 1.0), metallic=0.0, roughness=0.82)
m_poron = make_pbr_mat("PBR_PoronFoam", (0.020, 0.020, 0.022, 1.0), metallic=0.0, roughness=0.95)
m_pcb = make_pbr_mat("PBR_PCBGreen", (0.028, 0.24, 0.11, 1.0), metallic=0.12, roughness=0.38, coat=0.45, coat_rough=0.22)
m_fpc = make_pbr_mat("PBR_FPCOrange", (0.82, 0.36, 0.05, 1.0), metallic=0.25, roughness=0.32)
m_copper = make_pbr_mat("PBR_CopperBrass", (0.78, 0.48, 0.20, 1.0), metallic=0.95, roughness=0.24)
m_servo = make_pbr_mat("PBR_ServoBody", (0.08, 0.085, 0.095, 1.0), metallic=0.35, roughness=0.38)
m_horn = make_pbr_mat("PBR_HornWhite", (0.82, 0.83, 0.85, 1.0), metallic=0.15, roughness=0.36)
m_can = make_pbr_mat("PBR_RFShield", (0.72, 0.73, 0.75, 1.0), metallic=0.92, roughness=0.28)
m_dark_chip = make_pbr_mat("PBR_ICPackage", (0.04, 0.042, 0.046, 1.0), metallic=0.10, roughness=0.45)
m_harness = make_pbr_mat("PBR_SiliconeCable", (0.035, 0.038, 0.042, 1.0), metallic=0.0, roughness=0.68)
m_led = make_pbr_mat("PBR_WarmLED", (1.0, 0.86, 0.62, 1.0), metallic=0.0, roughness=0.2, emission_rgba=(1.0, 0.82, 0.52, 1.0), emission_strength=3.0)
m_amoled_back = make_pbr_mat("PBR_AMOLEDBody", (0.015, 0.015, 0.018, 1.0), metallic=0.30, roughness=0.28)
m_white_conn = make_pbr_mat("PBR_JSTWhite", (0.86, 0.84, 0.79, 1.0), metallic=0.0, roughness=0.48)

mat_map = {
    "01_head_front_shell": m_shell,
    "02_head_rear_shell": m_shell,
    "03_neck_u_bracket": m_neck,
    "04_yaw_turntable": m_neck,
    "05_base_shell": m_shell,
    "06_acrylic_halo_ring": m_halo,
    "07_base_steel_plate": m_steel,
    "08_display_retainer_175": m_shell_inner,
    "09_silicone_foot_ring": m_silicone,
    "10_tof_poron_gasket": m_poron,
    "PART_AMOLED_175": m_amoled_back,
    "PART_BH1750": m_dark_chip,
    "PART_Bearing_6706": m_bearing,
    "PART_CoverGlass": m_glass,
    "PART_ESP32S3_Can": m_can,
    "PART_FPC_Envelope": m_fpc,
    "PART_Harness_6Core": m_harness,
    "PART_Mainboard_RearEnv": m_dark_chip,
    "PART_Mainboard_S3": m_pcb,
    "PART_PitchHorn": m_horn,
    "PART_PitchServo_STS3032": m_servo,
    "PART_RingPCB": m_pcb,
    "PART_Speaker_20mm": m_dark_chip,
    "PART_TopCopperPad": m_copper,
    "PART_USBC_Receptacle": m_can,
    "PART_VL53L5CX_Board": m_pcb,
    "PART_VL53L5CX_Chip": m_dark_chip,
    "PART_VL53L5CX_SH10": m_white_conn,
    "PART_YawHorn": m_horn,
    "PART_YawServo_STS3032": m_servo,
    "VIS_Mainboard_Components": m_dark_chip,
    "VIS_Ring_16_LEDs": m_led,
    "VIS_Speaker_Cone": m_shell_inner,
}

for obj in bpy.data.objects:
    if obj.type != "MESH":
        continue
    if obj.name.startswith("PART_M2_Insert_"):
        mat = m_copper
    else:
        mat = mat_map.get(obj.name, m_shell_inner)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    # Apply smooth shading on curved shells / bearings / steel / silicone
    if obj.name in ("01_head_front_shell", "02_head_rear_shell", "04_yaw_turntable",
                    "05_base_shell", "06_acrylic_halo_ring", "07_base_steel_plate",
                    "09_silicone_foot_ring", "PART_Bearing_6706", "PART_Harness_6Core"):
        for poly in obj.data.polygons:
            poly.use_smooth = True

# Record exact glass center & screen plane before transform
glass_obj = bpy.data.objects["PART_CoverGlass"]
gb = [glass_obj.matrix_world @ Vector(c) for c in glass_obj.bound_box]
g_min_x, g_max_x = min(v.x for v in gb), max(v.x for v in gb)
g_min_y, g_max_y = min(v.y for v in gb), max(v.y for v in gb)
g_min_z, g_max_z = min(v.z for v in gb), max(v.z for v in gb)
print(f"CoverGlass BBox X[{g_min_x:.2f},{g_max_x:.2f}] Y[{g_min_y:.2f},{g_max_y:.2f}] Z[{g_min_z:.2f},{g_max_z:.2f}]")

# Also record AMOLED center (screen face sits right behind CoverGlass at front side!)
amoled_obj = bpy.data.objects["PART_AMOLED_175"]
ab = [amoled_obj.matrix_world @ Vector(c) for c in amoled_obj.bound_box]
a_min_z, a_max_z = min(v.z for v in ab), max(v.z for v in ab)
a_ctr_z = (a_min_z + a_max_z) / 2.0
print(f"AMOLED center Z={a_ctr_z:.2f} mm, glass outer Y={g_min_y if cg_y < 0 else g_max_y:.2f} mm")

# Add a dedicated live-screen quad (`PART_ScreenCanvas`) right on the AMOLED front face (0.08mm behind glass inner face!)
# Facing outward along the same direction as the CoverGlass front (-Y if cg_y < 0 else +Y)
front_sign = -1.0 if cg_y < 0 else 1.0
screen_y_mm = (g_max_y + 0.05) if front_sign < 0 else (g_min_y - 0.05)
# Rounded square 46x46mm active mask canvas (AMOLED 43.76mm active circle masked cleanly in CanvasTexture!)
half_s = 23.0
verts_sc = [
    (-half_s, screen_y_mm, a_ctr_z - half_s),
    ( half_s, screen_y_mm, a_ctr_z - half_s),
    ( half_s, screen_y_mm, a_ctr_z + half_s),
    (-half_s, screen_y_mm, a_ctr_z + half_s),
]
# Ensure winding faces outward (front_sign Y)
if front_sign < 0:
    faces_sc = [(0, 1, 2, 3)]  # normal = (1,0,0)x(0,0,1) = (0,-1,0)
    uvs_sc = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
else:
    faces_sc = [(1, 0, 3, 2)]  # normal = (0,+1,0)
    uvs_sc = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]

sc_mesh = bpy.data.meshes.new("PART_ScreenCanvas_Mesh")
sc_mesh.from_pydata(verts_sc, [], faces_sc)
uv_layer = sc_mesh.uv_layers.new(name="UVMap")
for li, uv in enumerate(uvs_sc):
    uv_layer.data[li].uv = uv
sc_mesh.update()
sc_obj = bpy.data.objects.new("PART_ScreenCanvas", sc_mesh)
bpy.context.collection.objects.link(sc_obj)
sc_mat = make_pbr_mat("PBR_ScreenCanvas", (0.0, 0.0, 0.0, 1.0), roughness=0.08,
                      emission_rgba=(0.9, 0.96, 1.0, 1.0), emission_strength=1.0)
sc_obj.data.materials.append(sc_mat)

# Shift every mesh up so floor_z_mm == 0.000, scale mm -> m (0.001), rotate 180 deg around Z if front is +Y
# In glTF Y-up export: Blender (x, y, z) -> Three.js (x, z, -y).
# So Blender -Y becomes Three.js +Z (forward)!
need_flip_z180 = (front_sign > 0)
print(f"front_sign={front_sign} => need_flip_z180={need_flip_z180}")

import math
from mathutils import Matrix
T_shift = Matrix.Translation((0.0, 0.0, -floor_z_mm))
T_scale = Matrix.Scale(0.001, 4)
T_flip = Matrix.Rotation(math.pi, 4, 'Z') if need_flip_z180 else Matrix.Identity(4)
XFORM = T_scale @ T_flip @ T_shift

for obj in bpy.data.objects:
    if obj.type != "MESH":
        continue
    # Bake world transform and apply conversion into mesh data so every object sits clean at origin (0,0,0) in GLB
    mw = XFORM @ obj.matrix_world
    obj.data.transform(mw)
    obj.matrix_world = Matrix.Identity(4)
    obj.data.update()

# Record metadata in Three.js Y-up metric coordinates: (x_bl, y_bl, z_bl) -> (x_bl, z_bl, -y_bl)
def to_three(x_mm, y_mm, z_mm):
    v = XFORM @ Vector((x_mm, y_mm, z_mm))
    return [round(float(v.x), 5), round(float(v.z), 5), round(float(-v.y), 5)]

# Pitch pivot from CAD JSON: (0, +8.0 mm, 46.8 mm) in Blender Z-up
pitch_pivot_mm = (0.0, 8.0, 46.8)
if need_flip_z180:
    pitch_pivot_mm = (0.0, -8.0, 46.8)

meta = {
    "sourceBlend": SRC_BLEND,
    "frontDirectionThree": [0, 0, 1],
    "totalHeightM": round((118.8 - floor_z_mm) * 0.001, 4),
    "baseOuterRadiusM": 0.041,
    "pitchPivotM": to_three(*pitch_pivot_mm),
    "yawLimitsDeg": [-60.0, 60.0],
    "pitchLimitsDeg": [-10.0, 22.0],
    "parts": sorted(obj.name for obj in bpy.data.objects if obj.type == "MESH"),
}
with open(META_JSON, "w", encoding="utf-8") as f:
    json.dump(meta, f, indent=2, ensure_ascii=False)

# Export GLB (Y-up, apply modifiers, materials)
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT_GLB,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_materials="EXPORT",
    export_texcoords=True,
    export_normals=True,
)
print(f"Exported {OUT_GLB}: {os.path.getsize(OUT_GLB)} bytes, {len(meta['parts'])} parts")
