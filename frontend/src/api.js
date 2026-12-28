// Live API client for Accento.
// Follows PRD.md sections 6 and 7.
// Configure backend origin with VITE_API_URL (defaults to '' so Vite dev proxy works).

const RAW_API_URL = import.meta.env.VITE_API_URL || '';
const API_BASE = RAW_API_URL.replace(/\/+$/, '');

function buildUrl(path) {
  return `${API_BASE}${path}`;
}

async function parseErrorMessage(response) {
  let fallback =
    response.status === 429
      ? 'Too many requests right now. Please wait a moment and try again.'
      : `Request failed (${response.status})`;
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
  { id: 'kmkda-bhopal', label: 'Kmkda Bhopali (13s Fast Street Tone)' },
  { id: 'indori-bhaiya', label: 'Indori / Malwi Bhaiya (Cheerful Male)' },
  { id: 'bagheli-yaar', label: 'Bagheli / Rewa Storyteller (Lively Male)' },
  { id: 'lucknowi-nawabi', label: 'Lucknowi Tehzeeb (Polite Nawabi)' },
  { id: 'kanpuriya-guru', label: 'Kanpuriya Guru (Sharp Street Male)' },
  { id: 'banarasi-guru', label: 'Banarasi Guru (Warm Ghat Style)' },
  { id: 'bhojpuri-local', label: 'Bhojpuri / Patna Local (Expressive)' },
  { id: 'maithili-sweet', label: 'Maithili / Mithila Sweet (Female)' },
  { id: 'haryanvi-tau', label: 'Haryanvi Desi (Bold Earthy Male)' },
  { id: 'punjabi-paaji', label: 'Punjabi Paaji (Energetic North)' },
  { id: 'mumbaiya-bhidu', label: 'Mumbaiya Bhidu (Crisp Street Style)' },
  { id: 'braj-local', label: 'Braj / Chambal Local (Friendly Male)' },
  { id: 'lively-female', label: 'Lively Didi (Expressive Female)' },
  { id: 'desi-dada', label: 'Desi Dada (Character Storytelling)' },
  { id: 'youth-male', label: 'Upbeat Youth (Energetic Male)' },
  { id: 'soft-female', label: 'Soft Female (Calm Conversational)' },
  { id: 'warm-male', label: 'Warm Male (Calm Conversational)' },
  { id: 'marathi-female', label: 'Marathi Local (Female)' },
  { id: 'marathi-male', label: 'Marathi Local (Male)' },
];

const CITY_DEFAULT_VOICES = {
  bhopal: 'bhopali-bhaijaan',
  indore: 'indori-bhaiya',
  ujjain: 'indori-bhaiya',
  dewas: 'indori-bhaiya',
  ratlam: 'indori-bhaiya',
  khargone: 'indori-bhaiya',
  khandwa: 'indori-bhaiya',
  barwani: 'soft-female',
  sagar: 'bundeli-didi',
  chhatarpur: 'bundeli-didi',
  damoh: 'bundeli-didi',
  jhansi: 'bundeli-didi',
  tikamgarh: 'bundeli-bhaiya',
  lalitpur: 'bundeli-bhaiya',
  jalaun: 'bundeli-bhaiya',
  rewa: 'bagheli-yaar',
  satna: 'bagheli-yaar',
  sidhi: 'bagheli-yaar',
  sonbhadra: 'bagheli-yaar',
  gwalior: 'braj-local',
  bhind: 'braj-local',
  mathura: 'braj-local',
  agra: 'braj-local',
  aligarh: 'braj-local',
  palwal: 'braj-local',
  faridabad: 'braj-local',
  lucknow: 'lucknowi-nawabi',
  ayodhya: 'lucknowi-nawabi',
  sultanpur: 'lucknowi-nawabi',
  raebareli: 'lucknowi-nawabi',
  sitapur: 'lucknowi-nawabi',
  kanpur: 'kanpuriya-guru',
  kannauj: 'kanpuriya-guru',
  farrukhabad: 'kanpuriya-guru',
  etawah: 'kanpuriya-guru',
  varanasi: 'banarasi-guru',
  gorakhpur: 'bhojpuri-local',
  ballia: 'bhojpuri-local',
  azamgarh: 'bhojpuri-local',
  patna: 'bhojpuri-local',
  bhojpur: 'bhojpuri-local',
  buxar: 'bhojpuri-local',
  rohtas: 'bhojpuri-local',
  saran: 'bhojpuri-local',
  siwan: 'bhojpuri-local',
  champaran: 'bhojpuri-local',
  gaya: 'bhojpuri-local',
  nalanda: 'bhojpuri-local',
  nawada: 'bhojpuri-local',
  darbhanga: 'maithili-sweet',
  madhubani: 'maithili-sweet',
  samastipur: 'maithili-sweet',
  supaul: 'maithili-sweet',
  bhagalpur: 'maithili-sweet',
  banka: 'maithili-sweet',
  munger: 'maithili-sweet',
  muzaffarpur: 'maithili-sweet',
  vaishali: 'maithili-sweet',
  sitamarhi: 'maithili-sweet',
  kishanganj: 'maithili-sweet',
  purnia: 'maithili-sweet',
  rohtak: 'haryanvi-tau',
  jind: 'haryanvi-tau',
  sonipat: 'haryanvi-tau',
  hisar: 'haryanvi-tau',
  sirsa: 'haryanvi-tau',
  fatehabad: 'haryanvi-tau',
  rewari: 'haryanvi-tau',
  mahendragarh: 'haryanvi-tau',
  nuh: 'haryanvi-tau',
  meerut: 'haryanvi-tau',
  muzaffarnagar: 'haryanvi-tau',
  saharanpur: 'haryanvi-tau',
  amritsar: 'punjabi-paaji',
  ambala: 'punjabi-paaji',
  panchkula: 'punjabi-paaji',
  kurukshetra: 'punjabi-paaji',
  mumbai: 'mumbaiya-bhidu',
  delhi: 'youth-male',
  pune: 'marathi-female',
  'chhatrapati-sambhajinagar': 'marathi-female',
  beed: 'marathi-female',
  latur: 'marathi-female',
  nanded: 'marathi-female',
  sindhudurg: 'marathi-female',
  nagpur: 'marathi-male',
  amravati: 'marathi-male',
  akola: 'marathi-male',
  yavatmal: 'marathi-male',
  dhule: 'marathi-male',
  jalgaon: 'marathi-male',
  nandurbar: 'marathi-male',
  raigad: 'marathi-male',
  thane: 'marathi-male',
  kolhapur: 'marathi-male',
  panaji: 'marathi-female',
  raipur: 'bagheli-yaar',
  ranchi: 'bhojpuri-local',
  gurugram: 'haryanvi-tau',
  chandigarh: 'punjabi-paaji',
  ludhiana: 'punjabi-paaji',
  jaipur: 'braj-local',
  jodhpur: 'braj-local',
  shimla: 'soft-female',
  dehradun: 'warm-male',
  jammu: 'punjabi-paaji',
  srinagar: 'soft-female',
  leh: 'soft-female',
  gangtok: 'soft-female',
  itanagar: 'soft-female',
  'sri-vijaya-puram': 'soft-female',
};

