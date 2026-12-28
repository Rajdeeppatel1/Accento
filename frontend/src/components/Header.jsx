import { Smartphone, HelpCircle } from 'lucide-react';
import TabBar from './TabBar.jsx';

export default function Header({ activeTab, onChange, onOpenTutorial }) {
  return (
    <header className="accento-panel flex flex-wrap items-center justify-between gap-3 bg-[#1C2150] px-4 py-3.5 text-[#F4F6FA] sm:px-6 xl:flex-nowrap">
      <div className="order-1 min-w-0 shrink-0">
        <span
          className="text-2xl font-extrabold tracking-tight text-[#F4F6FA] sm:text-3xl"
          style={{ fontFamily: 'var(--font-heading)' }}
        >
          Accento<span className="text-[#FF5533]">.</span>
        </span>
        <p className="text-xs font-semibold text-[#F4F6FA]/80">
          Every city has a voice.
        </p>
      </div>

      <div className="order-3 w-full xl:order-2 xl:w-auto">
        <TabBar activeTab={activeTab} onChange={onChange} />
      </div>

      <div className="order-2 flex shrink-0 flex-col-reverse items-end gap-1.5 sm:flex-row sm:items-center sm:gap-2.5 xl:order-3">
        <button
          type="button"
          onClick={onOpenTutorial}
          className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-full border border-[#8B93B8]/60 bg-[#4A5596]/55 px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap text-[#F4F6FA] transition-colors hover:border-[#FF5533] hover:bg-[#FF5533] hover:text-[#1C2150]"
        >
          <HelpCircle className="h-3.5 w-3.5 shrink-0" />
          <span>How to Use</span>
        </button>

        <a
          href="/accento.apk"
          download="Accento.apk"
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-[14px] bg-[#FF5533] px-4 py-2 text-sm font-bold whitespace-nowrap text-[#1C2150] transition-transform hover:bg-[#FF7052] active:translate-y-[4px]"
        >
          <Smartphone className="h-4 w-4 shrink-0" />
          <span>Download App</span>
        </a>
      </div>
    </header>
  );
}
