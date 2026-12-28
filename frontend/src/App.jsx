import { useState } from 'react';
import Header from './components/Header.jsx';
import TalkTab from './components/TalkTab.jsx';
import LiveCallTab from './components/LiveCallTab.jsx';
import CityStylesTab from './components/CityStylesTab.jsx';
import LearnTab from './components/LearnTab.jsx';
import AddAccentTab from './components/AddAccentTab.jsx';
import TermsAgreementModal from './components/TermsAgreementModal.jsx';
import TutorialModal from './components/TutorialModal.jsx';

export default function App() {
  const [activeTab, setActiveTab] = useState('city-styles');
  const [isTermsOpen, setIsTermsOpen] = useState(false);
  const [isTutorialOpen, setIsTutorialOpen] = useState(false);

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F4F6FA] text-[#1C2150]">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-3.5 pt-3.5 pb-8 sm:px-6 sm:pt-6">
        <Header
          activeTab={activeTab}
          onChange={setActiveTab}
          onOpenTutorial={() => setIsTutorialOpen(true)}
        />

        <main className="mt-6 flex-1">
          {activeTab === 'talk' && <TalkTab />}
          {activeTab === 'live-call' && <LiveCallTab />}
          {activeTab === 'city-styles' && <CityStylesTab />}
          {activeTab === 'learn' && <LearnTab />}
          {activeTab === 'add-accent' && <AddAccentTab />}
        </main>

        <footer className="mt-12 border-t-2 border-[#8B93B8]/40 pt-4 text-center text-sm text-[#1C2150]/80">
          <p>
            Audio is cached · Limit: 10 requests/min ·{' '}
            <button
              type="button"
              onClick={() => setIsTermsOpen(true)}
              className="font-bold text-[#1C2150] underline decoration-[#FF5533] decoration-2 underline-offset-2 hover:text-[#FF5533]"
            >
              Terms &amp; Voice Usage Agreement
            </button>
          </p>
          <p className="mt-2 text-center text-xs font-semibold text-[#1C2150] sm:text-right">
            Developed by Rajdeep Patel
          </p>
        </footer>
      </div>

      <TermsAgreementModal
        isOpen={isTermsOpen}
        onClose={() => setIsTermsOpen(false)}
      />

      <TutorialModal
        isOpen={isTutorialOpen}
        onClose={() => setIsTutorialOpen(false)}
      />
    </div>
  );
}
