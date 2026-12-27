"""FastAPI backend for Accento (PRD sections 3–8)."""

from collections import defaultdict, deque
import json
import os
from pathlib import Path
import time
from typing import Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"

load_dotenv(BASE_DIR / ".env")

from sarvam_client import VOICE_PRESETS, SarvamServiceError, sarvam_service  # noqa: E402
from voice_clone_client import VoiceCloneError, voice_clone_service  # noqa: E402
from supabase_client import (  # noqa: E402
    ALLOWED_AUDIO_MIME_TYPES,
    SupabaseConfigError,
    SupabaseServiceError,
    supabase_service,
)

MAX_TEXT_LENGTH = 1000
MAX_AUDIO_BYTES = 5 * 1024 * 1024  # generous ceiling for 20-second voice clips
MAX_CONTRIBUTION_AUDIO_BYTES = 2 * 1024 * 1024  # max 2 MB per 10-second clip
REQUIRED_CONTRIBUTION_PHRASES = 5
RATE_LIMIT_REQUESTS = 60
CONTRIBUTION_RATE_LIMIT = 5
RATE_LIMIT_WINDOW_SECONDS = 60

SUPPORTED_TALK_LANGUAGES = {
    "hi-IN",
    "en-IN",
    "mr-IN",
    "bn-IN",
    "ta-IN",
    "te-IN",
    "kn-IN",
    "ml-IN",
    "gu-IN",
    "pa-IN",
    "od-IN",
}

app = FastAPI(title="Accento API", version="1.0.0")

allowed_origins = [
    origin.strip()
    for origin in os.getenv(
        "ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if origin.strip()
]
for vercel_host_var in ("VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"):
    host = os.getenv(vercel_host_var, "").strip()
    if host:
        origin = host if host.startswith("http") else f"https://{host}"
        if origin not in allowed_origins:
            allowed_origins.append(origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "geolocation=(), camera=(), payment=()"
    return response


# Simple in-memory per-IP rate limiters (PRD section 5)
_request_log: dict[str, deque[float]] = defaultdict(deque)
_contribution_log: dict[str, deque[float]] = defaultdict(deque)
MAX_TRACKED_IPS = 2048


def _prune_rate_log(log: dict[str, deque[float]], now: float) -> None:
    if len(log) <= MAX_TRACKED_IPS:
        return
    stale = [
        ip for ip, win in log.items()
        if not win or (now - win[-1]) > RATE_LIMIT_WINDOW_SECONDS
    ]
    for ip in stale:
        del log[ip]


def _get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").strip()
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return first
    return request.client.host if request.client else "unknown"


def _enforce_rate_limit(
    request: Request,
    log: dict[str, deque[float]],
    limit: int,
    detail: str,
) -> None:
    client_ip = _get_client_ip(request)
    now = time.monotonic()
    _prune_rate_log(log, now)
    window = log[client_ip]
    while window and (now - window[0]) > RATE_LIMIT_WINDOW_SECONDS:
        window.popleft()
    if len(window) >= limit:
        raise HTTPException(status_code=429, detail=detail)
    window.append(now)


def _check_rate_limit(request: Request) -> None:
    _enforce_rate_limit(
        request,
        _request_log,
        RATE_LIMIT_REQUESTS,
        f"Rate limit reached ({RATE_LIMIT_REQUESTS} requests/minute). Please wait a moment and try again.",
    )


def _check_contribution_rate_limit(request: Request) -> None:
    _enforce_rate_limit(
        request,
        _contribution_log,
        CONTRIBUTION_RATE_LIMIT,
        "Too many submissions. Please wait a minute before trying again.",
    )


def _load_json(filename: str) -> dict:
    path = DATA_DIR / filename
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


class GenerateRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=MAX_TEXT_LENGTH)
    styleId: str = Field(..., min_length=1)


class SpeakRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=MAX_TEXT_LENGTH)
    language_code: str = Field(default="hi-IN")
    styleId: Optional[str] = None
    voice_gender: Optional[str] = Field(default=None)
    voice_id: Optional[str] = Field(default=None)


class TranslateRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=MAX_TEXT_LENGTH)
    source: str
    target: str


@app.get("/health")
def health():
    return {
        "status": "ok",
        "sarvam_configured": bool(os.getenv("SARVAM_API_KEY", "").strip()),
    }


