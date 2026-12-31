#!/usr/bin/env python3
"""Upgrade real_room.blend to photographic Blender 5.0.1 Cycles renders:
- Real 2K outdoor HDRI outside window (kills flat white sky panel!)
- Turns mint alarm clock face toward camera
- Adds braided USB-C cable snaking naturally off the desk edge
- Adds handcrafted ceramic coffee mug with handle + dark coffee liquid
- Breaks up flat wool rug with multi-scale procedural weave noise & bump
- Enables real DSLR camera Depth of Field (f/2.0 bokeh) + subtle AgX Punchy film look
"""
from __future__ import annotations

import math
import os
from pathlib import Path

import bpy
from mathutils import Euler, Vector

SHOWCASE_DIR = Path(__file__).resolve().parents[1]
BLEND_IN = Path(os.environ.get("REAL_ROOM_BLEND", str(SHOWCASE_DIR / "assets" / "real_room.blend")))
ASSETS = SHOWCASE_DIR / "assets"
OUT = SHOWCASE_DIR / "cycles"
OUT.mkdir(parents=True, exist_ok=True)


def find_bsdf(mat):
    if not mat or not mat.node_tree:
        return None
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            return n
    return None


def make_bsdf_mat(name, color=(0.5, 0.5, 0.5), rough=0.5, metal=0.0, coat=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat, nt, bsdf


def set_world_hdri(hdr_path: Path, strength=1.15, rot_z_deg=0.0):
    world = bpy.context.scene.world
    if not world:
        world = bpy.data.worlds.new("PhotoWorld")
        bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = strength
    if hdr_path.exists():
        env = nt.nodes.new("ShaderNodeTexEnvironment")
        env.image = bpy.data.images.load(str(hdr_path))
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(rot_z_deg))
        nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
        nt.links.new(mp.outputs["Vector"], env.inputs["Vector"])
        nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return bg


def add_braided_desk_cable(cube_loc, desk_h=0.750):
    # Starts right behind stationary bottom base disc and snakes naturally down rear desk edge
    ang = math.radians(-28.0)
    # Local -Y rotated by yaw
    back_dx = math.sin(ang) * 0.042
    back_dy = -math.cos(ang) * 0.042
    pts = [
        (cube_loc[0] - back_dx * 0.9, cube_loc[1] + abs(back_dy) * 0.9, desk_h + 0.009),
        (cube_loc[0] - 0.02, cube_loc[1] + 0.08, desk_h + 0.003),
        (cube_loc[0] - 0.06, cube_loc[1] + 0.24, desk_h + 0.003),
        (cube_loc[0] - 0.04, cube_loc[1] + 0.44, desk_h + 0.003),
        (cube_loc[0] - 0.02, 1.235, desk_h - 0.006),
        (cube_loc[0] - 0.01, 1.265, desk_h - 0.08),
        (cube_loc[0] - 0.01, 1.275, desk_h - 0.28),
    ]
    curve = bpy.data.curves.new("REAL_UsbCableCurve", type="CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = 0.0026
    curve.bevel_resolution = 6
    spl = curve.splines.new("NURBS")
    spl.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        spl.points[i].co = (p[0], p[1], p[2], 1.0)
    spl.use_endpoint_u = True
    obj = bpy.data.objects.new("REAL_UsbCable", curve)
    bpy.context.scene.collection.objects.link(obj)
    mat, _, _ = make_bsdf_mat("Mat_RealBraidedCord", color=(0.032, 0.033, 0.038), rough=0.86)
    obj.data.materials.append(mat)
    return obj


def add_ceramic_coffee_mug(x, y, z):
    # Clean hollow lathe mug + coffee liquid surface + torus ear handle
    mat_mug, nt, bsdf = make_bsdf_mat("Mat_StonewareMug", color=(0.78, 0.75, 0.69), rough=0.34, coat=0.45)
    # Subtle speckled stoneware noise
    tc = nt.nodes.new("ShaderNodeTexCoord")
    ns = nt.nodes.new("ShaderNodeTexNoise")
    ns.inputs["Scale"].default_value = 95.0
    ns.inputs["Detail"].default_value = 8.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.35
    ramp.color_ramp.elements[0].color = (0.68, 0.64, 0.58, 1.0)
    ramp.color_ramp.elements[1].position = 0.68
    ramp.color_ramp.elements[1].color = (0.83, 0.80, 0.75, 1.0)
    nt.links.new(tc.outputs["Object"], ns.inputs["Vector"])
    nt.links.new(ns.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.041, depth=0.092, location=(x, y, z + 0.046))
    mug = bpy.context.active_object
    mug.name = "REAL_CoffeeMug"
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    # Hollow out top via Solidify-free clean inset/extrude? Use boolean cylinder!
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.0365, depth=0.088, location=(x, y, z + 0.056))
    cutter = bpy.context.active_object
    mod = mug.modifiers.new("Hollow", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.object = cutter
    bpy.context.view_layer.objects.active = mug
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(cutter, do_unlink=True)
    bev = mug.modifiers.new("Bevel", "BEVEL")
    bev.width = 0.0022
    bev.segments = 3
    bpy.ops.object.modifier_apply(modifier=bev.name)
    for p in mug.data.polygons:
        p.use_smooth = True
    mug.data.materials.append(mat_mug)

    # Ear handle
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.025, minor_radius=0.0052, major_segments=32, minor_segments=14,
        location=(x + 0.042, y, z + 0.048), rotation=(math.pi / 2, 0.0, 0.0)
    )
    hdl = bpy.context.active_object
    hdl.name = "REAL_CoffeeMugHandle"
    for p in hdl.data.polygons:
        p.use_smooth = True
    hdl.data.materials.append(mat_mug)

    # Dark espresso/latte liquid surface
    bpy.ops.mesh.primitive_cylinder_add(vertices=36, radius=0.0362, depth=0.004, location=(x, y, z + 0.072))
    liq = bpy.context.active_object
    liq.name = "REAL_CoffeeLiquid"
    mat_liq, _, _ = make_bsdf_mat("Mat_CoffeeLiquid", color=(0.045, 0.024, 0.012), rough=0.04, coat=1.0)
    liq.data.materials.append(mat_liq)


