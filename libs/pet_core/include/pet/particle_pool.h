#pragma once

#include <array>
#include <cstddef>
#include <cstdint>

#include "hal/blitter.h"

namespace pet {

struct Particle {
    float x{0.0f};
    float y{0.0f};
    float vx{0.0f};
    float vy{0.0f};
    float radius{2.0f};
    float age{0.0f};
    float life{1.0f};
    float phase{0.0f};
    hal::Rgb565 color{};
    bool active{false};
    bool additive_glow{false};
    bool ring_only{false};
};

template <std::size_t Capacity>
class ParticlePool {
public:
    static constexpr std::size_t capacity() { return Capacity; }

    void clear() {
        for (auto& p : particles_) {
            p.active = false;
        }
        active_count_ = 0;
        cursor_ = 0;
    }

    Particle* spawn(float x, float y, float vx, float vy, float radius, float life,
                    hal::Rgb565 color, bool additive_glow = false, bool ring_only = false,
                    float phase = 0.0f) {
        for (std::size_t i = 0; i < Capacity; ++i) {
            const std::size_t idx = (cursor_ + i) % Capacity;
            if (!particles_[idx].active) {
                Particle& p = particles_[idx];
                p.x = x;
                p.y = y;
                p.vx = vx;
                p.vy = vy;
                p.radius = radius;
                p.age = 0.0f;
                p.life = (life > 0.01f) ? life : 0.01f;
                p.phase = phase;
                p.color = color;
                p.active = true;
                p.additive_glow = additive_glow;
                p.ring_only = ring_only;
                cursor_ = (idx + 1) % Capacity;
                ++active_count_;
                return &p;
            }
        }
        return nullptr;
    }

    void update(float dt, float drag = 0.0f, float gravity_y = 0.0f) {
        std::size_t alive = 0;
        const float damp = (drag > 0.0f) ? (1.0f - drag * dt) : 1.0f;
        const float safe_damp = (damp < 0.0f) ? 0.0f : damp;
        for (auto& p : particles_) {
            if (!p.active) continue;
            p.age += dt;
            if (p.age >= p.life) {
                p.active = false;
                continue;
            }
            p.vy += gravity_y * dt;
            p.vx *= safe_damp;
            p.vy *= safe_damp;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            ++alive;
        }
        active_count_ = alive;
    }

    void render(hal::IBlitter& b, float opacity = 1.0f) const {
        if (opacity <= 0.001f) return;
        for (const auto& p : particles_) {
            if (!p.active) continue;
            const float u = p.age / p.life;
            // smooth fade in & fade out envelope
            float env = 1.0f;
            if (u < 0.15f) env = u / 0.15f;
            else if (u > 0.72f) env = (1.0f - u) / 0.28f;
            if (env < 0.0f) env = 0.0f;
            const float a = env * opacity;
            if (a <= 0.01f) continue;

            if (p.ring_only) {
                b.draw_arc(p.x, p.y, p.radius, 2.2f, 0.0f, 6.2831853f, p.color,
                           static_cast<uint8_t>(a * 215.0f));
                b.fill_circle(p.x - p.radius * 0.32f, p.y - p.radius * 0.32f,
                              p.radius * 0.18f, hal::Rgb565::from_rgb888(255, 248, 224),
                              static_cast<uint8_t>(a * 200.0f));
            } else if (p.additive_glow) {
                b.blend_glow_circle(p.x, p.y, p.radius * 0.35f, p.radius * 2.4f, p.color, a * 0.85f);
                b.fill_circle(p.x, p.y, p.radius * 0.65f, p.color, static_cast<uint8_t>(a * 240.0f));
            } else {
                b.fill_circle(p.x, p.y, p.radius, p.color, static_cast<uint8_t>(a * 230.0f));
            }
        }
    }

    std::size_t active_count() const { return active_count_; }
    const std::array<Particle, Capacity>& items() const { return particles_; }
    std::array<Particle, Capacity>& items() { return particles_; }

private:
    std::array<Particle, Capacity> particles_{};
    std::size_t active_count_{0};
    std::size_t cursor_{0};
};

}  // namespace pet
