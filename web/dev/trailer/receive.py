"""Dev-only receiver for the trailer page: writes files POSTed to http://127.0.0.1:8799/<name> into docs/launch/.

    python web/dev/trailer/receive.py            # then open /dev/trailer.html?save and press Render

Standard library only. It binds to 127.0.0.1, accepts plain file names only (letters, digits, '.', '-', '_') and
answers the browser's CORS preflight, since the page is served from another port.
"""
import json
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

OUT = Path(__file__).resolve().parents[3] / "docs" / "launch"
NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$")


class Receiver(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_POST(self):
        name = unquote(self.path.lstrip("/"))
        if not NAME.match(name):
            self.send_response(400)
            self._cors()
            self.end_headers()
            return
        n = int(self.headers.get("Content-Length") or 0)
        data = self.rfile.read(n)
        OUT.mkdir(parents=True, exist_ok=True)
        tmp = OUT / (name + ".part")
        tmp.write_bytes(data)
        tmp.replace(OUT / name)
        body = json.dumps({"path": str(OUT / name), "bytes": len(data)}).encode()
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)
        print(f"saved {OUT / name} ({len(data):,} bytes)", flush=True)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8799
    print(f"trailer receiver on http://127.0.0.1:{port}/ -> {OUT}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Receiver).serve_forever()
