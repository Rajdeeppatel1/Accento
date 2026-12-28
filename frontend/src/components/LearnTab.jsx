import { useState, useEffect, useRef } from 'react';
import {
  Play,
  Info,
  Mic,
  Trophy,
  Flame,
  Heart,
  Sparkles,
  RotateCcw,
  Volume2,
  BookOpen,
  Gamepad2,
  ArrowRight,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import {
  getPhrases,
  speakText,
  stopActiveAudio,
  beginAudioRequest,
  isCurrentAudioRequest,
  playManagedAudio,
} from '../api.js';
import { LoadingBanner, ErrorBanner } from './StatusFeedback.jsx';

const LANG_OPTIONS = [
  { id: 'hindi', label: 'Hindi', badge: 'AI voice' },
  { id: 'marathi', label: 'Marathi', badge: 'AI voice' },
  { id: 'bhojpuri', label: 'Bhojpuri', badge: 'Beta' },
];

const QUIZ_QUESTIONS = [
  {
    id: 'q-bundeli-1',
    region: 'Sagar · Bundelkhandi',
    phrase: 'हओ, चाय-माय पीबे चल रए।',
    transliteration: 'Hao, chai-maai peebe chal raye.',
    speakLang: 'hi-IN',
    styleId: 'sagar',
    prompt: 'Your Bundelkhandi friend says this when you suggest a break. What does "हओ" mean?',
    options: [
      'Yes, alright! Let us go grab tea & snacks',
      'No way, I am fasting today',
      'Call the police immediately',
      'My Wi-Fi is down',
    ],
    correctIndex: 0,
    rightMsg: 'Ek number! "हओ" is classic Bundeli for yes, and "चाय-माय" means tea + snacks.',
    wrongMsg: 'Arre दद्दा! "हओ" means "Yes", not a crisis. Never say no to चाय-माय!',
  },
  {
    id: 'q-bhopali-1',
    region: 'Bhopal · Bhopali',
    phrase: 'सुकून से बैठो साब, कोई लाइन नहीं है!',
    transliteration: 'Sukoon se baitho saab, koi line nahi hai!',
    speakLang: 'hi-IN',
    styleId: 'bhopal',
    prompt: 'A Bhopali friend tells you "कोई लाइन नहीं है" before a road trip. What are they saying?',
    options: [
      'No rush at all, relax!',
      'There is no Wi-Fi signal here',
      'Stand in a straight queue',
      'The metro track is closed',
    ],
    correctIndex: 0,
    rightMsg: 'Kya baat hai उस्ताद! In Bhopal, "कोई लाइन नहीं है" = zero tension, no hurry.',
    wrongMsg: 'Haha, Bhopali "लाइन" is not a queue or network — it means "no rush, chill!"',
  },
  {
    id: 'q-haryanvi-1',
    region: 'Rohtak · Haryanvi',
    phrase: 'मन्ने किमे कोन्या बेरा!',
    transliteration: 'Manne kime konya bera!',
    speakLang: 'hi-IN',
    styleId: 'rohtak',
    prompt: 'You ask your Haryanvi friend who ate the last samosa and they say this. Meaning?',
    options: [
      'I have no idea / I do not know anything!',
      'I ate twelve of them already',
      'Pass me the green chutney',
      'Let us go to the gym right now',
    ],
    correctIndex: 0,
    rightMsg: 'Sahi pakde! "किमे" = anything, "कोन्या" = no/not, "बेरा" = know.',
    wrongMsg: 'Arre ताऊ! "मन्ने किमे कोन्या बेरा" = classic "I know nothing!" defense.',
  },
  {
    id: 'q-bhojpuri-1',
    region: 'Bhojpur · Bhojpuri',
    phrase: 'रउआ तनिक इधर आईं, सब ठीक बा।',
    transliteration: 'Raua tanik idhar aain, sab theek ba.',
    speakLang: null,
    styleId: null,
    prompt: 'Someone calls you "रउआ" and offers "तनिक" space. How are they treating you?',
    options: [
      'Very respectfully — "रउआ" means respectful "you" and "तनिक" means a little',
      'They are challenging you to a wrestling match',
      'They think you are a lost tourist',
      'They are asking for your Aadhar card',
    ],
    correctIndex: 0,
    rightMsg: 'Shabaash! "रउआ" is the sweetest, most respectful "आप" in Bhojpuri.',
    wrongMsg: 'Nope! "रउआ" is pure respect, and "तनिक" just means "a little bit".',
  },
  {
    id: 'q-punjabi-1',
    region: 'Amritsar · Punjabi',
    phrase: 'ऐवें ई टेंशन ना लै पाजी, सब वधिया हो जाना!',
    transliteration: 'Aiven hi tension na lai paaji, sab vadhiya ho jaana!',
    speakLang: 'hi-IN',
    styleId: 'amritsar',
    prompt: 'Before your exam, your Amritsari friend drops this line. What does "ऐवें ई" mean?',
    options: [
      'For no reason / unnecessarily',
      'Study 18 hours a day',
      'Order extra butter naan',
      'Run away to Manali',
    ],
    correctIndex: 0,
    rightMsg: 'Chak de! "ऐवें ई" = for no reason, and "वधिया" = awesome!',
    wrongMsg: 'Oye यारा! Extra butter naan is always good, but "ऐवें ई" means "for no reason".',
  },
  {
    id: 'q-kolhapuri-1',
    region: 'Kolhapur · Marathi',
    phrase: 'काय राव, विषयच नाय! लय भारी!',
    transliteration: 'Kay rao, vishayach naay! Lay bhaari!',
    speakLang: 'mr-IN',
    styleId: 'kolhapur',
    prompt: 'You show your Kolhapuri friend your new project and they yell "विषयच नाय!". Good or bad?',
    options: [
      'Super good! It means "no doubt / next level / unmatched!"',
      'Bad — they think your topic is missing',
      'They want to change the subject',
      'They are hungry for misal pav',
    ],
    correctIndex: 0,
    rightMsg: 'Naad khula! "विषयच नाय" = unbeatable, and "लय भारी" = awesome!',
    wrongMsg: 'Hehe, "विषयच नाय" sounds like "no topic", but in Kolhapur it is the highest praise!',
  },
  {
    id: 'q-bagheli-1',
    region: 'Rewa · Bagheli',
    phrase: 'हमका तनिक अउर बतावा भैया, बने लगत है।',
    transliteration: 'Hamka tanik aur batawa bhaiya, bane lagat hai.',
    speakLang: 'hi-IN',
    styleId: 'rewa',
    prompt: 'In Rewa, someone says your story "बने लगत है". Should you stop or continue?',
    options: [
      'Keep going! "बने" means good/nice in Bagheli',
      'Stop immediately, you are boring them',
      'Start speaking in English',
      'Ask for the bill',
    ],
    correctIndex: 0,
    rightMsg: 'Bahut बढ़िया! In Bagheli, "बने" = good/pleasant, and "अउर" = more.',
    wrongMsg: 'Arre नहीं! "बने" means "good", so they are loving your story!',
  },
  {
    id: 'q-indori-1',
    region: 'Indore · Malwi',
    phrase: 'अरे भिया, पोहे-जलेबी खाए बिना दिन शुरू नईं होत!',
    transliteration: 'Are bhiya, pohe-jalebi khaaye bina din shuru nahi hot!',
    speakLang: 'hi-IN',
    styleId: 'indore',
    prompt: 'An Indori friend insists on this at 7 AM. What is "भिया" here?',
    options: [
      'Warm, friendly Indori way to say brother / buddy',
      'A secret spice added to poha',
      'The name of a famous bus stop',
      'A warning about traffic',
    ],
    correctIndex: 0,
    rightMsg: 'Bhiya ekdum sahi! Nothing starts in Indore without "भिया" and poha-jalebi.',
    wrongMsg: 'Haha, no secret spice — "भिया" is Indore’s universal word for buddy/brother!',
  },
  {
    id: 'q-bundeli-2',
    region: 'Sagar · Bundelkhandi',
    phrase: 'संजा हो गई, अब मोड़ा-मोड़ी घरै आ रए।',
    transliteration: 'Sanja ho gayi, ab moda-modi gharai aa raye.',
    speakLang: 'hi-IN',
    styleId: 'sagar',
    prompt: 'What time of day is "संजा" and who are "मोड़ा-मोड़ी"?',
    options: [
      'Evening time, and boys & girls (kids)',
      'Midnight, and two stray cats',
      'Morning, and the milkman',
      'Afternoon, and spicy samosas',
    ],
    correctIndex: 0,
    rightMsg: 'Wah! Straight from the Bundelkhandi audio: संजा = evening, मोड़ा/मोड़ी = boy/girl.',
    wrongMsg: 'Not quite! In Bundeli, "संजा" is evening and "मोड़ा-मोड़ी" means boys & girls.',
  },
  {
    id: 'q-mumbai-1',
    region: 'Mumbai · Mumbaiya Hindi',
    phrase: 'बॉस, टेंशन मत ले, कटिंग चाय पीके सेट करते हैं!',
    transliteration: 'Boss, tension mat le, cutting chai peeke set karte hain!',
    speakLang: 'hi-IN',
    styleId: 'mumbai',
    prompt: 'What is a "कटिंग चाय" in Mumbai?',
    options: [
      'A half-glass strong street tea',
      'Tea served with a pair of scissors',
      'Iced green tea in a mason jar',
      'Tea without any water',
    ],
    correctIndex: 0,
    rightMsg: 'Ekdum solid, boss! Half-glass cutting chai fixes 90% of Mumbai problems.',
    wrongMsg: 'Haha, no scissors involved — "cutting" is Mumbai’s iconic half-glass chai!',
  },
];

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildQuizDeck() {
  return shuffleArray(QUIZ_QUESTIONS).map((q) => {
    const tagged = q.options.map((text, idx) => ({
      text,
      isCorrect: idx === q.correctIndex,
    }));
    return {
      ...q,
      shuffledOptions: shuffleArray(tagged),
    };
  });
}

const LEARN_PROGRESS_KEY = 'accento_learn_progress_v1';

function loadLearnProgress() {
  try {
    const raw = localStorage.getItem(LEARN_PROGRESS_KEY);
    if (!raw) return { xp: 0, bestStreak: 0 };
    const parsed = JSON.parse(raw);
    return {
      xp: Number.isFinite(parsed?.xp) && parsed.xp >= 0 ? parsed.xp : 0,
      bestStreak: Number.isFinite(parsed?.bestStreak) && parsed.bestStreak >= 0 ? parsed.bestStreak : 0,
    };
  } catch {
    return { xp: 0, bestStreak: 0 };
  }
}

export default function LearnTab() {
  const [initialProgress] = useState(() => loadLearnProgress());
  const [mode, setMode] = useState('quiz'); // 'quiz' | 'phrasebook'
  const [selectedLang, setSelectedLang] = useState('hindi');
  const [phrases, setPhrases] = useState([]);
  const [isLoadingPhrases, setIsLoadingPhrases] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [playingId, setPlayingId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Gamified Quiz state
  const [deck, setDeck] = useState(() => buildQuizDeck());
  const [qIndex, setQIndex] = useState(0);
  const [selectedOpt, setSelectedOpt] = useState(null);
  const [xp, setXp] = useState(initialProgress.xp);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(initialProgress.bestStreak);
  const [correctCount, setCorrectCount] = useState(0);
  const [hearts, setHearts] = useState(3);
  const [quizAudioLoading, setQuizAudioLoading] = useState(false);
  const quizReqIdRef = useRef(0);

  useEffect(() => {
    try {
      localStorage.setItem(LEARN_PROGRESS_KEY, JSON.stringify({ xp, bestStreak }));
    } catch {
      // ignore storage errors
    }
  }, [xp, bestStreak]);

  async function loadPhrases() {
    setIsLoadingPhrases(true);
    setLoadError('');
    try {
      const data = await getPhrases();
      setPhrases(data.phrases || []);
    } catch (err) {
      setLoadError(err.message || 'Could not load phrases.');
    } finally {
      setIsLoadingPhrases(false);
    }
  }

  useEffect(() => {
    loadPhrases();
    return () => {
      stopActiveAudio();
    };
  }, []);

  const visiblePhrases = phrases.filter((item) => item.language === selectedLang);

  async function handlePlay(item) {
    setError('');
    setNotice('');
    quizReqIdRef.current += 1;
    setQuizAudioLoading(false);
    const token = beginAudioRequest();

    // Bhojpuri (Beta): play ONLY real recorded clips, never AI TTS.
    if (item.language === 'bhojpuri' || item.audio_type === 'recorded') {
      if (!item.audio_url) {
        setPlayingId(null);
        setNotice(
          'Bhojpuri (Beta) plays only real speaker recordings with permission. Recording not uploaded yet.'
        );
        return;
      }
      setPlayingId(item.id);
      try {
        await playManagedAudio(item.audio_url, {
          expectedToken: token,
          playbackRate: 0.85,
          onEnded: () => setPlayingId(null),
          onError: () => {
            setPlayingId(null);
            setError('Could not play this recorded clip.');
          },
        });
      } catch {
        if (isCurrentAudioRequest(token)) {
          setPlayingId(null);
          setError('Could not start audio playback.');
        }
      }
      return;
    }

    // Hindi & Marathi: call speakText for AI voice playback (slow speed)
    setPlayingId(item.id);
    try {
      const data = await speakText({
        text: item.phrase,
        language_code: item.language_code,
      });
      if (!isCurrentAudioRequest(token)) return;
      if (data.audio_base64) {
        await playManagedAudio(`data:audio/mp3;base64,${data.audio_base64}`, {
          expectedToken: token,
          playbackRate: 0.8,
          onEnded: () => setPlayingId(null),
          onError: () => {
            setPlayingId(null);
            setError('Could not play generated audio.');
          },
        });
      } else {
        setPlayingId(null);
        setNotice(
          data.message ||
            'Sample mode: connect POST /api/speak to hear slow AI playback.'
        );
      }
    } catch (err) {
      if (isCurrentAudioRequest(token)) {
        setPlayingId(null);
        setError(err.message || 'Could not load audio for this phrase.');
      }
    }
  }

  async function handlePlayQuizAudio(question) {
    if (!question?.speakLang || quizAudioLoading) return;
    const reqId = ++quizReqIdRef.current;
    setQuizAudioLoading(true);
    setPlayingId(null);
    setError('');
    const token = beginAudioRequest();
    try {
      const data = await speakText({
        text: question.phrase,
        language_code: question.speakLang,
        ...(question.styleId ? { styleId: question.styleId } : {}),
      });
      if (quizReqIdRef.current !== reqId || !isCurrentAudioRequest(token)) return;
      if (data.audio_base64) {
        setQuizAudioLoading(false);
        await playManagedAudio(`data:audio/mp3;base64,${data.audio_base64}`, {
          expectedToken: token,
          onError: () => setError('Could not play quiz audio.'),
        });
      }
    } catch (err) {
      if (quizReqIdRef.current === reqId && isCurrentAudioRequest(token)) {
        setError(err.message || 'Could not play quiz audio.');
      }
    } finally {
      if (quizReqIdRef.current === reqId) {
        setQuizAudioLoading(false);
      }
    }
  }

  function handleSelectOption(optIdx) {
    if (selectedOpt !== null) return;
    setSelectedOpt(optIdx);
    const chosen = deck[qIndex].shuffledOptions[optIdx];
    if (chosen.isCorrect) {
      const nextStreak = streak + 1;
      const bonus = nextStreak >= 3 ? 20 : nextStreak === 2 ? 15 : 10;
      setXp((prev) => prev + bonus);
      setStreak(nextStreak);
      setBestStreak((prev) => Math.max(prev, nextStreak));
      setCorrectCount((prev) => prev + 1);
    } else {
      setStreak(0);
      setHearts((prev) => Math.max(0, prev - 1));
    }
  }

  function handleNextQuestion() {
    setSelectedOpt(null);
    setError('');
    setQIndex((prev) => prev + 1);
  }

  function handleRestartQuiz() {
    setDeck(buildQuizDeck());
    setQIndex(0);
    setSelectedOpt(null);
    setStreak(0);
    setCorrectCount(0);
    setHearts(3);
    setError('');
  }

  const isQuizFinished = qIndex >= deck.length || hearts === 0;
  const currentQ = !isQuizFinished ? deck[qIndex] : null;
  const accuracy = deck.length > 0 ? Math.round((correctCount / deck.length) * 100) : 0;

  let rankTitle = 'Tourist Mode';
  let rankDesc = 'Time for a chai-tapri crash course across India.';
  if (accuracy >= 80) {
    rankTitle = 'Desi Dialect Legend';
    rankDesc = 'You could bargain in Sagar, chill in Bhopal, and vibe in Kolhapur.';
  } else if (accuracy >= 50) {
    rankTitle = 'Chai-Tapri Regular';
    rankDesc = 'Solid street-smart Hindi and regional instincts.';
  }

  return (
    <section
      id="panel-learn"
      role="tabpanel"
      aria-labelledby="tab-learn"
      className="space-y-6"
    >
      {/* Mode Switcher: Boli Quiz vs Phrasebook */}
      <div className="grid grid-cols-2 gap-3 rounded-[22px] border-2 border-[#1C2150] bg-[#FFFFFF] p-2">
        <button
          type="button"
          onClick={() => setMode('quiz')}
          className={`accento-btn inline-flex items-center justify-center gap-2 border-2 border-[#1C2150] px-4 py-2 text-sm font-bold ${
            mode === 'quiz'
              ? 'bg-[#FF5533] text-[#1C2150]'
              : 'bg-[#F4F6FA] text-[#1C2150] hover:bg-[#FFFFFF]'
          }`}
        >
          <Gamepad2 className="h-4 w-4 shrink-0" />
          <span>Boli Quiz</span>
        </button>

        <button
          type="button"
          onClick={() => setMode('phrasebook')}
          className={`accento-btn inline-flex items-center justify-center gap-2 border-2 border-[#1C2150] px-4 py-2 text-sm font-bold ${
            mode === 'phrasebook'
              ? 'bg-[#FF5533] text-[#1C2150]'
              : 'bg-[#F4F6FA] text-[#1C2150] hover:bg-[#FFFFFF]'
          }`}
        >
          <BookOpen className="h-4 w-4 shrink-0" />
          <span>Phrasebook</span>
        </button>
      </div>

      {mode === 'quiz' ? (
        <div className="space-y-5">
          {/* Gamified HUD */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border-2 border-[#1C2150] bg-[#FFFFFF] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#1C2150] bg-[#FF5533] px-3.5 py-1 text-xs font-extrabold text-[#1C2150]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>{xp} XP</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#1C2150] bg-[#1C2150] px-3.5 py-1 text-xs font-extrabold text-[#F4F6FA]">
                <Flame className="h-3.5 w-3.5 text-[#FF5533]" />
                <span>{streak}x Streak</span>
              </span>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5" aria-label={`${hearts} lives left`}>
                {[0, 1, 2].map((idx) => (
                  <Heart
                    key={idx}
                    className={`h-5 w-5 ${
                      idx < hearts
                        ? 'fill-[#FF5533] text-[#1C2150]'
                        : 'text-[#8B93B8]'
                    }`}
                  />
                ))}
              </div>
              {!isQuizFinished && (
                <span className="text-sm font-bold tabular-nums text-[#1C2150]">
                  {qIndex + 1} / {deck.length}
                </span>
              )}
            </div>
          </div>

          <ErrorBanner message={error} onDismiss={() => setError('')} />

          {isQuizFinished ? (
            <div className="accento-panel space-y-5 bg-[#1C2150] p-6 text-center text-[#F4F6FA] sm:p-8">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#FF5533] text-[#1C2150]">
                <Trophy className="h-8 w-8" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-[#F4F6FA]/75">
                  {hearts === 0 ? 'Out of Hearts' : 'Round Complete'}
                </p>
                <h2 className="mt-1 text-3xl font-extrabold text-[#F4F6FA]">
                  {rankTitle}
                </h2>
                <p className="mt-1 text-base text-[#F4F6FA]/85">{rankDesc}</p>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-[14px] bg-[#4A5596]/45 p-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs font-bold text-[#F4F6FA]/75">Score</p>
                  <p className="text-2xl font-extrabold text-[#FF5533]">{xp} XP</p>
                </div>
                <div>
                  <p className="text-xs font-bold text-[#F4F6FA]/75">Correct</p>
                  <p className="text-2xl font-extrabold text-[#F4F6FA]">
                    {correctCount}/{deck.length}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold text-[#F4F6FA]/75">Best Streak</p>
                  <p className="text-2xl font-extrabold text-[#F4F6FA]">
                    {bestStreak}x
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleRestartQuiz}
                className="accento-btn inline-flex w-full items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#FF5533] px-5 py-3 text-base font-extrabold text-[#1C2150]"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Play Again (Shuffle)</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Left Column: Navy Question Panel */}
              <article className="accento-panel flex flex-col justify-between space-y-4 bg-[#1C2150] p-6 text-[#F4F6FA]">
                <div className="space-y-4">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#4A5596]">
                    <div
                      className="h-full rounded-full bg-[#FF5533] transition-all duration-300"
                      style={{ width: `${((qIndex + 1) / deck.length) * 100}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full bg-[#FF5533] px-3.5 py-1 text-xs font-extrabold text-[#1C2150]">
                      {currentQ.region}
                    </span>
                    {currentQ.speakLang && (
                      <button
                        type="button"
                        disabled={quizAudioLoading}
                        onClick={() => handlePlayQuizAudio(currentQ)}
                        className="accento-btn inline-flex items-center gap-1.5 border-2 border-[#1C2150] bg-[#F4F6FA] px-3.5 py-1.5 text-xs font-bold text-[#1C2150] disabled:opacity-50"
                      >
                        <Volume2 className="h-4 w-4" />
                        <span>{quizAudioLoading ? 'Loading...' : 'Hear phrase'}</span>
                      </button>
                    )}
                  </div>

                  <div className="rounded-[14px] bg-[#4A5596]/45 p-4">
                    <p className="text-xl font-extrabold leading-snug text-[#F4F6FA]">
                      &ldquo;{currentQ.phrase}&rdquo;
                    </p>
                    <p className="mt-1.5 text-sm font-semibold text-[#FF5533]">
                      {currentQ.transliteration}
                    </p>
                  </div>

                  <p className="text-base font-semibold text-[#F4F6FA]/95">
                    {currentQ.prompt}
                  </p>
                </div>
              </article>

              {/* Right Column: Options & Feedback */}
              <div className="accento-panel-soft flex flex-col justify-between space-y-4 border-2 border-[#1C2150] bg-[#FFFFFF] p-6">
                <div className="space-y-3">
                  {currentQ.shuffledOptions.map((opt, idx) => {
                    const isAnswered = selectedOpt !== null;
                    const isPicked = selectedOpt === idx;
                    let btnClass =
                      'bg-[#F4F6FA] text-[#1C2150] hover:bg-[#FFFFFF]';
                    if (isAnswered) {
                      if (opt.isCorrect) {
                        btnClass = 'bg-[#1C2150] text-[#F4F6FA]';
                      } else if (isPicked) {
                        btnClass = 'bg-[#FF5533] text-[#1C2150]';
                      } else {
                        btnClass = 'bg-[#F4F6FA] text-[#8B93B8] opacity-65';
                      }
                    }

                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={isAnswered}
                        onClick={() => handleSelectOption(idx)}
                        className={`accento-btn flex w-full items-center justify-between gap-3 border-2 border-[#1C2150] px-4 py-3 text-left text-sm font-bold ${btnClass}`}
                      >
                        <span className="min-w-0 flex-1">{opt.text}</span>
                        {isAnswered && opt.isCorrect && (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#FF5533]" />
                        )}
                        {isAnswered && isPicked && !opt.isCorrect && (
                          <XCircle className="h-4 w-4 shrink-0 text-[#1C2150]" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {selectedOpt !== null && (
                  <div className="space-y-3 border-t-2 border-[#F4F6FA] pt-4">
                    <div className="rounded-[14px] border-2 border-[#1C2150] bg-[#F4F6FA] px-4 py-3 text-sm font-semibold text-[#1C2150]">
                      {deck[qIndex].shuffledOptions[selectedOpt].isCorrect
                        ? currentQ.rightMsg
                        : currentQ.wrongMsg}
                    </div>
                    <button
                      type="button"
                      onClick={handleNextQuestion}
                      className="accento-btn inline-flex w-full items-center justify-center gap-2 border-2 border-[#1C2150] bg-[#FF5533] px-4 py-2.5 text-sm font-extrabold text-[#1C2150]"
                    >
                      <span>
                        {qIndex + 1 >= deck.length || hearts === 0
                          ? 'See Results'
                          : 'Next Question'}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Language filter */}
          <div className="accento-panel-soft border-2 border-[#1C2150] bg-[#FFFFFF] p-5">
            <p className="text-xs font-bold uppercase tracking-wide text-[#1C2150]/75">
              Choose a language
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              {LANG_OPTIONS.map((lang) => {
                const isSelected = lang.id === selectedLang;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => {
                      setSelectedLang(lang.id);
                      setError('');
                      setNotice('');
                    }}
                    className={`accento-chip inline-flex items-center gap-2 border-2 border-[#1C2150] px-4 py-2 text-sm font-bold ${
                      isSelected
                        ? 'bg-[#FF5533] text-[#1C2150]'
                        : 'bg-[#F4F6FA] text-[#1C2150] hover:bg-[#FFFFFF]'
                    }`}
                  >
                    <span>{lang.label}</span>
                    <span className="rounded-full bg-[#1C2150] px-2 py-0.5 text-[10px] font-bold text-[#F4F6FA]">
                      {lang.badge}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedLang === 'bhojpuri' && (
              <div className="mt-4 flex items-start gap-2 rounded-[14px] border-2 border-[#1C2150] bg-[#F4F6FA] px-4 py-3 text-xs font-semibold text-[#1C2150]">
                <Mic className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5533]" />
                <span>
                  Bhojpuri (Beta): Checked phrases only. Plays only real voice recordings with permission — no AI voice.
                </span>
              </div>
            )}
          </div>

          {isLoadingPhrases && <LoadingBanner message="Loading phrases..." />}
          {loadError && (
            <div className="space-y-3">
              <ErrorBanner message={loadError} />
              <button
                type="button"
                onClick={loadPhrases}
                className="accento-btn inline-flex items-center justify-center border-2 border-[#1C2150] bg-[#FFFFFF] px-4 py-2 text-sm font-bold text-[#1C2150]"
              >
                Retry
              </button>
            </div>
          )}
          {!isLoadingPhrases && playingId && (
            <LoadingBanner message="Loading slow audio..." />
          )}
          <ErrorBanner message={error} onDismiss={() => setError('')} />

          {notice && (
            <div className="flex items-start gap-2 rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] px-4 py-3 text-sm font-semibold text-[#1C2150]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5533]" />
              <span>{notice}</span>
            </div>
          )}

          {/* Phrase cards (2 cols desktop, 1 col phone) */}
          {!isLoadingPhrases && !loadError && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {visiblePhrases.map((item) => {
                const isRecordedOnly =
                  item.language === 'bhojpuri' || item.audio_type === 'recorded';
                const isMissingClip = isRecordedOnly && !item.audio_url;

                return (
                  <article
                    key={item.id}
                    className="accento-panel flex items-start justify-between gap-3 bg-[#1C2150] p-5 text-[#F4F6FA]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xl font-extrabold leading-snug text-[#F4F6FA]">
                          {item.phrase}
                        </p>
                        {isRecordedOnly && (
                          <span className="rounded-full bg-[#FF5533] px-2.5 py-0.5 text-[10px] font-extrabold text-[#1C2150]">
                            Beta
                          </span>
                        )}
                      </div>

                      {item.transliteration && (
                        <p className="mt-1 text-sm font-bold text-[#FF5533]">
                          {item.transliteration}
                        </p>
                      )}

                      <p className="mt-1 text-sm text-[#F4F6FA]/90">{item.meaning}</p>

                      <p className="mt-2 text-xs font-semibold text-[#F4F6FA]/70">
                        {isRecordedOnly
                          ? isMissingClip
                            ? 'Real recording only · clip coming soon'
                            : 'Real speaker recording (with permission)'
                          : 'Slow AI voice playback'}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={playingId === item.id}
                      onClick={() => handlePlay(item)}
                      aria-label={`Play ${item.phrase}`}
                      className="accento-btn inline-flex shrink-0 items-center gap-1.5 border-2 border-[#1C2150] bg-[#FF5533] px-4 py-2 text-xs font-extrabold text-[#1C2150] disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>Play</span>
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
