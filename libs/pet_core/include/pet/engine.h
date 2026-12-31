#pragma once

#include <array>
#include <cstddef>
#include <cstdint>

#include "hal/sensor_source.h"
#include "pet/activity.h"
#include "pet/blitter_sw.h"
#include "pet/config.h"
#include "pet/dream_composer.h"
#include "pet/halo_light_mapper.h"
#include "pet/motion_mapper.h"
#include "pet/particle_pool.h"
#include "pet/sound_mapper.h"
#include "pet/telemetry.h"
#include "pet/types.h"

namespace pet {

class PetEngine {
public:
#ifdef ESP_PLATFORM
    explicit PetEngine(uint16_t* framebuffer);
#else
    explicit PetEngine(uint16_t* framebuffer = nullptr);
#endif

    void reset();
    void set_time_scale(float scale);
    float time_scale() const { return time_scale_; }

    void set_debug_overrides(const DebugOverrides& overrides);
    const DebugOverrides& debug_overrides() const { return overrides_; }

    // Explicit host triggers (also derivable from SensorFrame events)
    void wake_up();
    void force_sleep_now();
    void trigger_shake();
    void set_upside_down(bool upside_down);
    void trigger_easter_egg(EasterEggId egg);
    void set_audio_muted(bool muted) { sound_.set_muted(muted); }
    bool audio_muted() const { return sound_.muted(); }

    // Real-time zero-heap hot loop methods
    void tick(const hal::SensorFrame& sensor, float raw_dt_s);
    void render();
    void update_motion(const hal::SensorFrame& sensor, float dt_s);
    void update_lights(const hal::SensorFrame& sensor, float dt_s);
    std::size_t fill_audio_pcm(int16_t* out_samples, std::size_t count);

    // Accessors
    const uint16_t* framebuffer() const { return blitter_.framebuffer(); }
    hal::Rect consume_dirty_rect() { return blitter_.consume_dirty(); }
    const MotionOutput& motion_output() const { return motion_out_; }
    const HaloFrame& halo_frame() const { return halo_frame_; }
    const CreaturePose& pose() const { return pose_; }
    PetState state() const { return state_; }
    PetSnapshot snapshot() const;
    SoundCue last_sound_cue() const { return last_sound_cue_; }

    static void render_creature_sdf(hal::IBlitter& blitter, const CreaturePose& pose,
                                    float sim_time_s, float glow_scale = 1.0f);

private:
    struct SpringState {
        float x{0.0f};
        float v{0.0f};
        float step(float target, float k, float c, float dt);
        void reset(float val) { x = val; v = 0.0f; }
    };

    void update_state_machine(const hal::SensorFrame& sensor, float dt);
    void update_idle_activity(float dt);
    void update_interact(const hal::SensorFrame& sensor, float dt);
    void update_sleep_dream(const hal::SensorFrame& sensor, float dt);
    void update_phys_react(const hal::SensorFrame& sensor, float dt);
    void update_pose_springs(float dt);
    void update_blink(float dt);
    void apply_expression_preset(ExpressionId expr, CreaturePose& target) const;
    void emit_sound(SoundCue cue, float volume = 0.72f);
    void select_next_activity();
    void enter_sleep(bool instant_sleep = false);
    void pause_idle_activity();
    float rand01();

    SoftwareBlitter blitter_;
    ParticlePool<128> activity_particles_{};
    ParticlePool<128> fx_particles_{};
    DreamComposer dreams_{};
    MotionMapper motion_{};
    HaloLightMapper halo_{};
    SoundMapper sound_{};

    std::array<IActivity*, static_cast<std::size_t>(ActivityId::Count)> activities_{};
    ActivityContext activity_ctx_{};
    ActivityId current_activity_{ActivityId::StarCatch};
    bool activity_paused_{false};

    PetState state_{PetState::IdleLife};
    PhysReactKind phys_react_{PhysReactKind::None};
    InteractKind interact_{InteractKind::None};
    SleepPhase sleep_phase_{SleepPhase::None};
    EasterEggId easter_egg_{EasterEggId::None};

    MoodVector mood_{};
    CreaturePose pose_target_{};
    CreaturePose pose_{};
    MotionTarget motion_target_{};
    MotionOutput motion_out_{};
    HaloFrame halo_frame_{};
    DebugOverrides overrides_{};
    SoundCue last_sound_cue_{SoundCue::None};

    SpringState sp_gaze_x_{};
    SpringState sp_gaze_y_{};
    SpringState sp_eye_open_{};
    SpringState sp_squash_x_{};
    SpringState sp_squash_y_{};
    SpringState sp_smile_{};
    SpringState sp_blush_{};
    SpringState sp_tilt_{};
    SpringState sp_pupil_{};
    SpringState sp_brightness_{};

    uint32_t frame_index_{0};
    uint32_t rng_state_{0x2468ACE1u};
    float sim_time_s_{0.0f};
    float time_scale_{1.0f};
    float state_timer_s_{0.0f};
    float interact_timer_s_{0.0f};
    float egg_timer_s_{0.0f};
    float egg_cooldown_s_{cfg::kEasterEggCooldownS * 0.5f};
    float blink_timer_s_{2.8f};
    float blink_phase_s_{0.0f};
    bool blinking_{false};
    bool was_user_present_{false};
    bool was_upside_down_{false};
    bool last_touch_down_{false};
    float last_user_bearing_x_{0.0f};
    float last_ambient_lux_{180.0f};
    float purr_repeat_s_{0.0f};
    float twist_lookback_timer_s_{0.0f};
};

}  // namespace pet
