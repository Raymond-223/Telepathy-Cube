#include "pet/activity.h"

#include <algorithm>
#include <cmath>

namespace pet {

namespace {

class ReadActivity final : public IActivity {
public:
    ActivityId id() const override { return ActivityId::Read; }
    const char* name() const override { return "看书"; }
    float duration_s() const override { return 22.0f; }

    void on_enter(ActivityContext& ctx) override {
        ctx.progress = 0.0f;
        ctx.elapsed_s = 0.0f;
        ctx.event_timer_s = 4.2f;
        ctx.finished = false;
        ctx.halo_tint = {255, 198, 124};
        ctx.halo_intensity = 0.40f;
    }

    void update(ActivityContext& ctx, float dt) override {
        ctx.elapsed_s += dt;
        ctx.local_time_s += dt;
        ctx.progress = ctx.elapsed_s / duration_s();
        if (ctx.progress >= 1.0f) {
            ctx.progress = 1.0f;
            ctx.finished = true;
        }

        // Gentle left-to-right scanning across imaginary lines
        const float line_u = std::fmod(ctx.local_time_s * 0.55f, 1.0f);
        const float gx = -0.45f + line_u * 0.90f;

        ctx.pose_target.gaze_x = gx;
        ctx.pose_target.gaze_y = 0.34f;
        ctx.pose_target.eye_open = 0.92f;
        ctx.pose_target.smile = 0.36f;
        ctx.pose_target.head_tilt_rad = gx * 0.05f;
        ctx.pose_target.expression = ExpressionId::Focused;

        ctx.motion_target.yaw_deg = gx * 11.0f;
        ctx.motion_target.pitch_deg = 2.5f;
        ctx.motion_target.max_speed_dps = 30.0f;
        ctx.halo_tint = {255, 198, 124};
        ctx.halo_intensity = 0.38f;

        ctx.event_timer_s -= dt;
        if (ctx.event_timer_s <= 0.0f) {
            ctx.emit_sound(SoundCue::PageTurn);
            if (ctx.particles) {
                for (int i = 0; i < 4; ++i) {
                    ctx.particles->spawn(cfg::kScreenCenter, 396.0f,
                                         -26.0f - ctx.next_rand01() * 24.0f,
                                         -20.0f - ctx.next_rand01() * 14.0f,
                                         2.8f, 0.8f, hal::Rgb565::from_rgb888(255, 240, 208), true);
                }
            }
            ctx.event_timer_s = 4.4f;
        }
    }

    void render(const ActivityContext& ctx, hal::IBlitter& b) const override {
        // Minimalist open glowing book silhouette at lower margin
        const float page_lift = std::max(0.0f, std::sin(ctx.local_time_s * 1.42f)) * 1.0f;
        const hal::Rgb565 cover = hal::Rgb565::from_rgb888(186, 138, 86);
        const hal::Rgb565 page = hal::Rgb565::from_rgb888(248, 232, 200);

        b.blend_glow_circle(cfg::kScreenCenter, 408.0f, 18.0f, 88.0f, cover, 0.16f);
        b.fill_rounded_box(212.0f, 408.0f, 26.0f, 18.0f, 4.0f, cover, 220);
        b.fill_rounded_box(268.0f, 408.0f, 26.0f, 18.0f, 4.0f, cover, 220);
        b.fill_rounded_box(214.0f, 405.0f, 22.0f, 14.0f, 3.0f, page, 235);
        b.fill_rounded_box(266.0f, 405.0f - page_lift * 2.0f, 22.0f, 14.0f, 3.0f, page, 235);
        b.draw_capsule(cfg::kScreenCenter, 391.0f, cfg::kScreenCenter, 422.0f, 2.0f, cover, 225);
    }
};

ReadActivity g_read;

}  // namespace

IActivity* get_activity_read() { return &g_read; }

}  // namespace pet
