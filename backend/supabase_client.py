"""Supabase REST + private Storage helper for BoliAI accent contributions.

Uses Supabase URL + service_role key from backend/.env when configured,
and falls back cleanly to local disk storage (backend/data/contributions) when Supabase is not configured.
Nothing is returned publicly unless its row has status = 'approved'.
"""

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import threading
from typing import Any
from urllib.parse import quote
import uuid

import httpx

BASE_DIR = Path(__file__).resolve().parent
LOCAL_CONTRIBUTIONS_DIR = BASE_DIR / "data" / "contributions"
TMP_CONTRIBUTIONS_DIR = Path("/tmp/accento_contributions")
_LOCAL_LOCK = threading.Lock()
_UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
_SAFE_CLIP_RE = re.compile(r"^phrase_[1-5]\.(webm|mp3|wav|ogg|m4a)$")

ALLOWED_AUDIO_MIME_TYPES = {
    "audio/webm": "webm",
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/ogg": "ogg",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
}

SIGNED_URL_EXPIRES_SECONDS = 3600  # 1 hour


class SupabaseConfigError(Exception):
    """Raised when Supabase env vars are not configured."""


class SupabaseServiceError(Exception):
    """Safe, user-facing error raised when Supabase API fails."""


class SupabaseService:
    def _config(self) -> tuple[str, str, str]:
        url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
        key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        bucket = os.getenv("SUPABASE_BUCKET", "accent-contributions").strip()
        return url, key, bucket

    def is_configured(self) -> bool:
        url, key, _ = self._config()
        return bool(url and key)

    def _headers(self, key: str, content_type: str = "application/json") -> dict[str, str]:
        headers = {
            "apikey": key,
            "Content-Type": content_type,
        }
        # Legacy JWT service_role keys require Bearer auth; opaque sb_secret_ keys must not be sent as Bearer JWTs.
        if not key.startswith("sb_secret_"):
            headers["Authorization"] = f"Bearer {key}"
        return headers

    def upload_private_audio(
        self, storage_path: str, audio_bytes: bytes, content_type: str
    ) -> str:
        url, key, bucket = self._config()
        if not url or not key:
            raise SupabaseConfigError(
                "Supabase is not configured yet. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to backend/.env."
            )

        encoded_path = quote(storage_path, safe="/")
        upload_url = f"{url}/storage/v1/object/{bucket}/{encoded_path}"
        headers = {
            **self._headers(key, content_type=content_type),
            "x-upsert": "false",
        }
        try:
            with httpx.Client(timeout=30.0) as client:
                resp = client.post(upload_url, content=audio_bytes, headers=headers)
            if not resp.is_success:
                raise SupabaseServiceError(
                    f"Could not store audio clip (HTTP {resp.status_code})."
                )
            return storage_path
        except SupabaseServiceError:
            raise
        except Exception as exc:
            raise SupabaseServiceError(
                f"Storage upload failed: {type(exc).__name__}"
            ) from exc

    def create_signed_url(self, storage_path: str) -> str | None:
        url, key, bucket = self._config()
        if not url or not key or not storage_path:
            return None

        encoded_path = quote(storage_path, safe="/")
        sign_url = f"{url}/storage/v1/object/sign/{bucket}/{encoded_path}"
        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(
                    sign_url,
                    json={"expiresIn": SIGNED_URL_EXPIRES_SECONDS},
                    headers=self._headers(key),
                )
            if not resp.is_success:
                return None
            signed_path = resp.json().get("signedURL")
            if not signed_path:
                return None
            if signed_path.startswith("http"):
                return signed_path
            return f"{url}/storage/v1{signed_path}"
        except Exception:
            return None

    def _local_root(self) -> Path:
        for candidate in (LOCAL_CONTRIBUTIONS_DIR, TMP_CONTRIBUTIONS_DIR):
            try:
                (candidate / "audio").mkdir(parents=True, exist_ok=True)
                return candidate
            except OSError:
                continue
        raise SupabaseServiceError("Could not initialize local contribution storage.")

    def _read_local_submissions(self, root: Path) -> list[dict[str, Any]]:
        meta_file = root / "submissions.json"
        if not meta_file.is_file():
            return []
        try:
            data = json.loads(meta_file.read_text(encoding="utf-8"))
            return data if isinstance(data, list) else []
        except (OSError, json.JSONDecodeError):
            return []

    def _save_local_contribution(
        self,
        name: str,
        state: str,
        city: str,
        consent_given: bool,
        phrase_items: list[dict[str, Any]],
    ) -> dict[str, Any]:
        root = self._local_root()
        contribution_id = str(uuid.uuid4())
        clip_dir = root / "audio" / contribution_id
        clip_dir.mkdir(parents=True, exist_ok=True)

        stored_phrases: list[dict[str, str]] = []
        for idx, item in enumerate(phrase_items, start=1):
            ext = ALLOWED_AUDIO_MIME_TYPES.get(item["content_type"], "webm")
            filename = f"phrase_{idx}.{ext}"
            clip_path = clip_dir / filename
            clip_path.write_bytes(item["audio_bytes"])
            stored_phrases.append(
                {
                    "phrase": item["phrase"],
                    "meaning": item["meaning"],
                    "filename": filename,
                    "storage_path": str(clip_path),
                }
            )

        row = {
            "id": contribution_id,
            "name": name,
            "state": state,
            "city": city,
            "status": "pending",
            "consent_given": consent_given,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "phrases": stored_phrases,
        }

        with _LOCAL_LOCK:
            rows = self._read_local_submissions(root)
            rows.append(row)
            (root / "submissions.json").write_text(
                json.dumps(rows, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )

        return {
            "id": contribution_id,
            "status": "pending",
            "storage": "local",
            "message": "Thank you! Your accent submission is saved locally as pending and will not appear publicly until approved.",
        }

    def _list_local_approved_contributions(
        self, city: str | None = None
    ) -> list[dict[str, Any]]:
        try:
            root = self._local_root()
        except SupabaseServiceError:
            return []

        with _LOCAL_LOCK:
            rows = self._read_local_submissions(root)

        target_city = city.strip().lower() if city else None
        approved: list[dict[str, Any]] = []
        for row in reversed(rows):
            if str(row.get("status", "")).lower() != "approved":
                continue
            row_city = str(row.get("city", "")).strip()
            if target_city and row_city.lower() != target_city:
                continue
            cid = str(row.get("id", "")).strip()
            if not _UUID_RE.fullmatch(cid):
                continue
            phrases_out = []
            for p in row.get("phrases") or []:
                fname = str(p.get("filename", "")).strip()
                audio_url = (
                    f"/api/contributions/audio/{cid}/{fname}"
                    if _SAFE_CLIP_RE.fullmatch(fname)
                    else None
                )
                phrases_out.append(
                    {
                        "phrase": p.get("phrase", ""),
                        "meaning": p.get("meaning", ""),
                        "audio_url": audio_url,
                    }
                )
            approved.append(
                {
                    "id": cid,
                    "name": row.get("name", "Local speaker"),
                    "state": row.get("state", ""),
                    "city": row_city,
                    "phrases": phrases_out,
                    "created_at": row.get("created_at"),
                }
            )
        return approved

    def get_approved_contribution_audio_path(
        self, contribution_id: str, filename: str
    ) -> Path | None:
        if not _UUID_RE.fullmatch(contribution_id or ""):
            return None
        if not _SAFE_CLIP_RE.fullmatch(filename or ""):
            return None
        try:
            root = self._local_root()
        except SupabaseServiceError:
            return None

        with _LOCAL_LOCK:
            rows = self._read_local_submissions(root)

        approved_row = next(
            (
                r
                for r in rows
                if r.get("id") == contribution_id
                and str(r.get("status", "")).lower() == "approved"
            ),
            None,
        )
        if not approved_row:
            return None

        audio_root = (root / "audio" / contribution_id).resolve()
        candidate = (audio_root / filename).resolve()
        if not candidate.is_relative_to(audio_root) or not candidate.is_file():
            return None
        return candidate

    def save_pending_contribution(
        self,
        name: str,
        state: str,
        city: str,
        consent_given: bool,
        phrase_items: list[dict[str, Any]],
    ) -> dict[str, Any]:
        """Upload 5 audio clips to private storage (Supabase or local fallback) with status='pending'."""
        url, key, _ = self._config()
        if not url or not key:
            return self._save_local_contribution(
                name=name,
                state=state,
                city=city,
                consent_given=consent_given,
                phrase_items=phrase_items,
            )

        contribution_id = str(uuid.uuid4())
        stored_phrases: list[dict[str, str]] = []

        for idx, item in enumerate(phrase_items, start=1):
            ext = ALLOWED_AUDIO_MIME_TYPES.get(item["content_type"], "webm")
            storage_path = f"pending/{contribution_id}/phrase_{idx}.{ext}"
            self.upload_private_audio(
                storage_path=storage_path,
                audio_bytes=item["audio_bytes"],
                content_type=item["content_type"],
            )
            stored_phrases.append(
                {
                    "phrase": item["phrase"],
                    "meaning": item["meaning"],
                    "storage_path": storage_path,
                }
            )

        row = {
            "id": contribution_id,
            "name": name,
            "state": state,
            "city": city,
            "status": "pending",
            "consent_given": consent_given,
            "phrases": stored_phrases,
        }

        insert_url = f"{url}/rest/v1/contributions"
        headers = {
            **self._headers(key),
            "Prefer": "return=representation",
        }
        try:
            with httpx.Client(timeout=20.0) as client:
                resp = client.post(insert_url, json=row, headers=headers)
            if not resp.is_success:
                raise SupabaseServiceError(
                    f"Could not save contribution (HTTP {resp.status_code})."
                )
            return {
                "id": contribution_id,
                "status": "pending",
                "message": "Thank you! Your accent submission is saved as pending and will not appear publicly until approved.",
            }
        except SupabaseServiceError:
            raise
        except Exception as exc:
            raise SupabaseServiceError(
                f"Database insert failed: {type(exc).__name__}"
            ) from exc

    def list_approved_contributions(
        self, city: str | None = None
    ) -> list[dict[str, Any]]:
        """Return ONLY rows where status = 'approved' with short-lived signed audio URLs."""
        url, key, _ = self._config()
        if not url or not key:
            return self._list_local_approved_contributions(city=city)

        params = {
            "select": "id,name,state,city,phrases,created_at",
            "status": "eq.approved",
            "order": "created_at.desc",
        }
        if city:
            params["city"] = f"ilike.{city.strip()}"

        query_url = f"{url}/rest/v1/contributions"
        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.get(
                    query_url, params=params, headers=self._headers(key)
                )
            if not resp.is_success:
                return []
            rows = resp.json()
            if not isinstance(rows, list):
                return []
        except Exception:
            return []

        approved: list[dict[str, Any]] = []
        for row in rows:
            phrases_out = []
            for p in row.get("phrases") or []:
                signed_url = self.create_signed_url(p.get("storage_path", ""))
                phrases_out.append(
                    {
                        "phrase": p.get("phrase", ""),
                        "meaning": p.get("meaning", ""),
                        "audio_url": signed_url,
                    }
                )
            approved.append(
                {
                    "id": row.get("id"),
                    "name": row.get("name", "Local speaker"),
                    "state": row.get("state", ""),
                    "city": row.get("city", ""),
                    "phrases": phrases_out,
                    "created_at": row.get("created_at"),
                }
            )
        return approved

    def get_approved_expressions_for_city(self, city_name: str) -> list[dict[str, str]]:
        """Return approved local words for merging into /api/generate prompts."""
        if not city_name:
            return []
        rows = self.list_approved_contributions(city=city_name)
        expressions: list[dict[str, str]] = []
        seen: set[str] = set()
        for row in rows:
            for p in row.get("phrases") or []:
                phrase = (p.get("phrase") or "").strip()
                meaning = (p.get("meaning") or "").strip()
                if phrase and phrase not in seen:
                    seen.add(phrase)
                    expressions.append({"phrase": phrase, "note": meaning})
        return expressions


supabase_service = SupabaseService()