def enrich_rug_material():
    mat = bpy.data.materials.get("Mat_WoolRug")
    if not mat or not mat.node_tree:
        return
    nt = mat.node_tree
    bsdf = find_bsdf(mat)
    if not bsdf:
        return
    tc = nt.nodes.new("ShaderNodeTexCoord")
    ns1 = nt.nodes.new("ShaderNodeTexNoise")
    ns1.inputs["Scale"].default_value = 32.0
    ns1.inputs["Detail"].default_value = 10.0
    ns1.inputs["Roughness"].default_value = 0.72
    ns2 = nt.nodes.new("ShaderNodeTexNoise")
    ns2.inputs["Scale"].default_value = 240.0
    ns2.inputs["Detail"].default_value = 8.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = (0.19, 0.17, 0.15, 1.0)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (0.34, 0.30, 0.26, 1.0)
    nt.links.new(tc.outputs["Object"], ns1.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], ns2.inputs["Vector"])
    nt.links.new(ns1.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.52
    bump.inputs["Distance"].default_value = 0.008
    nt.links.new(ns2.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])


def look_at_camera_dof(name, loc, target, lens=48.0, fstop=2.2):
    cd = bpy.data.cameras.new(name)
    cd.lens = lens
    cd.clip_start = 0.04
    cd.clip_end = 120.0
    cd.dof.use_dof = True
    cd.dof.focus_distance = (Vector(target) - Vector(loc)).length
    cd.dof.aperture_fstop = fstop
    co = bpy.data.objects.new(name, cd)
    co.location = Vector(loc)
    co.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(co)
    return co


