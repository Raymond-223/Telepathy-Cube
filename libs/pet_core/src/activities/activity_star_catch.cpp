#include "pet/activity.h"

#include <cmath>

namespace pet {

namespace {

class StarCatchActivity final : public IActivity {
public:
    ActivityId id() const override { return ActivityId::StarCatch; }
    const char* name() const override { return "捉星星"; }
    float duration_s() const override { return 16.0f; }

    void on_enter(ActivityContext& ctx) override {
        ctx.progress = 0.0f;
        ctx.elapsed_s = 0.0f;
        ctx.event_timer_s = 0.8f;
        ctx.finished = false;
        ctx.halo_tint = {255, 206, 118};
        ctx.halo_intensity = 0.52f;
        ctx.emit_sound(SoundCue::Chirp);
    }

    void on_resume(ActivityContext& ctx) override {
        ctx.halo_tint = {255, 206, 118};
        ctx.halo_intensity = 0.52f;
    }

    void update(ActivityContext& ctx, float dt) override {
        ctx.elapsed_s += dt;
        ctx.local_time_s += dt;
        ctx.progress = ctx.elapsed_s / duration_s();
        if (ctx.progress >= 1.0f) {
            ctx.progress = 1.0f;
            ctx.finished = true;
        }

        // Star swings smoothly across upper sky
        const float star_x = std::sin(ctx.local_time_s * 1.15f) * 0.72f;
        const float leap = std::fmod(ctx.local_time_s, 4.0f);
        const bool catching = (leap > 2.65f && leap < 3.25f);

        ctx.pose_target.gaze_x = star_x * 0.85f;
        ctx.pose_target.gaze_y = catching ? -0.45f : -0.58f;
        ctx.pose_target.eye_open = catching ? 1.16f : 1.05f;
        ctx.pose_target.smile = catching ? 0.85f : 0.48f;
        ctx.pose_target.blush = catching ? 0.48f : 0.16f;
        ctx.pose_target.head_tilt_rad = star_x * 0.14f;
        ctx.pose_target.expression = catching ? ExpressionId::Happy : ExpressionId::Curious;
        ctx.pose_target.brightness = 1.04f;

        // Gimbal looks up toward the falling star
        ctx.motion_target.yaw_deg = star_x * 26.0f;
        ctx.motion_target.pitch_deg = catching ? 16.5f : 13.0f;
        ctx.motion_target.max_speed_dps = 65.0f;
        ctx.halo_tint = catching ? hal::Rgb8{255, 224, 128} : hal::Rgb8{255, 194, 102};
        ctx.halo_intensity = catching ? 0.68f : 0.46f;

        ctx.event_timer_s -= dt;
        if (ctx.event_timer_s <= 0.0f && ctx.particles) {
            const float px = cfg::kScreenCenter + std::sin(ctx.local_time_s * 1.15f) * 113.0f;
            const float py = 99.0f + std::sin(ctx.local_time_s * 2.3f) * 20.0f;
            ctx.particles->spawn(px, py, (ctx.next_rand01() - 0.5f) * 26.0f, 18.0f + ctx.next_rand01() * 20.0f,
                                 4.2f, 1.4f, hal::Rgb565::from_rgb888(255, 228, 148), true);
            if (catching) {
                ctx.emit_sound(SoundCue::Sparkle);
                ctx.event_timer_s = 0.72f;
            } else {
                ctx.event_timer_s = 0.24f;
            }
        }
    }

    void render(const ActivityContext& ctx, hal::IBlitter& b) const override {
        const float star_x = cfg::kScreenCenter + std::sin(ctx.local_time_s * 1.15f) * 113.0f;
        const float star_y = 99.0f + std::sin(ctx.local_time_s * 2.3f) * 20.0f;
        const hal::Rgb565 gold = hal::Rgb565::from_rgb888(255, 228, 140);
        const hal::Rgb565 white = hal::Rgb565::from_rgb888(255, 250, 232);

        // Soft glowing trail & four-point star
        b.blend_glow_circle(star_x, star_y, 4.0f, 24.0f, gold, 0.55f);
        const float r = 11.0f + 2.5f * std::sin(ctx.local_time_s * 6.0f);
        b.draw_capsule(star_x - r, star_y, star_x + r, star_y, 2.2f, white, 240);
        b.draw_capsule(star_x, star_y - r, star_x, star_y + r, 2.2f, white, 240);
    }
};

StarCatchActivity g_star_catch;

}  // namespace

IActivity* get_activity_star_catch() { return &g_star_catch; }

}  // namespace pet
