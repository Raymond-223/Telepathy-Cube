#pragma once

#include "hal/sensor_source.h"
#include "pet/types.h"

namespace pet {

class MotionMapper {
public:
    MotionMapper();

    void reset();
    MotionOutput update(const MotionTarget& target, const hal::SensorFrame& sensor, float dt);

    float current_yaw_deg() const { return yaw_deg_; }
    float current_pitch_deg() const { return pitch_deg_; }
    bool is_yielding() const { return yielding_; }
    bool is_stall_protected() const { return stall_active_; }

    static float clamp_yaw(float yaw_deg);
    static float clamp_pitch(float pitch_deg);

private:
    float yaw_deg_{0.0f};
    float pitch_deg_{cfg::kCompanionPitchDeg};
    float yaw_vel_{0.0f};
    float pitch_vel_{0.0f};

    float dev_timer_s_{0.0f};
    float yield_release_timer_s_{0.0f};
    float prev_ext_yaw_{0.0f};
    float prev_ext_pitch_{0.0f};
    bool yielding_{false};

    float stall_timer_s_{0.0f};
    float stall_cool_timer_s_{0.0f};
    bool stall_active_{false};
    float sleep_settle_s_{0.0f};
    bool torque_released_{false};
};

}  // namespace pet
