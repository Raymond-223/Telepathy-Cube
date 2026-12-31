#include <atomic>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <new>

#include "pet/config.h"
#include "pet/dream_composer.h"
#include "pet/engine.h"
#include "pet/halo_light_mapper.h"
#include "pet/motion_mapper.h"
#include "pet/sound_mapper.h"
#include "pet/telemetry.h"
#include "test_framework.h"

namespace {

std::atomic<std::size_t> g_alloc_count{0};
std::atomic<bool> g_track_allocs{false};

}  // namespace

void* operator new(std::size_t size) {
    if (g_track_allocs.load(std::memory_order_relaxed)) {
        g_alloc_count.fetch_add(1, std::memory_order_relaxed);
    }
    void* p = std::malloc(size == 0 ? 1 : size);
    if (!p) throw std::bad_alloc();
    return p;
}

void operator delete(void* ptr) noexcept {
    std::free(ptr);
}

void operator delete(void* ptr, std::size_t) noexcept {
    std::free(ptr);
}

void* operator new[](std::size_t size) {
    if (g_track_allocs.load(std::memory_order_relaxed)) {
        g_alloc_count.fetch_add(1, std::memory_order_relaxed);
    }
    void* p = std::malloc(size == 0 ? 1 : size);
    if (!p) throw std::bad_alloc();
    return p;
}

void operator delete[](void* ptr) noexcept {
    std::free(ptr);
}

void operator delete[](void* ptr, std::size_t) noexcept {
    std::free(ptr);
}

TEST_CASE(fsm_hard_priority_order) {
    EXPECT_TRUE(pet::state_priority(pet::PetState::PhysReact) > pet::state_priority(pet::PetState::Sleep));
    EXPECT_EQ(pet::state_priority(pet::PetState::Sleep), pet::state_priority(pet::PetState::Dream));
    EXPECT_TRUE(pet::state_priority(pet::PetState::Sleep) > pet::state_priority(pet::PetState::Interact));
    EXPECT_TRUE(pet::state_priority(pet::PetState::Interact) > pet::state_priority(pet::PetState::IdleLife));

    pet::PetEngine eng;
    hal::SensorFrame s{};
    s.ambient_lux = 200.0f;

    // 1. Start in IdleLife
    eng.tick(s, 0.016f);
    EXPECT_EQ(eng.state(), pet::PetState::IdleLife);

    // 2. Touch promotes IdleLife -> Interact
    s.touch_down = true;
    s.touch_tap_pulse = true;
    eng.tick(s, 0.016f);
    EXPECT_EQ(eng.state(), pet::PetState::Interact);
    s.touch_tap_pulse = false;
    s.touch_down = false;

    // 3. Dark environment promotes to Sleep (higher priority than Interact)
    s.ambient_lux = 2.0f;
    eng.tick(s, 0.016f);
    EXPECT_EQ(eng.state(), pet::PetState::Sleep);

    // 4. Touching during Sleep MUST NOT break Sleep/Dream hard priority!
    s.touch_down = true;
    s.touch_tap_pulse = true;
    eng.tick(s, 0.016f);
    EXPECT_EQ(eng.state(), pet::PetState::Sleep);
    s.touch_down = false;
    s.touch_tap_pulse = false;

    // 5. Shake (PhysReact) MUST preempt Sleep/Dream!
    s.shake_event = true;
    eng.tick(s, 0.016f);
    EXPECT_EQ(eng.state(), pet::PetState::PhysReact);
    EXPECT_EQ(eng.snapshot().phys_react, pet::PhysReactKind::ShakeDizzy);
    s.shake_event = false;

    // 6. Upside down stays in PhysReact Panic until righted
    s.upside_down = true;
    eng.tick(s, 0.05f);
    EXPECT_EQ(eng.state(), pet::PetState::PhysReact);
    EXPECT_EQ(eng.snapshot().phys_react, pet::PhysReactKind::UpsideDownPanic);
    s.upside_down = false;
    s.righted_event = true;
    eng.tick(s, 0.05f);
    EXPECT_EQ(eng.snapshot().phys_react, pet::PhysReactKind::RightedRelief);
}

