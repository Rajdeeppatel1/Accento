import { useState, useEffect, useRef } from 'react';
import {
  Phone,
  PhoneOff,
  Mic,
  MicOff,
  Volume2,
  Send,
  Sparkles,
  Square,
  UserCheck,
  Radio,
  Trash2,
} from 'lucide-react';
import {
  getLocations,
  getVoices,
  DEFAULT_VOICE_OPTIONS,
  getDefaultVoiceForCity,
  getLanguageForCity,
  getSavedClonedVoices,
  isSarvamClonedVoiceId,
  transcribeAudio,
  sendLiveCallTurn,
  speakTextStream,
  speakText,
  playManagedAudio,
  stopActiveAudio,
} from '../api.js';
import { ErrorBanner } from './StatusFeedback.jsx';
import VoiceCloneModal from './VoiceCloneModal.jsx';

const MAX_TURN_SECONDS = 15;
const SILENCE_MS = 1500;
const SPEECH_RMS_THRESHOLD = 0.02;
const SILENCE_RMS_THRESHOLD = 0.015;
const LIVE_CALL_PACE = 1.3;
const MIN_CALL_PACE = 0.8;
const MAX_CALL_PACE = 1.6;

const CALL_LANGUAGES = [
  { code: 'hi-IN', label: 'Hindi (हिन्दी)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'mr-IN', label: 'Marathi (मराठी)' },
  { code: 'bn-IN', label: 'Bengali (বাংলা)' },
  { code: 'ta-IN', label: 'Tamil (தமிழ்)' },
  { code: 'te-IN', label: 'Telugu (తెలుగు)' },
  { code: 'kn-IN', label: 'Kannada (ಕನ್ನಡ)' },
  { code: 'ml-IN', label: 'Malayalam (മലയാളം)' },
  { code: 'gu-IN', label: 'Gujarati (ગુજરાતી)' },
  { code: 'pa-IN', label: 'Punjabi (ਪੰਜਾਬੀ)' },
  { code: 'od-IN', label: 'Odia (ଓଡ଼ିଆ)' },
];

const RELATIONSHIPS = [
  { id: 'friend', label: 'Best Friend' },
  { id: 'parent', label: 'Mom / Dad' },
  { id: 'partner', label: 'Partner' },
  { id: 'sibling', label: 'Sibling' },
  { id: 'elder', label: 'Elder / Mentor' },
  { id: 'custom', label: 'Custom' },
];

const TALKING_WAYS = [
  { id: 'warm', label: 'Warm & Caring', hint: 'Affectionate, close, checking in' },
  { id: 'casual', label: 'Casual Friend', hint: 'Relaxed everyday yaar banter' },
  { id: 'playful', label: 'Playful & Funny', hint: 'Witty, teasing, upbeat mood' },
  { id: 'respectful', label: 'Respectful Elder', hint: 'Polite, gentle, thoughtful' },
  { id: 'supportive', label: 'Calm & Supportive', hint: 'Reassuring & comforting' },
  { id: 'motivational', label: 'Motivational', hint: 'Energetic & uplifting' },
];

function playRingbackPulse(durationMs = 1150) {
  return new Promise((resolve) => {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      setTimeout(resolve, 600);
      return;
    }
    let ctx;
    try {
      ctx = new AudioCtx();
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      osc1.type = 'sine';
      osc2.type = 'sine';
      osc1.frequency.value = 440;
      osc2.frequency.value = 480;

      const now = ctx.currentTime;
      const secs = durationMs / 1000;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.04, now + 0.04);
      gain.gain.setValueAtTime(0.04, now + secs - 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + secs);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);
      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + secs);
      osc2.stop(now + secs);
      setTimeout(() => {
        ctx.close().catch(() => {});
        resolve();
      }, durationMs);
    } catch {
      ctx?.close().catch(() => {});
      resolve();
    }
  });
}

