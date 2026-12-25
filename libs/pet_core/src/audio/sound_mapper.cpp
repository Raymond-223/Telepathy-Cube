#include "pet/sound_mapper.h"

#include <algorithm>
#include <cmath>

#include "pet/config.h"

namespace pet {

namespace {

constexpr float kTwoPi = 6.28318530718f;

inline float clampf(float v, float lo, float hi) {
    return (v < lo) ? lo : ((v > hi) ? hi : v);
}

float cue_duration(SoundCue cue) {
    switch (cue) {
        case SoundCue::None:      return 0.0f;
        case SoundCue::Purr:      return 1.05f;
        case SoundCue::Chirp:     return 0.24f;
        case SoundCue::Greet:     return 0.48f;
        case SoundCue::Yawn:      return 1.45f;
        case SoundCue::Dizzy:     return 0.95f;
        case SoundCue::Panic:     return 0.65f;
        case SoundCue::Relief:    return 0.62f;
        case SoundCue::Confused:  return 0.42f;
        case SoundCue::BubblePop: return 0.14f;
        case SoundCue::Splash:    return 0.36f;
        case SoundCue::Eureka:    return 0.56f;
        case SoundCue::Whistle:   return 0.68f;
        case SoundCue::PageTurn:  return 0.22f;
        case SoundCue::Sparkle:   return 0.34f;
        case SoundCue::Count:     break;
    }
    return 0.0f;
}

}  // namespace

SoundMapper::SoundMapper() {
    reset();
}

void SoundMapper::reset() {
    active_cue_ = SoundCue::None;
    elapsed_s_ = 0.0f;
    duration_s_ = 0.0f;
    phase_a_ = 0.0f;
    phase_b_ = 0.0f;
    lp_state_ = 0.0f;
}

void SoundMapper::trigger(SoundCue cue, float volume) {
    if (cue == SoundCue::None || cue == SoundCue::Count) return;
    active_cue_ = cue;
    elapsed_s_ = 0.0f;
    duration_s_ = cue_duration(cue);
    volume_ = clampf(volume, 0.0f, 1.0f);
    phase_a_ = 0.0f;
    phase_b_ = 0.0f;
}

float SoundMapper::next_noise() {
    uint32_t x = rng_;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    rng_ = x;
    return static_cast<float>(static_cast<int32_t>(x & 0xFFFFu) - 32768) / 32768.0f;
}

std::size_t SoundMapper::render_pcm(int16_t* out_samples, std::size_t count) {
    if (!out_samples || count == 0) return 0;

    const float inv_sr = 1.0f / static_cast<float>(cfg::kAudioSampleRateHz);
    for (std::size_t i = 0; i < count; ++i) {
        if (muted_ || active_cue_ == SoundCue::None) {
            out_samples[i] = 0;
            continue;
        }

        const float u = clampf(elapsed_s_ / std::max(0.01f, duration_s_), 0.0f, 1.0f);
        float s = 0.0f;
        float env = std::sin(u * 3.14159265f);

        switch (active_cue_) {
            case SoundCue::Purr: {
                // Soft warm WALL-E motor purr (~26 Hz AM modulation on 118 Hz + filtered whisper)
                const float am = 0.55f + 0.45f * std::sin(elapsed_s_ * kTwoPi * 26.0f);
                phase_a_ += 118.0f * inv_sr;
                const float body = std::sin(phase_a_ * kTwoPi) * 0.65f +
                                   std::sin(phase_a_ * kTwoPi * 2.0f) * 0.25f;
                const float n = next_noise();
                lp_state_ += (n - lp_state_) * 0.08f;
                env = std::min(1.0f, u / 0.15f) * std::min(1.0f, (1.0f - u) / 0.25f);
                s = (body + lp_state_ * 0.35f) * am * 0.48f;
                break;
            }
            case SoundCue::Chirp: {
                // Cute rising harmonic peep
                const float freq = 520.0f + 460.0f * (u * u);
                phase_a_ += freq * inv_sr;
                phase_b_ += (freq * 1.98f) * inv_sr;
                s = (std::sin(phase_a_ * kTwoPi) * 0.72f + std::sin(phase_b_ * kTwoPi) * 0.22f) * 0.55f;
                break;
            }
            case SoundCue::Greet: {
                // Two-syllable warm "ooh-ee!"
                const bool second = u > 0.42f;
                const float f = second ? (620.0f + 360.0f * ((u - 0.42f) / 0.58f))
                                       : (460.0f - 80.0f * (u / 0.42f));
                const float gap = (u > 0.38f && u < 0.44f) ? 0.15f : 1.0f;
                phase_a_ += f * inv_sr;
                phase_b_ += (f * 2.01f) * inv_sr;
                s = (std::sin(phase_a_ * kTwoPi) * 0.75f + std::sin(phase_b_ * kTwoPi) * 0.20f) * gap * 0.52f;
                break;
            }
            case SoundCue::Yawn: {
                // Gentle descending sigh-hum with soft breath noise
                const float f = 430.0f * (1.0f - 0.56f * u) + 12.0f * std::sin(elapsed_s_ * kTwoPi * 4.5f);
                phase_a_ += f * inv_sr;
                const float breath = next_noise();
                lp_state_ += (breath - lp_state_) * 0.04f;
                s = (std::sin(phase_a_ * kTwoPi) * 0.46f + lp_state_ * 0.50f) * 0.58f;
                break;
            }
            case SoundCue::Dizzy: {
                // Wobbling cartoon spiral tone
                const float f = 420.0f + 165.0f * std::sin(elapsed_s_ * kTwoPi * 6.5f) - 120.0f * u;
                phase_a_ += f * inv_sr;
                s = std::sin(phase_a_ * kTwoPi) * 0.50f;
                break;
            }
            case SoundCue::Panic: {
                // Fast nervous rising chirp-tremolo
                const float trem = 0.65f + 0.35f * std::sin(elapsed_s_ * kTwoPi * 16.0f);
                const float f = 560.0f + 420.0f * std::sin(u * 3.14159f) + 70.0f * std::sin(elapsed_s_ * kTwoPi * 24.0f);
                phase_a_ += f * inv_sr;
                s = std::sin(phase_a_ * kTwoPi) * trem * 0.50f;
                break;
            }
            case SoundCue::Relief: {
                // Soft settling exhale descending chord
                const float f = 540.0f - 230.0f * u;
                phase_a_ += f * inv_sr;
                phase_b_ += (f * 1.5f) * inv_sr;
                s = (std::sin(phase_a_ * kTwoPi) * 0.55f + std::sin(phase_b_ * kTwoPi) * 0.25f) * 0.48f;
                break;
            }
            case SoundCue::Confused: {
                // Cute questioning upward hook "hmmm?"
                const float f = 320.0f + 270.0f * std::pow(u, 1.4f);
                phase_a_ += f * inv_sr;
                s = (std::sin(phase_a_ * kTwoPi) * 0.78f + std::sin(phase_a_ * kTwoPi * 2.0f) * 0.18f) * 0.48f;
                break;
            }
            case SoundCue::BubblePop: {
                const float f = 680.0f + 980.0f * u;
                phase_a_ += f * inv_sr;
                env = (1.0f - u) * (1.0f - u);
                s = std::sin(phase_a_ * kTwoPi) * 0.45f;
                break;
            }
            case SoundCue::Splash: {
                const float n = next_noise();
                lp_state_ += (n - lp_state_) * 0.18f;
                env = std::sin(std::min(1.0f, u * 3.0f) * 1.57f) * (1.0f - u);
                s = lp_state_ * 0.65f;
                break;
            }
            case SoundCue::Eureka: {
                // Bright bell arpeggio (C6 -> E6 -> G6)
                const float f = (u < 0.33f) ? 1046.5f : ((u < 0.66f) ? 1318.5f : 1568.0f);
                phase_a_ += f * inv_sr;
                env = std::min(1.0f, u * 12.0f) * (1.0f - u * 0.85f);
                s = std::sin(phase_a_ * kTwoPi) * 0.42f;
                break;
            }
            case SoundCue::Whistle: {
                // Innocent gentle two-note whistle
                const float f = (u < 0.5f) ? (920.0f + 90.0f * u) : (1120.0f - 80.0f * (u - 0.5f));
                phase_a_ += f * inv_sr;
                s = std::sin(phase_a_ * kTwoPi) * 0.36f;
                break;
            }
            case SoundCue::PageTurn: {
                const float n = next_noise();
                lp_state_ += (n - lp_state_) * 0.25f;
                s = (n - lp_state_) * 0.24f;
                break;
            }
            case SoundCue::Sparkle: {
                const float f = 1480.0f + 620.0f * std::sin(u * 6.283f);
                phase_a_ += f * inv_sr;
                env = (1.0f - u);
                s = std::sin(phase_a_ * kTwoPi) * 0.34f;
                break;
            }
            default:
                break;
        }

        const float out_f = clampf(s * env * volume_, -0.95f, 0.95f);
        out_samples[i] = static_cast<int16_t>(out_f * 32767.0f);

        elapsed_s_ += inv_sr;
        if (elapsed_s_ >= duration_s_) {
            active_cue_ = SoundCue::None;
        }
    }
    return count;
}

}  // namespace pet