TEST_CASE(spring_damper_convergence_and_stability) {
    pet::PetEngine eng;
    hal::SensorFrame s{};
    s.ambient_lux = 200.0f;
    s.touch_down = true;
    s.touch_tap_pulse = true;
    eng.tick(s, 0.016f);
    s.touch_tap_pulse = false;

    // Step 2 seconds at 60 Hz; eye_open & blush must settle smoothly with no NaN/Inf
    for (int i = 0; i < 120; ++i) {
        eng.tick(s, 1.0f / 60.0f);
    }
    const auto p = eng.pose();
    EXPECT_TRUE(std::isfinite(p.eye_open));
    EXPECT_TRUE(std::isfinite(p.blush));
    EXPECT_TRUE(std::isfinite(p.gaze_x));
    EXPECT_NEAR(p.blush, 0.72f, 0.08f);
    EXPECT_NEAR(p.smile, 0.88f, 0.08f);

    // Accelerated 30x sub-stepping must remain strictly finite and bounded
    eng.set_time_scale(30.0f);
    for (int i = 0; i < 30; ++i) {
        eng.tick(s, 0.016f);
    }
    const auto p2 = eng.pose();
    EXPECT_TRUE(std::isfinite(p2.eye_open));
    EXPECT_TRUE(std::isfinite(p2.squash_x));
    EXPECT_TRUE(p2.squash_x > 0.5f && p2.squash_x < 1.6f);
}

TEST_CASE(motion_mapper_soft_limits_and_compliance) {
    pet::MotionMapper mm;
    hal::SensorFrame s{};
    pet::MotionTarget target{};

    // Extreme commands beyond mechanical hard stops must be strictly clamped
    target.yaw_deg = 250.0f;
    target.pitch_deg = 90.0f;
    target.max_speed_dps = 500.0f;
    for (int i = 0; i < 200; ++i) {
        auto out = mm.update(target, s, 0.02f);
        EXPECT_LE(out.commanded_yaw_deg, pet::cfg::kYawSoftMaxDeg + 1e-4f);
        EXPECT_GE(out.commanded_yaw_deg, pet::cfg::kYawSoftMinDeg - 1e-4f);
        EXPECT_LE(out.commanded_pitch_deg, pet::cfg::kPitchSoftMaxDeg + 1e-4f);
        EXPECT_GE(out.commanded_pitch_deg, pet::cfg::kPitchSoftMinDeg - 1e-4f);
    }
    EXPECT_NEAR(mm.current_yaw_deg(), pet::cfg::kYawSoftMaxDeg, 0.2f);
    EXPECT_NEAR(mm.current_pitch_deg(), pet::cfg::kPitchSoftMaxDeg, 0.2f);

    // Negative extreme commands
    target.yaw_deg = -180.0f;
    target.pitch_deg = -85.0f;
    for (int i = 0; i < 240; ++i) {
        auto out = mm.update(target, s, 0.02f);
        EXPECT_GE(out.commanded_yaw_deg, pet::cfg::kYawSoftMinDeg - 1e-4f);
        EXPECT_GE(out.commanded_pitch_deg, pet::cfg::kPitchSoftMinDeg - 1e-4f);
    }
    EXPECT_NEAR(mm.current_yaw_deg(), pet::cfg::kYawSoftMinDeg, 0.2f);
    EXPECT_NEAR(mm.current_pitch_deg(), pet::cfg::kPitchSoftMinDeg, 0.2f);

    // External hand twist triggers soft compliance yielding & torque reduction
    mm.reset();
    s.external_twist_active = true;
    s.external_twist_yaw_deg = 32.0f;
    s.external_twist_pitch_deg = 12.0f;
    auto twist_out = mm.update(pet::MotionTarget{}, s, 0.02f);
    EXPECT_TRUE(twist_out.compliance_active);
    EXPECT_TRUE(twist_out.head_twist_triggered);
    EXPECT_LE(twist_out.yaw_torque_ratio, 0.20f);
    for (int i = 0; i < 30; ++i) {
        twist_out = mm.update(pet::MotionTarget{}, s, 0.02f);
    }
    EXPECT_NEAR(mm.current_yaw_deg(), 32.0f, 3.0f);

    // Stall protection kicks in under sustained high servo current + error
    mm.reset();
    s.external_twist_active = false;
    s.servo.valid = true;
    s.servo.yaw_deg = 0.0f;
    s.servo.pitch_deg = 0.0f;
    s.servo.yaw_current_ma = pet::cfg::kStallCurrentMa + 150.0f;
    pet::MotionTarget push{};
    push.yaw_deg = 45.0f;
    bool stalled = false;
    for (int i = 0; i < 60; ++i) {
        auto out = mm.update(push, s, 0.02f);
        if (out.stall_protected) stalled = true;
    }
    EXPECT_TRUE(stalled);
}

