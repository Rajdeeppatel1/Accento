import { X, HelpCircle, Globe, MessageCircle, Phone, Sparkles, BookOpen, Mic } from 'lucide-react';

const STEPS = [
  {
    icon: Globe,
    title: '1. City Styles',
    desc: 'Spin the globe or tap any city (like Bhopal, Indore, Lucknow, Patna, or Mumbai). Type or speak a sentence, tap Convert to adapt it into that city’s local dialect, and tap Listen to hear it.',
  },
  {
    icon: MessageCircle,
    title: '2. Talk (Voice Translator)',
    desc: 'Choose “You speak” and “They hear” languages or city accents, then tap the coral mic orb (or type below) for real-time translation and voice playback.',
  },
  {
    icon: Phone,
    title: '3. Live Call',
    desc: 'Pick a city accent, language, relationship, and talking style, then tap Start Call to have a live AI voice conversation in regional style.',
  },
  {
    icon: Sparkles,
    title: '4. Instant Voice Cloning',
    desc: 'Tap Clone Voice inside City Styles, Talk, or Live Call. Record or upload a clear 5–15 second clip, accept the terms, and use your cloned voice—or save your svc-... Voice Code to reuse on another device.',
  },
  {
    icon: BookOpen,
    title: '5. Learn & Add Accent',
    desc: 'Practice regional phrases and quizzes in Learn, or record and submit 5 local phrases in Add Accent to share your city’s authentic voice.',
  },
];

export default function TutorialModal({ isOpen, onClose }) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#1C2150]/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tutorial-modal-title"
      onClick={onClose}
    >
      <div
        className="accento-panel relative max-h-[90vh] w-full max-w-xl overflow-y-auto border-2 border-[#1C2150] bg-[#F4F6FA] p-5 text-[#1C2150] sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b-2 border-[#1C2150]/15 pb-4">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border-2 border-[#1C2150] bg-[#FF5533] text-[#1C2150]">
              <HelpCircle className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="tutorial-modal-title"
                className="text-xl font-extrabold text-[#1C2150]"
                style={{ fontFamily: 'var(--font-heading)' }}
              >
                How to Use Accento
              </h2>
              <p className="mt-0.5 text-xs font-semibold text-[#1C2150]/70">
                Quick guide to regional dialects, voice translation &amp; voice cloning
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close tutorial"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border-2 border-[#1C2150] bg-[#FFFFFF] text-[#1C2150] hover:bg-[#FF5533]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {STEPS.map(({ icon: Icon, title, desc }) => (
            <div
              key={title}
              className="flex items-start gap-3 rounded-[14px] border-2 border-[#1C2150]/15 bg-[#FFFFFF] p-3.5"
            >
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border-2 border-[#1C2150] bg-[#F4F6FA] text-[#FF5533]">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-[#1C2150]">{title}</h3>
                <p className="mt-0.5 text-xs leading-relaxed font-medium text-[#1C2150]/85">
                  {desc}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 flex items-center justify-between gap-3 rounded-[14px] border-2 border-[#1C2150]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-xs font-semibold text-[#1C2150]/80">
          <span className="inline-flex items-center gap-1.5">
            <Mic className="h-3.5 w-3.5 shrink-0 text-[#FF5533]" />
            Allow microphone access when using voice input, cloning, or Live Call.
          </span>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="accento-btn inline-flex w-full items-center justify-center border-2 border-[#1C2150] bg-[#FF5533] px-5 py-2.5 text-sm font-extrabold text-[#1C2150] sm:w-auto"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
}
