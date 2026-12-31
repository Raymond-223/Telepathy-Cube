#pragma once

#include <cstdint>

#include "hal/bus_servo.h"

namespace hal {

struct SensorFrame {
    // ICM-42688-P IMU (m/s^2, deg/s)
    float accel_x{0.0f};
    float accel_y{-9.81f};
    float accel_z{0.0f};
    float gyro_x{0.0f};
    float gyro_y{0.0f};
    float gyro_z{0.0f};

    // BH1750 Ambient Light Sensor (lux)
    float ambient_lux{180.0f};

    // Route A VL53L5CX ToF presence and bearing; driver rejects invalid zones.
    // Other platforms may supply equivalent offline presence observations.
    bool user_present{false};
    float user_bearing_x{0.0f};  // -1 (left) .. +1 (right)
    float user_bearing_y{0.0f};  // -1 (down) .. +1 (up)
    float user_distance_m{1.2f};

    // Top capacitive copper pad (holeless head pat / stroke detection)
    bool touch_down{false};
    bool touch_tap_pulse{false};
    float touch_hold_s{0.0f};

    // Simulated or encoder-detected external hand twist
    bool external_twist_active{false};
    float external_twist_yaw_deg{0.0f};
    float external_twist_pitch_deg{0.0f};

    // Direct serial bus servo feedback
    ServoFeedback servo{};

    // Discrete event flags (cleared by consumer or pulse-based per frame)
    bool shake_event{false};
    bool upside_down{false};
    bool righted_event{false};
};

class ISensorSource {
public:
    virtual ~ISensorSource() = default;

    virtual SensorFrame poll() = 0;
};

}  // namespace hal
