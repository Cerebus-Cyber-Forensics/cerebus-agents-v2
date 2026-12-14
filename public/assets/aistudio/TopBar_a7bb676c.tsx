export type ActiveView = 'signup' | 'wizard' | 'dashboard';

interface TopBarProps {
  activeView: ActiveView;
  onNavigate: (view: ActiveView) => void;
  onNewApplication: () => void;
}

export function TopBar({ activeView, onNavigate, onNewApplication }: TopBarProps) {
  return (
    <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
      <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('signup')}
          className="text-lg font-extrabold tracking-tight text-[#1A1A1A] whitespace-nowrap shrink-0 cursor-pointer"
        >
          MTN Business
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav className="flex items-center gap-6 text-sm font-medium text-slate-600 overflow-x-auto">
          <button
            type="button"
            onClick={() => onNavigate('signup')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 cursor-pointer ${
              activeView === 'signup'
                ? 'text-[#1A1A1A] font-semibold border-[#FFCB05]'
                : 'border-transparent hover:text-[#1A1A1A]'
            }`}
          >
            Sign Up
          </button>
          <button
            type="button"
            onClick={() => onNavigate('wizard')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 cursor-pointer ${
              activeView === 'wizard'
                ? 'text-[#1A1A1A] font-semibold border-[#FFCB05]'
                : 'border-transparent hover:text-[#1A1A1A]'
            }`}
          >
            Onboarding
          </button>
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 cursor-pointer ${
              activeView === 'dashboard'
                ? 'text-[#1A1A1A] font-semibold border-[#FFCB05]'
                : 'border-transparent hover:text-[#1A1A1A]'
            }`}
          >
            Applications
          </button>
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onNewApplication}
            className="px-4 py-2 text-xs sm:text-sm font-bold text-[#1A1A1A] bg-[#FFCB05] hover:bg-[#F5B700] rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            New Application
          </button>
        </div>
      </div>
    </header>
  );
}
