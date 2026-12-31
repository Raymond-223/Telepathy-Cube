#include "pet/dream_composer.h"

#include <algorithm>
#include <cmath>

#include "pet/blitter_sw.h"
#include "pet/config.h"

namespace pet {

namespace {

inline float clamp01(float v) {
    if (v < 0.0f) return 0.0f;
    if (v > 1.0f) return 1.0f;
    return v;
}

inline hal::Rgb8 lerp8(hal::Rgb8 a, hal::Rgb8 b, float t) {
    t = clamp01(t);
    return hal::Rgb8{
        static_cast<uint8_t>(a.r + (b.r - a.r) * t),
        static_cast<uint8_t>(a.g + (b.g - a.g) * t),
        static_cast<uint8_t>(a.b + (b.b - a.b) * t)
    };
}

inline hal::Rgb565 to565(hal::Rgb8 c, float scale = 1.0f) {
    scale = clamp01(scale);
    return hal::Rgb565::from_rgb888(
        static_cast<uint8_t>(c.r * scale),
        static_cast<uint8_t>(c.g * scale),
        static_cast<uint8_t>(c.b * scale));
}

inline DreamPreset blend_preset(const DreamPreset& a, const DreamPreset& b, float t) {
    DreamPreset out = (t < 0.5f) ? a : b;
    out.sky_top = lerp8(a.sky_top, b.sky_top, t);
    out.sky_bottom = lerp8(a.sky_bottom, b.sky_bottom, t);
    out.ridge_far = lerp8(a.ridge_far, b.ridge_far, t);
    out.ridge_mid = lerp8(a.ridge_mid, b.ridge_mid, t);
    out.accent_glow = lerp8(a.accent_glow, b.accent_glow, t);
    out.particle_color = lerp8(a.particle_color, b.particle_color, t);
    out.vignette_tint = lerp8(a.vignette_tint, b.vignette_tint, t);
    out.halo_color = lerp8(a.halo_color, b.halo_color, t);
    out.wave_amp_far = a.wave_amp_far + (b.wave_amp_far - a.wave_amp_far) * t;
    out.wave_freq_far = a.wave_freq_far + (b.wave_freq_far - a.wave_freq_far) * t;
    out.wave_speed_far = a.wave_speed_far + (b.wave_speed_far - a.wave_speed_far) * t;
    out.wave_amp_mid = a.wave_amp_mid + (b.wave_amp_mid - a.wave_amp_mid) * t;
    out.wave_freq_mid = a.wave_freq_mid + (b.wave_freq_mid - a.wave_freq_mid) * t;
    out.wave_speed_mid = a.wave_speed_mid + (b.wave_speed_mid - a.wave_speed_mid) * t;
    out.ribbon_strength = a.ribbon_strength + (b.ribbon_strength - a.ribbon_strength) * t;
    out.vignette_strength = a.vignette_strength + (b.vignette_strength - a.vignette_strength) * t;
    return out;
}

}  // namespace

DreamComposer::DreamComposer() {
    reset(DreamId::StarrySky);
}

void DreamComposer::reset(DreamId initial) {
    previous_ = initial;
    current_ = initial;
    fade_t_ = 1.0f;
    fade_duration_ = cfg::kDreamFadeDurationS;
    scene_time_ = 0.0f;
    cycle_elapsed_ = 0.0f;
    spawn_accum_ = 0.0f;
    particles_.clear();
}

void DreamComposer::transition_to(DreamId next, float fade_duration_s) {
    if (next == current_ && fade_t_ >= 1.0f) return;
    previous_ = current_;
    current_ = next;
    fade_duration_ = std::max(0.1f, fade_duration_s);
    fade_t_ = 0.0f;
    cycle_elapsed_ = 0.0f;
}

void DreamComposer::set_immediate(DreamId target) {
    previous_ = target;
    current_ = target;
    fade_t_ = 1.0f;
    cycle_elapsed_ = 0.0f;
}

float DreamComposer::rand01() {
    uint32_t x = rng_;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    rng_ = x;
    return static_cast<float>(x & 0x00FFFFFFu) / static_cast<float>(0x01000000u);
}

void DreamComposer::spawn_dream_particle(const DreamPreset& p) {
    const float x = p.rain_mode ? (rand01() * (cfg::kScreenWidth + 60.0f)) : (rand01() * cfg::kScreenWidth);
    const float y = p.rain_mode ? -10.0f : (100.0f + rand01() * 340.0f);
    const float vx = p.particle_speed_x + (rand01() - 0.5f) * (p.rain_mode ? 10.0f : 18.0f);
    const float vy = p.particle_speed_y * (0.75f + rand01() * 0.55f);
    const float rad = p.rain_mode ? 1.8f : (2.4f + rand01() * 3.6f);
    const float life = p.rain_mode ? 2.8f : (3.0f + rand01() * 3.2f);
    particles_.spawn(x, y, vx, vy, rad, life, to565(p.particle_color), p.particle_glow, false);
}

void DreamComposer::update(float dt, float cycle_duration_s, bool auto_cycle) {
    dt = std::clamp(dt, 0.0f, cfg::kMaxStepDtS);
    scene_time_ += dt;

    if (fade_t_ < 1.0f) {
        fade_t_ = clamp01(fade_t_ + dt / std::max(0.1f, fade_duration_));
    }

    if (auto_cycle && cycle_duration_s > 1.0f) {
        cycle_elapsed_ += dt;
        if (cycle_elapsed_ >= cycle_duration_s) {
            const std::size_t next_idx = (static_cast<std::size_t>(current_) + 1) %
                                         static_cast<std::size_t>(DreamId::Count);
            transition_to(static_cast<DreamId>(next_idx), cfg::kDreamFadeDurationS);
        }
    }

    const DreamPreset& cur = get_dream_preset(current_);
    const float spawn_rate = cur.rain_mode ? 26.0f : 10.5f;
    spawn_accum_ += dt * spawn_rate;
    while (spawn_accum_ >= 1.0f) {
        spawn_accum_ -= 1.0f;
        spawn_dream_particle(cur);
    }

    particles_.update(dt, cur.rain_mode ? 0.0f : 0.05f, 0.0f);
}

hal::Rgb8 DreamComposer::blended_halo_color() const {
    const float s = fade_t_ * fade_t_ * (3.0f - 2.0f * fade_t_);
    return lerp8(get_dream_preset(previous_).halo_color,
                 get_dream_preset(current_).halo_color, s);
}

void DreamComposer::render(hal::IBlitter& b, float ambient_dim) const {
    const float dim = clamp01(ambient_dim);
    const float smooth_t = fade_t_ * fade_t_ * (3.0f - 2.0f * fade_t_);
    const DreamPreset p = blend_preset(get_dream_preset(previous_), get_dream_preset(current_), smooth_t);

    // Layer 0: Atmospheric vertical sky gradient
    b.fill_vertical_gradient(0, cfg::kScreenHeight, to565(p.sky_top, dim), to565(p.sky_bottom, dim));

    // Soft lunar / celestial glow orb in upper sky
    const float orb_x = 312.0f + std::sin(scene_time_ * 0.14f) * 28.0f;
    const float orb_y = 112.0f + std::cos(scene_time_ * 0.11f) * 14.0f;
    b.blend_glow_circle(orb_x, orb_y, 16.0f, 138.0f, to565(p.accent_glow, dim), 0.32f);
    b.fill_circle(orb_x, orb_y, 26.0f, to565(p.particle_color, dim), 175);

    // Layer 1a: Silky per-column Gaussian harmonic ribbons (aurora / cloud / mirage — zero capsule banding!)
    if (p.ribbon_strength > 0.04f) {
        uint16_t* fb_rib = b.framebuffer();
        const hal::Rgb565 rib_c = to565(p.accent_glow, dim);
        const hal::Rgb565 rib_c2 = to565(p.particle_color, dim);
        const float max_alpha = std::min(0.62f, p.ribbon_strength * 0.58f);
        for (int band = 0; band < 3; ++band) {
            const float base_y = 118.0f + static_cast<float>(band) * 48.0f;
            const float sigma = 20.0f + static_cast<float>(band) * 9.0f;
            const float inv_2s2 = 1.0f / (2.0f * sigma * sigma);
            const float band_gain = max_alpha / (1.0f + static_cast<float>(band) * 0.55f);
            const hal::Rgb565 col = (band == 0) ? rib_c : SoftwareBlitter::lerp_rgb565(rib_c, rib_c2, 0.35f);
            for (int x = 0; x < cfg::kScreenWidth; ++x) {
                const float fx = static_cast<float>(x);
                const float cy = base_y +
                    std::sin(fx * 0.012f + scene_time_ * (0.38f + band * 0.11f) + band * 1.5f) * 26.0f +
                    std::cos(fx * 0.023f - scene_time_ * 0.24f) * 14.0f;
                const float shimmer = 0.65f + 0.35f * std::sin(fx * 0.045f - scene_time_ * 0.7f + band * 2.1f);
                const int y_lo = std::max(0, static_cast<int>(cy - sigma * 2.5f));
                const int y_hi = std::min(cfg::kScreenHeight, static_cast<int>(cy + sigma * 2.5f));
                for (int y = y_lo; y < y_hi; ++y) {
                    const float dy = static_cast<float>(y) - cy;
                    const float w = std::exp(-(dy * dy) * inv_2s2) * band_gain * shimmer;
                    const uint8_t a = static_cast<uint8_t>(std::min(255.0f, w * 255.0f));
                    if (a < 2) continue;
                    uint16_t& px = fb_rib[y * cfg::kScreenWidth + x];
                    px = SoftwareBlitter::add_rgb565(hal::Rgb565(px), col, a).value;
                }
            }
        }
    }

    // Layer 1b: Far & mid waveform parallax silhouettes (fast vertical column spans)
    uint16_t* fb = b.framebuffer();
    const uint16_t far_c = to565(p.ridge_far, dim).value;
    const uint16_t mid_c = to565(p.ridge_mid, dim).value;

    for (int x = 0; x < cfg::kScreenWidth; ++x) {
        const float fx = static_cast<float>(x);
        const float h_far = 312.0f +
            std::sin(fx * p.wave_freq_far + scene_time_ * p.wave_speed_far) * p.wave_amp_far +
            std::sin(fx * p.wave_freq_far * 2.1f - scene_time_ * p.wave_speed_far * 0.6f) * (p.wave_amp_far * 0.35f);
        const float h_mid = 368.0f +
            std::sin(fx * p.wave_freq_mid - scene_time_ * p.wave_speed_mid + 1.2f) * p.wave_amp_mid +
            std::cos(fx * p.wave_freq_mid * 1.8f + scene_time_ * p.wave_speed_mid * 0.5f) * (p.wave_amp_mid * 0.32f);

        const int y_far = std::clamp(static_cast<int>(h_far), 180, cfg::kScreenHeight);
        const int y_mid = std::clamp(static_cast<int>(h_mid), 220, cfg::kScreenHeight);

        for (int y = y_far; y < y_mid; ++y) fb[y * cfg::kScreenWidth + x] = far_c;
        for (int y = y_mid; y < cfg::kScreenHeight; ++y) fb[y * cfg::kScreenWidth + x] = mid_c;
    }

    // Layer 2: Fixed-capacity ParticlePool<128> dream motes / rain streaks
    if (p.rain_mode) {
        const hal::Rgb565 rc = to565(p.particle_color, dim);
        for (const auto& pt : particles_.items()) {
            if (!pt.active) continue;
            b.draw_capsule(pt.x, pt.y, pt.x - 4.0f, pt.y + 18.0f, 1.0f, rc, 155);
        }
    } else {
        particles_.render(b, 0.92f * dim);
    }

    // Layer 3: Gentle foreground breathing vignette + cozy sleeping eyes echo
    const float breath = 0.04f * std::sin(scene_time_ * 0.9f);
    b.apply_vignette(p.vignette_strength + breath, to565(p.vignette_tint, dim));

    // Tiny dreamy serene eyelids silhouette centered softly
    const hal::Rgb565 eye_col = to565(p.particle_color, dim * 0.55f);
    b.draw_arc(178.0f, 224.0f, 36.0f, 4.5f, 0.96f, 2.18f, eye_col, 145);
    b.draw_arc(302.0f, 224.0f, 36.0f, 4.5f, 0.96f, 2.18f, eye_col, 145);
}

}  // namespace pet
