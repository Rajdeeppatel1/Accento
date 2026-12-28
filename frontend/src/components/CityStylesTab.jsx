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
  Pause,
  Play as PlayIcon,
  Mic,
  Square,
  Copy,
  Check,
} from 'lucide-react';
import {
  getLocations,
  getVoices,
  DEFAULT_VOICE_OPTIONS,
  getDefaultVoiceForCity,
  getLanguageForCity,
  generateCityStyle,
  speakText,
  speakTextStream,
  transcribeAudio,
  getApprovedContributions,
  getSavedClonedVoices,
  isSarvamClonedVoiceId,
  stopActiveAudio,
  beginAudioRequest,
  isCurrentAudioRequest,
  playManagedAudio,
} from '../api.js';
import { LoadingBanner, ErrorBanner } from './StatusFeedback.jsx';
import VoiceCloneModal from './VoiceCloneModal.jsx';

const MAX_CHARS = 1000;
const MAX_RECORDING_SECONDS = 20;

const SAMPLE_PROMPTS = [
  'आज शाम को चाय पीने चलें?',
  'भाई, जल्दी आ जाओ सब इंतज़ार कर रहे हैं।',
  'आज का दिन बहुत बढ़िया रहा, अब थोड़ा आराम करते हैं।',
];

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
  'hyderabad',
  'chennai',
  'bengaluru',
  'kochi',
  'kolkata',
  'ahmedabad',
  'jaipur',
  'bhubaneswar',
];

function sortActiveFirst(items) {
  return [...items].sort((a, b) => {
    const aActive = a.status === 'active' ? 0 : 1;
    const bActive = b.status === 'active' ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    return a.name.localeCompare(b.name);
  });
}

function projectPoint(latDeg, lonDeg, yawRad, pitchRad, radius) {
  const latR = (latDeg * Math.PI) / 180;
  const lonR = (lonDeg * Math.PI) / 180 + yawRad;
  const x = radius * Math.cos(latR) * Math.sin(lonR);
  const y0 = -radius * Math.sin(latR);
  const z0 = radius * Math.cos(latR) * Math.cos(lonR);
  const y = y0 * Math.cos(pitchRad) - z0 * Math.sin(pitchRad);
  const z = y0 * Math.sin(pitchRad) + z0 * Math.cos(pitchRad);
  return { x, y, z };
}

