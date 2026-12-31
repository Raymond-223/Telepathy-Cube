#include "pet/blitter_sw.h"

#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstring>

namespace pet {

namespace {

inline uint16_t pack_rgb888(int r, int g, int b) {
    if (r < 0) r = 0; else if (r > 255) r = 255;
    if (g < 0) g = 0; else if (g > 255) g = 255;
    if (b < 0) b = 0; else if (b > 255) b = 255;
    return hal::Rgb565::from_rgb888(static_cast<uint8_t>(r), static_cast<uint8_t>(g),
                                    static_cast<uint8_t>(b)).value;
}

inline float clamp01(float v) {
    if (v < 0.0f) return 0.0f;
    if (v > 1.0f) return 1.0f;
    return v;
}

inline float smoothstep(float e0, float e1, float x) {
    const float t = clamp01((x - e0) / (e1 - e0));
    return t * t * (3.0f - 2.0f * t);
}

inline hal::Rect intersect_screen(int x0, int y0, int x1, int y1) {
    x0 = std::max(0, x0);
    y0 = std::max(0, y0);
    x1 = std::min(cfg::kScreenWidth, x1);
    y1 = std::min(cfg::kScreenHeight, y1);
    if (x1 <= x0 || y1 <= y0) return {};
    return hal::Rect{
        static_cast<int16_t>(x0),
        static_cast<int16_t>(y0),
        static_cast<int16_t>(x1 - x0),
        static_cast<int16_t>(y1 - y0)
    };
}

}  // namespace

SoftwareBlitter::SoftwareBlitter(uint16_t* framebuffer)
#ifndef ESP_PLATFORM
    : fb_(framebuffer ? framebuffer : desktop_fb_) {
#else
    : fb_(framebuffer) {
#endif
    assert(fb_ != nullptr);
    clear(hal::Rgb565(0));
}

hal::Rgb565 SoftwareBlitter::lerp_rgb565(hal::Rgb565 a, hal::Rgb565 b, float t) {
    t = clamp01(t);
    const int r = static_cast<int>(a.r8() + (b.r8() - a.r8()) * t);
    const int g = static_cast<int>(a.g8() + (b.g8() - a.g8()) * t);
    const int bl = static_cast<int>(a.b8() + (b.b8() - a.b8()) * t);
    return hal::Rgb565(pack_rgb888(r, g, bl));
}

hal::Rgb565 SoftwareBlitter::blend_rgb565(hal::Rgb565 dst, hal::Rgb565 src, uint8_t alpha) {
    if (alpha == 0) return dst;
    if (alpha == 255) return src;
    const uint32_t a = alpha;
    const uint32_t inv = 255u - a;
    const int r = static_cast<int>((dst.r8() * inv + src.r8() * a + 127u) / 255u);
    const int g = static_cast<int>((dst.g8() * inv + src.g8() * a + 127u) / 255u);
    const int b = static_cast<int>((dst.b8() * inv + src.b8() * a + 127u) / 255u);
    return hal::Rgb565(pack_rgb888(r, g, b));
}

hal::Rgb565 SoftwareBlitter::add_rgb565(hal::Rgb565 dst, hal::Rgb565 src, uint8_t alpha) {
    if (alpha == 0) return dst;
    const int r = dst.r8() + static_cast<int>((src.r8() * static_cast<uint32_t>(alpha)) / 255u);
    const int g = dst.g8() + static_cast<int>((src.g8() * static_cast<uint32_t>(alpha)) / 255u);
    const int b = dst.b8() + static_cast<int>((src.b8() * static_cast<uint32_t>(alpha)) / 255u);
    return hal::Rgb565(pack_rgb888(r, g, b));
}

void SoftwareBlitter::mark_dirty(hal::Rect r) {
    if (r.empty()) return;
    if (dirty_.empty()) {
        dirty_ = r;
        return;
    }
    const int16_t nx0 = std::min(dirty_.x, r.x);
    const int16_t ny0 = std::min(dirty_.y, r.y);
    const int16_t nx1 = std::max(dirty_.right(), r.right());
    const int16_t ny1 = std::max(dirty_.bottom(), r.bottom());
    dirty_ = hal::Rect{nx0, ny0, static_cast<int16_t>(nx1 - nx0), static_cast<int16_t>(ny1 - ny0)};
}

hal::Rect SoftwareBlitter::consume_dirty() {
    const hal::Rect out = dirty_;
    dirty_ = {};
    return out;
}

void SoftwareBlitter::clear(hal::Rgb565 color) {
    constexpr std::size_t kPixels = static_cast<std::size_t>(cfg::kScreenWidth) * cfg::kScreenHeight;
    if (color.value == 0) {
        std::memset(fb_, 0, kPixels * sizeof(*fb_));
    } else {
        for (std::size_t i = 0; i < kPixels; ++i) {
            fb_[i] = color.value;
        }
    }
    mark_dirty(hal::Rect{0, 0, cfg::kScreenWidth, cfg::kScreenHeight});
}

void SoftwareBlitter::mask_circular() {
    // Pixel centers are half-integer. Zero the invisible corners for physical
    // panel transfers and desktop previews.
    constexpr float radius = cfg::kScreenWidth * 0.5f;
    for (int y = 0; y < cfg::kScreenHeight; ++y) {
        const float dy = y + 0.5f - radius;
        const float span = std::sqrt(radius * radius - dy * dy);
        const int left = static_cast<int>(std::ceil(radius - span - 0.5f));
        const int right = static_cast<int>(std::floor(radius + span - 0.5f)) + 1;
        auto* row = fb_ + y * cfg::kScreenWidth;
        std::fill(row, row + left, uint16_t{0});
        std::fill(row + right, row + cfg::kScreenWidth, uint16_t{0});
    }
}

void SoftwareBlitter::fill_rect(int x, int y, int w, int h, hal::Rgb565 color, uint8_t alpha) {
    const hal::Rect rc = intersect_screen(x, y, x + w, y + h);
    if (rc.empty() || alpha == 0) return;

    const int sr = color.r8();
    const int sg = color.g8();
    const int sb = color.b8();
    for (int py = rc.y; py < rc.bottom(); ++py) {
        uint16_t* row = fb_ + py * cfg::kScreenWidth;
        if (alpha == 255) {
            for (int px = rc.x; px < rc.right(); ++px) row[px] = color.value;
        } else {
            const uint32_t inv = 255u - alpha;
            for (int px = rc.x; px < rc.right(); ++px) {
                const hal::Rgb565 d(row[px]);
                const int r = static_cast<int>((d.r8() * inv + sr * alpha + 127u) / 255u);
                const int g = static_cast<int>((d.g8() * inv + sg * alpha + 127u) / 255u);
                const int b = static_cast<int>((d.b8() * inv + sb * alpha + 127u) / 255u);
                row[px] = pack_rgb888(r, g, b);
            }
        }
    }
    mark_dirty(rc);
}

void SoftwareBlitter::fill_vertical_gradient(int y0, int y1, hal::Rgb565 top, hal::Rgb565 bottom) {
    const int start = std::max(0, y0);
    const int end = std::min(cfg::kScreenHeight, y1);
    if (end <= start) return;
    const float span = static_cast<float>(std::max(1, y1 - y0));
    const float tr = top.r8(), tg = top.g8(), tb = top.b8();
    const float dr = bottom.r8() - tr, dg = bottom.g8() - tg, db = bottom.b8() - tb;
    for (int py = start; py < end; ++py) {
        const float t = clamp01(static_cast<float>(py - y0) / span);
        const uint16_t c = pack_rgb888(static_cast<int>(tr + dr * t),
                                       static_cast<int>(tg + dg * t),
                                       static_cast<int>(tb + db * t));
        uint16_t* row = fb_ + py * cfg::kScreenWidth;
        for (int px = 0; px < cfg::kScreenWidth; ++px) row[px] = c;
    }
    mark_dirty(hal::Rect{0, static_cast<int16_t>(start), cfg::kScreenWidth, static_cast<int16_t>(end - start)});
}

void SoftwareBlitter::blend_pixel(int x, int y, hal::Rgb565 color, uint8_t alpha) {
    if (x < 0 || x >= cfg::kScreenWidth || y < 0 || y >= cfg::kScreenHeight || alpha == 0) return;
    uint16_t& px = fb_[y * cfg::kScreenWidth + x];
    px = blend_rgb565(hal::Rgb565(px), color, alpha).value;
    mark_dirty(hal::Rect{static_cast<int16_t>(x), static_cast<int16_t>(y), 1, 1});
}

void SoftwareBlitter::fill_circle(float cx, float cy, float radius, hal::Rgb565 color, uint8_t alpha) {
    if (radius <= 0.05f || alpha == 0) return;
    const int pad = 2;
    const hal::Rect rc = intersect_screen(static_cast<int>(std::floor(cx - radius)) - pad,
                                          static_cast<int>(std::floor(cy - radius)) - pad,
                                          static_cast<int>(std::ceil(cx + radius)) + pad,
                                          static_cast<int>(std::ceil(cy + radius)) + pad);
    if (rc.empty()) return;

    const float r_max_sq = (radius + 1.2f) * (radius + 1.2f);
    for (int py = rc.y; py < rc.bottom(); ++py) {
        const float dy = (static_cast<float>(py) + 0.5f) - cy;
        const float dy2 = dy * dy;
        uint16_t* row = fb_ + py * cfg::kScreenWidth;
        for (int px = rc.x; px < rc.right(); ++px) {
            const float dx = (static_cast<float>(px) + 0.5f) - cx;
            const float d2 = dx * dx + dy2;
            if (d2 > r_max_sq) continue;
            const float d = std::sqrt(d2) - radius;
            const float cov = clamp01(0.5f - d);
            if (cov <= 0.004f) continue;
            const uint8_t a = static_cast<uint8_t>(cov * static_cast<float>(alpha));
            row[px] = blend_rgb565(hal::Rgb565(row[px]), color, a).value;
        }
    }
    mark_dirty(rc);
}

void SoftwareBlitter::fill_ellipse(float cx, float cy, float rx, float ry, hal::Rgb565 color, uint8_t alpha) {
    if (rx <= 0.1f || ry <= 0.1f || alpha == 0) return;
    const int pad = 2;
    const hal::Rect rc = intersect_screen(static_cast<int>(std::floor(cx - rx)) - pad,
                                          static_cast<int>(std::floor(cy - ry)) - pad,
                                          static_cast<int>(std::ceil(cx + rx)) + pad,
                                          static_cast<int>(std::ceil(cy + ry)) + pad);
    if (rc.empty()) return;

    const float inv_rx = 1.0f / rx;
    const float inv_ry = 1.0f / ry;
    const float min_r = std::min(rx, ry);
    for (int py = rc.y; py < rc.bottom(); ++py) {
        const float ny = ((static_cast<float>(py) + 0.5f) - cy) * inv_ry;
        const float ny2 = ny * ny;
        uint16_t* row = fb_ + py * cfg::kScreenWidth;
        for (int px = rc.x; px < rc.right(); ++px) {
            const float nx = ((static_cast<float>(px) + 0.5f) - cx) * inv_rx;
            const float q = std::sqrt(nx * nx + ny2);
            const float sdf_px = (q - 1.0f) * min_r;
            if (sdf_px > 1.2f) continue;
            const float cov = clamp01(0.5f - sdf_px);
            if (cov <= 0.004f) continue;
            const uint8_t a = static_cast<uint8_t>(cov * static_cast<float>(alpha));
            row[px] = blend_rgb565(hal::Rgb565(row[px]), color, a).value;
        }
    }
    mark_dirty(rc);
}

void SoftwareBlitter::fill_rounded_box(float cx, float cy, float half_w, float half_h, float radius,
                                       hal::Rgb565 color, uint8_t alpha) {
    if (half_w <= 0.1f || half_h <= 0.1f || alpha == 0) return;
    const float r = std::min(radius, std::min(half_w, half_h));
    const int pad = 2;
    const hal::Rect rc = intersect_screen(static_cast<int>(std::floor(cx - half_w)) - pad,
                                          static_cast<int>(std::floor(cy - half_h)) - pad,
                                          static_cast<int>(std::ceil(cx + half_w)) + pad,
                                          static_cast<int>(std::ceil(cy + half_h)) + pad);
    if (rc.empty()) return;

    const float bx = half_w - r;
    const float by = half_h - r;
    for (int py = rc.y; py < rc.bottom(); ++py) {
        const float dy = std::fabs((static_cast<float>(py) + 0.5f) - cy) - by;
        const float oy = std::max(dy, 0.0f);
        uint16_t* row = fb_ + py * cfg::kScreenWidth;
        for (int px = rc.x; px < rc.right(); ++px) {
            const float dx = std::fabs((static_cast<float>(px) + 0.5f) - cx) - bx;
            const float ox = std::max(dx, 0.0f);
            const float dist = std::sqrt(ox * ox + oy * oy) + std::min(std::max(dx, dy), 0.0f) - r;
            if (dist > 1.2f) continue;
            const float cov = clamp01(0.5f - dist);
            if (cov <= 0.004f) continue;
            const uint8_t a = static_cast<uint8_t>(cov * static_cast<float>(alpha));
            row[px] = blend_rgb565(hal::Rgb565(row[px]), color, a).value;
        }
    }
    mark_dirty(rc);
}

void SoftwareBlitter::draw_capsule(float x0, float y0, float x1, float y1, float radius,
                                   hal::Rgb565 color, uint8_t alpha) {
    if (radius <= 0.05f || alpha == 0) return;
    const int pad = static_cast<int>(std::ceil(radius)) + 2;
    const hal::Rect rc = intersect_screen(static_cast<int>(std::floor(std::min(x0, x1))) - pad,
                                          static_cast<int>(std::floor(std::min(y0, y1))) - pad,
                                          static_cast<int>(std::ceil(std::max(x0, x1))) + pad,
                                          static_cast<int>(std::ceil(std::max(y0, y1))) + pad);
    if (rc.empty()) return;

    const float bax = x1 - x0;
    const float bay = y1 - y0;
    const float ba_len2 = bax * bax + bay * bay;
    const float inv_len2 = (ba_len2 > 1e-4f) ? (1.0f / ba_len2) : 0.0f;

    for (int py = rc.y; py < rc.bottom(); ++py) {
        const float fy = static_cast<float>(py) + 0.5f;
        uint16_t* row = fb_ + py * cfg::kScreenWidth;
        for (int px = rc.x; px < rc.right(); ++px) {
            const float fx = static_cast<float>(px) + 0.5f;
            const float pax = fx - x0;
            const float pay = fy - y0;
            const float h = clamp01((pax * bax + pay * bay) * inv_len2);
            const float dx = pax - bax * h;
            const float dy = pay - bay * h;
            const float dist = std::sqrt(dx * dx + dy * dy) - radius;
            if (dist > 1.2f) continue;
            const float cov = clamp01(0.5f - dist);
            if (cov <= 0.004f) continue;
            const uint8_t a = static_cast<uint8_t>(cov * static_cast<float>(alpha));
            row[px] = blend_rgb565(hal::Rgb565(row[px]), color, a).value;
        }
    }
    mark_dirty(rc);
}

void SoftwareBlitter::draw_arc(float cx, float cy, float radius, float thickness,
                               float start_rad, float end_rad, hal::Rgb565 color, uint8_t alpha) {
    if (radius <= 0.1f || thickness <= 0.1f || alpha == 0) return;
    const float half_t = thickness * 0.5f;
    const float outer = radius + half_t + 1.5f;
    const hal::Rect rc = intersect_screen(static_cast<int>(std::floor(cx - outer)),
                                          static_cast<int>(std::floor(cy - outer)),
                                          static_cast<int>(std::ceil(cx + outer)),
                                          static_cast<int>(std::ceil(cy + outer)));
    if (rc.empty()) return;

    const float span = end_rad - start_rad;
    const bool full_circle = std::fabs(span) >= 6.26f;
    const float mid = (start_rad + end_rad) * 0.5f;
    const float half_span = std::fabs(span) * 0.5f;
    const float cm = std::cos(mid), sm = std::sin(mid);
    const float cap_x0 = cx + radius * std::cos(start_rad);
    const float cap_y0 = cy + radius * std::sin(start_rad);
    const float cap_x1 = cx + radius * std::cos(end_rad);
    const float cap_y1 = cy + radius * std::sin(end_rad);

    for (int py = rc.y; py < rc.bottom(); ++py) {
        const float fy = static_cast<float>(py) + 0.5f;
        const float dy = fy - cy;
        uint16_t* row = fb_ + py * cfg::kScreenWidth;
        for (int px = rc.x; px < rc.right(); ++px) {
            const float fx = static_cast<float>(px) + 0.5f;
            const float dx = fx - cx;
            const float r = std::sqrt(dx * dx + dy * dy);
            float d = std::fabs(r - radius) - half_t;
            if (!full_circle) {
                // Rotate vector into arc mid-frame
                const float rx = dx * cm + dy * sm;
                const float ry = -dx * sm + dy * cm;
                const float ang = std::fabs(std::atan2(ry, rx));
                if (ang > half_span) {
                    const float d0 = std::sqrt((fx - cap_x0) * (fx - cap_x0) + (fy - cap_y0) * (fy - cap_y0));
                    const float d1 = std::sqrt((fx - cap_x1) * (fx - cap_x1) + (fy - cap_y1) * (fy - cap_y1));
                    d = std::min(d0, d1) - half_t;
                }
            }
            if (d > 1.2f) continue;
            const float cov = clamp01(0.5f - d);
            if (cov <= 0.004f) continue;
            const uint8_t a = static_cast<uint8_t>(cov * static_cast<float>(alpha));
            row[px] = blend_rgb565(hal::Rgb565(row[px]), color, a).value;
        }
    }
    mark_dirty(rc);
}

void SoftwareBlitter::blend_glow_circle(float cx, float cy, float inner_r, float outer_r,
                                        hal::Rgb565 color, float intensity) {
    if (outer_r <= inner_r + 0.1f || intensity <= 0.005f) return;
    const hal::Rect rc = intersect_screen(static_cast<int>(std::floor(cx - outer_r)),
                                          static_cast<int>(std::floor(cy - outer_r)),
                                          static_cast<int>(std::ceil(cx + outer_r)),
                                          static_cast<int>(std::ceil(cy + outer_r)));
    if (rc.empty()) return;

    const float outer_sq = outer_r * outer_r;
    const float inv_span = 1.0f / (outer_r - inner_r);
    const float gain = clamp01(intensity) * 255.0f;

    for (int py = rc.y; py < rc.bottom(); ++py) {
        const float dy = (static_cast<float>(py) + 0.5f) - cy;
        const float dy2 = dy * dy;
        uint16_t* row = fb_ + py * cfg::kScreenWidth;
        for (int px = rc.x; px < rc.right(); ++px) {
            const float dx = (static_cast<float>(px) + 0.5f) - cx;
            const float d2 = dx * dx + dy2;
            if (d2 >= outer_sq) continue;
            const float d = std::sqrt(d2);
            const float t = clamp01(1.0f - (d - inner_r) * inv_span);
            // Smooth quadratic halo falloff
            const float falloff = t * t * (1.2f - 0.2f * t);
            const uint8_t a = static_cast<uint8_t>(std::min(255.0f, falloff * gain));
            if (a == 0) continue;
            row[px] = add_rgb565(hal::Rgb565(row[px]), color, a).value;
        }
    }
    mark_dirty(rc);
}

void SoftwareBlitter::apply_vignette(float strength, hal::Rgb565 tint) {
    if (strength <= 0.005f) return;
    const float s = clamp01(strength);
    const float half_w = cfg::kScreenWidth * 0.5f;
    const float half_h = cfg::kScreenHeight * 0.5f;
    const float inv_hw = 1.0f / half_w;
    const float inv_hh = 1.0f / half_h;

    for (int py = 0; py < cfg::kScreenHeight; ++py) {
        const float ny = (static_cast<float>(py) + 0.5f - half_h) * inv_hh;
        const float ny2 = ny * ny;
        uint16_t* row = fb_ + py * cfg::kScreenWidth;
        for (int px = 0; px < cfg::kScreenWidth; ++px) {
            const float nx = (static_cast<float>(px) + 0.5f - half_w) * inv_hw;
            const float r = std::sqrt(nx * nx + ny2);
            const float v = smoothstep(0.58f, 1.38f, r) * s;
            if (v <= 0.01f) continue;
            row[px] = blend_rgb565(hal::Rgb565(row[px]), tint, static_cast<uint8_t>(v * 255.0f)).value;
        }
    }
    mark_dirty(hal::Rect{0, 0, cfg::kScreenWidth, cfg::kScreenHeight});
}

}  // namespace pet
