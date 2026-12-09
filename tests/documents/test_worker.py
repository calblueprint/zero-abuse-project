"""Hosted document worker (api/document_worker.py), offline: no provider or database."""
import base64
import importlib.util
import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("document_worker", ROOT / "api/document_worker.py")
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

SECRET = "s" * 40
UPLOADER = "9d802e5f-4f0a-4d89-ab74-f18f62559816"
METADATA = {"uploaded_by": UPLOADER, "source_url": None, "published_at": None, "admin_only": True}


def encoded(value):
    return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip("=")


class WorkerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), worker.handler)
        cls.url = f"http://127.0.0.1:{cls.server.server_address[1]}/api/document_worker"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        self.enterContext(patch.dict("os.environ", {"DOCUMENT_WORKER_SECRET": SECRET}))
        self.process = self.enterContext(patch(
            "scripts.documents.cli.process",
            return_value={"status": "saved", "message": "Incident created.", "itemId": "item-id"},
        ))

    def post(self, body=b"%PDF-1.7 synthetic", token=SECRET, filename="report%20one.pdf", metadata=None, method="POST"):
        headers = {"X-Document-Filename": filename, "X-Document-Metadata": encoded(metadata or METADATA)}
        if token is not None:
            headers["Authorization"] = f"Bearer {token}"
        request = urllib.request.Request(self.url, data=body if method == "POST" else None, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, json.loads(response.read())
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read())

    def test_authorized_upload_reaches_the_shared_processor(self):
        status, result = self.post()
        self.assertEqual((status, result["status"], result["itemId"]), (200, "saved", "item-id"))
        data, filename, metadata = self.process.call_args.args
        self.assertEqual((data, filename), (b"%PDF-1.7 synthetic", "report one.pdf"))
        self.assertEqual(json.loads(metadata), METADATA)

    def test_missing_wrong_or_unconfigured_secret_is_refused(self):
        for token in (None, "", "wrong", SECRET + "x", SECRET[:-1]):
            with self.subTest(token=token):
                self.assertEqual(self.post(token=token)[0], 401)
        with patch.dict("os.environ", {"DOCUMENT_WORKER_SECRET": "short"}):
            self.assertEqual(self.post(token="short")[0], 401)
        with patch.dict("os.environ", {"DOCUMENT_WORKER_SECRET": ""}):
            self.assertEqual(self.post(token="")[0], 503)
        self.process.assert_not_called()

    def test_invalid_requests_never_reach_processing(self):
        self.assertEqual(self.post(method="GET")[0], 405)
        self.assertEqual(self.post(body=b"")[0], 400)
        # Declared oversize bodies are refused before any of the body is read.
        import http.client
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_address[1], timeout=10)
        connection.putrequest("POST", "/api/document_worker")
        connection.putheader("Authorization", f"Bearer {SECRET}")
        connection.putheader("Content-Length", str(worker.MAX_BODY_BYTES + 1))
        connection.endheaders()
        self.assertEqual(connection.getresponse().status, 413)
        connection.close()
        for filename in ("", "a%00b.pdf", "%FF.pdf", "dir%2F", "x" * 300):
            with self.subTest(filename=filename):
                self.assertEqual(self.post(filename=filename)[0], 400)
        self.assertEqual(self.post(filename="..%2F..%2Fetc%2Fpasswd.pdf")[0], 200)
        self.assertEqual(self.process.call_args.args[1], "passwd.pdf")
        self.process.reset_mock()
        request = urllib.request.Request(self.url, data=b"x", headers={
            "Authorization": f"Bearer {SECRET}", "X-Document-Filename": "a.pdf", "X-Document-Metadata": "!!!"})
        with self.assertRaises(urllib.error.HTTPError) as caught:
            urllib.request.urlopen(request, timeout=10)
        self.assertEqual(caught.exception.code, 400)
        self.process.assert_not_called()

    def test_url_import_reaches_the_url_processor(self):
        def post(body, token=SECRET):
            request = urllib.request.Request(self.url, data=body, method="POST", headers={
                "Authorization": f"Bearer {token}", "X-Import-Kind": "url"})
            try:
                with urllib.request.urlopen(request, timeout=10) as response:
                    return response.status, json.loads(response.read())
            except urllib.error.HTTPError as error:
                return error.code, json.loads(error.read())

        body = json.dumps({"url": "https://example.org/a", "uploaded_by": UPLOADER, "admin_only": False}).encode()
        with patch("scripts.documents.url_cli.ingest_url_import",
                   return_value={"status": "saved", "message": "Incident created.", "itemId": "url-item"}) as ingest:
            self.assertEqual(post(body, token="wrong")[0], 401)
            ingest.assert_not_called()
            self.assertEqual(post(body), (200, {"status": "saved", "message": "Incident created.", "itemId": "url-item"}))
            self.assertEqual(str(ingest.call_args.args[0].url), "https://example.org/a")
            self.assertEqual(post(b"x" * 9000)[0], 413)
            self.assertEqual(post(b"{}")[1]["status"], "failed")
            self.assertEqual(ingest.call_count, 1)
        self.process.assert_not_called()

    def test_processor_crash_returns_generic_failure(self):
        self.process.side_effect = RuntimeError("provider secret leaked in message")
        status, result = self.post()
        self.assertEqual((status, result["status"]), (200, "failed"))
        self.assertNotIn("secret", result["message"])



class SharedProcessTests(unittest.TestCase):
    def test_invalid_metadata_fails_safely(self):
        from scripts.documents.cli import process
        result = process(b"hello", "a.txt", json.dumps({"uploaded_by": "not-a-uuid"}))
        self.assertEqual(result["status"], "failed")


if __name__ == "__main__":
    unittest.main()
