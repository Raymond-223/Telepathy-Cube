#pragma once

#include <cstdint>

#include "pet/telemetry.h"

namespace sim {

class TelemetryBridge {
public:
    TelemetryBridge();
    ~TelemetryBridge();

    TelemetryBridge(const TelemetryBridge&) = delete;
    TelemetryBridge& operator=(const TelemetryBridge&) = delete;

    bool start(const char* host, uint16_t port);
    void stop();
    bool is_running() const { return running_; }

    // Rate-limited 30 Hz UDP JSON broadcast of PetSnapshot
    void tick_and_send(const pet::PetSnapshot& snap, float dt_s);
    uint64_t packets_sent() const { return packets_sent_; }

private:
    bool running_{false};
    intptr_t sock_{-1};
    char host_[64]{"127.0.0.1"};
    uint16_t port_{9876};
    float send_accum_s_{0.0f};
    uint64_t packets_sent_{0};
    char json_buf_[1024]{};
    uint8_t addr_storage_[32]{};
    int addr_len_{0};
};

}  // namespace sim