@app.get("/api/locations")
def get_locations():
    return _load_json("locations.json")


@app.get("/api/phrases")
def get_phrases():
    return _load_json("phrases.json")


@app.get("/api/voices")
def get_voices():
    return {
        "voices": [
            {"id": vid, "label": cfg["label"]}
            for vid, cfg in VOICE_PRESETS.items()
        ]
    }


@app.post("/api/generate")
def generate_city_style(payload: GenerateRequest, request: Request):
    _check_rate_limit(request)
    styles = _load_json("styles.json")
    style_config = styles.get(payload.styleId)
    if not style_config:
        raise HTTPException(
            status_code=404,
            detail="This city style is coming soon or not found.",
        )
    merged_config = dict(style_config)
    base_expressions = list(style_config.get("expressions", []))
    approved_expressions = supabase_service.get_approved_expressions_for_city(
        style_config.get("city", "")
    )
    if approved_expressions:
        seen = {e.get("phrase", "").strip() for e in base_expressions}
        for expr in approved_expressions:
            if expr["phrase"] not in seen:
                base_expressions.append(expr)
                seen.add(expr["phrase"])
    merged_config["expressions"] = base_expressions

    try:
        return sarvam_service.generate_city_style(
            text=payload.text.strip(),
            style_id=payload.styleId,
            style_config=merged_config,
        )
    except SarvamServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/speak")
def speak_text(payload: SpeakRequest, request: Request):
    _check_rate_limit(request)
    if payload.language_code not in SUPPORTED_TALK_LANGUAGES:
        raise HTTPException(
            status_code=400,
            detail="Unsupported language code for speech synthesis.",
        )
    voice_gender = payload.voice_gender.strip().lower() if payload.voice_gender else None
    if voice_gender is not None and voice_gender not in {"male", "female"}:
        raise HTTPException(
            status_code=400,
            detail="voice_gender must be 'male' or 'female'.",
        )
    voice_id = payload.voice_id.strip() if payload.voice_id else None
    if voice_id is not None and voice_id not in VOICE_PRESETS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported voice_id preset.",
        )
    clean_text = payload.text.strip()
    clone_style = "bhopal" if voice_id == "kmkda-bhopal" else payload.styleId
    if (not voice_id or voice_id == "kmkda-bhopal") and voice_clone_service.is_available_for_city(clone_style, voice_gender=voice_gender):
        try:
            return voice_clone_service.speak_text(
                text=clean_text,
                style_id=clone_style,
                voice_gender=voice_gender,
            )
        except VoiceCloneError:
            pass  # Fall back to Sarvam TTS if cloning fails or quota is exhausted

    try:
        result = sarvam_service.speak_text(
            text=clean_text,
            language_code=payload.language_code,
            style_id=payload.styleId,
            voice_gender=voice_gender,
            voice_id=voice_id,
        )
        result.setdefault("voice_source", "ai")
        return result
    except SarvamServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/transcribe")
async def transcribe_audio(
    request: Request,
    audio: UploadFile = File(...),
    language_code: str = Form("hi-IN"),
):
    _check_rate_limit(request)
    if language_code not in SUPPORTED_TALK_LANGUAGES:
        raise HTTPException(
            status_code=400,
            detail="Unsupported language code for speech transcription.",
        )
    audio_bytes = await audio.read()
    await audio.close()

    if not audio_bytes:
        raise HTTPException(
            status_code=400,
            detail="No audio received. Please record again.",
        )
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise HTTPException(
            status_code=400,
            detail="Audio clip is too large. Keep recordings under 20 seconds.",
        )

    try:
        return sarvam_service.transcribe_audio(
            audio_bytes=audio_bytes,
            filename=audio.filename or "recording.webm",
            language_code=language_code,
        )
    except SarvamServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/translate")
def translate_text(payload: TranslateRequest, request: Request):
    _check_rate_limit(request)
    if (
        payload.source not in SUPPORTED_TALK_LANGUAGES
        or payload.target not in SUPPORTED_TALK_LANGUAGES
    ):
        raise HTTPException(
            status_code=400,
            detail="Unsupported language code for translation.",
        )
    if payload.source == payload.target:
        return {"translated_text": payload.text.strip()}
    try:
        return sarvam_service.translate_text(
            text=payload.text.strip(),
            source=payload.source,
            target=payload.target,
        )
    except SarvamServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/contributions")