const CITY_LANGUAGES = {
  visakhapatnam: 'te-IN',
  vijayawada: 'te-IN',
  hyderabad: 'te-IN',
  chennai: 'ta-IN',
  madurai: 'ta-IN',
  puducherry: 'ta-IN',
  bengaluru: 'kn-IN',
  mysuru: 'kn-IN',
  thiruvananthapuram: 'ml-IN',
  kochi: 'ml-IN',
  kavaratti: 'ml-IN',
  kolkata: 'bn-IN',
  agartala: 'bn-IN',
  ahmedabad: 'gu-IN',
  surat: 'gu-IN',
  daman: 'gu-IN',
  bhubaneswar: 'od-IN',
  guwahati: 'en-IN',
  imphal: 'en-IN',
  shillong: 'en-IN',
  aizawl: 'en-IN',
  kohima: 'en-IN',
  panaji: 'mr-IN',
};

export function getDefaultVoiceForCity(cityId) {
  return CITY_DEFAULT_VOICES[cityId] || '';
}

export function getLanguageForCity(cityId) {
  if (CITY_LANGUAGES[cityId]) {
    return CITY_LANGUAGES[cityId];
  }
  return getDefaultVoiceForCity(cityId).startsWith('marathi-') ? 'mr-IN' : 'hi-IN';
}

/**
 * GET /api/voices
 * Returns available recording-inspired voice presets.
 */
export async function getVoices() {
  return apiFetch('/api/voices', { method: 'GET' });
}

/**
 * POST /api/speak
 * Request: { text, language_code, styleId?, voice_gender?, voice_id?, pace? }
 * Response: { audio_base64, voice_source?, voice_id?, request_id? }
 */
export async function speakText({ text, language_code = 'hi-IN', styleId, voiceGender, voiceId, pace }) {
  return apiFetch('/api/speak', {
    method: 'POST',
    body: JSON.stringify({
      text,
      language_code,
      ...(styleId ? { styleId } : {}),
      ...(voiceGender ? { voice_gender: voiceGender } : {}),
      ...(voiceId ? { voice_id: voiceId } : {}),
      ...(typeof pace === 'number' ? { pace } : {}),
    }),
  });
}

/**
 * POST /api/speak/stream
 * Streams MP3 audio from Sarvam (bulbul:v4-flash 24kHz or Instant Voice Cloning).
 * Returns { audioUrl, voice_source }.
 */
