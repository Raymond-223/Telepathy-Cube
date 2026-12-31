#include "telemetry_bridge.h"

#include <cstdio>
#include <cstring>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
#else
#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>
#endif

namespace sim {

TelemetryBridge::TelemetryBridge() = default;

TelemetryBridge::~TelemetryBridge() {
    stop();
}

bool TelemetryBridge::start(const char* host, uint16_t port) {
    stop();

#ifdef _WIN32
    WSADATA wsa{};
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) {
        return false;
    }
    SOCKET s = ::socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (s == INVALID_SOCKET) {
        WSACleanup();
        return false;
    }
    sock_ = static_cast<intptr_t>(s);
#else
    int s = ::socket(AF_INET, SOCK_DGRAM, 0);
    if (s < 0) return false;
    sock_ = static_cast<intptr_t>(s);
#endif

    std::strncpy(host_, (host && host[0]) ? host : "127.0.0.1", sizeof(host_) - 1);
    host_[sizeof(host_) - 1] = '\0';
    port_ = port;

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(port_);
    if (::inet_pton(AF_INET, host_, &addr.sin_addr) != 1) {
        stop();
        return false;
    }
    static_assert(sizeof(addr) <= sizeof(addr_storage_));
    std::memcpy(addr_storage_, &addr, sizeof(addr));
    addr_len_ = static_cast<int>(sizeof(addr));
    send_accum_s_ = 0.0f;
    packets_sent_ = 0;
    running_ = true;
    return true;
}

void TelemetryBridge::stop() {
    if (sock_ != -1) {
#ifdef _WIN32
        ::closesocket(static_cast<SOCKET>(sock_));
        WSACleanup();
#else
        ::close(static_cast<int>(sock_));
#endif
        sock_ = -1;
    }
    running_ = false;
    addr_len_ = 0;
}

void TelemetryBridge::tick_and_send(const pet::PetSnapshot& snap, float dt_s) {
    if (!running_ || sock_ == -1) return;
    send_accum_s_ += dt_s;
    constexpr float kPeriod = 1.0f / 30.0f;  // 30 Hz broadcast
    if (send_accum_s_ < kPeriod) return;
    send_accum_s_ = 0.0f;

    const std::size_t n = pet::format_snapshot_json(snap, json_buf_, sizeof(json_buf_));
    if (n == 0) return;

    const sockaddr* sa = reinterpret_cast<const sockaddr*>(addr_storage_);
#ifdef _WIN32
    const int sent = ::sendto(static_cast<SOCKET>(sock_), json_buf_, static_cast<int>(n), 0, sa, addr_len_);
#else
    const ssize_t sent = ::sendto(static_cast<int>(sock_), json_buf_, n, 0, sa, static_cast<socklen_t>(addr_len_));
#endif
    if (sent > 0) {
        ++packets_sent_;
    }
}

}  // namespace sim
