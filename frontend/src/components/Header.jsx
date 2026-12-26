import { useState, useEffect } from 'react';
import { Download, Smartphone } from 'lucide-react';
import TabBar from './TabBar.jsx';

export default function Header({ activeTab, onChange }) {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [installTip, setInstallTip] = useState('');

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    if (standalone) {
      setIsInstalled(true);
      return;
    }

    const ios =
      /iphone|ipad|ipod/i.test(window.navigator.userAgent) && !window.MSStream;
    setIsIos(ios);

    function handleBeforeInstall(e) {
      e.preventDefault();
      setDeferredPrompt(e);
      setInstallTip('');
    }

    function handleAppInstalled() {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setInstallTip('');
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  async function handleInstallClick() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
      }
      setDeferredPrompt(null);
      return;
    }
    if (isIos) {
      setInstallTip((prev) =>
        prev ? '' : 'On iPhone: tap Share -> Add to Home Screen.'
      );
      return;
    }
    setInstallTip((prev) =>
      prev
        ? ''
        : 'Open your browser menu (three dots / address bar install icon) -> Install Accento.'
    );
  }

  return (
    <div className="space-y-3">
      <header className="accento-panel flex flex-col gap-3 bg-[#1C2150] px-5 py-4 text-[#F4F6FA] sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <div className="flex items-center justify-between gap-3">
          <div>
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

          <div className="flex flex-wrap items-center gap-2 sm:hidden">
            <a
              href="/accento.apk"
              download="Accento.apk"
              className="accento-btn inline-flex items-center gap-1.5 border-2 border-[#1C2150] bg-[#F4F6FA] px-3 py-1.5 text-xs font-extrabold text-[#1C2150]"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>Download Android App</span>
            </a>
            {!isInstalled && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="accento-btn inline-flex items-center gap-1.5 border-2 border-[#1C2150] bg-[#FF5533] px-3 py-1.5 text-xs font-extrabold text-[#1C2150]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Install app</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <TabBar activeTab={activeTab} onChange={onChange} />
          <a
            href="/accento.apk"
            download="Accento.apk"
            className="accento-btn hidden items-center gap-1.5 border-2 border-[#1C2150] bg-[#F4F6FA] px-3.5 py-2 text-xs font-extrabold text-[#1C2150] sm:inline-flex"
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>Download Android App</span>
          </a>
          {!isInstalled && (
            <button
              type="button"
              onClick={handleInstallClick}
              className="accento-btn hidden items-center gap-1.5 border-2 border-[#1C2150] bg-[#FF5533] px-3.5 py-2 text-xs font-extrabold text-[#1C2150] sm:inline-flex"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install app</span>
            </button>
          )}
        </div>
      </header>

      {installTip && !isInstalled && (
        <div
          role="status"
          className="rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] px-4 py-2.5 text-sm font-bold text-[#1C2150]"
        >
          {installTip}
        </div>
      )}
    </div>
  );
}
