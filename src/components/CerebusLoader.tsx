import { CerebusAnimatedLogo } from './CerebusAnimatedLogo';

interface CerebusLoaderProps {
  label?: string;
  sublabel?: string;
  compact?: boolean;
}

export function CerebusLoader({
  label = 'Synchronizing Ledger',
  sublabel = 'Cerebus Cyber Forensics · Payment & Compliance Control',
  compact = false,
}: CerebusLoaderProps) {
  if (compact) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-8">
        <CerebusAnimatedLogo variant="emblem" size="lg" intensity="active" />
        <p className="text-xs font-medium text-slate-600">{label}</p>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col items-center justify-center py-16 px-6 text-center"
      role="status"
      aria-live="polite"
    >
      <div className="relative flex flex-col items-center gap-5 bg-white border border-slate-200 rounded-xl px-10 py-8 max-w-sm w-full">
        <CerebusAnimatedLogo variant="stacked" size="md" intensity="active" />

        <div className="space-y-1">
          <p className="text-sm font-semibold text-slate-900 tracking-tight">
            {label}
          </p>
          <p className="text-xs text-slate-500">{sublabel}</p>
        </div>

        <div className="w-full h-1 bg-slate-100 rounded-full overflow-hidden">
          <div className="h-full w-2/5 bg-[#0812B8] cerebus-progress-bar rounded-full" />
        </div>
      </div>
    </div>
  );
}
