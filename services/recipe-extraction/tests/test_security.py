import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException
from fastapi.testclient import TestClient

import main
import security


class PublicAddressTests(unittest.TestCase):
    def test_private_and_internal_addresses_are_refused(self):
        for address in (
            "127.0.0.1", "10.0.0.5", "172.16.3.4", "192.168.1.1", "169.254.169.254",
            "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "224.0.0.1",
        ):
            self.assertFalse(security.is_public_address(address), address)

    def test_public_addresses_are_allowed(self):
        self.assertTrue(security.is_public_address("93.184.216.34"))
        self.assertTrue(security.is_public_address("2606:4700::6810:84e5"))

    def test_host_resolving_to_any_private_address_is_refused(self):
        with self.assertRaises(ValueError):
            security.assert_public_host("x", resolve=lambda _: ["93.184.216.34", "10.0.0.1"])
        with self.assertRaises(ValueError):
            security.assert_public_host("x", resolve=lambda _: [])
        security.assert_public_host("x", resolve=lambda _: ["93.184.216.34"])

    def test_download_refuses_provider_host_pointing_inside(self):
        with patch("main.assert_public_host", side_effect=ValueError("private")), patch(
            "main.requests.get"
        ) as get:
            with self.assertRaises(HTTPException) as caught:
                main.download_video("https://edge-api-v3.smvd.xyz/rproxy/video", Path("/tmp/never.mp4"))
            self.assertEqual(caught.exception.status_code, 400)
            get.assert_not_called()


class RateLimiterTests(unittest.TestCase):
    def test_limits_each_ip_within_the_window(self):
        limiter = security.RateLimiter(2, 60)
        self.assertIsNone(limiter.hit("a", now=0))
        self.assertIsNone(limiter.hit("a", now=1))
        self.assertEqual(limiter.hit("a", now=2), 58)
        self.assertIsNone(limiter.hit("b", now=2))
        self.assertIsNone(limiter.hit("a", now=60))

    def test_extract_endpoint_returns_429_over_the_limit(self):
        client = TestClient(main.app)
        with patch.object(main, "extract_limiter", security.RateLimiter(1, 60)):
            first = client.post("/extract-link", json={"download_url": "http://bad"})
            second = client.post("/extract-link", json={"download_url": "http://bad"})
        self.assertEqual(first.status_code, 400)
        self.assertEqual(second.status_code, 429)
        self.assertIn("Retry-After", second.headers)


class SanitizeTests(unittest.TestCase):
    def test_removes_control_characters_and_bounds_length(self):
        self.assertEqual(security.sanitize_text("Add\x00 salt​\n\tnow\x1b[31m", 100), "Add salt now[31m")
        self.assertEqual(security.sanitize_text("ｆｕｌｌ width", 100), "full width")
        self.assertEqual(len(security.sanitize_text("a" * 10, 4)), 4)


class VideoLengthTests(unittest.TestCase):
    def test_long_videos_and_non_videos_are_refused(self):
        with patch("main.video_duration_seconds", return_value=main.MAX_VIDEO_SECONDS + 1):
            with self.assertRaises(HTTPException) as caught:
                main.check_video_length(Path("x.mp4"))
            self.assertEqual(caught.exception.status_code, 413)
        with patch("main.video_duration_seconds", side_effect=ValueError("bad")):
            with self.assertRaises(HTTPException) as caught:
                main.check_video_length(Path("x.mp4"))
            self.assertEqual(caught.exception.status_code, 415)
        with patch("main.video_duration_seconds", return_value=30.0):
            main.check_video_length(Path("x.mp4"))


class SweepTests(unittest.TestCase):
    def test_removes_only_old_regular_files(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            old, fresh = root / "old.mp4", root / "fresh.mp4"
            old.write_bytes(b"x")
            fresh.write_bytes(b"x")
            (root / "nested").mkdir()
            past = time.time() - 7200
            os.utime(old, (past, past))
            self.assertEqual(security.sweep_shared_dir(root, 3600), 1)
            self.assertFalse(old.exists())
            self.assertTrue(fresh.exists())
            self.assertTrue((root / "nested").exists())

    def test_missing_folder_is_fine(self):
        self.assertEqual(security.sweep_shared_dir(Path("/nonexistent/recipe-hub"), 1), 0)


class ErrorAndHealthTests(unittest.TestCase):
    def test_healthz_and_friendly_unexpected_errors(self):
        client = TestClient(main.app, raise_server_exceptions=False)
        self.assertEqual(client.get("/healthz").json()["status"], "ok")
        with patch("main.cached_search_ingredient", side_effect=ZeroDivisionError("secret detail")):
            response = client.post("/nutrition/search", json={"name": "garlic"})
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json(), {"detail": main.FRIENDLY_SERVER_ERROR})
        self.assertNotIn("secret", response.text)

    def test_docs_are_off_by_default(self):
        client = TestClient(main.app)
        self.assertEqual(client.get("/docs").status_code, 404)
        self.assertEqual(client.get("/openapi.json").status_code, 404)

    def test_no_cors_headers_unless_configured(self):
        client = TestClient(main.app)
        response = client.get("/healthz", headers={"Origin": "https://evil.example"})
        self.assertNotIn("access-control-allow-origin", response.headers)


if __name__ == "__main__":
    unittest.main()
