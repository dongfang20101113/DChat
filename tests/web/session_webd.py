"""Exercise the real gateway and upstream login, resume, and logout flow."""

import http.client
import base64
import os
import socket
import subprocess
import sys
import tempfile
import time
import uuid


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_port(port):
    for _ in range(100):
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                return
        except OSError:
            time.sleep(0.05)
    raise AssertionError(f"port {port} did not open")


def request_http(port, path, method="GET", headers=None, body=None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        conn.request(method, path, body=body, headers=headers or {})
        result = conn.getresponse()
        return result.status, dict(result.getheaders()), result.read()
    finally:
        conn.close()


class WebSocket:
    def __init__(self, port, cookie="", secure=True):
        self.sock = socket.create_connection(("127.0.0.1", port), timeout=5)
        self.sock.settimeout(5)
        self.buffer = b""
        request = (
            f"GET /ws HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n"
            f"Origin: {'https' if secure else 'http'}://127.0.0.1:{port}\r\n"
            "Upgrade: websocket\r\nConnection: Upgrade\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n"
            f"{'Cookie: dchat_session=' + cookie + chr(13) + chr(10) if cookie else ''}\r\n"
        )
        self.sock.sendall(request.encode("ascii"))
        while b"\r\n\r\n" not in self.buffer:
            self.buffer += self.sock.recv(4096)
        head, self.buffer = self.buffer.split(b"\r\n\r\n", 1)
        assert b"101 Switching Protocols" in head, head

    def read_exact(self, count):
        while len(self.buffer) < count:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise AssertionError("WebSocket closed early")
            self.buffer += chunk
        data, self.buffer = self.buffer[:count], self.buffer[count:]
        return data

    def receive(self):
        first, second = self.read_exact(2)
        size = second & 0x7f
        if size == 126:
            size = int.from_bytes(self.read_exact(2), "big")
        elif size == 127:
            size = int.from_bytes(self.read_exact(8), "big")
        payload = self.read_exact(size)
        assert first & 0x0f == 1
        return payload.decode("utf-8")

    def send(self, text):
        body = text.encode("utf-8")
        mask = os.urandom(4)
        if len(body) < 126:
            head = bytes([0x81, 0x80 | len(body)])
        else:
            head = bytes([0x81, 0xfe]) + len(body).to_bytes(2, "big")
        self.sock.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(body)))

    def until(self, prefix):
        for _ in range(80):
            line = self.receive()
            if line.startswith(prefix):
                return line
        raise AssertionError(f"did not receive {prefix}")

    def until_contains(self, phrase):
        for _ in range(80):
            line = self.receive()
            if phrase in line:
                return line
        raise AssertionError(f"did not receive {phrase}")

    def close(self):
        self.sock.close()


