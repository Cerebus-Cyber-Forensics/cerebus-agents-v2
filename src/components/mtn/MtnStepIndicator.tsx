import { Briefcase, FileText, Smartphone, User, Wrench } from 'lucide-react';

interface MtnStepIndicatorProps {
  step: 1 | 2 | 3 | 4 | 5;
  category: string;
}

const ICONS = {
  1: Wrench,
  2: Smartphone,
  3: Briefcase,
  4: User,
  5: FileText,
} as const;

export function MtnStepIndicator({ step, category }: MtnStepIndicatorProps) {
  const Icon = ICONS[step];

  return (
    <div className="flex items-start gap-4 mb-10">
      <div className="w-12 h-12 sm:w-[54px] sm:h-[54px] shrink-0 rounded-full border-[1.5px] border-[#1A1A1A] flex items-center justify-center text-[#1A1A1A]">
        <Icon className="w-5 h-5 sm:w-6 sm:h-6" strokeWidth={1.8} />
      </div>
      <div className="pt-0.5">
        <div className="text-xs sm:text-sm tracking-[1.4px] font-bold text-[#1A1A1A] flex items-center gap-2.5 tabular-nums">
          <span>{step} OF 5</span>
          <span className="text-slate-300 font-normal" aria-hidden="true">
            ·
          </span>
          <span className="text-slate-500 font-medium tracking-wide">{category}</span>
        </div>
        <div className="flex items-center gap-2.5 mt-3.5" aria-hidden="true">
          {[1, 2, 3, 4, 5].map((dot) => {
            const isDone = dot < step;
            const isCurrent = dot === step;
            return (
              <span
                key={dot}
                className={`w-[11px] h-[11px] rounded-full block transition-colors ${
                  isDone
                    ? 'bg-[#FFCB05]'
                    : isCurrent
                      ? 'bg-white ring-2 ring-inset ring-[#FFCB05]'
                      : 'bg-slate-200'
                }`}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
