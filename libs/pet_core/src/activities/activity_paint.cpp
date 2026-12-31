#include "pet/activity.h"

#include <cmath>

namespace pet {

namespace {

class PaintActivity final : public IActivity {
public:
    ActivityId id() const override { return ActivityId::Paint; }
    const char* name() const override { return "画画"; }
    float duration_s() const override { return 18.0f; }

    void on_enter(ActivityContext& ctx) override {
        ctx.progress = 0.0f;
        ctx.elapsed_s = 0.0f;
        ctx.event_timer_s = 0.15f;
        ctx.finished = false;
        ctx.halo_tint = {255, 186, 134};
        ctx.halo_intensity = 0.50f;
    }

    void update(ActivityContext& ctx, float dt) override {
        ctx.elapsed_s += dt;
        ctx.local_time_s += dt;
        ctx.progress = ctx.elapsed_s / duration_s();
        if (ctx.progress >= 1.0f) {
            ctx.progress = 1.0f;
            ctx.finished = true;
            ctx.emit_sound(SoundCue::Chirp);
        }

        const float a = ctx.local_time_s * 1.45f;
        const float gx = std::cos(a) * 0.52f;
        const float gy = std::sin(a * 2.0f) * 0.25f;

        ctx.pose_target.gaze_x = gx;
        ctx.pose_target.gaze_y = gy + 0.10f;
        ctx.pose_target.eye_open = 1.0f;
        ctx.pose_target.smile = 0.58f;
        ctx.pose_target.head_tilt_rad = gx * 0.12f;
        ctx.pose_target.expression = ExpressionId::Playful;

        ctx.motion_target.yaw_deg = gx * 22.0f;
        ctx.motion_target.pitch_deg = 8.0f - gy * 8.0f;
        ctx.motion_target.max_speed_dps = 50.0f;
        ctx.halo_tint = {
            static_cast<uint8_t>(235 + 20 * std::sin(a)),
            static_cast<uint8_t>(168 + 38 * std::sin(a + 2.0f)),
            static_cast<uint8_t>(118 + 62 * std::sin(a + 4.0f))
        };
        ctx.halo_intensity = 0.48f;

        ctx.event_timer_s -= dt;
        if (ctx.event_timer_s <= 0.0f && ctx.particles) {
            const float px = cfg::kScreenCenter + std::cos(a) * 112.0f;
            const float py = cfg::kScreenCenter + std::sin(a * 2.0f) * 72.0f + 56.0f;
            ctx.particles->spawn(px, py, 0.0f, -6.0f, 5.2f, 2.2f,
                                 hal::Rgb565::from_rgb888(ctx.halo_tint.r, ctx.halo_tint.g, ctx.halo_tint.b),
                                 true);
            ctx.event_timer_s = 0.16f;
        }
    }

    void render(const ActivityContext& ctx, hal::IBlitter& b) const override {
        const float a = ctx.local_time_s * 1.45f;
        const float bx = cfg::kScreenCenter + std::cos(a) * 112.0f;
        const float by = cfg::kScreenCenter + std::sin(a * 2.0f) * 72.0f + 56.0f;
        const hal::Rgb565 tip = hal::Rgb565::from_rgb888(255, 226, 164);
        b.blend_glow_circle(bx, by, 3.0f, 24.0f, tip, 0.55f);
        b.fill_circle(bx, by, 5.5f, tip, 250);
    }
};

PaintActivity g_paint;

}  // namespace

IActivity* get_activity_paint() { return &g_paint; }

}  // namespace pet
