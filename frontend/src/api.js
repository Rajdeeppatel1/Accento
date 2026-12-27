// Live API client for Accento.
// Follows PRD.md sections 6 and 7.
// Configure backend origin with VITE_API_URL (defaults to '' so Vite dev proxy works).

const RAW_API_URL = import.meta.env.VITE_API_URL || '';
const API_BASE = RAW_API_URL.replace(/\/+$/, '');

function buildUrl(path) {
  return `${API_BASE}${path}`;
}

async function parseErrorMessage(response) {
  if (response.status === 429) {
    return 'Rate limit reached (10 requests/minute). Please wait a moment and try again.';
  }
  let fallback = `Request failed (${response.status})`;
  try {
    const data = await response.json();
    if (typeof data?.detail === 'string' && data.detail) return data.detail;
    if (typeof data?.message === 'string' && data.message) return data.message;
    if (typeof data?.error === 'string' && data.error) return data.error;
  } catch {
    // non-JSON response; keep fallback
  }
  return fallback;
}

async function apiFetch(path, options = {}) {
  let response;
  try {
    response = await fetch(buildUrl(path), {
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    });
  } catch {
    throw new Error(
      'Unable to reach the Accento server. Check your connection or VITE_API_URL.'
    );
  }

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response.json();
}

/**
 * GET /api/locations
 * Returns states and cities.
 */
export async function getLocations() {
  const data = await apiFetch('/api/locations', { method: 'GET' });
  if (Array.isArray(data)) {
    return {
      states: data.filter((item) => item.type !== 'ut'),
      union_territories: data.filter((item) => item.type === 'ut'),
    };
  }
  return {
    states: data?.states || data?.locations || [],
    union_territories: data?.union_territories || [],
  };
}

/**
 * POST /api/generate
 * Request: { text, styleId }
 * Response: { adapted_text, meaning, expressions }
 */
export async function generateCityStyle({ text, styleId }) {
  return apiFetch('/api/generate', {
    method: 'POST',
    body: JSON.stringify({ text, styleId }),
  });
}

export const DEFAULT_VOICE_OPTIONS = [
  { id: 'bundeli-didi', label: 'Bundelkhandi Didi (Female Storytelling)' },
  { id: 'bundeli-bhaiya', label: 'Bundelkhandi Bhaiya (Male Conversational)' },
  { id: 'bhopali-bhaijaan', label: 'Bhopali Bhaijaan (Deep Sukoon Style)' },
  { id: 'bagheli-yaar', label: 'Bagheli / Rewa Storyteller (Lively Male)' },
  { id: 'lively-female', label: 'Lively Didi (Expressive Female)' },
  { id: 'desi-dada', label: 'Desi Dada (Character Storytelling)' },
  { id: 'youth-male', label: 'Upbeat Youth (Energetic Male)' },
  { id: 'soft-female', label: 'Soft Female (Calm Conversational)' },
  { id: 'warm-male', label: 'Warm Male (Calm Conversational)' },
  { id: 'marathi-female', label: 'Marathi Local (Female)' },
  { id: 'marathi-male', label: 'Marathi Local (Male)' },
];

/**
 * GET /api/voices
 * Returns available recording-inspired voice presets.
 */
export async function getVoices() {
  return apiFetch('/api/voices', { method: 'GET' });
}

/**
 * POST /api/speak
 * Request: { text, language_code, styleId?, voice_gender?, voice_id? }
 * Response: { audio_base64, voice_source? }
 */
export async function speakText({ text, language_code = 'hi-IN', styleId, voiceGender, voiceId }) {
  return apiFetch('/api/speak', {
    method: 'POST',
    body: JSON.stringify({
      text,
      language_code,
      ...(styleId ? { styleId } : {}),
      ...(voiceGender ? { voice_gender: voiceGender } : {}),
      ...(voiceId ? { voice_id: voiceId } : {}),
    }),
  });
}

/**
 * POST /api/transcribe
 * Request: multipart FormData with audio file and language_code
 * Response: { text }
 */
export async function transcribeAudio({ audioFile, language_code }) {
  const formData = new FormData();
  const filename = audioFile?.name || 'recording.webm';
  formData.append('audio', audioFile, filename);
  formData.append('language_code', language_code);

  let response;
  try {
    response = await fetch(buildUrl('/api/transcribe'), {
      method: 'POST',
      body: formData,
    });
  } catch {
    throw new Error(
      'Unable to reach the Accento server for transcription. Check VITE_API_URL.'
    );
  }

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response.json();
}

/**
 * POST /api/translate
 * Request: { text, source, target }
 * Response: { translated_text }
 */
export async function translateText({ text, source, target }) {
  return apiFetch('/api/translate', {
    method: 'POST',
    body: JSON.stringify({ text, source, target }),
  });
}

/**
 * GET /api/phrases
 * Returns Learn mode phrases.
 */
export async function getPhrases() {
  const data = await apiFetch('/api/phrases', { method: 'GET' });
  if (Array.isArray(data)) {
    return { phrases: data };
  }
  return { phrases: data?.phrases || [] };
}

/**
 * POST /api/contributions
 * Saves a pending accent contribution (name, state, city, consent, 5 phrases + audio).
 */
export async function submitAccentContribution(formData) {
  let response;
  try {
    response = await fetch(buildUrl('/api/contributions'), {
      method: 'POST',
      body: formData,
    });
  } catch {
    throw new Error(
      'Unable to reach the Accento server to submit your accent. Check VITE_API_URL.'
    );
  }

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response.json();
}

/**
 * GET /api/contributions/approved
 * Returns ONLY approved local speaker contributions for a city.
 */
export async function getApprovedContributions(city) {
  const query = city ? `?city=${encodeURIComponent(city)}` : '';
  return apiFetch(`/api/contributions/approved${query}`, { method: 'GET' });
}
