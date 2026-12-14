import { useState } from 'react';
import { AlertCircle, Check, Copy, Lock, ShieldCheck } from 'lucide-react';
import { verifyAgentWithCerebus } from '../services/cerebusClient';
import { authenticateAgent } from '../services/mtnGateway';
import {
  CEREBUS_DEALER_CODE,
  getDailySessionId,
  type AgentSessionInfo,
} from '../types/onboarding';

interface AgentSignUpProps {
  activeSession: AgentSessionInfo | null;
  onComplete: (session: AgentSessionInfo) => void;
  onContinueExisting: () => void;
}

export function AgentSignUp({
  activeSession,
  onComplete,
  onContinueExisting,
}: AgentSignUpProps) {
  const [agentCode, setAgentCode] = useState(activeSession?.agentCode ?? '');
  const [dailySessionId] = useState(() => activeSession?.dailySessionId || getDailySessionId());
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const cleanCode = agentCode.trim();
  const isValidCode = /^[A-Za-z0-9]{4,9}$/.test(cleanCode);

  const handleCopySession = async () => {
    try {
      await navigator.clipboard.writeText(dailySessionId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidCode || submitting) return;

    setErrorMsg('');
    setSubmitting(true);
    try {
      const cerebusRes = await verifyAgentWithCerebus(cleanCode);
      if (cerebusRes.configured && !cerebusRes.verified) {
        setErrorMsg(
          cerebusRes.reason ||
            'Agent code could not be verified in the Cerebus Payment & Compliance Ledger.'
        );
        return;
      }

      const authRes = await authenticateAgent(cleanCode);
      const mode = authRes.ok ? (authRes.live ? 'live' : 'demo') : 'offline';
      onComplete({
        agentCode: cleanCode,
        dailySessionId,
        dealerCode: CEREBUS_DEALER_CODE,
        gatewayMode: mode,
        signedUpAt: new Date().toISOString(),
        agentName: cerebusRes.agent?.fullName,
        complianceStatus: cerebusRes.agent?.complianceStatus,
        cerebusVerified: cerebusRes.configured && cerebusRes.verified,
      });
    } catch {
      setErrorMsg('Unable to verify agent session right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="max-w-[560px] mx-auto px-5 sm:px-6 py-12 sm:py-16">
      <div className="mb-8">
        <div className="text-xs font-bold tracking-[1.4px] uppercase text-slate-500 mb-2">
          Agent Access · Daily Session
        </div>
        <h1 className="text-3xl sm:text-[38px] font-extrabold text-[#1A1A1A] leading-[1.15] tracking-tight mb-3 [text-wrap:balance]">
          Sign up to start onboarding
        </h1>
        <p className="text-slate-600 text-base leading-relaxed">
          Enter your agent code to verify against the Cerebus ledger and activate today&apos;s
          onboarding session with dealer code 1251511.
        </p>
      </div>

      {activeSession && (
        <div className="mb-7 p-4 border border-emerald-200 bg-emerald-50/70 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-emerald-900">
            <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />
            <div>
              <div className="font-semibold">
                Active session · Agent{' '}
                <span className="font-mono">{activeSession.agentCode}</span>
                {activeSession.agentName ? ` (${activeSession.agentName})` : ''}
              </div>
              <div className="text-xs text-emerald-800 font-mono tabular-nums">
                {activeSession.dailySessionId} · Dealer {CEREBUS_DEALER_CODE}
                {activeSession.cerebusVerified ? ' · Cerebus Verified' : ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onContinueExisting}
            className="px-4 py-2 text-xs font-bold bg-white border border-emerald-300 text-emerald-900 rounded-full hover:bg-emerald-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open Wizard
          </button>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
        {/* 1. Agent Code */}
        <div>
          <div
            className={`border rounded-xl px-4 pt-3 pb-2.5 bg-white focus-within:border-[#1A1A1A] transition-colors ${
              agentCode.length > 0 && !isValidCode ? 'border-red-600' : 'border-slate-300'
            }`}
          >
            <label
              htmlFor="signup-agent-code"
              className="block text-xs font-semibold text-slate-500 mb-0.5"
            >
              Agent Code
            </label>
            <input
              id="signup-agent-code"
              type="text"
              maxLength={9}
              autoComplete="off"
              placeholder="e.g. 123456 or AG4821"
              value={agentCode}
              onChange={(e) => {
                setErrorMsg('');
                setAgentCode(e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 9));
              }}
              className="w-full outline-none text-base font-mono tabular-nums text-[#1A1A1A] placeholder:text-slate-300"
            />
          </div>
          <p className="text-xs text-slate-500 mt-1.5 ml-3">
            Verified against Cerebus Payment &amp; Compliance Ledger when connected
          </p>
          {agentCode.length > 0 && !isValidCode && (
            <p className="text-xs text-red-600 mt-1 ml-3">
              Agent code must be 4–9 letters or digits.
            </p>
          )}
        </div>

        {/* 2. Daily Generated Session ID */}
        <div>
          <div className="border border-slate-200 rounded-xl px-4 pt-3 pb-2.5 bg-slate-50/80 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <label
                htmlFor="signup-session-id"
                className="block text-xs font-semibold text-slate-500 mb-0.5"
              >
                Daily Session ID
              </label>
              <input
                id="signup-session-id"
                type="text"
                value={dailySessionId}
                readOnly
                aria-readonly="true"
                className="w-full outline-none bg-transparent text-base font-mono font-semibold tabular-nums text-[#1A1A1A] select-all"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleCopySession()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-lg shrink-0 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </>
              )}
            </button>
          </div>
          <p className="text-xs text-slate-500 mt-1.5 ml-3">
            Automatically generated once per day for agent tracking
          </p>
        </div>

        {/* 3. Hardcoded Non-Removable Dealer Code: 1251511 */}
        <div>
          <div className="border border-slate-200 rounded-xl px-4 pt-3 pb-2.5 bg-slate-50/80 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <label
                htmlFor="signup-dealer-code"
                className="flex items-center gap-2 text-xs font-semibold text-slate-500 mb-0.5"
              >
                <span>Dealer Code</span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="italic font-normal text-slate-500">Cerebus Dealer Code</span>
              </label>
              <input
                id="signup-dealer-code"
                type="text"
                value={CEREBUS_DEALER_CODE}
                readOnly
                aria-readonly="true"
                placeholder="1251511"
                className="w-full outline-none bg-transparent text-base font-mono font-semibold tabular-nums text-[#1A1A1A] placeholder:italic"
              />
            </div>
            <span
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 shrink-0"
              title="Hardcoded dealer code cannot be removed"
            >
              <Lock className="w-3.5 h-3.5" />
              Locked
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1.5 ml-3">
            <span className="italic">Cerebus Dealer Code</span> (1251511) is hardcoded and cannot
            be removed
          </p>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 text-sm font-medium text-red-800 bg-red-50 border border-red-200 rounded-xl"
          >
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="pt-3">
          <button
            type="submit"
            disabled={!isValidCode || submitting}
            className="w-full h-[52px] px-8 rounded-full font-bold text-base text-[#1A1A1A] bg-[#FFCB05] hover:bg-[#F5B700] disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {submitting ? 'Verifying & activating…' : 'Sign Up & Start Session'}
          </button>
        </div>
      </form>
    </main>
  );
}
