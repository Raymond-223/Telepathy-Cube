#pragma once

#include <cstddef>
#include <cstdint>

namespace hal {

struct Rgb8 {
    uint8_t r{0};
    uint8_t g{0};
    uint8_t b{0};
};

class ILedRing {
public:
    virtual ~ILedRing() = default;

    virtual std::size_t led_count() const = 0;
    virtual bool show(const Rgb8* pixels, std::size_t count) = 0;
};

}  // namespace hal
