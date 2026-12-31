#!/usr/bin/env python3
"""Render a GPT-Ada-style native Blender 5.0.1 Cycles physics-driven cinematic short film (MP4 H.264 + AAC)!
Features:
- Real 1:1 Telepathy-Cube (60k tris) + real CC0 study room + real 2K autumn forest HDRI outside window
- Procedural 480x480 OLED Image Sequence animated on PART_ScreenIPS (wake -> look -> blink -> joyful squint!)
- Smooth S-curve 2-axis gimbal head lift & yaw turn (window & lamp reflections glide realistically over glass!)
- Dynamic bottom amber Halo glow pulse physically illuminating walnut wood & ceramic coffee mug
- Handheld breathing 50mm f/2.0 shallow-DOF dolly-in camera tracking the cube face
- Procedural multi-track 48kHz stereo soundtrack muxed natively via Blender VSE FFmpeg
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
SEQ_DIR = ASSETS / "screen_seq"
AUDIO_WAV = ASSETS / "cinema_audio.wav"
OUT_BLEND = SHOWCASE_DIR / "telepathy_cube_cinema.blend"
OUT_MP4 = SHOWCASE_DIR / "telepathy_cube_cinema.mp4"

FPS = 24
N_FRAMES = 120  # 5.0s cinema shot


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


def set_world_hdri(hdr_path: Path, strength=1.75, rot_z_deg=25.0):
    world = bpy.context.scene.world
    if not world:
        world = bpy.data.worlds.new("CinemaWorld")
        bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = strength
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(str(hdr_path))
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(rot_z_deg))
    nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], env.inputs["Vector"])
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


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


def add_braided_desk_cable(cube_loc, desk_h=0.750):
    ang = math.radians(-28.0)
    pts = [
        (cube_loc[0] - math.sin(ang) * 0.038, cube_loc[1] + math.cos(ang) * 0.038, desk_h + 0.009),
        (cube_loc[0] - 0.02, cube_loc[1] + 0.08, desk_h + 0.003),
        (cube_loc[0] - 0.06, cube_loc[1] + 0.24, desk_h + 0.003),
        (cube_loc[0] - 0.04, cube_loc[1] + 0.44, desk_h + 0.003),
        (cube_loc[0] - 0.02, 1.235, desk_h - 0.006),
        (cube_loc[0] - 0.01, 1.275, desk_h - 0.26),
    ]
    curve = bpy.data.curves.new("CIN_UsbCable", type="CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = 0.0026
    curve.bevel_resolution = 5
    spl = curve.splines.new("NURBS")
    spl.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        spl.points[i].co = (p[0], p[1], p[2], 1.0)
    spl.use_endpoint_u = True
    obj = bpy.data.objects.new("CIN_UsbCable", curve)
    bpy.context.scene.collection.objects.link(obj)
    mat, _, _ = make_bsdf_mat("Mat_CinCable", color=(0.032, 0.033, 0.038), rough=0.86)
    obj.data.materials.append(mat)


def add_ceramic_coffee_mug(x, y, z):
    mat_mug, _, _ = make_bsdf_mat("Mat_CinMug", color=(0.79, 0.76, 0.70), rough=0.32, coat=0.45)
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.041, depth=0.092, location=(x, y, z + 0.046))
    mug = bpy.context.active_object
    bpy.ops.mesh.primitive_cylinder_add(vertices=36, radius=0.0365, depth=0.088, location=(x, y, z + 0.056))
    cutter = bpy.context.active_object
    mod = mug.modifiers.new("Hollow", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.object = cutter
    bpy.context.view_layer.objects.active = mug
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(cutter, do_unlink=True)
    for p in mug.data.polygons:
        p.use_smooth = True
    mug.data.materials.append(mat_mug)
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.025, minor_radius=0.0052, major_segments=28, minor_segments=12,
        location=(x + 0.042, y, z + 0.048), rotation=(math.pi / 2, 0.0, 0.0)
    )
    hdl = bpy.context.active_object
    for p in hdl.data.polygons:
        p.use_smooth = True
    hdl.data.materials.append(mat_mug)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.0362, depth=0.004, location=(x, y, z + 0.072))
    liq = bpy.context.active_object
    mat_liq, _, _ = make_bsdf_mat("Mat_CinCoffee", color=(0.045, 0.024, 0.012), rough=0.04, coat=1.0)
    liq.data.materials.append(mat_liq)


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / max(1e-5, e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def main():
    bpy.ops.wm.open_mainfile(filepath=str(BLEND_IN))

    sky_card = bpy.data.objects.get("WIN_SkyBackdrop")
    if sky_card:
        sky_card.hide_render = True
        sky_card.hide_viewport = True

    clk = bpy.data.objects.get("SEM_Clock_Desk")
    if clk:
        clk.rotation_euler.z += math.radians(180.0)

    cube_loc = (0.36, 0.62, 0.750)
    add_braided_desk_cable(cube_loc)
    add_ceramic_coffee_mug(0.14, 0.54, 0.750)

    # Set up authentic outdoor autumn forest lighting
    set_world_hdri(ASSETS / "outdoor_day_2k.hdr", strength=1.75, rot_z_deg=25.0)
    ensure_area("LIGHT_Window", (0.10, 2.02, 1.56), (80, 0, 180), 210.0, (1.0, 0.94, 0.85), 2.15, 1.45)
    ensure_area("LIGHT_RoomBounce", (-1.10, -0.60, 1.85), (58, 0, -28), 65.0, (0.94, 0.95, 1.0), 1.8, 1.4)
    ensure_area("LIGHT_DeskLamp", (-0.42, 0.86, 1.15), (14, 18, 0), 18.0, (1.0, 0.78, 0.48), 0.14)
    ensure_area("LIGHT_Ceiling", (0.0, 0.55, 2.58), (0, 0, 0), 42.0, (1.0, 0.93, 0.84), 0.8)
    halo_l = ensure_area("LIGHT_CubeHalo", (0.36, 0.62, 0.764), (180, 0, 0), 1.05, (1.0, 0.66, 0.25), 0.085)

    # Build real articulated pivot rig around imported cube parts (base stays stationary!)
    cp = bpy.data.objects.get("CYCLES_HeroCube")
    bpy.context.view_layer.update()
    yaw_piv = bpy.data.objects.new("ANIM_YawPivot", None)
    bpy.context.scene.collection.objects.link(yaw_piv)
    yaw_piv.location = (0.36, 0.62, 0.750 + 0.0265)
    yaw_piv.rotation_euler = Euler((0, 0, math.radians(-28.0)), "XYZ")
    bpy.context.view_layer.update()

    pitch_piv = bpy.data.objects.new("ANIM_PitchPivot", None)
    bpy.context.scene.collection.objects.link(pitch_piv)
    pitch_piv.parent = yaw_piv
    pitch_piv.matrix_parent_inverse = yaw_piv.matrix_world.inverted()
    pitch_piv.location = (0.36, 0.62, 0.750 + 0.0265)
    bpy.context.view_layer.update()

    moving_names = ("PART_CubeShell", "PART_TopCopperPad", "PART_FrontGlass",
                    "PART_ScreenIPS", "PART_ScreenBackFrame", "PART_FPC", "PART_Mainboard", "PART_Speaker")
    acrylic_bsdfs = []
    screen_mat = None

    for obj in list(bpy.data.objects):
        if obj.type != "MESH":
            continue
        if obj.name.startswith("PART_Neck") or obj.name.startswith("PART_PitchServo"):
            wm = obj.matrix_world.copy()
            obj.parent = yaw_piv
            obj.matrix_parent_inverse = yaw_piv.matrix_world.inverted()
            obj.matrix_world = wm
        elif any(obj.name.startswith(k) for k in moving_names):
            wm = obj.matrix_world.copy()
            obj.parent = pitch_piv
            obj.matrix_parent_inverse = pitch_piv.matrix_world.inverted()
            obj.matrix_world = wm
        bpy.context.view_layer.update()
        if obj.name.startswith("PART_CubeShell"):
            err = (obj.matrix_world.translation - Vector((0.36, 0.62, 0.750))).length
            print(f"[CHECK] PART_CubeShell loc={tuple(round(v,4) for v in obj.matrix_world.translation)} err={err:.6f}")
            if err > 0.002:
                raise RuntimeError(f"PART_CubeShell misaligned: {obj.matrix_world.translation}")
        if obj.name.startswith("PART_AcrylicRing"):
            for s in obj.material_slots:
                b = find_bsdf(s.material)
                if b:
                    acrylic_bsdfs.append(b)
        if obj.name.startswith("PART_ScreenIPS"):
            # Wire real 120-frame Image Sequence texture onto PART_ScreenIPS!
            screen_mat = bpy.data.materials.new("Mat_AnimScreenIPS")
            screen_mat.use_nodes = True
            nt = screen_mat.node_tree
            nt.nodes.clear()
            out = nt.nodes.new("ShaderNodeOutputMaterial")
            bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
            bsdf.inputs["Base Color"].default_value = (0.0, 0.0, 0.0, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.05
            tex = nt.nodes.new("ShaderNodeTexImage")
            seq_img = bpy.data.images.load(str(SEQ_DIR / "frame_0001.png"))
            seq_img.source = "SEQUENCE"
            tex.image = seq_img
            tex.image_user.frame_duration = N_FRAMES
            tex.image_user.frame_start = 1
            tex.image_user.use_auto_refresh = True
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = 3.2
            nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
            obj.data.materials.clear()
            obj.data.materials.append(screen_mat)

    # Set up cinematic handheld shallow-DOF camera
    cd = bpy.data.cameras.new("CIN_Camera")
    cd.lens = 48.0
    cd.clip_start = 0.04
    cd.clip_end = 100.0
    cd.dof.use_dof = True
    cd.dof.aperture_fstop = 2.0
    cam = bpy.data.objects.new("CIN_Camera", cd)
    bpy.context.scene.collection.objects.link(cam)
    sc = bpy.context.scene
    sc.camera = cam

    sc.frame_start = 1
    sc.frame_end = N_FRAMES
    sc.render.fps = FPS

    # Keyframe physical animation choreography!
    for f in range(1, N_FRAMES + 1):
        t = (f - 1) / FPS
        sc.frame_set(f)

        # S-curve head turn & upward greeting lift
        u_wake = smoothstep(1.30, 2.35, t)
        u_happy = smoothstep(2.85, 3.45, t)
        yaw_deg = -36.0 + 18.0 * u_wake + math.sin(t * 2.2) * 2.5 * u_happy
        pitch_deg = -5.5 + 13.5 * u_wake + 6.5 * u_happy + math.sin(t * 3.1) * 1.6 * u_happy

        yaw_piv.rotation_euler = Euler((0.0, 0.0, math.radians(yaw_deg)), "XYZ")
        yaw_piv.keyframe_insert(data_path="rotation_euler", frame=f)

        # Positive X pitches front (+Z? Wait Blender +Y is toward window, front faces -Y -> positive X tilts -Y UP!)
        pitch_piv.rotation_euler = Euler((math.radians(-pitch_deg), 0.0, 0.0), "XYZ")
        pitch_piv.keyframe_insert(data_path="rotation_euler", frame=f)

        # Halo pulse matches emotion energy
        glow_k = 0.72 + 0.55 * u_happy + 0.14 * math.sin(t * 4.5) * u_happy
        halo_l.data.energy = 1.05 * glow_k
        halo_l.data.keyframe_insert(data_path="energy", frame=f)
        for b in acrylic_bsdfs:
            b.inputs["Emission Strength"].default_value = 3.2 * glow_k
            b.inputs["Emission Strength"].keyframe_insert(data_path="default_value", frame=f)

        # Smooth handheld dolly-in camera (glides past blurred stoneware mug!)
        du = smoothstep(0.0, 1.0, t / 5.0)
        cx = -0.02 + 0.24 * du + math.sin(t * 1.3) * 0.004
        cy = 0.02 + 0.22 * du + math.cos(t * 1.1) * 0.003
        cz = 0.94 - 0.055 * du + math.sin(t * 1.9) * 0.0025
        cam.location = Vector((cx, cy, cz))
        tgt = Vector((0.36, 0.62, 0.815 + 0.01 * u_happy))
        cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
        cd.dof.focus_distance = (tgt - cam.location).length
        cam.keyframe_insert(data_path="location", frame=f)
        cam.keyframe_insert(data_path="rotation_euler", frame=f)
        cd.dof.keyframe_insert(data_path="focus_distance", frame=f)

    # Render settings: crisp 960x540 Cycles Path Tracing + OIDN + Persistent Data -> ~3-5s/frame!
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 24
    sc.cycles.use_denoising = True
    sc.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    sc.render.use_persistent_data = True
    sc.render.resolution_x = 960
    sc.render.resolution_y = 540
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = "AgX - Punchy"
    except Exception:
        pass
    sc.view_settings.exposure = 0.08

    # Mux procedural stereo soundtrack via Blender VSE!
    if AUDIO_WAV.exists():
        sc.sequence_editor_create()
        sc.sequence_editor.strips.new_sound(name="CinemaAudio", filepath=str(AUDIO_WAV), channel=1, frame_start=1)

    # Render check frames 1 and 95 cleanly as PNG first, then render full MP4
    import sys
    check_only = "--check-only" in sys.argv
    if check_only:
        sc.render.image_settings.media_type = "IMAGE"
        sc.render.image_settings.file_format = "PNG"
        for cf in (1, 95):
            sc.frame_set(cf)
            sc.render.filepath = str(SHOWCASE_DIR / f"check_f{cf:03d}.png")
            bpy.ops.render.render(write_still=True)
        print("[CHECK] Rendered check_f001.png & check_f095.png")
        return

    # Native FFmpeg MP4 H.264 + AAC output
    sc.render.use_sequencer = False
    sc.render.image_settings.media_type = "VIDEO"
    sc.render.image_settings.file_format = "FFMPEG"
    sc.render.ffmpeg.format = "MPEG4"
    sc.render.ffmpeg.codec = "H264"
    sc.render.ffmpeg.constant_rate_factor = "HIGH"
    sc.render.ffmpeg.ffmpeg_preset = "GOOD"
    sc.render.ffmpeg.audio_codec = "AAC"
    sc.render.ffmpeg.audio_bitrate = 192
    sc.render.filepath = str(OUT_MP4)

    bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND))
    print(f"[SAVED] {OUT_BLEND}")

    bpy.ops.render.render(animation=True)
    print(f"[VIDEO] DONE -> {OUT_MP4} ({OUT_MP4.stat().st_size/1024/1024:.2f} MB)")


if __name__ == "__main__":
    main()
