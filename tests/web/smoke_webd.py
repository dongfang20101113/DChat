"""Run isolated loopback HTTP and WebSocket route checks for dchat_webd."""

import http.client
import os
import socket
import subprocess
import sys
import tempfile
import time


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def request(port, path, method="GET", headers=None):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
    try:
        connection.request(method, path, headers=headers or {})
        response = connection.getresponse()
        body = response.read()
        return response.status, dict(response.getheaders()), body
    finally:
        connection.close()


def upgrade(port, path, origin):
    with socket.create_connection(("127.0.0.1", port), timeout=3) as sock:
        sock.settimeout(3)
        message = (
            f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n"
            f"Origin: {origin}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n"
        )
        sock.sendall(message.encode("ascii"))
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = sock.recv(4096)
            if not chunk:
                raise AssertionError("WebSocket handshake closed early")
            head += chunk
        return int(head.split(b" ", 2)[1])


def main(binary):
    port = free_port()
    with tempfile.TemporaryDirectory(prefix="dchat-webd-smoke-") as downloads:
        child = subprocess.Popen(
            [binary, "--bind", "127.0.0.1", "--port", str(port),
             "--server", "127.0.0.1:1", "--dl", downloads],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        try:
            for _ in range(100):
                if child.poll() is not None:
                    raise AssertionError(f"webd exited {child.returncode}")
                try:
                    request(port, "/")
                    break
                except (OSError, http.client.HTTPException):
                    time.sleep(0.05)
            else:
                raise AssertionError("webd did not start")

            for path in ("/", "/index.html", "/chat", "/room/test", "/room/test/settings", "/download", "/bot"):
                assert request(port, path)[0] == 200, path
            status, _, plaza = request(port, "/apps")
            assert status == 200
            for old, new in (("horizon", ""), ("tides", "/tides"), ("glimmer", "/island")):
                entry = "/apps/glimmer" + new
                assert f'href="{entry}"'.encode() in plaza
                assert f'href="/{old}"'.encode() not in plaza
                for suffix, dest in (("", entry), (".html", "/apps/glimmer" + (new or "/horizon") + ".html")):
                    url = "/" + old + suffix
                    for method in ("GET", "HEAD"):
                        status, fields, body = request(port, url + "?old=1", method)
                        assert status == 302 and fields["Location"] == dest and not body, url
                        assert "Set-Cookie" not in fields
                    assert request(port, url, "POST")[0] == 405
            assert request(port, "/horizon/other")[0] == 404
            home = request(port, "/")[2]
            assert b'data-star="false"' in home
            assert request(port, "/github/star/start", "POST")[0] == 404
            assert b'id="idea"' in home and b'__UPLOAD_MB__' not in home
            status, headers, chat = request(port, "/chat")
            assert status == 200 and b'id="loginForm"' in chat
            assert "frame-src 'self'" in headers["Content-Security-Policy"]
            assert "unsafe-inline" not in headers["Content-Security-Policy"]
            assert b'id="rcBotTemplate"' in chat and b'__ROOM_BOT_FORM__' not in chat
            status, headers, runner = request(port, "/miniapp/runner")
            policy = headers["Content-Security-Policy"]
            assert status == 200 and b"dchat:init" in runner
            for directive in ("sandbox allow-scripts", "connect-src 'none'", "default-src 'none'",
                              "form-action 'none'", "frame-ancestors 'self'", "worker-src 'none'"):
                assert directive in policy
            assert "allow-same-origin" not in policy and "unsafe-eval" not in policy
            assert "Set-Cookie" not in headers
            assert request(port, "/assets/chat/miniapp-runner.html")[0] == 404
            assert request(port, "/miniapp/runner", "POST")[0] == 405
            assert b'data-room="test"' in request(port, "/room/test")[2]
            status, _, center = request(port, "/room/test/center?tab=members")
            assert status == 200 and b'data-room="test"' in center
            assert b'id="roomCenter"' in center and b'id="rpanel"' not in center
            assert b'__ROOM_CENTER__' not in center
            assert request(port, "/room/test/center/extra")[0] == 404
            assert request(port, "/assets/chat/center.html")[0] == 404
            assert request(port, "/assets/home/index.html")[0] == 404
            assert request(port, "/download/manifest.json")[0] == 200
            assert request(port, "/admin")[0] == 404  # admin listener disabled
            status, headers, body = request(port, "/missing")
            assert status == 404 and "返回聊天".encode() in body
            for name in ("tokens.css", "theme.js", "icons.svg", "chat/page.css", "chat/panel.css", "chat/center.js",
                         "home/page.css", "home/page.js", "home/sky.js", "home/mark.svg",
                         "markdown.css", "markdown.js", "home/star.js"):
                status, asset_headers, _ = request(port, "/assets/" + name)
                assert status == 200 and "ETag" in asset_headers, name
                status, _, body = request(port, "/assets/" + name,
                                          headers={"If-None-Match": asset_headers["ETag"]})
                assert status == 304 and not body, name
            status, _, body = request(port, "/assets/tokens.css", "HEAD")
            assert status == 200 and not body
            assert request(port, "/assets/tokens.css", "POST")[0] == 405
            assert upgrade(port, "/not-ws", f"http://127.0.0.1:{port}") == 404
            assert upgrade(port, "/ws", "https://foreign.invalid") == 403
            assert upgrade(port, "/ws", f"http://127.0.0.1:{port}") == 101
            status, headers, _ = request(port, "/")
            for header in ("Content-Security-Policy", "X-Content-Type-Options",
                           "Referrer-Policy", "Permissions-Policy", "X-Frame-Options"):
                assert header in headers, header
            print("webd route smoke: OK")
        finally:
            child.terminate()
            try:
                child.wait(timeout=3)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait(timeout=3)


if __name__ == "__main__":
    main(sys.argv[1])
