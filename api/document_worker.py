"""Vercel Python Function for document imports.

Vercel's Node.js runtime has no Python, so on Vercel the Next.js upload route
(which keeps the admin, same-origin, and validation checks) forwards the file
here instead of starting a local subprocess. This endpoint only accepts calls
carrying DOCUMENT_WORKER_SECRET, which only the server holds.

Request: POST with Authorization: Bearer <DOCUMENT_WORKER_SECRET>, and either
  - a document: raw file bytes as the body, with
      X-Document-Filename: <percent-encoded filename>
      X-Document-Metadata: <base64url JSON matching scripts.documents.cli.DocumentMetadata>
  - Via URL: X-Import-Kind: url, with the JSON request scripts.documents.url_cli reads.
Response: the same JSON result the CLIs print.
"""
import base64
import hmac
import json
import os
import sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import unquote

# The function's bundle keeps the repository layout; make `scripts` importable.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

MAX_BODY_BYTES = 4 * 1024 * 1024
MIN_SECRET_LENGTH = 32
FAILED = "Document processing failed. Check server configuration or try uploading again."


def authorized(header: str | None) -> bool:
    secret = os.getenv("DOCUMENT_WORKER_SECRET", "")
    if len(secret) < MIN_SECRET_LENGTH or not header or not header.startswith("Bearer "):
        return False
    return hmac.compare_digest(header[7:].encode(), secret.encode())


def decode_request(headers, body: bytes) -> tuple[bytes, str, str]:
    filename = unquote(headers.get("X-Document-Filename") or "", errors="strict")
    filename = filename.replace("\\", "/").split("/")[-1]
    if not filename or len(filename) > 255 or any(ord(c) < 32 or ord(c) == 127 for c in filename):
        raise ValueError("Invalid filename.")
    encoded = headers.get("X-Document-Metadata") or ""
    if len(encoded) > 4096:
        raise ValueError("Invalid metadata.")
    metadata = base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)).decode("utf-8")
    json.loads(metadata)
    return body, filename, metadata


class handler(BaseHTTPRequestHandler):
    def _send(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self._send(405, {"message": "Method not allowed."})

    def do_POST(self):
        if not authorized(self.headers.get("Authorization")):
            self._send(401 if os.getenv("DOCUMENT_WORKER_SECRET") else 503, {"message": "Unauthorized."})
            return
        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            length = -1
        if length <= 0 or length > MAX_BODY_BYTES:
            self._send(413 if length > MAX_BODY_BYTES else 400,
                       {"status": "failed", "message": "Choose a nonempty file up to 4 MiB."})
            return
        if self.headers.get("X-Import-Kind") == "url":
            from scripts.documents import url_cli

            if length > url_cli.MAX_REQUEST_BYTES:
                self._send(413, {"status": "failed", "message": "Import request is too large."})
                return
            # process() turns every failure into a generic JSON result.
            self._send(200, url_cli.process(self.rfile.read(length)))
            return
        try:
            data, filename, metadata = decode_request(self.headers, self.rfile.read(length))
        except (ValueError, UnicodeError):
            self._send(400, {"status": "failed", "message": "Invalid document request."})
            return
        try:
            from scripts.documents.cli import process

            result = process(data, filename, metadata)
        except Exception:
            # Never log document bytes, extracted text, or provider errors.
            result = {"status": "failed", "message": FAILED}
        self._send(200, result)

    def log_message(self, *args):
        # The default access log includes paths and client details only, but
        # keep the function quiet to match the subprocess's no-logging policy.
        pass
