import { useState, useEffect, useRef } from 'react';
import {
  MapPin,
  Sparkles,
  Volume2,
  Info,
  Search,
  X,
  Play,
  Headphones,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import {
  getLocations,
  getVoices,
  DEFAULT_VOICE_OPTIONS,
  generateCityStyle,
  speakText,
  getApprovedContributions,
} from '../api.js';
import { LoadingBanner, ErrorBanner } from './StatusFeedback.jsx';

const MAX_CHARS = 1000;

const GLOBE_ITEMS = [
  { id: 'bhopal', label: 'भोपाल', lat: 12, lon: 0, isCity: true },
  { id: 'indore', label: 'इंदौर', lat: -18, lon: 42, isCity: true },
  { id: 'lucknow', label: 'लखनऊ', lat: 24, lon: -48, isCity: true },
  { id: 'patna', label: 'पटना', lat: -22, lon: -12, isCity: true },
  { id: 'sagar', label: 'सागर', lat: 8, lon: 88, isCity: true },
  { id: 'mumbai', label: 'मुंबई', lat: -30, lon: 112, isCity: true },
  { id: 'rohtak', label: 'रोहतक', lat: 36, lon: 145, isCity: true },
  { id: 'amritsar', label: 'अमृतसर', lat: 18, lon: -115, isCity: true },
  { id: 'rewa', label: 'रीवा', lat: -12, lon: -85, isCity: true },
  { id: 'pune', label: 'पुणे', lat: -34, lon: -150, isCity: true },
  { id: 'let-1', label: 'गु', lat: 32, lon: -16, isCity: false },
  { id: 'let-2', label: 'म', lat: 16, lon: 55, isCity: false },
  { id: 'let-3', label: 'த', lat: -8, lon: 22, isCity: false },
  { id: 'let-4', label: 'क', lat: -36, lon: 65, isCity: false },
  { id: 'let-5', label: 'अ', lat: 42, lon: 50, isCity: false },
  { id: 'let-6', label: 'ब', lat: -4, lon: -145, isCity: false },
];

const QUICK_FEATURED_IDS = [
  'bhopal',
  'indore',
  'sagar',
  'rewa',
  'lucknow',
  'patna',
  'rohtak',
  'amritsar',
  'mumbai',
  'pune',
];

function sortActiveFirst(items) {
  return [...items].sort((a, b) => {
    const aActive = a.status === 'active' ? 0 : 1;
    const bActive = b.status === 'active' ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    return a.name.localeCompare(b.name);
  });
}

function VoiceGlobe({ selectedCityId, onSelectCityId }) {
  const [yaw, setYaw] = useState(14);
  const [pitch, setPitch] = useState(-8);
  const dragRef = useRef({ active: false, x: 0, y: 0, yaw: 14, pitch: -8 });

  function handlePointerDown(e) {
    if (e.target.closest('button')) return;
    dragRef.current = {
      active: true,
      x: e.clientX,
      y: e.clientY,
      yaw,
      pitch,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }

  function handlePointerMove(e) {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    setYaw(dragRef.current.yaw + dx * 0.45);
    setPitch(Math.max(-45, Math.min(45, dragRef.current.pitch - dy * 0.35)));
  }

  function handlePointerUp() {
    dragRef.current.active = false;
  }

  function handleSelectGlobeCity(item) {
    // Rotate clicked city to the front (lon + yaw = 0)
    setYaw(-item.lon);
    setPitch(-item.lat * 0.5);
    onSelectCityId(item.id);
  }

  const radius = 116;
  const yawRad = (yaw * Math.PI) / 180;
  const pitchRad = (pitch * Math.PI) / 180;

  const projected = GLOBE_ITEMS.map((item) => {
    const latR = (item.lat * Math.PI) / 180;
    const lonR = (item.lon * Math.PI) / 180 + yawRad;

    const x0 = radius * Math.cos(latR) * Math.sin(lonR);
    const y0 = -radius * Math.sin(latR);
    const z0 = radius * Math.cos(latR) * Math.cos(lonR);

    const y = y0 * Math.cos(pitchRad) - z0 * Math.sin(pitchRad);
    const z = y0 * Math.sin(pitchRad) + z0 * Math.cos(pitchRad);

    const depth = (z + radius) / (2 * radius); // 0 (back) .. 1 (front)
    const scale = 0.65 + depth * 0.45;
    const opacity = 0.25 + depth * 0.75;

    return {
      ...item,
      x: x0,
      y,
      z,
      scale,
      opacity,
    };
  }).sort((a, b) => a.z - b.z);

  return (
    <div className="flex flex-col items-center">
      <div
        role="region"
        aria-label="Interactive voice globe"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="voice-globe-sphere relative cursor-grab overflow-hidden active:cursor-grabbing"
      >
        {projected.map((item) => {
          const isSelected = item.isCity && item.id === selectedCityId;
          const style = {
            transform: `translate(-50%, -50%) translate(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px) scale(${item.scale.toFixed(2)})`,
            left: '50%',
            top: '50%',
            opacity: item.z < -20 ? item.opacity * 0.7 : item.opacity,
            zIndex: Math.round(item.z + 200),
          };

          if (item.isCity) {
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectGlobeCity(item)}
                style={style}
                className={`absolute rounded-full px-3.5 py-1 text-sm font-bold whitespace-nowrap transition-colors ${
                  isSelected
                    ? 'bg-[#FF5533] text-[#1C2150]'
                    : 'bg-[#4A5596]/85 text-[#F4F6FA] hover:bg-[#FF5533] hover:text-[#1C2150]'
                }`}
              >
                {item.label}
              </button>
            );
          }

          return (
            <span
              key={item.id}
              aria-hidden="true"
              style={style}
              className="pointer-events-none absolute font-bold text-[#F4F6FA]"
            >
              {item.label}
            </span>
          );
        })}
      </div>

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => setYaw((y) => y - 35)}
          aria-label="Turn globe left"
          className="accento-btn inline-flex items-center gap-1.5 border-2 border-[#1C2150] bg-[#FFFFFF] px-4 py-2 text-sm font-bold text-[#1C2150]"
        >
          <RotateCcw className="h-4 w-4" />
          <span>Turn left</span>
        </button>
        <button
          type="button"
          onClick={() => setYaw((y) => y + 35)}
          aria-label="Turn globe right"
          className="accento-btn inline-flex items-center gap-1.5 border-2 border-[#1C2150] bg-[#FFFFFF] px-4 py-2 text-sm font-bold text-[#1C2150]"
        >
          <span>Turn right</span>
          <RotateCw className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export default function CityStylesTab() {
  const [states, setStates] = useState([]);
  const [unionTerritories, setUnionTerritories] = useState([]);
  const [query, setQuery] = useState('');
  const [locationsLoading, setLocationsLoading] = useState(true);
  const [locationsError, setLocationsError] = useState('');

  const [selectedPlace, setSelectedPlace] = useState(null);
  const [selectedCity, setSelectedCity] = useState(null);

  const [text, setText] = useState('');
  const [isConverting, setIsConverting] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [voiceSource, setVoiceSource] = useState('ai');
  const [voiceGender, setVoiceGender] = useState('female');
  const [voiceOptions, setVoiceOptions] = useState(DEFAULT_VOICE_OPTIONS);
  const [selectedVoiceId, setSelectedVoiceId] = useState('');
  const [result, setResult] = useState(null);
  const [approvedClips, setApprovedClips] = useState([]);
  const [localPlayingUrl, setLocalPlayingUrl] = useState('');

  const audioRef = useRef(null);
  const composerRef = useRef(null);

  async function loadLocations() {
    setLocationsLoading(true);
    setLocationsError('');
    try {
      const data = await getLocations();
      setStates(data.states || []);
      setUnionTerritories(data.union_territories || []);
    } catch (err) {
      setLocationsError(err.message || 'Could not load states and cities.');
    } finally {
      setLocationsLoading(false);
    }
  }

  useEffect(() => {
    loadLocations();
    getVoices()
      .then((data) => setVoiceOptions(data?.voices || []))
      .catch(() => setVoiceOptions([]));
  }, []);

  function resetComposer() {
    setText('');
    setResult(null);
    setError('');
    setNotice('');
    setVoiceSource('ai');
  }

  function handleSelectCity(place, city) {
    if (city.status !== 'active') return;
    setSelectedPlace(place);
    setSelectedCity(city);
    setApprovedClips([]);
    resetComposer();
    getApprovedContributions(city.name)
      .then((data) => {
        const list = [];
        for (const entry of data?.contributions || []) {
          for (const p of entry.phrases || []) {
            if (p.audio_url) {
              list.push({
                contributor: entry.name || 'Local speaker',
                phrase: p.phrase,
                meaning: p.meaning,
                audio_url: p.audio_url,
              });
            }
          }
        }
        setApprovedClips(list);
      })
      .catch(() => {
        setApprovedClips([]);
      });
    setTimeout(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  }

  function handleSelectById(cityId) {
    for (const place of [...states, ...unionTerritories]) {
      const found = (place.cities || []).find(
        (c) => c.id === cityId && c.status === 'active'
      );
      if (found) {
        handleSelectCity(place, found);
        return;
      }
    }
  }

  function handleHearLocal(clip) {
    if (!clip?.audio_url) return;
    setError('');
    if (audioRef.current) audioRef.current.pause();
    const audio = new Audio(clip.audio_url);
    audioRef.current = audio;
    setLocalPlayingUrl(clip.audio_url);
    audio.onended = () => setLocalPlayingUrl('');
    audio.onerror = () => {
      setLocalPlayingUrl('');
      setError('Could not play this local speaker recording.');
    };
    audio.play().catch(() => {
      setLocalPlayingUrl('');
      setError('Could not play this local speaker recording.');
    });
  }

  async function handleConvert() {
    if (!selectedCity) return;
    setError('');
    setNotice('');
    if (!text.trim()) {
      setError(`Type a sentence first (up to ${MAX_CHARS} characters).`);
      return;
    }
    setIsConverting(true);
    try {
      const data = await generateCityStyle({
        text: text.trim(),
        styleId: selectedCity.id,
      });
      setResult(data);
    } catch (err) {
      setError(err.message || 'Could not convert text into this city style.');
    } finally {
      setIsConverting(false);
    }
  }

  async function handleListen() {
    if (!selectedCity) return;
    setError('');
    setNotice('');
    const targetText = result?.adapted_text || text.trim();
    if (!targetText) {
      setError('Type or convert a phrase first before listening.');
      return;
    }
    setIsSpeaking(true);
    try {
      const data = await speakText({
        text: targetText,
        language_code: 'hi-IN',
        styleId: selectedCity.id,
        voiceGender,
        ...(selectedVoiceId ? { voiceId: selectedVoiceId } : {}),
      });
      if (data.audio_base64) {
        setVoiceSource(data.voice_source === 'cloned' ? 'cloned' : 'ai');
        const audio = new Audio(`data:audio/mp3;base64,${data.audio_base64}`);
        audioRef.current = audio;
        await audio.play();
      } else {
        setNotice(data.message || 'No audio returned for this phrase.');
      }
    } catch (err) {
      setError(err.message || 'Could not play audio for this phrase.');
    } finally {
      setIsSpeaking(false);
    }
  }

  const normalizedQuery = query.trim().toLowerCase();

  function matchesSearch(place) {
    if (!normalizedQuery) return true;
    if (place.name.toLowerCase().includes(normalizedQuery)) return true;
    return (place.cities || []).some((c) =>
      c.name.toLowerCase().includes(normalizedQuery)
    );
  }

  const filteredStates = sortActiveFirst(states.filter(matchesSearch));
  const filteredUTs = sortActiveFirst(unionTerritories.filter(matchesSearch));

  const quickCities = [];
  for (const cid of QUICK_FEATURED_IDS) {
    for (const place of [...states, ...unionTerritories]) {
      const c = (place.cities || []).find((x) => x.id === cid && x.status === 'active');
      if (c) {
        quickCities.push({ place, city: c });
        break;
      }
    }
  }

  if (locationsLoading) {
    return (
      <section id="panel-city-styles" role="tabpanel" aria-labelledby="tab-city-styles">
        <LoadingBanner message="Loading states and cities..." />
      </section>
    );
  }

  if (locationsError) {
    return (
      <section
        id="panel-city-styles"
        role="tabpanel"
        aria-labelledby="tab-city-styles"
        className="space-y-4"
      >
        <ErrorBanner message={locationsError} />
        <button
          type="button"
          onClick={loadLocations}
          className="accento-btn inline-flex items-center justify-center border-2 border-[#1C2150] bg-[#FFFFFF] px-5 py-2 text-sm font-bold text-[#1C2150]"
        >
          Retry
        </button>
      </section>
    );
  }

  return (
    <section
      id="panel-city-styles"
      role="tabpanel"
      aria-labelledby="tab-city-styles"
      className="space-y-8"
    >
      {/* Hero + Voice Globe (2 cols desktop, 1 col phone) */}
      <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-2">
        <div className="space-y-5">
          <h1 className="text-[36px] leading-[1.08] font-extrabold tracking-tight text-[#1C2150] sm:text-[56px]">
            Every city has a voice.
          </h1>
          <p className="text-[18px] font-semibold text-[#1C2150]/85">
            Spin the voice globe, or tap a city.
          </p>

          {/* Featured City Chips */}
          <div className="flex flex-wrap gap-3 pt-1">
            {quickCities.map(({ place, city }) => {
              const isSelected = selectedCity?.id === city.id;
              return (
                <button
                  key={city.id}
                  type="button"
                  onClick={() => handleSelectCity(place, city)}
                  className={`accento-chip border-2 border-[#1C2150] px-5 py-2 text-sm font-bold ${
                    isSelected
                      ? 'bg-[#FF5533] text-[#1C2150]'
                      : 'bg-[#FFFFFF] text-[#1C2150] hover:bg-[#F4F6FA]'
                  }`}
                >
                  {city.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex justify-center lg:justify-end">
          <VoiceGlobe
            selectedCityId={selectedCity?.id}
            onSelectCityId={handleSelectById}
          />
        </div>
      </div>

      {/* Selected City Composer (Navy Panel) */}
      {selectedCity && (
        <div ref={composerRef} className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="accento-panel bg-[#1C2150] p-5 text-[#F4F6FA] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-5 w-5 text-[#FF5533]" />
                <h2 className="text-2xl font-extrabold text-[#F4F6FA]">
                  {selectedCity.name}
                </h2>
                <span className="rounded-full bg-[#4A5596] px-3 py-0.5 text-xs font-semibold text-[#F4F6FA]">
                  {selectedPlace?.name}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedCity(null);
                  setSelectedPlace(null);
                  resetComposer();
                }}
                aria-label="Close composer"
                className="rounded-full bg-[#4A5596] p-1.5 text-[#F4F6FA] hover:bg-[#FF5533] hover:text-[#1C2150]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex items-center justify-between">
              <label
                htmlFor="city-style-input"
                className="text-sm font-bold text-[#F4F6FA]"
              >
                Type your sentence
              </label>
              <span className="text-xs font-semibold tabular-nums text-[#F4F6FA]/80">
                {text.length} / {MAX_CHARS}
              </span>
            </div>

            <textarea
              id="city-style-input"
              rows={3}
              maxLength={MAX_CHARS}
              value={text}
              onChange={(e) => {
                setText(e.target.value.slice(0, MAX_CHARS));
                if (error) setError('');
              }}
              placeholder="उदाहरण: आज शाम को चाय पीने चलें?"
              className="mt-2 w-full resize-none rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-4 py-3 text-base text-[#1C2150] placeholder:text-[#8B93B8] focus:border-[#FF5533] focus:outline-none"
            />

            {/* Voice Gender & Change Voice */}
            <div className="mt-3 space-y-2 rounded-[14px] bg-[#4A5596]/45 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-[#F4F6FA]">
                  Voice
                </span>
                <div className="inline-flex gap-1.5" role="group" aria-label="Voice gender">
                  {['female', 'male'].map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => {
                        setVoiceGender(g);
                        setSelectedVoiceId('');
                      }}
                      aria-pressed={!selectedVoiceId && voiceGender === g}
                      className={`min-h-[36px] rounded-[14px] px-3.5 py-1 text-xs font-bold capitalize ${
                        !selectedVoiceId && voiceGender === g
                          ? 'bg-[#FF5533] text-[#1C2150]'
                          : 'bg-[#1C2150] text-[#F4F6FA] hover:bg-[#4A5596]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              {voiceOptions.length > 0 && (
                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                  <label
                    htmlFor="city-change-voice"
                    className="text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/85"
                  >
                    Change Voice
                  </label>
                  <select
                    id="city-change-voice"
                    value={selectedVoiceId}
                    onChange={(e) => setSelectedVoiceId(e.target.value)}
                    className="min-h-[40px] w-full min-w-0 rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-3 py-1.5 text-xs font-bold text-[#1C2150] sm:max-w-[260px]"
                  >
                    <option value="">Auto ({selectedCity.name} · {voiceGender})</option>
                    {voiceOptions.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isConverting || isSpeaking}
                onClick={handleConvert}
                className="accento-btn inline-flex items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#FF5533] px-4 py-2.5 text-sm font-extrabold text-[#1C2150] disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                <span>Convert</span>
              </button>

              <button
                type="button"
                disabled={isConverting || isSpeaking}
                onClick={handleListen}
                className="accento-btn inline-flex items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#F4F6FA] px-4 py-2.5 text-sm font-extrabold text-[#1C2150] disabled:opacity-50"
              >
                <Volume2 className="h-4 w-4" />
                <span>Listen</span>
              </button>
            </div>

            <div className="mt-4 flex items-center gap-2 rounded-[14px] bg-[#4A5596]/40 px-3 py-2 text-xs font-semibold text-[#F4F6FA]">
              <Info className="h-4 w-4 shrink-0 text-[#FF5533]" />
              <span>
                {voiceSource === 'cloned'
                  ? 'Voice cloned from local speaker audio dataset'
                  : 'AI voice, not a verified local accent'}
              </span>
            </div>

            {approvedClips.length > 0 && (
              <div className="mt-4 space-y-2 border-t border-[#4A5596] pt-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#F4F6FA]">
                  <Headphones className="h-4 w-4 text-[#FF5533]" />
                  <span>Hear a local (Approved recordings)</span>
                </div>
                <div className="space-y-2">
                  {approvedClips.slice(0, 5).map((clip, idx) => (
                    <div
                      key={`${clip.audio_url}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-[14px] bg-[#F4F6FA] px-3 py-2 text-[#1C2150]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold">{clip.phrase}</p>
                        <p className="truncate text-xs text-[#1C2150]/75">
                          {clip.meaning} · {clip.contributor}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleHearLocal(clip)}
                        className="accento-btn inline-flex shrink-0 items-center gap-1 border-2 border-[#1C2150] bg-[#FF5533] px-3 py-1.5 text-xs font-bold text-[#1C2150]"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        <span>{localPlayingUrl === clip.audio_url ? 'Playing' : 'Play'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Loading / Error / Result Panel */}
          <div className="space-y-4">
            {isConverting && (
              <LoadingBanner message={`Converting to ${selectedCity.name} style...`} />
            )}
            {isSpeaking && <LoadingBanner message="Preparing audio..." />}
            <ErrorBanner message={error} onDismiss={() => setError('')} />

            {notice && (
              <div className="flex items-start gap-2 rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] px-4 py-3 text-sm font-semibold text-[#1C2150]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5533]" />
                <span>{notice}</span>
              </div>
            )}

            {result ? (
              <article className="accento-panel space-y-4 bg-[#1C2150] p-5 text-[#F4F6FA] sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/80">
                    {selectedCity.name} style
                  </span>
                  <span className="rounded-full bg-[#FF5533] px-3 py-0.5 text-xs font-bold text-[#1C2150]">
                    Unverified local style
                  </span>
                </div>

                <p className="text-xl font-bold leading-relaxed text-[#F4F6FA]">
                  {result.adapted_text}
                </p>

                {result.meaning && (
                  <p className="border-t border-[#4A5596] pt-3 text-sm text-[#F4F6FA]/90">
                    <span className="font-bold text-[#F4F6FA]">Meaning:</span>{' '}
                    {result.meaning}
                  </p>
                )}

                {Array.isArray(result.expressions) && result.expressions.length > 0 && (
                  <div className="border-t border-[#4A5596] pt-3">
                    <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/80">
                      Local expressions used
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {result.expressions.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-full bg-[#F4F6FA] px-3.5 py-1 text-xs font-semibold text-[#1C2150]"
                        >
                          <span className="font-extrabold">
                            {typeof item === 'string' ? item : item.phrase}
                          </span>
                          {typeof item === 'object' && item.note && (
                            <span className="ml-1.5 text-[#1C2150]/80">
                              — {item.note}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            ) : (
              <div className="accento-panel-soft flex min-h-[220px] flex-col items-center justify-center border-2 border-[#1C2150] bg-[#FFFFFF] p-6 text-center">
                <p className="text-lg font-bold text-[#1C2150]">
                  Type a sentence and tap Convert
                </p>
                <p className="mt-1 text-sm text-[#1C2150]/75">
                  Your adapted {selectedCity.name} phrasing and local expressions will appear here.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Search & All States/Cities Explorer */}
      <div className="space-y-5 pt-2">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-2xl font-extrabold text-[#1C2150]">
            All States &amp; Cities
          </h2>
          <div className="relative w-full sm:max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#1C2150]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search state or city..."
              aria-label="Search states, union territories, or cities"
              className="min-h-[44px] w-full rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] pr-9 pl-10 text-sm font-semibold text-[#1C2150] placeholder:text-[#8B93B8] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-[#1C2150] hover:bg-[#F4F6FA]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {[...filteredStates, ...filteredUTs].map((place) => {
            const isActive = place.status === 'active';
            const cities = place.cities || [];
            return (
              <article
                key={place.id}
                className={`accento-panel-soft border-2 border-[#1C2150] bg-[#FFFFFF] p-5 ${
                  isActive ? '' : 'opacity-65'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xl font-extrabold text-[#1C2150]">
                    {place.name}
                  </h3>
                  <span
                    className={`rounded-full px-3 py-0.5 text-xs font-bold ${
                      isActive
                        ? 'bg-[#1C2150] text-[#F4F6FA]'
                        : 'bg-[#F4F6FA] text-[#1C2150]'
                    }`}
                  >
                    {isActive ? 'Active' : 'Coming soon'}
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap gap-2.5">
                  {cities.map((city) => {
                    const cityActive = city.status === 'active';
                    const isSelected = selectedCity?.id === city.id;
                    if (cityActive) {
                      return (
                        <button
                          key={city.id}
                          type="button"
                          onClick={() => handleSelectCity(place, city)}
                          className={`accento-chip border-2 border-[#1C2150] px-4 py-1.5 text-xs font-bold ${
                            isSelected
                              ? 'bg-[#FF5533] text-[#1C2150]'
                              : 'bg-[#F4F6FA] text-[#1C2150] hover:bg-[#FFFFFF]'
                          }`}
                        >
                          {city.name}
                        </button>
                      );
                    }
                    return (
                      <span
                        key={city.id}
                        aria-disabled="true"
                        className="inline-flex min-h-[36px] items-center rounded-full border border-[#8B93B8] bg-[#F4F6FA] px-3.5 py-1 text-xs font-semibold text-[#8B93B8]"
                      >
                        {city.name}
                      </span>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
