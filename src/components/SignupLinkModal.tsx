import { useMemo, useState } from 'react';
import { Check, Copy, Link2, Users, X } from 'lucide-react';
import { UserAccount } from '../types';

interface SignupLinkModalProps {
  activeCycle: string;
  actor: UserAccount;
  onClose: () => void;
  onToast: (message: string) => void;
}

export function SignupLinkModal({ onClose, onToast }: SignupLinkModalProps) {
  const [copied, setCopied] = useState(false);

  const genericSignupUrl = useMemo(() => {
    const url = new URL(window.location.origin);
    url.searchParams.set('mode', 'signup');
    return url.toString();
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(genericSignupUrl);
      setCopied(true);
      onToast('Copied generic signup link to clipboard.');
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      onToast('Select and copy the signup link manually.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0812B8]/10 text-[#0812B8] flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Generic Signup Link
              </h2>
              <p className="text-xs text-slate-500">
                One shared link for unlimited signups. Update user roles anytime in Team Access.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-emerald-900">
                Public Signup URL
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-800">
                <Users className="w-3 h-3" />
                Unlimited signups
              </span>
            </div>

            <div className="flex items-stretch gap-2">
              <input
                type="text"
                readOnly
                value={genericSignupUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono text-slate-800 bg-white border border-emerald-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0812B8] hover:bg-[#060E94] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            Anyone using this link completes onboarding with standard access. Super Users can adjust their role later under <span className="font-medium text-slate-700">Team Access</span> (Admins can submit a Change Request).
          </p>
        </div>
      </div>
    </div>
  );
}