def main():
    bpy.ops.wm.open_mainfile(filepath=str(BLEND_IN))

    # 1. Remove flat white sky backdrop card so REAL 2K outdoor HDRI shines through window!
    sky_card = bpy.data.objects.get("WIN_SkyBackdrop")
    if sky_card:
        sky_card.hide_render = True
        sky_card.hide_viewport = True

    # 2. Turn mint alarm clock face toward camera!
    clk = bpy.data.objects.get("SEM_Clock_Desk")
    if clk:
        clk.rotation_euler.z += math.radians(180.0)

    # 3. Real life desk props: braided USB-C cable & stoneware coffee mug
    add_braided_desk_cable((0.36, 0.62, 0.750), desk_h=0.750)
    add_ceramic_coffee_mug(0.14, 0.54, 0.750)

    # 4. Break up flat wool rug
    enrich_rug_material()

    # 5. Subtle desktop micro-roughness variation so walnut wood catches authentic reflections
    walnut = bpy.data.materials.get("Mat_DeskWalnut")
    bsdf_w = find_bsdf(walnut)
    if bsdf_w:
        bsdf_w.inputs["Roughness"].default_value = 0.38
        if "Coat Weight" in bsdf_w.inputs:
            bsdf_w.inputs["Coat Weight"].default_value = 0.14

    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 96
    sc.cycles.use_denoising = True
    sc.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    sc.render.resolution_x = 1280
    sc.render.resolution_y = 800
    sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = "AgX - Punchy"
    except Exception:
        pass

    cam_wide = look_at_camera_dof("PHOTO_Wide", (-0.98, -1.06, 1.44), (0.24, 0.74, 0.86), lens=29.0, fstop=3.2)
    cam_macro = look_at_camera_dof("PHOTO_Macro", (0.14, 0.16, 0.90), (0.36, 0.62, 0.81), lens=50.0, fstop=1.8)

    # Ensure area lights exist (real_room.blend was saved prior to light creation!)
    def ensure_area(name, loc, rot_deg, energy, color, sx, sy=None):
        lo = bpy.data.objects.get(name)
        if not lo:
            ld = bpy.data.lights.new(name=name, type="AREA")
            lo = bpy.data.objects.new(name, ld)
            bpy.context.scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = Euler([math.radians(a) for a in rot_deg], "XYZ")
        lo.data.energy = energy
        lo.data.color = color
        lo.data.shape = "RECTANGLE" if sy else "DISK"
        lo.data.size = sx
        if sy:
            lo.data.size_y = sy
        return lo

    # Shot 1 & 2: Autumn daylight HDRI shining right through the window + authentic window bounce light!
    set_world_hdri(ASSETS / "outdoor_day_2k.hdr", strength=1.75, rot_z_deg=25.0)
    win_l = ensure_area("LIGHT_Window", (0.10, 2.02, 1.56), (80, 0, 180), 210.0, (1.0, 0.94, 0.85), 2.15, 1.45)
    fill_l = ensure_area("LIGHT_RoomBounce", (-1.10, -0.60, 1.85), (58, 0, -28), 65.0, (0.94, 0.95, 1.0), 1.8, 1.4)
    desk_l = ensure_area("LIGHT_DeskLamp", (-0.42, 0.86, 1.15), (14, 18, 0), 18.0, (1.0, 0.78, 0.48), 0.14)
    ceil_l = ensure_area("LIGHT_Ceiling", (0.0, 0.55, 2.58), (0, 0, 0), 42.0, (1.0, 0.93, 0.84), 0.8)
    halo_l = ensure_area("LIGHT_CubeHalo", (0.36, 0.62, 0.764), (180, 0, 0), 1.15, (1.0, 0.66, 0.25), 0.085)
    sc.view_settings.exposure = 0.05

    sc.camera = cam_wide
    sc.render.filepath = str(OUT / "cycles_01_study_window_day.jpg")
    bpy.ops.render.render(write_still=True)

    sc.camera = cam_macro
    sc.render.filepath = str(OUT / "cycles_02_desk_macro_dof.jpg")
    bpy.ops.render.render(write_still=True)

    # Shot 3: Authentic dusk/night HDRI + warm practical desk lamp + glowing amber cube Halo!
    set_world_hdri(ASSETS / "outdoor_night_2k.hdr", strength=0.45, rot_z_deg=140.0)
    win_l.data.energy = 28.0
    win_l.data.color = (0.44, 0.58, 0.96)
    fill_l.data.energy = 10.0
    fill_l.data.color = (0.45, 0.56, 0.86)
    desk_l.data.energy = 52.0
    ceil_l.data.energy = 4.0
    halo_l.data.energy = 2.6
    sc.view_settings.exposure = 0.35

    sc.camera = cam_wide
    sc.render.filepath = str(OUT / "cycles_03_night_practical.jpg")
    bpy.ops.render.render(write_still=True)

    print("ALL PHOTOREAL CYCLES RENDERS COMPLETE!")


if __name__ == "__main__":
    main()
