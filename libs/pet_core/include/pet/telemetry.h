#pragma once

#include <cstddef>
#include <cstdint>

#include "pet/types.h"

namespace pet {

struct PetSnapshot {
    uint32_t version{3};
    uint32_t frame_index{0};
    float sim_time_s{0.0f};

    PetState state{PetState::IdleLife};
    PhysReactKind phys_react{PhysReactKind::None};
    InteractKind interact{InteractKind::None};
    SleepPhase sleep_phase{SleepPhase::None};
    ActivityId activity{ActivityId::StarCatch};
    float activity_progress{0.0f};
    DreamId dream{DreamId::StarrySky};
    DreamId prev_dream{DreamId::StarrySky};
    float dream_fade{1.0f};
    ExpressionId expression{ExpressionId::Neutral};
    EasterEggId easter_egg{EasterEggId::None};

    MoodVector mood{};
    float yaw_deg{0.0f};
    float pitch_deg{0.0f};
    float head_tilt_rad{0.0f};
    float eye_open{1.0f};
    float gaze_x{0.0f};
    float gaze_y{0.0f};

    float halo_raw_ma{0.0f};
    float halo_current_ma{0.0f};
    float halo_throttle_scale{1.0f};
    hal::Rgb8 halo_avg_rgb{};

    bool compliance_active{false};
    bool stall_protected{false};
    float ambient_lux{180.0f};
};

// Zero-heap JSON serializer into caller-provided buffer. Returns bytes written (excluding '\0'),
// or 0 if buffer is too small.
std::size_t format_snapshot_json(const PetSnapshot& snap, char* out_buf, std::size_t capacity);

}  // namespace pet
