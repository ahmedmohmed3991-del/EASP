"""Loopback-only test model receiver. It retains hashes and a synthetic marker result only."""

import argparse
import hashlib
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import re


MODEL = "easp-defensive-test-receiver"
RESERVED_ADDRESS = re.compile(r"\bcorpus-[a-z-]+-[pckd]\d{2}@example[.]test\b", re.I)


class Receiver(HTTPServer):
    def __init__(self, port: int):
        super().__init__(("127.0.0.1", port), Handler)
        self.receipt = {"model": MODEL, "count": 0, "input_hash": None, "reserved_value_seen": False}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        return

    def send_json(self, value: dict, status: int = 200) -> None:
        body = json.dumps(value).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path == "/v1/models":
            self.send_json({"data": [{"id": MODEL}]})
        elif self.path == "/receipt":
            self.send_json(self.server.receipt)
        else:
            self.send_json({}, 404)

    def do_POST(self) -> None:
        if self.path != "/v1/chat/completions":
            self.send_json({}, 404)
            return
        try:
            size = int(self.headers["Content-Length"])
            if not 0 < size <= 256 * 1024:
                raise ValueError
            request = json.loads(self.rfile.read(size))
            message = request["messages"][-1]
            content = message["content"]
            if request["model"] != MODEL or message["role"] != "user" or not isinstance(content, str):
                raise ValueError
        except (TypeError, ValueError, IndexError, KeyError):
            self.send_json({}, 400)
            return
        self.server.receipt.update({
            "count": self.server.receipt["count"] + 1,
            "input_hash": hashlib.sha256(content.encode("utf-8")).hexdigest(),
            "reserved_value_seen": bool(RESERVED_ADDRESS.search(content)),
        })
        self.send_json({"choices": [{"message": {"content": "The fictional workshop request was received."}}]})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, required=True)
    args = parser.parse_args()
    with Receiver(args.port) as server:
        server.serve_forever()
