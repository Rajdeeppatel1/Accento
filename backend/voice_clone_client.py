"""Voice-cloning TTS client for Accento (Sarvam Instant Voice Cloning + optional ElevenLabs/local XTTS fallback).

Reads SARVAM_API_KEY (and optional SARVAM_VOICE_ID_<CITY>, ELEVENLABS_API_KEY, VOICE_CLONE_SERVER_URL)
strictly from backend/.env. Never logs, prints, or returns API keys.
Reference audio clips for a city live in backend/data/voice_samples/<city_id>/.
"""

from collections import OrderedDict
import hashlib
import os
from pathlib import Path
import re
from typing import Any, Iterator

import httpx
from sarvamai import SarvamAI
from sarvamai.core.api_error import ApiError

BASE_DIR = Path(__file__).resolve().parent
VOICE_SAMPLES_DIR = BASE_DIR / "data" / "voice_samples"
ALLOWED_SAMPLE_EXTS = {".wav", ".mp3", ".m4a", ".ogg", ".webm"}
MAX_TTS_CACHE_ITEMS = 128

ELEVENLABS_API_BASE = "https://api.elevenlabs.io/v1"
SARVAM_VOICE_ID_RE = re.compile(r"^svc-[A-Za-z0-9_-]{4,128}$")


class VoiceCloneError(Exception):
    """Raised when voice-cloning creation or synthesis fails."""


def is_valid_sarvam_voice_id(voice_id: str | None) -> bool:
    return bool(voice_id and SARVAM_VOICE_ID_RE.fullmatch(voice_id.strip()))


def _extract_sarvam_error(exc: Exception, fallback: str) -> str:
    if isinstance(exc, ApiError):
        body = exc.body
        if isinstance(body, dict):
            reasons = body.get("failure_reasons")
            if isinstance(reasons, list) and reasons:
                return f"{fallback}: {'; '.join(str(r) for r in reasons[:2])}"
            msg = body.get("message") or body.get("detail") or body.get("error")
            if isinstance(msg, str) and msg.strip():
                return f"{fallback}: {msg.strip()}"
        if exc.status_code == 422:
            return f"{fallback}: Please upload or record a clear 5–15 second voice clip."
        if exc.status_code == 403:
            return f"{fallback}: Voice clone quota or tier limit reached."
        if exc.status_code:
            return f"{fallback} (HTTP {exc.status_code})."
    return f"{fallback} ({type(exc).__name__})."


