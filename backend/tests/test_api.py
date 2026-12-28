"""API validation, data integrity, and routing tests for Accento backend."""

import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import main  # noqa: E402
from sarvam_client import CITY_VOICE_PROFILES, sarvam_service  # noqa: E402
from voice_clone_client import voice_clone_service  # noqa: E402


class AccentoApiTests(unittest.TestCase):
    def setUp(self) -> None:
        main._request_log.clear()
        main._contribution_log.clear()
        self.client = TestClient(main.app)

    def test_health_and_catalog_endpoints(self) -> None:
        health = self.client.get("/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json().get("status"), "ok")

        locs = self.client.get("/api/locations")
        self.assertEqual(locs.status_code, 200)
        loc_data = locs.json()
        active_cities = {
            c["id"]
            for p in loc_data.get("states", []) + loc_data.get("union_territories", [])
            for c in p.get("cities", [])
            if c.get("status") == "active"
        }
        styles = json.loads((BACKEND_DIR / "data" / "styles.json").read_text(encoding="utf-8"))
        self.assertEqual(active_cities - set(styles.keys()), set())
        self.assertEqual(active_cities - set(CITY_VOICE_PROFILES.keys()), set())

        voices = self.client.get("/api/voices")
        self.assertEqual(voices.status_code, 200)
        self.assertGreater(len(voices.json().get("voices", [])), 0)

        phrases = self.client.get("/api/phrases")
        self.assertEqual(phrases.status_code, 200)
        self.assertGreater(len(phrases.json().get("phrases", [])), 0)

    def test_whitespace_only_inputs_return_422(self) -> None:
        cases = [
            ("/api/generate", {"text": "   ", "styleId": "bhopal"}),
            ("/api/generate", {"text": "hello", "styleId": "   "}),
            ("/api/speak", {"text": "   ", "language_code": "hi-IN"}),
            ("/api/speak/stream", {"text": "\t\n ", "language_code": "hi-IN"}),
            ("/api/translate", {"text": "   ", "source": "en-IN", "target": "hi-IN"}),
            ("/api/live-call/turn", {"message": "   ", "persona_name": "Aarav"}),
            ("/api/live-call/turn", {"message": "hello", "persona_name": "   "}),
        ]
        for path, payload in cases:
            with self.subTest(path=path, payload=payload):
                resp = self.client.post(path, json=payload)
                self.assertEqual(resp.status_code, 422)

    def test_speak_pace_validation_and_forwarding(self) -> None:
        bad_low = self.client.post("/api/speak", json={"text": "Namaste", "pace": 0.2})
        bad_high = self.client.post("/api/speak", json={"text": "Namaste", "pace": 2.5})
        self.assertEqual(bad_low.status_code, 422)
        self.assertEqual(bad_high.status_code, 422)

        kwargs, _ = sarvam_service._build_tts_kwargs(
            text="Namaste",
            language_code="hi-IN",
            style_id="bhopal",
            voice_gender="male",
            voice_id=None,
            pace=1.3,
        )
        self.assertEqual(kwargs["pace"], 1.3)

        k_default = sarvam_service._cache_key("Namaste", "hi-IN", "bhopal", "male", None)
        k_fast = sarvam_service._cache_key("Namaste", "hi-IN", "bhopal", "male", None, pace=1.3)
        self.assertNotEqual(k_default, k_fast)

        with patch.object(
            voice_clone_service,
            "speak_with_voice_id",
            return_value={"audio_base64": "ZmFrZQ==", "voice_source": "cloned", "voice_id": "svc-test1234"},
        ) as mock_clone:
            resp = self.client.post(
                "/api/speak",
                json={
                    "text": "Namaste",
                    "language_code": "hi-IN",
                    "voice_id": "svc-test1234",
                    "pace": 1.3,
                },
            )
            self.assertEqual(resp.status_code, 200)
            mock_clone.assert_called_once()
            self.assertEqual(mock_clone.call_args.kwargs["pace"], 1.3)

    def test_contributions_accepts_extension_fallback_for_octet_stream(self) -> None:
        phrases_meta = json.dumps(
            [{"phrase": f"Phrase {i}", "meaning": f"Meaning {i}"} for i in range(1, 6)]
        )
        files = [
            ("files", (f"clip_{i}.m4a", b"fake-m4a-bytes", "application/octet-stream"))
            for i in range(1, 6)
        ]
        with patch.object(
            main.supabase_service,
            "save_pending_contribution",
            return_value={"id": "test-id", "status": "pending"},
        ) as mock_save:
            resp = self.client.post(
                "/api/contributions",
                data={
                    "name": "Tester",
                    "state": "Madhya Pradesh",
                    "city": "Bhopal",
                    "consent": "true",
                    "phrases_meta": phrases_meta,
                },
                files=files,
            )
            self.assertEqual(resp.status_code, 200)
            saved_items = mock_save.call_args.kwargs["phrase_items"]
            self.assertEqual(len(saved_items), 5)
            self.assertTrue(all(item["content_type"] == "audio/mp4" for item in saved_items))

    def test_contributions_rejects_bad_extension_and_missing_consent(self) -> None:
        phrases_meta = json.dumps(
            [{"phrase": f"Phrase {i}", "meaning": f"Meaning {i}"} for i in range(1, 6)]
        )
        files = [
            ("files", (f"clip_{i}.exe", b"not-audio", "application/octet-stream"))
            for i in range(1, 6)
        ]
        bad_format = self.client.post(
            "/api/contributions",
            data={
                "name": "Tester",
                "state": "Madhya Pradesh",
                "city": "Bhopal",
                "consent": "true",
                "phrases_meta": phrases_meta,
            },
            files=files,
        )
        self.assertEqual(bad_format.status_code, 400)

        no_consent = self.client.post(
            "/api/contributions",
            data={
                "name": "Tester",
                "state": "Madhya Pradesh",
                "city": "Bhopal",
                "consent": "false",
                "phrases_meta": phrases_meta,
            },
            files=[("files", (f"clip_{i}.webm", b"bytes", "audio/webm")) for i in range(1, 6)],
        )
        self.assertEqual(no_consent.status_code, 400)


if __name__ == "__main__":
    unittest.main()
