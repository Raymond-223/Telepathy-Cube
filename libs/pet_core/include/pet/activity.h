#pragma once

#include "hal/blitter.h"
#include "pet/particle_pool.h"
#include "pet/types.h"

namespace pet {

struct ActivityContext {
    float progress{0.0f};         // 0.0 .. 1.0 (preserved on interrupt/resume)
    float elapsed_s{0.0f};
    float local_time_s{0.0f};
    float event_timer_s{0.0f};
    uint32_t rng_state{0x13579BDFu};
    bool egg_triggered{false};
    bool finished{false};

    // Outputs written by each activity
    CreaturePose pose_target{};
    MotionTarget motion_target{};
    hal::Rgb8 halo_tint{255, 178, 86};
    float halo_intensity{0.42f};
    SoundCue pending_sound{SoundCue::None};
    ParticlePool<128>* particles{nullptr};

    float next_rand01() {
        uint32_t x = rng_state;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        rng_state = x;
        return static_cast<float>(x & 0x00FFFFFFu) / static_cast<float>(0x01000000u);
    }

    void emit_sound(SoundCue cue) { pending_sound = cue; }
};

class IActivity {
public:
    virtual ~IActivity() = default;

    virtual ActivityId id() const = 0;
    virtual const char* name() const = 0;
    virtual float duration_s() const = 0;

    virtual void on_enter(ActivityContext& ctx) = 0;
    virtual void on_pause(ActivityContext& ctx) { (void)ctx; }
    virtual void on_resume(ActivityContext& ctx) { (void)ctx; }
    virtual void update(ActivityContext& ctx, float dt) = 0;
    virtual void render(const ActivityContext& ctx, hal::IBlitter& blitter) const = 0;
};

}  // namespace pet
