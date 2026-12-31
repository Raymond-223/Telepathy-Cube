#include "desktop_renderer.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>

namespace sim {

namespace {

constexpr float kPi = 3.14159265359f;
constexpr float kDeg2Rad = kPi / 180.0f;

struct Vec3 {
    float x{0}, y{0}, z{0};
    Vec3 operator+(const Vec3& o) const { return {x + o.x, y + o.y, z + o.z}; }
    Vec3 operator-(const Vec3& o) const { return {x - o.x, y - o.y, z - o.z}; }
    Vec3 operator*(float s) const { return {x * s, y * s, z * s}; }
    Vec3 operator*(const Vec3& o) const { return {x * o.x, y * o.y, z * o.z}; }
    Vec3 operator/(float s) const { return {x / s, y / s, z / s}; }
};

inline float dot(Vec3 a, Vec3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline Vec3 cross(Vec3 a, Vec3 b) {
    return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}
inline float length(Vec3 a) { return std::sqrt(dot(a, a)); }
inline Vec3 normalize(Vec3 a) {
    const float l = length(a);
    return l > 1e-6f ? (a / l) : Vec3{0, 1, 0};
}
inline float clampf(float v, float lo, float hi) { return std::max(lo, std::min(hi, v)); }
inline float mixf(float a, float b, float t) { return a + (b - a) * t; }
inline Vec3 mix3(Vec3 a, Vec3 b, float t) {
    return {mixf(a.x, b.x, t), mixf(a.y, b.y, t), mixf(a.z, b.z, t)};
}
inline float smoothstep(float e0, float e1, float x) {
    const float t = clampf((x - e0) / (e1 - e0), 0.0f, 1.0f);
    return t * t * (3.0f - 2.0f * t);
}

inline Vec3 rot_y(Vec3 p, float a) {
    const float c = std::cos(a), s = std::sin(a);
    return {p.x * c + p.z * s, p.y, -p.x * s + p.z * c};
}

inline Vec3 rot_x(Vec3 p, float a) {
    const float c = std::cos(a), s = std::sin(a);
    return {p.x, p.y * c - p.z * s, p.y * s + p.z * c};
}

inline float sd_round_box(Vec3 p, Vec3 b, float r) {
    const Vec3 q{std::fabs(p.x) - b.x + r, std::fabs(p.y) - b.y + r, std::fabs(p.z) - b.z + r};
    const float outside = length({std::max(q.x, 0.0f), std::max(q.y, 0.0f), std::max(q.z, 0.0f)});
    const float inside = std::min(std::max(q.x, std::max(q.y, q.z)), 0.0f);
    return outside + inside - r;
}

inline float sd_round_box_2d(float px, float py, float bx, float by, float r) {
    const float qx = std::fabs(px) - bx + r;
    const float qy = std::fabs(py) - by + r;
    return std::sqrt(std::max(qx, 0.0f) * std::max(qx, 0.0f) +
                     std::max(qy, 0.0f) * std::max(qy, 0.0f)) +
           std::min(std::max(qx, qy), 0.0f) - r;
}

inline float sd_capped_cyl(Vec3 p, float r, float h) {
    const float dx = std::sqrt(p.x * p.x + p.z * p.z) - r;
    const float dy = std::fabs(p.y) - h;
    return std::min(std::max(dx, dy), 0.0f) +
           std::sqrt(std::max(dx, 0.0f) * std::max(dx, 0.0f) + std::max(dy, 0.0f) * std::max(dy, 0.0f));
}

inline float sd_capsule(Vec3 p, Vec3 a, Vec3 b, float r) {
    const Vec3 pa = p - a;
    const Vec3 ba = b - a;
    const float h = clampf(dot(pa, ba) / std::max(1e-5f, dot(ba, ba)), 0.0f, 1.0f);
    return length(pa - ba * h) - r;
}

// Material IDs
enum MatId : int {
    MAT_DESK = 1,
    MAT_ALUMINUM = 2,
    MAT_ACRYLIC_HALO = 3,
    MAT_CHARCOAL_BASE = 4,
    MAT_NECK = 5,
    MAT_CHARCOAL_CUBE = 6,
    MAT_CABLE = 7
};

struct SceneHit {
    float dist{1e6f};
    int mat{0};
    Vec3 cube_local{};
};

struct SceneXform {
    float yaw_rad{0.0f};
    float pitch_rad{0.0f};
    float shake_x{0.0f};
    bool upside_down{false};
};

// Transforms world point into upper cube local frame (origin = cube center, +Z = front glass)
Vec3 world_to_cube(Vec3 p, const SceneXform& xf) {
    p.x -= xf.shake_x;
    if (xf.upside_down) {
        p.y -= 5.8f;
        p = rot_x(p, kPi);
        p.y += 5.8f;
    }
    p.y -= 2.65f;                 // articulated neck pitch pivot at y = 2.65 cm
    p = rot_y(p, xf.yaw_rad);     // inverse yaw (positive yaw_deg turns front +Z toward +X)
    p = rot_x(p, xf.pitch_rad);   // inverse pitch (positive pitch_deg tilts front +Z UP toward +Y)
    p.y -= 4.50f;                 // cube center sits 4.50 cm above pivot (clears neck cleanly even at -10 deg droop!)
    return p;
}

Vec3 world_to_neck(Vec3 p, const SceneXform& xf) {
    p.x -= xf.shake_x;
    if (xf.upside_down) {
        p.y -= 5.8f;
        p = rot_x(p, kPi);
        p.y += 5.8f;
    }
    p = rot_y(p, xf.yaw_rad);
    return p;
}

SceneHit map_scene(Vec3 p, const SceneXform& xf) {
    SceneHit best{};

    // Desk plane y = 0
    best.dist = p.y;
    best.mat = MAT_DESK;

    // Stationary bottom disc assembly (does NOT rotate with cube yaw/pitch)
    Vec3 pb = p;
    pb.x -= xf.shake_x;
    if (xf.upside_down) {
        pb.y -= 5.8f;
        pb = rot_x(pb, kPi);
        pb.y += 5.8f;
    }

    // 3 mm brushed aluminum foot plate: y = [0.0, 0.30]
    const float d_alu = sd_capped_cyl(pb - Vec3{0, 0.15f, 0}, 3.88f, 0.15f) - 0.04f;
    if (d_alu < best.dist) { best.dist = d_alu; best.mat = MAT_ALUMINUM; }

    // Frosted milky-white acrylic halo diffuser ring: y = [0.30, 0.72]
    const float d_halo = sd_capped_cyl(pb - Vec3{0, 0.51f, 0}, 3.80f, 0.21f) - 0.03f;
    if (d_halo < best.dist) { best.dist = d_halo; best.mat = MAT_ACRYLIC_HALO; }

    // Stationary matte charcoal cylindrical base: y = [0.72, 2.12]
    const float d_base = sd_capped_cyl(pb - Vec3{0, 1.42f, 0}, 3.74f, 0.62f) - 0.12f;
    if (d_base < best.dist) { best.dist = d_base; best.mat = MAT_CHARCOAL_BASE; }

    // Rear stationary braided USB-C connector + cable resting flat on desk (y = 0.24)
    const float d_plug = sd_round_box(pb - Vec3{0.0f, 0.80f, -4.35f}, {0.48f, 0.26f, 0.72f}, 0.12f);
    if (d_plug < best.dist) { best.dist = d_plug; best.mat = MAT_CABLE; }
    const float d_cab1 = sd_capsule(pb, {0.0f, 0.78f, -4.90f}, {0.0f, 0.24f, -6.50f}, 0.22f);
    const float d_cab2 = sd_capsule(pb, {0.0f, 0.24f, -6.50f}, {-0.6f, 0.24f, -18.0f}, 0.22f);
    const float d_cab = std::min(d_cab1, d_cab2);
    if (d_cab < best.dist) { best.dist = d_cab; best.mat = MAT_CABLE; }

    // Short articulated matte grey 2-axis neck joint
    const Vec3 pn = world_to_neck(p, xf);
    const float d_turn = sd_capped_cyl(pn - Vec3{0, 2.22f, 0}, 1.88f, 0.18f) - 0.05f;
    const float d_u = sd_round_box(pn - Vec3{0, 2.55f, 0}, {1.35f, 0.50f, 0.90f}, 0.20f);
    const float d_neck = std::min(d_turn, d_u);
    if (d_neck < best.dist) { best.dist = d_neck; best.mat = MAT_NECK; }

    // Upper matte charcoal rounded cube: 8.5 x 8.5 x 8.5 cm (NO edge LEDs, zero screws)
    const Vec3 pc = world_to_cube(p, xf);
    const float d_cube = sd_round_box(pc, {4.25f, 4.25f, 4.25f}, 0.88f);
    if (d_cube < best.dist) {
        best.dist = d_cube;
        best.mat = MAT_CHARCOAL_CUBE;
        best.cube_local = pc;
    }

    return best;
}

Vec3 calc_normal(Vec3 p, const SceneXform& xf) {
    constexpr float e = 0.008f;
    const float dx = map_scene({p.x + e, p.y, p.z}, xf).dist - map_scene({p.x - e, p.y, p.z}, xf).dist;
    const float dy = map_scene({p.x, p.y + e, p.z}, xf).dist - map_scene({p.x, p.y - e, p.z}, xf).dist;
    const float dz = map_scene({p.x, p.y, p.z + e}, xf).dist - map_scene({p.x, p.y, p.z - e}, xf).dist;
    return normalize({dx, dy, dz});
}

Vec3 sample_halo_angle(const pet::HaloFrame& halo, float angle_rad) {
    constexpr float kTwoPi = 6.28318530718f;
    float a = std::fmod(angle_rad, kTwoPi);
    if (a < 0.0f) a += kTwoPi;
    const float fidx = (a / kTwoPi) * static_cast<float>(pet::kHaloLedCount);
    const std::size_t i0 = static_cast<std::size_t>(fidx) % pet::kHaloLedCount;
    const std::size_t i1 = (i0 + 1) % pet::kHaloLedCount;
    const float t = fidx - std::floor(fidx);
    const auto& p0 = halo.pixels[i0];
    const auto& p1 = halo.pixels[i1];
    return {
        mixf(p0.r, p1.r, t) / 255.0f,
        mixf(p0.g, p1.g, t) / 255.0f,
        mixf(p0.b, p1.b, t) / 255.0f
    };
}

Vec3 sample_rgb565_screen(const uint16_t* fb, float u, float v) {
    if (!fb) return {0.0f, 0.0f, 0.0f};
    const int x = std::clamp(static_cast<int>(u * (pet::cfg::kScreenWidth - 1)), 0, pet::cfg::kScreenWidth - 1);
    const int y = std::clamp(static_cast<int>(v * (pet::cfg::kScreenHeight - 1)), 0, pet::cfg::kScreenHeight - 1);
    const uint16_t p = fb[y * pet::cfg::kScreenWidth + x];
    // Convert sRGB screen bytes to linear lighting space so OLED blacks stay truly deep!
    const float r = std::pow(static_cast<float>((p >> 11) & 0x1Fu) / 31.0f, 2.2f);
    const float g = std::pow(static_cast<float>((p >> 5) & 0x3Fu) / 63.0f, 2.2f);
    const float b = std::pow(static_cast<float>(p & 0x1Fu) / 31.0f, 2.2f);
    return {r, g, b};
}

Vec3 compute_desk_halo_bounce(Vec3 p, const pet::HaloFrame& halo) {
    Vec3 sum{0, 0, 0};
    constexpr float kTwoPi = 6.28318530718f;
    constexpr float kRingR = 3.55f;
    constexpr float kRingY = 0.42f;
    for (std::size_t i = 0; i < pet::kHaloLedCount; ++i) {
        // Angle 0 = front (+Z facing user)
        const float a = (static_cast<float>(i) / static_cast<float>(pet::kHaloLedCount)) * kTwoPi;
        const float lx = std::sin(a) * kRingR;
        const float lz = std::cos(a) * kRingR;
        const float dx = p.x - lx;
        const float dz = p.z - lz;
        const float d2 = dx * dx + kRingY * kRingY + dz * dz;
        const float atten = 1.0f / (0.85f + d2 * 0.24f);
        const auto& c = halo.pixels[i];
        sum.x += (c.r / 255.0f) * atten;
        sum.y += (c.g / 255.0f) * atten;
        sum.z += (c.b / 255.0f) * atten;
    }
    return sum * 0.26f;
}

void build_camera(const RenderParams& params, Vec3& ro, Vec3& forward, Vec3& right, Vec3& up) {
    const float orb = params.camera_orbit_deg * kDeg2Rad;
    const float elev = params.camera_elev_deg * kDeg2Rad;
    const float dist = 25.5f;
    const Vec3 target{0.0f, 5.45f, 0.0f};
    ro = {
        target.x + std::sin(orb) * std::cos(elev) * dist,
        target.y + std::sin(elev) * dist,
        target.z + std::cos(orb) * std::cos(elev) * dist
    };
    forward = normalize(target - ro);
    right = normalize(cross(forward, {0, 1, 0}));
    up = cross(right, forward);
}

void crc32_update(uint32_t& crc, const uint8_t* data, std::size_t len) {
    for (std::size_t i = 0; i < len; ++i) {
        crc ^= data[i];
        for (int b = 0; b < 8; ++b) {
            crc = (crc & 1u) ? ((crc >> 1) ^ 0xEDB88320u) : (crc >> 1);
        }
    }
}

void write_be32(std::FILE* f, uint32_t v) {
    const uint8_t b[4] = {
        static_cast<uint8_t>((v >> 24) & 0xFFu),
        static_cast<uint8_t>((v >> 16) & 0xFFu),
        static_cast<uint8_t>((v >> 8) & 0xFFu),
        static_cast<uint8_t>(v & 0xFFu)
    };
    std::fwrite(b, 1, 4, f);
}

void write_png_chunk(std::FILE* f, const char type[4], const uint8_t* data, uint32_t len) {
    write_be32(f, len);
    std::fwrite(type, 1, 4, f);
    if (len > 0) std::fwrite(data, 1, len, f);
    uint32_t crc = 0xFFFFFFFFu;
    crc32_update(crc, reinterpret_cast<const uint8_t*>(type), 4);
    if (len > 0) crc32_update(crc, data, len);
    write_be32(f, crc ^ 0xFFFFFFFFu);
}

}  // namespace

HitRegion DesktopRenderer::hit_test(int px, int py, const RenderParams& params) const {
    if (params.width <= 0 || params.height <= 0) return HitRegion::None;
    Vec3 ro, forward, right, up;
    build_camera(params, ro, forward, right, up);
    const float aspect = static_cast<float>(params.width) / static_cast<float>(params.height);
    const float u = (static_cast<float>(px) + 0.5f) / static_cast<float>(params.width) * 2.0f - 1.0f;
    const float v = 1.0f - (static_cast<float>(py) + 0.5f) / static_cast<float>(params.height) * 2.0f;
    const Vec3 rd = normalize(forward + right * (u * aspect * 0.44f) + up * (v * 0.44f));

    SceneXform xf{};
    xf.yaw_rad = params.yaw_deg * kDeg2Rad;
    xf.pitch_rad = params.pitch_deg * kDeg2Rad;
    xf.upside_down = params.upside_down;
    xf.shake_x = params.shake_offset_cm;

    float t = 1.0f;
    for (int i = 0; i < 64; ++i) {
        const Vec3 p = ro + rd * t;
        const SceneHit h = map_scene(p, xf);
        if (h.dist < 0.02f) {
            if (h.mat == MAT_CHARCOAL_CUBE) {
                if (h.cube_local.y > 3.25f) return HitRegion::CubeTop;
                return HitRegion::CubeBody;
            }
            if (h.mat == MAT_CHARCOAL_BASE || h.mat == MAT_ACRYLIC_HALO || h.mat == MAT_ALUMINUM) {
                return HitRegion::Base;
            }
            return HitRegion::None;
        }
        t += h.dist;
        if (t > 55.0f) break;
    }
    return HitRegion::None;
}

void DesktopRenderer::render_rgba(const uint16_t* screen_rgb565,
                                  const pet::HaloFrame& halo,
                                  const RenderParams& params,
                                  std::vector<uint8_t>& out_rgba) const {
    const int w = params.width;
    const int h = params.height;
    out_rgba.resize(static_cast<std::size_t>(w) * h * 4);

    Vec3 ro, forward, right, up;
    build_camera(params, ro, forward, right, up);
    const float aspect = static_cast<float>(w) / static_cast<float>(h);

    SceneXform xf{};
    xf.yaw_rad = params.yaw_deg * kDeg2Rad;
    xf.pitch_rad = params.pitch_deg * kDeg2Rad;
    xf.upside_down = params.upside_down;
    xf.shake_x = params.shake_offset_cm;

    const float ambient_k = mixf(0.28f, 1.0f, clampf(params.ambient_lux / 180.0f, 0.0f, 1.0f));
    const Vec3 key_dir = normalize({0.58f, 0.72f, 0.56f});
    const Vec3 rim_dir = normalize({-0.68f, 0.42f, -0.58f});

    for (int py = 0; py < h; ++py) {
        const float v = 1.0f - (static_cast<float>(py) + 0.5f) / static_cast<float>(h) * 2.0f;
        for (int px = 0; px < w; ++px) {
            const float u = (static_cast<float>(px) + 0.5f) / static_cast<float>(w) * 2.0f - 1.0f;
            const Vec3 rd = normalize(forward + right * (u * aspect * 0.44f) + up * (v * 0.44f));

            // Moody Braun / Apple studio backdrop so matte charcoal & tabletop Halo pop cleanly
            const float bg_t = clampf(rd.y * 0.55f + 0.45f, 0.0f, 1.0f);
            Vec3 col = mix3({0.016f, 0.018f, 0.022f}, {0.048f, 0.052f, 0.062f}, bg_t) * mixf(0.55f, 1.0f, ambient_k);

            // Raymarch
            float t = 1.0f;
            SceneHit hit{};
            bool hit_ok = false;
            for (int step = 0; step < 68; ++step) {
                const Vec3 p = ro + rd * t;
                hit = map_scene(p, xf);
                if (hit.dist < 0.014f) {
                    hit_ok = true;
                    break;
                }
                t += hit.dist * 0.92f;
                if (t > 62.0f) break;
            }

            if (hit_ok) {
                const Vec3 p = ro + rd * t;
                const Vec3 n = calc_normal(p, xf);
                const Vec3 view = rd * -1.0f;
                const float ndl = std::max(0.0f, dot(n, key_dir));
                const float rim = std::pow(1.0f - std::max(0.0f, dot(n, view)), 3.2f) *
                                  std::max(0.0f, dot(n, rim_dir) * 0.5f + 0.5f);

                if (hit.mat == MAT_DESK) {
                    // Rich dark smoked walnut matte desktop with fine directional wood grain
                    const float fine = 0.5f + 0.5f * std::sin(p.z * 11.5f + std::sin(p.x * 0.25f) * 2.4f);
                    const float broad = 0.5f + 0.5f * std::sin(p.z * 1.4f + std::cos(p.x * 0.18f) * 1.8f);
                    const float grain = mixf(broad, fine, 0.35f);
                    const Vec3 wood = mix3({0.026f, 0.019f, 0.015f}, {0.048f, 0.034f, 0.024f}, grain);

                    // Contact AO shadow directly underneath base & projected cube shadow
                    const float r_base = std::sqrt(p.x * p.x + p.z * p.z);
                    const float ao_base = smoothstep(3.4f, 6.2f, r_base);
                    const float dist_sh = std::sqrt((p.x + 1.8f) * (p.x + 1.8f) + (p.z + 2.2f) * (p.z + 2.2f));
                    const float soft_sh = smoothstep(2.6f, 10.5f, dist_sh);
                    const float shade = mixf(0.18f, 1.0f, std::min(ao_base, mixf(0.42f, 1.0f, soft_sh)));

                    const Vec3 halo_bounce = compute_desk_halo_bounce(p, halo);
                    const float fade_dist = smoothstep(42.0f, 11.0f, t);
                    col = mix3(col, wood * (0.35f + 0.65f * ambient_k) * shade + halo_bounce * 1.15f, fade_dist);
                } else if (hit.mat == MAT_ALUMINUM) {
                    // 3 mm brushed aluminum foot plate
                    const float spec = std::pow(std::max(0.0f, dot(normalize(key_dir + view), n)), 28.0f);
                    const Vec3 alu = {0.42f, 0.44f, 0.47f};
                    col = alu * (0.24f + 0.68f * ndl) * ambient_k + Vec3{0.85f, 0.87f, 0.92f} * spec * 0.42f;
                } else if (hit.mat == MAT_ACRYLIC_HALO) {
                    // Frosted milky-white acrylic diffuser emitting smooth 360° per-LED halo colors
                    const float ang = std::atan2(p.x, p.z);
                    const Vec3 led_col = sample_halo_angle(halo, ang);
                    col = Vec3{0.08f, 0.075f, 0.07f} * ambient_k + led_col * 1.65f;
                } else if (hit.mat == MAT_CHARCOAL_BASE || hit.mat == MAT_NECK) {
                    // Deep matte charcoal anodized base & articulated short neck
                    const Vec3 albedo = (hit.mat == MAT_NECK) ? Vec3{0.036f, 0.038f, 0.042f} : Vec3{0.052f, 0.055f, 0.062f};
                    const float spec = std::pow(std::max(0.0f, dot(normalize(key_dir + view), n)), 22.0f) * 0.14f;
                    col = albedo * (0.26f + 0.78f * ndl) * ambient_k + Vec3{0.36f, 0.39f, 0.45f} * (rim * 0.45f + spec);
                } else if (hit.mat == MAT_CABLE) {
                    // Braided black USB-C cable flat behind base
                    const float weave = 0.82f + 0.18f * std::sin((p.x + p.z) * 30.0f);
                    col = Vec3{0.018f, 0.018f, 0.021f} * weave * (0.30f + 0.72f * ndl) * ambient_k;
                } else if (hit.mat == MAT_CHARCOAL_CUBE) {
                    const Vec3 lc = hit.cube_local;
                    // Rich matte deep charcoal cube shell (ZERO edge LEDs!)
                    const float micro = 0.96f + 0.04f * std::sin(lc.x * 47.0f + lc.y * 61.0f + lc.z * 53.0f);
                    const Vec3 shell = Vec3{0.058f, 0.061f, 0.068f} * micro;
                    const float spec = std::pow(std::max(0.0f, dot(normalize(key_dir + view), n)), 26.0f) * 0.14f;
                    col = shell * (0.24f + 0.80f * ndl) * ambient_k + Vec3{0.46f, 0.49f, 0.56f} * (rim * 0.55f + spec);

                    // Flush laminated black square glass front screen (+Z face)
                    if (lc.z > 3.92f) {
                        const float d_glass = sd_round_box_2d(lc.x, lc.y, 3.68f, 3.68f, 0.58f);
                        if (d_glass < 0.04f) {
                            const float glass_mask = smoothstep(0.04f, -0.02f, d_glass);
                            const float fresnel = 0.03f + 0.14f * std::pow(1.0f - std::max(0.0f, dot(n, view)), 4.0f);
                            const float sheen = smoothstep(0.20f, 0.98f, (lc.y + lc.x * 0.48f) * 0.22f + 0.42f) * 0.035f * ambient_k;
                            Vec3 glass_col = Vec3{0.002f, 0.002f, 0.003f} + Vec3{0.58f, 0.64f, 0.74f} * (fresnel * 0.48f + sheen);

                            // Shared circular AMOLED preview within the legacy desktop model
                            const float d_ips = sd_round_box_2d(lc.x, lc.y, 3.28f, 3.28f, 0.30f);
                            if (d_ips < 0.04f) {
                                const float su = clampf((lc.x + 3.28f) / 6.56f, 0.0f, 1.0f);
                                const float sv = clampf((3.28f - lc.y) / 6.56f, 0.0f, 1.0f);
                                const Vec3 scr = sample_rgb565_screen(screen_rgb565, su, sv);
                                const float ips_mask = smoothstep(0.04f, -0.02f, d_ips);
                                glass_col = mix3(glass_col, scr * 1.12f + Vec3{0.35f, 0.40f, 0.48f} * fresnel * 0.12f, ips_mask);
                            }
                            col = mix3(col, glass_col, glass_mask);
                        }
                    }
                }
            }

            // Gentle photographic ACES-like tone curve & gamma
            col.x = col.x / (1.0f + col.x * 0.28f);
            col.y = col.y / (1.0f + col.y * 0.28f);
            col.z = col.z / (1.0f + col.z * 0.28f);
            const auto to_u8 = [](float x) -> uint8_t {
                x = std::pow(clampf(x, 0.0f, 1.0f), 1.0f / 2.2f);
                return static_cast<uint8_t>(std::round(x * 255.0f));
            };
            const std::size_t idx = (static_cast<std::size_t>(py) * w + px) * 4;
            out_rgba[idx + 0] = to_u8(col.x);
            out_rgba[idx + 1] = to_u8(col.y);
            out_rgba[idx + 2] = to_u8(col.z);
            out_rgba[idx + 3] = 255;
        }
    }
}

bool DesktopRenderer::write_png_rgba(const char* path, const uint8_t* rgba, int width, int height) {
    if (!path || !rgba || width <= 0 || height <= 0) return false;
    std::FILE* f = std::fopen(path, "wb");
    if (!f) return false;

    static constexpr uint8_t kSig[8] = {137, 80, 78, 71, 13, 10, 26, 10};
    std::fwrite(kSig, 1, 8, f);

    uint8_t ihdr[13]{};
    ihdr[0] = static_cast<uint8_t>((width >> 24) & 0xFF);
    ihdr[1] = static_cast<uint8_t>((width >> 16) & 0xFF);
    ihdr[2] = static_cast<uint8_t>((width >> 8) & 0xFF);
    ihdr[3] = static_cast<uint8_t>(width & 0xFF);
    ihdr[4] = static_cast<uint8_t>((height >> 24) & 0xFF);
    ihdr[5] = static_cast<uint8_t>((height >> 16) & 0xFF);
    ihdr[6] = static_cast<uint8_t>((height >> 8) & 0xFF);
    ihdr[7] = static_cast<uint8_t>(height & 0xFF);
    ihdr[8] = 8;  // bit depth
    ihdr[9] = 6;  // RGBA
    write_png_chunk(f, "IHDR", ihdr, 13);

    // Raw scanlines with filter byte 0
    const std::size_t row_bytes = 1 + static_cast<std::size_t>(width) * 4;
    std::vector<uint8_t> raw(row_bytes * static_cast<std::size_t>(height));
    for (int y = 0; y < height; ++y) {
        uint8_t* dst = raw.data() + y * row_bytes;
        dst[0] = 0;
        std::memcpy(dst + 1, rgba + static_cast<std::size_t>(y) * width * 4, static_cast<std::size_t>(width) * 4);
    }

    // Minimal valid zlib stream using uncompressed DEFLATE stored blocks
    std::vector<uint8_t> zdata;
    zdata.reserve(raw.size() + raw.size() / 65535 * 5 + 16);
    zdata.push_back(0x78);  // CMF
    zdata.push_back(0x01);  // FLG (no dict, fastest)

    std::size_t pos = 0;
    while (pos < raw.size()) {
        const std::size_t chunk = std::min<std::size_t>(65535, raw.size() - pos);
        const bool is_last = (pos + chunk == raw.size());
        zdata.push_back(is_last ? 0x01 : 0x00);
        zdata.push_back(static_cast<uint8_t>(chunk & 0xFF));
        zdata.push_back(static_cast<uint8_t>((chunk >> 8) & 0xFF));
        const uint16_t nlen = static_cast<uint16_t>(~chunk);
        zdata.push_back(static_cast<uint8_t>(nlen & 0xFF));
        zdata.push_back(static_cast<uint8_t>((nlen >> 8) & 0xFF));
        zdata.insert(zdata.end(), raw.begin() + static_cast<std::ptrdiff_t>(pos),
                     raw.begin() + static_cast<std::ptrdiff_t>(pos + chunk));
        pos += chunk;
    }

    // Adler-32 checksum
    uint32_t s1 = 1, s2 = 0;
    for (uint8_t b : raw) {
        s1 = (s1 + b) % 65521u;
        s2 = (s2 + s1) % 65521u;
    }
    const uint32_t adler = (s2 << 16) | s1;
    zdata.push_back(static_cast<uint8_t>((adler >> 24) & 0xFF));
    zdata.push_back(static_cast<uint8_t>((adler >> 16) & 0xFF));
    zdata.push_back(static_cast<uint8_t>((adler >> 8) & 0xFF));
    zdata.push_back(static_cast<uint8_t>(adler & 0xFF));

    write_png_chunk(f, "IDAT", zdata.data(), static_cast<uint32_t>(zdata.size()));
    write_png_chunk(f, "IEND", nullptr, 0);
    std::fclose(f);
    return true;
}

const char* studio_vertex_shader_glsl() {
    return R"GLSL(#version 330 core
out vec2 vUv;
void main() {
    vec2 pos[3] = vec2[](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
    vUv = pos[gl_VertexID] * 0.5 + 0.5;
    gl_Position = vec4(pos[gl_VertexID], 0.0, 1.0);
}
)GLSL";
}

const char* studio_fragment_shader_glsl() {
    return R"GLSL(#version 330 core
in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uYawRad;
uniform float uPitchRad;
uniform float uOrbitRad;
uniform float uElevRad;
uniform float uAmbientLux;
uniform float uShakeX;
uniform int uUpsideDown;
uniform sampler2D uScreenTex;
uniform vec3 uHaloColors[16];

vec3 rotY(vec3 p, float a) {
    float c = cos(a), s = sin(a);
    return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
}
vec3 rotX(vec3 p, float a) {
    float c = cos(a), s = sin(a);
    return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
}
float sdRoundBox(vec3 p, vec3 b, float r) {
    vec3 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}
float sdRoundBox2D(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float sdCyl(vec3 p, float r, float h) {
    vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h);
    return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}
float sdCap(vec3 p, vec3 a, vec3 b, float r) {
    vec3 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / max(1e-5, dot(ba, ba)), 0.0, 1.0);
    return length(pa - ba * h) - r;
}

vec3 toCubeLocal(vec3 p) {
    p.x -= uShakeX;
    if (uUpsideDown != 0) { p.y -= 5.8; p = rotX(p, 3.14159265); p.y += 5.8; }
    p.y -= 2.65;
    p = rotY(p, uYawRad);
    p = rotX(p, uPitchRad);
    p.y -= 4.50;
    return p;
}

vec2 mapScene(vec3 p) {
    vec2 best = vec2(p.y, 1.0); // desk
    vec3 pb = p;
    pb.x -= uShakeX;
    if (uUpsideDown != 0) { pb.y -= 5.8; pb = rotX(pb, 3.14159265); pb.y += 5.8; }

    float dAlu = sdCyl(pb - vec3(0, 0.15, 0), 3.88, 0.15) - 0.04;
    if (dAlu < best.x) best = vec2(dAlu, 2.0);
    float dHalo = sdCyl(pb - vec3(0, 0.51, 0), 3.80, 0.21) - 0.03;
    if (dHalo < best.x) best = vec2(dHalo, 3.0);
    float dBase = sdCyl(pb - vec3(0, 1.42, 0), 3.74, 0.62) - 0.12;
    if (dBase < best.x) best = vec2(dBase, 4.0);

    float dPlug = sdRoundBox(pb - vec3(0.0, 0.80, -4.35), vec3(0.48, 0.26, 0.72), 0.12);
    float dCab = min(dPlug, min(sdCap(pb, vec3(0, 0.78, -4.9), vec3(0, 0.24, -6.5), 0.22),
                                sdCap(pb, vec3(0, 0.24, -6.5), vec3(-0.6, 0.24, -18.0), 0.22)));
    if (dCab < best.x) best = vec2(dCab, 7.0);

    vec3 pn = rotY(pb, uYawRad);
    float dNeck = min(sdCyl(pn - vec3(0, 2.22, 0), 1.88, 0.18) - 0.05,
                      sdRoundBox(pn - vec3(0, 2.55, 0), vec3(1.35, 0.50, 0.90), 0.20));
    if (dNeck < best.x) best = vec2(dNeck, 5.0);

    vec3 pc = toCubeLocal(p);
    float dCube = sdRoundBox(pc, vec3(4.25), 0.88);
    if (dCube < best.x) best = vec2(dCube, 6.0);
    return best;
}

vec3 calcNormal(vec3 p) {
    vec2 e = vec2(0.008, 0.0);
    return normalize(vec3(
        mapScene(p + e.xyy).x - mapScene(p - e.xyy).x,
        mapScene(p + e.yxy).x - mapScene(p - e.yxy).x,
        mapScene(p + e.yyx).x - mapScene(p - e.yyx).x));
}

vec3 sampleHaloAngle(float ang) {
    float a = mod(ang, 6.2831853);
    if (a < 0.0) a += 6.2831853;
    float f = (a / 6.2831853) * 16.0;
    int i0 = int(floor(f)) % 16;
    int i1 = (i0 + 1) % 16;
    return mix(uHaloColors[i0], uHaloColors[i1], fract(f));
}

vec3 deskBounce(vec3 p) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 16; ++i) {
        float a = float(i) * (6.2831853 / 16.0);
        vec3 lp = vec3(sin(a) * 3.55, 0.42, cos(a) * 3.55);
        float d2 = dot(p - lp, p - lp);
        sum += uHaloColors[i] * (1.0 / (0.85 + d2 * 0.24));
    }
    return sum * 0.26;
}