TEST_CASE(halo_450ma_mandatory_power_budget) {
    pet::HaloFrame frame{};
    // Worst-case full blinding white across all 16 LEDs (960 mA active + 16 mA quiescent = 976 mA)
    for (auto& px : frame.pixels) {
        px = hal::Rgb8{255, 255, 255};
    }
    pet::HaloLightMapper::enforce_power_budget(frame);
    EXPECT_TRUE(frame.raw_current_ma > 900.0f);
    EXPECT_LE(frame.estimated_current_ma, pet::cfg::kHaloCurrentBudgetMa);
    EXPECT_TRUE(frame.throttle_scale < 0.50f);
    EXPECT_TRUE(frame.pixels[0].r > 0);  // still evenly lit, proportionally scaled

    // Stress test across every state & random color mix
    pet::HaloLightMapper mapper;
    for (int i = 0; i < 50; ++i) {
        auto hf = mapper.update(
            static_cast<pet::PetState>(i % 5),
            pet::PhysReactKind::UpsideDownPanic,
            pet::InteractKind::PetStroke,
            pet::SleepPhase::Sleeping,
            hal::Rgb8{255, 255, 255},
            1.0f,
            hal::Rgb8{255, 255, 255},
            static_cast<float>((i * 17) % 120 - 60),
            0.5f,
            0.033f,
            200.0f);
        EXPECT_LE(hf.estimated_current_ma, pet::cfg::kHaloCurrentBudgetMa);
    }
}

TEST_CASE(deterministic_sleep_to_dream_and_ten_presets) {
    pet::PetEngine eng;
    hal::SensorFrame s{};
    s.ambient_lux = 5.0f;  // dark room -> deterministic sleep sequence

    // Step through yawn (2.4s) -> drooping pitch toward -8 deg
    for (int i = 0; i < 60; ++i) eng.tick(s, 0.05f);
    EXPECT_EQ(eng.state(), pet::PetState::Sleep);
    EXPECT_EQ(eng.snapshot().sleep_phase, pet::SleepPhase::Sleeping);

    // Run 31 seconds of sleep -> MUST deterministically enter Dream!
    for (int i = 0; i < 620; ++i) eng.tick(s, 0.05f);
    EXPECT_EQ(eng.state(), pet::PetState::Dream);
    EXPECT_NEAR(eng.motion_output().commanded_pitch_deg, pet::cfg::kSleepDroopPitchDeg, 0.8f);

    // Verify all 10 DreamPresets exist, render cleanly, and 2.0s crossfade interpolates smoothly
    pet::DreamComposer composer;
    pet::SoftwareBlitter blitter;
    composer.set_immediate(pet::DreamId::StarrySky);
    composer.transition_to(pet::DreamId::Aurora, pet::cfg::kDreamFadeDurationS);
    for (int i = 0; i < 20; ++i) composer.update(0.05f, 18.0f, false);  // 1.0 s
    EXPECT_NEAR(composer.fade_progress(), 0.5f, 0.05f);
    for (int i = 0; i < 22; ++i) composer.update(0.05f, 18.0f, false);  // +1.1 s
    EXPECT_NEAR(composer.fade_progress(), 1.0f, 0.01f);

    for (std::size_t idx = 0; idx < static_cast<std::size_t>(pet::DreamId::Count); ++idx) {
        const auto id = static_cast<pet::DreamId>(idx);
        composer.set_immediate(id);
        composer.update(0.05f, 18.0f, false);
        composer.render(blitter, 1.0f);
        // Must paint non-black dream frame
        EXPECT_TRUE(blitter.framebuffer()[120 * pet::cfg::kScreenWidth + 240] != 0 ||
                    blitter.framebuffer()[360 * pet::cfg::kScreenWidth + 240] != 0);
    }
}

