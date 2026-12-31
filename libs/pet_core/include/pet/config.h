#pragma once

#include <cstdint>

namespace pet::cfg {

// Route A: 1.75-inch circular AMOLED, native RGB565 framebuffer.
inline constexpr int kScreenWidth = 466;
inline constexpr int kScreenHeight = 466;
inline constexpr float kScreenCenter = kScreenWidth * 0.5f;
inline constexpr float kScreenSafeRadiusPx = 216.0f;

// Fixed audio rate for WALL-E style procedural vocal synth
inline constexpr uint32_t kAudioSampleRateHz = 22050;

// Mechanical & software joint limits (2-axis micro gimbal)
inline constexpr float kYawSoftMinDeg = -60.0f;
inline constexpr float kYawSoftMaxDeg = 60.0f;
inline constexpr float kPitchSoftMinDeg = -10.0f;
inline constexpr float kPitchSoftMaxDeg = 22.0f;
inline constexpr float kMechHardStopYawDeg = 65.0f;

// Companion default posture (slightly looking up at user)
inline constexpr float kCompanionPitchDeg = 7.0f;
inline constexpr float kSleepDroopPitchDeg = -8.0f;
inline constexpr float kPetNuzzlePitchDeg = 17.5f;

// S-curve servo motion limits
inline constexpr float kMaxYawSpeedDps = 110.0f;
inline constexpr float kMaxPitchSpeedDps = 75.0f;
inline constexpr float kMaxYawAccelDps2 = 280.0f;
inline constexpr float kMaxPitchAccelDps2 = 200.0f;

// Force compliance & stall protection
inline constexpr float kComplianceTriggerDeg = 2.8f;
// Bench-calibrate encoder/current thresholds before enabling physical torque.
inline constexpr float kComplianceCurrentMa = 320.0f;
inline constexpr float kSleepTorqueOffDelayS = 1.5f;
inline constexpr float kComplianceHoldS = 0.04f;
inline constexpr float kComplianceReleaseHoldS = 0.55f;
inline constexpr float kComplianceTorqueRatio = 0.12f;
inline constexpr float kStallCurrentMa = 650.0f;
inline constexpr float kStallTimeoutS = 0.80f;
inline constexpr float kStallCooldownS = 1.60f;

// Bottom Halo LED ring budget (MANDATORY 450 mA software power limiter)
inline constexpr float kHaloCurrentBudgetMa = 450.0f;
inline constexpr float kHaloQuiescentMa = 16.0f;        // 16 driver ICs * 1 mA
inline constexpr float kLedMaxChannelMa = 20.0f;        // worst-case per RGB channel (60 mA white/LED)

// Second-order spring-damper physics: a = k * (target - x) - c * v
inline constexpr float kPoseSpringK = 68.0f;
inline constexpr float kPoseSpringC = 13.5f;
inline constexpr float kGazeSpringK = 95.0f;
inline constexpr float kGazeSpringC = 15.5f;
inline constexpr float kSquashSpringK = 150.0f;
inline constexpr float kSquashSpringC = 14.0f;
inline constexpr float kMotorSpringK = 42.0f;
inline constexpr float kMotorSpringC = 11.5f;

// State durations & thresholds (deterministic Sleep -> Dream)
inline constexpr float kDarkLuxThreshold = 20.0f;
inline constexpr float kBrightWakeLuxThreshold = 60.0f;
inline constexpr float kExhaustedEnergyThreshold = 0.08f;
inline constexpr float kYawnDurationS = 2.4f;
inline constexpr float kSleepBeforeDreamS = 30.0f;      // default 30 s, tunable
inline constexpr float kDreamCycleDurationS = 18.0f;
inline constexpr float kDreamFadeDurationS = 2.0f;

// PhysReact timing
inline constexpr float kShakeDizzyDurationS = 3.2f;
inline constexpr float kRightedReliefDurationS = 1.8f;

// Energy dynamics
inline constexpr float kEnergyDrainPerS = 0.0028f;      // gradual fatigue in idle
inline constexpr float kEnergyRecoverSleepPerS = 0.012f;

// Easter egg cooldowns
inline constexpr float kEasterEggCooldownS = 22.0f;

// Maximum simulation dt clamp per step for unconditional spring stability
inline constexpr float kMaxStepDtS = 0.05f;

}  // namespace pet::cfg