class VoiceCloneService:
    def __init__(self) -> None:
        self._client: SarvamAI | None = None
        self._cache: OrderedDict[str, str] = OrderedDict()

    def _get_sarvam_client(self) -> SarvamAI:
        api_key = os.getenv("SARVAM_API_KEY", "").strip()
        if not api_key:
            raise VoiceCloneError("SARVAM_API_KEY is not configured in backend/.env.")
        if self._client is None:
            self._client = SarvamAI(api_subscription_key=api_key)
        return self._client

    def _cache_key(
        self,
        text: str,
        key_scope: str,
        language_code: str = "hi-IN",
        voice_gender: str | None = None,
        pace: float = 1.0,
    ) -> str:
        payload = f"sarvam-clone|{key_scope}|{language_code}|{voice_gender or ''}|{round(float(pace), 2)}|{text.strip()}"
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

    def _configured_sarvam_voice_id(
        self, style_id: str, voice_gender: str | None = None
    ) -> str | None:
        base_env = f"SARVAM_VOICE_ID_{style_id.upper().replace('-', '_')}"
        if voice_gender in {"male", "female"}:
            gender_id = os.getenv(f"{base_env}_{voice_gender.upper()}", "").strip()
            if is_valid_sarvam_voice_id(gender_id):
                return gender_id
        explicit_id = os.getenv(base_env, "").strip()
        if is_valid_sarvam_voice_id(explicit_id):
            return explicit_id

        city_dir = self._city_sample_dir(style_id, voice_gender)
        cached_id_file = city_dir / "sarvam_voice_id.txt"
        if cached_id_file.is_file():
            saved = cached_id_file.read_text(encoding="utf-8").strip()
            if is_valid_sarvam_voice_id(saved):
                return saved
        return None

    def _resolve_city_sarvam_voice(
        self,
        style_id: str,
        language_code: str = "hi-IN",
        voice_gender: str | None = None,
    ) -> tuple[str | None, Path | None]:
        """Returns (voice_id, fallback_ref_audio_path) for a city."""
        saved_id = self._configured_sarvam_voice_id(style_id, voice_gender)
        if saved_id:
            return saved_id, None

        samples = self._city_sample_files(style_id, voice_gender)
        if not samples:
            return None, None

        sample_path = samples[0]
        client = self._get_sarvam_client()
        voice_label = f"Accento-{style_id}-{voice_gender}" if voice_gender else f"Accento-{style_id}"
        try:
            with sample_path.open("rb") as f:
                kwargs: dict[str, Any] = {
                    "file": (sample_path.name, f),
                    "name": voice_label[:100],
                    "language": language_code,
                    "style": "conversational",
                    "remove_background_noise": True,
                }
                if voice_gender in {"male", "female"}:
                    kwargs["gender"] = voice_gender
                resp = client.voice_cloning.create_voice(**kwargs)
            new_id = getattr(resp.data, "voice_id", "").strip()
            if is_valid_sarvam_voice_id(new_id):
                city_dir = self._city_sample_dir(style_id, voice_gender)
                city_dir.mkdir(parents=True, exist_ok=True)
                (city_dir / "sarvam_voice_id.txt").write_text(new_id, encoding="utf-8")
                return new_id, None
        except Exception:
            # Fall back to per-request ref_audio if create_voice fails (e.g., tier cap or short clip)
            pass
        return None, sample_path

    def create_cloned_voice(
        self,
        *,
        audio_bytes: bytes,
        filename: str,
        name: str,
        language: str = "hi-IN",
        gender: str | None = None,
        remove_background_noise: bool = True,
    ) -> dict[str, Any]:
        """Creates a saved Sarvam cloned voice (svc-...) from an uploaded audio clip."""
        clean_name = name.strip()[:100]
        if not clean_name:
            raise VoiceCloneError("Voice name is required.")
        if not audio_bytes:
            raise VoiceCloneError("Audio clip is empty.")

        client = self._get_sarvam_client()
        kwargs: dict[str, Any] = {
            "file": (filename or "voice_sample.wav", audio_bytes),
            "name": clean_name,
            "language": language,
            "style": "conversational",
            "remove_background_noise": remove_background_noise,
        }
        if gender in {"male", "female"}:
            kwargs["gender"] = gender

        try:
            resp = client.voice_cloning.create_voice(**kwargs)
        except Exception as exc:
            raise VoiceCloneError(_extract_sarvam_error(exc, "Voice cloning failed")) from exc

        data = resp.data
        voice_id = getattr(data, "voice_id", "").strip()
        if not is_valid_sarvam_voice_id(voice_id):
            raise VoiceCloneError("Voice cloning did not return a valid voice_id.")

        return {
            "voice_id": voice_id,
            "name": clean_name,
            "language": language,
            "status": getattr(data, "status", "saved"),
            "reference_text": getattr(data, "reference_text", None),
            "background_noise_removed": getattr(data, "background_noise_removed", None),
        }

    def speak_with_voice_id(
        self,
        *,
        text: str,
        voice_id: str,
        language_code: str = "hi-IN",
        pace: float = 1.0,
    ) -> dict[str, Any]:
        """Synthesizes speech using a saved Sarvam voice_id (svc-...)."""
        clean_id = voice_id.strip()
        if not is_valid_sarvam_voice_id(clean_id):
            raise VoiceCloneError("Invalid voice_id format (expected svc-...).")

        clean_pace = round(min(2.0, max(0.5, float(pace))), 2)
        cache_key = self._cache_key(text, f"vid:{clean_id}", language_code, pace=clean_pace)
        if cache_key in self._cache:
            self._cache.move_to_end(cache_key)
            return {
                "audio_base64": self._cache[cache_key],
                "voice_source": "cloned",
                "voice_id": clean_id,
            }

        client = self._get_sarvam_client()
        try:
            resp = client.voice_cloning.convert(
                text=text,
                voice_id=clean_id,
                language_code=language_code,
                pace=clean_pace,
                output_audio_codec="mp3",
                speech_sample_rate=22050,
                enable_text_normalization=True,
            )
        except Exception as exc:
            raise VoiceCloneError(_extract_sarvam_error(exc, "Cloned voice synthesis failed")) from exc

        audio_b64 = (getattr(resp, "audio_b64", None) or getattr(resp, "audio", None) or "").strip()
        if not audio_b64:
            raise VoiceCloneError("Voice cloning returned empty audio.")

        self._put_cache(cache_key, audio_b64)
        return {
            "audio_base64": audio_b64,
            "voice_source": "cloned",
            "voice_id": clean_id,
            "request_id": getattr(resp, "request_id", None),
        }

    def stream_with_voice_id(
        self,
        *,
        text: str,
        voice_id: str,
        language_code: str = "hi-IN",
        pace: float = 1.0,
    ) -> Iterator[bytes]:
        """Streams MP3 audio bytes using a saved Sarvam voice_id (svc-...)."""
        clean_id = voice_id.strip()
        if not is_valid_sarvam_voice_id(clean_id):
            raise VoiceCloneError("Invalid voice_id format (expected svc-...).")

        clean_pace = round(min(2.0, max(0.5, float(pace))), 2)
        client = self._get_sarvam_client()
        try:
            stream = client.voice_cloning.convert_stream(
                text=text,
                voice_id=clean_id,
                language_code=language_code,
                pace=clean_pace,
                output_audio_codec="mp3",
                speech_sample_rate=22050,
                enable_text_normalization=True,
            )
            for chunk in stream:
                if chunk:
                    yield chunk
        except Exception as exc:
            raise VoiceCloneError(_extract_sarvam_error(exc, "Cloned voice streaming failed")) from exc

    def _get_or_create_elevenlabs_voice_id(
        self, style_id: str, api_key: str, voice_gender: str | None = None
    ) -> str | None:
        base_env = f"ELEVENLABS_VOICE_ID_{style_id.upper().replace('-', '_')}"
        if voice_gender in {"male", "female"}:
            explicit_gender_id = os.getenv(f"{base_env}_{voice_gender.upper()}", "").strip()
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
            for sample_path in samples[:5]:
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
        if os.getenv("SARVAM_API_KEY", "").strip():
            if self._configured_sarvam_voice_id(style_id, voice_gender):
                return True
            if self._city_sample_files(style_id, voice_gender):
                return True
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
        self,
        text: str,
        style_id: str,
        voice_gender: str | None = None,
        language_code: str = "hi-IN",
        pace: float = 1.0,
    ) -> dict[str, Any]:
        clean_pace = round(min(2.0, max(0.5, float(pace))), 2)
        cache_key = self._cache_key(text, f"city:{style_id}", language_code, voice_gender, pace=clean_pace)
        if cache_key in self._cache:
            self._cache.move_to_end(cache_key)
            return {
                "audio_base64": self._cache[cache_key],
                "voice_source": "cloned",
            }

        # 1. Sarvam Instant Voice Cloning (primary)
        if os.getenv("SARVAM_API_KEY", "").strip():
            saved_id, ref_path = self._resolve_city_sarvam_voice(
                style_id=style_id,
                language_code=language_code,
                voice_gender=voice_gender,
            )
            if saved_id:
                result = self.speak_with_voice_id(
                    text=text,
                    voice_id=saved_id,
                    language_code=language_code,
                    pace=clean_pace,
                )
                self._put_cache(cache_key, result["audio_base64"])
                return result
            if ref_path is not None:
                client = self._get_sarvam_client()
                try:
                    with ref_path.open("rb") as f:
                        resp = client.voice_cloning.convert(
                            text=text,
                            ref_audio=(ref_path.name, f),
                            language_code=language_code,
                            pace=clean_pace,
                            output_audio_codec="mp3",
                            speech_sample_rate=22050,
                            remove_background_noise=True,
                            enable_text_normalization=True,
                        )
                    audio_b64 = (getattr(resp, "audio_b64", None) or getattr(resp, "audio", None) or "").strip()
                    if audio_b64:
                        self._put_cache(cache_key, audio_b64)
                        return {
                            "audio_base64": audio_b64,
                            "voice_source": "cloned",
                            "request_id": getattr(resp, "request_id", None),
                        }
                except Exception as exc:
                    raise VoiceCloneError(_extract_sarvam_error(exc, "Reference-audio voice cloning failed")) from exc

        # 2. Optional local XTTS server
        local_server = os.getenv("VOICE_CLONE_SERVER_URL", "").strip().rstrip("/")
        if local_server:
            samples = self._city_sample_files(style_id, voice_gender)
            if samples:
                import base64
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

        # 3. Optional ElevenLabs fallback
        api_key = os.getenv("ELEVENLABS_API_KEY", "").strip()
        if not api_key:
            raise VoiceCloneError("No voice cloning provider is configured for this city.")

        voice_id = self._get_or_create_elevenlabs_voice_id(style_id, api_key, voice_gender)
        if not voice_id:
            raise VoiceCloneError(
                f"No voice samples found in backend/data/voice_samples/{style_id}/."
            )

        import base64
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

    def stream_city_text(
        self,
        text: str,
        style_id: str,
        voice_gender: str | None = None,
        language_code: str = "hi-IN",
        pace: float = 1.0,
    ) -> Iterator[bytes]:
        """Streams MP3 audio bytes for a city cloned voice."""
        if not os.getenv("SARVAM_API_KEY", "").strip():
            raise VoiceCloneError("SARVAM_API_KEY is required for streaming voice cloning.")

        clean_pace = round(min(2.0, max(0.5, float(pace))), 2)
        saved_id, ref_path = self._resolve_city_sarvam_voice(
            style_id=style_id,
            language_code=language_code,
            voice_gender=voice_gender,
        )
        if saved_id:
            yield from self.stream_with_voice_id(
                text=text,
                voice_id=saved_id,
                language_code=language_code,
                pace=clean_pace,
            )
            return

        if ref_path is not None:
            client = self._get_sarvam_client()
            try:
                with ref_path.open("rb") as f:
                    stream = client.voice_cloning.convert_stream(
                        text=text,
                        ref_audio=(ref_path.name, f),
                        language_code=language_code,
                        pace=clean_pace,
                        output_audio_codec="mp3",
                        speech_sample_rate=22050,
                        remove_background_noise=True,
                        enable_text_normalization=True,
                    )
                    for chunk in stream:
                        if chunk:
                            yield chunk
                return
            except Exception as exc:
                raise VoiceCloneError(_extract_sarvam_error(exc, "Reference-audio voice streaming failed")) from exc

        raise VoiceCloneError(f"No voice sample found for {style_id}.")


voice_clone_service = VoiceCloneService()
