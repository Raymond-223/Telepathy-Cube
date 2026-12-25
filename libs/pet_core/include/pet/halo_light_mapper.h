#pragma once

#include "pet/types.h"

namespace pet {

class HaloLightMapper {
public:
    HaloLightMapper();

    void reset();
    HaloFrame update(PetState state,
                     PhysReactKind phys_react,
                     InteractKind interact,
                     SleepPhase sleep_phase,
                     hal::Rgb8 activity_tint,
                     float activity_intensity,
                     hal::Rgb8 dream_tint,
                     float yaw_deg,
                     float user_bearing_x,
                     float dt,
                     float ambient_lux);

    // Exposed directly for unit tests verifying the mandatory 450 mA software budget limiter
    static void enforce_power_budget(HaloFrame& frame);
    static float compute_raw_current_ma(const HaloFrame& frame);

private:
    float phase_{0.0f};
    float current_r_{255.0f};
    float current_g_{178.0f};
    float current_b_{86.0f};
    float current_intensity_{0.45f};
    float current_accent_angle_{0.0f};
};

}  // namespace pet
