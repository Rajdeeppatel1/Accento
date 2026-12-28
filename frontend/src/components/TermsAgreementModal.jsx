import { useState, useEffect, useRef } from 'react';
import { X, ShieldCheck, FileText } from 'lucide-react';

export default function TermsAgreementModal({ isOpen, onClose, onAccept }) {
  const [canAccept, setCanAccept] = useState(false);
  const scrollRef = useRef(null);

  useEffect(() => {
    if (!isOpen) {
      setCanAccept(false);
      return;
    }
    const checkScroll = () => {
      const el = scrollRef.current;
      if (!el) return;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) {
        setCanAccept(true);
      }
    };
    const raf = requestAnimationFrame(checkScroll);
    return () => cancelAnimationFrame(raf);
  }, [isOpen]);

  if (!isOpen) return null;

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) {
      setCanAccept(true);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#1C2150]/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="terms-modal-title"
    >
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="accento-panel relative max-h-[90vh] w-full max-w-2xl overflow-y-auto border-2 border-[#1C2150] bg-[#F4F6FA] p-5 text-[#1C2150] sm:p-7"
      >
        <div className="flex items-start justify-between gap-3 border-b-2 border-[#1C2150]/15 pb-4">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border-2 border-[#1C2150] bg-[#FF5533] text-[#1C2150]">
              <FileText className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="terms-modal-title"
                className="text-xl font-extrabold text-[#1C2150]"
                style={{ fontFamily: 'var(--font-heading)' }}
              >
                Terms &amp; Conditions and Voice Usage Agreement
              </h2>
              <p className="mt-0.5 text-xs font-semibold text-[#1C2150]/70">
                Accento · Effective 2026 · Please read before cloning or submitting any voice
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close terms and agreement modal"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border-2 border-[#1C2150] bg-[#FFFFFF] text-[#1C2150] hover:bg-[#FF5533]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-xs leading-relaxed font-medium text-[#1C2150]/90 sm:text-sm">
          <section className="rounded-[14px] border-2 border-[#1C2150]/15 bg-[#FFFFFF] p-4">
            <h3 className="text-sm font-extrabold text-[#1C2150]">
              1. Voice Consent &amp; Permission to Use Your Voice
            </h3>
            <p className="mt-1.5">
              By recording, uploading, or submitting any voice clip on Accento (whether for{' '}
              <strong>Instant Voice Cloning</strong>, <strong>Live Call</strong>, or{' '}
              <strong>Add Accent</strong>), you confirm that the voice belongs to you or that you
              have explicit permission from the speaker.
            </p>
            <p className="mt-1.5">
              You voluntarily grant Accento and its operator a{' '}
              <strong>royalty-free, non-exclusive, worldwide permission</strong> to process,
              analyze, clone, synthesize speech from, and play back the submitted voice sample
              within Accento’s features and improvements. By accepting this agreement, you confirm
              that you will have <strong>no objection, royalty claim, or dispute later</strong>{' '}
              regarding Accento’s authorized use of the voice clip you submitted.
            </p>
          </section>

          <section className="rounded-[14px] border-2 border-[#1C2150]/15 bg-[#FFFFFF] p-4">
            <h3 className="text-sm font-extrabold text-[#1C2150]">
              2. Public Community Clips vs. Private Cloned Voices
            </h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              <li>
                <strong>Add Accent submissions:</strong> Clips and phrases submitted via the Add
                Accent tab are reviewed and, once approved, may be displayed publicly on Accento for
                community learning and regional dialect preservation.
              </li>
              <li>
                <strong>Instant Voice Cloning:</strong> Cloned voice IDs created in the Voice
                Cloning tool are stored locally in your browser for your own playback and Live Call
                sessions and are not listed publicly in other users’ dropdowns.
              </li>
            </ul>
          </section>

          <section className="rounded-[14px] border-2 border-[#1C2150]/15 bg-[#FFFFFF] p-4">
            <h3 className="text-sm font-extrabold text-[#1C2150]">
              3. AI Simulation Notice (Live Call &amp; Speech)
            </h3>
            <p className="mt-1.5">
              Live Call conversations and generated speech are <strong>AI-simulated outputs</strong>{' '}
              created for language exploration, practice, and personal interaction. They do not
              represent real statements by any living or real individual and must not be relied upon
              for legal, medical, financial, or emergency decisions.
            </p>
          </section>

          <section className="rounded-[14px] border-2 border-[#1C2150]/15 bg-[#FFFFFF] p-4">
            <h3 className="text-sm font-extrabold text-[#1C2150]">
              4. Prohibited Use &amp; User Responsibility
            </h3>
            <p className="mt-1.5">
              You agree <strong>not</strong> to upload anyone’s voice without their consent, and not
              to use Accento for impersonation, fraud, scams, harassment, defamation, hate speech,
              or deceptive misinformation. You take full responsibility for the audio you upload
              and the content you generate; Accento is not liable for unauthorized or unlawful use
              by any user.
            </p>
          </section>

          <section className="rounded-[14px] border-2 border-[#1C2150]/15 bg-[#FFFFFF] p-4">
            <h3 className="text-sm font-extrabold text-[#1C2150]">
              5. Disclaimer, Liability &amp; Removal Requests
            </h3>
            <p className="mt-1.5">
              Accento is provided “as is” without warranties of uninterrupted availability or
              accuracy. To the fullest extent permitted by law, Accento and its developer are not
              liable for any indirect, incidental, or consequential damages arising from use of
              the service. You may clear locally saved cloned voices from your browser anytime, or
              contact the Accento team to request removal of any approved public contribution.
            </p>
          </section>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5 border-t-2 border-[#1C2150]/15 pt-4">
          {onAccept && !canAccept ? (
            <span className="text-xs font-bold text-[#1C2150]/70">
              Scroll to the bottom to accept the agreement
            </span>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="accento-btn inline-flex items-center justify-center border-2 border-[#1C2150] bg-[#FFFFFF] px-4 py-2 text-xs font-extrabold text-[#1C2150]"
            >
              Close
            </button>
            {onAccept && (
              <button
                type="button"
                disabled={!canAccept}
                onClick={() => {
                  onAccept();
                  onClose?.();
                }}
                className="accento-btn inline-flex items-center justify-center gap-1.5 border-2 border-[#1C2150] bg-[#FF5533] px-4 py-2 text-xs font-extrabold text-[#1C2150] disabled:opacity-45"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>I Agree to Terms &amp; Voice Use</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