export async function speakTextStream({
  text,
  language_code = 'hi-IN',
  styleId,
  voiceGender,
  voiceId,
  pace,
}) {
  let response;
  try {
    response = await fetch(buildUrl('/api/speak/stream'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text,
        language_code,
        ...(styleId ? { styleId } : {}),
        ...(voiceGender ? { voice_gender: voiceGender } : {}),
        ...(voiceId ? { voice_id: voiceId } : {}),
        ...(typeof pace === 'number' ? { pace } : {}),
      }),
    });
  } catch {
    throw new Error(
      'Unable to reach the Accento server for streaming audio. Check VITE_API_URL.'
    );
  }

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const voiceSource = response.headers.get('X-Voice-Source') === 'cloned' ? 'cloned' : 'ai';
  const blob = await response.blob();
  if (!blob.size) {
    throw new Error('Streaming audio returned empty data.');
  }
  const mp3Blob = blob.type ? blob : new Blob([blob], { type: 'audio/mpeg' });
  return {
    audioUrl: URL.createObjectURL(mp3Blob),
    voice_source: voiceSource,
  };
}

/**
 * POST /api/voice-clone/create
 * Creates a saved Sarvam cloned voice (svc-...) from a 5-15s audio clip.
 */
export async function createClonedVoice({
  audioFile,
  name,
  language = 'hi-IN',
  gender,
  consent = false,
}) {
  const formData = new FormData();
  const filename = audioFile?.name || 'voice_sample.wav';
  formData.append('file', audioFile, filename);
  formData.append('name', name);
  formData.append('language', language);
  formData.append('consent', consent ? 'true' : 'false');
  if (gender) {
    formData.append('gender', gender);
  }

  let response;
  try {
    response = await fetch(buildUrl('/api/voice-clone/create'), {
      method: 'POST',
      body: formData,
    });
  } catch {
    throw new Error(
      'Unable to reach the Accento server for voice cloning. Check VITE_API_URL.'
    );
  }

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response.json();
}

const CLONED_VOICES_STORAGE_KEY = 'accento_cloned_voices_v1';

export function isSarvamClonedVoiceId(voiceId) {
  return typeof voiceId === 'string' && /^svc-[A-Za-z0-9_-]{4,128}$/.test(voiceId.trim());
}

export function getSavedClonedVoices() {
  try {
    const raw = localStorage.getItem(CLONED_VOICES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v) => v && isSarvamClonedVoiceId(v.id) && typeof v.label === 'string');
  } catch {
    return [];
  }
}

export function saveClonedVoice(voice) {
  const cleanId = String(voice?.id || '').trim();
  const cleanLabel = String(voice?.label || '').trim();
  if (!isSarvamClonedVoiceId(cleanId) || !cleanLabel) return getSavedClonedVoices();
  const existing = getSavedClonedVoices().filter((v) => v.id !== cleanId);
  const next = [{ id: cleanId, label: cleanLabel, language: voice.language || 'hi-IN' }, ...existing].slice(0, 20);
  try {
    localStorage.setItem(CLONED_VOICES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function removeClonedVoice(voiceId) {
  const next = getSavedClonedVoices().filter((v) => v.id !== voiceId);
  try {
    localStorage.setItem(CLONED_VOICES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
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
 * POST /api/live-call/turn
 * Generates an in-character spoken reply for a live call turn.
 */
export async function sendLiveCallTurn({
  message = '__OPENING_CALL__',
  history = [],
  personaName = 'Dost',
  styleId,
  languageCode = 'hi-IN',
  talkingWay = 'warm',
  relationship = 'friend',
  customNote,
  isOpening = false,
}) {
  return apiFetch('/api/live-call/turn', {
    method: 'POST',
    body: JSON.stringify({
      message,
      history,
      persona_name: personaName,
      ...(styleId ? { styleId } : {}),
      language_code: languageCode,
      talking_way: talkingWay,
      relationship,
      ...(customNote ? { custom_note: customNote } : {}),
      is_opening: isOpening,
    }),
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

let activeAudio = null;
let activeAudioToken = 0;

/**
 * Stops any currently playing audio across Accento and invalidates pending requests.
 */
export function stopActiveAudio() {
  activeAudioToken += 1;
  if (activeAudio) {
    activeAudio.onended = null;
    activeAudio.onerror = null;
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
}

export function beginAudioRequest() {
  stopActiveAudio();
  return activeAudioToken;
}

export function isCurrentAudioRequest(token) {
  return token === activeAudioToken;
}

export async function playManagedAudio(
  src,
  { playbackRate = 1, onEnded, onError, expectedToken } = {}
) {
  if (expectedToken !== undefined && !isCurrentAudioRequest(expectedToken)) {
    return null;
  }
  stopActiveAudio();
  const playToken = activeAudioToken;
  const audio = new Audio(src);
  audio.playbackRate = playbackRate;
  activeAudio = audio;
  audio.onended = () => {
    if (activeAudio === audio) activeAudio = null;
    onEnded?.();
  };
  audio.onerror = () => {
    if (activeAudio === audio) activeAudio = null;
    onError?.();
  };
  await audio.play();
  if (playToken !== activeAudioToken) {
    audio.pause();
    audio.currentTime = 0;
    return null;
  }
  return audio;
}
