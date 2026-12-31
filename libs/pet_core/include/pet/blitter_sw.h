#pragma once

#include <cstdint>

#include "hal/blitter.h"
#include "pet/config.h"

namespace pet {

class SoftwareBlitter final : public hal::IBlitter {
public:
#ifdef ESP_PLATFORM
    explicit SoftwareBlitter(uint16_t* framebuffer);
#else
    explicit SoftwareBlitter(uint16_t* framebuffer = nullptr);
#endif
    SoftwareBlitter(const SoftwareBlitter&) = delete;
    SoftwareBlitter& operator=(const SoftwareBlitter&) = delete;
    void mask_circular();

    int width() const override { return cfg::kScreenWidth; }
    int height() const override { return cfg::kScreenHeight; }
    uint16_t* framebuffer() override { return fb_; }
    const uint16_t* framebuffer() const override { return fb_; }

    void clear(hal::Rgb565 color) override;
    void fill_rect(int x, int y, int w, int h, hal::Rgb565 color, uint8_t alpha = 255) override;
    void fill_vertical_gradient(int y0, int y1, hal::Rgb565 top, hal::Rgb565 bottom) override;
    void fill_circle(float cx, float cy, float radius, hal::Rgb565 color, uint8_t alpha = 255) override;
    void fill_ellipse(float cx, float cy, float rx, float ry, hal::Rgb565 color, uint8_t alpha = 255) override;
    void fill_rounded_box(float cx, float cy, float half_w, float half_h, float radius,
                          hal::Rgb565 color, uint8_t alpha = 255) override;
    void draw_capsule(float x0, float y0, float x1, float y1, float radius,
                      hal::Rgb565 color, uint8_t alpha = 255) override;
    void draw_arc(float cx, float cy, float radius, float thickness,
                  float start_rad, float end_rad, hal::Rgb565 color, uint8_t alpha = 255) override;
    void blend_pixel(int x, int y, hal::Rgb565 color, uint8_t alpha) override;
    void blend_glow_circle(float cx, float cy, float inner_r, float outer_r,
                           hal::Rgb565 color, float intensity) override;
    void apply_vignette(float strength, hal::Rgb565 tint) override;
    void mark_dirty(hal::Rect r) override;
    hal::Rect consume_dirty() override;

    static hal::Rgb565 lerp_rgb565(hal::Rgb565 a, hal::Rgb565 b, float t);
    static hal::Rgb565 blend_rgb565(hal::Rgb565 dst, hal::Rgb565 src, uint8_t alpha);
    static hal::Rgb565 add_rgb565(hal::Rgb565 dst, hal::Rgb565 src, uint8_t alpha);

private:
    #ifndef ESP_PLATFORM
    alignas(16) uint16_t desktop_fb_[cfg::kScreenWidth * cfg::kScreenHeight]{};
#endif
    uint16_t* fb_;
    hal::Rect dirty_{};
};

}  // namespace pet
