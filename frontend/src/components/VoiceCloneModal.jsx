import { useState, useEffect, useRef } from 'react';
import { Mic, Square, Upload, Play, Sparkles, Trash2, X, KeyRound, Copy, Check, Info, ArrowLeft, CheckCircle2 } from 'lucide-react';
import {
  createClonedVoice,
  getSavedClonedVoices,
  saveClonedVoice,
  removeClonedVoice,
  isSarvamClonedVoiceId,
  playManagedAudio,
  stopActiveAudio,
} from '../api.js';
import { ErrorBanner } from './StatusFeedback.jsx';
import TermsAgreementModal from './TermsAgreementModal.jsx';

const MIN_CLONE_SECONDS = 5;
const MAX_CLONE_SECONDS = 20;

const CLONE_LANGUAGES = [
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

function encodeAudioBufferToWavBlob(audioBuffer) {
  const numChannels = 1;
  const sampleRate = audioBuffer.sampleRate;
  const channelData = audioBuffer.getChannelData(0);
  const length = channelData.length;
  const buffer = new ArrayBuffer(44 + length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, length * 2, true);

  let offset = 44;
  for (let i = 0; i < length; i += 1) {
    const sample = Math.max(-1, Math.min(1, channelData[i]));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

async function convertBlobToWavFile(blob, filename = 'voice_sample.wav') {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    return new File([blob], filename.replace(/\.wav$/, '.webm'), { type: blob.type || 'audio/webm' });
  }
  const ctx = new AudioCtx();
  try {
    const arr = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arr);
    const wavBlob = encodeAudioBufferToWavBlob(decoded);
    return new File([wavBlob], filename, { type: 'audio/wav' });
  } catch {
    return new File([blob], filename.replace(/\.wav$/, '.webm'), { type: blob.type || 'audio/webm' });
  } finally {
    await ctx.close().catch(() => {});
  }
}

export default function VoiceCloneModal({ isOpen, onClose, onVoicesChange, onSelectVoice }) {
  const [mode, setMode] = useState('record'); // 'record' | 'existing'
  const [voiceName, setVoiceName] = useState('');
  const [language, setLanguage] = useState('hi-IN');
  const [gender, setGender] = useState('');
  const [sampleFile, setSampleFile] = useState(null);
  const [sampleUrl, setSampleUrl] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [existingId, setExistingId] = useState('');
  const [existingLabel, setExistingLabel] = useState('');
  const [savedVoices, setSavedVoices] = useState([]);
  const [hasAcceptedTermsModal, setHasAcceptedTermsModal] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [isTermsOpen, setIsTermsOpen] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [copiedVoiceId, setCopiedVoiceId] = useState('');
  const [clonedPopup, setClonedPopup] = useState(null);

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const sampleUrlRef = useRef('');

  useEffect(() => {
    sampleUrlRef.current = sampleUrl;
  }, [sampleUrl]);

  useEffect(() => {
    if (isOpen) {
      setSavedVoices(getSavedClonedVoices());
      setError('');
      setSuccess('');
      setClonedPopup(null);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      cleanupRecorder();
      if (sampleUrlRef.current) URL.revokeObjectURL(sampleUrlRef.current);
    };
  }, []);

  if (!isOpen) return null;

  function cleanupRecorder() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }

  function clearSample() {
    if (sampleUrl) URL.revokeObjectURL(sampleUrl);
    setSampleUrl('');
    setSampleFile(null);
  }

  function stopRecording() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      setIsRecording(false);
      cleanupRecorder();
    }
  }

  async function startRecording() {
    setError('');
    setSuccess('');
    clearSample();
    setElapsed(0);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError('Microphone recording is not supported here. Upload an audio clip instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const rawBlob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        recorderRef.current = null;
        setIsRecording(false);
        cleanupRecorder();

        const wavFile = await convertBlobToWavFile(rawBlob, 'my_voice_sample.wav');
        const nextUrl = URL.createObjectURL(wavFile);
        setSampleFile(wavFile);
        setSampleUrl(nextUrl);
      };

      recorder.onerror = () => {
        recorderRef.current = null;
        setIsRecording(false);
        cleanupRecorder();
        setError('Could not record audio. Check microphone permissions.');
      };

      recorder.start();
      setIsRecording(true);
      timerRef.current = setInterval(() => {
        setElapsed((prev) => {
          const next = prev + 1;
          if (next >= MAX_CLONE_SECONDS) {
            stopRecording();
            return MAX_CLONE_SECONDS;
          }
          return next;
        });
      }, 1000);
    } catch {
      cleanupRecorder();
      setIsRecording(false);
      setError('Microphone permission denied.');
    }
  }

  function handleFileUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccess('');
    clearSample();
    setSampleFile(file);
    setSampleUrl(URL.createObjectURL(file));
    e.target.value = '';
  }

  async function handlePreview() {
    if (!sampleUrl) return;
    try {
      await playManagedAudio(sampleUrl, {
        onError: () => setError('Could not play preview audio.'),
      });
    } catch {
      setError('Could not play preview audio.');
    }
  }

  async function handleCreateClone(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    const cleanName = voiceName.trim();
    if (!cleanName) {
      setError('Enter a name for your cloned voice.');
      return;
    }
    if (!sampleFile) {
      setError('Record or upload a 5–15 second voice clip first.');
      return;
    }
    if (!agreedToTerms) {
      setError('Please accept the Terms & Voice Usage Agreement before cloning.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await createClonedVoice({
        audioFile: sampleFile,
        name: cleanName,
        language,
        gender: gender || undefined,
        consent: agreedToTerms,
      });
      const nextList = saveClonedVoice({
        id: created.voice_id,
        label: `${cleanName} (Cloned)`,
        language,
      });
      setSavedVoices(nextList);
      onVoicesChange?.(nextList);
      onSelectVoice?.(created.voice_id);
      setSuccess(`Cloned voice ready (${created.voice_id}) and selected!`);
      setClonedPopup({ id: created.voice_id, name: cleanName });
      setVoiceName('');
      clearSample();
    } catch (err) {
      setError(err.message || 'Voice cloning failed. Try a clearer 8–15s clip.');
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleAddExisting(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    const cleanId = existingId.trim();
    const cleanLabel = existingLabel.trim() || `Saved Voice (${cleanId.slice(0, 10)})`;
    if (!isSarvamClonedVoiceId(cleanId)) {
      setError('Enter a valid voice ID starting with "svc-".');
      return;
    }
    if (!agreedToTerms) {
      setError('Please accept the Terms & Voice Usage Agreement first.');
      return;
    }
    const nextList = saveClonedVoice({
      id: cleanId,
      label: cleanLabel.endsWith('(Cloned)') ? cleanLabel : `${cleanLabel} (Cloned)`,
      language,
    });
    setSavedVoices(nextList);
    onVoicesChange?.(nextList);
    onSelectVoice?.(cleanId);
    setSuccess(`Saved voice ${cleanId} selected!`);
    setExistingId('');
    setExistingLabel('');
  }

  function handleDeleteVoice(id) {
    const nextList = removeClonedVoice(id);
    setSavedVoices(nextList);
    onVoicesChange?.(nextList);
  }

  async function handleCopyVoiceCode(id) {
    if (!id || !navigator?.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(id);
      setCopiedVoiceId(id);
      setTimeout(() => {
        setCopiedVoiceId((prev) => (prev === id ? '' : prev));
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  function handleConsentToggle(checked) {
    if (!hasAcceptedTermsModal) {
      setIsTermsOpen(true);
      return;
    }
    setAgreedToTerms(checked);
  }

  function handleClose() {
    stopRecording();
    stopActiveAudio();
    setClonedPopup(null);
    onClose?.();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C2150]/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-clone-modal-title"
    >
      <div className="accento-panel relative max-h-[90vh] w-full max-w-lg overflow-y-auto border-2 border-[#1C2150] bg-[#F4F6FA] p-5 text-[#1C2150] sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="voice-clone-modal-title"
              className="text-xl font-extrabold text-[#1C2150]"
              style={{ fontFamily: 'var(--font-heading)' }}
            >
              Instant Voice Cloning
            </h2>
            <p className="mt-1 text-xs font-semibold text-[#1C2150]/75">
              Record or upload a 5–15s sample to clone a voice for Talk, City Styles &amp; Live Call—or import a Voice Code from another device.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close voice cloning modal"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border-2 border-[#1C2150] bg-[#FFFFFF] text-[#1C2150] hover:bg-[#FF5533]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              setMode('record');
              setError('');
              setSuccess('');
            }}
            className={`min-h-[40px] rounded-[14px] border-2 border-[#1C2150] px-3 py-1.5 text-xs font-extrabold ${
              mode === 'record'
                ? 'bg-[#FF5533] text-[#1C2150]'
                : 'bg-[#FFFFFF] text-[#1C2150] hover:bg-[#4A5596]/15'
            }`}
          >
            Record / Upload Clip
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('existing');
              setError('');
              setSuccess('');
            }}
            className={`min-h-[40px] rounded-[14px] border-2 border-[#1C2150] px-3 py-1.5 text-xs font-extrabold ${
              mode === 'existing'
                ? 'bg-[#FF5533] text-[#1C2150]'
                : 'bg-[#FFFFFF] text-[#1C2150] hover:bg-[#4A5596]/15'
            }`}
          >
            Import Voice Code
          </button>
        </div>

        {error && (
          <div className="mt-3">
            <ErrorBanner message={error} onDismiss={() => setError('')} />
          </div>
        )}

        {success && (
          <div className="mt-3 rounded-[14px] border-2 border-[#1C2150] bg-[#22C55E]/20 px-3 py-2 text-xs font-bold text-[#1C2150]">
            {success}
          </div>
        )}

        {mode === 'record' ? (
          <form onSubmit={handleCreateClone} className="mt-4 space-y-3">
            <div className="rounded-[14px] border-2 border-[#1C2150]/20 bg-[#FFFFFF] p-3 text-xs font-medium text-[#1C2150]/85">
              <span className="font-extrabold text-[#1C2150]">Sample line to read clearly (8–15s):</span>
              <p className="mt-1 font-semibold text-[#1C2150]">
                “नमस्ते, मैं आपकी कैसे मदद कर सकता हूँ? आज हम अपने शहर के अंदाज़ में बात कर रहे हैं।”
              </p>
            </div>

            <div>
              <label htmlFor="clone-voice-name" className="mb-1 block text-xs font-bold uppercase">
                Voice Name
              </label>
              <input
                id="clone-voice-name"
                type="text"
                maxLength={60}
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                placeholder="e.g. Rajdeep Voice"
                className="w-full rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] px-3 py-2 text-sm font-semibold text-[#1C2150]"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label htmlFor="clone-voice-lang" className="mb-1 block text-xs font-bold uppercase">
                  Sample Language
                </label>
                <select
                  id="clone-voice-lang"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] px-3 py-2 text-xs font-bold text-[#1C2150]"
                >
                  {CLONE_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="clone-voice-gender" className="mb-1 block text-xs font-bold uppercase">
                  Gender (optional)
                </label>
                <select
                  id="clone-voice-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="w-full rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] px-3 py-2 text-xs font-bold text-[#1C2150]"
                >
                  <option value="">Auto</option>
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={isRecording ? stopRecording : startRecording}
                className={`accento-btn inline-flex items-center gap-1.5 border-2 border-[#1C2150] px-3.5 py-2 text-xs font-extrabold ${
                  isRecording
                    ? 'mic-orb-pulsing bg-[#FF5533] text-[#1C2150]'
                    : 'bg-[#1C2150] text-[#F4F6FA]'
                }`}
              >
                {isRecording ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>
                      Stop ({elapsed}s / {MAX_CLONE_SECONDS}s)
                    </span>
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    <span>Record ({MIN_CLONE_SECONDS}–{MAX_CLONE_SECONDS}s)</span>
                  </>
                )}
              </button>

              <label className="accento-btn inline-flex cursor-pointer items-center gap-1.5 border-2 border-[#1C2150] bg-[#FFFFFF] px-3.5 py-2 text-xs font-extrabold text-[#1C2150]">
                <Upload className="h-3.5 w-3.5" />
                <span>Upload Audio</span>
                <input
                  type="file"
                  accept=".wav,.mp3,.m4a,.ogg,.webm,audio/*"
                  onChange={handleFileUpload}
                  className="sr-only"
                />
              </label>

              {sampleUrl && (
                <button
                  type="button"
                  onClick={handlePreview}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-[14px] border-2 border-[#1C2150] bg-[#FF5533]/20 px-3 py-1.5 text-xs font-extrabold text-[#1C2150]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Preview</span>
                </button>
              )}
            </div>

            {sampleFile && (
              <p className="text-xs font-bold text-[#1C2150]/80">
                Clip ready: {sampleFile.name} ({Math.max(1, Math.round(sampleFile.size / 1024))} KB)
              </p>
            )}

            <label className="flex cursor-pointer items-start gap-2.5 rounded-[14px] border-2 border-[#1C2150]/20 bg-[#FFFFFF] p-3 text-xs leading-relaxed font-semibold text-[#1C2150]">
              <input
                type="checkbox"
                checked={agreedToTerms}
                onChange={(e) => handleConsentToggle(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#FF5533]"
              />
              <span>
                I confirm I have permission to use this voice and agree to Accento’s{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setIsTermsOpen(true);
                  }}
                  className="font-extrabold text-[#1C2150] underline decoration-[#FF5533] decoration-2 underline-offset-2 hover:text-[#FF5533]"
                >
                  Terms &amp; Voice Usage Agreement
                </button>{' '}
                (allowing Accento to process and use this voice with no future claims).
                {!hasAcceptedTermsModal && (
                  <span className="mt-1 block text-[11px] font-bold text-[#FF5533]">
                    Click to open &amp; read the Terms &amp; Agreement before checking.
                  </span>
                )}
              </span>
            </label>

            <button
              type="submit"
              disabled={isSubmitting || isRecording || !sampleFile || !agreedToTerms}
              className="accento-btn inline-flex w-full items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#FF5533] px-4 py-2.5 text-sm font-extrabold text-[#1C2150] disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              <span>{isSubmitting ? 'Cloning your voice...' : 'Create Cloned Voice'}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleAddExisting} className="mt-4 space-y-3">
            <div className="flex items-start gap-2 rounded-[14px] border-2 border-[#1C2150]/20 bg-[#FFFFFF] p-3 text-xs leading-relaxed font-medium text-[#1C2150]/85">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5533]" />
              <div>
                <p className="font-extrabold text-[#1C2150]">What does Import Voice Code do?</p>
                <p className="mt-0.5">
                  Every time you clone a voice in <strong>Record / Upload Clip</strong>, Accento gives you a private Voice Code (<code className="font-bold">svc-...</code>). Paste that code here to reuse your voice on a new phone/browser, or use a code someone shared with you—without recording again.
                </p>
              </div>
            </div>
            <div>
              <label htmlFor="existing-svc-id" className="mb-1 block text-xs font-bold uppercase">
                Voice Code (starts with svc-)
              </label>
              <input
                id="existing-svc-id"
                type="text"
                value={existingId}
                onChange={(e) => setExistingId(e.target.value)}
                placeholder="svc-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                className="w-full rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] px-3 py-2 text-sm font-semibold text-[#1C2150]"
              />
            </div>
            <div>
              <label htmlFor="existing-svc-label" className="mb-1 block text-xs font-bold uppercase">
                Voice Name (Display Label)
              </label>
              <input
                id="existing-svc-label"
                type="text"
                maxLength={60}
                value={existingLabel}
                onChange={(e) => setExistingLabel(e.target.value)}
                placeholder="e.g. Mom's Voice, My Voice"
                className="w-full rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] px-3 py-2 text-sm font-semibold text-[#1C2150]"
              />
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-[14px] border-2 border-[#1C2150]/20 bg-[#FFFFFF] p-3 text-xs leading-relaxed font-semibold text-[#1C2150]">
              <input
                type="checkbox"
                checked={agreedToTerms}
                onChange={(e) => handleConsentToggle(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#FF5533]"
              />
              <span>
                I confirm I have permission to use this voice and agree to Accento’s{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setIsTermsOpen(true);
                  }}
                  className="font-extrabold text-[#1C2150] underline decoration-[#FF5533] decoration-2 underline-offset-2 hover:text-[#FF5533]"
                >
                  Terms &amp; Voice Usage Agreement
                </button>
                .
                {!hasAcceptedTermsModal && (
                  <span className="mt-1 block text-[11px] font-bold text-[#FF5533]">
                    Click to open &amp; read the Terms &amp; Agreement before checking.
                  </span>
                )}
              </span>
            </label>
            <button
              type="submit"
              disabled={!agreedToTerms}
              className="accento-btn inline-flex w-full items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#FF5533] px-4 py-2.5 text-sm font-extrabold text-[#1C2150] disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" />
              <span>Save &amp; Use Voice</span>
            </button>
          </form>
        )}

        {savedVoices.length > 0 && (
          <div className="mt-5 border-t-2 border-[#1C2150]/15 pt-4">
            <div className="mb-2">
              <p className="text-xs font-extrabold uppercase tracking-wide text-[#1C2150]/75">
                Your Saved Cloned Voices
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-[#1C2150]/65">
                Tap a voice to select it, or tap <strong>Copy Code</strong> to move it to another phone or share it.
              </p>
            </div>
            <div className="space-y-2">
              {savedVoices.map((v) => {
                const isCopied = copiedVoiceId === v.id;
                return (
                  <div
                    key={v.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border-2 border-[#1C2150]/25 bg-[#FFFFFF] px-3 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectVoice?.(v.id);
                        handleClose();
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-xs font-extrabold text-[#1C2150]">{v.label}</p>
                      <p className="truncate text-[11px] font-semibold text-[#1C2150]/65">{v.id}</p>
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyVoiceCode(v.id)}
                        aria-label={`Copy voice code for ${v.label}`}
                        className="inline-flex h-8 items-center gap-1 rounded-[10px] border border-[#1C2150]/30 bg-[#F4F6FA] px-2.5 text-[11px] font-extrabold text-[#1C2150] hover:bg-[#FF5533]"
                      >
                        {isCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{isCopied ? 'Copied' : 'Copy Code'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteVoice(v.id)}
                        aria-label={`Remove ${v.label}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-[#1C2150]/30 text-[#1C2150] hover:bg-[#FF5533]/25"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <TermsAgreementModal
        isOpen={isTermsOpen}
        onClose={() => setIsTermsOpen(false)}
        onAccept={() => {
          setHasAcceptedTermsModal(true);
          setAgreedToTerms(true);
        }}
      />

      {clonedPopup && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#1C2150]/75 p-4 backdrop-blur-xs"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="voice-cloned-popup-title"
        >
          <div className="accento-panel relative w-full max-w-sm border-2 border-[#1C2150] bg-[#F4F6FA] p-6 text-center text-[#1C2150]">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#1C2150] bg-[#22C55E] text-[#1C2150]">
              <CheckCircle2 className="h-8 w-8" />
            </div>

            <h3
              id="voice-cloned-popup-title"
              className="mt-4 text-2xl font-extrabold text-[#1C2150]"
              style={{ fontFamily: 'var(--font-heading)' }}
            >
              Voice Cloned!
            </h3>
            <p className="mt-1.5 text-sm font-semibold text-[#1C2150]/80">
              Your voice <span className="font-extrabold text-[#1C2150]">“{clonedPopup.name}”</span> is cloned and selected.
            </p>

            <div className="mt-4 flex items-center justify-between gap-2 rounded-[14px] border-2 border-[#1C2150]/25 bg-[#FFFFFF] px-3 py-2 text-left">
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-wide text-[#1C2150]/60">
                  Voice Code
                </p>
                <p className="truncate text-xs font-bold text-[#1C2150]">{clonedPopup.id}</p>
              </div>
              <button
                type="button"
                onClick={() => handleCopyVoiceCode(clonedPopup.id)}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[10px] border border-[#1C2150]/30 bg-[#F4F6FA] px-2.5 text-[11px] font-extrabold text-[#1C2150] hover:bg-[#FF5533]"
              >
                {copiedVoiceId === clonedPopup.id ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedVoiceId === clonedPopup.id ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="accento-btn inline-flex w-full items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#FF5533] px-4 py-2.5 text-sm font-extrabold text-[#1C2150]"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Go Back</span>
              </button>
              <button
                type="button"
                onClick={() => setClonedPopup(null)}
                className="inline-flex min-h-[38px] w-full items-center justify-center rounded-[14px] border-2 border-[#1C2150]/25 bg-[#FFFFFF] px-4 py-1.5 text-xs font-extrabold text-[#1C2150] hover:bg-[#4A5596]/10"
              >
                Clone Another Voice
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
