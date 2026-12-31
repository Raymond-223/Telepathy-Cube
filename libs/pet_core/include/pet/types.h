#pragma once

#include <array>
#include <cstddef>
#include <cstdint>

#include "hal/bus_servo.h"
#include "hal/led_ring.h"
#include "hal/sensor_source.h"
#include "pet/config.h"

namespace pet {

enum class PetState : uint8_t {
    IdleLife = 0,
    Interact = 1,
    Sleep = 2,
    Dream = 3,
    PhysReact = 4
};

enum class PhysReactKind : uint8_t {
    None = 0,
    ShakeDizzy,
    UpsideDownPanic,
    RightedRelief
};

enum class InteractKind : uint8_t {
    None = 0,
    PetPat,
    PetStroke,
    GreetApproach,
    HeadTwistYield,
    HeadTwistLookback
};

enum class SleepPhase : uint8_t {
    None = 0,
    Yawning,
    Sleeping
};

enum class ActivityId : uint8_t {
    StarCatch = 0,
    Sculpt,
    Plant,
    Read,
    Paint,
    Fish,
    Bubbles,
    Daydream,
    Nap,
    Count
};

enum class DreamId : uint8_t {
    StarrySky = 0,
    Wilderness,
    CloudSea,
    Aurora,
    DeepSea,
    Forest,
    RainyNight,
    FlowerField,
    FloatingIsland,
    Mirage,
    Count
};

enum class ExpressionId : uint8_t {
    Neutral = 0,
    Happy,
    ContentSquint,
    Curious,
    Sleepy,
    Yawn,
    ClosedSleep,
    Dizzy,
    Panic,
    Relief,
    Confused,
    Shy,
    Eureka,
    Playful,
    Focused,
    Whistle,
    Count
};

enum class EasterEggId : uint8_t {
    None = 0,
    PeekCaught,
    Eureka,
    FishingOldBoot
};

enum class SoundCue : uint8_t {
    None = 0,
    Purr,
    Chirp,
    Greet,
    Yawn,
    Dizzy,
    Panic,
    Relief,
    Confused,
    BubblePop,
    Splash,
    Eureka,
    Whistle,
    PageTurn,
    Sparkle,
    Count
};

struct MoodVector {
    float valence{0.62f};  // 0 (sad/uneasy) .. 1 (warm/joyful)
    float arousal{0.35f};  // 0 (calm/drowsy) .. 1 (excited/alert)
    float energy{0.85f};   // 0 (exhausted) .. 1 (fresh)
};

struct CreaturePose {
    float gaze_x{0.0f};      // -1 .. +1
    float gaze_y{0.0f};      // -1 .. +1
    float eye_open{1.0f};    // 0 (shut) .. 1.25 (wide)
    float squash_x{1.0f};    // horizontal jelly deformation
    float squash_y{1.0f};    // vertical jelly deformation
    float smile{0.35f};      // -1 (frown/o) .. +1 (warm smile)
    float blush{0.0f};       // 0 .. 1 warm amber cheek glow
    float head_tilt_rad{0.0f};
    float pupil_scale{1.0f};
    float brightness{1.0f};
    float dizzy_phase{0.0f};
    ExpressionId expression{ExpressionId::Neutral};
};

struct MotionTarget {
    float yaw_deg{0.0f};
    float pitch_deg{cfg::kCompanionPitchDeg};   // gentle upward companion gaze by default
    float max_speed_dps{80.0f};
    float torque_ratio{1.0f};
    bool compliant{false};
    bool allow_torque_release{false};
};

struct MotionOutput {
    float commanded_yaw_deg{0.0f};
    float commanded_pitch_deg{cfg::kCompanionPitchDeg};
    float yaw_velocity_dps{0.0f};
    float pitch_velocity_dps{0.0f};
    float yaw_torque_ratio{1.0f};
    float pitch_torque_ratio{1.0f};
    bool compliance_active{false};
    bool stall_protected{false};
    bool head_twist_triggered{false};
    bool head_twist_released{false};
    hal::ServoCommand servo_cmd{};
};

inline constexpr std::size_t kHaloLedCount = 16;

struct HaloFrame {
    std::array<hal::Rgb8, kHaloLedCount> pixels{};
    float raw_current_ma{0.0f};
    float estimated_current_ma{0.0f};
    float throttle_scale{1.0f};
    float accent_angle_rad{0.0f};
};

struct DebugOverrides {
    bool force_expression{false};
    ExpressionId expression{ExpressionId::Neutral};

    bool force_activity{false};
    ActivityId activity{ActivityId::StarCatch};

