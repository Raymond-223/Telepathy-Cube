#include "pet/activity.h"

#include <cmath>

namespace pet {

namespace {

class DaydreamActivity final : public IActivity {
public:
    ActivityId id() const override { return ActivityId::Daydream; }
    const char* name() const override { return "发呆"; }
    float duration_s() const override { return 18.0f; }

    void on_enter(ActivityContext& ctx) override {
        ctx.progress = 0.0f;
        ctx.elapsed_s = 0.0f;
        ctx.event_timer_s = 0.7f;
        ctx.finished = false;
        ctx.halo_tint = {255, 186, 108};
        ctx.halo_intensity = 0.36f;
    }

    void update(ActivityContext& ctx, float dt) override {
        ctx.elapsed_s += dt;
        ctx.local_time_s += dt;
        ctx.progress = ctx.elapsed_s / duration_s();
        if (ctx.progress >= 1.0f) {
            ctx.progress = 1.0f;
            ctx.finished = true;
        }

        const float w = ctx.local_time_s * 0.42f;
        ctx.pose_target.gaze_x = std::sin(w) * 0.38f;
        ctx.pose_target.gaze_y = -0.18f + std::cos(w * 0.7f) * 0.12f;
        ctx.pose_target.eye_open = 0.86f;
        ctx.pose_target.smile = 0.28f;
        ctx.pose_target.head_tilt_rad = std::sin(w * 0.8f) * 0.12f;
        ctx.pose_target.expression = ExpressionId::Neutral;

        ctx.motion_target.yaw_deg = std::sin(w) * 14.0f;
        ctx.motion_target.pitch_deg = 9.0f + std::sin(w * 0.6f) * 3.5f;
        ctx.motion_target.max_speed_dps = 22.0f;
        ctx.halo_tint = {255, 182, 102};
        ctx.halo_intensity = 0.34f;

        ctx.event_timer_s -= dt;
        if (ctx.event_timer_s <= 0.0f && ctx.particles) {
            ctx.particles->spawn(130.0f + ctx.next_rand01() * 206.0f,
                                 350.0f + ctx.next_rand01() * 40.0f,
                                 (ctx.next_rand01() - 0.5f) * 10.0f, -14.0f - ctx.next_rand01() * 8.0f,
                                 3.2f, 3.8f, hal::Rgb565::from_rgb888(255, 222, 168), true);
            ctx.event_timer_s = 0.95f;
        }
    }

    void render(const ActivityContext& ctx, hal::IBlitter& b) const override {
        const float cx = 350.0f + std::sin(ctx.local_time_s * 0.6f) * 8.0f;
        const float cy = 112.0f + std::cos(ctx.local_time_s * 0.8f) * 5.0f;
        b.blend_glow_circle(cx, cy, 4.0f, 34.0f, hal::Rgb565::from_rgb888(255, 214, 146), 0.24f);
        b.fill_circle(cx, cy, 8.0f, hal::Rgb565::from_rgb888(255, 240, 206), 130);
    }
};

DaydreamActivity g_daydream;

}  // namespace

IActivity* get_activity_daydream() { return &g_daydream; }

}  // namespace pet
