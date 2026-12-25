#pragma once

#include <cstdint>
#include <vector>

#include "pet/types.h"

namespace sim {

enum class HitRegion : uint8_t {
    None = 0,
    CubeTop,
    CubeBody,
    Base
};

struct RenderParams {
    int width{960};
    int height{600};
    float yaw_deg{0.0f};
    float pitch_deg{7.0f};
    float camera_orbit_deg{12.0f};   // subtle 3/4 product photography angle
    float camera_elev_deg{16.0f};
    float ambient_lux{180.0f};
    bool upside_down{false};
    float shake_offset_cm{0.0f};
};

// Pure-C++ physically inspired studio SDF renderer matching Telepathy-Cube v3.0 DFM geometry:
// - 8.5 x 8.5 x 8.5 cm matte charcoal rounded cube (NO edge LEDs, zero exposed screws)
// - Flush laminated black square glass front screen mapping live 480x480 RGB565 framebuffer
// - Short articulated matte grey 2-axis neck joint
// - Stationary 2.1 cm cylindrical base with frosted acrylic Halo diffuser + 3 mm brushed aluminum foot
// - Stationary black braided USB-C cable emerging flat from rear center of bottom disc
// - Dark matte wood studio desk receiving real 16-LED downward diffuse Halo reflection
class DesktopRenderer {
public:
    void render_rgba(const uint16_t* screen_rgb565,
                     const pet::HaloFrame& halo,
                     const RenderParams& params,
                     std::vector<uint8_t>& out_rgba) const;

    HitRegion hit_test(int px, int py, const RenderParams& params) const;

    // Minimal zero-dependency PNG writer (RGBA8 -> stored DEFLATE PNG) for headless self-checks
    static bool write_png_rgba(const char* path, const uint8_t* rgba, int width, int height);
};

// Returns GLSL 3.30 fragment shader mirroring the exact same Braun/HomePod scene for real-time 60 FPS GPU rendering
const char* studio_vertex_shader_glsl();
const char* studio_fragment_shader_glsl();

}  // namespace sim
