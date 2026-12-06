"""Search persisted chat messages through the real server and web gateway."""

import os
import socket
import subprocess
import sys
import tempfile
import time
import uuid

from session_webd import WebSocket, free_port, wait_port


def register(port, name):
    ws = WebSocket(port)
    ws.send(f"LOGIN\t{name}\tTest-password-483!\t1")
    ws.until("STATE\t已登录")
    ws.until("ROOMS_END")
    return ws


def search(ws, request_id, room, query, sender="", before=0):
    ws.send(f"SEARCH\t{request_id}\t{room}\t{query}\t{sender}\t{before}")
    hits = []
    for _ in range(100):
        frame = ws.receive()
        if frame.startswith("SEARCH_ERROR\t" + request_id + "\t"):
            return hits, frame
        if frame.startswith("SEARCH_HIT\t" + request_id + "\t"):
            hits.append(frame.split("\t"))
        if frame.startswith("SEARCH_END\t" + request_id + "\t"):
            return hits, frame
    raise AssertionError("search did not finish")


def main(server_binary, gateway_binary):
    server_port, gateway_port = free_port(), free_port()
    with tempfile.TemporaryDirectory(prefix="dchat-search-test-") as home:
        server = subprocess.Popen([server_binary, "--bind", "127.0.0.1", "--port",
            str(server_port), "--users", os.path.join(home, "users.txt")],
            cwd=home, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        gateway = None
        sockets = []
        try:
            wait_port(server_port)
            gateway = subprocess.Popen([gateway_binary, "--bind", "127.0.0.1", "--port",
                str(gateway_port), "--server", f"127.0.0.1:{server_port}", "--dl", home],
                cwd=home, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            wait_port(gateway_port)
            suffix = uuid.uuid4().hex[:5]
            alice = register(gateway_port, "alice" + suffix)
            bob = register(gateway_port, "bob" + suffix)
            eve = register(gateway_port, "eve" + suffix)
            sockets.extend((alice, bob, eve))
            alice.send("SEND\tmsg1\tplain\tSearchNeedle first")
            alice.until("SEND_ACK\tmsg1")
            bob.send("SEND\tmsg2\tplain\tSearchNeedle second")
            bob.until("SEND_ACK\tmsg2")
            hits, end = search(alice, "q1", "hall", "searchneedle")
            assert len(hits) == 2 and end == "SEARCH_END\tq1\t0", (hits, end)
            assert int(hits[0][3]) > int(hits[1][3]), "newest result should come first"
            time.sleep(0.35)
            hits, end = search(alice, "q2", "hall", "searchneedle", "alice" + suffix)
            assert len(hits) == 1 and end.startswith("SEARCH_END\tq2"), (hits, end)
            target = hits[0][3]
            alice.send("SEARCH_OPEN\thall\t" + target)
            assert alice.until("SEARCH_OPENED\t") == "SEARCH_OPENED\thall\t" + target
            alice.until("CLEAR")
            assert any(frame.split("\t")[-3] == target for frame in
                [alice.until("SAY\t") for _ in range(2)]), "target history row lacks sequence"

            alice.send("INPUT\t/dm bob" + suffix)
            room_id = None
            for _ in range(100):
                frame = alice.receive()
                parts = frame.split("\t")
                if len(parts) > 2 and parts[0] == "ROOM" and parts[2] == "dm":
                    room_id = parts[1]
                    break
            assert room_id, "DM room not created"
            alice.send("SEND\tsecret\tplain\tPrivateSearchNeedle")
            observed = []
            try:
                for _ in range(40):
                    frame = alice.receive()
                    observed.append(frame)
                    if frame == "SEND_ACK\tsecret":
                        break
            except socket.timeout:
                pass
            assert "SEND_ACK\tsecret" in observed, observed
            hits, end = search(eve, "q3", room_id, "PrivateSearchNeedle")
            assert not hits and end.startswith("SEARCH_ERROR\tq3\t"), (hits, end)
            hits, end = search(bob, "q4", room_id, "PrivateSearchNeedle")
            assert len(hits) == 1 and end.startswith("SEARCH_END\tq4\t"), (hits, end)
            print("message search integration: OK")
        finally:
            for ws in sockets:
                ws.close()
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
