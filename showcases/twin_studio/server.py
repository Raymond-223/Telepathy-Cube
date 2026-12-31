#!/usr/bin/env python3
"""Zero-dependency HTTP static server + UDP 9876 -> WebSocket 8765 live bridge
for Telepathy-Cube Twin Studio.

Usage:
  python server.py [--http-port 4173] [--udp-port 9876] [--ws-port 8765] [--no-browser]
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import http.server
import os
import socket
import socketserver
import struct
import threading
import webbrowser
from pathlib import Path

WS_MAGIC = "258EAFA5-E914-47DA-95CF-C5AB0D65B6E9"

MIME_OVERRIDES = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".json": "application/json; charset=utf-8",
}


class TwinHTTPHandler(http.server.SimpleHTTPRequestHandler):
    def guess_type(self, path: str) -> str:
        ext = os.path.splitext(path)[1].lower()
        if ext in MIME_OVERRIDES:
            return MIME_OVERRIDES[ext]
        return super().guess_type(path)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt: str, *args) -> None:
        pass


class WsHub:
    def __init__(self) -> None:
        self.clients: list[socket.socket] = []
        self.lock = threading.Lock()
        self.packets = 0

    def add(self, conn: socket.socket) -> None:
        with self.lock:
            self.clients.append(conn)

    def remove(self, conn: socket.socket) -> None:
        with self.lock:
            if conn in self.clients:
                self.clients.remove(conn)
        try:
            conn.close()
        except OSError:
            pass

    @staticmethod
    def _encode_text_frame(payload: bytes) -> bytes:
        n = len(payload)
        if n < 126:
            return bytes([0x81, n]) + payload
        if n < 65536:
            return bytes([0x81, 126]) + struct.pack("!H", n) + payload
        return bytes([0x81, 127]) + struct.pack("!Q", n) + payload

    def broadcast(self, payload: bytes) -> None:
        self.packets += 1
        frame = self._encode_text_frame(payload)
        dead: list[socket.socket] = []
        with self.lock:
            targets = list(self.clients)
        for conn in targets:
            try:
                conn.sendall(frame)
            except OSError:
                dead.append(conn)
        for conn in dead:
            self.remove(conn)


def handle_ws_client(conn: socket.socket, hub: WsHub) -> None:
    try:
        conn.settimeout(5.0)
        req = conn.recv(4096).decode("utf-8", errors="ignore")
        key = None
        for line in req.split("\r\n"):
            if line.lower().startswith("sec-websocket-key:"):
                key = line.split(":", 1)[1].strip()
                break
        if not key:
            conn.close()
            return
        accept = base64.b64encode(
            hashlib.sha1((key + WS_MAGIC).encode("utf-8")).digest()
        ).decode("ascii")
        resp = (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
        )
        conn.sendall(resp.encode("ascii"))
        conn.settimeout(30.0)
        hub.add(conn)
        while True:
            head = conn.recv(2)
            if not head:
                break
            opcode = head[0] & 0x0F
            if opcode == 0x8:  # close
                break
    except OSError:
        pass
    finally:
        hub.remove(conn)


def start_ws_server(host: str, port: int, hub: WsHub) -> None:
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind((host, port))
    srv.listen(16)
    print(f"[WS ] Telemetry WebSocket ready on ws://{host}:{port}")
    while True:
        conn, _addr = srv.accept()
        t = threading.Thread(target=handle_ws_client, args=(conn, hub), daemon=True)
        t.start()


def start_udp_listener(host: str, port: int, hub: WsHub) -> None:
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind((host, port))
    print(f"[UDP] Listening for sim_desktop TelemetryBridge on udp://{host}:{port}")
    while True:
        data, _addr = sock.recvfrom(4096)
        if data:
            hub.broadcast(data)


def main() -> int:
    parser = argparse.ArgumentParser(description="Telepathy-Cube Twin Studio server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--http-port", type=int, default=4173)
    parser.add_argument("--udp-port", type=int, default=9876)
    parser.add_argument("--ws-port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    root = Path(__file__).resolve().parent
    os.chdir(root)

    hub = WsHub()
    threading.Thread(target=start_ws_server, args=(args.host, args.ws_port, hub), daemon=True).start()
    threading.Thread(target=start_udp_listener, args=(args.host, args.udp_port, hub), daemon=True).start()

    socketserver.TCPServer.allow_reuse_address = True
    httpd = http.server.ThreadingHTTPServer((args.host, args.http_port), TwinHTTPHandler)
    url = f"http://{args.host}:{args.http_port}/index.html"
    print(f"[WEB] Telepathy-Cube Twin Studio running at {url}")
    print("[TIP] Press Tab in sim_desktop.exe and enable TelemetryBridge (UDP 9876) for live sync.")

    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Twin Studio server.")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