TEST_CASE(nine_activities_interrupt_and_resume_progress) {
    pet::PetEngine eng;
    hal::SensorFrame s{};
    s.ambient_lux = 180.0f;

    // Force-preview all 9 activities and verify each renders & advances progress
    for (std::size_t idx = 0; idx < static_cast<std::size_t>(pet::ActivityId::Count); ++idx) {
        pet::DebugOverrides ov{};
        ov.force_activity = true;
        ov.activity = static_cast<pet::ActivityId>(idx);
        eng.set_debug_overrides(ov);
        for (int f = 0; f < 40; ++f) eng.tick(s, 0.05f);
        eng.render();
        const auto snap = eng.snapshot();
        EXPECT_EQ(snap.activity, static_cast<pet::ActivityId>(idx));
        EXPECT_TRUE(snap.activity_progress > 0.05f && snap.activity_progress <= 1.0f);
    }

    // Verify interrupt by touch preserves activity progress across pause/resume
    pet::DebugOverrides ov{};
    ov.force_activity = true;
    ov.activity = pet::ActivityId::Plant;
    eng.set_debug_overrides(ov);
    for (int f = 0; f < 80; ++f) eng.tick(s, 0.05f);
    const float prog_before = eng.snapshot().activity_progress;
    EXPECT_TRUE(prog_before > 0.15f);

    // Interrupt with head pat
    s.touch_down = true;
    s.touch_tap_pulse = true;
    eng.tick(s, 0.05f);
    EXPECT_EQ(eng.state(), pet::PetState::Interact);
    s.touch_down = false;
    s.touch_tap_pulse = false;

    // Wait for interaction to finish and resume Plant
    for (int f = 0; f < 50; ++f) eng.tick(s, 0.05f);
    EXPECT_EQ(eng.state(), pet::PetState::IdleLife);
    EXPECT_EQ(eng.snapshot().activity, pet::ActivityId::Plant);
    EXPECT_GE(eng.snapshot().activity_progress, prog_before);
}

TEST_CASE(audio_synth_and_telemetry_json) {
    pet::SoundMapper sm;
    sm.trigger(pet::SoundCue::Purr, 0.8f);
    int16_t pcm[1024]{};
    sm.render_pcm(pcm, 1024);
    int max_abs = 0;
    for (int16_t v : pcm) {
        const int a = v < 0 ? -v : v;
        if (a > max_abs) max_abs = a;
    }
    EXPECT_TRUE(max_abs > 500);

    pet::PetEngine eng;
    char json[1024]{};
    const std::size_t n = pet::format_snapshot_json(eng.snapshot(), json, sizeof(json));
    EXPECT_TRUE(n > 100 && n < sizeof(json));
    EXPECT_TRUE(std::strstr(json, "\"state\":\"IdleLife\"") != nullptr);
    EXPECT_TRUE(std::strstr(json, "\"halo\":") != nullptr);
}

TEST_CASE(zero_heap_allocation_in_hot_loop) {
    pet::PetEngine eng;
    hal::SensorFrame s{};
    s.ambient_lux = 180.0f;
    int16_t pcm[512]{};

    // Warm-up one frame
    eng.tick(s, 0.016f);
    eng.render();
    eng.fill_audio_pcm(pcm, 512);

    g_alloc_count.store(0, std::memory_order_relaxed);
    g_track_allocs.store(true, std::memory_order_relaxed);

    for (int i = 0; i < 60; ++i) {
        s.user_present = (i == 20);
        s.touch_tap_pulse = (i == 30);
        s.touch_down = (i >= 30 && i < 38);
        eng.tick(s, 0.016f);
        eng.render();
        eng.fill_audio_pcm(pcm, 512);
        char buf[1024];
        pet::format_snapshot_json(eng.snapshot(), buf, sizeof(buf));
    }
    g_track_allocs.store(false, std::memory_order_relaxed);
    EXPECT_EQ(g_alloc_count.load(std::memory_order_relaxed), static_cast<std::size_t>(0));
}

