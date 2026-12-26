"""Voice-cloning TTS client for BoliAI (ElevenLabs Instant Voice Cloning + optional local XTTS server).

Reads ELEVENLABS_API_KEY / VOICE_CLONE_SERVER_URL strictly from backend/.env.
Reference audio clips for a city live in backend/data/voice_samples/<city_id>/.
"""

from collections import OrderedDict
import base64
import hashlib
import os
from pathlib import Path
import re
from typing import Any

import httpx

BASE_DIR = Path(__file__).resolve().parent
VOICE_SAMPLES_DIR = BASE_DIR / "data" / "voice_samples"
ALLOWED_SAMPLE_EXTS = {".wav", ".mp3", ".m4a", ".ogg", ".webm"}
MAX_TTS_CACHE_ITEMS = 128

ELEVENLABS_API_BASE = "https://api.elevenlabs.io/v1"


class VoiceCloneError(Exception):
    """Raised when voice-cloning synthesis fails."""


class VoiceCloneService:
    def __init__(self) -> None:
        self._cache: OrderedDict[str, str] = OrderedDict()

    def _cache_key(self, text: str, style_id: str, voice_gender: str | None = None) -> str:
        payload = f"clone|{style_id}|{voice_gender or ''}|{text.strip()}"
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()

    def _put_cache(self, key: str, audio_base64: str) -> None:
        self._cache[key] = audio_base64
        self._cache.move_to_end(key)
        while len(self._cache) > MAX_TTS_CACHE_ITEMS:
            self._cache.popitem(last=False)

    def _city_sample_dir(self, style_id: str, voice_gender: str | None = None) -> Path:
        if not re.fullmatch(r"[a-z0-9-]+", style_id or ""):
            raise VoiceCloneError("Invalid city style identifier.")
        if voice_gender in {"male", "female"}:
            gender_dir = VOICE_SAMPLES_DIR / style_id / voice_gender
            if gender_dir.is_dir():
                return gender_dir
        return VOICE_SAMPLES_DIR / style_id

    def _city_sample_files(self, style_id: str, voice_gender: str | None = None) -> list[Path]:
        city_dir = self._city_sample_dir(style_id, voice_gender)
        if not city_dir.is_dir():
            return []
        return sorted(
            p for p in city_dir.iterdir()
            if p.is_file() and p.suffix.lower() in ALLOWED_SAMPLE_EXTS
        )

    def _get_or_create_elevenlabs_voice_id(
        self, style_id: str, api_key: str, voice_gender: str | None = None
    ) -> str | None:
        base_env = f"ELEVENLABS_VOICE_ID_{style_id.upper().replace('-', '_')}"
        if voice_gender in {"male", "female"}:
            gender_env = f"{base_env}_{voice_gender.upper()}"
            explicit_gender_id = os.getenv(gender_env, "").strip()
            if explicit_gender_id:
                return explicit_gender_id
        explicit_id = os.getenv(base_env, "").strip()
        if explicit_id:
            return explicit_id

        city_dir = self._city_sample_dir(style_id, voice_gender)
        cached_id_file = city_dir / "voice_id.txt"
        if cached_id_file.is_file():
            saved = cached_id_file.read_text(encoding="utf-8").strip()
            if saved:
                return saved

        samples = self._city_sample_files(style_id, voice_gender)
        if not samples:
            return None

        files_payload = []
        opened = []
        try:
            for sample_path in samples[:5]:  # ElevenLabs IVC accepts up to several reference clips
                f = sample_path.open("rb")
                opened.append(f)
                files_payload.append(("files", (sample_path.name, f, "application/octet-stream")))

            voice_label = f"BoliAI-{style_id}-{voice_gender}" if voice_gender else f"BoliAI-{style_id}"
            with httpx.Client(timeout=60.0) as client:
                resp = client.post(
                    f"{ELEVENLABS_API_BASE}/voices/add",
                    headers={"xi-api-key": api_key},
                    data={
                        "name": voice_label,
                        "description": f"Local speaker voice dataset for {style_id}",
                        "remove_background_noise": "true",
                    },
                    files=files_payload,
                )
            if not resp.is_success:
                raise VoiceCloneError(
                    f"ElevenLabs voice cloning failed (HTTP {resp.status_code})."
                )
            voice_id = resp.json().get("voice_id", "").strip()
            if not voice_id:
                raise VoiceCloneError("ElevenLabs did not return a voice_id.")
            city_dir.mkdir(parents=True, exist_ok=True)
            cached_id_file.write_text(voice_id, encoding="utf-8")
            return voice_id
        finally:
            for f in opened:
                f.close()

    def is_available_for_city(self, style_id: str | None, voice_gender: str | None = None) -> bool:
        if not style_id or not re.fullmatch(r"[a-z0-9-]+", style_id):
            return False
        if os.getenv("VOICE_CLONE_SERVER_URL", "").strip() and self._city_sample_files(style_id, voice_gender):
            return True
        api_key = os.getenv("ELEVENLABS_API_KEY", "").strip()
        if not api_key:
            return False
        base_env = f"ELEVENLABS_VOICE_ID_{style_id.upper().replace('-', '_')}"
        if voice_gender in {"male", "female"} and os.getenv(f"{base_env}_{voice_gender.upper()}", "").strip():
            return True
        if os.getenv(base_env, "").strip():
            return True
        cached_id_file = self._city_sample_dir(style_id, voice_gender) / "voice_id.txt"
        return cached_id_file.is_file() or bool(self._city_sample_files(style_id, voice_gender))

    def speak_text(
        self, text: str, style_id: str, voice_gender: str | None = None
    ) -> dict[str, Any]:
        cache_key = self._cache_key(text, style_id, voice_gender)
        if cache_key in self._cache:
            self._cache.move_to_end(cache_key)
            return {
                "audio_base64": self._cache[cache_key],
                "voice_source": "cloned",
            }

        local_server = os.getenv("VOICE_CLONE_SERVER_URL", "").strip().rstrip("/")
        if local_server:
            samples = self._city_sample_files(style_id, voice_gender)
            if samples:
                with samples[0].open("rb") as f:
                    with httpx.Client(timeout=90.0) as client:
                        resp = client.post(
                            f"{local_server}/tts",
                            data={"text": text, "language": "hi"},
                            files={"speaker_wav": (samples[0].name, f, "audio/wav")},
                        )
                if not resp.is_success:
                    raise VoiceCloneError(
                        f"Local voice-clone server failed (HTTP {resp.status_code})."
                    )
                audio_b64 = base64.b64encode(resp.content).decode("ascii")
                self._put_cache(cache_key, audio_b64)
                return {"audio_base64": audio_b64, "voice_source": "cloned"}

        api_key = os.getenv("ELEVENLABS_API_KEY", "").strip()
        if not api_key:
            raise VoiceCloneError("ELEVENLABS_API_KEY is not configured in backend/.env.")

        voice_id = self._get_or_create_elevenlabs_voice_id(style_id, api_key, voice_gender)
        if not voice_id:
            raise VoiceCloneError(
                f"No voice samples found in backend/data/voice_samples/{style_id}/."
            )

        with httpx.Client(timeout=45.0) as client:
            resp = client.post(
                f"{ELEVENLABS_API_BASE}/text-to-speech/{voice_id}",
                headers={
                    "xi-api-key": api_key,
                    "Accept": "audio/mpeg",
                    "Content-Type": "application/json",
                },
                json={
                    "text": text,
                    "model_id": "eleven_multilingual_v2",
                    "voice_settings": {
                        "stability": 0.45,
                        "similarity_boost": 0.85,
                        "style": 0.35,
                        "use_speaker_boost": True,
                    },
                },
            )
        if not resp.is_success:
            raise VoiceCloneError(
                f"ElevenLabs speech synthesis failed (HTTP {resp.status_code})."
            )

        audio_b64 = base64.b64encode(resp.content).decode("ascii")
        self._put_cache(cache_key, audio_b64)
        return {"audio_base64": audio_b64, "voice_source": "cloned"}


voice_clone_service = VoiceCloneService()
