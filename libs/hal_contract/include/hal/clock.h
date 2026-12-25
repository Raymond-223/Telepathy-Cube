#pragma once

#include <cstdint>

namespace hal {

class IClock {
public:
    virtual ~IClock() = default;

    virtual uint64_t now_us() const = 0;
    virtual float now_s() const { return static_cast<float>(now_us()) * 1.0e-6f; }
};

}  // namespace hal
