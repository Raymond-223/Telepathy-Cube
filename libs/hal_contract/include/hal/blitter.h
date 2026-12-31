#pragma once

#include <cstdint>

namespace hal {

struct Rgb565 {
    uint16_t value{0};

    constexpr Rgb565() = default;
    constexpr explicit Rgb565(uint16_t v) : value(v) {}

    static constexpr Rgb565 from_rgb888(uint8_t r, uint8_t g, uint8_t b) {
        return Rgb565(static_cast<uint16_t>(
            (((static_cast<uint16_t>(r) * 31u + 127u) / 255u) << 11) |
            (((static_cast<uint16_t>(g) * 63u + 127u) / 255u) << 5) |
            ((static_cast<uint16_t>(b) * 31u + 127u) / 255u)));
    }

    // CO5300 wire order is big endian; framebuffer words remain host endian.
    constexpr uint8_t high_byte() const { return static_cast<uint8_t>(value >> 8); }
    constexpr uint8_t low_byte() const { return static_cast<uint8_t>(value & 0xffu); }

    constexpr uint8_t r8() const {
        const uint8_t r5 = static_cast<uint8_t>((value >> 11) & 0x1Fu);
        return static_cast<uint8_t>((r5 << 3) | (r5 >> 2));
    }

    constexpr uint8_t g8() const {
        const uint8_t g6 = static_cast<uint8_t>((value >> 5) & 0x3Fu);
        return static_cast<uint8_t>((g6 << 2) | (g6 >> 4));
    }

    constexpr uint8_t b8() const {
        const uint8_t b5 = static_cast<uint8_t>(value & 0x1Fu);
        return static_cast<uint8_t>((b5 << 3) | (b5 >> 2));
    }
};

struct Rect {
    int16_t x{0};
    int16_t y{0};
    int16_t w{0};
    int16_t h{0};

    constexpr bool empty() const { return w <= 0 || h <= 0; }
    constexpr int16_t right() const { return static_cast<int16_t>(x + w); }
    constexpr int16_t bottom() const { return static_cast<int16_t>(y + h); }
};

class IBlitter {
public:
    virtual ~IBlitter() = default;

    virtual int width() const = 0;
    virtual int height() const = 0;
    virtual uint16_t* framebuffer() = 0;
    virtual const uint16_t* framebuffer() const = 0;

    virtual void clear(Rgb565 color) = 0;
    virtual void fill_rect(int x, int y, int w, int h, Rgb565 color, uint8_t alpha = 255) = 0;
    virtual void fill_vertical_gradient(int y0, int y1, Rgb565 top, Rgb565 bottom) = 0;
    virtual void fill_circle(float cx, float cy, float radius, Rgb565 color, uint8_t alpha = 255) = 0;
    virtual void fill_ellipse(float cx, float cy, float rx, float ry, Rgb565 color, uint8_t alpha = 255) = 0;
    virtual void fill_rounded_box(float cx, float cy, float half_w, float half_h, float radius,
                                  Rgb565 color, uint8_t alpha = 255) = 0;
    virtual void draw_capsule(float x0, float y0, float x1, float y1, float radius,
                              Rgb565 color, uint8_t alpha = 255) = 0;
    virtual void draw_arc(float cx, float cy, float radius, float thickness,
                          float start_rad, float end_rad, Rgb565 color, uint8_t alpha = 255) = 0;
    virtual void blend_pixel(int x, int y, Rgb565 color, uint8_t alpha) = 0;
    virtual void blend_glow_circle(float cx, float cy, float inner_r, float outer_r,
                                   Rgb565 color, float intensity) = 0;
    virtual void apply_vignette(float strength, Rgb565 tint) = 0;
    virtual void mark_dirty(Rect r) = 0;
    virtual Rect consume_dirty() = 0;
};

}  // namespace hal
