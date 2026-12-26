const TABS = [
  { id: 'talk', label: 'Talk' },
  { id: 'city-styles', label: 'City Styles' },
  { id: 'learn', label: 'Learn' },
  { id: 'add-accent', label: 'Add Accent' },
];

export default function TabBar({ activeTab, onChange }) {
  return (
    <nav aria-label="Primary modes">
      <div role="tablist" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2">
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
              className={`min-h-[44px] rounded-[14px] px-4 py-2 text-sm font-bold transition-transform active:translate-y-[4px] ${
                isActive
                  ? 'bg-[#FF5533] text-[#1C2150]'
                  : 'bg-transparent text-[#F4F6FA] hover:bg-[#4A5596]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
