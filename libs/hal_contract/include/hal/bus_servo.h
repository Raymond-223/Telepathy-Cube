#pragma once

#include <cstdint>

namespace hal {

struct ServoCommand {
    float yaw_deg{0.0f};
    float pitch_deg{0.0f};
    float yaw_speed_dps{0.0f};
    float pitch_speed_dps{0.0f};
    float yaw_torque_ratio{1.0f};    // 0.0 (free/compliant) .. 1.0 (full holding torque)
    float pitch_torque_ratio{1.0f};
    bool torque_enable{true};
};

struct ServoFeedback {
    float yaw_deg{0.0f};
    float pitch_deg{0.0f};
    float yaw_current_ma{0.0f};
    float pitch_current_ma{0.0f};
    float yaw_temp_c{25.0f};
    float pitch_temp_c{25.0f};
    bool valid{false};
};

class IBusServo {
public:
    virtual ~IBusServo() = default;

    virtual bool write_command(const ServoCommand& cmd) = 0;
    virtual ServoFeedback read_feedback() = 0;
};

}  // namespace hal