function buildSplitPaths(points) {
  let front = '';
  let back = '';
  let prev = null;
  for (const pt of points) {
    const isFront = pt.z >= 0;
    const cmd =
      prev && (prev.z >= 0) === isFront
        ? `L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`
        : `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    if (isFront) front += (front ? ' ' : '') + cmd;
    else back += (back ? ' ' : '') + cmd;
    prev = pt;
  }
  return { front, back };
}

function buildGlobeGrid(yawRad, pitchRad, radius = 146) {
  const parallels = [-58, -28, 0, 28, 58].map((lat) => {
    const pts = [];
    for (let lon = 0; lon <= 360; lon += 10) {
      pts.push(projectPoint(lat, lon, yawRad, pitchRad, radius));
    }
    return { lat, isEquator: lat === 0, ...buildSplitPaths(pts) };
  });

  const meridians = [0, 30, 60, 90, 120, 150].map((lon) => {
    const pts = [];
    for (let a = 0; a <= 360; a += 10) {
      const lat = a <= 180 ? -90 + a : 270 - a;
      const effLon = a <= 180 ? lon : lon + 180;
      pts.push(projectPoint(lat, effLon, yawRad, pitchRad, radius));
    }
    return { lon, ...buildSplitPaths(pts) };
  });

  const equatorNodes = [0, 60, 120, 180, 240, 300].map((lon) => ({
    lon,
    ...projectPoint(0, lon, yawRad, pitchRad, radius),
  }));

  return { parallels, meridians, equatorNodes };
}

function normalizeAngleDelta(target, current) {
  let diff = ((target - current + 180) % 360 + 360) % 360 - 180;
  return current + diff;
}

function VoiceGlobe({ selectedCityId, onSelectCityId }) {
  const [yaw, setYaw] = useState(14);
  const [pitch, setPitch] = useState(-10);
  const [isAutoSpinning, setIsAutoSpinning] = useState(true);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const yawRef = useRef(14);
  const pitchRef = useRef(-10);
  const targetRef = useRef(null);
  const velocityRef = useRef(0);
  const pauseUntilRef = useRef(0);
  const hoverRef = useRef(false);
  const dragRef = useRef({
    active: false,
    x: 0,
    y: 0,
    lastX: 0,
    lastTime: 0,
    yaw: 14,
    pitch: -10,
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setPrefersReducedMotion(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    function tick(now) {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      if (!dragRef.current.active) {
        let changed = false;

        if (targetRef.current) {
          const factor = prefersReducedMotion ? 1 : Math.min(1, dt * 8.5);
          const nextYaw = yawRef.current + (targetRef.current.yaw - yawRef.current) * factor;
          const nextPitch = pitchRef.current + (targetRef.current.pitch - pitchRef.current) * factor;
          yawRef.current = nextYaw;
          pitchRef.current = nextPitch;
          changed = true;

          if (
            Math.abs(targetRef.current.yaw - nextYaw) < 0.25 &&
            Math.abs(targetRef.current.pitch - nextPitch) < 0.25
          ) {
            yawRef.current = targetRef.current.yaw;
            pitchRef.current = targetRef.current.pitch;
            targetRef.current = null;
          }
        } else if (Math.abs(velocityRef.current) > 0.4) {
          yawRef.current += velocityRef.current * dt;
          velocityRef.current *= Math.pow(0.06, dt);
          changed = true;
        } else if (
          isAutoSpinning &&
          !prefersReducedMotion &&
          !hoverRef.current &&
          now >= pauseUntilRef.current
        ) {
          yawRef.current += 16 * dt;
          changed = true;
        }

        if (changed) {
          setYaw(yawRef.current);
          setPitch(pitchRef.current);
        }
      }

      rafId = requestAnimationFrame(tick);
    }

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isAutoSpinning, prefersReducedMotion]);

  function handlePointerDown(e) {
    if (e.target.closest('button')) return;
    targetRef.current = null;
    velocityRef.current = 0;
    dragRef.current = {
      active: true,
      x: e.clientX,
      y: e.clientY,
      lastX: e.clientX,
      lastTime: performance.now(),
      yaw: yawRef.current,
      pitch: pitchRef.current,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }

  function handlePointerMove(e) {
    if (!dragRef.current.active) return;
    const now = performance.now();
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    const stepDt = Math.max(0.008, (now - dragRef.current.lastTime) / 1000);
    const stepDx = e.clientX - dragRef.current.lastX;

    velocityRef.current = Math.max(-220, Math.min(220, (stepDx * 0.45) / stepDt));
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastTime = now;

    const nextYaw = dragRef.current.yaw + dx * 0.45;
    const nextPitch = Math.max(-42, Math.min(42, dragRef.current.pitch - dy * 0.35));
    yawRef.current = nextYaw;
    pitchRef.current = nextPitch;
    setYaw(nextYaw);
    setPitch(nextPitch);
  }

  function handlePointerUp() {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    pauseUntilRef.current = performance.now() + 900;
  }

  function rotateBy(delta) {
    const baseYaw = targetRef.current ? targetRef.current.yaw : yawRef.current;
    const basePitch = targetRef.current ? targetRef.current.pitch : pitchRef.current;
    targetRef.current = { yaw: baseYaw + delta, pitch: basePitch };
    velocityRef.current = 0;
    pauseUntilRef.current = performance.now() + 2400;
  }

  useEffect(() => {
    if (!selectedCityId) return;
    const item = GLOBE_ITEMS.find((entry) => entry.isCity && entry.id === selectedCityId);
    if (!item) return;
    const goalYaw = normalizeAngleDelta(-item.lon, yawRef.current);
    targetRef.current = {
      yaw: goalYaw,
      pitch: Math.max(-30, Math.min(30, -item.lat * 0.45)),
    };
    velocityRef.current = 0;
    pauseUntilRef.current = performance.now() + 3000;
  }, [selectedCityId]);

  function handleSelectGlobeCity(item) {
    onSelectCityId(item.id);
  }

  const radius = 114;
  const yawRad = (yaw * Math.PI) / 180;
  const pitchRad = (pitch * Math.PI) / 180;
  const { parallels, meridians, equatorNodes } = buildGlobeGrid(yawRad, pitchRad);

  const projected = GLOBE_ITEMS.map((item) => {
    const { x, y, z } = projectPoint(item.lat, item.lon, yawRad, pitchRad, radius);
    const depth = (z + radius) / (2 * radius); // 0 (back) .. 1 (front)
    const scale = 0.62 + depth * 0.46;
    const opacity = 0.24 + depth * 0.76;

    return {
      ...item,
      x,
      y,
      z,
      scale,
      opacity,
    };
  }).sort((a, b) => a.z - b.z);

  return (
    <div className="flex flex-col items-center">
      <div className="relative rounded-full border-2 border-[#1C2150]/25 p-2">
        <div
          role="region"
          aria-label="Interactive revolving voice globe"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onMouseEnter={() => {
            hoverRef.current = true;
          }}
          onMouseLeave={() => {
            hoverRef.current = false;
          }}
          className="voice-globe-sphere relative cursor-grab overflow-hidden active:cursor-grabbing"
        >
          {/* 3D Latitude & Longitude Wireframe */}
          <svg
            viewBox="-150 -150 300 300"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            {/* Subtle specular rim highlight */}
            <path
              d="M -105 -88 A 136 136 0 0 1 32 -134"
              fill="none"
              stroke="#F4F6FA"
              strokeOpacity="0.26"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <circle
              cx="0"
              cy="0"
              r="146"
              fill="none"
              stroke="#8B93B8"
              strokeOpacity="0.28"
              strokeWidth="1.2"
            />

            {/* Back wireframe lines */}
            {meridians.map((m) =>
              m.back ? (
                <path
                  key={`mb-${m.lon}`}
                  d={m.back}
                  fill="none"
                  stroke="#8B93B8"
                  strokeOpacity="0.16"
                  strokeWidth="1"
                />
              ) : null
            )}
            {parallels.map((p) =>
              p.back ? (
                <path
                  key={`pb-${p.lat}`}
                  d={p.back}
                  fill="none"
                  stroke={p.isEquator ? '#FF5533' : '#8B93B8'}
                  strokeOpacity={p.isEquator ? '0.2' : '0.16'}
                  strokeWidth={p.isEquator ? '1.3' : '1'}
                />
              ) : null
            )}

            {/* Front wireframe lines */}
            {meridians.map((m) =>
              m.front ? (
                <path
                  key={`mf-${m.lon}`}
                  d={m.front}
                  fill="none"
                  stroke="#8B93B8"
                  strokeOpacity="0.45"
                  strokeWidth="1.15"
                />
              ) : null
            )}
            {parallels.map((p) =>
              p.front ? (
                <path
                  key={`pf-${p.lat}`}
                  d={p.front}
                  fill="none"
                  stroke={p.isEquator ? '#FF5533' : '#8B93B8'}
                  strokeOpacity={p.isEquator ? '0.55' : '0.42'}
                  strokeWidth={p.isEquator ? '1.6' : '1.15'}
                />
              ) : null
            )}

            {/* Orbiting equator nodes */}
            {equatorNodes.map((n) => (
              <circle
                key={`en-${n.lon}`}
                cx={n.x}
                cy={n.y}
                r={n.z >= 0 ? 3 : 2}
                fill={n.z >= 0 ? '#FF5533' : '#8B93B8'}
                fillOpacity={n.z >= 0 ? 0.9 : 0.35}
              />
            ))}
          </svg>

          {projected.map((item) => {
            const isSelected = item.isCity && item.id === selectedCityId;
            const style = {
              left: `${(50 + (item.x / 150) * 50).toFixed(2)}%`,
              top: `${(50 + (item.y / 150) * 50).toFixed(2)}%`,
              transform: `translate(-50%, -50%) scale(${item.scale.toFixed(2)})`,
              opacity: item.z < -20 ? item.opacity * 0.72 : item.opacity,
              zIndex: Math.round(item.z + 200),
            };

            if (item.isCity) {
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectGlobeCity(item)}
                  style={style}
                  className={`absolute inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1 text-sm font-bold whitespace-nowrap transition-colors ${
                    isSelected
                      ? 'border-[#1C2150] bg-[#FF5533] text-[#1C2150]'
                      : 'border-[#8B93B8]/50 bg-[#1C2150]/90 text-[#F4F6FA] hover:border-[#1C2150] hover:bg-[#FF5533] hover:text-[#1C2150]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full ${
                      isSelected ? 'bg-[#1C2150]' : 'bg-[#FF5533]'
                    }`}
                  />
                  <span>{item.label}</span>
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
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
        <button
          type="button"
          onClick={() => rotateBy(-45)}
          aria-label="Turn globe left"
          className="accento-btn inline-flex items-center gap-1.5 border-2 border-[#1C2150] bg-[#FFFFFF] px-3 py-2 text-xs font-bold text-[#1C2150] sm:px-4 sm:text-sm"
        >
          <RotateCcw className="h-4 w-4" />
          <span>Turn left</span>
        </button>
        {!prefersReducedMotion && (
          <button
            type="button"
            onClick={() => setIsAutoSpinning((prev) => !prev)}
            aria-label={isAutoSpinning ? 'Pause globe rotation' : 'Spin globe'}
            aria-pressed={isAutoSpinning}
            className="accento-btn inline-flex items-center gap-1.5 border-2 border-[#1C2150] bg-[#FF5533] px-3 py-2 text-xs font-bold text-[#1C2150] sm:px-3.5 sm:text-sm"
          >
            {isAutoSpinning ? (
              <Pause className="h-4 w-4" />
            ) : (
              <PlayIcon className="h-4 w-4 fill-current" />
            )}
            <span>{isAutoSpinning ? 'Pause' : 'Spin'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => rotateBy(45)}
          aria-label="Turn globe right"
          className="accento-btn inline-flex items-center gap-1.5 border-2 border-[#1C2150] bg-[#FFFFFF] px-3 py-2 text-xs font-bold text-[#1C2150] sm:px-4 sm:text-sm"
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
  const [clonedVoices, setClonedVoices] = useState(() => getSavedClonedVoices());
  const [isCloneModalOpen, setIsCloneModalOpen] = useState(false);
  const [selectedVoiceId, setSelectedVoiceId] = useState('');
  const [result, setResult] = useState(null);
  const [approvedClips, setApprovedClips] = useState([]);
  const [localPlayingUrl, setLocalPlayingUrl] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingElapsed, setRecordingElapsed] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [copied, setCopied] = useState(false);

  const composerRef = useRef(null);
  const speakReqIdRef = useRef(0);
  const convertReqIdRef = useRef(0);
  const streamAudioUrlRef = useRef('');
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const cancelledRef = useRef(false);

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

    return () => {
      cancelActiveRecording();
      stopActiveAudio();
      if (streamAudioUrlRef.current) {
        URL.revokeObjectURL(streamAudioUrlRef.current);
        streamAudioUrlRef.current = '';
      }
    };
  }, []);

  function cleanupRecorder() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }

  function cancelActiveRecording() {
    cancelledRef.current = true;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      cleanupRecorder();
      setIsRecording(false);
      setRecordingElapsed(0);
    }
  }

  function resetComposer() {
    cancelActiveRecording();
    speakReqIdRef.current += 1;
    convertReqIdRef.current += 1;
    stopActiveAudio();
    setLocalPlayingUrl('');
    setIsSpeaking(false);
    setIsConverting(false);
    setText('');
    setResult(null);
    setError('');
    setNotice('');
    setVoiceSource('ai');
    setCopied(false);
  }

  function handleSelectCity(place, city) {
    if (city.status !== 'active') return;
    setSelectedPlace(place);
    setSelectedCity(city);
    setApprovedClips([]);
    resetComposer();
    setSelectedVoiceId(getDefaultVoiceForCity(city.id));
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
    speakReqIdRef.current += 1;
    setIsSpeaking(false);
    setError('');
    setLocalPlayingUrl(clip.audio_url);
    playManagedAudio(clip.audio_url, {
      onEnded: () => setLocalPlayingUrl(''),
      onError: () => {
        setLocalPlayingUrl('');
        setError('Could not play this local speaker recording.');
      },
    }).catch(() => {
      setLocalPlayingUrl('');
      setError('Could not play this local speaker recording.');
    });
  }

  async function processVoiceInput(blob) {
    if (!blob || blob.size === 0) {
      setError('No audio recorded. Please speak into your mic and try again.');
      return;
    }
    setIsTranscribing(true);
    setError('');
    setNotice('');
    try {
      const data = await transcribeAudio({
        audioFile: blob,
        language_code: 'auto',
      });
      const spoken = (data?.text || '').trim();
      if (!spoken) {
        throw new Error('Could not hear any speech. Please try again.');
      }
      setText((prev) => {
        const trimmed = prev.trim();
        const combined = trimmed ? `${trimmed} ${spoken}` : spoken;
        return combined.slice(0, MAX_CHARS);
      });
    } catch (err) {
      setError(err.message || 'Voice transcription failed. Please try again.');
    } finally {
      setIsTranscribing(false);
    }
  }

  function stopVoiceInput() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
      return;
    }
    setIsRecording(false);
    setRecordingElapsed(0);
    cleanupRecorder();
  }

  async function startVoiceInput() {
    setError('');
    setNotice('');
    setRecordingElapsed(0);
    cancelledRef.current = false;
    chunksRef.current = [];

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError(
        'Microphone recording is not supported in this browser. Try Chrome or Safari.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        mediaRecorderRef.current = null;
        setIsRecording(false);
        setRecordingElapsed(0);
        cleanupRecorder();
        if (!cancelledRef.current) {
          processVoiceInput(blob);
        }
      };

      recorder.onerror = () => {
        mediaRecorderRef.current = null;
        setIsRecording(false);
        setRecordingElapsed(0);
        cleanupRecorder();
        setError('Recording error occurred. Please check microphone permissions.');
      };

      recorder.start();
      setIsRecording(true);

      timerRef.current = setInterval(() => {
        setRecordingElapsed((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORDING_SECONDS) {
            stopVoiceInput();
            return MAX_RECORDING_SECONDS;
          }
          return next;
        });
      }, 1000);
    } catch {
      cleanupRecorder();
      setIsRecording(false);
      setRecordingElapsed(0);
      setError(
        'Microphone permission denied. Allow microphone access to use voice input.'
      );
    }
  }

  function handleVoiceMicClick() {
    if (isRecording) {
      stopVoiceInput();
      return;
    }
    startVoiceInput();
  }

  async function handleConvert() {
    if (!selectedCity) return;
    setError('');
    setNotice('');
    if (!text.trim()) {
      setError(`Type a sentence first (up to ${MAX_CHARS} characters).`);
      return;
    }
    speakReqIdRef.current += 1;
    stopActiveAudio();
    setLocalPlayingUrl('');
    setIsSpeaking(false);
    const reqId = ++convertReqIdRef.current;
    setIsConverting(true);
    setCopied(false);
    try {
      const data = await generateCityStyle({
        text: text.trim(),
        styleId: selectedCity.id,
      });
      if (convertReqIdRef.current === reqId) {
        setResult(data);
      }
    } catch (err) {
      if (convertReqIdRef.current === reqId) {
        setError(err.message || 'Could not convert text into this city style.');
      }
    } finally {
      if (convertReqIdRef.current === reqId) {
        setIsConverting(false);
      }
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
    const token = beginAudioRequest();
    const reqId = ++speakReqIdRef.current;
    setLocalPlayingUrl('');
    setIsSpeaking(true);
    try {
      const speakPayload = {
        text: targetText,
        language_code: getLanguageForCity(selectedCity.id),
        styleId: selectedCity.id,
        voiceGender,
        ...(selectedVoiceId ? { voiceId: selectedVoiceId } : {}),
      };

      let played = false;
      try {
        const streamRes = await speakTextStream(speakPayload);
        if (speakReqIdRef.current !== reqId || !isCurrentAudioRequest(token)) {
          URL.revokeObjectURL(streamRes.audioUrl);
          return;
        }
        if (streamAudioUrlRef.current) {
          URL.revokeObjectURL(streamAudioUrlRef.current);
        }
        streamAudioUrlRef.current = streamRes.audioUrl;
        setVoiceSource(
          streamRes.voice_source === 'cloned' || isSarvamClonedVoiceId(selectedVoiceId)
            ? 'cloned'
            : 'ai'
        );
        setIsSpeaking(false);
        await playManagedAudio(streamRes.audioUrl, {
          expectedToken: token,
          onError: () => setError('Could not play audio for this phrase.'),
        });
        played = true;
      } catch (streamErr) {
        if (isSarvamClonedVoiceId(selectedVoiceId)) {
          throw streamErr;
        }
      }

      if (!played) {
        const data = await speakText(speakPayload);
        if (speakReqIdRef.current !== reqId || !isCurrentAudioRequest(token)) return;
        if (data.audio_base64) {
          setVoiceSource(data.voice_source === 'cloned' ? 'cloned' : 'ai');
          setIsSpeaking(false);
          await playManagedAudio(`data:audio/mp3;base64,${data.audio_base64}`, {
            expectedToken: token,
            onError: () => setError('Could not play audio for this phrase.'),
          });
        } else {
          setNotice(data.message || 'No audio returned for this phrase.');
        }
      }
    } catch (err) {
      if (speakReqIdRef.current === reqId && isCurrentAudioRequest(token)) {
        setError(err.message || 'Could not play audio for this phrase.');
      }
    } finally {
      if (speakReqIdRef.current === reqId) {
        setIsSpeaking(false);
      }
    }
  }

  async function handleCopyAdapted() {
    if (!result?.adapted_text || !navigator?.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(result.adapted_text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard restrictions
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
        <div className="space-y-4 sm:space-y-5">
          <h1 className="text-[32px] leading-[1.1] font-extrabold tracking-tight text-[#1C2150] sm:text-[48px] lg:text-[54px]">
            Every city has a voice.
          </h1>
          <p className="text-base font-semibold text-[#1C2150]/85 sm:text-[18px]">
            Spin the voice globe, or tap a city.
          </p>

          {/* Featured City Chips */}
          <div className="space-y-3 pt-1">
            <h2 className="text-xl font-extrabold tracking-tight text-[#1C2150] sm:text-2xl">
              Select your city
            </h2>
            <div className="flex flex-wrap gap-2 sm:gap-2.5">
              {quickCities.map(({ place, city }) => {
                const isSelected = selectedCity?.id === city.id;
                return (
                  <button
                    key={city.id}
                    type="button"
                    onClick={() => handleSelectCity(place, city)}
                    className={`accento-chip border-2 border-[#1C2150] px-4 py-2 text-xs font-bold sm:px-5 sm:text-sm ${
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
        <div ref={composerRef} className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:gap-6">
          <div className="accento-panel bg-[#1C2150] p-4 text-[#F4F6FA] sm:p-6">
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
                Type or speak your sentence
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

            {/* 1-click sample prompts */}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SAMPLE_PROMPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  disabled={isConverting || isRecording || isTranscribing}
                  onClick={() => {
                    setText(sample);
                    if (error) setError('');
                  }}
                  className="rounded-full border border-[#8B93B8]/60 bg-[#4A5596]/40 px-3 py-1 text-left text-[11px] font-semibold text-[#F4F6FA] transition-colors hover:border-[#FF5533] hover:bg-[#FF5533] hover:text-[#1C2150] disabled:opacity-45"
                >
                  {sample}
                </button>
              ))}
            </div>

            {/* Voice input mic */}
            <div className="mt-3">
              <button
                type="button"
                disabled={isConverting || isSpeaking || isTranscribing}
                onClick={handleVoiceMicClick}
                aria-label={
                  isRecording
                    ? 'Stop voice recording'
                    : 'Record voice input for city style'
                }
                aria-pressed={isRecording}
                className={`accento-btn inline-flex w-full items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#FF5533] px-4 py-2 text-xs font-extrabold text-[#1C2150] disabled:opacity-50 sm:w-auto sm:text-sm ${
                  isRecording ? 'mic-orb-pulsing' : ''
                }`}
              >
                {isRecording ? (
                  <>
                    <Square className="h-4 w-4 fill-current" />
                    <span>
                      Stop ({recordingElapsed}s / {MAX_RECORDING_SECONDS}s)
                    </span>
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4" />
                    <span>{isTranscribing ? 'Transcribing...' : 'Voice input'}</span>
                  </>
                )}
              </button>
            </div>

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

              {(voiceOptions.length > 0 || clonedVoices.length > 0) && (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-start">
                    <label
                      htmlFor="city-change-voice"
                      className="text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/85"
                    >
                      Change Voice
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsCloneModalOpen(true)}
                      className="inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-[12px] border-2 border-[#FF5533] bg-[#FF5533] px-4 py-2 text-xs font-extrabold text-[#1C2150] shadow-[0_3px_0_#1C2150] transition-transform hover:bg-[#FF7052] active:translate-y-0.5 sm:text-sm"
                    >
                      <Mic className="h-4 w-4" />
                      <span>Clone Voice</span>
                    </button>
                  </div>
                  <select
                    id="city-change-voice"
                    value={selectedVoiceId}
                    onChange={(e) => setSelectedVoiceId(e.target.value)}
                    className="min-h-[40px] w-full min-w-0 rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-3 py-1.5 text-xs font-bold text-[#1C2150] sm:max-w-[260px]"
                  >
                    <option value="">Auto ({selectedCity.name} · {voiceGender})</option>
                    {clonedVoices.length > 0 && (
                      <optgroup label="Cloned Voices">
                        {clonedVoices.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="Accent Presets">
                      {voiceOptions.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isConverting || isRecording || isTranscribing}
                onClick={handleConvert}
                className="accento-btn inline-flex items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#FF5533] px-4 py-2.5 text-sm font-extrabold text-[#1C2150] disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                <span>{isConverting ? 'Converting...' : 'Convert'}</span>
              </button>

              <button
                type="button"
                disabled={isConverting || isSpeaking || isRecording || isTranscribing}
                onClick={handleListen}
                className="accento-btn inline-flex items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#F4F6FA] px-4 py-2.5 text-sm font-extrabold text-[#1C2150] disabled:opacity-50"
              >
                <Volume2 className="h-4 w-4" />
                <span>{isSpeaking ? 'Loading...' : 'Listen'}</span>
              </button>
            </div>

            <div className="mt-4 flex items-center gap-2 rounded-[14px] bg-[#4A5596]/40 px-3 py-2 text-xs font-semibold text-[#F4F6FA]">
              <Info className="h-4 w-4 shrink-0 text-[#FF5533]" />
              <span>
                {voiceSource === 'cloned'
                  ? 'Voice cloned via Instant Voice Cloning'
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
            {isTranscribing && (
              <LoadingBanner message="Transcribing your speech..." />
            )}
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/80">
                    {selectedCity.name} style
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyAdapted}
                      aria-label="Copy adapted text"
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[#F4F6FA]/30 bg-[#4A5596] px-3 py-1 text-xs font-bold text-[#F4F6FA] hover:bg-[#FF5533] hover:text-[#1C2150]"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                    <span className="rounded-full bg-[#FF5533] px-3 py-0.5 text-xs font-bold text-[#1C2150]">
                      Unverified local style
                    </span>
                  </div>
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
          <div>
            <h2 className="text-2xl font-extrabold text-[#1C2150]">
              All States &amp; Cities
            </h2>
            <p className="mt-0.5 text-base font-extrabold text-[#1C2150]/85 sm:text-lg">
              Select your city
            </p>
          </div>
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

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
          {[...filteredStates, ...filteredUTs].map((place) => {
            const isActive = place.status === 'active';
            const cities = place.cities || [];
            return (
              <article
                key={place.id}
                className={`accento-panel-soft border-2 border-[#1C2150] bg-[#FFFFFF] p-4 sm:p-5 ${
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

      <VoiceCloneModal
        isOpen={isCloneModalOpen}
        onClose={() => setIsCloneModalOpen(false)}
        onVoicesChange={(next) => {
          setClonedVoices(next);
          if (isSarvamClonedVoiceId(selectedVoiceId) && !next.some((v) => v.id === selectedVoiceId)) {
            setSelectedVoiceId('');
          }
        }}
        onSelectVoice={(voiceId) => setSelectedVoiceId(voiceId)}
      />
    </section>
  );
}
