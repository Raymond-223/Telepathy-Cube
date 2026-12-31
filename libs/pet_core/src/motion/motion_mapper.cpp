#include "pet/motion_mapper.h"

#include <algorithm>
#include <cmath>

#include "pet/config.h"

namespace pet {

namespace {

inline float clampf(float v, float lo, float hi) {
    return (v < lo) ? lo : ((v > hi) ? hi : v);
}

// S-curve velocity- and acceleration-limited step toward target
void step_scurve(float target, float& pos, float& vel, float max_speed, float max_accel, float dt) {
    const float err = target - pos;
    const float abs_err = std::fabs(err);

    // Braking distance envelope: v_stop = sqrt(2 * a * d)
    float desired_speed = std::sqrt(std::max(0.0f, 2.0f * max_accel * abs_err));
    if (desired_speed > max_speed) desired_speed = max_speed;
    // Smooth near-target damping
    if (abs_err < 2.0f) {
        desired_speed = std::min(desired_speed, abs_err * 6.5f);
    }

    const float desired_vel = (err >= 0.0f) ? desired_speed : -desired_speed;
    const float dv = desired_vel - vel;
    const float max_dv = max_accel * dt;
    vel += clampf(dv, -max_dv, max_dv);
    pos += vel * dt;

    if (std::fabs(target - pos) < 0.02f && std::fabs(vel) < 0.1f) {
        pos = target;
        vel = 0.0f;
    }
}

}  // namespace

MotionMapper::MotionMapper() {
    reset();
}

void MotionMapper::reset() {
    yaw_deg_ = 0.0f;
    pitch_deg_ = cfg::kCompanionPitchDeg;
    yaw_vel_ = 0.0f;
    pitch_vel_ = 0.0f;
    dev_timer_s_ = 0.0f;
    yield_release_timer_s_ = 0.0f;
    prev_ext_yaw_ = 0.0f;
    prev_ext_pitch_ = 0.0f;
    yielding_ = false;
    stall_timer_s_ = 0.0f;
    stall_cool_timer_s_ = 0.0f;
    stall_active_ = false;
    sleep_settle_s_ = 0.0f;
    torque_released_ = false;
}

float MotionMapper::clamp_yaw(float yaw_deg) {
    return clampf(yaw_deg, cfg::kYawSoftMinDeg, cfg::kYawSoftMaxDeg);
}

float MotionMapper::clamp_pitch(float pitch_deg) {
    return clampf(pitch_deg, cfg::kPitchSoftMinDeg, cfg::kPitchSoftMaxDeg);
}

MotionOutput MotionMapper::update(const MotionTarget& target, const hal::SensorFrame& sensor, float dt) {
    dt = clampf(dt, 0.0f, cfg::kMaxStepDtS);
    MotionOutput out{};

    // Feedback synchronizes commanded posture before re-engaging released servos.
    if (torque_released_ && sensor.servo.valid) {
        yaw_deg_ = clamp_yaw(sensor.servo.yaw_deg);
        pitch_deg_ = clamp_pitch(sensor.servo.pitch_deg);
    }
    if (!target.allow_torque_release) {
        torque_released_ = false;
        sleep_settle_s_ = 0.0f;
    }

    const float safe_yaw_target = clamp_yaw(target.yaw_deg);
    const float safe_pitch_target = clamp_pitch(target.pitch_deg);

    // 1. Stall protection check (real serial bus servo feedback)
    const float max_servo_current_ma = sensor.servo.valid
        ? std::max(sensor.servo.yaw_current_ma, sensor.servo.pitch_current_ma)
        : 0.0f;
    const bool overcurrent_blocked = sensor.servo.valid && (max_servo_current_ma >= cfg::kStallCurrentMa);

    if (stall_active_) {
        stall_cool_timer_s_ -= dt;
        if (stall_cool_timer_s_ <= 0.0f) {
            stall_active_ = false;
            stall_timer_s_ = 0.0f;
        }
    } else if (overcurrent_blocked && !sensor.external_twist_active) {
        const float err = std::max(std::fabs(yaw_deg_ - sensor.servo.yaw_deg),
                                   std::fabs(pitch_deg_ - sensor.servo.pitch_deg));
        if (err > 5.0f) {
            stall_timer_s_ += dt;
            if (stall_timer_s_ >= cfg::kStallTimeoutS) {
                stall_active_ = true;
                stall_cool_timer_s_ = cfg::kStallCooldownS;
                yielding_ = false;
                yaw_vel_ = 0.0f;
                pitch_vel_ = 0.0f;
            }
        } else {
            stall_timer_s_ = std::max(0.0f, stall_timer_s_ - dt * 2.0f);
        }
    } else {
        stall_timer_s_ = std::max(0.0f, stall_timer_s_ - dt * 2.0f);
    }

    // 2. Bidirectional force compliance (hand twisting cube via simulator drag or servo encoder deviation)
    float ext_dev = 0.0f;
    bool ext_active = sensor.external_twist_active;
    if (ext_active) {
        const float ey = clamp_yaw(sensor.external_twist_yaw_deg);
        const float ep = clamp_pitch(sensor.external_twist_pitch_deg);
        ext_dev = std::max(std::fabs(ey - yaw_deg_), std::fabs(ep - pitch_deg_));
        prev_ext_yaw_ = ey;
        prev_ext_pitch_ = ep;
    } else if (sensor.servo.valid && !stall_active_ && !overcurrent_blocked && !torque_released_ &&
               max_servo_current_ma >= cfg::kComplianceCurrentMa) {
        ext_dev = std::max(std::fabs(sensor.servo.yaw_deg - yaw_deg_),
                           std::fabs(sensor.servo.pitch_deg - pitch_deg_));
        if (ext_dev > cfg::kComplianceTriggerDeg) {
            prev_ext_yaw_ = clamp_yaw(sensor.servo.yaw_deg);
            prev_ext_pitch_ = clamp_pitch(sensor.servo.pitch_deg);
        }
    }

    if (ext_active || (ext_dev > cfg::kComplianceTriggerDeg && !stall_active_ && !overcurrent_blocked)) {
        dev_timer_s_ += dt;
        yield_release_timer_s_ = cfg::kComplianceReleaseHoldS;
        if (!yielding_ && (ext_active || dev_timer_s_ >= cfg::kComplianceHoldS)) {
            yielding_ = true;
            out.head_twist_triggered = true;
        }
    } else {
        dev_timer_s_ = 0.0f;
        if (yielding_) {
            yield_release_timer_s_ -= dt;
            if (yield_release_timer_s_ <= 0.0f) {
                yielding_ = false;
                out.head_twist_released = true;
            }
        }
    }

    // 3. Kinematics update
    float torque_ratio = clampf(target.torque_ratio, 0.0f, 1.0f);
    if (stall_active_ || torque_released_) {
        torque_ratio = 0.0f;
    } else if (yielding_ || target.compliant) {
        // Yield softly to user hand position to protect gears
        const float follow_t = clampf(dt * 14.0f, 0.0f, 1.0f);
        if (ext_active || (sensor.servo.valid && ext_dev > cfg::kComplianceTriggerDeg)) {
            yaw_deg_ += (prev_ext_yaw_ - yaw_deg_) * follow_t;
            pitch_deg_ += (prev_ext_pitch_ - pitch_deg_) * follow_t;
        }
        yaw_vel_ = 0.0f;
        pitch_vel_ = 0.0f;
        torque_ratio = cfg::kComplianceTorqueRatio;
    } else {
        const float yaw_vmax = std::min(target.max_speed_dps, cfg::kMaxYawSpeedDps);
        const float pitch_vmax = std::min(target.max_speed_dps, cfg::kMaxPitchSpeedDps);
        step_scurve(safe_yaw_target, yaw_deg_, yaw_vel_, yaw_vmax, cfg::kMaxYawAccelDps2, dt);
        step_scurve(safe_pitch_target, pitch_deg_, pitch_vel_, pitch_vmax, cfg::kMaxPitchAccelDps2, dt);
    }

    // Hard final software clamp
    yaw_deg_ = clamp_yaw(yaw_deg_);
    pitch_deg_ = clamp_pitch(pitch_deg_);

    if (target.allow_torque_release && !stall_active_ && !yielding_ && !torque_released_) {
        const bool settled = std::fabs(yaw_deg_ - safe_yaw_target) < 0.8f &&
                             std::fabs(pitch_deg_ - safe_pitch_target) < 0.8f &&
                             std::fabs(yaw_vel_) < 1.0f && std::fabs(pitch_vel_) < 1.0f;
        sleep_settle_s_ = settled ? sleep_settle_s_ + dt : 0.0f;
        torque_released_ = sleep_settle_s_ >= cfg::kSleepTorqueOffDelayS;
        if (torque_released_) torque_ratio = 0.0f;
    }

    out.commanded_yaw_deg = yaw_deg_;
    out.commanded_pitch_deg = pitch_deg_;
    out.yaw_velocity_dps = yaw_vel_;
    out.pitch_velocity_dps = pitch_vel_;
    out.yaw_torque_ratio = torque_ratio;
    out.pitch_torque_ratio = torque_ratio;
    out.compliance_active = yielding_;
    out.stall_protected = stall_active_;

    out.servo_cmd.yaw_deg = yaw_deg_;
    out.servo_cmd.pitch_deg = pitch_deg_;
    out.servo_cmd.yaw_speed_dps = std::fabs(yaw_vel_);
    out.servo_cmd.pitch_speed_dps = std::fabs(pitch_vel_);
    out.servo_cmd.yaw_torque_ratio = torque_ratio;
    out.servo_cmd.pitch_torque_ratio = torque_ratio;
    out.servo_cmd.torque_enable = !stall_active_ && !torque_released_;
    return out;
}

}  // namespace pet
