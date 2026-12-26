import { Smartphone } from 'lucide-react';
import TabBar from './TabBar.jsx';

export default function Header({ activeTab, onChange }) {
  return (
    <header className="accento-panel flex flex-col gap-3 bg-[#1C2150] px-4 py-4 text-[#F4F6FA] sm:px-7 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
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

        <a
          href="/accento.apk"
          download="Accento.apk"
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-[14px] bg-[#FF5533] px-3 py-2 text-sm font-bold whitespace-nowrap text-[#1C2150] transition-transform active:translate-y-[4px] lg:hidden"
        >
          <Smartphone className="h-4 w-4 shrink-0" />
          <span>Download Android App</span>
        </a>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 lg:flex-nowrap lg:justify-end">
        <div className="w-full sm:w-auto">
          <TabBar activeTab={activeTab} onChange={onChange} />
        </div>
        <a
          href="/accento.apk"
          download="Accento.apk"
          className="hidden min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-[14px] bg-[#FF5533] px-4 py-2 text-sm font-bold whitespace-nowrap text-[#1C2150] transition-transform active:translate-y-[4px] lg:inline-flex"
        >
          <Smartphone className="h-4 w-4 shrink-0" />
          <span>Download Android App</span>
        </a>
      </div>
    </header>
  );
}
