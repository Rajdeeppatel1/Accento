import { useState, useEffect, useRef } from 'react';
import {
  Mic,
  Square,
  ArrowLeftRight,
  Volume2,
  Info,
  Send,
  Copy,
  Check,
  X,
} from 'lucide-react';
import {
  transcribeAudio,
  translateText,
  speakText,
  speakTextStream,
  getLocations,
  getVoices,
  DEFAULT_VOICE_OPTIONS,
  getDefaultVoiceForCity,
  getLanguageForCity,
  generateCityStyle,
  getSavedClonedVoices,
  isSarvamClonedVoiceId,
  stopActiveAudio,
  playManagedAudio,
} from '../api.js';
import { LoadingBanner, ErrorBanner } from './StatusFeedback.jsx';
import VoiceCloneModal from './VoiceCloneModal.jsx';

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
      langCode: getLanguageForCity(cityId),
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
  const [voiceOptions, setVoiceOptions] = useState(DEFAULT_VOICE_OPTIONS);
  const [clonedVoices, setClonedVoices] = useState(() => getSavedClonedVoices());
  const [isCloneModalOpen, setIsCloneModalOpen] = useState(false);
  const [selectedVoiceId, setSelectedVoiceId] = useState('');
  const [recordingSlot, setRecordingSlot] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [loadingStep, setLoadingStep] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [typedText, setTypedText] = useState('');
  const [copied, setCopied] = useState(false);

  const timerRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const activeSlotRef = useRef(null);
  const cancelledRef = useRef(false);
  const resultAudioUrlRef = useRef('');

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
      .then((data) => setVoiceOptions(data?.voices || []))
      .catch(() => setVoiceOptions([]));

    return () => {
      cleanupRecorder();
      stopActiveAudio();
      if (resultAudioUrlRef.current) {
        URL.revokeObjectURL(resultAudioUrlRef.current);
        resultAudioUrlRef.current = '';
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

  async function translateAndSpeak({ originalText, slot, isSample = false }) {
    const spokenKey = slot === 'target' ? targetLang : sourceLang;
    const destKey = slot === 'target' ? sourceLang : targetLang;
    const fromInfo = getOptionInfo(spokenKey, cityOptions);
    const toInfo = getOptionInfo(destKey, cityOptions);
    setCopied(false);

    let translatedText = originalText;
    const shouldTranslateDirectlyInCityStyle =
      Boolean(toInfo.styleId) && fromInfo.langCode === 'en-IN';
    if (fromInfo.langCode !== toInfo.langCode && !shouldTranslateDirectlyInCityStyle) {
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
    const speakPayload = {
      text: translatedText,
      language_code: toInfo.langCode,
      ...(toInfo.styleId ? { styleId: toInfo.styleId } : {}),
      ...(selectedVoiceId ? { voiceId: selectedVoiceId } : {}),
    };

    let audioUrl = '';
    let audioBase64 = '';
    let voiceSource = isSarvamClonedVoiceId(selectedVoiceId) ? 'cloned' : 'ai';
    let speakRes = null;

    try {
      const streamRes = await speakTextStream(speakPayload);
      audioUrl = streamRes.audioUrl;
      voiceSource = streamRes.voice_source === 'cloned' || isSarvamClonedVoiceId(selectedVoiceId) ? 'cloned' : 'ai';
    } catch (streamErr) {
      if (isSarvamClonedVoiceId(selectedVoiceId)) {
        throw streamErr;
      }
      speakRes = await speakText(speakPayload);
      audioBase64 = speakRes?.audio_base64 || '';
      voiceSource = speakRes?.voice_source === 'cloned' ? 'cloned' : 'ai';
    }

    if (resultAudioUrlRef.current) {
      URL.revokeObjectURL(resultAudioUrlRef.current);
      resultAudioUrlRef.current = '';
    }
    if (audioUrl) {
      resultAudioUrlRef.current = audioUrl;
    }

    const nextResult = {
      spokenSlot: slot,
      sourceCode: spokenKey,
      targetCode: destKey,
      sourceLabel: fromInfo.label,
      targetLabel: toInfo.label,
      originalText,
      translatedText,
      audioUrl,
      audioBase64,
      voiceSource,
      isSample: Boolean(isSample || speakRes?.is_sample),
    };

    setResult(nextResult);

    if (nextResult.audioUrl || nextResult.audioBase64) {
      await playResultAudio(nextResult);
    } else if (speakRes?.message) {
      setNotice(speakRes.message);
    }
  }

  async function processRecording(blob, slot) {
    const spokenKey = slot === 'target' ? targetLang : sourceLang;
    const fromInfo = getOptionInfo(spokenKey, cityOptions);
    setError('');
    setNotice('');
    setResult(null);

    try {
      setLoadingStep('Transcribing your speech...');
      const transcribeRes = await transcribeAudio({
        audioFile: blob,
        language_code: fromInfo.langCode,
      });

      const originalText = (transcribeRes?.text || '').trim();
      if (!originalText) {
        throw new Error('Could not hear any speech. Please try again.');
      }

      await translateAndSpeak({
        originalText,
        slot,
        isSample: Boolean(transcribeRes?.is_sample),
      });
    } catch (err) {
      setError(
        err.message || 'Something went wrong while processing your recording.'
      );
    } finally {
      setLoadingStep('');
    }
  }

  async function handleTypedSubmit(e) {
    e.preventDefault();
    const clean = typedText.trim();
    if (!clean || recordingSlot || isBusy) return;
    setError('');
    setNotice('');
    setResult(null);
    try {
      await translateAndSpeak({ originalText: clean, slot: 'source' });
      setTypedText('');
    } catch (err) {
      setError(err.message || 'Could not translate your text.');
    } finally {
      setLoadingStep('');
    }
  }

  async function handleCopyTarget() {
    if (!targetTextDisplay || !navigator?.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(targetTextDisplay);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  }

  async function playResultAudio(targetResult) {
    const src = targetResult?.audioUrl
      ? targetResult.audioUrl
      : targetResult?.audioBase64
        ? `data:audio/mp3;base64,${targetResult.audioBase64}`
        : '';
    if (!src) {
      setNotice('Sample mode: connect POST /api/speak to play AI voice audio.');
      return;
    }
    try {
      setIsPlaying(true);
      await playManagedAudio(src, {
        onEnded: () => setIsPlaying(false),
        onError: () => {
          setIsPlaying(false);
          setError('Could not play the generated audio.');
        },
      });
    } catch {
      setIsPlaying(false);
      setError('Tap Play to hear the translated audio.');
    }
  }

  function stopRecording({ cancel = false } = {}) {
    if (cancel) {
      cancelledRef.current = true;
    }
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
    if (!cancel) {
      processRecording(new Blob([], { type: 'audio/webm' }), slot);
    }
  }

  async function startRecording(slot) {
    setError('');
    setNotice('');
    setElapsed(0);
    setResult(null);
    cancelledRef.current = false;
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
        if (cancelledRef.current) {
          cancelledRef.current = false;
          setElapsed(0);
          return;
        }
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

  function syncVoiceForSelection(langKey) {
    if (langKey && langKey.startsWith('city:')) {
      setSelectedVoiceId(getDefaultVoiceForCity(langKey.slice(5)));
    } else if (langKey === 'mr-IN') {
      setSelectedVoiceId('marathi-female');
    } else {
      setSelectedVoiceId('');
    }
  }

  function handleSwap() {
    const nextSource = targetLang;
    const nextTarget = sourceLang;
    setSourceLang(nextSource);
    setTargetLang(nextTarget);
    syncVoiceForSelection(nextTarget.startsWith('city:') ? nextTarget : nextSource);
    setError('');
  }

  function handleSourceChange(newCode) {
    let nextTarget = targetLang;
    if (newCode === targetLang) {
      nextTarget = sourceLang;
      setTargetLang(nextTarget);
    }
    setSourceLang(newCode);
    if (newCode.startsWith('city:')) {
      syncVoiceForSelection(newCode);
    } else if (!nextTarget.startsWith('city:')) {
      syncVoiceForSelection(nextTarget);
    }
    setError('');
  }

  function handleTargetChange(newCode) {
    let nextSource = sourceLang;
    if (newCode === sourceLang) {
      nextSource = targetLang;
      setSourceLang(nextSource);
    }
    setTargetLang(newCode);
    syncVoiceForSelection(newCode.startsWith('city:') ? newCode : nextSource);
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
      {/* Swap Languages bar */}
      <div className="flex justify-end">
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

      {/* Responsive 2-block layout: stacked on mobile, side-by-side on md+ */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
        {/* Left Block: You speak (Navy) */}
        <article className="accento-panel flex min-w-0 flex-col justify-between bg-[#1C2150] p-4 text-[#F4F6FA] sm:p-6">
          <div>
            <div className="space-y-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#F4F6FA]/75 sm:text-xs">
                  You speak
                </p>
                <h2 className="truncate text-lg font-extrabold text-[#F4F6FA] sm:text-2xl">
                  {sourceInfo.label}
                </h2>
              </div>

              <div
                className={`grid grid-cols-1 gap-2.5 ${
                  voiceOptions.length > 0 || clonedVoices.length > 0 ? 'sm:grid-cols-2' : ''
                }`}
              >
                {(voiceOptions.length > 0 || clonedVoices.length > 0) && (
                  <div className="flex min-w-0 flex-col justify-end">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="talk-change-voice"
                        className="block text-[10px] font-bold uppercase tracking-wide text-[#F4F6FA]/80 sm:text-xs"
                      >
                        Change Voice
                      </label>
                      <button
                        type="button"
                        disabled={Boolean(recordingSlot) || isBusy}
                        onClick={() => setIsCloneModalOpen(true)}
                        className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-[12px] border-2 border-[#FF5533] bg-[#FF5533] px-3.5 py-1.5 text-xs font-extrabold text-[#1C2150] shadow-[0_3px_0_#1C2150] transition-transform hover:bg-[#FF7052] active:translate-y-0.5 disabled:opacity-45 sm:text-sm"
                      >
                        <Mic className="h-4 w-4" />
                        <span>Clone Voice</span>
                      </button>
                    </div>
                    <select
                      id="talk-change-voice"
                      value={selectedVoiceId}
                      disabled={Boolean(recordingSlot) || isBusy}
                      onChange={(e) => setSelectedVoiceId(e.target.value)}
                      className="min-h-[44px] w-full min-w-0 rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-2 py-1.5 text-xs font-bold text-[#1C2150] sm:px-3 sm:text-sm"
                    >
                      <option value="">Auto (Region voice)</option>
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

                <div className="flex min-w-0 flex-col justify-end">
                  <label
                    htmlFor="talk-source-lang"
                    className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-[#F4F6FA]/80 sm:text-xs"
                  >
                    Language
                  </label>
                  <select
                    id="talk-source-lang"
                    aria-label="You speak language or city"
                    value={sourceLang}
                    disabled={Boolean(recordingSlot) || isBusy}
                    onChange={(e) => handleSourceChange(e.target.value)}
                    className="min-h-[44px] w-full min-w-0 rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-2 py-1.5 text-xs font-bold text-[#1C2150] sm:px-3 sm:text-sm"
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
              </div>
            </div>

            <div className="mt-3 min-h-[96px] rounded-[14px] bg-[#4A5596]/40 p-3 sm:mt-5 sm:min-h-[110px] sm:p-4">
              <p className="break-words text-sm leading-relaxed font-semibold text-[#F4F6FA] sm:text-base">
                {sourceTextDisplay || 'Tap the coral orb below to speak, or type a sentence below.'}
              </p>
            </div>

            <form onSubmit={handleTypedSubmit} className="mt-3 flex gap-2">
              <input
                type="text"
                maxLength={1000}
                value={typedText}
                disabled={Boolean(recordingSlot) || isBusy}
                onChange={(e) => setTypedText(e.target.value)}
                placeholder={`Or type in ${sourceInfo.label}...`}
                aria-label="Type sentence to translate"
                className="min-h-[44px] min-w-0 flex-1 rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-3 py-2 text-sm font-semibold text-[#1C2150] placeholder:text-[#8B93B8] focus:border-[#FF5533] focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!typedText.trim() || Boolean(recordingSlot) || isBusy}
                aria-label="Translate typed sentence"
                className="accento-btn inline-flex shrink-0 items-center justify-center gap-1.5 border-2 border-[#1C2150] bg-[#FF5533] px-3.5 py-2 text-xs font-extrabold text-[#1C2150] disabled:opacity-45 sm:text-sm"
              >
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">Translate</span>
              </button>
            </form>
          </div>

          <div className="mt-4 flex flex-col items-center gap-2 sm:mt-6 sm:gap-3">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleMicClick('source')}
              aria-label={
                recordingSlot === 'source'
                  ? `Stop recording ${sourceInfo.label}`
                  : `Speak ${sourceInfo.label}`
              }
              className={`mic-orb-3d flex h-20 w-20 items-center justify-center rounded-full border-2 border-[#1C2150] text-[#1C2150] disabled:opacity-45 sm:h-24 sm:w-24 ${
                recordingSlot === 'source' ? 'mic-orb-pulsing' : ''
              }`}
            >
              {recordingSlot === 'source' ? (
                <Square className="h-7 w-7 fill-current sm:h-8 sm:w-8" />
              ) : (
                <Mic className="h-8 w-8 sm:h-9 sm:w-9" />
              )}
            </button>

            <span className="text-center text-xs font-bold text-[#F4F6FA] sm:text-sm">
              {recordingSlot === 'source'
                ? `${elapsed}s / ${MAX_RECORDING_SECONDS}s — tap to stop`
                : `Speak ${sourceInfo.label}`}
            </span>

            {recordingSlot === 'source' && (
              <button
                type="button"
                onClick={() => stopRecording({ cancel: true })}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-[12px] border border-[#F4F6FA]/40 bg-[#4A5596]/50 px-3 py-1 text-xs font-bold text-[#F4F6FA] hover:bg-[#FF5533] hover:text-[#1C2150]"
              >
                <X className="h-3.5 w-3.5" />
                <span>Cancel</span>
              </button>
            )}
          </div>
        </article>

        {/* Right Block: They hear (Light, no second mic) */}
        <article className="accento-panel-soft flex min-w-0 flex-col justify-between border-2 border-[#1C2150] bg-[#FFFFFF] p-4 text-[#1C2150] sm:p-6">
          <div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#1C2150]/70 sm:text-xs">
                  They hear
                </p>
                <h2 className="truncate text-lg font-extrabold text-[#1C2150] sm:text-2xl">
                  {targetInfo.label}
                </h2>
              </div>

              <select
                id="talk-target-lang"
                aria-label="They hear language or city"
                value={targetLang}
                disabled={Boolean(recordingSlot) || isBusy}
                onChange={(e) => handleTargetChange(e.target.value)}
                className="min-h-[44px] w-full min-w-0 rounded-[14px] border-2 border-[#1C2150] bg-[#F4F6FA] px-2 py-1.5 text-xs font-bold text-[#1C2150] sm:max-w-[210px] sm:px-3 sm:text-sm"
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

            <div className="mt-3 min-h-[100px] rounded-[14px] border-2 border-[#1C2150] bg-[#F4F6FA] p-3 sm:mt-5 sm:min-h-[110px] sm:p-4">
              <p className="break-words text-sm leading-relaxed font-semibold text-[#1C2150] sm:text-base">
                {targetTextDisplay || 'Translation and audio playback appear here.'}
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-col items-center gap-2 sm:mt-6 sm:gap-3">
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center sm:justify-center">
              <button
                type="button"
                disabled={!result?.audioUrl && !result?.audioBase64}
                onClick={() => (result?.audioUrl || result?.audioBase64) && playResultAudio(result)}
                aria-label="Play translated audio"
                className="accento-btn inline-flex flex-1 items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#FF5533] px-4 py-2.5 text-xs font-extrabold text-[#1C2150] disabled:opacity-45 sm:flex-initial sm:px-6 sm:text-sm"
              >
                <Volume2 className="h-4 w-4 shrink-0" />
                <span>{isPlaying ? 'Playing...' : 'Play audio'}</span>
              </button>

              <button
                type="button"
                disabled={!targetTextDisplay}
                onClick={handleCopyTarget}
                aria-label="Copy translated text"
                className="accento-btn inline-flex items-center justify-center gap-1.5 border-2 border-[#1C2150] bg-[#F4F6FA] px-4 py-2.5 text-xs font-extrabold text-[#1C2150] disabled:opacity-45 sm:text-sm"
              >
                {copied ? <Check className="h-4 w-4 shrink-0" /> : <Copy className="h-4 w-4 shrink-0" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <span className="text-center text-xs font-semibold text-[#1C2150]/75">
              {result?.audioUrl || result?.audioBase64
                ? isPlaying
                  ? result?.voiceSource === 'cloned'
                    ? 'Playing cloned voice'
                    : 'Playing translated voice'
                  : result?.voiceSource === 'cloned'
                    ? 'Tap to replay (cloned voice)'
                    : 'Tap to replay'
                : `Output in ${targetInfo.label}`}
            </span>
          </div>
        </article>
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
