#include "pet/activity.h"

#include <algorithm>
#include <cmath>

namespace pet {

namespace {

class PlantActivity final : public IActivity {
public:
    ActivityId id() const override { return ActivityId::Plant; }
    const char* name() const override { return "种花"; }
    float duration_s() const override { return 20.0f; }

    void on_enter(ActivityContext& ctx) override {
        ctx.progress = 0.0f;
        ctx.elapsed_s = 0.0f;
        ctx.event_timer_s = 0.6f;
        ctx.finished = false;
        ctx.halo_tint = {196, 218, 128};
        ctx.halo_intensity = 0.44f;
    }

    void update(ActivityContext& ctx, float dt) override {
        ctx.elapsed_s += dt;
        ctx.local_time_s += dt;
        ctx.progress = ctx.elapsed_s / duration_s();
        if (ctx.progress >= 1.0f) {
            ctx.progress = 1.0f;
            ctx.finished = true;
            ctx.emit_sound(SoundCue::Sparkle);
        }

        const bool blooming = (ctx.progress > 0.72f);
        ctx.pose_target.gaze_x = 0.0f;
        ctx.pose_target.gaze_y = 0.36f;
        ctx.pose_target.eye_open = blooming ? 1.08f : 0.96f;
        ctx.pose_target.smile = blooming ? 0.90f : 0.46f;
        ctx.pose_target.blush = blooming ? 0.55f : 0.22f;
        ctx.pose_target.head_tilt_rad = std::sin(ctx.local_time_s * 0.9f) * 0.07f;
        ctx.pose_target.expression = blooming ? ExpressionId::Happy : ExpressionId::Neutral;

        ctx.motion_target.yaw_deg = std::sin(ctx.local_time_s * 0.55f) * 6.0f;
        ctx.motion_target.pitch_deg = blooming ? 10.0f : 4.5f;
        ctx.motion_target.max_speed_dps = 36.0f;
        ctx.halo_tint = blooming ? hal::Rgb8{255, 206, 134} : hal::Rgb8{182, 212, 122};
        ctx.halo_intensity = blooming ? 0.58f : 0.42f;

        ctx.event_timer_s -= dt;
        if (ctx.event_timer_s <= 0.0f && ctx.particles) {
            if (!blooming) {
                // Soft warm dew droplets
                ctx.particles->spawn(cfg::kScreenCenter + (ctx.next_rand01() - 0.5f) * 28.0f, 336.0f,
                                     0.0f, 48.0f, 3.0f, 0.9f,
                                     hal::Rgb565::from_rgb888(168, 224, 232), true);
                ctx.event_timer_s = 0.85f;
            } else {
                // Golden floating pollen
                ctx.particles->spawn(cfg::kScreenCenter + (ctx.next_rand01() - 0.5f) * 44.0f, 365.0f,
                                     (ctx.next_rand01() - 0.5f) * 18.0f, -22.0f, 3.4f, 1.5f,
                                     hal::Rgb565::from_rgb888(255, 228, 152), true);
                ctx.event_timer_s = 0.42f;
            }
        }
    }

    void render(const ActivityContext& ctx, hal::IBlitter& b) const override {
        const float p = ctx.progress;
        const float stem_h = 8.0f + p * 54.0f;
        const float base_y = 432.0f;
        const float sway = std::sin(ctx.local_time_s * 1.4f) * (2.0f + p * 5.0f);
        const float tip_x = cfg::kScreenCenter + sway;
        const float tip_y = base_y - stem_h;

        const hal::Rgb565 stem = hal::Rgb565::from_rgb888(146, 198, 128);
        const hal::Rgb565 petal = hal::Rgb565::from_rgb888(255, 208, 146);
        const hal::Rgb565 core = hal::Rgb565::from_rgb888(255, 244, 204);

        b.fill_ellipse(cfg::kScreenCenter, base_y + 2.0f, 38.0f, 8.0f, hal::Rgb565::from_rgb888(120, 88, 56), 190);
        b.draw_capsule(cfg::kScreenCenter, base_y, tip_x, tip_y, 3.2f, stem, 235);

        if (p > 0.25f) {
            const float lf = (p - 0.25f) * 14.0f;
            b.fill_ellipse(cfg::kScreenCenter - lf * 0.8f, base_y - stem_h * 0.45f, lf, 5.2f, stem, 220);
            b.fill_ellipse(cfg::kScreenCenter + lf * 0.8f, base_y - stem_h * 0.55f, lf, 5.2f, stem, 220);
        }
        if (p > 0.62f) {
            const float bloom = std::min(1.0f, (p - 0.62f) / 0.30f);
            b.blend_glow_circle(tip_x, tip_y, 6.0f, 44.0f * bloom, petal, 0.42f * bloom);
            for (int i = 0; i < 5; ++i) {
                const float a = static_cast<float>(i) * 1.2566f + ctx.local_time_s * 0.15f;
                b.fill_circle(tip_x + std::cos(a) * 12.0f * bloom,
                              tip_y + std::sin(a) * 12.0f * bloom, 7.5f * bloom, petal, 235);
            }
            b.fill_circle(tip_x, tip_y, 6.5f * bloom, core, 255);
        }
    }
};

PlantActivity g_plant;

}  // namespace

IActivity* get_activity_plant() { return &g_plant; }

}  // namespace pet