def main(server_binary, gateway_binary):
    server_port, gateway_port = free_port(), free_port()
    while gateway_port == server_port:
        gateway_port = free_port()
    with tempfile.TemporaryDirectory(prefix="dchat-session-test-") as home:
        server = subprocess.Popen([server_binary, "--bind", "127.0.0.1", "--port",
            str(server_port), "--users", os.path.join(home, "users.txt")],
            cwd=home, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        gateway = None
        try:
            wait_port(server_port)
            gateway = subprocess.Popen([gateway_binary, "--bind", "127.0.0.1", "--port",
                str(gateway_port), "--server", f"127.0.0.1:{server_port}", "--dl", home],
                cwd=home, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            wait_port(gateway_port)
            assert b'false' in request_http(gateway_port, "/auth/state")[2]
            user = "test" + uuid.uuid4().hex[:8]
            ws = WebSocket(gateway_port)
            avatar_path = "/avatar/" + user.encode("utf-8").hex()
            avatar = b"RIFF" + (22).to_bytes(4, "little") + b"WEBPVP8X" + \
                     (10).to_bytes(4, "little") + b"\0" * 10
            ws.send("AVATAR\t" + base64.b64encode(avatar).decode("ascii"))
            assert request_http(gateway_port, avatar_path)[0] == 404
            assert request_http(gateway_port, avatar_path + "?optional=1")[0] == 204
            ws.send(f"LOGIN\t{user}\tTest-password-483!\t1")
            ws.until("STATE\t已登录")
            ticket = ws.until("AUTH_TICKET\t").split("\t", 1)[1]
            ws.send("SEND\tplain1\tplain\tHello from send test")
            own = ws.until_contains("Hello from send test")
            assert "Hello from send test" in own and own.endswith("\t1\t0"), own
            assert ws.until("SEND_ACK\t") == "SEND_ACK\tplain1"
            # Replaying the same message must not acknowledge a new send.
            ws.send("INPUT\t/open hall")
            ws.until("CLEAR")
            ws.send("SEND\tplain2\tplain\tHello from send test")
            echoed = 0
            for _ in range(80):
                frame = ws.receive()
                if frame.startswith("SAY\t") and "Hello from send test" in frame:
                    echoed += 1
                if frame == "SEND_ACK\tplain2":
                    break
            else:
                raise AssertionError("second send had no confirmation")
            assert echoed >= 2, "history replay falsely confirmed a pending send"
            ws.send("SEND\tmd1\tmarkdown\t/this-is-markdown")
            own = ws.until_contains("/this-is-markdown")
            assert "/this-is-markdown" in own and own.endswith("\t1\t0"), own
            assert ws.until("SEND_ACK\t") == "SEND_ACK\tmd1"
            ws.send("SEND\tbad1\tunknown\twrong mode")
            assert ws.until("SEND_FAIL\tbad1\t").startswith("SEND_FAIL\tbad1\t")
            ws.send("AVATAR\t" + base64.b64encode(b"<script>bad</script>").decode("ascii"))
            ws.until("ERROR\t头像")
            assert request_http(gateway_port, avatar_path)[0] == 404
            ws.send("AVATAR\t" + base64.b64encode(avatar).decode("ascii"))
            ws.until("AVATAR_UPDATED\t" + user)
            assert request_http(gateway_port, avatar_path)[2] == avatar
            origin = {"Origin": f"https://127.0.0.1:{gateway_port}"}
            status, headers, _ = request_http(gateway_port, "/auth/session", "POST", origin,
                                       "ticket=" + ticket)
            assert status == 204, status
            cookie = headers["Set-Cookie"]
            assert all(flag in cookie for flag in ("HttpOnly", "Secure", "SameSite=Strict"))
            session_id = cookie.split(";", 1)[0].split("=", 1)[1]
            session_file = os.path.join(home, "users.txt.sessions")
            with open(session_file, "r", encoding="utf-8") as stored:
                assert session_id not in stored.read(), "raw session token reached disk"
            if os.name != "nt":
                assert os.stat(session_file).st_mode & 0o077 == 0, "session file is world-readable"
            assert request_http(gateway_port, "/auth/session", "POST", origin,
                        "ticket=" + ticket)[0] == 403  # ticket cannot be replayed
            assert b'true' in request_http(gateway_port, "/auth/state", headers={
                "Cookie": "dchat_session=" + session_id})[2]
            competing = WebSocket(gateway_port, session_id)
            competing.send("RESUME")
            assert "昵称已被占用" in competing.until("ERROR\t")
            competing.close()
            assert b'true' in request_http(gateway_port, "/auth/state", headers={
                "Cookie": "dchat_session=" + session_id})[2]
            # The upstream chat server allows one live connection per nickname.
            # A page reload closes its old socket before the new one resumes.
            ws.close()
            time.sleep(0.2)
            gateway.terminate()
            gateway.wait(timeout=3)
            gateway = subprocess.Popen([gateway_binary, "--bind", "127.0.0.1", "--port",
                str(gateway_port), "--server", f"127.0.0.1:{server_port}", "--dl", home],
                cwd=home, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            wait_port(gateway_port)
            assert b'true' in request_http(gateway_port, "/auth/state", headers={
                "Cookie": "dchat_session=" + session_id})[2], "gateway restart lost session"
            server.terminate()
            server.wait(timeout=3)
            assert request_http(gateway_port, "/auth/state", headers={
                "Cookie": "dchat_session=" + session_id})[0] == 503
            status, headers, _ = request_http(gateway_port, "/auth/logout", "POST", {
                **origin, "Cookie": "dchat_session=" + session_id})
            assert status == 503 and "Set-Cookie" not in headers, "network loss cleared session"
            server = subprocess.Popen([server_binary, "--bind", "127.0.0.1", "--port",
                str(server_port), "--users", os.path.join(home, "users.txt")],
                cwd=home, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            wait_port(server_port)
            assert b'true' in request_http(gateway_port, "/auth/state", headers={
                "Cookie": "dchat_session=" + session_id})[2], "server restart lost session"
            resumed = WebSocket(gateway_port, session_id)
            resumed.send("RESUME")
            resumed.until("STATE\t已登录")
            resumed.send("INPUT\t/cp New-password-482!")
            resumed.until_contains("密码已修改")
            assert b'false' in request_http(gateway_port, "/auth/state", headers={
                "Cookie": "dchat_session=" + session_id})[2], "password change left old session valid"
            resumed.send("REKEY")
            new_ticket = resumed.until("AUTH_TICKET\t").split("\t", 1)[1]
            new_cookie = request_http(gateway_port, "/auth/session", "POST", origin,
                                      "ticket=" + new_ticket)[1]["Set-Cookie"]
            new_session_id = new_cookie.split(";", 1)[0].split("=", 1)[1]
            resumed.close()
            time.sleep(0.2)
            updated = WebSocket(gateway_port, new_session_id)
            updated.send("RESUME")
            updated.until("STATE\t已登录")
            assert request_http(gateway_port, "/auth/logout", "POST", {
                **origin, "Cookie": "dchat_session=" + new_session_id})[0] == 204
            assert b'false' in request_http(gateway_port, "/auth/state", headers={
                "Cookie": "dchat_session=" + new_session_id})[2]
            expired = WebSocket(gateway_port, new_session_id)
            expired.send("RESUME")
            expired.until("AUTH_REQUIRED")
            for item in (updated, expired):
                item.close()
            print("web session integration: OK")
        finally:
            if gateway:
                gateway.terminate()
                try:
                    gateway.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    gateway.kill()
            server.terminate()
            try:
                server.wait(timeout=3)
            except subprocess.TimeoutExpired:
                server.kill()


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
