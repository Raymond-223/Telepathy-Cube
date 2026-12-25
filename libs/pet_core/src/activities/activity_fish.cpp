#include "pet/activity.h"

#include <cmath>

namespace pet {

namespace {

class FishActivity final : public IActivity {
public:
    ActivityId id() const override { return ActivityId::Fish; }
    const char* name() const override { return "钓鱼"; }
    float duration_s() const override { return 20.0f; }

    void on_enter(ActivityContext& ctx) override {
        ctx.progress = 0.0f;
        ctx.elapsed_s = 0.0f;
        ctx.event_timer_s = 1.2f;
        ctx.egg_triggered = false;
        ctx.finished = false;
        ctx.halo_tint = {138, 198, 224};
        ctx.halo_intensity = 0.42f;
    }

    void update(ActivityContext& ctx, float dt) override {
        ctx.elapsed_s += dt;
        ctx.local_time_s += dt;
        ctx.progress = ctx.elapsed_s / duration_s();
        if (ctx.progress >= 1.0f) {
            ctx.progress = 1.0f;
            ctx.finished = true;
        }

        const bool bite = (ctx.progress > 0.65f && ctx.progress < 0.88f);
        const bool boot_egg = (ctx.egg_triggered && ctx.progress > 0.68f);

        ctx.pose_target.gaze_x = 0.36f;
        ctx.pose_target.gaze_y = bite ? 0.16f : 0.36f;
        ctx.pose_target.eye_open = bite ? 1.18f : 0.90f;
        ctx.pose_target.smile = boot_egg ? 0.0f : (bite ? 0.78f : 0.32f);
        ctx.pose_target.head_tilt_rad = boot_egg ? 0.24f : (bite ? -0.10f : 0.04f);
        ctx.pose_target.expression = boot_egg ? ExpressionId::Confused
                                              : (bite ? ExpressionId::Eureka : ExpressionId::Neutral);

        ctx.motion_target.yaw_deg = 14.0f + std::sin(ctx.local_time_s * 0.7f) * 6.0f;
        ctx.motion_target.pitch_deg = bite ? 15.0f : 3.5f;
        ctx.motion_target.max_speed_dps = bite ? 70.0f : 32.0f;
        ctx.halo_tint = boot_egg ? hal::Rgb8{255, 178, 94} : hal::Rgb8{138, 198, 224};
        ctx.halo_intensity = bite ? 0.60f : 0.40f;

        ctx.event_timer_s -= dt;
        if (bite && ctx.event_timer_s <= 0.0f) {
            ctx.emit_sound(boot_egg ? SoundCue::Confused : SoundCue::Splash);
            if (ctx.particles) {
                for (int i = 0; i < 6; ++i) {
                    const float vx = (ctx.next_rand01() - 0.5f) * 80.0f;
                    ctx.particles->spawn(368.0f, 396.0f, vx, -38.0f - ctx.next_rand01() * 28.0f,
                                         3.5f, 0.9f, hal::Rgb565::from_rgb888(186, 232, 248), true);
                }
            }
            ctx.event_timer_s = 1.8f;
        }
    }

    void render(const ActivityContext& ctx, hal::IBlitter& b) const override {
        const float bob = std::sin(ctx.local_time_s * 2.4f) * 4.0f;
        const bool bite = (ctx.progress > 0.65f && ctx.progress < 0.88f);
        const float lift = bite ? 34.0f : 0.0f;
        const hal::Rgb565 rod = hal::Rgb565::from_rgb888(212, 186, 138);
        const hal::Rgb565 line = hal::Rgb565::from_rgb888(224, 238, 248);
        const hal::Rgb565 ripple = hal::Rgb565::from_rgb888(138, 204, 228);

        // Minimalist fishing rod + bobber + water ripple
        b.draw_capsule(294.0f, 434.0f, 368.0f, 318.0f - lift * 0.4f, 2.8f, rod, 225);
        b.draw_capsule(368.0f, 318.0f - lift * 0.4f, 368.0f, 394.0f + bob - lift, 1.2f, line, 195);
        b.draw_arc(368.0f, 404.0f, 18.0f + std::fmod(ctx.local_time_s * 12.0f, 14.0f), 2.0f, 0.0f, 6.283f, ripple, 110);

        if (ctx.egg_triggered && ctx.progress > 0.68f) {
            // Comical old boot silhouette easter egg
            const hal::Rgb565 boot = hal::Rgb565::from_rgb888(168, 128, 92);
            b.fill_rounded_box(368.0f, 368.0f, 9.0f, 14.0f, 3.0f, boot, 235);
            b.fill_rounded_box(378.0f, 378.0f, 14.0f, 7.0f, 4.0f, boot, 235);
        } else {
            b.fill_circle(368.0f, 394.0f + bob - lift, 6.0f, hal::Rgb565::from_rgb888(255, 168, 112), 240);
        }
    }
};

FishActivity g_fish;

}  // namespace

IActivity* get_activity_fish() { return &g_fish; }

}  // namespace pet