async def create_contribution(
    request: Request,
    name: str = Form(...),
    state: str = Form(...),
    city: str = Form(...),
    consent: str = Form(...),
    phrases_meta: str = Form(...),
    files: list[UploadFile] = File(...),
):
    _check_contribution_rate_limit(request)

    clean_name = name.strip()
    clean_state = state.strip()
    clean_city = city.strip()
    if not clean_name or len(clean_name) > 80:
        raise HTTPException(status_code=400, detail="Please enter a valid name (max 80 chars).")
    if not clean_state or not clean_city:
        raise HTTPException(status_code=400, detail="Please select both state and city.")
    if consent.lower() not in {"true", "1", "yes", "on"}:
        raise HTTPException(
            status_code=400,
            detail="Consent is required before submitting your accent recordings.",
        )

    try:
        meta_list = json.loads(phrases_meta)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail="Invalid phrase metadata format.") from exc

    if not isinstance(meta_list, list) or len(meta_list) != REQUIRED_CONTRIBUTION_PHRASES:
        raise HTTPException(
            status_code=400,
            detail=f"Please provide exactly {REQUIRED_CONTRIBUTION_PHRASES} phrases with meanings.",
        )
    if len(files) != REQUIRED_CONTRIBUTION_PHRASES:
        raise HTTPException(
            status_code=400,
            detail=f"Please include an audio recording for all {REQUIRED_CONTRIBUTION_PHRASES} phrases.",
        )

    phrase_items: list[dict] = []
    for idx, (meta, upload) in enumerate(zip(meta_list, files), start=1):
        phrase_text = str(meta.get("phrase", "")).strip()
        meaning_text = str(meta.get("meaning", "")).strip()
        if not phrase_text or len(phrase_text) > MAX_TEXT_LENGTH:
            raise HTTPException(
                status_code=400,
                detail=f"Phrase {idx} must be between 1 and {MAX_TEXT_LENGTH} characters.",
            )
        if not meaning_text or len(meaning_text) > MAX_TEXT_LENGTH:
            raise HTTPException(
                status_code=400,
                detail=f"Meaning {idx} must be between 1 and {MAX_TEXT_LENGTH} characters.",
            )

        content_type = (upload.content_type or "").split(";")[0].strip().lower()
        if content_type not in ALLOWED_AUDIO_MIME_TYPES:
            await upload.close()
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported audio format for phrase {idx}. Allowed: webm, mp3, wav, ogg, m4a.",
            )

        audio_bytes = await upload.read()
        await upload.close()
        if not audio_bytes:
            raise HTTPException(
                status_code=400,
                detail=f"Audio clip for phrase {idx} is empty.",
            )
        if len(audio_bytes) > MAX_CONTRIBUTION_AUDIO_BYTES:
            raise HTTPException(
                status_code=400,
                detail=f"Audio clip for phrase {idx} exceeds 2 MB (max 10 seconds).",
            )

        phrase_items.append(
            {
                "phrase": phrase_text,
                "meaning": meaning_text,
                "content_type": content_type,
                "audio_bytes": audio_bytes,
            }
        )

    try:
        return supabase_service.save_pending_contribution(
            name=clean_name,
            state=clean_state,
            city=clean_city,
            consent_given=True,
            phrase_items=phrase_items,
        )
    except SupabaseConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except SupabaseServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/contributions/approved")
def get_approved_contributions(city: Optional[str] = None):
    return {
        "configured": True,
        "storage": "supabase" if supabase_service.is_configured() else "local",
        "contributions": supabase_service.list_approved_contributions(city=city),
    }


@app.get("/api/contributions/audio/{contribution_id}/{filename}")
def get_approved_contribution_audio(contribution_id: str, filename: str):
    clip_path = supabase_service.get_approved_contribution_audio_path(
        contribution_id=contribution_id,
        filename=filename,
    )
    if not clip_path:
        raise HTTPException(
            status_code=404,
            detail="Approved audio clip not found.",
        )
    return FileResponse(clip_path)
