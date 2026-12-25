#!/usr/bin/env python3
"""Optional TelemetryBridge UDP 30 Hz listener & PNG snapshot inspector."""

import argparse
import json
import socket
import struct
import sys


def verify_udp(host: str, port: int, count: int, timeout: float) -> int:
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.bind((host, port))
    sock.settimeout(timeout)
    print(f"Listening for {count} PetSnapshot JSON packets on udp://{host}:{port} ...")
    received = 0
    try:
        while received < count:
            data, addr = sock.recvfrom(4096)
            obj = json.loads(data.decode("utf-8"))
            assert obj.get("v") == 3
            assert obj["halo"]["est_ma"] <= 450.0 + 1e-3
            assert -60.1 <= obj["motion"]["yaw"] <= 60.1
            assert -10.1 <= obj["motion"]["pitch"] <= 25.1
            received += 1
            if received == 1 or received == count:
                print(
                    f"[{received}/{count}] from {addr}: state={obj['state']} "
                    f"yaw={obj['motion']['yaw']:+.1f} pitch={obj['motion']['pitch']:+.1f} "
                    f"halo={obj['halo']['est_ma']:.1f}mA (scale={obj['halo']['scale']:.2f})"
                )
    finally:
        sock.close()
    print("UDP telemetry verification PASS.")
    return 0


def verify_png(path: str) -> int:
    with open(path, "rb") as f:
        sig = f.read(8)
        if sig != b"\x89PNG\r\n\x1a\n":
            print(f"FAIL: invalid PNG signature in {path}", file=sys.stderr)
            return 1
        _length = struct.unpack(">I", f.read(4))[0]
        ctype = f.read(4)
        ihdr = f.read(13)
        if ctype != b"IHDR":
            print(f"FAIL: missing IHDR in {path}", file=sys.stderr)
            return 1
        w, h, bit_depth, color_type = struct.unpack(">IIBB", ihdr[:10])
        print(f"PNG OK: {path} ({w}x{h}, depth={bit_depth}, color={color_type})")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Telepathy-Cube v3.0 smoke verifier")
    parser.add_argument("--udp", action="store_true", help="Listen & validate UDP telemetry packets")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=9876)
    parser.add_argument("--count", type=int, default=5)
    parser.add_argument("--timeout", type=float, default=5.0)
    parser.add_argument("--png", nargs="*", default=[], help="Validate PNG snapshot headers")
    args = parser.parse_args()

    rc = 0
    for p in args.png:
        rc |= verify_png(p)
    if args.udp:
        rc |= verify_udp(args.host, args.port, args.count, args.timeout)
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
