#include "pet/activity.h"

#include <cmath>

namespace pet {

namespace {

class BubblesActivity final : public IActivity {
public:
    ActivityId id() const override { return ActivityId::Bubbles; }
    const char* name() const override { return "吹泡泡"; }
    float duration_s() const override { return 16.0f; }

    void on_enter(ActivityContext& ctx) override {
        ctx.progress = 0.0f;
        ctx.elapsed_s = 0.0f;
        ctx.event_timer_s = 0.45f;
        ctx.finished = false;
        ctx.halo_tint = {206, 214, 255};
        ctx.halo_intensity = 0.48f;
    }

    void update(ActivityContext& ctx, float dt) override {
        ctx.elapsed_s += dt;
        ctx.local_time_s += dt;
        ctx.progress = ctx.elapsed_s / duration_s();
        if (ctx.progress >= 1.0f) {
            ctx.progress = 1.0f;
            ctx.finished = true;
        }

        const float drift = std::sin(ctx.local_time_s * 1.05f);
        ctx.pose_target.gaze_x = drift * 0.35f;
        ctx.pose_target.gaze_y = -0.25f + std::cos(ctx.local_time_s * 1.3f) * 0.14f;
        ctx.pose_target.eye_open = 1.06f;
        ctx.pose_target.smile = 0.72f;
        ctx.pose_target.blush = 0.32f;
        ctx.pose_target.expression = ExpressionId::Playful;

        ctx.motion_target.yaw_deg = drift * 18.0f;
        ctx.motion_target.pitch_deg = 11.5f + std::cos(ctx.local_time_s * 1.3f) * 3.5f;
        ctx.motion_target.max_speed_dps = 48.0f;
        ctx.halo_tint = {210, 212, 252};
        ctx.halo_intensity = 0.46f;

        ctx.event_timer_s -= dt;
        if (ctx.event_timer_s <= 0.0f && ctx.particles) {
            const float vx = (ctx.next_rand01() - 0.5f) * 34.0f;
            const float vy = -44.0f - ctx.next_rand01() * 32.0f;
            const float rad = 9.0f + ctx.next_rand01() * 14.0f;
            ctx.particles->spawn(cfg::kScreenCenter, 304.0f, vx, vy, rad, 3.2f,
                                 hal::Rgb565::from_rgb888(218, 232, 255), false, true);
            ctx.emit_sound(SoundCue::BubblePop);
            ctx.event_timer_s = 0.92f;
        }
    }

    void render(const ActivityContext& ctx, hal::IBlitter& b) const override {
        // Gentle shimmer arc hinting exhaled puff
        const float puff = std::fmod(ctx.local_time_s * 1.1f, 1.0f);
        if (puff < 0.35f) {
            const float a = (1.0f - puff / 0.35f) * 140.0f;
            b.draw_arc(cfg::kScreenCenter, 302.0f, 14.0f + puff * 28.0f, 2.2f, 0.0f, 6.283f,
                       hal::Rgb565::from_rgb888(240, 244, 255), static_cast<uint8_t>(a));
        }
    }
};

BubblesActivity g_bubbles;

}  // namespace

IActivity* get_activity_bubbles() { return &g_bubbles; }

}  // namespace pet
