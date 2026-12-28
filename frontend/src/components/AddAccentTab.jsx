import { useState, useEffect, useRef } from 'react';
import { Mic, Square, Play, Trash2, Upload, CheckCircle2, Send } from 'lucide-react';
import { getLocations, submitAccentContribution, playManagedAudio, stopActiveAudio } from '../api.js';
import { LoadingBanner, ErrorBanner } from './StatusFeedback.jsx';
import TermsAgreementModal from './TermsAgreementModal.jsx';

const MAX_CLIP_SECONDS = 10;
const PHRASE_COUNT = 5;

function emptyPhrases() {
  return Array.from({ length: PHRASE_COUNT }, (_, idx) => ({
    id: idx + 1,
    phrase: '',
    meaning: '',
    audioBlob: null,
    audioUrl: '',
    filename: '',
  }));
}

export default function AddAccentTab() {
  const [places, setPlaces] = useState([]);
  const [name, setName] = useState('');
  const [selectedState, setSelectedState] = useState('');
  const [selectedCity, setSelectedCity] = useState('');
  const [phrases, setPhrases] = useState(emptyPhrases);
  const [consent, setConsent] = useState(false);
  const [hasAcceptedTermsModal, setHasAcceptedTermsModal] = useState(false);
  const [isTermsOpen, setIsTermsOpen] = useState(false);

  const [recordingIndex, setRecordingIndex] = useState(null);
  const [elapsed, setElapsed] = useState(0);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const activeIdxRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    getLocations()
      .then((data) => {
        if (!cancelled) {
          const all = [
            ...(data.states || []),
            ...(data.union_territories || []),
          ];
          setPlaces(all);
        }
      })
      .catch(() => {
        // user can still see empty dropdown error on retry
      });
    return () => {
      cancelled = true;
      cleanupRecorder();
      stopActiveAudio();
    };
  }, []);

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

  function updatePhrase(index, patch) {
    setPhrases((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item))
    );
  }

  function clearAudio(index) {
    const existing = phrases[index]?.audioUrl;
    if (existing) URL.revokeObjectURL(existing);
    updatePhrase(index, { audioBlob: null, audioUrl: '', filename: '' });
  }

  function stopRecording() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      setRecordingIndex(null);
      cleanupRecorder();
    }
  }

  async function startRecording(index) {
    setError('');
    setSuccessMessage('');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError('Microphone recording is not supported here. Use Upload instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      activeIdxRef.current = index;

      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const mimeType = (recorder.mimeType || 'audio/webm').split(';')[0];
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const ext = mimeType.includes('ogg')
          ? 'ogg'
          : mimeType.includes('mp4')
            ? 'm4a'
            : 'webm';
        const targetIdx = activeIdxRef.current;
        const url = URL.createObjectURL(blob);
        if (targetIdx !== null && targetIdx !== undefined) {
          setPhrases((prev) =>
            prev.map((item, i) => {
              if (i !== targetIdx) return item;
              if (item.audioUrl) URL.revokeObjectURL(item.audioUrl);
              return {
                ...item,
                audioBlob: blob,
                audioUrl: url,
                filename: `phrase_${i + 1}.${ext}`,
              };
            })
          );
        }
        activeIdxRef.current = null;
        recorderRef.current = null;
        setRecordingIndex(null);
        setElapsed(0);
        cleanupRecorder();
      };

      recorder.start();
      setRecordingIndex(index);
      setElapsed(0);

      timerRef.current = setInterval(() => {
        setElapsed((prev) => {
          const next = prev + 1;
          if (next >= MAX_CLIP_SECONDS) {
            stopRecording();
            return MAX_CLIP_SECONDS;
          }
          return next;
        });
      }, 1000);
    } catch {
      cleanupRecorder();
      setRecordingIndex(null);
      setError('Microphone permission denied. Allow mic access or upload a clip.');
    }
  }

  function handleFileUpload(index, file) {
    if (!file) return;
    setError('');
    if (file.size > 2 * 1024 * 1024) {
      setError(`Clip ${index + 1} is larger than 2 MB. Keep clips under 10 seconds.`);
      return;
    }
    if (phrases[index]?.audioUrl) {
      URL.revokeObjectURL(phrases[index].audioUrl);
    }
    const url = URL.createObjectURL(file);
    updatePhrase(index, {
      audioBlob: file,
      audioUrl: url,
      filename: file.name || `phrase_${index + 1}.webm`,
    });
  }

  function playPreview(url) {
    if (!url) return;
    playManagedAudio(url, {
      onError: () => setError('Could not play preview audio.'),
    }).catch(() => setError('Could not play preview audio.'));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccessMessage('');

    if (!name.trim()) {
      setError('Please enter your name.');
      return;
    }
    if (!selectedState || !selectedCity) {
      setError('Please select your state and city.');
      return;
    }
    for (let i = 0; i < PHRASE_COUNT; i++) {
      const p = phrases[i];
      if (!p.phrase.trim() || !p.meaning.trim()) {
        setError(`Please fill in both the phrase and meaning for item ${i + 1}.`);
        return;
      }
      if (!p.audioBlob) {
        setError(`Please record or upload audio (up to 10s) for phrase ${i + 1}.`);
        return;
      }
    }
    if (!consent) {
      setError('Please tick the consent checkbox before submitting.');
      return;
    }

    const formData = new FormData();
    formData.append('name', name.trim());
    formData.append('state', selectedState);
    formData.append('city', selectedCity);
    formData.append('consent', 'true');
    formData.append(
      'phrases_meta',
      JSON.stringify(
        phrases.map((p) => ({
          phrase: p.phrase.trim(),
          meaning: p.meaning.trim(),
        }))
      )
    );
    phrases.forEach((p, idx) => {
      formData.append('files', p.audioBlob, p.filename || `phrase_${idx + 1}.webm`);
    });

    setIsSubmitting(true);
    try {
      const data = await submitAccentContribution(formData);
      phrases.forEach((p) => {
        if (p.audioUrl) URL.revokeObjectURL(p.audioUrl);
      });
      setName('');
      setSelectedState('');
      setSelectedCity('');
      setPhrases(emptyPhrases());
      setConsent(false);
      setSuccessMessage(
        data.message ||
          'Thank you! Your submission is pending review and will not appear publicly until approved.'
      );
    } catch (err) {
      setError(err.message || 'Could not submit your accent recordings.');
    } finally {
      setIsSubmitting(false);
    }
  }

  const currentPlace = places.find((p) => p.name === selectedState);
  const availableCities = currentPlace?.cities || [];

  return (
    <section
      id="panel-add-accent"
      role="tabpanel"
      aria-labelledby="tab-add-accent"
      className="space-y-6"
    >
      <div className="accento-panel bg-[#1C2150] p-5 text-[#F4F6FA] sm:p-7">
        <h2 className="text-2xl font-extrabold tracking-tight text-[#F4F6FA] sm:text-3xl">
          Add Your Accent
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-[#F4F6FA]/85">
          Share 5 everyday local phrases with their meanings and short voice clips (max {MAX_CLIP_SECONDS}s each). Submissions stay private and pending until approved.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          {/* Name, State & City */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div>
              <label htmlFor="accent-name" className="text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/80">
                Your name
              </label>
              <input
                id="accent-name"
                type="text"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Aarti Sharma"
                className="mt-1.5 min-h-[44px] w-full rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-3.5 text-sm font-semibold text-[#1C2150] placeholder:text-[#8B93B8] focus:border-[#FF5533] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="accent-state" className="text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/80">
                State / Union Territory
              </label>
              <select
                id="accent-state"
                value={selectedState}
                onChange={(e) => {
                  setSelectedState(e.target.value);
                  setSelectedCity('');
                }}
                className="mt-1.5 min-h-[44px] w-full rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-3 text-sm font-semibold text-[#1C2150] focus:border-[#FF5533] focus:outline-none"
              >
                <option value="">Select state / UT</option>
                {places.map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="accent-city" className="text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/80">
                City
              </label>
              <select
                id="accent-city"
                value={selectedCity}
                disabled={!selectedState}
                onChange={(e) => setSelectedCity(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-[14px] border-2 border-[#4A5596] bg-[#F4F6FA] px-3 text-sm font-semibold text-[#1C2150] disabled:opacity-60 focus:border-[#FF5533] focus:outline-none"
              >
                <option value="">Select city</option>
                {availableCities.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 5 phrases (2 cols desktop, 1 col phone) */}
          <div className="space-y-3 pt-1">
            <p className="text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/80">
              5 local phrases (max {MAX_CLIP_SECONDS}s audio each)
            </p>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {phrases.map((item, idx) => {
                const isRecording = recordingIndex === idx;
                const isOtherRecording = recordingIndex !== null && !isRecording;
                return (
                  <div
                    key={item.id}
                    className="space-y-3 rounded-[22px] border-2 border-[#1C2150] bg-[#F4F6FA] p-4 text-[#1C2150]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-extrabold text-[#1C2150]">
                        Phrase {idx + 1}
                      </span>
                      {item.audioBlob && (
                        <span className="rounded-full bg-[#FF5533] px-3 py-0.5 text-[11px] font-extrabold text-[#1C2150]">
                          Audio attached
                        </span>
                      )}
                    </div>

                    <input
                      type="text"
                      maxLength={200}
                      value={item.phrase}
                      onChange={(e) => updatePhrase(idx, { phrase: e.target.value })}
                      placeholder="Local phrase (e.g. का हाल बा?)"
                      className="min-h-[44px] w-full rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] px-3 text-sm font-semibold text-[#1C2150] placeholder:text-[#8B93B8] focus:outline-none"
                    />

                    <input
                      type="text"
                      maxLength={200}
                      value={item.meaning}
                      onChange={(e) => updatePhrase(idx, { meaning: e.target.value })}
                      placeholder="Meaning in English or standard Hindi"
                      className="min-h-[44px] w-full rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] px-3 text-sm font-semibold text-[#1C2150] placeholder:text-[#8B93B8] focus:outline-none"
                    />

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={isOtherRecording || isSubmitting}
                        onClick={() => (isRecording ? stopRecording() : startRecording(idx))}
                        className={`accento-btn inline-flex items-center gap-1.5 border-2 border-[#1C2150] px-3.5 py-2 text-xs font-extrabold disabled:opacity-45 ${
                          isRecording
                            ? 'bg-[#FF5533] text-[#1C2150]'
                            : 'bg-[#FFFFFF] text-[#1C2150]'
                        }`}
                      >
                        {isRecording ? (
                          <>
                            <Square className="h-3.5 w-3.5 fill-current" />
                            <span>Stop ({elapsed}s/{MAX_CLIP_SECONDS}s)</span>
                          </>
                        ) : (
                          <>
                            <Mic className="h-3.5 w-3.5" />
                            <span>{item.audioBlob ? 'Re-record' : 'Record'}</span>
                          </>
                        )}
                      </button>

                      <label className="accento-btn inline-flex cursor-pointer items-center gap-1.5 border-2 border-[#1C2150] bg-[#FFFFFF] px-3.5 py-2 text-xs font-bold text-[#1C2150]">
                        <Upload className="h-3.5 w-3.5" />
                        <span>Upload</span>
                        <input
                          type="file"
                          accept="audio/webm,audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/mp4,audio/x-m4a"
                          className="sr-only"
                          onChange={(e) => handleFileUpload(idx, e.target.files?.[0])}
                        />
                      </label>

                      {item.audioUrl && (
                        <>
                          <button
                            type="button"
                            onClick={() => playPreview(item.audioUrl)}
                            className="accento-btn inline-flex items-center gap-1 border-2 border-[#1C2150] bg-[#FF5533] px-3.5 py-2 text-xs font-extrabold text-[#1C2150]"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                            <span>Preview</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove audio for phrase ${idx + 1}`}
                            onClick={() => clearAudio(idx)}
                            className="accento-btn inline-flex w-[44px] items-center justify-center border-2 border-[#1C2150] bg-[#FFFFFF] text-[#1C2150]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Required Consent Checkbox */}
          <label className="flex cursor-pointer items-start gap-3 rounded-[14px] bg-[#4A5596]/45 p-4 text-xs leading-relaxed font-semibold text-[#F4F6FA]">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => {
                if (!hasAcceptedTermsModal) {
                  setIsTermsOpen(true);
                  return;
                }
                setConsent(e.target.checked);
              }}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#FF5533]"
            />
            <span>
              I give permission for these recordings and phrases to be reviewed and used by Accento with no future claims, and I agree to the{' '}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  setIsTermsOpen(true);
                }}
                className="font-extrabold text-[#F4F6FA] underline decoration-[#FF5533] decoration-2 underline-offset-2 hover:text-[#FF5533]"
              >
                Terms &amp; Voice Usage Agreement
              </button>
              . Approved clips will be public on Accento.
              {!hasAcceptedTermsModal && (
                <span className="mt-1 block text-[11px] font-bold text-[#FF5533]">
                  Click to open &amp; read the Terms &amp; Agreement before checking.
                </span>
              )}
            </span>
          </label>

          {isSubmitting && (
            <LoadingBanner message="Uploading your 5 clips securely (saved as pending)..." />
          )}
          <ErrorBanner message={error} onDismiss={() => setError('')} />

          {successMessage && (
            <div className="flex items-start gap-2.5 rounded-[14px] border-2 border-[#1C2150] bg-[#F4F6FA] px-4 py-3 text-sm font-bold text-[#1C2150]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5533]" />
              <p>{successMessage}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting || recordingIndex !== null}
            className="accento-btn inline-flex w-full items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#FF5533] px-5 py-3 text-base font-extrabold text-[#1C2150] disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span>Submit for review</span>
          </button>
        </form>
      </div>

      <TermsAgreementModal
        isOpen={isTermsOpen}
        onClose={() => setIsTermsOpen(false)}
        onAccept={() => {
          setHasAcceptedTermsModal(true);
          setConsent(true);
        }}
      />
    </section>
  );
}
