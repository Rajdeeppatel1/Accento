const TABS = [
  { id: 'talk', label: 'Talk' },
  { id: 'live-call', label: 'Live Call' },
  { id: 'city-styles', label: 'City Styles' },
  { id: 'learn', label: 'Learn' },
  { id: 'add-accent', label: 'Add Accent' },
];

export default function TabBar({ activeTab, onChange }) {
  return (
    <nav aria-label="Primary modes">
      <div
        role="tablist"
        className="grid grid-cols-2 gap-1.5 rounded-[16px] bg-[#14183D]/55 p-1.5 sm:flex sm:flex-wrap sm:items-center sm:justify-center sm:gap-1 sm:p-1 xl:flex-nowrap"
      >
        {TABS.map(({ id, label }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`panel-${id}`}
              id={`tab-${id}`}
              onClick={() => onChange(id)}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[14px] px-4 py-2 text-sm font-bold whitespace-nowrap transition-transform active:translate-y-[4px] ${
                id === 'add-accent' ? 'col-span-2 sm:col-span-1' : ''
              } ${
                isActive
                  ? 'bg-[#FF5533] text-[#1C2150]'
                  : 'bg-transparent text-[#F4F6FA] hover:bg-[#4A5596]'
              }`}
            >
              <span>{label}</span>
              {id === 'live-call' && (
                <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-85" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500 ring-1 ring-white/80" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