TEST_CASE(route_a_pitch_and_circular_framebuffer) {
    EXPECT_EQ(pet::cfg::kScreenWidth, 466);
    EXPECT_EQ(pet::cfg::kScreenHeight, 466);
    EXPECT_NEAR(pet::cfg::kPitchSoftMaxDeg, 22.0f, 1e-5f);
    pet::PetEngine eng;
    hal::SensorFrame sensor{};
    for (std::size_t a = 0; a < static_cast<std::size_t>(pet::ActivityId::Count); ++a) {
        pet::DebugOverrides overrides{};
        overrides.force_activity = true;
        overrides.activity = static_cast<pet::ActivityId>(a);
        eng.set_debug_overrides(overrides);
        for (int i = 0; i < 400; ++i) {
            eng.tick(sensor, 0.05f);
            EXPECT_LE(eng.motion_output().commanded_pitch_deg, pet::cfg::kPitchSoftMaxDeg + 1e-4f);
        }
        eng.render();
        const uint16_t* pixels = eng.framebuffer();
        int pixels_outside = 0;
        for (int y = 0; y < pet::cfg::kScreenHeight; ++y) {
            for (int x = 0; x < pet::cfg::kScreenWidth; ++x) {
                const float dx = x + 0.5f - pet::cfg::kScreenCenter;
                const float dy = y + 0.5f - pet::cfg::kScreenCenter;
                if (dx * dx + dy * dy > pet::cfg::kScreenCenter * pet::cfg::kScreenCenter &&
                    pixels[y * pet::cfg::kScreenWidth + x] != 0) ++pixels_outside;
            }
        }
        EXPECT_EQ(pixels_outside, 0);
    }

    sensor.touch_down = true;
    sensor.touch_hold_s = 1.0f;
    for (int i = 0; i < 200; ++i) {
        eng.tick(sensor, 0.05f);
        EXPECT_LE(eng.motion_output().commanded_pitch_deg, pet::cfg::kPitchSoftMaxDeg + 1e-4f);
    }
}

TEST_CASE(route_a_sleep_detaches_and_wake_resynchronizes) {
    pet::MotionMapper mapper;
    pet::MotionTarget target{};
    target.pitch_deg = pet::cfg::kSleepDroopPitchDeg;
    target.max_speed_dps = 18.0f;
    target.allow_torque_release = true;
    hal::SensorFrame sensor{};
    auto out = mapper.update(target, sensor, 0.02f);
    EXPECT_TRUE(out.servo_cmd.torque_enable);
    for (int i = 0; i < 250; ++i) out = mapper.update(target, sensor, 0.02f);
    EXPECT_FALSE(out.servo_cmd.torque_enable);
    EXPECT_NEAR(out.commanded_yaw_deg, 0.0f, 0.1f);
    sensor.servo.valid = true;
    sensor.servo.pitch_deg = -4.0f;
    sensor.servo.yaw_deg = 7.0f;
    out = mapper.update(pet::MotionTarget{}, sensor, 0.02f);
    EXPECT_TRUE(out.servo_cmd.torque_enable);
    EXPECT_NEAR(out.commanded_pitch_deg, -4.0f, 0.2f);
    EXPECT_NEAR(out.commanded_yaw_deg, 7.0f, 0.2f);
}

TEST_CASE(route_a_phys_events_and_lag_spike) {
    pet::PetEngine eng;
    hal::SensorFrame sensor{};
    eng.tick(sensor, 0.02f);
    sensor.shake_event = true;
    eng.tick(sensor, 0.16f);
    sensor.shake_event = false;
    EXPECT_EQ(eng.state(), pet::PetState::PhysReact);
    // User arrives during the physical reaction; recovery must not replay greeting.
    sensor.user_present = true;
    sensor.touch_down = true;
    eng.tick(sensor, 0.05f);
    sensor.touch_down = false;
    for (int i = 0; i < 115; ++i) eng.tick(sensor, 0.05f);
    EXPECT_EQ(eng.state(), pet::PetState::IdleLife);
    eng.tick(sensor, 0.05f);
    EXPECT_EQ(eng.state(), pet::PetState::IdleLife);

    eng.set_time_scale(30.0f);
    const auto before = eng.snapshot();
    eng.tick(sensor, 0.5f);
    EXPECT_LE(eng.snapshot().sim_time_s - before.sim_time_s, 0.501f);
    EXPECT_TRUE(std::isfinite(eng.pose().eye_open));
}

TEST_CASE(route_a_rgb565_wire_order) {
    constexpr auto red = hal::Rgb565::from_rgb888(255, 0, 0);
    static_assert(red.value == 0xf800);
    static_assert(red.high_byte() == 0xf8);
    static_assert(red.low_byte() == 0x00);
    EXPECT_EQ(hal::Rgb565::from_rgb888(128, 128, 128).value, 0x8410);
}

int main() {
    return testfw::run_all();
}
