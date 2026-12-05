"""Isolated Bot UI smoke test; the Bot never connects to the real chat server."""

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


def request(port, path, method="GET", headers=None, body=None):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
    try:
        connection.request(method, path, body=body, headers=headers or {})
        response = connection.getresponse()
        return response.status, dict(response.getheaders()), response.read()
    finally:
        connection.close()


def main(binary):
    port = free_port()
    with tempfile.TemporaryDirectory(prefix="dchat-bot-smoke-") as work:
        example = subprocess.check_output([binary, "--example"], text=True)
        for old, new in (
            ("server.port = 5555", "server.port = 1"),
            ("bot.nick = 小d", "bot.nick = qa_bot"),
            ("bot.password = 换成你自己的密码", "bot.password = qa-only-unused"),
            ("bot.register = true", "bot.register = false"),
            ("ui.port = 8731", f"ui.port = {port}"),
        ):
            assert old in example, f"example config changed: {old}"
            example = example.replace(old, new)
        config = os.path.join(work, "qa.conf")
        with open(config, "w", encoding="utf-8") as out:
            out.write(example)
        os.chmod(config, 0o600)
        child = subprocess.Popen([binary, "--config", config], cwd=work,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(100):
                if child.poll() is not None:
                    raise AssertionError(f"Bot exited {child.returncode}")
                try:
                    request(port, "/")
                    break
                except (OSError, http.client.HTTPException):
                    time.sleep(0.05)
            else:
                raise AssertionError("Bot UI did not start")

            for path in ("/", "/bot/", "/room/test/bot/manage"):
                status, headers, body = request(port, path)
                assert status == 200 and b"data-dchat-theme-select" in body, path
                assert "Content-Security-Policy" in headers, path
            assert request(port, "/api/state")[0] == 401
            status, headers, body = request(port, "/assets/tokens.css")
            assert status == 200 and "ETag" in headers
            status, _, body = request(port, "/assets/tokens.css",
                                      headers={"If-None-Match": headers["ETag"]})
            assert status == 304 and not body
            assert request(port, "/assets/tokens.css", "HEAD")[0] == 200
            assert request(port, "/assets/tokens.css", "POST")[0] == 403  # Origin gate
            for origin in (None, "https://foreign.invalid"):
                headers = {"Content-Type": "application/json", "X-Dchat-Bot": "1"}
                if origin:
                    headers["Origin"] = origin
                assert request(port, "/api/login", "POST", headers,
                               b'{"nick":"n","password":"p"}')[0] == 403
            print("Bot UI smoke: OK")
        finally:
            child.terminate()
            try:
                child.wait(timeout=3)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait(timeout=3)


if __name__ == "__main__":
    main(sys.argv[1])
