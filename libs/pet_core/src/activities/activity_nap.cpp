#include "pet/activity.h"

#include <cmath>

namespace pet {

namespace {

class NapActivity final : public IActivity {
public:
    ActivityId id() const override { return ActivityId::Nap; }
    const char* name() const override { return "打盹"; }
    float duration_s() const override { return 18.0f; }

    void on_enter(ActivityContext& ctx) override {
        ctx.progress = 0.0f;
        ctx.elapsed_s = 0.0f;
        ctx.event_timer_s = 1.6f;
        ctx.finished = false;
        ctx.halo_tint = {255, 160, 78};
        ctx.halo_intensity = 0.28f;
    }

    void update(ActivityContext& ctx, float dt) override {
        ctx.elapsed_s += dt;
        ctx.local_time_s += dt;
        ctx.progress = ctx.elapsed_s / duration_s();
        if (ctx.progress >= 1.0f) {
            ctx.progress = 1.0f;
            ctx.finished = true;
        }

        // Cute drowsy micro-nod then perk slightly back up
        const float cycle = std::fmod(ctx.local_time_s, 4.5f);
        const bool nod_drop = (cycle < 3.2f);
        const float droop = nod_drop ? (cycle / 3.2f) : (1.0f - (cycle - 3.2f) / 1.3f);

        ctx.pose_target.gaze_x = 0.0f;
        ctx.pose_target.gaze_y = 0.14f + droop * 0.22f;
        ctx.pose_target.eye_open = 0.56f - droop * 0.36f;
        ctx.pose_target.smile = 0.22f;
        ctx.pose_target.head_tilt_rad = droop * 0.10f;
        ctx.pose_target.expression = ExpressionId::Sleepy;
        ctx.pose_target.brightness = 0.85f;

        ctx.motion_target.yaw_deg = 0.0f;
        ctx.motion_target.pitch_deg = 5.0f - droop * 9.5f;
        ctx.motion_target.max_speed_dps = 24.0f;
        ctx.halo_tint = {255, 158, 72};
        ctx.halo_intensity = 0.28f - droop * 0.06f;

        ctx.event_timer_s -= dt;
        if (ctx.event_timer_s <= 0.0f && ctx.particles) {
            ctx.particles->spawn(334.0f, 152.0f, 10.0f, -24.0f, 4.0f, 2.2f,
                                 hal::Rgb565::from_rgb888(255, 214, 150), true);
            ctx.event_timer_s = 2.1f;
        }
    }

    void render(const ActivityContext& ctx, hal::IBlitter& b) const override {
        // Floating soft golden "Z" glyph drifting gently upward
        const float t = std::fmod(ctx.local_time_s * 0.35f, 1.0f);
        const float x = 338.0f + std::sin(t * 6.283f) * 8.0f;
        const float y = 165.0f - t * 65.0f;
        const uint8_t a = static_cast<uint8_t>(std::sin(t * 3.14159f) * 185.0f);
        const hal::Rgb565 c = hal::Rgb565::from_rgb888(255, 224, 166);
        b.draw_capsule(x - 8.0f, y - 8.0f, x + 8.0f, y - 8.0f, 2.2f, c, a);
        b.draw_capsule(x + 8.0f, y - 8.0f, x - 8.0f, y + 8.0f, 2.2f, c, a);
        b.draw_capsule(x - 8.0f, y + 8.0f, x + 8.0f, y + 8.0f, 2.2f, c, a);
    }
};

NapActivity g_nap;

}  // namespace

IActivity* get_activity_nap() { return &g_nap; }

}  // namespace pet
