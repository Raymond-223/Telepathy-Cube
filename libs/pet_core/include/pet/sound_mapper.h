#pragma once

#include <cstddef>
#include <cstdint>

#include "pet/types.h"

namespace pet {

class SoundMapper {
public:
    SoundMapper();

    void reset();
    void trigger(SoundCue cue, float volume = 0.72f);
    void set_muted(bool muted) { muted_ = muted; }
    bool muted() const { return muted_; }
    bool is_playing() const { return active_cue_ != SoundCue::None; }
    SoundCue active_cue() const { return active_cue_; }

    // Lock-free, zero-allocation PCM mono 16-bit synthesis at cfg::kAudioSampleRateHz
    std::size_t render_pcm(int16_t* out_samples, std::size_t count);

private:
    float next_noise();

    SoundCue active_cue_{SoundCue::None};
    float elapsed_s_{0.0f};
    float duration_s_{0.0f};
    float phase_a_{0.0f};
    float phase_b_{0.0f};
    float volume_{0.72f};
    float lp_state_{0.0f};
    uint32_t rng_{0x89ABCDEFu};
    bool muted_{false};
};

}  // namespace pet
