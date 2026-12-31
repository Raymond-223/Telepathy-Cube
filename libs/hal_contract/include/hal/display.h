#pragma once

#include <cstdint>

#include "hal/blitter.h"

namespace hal {

class IDisplay {
public:
    virtual ~IDisplay() = default;

    virtual int width() const = 0;
    virtual int height() const = 0;
    // Host-endian RGB565 words. Flush must finish reading the buffer before returning.
    // Panel-specific wire byte order conversion belongs to the display driver.
    virtual bool flush(const uint16_t* rgb565_buffer, Rect dirty_region) = 0;
};

}  // namespace hal
