import TabBar from './TabBar.jsx';

export default function Header({ activeTab, onChange }) {
  return (
    <header className="accento-panel flex flex-col gap-3 bg-[#1C2150] px-5 py-4 text-[#F4F6FA] sm:flex-row sm:items-center sm:justify-between sm:px-7">
      <div className="flex items-center justify-between">
        <span
          className="text-2xl font-extrabold tracking-tight text-[#F4F6FA] sm:text-3xl"
          style={{ fontFamily: 'var(--font-heading)' }}
        >
          Accento<span className="text-[#FF5533]">.</span>
        </span>
      </div>

      <TabBar activeTab={activeTab} onChange={onChange} />
    </header>
  );
}
