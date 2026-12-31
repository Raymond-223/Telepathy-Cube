#include "pet/activity.h"

#include <algorithm>
#include <cmath>

namespace pet {

namespace {

class SculptActivity final : public IActivity {
public:
    ActivityId id() const override { return ActivityId::Sculpt; }
    const char* name() const override { return "雕刻"; }
    float duration_s() const override { return 18.0f; }

    void on_enter(ActivityContext& ctx) override {
        ctx.progress = 0.0f;
        ctx.elapsed_s = 0.0f;
        ctx.event_timer_s = 0.5f;
        ctx.finished = false;
        ctx.halo_tint = {246, 176, 98};
        ctx.halo_intensity = 0.44f;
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

        const float tap = std::sin(ctx.local_time_s * 5.2f);
        ctx.pose_target.gaze_x = std::sin(ctx.local_time_s * 0.7f) * 0.18f;
        ctx.pose_target.gaze_y = 0.44f;
        ctx.pose_target.eye_open = 0.88f;
        ctx.pose_target.smile = 0.25f + ctx.progress * 0.45f;
        ctx.pose_target.head_tilt_rad = std::sin(ctx.local_time_s * 1.1f) * 0.08f;
        ctx.pose_target.expression = (ctx.progress > 0.82f) ? ExpressionId::Happy : ExpressionId::Focused;

        ctx.motion_target.yaw_deg = std::sin(ctx.local_time_s * 0.75f) * 8.0f;
        ctx.motion_target.pitch_deg = 2.0f + tap * 2.5f;
        ctx.motion_target.max_speed_dps = 42.0f;
        ctx.halo_tint = {246, 176, 98};
        ctx.halo_intensity = 0.42f + 0.10f * std::max(0.0f, tap);

        ctx.event_timer_s -= dt;
        if (ctx.event_timer_s <= 0.0f && ctx.particles) {
            const float angle = (ctx.next_rand01() - 0.5f) * 2.4f;
            ctx.particles->spawn(cfg::kScreenCenter, 392.0f, std::sin(angle) * 62.0f, -45.0f - ctx.next_rand01() * 35.0f,
                                 3.0f, 0.85f, hal::Rgb565::from_rgb888(255, 224, 172), false);
            ctx.event_timer_s = 0.58f;
        }
    }

    void render(const ActivityContext& ctx, hal::IBlitter& b) const override {
        // Warm marble/amber block slowly transforming into a rounded orb sculpture
        const float p = ctx.progress;
        const hal::Rgb565 stone = hal::Rgb565::from_rgb888(214, 182, 134);
        const hal::Rgb565 glow = hal::Rgb565::from_rgb888(255, 198, 108);
        const float cr = 6.0f + p * 22.0f;
        b.blend_glow_circle(cfg::kScreenCenter, 404.0f, 8.0f, 52.0f, glow, 0.18f + p * 0.25f);
        b.fill_rounded_box(cfg::kScreenCenter, 404.0f, 28.0f - p * 4.0f, 24.0f, cr, stone, 215);
    }
};

SculptActivity g_sculpt;

}  // namespace

IActivity* get_activity_sculpt() { return &g_sculpt; }

}  // namespace pet
