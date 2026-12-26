import { useState, useEffect, useRef } from 'react';
import {
  Mic,
  Square,
  ArrowLeftRight,
  ShieldAlert,
  Volume2,
  Info,
} from 'lucide-react';
import {
  transcribeAudio,
  translateText,
  speakText,
  getLocations,
  generateCityStyle,
} from '../api.js';
import { LoadingBanner, ErrorBanner } from './StatusFeedback.jsx';

const MAX_RECORDING_SECONDS = 20;

const LANGUAGES = {
  'hi-IN': { code: 'hi-IN', label: 'Hindi', native: 'हिन्दी' },
  'en-IN': { code: 'en-IN', label: 'English', native: 'English' },
  'mr-IN': { code: 'mr-IN', label: 'Marathi', native: 'मराठी' },
  'bn-IN': { code: 'bn-IN', label: 'Bengali', native: 'বাংলা' },
  'ta-IN': { code: 'ta-IN', label: 'Tamil', native: 'தமிழ்' },
  'te-IN': { code: 'te-IN', label: 'Telugu', native: 'తెలుగు' },
  'kn-IN': { code: 'kn-IN', label: 'Kannada', native: 'ಕನ್ನಡ' },
  'ml-IN': { code: 'ml-IN', label: 'Malayalam', native: 'മലയാളം' },
  'gu-IN': { code: 'gu-IN', label: 'Gujarati', native: 'ગુજરાતી' },
  'pa-IN': { code: 'pa-IN', label: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  'od-IN': { code: 'od-IN', label: 'Odia', native: 'ଓଡ଼ିଆ' },
};

function getOptionInfo(key, cityOptions) {
  if (key && key.startsWith('city:')) {
    const cityId = key.slice(5);
    const city = cityOptions.find((c) => c.id === cityId);
    return {
      key,
      label: city ? city.name : cityId,
      native: city ? city.stateName : 'City accent',
      langCode: 'hi-IN',
      styleId: cityId,
    };
  }
  const lang = LANGUAGES[key] || LANGUAGES['hi-IN'];
  return {
    key: lang.code,
    label: lang.label,
    native: lang.native,
    langCode: lang.code,
    styleId: null,
  };
}

export default function TalkTab() {
  const [sourceLang, setSourceLang] = useState('hi-IN');
  const [targetLang, setTargetLang] = useState('mr-IN');
  const [cityOptions, setCityOptions] = useState([]);
  const [recordingSlot, setRecordingSlot] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [loadingStep, setLoadingStep] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const timerRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const activeSlotRef = useRef(null);
  const audioRef = useRef(null);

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

    return () => {
      cleanupRecorder();
      if (audioRef.current) {
        audioRef.current.pause();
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

  async function processRecording(blob, slot) {
    const spokenKey = slot === 'target' ? targetLang : sourceLang;
    const destKey = slot === 'target' ? sourceLang : targetLang;
    const fromInfo = getOptionInfo(spokenKey, cityOptions);
    const toInfo = getOptionInfo(destKey, cityOptions);
    setError('');
    setNotice('');
    setResult(null);

    try {
      setLoadingStep('Transcribing your speech...');
      const transcribeRes = await transcribeAudio({
        audioFile: blob,
        language_code: fromInfo.langCode,
      });

      const originalText = transcribeRes?.text || '';
      if (!originalText) {
        throw new Error('Could not hear any speech. Please try again.');
      }

      let translatedText = originalText;
      if (fromInfo.langCode !== toInfo.langCode) {
        setLoadingStep('Translating...');
        const translateRes = await translateText({
          text: originalText,
          source: fromInfo.langCode,
          target: toInfo.langCode,
        });
        translatedText = translateRes?.translated_text || '';
        if (!translatedText) {
          throw new Error('Translation failed. Please try again.');
        }
      }

      if (toInfo.styleId) {
        try {
          setLoadingStep(`Applying ${toInfo.label} style...`);
          const styleRes = await generateCityStyle({
            text: translatedText,
            styleId: toInfo.styleId,
          });
          if (styleRes?.adapted_text) {
            translatedText = styleRes.adapted_text;
          }
        } catch {
          // Keep standard translation if city style adaptation fails
        }
      }

      setLoadingStep('Generating voice audio...');
      const speakRes = await speakText({
        text: translatedText,
        language_code: toInfo.langCode,
        ...(toInfo.styleId ? { styleId: toInfo.styleId } : {}),
      });

      const nextResult = {
        spokenSlot: slot,
        sourceCode: spokenKey,
        targetCode: destKey,
        sourceLabel: fromInfo.label,
        targetLabel: toInfo.label,
        originalText,
        translatedText,
        audioBase64: speakRes?.audio_base64 || '',
        isSample: Boolean(transcribeRes?.is_sample || speakRes?.is_sample),
      };

      setResult(nextResult);

      if (nextResult.audioBase64) {
        await playAudioBase64(nextResult.audioBase64);
      } else if (speakRes?.message) {
        setNotice(speakRes.message);
      }
    } catch (err) {
      setError(
        err.message || 'Something went wrong while processing your recording.'
      );
    } finally {
      setLoadingStep('');
    }
  }

  async function playAudioBase64(base64) {
    if (!base64) {
      setNotice('Sample mode: connect POST /api/speak to play AI voice audio.');
      return;
    }
    try {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      const audio = new Audio(`data:audio/mp3;base64,${base64}`);
      audioRef.current = audio;
      setIsPlaying(true);
      audio.onended = () => setIsPlaying(false);
      audio.onerror = () => {
        setIsPlaying(false);
        setError('Could not play the generated audio.');
      };
      await audio.play();
    } catch {
      setIsPlaying(false);
      setError('Tap Play to hear the translated audio.');
    }
  }

  function stopRecording() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
      return;
    }

    const slot = activeSlotRef.current || 'source';
    setRecordingSlot(null);
    activeSlotRef.current = null;
    cleanupRecorder();
    processRecording(new Blob([], { type: 'audio/webm' }), slot);
  }

  async function startRecording(slot) {
    setError('');
    setNotice('');
    setElapsed(0);
    setResult(null);
    activeSlotRef.current = slot;
    chunksRef.current = [];

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError(
        'Microphone recording is not supported in this browser. Try Chrome or Safari on your phone.'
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
        const finishedSlot = activeSlotRef.current || slot;
        activeSlotRef.current = null;
        setRecordingSlot(null);
        cleanupRecorder();
        processRecording(blob, finishedSlot);
      };

      recorder.onerror = () => {
        mediaRecorderRef.current = null;
        activeSlotRef.current = null;
        setRecordingSlot(null);
        cleanupRecorder();
        setError('Recording error occurred. Please check microphone permissions.');
      };

      recorder.start();
      setRecordingSlot(slot);

      timerRef.current = setInterval(() => {
        setElapsed((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORDING_SECONDS) {
            stopRecording();
            return MAX_RECORDING_SECONDS;
          }
          return next;
        });
      }, 1000);
    } catch {
      cleanupRecorder();
      activeSlotRef.current = null;
      setRecordingSlot(null);
      setError(
        'Microphone permission denied. Allow microphone access to record speech.'
      );
    }
  }

  function handleMicClick(slot) {
    if (recordingSlot === slot) {
      stopRecording();
      return;
    }
    startRecording(slot);
  }

  function handleSwap() {
    setSourceLang(targetLang);
    setTargetLang(sourceLang);
    setError('');
  }

  function handleSourceChange(newCode) {
    if (newCode === targetLang) {
      setTargetLang(sourceLang);
    }
    setSourceLang(newCode);
    setError('');
  }

  function handleTargetChange(newCode) {
    if (newCode === sourceLang) {
      setSourceLang(targetLang);
    }
    setTargetLang(newCode);
    setError('');
  }

  const isBusy = Boolean(loadingStep);
  const sourceInfo = getOptionInfo(sourceLang, cityOptions);
  const targetInfo = getOptionInfo(targetLang, cityOptions);

  const sourceTextDisplay = result
    ? result.spokenSlot === 'source'
      ? result.originalText
      : result.translatedText
    : '';
  const targetTextDisplay = result
    ? result.spokenSlot === 'target'
      ? result.originalText
      : result.translatedText
    : '';

  return (
    <section
      id="panel-talk"
      role="tabpanel"
      aria-labelledby="tab-talk"
      className="space-y-5"
    >
      {/* Safety warning & Swap bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] px-4 py-2.5 text-sm font-semibold text-[#1C2150]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5533]" />
          <p>Verify medical, legal, and money details directly.</p>
        </div>

        <button
          type="button"
          onClick={handleSwap}
          disabled={Boolean(recordingSlot) || isBusy}
          aria-label="Swap languages"
          className="accento-btn inline-flex shrink-0 items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#FFFFFF] px-4 py-2 text-sm font-bold text-[#1C2150] disabled:opacity-50"
        >
          <ArrowLeftRight className="h-4 w-4" />
          <span>Swap Languages</span>
        </button>
      </div>

      {isBusy && <LoadingBanner message={loadingStep} />}
      <ErrorBanner message={error} onDismiss={() => setError('')} />

      {notice && (
        <div className="flex items-start gap-2 rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] px-4 py-3 text-sm font-semibold text-[#1C2150]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5533]" />
          <span>{notice}</span>
        </div>
      )}

      {/* Two halves: Navy top (rotated 180 deg on phones only), Light bottom */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Top / Speaker 1 Half (Navy) */}
        <article className="accento-panel rotate-180 bg-[#1C2150] p-6 text-[#F4F6FA] lg:rotate-0">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/75">
                Speaker 1 · You speak
              </p>
              <h2 className="text-2xl font-extrabold text-[#F4F6FA]">
                {sourceInfo.label}
              </h2>
            </div>

            <select
              id="talk-source-lang"
              aria-label="Speaker 1 language or city"
              value={sourceLang}
              disabled={Boolean(recordingSlot) || isBusy}
              onChange={(e) => handleSourceChange(e.target.value)}
              className="min-h-[44px] w-full min-w-0 rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-3 py-2 text-sm font-bold text-[#1C2150] sm:max-w-[220px]"
            >
              <optgroup label="Languages">
                {Object.values(LANGUAGES).map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label} ({lang.native})
                  </option>
                ))}
              </optgroup>
              {cityOptions.length > 0 && (
                <optgroup label="City Accents">
                  {cityOptions.map((c) => (
                    <option key={`city:${c.id}`} value={`city:${c.id}`}>
                      {c.name} ({c.stateName})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div className="mt-5 min-h-[110px] rounded-[14px] bg-[#4A5596]/40 p-4">
            <p className="text-base leading-relaxed font-semibold text-[#F4F6FA]">
              {sourceTextDisplay || 'Tap the coral orb below and speak.'}
            </p>
          </div>

          <div className="mt-6 flex flex-col items-center gap-3">
            <button
              type="button"
              disabled={Boolean(recordingSlot && recordingSlot !== 'source') || isBusy}
              onClick={() => handleMicClick('source')}
              aria-label={
                recordingSlot === 'source'
                  ? `Stop recording ${sourceInfo.label}`
                  : `Speak ${sourceInfo.label}`
              }
              className={`mic-orb-3d flex h-24 w-24 items-center justify-center rounded-full border-2 border-[#1C2150] text-[#1C2150] disabled:opacity-45 ${
                recordingSlot === 'source' || (isPlaying && result?.spokenSlot === 'target')
                  ? 'mic-orb-pulsing'
                  : ''
              }`}
            >
              {recordingSlot === 'source' ? (
                <Square className="h-8 w-8 fill-current" />
              ) : (
                <Mic className="h-9 w-9" />
              )}
            </button>

            <span className="text-sm font-bold text-[#F4F6FA]">
              {recordingSlot === 'source'
                ? `Listening ${elapsed}s / ${MAX_RECORDING_SECONDS}s — tap to stop`
                : `Tap to speak ${sourceInfo.label}`}
            </span>

            {result && result.spokenSlot === 'target' && result.audioBase64 && (
              <button
                type="button"
                disabled={isPlaying}
                onClick={() => playAudioBase64(result.audioBase64)}
                className="accento-btn inline-flex items-center gap-2 border-2 border-[#1C2150] bg-[#F4F6FA] px-4 py-2 text-xs font-bold text-[#1C2150] disabled:opacity-50"
              >
                <Volume2 className="h-4 w-4" />
                <span>{isPlaying ? 'Playing...' : 'Replay audio'}</span>
              </button>
            )}
          </div>
        </article>

        {/* Bottom / Speaker 2 Half (Light) */}
        <article className="accento-panel-soft border-2 border-[#1C2150] bg-[#FFFFFF] p-6 text-[#1C2150]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-[#1C2150]/70">
                Speaker 2 · They hear &amp; reply
              </p>
              <h2 className="text-2xl font-extrabold text-[#1C2150]">
                {targetInfo.label}
              </h2>
            </div>

            <select
              id="talk-target-lang"
              aria-label="Speaker 2 language or city"
              value={targetLang}
              disabled={Boolean(recordingSlot) || isBusy}
              onChange={(e) => handleTargetChange(e.target.value)}
              className="min-h-[44px] w-full min-w-0 rounded-[14px] border-2 border-[#1C2150] bg-[#F4F6FA] px-3 py-2 text-sm font-bold text-[#1C2150] sm:max-w-[220px]"
            >
              <optgroup label="Languages">
                {Object.values(LANGUAGES).map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label} ({lang.native})
                  </option>
                ))}
              </optgroup>
              {cityOptions.length > 0 && (
                <optgroup label="City Accents">
                  {cityOptions.map((c) => (
                    <option key={`city:${c.id}`} value={`city:${c.id}`}>
                      {c.name} ({c.stateName})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div className="mt-5 min-h-[110px] rounded-[14px] border-2 border-[#1C2150] bg-[#F4F6FA] p-4">
            <p className="text-base leading-relaxed font-semibold text-[#1C2150]">
              {targetTextDisplay || 'Translation appears here, or tap the orb to reply.'}
            </p>
          </div>

          <div className="mt-6 flex flex-col items-center gap-3">
            <button
              type="button"
              disabled={Boolean(recordingSlot && recordingSlot !== 'target') || isBusy}
              onClick={() => handleMicClick('target')}
              aria-label={
                recordingSlot === 'target'
                  ? `Stop recording ${targetInfo.label}`
                  : `Speak ${targetInfo.label}`
              }
              className={`mic-orb-3d flex h-24 w-24 items-center justify-center rounded-full border-2 border-[#1C2150] text-[#1C2150] disabled:opacity-45 ${
                recordingSlot === 'target' || (isPlaying && result?.spokenSlot === 'source')
                  ? 'mic-orb-pulsing'
                  : ''
              }`}
            >
              {recordingSlot === 'target' ? (
                <Square className="h-8 w-8 fill-current" />
              ) : (
                <Mic className="h-9 w-9" />
              )}
            </button>

            <span className="text-sm font-bold text-[#1C2150]">
              {recordingSlot === 'target'
                ? `Listening ${elapsed}s / ${MAX_RECORDING_SECONDS}s — tap to stop`
                : `Tap to speak ${targetInfo.label}`}
            </span>

            {result && result.spokenSlot === 'source' && result.audioBase64 && (
              <button
                type="button"
                disabled={isPlaying}
                onClick={() => playAudioBase64(result.audioBase64)}
                className="accento-btn inline-flex items-center gap-2 border-2 border-[#1C2150] bg-[#FF5533] px-4 py-2 text-xs font-bold text-[#1C2150] disabled:opacity-50"
              >
                <Volume2 className="h-4 w-4" />
                <span>{isPlaying ? 'Playing...' : 'Replay audio'}</span>
              </button>
            )}
          </div>
        </article>
      </div>
    </section>
  );
}
