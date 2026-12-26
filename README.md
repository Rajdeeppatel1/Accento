# Accento

**Speak your language. Be understood anywhere in India.**

Accento is a voice-first Indian regional dialect & language companion built to bridge communication across India's 11+ major languages and 95+ city-level dialects (bolis).

---

## Problems We Are Solving

1. **Standard Translators Miss Regional Dialects:** Most translation tools only support textbook Hindi or Marathi. When traveling or speaking across **Madhya Pradesh** (Bundelkhandi, Bagheli, Malwi, Nimadi, Bhadawari), **Uttar Pradesh** (Awadhi, Braj Bhasha, Bhojpuri, Bundeli, Kannauji, Khari Boli), **Bihar** (Bhojpuri, Maithili, Magahi, Angika, Bajjika, Surjapuri), **Haryana** (Bangru, Bagri, Ahirwati, Mewati, Puadhi), **Punjab**, and **Maharashtra** (Puneri, Varhadi, Nagpuri, Marathwadi, Ahirani, Malvani, Agri, Kolhapuri), locals speak in rich regional dialects. Accento adapts phrases into authentic city-level expressions and regional cadence.
2. **Two-Way Face-to-Face Voice Barriers:** In real conversations (markets, autos, clinics, travel), typing is slow. Accento's **Talk** mode gives two speakers a split-screen voice translator (with the top half rotated 180° on phones for across-the-table conversations).
3. **Preserving Real Local Voices Safely:** Accento's **Add Accent** workflow lets native speakers contribute 5 local phrases with voice clips, stored privately as `pending` until reviewed and approved—never exposing unverified or unauthorized audio publicly.
4. **Making Dialect Learning Fun:** Standard flashcards are boring. Accento's **Boli Quiz** gamifies regional idioms with XP, streaks, hearts, audio playback, and humorous real-world scenarios.

---

## Key Features

- **Talk (2-Speaker Voice Translator):**
  - Supports **11 languages** (`hi-IN`, `en-IN`, `mr-IN`, `bn-IN`, `ta-IN`, `te-IN`, `kn-IN`, `ml-IN`, `gu-IN`, `pa-IN`, `od-IN`) **plus all 95+ active city accents** directly inside the dropdowns.
  - Split-screen UI: Navy top half (rotated 180° on mobile phones) and light bottom half with pulsing 3D coral mic orbs.
- **City Styles & Interactive 3D Voice Globe:**
  - Drag or tap the 300px **Voice Globe** or search across **95+ active cities** in India.
  - Converts sentences into local dialect phrasing with English meaning and expression breakdowns.
  - **Male / Female** voice toggle and optional **Voice Cloning** support (ElevenLabs Instant Voice Cloning or local XTTS-v2/F5-TTS server) from `backend/data/voice_samples/<city>/`, plus **Hear a local** for approved human recordings.
- **Learn (Boli Quiz & Phrasebook):**
  - **Boli Quiz:** Gamified dialect quiz with XP, streak multipliers, 3 hearts, audio playback, and rank titles.
  - **Phrasebook:** Slow-speed phrase playback for Hindi, Marathi, and Bhojpuri (Beta).
- **Add Accent (Community Contributions):**
  - Native speakers submit 5 phrases + meanings + 10s audio clips with explicit consent.
  - Stored privately in Supabase Storage (`pending/<uuid>/`) and `public.contributions` (`status = 'pending'`) until approved.
- **Mobile-First, PWA & SEO Ready:**
  - Responsive 1-column mobile / 2-column desktop layout, `manifest.webmanifest`, `robots.txt`, `sitemap.xml`, and JSON-LD structured data.

---

## Tech Stack

- **Frontend:** React 19, Vite 6, Tailwind CSS v4, Lucide React
- **Backend:** FastAPI, Uvicorn, Pydantic, Python 3.11+
- **AI Speech & Dialect Adaptation:**
  - **Sarvam AI SDK** (`saaras:v4` Speech-to-Text, `mayura:v1` Translation, `sarvam-105b-conversations` City Style Adaptation, `bulbul:v4-flash` Text-to-Speech)
  - **Optional LLM Offloading:** Google Gemini (`GEMINI_API_KEY`, `gemini-2.5-flash`) and xAI Grok (`GROK_API_KEY`, `grok-2-latest`) for `/api/generate` with automatic fallback to Sarvam AI
  - **Optional Voice Cloning:** ElevenLabs Instant Voice Cloning (`eleven_multilingual_v2`) or local XTTS-v2/F5-TTS HTTP server from `backend/data/voice_samples/<city>/`
- **Database & Private Audio Storage:** Supabase (PostgreSQL + Private Storage Bucket + RLS)

---

## Project Structure

```text
Accento/
├── frontend/                  # React + Vite + Tailwind CSS v4 app
│   ├── public/                # manifest.webmanifest, icon.svg, robots.txt, sitemap.xml
│   └── src/
│       ├── api.js             # API client (uses VITE_API_URL)
│       └── components/        # Header, TabBar, TalkTab, CityStylesTab, LearnTab, AddAccentTab
├── backend/                   # FastAPI server
│   ├── main.py                # API routes, rate limiting, security headers
│   ├── sarvam_client.py       # Sarvam AI STT, Translate, LLM Style, TTS
│   ├── voice_clone_client.py  # Optional ElevenLabs / local XTTS voice cloning
│   ├── supabase_client.py     # Private storage & pending/approved contributions
│   ├── supabase_schema.sql    # Database & bucket setup SQL
│   ├── prompts.py             # City-style prompt builder
│   └── data/                  # locations.json, styles.json, phrases.json, voice_samples/
├── vercel.json                # Vercel SPA build & rewrite config
└── README.md
```

---

## How to Run Locally

### 1. Backend Setup
```bash
cd backend
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env` and add your keys:
- `SARVAM_API_KEY` (required for STT, translation, TTS, and fallback style conversion)
- `GEMINI_API_KEY` or `GROK_API_KEY` (optional, offloads `/api/generate` city style conversion to reduce load on Sarvam)
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET` (optional, required for Add Accent uploads)
- `ELEVENLABS_API_KEY` or `VOICE_CLONE_SERVER_URL` (optional, for cloned local voices)
- `ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173`

Run the backend:
```bash
uvicorn main:app --host 127.0.0.1 --port 8000
```

### 2. Frontend Setup
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```
Open `http://localhost:5173/`.

---

## Deploying to Vercel

1. **Deploy the Backend** (Render, Railway, Fly.io, or a VPS running `uvicorn main:app --host 0.0.0.0 --port $PORT`):
   - Set `SARVAM_API_KEY` and (optionally) Supabase / ElevenLabs keys in the host's environment variables.
   - Set `ALLOWED_ORIGINS` to your Vercel URL (e.g. `https://accento.vercel.app`).
2. **Deploy the Frontend on Vercel**:
   - Import this GitHub repository in Vercel (uses `vercel.json` at the repo root automatically).
   - Add the Environment Variable in Vercel Project Settings:
     - `VITE_API_URL=https://your-backend-url.com` (no trailing slash)
   - Deploy!

---

## Security & Privacy

- All API keys (`SARVAM_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ELEVENLABS_API_KEY`) live strictly on the backend and are never exposed to the browser.
- Per-IP rate limiting (`10 req/min` general, `3 req/min` for contributions) with bounded IP tracking.
- Strict `styleId` validation (`^[a-z0-9-]+$`) prevents path traversal.
- Security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`) enabled on all backend responses.
- User recordings in **Talk** are never stored after processing; **Add Accent** submissions are private and `pending` until manually approved in Supabase.

---

Developed by **Rajdeep Patel**
