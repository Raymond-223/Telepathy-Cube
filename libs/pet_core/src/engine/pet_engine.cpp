#include "pet/engine.h"

#include <algorithm>
#include <cmath>

#include "activities/activity_registry.h"

namespace pet {

namespace {

inline float clampf(float v, float lo, float hi) {
    return (v < lo) ? lo : ((v > hi) ? hi : v);
}

}  // namespace

float PetEngine::SpringState::step(float target, float k, float c, float dt) {
    // Semi-implicit Euler integration of 2nd-order ODE: a = k * (target - x) - c * v
    const float accel = k * (target - x) - c * v;
    v += accel * dt;
    x += v * dt;
    return x;
}

PetEngine::PetEngine(uint16_t* framebuffer) : blitter_(framebuffer) {
    activities_ = create_activity_table();
    reset();
}

void PetEngine::reset() {
    blitter_.clear(hal::Rgb565(0));
    activity_particles_.clear();
    fx_particles_.clear();
    dreams_.reset(DreamId::StarrySky);
    motion_.reset();
    halo_.reset();
    sound_.reset();

    state_ = PetState::IdleLife;
    phys_react_ = PhysReactKind::None;
    interact_ = InteractKind::None;
    sleep_phase_ = SleepPhase::None;
    easter_egg_ = EasterEggId::None;

    mood_ = MoodVector{0.65f, 0.35f, 0.88f};
    pose_target_ = CreaturePose{};
    pose_ = CreaturePose{};
    motion_target_ = MotionTarget{};
    motion_out_ = MotionOutput{};
    halo_frame_ = HaloFrame{};
    overrides_ = DebugOverrides{};
    last_sound_cue_ = SoundCue::None;

    sp_gaze_x_.reset(0.0f);
    sp_gaze_y_.reset(0.0f);
    sp_eye_open_.reset(1.0f);
    sp_squash_x_.reset(1.0f);
    sp_squash_y_.reset(1.0f);
    sp_smile_.reset(0.35f);
    sp_blush_.reset(0.0f);
    sp_tilt_.reset(0.0f);
    sp_pupil_.reset(1.0f);
    sp_brightness_.reset(1.0f);

    frame_index_ = 0;
    sim_time_s_ = 0.0f;
    time_scale_ = 1.0f;
    state_timer_s_ = 0.0f;
    interact_timer_s_ = 0.0f;
    egg_timer_s_ = 0.0f;
    egg_cooldown_s_ = cfg::kEasterEggCooldownS * 0.5f;
    blink_timer_s_ = 2.6f;
    blink_phase_s_ = 0.0f;
    blinking_ = false;
    was_user_present_ = false;
    was_upside_down_ = false;
    last_touch_down_ = false;
    last_user_bearing_x_ = 0.0f;
    last_ambient_lux_ = 180.0f;
    purr_repeat_s_ = 0.0f;
    twist_lookback_timer_s_ = 0.0f;

    current_activity_ = ActivityId::StarCatch;
    activity_paused_ = false;
    activity_ctx_ = ActivityContext{};
    activity_ctx_.particles = &activity_particles_;
    activities_[static_cast<std::size_t>(current_activity_)]->on_enter(activity_ctx_);
}

float PetEngine::rand01() {
    uint32_t x = rng_state_;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    rng_state_ = x;
    return static_cast<float>(x & 0x00FFFFFFu) / static_cast<float>(0x01000000u);
}

void PetEngine::set_time_scale(float scale) {
    time_scale_ = clampf(scale, 0.1f, 30.0f);
}

void PetEngine::set_debug_overrides(const DebugOverrides& overrides) {
    const bool dream_changed = overrides.force_dream &&
                               (!overrides_.force_dream || overrides.dream != overrides_.dream);
    const bool act_changed = overrides.force_activity &&
                             (!overrides_.force_activity || overrides.activity != overrides_.activity);
    overrides_ = overrides;

    if (dream_changed && state_ != PetState::PhysReact) {
        pause_idle_activity();
        state_ = PetState::Dream;
        sleep_phase_ = SleepPhase::Sleeping;
        state_timer_s_ = 0.0f;
        dreams_.transition_to(overrides_.dream, cfg::kDreamFadeDurationS);
    }
    if (act_changed && state_ != PetState::PhysReact) {
        state_ = PetState::IdleLife;
        sleep_phase_ = SleepPhase::None;
        interact_ = InteractKind::None;
        current_activity_ = overrides_.activity;
        activity_paused_ = false;
        activity_particles_.clear();
        activity_ctx_.particles = &activity_particles_;
        activities_[static_cast<std::size_t>(current_activity_)]->on_enter(activity_ctx_);
    }
}

void PetEngine::wake_up() {
    if (state_ == PetState::Sleep || state_ == PetState::Dream) {
        state_ = PetState::Interact;
        sleep_phase_ = SleepPhase::None;
        interact_ = InteractKind::GreetApproach;
        interact_timer_s_ = 2.0f;
        mood_.energy = std::max(mood_.energy, 0.45f);
        emit_sound(SoundCue::Greet, 0.68f);
    }
}

void PetEngine::force_sleep_now() {
    if (state_ != PetState::PhysReact) {
        enter_sleep(false);
    }
}

void PetEngine::trigger_shake() {
    pause_idle_activity();
    state_ = PetState::PhysReact;
    phys_react_ = PhysReactKind::ShakeDizzy;
    state_timer_s_ = cfg::kShakeDizzyDurationS;
    sleep_phase_ = SleepPhase::None;
    interact_ = InteractKind::None;
    emit_sound(SoundCue::Dizzy, 0.78f);
    sp_squash_x_.v += 2.2f;
    sp_squash_y_.v -= 2.2f;
}

void PetEngine::set_upside_down(bool upside_down) {
    if (upside_down && !was_upside_down_) {
        pause_idle_activity();
        state_ = PetState::PhysReact;
        phys_react_ = PhysReactKind::UpsideDownPanic;
        state_timer_s_ = 0.0f;
        sleep_phase_ = SleepPhase::None;
        interact_ = InteractKind::None;
        emit_sound(SoundCue::Panic, 0.75f);
    } else if (!upside_down && was_upside_down_) {
        state_ = PetState::PhysReact;
        phys_react_ = PhysReactKind::RightedRelief;
        state_timer_s_ = cfg::kRightedReliefDurationS;
        emit_sound(SoundCue::Relief, 0.65f);
    }
    was_upside_down_ = upside_down;
}

void PetEngine::trigger_easter_egg(EasterEggId egg) {
    easter_egg_ = egg;
    egg_cooldown_s_ = cfg::kEasterEggCooldownS;
    if (egg == EasterEggId::PeekCaught) {
        egg_timer_s_ = 2.2f;
        emit_sound(SoundCue::Whistle, 0.55f);
    } else if (egg == EasterEggId::Eureka) {
        egg_timer_s_ = 2.4f;
        emit_sound(SoundCue::Eureka, 0.68f);
        sp_squash_y_.v += 2.0f;
    } else if (egg == EasterEggId::FishingOldBoot) {
        egg_timer_s_ = 3.0f;
        activity_ctx_.egg_triggered = true;
        emit_sound(SoundCue::Confused, 0.68f);
    }
}

void PetEngine::emit_sound(SoundCue cue, float volume) {
    if (cue == SoundCue::None) return;
    last_sound_cue_ = cue;
    sound_.trigger(cue, volume);
}

void PetEngine::pause_idle_activity() {
    if (state_ == PetState::IdleLife && !activity_paused_) {
        activities_[static_cast<std::size_t>(current_activity_)]->on_pause(activity_ctx_);
        activity_paused_ = true;
    }
}

void PetEngine::enter_sleep(bool instant_sleep) {
    pause_idle_activity();
    state_ = PetState::Sleep;
    sleep_phase_ = instant_sleep ? SleepPhase::Sleeping : SleepPhase::Yawning;
    state_timer_s_ = 0.0f;
    interact_ = InteractKind::None;
    if (!instant_sleep) {
        emit_sound(SoundCue::Yawn, 0.68f);
    }
}

void PetEngine::select_next_activity() {
    const std::size_t count = static_cast<std::size_t>(ActivityId::Count);
    const std::size_t next = (static_cast<std::size_t>(current_activity_) + 1 +
                              static_cast<std::size_t>(rand01() * 2.0f)) % count;
    current_activity_ = static_cast<ActivityId>(next);
    activity_paused_ = false;
    activity_particles_.clear();
    activity_ctx_.particles = &activity_particles_;
    activities_[next]->on_enter(activity_ctx_);
}

void PetEngine::apply_expression_preset(ExpressionId expr, CreaturePose& target) const {
    target.expression = expr;
    switch (expr) {
        case ExpressionId::Neutral:
            target.eye_open = 1.0f; target.smile = 0.36f; target.blush = 0.08f; break;
        case ExpressionId::Happy:
            target.eye_open = 1.0f; target.smile = 0.92f; target.blush = 0.56f; break;
        case ExpressionId::ContentSquint:
            target.eye_open = 0.45f; target.smile = 0.88f; target.blush = 0.72f; break;
        case ExpressionId::Curious:
            target.eye_open = 1.15f; target.smile = 0.42f; target.blush = 0.14f; break;
        case ExpressionId::Sleepy:
            target.eye_open = 0.46f; target.smile = 0.18f; target.brightness = 0.80f; break;
        case ExpressionId::Yawn:
            target.eye_open = 0.25f; target.smile = 0.0f; target.brightness = 0.84f; break;
        case ExpressionId::ClosedSleep:
            target.eye_open = 0.0f; target.smile = 0.24f; target.brightness = 0.65f; break;
        case ExpressionId::Dizzy:
            target.eye_open = 1.0f; target.smile = -0.25f; target.blush = 0.35f; break;
        case ExpressionId::Panic:
            target.eye_open = 1.24f; target.smile = -0.45f; target.pupil_scale = 0.65f; break;
        case ExpressionId::Relief:
            target.eye_open = 0.78f; target.smile = 0.62f; target.blush = 0.30f; break;
        case ExpressionId::Confused:
            target.eye_open = 0.95f; target.smile = -0.10f; target.head_tilt_rad = 0.22f; break;
        case ExpressionId::Shy:
            target.eye_open = 0.85f; target.smile = 0.52f; target.blush = 0.78f; break;
        case ExpressionId::Eureka:
            target.eye_open = 1.20f; target.smile = 0.75f; target.blush = 0.40f; break;
        case ExpressionId::Playful:
            target.eye_open = 1.08f; target.smile = 0.72f; target.blush = 0.38f; break;
        case ExpressionId::Focused:
            target.eye_open = 0.90f; target.smile = 0.28f; target.blush = 0.06f; break;
        case ExpressionId::Whistle:
            target.eye_open = 0.88f; target.smile = 0.15f; target.blush = 0.24f; break;
        case ExpressionId::Count:
            break;
    }
}

void PetEngine::update_state_machine(const hal::SensorFrame& sensor, float dt) {
    last_ambient_lux_ = overrides_.manual_ambient_lux ? overrides_.ambient_lux : sensor.ambient_lux;
    last_user_bearing_x_ = sensor.user_bearing_x;
    motion_target_ = MotionTarget{};

    // 1. HARD PRIORITY 3: PhysReact (always preempts Sleep/Dream/Interact/IdleLife)
    if (sensor.shake_event) {
        trigger_shake();
    } else if (sensor.upside_down) {
        set_upside_down(true);
    } else if (sensor.righted_event && was_upside_down_) {
        set_upside_down(false);
    } else if (!sensor.upside_down && was_upside_down_) {
        set_upside_down(false);
    }

    if (state_ == PetState::PhysReact) {
        update_phys_react(sensor, dt);
        last_touch_down_ = sensor.touch_down;
        was_user_present_ = sensor.user_present;
        return;
    }

    // A debug dream selected during a physical reaction takes effect only
    // after the higher-priority reaction ends.
    if (overrides_.force_dream && state_ != PetState::Dream) {
        pause_idle_activity();
        state_ = PetState::Dream;
        sleep_phase_ = SleepPhase::Sleeping;
        dreams_.transition_to(overrides_.dream, cfg::kDreamFadeDurationS);
    }

    // Check head-twist force event from MotionMapper (preceding frame)
    if (motion_out_.head_twist_triggered) {
        if (state_ == PetState::IdleLife && !activity_paused_) {
            activities_[static_cast<std::size_t>(current_activity_)]->on_pause(activity_ctx_);
            activity_paused_ = true;
        }
        // Only preempt if current priority <= Interact (Sleep/Dream hard priority respected!)
        if (state_priority(state_) <= state_priority(PetState::Interact)) {
            state_ = PetState::Interact;
            interact_ = InteractKind::HeadTwistYield;
            interact_timer_s_ = 2.0f;
            emit_sound(SoundCue::Confused, 0.70f);
        }
    } else if (motion_out_.head_twist_released && state_ == PetState::Interact &&
               interact_ == InteractKind::HeadTwistYield) {
        interact_ = InteractKind::HeadTwistLookback;
        twist_lookback_timer_s_ = 1.6f;
        emit_sound(SoundCue::Chirp, 0.55f);
    }

    // 2. HARD PRIORITY 2: Sleep / Dream (deterministic transition: Sleep 30s -> 100% Dream!)
    if (state_ == PetState::Sleep || state_ == PetState::Dream) {
        // Waking condition: room turns bright again (unless debug forces dream)
        if (!overrides_.force_dream && last_ambient_lux_ >= cfg::kBrightWakeLuxThreshold &&
            mood_.energy > 0.25f) {
            wake_up();
        } else {
            // Cozy stir on gentle pet without breaking Sleep/Dream priority
            if (sensor.touch_tap_pulse || (sensor.touch_down && !last_touch_down_)) {
                emit_sound(SoundCue::Purr, 0.42f);
                mood_.valence = std::min(1.0f, mood_.valence + 0.05f);
            }
            update_sleep_dream(sensor, dt);
            last_touch_down_ = sensor.touch_down;
            was_user_present_ = sensor.user_present;
            return;
        }
    }

    // Auto enter Sleep when dark OR exhausted
    if (!overrides_.force_activity &&
        (last_ambient_lux_ < cfg::kDarkLuxThreshold || mood_.energy <= cfg::kExhaustedEnergyThreshold)) {
        enter_sleep(false);
        update_sleep_dream(sensor, dt);
        last_touch_down_ = sensor.touch_down;
        was_user_present_ = sensor.user_present;
        return;
    }

    // 3. PRIORITY 1: Interact (touch pat/stroke, user approach greeting, head twist)
    const bool new_approach = sensor.user_present && !was_user_present_;
    if (sensor.touch_tap_pulse || sensor.touch_down) {
        if (state_ == PetState::IdleLife && !activity_paused_) {
            activities_[static_cast<std::size_t>(current_activity_)]->on_pause(activity_ctx_);
            activity_paused_ = true;
        }
        state_ = PetState::Interact;
        interact_ = (sensor.touch_hold_s > 0.35f) ? InteractKind::PetStroke : InteractKind::PetPat;
        interact_timer_s_ = 1.6f;
        if (!last_touch_down_ || sensor.touch_tap_pulse) {
            emit_sound(SoundCue::Purr, 0.72f);
            sp_squash_x_.v += 1.6f;
            sp_squash_y_.v -= 1.4f;
        }
    } else if (new_approach && state_ == PetState::IdleLife) {
        if (!activity_paused_) {
            activities_[static_cast<std::size_t>(current_activity_)]->on_pause(activity_ctx_);
            activity_paused_ = true;
        }
        // Check PeekCaught easter egg!
        if (egg_cooldown_s_ <= 0.0f && current_activity_ == ActivityId::Daydream) {
            trigger_easter_egg(EasterEggId::PeekCaught);
        }
        state_ = PetState::Interact;
        interact_ = InteractKind::GreetApproach;
        interact_timer_s_ = 2.0f;
        emit_sound(SoundCue::Greet, 0.65f);
    }

    last_touch_down_ = sensor.touch_down;
    was_user_present_ = sensor.user_present;

    if (state_ == PetState::Interact) {
        update_interact(sensor, dt);
        return;
    }

    // 4. PRIORITY 0: IdleLife (9 autonomous activities + random cooldown easter eggs)
    update_idle_activity(dt);
}

void PetEngine::update_phys_react(const hal::SensorFrame& sensor, float dt) {
    (void)sensor;
    pose_target_ = CreaturePose{};
    mood_.arousal = std::min(1.0f, mood_.arousal + dt * 0.4f);

    if (phys_react_ == PhysReactKind::ShakeDizzy) {
        state_timer_s_ -= dt;
        pose_target_.expression = ExpressionId::Dizzy;
        pose_target_.dizzy_phase = sim_time_s_ * 7.5f;
        pose_target_.head_tilt_rad = std::sin(sim_time_s_ * 9.0f) * 0.28f;
        pose_target_.gaze_x = std::sin(sim_time_s_ * 6.5f) * 0.18f;
        pose_target_.blush = 0.38f;
        motion_target_.yaw_deg = std::sin(sim_time_s_ * 7.0f) * 18.0f;
        motion_target_.pitch_deg = 2.0f + std::cos(sim_time_s_ * 5.0f) * 6.0f;
        motion_target_.max_speed_dps = 95.0f;
        if (state_timer_s_ <= 0.0f) {
            phys_react_ = PhysReactKind::RightedRelief;
            state_timer_s_ = cfg::kRightedReliefDurationS;
            emit_sound(SoundCue::Relief, 0.58f);
        }
    } else if (phys_react_ == PhysReactKind::UpsideDownPanic) {
        pose_target_.expression = ExpressionId::Panic;
        apply_expression_preset(ExpressionId::Panic, pose_target_);
        pose_target_.gaze_x = std::sin(sim_time_s_ * 14.0f) * 0.25f;
        pose_target_.gaze_y = -0.35f;
        motion_target_.yaw_deg = std::sin(sim_time_s_ * 10.0f) * 15.0f;
        motion_target_.pitch_deg = -6.0f;
        motion_target_.max_speed_dps = 105.0f;
    } else {
        // RightedRelief
        state_timer_s_ -= dt;
        apply_expression_preset(ExpressionId::Relief, pose_target_);
        motion_target_.yaw_deg = 0.0f;
        motion_target_.pitch_deg = cfg::kCompanionPitchDeg;
        motion_target_.max_speed_dps = 48.0f;
        if (state_timer_s_ <= 0.0f) {
            phys_react_ = PhysReactKind::None;
            state_ = PetState::IdleLife;
            if (activity_paused_) {
                activities_[static_cast<std::size_t>(current_activity_)]->on_resume(activity_ctx_);
                activity_paused_ = false;
            }
        }
    }
}

void PetEngine::update_interact(const hal::SensorFrame& sensor, float dt) {
    pose_target_ = CreaturePose{};
    mood_.valence = std::min(1.0f, mood_.valence + dt * 0.14f);

    if (interact_ == InteractKind::PetPat || interact_ == InteractKind::PetStroke) {
        apply_expression_preset(ExpressionId::ContentSquint, pose_target_);
        pose_target_.head_tilt_rad = std::sin(sim_time_s_ * 3.2f) * 0.08f;
        pose_target_.brightness = 1.12f;
        motion_target_.yaw_deg = sensor.user_bearing_x * 22.0f;
        motion_target_.pitch_deg = cfg::kPetNuzzlePitchDeg + std::sin(sim_time_s_ * 2.8f) * 1.8f;
        motion_target_.max_speed_dps = 62.0f;

        if (sensor.touch_down) {
            interact_timer_s_ = 1.4f;
            purr_repeat_s_ -= dt;
            if (purr_repeat_s_ <= 0.0f) {
                emit_sound(SoundCue::Purr, 0.58f);
                purr_repeat_s_ = 1.35f;
                fx_particles_.spawn(cfg::kScreenCenter + (rand01() - 0.5f) * 140.0f, 110.0f,
                                    (rand01() - 0.5f) * 22.0f, -26.0f, 5.0f, 1.4f,
                                    hal::Rgb565::from_rgb888(255, 206, 128), true);
            }
        } else {
            interact_timer_s_ -= dt;
        }
    } else if (interact_ == InteractKind::HeadTwistYield) {
        apply_expression_preset(ExpressionId::Confused, pose_target_);
        pose_target_.blush = 0.45f;
        pose_target_.gaze_x = clampf(motion_out_.commanded_yaw_deg / 60.0f, -0.7f, 0.7f);
        motion_target_.compliant = true;
        interact_timer_s_ -= dt;
    } else if (interact_ == InteractKind::HeadTwistLookback) {
        apply_expression_preset(ExpressionId::Shy, pose_target_);
        pose_target_.gaze_x = sensor.user_bearing_x * 0.5f;
        motion_target_.compliant = false;
        motion_target_.yaw_deg = sensor.user_bearing_x * 24.0f;
        motion_target_.pitch_deg = cfg::kCompanionPitchDeg + 4.0f;
        motion_target_.max_speed_dps = 42.0f;
        twist_lookback_timer_s_ -= dt;
        if (twist_lookback_timer_s_ <= 0.0f) interact_timer_s_ = 0.0f;
    } else {
        // GreetApproach
        apply_expression_preset(ExpressionId::Happy, pose_target_);
        pose_target_.gaze_x = clampf(sensor.user_bearing_x, -0.75f, 0.75f);
        pose_target_.gaze_y = clampf(-sensor.user_bearing_y * 0.5f, -0.4f, 0.4f);
        motion_target_.yaw_deg = sensor.user_bearing_x * 38.0f;
        motion_target_.pitch_deg = cfg::kCompanionPitchDeg + 6.5f;
        motion_target_.max_speed_dps = 68.0f;
        interact_timer_s_ -= dt;
    }

    if (interact_timer_s_ <= 0.0f && !sensor.touch_down && !motion_out_.compliance_active) {
        interact_ = InteractKind::None;
        state_ = PetState::IdleLife;
        if (activity_paused_) {
            activities_[static_cast<std::size_t>(current_activity_)]->on_resume(activity_ctx_);
            activity_paused_ = false;
        }
    }
}

void PetEngine::update_sleep_dream(const hal::SensorFrame& sensor, float dt) {
    (void)sensor;
    state_timer_s_ += dt;
    mood_.energy = std::min(1.0f, mood_.energy + cfg::kEnergyRecoverSleepPerS * dt);
    mood_.arousal = std::max(0.08f, mood_.arousal - dt * 0.08f);

    if (state_ == PetState::Sleep) {
        if (sleep_phase_ == SleepPhase::Yawning) {
            apply_expression_preset(ExpressionId::Yawn, pose_target_);
            motion_target_.yaw_deg = 0.0f;
            const float u = clampf(state_timer_s_ / cfg::kYawnDurationS, 0.0f, 1.0f);
            motion_target_.pitch_deg = cfg::kCompanionPitchDeg +
                                       (cfg::kSleepDroopPitchDeg - cfg::kCompanionPitchDeg) * u;
            motion_target_.max_speed_dps = 24.0f;
            if (state_timer_s_ >= cfg::kYawnDurationS) {
                sleep_phase_ = SleepPhase::Sleeping;
                state_timer_s_ = 0.0f;
            }
        } else {
            apply_expression_preset(ExpressionId::ClosedSleep, pose_target_);
            motion_target_.yaw_deg = 0.0f;
            motion_target_.pitch_deg = cfg::kSleepDroopPitchDeg;
            motion_target_.max_speed_dps = 18.0f;
            motion_target_.allow_torque_release = true;
            // DETERMINISTIC: After cfg::kSleepBeforeDreamS (default 30s), 100% enter dynamic Dream!
            if (state_timer_s_ >= cfg::kSleepBeforeDreamS) {
                state_ = PetState::Dream;
                state_timer_s_ = 0.0f;
                dreams_.transition_to(overrides_.force_dream ? overrides_.dream : dreams_.current_dream(),
                                      cfg::kDreamFadeDurationS);
            }
        }
    } else {
        // PetState::Dream
        apply_expression_preset(ExpressionId::ClosedSleep, pose_target_);
        motion_target_.yaw_deg = 0.0f;
        motion_target_.pitch_deg = cfg::kSleepDroopPitchDeg;
        motion_target_.max_speed_dps = 14.0f;
        motion_target_.allow_torque_release = true;
        dreams_.update(dt, cfg::kDreamCycleDurationS, !overrides_.force_dream);
    }
}

void PetEngine::update_idle_activity(float dt) {
    mood_.energy = std::max(0.0f, mood_.energy - cfg::kEnergyDrainPerS * dt);
    egg_cooldown_s_ = std::max(0.0f, egg_cooldown_s_ - dt);

    IActivity* act = activities_[static_cast<std::size_t>(current_activity_)];
    activity_ctx_.pending_sound = SoundCue::None;
    activity_ctx_.particles = &activity_particles_;
    act->update(activity_ctx_, dt);

    if (activity_ctx_.pending_sound != SoundCue::None) {
        emit_sound(activity_ctx_.pending_sound, 0.56f);
    }

    pose_target_ = activity_ctx_.pose_target;
    motion_target_ = activity_ctx_.motion_target;

    // Cooldown-gated autonomous easter eggs
    if (egg_cooldown_s_ <= 0.0f && easter_egg_ == EasterEggId::None) {
        const float roll = rand01();
        if (current_activity_ == ActivityId::Fish && activity_ctx_.progress > 0.45f &&
            activity_ctx_.progress < 0.65f && roll < dt * 0.35f) {
            trigger_easter_egg(EasterEggId::FishingOldBoot);
        } else if (roll < dt * 0.045f) {
            trigger_easter_egg(EasterEggId::Eureka);
        }
    }

    if (easter_egg_ != EasterEggId::None) {
        egg_timer_s_ -= dt;
        if (easter_egg_ == EasterEggId::Eureka) {
            apply_expression_preset(ExpressionId::Eureka, pose_target_);
            motion_target_.pitch_deg = 15.0f;
        } else if (easter_egg_ == EasterEggId::PeekCaught) {
            apply_expression_preset(ExpressionId::Whistle, pose_target_);
            motion_target_.yaw_deg = 0.0f;
            motion_target_.pitch_deg = 8.0f;
        }
        if (egg_timer_s_ <= 0.0f) {
            easter_egg_ = EasterEggId::None;
        }
    }

    if (activity_ctx_.finished && !overrides_.force_activity) {
        select_next_activity();
    } else if (activity_ctx_.finished && overrides_.force_activity) {
        act->on_enter(activity_ctx_);
    }
}

void PetEngine::update_blink(float dt) {
    if (pose_target_.expression == ExpressionId::ClosedSleep ||
        pose_target_.expression == ExpressionId::ContentSquint ||
        pose_target_.expression == ExpressionId::Dizzy) {
        blinking_ = false;
        return;
    }

    if (blinking_) {
        blink_phase_s_ += dt;
        if (blink_phase_s_ >= 0.19f) {
            blinking_ = false;
            blink_timer_s_ = 2.6f + rand01() * 3.4f;
        }
    } else {
        blink_timer_s_ -= dt;
        if (blink_timer_s_ <= 0.0f) {
            blinking_ = true;
            blink_phase_s_ = 0.0f;
        }
    }
}

void PetEngine::update_pose_springs(float dt) {
    if (overrides_.force_expression) {
        apply_expression_preset(overrides_.expression, pose_target_);
    }

    update_blink(dt);
    float target_open = pose_target_.eye_open;
    if (blinking_) {
        const float u = blink_phase_s_ / 0.19f;
        const float shut = std::sin(u * 3.14159265f);
        target_open *= (1.0f - shut * 0.94f);
    }

    pose_.gaze_x = sp_gaze_x_.step(pose_target_.gaze_x, cfg::kGazeSpringK, cfg::kGazeSpringC, dt);
    pose_.gaze_y = sp_gaze_y_.step(pose_target_.gaze_y, cfg::kGazeSpringK, cfg::kGazeSpringC, dt);
    pose_.eye_open = sp_eye_open_.step(target_open, cfg::kPoseSpringK * 1.4f, cfg::kPoseSpringC * 1.1f, dt);
    pose_.squash_x = sp_squash_x_.step(pose_target_.squash_x, cfg::kSquashSpringK, cfg::kSquashSpringC, dt);
    pose_.squash_y = sp_squash_y_.step(pose_target_.squash_y, cfg::kSquashSpringK, cfg::kSquashSpringC, dt);
    pose_.smile = sp_smile_.step(pose_target_.smile, cfg::kPoseSpringK, cfg::kPoseSpringC, dt);
    pose_.blush = sp_blush_.step(pose_target_.blush, cfg::kPoseSpringK * 0.7f, cfg::kPoseSpringC, dt);
    pose_.head_tilt_rad = sp_tilt_.step(pose_target_.head_tilt_rad, cfg::kPoseSpringK, cfg::kPoseSpringC, dt);
    pose_.pupil_scale = sp_pupil_.step(pose_target_.pupil_scale, cfg::kPoseSpringK, cfg::kPoseSpringC, dt);
    pose_.brightness = sp_brightness_.step(pose_target_.brightness, cfg::kPoseSpringK * 0.5f, cfg::kPoseSpringC, dt);
    pose_.dizzy_phase = pose_target_.dizzy_phase;
    pose_.expression = pose_target_.expression;
}

void PetEngine::tick(const hal::SensorFrame& sensor, float raw_dt_s) {
    // Preserve 30x at 60 Hz but discard excess backlog after a long stall.
    const float scaled_total = clampf(clampf(raw_dt_s, 0.0f, 0.5f) * time_scale_, 0.0f, 0.5f);
    // Sub-step cleanly when accelerated (1x..30x) so springs & ODEs stay unconditionally stable
    const int substeps = std::max(1, static_cast<int>(std::ceil(scaled_total / 0.02f)));
    const float sub_dt = scaled_total / static_cast<float>(substeps);

    hal::SensorFrame frame = sensor;
    for (int i = 0; i < substeps; ++i) {
        sim_time_s_ += sub_dt;
        update_state_machine(frame, sub_dt);
        update_pose_springs(sub_dt);
        activity_particles_.update(sub_dt, 0.12f, 0.0f);
        fx_particles_.update(sub_dt, 0.10f, 0.0f);
        update_motion(sensor, sub_dt);
        update_lights(frame, sub_dt);
        // Discrete sensor pulses must be consumed only once per external frame.
        frame.touch_tap_pulse = false;
        frame.shake_event = false;
        frame.righted_event = false;
    }
    ++frame_index_;
}

void PetEngine::update_motion(const hal::SensorFrame& sensor, float dt_s) {
    motion_out_ = motion_.update(motion_target_, sensor, dt_s);
}

void PetEngine::update_lights(const hal::SensorFrame& sensor, float dt_s) {
    (void)sensor;
    halo_frame_ = halo_.update(
        state_,
        phys_react_,
        interact_,
        sleep_phase_,
        activity_ctx_.halo_tint,
        activity_ctx_.halo_intensity,
        dreams_.blended_halo_color(),
        motion_out_.commanded_yaw_deg,
        last_user_bearing_x_,
        dt_s,
        last_ambient_lux_);
}

void PetEngine::render() {
    if (state_ == PetState::Dream) {
        dreams_.render(blitter_, 1.0f);
        fx_particles_.render(blitter_, 0.85f);
        blitter_.mask_circular();
        return;
    }

    // Pure deep OLED/IPS black canvas (exact zero in RGB565 — zero green quantization tint!)
    const hal::Rgb565 bg = hal::Rgb565(0);
    blitter_.clear(bg);

    if (state_ == PetState::IdleLife && !overrides_.force_expression) {
        activity_particles_.render(blitter_, 0.90f);
        activities_[static_cast<std::size_t>(current_activity_)]->render(activity_ctx_, blitter_);
    }

    render_creature_sdf(blitter_, pose_, sim_time_s_, 1.0f);
    fx_particles_.render(blitter_, 0.95f);
    blitter_.mask_circular();
}

std::size_t PetEngine::fill_audio_pcm(int16_t* out_samples, std::size_t count) {
    return sound_.render_pcm(out_samples, count);
}

PetSnapshot PetEngine::snapshot() const {
    PetSnapshot s{};
    s.frame_index = frame_index_;
    s.sim_time_s = sim_time_s_;
    s.state = state_;
    s.phys_react = phys_react_;
    s.interact = interact_;
    s.sleep_phase = sleep_phase_;
    s.activity = current_activity_;
    s.activity_progress = activity_ctx_.progress;
    s.dream = dreams_.current_dream();
    s.prev_dream = dreams_.previous_dream();
    s.dream_fade = dreams_.fade_progress();
    s.expression = pose_.expression;
    s.easter_egg = easter_egg_;
    s.mood = mood_;
    s.yaw_deg = motion_out_.commanded_yaw_deg;
    s.pitch_deg = motion_out_.commanded_pitch_deg;
    s.head_tilt_rad = pose_.head_tilt_rad;
    s.eye_open = pose_.eye_open;
    s.gaze_x = pose_.gaze_x;
    s.gaze_y = pose_.gaze_y;
    s.halo_raw_ma = halo_frame_.raw_current_ma;
    s.halo_current_ma = halo_frame_.estimated_current_ma;
    s.halo_throttle_scale = halo_frame_.throttle_scale;
    s.compliance_active = motion_out_.compliance_active;
    s.stall_protected = motion_out_.stall_protected;
    s.ambient_lux = last_ambient_lux_;

    uint32_t sum_r = 0, sum_g = 0, sum_b = 0;
    for (const auto& px : halo_frame_.pixels) {
        sum_r += px.r;
        sum_g += px.g;
        sum_b += px.b;
    }
    s.halo_avg_rgb = hal::Rgb8{
        static_cast<uint8_t>(sum_r / kHaloLedCount),
        static_cast<uint8_t>(sum_g / kHaloLedCount),
        static_cast<uint8_t>(sum_b / kHaloLedCount)
    };
    return s;
}

}  // namespace pet