function formatDuration(totalSeconds) {
  const mins = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const secs = String(totalSeconds % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export default function LiveCallTab() {
  // Setup state
  const [personaName, setPersonaName] = useState('');
  const [relationship, setRelationship] = useState('friend');
  const [cityOptions, setCityOptions] = useState([]);
  const [selectedCityId, setSelectedCityId] = useState('bhopal');
  const [languageCode, setLanguageCode] = useState('hi-IN');
  const [talkingWay, setTalkingWay] = useState('warm');
  const [customNote, setCustomNote] = useState('');
  const [voiceGender, setVoiceGender] = useState('male');
  const [voiceOptions, setVoiceOptions] = useState(DEFAULT_VOICE_OPTIONS);
  const [clonedVoices, setClonedVoices] = useState(() => getSavedClonedVoices());
  const [selectedVoiceId, setSelectedVoiceId] = useState('');
  const [voicePace, setVoicePace] = useState(LIVE_CALL_PACE);
  const [isCloneModalOpen, setIsCloneModalOpen] = useState(false);

  // Active call state
  const [isCallActive, setIsCallActive] = useState(false);
  const [callState, setCallState] = useState('idle'); // 'idle' | 'ringing' | 'listening' | 'thinking' | 'speaking'
  const [micLevel, setMicLevel] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [isMuted, setIsMuted] = useState(false);
  const [handsFree, setHandsFree] = useState(true);
  const [callSeconds, setCallSeconds] = useState(0);
  const [turnSeconds, setTurnSeconds] = useState(0);
  const [typedInput, setTypedInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [error, setError] = useState('');

  const callActiveRef = useRef(false);
  const callStateRef = useRef('idle');
  const isMutedRef = useRef(false);
  const handsFreeRef = useRef(true);
  const voicePaceRef = useRef(LIVE_CALL_PACE);
  const messagesRef = useRef([]);
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const turnTimerRef = useRef(null);
  const callTimerRef = useRef(null);
  const vadRafRef = useRef(0);
  const audioCtxRef = useRef(null);
  const heardSpeechRef = useRef(false);
  const cancelTurnRef = useRef(false);
  const audioUrlsRef = useRef([]);
  const transcriptEndRef = useRef(null);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    handsFreeRef.current = handsFree;
  }, [handsFree]);

  useEffect(() => {
    voicePaceRef.current = voicePace;
  }, [voicePace]);

  useEffect(() => {
    messagesRef.current = messages;
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    getLocations()
      .then((data) => {
        const list = [];
        for (const place of [...(data.states || []), ...(data.union_territories || [])]) {
          for (const city of place.cities || []) {
            if (city.status === 'active') {
              list.push({ id: city.id, name: city.name, stateName: place.name });
            }
          }
        }
        list.sort((a, b) => a.name.localeCompare(b.name));
        setCityOptions(list);
      })
      .catch(() => {});

    getVoices()
      .then((data) => {
        if (Array.isArray(data?.voices) && data.voices.length > 0) {
          setVoiceOptions(data.voices);
        }
      })
      .catch(() => {});

    return () => {
      teardownCall();
    };
  }, []);

  function revokeAllAudioUrls() {
    for (const url of audioUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    audioUrlsRef.current = [];
  }

  function stopTurnMonitors() {
    if (turnTimerRef.current) {
      clearInterval(turnTimerRef.current);
      turnTimerRef.current = null;
    }
    if (vadRafRef.current) {
      cancelAnimationFrame(vadRafRef.current);
      vadRafRef.current = 0;
    }
  }

  function stopMicStream() {
    stopTurnMonitors();
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }

  function teardownCall({ preserveAudioUrls = false } = {}) {
    callActiveRef.current = false;
    cancelTurnRef.current = true;
    if (callTimerRef.current) {
      clearInterval(callTimerRef.current);
      callTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    stopMicStream();
    stopActiveAudio();
    if (!preserveAudioUrls) {
      revokeAllAudioUrls();
    }
  }

  async function ensureMicStream() {
    if (streamRef.current && streamRef.current.active) {
      return streamRef.current;
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      throw new Error('Microphone recording is not supported in this browser. Type your message below instead.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    streamRef.current = stream;
    return stream;
  }

  function stopCurrentRecording({ discard = false } = {}) {
    if (discard) {
      cancelTurnRef.current = true;
    }
    stopTurnMonitors();
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else if (discard) {
      setCallState('idle');
      setStatusLabel('');
    }
  }

  async function startListeningTurn() {
    if (!callActiveRef.current || isMutedRef.current) {
      setCallState('idle');
      setStatusLabel(isMutedRef.current ? 'Microphone muted' : 'Tap mic to speak');
      return;
    }

    setError('');
    cancelTurnRef.current = false;
    heardSpeechRef.current = false;
    setTurnSeconds(0);

    try {
      const stream = await ensureMicStream();
      if (!callActiveRef.current) return;

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        stopTurnMonitors();
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        mediaRecorderRef.current = null;

        if (!callActiveRef.current || cancelTurnRef.current) {
          if (callStateRef.current === 'listening') {
            setCallState('idle');
          }
          return;
        }
        if (handsFreeRef.current && !heardSpeechRef.current && blob.size < 4000) {
          setCallState('idle');
          setStatusLabel('No speech heard — tap mic to talk');
          return;
        }
        processVoiceTurn(blob);
      };

      recorder.onerror = () => {
        stopTurnMonitors();
        mediaRecorderRef.current = null;
        setCallState('idle');
        setError('Microphone error. Tap mic or type below.');
      };

      recorder.start();
      setCallState('listening');
      setStatusLabel(
        handsFreeRef.current ? 'Listening... (auto-sends when you pause)' : 'Listening... tap Send Turn when done'
      );

      turnTimerRef.current = setInterval(() => {
        setTurnSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_TURN_SECONDS) {
            stopCurrentRecording({ discard: !heardSpeechRef.current && handsFreeRef.current });
            if (!heardSpeechRef.current && handsFreeRef.current) {
              setStatusLabel('No speech heard — tap mic to talk');
            }
            return MAX_TURN_SECONDS;
          }
          return next;
        });
      }, 1000);

      // Lightweight Web Audio RMS silence detector for hands-free turns
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (handsFreeRef.current && AudioCtx) {
        if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        let silenceStart = 0;
        let speechFrames = 0;

        const monitor = () => {
          if (!callActiveRef.current || mediaRecorderRef.current !== recorder || recorder.state !== 'recording') {
            source.disconnect();
            return;
          }
          analyser.getFloatTimeDomainData(samples);
          let sum = 0;
          for (let i = 0; i < samples.length; i += 1) {
            sum += samples[i] * samples[i];
          }
          const rms = Math.sqrt(sum / samples.length);
          const now = performance.now();

          if (rms > SPEECH_RMS_THRESHOLD) {
            speechFrames += 1;
            if (speechFrames >= 3) {
              heardSpeechRef.current = true;
            }
            silenceStart = 0;
          } else if (heardSpeechRef.current && rms < SILENCE_RMS_THRESHOLD) {
            if (!silenceStart) {
              silenceStart = now;
            } else if (now - silenceStart >= SILENCE_MS) {
              source.disconnect();
              setMicLevel(0);
              stopCurrentRecording({ discard: false });
              return;
            }
          }
          setMicLevel(Math.min(1, rms * 14));
          vadRafRef.current = requestAnimationFrame(monitor);
        };
        vadRafRef.current = requestAnimationFrame(monitor);
      }
    } catch (err) {
      setCallState('idle');
      setError(err.message || 'Microphone unavailable. You can type below during the call.');
    }
  }

  async function processVoiceTurn(blob) {
    if (!blob || blob.size === 0 || !callActiveRef.current) {
      setCallState('idle');
      return;
    }
    setCallState('thinking');
    setStatusLabel('Listening to what you said...');
    try {
      const data = await transcribeAudio({
        audioFile: blob,
        language_code: 'auto',
      });
      const spoken = (data?.text || '').trim();
      if (!spoken) {
        setCallState('idle');
        setStatusLabel('Didn’t catch that — tap mic to speak');
        return;
      }
      await submitUserTextTurn(spoken);
    } catch (err) {
      setCallState('idle');
      setStatusLabel('');
      setError(err.message || 'Could not transcribe your voice.');
    }
  }

  async function speakAndPlayReply(replyText) {
    if (!callActiveRef.current) return;
    setStatusLabel(`Generating ${personaName.trim() || 'caller'}’s voice...`);
    const speakPayload = {
      text: replyText,
      language_code: languageCode,
      ...(selectedCityId ? { styleId: selectedCityId } : {}),
      voiceGender,
      ...(selectedVoiceId ? { voiceId: selectedVoiceId } : {}),
      pace: voicePaceRef.current,
    };

    let audioSrc = '';
    let voiceSource = isSarvamClonedVoiceId(selectedVoiceId) ? 'cloned' : 'ai';

    try {
      const streamRes = await speakTextStream(speakPayload);
      audioUrlsRef.current.push(streamRes.audioUrl);
      audioSrc = streamRes.audioUrl;
      voiceSource =
        streamRes.voice_source === 'cloned' || isSarvamClonedVoiceId(selectedVoiceId)
          ? 'cloned'
          : 'ai';
    } catch (streamErr) {
      if (isSarvamClonedVoiceId(selectedVoiceId)) {
        throw streamErr;
      }
      const jsonRes = await speakText(speakPayload);
      if (jsonRes?.audio_base64) {
        audioSrc = `data:audio/mp3;base64,${jsonRes.audio_base64}`;
        voiceSource = jsonRes.voice_source === 'cloned' ? 'cloned' : 'ai';
      }
    }

    if (!callActiveRef.current) return;
    const msgId = `${Date.now()}-a`;
    setMessages((prev) => [
      ...prev,
      { id: msgId, role: 'assistant', text: replyText, audioSrc, voiceSource },
    ]);

    if (audioSrc) {
      await playReplyAudio(audioSrc, voiceSource);
    } else {
      setCallState('idle');
      setStatusLabel('Tap mic to talk');
    }
  }

  async function submitUserTextTurn(rawText) {
    const clean = rawText.trim();
    if (!clean || !callActiveRef.current) return;

    const historySnapshot = messagesRef.current
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.text }));

    setMessages((prev) => [...prev, { id: `${Date.now()}-u`, role: 'user', text: clean }]);
    setCallState('thinking');
    setMicLevel(0);
    setStatusLabel(`${personaName.trim() || 'Caller'} is thinking...`);

    try {
      const replyRes = await sendLiveCallTurn({
        message: clean,
        history: historySnapshot,
        personaName: personaName.trim() || 'Dost',
        styleId: selectedCityId || undefined,
        languageCode,
        talkingWay,
        relationship,
        customNote: customNote.trim() || undefined,
      });

      if (!callActiveRef.current) return;
      const replyText = (replyRes?.reply_text || '').trim();
      if (!replyText) throw new Error('Empty reply received.');

      await speakAndPlayReply(replyText);
    } catch (err) {
      if (!callActiveRef.current) return;
      setCallState('idle');
      setStatusLabel('');
      setError(err.message || 'Live call turn failed.');
    }
  }

  async function playReplyAudio(src, voiceSource = 'ai') {
    if (!src) return;
    setCallState('speaking');
    setStatusLabel(
      voiceSource === 'cloned'
        ? `${personaName.trim() || 'Caller'} is speaking (cloned voice)...`
        : `${personaName.trim() || 'Caller'} is speaking...`
    );
    try {
      await playManagedAudio(src, {
        onEnded: () => {
          if (!callActiveRef.current) return;
          if (handsFreeRef.current && !isMutedRef.current) {
            startListeningTurn();
          } else {
            setCallState('idle');
            setStatusLabel('Tap mic to speak');
          }
        },
        onError: () => {
          if (!callActiveRef.current) return;
          setCallState('idle');
          setError('Could not play voice audio.');
        },
      });
    } catch {
      if (!callActiveRef.current) return;
      setCallState('idle');
      setStatusLabel('Tap Replay on the message or tap mic to speak');
    }
  }

  async function handleStartCall() {
    setError('');
    revokeAllAudioUrls();
    setMessages([]);
    setCallSeconds(0);
    setTurnSeconds(0);
    setMicLevel(0);
    setIsMuted(false);
    isMutedRef.current = false;
    callActiveRef.current = true;
    setIsCallActive(true);
    setCallState('ringing');
    setStatusLabel(`Calling ${personaName.trim() || 'Dost'}...`);

    callTimerRef.current = setInterval(() => {
      setCallSeconds((prev) => prev + 1);
    }, 1000);

    try {
      const micPromise = ensureMicStream().catch(() => null);
      const openingPromise = sendLiveCallTurn({
        message: '__OPENING_CALL__',
        history: [],
        personaName: personaName.trim() || 'Dost',
        styleId: selectedCityId || undefined,
        languageCode,
        talkingWay,
        relationship,
        customNote: customNote.trim() || undefined,
        isOpening: true,
      });

      const [, , replyRes] = await Promise.all([
        playRingbackPulse(1150),
        micPromise,
        openingPromise,
      ]);

      if (!callActiveRef.current) return;
      const greeting = (replyRes?.reply_text || '').trim();
      if (greeting) {
        await speakAndPlayReply(greeting);
        return;
      }
    } catch {
      // Fall straight into listening if opening greeting fails
    }

    if (callActiveRef.current) {
      await startListeningTurn();
    }
  }

  function handleEndCall() {
    teardownCall({ preserveAudioUrls: true });
    setIsCallActive(false);
    setCallState('idle');
    setStatusLabel('');
  }

  function handleClearLastCall() {
    stopActiveAudio();
    revokeAllAudioUrls();
    setMessages([]);
  }

  function handleToggleMute() {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    isMutedRef.current = nextMuted;
    if (nextMuted && callState === 'listening') {
      stopCurrentRecording({ discard: true });
      setStatusLabel('Microphone muted');
    } else if (!nextMuted && callState === 'idle' && isCallActive) {
      startListeningTurn();
    }
  }

  function handleInterruptPlayback() {
    stopActiveAudio();
    if (callActiveRef.current && !isMutedRef.current) {
      startListeningTurn();
    } else {
      setCallState('idle');
      setStatusLabel('Tap mic to speak');
    }
  }

  function handleTypedSubmit(e) {
    e.preventDefault();
    const clean = typedInput.trim();
    if (!clean || callState === 'thinking') return;
    if (callState === 'listening') {
      stopCurrentRecording({ discard: true });
    }
    if (callState === 'speaking') {
      stopActiveAudio();
    }
    setTypedInput('');
    submitUserTextTurn(clean);
  }

  const activeCity = cityOptions.find((c) => c.id === selectedCityId);
  const activeWay = TALKING_WAYS.find((w) => w.id === talkingWay) || TALKING_WAYS[0];
  const activeVoiceLabel = isSarvamClonedVoiceId(selectedVoiceId)
    ? clonedVoices.find((v) => v.id === selectedVoiceId)?.label || 'Cloned Voice'
    : voiceOptions.find((v) => v.id === selectedVoiceId)?.label ||
      `Auto (${activeCity?.name || 'Regional'} · ${voiceGender})`;

  return (
    <section
      id="panel-live-call"
      role="tabpanel"
      aria-labelledby="tab-live-call"
      className="space-y-6"
    >
      <div className="accento-panel border-2 border-[#1C2150] bg-[#FFFFFF] p-5 sm:p-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1
              className="inline-flex items-center gap-2.5 text-2xl font-extrabold text-[#1C2150] sm:text-3xl"
              style={{ fontFamily: 'var(--font-heading)' }}
            >
              <span>Live Call</span>
              <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-85" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
              </span>
            </h1>
            <p className="mt-1 text-sm font-medium text-[#1C2150]/80">
              Select or upload someone’s voice, pick their city accent and talking style, and have a live back-and-forth call anytime.
            </p>
          </div>
          {isCallActive && (
            <span className="inline-flex items-center gap-2 self-start rounded-full border-2 border-[#1C2150] bg-[#22C55E]/20 px-3.5 py-1.5 text-xs font-extrabold text-[#1C2150]">
              <Radio className="h-3.5 w-3.5 animate-pulse text-[#15803D]" />
              <span>LIVE · {formatDuration(callSeconds)}</span>
            </span>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      {!isCallActive ? (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Who & Voice */}
          <div className="accento-panel border-2 border-[#1C2150] bg-[#1C2150] p-5 text-[#F4F6FA] sm:p-6 lg:col-span-6">
            <h2
              className="text-lg font-extrabold text-[#F4F6FA]"
              style={{ fontFamily: 'var(--font-heading)' }}
            >
              1. Who are you calling?
            </h2>

            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="live-call-name"
                  className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/85"
                >
                  Person’s Name / Role
                </label>
                <input
                  id="live-call-name"
                  type="text"
                  maxLength={60}
                  value={personaName}
                  onChange={(e) => setPersonaName(e.target.value)}
                  placeholder="Enter a person's name you want to talk to"
                  className="w-full rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-3.5 py-2.5 text-sm font-bold text-[#1C2150] placeholder:text-[#8B93B8]"
                />
              </div>

              <div className="space-y-2.5 rounded-[14px] bg-[#4A5596]/45 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide text-[#F4F6FA]">
                    Person’s Voice
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsCloneModalOpen(true)}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-[12px] border-2 border-[#FF5533] bg-[#FF5533] px-3.5 py-1.5 text-xs font-extrabold text-[#1C2150] shadow-[0_3px_0_#1C2150] transition-transform hover:bg-[#FF7052] active:translate-y-0.5 sm:text-sm"
                  >
                    <Mic className="h-4 w-4" />
                    <span>Clone / Upload Voice</span>
                  </button>
                </div>

                <select
                  id="live-call-voice"
                  aria-label="Select person's voice"
                  value={selectedVoiceId}
                  onChange={(e) => setSelectedVoiceId(e.target.value)}
                  className="min-h-[42px] w-full rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-3 py-2 text-xs font-bold text-[#1C2150]"
                >
                  <option value="">
                    Auto ({activeCity?.name || 'Regional'} · {voiceGender})
                  </option>
                  {clonedVoices.length > 0 && (
                    <optgroup label="Uploaded / Cloned Voices">
                      {clonedVoices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Built-in Voice Presets">
                    {voiceOptions.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </optgroup>
                </select>

                {!selectedVoiceId && (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] font-semibold text-[#F4F6FA]/80">
                      Default voice gender
                    </span>
                    <div className="inline-flex gap-1.5">
                      {['female', 'male'].map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setVoiceGender(g)}
                          className={`rounded-[10px] px-3 py-1 text-xs font-bold capitalize ${
                            voiceGender === g
                              ? 'bg-[#FF5533] text-[#1C2150]'
                              : 'bg-[#1C2150] text-[#F4F6FA] hover:bg-[#4A5596]'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="live-call-city"
                    className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/85"
                  >
                    City Accent
                  </label>
                  <select
                    id="live-call-city"
                    value={selectedCityId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedCityId(nextId);
                      setLanguageCode(nextId ? getLanguageForCity(nextId) : 'hi-IN');
                      if (!isSarvamClonedVoiceId(selectedVoiceId)) {
                        setSelectedVoiceId(nextId ? getDefaultVoiceForCity(nextId) : '');
                      }
                    }}
                    className="min-h-[42px] w-full rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-3 py-2 text-xs font-bold text-[#1C2150]"
                  >
                    <option value="">General (Standard Accent)</option>
                    {cityOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.stateName})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="live-call-lang"
                    className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/85"
                  >
                    Language
                  </label>
                  <select
                    id="live-call-lang"
                    value={languageCode}
                    onChange={(e) => setLanguageCode(e.target.value)}
                    className="min-h-[42px] w-full rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-3 py-2 text-xs font-bold text-[#1C2150]"
                  >
                    {CALL_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Voice Speed / Pace Slider */}
              <div className="rounded-[14px] bg-[#4A5596]/45 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="live-call-pace"
                    className="text-xs font-bold uppercase tracking-wide text-[#F4F6FA]"
                  >
                    Talking Speed
                  </label>
                  <span className="rounded-full bg-[#FF5533] px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-[#1C2150]">
                    {voicePace.toFixed(1)}x
                  </span>
                </div>
                <input
                  id="live-call-pace"
                  type="range"
                  min={MIN_CALL_PACE}
                  max={MAX_CALL_PACE}
                  step={0.1}
                  value={voicePace}
                  onChange={(e) => setVoicePace(parseFloat(e.target.value))}
                  className="mt-2 w-full accent-[#FF5533]"
                />
                <div className="mt-1 flex justify-between text-[10px] font-semibold text-[#F4F6FA]/75">
                  <span>0.8x Calm</span>
                  <span>1.3x Natural Fast</span>
                  <span>1.6x Rapid</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Talking Way & Start */}
          <div className="accento-panel-soft flex flex-col justify-between border-2 border-[#1C2150] bg-[#FFFFFF] p-5 text-[#1C2150] sm:p-6 lg:col-span-6">
            <div className="space-y-4">
              <div className="space-y-2">
                <span className="block text-xs font-bold uppercase tracking-wide text-[#1C2150]/80">
                  Relationship
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {RELATIONSHIPS.map((rel) => {
                    const active = relationship === rel.id;
                    return (
                      <button
                        key={rel.id}
                        type="button"
                        onClick={() => setRelationship(rel.id)}
                        className={`rounded-full border-2 border-[#1C2150] px-3 py-1 text-xs font-bold transition-colors ${
                          active
                            ? 'bg-[#1C2150] text-[#F4F6FA]'
                            : 'bg-[#F4F6FA] text-[#1C2150] hover:bg-[#1C2150]/10'
                        }`}
                      >
                        {rel.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <h2
                className="text-lg font-extrabold text-[#1C2150]"
                style={{ fontFamily: 'var(--font-heading)' }}
              >
                2. Talking Way &amp; Vibe
              </h2>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {TALKING_WAYS.map((way) => {
                  const active = talkingWay === way.id;
                  return (
                    <button
                      key={way.id}
                      type="button"
                      onClick={() => setTalkingWay(way.id)}
                      className={`rounded-[14px] border-2 border-[#1C2150] p-2.5 text-left transition-colors ${
                        active
                          ? 'bg-[#FF5533] text-[#1C2150]'
                          : 'bg-[#F4F6FA] text-[#1C2150] hover:bg-[#1C2150]/5'
                      }`}
                    >
                      <p className="text-xs font-extrabold">{way.label}</p>
                      <p className="mt-0.5 text-[11px] font-medium opacity-80">{way.hint}</p>
                    </button>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor="live-call-note"
                  className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-[#1C2150]/80"
                >
                  How do they talk? (Optional)
                </label>
                <textarea
                  id="live-call-note"
                  rows={2}
                  maxLength={300}
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  placeholder="e.g. Calls me beta, asks if I had food, laughs easily, speaks softly"
                  className="w-full rounded-[14px] border-2 border-[#1C2150] bg-[#F4F6FA] px-3 py-2 text-sm font-medium text-[#1C2150]"
                />
              </div>
            </div>

            <div className="mt-5 space-y-3 border-t-2 border-[#1C2150]/10 pt-4">
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#1C2150]/80">
                <UserCheck className="h-4 w-4 text-[#FF5533]" />
                <span>
                  Ready: {personaName.trim() || 'Dost'} · {activeCity?.name || 'General'} · {activeWay.label} · {activeVoiceLabel}
                </span>
              </div>

              <button
                type="button"
                onClick={handleStartCall}
                className="accento-btn inline-flex w-full items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#FF5533] px-5 py-3 text-base font-extrabold text-[#1C2150]"
              >
                <Phone className="h-5 w-5" />
                <span>Start Live Call</span>
              </button>

              <p className="text-center text-[11px] font-semibold text-[#1C2150]/65">
                Simulated AI voice call — upload or clone voices only with the person’s permission.
              </p>
            </div>
          </div>

          {messages.length > 0 && (
            <div className="accento-panel-soft border-2 border-[#1C2150] bg-[#FFFFFF] p-5 text-[#1C2150] sm:p-6 lg:col-span-12">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3
                    className="text-base font-extrabold text-[#1C2150]"
                    style={{ fontFamily: 'var(--font-heading)' }}
                  >
                    Last Call Transcript ({personaName.trim() || 'Caller'})
                  </h3>
                  <p className="text-xs font-medium text-[#1C2150]/70">
                    Review or replay your most recent call before starting a new one.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleClearLastCall}
                  className="accento-btn inline-flex items-center gap-1.5 border-2 border-[#1C2150] bg-[#F4F6FA] px-3 py-1.5 text-xs font-extrabold text-[#1C2150]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear</span>
                </button>
              </div>

              <div className="mt-4 max-h-[280px] space-y-3 overflow-y-auto rounded-[14px] border-2 border-[#1C2150]/15 bg-[#F4F6FA] p-3.5">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <span className="mb-1 text-[10px] font-extrabold uppercase tracking-wide text-[#1C2150]/60">
                      {msg.role === 'user' ? 'You' : personaName.trim() || 'Caller'}
                    </span>
                    <div
                      className={`max-w-[90%] rounded-[14px] border-2 border-[#1C2150] px-3.5 py-2 text-sm font-semibold sm:max-w-[80%] ${
                        msg.role === 'user'
                          ? 'bg-[#FF5533] text-[#1C2150]'
                          : 'bg-[#FFFFFF] text-[#1C2150]'
                      }`}
                    >
                      <p className="break-words">{msg.text}</p>
                      {msg.role === 'assistant' && msg.audioSrc && (
                        <button
                          type="button"
                          onClick={() => playReplyAudio(msg.audioSrc, msg.voiceSource)}
                          className="mt-1.5 inline-flex items-center gap-1 rounded-[8px] bg-[#1C2150] px-2 py-0.5 text-[11px] font-bold text-[#F4F6FA]"
                        >
                          <Volume2 className="h-3 w-3" />
                          <span>Replay</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Active Phone Console */}
          <div className="accento-panel flex flex-col justify-between border-2 border-[#1C2150] bg-[#1C2150] p-4 text-[#F4F6FA] sm:p-7 lg:col-span-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-[#FF5533]">
                  On Call With
                </p>
                <h2
                  className="truncate text-2xl font-extrabold text-[#F4F6FA]"
                  style={{ fontFamily: 'var(--font-heading)' }}
                >
                  {personaName.trim() || 'Dost'}
                </h2>
                <p className="mt-1 text-xs font-semibold text-[#F4F6FA]/75">
                  {activeCity?.name || 'General'} · {activeWay.label}
                </p>
                <p className="mt-0.5 truncate text-[11px] font-semibold text-[#F4F6FA]/60">
                  Voice: {activeVoiceLabel}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[12px] bg-[#4A5596]/50 px-2.5 py-1.5 text-[11px] font-bold">
                  <input
                    type="checkbox"
                    checked={handsFree}
                    onChange={(e) => setHandsFree(e.target.checked)}
                    className="accent-[#FF5533]"
                  />
                  <span>Hands-free</span>
                </label>
                <div className="inline-flex items-center gap-1.5 rounded-[12px] bg-[#4A5596]/50 px-2.5 py-1 text-[11px] font-bold">
                  <label htmlFor="active-call-pace">Talking Speed</label>
                  <select
                    id="active-call-pace"
                    value={voicePace.toFixed(1)}
                    onChange={(e) => setVoicePace(parseFloat(e.target.value))}
                    className="rounded-[8px] bg-[#F4F6FA] px-1.5 py-0.5 text-[11px] font-extrabold text-[#1C2150]"
                  >
                    {['0.8', '0.9', '1.0', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6'].map((p) => (
                      <option key={p} value={p}>
                        {p}x
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Center Call Orb */}
            <div className="my-8 flex flex-col items-center gap-3">
              <button
                type="button"
                disabled={callState === 'thinking' || callState === 'ringing'}
                onClick={() => {
                  if (callState === 'listening') {
                    stopCurrentRecording({ discard: false });
                  } else if (callState === 'speaking') {
                    handleInterruptPlayback();
                  } else if (callState === 'idle') {
                    if (isMuted) setIsMuted(false);
                    isMutedRef.current = false;
                    startListeningTurn();
                  }
                }}
                aria-label="Live call microphone control"
                className={`mic-orb-3d flex h-28 w-28 items-center justify-center rounded-full border-2 border-[#1C2150] text-[#1C2150] transition-transform ${
                  callState === 'listening'
                    ? 'mic-orb-pulsing scale-105'
                    : callState === 'speaking'
                      ? 'animate-pulse bg-[#22C55E]'
                      : callState === 'ringing'
                        ? 'animate-bounce bg-[#FF5533]'
                        : callState === 'thinking'
                          ? 'opacity-70'
                          : ''
                }`}
              >
                {callState === 'ringing' ? (
                  <Phone className="h-10 w-10 animate-pulse" />
                ) : callState === 'listening' ? (
                  <Square className="h-9 w-9 fill-current" />
                ) : callState === 'speaking' ? (
                  <Volume2 className="h-10 w-10" />
                ) : callState === 'thinking' ? (
                  <Sparkles className="h-10 w-10 animate-spin" />
                ) : (
                  <Mic className="h-10 w-10" />
                )}
              </button>

              {(callState === 'listening' || callState === 'speaking') && (
                <div className="flex h-6 items-end gap-1" aria-hidden="true">
                  {[0.55, 0.9, 1, 0.8, 0.5].map((weight, idx) => {
                    const level =
                      callState === 'listening'
                        ? Math.max(0.2, Math.min(1, micLevel * weight + 0.15))
                        : 0.35 + ((idx % 3) * 0.25);
                    return (
                      <span
                        key={idx}
                        style={{ height: `${Math.round(level * 22)}px` }}
                        className={`w-1.5 rounded-full transition-all duration-75 ${
                          callState === 'speaking'
                            ? 'animate-pulse bg-[#22C55E]'
                            : 'bg-[#FF5533]'
                        }`}
                      />
                    );
                  })}
                </div>
              )}

              <p className="text-center text-sm font-bold text-[#F4F6FA]">
                {statusLabel || 'Tap orb to speak'}
              </p>
              {callState === 'listening' && (
                <span className="rounded-full bg-[#4A5596]/60 px-3 py-0.5 text-xs font-bold">
                  {turnSeconds}s / {MAX_TURN_SECONDS}s — tap orb to send now
                </span>
              )}
              {callState === 'speaking' && (
                <span className="text-xs font-semibold text-[#F4F6FA]/70">
                  Tap orb to interrupt and speak
                </span>
              )}
            </div>

            {/* Bottom Call Controls */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleToggleMute}
                className={`accento-btn inline-flex items-center justify-center gap-2 border-2 border-[#1C2150] px-4 py-2.5 text-sm font-extrabold ${
                  isMuted
                    ? 'bg-[#F4F6FA] text-[#1C2150]'
                    : 'bg-[#4A5596] text-[#F4F6FA]'
                }`}
              >
                {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                <span>{isMuted ? 'Unmute' : 'Mute'}</span>
              </button>

              <button
                type="button"
                onClick={handleEndCall}
                className="accento-btn inline-flex items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#EF4444] px-4 py-2.5 text-sm font-extrabold text-[#FFFFFF]"
              >
                <PhoneOff className="h-4 w-4" />
                <span>End Call</span>
              </button>
            </div>
          </div>

          {/* Right: Live Transcript + Type Input */}
          <div className="accento-panel-soft flex min-h-[340px] flex-col justify-between border-2 border-[#1C2150] bg-[#FFFFFF] p-4 text-[#1C2150] sm:min-h-[420px] sm:p-6 lg:col-span-7">
            <div>
              <h3
                className="text-base font-extrabold text-[#1C2150]"
                style={{ fontFamily: 'var(--font-heading)' }}
              >
                Live Conversation
              </h3>
              <p className="text-xs font-medium text-[#1C2150]/70">
                Speak naturally or type a message below.
              </p>
            </div>

            <div className="my-4 flex-1 space-y-3 overflow-y-auto rounded-[14px] border-2 border-[#1C2150]/15 bg-[#F4F6FA] p-3.5 max-h-[340px]">
              {messages.length === 0 ? (
                <p className="py-12 text-center text-sm font-semibold text-[#1C2150]/55">
                  Say “Hello” or type below to start talking with {personaName.trim() || 'them'}...
                </p>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <span className="mb-1 text-[10px] font-extrabold uppercase tracking-wide text-[#1C2150]/60">
                      {msg.role === 'user' ? 'You' : personaName.trim() || 'Caller'}
                    </span>
                    <div
                      className={`max-w-[85%] rounded-[14px] border-2 border-[#1C2150] px-3.5 py-2 text-sm font-semibold ${
                        msg.role === 'user'
                          ? 'bg-[#FF5533] text-[#1C2150]'
                          : 'bg-[#FFFFFF] text-[#1C2150]'
                      }`}
                    >
                      <p className="break-words">{msg.text}</p>
                      {msg.role === 'assistant' && msg.audioSrc && (
                        <button
                          type="button"
                          onClick={() => playReplyAudio(msg.audioSrc, msg.voiceSource)}
                          className="mt-1.5 inline-flex items-center gap-1 rounded-[8px] bg-[#1C2150] px-2 py-0.5 text-[11px] font-bold text-[#F4F6FA]"
                        >
                          <Volume2 className="h-3 w-3" />
                          <span>Replay</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
              <div ref={transcriptEndRef} />
            </div>

            <form onSubmit={handleTypedSubmit} className="flex gap-2">
              <input
                type="text"
                maxLength={500}
                value={typedInput}
                disabled={callState === 'thinking'}
                onChange={(e) => setTypedInput(e.target.value)}
                placeholder={`Type to ${personaName.trim() || 'them'}...`}
                className="min-w-0 flex-1 rounded-[14px] border-2 border-[#1C2150] bg-[#F4F6FA] px-3.5 py-2 text-sm font-semibold text-[#1C2150]"
              />
              <button
                type="submit"
                disabled={!typedInput.trim() || callState === 'thinking'}
                className="accento-btn inline-flex items-center gap-1.5 border-2 border-[#1C2150] bg-[#FF5533] px-4 py-2 text-sm font-extrabold text-[#1C2150] disabled:opacity-45"
              >
                <Send className="h-4 w-4" />
                <span>Send</span>
              </button>
            </form>
          </div>
        </div>
      )}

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
