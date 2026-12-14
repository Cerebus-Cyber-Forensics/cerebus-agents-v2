import { LogOut, PauseCircle, ShieldCheck } from 'lucide-react';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase';

export function DatabasePausedView() {
  const hasSignedInUser = Boolean(auth.currentUser);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6 text-center shadow-xs">
        <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
          <PauseCircle className="w-7 h-7" />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">
            System Maintenance
          </p>
          <h1 className="text-xl font-semibold text-slate-900">
            Database Temporarily Paused
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            The Cerebus Agent Ledger database is currently paused. Live data
            syncing, onboarding forms, document uploads, and banking
            confirmations are temporarily disabled until resumed by an
            administrator.
          </p>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-left flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs text-slate-600">
            <p className="font-semibold text-slate-800">
              All existing records remain safely preserved
            </p>
            <p>
              No agent profiles, banking records, uploaded documents, or audit
              logs were modified or removed. Access rules are locked to prevent
              all reads and writes while paused.
            </p>
          </div>
        </div>

        {hasSignedInUser && (
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out Current Session</span>
          </button>
        )}
      </div>
    </div>
  );
}
