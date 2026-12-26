import TabBar from './TabBar.jsx';

export default function Header({ activeTab, onChange }) {
  return (
    <header className="accento-panel flex flex-col gap-3 bg-[#1C2150] px-5 py-4 text-[#F4F6FA] sm:flex-row sm:items-center sm:justify-between sm:px-7">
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

      <TabBar activeTab={activeTab} onChange={onChange} />
    </header>
  );
}
