#include "pet/telemetry.h"

#include <cstdio>

namespace pet {

std::size_t format_snapshot_json(const PetSnapshot& snap, char* out_buf, std::size_t capacity) {
    if (!out_buf || capacity < 64) return 0;

    const int n = std::snprintf(
        out_buf, capacity,
        "{\"v\":%u,\"frame\":%u,\"t\":%.3f,"
        "\"state\":\"%s\",\"phys\":\"%u\",\"interact\":\"%u\",\"sleep_phase\":\"%u\","
        "\"activity\":\"%s\",\"act_prog\":%.3f,"
        "\"dream\":\"%s\",\"prev_dream\":\"%s\",\"dream_fade\":%.3f,"
        "\"expr\":\"%s\",\"egg\":%u,"
        "\"mood\":{\"valence\":%.3f,\"arousal\":%.3f,\"energy\":%.3f},"
        "\"motion\":{\"yaw\":%.2f,\"pitch\":%.2f,\"tilt\":%.3f,\"compliance\":%s,\"stall\":%s},"
        "\"pose\":{\"eye_open\":%.3f,\"gaze_x\":%.3f,\"gaze_y\":%.3f},"
        "\"halo\":{\"raw_ma\":%.1f,\"est_ma\":%.1f,\"scale\":%.3f,\"r\":%u,\"g\":%u,\"b\":%u},"
        "\"lux\":%.1f}",
        snap.version,
        snap.frame_index,
        static_cast<double>(snap.sim_time_s),
        to_string(snap.state),
        static_cast<unsigned>(snap.phys_react),
        static_cast<unsigned>(snap.interact),
        static_cast<unsigned>(snap.sleep_phase),
        to_string(snap.activity),
        static_cast<double>(snap.activity_progress),
        to_string(snap.dream),
        to_string(snap.prev_dream),
        static_cast<double>(snap.dream_fade),
        to_string(snap.expression),
        static_cast<unsigned>(snap.easter_egg),
        static_cast<double>(snap.mood.valence),
        static_cast<double>(snap.mood.arousal),
        static_cast<double>(snap.mood.energy),
        static_cast<double>(snap.yaw_deg),
        static_cast<double>(snap.pitch_deg),
        static_cast<double>(snap.head_tilt_rad),
        snap.compliance_active ? "true" : "false",
        snap.stall_protected ? "true" : "false",
        static_cast<double>(snap.eye_open),
        static_cast<double>(snap.gaze_x),
        static_cast<double>(snap.gaze_y),
        static_cast<double>(snap.halo_raw_ma),
        static_cast<double>(snap.halo_current_ma),
        static_cast<double>(snap.halo_throttle_scale),
        static_cast<unsigned>(snap.halo_avg_rgb.r),
        static_cast<unsigned>(snap.halo_avg_rgb.g),
        static_cast<unsigned>(snap.halo_avg_rgb.b),
        static_cast<double>(snap.ambient_lux));

    if (n <= 0 || static_cast<std::size_t>(n) >= capacity) {
        return 0;
    }
    return static_cast<std::size_t>(n);
}

}  // namespace pet