void main() {
    float aspect = uResolution.x / max(1.0, uResolution.y);
    vec2 ndc = vUv * 2.0 - 1.0;
    vec3 target = vec3(0.0, 5.45, 0.0);
    vec3 ro = target + vec3(sin(uOrbitRad) * cos(uElevRad), sin(uElevRad), cos(uOrbitRad) * cos(uElevRad)) * 25.5;
    vec3 fwd = normalize(target - ro);
    vec3 right = normalize(cross(fwd, vec3(0, 1, 0)));
    vec3 up = cross(right, fwd);
    vec3 rd = normalize(fwd + right * (ndc.x * aspect * 0.44) + up * (ndc.y * 0.44));

    float amb = mix(0.28, 1.0, clamp(uAmbientLux / 180.0, 0.0, 1.0));
    vec3 col = mix(vec3(0.016, 0.018, 0.022), vec3(0.048, 0.052, 0.062), clamp(rd.y * 0.55 + 0.45, 0.0, 1.0)) * mix(0.55, 1.0, amb);

    float t = 1.0;
    vec2 h = vec2(1e6, 0.0);
    bool hit = false;
    for (int i = 0; i < 84; ++i) {
        h = mapScene(ro + rd * t);
        if (h.x < 0.010) { hit = true; break; }
        t += h.x * 0.92;
        if (t > 65.0) break;
    }
    if (hit) {
        vec3 p = ro + rd * t;
        vec3 n = calcNormal(p);
        vec3 v = -rd;
        vec3 key = normalize(vec3(0.58, 0.72, 0.56));
        vec3 rimD = normalize(vec3(-0.68, 0.42, -0.58));
        float ndl = max(0.0, dot(n, key));
        float rim = pow(1.0 - max(0.0, dot(n, v)), 3.2) * (dot(n, rimD) * 0.5 + 0.5);
        int mat = int(h.y + 0.5);
        if (mat == 1) {
            float fine = 0.5 + 0.5 * sin(p.z * 11.5 + sin(p.x * 0.25) * 2.4);
            float broad = 0.5 + 0.5 * sin(p.z * 1.4 + cos(p.x * 0.18) * 1.8);
            vec3 wood = mix(vec3(0.026, 0.019, 0.015), vec3(0.048, 0.034, 0.024), mix(broad, fine, 0.35));
            float ao = smoothstep(3.4, 6.2, length(p.xz));
            float sh = smoothstep(2.6, 10.5, length(p.xz + vec2(1.8, 2.2)));
            float shade = mix(0.18, 1.0, min(ao, mix(0.42, 1.0, sh)));
            col = mix(col, wood * (0.35 + 0.65 * amb) * shade + deskBounce(p) * 1.15, smoothstep(42.0, 11.0, t));
        } else if (mat == 2) {
            float spec = pow(max(0.0, dot(normalize(key + v), n)), 28.0);
            col = vec3(0.42, 0.44, 0.47) * (0.24 + 0.68 * ndl) * amb + vec3(0.85, 0.87, 0.92) * spec * 0.42;
        } else if (mat == 3) {
            col = vec3(0.08, 0.075, 0.07) * amb + sampleHaloAngle(atan(p.x, p.z)) * 1.65;
        } else if (mat == 4 || mat == 5) {
            vec3 alb = (mat == 5) ? vec3(0.036, 0.038, 0.042) : vec3(0.052, 0.055, 0.062);
            float spec = pow(max(0.0, dot(normalize(key + v), n)), 22.0) * 0.14;
            col = alb * (0.26 + 0.78 * ndl) * amb + vec3(0.36, 0.39, 0.45) * (rim * 0.45 + spec);
        } else if (mat == 7) {
            float weave = 0.82 + 0.18 * sin((p.x + p.z) * 30.0);
            col = vec3(0.018, 0.018, 0.021) * weave * (0.30 + 0.72 * ndl) * amb;
        } else if (mat == 6) {
            vec3 lc = toCubeLocal(p);
            float micro = 0.96 + 0.04 * sin(lc.x * 47.0 + lc.y * 61.0 + lc.z * 53.0);
            float spec = pow(max(0.0, dot(normalize(key + v), n)), 26.0) * 0.14;
            col = vec3(0.058, 0.061, 0.068) * micro * (0.24 + 0.80 * ndl) * amb + vec3(0.46, 0.49, 0.56) * (rim * 0.55 + spec);
            if (lc.z > 3.92) {
                float dg = sdRoundBox2D(lc.xy, vec2(3.68), 0.58);
                if (dg < 0.04) {
                    float gm = smoothstep(0.04, -0.02, dg);
                    float fres = 0.03 + 0.14 * pow(1.0 - max(0.0, dot(n, v)), 4.0);
                    float sheen = smoothstep(0.20, 0.98, (lc.y + lc.x * 0.48) * 0.22 + 0.42) * 0.035 * amb;
                    vec3 gc = vec3(0.002, 0.002, 0.003) + vec3(0.58, 0.64, 0.74) * (fres * 0.48 + sheen);
                    float di = sdRoundBox2D(lc.xy, vec2(3.28), 0.30);
                    if (di < 0.04) {
                        vec2 suv = vec2((lc.x + 3.28) / 6.56, (3.28 - lc.y) / 6.56);
                        vec3 scr = pow(texture(uScreenTex, clamp(suv, 0.0, 1.0)).rgb, vec3(2.2));
                        gc = mix(gc, scr * 1.12 + vec3(0.35, 0.40, 0.48) * fres * 0.12, smoothstep(0.04, -0.02, di));
                    }
                    col = mix(col, gc, gm);
                }
            }
        }
    }
    col = col / (1.0 + col * 0.28);
    fragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
)GLSL";
}

}  // namespace sim
