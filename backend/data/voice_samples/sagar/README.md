# Sagar (Bundelkhandi) Voice Samples

Place your Bundelkhandi speaker audio clips (`.wav`, `.mp3`, `.m4a`, `.ogg`, or `.webm`) in this folder so BoliAI can clone the speaker's natural pitch, cadence, and pronunciation for Sagar:

1. Copy 1 to 5 clean audio clips from your Bundelkhandi dataset into `backend/data/voice_samples/sagar/`.
2. Configure either:
   - `ELEVENLABS_API_KEY` in `backend/.env` (uses ElevenLabs Instant Voice Cloning with `eleven_multilingual_v2`), **or**
   - `VOICE_CLONE_SERVER_URL` in `backend/.env` (e.g. a local Coqui XTTS-v2 / F5-TTS HTTP server exposing `POST /tts` with `text`, `language`, and `speaker_wav`).
3. If neither is configured yet, `/api/speak` falls back to Sarvam AI TTS (`bulbul:v4-flash`) so the app continues working without errors.
