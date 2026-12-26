import { useState } from 'react';
import Header from './components/Header.jsx';
import TalkTab from './components/TalkTab.jsx';
import CityStylesTab from './components/CityStylesTab.jsx';
import LearnTab from './components/LearnTab.jsx';
import AddAccentTab from './components/AddAccentTab.jsx';

export default function App() {
  const [activeTab, setActiveTab] = useState('city-styles');

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F4F6FA] text-[#1C2150]">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 pt-4 pb-8 sm:px-6 sm:pt-6">
        <Header activeTab={activeTab} onChange={setActiveTab} />

        <main className="mt-6 flex-1">
          {activeTab === 'talk' && <TalkTab />}
          {activeTab === 'city-styles' && <CityStylesTab />}
          {activeTab === 'learn' && <LearnTab />}
          {activeTab === 'add-accent' && <AddAccentTab />}
        </main>

        <footer className="mt-12 border-t-2 border-[#8B93B8]/40 pt-4 text-center text-sm text-[#1C2150]/80">
          <p>
            Audio is cached · Limit: 10 requests/min · Recordings are not stored after processing
          </p>
          <p className="mt-2 text-right text-xs font-semibold text-[#1C2150]">
            Developed by Rajdeep Patel
          </p>
        </footer>
      </div>
    </div>
  );
}
