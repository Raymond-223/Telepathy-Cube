#pragma once

#include <cstddef>
#include <cstdint>

namespace hal {

class IAudioOut {
public:
    virtual ~IAudioOut() = default;

    virtual uint32_t sample_rate_hz() const = 0;
    virtual std::size_t write_pcm_s16(const int16_t* mono_samples, std::size_t count) = 0;
};

}  // namespace hal
