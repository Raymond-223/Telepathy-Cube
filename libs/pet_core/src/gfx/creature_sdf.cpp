#include "pet/engine.h"

#include <algorithm>
#include <cmath>

namespace pet {

namespace {

inline float clampf(float v, float lo, float hi) {
    return (v < lo) ? lo : ((v > hi) ? hi : v);
}

// Rotates a point around face center (240, 240)
inline void rot_pt(float x, float y, float cx, float cy, float ct, float st, float& ox, float& oy) {
    const float dx = x - cx;
    const float dy = y - cy;
    ox = cx + dx * ct - dy * st;
    oy = cy + dx * st + dy * ct;
}

void draw_eye_glow_and_shape(hal::IBlitter& b,
                             float ex, float ey,
                             float w, float h,
                             float corner_r,
                             hal::Rgb565 glow_col,
                             hal::Rgb565 core_col,
                             hal::Rgb565 hi_col,
                             float glow_scale,
                             float open,
                             float pupil_scale,
                             bool squint_smile,
                             bool closed_sleep,
                             bool dizzy,
                             float dizzy_phase,
                             bool confused_asym,
                             bool is_left,
                             float gaze_x,
                             float gaze_y) {
    if (dizzy) {
        // Swirling golden SDF spiral
        const int segs = 26;
        float px_prev = ex;
        float py_prev = ey;
        for (int i = 1; i <= segs; ++i) {
            const float u = static_cast<float>(i) / static_cast<float>(segs);
            const float ang = dizzy_phase + u * 13.5f + (is_left ? 0.0f : 1.5f);
            const float rad = 4.0f + u * 30.0f;
            const float px = ex + std::cos(ang) * rad;
            const float py = ey + std::sin(ang) * rad;
            b.draw_capsule(px_prev, py_prev, px, py, 3.6f, core_col, 245);
            px_prev = px;
            py_prev = py;
        }
        b.blend_glow_circle(ex, ey, 12.0f, 64.0f, glow_col, 0.25f * glow_scale);
        return;
    }

    if (closed_sleep || open < 0.14f) {
        // Soft downward-resting crescent eyelash (serene sleep)
        const float arc_r = w * 0.96f;
        const float ay = ey - arc_r * 0.72f + 12.0f;
        b.blend_glow_circle(ex, ey + 6.0f, 6.0f, 52.0f, glow_col, 0.16f * glow_scale);
        b.draw_arc(ex, ay, arc_r, 8.5f, 0.92f, 2.22f, core_col, 240);
        return;
    }

    if (squint_smile) {
        // Joyful upward happy crescent ^ ^ (petting/content squint)
        const float arc_r = w * 0.95f;
        const float ay = ey + arc_r * 0.65f - 8.0f;
        b.blend_glow_circle(ex, ey - 2.0f, 10.0f, 66.0f, glow_col, 0.28f * glow_scale);
        b.draw_arc(ex, ay, arc_r, 10.5f, 3.92f, 5.50f, core_col, 255);
        return;
    }

    // Standard rounded glowing companion eye (minimalist cream-white / amber-gold)
    float local_h = h;
    if (confused_asym) {
        local_h *= is_left ? 1.12f : 0.72f;
    }
    const float eh = std::max(6.0f, local_h);
    const float ew = w;
    const float cr = std::min(corner_r, std::min(ew, eh));

    // Soft additive bloom halo behind each eye
    b.blend_glow_circle(ex, ey, std::max(ew, eh) * 0.35f, std::max(ew, eh) * 2.1f, glow_col, 0.24f * glow_scale);

    // Core luminous rounded eye
    b.fill_rounded_box(ex, ey, ew, eh, cr, core_col, 255);

    // Subtle warm inner amber pupil highlight + tiny specular reflection when eyes are open
    if (open > 0.38f && pupil_scale > 0.2f) {
        const float sx = ex + gaze_x * 4.5f - ew * 0.28f;
        const float sy = ey + gaze_y * 3.5f - eh * 0.30f;
        b.fill_circle(sx, sy, std::max(4.5f, ew * 0.24f * pupil_scale), hi_col, 210);
        b.fill_circle(ex + gaze_x * 3.0f + ew * 0.26f, ey + eh * 0.28f,
                      std::max(2.5f, ew * 0.11f * pupil_scale), hi_col, 115);
    }
}

}  // namespace

void PetEngine::render_creature_sdf(hal::IBlitter& b, const CreaturePose& pose,
                                    float sim_time_s, float glow_scale) {
    // Palette: Warm Cream-White / Amber-Gold healing minimalist emissive style
    const hal::Rgb565 cream_core = hal::Rgb565::from_rgb888(255, 244, 218);
    const hal::Rgb565 amber_glow = hal::Rgb565::from_rgb888(255, 178, 76);
    const hal::Rgb565 peach_blush = hal::Rgb565::from_rgb888(255, 148, 86);
    const hal::Rgb565 pure_spark = hal::Rgb565::from_rgb888(255, 253, 242);

    const float bright = clampf(pose.brightness, 0.15f, 1.35f);
    const auto scale_c = [&](hal::Rgb565 c, float k) {
        const float f = clampf(k, 0.0f, 1.0f);
        return hal::Rgb565::from_rgb888(
            static_cast<uint8_t>(c.r8() * f),
            static_cast<uint8_t>(c.g8() * f),
            static_cast<uint8_t>(c.b8() * f));
    };

    const hal::Rgb565 core = scale_c(cream_core, bright);
    const hal::Rgb565 glow = scale_c(amber_glow, bright * glow_scale);
    const hal::Rgb565 spark = scale_c(pure_spark, std::min(1.0f, bright * 1.08f));

    const float breath = 0.5f + 0.5f * std::sin(sim_time_s * 1.65f);
    const float float_y = std::sin(sim_time_s * 1.65f - 0.6f) * 3.8f;

    // Subtle ambient warm halo behind the face (smooth, zero olive quantization banding)
    b.blend_glow_circle(cfg::kScreenCenter, cfg::kScreenCenter + float_y, 28.0f, 195.0f,
                        hal::Rgb565::from_rgb888(255, 168, 68),
                        (0.11f + 0.03f * breath) * bright * glow_scale);

    const float cx = cfg::kScreenCenter + pose.gaze_x * 26.0f;
    const float cy = cfg::kScreenCenter - 4.0f + pose.gaze_y * 20.0f + float_y;
    const float ct = std::cos(pose.head_tilt_rad);
    const float st = std::sin(pose.head_tilt_rad);

    // Subtle squash & stretch
    const float sx = clampf(pose.squash_x, 0.72f, 1.32f);
    const float sy = clampf(pose.squash_y, 0.72f, 1.32f);

    const float eye_sep = 88.0f * sx;
    const float eye_y_off = -20.0f * sy;
    const float eye_hw = 36.0f * sx;
    const float eye_hh = 46.0f * sy * clampf(pose.eye_open, 0.0f, 1.28f);
    const float eye_r = std::min(eye_hw, std::max(8.0f, eye_hw * 0.88f));

    float lx = 0.0f, ly = 0.0f, rx = 0.0f, ry = 0.0f;
    rot_pt(cx - eye_sep, cy + eye_y_off, cx, cy, ct, st, lx, ly);
    rot_pt(cx + eye_sep, cy + eye_y_off, cx, cy, ct, st, rx, ry);

    const bool squint = (pose.expression == ExpressionId::ContentSquint ||
                         pose.expression == ExpressionId::Happy);
    const bool closed = (pose.expression == ExpressionId::ClosedSleep);
    const bool dizzy = (pose.expression == ExpressionId::Dizzy);
    const bool confused = (pose.expression == ExpressionId::Confused);

    draw_eye_glow_and_shape(b, lx, ly, eye_hw, eye_hh, eye_r, glow, core, spark, glow_scale,
                            pose.eye_open, pose.pupil_scale, squint, closed, dizzy,
                            pose.dizzy_phase, confused, true, pose.gaze_x, pose.gaze_y);
    draw_eye_glow_and_shape(b, rx, ry, eye_hw, eye_hh, eye_r, glow, core, spark, glow_scale,
                            pose.eye_open, pose.pupil_scale, squint, closed, dizzy,
                            pose.dizzy_phase, confused, false, pose.gaze_x, pose.gaze_y);

    // Optional soft panic / worried eyebrows
    if (pose.expression == ExpressionId::Panic) {
        float bx0, by0, bx1, by1;
        rot_pt(cx - eye_sep - 24.0f, cy - 82.0f, cx, cy, ct, st, bx0, by0);
        rot_pt(cx - eye_sep + 22.0f, cy - 96.0f, cx, cy, ct, st, bx1, by1);
        b.draw_capsule(bx0, by0, bx1, by1, 4.5f, core, 235);
        rot_pt(cx + eye_sep - 22.0f, cy - 96.0f, cx, cy, ct, st, bx0, by0);
        rot_pt(cx + eye_sep + 24.0f, cy - 82.0f, cx, cy, ct, st, bx1, by1);
        b.draw_capsule(bx0, by0, bx1, by1, 4.5f, core, 235);
    } else if (pose.expression == ExpressionId::Eureka) {
        // Warm golden sparkle rays above crown
        float sx0, sy0;
        rot_pt(cx + 88.0f, cy - 118.0f, cx, cy, ct, st, sx0, sy0);
        const float pulse = 0.85f + 0.15f * std::sin(sim_time_s * 10.0f);
        b.blend_glow_circle(sx0, sy0, 5.0f, 44.0f * pulse, amber_glow, 0.55f);
        b.draw_capsule(sx0 - 16.0f * pulse, sy0, sx0 + 16.0f * pulse, sy0, 3.2f, spark, 240);
        b.draw_capsule(sx0, sy0 - 18.0f * pulse, sx0, sy0 + 18.0f * pulse, 3.2f, spark, 240);
    } else if (pose.expression == ExpressionId::Whistle) {
        // Cute tiny music note drift
        const float nt = std::fmod(sim_time_s * 0.9f, 1.0f);
        const float nx = cx + 92.0f + nt * 22.0f;
        const float ny = cy + 28.0f - nt * 65.0f;
        const uint8_t na = static_cast<uint8_t>((1.0f - nt) * 230.0f);
        b.fill_circle(nx, ny, 7.5f, amber_glow, na);
        b.draw_capsule(nx + 6.0f, ny, nx + 6.0f, ny - 26.0f, 2.5f, core, na);
        b.draw_capsule(nx + 6.0f, ny - 26.0f, nx + 18.0f, ny - 20.0f, 2.4f, core, na);
    }

    // Warm amber blush cheeks
    const float blush = clampf(pose.blush, 0.0f, 1.0f);
    if (blush > 0.04f) {
        float clx, cly, crx, cry;
        rot_pt(cx - 126.0f * sx, cy + 40.0f * sy, cx, cy, ct, st, clx, cly);
        rot_pt(cx + 126.0f * sx, cy + 40.0f * sy, cx, cy, ct, st, crx, cry);
        b.blend_glow_circle(clx, cly, 6.0f, 48.0f, peach_blush, blush * 0.52f * bright);
        b.blend_glow_circle(crx, cry, 6.0f, 48.0f, peach_blush, blush * 0.52f * bright);
    }

    // Expressive minimalist mouth
    float mx, my;
    rot_pt(cx, cy + 64.0f * sy, cx, cy, ct, st, mx, my);
    if (pose.expression == ExpressionId::Yawn) {
        const float yr = 20.0f + 6.0f * std::sin(sim_time_s * 2.5f);
        b.blend_glow_circle(mx, my + 4.0f, 8.0f, 46.0f, glow, 0.22f);
        b.fill_ellipse(mx, my + 4.0f, 18.0f * sx, yr * sy, core, 245);
        b.fill_ellipse(mx, my + 6.0f, 11.0f * sx, yr * 0.65f * sy,
                       hal::Rgb565::from_rgb888(52, 26, 12), 230);
    } else if (pose.expression == ExpressionId::Panic) {
        b.fill_ellipse(mx, my + 2.0f, 15.0f * sx, 22.0f * sy, core, 245);
    } else if (pose.expression == ExpressionId::Whistle) {
        b.draw_arc(mx + 6.0f, my - 2.0f, 8.5f, 4.5f, 0.0f, 6.283f, core, 245);
    } else if (pose.expression == ExpressionId::Confused || pose.expression == ExpressionId::Dizzy) {
        // Wavy tiny bewildered mouth
        const float mw = 28.0f;
        float x0, y0, x1, y1, x2, y2;
        rot_pt(cx - mw, cy + 62.0f, cx, cy, ct, st, x0, y0);
        rot_pt(cx, cy + 56.0f, cx, cy, ct, st, x1, y1);
        rot_pt(cx + mw, cy + 66.0f, cx, cy, ct, st, x2, y2);
        b.draw_capsule(x0, y0, x1, y1, 4.0f, core, 235);
        b.draw_capsule(x1, y1, x2, y2, 4.0f, core, 235);
    } else if (!closed) {
        const float smile = clampf(pose.smile, -0.6f, 1.0f);
        if (smile > 0.08f) {
            const float r = 24.0f + (1.0f - smile) * 18.0f;
            const float my_c = my - r * (0.48f + 0.16f * (1.0f - smile));
            const float half_a = 0.55f + smile * 0.42f;
            b.draw_arc(mx, my_c, r * sx, 6.2f, 1.5708f - half_a + pose.head_tilt_rad,
                       1.5708f + half_a + pose.head_tilt_rad, core, 242);
        } else {
            // Soft tiny neutral resting pill
            float x0, y0, x1, y1;
            rot_pt(cx - 18.0f, cy + 62.0f, cx, cy, ct, st, x0, y0);
            rot_pt(cx + 18.0f, cy + 62.0f, cx, cy, ct, st, x1, y1);
            b.draw_capsule(x0, y0, x1, y1, 4.0f, core, 210);
        }
    }
}

}  // namespace pet
