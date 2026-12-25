#pragma once

#include <array>

#include "hal/blitter.h"
#include "pet/particle_pool.h"
#include "pet/types.h"

namespace pet {

struct DreamPreset {
    DreamId id{DreamId::StarrySky};
    hal::Rgb8 sky_top{};
    hal::Rgb8 sky_bottom{};
    hal::Rgb8 ridge_far{};
    hal::Rgb8 ridge_mid{};
    hal::Rgb8 accent_glow{};
    hal::Rgb8 particle_color{};
    hal::Rgb8 vignette_tint{};
    hal::Rgb8 halo_color{};
    float wave_amp_far{26.0f};
    float wave_freq_far{0.014f};
    float wave_speed_far{0.18f};
    float wave_amp_mid{22.0f};
    float wave_freq_mid{0.022f};
    float wave_speed_mid{0.34f};
    float ribbon_strength{0.0f};
    float particle_speed_x{0.0f};
    float particle_speed_y{-14.0f};
    float vignette_strength{0.42f};
    bool particle_glow{true};
    bool rain_mode{false};
};

const std::array<DreamPreset, static_cast<std::size_t>(DreamId::Count)>& dream_presets();
const DreamPreset& get_dream_preset(DreamId id);

class DreamComposer {
public:
    DreamComposer();

    void reset(DreamId initial);
    void transition_to(DreamId next, float fade_duration_s);
    void set_immediate(DreamId target);
    void update(float dt, float cycle_duration_s, bool auto_cycle);
    void render(hal::IBlitter& blitter, float ambient_dim = 1.0f) const;

    DreamId current_dream() const { return current_; }
    DreamId previous_dream() const { return previous_; }
    float fade_progress() const { return fade_t_; }
    hal::Rgb8 blended_halo_color() const;

private:
    void spawn_dream_particle(const DreamPreset& preset);
    float rand01();

    DreamId previous_{DreamId::StarrySky};
    DreamId current_{DreamId::StarrySky};
    float fade_t_{1.0f};
    float fade_duration_{2.0f};
    float scene_time_{0.0f};
    float cycle_elapsed_{0.0f};
    float spawn_accum_{0.0f};
    uint32_t rng_{0xCAFEBABEu};
    ParticlePool<128> particles_{};
};

}  // namespace pet
