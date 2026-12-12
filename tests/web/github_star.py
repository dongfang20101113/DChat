"""Exercise webd's GitHub App handshake locally without using a GitHub account."""
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from smoke_webd import free_port, request


def check(port):
    headers = {"Host": "test.example", "Origin": "https://test.example",
               "X-Forwarded-Proto": "https", "X-DChat-Star": "1"}
    start = "/github/star/start"
    assert b'data-star="true"' in request(port, "/", headers=headers)[2]
    assert request(port, start, "GET", headers)[0] == 404
    for key, value, expected in (("Host", "other.example", 404), ("X-Forwarded-Proto", "http", 404),
                                 ("Origin", "https://other.example", 403), ("X-DChat-Star", "", 403)):
        assert request(port, start, "POST", {**headers, key: value})[0] == expected
    status, response, body = request(port, start, "POST", headers)
    assert status == 200 and b"secret-fixture" not in body
    assert response["Cache-Control"] == "no-store"
    cookie = response["Set-Cookie"]
    for part in ("__Host-dchat_star=", "Secure", "HttpOnly", "SameSite=Lax", "Max-Age=600"):
        assert part in cookie
    url = urlparse(body.decode())
    assert (url.scheme, url.netloc, url.path) == ("https", "github.com", "/login/oauth/authorize")
    args = parse_qs(url.query)
    assert args["redirect_uri"] == ["https://test.example/github/star/callback"]
    assert args["code_challenge_method"] == ["S256"] and len(args["code_challenge"][0]) == 43
    state = args["state"][0]
    assert len(state) == 64 and state not in cookie
    callback = "/github/star/callback?error=access_denied&state=" + state
    assert request(port, callback, headers=headers)[0] == 400
    headers["Cookie"] = "unrelated=1; " + cookie.split(";")[0]
    assert request(port, callback + "0", headers=headers)[0] == 400
    assert request(port, callback + "&state=" + state, headers=headers)[0] == 400
    status, response, body = request(port, callback, headers=headers)
    assert status == 200 and b'data-result="cancel"' in body
    assert "Max-Age=0" in response["Set-Cookie"]
    assert request(port, callback, headers=headers)[0] == 400


if __name__ == "__main__":
    port = free_port()
    with tempfile.TemporaryDirectory() as folder:
        Path(folder, "github-star").write_text("test.example\nclient-fixture\nsecret-fixture\n")
        proc = subprocess.Popen([sys.argv[1], "--bind", "127.0.0.1", "--port", str(port)],
                                cwd=folder, env={**os.environ, "CREDENTIALS_DIRECTORY": folder})
        try:
            for _ in range(100):
                try:
                    request(port, "/")
                    break
                except OSError:
                    time.sleep(.05)
            check(port)
        finally:
            proc.terminate()
            proc.wait(timeout=5)
