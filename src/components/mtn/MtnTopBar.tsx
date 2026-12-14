import { ArrowLeft } from 'lucide-react';

export type MtnActiveView = 'dashboard' | 'wizard';

interface MtnTopBarProps {
  activeView: MtnActiveView;
  onNavigate: (view: MtnActiveView) => void;
  onReturnToCerebus: () => void;
}

export function MtnTopBar({
  activeView,
  onNavigate,
  onReturnToCerebus,
}: MtnTopBarProps) {
  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Brand Wordmark + Back Link */}
        <div className="flex items-center gap-3 sm:gap-4 shrink-0">
          <button
            type="button"
            onClick={onReturnToCerebus}
            title="Return to Cerebus Ledger"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-[#1A1A1A] bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Cerebus Ledger</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="text-lg font-extrabold tracking-tight text-[#1A1A1A] whitespace-nowrap shrink-0 cursor-pointer"
          >
            MTN Business
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex items-center gap-5 sm:gap-6 text-sm font-medium text-slate-600 overflow-x-auto">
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
      </div>
    </header>
  );
}
