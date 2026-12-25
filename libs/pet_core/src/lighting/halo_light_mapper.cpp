#include "pet/halo_light_mapper.h"

#include <algorithm>
#include <cmath>

#include "pet/config.h"

namespace pet {

namespace {

inline float clampf(float v, float lo, float hi) {
    return (v < lo) ? lo : ((v > hi) ? hi : v);
}

inline float wrap_angle(float a) {
    constexpr float kTwoPi = 6.28318530718f;
    while (a > 3.14159265f) a -= kTwoPi;
    while (a < -3.14159265f) a += kTwoPi;
    return a;
}

}  // namespace

HaloLightMapper::HaloLightMapper() {
    reset();
}

void HaloLightMapper::reset() {
    phase_ = 0.0f;
    current_r_ = 255.0f;
    current_g_ = 178.0f;
    current_b_ = 86.0f;
    current_intensity_ = 0.45f;
    current_accent_angle_ = 0.0f;
}

float HaloLightMapper::compute_raw_current_ma(const HaloFrame& frame) {
    float active_ma = 0.0f;
    for (const auto& px : frame.pixels) {
        const float sum_norm = static_cast<float>(px.r + px.g + px.b) / 255.0f;
        active_ma += sum_norm * cfg::kLedMaxChannelMa;
    }
    return cfg::kHaloQuiescentMa + active_ma;
}

void HaloLightMapper::enforce_power_budget(HaloFrame& frame) {
    const float raw_total = compute_raw_current_ma(frame);
    frame.raw_current_ma = raw_total;

    const float raw_active = std::max(0.0f, raw_total - cfg::kHaloQuiescentMa);
    const float max_active = std::max(0.0f, cfg::kHaloCurrentBudgetMa - cfg::kHaloQuiescentMa);

    if (raw_active <= max_active || raw_active <= 1e-4f) {
        frame.throttle_scale = 1.0f;
        frame.estimated_current_ma = raw_total;
        return;
    }

    const float scale = clampf(max_active / raw_active, 0.0f, 1.0f);
    frame.throttle_scale = scale;

    // Floor scaling guarantees estimated total current NEVER exceeds kHaloCurrentBudgetMa
    for (auto& px : frame.pixels) {
        px.r = static_cast<uint8_t>(std::floor(static_cast<float>(px.r) * scale));
        px.g = static_cast<uint8_t>(std::floor(static_cast<float>(px.g) * scale));
        px.b = static_cast<uint8_t>(std::floor(static_cast<float>(px.b) * scale));
    }

    frame.estimated_current_ma = compute_raw_current_ma(frame);
}

HaloFrame HaloLightMapper::update(PetState state,
                                  PhysReactKind phys_react,
                                  InteractKind interact,
                                  SleepPhase sleep_phase,
                                  hal::Rgb8 activity_tint,
                                  float activity_intensity,
                                  hal::Rgb8 dream_tint,
                                  float yaw_deg,
                                  float user_bearing_x,
                                  float dt,
                                  float ambient_lux) {
    dt = clampf(dt, 0.0f, cfg::kMaxStepDtS);
    phase_ += dt;

    // Base target color & intensity by strict state mood
    float tr = activity_tint.r;
    float tg = activity_tint.g;
    float tb = activity_tint.b;
    float ti = activity_intensity;
    float breath_hz = 0.25f;
    float directional_focus = 0.30f;

    switch (state) {
        case PetState::PhysReact:
            if (phys_react == PhysReactKind::ShakeDizzy) {
                tr = 255.0f; tg = 198.0f; tb = 88.0f; ti = 0.72f;
                breath_hz = 2.6f; directional_focus = 0.75f;
            } else if (phys_react == PhysReactKind::UpsideDownPanic) {
                tr = 255.0f; tg = 104.0f; tb = 62.0f; ti = 0.85f;
                breath_hz = 3.2f; directional_focus = 0.15f;
            } else {
                tr = 255.0f; tg = 194.0f; tb = 112.0f; ti = 0.50f;
                breath_hz = 0.45f; directional_focus = 0.25f;
            }
            break;
        case PetState::Sleep:
            tr = 255.0f; tg = 148.0f; tb = 62.0f;
            ti = (sleep_phase == SleepPhase::Yawning) ? 0.34f : 0.24f;
            breath_hz = 0.14f;
            directional_focus = 0.18f;
            break;
        case PetState::Dream:
            tr = dream_tint.r;
            tg = dream_tint.g;
            tb = dream_tint.b;
            ti = 0.42f;
            breath_hz = 0.12f;
            directional_focus = 0.45f;
            break;
        case PetState::Interact:
            if (interact == InteractKind::PetPat || interact == InteractKind::PetStroke) {
                tr = 255.0f; tg = 188.0f; tb = 92.0f; ti = 0.78f;
                breath_hz = 0.55f; directional_focus = 0.28f;
            } else if (interact == InteractKind::HeadTwistYield ||
                       interact == InteractKind::HeadTwistLookback) {
                tr = 255.0f; tg = 172.0f; tb = 106.0f; ti = 0.62f;
                breath_hz = 0.75f; directional_focus = 0.60f;
            } else {
                tr = 255.0f; tg = 196.0f; tb = 114.0f; ti = 0.64f;
                breath_hz = 0.42f; directional_focus = 0.52f;
            }
            break;
        case PetState::IdleLife:
            breath_hz = 0.22f;
            directional_focus = 0.32f;
            break;
    }

    // Subtle nightlight dimming in dark rooms (keep dreamy warm glow pleasant)
    const float lux_factor = (ambient_lux < 25.0f) ? 0.78f : 1.0f;
    ti *= lux_factor;

    const float blend = clampf(dt * 4.0f, 0.0f, 1.0f);
    current_r_ += (tr - current_r_) * blend;
    current_g_ += (tg - current_g_) * blend;
    current_b_ += (tb - current_b_) * blend;
    current_intensity_ += (ti - current_intensity_) * blend;

    // 360° accent angle tracks head yaw or user bearing (0 rad = front facing user)
    float target_angle = (yaw_deg * 0.01745329f) * 0.65f + user_bearing_x * 0.45f;
    if (state == PetState::PhysReact && phys_react == PhysReactKind::ShakeDizzy) {
        target_angle = phase_ * 6.5f;
    } else if (state == PetState::Dream) {
        target_angle = phase_ * 0.38f;
    }
    const float d_ang = wrap_angle(target_angle - current_accent_angle_);
    current_accent_angle_ = wrap_angle(current_accent_angle_ + d_ang * clampf(dt * 5.0f, 0.0f, 1.0f));

    // Biological gentle breathing envelope
    constexpr float kTwoPi = 6.28318530718f;
    const float breath = 0.80f + 0.20f * std::sin(phase_ * kTwoPi * breath_hz);

    HaloFrame frame{};
    frame.accent_angle_rad = current_accent_angle_;

    for (std::size_t i = 0; i < kHaloLedCount; ++i) {
        const float led_angle = (static_cast<float>(i) / static_cast<float>(kHaloLedCount)) * kTwoPi;
        const float lobe = 0.5f + 0.5f * std::cos(led_angle - current_accent_angle_);
        const float dir_weight = (1.0f - directional_focus) + directional_focus * (0.45f + 0.85f * lobe * lobe);
        const float k = clampf(current_intensity_ * breath * dir_weight, 0.0f, 1.0f);

        frame.pixels[i].r = static_cast<uint8_t>(clampf(current_r_ * k, 0.0f, 255.0f));
        frame.pixels[i].g = static_cast<uint8_t>(clampf(current_g_ * k, 0.0f, 255.0f));
        frame.pixels[i].b = static_cast<uint8_t>(clampf(current_b_ * k, 0.0f, 255.0f));
    }

    // Mandatory 450 mA software budget limiter
    enforce_power_budget(frame);
    return frame;
}

}  // namespace pet