    bool force_dream{false};
    DreamId dream{DreamId::StarrySky};

    bool manual_ambient_lux{false};
    float ambient_lux{180.0f};
};

constexpr int state_priority(PetState s) {
    switch (s) {
        case PetState::PhysReact: return 3;
        case PetState::Sleep:     return 2;
        case PetState::Dream:     return 2;
        case PetState::Interact:  return 1;
        case PetState::IdleLife:  return 0;
    }
    return 0;
}

constexpr const char* to_string(PetState s) {
    switch (s) {
        case PetState::IdleLife:  return "IdleLife";
        case PetState::Interact:  return "Interact";
        case PetState::Sleep:     return "Sleep";
        case PetState::Dream:     return "Dream";
        case PetState::PhysReact: return "PhysReact";
    }
    return "Unknown";
}

constexpr const char* to_string(ActivityId a) {
    switch (a) {
        case ActivityId::StarCatch: return "StarCatch";
        case ActivityId::Sculpt:    return "Sculpt";
        case ActivityId::Plant:     return "Plant";
        case ActivityId::Read:      return "Read";
        case ActivityId::Paint:     return "Paint";
        case ActivityId::Fish:      return "Fish";
        case ActivityId::Bubbles:   return "Bubbles";
        case ActivityId::Daydream:  return "Daydream";
        case ActivityId::Nap:       return "Nap";
        case ActivityId::Count:     break;
    }
    return "Unknown";
}

constexpr const char* to_string_zh(ActivityId a) {
    switch (a) {
        case ActivityId::StarCatch: return "捉星星";
        case ActivityId::Sculpt:    return "雕刻";
        case ActivityId::Plant:     return "种花";
        case ActivityId::Read:      return "看书";
        case ActivityId::Paint:     return "画画";
        case ActivityId::Fish:      return "钓鱼";
        case ActivityId::Bubbles:   return "吹泡泡";
        case ActivityId::Daydream:  return "发呆";
        case ActivityId::Nap:       return "打盹";
        case ActivityId::Count:     break;
    }
    return "未知";
}

constexpr const char* to_string(DreamId d) {
    switch (d) {
        case DreamId::StarrySky:      return "StarrySky";
        case DreamId::Wilderness:     return "Wilderness";
        case DreamId::CloudSea:       return "CloudSea";
        case DreamId::Aurora:         return "Aurora";
        case DreamId::DeepSea:        return "DeepSea";
        case DreamId::Forest:         return "Forest";
        case DreamId::RainyNight:     return "RainyNight";
        case DreamId::FlowerField:    return "FlowerField";
        case DreamId::FloatingIsland: return "FloatingIsland";
        case DreamId::Mirage:         return "Mirage";
        case DreamId::Count:          break;
    }
    return "Unknown";
}

constexpr const char* to_string_zh(DreamId d) {
    switch (d) {
        case DreamId::StarrySky:      return "星空";
        case DreamId::Wilderness:     return "旷野";
        case DreamId::CloudSea:       return "云海";
        case DreamId::Aurora:         return "极光";
        case DreamId::DeepSea:        return "深海";
        case DreamId::Forest:         return "森林";
        case DreamId::RainyNight:     return "雨夜";
        case DreamId::FlowerField:    return "花海";
        case DreamId::FloatingIsland: return "浮空岛";
        case DreamId::Mirage:         return "幻境";
        case DreamId::Count:          break;
    }
    return "未知";
}

constexpr const char* to_string(ExpressionId e) {
    switch (e) {
        case ExpressionId::Neutral:       return "Neutral";
        case ExpressionId::Happy:         return "Happy";
        case ExpressionId::ContentSquint: return "ContentSquint";
        case ExpressionId::Curious:       return "Curious";
        case ExpressionId::Sleepy:        return "Sleepy";
        case ExpressionId::Yawn:          return "Yawn";
        case ExpressionId::ClosedSleep:   return "ClosedSleep";
        case ExpressionId::Dizzy:         return "Dizzy";
        case ExpressionId::Panic:         return "Panic";
        case ExpressionId::Relief:        return "Relief";
        case ExpressionId::Confused:      return "Confused";
        case ExpressionId::Shy:           return "Shy";
        case ExpressionId::Eureka:        return "Eureka";
        case ExpressionId::Playful:       return "Playful";
        case ExpressionId::Focused:       return "Focused";
        case ExpressionId::Whistle:       return "Whistle";
        case ExpressionId::Count:         break;
    }
    return "Unknown";
}

}  // namespace pet
